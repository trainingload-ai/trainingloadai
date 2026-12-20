import type { AiModelPurpose } from '@shared/ai-model';

export type AiProvider =
  | 'openai'
  | 'openrouter'
  | 'aliyun'
  | 'deepseek'
  | 'gemini'
  | 'xai'
  | 'ollama'
  | 'custom-openai-compatible';

export type ResolvedAiModel = {
  provider: AiProvider;
  modelId: string;
  purpose: AiModelPurpose;
  enabled: boolean;
};

const PROVIDERS: AiProvider[] = [
  'openai',
  'deepseek',
  'openrouter',
  'aliyun',
  'gemini',
  'xai',
  'ollama',
  'custom-openai-compatible',
];

export function normalizeAiModelPurpose(value: unknown): AiModelPurpose {
  return String(value ?? '')
    .trim()
    .toUpperCase() === 'REASONING'
    ? 'REASONING'
    : 'DEFAULT';
}

function firstNonEmpty(...values: Array<string | undefined>): string {
  for (const value of values) {
    const trimmed = String(value ?? '').trim();
    if (trimmed) return trimmed;
  }
  return '';
}

function isSelfHostEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    Boolean(env.SELF_HOST_MODE?.trim()) ||
    String(env.DEPLOYMENT_MODE ?? '')
      .trim()
      .toLowerCase() === 'self-host'
  );
}

function providerFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): AiProvider | null {
  const selfHostProvider = String(env.AI_PROVIDER ?? '')
    .trim()
    .toLowerCase();
  if (selfHostProvider === 'none') return null;
  const configured = String(selfHostProvider || env.AI_COACH_PROVIDER || '')
    .trim()
    .toLowerCase();
  if (configured === 'deepseek') return 'deepseek';
  if (configured === 'openai') return 'openai';
  if (configured === 'openrouter') return 'openrouter';
  if (configured === 'aliyun' || configured === 'dashscope') return 'aliyun';
  if (configured === 'gemini') return 'gemini';
  if (configured === 'xai') return 'xai';
  if (configured === 'ollama') return 'ollama';
  if (configured === 'custom-openai-compatible') {
    return 'custom-openai-compatible';
  }
  if (env.SELF_HOST_MODE?.trim()) return null;
  if (env.OPENAI_API_KEY?.trim()) return 'openai';
  if (env.DEEPSEEK_API_KEY?.trim()) return 'deepseek';
  if (env.OPENROUTER_API_KEY?.trim()) return 'openrouter';
  if (env.DASHSCOPE_API_KEY?.trim()) return 'aliyun';
  return null;
}

function envPrefix(provider: AiProvider) {
  if (provider === 'custom-openai-compatible') return 'AI';
  return provider === 'aliyun' ? 'DASHSCOPE' : provider.toUpperCase();
}

function modelEnvValue(
  env: NodeJS.ProcessEnv,
  provider: AiProvider,
  suffix: string,
  activeProvider: AiProvider | null = providerFromEnv(env),
): string {
  if (provider === 'custom-openai-compatible') {
    return activeProvider === 'custom-openai-compatible'
      ? firstNonEmpty(env[`AI_${suffix}`])
      : '';
  }

  const legacySuffix =
    suffix === 'DEFAULT_MODEL'
      ? 'FLASH_MODEL'
      : suffix === 'REASONING_MODEL'
        ? 'PRO_MODEL'
        : null;
  const legacyValue =
    legacySuffix && ['openrouter', 'aliyun', 'deepseek'].includes(provider)
      ? env[`${envPrefix(provider)}_${legacySuffix}`]
      : undefined;
  return firstNonEmpty(
    env[`${envPrefix(provider)}_${suffix}`],
    legacyValue,
    provider === activeProvider ? env[`AI_${suffix}`] : undefined,
  );
}

function fallbackModelsEnvValue(
  env: NodeJS.ProcessEnv,
  provider: AiProvider,
  purpose: AiModelPurpose,
  activeProvider: AiProvider | null,
): string {
  const genericValue = env[`AI_${purpose}_FALLBACK_MODELS`];
  if (provider === 'custom-openai-compatible') {
    return activeProvider === 'custom-openai-compatible'
      ? firstNonEmpty(genericValue)
      : '';
  }
  return firstNonEmpty(
    env[`${envPrefix(provider)}_${purpose}_FALLBACK_MODELS`],
    provider === activeProvider ? genericValue : undefined,
  );
}

function splitModels(value: unknown): string[] {
  return String(value ?? '')
    .split(',')
    .map((model) => model.trim())
    .filter(Boolean);
}

