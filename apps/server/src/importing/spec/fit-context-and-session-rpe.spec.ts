import { PrismaService } from '@/prisma/prisma.service';
import { describe, expect, it, jest } from '@jest/globals';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { decodeTrackFile } from '../trackswap-file';

const serverDirectory = join(__dirname, '../../..');
import { mapTrackSwapActivityToCanonicalPayload } from '../source-adapters/trackswap-canonical.mapper';
import {
  readActivityFitContext,
  readPrimaryActivityFitContext,
  toCoachActivityFitContext,
  type CanonicalActivityPayload,
} from '../canonical-activity.types';
import { CanonicalActivityMaterializer } from '../canonical-activity.materializer';
import { ActivityAssociationService } from '../activity-association.service';
import { ActivityDatasetSelectorService } from '../activity-dataset-selector.service';
import { SensorFileQueryService } from '../../sensor/sensor-file-query.service';
import { SensorFileRepository } from '../../sensor/persistence/sensor-file.repository';
import { ActivityIngestService } from '../../api/activity/activity-ingest.service';
import { ImportingJobService } from '../importing-job.service';
import { importingJobRepository } from './importing-job.fixture';

function encodeGarminFitBuffer(options?: {
  workoutRpe?: number;
  workoutFeel?: number;
  avgTemperature?: number;
  maxTemperature?: number;
  minTemperature?: number;
  totalTrainingEffect?: number;
  totalAnaerobicTrainingEffect?: number;
  recoveryHrBpm?: number;
  useChestStrap?: boolean;
}): Buffer {
  const script = `
    import { Encoder, Profile } from '@garmin/fitsdk';
    const options = JSON.parse(process.argv[1]);
    const start = new Date('2026-12-01T08:00:00.000Z');
    const at = (seconds) => new Date(start.getTime() + seconds * 1000);
    const encoder = new Encoder();
    encoder.onMesg(Profile.MesgNum.FILE_ID, {
      type: 'activity',
      manufacturer: 'garmin',
      product: 4061,
      serialNumber: 3443566612,
      timeCreated: start,
    });
    encoder.onMesg(Profile.MesgNum.DEVICE_INFO, {
      timestamp: start,
      deviceIndex: 'creator',
      manufacturer: 'garmin',
      product: 4061,
      softwareVersion: 31.33,
      serialNumber: 3443566612,
      sourceType: 'local',
    });
    if (options.useChestStrap !== false) {
      encoder.onMesg(Profile.MesgNum.DEVICE_INFO, {
        timestamp: start,
        deviceIndex: 2,
        sourceType: 'antplus',
        deviceType: 120,
        manufacturer: 'garmin',
        product: 4130,
        serialNumber: 3494137634,
      });
      encoder.onMesg(Profile.MesgNum.DEVICE_INFO, {
        timestamp: start,
        deviceIndex: 3,
        sourceType: 'antplus',
        deviceType: 11,
        manufacturer: 'garmin',
        product: 100,
      });
    } else {
      encoder.onMesg(Profile.MesgNum.DEVICE_INFO, {
        timestamp: start,
        deviceIndex: 1,
        sourceType: 'local',
        deviceType: 10,
      });
    }
    encoder.onMesg(Profile.MesgNum.RECORD, {
      timestamp: at(0),
      distance: 0,
      heartRate: 138,
      power: 210,
    });
    encoder.onMesg(Profile.MesgNum.RECORD, {
      timestamp: at(600),
      distance: 4500,
      heartRate: 160,
      power: 240,
    });
    if (options.recoveryHrBpm !== undefined) {
      encoder.onMesg(Profile.MesgNum.EVENT, {
        timestamp: at(720),
        event: 'recoveryHr',
        eventType: 'marker',
        data: options.recoveryHrBpm,
      });
    }
    encoder.onMesg(Profile.MesgNum.LAP, {
      messageIndex: 0,
      startTime: start,
      timestamp: at(600),
      totalElapsedTime: 600,
      totalTimerTime: 600,
      totalDistance: 4500,
      event: 'lap',
      eventType: 'stop',
    });
    encoder.onMesg(Profile.MesgNum.SESSION, {
      messageIndex: 0,
      startTime: start,
      timestamp: at(600),
      totalElapsedTime: 600,
      totalTimerTime: 600,
      totalDistance: 4500,
      sport: 'cycling',
      subSport: 'road',
      firstLapIndex: 0,
      numLaps: 1,
      avgHeartRate: 149,
      maxHeartRate: 160,
      ...(options.workoutRpe !== undefined ? { workoutRpe: options.workoutRpe } : {}),
      ...(options.workoutFeel !== undefined ? { workoutFeel: options.workoutFeel } : {}),
      ...(options.avgTemperature !== undefined ? { avgTemperature: options.avgTemperature } : {}),
      ...(options.maxTemperature !== undefined ? { maxTemperature: options.maxTemperature } : {}),
      ...(options.minTemperature !== undefined ? { minTemperature: options.minTemperature } : {}),
      ...(options.totalTrainingEffect !== undefined ? { totalTrainingEffect: options.totalTrainingEffect } : {}),
      ...(options.totalAnaerobicTrainingEffect !== undefined ? { totalAnaerobicTrainingEffect: options.totalAnaerobicTrainingEffect } : {}),
      event: 'session',
      eventType: 'stop',
    });
    encoder.onMesg(Profile.MesgNum.ACTIVITY, {
      timestamp: at(600),
      totalTimerTime: 600,
      numSessions: 1,
      type: 'manual',
      event: 'activity',
      eventType: 'stop',
    });
    process.stdout.write(Buffer.from(encoder.close()));
  `;
  return execFileSync(
    process.execPath,
    ['--input-type=module', '-e', script, JSON.stringify(options ?? {})],
    { cwd: serverDirectory },
  );
}

