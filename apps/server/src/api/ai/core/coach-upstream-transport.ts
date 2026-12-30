import { createHash } from 'node:crypto';
import { Logger } from '@nestjs/common';
import {
  Agent,
  type Dispatcher,
  EnvHttpProxyAgent,
  fetch as undiciFetch,
  type RequestInit as UndiciRequestInit,
} from 'undici';
import { isLoopbackHost } from '@/self-host/self-host-local-access-policy';
import { parsePositiveIntEnv } from '@/utils/config-number.util';
import {
  isLocalCoachModel,
  type LocalDetectionCoachProvider,
} from './local-model-timeout.util';

/**
 * Node.js built-in fetch (undici) enforces a default 300s headersTimeout /
 * bodyTimeout. Activate a dedicated long-timeout undici dispatcher once any
 * configured LLM deadline exceeds 240s so slow local/reasoning calls never hit
 * the 300s transport ceiling prematurely.
 */
export const COACH_LONG_TIMEOUT_THRESHOLD_MS = 240_000;
export const COACH_TRANSPORT_TIMEOUT_HEADROOM_MS = 30_000;
export const COACH_TRANSPORT_TIMEOUT_FLOOR_MS = 330_000;
export const COACH_CONFIGURED_TIMEOUT_MAX_MS = 3_600_000;
export const COACH_TRANSPORT_TIMEOUT_MAX_MS =
  COACH_CONFIGURED_TIMEOUT_MAX_MS + COACH_TRANSPORT_TIMEOUT_HEADROOM_MS;
const LOCAL_MODEL_BASELINE_TIMEOUT_MS = 300_000;
const DEFAULT_MAX_CACHED_DISPATCHERS = 8;

const CONTROL_OR_SPACE_RE = /[\s\r\n\t\u0000-\u001f\u007f]/;
const MANDATORY_LOOPBACK_NO_PROXY_ENTRIES = [
  '127.0.0.1',
  'localhost',
  '::1',
  '[::1]',
] as const;

const COACH_TIMEOUT_ENV_KEYS = [
  'AI_COACH_STEP_TIMEOUT_MS',
  'DEEPSEEK_STEP_TIMEOUT_MS',
  'ALIYUN_STEP_TIMEOUT_MS',
  'OPENROUTER_STEP_TIMEOUT_MS',
  'AI_COACH_STREAM_IDLE_TIMEOUT_MS',
  'DEEPSEEK_STREAM_IDLE_TIMEOUT_MS',
  'ALIYUN_STREAM_IDLE_TIMEOUT_MS',
  'OPENROUTER_STREAM_IDLE_TIMEOUT_MS',
  'OLLAMA_STREAM_IDLE_TIMEOUT_MS',
  'AI_COACH_TOTAL_TIMEOUT_MS',
  'REVIEW_MODEL_CALL_TIMEOUT_MS',
  'AI_TODAY_SUGGESTION_TIMEOUT_MS',
  'AI_PLAN_EXECUTION_ADVICE_TIMEOUT_MS',
  'AI_COACH_EXPLAINER_TIMEOUT_MS',
  'AI_COMPETITION_IMPACT_TIMEOUT_MS',
  'AI_COACH_COMPRESS_TIMEOUT_MS',
] as const;

export interface CoachUpstreamTransportOptions {
  env?: NodeJS.ProcessEnv;
  provider?: LocalDetectionCoachProvider | null;
  baseUrl?: string | null;
  timeoutMs?: number;
  maxCacheSize?: number;
}

export interface CoachUpstreamProxyWarning {
  key: string;
  reason: 'invalid_proxy_url' | 'unsupported_proxy_scheme';
}

export interface CoachUpstreamTransportPlan {
  effectiveTimeoutMs: number;
  headersTimeout: number;
  bodyTimeout: number;
  mode: 'direct' | 'env-proxy' | 'fallback-native';
  proxyFingerprint: string;
  httpProxy?: string;
  httpsProxy?: string;
  noProxy?: string;
  warnings: CoachUpstreamProxyWarning[];
}

export const coachUpstreamTransport = {
  fetch: undiciFetch,
};

const logger = new Logger('CoachUpstreamTransport');
const dispatcherCache = new Map<string, Dispatcher>();

