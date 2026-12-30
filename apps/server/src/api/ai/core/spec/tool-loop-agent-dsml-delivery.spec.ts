import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { MockLanguageModelV3, convertArrayToReadableStream } from 'ai/test';
import {
  foldToolHistoryForDeliveryOnlyModelMessages,
  streamCoachAnswer,
} from '../tool-loop-agent.runtime';
import { COACH_DSML_LEAK_FALLBACK_I18N_KEY } from '../coach-dsml-leak-guard';
import type { AiToolContext, AiToolDef } from '../tool.types';
import type { CoachQueryYield } from '../coach-query-yield';

let mockModel: MockLanguageModelV3;

jest.mock('../coach-upstream.adapter', () => ({
  ...jest.requireActual<typeof import('../coach-upstream.adapter')>(
    '../coach-upstream.adapter',
  ),
  getCoachModel: () => 'deepseek-chat',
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
  inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 64, text: 64, reasoning: 0 },
};

function createCtx(): AiToolContext {
  return {
    signal: new AbortController().signal,
    lang: 'en',
    sid: 'test-dsml-delivery-session',
    session: { user: { id: 'user-1' } },
    userService: { getPreferredTimezone: async () => 'UTC' },
    i18n: {
      t: (key: string) =>
        key === COACH_DSML_LEAK_FALLBACK_I18N_KEY
          ? 'Formatting issue fallback.'
          : key,
    },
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

function createDocsSearchTool(execute: AiToolDef['execute']): AiToolDef {
  return {
    name: 'docs.search',
    kind: 'read',
    cost: 'low',
    description: 'Search docs',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string' } },
      required: ['query'],
      additionalProperties: false,
    },
    execute,
  };
}

afterEach(() => {
  jest.clearAllMocks();
});

describe('CI-24-2: deliveryOnly folds tool_calls history and prevents DeepSeek DSML empty errors', () => {
  it('folds assistant(tool-call) + tool(tool-result) messages into alternating plain-text evidence messages', () => {
    const folded = foldToolHistoryForDeliveryOnlyModelMessages(
      [
        { role: 'user', content: 'In which page can I change mcp settings?' },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'c1',
              toolName: 'docs_search',
              input: { query: 'mcp settings' },
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'c1',
              toolName: 'docs_search',
              output: {
                type: 'json',
                value: {
                  items: [{ slug: 'mcp/connect', path: '/settings/mcp' }],
                },
              },
            },
          ],
        },
      ] as never,
      { reason: 'docs_read_budget_exceeded' },
    );

    expect(folded.foldedToolSteps).toBe(1);
    expect(folded.messages.some((m) => m.role === 'tool')).toBe(false);
    expect(
      folded.messages.some(
        (m) =>
          m.role === 'assistant' &&
          Array.isArray(m.content) &&
          m.content.some((p: any) => p?.type === 'tool-call'),
      ),
    ).toBe(false);
    // Strict alternation: user -> assistant -> user (no consecutive user messages).
    expect(folded.messages.map((m) => m.role)).toEqual([
      'user',
      'assistant',
      'user',
    ]);
    const evidenceMsg = String(folded.messages[2].content);
    expect(evidenceMsg).toContain('docs_search');
    expect(evidenceMsg).toContain('/settings/mcp');
    expect(evidenceMsg).toContain('Tool calling is now closed');
    expect(evidenceMsg).not.toContain('DSML');
  });

  it('folds 6 docs tool calls when readLoopBreaker enters deliveryOnly and succeeds cleanly', async () => {
    const docsSearchExec = jest.fn(async (_ctx, input: { query: string }) => ({
      items: [
        {
          slug: 'mcp/connect',
          snippet: `Manage MCP at Account -> Connect External AI (/settings/mcp) for ${input.query}`,
        },
      ],
    }));
    const docsGetExec = jest.fn(async (_ctx, input: { ref: string }) => ({
      slug: input.ref,
      content:
        'Open Account -> Connect External AI (/settings/mcp) to change MCP settings.',
    }));
    const docsGetTool: AiToolDef = {
      name: 'docs.get',
      kind: 'read',
      cost: 'low',
      description: 'Get docs page',
      parameters: {
        type: 'object',
        properties: { ref: { type: 'string' } },
        required: ['ref'],
        additionalProperties: false,
      },
      execute: docsGetExec,
    };

    const responses = [
      makeToolCallStream({
        toolCallId: 'doc-1',
        toolName: 'docs_search',
        input: { query: 'mcp settings 1' },
      }),
      makeToolCallStream({
        toolCallId: 'doc-2',
        toolName: 'docs_get',
        input: { ref: 'en:mcp/connect' },
      }),
      makeToolCallStream({
        toolCallId: 'doc-3',
        toolName: 'docs_search',
        input: { query: 'mcp settings 2' },
      }),
      makeToolCallStream({
        toolCallId: 'doc-4',
        toolName: 'docs_get',
        input: { ref: 'en:mcp/security' },
      }),
      makeToolCallStream({
        toolCallId: 'doc-5',
        toolName: 'docs_search',
        input: { query: 'mcp settings 3' },
      }),
      makeToolCallStream({
        toolCallId: 'doc-6',
        toolName: 'docs_get',
        input: { ref: 'en:mcp/troubleshooting' },
      }),
      makeTextStream([
        'You can change MCP settings under Account -> Connect External AI (/settings/mcp) and revoke clients under Account -> Authorized Applications.',
      ]),
    ];
    let idx = 0;
    mockModel = new MockLanguageModelV3({
      doStream: async () => responses[idx++] ?? responses[responses.length - 1],
    });

    const events: CoachQueryYield[] = [];
    for await (const ev of streamCoachAnswer({
      ctx: createCtx(),
      tools: [createDocsSearchTool(docsSearchExec), docsGetTool],
      messages: [
        { role: 'user', content: 'In which page can I change mcp settings' },
      ],
    })) {
      events.push(ev);
    }

    expect(docsSearchExec).toHaveBeenCalledTimes(3);
    expect(docsGetExec).toHaveBeenCalledTimes(3);
    expect(mockModel.doStreamCalls).toHaveLength(7);

    // Step 7 (deliveryOnly after readLoopBreaker) must NOT contain any role='tool' or tool-call messages.
    const deliveryPrompt = mockModel.doStreamCalls[6].prompt;
    expect(deliveryPrompt.some((m) => m.role === 'tool')).toBe(false);
    expect(
      deliveryPrompt.some(
        (m) =>
          m.role === 'assistant' &&
          Array.isArray(m.content) &&
          m.content.some((p: any) => p?.type === 'tool-call'),
      ),
    ).toBe(false);
    const nonSystem = JSON.stringify(
      deliveryPrompt.filter((m) => m.role !== 'system'),
    );
    expect(nonSystem).toContain('/settings/mcp');
    expect(nonSystem).toContain('Tool calling is now closed');

    const result = events.find((e) => e.type === 'result');
    expect(result).toMatchObject({
      type: 'result',
      subtype: 'success',
      is_error: false,
      result: expect.stringContaining('/settings/mcp'),
    });
  });

  it('salvages a clean natural-language prefix when a corrective retry still appends stray DSML, and returns classified metadata when pure DSML is blocked', async () => {
    // Case 1: Retry exhausted, but response has a substantive natural-language prefix before stray DSML.
    const salvageResponses = [
      makeTextStream([
        '<｜DSML｜function_calls><｜DSML｜invoke name="docs_get"></｜DSML｜invoke></｜DSML｜function_calls>',
      ]),
      makeTextStream([
        'Open Account -> Connect External AI (/settings/mcp) to manage MCP settings, and Account -> Authorized Applications to revoke clients.\n',
        '<｜DSML｜function_calls><｜DSML｜invoke name="docs_get"></｜DSML｜invoke></｜DSML｜function_calls>',
      ]),
    ];
    let idx = 0;
    mockModel = new MockLanguageModelV3({
      doStream: async () =>
        salvageResponses[idx++] ??
        salvageResponses[salvageResponses.length - 1],
    });

    const salvageEvents: CoachQueryYield[] = [];
    for await (const ev of streamCoachAnswer({
      ctx: createCtx(),
      tools: [],
      messages: [{ role: 'user', content: 'Where are MCP settings?' }],
    })) {
      salvageEvents.push(ev);
    }

    const salvageResult = salvageEvents.find((e) => e.type === 'result');
    expect(salvageResult).toMatchObject({
      type: 'result',
      subtype: 'success',
      is_error: false,
      result:
        'Open Account -> Connect External AI (/settings/mcp) to manage MCP settings, and Account -> Authorized Applications to revoke clients.',
    });
    expect(JSON.stringify(salvageEvents)).not.toContain('DSML');

    // Case 2: Retry exhausted with pure DSML and zero usable prose -> business + model_format_blocked metadata.
    const pureDsmlResponses = [
      makeTextStream([
        '<｜DSML｜function_calls><｜DSML｜invoke name="docs_get"></｜DSML｜invoke></｜DSML｜function_calls>',
      ]),
      makeTextStream([
        '<｜DSML｜function_calls><｜DSML｜invoke name="docs_get"></｜DSML｜invoke></｜DSML｜function_calls>',
      ]),
    ];
    idx = 0;
    mockModel = new MockLanguageModelV3({
      doStream: async () =>
        pureDsmlResponses[idx++] ??
        pureDsmlResponses[pureDsmlResponses.length - 1],
    });

    const blockedEvents: CoachQueryYield[] = [];
    for await (const ev of streamCoachAnswer({
      ctx: createCtx(),
      tools: [],
      messages: [{ role: 'user', content: 'Where are MCP settings?' }],
    })) {
      blockedEvents.push(ev);
    }

    const blockedResult = blockedEvents.find((e) => e.type === 'result');
    expect(blockedResult).toMatchObject({
      type: 'result',
      subtype: 'error_during_execution',
      is_error: true,
      error_code: 'business',
      data: {
        errorCategory: 'model_format_blocked',
        reason: 'dsml_leak',
      },
    });
  });
});
