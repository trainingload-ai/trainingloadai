import { describe, expect, it } from '@jest/globals';
import type { ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import {
  buildContextWindowSnapshot,
  compactMessagesForBudget,
} from '../context-window';

describe('context-window', () => {
  function withContextEnv<T>(env: Record<string, string>, fn: () => T): T {
    const previous = {
      AI_COACH_CONTEXT_WINDOW_TOKENS:
        process.env.AI_COACH_CONTEXT_WINDOW_TOKENS,
      AI_COACH_RESERVED_OUTPUT_TOKENS:
        process.env.AI_COACH_RESERVED_OUTPUT_TOKENS,
      AI_COACH_COMPRESSION_THRESHOLD_RATIO:
        process.env.AI_COACH_COMPRESSION_THRESHOLD_RATIO,
      AI_COACH_COMPACTION_KEEP_TAIL_GROUPS:
        process.env.AI_COACH_COMPACTION_KEEP_TAIL_GROUPS,
    };
    Object.assign(process.env, env);
    try {
      return fn();
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
    }
  }

  it('builds a budget snapshot including messages and tool definitions', () => {
    const snapshot = withContextEnv(
      {
        AI_COACH_CONTEXT_WINDOW_TOKENS: '16000',
        AI_COACH_RESERVED_OUTPUT_TOKENS: '1000',
        AI_COACH_COMPRESSION_THRESHOLD_RATIO: '0.5',
      },
      () =>
        buildContextWindowSnapshot({
          model: 'unknown-model',
          messages: [
            { role: 'system', content: 'You are a coach.' },
            { role: 'user', content: '你好，please help me plan.' },
          ],
          tools: [
            {
              name: 'PlanTool',
              description: 'Create a plan',
              parameters: { type: 'object', properties: { weeks: {} } },
            } as never,
          ],
        }),
    );

    expect(snapshot).toMatchObject({
      maxContextTokens: 16000,
      reservedOutputTokens: 1000,
      inputBudgetTokens: 15000,
      compressionThresholdTokens: 7500,
      shouldCompress: false,
      estimator: 'mixed_chars_v1',
    });
    expect(snapshot.usedInputTokens).toBeGreaterThan(0);
    expect(snapshot.remainingInputTokens).toBe(
      snapshot.inputBudgetTokens - snapshot.usedInputTokens,
    );
  });

  it('returns cloned messages unchanged when under the compression threshold', () => {
    const messages: ChatCompletionMessageParam[] = [
      { role: 'system', content: 'system' },
      { role: 'user', content: 'short question' },
    ];

    const result = withContextEnv(
      {
        AI_COACH_CONTEXT_WINDOW_TOKENS: '16000',
        AI_COACH_RESERVED_OUTPUT_TOKENS: '1000',
        AI_COACH_COMPRESSION_THRESHOLD_RATIO: '0.9',
      },
      () => compactMessagesForBudget({ model: 'gpt-5', messages, tools: [] }),
    );

    expect(result.compressed).toBe(false);
    expect(result.compactedMessages).toBe(0);
    expect(result.messages).toEqual(messages);
    expect(result.messages[0]).not.toBe(messages[0]);
    expect(result.after).toBe(result.before);
  });

  it('compacts old user and assistant text while preserving the system prompt and recent tail', () => {
    const longUser = `old user ${'u'.repeat(20000)}`;
    const longAssistant = `old assistant ${'a'.repeat(20000)}`;
    const recentUser = `recent ${'r'.repeat(2000)}`;
    const messages: ChatCompletionMessageParam[] = [
      { role: 'system', content: 'system prompt' },
      { role: 'user', content: longUser },
      { role: 'assistant', content: longAssistant },
      { role: 'user', content: recentUser },
    ];

    const result = withContextEnv(
      {
        AI_COACH_CONTEXT_WINDOW_TOKENS: '16000',
        AI_COACH_RESERVED_OUTPUT_TOKENS: '12000',
        AI_COACH_COMPRESSION_THRESHOLD_RATIO: '0.5',
      },
      () => compactMessagesForBudget({ model: 'gpt-5', messages, tools: [] }),
    );

    expect(result.compressed).toBe(true);
    expect(result.compactedMessages).toBeGreaterThanOrEqual(1);
    expect(result.messages[0]).toEqual({
      role: 'system',
      content: 'system prompt',
    });
    expect(String(result.messages[1].content).length).toBeLessThan(
      longUser.length,
    );
    expect(String(result.messages[1].content)).toContain('…');
    expect(result.messages.at(-1)).toEqual({
      role: 'user',
      content: recentUser,
    });
    expect(result.after.usedInputTokens).toBeLessThan(
      result.before.usedInputTokens,
    );
  });

  it('drops old assistant tool-call groups atomically when text compaction is not enough', () => {
    const toolCallMessage = {
      role: 'assistant',
      content: '',
      tool_calls: [
        {
          id: 'call-1',
          type: 'function',
          function: { name: 'LoadActivity', arguments: '{}' },
        },
      ],
    } as ChatCompletionMessageParam;
    const toolResult = {
      role: 'tool',
      tool_call_id: 'call-1',
      content: JSON.stringify({ data: 'x'.repeat(30000) }),
    } as ChatCompletionMessageParam;
    const messages: ChatCompletionMessageParam[] = [
      { role: 'system', content: 'system prompt' },
      { role: 'user', content: 'old question' },
      toolCallMessage,
      toolResult,
      { role: 'assistant', content: 'old answer' },
      { role: 'user', content: 'recent question' },
      { role: 'assistant', content: 'recent answer' },
    ];

    const result = withContextEnv(
      {
        AI_COACH_CONTEXT_WINDOW_TOKENS: '16000',
        AI_COACH_RESERVED_OUTPUT_TOKENS: '14000',
        AI_COACH_COMPRESSION_THRESHOLD_RATIO: '0.5',
        AI_COACH_COMPACTION_KEEP_TAIL_GROUPS: '2',
      },
      () => compactMessagesForBudget({ model: 'gpt-5', messages, tools: [] }),
    );

    expect(result.compressed).toBe(true);
    expect(result.messages).not.toContainEqual(toolCallMessage);
    expect(result.messages).not.toContainEqual(toolResult);
    expect(result.messages).toEqual(
      expect.arrayContaining([
        { role: 'system', content: 'system prompt' },
        { role: 'user', content: 'recent question' },
        { role: 'assistant', content: 'recent answer' },
      ]),
    );
    expect(result.compactedMessages).toBeGreaterThanOrEqual(3);
  });

  it('ignores blank, zero, or non-numeric context window env overrides instead of collapsing or propagating NaN', () => {
    for (const invalid of ['', '   ', '128k', 'NaN', 'Infinity', '0', '-10']) {
      const snapshot = withContextEnv(
        {
          AI_COACH_CONTEXT_WINDOW_TOKENS: invalid,
          AI_COACH_RESERVED_OUTPUT_TOKENS: invalid,
          AI_COACH_COMPRESSION_THRESHOLD_RATIO: invalid,
          AI_COACH_COMPACTION_KEEP_TAIL_GROUPS: invalid,
        },
        () =>
          buildContextWindowSnapshot({
            model: 'claude-sonnet-4',
            messages: [
              { role: 'system', content: 'You are a coach.' },
              { role: 'user', content: 'Hello coach' },
            ],
            tools: [],
          }),
      );

      expect(snapshot.maxContextTokens).toBe(200_000);
      expect(snapshot.reservedOutputTokens).toBe(8_000);
      expect(snapshot.inputBudgetTokens).toBe(192_000);
      expect(snapshot.compressionThresholdTokens).toBe(
        Math.floor(192_000 * 0.82),
      );
      expect(Number.isFinite(snapshot.usageRatio)).toBe(true);
      expect(snapshot.shouldCompress).toBe(false);
    }
  });

  it('keeps 4 tail history groups by default in compactMessagesForBudget when AI_COACH_COMPACTION_KEEP_TAIL_GROUPS is invalid, blank, or zero', () => {
    const tailMessage4 = {
      role: 'assistant' as const,
      content: `tail group 4 ${'z'.repeat(20000)}`,
    };
    const messages: ChatCompletionMessageParam[] = [
      { role: 'system', content: 'system prompt' },
      { role: 'user', content: 'old group 1' },
      { role: 'assistant', content: 'old group 2' },
      { role: 'user', content: 'tail group 1' },
      { role: 'assistant', content: 'tail group 2' },
      { role: 'user', content: 'tail group 3' },
      tailMessage4,
    ];

    for (const invalid of ['invalid', '', '   ', '0', '-2']) {
      const result = withContextEnv(
        {
          AI_COACH_CONTEXT_WINDOW_TOKENS: '16000',
          AI_COACH_RESERVED_OUTPUT_TOKENS: '14000',
          AI_COACH_COMPRESSION_THRESHOLD_RATIO: '0.5',
          AI_COACH_COMPACTION_KEEP_TAIL_GROUPS: invalid,
        },
        () =>
          compactMessagesForBudget({
            model: 'gpt-5',
            messages,
            tools: [],
          }),
      );

      expect(result.compressed).toBe(true);
      expect(result.compactedMessages).toBe(2);
      expect(result.messages).toEqual([
        { role: 'system', content: 'system prompt' },
        { role: 'user', content: 'tail group 1' },
        { role: 'assistant', content: 'tail group 2' },
        { role: 'user', content: 'tail group 3' },
        tailMessage4,
      ]);
    }
  });

  it('rejects scientific notation, hex, negative, or out-of-range model context token overrides', () => {
    const previous = {
      AI_DEFAULT_MODEL: process.env.AI_DEFAULT_MODEL,
      AI_DEFAULT_MODEL_CONTEXT_TOKENS:
        process.env.AI_DEFAULT_MODEL_CONTEXT_TOKENS,
      AI_REASONING_MODEL: process.env.AI_REASONING_MODEL,
      AI_REASONING_MODEL_CONTEXT_TOKENS:
        process.env.AI_REASONING_MODEL_CONTEXT_TOKENS,
      AI_COACH_CONTEXT_WINDOW_TOKENS:
        process.env.AI_COACH_CONTEXT_WINDOW_TOKENS,
    };
    try {
      delete process.env.AI_COACH_CONTEXT_WINDOW_TOKENS;
      process.env.AI_DEFAULT_MODEL = 'custom-default-model';
      process.env.AI_REASONING_MODEL = 'custom-reasoning-model';

      for (const invalid of [
        '',
        '   ',
        '1e25',
        '0x10000',
        '15999',
        '-32000',
        'Infinity',
        'NaN',
        '2147483648',
        '128000tokens',
      ]) {
        process.env.AI_DEFAULT_MODEL_CONTEXT_TOKENS = invalid;
        process.env.AI_REASONING_MODEL_CONTEXT_TOKENS = invalid;

        const defaultSnap = buildContextWindowSnapshot({
          model: 'custom-default-model',
          messages: [{ role: 'user', content: 'hi' }],
          tools: [],
        });
        const reasoningSnap = buildContextWindowSnapshot({
          model: 'custom-reasoning-model',
          messages: [{ role: 'user', content: 'hi' }],
          tools: [],
        });
        expect(defaultSnap.maxContextTokens).toBe(64_000);
        expect(reasoningSnap.maxContextTokens).toBe(64_000);
      }

      process.env.AI_DEFAULT_MODEL_CONTEXT_TOKENS = '131072';
      process.env.AI_REASONING_MODEL_CONTEXT_TOKENS = '262144';
      expect(
        buildContextWindowSnapshot({
          model: 'custom-default-model',
          messages: [{ role: 'user', content: 'hi' }],
          tools: [],
        }).maxContextTokens,
      ).toBe(131_072);
      expect(
        buildContextWindowSnapshot({
          model: 'custom-reasoning-model',
          messages: [{ role: 'user', content: 'hi' }],
          tools: [],
        }).maxContextTokens,
      ).toBe(262_144);
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});