export function mergeMandatoryLoopbackNoProxy(rawNoProxy?: string): string {
  if (typeof rawNoProxy === 'string') {
    const trimmed = rawNoProxy.trim();
    if (trimmed === '*') {
      return '*';
    }
    if (trimmed) {
      const tokens = trimmed
        .split(/[,\s]+/)
        .map((token) => token.trim())
        .filter(Boolean);
      if (tokens.includes('*')) {
        return '*';
      }
    }
  }

  const seen = new Set<string>();
  const result: string[] = [];

  for (const loopback of MANDATORY_LOOPBACK_NO_PROXY_ENTRIES) {
    seen.add(loopback.toLowerCase());
    result.push(loopback);
  }

  if (typeof rawNoProxy === 'string' && rawNoProxy.trim()) {
    for (const token of rawNoProxy.split(/[,\s]+/)) {
      const cleaned = token.trim();
      if (!cleaned) continue;
      const lower = cleaned.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      result.push(cleaned);
    }
  }

  return result.join(',');
}

function isLoopbackBaseUrl(baseUrl?: string | null): boolean {
  const raw = String(baseUrl ?? '').trim();
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return isLoopbackHost(parsed.hostname);
  } catch {
    return false;
  }
}

type ParsedHttpProxyResult =
  | { kind: 'absent' }
  | { kind: 'http'; value: string }
  | { kind: 'unsupported'; key: string }
  | { kind: 'invalid'; key: string };

function parseSingleHttpProxy(
  key: string,
  raw: string | undefined,
): ParsedHttpProxyResult {
  if (typeof raw !== 'string') return { kind: 'absent' };
  const trimmed = raw.trim();
  if (!trimmed) return { kind: 'absent' };
  if (CONTROL_OR_SPACE_RE.test(trimmed)) {
    return { kind: 'invalid', key };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { kind: 'invalid', key };
  }

  if (
    !parsed.hostname ||
    parsed.search !== '' ||
    parsed.hash !== '' ||
    (parsed.pathname !== '' && parsed.pathname !== '/') ||
    trimmed.endsWith('?') ||
    trimmed.endsWith('#')
  ) {
    return { kind: 'invalid', key };
  }

  if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
    return { kind: 'http', value: trimmed };
  }

  return { kind: 'unsupported', key };
}

function resolveProxyPair(
  env: NodeJS.ProcessEnv,
  upperKey: 'HTTP_PROXY' | 'HTTPS_PROXY' | 'ALL_PROXY',
  lowerKey: 'http_proxy' | 'https_proxy' | 'all_proxy',
  warnings: CoachUpstreamProxyWarning[],
): { httpValue?: string; hasUnsupported: boolean } {
  const candidates: Array<[string, string | undefined]> = [
    [upperKey, env[upperKey]],
    [lowerKey, env[lowerKey]],
  ];

  let hasUnsupported = false;
  for (const [key, raw] of candidates) {
    const parsed = parseSingleHttpProxy(key, raw);
    if (parsed.kind === 'absent') continue;
    if (parsed.kind === 'http') {
      return { httpValue: parsed.value, hasUnsupported };
    }
    if (parsed.kind === 'unsupported') {
      hasUnsupported = true;
      warnings.push({ key: parsed.key, reason: 'unsupported_proxy_scheme' });
      continue;
    }
    warnings.push({ key: parsed.key, reason: 'invalid_proxy_url' });
  }

  return { hasUnsupported };
}

function resolveRawNoProxy(env: NodeJS.ProcessEnv): string | undefined {
  const upper = env.NO_PROXY?.trim();
  if (upper) return upper;
  const lower = env.no_proxy?.trim();
  if (lower) return lower;
  return undefined;
}

