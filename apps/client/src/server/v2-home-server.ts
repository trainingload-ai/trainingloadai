import { isSelfHostModeEnabled } from "@/lib/self-host-env";
import type {
  ActivePlanResponse,
  ScheduledWorkoutsResponse,
} from "@/api/plans";
import type { FitnessStatusData, PMCExtremes } from "@/api/usePMC";
import type { UserProfile, UserSettings } from "@/api/settings";
import type { AiTodaySuggestionResponse } from "@/api/ai-today-suggestion";
import type { AiDataConsentStatus } from "@/api/ai-data-consent";
import {
  emptyHomeWeatherContext,
  emptyV2HomeResponse,
  mapTrainingPlanToHomePlan,
  mapWorkoutToHomeWorkout,
  type V2HomeResponse,
} from "@/api/v2-home";
import type { V2ActivityListItem } from "@/api/v2-activities";
import { isBetterAuthSessionCookieName } from "@/lib/auth-cookie-name";
import { buildBffServiceHeaders } from "@/lib/bff-upstream-headers";
import { getServerApiBaseUrl } from "@/lib/server-api-base-url";
import { isPublicDemoRequestHeaders } from "@/public-demo/public-demo-runtime";
import { PUBLIC_DEMO_TOKEN_COOKIE } from "@shared/public-demo-policy";
import { fetchActivitiesFeedDirect } from "./activities-server";
import {
  invalidateCoalescedPublicDemoSession,
  mintPublicDemoSessionServer,
  replacePublicDemoCookieHeader,
  type MintedPublicDemoSession,
} from "./public-demo-session-server";

type ApiEnvelope<T> = { data?: T; message?: string };
type HomeSportType = "RUN" | "CYCLING" | "SWIM";

export class UpstreamUnauthorizedError extends Error {
  constructor() {
    super("Unauthorized");
    this.name = "UpstreamUnauthorizedError";
  }
}

export function hasPublicDemoCookie(
  requestHeaders: Pick<Headers, "get"> | null,
) {
  const cookieHeader = requestHeaders?.get("cookie");
  if (!cookieHeader) return false;

  return cookieHeader.split(";").some((cookie) => {
    const name = cookie.trim().split("=", 1)[0];
    return name === PUBLIC_DEMO_TOKEN_COOKIE;
  });
}

export function hasSupportedSessionCookie(
  requestHeaders: Pick<Headers, "get"> | null,
) {
  const cookieHeader = requestHeaders?.get("cookie");
  if (!cookieHeader) return false;

  return cookieHeader.split(";").some((cookie) => {
    const name = cookie.trim().split("=", 1)[0];
    return (
      name === PUBLIC_DEMO_TOKEN_COOKIE || isBetterAuthSessionCookieName(name)
    );
  });
}

function pickPositiveWithSource(
  pairs: Array<{ sport: HomeSportType; value: number | null | undefined }>,
) {
  for (const pair of pairs) {
    if (
      typeof pair.value === "number" &&
      Number.isFinite(pair.value) &&
      pair.value > 0
    ) {
      return { value: pair.value, sport: pair.sport };
    }
  }
  return { value: undefined, sport: undefined as HomeSportType | undefined };
}

function todayKey(timezone?: string | null) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone || "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(new Date());
}

const DEFAULT_CRITICAL_TIMEOUT_MS = 5_000;
const DEFAULT_NON_CRITICAL_TIMEOUT_MS = 1_200;

type FetchResult<T> =
  | { ok: true; data: T | null }
  | { ok: false; status: number | null; timedOut?: boolean };

export type FetchV2HomeDirectOptions = {
  criticalTimeoutMs?: number;
  nonCriticalTimeoutMs?: number;
  allowDemoSessionRenewal?: boolean;
  onDemoSessionRenewed?: (session: MintedPublicDemoSession) => void;
};

