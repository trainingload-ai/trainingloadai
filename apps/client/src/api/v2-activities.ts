import { ApiFetchError } from "@/lib/api-error";
import { apiFetch } from "@/lib/api";
import { getPendingAuthFailure, handleUnauthorized } from "@/lib/auth-failure";
import {
  getPublicDemoSessionGeneration,
  renewPublicDemoSession,
} from "@/lib/public-demo-session";
import { isPublicDemoBrowser } from "@/public-demo/public-demo-runtime";
import type { ActivityTitleSource } from "@shared/activity-title";
import { mapV2ActivityListItem } from "./activity-feed-mapper";

export type V2ActivitySourceProvider = string;

export type V2ActivityThirdPartyProvider = string;

export type V2ActivityThirdPartyMapping = {
  id: number;
  provider: V2ActivityThirdPartyProvider;
  externalId: string | null;
  syncDirection: "IMPORT" | "EXPORT" | "BIDIRECTIONAL" | null;
  isPrimary: boolean;
  lastSyncedAt: string | null;
};

export type V2ActivitySportType =
  | "RUN"
  | "CYCLING"
  | "SWIM"
  | "STRENGTH"
  | "FITNESS"
  | "UNKNOWN";

export type V2ActivityStatus =
  | "PROCESSING"
  | "READY"
  | "PARTIAL_FAILED"
  | "FAILED"
  | "UNKNOWN";

export type V2ActivityLinkedPlanWorkout = {
  planId: string | null;
  workoutId: string;
  name: string | null;
  sportType: V2ActivitySportType;
  source: "MANUAL" | "AUTO" | "AI" | "AUTO_MATCH";
};

export type V2ActivityListItem = {
  id: number;
  hashId: string;
  title: string;
  titleSource?: ActivityTitleSource | null;
  originalTitle?: string | null;
  sportType: V2ActivitySportType;
  sportDefinitionCode?: string | null;
  /** Trainingload.ai 标准运动小类，例如 TRAIL_RUNNING。 */
  subSportType?: string | null;
  /** FIT Profile 原始 sub_sport 数字枚举。 */
  fitSubSport?: number | null;
  /** FIT SubSport 枚举整数值；非 FIT 或未写入时为 null */
  subSport?: number | null;
  startTime: string | null;
  /** 活动 IANA 时区；无则展示回落到档案 / 浏览器 */
  timezone?: string | null;
  duration: number | null;
  distance: number | null;
  load: number | null;
  ascent?: number | null;
  calories?: number | null;
  averageSpeed?: number | null;
  avgHeartRate?: number | null;
  avgPower?: number | null;
  avgCadence?: number | null;
  status: V2ActivityStatus;
  note: string | null;
  providers: V2ActivitySourceProvider[];
  primaryProvider: V2ActivitySourceProvider;
  thirdPartyMappings: V2ActivityThirdPartyMapping[];
  mapThumbnailUrl?: string | null;
  mapThumbnailDarkUrl?: string | null;
  /** 与训练计划课的关联（至多一条）；无则为 null */
  linkedPlanWorkout?: V2ActivityLinkedPlanWorkout | null;
  /**
   * 是否展示「关联训练」入口：有 ACTIVE 计划且活动开始日在计划起止日内。
   * 未返回时前端视为 false。
   */
  planLinkUiVisible?: boolean;
  /** 当前 ACTIVE 计划周期（YYYY-MM-DD，UTC）；调试用，无 ACTIVE 计划时为 null */
  planLinkActiveStartDate?: string | null;
  planLinkActiveEndDate?: string | null;
};

export type V2ActivitiesSummary = {
  count: number;
  totalDistance: number;
  totalLoad: number | null;
};

