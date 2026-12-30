// The browser transport adds its own fields after capture. Rebuild from known
// dimensions at the last possible boundary, including automatic exceptions.
// Keep this module free of runtime imports so standalone verification scripts
// can execute its transpiled output without a module loader.
type Fields = Record<string, unknown>;
export const analyticsLocales = "en de fr es pt-BR it ko ja zh zh-hant".split(
  " ",
);

export const ATTRIBUTION_QUERY_ALLOWLIST = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "gclid",
  "fbclid",
  "msclkid",
  "ref",
]);

const ATTRIBUTION_VALUE_MAX_LENGTH = 128;
const ATTRIBUTION_SLUG_PATTERN = /^[A-Za-z0-9_-][A-Za-z0-9._~-]{0,127}$/;
const SENSITIVE_BEARER_PATTERN =
  /\bBearer(?:[ \t\r\n]|%20)+[A-Za-z0-9._~+/=-]+/i;
const SENSITIVE_BEARER_GLOBAL_PATTERN =
  /\b(Bearer)(?:[ \t\r\n]|%20)+[A-Za-z0-9._~+/=-]+/gi;
const SENSITIVE_MCP_PAT_PATTERN = /\btl_mcp_[A-Za-z0-9._-]+/i;
const SENSITIVE_MCP_PAT_GLOBAL_PATTERN = /\btl_mcp_[A-Za-z0-9._-]+/gi;
const SENSITIVE_SK_KEY_PATTERN = /\bsk-(?:proj-|ant-)?[A-Za-z0-9._-]{8,}/i;
const SENSITIVE_SK_KEY_GLOBAL_PATTERN =
  /\bsk-(?:proj-|ant-)?[A-Za-z0-9._-]{8,}/gi;
const SENSITIVE_PLATFORM_KEY_PATTERN =
  /\b(?:gh[pousr]_[A-Za-z0-9]{16,}|ph[cx]_[A-Za-z0-9._-]{8,}|AKIA[A-Z0-9]{16})\b/;
const SENSITIVE_PLATFORM_KEY_GLOBAL_PATTERN =
  /\b(?:gh[pousr]_[A-Za-z0-9]{16,}|ph[cx]_[A-Za-z0-9._-]{8,}|AKIA[A-Z0-9]{16})\b/g;
const SENSITIVE_JWT_PATTERN =
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_-]+)?/;
const SENSITIVE_JWT_GLOBAL_PATTERN =
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_-]+)?/g;
const DANGEROUS_SCHEME_PATTERN = /^(?:javascript|data|vbscript):/i;
const ENCODED_EMAIL_DELIMITERS = new Set(["20", "2f", "3a", "3d", "26", "3f"]);
const EMAIL_LOCAL_MAX_LENGTH = 64;
const EMAIL_DOMAIN_MAX_LENGTH = 255;
const EMAIL_TLD_PATTERN = /^[A-Za-z]{2,63}$/;

function isEmailLocalChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 46 ||
    code === 95 ||
    code === 43 ||
    code === 45 ||
    code === 37
  );
}

function isEmailDomainChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 46 ||
    code === 45
  );
}

function isEncodedDelimiterAt(text: string, percentIndex: number): boolean {
  if (percentIndex < 0 || percentIndex + 2 >= text.length) return false;
  if (text.charCodeAt(percentIndex) !== 37) return false;
  return ENCODED_EMAIL_DELIMITERS.has(
    text.slice(percentIndex + 1, percentIndex + 3).toLowerCase(),
  );
}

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
 * Linear-time email redactor supporting both literal `@` and `%40`.
 * Bounds backward/forward scanning per separator to eliminate backtracking ReDoS.
 */
function redactEmailsLinear(text: string): string {
  if (!text.includes("@") && !text.includes("%40")) return text;

  const parts: string[] = [];
  let lastEmit = 0;
  let i = 0;

  while (i < text.length) {
    let sepLen = 0;
    if (text.charCodeAt(i) === 64) {
      sepLen = 1;
    } else if (
      text.charCodeAt(i) === 37 &&
      text.charCodeAt(i + 1) === 52 &&
      text.charCodeAt(i + 2) === 48
    ) {
      sepLen = 3;
    }
    if (sepLen === 0) {
      i += 1;
      continue;
    }

    const localFloor = Math.max(lastEmit, i - EMAIL_LOCAL_MAX_LENGTH);
    let start = i;
    while (start > localFloor) {
      if (start >= 3 && isEncodedDelimiterAt(text, start - 3)) {
        break;
      }
      if (!isEmailLocalChar(text.charCodeAt(start - 1))) break;
      start -= 1;
    }
    // Trim leading percent-encoded delimiters or dots.
    while (
      start < i &&
      (text.charCodeAt(start) === 46 || isEncodedDelimiterAt(text, start))
    ) {
      start += text.charCodeAt(start) === 46 ? 1 : 3;
    }
    // Prevent standalone stray `%` from pulling unrelated text into local part.
    while (
      start < i &&
      text.charCodeAt(start) === 37 &&
      !/^%[0-9A-Fa-f]{2}/.test(text.slice(start, start + 3))
    ) {
      start += 1;
    }

    const domainStart = i + sepLen;
    const domainLimit = Math.min(
      text.length,
      domainStart + EMAIL_DOMAIN_MAX_LENGTH,
    );
    let end = domainStart;
    while (end < domainLimit && isEmailDomainChar(text.charCodeAt(end))) {
      end += 1;
    }
    while (end > domainStart && text.charCodeAt(end - 1) === 46) {
      end -= 1;
    }

    const local = text.slice(start, i);
    const domain = text.slice(domainStart, end);
    const dotIndex = domain.lastIndexOf(".");
    const tld = dotIndex > 0 ? domain.slice(dotIndex + 1) : "";
    const validDomain =
      dotIndex > 0 &&
      !domain.startsWith(".") &&
      !domain.includes("..") &&
      EMAIL_TLD_PATTERN.test(tld);

    if (local.length > 0 && validDomain) {
      parts.push(text.slice(lastEmit, start), "[REDACTED_EMAIL]");
      lastEmit = end;
      i = end;
      continue;
    }

    i += sepLen;
  }

  if (lastEmit === 0) return text;
  parts.push(text.slice(lastEmit));
  return parts.join("");
}

