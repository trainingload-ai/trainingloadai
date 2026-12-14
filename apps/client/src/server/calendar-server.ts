import "server-only";

import { dehydrate, QueryClient, type DehydratedState } from "@tanstack/react-query";
import { isCalendarDate } from "@shared/plan-calendar";
import type { Activity } from "@/api/activities";
import type { CalendarDayMarker } from "@/api/calendar-markers";
import type { CompetitionEvent } from "@/api/competition-events";
import type {
  ActivePlanResponse,
  ScheduledWorkoutsResponse,
  TrainingPlanDetail,
} from "@/api/plans";
import type { PMCData } from "@/api/usePMC";
import type { UserProfile } from "@/api/settings";
import type { CalendarWorkingDraft } from "@shared/plan-calendar-draft";
import { buildBffServiceHeaders } from "@/lib/bff-upstream-headers";
import { getServerApiBaseUrl } from "@/lib/server-api-base-url";
import { queryKeys } from "@/lib/query-keys";
import { isPublicDemoRequestHeaders } from "@/public-demo/public-demo-runtime";
import {
  invalidateCoalescedPublicDemoSession,
  mintPublicDemoSessionServer,
  replacePublicDemoCookieHeader,
} from "./public-demo-session-server";
import { hasSupportedSessionCookie } from "./v2-home-server";
import {
  calendarInitialFetchRangeYmd,
  type CalendarDateWindowYmd,
} from "@/app/[locale]/(main)/calendar/components/utils";
import {
  CALENDAR_ACTIVE_PLAN_META_KEY,
  CALENDAR_ACTIVE_PLAN_META_PATH,
  CALENDAR_DAY_MARKER_QUERY_KEY,
  calendarWorkingDraftKey,
} from "@/app/[locale]/(main)/calendar/components/calendar-query-keys";

type ApiEnvelope<T> = { data?: T; message?: string };

const CALENDAR_SERVER_TIMEOUT_MS = 3_500;

function normalizeHeaders(
  input: Headers | Pick<Headers, "get"> | null,
): Headers {
  const headers = new Headers();
  if (!input) return headers;
  const forwardedKeys = [
    "cookie",
    "x-lang",
    "x-region",
    "host",
    "x-forwarded-host",
    "x-trainingload-ingress-client-ip",
  ];
  for (const key of forwardedKeys) {
    const value = input.get(key);
    if (value) headers.set(key, value);
  }
  return headers;
}

function formatTodayInTimezone(timezone?: string | null): string {
  const safeZone = timezone?.trim() || "Asia/Shanghai";
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: safeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  }
}