export type V2ExternalActivityMirror = {
  id: string;
  kind: "external_activity_mirror";
  title: string | null;
  startTime: string | null;
  discoveredVia: string;
  originProvider: string;
  status: "ROUTING" | "BLOCKED" | "NOT_FOUND";
  reason:
    | "UPSTREAM_DATA_UNAVAILABLE"
    | "ORIGIN_CONNECTION_REQUIRED"
    | "ORIGIN_IMPORT_DISABLED"
    | "ORIGIN_REAUTH_REQUIRED"
    | "ORIGIN_SCOPE_REQUIRED"
    | "ORIGIN_SYNC_PENDING"
    | "ORIGIN_SYNC_FAILED"
    | "ORIGIN_ACTIVITY_NOT_FOUND"
    | "ORIGIN_ACTIVITY_AMBIGUOUS"
    | null;
  action: "WAIT" | "MANAGE_CONNECTION" | "RETRY";
};

export type ActivityTimelineItem =
  | { kind: "activity"; activity: V2ActivityListItem }
  | {
      kind: "external_activity_mirror";
      mirror: V2ExternalActivityMirror;
    };

export type ActivityTimelineResponse = {
  /** 已由服务端按开始时间稳定排序；客户端不得再次自行合排。 */
  items: ActivityTimelineItem[];
  nextCursor: string | null;
  /** 只统计正式 Activity，影子不进入业务统计。 */
  totalActivities: number;
};

export type V2ActivitiesFeedResponse = {
  items: V2ActivityListItem[];
  externalActivityMirrors: V2ExternalActivityMirror[];
  nextPage: number | null;
  summary: V2ActivitiesSummary;
};

/** Next Route：`app/api/v2/activities/feed/route.ts`（勿改成 `/api/activities/feed`，RSC 会 404） */
export const V2_ACTIVITIES_FEED_API_PATH = "/api/v2/activities/feed";
export const ACTIVITY_TIMELINE_API_PATH = "/api/activities/timeline";

export async function getActivityCards(hashIds: readonly string[]) {
  const params = new URLSearchParams({ hashIds: hashIds.join(",") });
  const response = await apiFetch<{ activities: unknown[] }>(
    `/activities/cards?${params}`,
    { cache: "no-store", suppressErrorToast: true },
  );
  return new Map((response?.activities ?? []).map((row) => {
    const activity = mapV2ActivityListItem(row);
    return [activity.hashId, activity];
  }));
}

export type V2ActivitiesFeedQuery = {
  q?: string;
  sportType?: "RUN" | "CYCLING" | "SWIM" | "FITNESS" | "UNKNOWN" | "ALL";
  provider?: string;
  page?: number;
  perPage?: number;
  startDate?: string;
  endDate?: string;
  minDuration?: string;
  maxDuration?: string;
  minDistance?: string;
  maxDistance?: string;
  orderBy?: string;
  orderDirection?: "asc" | "desc";
  /** IANA，默认在浏览器内取 Intl；用于服务端按当地日解析 UTC startTime */
  timeZone?: string;
};

export type ActivityTimelineQuery = Omit<
  V2ActivitiesFeedQuery,
  "page" | "perPage" | "orderBy" | "orderDirection"
> & {
  cursor?: string;
  limit?: number;
};

type FeedCacheEntry = {
  expiresAt: number;
  epoch: number;
  userId: string | null;
  data?: V2ActivitiesFeedResponse;
  promise?: Promise<V2ActivitiesFeedResponse>;
};

type TimelineCacheEntry = {
  expiresAt: number;
  epoch: number;
  userId: string | null;
  data?: ActivityTimelineResponse;
  promise?: Promise<ActivityTimelineResponse>;
};

type FeedFetchOptions = {
  forceRefresh?: boolean;
  signal?: AbortSignal;
};

const FEED_CACHE_TTL_MS = 8_000;
export const MAX_ACTIVITY_FEED_CACHE_ENTRIES = 50;
const feedCache = new Map<string, FeedCacheEntry>();
const timelineCache = new Map<string, TimelineCacheEntry>();
let activeCacheUserId: string | null = null;
let cacheEpoch = 0;

function scopedCacheKey(userId: string | null, queryKey: string): string {
  return `${userId ?? "__anon__"}:${queryKey}`;
}

function touchCacheEntry<
  T extends { expiresAt: number; epoch: number; userId: string | null },
