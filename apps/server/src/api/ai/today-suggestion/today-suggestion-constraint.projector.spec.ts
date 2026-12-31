import {
  TodaySuggestionConstraintProjector,
  todaySuggestionTimeContext,
  todaySuggestionValidUntil,
} from './today-suggestion-constraint.projector';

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
