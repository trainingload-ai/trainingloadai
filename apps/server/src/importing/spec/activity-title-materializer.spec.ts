import { PrismaService } from '@/prisma/prisma.service';
import { describe, expect, it, jest } from '@jest/globals';
import { ActivityTitleSource } from '@prisma/client';
import { CanonicalActivityMaterializer } from '../canonical-activity.materializer';
import { ActivityAssociationService } from '../activity-association.service';
import { ActivityDatasetSelectorService } from '../activity-dataset-selector.service';
import { ImportingJobService } from '../importing-job.service';
import { importingJobRepository } from './importing-job.fixture';
import { SensorFileQueryService } from '../../sensor/sensor-file-query.service';
import { SensorFileRepository } from '../../sensor/persistence/sensor-file.repository';
import { ActivityIngestService } from '../../api/activity/activity-ingest.service';
import type { CanonicalActivityPayload } from '../canonical-activity.types';

function makePayload(overrides?: {
  kind?: 'INTERVALS_ICU' | 'GARMIN' | 'STRAVA';
  sourceUid?: string;
  externalId?: string;
  name?: string | null;
  timezone?: string | null;
  startTime?: string;
  sourceChecksum?: string;
}): CanonicalActivityPayload {
  return {
    source: {
      kind: overrides?.kind ?? 'INTERVALS_ICU',
      sourceUid: overrides?.sourceUid ?? 'intervals_icu:user-1:act-1#0',
      externalId: overrides?.externalId ?? 'act-1',
      accountRef: 'athlete-1',
      fileName: 'activity.fit',
      fileKey: 'activities/activity.fit',
      sourceChecksum: overrides?.sourceChecksum ?? 'checksum-1',
    },
    identity: {
      dedupeKey: 'dedupe-title-test',
      datasetChecksum: overrides?.sourceChecksum ?? 'checksum-1',
    },
    summary: {
      name: overrides?.name === undefined ? 'Morning Run' : overrides.name,
      sportType: 'RUN',
      startTime: overrides?.startTime ?? '2026-12-20T12:00:00.000Z',
      endTime: '2026-12-20T13:00:00.000Z',
      timezone:
        overrides?.timezone === undefined
          ? 'Asia/Shanghai'
          : overrides.timezone,
    },
    laps: [],
    metadata: { source: 'intervals_icu' },
  } as never;
}

