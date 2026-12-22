import { fork, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { acquireHashtextAdvisoryXactLock } from '@/prisma/hashtext-advisory-lock';
import { HealthDataIngestService } from '../health-data-ingest.service';
import { HealthDataRepository } from '../persistence/health-data.repository';

const url = process.env.CORE_MIGRATION_TEST_POSTGRES_URL;

(url ? describe : describe.skip)('Health publication on PostgreSQL', () => {
  let database: ChildProcess;
  let db: PrismaClient;
  let prismaErrors = 0;
  let repository: HealthDataRepository;
  const userId = randomUUID();
  beforeAll(async () => {
    database = fork(
      resolve(__dirname, '../../analyze/spec/activity-recompute-postgres.mjs'),
      [],
      { execArgv: [], stdio: ['ignore', 'inherit', 'inherit', 'ipc'] },
    );
    const datasourceUrl = await new Promise<string>((done, fail) => {
      database.once('message', (message: { databaseUrl: string }) =>
        done(message.databaseUrl),
      );
      database.once('error', fail);
      database.once('exit', (code) =>
        fail(new Error(`Test database exited: ${code}`)),
      );
    });
    const client = new PrismaClient({
      datasourceUrl,
      log: [{ emit: 'event', level: 'error' }],
    });
    client.$on('error', () => {
      prismaErrors++;
    });
    db = client;
    repository = new HealthDataRepository(db as never);
  }, 30000);

  afterAll(async () => {
    await db?.$disconnect();
    if (database && database.exitCode === null) {
      await new Promise<void>((done) => {
        database.once('exit', () => done());
        database.send('close');
      });
    }
  });

  it('publishes once per affected day, including moves, replay and empty snapshots', async () => {
    const ingest = new HealthDataIngestService(db as never, repository, {
      requestUpdate: async () => undefined,
    } as never);
    await db.t_user.create({
      data: {
        id: userId,
        name: 'Fixture',
        email: `${userId}@fixtures.invalid`,
        emailVerified: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    const batch = await db.importBatchJob.create({
      data: { userId, sourceKind: 'FILE' },
    });
    const snapshots = [];
    const oldDate = new Date('2026-10-01');
    const newDate = new Date('2026-10-02');
    for (const position of [0, 1]) {
      const sourceUid = randomUUID();
      const source = await db.importSourceObject.create({
        data: { userId, sourceKind: 'FILE', sourceUid },
      });
      const item = await db.importItemJob.create({
        data: {
          userId,
          sourceKind: 'FILE',
          sourceUid,
          sourceObjectId: source.id,
          batchJobId: batch.id,
          position,
        },
      });
      const snapshot = await db.canonicalHealthSnapshot.create({
        data: {
          userId,
          sourceObjectId: source.id,
          itemJobId: item.id,
          parserVersion: 'test',
          primaryKind: 'test',
          detectedKinds: [],
          manifest: { status: 'WRITING' },
          canonicalChecksum: 'test',
        },
      });
      snapshots.push({
        snapshotId: snapshot.id,
        manifest: { version: 1 },
        candidates: [
          {
            provider: 'GARMIN' as const,
            metricType: 'STEP_COUNT',
            externalId: source.id,
            localDate: oldDate,
            startTime: new Date(+oldDate + position * 1000),
            endTime: new Date(+oldDate + (position + 1) * 1000),
            unit: 'count',
            value: 10,
            aggregation: 'SUM',
          },
        ],
      });
    }
    const read = () =>
      db.userDailyHealthMetric.findMany({
        where: { userId },
        orderBy: { date: 'asc' },
        select: { value: true, semanticVersion: true },
      });
    const publish = () => ingest.publishSnapshotBatch({ userId, snapshots });
    await expect(
      ingest.publishSnapshotBatch({
        userId,
        snapshots: [
          snapshots[0],
          { ...snapshots[1], canonicalChecksum: 'stale' },
        ],
      }),
    ).rejects.toThrow('publication conflict');
    expect(await db.externalHealthSample.count({ where: { userId } })).toBe(0);
    expect(
      await db.canonicalHealthSnapshot.count({
        where: { userId, manifest: { path: ['status'], equals: 'READY' } },
      }),
    ).toBe(0);
    await expect(publish()).resolves.toMatchObject({
      sampleCount: 2,
      rebuiltCount: 1,
    });
    await publish();
    expect(await read()).toEqual([{ value: 20, semanticVersion: 1 }]);
    snapshots[0].candidates = [];
    Object.assign(snapshots[1].candidates[0], {
      localDate: newDate,
      startTime: newDate,
      endTime: newDate,
    });
    await expect(publish()).resolves.toMatchObject({
      sampleCount: 1,
      deletedCount: 1,
      rebuiltCount: 2,
    });
    expect(await read()).toEqual([
      { value: null, semanticVersion: 2 },
      { value: 10, semanticVersion: 1 },
    ]);
    snapshots[1].candidates = [];
    await expect(publish()).resolves.toMatchObject({
      sampleCount: 0,
      deletedCount: 1,
      rebuiltCount: 1,
    });
    expect(await read()).toEqual([
      { value: null, semanticVersion: 2 },
      { value: null, semanticVersion: 2 },
    ]);
  });

  it('reports retryable contention before the transaction expires', async () => {
    let locked!: () => void;
    const ready = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const holder = db.$transaction(
      async (tx) => {
        await acquireHashtextAdvisoryXactLock(
          tx,
          `health-daily-user|${userId}`,
        );
        locked();
        await delay(6000);
      },
      { timeout: 15000 },
    );
    await ready;
    const baseline = prismaErrors;
    const publish = () =>
      repository.runDailyPublicationTransaction(userId, async () => true);
    try {
      await Promise.all(
        [publish(), publish()].map((write) =>
          expect(write).rejects.toMatchObject({
            code: 'HEALTH_USER_LOCK_BUSY',
          }),
        ),
      );
      expect(prismaErrors).toBe(baseline);
      // Exercise the database safety net separately from ordinary contention.
      await expect(
        repository.runDailyPublicationTransaction(randomUUID(), (tx) =>
          acquireHashtextAdvisoryXactLock(tx, `health-daily-user|${userId}`),
        ),
      ).rejects.toMatchObject({ code: 'P2010', meta: { code: '55P03' } });
    } finally {
      await holder;
    }
    await expect(Promise.all([publish(), publish()])).resolves.toEqual([
      true,
      true,
    ]);
  }, 20000);
});
