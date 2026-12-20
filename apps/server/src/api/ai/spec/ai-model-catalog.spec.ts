import { describe, expect, it } from '@jest/globals';
import {
  lookupAiModel,
  purposeForActualModel,
  resolveAiModel,
  validateAiModelCatalog,
} from '../ai-model-catalog';

const CLEAN_AI_ENV: Record<string, undefined> = {
  SELF_HOST_MODE: undefined,
  DEPLOYMENT_MODE: undefined,
  AI_PROVIDER: undefined,
  AI_COACH_PROVIDER: undefined,
  AI_API_KEY: undefined,
  AI_BASE_URL: undefined,
  AI_DEFAULT_MODEL: undefined,
  AI_REASONING_MODEL: undefined,
  AI_DEFAULT_FALLBACK_MODELS: undefined,
  AI_REASONING_FALLBACK_MODELS: undefined,
  AI_MODEL_CATALOG_JSON: undefined,
  OPENAI_API_KEY: undefined,
  OPENAI_DEFAULT_MODEL: undefined,
  OPENAI_REASONING_MODEL: undefined,
  OPENAI_DEFAULT_FALLBACK_MODELS: undefined,
  OPENAI_REASONING_FALLBACK_MODELS: undefined,
  DEEPSEEK_API_KEY: undefined,
  DEEPSEEK_DEFAULT_MODEL: undefined,
  DEEPSEEK_REASONING_MODEL: undefined,
  DEEPSEEK_FLASH_MODEL: undefined,
  DEEPSEEK_PRO_MODEL: undefined,
  DEEPSEEK_DEFAULT_FALLBACK_MODELS: undefined,
  DEEPSEEK_REASONING_FALLBACK_MODELS: undefined,
  OPENROUTER_API_KEY: undefined,
  OPENROUTER_DEFAULT_MODEL: undefined,
  OPENROUTER_REASONING_MODEL: undefined,
  OPENROUTER_FLASH_MODEL: undefined,
  OPENROUTER_PRO_MODEL: undefined,
  OPENROUTER_DEFAULT_FALLBACK_MODELS: undefined,
  OPENROUTER_REASONING_FALLBACK_MODELS: undefined,
  DASHSCOPE_API_KEY: undefined,
  DASHSCOPE_DEFAULT_MODEL: undefined,
  DASHSCOPE_REASONING_MODEL: undefined,
  DASHSCOPE_FLASH_MODEL: undefined,
  DASHSCOPE_PRO_MODEL: undefined,
  DASHSCOPE_DEFAULT_FALLBACK_MODELS: undefined,
  DASHSCOPE_REASONING_FALLBACK_MODELS: undefined,
  GEMINI_API_KEY: undefined,
  GEMINI_DEFAULT_MODEL: undefined,
  GEMINI_REASONING_MODEL: undefined,
  GEMINI_DEFAULT_FALLBACK_MODELS: undefined,
  GEMINI_REASONING_FALLBACK_MODELS: undefined,
  XAI_API_KEY: undefined,
  XAI_DEFAULT_MODEL: undefined,
  XAI_REASONING_MODEL: undefined,
  XAI_DEFAULT_FALLBACK_MODELS: undefined,
  XAI_REASONING_FALLBACK_MODELS: undefined,
  OLLAMA_API_KEY: undefined,
  OLLAMA_DEFAULT_MODEL: undefined,
  OLLAMA_REASONING_MODEL: undefined,
  OLLAMA_DEFAULT_FALLBACK_MODELS: undefined,
  OLLAMA_REASONING_FALLBACK_MODELS: undefined,
};

