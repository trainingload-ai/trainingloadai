import { describe, expect, it, jest } from '@jest/globals';
import { SportType } from '@prisma/client';
import {
  buildAiSportTypePrismaFilter,
  extractProviderSportTypeFromSources,
  resolveEffectiveAiSportType,
} from '../ai-activity-sport.util';
import { buildActivityTrainingDataset } from '../training-analytics';
import { ActivityQueryService } from '@/api/activity/activity-query.service';
import { ActivityReadService } from '@/api/activity/activity-read.service';
import { buildReviewReportTraining } from '@/review/review-report';
import { ReviewDigestService } from '@/review/review-digest.service';
import { CoachReviewContextService } from '@/review/coach-review-context.service';
import { CoachToolsService } from '../coach-tools.service';

describe('CI-19A-1: read-side sport semantics across all 8 seams', () => {
  it('resolves distinct sport definitions, providerSportType zero-migration fallbacks, and builds Prisma filters', () => {
    expect(resolveEffectiveAiSportType('RUN', 'WALKING')).toBe('WALKING');
    expect(resolveEffectiveAiSportType('RUN', 'INDOOR_WALKING')).toBe(
      'WALKING',
    );
    expect(resolveEffectiveAiSportType('RUN', 'HIKING')).toBe('HIKING');
    expect(resolveEffectiveAiSportType('UNKNOWN', 'NORDIC_SKIING')).toBe(
      'NORDIC_SKIING',
    );
    expect(resolveEffectiveAiSportType('UNKNOWN', 'BACKCOUNTRY_SKIING')).toBe(
      'BACKCOUNTRY_SKIING',
    );
    expect(resolveEffectiveAiSportType('UNKNOWN', 'ALPINE_SKIING')).toBe(
      'ALPINE_SKIING',
    );
    expect(resolveEffectiveAiSportType('UNKNOWN', 'SNOWBOARDING')).toBe(
      'SNOWBOARDING',
    );
    expect(resolveEffectiveAiSportType('UNKNOWN', 'ROWING')).toBe('ROWING');
    expect(resolveEffectiveAiSportType('UNKNOWN', 'ELLIPTICAL')).toBe(
      'ELLIPTICAL',
    );

    // Zero-migration providerSportType fallback when definition is OTHER or absent.
    expect(resolveEffectiveAiSportType('UNKNOWN', 'OTHER', 'NordicSki')).toBe(
      'NORDIC_SKIING',
    );
    expect(
      resolveEffectiveAiSportType('UNKNOWN', 'OTHER', 'BackcountrySki'),
    ).toBe('BACKCOUNTRY_SKIING');
    expect(resolveEffectiveAiSportType('RUN', 'OTHER', 'Walk')).toBe('WALKING');
    expect(resolveEffectiveAiSportType('RUN', null, 'Hike')).toBe('HIKING');
    expect(
      extractProviderSportTypeFromSources([
        { metadata: { providerSportType: 'NordicSki' } },
      ]),
    ).toBe('NordicSki');

    // RUN filter excludes walking/hiking while preserving null definition rows.
    const runFilter = buildAiSportTypePrismaFilter('RUN');
    expect(runFilter).toEqual({
      sportType: SportType.RUN,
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
    });
    expect(buildAiSportTypePrismaFilter('WALKING')).toEqual({
      sportDefinitionCode: { in: ['WALKING', 'INDOOR_WALKING'] },
    });
    expect(buildAiSportTypePrismaFilter('HIKING')).toEqual({
      sportDefinitionCode: 'HIKING',
    });
  });

  it('buckets WALKING and NordicSki separately from RUN in training.aggregate (groupBy ACTIVITY and SPORT)', () => {
    const activities = [
      {
        hashId: 'h-run',
        activityName: 'Treadmill Run',
        sportType: SportType.RUN,
        sportDefinitionCode: 'TREADMILL_RUNNING',
        startTime: new Date('2026-12-07T10:00:00.000Z'),
        timezone: 'UTC',
        timerTime: 1595,
        elapsedTime: 1595,
        distance: 2070,
        avgHeartRate: 145,
        avgPower: null,
      },
      {
        hashId: 'h-walk',
        activityName: 'Walking',
        sportType: SportType.RUN,
        sportDefinitionCode: 'WALKING',
        startTime: new Date('2026-12-25T10:00:00.000Z'),
        timezone: 'UTC',
        timerTime: 499,
        elapsedTime: 499,
        distance: 532.72,
        avgHeartRate: 98,
        avgPower: null,
      },
      {
        hashId: 'h-ski',
        activityName: 'Nordic Ski',
        sportType: SportType.UNKNOWN,
        sportDefinitionCode: 'OTHER',
        activitySources: [{ metadata: { providerSportType: 'NordicSki' } }],
        startTime: new Date('2026-12-26T10:00:00.000Z'),
        timezone: 'UTC',
        timerTime: 3600,
        elapsedTime: 3600,
        distance: 12000,
        avgHeartRate: 152,
        avgPower: null,
      },
    ];

    const bySport = buildActivityTrainingDataset({
      query: {
        source: 'ACTIVITIES',
        from: '2026-12-01',
        to: '2026-12-28',
        groupBy: 'SPORT',
        measures: ['ACTIVITY_COUNT', 'DISTANCE_KM'],
      },
      timezone: 'UTC',
      activities,
      truncated: false,
    });
    expect(bySport.rows.map((r) => r.sportType)).toEqual([
      'NORDIC_SKIING',
      'RUN',
      'WALKING',
    ]);
    expect(
      bySport.rows.find((r) => r.sportType === 'RUN')?.values.ACTIVITY_COUNT,
    ).toBe(1);

    const byActivity = buildActivityTrainingDataset({
      query: {
        source: 'ACTIVITIES',
        from: '2026-12-01',
        to: '2026-12-28',
        groupBy: 'ACTIVITY',
        measures: ['DURATION_MIN'],
      },
      timezone: 'UTC',
      activities,
      truncated: false,
    });
    expect(
      byActivity.rows.find((r) => r.activityHashId === 'h-walk')?.sportType,
    ).toBe('WALKING');
    expect(
      byActivity.rows.find((r) => r.activityHashId === 'h-ski')?.sportType,
    ).toBe('NORDIC_SKIING');
  });

  it('applies buildAiSportTypePrismaFilter and returns effective sport in ActivityQueryService.searchActivitiesForAi and getRecentActivitiesForAi', async () => {
    const findMany = jest.fn(async () => [
      {
        id: 8483,
        userId: 'u-1',
        hashId: 'h-walk',
        sportType: SportType.RUN,
        sportDefinitionCode: 'WALKING',
        startTime: new Date('2026-12-25T10:00:00.000Z'),
        timezone: 'UTC',
        timerTime: 499,
        elapsedTime: 499,
        distance: 532.72,
        activitySources: [],
      },
    ]);
    const service = new ActivityQueryService(
      { activity: { findMany } } as never,
      {
        bodyMetrics: () => ({ findFirst: jest.fn(async () => null) }),
      } as never,
      { t: (k: string) => k } as never,
      {} as never,
      { batchGetActualLoad: jest.fn(async () => new Map()) } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {
        listVersions: jest.fn(async () => []),
        resolveFromVersionsOrDefault: jest.fn(() => ({
          defaultVdotSource: 'FACTOR',
          vo2maxCorrectionFactor: 1,
        })),
      } as never,
    );

    const searchRows = await service.searchActivitiesForAi({
      userId: 'u-1',
      limit: 10,
      sportType: 'RUN',
    });
    expect(searchRows[0]?.sportType).toBe('WALKING');
    const searchWhere = (findMany.mock.calls[0][0] as { where: unknown }).where;
    expect(JSON.stringify(searchWhere)).toContain(
      '"notIn":["WALKING","INDOOR_WALKING","HIKING"]',
    );

    const recentRows = await service.getRecentActivitiesForAi({
      userId: 'u-1',
      limit: 5,
      sportType: 'WALKING',
    });
    expect(recentRows[0]?.sportType).toBe('WALKING');
    const recentWhere = (findMany.mock.calls[1][0] as { where: unknown }).where;
    expect(JSON.stringify(recentWhere)).toContain(
      '"in":["WALKING","INDOOR_WALKING"]',
    );
  });

  it('excludes WALKING/HIKING from RUN counts in ActivityReadService.countReadyActivitiesBySportSince', async () => {
    const groupBy = jest.fn(async () => [
      {
        sportType: SportType.RUN,
        sportDefinitionCode: 'WALKING',
        _count: { _all: 5 },
      },
      {
        sportType: SportType.RUN,
        sportDefinitionCode: 'HIKING',
        _count: { _all: 2 },
      },
      {
        sportType: SportType.RUN,
        sportDefinitionCode: 'TREADMILL_RUNNING',
        _count: { _all: 1 },
      },
    ]);
    const readService = new ActivityReadService({
      activity: { groupBy },
    } as never);

    const counts = await readService.countReadyActivitiesBySportSince(
      'u-1',
      new Date('2026-12-01T00:00:00.000Z'),
      [SportType.RUN, SportType.CYCLING],
    );
    expect(groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ by: ['sportType', 'sportDefinitionCode'] }),
    );
    expect(counts).toEqual([{ sportType: SportType.RUN, count: 1 }]);
  });

  it('excludes WALKING from RUN in ReviewReport, ReviewDigestService, and CoachReviewContextService', async () => {
    const reportTraining = buildReviewReportTraining({
      type: 'MONTHLY',
      periodStart: new Date('2026-12-01T00:00:00.000Z'),
      periodEnd: new Date('2026-12-31T23:59:59.000Z'),
      timezone: 'UTC',
      activities: [
        {
          id: 1,
          hashId: 'h-run',
          title: 'Run',
          sportType: 'RUN',
          sportDefinitionCode: 'ROAD_RUNNING',
          date: '2026-12-07',
          durationSec: 1800,
          distanceM: 5000,
        },
        {
          id: 2,
          hashId: 'h-walk',
          title: 'Walk',
          sportType: 'RUN',
          sportDefinitionCode: 'WALKING',
          date: '2026-12-25',
          durationSec: 600,
          distanceM: 800,
        },
      ],
    });
    expect(
      reportTraining.bySport.find((s) => s.sportType === 'RUN')?.sessions,
    ).toBe(1);
    expect(
      reportTraining.bySport.find((s) => s.sportType === 'WALKING')?.sessions,
    ).toBe(1);
    const totalRunningDistanceM = reportTraining.byWeek.reduce(
      (sum, w) => sum + (w.runningDistanceM ?? 0),
      0,
    );
    expect(totalRunningDistanceM).toBe(5000);

    const digestService = new ReviewDigestService(
      {} as never,
      { t: (k: string) => k } as never,
      {
        findMany: jest.fn(async () => [
          {
            id: 1,
            hashId: 'h-run',
            sportType: SportType.RUN,
            sportDefinitionCode: 'TREADMILL_RUNNING',
            startTime: new Date('2026-12-07T10:00:00.000Z'),
            timezone: 'UTC',
            timerTime: 1800,
            elapsedTime: 1800,
            distance: 5000,
            activityName: 'Treadmill Run',
            titleSource: null,
            coggan: null,
          },
          {
            id: 2,
            hashId: 'h-walk',
            sportType: SportType.RUN,
            sportDefinitionCode: 'WALKING',
            startTime: new Date('2026-12-25T10:00:00.000Z'),
            timezone: 'UTC',
            timerTime: 600,
            elapsedTime: 600,
            distance: 800,
            activityName: 'Walking',
            titleSource: null,
            coggan: null,
          },
        ]),
      } as never,
      {} as never,
      {} as never,
      { batchGetActualLoad: jest.fn(async () => new Map()) } as never,
    );
    const agg = await digestService.aggregateWindow({
      userId: 'u-1',
      periodStart: new Date('2026-12-01T00:00:00.000Z'),
      periodEnd: new Date('2026-12-31T00:00:00.000Z'),
      lang: 'en',
      timezone: 'UTC',
    });
    expect(agg.totals.bySport.RUN.sessions).toBe(1);
    expect(agg.totals.bySport.RUN.distanceM).toBe(5000);
    expect(agg.totals.bySport.UNKNOWN.sessions).toBe(1);

    const reviewContextService = new CoachReviewContextService(
      { findReviewWindowWorkouts: jest.fn(async () => []) } as never,
      {
        findMany: jest.fn(async () => [
          {
            id: 2,
            hashId: 'h-walk',
            activityName: 'Walking',
            titleSource: null,
            sportType: SportType.RUN,
            sportDefinitionCode: 'WALKING',
            startTime: new Date('2026-12-25T10:00:00.000Z'),
            timezone: 'UTC',
            timerTime: 499,
            elapsedTime: 499,
            distance: 532.72,
            sessionRpe: null,
            avgHeartRate: 98,
            avgPower: null,
            planWorkoutLinks: [],
            activitySources: [],
          },
        ]),
      } as never,
      { batchGetActualLoad: jest.fn(async () => new Map()) } as never,
      { getStoredSliceAsOf: jest.fn(async () => ({ daily: [] })) } as never,
      { getComposedUserProfile: jest.fn(async () => null) } as never,
      { get: jest.fn() } as never,
    );
    const reviewCtx = await reviewContextService.build({
      userId: 'u-1',
      lang: 'en',
      scale: 'WEEKLY',
      periodStart: new Date('2026-12-21T00:00:00.000Z'),
      periodEnd: new Date('2026-12-28T00:00:00.000Z'),
      context: {
        anchor: { timezone: 'UTC', anchorDate: '2026-12-28' },
        plan: {
          id: 'p-1',
          currentWeekIndex: 1,
          startDate: '2026-12-01',
          endDate: '2026-12-31',
        },
        tomorrow: { plannedWorkouts: [] },
        nextWorkouts: [],
        recentLoad: {},
        competitionContext: {},
        recentEvents: [],
      } as never,
    });
    expect(
      reviewCtx.reviewWindowSummary.sportBreakdown.WALKING?.activities,
    ).toBe(1);
    expect(reviewCtx.reviewWindowSummary.sportBreakdown.RUN).toBeUndefined();
  });

  it('uses semantic RUN filter and exposes effective longestSession.sportType in CoachToolsService.trainingBaseline and trainingAggregate', async () => {
    const findMany = jest.fn(async () => [
      {
        hashId: 'h-walk',
        sportType: SportType.RUN,
        sportDefinitionCode: 'WALKING',
        activityName: 'Walking',
        titleSource: null,
        startTime: new Date('2026-12-25T10:00:00.000Z'),
        timezone: 'UTC',
        timerTime: 600,
        elapsedTime: 600,
        distance: 800,
        avgHeartRate: 98,
        avgPower: null,
        activitySources: [],
      },
    ]);
    const coachTools = Object.assign(
      Object.create(CoachToolsService.prototype),
      {
        activityQuery: {} as never,
        activityService: {} as never,
      },
    ) as CoachToolsService;
    const ctx = {
      lang: 'en',
      calendarWeekStart: 'monday',
      currentTurnCalendar: { date: '2026-12-28', timezone: 'UTC' },
      session: { user: { id: 'u-1' } },
      activities: { findMany },
      pmc: { listRange: jest.fn(async () => []) },
      userService: { getPreferredTimezone: jest.fn(async () => 'UTC') },
      i18n: { t: (k: string) => k },
    } as never;

    const baseline = await coachTools.trainingBaseline(ctx, {
      sportType: 'RUN',
      weeks: 2,
      excludeCurrentWeek: false,
    });
    expect(baseline.longestSession?.sportType).toBe('WALKING');
    expect(
      JSON.stringify((findMany.mock.calls[0][0] as { where: unknown }).where),
    ).toContain('"notIn":["WALKING","INDOOR_WALKING","HIKING"]');

    await coachTools.trainingAggregate(ctx, {
      source: 'ACTIVITIES',
      from: '2026-12-01',
      to: '2026-12-28',
      groupBy: 'SPORT',
      measures: ['ACTIVITY_COUNT'],
      sportTypes: ['RUN'],
    });
    expect(
      JSON.stringify((findMany.mock.calls[1][0] as { where: unknown }).where),
    ).toContain('"notIn":["WALKING","INDOOR_WALKING","HIKING"]');
  });
});
