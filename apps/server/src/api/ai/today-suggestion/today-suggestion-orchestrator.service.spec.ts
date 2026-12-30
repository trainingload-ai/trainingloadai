jest.mock('@thallesp/nestjs-better-auth', () => ({
  AuthService: class AuthService {},
  Session: () => () => undefined,
}));
jest.mock('@/oauth/oauth-hybrid-auth.guard', () => ({
  OAuthHybridAuthGuard: class OAuthHybridAuthGuard {},
}));

import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ActivityReadyEvent } from '@/analyze/activity-ready.events';
import { PlanWorkoutsChangedEvent } from '@/api/plan/events/plan.events';
import { AiController } from '../ai.controller';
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
    openedDate?: string | null;
    openedSignatureHash?: string | null;
    sessionLang?: string | null;
    aiState?: string;
    omitAiDataConsent?: boolean;
    projection?: TodaySuggestionConstraintProjection;
    projectImpl?: () => Promise<TodaySuggestionConstraintProjection>;
    agentImpl?: () => Promise<any>;
    claimResult?: any;
    allowAiConsent?: boolean;
    weatherContext?: { getTodayWeatherContext: jest.Mock };
    userLocationContext?: {
      upsertFromClient: jest.Mock;
      getActiveLocation: jest.Mock;
    };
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
  const findFirstSession = jest.fn(async () =>
    options.sessionLang ? { lang: options.sessionLang } : null,
  );

  const prisma = {
    aiTodaySuggestion: {
      findUnique,
      findMany,
      findFirst,
      upsert,
      deleteMany,
    },
    aiCoachSession: {
      findFirst: findFirstSession,
    },
  };

  let currentProjection = options.projection ?? makeProjection();
  const projector = {
    resolveAccessState: jest.fn(async ({ allowAi }: { allowAi: boolean }) => {
      const resolvedAiState = options.aiState ?? currentProjection.aiState;
      const aiNotConfigured = [
        'not_configured',
        'disabled',
        'misconfigured',
      ].includes(resolvedAiState ?? '');
      return {
        accessState: !allowAi
          ? 'AI_DISABLED'
          : !currentProjection.featureAllowed
            ? 'ACCESS_DENIED'
            : aiNotConfigured
              ? 'AI_NOT_CONFIGURED'
              : 'ENABLED',
        allowAi,
        featureAllowed: currentProjection.featureAllowed,
        timezone: currentProjection.timezone,
        aiState: resolvedAiState,
      };
    }),
    project: jest.fn(async () =>
      options.projectImpl ? options.projectImpl() : currentProjection,
    ),
  };

  let runCounter = 0;
  const agent = {
    run: jest.fn(async (_input: { triggerReason: string }) => {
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
  const openedDate = options.openedDate ?? null;
  const openedSignatureHash = options.openedSignatureHash ?? null;
  const engagement = {
    readOpenedGenerationToken: jest.fn(async () => openedToken),
    readOpenedState: jest.fn(async () => ({
      openedGenerationToken: openedToken,
      openedDate,
      openedSignatureHash,
      openedAt: openedToken ? new Date('2026-12-24T01:00:00.000Z') : null,
    })),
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

  const aiDataConsent = options.omitAiDataConsent
    ? undefined
    : {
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
    options.weatherContext as never,
    options.userLocationContext as never,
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
    const h = createHarness({ sessionLang: 'en' });
    h.service.activitySyncDebounceMs = 75_000;

    // Emit 3 rapid READY events during a batch sync
    const now = new Date();
    h.service.handleActivityReady(new ActivityReadyEvent('user-1', [101], now));
    jest.advanceTimersByTime(20_000);
    h.service.handleActivityReady(new ActivityReadyEvent('user-1', [102], now));
    jest.advanceTimersByTime(20_000);
    h.service.handleActivityReady(new ActivityReadyEvent('user-1', [103], now));

    // Still inside 75s quiet window -> 0 runs so far
    jest.advanceTimersByTime(74_000);
    expect(h.agent.run).not.toHaveBeenCalled();

    // Quiet window expires -> exactly 1 background generation with triggerReason = ACTIVITY_SYNCED
    await jest.advanceTimersByTimeAsync(1_500);
    expect(h.agent.run).toHaveBeenCalledTimes(1);
    expect(h.agent.run.mock.calls[0][0].triggerReason).toBe('ACTIVITY_SYNCED');

    // Scheduling and destroying cleans up pending timers without firing or rescheduling
    h.service.handleActivityReady(new ActivityReadyEvent('user-1', [104], now));
    h.service.onModuleDestroy();
    h.service.handleActivityReady(new ActivityReadyEvent('user-1', [105], now));
    await jest.advanceTimersByTimeAsync(100_000);
    expect(h.agent.run).toHaveBeenCalledTimes(1);
  });

  it('debounces PLAN_WORKOUTS_CHANGED_EVENT (30s) without ever calling deleteMany', async () => {
    jest.useFakeTimers();
    const h = createHarness({ sessionLang: 'en' });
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

  it('ignores historical ACTIVITY_READY events older than 35 days, fails closed without AiDataConsentService, and skips when user locale is unknown', async () => {
    jest.useFakeTimers();
    const hHistorical = createHarness({ sessionLang: 'en' });
    hHistorical.service.activitySyncDebounceMs = 1_000;
    hHistorical.service.handleActivityReady(
      new ActivityReadyEvent(
        'user-1',
        [999],
        new Date(Date.now() - 40 * 86_400_000),
      ),
    );
    await jest.advanceTimersByTimeAsync(5_000);
    expect(hHistorical.agent.run).not.toHaveBeenCalled();
    hHistorical.service.onModuleDestroy();

    const hNoConsentSvc = createHarness({
      sessionLang: 'en',
      omitAiDataConsent: true,
    });
    hNoConsentSvc.service.planChangeDebounceMs = 1_000;
    hNoConsentSvc.service.handlePlanWorkoutsChanged(
      new PlanWorkoutsChangedEvent('user-1', 'plan-1', ['2026-12-24']),
    );
    await jest.advanceTimersByTimeAsync(5_000);
    expect(hNoConsentSvc.agent.run).not.toHaveBeenCalled();
    hNoConsentSvc.service.onModuleDestroy();

    const hNoLocale = createHarness();
    hNoLocale.service.planChangeDebounceMs = 1_000;
    hNoLocale.service.handlePlanWorkoutsChanged(
      new PlanWorkoutsChangedEvent('user-1', 'plan-1', ['2026-12-24']),
    );
    await jest.advanceTimersByTimeAsync(5_000);
    expect(hNoLocale.agent.run).not.toHaveBeenCalled();
    hNoLocale.service.onModuleDestroy();
  });

  it('preserves existing suggestion under ERROR + SWR when pendingCalendarDraftReadStatus is UNAVAILABLE', async () => {
    const h = createHarness();
    const initial = await h.service.get({
      userId: 'user-1',
      locale: 'en',
      allowAi: true,
    });
    expect(h.agent.run).toHaveBeenCalledTimes(1);

    h.setProjection(
      makeProjection({
        whitelistTriggerHash: 'd'.repeat(64),
        planTriggerHash: 'd'.repeat(64),
        pendingCalendarDraftReadStatus: 'UNAVAILABLE',
      }),
    );
    const degraded = await h.service.get({
      userId: 'user-1',
      locale: 'en',
      allowAi: true,
    });
    expect(degraded.accessState).toBe('ENABLED');
    expect(degraded.refreshState).toBe('ERROR');
    expect(degraded.suggestion?.generationToken).toBe(
      initial.suggestion!.generationToken,
    );
    expect(h.agent.run).toHaveBeenCalledTimes(1);
    expect(h.upsert).toHaveBeenCalledTimes(1);
  });

  it('returns AI_NOT_CONFIGURED (0 DB writes, 0 LLM runs) when runtime AI is unconfigured, maps V2 compat cleanly, and immediately generates once configured', async () => {
    let aiState: 'disabled' | 'enabled' = 'disabled';
    const h = createHarness({ aiState });
    h.projector.resolveAccessState.mockImplementation(
      async ({ allowAi }: { allowAi: boolean }) => ({
        accessState: !allowAi
          ? 'AI_DISABLED'
          : aiState === 'disabled'
            ? 'AI_NOT_CONFIGURED'
            : 'ENABLED',
        allowAi,
        featureAllowed: true,
        timezone: 'Asia/Shanghai',
        aiState,
      }),
    );

    const peek = await h.service.peekCached({
      userId: 'user-1',
      locale: 'zh',
      allowAi: true,
    });
    expect(peek).toEqual({
      version: 3,
      accessState: 'AI_NOT_CONFIGURED',
      refreshState: 'IDLE',
      suggestion: null,
    });

    const live = await h.service.get({
      userId: 'user-1',
      locale: 'zh',
      allowAi: true,
    });
    expect(live).toEqual({
      version: 3,
      accessState: 'AI_NOT_CONFIGURED',
      refreshState: 'IDLE',
      suggestion: null,
    });
    expect(h.agent.run).not.toHaveBeenCalled();
    expect(h.upsert).not.toHaveBeenCalled();

    const v2Compat = h.service.toContractV2(live, { locale: 'zh' });
    expect(v2Compat.delivery.state).toBe('AI_UNAVAILABLE');
    expect(v2Compat.delivery.reasonCode).toBe('AI_NOT_CONFIGURED');

    // Once user configures AI Key, next request immediately hits ENABLED and generates
    aiState = 'enabled';
    h.setProjection(
      makeProjection({ aiState: 'enabled', accessState: 'ENABLED' }),
    );
    const configured = await h.service.get({
      userId: 'user-1',
      locale: 'zh',
      allowAi: true,
    });
    expect(configured.accessState).toBe('ENABLED');
    expect(configured.refreshState).toBe('IDLE');
    expect(configured.suggestion).not.toBeNull();
    expect(h.agent.run).toHaveBeenCalledTimes(1);
    expect(h.upsert).toHaveBeenCalledTimes(1);
  });

  it('marks cross-locale sibling with matching (date, signatureHash) as already read', async () => {
    const h = createHarness({
      openedGenerationToken: 'tok-zh',
      openedDate: '2026-12-24',
      openedSignatureHash: 'w'.repeat(64),
    });
    const enResult = await h.service.get({
      userId: 'user-1',
      locale: 'en',
      allowAi: true,
    });
    expect(enResult.suggestion?.generationToken).not.toBe('tok-zh');
    expect(enResult.suggestion?.hasUnreadUpdate).toBe(false);
  });

  it('negotiates contractVersion=2 (default legacy compatible read-only) vs contractVersion=3 on POST /ai/today-suggestion (including cachedOnly: true) and exposes no GET /ai/today-suggestion route', async () => {
    const h = createHarness();
    const peekSpy = jest.spyOn(h.service, 'peekCached');
    const getSpy = jest.spyOn(h.service, 'get');
    const controller = Object.assign(Object.create(AiController.prototype), {
      aiDataConsent: { isGranted: jest.fn(async () => true) },
      todaySuggestion: h.service,
    }) as AiController;

    // Route metadata guard: no GET /ai/today-suggestion route, POST /ai/today-suggestion exists,
    // and private helper resolveTodaySuggestionContractVersion has zero route decorators.
    const proto = AiController.prototype as unknown as Record<string, unknown>;
    for (const key of Object.getOwnPropertyNames(proto)) {
      const fn = proto[key];
      if (typeof fn !== 'function') continue;
      const routePath = Reflect.getMetadata(PATH_METADATA, fn);
      const routeMethod = Reflect.getMetadata(METHOD_METADATA, fn);
      if (routePath === 'today-suggestion') {
        expect(routeMethod).toBe(RequestMethod.POST);
        expect(key).toBe('postTodaySuggestion');
      }
    }
    expect(
      Reflect.getMetadata(
        PATH_METADATA,
        proto.resolveTodaySuggestionContractVersion as object,
      ),
    ).toBeUndefined();
    expect(
      Reflect.getMetadata(
        METHOD_METADATA,
        proto.resolveTodaySuggestionContractVersion as object,
      ),
    ).toBeUndefined();
    expect('getTodaySuggestion' in proto).toBe(false);

    // cachedOnly: true on cold cache calls peekCached() ONLY and NEVER calls get() / LLM
    const coldV3 = (await controller.postTodaySuggestion(
      'user-1',
      null,
      { locale: 'en', timezone: 'UTC', cachedOnly: true, contractVersion: 3 },
      undefined,
    )) as any;
    expect(coldV3).toEqual({
      version: 3,
      accessState: 'ENABLED',
      refreshState: 'IDLE',
      suggestion: null,
    });
    expect(peekSpy).toHaveBeenCalledTimes(1);
    expect(getSpy).not.toHaveBeenCalled();
    expect(h.agent.run).not.toHaveBeenCalled();

    const coldV2Explicit = (await controller.postTodaySuggestion(
      'user-1',
      null,
      { locale: 'en', timezone: 'UTC', cachedOnly: true, contractVersion: 2 },
      undefined,
    )) as any;
    expect(coldV2Explicit.version).toBe(2);
    expect(coldV2Explicit.delivery.state).toBe('AI_UNAVAILABLE');
    expect(coldV2Explicit.recommendation.kind).not.toBe('TRAIN');
    expect(peekSpy).toHaveBeenCalledTimes(2);
    expect(getSpy).not.toHaveBeenCalled();

    const coldV2Default = (await controller.postTodaySuggestion(
      'user-1',
      null,
      { locale: 'en', timezone: 'UTC', cachedOnly: true },
      undefined,
    )) as any;
    expect(coldV2Default.version).toBe(2);
    expect(coldV2Default.delivery.state).toBe('AI_UNAVAILABLE');
    expect(peekSpy).toHaveBeenCalledTimes(3);
    expect(getSpy).not.toHaveBeenCalled();
    expect(h.agent.run).not.toHaveBeenCalled();

    // Regular POST (default contractVersion=2) generates once and returns legacy TodaySuggestionV2
    const v2Default = (await controller.postTodaySuggestion(
      'user-1',
      null,
      { locale: 'en', timezone: 'UTC' },
      undefined,
    )) as any;
    expect(v2Default.version).toBe(2);
    expect(v2Default.suggestionId).toBeTruthy();
    expect(v2Default.delivery.state).toBe('GENERATED');
    expect(v2Default.headline).toBe('Dial back today’s threshold block');
    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(h.agent.run).toHaveBeenCalledTimes(1);

    // cachedOnly: true on warm cache returns cached suggestion in both V3 and V2 without calling get()
    const warmV3 = (await controller.postTodaySuggestion(
      'user-1',
      null,
      { locale: 'en', timezone: 'UTC', cachedOnly: true, contractVersion: 3 },
      undefined,
    )) as any;
    expect(warmV3.version).toBe(3);
    expect(warmV3.accessState).toBe('ENABLED');
    expect(warmV3.refreshState).toBe('IDLE');
    expect(warmV3.suggestion.generationToken).toBe(v2Default.suggestionId);
    expect(getSpy).toHaveBeenCalledTimes(1);

    const warmV2 = (await controller.postTodaySuggestion(
      'user-1',
      null,
      { locale: 'en', timezone: 'UTC', cachedOnly: true },
      undefined,
    )) as any;
    expect(warmV2.version).toBe(2);
    expect(warmV2.delivery.state).toBe('CACHED');
    expect(warmV2.suggestionId).toBe(v2Default.suggestionId);
    expect(getSpy).toHaveBeenCalledTimes(1);

    // Regular POST with explicit contractVersion=3 returns V3 envelope
    const v3Explicit = (await controller.postTodaySuggestion(
      'user-1',
      null,
      { locale: 'en', timezone: 'UTC', contractVersion: 3 },
      undefined,
    )) as any;
    expect(v3Explicit.version).toBe(3);
    expect(v3Explicit.accessState).toBe('ENABLED');
    expect(v3Explicit.refreshState).toBe('IDLE');
    expect(v3Explicit.suggestion.generationToken).toBe(v2Default.suggestionId);

    // ACCESS_DENIED under default contractVersion=2 maps to safe non-TRAIN AI_UNAVAILABLE without DB writes
    h.setProjection(
      makeProjection({
        featureAllowed: false,
        accessState: 'ACCESS_DENIED',
      }),
    );
    const v2Denied = (await controller.postTodaySuggestion(
      'user-1',
      null,
      { locale: 'en', timezone: 'UTC' },
      undefined,
    )) as any;
    expect(v2Denied.version).toBe(2);
    expect(v2Denied.delivery.state).toBe('AI_UNAVAILABLE');
    expect(v2Denied.delivery.reasonCode).toBe('ACCESS_DENIED');
    expect(v2Denied.recommendation.kind).not.toBe('TRAIN');
    expect(v2Denied.primaryIntent).toBeNull();
    expect(h.upsert).toHaveBeenCalledTimes(1);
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

  it('spends zero WeatherKit quota on cache hit while silently persisting body.location', async () => {
    const cachedRow = {
      id: 'row-cached',
      userId: 'user-1',
      locale: 'en',
      date: '2026-12-24',
      signatureHash: 'w'.repeat(64),
      constraintHash: 'c'.repeat(64),
      keyContext: {
        whitelistTriggerHash: 'w'.repeat(64),
        triggerReason: 'DAY_ROLLOVER',
      },
      generationToken: 'tok-cached',
      triggerReason: 'DAY_ROLLOVER',
      validUntil: new Date('2026-12-24T16:00:00.000Z'),
      generatedAt: new Date('2026-12-24T01:00:00.000Z'),
      tags: ['Recovery'],
      structuredResult: {
        version: 3,
        generationToken: 'tok-cached',
        date: '2026-12-24',
        triggerReason: 'DAY_ROLLOVER',
        generatedAt: '2026-12-24T01:00:00.000Z',
        hasUnreadUpdate: false,
        headline: 'Cached brief',
        summary: 'Stay steady with your planned aerobic ride.',
        recommendation: {
          kind: 'TRAIN',
          durationMinutes: 45,
          intensity: 'EASY',
        },
        confidence: 'HIGH',
        evidenceCodes: [],
        primaryIntent: {
          type: 'ASK_COACH',
          label: 'Ask Trainingload AI',
          starterCode: 'today-suggestion',
        },
        tags: ['Recovery'],
      },
    };
    const weatherContext = {
      getTodayWeatherContext: jest.fn(async () => ({
        impact: { status: 'available' },
        attribution: { serviceName: 'Apple Weather', modified: true as const },
      })),
    };
    const userLocationContext = {
      upsertFromClient: jest.fn(async () => ({
        ok: true as const,
        status: 'UPDATED' as const,
        observedAt: new Date().toISOString(),
      })),
      getActiveLocation: jest.fn(async () => null),
    };
    const h = createHarness({
      initialRows: [cachedRow],
      weatherContext,
      userLocationContext,
    });
    const clientLoc = {
      latitude: 31.23,
      longitude: 121.47,
      accuracyMeters: 200,
      capturedAt: new Date().toISOString(),
    };

    const res = await h.service.get({
      userId: 'user-1',
      locale: 'en',
      timezone: 'Asia/Shanghai',
      location: clientLoc,
      allowAi: true,
    });

    expect(res.suggestion?.headline).toBe('Cached brief');
    expect(userLocationContext.upsertFromClient).toHaveBeenCalledTimes(1);
    expect(weatherContext.getTodayWeatherContext).not.toHaveBeenCalled();
    expect(userLocationContext.getActiveLocation).not.toHaveBeenCalled();
    expect(h.agent.run).not.toHaveBeenCalled();
  });

  it('fetches weather on cache miss for T1/T2/T3 using persisted location when request location is absent', async () => {
    const weatherImpact = {
      status: 'available' as const,
      windowBasis: 'REMAINING_DAY_UP_TO_8H' as const,
      conditionFamily: 'RAIN' as const,
      thermalDirection: 'NEUTRAL' as const,
      thermalImpact: 'LOW' as const,
      precipitationRisk: 'HIGH' as const,
      windImpact: 'LOW' as const,
      uvRisk: 'LOW' as const,
      overallImpact: 'HIGH' as const,
      confidence: 'MEDIUM' as const,
      algorithmVersion: 'today-weather-impact-v1' as const,
    };
    const weatherAttribution = {
      serviceName: 'Apple Weather',
      modified: true as const,
      legalPageUrl: 'https://weatherkit.apple.com/legal-attribution.html',
    };
    const persistedObservedAt = new Date(Date.now() - 2 * 3_600_000);
    const weatherContext = {
      getTodayWeatherContext: jest.fn(async () => ({
        impact: weatherImpact,
        attribution: weatherAttribution,
      })),
    };
    const userLocationContext = {
      upsertFromClient: jest.fn(),
      getActiveLocation: jest.fn(async () => ({
        latitude: 31.23,
        longitude: 121.47,
        source: 'ACTIVITY',
        observedAt: persistedObservedAt,
        capturedAt: persistedObservedAt.toISOString(),
        accuracyMeters: null,
      })),
    };
    const h = createHarness({
      sessionLang: 'en',
      weatherContext,
      userLocationContext,
    });

    // T2 background refresh triggered by ACTIVITY_READY_EVENT has no request location
    h.service.handleActivityReady(
      new ActivityReadyEvent('user-1', [101], new Date()),
    );
    await new Promise((resolve) => setTimeout(resolve, 120));

    expect(userLocationContext.getActiveLocation).toHaveBeenCalledTimes(1);
    expect(weatherContext.getTodayWeatherContext).toHaveBeenCalledTimes(1);
    expect(weatherContext.getTodayWeatherContext).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        timezone: 'Asia/Shanghai',
        location: expect.objectContaining({
          latitude: 31.23,
          longitude: 121.47,
          source: 'ACTIVITY',
          persisted: true,
        }),
      }),
    );
    expect(h.agent.run).toHaveBeenCalledWith(
      expect.objectContaining({
        projection: expect.objectContaining({
          weatherImpact,
          weatherAttribution,
          lightContext: expect.objectContaining({
            weather: weatherImpact,
          }),
        }),
      }),
    );
    const stored = [...h.rows.values()][0];
    expect(stored?.keyContext?.weatherAttribution).toEqual(weatherAttribution);

    // T3 background refresh triggered by PLAN_WORKOUTS_CHANGED_EVENT also fetches weather from persisted location
    h.setProjection(makeProjection({ whitelistTriggerHash: 'z'.repeat(64) }));
    h.service.handlePlanWorkoutsChanged(
      new PlanWorkoutsChangedEvent('user-1', 'plan-1', ['w-1'], 'updated'),
    );
    await new Promise((resolve) => setTimeout(resolve, 90));
    expect(userLocationContext.getActiveLocation).toHaveBeenCalledTimes(2);
    expect(weatherContext.getTodayWeatherContext).toHaveBeenCalledTimes(2);

    // T1 foreground day-rollover with fresh request location prefers request location over persisted lookup
    const freshLoc = {
      latitude: 39.9,
      longitude: 116.41,
      accuracyMeters: 150,
      capturedAt: new Date().toISOString(),
    };
    h.setProjection(
      makeProjection({
        date: '2026-12-25',
        whitelistTriggerHash: 'y'.repeat(64),
      }),
    );
    await h.service.get({
      userId: 'user-1',
      locale: 'en',
      timezone: 'Asia/Shanghai',
      location: freshLoc,
      allowAi: true,
    });
    expect(userLocationContext.upsertFromClient).toHaveBeenCalledTimes(1);
    expect(userLocationContext.getActiveLocation).toHaveBeenCalledTimes(2);
    expect(weatherContext.getTodayWeatherContext).toHaveBeenCalledTimes(3);
    expect(weatherContext.getTodayWeatherContext).toHaveBeenLastCalledWith(
      expect.objectContaining({
        location: expect.objectContaining({
          latitude: 39.9,
          longitude: 116.41,
          source: 'CLIENT',
          persisted: false,
        }),
      }),
    );
    h.service.onModuleDestroy();
  });

  it('skips weather lookup while activities are still syncing', async () => {
    const weatherContext = {
      getTodayWeatherContext: jest.fn(),
    };
    const userLocationContext = {
      upsertFromClient: jest.fn(),
      getActiveLocation: jest.fn(),
    };
    const h = createHarness({
      projection: makeProjection({ isSyncing: true }),
      weatherContext,
      userLocationContext,
    });

    const res = await h.service.get({
      userId: 'user-1',
      locale: 'en',
      allowAi: true,
    });

    expect(res.refreshState).toBe('SYNCING');
    expect(weatherContext.getTodayWeatherContext).not.toHaveBeenCalled();
    expect(userLocationContext.getActiveLocation).not.toHaveBeenCalled();
  });

  it('short-circuits AI_NOT_CONFIGURED before WeatherContextService, UserLocationContextService, projection, or DB writes', async () => {
    const weatherContext = {
      getTodayWeatherContext: jest.fn(),
    };
    const userLocationContext = {
      upsertFromClient: jest.fn(),
      getActiveLocation: jest.fn(),
    };
    const h = createHarness({
      aiState: 'not_configured',
      projection: makeProjection({
        aiState: 'not_configured',
        accessState: 'AI_NOT_CONFIGURED',
      }),
      weatherContext,
      userLocationContext,
    });

    const getRes = await h.service.get({
      userId: 'user-1',
      locale: 'zh',
      timezone: 'Asia/Shanghai',
      location: {
        latitude: 31.23,
        longitude: 121.47,
        accuracyMeters: 200,
        capturedAt: new Date().toISOString(),
      },
      allowAi: true,
    });
    expect(getRes).toEqual({
      version: 3,
      accessState: 'AI_NOT_CONFIGURED',
      refreshState: 'IDLE',
      suggestion: null,
    });

    const peekRes = await h.service.peekCached({
      userId: 'user-1',
      locale: 'zh',
      timezone: 'Asia/Shanghai',
      allowAi: true,
    });
    expect(peekRes).toEqual({
      version: 3,
      accessState: 'AI_NOT_CONFIGURED',
      refreshState: 'IDLE',
      suggestion: null,
    });

    expect(weatherContext.getTodayWeatherContext).not.toHaveBeenCalled();
    expect(userLocationContext.upsertFromClient).not.toHaveBeenCalled();
    expect(userLocationContext.getActiveLocation).not.toHaveBeenCalled();
    expect(h.projector.project).not.toHaveBeenCalled();
    expect(h.agent.run).not.toHaveBeenCalled();
    expect(h.upsert).not.toHaveBeenCalled();
  });
});
