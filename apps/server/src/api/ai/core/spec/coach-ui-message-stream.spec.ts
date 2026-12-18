import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { EventEmitter } from 'node:events';
import type { ServerResponse } from 'node:http';
import {
  COACH_SSE_KEEPALIVE_FRAME,
  COACH_SSE_KEEPALIVE_INTERVAL_MS,
  coachQueryYieldsToUIMessageStream,
  pipeCoachQueryYieldsToUIMessageResponse,
} from '../coach-ui-message-stream';
import type { CoachUiStreamYield } from '../coach-ui-message-stream';

async function* fromEvents(events: CoachUiStreamYield[]) {
  for (const event of events) {
    yield event;
  }
}

async function collectChunks(events: CoachUiStreamYield[]) {
  const stream = coachQueryYieldsToUIMessageStream(fromEvents(events));
  const reader = stream.getReader();
  const chunks: unknown[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return chunks;
}

describe('coachQueryYieldsToUIMessageStream', () => {
  it('converts text deltas and never exposes raw reasoning as UI chunks', async () => {
    const chunks = await collectChunks([
      {
        type: 'system',
        subtype: 'status',
        status: 'model',
        step: 1,
        progress: 'analyzing_request',
      },
      {
        type: 'stream_event',
        event: { type: 'reasoning_delta', text: 'thinking' },
      },
      {
        type: 'stream_event',
        event: { type: 'text_delta', text: 'hello' },
      },
      {
        type: 'stream_event',
        event: { type: 'text_delta', text: ' world' },
      },
      {
        type: 'result',
        subtype: 'success',
        is_error: false,
        result: 'hello world',
      },
    ]);

    expect(chunks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'start' }),
        { type: 'start-step' },
        {
          type: 'data-coach-status',
          id: 'coach-status-current',
          data: {
            status: 'model',
            step: 1,
            progress: 'analyzing_request',
          },
        },
        { type: 'text-start', id: 'coach-text-1' },
        { type: 'text-delta', id: 'coach-text-1', delta: 'hello' },
        { type: 'text-delta', id: 'coach-text-1', delta: ' world' },
        { type: 'text-end', id: 'coach-text-1' },
        { type: 'finish-step' },
        { type: 'finish', finishReason: 'stop' },
      ]),
    );
    for (const type of [
      'reasoning-start',
      'reasoning-delta',
      'reasoning-end',
    ]) {
      expect(chunks).not.toEqual(
        expect.arrayContaining([expect.objectContaining({ type })]),
      );
    }
  });

  it('preserves text-card-text ordering with separate text segments', async () => {
    const chunks = await collectChunks([
      {
        type: 'stream_event',
        event: { type: 'text_delta', text: '先看今天的安排。' },
      },
      {
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              id: 'workout-card',
              name: 'PlanDayView',
              input: { kind: 'plan_day_view', date: '2026-09-30' },
            },
          ],
        },
      },
      {
        type: 'stream_event',
        event: { type: 'text_delta', text: '再结合负荷判断。' },
      },
    ]);

    const visible = chunks.filter((chunk) => {
      const type = (chunk as { type?: string }).type;
      return type?.startsWith('text-') || type === 'data-coach-tool';
    });
    expect(visible).toEqual([
      { type: 'text-start', id: 'coach-text-1' },
      {
        type: 'text-delta',
        id: 'coach-text-1',
        delta: '先看今天的安排。',
      },
      { type: 'text-end', id: 'coach-text-1' },
      {
        type: 'data-coach-tool',
        id: 'workout-card',
        data: {
          toolCallId: 'workout-card',
          name: 'PlanDayView',
          input: { kind: 'plan_day_view', date: '2026-09-30' },
        },
      },
      { type: 'text-start', id: 'coach-text-2' },
      {
        type: 'text-delta',
        id: 'coach-text-2',
        delta: '再结合负荷判断。',
      },
      { type: 'text-end', id: 'coach-text-2' },
    ]);
  });

  it('converts tool, tool result, progress, context, and branch events', async () => {
    const chunks = await collectChunks([
      {
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              id: 'tool_1',
              name: 'ProfileZones',
              input: { sportType: 'RUN' },
            },
          ],
        },
      },
      {
        type: 'user',
        message: {
          content: [
            {
              type: 'tool_result',
              tool_use_id: 'tool_1',
              content: { ok: true },
            },
          ],
        },
      },
      {
        type: 'tool_progress',
        tool_name: 'profile.zones',
        status: 'end',
        ok: true,
        result_count: 2,
      },
      {
        type: 'system',
        subtype: 'context_window',
        step: 1,
        maxContextTokens: 100,
        reservedOutputTokens: 20,
        inputBudgetTokens: 80,
        usedInputTokens: 40,
        remainingInputTokens: 40,
        compressionThresholdTokens: 72,
        usageRatio: 0.5,
        estimator: 'mixed_chars_v1',
        compressed: false,
        compactedMessages: 0,
      },
      {
        type: 'branch',
        subtype: 'opened',
        branch: {
          id: 'branch_1',
          contextId: 'ctx_1',
          status: 'ACTIVE',
        },
      },
    ]);

    expect(chunks).toEqual(
      expect.arrayContaining([
        {
          type: 'data-coach-tool',
          id: 'tool_1',
          data: {
            toolCallId: 'tool_1',
            name: 'ProfileZones',
            input: { sportType: 'RUN' },
          },
        },
        {
          type: 'data-coach-user-tool-result',
          id: 'tool_1',
          data: {
            toolUseId: 'tool_1',
            content: { ok: true },
          },
        },
        {
          type: 'data-coach-tool-progress',
          id: 'coach-tool-progress-current',
          data: {
            toolName: 'profile.zones',
            status: 'end',
            ok: true,
            resultCount: 2,
          },
        },
        {
          type: 'data-coach-context-window',
          id: 'coach-context-window-current',
          data: expect.objectContaining({
            step: 1,
            estimator: 'mixed_chars_v1',
            usedInputTokens: 40,
          }),
        },
        {
          type: 'data-coach-branch-opened',
          id: 'branch_1',
          data: {
            id: 'branch_1',
            contextId: 'ctx_1',
            status: 'ACTIVE',
          },
        },
      ]),
    );
  });

  it('does not expose failed internal UI delivery calls as cards', async () => {
    const chunks = await collectChunks([
      {
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              id: 'failed_question',
              name: 'ask_user_question',
              input: {
                questions: [
                  {
                    id: 'start_week',
                    header: '开始时间',
                    question: '从哪天开始？',
                    options: [{ label: '明天', description: '从明天开始' }],
                  },
                ],
              },
            },
          ],
        },
      },
      {
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              id: 'successful_question',
              name: 'AskUserQuestion',
              input: {
                questions: [
                  {
                    id: 'start_week',
                    header: '开始时间',
                    question: '从哪天开始？',
                    options: [
                      {
                        value: 'tomorrow',
                        label: '明天',
                        description: '从明天开始',
                      },
                      {
                        value: 'next_monday',
                        label: '下周一',
                        description: '从下周一开始',
                      },
                    ],
                  },
                ],
              },
            },
          ],
        },
      },
    ]);

    expect(chunks).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'data-coach-tool',
          id: 'failed_question',
        }),
      ]),
    );
    expect(chunks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'data-coach-tool',
          id: 'successful_question',
          data: expect.objectContaining({ name: 'AskUserQuestion' }),
        }),
      ]),
    );
  });

  it('preserves only the reviewed account recovery reason on the UI stream', async () => {
    const chunks = await collectChunks([{
      type: 'result',
      subtype: 'error_during_execution',
      is_error: true,
      error_code: 'AI_ACCESS_REQUIRED',
      result: 'AI_ACCESS_REQUIRED',
      data: { recoveryReason: 'SETTLE_OUTSTANDING_CREDITS', ledgerDiagnostic: 'private' },
    }]);
    expect(chunks).toContainEqual(expect.objectContaining({
      type: 'data-coach-turn-error',
      data: {
        code: 'AI_ACCESS_REQUIRED',
        message: 'AI_ACCESS_REQUIRED',
        recoveryReason: 'SETTLE_OUTSTANDING_CREDITS',
      },
    }));
    expect(JSON.stringify(chunks)).not.toContain('ledgerDiagnostic');
  });

  it('emits an UI stream error chunk for terminal coach errors', async () => {
    const chunks = await collectChunks([
      {
        type: 'result',
        subtype: 'error_during_execution',
        is_error: true,
        result: 'quota exceeded',
      },
    ]);

    expect(chunks).toEqual(
      expect.arrayContaining([
        { type: 'error', errorText: 'quota exceeded' },
        { type: 'finish', finishReason: 'error' },
      ]),
    );
  });
});

