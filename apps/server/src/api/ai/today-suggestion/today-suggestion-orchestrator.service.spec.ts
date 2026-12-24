import { ActivityReadyEvent } from '@/analyze/activity-ready.events';
import { PlanWorkoutsChangedEvent } from '@/api/plan/events/plan.events';
import { createAiFallbackI18n } from '../spec/ai-fallback-i18n.test-util';
import { TodaySuggestionDeliveryPolicy } from './today-suggestion-delivery-policy';
import { TodaySuggestionOrchestratorService } from './today-suggestion-orchestrator.service';
import type {
  TodaySuggestionConstraintProjection,
  TodaySuggestionDraft,
} from './today-suggestion.types';

function makeProjection(
  overrides: Partial<TodaySuggestionConstraintProjection> = {},
): TodaySuggestionConstraintProjection {
  const whitelistTriggerHash = overrides.whitelistTriggerHash ?? 'w'.repeat(64);
  return {
    userId: 'user-1',
    locale: 'en',
    date: '2026-12-24',
    timezone: 'Asia/Shanghai',
    edition: 'self-host',
    allowAi: true,
    featureAllowed: true,
    accessState: 'ENABLED',
    aiState: 'enabled',
    factHash: whitelistTriggerHash,
    whitelistTriggerHash,
    activityTriggerHash: 'a'.repeat(64),
    planTriggerHash: 'p'.repeat(64),
    isSyncing: false,
    memoryRevision: 'mem-1',
    constraintHash: 'c'.repeat(64),
    continuityHash: 'd'.repeat(64),
    validUntil: new Date('2026-12-24T16:00:00.000Z'),
    localTime: '09:00',
    minutesUntilDayEnd: 900,
    constraints: ['TODAY_WORKOUT_AVAILABLE'],
    requiredToolNames: [],
    lightContext: {
      sharedFacts: { status: 'AVAILABLE', revision: 'rev-1' },
    },
    activePlan: {
      id: 'plan-1',
      title: '10K Plan',
      goal: '10K',
      currentWeekIndex: 2,
    },
    todayWorkouts: [],
    tomorrowWorkouts: [],
    latestActivityId: 'act-1',
    latestActivityAt: '2026-12-23T08:00:00.000Z',
    todayActivityCount: 0,
    activityEvidence: {
      kind: 'activity_evidence',
      asOf: '2026-12-24T01:00:00.000Z',
      window: { days: 35, since: '2026-11-19T01:00:00.000Z' },
      activities: {
        readyCount: 12,
        latestReadyAt: '2026-12-23T08:00:00.000Z',
        bySource: [],
        processing: [],
      },
    },
    coachState: {
      decisionReadStatus: 'AVAILABLE',
      assessmentReadStatus: 'AVAILABLE',
      decisions: [],
      recentReviews: [],
      athleteState: null,
    },
    pendingInquiry: null,
    activeDecisionId: null,
    highConcern: false,
    weatherImpact: { status: 'unavailable' },
    weatherAttribution: null,
    ...overrides,
  };
}

function makeDraft(
  overrides: Partial<TodaySuggestionDraft> = {},
): TodaySuggestionDraft {
  return {
    headline: 'Dial back today’s threshold block',
    summary:
      'Your recent acute load is high and sleep dipped last night. Swap today’s threshold block for 40 minutes easy aerobic spinning.',
    proactiveSignal: {
      kind: 'OVERLOAD_WARNING',
      suggestedAction: 'Want to adjust today’s session with Coach?',
    },
    recommendation: { kind: 'RECOVER', durationMinutes: 40, intensity: 'EASY' },
    confidence: 'HIGH',
    evidenceCodes: ['RECENT_LOAD', 'RECENT_ACTIVITY'],
    preferredIntent: 'ASK_COACH',
    secondaryIntents: [],
    tags: ['Recovery', 'Load watch'],
    ...overrides,
  };
}