/**
 * Single-pass linear stripper for inline `http(s)://...` and root/route `/...`
 * query strings and `#hash` fragments in free-form log or error text.
 */
export function stripInlineUrlQueriesAndHashes(input: string): string {
  if (!input.includes("?") && !input.includes("#")) return input;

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
      if (
        j < input.length &&
        (input.charCodeAt(j) === 63 || input.charCodeAt(j) === 35)
      ) {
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
      if (
        j < input.length &&
        (input.charCodeAt(j) === 63 || input.charCodeAt(j) === 35)
      ) {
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
  return parts.join("");
}

function hasSensitivePattern(value: string): boolean {
  return (
    SENSITIVE_BEARER_PATTERN.test(value) ||
    SENSITIVE_MCP_PAT_PATTERN.test(value) ||
    SENSITIVE_SK_KEY_PATTERN.test(value) ||
    SENSITIVE_PLATFORM_KEY_PATTERN.test(value) ||
    SENSITIVE_JWT_PATTERN.test(value) ||
    redactEmailsLinear(value) !== value
  );
}

function scrubUrlPathSegments(pathname: string): string {
  return redactEmailsLinear(
    pathname
      .replace(SENSITIVE_BEARER_GLOBAL_PATTERN, "$1 [REDACTED]")
      .replace(SENSITIVE_MCP_PAT_GLOBAL_PATTERN, "tl_mcp_[REDACTED]")
      .replace(SENSITIVE_SK_KEY_GLOBAL_PATTERN, "sk-[REDACTED]")
      .replace(SENSITIVE_PLATFORM_KEY_GLOBAL_PATTERN, "[REDACTED_KEY]")
      .replace(SENSITIVE_JWT_GLOBAL_PATTERN, "[REDACTED_JWT]"),
  );
}

function isSensitiveKeyChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95 || // _
    code === 46 || // .
    code === 45 // -
  );
}

function isSensitiveValueDelimiter(code: number): boolean {
  return (
    code <= 32 ||
    code === 44 || // ,
    code === 59 || // ;
    code === 39 || // '
    code === 34 || // "
    code === 38 || // &
    code === 41 || // )
    code === 125 // }
  );
}

function isCookieKeyName(lower: string): boolean {
  return (
    lower === "cookie" ||
    lower === "set-cookie" ||
    lower.endsWith(".cookie") ||
    lower.endsWith("-cookie") ||
    lower.endsWith("_cookie") ||
    lower.endsWith(".set-cookie")
  );
}

function isAuthorizationKeyName(lower: string): boolean {
  return (
    lower === "authorization" ||
    lower.endsWith(".authorization") ||
    lower.endsWith("-authorization") ||
    lower.endsWith("_authorization")
  );
}

function isSensitiveKeyName(lower: string): boolean {
  return (
    isCookieKeyName(lower) ||
    isAuthorizationKeyName(lower) ||
    lower === "password" ||
    lower === "passcode" ||
    lower === "secret" ||
    lower === "otp" ||
    lower === "api-key" ||
    lower === "api_key" ||
    lower === "apikey" ||
    lower.endsWith("token") ||
    lower.endsWith("secret") ||
    lower.endsWith(".password") ||
    lower.endsWith("-password") ||
    lower.endsWith("_password") ||
    lower.endsWith(".passcode") ||
    lower.endsWith("-passcode") ||
    lower.endsWith("_passcode") ||
    lower.endsWith(".otp") ||
    lower.endsWith("-otp") ||
    lower.endsWith("_otp") ||
    lower.endsWith("api-key") ||
    lower.endsWith("api_key") ||
    lower.endsWith("apikey")
  );
}

/**
 * Single-pass linear scanner that strips embedded `user:pass@` credentials from
 * `scheme://...` and `//...` URLs without backtracking.
 */
export function stripUrlCredentials(input: string): string {
  if (!input.includes("//") || !input.includes("@")) return input;
  const parts: string[] = [];
  let lastEmit = 0;
  let cursor = 0;
  while (cursor < input.length) {
    const marker = input.indexOf("//", cursor);
    if (marker === -1) break;
    let prefixEnd = marker + 2;
    while (prefixEnd < input.length && input.charCodeAt(prefixEnd) === 47) {
      prefixEnd += 1;
    }
    let lastAt = -1;
    let i = prefixEnd;
    while (i < input.length) {
      const code = input.charCodeAt(i);
      if (
        code === 47 || // /
        code === 63 || // ?
        code === 35 || // #
        code <= 32 ||
        code === 34 || // "
        code === 39 || // '
        code === 41 // )
      ) {
        break;
      }
      if (code === 64) lastAt = i;
      i += 1;
    }
    if (lastAt !== -1) {
      parts.push(input.slice(lastEmit, prefixEnd));
      lastEmit = lastAt + 1;
      cursor = lastAt + 1;
    } else {
      cursor = i;
    }
  }
  if (lastEmit === 0) return input;
  parts.push(input.slice(lastEmit));
  return parts.join("");
}

/**
 * Linear-time key-value redactor anchored on `=` and `:` separators.
 * Redacts multi-segment Cookie / Set-Cookie values, Authorization scheme+token
 * pairs, passwords, OTPs, API keys, and any `*token` / `*secret` keys without
 * backtracking regexes.
 */
