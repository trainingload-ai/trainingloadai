import { importingJobRepository } from '@/importing/spec/importing-job.fixture';
import { ImportingJobService } from '../importing-job.service';
import { describe, expect, it, jest } from '@jest/globals';
import { CanonicalActivityMaterializer } from '../canonical-activity.materializer';
import { ActivityAssociationService } from '../activity-association.service';
import { ActivityDatasetSelectorService } from '../activity-dataset-selector.service';
import { SensorFileQueryService } from '../../sensor/sensor-file-query.service';
import { SensorFileRepository } from '../../sensor/persistence/sensor-file.repository';
import { ActivityIngestService } from '../../api/activity/activity-ingest.service';
import type { CanonicalActivityPayload } from '../canonical-activity.types';
import { datasetRepairFingerprint } from '../activity-dataset-repair';

function intervalsPayload(): CanonicalActivityPayload {
  return {
    source: {
      kind: 'INTERVALS_ICU',
      sourceUid: 'intervals_icu:user-1:i166508699#0',
      externalId: 'i166508699',
      accountRef: 'athlete-1',
      fileName: 'activity.fit',
      fileKey: 'activities/activity.fit',
    },
    identity: { dedupeKey: 'canonical-dedupe-key' },
    summary: {
      name: 'Morning Run',
      sportType: 'RUN',
      startTime: '2026-07-20T06:00:00.000Z',
      endTime: '2026-07-20T07:00:00.000Z',
    },
    laps: [],
    metadata: { source: 'intervals_icu' },
  } as never;
}

function legacyActivity() {
  return {
    id: 42,
    userId: 'user-1',
    thirdPartyProvider: 'intervals_icu',
    thirdPartyActivityId: 'i166508699',
    sportDefinitionCode: null,
  };
}

function createMaterializerPrisma(overrides?: Record<string, unknown>) {
  const prisma = {
    canonicalActivitySnapshot: {
      upsert: jest.fn(async (_input: { create: object; update: object }) => ({
        id: 'snapshot-1',
      })),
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
      })),
      create: jest.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
        id: 'source-1',
      })),
    },
    activity: {
      findUnique: jest.fn<(...args: unknown[]) => Promise<unknown>>(
        async () => null,
      ),
      findFirst: jest.fn<(...args: unknown[]) => Promise<unknown>>(async () =>
        legacyActivity(),
      ),
      findMany: jest.fn<(...args: unknown[]) => Promise<unknown>>(
        async () => [],
      ),
      update: jest.fn<(...args: unknown[]) => Promise<unknown>>(async () =>
        legacyActivity(),
      ),
      create: jest.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
        ...legacyActivity(),
        id: 100,
        thirdPartyActivityId: null,
      })),
    },
    activityLap: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
      createMany: jest.fn(async () => ({ count: 0 })),
    },
    activityStrengthExercise: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
      findFirst: jest.fn(async () => null),
      create: jest.fn(async () => ({ id: 'strength-exercise-1' })),
    },
    activityStrengthSet: {
      count: jest.fn(async () => 0),
      createMany: jest.fn(async () => ({ count: 1 })),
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
    activityTrainingEffect: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
    },
    activityPeakMetric: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    activityPerformanceTT: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
    },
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
    $transaction: jest.fn(async (callback: (client: never) => unknown) =>
      callback(prisma as never),
    ),
    $executeRawUnsafe: jest.fn(async () => 1),
    ...overrides,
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
    initializeFromAvailableSignals: jest.fn<
      (...args: unknown[]) => Promise<unknown>
    >(async () => ({ timezone: null, initialized: false, source: 'NONE' })),
    initializeFromCoordinateActivity: jest.fn(async () => undefined),
  };
  return {
    prisma,
    timezoneInitializer,
    materializer: new CanonicalActivityMaterializer(
      prisma as never,
      {} as never,
      sportCatalog as never,
      timezoneInitializer as never,
      new ActivityAssociationService(prisma as never),
      new ActivityDatasetSelectorService(),
      new SensorFileQueryService(new SensorFileRepository(prisma as never)),
      new ActivityIngestService(prisma as never),
      new ImportingJobService(importingJobRepository(prisma as never)),
    ),
  };
}

describe('CanonicalActivityMaterializer sport resolution', () => {
  it('stages the first dataset and fences its delayed publication after lease takeover', async () => {
    const owner = {
      id: 'new-item',
      userId: 'user-1',
      sourceKind: 'INTERVALS_ICU',
      sourceObjectId: 'source-object-1',
      sourceRevision: 'r1',
      sourceRef: {
        authorization: {
          connectionId: 'connection-1',
          userId: 'user-1',
          athleteId: 'athlete-1',
          revision: 'grant',
        },
      },
      sourceObject: {
        sourceUid: 'source-root',
        importRevision: 'r1',
        importRevokedAt: null,
      },
    };
    const { prisma, materializer } = createMaterializerPrisma({
      $executeRaw: jest.fn(async () => 1),
      $queryRaw: jest.fn(async () => []),
      t_user: {
        findUnique: jest.fn(async () => ({ accountDeletionRequestedAt: null })),
      },
      externalProviderConnection: {
        findUnique: jest.fn(async () => ({
          id: 'connection-1',
          userId: 'user-1',
          provider: 'intervals_icu',
          status: 'ACTIVE',
          externalAthleteId: 'athlete-1',
          credentialFingerprint: 'grant',
        })),
      },
      importSourceObject: { update: jest.fn(async () => ({})) },
      importItemJob: {
        findUnique: jest.fn(async () => owner),
        findFirst: jest.fn(async () => owner),
      },
    });
    prisma.activity.findFirst.mockResolvedValue(null);
    const payload = intervalsPayload();
    const result = await materializer.materialize({
      itemJobId: 'new-item',
      itemLockToken: 'r1-worker',
      userId: 'user-1',
      sourceObjectId: 'source-object-1',
      payload,
    });
    expect(result.created).toBe(true);
    expect(result.pendingCommit).toMatchObject({
      expectedPrimarySourceId: 'source-1',
      canonicalSnapshotId: 'snapshot-1',
    });
    (prisma as any).importItemJob.findFirst.mockResolvedValue(null);
    await expect(
      materializer.commitStagedDataset({
        token: result.pendingCommit!,
        userId: 'user-1',
        sourceObjectId: 'source-object-1',
        payload,
        stagedParquetFiles: [],
        itemJobId: 'new-item',
        itemLockToken: 'r1-worker',
      }),
    ).rejects.toThrow('IMPORT_ITEM_LEASE_LOST');
    expect(prisma.activityParquetFile.upsert).not.toHaveBeenCalled();
  });

  it('normalizes an unknown family before storing the canonical snapshot and activity', async () => {
    const { prisma, materializer } = createMaterializerPrisma();
    jest
      .spyOn(materializer, 'resolveSportDefinitionCode')
      .mockResolvedValue('INDOOR_CYCLING');
    (materializer as any).sportCatalog.get.mockResolvedValue({
      code: 'INDOOR_CYCLING',
      family: 'CYCLING',
      active: true,
    });
    const payload = intervalsPayload();
    payload.summary.sportType = 'UNKNOWN';
    payload.source.externalId = undefined;
    payload.source.sourceChecksum = 'unchanged-raw-source-checksum';
    await materializer.materialize({
      itemJobId: 'sport-repair-item',
      userId: 'user-1',
      payload,
    });
    const snapshot = (
      prisma.canonicalActivitySnapshot.upsert.mock.calls[0][0] as any
    ).create;
    expect(snapshot.payload.summary.sportType).toBe('CYCLING');
    expect(snapshot.payload.source.sourceChecksum).toBe(
      'unchanged-raw-source-checksum',
    );
    expect(snapshot.payload.identity.dedupeKey).not.toBe(
      payload.identity.dedupeKey,
    );
    expect(prisma.activity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          sportType: 'CYCLING',
          sportDefinitionCode: 'INDOOR_CYCLING',
        }),
      }),
    );
    expect(payload.summary.sportType).toBe('UNKNOWN');
  });
  it('prefers the TrackSwap sport + FIT sub sport combination for uploads', async () => {
    const sportCatalog = {
      fromProvider: jest.fn(
        async (args: {
          provider?: string;
          externalCode?: string;
          externalSubCode?: string;
        }) =>
          args.provider === 'upload' &&
          args.externalCode === 'cycling' &&
          args.externalSubCode === 'indoor_cycling'
            ? { sport: { code: 'INDOOR_CYCLING' } }
            : null,
      ),
      resolve: jest.fn(async () => ({ code: 'ROAD_CYCLING' })),
    };
    const materializer = new CanonicalActivityMaterializer(
      {} as never,
      {} as never,
      sportCatalog as never,
      {} as never,
      {} as never,
      {} as never,
      new SensorFileQueryService(new SensorFileRepository({} as never)),
      new ActivityIngestService({} as never),
      new ImportingJobService(importingJobRepository({} as never)),
    );

    const code = await materializer.resolveSportDefinitionCode(
      {
        summary: { sportType: 'CYCLING' },
        metadata: {
          trackswapSport: 'cycling',
          trackswapSubSportRaw: 'indoor_cycling',
        },
      } as never,
      null,
    );

    expect(code).toBe('INDOOR_CYCLING');
    expect(sportCatalog.fromProvider).toHaveBeenCalledWith({
      provider: 'upload',
      externalCode: 'cycling',
      externalSubCode: 'indoor_cycling',
    });
  });

  it('checks third-party provider sport codes before generic upload/trackswap fallback (CI-19A-2)', async () => {
    const providerTable: Record<string, string> = {
      'strava:Walk': 'WALKING',
      'strava:Hike': 'HIKING',
      'strava:TrailRun': 'TRAIL_RUNNING',
      'strava:VirtualRide': 'INDOOR_CYCLING',
      'strava:GravelRide': 'GRAVEL_CYCLING',
      'strava:MountainBikeRide': 'MOUNTAIN_BIKING',
      'upload:RUN': 'ROAD_RUNNING',
      'upload:CYCLING': 'ROAD_CYCLING',
    };
    const fromProvider = jest.fn(
      async ({
        provider,
        externalCode,
      }: {
        provider: string;
        externalCode: string;
      }) => {
        const mapped = providerTable[`${provider}:${externalCode}`];
        return mapped ? { sport: { code: mapped } } : null;
      },
    );
    const sportCatalog = {
      fromProvider,
      get: jest.fn(async (code: string) => ({ code, active: true })),
      resolve: jest.fn(async () => ({ code: 'OTHER' })),
    };
    const materializer = new CanonicalActivityMaterializer(
      {} as never,
      {} as never,
      sportCatalog as never,
      {} as never,
      {} as never,
      {} as never,
      new SensorFileQueryService(new SensorFileRepository({} as never)),
      new ActivityIngestService({} as never),
      new ImportingJobService(importingJobRepository({} as never)),
    );

    const cases = [
      {
        sportType: 'RUN',
        trackswapSport: 'RUN',
        providerSportType: 'Walk',
        expected: 'WALKING',
      },
      {
        sportType: 'RUN',
        trackswapSport: 'RUN',
        providerSportType: 'Hike',
        expected: 'HIKING',
      },
      {
        sportType: 'RUN',
        trackswapSport: 'RUN',
        providerSportType: 'TrailRun',
        expected: 'TRAIL_RUNNING',
      },
      {
        sportType: 'CYCLING',
        trackswapSport: 'CYCLING',
        providerSportType: 'VirtualRide',
        expected: 'INDOOR_CYCLING',
      },
      {
        sportType: 'CYCLING',
        trackswapSport: 'CYCLING',
        providerSportType: 'GravelRide',
        expected: 'GRAVEL_CYCLING',
      },
      {
        sportType: 'CYCLING',
        trackswapSport: 'CYCLING',
        providerSportType: 'MountainBikeRide',
        expected: 'MOUNTAIN_BIKING',
      },
    ];

    for (const c of cases) {
      fromProvider.mockClear();
      const code = await materializer.resolveSportDefinitionCode(
        {
          summary: { sportType: c.sportType },
          metadata: {
            trackswapSport: c.trackswapSport,
            providerSportType: c.providerSportType,
          },
        } as never,
        'strava' as never,
      );
      expect(code).toBe(c.expected);
      expect(fromProvider).toHaveBeenNthCalledWith(1, {
        provider: 'strava',
        externalCode: c.providerSportType,
      });
    }
  });
});

