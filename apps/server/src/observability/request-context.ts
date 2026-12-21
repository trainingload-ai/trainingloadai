import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export const REQUEST_ID_HEADER = 'x-request-id';
export const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{8,128}$/;

export type RequestContextState = {
  requestId: string;
  method?: string;
  route?: string;
  startedAt: number;
};

export type RequestWithContext = Request & {
  requestId?: string;
};

const requestContextStorage = new AsyncLocalStorage<RequestContextState>();

export function normalizeInboundRequestId(
  raw: string | string[] | undefined | null,
): string | undefined {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  if (typeof candidate !== 'string') return undefined;
  if (candidate !== candidate.trim()) return undefined;
  return REQUEST_ID_PATTERN.test(candidate) ? candidate : undefined;
}

export function resolveOrGenerateRequestId(
  raw: string | string[] | undefined | null,
): string {
  return normalizeInboundRequestId(raw) ?? randomUUID();
}

export function getRequestContext(): RequestContextState | undefined {
  return requestContextStorage.getStore();
}

export function getRequestId(): string | undefined {
  return requestContextStorage.getStore()?.requestId;
}

export function setRequestContextRoute(route: string | undefined): void {
  const store = requestContextStorage.getStore();
  if (!store || !route) return;
  store.route = route;
}

export function runWithRequestContext<T>(
  state: RequestContextState,
  fn: () => T,
): T {
  return requestContextStorage.run(state, fn);
}

const UUID_SEGMENT_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC_SEGMENT_PATTERN = /^\d+$/;
const OPAQUE_LONG_ID_PATTERN = /^(?=.*[a-zA-Z])(?=.*\d)[A-Za-z0-9_-]{20,}$/;
const LONG_HEX_ID_PATTERN = /^[0-9a-f]{20,}$/i;
const OPAQUE_USER_ID_PATTERN = /^[A-Za-z0-9._:-]{2,128}$/;

export function normalizeDynamicRouteSegments(pathname: string): string {
  const withoutQueryOrHash = pathname.split('#', 1)[0]?.split('?', 1)[0] || '/';
  if (!withoutQueryOrHash.includes('/')) return withoutQueryOrHash;
  return (
    withoutQueryOrHash
      .split('/')
      .map((segment) => {
        if (!segment) return segment;
        if (UUID_SEGMENT_PATTERN.test(segment)) return ':uuid';
        if (NUMERIC_SEGMENT_PATTERN.test(segment)) return ':id';
        if (
          OPAQUE_LONG_ID_PATTERN.test(segment) ||
          LONG_HEX_ID_PATTERN.test(segment)
        ) {
          return ':id';
        }
        return segment;
      })
      .join('/') || '/'
  );
}

export function extractRequestUserId(req: unknown): string | undefined {
  if (!req || typeof req !== 'object') return undefined;
  const record = req as {
    user?: { id?: unknown };
    session?: { user?: { id?: unknown } };
  };
  const candidate = record.user?.id ?? record.session?.user?.id;
  if (typeof candidate !== 'string') return undefined;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.includes('@')) return undefined;
  return OPAQUE_USER_ID_PATTERN.test(trimmed) ? trimmed : undefined;
}

export function resolveMatchedRouteTemplate(req: Request): string {
  const routePath =
    req.route && typeof req.route.path === 'string'
      ? req.route.path
      : undefined;
  if (routePath) {
    const base = typeof req.baseUrl === 'string' ? req.baseUrl : '';
    const joined = `${base}${routePath}`.replace(/\/{2,}/g, '/');
    return joined || '/';
  }
  const raw = req.originalUrl || req.url || req.path || '/';
  return normalizeDynamicRouteSegments(raw);
}

export function requestContextMiddleware(
  req: RequestWithContext,
  res: Response,
  next: NextFunction,
): void {
  const requestId = resolveOrGenerateRequestId(req.headers?.[REQUEST_ID_HEADER]);
  const initialRoute = (req.originalUrl || req.url || req.path || '/')
    .split('#', 1)[0]
    ?.split('?', 1)[0];

  req.requestId = requestId;
  res.setHeader(REQUEST_ID_HEADER, requestId);

  const state: RequestContextState = {
    requestId,
    method: req.method,
    route: initialRoute || '/',
    startedAt: Date.now(),
  };

  res.on('finish', () => {
    state.route = resolveMatchedRouteTemplate(req);
  });

  runWithRequestContext(state, next);
}
