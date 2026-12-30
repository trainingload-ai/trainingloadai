import { isIP } from 'node:net';
import {
  getSelfHostAiProviderPreset,
  type SelfHostAiProvider,
} from '@shared/self-host-ai-catalog';
import { isSelfHostRuntimeEnabled } from '@/runtime-capabilities/runtime-capability.resolver';
import { isLoopbackHost } from '@/self-host/self-host-local-access-policy';
import { isSelfHostModeEnabled } from '@/utils/config-number.util';

export type LocalDetectionCoachProvider =
  | 'openai'
  | 'openrouter'
  | 'aliyun'
  | 'deepseek'
  | 'gemini'
  | 'xai'
  | 'ollama'
  | 'custom-openai-compatible';

const STRICT_IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const DNS_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function normalizeProvider(v: unknown): LocalDetectionCoachProvider | null {
  const s = String(v ?? '')
    .trim()
    .toLowerCase();
  if (!s) return null;
  if (s === 'openai') return 'openai';
  if (s === 'openrouter') return 'openrouter';
  if (s === 'aliyun' || s === 'dashscope') return 'aliyun';
  if (s === 'deepseek') return 'deepseek';
  if (s === 'gemini') return 'gemini';
  if (s === 'xai') return 'xai';
  if (s === 'ollama') return 'ollama';
  if (s === 'custom-openai-compatible') return 'custom-openai-compatible';
  return null;
}

function catalogProvider(
  provider: LocalDetectionCoachProvider,
): SelfHostAiProvider {
  return provider === 'aliyun' ? 'dashscope' : provider;
}

function providerPrefix(provider: LocalDetectionCoachProvider): string {
  if (provider === 'aliyun') return 'DASHSCOPE';
  if (provider === 'custom-openai-compatible') return 'AI';
  return provider.toUpperCase();
}

export function resolveCoachUpstreamProviderFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): LocalDetectionCoachProvider | null {
  const selfHostProvider = String(env.AI_PROVIDER ?? '')
    .trim()
    .toLowerCase();
  if (selfHostProvider === 'none') return null;
  const explicit = normalizeProvider(selfHostProvider || env.AI_COACH_PROVIDER);
  if (explicit) return explicit;

  if (isSelfHostModeEnabled(env)) return null;

  if (env.OPENAI_API_KEY?.trim()) return 'openai';
  if (env.OPENROUTER_API_KEY?.trim()) return 'openrouter';
  if (env.DASHSCOPE_API_KEY?.trim()) return 'aliyun';
  if (env.DEEPSEEK_API_KEY?.trim()) return 'deepseek';
  return null;
}

export function resolveCoachUpstreamBaseUrlFromEnv(
  provider: LocalDetectionCoachProvider | null,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  if (!provider) return undefined;
  if (provider === 'openrouter') {
    return env.OPENROUTER_BASE_URL?.trim() || 'https://openrouter.ai/api/v1';
  }
  if (provider === 'openai') {
    return env.OPENAI_BASE_URL?.trim() || 'https://api.openai.com/v1';
  }
  if (provider === 'aliyun') {
    return (
      env.DASHSCOPE_BASE_URL?.trim() ||
      'https://dashscope.aliyuncs.com/compatible-mode/v1'
    );
  }
  if (provider === 'deepseek') {
    return env.DEEPSEEK_BASE_URL?.trim() || 'https://api.deepseek.com';
  }
  if (provider === 'custom-openai-compatible') {
    return env.AI_BASE_URL?.trim() || undefined;
  }
  const prefix = providerPrefix(provider);
  return (
    env[`${prefix}_BASE_URL`]?.trim() ||
    env.AI_BASE_URL?.trim() ||
    getSelfHostAiProviderPreset(catalogProvider(provider)).defaultBaseUrl ||
    undefined
  );
}

function isRfc1918PrivateIpv4(hostname: string): boolean {
  if (isIP(hostname) !== 4 || !STRICT_IPV4_RE.test(hostname)) return false;
  const octets = hostname.split('.').map((part) => Number(part));
  if (
    octets.length !== 4 ||
    octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)
  ) {
    return false;
  }
  const [a, b] = octets;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function isPrivateOrLinkLocalIpv6(hostname: string): boolean {
  if (isIP(hostname) !== 6) return false;
  const firstHextetStr = hostname.split(':')[0];
  if (!firstHextetStr || !/^[0-9a-f]{1,4}$/.test(firstHextetStr)) return false;
  const firstHextet = Number.parseInt(firstHextetStr, 16);
  // fc00::/7 (Unique Local Addresses) or fe80::/10 (Link-Local Addresses)
  return (firstHextet & 0xfe00) === 0xfc00 || (firstHextet & 0xffc0) === 0xfe80;
}

function isValidMdnsLocalHostname(hostname: string): boolean {
  if (!hostname.endsWith('.local') || hostname.length > 253) return false;
  const stem = hostname.slice(0, -'.local'.length);
  if (!stem) return false;
  const labels = stem.split('.');
  return labels.length > 0 && labels.every((label) => DNS_LABEL_RE.test(label));
}

export function isLocalOrLanModelBaseUrl(baseUrl?: string | null): boolean {
  const raw = String(baseUrl ?? '').trim();
  if (!raw) return false;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }
  const hostname = parsed.hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  if (!hostname) return false;
  return (
    isLoopbackHost(hostname) ||
    hostname === 'host.docker.internal' ||
    isRfc1918PrivateIpv4(hostname) ||
    isPrivateOrLinkLocalIpv6(hostname) ||
    isValidMdnsLocalHostname(hostname)
  );
}

/**
 * Determines whether the active or specified AI Coach model endpoint is a
 * local / LAN model (e.g. Ollama, loopback, host.docker.internal, RFC1918 LAN
 * GPU host, private/link-local IPv6, or mDNS `.local`).
 *
 * Cloud guardrail: always returns false when `DEPLOYMENT_MODE=cloud`.
 */
export function isLocalCoachModel(
  provider?: LocalDetectionCoachProvider | null,
  baseUrl?: string | null,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (env.DEPLOYMENT_MODE?.trim().toLowerCase() === 'cloud') {
    return false;
  }

  const effectiveProvider =
    provider === undefined
      ? resolveCoachUpstreamProviderFromEnv(env)
      : provider;

  if (effectiveProvider === 'ollama') {
    return true;
  }

  if (!isSelfHostRuntimeEnabled(env)) {
    return false;
  }

  const effectiveBaseUrl =
    baseUrl === undefined
      ? resolveCoachUpstreamBaseUrlFromEnv(effectiveProvider, env)
      : baseUrl;

  return isLocalOrLanModelBaseUrl(effectiveBaseUrl);
}
