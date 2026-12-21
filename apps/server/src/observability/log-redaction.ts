const SENSITIVE_KEY_PATTERN =
  /(^otp$|one[-_]?time|verification[-_]?code|password|passcode|token|secret|authorization|cookie|set[-_]?cookie|credential|api[-_]?key|apikey|email|athlete[-_]?md|markdown)/i;

const URL_QUERY_OR_HASH_PATTERN = /(https?:\/\/[^\s?#]+)[?#][^\s"']*/gi;
const ROUTE_QUERY_OR_HASH_PATTERN = /(\/[^\s?#]+)[?#][^\s"']*/g;
const BEARER_PATTERN = /\b(Bearer)\s+[A-Za-z0-9._~+/=-]+/gi;
const MCP_PAT_PATTERN = /\btl_mcp_[A-Za-z0-9._-]+/g;
const SK_KEY_PATTERN = /\bsk-(?:proj-|ant-)?[A-Za-z0-9._-]{8,}/g;
const PLATFORM_KEY_PATTERN =
  /\b(?:gh[pousr]_[A-Za-z0-9]{16,}|ph[cx]_[A-Za-z0-9._-]{8,}|AKIA[A-Z0-9]{16})\b/g;

export function stripUrlQueryAndHash(url: string): string {
  const withoutHash = url.split('#', 1)[0] ?? url;
  return withoutHash.split('?', 1)[0] ?? withoutHash;
}

export function sanitizeRoutePath(rawUrl: string | undefined): string {
  if (!rawUrl) return '/';
  const cleaned = stripUrlQueryAndHash(rawUrl.trim());
  return cleaned || '/';
}

export function redactLogText(input: string): string {
  return input
    .replace(BEARER_PATTERN, '$1 [REDACTED]')
    .replace(MCP_PAT_PATTERN, 'tl_mcp_[REDACTED]')
    .replace(SK_KEY_PATTERN, 'sk-[REDACTED]')
    .replace(PLATFORM_KEY_PATTERN, '[REDACTED_KEY]')
    .replace(URL_QUERY_OR_HASH_PATTERN, '$1')
    .replace(ROUTE_QUERY_OR_HASH_PATTERN, (match, pathPart: string) => {
      // Avoid truncating Windows paths or non-URL slashes inside redacted tokens.
      if (match.includes('[REDACTED]')) return match;
      return pathPart;
    });
}

export function redactLogObject(
  value: unknown,
  seen = new WeakSet<object>(),
): unknown {
  if (typeof value === 'string') return redactLogText(value);
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactLogText(value.message),
      ...(value.stack ? { stack: redactLogText(value.stack) } : {}),
    };
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactLogObject(item, seen));
  }
  if (seen.has(value)) return '[CIRCULAR]';
  seen.add(value);
  const output: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      output[key] = '[REDACTED]';
    } else if (key === 'route' || key === 'path' || key === 'url' || key === 'uri') {
      output[key] =
        typeof child === 'string'
          ? redactLogText(stripUrlQueryAndHash(child))
          : '[REDACTED]';
    } else {
      output[key] = redactLogObject(child, seen);
    }
  }
  return output;
}