describe('pipeCoachQueryYieldsToUIMessageResponse SSE keepalive', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  function createMockResponse() {
    const writes: string[] = [];
    const emitter = new EventEmitter();
    const res = Object.assign(emitter, {
      writableEnded: false,
      destroyed: false,
      writeHead: jest.fn(),
      flush: jest.fn(),
      write: jest.fn((chunk: string | Uint8Array) => {
        writes.push(
          typeof chunk === 'string'
            ? chunk
            : new TextDecoder().decode(chunk),
        );
        return true;
      }),
      end: jest.fn(() => {
        res.writableEnded = true;
        res.emit('finish');
      }),
    });
    return { res, writes };
  }

  it('emits SSE keepalive comments after 15s of silence, resets on real events, and cleans up timers on close', async () => {
    jest.useFakeTimers();
    const { res, writes } = createMockResponse();
    let emitEvent!: (event: CoachUiStreamYield | null) => void;
    const pending: Array<CoachUiStreamYield | null> = [];
    let wake: (() => void) | null = null;
    emitEvent = (event) => {
      pending.push(event);
      const fn = wake;
      wake = null;
      fn?.();
    };
    async function* controlledSource(): AsyncGenerator<CoachUiStreamYield> {
      while (true) {
        if (pending.length > 0) {
          const next = pending.shift()!;
          if (next === null) return;
          yield next;
          continue;
        }
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
      }
    }

    pipeCoachQueryYieldsToUIMessageResponse({
      response: res as unknown as ServerResponse,
      source: controlledSource(),
    });

    await jest.advanceTimersByTimeAsync(COACH_SSE_KEEPALIVE_INTERVAL_MS - 1);
    expect(writes.filter((w) => w === COACH_SSE_KEEPALIVE_FRAME)).toHaveLength(0);

    await jest.advanceTimersByTimeAsync(1);
    expect(writes.filter((w) => w === COACH_SSE_KEEPALIVE_FRAME)).toHaveLength(1);
    expect(res.flush).toHaveBeenCalledTimes(1);

    // Emit a real event 10s later — resets the 15s idle window.
    await jest.advanceTimersByTimeAsync(10_000);
    emitEvent({
      type: 'stream_event',
      event: { type: 'text_delta', text: 'Hello athlete' },
    });
    await jest.advanceTimersByTimeAsync(14_000);
    expect(writes.filter((w) => w === COACH_SSE_KEEPALIVE_FRAME)).toHaveLength(1);

    // Reaching 15s of silence after the real event emits the next keepalive.
    await jest.advanceTimersByTimeAsync(1_000);
    expect(writes.filter((w) => w === COACH_SSE_KEEPALIVE_FRAME)).toHaveLength(2);

    // Verify SSE data frames remain intact when comment lines are stripped (standard EventSource behavior).
    emitEvent(null);
    await jest.advanceTimersByTimeAsync(0);
    const fullWire = writes.join('');
    expect(fullWire).toContain(COACH_SSE_KEEPALIVE_FRAME);
    const dataPayloads = fullWire
      .split('\n')
      .filter((line) => line.startsWith('data: ') && line !== 'data: [DONE]')
      .map((line) => JSON.parse(line.slice(6)));
    expect(dataPayloads).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'text-delta', delta: 'Hello athlete' }),
        expect.objectContaining({ type: 'finish', finishReason: 'stop' }),
      ]),
    );

    // No leaked timers after stream completion.
    const countBefore = writes.length;
    await jest.advanceTimersByTimeAsync(60_000);
    expect(writes.length).toBe(countBefore);
    expect(jest.getTimerCount()).toBe(0);
    expect(res.listenerCount('close')).toBe(0);
  });

  it('stops keepalive timers immediately when the response closes mid-stream', async () => {
    jest.useFakeTimers();
    const { res, writes } = createMockResponse();
    let finishSource!: () => void;
    async function* stalledSource(): AsyncGenerator<CoachUiStreamYield> {
      await new Promise<void>((resolve) => {
        finishSource = resolve;
      });
    }

    pipeCoachQueryYieldsToUIMessageResponse({
      response: res as unknown as ServerResponse,
      source: stalledSource(),
    });

    await jest.advanceTimersByTimeAsync(COACH_SSE_KEEPALIVE_INTERVAL_MS);
    expect(writes.filter((w) => w === COACH_SSE_KEEPALIVE_FRAME)).toHaveLength(1);

    res.destroyed = true;
    res.emit('close');

    await jest.advanceTimersByTimeAsync(60_000);
    expect(writes.filter((w) => w === COACH_SSE_KEEPALIVE_FRAME)).toHaveLength(1);
    expect(jest.getTimerCount()).toBe(0);
    expect(res.listenerCount('close')).toBe(0);

    finishSource();
    await jest.advanceTimersByTimeAsync(0);
  });
});