function redactSensitiveKeyValuesLinear(input: string): string {
  if (!input.includes("=") && !input.includes(":")) return input;
  const parts: string[] = [];
  let lastEmit = 0;
  let i = 0;

  while (i < input.length) {
    const sep = input.charCodeAt(i);
    if (sep !== 61 && sep !== 58) {
      i += 1;
      continue;
    }
    if (
      i === lastEmit ||
      input.charCodeAt(i - 1) === 58 ||
      input.charCodeAt(i - 1) === 61
    ) {
      i += 1;
      continue;
    }

    let keyEnd = i;
    while (
      keyEnd > lastEmit &&
      (input.charCodeAt(keyEnd - 1) === 32 || input.charCodeAt(keyEnd - 1) === 9)
    ) {
      keyEnd -= 1;
    }
    if (
      keyEnd > lastEmit &&
      (input.charCodeAt(keyEnd - 1) === 34 ||
        input.charCodeAt(keyEnd - 1) === 39)
    ) {
      keyEnd -= 1;
    }
    let keyStart = keyEnd;
    while (
      keyStart > lastEmit &&
      isSensitiveKeyChar(input.charCodeAt(keyStart - 1))
    ) {
      keyStart -= 1;
    }
    if (keyStart === keyEnd) {
      i += 1;
      continue;
    }

    const lowerKey = input
      .slice(Math.max(keyStart, keyEnd - 64), keyEnd)
      .toLowerCase();
    if (!isSensitiveKeyName(lowerKey)) {
      i += 1;
      continue;
    }

    let valStart = i + 1;
    while (
      valStart < input.length &&
      (input.charCodeAt(valStart) === 32 || input.charCodeAt(valStart) === 9)
    ) {
      valStart += 1;
    }
    if (
      valStart >= input.length ||
      input.charCodeAt(valStart) === 10 ||
      input.charCodeAt(valStart) === 13
    ) {
      i += 1;
      continue;
    }

    const firstCode = input.charCodeAt(valStart);
    if (firstCode === 34 || firstCode === 39) {
      let j = valStart + 1;
      let closed = false;
      while (j < input.length) {
        const ch = input.charCodeAt(j);
        if (ch === 10 || ch === 13) break;
        if (ch === 92 && j + 1 < input.length) {
          j += 2;
          continue;
        }
        if (ch === firstCode) {
          j += 1;
          closed = true;
          break;
        }
        j += 1;
      }
      const quote = input[valStart];
      parts.push(
        input.slice(lastEmit, valStart),
        closed ? `${quote}[REDACTED]${quote}` : "[REDACTED]",
      );
      lastEmit = j;
      i = j;
      continue;
    }

    let j = valStart;
    while (
      j < input.length &&
      !isSensitiveValueDelimiter(input.charCodeAt(j))
    ) {
      j += 1;
    }
    if (j === valStart) {
      i += 1;
      continue;
    }

    if (isCookieKeyName(lowerKey)) {
      while (j < input.length && input.charCodeAt(j) === 59) {
        let nextStart = j + 1;
        while (
          nextStart < input.length &&
          (input.charCodeAt(nextStart) === 32 ||
            input.charCodeAt(nextStart) === 9)
        ) {
          nextStart += 1;
        }
        let nextEnd = nextStart;
        while (
          nextEnd < input.length &&
          !isSensitiveValueDelimiter(input.charCodeAt(nextEnd))
        ) {
          nextEnd += 1;
        }
        if (nextEnd === nextStart) break;
        j = nextEnd;
      }
    } else if (isAuthorizationKeyName(lowerKey)) {
      const scheme = input.slice(valStart, j).toLowerCase();
      if (
        scheme === "bearer" ||
        scheme === "basic" ||
        scheme === "digest" ||
        scheme === "token"
      ) {
        let tokStart = j;
        while (
          tokStart < input.length &&
          (input.charCodeAt(tokStart) === 32 ||
            input.charCodeAt(tokStart) === 9)
        ) {
          tokStart += 1;
        }
        let tokEnd = tokStart;
        while (
          tokEnd < input.length &&
          !isSensitiveValueDelimiter(input.charCodeAt(tokEnd))
        ) {
          tokEnd += 1;
        }
        if (tokEnd > tokStart) j = tokEnd;
      }
    }

    parts.push(input.slice(lastEmit, valStart), "[REDACTED]");
    lastEmit = j;
    i = j;
  }

  if (lastEmit === 0) return input;
  parts.push(input.slice(lastEmit));
  return parts.join("");
}

export function redactAnalyticsText(input: string): string {
  return redactSensitiveKeyValuesLinear(
    scrubUrlPathSegments(
      stripInlineUrlQueriesAndHashes(stripUrlCredentials(input)),
    ),
  );
}

function filterAttributionSearchParams(rawSearch: string): string {
  if (!rawSearch) return "";
  const input = new URLSearchParams(rawSearch);
  const kept = new URLSearchParams();
  for (const [rawKey, rawVal] of input.entries()) {
    const key = rawKey.trim().toLowerCase();
    if (!ATTRIBUTION_QUERY_ALLOWLIST.has(key)) continue;
    const trimmedVal = rawVal.trim();
    if (!trimmedVal || hasSensitivePattern(trimmedVal)) continue;
    kept.append(key, trimmedVal.slice(0, ATTRIBUTION_VALUE_MAX_LENGTH));
  }
  const serialized = kept.toString();
  return serialized ? `?${serialized}` : "";
}

/**
 * Strips `#hash`, embedded credentials, and non-allowlisted query parameters
 * while keeping safe campaign attribution parameters (`utm_*`, `gclid`,
 * `fbclid`, `msclkid`, `ref`) on `http(s)` URLs and root-relative paths.
 */