export function resolveCoachUpstreamEffectiveTimeoutMs(
  options: CoachUpstreamTransportOptions = {},
): number {
  const env = options.env ?? process.env;
  let maxTimeoutMs = 0;

  if (
    typeof options.timeoutMs === 'number' &&
    Number.isFinite(options.timeoutMs) &&
    options.timeoutMs > 0
  ) {
    maxTimeoutMs = Math.max(
      maxTimeoutMs,
      Math.min(COACH_CONFIGURED_TIMEOUT_MAX_MS, Math.trunc(options.timeoutMs)),
    );
  }

  for (const key of COACH_TIMEOUT_ENV_KEYS) {
    const parsed = parsePositiveIntEnv(env[key], 0, {
      min: 1,
      max: COACH_CONFIGURED_TIMEOUT_MAX_MS,
      outOfRange: 'clamp',
    });
    if (parsed > maxTimeoutMs) {
      maxTimeoutMs = parsed;
    }
  }

  if (isLocalCoachModel(options.provider, options.baseUrl, env)) {
    maxTimeoutMs = Math.max(maxTimeoutMs, LOCAL_MODEL_BASELINE_TIMEOUT_MS);
  }

  return maxTimeoutMs;
}

export function resolveCoachUpstreamTransportConfig(
  options: CoachUpstreamTransportOptions = {},
): CoachUpstreamTransportPlan | null {
  const env = options.env ?? process.env;
  const effectiveTimeoutMs = resolveCoachUpstreamEffectiveTimeoutMs(options);
  if (effectiveTimeoutMs <= COACH_LONG_TIMEOUT_THRESHOLD_MS) {
    return null;
  }

  const transportTimeoutMs = Math.min(
    COACH_TRANSPORT_TIMEOUT_MAX_MS,
    Math.max(
      effectiveTimeoutMs + COACH_TRANSPORT_TIMEOUT_HEADROOM_MS,
      COACH_TRANSPORT_TIMEOUT_FLOOR_MS,
    ),
  );

  const warnings: CoachUpstreamProxyWarning[] = [];
  const httpResolved = resolveProxyPair(
    env,
    'HTTP_PROXY',
    'http_proxy',
    warnings,
  );
  const httpsResolved = resolveProxyPair(
    env,
    'HTTPS_PROXY',
    'https_proxy',
    warnings,
  );

  const hasUnsupportedHttpSlot =
    httpResolved.hasUnsupported && !httpResolved.httpValue;
  const hasUnsupportedHttpsSlot =
    httpsResolved.hasUnsupported && !httpsResolved.httpValue;

  // Only inspect ALL_PROXY when at least one of HTTP_PROXY / HTTPS_PROXY lacks
  // a valid HTTP(S) proxy value. Never let ALL_PROXY overwrite an explicitly
  // configured unsupported HTTP_PROXY or HTTPS_PROXY slot.
  const needsAllProxyFallback =
    !httpResolved.httpValue || !httpsResolved.httpValue;
  const allResolved = needsAllProxyFallback
    ? resolveProxyPair(env, 'ALL_PROXY', 'all_proxy', warnings)
    : { httpValue: undefined, hasUnsupported: false };

  const httpProxy = hasUnsupportedHttpSlot
    ? undefined
    : (httpResolved.httpValue ?? allResolved.httpValue);
  const httpsProxy = hasUnsupportedHttpsSlot
    ? undefined
    : (httpsResolved.httpValue ?? allResolved.httpValue);

  const hasUnsupportedAllFallback =
    needsAllProxyFallback &&
    allResolved.hasUnsupported &&
    !allResolved.httpValue;
  const hasEffectiveUnsupportedProxy =
    hasUnsupportedHttpSlot ||
    hasUnsupportedHttpsSlot ||
    hasUnsupportedAllFallback;

  // Whenever any effective proxy slot targets an unsupported scheme (e.g.
  // socks5:// or socks5h://), fall back safely to native default fetch for
  // remote targets instead of silently rerouting via another proxy slot.
  // Loopback targets bypass proxies and keep the direct long-timeout Agent.
  if (hasEffectiveUnsupportedProxy) {
    if (isLoopbackBaseUrl(options.baseUrl)) {
      return {
        effectiveTimeoutMs,
        headersTimeout: transportTimeoutMs,
        bodyTimeout: transportTimeoutMs,
        mode: 'direct',
        proxyFingerprint: 'direct',
        warnings,
      };
    }
    return {
      effectiveTimeoutMs,
      headersTimeout: transportTimeoutMs,
      bodyTimeout: transportTimeoutMs,
      mode: 'fallback-native',
      proxyFingerprint: 'fallback-native',
      warnings,
    };
  }

  const hasHttpProxy = Boolean(httpProxy || httpsProxy);
  if (hasHttpProxy) {
    const noProxy = mergeMandatoryLoopbackNoProxy(resolveRawNoProxy(env));
    const proxyFingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          httpProxy: httpProxy ?? '',
          httpsProxy: httpsProxy ?? '',
          noProxy,
        }),
      )
      .digest('hex');

    return {
      effectiveTimeoutMs,
      headersTimeout: transportTimeoutMs,
      bodyTimeout: transportTimeoutMs,
      mode: 'env-proxy',
      proxyFingerprint,
      httpProxy,
      httpsProxy,
      noProxy,
      warnings,
    };
  }

  return {
    effectiveTimeoutMs,
    headersTimeout: transportTimeoutMs,
    bodyTimeout: transportTimeoutMs,
    mode: 'direct',
    proxyFingerprint: 'direct',
    warnings,
  };
}