async function fetchServerResult<T>(
  sourceHeaders: Headers,
  path: string,
  options?: { timeoutMs?: number; method?: "GET" | "POST"; body?: unknown },
): Promise<FetchResult<T>> {
  const controller =
    typeof AbortController !== "undefined" ? new AbortController() : null;
  const timeoutMs = options?.timeoutMs;
  let timedOut = false;
  const timer =
    controller && typeof timeoutMs === "number" && timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

  try {
    const hasBody = options?.body !== undefined;
    const response = await fetch(`${getServerApiBaseUrl()}${path}`, {
      method: options?.method ?? "GET",
      headers: buildBffServiceHeaders(sourceHeaders, {
        cookie: sourceHeaders.get("cookie") || "",
        "x-lang": sourceHeaders.get("x-lang") || "en",
        "X-Region": sourceHeaders.get("x-region") || "international",
        ...(hasBody ? { "Content-Type": "application/json" } : {}),
      }),
      ...(hasBody ? { body: JSON.stringify(options.body) } : {}),
      cache: "no-store",
      signal: controller?.signal,
    });

    if (response.status === 401) throw new UpstreamUnauthorizedError();
    if (!response.ok) return { ok: false, status: response.status };

    const payload = (await response.json().catch(() => null)) as
      | ApiEnvelope<T>
      | T
      | null;
    if (!payload) return { ok: true, data: null };
    if (typeof payload === "object" && "data" in payload) {
      return { ok: true, data: payload.data ?? null };
    }
    return { ok: true, data: payload as T };
  } catch (error) {
    if (error instanceof UpstreamUnauthorizedError) throw error;
    return { ok: false, status: null, timedOut };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function toRecentActivity(item: V2ActivityListItem | undefined) {
  if (!item) return null;
  return {
    id: item.id,
    hashId: item.hashId,
    title: item.title,
    sportType: item.sportType,
    subSportType: item.subSportType,
    startTime: item.startTime,
    duration: item.duration,
    distance: item.distance,
    load: item.load,
    status: item.status,
    mapThumbnailUrl: item.mapThumbnailUrl,
    mapThumbnailDarkUrl: item.mapThumbnailDarkUrl,
  };
}

function normalizeHeaders(
  input: Headers | Pick<Headers, "get"> | null,
): Headers {
  if (input instanceof Headers) return input;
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

export async function fetchV2HomeDirect(
  requestHeaders: Headers | Pick<Headers, "get"> | null,
  explicitLocale?: string | null,
  options?: FetchV2HomeDirectOptions,
): Promise<V2HomeResponse> {
  const sourceHeaders = normalizeHeaders(requestHeaders);
  const canRenewPublicDemo =
    options?.allowDemoSessionRenewal !== false &&
    !isSelfHostModeEnabled(process.env.NEXT_PUBLIC_SELF_HOST_MODE) &&
    hasPublicDemoCookie(sourceHeaders) &&
    isPublicDemoRequestHeaders(sourceHeaders);

  try {
    return await executeFetchV2HomeDirect(sourceHeaders, explicitLocale, options);
  } catch (error) {
    if (!(error instanceof UpstreamUnauthorizedError) || !canRenewPublicDemo) {
      throw error;
    }
    const renewal = await mintPublicDemoSessionServer(sourceHeaders, {
      allowCooldownSkip: true,
    });
    if (!renewal.ok) {
      throw error;
    }
    const retriedHeaders = new Headers(sourceHeaders);
    retriedHeaders.set(
      "cookie",
      replacePublicDemoCookieHeader(
        retriedHeaders.get("cookie"),
        renewal.session.token,
      ),
    );
    try {
      const response = await executeFetchV2HomeDirect(
        retriedHeaders,
        explicitLocale,
        {
          ...options,
          allowDemoSessionRenewal: false,
        },
      );
      options?.onDemoSessionRenewed?.(renewal.session);
      return response;
    } catch (retryError) {
      if (retryError instanceof UpstreamUnauthorizedError) {
        invalidateCoalescedPublicDemoSession(sourceHeaders);
      }
      throw retryError;
    }
  }
}

async function executeFetchV2HomeDirect(
  sourceHeaders: Headers,
  explicitLocale?: string | null,
  options?: FetchV2HomeDirectOptions,
): Promise<V2HomeResponse> {
  if (!hasSupportedSessionCookie(sourceHeaders)) {
    throw new UpstreamUnauthorizedError();
  }

  const locale =
    explicitLocale?.trim() || sourceHeaders.get("x-lang")?.trim() || "en";
  const criticalTimeoutMs =
    options?.criticalTimeoutMs ?? DEFAULT_CRITICAL_TIMEOUT_MS;
  const nonCriticalTimeoutMs =
    options?.nonCriticalTimeoutMs ?? DEFAULT_NON_CRITICAL_TIMEOUT_MS;

  // Start profile reads independently so /plans/scheduled-workouts is never
  // blocked by slow non-critical reads like /pmc/extremes (HP02).
  const cyclingProfilePromise = fetchServerResult<UserProfile>(
    sourceHeaders,
    "/users/profile?sport=CYCLING",
    { timeoutMs: criticalTimeoutMs },
  );
  const runProfilePromise = fetchServerResult<UserProfile>(
    sourceHeaders,
    "/users/profile?sport=RUN",
    { timeoutMs: criticalTimeoutMs },
  );
  const swimProfilePromise = fetchServerResult<UserProfile>(
    sourceHeaders,
    "/users/profile?sport=SWIM",
    { timeoutMs: criticalTimeoutMs },
  );

  const profileForDatePromise = Promise.all([
    cyclingProfilePromise,
    runProfilePromise,
    swimProfilePromise,
  ]).then(([cyclingRes, runRes, swimRes]) =>
    cyclingRes.ok && cyclingRes.data
      ? cyclingRes.data
      : runRes.ok && runRes.data
        ? runRes.data
        : swimRes.ok && swimRes.data
          ? swimRes.data
          : null,
  );

  const scheduledPromise = profileForDatePromise.then(
    async (profileForDate) => {
      const date = todayKey(profileForDate?.timezone);
      const result = await fetchServerResult<ScheduledWorkoutsResponse>(
        sourceHeaders,
        `/plans/scheduled-workouts?start=${date}&end=${date}`,
        { timeoutMs: criticalTimeoutMs },
      );
      return { date, result };
    },
  );

  const activePlanPromise = fetchServerResult<ActivePlanResponse>(
    sourceHeaders,
    "/plans/active?scope=home",
    { timeoutMs: criticalTimeoutMs },
  );
  const activitiesFeedPromise = fetchActivitiesFeedDirect(sourceHeaders, {
    page: 1,
    perPage: 1,
    orderBy: "startTime",
    orderDirection: "desc",
  })
    .then((result) => {
      if (!result.ok) {
        if (result.status === 401) throw new UpstreamUnauthorizedError();
        return { ok: false as const, data: null };
      }
      return { ok: true as const, data: result.data };
    })
    .catch((error) => {
      if (error instanceof UpstreamUnauthorizedError) throw error;
      return { ok: false as const, data: null };
    });
  const fitnessStatusPromise = fetchServerResult<FitnessStatusData>(
    sourceHeaders,
    "/pmc/status",
    { timeoutMs: nonCriticalTimeoutMs },
  );
  const pmcExtremesPromise = fetchServerResult<PMCExtremes>(
    sourceHeaders,
    "/pmc/extremes",
    { timeoutMs: nonCriticalTimeoutMs },
  );
  const isPublicDemo = hasPublicDemoCookie(sourceHeaders);
  const cachedTodaySuggestionPromise = profileForDatePromise.then(
    (profileForDate) => {
      const timezone = profileForDate?.timezone?.trim();
      return fetchServerResult<AiTodaySuggestionResponse>(
        sourceHeaders,
        "/ai/today-suggestion",
        {
          method: "POST",
          body: {
            locale,
            ...(timezone ? { timezone } : {}),
            ...(isPublicDemo ? {} : { cachedOnly: true }),
            contractVersion: 3,
          },
          timeoutMs: nonCriticalTimeoutMs,
        },
      );
    },
  );
  const isSelfHost = isSelfHostModeEnabled(
    process.env.NEXT_PUBLIC_SELF_HOST_MODE,
  );
  const aiDataConsentPromise = isSelfHost
    ? Promise.resolve<FetchResult<AiDataConsentStatus>>({
        ok: true,
        data: null,
      })
    : fetchServerResult<AiDataConsentStatus>(sourceHeaders, "/ai/data-consent", {
        timeoutMs: criticalTimeoutMs,
      });
  const userSettingsPromise = fetchServerResult<UserSettings>(
    sourceHeaders,
    "/users/settings",
    { timeoutMs: criticalTimeoutMs },
  );

  const [
    activePlanRes,
    activitiesFeedRes,
    fitnessStatusRes,
    pmcExtremesRes,
    cyclingProfileRes,
    runProfileRes,
    swimProfileRes,
    cachedTodaySuggestionRes,
    aiDataConsentRes,
    userSettingsRes,
    scheduledWithDate,
  ] = await Promise.all([
    activePlanPromise,
    activitiesFeedPromise,
    fitnessStatusPromise,
    pmcExtremesPromise,
    cyclingProfilePromise,
    runProfilePromise,
    swimProfilePromise,
    cachedTodaySuggestionPromise,
    aiDataConsentPromise,
    userSettingsPromise,
    scheduledPromise,
  ]);

  const activePlanData = activePlanRes.ok ? activePlanRes.data : null;
  const activitiesFeed = activitiesFeedRes.ok ? activitiesFeedRes.data : null;
  const fitnessStatus = fitnessStatusRes.ok ? fitnessStatusRes.data : null;
  const pmcExtremes = pmcExtremesRes.ok ? pmcExtremesRes.data : null;
  const cyclingProfile = cyclingProfileRes.ok ? cyclingProfileRes.data : null;
  const runProfile = runProfileRes.ok ? runProfileRes.data : null;
  const swimProfile = swimProfileRes.ok ? swimProfileRes.data : null;
  const aiDataConsent = aiDataConsentRes.ok ? aiDataConsentRes.data : null;
  const profileForDate = cyclingProfile ?? runProfile ?? swimProfile ?? null;
  // Never surface cached advice if the user explicitly declined AI consent.
  // SSR strictly uses read-only `peekCached()` (`POST /ai/today-suggestion` with `cachedOnly: true`)
  // and never fires an 800ms live generation request that would orphan a background LLM run.
  const cachedTodaySuggestion =
    !isPublicDemo && !isSelfHost && aiDataConsent?.granted === false
      ? null
      : cachedTodaySuggestionRes.ok
        ? cachedTodaySuggestionRes.data
        : null;
  const userSettings = userSettingsRes.ok ? userSettingsRes.data : null;
  const { date, result: scheduledRes } = scheduledWithDate;
  const scheduled = scheduledRes.ok ? scheduledRes.data : null;
  const ftpPicked = pickPositiveWithSource([
    { sport: "CYCLING", value: cyclingProfile?.ftp },
    { sport: "RUN", value: runProfile?.ftp },
  ]);
  const cpPicked = pickPositiveWithSource([
    { sport: "CYCLING", value: cyclingProfile?.cp },
    { sport: "RUN", value: runProfile?.cp },
  ]);
  const tpPicked = pickPositiveWithSource([
    { sport: "RUN", value: runProfile?.tp },
    { sport: "SWIM", value: swimProfile?.tp },
  ]);
  const csPicked = pickPositiveWithSource([
    { sport: "RUN", value: runProfile?.cs },
    { sport: "SWIM", value: swimProfile?.cs },
  ]);

  const homePlan = activePlanData?.plan
    ? mapTrainingPlanToHomePlan(activePlanData.plan, date)
    : null;
  const activePlanStatus = !activePlanRes.ok
    ? ("error" as const)
    : homePlan
      ? ("ok" as const)
      : ("empty" as const);

  // Preserve scheduled.inPlan workouts when /plans/active fails (HP01) and let
  // the fresher scheduled-workouts read override matching IDs if a workout was
  // edited between reads.
  const scheduledInPlan = (scheduled?.inPlan ?? []).map((workout) =>
    mapWorkoutToHomeWorkout(workout),
  );
  const scheduledIndependent = (scheduled?.independent ?? []).map((workout) =>
    mapWorkoutToHomeWorkout(workout),
  );
  const workoutMap = new Map(
    (homePlan?.todayWorkouts ?? []).map((workout) => [workout.id, workout]),
  );
  for (const workout of scheduledInPlan) {
    workoutMap.set(workout.id, workout);
  }
  for (const workout of scheduledIndependent) {
    workoutMap.set(workout.id, workout);
  }
  const todayWorkouts = [...workoutMap.values()].sort(
    (a, b) => a.sessionIndex - b.sessionIndex || a.id.localeCompare(b.id),
  );

  const sectionErrors = {
    ...(activePlanRes.ok ? {} : { activePlan: true }),
    ...(scheduledRes.ok ? {} : { scheduledWorkouts: true }),
    ...(activitiesFeedRes.ok ? {} : { recentActivity: true }),
    ...(fitnessStatusRes.ok ? {} : { fitnessStatus: true }),
    ...(pmcExtremesRes.ok ? {} : { pmcExtremes: true }),
    ...(!cyclingProfileRes.ok && !runProfileRes.ok && !swimProfileRes.ok
      ? { profile: true }
      : {}),
    ...(userSettingsRes.ok ? {} : { userSettings: true }),
  };

  return {
    activePlan: homePlan,
    activePlanStatus,
    ...(Object.keys(sectionErrors).length > 0 ? { sectionErrors } : {}),
    todayDate: date,
    todayWorkouts,
    recentActivity: toRecentActivity(activitiesFeed?.items?.[0]),
    fitnessStatus,
    pmcExtremes,
    profile: profileForDate
      ? {
          preferredSports: profileForDate.preferredSports,
          maxHeartRate: profileForDate.maxHeartRate,
          restingHeartRate: profileForDate.restingHeartRate,
          ftp: ftpPicked.value,
          cp: cpPicked.value,
          tp: tpPicked.value,
          cs: csPicked.value,
          ftpSport: ftpPicked.sport ?? null,
          cpSport: cpPicked.sport ?? null,
          tpSport: tpPicked.sport ?? null,
          csSport: csPicked.sport ?? null,
          lthr: profileForDate.lthr,
          timezone: profileForDate.timezone,
        }
      : null,
    weather: emptyHomeWeatherContext(),
    aiTodaySuggestion: cachedTodaySuggestion,
    aiDataConsent,
    workbenchLayout: userSettings?.HOME_WORKBENCH_LAYOUT ?? null,
    userSettings,
    sportProfiles: {
      ...(runProfile ? { RUN: runProfile } : {}),
      ...(cyclingProfile ? { CYCLING: cyclingProfile } : {}),
      ...(swimProfile ? { SWIM: swimProfile } : {}),
    },
  };
}

export async function getV2HomeServer(
  requestHeaders: Headers | Pick<Headers, "get"> | null,
  explicitLocale?: string | null,
): Promise<V2HomeResponse> {
  try {
    return await fetchV2HomeDirect(requestHeaders, explicitLocale);
  } catch (error) {
    if (!(error instanceof UpstreamUnauthorizedError)) {
      console.error("[home:ssr] direct home fetch failed", error);
    }
    return emptyV2HomeResponse();
  }
}
