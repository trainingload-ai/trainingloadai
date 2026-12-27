import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { fork, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { PrismaClient } from '@prisma/client';
import { Test, type TestingModule } from '@nestjs/testing';
import { PrismaService } from '@/prisma/prisma.service';
import { ActivityService } from '@/api/activity/activity.service';
import { ActivityAnalyzeMode } from '@/api/activity/metrics/activity-analyze-mode';
import { ChronologicalActivityReplayService } from '@/analyze/chronological-activity-replay.service';
import { CanonicalActivityMaterializer } from '../canonical-activity.materializer';
import { ActivityAssociationService } from '../activity-association.service';
import { ActivityDatasetSelectorService } from '../activity-dataset-selector.service';
import { ImportingJobService } from '../importing-job.service';
import { ExternalActivityMirrorService } from '../external-activity-mirror.service';
import { importingJobRepository } from './importing-job.fixture';
import { mapTrackSwapActivityToCanonicalPayload } from '../source-adapters/trackswap-canonical.mapper';
import { SportCatalogService } from '@/sports/sport-catalog.service';
import { SportCatalogRepository } from '@/sports/persistence/sport-catalog.repository';
import { ActivityIngestService } from '@/api/activity/activity-ingest.service';
import { ActivityReadService } from '@/api/activity/activity-read.service';
import { LoadReadoutService } from '@/api/activity/load-readout.service';
import { StrengthActivityService } from '@/api/activity/strength-activity.service';
import { SensorFileQueryService } from '@/sensor/sensor-file-query.service';
import { SensorFileRepository } from '@/sensor/persistence/sensor-file.repository';
import { TrainingDataCoverageQueryService } from '@/api/ai/core/training-data-coverage-query.service';

// Use the real local application graph without external authentication calls.
jest.mock('@garmin/fitsdk', () => ({ Encoder: jest.fn(), Profile: {} }));
jest.mock('@thallesp/nestjs-better-auth', () => {
  const { Global, Module } =
    jest.requireActual<typeof import('@nestjs/common')>('@nestjs/common');
  class AuthService {
    readonly api = { getSession: jest.fn() };
  }
  class TestAuthModule {}
  Global()(TestAuthModule);
  Module({ providers: [AuthService], exports: [AuthService] })(TestAuthModule);
  const decorator = () => () => undefined;
  return {
    AuthModule: { forRoot: () => TestAuthModule },
    AuthService,
    AllowAnonymous: decorator,
    Optional: decorator,
    Session: decorator,
  };
});
jest.mock('better-auth/node', () => ({
  fromNodeHeaders: jest.fn((headers: unknown) => headers),
}));
jest.mock('better-auth/oauth2', () => ({ verifyBearerToken: jest.fn() }));
jest.mock('@/auth', () => ({
  getAuthConfig: jest.fn(() => ({})),
  sendOtpEmailInternal: jest.fn(),
}));

describe('strength summary canonical persistence and coaching facts', () => {
  let database: ChildProcess;
  let db: PrismaClient;
  let materializer: CanonicalActivityMaterializer;
  let moduleRef: TestingModule;
  const previousEnv = {
    SELF_HOST_MODE: process.env.SELF_HOST_MODE,
    BILLING_PROVIDER: process.env.BILLING_PROVIDER,
    STORAGE_STRATEGY: process.env.STORAGE_STRATEGY,
    LOCAL_STORAGE_PATH: process.env.LOCAL_STORAGE_PATH,
  };
  const storagePath = mkdtempSync(resolve(tmpdir(), 'strength-summary-'));
  const startTime = new Date('2026-08-01T00:00:00Z');
  const endTime = new Date('2026-08-01T01:00:00Z');
  const sourceUid = 'synthetic-strength-source';

  beforeAll(async () => {
    database = fork(
      resolve(__dirname, '../../api/ai/core/spec/coach-run-postgres.mjs'),
      [],
      {
        execArgv: [],
        stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      },
    );
    const address = await new Promise<string>((done, fail) => {
      database.once('message', (message: { address: string }) =>
        done(message.address),
      );
      database.once('error', fail);
      database.once('exit', (code) =>
        fail(new Error(`Test database exited: ${code}`)),
      );
    });
    db = new PrismaClient({
      datasourceUrl: `postgresql://postgres:postgres@${address}/postgres?sslmode=disable&connection_limit=1`,
    });
    await db.$connect();
    await db.t_user.create({
      data: {
        id: 'summary-owner',
        name: 'Synthetic athlete',
        email: 'strength@example.invalid',
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    process.env.SELF_HOST_MODE = 'core-local';
    process.env.BILLING_PROVIDER = 'none';
    process.env.STORAGE_STRATEGY = 'LOCAL';
    process.env.LOCAL_STORAGE_PATH = storagePath;
    const { SelfHostAppModule } = await import('@/self-host-app.module');
    moduleRef = await Test.createTestingModule({ imports: [SelfHostAppModule] })
      .overrideProvider(PrismaService)
      .useValue(db)
      .compile();
    const prisma = db as never;
    materializer = new CanonicalActivityMaterializer(
      prisma,
      {} as never,
      new SportCatalogService(new SportCatalogRepository(prisma)),
      {
        initializeFromCoordinateActivity: jest.fn(async () => undefined),
      } as never,
      new ActivityAssociationService(prisma),
      new ActivityDatasetSelectorService(),
      new SensorFileQueryService(new SensorFileRepository(prisma)),
      new ActivityIngestService(prisma),
      new ImportingJobService(importingJobRepository(prisma)),
    );
    await db.importSourceObject.create({
      data: {
        id: 'summary-source',
        userId: 'summary-owner',
        sourceKind: 'FILE',
        provider: 'upload',
        sourceUid,
        externalId: '123',
        accountRef: '456',
        resolutionStatus: 'BLOCKED',
        resolutionReason: 'UPSTREAM_DATA_UNAVAILABLE',
        originProvider: 'upload',
        timelineStartTime: startTime,
        rawPayload: {
          original: {
            id: 123,
            type: 'WeightTraining',
            start_date: startTime.toISOString(),
            elapsed_time: 3600,
            moving_time: 3000,
          },
        },
      },
    });
  }, 30_000);

  afterAll(async () => {
    await moduleRef?.close();
    await db?.$disconnect();
    rmSync(storagePath, { recursive: true, force: true });
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (database && database.exitCode === null) {
      await new Promise<void>((done) => {
        database.once('exit', () => done());
        database.send('close');
      });
    }
  });

  async function item(id: string) {
    await db.importBatchJob.create({
      data: { id: `${id}-batch`, userId: 'summary-owner', sourceKind: 'FILE' },
    });
    await db.importItemJob.create({
      data: {
        id,
        batchJobId: `${id}-batch`,
        userId: 'summary-owner',
        sourceObjectId: 'summary-source',
        sourceKind: 'FILE',
        sourceUid,
        position: 0,
      },
    });
  }

  function summaryPayload() {
    const payload = mapTrackSwapActivityToCanonicalPayload({
      kind: 'FILE',
      provider: 'upload',
      sourceUid,
      externalId: '123',
      accountRef: '456',
      activity: {
        index: 0,
        sport: 'GENERIC',
        subSport: 'strength_training',
        activityName: 'Synthetic strength session',
        description: 'Completed training',
        startTime,
        endTime,
        totalElapsedTime: 3600,
        totalTimerTime: 3000,
        totalCalories: 300,
        laps: [],
      },
      metadata: {
        providerSportType: 'WeightTraining',
        dataAvailability: { kind: 'SUMMARY_ONLY' },
      },
    });
    delete payload.strengthSets;
    payload.metadata = { ...payload.metadata, strengthSetCount: null };
    return payload;
  }

  it('retains the training as one strength activity with unknown missing measurements', async () => {
    await item('summary-item');
    const payload = summaryPayload();
    const imported = await materializer.materialize({
      itemJobId: 'summary-item',
      userId: 'summary-owner',
      sourceObjectId: 'summary-source',
      payload,
    });
    if (imported.pendingCommit) {
      await materializer.commitStagedDataset({
        token: imported.pendingCommit,
        userId: 'summary-owner',
        sourceObjectId: 'summary-source',
        payload,
        stagedParquetFiles: [],
      });
    }
    const mirrors = new ExternalActivityMirrorService(
      db as never,
      new ImportingJobService(importingJobRepository(db as never)),
    );
    await mirrors.resolveForImportedActivity({
      userId: 'summary-owner',
      activityId: imported.activity.id,
      provider: 'upload',
      sourceObjectId: 'summary-source',
    });
    const activity = await db.activity.findUniqueOrThrow({
      where: { id: imported.activity.id },
    });
    expect(activity).toMatchObject({
      sportDefinitionCode: 'STRENGTH_TRAINING',
      activityName: 'Synthetic strength session',
      description: 'Completed training',
      elapsedTime: 3600,
      timerTime: 3000,
      calories: 300,
      avgHeartRate: null,
      maxHeartRate: null,
      sessionRpe: null,
    });
    expect(await db.activityStrengthSet.count()).toBe(0);
    expect(await db.activityParquetFile.count()).toBe(0);
    expect(
      await db.importSourceObject.findUnique({
        where: { id: 'summary-source' },
      }),
    ).toMatchObject({
      resolutionStatus: 'RESOLVED',
      resolutionReason: null,
      resolvedActivityId: activity.id,
    });
    const load = new LoadReadoutService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    expect(
      load.loadReadoutForActivity(activity, [
        'POWER',
        'HEART_RATE',
        'PACE',
        'SESSIONRPE',
      ]),
    ).toEqual({
      actualLoad: null,
      actualLoadSource: null,
    });
    const strength = new StrengthActivityService(
      db as never,
      {} as never,
      { findLink: async () => null } as never,
      { tryAutoLinkForActivity: async () => undefined } as never,
      { tryFuseForStrengthActivity: async () => ({ fused: false, reason: 'NO_MATCH' }) } as never,
      { emitAsync: async () => [] } as never,
    );
    expect(await strength.get(activity.hashId, 'summary-owner')).toMatchObject({
      detailsAvailability: 'UNKNOWN',
      exercises: [],
    });

    const activities = moduleRef.get(ActivityService);
    await activities.generateParquetFileByCanonicalPayload(
      activity,
      payload,
      'summary-owner',
      { analysisMode: ActivityAnalyzeMode.LIGHT },
    );
    await db.userPostProcessJob.create({
      data: {
        id: 'summary-post-process',
        userId: 'summary-owner',
        batchJobId: 'summary-item-batch',
        status: 'RUNNING',
      },
    });
    const replay = await moduleRef
      .get(ChronologicalActivityReplayService)
      .replay({
        userId: 'summary-owner',
        sourceJobType: 'USER_POST_PROCESS',
        sourceJobId: 'summary-post-process',
        effectiveFrom: startTime,
        effectiveTo: endTime,
        includeActivityIds: [activity.id],
        includeActivityEnds: true,
        suppressAthleteStateReassessment: true,
      });
    expect(replay.completed).toBe(true);
    expect(replay.processedActivities).toBe(1);
    expect(
      await db.activity.findUniqueOrThrow({ where: { id: activity.id } }),
    ).toMatchObject({ processingStatus: 'READY', avgHeartRate: null });
    expect(await db.activityParquetFile.count()).toBe(0);
    const facts = new TrainingDataCoverageQueryService(
      new ActivityReadService(db as never),
      {} as never,
      {} as never,
    );
    expect(
      await facts.recentActivityFacts('summary-owner', new Date('2026-07-31')),
    ).toEqual([
      expect.objectContaining({
        sportDefinitionCode: 'STRENGTH_TRAINING',
        durationMinutes: 50,
        elapsedMinutes: 60,
        calories: 300,
        avgHeartRate: null,
        strengthSetCount: null,
        actualLoad: null,
        dataAvailability: 'SUMMARY_ONLY',
      }),
    ]);

    await item('duplicate-item');
    const duplicate = await materializer.materialize({
      itemJobId: 'duplicate-item',
      userId: 'summary-owner',
      sourceObjectId: 'summary-source',
      payload,
    });
    expect(duplicate.created).toBe(false);
    expect(duplicate.activity.id).toBe(activity.id);
    expect(await db.activity.count()).toBe(1);
  });

  it('upgrades that same source when genuine sampled data arrives', async () => {
    await item('sampled-item');
    const payload = summaryPayload();
    payload.records = [
      { timestamp: startTime.toISOString(), heartRate: 120 },
      {
        timestamp: new Date(startTime.getTime() + 1000).toISOString(),
        heartRate: 130,
      },
    ];
    payload.identity.datasetChecksum = 'sampled-strength-checksum';
    payload.metadata = {
      ...payload.metadata,
      dataAvailability: { kind: 'SAMPLED' },
    };
    payload.summary.avgHeartRate = 125;
    const updated = await materializer.materialize({
      itemJobId: 'sampled-item',
      userId: 'summary-owner',
      sourceObjectId: 'summary-source',
      payload,
    });
    expect(updated.created).toBe(false);
    expect(updated.shouldRebuild).toBe(true);
    expect(updated.pendingCommit).toBeTruthy();
    await materializer.commitStagedDataset({
      token: updated.pendingCommit!,
      userId: 'summary-owner',
      sourceObjectId: 'summary-source',
      payload,
      stagedParquetFiles: [],
    });
    expect(await db.activity.count()).toBe(1);
    expect(
      await db.activity.findUniqueOrThrow({
        where: { id: updated.activity.id },
      }),
    ).toMatchObject({ avgHeartRate: 125 });
    const source = await db.activitySource.findFirstOrThrow({
      where: {
        activityId: updated.activity.id,
        isPrimary: true,
        isActive: true,
      },
    });
    expect(source.metadata).toMatchObject({
      dataAvailability: { kind: 'SAMPLED' },
    });
  });
  it('preserves the sampled primary when a later revision contains only a summary', async () => {
    const before = await db.activitySource.findFirstOrThrow({
      where: { sourceUid, isPrimary: true },
    });
    await db.activity.update({
      where: { id: before.activityId },
      data: { processingStatus: 'READY', readyAt: new Date() },
    });
    await item('summary-after-samples');
    const payload = summaryPayload();
    payload.identity.datasetChecksum = 'later-summary-without-streams';
    const result = await materializer.materialize({
      itemJobId: 'summary-after-samples',
      userId: 'summary-owner',
      sourceObjectId: 'summary-source',
      payload,
    });
    expect(result.shouldRebuild).toBe(false);
    expect(result.pendingCommit).toBeNull();
    const after = await db.activitySource.findUniqueOrThrow({
      where: { id: before.id },
    });
    expect(after.canonicalSnapshotId).toBe(before.canonicalSnapshotId);
    expect(after.sourceChecksum).toBe(before.sourceChecksum);
    expect(after.metadata).toEqual(before.metadata);
    expect(
      await db.activity.findUniqueOrThrow({ where: { id: before.activityId } }),
    ).toMatchObject({ avgHeartRate: 125, processingStatus: 'READY' });
  });
  it.each(['FAILED', 'PARTIAL_FAILED', 'MATERIALIZED', 'ANALYZING'] as const)(
    'keeps recovery required for a sampled primary in %s',
    async (processingStatus) => {
      const source = await db.activitySource.findFirstOrThrow({
        where: { sourceUid, isPrimary: true },
      });
      await db.activity.update({
        where: { id: source.activityId },
        data: { processingStatus },
      });
      const id = `recover-${processingStatus}`;
      await item(id);
      const payload = summaryPayload();
      payload.identity.datasetChecksum = `summary-${processingStatus}`;
      await expect(
        materializer.materialize({
          itemJobId: id,
          userId: 'summary-owner',
          sourceObjectId: 'summary-source',
          payload,
        }),
      ).rejects.toThrow('SAMPLED_PRIMARY_RECOVERY_REQUIRED');
      expect(
        await db.activitySource.findUniqueOrThrow({ where: { id: source.id } }),
      ).toMatchObject({
        canonicalSnapshotId: source.canonicalSnapshotId,
        sourceChecksum: source.sourceChecksum,
      });
      expect(
        await db.activity.findUniqueOrThrow({
          where: { id: source.activityId },
        }),
      ).toMatchObject({ processingStatus, avgHeartRate: 125 });
    },
  );
});