function createHarness() {
  const prisma = {
    canonicalActivitySnapshot: {
      upsert: jest.fn(async () => ({ id: 'snapshot-1' })),
    },
    activitySource: {
      findUnique: jest.fn<(...args: unknown[]) => Promise<unknown>>(
        async () => null,
      ),
      findFirst: jest.fn<(...args: unknown[]) => Promise<unknown>>(
        async () => null,
      ),
      findMany: jest.fn<(...args: unknown[]) => Promise<unknown>>(
        async () => [],
      ),
      update: jest.fn<(...args: unknown[]) => Promise<unknown>>(
        async () => null,
      ),
      updateMany: jest.fn<(...args: unknown[]) => Promise<unknown>>(
        async () => ({ count: 0 }),
      ),
      upsert: jest.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
        id: 'source-1',
        metadata: {},
      })),
      create: jest.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
        id: 'source-1',
        metadata: {},
      })),
    },
    activity: {
      findUnique: jest.fn<(...args: unknown[]) => Promise<unknown>>(
        async () => null,
      ),
      findFirst: jest.fn<(...args: unknown[]) => Promise<unknown>>(
        async () => null,
      ),
      findMany: jest.fn<(...args: unknown[]) => Promise<unknown>>(
        async () => [],
      ),
      update: jest.fn<(...args: unknown[]) => Promise<unknown>>(
        async (args: unknown) => {
          const { data } = args as { data: Record<string, unknown> };
          return { id: 42, userId: 'user-1', ...data };
        },
      ),
      updateMany: jest.fn<(...args: unknown[]) => Promise<unknown>>(
        async () => ({ count: 1 }),
      ),
      create: jest.fn<(...args: unknown[]) => Promise<unknown>>(
        async (args: unknown) => {
          const { data } = args as { data: Record<string, unknown> };
          return { id: 100, hashId: 'hash-100', ...data };
        },
      ),
    },
    activityLap: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
      createMany: jest.fn(async () => ({ count: 0 })),
    },
    activityParquetFile: {
      findMany: jest.fn(async () => []),
      deleteMany: jest.fn(async () => ({ count: 0 })),
      upsert: jest.fn(async () => ({ id: 'parquet-1' })),
    },
    activityMapThumbJob: {
      findUnique: jest.fn(async () => null),
      updateMany: jest.fn(async () => ({ count: 0 })),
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
    activityTrainingEffect: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
    },
    activityPeakMetric: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityPerformanceTT: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityLthrObservation: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
    },
    activityMetricDistribution: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
    },
    activityTerrainSummary: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
    },
    activityPolyline: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityPolylineSegment: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
    },
    activityAnalysisSegments: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
    },
    activityFitnessMetricsSnapshot: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
    },
    activityAiReview: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    userBestMetric: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    userBestTT: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityThirdPartyMapping: {
      findUnique: jest.fn(async () => null),
      findFirst: jest.fn(async () => null),
      create: jest.fn(async () => ({ id: 'map-1' })),
      update: jest.fn(async () => ({ id: 'map-1' })),
      updateMany: jest.fn(async () => ({ count: 0 })),
      upsert: jest.fn(async () => ({ id: 'map-1' })),
    },
    thirdPartyActivity: {
      update: jest.fn(async () => ({ id: 7, state: 1 })),
    },
    $executeRaw: jest.fn(async () => 1),
    $executeRawUnsafe: jest.fn(async () => 1),
    $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb(prisma),
    ),
  };

  const timezoneInference = {
    inferTimezone: jest.fn(async () => null),
  };
  const sportCatalog = {
    fromProvider: jest.fn(async () => null),
    resolve: jest.fn(async () => ({ code: 'ROAD_RUNNING' })),
    get: jest.fn(async () => ({
      code: 'ROAD_RUNNING',
      family: 'RUN',
      active: true,
    })),
  };
  const timezoneInitializer = {
    initializeFromAvailableSignals: jest.fn(async () => ({
      timezone: 'Asia/Shanghai',
    })),
    initializeFromCoordinateActivity: jest.fn(async () => undefined),
  };
  const association = {
    resolve: jest.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
      activity: null,
      reason: 'new',
      mappingType: null,
      confidence: null,
      matchingFields: {},
    })),
  };
  const datasetSelector = new ActivityDatasetSelectorService();
  const sensorFiles = new SensorFileQueryService(
    new SensorFileRepository(prisma as never),
  );
  const ingest = new ActivityIngestService(prisma as never);
  const repositoryClient: PrismaService = Object.create(PrismaService.prototype);
  Object.assign(repositoryClient, prisma);
  const jobs = new ImportingJobService(importingJobRepository(repositoryClient));

  const materializer = new CanonicalActivityMaterializer(
    prisma as never,
    timezoneInference as never,
    sportCatalog as never,
    timezoneInitializer as never,
    association as unknown as ActivityAssociationService,
    datasetSelector,
    sensorFiles,
    ingest,
    jobs,
  );

  return { prisma, association, materializer };
}

