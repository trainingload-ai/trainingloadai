import type { InitialViewerSession } from "@/components/auth/ServerSessionProvider";
import { isBetterAuthSessionCookieName } from "@/lib/auth-cookie-name";
import { buildBffServiceHeaders } from "@/lib/bff-upstream-headers";
import {
  buildUnauthenticatedRedirectLocation,
  REQUEST_PATH_HEADER,
} from "@/lib/request-path-header";
import { getServerApiBaseUrl } from "@/lib/server-api-base-url";
import { PUBLIC_DEMO_TOKEN_COOKIE } from "@shared/public-demo-policy";

const SERVER_SESSION_TIMEOUT_MS = 5_000;

export type MainLayoutAuthResolution =
  | { kind: "authenticated"; initialSession: InitialViewerSession }
  | { kind: "public-demo"; hasSessionCookie: boolean }
  | { kind: "redirect"; location: string }
  | { kind: "client-fallback" };

function parseCookieNames(
  requestHeaders: Pick<Headers, "get"> | null,
): string[] {
  const cookieHeader = requestHeaders?.get("cookie");
  if (!cookieHeader) return [];
  const names: string[] = [];
  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    const name = (eqIndex >= 0 ? part.slice(0, eqIndex) : part).trim();
    if (name) names.push(name);
  }
  return names;
}

export function hasBetterAuthSessionCookie(
  requestHeaders: Pick<Headers, "get"> | null,
): boolean {
  return parseCookieNames(requestHeaders).some((name) =>
    isBetterAuthSessionCookieName(name),
  );
}

export function hasPublicDemoTokenCookie(
  requestHeaders: Pick<Headers, "get"> | null,
): boolean {
  return parseCookieNames(requestHeaders).includes(PUBLIC_DEMO_TOKEN_COOKIE);
}

/**
 * Strip all session tokens and internal fields so only public display identity
 * can ever be serialized into SSR HTML.
 */
export function sanitizeInitialViewerSession(
  payload: unknown,
): InitialViewerSession | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as { user?: unknown };
  if (!record.user || typeof record.user !== "object") return null;
  const user = record.user as Record<string, unknown>;
  if (typeof user.id !== "string" || !user.id.trim()) return null;

  return {
    user: {
      id: user.id.trim(),
      name: typeof user.name === "string" ? user.name : "",
      email: typeof user.email === "string" ? user.email : "",
      image: typeof user.image === "string" ? user.image : null,
      emailVerified: user.emailVerified === true,
    },
  };
}

function normalizeServiceHeaders(
  input: Headers | Pick<Headers, "get"> | null,
): Headers {
  if (input instanceof Headers) return input;
  const headers = new Headers();
  if (!input) return headers;
  for (const key of [
    "cookie",
    "x-lang",
    "x-region",
    "x-trainingload-ingress-client-ip",
  ]) {
    const value = input.get(key);
    if (value) headers.set(key, value);
  }
  return headers;
}

export async function resolveMainLayoutAuth(options: {
  requestHeaders: Headers | Pick<Headers, "get">;
  locale: string;
  isSelfHost: boolean;
  isPublicDemo: boolean;
}): Promise<MainLayoutAuthResolution> {
  const { requestHeaders, locale, isSelfHost, isPublicDemo } = options;

  if (isPublicDemo) {
    return {
      kind: "public-demo",
      hasSessionCookie: hasPublicDemoTokenCookie(requestHeaders),
    };
  }

  const redirectLocation = buildUnauthenticatedRedirectLocation({
    locale,
    isSelfHost,
    requestPath: requestHeaders.get(REQUEST_PATH_HEADER),
  });

  if (!hasBetterAuthSessionCookie(requestHeaders)) {
    return { kind: "redirect", location: redirectLocation };
  }

  const sourceHeaders = normalizeServiceHeaders(requestHeaders);
  let response: Response;
  try {
    response = await fetch(
      new URL("/auth/get-session", getServerApiBaseUrl()),
      {
        method: "GET",
        headers: buildBffServiceHeaders(sourceHeaders, {
          cookie: sourceHeaders.get("cookie") || "",
          accept: "application/json",
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(SERVER_SESSION_TIMEOUT_MS),
      },
    );
  } catch {
    // Do not evict a potentially valid session on transient backend/network errors.
    return { kind: "client-fallback" };
  }

  if (response.status === 401 || response.status === 403) {
    return { kind: "redirect", location: redirectLocation };
  }

  if (!response.ok) {
    return { kind: "client-fallback" };
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return { kind: "client-fallback" };
  }

  const initialSession = sanitizeInitialViewerSession(payload);
  if (!initialSession) {
    return { kind: "redirect", location: redirectLocation };
  }

  return { kind: "authenticated", initialSession };
}
