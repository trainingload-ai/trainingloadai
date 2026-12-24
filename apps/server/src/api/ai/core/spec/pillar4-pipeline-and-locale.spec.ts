jest.mock('@thallesp/nestjs-better-auth', () => ({
  AuthService: class AuthService {},
  Session: () => () => undefined,
}));
jest.mock('@/oauth/oauth-hybrid-auth.guard', () => ({
  OAuthHybridAuthGuard: class OAuthHybridAuthGuard {},
}));

import { describe, expect, it, jest } from '@jest/globals';
import { matchWorkoutDay } from '@/api/plan/application/workout-day-matching';
import { ActivityReadService } from '@/api/activity/activity-read.service';
import { AiController } from '../../ai.controller';
import { TodaySuggestionOrchestratorService } from '../../today-suggestion/today-suggestion-orchestrator.service';
import { TodaySuggestionConstraintProjector } from '../../today-suggestion/today-suggestion-constraint.projector';
import { TodaySuggestionAgentService } from '../../today-suggestion/today-suggestion-agent.service';
import { ATHLETE_FACING_COACH_VOICE_PROMPT_LINES } from '../prompt-contracts/coach-voice.contract';
import { resolveEffectiveAiSportType } from '../ai-activity-sport.util';
import { mapTrackSwapSportType } from '@/importing/source-adapters/trackswap-canonical.mapper';
import type { TodaySuggestionConstraintProjection } from '../../today-suggestion/today-suggestion.types';

describe('Pillar 4 I-08-A: Plan-activity auto-matching for metricless & same-title endurance workouts', () => {
  it('auto-matches same-day same-sport cycling workout with identical non-generic title when plannedDurationSeconds is null', () => {
    const decision = matchWorkoutDay(
      [
        {
          id: 101,
          sportType: 'CYCLING',
          title: 'THRESHOLD TRAINING 4X10',
          durationSeconds: 6480,
          distanceMeters: 54_000,
        },
      ],
      [
        {
          id: 'wk_threshold',
          sportType: 'CYCLING',
          title: 'THRESHOLD TRAINING 4X10',
          durationSeconds: null,
          distanceMeters: null,
        },
      ],
    );
    expect(decision).toEqual({
      matches: [{ activityId: 101, workoutId: 'wk_threshold' }],
      reviews: [],
    });
  });

  it('uses exact non-generic title match to disambiguate when a metricless workout competes with another workout', () => {
    const decision = matchWorkoutDay(
      [
        {
          id: 102,
          sportType: 'CYCLING',
          title: 'Threshold Training 4x10',
          durationSeconds: 6000,
          distanceMeters: null,
        },
      ],
      [
        {
          id: 'wk_threshold',
          sportType: 'CYCLING',
          title: 'THRESHOLD TRAINING 4X10',
          durationSeconds: null,
          distanceMeters: null,
        },
        {
          id: 'wk_other',
          sportType: 'CYCLING',
          title: 'Easy Recovery Spin',
          durationSeconds: 1800,
          distanceMeters: null,
        },
      ],
    );
    expect(decision).toEqual({
      matches: [{ activityId: 102, workoutId: 'wk_threshold' }],
      reviews: [],
    });
  });

  it('keeps metricless endurance workouts with unrelated or generic titles in INSUFFICIENT_EVIDENCE instead of blindly linking', () => {
    const unrelated = matchWorkoutDay(
      [
        {
          id: 201,
          sportType: 'CYCLING',
          title: 'Morning Ride',
          durationSeconds: 3600,
          distanceMeters: null,
        },
      ],
      [
        {
          id: 'wk_endurance',
          sportType: 'CYCLING',
          title: 'Aerobic Base Ride',
          durationSeconds: null,
          distanceMeters: null,
        },
      ],
    );
    expect(unrelated.matches).toEqual([]);
    expect(unrelated.reviews[0]?.reason).toBe('INSUFFICIENT_EVIDENCE');

    const genericBoth = matchWorkoutDay(
      [
        {
          id: 202,
          sportType: 'RUN',
          title: 'Morning Run',
          durationSeconds: 1800,
          distanceMeters: null,
        },
      ],
      [
        {
          id: 'wk_generic_run',
          sportType: 'RUN',
          title: 'Morning Run',
          durationSeconds: null,
          distanceMeters: null,
        },
      ],
    );
    expect(genericBoth.matches).toEqual([]);
    expect(genericBoth.reviews[0]?.reason).toBe('INSUFFICIENT_EVIDENCE');
  });

  it('still rejects hard duration conflict (>50%) even when titles match', () => {
    const decision = matchWorkoutDay(
      [
        {
          id: 301,
          sportType: 'CYCLING',
          title: 'THRESHOLD TRAINING 4X10',
          durationSeconds: 600,
          distanceMeters: null,
        },
      ],
      [
        {
          id: 'wk_threshold',
          sportType: 'CYCLING',
          title: 'THRESHOLD TRAINING 4X10',
          durationSeconds: 5400,
          distanceMeters: null,
        },
      ],
    );
    expect(decision).toEqual({ matches: [], reviews: [] });
  });
});

