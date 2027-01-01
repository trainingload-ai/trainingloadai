import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { MockLanguageModelV3, convertArrayToReadableStream } from 'ai/test';
import { streamCoachAnswer } from '../tool-loop-agent.runtime';
import { COACH_UNBACKED_ACTION_PROMISE_ERROR_CATEGORY } from '../coach-visible-output-policy';
import type { AiToolContext, AiToolDef } from '../tool.types';
import type { CoachQueryYield } from '../coach-query-yield';

let mockModel: MockLanguageModelV3;

jest.mock('../coach-upstream.adapter', () => ({
  ...jest.requireActual<typeof import('../coach-upstream.adapter')>(
    '../coach-upstream.adapter',
  ),
  getCoachModel: () => 'deepseek-flash',
  getCoachUpstreamProvider: () => 'deepseek',
  createCoachLanguageModel: () => mockModel,
  getCoachBaseUrlForLog: () => 'https://api.deepseek.com',
}));

type StreamChunk =
  Awaited<
    ReturnType<MockLanguageModelV3['doStream']>
  >['stream'] extends ReadableStream<infer T>
    ? T
    : never;

const usage = {
  inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 24, text: 24, reasoning: 0 },
};

function createCtx(overrides?: Partial<AiToolContext>): AiToolContext {
  return {
    signal: new AbortController().signal,
    lang: 'zh',
    sid: 'fact-guidance-i30-test',
    session: { user: { id: 'user-i30' } },
    userService: { getPreferredTimezone: async () => 'Asia/Shanghai' },
    i18n: { t: (key: string) => key },
    ...overrides,
  } as unknown as AiToolContext;
}

function makeTextStream(
  chunks: string[],
): Awaited<ReturnType<MockLanguageModelV3['doStream']>> {
  const parts: StreamChunk[] = [{ type: 'text-start', id: 'txt-1' }];
  for (const delta of chunks) {
    parts.push({ type: 'text-delta', id: 'txt-1', delta });
  }
  parts.push(
    { type: 'text-end', id: 'txt-1' },
    {
      type: 'finish',
      finishReason: { unified: 'stop', raw: 'stop' },
      usage,
    },
  );
  return { stream: convertArrayToReadableStream(parts) };
}

function makeToolCallStream(args: {
  toolCallId: string;
  toolName: string;
  input: Record<string, unknown>;
}): Awaited<ReturnType<MockLanguageModelV3['doStream']>> {
  return {
    stream: convertArrayToReadableStream([
      {
        type: 'tool-call',
        toolCallId: args.toolCallId,
        toolName: args.toolName,
        input: JSON.stringify(args.input),
      },
      {
        type: 'finish',
        finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
        usage,
      },
    ] as StreamChunk[]),
  };
}

function createPlanCalendarTool(execute: AiToolDef['execute']): AiToolDef {
  return {
    name: 'plan.calendar_edit',
    aliases: ['plan_calendar_edit'],
    kind: 'draft',
    cost: 'low',
    description: 'Edit calendar draft',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string' },
      },
      additionalProperties: false,
    },
    execute,
  };
}

function collectEmittedText(events: CoachQueryYield[]): string {
  return events
    .filter(
      (ev): ev is Extract<CoachQueryYield, { type: 'stream_event' }> =>
        ev.type === 'stream_event' && ev.event.type === 'text_delta',
    )
    .map((ev) => (ev.event.type === 'text_delta' ? ev.event.text : ''))
    .join('');
}

afterEach(() => {
  jest.clearAllMocks();
});

