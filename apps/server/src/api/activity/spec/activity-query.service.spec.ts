import { describe, expect, it, jest } from '@jest/globals';
import { $Enums } from '@prisma/client';
import { ActivityQueryService } from '../activity-query.service';
import { ActivityService } from '../activity.service';
import { readyActivityWhere } from '@/utils/activity-ready-where';

function createService(overrides?: {
  activities?: Array<Record<string, unknown>>;
  count?: number;
  mirrors?: Array<{
    mirror: Record<string, unknown>;
    sortTime: Date | null;
  }>;
  loads?: Map<
    number,
    { actualLoad: number | null; actualLoadSource?: string | null }
  >;
  thumbUrls?: Map<number, { lightUrl: string | null; darkUrl: string | null }>;
  independent?: Array<{ scheduledDate: Date; sportType: string }>;
  userTimezone?: string;
  activePlan?: { startDate: Date; endDate: Date };
}) {
  const activities = overrides?.activities ?? [];
  const prisma = {
    activity: {
      count: jest.fn(async () => overrides?.count ?? activities.length),
      findMany: jest.fn(async (_args: unknown) => activities),
      findFirst: jest.fn(
        async (_args: unknown): Promise<Record<string, unknown> | null> => null,
      ),
    },
  };
  const findTimezone = jest.fn(async () =>
    overrides?.userTimezone ? { value: overrides.userTimezone } : null,
  );
  const users = { bodyMetrics: () => ({ findFirst: findTimezone }) };
  const planQuery = {
    findActiveDateRange: jest.fn(async () => overrides?.activePlan ?? null),
    findLinkCandidatesForDates: jest.fn(
      async () => overrides?.independent ?? [],
    ),
  };
  const loadReadout = {
    batchGetActualLoad: jest.fn(
      async () => overrides?.loads ?? new Map([[7, { actualLoad: 51 }]]),
    ),
    getActualLoadForActivity: jest.fn(async () => ({
      actualLoad: 51,
      actualLoadSource: 'TRIMP',
    })),
  };
  const thumbJobs = {
    getSucceededThumbUrlVariantMap: jest.fn(
      async () => overrides?.thumbUrls ?? new Map(),
    ),
  };
  const mapDerivation = {
    ensureThumbsBestEffort: jest.fn(async () => undefined),
  };
  const externalActivityMirrors = {
    listForUser: jest.fn(async () => []),
    listTimelineCandidates: jest.fn(async () => overrides?.mirrors ?? []),
  };
  const analysisConfigs = {
    listVersions: jest.fn(async () => []),
    resolveFromVersions: jest.fn(() => null),
    resolveFromVersionsOrDefault: jest.fn(() => ({
      defaultVdotSource: 'FACTOR',
      vo2maxCorrectionFactor: 1,
    })),
  };
  const service = new ActivityQueryService(
    prisma as never,
    users as never,
    { t: jest.fn((key: string) => key) } as never,
    planQuery as never,
    loadReadout as never,
    thumbJobs as never,
    mapDerivation as never,
    { read: jest.fn(async () => null) } as never,
    externalActivityMirrors as never,
    analysisConfigs as never,
  );
  return {
    service,
    findTimezone,
    prisma,
    loadReadout,
    analysisConfigs,
    thumbJobs,
    mapDerivation,
    externalActivityMirrors,
    planQuery,
  };
}