function createHarness(
  options: {
    initialRows?: Array<Record<string, any>>;
    openedGenerationToken?: string | null;
    projection?: TodaySuggestionConstraintProjection;
    projectImpl?: () => Promise<TodaySuggestionConstraintProjection>;
    agentImpl?: () => Promise<any>;
    claimResult?: any;
    allowAiConsent?: boolean;
  } = {},
) {
  const rows = new Map<string, Record<string, any>>();
  for (const row of options.initialRows ?? []) {
    rows.set(`${row.userId}:${row.locale}:${row.date}`, row);
  }
  const upsert = jest.fn(async ({ where, create, update }) => {
    const keyObj = where.ai_today_suggestion_user_locale_date_unique;
    const key = `${keyObj.userId}:${keyObj.locale}:${keyObj.date}`;
    const existing = rows.get(key);
    const next = existing
      ? { ...existing, ...update }
      : { id: 'row-1', ...create };
    rows.set(key, next);
    return next;
  });
  const deleteMany = jest.fn(async () => ({ count: 0 }));
  const findUnique = jest.fn(async ({ where }) => {
    const keyObj = where.ai_today_suggestion_user_locale_date_unique;
    return rows.get(`${keyObj.userId}:${keyObj.locale}:${keyObj.date}`) ?? null;
  });
  const findMany = jest.fn(async ({ where }) =>
    [...rows.values()]
      .filter(
        (r) =>
          (!where?.userId || r.userId === where.userId) &&
          (!where?.locale || r.locale === where.locale),
      )
      .sort((a, b) => String(b.date).localeCompare(String(a.date))),
  );
  const findFirst = jest.fn(async (args) => (await findMany(args))[0] ?? null);

  const prisma = {
    aiTodaySuggestion: {
      findUnique,
      findMany,
      findFirst,
      upsert,
      deleteMany,
    },
  };

  let currentProjection = options.projection ?? makeProjection();
  const projector = {
    resolveAccessState: jest.fn(async ({ allowAi }: { allowAi: boolean }) => ({
      accessState: !allowAi
        ? 'AI_DISABLED'
        : !currentProjection.featureAllowed
          ? 'ACCESS_DENIED'
          : 'ENABLED',
      allowAi,
      featureAllowed: currentProjection.featureAllowed,
      timezone: currentProjection.timezone,
    })),
    project: jest.fn(async () =>
      options.projectImpl ? options.projectImpl() : currentProjection,
    ),
  };

  let runCounter = 0;
  const agent = {
    run: jest.fn(async () => {
      if (options.agentImpl) return options.agentImpl();
      runCounter += 1;
      return {
        draft: makeDraft(),
        provider: 'test',
        model: 'test-model',
        runId: `run-${runCounter}`,
        operationId: `op-${runCounter}`,
        replayed: false,
      };
    }),
  };

  let openedToken = options.openedGenerationToken ?? null;
  const engagement = {
    readOpenedGenerationToken: jest.fn(async () => openedToken),
    rollover: jest.fn(async () => undefined),
  };

  const generations = {
    claim: jest.fn(
      async (scope) =>
        options.claimResult ?? {
          kind: 'ACQUIRED',
          lease: { ...scope, token: 'lease-1', fence: 1 },
        },
    ),
    bind: jest.fn(async () => undefined),
    publish: jest.fn(async (_lease, work) => work(prisma)),
    release: jest.fn(async () => undefined),
  };

  const aiDataConsent = {
    isGranted: jest.fn(async () => options.allowAiConsent ?? true),
  };

  const delivery = new TodaySuggestionDeliveryPolicy(createAiFallbackI18n());
  const service = new TodaySuggestionOrchestratorService(
    prisma as never,
    projector as never,
    agent as never,
    delivery,
    engagement as never,
    generations as never,
    undefined,
    aiDataConsent as never,
  );
  service.activitySyncDebounceMs = 50;
  service.planChangeDebounceMs = 30;

  return {
    service,
    prisma,
    projector,
    agent,
    engagement,
    generations,
    upsert,
    deleteMany,
    rows,
    setProjection: (next: TodaySuggestionConstraintProjection) => {
      currentProjection = next;
    },
    setOpenedToken: (token: string | null) => {
      openedToken = token;
    },
  };
}