function createMaterializerHarness(overrides?: {
  existingActivity?: Record<string, unknown> | null;
  existingSource?: Record<string, unknown> | null;
  currentPrimary?: Record<string, unknown> | null;
}) {
  const createdActivities: Array<Record<string, unknown>> = [];
  const updatedActivities: Array<Record<string, unknown>> = [];
  const updateManyActivities: Array<Record<string, unknown>> = [];
  const createdSources: Array<Record<string, unknown>> = [];
  const upsertedSources: Array<Record<string, unknown>> = [];

  const existingActivity = overrides?.existingActivity ?? null;
  const prisma = {
    canonicalActivitySnapshot: {
      upsert: jest.fn(async () => ({ id: 'snapshot-1' })),
    },
    activitySource: {
      findUnique: jest.fn(async () => overrides?.existingSource ?? null),
      findFirst: jest.fn(async () => overrides?.currentPrimary ?? null),
      findMany: jest.fn(async () => []),
      update: jest.fn(async (args: Record<string, unknown>) => ({
        id: 'source-1',
        ...(args.data as Record<string, unknown>),
      })),
      updateMany: jest.fn(async () => ({ count: 0 })),
      upsert: jest.fn(async (args: Record<string, unknown>) => {
        upsertedSources.push(args);
        return {
          id: 'source-1',
          metadata: (args.update as Record<string, unknown>)?.metadata,
        };
      }),
      create: jest.fn(async (args: Record<string, unknown>) => {
        createdSources.push(args);
        return {
          id: 'source-1',
          metadata: (args.data as Record<string, unknown>)?.metadata,
        };
      }),
    },
    activity: {
      findUnique: jest.fn(async () => existingActivity),
      findFirst: jest.fn(async () => existingActivity),
      findMany: jest.fn(async () => []),
      update: jest.fn(async (args: Record<string, unknown>) => {
        updatedActivities.push(args);
        return {
          ...(existingActivity ?? { id: 42, userId: 'user-1' }),
          ...(args.data as Record<string, unknown>),
        };
      }),
      updateMany: jest.fn(async (args: Record<string, unknown>) => {
        updateManyActivities.push(args);
        const where = args.where as Record<string, unknown>;
        if (
          where?.sessionRpe === null &&
          existingActivity &&
          existingActivity.sessionRpe != null
        ) {
          return { count: 0 };
        }
        return { count: 1 };
      }),
      create: jest.fn(async (args: Record<string, unknown>) => {
        createdActivities.push(args);
        return {
          id: 101,
          hashId: 'hash-101',
          userId: 'user-1',
          ...(args.data as Record<string, unknown>),
        };
      }),
    },
    activityLap: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
      createMany: jest.fn(async () => ({ count: 0 })),
    },
    activityStrengthExercise: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
      findFirst: jest.fn(async () => null),
      create: jest.fn(async () => ({ id: 'strength-1' })),
    },
    activityStrengthSet: {
      count: jest.fn(async () => 0),
      createMany: jest.fn(async () => ({ count: 0 })),
    },
    activityParquetFile: {
      findMany: jest.fn(async () => []),
      deleteMany: jest.fn(async () => ({ count: 0 })),
      upsert: jest.fn(async () => ({ id: 'parquet-1' })),
    },
    storageObjectGarbage: {
      upsert: jest.fn(async () => ({ id: 'garbage-1' })),
    },
    activityZone: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityCoggan: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityBikeScore: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activitySwimScore: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityGOVSS: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityCalculatedPower: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
    },
    activityTrimp: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityVO2Max: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityTrainingEffect: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityPeakMetric: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityPerformanceTT: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityFitnessMetricsSnapshot: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
    },
    activityPolyline: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityPolylineSegment: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
    },
    activityAiReview: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    userBestMetric: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    userBestTT: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityMapThumbJob: {
      findUnique: jest.fn(async () => null),
      updateMany: jest.fn(async () => ({ count: 0 })),
    },
    activityThirdPartyMapping: {
      findUnique: jest.fn(async () => null),
      updateMany: jest.fn(async () => ({ count: 0 })),
      upsert: jest.fn(async () => ({ id: 'mapping-1' })),
    },
    thirdPartyActivity: {
      update: jest.fn(async () => ({ id: 7, state: 1 })),
    },
    $transaction: jest.fn(async (callback: (tx: unknown) => unknown) =>
      callback(prisma),
    ),
    $executeRawUnsafe: jest.fn(async () => 1),
    $queryRaw: jest.fn(async () => []),
  };

  const association = {
    resolve: jest.fn(async () =>
      existingActivity
        ? { activity: existingActivity, reason: 'source' as const }
        : { activity: null, reason: 'new' as const },
    ),
  } as unknown as ActivityAssociationService;

  const repositoryClient: PrismaService = Object.create(PrismaService.prototype);
  Object.assign(repositoryClient, prisma);
  const materializer = new CanonicalActivityMaterializer(
    prisma as never,
    { findIanaTimezone: jest.fn(() => 'UTC') } as never,
    {
      fromProvider: jest.fn(async () => null),
      resolve: jest.fn(async () => ({ code: 'ROAD_CYCLING' })),
      get: jest.fn(async () => null),
    } as never,
    {
      initializeFromAvailableSignals: jest.fn(async () => ({
        timezone: 'UTC',
      })),
      initializeFromCoordinateActivity: jest.fn(async () => undefined),
    } as never,
    association,
    new ActivityDatasetSelectorService(),
    new SensorFileQueryService(new SensorFileRepository(prisma as never)),
    new ActivityIngestService(prisma as never),
    new ImportingJobService(importingJobRepository(repositoryClient)),
  );

  return {
    materializer,
    prisma,
    createdActivities,
    updatedActivities,
    updateManyActivities,
    createdSources,
    upsertedSources,
  };
}