describe('Pillar 4 I-08-D: Activity coverage NULLS FIRST guard & LAST_ACTIVITY_OVER_30_DAYS invariant', () => {
  it('queries latestReady with startTime: { not: null } so NULL-startTime legacy rows cannot shadow recent runs', async () => {
    const findFirst = jest
      .fn<(...args: unknown[]) => Promise<unknown>>()
      .mockResolvedValueOnce({
        startTime: new Date('2026-12-22T08:00:00.000Z'),
        readyAt: new Date('2026-12-22T08:30:00.000Z'),
      });
    const service = new ActivityReadService({
      activity: {
        count: jest.fn(async () => 3),
        findFirst,
        groupBy: jest.fn(async () => []),
      },
      activitySource: {
        groupBy: jest.fn(async () => []),
      },
    } as never);

    const cov = await service.dataCoverageSince(
      'u_6a417f856a71',
      new Date('2026-11-19T00:00:00.000Z'),
    );

    expect(cov.latestReadyAt).toBe('2026-12-22T08:00:00.000Z');
    const firstCallArg = findFirst.mock.calls[0]?.[0] as {
      where?: { AND?: Array<Record<string, unknown>> };
    };
    expect(JSON.stringify(firstCallArg.where)).toContain(
      '"startTime":{"not":null}',
    );
  });

  it('does not emit LAST_ACTIVITY_OVER_30_DAYS when recentActivities has a run within 30 days', async () => {
    const projector = new TodaySuggestionConstraintProjector(
      {
        buildContext: async () => ({
          contextId: null,
          anchor: { anchorDate: '2026-12-24', timezone: 'Asia/Shanghai' },
          plan: null,
          day: {
            date: '2026-12-24',
            plannedWorkouts: [],
            linkedActivities: [],
            unlinkedActivities: [],
            completionState: 'NO_PLAN',
          },
          tomorrow: { date: '2026-12-25', plannedWorkouts: [] },
          recentLoad: null,
          recentEvents: [],
          workoutMatching: [],
          competitionContext: { status: 'UNAVAILABLE', upcomingEvents: [] },
        }),
        preferredTimezone: async () => 'Asia/Shanghai',
      } as never,
      {
        build: async () => ({
          decisions: [],
          athleteState: null,
          recentReviews: [],
          decisionReadStatus: 'AVAILABLE',
          assessmentReadStatus: 'AVAILABLE',
        }),
        forFactRevision: (s: unknown) => s,
      } as never,
      { pendingInquiry: async () => null } as never,
      {
        activityEvidence: async () => ({
          kind: 'activity_evidence',
          asOf: '2026-12-24T00:00:00.000Z',
          window: { days: 35, since: '2026-11-19T00:00:00.000Z' },
          activities: {
            readyCount: 3,
            latestReadyAt: '2026-10-15T00:00:00.000Z',
            bySource: [],
            processing: [],
          },
        }),
        recentActivityFacts: async () => [
          {
            hashId: 'recent_run_1',
            title: 'Morning Run',
            sportType: 'RUN',
            startTime: '2026-12-22T07:30:00.000Z',
            durationMinutes: 35,
          },
        ],
      } as never,
      undefined,
      {
        snapshot: () => ({ capabilities: { ai: { state: 'enabled' } } }),
      } as never,
      {
        evaluate: async () => ({
          features: { 'ai.todaySuggestion': { allowed: true } },
        }),
      } as never,
      { feedbackForDate: async () => null } as never,
      { findMany: async () => [] } as never,
    );

    const projection = await projector.project({
      userId: 'u_6a417f856a71',
      locale: 'zh',
      allowAi: true,
    });
    expect(projection.constraints).not.toContain('LAST_ACTIVITY_OVER_30_DAYS');
    expect(projection.latestActivityAt).toBe('2026-12-22T07:30:00.000Z');
  });
});