export function sanitizeAnalyticsUrl(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith("$")) return value;

  if (DANGEROUS_SCHEME_PATTERN.test(trimmed)) {
    return "[REDACTED]";
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      parsed.username = "";
      parsed.password = "";
      parsed.hash = "";
      parsed.pathname = scrubUrlPathSegments(parsed.pathname);
      parsed.search = filterAttributionSearchParams(parsed.search);
      return parsed.toString();
    } catch {
      const withoutHash = trimmed.split("#", 1)[0] ?? trimmed;
      const [base = "", query = ""] = withoutHash.split("?", 2);
      return `${scrubUrlPathSegments(stripUrlCredentials(base))}${filterAttributionSearchParams(query)}`;
    }
  }

  if (trimmed.startsWith("//")) {
    try {
      const parsed = new URL(`https:${trimmed}`);
      parsed.username = "";
      parsed.password = "";
      parsed.hash = "";
      parsed.pathname = scrubUrlPathSegments(parsed.pathname);
      parsed.search = filterAttributionSearchParams(parsed.search);
      return `//${parsed.host}${parsed.pathname}${parsed.search}`;
    } catch {
      const withoutHash = trimmed.split("#", 1)[0] ?? trimmed;
      const [base = "", query = ""] = withoutHash.split("?", 2);
      return `${scrubUrlPathSegments(stripUrlCredentials(base))}${filterAttributionSearchParams(query)}`;
    }
  }

  if (trimmed.startsWith("/")) {
    const withoutHash = trimmed.split("#", 1)[0] ?? trimmed;
    const [pathPart = "/", query = ""] = withoutHash.split("?", 2);
    return `${scrubUrlPathSegments(pathPart)}${filterAttributionSearchParams(query)}`;
  }

  const withoutHash = trimmed.split("#", 1)[0] ?? trimmed;
  const withoutQuery = withoutHash.split("?", 1)[0] ?? withoutHash;
  return scrubUrlPathSegments(stripUrlCredentials(withoutQuery));
}

const roots = new Set(
  "home today analysis competitions dashboard day heart-rate map me pace pmc power routes usage features alternatives rpe-scale login signup onboarding auth oauth activities activity calendar plans plan workouts workout health recovery metrics fitness performance settings account ai-coach coach mcp exercise-library pricing subscription billing tools blog docs releases download training-plans privacy terms terms-and-conditions trust contact about api users user charts providers third-party imports v2 jobs notifications".split(
    " ",
  ),
);
const children = new Set(
  "complete consent mcp connections providers profile billing plans calendar import upload export sync history summary sleep recovery workouts fit macos".split(
    " ",
  ),
);
const clientStaticSegments = new Set([
  ...analyticsLocales,
  ...roots,
  ...children,
  "error",
  "forgot-password",
  "reset-password",
  "change-password",
  "setup",
  "gift",
  "redeem",
  "data-export",
  "athlete-memory",
  "privacy-ai",
  "fitness-metric",
  "best-distance",
  "manual",
  "templates",
  "search",
  "stats",
  "list",
  "create",
  "5k",
  "10k",
  "half-marathon",
  "marathon",
  "hr",
]);
const PERSONAL_FILE_EXT_PATTERN =
  /\.(?:fit|gpx|tcx|csv|zip|json|zwo|erg|mrc|ics|pdf|png|jpe?g)$/i;
const NUMERIC_SEGMENT_PATTERN = /^\d+$/;
const UUID_SEGMENT_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CUID_SEGMENT_PATTERN = /^c[a-z0-9]{20,32}$/i;
const HEX_TOKEN_SEGMENT_PATTERN = /^[0-9a-f]{32,}$/i;
const OPAQUE_ID_SEGMENT_PATTERN = /^(?=.*[0-9])[A-Za-z0-9_-]{16,}$/;