>(cache: Map<string, T>, key: string, now: number): T | undefined {
  const existing = cache.get(key);
  if (!existing) return undefined;
  if (
    existing.expiresAt <= now ||
    existing.epoch !== cacheEpoch ||
    existing.userId !== activeCacheUserId
  ) {
    cache.delete(key);
    return undefined;
  }
  cache.delete(key);
  cache.set(key, existing);
  return existing;
}

function setBoundedCacheEntry<T extends { expiresAt: number }>(
  cache: Map<string, T>,
  key: string,
  entry: T,
  now: number,
) {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= MAX_ACTIVITY_FEED_CACHE_ENTRIES) {
    for (const [k, existing] of cache) {
      if (existing.expiresAt <= now) {
        cache.delete(k);
      }
    }
    while (cache.size >= MAX_ACTIVITY_FEED_CACHE_ENTRIES) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey === undefined) break;
      cache.delete(oldestKey);
    }
  }
  cache.set(key, entry);
}

// The server-seeded timeline also keeps its own paginated React state.
let titleRevision = 0;
const titleListeners = new Set<() => void>();
export const getActivityTitleRevision = () => titleRevision;
export function subscribeActivityTitleChanges(listener: () => void) {
  titleListeners.add(listener);
  return () => { titleListeners.delete(listener); };
}

export function clearActivityFeedCaches(options?: { titlesChanged?: boolean }): void {
  cacheEpoch += 1;
  feedCache.clear();
  timelineCache.clear();
  if (options?.titlesChanged) {
    titleRevision += 1;
    titleListeners.forEach((notify) => notify());
  }
}

export function setActivityFeedCacheUser(userId: string | null): void {
  const normalized = userId && userId.trim().length > 0 ? userId : null;
  if (normalized === activeCacheUserId) return;
  activeCacheUserId = normalized;
  clearActivityFeedCaches();
}

export function getActivityFeedCacheStateForTests(): {
  userId: string | null;
  epoch: number;
  feed: number;
  timeline: number;
} {
  return {
    userId: activeCacheUserId,
    epoch: cacheEpoch,
    feed: feedCache.size,
    timeline: timelineCache.size,
  };
}

export function getActivityFeedCacheSizesForTests(): {
  feed: number;
  timeline: number;
} {
  return {
    feed: feedCache.size,
    timeline: timelineCache.size,
  };
}

function buildQueryString(query?: V2ActivitiesFeedQuery): string {
  if (!query) return "";
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.sportType) params.set("sportType", query.sportType);
  if (query.provider) params.set("provider", query.provider);
  if (typeof query.page === "number") params.set("page", String(query.page));
  if (typeof query.perPage === "number")
    params.set("perPage", String(query.perPage));
  if (query.startDate) params.set("startDate", query.startDate);
  if (query.endDate) params.set("endDate", query.endDate);
  if (query.minDuration) params.set("minDuration", query.minDuration);
  if (query.maxDuration) params.set("maxDuration", query.maxDuration);
  if (query.minDistance) params.set("minDistance", query.minDistance);
  if (query.maxDistance) params.set("maxDistance", query.maxDistance);
  if (query.orderBy) params.set("orderBy", query.orderBy);
  if (query.orderDirection) params.set("orderDirection", query.orderDirection);
  if (query.timeZone) params.set("timeZone", query.timeZone);
  const s = params.toString();
  return s ? `?${s}` : "";
}

function buildTimelineQueryString(query?: ActivityTimelineQuery): string {
  if (!query) return "";
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.sportType) params.set("sportType", query.sportType);
  if (query.provider) params.set("provider", query.provider);
  if (query.cursor) params.set("cursor", query.cursor);
  if (typeof query.limit === "number") params.set("limit", String(query.limit));
  if (query.startDate) params.set("startDate", query.startDate);
  if (query.endDate) params.set("endDate", query.endDate);
  if (query.minDuration) params.set("minDuration", query.minDuration);
  if (query.maxDuration) params.set("maxDuration", query.maxDuration);
  if (query.minDistance) params.set("minDistance", query.minDistance);
  if (query.maxDistance) params.set("maxDistance", query.maxDistance);
  if (query.timeZone) params.set("timeZone", query.timeZone);
  const value = params.toString();
  return value ? `?${value}` : "";
}

