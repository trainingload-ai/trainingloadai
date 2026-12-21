const SENSITIVE_KEY_PATTERN =
  /(^otp$|one[-_]?time|verification[-_]?code|password|passcode|token|secret|authorization|cookie|set[-_]?cookie|credential|api[-_]?key|apikey|email|athlete[-_]?md|markdown)/i;

const BEARER_PATTERN = /\b(Bearer)(?:[ \t\r\n]|%20)+[A-Za-z0-9._~+/=-]+/gi;
const MCP_PAT_PATTERN = /\btl_mcp_[A-Za-z0-9._-]+/g;
const SK_KEY_PATTERN = /\bsk-(?:proj-|ant-)?[A-Za-z0-9._-]{8,}/g;
const PLATFORM_KEY_PATTERN =
  /\b(?:gh[pousr]_[A-Za-z0-9]{16,}|ph[cx]_[A-Za-z0-9._-]{8,}|AKIA[A-Z0-9]{16})\b/g;

function isUrlBoundaryChar(code: number): boolean {
  return (
    code <= 32 ||
    code === 34 || // "
    code === 39 || // '
    code === 41 // )
  );
}

function isRouteStartDelimiter(code: number): boolean {
  return (
    code <= 32 ||
    code === 34 || // "
    code === 39 || // '
    code === 40 || // (
    code === 61 || // =
    code === 58 // :
  );
}

/**
 * Single-pass linear scanner stripping `?query` and `#hash` from `http(s)://...`
 * URLs and root/route paths (including `/?...` and `/#...`) without regex backtracking.
 */
function stripInlineUrlQueriesAndHashes(input: string): string {
  if (!input.includes('?') && !input.includes('#')) return input;

  const parts: string[] = [];
  let lastEmit = 0;
  let i = 0;

  while (i < input.length) {
    const ch = input.charCodeAt(i);
    const isHttpCandidate =
      (ch === 104 || ch === 72) && /^https?:\/\//i.test(input.slice(i, i + 8));

    if (isHttpCandidate) {
      let j = i + (input.charCodeAt(i + 4) === 58 ? 7 : 8);
      while (j < input.length) {
        const code = input.charCodeAt(j);
        if (isUrlBoundaryChar(code) || code === 63 || code === 35) break;
        j += 1;
      }
      if (j < input.length && (input.charCodeAt(j) === 63 || input.charCodeAt(j) === 35)) {
        let k = j + 1;
        while (k < input.length && !isUrlBoundaryChar(input.charCodeAt(k))) {
          k += 1;
        }
        parts.push(input.slice(lastEmit, j));
        lastEmit = k;
        i = k;
        continue;
      }
      i = j;
      continue;
    }

    if (
      ch === 47 &&
      (i === 0 || isRouteStartDelimiter(input.charCodeAt(i - 1)))
    ) {
      let j = i + 1;
      while (j < input.length) {
        const code = input.charCodeAt(j);
        if (isUrlBoundaryChar(code) || code === 63 || code === 35) break;
        j += 1;
      }
      if (j < input.length && (input.charCodeAt(j) === 63 || input.charCodeAt(j) === 35)) {
        let k = j + 1;
        while (k < input.length && !isUrlBoundaryChar(input.charCodeAt(k))) {
          k += 1;
        }
        parts.push(input.slice(lastEmit, j));
        lastEmit = k;
        i = k;
        continue;
      }
      i = j;
      continue;
    }

    i += 1;
  }

  if (lastEmit === 0) return input;
  parts.push(input.slice(lastEmit));
  return parts.join('');
}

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
  return stripInlineUrlQueriesAndHashes(input)
    .replace(BEARER_PATTERN, '$1 [REDACTED]')
    .replace(MCP_PAT_PATTERN, 'tl_mcp_[REDACTED]')
    .replace(SK_KEY_PATTERN, 'sk-[REDACTED]')
    .replace(PLATFORM_KEY_PATTERN, '[REDACTED_KEY]');
}

export function redactLogObject(
  value: unknown,
  seen = new WeakSet<object>(),
): unknown {
  if (typeof value === 'string') return redactLogText(value);
  if (typeof value === 'bigint') return value.toString();
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date) return value.toISOString();
  if (seen.has(value)) return '[CIRCULAR]';
  seen.add(value);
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
  const output: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      output[key] = '[REDACTED]';
    } else if (key === 'route' || key === 'path' || key === 'url' || key === 'uri') {
      if (child === undefined) continue;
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