export function analyticsPath(
  value: unknown,
  extraRoots: readonly string[] = [],
) {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//")
  )
    return undefined;
  const segments = value.split(/[?#]/, 1)[0].split("/").filter(Boolean);
  const locale = analyticsLocales.includes(segments[0])
    ? segments.shift()
    : undefined;
  const [root, child, rest] = segments;
  const parts = locale ? [locale] : [];
  if (root)
    parts.push(roots.has(root) || extraRoots.includes(root) ? root : "other");
  if (child) parts.push(children.has(child) ? child : ":id");
  if (rest) parts.push(":id");
  return "/" + parts.join("/");
}

function isSensitiveOrOpaqueSegment(segment: string): boolean {
  return (
    segment.includes("[REDACTED") ||
    segment.includes("@") ||
    /%40/i.test(segment) ||
    UUID_SEGMENT_PATTERN.test(segment) ||
    CUID_SEGMENT_PATTERN.test(segment) ||
    HEX_TOKEN_SEGMENT_PATTERN.test(segment) ||
    OPAQUE_ID_SEGMENT_PATTERN.test(segment)
  );
}

function safeBrowserPathname(
  value: unknown,
  app: "docs" | "client",
): string | undefined {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//")
  ) {
    return undefined;
  }
  const pathOnly = value.split(/[?#]/, 1)[0] ?? "/";
  const scrubbed = scrubUrlPathSegments(pathOnly);
  const rawSegments = scrubbed.split("/").filter(Boolean);
  if (rawSegments.length === 0) return "/";

  const sanitized: string[] = [];
  for (let idx = 0; idx < rawSegments.length; idx += 1) {
    const seg = rawSegments[idx];
    if (seg === "." || seg === "..") continue;
    if (app === "client") {
      const isDynamic =
        !clientStaticSegments.has(seg) ||
        isSensitiveOrOpaqueSegment(seg) ||
        NUMERIC_SEGMENT_PATTERN.test(seg);
      sanitized.push(isDynamic ? ":id" : seg);
    } else {
      const isDynamic =
        isSensitiveOrOpaqueSegment(seg) ||
        PERSONAL_FILE_EXT_PATTERN.test(seg) ||
        seg.includes("%") ||
        /^\d{6,}$/.test(seg) ||
        seg.length > 96;
      sanitized.push(isDynamic ? ":id" : seg);
    }
  }

  const normalized = "/" + sanitized.join("/");
  return normalized.length <= 256 ? normalized : normalized.slice(0, 256);
}

export const analyticsUuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const legacyAnalyticsId = /^[0-9a-f]{10,16}(?:-[0-9a-f]{6,16}){2,5}$/i;
export function isAnalyticsIdentity(value: unknown): value is string {
  return (
    typeof value === "string" &&
    (analyticsUuid.test(value) ||
      /^(?:[a-zA-Z0-9]{32}|c[a-z0-9]{20,32}|usr_[a-zA-Z0-9_-]{2,64}|user-\d+)$/.test(
        value,
      ) ||
      legacyAnalyticsId.test(value))
  );
}

export function isAnalyticsRequestId(value: unknown) {
  return (
    typeof value === "string" &&
    (analyticsUuid.test(value) ||
      /^(?:mob|web)-[a-z0-9]{7,10}-[a-z0-9]{1,5}-[a-z0-9]{8}$/.test(value))
  );
}

export function enumProperties(
  input: Fields,
  allowed: Record<string, readonly string[]>,
  booleans: readonly string[] = [],
) {
  const out: Record<string, string | boolean> = {};
  for (const [key, choices] of Object.entries(allowed)) {
    const value = input[key];
    if (typeof value === "string" && choices.includes(value)) out[key] = value;
  }
  for (const key of booleans) {
    const value = input[key];
    if (typeof value === "boolean") out[key] = value;
  }
  return out;
}

const attribution = {
  utm_source:
    "google bing baidu duckduckgo newsletter docs docs_tool blog facebook reddit instagram linkedin youtube github chatgpt twitter x partner".split(
      " ",
    ),
  utm_medium:
    "organic referral social cpc display paid paid-social paid_social ppc email newsletter tool_cta".split(
      " ",
    ),
  utm_campaign: ["launch", "spring", "fit_file_viewer"],
  utm_content: ["first_download_dialog", "footer_promo", "hero", "footer"],
  ref: ["docs", "blog", "www", "fit_file_viewer"],
};
// Keep this strict enum allowlist for login redirect and signup session
// attribution boundaries (request-path-header / app-entry-analytics).
export function analyticsCampaign(get: (name: string) => unknown) {
  const fields: Partial<Record<keyof typeof attribution, string>> = {};
  for (const key of Object.keys(attribution) as (keyof typeof attribution)[]) {
    const value = get(key);
    if (typeof value === "string" && attribution[key].includes(value))
      fields[key] = value;
  }
  return fields;
}

/**
 * Validates a single attribution query value at the product analytics browser boundary.
 * Rejects overlong or sensitive values before any truncation could hide them.
 */
function sanitizeAttributionValue(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > ATTRIBUTION_VALUE_MAX_LENGTH)
    return undefined;
  if (hasSensitivePattern(trimmed)) return undefined;
  if (!ATTRIBUTION_SLUG_PATTERN.test(trimmed)) return undefined;
  return trimmed;
}

const attributionKeys = Array.from(ATTRIBUTION_QUERY_ALLOWLIST);

function browserAttributionFields(input: Fields): {
  fields: Fields;
  queryString: string;
} {
  const fields: Fields = {};
  for (const key of attributionKeys) {
    const safe = sanitizeAttributionValue(input[key]);
    if (safe) fields[key] = safe;
  }
  const queryParams = new URLSearchParams();
  if (typeof input.$current_url === "string") {
    try {
      const parsed = new URL(input.$current_url);
      for (const [rawKey, rawVal] of parsed.searchParams.entries()) {
        const key = rawKey.trim().toLowerCase();
        if (!ATTRIBUTION_QUERY_ALLOWLIST.has(key)) continue;
        const safe = sanitizeAttributionValue(rawVal);
        if (!safe) continue;
        fields[key] = safe;
        queryParams.set(key, safe);
      }
    } catch {
      /* Ignore malformed URLs; attribution is optional. */
    }
  }
  for (const clickId of ["gclid", "msclkid", "fbclid"] as const) {
    if (fields[clickId]) fields["has_" + clickId] = true;
  }
  const serialized = queryParams.toString();
  return { fields, queryString: serialized ? `?${serialized}` : "" };
}

const TRUSTED_PROD_HOSTS = new Set([
  "trainingload.ai",
  "www.trainingload.ai",
  "app.trainingload.ai",
  "demo.trainingload.ai",
]);
const LOOPBACK_HOST_PATTERN =
  /^(?:localhost|127\.0\.0\.1|\[::1\])(?::(\d{1,5}))?$/i;

function resolveTrustedHost(
  rawUrl: unknown,
  rawHost: unknown,
): { protocol: "https:" | "http:"; host: string } | undefined {
  const parseHost = (
    candidate: string,
    protocolHint: string,
  ): { protocol: "https:" | "http:"; host: string } | undefined => {
    const lower = candidate.trim().toLowerCase();
    if (!lower) return undefined;
    if (TRUSTED_PROD_HOSTS.has(lower)) {
      return { protocol: "https:", host: lower };
    }
    const loop = LOOPBACK_HOST_PATTERN.exec(lower);
    if (loop) {
      if (loop[1]) {
        const port = Number(loop[1]);
        if (!Number.isInteger(port) || port < 1 || port > 65535)
          return undefined;
      }
      return {
        protocol: protocolHint === "http:" ? "http:" : "https:",
        host: lower,
      };
    }
    return undefined;
  };

  if (typeof rawUrl === "string" && rawUrl.trim()) {
    try {
      const parsed = new URL(rawUrl.trim());
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
        return undefined;
      return parseHost(parsed.host, parsed.protocol);
    } catch {
      return undefined;
    }
  }
  if (typeof rawHost === "string" && rawHost.trim()) {
    return parseHost(rawHost, "https:");
  }
  return undefined;
}

const DOMAIN_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

function safeReferringDomain(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed === "$direct") return "$direct";
  if (DANGEROUS_SCHEME_PATTERN.test(trimmed)) return undefined;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const hostname = parsed.hostname.toLowerCase();
      return DOMAIN_PATTERN.test(hostname) || hostname === "localhost"
        ? hostname
        : undefined;
    } catch {
      return undefined;
    }
  }
  const lower = trimmed.toLowerCase();
  if (DOMAIN_PATTERN.test(lower) || lower === "localhost") return lower;
  return undefined;
}

