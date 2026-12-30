import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { MockLanguageModelV3, convertArrayToReadableStream } from 'ai/test';
import {
  deduplicateScheduleSnapshotsInModelMessages,
  detectRepeatedToolFailureLoop,
  streamCoachAnswer,
} from '../tool-loop-agent.runtime';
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
      data: {
        errorCategory: 'model_format_blocked',
        reason: 'dsml_leak',
      },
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
      data: {
        errorCategory: 'model_format_blocked',
        reason: 'dsml_leak',
      },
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

  it('I-16: DSML corrective retry inherits deliveryOnly=true after READY plan_calendar_edit and uses delivery-only correction prompt', async () => {
    const toolExecute = jest.fn(async () => ({
      id: '23fdaf75-71cf-47e9-8fe3-5b51708475d9',
      planId: 'plan-1',
      revision: 4,
      requestedAction: 'EDIT',
      stage: 'READY',
      changes: 25,
      edits: [{ draftItemId: 'item-1', kind: 'ADD', name: 'Easy Run 30 min' }],
    }));
    const responses = [
      makeToolCallStream({
        toolCallId: 'call-ready-1',
        toolName: 'plan_calendar_edit',
        input: { action: 'EDIT' },
      }),
      makeTextStream([
        '< | DSML | | calls>< | DSML | | invoke name="plan_calendar_edit"></ | DSML | | invoke></ | DSML | | calls>',
      ]),
      makeTextStream([
        '已为你暂存 6 周基础跑计划草稿，请在下方确认条中查看并确认应用。',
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
      messages: [{ role: 'user', content: '删除现有 6 节课并建 6 周基础跑计划' }],
    })) {
      events.push(ev);
    }

    expect(toolExecute).toHaveBeenCalledTimes(1);
    expect(mockModel.doStreamCalls).toHaveLength(3);
    const retryCall = mockModel.doStreamCalls[2];
    expect(retryCall.toolChoice).toEqual({ type: 'none' });
    const retrySystem = JSON.stringify(
      retryCall.prompt.filter((m) => m.role === 'system'),
    );
    expect(retrySystem).toContain('Tool calls are disabled for this final response');
    expect(retrySystem).not.toContain('If you still need to run a tool');
    const result = events.find((ev) => ev.type === 'result');
    expect(result).toMatchObject({
      type: 'result',
      subtype: 'success',
      is_error: false,
    });
  });

  it('I-16: falls back to change summary instead of business/empty error when DSML retry emits no visible text after READY draft', async () => {
    const toolExecute = jest.fn(async () => ({
      id: '23fdaf75-71cf-47e9-8fe3-5b51708475d9',
      planId: 'plan-1',
      revision: 4,
      requestedAction: 'EDIT',
      stage: 'READY',
      changes: 25,
      edits: [{ draftItemId: 'item-1', kind: 'ADD', name: 'Easy Run 30 min' }],
    }));
    const responses = [
      makeToolCallStream({
        toolCallId: 'call-ready-2',
        toolName: 'plan_calendar_edit',
        input: { action: 'EDIT' },
      }),
      makeTextStream(['<｜DSML｜function_calls><｜DSML｜invoke name="plan_calendar_edit">']),
      makeTextStream(['   ']),
    ];
    let idx = 0;
    mockModel = new MockLanguageModelV3({
      doStream: async () => responses[idx++] ?? responses[responses.length - 1],
    });

    const events: CoachQueryYield[] = [];
    for await (const ev of streamCoachAnswer({
      ctx: createCtx(),
      tools: [createPlanCalendarTool(toolExecute)],
      messages: [{ role: 'user', content: '调整 6 周课表' }],
    })) {
      events.push(ev);
    }

    const result = events.find((ev) => ev.type === 'result') as
      | { is_error?: boolean; result?: string; error_code?: string }
      | undefined;
    expect(result?.is_error).toBe(false);
    expect(result?.error_code).toBeUndefined();
    expect(String(result?.result ?? '').trim().length).toBeGreaterThan(0);
    expect(String(result?.result ?? '')).not.toContain(ZH_FALLBACK_COPY);
  });

  it('I-16: breaks EDIT(fail) <-> READ(ok) oscillation loop after 2 identical business errors', async () => {
    expect(
      detectRepeatedToolFailureLoop([
        {
          toolResults: [
            {
              toolName: 'plan_calendar_edit',
              output: {
                error: 'Reload the current working draft before continuing',
                code: 'CALENDAR_DRAFT_REVISION_MISMATCH',
                stage: 'execute',
              },
            },
          ],
        },
        {
          toolResults: [
            {
              toolName: 'plan_calendar_edit',
              output: {
                id: 'draft-1',
                revision: 4,
                stage: 'EDITING',
                requestedAction: 'READ',
              },
            },
          ],
        },
        {
          toolResults: [
            {
              toolName: 'plan_calendar_edit',
              output: {
                error: 'Reload the current working draft before continuing',
                code: 'CALENDAR_DRAFT_REVISION_MISMATCH',
                stage: 'execute',
              },
            },
          ],
        },
      ]),
    ).toMatchObject({
      toolName: 'plan_calendar_edit',
      code: 'CALENDAR_DRAFT_REVISION_MISMATCH',
      count: 2,
    });

    let callNum = 0;
    const toolExecute = jest.fn(async (_ctx, input: { action?: string }) => {
      callNum += 1;
      if (input?.action === 'READ') {
        return {
          id: 'draft-1',
          revision: 4,
          stage: 'EDITING',
          requestedAction: 'READ',
          edits: [],
        };
      }
      return {
        error: 'Reload the current working draft before continuing',
        code: 'CALENDAR_DRAFT_REVISION_MISMATCH',
        stage: 'execute',
      };
    });
    const responses = [
      makeToolCallStream({
        toolCallId: 'c1',
        toolName: 'plan_calendar_edit',
        input: { action: 'EDIT' },
      }),
      makeToolCallStream({
        toolCallId: 'c2',
        toolName: 'plan_calendar_edit',
        input: { action: 'READ' },
      }),
      makeToolCallStream({
        toolCallId: 'c3',
        toolName: 'plan_calendar_edit',
        input: { action: 'EDIT' },
      }),
      makeTextStream(['当前草稿版本发生冲突，我已停止重试。']),
    ];
    let idx = 0;
    mockModel = new MockLanguageModelV3({
      doStream: async () => responses[idx++] ?? responses[responses.length - 1],
    });

    const events: CoachQueryYield[] = [];
    for await (const ev of streamCoachAnswer({
      ctx: createCtx(),
      tools: [createPlanCalendarTool(toolExecute)],
      messages: [{ role: 'user', content: '修改课表' }],
    })) {
      events.push(ev);
    }

    expect(callNum).toBe(3);
    expect(mockModel.doStreamCalls).toHaveLength(4);
    expect(mockModel.doStreamCalls[3].toolChoice).toEqual({ type: 'none' });
    const result = events.find((ev) => ev.type === 'result');
    expect(result).toMatchObject({
      type: 'result',
      subtype: 'success',
      is_error: false,
      result: '当前草稿版本发生冲突，我已停止重试。',
    });
  });

  it('I-16: deduplicates earlier schedule/draft snapshots within the same turn while keeping the latest intact', () => {
    const single = [
      {
        role: 'tool' as const,
        content: [
          {
            type: 'tool-result' as const,
            toolCallId: 'c1',
            toolName: 'plan_calendar_edit',
            output: {
              type: 'text' as const,
              value: JSON.stringify({
                id: 'draft-1',
                revision: 4,
                stage: 'READY',
                edits: [{ draftItemId: 'a1' }],
              }),
            },
          },
        ],
      },
    ];
    const singleOut = deduplicateScheduleSnapshotsInModelMessages(single);
    expect(singleOut.compactedCount).toBe(0);
    expect(singleOut.messages).toBe(single);

    const multi = [
      ...single,
      {
        role: 'tool' as const,
        content: [
          {
            type: 'tool-result' as const,
            toolCallId: 'c2',
            toolName: 'plan_calendar_edit',
            output: {
              type: 'text' as const,
              value: JSON.stringify({
                id: 'draft-1',
                revision: 5,
                stage: 'READY',
                edits: [{ draftItemId: 'a1' }, { draftItemId: 'a2' }],
              }),
            },
          },
        ],
      },
    ];
    const multiOut = deduplicateScheduleSnapshotsInModelMessages(multi);
    expect(multiOut.compactedCount).toBe(1);
    const firstVal = JSON.parse(
      ((multiOut.messages[0].content as any)[0].output as { value: string })
        .value,
    );
    const secondVal = JSON.parse(
      ((multiOut.messages[1].content as any)[0].output as { value: string })
        .value,
    );
    expect(firstVal).toMatchObject({
      superseded: true,
      tool: 'plan_calendar_edit',
      draftId: 'draft-1',
      revision: 4,
      stage: 'READY',
    });
    expect(firstVal.edits).toBeUndefined();
    expect(secondVal.revision).toBe(5);
    expect(secondVal.edits).toHaveLength(2);
  });
});
