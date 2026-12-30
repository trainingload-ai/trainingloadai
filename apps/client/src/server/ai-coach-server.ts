import type { AiDataConsentStatus } from "@/api/ai-data-consent";
import type { CoachMessageRow, CoachSessionsPage } from "@/api/ai-coach";
import type { RuntimeCapabilitySnapshot } from "@/api/runtime-capabilities-shared";
import { normalizeCoachSid } from "@/app/[locale]/(main)/ai-coach/coach-sid-model";
import { buildBffServiceHeaders } from "@/lib/bff-upstream-headers";
import { getServerApiBaseUrl } from "@/lib/server-api-base-url";
import { isSelfHostModeEnabled } from "@/lib/self-host-env";
import { isPublicDemoRequestHeaders } from "@/public-demo/public-demo-runtime";
import {
  invalidateCoalescedPublicDemoSession,
  mintPublicDemoSessionServer,
  replacePublicDemoCookieHeader,
} from "./public-demo-session-server";
import { hasSupportedSessionCookie } from "./v2-home-server";

const DEFAULT_PREFETCH_TIMEOUT_MS = 2_500;
const SIDEBAR_SESSIONS_TAKE = 20;

type ApiEnvelope<T> = { data?: T; message?: string };

export type AiCoachPageServerData = {
  sid: string;
  runtimeCapabilities: RuntimeCapabilitySnapshot | undefined;
  aiDataConsent: AiDataConsentStatus | undefined;
  sessions: CoachSessionsPage | undefined;
  messages: CoachMessageRow[] | undefined;
};

export type FetchAiCoachPageServerDataOptions = {
  sid?: string | null;
  locale?: string | null;
  timeoutMs?: number;
};

function buildUpstreamHeaders(
  requestHeaders: Headers | null,
  locale?: string | null,
) {
  const source = requestHeaders ?? new Headers();
  return buildBffServiceHeaders(source, {
    cookie: source.get("cookie") || "",
    "x-lang": locale?.trim() || source.get("x-lang") || "en",
    "X-Region": source.get("x-region") || "international",
  });
}

async function fetchJsonWithTimeout<T>(
  path: string,
  headers: HeadersInit,
  options: {
    timeoutMs: number;
    rawJson?: boolean;
    notFoundValue?: T;
    onUnauthorized?: () => void;
  },
): Promise<T | undefined> {
  const controller =
    typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer =
    controller && options.timeoutMs > 0
      ? setTimeout(() => controller.abort(), options.timeoutMs)
      : null;

  try {
    const response = await fetch(`${getServerApiBaseUrl()}${path}`, {
      method: "GET",
      headers,
      cache: "no-store",
      signal: controller?.signal,
    });

    if (response.status === 401) {
      options.onUnauthorized?.();
      return undefined;
    }
    if (response.status === 404 && options.notFoundValue !== undefined) {
      return options.notFoundValue;
    }
    if (!response.ok) {
      return undefined;
    }

    const payload = (await response.json().catch(() => null)) as
      | ApiEnvelope<T>
      | T
      | null;
    if (payload === null || payload === undefined) {
      return undefined;
    }

    if (options.rawJson) {
      return payload as T;
    }

    if (typeof payload === "object" && "data" in payload) {
      return (payload as ApiEnvelope<T>).data;
    }

    return payload as T;
  } catch {
    return undefined;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Prefetches all independent AI Coach bootstrap resources in parallel on the
 * server so the client hydrates without the serial capabilities -> chunk ->
 * consent -> messages waterfall.
 */
export async function fetchAiCoachPageServerData(
  requestHeaders: Headers | null,
  options?: FetchAiCoachPageServerDataOptions,
): Promise<AiCoachPageServerData> {
  return executeFetchAiCoachPageServerData(requestHeaders, options, true);
}

async function executeFetchAiCoachPageServerData(
  requestHeaders: Headers | null,
  options: FetchAiCoachPageServerDataOptions | undefined,
  allowDemoSessionRenewal: boolean,
): Promise<AiCoachPageServerData> {
  const sid = normalizeCoachSid(options?.sid);
  const timeoutMs = options?.timeoutMs ?? DEFAULT_PREFETCH_TIMEOUT_MS;
  const upstreamHeaders = buildUpstreamHeaders(requestHeaders, options?.locale);
  const canFetchAuthenticated = hasSupportedSessionCookie(requestHeaders);
  let sawUnauthorized = false;
  const markUnauthorized = () => {
    sawUnauthorized = true;
  };

  const isSelfHost = isSelfHostModeEnabled(
    process.env.NEXT_PUBLIC_SELF_HOST_MODE,
  );
  const [runtimeCapabilities, aiDataConsent, sessions, messages] =
    await Promise.all([
      fetchJsonWithTimeout<RuntimeCapabilitySnapshot>(
        "/api/runtime/capabilities",
        upstreamHeaders,
        { timeoutMs, rawJson: true },
      ),
      canFetchAuthenticated && !isSelfHost
        ? fetchJsonWithTimeout<AiDataConsentStatus>(
            "/ai/data-consent",
            upstreamHeaders,
            { timeoutMs, onUnauthorized: markUnauthorized },
          )
        : Promise.resolve(undefined),
      canFetchAuthenticated
        ? fetchJsonWithTimeout<CoachSessionsPage>(
            `/ai/coach/sessions?take=${SIDEBAR_SESSIONS_TAKE}&offset=0&kind=chat`,
            upstreamHeaders,
            { timeoutMs, onUnauthorized: markUnauthorized },
          )
        : Promise.resolve(undefined),
      canFetchAuthenticated && sid
        ? fetchJsonWithTimeout<CoachMessageRow[]>(
            `/ai/coach/sessions/${encodeURIComponent(sid)}/messages?protocolVersion=2`,
            upstreamHeaders,
            {
              timeoutMs,
              notFoundValue: [],
              onUnauthorized: markUnauthorized,
            },
          )
        : Promise.resolve(undefined),
    ]);

  if (
    sawUnauthorized &&
    allowDemoSessionRenewal &&
    requestHeaders &&
    !isSelfHostModeEnabled(process.env.NEXT_PUBLIC_SELF_HOST_MODE) &&
    isPublicDemoRequestHeaders(requestHeaders)
  ) {
    const renewal = await mintPublicDemoSessionServer(requestHeaders, {
      allowCooldownSkip: true,
    });
    if (renewal.ok) {
      const retriedHeaders = new Headers(requestHeaders);
      retriedHeaders.set(
        "cookie",
        replacePublicDemoCookieHeader(
          retriedHeaders.get("cookie"),
          renewal.session.token,
        ),
      );
      return executeFetchAiCoachPageServerData(retriedHeaders, options, false);
    }
  } else if (sawUnauthorized && !allowDemoSessionRenewal && requestHeaders) {
    invalidateCoalescedPublicDemoSession(requestHeaders);
  }

  return {
    sid,
    runtimeCapabilities,
    aiDataConsent,
    sessions,
    messages,
  };
}
