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

  // Start lightweight active-plan metadata immediately; it does not depend on
  // anchorDate and unblocks calendar-working-draft prefetch in parallel.
  const activePlanMetaPromise = fetchCalendarServerJson<{
    plan: TrainingPlanDetail | null;
  }>(sourceHeaders, CALENDAR_ACTIVE_PLAN_META_PATH, timeoutMs).then(
    async (res) => {
      if (!res.ok) return { activePlan: undefined, workingDraft: undefined };
      const activePlan = toActivePlanResponse(res.data);
      const planId = activePlan?.plan?.id ?? null;
      if (!planId) {
        return { activePlan, workingDraft: undefined };
      }
      const draftRes = await fetchCalendarServerJson<CalendarWorkingDraft | null>(
        sourceHeaders,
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
    const profileRes = await fetchCalendarServerJson<UserProfile>(
      sourceHeaders,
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
    fetchCalendarServerJson<ScheduledWorkoutsResponse>(
      sourceHeaders,
      `/plans/scheduled-workouts?${scheduledParams}`,
      timeoutMs,
    ),
    fetchCalendarServerJson<{ events?: CompetitionEvent[] }>(
      sourceHeaders,
      `/competition-events?${competitionParams}`,
      timeoutMs,
    ),
    fetchCalendarServerJson<PMCData[]>(
      sourceHeaders,
      `/pmc/data?${pmcParams}`,
      timeoutMs,
    ),
    fetchCalendarServerJson<{ activities?: Activity[]; total?: number }>(
      sourceHeaders,
      `/activities?${activitiesParams}`,
      timeoutMs,
    ),
    fetchCalendarServerJson<{ markers?: CalendarDayMarker[] }>(
      sourceHeaders,
      `/plans/calendar/day-markers?${markerParams}`,
      timeoutMs,
    ),
  ]);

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
