import { afterEach, describe, expect, it, jest } from '@jest/globals';
import {
  buildCoachStreamProviderOptions,
  buildThinkingRequestExtras,
  closeCachedCoachUpstreamDispatchers,
  createCoachClient,
  createCoachLanguageModel,
  getCoachModel,
  getCoachUpstreamProvider,
  resolveCoachMaxOutputTokens,
} from '../coach-upstream.adapter';
import { coachUpstreamTransport } from '../coach-upstream-transport';

describe('AI Coach upstream request options', () => {
  const originalEnv = process.env;

  afterEach(() => {
    process.env = originalEnv;
  });

  it('uses the top-level DeepSeek thinking extension for direct requests', () => {
    expect(
      buildThinkingRequestExtras({ thinking: false, provider: 'deepseek' }),
    ).toEqual({
      thinking: { type: 'disabled' },
    });
  });

  it('defaults DeepSeek thinking mode to low reasoning_effort and respects env overrides (I-26 C)', () => {
    process.env = { ...originalEnv };
    delete process.env.AI_COACH_REASONING_EFFORT;
    expect(
      buildThinkingRequestExtras({ thinking: true, provider: 'deepseek' }),
    ).toEqual({
      thinking: { type: 'enabled' },
      reasoning_effort: 'low',
    });
    expect(
      buildCoachStreamProviderOptions({ thinking: true, provider: 'deepseek' }),
    ).toEqual({
      deepseek: {
        thinking: { type: 'enabled' },
        reasoningEffort: 'low',
      },
    });

    process.env = { ...originalEnv, AI_COACH_REASONING_EFFORT: 'medium' };
    expect(
      buildThinkingRequestExtras({ thinking: true, provider: 'deepseek' }),
    ).toEqual({
      thinking: { type: 'enabled' },
      reasoning_effort: 'medium',
    });

    process.env = { ...originalEnv, AI_COACH_REASONING_EFFORT: 'minimal' };
    expect(
      buildThinkingRequestExtras({ thinking: true, provider: 'deepseek' }),
    ).toEqual({
      thinking: { type: 'enabled' },
      reasoning_effort: 'minimal',
    });
  });

  it('caps coach maxOutputTokens to 4096 default and 6144 reasoning with env overrides (I-26 C)', () => {
    process.env = { ...originalEnv };
    delete process.env.AI_COACH_MAX_OUTPUT_TOKENS;
    delete process.env.AI_COACH_REASONING_MAX_OUTPUT_TOKENS;
    expect(resolveCoachMaxOutputTokens()).toBe(4096);
    expect(resolveCoachMaxOutputTokens({ thinking: false })).toBe(4096);
    expect(resolveCoachMaxOutputTokens({ thinking: true })).toBe(6144);

    process.env = {
      ...originalEnv,
      AI_COACH_MAX_OUTPUT_TOKENS: '3000',
      AI_COACH_REASONING_MAX_OUTPUT_TOKENS: '8192',
    };
    expect(resolveCoachMaxOutputTokens({ thinking: false })).toBe(3000);
    expect(resolveCoachMaxOutputTokens({ thinking: true })).toBe(8192);
  });

  it('flattens DeepSeek thinking options for AI SDK request bodies', () => {
    expect(
      buildCoachStreamProviderOptions({
        thinking: false,
        provider: 'deepseek',
      }),
    ).toEqual({
      deepseek: { thinking: { type: 'disabled' } },
    });
  });

  it('serializes reasoning_effort into the actual DeepSeek upstream request body and omits it when thinking is disabled', async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (_url, init) => {
        capturedBodies.push(JSON.parse(String(init?.body ?? '{}')));
        const sse =
          'data: ' +
          JSON.stringify({
            id: 'chatcmpl-test',
            choices: [
              {
                index: 0,
                delta: { content: 'ok' },
                finish_reason: 'stop',
              },
            ],
          }) +
          '\n\ndata: [DONE]\n\n';
        return new Response(sse, {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        });
      });

    try {
      process.env = {
        ...originalEnv,
        AI_PROVIDER: 'deepseek',
        DEEPSEEK_API_KEY: 'ds-test',
        DEEPSEEK_DEFAULT_MODEL: 'deepseek-chat',
        DEEPSEEK_REASONING_MODEL: 'deepseek-v4-pro',
      };
      delete process.env.AI_COACH_REASONING_EFFORT;
      delete process.env.AI_COACH_STEP_TIMEOUT_MS;
      delete process.env.AI_COACH_TOTAL_TIMEOUT_MS;
      delete process.env.AI_COACH_STREAM_IDLE_TIMEOUT_MS;

      const model = createCoachLanguageModel({ thinking: true }) as unknown as {
        doStream: (options: Record<string, unknown>) => Promise<unknown>;
      };

      await model.doStream({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
        providerOptions: buildCoachStreamProviderOptions({
          thinking: true,
          provider: 'deepseek',
        }),
      });
      await model.doStream({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
        providerOptions: buildCoachStreamProviderOptions({
          thinking: false,
          provider: 'deepseek',
        }),
      });

      expect(capturedBodies).toHaveLength(2);
      expect(capturedBodies[0]).toMatchObject({
        model: 'deepseek-v4-pro',
        thinking: { type: 'enabled' },
        reasoning_effort: 'low',
      });
      expect(capturedBodies[0]).not.toHaveProperty('reasoningEffort');

      expect(capturedBodies[1]).toMatchObject({
        model: 'deepseek-v4-pro',
        thinking: { type: 'disabled' },
      });
      expect(capturedBodies[1].reasoning_effort).toBeUndefined();
      expect(capturedBodies[1]).not.toHaveProperty('reasoningEffort');
    } finally {
      fetchSpy.mockRestore();
      await closeCachedCoachUpstreamDispatchers();
    }
  });
});