function getFeedCacheKey(query?: V2ActivitiesFeedQuery): string {
  return buildQueryString(query) || "?";
}

/** 浏览器：附带本机 IANA 时区，供后端把 UTC startTime 换算成当地日历日 */
function resolveFeedQuery(
  query?: V2ActivitiesFeedQuery,
): V2ActivitiesFeedQuery {
  const browserTz =
    typeof window !== "undefined"
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : undefined;
  return {
    ...(query ?? {}),
    timeZone: query?.timeZone ?? browserTz,
  };
}

function resolveTimelineQuery(
  query?: ActivityTimelineQuery,
): ActivityTimelineQuery {
  const browserTz =
    typeof window !== "undefined"
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : undefined;
  return {
    ...(query ?? {}),
    timeZone: query?.timeZone ?? browserTz,
  };
}

export async function getActivityTimeline(
  query?: ActivityTimelineQuery,
  options?: FeedFetchOptions,
): Promise<ActivityTimelineResponse> {
  const pendingAuthFailure =
    typeof window === "undefined" ? undefined : getPendingAuthFailure();
  if (pendingAuthFailure) return pendingAuthFailure;

  const forceRefresh = options?.forceRefresh === true;
  const signal = options?.signal;
  const effectiveQuery = resolveTimelineQuery(query);
  const queryString = buildTimelineQueryString(effectiveQuery);
  const requestUserId = activeCacheUserId;
  const requestEpoch = cacheEpoch;
  const cacheKey = scopedCacheKey(requestUserId, queryString || "?");
  const now = Date.now();
  if (!forceRefresh) {
    const cached = touchCacheEntry(timelineCache, cacheKey, now);
    if (cached) {
      if (cached.data) return cached.data;
      if (!signal && cached.promise) return cached.promise;
    }
  }

  const startedDemoGeneration = getPublicDemoSessionGeneration();
  const executeRequest = () =>
    fetch(`${ACTIVITY_TIMELINE_API_PATH}${queryString}`, {
      method: "GET",
      credentials: "include",
      cache: "no-store",
      signal,
    });

  const request = (async () => {
    let response = await executeRequest();
    if (
      response.status === 401 &&
      (await renewPublicDemoSession({
        failedGeneration: startedDemoGeneration,
        signal,
      }))
    ) {
      response = await executeRequest();
    }
    if (response.status === 401) {
      const error = new ApiFetchError("Unauthorized", 401, "UNAUTHORIZED");
      if (typeof window !== "undefined" && !isPublicDemoBrowser()) {
        return handleUnauthorized(error);
      }
      throw error;
    }
    if (!response.ok) {
      throw new ApiFetchError(
        `Failed to fetch activity timeline (${response.status})`,
        response.status,
      );
    }
    const raw = await response.text();
    if (!raw.trim()) {
      return { items: [], nextCursor: null, totalActivities: 0 };
    }
    return JSON.parse(raw) as ActivityTimelineResponse;
  })();

  if (
    !forceRefresh &&
    !signal &&
    cacheEpoch === requestEpoch &&
    activeCacheUserId === requestUserId
  ) {
    setBoundedCacheEntry(
      timelineCache,
      cacheKey,
      {
        expiresAt: now + FEED_CACHE_TTL_MS,
        epoch: requestEpoch,
        userId: requestUserId,
        promise: request,
      },
      now,
    );
  }
  try {
    const data = await request;
    if (
      !forceRefresh &&
      !signal?.aborted &&
      cacheEpoch === requestEpoch &&
      activeCacheUserId === requestUserId
    ) {
      const completedAt = Date.now();
      setBoundedCacheEntry(
        timelineCache,
        cacheKey,
        {
          expiresAt: completedAt + FEED_CACHE_TTL_MS,
          epoch: requestEpoch,
          userId: requestUserId,
          data,
        },
        completedAt,
      );
    }
    return data;
  } catch (error) {
    if (
      !forceRefresh &&
      !signal &&
      cacheEpoch === requestEpoch &&
      activeCacheUserId === requestUserId &&
      timelineCache.get(cacheKey)?.promise === request
    ) {
      timelineCache.delete(cacheKey);
    }
    throw error;
  }
}

