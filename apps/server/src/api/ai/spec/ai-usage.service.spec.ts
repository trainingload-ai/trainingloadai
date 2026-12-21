import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { AiUsageStatus } from '@prisma/client';
import { describe, expect, it, jest } from '@jest/globals';
import { ToolLoopAgent, jsonSchema, stepCountIs, tool } from 'ai';

import * as aiModelCatalog from '../ai-model-catalog';
import { AiUsageService, parseOpenAIUsage } from '../ai-usage.service';

function createSseResponse(chunks: Record<string, unknown>[]): Response {
  const encoder = new TextEncoder();
  const payload =
    chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('') +
    'data: [DONE]\n\n';
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(payload));
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

function createService() {
  const recorder = {
    record: jest.fn(async (args: unknown) => args),
    recordMany: jest.fn(async (args: unknown[]) => args),
    recordInTransaction: jest.fn(async (_tx: unknown, args: unknown) => args),
  };
  return {
    recorder,
    service: new AiUsageService(recorder as never),
  };
}

describe('AiUsageService', () => {
  it('normalizes DeepSeek cache hit and miss usage', () => {
    expect(
      parseOpenAIUsage({
        prompt_cache_hit_tokens: 30_000,
        prompt_cache_miss_tokens: 500,
        completion_tokens: 100,
      }),
    ).toEqual(
      expect.objectContaining({
        inputTokens: 30_500,
        cachedInputTokens: 30_000,
        outputTokens: 100,
        reported: true,
      }),
    );
  });

  it('normalizes raw OpenAI prompt_tokens_details cached_tokens', () => {
    expect(
      parseOpenAIUsage({
        prompt_tokens: 40_000,
        completion_tokens: 500,
        total_tokens: 40_500,
        prompt_tokens_details: { cached_tokens: 20_000 },
      }),
    ).toEqual(
      expect.objectContaining({
        inputTokens: 40_000,
        cachedInputTokens: 20_000,
        outputTokens: 500,
        totalTokens: 40_500,
        reported: true,
      }),
    );
  });

  it('normalizes full AI SDK v6 LanguageModelUsage payloads', () => {
    expect(
      parseOpenAIUsage({
        inputTokens: 40_000,
        inputTokenDetails: {
          noCacheTokens: 20_000,
          cacheReadTokens: 20_000,
          cacheWriteTokens: undefined,
        },
        outputTokens: 500,
        outputTokenDetails: {
          textTokens: 500,
          reasoningTokens: undefined,
        },
        totalTokens: 40_500,
        cachedInputTokens: 20_000,
        raw: {
          prompt_tokens: 40_000,
          completion_tokens: 500,
          total_tokens: 40_500,
          prompt_tokens_details: { cached_tokens: 20_000 },
        },
      }),
    ).toEqual(
      expect.objectContaining({
        inputTokens: 40_000,
        cachedInputTokens: 20_000,
        outputTokens: 500,
        totalTokens: 40_500,
        reported: true,
      }),
    );
  });

  it('extracts cacheReadTokens from singular inputTokenDetails even when top-level cachedInputTokens is absent or zero', () => {
    expect(
      parseOpenAIUsage({
        inputTokens: 24_000,
        outputTokens: 150,
        inputTokenDetails: {
          noCacheTokens: 96,
          cacheReadTokens: 23_904,
        },
      }),
    ).toEqual(
      expect.objectContaining({
        inputTokens: 24_000,
        cachedInputTokens: 23_904,
        outputTokens: 150,
        reported: true,
      }),
    );

    expect(
      parseOpenAIUsage({
        inputTokens: 24_000,
        outputTokens: 150,
        cachedInputTokens: 0,
        prompt_tokens_details: 'not-an-object',
        inputTokenDetails: {
          noCacheTokens: 96,
          cacheReadTokens: 23_904,
        },
      }),
    ).toEqual(
      expect.objectContaining({
        inputTokens: 24_000,
        cachedInputTokens: 23_904,
        outputTokens: 150,
        reported: true,
      }),
    );

    expect(
      parseOpenAIUsage({
        input_tokens: 12_000,
        output_tokens: 100,
        input_token_details: {
          no_cache_tokens: 2_000,
          cache_read_tokens: 10_000,
        },
      }),
    ).toEqual(
      expect.objectContaining({
        inputTokens: 12_000,
        cachedInputTokens: 10_000,
        outputTokens: 100,
        reported: true,
      }),
    );
  });

  it('falls back to a single usage.raw layer when top-level cache hit is zero without recursing deeper', () => {
    expect(
      parseOpenAIUsage({
        inputTokens: 40_000,
        outputTokens: 500,
        cachedInputTokens: 0,
        inputTokenDetails: {
          noCacheTokens: 40_000,
          cacheReadTokens: 0,
        },
        raw: {
          prompt_tokens: 40_000,
          completion_tokens: 500,
          prompt_cache_hit_tokens: 18_500,
          prompt_cache_miss_tokens: 21_500,
        },
      }),
    ).toEqual(
      expect.objectContaining({
        inputTokens: 40_000,
        cachedInputTokens: 18_500,
        outputTokens: 500,
        reported: true,
      }),
    );

    expect(
      parseOpenAIUsage({
        inputTokens: 40_000,
        outputTokens: 500,
        cachedInputTokens: 0,
        raw: {
          raw: {
            prompt_cache_hit_tokens: 18_500,
          },
        },
      }),
    ).toEqual(
      expect.objectContaining({
        inputTokens: 40_000,
        cachedInputTokens: 0,
        outputTokens: 500,
        reported: true,
      }),
    );

    expect(
      parseOpenAIUsage({
        cachedInputTokens: 0,
      }),
    ).toEqual(
      expect.objectContaining({
        inputTokens: 0,
        cachedInputTokens: 0,
        outputTokens: 0,
        reported: true,
      }),
    );
  });

  it('is idempotent when re-parsing a stored ParsedAiUsage during durable replay', () => {
    const firstPass = parseOpenAIUsage({
      inputTokens: 28_000,
      outputTokens: 800,
      totalTokens: 28_800,
      cachedInputTokens: 24_000,
      inputTokenDetails: {
        noCacheTokens: 4_000,
        cacheReadTokens: 24_000,
      },
    });
    const secondPass = parseOpenAIUsage(firstPass);

    expect(secondPass).toEqual(
      expect.objectContaining({
        inputTokens: 28_000,
        outputTokens: 800,
        totalTokens: 28_800,
        cachedInputTokens: 24_000,
        reported: true,
      }),
    );
  });

  it('normalizes AI SDK v6 totalUsage aggregated without a raw payload', () => {
    expect(
      parseOpenAIUsage({
        inputTokens: 72_000,
        outputTokens: 1_070,
        totalTokens: 73_070,
        cachedInputTokens: 47_904,
        inputTokenDetails: {
          noCacheTokens: 24_096,
          cacheReadTokens: 47_904,
          cacheWriteTokens: undefined,
        },
      }),
    ).toEqual(
      expect.objectContaining({
        inputTokens: 72_000,
        outputTokens: 1_070,
        totalTokens: 73_070,
        cachedInputTokens: 47_904,
        reported: true,
      }),
    );
  });

  it('derives inputTokens from inputTokenDetails noCacheTokens + cacheReadTokens when inputRaw is omitted', () => {
    expect(
      parseOpenAIUsage({
        inputTokenDetails: {
          noCacheTokens: 4_000,
          cacheReadTokens: 24_000,
        },
        outputTokens: 800,
      }),
    ).toEqual(
      expect.objectContaining({
        inputTokens: 28_000,
        cachedInputTokens: 24_000,
        outputTokens: 800,
        reported: true,
      }),
    );

    expect(
      parseOpenAIUsage({
        input_token_details: {
          no_cache_tokens: 1_500,
          cache_read_tokens: 8_500,
        },
        output_tokens: 200,
      }),
    ).toEqual(
      expect.objectContaining({
        inputTokens: 10_000,
        cachedInputTokens: 8_500,
        outputTokens: 200,
        reported: true,
      }),
    );
  });

  it('clamps cachedInputTokens to [0, inputTokens] and sanitizes invalid numeric values', () => {
    expect(
      parseOpenAIUsage({
        inputTokens: 1_000,
        outputTokens: 100,
        cachedInputTokens: 2_500,
      }),
    ).toEqual(
      expect.objectContaining({
        inputTokens: 1_000,
        cachedInputTokens: 1_000,
        outputTokens: 100,
      }),
    );

    for (const invalidCached of [
      -10,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      undefined,
    ]) {
      expect(
        parseOpenAIUsage({
          inputTokens: 1_000,
          outputTokens: 100,
          cachedInputTokens: invalidCached,
        }),
      ).toEqual(
        expect.objectContaining({
          inputTokens: 1_000,
          cachedInputTokens: 0,
          outputTokens: 100,
        }),
      );
    }

    expect(
      parseOpenAIUsage({
        inputTokens: 1_000.9,
        outputTokens: 50.8,
        cachedInputTokens: 250.7,
      }),
    ).toEqual(
      expect.objectContaining({
        inputTokens: 1_000,
        cachedInputTokens: 250,
        outputTokens: 50,
      }),
    );
  });

  it('preserves cachedInputTokens end-to-end through @ai-sdk/openai-compatible and ToolLoopAgent for single-step and 3-step tool loops', async () => {
    const singleStepFetch: typeof fetch = jest.fn(async () =>
      createSseResponse([
        {
          id: 'chatcmpl-single',
          object: 'chat.completion.chunk',
          created: 1_700_000_000,
          model: 'deepseek-chat',
          choices: [
            {
              index: 0,
              delta: { role: 'assistant', content: 'Easy aerobic run today.' },
              finish_reason: null,
            },
          ],
        },
        {
          id: 'chatcmpl-single',
          object: 'chat.completion.chunk',
          created: 1_700_000_000,
          model: 'deepseek-chat',
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
        },
        {
          id: 'chatcmpl-single',
          object: 'chat.completion.chunk',
          created: 1_700_000_000,
          model: 'deepseek-chat',
          choices: [],
          usage: {
            prompt_tokens: 40_000,
            completion_tokens: 500,
            total_tokens: 40_500,
            prompt_tokens_details: { cached_tokens: 20_000 },
            prompt_cache_hit_tokens: 20_000,
            prompt_cache_miss_tokens: 20_000,
          },
        },
      ]),
    );

    const singleProvider = createOpenAICompatible({
      name: 'deepseek',
      baseURL: 'https://api.deepseek.test/v1',
      apiKey: 'test-key',
      includeUsage: true,
      fetch: singleStepFetch,
    });
    const singleAgent = new ToolLoopAgent({
      model: singleProvider.chatModel('deepseek-chat'),
    });
    const singleStream = await singleAgent.stream({
      prompt: 'How should I train today?',
    });
    const singleStepUsages = [];
    for await (const part of singleStream.fullStream) {
      if (part.type === 'finish-step') {
        singleStepUsages.push(parseOpenAIUsage(part.usage));
      }
    }

    expect(singleStepUsages).toEqual([
      expect.objectContaining({
        inputTokens: 40_000,
        cachedInputTokens: 20_000,
        outputTokens: 500,
        totalTokens: 40_500,
        reported: true,
      }),
    ]);

    const multiStepResponses = [
      [
        {
          id: 'chatcmpl-step-1',
          object: 'chat.completion.chunk',
          created: 1_700_000_001,
          model: 'deepseek-chat',
          choices: [
            {
              index: 0,
              delta: {
                role: 'assistant',
                tool_calls: [
                  {
                    index: 0,
                    id: 'call_1',
                    type: 'function',
                    function: { name: 'fetch_load', arguments: '{"days":7}' },
                  },
                ],
              },
              finish_reason: null,
            },
          ],
        },
        {
          id: 'chatcmpl-step-1',
          object: 'chat.completion.chunk',
          created: 1_700_000_001,
          model: 'deepseek-chat',
          choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
        },
        {
          id: 'chatcmpl-step-1',
          object: 'chat.completion.chunk',
          created: 1_700_000_001,
          model: 'deepseek-chat',
          choices: [],
          usage: {
            prompt_tokens: 20_000,
            completion_tokens: 120,
            total_tokens: 20_120,
            prompt_tokens_details: { cached_tokens: 0 },
            prompt_cache_hit_tokens: 0,
            prompt_cache_miss_tokens: 20_000,
          },
        },
      ],
      [
        {
          id: 'chatcmpl-step-2',
          object: 'chat.completion.chunk',
          created: 1_700_000_002,
          model: 'deepseek-chat',
          choices: [
            {
              index: 0,
              delta: {
                role: 'assistant',
                tool_calls: [
                  {
                    index: 0,
                    id: 'call_2',
                    type: 'function',
                    function: { name: 'fetch_plan', arguments: '{"weeks":2}' },
                  },
                ],
              },
              finish_reason: null,
            },
          ],
        },
        {
          id: 'chatcmpl-step-2',
          object: 'chat.completion.chunk',
          created: 1_700_000_002,
          model: 'deepseek-chat',
          choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
        },
        {
          id: 'chatcmpl-step-2',
          object: 'chat.completion.chunk',
          created: 1_700_000_002,
          model: 'deepseek-chat',
          choices: [],
          usage: {
            prompt_tokens: 24_000,
            completion_tokens: 150,
            total_tokens: 24_150,
            prompt_tokens_details: { cached_tokens: 23_904 },
            prompt_cache_hit_tokens: 23_904,
            prompt_cache_miss_tokens: 96,
          },
        },
      ],
      [
        {
          id: 'chatcmpl-step-3',
          object: 'chat.completion.chunk',
          created: 1_700_000_003,
          model: 'deepseek-chat',
          choices: [
            {
              index: 0,
              delta: {
                role: 'assistant',
                content: 'Load is balanced; keep tomorrow aerobic.',
              },
              finish_reason: null,
            },
          ],
        },
        {
          id: 'chatcmpl-step-3',
          object: 'chat.completion.chunk',
          created: 1_700_000_003,
          model: 'deepseek-chat',
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
        },
        {
          id: 'chatcmpl-step-3',
          object: 'chat.completion.chunk',
          created: 1_700_000_003,
          model: 'deepseek-chat',
          choices: [],
          usage: {
            prompt_tokens: 28_000,
            completion_tokens: 800,
            total_tokens: 28_800,
            prompt_tokens_details: { cached_tokens: 24_000 },
            prompt_cache_hit_tokens: 24_000,
            prompt_cache_miss_tokens: 4_000,
          },
        },
      ],
    ];

    let callIndex = 0;
    const multiStepFetch: typeof fetch = jest.fn(async () => {
      const chunks = multiStepResponses[callIndex++];
      if (!chunks) throw new Error(`Unexpected fetch call ${callIndex}`);
      return createSseResponse(chunks);
    });

    const multiProvider = createOpenAICompatible({
      name: 'deepseek',
      baseURL: 'https://api.deepseek.test/v1',
      apiKey: 'test-key',
      includeUsage: true,
      fetch: multiStepFetch,
    });
    const multiAgent = new ToolLoopAgent({
      model: multiProvider.chatModel('deepseek-chat'),
      stopWhen: stepCountIs(5),
      tools: {
        fetch_load: tool({
          description: 'Read recent training load',
          inputSchema: jsonSchema({
            type: 'object',
            properties: { days: { type: 'number' } },
            required: ['days'],
          }),
          execute: async () => ({ ctl: 62, atl: 58 }),
        }),
        fetch_plan: tool({
          description: 'Read upcoming plan',
          inputSchema: jsonSchema({
            type: 'object',
            properties: { weeks: { type: 'number' } },
            required: ['weeks'],
          }),
          execute: async () => ({ workouts: 5 }),
        }),
      },
    });
    const multiStream = await multiAgent.stream({
      prompt: 'Review my load and upcoming plan.',
    });
    const multiStepUsages = [];
    let parsedTotalUsage;
    for await (const part of multiStream.fullStream) {
      if (part.type === 'finish-step') {
        multiStepUsages.push(parseOpenAIUsage(part.usage));
      } else if (part.type === 'finish') {
        parsedTotalUsage = parseOpenAIUsage(part.totalUsage);
      }
    }

    expect(multiStepUsages).toEqual([
      expect.objectContaining({
        inputTokens: 20_000,
        cachedInputTokens: 0,
        outputTokens: 120,
        reported: true,
      }),
      expect.objectContaining({
        inputTokens: 24_000,
        cachedInputTokens: 23_904,
        outputTokens: 150,
        reported: true,
      }),
      expect.objectContaining({
        inputTokens: 28_000,
        cachedInputTokens: 24_000,
        outputTokens: 800,
        reported: true,
      }),
    ]);
    expect(parsedTotalUsage).toEqual(
      expect.objectContaining({
        inputTokens: 72_000,
        cachedInputTokens: 47_904,
        outputTokens: 1_070,
        reported: true,
      }),
    );
  });

  it('treats an empty or unrecognized usage object as unreported', () => {
    expect(parseOpenAIUsage({})).toEqual(
      expect.objectContaining({
        inputTokens: 0,
        cachedInputTokens: 0,
        outputTokens: 0,
        reported: false,
      }),
    );
  });

  it('computes provider-neutral weighted token metrics', () => {
    const { service } = createService();
    expect(
      service.computeUsageMetrics({
        inputTokens: 31_000,
        cachedInputTokens: 30_000,
        outputTokens: 500,
      }),
    ).toEqual({
      inputTokens: 31_000,
      outputTokens: 500,
      cachedInputTokens: 30_000,
      uncachedInputTokens: 1_000,
      weightedTokens: 3_500,
      equivalentTokens: 3_500,
    });
  });

  it('records only neutral operation and usage fields', async () => {
    const { service, recorder } = createService();
    await service.recordUsageEvent({
      userId: 'user-1',
      operationId: 'operation-1',
      callKey: 'operation-1:model:0',
      kind: 'COACH_CHAT',
      provider: 'deepseek',
      model: 'deepseek-reasoner',
      purpose: 'REASONING',
      usage: {
        inputTokens: 1_000,
        cachedInputTokens: 200,
        outputTokens: 100,
      },
      status: AiUsageStatus.SUCCESS,
    });

    expect(recorder.record).toHaveBeenCalledWith({
      userId: 'user-1',
      operationId: 'operation-1',
      callKey: 'operation-1:model:0',
      providerRequestId: undefined,
      kind: 'COACH_CHAT',
      provider: 'deepseek',
      model: 'deepseek-reasoner',
      purpose: 'REASONING',
      usage: {
        inputTokens: 1_000,
        cachedInputTokens: 200,
        outputTokens: 100,
      },
      status: AiUsageStatus.SUCCESS,
      sid: undefined,
      entityId: undefined,
      now: undefined,
    });
  });

  it('skips catalog lookup when purpose is already supplied by caller', async () => {
    const { service, recorder } = createService();
    const lookupSpy = jest.spyOn(aiModelCatalog, 'lookupAiModel');
    const previousCatalogJson = process.env.AI_MODEL_CATALOG_JSON;
    process.env.AI_MODEL_CATALOG_JSON = 'not-valid-json';

    try {
      await service.recordUsageEvent({
        userId: 'user-1',
        operationId: 'operation-2',
        callKey: 'operation-2:model:0',
        kind: 'COACH_CHAT',
        provider: 'custom-openai-compatible',
        model: 'qwen3.5-9b',
        purpose: 'REASONING',
        usage: {
          inputTokens: 100,
          cachedInputTokens: 0,
          outputTokens: 50,
        },
        status: AiUsageStatus.SUCCESS,
      });

      expect(lookupSpy).not.toHaveBeenCalled();
      expect(recorder.record).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: 'custom-openai-compatible',
          model: 'qwen3.5-9b',
          purpose: 'REASONING',
        }),
      );
    } finally {
      lookupSpy.mockRestore();
      if (previousCatalogJson === undefined) {
        delete process.env.AI_MODEL_CATALOG_JSON;
      } else {
        process.env.AI_MODEL_CATALOG_JSON = previousCatalogJson;
      }
    }
  });
});