describe('Pillar 4 I-09 & I-08-C: Locale normalization, single-row convergence, zh-hant prompt, and strength TRIMP voice', () => {
  it('normalizes zh-TW to zh-hant, cleans up stale same-day locale rows on publish, and resolves preferred locale', async () => {
    const upsert = jest.fn(
      async ({ create }: { create: Record<string, unknown> }) => ({
        id: 'row_zh_hant',
        ...create,
      }),
    );
    const deleteMany = jest.fn(async () => ({ count: 1 }));
    const prisma = {
      aiTodaySuggestion: {
        findFirst: jest.fn(async () => ({
          locale: 'zh-TW',
          keyContext: { timezone: 'Asia/Taipei' },
        })),
        findUnique: jest.fn(async () => null),
        findMany: jest.fn(async () => []),
      },
      aiCoachSession: {
        findFirst: jest.fn(async () => null),
      },
    };
    const orchestrator = new TodaySuggestionOrchestratorService(
      prisma as never,
      {
        resolveAccessState: async () => ({
          accessState: 'ENABLED',
          allowAi: true,
          featureAllowed: true,
          timezone: 'Asia/Taipei',
          aiState: 'enabled',
        }),
        project: async (args: { locale: string }) => ({
          userId: 'u_381b16a29e53',
          locale: args.locale,
          date: '2026-12-24',
          timezone: 'Asia/Taipei',
          edition: 'self-host',
          allowAi: true,
          featureAllowed: true,
          accessState: 'ENABLED',
          aiState: 'enabled',
          factHash: 'fh',
          whitelistTriggerHash: 'wth',
          activityTriggerHash: 'ath',
          planTriggerHash: 'pth',
          isSyncing: false,
          constraintHash: 'ch',
          continuityHash: 'coh',
          validUntil: new Date('2026-12-25T00:00:00.000Z'),
          localTime: '09:00',
          minutesUntilDayEnd: 900,
          constraints: [],
          requiredToolNames: [],
          lightContext: {},
          activePlan: null,
          todayWorkouts: [],
          tomorrowWorkouts: [],
          latestActivityId: null,
          latestActivityAt: null,
          activityEvidence: {
            kind: 'activity_evidence',
            asOf: '2026-12-24T00:00:00.000Z',
            window: { days: 35, since: '2026-11-19T00:00:00.000Z' },
            activities: {
              readyCount: 0,
              latestReadyAt: null,
              bySource: [],
              processing: [],
            },
          },
          coachState: {
            decisions: [],
            athleteState: null,
            recentReviews: [],
            decisionReadStatus: 'AVAILABLE',
            assessmentReadStatus: 'AVAILABLE',
          },
          pendingInquiry: null,
          activeDecisionId: null,
          highConcern: false,
          weatherImpact: { status: 'unavailable' },
          weatherAttribution: null,
        }),
      } as never,
      {
        run: async () => ({
          draft: {
            headline: '今天游得很穩',
            summary: '看到你剛完成輕鬆游泳，節奏很穩，明天想怎麼排課呢？',
            recommendation: { kind: 'CHECK_IN' },
            confidence: 'HIGH',
            evidenceCodes: [],
            preferredIntent: 'ASK_COACH',
            secondaryIntents: [],
            tags: [],
          },
          provider: 'deepseek',
          model: 'deepseek-flash',
          runId: 'run_1',
          operationId: 'op_1',
          replayed: false,
        }),
      } as never,
      {
        buildPayloadV3: (args: {
          projection: TodaySuggestionConstraintProjection;
          draft: { headline: string; summary: string };
          generationToken: string;
        }) => ({
          generationToken: args.generationToken,
          date: args.projection.date,
          triggerReason: 'DAY_ROLLOVER',
          generatedAt: '2026-12-24T01:00:00.000Z',
          hasUnreadUpdate: true,
          headline: args.draft.headline,
          summary: args.draft.summary,
          recommendation: { kind: 'CHECK_IN' },
          confidence: 'HIGH',
          evidence: [],
          primaryIntent: null,
          validUntil: '2026-12-25T00:00:00.000Z',
        }),
        localizePayload: (p: unknown) => p,
      } as never,
      {
        readOpenedState: async () => ({
          openedGenerationToken: null,
          openedDate: null,
          openedSignatureHash: null,
          openedAt: null,
        }),
        rollover: async () => undefined,
      } as never,
      {
        claim: async (scope: Record<string, unknown>) => ({
          kind: 'ACQUIRED',
          lease: { ...scope, token: 'tok', fence: 1 },
        }),
        bind: async () => undefined,
        publish: async (
          _lease: unknown,
          fn: (tx: unknown) => Promise<unknown>,
        ) =>
          fn({
            $executeRaw: async () => 1,
            aiTodaySuggestion: {
              upsert,
              findFirst: jest.fn(async () => ({ id: 'stale_en_row' })),
              deleteMany,
            },
          }),
        release: async () => undefined,
      } as never,
    );

    expect(await orchestrator.resolvePreferredLocale('u_381b16a29e53')).toBe(
      'zh-hant',
    );

    const res = await orchestrator.get({
      userId: 'u_381b16a29e53',
      locale: 'zh-TW',
      allowAi: true,
    });
    expect(res.refreshState).toBe('IDLE');
    expect(res.suggestion?.headline).toBe('今天游得很穩');
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          ai_today_suggestion_user_locale_date_unique: {
            userId: 'u_381b16a29e53',
            locale: 'zh-hant',
            date: '2026-12-24',
          },
        },
      }),
    );
    expect(deleteMany).toHaveBeenCalledWith({
      where: {
        userId: 'u_381b16a29e53',
        date: '2026-12-24',
        locale: { not: 'zh-hant' },
      },
    });
  });

  it('explicitly names Traditional Chinese (繁體中文) in TodaySuggestionAgentService instructions and notes low strength TRIMP in coach voice', async () => {
    let capturedInstructions = '';
    const agent = new TodaySuggestionAgentService({
      runBackgroundCoachTask: async (args: { instructions: string }) => {
        capturedInstructions = args.instructions;
        return {
          result: {
            headline: '先聊聊目標',
            summary: '告訴我你平常練什麼項目，我幫你把課表排起來。',
            recommendation: { kind: 'CHECK_IN' },
            confidence: 'MEDIUM',
            evidenceCodes: [],
            preferredIntent: 'ASK_COACH',
            secondaryIntents: [],
            tags: [],
          },
          provider: 'deepseek',
          model: 'deepseek-flash',
          runId: 'r1',
          operationId: 'o1',
          replayed: false,
        };
      },
    } as never);

    await agent.run({
      projection: {
        userId: 'u1',
        locale: 'zh-hant',
        date: '2026-12-24',
        timezone: 'Asia/Taipei',
        edition: 'self-host',
        allowAi: true,
        featureAllowed: true,
        accessState: 'ENABLED',
        factHash: 'h',
        whitelistTriggerHash: 'h',
        activityTriggerHash: 'h',
        planTriggerHash: 'h',
        isSyncing: false,
        constraintHash: 'h',
        continuityHash: 'h',
        validUntil: new Date('2026-12-25T00:00:00Z'),
        localTime: '09:00',
        minutesUntilDayEnd: 900,
        constraints: [],
        requiredToolNames: [],
        lightContext: {},
        activePlan: null,
        todayWorkouts: [],
        tomorrowWorkouts: [],
        latestActivityId: null,
        latestActivityAt: null,
        activityEvidence: {
          kind: 'activity_evidence',
          asOf: '2026-12-24T00:00:00Z',
          window: { days: 35, since: '2026-11-19T00:00:00Z' },
          activities: {
            readyCount: 0,
            latestReadyAt: null,
            bySource: [],
            processing: [],
          },
        },
        coachState: { decisions: [] },
        pendingInquiry: null,
        activeDecisionId: null,
        highConcern: false,
        weatherImpact: { status: 'unavailable' },
        weatherAttribution: null,
      } as unknown as TodaySuggestionConstraintProjection,
    });

    expect(capturedInstructions).toContain(
      'locale zh-hant (Traditional Chinese)',
    );
    expect(ATHLETE_FACING_COACH_VOICE_PROMPT_LINES.join('\n')).toContain(
      'heart-rate TRIMP is naturally low',
    );
  });

  it('uses persisted preferred locale instead of default en when body.locale and x-lang are empty', async () => {
    const get = jest.fn(async (args: { locale: string }) => ({
      version: 3,
      accessState: 'ENABLED',
      refreshState: 'IDLE',
      suggestion: {
        date: '2026-12-24',
        generationToken: 'tok-1',
        triggerReason: 'DAY_ROLLOVER',
        generatedAt: '2026-12-24T01:00:00.000Z',
        hasUnreadUpdate: false,
        headline: args.locale === 'zh-hant' ? '今天游得很穩' : 'Wrong locale',
        summary: '保持輕鬆節奏。',
        recommendation: { kind: 'CHECK_IN' },
        confidence: 'HIGH',
        evidence: [],
        primaryIntent: null,
        validUntil: '2026-12-25T00:00:00.000Z',
      },
    }));
    const resolvePreferredLocale = jest.fn(async () => 'zh-hant' as const);
    const controller = new AiController(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {
        get,
        resolvePreferredLocale,
      } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { isGranted: async () => true } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const res = (await controller.postTodaySuggestion(
      'u_381b16a29e53',
      null,
      { locale: '', timezone: 'Asia/Taipei', contractVersion: 3 },
      undefined,
      undefined,
      undefined,
      'en-US,en;q=0.9',
    )) as { suggestion?: { headline?: string } };

    expect(resolvePreferredLocale).toHaveBeenCalledWith(
      'u_381b16a29e53',
      'en-US',
    );
    expect(get).toHaveBeenCalledWith(
      expect.objectContaining({
        locale: 'zh-hant',
      }),
    );
    expect(res.suggestion?.headline).toBe('今天游得很穩');
  });

  it('resolves AI sportType from concrete sportDefinitionCode when sportType is UNKNOWN (I-08-C)', () => {
    expect(resolveEffectiveAiSportType('UNKNOWN', 'STRENGTH_TRAINING')).toBe(
      'STRENGTH',
    );
    expect(resolveEffectiveAiSportType('UNKNOWN', 'INDOOR_CYCLING')).toBe(
      'CYCLING',
    );
    expect(resolveEffectiveAiSportType('UNKNOWN', 'WALKING')).toBe('WALKING');
    expect(resolveEffectiveAiSportType('UNKNOWN', 'E_BIKING')).toBe('E_BIKING');
    expect(resolveEffectiveAiSportType('UNKNOWN', 'SOCCER')).toBe('SOCCER');
    expect(resolveEffectiveAiSportType('UNKNOWN', 'YOGA')).toBe('YOGA');
    expect(resolveEffectiveAiSportType('UNKNOWN', 'HIKING')).toBe('HIKING');
    expect(resolveEffectiveAiSportType('UNKNOWN', 'PADEL')).toBe('PADEL');
    expect(resolveEffectiveAiSportType('UNKNOWN', 'OTHER')).toBe('UNKNOWN');
    expect(resolveEffectiveAiSportType('UNKNOWN', null)).toBe('UNKNOWN');
    expect(resolveEffectiveAiSportType('RUN', 'TRAIL_RUNNING')).toBe('RUN');

    expect(mapTrackSwapSportType('INDOOR_CYCLING')).toBe('CYCLING');
    expect(mapTrackSwapSportType('VirtualRide')).toBe('CYCLING');
    expect(mapTrackSwapSportType('TREADMILL_RUNNING')).toBe('RUN');
    expect(mapTrackSwapSportType('POOL_SWIMMING')).toBe('SWIM');
    expect(mapTrackSwapSportType('STRENGTH_TRAINING')).toBe('STRENGTH');
  });
});
