import { createAiFallbackI18n } from '../spec/ai-fallback-i18n.test-util';
import { uncontendedGeneration } from './testing/generation.fixture';
import { TodaySuggestionDeliveryPolicy } from './today-suggestion-delivery-policy';
import { TodaySuggestionOrchestratorService } from './today-suggestion-orchestrator.service';
import type { TodaySuggestionConstraintProjection } from './today-suggestion.types';

describe('TodaySuggestionOrchestratorService', () => {
  it('uses local time only as a late-day decision signal', () => {
    const service = new TodaySuggestionOrchestratorService(
      {} as never,
      {} as never,
      {} as never,
      new TodaySuggestionDeliveryPolicy(createAiFallbackI18n()),
      {} as never,
      {} as never,
    );
    const draft = (
      service as unknown as {
        factFallback: (projection: TodaySuggestionConstraintProjection) => {
          headline: string;
          summary: string;
          preferredIntent: string;
          secondaryIntents: string[];
        };
      }
    ).factFallback({
      locale: 'zh',
      localTime: '23:13',
      tomorrowWorkouts: [],
      todayWorkouts: [],
      activePlan: null,
      pendingInquiry: null,
      constraints: [],
    } as TodaySuggestionConstraintProjection);

    expect(draft.headline).toBe('暂无近期训练记录');
    expect(draft.summary).toContain('暂不据此推断你停止了训练');
    expect(draft.summary).not.toContain('23:13');
    expect(draft.summary).not.toContain('20:00');
    expect(draft.preferredIntent).toBe('ASK_COACH');
    expect(draft.secondaryIntents).toEqual([]);
  });

  it.each([
    ['TODAY_DAY_MARKER_SICK', '生病期间以休养恢复为主'],
    ['TODAY_DAY_MARKER_INJURED', '受伤期间优先保护与恢复'],
    ['TODAY_DAY_MARKER_REST', '今天按日历标记好好休息'],
    ['TODAY_DAY_MARKER_VACATION', '休假期间轻松放松'],
  ] as const)(
    'serves a conservative REST fallback when today has %s marker',
    (constraint, expectedHeadline) => {
      const service = new TodaySuggestionOrchestratorService(
        {} as never,
        {} as never,
        {} as never,
        new TodaySuggestionDeliveryPolicy(createAiFallbackI18n()),
        {} as never,
        {} as never,
      );
      const draft = (
        service as unknown as {
          factFallback: (projection: TodaySuggestionConstraintProjection) => {
            headline: string;
            recommendation: { kind: string };
            evidenceCodes: string[];
            preferredIntent: string;
            secondaryIntents: string[];
          };
        }
      ).factFallback({
        locale: 'zh',
        localTime: '10:00',
        tomorrowWorkouts: [],
        todayWorkouts: [],
        activePlan: null,
        pendingInquiry: null,
        constraints: [constraint],
      } as unknown as TodaySuggestionConstraintProjection);

      expect(draft.headline).toBe(expectedHeadline);
      expect(draft.recommendation.kind).toBe('REST');
      expect(draft.evidenceCodes).toEqual([constraint]);
      expect(draft.preferredIntent).toBe('ASK_COACH');
      expect(draft.secondaryIntents).toEqual([]);
    },
  );

  it.each([
    [undefined, 'Keep today conservative'],
    ['zh', '今天先保持保守安排'],
    ['zh-hant', '今天先保持保守安排'],
    ['ja', '今日は余裕を持った計画に'],
    ['de', 'Heute vorsichtig planen'],
    ['pt-BR', 'Adote um plano conservador hoje'],
  ])('serves the localized high-concern fallback for %s', async (locale, headline) => {
    const prisma = {
      $transaction: async (work) => work(prisma),
      aiTodaySuggestion: {
        findUnique: async () => null,
        upsert: async ({ create }) => ({ id: 'suggestion-1', ...create }),
      },
    };
    const projection = {
      userId: 'user-1',
      locale,
      date: '2026-10-28',
      timezone: 'UTC',
      edition: 'self-host',
      allowAi: false,
      featureAllowed: true,
      factHash: 'facts',
      constraintHash: 'constraints',
      continuityHash: 'continuity',
      validUntil: new Date(Date.now() + 60 * 60_000),
      constraints: [],
      lightContext: {},
      todayWorkouts: [],
      tomorrowWorkouts: [],
      activityEvidence: {},
      coachState: { athleteState: null, decisions: [] },
      highConcern: true,
      weatherImpact: { status: 'unavailable' },
    } as TodaySuggestionConstraintProjection;
    const service = new TodaySuggestionOrchestratorService(
      prisma as never,
      { project: async () => projection } as never,
      {} as never,
      new TodaySuggestionDeliveryPolicy(createAiFallbackI18n()),
      { rollover: async () => ({}) } as never,
      uncontendedGeneration(prisma),
    );
    const advice = await service.get({
      userId: projection.userId,
      locale: locale ?? 'en',
      allowAi: false,
    });

    expect(advice).toMatchObject({
      headline,
      recommendation: { kind: 'REST' },
      delivery: { reasonCode: 'AI_DISABLED' },
      primaryIntent: null,
      secondaryIntents: [],
    });
  });

  it('serializes identical requests into one Agent run and one generation', async () => {
    let stored: Record<string, any> | null = null;
    const prisma = {
      $transaction: jest.fn(async (fn) => fn(prisma)),
      aiTodaySuggestion: {
        findUnique: jest.fn(async () => stored),
        update: jest.fn(async ({ data }) => {
          stored = { ...(stored ?? {}), ...data };
          return stored;
        }),
        upsert: jest.fn(async ({ create, update }) => {
          stored = {
            id: 'suggestion-1',
            ...(stored ?? {}),
            ...(stored ? update : create),
            tags: (stored ? update : create).tags,
          };
          return stored;
        }),
      },
    };
    const projection = {
      userId: 'user-1',
      locale: 'en',
      date: '2026-10-28',
      timezone: 'Asia/Shanghai',
      edition: 'self-host',
      allowAi: true,
      featureAllowed: true,
      factHash: 'f'.repeat(64),
      constraintHash: 'c'.repeat(64),
      continuityHash: 'd'.repeat(64),
      validUntil: new Date(Date.now() + 60 * 60_000),
      constraints: ['NO_ACTIVE_PLAN'],
      requiredToolNames: [],
      lightContext: {},
      activePlan: null,
      todayWorkouts: [],
      tomorrowWorkouts: [],
      latestActivityId: null,
      latestActivityAt: null,
      activityEvidence: {},
      coachState: { athleteState: null, decisions: [] },
      pendingInquiry: null,
      activeDecisionId: null,
      highConcern: false,
      weatherImpact: { status: 'unavailable' },
      weatherAttribution: null,
    } as TodaySuggestionConstraintProjection;
    const projector = { project: jest.fn(async () => projection) };
    const agent = {
      run: jest.fn(async () => ({
        draft: {
          headline: 'Import your first activity',
          summary:
            'Add training data so the coach can assess your current state.',
          recommendation: { kind: 'SYNC_DATA' },
          confidence: 'LOW',
          evidenceCodes: ['NO_ACTIVE_PLAN'],
          preferredIntent: 'ASK_COACH',
          secondaryIntents: [],
          tags: ['More data needed'],
        },
        provider: 'test',
        model: 'test-model',
        runId: 'run-1',
        operationId: 'operation-1',
        replayed: false,
      })),
    };
    const engagement = {
      rollover: jest.fn(async () => ({})),
    };
    const service = new TodaySuggestionOrchestratorService(
      prisma as never,
      projector as never,
      agent as never,
      new TodaySuggestionDeliveryPolicy(createAiFallbackI18n()),
      engagement as never,
      uncontendedGeneration(prisma),
    );

    const [first, second] = await Promise.all([
      service.get({ userId: 'user-1', locale: 'en', allowAi: true }),
      service.get({ userId: 'user-1', locale: 'en', allowAi: true }),
    ]);

    expect(agent.run).toHaveBeenCalledTimes(1);
    expect(first.suggestionId).toBe(second.suggestionId);
    expect(first.delivery.state).toBe('GENERATED');
    expect(second.delivery.state).toBe('CACHED');
    expect(second.headline).toBe('Import your first activity');
    expect(first.primaryIntent).toEqual({
      type: 'ASK_COACH',
      label: 'Ask Trainingload AI',
      starterCode: 'today-suggestion',
    });
    expect(first.secondaryIntents).toEqual([]);
    expect(prisma.aiTodaySuggestion.upsert).toHaveBeenCalledTimes(1);
    expect(stored?.keyContext).toMatchObject({ timezone: 'Asia/Shanghai' });
  });

  it('delivers pure text guidance with a single ASK_COACH action without generating workouts', async () => {
    let stored: Record<string, any> | null = null;
    const prisma = {
      $transaction: jest.fn(async (fn) => fn(prisma)),
      aiTodaySuggestion: {
        findUnique: jest.fn(async () => null),
        update: jest.fn(),
        upsert: jest.fn(async ({ create }) => {
          stored = { id: 'suggestion-1', ...create };
          return stored;
        }),
      },
    };
    const projection = {
      userId: 'user-1',
      locale: 'zh',
      date: '2026-10-29',
      timezone: 'Asia/Shanghai',
      edition: 'cloud',
      allowAi: true,
      featureAllowed: true,
      factHash: 'f'.repeat(64),
      constraintHash: 'c'.repeat(64),
      continuityHash: 'd'.repeat(64),
      validUntil: new Date(Date.now() + 60 * 60_000),
      localTime: '10:00',
      minutesUntilDayEnd: 840,
      constraints: ['NO_ACTIVE_PLAN'],
      requiredToolNames: [],
      lightContext: {},
      activePlan: null,
      todayWorkouts: [],
      tomorrowWorkouts: [],
      latestActivityId: null,
      latestActivityAt: null,
      activityEvidence: {},
      coachState: { athleteState: null, decisions: [] },
      pendingInquiry: null,
      activeDecisionId: null,
      highConcern: false,
      weatherImpact: { status: 'unavailable' },
      weatherAttribution: null,
    } as TodaySuggestionConstraintProjection;
    const dailyDraft = {
      headline: '今天先轻松恢复节奏',
      summary: '适合进行一次短时间、低强度训练。',
      recommendation: {
        kind: 'TRAIN' as const,
        durationMinutes: 20,
        intensity: 'VERY_EASY' as const,
      },
      confidence: 'MEDIUM' as const,
      evidenceCodes: ['NO_ACTIVE_PLAN'],
      preferredIntent: 'ASK_COACH' as const,
      secondaryIntents: [],
      trainingBasis: {
        kind: 'ADDITIONAL' as const,
        reason: '适合进行一次短时间、低强度训练。',
      },
      tags: ['轻松'],
    };
    const agent = {
      run: jest.fn(async () => ({
        draft: dailyDraft,
        provider: 'test',
        model: 'daily-model',
        runId: 'daily-run',
        operationId: 'daily-operation',
        replayed: false,
      })),
    };
    const engagement = {
      rollover: jest.fn(async () => ({})),
    };
    const service = new TodaySuggestionOrchestratorService(
      prisma as never,
      { project: jest.fn(async () => projection) } as never,
      agent as never,
      new TodaySuggestionDeliveryPolicy(createAiFallbackI18n()),
      engagement as never,
      uncontendedGeneration(prisma),
    );

    const result = await service.get({
      userId: 'user-1',
      locale: 'zh',
      allowAi: true,
    });

    expect(agent.run).toHaveBeenCalledTimes(1);
    expect(result.primaryIntent).toEqual({
      type: 'ASK_COACH',
      label: '问 Trainingload AI',
      starterCode: 'today-suggestion',
    });
    expect(result.secondaryIntents).toEqual([]);
    expect(stored?.structuredResult).toMatchObject({
      primaryIntent: {
        type: 'ASK_COACH',
        label: '问 Trainingload AI',
      },
      secondaryIntents: [],
    });
  });

  it('normalizes legacy cached intents to a single localized ASK_COACH while backfilling timezone', async () => {
    const generatedAt = new Date();
    const validUntil = new Date(Date.now() + 60 * 60_000);
    const cachedResult = {
      version: 2,
      suggestionId: 'suggestion-1',
      headline: 'Keep today easy',
      summary: 'Use a short recovery session.',
      recommendation: { kind: 'RECOVER' },
      confidence: 'MEDIUM',
      evidence: [
        {
          code: 'NEVER_RECORDED_ACTIVITY',
          label: 'No recorded activities yet',
          evidenceRefs: ['fact:unchanged'],
        },
      ],
      primaryIntent: {
        type: 'OPEN_PROVIDER_SETTINGS',
        label: 'Check data connection',
      },
      secondaryIntents: [
        { type: 'OPEN_IMPORT', label: 'Import activity' },
        { type: 'ASK_COACH', label: 'Ask coach', starterCode: 'unchanged' },
      ],
      validUntil: validUntil.toISOString(),
      delivery: {
        state: 'GENERATED',
        reasonCode: 'GENERATED',
        generatedAt: generatedAt.toISOString(),
      },
    };
    const cached = {
      id: 'row-1',
      generationToken: 'suggestion-1',
      generatedAt,
      validUntil,
      constraintHash: 'c'.repeat(64),
      signatureHash: 'f'.repeat(64),
      keyContext: { edition: 'self-host' },
      continuityHash: 'd'.repeat(64),
      structuredResult: cachedResult,
      tags: [],
    };
    const prisma = {
      $transaction: jest.fn(async (fn) => fn(prisma)),
      aiTodaySuggestion: {
        findUnique: jest.fn(async () => cached),
        update: jest.fn(async () => cached),
        upsert: jest.fn(),
      },
    };
    const projection = {
      locale: 'de-DE',
      date: '2026-10-29',
      timezone: 'Asia/Shanghai',
      edition: 'self-host',
      factHash: 'f'.repeat(64),
      constraintHash: 'c'.repeat(64),
      continuityHash: 'd'.repeat(64),
    } as TodaySuggestionConstraintProjection;
    const engagement = { rollover: jest.fn(async () => ({})) };
    const service = new TodaySuggestionOrchestratorService(
      prisma as never,
      { project: jest.fn(async () => projection) } as never,
      {} as never,
      new TodaySuggestionDeliveryPolicy(createAiFallbackI18n()),
      engagement as never,
      uncontendedGeneration(prisma),
    );

    const result = await service.get({
      userId: 'user-1',
      locale: 'de-DE',
      allowAi: true,
    });

    expect(result).toMatchObject({
      headline: cachedResult.headline,
      suggestionId: cachedResult.suggestionId,
      validUntil: cachedResult.validUntil,
      delivery: { state: 'CACHED' },
      primaryIntent: {
        type: 'ASK_COACH',
        label: 'Trainingload AI fragen',
      },
      secondaryIntents: [],
      evidence: [
        {
          label: 'Noch keine Aktivitäten erfasst',
          evidenceRefs: ['fact:unchanged'],
        },
      ],
    });
    expect(prisma.aiTodaySuggestion.update).toHaveBeenCalledWith({
      where: { id: 'row-1' },
      data: {
        keyContext: expect.objectContaining({ timezone: 'Asia/Shanghai' }),
      },
    });
    expect(prisma.aiTodaySuggestion.upsert).not.toHaveBeenCalled();
  });

  describe('read-only prefetch', () => {
    beforeEach(() => {
      jest.useFakeTimers().setSystemTime(new Date('2026-12-11T06:00:00.000Z'));
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    function setup() {
      const generatedAt = new Date('2026-12-11T05:00:00.000Z');
      const validUntil = new Date(Date.now() + 4 * 60 * 60_000);
      const cachedResult = {
        version: 2,
        suggestionId: 'suggestion-cached-1',
        headline: '今天轻松恢复骑行',
        summary: '疲劳偏高，建议 30 分钟轻松有氧。',
        recommendation: { kind: 'RECOVER' },
        confidence: 'HIGH',
        evidence: [],
        primaryIntent: {
          type: 'ASK_COACH',
          label: '问 Trainingload AI',
          starterCode: 'today-suggestion',
        },
        secondaryIntents: [],
        validUntil: validUntil.toISOString(),
        delivery: {
          state: 'GENERATED',
          reasonCode: 'GENERATED',
          generatedAt: generatedAt.toISOString(),
        },
      };
      const prisma = {
        aiTodaySuggestion: {
          findFirst: jest.fn(async () => ({
            date: '2026-12-11',
            id: 'row-cached-1',
            generationToken: 'suggestion-cached-1',
            generatedAt,
            validUntil,
            keyContext: { timezone: 'Asia/Shanghai', memoryRevision: 'mem-1' },
            structuredResult: cachedResult,
            tags: ['恢复'],
          })),
          findUnique: jest.fn(),
        },
      };
      const projector = {
        project: jest.fn(),
        readCacheContext: jest.fn().mockResolvedValue({
          allowed: true,
          timezone: null,
          memoryRevision: 'mem-1',
        }),
      };
      const service = new TodaySuggestionOrchestratorService(
        prisma as never,
        projector as never,
        {} as never,
        new TodaySuggestionDeliveryPolicy(createAiFallbackI18n()),
        {} as never,
        {} as never,
      );

      const args = { userId: 'user-1', locale: 'zh', allowAi: true };
      return {
        args,
        service,
        prisma,
        projector,
        cachedResult,
        generatedAt,
        validUntil,
      };
    }

    it('rechecks the current profile when a valid cache belongs to yesterday or tomorrow there', async () => {
      const { args, service, projector } = setup();
      projector.readCacheContext.mockResolvedValue({
        allowed: true,
        timezone: 'America/Los_Angeles',
        memoryRevision: 'mem-1',
      });
      expect(await service.peekCached(args)).toBeNull();
      expect(projector.project).not.toHaveBeenCalled();
    });

    it('uses local time from the current profile before the requested timezone', async () => {
      const { args, service, prisma, projector } = setup();
      jest.setSystemTime(new Date('2026-12-11T09:30:00.000Z'));
      const row = await prisma.aiTodaySuggestion.findFirst();
      prisma.aiTodaySuggestion.findUnique.mockResolvedValue({
        ...row,
        structuredResult: {
          ...row.structuredResult,
          recommendation: { kind: 'TRAIN', durationMinutes: 60 },
        },
      });
      projector.readCacheContext.mockResolvedValue({
        allowed: true,
        timezone: 'Pacific/Kiritimati',
        memoryRevision: 'mem-1',
      });
      expect(
        await service.peekCached({ ...args, timezone: 'Asia/Shanghai' }),
      ).toBeNull();
    });

    it('misses after a profile timezone change even on the same calendar date', async () => {
      const { args, service, projector } = setup();
      projector.readCacheContext.mockResolvedValue({
        allowed: true,
        timezone: 'Europe/London',
        memoryRevision: 'mem-1',
      });
      expect(await service.peekCached(args)).toBeNull();
      expect(projector.project).not.toHaveBeenCalled();
    });

    it('uses the requested timezone for memory when the profile has none', async () => {
      const { args, service, prisma, projector } = setup();
      const row = await prisma.aiTodaySuggestion.findFirst();
      prisma.aiTodaySuggestion.findUnique.mockResolvedValue(row);
      await expect(
        service.peekCached({ ...args, timezone: 'Asia/Shanghai' }),
      ).resolves.toMatchObject({ source: 'cache' });
      expect(projector.readCacheContext).toHaveBeenCalledWith(
        args.userId,
        'Asia/Shanghai',
      );
    });

    it('does not serve advice after access was revoked', async () => {
      const { args, service, projector } = setup();
      projector.readCacheContext.mockResolvedValue({
        allowed: false,
        timezone: null,
        memoryRevision: 'mem-1',
      });
      expect(await service.peekCached(args)).toBeNull();
      expect(projector.readCacheContext).toHaveBeenCalledWith(
        args.userId,
        'Asia/Shanghai',
      );
      expect(projector.project).not.toHaveBeenCalled();
    });

    it.each([
      { date: '2026-12-10' },
      { generationToken: 'other-generation' },
      { keyContext: { timezone: 'invalid/timezone', memoryRevision: 'mem-1' } },
      { keyContext: { timezone: 'Asia/Shanghai' } },
      { structuredResult: { validUntil: '2026-12-11T05:00:00.000Z' } },
      { structuredResult: { recommendation: null } },
    ])(
      'treats stale or inconsistent data as a cache miss before reading access %#',
      async (overrides) => {
        const { args, service, prisma, projector } = setup();
        const row = await prisma.aiTodaySuggestion.findFirst();
        prisma.aiTodaySuggestion.findFirst.mockResolvedValueOnce({
          ...row,
          ...overrides,
          structuredResult: {
            ...row.structuredResult,
            ...overrides.structuredResult,
          },
        } as typeof row);
        expect(await service.peekCached(args)).toBeNull();
        expect(projector.readCacheContext).not.toHaveBeenCalled();
      },
    );

    it('measures training time against local midnight even when the athlete state expires sooner', async () => {
      const { args, service, prisma } = setup();
      const row = await prisma.aiTodaySuggestion.findFirst();
      const validUntil = new Date(Date.now() + 10 * 60_000);
      prisma.aiTodaySuggestion.findUnique.mockResolvedValue({
        ...row,
        validUntil,
        structuredResult: {
          ...row.structuredResult,
          validUntil: validUntil.toISOString(),
          recommendation: { kind: 'TRAIN', durationMinutes: 60 },
        },
      });
      const request = { ...args, timezone: 'Asia/Shanghai' };
      expect(await service.peekCached(request)).toMatchObject({
        source: 'cache',
      });
      jest.setSystemTime(new Date('2026-12-11T15:30:00.000Z'));
      const midnight = new Date('2026-12-11T16:00:00.000Z');
      prisma.aiTodaySuggestion.findUnique.mockResolvedValue({
        ...row,
        validUntil: midnight,
        structuredResult: {
          ...row.structuredResult,
          validUntil: midnight.toISOString(),
          recommendation: { kind: 'TRAIN', durationMinutes: 60 },
        },
      });
      expect(await service.peekCached(request)).toBeNull();
    });

    it('returns cached generated V2 without running the full projection or agent', async () => {
      const {
        service,
        prisma,
        projector,
        cachedResult,
        generatedAt,
        validUntil,
      } = setup();
      const hit = await service.peekCached({
        userId: 'user-1',
        locale: 'zh',
        allowAi: true,
      });
      expect(hit).toMatchObject({
        suggestionId: 'suggestion-cached-1',
        headline: '今天轻松恢复骑行',
        source: 'cache',
        delivery: { state: 'CACHED', reasonCode: 'CACHE_HIT', cached: true },
      });
      expect(projector.project).not.toHaveBeenCalled();

      // Never leaks AI content when consent is not granted.
      prisma.aiTodaySuggestion.findFirst.mockClear();
      const denied = await service.peekCached({
        userId: 'user-1',
        locale: 'zh',
        allowAi: false,
      });
      expect(denied).toBeNull();
      expect(prisma.aiTodaySuggestion.findFirst).not.toHaveBeenCalled();

      // Skips non-generated fallback rows so full endpoint regenerates.
      prisma.aiTodaySuggestion.findFirst.mockResolvedValueOnce({
        date: '2026-12-11',
        id: 'row-fallback',
        generationToken: 'suggestion-fallback',
        generatedAt,
        validUntil,
        keyContext: { timezone: 'Asia/Shanghai', memoryRevision: 'mem-1' },
        structuredResult: {
          ...cachedResult,
          suggestionId: 'suggestion-fallback',
          delivery: {
            state: 'FACT_FALLBACK',
            reasonCode: 'UPSTREAM_TIMEOUT',
            generatedAt: null,
          },
        },
        tags: [],
      });
      const fallbackSkipped = await service.peekCached({
        userId: 'user-1',
        locale: 'zh',
        allowAi: true,
      });
      expect(fallbackSkipped).toBeNull();
      expect(projector.readCacheContext).toHaveBeenCalledTimes(1);
    });

    it('AS01: misses peekCached when trainingFactVersion changes (e.g. INJURED marker, workout DONE, or HIGH_CONCERN assessment)', async () => {
      const { args, service, prisma, projector } = setup();
      const row = await prisma.aiTodaySuggestion.findFirst();
      prisma.aiTodaySuggestion.findFirst.mockResolvedValue({
        ...row,
        keyContext: {
          timezone: 'Asia/Shanghai',
          memoryRevision: 'mem-1',
          trainingFactVersion: 'tfv-initial',
        },
      });
      projector.readCacheContext.mockResolvedValue({
        allowed: true,
        timezone: 'Asia/Shanghai',
        memoryRevision: 'mem-1',
        trainingFactVersion: 'tfv-injured',
      });
      expect(await service.peekCached(args)).toBeNull();

      // Fail closed when trainingFactVersion cannot be read
      projector.readCacheContext.mockResolvedValue({
        allowed: true,
        timezone: 'Asia/Shanghai',
        memoryRevision: 'mem-1',
        trainingFactVersion: null,
      });
      expect(await service.peekCached(args)).toBeNull();

      // Hits when trainingFactVersion matches
      projector.readCacheContext.mockResolvedValue({
        allowed: true,
        timezone: 'Asia/Shanghai',
        memoryRevision: 'mem-1',
        trainingFactVersion: 'tfv-initial',
      });
      await expect(service.peekCached(args)).resolves.toMatchObject({
        source: 'cache',
      });
    });

    it('AS02: fallback uses conservative non-TRAIN guidance when enabled athlete.md markdown is non-empty or unavailable', () => {
      const { service } = setup();
      const factFallback = (
        service as unknown as {
          factFallback(p: unknown): {
            headline: string;
            summary: string;
            recommendation: { kind: string };
            preferredIntent: string;
          };
        }
      ).factFallback.bind(service);

      const baseProjection = {
        locale: 'zh',
        constraints: ['TODAY_WORKOUT_AVAILABLE'],
        todayWorkouts: [
          {
            id: 'w1',
            name: '10x400m 间歇跑',
            status: 'PLANNED',
            plannedDurationSeconds: 2700,
          },
        ],
        todayActivityCount: 0,
        minutesUntilDayEnd: 600,
        coachState: { decisionReadStatus: 'AVAILABLE', athleteState: null },
        lightContext: {
          sharedFacts: {
            memory: {
              markdown: '# Athlete memory\n- 左膝不适，今天不进行训练，避免间歇跑',
              disabled: false,
              unavailable: false,
            },
          },
        },
      };

      const withMarkdown = factFallback(baseProjection);
      expect(withMarkdown.recommendation.kind).toBe('RECOVER');
      expect(withMarkdown.recommendation.kind).not.toBe('TRAIN');
      expect(withMarkdown.summary).toContain('10x400m 间歇跑');
      expect(withMarkdown.preferredIntent).toBe('ASK_COACH');

      const withUnavailableMemory = factFallback({
        ...baseProjection,
        lightContext: {
          sharedFacts: { memory: { markdown: '', unavailable: true } },
        },
      });
      expect(withUnavailableMemory.recommendation.kind).toBe('RECOVER');

      // Disabled or empty memory can still output scheduled workout fallback
      const withDisabledMemory = factFallback({
        ...baseProjection,
        lightContext: {
          sharedFacts: {
            memory: { markdown: '- Ignored when disabled', disabled: true },
          },
        },
      });
      expect(withDisabledMemory.recommendation.kind).toBe('TRAIN');
    });

    it('serves pre-seeded Public Demo snapshots on both peekCached and get without projection, locks, or writes', async () => {
      const { service, prisma, projector, cachedResult, generatedAt } = setup();
      const yesterdayValidUntil = new Date('2026-12-10T15:59:59.000Z');
      prisma.aiTodaySuggestion.findFirst.mockResolvedValue({
        date: '2026-12-10',
        id: 'demo-row-zh',
        generationToken: 'suggestion-cached-1',
        generatedAt,
        validUntil: yesterdayValidUntil,
        keyContext: {
          timezone: 'Asia/Shanghai',
          memoryRevision: 'demo-v2-memory-v1',
          publicDemo: true,
          weatherImpact: {
            status: 'available',
            attribution: {
              serviceName: 'Open-Meteo',
              modified: true,
              legalPageUrl: 'https://open-meteo.com/en/terms',
            },
          },
        },
        structuredResult: {
          ...cachedResult,
          validUntil: yesterdayValidUntil.toISOString(),
          delivery: {
            state: 'GENERATED',
            reasonCode: 'GENERATED',
            generatedAt: generatedAt.toISOString(),
            cached: false,
          },
        },
        tags: ['睡眠 7.6h'],
      });

      const peeked = await service.peekCached({
        userId: 'demo-user-1',
        locale: 'zh',
        allowAi: true,
        publicDemo: true,
      });
      expect(peeked).toMatchObject({
        suggestionId: 'suggestion-cached-1',
        source: 'cache',
        delivery: { state: 'CACHED', reasonCode: 'CACHE_HIT', cached: true },
        weatherAttribution: {
          serviceName: 'Open-Meteo',
          modified: true,
          legalPageUrl: 'https://open-meteo.com/en/terms',
        },
      });
      expect(Date.parse(peeked!.validUntil)).toBeGreaterThan(Date.now());
      expect(projector.readCacheContext).not.toHaveBeenCalled();

      const live = await service.get({
        userId: 'demo-user-1',
        locale: 'zh',
        allowAi: true,
        allowWithoutConsent: true,
        publicDemo: true,
      });
      expect(live).toMatchObject({
        suggestionId: 'suggestion-cached-1',
        source: 'cache',
        weatherAttribution: { serviceName: 'Open-Meteo', modified: true },
      });
      expect(projector.project).not.toHaveBeenCalled();
      expect(projector.readCacheContext).not.toHaveBeenCalled();
    });

    it('enforces read-only Public Demo across all 10 locales: falls back to en snapshot or deterministic fallback with 0 LLM calls and 0 DB writes', async () => {
      const ALL_LOCALES = [
        'zh',
        'en',
        'de',
        'fr',
        'es',
        'pt-BR',
        'it',
        'ko',
        'ja',
        'zh-hant',
      ] as const;
      const generatedAt = new Date('2026-12-16T08:00:00.000Z');
      const makeSnapshotRow = (
        locale: 'zh' | 'en',
        token: string,
        headline: string,
        summary: string,
      ) => ({
        id: `demo-row-${locale}`,
        date: '2026-12-16',
        generationToken: token,
        generatedAt,
        validUntil: new Date(Date.now() + 60 * 60_000),
        keyContext: { timezone: 'UTC', publicDemo: true },
        structuredResult: {
          version: 2,
          suggestionId: token,
          headline,
          summary,
          recommendation: { kind: 'RECOVER' },
          confidence: 'MEDIUM',
          evidence: [],
          primaryIntent: {
            type: 'ASK_COACH',
            label: 'Ask Trainingload AI',
            starterCode: 'today-suggestion',
          },
          secondaryIntents: [],
          validUntil: new Date(Date.now() + 60 * 60_000).toISOString(),
          delivery: {
            state: 'GENERATED',
            reasonCode: 'GENERATED',
            generatedAt: generatedAt.toISOString(),
            cached: false,
          },
        },
        tags: [],
      });

      const seededSnapshots: Record<string, ReturnType<typeof makeSnapshotRow>> = {
        zh: makeSnapshotRow(
          'zh',
          'demo-token-zh',
          '今天保持轻松恢复',
          '近期训练负荷适中，今天安排低强度恢复即可。',
        ),
        en: makeSnapshotRow(
          'en',
          'demo-token-en',
          'Keep today light and steady',
          'Recent training load is balanced, so keep today easy and focused on recovery.',
        ),
      };

      const prisma = {
        $transaction: jest.fn(),
        aiTodaySuggestion: {
          findFirst: jest.fn(async ({ where }: { where: { locale: string } }) =>
            seededSnapshots[where.locale] ?? null,
          ),
          findUnique: jest.fn(),
          upsert: jest.fn(),
          update: jest.fn(),
          updateMany: jest.fn(),
        },
      };
      const projector = {
        project: jest.fn(async (args: { locale: string }) => ({
          userId: 'demo-user-1',
          locale: args.locale,
          date: '2026-12-17',
          timezone: 'UTC',
          edition: 'cloud',
          allowAi: false,
          featureAllowed: true,
          factHash: 'a'.repeat(64),
          constraintHash: 'b'.repeat(64),
          continuityHash: 'c'.repeat(64),
          validUntil: new Date(Date.now() + 60 * 60_000),
          localTime: '10:00',
          minutesUntilDayEnd: 840,
          constraints: [],
          requiredToolNames: [],
          lightContext: {},
          activePlan: null,
          todayWorkouts: [],
          tomorrowWorkouts: [],
          latestActivityId: null,
          latestActivityAt: null,
          activityEvidence: {},
          coachState: { athleteState: null, decisions: [] },
          pendingInquiry: null,
          activeDecisionId: null,
          highConcern: false,
          weatherImpact: { status: 'unavailable' },
          weatherAttribution: null,
        })),
        readCacheContext: jest.fn(),
      };
      const agent = { run: jest.fn() };
      const engagement = { rollover: jest.fn() };
      const generations = {
        claim: jest.fn(),
        bind: jest.fn(),
        release: jest.fn(),
        contextToken: jest.fn(),
      };
      const service = new TodaySuggestionOrchestratorService(
        prisma as never,
        projector as never,
        agent as never,
        new TodaySuggestionDeliveryPolicy(createAiFallbackI18n()),
        engagement as never,
        generations as never,
      );

      // Case 1: only zh/en snapshots exist -> all 10 locales succeed with 0 LLM calls and 0 DB writes
      for (const locale of ALL_LOCALES) {
        const res = await service.get({
          userId: 'demo-user-1',
          locale,
          allowAi: true,
          allowWithoutConsent: true,
          publicDemo: true,
        });
        expect(res.source).toBe('cache');
        expect(res.delivery.state).toBe('CACHED');
        expect(res.suggestionId).toBe(
          locale === 'zh' ? 'demo-token-zh' : 'demo-token-en',
        );
      }
      expect(agent.run).not.toHaveBeenCalled();
      expect(prisma.aiTodaySuggestion.upsert).not.toHaveBeenCalled();
      expect(prisma.aiTodaySuggestion.update).not.toHaveBeenCalled();
      expect(prisma.aiTodaySuggestion.updateMany).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(generations.claim).not.toHaveBeenCalled();
      expect(generations.contextToken).not.toHaveBeenCalled();
      expect(engagement.rollover).not.toHaveBeenCalled();

      // Case 2: zero snapshots exist -> returns deterministic fallback with 0 LLM calls and 0 DB writes
      prisma.aiTodaySuggestion.findFirst.mockResolvedValue(null);
      for (const locale of ALL_LOCALES) {
        const res = await service.get({
          userId: 'demo-user-1',
          locale,
          allowAi: true,
          allowWithoutConsent: true,
          publicDemo: true,
        });
        expect(res.source).toBe('fallback');
        expect(res.delivery.state).toBe('AI_UNAVAILABLE');
        expect(res.delivery.reasonCode).toBe('AI_DISABLED');
      }
      expect(agent.run).not.toHaveBeenCalled();
      expect(prisma.aiTodaySuggestion.upsert).not.toHaveBeenCalled();
      expect(prisma.aiTodaySuggestion.update).not.toHaveBeenCalled();
      expect(prisma.aiTodaySuggestion.updateMany).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(generations.claim).not.toHaveBeenCalled();
      expect(generations.contextToken).not.toHaveBeenCalled();
      expect(engagement.rollover).not.toHaveBeenCalled();
    });
  });

  describe('handlePlanWorkoutsChanged cache invalidation', () => {
    it('deletes cached suggestions for affected workout dates when a workout is linked or marked DONE', async () => {
      const deleteMany = jest.fn(async () => ({ count: 2 }));
      const service = new TodaySuggestionOrchestratorService(
        { aiTodaySuggestion: { deleteMany } } as never,
        {} as never,
        {} as never,
        new TodaySuggestionDeliveryPolicy(createAiFallbackI18n()),
        {} as never,
        {} as never,
      );

      await service.handlePlanWorkoutsChanged({
        userId: 'user-1',
        reason: 'link_workout_activity',
        affectedDays: ['2026-12-20', 'invalid-date'],
      });

      expect(deleteMany).toHaveBeenCalledWith({
        where: {
          userId: 'user-1',
          date: { in: ['2026-12-20'] },
        },
      });
    });

    it('deletes unexpired cached suggestions when affectedDays is empty', async () => {
      const deleteMany = jest.fn(async () => ({ count: 1 }));
      const service = new TodaySuggestionOrchestratorService(
        { aiTodaySuggestion: { deleteMany } } as never,
        {} as never,
        {} as never,
        new TodaySuggestionDeliveryPolicy(createAiFallbackI18n()),
        {} as never,
        {} as never,
      );

      await service.handlePlanWorkoutsChanged({
        userId: 'user-2',
        reason: 'auto_link_activity',
        affectedDays: [],
      });

      expect(deleteMany).toHaveBeenCalledWith({
        where: {
          userId: 'user-2',
          validUntil: { gt: expect.any(Date) },
        },
      });
    });
  });
});
