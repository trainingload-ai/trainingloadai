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
import { PUBLIC_DEMO_TOKEN_COOKIE } from "@shared/public-demo-policy";
import { fetchActivitiesFeedDirect } from "./activities-server";

type ApiEnvelope<T> = { data?: T; message?: string };
type HomeSportType = "RUN" | "CYCLING" | "SWIM";

export class UpstreamUnauthorizedError extends Error {
  constructor() {
    super("Unauthorized");
    this.name = "UpstreamUnauthorizedError";
  }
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

async function fetchServerData<T>(
  sourceHeaders: Headers,
  path: string,
): Promise<T | null> {
  const response = await fetch(`${getServerApiBaseUrl()}${path}`, {
    method: "GET",
    headers: buildBffServiceHeaders(sourceHeaders, {
      cookie: sourceHeaders.get("cookie") || "",
      "x-lang": sourceHeaders.get("x-lang") || "en",
      "X-Region": sourceHeaders.get("x-region") || "international",
    }),
    cache: "no-store",
  });

  if (response.status === 401) throw new UpstreamUnauthorizedError();
  if (!response.ok) return null;

  const payload = (await response.json().catch(() => null)) as
    | ApiEnvelope<T>
    | T
    | null;
  if (!payload) return null;
  if (typeof payload === "object" && "data" in payload) {
    return payload.data ?? null;
  }
  return payload as T;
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
): Promise<V2HomeResponse> {
  const sourceHeaders = normalizeHeaders(requestHeaders);
  if (!hasSupportedSessionCookie(sourceHeaders)) {
    throw new UpstreamUnauthorizedError();
  }

  const locale =
    explicitLocale?.trim() || sourceHeaders.get("x-lang")?.trim() || "en";

  const homeSources = await Promise.all([
    fetchServerData<ActivePlanResponse>(sourceHeaders, "/plans/active?scope=home"),
    fetchActivitiesFeedDirect(sourceHeaders, {
      page: 1,
      perPage: 1,
      orderBy: "startTime",
      orderDirection: "desc",
    })
      .then((result) => {
        if (!result.ok) {
          if (result.status === 401) throw new UpstreamUnauthorizedError();
          return null;
        }
        return result.data;
      })
      .catch((error) => {
        if (error instanceof UpstreamUnauthorizedError) throw error;
        return null;
      }),
    fetchServerData<FitnessStatusData>(sourceHeaders, "/pmc/status"),
    fetchServerData<PMCExtremes>(sourceHeaders, "/pmc/extremes"),
    fetchServerData<UserProfile>(sourceHeaders, "/users/profile?sport=CYCLING"),
    fetchServerData<UserProfile>(sourceHeaders, "/users/profile?sport=RUN"),
    fetchServerData<UserProfile>(sourceHeaders, "/users/profile?sport=SWIM"),
    fetchServerData<AiTodaySuggestionResponse>(
      sourceHeaders,
      `/ai/today-suggestion?locale=${encodeURIComponent(locale)}&cachedOnly=1`,
    ).catch((error) => {
      if (error instanceof UpstreamUnauthorizedError) throw error;
      return null;
    }),
    fetchServerData<AiDataConsentStatus>(
      sourceHeaders,
      "/ai/data-consent",
    ).catch((error) => {
      if (error instanceof UpstreamUnauthorizedError) throw error;
      return null;
    }),
    fetchServerData<UserSettings>(sourceHeaders, "/users/settings").catch(
      (error) => {
        if (error instanceof UpstreamUnauthorizedError) throw error;
        return null;
      },
    ),
  ] as const);

  const [
    activePlan,
    activitiesFeed,
    fitnessStatus,
    pmcExtremes,
    cyclingProfile,
    runProfile,
    swimProfile,
    cachedTodaySuggestion,
    aiDataConsent,
    userSettings,
  ] = homeSources;

  const profileForDate = cyclingProfile ?? runProfile ?? swimProfile ?? null;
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

  const date = todayKey(profileForDate?.timezone);
  const homePlan = activePlan?.plan
    ? mapTrainingPlanToHomePlan(activePlan.plan, date)
    : null;

  const scheduled = await fetchServerData<ScheduledWorkoutsResponse>(
    sourceHeaders,
    `/plans/scheduled-workouts?start=${date}&end=${date}`,
  );

  const todayWorkouts = [
    ...new Map(
      [
        ...(homePlan?.todayWorkouts ?? []),
        ...(scheduled?.independent ?? []).map((workout) =>
          mapWorkoutToHomeWorkout(workout),
        ),
      ].map((workout) => [workout.id, workout]),
    ).values(),
  ].sort((a, b) => a.sessionIndex - b.sessionIndex || a.id.localeCompare(b.id));

  return {
    activePlan: homePlan,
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