function withEnvironment<T>(
  values: Record<string, string | undefined>,
  run: () => T,
): T {
  const merged: Record<string, string | undefined> = {
    ...CLEAN_AI_ENV,
    ...values,
  };
  const previous = new Map(
    Object.keys(merged).map((key) => [key, process.env[key]]),
  );
  try {
    for (const [key, value] of Object.entries(merged)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    return run();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

describe('AI model catalog self-host provider selection', () => {
  it('resolves custom OpenAI-compatible default and reasoning models', () => {
    withEnvironment(
      {
        SELF_HOST_MODE: 'extended',
        AI_PROVIDER: 'custom-openai-compatible',
        AI_DEFAULT_MODEL: 'local-default',
        AI_REASONING_MODEL: 'local-reasoning',
        AI_COACH_PROVIDER: undefined,
        DEEPSEEK_API_KEY: 'stale-managed-key',
      },
      () => {
        expect(resolveAiModel('DEFAULT')).toEqual(
          expect.objectContaining({
            provider: 'custom-openai-compatible',
            modelId: 'local-default',
            purpose: 'DEFAULT',
          }),
        );
        expect(resolveAiModel('REASONING')).toEqual(
          expect.objectContaining({
            provider: 'custom-openai-compatible',
            modelId: 'local-reasoning',
            purpose: 'REASONING',
          }),
        );
        expect(
          lookupAiModel({
            provider: 'custom-openai-compatible',
            modelId: 'local-default',
          }),
        ).not.toBeNull();
      },
    );
  });

  it('does not infer a provider from stale managed credentials in self-host mode', () => {
    withEnvironment(
      {
        SELF_HOST_MODE: 'extended',
        AI_PROVIDER: undefined,
        AI_COACH_PROVIDER: undefined,
        DEEPSEEK_API_KEY: 'stale-managed-key',
        DEEPSEEK_DEFAULT_MODEL: 'deepseek-chat',
      },
      () => {
        expect(() => resolveAiModel('DEFAULT')).toThrow(
          'AI_MODEL_PURPOSE_UNAVAILABLE',
        );
      },
    );
  });

  it('keeps managed DeepSeek tier model variables compatible', () => {
    withEnvironment(
      {
        SELF_HOST_MODE: undefined,
        AI_PROVIDER: undefined,
        AI_COACH_PROVIDER: 'deepseek',
        DEEPSEEK_API_KEY: 'secret',
        DEEPSEEK_DEFAULT_MODEL: undefined,
        DEEPSEEK_REASONING_MODEL: undefined,
        DEEPSEEK_FLASH_MODEL: 'deepseek-flash',
        DEEPSEEK_PRO_MODEL: 'deepseek-v4-pro',
      },
      () => {
        expect(resolveAiModel('DEFAULT')).toMatchObject({
          provider: 'deepseek',
          modelId: 'deepseek-flash',
          purpose: 'DEFAULT',
        });
        expect(resolveAiModel('REASONING')).toMatchObject({
          provider: 'deepseek',
          modelId: 'deepseek-v4-pro',
          purpose: 'REASONING',
        });
      },
    );
  });

  it('supports single-model custom-openai-compatible (LM Studio) without polluting openai', () => {
    withEnvironment(
      {
        SELF_HOST_MODE: 'connected',
        AI_PROVIDER: 'custom-openai-compatible',
        AI_DEFAULT_MODEL: 'qwen3.5-9b',
        AI_REASONING_MODEL: 'qwen3.5-9b',
      },
      () => {
        expect(() => validateAiModelCatalog(process.env)).not.toThrow();
        expect(resolveAiModel('DEFAULT')).toEqual({
          provider: 'custom-openai-compatible',
          modelId: 'qwen3.5-9b',
          purpose: 'DEFAULT',
          enabled: true,
        });
        expect(resolveAiModel('REASONING')).toEqual({
          provider: 'custom-openai-compatible',
          modelId: 'qwen3.5-9b',
          purpose: 'REASONING',
          enabled: true,
        });
        expect(
          purposeForActualModel({
            provider: 'custom-openai-compatible',
            modelId: 'qwen3.5-9b',
            requestedPurpose: 'REASONING',
          }),
        ).toBe('REASONING');
        expect(
          purposeForActualModel({
            provider: 'custom-openai-compatible',
            modelId: 'qwen3.5-9b',
            requestedPurpose: 'DEFAULT',
          }),
        ).toBe('DEFAULT');
        expect(
          purposeForActualModel({
            provider: 'custom-openai-compatible',
            modelId: 'qwen3.5-9b',
          }),
        ).toBe('DEFAULT');
        expect(
          lookupAiModel({
            provider: 'openai',
            modelId: 'qwen3.5-9b',
          }),
        ).toBeNull();
      },
    );
  });

  it('supports official single-model presets for gemini, xai, and ollama without cross-provider pollution', () => {
    const cases = [
      {
        provider: 'gemini' as const,
        modelId: 'gemini-3.8-flash',
        env: {
          SELF_HOST_MODE: 'connected',
          AI_PROVIDER: 'gemini',
          GEMINI_DEFAULT_MODEL: 'gemini-3.8-flash',
          GEMINI_REASONING_MODEL: 'gemini-3.8-flash',
          AI_DEFAULT_MODEL: 'gemini-3.8-flash',
          AI_REASONING_MODEL: 'gemini-3.8-flash',
        },
      },
      {
        provider: 'xai' as const,
        modelId: 'grok-4.7',
        env: {
          SELF_HOST_MODE: 'connected',
          AI_PROVIDER: 'xai',
          XAI_DEFAULT_MODEL: 'grok-4.7',
          XAI_REASONING_MODEL: 'grok-4.7',
          AI_DEFAULT_MODEL: 'grok-4.7',
          AI_REASONING_MODEL: 'grok-4.7',
        },
      },
      {
        provider: 'ollama' as const,
        modelId: 'qwen3.5-9b',
        env: {
          SELF_HOST_MODE: 'connected',
          AI_PROVIDER: 'ollama',
          OLLAMA_DEFAULT_MODEL: 'qwen3.5-9b',
          OLLAMA_REASONING_MODEL: 'qwen3.5-9b',
          AI_DEFAULT_MODEL: 'qwen3.5-9b',
          AI_REASONING_MODEL: 'qwen3.5-9b',
        },
      },
    ];

    for (const item of cases) {
      withEnvironment(item.env, () => {
        expect(() => validateAiModelCatalog(process.env)).not.toThrow();
        expect(resolveAiModel('DEFAULT')).toEqual({
          provider: item.provider,
          modelId: item.modelId,
          purpose: 'DEFAULT',
          enabled: true,
        });
        expect(resolveAiModel('REASONING')).toEqual({
          provider: item.provider,
          modelId: item.modelId,
          purpose: 'REASONING',
          enabled: true,
        });
        expect(
          lookupAiModel({ provider: 'openai', modelId: item.modelId }),
        ).toBeNull();
        expect(
          lookupAiModel({
            provider: 'custom-openai-compatible',
            modelId: item.modelId,
          }),
        ).toBeNull();
      });
    }
  });

  it('scopes generic AI_* fallback to the active provider and leaves no ghost entries when inactive', () => {
    for (const provider of ['ollama', 'gemini', 'xai'] as const) {
      withEnvironment(
        {
          SELF_HOST_MODE: 'connected',
          AI_PROVIDER: provider,
          AI_DEFAULT_MODEL: 'shared-default',
          AI_REASONING_MODEL: 'shared-reasoning',
          AI_DEFAULT_FALLBACK_MODELS: 'shared-fallback',
        },
        () => {
          expect(resolveAiModel('DEFAULT')).toEqual({
            provider,
            modelId: 'shared-default',
            purpose: 'DEFAULT',
            enabled: true,
          });
          expect(resolveAiModel('REASONING')).toEqual({
            provider,
            modelId: 'shared-reasoning',
            purpose: 'REASONING',
            enabled: true,
          });
          expect(
            lookupAiModel({
              provider,
              modelId: 'shared-fallback',
              purpose: 'DEFAULT',
            }),
          ).toEqual({
            provider,
            modelId: 'shared-fallback',
            purpose: 'DEFAULT',
            enabled: true,
          });
          expect(
            lookupAiModel({ provider: 'openai', modelId: 'shared-default' }),
          ).toBeNull();
          expect(
            lookupAiModel({
              provider: 'custom-openai-compatible',
              modelId: 'shared-default',
            }),
          ).toBeNull();
          expect(
            lookupAiModel({
              provider: 'custom-openai-compatible',
              modelId: 'shared-fallback',
            }),
          ).toBeNull();
        },
      );
    }

    for (const providerValue of ['none', undefined] as const) {
      withEnvironment(
        {
          SELF_HOST_MODE: 'connected',
          AI_PROVIDER: providerValue,
          AI_DEFAULT_MODEL: 'ghost-default',
          AI_REASONING_MODEL: 'ghost-reasoning',
          AI_DEFAULT_FALLBACK_MODELS: 'ghost-fallback',
        },
        () => {
          expect(() => validateAiModelCatalog(process.env)).not.toThrow();
          expect(
            lookupAiModel({
              provider: 'custom-openai-compatible',
              modelId: 'ghost-default',
            }),
          ).toBeNull();
          expect(
            lookupAiModel({ provider: 'openai', modelId: 'ghost-default' }),
          ).toBeNull();
          expect(
            lookupAiModel({ provider: 'ollama', modelId: 'ghost-fallback' }),
          ).toBeNull();
        },
      );
    }
  });

  it('treats empty-string env vars as unset when falling back to legacy or generic values', () => {
    withEnvironment(
      {
        AI_COACH_PROVIDER: 'deepseek',
        DEEPSEEK_API_KEY: 'secret',
        DEEPSEEK_DEFAULT_MODEL: '',
        DEEPSEEK_REASONING_MODEL: '   ',
        DEEPSEEK_FLASH_MODEL: 'deepseek-flash',
        DEEPSEEK_PRO_MODEL: 'deepseek-v4-pro',
        DEEPSEEK_DEFAULT_FALLBACK_MODELS: '',
        AI_DEFAULT_FALLBACK_MODELS: 'deepseek-fallback',
      },
      () => {
        expect(resolveAiModel('DEFAULT')).toEqual({
          provider: 'deepseek',
          modelId: 'deepseek-flash',
          purpose: 'DEFAULT',
          enabled: true,
        });
        expect(resolveAiModel('REASONING')).toEqual({
          provider: 'deepseek',
          modelId: 'deepseek-v4-pro',
          purpose: 'REASONING',
          enabled: true,
        });
        expect(
          lookupAiModel({
            provider: 'deepseek',
            modelId: 'deepseek-fallback',
            purpose: 'DEFAULT',
          }),
        ).toEqual({
          provider: 'deepseek',
          modelId: 'deepseek-fallback',
          purpose: 'DEFAULT',
          enabled: true,
        });
        expect(
          lookupAiModel({
            provider: 'openai',
            modelId: 'deepseek-fallback',
          }),
        ).toBeNull();
      },
    );
  });

  it('respects AI_MODEL_CATALOG_JSON enabled overrides per purpose on shared models', () => {
    withEnvironment(
      {
        SELF_HOST_MODE: 'connected',
        AI_PROVIDER: 'custom-openai-compatible',
        AI_DEFAULT_MODEL: 'qwen3.5-9b',
        AI_REASONING_MODEL: 'qwen3.5-9b',
        AI_MODEL_CATALOG_JSON: JSON.stringify([
          {
            provider: 'custom-openai-compatible',
            modelId: 'qwen3.5-9b',
            purpose: 'DEFAULT',
            enabled: false,
          },
        ]),
      },
      () => {
        expect(() => resolveAiModel('DEFAULT')).toThrow(
          'AI_MODEL_PURPOSE_UNAVAILABLE',
        );
        expect(resolveAiModel('REASONING')).toEqual({
          provider: 'custom-openai-compatible',
          modelId: 'qwen3.5-9b',
          purpose: 'REASONING',
          enabled: true,
        });
        expect(
          lookupAiModel({
            provider: 'custom-openai-compatible',
            modelId: 'qwen3.5-9b',
          }),
        ).toEqual({
          provider: 'custom-openai-compatible',
          modelId: 'qwen3.5-9b',
          purpose: 'REASONING',
          enabled: true,
        });
      },
    );
  });

  it('keeps strict managed cloud conflict checks and anti-bypass purpose resolution', () => {
    withEnvironment(
      {
        AI_COACH_PROVIDER: 'deepseek',
        DEEPSEEK_API_KEY: 'secret',
        DEEPSEEK_DEFAULT_MODEL: 'deepseek-shared',
        DEEPSEEK_REASONING_MODEL: 'deepseek-shared',
      },
      () => {
        expect(() => validateAiModelCatalog(process.env)).toThrow(
          'AI model catalog conflict for deepseek:deepseek-shared',
        );
      },
    );

    withEnvironment(
      {
        AI_COACH_PROVIDER: 'deepseek',
        DEEPSEEK_API_KEY: 'secret',
        DEEPSEEK_FLASH_MODEL: 'deepseek-flash',
        DEEPSEEK_PRO_MODEL: 'deepseek-v4-pro',
        AI_MODEL_CATALOG_JSON: JSON.stringify([
          {
            provider: 'deepseek',
            modelId: 'deepseek-flash',
            purpose: 'REASONING',
            enabled: true,
          },
        ]),
      },
      () => {
        expect(() => validateAiModelCatalog(process.env)).toThrow(
          'AI model catalog conflict for deepseek:deepseek-flash',
        );
      },
    );

    withEnvironment(
      {
        AI_COACH_PROVIDER: 'deepseek',
        DEEPSEEK_API_KEY: 'secret',
        DEEPSEEK_FLASH_MODEL: 'deepseek-flash',
        DEEPSEEK_PRO_MODEL: 'deepseek-v4-pro',
      },
      () => {
        expect(() => validateAiModelCatalog(process.env)).not.toThrow();
        expect(
          purposeForActualModel({
            provider: 'deepseek',
            modelId: 'deepseek-flash',
            requestedPurpose: 'REASONING',
          }),
        ).toBe('DEFAULT');
      },
    );

    withEnvironment(
      {
        DEPLOYMENT_MODE: 'self-host',
        AI_PROVIDER: 'custom-openai-compatible',
        AI_DEFAULT_MODEL: 'qwen3.5-9b',
        AI_REASONING_MODEL: 'qwen3.5-9b',
      },
      () => {
        expect(() => validateAiModelCatalog(process.env)).not.toThrow();
      },
    );
  });
});