function logSanitizedWarnings(warnings: CoachUpstreamProxyWarning[]): void {
  for (const warning of warnings) {
    logger.warn(
      `[coach-upstream-transport] ignoring proxy configuration key=${warning.key} reason=${warning.reason}`,
    );
  }
}

export function resolveCoachUpstreamDispatcher(
  options: CoachUpstreamTransportOptions = {},
): Dispatcher | undefined {
  const plan = resolveCoachUpstreamTransportConfig(options);
  if (!plan) return undefined;

  if (plan.warnings.length > 0) {
    logSanitizedWarnings(plan.warnings);
  }

  if (plan.mode === 'fallback-native') {
    return undefined;
  }

  const cacheKey = `${plan.headersTimeout}:${plan.bodyTimeout}:${plan.mode}:${plan.proxyFingerprint}`;
  const cached = dispatcherCache.get(cacheKey);
  if (cached) {
    // Refresh LRU order.
    dispatcherCache.delete(cacheKey);
    dispatcherCache.set(cacheKey, cached);
    return cached;
  }

  let dispatcher: Dispatcher;
  try {
    if (plan.mode === 'env-proxy') {
      dispatcher = new EnvHttpProxyAgent({
        headersTimeout: plan.headersTimeout,
        bodyTimeout: plan.bodyTimeout,
        // Always pass explicit strings (never undefined) so EnvHttpProxyAgent
        // stays strictly isolated from global process.env.
        httpProxy: plan.httpProxy ?? '',
        httpsProxy: plan.httpsProxy ?? '',
        noProxy: plan.noProxy,
      });
    } else {
      dispatcher = new Agent({
        headersTimeout: plan.headersTimeout,
        bodyTimeout: plan.bodyTimeout,
      });
    }
  } catch {
    logger.warn(
      `[coach-upstream-transport] failed to create dispatcher mode=${plan.mode}; falling back to default fetch`,
    );
    return undefined;
  }

  const maxSize = Math.max(
    1,
    Math.trunc(options.maxCacheSize ?? DEFAULT_MAX_CACHED_DISPATCHERS),
  );
  while (dispatcherCache.size >= maxSize) {
    const oldestKey = dispatcherCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = dispatcherCache.get(oldestKey);
    dispatcherCache.delete(oldestKey);
    if (oldest) {
      void oldest.close().catch(() => undefined);
    }
  }

  dispatcherCache.set(cacheKey, dispatcher);
  return dispatcher;
}

export function createCoachUpstreamFetch(
  options: CoachUpstreamTransportOptions = {},
): typeof globalThis.fetch | undefined {
  const dispatcher = resolveCoachUpstreamDispatcher(options);
  if (!dispatcher) return undefined;

  return (input, init) => {
    const undiciInit: UndiciRequestInit = {
      ...(init as unknown as UndiciRequestInit),
      dispatcher,
    };
    return coachUpstreamTransport.fetch(
      input as Parameters<typeof undiciFetch>[0],
      undiciInit,
    ) as unknown as Promise<Response>;
  };
}

export function getCoachUpstreamDispatcherCacheSize(): number {
  return dispatcherCache.size;
}

export async function closeCachedCoachUpstreamDispatchers(): Promise<void> {
  const dispatchers = [...dispatcherCache.values()];
  dispatcherCache.clear();
  await Promise.allSettled(dispatchers.map((d) => d.close()));
}