describe('TodaySuggestionOrchestratorService (v3 proactive redesign)', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns AI_DISABLED and ACCESS_DENIED cleanly with zero DB writes and zero LLM calls', async () => {
    const h = createHarness({
      projection: makeProjection({
        allowAi: true,
        featureAllowed: false,
        accessState: 'ACCESS_DENIED',
      }),
    });

    const denied = await h.service.get({
      userId: 'user-1',
      locale: 'en',
      allowAi: true,
    });
    expect(denied).toEqual({
      version: 3,
      accessState: 'ACCESS_DENIED',
      refreshState: 'IDLE',
      suggestion: null,
    });

    const disabled = await h.service.get({
      userId: 'user-1',
      locale: 'en',
      allowAi: false,
    });
    expect(disabled).toEqual({
      version: 3,
      accessState: 'AI_DISABLED',
      refreshState: 'IDLE',
      suggestion: null,
    });

    expect(h.upsert).not.toHaveBeenCalled();
    expect(h.agent.run).not.toHaveBeenCalled();
  });

  it('persists only genuine GENERATED suggestions and tracks hasUnreadUpdate via openedGenerationToken', async () => {
    const h = createHarness();

    const first = await h.service.get({
      userId: 'user-1',
      locale: 'en',
      allowAi: true,
    });
    expect(first.version).toBe(3);
    expect(first.accessState).toBe('ENABLED');
    expect(first.refreshState).toBe('IDLE');
    expect(first.suggestion).toMatchObject({
      date: '2026-12-24',
      triggerReason: 'DAY_ROLLOVER',
      hasUnreadUpdate: true,
      headline: 'Dial back today’s threshold block',
      proactiveSignal: {
        kind: 'OVERLOAD_WARNING',
        suggestedAction: 'Want to adjust today’s session with Coach?',
      },
    });
    expect(h.upsert).toHaveBeenCalledTimes(1);
    expect(h.agent.run).toHaveBeenCalledTimes(1);

    // Mark as opened -> subsequent cache hit returns hasUnreadUpdate = false with 0 LLM calls
    h.setOpenedToken(first.suggestion!.generationToken);
    const second = await h.service.get({
      userId: 'user-1',
      locale: 'en',
      allowAi: true,
    });
    expect(second.suggestion?.hasUnreadUpdate).toBe(false);
    expect(h.agent.run).toHaveBeenCalledTimes(1);
  });

  it('never writes fake fallback rows on upstream error and preserves previous valid suggestion via SWR', async () => {
    const h = createHarness();
    const generated = await h.service.get({
      userId: 'user-1',
      locale: 'en',
      allowAi: true,
    });
    expect(generated.suggestion).not.toBeNull();
    expect(h.upsert).toHaveBeenCalledTimes(1);

    // Next day rollover triggers refresh, but upstream LLM fails -> preserve previous valid suggestion under SWR, 0 new DB writes!
    h.setProjection(
      makeProjection({
        date: '2026-12-25',
        whitelistTriggerHash: 'x'.repeat(64),
      }),
    );
    h.agent.run.mockRejectedValueOnce(new Error('upstream 503'));

    const swrError = await h.service.get({
      userId: 'user-1',
      locale: 'en',
      allowAi: true,
    });
    expect(swrError.accessState).toBe('ENABLED');
    expect(swrError.refreshState).toBe('ERROR');
    expect(swrError.suggestion?.generationToken).toBe(
      generated.suggestion!.generationToken,
    );
    expect(swrError.suggestion?.headline).toBe(generated.suggestion!.headline);
    // CRITICAL: zero fallback upsert!
    expect(h.upsert).toHaveBeenCalledTimes(1);
  });

  it('returns suggestion: null + ERROR (never fake TRAIN/RECOVER) when no historical AI suggestion exists and LLM fails', async () => {
    const h = createHarness({
      agentImpl: async () => {
        throw new Error('upstream timeout');
      },
    });
    const res = await h.service.get({
      userId: 'user-1',
      locale: 'en',
      allowAi: true,
    });
    expect(res.accessState).toBe('ENABLED');
    expect(res.refreshState).toBe('ERROR');
    expect(res.suggestion).toBeNull();
    expect(h.upsert).not.toHaveBeenCalled();
  });

  it('never jumps the gun during SYNCING and preserves existing suggestion via SWR', async () => {
    const h = createHarness();
    const first = await h.service.get({
      userId: 'user-1',
      locale: 'en',
      allowAi: true,
    });
    expect(h.agent.run).toHaveBeenCalledTimes(1);

    // New activity is still PROCESSING (isSyncing=true) + trigger hash changed -> return SWR + SYNCING, do NOT run LLM
    h.setProjection(
      makeProjection({
        isSyncing: true,
        whitelistTriggerHash: 's'.repeat(64),
        activityTriggerHash: 'b'.repeat(64),
      }),
    );
    const syncing = await h.service.get({
      userId: 'user-1',
      locale: 'en',
      allowAi: true,
    });
    expect(syncing.refreshState).toBe('SYNCING');
    expect(syncing.suggestion?.generationToken).toBe(
      first.suggestion!.generationToken,
    );
    expect(h.agent.run).toHaveBeenCalledTimes(1);
    expect(h.upsert).toHaveBeenCalledTimes(1);
  });

  it('returns GENERATING + SWR when lease is BUSY and ignores legacy FACT_FALLBACK DB rows', async () => {
    const legacyFallbackRow = {
      id: 'legacy-fallback',
      userId: 'user-1',
      locale: 'en',
      date: '2026-12-24',
      signatureHash: 'w'.repeat(64),
      keyContext: {},
      generationToken: 'legacy-fallback-tok',
      validUntil: new Date('2026-12-24T16:00:00.000Z'),
      generatedAt: new Date('2026-12-24T01:00:00.000Z'),
      tags: [],
      structuredResult: {
        version: 2,
        suggestionId: 'legacy-fallback-tok',
        delivery: {
          state: 'FACT_FALLBACK',
          reasonCode: 'FACTS_CHANGED',
          generatedAt: null,
        },
        headline: 'Activity data is updating',
        summary: 'Fake fallback',
        recommendation: { kind: 'RECOVER' },
        confidence: 'LOW',
        evidence: [],
        primaryIntent: null,
        secondaryIntents: [],
        validUntil: '2026-12-24T16:00:00.000Z',
      },
    };
    const h = createHarness({
      initialRows: [legacyFallbackRow],
      claimResult: {
        kind: 'BUSY',
        retryAt: new Date(Date.now() + 10_000),
      },
    });

    // peekCached must NEVER return legacy FACT_FALLBACK rows
    const peek = await h.service.peekCached({
      userId: 'user-1',
      locale: 'en',
      allowAi: true,
    });
    expect(peek.suggestion).toBeNull();

    // Busy lease returns GENERATING + null (still never exposing legacy fallback)
    const busy = await h.service.get({
      userId: 'user-1',
      locale: 'en',
      allowAi: true,
    });
    expect(busy.accessState).toBe('ENABLED');
    expect(busy.refreshState).toBe('GENERATING');
    expect(busy.suggestion).toBeNull();
    expect(busy.retryAfter).toBeTruthy();
  });

  it('never invalidates cache on weatherImpact changes', async () => {
    const h = createHarness();
    await h.service.get({
      userId: 'user-1',
      locale: 'en',
      allowAi: true,
      location: null,
    });
    expect(h.agent.run).toHaveBeenCalledTimes(1);

    h.setProjection(
      makeProjection({
        weatherImpact: { status: 'available', temperatureC: 24 } as never,
      }),
    );
    const second = await h.service.get({
      userId: 'user-1',
      locale: 'en',
      allowAi: true,
      location: {
        latitude: 31.2,
        longitude: 121.4,
        accuracyMeters: 15,
        capturedAt: '2026-12-24T09:00:00.000Z',
      },
    });
    expect(second.refreshState).toBe('IDLE');
    expect(h.agent.run).toHaveBeenCalledTimes(1);
  });

  it('debounces multi-activity ACTIVITY_READY bursts into one background refresh and cleans up timers onModuleDestroy', async () => {
    jest.useFakeTimers();
    const h = createHarness();
    h.service.activitySyncDebounceMs = 75_000;

    // Emit 3 rapid READY events during a batch sync
    h.service.handleActivityReady(new ActivityReadyEvent('user-1', [101]));
    jest.advanceTimersByTime(20_000);
    h.service.handleActivityReady(new ActivityReadyEvent('user-1', [102]));
    jest.advanceTimersByTime(20_000);
    h.service.handleActivityReady(new ActivityReadyEvent('user-1', [103]));

    // Still inside 75s quiet window -> 0 runs so far
    jest.advanceTimersByTime(74_000);
    expect(h.agent.run).not.toHaveBeenCalled();

    // Quiet window expires -> exactly 1 background generation with triggerReason = ACTIVITY_SYNCED
    await jest.advanceTimersByTimeAsync(1_500);
    expect(h.agent.run).toHaveBeenCalledTimes(1);
    expect(h.agent.run.mock.calls[0][0].triggerReason).toBe('ACTIVITY_SYNCED');

    // Scheduling and destroying cleans up pending timers without firing
    h.service.handleActivityReady(new ActivityReadyEvent('user-1', [104]));
    h.service.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(100_000);
    expect(h.agent.run).toHaveBeenCalledTimes(1);
  });

  it('debounces PLAN_WORKOUTS_CHANGED_EVENT (30s) without ever calling deleteMany', async () => {
    jest.useFakeTimers();
    const h = createHarness();
    h.service.planChangeDebounceMs = 30_000;

    h.service.handlePlanWorkoutsChanged(
      new PlanWorkoutsChangedEvent('user-1', 'plan-1', ['2026-12-24']),
    );
    jest.advanceTimersByTime(10_000);
    h.service.handlePlanWorkoutsChanged(
      new PlanWorkoutsChangedEvent('user-1', 'plan-1', ['2026-12-24']),
    );

    // Must NEVER hard-delete existing suggestions
    expect(h.deleteMany).not.toHaveBeenCalled();
    expect(h.agent.run).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(31_000);
    expect(h.deleteMany).not.toHaveBeenCalled();
    expect(h.agent.run).toHaveBeenCalledTimes(1);
    expect(h.agent.run.mock.calls[0][0].triggerReason).toBe('PLAN_CHANGED');
    h.service.onModuleDestroy();
  });

  it('serves Public Demo read-only from pre-seeded snapshot (with en fallback) and never writes DB or runs LLM', async () => {
    const demoRow = {
      id: 'demo-en',
      userId: 'demo-user',
      locale: 'en',
      date: '2026-12-24',
      signatureHash: 'demo-sig',
      keyContext: {},
      generationToken: 'demo-tok-1',
      validUntil: new Date('2026-12-25T00:00:00.000Z'),
      generatedAt: new Date('2026-12-24T00:00:00.000Z'),
      tags: ['Demo'],
      structuredResult: {
        version: 2,
        suggestionId: 'demo-tok-1',
        delivery: {
          state: 'GENERATED',
          reasonCode: 'GENERATED',
          generatedAt: '2026-12-24T00:00:00.000Z',
        },
        headline: 'Well recovered tempo run',
        summary: 'Run 45 min Z3 tempo as scheduled.',
        recommendation: {
          kind: 'TRAIN',
          durationMinutes: 45,
          intensity: 'MODERATE',
        },
        confidence: 'HIGH',
        evidence: [],
        primaryIntent: {
          type: 'ASK_COACH',
          label: 'Ask Trainingload AI',
          starterCode: 'today-suggestion',
        },
        secondaryIntents: [],
        validUntil: '2026-12-25T00:00:00.000Z',
      },
    };
    const h = createHarness({ initialRows: [demoRow] });

    const peekZh = await h.service.peekCached({
      userId: 'demo-user',
      locale: 'zh',
      allowAi: true,
      publicDemo: true,
    });
    expect(peekZh.accessState).toBe('ENABLED');
    expect(peekZh.refreshState).toBe('IDLE');
    expect(peekZh.suggestion?.headline).toBe('Well recovered tempo run');
    expect(peekZh.suggestion?.hasUnreadUpdate).toBe(false);

    const getEmpty = await h.service.get({
      userId: 'missing-demo',
      locale: 'en',
      allowAi: true,
      publicDemo: true,
    });
    expect(getEmpty).toEqual({
      version: 3,
      accessState: 'ENABLED',
      refreshState: 'IDLE',
      suggestion: null,
    });
    expect(h.upsert).not.toHaveBeenCalled();
    expect(h.agent.run).not.toHaveBeenCalled();
  });
});
