import { ImportBatchJobStatus, ImportSourceKind } from '@prisma/client';
import { TrainingDataCoverageQueryService } from '../training-data-coverage-query.service';

describe('TrainingDataCoverageQueryService', () => {
  it('recognizes a strength summary without inventing missing load, heart rate or sets', async () => {
    const findMany = jest.fn(async () => [
      {
        hashId: 'strength-summary',
        activityName: 'Synthetic strength session',
        sportType: 'UNKNOWN',
        sportDefinitionCode: 'STRENGTH_TRAINING',
        startTime: new Date('2026-12-01T08:00:00Z'),
        timerTime: null,
        elapsedTime: 3600,
        calories: 300,
        distance: null,
        avgHeartRate: null,
        avgPower: null,
        sessionRpe: null,
        updatedAt: new Date('2026-12-01T09:00:00Z'),
        readyAt: new Date('2026-12-01T09:00:00Z'),
        activitySources: [
          { metadata: { dataAvailability: { kind: 'SUMMARY_ONLY' } } },
        ],
        fitnessMetricsSnapshot: { actualLoad: null, actualLoadSource: null },
      },
    ]);
    const service = new TrainingDataCoverageQueryService(
      { findMany } as never,
      {} as never,
      {} as never,
    );
    const facts = await service.recentActivityFacts(
      'owner',
      new Date('2026-11-30T00:00:00Z'),
    );
    expect(facts).toEqual([
      expect.objectContaining({
        sportDefinitionCode: 'STRENGTH_TRAINING',
        durationMinutes: 60,
        elapsedMinutes: 60,
        calories: 300,
        dataAvailability: 'SUMMARY_ONLY',
        avgHeartRate: null,
        avgPower: null,
        sessionRpe: null,
        strengthSetCount: null,
        actualLoad: null,
        actualLoadSource: null,
      }),
    ]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ AND: expect.any(Array) }),
        select: expect.objectContaining({ sportDefinitionCode: true }),
      }),
    );
  });
  it('reads lightweight activity evidence without inspecting provider connections', async () => {
    const activities = {
      dataCoverageSince: jest.fn(async () => ({
        readyCount: 2,
        latestReadyAt: '2026-10-25T08:00:00.000Z',
        bySource: [],
        processing: [],
      })),
    };
    const importJobs = {
      batchJobs: jest.fn(() => ({ findMany: jest.fn() })),
    };
    const integrations = { listForUser: jest.fn() };
    const service = new TrainingDataCoverageQueryService(
      activities as never,
      importJobs as never,
      integrations as never,
    );

    const result = await service.activityEvidence({
      userId: 'user-1',
      windowDays: 30,
      now: new Date('2026-10-26T08:00:00.000Z'),
    });

    expect(result).toMatchObject({
      kind: 'activity_evidence',
      window: { days: 30 },
      activities: {
        readyCount: 2,
        latestReadyAt: '2026-10-25T08:00:00.000Z',
      },
    });
    expect(integrations.listForUser).not.toHaveBeenCalled();
    expect(importJobs.batchJobs).not.toHaveBeenCalled();
  });

  it('separates sync and processing facts from coaching judgment', async () => {
    const activities = {
      dataCoverageSince: jest.fn(async () => ({
        readyCount: 0,
        latestReadyAt: null,
        bySource: [],
        processing: [{ status: 'ANALYZING', count: 1 }],
      })),
    };
    const recentBatch = {
      id: 'batch-1',
      sourceKind: ImportSourceKind.FILE,
      status: ImportBatchJobStatus.POST_PROCESSING,
      totalCount: 1,
      successCount: 1,
      failedCount: 0,
      skippedCount: 0,
      createdAt: new Date('2026-10-25T08:00:00.000Z'),
      completedAt: null,
    };
    const importJobs = {
      batchJobs: () => ({ findMany: jest.fn(async () => [recentBatch]) }),
    };
    const integrations = {
      listForUser: jest.fn(async () => [
        {
          provider: 'intervals_icu',
          enabled: true,
          connected: true,
          connectionState: 'ACTIVE',
          operations: {
            completedActivities: {
              import: { state: 'AUTOMATIC_ENABLED' },
            },
          },
          sync: {
            startedAt: '2026-10-26T07:55:00.000Z',
            completedAt: '2026-10-25T08:00:00.000Z',
            lastError: null,
          },
        },
      ]),
    };
    const service = new TrainingDataCoverageQueryService(
      activities as never,
      importJobs as never,
      integrations as never,
    );

    const result = await service.snapshot({
      userId: 'user-1',
      windowDays: 35,
      now: new Date('2026-10-26T08:00:00.000Z'),
    });

    expect(result.signals).toEqual({
      hasConnectedActivityImport: true,
      hasAutomaticActivityImport: true,
      hasRecentFileImport: true,
      syncInProgress: true,
      syncError: false,
      activityProcessingPending: true,
    });
    expect(result.availableActivityImportMethods).toEqual({
      fileUpload: {
        enabled: true,
        formats: ['FIT', 'TCX', 'GPX'],
      },
      providers: [
        {
          provider: 'intervals_icu',
          enabled: true,
          connected: true,
          connectionState: 'ACTIVE',
          activityImportState: 'AUTOMATIC_ENABLED',
        },
      ],
    });
    expect(result).not.toHaveProperty('isResting');
    expect(result.imports.activeBatchCount).toBe(1);
  });

  it('expires syncInProgress after 15 minutes so an interrupted sync never wedges in SYNCING', async () => {
    const activities = {
      dataCoverageSince: jest.fn(async () => ({
        readyCount: 4,
        latestReadyAt: '2026-10-25T08:00:00.000Z',
        bySource: [],
        processing: [],
      })),
    };
    const importJobs = {
      batchJobs: () => ({ findMany: jest.fn(async () => []) }),
    };
    const integrations = {
      listForUser: jest.fn(async () => [
        {
          provider: 'garmin',
          enabled: true,
          connected: true,
          connectionState: 'ACTIVE',
          operations: {
            completedActivities: {
              import: { state: 'AUTOMATIC_ENABLED' },
            },
          },
          sync: {
            startedAt: '2026-10-26T07:30:00.000Z', // 30 minutes ago, never completed
            completedAt: null,
            lastError: null,
          },
        },
      ]),
    };
    const service = new TrainingDataCoverageQueryService(
      activities as never,
      importJobs as never,
      integrations as never,
    );

    const result = await service.snapshot({
      userId: 'user-1',
      windowDays: 35,
      now: new Date('2026-10-26T08:00:00.000Z'),
    });

    expect(result.signals.syncInProgress).toBe(false);
  });

  it('unconditionally emits actualLoad, actualLoadSource, localDate and dayOfWeek for full-record activities (I-28)', async () => {
    const findMany = jest.fn(async () => [
      {
        id: 101,
        hashId: 'ride-dec05',
        activityName: 'Uetliberg + Antennentrail',
        sportType: 'CYCLING',
        sportDefinitionCode: 'MOUNTAIN_BIKING',
        startTime: new Date('2026-12-05T10:00:00Z'),
        timezone: 'Europe/Zurich',
        timerTime: 5772,
        elapsedTime: 6100,
        calories: 780,
        distance: 24500,
        avgHeartRate: 115,
        avgPower: null,
        sessionRpe: null,
        updatedAt: new Date('2026-12-05T12:00:00Z'),
        readyAt: new Date('2026-12-05T12:00:00Z'),
        activitySources: [{ metadata: {} }],
        fitnessMetricsSnapshot: {
          resolutionVersion: 4,
          actualLoad: 118.43,
          actualLoadSource: 'TRIMP',
        },
      },
      {
        id: 102,
        hashId: 'legacy-run',
        activityName: 'Legacy Z2 Run',
        sportType: 'RUN',
        sportDefinitionCode: 'RUNNING',
        startTime: new Date('2026-12-20T08:00:00Z'),
        timezone: 'Europe/Zurich',
        timerTime: 3300,
        elapsedTime: 3360,
        calories: 520,
        distance: 9500,
        avgHeartRate: 138,
        avgPower: null,
        sessionRpe: null,
        updatedAt: new Date('2026-12-20T09:00:00Z'),
        readyAt: new Date('2026-12-20T09:00:00Z'),
        activitySources: [{ metadata: {} }],
        fitnessMetricsSnapshot: null,
      },
    ]);
    const batchGetActualLoad = jest.fn(
      async () =>
        new Map([
          [102, { actualLoad: 64.26, actualLoadSource: 'TRIMP' as const }],
        ]),
    );
    const service = new TrainingDataCoverageQueryService(
      { findMany } as never,
      {} as never,
      {} as never,
      { batchGetActualLoad } as never,
    );

    const facts = await service.recentActivityFacts(
      'u_633debbed630',
      new Date('2026-10-01T00:00:00Z'),
      12,
      'Europe/Zurich',
    );

    expect(batchGetActualLoad).toHaveBeenCalledWith([102]);
    expect(facts[0]).toMatchObject({
      hashId: 'ride-dec05',
      sportType: 'CYCLING',
      actualLoad: 118.4,
      actualLoadSource: 'TRIMP',
      localDate: '2026-12-05',
      dayOfWeek: 'Saturday',
    });
    expect(facts[0]).not.toHaveProperty('dataAvailability');
    expect(facts[1]).toMatchObject({
      hashId: 'legacy-run',
      sportType: 'RUN',
      actualLoad: 64.3,
      actualLoadSource: 'TRIMP',
      localDate: '2026-12-20',
      dayOfWeek: 'Sunday',
    });
  });
});