export async function getV2ActivitiesFeed(
  query?: V2ActivitiesFeedQuery,
  options?: FeedFetchOptions,
): Promise<V2ActivitiesFeedResponse> {
  const pendingAuthFailure =
    typeof window === "undefined" ? undefined : getPendingAuthFailure();
  if (pendingAuthFailure) return pendingAuthFailure;

  const forceRefresh = options?.forceRefresh === true;
  const signal = options?.signal;
  const effectiveQuery = resolveFeedQuery(query);
  const requestUserId = activeCacheUserId;
  const requestEpoch = cacheEpoch;
  const cacheKey = scopedCacheKey(requestUserId, getFeedCacheKey(effectiveQuery));
  const now = Date.now();

  if (!forceRefresh) {
    const cached = touchCacheEntry(feedCache, cacheKey, now);
    if (cached) {
      if (cached.data) return cached.data;
      if (!signal && cached.promise) return cached.promise;
    }
  }

  const startedDemoGeneration = getPublicDemoSessionGeneration();
  const executeRequest = () =>
    fetch(`${V2_ACTIVITIES_FEED_API_PATH}${buildQueryString(effectiveQuery)}`, {
      method: "GET",
      credentials: "include",
      cache: "no-store",
      signal,
    });

  const request = (async () => {
    let response = await executeRequest();
    if (
      response.status === 401 &&
      (await renewPublicDemoSession({
        failedGeneration: startedDemoGeneration,
        signal,
      }))
    ) {
      response = await executeRequest();
    }
    if (response.status === 401) {
      const error = new ApiFetchError("Unauthorized", 401, "UNAUTHORIZED");
      if (typeof window !== "undefined" && !isPublicDemoBrowser()) {
        return handleUnauthorized(error);
      }
      throw error;
    }
    if (!response.ok) {
      throw new ApiFetchError(
        `Failed to fetch v2 activities feed (${response.status})`,
        response.status,
      );
    }
    const raw = await response.text();
    if (!raw.trim()) {
      return {
        items: [],
        externalActivityMirrors: [],
        nextPage: null,
        summary: { count: 0, totalDistance: 0, totalLoad: null },
      };
    }
    return JSON.parse(raw) as V2ActivitiesFeedResponse;
  })();

  if (
    !forceRefresh &&
    !signal &&
    cacheEpoch === requestEpoch &&
    activeCacheUserId === requestUserId
  ) {
    setBoundedCacheEntry(
      feedCache,
      cacheKey,
      {
        expiresAt: now + FEED_CACHE_TTL_MS,
        epoch: requestEpoch,
        userId: requestUserId,
        promise: request,
      },
      now,
    );
  }

  try {
    const data = await request;
    if (
      !forceRefresh &&
      !signal?.aborted &&
      cacheEpoch === requestEpoch &&
      activeCacheUserId === requestUserId
    ) {
      const completedAt = Date.now();
      setBoundedCacheEntry(
        feedCache,
        cacheKey,
        {
          expiresAt: completedAt + FEED_CACHE_TTL_MS,
          epoch: requestEpoch,
          userId: requestUserId,
          data,
        },
        completedAt,
      );
    }
    return data;
  } catch (error) {
    if (
      !forceRefresh &&
      !signal &&
      cacheEpoch === requestEpoch &&
      activeCacheUserId === requestUserId &&
      feedCache.get(cacheKey)?.promise === request
    ) {
      feedCache.delete(cacheKey);
    }
    throw error;
  }
}

export function warmV2ActivitiesFeed(query?: V2ActivitiesFeedQuery): void {
  void getV2ActivitiesFeed(query).catch(() => {});
}