describe('AI Coach self-host provider selection', () => {
  const original = process.env;

  afterEach(() => {
    process.env = original;
  });

  it('does not infer a provider from stale credentials in self-host mode', () => {
    process.env = {
      ...original,
      SELF_HOST_MODE: 'core-local',
      AI_PROVIDER: 'none',
      OPENROUTER_API_KEY: 'stale-secret',
    };
    expect(getCoachUpstreamProvider()).toBeNull();
    expect(() => createCoachClient()).toThrow('SELF_HOST_AI_NOT_CONFIGURED');
  });

  it('supports an explicit custom OpenAI-compatible provider', () => {
    process.env = {
      ...original,
      SELF_HOST_MODE: 'extended',
      AI_PROVIDER: 'custom-openai-compatible',
      AI_API_KEY: 'secret',
      AI_BASE_URL: 'https://llm.example/v1',
      AI_DEFAULT_MODEL: 'local-default',
      AI_REASONING_MODEL: 'local-reasoning',
    };
    expect(getCoachUpstreamProvider()).toBe('custom-openai-compatible');
    expect(getCoachModel()).toBe('local-default');
    expect(getCoachModel({ thinking: true })).toBe('local-reasoning');
    expect(createCoachClient()).toBeDefined();
    const languageModel = createCoachLanguageModel() as unknown as {
      config: { provider: string };
      modelId: string;
    };
    expect(languageModel.config.provider).toBe('custom-openai-compatible.chat');
    expect(languageModel.modelId).toBe('local-default');
  });

  it('supports an explicit OpenAI provider in self-host mode', () => {
    process.env = {
      ...original,
      SELF_HOST_MODE: 'core-local',
      AI_PROVIDER: 'openai',
      OPENAI_API_KEY: 'secret',
      OPENAI_DEFAULT_MODEL: 'default-model',
      OPENAI_REASONING_MODEL: 'reasoning-model',
    };

    expect(getCoachUpstreamProvider()).toBe('openai');
    expect(getCoachModel()).toBe('default-model');
    expect(getCoachModel({ thinking: true })).toBe('reasoning-model');
    expect(createCoachClient()).toBeDefined();
    const languageModel = createCoachLanguageModel() as unknown as {
      config: { provider: string };
      modelId: string;
    };
    expect(languageModel.config.provider).toBe('openai.responses');
    expect(languageModel.modelId).toBe('default-model');
  });

  it('keeps managed DeepSeek legacy tier model variables compatible', () => {
    process.env = {
      ...original,
      AI_PROVIDER: '',
      AI_COACH_PROVIDER: 'deepseek',
      DEEPSEEK_DEFAULT_MODEL: '',
      DEEPSEEK_REASONING_MODEL: '',
      DEEPSEEK_FLASH_MODEL: 'deepseek-flash',
      DEEPSEEK_PRO_MODEL: 'deepseek-v4-pro',
    };

    expect(getCoachModel()).toBe('deepseek-flash');
    expect(getCoachModel({ thinking: true })).toBe('deepseek-v4-pro');
  });

  it('wires custom undici long-timeout fetch into OpenAI and AI SDK providers only when timeout exceeds 240s', async () => {
    try {
      // Short/default cloud timeout -> no custom fetch attached
      process.env = {
        ...original,
        DEPLOYMENT_MODE: 'cloud',
        AI_PROVIDER: 'openai',
        OPENAI_API_KEY: 'sk-test',
        OPENAI_DEFAULT_MODEL: 'gpt-5-mini',
      };
      delete process.env.AI_COACH_STEP_TIMEOUT_MS;
      delete process.env.AI_COACH_TOTAL_TIMEOUT_MS;
      delete process.env.AI_COACH_STREAM_IDLE_TIMEOUT_MS;
      delete process.env.REVIEW_MODEL_CALL_TIMEOUT_MS;

      const defaultClient = createCoachClient() as unknown as {
        _options?: { fetch?: unknown };
      };
      expect(defaultClient._options?.fetch).toBeUndefined();

      const defaultModel = createCoachLanguageModel() as unknown as {
        config?: { fetch?: unknown };
      };
      expect(defaultModel.config?.fetch).toBeUndefined();

      // Long timeout (> 240s) -> custom undici fetch wired into OpenAI, Google, xAI, and OpenAI-compatible providers
      const fetchSpy = jest
        .spyOn(coachUpstreamTransport, 'fetch')
        .mockResolvedValue(new Response('{}', { status: 200 }) as never);

      for (const providerCase of [
        {
          AI_PROVIDER: 'openai',
          OPENAI_API_KEY: 'sk-test',
          OPENAI_DEFAULT_MODEL: 'gpt-5-mini',
        },
        {
          AI_PROVIDER: 'gemini',
          GEMINI_API_KEY: 'gm-test',
          GEMINI_DEFAULT_MODEL: 'gemini-2.5-flash',
        },
        {
          AI_PROVIDER: 'xai',
          XAI_API_KEY: 'xai-test',
          XAI_DEFAULT_MODEL: 'grok-4',
        },
        {
          AI_PROVIDER: 'deepseek',
          DEEPSEEK_API_KEY: 'ds-test',
          DEEPSEEK_DEFAULT_MODEL: 'deepseek-chat',
        },
      ]) {
        process.env = {
          ...original,
          SELF_HOST_MODE: 'core-local',
          AI_COACH_STEP_TIMEOUT_MS: '420000',
          ...providerCase,
        };

        const longClient = createCoachClient() as unknown as {
          _options?: { fetch?: typeof globalThis.fetch };
        };
        expect(typeof longClient._options?.fetch).toBe('function');

        const longModel = createCoachLanguageModel() as unknown as {
          config?: { fetch?: typeof globalThis.fetch };
        };
        expect(typeof longModel.config?.fetch).toBe('function');
        await longModel.config!.fetch!('https://example.test/v1', {
          method: 'POST',
        });
      }

      expect(fetchSpy).toHaveBeenCalledTimes(4);
    } finally {
      jest.restoreAllMocks();
      await closeCachedCoachUpstreamDispatchers();
    }
  });

  it('passes timeout to OpenAI SDK in createCoachClient only when transport headersTimeout exceeds 600_000ms', async () => {
    try {
      // <= 600_000ms transport timeout (420_000 + 30_000 = 450_000) keeps SDK default timeout
      process.env = {
        ...original,
        SELF_HOST_MODE: 'core-local',
        AI_PROVIDER: 'openai',
        OPENAI_API_KEY: 'sk-test',
        AI_COACH_STEP_TIMEOUT_MS: '420000',
      };
      delete process.env.AI_COACH_TOTAL_TIMEOUT_MS;
      delete process.env.REVIEW_MODEL_CALL_TIMEOUT_MS;
      const clientUnder600s = createCoachClient() as unknown as {
        _options?: { timeout?: number };
        timeout?: number;
      };
      expect(clientUnder600s._options?.timeout).toBeUndefined();
      expect(clientUnder600s.timeout).toBe(600_000);

      // > 600_000ms transport timeout (900_000 + 30_000 = 930_000) forwards timeout to OpenAI SDK
      process.env = {
        ...original,
        SELF_HOST_MODE: 'core-local',
        AI_PROVIDER: 'openai',
        OPENAI_API_KEY: 'sk-test',
        AI_COACH_STEP_TIMEOUT_MS: '900000',
      };
      const clientOver600s = createCoachClient() as unknown as {
        _options?: { timeout?: number };
        timeout?: number;
      };
      expect(clientOver600s._options?.timeout).toBe(930_000);
      expect(clientOver600s.timeout).toBe(930_000);
    } finally {
      await closeCachedCoachUpstreamDispatchers();
    }
  });
});
