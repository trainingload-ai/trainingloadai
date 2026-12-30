import { isIP } from 'node:net';
import { isPrivateOrLocalHostname } from '@/bootstrap/self-host-network-security';
import { isSelfHostModeEnabled } from '@/utils/config-number.util';

export const TRUSTED_BACKEND_CLIENT_IP_HEADER = 'x-trainingload-client-ip';

export type ClientIpRequestLike = {
  ip?: string;
  headers?: Record<string, unknown>;
  socket?: { remoteAddress?: string | null };
  connection?: { remoteAddress?: string | null };
};

type ParsedCidr =
  | { version: 4; base: bigint; prefix: number }
  | { version: 6; base: bigint; prefix: number };

function stripIpv6Brackets(value: string): string {
  return value.startsWith('[') && value.endsWith(']')
    ? value.slice(1, -1)
    : value;
}

/**
 * Normalize a single IPv4 or IPv6 literal, unwrapping IPv4-mapped IPv6
 * addresses (e.g. `::ffff:172.18.0.4` -> `172.18.0.4`). Returns null for
 * malformed values or multi-address strings.
 */
export function normalizeIpAddress(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = stripIpv6Brackets(raw.trim());
  if (!trimmed || trimmed.includes(',') || /\s/.test(trimmed)) return null;

  const lower = trimmed.toLowerCase();
  if (lower.startsWith('::ffff:')) {
    const mapped = lower.slice('::ffff:'.length);
    if (isIP(mapped) === 4) return mapped;
  }

  const version = isIP(lower);
  if (version === 4 || version === 6) return lower;
  return null;
}

function ipv4ToBigInt(ip: string): bigint | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = BigInt(0);
  for (const part of parts) {
    const octet = Number(part);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) return null;
    value = (value << BigInt(8)) | BigInt(octet);
  }
  return value;
}

function ipv6ToBigInt(ip: string): bigint | null {
  const withoutZone = ip.split('%', 1)[0];
  if (!withoutZone) return null;

  // Handle trailing dotted IPv4 segment (e.g. ::ffff:10.0.0.1 if not already unwrapped)
  let working = withoutZone;
  const lastColon = working.lastIndexOf(':');
  if (lastColon >= 0 && working.slice(lastColon + 1).includes('.')) {
    const v4 = ipv4ToBigInt(working.slice(lastColon + 1));
    if (v4 === null) return null;
    const high = Number((v4 >> BigInt(16)) & BigInt(0xffff)).toString(16);
    const low = Number(v4 & BigInt(0xffff)).toString(16);
    working = `${working.slice(0, lastColon)}:${high}:${low}`;
  }

  const doubleColonParts = working.split('::');
  if (doubleColonParts.length > 2) return null;

  const head = doubleColonParts[0]
    ? doubleColonParts[0].split(':').filter(Boolean)
    : [];
  const tail =
    doubleColonParts.length === 2 && doubleColonParts[1]
      ? doubleColonParts[1].split(':').filter(Boolean)
      : [];
  const missing =
    doubleColonParts.length === 2 ? 8 - (head.length + tail.length) : 0;
  if (missing < 0 || (doubleColonParts.length === 1 && head.length !== 8)) {
    return null;
  }

  const groups = [...head, ...Array<string>(missing).fill('0'), ...tail];
  if (groups.length !== 8) return null;

  let value = BigInt(0);
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(group)) return null;
    value = (value << BigInt(16)) | BigInt(Number.parseInt(group, 16));
  }
  return value;
}