describe('I-30 unbacked action-promise runtime guard and self-healing retry', () => {
  it('UT-01: intercepts Turn-4 hallucination with 0 tool calls, retries once with correction, invokes plan.calendar_edit, and never leaks hallucinated prose', async () => {
    const toolExecute = jest.fn(async () => ({
      id: 'draft-1',
      planId: 'plan-1',
      revision: 1,
      stage: 'READY',
      requestedAction: 'EDIT',
      edits: [
        { kind: 'ADD', candidateKey: 'c1', targetDate: '2027-01-01' },
        { kind: 'UPDATE', workoutId: 'w2', targetDate: '2027-01-03' },
      ],
      workouts: {},
      progress: { completed: 2, total: 2 },
      updatedAt: '2027-01-01T03:07:20Z',
    }));

    const hallucinated =
      '我现在就把这两处改动放到日历上：今天加 20 分钟补跑，明天那次 30 分钟挪到周日。你在下面的确认栏点确认后生效。';
    const groundedFinal =
      '已将两处调整加入日历草稿：今天新增 20 分钟轻松补跑，原定明天的 30 分钟轻松跑改期到周日。请在下方的确认栏确认生效。';

    const responses = [
      // Attempt 0: model hallucinates calendar edit with 0 tool calls
      makeTextStream([hallucinated]),
      // Corrective retry step 1: model invokes plan_calendar_edit properly
      makeToolCallStream({
        toolCallId: 'call-edit-1',
        toolName: 'plan_calendar_edit',
        input: { action: 'EDIT' },
      }),
      // Corrective retry step 2: grounded delivery summary
      makeTextStream([groundedFinal]),
    ];
    let idx = 0;
    mockModel = new MockLanguageModelV3({
      doStream: async () => responses[idx++] ?? responses[responses.length - 1],
    });

    const events: CoachQueryYield[] = [];
    for await (const ev of streamCoachAnswer({
      ctx: createCtx(),
      tools: [createPlanCalendarTool(toolExecute)],
      messages: [
        {
          role: 'user',
          content: '或者我们今天补，然后把明天的训练挪动到后天？ 也就是周日',
        },
      ],
    })) {
      events.push(ev);
    }

    expect(toolExecute).toHaveBeenCalledTimes(1);
    expect(mockModel.doStreamCalls).toHaveLength(3);

    // Retry call must include the runtime correction instruction in system prompt.
    const retrySystemText = JSON.stringify(
      mockModel.doStreamCalls[1].prompt.filter((m) => m.role === 'system'),
    );
    expect(retrySystemText).toContain('CRITICAL RUNTIME CORRECTION');

    const emittedText = collectEmittedText(events);
    expect(emittedText).toBe(groundedFinal);
    expect(emittedText).not.toContain('我现在就把这两处改动放到日历上');

    const result = events.find((ev) => ev.type === 'result');
    expect(result).toMatchObject({
      type: 'result',
      subtype: 'success',
      is_error: false,
      result: groundedFinal,
    });
  });

  it('UT-02: allows Turn-3 prospective offer question without triggering retry', async () => {
    const turn3Offer =
      '要我现在把这 20 分钟加到今天日历上吗？加完你在下面的确认栏点一下确认就生效。';
    mockModel = new MockLanguageModelV3({
      doStream: async () => makeTextStream([turn3Offer]),
    });

    const events: CoachQueryYield[] = [];
    for await (const ev of streamCoachAnswer({
      ctx: createCtx(),
      tools: [createPlanCalendarTool(jest.fn(async () => ({})))],
      messages: [{ role: 'user', content: '我今天漏练了怎么办？' }],
    })) {
      events.push(ev);
    }

    expect(mockModel.doStreamCalls).toHaveLength(1);
    expect(collectEmittedText(events)).toBe(turn3Offer);
    expect(events.find((ev) => ev.type === 'result')).toMatchObject({
      type: 'result',
      subtype: 'success',
      is_error: false,
      result: turn3Offer,
    });
  });

  it('UT-03: returns safe localized fallback after 1 corrective retry still produces an unbacked promise', async () => {
    const hallucinated =
      '我现在就把这两处改动放到日历上：今天加 20 分钟补跑。你在下面的确认栏点确认后生效。';
    const responses = [
      makeTextStream([hallucinated]),
      makeTextStream([hallucinated]),
      makeTextStream(['should never be called a 3rd time']),
    ];
    let idx = 0;
    mockModel = new MockLanguageModelV3({
      doStream: async () => responses[idx++] ?? responses[responses.length - 1],
    });

    const events: CoachQueryYield[] = [];
    for await (const ev of streamCoachAnswer({
      ctx: createCtx(),
      tools: [createPlanCalendarTool(jest.fn(async () => ({})))],
      messages: [{ role: 'user', content: '把明天的训练挪到周日' }],
    })) {
      events.push(ev);
    }

    expect(mockModel.doStreamCalls).toHaveLength(2);
    expect(collectEmittedText(events)).toBe('');
    const result = events.find((ev) => ev.type === 'result');
    expect(result).toMatchObject({
      type: 'result',
      subtype: 'error_during_execution',
      is_error: true,
      error_code: 'business',
      data: {
        errorCategory: COACH_UNBACKED_ACTION_PROMISE_ERROR_CATEGORY,
        reason: 'staged_calendar_action_claim',
      },
    });
    expect((result as { result?: string }).result).toContain(
      '尚未写入待确认草稿',
    );
  });

  it('still catches unbacked action promise when only plan.calendar_edit(READ) was called', async () => {
    const toolExecute = jest.fn(async (_ctx, input: { action: string }) => {
      if (input.action === 'READ') {
        return {
          id: '',
          planId: 'plan-1',
          revision: 0,
          stage: 'DISCARDED',
          requestedAction: 'READ',
          edits: [],
          workouts: {},
          progress: { completed: 0, total: 0 },
          updatedAt: '2027-01-01T03:07:20Z',
        };
      }
      return {
        id: 'draft-2',
        planId: 'plan-1',
        revision: 1,
        stage: 'READY',
        requestedAction: 'EDIT',
        edits: [{ kind: 'ADD', candidateKey: 'c1', targetDate: '2027-01-01' }],
        workouts: {},
        progress: { completed: 1, total: 1 },
        updatedAt: '2027-01-01T03:07:22Z',
      };
    });

    const responses = [
      makeToolCallStream({
        toolCallId: 'call-read-1',
        toolName: 'plan_calendar_edit',
        input: { action: 'READ' },
      }),
      makeTextStream(['已为你把补跑放到日历草稿里，请在下方确认栏点确认。']),
      makeToolCallStream({
        toolCallId: 'call-edit-2',
        toolName: 'plan_calendar_edit',
        input: { action: 'EDIT' },
      }),
      makeTextStream(['已生成今日 20 分钟补跑草稿，请在下方确认栏点击确认。']),
    ];
    let idx = 0;
    mockModel = new MockLanguageModelV3({
      doStream: async () => responses[idx++] ?? responses[responses.length - 1],
    });

    const events: CoachQueryYield[] = [];
    for await (const ev of streamCoachAnswer({
      ctx: createCtx(),
      tools: [createPlanCalendarTool(toolExecute as never)],
      messages: [{ role: 'user', content: '今天加 20 分钟补跑' }],
    })) {
      events.push(ev);
    }

    expect(toolExecute).toHaveBeenCalledTimes(2);
    expect(collectEmittedText(events)).toBe(
      '已生成今日 20 分钟补跑草稿，请在下方确认栏点击确认。',
    );
  });

  it('allows confirmation-bar explanation when pre-existing pending changes exist at turn start', async () => {
    const reply = '你直接在下面的确认栏点击确认变更即可生效。';
    mockModel = new MockLanguageModelV3({
      doStream: async () => makeTextStream([reply]),
    });

    const ctx = createCtx({
      planService: { getPrimaryPlanId: async () => 'plan-1' } as never,
      calendarDrafts: {
        current: async () => ({
          id: 'draft-existing',
          planId: 'plan-1',
          revision: 2,
          stage: 'READY',
          edits: [
            { kind: 'ADD', candidateKey: 'c1', targetDate: '2027-01-01' },
          ],
          workouts: {},
          progress: { completed: 1, total: 1 },
          updatedAt: '2027-01-01T03:00:00Z',
        }),
      } as never,
    });

    const events: CoachQueryYield[] = [];
    for await (const ev of streamCoachAnswer({
      ctx,
      tools: [createPlanCalendarTool(jest.fn(async () => ({})))],
      messages: [{ role: 'user', content: '我怎么确认刚才的调整？' }],
    })) {
      events.push(ev);
    }

    expect(mockModel.doStreamCalls).toHaveLength(1);
    expect(collectEmittedText(events)).toBe(reply);
  });
});