function safeReferrerFields(
  rawReferrer: unknown,
  rawDomain: unknown,
): { $referrer?: string; $referring_domain?: string } {
  if (typeof rawReferrer === "string") {
    const trimmed = rawReferrer.trim();
    if (trimmed === "$direct") {
      return { $referrer: "$direct", $referring_domain: "$direct" };
    }
    if (
      trimmed &&
      !DANGEROUS_SCHEME_PATTERN.test(trimmed) &&
      /^https?:\/\//i.test(trimmed)
    ) {
      try {
        const parsed = new URL(trimmed);
        const hostname = parsed.hostname.toLowerCase();
        if (DOMAIN_PATTERN.test(hostname) || hostname === "localhost") {
          return {
            $referrer: `${parsed.protocol}//${hostname}/`,
            $referring_domain: hostname,
          };
        }
      } catch {
        // Fall through to domain-only fallback.
      }
    }
  }
  const domain = safeReferringDomain(rawDomain);
  return domain ? { $referring_domain: domain } : {};
}

const LIB_VERSION_PATTERN = /^\d{1,3}\.\d{1,4}\.\d{1,4}(?:-[a-z0-9.-]{1,24})?$/i;
const TECH_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9 ._-]{0,47}$/;
const VERSION_STR_PATTERN = /^\d{1,4}(?:\.\d{1,4}){0,3}$/;
const OS_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,31}$/;
const LANG_PATTERN = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/;
const DEVICE_TYPES = [
  "Desktop",
  "Mobile",
  "Tablet",
  "Console",
  "TV",
  "Wearable",
  "Bot",
];
const BROWSER_LIB_PATTERN = /^(?:web|[a-z]{2,16}-js)$/;
const EXCEPTION_LEVELS = ["fatal", "error", "warning", "info", "debug"];
const EXCEPTION_TYPE_PATTERN = /^[A-Za-z_$][A-Za-z0-9_$.-]{0,63}$/;
const MECHANISM_TYPE_PATTERN = /^[a-z0-9._-]{1,48}$/i;
const CHUNK_ID_PATTERN = /^[0-9a-f-]{8,64}$/i;
const FRAME_PLATFORMS = [
  "web:javascript",
  "javascript",
  "node:javascript",
  "node",
];

function safeBrowserVersion(raw: unknown): string | number | undefined {
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0 && raw <= 9999)
    return raw;
  if (typeof raw === "string" && VERSION_STR_PATTERN.test(raw.trim()))
    return raw.trim();
  return undefined;
}

function safePixelDimension(raw: unknown): number | undefined {
  return typeof raw === "number" &&
    Number.isSafeInteger(raw) &&
    raw >= 0 &&
    raw <= 16384
    ? raw
    : undefined;
}

function safeTechFields(input: Fields): Fields {
  const out: Fields = enumProperties(input, {
    $device_type: DEVICE_TYPES,
  });
  if (
    typeof input.$lib === "string" &&
    BROWSER_LIB_PATTERN.test(input.$lib.trim())
  )
    out.$lib = input.$lib.trim();
  if (
    typeof input.$lib_version === "string" &&
    LIB_VERSION_PATTERN.test(input.$lib_version.trim())
  )
    out.$lib_version = input.$lib_version.trim();
  for (const key of ["$browser", "$os"] as const) {
    const val = input[key];
    if (
      typeof val === "string" &&
      TECH_NAME_PATTERN.test(val.trim()) &&
      !hasSensitivePattern(val)
    )
      out[key] = val.trim();
  }
  const browserVersion = safeBrowserVersion(input.$browser_version);
  if (browserVersion !== undefined) out.$browser_version = browserVersion;
  if (
    typeof input.$os_version === "string" &&
    OS_VERSION_PATTERN.test(input.$os_version.trim()) &&
    !hasSensitivePattern(input.$os_version)
  )
    out.$os_version = input.$os_version.trim();
  for (const key of [
    "$viewport_width",
    "$viewport_height",
    "$screen_width",
    "$screen_height",
  ] as const) {
    const dim = safePixelDimension(input[key]);
    if (dim !== undefined) out[key] = dim;
  }
  for (const key of ["$browser_language", "$browser_language_prefix"] as const) {
    const val = input[key];
    if (typeof val === "string" && LANG_PATTERN.test(val.trim()))
      out[key] = val.trim();
  }
  return out;
}