function parseCidr(raw: string): ParsedCidr | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const slashIndex = trimmed.indexOf('/');
  const hostPart = slashIndex >= 0 ? trimmed.slice(0, slashIndex) : trimmed;
  const normalized = normalizeIpAddress(hostPart);
  if (!normalized) return null;

  const version = isIP(normalized);
  if (version !== 4 && version !== 6) return null;
  const maxPrefix = version === 4 ? 32 : 128;

  let prefix = maxPrefix;
  if (slashIndex >= 0) {
    const prefixText = trimmed.slice(slashIndex + 1).trim();
    if (!/^\d+$/.test(prefixText)) return null;
    prefix = Number(prefixText);
    // Reject /0 wildcards so a misconfigured allowlist cannot trust the public internet.
    if (!Number.isInteger(prefix) || prefix <= 0 || prefix > maxPrefix) {
      return null;
    }
  }

  const base =
    version === 4 ? ipv4ToBigInt(normalized) : ipv6ToBigInt(normalized);
  if (base === null) return null;
  return { version, base, prefix };
}

function matchesCidr(ip: string, cidr: ParsedCidr): boolean {
  const version = isIP(ip);
  if (version !== cidr.version) return false;
  const bits = BigInt(version === 4 ? 32 : 128);
  const value = version === 4 ? ipv4ToBigInt(ip) : ipv6ToBigInt(ip);
  if (value === null) return false;
  const shift = bits - BigInt(cidr.prefix);
  return value >> shift === cidr.base >> shift;
}

function readSingleHeaderValue(
  headers: Record<string, unknown> | undefined,
  name: string,
): string | null {
  if (!headers) return null;
  const direct = headers[name];
  if (typeof direct === 'string') return direct;
  if (Array.isArray(direct)) return null;
  const lowerTarget = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== lowerTarget) continue;
    return typeof value === 'string' ? value : null;
  }
  return null;
}

/**
 * Determine whether the immediate TCP peer is a trusted proxy (Caddy / Next.js
 * BFF on the private Docker bridge network, loopback in dev/test, or an
 * explicit CIDR allowlist configured via `TRUSTED_PROXY_CIDRS`).
 */
export function isTrustedProxyIp(
  peerIp: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (isSelfHostModeEnabled(env)) return false;
  const normalized = normalizeIpAddress(peerIp);
  if (!normalized) return false;

  const configured = env.TRUSTED_PROXY_CIDRS?.trim();
  if (configured) {
    const cidrs = configured
      .split(',')
      .map(parseCidr)
      .filter((entry): entry is ParsedCidr => entry !== null);
    return cidrs.some((cidr) => matchesCidr(normalized, cidr));
  }

  return isPrivateOrLocalHostname(normalized);
}

/**
 * Resolve the end-visitor IP address for rate limiting.
 *
 * Security invariants:
 * - In Self-host mode, forwarded headers are never trusted.
 * - When the immediate TCP peer is NOT a trusted proxy, all forwarded headers
 *   (including Express `req.ip` derived from `X-Forwarded-For`) are ignored and
 *   the socket IP is returned directly.
 * - When the immediate TCP peer IS a trusted proxy (Caddy or the Next.js BFF
 *   container), the edge-overwritten `X-Trainingload-Client-IP` header is
 *   preferred after strict IP validation, avoiding Cloudflare edge IP collapse
 *   under Express `trust proxy = 1`.
 */
export function resolveRequestClientIp(
  req: ClientIpRequestLike | undefined,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const socketIp = normalizeIpAddress(
    req?.socket?.remoteAddress ?? req?.connection?.remoteAddress,
  );

  if (isSelfHostModeEnabled(env)) {
    return socketIp ?? normalizeIpAddress(req?.ip) ?? 'unknown';
  }

  if (socketIp) {
    if (!isTrustedProxyIp(socketIp, env)) {
      return socketIp;
    }

    const trustedHeaderIp = normalizeIpAddress(
      readSingleHeaderValue(req?.headers, TRUSTED_BACKEND_CLIENT_IP_HEADER),
    );
    if (trustedHeaderIp) {
      return trustedHeaderIp;
    }

    return normalizeIpAddress(req?.ip) ?? socketIp;
  }

  // Fallback for synthetic unit tests that omit `req.socket`.
  return normalizeIpAddress(req?.ip) ?? 'unknown';
}
