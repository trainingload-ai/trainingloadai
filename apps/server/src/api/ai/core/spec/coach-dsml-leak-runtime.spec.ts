import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { MockLanguageModelV3, convertArrayToReadableStream } from 'ai/test';
import { streamCoachAnswer } from '../tool-loop-agent.runtime';
import { CoachClientOutputGuard } from '../coach-client-output-guard';
import {
  buildHistoryMessages,
  sanitizeStoredCoachMessageForClient,
} from '../coach-history-messages';
import { COACH_DSML_LEAK_FALLBACK_I18N_KEY } from '../coach-dsml-leak-guard';
import { CoachTurnOrchestrator } from '../../coach-turn-orchestrator.service';
import type { AiToolContext, AiToolDef } from '../tool.types';
import type { CoachQueryYield } from '../coach-query-yield';
import type { CoachUiStreamYield } from '../coach-ui-message-stream';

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

const ZH_FALLBACK_COPY =
  '刚才生成回复时模型格式出现异常，已自动拦截。请再试一次或点击重新生成。';

function createCtx(): AiToolContext {
  return {
    signal: new AbortController().signal,
    lang: 'zh',
    sid: '1bb4beff-test-session',
    session: { user: { id: 'user-1' } },
    userService: { getPreferredTimezone: async () => 'Asia/Shanghai' },
    i18n: {
      t: (key: string) =>
        key === COACH_DSML_LEAK_FALLBACK_I18N_KEY ? ZH_FALLBACK_COPY : key,
    },
  } as unknown as AiToolContext;
}

