import { AiService } from '../ai.service';
import { streamCoachAnswer } from '../core/tool-loop-agent.runtime';
import type { CoachQueryYield } from '../core/coach-query-yield';
import { buildHistoryMessages } from '../core/coach-history-messages';
import type { StoredCoachMessageRow } from '../core/coach-history-messages';
import { planSuitabilityAssessTool } from '../core/tools/planSuitabilityAssess.tool';

jest.mock('../core/coach-upstream.adapter', () => ({
  ...jest.requireActual('../core/coach-upstream.adapter'),
  isCoachUpstreamConfigured: () => true,
  getCoachUpstreamProvider: () => 'openrouter',
}));
jest.mock('../core/tool-loop-agent.runtime', () => ({
  ...jest.requireActual('../core/tool-loop-agent.runtime'),
  streamCoachAnswer: jest.fn(async function* () {
    yield { type: 'result', subtype: 'success', is_error: false, result: '' };
  }),
}));

function fixture() {
  const service = Object.create(AiService.prototype) as AiService;
  const task = {
    stage: 'WAITING_USER',
    lastCalculationId: 'previous',
    revision: 3,
  };
  const protocolReply = jest.fn(async () => ({ status: 'NEEDS_INPUT' }));
  const findFirst = jest.fn(async (_query: unknown) => null as unknown);
  Object.assign(service, {
    logger: { log: jest.fn() },
    aiDataConsent: { assertGranted: jest.fn(async () => undefined) },
    loadCoachContextFromDb: jest.fn(async () => ({ rows: [], summary: '' })),
    fitnessCalculations: {
      currentTask: jest.fn(async () => task),
      protocolReply,
    },
    prisma: { aiCoachMessage: { findFirst } },
  });
  const reply = async (prompt: string, extra: Record<string, unknown> = {}) => {
    const stream = await service.coachStream({
      session: { user: { id: 'athlete' } },
      sid: 'session',
      lang: 'zh',
      prompt,
      signal: new AbortController().signal,
      ...extra,
    } as never);
    const events: CoachQueryYield[] = [];
    for await (const event of stream) events.push(event);
    return events;
  };
  const run = async (prompt: string, extra?: Record<string, unknown>) => {
    await reply(prompt, extra);
    return jest.mocked(streamCoachAnswer).mock.calls.at(-1)![0];
  };
  return { service, run, reply, protocolReply, findFirst };
}