// Webpack uses static route names and encoded dynamic *placeholders*, never
// the actual page's slug. Do not accept arbitrary directory names or escapes.
const docsPageChunks = new Set(
  "10k-training-plan 10k-training-plan/improve 10k-training-plan/target 404 5k-to-10k-training-plan 5k-training-plan 5k-training-plan/intermediate age-grading-calculator ai-coach ai-coach/[coach] ai-half-marathon-training-plan ai-marathon-training-plan ai-training-plan alternatives altitude-pace-calculator best-efforts brick-workout carb-loading-calculator combine-fit-files combine-gpx-files contact converter cooper-test-calculator couch-to-10k-training-plan couch-to-5k-training-plan cp-ftp-lthr-estimator critical-power-calculator css-calculator custom-zones cycling-calorie-calculator cycling-training-plan daniels-running-formula download effective-vo2max-trend estimate-cp features features/best-efforts features/cp-ftp-lthr-estimator features/custom-zones features/effective-vo2max-trend features/fitness-fatigue-form features/mcp features/mcp/[client] features/pmc-fitness-chart features/power-curve features/power-rankings fit-course-converter fit-file-repair fit-file-viewer fit-to-csv fit-to-gpx fit-to-tcx fit-view fitness-chart fitness-fatigue-form free-ai-workout-review ftp-calculator gpx-converter gpx-to-fit gpx-to-tcx grade-adjusted-pace-calculator half-marathon-training-plan half-marathon-training-plan/improve half-marathon-training-plan/target heart-rate-zones-calculator heat-adjusted-pace-calculator hiking-calorie-calculator ironman-70-3-training-plan ironman-training-plan lactate-curve-calculator lactate-threshold-calculator marathon-training-plan marathon-training-plan/improve marathon-training-plan/target max-heart-rate-calculator olympic-triathlon-training-plan pace-band-generator pace-charts pace-charts/[distance] pace-charts/[distance]/[target] plan pmc-fitness-chart power-curve power-rankings power-zones-calculator pricing privacy race-pace-conversion-chart race-time-predictor race-weight-calculator releases rowing-calorie-calculator rpe-scale running-calorie-calculator running-pace-calculator running-times/1-mile running-times/10k running-times/3-mile running-times/3k running-times/5k running-times/[distance] running-times/half-marathon running-times/marathon stationary-bike-calorie-calculator steps-to-miles-calculator sweat-rate-calculator swim-training-plan swimming-calorie-calculator tcx-to-fit tcx-to-gpx terms-and-conditions tools track-split-calculator training-analysis training-load training-load-calculator treadmill-calorie-calculator treadmill-pace-calculator triathlon-training-plan trust tss-calculator vdot-calculator vdot-training-plan-generator vo2-max-calculator vo2max-calculator walking-calorie-calculator watts-per-kg-calculator workout-editor zone-2-heart-rate-calculator".split(
    " ",
  ),
);
const clientPageChunks = new Set(
  "[locale] [locale]/(auth) [locale]/(auth)/auth/complete [locale]/(auth)/auth/error [locale]/(auth)/change-password [locale]/(auth)/forgot-password [locale]/(auth)/login [locale]/(auth)/oauth/consent [locale]/(auth)/reset-password [locale]/(auth)/setup [locale]/(auth)/signup [locale]/(main) [locale]/(main)/account [locale]/(main)/account/athlete-memory [locale]/(main)/account/data-export [locale]/(main)/account/privacy-ai [locale]/(main)/activities [locale]/(main)/activities/[activityId] [locale]/(main)/activities/search [locale]/(main)/activities/stats [locale]/(main)/ai-coach [locale]/(main)/ai-coach/list [locale]/(main)/analysis [locale]/(main)/calendar [locale]/(main)/coach [locale]/(main)/competitions [locale]/(main)/dashboard [locale]/(main)/dashboard/fitness-metric [locale]/(main)/day/[date] [locale]/(main)/exercise-library [locale]/(main)/health [locale]/(main)/heart-rate [locale]/(main)/map [locale]/(main)/me [locale]/(main)/metrics [locale]/(main)/metrics/hr [locale]/(main)/metrics/pace [locale]/(main)/metrics/pace/best-distance [locale]/(main)/metrics/pmc [locale]/(main)/metrics/power [locale]/(main)/notifications [locale]/(main)/pace [locale]/(main)/pace/best-distance [locale]/(main)/plan [locale]/(main)/plans [locale]/(main)/plans/[planId] [locale]/(main)/plans/create [locale]/(main)/plans/create/manual [locale]/(main)/plans/import/[token] [locale]/(main)/plans/templates [locale]/(main)/plans/templates/10k [locale]/(main)/plans/templates/5k [locale]/(main)/plans/templates/[slug] [locale]/(main)/plans/templates/half-marathon [locale]/(main)/plans/templates/marathon [locale]/(main)/pmc [locale]/(main)/power [locale]/(main)/routes [locale]/(main)/settings [locale]/(main)/settings/mcp [locale]/(main)/usage [locale]/[...rest] [locale]/gift/redeem [locale]/onboarding".split(
    " ",
  ),
);
const layoutChunks = new Set(
  "[lang] [lang]/(home) [lang]/[...rest] [lang]/blog [lang]/blog/[...slug] [lang]/docs [lang]/docs/[[...slug]] _global-error _not-found".split(
    " ",
  ),
);
function buildChunk(value: string) {
  if (value.length > 300) return;
  const match =
    /^(?:https:\/\/(?:(?:www|app|demo)\.)?trainingload\.ai|https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?)?(\/_next\/static\/chunks\/([^?#\\\s]+))$/.exec(
      value,
    );
  if (!match) return;
  const name = match[2];
  if (
    /^(?:(?:[a-f0-9]+|webpack|framework|main|main-app|polyfills|fit-file-viewer|vendors|commons)[.-])?[a-f0-9]{8,32}\.js$/i.test(
      name,
    )
  )
    return match[1];
  if (/^app\/(?:not-found|layout|error|loading|global-error)-[a-f0-9]{8,32}\.js$/.test(name))
    return match[1];
  if (
    /^next\/dist\/client\/components\/builtin\/(?:global-error|unauthorized|forbidden|app-error|layout)-[a-f0-9]{8,32}\.js$/.test(
      name,
    )
  )
    return match[1];
  const directory =
    /^app\/(.+)\/(?:page|layout|error|loading|not-found|global-error)-[a-f0-9]{8,32}\.js$/.exec(
      name,
    )?.[1];
  if (!directory) return;
  const route = directory
    .replace(/%5B/gi, "[")
    .replace(/%5D/gi, "]")
    .replace(/%28/gi, "(")
    .replace(/%29/gi, ")");
  if (route.includes("%") || route.includes("..") || route.includes("\\"))
    return;
  if (
    layoutChunks.has(route) ||
    clientPageChunks.has(route) ||
    (route.startsWith("[lang]/(home)/") &&
      docsPageChunks.has(route.slice("[lang]/(home)/".length)))
  )
    return match[1];
}

function safeException(raw: unknown) {
  const items = Array.isArray(raw) ? raw.slice(0, 5) : [];
  const results: Fields[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const record = item as Fields;
    const rawType = typeof record.type === "string" ? record.type.trim() : "";
    const type =
      rawType &&
      EXCEPTION_TYPE_PATTERN.test(rawType) &&
      !hasSensitivePattern(rawType)
        ? rawType
        : "Error";
    const rawValue =
      typeof record.value === "string" ? record.value.trim() : "";
    const value = rawValue
      ? redactAnalyticsText(rawValue).slice(0, 512)
      : type;
    const out: Fields = { type, value };
    if (record.mechanism && typeof record.mechanism === "object") {
      const mech = record.mechanism as Fields;
      const safeMech: Fields = {};
      if (
        typeof mech.type === "string" &&
        MECHANISM_TYPE_PATTERN.test(mech.type.trim())
      )
        safeMech.type = mech.type.trim();
      if (typeof mech.handled === "boolean") safeMech.handled = mech.handled;
      if (typeof mech.synthetic === "boolean")
        safeMech.synthetic = mech.synthetic;
      if (Object.keys(safeMech).length > 0) out.mechanism = safeMech;
    }
    const rawFrames =
      record.stacktrace &&
      typeof record.stacktrace === "object" &&
      Array.isArray((record.stacktrace as Fields).frames)
        ? ((record.stacktrace as Fields).frames as unknown[])
        : [];
    const frames: Fields[] = [];
    for (const frameRaw of rawFrames.slice(-32)) {
      if (!frameRaw || typeof frameRaw !== "object") continue;
      const frame = frameRaw as Fields;
      if (typeof frame.filename !== "string") continue;
      const filename = buildChunk(frame.filename);
      if (!filename) continue;
      const safe: Fields = { filename };
      if (
        typeof frame.chunk_id === "string" &&
        CHUNK_ID_PATTERN.test(frame.chunk_id.trim())
      )
        safe.chunk_id = frame.chunk_id.trim();
      if (
        typeof frame.platform === "string" &&
        FRAME_PLATFORMS.includes(frame.platform)
      )
        safe.platform = frame.platform;
      if (typeof frame.in_app === "boolean") safe.in_app = frame.in_app;
      for (const key of ["lineno", "colno"] as const) {
        const num = frame[key];
        if (
          typeof num === "number" &&
          Number.isSafeInteger(num) &&
          num >= 0 &&
          num <= 10_000_000
        )
          safe[key] = num;
      }
      if (typeof frame.function === "string" && frame.function.trim()) {
        const fn = redactAnalyticsText(frame.function.trim()).slice(0, 128);
        if (fn) safe.function = fn;
      }
      frames.push(safe);
    }
    if (frames.length > 0) out.stacktrace = { type: "raw", frames };
    results.push(out);
  }
  return results.length > 0 ? results : [{ type: "Error", value: "Error" }];
}

export function safeBrowserPersonProperties(
  raw: unknown,
  mode: "set" | "set_once",
): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const input = raw as Fields;
  const out: Fields = {};
  const prefix = mode === "set_once" ? "$initial_" : "";
  if (mode === "set") {
    if (
      typeof input.locale === "string" &&
      analyticsLocales.includes(input.locale)
    )
      out.locale = input.locale;
  }
  const browserKey = prefix + (mode === "set_once" ? "browser" : "$browser");
  const browserVersionKey =
    prefix + (mode === "set_once" ? "browser_version" : "$browser_version");
  const osKey = prefix + (mode === "set_once" ? "os" : "$os");
  const osVersionKey =
    prefix + (mode === "set_once" ? "os_version" : "$os_version");
  const deviceTypeKey =
    prefix + (mode === "set_once" ? "device_type" : "$device_type");
  const referringDomainKey =
    prefix + (mode === "set_once" ? "referring_domain" : "$referring_domain");

  for (const key of [browserKey, osKey]) {
    const val = input[key];
    if (
      typeof val === "string" &&
      TECH_NAME_PATTERN.test(val.trim()) &&
      !hasSensitivePattern(val)
    )
      out[key] = val.trim();
  }
  const bv = safeBrowserVersion(input[browserVersionKey]);
  if (bv !== undefined) out[browserVersionKey] = bv;
  const ov = input[osVersionKey];
  if (
    typeof ov === "string" &&
    OS_VERSION_PATTERN.test(ov.trim()) &&
    !hasSensitivePattern(ov)
  )
    out[osVersionKey] = ov.trim();
  const dt = input[deviceTypeKey];
  if (typeof dt === "string" && DEVICE_TYPES.includes(dt))
    out[deviceTypeKey] = dt;
  const refDomain = safeReferringDomain(input[referringDomainKey]);
  if (refDomain) out[referringDomainKey] = refDomain;
  for (const key of attributionKeys) {
    const fieldKey = mode === "set_once" ? `$initial_${key}` : key;
    const safe = sanitizeAttributionValue(input[fieldKey]);
    if (safe) out[fieldKey] = safe;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function safeBrowserProperties(
  input: Fields,
  app: "docs" | "client",
  projectToken?: string,
) {
  const { fields: attributionFields, queryString } =
    browserAttributionFields(input);
  const out: Fields = {
    app,
    ...attributionFields,
    ...safeTechFields(input),
    ...safeReferrerFields(input.$referrer, input.$referring_domain),
    ...enumProperties(
      input,
      {
        locale: analyticsLocales,
        lang: analyticsLocales,
        event_schema_version: ["1.0"],
        $exception_level: EXCEPTION_LEVELS,
        boundary: [
          "docs-home",
          "docs-lang",
          "docs-global",
          "global",
          "root",
          "page",
          "client",
          "client-global",
          "client-locale",
          "main",
          "map",
          "activity-detail",
          "ai-coach",
          "calendar",
          "locale",
          "locale-global",
          "root-global",
        ],
      },
      ["$is_identified", "$process_person_profile"],
    ),
  };

  const trustedHost = resolveTrustedHost(input.$current_url, input.$host);
  if (trustedHost) {
    let rawPath = input.$pathname;
    if (typeof input.$current_url === "string" && input.$current_url.trim()) {
      try {
        rawPath = new URL(input.$current_url.trim()).pathname;
      } catch {
        // Keep input.$pathname fallback if $current_url failed to parse.
      }
    }
    const safePath = safeBrowserPathname(rawPath, app);
    out.$host = trustedHost.host;
    if (safePath) {
      out.$pathname = safePath;
      out.$current_url = `${trustedHost.protocol}//${trustedHost.host}${safePath}${queryString}`;
    }
  }

  if (projectToken && input.token === projectToken) out.token = projectToken;
  for (const key of [
    "distinct_id",
    "$distinct_id",
    "$user_id",
    "$anon_distinct_id",
    "$device_id",
    "$window_id",
    "$session_id",
  ]) {
    if (isAnalyticsIdentity(input[key])) out[key] = input[key];
  }
  if (isAnalyticsRequestId(input.request_id)) out.request_id = input.request_id;
  if (input.$exception_list)
    out.$exception_list = safeException(input.$exception_list);
  if (
    typeof input.app_version === "string" &&
    /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(input.app_version)
  )
    out.app_version = input.app_version;
  return out;
}
