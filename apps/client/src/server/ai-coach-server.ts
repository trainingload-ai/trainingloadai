import type { AiDataConsentStatus } from "@/api/ai-data-consent";
import type { CoachMessageRow, CoachSessionsPage } from "@/api/ai-coach";
import type { RuntimeCapabilitySnapshot } from "@/api/runtime-capabilities";
import { normalizeCoachSid } from "@/app/[locale]/(main)/ai-coach/coach-sid-model";
import { buildBffServiceHeaders } from "@/lib/bff-upstream-headers";
import { getServerApiBaseUrl } from "@/lib/server-api-base-url";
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
  const sid = normalizeCoachSid(options?.sid);
  const timeoutMs = options?.timeoutMs ?? DEFAULT_PREFETCH_TIMEOUT_MS;
  const upstreamHeaders = buildUpstreamHeaders(requestHeaders, options?.locale);
  const canFetchAuthenticated = hasSupportedSessionCookie(requestHeaders);

  const [runtimeCapabilities, aiDataConsent, sessions, messages] =
    await Promise.all([
      fetchJsonWithTimeout<RuntimeCapabilitySnapshot>(
        "/api/runtime/capabilities",
        upstreamHeaders,
        { timeoutMs, rawJson: true },
      ),
      canFetchAuthenticated
        ? fetchJsonWithTimeout<AiDataConsentStatus>(
            "/ai/data-consent",
            upstreamHeaders,
            { timeoutMs },
          )
        : Promise.resolve(undefined),
      canFetchAuthenticated
        ? fetchJsonWithTimeout<CoachSessionsPage>(
            `/ai/coach/sessions?take=${SIDEBAR_SESSIONS_TAKE}&offset=0&kind=chat`,
            upstreamHeaders,
            { timeoutMs },
          )
        : Promise.resolve(undefined),
      canFetchAuthenticated && sid
        ? fetchJsonWithTimeout<CoachMessageRow[]>(
            `/ai/coach/sessions/${encodeURIComponent(sid)}/messages?protocolVersion=2`,
            upstreamHeaders,
            { timeoutMs, notFoundValue: [] },
          )
        : Promise.resolve(undefined),
    ]);

  return {
    sid,
    runtimeCapabilities,
    aiDataConsent,
    sessions,
    messages,
  };
}
