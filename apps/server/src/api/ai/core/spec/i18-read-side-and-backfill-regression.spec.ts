import { describe, expect, it, jest } from '@jest/globals';
import { SportType } from '@prisma/client';
import {
  classifyActivityEnvironmentFromRow,
  formatActivityTemporalFactsFromRow,
  hasStaleVirtualActivityTimezone,
  resolveActivityEffectiveTimezoneFromRow,
  resolveActivityLocalDateFromRow,
} from '@/timezone/activity-temporal.util';
import { resolveActivityAnalysisTimezone } from '@/training-load/activity-local-date';
import { PlanExecutionContextService } from '@/api/plan/application/plan-execution-context.service';
import { TrainingDataCoverageQueryService } from '@/api/ai/core/training-data-coverage-query.service';
import { buildTodaySuggestionSeedContext } from '@/api/ai/today-suggestion/today-suggestion-agent.service';
import type { TodaySuggestionConstraintProjection } from '@/api/ai/today-suggestion/today-suggestion.types';
import { ActivityQueryService } from '@/api/activity/activity-query.service';
import { TrainingInsightQueryService } from '@/training-insights/training-insight-query.service';
import { CoachToolsService } from '@/api/ai/core/coach-tools.service';
import {
  planVirtualActivityTimezoneBackfill,
  runVirtualActivityTimezoneBackfill,
  type VirtualTimezoneBackfillCandidate,
} from '@/importing/backfill-virtual-activity-timezones';

/**
 * Modeled 1:1 on production user u_1d144fba8ff9 (Europe/Berlin, UTC+1):
 * - Historical pre-v1.4.13 Zwift Watopia ride ("Wout 💪") started 2026-12-27T14:03:20Z
 *   (Sunday 15:03 CET in Berlin, Monday 01:03 in Pacific/Guadalcanal UTC+11).
 * - t_activity has sport_definition_code='ROAD_CYCLING', sub_sport=null,
 *   timezone='Pacific/Guadalcanal', Watopia GPS coords.
 * - t_activity_source has source_kind='STRAVA', metadata={deviceName:'Zwift',
 *   providerSportType:'VirtualRide', trainer:false} WITHOUT metadata.environment.
 */
function buildLegacyWatopiaRow(overrides?: Record<string, unknown>) {
  return {
    id: 901,
    userId: 'u-berlin',
    hashId: '17983874290111877496',
    activityName: 'Wout 💪',
    titleSource: 'PROVIDER_CUSTOM',
    originalTitle: 'Wout 💪',
    sportType: SportType.CYCLING,
    sportDefinitionCode: 'ROAD_CYCLING',
    subSport: null,
    startTime: new Date('2026-12-27T14:03:20.000Z'),
    endTime: new Date('2026-12-27T16:03:20.000Z'),
    timezone: 'Pacific/Guadalcanal',
    startLat: -11.635,
    startLng: 166.948,
    timerTime: 7200,
    elapsedTime: 7200,
    distance: 65900,
    avgHeartRate: 138,
    avgPower: 195,
    sessionRpe: null,
    calories: 1450,
    updatedAt: new Date('2026-12-27T16:03:49.000Z'),
    readyAt: new Date('2026-12-27T16:04:00.000Z'),
    createdAt: new Date('2026-12-27T16:03:49.000Z'),
    status: 'FINISHED',
    processingStatus: 'READY',
    processingUpdatedAt: new Date('2026-12-27T16:04:00.000Z'),
    thirdPartyProvider: 'strava',
    description: null,
    activitySources: [
      {
        id: 'src-watopia-1',
        sourceKind: 'STRAVA',
        provider: 'strava',
        externalId: 'ext-watopia-1',
        isPrimary: true,
        isActive: true,
        metadata: {
          trainer: false,
          deviceName: 'Zwift',
          providerSportType: 'VirtualRide',
          provider: 'strava',
        },
      },
    ],
    planWorkoutLinks: [],
    thirdPartyMappings: [],
    coggan: { bikeStress: 112 },
    bikeScore: null,
    govss: null,
    swimScore: null,
    trimp: { trimp100: 118 },
    vo2max: null,
    fitnessMetricsSnapshot: {
      activityId: 901,
      actualLoad: 112,
      actualLoadSource: 'COGGAN_TSS',
      pmcLocalDate: '2026-12-28',
    },
    ...overrides,
  };
}