describe('trackswap@0.3.0 FIT metrics mapping, persistence, and sessionRpe guardrails', () => {
  it('decodes Garmin FIT workoutRpe (70 -> 7) and compact fitContext end-to-end into t_activity and t_activity_source.metadata', async () => {
    const buffer = encodeGarminFitBuffer({
      workoutRpe: 70,
      workoutFeel: 75,
      avgTemperature: 21,
      maxTemperature: 24,
      minTemperature: 19,
      totalTrainingEffect: 3.6,
      totalAnaerobicTrainingEffect: 1.4,
      recoveryHrBpm: 122,
      useChestStrap: true,
    });

    const decoded = await decodeTrackFile(buffer, {
      filename: 'garmin-ride.fit',
    });
    const trackSwapActivity = decoded.activity.activities?.[0];
    expect(trackSwapActivity).toBeDefined();

    const payload = mapTrackSwapActivityToCanonicalPayload({
      kind: 'FILE',
      sourceUid: 'file:garmin-ride-1',
      fileName: 'garmin-ride.fit',
      activity: trackSwapActivity!,
    });

    expect(payload.summary).toMatchObject({
      sessionRpe: 7,
      workoutFeel: 'strong',
      avgTemperatureC: 21,
      maxTemperatureC: 24,
      minTemperatureC: 19,
      aerobicTrainingEffect: 3.6,
      anaerobicTrainingEffect: 1.4,
      recoveryHrBpm: 122,
      recoveryHrDropBpm: 38,
      hrSourceKind: 'chest_strap',
      deviceName: 'garmin edge540',
      hasPowerMeter: true,
    });

    const fitContextJson = JSON.stringify(payload.metadata?.fitContext);
    expect(fitContextJson.length).toBeLessThan(500);
    expect(readActivityFitContext(payload.metadata)).toEqual({
      workoutFeel: 'strong',
      avgTemperatureC: 21,
      maxTemperatureC: 24,
      minTemperatureC: 19,
      aerobicTrainingEffect: 3.6,
      anaerobicTrainingEffect: 1.4,
      recoveryHrBpm: 122,
      recoveryHrDropBpm: 38,
      hrSourceKind: 'chest_strap',
      deviceName: 'garmin edge540',
      hasPowerMeter: true,
    });

    const harness = createMaterializerHarness();
    const result = await harness.materializer.materialize({
      itemJobId: 'job-1',
      userId: 'user-1',
      payload,
    });

    expect(result.created).toBe(true);
    expect(harness.createdActivities).toHaveLength(1);
    expect(
      (harness.createdActivities[0].data as Record<string, unknown>).sessionRpe,
    ).toBe(7);

    expect(harness.createdSources).toHaveLength(1);
    const persistedSourceMetadata = (
      harness.createdSources[0].data as Record<string, unknown>
    ).metadata;
    expect(readActivityFitContext(persistedSourceMetadata)).toEqual({
      workoutFeel: 'strong',
      avgTemperatureC: 21,
      maxTemperatureC: 24,
      minTemperatureC: 19,
      aerobicTrainingEffect: 3.6,
      anaerobicTrainingEffect: 1.4,
      recoveryHrBpm: 122,
      recoveryHrDropBpm: 38,
      hrSourceKind: 'chest_strap',
      deviceName: 'garmin edge540',
      hasPowerMeter: true,
    });
  });

  it('never overwrites an existing user or AI Coach session_rpe on dataset rebuild (commitStagedDataset)', async () => {
    const buffer = encodeGarminFitBuffer({ workoutRpe: 40, workoutFeel: 50 });
    const decoded = await decodeTrackFile(buffer, {
      filename: 'garmin-rebuild.fit',
    });
    const payload = mapTrackSwapActivityToCanonicalPayload({
      kind: 'GARMIN',
      sourceUid: 'garmin:123',
      fileName: 'garmin-rebuild.fit',
      activity: decoded.activity.activities![0],
    });
    expect(payload.summary.sessionRpe).toBe(4);

    const existingWithManualRpe = {
      id: 42,
      userId: 'user-1',
      sessionRpe: 9,
      sportType: 'CYCLING',
      sportDefinitionCode: 'ROAD_CYCLING',
      subSport: null,
      state: 1,
    };
    const harness = createMaterializerHarness({
      existingActivity: existingWithManualRpe,
      currentPrimary: null,
    });

    await harness.materializer.commitStagedDataset({
      token: {
        activityId: 42,
        expectedPrimarySourceId: null,
        canonicalSnapshotId: 'snapshot-1',
        sportDefinitionCode: 'ROAD_CYCLING',
        provider: 'garmin',
        quality: { version: 2, score: 100 } as never,
        matchingFields: {},
      },
      userId: 'user-1',
      payload,
      stagedParquetFiles: [],
    });

    expect(harness.updatedActivities).toHaveLength(1);
    const updateData = harness.updatedActivities[0].data as Record<
      string,
      unknown
    >;
    expect(updateData).not.toHaveProperty('sessionRpe');
  });

  it('backfills session_rpe during commitStagedDataset only when existing.sessionRpe is null', async () => {
    const buffer = encodeGarminFitBuffer({ workoutRpe: 60 });
    const decoded = await decodeTrackFile(buffer, {
      filename: 'garmin-backfill.fit',
    });
    const payload = mapTrackSwapActivityToCanonicalPayload({
      kind: 'GARMIN',
      sourceUid: 'garmin:124',
      fileName: 'garmin-backfill.fit',
      activity: decoded.activity.activities![0],
    });

    const harness = createMaterializerHarness({
      existingActivity: {
        id: 43,
        userId: 'user-1',
        sessionRpe: null,
        sportType: 'CYCLING',
        sportDefinitionCode: 'ROAD_CYCLING',
        subSport: null,
        state: 1,
      },
      currentPrimary: null,
    });

    await harness.materializer.commitStagedDataset({
      token: {
        activityId: 43,
        expectedPrimarySourceId: null,
        canonicalSnapshotId: 'snapshot-1',
        sportDefinitionCode: 'ROAD_CYCLING',
        provider: 'garmin',
        quality: { version: 2, score: 100 } as never,
        matchingFields: {},
      },
      userId: 'user-1',
      payload,
      stagedParquetFiles: [],
    });

    expect(harness.updatedActivities).toHaveLength(1);
    expect(
      (harness.updatedActivities[0].data as Record<string, unknown>).sessionRpe,
    ).toBe(6);
  });

  it('guards existing session_rpe and backfills null session_rpe on ASSOCIATED_NO_REBUILD re-sync', async () => {
    const payload: CanonicalActivityPayload = {
      source: {
        kind: 'GARMIN',
        provider: 'garmin',
        sourceUid: 'garmin:sync-1',
        sourceChecksum: 'checksum-same',
      },
      identity: {
        sourceUid: 'garmin:sync-1',
        dedupeKey: 'dedupe-sync-1',
        datasetChecksum: 'checksum-same',
      },
      summary: {
        sportType: 'RUN',
        startTime: '2026-12-01T08:00:00.000Z',
        endTime: '2026-12-01T08:30:00.000Z',
        sessionRpe: 5,
      },
      laps: [],
      records: [],
      lengths: [],
      metadata: { fitContext: { workoutFeel: 'normal' } },
    };

    const existingSource = {
      id: 'source-1',
      isPrimary: true,
      isActive: true,
      sourceKind: 'GARMIN',
      sourceChecksum: 'checksum-same',
      canonicalSnapshotId: 'snapshot-1',
      metadata: {
        datasetQuality: { version: 2, score: 10 },
      },
    };

    // Case 1: existing activity already has user-edited sessionRpe = 8 -> never overwrite
    const protectedHarness = createMaterializerHarness({
      existingActivity: {
        id: 50,
        userId: 'user-1',
        sessionRpe: 8,
        processingStatus: 'READY',
        state: 1,
      },
      existingSource,
      currentPrimary: existingSource,
    });
    const protectedResult = await protectedHarness.materializer.materialize({
      itemJobId: 'job-2',
      userId: 'user-1',
      payload,
    });
    expect(protectedResult.outcome).toBe('ASSOCIATED_NO_REBUILD');
    expect(protectedResult.activity.sessionRpe).toBe(8);
    expect(protectedHarness.updateManyActivities).toHaveLength(0);
    expect(protectedHarness.updatedActivities).toHaveLength(0);

    // Case 2: existing activity has sessionRpe = null -> backfill atomically with sessionRpe: null guard
    const backfillHarness = createMaterializerHarness({
      existingActivity: {
        id: 51,
        userId: 'user-1',
        sessionRpe: null,
        processingStatus: 'READY',
        state: 1,
      },
      existingSource,
      currentPrimary: existingSource,
    });
    const backfillResult = await backfillHarness.materializer.materialize({
      itemJobId: 'job-3',
      userId: 'user-1',
      payload,
    });
    expect(backfillResult.outcome).toBe('ASSOCIATED_NO_REBUILD');
    expect(backfillResult.activity.sessionRpe).toBe(5);
    expect(backfillHarness.updateManyActivities).toEqual([
      {
        where: { id: 51, userId: 'user-1', sessionRpe: null },
        data: { sessionRpe: 5 },
      },
    ]);
  });

  it('readActivityFitContext and readPrimaryActivityFitContext sanitize malformed metadata and omit empty fields', () => {
    expect(readActivityFitContext(null)).toBeUndefined();
    expect(readActivityFitContext({})).toBeUndefined();
    expect(
      readActivityFitContext({
        fitContext: {
          workoutFeel: 'invalid_level',
          avgTemperatureC: 127,
          aerobicTrainingEffect: 9.9,
          recoveryHrBpm: 999,
          hrSourceKind: 'radar',
        },
      }),
    ).toBeUndefined();

    const resolved = readPrimaryActivityFitContext([
      {
        isPrimary: false,
        metadata: {
          fitContext: { workoutFeel: 'weak', hrSourceKind: 'optical' },
        },
      },
      {
        isPrimary: true,
        metadata: {
          fitContext: {
            workoutFeel: 'strong',
            avgTemperatureC: 24,
            hrSourceKind: 'chest_strap',
            deviceName: 'garmin fr965',
            hasPowerMeter: false,
          },
        },
      },
    ]);
    expect(resolved).toEqual({
      workoutFeel: 'strong',
      avgTemperatureC: 24,
      hrSourceKind: 'chest_strap',
      deviceName: 'garmin fr965',
      hasPowerMeter: false,
    });
    expect(toCoachActivityFitContext(resolved)).toEqual({
      workoutFeel: 'strong',
      avgTemperatureC: 24,
      hrSourceKind: 'chest_strap',
    });
  });
});