describe('CanonicalActivityMaterializer provider identity reuse', () => {
  it('preserves BIDIRECTIONAL when an exported mapping is imported again', async () => {
    const { prisma, materializer } = createMaterializerPrisma();
    prisma.activityThirdPartyMapping.findUnique.mockResolvedValue({
      activityId: 42,
      syncDirection: 'BIDIRECTIONAL',
    });

    await (
      materializer as unknown as {
        upsertThirdPartyMapping: (...args: unknown[]) => unknown;
      }
    ).upsertThirdPartyMapping({
      activityId: 42,
      thirdPartyActivityId: 7,
      isPrimary: true,
    });

    expect(prisma.activityThirdPartyMapping.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          syncDirection: 'BIDIRECTIONAL',
        }),
      }),
    );
    expect(prisma.thirdPartyActivity.update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: { state: 1 },
    });
    expect(prisma.activityThirdPartyMapping.updateMany).toHaveBeenCalledWith({
      where: {
        activityId: 42,
        thirdPartyActivityId: { not: 7 },
        isActive: true,
        isPrimary: true,
      },
      data: { isPrimary: false },
    });
  });

  it('clears legacy provider primary mappings when FILE becomes primary', async () => {
    const { prisma, materializer } = createMaterializerPrisma();

    await (
      materializer as unknown as {
        upsertThirdPartyMapping: (...args: unknown[]) => unknown;
      }
    ).upsertThirdPartyMapping({
      activityId: 42,
      isPrimary: true,
    });

    expect(prisma.activityThirdPartyMapping.updateMany).toHaveBeenCalledWith({
      where: {
        activityId: 42,
        isActive: true,
        isPrimary: true,
      },
      data: { isPrimary: false },
    });
    expect(prisma.activityThirdPartyMapping.upsert).not.toHaveBeenCalled();
  });

  it('rebuilds an unchanged primary dataset when the prior materialization is incomplete', async () => {
    const incomplete = {
      ...legacyActivity(),
      processingStatus: 'MATERIALIZED',
    };
    const primarySource = {
      id: 'source-1',
      activityId: incomplete.id,
      isPrimary: true,
      isActive: true,
      sourceChecksum: 'checksum-1',
      activity: incomplete,
      metadata: null,
      canonicalSnapshot: null,
    };
    const { prisma, materializer } = createMaterializerPrisma();
    prisma.activitySource.findUnique.mockResolvedValue(primarySource);
    prisma.activitySource.findFirst.mockResolvedValue(primarySource);
    prisma.activitySource.upsert.mockResolvedValue(primarySource);
    prisma.activity.update.mockResolvedValue(incomplete);

    await expect(
      materializer.materialize({
        itemJobId: 'item-retry',
        batchJobId: 'batch-1',
        sourceObjectId: 'source-object-1',
        userId: 'user-1',
        payload: {
          ...intervalsPayload(),
          source: {
            ...intervalsPayload().source,
            sourceChecksum: 'checksum-1',
          },
        },
      }),
    ).resolves.toMatchObject({
      created: false,
      shouldRebuild: true,
      primaryChanged: false,
      primaryDatasetChanged: false,
      outcome: 'PRIMARY_REBUILT',
    });

    expect(prisma.activity.update).not.toHaveBeenCalled();
    expect(prisma.activitySource.upsert).not.toHaveBeenCalled();
  });

  it('does not rebuild an unchanged primary dataset that is already ready', async () => {
    const ready = { ...legacyActivity(), processingStatus: 'READY' };
    const primarySource = {
      id: 'source-1',
      activityId: ready.id,
      isPrimary: true,
      isActive: true,
      sourceChecksum: 'checksum-1',
      activity: ready,
      metadata: null,
      canonicalSnapshot: null,
    };
    const { prisma, materializer } = createMaterializerPrisma();
    prisma.activitySource.findUnique.mockResolvedValue(primarySource);
    prisma.activitySource.findFirst.mockResolvedValue(primarySource);
    prisma.activitySource.upsert.mockResolvedValue(primarySource);

    await expect(
      materializer.materialize({
        itemJobId: 'item-repeat',
        userId: 'user-1',
        payload: {
          ...intervalsPayload(),
          source: {
            ...intervalsPayload().source,
            sourceChecksum: 'checksum-1',
          },
        },
      }),
    ).resolves.toMatchObject({
      shouldRebuild: false,
      outcome: 'ASSOCIATED_NO_REBUILD',
    });
  });

  it('rebuilds the same raw primary dataset when parser enrichment adds strength sets', async () => {
    const ready = { ...legacyActivity(), processingStatus: 'READY' };
    const enrichedPayload = {
      ...intervalsPayload(),
      source: {
        ...intervalsPayload().source,
        sourceChecksum: 'same-raw-checksum',
      },
      strengthSets: [
        {
          sequenceIndex: 0,
          setType: 'ACTIVE',
          durationSeconds: 30,
          repetitions: 10,
          exercises: [{ category: 'squat' }],
        },
      ],
    } as CanonicalActivityPayload;
    const primarySource = {
      id: 'source-1',
      activityId: ready.id,
      isPrimary: true,
      isActive: true,
      sourceChecksum: 'same-raw-checksum',
      activity: ready,
      metadata: null,
      canonicalSnapshot: { payload: enrichedPayload },
    };
    const { prisma, materializer } = createMaterializerPrisma();
    prisma.activitySource.findUnique.mockResolvedValue(primarySource);
    prisma.activitySource.findFirst.mockResolvedValue(primarySource);
    prisma.activityStrengthSet.count.mockResolvedValue(0);

    await expect(
      materializer.materialize({
        itemJobId: 'item-parser-enrichment',
        userId: 'user-1',
        payload: enrichedPayload,
      }),
    ).resolves.toMatchObject({
      shouldRebuild: true,
      primaryChanged: false,
      primaryDatasetChanged: true,
      outcome: 'PRIMARY_REBUILT',
    });

    expect(prisma.activityStrengthSet.count).toHaveBeenCalledWith({
      where: { source: 'FIT', exercise: { activityId: 42 } },
    });
  });

  it('backfills legacy quality and allows a clearly better incoming dataset to promote', async () => {
    const ready = { ...legacyActivity(), processingStatus: 'READY' };
    const primarySource = {
      id: 'legacy-primary',
      activityId: ready.id,
      isPrimary: true,
      isActive: true,
      sourceChecksum: 'legacy-checksum',
      activity: ready,
      metadata: null,
      canonicalSnapshot: null,
    };
    const { prisma, materializer } = createMaterializerPrisma();
    prisma.activitySource.findUnique.mockResolvedValue(null);
    prisma.activitySource.findFirst.mockResolvedValue(primarySource);
    prisma.activityParquetFile.findMany.mockResolvedValue([]);

    const payload = intervalsPayload();
    payload.summary.elapsedTime = 100;
    payload.source.sourceChecksum = 'better-checksum';
    payload.records = Array.from({ length: 100 }, (_, index) => ({
      timestamp: new Date(Date.now() + index * 1000).toISOString(),
      heartRate: 140,
    }));

    await expect(
      materializer.materialize({
        itemJobId: 'item-better',
        userId: 'user-1',
        payload,
      }),
    ).resolves.toMatchObject({
      shouldRebuild: true,
      primaryChanged: true,
      outcome: 'PRIMARY_REBUILT',
      pendingCommit: {
        activityId: 42,
        expectedPrimarySourceId: 'legacy-primary',
      },
    });

    expect(prisma.activitySource.update).toHaveBeenCalledWith({
      where: { id: 'legacy-primary' },
      data: {
        metadata: expect.objectContaining({
          datasetQualityOrigin: 'legacy_activity_estimate_v1',
          datasetQuality: expect.objectContaining({ score: 0 }),
        }),
      },
    });
  });

  it('upgrades stored v1 quality from the canonical snapshot before selection', async () => {
    const currentPayload = intervalsPayload();
    currentPayload.identity.datasetChecksum = 'same-checksum';
    currentPayload.source.sourceChecksum = 'same-checksum';
    currentPayload.summary.elapsedTime = 4;
    currentPayload.records = Array.from({ length: 4 }, (_, index) => ({
      index,
      positionLat: 1,
      positionLong: 2,
      speed: 3,
      heartRate: 150,
      cadence: 170,
    }));
    const ready = { ...legacyActivity(), processingStatus: 'READY' };
    const primarySource = {
      id: 'legacy-primary',
      activityId: ready.id,
      isPrimary: true,
      isActive: true,
      sourceChecksum: 'same-checksum',
      canonicalSnapshotId: 'snapshot-1',
      activity: ready,
      metadata: {
        datasetQuality: {
          version: 'v1',
          score: 10,
          powerCoverage: 0,
        },
      },
      canonicalSnapshot: { payload: currentPayload },
    };
    const { prisma, materializer } = createMaterializerPrisma();
    prisma.activitySource.findUnique.mockResolvedValue(primarySource);
    prisma.activitySource.findFirst.mockResolvedValue(primarySource);

    await materializer.materialize({
      itemJobId: 'item-quality-upgrade',
      userId: 'user-1',
      payload: currentPayload,
    });

    expect(prisma.activitySource.update).toHaveBeenCalledWith({
      where: { id: 'legacy-primary' },
      data: {
        metadata: expect.objectContaining({
          datasetQualityOrigin: 'canonical_snapshot_v2',
          datasetQuality: expect.objectContaining({
            version: 'v2',
            profile: 'RUN',
            score: 85,
          }),
        }),
      },
    });
  });

  it('lets the item that committed an analyzing dataset resume its LIGHT stage', async () => {
    const analyzing = { ...legacyActivity(), processingStatus: 'ANALYZING' };
    const primarySource = {
      id: 'source-1',
      activityId: analyzing.id,
      isPrimary: true,
      isActive: true,
      sourceChecksum: 'checksum-1',
      canonicalSnapshotId: 'snapshot-1',
      activity: analyzing,
      metadata: null,
      canonicalSnapshot: null,
    };
    const { prisma, materializer } = createMaterializerPrisma();
    prisma.activitySource.findUnique.mockResolvedValue(primarySource);
    prisma.activitySource.findFirst.mockResolvedValue(primarySource);

    await expect(
      materializer.materialize({
        itemJobId: 'item-resume',
        userId: 'user-1',
        payload: {
          ...intervalsPayload(),
          source: {
            ...intervalsPayload().source,
            sourceChecksum: 'checksum-1',
          },
        },
      }),
    ).resolves.toMatchObject({
      shouldRebuild: true,
      pendingCommit: { expectedPrimarySourceId: 'source-1' },
    });
  });

  it('defers another item while the current primary dataset is analyzing', async () => {
    const analyzing = { ...legacyActivity(), processingStatus: 'ANALYZING' };
    const primarySource = {
      id: 'source-current',
      activityId: analyzing.id,
      isPrimary: true,
      isActive: true,
      sourceChecksum: 'checksum-current',
      canonicalSnapshotId: 'snapshot-current',
      activity: analyzing,
      metadata: {
        datasetQuality: {
          version: 'v1',
          score: 0,
          recordCount: 0,
          recordDensity: 0,
          gpsCoverage: 0,
          heartRateCoverage: 0,
          powerCoverage: 0,
          cadenceCoverage: 0,
          lapCount: 0,
          lengthCount: 0,
        },
      },
      canonicalSnapshot: null,
    };
    const { prisma, materializer } = createMaterializerPrisma();
    prisma.activitySource.findUnique.mockResolvedValue(null);
    prisma.activitySource.findFirst.mockResolvedValue(primarySource);

    await expect(
      materializer.materialize({
        itemJobId: 'item-other',
        userId: 'user-1',
        payload: {
          ...intervalsPayload(),
          summary: {
            ...intervalsPayload().summary,
            elapsedTime: 10,
          },
          source: {
            ...intervalsPayload().source,
            sourceUid: 'intervals_icu:user-1:other#0',
            sourceChecksum: 'checksum-better',
          },
          records: Array.from({ length: 10 }, (_, index) => ({
            index,
            positionLat: 1,
            positionLong: 1,
            heartRate: 150,
          })),
        },
      }),
    ).rejects.toThrow(
      'Canonical activity 42 is still analyzing another dataset',
    );

    expect(prisma.activitySource.upsert).not.toHaveBeenCalled();
    expect(prisma.activity.update).not.toHaveBeenCalled();
  });

  it('does not replace the in-flight primary snapshot for a duplicate item', async () => {
    const analyzing = { ...legacyActivity(), processingStatus: 'ANALYZING' };
    const primarySource = {
      id: 'source-1',
      activityId: analyzing.id,
      isPrimary: true,
      isActive: true,
      sourceChecksum: 'checksum-1',
      canonicalSnapshotId: 'snapshot-in-flight',
      activity: analyzing,
      metadata: null,
      canonicalSnapshot: null,
    };
    const { prisma, materializer } = createMaterializerPrisma();
    prisma.activitySource.findUnique.mockResolvedValue(primarySource);
    prisma.activitySource.findFirst.mockResolvedValue(primarySource);

    await expect(
      materializer.materialize({
        itemJobId: 'item-duplicate',
        userId: 'user-1',
        payload: {
          ...intervalsPayload(),
          source: {
            ...intervalsPayload().source,
            sourceChecksum: 'checksum-1',
          },
        },
      }),
    ).resolves.toMatchObject({
      shouldRebuild: false,
      outcome: 'ASSOCIATED_NO_REBUILD',
    });

    expect(prisma.activitySource.upsert).not.toHaveBeenCalled();
  });

  it('reactivates a previously hidden activity when its source is imported again', async () => {
    const hidden = {
      ...legacyActivity(),
      state: 0,
      processingStatus: 'PARTIAL_FAILED',
    };
    const inactiveSource = {
      id: 'source-hidden',
      activityId: hidden.id,
      isPrimary: false,
      isActive: false,
      sourceChecksum: 'checksum-hidden',
      activity: hidden,
      metadata: null,
      canonicalSnapshot: null,
    };
    const { prisma, materializer } = createMaterializerPrisma();
    prisma.activitySource.findUnique.mockResolvedValue(inactiveSource);
    prisma.activitySource.findFirst.mockResolvedValue(null);
    prisma.activitySource.upsert.mockResolvedValue({
      ...inactiveSource,
      isActive: true,
      isPrimary: true,
    });
    prisma.activity.update.mockImplementation(async (args) => {
      const { data } = args as { data: Record<string, unknown> };
      return { ...hidden, ...data };
    });

    await expect(
      materializer.materialize({
        itemJobId: 'item-reactivate',
        userId: 'user-1',
        payload: {
          ...intervalsPayload(),
          source: {
            ...intervalsPayload().source,
            sourceChecksum: 'checksum-hidden',
          },
        },
      }),
    ).resolves.toMatchObject({
      activity: { id: hidden.id, state: 0 },
      shouldRebuild: true,
      primaryChanged: true,
      pendingCommit: {
        activityId: hidden.id,
        expectedPrimarySourceId: null,
      },
    });

    expect(prisma.activity.update).not.toHaveBeenCalled();
  });

  it('serializes the final candidate recheck and creation with a user advisory lock', async () => {
    const { prisma, materializer } = createMaterializerPrisma();

    await expect(
      materializer.materialize({
        itemJobId: 'item-new',
        batchJobId: 'batch-1',
        sourceObjectId: 'source-object-1',
        userId: 'user-1',
        payload: {
          ...intervalsPayload(),
          source: {
            ...intervalsPayload().source,
            externalId: undefined,
          },
        },
      }),
    ).resolves.toMatchObject({ created: true, shouldRebuild: true });

    expect(prisma.$executeRawUnsafe).toHaveBeenCalledWith(
      'SELECT pg_advisory_xact_lock(hashtext($1))::text AS lock',
      'user-1',
    );
    expect(prisma.activity.create).toHaveBeenCalledTimes(1);
  });

  it('uses the account timezone for a generated fallback title', async () => {
    const { prisma, materializer, timezoneInitializer } =
      createMaterializerPrisma();
    timezoneInitializer.initializeFromAvailableSignals.mockResolvedValue({
      timezone: 'Asia/Shanghai',
      initialized: false,
      source: 'EXISTING',
    });

    await materializer.materialize({
      itemJobId: 'item-generated-title',
      userId: 'user-1',
      payload: {
        ...intervalsPayload(),
        summary: {
          ...intervalsPayload().summary,
          name: undefined,
          timezone: undefined,
          startTime: '2026-09-24T07:54:02.000Z',
        },
      },
    });

    expect(prisma.activity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ activityName: 'Afternoon Run' }),
      }),
    );
  });

  it('does not guess a day period from the server timezone', async () => {
    const { prisma, materializer } = createMaterializerPrisma();

    await materializer.materialize({
      itemJobId: 'item-generated-title-without-timezone',
      userId: 'user-1',
      payload: {
        ...intervalsPayload(),
        summary: {
          ...intervalsPayload().summary,
          name: undefined,
          timezone: undefined,
          startTime: '2026-09-24T07:54:02.000Z',
        },
      },
    });

    expect(prisma.activity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ activityName: 'Run' }),
      }),
    );
  });

  it('persists sanitized activity and lap max speed for a new import', async () => {
    const { prisma, materializer } = createMaterializerPrisma();
    const payload: CanonicalActivityPayload = {
      ...intervalsPayload(),
      summary: {
        ...intervalsPayload().summary,
        maxSpeed: 17,
      },
      laps: [{ index: 1, maxSpeed: 17 }],
      records: [5, 5.2, 17, 5.3, 5.4].map((speed, index) => ({
        index,
        lapIndex: 1,
        timestamp: new Date(Date.UTC(2026, 6, 20, 6, 0, index)).toISOString(),
        speed,
      })),
    };

    await materializer.materialize({
      itemJobId: 'item-sanitized-speed',
      userId: 'user-1',
      payload,
    });

    expect(prisma.activity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ maxSpeed: 5.4 }),
      }),
    );
    expect(prisma.activityLap.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ index: 1, maxSpeed: 5.4 })],
    });
  });

  it('keeps the source summary max when the record curve needs no correction', async () => {
    const { prisma, materializer } = createMaterializerPrisma();
    const payload: CanonicalActivityPayload = {
      ...intervalsPayload(),
      summary: {
        ...intervalsPayload().summary,
        maxSpeed: 9,
      },
      records: [8, 8.2, 8.1, 8].map((speed, index) => ({
        index,
        timestamp: new Date(Date.UTC(2026, 6, 20, 6, 0, index)).toISOString(),
        speed,
      })),
    };

    await materializer.materialize({
      itemJobId: 'item-source-summary-speed',
      userId: 'user-1',
      payload,
    });

    expect(prisma.activity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ maxSpeed: 9 }),
      }),
    );
  });

  it('reuses a legacy provider activity and backfills its ActivitySource', async () => {
    const existing = legacyActivity();
    const { prisma, materializer } = createMaterializerPrisma();
    prisma.activity.findUnique.mockResolvedValue(existing);
    prisma.activity.update.mockResolvedValue({
      ...existing,
      sportDefinitionCode: 'ROAD_RUNNING',
    });

    const result = await materializer.materialize({
      itemJobId: 'item-1',
      batchJobId: 'batch-1',
      sourceObjectId: 'source-object-1',
      userId: 'user-1',
      payload: intervalsPayload(),
      thirdPartyActivityId: 7,
    });
    expect(result).toMatchObject({
      activity: { id: 42 },
      created: false,
      reusedReason: 'provider',
      shouldRebuild: true,
      pendingCommit: {
        activityId: 42,
        expectedPrimarySourceId: null,
      },
    });
    expect(prisma.activitySource.upsert).not.toHaveBeenCalled();
    if (!result.pendingCommit) throw new Error('missing commit token');
    prisma.activityParquetFile.findMany.mockResolvedValueOnce([
      { parquetPath: 'live/old-records.parquet' },
    ]);
    prisma.activityMapThumbJob.findUnique.mockResolvedValueOnce({
      r2Key: 'maps/old-light.png',
      r2DarkKey: 'maps/old-dark.png',
    });

    await materializer.commitStagedDataset({
      token: result.pendingCommit,
      userId: 'user-1',
      batchJobId: 'batch-1',
      sourceObjectId: 'source-object-1',
      payload: intervalsPayload(),
      stagedParquetFiles: [
        {
          activityId: 42,
          type: 'record',
          parquetPath: 'staged/records.parquet',
          pointCount: 10,
          fileSize: 100,
          storageStrategy: 'R2',
          checksum: 'parquet-checksum',
        },
      ],
    });

    expect(prisma.$executeRawUnsafe).toHaveBeenCalledWith(
      'SELECT pg_advisory_xact_lock(1095981392, $1::integer)::text AS lock',
      42,
    );
    expect(prisma.activitySource.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          activity_source_identity_unique: {
            userId: 'user-1',
            sourceKind: 'INTERVALS_ICU',
            sourceUid: 'intervals_icu:user-1:i166508699#0',
          },
        },
        create: expect.objectContaining({
          activityId: 42,
          canonicalSnapshotId: 'snapshot-1',
          externalId: 'i166508699',
          isPrimary: true,
        }),
      }),
    );
    expect(prisma.activitySource.findFirst).toHaveBeenCalled();
    expect(prisma.activityParquetFile.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          parquetPath: 'staged/records.parquet',
        }),
      }),
    );
    expect(prisma.storageObjectGarbage.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          bucket_objectKey: {
            bucket: 'default',
            objectKey: 'live/old-records.parquet',
          },
        },
        create: expect.objectContaining({
          activityId: 42,
          reason: 'canonical_primary_replaced',
        }),
      }),
    );
    expect(prisma.storageObjectGarbage.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          bucket_objectKey: {
            bucket: 'public',
            objectKey: 'maps/old-light.png',
          },
        },
        create: expect.objectContaining({
          reason: 'canonical_map_thumbnail_invalidated',
        }),
      }),
    );
    expect(prisma.activity.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          avgPower: null,
          eftp: null,
          readyAt: null,
          processingStatus: 'ANALYZING',
        }),
      }),
    );
    expect(prisma.activityZone.deleteMany).toHaveBeenCalledWith({
      where: { activityId: 42 },
    });
    expect(prisma.activityPeakMetric.deleteMany).toHaveBeenCalledWith({
      where: { activityId: 42 },
    });
    expect(prisma.activityAiReview.deleteMany).toHaveBeenCalledWith({
      where: { activityId: 42 },
    });
    expect(prisma.userBestMetric.deleteMany).toHaveBeenCalledWith({
      where: { activityId: 42 },
    });
    expect(prisma.userBestTT.deleteMany).toHaveBeenCalledWith({
      where: { activityId: 42 },
    });
    expect(prisma.activityMapThumbJob.updateMany).toHaveBeenCalledWith({
      where: { activityId: 42 },
      data: expect.objectContaining({
        status: 'DEAD',
        r2Url: null,
        lockToken: null,
      }),
    });
    // source / Activity / laps / Parquet / mapping 在同一个提交事务中收口。
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('rejects a staged commit when another worker changed the primary', async () => {
    const { prisma, materializer } = createMaterializerPrisma();
    prisma.activitySource.findFirst.mockResolvedValue({ id: 'source-new' });

    await expect(
      materializer.commitStagedDataset({
        token: {
          activityId: 42,
          expectedPrimarySourceId: 'source-old',
          canonicalSnapshotId: 'snapshot-1',
          sportDefinitionCode: 'ROAD_RUNNING',
          provider: 'intervals_icu',
          quality: {} as never,
          matchingFields: {},
        },
        userId: 'user-1',
        payload: intervalsPayload(),
        stagedParquetFiles: [],
      }),
    ).rejects.toThrow('Canonical primary changed while staging activity 42');

    expect(prisma.activitySource.updateMany).not.toHaveBeenCalled();
    expect(prisma.activity.update).not.toHaveBeenCalled();
    expect(prisma.activityParquetFile.upsert).not.toHaveBeenCalled();
  });

  it.each(['SOURCE_SPORT_CONFLICT', 'SOURCE_ONLY_GENERIC_SPORT'])(
    'rebuilds sensor data without reclassifying a deferred %s activity',
    async (reason) => {
      const owner = {
        id: 'item-1',
        userId: 'user-1',
        sourceKind: 'INTERVALS_ICU',
        sourceUid: 'intervals-source',
        sourceObjectId: 'source-object-1',
        sourceRevision: null,
        sourceRef: {
          authorization: {
            connectionId: 'connection-1',
            userId: 'user-1',
            athleteId: 'athlete-1',
            revision: 'grant-1',
          },
        },
        sourceObject: {
          sourceUid: 'intervals-source',
          importRevision: null,
          importRevokedAt: null,
        },
      };
      const { prisma, materializer } = createMaterializerPrisma({
        $executeRaw: jest.fn(async () => 1),
        $queryRaw: jest.fn(async () => []),
        t_user: {
          findUnique: jest.fn(async () => ({
            accountDeletionRequestedAt: null,
          })),
        },
        externalProviderConnection: {
          findUnique: jest.fn(async () => ({
            id: 'connection-1',
            userId: 'user-1',
            provider: 'intervals_icu',
            status: 'ACTIVE',
            externalAthleteId: 'athlete-1',
            credentialFingerprint: 'grant-1',
            syncActivities: true,
          })),
        },
        importSourceObject: { update: jest.fn(async () => ({})) },
        importItemJob: {
          findUnique: jest.fn(async () => owner),
          findFirst: jest.fn(async () => owner),
        },
        activityDataMigration: {
          findFirst: jest.fn(async () => ({
            id: 'migration-1',
            beforeManifest: {
              sportRepairs: {
                findings: [{ activityId: 42, status: 'UNRESOLVED', reason }],
              },
            },
          })),
        },
      });
      const activity = {
        ...legacyActivity(),
        state: 1,
        sportType: 'UNKNOWN',
        sportDefinitionCode: 'OTHER',
        subSport: 'original-subtype',
      };
      const primary = {
        id: 'source-1',
        sourceChecksum: 'raw-checksum',
        canonicalSnapshotId: 'old-snapshot',
        canonicalSnapshot: {
          payload: { summary: { sportType: 'UNKNOWN', subSportType: 'OTHER' } },
        },
      };
      prisma.activity.findFirst.mockResolvedValue(activity);
      prisma.activitySource.findFirst.mockResolvedValue(primary);
      await materializer.commitStagedDataset({
        userId: 'user-1',
        itemJobId: 'item-1',
        itemLockToken: 'owner-1',
        token: {
          activityId: 42,
          expectedPrimarySourceId: 'source-1',
          canonicalSnapshotId: 'new-snapshot',
          sportDefinitionCode: 'ROAD_RUNNING',
          provider: 'intervals_icu',
          quality: {} as never,
          matchingFields: {},
          repair: {
            migrationId: 'migration-1',
            activityId: 42,
            primarySourceId: 'source-1',
            sourceChecksum: 'raw-checksum',
            expectedFingerprint: datasetRepairFingerprint(
              activity,
              primary,
              [],
            ),
          },
        },
        payload: intervalsPayload(),
        stagedParquetFiles: [
          {
            activityId: 42,
            type: 'record',
            parquetPath: 'rebuilt/records.parquet',
            pointCount: 10,
            fileSize: 100,
            storageStrategy: 'R2',
            checksum: 'new-checksum',
          },
        ],
      });
      expect(prisma.activity.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            sportType: 'UNKNOWN',
            sportDefinitionCode: 'OTHER',
            subSport: 'original-subtype',
            processingStatus: 'ANALYZING',
            readyAt: null,
          }),
        }),
      );
      expect(prisma.activityParquetFile.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          update: expect.objectContaining({
            parquetPath: 'rebuilt/records.parquet',
            pointCount: 10,
          }),
        }),
      );
    },
  );

  it('commits canonical FIT strength phases with the primary dataset transaction', async () => {
    const { prisma, materializer } = createMaterializerPrisma();
    const payload = {
      ...intervalsPayload(),
      strengthSets: [
        {
          sequenceIndex: 0,
          setType: 'ACTIVE',
          startTime: '2026-07-20T06:10:00.000Z',
          durationSeconds: 46.2,
          repetitions: 10,
          weightKg: 40,
          exercises: [
            {
              category: 'deadlift',
              categorySubtype: 0,
              name: 'barbellDeadlift',
            },
          ],
        },
        {
          sequenceIndex: 1,
          setType: 'REST',
          durationSeconds: 90.4,
          exercises: [],
        },
      ],
    } as CanonicalActivityPayload;

    await materializer.commitStagedDataset({
      token: {
        activityId: 42,
        expectedPrimarySourceId: null,
        canonicalSnapshotId: 'snapshot-1',
        sportDefinitionCode: 'STRENGTH_TRAINING',
        provider: null,
        quality: {} as never,
        matchingFields: {},
      },
      userId: 'user-1',
      payload,
      stagedParquetFiles: [],
    });

    expect(prisma.activityStrengthExercise.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        activityId: 42,
        name: 'Barbell deadlift',
        exerciseCode: 'deadlift',
      }),
    });
    expect(prisma.activityStrengthSet.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          exerciseId: 'strength-exercise-1',
          sourceSequenceIndex: 0,
          completedReps: 10,
          completedDurationSeconds: 46,
          restAfterSeconds: 90,
          loadType: 'ABSOLUTE',
          loadValue: 40,
          loadUnit: 'KG',
          source: 'FIT',
        }),
      ],
    });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('redacts the concurrent association log without changing the selected identity', async () => {
    const { prisma, materializer } = createMaterializerPrisma();
    const payload = intervalsPayload();
    const sourceUid = '13800138000_ACTIVITY.fit';
    payload.source.sourceUid = sourceUid;
    payload.source.externalId = 'alice@example.com_12345.fit';
    const debug = jest.fn();
    Object.assign(materializer, { logger: { debug } });
    const winner = {
      id: 'source-1',
      isPrimary: true,
      isActive: true,
      activity: { ...legacyActivity(), processingStatus: 'READY' },
    };
    prisma.activitySource.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValue(winner);
    prisma.activitySource.findFirst.mockResolvedValue(winner);
    const result = await materializer.materialize({
      itemJobId: 'item',
      userId: 'user-1',
      payload,
    });
    expect(result.selection.incomingSourceUid).toBe(sourceUid);
    expect(debug).toHaveBeenCalledWith(
      expect.stringMatching(/sourceUid=uid:[a-f0-9]{12}/),
    );
    expect(JSON.stringify(debug.mock.calls)).not.toMatch(
      /13800138000|alice@example\.com/,
    );
  });

  it('turns a concurrent provider unique conflict into successful reuse', async () => {
    const existing = { ...legacyActivity(), processingStatus: 'READY' };
    let providerLookup = 0;
    let conflictOccurred = false;
    const winningSource = {
      id: 'source-winning',
      activityId: existing.id,
      activity: existing,
      isPrimary: true,
      isActive: true,
      sourceChecksum: undefined,
      metadata: null,
      canonicalSnapshot: null,
    };
    const { prisma, materializer } = createMaterializerPrisma({
      activitySource: {
        findUnique: jest.fn(async () =>
          conflictOccurred ? winningSource : null,
        ),
        findFirst: jest.fn(async () =>
          conflictOccurred ? winningSource : null,
        ),
        findMany: jest.fn(async () => []),
        update: jest.fn(async () => null),
        updateMany: jest.fn(async () => ({ count: 0 })),
        upsert: jest.fn(async () => winningSource),
        create: jest.fn(async () => winningSource),
      },
      activity: {
        findUnique: jest.fn(async () => {
          providerLookup += 1;
          return providerLookup === 1 ? null : existing;
        }),
        findMany: jest.fn(async () => []),
        update: jest.fn(async () => ({
          ...existing,
          sportDefinitionCode: 'ROAD_RUNNING',
        })),
      },
    });
    prisma.$transaction.mockImplementationOnce(async () => {
      conflictOccurred = true;
      throw { code: 'P2002' };
    });

    await expect(
      materializer.materialize({
        itemJobId: 'item-2',
        batchJobId: 'batch-1',
        sourceObjectId: 'source-object-1',
        userId: 'user-1',
        payload: intervalsPayload(),
        thirdPartyActivityId: 7,
      }),
    ).resolves.toMatchObject({
      activity: { id: 42 },
      created: false,
      reusedReason: 'source',
    });

    expect(prisma.activity.findUnique).toHaveBeenCalledTimes(1);
    expect(prisma.activitySource.upsert).toHaveBeenCalledTimes(1);
    expect(prisma.activityThirdPartyMapping.upsert).toHaveBeenCalledTimes(1);
  });

  it('does not attach a provider activity owned by another user', async () => {
    const { materializer } = createMaterializerPrisma({
      activity: {
        findUnique: jest.fn(async () => ({
          ...legacyActivity(),
          userId: 'user-2',
        })),
        update: jest.fn(async () => legacyActivity()),
      },
    });

    await expect(
      materializer.materialize({
        itemJobId: 'item-3',
        batchJobId: 'batch-1',
        sourceObjectId: 'source-object-1',
        userId: 'user-1',
        payload: intervalsPayload(),
      }),
    ).rejects.toThrow('Legacy provider identity belongs to another user');
  });

  it('never silently rebinds a third-party activity mapped to another Activity', async () => {
    const { prisma, materializer } = createMaterializerPrisma();
    prisma.activityThirdPartyMapping.findUnique.mockResolvedValueOnce({
      id: 9,
      activityId: 999,
      thirdPartyActivityId: 7,
      mappingType: 'EXACT',
      confidence: 1,
      matchingFields: null,
      syncDirection: 'IMPORT',
    });

    await expect(
      (
        materializer as unknown as {
          upsertThirdPartyMapping: (...args: unknown[]) => unknown;
        }
      ).upsertThirdPartyMapping({
        activityId: 42,
        thirdPartyActivityId: 7,
        mappingType: 'EXACT',
        confidence: 1,
        matchingFields: { matcherVersion: 'test' },
        isPrimary: true,
      }),
    ).rejects.toThrow(
      'Third-party activity 7 is already mapped to activity 999',
    );
    expect(prisma.thirdPartyActivity.update).not.toHaveBeenCalled();
    expect(prisma.activityThirdPartyMapping.upsert).not.toHaveBeenCalled();
  });

  it('recovers an ANALYZING primary activity when the prior owner item is DEAD', async () => {
    const payload = {
      ...intervalsPayload(),
      source: {
        kind: 'FILE',
        sourceUid: 'file:draft-retry-source',
        sourceChecksum: 'dead-owner-checksum',
        fileName: 'run.fit',
        fileKey: 'activities/run.fit',
      },
      identity: {
        dedupeKey: 'dedupe-dead-owner',
        datasetChecksum: 'dead-owner-checksum',
      },
      records: [],
    } as never;
    const existingActivity = {
      ...legacyActivity(),
      id: 77,
      status: 'PADDING',
      processingStatus: 'ANALYZING',
    };
    const { prisma, materializer } = createMaterializerPrisma();
    const existingSource = {
      id: 'source-primary-dead',
      activityId: existingActivity.id,
      userId: 'user-1',
      sourceKind: 'FILE',
      sourceUid: 'file:draft-retry-source',
      sourceChecksum: 'dead-owner-checksum',
      canonicalSnapshotId: 'snapshot-dead-attempt',
      isPrimary: true,
      isActive: true,
      metadata: {},
      activity: existingActivity,
    };
    prisma.activitySource.findUnique.mockResolvedValue(existingSource);
    prisma.activitySource.findFirst.mockResolvedValue({
      ...existingSource,
      canonicalSnapshot: {
        payload,
        itemJob: {
          status: 'DEAD',
          sourceRevision: null,
          sourceObject: {
            importRevision: null,
            importRevokedAt: null,
          },
        },
      },
    });
    prisma.canonicalActivitySnapshot.upsert.mockResolvedValue({
      id: 'snapshot-retry-attempt',
    });

    const result = await materializer.materialize({
      itemJobId: 'item-retry',
      itemLockToken: 'draft-inline:retry',
      batchJobId: 'batch-retry',
      sourceObjectId: 'source-object-1',
      userId: 'user-1',
      payload,
    });

    expect(result).toMatchObject({
      activity: { id: 77 },
      created: false,
      shouldRebuild: true,
      outcome: 'PRIMARY_REBUILT',
      selection: { reason: 'recovery' },
      pendingCommit: {
        activityId: 77,
        expectedPrimarySourceId: 'source-primary-dead',
        canonicalSnapshotId: 'snapshot-retry-attempt',
      },
    });
  });

  it.each([
    {
      code: 'WALKING',
      family: 'RUN',
      startTime: '2026-07-20T14:30:00.000Z', // 22:30 Asia/Shanghai -> Night
      timezone: 'Asia/Shanghai',
      expectedName: 'Night Walk',
    },
    {
      code: 'WALKING',
      family: 'OTHER',
      startTime: '2026-07-20T00:30:00.000Z', // 08:30 Asia/Shanghai -> Morning
      timezone: 'Asia/Shanghai',
      expectedName: 'Morning Walk',
    },
    {
      code: 'HIKING',
      family: 'OTHER',
      startTime: '2026-07-20T01:00:00.000Z', // 09:00 Asia/Shanghai -> Morning
      timezone: 'Asia/Shanghai',
      expectedName: 'Morning Hike',
    },
    {
      code: 'ROAD_RUNNING',
      family: 'RUN',
      startTime: '2026-07-20T01:00:00.000Z', // 09:00 Asia/Shanghai -> Morning
      timezone: 'Asia/Shanghai',
      expectedName: 'Morning Run',
    },
  ])(
    'uses sport-specific default naming ($expectedName) for $code when payload name is absent',
    async ({ code, family, startTime, timezone, expectedName }) => {
      const { prisma, materializer } = createMaterializerPrisma();
      prisma.activity.findFirst.mockResolvedValue(null);
      jest
        .spyOn(materializer, 'resolveSportDefinitionCode')
        .mockResolvedValue(code);
      (materializer as any).sportCatalog.get.mockResolvedValue({
        code,
        family,
        active: true,
      });

      const payload: CanonicalActivityPayload = {
        source: {
          kind: 'FILE',
          sourceUid: `file:walk-test-${code}-${startTime}`,
          fileName: 'recording.fit',
          fileKey: 'activities/recording.fit',
        },
        identity: { dedupeKey: `dedupe-${code}-${startTime}` },
        summary: {
          name: undefined,
          sportType: family as any,
          startTime,
          endTime: '2026-07-20T15:00:00.000Z',
          timezone,
          distance: 5000,
          timerTime: 1500,
          elapsedTime: 1560,
          avgSpeed: 3.1,
        },
        laps: [],
        metadata: {},
      } as never;

      await materializer.materialize({
        itemJobId: `item-${code}`,
        userId: 'user-1',
        payload,
      });

      expect(prisma.activity.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            activityName: expectedName,
            sportDefinitionCode: code,
            // Canonical average speed prefers distance / timerTime (5000 / 1500)
            avgSpeed: 5000 / 1500,
          }),
        }),
      );
    },
  );

  it('crops a contaminated vehicle tail during materialize() and synchronizes summary distance, duration, speeds, and laps', async () => {
    const { prisma, materializer } = createMaterializerPrisma();
    prisma.activity.findFirst.mockResolvedValue(null);

    const startMs = Date.parse('2026-10-10T07:00:00.000Z');
    // 120s real run at 3.2 m/s (384m) + 30s car ride at 16 m/s (480m) with cadence=0
    const records = Array.from({ length: 151 }, (_, sec) => {
      const inCar = sec > 120;
      const dist = inCar ? 120 * 3.2 + (sec - 120) * 16 : sec * 3.2;
      return {
        index: sec,
        lapIndex: inCar ? 1 : 0,
        timestamp: new Date(startMs + sec * 1_000).toISOString(),
        distance: dist,
        speed: inCar ? 16 : 3.2,
        cadence: inCar ? 0 : 86,
        heartRate: inCar ? 110 : 152,
        positionLat: inCar ? 31.3 : 31.23,
        positionLong: inCar ? 121.6 : 121.47,
      };
    });

    const payload: CanonicalActivityPayload = {
      source: {
        kind: 'FILE',
        sourceUid: 'file:car-tail-run',
        fileName: 'car-tail.fit',
      },
      identity: {
        sourceUid: 'file:car-tail-run',
        dedupeKey: 'dedupe-car-tail-run',
        datasetChecksum: 'checksum-car-tail-run',
      },
      summary: {
        name: 'Morning Run',
        sportType: 'RUN' as any,
        startTime: new Date(startMs).toISOString(),
        endTime: new Date(startMs + 150_000).toISOString(),
        timezone: 'UTC',
        distance: 864,
        elapsedTime: 150,
        timerTime: 150,
        avgSpeed: 864 / 150,
        maxSpeed: 16,
        avgCadence: 69,
        maxCadence: 86,
        avgHeartRate: 143,
        maxHeartRate: 152,
        endLat: 31.3,
        endLng: 121.6,
        numLaps: 2,
      },
      laps: [
        {
          index: 0,
          startTime: new Date(startMs).toISOString(),
          endTime: new Date(startMs + 120_000).toISOString(),
          elapsedTime: 120,
          timerTime: 120,
          distance: 384,
          avgSpeed: 3.2,
          maxSpeed: 3.2,
        },
        {
          index: 1,
          startTime: new Date(startMs + 121_000).toISOString(),
          endTime: new Date(startMs + 150_000).toISOString(),
          elapsedTime: 29,
          timerTime: 29,
          distance: 480,
          avgSpeed: 16,
          maxSpeed: 16,
        },
      ],
      records,
      lengths: [],
      metadata: {},
    } as never;

    await materializer.materialize({
      itemJobId: 'item-car-tail',
      userId: 'user-1',
      payload,
    });

    const createdData = prisma.activity.create.mock.calls[0]?.[0]
      ?.data as Record<string, unknown>;
    expect(createdData.distance).toBeCloseTo(384, 1);
    expect(createdData.elapsedTime).toBe(120);
    expect(createdData.timerTime).toBe(120);
    expect(createdData.maxSpeed).toBeCloseTo(3.2, 2);
    expect(createdData.avgSpeed).toBeCloseTo(3.2, 2);
    expect(createdData.endLat).toBe(31.23);
    expect(createdData.endLng).toBe(121.47);
    expect(createdData.avgCadence).toBe(172);
    expect(createdData.numLaps).toBe(1);

    const createdLaps = prisma.activityLap.createMany.mock.calls[0]?.[0]
      ?.data as Array<Record<string, unknown>>;
    expect(createdLaps).toHaveLength(1);
    expect(createdLaps[0].index).toBe(0);
  });

  it('does not crop a clean run without a vehicle tail during materialize()', async () => {
    const { prisma, materializer } = createMaterializerPrisma();
    prisma.activity.findFirst.mockResolvedValue(null);

    const startMs = Date.parse('2026-10-11T07:00:00.000Z');
    const records = Array.from({ length: 121 }, (_, sec) => ({
      index: sec,
      lapIndex: 0,
      timestamp: new Date(startMs + sec * 1_000).toISOString(),
      distance: sec * 3.5,
      speed: 3.5,
      cadence: 88,
      heartRate: 155,
    }));

    const payload: CanonicalActivityPayload = {
      source: {
        kind: 'FILE',
        sourceUid: 'file:clean-run',
        fileName: 'clean.fit',
      },
      identity: {
        sourceUid: 'file:clean-run',
        dedupeKey: 'dedupe-clean-run',
        datasetChecksum: 'checksum-clean-run',
      },
      summary: {
        name: 'Clean Run',
        sportType: 'RUN' as any,
        startTime: new Date(startMs).toISOString(),
        endTime: new Date(startMs + 120_000).toISOString(),
        timezone: 'UTC',
        distance: 420,
        elapsedTime: 120,
        timerTime: 120,
        avgSpeed: 3.5,
        maxSpeed: 3.5,
        avgCadence: 88,
        maxCadence: 92,
      },
      laps: [
        {
          index: 0,
          startTime: new Date(startMs).toISOString(),
          endTime: new Date(startMs + 120_000).toISOString(),
          elapsedTime: 120,
          timerTime: 120,
          distance: 420,
          avgSpeed: 3.5,
          maxSpeed: 3.5,
        },
      ],
      records,
      lengths: [],
      metadata: {},
    } as never;

    await materializer.materialize({
      itemJobId: 'item-clean-run',
      userId: 'user-1',
      payload,
    });

    const createdData = prisma.activity.create.mock.calls[0]?.[0]
      ?.data as Record<string, unknown>;
    expect(createdData.distance).toBe(420);
    expect(createdData.elapsedTime).toBe(120);
    expect(createdData.maxSpeed).toBe(3.5);
    expect(createdData.avgCadence).toBe(176);
    expect(createdData.maxCadence).toBe(184);
  });

  it('clips a cross-boundary lap via timestamp fallback when record.lapIndex is absent and recomputes lap HR/Power/Cadence/maxSpeed', async () => {
    const { prisma, materializer } = createMaterializerPrisma();
    prisma.activity.findFirst.mockResolvedValue(null);

    const startMs = Date.parse('2026-10-12T07:00:00.000Z');
    // Single lap spanning the full 150s (120s run + 30s car tail); records omit lapIndex.
    const records = Array.from({ length: 151 }, (_, sec) => {
      const inCar = sec > 120;
      const dist = inCar ? 120 * 3.2 + (sec - 120) * 16 : sec * 3.2;
      return {
        index: sec,
        timestamp: new Date(startMs + sec * 1_000).toISOString(),
        distance: dist,
        speed: inCar ? 16 : 3.2,
        cadence: inCar ? 0 : 86,
        heartRate: inCar ? 105 : 155,
        power: inCar ? 900 : 260,
      };
    });

    const payload: CanonicalActivityPayload = {
      source: {
        kind: 'FILE',
        sourceUid: 'file:cross-boundary-lap-no-index',
        fileName: 'cross-lap.fit',
      },
      identity: {
        sourceUid: 'file:cross-boundary-lap-no-index',
        dedupeKey: 'dedupe-cross-boundary-lap-no-index',
        datasetChecksum: 'checksum-cross-boundary-lap-no-index',
      },
      summary: {
        name: 'Cross Lap Run',
        sportType: 'RUN' as any,
        startTime: new Date(startMs).toISOString(),
        endTime: new Date(startMs + 150_000).toISOString(),
        timezone: 'UTC',
        distance: 864,
        elapsedTime: 150,
        timerTime: 150,
        avgSpeed: 864 / 150,
        maxSpeed: 16,
      },
      laps: [
        {
          index: 0,
          startTime: new Date(startMs).toISOString(),
          endTime: new Date(startMs + 150_000).toISOString(),
          elapsedTime: 150,
          timerTime: 150,
          distance: 864,
          avgSpeed: 864 / 150,
          maxSpeed: 16,
          avgHeartRate: 145,
          maxHeartRate: 155,
          avgPower: 388,
          maxPower: 900,
          avgCadence: 69,
          maxCadence: 86,
        },
      ],
      records,
      lengths: [],
      metadata: {},
    } as never;

    await materializer.materialize({
      itemJobId: 'item-cross-lap',
      userId: 'user-1',
      payload,
    });

    const createdLaps = prisma.activityLap.createMany.mock.calls[0]?.[0]
      ?.data as Array<Record<string, unknown>>;
    expect(createdLaps).toHaveLength(1);
    expect(createdLaps[0]).toMatchObject({
      index: 0,
      elapsedTime: 120,
      timerTime: 120,
      distance: 384,
      maxSpeed: 3.2,
      avgHeartRate: 155,
      maxHeartRate: 155,
      avgPower: 260,
      maxPower: 260,
      avgCadence: 172,
      maxCadence: 172,
    });
  });

  it('clears dirty summary HR and power fields when all samples are sanitized away', async () => {
    const { prisma, materializer } = createMaterializerPrisma();
    prisma.activity.findFirst.mockResolvedValue(null);

    const startMs = Date.parse('2026-10-13T07:00:00.000Z');
    const records = Array.from({ length: 10 }, (_, sec) => ({
      index: sec,
      lapIndex: 0,
      timestamp: new Date(startMs + sec * 1_000).toISOString(),
      distance: sec * 8,
      speed: 8,
      heartRate: 255, // FIT sentinel bad byte on every sample
      power: 4500, // Impossible multi-kW bad reading on every sample
    }));

    const payload: CanonicalActivityPayload = {
      source: {
        kind: 'FILE',
        sourceUid: 'file:all-dirty-hr-power',
        fileName: 'dirty.fit',
      },
      identity: {
        sourceUid: 'file:all-dirty-hr-power',
        dedupeKey: 'dedupe-all-dirty-hr-power',
        datasetChecksum: 'checksum-all-dirty-hr-power',
      },
      summary: {
        name: 'Dirty Ride',
        sportType: 'CYCLING' as any,
        startTime: new Date(startMs).toISOString(),
        endTime: new Date(startMs + 9_000).toISOString(),
        timezone: 'UTC',
        distance: 72,
        elapsedTime: 9,
        timerTime: 9,
        avgSpeed: 8,
        maxSpeed: 8,
        avgHeartRate: 255,
        maxHeartRate: 255,
        avgPower: 4500,
        maxPower: 4500,
      },
      laps: [],
      records,
      lengths: [],
      metadata: {},
    } as never;

    await materializer.materialize({
      itemJobId: 'item-all-dirty',
      userId: 'user-1',
      payload,
    });

    const createdData = prisma.activity.create.mock.calls[0]?.[0]
      ?.data as Record<string, unknown>;
    expect(createdData.maxHeartRate).toBeUndefined();
    expect(createdData.avgHeartRate).toBeUndefined();
    expect(createdData.maxPower).toBeUndefined();
    expect(createdData.avgPower).toBeUndefined();
  });

  it('preserves timerTime and avgSpeed when cropping a vehicle tail after a 15-minute auto-pause', async () => {
    const { prisma, materializer } = createMaterializerPrisma();
    prisma.activity.findFirst.mockResolvedValue(null);

    const startMs = Date.parse('2026-10-14T07:00:00.000Z');
    // 20 min running (4000m @ 3.333 m/s, t=0..1200s) + 15 min auto-pause gap
    // (1200..2100s) + 5 min car ride (t=2100..2400s @ 16 m/s, 4800m).
    const runRecords = Array.from({ length: 1201 }, (_, sec) => ({
      index: sec,
      lapIndex: 0,
      timestamp: new Date(startMs + sec * 1_000).toISOString(),
      distance: (sec / 1200) * 4000,
      speed: 4000 / 1200,
      cadence: 86,
      heartRate: 156,
    }));
    const carRecords = Array.from({ length: 301 }, (_, idx) => {
      const sec = 2100 + idx;
      return {
        index: 1201 + idx,
        lapIndex: 1,
        timestamp: new Date(startMs + sec * 1_000).toISOString(),
        distance: 4000 + idx * 16,
        speed: 16,
        cadence: 0,
        heartRate: 98,
      };
    });

    const payload: CanonicalActivityPayload = {
      source: {
        kind: 'FILE',
        sourceUid: 'file:auto-pause-car-tail',
        fileName: 'pause-car.fit',
      },
      identity: {
        sourceUid: 'file:auto-pause-car-tail',
        dedupeKey: 'dedupe-auto-pause-car-tail',
        datasetChecksum: 'checksum-auto-pause-car-tail',
      },
      summary: {
        name: 'Run With Auto Pause And Car Tail',
        sportType: 'RUN' as any,
        startTime: new Date(startMs).toISOString(),
        endTime: new Date(startMs + 2400_000).toISOString(),
        timezone: 'UTC',
        distance: 8800,
        elapsedTime: 2400,
        timerTime: 1500, // 20 min running + 5 min car driving (15 min pause excluded)
        avgSpeed: 8800 / 1500,
        maxSpeed: 16,
      },
      laps: [
        {
          index: 0,
          startTime: new Date(startMs).toISOString(),
          endTime: new Date(startMs + 1200_000).toISOString(),
          elapsedTime: 1200,
          timerTime: 1200,
          distance: 4000,
          avgSpeed: 4000 / 1200,
          maxSpeed: 4000 / 1200,
          avgCadence: 86,
          maxCadence: 90,
        },
        {
          index: 1,
          startTime: new Date(startMs + 2100_000).toISOString(),
          endTime: new Date(startMs + 2400_000).toISOString(),
          elapsedTime: 300,
          timerTime: 300,
          distance: 4800,
          avgSpeed: 16,
          maxSpeed: 16,
        },
      ],
      records: [...runRecords, ...carRecords],
      lengths: [],
      metadata: {},
    } as never;

    await materializer.materialize({
      itemJobId: 'item-auto-pause-car',
      userId: 'user-1',
      payload,
    });

    const createdData = prisma.activity.create.mock.calls[0]?.[0]
      ?.data as Record<string, unknown>;
    expect(createdData.distance).toBeCloseTo(4000, 1);
    expect(createdData.elapsedTime).toBe(1200);
    expect(createdData.timerTime).toBe(1200);
    expect(createdData.avgSpeed).toBeCloseTo(4000 / 1200, 2);
    expect(createdData.maxSpeed).toBeCloseTo(4000 / 1200, 2);
  });

  it('forwards token.sportDefinitionCode in commitStagedDataset so WALKING cadence (110 spm) is never doubled', async () => {
    const { prisma, materializer } = createMaterializerPrisma();
    const startMs = Date.parse('2026-10-15T07:00:00.000Z');
    const payload: CanonicalActivityPayload = {
      ...intervalsPayload(),
      summary: {
        ...intervalsPayload().summary,
        sportType: 'RUN' as any,
        subSportType: undefined,
        providerSportType: 'Walk',
        startTime: new Date(startMs).toISOString(),
        endTime: new Date(startMs + 60_000).toISOString(),
        avgCadence: 110,
        maxCadence: 122,
      },
      laps: [
        {
          index: 0,
          startTime: new Date(startMs).toISOString(),
          endTime: new Date(startMs + 60_000).toISOString(),
          elapsedTime: 60,
          timerTime: 60,
          distance: 100,
          avgCadence: 110,
          maxCadence: 122,
        },
      ],
      records: Array.from({ length: 10 }, (_, sec) => ({
        index: sec,
        lapIndex: 0,
        timestamp: new Date(startMs + sec * 1_000).toISOString(),
        distance: sec * 1.4,
        speed: 1.4,
        cadence: 110,
      })),
    };

    await materializer.commitStagedDataset({
      token: {
        activityId: 42,
        expectedPrimarySourceId: null,
        canonicalSnapshotId: 'snapshot-walk',
        sportDefinitionCode: 'WALKING',
        provider: 'intervals_icu',
        quality: {} as never,
        matchingFields: {},
      },
      userId: 'user-1',
      payload,
      stagedParquetFiles: [],
    });

    const updatedData = prisma.activity.update.mock.calls[0]?.[0]
      ?.data as Record<string, unknown>;
    expect(updatedData.avgCadence).toBe(110);
    expect(updatedData.maxCadence).toBe(122);
    const createdLaps = prisma.activityLap.createMany.mock.calls[0]?.[0]
      ?.data as Array<Record<string, unknown>>;
    expect(createdLaps[0]?.avgCadence).toBe(110);
    expect(createdLaps[0]?.maxCadence).toBe(122);
  });

  it('recomputes avgPower and avgHeartRate alongside maxPower/maxHeartRate when non-cropped records have partial spikes', async () => {
    const { prisma, materializer } = createMaterializerPrisma();
    prisma.activity.findFirst.mockResolvedValue(null);

    const startMs = Date.parse('2026-10-16T07:00:00.000Z');
    // 100 clean samples (200W, 150 bpm) + 10 bad samples (4500W, 255 bpm)
    const records = Array.from({ length: 110 }, (_, sec) => {
      const bad = sec >= 50 && sec < 60;
      return {
        index: sec,
        lapIndex: 0,
        timestamp: new Date(startMs + sec * 1_000).toISOString(),
        distance: sec * 8,
        speed: 8,
        power: bad ? 4500 : 200,
        heartRate: bad ? 255 : 150,
      };
    });

    const payload: CanonicalActivityPayload = {
      source: {
        kind: 'FILE',
        sourceUid: 'file:partial-spike-avg',
        fileName: 'partial-spike.fit',
      },
      identity: {
        sourceUid: 'file:partial-spike-avg',
        dedupeKey: 'dedupe-partial-spike-avg',
        datasetChecksum: 'checksum-partial-spike-avg',
      },
      summary: {
        name: 'Spiked Ride',
        sportType: 'CYCLING' as any,
        startTime: new Date(startMs).toISOString(),
        endTime: new Date(startMs + 109_000).toISOString(),
        timezone: 'UTC',
        distance: 872,
        elapsedTime: 109,
        timerTime: 109,
        avgSpeed: 8,
        maxSpeed: 8,
        avgPower: 591, // contaminated by 10x 4500W
        maxPower: 4500,
        avgHeartRate: 160, // contaminated by 10x 255 bpm
        maxHeartRate: 255,
      },
      laps: [],
      records,
      lengths: [],
      metadata: {},
    } as never;

    await materializer.materialize({
      itemJobId: 'item-partial-spike',
      userId: 'user-1',
      payload,
    });

    const createdData = prisma.activity.create.mock.calls[0]?.[0]
      ?.data as Record<string, unknown>;
    expect(createdData.maxPower).toBe(200);
    expect(createdData.avgPower).toBe(200);
    expect(Number(createdData.avgPower)).toBeLessThanOrEqual(
      Number(createdData.maxPower),
    );
    expect(createdData.maxHeartRate).toBe(150);
    expect(createdData.avgHeartRate).toBe(150);
    expect(Number(createdData.avgHeartRate)).toBeLessThanOrEqual(
      Number(createdData.maxHeartRate),
    );
  });

  it('handles cross-boundary lap edge cases: missing endTime derived from elapsedTime, empty clipped lap dropped, all-dirty sensors cleared, and non-finite timerTime guarded', async () => {
    const { prisma, materializer } = createMaterializerPrisma();
    prisma.activity.findFirst.mockResolvedValue(null);

    const startMs = Date.parse('2026-10-17T07:00:00.000Z');
    // 120s run: lap 0 (t=0..100s) has clean records; lap 1 (t=101..120s) has
    // all-dirty HR=255 / Power=4500 / Speed=50 (sanitized to undefined) / Cadence=255;
    // then 30s car tail (t=121..150s).
    const records = Array.from({ length: 151 }, (_, sec) => {
      const inCar = sec > 120;
      const inDirtyLap = sec >= 101 && sec <= 120;
      const dist = inCar ? 120 * 3.2 + (sec - 120) * 16 : sec * 3.2;
      return {
        index: sec,
        lapIndex: sec <= 100 ? 0 : inDirtyLap ? 1 : 2,
        timestamp: new Date(startMs + sec * 1_000).toISOString(),
        distance: dist,
        speed: inCar ? 16 : inDirtyLap ? -1 : 3.2,
        cadence: inCar ? 0 : inDirtyLap ? 255 : 86,
        heartRate: inCar ? 105 : inDirtyLap ? 255 : 155,
        power: inCar ? 900 : inDirtyLap ? 4500 : 250,
      };
    });

    const payload: CanonicalActivityPayload = {
      source: {
        kind: 'FILE',
        sourceUid: 'file:lap-4-edge-cases',
        fileName: 'lap-edges.fit',
      },
      identity: {
        sourceUid: 'file:lap-4-edge-cases',
        dedupeKey: 'dedupe-lap-4-edge-cases',
        datasetChecksum: 'checksum-lap-4-edge-cases',
      },
      summary: {
        name: 'Lap Edge Cases',
        sportType: 'RUN' as any,
        startTime: new Date(startMs).toISOString(),
        endTime: new Date(startMs + 150_000).toISOString(),
        timezone: 'UTC',
        distance: 864,
        elapsedTime: 150,
        timerTime: 150,
        avgSpeed: 864 / 150,
        maxSpeed: 16,
      },
      laps: [
        // Lap 0: uncropped, retained with normalized cadence and stripped 255 sentinel
        {
          index: 0,
          startTime: new Date(startMs).toISOString(),
          endTime: new Date(startMs + 100_000).toISOString(),
          elapsedTime: 100,
          timerTime: 100,
          distance: 320,
          avgSpeed: 3.2,
          maxSpeed: 3.2,
          avgCadence: 86,
          maxCadence: 255,
        },
        // Lap 1: cross-boundary lap with NO endTime (derived from elapsedTime=50),
        // non-finite timerTime, and all-dirty HR/Power/Speed/Cadence in retained window
        {
          index: 1,
          startTime: new Date(startMs + 101_000).toISOString(),
          endTime: undefined,
          elapsedTime: 50,
          timerTime: Number.NaN,
          distance: 544,
          avgSpeed: 10.88,
          maxSpeed: 16,
          avgHeartRate: 255,
          maxHeartRate: 255,
          avgPower: 4500,
          maxPower: 4500,
          avgCadence: 255,
          maxCadence: 255,
        },
        // Lap 99: cross-boundary lap starting before croppedEndMs (t=119.5s < 120s)
        // but with 0 retained records matching lapIndex=99 -> must be dropped.
        {
          index: 99,
          startTime: new Date(startMs + 119_500).toISOString(),
          endTime: new Date(startMs + 150_000).toISOString(),
          elapsedTime: 30,
          timerTime: 30,
          distance: 480,
          avgSpeed: 16,
          maxSpeed: 16,
          avgHeartRate: 255,
        },
      ],
      records,
      lengths: [],
      metadata: {},
    } as never;

    await materializer.materialize({
      itemJobId: 'item-lap-edges',
      userId: 'user-1',
      payload,
    });

    const createdLaps = prisma.activityLap.createMany.mock.calls[0]?.[0]
      ?.data as Array<Record<string, unknown>>;
    // Lap 99 (0 retained records) is dropped; only laps 0 and 1 remain.
    expect(createdLaps).toHaveLength(2);
    // Lap 0: uncropped cadence normalized (86 -> 172) and FIT sentinel 255 cleared
    expect(createdLaps[0]).toMatchObject({
      index: 0,
      avgCadence: 172,
      maxCadence: undefined,
    });
    // Lap 1: endTime derived -> clipped to t=120s (elapsed 19s), NaN timerTime
    // guarded to 19, and all-dirty HR/Power/Speed/Cadence explicitly cleared!
    expect(createdLaps[1]).toMatchObject({
      index: 1,
      elapsedTime: 19,
      timerTime: 19,
      maxSpeed: null,
      avgHeartRate: undefined,
      maxHeartRate: undefined,
      avgPower: undefined,
      maxPower: undefined,
      avgCadence: undefined,
      maxCadence: undefined,
    });
  });

  it('normalizes uncropped lap cadences consistently with activity cadence and handles laps: undefined safely', async () => {
    const { prisma, materializer } = createMaterializerPrisma();
    prisma.activity.findFirst.mockResolvedValue(null);

    const startMs = Date.parse('2026-10-18T07:00:00.000Z');
    const records = Array.from({ length: 20 }, (_, sec) => ({
      index: sec,
      lapIndex: 0,
      timestamp: new Date(startMs + sec * 1_000).toISOString(),
      distance: sec * 3.5,
      speed: 3.5,
      cadence: 86,
      heartRate: 152,
    }));

    const payloadWithLaps: CanonicalActivityPayload = {
      source: {
        kind: 'FILE',
        sourceUid: 'file:uncropped-lap-cadence',
        fileName: 'uncropped-lap.fit',
      },
      identity: {
        sourceUid: 'file:uncropped-lap-cadence',
        dedupeKey: 'dedupe-uncropped-lap-cadence',
        datasetChecksum: 'checksum-uncropped-lap-cadence',
      },
      summary: {
        name: 'Uncropped Run',
        sportType: 'RUN' as any,
        startTime: new Date(startMs).toISOString(),
        endTime: new Date(startMs + 19_000).toISOString(),
        timezone: 'UTC',
        distance: 66.5,
        elapsedTime: 19,
        timerTime: 19,
        avgSpeed: 3.5,
        maxSpeed: 3.5,
        avgCadence: 86,
        maxCadence: 90,
      },
      laps: [
        {
          index: 0,
          startTime: new Date(startMs).toISOString(),
          endTime: new Date(startMs + 19_000).toISOString(),
          elapsedTime: 19,
          timerTime: 19,
          distance: 66.5,
          avgCadence: 86,
          maxCadence: 255, // FIT sentinel must be stripped
        },
      ],
      records,
      lengths: [],
      metadata: {},
    } as never;

    await materializer.materialize({
      itemJobId: 'item-uncropped-lap',
      userId: 'user-1',
      payload: payloadWithLaps,
    });

    const createdData = prisma.activity.create.mock.calls[0]?.[0]
      ?.data as Record<string, unknown>;
    expect(createdData.avgCadence).toBe(172);
    expect(createdData.maxCadence).toBe(180);
    const createdLaps = prisma.activityLap.createMany.mock.calls[0]?.[0]
      ?.data as Array<Record<string, unknown>>;
    expect(createdLaps[0]).toMatchObject({
      avgCadence: 172,
      maxCadence: undefined,
    });

    // laps: undefined must not throw TypeError
    const payloadUndefinedLaps = {
      ...payloadWithLaps,
      source: {
        kind: 'FILE',
        sourceUid: 'file:undefined-laps',
        fileName: 'no-laps.fit',
      },
      identity: {
        sourceUid: 'file:undefined-laps',
        dedupeKey: 'dedupe-undefined-laps',
        datasetChecksum: 'checksum-undefined-laps',
      },
      laps: undefined,
    } as unknown as CanonicalActivityPayload;

    await expect(
      materializer.materialize({
        itemJobId: 'item-undefined-laps',
        userId: 'user-1',
        payload: payloadUndefinedLaps,
      }),
    ).resolves.toMatchObject({ created: true });
  });
});
