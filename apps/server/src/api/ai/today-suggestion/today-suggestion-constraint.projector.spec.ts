import {
  TodaySuggestionConstraintProjector,
  todaySuggestionTimeContext,
  todaySuggestionValidUntil,
} from './today-suggestion-constraint.projector';
import { readyActivityWhere } from '@/utils/activity-ready-where';
import { buildTodaySuggestionSeedContext } from './today-suggestion-agent.service';
import { makeBaseProjection } from './today-suggestion-projection.test-util';

describe('today suggestion local time context', () => {
  it('keeps evening training available at 20:00 local time', () => {
    const context = todaySuggestionTimeContext(
      '2026-10-28',
      'Asia/Shanghai',
      new Date('2026-10-28T12:00:00.000Z'),
    );

    expect(context.localTime).toBe('20:00');
    expect(context.minutesUntilDayEnd).toBe(240);
  });

  it('keeps the window open before 20:00 and resolves local midnight correctly', () => {
    const context = todaySuggestionTimeContext(
      '2026-10-28',
      'Asia/Shanghai',
      new Date('2026-10-28T11:59:00.000Z'),
    );

    expect(context.localTime).toBe('19:59');
    expect(context.minutesUntilDayEnd).toBe(241);
    expect(todaySuggestionValidUntil('2026-10-28', 'Asia/Shanghai')).toEqual(
      new Date('2026-10-28T16:00:00.000Z'),
    );
  });
});