describe('AiService continuation ownership', () => {
  it.each([
    ['en', 'Use this example condition: 如果你感觉恢复良好。', 'en'],
    ['de-DE', 'Recorded workout name: 轻松骑行。', 'de'],
    ['zh-TW', 'Please use the recorded activity facts.', 'zh-hant'],
    ['ja', 'Recorded workout note: 가볍게 운동하세요.', 'ja'],
  ])('keeps background locale %s independent of task data', async (lang, prompt, expected) => {
    const f = fixture();
    const { ctx } = await f.run(prompt, {
      lang,
      executionMode: 'background',
      activeSkillName: 'readiness-check',
      backgroundTask: { taskType: 'TODAY_SUGGESTION', allowedToolNames: [] },
    });
    expect(ctx.lang).toBe(expected);
  });

  it('accepts an unchanged first planning assessment but detects later threshold changes', async () => {
    const f = fixture();
    let ftp = 200;
    const facts = { date: '2026-11-29', timezone: 'UTC', revision: 'stable-facts', status: 'AVAILABLE', health: null, memory: null, limitations: [] };
    Object.assign(f.service, {
      userService: { getPreferredTimezone: async () => 'UTC', getComposedUserProfile: async () => ({ ftp }) },
      coachTools: { zoneRangesProfile: async () => ({}) },
      factContext: { build: async () => facts },
    });
    const { ctx } = await f.run('Build a new plan', { intent: 'plan-builder' });
    const input = { status: 'NEEDS_INPUT', goalSummary: 'Build consistency',
      constraints: { intent: 'FITNESS_BUILD', periodWeeks: 1, maxTrainingDaysPerWeek: 3, maxDailyMinutes: 40, requiredSports: ['RUN'], strengthPreference: 'EXCLUDE' },
      evidence: [{ source: 'PLAN_BRIEF', summary: 'A synthetic plan request' }], missingFacts: [{key:'days',reason:'Need availability'}],
    } as never;
    expect(await planSuitabilityAssessTool.execute(ctx, input)).toMatchObject({ status: 'NEEDS_INPUT' });
    ftp = 230;
    expect(await planSuitabilityAssessTool.execute(ctx, input)).toMatchObject({ code: 'PLAN_EVIDENCE_CHANGED' });
  });
  it('retains the meaning of confirmed choices after more than eight intervening turns', async () => {
    const question = { role: 'ASSISTANT', content: '', message: { content: [{
      type: 'tool_use', id: 'original-question', name: 'AskUserQuestion', input: { questions: [{
        id: 'long-run', question: 'How much time is available for the long run?',
        options: [{ value: 'no_cap', label: 'No availability ceiling', description: 'Coach chooses an appropriate duration.' }],
      }] },
    }] } } as StoredCoachMessageRow;
    const answer = { role: 'USER', content: '', message: { content: [{
      type: 'tool_result', tool_use_id: 'original-question', content: {
        kind: 'coach_question_reply', repliesToAssistantMessageId: 'assistant',
        questionToolUseId: 'original-question', answers: { 'long-run': 'no_cap' }, notes: {},
      },
    }] } } as StoredCoachMessageRow;
    const recent = Array.from({ length: 18 }, (_, index) => ({
      role: index % 2 ? 'ASSISTANT' : 'USER', content: `Later message ${index}`, message: null,
    })) as StoredCoachMessageRow[];
    const findMany = jest.fn(async (query: { where: { OR?: unknown[] } }) =>
      [...(query.where.OR ? [question, answer] : recent.slice(-16))].reverse(),
    );
    const service = Object.create(AiService.prototype);
    Object.assign(service, { prisma: {
      aiCoachSession: { findUnique: async () => ({ summary: '' }) },
      aiCoachMessage: { findMany },
    } });
    const context = await service.loadCoachContextFromDb('athlete', 'owned-session');
    const history = buildHistoryMessages({
      ...context, provider: 'deepseek', thinking: false,
      currentUserMessage: { content: [{ type: 'text', text: 'Continue the plan.' }] },
    });
    const settled = history.find((message) => typeof message.content === 'string' && message.content.includes('settled_question_answers'));
    expect(String(settled?.content)).toContain('No availability ceiling');
    expect(String(settled?.content)).toContain('Coach chooses an appropriate duration.');
    expect(context.rows).toHaveLength(16);
    expect(history.some((message) => message.role === 'assistant' && 'tool_calls' in message)).toBe(false);
    for (const [query] of findMany.mock.calls) expect(query.where).toMatchObject({ userId: 'athlete', sessionId: 'owned-session' });
  });
  const previousFlag = process.env.FITNESS_ASSESSMENT_ENABLED;
  beforeEach(() => {
    process.env.FITNESS_ASSESSMENT_ENABLED = 'true';
    jest.clearAllMocks();
  });
  afterAll(() => {
    if (previousFlag === undefined)
      delete process.env.FITNESS_ASSESSMENT_ENABLED;
    else process.env.FITNESS_ASSESSMENT_ENABLED = previousFlag;
  });

  it.each([
    '今天调整跑步计划',
    '根据最近记录画VO2max趋势',
    'apply a different chart layout',
  ])(
    'leaves a new objective available for model selection despite a pending fitness task: %s',
    async (prompt) => {
      const f = fixture();
      const call = await f.run(prompt);
      expect(call.activeSkill).toBeNull();
      expect(call.ctx.fitnessConfirmation).toBeUndefined();
      expect(call.ctx.fitnessTrackingReply).toBeUndefined();
      expect(f.protocolReply).not.toHaveBeenCalled();
    },
  );

  it('honors a new explicit plan entry rather than a pending fitness task', async () => {
    const f = fixture();
    expect(
      (await f.run('今天调整跑步计划', { intent: 'plan-followup' })).activeSkill
        ?.name,
    ).toBe('schedule-management');
  });

  it.each([{ intent: 'plan-builder' }, {}])('re-reads changed facts before publishing a plan question with entry %j', async (entry) => {
    const f = fixture();
    const oldFacts = {
      date: '2026-11-20',
      timezone: 'UTC',
      status: 'AVAILABLE',
      revision: 'before',
      health: null,
      memory: null,
      limitations: [],
      training: { activityRevision: 'no-runs' },
    };
    const latestFacts = {
      ...oldFacts,
      revision: 'after',
      training: { activityRevision: 'synced-runs' },
    };
    const build = jest
      .fn(async () => latestFacts)
      .mockResolvedValueOnce(oldFacts);
    const bindFactScope = jest.fn(async () => undefined);
    Object.assign(f.service, {
      userService: { getPreferredTimezone: async () => 'UTC', getComposedUserProfile: async () => ({}) },
      coachTools: { zoneRangesProfile: async () => ({}) },
      factContext: { build },
      coachRuns: { bindFactScope, loadPlanSchedule: jest.fn(async () => undefined) },
    });
    const question = {
      id: 'baseline',
      header: 'Running background',
      question: 'How many days do you run?',
      options: [
        { value: 'one', label: 'One', description: 'One day a week' },
        { value: 'two', label: 'Two', description: 'Two days a week' },
      ],
    };
    const terminal = {
      type: 'result',
      subtype: 'success',
      is_error: false,
      result: '',
    } as const;
    jest
      .mocked(streamCoachAnswer)
      .mockImplementationOnce(async function* () {
        yield {
          type: 'assistant',
          message: {
            content: [
              {
                type: 'tool_use',
                id: 'old-question',
                name: 'AskUserQuestion',
                input: {
                  questions: [question],
                  metadata: { skill: 'plan-builder' },
                },
              },
            ],
          },
        };
        yield terminal;
      })
      .mockImplementationOnce(async function* ({ ctx }) {
        ctx.planQuestionReview!.decisions = [
          {
            id: 'baseline',
            outcome: 'ANSWERED',
            reason: 'Recently synced activities answer the baseline question.',
          },
        ];
        yield {
          type: 'assistant',
          message: {
            content: [
              {
                type: 'tool_use',
                id: 'draft',
                name: 'PresentCoachPlanDraft',
                input: { title: 'Starter week' },
              },
            ],
          },
        };
        yield terminal;
      });
    const prompt = 'Build an eight-week running plan with my current training.';
    const events = await f.reply(prompt, {
      ...entry,
      runtimeRunId: 'run',
      currentUserMessageId: 'input',
      operationId: 'operation',
    });
    expect(events.map((event) => event.type)).toEqual(['assistant', 'result']);
    expect(JSON.stringify(events)).toContain('PresentCoachPlanDraft');
    expect(JSON.stringify(events)).not.toContain('old-question');
    expect(streamCoachAnswer).toHaveBeenCalledTimes(2);
    expect(jest.mocked(streamCoachAnswer).mock.calls[0][0].activeSkill?.name).toBe(
      entry.intent,
    );
    const nextCall = jest.mocked(streamCoachAnswer).mock.calls[1][0];
    expect(nextCall.ctx).toMatchObject({
      sid: 'session',
      aiOperationId: 'operation',
      currentUserMessageId: 'input',
      planQuestionReview: { questions: [question] },
    });
    expect(nextCall.coachFacts).toBe(latestFacts);
    expect(
      nextCall.tools.find(({ name }) => name === 'plan.suitability_assess')
        ?.parameters,
    ).toMatchObject({
      required: expect.arrayContaining(['questionReview']),
      properties: {
        questionReview: {
          items: { properties: { id: { enum: ['baseline'] } } },
        },
      },
    });
    expect(JSON.stringify(nextCall.messages)).toContain(prompt);
    expect(JSON.stringify(nextCall.messages)).toContain(
      'Changed evidence: training.',
    );
    expect(bindFactScope.mock.calls).toEqual([
      ['athlete', 'run', expect.objectContaining({ revision: 'before' })],
      ['athlete', 'run', expect.objectContaining({ revision: 'after' })],
    ]);
  });

  it('restores the persisted question owner and its original question', async () => {
    const f = fixture();
    f.findFirst.mockImplementation(async (query: any) =>
      query.where.role === 'ASSISTANT'
        ? {
            message: {
              role: 'assistant',
              content: [
                {
                  type: 'tool_use',
                  id: 'question',
                  name: 'AskUserQuestion',
                  input: {
                    metadata: { skill: 'fitness-assessment' },
                    questions: [
                      { id: 'effort', question: 'Was this a solo test?' },
                    ],
                  },
                },
              ],
            },
          }
        : { id: 'user-message' },
    );
    const call = await f.run('不是测试，只是恢复骑行', {
      intent: 'plan-builder',
      message: {
        content: [
          { type: 'text', text: '不是测试，只是恢复骑行' },
          {
            type: 'tool_result',
            tool_use_id: 'question',
            content: {
              kind: 'coach_question_reply',
              repliesToAssistantMessageId: 'assistant-message',
              questionToolUseId: 'question',
              answers: { effort: 'ordinary' },
              notes: {},
            },
          },
        ],
      },
    });
    expect(call.activeSkill?.name).toBe('fitness-assessment');
    expect(JSON.stringify(call.messages)).toContain('Was this a solo test?');
    expect(f.protocolReply).not.toHaveBeenCalled();
    expect(call.ctx.fitnessConfirmation).toBeUndefined();
  });

  it('retains the existing exact legacy protocol reply path', async () => {
    const f = fixture();
    const call = await f.run('只是轻松骑行');
    expect(call.activeSkill?.name).toBe('fitness-assessment');
    expect(f.protocolReply).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'athlete', sessionId: 'session' }),
      'previous',
      3,
      'ORDINARY',
      'unpersisted-user-turn',
    );
  });
});