describe('CanonicalActivityMaterializer title provenance and merge priority', () => {
  it('trims provider titles and writes PROVIDER_DEFAULT / PROVIDER_CUSTOM / AUTO on creation', async () => {
    const { prisma, materializer } = createHarness();

    await materializer.materialize({
      itemJobId: 'item-1',
      userId: 'user-1',
      payload: makePayload({ name: '  Lunch Run  ' }),
    });
    expect(prisma.activity.create).toHaveBeenLastCalledWith({
      data: expect.objectContaining({
        activityName: 'Lunch Run',
        titleSource: ActivityTitleSource.PROVIDER_DEFAULT,
        originalTitle: 'Lunch Run',
      }),
    });

    await materializer.materialize({
      itemJobId: 'item-1',
      userId: 'user-1',
      payload: makePayload({ name: '  奥森 10km 节奏跑  ' }),
    });
    expect(prisma.activity.create).toHaveBeenLastCalledWith({
      data: expect.objectContaining({
        activityName: '奥森 10km 节奏跑',
        titleSource: ActivityTitleSource.PROVIDER_CUSTOM,
        originalTitle: '奥森 10km 节奏跑',
      }),
    });

    await materializer.materialize({
      itemJobId: 'item-1',
      userId: 'user-1',
      payload: makePayload({ name: '   ', timezone: 'Asia/Shanghai' }),
    });
    expect(prisma.activity.create).toHaveBeenLastCalledWith({
      data: expect.objectContaining({
        activityName: 'Evening Run',
        titleSource: ActivityTitleSource.AUTO,
        originalTitle: null,
      }),
    });
  });

  it('upgrades AUTO -> PROVIDER_CUSTOM on PRIMARY_REBUILT (commitStagedDataset) and never overwrites USER_CUSTOM', async () => {
    const { prisma, materializer } = createHarness();

    // Case 1: AUTO -> PROVIDER_CUSTOM across sources
    prisma.activity.findFirst.mockResolvedValueOnce({
      id: 42,
      userId: 'user-1',
      activityName: 'Evening Run',
      titleSource: ActivityTitleSource.AUTO,
      originalTitle: null,
      sessionRpe: null,
      sportType: 'RUN',
      sportDefinitionCode: 'ROAD_RUNNING',
      subSport: null,
      state: 1,
    });
    prisma.activitySource.findFirst.mockResolvedValueOnce({
      id: 'source-garmin',
      sourceKind: 'GARMIN',
      sourceUid: 'garmin:user-1:g1',
      canonicalSnapshot: { payload: null },
    });

    await materializer.commitStagedDataset({
      token: {
        activityId: 42,
        expectedPrimarySourceId: 'source-garmin',
        canonicalSnapshotId: 'snapshot-2',
        sportDefinitionCode: 'ROAD_RUNNING',
        provider: 'intervals_icu',
        quality: {} as never,
        matchingFields: {},
      },
      userId: 'user-1',
      payload: makePayload({ name: '  Morning tempo with club  ' }),
      stagedParquetFiles: [],
    });

    expect(prisma.activity.update).toHaveBeenLastCalledWith({
      where: { id: 42 },
      data: expect.objectContaining({
        activityName: 'Morning tempo with club',
        titleSource: ActivityTitleSource.PROVIDER_CUSTOM,
        originalTitle: 'Morning tempo with club',
      }),
    });

    // Case 2: USER_CUSTOM is completely immune to PRIMARY_REBUILT
    prisma.activity.findFirst.mockResolvedValueOnce({
      id: 42,
      userId: 'user-1',
      activityName: 'My PB 10k',
      titleSource: ActivityTitleSource.USER_CUSTOM,
      originalTitle: 'Evening Run',
      sessionRpe: null,
      sportType: 'RUN',
      sportDefinitionCode: 'ROAD_RUNNING',
      subSport: null,
      state: 1,
    });
    prisma.activitySource.findFirst.mockResolvedValueOnce({
      id: 'source-strava',
      sourceKind: 'INTERVALS_ICU',
      sourceUid: 'intervals_icu:user-1:act-1#0',
      canonicalSnapshot: { payload: null },
    });

    await materializer.commitStagedDataset({
      token: {
        activityId: 42,
        expectedPrimarySourceId: 'source-strava',
        canonicalSnapshotId: 'snapshot-3',
        sportDefinitionCode: 'ROAD_RUNNING',
        provider: 'intervals_icu',
        quality: {} as never,
        matchingFields: {},
      },
      userId: 'user-1',
      payload: makePayload({ name: 'Upstream Override Attempt' }),
      stagedParquetFiles: [],
    });

    const lastUpdateCall = (
      prisma.activity.update.mock.calls.at(-1)?.[0] as {
        data: Record<string, unknown>;
      }
    ).data;
    expect(lastUpdateCall.activityName).toBeUndefined();
    expect(lastUpdateCall.titleSource).toBeUndefined();
    expect(lastUpdateCall.originalTitle).toBeUndefined();
  });

  it('upgrades AUTO -> PROVIDER_CUSTOM on ASSOCIATED_NO_REBUILD and protects USER_CUSTOM', async () => {
    const { prisma, association, materializer } = createHarness();

    const existingAutoActivity = {
      id: 42,
      userId: 'user-1',
      activityName: 'Evening Run',
      titleSource: ActivityTitleSource.AUTO,
      originalTitle: null,
      sessionRpe: 6,
      processingStatus: 'READY',
      sportType: 'RUN',
      sportDefinitionCode: 'ROAD_RUNNING',
    };
    const primaryGarminSource = {
      id: 'source-garmin',
      activityId: 42,
      sourceKind: 'GARMIN',
      sourceUid: 'garmin:user-1:g1',
      isPrimary: true,
      isActive: true,
      sourceChecksum: 'checksum-1',
      canonicalSnapshotId: 'snap-garmin',
      metadata: {
        datasetQuality: {
          version: 2,
          recordCount: 3600,
          hasHeartRate: true,
          hasPower: true,
          hasGps: true,
          hasCadence: true,
          hasElevation: true,
          hasPace: true,
          lapCount: 5,
          strengthSetCount: 0,
        },
      },
      canonicalSnapshot: {
        payload: null,
        itemJob: null,
      },
    };

    association.resolve.mockResolvedValueOnce({
      activity: existingAutoActivity,
      reason: 'cross_source_window',
      mappingType: 'AUTO_TIME_WINDOW',
      confidence: 0.95,
      matchingFields: {},
    });
    prisma.activitySource.findUnique.mockResolvedValueOnce(null);
    prisma.activitySource.findFirst.mockResolvedValueOnce(primaryGarminSource);

    const res = await materializer.materialize({
      itemJobId: 'item-1',
      userId: 'user-1',
      payload: makePayload({
        kind: 'STRAVA',
        sourceUid: 'strava:user-1:s1',
        name: '上海 跑步',
      }),
    });

    expect(res.outcome).toBe('ASSOCIATED_NO_REBUILD');
    expect(prisma.activity.updateMany).toHaveBeenCalledWith({
      where: {
        id: 42,
        userId: 'user-1',
        OR: [
          { titleSource: null },
          { titleSource: { not: ActivityTitleSource.USER_CUSTOM } },
        ],
      },
      data: {
        activityName: '上海 跑步',
        titleSource: ActivityTitleSource.PROVIDER_CUSTOM,
        originalTitle: '上海 跑步',
      },
    });
    expect(res.activity.activityName).toBe('上海 跑步');
    expect(res.activity.titleSource).toBe(ActivityTitleSource.PROVIDER_CUSTOM);

    // Now verify USER_CUSTOM is never touched on ASSOCIATED_NO_REBUILD
    prisma.activity.updateMany.mockClear();
    association.resolve.mockResolvedValueOnce({
      activity: {
        ...existingAutoActivity,
        activityName: 'Evening Run',
        titleSource: ActivityTitleSource.USER_CUSTOM,
      },
      reason: 'cross_source_window',
      mappingType: 'AUTO_TIME_WINDOW',
      confidence: 0.95,
      matchingFields: {},
    });
    prisma.activitySource.findUnique.mockResolvedValueOnce(null);
    prisma.activitySource.findFirst.mockResolvedValueOnce(primaryGarminSource);

    const protectedRes = await materializer.materialize({
      itemJobId: 'item-1',
      userId: 'user-1',
      payload: makePayload({
        kind: 'STRAVA',
        sourceUid: 'strava:user-1:s2',
        name: 'Strava Custom Title',
      }),
    });
    expect(protectedRes.outcome).toBe('ASSOCIATED_NO_REBUILD');
    expect(prisma.activity.updateMany).not.toHaveBeenCalled();
    expect(protectedRes.activity.activityName).toBe('Evening Run');
  });

  it('P2-2: allows a secondary source that contributed PROVIDER_CUSTOM to update its own title while blocking cross-source overrides', async () => {
    const { prisma, association, materializer } = createHarness();
    const primaryGarminSource = {
      id: 'source-garmin',
      activityId: 42,
      sourceKind: 'GARMIN',
      sourceUid: 'garmin:user-1:g1',
      isPrimary: true,
      isActive: true,
      sourceChecksum: 'checksum-garmin',
      canonicalSnapshotId: 'snap-garmin',
      metadata: {
        datasetQuality: {
          version: 2,
          recordCount: 3600,
          hasHeartRate: true,
          hasPower: true,
          hasGps: true,
          hasCadence: true,
          hasElevation: true,
          hasPace: true,
          lapCount: 5,
          strengthSetCount: 0,
        },
      },
      canonicalSnapshot: { payload: null, itemJob: null },
    };

    const activityWithStravaTitle = {
      id: 42,
      userId: 'user-1',
      activityName: 'Morning Run A',
      titleSource: ActivityTitleSource.PROVIDER_CUSTOM,
      originalTitle: 'Morning Run A',
      sessionRpe: 6,
      processingStatus: 'READY',
      sportType: 'RUN',
      sportDefinitionCode: 'ROAD_RUNNING',
    };

    // 1. Same secondary Strava source renames "Morning Run A" -> "Morning Run B"
    association.resolve.mockResolvedValueOnce({
      activity: activityWithStravaTitle,
      reason: 'source_identity',
      mappingType: 'EXTERNAL_ID',
      confidence: 1,
      matchingFields: {},
    });
    prisma.activitySource.findUnique.mockResolvedValueOnce({
      id: 'source-strava',
      activityId: 42,
      sourceKind: 'STRAVA',
      sourceUid: 'strava:user-1:s1',
      isPrimary: false,
      isActive: true,
      metadata: { canonicalTitle: 'Morning Run A' },
      canonicalSnapshot: { payload: { summary: { name: 'Morning Run A' } } },
    });
    prisma.activitySource.findFirst.mockResolvedValueOnce(primaryGarminSource);

    const renamed = await materializer.materialize({
      itemJobId: 'item-1',
      userId: 'user-1',
      payload: makePayload({
        kind: 'STRAVA',
        sourceUid: 'strava:user-1:s1',
        name: 'Morning Run B',
      }),
    });
    expect(renamed.outcome).toBe('ASSOCIATED_NO_REBUILD');
    expect(prisma.activity.updateMany).toHaveBeenCalledWith({
      where: {
        id: 42,
        userId: 'user-1',
        OR: [
          { titleSource: null },
          { titleSource: { not: ActivityTitleSource.USER_CUSTOM } },
        ],
      },
      data: {
        activityName: 'Morning Run B',
        titleSource: ActivityTitleSource.PROVIDER_CUSTOM,
        originalTitle: 'Morning Run B',
      },
    });

    // 2. A different cross-source (Intervals.icu) must NOT overwrite Strava's "Morning Run B"
    prisma.activity.updateMany.mockClear();
    association.resolve.mockResolvedValueOnce({
      activity: {
        ...activityWithStravaTitle,
        activityName: 'Morning Run B',
        originalTitle: 'Morning Run B',
      },
      reason: 'cross_source_window',
      mappingType: 'AUTO_TIME_WINDOW',
      confidence: 0.95,
      matchingFields: {},
    });
    prisma.activitySource.findUnique.mockResolvedValueOnce(null);
    prisma.activitySource.findFirst.mockResolvedValueOnce(primaryGarminSource);

    const blocked = await materializer.materialize({
      itemJobId: 'item-1',
      userId: 'user-1',
      payload: makePayload({
        kind: 'INTERVALS_ICU',
        sourceUid: 'intervals_icu:user-1:i99',
        name: 'Intervals Override Attempt',
      }),
    });
    expect(blocked.outcome).toBe('ASSOCIATED_NO_REBUILD');
    expect(prisma.activity.updateMany).not.toHaveBeenCalled();
  });

  it('P2-4: uses activity/user fallback timezone during PRIMARY_REBUILT when existing title and summary timezone are empty', async () => {
    const { prisma, materializer } = createHarness();
    prisma.activity.findFirst.mockResolvedValueOnce({
      id: 42,
      userId: 'user-1',
      activityName: null,
      titleSource: ActivityTitleSource.AUTO,
      originalTitle: null,
      timezone: null,
      sessionRpe: null,
      sportType: 'RUN',
      sportDefinitionCode: 'ROAD_RUNNING',
      subSport: null,
      state: 1,
    });
    prisma.activitySource.findFirst.mockResolvedValueOnce({
      id: 'source-garmin',
      sourceKind: 'GARMIN',
      sourceUid: 'garmin:user-1:g1',
      canonicalSnapshot: { payload: null },
    });

    await materializer.commitStagedDataset({
      token: {
        activityId: 42,
        expectedPrimarySourceId: 'source-garmin',
        canonicalSnapshotId: 'snapshot-4',
        sportDefinitionCode: 'ROAD_RUNNING',
        provider: 'garmin',
        quality: {} as never,
        matchingFields: {},
      },
      userId: 'user-1',
      payload: makePayload({
        kind: 'GARMIN',
        sourceUid: 'garmin:user-1:g1',
        name: null,
        timezone: null,
        startTime: '2026-12-20T12:00:00.000Z',
      }),
      stagedParquetFiles: [],
    });

    expect(prisma.activity.update).toHaveBeenLastCalledWith({
      where: { id: 42 },
      data: expect.objectContaining({
        activityName: 'Evening Run',
        titleSource: ActivityTitleSource.AUTO,
        originalTitle: null,
      }),
    });
  });
});