function makeTextStream(chunks: string[]): Awaited<ReturnType<MockLanguageModelV3['doStream']>> {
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
    name: 'plan_calendar_edit',
    kind: 'read',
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

afterEach(() => {
  jest.clearAllMocks();
});

describe('AI Coach DSML leak runtime interception, corrective retry, fallback, and history cleanup', () => {
  it('intercepts step-2 spaced DSML leak after step-1 plan_calendar_edit, retries once cleanly with prior tool context, and emits zero DSML', async () => {
    const toolExecute = jest.fn(async () => ({
      ok: true,
      draftStatus: 'REVIEWED',
      count: 1,
    }));
    const responses = [
      // Step 1: normal structured tool call
      makeToolCallStream({
        toolCallId: 'call-1',
        toolName: 'plan_calendar_edit',
        input: { action: 'EDIT' },
      }),
      // Step 2: DeepSeek glitches and dumps spaced DSML markup across chunks
      makeTextStream([
        '我继续帮你调整周四课程：< | DS',
        'ML | | calls>< | DSML | | invoke name="plan_calendar_edit">',
        '< | DSML | | parameter name="action">EDIT</ | DSML | | parameter></ | DSML | | invoke></ | DSML | | calls>',
      ]),
      // Automatic corrective retry 1: clean natural language answer
      makeTextStream([
        '已将本周课表调整保存在草稿中，正式课表尚未修改。你可以在下方确认条查看并确认应用。',
      ]),
    ];
    let idx = 0;
    mockModel = new MockLanguageModelV3({
      doStream: async () => responses[idx++] ?? responses[responses.length - 1],
    });

    const events: CoachQueryYield[] = [];
    for await (const ev of streamCoachAnswer({
      ctx: createCtx(),
      tools: [createPlanCalendarTool(toolExecute)],
      messages: [{ role: 'user', content: '把周三的训练挪到周四' }],
    })) {
      events.push(ev);
    }

    expect(toolExecute).toHaveBeenCalledTimes(1);
    expect(mockModel.doStreamCalls).toHaveLength(3);

    // Retry call receives the corrective system instruction + prior tool call/result, never the leaked DSML.
    const retryPrompt = mockModel.doStreamCalls[2].prompt;
    const retrySystemText = JSON.stringify(
      retryPrompt.filter((m) => m.role === 'system'),
    );
    const retryNonSystemText = JSON.stringify(
      retryPrompt.filter((m) => m.role !== 'system'),
    );
    expect(retrySystemText).toContain('CRITICAL FORMAT CORRECTION');
    expect(retryNonSystemText).toContain('plan_calendar_edit');
    expect(retryNonSystemText).not.toContain('DSML');

    const emittedText = events
      .filter(
        (ev): ev is Extract<CoachQueryYield, { type: 'stream_event' }> =>
          ev.type === 'stream_event' && ev.event.type === 'text_delta',
      )
      .map((ev) => (ev.event.type === 'text_delta' ? ev.event.text : ''))
      .join('');
    expect(emittedText).toBe(
      '已将本周课表调整保存在草稿中，正式课表尚未修改。你可以在下方确认条查看并确认应用。',
    );
    expect(emittedText).not.toContain('DSML');

    const result = events.find((ev) => ev.type === 'result');
    expect(result).toMatchObject({
      type: 'result',
      subtype: 'success',
      is_error: false,
      result: emittedText,
    });
  });

  it('allows corrective retry to execute a real structured tool call and finish the loop cleanly', async () => {
    const toolExecute = jest.fn(async () => ({
      ok: true,
      updated: true,
    }));
    const responses = [
      // Attempt 0: model leaks DSML instead of invoking the tool
      makeTextStream([
        '<｜DSML｜function_calls><｜DSML｜invoke name="plan_calendar_edit"><｜DSML｜parameter name="action">EDIT</｜DSML｜parameter></｜DSML｜invoke></｜DSML｜function_calls>',
      ]),
      // Corrective retry step 1: invokes structured tool properly
      makeToolCallStream({
        toolCallId: 'call-retry-1',
        toolName: 'plan_calendar_edit',
        input: { action: 'EDIT' },
      }),
      // Corrective retry step 2: clean final reply
      makeTextStream(['已经按你的要求更新了编辑草稿，请确认后应用。']),
    ];
    let idx = 0;
    mockModel = new MockLanguageModelV3({
      doStream: async () => responses[idx++] ?? responses[responses.length - 1],
    });

    const events: CoachQueryYield[] = [];
    for await (const ev of streamCoachAnswer({
      ctx: createCtx(),
      tools: [createPlanCalendarTool(toolExecute)],
      messages: [{ role: 'user', content: '帮我修改周四课程' }],
    })) {
      events.push(ev);
    }

    expect(toolExecute).toHaveBeenCalledTimes(1);
    expect(mockModel.doStreamCalls).toHaveLength(3);
    const result = events.find((ev) => ev.type === 'result');
    expect(result).toMatchObject({
      type: 'result',
      is_error: false,
      result: '已经按你的要求更新了编辑草稿，请确认后应用。',
    });
    expect(JSON.stringify(events)).not.toContain('DSML');
  });

  it('stops after 1 retry and returns gentle localized fallback when retry still leaks DSML', async () => {
    const responses = [
      makeTextStream([
        '< | DSML | | calls>< | DSML | | invoke name="plan_calendar_edit">',
      ]),
      makeTextStream([
        '<｜DSML｜function_calls><｜DSML｜invoke name="plan_calendar_edit"></｜DSML｜invoke></｜DSML｜function_calls>',
      ]),
      makeTextStream(['should never be called a 3rd time']),
    ];
    let idx = 0;
    mockModel = new MockLanguageModelV3({
      doStream: async () => responses[idx++] ?? responses[responses.length - 1],
    });

    const events: CoachQueryYield[] = [];
    for await (const ev of streamCoachAnswer({
      ctx: createCtx(),
      tools: [],
      messages: [{ role: 'user', content: '调整本周计划' }],
    })) {
      events.push(ev);
    }

    // Bounded to initial attempt + 1 corrective retry (never infinite loop).
    expect(mockModel.doStreamCalls).toHaveLength(2);
    const textDeltas = events.filter(
      (ev) => ev.type === 'stream_event' && ev.event.type === 'text_delta',
    );
    expect(textDeltas).toHaveLength(0);
    expect(JSON.stringify(events)).not.toContain('DSML');

    const result = events.find((ev) => ev.type === 'result');
    expect(result).toEqual({
      type: 'result',
      subtype: 'error_during_execution',
      is_error: true,
      error_code: 'business',
      result: ZH_FALLBACK_COPY,
    });
  });

  it('returns gentle localized fallback when corrective retry produces no visible text', async () => {
    const responses = [
      makeTextStream(['<|DSML|function_calls><|DSML|invoke name="x">']),
      makeTextStream(['   ']),
    ];
    let idx = 0;
    mockModel = new MockLanguageModelV3({
      doStream: async () => responses[idx++] ?? responses[responses.length - 1],
    });

    const events: CoachQueryYield[] = [];
    for await (const ev of streamCoachAnswer({
      ctx: createCtx(),
      tools: [],
      messages: [{ role: 'user', content: '调整本周计划' }],
    })) {
      events.push(ev);
    }

    expect(mockModel.doStreamCalls).toHaveLength(2);
    const result = events.find((ev) => ev.type === 'result');
    expect(result).toEqual({
      type: 'result',
      subtype: 'error_during_execution',
      is_error: true,
      error_code: 'business',
      result: ZH_FALLBACK_COPY,
    });
  });

  it('CoachClientOutputGuard blocks cross-chunk DSML in real-time SSE and converts leaked empty turn to gentle fallback', () => {
    const i18n = {
      t: jest.fn((key: string) =>
        key === COACH_DSML_LEAK_FALLBACK_I18N_KEY ? ZH_FALLBACK_COPY : key,
      ),
    };
    const guard = new CoachClientOutputGuard(i18n as never, 'zh', {
      model: 'deepseek-flash',
      sessionId: 'sid-1',
    });

    expect(
      guard.handle({
        type: 'stream_event',
        event: { type: 'text_delta', text: '< | DS' },
      }),
    ).toBeNull();
    expect(
      guard.handle({
        type: 'stream_event',
        event: {
          type: 'text_delta',
          text: 'ML | | calls>< | DSML | | invoke name="plan_calendar_edit">',
        },
      }),
    ).toBeNull();
    expect(guard.hasDsmlLeak).toBe(true);
    expect(guard.flushPendingText()).toBeNull();
    expect(
      guard.handle({
        type: 'result',
        subtype: 'success',
        is_error: false,
        result: '< | DSML | | calls>',
      }),
    ).toEqual({
      type: 'result',
      subtype: 'error_during_execution',
      is_error: true,
      error_code: 'business',
      result: ZH_FALLBACK_COPY,
    });
  });

  it('CoachTurnOrchestrator never persists raw DSML to DB when stream leaks DSML', async () => {
    const leakedEvents: CoachUiStreamYield[] = [
      {
        type: 'stream_event',
        event: { type: 'text_delta', text: '< | DS' },
      },
      {
        type: 'stream_event',
        event: {
          type: 'text_delta',
          text: 'ML | | calls>< | DSML | | invoke name="plan_calendar_edit">',
        },
      },
      {
        type: 'result',
        subtype: 'success',
        is_error: false,
        result: '< | DSML | | calls>',
      },
    ];

    const emitted: CoachUiStreamYield[] = [];
    const aiService = {
      coachAppendUserTurn: jest.fn(async () => 'sid-1'),
      coachAppendAssistantTurn: jest.fn(async () => 'msg-assistant'),
      coachAppendTurnFailure: jest.fn(async () => undefined),
      coachStream: jest.fn(async () =>
        (async function* () {
          for (const ev of leakedEvents) yield ev;
        })(),
      ),
    };
    const orchestrator = Object.assign(
      Object.create(CoachTurnOrchestrator.prototype),
      {
        logger: {
          log: jest.fn(),
          warn: jest.fn(),
          error: jest.fn(),
          debug: jest.fn(),
        },
        aiService,
        aiUsage: { recordUsageEvent: jest.fn(async () => undefined) },
        operations: {
          peekReplay: jest.fn(async () => ({ replay: false })),
          begin: jest.fn(async () => ({ replay: false })),
          heartbeat: jest.fn(async () => undefined),
          fail: jest.fn(async () => undefined),
          complete: jest.fn(async () => ({ operationId: 'op-1', status: 'COMPLETED' })),
          markDelivered: jest.fn(async () => undefined),
          updateKind: jest.fn(async () => undefined),
        },
        i18n: {
          t: jest.fn((key: string) =>
            key === COACH_DSML_LEAK_FALLBACK_I18N_KEY ? ZH_FALLBACK_COPY : key,
          ),
        },
        coachBranching: {
          decisionConversationBranch: jest.fn(async () => null),
          appendBranchMessage: jest.fn(async () => undefined),
        },
        aiDataConsent: { assertGranted: jest.fn(async () => undefined) },
        coachRuns: {
          assertLegacyInput: jest.fn(async () => undefined),
          recoverStaleOperation: jest.fn(async () => false),
        },
        assessmentCases: { assertBoundRequest: jest.fn(async () => undefined) },
        todayGuidance: { resolve: jest.fn() },
        planStarts: { calendarCoachSession: jest.fn(async () => null) },
      },
    ) as CoachTurnOrchestrator;

    await orchestrator.run({
      userId: 'user-1',
      session: { user: { id: 'user-1' } } as never,
      body: {
        sid: 'sid-1',
        lang: 'zh',
        operationId: 'op-1',
        q: '调整周三训练',
      },
      sink: {
        start: jest.fn(),
        emit: async (ev) => {
          emitted.push(ev);
        },
        end: jest.fn(),
        isClosed: () => false,
        onClose: jest.fn(),
        offClose: jest.fn(),
      },
    });

    expect(aiService.coachAppendAssistantTurn).not.toHaveBeenCalled();
    expect(aiService.coachAppendTurnFailure).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'business',
        content: ZH_FALLBACK_COPY,
      }),
    );
    expect(JSON.stringify(emitted)).not.toContain('DSML');
    expect(emitted.at(-1)).toMatchObject({
      type: 'result',
      is_error: true,
      error_code: 'business',
      result: ZH_FALLBACK_COPY,
    });
  });

  it('sanitizes historical polluted messages on client read and strips DSML from LLM history context', () => {
    const pollutedPure =
      '< | DSML | | calls>< | DSML | | invoke name="plan_calendar_edit">< | DSML | | parameter name="edits">[]</ | DSML | | parameter></ | DSML | | invoke></ | DSML | | calls>';
    const pollutedWithPrefix =
      '我已查看本周课表。\n<｜DSML｜function_calls><｜DSML｜invoke name="plan_calendar_edit"></｜DSML｜invoke></｜DSML｜function_calls>';

    const sanitizedPure = sanitizeStoredCoachMessageForClient(
      {
        kind: 'ui_message',
        version: 2,
        role: 'assistant',
        parts: [{ type: 'text', text: pollutedPure }],
        legacyMessage: { content: [{ type: 'text', text: pollutedPure }] },
      },
      'zh',
      true,
      undefined,
      ZH_FALLBACK_COPY,
    );
    expect(JSON.stringify(sanitizedPure)).not.toContain('DSML');
    expect(sanitizedPure).toMatchObject({
      parts: [{ type: 'text', text: ZH_FALLBACK_COPY }],
      legacyMessage: { content: [{ type: 'text', text: ZH_FALLBACK_COPY }] },
    });

    const sanitizedPrefixed = sanitizeStoredCoachMessageForClient(
      {
        kind: 'ui_message',
        version: 2,
        role: 'assistant',
        parts: [{ type: 'text', text: pollutedWithPrefix }],
      },
      'zh',
      true,
      undefined,
      ZH_FALLBACK_COPY,
    );
    expect(JSON.stringify(sanitizedPrefixed)).not.toContain('DSML');
    expect(sanitizedPrefixed).toMatchObject({
      parts: [{ type: 'text', text: `我已查看本周课表。\n\n${ZH_FALLBACK_COPY}` }],
    });

    // Historical LLM context strips DSML completely so the model never imitates it.
    const history = buildHistoryMessages({
      provider: 'deepseek',
      thinking: false,
      rows: [
        { role: 'USER', content: '调整课表', message: null },
        {
          role: 'ASSISTANT',
          content: pollutedPure,
          message: {
            kind: 'ui_message',
            version: 2,
            role: 'assistant',
            parts: [{ type: 'text', text: pollutedPure }],
            legacyMessage: { content: [{ type: 'text', text: pollutedPure }] },
          },
        },
        { role: 'USER', content: '再看一次', message: null },
        {
          role: 'ASSISTANT',
          content: pollutedWithPrefix,
          message: {
            kind: 'ui_message',
            version: 2,
            role: 'assistant',
            parts: [{ type: 'text', text: pollutedWithPrefix }],
            legacyMessage: {
              content: [{ type: 'text', text: pollutedWithPrefix }],
            },
          },
        },
      ],
      currentUserMessage: { content: [{ type: 'text', text: '现在呢？' }] },
    });

    expect(JSON.stringify(history)).not.toContain('DSML');
    const assistantTexts = history
      .filter((m) => m.role === 'assistant')
      .map((m) => m.content);
    expect(assistantTexts).toEqual(['我已查看本周课表。']);
  });
});
