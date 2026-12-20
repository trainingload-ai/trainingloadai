import type { Request, Response } from 'express';
import type { OutgoingHttpHeader, OutgoingHttpHeaders } from 'node:http';

export const DYNAMIC_API_CACHE_CONTROL = 'private, no-store';

const STATIC_OR_BINARY_CONTENT_TYPE_RE =
  /^(?:text\/event-stream|application\/(?:octet-stream|zip)|image\/|audio\/|video\/|font\/)/i;

function normalizeHeaderValue(
  value: OutgoingHttpHeader | string | string[] | undefined,
): string {
  if (value === undefined) return '';
  if (Array.isArray(value)) return value.join(', ').trim();
  return String(value).trim();
}

function extractWriteHeadHeaders(
  args: readonly unknown[],
): OutgoingHttpHeaders | readonly string[] | undefined {
  const second = args[1];
  const third = args[2];
  if (second && typeof second === 'object') {
    return second as OutgoingHttpHeaders | readonly string[];
  }
  if (third && typeof third === 'object') {
    return third as OutgoingHttpHeaders | readonly string[];
  }
  return undefined;
}

function findHeaderInWriteHeadArgs(
  args: readonly unknown[],
  headerNameLower: string,
): string | undefined {
  const headers = extractWriteHeadHeaders(args);
  if (!headers) return undefined;
  if (Array.isArray(headers)) {
    for (let i = 0; i + 1 < headers.length; i += 2) {
      if (String(headers[i]).toLowerCase() === headerNameLower) {
        return String(headers[i + 1]).trim();
      }
    }
    return undefined;
  }
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === headerNameLower) {
      return normalizeHeaderValue(value);
    }
  }
  return undefined;
}

function readEffectiveHeader(
  response: Pick<Response, 'getHeader'>,
  writeHeadArgs: readonly unknown[],
  headerNameLower: string,
): string {
  const fromArgs = findHeaderInWriteHeadArgs(writeHeadArgs, headerNameLower);
  if (fromArgs !== undefined) return fromArgs;
  return normalizeHeaderValue(response.getHeader(headerNameLower));
}

function resolveRequestPathname(
  request: Pick<Request, 'originalUrl' | 'url' | 'path'>,
): string {
  const raw = request.originalUrl || request.url || request.path || '/';
  return raw.split('?', 1)[0] || '/';
}

/**
 * Apply `Cache-Control: private, no-store` to dynamic API responses that did not
 * explicitly declare their own caching or conditional-ETag semantics.
 *
 * Leaves `/uploads/` static assets, explicit `Cache-Control` / `ETag` routes
 * (such as `plan-delivery-window`), SSE streams, and binary downloads untouched.
 */
export function applyDefaultDynamicApiCacheControl(
  request: Pick<Request, 'originalUrl' | 'url' | 'path'>,
  response: Pick<
    Response,
    'statusCode' | 'headersSent' | 'getHeader' | 'setHeader'
  >,
  writeHeadArgs: readonly unknown[] = [],
): void {
  if (response.headersSent) {
    return;
  }

  const pathname = resolveRequestPathname(request);
  if (pathname === '/uploads' || pathname.startsWith('/uploads/')) {
    return;
  }

  const statusCode =
    typeof writeHeadArgs[0] === 'number'
      ? writeHeadArgs[0]
      : response.statusCode;
  if (statusCode === 101 || statusCode === 304) {
    return;
  }

  if (readEffectiveHeader(response, writeHeadArgs, 'cache-control')) {
    return;
  }

  if (readEffectiveHeader(response, writeHeadArgs, 'etag')) {
    return;
  }

  const contentType = readEffectiveHeader(
    response,
    writeHeadArgs,
    'content-type',
  );
  if (contentType && STATIC_OR_BINARY_CONTENT_TYPE_RE.test(contentType)) {
    return;
  }

  response.setHeader('Cache-Control', DYNAMIC_API_CACHE_CONTROL);
}