/**
 * Non-Watopia virtual world (Zwift London -> fake Europe/London timezone,
 * outside WATOPIA_GEOFENCE, so ONLY ActivitySource.metadata detects VIRTUAL!).
 */
function buildLegacyZwiftLondonRow() {
  return buildLegacyWatopiaRow({
    id: 902,
    hashId: 'zwift-london-legacy-902',
    activityName: 'Evening spin',
    startTime: new Date('2026-12-27T23:30:00.000Z'), // 00:30 CET (Dec 28) in Berlin, 23:30 GMT (Dec 27) in London
    timezone: 'Europe/London',
    startLat: 51.5074,
    startLng: -0.1278,
    fitnessMetricsSnapshot: {
      activityId: 902,
      actualLoad: 68,
      actualLoadSource: 'COGGAN_TSS',
      pmcLocalDate: '2026-12-27',
    },
  });
}

describe('I-18 read-side unification & historical virtual timezone backfill (T-18-1, T-18-2)', () => {
  it('T-18-1a: resolves legacy Watopia and non-Watopia Zwift London rows to Europe/Berlin via row helper', () => {
    const watopia = buildLegacyWatopiaRow();
    const london = buildLegacyZwiftLondonRow();

    expect(classifyActivityEnvironmentFromRow(watopia).environment).toBe(
      'VIRTUAL',
    );
    expect(
      resolveActivityEffectiveTimezoneFromRow(watopia, 'Europe/Berlin'),
    ).toBe('Europe/Berlin');
    expect(resolveActivityLocalDateFromRow(watopia, 'Europe/Berlin')).toBe(
      '2026-12-27',
    );
    expect(
      formatActivityTemporalFactsFromRow(watopia, {
        athleteTimezone: 'Europe/Berlin',
        anchorLocalDate: '2026-12-28',
      }),
    ).toMatchObject({
      localDate: '2026-12-27',
      dayOfWeek: 'Sunday',
      localTime: '15:03',
      timezone: 'Europe/Berlin',
      relativeDay: 'yesterday',
    });

    // Non-Watopia Zwift London relies on ActivitySource.metadata (deviceName='Zwift')
    expect(classifyActivityEnvironmentFromRow(london).environment).toBe(
      'VIRTUAL',
    );
    expect(
      resolveActivityEffectiveTimezoneFromRow(london, 'Europe/Berlin'),
    ).toBe('Europe/Berlin');
    expect(resolveActivityLocalDateFromRow(london, 'Europe/Berlin')).toBe(
      '2026-12-28',
    );
  });

  it('T-18-2: preserves real outdoor travel timezone (Asia/Tokyo) for Europe/Berlin athlete', () => {
    const tokyoRun = buildLegacyWatopiaRow({
      id: 903,
      hashId: 'tokyo-outdoor-903',
      activityName: 'Imperial Palace Run',
      sportType: SportType.RUN,
      sportDefinitionCode: 'ROAD_RUNNING',
      startTime: new Date('2026-12-27T21:30:00.000Z'), // 06:30 JST (Dec 28) vs 22:30 CET (Dec 27)
      timezone: 'Asia/Tokyo',
      startLat: 35.6852,
      startLng: 139.7528,
      activitySources: [
        {
          id: 'src-tokyo-1',
          sourceKind: 'STRAVA',
          provider: 'strava',
          externalId: 'ext-tokyo-1',
          isPrimary: true,
          isActive: true,
          metadata: {
            trainer: false,
            deviceName: 'Garmin Forerunner 965',
            providerSportType: 'Run',
            provider: 'strava',
          },
        },
      ],
    });

    expect(classifyActivityEnvironmentFromRow(tokyoRun).environment).toBe(
      'OUTDOOR',
    );
    expect(
      resolveActivityEffectiveTimezoneFromRow(tokyoRun, 'Europe/Berlin'),
    ).toBe('Asia/Tokyo');
    expect(resolveActivityLocalDateFromRow(tokyoRun, 'Europe/Berlin')).toBe(
      '2026-12-28',
    );
    expect(hasStaleVirtualActivityTimezone(tokyoRun, 'Europe/Berlin')).toBe(
      false,
    );
  });

  it('T-18-1b: PlanExecutionContextService never buckets legacy Watopia ride into 2026-12-28 and DOES include it on 2026-12-27', async () => {
    const watopia = buildLegacyWatopiaRow();
    const activityRead = {
      findMany: jest.fn(async () => [watopia]),
      findFirst: jest.fn(async () => null),
    };
    const service = new PlanExecutionContextService(
      {
        calendarDayMarker: { findMany: jest.fn(async () => []) },
      } as never,
      {
        getStoredSliceAsOf: jest.fn(async () => ({ latest: null, daily: [] })),
      } as never,
      {
        buildContextForAnchor: jest.fn(async () => ({
          status: 'UNAVAILABLE',
          assessmentId: null,
          inputHash: null,
          assessedAt: null,
          upcomingEvents: [],
          recentEvents: [],
          activeInfluences: [],
          combinedConflicts: [],
        })),
      } as never,
      {
        getPreferredTimezone: jest.fn(async () => 'Europe/Berlin'),
        getPreferredCalendarWeekStart: jest.fn(async () => 'monday'),
      } as never,
      {
        findFirst: jest.fn(async () => null),
      } as never,
      {
        findMany: jest.fn(async () => []),
        findFirst: jest.fn(async () => null),
      } as never,
      {
        findFirst: jest.fn(async () => null),
      } as never,
      activityRead as never,
      {
        bodyMetrics: jest.fn(() => ({
          findFirst: jest.fn(async () => ({ value: 'Europe/Berlin' })),
        })),
        getPreferredCalendarWeekStart: jest.fn(async () => 'monday'),
      } as never,
      undefined,
      {
        batchGetActualLoad: jest.fn(
          async () =>
            new Map([[watopia.id, { actualLoad: 112, source: 'COGGAN_TSS' }]]),
        ),
      } as never,
    );

    // 1. On Monday 2026-12-28, the Sunday ride must NOT appear in dayActivities!
    const mondayCtx = await service.buildContext({
      userId: 'u-berlin',
      surface: 'HOME_TODAY',
      anchorDate: '2026-12-28',
      timezone: 'Europe/Berlin',
    });
    expect(mondayCtx.day.linkedActivities).toHaveLength(0);
    expect(mondayCtx.day.unlinkedActivities).toHaveLength(0);

    // 2. On Sunday 2026-12-27, the ride MUST appear in dayActivities with Berlin time 15:03!
    const sundayCtx = await service.buildContext({
      userId: 'u-berlin',
      surface: 'HOME_TODAY',
      anchorDate: '2026-12-27',
      timezone: 'Europe/Berlin',
    });
    expect(sundayCtx.day.unlinkedActivities).toHaveLength(1);
    expect(sundayCtx.day.unlinkedActivities[0]).toMatchObject({
      hashId: '17983874290111877496',
      localDate: '2026-12-27',
      localStartTime: '15:03',
      timezone: 'Europe/Berlin',
      environment: 'VIRTUAL',
    });
  });

  it('T-18-1c: TrainingDataCoverageQueryService.recentActivityFacts + buildTodaySuggestionSeedContext mark legacy Watopia as yesterday (not today)', async () => {
    const watopia = buildLegacyWatopiaRow();
    const coverage = new TrainingDataCoverageQueryService(
      { findMany: jest.fn(async () => [watopia]) } as never,
      {} as never,
      {} as never,
    );
    const recentFacts = await coverage.recentActivityFacts(
      'u-berlin',
      new Date('2026-11-23T00:00:00.000Z'),
      12,
      'Europe/Berlin',
    );
    expect(recentFacts[0]).toMatchObject({
      hashId: '17983874290111877496',
      environment: 'VIRTUAL',
      timezone: 'Europe/Berlin',
    });

    const projection = {
      userId: 'u-berlin',
      locale: 'en',
      date: '2026-12-28',
      timezone: 'Europe/Berlin',
      edition: 'cloud',
      allowAi: true,
      featureAllowed: true,
      accessState: 'ENABLED',
      factHash: 'h',
      whitelistTriggerHash: 'w',
      activityTriggerHash: 'a',
      planTriggerHash: 'p',
      isSyncing: false,
      constraintHash: 'c',
      continuityHash: 'ct',
      validUntil: new Date('2026-12-28T23:00:00.000Z'),
      localTime: '07:41',
      minutesUntilDayEnd: 979,
      constraints: [],
      requiredToolNames: [],
      activePlan: null,
      todayWorkouts: [],
      tomorrowWorkouts: [],
      dayMarkers: [],
      pendingCalendarDraft: null,
      pendingCalendarDraftReadStatus: 'AVAILABLE',
      matchingActivityId: null,
      latestActivityId: watopia.hashId,
      latestActivityAt: watopia.startTime.toISOString(),
      todayActivityCount: 0,
      coverageDiagnosis: null,
      activityEvidence: {
        kind: 'activity_evidence',
        asOf: '2026-12-28T06:41:59.000Z',
        window: { days: 35, since: '2026-11-23T00:00:00.000Z' },
        activities: {
          readyCount: 1,
          latestReadyAt: watopia.startTime.toISOString(),
          processing: [],
        },
      },
      coachState: {
        athleteState: null,
        decisions: [],
        recentReviews: [],
        assessmentCoverage: 'UNVERIFIED',
        assessmentReadStatus: 'AVAILABLE',
        decisionReadStatus: 'AVAILABLE',
      },
      latestAthleteState: null,
      pendingInquiry: null,
      activeDecisionId: null,
      highConcern: false,
      userFeedback: null,
      weatherImpact: { status: 'unavailable' },
      weatherAttribution: null,
      lightContext: {
        todayActivities: [],
        recentActivities: recentFacts,
      },
    } as unknown as TodaySuggestionConstraintProjection;

    const seed = buildTodaySuggestionSeedContext(projection, 'ACTIVITY_SYNCED');
    const latestActivities =
      (seed.triggerEvent as { latestActivities?: unknown[] })
        .latestActivities ?? [];
    expect(latestActivities).toHaveLength(1);
    expect(latestActivities[0]).toMatchObject({
      hashId: '17983874290111877496',
      localDate: '2026-12-27',
      dayOfWeek: 'Sunday',
      localTime: '15:03',
      timezone: 'Europe/Berlin',
      relativeDay: 'yesterday',
      environment: 'VIRTUAL',
    });
    expect(
      seed.baseContext.recentTrainingStreak?.consecutiveActiveDays
        .includesToday,
    ).toBe(false);
  });

  it('T-18-1d: ActivityQueryService.searchActivitiesForAi & TrainingInsightQueryService resolve legacy Watopia to 2026-12-27', async () => {
    const watopia = buildLegacyWatopiaRow();
    const prisma = {
      activity: {
        findMany: jest.fn(async () => [watopia]),
      },
    };
    const loadReadout = {
      batchGetActualLoad: jest.fn(
        async () =>
          new Map([[watopia.id, { actualLoad: 112, source: 'COGGAN_TSS' }]]),
      ),
    };
    const activityQuery = new ActivityQueryService(
      prisma as never,
      {} as never,
      { t: (k: string) => k } as never,
      {} as never,
      loadReadout as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {
        getAnalysisConfig: jest.fn(async () => ({
          defaultVdotSource: null,
          vo2maxCorrectionFactor: null,
        })),
      } as never,
    );

    const onMonday = await activityQuery.searchActivitiesForAi({
      userId: 'u-berlin',
      limit: 20,
      calendar: {
        from: '2026-12-28',
        to: '2026-12-28',
        timezone: 'Europe/Berlin',
      },
    });
    expect(onMonday).toHaveLength(0);

    const onSunday = await activityQuery.searchActivitiesForAi({
      userId: 'u-berlin',
      limit: 20,
      calendar: {
        from: '2026-12-27',
        to: '2026-12-27',
        timezone: 'Europe/Berlin',
      },
    });
    expect(onSunday).toHaveLength(1);
    expect(onSunday[0]?.hashId).toBe('17983874290111877496');

    const insights = new TrainingInsightQueryService(
      { listRange: jest.fn(async () => []) } as never,
      { getRecentActivitiesForAi: jest.fn(async () => [watopia]) } as never,
      { listWorkoutsForMcp: jest.fn(async () => []) } as never,
      {
        bodyMetrics: jest.fn(() => ({
          findFirst: jest.fn(async () => ({ value: 'Europe/Berlin' })),
        })),
        getPreferredTimezone: jest.fn(async () => 'Europe/Berlin'),
        getPreferredCalendarWeekStart: jest.fn(async () => 'monday'),
      } as never,
    );
    const snapshot = await insights.getSnapshot({
      userId: 'u-berlin',
      asOf: '2026-12-28',
      calendarWeekStart: 'monday',
    });
    expect(snapshot.recentActivities[0]).toMatchObject({
      hashId: '17983874290111877496',
      localDate: '2026-12-27',
      dayOfWeek: 'Sunday',
      localTime: '15:03',
      timezone: 'Europe/Berlin',
      relativeDay: 'yesterday',
    });
    expect(snapshot.activityStreak?.consecutiveActiveDays.includesToday).toBe(
      false,
    );
  });

  it('T-18-1e: CoachToolsService.trainingWeekSummary & trainingAggregate keep Sunday Watopia ride in Dec 21–27 week', async () => {
    const watopia = buildLegacyWatopiaRow();
    const coachTools = new CoachToolsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const ctx = {
      session: { user: { id: 'u-berlin' } },
      lang: 'en',
      i18n: { t: (k: string) => k },
      calendarWeekStart: 'monday' as const,
      currentTurnCalendar: { date: '2026-12-28', timezone: 'Europe/Berlin' },
      currentTurnStartedAt: new Date('2026-12-28T06:41:59.000Z'),
      userService: {
        getPreferredTimezone: jest.fn(async () => 'Europe/Berlin'),
      },
      pmc: { listRange: jest.fn(async () => []) },
      planQuery: { reviewPlan: jest.fn(async () => null) },
      activities: { findMany: jest.fn(async () => [watopia]) },
    } as never;

    const weekSummary = await coachTools.trainingWeekSummary(ctx, {
      asOf: '2026-12-28',
    });
    // Week of Mon 2026-12-28..Sun 2027-01-03 has 0 activities; Sunday ride belongs to previous week.
    expect(weekSummary.week.from).toBe('2026-12-28');
    expect(weekSummary.activities).toHaveLength(0);
    expect(weekSummary.summary.activityCount).toBe(0);

    const aggDec28 = await coachTools.trainingAggregate(ctx, {
      source: 'ACTIVITIES',
      from: '2026-12-28',
      to: '2026-12-28',
      groupBy: 'DAY',
      measures: ['ACTIVITY_COUNT', 'DURATION_MIN'],
    });
    expect(aggDec28.rows).toHaveLength(0);

    const aggDec27 = await coachTools.trainingAggregate(ctx, {
      source: 'ACTIVITIES',
      from: '2026-12-27',
      to: '2026-12-27',
      groupBy: 'DAY',
      measures: ['ACTIVITY_COUNT', 'DURATION_MIN'],
    });
    expect(aggDec27.rows).toHaveLength(1);
    expect(aggDec27.rows[0]?.key).toBe('2026-12-27');
  });

  it('T-18-1f: PMC analysis timezone & stale virtual detection ignore pre-v1.4.13 pmcLocalDate=2026-12-28', () => {
    const watopia = buildLegacyWatopiaRow();
    expect(hasStaleVirtualActivityTimezone(watopia, 'Europe/Berlin')).toBe(
      true,
    );
    expect(
      resolveActivityAnalysisTimezone({
        activityTimezone: watopia.timezone,
        bodyMetrics: [{ type: 'TIMEZONE', value: 'Europe/Berlin' }],
        activity: watopia,
      }),
    ).toBe('Europe/Berlin');
  });

  it('T-18-1g: Virtual timezone backfill CLI plans, applies, and stays 100% idempotent', async () => {
    const watopia =
      buildLegacyWatopiaRow() as unknown as VirtualTimezoneBackfillCandidate;
    const plan = planVirtualActivityTimezoneBackfill(watopia, 'Europe/Berlin');
    expect(plan).toMatchObject({
      isVirtual: true,
      shouldClearTimezone: true,
      nextPmcLocalDate: '2026-12-27',
      shouldUpdatePmcLocalDate: true,
      shouldApply: true,
    });
    expect(plan.sourcePatches).toHaveLength(1);
    expect(plan.sourcePatches[0]?.nextMetadata).toMatchObject({
      deviceName: 'Zwift',
      environment: 'VIRTUAL',
    });

    // Stateful in-memory DB verifying dry-run, apply, and idempotent re-run
    const state = {
      row: {
        ...watopia,
        activitySources: watopia.activitySources.map((s) => ({
          ...s,
          metadata: { ...(s.metadata as Record<string, unknown>) },
        })),
        fitnessMetricsSnapshot: watopia.fitnessMetricsSnapshot
          ? { ...watopia.fitnessMetricsSnapshot }
          : null,
      },
    };
    const db = {
      activity: {
        findMany: jest.fn(async (args: { where: { id?: { gt: number } } }) =>
          args.where.id && args.where.id.gt >= state.row.id ? [] : [state.row],
        ),
        updateMany: jest.fn(async () => {
          if (state.row.timezone === null) return { count: 0 };
          state.row.timezone = null;
          return { count: 1 };
        }),
      },
      activitySource: {
        update: jest.fn(
          async (args: {
            where: { id: string };
            data: { metadata: Record<string, unknown> };
          }) => {
            const target = state.row.activitySources.find(
              (s) => s.id === args.where.id,
            );
            if (target) target.metadata = args.data.metadata;
          },
        ),
      },
      activityFitnessMetricsSnapshot: {
        updateMany: jest.fn(
          async (args: { data: { pmcLocalDate: string } }) => {
            if (!state.row.fitnessMetricsSnapshot) return { count: 0 };
            state.row.fitnessMetricsSnapshot.pmcLocalDate =
              args.data.pmcLocalDate;
            return { count: 1 };
          },
        ),
      },
    };

    const dryRun = await runVirtualActivityTimezoneBackfill({
      db: db as never,
      resolveAthleteTimezone: async () => 'Europe/Berlin',
      apply: false,
    });
    expect(dryRun).toMatchObject({
      mode: 'dry-run',
      matchedVirtual: 1,
      plannedTimezoneClears: 1,
      appliedTimezoneClears: 0,
      plannedSourceMetadataPatches: 1,
      appliedSourceMetadataPatches: 0,
      plannedPmcDateUpdates: 1,
      appliedPmcDateUpdates: 0,
    });
    expect(state.row.timezone).toBe('Pacific/Guadalcanal');

    const firstApply = await runVirtualActivityTimezoneBackfill({
      db: db as never,
      resolveAthleteTimezone: async () => 'Europe/Berlin',
      apply: true,
    });
    expect(firstApply).toMatchObject({
      mode: 'apply',
      appliedTimezoneClears: 1,
      appliedSourceMetadataPatches: 1,
      appliedPmcDateUpdates: 1,
    });
    expect(state.row.timezone).toBeNull();
    expect(state.row.fitnessMetricsSnapshot?.pmcLocalDate).toBe('2026-12-27');

    // Second apply must be a complete no-op
    const secondApply = await runVirtualActivityTimezoneBackfill({
      db: db as never,
      resolveAthleteTimezone: async () => 'Europe/Berlin',
      apply: true,
    });
    expect(secondApply).toMatchObject({
      mode: 'apply',
      matchedVirtual: 1,
      plannedTimezoneClears: 0,
      appliedTimezoneClears: 0,
      plannedSourceMetadataPatches: 0,
      appliedSourceMetadataPatches: 0,
      plannedPmcDateUpdates: 0,
      appliedPmcDateUpdates: 0,
    });
  });
});