async function fetchCalendarServerJson<T>(
  sourceHeaders: Headers,
  path: string,
  timeoutMs = CALENDAR_SERVER_TIMEOUT_MS,
): Promise<{ ok: true; data: T | null } | { ok: false; status: number | null }> {
  const controller =
    typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer =
    controller && timeoutMs > 0
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;

  try {
    const response = await fetch(`${getServerApiBaseUrl()}${path}`, {
      method: "GET",
      headers: buildBffServiceHeaders(sourceHeaders, {
        cookie: sourceHeaders.get("cookie") || "",
        "x-lang": sourceHeaders.get("x-lang") || "en",
        "X-Region": sourceHeaders.get("x-region") || "international",
      }),
      cache: "no-store",
      signal: controller?.signal,
    });
    if (!response.ok) {
      return { ok: false, status: response.status };
    }
    const payload = (await response.json().catch(() => null)) as
      | ApiEnvelope<T>
      | T
      | null;
    if (payload == null) return { ok: true, data: null };
    if (typeof payload === "object" && "data" in payload) {
      return { ok: true, data: payload.data ?? null };
    }
    return { ok: true, data: payload as T };
  } catch {
    return { ok: false, status: null };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function toActivePlanResponse(
  raw: { plan?: TrainingPlanDetail | null } | null,
): ActivePlanResponse {
  if (!raw?.plan) return null;
  return {
    plan: raw.plan,
    currentWeekIndex: raw.plan.currentWeekIndex,
    currentDayIndex: raw.plan.currentDayIndex,
    status: raw.plan.status,
    startDate: raw.plan.startDate,
    endDate: raw.plan.endDate,
  };
}

export type CalendarServerPrefetchResult = {
  dehydratedState: DehydratedState;
  anchorDate: string;
  initialWindow: CalendarDateWindowYmd;
};

export async function prefetchCalendarServerState(
  requestHeaders: Headers | Pick<Headers, "get"> | null,
  options?: {
    urlDateParam?: string | null;
    timeoutMs?: number;
    locale?: string | null;
  },
): Promise<CalendarServerPrefetchResult> {
  return executePrefetchCalendarServerState(requestHeaders, options, true);
}

async function executePrefetchCalendarServerState(
  requestHeaders: Headers | Pick<Headers, "get"> | null,
  options:
    | {
        urlDateParam?: string | null;
        timeoutMs?: number;
        locale?: string | null;
      }
    | undefined,
  allowDemoSessionRenewal: boolean,
): Promise<CalendarServerPrefetchResult> {
  const sourceHeaders = normalizeHeaders(requestHeaders);
  const explicitLocale = options?.locale?.trim();
  if (explicitLocale) {
    sourceHeaders.set("x-lang", explicitLocale);
  }
  const timeoutMs = options?.timeoutMs ?? CALENDAR_SERVER_TIMEOUT_MS;
  const rawDate = options?.urlDateParam?.trim() ?? null;
  const validUrlDate = rawDate && isCalendarDate(rawDate) ? rawDate : null;
  const queryClient = new QueryClient();

  if (!hasSupportedSessionCookie(sourceHeaders)) {
    const anchorDate = validUrlDate ?? formatTodayInTimezone(null);
    return {
      dehydratedState: dehydrate(queryClient),
      anchorDate,
      initialWindow: calendarInitialFetchRangeYmd(anchorDate),
    };
  }

  let sawUnauthorized = false;
  const fetchTracked = async <T,>(
    path: string,
    callTimeoutMs = timeoutMs,
  ): Promise<{ ok: true; data: T | null } | { ok: false; status: number | null }> => {
    const result = await fetchCalendarServerJson<T>(
      sourceHeaders,
      path,
      callTimeoutMs,
    );
    if (!result.ok && result.status === 401) {
      sawUnauthorized = true;
    }
    return result;
  };

  // Start lightweight active-plan metadata immediately; it does not depend on
  // anchorDate and unblocks calendar-working-draft prefetch in parallel.
  const activePlanMetaPromise = fetchTracked<{
    plan: TrainingPlanDetail | null;
  }>(CALENDAR_ACTIVE_PLAN_META_PATH, timeoutMs).then(
    async (res) => {
      if (!res.ok) return { activePlan: undefined, workingDraft: undefined };
      const activePlan = toActivePlanResponse(res.data);
      const planId = activePlan?.plan?.id ?? null;
      if (!planId) {
        return { activePlan, workingDraft: undefined };
      }
      const draftRes = await fetchTracked<CalendarWorkingDraft | null>(
        `/plans/${encodeURIComponent(planId)}/calendar-working-draft`,
        Math.min(timeoutMs, 2_000),
      );
      return {
        activePlan,
        workingDraft: draftRes.ok ? (draftRes.data ?? null) : undefined,
      };
    },
  );

  // Resolve anchorDate from URL or user profile timezone (fast read).
  let anchorDate = validUrlDate;
  if (!anchorDate) {
    const profileRes = await fetchTracked<UserProfile>(
      "/users/profile?sport=RUN",
      Math.min(timeoutMs, 1_500),
    );
    anchorDate = formatTodayInTimezone(
      profileRes.ok ? profileRes.data?.timezone : null,
    );
  }

  const initialWindow = calendarInitialFetchRangeYmd(anchorDate);
  const { start, end } = initialWindow;
  const scheduledParams = new URLSearchParams({ start, end }).toString();
  const competitionParams = new URLSearchParams({
    startDate: start,
    endDate: end,
    includeCancelled: "true",
  }).toString();
  const pmcParams = new URLSearchParams({
    startDate: start,
    endDate: end,
  }).toString();
  const activitiesParams = new URLSearchParams({
    startDate: start,
    endDate: end,
    orderBy: "startTime",
    orderDirection: "asc",
  }).toString();
  const markerParams = new URLSearchParams({ start, end }).toString();

  const [
    planAndDraft,
    scheduledRes,
    competitionsRes,
    pmcRes,
    activitiesRes,
    markersRes,
  ] = await Promise.all([
    activePlanMetaPromise,
    fetchTracked<ScheduledWorkoutsResponse>(
      `/plans/scheduled-workouts?${scheduledParams}`,
      timeoutMs,
    ),
    fetchTracked<{ events?: CompetitionEvent[] }>(
      `/competition-events?${competitionParams}`,
      timeoutMs,
    ),
    fetchTracked<PMCData[]>(`/pmc/data?${pmcParams}`, timeoutMs),
    fetchTracked<{ activities?: Activity[]; total?: number }>(
      `/activities?${activitiesParams}`,
      timeoutMs,
    ),
    fetchTracked<{ markers?: CalendarDayMarker[] }>(
      `/plans/calendar/day-markers?${markerParams}`,
      timeoutMs,
    ),
  ]);

  if (
    sawUnauthorized &&
    allowDemoSessionRenewal &&
    !process.env.NEXT_PUBLIC_SELF_HOST_MODE &&
    isPublicDemoRequestHeaders(sourceHeaders)
  ) {
    const renewal = await mintPublicDemoSessionServer(sourceHeaders, {
      allowCooldownSkip: true,
    });
    if (renewal.ok) {
      const retriedHeaders = new Headers(sourceHeaders);
      retriedHeaders.set(
        "cookie",
        replacePublicDemoCookieHeader(
          retriedHeaders.get("cookie"),
          renewal.session.token,
        ),
      );
      return executePrefetchCalendarServerState(retriedHeaders, options, false);
    }
  } else if (sawUnauthorized && !allowDemoSessionRenewal) {
    invalidateCoalescedPublicDemoSession(sourceHeaders);
  }

  const updatedAt = Date.now();

  if (planAndDraft.activePlan !== undefined) {
    queryClient.setQueryData(
      CALENDAR_ACTIVE_PLAN_META_KEY,
      planAndDraft.activePlan,
      { updatedAt },
    );
    const planId = planAndDraft.activePlan?.plan?.id;
    if (planId && planAndDraft.workingDraft !== undefined) {
      queryClient.setQueryData(
        calendarWorkingDraftKey(planId),
        planAndDraft.workingDraft,
        { updatedAt },
      );
    }
  }

  if (scheduledRes.ok && scheduledRes.data) {
    queryClient.setQueryData(
      queryKeys.plans.scheduled(start, end),
      scheduledRes.data,
      { updatedAt },
    );
  }

  if (competitionsRes.ok) {
    queryClient.setQueryData(
      queryKeys.competitionEvents.range(start, end, "ALL_WITH_CANCELLED"),
      competitionsRes.data?.events ?? [],
      { updatedAt },
    );
  }

  if (pmcRes.ok && Array.isArray(pmcRes.data)) {
    queryClient.setQueryData(
      queryKeys.pmc.series({ startDate: start, endDate: end }),
      pmcRes.data,
      { updatedAt },
    );
  }

  if (activitiesRes.ok && activitiesRes.data) {
    queryClient.setQueryData(
      queryKeys.activity.monthly(start, end, undefined, "startTime", "asc"),
      {
        activities: activitiesRes.data.activities ?? [],
        total: activitiesRes.data.total ?? 0,
      },
      { updatedAt },
    );
  }

  if (markersRes.ok) {
    queryClient.setQueryData(
      [...CALENDAR_DAY_MARKER_QUERY_KEY, start, end],
      markersRes.data?.markers ?? [],
      { updatedAt },
    );
  }

  return {
    dehydratedState: dehydrate(queryClient),
    anchorDate,
    initialWindow,
  };
}
