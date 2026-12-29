export type CoachDocPage = {
  id: string;
  locale: 'zh' | 'en';
  slug: string;
  title: string;
  description?: string;
  keywords: string[];
  body: string;
  url: string;
  sourcePath: string;
};

const DOCS_BASE_URL =
  process.env.AI_DOCS_BASE_URL?.trim() ||
  process.env.NEXT_PUBLIC_DOCS_URL?.trim() ||
  process.env.NEXT_PUBLIC_APP_URL?.trim() ||
  'http://127.0.0.1:3000';

const PUBLIC_DOCS_URL = process.env.NEXT_PUBLIC_DOCS_URL?.trim() || DOCS_BASE_URL;

function normalizeText(input: string) {
  return input.replace(/\s+/g, ' ').trim();
}

function decodeHtmlEntities(input: string) {
  return input
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function stripHtml(html: string) {
  return normalizeText(
    decodeHtmlEntities(
      html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
        .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
        .replace(/<[^>]+>/g, ' '),
    ),
  );
}

function toAbsoluteUrl(url: string, locale: 'zh' | 'en') {
  const raw = String(url ?? '').trim();
  const docsPath = locale === 'en' ? '/docs' : '/zh/docs';
  const path = raw.startsWith('/') || /^https?:\/\//i.test(raw)
    ? raw
    : `${docsPath}${raw ? `/${raw}` : ''}`;
  const ref = new URL(path, PUBLIC_DOCS_URL);
  const publicOrigin = new URL(PUBLIC_DOCS_URL).origin;
  if (
    ref.username || ref.password ||
    (ref.origin !== publicOrigin && ref.origin !== new URL(DOCS_BASE_URL).origin) ||
    !/^\/(?:[a-z]{2}(?:-[a-z]+)?\/)?docs(?:\/|$)/i.test(ref.pathname)
  ) {
    throw new Error('Expected an official docs reference');
  }
  return new URL(ref.pathname + ref.search + ref.hash, publicOrigin).toString();
}

function toDocId(url: string) {
  return String(url ?? '')
    .replace(/^https?:\/\/[^/]+/i, '')
    .replace(/\/+$/, '');
}

function toSlug(url: string) {
  const stripped = toDocId(url).split(/[?#]/)[0] ?? '';
  return stripped.replace(/^\/(?:[a-z]{2}(?:-[a-z]+)?\/)?docs(?:\/|$)/i, '');
}

function flattenHighlights(value: unknown) {
  if (!Array.isArray(value)) return '';
  return normalizeText(
    value
      .map((part) => {
        const rec =
          part && typeof part === 'object'
            ? (part as Record<string, unknown>)
            : null;
        return String(rec?.content ?? '');
      })
      .join(''),
  );
}

export const DEFAULT_DOCS_FETCH_TIMEOUT_MS = 5_000;
export const MIN_DOCS_FETCH_TIMEOUT_MS = 1_000;
export const MAX_DOCS_FETCH_TIMEOUT_MS = 30_000;

export const DOCS_SERVICE_UNAVAILABLE_CODE =
  'DOCS_SERVICE_UNAVAILABLE' as const;

export const DOCS_SERVICE_UNAVAILABLE_ERROR_MESSAGE =
  'Official documentation service is temporarily unavailable. Do not retry docs_search or docs_get in this turn; answer directly using verified domain knowledge and already-loaded athlete data, noting that official docs lookup is temporarily unavailable.';

export type DocsServiceUnavailableResult = {
  available: false;
  retryable: false;
  code: typeof DOCS_SERVICE_UNAVAILABLE_CODE;
  error: string;
};

export function buildDocsServiceUnavailableResult(): DocsServiceUnavailableResult {
  return {
    available: false,
    retryable: false,
    code: DOCS_SERVICE_UNAVAILABLE_CODE,
    error: DOCS_SERVICE_UNAVAILABLE_ERROR_MESSAGE,
  };
}

export function isDocsServiceUnavailableResult(
  value: unknown,
): value is DocsServiceUnavailableResult {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    (value as Record<string, unknown>).code === DOCS_SERVICE_UNAVAILABLE_CODE &&
    (value as Record<string, unknown>).available === false
  );
}

export class DocsServiceUnavailableError extends Error {
  readonly code = DOCS_SERVICE_UNAVAILABLE_CODE;
  readonly reason: 'http_5xx' | 'timeout' | 'network';
  readonly status?: number;
  readonly cause?: unknown;

  constructor(
    message: string,
    options: {
      reason: 'http_5xx' | 'timeout' | 'network';
      status?: number;
      cause?: unknown;
    },
  ) {
    super(message);
    this.name = 'DocsServiceUnavailableError';
    this.reason = options.reason;
    this.status = options.status;
    if (options.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

export function resolveDocsFetchTimeoutMs(): number {
  const raw = process.env.AI_DOCS_FETCH_TIMEOUT_MS?.trim();
  if (!raw) return DEFAULT_DOCS_FETCH_TIMEOUT_MS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_DOCS_FETCH_TIMEOUT_MS;
  }
  return Math.min(
    MAX_DOCS_FETCH_TIMEOUT_MS,
    Math.max(MIN_DOCS_FETCH_TIMEOUT_MS, Math.floor(parsed)),
  );
}

const NETWORK_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EPIPE',
  'EAI_AGAIN',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_SOCKET',
  'UND_ERR_ABORTED',
]);

function extractErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const rec = error as { code?: unknown; cause?: unknown };
  if (typeof rec.code === 'string' && rec.code) return rec.code;
  if (rec.cause && typeof rec.cause === 'object') {
    const causeCode = (rec.cause as { code?: unknown }).code;
    if (typeof causeCode === 'string' && causeCode) return causeCode;
  }
  return undefined;
}

function classifyAndRethrowFetchError(
  error: unknown,
  kind: 'search' | 'page',
  timeoutMs: number,
): never {
  if (error instanceof DocsServiceUnavailableError) {
    throw error;
  }
  const errName =
    error && typeof error === 'object' && 'name' in error
      ? String((error as { name?: unknown }).name ?? '')
      : '';
  if (errName === 'TimeoutError' || errName === 'AbortError') {
    throw new DocsServiceUnavailableError(
      `Docs ${kind} request timed out after ${timeoutMs}ms`,
      { reason: 'timeout', cause: error },
    );
  }
  const code = extractErrorCode(error);
  if (error instanceof TypeError || (code && NETWORK_ERROR_CODES.has(code))) {
    const message = error instanceof Error ? error.message : String(error);
    throw new DocsServiceUnavailableError(
      `Docs ${kind} request failed: ${message}`,
      { reason: 'network', cause: error },
    );
  }
  throw error;
}

async function fetchJson(url: string) {
  const timeoutMs = resolveDocsFetchTimeoutMs();
  try {
    const res = await fetch(url, {
      headers: {
        accept: 'application/json',
        'user-agent': 'trainingload-ai-coach/1.0',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      const message = `Docs search request failed: ${res.status} ${res.statusText}`;
      if (res.status >= 500) {
        throw new DocsServiceUnavailableError(message, {
          reason: 'http_5xx',
          status: res.status,
        });
      }
      throw new Error(message);
    }
    return (await res.json()) as unknown;
  } catch (error) {
    classifyAndRethrowFetchError(error, 'search', timeoutMs);
  }
}

async function fetchPageWithStatus(
  url: string,
  accept: string,
): Promise<{ ok: boolean; status: number; statusText: string; contentType: string | null; text: string }> {
  const timeoutMs = resolveDocsFetchTimeoutMs();
  try {
    const res = await fetch(url, {
      headers: {
        accept,
        'user-agent': 'trainingload-ai-coach/1.0',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    if (!res.ok && res.status >= 500) {
      throw new DocsServiceUnavailableError(
        `Docs page request failed: ${res.status} ${res.statusText}`,
        {
          reason: 'http_5xx',
          status: res.status,
        },
      );
    }
    return {
      ok: res.ok,
      status: res.status,
      statusText: res.statusText,
      contentType:
        typeof res.headers?.get === 'function'
          ? res.headers.get('content-type')
          : null,
      text,
    };
  } catch (error) {
    classifyAndRethrowFetchError(error, 'page', timeoutMs);
  }
}

function extractMeta(html: string, key: 'title' | 'description') {
  if (key === 'title') {
    return html.match(/<title>(.*?)<\/title>/i)?.[1]?.trim();
  }
  return html
    .match(/<meta\s+name="description"\s+content="([^"]*)"/i)?.[1]
    ?.trim();
}

function extractMainContent(html: string) {
  const article =
    html.match(/<article[\s\S]*?>([\s\S]*?)<\/article>/i)?.[1] ??
    html.match(/<main[\s\S]*?>([\s\S]*?)<\/main>/i)?.[1] ??
    html;
  return stripHtml(article);
}

const EXPLICIT_TOOL_SCHEMA_QUERY_RE =
  /(?:mcp\/tools|\b(?:tools?|schema|schemas|parameters?|arguments?|json|review_training|get_health_summary|get_activity|list_activities|propose_[a-z_]+)\b|工具列表|工具定义|工具清单|参数说明)/i;

function isExplicitToolReferenceQuery(query: string): boolean {
  return EXPLICIT_TOOL_SCHEMA_QUERY_RE.test(String(query ?? ''));
}

function cleanHeadingText(raw: string): string {
  return normalizeText(
    raw
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/[*_~]/g, ''),
  );
}

export function extractMarkdownHeadings(markdown: string): string[] {
  const lines = String(markdown ?? '').split(/\r?\n/);
  const h2Plus: string[] = [];
  const h1: string[] = [];
  const seenH2 = new Set<string>();
  const seenH1 = new Set<string>();
  let inCodeFence = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^(?:```|~~~)/.test(trimmed)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;
    const match = /^(#{1,4})\s+(.+?)\s*#*$/.exec(trimmed);
    if (!match) continue;
    const depth = match[1].length;
    const heading = cleanHeadingText(match[2]);
    if (!heading) continue;
    if (depth >= 2) {
      const key = heading.toLowerCase();
      if (!seenH2.has(key)) {
        seenH2.add(key);
        h2Plus.push(heading);
      }
    } else {
      const key = heading.toLowerCase();
      if (!seenH1.has(key)) {
        seenH1.add(key);
        h1.push(heading);
      }
    }
  }
  return h2Plus.length > 0 ? h2Plus : h1;
}

function extractHtmlHeadings(html: string): string[] {
  const article =
    html.match(/<article[\s\S]*?>([\s\S]*?)<\/article>/i)?.[1] ??
    html.match(/<main[\s\S]*?>([\s\S]*?)<\/main>/i)?.[1] ??
    html;
  const h2Plus: string[] = [];
  const h1: string[] = [];
  const seenH2 = new Set<string>();
  const seenH1 = new Set<string>();
  const re = /<h([1-4])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(article)) !== null) {
    const depth = Number(match[1]);
    const text = stripHtml(match[2]);
    if (!text) continue;
    const key = text.toLowerCase();
    if (depth >= 2) {
      if (!seenH2.has(key)) {
        seenH2.add(key);
        h2Plus.push(text);
      }
    } else if (!seenH1.has(key)) {
      seenH1.add(key);
      h1.push(text);
    }
  }
  return h2Plus.length > 0 ? h2Plus : h1;
}

function looksLikeHtmlDocument(
  body: string,
  contentType?: string | null,
): boolean {
  const ct = String(contentType ?? '').toLowerCase();
  if (ct.includes('text/markdown')) return false;
  if (ct.includes('text/html') || ct.includes('application/xhtml')) return true;
  return /^\s*<(?:!doctype|html|article|main|head|body)\b/i.test(body);
}

function parseMarkdownDocument(
  raw: string,
  fallbackTitle: string,
): {
  title: string;
  description?: string;
  headings: string[];
  content: string;
} {
  const lines = String(raw ?? '').split(/\r?\n/);
  let title = '';
  let description: string | undefined;
  const bodyLines: string[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!title && /^#\s+(.+)$/.test(trimmed)) {
      title = cleanHeadingText(trimmed.replace(/^#\s+/, ''));
      bodyLines.push(line);
      continue;
    }
    if (title && description === undefined && /^>\s+(.+)$/.test(trimmed)) {
      description = normalizeText(trimmed.replace(/^>\s+/, ''));
      bodyLines.push(line);
      continue;
    }
    if (/^Canonical URL:\s+https?:\/\//i.test(trimmed)) {
      continue;
    }
    bodyLines.push(line);
  }

  const content = bodyLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const headings = extractMarkdownHeadings(content);
  return {
    title: title || fallbackTitle,
    description,
    headings,
    content,
  };
}

export async function searchCoachDocs(args: {
  query: string;
  locale: 'zh' | 'en';
  topK: number;
  section?: string;
}) {
  const searchUrl = new URL('/api/search', DOCS_BASE_URL);
  searchUrl.searchParams.set('query', args.query);
  searchUrl.searchParams.set('locale', args.locale);

  const raw = await fetchJson(searchUrl.toString());
  const items = Array.isArray(raw) ? raw : [];
  const section = normalizeText(String(args.section ?? ''))
    .replace(/^\/+|\/+$/g, '')
    .toLowerCase();

  const grouped = new Map<
    string,
    {
      id: string;
      title: string;
      description?: string;
      heading?: string;
      url: string;
      slug: string;
      score: number;
      snippet: string;
      sourcePath: string;
      type: string;
    }
  >();
  const downrankToolsRef = !isExplicitToolReferenceQuery(args.query);
  const queryTokens = [
    ...new Set(
      normalizeText(String(args.query ?? ''))
        .toLowerCase()
        .split(/[^a-z0-9\u4e00-\u9fff]+/i)
        .filter((token) => token.length >= 2),
    ),
  ];

  for (const rawItem of items) {
    const item =
      rawItem && typeof rawItem === 'object' && !Array.isArray(rawItem)
        ? (rawItem as {
            url?: unknown;
            content?: unknown;
            contentWithHighlights?: unknown;
            type?: unknown;
          })
        : {};
    if (typeof item.url !== 'string' || !item.url.trim()) continue;
    let absoluteUrl: string;
    try {
      absoluteUrl = toAbsoluteUrl(item.url, args.locale);
    } catch {
      continue;
    }
    const slug = toSlug(absoluteUrl);
    if (section && !slug.toLowerCase().startsWith(section)) continue;

    const key = absoluteUrl.replace(/\/+$/, '');
    const existing = grouped.get(key);
    const content = normalizeText(String(item.content ?? ''));
    const highlight = flattenHighlights(item.contentWithHighlights);
    const headingText = item.type === 'heading' ? content || undefined : undefined;
    const scoreBoost =
      item.type === 'page' ? 50 : item.type === 'heading' ? 20 : 5;

    if (!existing) {
      grouped.set(key, {
        id: toDocId(absoluteUrl),
        title:
          item?.type === 'page' ? content : slug.split('/').at(-1) || content,
        description: item?.type === 'page' ? highlight || content : undefined,
        ...(headingText ? { heading: headingText } : {}),
        url: absoluteUrl,
        slug,
        score: scoreBoost,
        snippet: item?.type === 'page' ? '' : highlight || content,
        sourcePath: absoluteUrl,
        type: String(item?.type ?? ''),
      });
      continue;
    }

    existing.score += scoreBoost;
    if (item?.type === 'page') {
      existing.title = content || existing.title;
      existing.description = highlight || content || existing.description;
    } else {
      if (headingText && !existing.heading) {
        existing.heading = headingText;
      }
      // Prefer body text snippets over heading-only placeholders so search hits
      // carry actionable instructions/UI paths immediately.
      if (
        item?.type === 'text' &&
        (highlight || content) &&
        (!existing.snippet || existing.type === 'heading')
      ) {
        existing.snippet = highlight || content;
        existing.type = 'text';
      } else if (!existing.snippet) {
        existing.snippet = highlight || content;
      }
    }
  }

  return [...grouped.values()]
    .map((item) => {
      let adjustedScore = item.score;
      if (queryTokens.length >= 2 && item.heading) {
        const lowerHeading = item.heading.toLowerCase();
        const matchedHeadingTokens = queryTokens.filter((token) =>
          lowerHeading.includes(token),
        ).length;
        if (matchedHeadingTokens >= 2) {
          adjustedScore += matchedHeadingTokens * 20;
        }
      }
      if (downrankToolsRef && item.slug.toLowerCase() === 'mcp/tools') {
        adjustedScore = Math.max(1, Math.round(adjustedScore * 0.2));
      }
      return { ...item, score: adjustedScore };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, args.topK)
    .map((item) => ({
      id: item.id,
      title: item.title,
      description: item.description,
      ...(item.heading ? { heading: item.heading } : {}),
      url: item.url,
      slug: item.slug,
      score: item.score,
      snippet: item.snippet || item.description || item.title,
      sourcePath: item.sourcePath,
    }));
}

export function extractFocusedDocExcerpt(
  content: string,
  maxChars: number,
  focus?: string,
): string {
  if (content.length <= maxChars) return content;
  const rawFocus = String(focus ?? '').trim();
  if (!rawFocus) return content.slice(0, maxChars);

  const lowerContent = content.toLowerCase();
  const lowerFocus = rawFocus.toLowerCase();
  const headingMatchRegex = /^#{1,4}\s+.*$/gm;
  let headingMatch: RegExpExecArray | null;
  while ((headingMatch = headingMatchRegex.exec(content)) !== null) {
    if (headingMatch[0].toLowerCase().includes(lowerFocus)) {
      const start = Math.max(0, headingMatch.index);
      return content.slice(start, start + maxChars);
    }
  }
  let matchIndex = lowerContent.indexOf(lowerFocus);
  if (matchIndex < 0) {
    const tokens = lowerFocus
      .split(/\s+/)
      .map((token) => token.trim())
      .filter((token) => token.length >= 2);
    for (const token of tokens) {
      const idx = lowerContent.indexOf(token);
      if (idx >= 0) {
        matchIndex = idx;
        break;
      }
    }
  }
  if (matchIndex < 0) return content.slice(0, maxChars);

  const lead = Math.min(400, Math.floor(maxChars * 0.25));
  let start = Math.max(0, matchIndex - lead);
  if (start > 0 && start + maxChars > content.length) {
    start = Math.max(0, content.length - maxChars);
  }
  return content.slice(start, start + maxChars);
}

export async function getCoachDocByRef(args: {
  ref: string;
  locale?: 'zh' | 'en';
  maxChars?: number;
  section?: string;
  query?: string;
}) {
  const rawRef = String(args.ref ?? '').trim();
  if (!rawRef) throw new Error('Missing docs ref');

  const explicitLocale = rawRef.match(/^(zh|en):/);
  const path = explicitLocale
    ? rawRef.slice(3).replace(/^\/+/, '')
    : !rawRef.startsWith('/') &&
        !/^https?:\/\//i.test(rawRef) &&
        rawRef.includes('/docs/')
      ? `/${rawRef}`
      : rawRef;
  const absoluteUrl = toAbsoluteUrl(
    path,
    explicitLocale?.[1] === 'zh'
      ? 'zh'
      : explicitLocale
        ? 'en'
        : (args.locale ?? 'en'),
  );
  const ref = new URL(absoluteUrl);
  const locale: 'zh' | 'en' = ref.pathname.startsWith('/zh/') ? 'zh' : 'en';
  const slug = toSlug(ref.pathname);
  const fallbackTitle = slug.split('/').at(-1) || rawRef;

  // Prefer the zero-SSR disk-backed pure Markdown endpoint (`/api/docs-markdown/{locale}/{slug}`),
  // falling back to the HTML SSR page only if the Markdown route is unavailable (4xx).
  const markdownPath = slug
    ? `/api/docs-markdown/${locale}/${slug}`
    : `/api/docs-markdown/${locale}`;
  const markdownUrl = new URL(markdownPath, DOCS_BASE_URL).toString();
  let response = await fetchPageWithStatus(
    markdownUrl,
    'text/markdown, text/plain;q=0.9',
  );
  if (!response.ok) {
    const htmlUrl = new URL(ref.pathname + ref.search, DOCS_BASE_URL).toString();
    response = await fetchPageWithStatus(
      htmlUrl,
      'text/html,application/xhtml+xml',
    );
    if (!response.ok) {
      throw new Error(
        `Docs page request failed: ${response.status} ${response.statusText}`,
      );
    }
  }

  let title: string;
  let description: string | undefined;
  let headings: string[];
  let fullContent: string;

  if (looksLikeHtmlDocument(response.text, response.contentType)) {
    title = extractMeta(response.text, 'title') || fallbackTitle;
    description = extractMeta(response.text, 'description');
    headings = extractHtmlHeadings(response.text);
    fullContent = extractMainContent(response.text);
  } else {
    const parsed = parseMarkdownDocument(response.text, fallbackTitle);
    title = parsed.title;
    description = parsed.description;
    headings = parsed.headings;
    fullContent = parsed.content;
  }

  const totalChars = fullContent.length;
  const maxChars = Math.max(
    500,
    Math.min(12000, Math.floor(args.maxChars ?? 5000)),
  );
  const focus = args.section?.trim() || args.query?.trim() || undefined;
  const content = extractFocusedDocExcerpt(fullContent, maxChars, focus);

  return {
    id: toDocId(absoluteUrl),
    locale,
    title,
    description,
    url: absoluteUrl,
    slug,
    headings,
    content,
    truncated: content.length < totalChars,
    returnedChars: content.length,
    totalChars,
    sourcePath: absoluteUrl,
  };
}