describe('ActivityQueryService', () => {
  it('uses frozen loads directly and only fetches unresolved loads for legacy activity cards', async () => {
    const { service, prisma, loadReadout, findTimezone } = createService({
      activities: [
        {
          id: 7,
          hashId: 'legacy',
          fitnessMetricsSnapshot: { resolutionVersion: 3 },
        },
        {
          id: 8,
          hashId: 'recent',
          fitnessMetricsSnapshot: { resolutionVersion: 4, actualLoad: 85 },
        },
        {
          id: 9,
          hashId: 'unknown',
          fitnessMetricsSnapshot: { resolutionVersion: 4, actualLoad: null },
        },
      ],
      loads: new Map([[7, { actualLoad: 22 }]]),
    });

    const result = await service.getActivityCards('owner', [
      'legacy',
      'recent',
      'unknown',
    ]);

    expect(findTimezone).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 'owner',
          type: 'TIMEZONE',
          effectiveDate: { lte: expect.any(Date) },
        },
      }),
    );
    expect(result.map(({ hashId, load }) => [hashId, load])).toEqual([
      ['legacy', 22],
      ['recent', 85],
      ['unknown', null],
    ]);
    expect(loadReadout.batchGetActualLoad).toHaveBeenCalledWith([7]);
    expect(prisma.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          id: true,
          fitnessMetricsSnapshot: {
            select: expect.objectContaining({ actualLoad: true }),
          },
        }),
      }),
    );
  });

  it('returns accurate unpaged totals without a separate count or enrichment for resolved cards', async () => {
    const { service, prisma, loadReadout, planQuery } = createService({
      activities: [
        {
          id: 1,
          hashId: 'frozen',
          startTime: new Date('2026-08-21T12:00:00Z'),
          planWorkoutLinks: [{ planWorkout: { id: 42 } }],
          fitnessMetricsSnapshot: { resolutionVersion: 4, actualLoad: 0 },
        },
      ],
    });

    const list = await service.getActivities('owner');

    expect(list.total).toBe(1);
    expect(list.activities[0]).toMatchObject({
      load: 0,
      planLinkUiVisible: true,
    });
    expect(prisma.activity.count).not.toHaveBeenCalled();
    expect(loadReadout.batchGetActualLoad).not.toHaveBeenCalled();
    expect(planQuery.findLinkCandidatesForDates).not.toHaveBeenCalled();
  });

  it('does not query the database or enrichment services for an empty batch', async () => {
    const { service, prisma, planQuery, thumbJobs, loadReadout } =
      createService();
    await expect(service.getActivityCards('owner', [])).resolves.toEqual([]);
    expect(prisma.activity.findMany).not.toHaveBeenCalled();
    expect(planQuery.findActiveDateRange).not.toHaveBeenCalled();
    expect(thumbJobs.getSucceededThumbUrlVariantMap).not.toHaveBeenCalled();
    expect(loadReadout.batchGetActualLoad).not.toHaveBeenCalled();
  });

  it('reads the same card metadata as the feed for a batch of owned, ready activities', async () => {
    const { service, prisma, mapDerivation, externalActivityMirrors } = createService({
      activities: [{
        id: 7,
        hashId: 'matched-ride',
        activityName: 'Morning ride',
        sportType: 'CYCLING',
        startTime: new Date('2026-08-21T01:00:00Z'),
        activitySources: [{ sourceKind: 'FILE', isPrimary: true }],
        thirdPartyMappings: [{
          id: 24,
          syncDirection: 'EXPORT',
          thirdPartyActivity: { provider: 'INTERVALS_ICU', externalId: 'ride-24' },
        }],
        planWorkoutLinks: [{
          source: 'MANUAL',
          planWorkout: { id: 'workout-7', planId: 'plan-1', name: 'Easy ride' },
        }],
      }],
    });

    await expect(service.getActivityCards('user-1', ['matched-ride', 'missing-ride']))
      .resolves.toEqual([expect.objectContaining({
        hashId: 'matched-ride',
        activitySources: [expect.objectContaining({ sourceKind: 'FILE' })],
        thirdPartyMappings: [expect.objectContaining({ provider: 'INTERVALS_ICU', syncDirection: 'EXPORT' })],
        linkedPlanWorkout: expect.objectContaining({ workoutId: 'workout-7', name: 'Easy ride' }),
        planLinkUiVisible: true,
      })]);
    expect(prisma.activity.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.activity.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { AND: [
        { userId: 'user-1', hashId: { in: ['matched-ride', 'missing-ride'] } },
        { state: 1, mergedIntoActivityId: null },
        { OR: [{ processingStatus: 'READY' }, { readyAt: { not: null } }] },
      ] },
    }));
    expect(prisma.activity.count).not.toHaveBeenCalled();
    expect(externalActivityMirrors.listForUser).not.toHaveBeenCalled();
    expect(mapDerivation.ensureThumbsBestEffort).not.toHaveBeenCalled();
  });

  it.each([
    { sport: 'RUN', courseSport: 'RUN', date: '2026-08-21', visible: true },
    { sport: 'RUN', courseSport: 'UNKNOWN', date: '2026-08-21', visible: true },
    { sport: null, courseSport: 'SWIM', date: '2026-08-21', visible: true },
    {
      sport: 'UNKNOWN',
      courseSport: 'SWIM',
      date: '2026-08-21',
      visible: true,
    },
    { sport: 'RUN', courseSport: 'SWIM', date: '2026-08-21', visible: false },
    { sport: 'RUN', courseSport: 'RUN', date: '2026-08-20', visible: false },
  ])(
    'shows a first manual-link action without an active plan only for an eligible independent day/sport: %j',
    async ({ sport, courseSport, date, visible }) => {
      const { service } = createService({
        activities: [
          {
            id: 7,
            hashId: 'run',
            sportType: sport,
            startTime: new Date('2026-08-20T23:30:00Z'),
            timezone: 'Asia/Shanghai',
            activitySources: [],
            thirdPartyMappings: [],
            planWorkoutLinks: [],
          },
        ],
        independent: [
          {
            scheduledDate: new Date(`${date}T00:00:00Z`),
            sportType: courseSport,
          },
        ],
      });
      const result = await service.getActivityTimeline({
        userId: 'user-1',
        limit: 20,
      });
      expect(result.items[0].kind).toBe('activity');
      expect(
        result.items[0].kind === 'activity' &&
          result.items[0].activity.planLinkUiVisible,
      ).toBe(visible);
    },
  );

  it.each([
    { view: 'timeline', activePlanOnly: false },
    { view: 'list', activePlanOnly: false },
    { view: 'timeline', activePlanOnly: true },
    { view: 'list', activePlanOnly: true },
  ])(
    'uses the athlete day for the manual-link action when the browser day differs: %j',
    async ({ view, activePlanOnly }) => {
      const { service, planQuery } = createService({
        userTimezone: 'Asia/Shanghai',
        activities: [
          {
            id: 7,
            hashId: 'run',
            sportType: 'RUN',
            startTime: new Date('2026-08-20T23:30:00Z'),
            timezone: null,
            activitySources: [],
            thirdPartyMappings: [],
            planWorkoutLinks: [],
          },
        ],
        activePlan: activePlanOnly
          ? {
              startDate: new Date('2026-08-21T00:00:00Z'),
              endDate: new Date('2026-08-21T00:00:00Z'),
            }
          : undefined,
        independent: activePlanOnly
          ? []
          : [
              {
                scheduledDate: new Date('2026-08-21T00:00:00Z'),
                sportType: 'RUN',
              },
            ],
      });
      const filters = { calendarTimeZone: 'America/New_York' };
      const activity =
        view === 'list'
          ? (await service.getActivities('user-1', filters)).activities[0]
          : (
              await service.getActivityTimeline({
                userId: 'user-1',
                filters,
                limit: 20,
              })
            ).items.flatMap((item) =>
              item.kind === 'activity' ? [item.activity] : [],
            )[0];
      expect(activity.planLinkUiVisible).toBe(true);
      if (activePlanOnly) {
        expect(planQuery.findLinkCandidatesForDates).not.toHaveBeenCalled();
      } else {
        expect(planQuery.findLinkCandidatesForDates).toHaveBeenCalledWith(
          'user-1',
          ['2026-08-21'],
        );
      }
    },
  );

  it('returns one server-ordered timeline across formal activities and mirrors', async () => {
    const { service } = createService({
      activities: [
        {
          id: 7,
          hashId: 'activity-7',
          activityName: 'Morning ride',
          sportType: $Enums.SportType.CYCLING,
          startTime: new Date('2026-08-20T01:00:00.000Z'),
          elapsedTime: 3600,
          activitySources: [],
          thirdPartyMappings: [],
          planWorkoutLinks: [],
          vo2max: null,
        },
      ],
      mirrors: [
        {
          sortTime: new Date('2026-08-20T02:00:00.000Z'),
          mirror: {
            id: 'mirror-1',
            kind: 'external_activity_mirror',
            title: 'Restricted run',
            startTime: '2026-08-20T02:00:00.000Z',
            discoveredVia: 'intervals_icu',
            originProvider: 'unknown',
            status: 'BLOCKED',
            reason: 'ORIGIN_CONNECTION_REQUIRED',
            action: 'MANAGE_CONNECTION',
          },
        },
      ],
    });

    const result = await service.getActivityTimeline({
      userId: 'user-1',
      limit: 20,
    });

    expect(result.items.map((item) => item.kind)).toEqual([
      'external_activity_mirror',
      'activity',
    ]);
    expect(result.totalActivities).toBe(1);
    expect(result.nextCursor).toBeNull();
  });

  it('uses the last server item as an opaque cursor and excludes mirrors for sport filters', async () => {
    const { service, externalActivityMirrors } = createService({
      activities: [
        {
          id: 9,
          hashId: 'activity-9',
          activityName: 'Run',
          sportType: $Enums.SportType.RUN,
          startTime: new Date('2026-08-20T03:00:00.000Z'),
          activitySources: [],
          thirdPartyMappings: [],
          planWorkoutLinks: [],
          vo2max: null,
        },
        {
          id: 8,
          hashId: 'activity-8',
          activityName: 'Earlier run',
          sportType: $Enums.SportType.RUN,
          startTime: new Date('2026-08-20T02:00:00.000Z'),
          activitySources: [],
          thirdPartyMappings: [],
          planWorkoutLinks: [],
          vo2max: null,
        },
      ],
    });

    const firstPage = await service.getActivityTimeline({
      userId: 'user-1',
      filters: { sportType: 'RUN' },
      limit: 1,
    });

    expect(firstPage.items).toHaveLength(1);
    expect(firstPage.nextCursor).toEqual(expect.any(String));
    expect(
      externalActivityMirrors.listTimelineCandidates,
    ).not.toHaveBeenCalled();
  });

  it('keeps list filtering, readout enrichment and thumbnail backfill together', async () => {
    const startTime = new Date('2026-08-20T01:00:00.000Z');
    const { service, prisma, mapDerivation } = createService({
      activities: [
        {
          id: 7,
          hashId: 'activity-7',
          activityName: 'Morning ride',
          sportType: $Enums.SportType.CYCLING,
          sportDefinitionCode: null,
          subSport: null,
          startTime,
          endTime: new Date('2026-08-20T02:00:00.000Z'),
          elapsedTime: 3600,
          distance: 30_000,
          timezone: 'Asia/Shanghai',
          activitySources: [],
          thirdPartyMappings: [],
          planWorkoutLinks: [],
          vo2max: null,
        },
      ],
    });

    const result = await service.getActivities(
      'user-1',
      { thirdPartyProvider: 'manual' },
      {},
      2,
      10,
    );

    expect(prisma.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 10, take: 10 }),
    );
    const query = prisma.activity.findMany.mock.calls[0][0] as {
      where: { AND: Array<Record<string, unknown>> };
    };
    expect(query.where.AND).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          OR: expect.arrayContaining([
            expect.objectContaining({
              activitySources: expect.objectContaining({
                some: expect.objectContaining({ sourceKind: 'FILE' }),
              }),
            }),
            expect.objectContaining({
              thirdPartyProvider: null,
              activitySources: { none: { isActive: true } },
            }),
          ]),
        }),
      ]),
    );
    expect(result).toMatchObject({
      total: 1,
      activities: [
        {
          id: 7,
          hashId: 'activity-7',
          load: 51,
          mapThumbnailUrl: null,
        },
      ],
    });
    expect(mapDerivation.ensureThumbsBestEffort).toHaveBeenCalledWith(
      [7],
      'user-1',
    );
  });

  it('does not materialize missing thumbnails for a read-only Demo feed', async () => {
    const { service, mapDerivation } = createService({
      activities: [
        {
          id: 7,
          hashId: 'activity-7',
          activityName: 'Public Demo ride',
          sportType: $Enums.SportType.CYCLING,
          startTime: new Date('2026-08-20T01:00:00.000Z'),
          elapsedTime: 3600,
          activitySources: [],
          thirdPartyMappings: [],
          planWorkoutLinks: [],
          vo2max: null,
        },
      ],
    });

    const result = await service.getActivityTimeline({
      userId: 'demo-owner',
      limit: 20,
      readOnly: true,
    });

    expect(result.items).toHaveLength(1);
    expect(mapDerivation.ensureThumbsBestEffort).not.toHaveBeenCalled();
  });

  it('orders AI search candidates by derived load', async () => {
    const rows = [
      {
        id: 1,
        startTime: new Date('2026-08-01T00:00:00.000Z'),
        trimp: { trimp100: 30 },
        coggan: null,
      },
      {
        id: 2,
        startTime: new Date('2026-08-02T00:00:00.000Z'),
        trimp: null,
        coggan: { bikeStress: 80 },
      },
      {
        id: 3,
        startTime: new Date('2026-08-03T00:00:00.000Z'),
        trimp: null,
        coggan: null,
      },
    ];
    const { service, prisma } = createService({
      activities: rows,
      loads: new Map([
        [1, { actualLoad: 30 }],
        [2, { actualLoad: 80 }],
        [3, { actualLoad: 50 }],
      ]),
    });

    const result = await service.searchActivitiesForAi({
      userId: 'user-1',
      limit: 1,
      offset: 1,
      sortBy: 'load',
      order: 'desc',
    });

    expect(result.map((row) => row.id)).toEqual([3]);
    expect(result.map((row) => row.aiLoad)).toEqual([50]);
    expect(prisma.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 2_001 }),
    );
    expect(prisma.activity.findMany.mock.calls[0][0]).not.toHaveProperty(
      'skip',
    );
  });

  it('only resolves VO2 max on the requested load-sorted page and projects summary fields', async () => {
    const { service, prisma, loadReadout, analysisConfigs } = createService({
      activities: [
        {
          id: 1,
          startTime: new Date('2026-08-01'),
          vo2max: { vo2maxVdotByHr: 55 },
        },
        {
          id: 2,
          startTime: new Date('2026-08-02'),
          fitnessMetricsSnapshot: {
            resolutionVersion: 4,
            actualLoad: 0,
            resolvedVo2maxValue: 48,
          },
        },
        {
          id: 3,
          startTime: new Date('2026-08-03'),
          fitnessMetricsSnapshot: { resolutionVersion: 4, actualLoad: null },
        },
      ],
      loads: new Map([[1, { actualLoad: 70 }]]),
    });
    const result = await service.searchActivitiesForAi({
      userId: 'owner',
      limit: 1,
      sortBy: 'load',
      order: 'asc',
    });
    expect(result).toMatchObject([{ id: 2, aiLoad: 0, aiVo2max: 48 }]);
    expect(loadReadout.batchGetActualLoad).toHaveBeenCalledWith([1]);
    expect(analysisConfigs.listVersions).not.toHaveBeenCalled();
    expect(prisma.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          description: true,
          planWorkoutLinks: expect.any(Object),
          fitnessMetricsSnapshot: {
            select: expect.objectContaining({ actualLoad: true }),
          },
        }),
      }),
    );
  });

  it('keeps the statistics lookahead row out of load resolution and private snapshots out of the response', async () => {
    const { service, loadReadout } = createService({
      activities: [
        {
          id: 1,
          fitnessMetricsSnapshot: { resolutionVersion: 4, actualLoad: 0 },
        },
        { id: 2 },
        { id: 3 },
      ],
      loads: new Map([[2, { actualLoad: 45 }]]),
    });
    const result = await service.getStatisticsRowsForMcp({
      userId: 'owner',
      limit: 2,
      from: new Date('2026-08-01'),
      to: new Date('2026-08-30'),
    });
    expect(result).toEqual([
      { id: 1, actualLoad: 0 },
      { id: 2, actualLoad: 45 },
      { id: 3, actualLoad: null },
    ]);
    expect(loadReadout.batchGetActualLoad).toHaveBeenCalledWith([2]);
  });

  it('searches the activity-local date before applying the result limit', async () => {
    const { service } = createService({
      activities: [
        { id: 3, startTime: new Date('2026-10-15T07:30:00Z'), timezone: 'America/Los_Angeles' },
        { id: 2, startTime: new Date('2026-10-15T06:30:00Z'), timezone: 'America/Los_Angeles' },
        { id: 1, startTime: new Date('2026-10-13T23:00:00Z'), timezone: null },
      ],
    });

    const rows = await service.searchActivitiesForAi({
      userId: 'user-1',
      limit: 2,
      calendar: { from: '2026-10-14', to: '2026-10-14', timezone: 'Asia/Shanghai' },
    });

    expect(rows.map((row) => row.id)).toEqual([2, 1]);
  });

  it('applies the optional recent activity cutoff before limiting by user and sport', async () => {
    const { service, prisma } = createService();
    const to = new Date('2026-10-15T15:59:59.999Z');
    await service.getRecentActivitiesForAi({
      userId: 'owner',
      sportType: 'RUN',
      limit: 3,
      to,
    });
    expect(prisma.activity.findMany).toHaveBeenCalledWith({
      where: readyActivityWhere({
        userId: 'owner',
        AND: [
          {
            sportType: 'RUN',
            AND: [
              {
                OR: [
                  { sportDefinitionCode: null },
                  {
                    sportDefinitionCode: {
                      notIn: ['WALKING', 'INDOOR_WALKING', 'HIKING'],
                    },
                  },
                ],
              },
            ],
          },
        ],
        startTime: { lte: to },
      }),
      orderBy: { startTime: 'desc' },
      take: 3,
      select: expect.objectContaining({
        hashId: true,
        avgPower: true,
        pwHr: true,
        paHr: true,
        ascent: true,
        trimp: { select: { trimp100: true } },
        coggan: {
          select: expect.objectContaining({
            bikeStress: true,
            isopower: true,
            intensityFactor: true,
            efficiencyFactor: true,
          }),
        },
        fitnessMetricsSnapshot: {
          select: expect.objectContaining({
            resolutionVersion: true,
            actualLoad: true,
            resolvedVo2maxValue: true,
            ftpValue: true,
          }),
        },
      }),
    });
    await service.getRecentActivitiesForAi({ userId: 'owner', limit: 10 });
    expect(prisma.activity.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: readyActivityWhere({ userId: 'owner' }),
        take: 10,
      }),
    );
  });

  it('enriches recent AI activities with the same resolved load as the feed', async () => {
    const { service } = createService({
      activities: [
        {
          id: 2415,
          hashId: 'activity-2415',
          sportType: $Enums.SportType.RUN,
          trimp: { trimp100: 0 },
          coggan: { bikeStress: 0 },
          vo2max: null,
        },
      ],
      loads: new Map([[2415, { actualLoad: 51.6, actualLoadSource: 'PACE' }]]),
    });

    const rows = await service.getRecentActivitiesForAi({
      userId: 'user-1',
      limit: 10,
    });

    expect(rows[0]).toMatchObject({
      aiLoad: 51.6,
      aiLoadSource: 'PACE',
    });
  });

  it('uses the same pace load as the activity screen and preserves unknown loads', async () => {
    const { service } = createService({
      activities: [{ id: 2415, trimp: null, coggan: null }, { id: 2416 }],
      loads: new Map([
        [2415, { actualLoad: 1.7499, actualLoadSource: 'PACE' }],
      ]),
    });
    const rows = await service.searchActivitiesForAi({
      userId: 'user-1',
      limit: 2,
    });
    expect(rows[0]).toMatchObject({ aiLoad: 1.7499, aiLoadSource: 'PACE' });
    expect(rows[1]).toMatchObject({ aiLoad: null, aiLoadSource: null });
  });

  it.each([
    {
      method: 'getHeartRateBaseByActivityHashId',
      result: { avg: 150, peakEpoc: 23.45, trimp: 0, userMaxHR: 195 },
      select: {
        epoc: { select: { epoc: true } },
        trimp: { select: { trimp: true } },
      },
    },
    {
      method: 'getActivityPowerBaseByHashId',
      result: {
        avg: 210,
        WKG: 3,
        ftp: 260,
        cp: 253,
        coggan: { NP: 230 },
        skiba: { ETSS: 53 },
      },
      select: {
        avgPower: true,
        coggan: expect.any(Object),
        bikeScore: expect.any(Object),
      },
    },
    {
      method: 'getPaceBaseByActivityHashId',
      result: { avgSpeed: 3.1, avgGap: 0.27, vo2max: 49 },
      select: {
        avgSpeed: true,
        avgGAP: true,
        fitnessMetricsSnapshot: expect.any(Object),
      },
    },
  ] as const)(
    'projects only the required relations for $method',
    async ({ method, result, select }) => {
      const { service: activityQuery, prisma } = createService();
      const activity = {
        id: 42,
        userId: 'owner',
        sportType: 'RUN',
        startTime: new Date('2026-11-01T12:00Z'),
        avgPower: 210,
        avgHeartRate: 150,
        avgSpeed: 3.1,
        avgGAP: 4.5,
        epoc: { epoc: 23.45 },
        trimp: { trimp: 0 },
        coggan: { isopower: 230 },
        bikeScore: { bikeScore: 53 },
        fitnessMetricsSnapshot: {
          resolutionVersion: 4,
          ftpValue: 260,
          cpValue: 253,
          resolvedVo2maxValue: 49,
        },
      };
      prisma.activity.findFirst.mockResolvedValue(activity);
      const findUnique = jest.fn(async () => activity);
      Object.assign(prisma.activity, { findUnique });
      const service = Object.assign(Object.create(ActivityService.prototype), {
        activityQuery,
        prisma: {
          ...prisma,
          activityTrainingEffect: { findFirst: async () => activity.epoc },
          activityTrimp: { findFirst: async () => activity.trimp },
        },
        userService: {
          getUserHeartRateThreshold: async () => ({
            maxHeartRate: 195,
            restingHeartRate: 55,
          }),
          getComposedUserProfile: async () => ({
            weight: 70,
            ftp: 280,
            cp: 269,
          }),
        },
      }) as ActivityService;

      await expect(service[method]('ride', 'owner')).resolves.toMatchObject(
        result,
      );
      expect(findUnique).not.toHaveBeenCalled();
      expect(prisma.activity.findFirst.mock.calls).toEqual([
        [
          {
            where: readyActivityWhere({ userId: 'owner', hashId: 'ride' }),
            select: expect.objectContaining({ ...select, userId: true }),
          },
        ],
      ]);
    },
  );

  it('skips invalid or rounded-zero heart rate while preserving zero-watt samples', async () => {
    const { service: activityQuery, prisma } = createService();
    prisma.activity.findFirst.mockResolvedValue({ id: 42, userId: 'owner' });
    const aggregateByTimeMulti = jest.fn(async () => [
      { time_period: 'a', heartRate: 0, power: 100 },
      { time_period: 'b', heartRate: 0.1, power: 100 },
      { time_period: 'c', heartRate: 120, power: 0 },
      { time_period: 'd', heartRate: 150, power: 225, distance: 1.5 },
      { time_period: 'e', heartRate: 120, power: Infinity },
    ]);
    const service = Object.assign(Object.create(ActivityService.prototype), {
      activityQuery,
      prisma,
      sensorDataService: { aggregateByTimeMulti },
    }) as ActivityService;
    await expect(
      service.getHeartRatePowerRatio('ride', 'owner'),
    ).resolves.toEqual([
      { time: 'c', heartRate: 120, power: 0, ratio: 0, distance: 0 },
      { time: 'd', heartRate: 150, power: 225, ratio: 1.5, distance: 1.5 },
    ]);
    expect(aggregateByTimeMulti).toHaveBeenCalledWith(
      [42],
      ['heartRate', 'power', 'distance'],
      'second',
    );
  });

  it('rejects missing owners before querying activities or aliases', async () => {
    const { service, prisma } = createService();
    await expect(
      service.getActivityMetricContext('ride', ''),
    ).rejects.toThrow();
    await expect(
      service.getActivityTimeline({ userId: undefined, limit: 3 }),
    ).rejects.toThrow();
    await expect(service.getActivities(undefined)).rejects.toThrow();
    expect(prisma.activity.findFirst).not.toHaveBeenCalled();
    expect(prisma.activity.findMany).not.toHaveBeenCalled();
    expect(prisma.activity.count).not.toHaveBeenCalled();
  });

  it('reuses immutable loads and VO2 max in all activity projections without rereading history', async () => {
    const row = {
      id: 42,
      userId: 'owner',
      startTime: new Date('2026-12-12T01:00Z'),
      fitnessMetricsSnapshot: {
        resolutionVersion: 4,
        actualLoad: 83.57,
        actualLoadSource: 'SESSION_RPE',
        resolvedVo2maxValue: 47.8,
        resolvedVo2maxSource: 'RACE',
      },
    };
    const { service, prisma, loadReadout, analysisConfigs } = createService({
      activities: [row],
    });
    const args = { userId: 'owner', limit: 5 };
    const expected = {
      aiLoad: 83.57,
      aiLoadSource: 'SESSIONRPE',
      aiVo2max: 47.8,
      aiVo2maxSource: 'RACE',
    };
    await expect(service.getRecentActivitiesForAi(args)).resolves.toMatchObject(
      [expected],
    );
    await expect(service.searchActivitiesForAi(args)).resolves.toMatchObject([
      expected,
    ]);
    prisma.activity.findFirst.mockResolvedValueOnce(row);
    await expect(
      service.getActivityByHashIdForAi('ride', 'owner'),
    ).resolves.toMatchObject({
      actualLoad: 83.57,
      actualLoadSource: 'SESSIONRPE',
    });
    expect(analysisConfigs.listVersions).not.toHaveBeenCalled();
    expect(loadReadout.batchGetActualLoad).not.toHaveBeenCalled();
    expect(loadReadout.getActualLoadForActivity).not.toHaveBeenCalled();
  });

  it('resolves only the owned, ready metric context through a merged hash', async () => {
    const { service, prisma } = createService();
    prisma.activity.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ mergedIntoActivityId: 144 })
      .mockResolvedValueOnce({ userId: 'owner', id: 144, timezone: 'UTC' });

    await expect(
      service.getActivityMetricContext('alias', 'owner'),
    ).resolves.toMatchObject({ id: 144, timezone: 'UTC' });

    const select = expect.objectContaining({
      userId: true,
      id: true,
      sportType: true,
      startTime: true,
      timezone: true,
    });
    expect(prisma.activity.findFirst.mock.calls).toEqual([
      [
        {
          where: readyActivityWhere({ hashId: 'alias', userId: 'owner' }),
          select,
        },
      ],
      [
        {
          where: {
            userId: 'owner',
            hashId: 'alias',
            state: 0,
            mergedIntoActivityId: { not: null },
          },
          select: { mergedIntoActivityId: true },
        },
      ],
      [{ where: readyActivityWhere({ id: 144, userId: 'owner' }), select }],
    ]);
  });

  it('does not repeat the same owned detail lookup when a hash is missing', async () => {
    const { service, prisma } = createService();
    await expect(
      service.getActivityByIdentifier('missing', 'owner'),
    ).rejects.toThrow();
    expect(prisma.activity.findFirst).toHaveBeenCalledTimes(2);
  });

  it('resolves legacy numeric aliases without exposing snapshots or recomputing frozen null loads', async () => {
    const { service, prisma, loadReadout } = createService();
    prisma.activity.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ mergedIntoActivityId: 144 })
      .mockResolvedValueOnce({
        id: 144,
        hashId: 'survivor',
        userId: 'owner',
        avgSpeed: 2.8,
        fitnessMetricsSnapshot: {
          resolutionVersion: 4,
          actualLoad: null,
          actualLoadSource: null,
        },
      });
    const result = await service.getActivityByIdentifier(' 42 ', 'owner');
    expect(result).toMatchObject({
      hashId: 'survivor',
      averageSpeed: 2.8,
      load: null,
      actualLoadSource: null,
    });
    expect(result).not.toHaveProperty('fitnessMetricsSnapshot');
    expect(loadReadout.getActualLoadForActivity).not.toHaveBeenCalled();
    expect(prisma.activity.findFirst.mock.calls[1][0]).toMatchObject({
      where: readyActivityWhere({ userId: 'owner', id: 42 }),
    });
    expect(prisma.activity.findFirst.mock.calls[3][0]).toMatchObject({
      where: readyActivityWhere({ userId: 'owner', id: 144 }),
      include: { fitnessMetricsSnapshot: { select: { actualLoad: true } } },
    });
  });

  it('loads peak interval relations on the hash-id detail path', async () => {
    const { service, prisma } = createService();
    prisma.activity.findFirst.mockResolvedValueOnce({
      id: 144,
      hashId: 'activity-144',
      userId: 'user-1',
      sportDefinitionCode: null,
      subSport: null,
      avgSpeed: 2.55,
      laps: [],
      activityPeakMetrics: [{ type: 'power', scaleValue: 300 }],
      activityPerformanceTTs: [],
    });

    const result = await service.getActivityByIdentifier(
      'activity-144',
      'user-1',
    );

    expect(prisma.activity.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          laps: true,
          activityPeakMetrics: expect.any(Object),
          activityPerformanceTTs: expect.any(Object),
        }),
      }),
    );
    expect(result).toMatchObject({
      averageSpeed: 2.55,
      activityPeakMetrics: [{ type: 'power', scaleValue: 300 }],
    });
  });

  it.each([
    {
      label: 'explicit mobile_app recordingSource metadata',
      thirdPartyProvider: 'upload',
      activitySources: [
        {
          id: 'src-1',
          sourceKind: 'FILE',
          isPrimary: true,
          metadata: {
            recordingSource: 'mobile_app',
            fitContext: { deviceName: 'TrainingLoad' },
          },
        },
      ],
      expectedDeviceName: 'TrainingLoad',
      expectedRecordingSource: 'mobile_app',
    },
    {
      label: 'explicit watch_app recordingSource metadata',
      thirdPartyProvider: 'upload',
      activitySources: [
        {
          id: 'src-2',
          sourceKind: 'FILE',
          isPrimary: true,
          metadata: {
            recordingSource: 'watch_app',
            fitContext: { deviceName: 'TrainingLoad Watch' },
          },
        },
      ],
      expectedDeviceName: 'TrainingLoad Watch',
      expectedRecordingSource: 'watch_app',
    },
    {
      label: 'legacy TrainingLoad iPhone upload inferred as mobile_app',
      thirdPartyProvider: 'upload',
      activitySources: [
        {
          id: 'src-3',
          sourceKind: 'FILE',
          isPrimary: true,
          metadata: {
            fitContext: { deviceName: 'TrainingLoad iPhone' },
          },
        },
      ],
      expectedDeviceName: 'TrainingLoad iPhone',
      expectedRecordingSource: 'mobile_app',
    },
    {
      label: 'legacy TrainingLoad Watch upload inferred as watch_app',
      thirdPartyProvider: 'upload',
      activitySources: [
        {
          id: 'src-4',
          sourceKind: 'FILE',
          isPrimary: true,
          metadata: {
            fitContext: { deviceName: 'TrainingLoad Watch' },
          },
        },
      ],
      expectedDeviceName: 'TrainingLoad Watch',
      expectedRecordingSource: 'watch_app',
    },
    {
      label: 'normal Garmin file upload stays null recordingSource',
      thirdPartyProvider: 'upload',
      activitySources: [
        {
          id: 'src-5',
          sourceKind: 'FILE',
          isPrimary: true,
          metadata: {
            fitContext: { deviceName: 'Garmin Forerunner 965' },
          },
        },
      ],
      expectedDeviceName: 'Garmin Forerunner 965',
      expectedRecordingSource: null,
    },
    {
      label: 'third-party provider sync keeps recordingSource null',
      thirdPartyProvider: 'garmin',
      activitySources: [
        {
          id: 'src-6',
          sourceKind: 'GARMIN',
          isPrimary: true,
          metadata: {
            fitContext: { deviceName: 'TrainingLoad' },
          },
        },
      ],
      expectedDeviceName: 'TrainingLoad',
      expectedRecordingSource: null,
    },
  ])(
    'exposes deviceName and recordingSource cleanly ($label) without leaking raw source metadata',
    async ({
      thirdPartyProvider,
      activitySources,
      expectedDeviceName,
      expectedRecordingSource,
    }) => {
      const { service, prisma } = createService();
      prisma.activity.findFirst.mockResolvedValueOnce({
        id: 301,
        hashId: 'activity-301',
        userId: 'user-1',
        thirdPartyProvider,
        sportDefinitionCode: null,
        subSport: null,
        avgSpeed: 3.2,
        laps: [],
        activitySources,
        activityPeakMetrics: [],
        activityPerformanceTTs: [],
      });

      const detail = await service.getActivityByIdentifier(
        'activity-301',
        'user-1',
      );

      expect(detail).toMatchObject({
        deviceName: expectedDeviceName,
        recordingSource: expectedRecordingSource,
      });
      expect(detail.activitySources?.[0]).not.toHaveProperty('metadata');
    },
  );
});
