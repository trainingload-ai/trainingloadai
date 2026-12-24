import { TodaySuggestionAgentService } from './today-suggestion-agent.service';
import {
  TODAY_SUGGESTION_DRAFT_LIMITS,
  TODAY_SUGGESTION_SPARSE_ACTIVITY_COUNT,
  validateTodaySuggestionDraftForProjection,
} from './today-suggestion-draft.validator';
import type { TodaySuggestionConstraintProjection } from './today-suggestion.types';

describe('TodaySuggestionAgentService', () => {
  it('rejects Chinese prose submitted for an English suggestion', async () => {
    const runBackgroundCoachTask = jest.fn(async (input) => ({
      result: input.validateResult({
        headline: 'Recover today',
        summary: '今天的训练已经足够，剩余时间请放松休息，不要再叠加强度。',
        recommendation: { kind: 'RECOVER' },
        confidence: 'MEDIUM',
        evidenceCodes: [],
        preferredIntent: null,
        secondaryIntents: [],
        tags: [],
      }),
    }));
    const service = new TodaySuggestionAgentService({
      runBackgroundCoachTask,
    } as never);

    await expect(
      service.run({
        projection: {
          userId: 'athlete',
          locale: 'en',
          date: '2026-11-19',
          lightContext: {},
          constraints: [],
          todayWorkouts: [],
          requiredToolNames: [],
        } as unknown as TodaySuggestionConstraintProjection,
      }),
    ).rejects.toMatchObject({ code: 'TODAY_SUGGESTION_LANGUAGE_MISMATCH' });
  });

  it('uses the normal background Agent loop and readiness skill with progressive tools', async () => {
    const runBackgroundCoachTask = jest.fn(async (input) => ({
      result: input.validateResult({
        headline: 'Check the data connection',
        summary: 'No current activities are available yet.',
        recommendation: { kind: 'SYNC_DATA' },
        confidence: 'LOW',
        evidenceCodes: ['NEVER_RECORDED_ACTIVITY'],
        preferredIntent: 'ASK_COACH',
        secondaryIntents: [],
        tags: ['Data needed'],
      }),
      provider: 'test',
      model: 'test-model',
      runId: 'run-1',
      operationId: 'operation-1',
      replayed: false,
    }));
    const service = new TodaySuggestionAgentService({
      runBackgroundCoachTask,
    } as never);
    const projection = {
      userId: 'user-1',
      locale: 'en',
      date: '2026-10-28',
      factHash: 'fact',
      constraintHash: 'constraint',
      continuityHash: 'continuity',
      constraints: ['NEVER_RECORDED_ACTIVITY'],
      requiredToolNames: ['training.data_coverage'],
      lightContext: { constraints: ['NEVER_RECORDED_ACTIVITY'] },
      highConcern: false,
      pendingInquiry: null,
      todayWorkouts: [],
    } as TodaySuggestionConstraintProjection;

    await expect(service.run({ projection })).resolves.toMatchObject({
      runId: 'run-1',
    });
    expect(runBackgroundCoachTask).toHaveBeenCalledWith(
      expect.objectContaining({
        taskType: 'TODAY_SUGGESTION',
        activeSkillName: 'readiness-check',
        funding: 'PLATFORM',
        requiredToolNames: ['training.data_coverage'],
        allowedToolNames: expect.arrayContaining([
          'training.readiness',
          'integration.status',
          'plan.execution_context',
        ]),
        instructions: expect.stringContaining(
          'Not opening or clicking a suggestion is normal',
        ),
      }),
    );
    const { instructions, allowedToolNames } =
      runBackgroundCoachTask.mock.calls[0][0];
    expect(allowedToolNames).not.toContain('plan.recent');
    expect(instructions).toContain(
      'Today suggestion exposes a single follow-up action: ASK_COACH',
    );
    expect(instructions).toContain(
      'actual activities, remaining workouts, calendar day markers, pending calendar draft changes',
    );
    expect(instructions).toContain('Proactive Coach Outreach');
    expect(runBackgroundCoachTask).toHaveBeenCalledWith(
      expect.objectContaining({
        dedupeKey: expect.stringMatching(
          /^today-suggestion:user-1:en:2026-10-28:/,
        ),
      }),
    );
    expect(instructions).toContain('Evening training is valid');
    expect(instructions).toContain(
      'Every TRAIN recommendation requires trainingBasis',
    );
    expect(instructions).toContain('copy that exact sentence into reason');
    expect(instructions).toContain(
      'use todayExecution and individual statuses',
    );
    expect(instructions).toContain('Weather context guardrails');
    expect(instructions).toContain(
      'lightContext.weather.status === "unavailable"',
    );
    expect(instructions).toContain(
      'NEVER fabricate or cite exact numerical temperature, humidity, wind speed, precipitation probability, or UV numbers',
    );
    expect(instructions).toContain('lightContext.weather.confidence === "LOW"');
    expect(instructions).toContain(
      'ALWAYS take precedence over weather considerations',
    );
    expect(instructions).toContain('dayMarkers');
    expect(instructions).toContain('pendingCalendarDraft');
    expect(instructions).not.toContain('DRAFT plan');
    expect(instructions).not.toContain('dedicated workout-generator skill');
    expect(instructions).not.toContain('"workoutProposal"');
  });
  it('states the limits and training-basis rules the result validator enforces', async () => {
    const runBackgroundCoachTask = jest.fn(
      async (_input: { instructions: string }) => ({ result: {} }),
    );
    const service = new TodaySuggestionAgentService({
      runBackgroundCoachTask,
    } as never);
    await service.run({
      projection: {
        userId: 'user-1',
        locale: 'en',
        date: '2026-11-19',
        lightContext: {},
        todayWorkouts: [],
        requiredToolNames: [],
      } as unknown as TodaySuggestionConstraintProjection,
    });
    const { instructions } = runBackgroundCoachTask.mock.calls[0][0];
    const limits = TODAY_SUGGESTION_DRAFT_LIMITS;
    for (const expected of [
      `headline ${limits.headline}; summary ${limits.summary}; proactiveSignal.suggestedAction ${limits.proactiveSuggestedAction}; up to ${limits.detailCount} details of ${limits.detail} each; uncertainty ${limits.uncertainty}; coachDecisionHandling reason ${limits.decisionReason}`,
      `at most ${limits.trainingBasisReason} characters`,
      `activityCoverage.readyCount is ${TODAY_SUGGESTION_SPARSE_ACTIVITY_COUNT} or fewer`,
      '{"kind":"SCHEDULED","workoutId":"<that id>"}',
      '{"kind":"ADDITIONAL","reason":"<sentence>"}',
      'TODAY_DAY_MARKER_INJURED',
      'character for character',
    ]) {
      expect(instructions).toContain(expected);
    }
  });
  it('keeps task instructions in English while preserving multilingual fact data', async () => {
    const runBackgroundCoachTask = jest.fn(
      async (_input: { instructions: string }) => ({ result: {} }),
    );
    const service = new TodaySuggestionAgentService({
      runBackgroundCoachTask,
    } as never);
    await service.run({
      projection: {
        userId: 'athlete',
        locale: 'zh',
        date: '2026-11-19',
        lightContext: { workoutName: '轻松骑行' },
        todayWorkouts: [],
        requiredToolNames: [],
      } as unknown as TodaySuggestionConstraintProjection,
    });
    const { instructions } = runBackgroundCoachTask.mock.calls[0][0];
    const [rules, facts] = instructions.split('SERVER_PROJECTION_BEGIN');
    expect(rules).not.toMatch(
      /\p{Script=Han}|\p{Script=Hangul}|\p{Script=Hiragana}|\p{Script=Katakana}/u,
    );
    expect(rules).toContain('English example: "if you feel recovered"');
    expect(rules).toContain('Write athlete-facing fields in locale zh');
    expect(facts).toContain('轻松骑行');
  });
  it('accepts the documented feel conditions for sparse optional training', () => {
    const projection = {
      userId: 'user-1',
      locale: 'en',
      date: '2026-11-19',
      constraints: [],
      lightContext: {
        activityCoverage: {
          readyCount: TODAY_SUGGESTION_SPARSE_ACTIVITY_COUNT,
        },
      },
      todayWorkouts: [],
      tomorrowWorkouts: [],
      minutesUntilDayEnd: 300,
      highConcern: false,
    } as unknown as TodaySuggestionConstraintProjection;
    const draft = (reason: string, condition: string) => ({
      headline: 'Optional easy session',
      summary: `${condition} ${reason}`,
      recommendation: { kind: 'TRAIN', durationMinutes: 30, intensity: 'EASY' },
      confidence: 'LOW',
      evidenceCodes: [],
      preferredIntent: 'ASK_COACH',
      secondaryIntents: [],
      tags: [],
      trainingBasis: { kind: 'ADDITIONAL', reason },
    });
    const cases = [
      [
        'This optional additional training fits because recorded load is low.',
        'Only a few activities are recorded, so if you feel recovered, keep it easy.',
      ],
      [
        '这次可选的额外训练合适，因为近期记录的负荷不高。',
        '目前只有少量活动记录，如果你感觉恢复良好，可以轻松练一练。',
      ],
      [
        'Dieses optionale Zusatztraining passt, weil die Belastung niedrig ist und die geringe Trainingslast Raum lässt.',
        'Es gibt nur wenige Aufzeichnungen; wenn du dich erholt fühlst, bleib locker.',
      ],
    ];
    for (const [reason, condition] of cases) {
      expect(() =>
        validateTodaySuggestionDraftForProjection(
          draft(reason, 'Only a few activities are recorded.'),
          projection,
        ),
      ).toThrow(
        expect.objectContaining({ code: 'TRAINING_BASIS_SPARSE_LOAD' }),
      );
      expect(
        validateTodaySuggestionDraftForProjection(
          draft(reason, condition),
          projection,
        ).trainingBasis,
      ).toEqual({ kind: 'ADDITIONAL', reason });
    }
  });
  it('holds the next session fixed when replaying optional recovery evidence', async () => {
    const runBackgroundCoachTask = jest.fn(
      async (_input: { instructions: string }) => ({
        result: {},
        provider: 'test',
        model: 'test-model',
      }),
    );
    const service = new TodaySuggestionAgentService({
      runBackgroundCoachTask,
    } as never);
    const workout = { id: 'intervals-1', name: 'Evening intervals' };
    const projection = {
      userId: 'user-1',
      locale: 'en',
      date: '2026-11-19',
      lightContext: { todayWorkouts: [workout] },
      todayWorkouts: [workout],
      requiredToolNames: [],
    } as unknown as TodaySuggestionConstraintProjection;
    const health = {
      observations: [
        {
          key: 'sleep:last-night',
          date: '2026-11-19',
          metric: 'SLEEP_ASLEEP_SECONDS',
          provider: 'GARMIN',
          value: 14400,
          readiness: {
            completePeriod: 'UNVERIFIED',
            permitsCompleteNightClaim: false,
          },
        },
      ],
    };
    await service.run({ projection });
    await service.run({
      projection: {
        ...projection,
        lightContext: { ...projection.lightContext, sharedFacts: { health } },
      },
    });
    const [withoutHealth, withHealth] = runBackgroundCoachTask.mock.calls.map(
      ([request]) =>
        JSON.parse(
          request.instructions
            .split('SERVER_PROJECTION_BEGIN\n')[1]
            .split('\nSERVER_PROJECTION_END')[0],
        ),
    );
    expect(withoutHealth).toEqual({
      todayWorkouts: [workout],
      triggerReason: 'DAY_ROLLOVER',
    });
    expect(withHealth).toEqual({ ...withoutHealth, sharedFacts: { health } });
  });

  it('passes a stable dedupeKey independent of localTime and minutesUntilDayEnd', async () => {
    const runBackgroundCoachTask = jest.fn(async () => ({
      result: {},
      provider: 'test',
      model: 'test-model',
      runId: 'run-1',
      operationId: 'op-1',
      replayed: false,
    }));
    const service = new TodaySuggestionAgentService({
      runBackgroundCoachTask,
    } as never);
    const base = {
      userId: 'user-1',
      locale: 'en',
      date: '2026-12-24',
      whitelistTriggerHash: 'whitelist-hash-abc',
      todayWorkouts: [],
      requiredToolNames: [],
    };
    await service.run({
      projection: {
        ...base,
        localTime: '08:01',
        minutesUntilDayEnd: 959,
        lightContext: { localTime: '08:01', minutesUntilDayEnd: 959 },
      } as unknown as TodaySuggestionConstraintProjection,
    });
    await service.run({
      projection: {
        ...base,
        localTime: '08:42',
        minutesUntilDayEnd: 918,
        lightContext: { localTime: '08:42', minutesUntilDayEnd: 918 },
      } as unknown as TodaySuggestionConstraintProjection,
    });
    expect(runBackgroundCoachTask.mock.calls[0][0].dedupeKey).toBe(
      'today-suggestion:user-1:en:2026-12-24:whitelist-hash-abc',
    );
    expect(runBackgroundCoachTask.mock.calls[1][0].dedupeKey).toBe(
      runBackgroundCoachTask.mock.calls[0][0].dedupeKey,
    );
  });

  it('instructs a brief conversational coach opener and preserves multi-paragraph summaries through validation', async () => {
    const runBackgroundCoachTask = jest.fn(async (input) => ({
      result: input.validateResult({
        headline: '轻松过渡一下今天',
        summary:
          '昨天那次强度跑后疲劳有所上来，今天没必要硬顶。\n\n要不要先改成轻松慢跑，或者聊聊这周后面怎么重新排课？',
        proactiveSignal: {
          kind: 'OVERLOAD_WARNING',
          suggestedAction: '聊聊是否下调今天强度',
        },
        recommendation: { kind: 'RECOVER' },
        confidence: 'HIGH',
        evidenceCodes: ['RECENT_LOAD'],
        preferredIntent: 'ASK_COACH',
        secondaryIntents: [],
        tags: [],
      }),
      provider: 'test',
      model: 'test-model',
      runId: 'run-2',
      operationId: 'op-2',
      replayed: false,
    }));
    const service = new TodaySuggestionAgentService({
      runBackgroundCoachTask,
    } as never);
    const projection = {
      userId: 'user-1',
      locale: 'zh',
      date: '2026-12-24',
      whitelistTriggerHash: 'hash-natural-voice',
      constraints: [],
      lightContext: {
        load: {
          rolling7DayLoad: 260,
          currentWeekLoad: 120,
          previousWeekLoad: 210,
        },
      },
      todayWorkouts: [],
      tomorrowWorkouts: [],
      requiredToolNames: [],
    } as unknown as TodaySuggestionConstraintProjection;

    const output = await service.run({ projection });
    const { instructions } = runBackgroundCoachTask.mock.calls[0][0];
    expect(instructions).toContain('real human coach');
    expect(instructions).toContain(
      '2-4 short sentences in 1-2 short paragraphs',
    );
    expect(instructions).toContain(
      'never repeat the headline or echo proactiveSignal.suggestedAction verbatim',
    );
    expect(output.draft.summary).toContain('\n\n');
    expect(output.draft.proactiveSignal?.kind).toBe('OVERLOAD_WARNING');
    expect(output.draft.evidenceCodes).toEqual(['RECENT_LOAD']);
  });
});