describe('TodaySuggestionConstraintProjector day markers and pending calendar draft', () => {
  function buildProjector(options: {
    allowed?: boolean;
    aiState?: string;
    markers?: Array<{
      date: Date;
      type: string;
      note: string | null;
      updatedAt: Date;
    }>;
    draft?: {
      id: string;
      planId: string;
      title: string;
      revision: number;
      stage: string;
      edits: Array<Record<string, unknown>>;
      workouts: Record<string, unknown>;
      afterWorkouts?: Record<string, unknown>;
      progress: { completed: number; total: number };
    } | null;
  }) {
    const markers = options.markers ?? [];
    const draft = options.draft ?? null;
    const execution = {
      factHash: 'exec-hash',
      contextId: null,
      recentEvents: [],
      plan: {
        id: 'primary-plan-1',
        status: 'ACTIVE',
        title: 'Primary Plan',
        goal: 'Half Marathon',
        currentWeekIndex: 2,
        updatedAt: '2026-12-09T00:00:00.000Z',
      },
      anchor: { anchorDate: '2026-12-09', timezone: 'Asia/Shanghai' },
      day: {
        plannedWorkouts: [],
        linkedActivities: [],
        unlinkedActivities: [],
        completionState: 'NO_WORKOUT',
      },
      tomorrow: { plannedWorkouts: [] },
      recentLoad: {},
      competitionContext: {},
    };
    return new TodaySuggestionConstraintProjector(
      {
        buildContext: jest.fn(async () => execution),
        preferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
      } as never,
      {
        build: jest.fn(async () => ({
          decisions: [],
          athleteState: null,
          decisionReadStatus: 'AVAILABLE',
          recentReviews: [],
        })),
      } as never,
      { pendingInquiry: jest.fn(async () => null) } as never,
      {
        activityEvidence: jest.fn(async () => ({
          activities: {
            latestReadyAt: '2026-12-08T10:00:00.000Z',
            readyCount: 12,
            processing: [],
          },
        })),
        recentActivityFacts: jest.fn(async () => [
          { hashId: 'act-1', startTime: '2026-12-08T10:00:00.000Z' },
        ]),
      } as never,
      {} as never,
      {
        snapshot: () => ({
          capabilities: {
            ai: { state: options.aiState ?? 'enabled', provider: 'test' },
          },
        }),
      } as never,
      {
        evaluate: async () => ({
          features: {
            'ai.todaySuggestion': { allowed: options.allowed ?? true },
          },
        }),
      } as never,
      { feedbackForDate: jest.fn(async () => null) } as never,
      { findMany: jest.fn(async () => []) } as never,
      undefined,
      {
        calendarDayMarker: {
          findMany: jest.fn(async () => markers),
        },
      } as never,
      {
        current: jest.fn(async () => draft),
      } as never,
    );
  }

  it('checks current access and runtime availability for previously generated advice', async () => {
    expect(await buildProjector({}).readCacheContext('u1')).toEqual({
      allowed: true,
      featureAllowed: true,
      timezone: 'Asia/Shanghai',
    });
    expect(
      await buildProjector({ allowed: false }).readCacheContext('u1'),
    ).toMatchObject({ allowed: false, featureAllowed: false });
    expect(
      await buildProjector({ aiState: 'disabled' }).readCacheContext('u1'),
    ).toMatchObject({ allowed: false, featureAllowed: true });
  });

  it('separates allowAi from featureAllowed so consented free users get ACCESS_DENIED without calling facts.build or touching athlete.md', async () => {
    const factsBuild = jest.fn(async () => ({
      revision: 'disabled',
      status: 'DISABLED',
      health: null,
      memory: null,
    }));
    const projector = new TodaySuggestionConstraintProjector(
      {
        buildContext: jest.fn(async () => ({
          factHash: 'exec-hash',
          contextId: null,
          recentEvents: [],
          plan: null,
          anchor: { anchorDate: '2026-12-24', timezone: 'Asia/Shanghai' },
          day: {
            plannedWorkouts: [],
            linkedActivities: [],
            unlinkedActivities: [],
            completionState: 'NO_WORKOUT',
          },
          tomorrow: { plannedWorkouts: [] },
          recentLoad: {},
          competitionContext: {},
        })),
        preferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
      } as never,
      {
        build: jest.fn(async () => ({
          decisions: [],
          athleteState: {
            caseId: null,
            caseStatus: null,
            assessmentId: 'asmt-1',
            state: 'STRAINED',
            decisionReadiness: 'READY',
            evidenceHash: 'ev-1',
            safetyFlags: ['OVERLOAD'],
            decisionId: null,
            expiresAt: '2026-12-25T00:00:00.000Z',
          },
          decisionReadStatus: 'AVAILABLE',
          recentReviews: [],
        })),
        forFactRevision: jest.fn((state) => state),
      } as never,
      { pendingInquiry: jest.fn(async () => null) } as never,
      {
        activityEvidence: jest.fn(async () => ({
          activities: {
            latestReadyAt: '2026-12-23T10:00:00.000Z',
            readyCount: 10,
            processing: [],
          },
        })),
        recentActivityFacts: jest.fn(async () => [
          { hashId: 'act-1', startTime: '2026-12-23T10:00:00.000Z' },
        ]),
      } as never,
      {} as never,
      {
        snapshot: () => ({
          capabilities: { ai: { state: 'enabled', provider: 'test' } },
        }),
      } as never,
      {
        evaluate: async () => ({
          features: { 'ai.todaySuggestion': { allowed: false } },
        }),
      } as never,
      { feedbackForDate: jest.fn(async () => null) } as never,
      { findMany: jest.fn(async () => []) } as never,
      { build: factsBuild, memoryRevision: jest.fn() } as never,
      { calendarDayMarker: { findMany: jest.fn(async () => []) } } as never,
      { current: jest.fn(async () => null) } as never,
    );

    const freeConsented = await projector.project({
      userId: 'free-user',
      locale: 'zh',
      allowAi: true,
    });
    expect(freeConsented.allowAi).toBe(true);
    expect(freeConsented.featureAllowed).toBe(false);
    expect(freeConsented.accessState).toBe('ACCESS_DENIED');
    expect(factsBuild).not.toHaveBeenCalled();

    const unconsented = await projector.project({
      userId: 'free-user',
      locale: 'zh',
      allowAi: false,
    });
    expect(unconsented.allowAi).toBe(false);
    expect(unconsented.accessState).toBe('AI_DISABLED');
    expect(factsBuild).not.toHaveBeenCalled();
  });

  it('keeps whitelistTriggerHash stable across health pushes, weather changes, and processing counts, while invalidating on READY activity or plan changes', async () => {
    let sharedFactRevision = 'health-rev-1';
    let processing = [{ status: 'ANALYZING', count: 0 }];
    let weatherTemp = 15;
    let readyCount = 10;

    const weatherContext = {
      getTodayWeatherContext: jest.fn(async () => ({
        impact: { status: 'available', temperatureC: weatherTemp },
        attribution: null,
      })),
    };

    const projector = new TodaySuggestionConstraintProjector(
      {
        buildContext: jest.fn(async () => ({
          factHash: 'exec-hash',
          contextId: null,
          recentEvents: [],
          plan: {
            id: 'plan-1',
            status: 'ACTIVE',
            title: 'Plan',
            goal: '10K',
            currentWeekIndex: 1,
            updatedAt: '2026-12-24T00:00:00.000Z',
          },
          anchor: { anchorDate: '2026-12-24', timezone: 'Asia/Shanghai' },
          day: {
            plannedWorkouts: [],
            linkedActivities: [],
            unlinkedActivities: [],
            completionState: 'NO_WORKOUT',
          },
          tomorrow: { plannedWorkouts: [] },
          recentLoad: {
            previousWeekLoad: 20,
            currentWeekLoad: 140,
            weekToDateLoadChangePercent: 600,
          },
          competitionContext: {},
        })),
        preferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
      } as never,
      {
        build: jest.fn(async () => ({
          decisions: [],
          athleteState: {
            caseId: null,
            caseStatus: null,
            assessmentId: 'asmt-strained',
            state: 'STRAINED',
            decisionReadiness: 'READY',
            evidenceHash: 'ev-1',
            safetyFlags: ['HIGH_ACUTE_LOAD'],
            factRevision: 'older-health-rev',
            decisionId: null,
            expiresAt: '2026-12-25T00:00:00.000Z',
          },
          decisionReadStatus: 'AVAILABLE',
          recentReviews: [],
        })),
        forFactRevision: jest.fn((state) => ({
          ...state,
          assessmentCoverage: 'UNVERIFIED',
          athleteState: null,
        })),
      } as never,
      { pendingInquiry: jest.fn(async () => null) } as never,
      {
        activityEvidence: jest.fn(async () => ({
          activities: {
            latestReadyAt: '2026-12-23T10:00:00.000Z',
            readyCount,
            processing,
          },
        })),
        recentActivityFacts: jest.fn(async () => [
          { hashId: 'act-1', startTime: '2026-12-23T10:00:00.000Z' },
        ]),
        snapshot: jest.fn(async () => ({
          kind: 'training_data_coverage',
          asOf: '2026-12-24T08:00:00.000Z',
          window: { days: 35, since: '2026-11-19T08:00:00.000Z' },
          availableActivityImportMethods: {
            fileUpload: { enabled: true, formats: ['FIT', 'TCX', 'GPX'] },
            providers: [],
          },
          activities: {
            latestReadyAt: '2026-12-23T10:00:00.000Z',
            readyCount,
            bySource: [],
            processing,
          },
          imports: { activeBatchCount: 0, recentBatches: [] },
          signals: {
            hasConnectedActivityImport: false,
            hasAutomaticActivityImport: false,
            hasRecentFileImport: false,
            syncInProgress: false,
            syncError: false,
            activityProcessingPending: processing.some((p) => p.count > 0),
          },
          integrations: [],
        })),
      } as never,
      weatherContext as never,
      {
        snapshot: () => ({
          capabilities: { ai: { state: 'enabled', provider: 'test' } },
        }),
      } as never,
      {
        evaluate: async () => ({
          features: { 'ai.todaySuggestion': { allowed: true } },
        }),
      } as never,
      { feedbackForDate: jest.fn(async () => null) } as never,
      { findMany: jest.fn(async () => []) } as never,
      {
        build: jest.fn(async () => ({
          revision: sharedFactRevision,
          status: 'AVAILABLE',
          health: { sleepScore: 62, hrv: 41 },
          memory: { semanticRevision: 'mem-1', markdown: 'Left knee watch' },
        })),
      } as never,
      { calendarDayMarker: { findMany: jest.fn(async () => []) } } as never,
      { current: jest.fn(async () => null) } as never,
    );

    const first = await projector.project({
      userId: 'u1',
      locale: 'zh',
      allowAi: true,
      location: {
        latitude: 31.2,
        longitude: 121.4,
        accuracyMeters: 20,
        capturedAt: '2026-12-24T08:00:00.000Z',
      },
    });
    // Preserves STRAINED + safetyFlags in lightContext even when forFactRevision marks UNVERIFIED
    expect(first.lightContext.athleteState).toMatchObject({
      state: 'STRAINED',
      safetyFlags: ['HIGH_ACUTE_LOAD'],
    });
    // Suppresses absurd +600% weekly spike on low baseline
    expect(
      (first.lightContext.load as Record<string, unknown>)
        .weekToDateLoadChangePercent,
    ).toBeNull();

    // Mutate noise sources: daytime health revision, weather, and processing count
    sharedFactRevision = 'health-rev-999-steps-pushed';
    weatherTemp = 28;
    processing = [{ status: 'ANALYZING', count: 2 }];

    const afterNoise = await projector.project({
      userId: 'u1',
      locale: 'zh',
      allowAi: true,
      location: null,
    });
    expect(afterNoise.whitelistTriggerHash).toBe(first.whitelistTriggerHash);
    expect(afterNoise.isSyncing).toBe(true);
    // Weather lookup is deferred to cache miss in orchestrator; projector spends 0 quota
    expect(weatherContext.getTodayWeatherContext).not.toHaveBeenCalled();

    // Mutate T2 whitelist anchor: new READY activity arrives
    processing = [];
    readyCount = 11;
    const afterReadyActivity = await projector.project({
      userId: 'u1',
      locale: 'zh',
      allowAi: true,
    });
    expect(afterReadyActivity.whitelistTriggerHash).not.toBe(
      first.whitelistTriggerHash,
    );
    expect(afterReadyActivity.activityTriggerHash).not.toBe(
      first.activityTriggerHash,
    );
    expect(afterReadyActivity.planTriggerHash).toBe(first.planTriggerHash);
  });

  it('projects today/tomorrow day markers into constraints, lightContext, factHash, and constraintHash', async () => {
    const baseline = await buildProjector({}).project({
      userId: 'u1',
      locale: 'zh',
      allowAi: true,
    });
    expect(baseline.constraints).not.toContain('TODAY_DAY_MARKER_INJURED');
    expect(baseline.dayMarkers).toEqual([]);

    const withInjured = await buildProjector({
      markers: [
        {
          date: new Date('2026-12-09T00:00:00.000Z'),
          type: 'INJURED',
          note: 'Left knee soreness',
          updatedAt: new Date('2026-12-09T02:00:00.000Z'),
        },
        {
          date: new Date('2026-12-10T00:00:00.000Z'),
          type: 'REST',
          note: null,
          updatedAt: new Date('2026-12-09T02:00:00.000Z'),
        },
      ],
    }).project({
      userId: 'u1',
      locale: 'zh',
      allowAi: true,
    });

    expect(withInjured.constraints).toContain('TODAY_DAY_MARKER_INJURED');
    expect(withInjured.constraints).not.toContain('TODAY_DAY_MARKER_REST');
    expect(withInjured.dayMarkers).toEqual([
      expect.objectContaining({
        date: '2026-12-09',
        type: 'INJURED',
        note: 'Left knee soreness',
      }),
      expect.objectContaining({
        date: '2026-12-10',
        type: 'REST',
        note: null,
      }),
    ]);
    expect(withInjured.lightContext.dayMarkers).toEqual([
      { date: '2026-12-09', type: 'INJURED', note: 'Left knee soreness' },
      { date: '2026-12-10', type: 'REST', note: null },
    ]);
    expect(withInjured.factHash).not.toBe(baseline.factHash);
    expect(withInjured.constraintHash).not.toBe(baseline.constraintHash);
  });

  it('projects pending calendar draft changes affecting today/tomorrow and invalidates hashes', async () => {
    const baseline = await buildProjector({}).project({
      userId: 'u1',
      locale: 'zh',
      allowAi: true,
    });
    expect(baseline.pendingCalendarDraft).toBeNull();

    const withDraft = await buildProjector({
      draft: {
        id: 'draft-1',
        planId: 'primary-plan-1',
        title: 'Primary Plan',
        revision: 3,
        stage: 'READY',
        edits: [
          {
            kind: 'ADD',
            candidateKey: 'cand-1',
            targetDate: '2026-12-09',
            workout: {
              sportType: 'RUN',
              name: 'Easy recovery jog',
            },
          },
          {
            kind: 'DELETE',
            workoutId: 'w-tomorrow',
            expectedRevision: 1,
          },
          {
            kind: 'ADD',
            candidateKey: 'cand-next-week',
            targetDate: '2026-12-18',
            workout: {
              sportType: 'RUN',
              name: 'Far future run',
            },
          },
        ],
        workouts: {
          'w-tomorrow': {
            scheduledDate: '2026-12-10',
            name: 'Tempo run',
            sportType: 'RUN',
            plannedDurationSeconds: 2700,
          },
        },
        afterWorkouts: {
          'cand-1': {
            name: 'Easy recovery jog',
            sportType: 'RUN',
            plannedDurationSeconds: 1800,
          },
        },
        progress: { completed: 3, total: 3 },
      },
    }).project({
      userId: 'u1',
      locale: 'zh',
      allowAi: true,
    });

    expect(withDraft.pendingCalendarDraft).toEqual({
      draftId: 'draft-1',
      revision: 3,
      stage: 'READY',
      confirmed: false,
      ageHours: 0,
      note: 'Unconfirmed draft only — NOT on the athlete calendar yet.',
      totalEditCount: 3,
      affectingTodayOrTomorrow: [
        {
          kind: 'ADD',
          id: 'cand-1',
          name: 'Easy recovery jog',
          sportType: 'RUN',
          originalDate: null,
          targetDate: '2026-12-09',
          durationMinutes: 30,
        },
        {
          kind: 'DELETE',
          id: 'w-tomorrow',
          name: 'Tempo run',
          sportType: 'RUN',
          originalDate: '2026-12-10',
          targetDate: null,
          durationMinutes: 45,
        },
      ],
    });
    expect(withDraft.lightContext.pendingCalendarDraft).toEqual(
      withDraft.pendingCalendarDraft,
    );
    expect(withDraft.planTriggerHash).toBe(baseline.planTriggerHash);
    expect(withDraft.constraintHash).not.toBe(baseline.constraintHash);
  });

  it('AS06: distinguishes draft read failure from no draft so hashes do not collide with no-draft cache', async () => {
    const baseline = await buildProjector({ draft: null }).project({
      userId: 'u1',
      locale: 'zh',
      allowAi: true,
    });
    expect(baseline.pendingCalendarDraftReadStatus).toBe('AVAILABLE');

    const failingDraftProjector = new TodaySuggestionConstraintProjector(
      {
        preferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
        buildContext: jest.fn(async () => ({
          anchor: { anchorDate: '2026-12-09', timezone: 'Asia/Shanghai' },
          contextId: 'ctx-1',
          plan: {
            id: 'plan-1',
            status: 'ACTIVE',
            title: 'Primary',
            goal: null,
            currentWeekIndex: 1,
            updatedAt: '2026-12-09T00:00:00.000Z',
          },
          day: {
            plannedWorkouts: [],
            linkedActivities: [],
            unlinkedActivities: [],
            completionState: 'OPEN',
          },
          tomorrow: { plannedWorkouts: [] },
          recentEvents: [],
          recentLoad: null,
          competitionContext: null,
          workoutMatching: [],
        })),
      } as never,
      {
        build: jest.fn(async () => ({
          decisionReadStatus: 'AVAILABLE',
          assessmentReadStatus: 'AVAILABLE',
          decisions: [],
          recentReviews: [],
          athleteState: null,
        })),
        forFactRevision: jest.fn((state) => state),
      } as never,
      { pendingInquiry: jest.fn(async () => null) } as never,
      {
        activityEvidence: jest.fn(async () => ({
          activities: {
            latestReadyAt: '2026-12-08T00:00:00.000Z',
            readyCount: 10,
            processing: [],
          },
        })),
        recentActivityFacts: jest.fn(async () => [{ hashId: 'act-1' }]),
        snapshot: jest.fn(async () => ({
          kind: 'training_data_coverage',
          asOf: '2026-12-24T08:00:00.000Z',
          window: { days: 35, since: '2026-11-19T08:00:00.000Z' },
          availableActivityImportMethods: {
            fileUpload: { enabled: true, formats: ['FIT', 'TCX', 'GPX'] },
            providers: [],
          },
          activities: {
            latestReadyAt: '2026-12-23T10:00:00.000Z',
            readyCount: 10,
            bySource: [],
            processing: [],
          },
          imports: { activeBatchCount: 0, recentBatches: [] },
          signals: {
            hasConnectedActivityImport: false,
            hasAutomaticActivityImport: false,
            hasRecentFileImport: false,
            syncInProgress: false,
            syncError: false,
            activityProcessingPending: false,
          },
          integrations: [],
        })),
      } as never,
      { getTodayWeatherContext: jest.fn() } as never,
      {
        snapshot: jest.fn(() => ({
          capabilities: { ai: { state: 'ready', provider: 'openai' } },
        })),
      } as never,
      {
        evaluate: jest.fn(async () => ({
          features: { 'ai.todaySuggestion': { allowed: true } },
        })),
      } as never,
      { feedbackForDate: jest.fn(async () => null) } as never,
      { findMany: jest.fn(async () => []) } as never,
      undefined,
      { calendarDayMarker: { findMany: jest.fn(async () => []) } } as never,
      {
        current: jest.fn(async () => {
          throw new Error('draft db down');
        }),
      } as never,
    );

    const unavailable = await failingDraftProjector.project({
      userId: 'u1',
      locale: 'zh',
      allowAi: true,
    });
    expect(unavailable.pendingCalendarDraftReadStatus).toBe('UNAVAILABLE');
    expect(unavailable.trainingFactVersion).toBeNull();
    expect(unavailable.constraintHash).not.toBe(baseline.constraintHash);
  });

  it('keeps project() trainingFactVersion in parity with readCacheContext() and invalidates when a workout becomes DONE', async () => {
    const workoutState = {
      status: 'PLANNED',
      revision: 1,
    };
    const makeExecution = () => ({
      factHash: `exec-${workoutState.status}-${workoutState.revision}`,
      contextId: 'ctx-1',
      recentEvents: [],
      plan: {
        id: 'plan-1',
        status: 'ACTIVE',
        title: 'Primary Plan',
        goal: '10K',
        currentWeekIndex: 1,
        updatedAt: '2026-12-20T00:00:00.000Z',
      },
      anchor: { anchorDate: '2026-12-20', timezone: 'Asia/Shanghai' },
      day: {
        plannedWorkouts: [
          {
            id: 'workout-1',
            planId: 'plan-1',
            scheduledDate: '2026-12-20',
            name: 'Easy Run',
            sportType: 'RUN',
            status: workoutState.status,
            revision: workoutState.revision,
            updatedAt: '2026-12-20T01:00:00.000Z',
            plannedDurationSeconds: 1800,
            linkedActivities: [],
            structureKind: 'STRUCTURED',
          },
        ],
        linkedActivities: [],
        unlinkedActivities: [],
        completionState: workoutState.status === 'DONE' ? 'DONE' : 'OPEN',
      },
      tomorrow: { plannedWorkouts: [] },
      recentLoad: {},
      competitionContext: {},
    });
    const projector = new TodaySuggestionConstraintProjector(
      {
        buildContext: jest.fn(async () => makeExecution()),
        preferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
      } as never,
      {
        build: jest.fn(async () => ({
          decisions: [],
          athleteState: null,
          decisionReadStatus: 'AVAILABLE',
          recentReviews: [],
        })),
        forFactRevision: jest.fn((state) => state),
      } as never,
      { pendingInquiry: jest.fn(async () => null) } as never,
      {
        activityEvidence: jest.fn(async () => ({
          activities: {
            latestReadyAt: '2026-12-19T10:00:00.000Z',
            readyCount: 5,
            processing: [],
          },
        })),
        recentActivityFacts: jest.fn(async () => [
          { hashId: 'act-1', startTime: '2026-12-19T10:00:00.000Z' },
        ]),
      } as never,
      {} as never,
      {
        snapshot: () => ({
          capabilities: { ai: { state: 'enabled', provider: 'test' } },
        }),
      } as never,
      {
        evaluate: async () => ({
          features: { 'ai.todaySuggestion': { allowed: true } },
        }),
      } as never,
      { feedbackForDate: jest.fn(async () => null) } as never,
      {
        findMany: jest.fn(async (args?: { where?: { planId?: null } }) =>
          args?.where?.planId === null
            ? []
            : [
                {
                  id: 'workout-1',
                  scheduledDate: new Date('2026-12-20T00:00:00Z'),
                  status: workoutState.status,
                  revision: workoutState.revision,
                },
              ],
        ),
      } as never,
      {
        memoryRevision: jest.fn(async () => 'mem-rev-1'),
        build: jest.fn(async () => ({
          status: 'AVAILABLE',
          memoryRevision: 'mem-rev-1',
        })),
      } as never,
      {
        calendarDayMarker: { findMany: jest.fn(async () => []) },
        planCalendarDraft: { findFirst: jest.fn(async () => null) },
        coachAssessmentCase: { findFirst: jest.fn(async () => null) },
      } as never,
      { current: jest.fn(async () => null) } as never,
    );

    jest.useFakeTimers().setSystemTime(new Date('2026-12-20T02:00:00.000Z'));
    try {
      const beforeProject = await projector.project({
        userId: 'u1',
        locale: 'zh',
        allowAi: true,
      });
      const beforeCache = await projector.readCacheContext(
        'u1',
        'Asia/Shanghai',
      );
      expect(beforeProject.trainingFactVersion).toBeTruthy();
      expect(beforeCache.trainingFactVersion).toBe(
        beforeProject.trainingFactVersion,
      );

      workoutState.status = 'DONE';
      workoutState.revision = 2;

      const afterProject = await projector.project({
        userId: 'u1',
        locale: 'zh',
        allowAi: true,
      });
      const afterCache = await projector.readCacheContext(
        'u1',
        'Asia/Shanghai',
      );
      expect(afterCache.trainingFactVersion).toBe(
        afterProject.trainingFactVersion,
      );
      expect(afterCache.trainingFactVersion).not.toBe(
        beforeProject.trainingFactVersion,
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it('anchors activityEvidence window to the projected calendar date (no intraday sliding-window drift) and exposes runtime aiState in resolveAccessState', async () => {
    const activityEvidence = jest.fn(async () => ({
      activities: { latestReadyAt: null, readyCount: 4, processing: [] },
    }));
    const projector = new TodaySuggestionConstraintProjector(
      {
        preferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
        buildContext: jest.fn(async () => ({
          contextId: null,
          anchor: { anchorDate: '2026-12-20', timezone: 'Asia/Shanghai' },
          plan: null,
          day: {
            plannedWorkouts: [],
            linkedActivities: [],
            unlinkedActivities: [],
          },
          tomorrow: {
            plannedWorkouts: [],
          },
          load: {},
          recentEvents: [],
        })),
      } as never,
      {
        build: jest.fn(async () => ({
          decisions: [],
          athleteState: null,
          decisionReadStatus: 'AVAILABLE',
          assessmentReadStatus: 'AVAILABLE',
          recentReviews: [],
        })),
        forFactRevision: jest.fn((state) => state),
      } as never,
      { pendingInquiry: jest.fn(async () => null) } as never,
      {
        activityEvidence,
        recentActivityFacts: jest.fn(async () => [
          { hashId: 'act-1', startTime: '2026-12-19T08:00:00.000Z' },
        ]),
      } as never,
      {} as never,
      {
        snapshot: () => ({
          capabilities: { ai: { state: 'disabled', provider: 'none' } },
        }),
      } as never,
      {
        evaluate: async () => ({
          features: { 'ai.todaySuggestion': { allowed: true } },
        }),
      } as never,
      { feedbackForDate: jest.fn(async () => null) } as never,
      { findMany: jest.fn(async () => []) } as never,
    );

    const access = await projector.resolveAccessState({
      userId: 'u1',
      allowAi: true,
    });
    expect(access.accessState).toBe('AI_NOT_CONFIGURED');
    expect(access.aiState).toBe('disabled');

    const projected = await projector.project({
      userId: 'u1',
      locale: 'zh',
      allowAi: true,
    });
    expect(projected.accessState).toBe('AI_NOT_CONFIGURED');
    expect(activityEvidence).toHaveBeenCalledWith({
      userId: 'u1',
      windowDays: 35,
      now: new Date('2026-12-20T00:00:00.000Z'),
    });
  });

  it('distinguishes Cloud AI_DISABLED / ACCESS_DENIED from Self-host AI_NOT_CONFIGURED and preserves pending account deletion gate without touching athlete.md', async () => {
    const factsBuild = jest.fn(async () => ({
      revision: 'rev-1',
      status: 'AVAILABLE',
      health: null,
      memory: null,
    }));
    let aiState: 'enabled' | 'disabled' | 'not_configured' | 'misconfigured' =
      'disabled';
    let featureAllowed = true;
    let deletionPending = false;

    const projector = new TodaySuggestionConstraintProjector(
      {
        preferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
        buildContext: jest.fn(async () => ({
          contextId: null,
          anchor: { anchorDate: '2026-12-24', timezone: 'Asia/Shanghai' },
          plan: null,
          day: {
            plannedWorkouts: [],
            linkedActivities: [],
            unlinkedActivities: [],
            completionState: 'NO_WORKOUT',
          },
          tomorrow: { plannedWorkouts: [] },
          load: {},
          recentEvents: [],
        })),
      } as never,
      {
        build: jest.fn(async () => ({
          decisions: [],
          athleteState: null,
          decisionReadStatus: 'AVAILABLE',
          assessmentReadStatus: 'AVAILABLE',
          recentReviews: [],
        })),
        forFactRevision: jest.fn((state) => state),
      } as never,
      { pendingInquiry: jest.fn(async () => null) } as never,
      {
        activityEvidence: jest.fn(async () => ({
          activities: {
            latestReadyAt: '2026-12-23T08:00:00.000Z',
            readyCount: 1,
            processing: [],
          },
        })),
        recentActivityFacts: jest.fn(async () => [
          { hashId: 'act-1', startTime: '2026-12-23T08:00:00.000Z' },
        ]),
      } as never,
      {} as never,
      {
        snapshot: () => ({
          capabilities: { ai: { state: aiState, provider: 'none' } },
        }),
      } as never,
      {
        evaluate: async () => ({
          features: { 'ai.todaySuggestion': { allowed: featureAllowed } },
        }),
      } as never,
      { feedbackForDate: jest.fn(async () => null) } as never,
      { findMany: jest.fn(async () => []) } as never,
      { build: factsBuild } as never,
      undefined,
      undefined,
      {
        users: () => ({
          findUnique: jest.fn(async () => ({
            accountDeletionRequestedAt: deletionPending ? new Date() : null,
          })),
        }),
      } as never,
    );

    // Self-host / Desktop unconfigured states -> AI_NOT_CONFIGURED (never AI_DISABLED, zero athlete.md read)
    for (const unconfiguredState of [
      'disabled',
      'not_configured',
      'misconfigured',
    ] as const) {
      aiState = unconfiguredState;
      const access = await projector.resolveAccessState({
        userId: 'u1',
        allowAi: true,
      });
      expect(access.accessState).toBe('AI_NOT_CONFIGURED');
      const projection = await projector.project({
        userId: 'u1',
        locale: 'zh',
        allowAi: true,
      });
      expect(projection.accessState).toBe('AI_NOT_CONFIGURED');
    }
    expect(factsBuild).not.toHaveBeenCalled();

    // Pending account deletion still blocks as AI_DISABLED even in Self-host
    deletionPending = true;
    aiState = 'enabled';
    expect(
      (
        await projector.resolveAccessState({
          userId: 'u1',
          allowAi: true,
        })
      ).accessState,
    ).toBe('AI_DISABLED');
    deletionPending = false;

    // Cloud unconsented -> AI_DISABLED; Cloud free -> ACCESS_DENIED
    expect(
      (
        await projector.resolveAccessState({
          userId: 'u1',
          allowAi: false,
        })
      ).accessState,
    ).toBe('AI_DISABLED');
    featureAllowed = false;
    expect(
      (
        await projector.resolveAccessState({
          userId: 'u1',
          allowAi: true,
        })
      ).accessState,
    ).toBe('ACCESS_DENIED');

    // Configured AI with access -> ENABLED
    featureAllowed = true;
    aiState = 'enabled';
    expect(
      (
        await projector.resolveAccessState({
          userId: 'u1',
          allowAi: true,
        })
      ).accessState,
    ).toBe('ENABLED');
  });

  it('attaches objective intensityFacts to at most the latest 3 activities without churning whitelistTriggerHash', async () => {
    const recentActivities = Array.from({ length: 6 }, (_, i) => ({
      hashId: `act-${i + 1}`,
      title: `Run ${i + 1}`,
      sportType: 'RUN',
      durationMinutes: 60,
      startTime: new Date(Date.UTC(2026, 11, 30 - i, 1, 0, 0)).toISOString(),
    }));
    const factsMap = new Map([
      [
        'act-1',
        {
          avgPacePerKm: '5:00/km',
          maxHr: 167,
          lthr: 166,
          intensityFactor: 0.95,
          recoveryHours: 49,
          zoneMinutes: { hrZ4Plus: 21, hrZ4PlusPct: 33 },
        },
      ],
      ['act-2', { avgPacePerKm: '5:40/km', maxHr: 144, intensityFactor: 0.72 }],
      ['act-3', { avgPacePerKm: '5:30/km', maxHr: 148, intensityFactor: 0.76 }],
    ]);
    const loadFactsForActivities = jest.fn(async () => factsMap);

    const makeProjector = (withEvidence: boolean) =>
      new TodaySuggestionConstraintProjector(
        {
          buildContext: jest.fn(async () => ({
            factHash: 'exec-hash',
            contextId: null,
            recentEvents: [],
            plan: null,
            anchor: { anchorDate: '2026-12-30', timezone: 'Asia/Shanghai' },
            day: {
              plannedWorkouts: [],
              linkedActivities: [
                {
                  id: 1,
                  hashId: 'act-1',
                  title: 'Run 1',
                  sportType: 'RUN',
                  startTime: recentActivities[0].startTime,
                  durationMinutes: 60,
                },
              ],
              unlinkedActivities: [],
              completionState: 'EXTRA_ACTIVITY',
            },
            tomorrow: { plannedWorkouts: [] },
            recentLoad: {},
            competitionContext: {},
          })),
          preferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
        } as never,
        {
          build: jest.fn(async () => ({
            decisions: [],
            athleteState: null,
            decisionReadStatus: 'AVAILABLE',
            recentReviews: [],
          })),
        } as never,
        { pendingInquiry: jest.fn(async () => null) } as never,
        {
          activityEvidence: jest.fn(async () => ({
            activities: {
              latestReadyAt: recentActivities[0].startTime,
              readyCount: 6,
              processing: [],
            },
          })),
          recentActivityFacts: jest.fn(async () => recentActivities),
        } as never,
        {} as never,
        {
          snapshot: () => ({
            capabilities: { ai: { state: 'enabled', provider: 'test' } },
          }),
        } as never,
        {
          evaluate: async () => ({
            features: { 'ai.todaySuggestion': { allowed: true } },
          }),
        } as never,
        { feedbackForDate: jest.fn(async () => null) } as never,
        { findMany: jest.fn(async () => []) } as never,
        undefined,
        undefined,
        undefined,
        undefined,
        withEvidence ? ({ loadFactsForActivities } as never) : undefined,
      );

    const withoutFacts = await makeProjector(false).project({
      userId: 'u_4d8525db78c4',
      locale: 'zh',
      allowAi: true,
    });
    const withFacts = await makeProjector(true).project({
      userId: 'u_4d8525db78c4',
      locale: 'zh',
      allowAi: true,
    });

    expect(loadFactsForActivities).toHaveBeenCalledTimes(1);
    expect(loadFactsForActivities).toHaveBeenCalledWith(
      'u_4d8525db78c4',
      expect.any(Array),
      3,
      expect.objectContaining({
        athleteTimezone: expect.any(String),
        anchorLocalDate: expect.any(String),
      }),
    );
    expect(withFacts.whitelistTriggerHash).toBe(
      withoutFacts.whitelistTriggerHash,
    );

    const projectedRecent = withFacts.lightContext.recentActivities as Array<
      Record<string, unknown>
    >;
    const projectedToday = withFacts.lightContext.todayActivities as Array<
      Record<string, unknown>
    >;
    expect(projectedToday[0]?.intensityFacts).toEqual(factsMap.get('act-1'));
    expect(projectedRecent[0]?.intensityFacts).toEqual(factsMap.get('act-1'));
    expect(projectedRecent[1]?.intensityFacts).toEqual(factsMap.get('act-2'));
    expect(projectedRecent[2]?.intensityFacts).toEqual(factsMap.get('act-3'));
    expect(projectedRecent[3]).not.toHaveProperty('intensityFacts');
    expect(projectedRecent[4]).not.toHaveProperty('intensityFacts');
    expect(projectedRecent[5]).not.toHaveProperty('intensityFacts');
  });
});

describe('TodaySuggestionConstraintProjector readRecentChatDigest', () => {
  function buildDigestProjector(
    prismaMock: Record<string, unknown>,
    factsBuild?: jest.Mock,
  ) {
    return new TodaySuggestionConstraintProjector(
      {
        buildContext: jest.fn(async () => ({
          factHash: 'exec-hash',
          contextId: null,
          recentEvents: [],
          plan: {
            id: 'plan-1',
            status: 'ACTIVE',
            title: 'Plan',
            goal: '10K',
            currentWeekIndex: 1,
            updatedAt: '2026-12-31T00:00:00.000Z',
          },
          anchor: { anchorDate: '2026-12-31', timezone: 'Asia/Shanghai' },
          day: {
            plannedWorkouts: [],
            linkedActivities: [],
            unlinkedActivities: [],
            completionState: 'NO_WORKOUT',
          },
          tomorrow: { plannedWorkouts: [] },
          recentLoad: {},
          competitionContext: {},
        })),
        preferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
      } as never,
      {
        build: jest.fn(async () => ({
          decisions: [],
          athleteState: null,
          decisionReadStatus: 'AVAILABLE',
          recentReviews: [],
        })),
        forFactRevision: jest.fn((state) => state),
      } as never,
      { pendingInquiry: jest.fn(async () => null) } as never,
      {
        activityEvidence: jest.fn(async () => ({
          activities: {
            latestReadyAt: '2026-12-27T08:00:00.000Z',
            readyCount: 5,
            processing: [],
          },
        })),
        recentActivityFacts: jest.fn(async () => [
          { hashId: 'act-1', startTime: '2026-12-27T08:00:00.000Z' },
        ]),
      } as never,
      {} as never,
      {
        snapshot: () => ({
          capabilities: { ai: { state: 'enabled', provider: 'test' } },
        }),
      } as never,
      {
        evaluate: async () => ({
          features: { 'ai.todaySuggestion': { allowed: true } },
        }),
      } as never,
      { feedbackForDate: jest.fn(async () => null) } as never,
      { findMany: jest.fn(async () => []) } as never,
      factsBuild ? ({ build: factsBuild } as never) : undefined,
      prismaMock as never,
    );
  }

  const asOf = new Date('2026-12-31T01:00:00.000Z');

  it('extracts the last 4 visible USER/ASSISTANT turns in chronological order for a <72h session with null summary', async () => {
    const sessionFindMany = jest.fn(async () => [
      {
        id: 'sess-recent',
        title: 'Yesterday chat',
        summary: null,
        updatedAt: new Date('2026-12-30T10:00:00.000Z'),
      },
    ]);
    const messageFindMany = jest.fn(async () => [
      {
        sessionId: 'sess-recent',
        role: 'ASSISTANT',
        content: 'Turn 8: Great, keep Thursday 25 min easy run as planned.',
        message: null,
        sequence: 8,
        createdAt: new Date('2026-12-30T10:00:00.000Z'),
      },
      {
        sessionId: 'sess-recent',
        role: 'USER',
        content:
          'Turn 7: Got it, I will skip making up Tuesday and run Thursday.',
        message: null,
        sequence: 7,
        createdAt: new Date('2026-12-30T09:59:00.000Z'),
      },
      {
        sessionId: 'sess-recent',
        role: 'ASSISTANT',
        content: 'Turn 6: No need to double up—rest today and run Thursday.',
        message: null,
        sequence: 6,
        createdAt: new Date('2026-12-30T09:58:00.000Z'),
      },
      {
        sessionId: 'sess-recent',
        role: 'USER',
        content:
          'Turn 5: I forgot Tuesday easy run, should I make it up today?',
        message: null,
        sequence: 5,
        createdAt: new Date('2026-12-30T09:57:00.000Z'),
      },
      {
        sessionId: 'sess-recent',
        role: 'ASSISTANT',
        content: 'Turn 4: Earlier reply',
        message: null,
        sequence: 4,
        createdAt: new Date('2026-12-30T09:56:00.000Z'),
      },
      {
        sessionId: 'sess-recent',
        role: 'USER',
        content: 'Turn 3: Earlier question',
        message: null,
        sequence: 3,
        createdAt: new Date('2026-12-30T09:55:00.000Z'),
      },
      {
        sessionId: 'sess-recent',
        role: 'ASSISTANT',
        content: 'Turn 2: Opening reply',
        message: null,
        sequence: 2,
        createdAt: new Date('2026-12-30T09:54:00.000Z'),
      },
      {
        sessionId: 'sess-recent',
        role: 'USER',
        content: 'Turn 1: Hello coach',
        message: null,
        sequence: 1,
        createdAt: new Date('2026-12-30T09:53:00.000Z'),
      },
    ]);

    const projector = buildDigestProjector({
      aiCoachSession: { findMany: sessionFindMany },
      aiCoachMessage: { findMany: messageFindMany },
    });

    const digest = await projector.readRecentChatDigest('u1', asOf);
    expect(digest).toEqual([
      {
        title: 'Yesterday chat',
        updatedAt: '2026-12-30T10:00:00.000Z',
        recentTurns: [
          {
            role: 'USER',
            text: 'Turn 5: I forgot Tuesday easy run, should I make it up today?',
            createdAt: '2026-12-30T09:57:00.000Z',
          },
          {
            role: 'ASSISTANT',
            text: 'Turn 6: No need to double up—rest today and run Thursday.',
            createdAt: '2026-12-30T09:58:00.000Z',
          },
          {
            role: 'USER',
            text: 'Turn 7: Got it, I will skip making up Tuesday and run Thursday.',
            createdAt: '2026-12-30T09:59:00.000Z',
          },
          {
            role: 'ASSISTANT',
            text: 'Turn 8: Great, keep Thursday 25 min easy run as planned.',
            createdAt: '2026-12-30T10:00:00.000Z',
          },
        ],
      },
    ]);
    expect(messageFindMany).toHaveBeenCalledTimes(1);
    expect(messageFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 'u1',
          sessionId: 'sess-recent',
          role: { in: ['USER', 'ASSISTANT'] },
        },
        orderBy: { sequence: 'desc' },
        take: 20,
      }),
    );
  });

  it('filters out non-visible coach text payloads, tool_result-only rows, failed assistant rows, and whitespace-only rows', async () => {
    const projector = buildDigestProjector({
      aiCoachSession: {
        findMany: jest.fn(async () => [
          {
            id: 'sess-filter',
            title: 'Missed run chat',
            summary: null,
            updatedAt: new Date('2026-12-30T12:00:00.000Z'),
          },
        ]),
      },
      aiCoachMessage: {
        findMany: jest.fn(async () => [
          {
            sessionId: 'sess-filter',
            role: 'USER',
            content: JSON.stringify({
              kind: 'coach_question_reply_text',
              text: 'internal',
            }),
            message: null,
            sequence: 7,
            createdAt: new Date('2026-12-30T12:00:00.000Z'),
          },
          {
            sessionId: 'sess-filter',
            role: 'USER',
            content: 'fallback that should not appear when tool_result only',
            message: {
              kind: 'ui_message',
              version: 1,
              role: 'user',
              parts: [
                {
                  type: 'tool_result',
                  tool_use_id: 'client:today_suggestion_context',
                  content: { kind: 'today_suggestion_context' },
                },
              ],
            },
            sequence: 6,
            createdAt: new Date('2026-12-30T11:59:00.000Z'),
          },
          {
            sessionId: 'sess-filter',
            role: 'USER',
            content: JSON.stringify({
              kind: 'coach_plan_draft_saved',
              planId: 'p1',
            }),
            message: null,
            sequence: 5,
            createdAt: new Date('2026-12-30T11:58:00.000Z'),
          },
          {
            sessionId: 'sess-filter',
            role: 'ASSISTANT',
            content: 'Model unavailable, please retry.',
            message: {
              kind: 'ui_message',
              version: 1,
              role: 'assistant',
              parts: [
                { type: 'text', text: 'Model unavailable, please retry.' },
              ],
              providerReplay: false,
            },
            sequence: 4,
            createdAt: new Date('2026-12-30T11:57:00.000Z'),
          },
          {
            sessionId: 'sess-filter',
            role: 'ASSISTANT',
            content: '   \n\t  ',
            message: null,
            sequence: 3,
            createdAt: new Date('2026-12-30T11:56:00.000Z'),
          },
          {
            sessionId: 'sess-filter',
            role: 'ASSISTANT',
            content: 'Sounds good, leave Tuesday behind and run Thursday.',
            message: {
              kind: 'ui_message',
              version: 1,
              role: 'assistant',
              parts: [
                {
                  type: 'text',
                  text: 'Sounds good,   leave Tuesday behind\nand run Thursday.',
                },
              ],
            },
            sequence: 2,
            createdAt: new Date('2026-12-30T11:55:00.000Z'),
          },
          {
            sessionId: 'sess-filter',
            role: 'USER',
            content: 'I missed Tuesday run and will not make it up.',
            message: {
              kind: 'ui_message',
              version: 1,
              role: 'user',
              parts: [
                {
                  type: 'tool_result',
                  tool_use_id: 'client:today_suggestion_context',
                  content: { kind: 'today_suggestion_context' },
                },
                {
                  type: 'text',
                  text: 'I missed Tuesday run and will not make it up.',
                },
              ],
            },
            sequence: 1,
            createdAt: new Date('2026-12-30T11:54:00.000Z'),
          },
        ]),
      },
    });

    const digest = await projector.readRecentChatDigest('u1', asOf);
    expect(digest).toHaveLength(1);
    expect(digest[0].recentTurns).toEqual([
      {
        role: 'USER',
        text: 'I missed Tuesday run and will not make it up.',
        createdAt: '2026-12-30T11:54:00.000Z',
      },
      {
        role: 'ASSISTANT',
        text: 'Sounds good, leave Tuesday behind and run Thursday.',
        createdAt: '2026-12-30T11:55:00.000Z',
      },
    ]);
  });

  it('does not query recentTurns for sessions older than 72h while retaining title and summary', async () => {
    const messageFindMany = jest.fn(async () => []);
    const projector = buildDigestProjector({
      aiCoachSession: {
        findMany: jest.fn(async () => [
          {
            id: 'sess-96h',
            title: 'Last week pacing chat',
            summary: 'Discussed marathon pace targets.',
            updatedAt: new Date(asOf.getTime() - 96 * 3_600_000),
          },
        ]),
      },
      aiCoachMessage: { findMany: messageFindMany },
    });

    const digest = await projector.readRecentChatDigest('u1', asOf);
    expect(digest).toEqual([
      {
        title: 'Last week pacing chat',
        summary: 'Discussed marathon pace targets.',
        updatedAt: new Date(asOf.getTime() - 96 * 3_600_000).toISOString(),
      },
    ]);
    expect(messageFindMany).not.toHaveBeenCalled();
  });

  it('queries each <72h session independently using (userId, sessionId, sequence desc) with take: 20 so a 40+ message session never starves session #2', async () => {
    const heavyRows = Array.from({ length: 45 }, (_, idx) => {
      const sequence = 45 - idx;
      const isToolOnly = sequence % 5 === 0;
      return {
        sessionId: 'sess-heavy',
        role: sequence % 2 === 1 ? 'USER' : 'ASSISTANT',
        content: isToolOnly ? '' : `HEAVY-${sequence}: recent chat turn`,
        message: isToolOnly
          ? {
              kind: 'ui_message',
              version: 1,
              role: 'user',
              parts: [
                {
                  type: 'tool_result',
                  tool_use_id: 'client:today_suggestion_context',
                  content: { kind: 'today_suggestion_context' },
                },
              ],
            }
          : null,
        sequence,
        createdAt: new Date(asOf.getTime() - (50 - sequence) * 60_000),
      };
    });
    const yesterdayRows = [4, 3, 2, 1].map((sequence) => ({
      sessionId: 'sess-yesterday',
      role: sequence % 2 === 1 ? 'USER' : 'ASSISTANT',
      content:
        sequence === 1
          ? 'Forgot Tuesday 25m easy run'
          : sequence === 2
            ? 'No need to make it up today'
            : sequence === 3
              ? 'Okay I will run Thursday as planned'
              : 'Sounds good, see you Thursday',
      message: null,
      sequence,
      createdAt: new Date(asOf.getTime() - (24 * 60 + 10 - sequence) * 60_000),
    }));

    const messageFindMany = jest.fn(
      async (query: { where: { sessionId: string }; take: number }) => {
        const pool =
          query.where.sessionId === 'sess-heavy' ? heavyRows : yesterdayRows;
        return pool.slice(0, query.take);
      },
    );

    const projector = buildDigestProjector({
      aiCoachSession: {
        findMany: jest.fn(async () => [
          {
            id: 'sess-heavy',
            title: 'Heavy session',
            summary: null,
            updatedAt: new Date(asOf.getTime() - 3_600_000),
          },
          {
            id: 'sess-yesterday',
            title: 'Yesterday missed run',
            summary: null,
            updatedAt: new Date(asOf.getTime() - 24 * 3_600_000),
          },
        ]),
      },
      aiCoachMessage: { findMany: messageFindMany },
    });

    const digest = await projector.readRecentChatDigest('u1', asOf);
    expect(messageFindMany).toHaveBeenCalledTimes(2);
    expect(messageFindMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: {
          userId: 'u1',
          sessionId: 'sess-heavy',
          role: { in: ['USER', 'ASSISTANT'] },
        },
        orderBy: { sequence: 'desc' },
        take: 20,
      }),
    );
    expect(messageFindMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: {
          userId: 'u1',
          sessionId: 'sess-yesterday',
          role: { in: ['USER', 'ASSISTANT'] },
        },
        orderBy: { sequence: 'desc' },
        take: 20,
      }),
    );

    expect(digest).toHaveLength(2);
    expect(digest[0].recentTurns).toHaveLength(4);
    expect(digest[1].recentTurns).toHaveLength(4);
    expect(digest[1].recentTurns?.map((t) => t.text)).toEqual([
      'Forgot Tuesday 25m easy run',
      'No need to make it up today',
      'Okay I will run Thursday as planned',
      'Sounds good, see you Thursday',
    ]);
  });

  it('balances the 800-char budget evenly across 2 long sessions (<=400 each with complete Q&A pair), gives 1 session full <=800, rolls over unused budget, and matches agent seed output', async () => {
    const makeLongRows = (
      sessionId: string,
      prefix: string,
      offsetMin: number,
    ) =>
      [4, 3, 2, 1].map((seq) => ({
        sessionId,
        role: seq % 2 === 1 ? 'USER' : 'ASSISTANT',
        content: `${prefix}-${seq}: ` + 'a'.repeat(240),
        message: null,
        sequence: seq,
        createdAt: new Date(asOf.getTime() - (offsetMin + 10 - seq) * 60_000),
      }));

    // Case 1: Two long sessions (4 x ~180 chars each) -> balanced <=400 each, Session #2 keeps USER + ASSISTANT pair
    const balancedProjector = buildDigestProjector({
      aiCoachSession: {
        findMany: jest.fn(async () => [
          {
            id: 'sess-new',
            title: 'Newest session',
            summary: null,
            updatedAt: new Date(asOf.getTime() - 3_600_000),
          },
          {
            id: 'sess-older',
            title: 'Older session',
            summary: null,
            updatedAt: new Date(asOf.getTime() - 24 * 3_600_000),
          },
        ]),
      },
      aiCoachMessage: {
        findMany: jest.fn(async (query: { where: { sessionId: string } }) =>
          query.where.sessionId === 'sess-new'
            ? makeLongRows('sess-new', 'NEW', 60)
            : makeLongRows('sess-older', 'OLD', 24 * 60),
        ),
      },
    });

    const balancedDigest = await balancedProjector.readRecentChatDigest(
      'u1',
      asOf,
    );
    expect(balancedDigest).toHaveLength(2);
    const s1Chars = (balancedDigest[0].recentTurns ?? []).reduce(
      (sum, turn) => sum + turn.text.length,
      0,
    );
    const s2Chars = (balancedDigest[1].recentTurns ?? []).reduce(
      (sum, turn) => sum + turn.text.length,
      0,
    );
    expect(s1Chars).toBeLessThanOrEqual(400);
    expect(s2Chars).toBeLessThanOrEqual(400);
    expect(s1Chars + s2Chars).toBeLessThanOrEqual(800);
    expect(balancedDigest[0].recentTurns?.map((t) => t.role)).toEqual([
      'USER',
      'ASSISTANT',
    ]);
    expect(balancedDigest[1].recentTurns?.map((t) => t.role)).toEqual([
      'USER',
      'ASSISTANT',
    ]);
    expect(balancedDigest[1].recentTurns?.[0].text.startsWith('OLD-3:')).toBe(
      true,
    );
    expect(balancedDigest[1].recentTurns?.[1].text.startsWith('OLD-4:')).toBe(
      true,
    );
    for (const turn of balancedDigest.flatMap((d) => d.recentTurns ?? [])) {
      expect(turn.text.length).toBeLessThanOrEqual(180);
    }

    // Verify projector and agent.service produce identical results
    const agentSeed = buildTodaySuggestionSeedContext(
      makeBaseProjection({ recentChatDigest: balancedDigest }),
      'DAY_ROLLOVER',
    );
    expect(agentSeed.baseContext.recentChatDigest).toEqual(balancedDigest);

    // Case 2: Single active <72h session (paired with >72h summary-only session) gets full <=800 budget (all 4 x 180 = 720 chars)
    const singleActiveProjector = buildDigestProjector({
      aiCoachSession: {
        findMany: jest.fn(async () => [
          {
            id: 'sess-only-recent',
            title: 'Only recent session',
            summary: null,
            updatedAt: new Date(asOf.getTime() - 3_600_000),
          },
          {
            id: 'sess-old-96h',
            title: 'Old summary session',
            summary: 'Older summary only.',
            updatedAt: new Date(asOf.getTime() - 96 * 3_600_000),
          },
        ]),
      },
      aiCoachMessage: {
        findMany: jest.fn(async () =>
          makeLongRows('sess-only-recent', 'SOLO', 60),
        ),
      },
    });
    const singleDigest = await singleActiveProjector.readRecentChatDigest(
      'u1',
      asOf,
    );
    expect(singleDigest).toHaveLength(2);
    expect(singleDigest[0].recentTurns).toHaveLength(4);
    const soloChars = (singleDigest[0].recentTurns ?? []).reduce(
      (sum, turn) => sum + turn.text.length,
      0,
    );
    expect(soloChars).toBe(720);
    expect(soloChars).toBeLessThanOrEqual(800);
    expect(singleDigest[1].recentTurns).toBeUndefined();

    // Case 3: Short session #2 (70 chars) rolls over unused budget to long session #1 (gets all 4 turns = 720 chars, total 790 <= 800)
    const rolloverProjector = buildDigestProjector({
      aiCoachSession: {
        findMany: jest.fn(async () => [
          {
            id: 'sess-long',
            title: 'Long session',
            summary: null,
            updatedAt: new Date(asOf.getTime() - 3_600_000),
          },
          {
            id: 'sess-short',
            title: 'Short session',
            summary: null,
            updatedAt: new Date(asOf.getTime() - 24 * 3_600_000),
          },
        ]),
      },
      aiCoachMessage: {
        findMany: jest.fn(async (query: { where: { sessionId: string } }) =>
          query.where.sessionId === 'sess-long'
            ? makeLongRows('sess-long', 'LONG', 60)
            : [
                {
                  sessionId: 'sess-short',
                  role: 'ASSISTANT',
                  content: 'Got it, run Thursday instead.',
                  message: null,
                  sequence: 2,
                  createdAt: new Date(asOf.getTime() - 24 * 3_600_000),
                },
                {
                  sessionId: 'sess-short',
                  role: 'USER',
                  content: 'Missed Tuesday run, skipping makeup.',
                  message: null,
                  sequence: 1,
                  createdAt: new Date(asOf.getTime() - 24 * 3_600_000 - 60_000),
                },
              ],
        ),
      },
    });
    const rolloverDigest = await rolloverProjector.readRecentChatDigest(
      'u1',
      asOf,
    );
    expect(rolloverDigest).toHaveLength(2);
    expect(rolloverDigest[0].recentTurns).toHaveLength(4);
    expect(rolloverDigest[1].recentTurns).toHaveLength(2);
    const rolloverTotal = rolloverDigest
      .flatMap((d) => d.recentTurns ?? [])
      .reduce((sum, turn) => sum + turn.text.length, 0);
    expect(rolloverTotal).toBeLessThanOrEqual(800);
    expect(
      buildTodaySuggestionSeedContext(
        makeBaseProjection({ recentChatDigest: rolloverDigest }),
        'DAY_ROLLOVER',
      ).baseContext.recentChatDigest,
    ).toEqual(rolloverDigest);
  });

  it('buffers take: 4 candidate sessions so a blank/failed <72h session never steals a slot from 2 valid sessions', async () => {
    const sessionFindMany = jest.fn(async () => [
      {
        id: 'sess-blank-failed',
        title: null,
        summary: null,
        updatedAt: new Date(asOf.getTime() - 30 * 60_000),
      },
      {
        id: 'sess-valid-1',
        title: 'Yesterday chat',
        summary: null,
        updatedAt: new Date(asOf.getTime() - 12 * 3_600_000),
      },
      {
        id: 'sess-valid-2',
        title: 'Two days ago chat',
        summary: null,
        updatedAt: new Date(asOf.getTime() - 36 * 3_600_000),
      },
      {
        id: 'sess-valid-3',
        title: 'Three days ago chat',
        summary: 'Should not displace top 2 valid sessions',
        updatedAt: new Date(asOf.getTime() - 80 * 3_600_000),
      },
    ]);
    const messageFindMany = jest.fn(
      async (query: { where: { sessionId: string } }) => {
        if (query.where.sessionId === 'sess-blank-failed') {
          return [
            {
              sessionId: 'sess-blank-failed',
              role: 'ASSISTANT',
              content: 'Model unavailable, please retry.',
              message: {
                kind: 'ui_message',
                version: 1,
                role: 'assistant',
                parts: [{ type: 'text', text: 'Model unavailable' }],
                providerReplay: false,
              },
              sequence: 1,
              createdAt: new Date(asOf.getTime() - 30 * 60_000),
            },
          ];
        }
        if (query.where.sessionId === 'sess-valid-1') {
          return [
            {
              sessionId: 'sess-valid-1',
              role: 'USER',
              content: 'Missed Tuesday run, continuing Thursday.',
              message: null,
              sequence: 1,
              createdAt: new Date(asOf.getTime() - 12 * 3_600_000),
            },
          ];
        }
        if (query.where.sessionId === 'sess-valid-2') {
          return [
            {
              sessionId: 'sess-valid-2',
              role: 'USER',
              content: 'Calves felt fresh after Sunday run.',
              message: null,
              sequence: 1,
              createdAt: new Date(asOf.getTime() - 36 * 3_600_000),
            },
          ];
        }
        return [];
      },
    );

    const projector = buildDigestProjector({
      aiCoachSession: { findMany: sessionFindMany },
      aiCoachMessage: { findMany: messageFindMany },
    });

    const digest = await projector.readRecentChatDigest('u1', asOf);
    expect(sessionFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 4 }),
    );
    expect(digest).toEqual([
      {
        title: 'Yesterday chat',
        updatedAt: new Date(asOf.getTime() - 12 * 3_600_000).toISOString(),
        recentTurns: [
          {
            role: 'USER',
            text: 'Missed Tuesday run, continuing Thursday.',
            createdAt: new Date(asOf.getTime() - 12 * 3_600_000).toISOString(),
          },
        ],
      },
      {
        title: 'Two days ago chat',
        updatedAt: new Date(asOf.getTime() - 36 * 3_600_000).toISOString(),
        recentTurns: [
          {
            role: 'USER',
            text: 'Calves felt fresh after Sunday run.',
            createdAt: new Date(asOf.getTime() - 36 * 3_600_000).toISOString(),
          },
        ],
      },
    ]);
  });

  it('includes a <72h session with null title and null summary when it has valid messages, and degrades safely when aiCoachMessage is missing', async () => {
    const projectorWithMessages = buildDigestProjector({
      aiCoachSession: {
        findMany: jest.fn(async () => [
          {
            id: 'sess-untitled',
            title: null,
            summary: null,
            updatedAt: new Date('2026-12-30T15:00:00.000Z'),
          },
        ]),
      },
      aiCoachMessage: {
        findMany: jest.fn(async () => [
          {
            sessionId: 'sess-untitled',
            role: 'USER',
            content: 'Forgot Tuesday run, decided not to make it up.',
            message: null,
            sequence: 1,
            createdAt: new Date('2026-12-30T15:00:00.000Z'),
          },
        ]),
      },
    });

    const digest = await projectorWithMessages.readRecentChatDigest('u1', asOf);
    expect(digest).toEqual([
      {
        updatedAt: '2026-12-30T15:00:00.000Z',
        recentTurns: [
          {
            role: 'USER',
            text: 'Forgot Tuesday run, decided not to make it up.',
            createdAt: '2026-12-30T15:00:00.000Z',
          },
        ],
      },
    ]);

    // Legacy mock without aiCoachMessage.findMany degrades without throwing
    const projectorLegacy = buildDigestProjector({
      aiCoachSession: {
        findMany: jest.fn(async () => [
          {
            id: 'sess-legacy',
            title: 'Legacy titled session',
            summary: null,
            updatedAt: new Date('2026-12-30T15:00:00.000Z'),
          },
        ]),
      },
    });
    expect(await projectorLegacy.readRecentChatDigest('u1', asOf)).toEqual([
      {
        title: 'Legacy titled session',
        updatedAt: '2026-12-30T15:00:00.000Z',
      },
    ]);
  });

  it('keeps whitelistTriggerHash unchanged when memoryRevision or recentChatDigest updates', async () => {
    let memoryRev = 'mem-rev-1';
    let chatTurnText = 'Initial chat turn';
    const factsBuild = jest.fn(async () => ({
      revision: 'fact-rev-1',
      status: 'READY',
      health: null,
      memory: {
        semanticRevision: memoryRev,
        markdown: '## Recent context\n- Missed Tuesday easy run.',
      },
    }));
    const projector = buildDigestProjector(
      {
        calendarDayMarker: { findMany: jest.fn(async () => []) },
        aiCoachSession: {
          findMany: jest.fn(async () => [
            {
              id: 'sess-1',
              title: null,
              summary: null,
              updatedAt: new Date(),
            },
          ]),
        },
        aiCoachMessage: {
          findMany: jest.fn(async () => [
            {
              sessionId: 'sess-1',
              role: 'USER',
              content: chatTurnText,
              message: null,
              sequence: 1,
              createdAt: new Date(),
            },
          ]),
        },
      },
      factsBuild,
    );

    const first = await projector.project({
      userId: 'u1',
      locale: 'zh',
      allowAi: true,
    });
    memoryRev = 'mem-rev-2';
    chatTurnText = 'Updated chat turn about missed run';
    const second = await projector.project({
      userId: 'u1',
      locale: 'zh',
      allowAi: true,
    });

    expect(first.memoryRevision).toBe('mem-rev-1');
    expect(second.memoryRevision).toBe('mem-rev-2');
    expect(first.recentChatDigest?.[0]?.recentTurns?.[0]?.text).toBe(
      'Initial chat turn',
    );
    expect(second.recentChatDigest?.[0]?.recentTurns?.[0]?.text).toBe(
      'Updated chat turn about missed run',
    );
    expect(second.whitelistTriggerHash).toBe(first.whitelistTriggerHash);
  });

  it('filters standalone workout link counts by readyActivityWhere so hidden/failed activities do not inflate linkedActivityCount', async () => {
    const workoutFindMany = jest.fn(async () => []);
    const projector = new TodaySuggestionConstraintProjector(
      {
        buildContext: jest.fn(async () => ({
          factHash: 'exec-hash',
          contextId: null,
          recentEvents: [],
          plan: null,
          anchor: { anchorDate: '2026-12-09', timezone: 'Asia/Shanghai' },
          day: {
            plannedWorkouts: [],
            linkedActivities: [],
            unlinkedActivities: [],
            completionState: 'NO_WORKOUT',
          },
          tomorrow: { plannedWorkouts: [] },
          recentLoad: {},
          competitionContext: {},
        })),
        preferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
      } as never,
      {
        build: jest.fn(async () => ({
          decisions: [],
          athleteState: null,
          decisionReadStatus: 'AVAILABLE',
          recentReviews: [],
        })),
      } as never,
      { pendingInquiry: jest.fn(async () => null) } as never,
      {
        activityEvidence: jest.fn(async () => ({
          activities: {
            latestReadyAt: '2026-12-08T10:00:00.000Z',
            readyCount: 12,
            processing: [],
          },
        })),
        recentActivityFacts: jest.fn(async () => [
          { hashId: 'act-1', startTime: '2026-12-08T10:00:00.000Z' },
        ]),
      } as never,
      {} as never,
      {
        snapshot: () => ({
          capabilities: { ai: { state: 'enabled', provider: 'test' } },
        }),
      } as never,
      {
        evaluate: async () => ({
          features: { 'ai.todaySuggestion': { allowed: true } },
        }),
      } as never,
      { feedbackForDate: jest.fn(async () => null) } as never,
      { findMany: workoutFindMany } as never,
      undefined,
      {
        calendarDayMarker: { findMany: jest.fn(async () => []) },
      } as never,
      {
        current: jest.fn(async () => null),
      } as never,
    );

    await projector.project({
      userId: 'u-ready-count',
      locale: 'en',
      allowAi: false,
    });

    expect(workoutFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          _count: {
            select: {
              links: {
                where: {
                  unlinkedAt: null,
                  activity: readyActivityWhere({ userId: 'u-ready-count' }),
                },
              },
            },
          },
        }),
      }),
    );
  });
});
