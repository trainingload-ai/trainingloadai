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

function parseIpv6Hextets(hostname: string): number[] | null {
  if (isIP(hostname) !== 6) return null;
  const doubleColonParts = hostname.split('::');
  if (doubleColonParts.length > 2) return null;

  const expandSide = (side: string): number[] | null => {
    if (!side) return [];
    const tokens = side.split(':');
    const out: number[] = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i];
      if (token.includes('.')) {
        if (i !== tokens.length - 1 || isIP(token) !== 4) return null;
        const octets = token.split('.').map((part) => Number(part));
        if (octets.length !== 4) return null;
        out.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/i.test(token)) return null;
        out.push(Number.parseInt(token, 16));
      }
    }
    return out;
  };

  if (doubleColonParts.length === 1) {
    const hextets = expandSide(doubleColonParts[0]);
    return hextets && hextets.length === 8 ? hextets : null;
  }

  const left = expandSide(doubleColonParts[0]);
  const right = expandSide(doubleColonParts[1]);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

function isIpv4MappedLocalOrLanIpv6(hostname: string): boolean {
  const hextets = parseIpv6Hextets(hostname);
  if (!hextets) return false;
  if (
    hextets[0] !== 0 ||
    hextets[1] !== 0 ||
    hextets[2] !== 0 ||
    hextets[3] !== 0 ||
    hextets[4] !== 0 ||
    hextets[5] !== 0xffff
  ) {
    return false;
  }
  const a = (hextets[6] >> 8) & 0xff;
  const b = hextets[6] & 0xff;
  const c = (hextets[7] >> 8) & 0xff;
  const d = hextets[7] & 0xff;
  const mappedIpv4 = `${a}.${b}.${c}.${d}`;
  return isLoopbackHost(mappedIpv4) || isRfc1918PrivateIpv4(mappedIpv4);
}

function isPrivateOrLinkLocalIpv6(hostname: string): boolean {
  if (isIP(hostname) !== 6) return false;
  if (isIpv4MappedLocalOrLanIpv6(hostname)) return true;
  const firstHextetStr = hostname.split(':')[0];
  if (!firstHextetStr || !/^[0-9a-f]{1,4}$/.test(firstHextetStr)) return false;
  const firstHextet = Number.parseInt(firstHextetStr, 16);
  // fc00::/7 (Unique Local Addresses) or fe80::/10 (Link-Local Addresses)
  return (firstHextet & 0xfe00) === 0xfc00 || (firstHextet & 0xffc0) === 0xfe80;
}

export function isLocalOrLanHostname(rawHostname: string): boolean {
  const hostname = rawHostname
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
  return isLocalOrLanHostname(parsed.hostname);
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
