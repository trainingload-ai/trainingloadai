import { fork, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { acquireHashtextAdvisoryXactLock } from '@/prisma/hashtext-advisory-lock';
import { HealthDataIngestService } from '../health-data-ingest.service';
import { HealthSeriesStorageService } from '../health-series-storage.service';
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
        canonicalChecksum: 'test',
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
    // Missing/empty canonicalChecksum must be rejected and roll back cleanly.
    await expect(
      ingest.publishSnapshotBatch({
        userId,
        snapshots: [snapshots[0], { ...snapshots[1], canonicalChecksum: '' }],
      }),
    ).rejects.toThrow('publication conflict');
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

  it('rebuilds linked D1 on empty snapshot withdrawal, clears replaced nullable fields, protects READY series manifests, and publishes 5,000 new daily keys cleanly', async () => {
    const ingest = new HealthDataIngestService(db as never, repository, {
      requestUpdate: async () => undefined,
    } as never);
    const buffers = new Map<string, Buffer>();
    const deleteFile = jest.fn(async () => undefined);
    const storage = {
      uploadFile: jest.fn(async ({ buffer }: Express.Multer.File) => {
        const fileKey = `health/pg-${randomUUID()}.parquet`;
        buffers.set(fileKey, buffer);
        return { fileKey };
      }),
      deleteFile,
      getFileWithKey: jest.fn(async (key: string) => buffers.get(key)),
    };
    const garbageCollector = {
      enqueueObjects: jest.fn(
        async (
          objects: ReadonlyArray<{ objectKey: string }>,
          reason: string,
          delayMs: number,
          tx?: PrismaClient,
        ) => {
          const client = tx ?? db;
          for (const obj of objects) {
            await client.storageObjectGarbage.upsert({
              where: {
                bucket_objectKey: {
                  bucket: 'default',
                  objectKey: obj.objectKey,
                },
              },
              create: {
                bucket: 'default',
                objectKey: obj.objectKey,
                reason,
                availableAt: new Date(Date.now() + delayMs),
              },
              update: {
                reason,
                availableAt: new Date(Date.now() + delayMs),
              },
            });
          }
        },
      ),
    };
    const seriesStorage = new HealthSeriesStorageService(
      db as never,
      storage as never,
      { get: () => 'LOCAL' } as never,
      garbageCollector as never,
      repository,
    );

    try {
      const batch = await db.importBatchJob.create({
        data: { userId, sourceKind: 'FILE' },
      });

      // 1) P1-4 + P2-4 + P1-2 + P2-5 on real PG17 + DuckDB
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
          position: 0,
        },
      });
      const snap = await db.canonicalHealthSnapshot.create({
        data: {
          userId,
          sourceObjectId: source.id,
          itemJobId: item.id,
          parserVersion: 'test',
          primaryKind: 'monitoring',
          detectedKinds: [],
          manifest: { status: 'WRITING' },
          canonicalChecksum: 'rev-1',
        },
      });
      const d1 = new Date('2026-09-01T00:00:00.000Z');
      const d2 = new Date('2026-09-02T00:00:00.000Z');

      // Stage valid series partition, then replace with invalid-only partition to verify explicit NULLs (P2-4).
      const firstSeries = await seriesStorage.storePartition({
        userId,
        snapshotId: snap.id,
        canonicalChecksum: 'rev-1',
        provider: 'GARMIN',
        sourceNamespace: 'garmin',
        metricCode: 'heart_rate',
        valueType: 'POINT',
        unit: 'bpm',
        localDate: d1,
        offsetSeconds: 28_800,
        timezone: 'Asia/Shanghai',
        rows: [
          {
            timestampUtcMs: d1.valueOf() + 1000,
            value: 62,
            status: 'valid',
            sourceMessage: 'monitoringMesgs',
            sourceIndex: 0,
          },
        ],
      });
      const secondSeries = await seriesStorage.storePartition({
        userId,
        snapshotId: snap.id,
        canonicalChecksum: 'rev-1',
        provider: 'GARMIN',
        sourceNamespace: 'garmin',
        metricCode: 'heart_rate',
        valueType: 'POINT',
        unit: 'bpm',
        localDate: d1,
        rows: [
          {
            timestampUtcMs: d1.valueOf() + 2000,
            status: 'off_wrist',
            sourceMessage: 'monitoringMesgs',
            sourceIndex: 0,
          },
        ],
      });
      expect(secondSeries.minValue).toBeNull();
      expect(secondSeries.maxValue).toBeNull();
      expect(secondSeries.offsetSeconds).toBeNull();
      expect(secondSeries.timezone).toBeNull();
      expect(
        await db.storageObjectGarbage.findUnique({
          where: {
            bucket_objectKey: {
              bucket: 'default',
              objectKey: firstSeries.parquetPath,
            },
          },
        }),
      ).not.toBeNull();

      // Publish sample on D1 with quality metadata & timezone.
      await ingest.publishSnapshotBatch({
        userId,
        snapshots: [
          {
            snapshotId: snap.id,
            canonicalChecksum: 'rev-1',
            manifest: { version: 1 },
            candidates: [
              {
                provider: 'GARMIN',
                metricType: 'STEP_COUNT',
                externalId: `ext:${source.id}`,
                localDate: d1,
                startTime: d1,
                endTime: new Date(+d1 + 3600_000),
                unit: 'count',
                value: 1500,
                timezone: 'Asia/Shanghai',
                sourceName: 'Garmin Watch',
                metadata: { qualityRank: 10, sampleCount: 5 },
              },
            ],
          },
        ],
      });

      // Late stale worker tries to overwrite READY snapshot series -> rejected & orphan queued to GC, never direct-deleted.
      await expect(
        seriesStorage.storePartition({
          userId,
          snapshotId: snap.id,
          canonicalChecksum: 'rev-1',
          provider: 'GARMIN',
          sourceNamespace: 'garmin',
          metricCode: 'heart_rate',
          valueType: 'POINT',
          unit: 'bpm',
          localDate: d1,
          rows: [
            {
              timestampUtcMs: d1.valueOf() + 3000,
              value: 75,
              status: 'valid',
              sourceMessage: 'monitoringMesgs',
              sourceIndex: 0,
            },
          ],
        }),
      ).rejects.toThrow('revision conflict');
      expect(deleteFile).not.toHaveBeenCalled();
      const persistedSeries = await db.healthSeriesFile.findUniqueOrThrow({
        where: { id: secondSeries.id },
      });
      expect(persistedSeries.parquetPath).toBe(secondSeries.parquetPath);
      expect(
        await db.storageObjectGarbage.count({
          where: { reason: 'health_series_manifest_write_failed' },
        }),
      ).toBe(1);

      // P2-4: Replace existing sample omitting optional metadata/timezone/sourceName -> DB columns cleared to NULL.
      await ingest.publishSnapshotBatch({
        userId,
        snapshots: [
          {
            snapshotId: snap.id,
            canonicalChecksum: 'rev-1',
            manifest: { version: 1 },
            candidates: [
              {
                provider: 'GARMIN',
                metricType: 'STEP_COUNT',
                externalId: `ext:${source.id}`,
                localDate: d1,
                startTime: d1,
                endTime: new Date(+d1 + 3600_000),
                unit: 'count',
                value: 1600,
              },
            ],
          },
        ],
      });
      const updatedSample = await db.externalHealthSample.findFirstOrThrow({
        where: { userId, snapshotId: snap.id },
      });
      expect(updatedSample.metadata).toBeNull();
      expect(updatedSample.timezone).toBeNull();
      expect(updatedSample.sourceName).toBeNull();
      expect(updatedSample.dailyMetricId).not.toBeNull();

      // P1-4: Simulate sample.localDate diverging from its linked dailyMetric (D1) before empty snapshot withdrawal.
      await db.externalHealthSample.update({
        where: { id: updatedSample.id },
        data: { localDate: d2 },
      });
      await ingest.publishSnapshotBatch({
        userId,
        snapshots: [
          {
            snapshotId: snap.id,
            canonicalChecksum: 'rev-1',
            manifest: { version: 2 },
            candidates: [],
          },
        ],
      });
      const d1Metric = await db.userDailyHealthMetric.findUniqueOrThrow({
        where: {
          userId_date_metricType: {
            userId,
            date: d1,
            metricType: 'STEP_COUNT',
          },
        },
        include: { revisions: { orderBy: { version: 'asc' } } },
      });
      expect(d1Metric.value).toBeNull();
      expect(d1Metric.revisions.at(-1)?.status).toBe('WITHDRAWN');

      // 2) P2-3 + 10-year 5,000 new daily keys set-based publish under 30s timeout and PG param limits
      const bulkSnapshotCount = 500;
      const daysPerSnapshot = 10; // 500 * 10 = 5,000 distinct daily keys (~13.7 years span)
      const bulkSources = Array.from({ length: bulkSnapshotCount }, (_, i) => ({
        id: randomUUID(),
        userId,
        sourceKind: 'FILE' as const,
        sourceUid: `bulk-uid-${i}`,
      }));
      await db.importSourceObject.createMany({ data: bulkSources });
      const bulkItems = bulkSources.map((s, i) => ({
        id: randomUUID(),
        userId,
        sourceKind: 'FILE' as const,
        sourceUid: s.sourceUid,
        sourceObjectId: s.id,
        batchJobId: batch.id,
        position: i + 1,
      }));
      await db.importItemJob.createMany({ data: bulkItems });
      const bulkSnapshots = bulkItems.map((it, i) => ({
        id: randomUUID(),
        userId,
        sourceObjectId: it.sourceObjectId,
        itemJobId: it.id,
        parserVersion: 'test',
        primaryKind: 'monitoring',
        detectedKinds: [],
        manifest: { status: 'WRITING' },
        canonicalChecksum: `bulk-rev-${i}`,
      }));
      await db.canonicalHealthSnapshot.createMany({ data: bulkSnapshots });

      const startEpoch = Date.UTC(2010, 0, 1);
      const publications = bulkSnapshots.map((s, sIdx) => ({
        snapshotId: s.id,
        canonicalChecksum: s.canonicalChecksum,
        manifest: { version: 1 },
        candidates: Array.from({ length: daysPerSnapshot }, (_, dIdx) => {
          const dayNumber = sIdx * daysPerSnapshot + dIdx;
          const localDate = new Date(startEpoch + dayNumber * 86_400_000);
          return {
            provider: 'GARMIN' as const,
            metricType: 'STEP_COUNT',
            externalId: `bulk:${sIdx}:${dIdx}`,
            localDate,
            startTime: localDate,
            endTime: new Date(+localDate + 3600_000),
            unit: 'count',
            value: 1000 + dayNumber,
            aggregation: 'SUM',
          };
        }),
      }));

      const startedAt = Date.now();
      const published = await ingest.publishSnapshotBatch({
        userId,
        snapshots: publications,
      });
      const elapsedMs = Date.now() - startedAt;
      expect(published).toEqual({
        sampleCount: 5000,
        deletedCount: 0,
        rebuiltCount: 5000,
      });
      expect(elapsedMs).toBeLessThan(15_000);
      expect(
        await db.userDailyHealthMetric.count({
          where: { userId, value: { not: null } },
        }),
      ).toBe(5000);
      expect(
        await db.externalHealthSample.count({
          where: {
            userId,
            deletedAt: null,
            dailyMetricId: { not: null },
          },
        }),
      ).toBe(5000);
    } finally {
      await seriesStorage.onModuleDestroy();
    }
  }, 60_000);
});