function configuredEntries(
  env: NodeJS.ProcessEnv = process.env,
  options: { allowSharedPurpose?: boolean } = {},
): ResolvedAiModel[] {
  const allowSharedPurpose = options.allowSharedPurpose ?? true;
  const activeProvider = providerFromEnv(env);
  const entries: ResolvedAiModel[] = [];

  for (const provider of PROVIDERS) {
    for (const purpose of ['DEFAULT', 'REASONING'] as const) {
      const primary = modelEnvValue(
        env,
        provider,
        `${purpose}_MODEL`,
        activeProvider,
      );
      const fallbacks = splitModels(
        fallbackModelsEnvValue(env, provider, purpose, activeProvider),
      );
      for (const modelId of [primary, ...fallbacks].filter(Boolean)) {
        entries.push({ provider, modelId, purpose, enabled: true });
      }
    }
  }

  const rawJson = String(env.AI_MODEL_CATALOG_JSON ?? '').trim();
  if (rawJson) {
    const parsed = JSON.parse(rawJson) as Array<Partial<ResolvedAiModel>>;
    if (!Array.isArray(parsed)) {
      throw new Error('AI_MODEL_CATALOG_JSON must be an array');
    }
    for (const item of parsed) {
      const provider = String(item.provider ?? '').toLowerCase() as AiProvider;
      const modelId = String(item.modelId ?? '').trim();
      const purpose = normalizeAiModelPurpose(item.purpose);
      if (!PROVIDERS.includes(provider) || !modelId) {
        throw new Error('AI_MODEL_CATALOG_JSON contains an invalid entry');
      }
      entries.push({
        provider,
        modelId,
        purpose,
        enabled: item.enabled !== false,
      });
    }
  }

  const byKey = new Map<string, ResolvedAiModel>();
  for (const entry of entries) {
    if (allowSharedPurpose) {
      const key = `${entry.provider}:${entry.modelId}:${entry.purpose}`;
      byKey.set(key, entry);
      continue;
    }
    const key = `${entry.provider}:${entry.modelId}`;
    const existing = byKey.get(key);
    if (existing && existing.purpose !== entry.purpose) {
      throw new Error(`AI model catalog conflict for ${key}`);
    }
    byKey.set(key, entry);
  }
  return [...byKey.values()];
}

function normalizeLookupTarget(args: {
  provider?: string | null;
  modelId: string;
}): { provider: AiProvider; modelId: string } | null {
  const provider = String(args.provider ?? '')
    .trim()
    .toLowerCase() as AiProvider;
  const modelId = args.modelId.trim();
  if (!PROVIDERS.includes(provider) || !modelId) return null;
  return { provider, modelId };
}

export function validateAiModelCatalog(env: NodeJS.ProcessEnv = process.env) {
  configuredEntries(env, { allowSharedPurpose: isSelfHostEnv(env) });
}

export function lookupAiModel(args: {
  provider?: string | null;
  modelId: string;
  purpose?: AiModelPurpose;
}): ResolvedAiModel | null {
  const target = normalizeLookupTarget(args);
  if (!target) return null;

  const matches = configuredEntries().filter(
    (entry) =>
      entry.provider === target.provider && entry.modelId === target.modelId,
  );
  if (matches.length === 0) return null;

  if (args.purpose !== undefined) {
    const purpose = normalizeAiModelPurpose(args.purpose);
    return matches.find((entry) => entry.purpose === purpose) ?? null;
  }

  if (matches.length === 1) return matches[0];
  const enabledMatches = matches.filter((entry) => entry.enabled);
  const pool = enabledMatches.length > 0 ? enabledMatches : matches;
  return pool.find((entry) => entry.purpose === 'DEFAULT') ?? pool[0] ?? null;
}

export function resolveAiModel(purposeInput: unknown): ResolvedAiModel {
  const purpose = normalizeAiModelPurpose(purposeInput);
  const provider = providerFromEnv();
  if (!provider) throw new Error('AI_MODEL_PURPOSE_UNAVAILABLE');
  const modelId = modelEnvValue(
    process.env,
    provider,
    `${purpose}_MODEL`,
    provider,
  );
  const resolved = modelId
    ? lookupAiModel({ provider, modelId, purpose })
    : null;
  if (!resolved || !resolved.enabled || resolved.purpose !== purpose) {
    throw new Error('AI_MODEL_PURPOSE_UNAVAILABLE');
  }
  return resolved;
}

export function purposeForActualModel(args: {
  provider?: string | null;
  modelId: string;
  requestedPurpose?: AiModelPurpose;
}): AiModelPurpose | null {
  const target = normalizeLookupTarget(args);
  if (!target) return null;

  const matches = configuredEntries().filter(
    (entry) =>
      entry.provider === target.provider && entry.modelId === target.modelId,
  );
  if (matches.length === 0) return null;

  const enabledMatches = matches.filter((entry) => entry.enabled);
  const pool = enabledMatches.length > 0 ? enabledMatches : matches;
  const purposes = new Set(pool.map((entry) => entry.purpose));
  if (purposes.size === 1) {
    return pool[0].purpose;
  }
  return args.requestedPurpose
    ? normalizeAiModelPurpose(args.requestedPurpose)
    : 'DEFAULT';
}