it('restores the latest unfinished schedule for an explicit text retry without guessing its assessment', async () => {
  const f = fixture();
  const facts = { date:'2026-11-29',timezone:'UTC',revision:'stable-facts',status:'AVAILABLE',health:null,memory:null,limitations:[] };
  Object.assign(f.service, {
    userService:{getPreferredTimezone:async()=> 'UTC',getComposedUserProfile:async()=>({})},
    coachTools:{zoneRangesProfile:async()=>({})},factContext:{build:async()=>facts},
  });
  const first = await f.run('Build a new plan',{intent:'plan-builder'});
  const evidence = await first.ctx.planScheduling!.readEvidence!(['RUN']);
  const assessmentId='accepted-assessment';
  const checkpoint={version:1,evidenceRevision:evidence.revision,assessment:{
    assessmentId,status:'READY',skillName:'plan-builder',goalSummary:'Original goal',
    constraints:{periodWeeks:44,requiredSports:['RUN']},weekTargets:[],
  },binding:{assessmentId,startDate:'2026-11-30'},accepted:{assessmentId,completedThroughWeek:29,completedWindows:29,templates:[],draft:{title:'Plan',periodWeeks:44,qualityContract:{startDate:'2026-11-30'},workouts:[]}}};
  const previous=jest.fn(async()=>checkpoint);
  Object.assign(f.service,{coachRuns:{loadPlanSchedule:jest.fn(async()=>undefined),loadPreviousPlanSchedule:previous,bindFactScope:jest.fn(async()=>undefined)}});
  const resumed=await f.run('生成失败了，重试',{runtimeRunId:'new-run',runtimeAttemptId:'new-attempt'});
  expect(previous).toHaveBeenCalledWith('athlete','session','new-run');
  expect(resumed.ctx.planSuitability?.stagedPhases?.completedThroughWeek).toBe(29);
  expect(resumed.ctx.planScheduling?.resuming).toBe(true);
  expect(resumed.ctx.planScheduling?.originalStartDate).toBe('2026-11-30');
  facts.revision = 'facts-refreshed-on-a-later-day';
  const later = await f.run('继续', { runtimeRunId: 'later-run', runtimeAttemptId: 'later-attempt' });
  expect(later.ctx.planSuitability?.stagedPhases?.completedThroughWeek).toBe(29);
  expect(later.ctx.planScheduling?.currentFacts).toMatchObject({ athlete: { revision: 'facts-refreshed-on-a-later-day' } });
  previous.mockClear();
  await f.run('请从头生成一个新的半马计划',{runtimeRunId:'another-run',runtimeAttemptId:'another-attempt'});
  expect(previous).not.toHaveBeenCalled();
});
