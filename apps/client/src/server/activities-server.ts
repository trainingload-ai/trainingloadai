import type {
  ActivityTimelineItem,
  ActivityTimelineQuery,
  ActivityTimelineResponse,
  V2ActivitiesFeedQuery,
  V2ActivitiesFeedResponse,
  V2ActivityListItem,
  V2ExternalActivityMirror,
} from "@/api/v2-activities";
import {
  mapV2ActivityListItem,
  mapV2ExternalActivityMirror,
} from "@/api/activity-feed-mapper";
import { buildBffServiceHeaders } from "@/lib/bff-upstream-headers";
import { getServerApiBaseUrl } from "@/lib/server-api-base-url";

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 100;
export const ACTIVITIES_UPSTREAM_TIMEOUT_MS = 15_000;
const UPSTREAM_UNAVAILABLE_MESSAGE = "API server is unavailable";

function upstreamUnavailableResult<T>(): DirectServerResult<T> {
  return {
    ok: false,
    status: 502,
    errorMessage: UPSTREAM_UNAVAILABLE_MESSAGE,
  };
}

export type DirectServerResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; errorMessage: string };

export function emptyActivitiesFeed(): V2ActivitiesFeedResponse {
  return {
    items: [],
    externalActivityMirrors: [],
    nextPage: null,
    summary: { count: 0, totalDistance: 0, totalLoad: null },
  };
}

export function emptyActivityTimeline(): ActivityTimelineResponse {
  return { items: [], nextCursor: null, totalActivities: 0 };
}

function buildUpstreamHeaders(requestHeaders: Headers | null) {
  const source = requestHeaders ?? new Headers();
  return buildBffServiceHeaders(source, {
    cookie: source.get("cookie") || "",
    "x-lang": source.get("x-lang") || "en",
    "X-Region": source.get("x-region") || "international",
  });
}

export async function fetchActivitiesFeedDirect(
  requestHeaders: Headers | null,
  query?: Omit<V2ActivitiesFeedQuery, "sportType"> & { sportType?: string },
): Promise<DirectServerResult<V2ActivitiesFeedResponse>> {
  const pageRaw = Number(query?.page ?? 1);
  const perPageRaw = Number(query?.perPage ?? DEFAULT_LIMIT);
  const safePage =
    Number.isFinite(pageRaw) && pageRaw > 0 ? Math.floor(pageRaw) : 1;
  const safePerPage = Number.isFinite(perPageRaw)
    ? Math.max(1, Math.min(MAX_LIMIT, Math.floor(perPageRaw)))
    : DEFAULT_LIMIT;

  const upstreamQuery = new URLSearchParams();
  upstreamQuery.set("page", String(safePage));
  upstreamQuery.set("perPage", String(safePerPage));
  if (query?.q) upstreamQuery.set("search", query.q);
  if (query?.sportType && query.sportType !== "ALL") {
    upstreamQuery.set("sportType", query.sportType);
  }
  if (query?.provider && query.provider !== "all") {
    upstreamQuery.set("thirdPartyProvider", query.provider);
  }
  if (query?.startDate) upstreamQuery.set("startDate", query.startDate);
  if (query?.endDate) upstreamQuery.set("endDate", query.endDate);
  if (query?.minDuration) upstreamQuery.set("minDuration", query.minDuration);
  if (query?.maxDuration) upstreamQuery.set("maxDuration", query.maxDuration);
  if (query?.minDistance) upstreamQuery.set("minDistance", query.minDistance);
  if (query?.maxDistance) upstreamQuery.set("maxDistance", query.maxDistance);
  if (query?.orderBy) upstreamQuery.set("orderBy", query.orderBy);
  if (query?.orderDirection) {
    upstreamQuery.set("orderDirection", query.orderDirection);
  }
  if (query?.timeZone) upstreamQuery.set("timeZone", query.timeZone);

  let upstream: Response;
  try {
    upstream = await fetch(
      `${getServerApiBaseUrl()}/activities?${upstreamQuery.toString()}`,
      {
        method: "GET",
        headers: buildUpstreamHeaders(requestHeaders),
        cache: "no-store",
        signal: AbortSignal.timeout(ACTIVITIES_UPSTREAM_TIMEOUT_MS),
      },
    );
  } catch {
    return upstreamUnavailableResult();
  }

  if (!upstream.ok) {
    const text = await upstream.text().catch(() => "Upstream error");
    return {
      ok: false,
      status: upstream.status,
      errorMessage: text || "Failed to fetch activities feed",
    };
  }

  let upstreamRaw: string;
  try {
    upstreamRaw = await upstream.text();
  } catch {
    return upstreamUnavailableResult();
  }
  let payload: Record<string, any> = {};
  if (upstreamRaw.trim()) {
    try {
      payload = JSON.parse(upstreamRaw) as Record<string, any>;
    } catch {
      return {
        ok: false,
        status: 502,
        errorMessage: "Invalid upstream JSON from /activities",
      };
    }
  }

  const rows = Array.isArray(payload?.data?.activities)
    ? payload.data.activities
    : Array.isArray(payload?.activities)
      ? payload.activities
      : [];
  const totalRaw = payload?.data?.total ?? payload?.total ?? rows.length;
  const mirrorRows: unknown[] = Array.isArray(
    payload?.data?.externalActivityMirrors,
  )
    ? payload.data.externalActivityMirrors
    : Array.isArray(payload?.externalActivityMirrors)
      ? payload.externalActivityMirrors
      : [];
  const totalNum = Number(totalRaw);
  const total = Number.isFinite(totalNum) ? totalNum : rows.length;
  const items: V2ActivityListItem[] = rows.map((row: unknown) =>
    mapV2ActivityListItem(row),
  );
  const externalActivityMirrors = mirrorRows
    .map(mapV2ExternalActivityMirror)
    .filter((row): row is V2ExternalActivityMirror => row != null);
  const hasMore = safePage * safePerPage < total;

  const summaryDistance = items.reduce(
    (acc, item) => acc + (item.distance ?? 0),
    0,
  );
  const loadValues = items
    .map((item) => item.load)
    .filter((value): value is number => typeof value === "number");

  return {
    ok: true,
    status: 200,
    data: {
      items,
      externalActivityMirrors,
      nextPage: hasMore ? safePage + 1 : null,
      summary: {
        count: total,
        totalDistance: summaryDistance,
        totalLoad: loadValues.length
          ? loadValues.reduce((acc, value) => acc + value, 0)
          : null,
      },
    },
  };
}

function mapTimelineItem(value: unknown): ActivityTimelineItem | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (row.kind === "activity" && row.activity) {
    return {
      kind: "activity",
      activity: mapV2ActivityListItem(row.activity),
    };
  }
  if (row.kind === "external_activity_mirror" && row.mirror) {
    const mirror = mapV2ExternalActivityMirror(row.mirror);
    return mirror ? { kind: "external_activity_mirror", mirror } : null;
  }
  return null;
}

export async function fetchActivityTimelineDirect(
  requestHeaders: Headers | null,
  query?: Omit<ActivityTimelineQuery, "sportType"> & { sportType?: string },
): Promise<DirectServerResult<ActivityTimelineResponse>> {
  const upstreamQuery = new URLSearchParams();
  const limitRaw = Number(query?.limit ?? DEFAULT_LIMIT);
  const limit = Number.isFinite(limitRaw)
    ? Math.max(1, Math.min(MAX_LIMIT, Math.floor(limitRaw)))
    : DEFAULT_LIMIT;
  upstreamQuery.set("limit", String(limit));

  const passthrough: Array<[string | undefined, string]> = [
    [query?.q, "search"],
    [query?.sportType, "sportType"],
    [query?.provider, "thirdPartyProvider"],
    [query?.cursor, "cursor"],
    [query?.startDate, "startDate"],
    [query?.endDate, "endDate"],
    [query?.minDuration, "minDuration"],
    [query?.maxDuration, "maxDuration"],
    [query?.minDistance, "minDistance"],
    [query?.maxDistance, "maxDistance"],
    [query?.timeZone, "timeZone"],
  ];
  for (const [value, serverKey] of passthrough) {
    if (value) upstreamQuery.set(serverKey, value);
  }

  let upstream: Response;
  try {
    upstream = await fetch(
      `${getServerApiBaseUrl()}/activities/timeline?${upstreamQuery.toString()}`,
      {
        method: "GET",
        headers: buildUpstreamHeaders(requestHeaders),
        cache: "no-store",
        signal: AbortSignal.timeout(ACTIVITIES_UPSTREAM_TIMEOUT_MS),
      },
    );
  } catch {
    return upstreamUnavailableResult();
  }
  if (!upstream.ok) {
    const message = await upstream.text().catch(() => "Upstream error");
    return {
      ok: false,
      status: upstream.status,
      errorMessage: message || "Failed to fetch activity timeline",
    };
  }

  let raw: string;
  try {
    raw = await upstream.text();
  } catch {
    return upstreamUnavailableResult();
  }
  let payload: Record<string, any> = {};
  if (raw.trim()) {
    try {
      payload = JSON.parse(raw) as Record<string, any>;
    } catch {
      return {
        ok: false,
        status: 502,
        errorMessage: "Invalid upstream JSON from /activities/timeline",
      };
    }
  }
  const value = payload?.data ?? payload;
  const items = Array.isArray(value?.items)
    ? value.items
        .map(mapTimelineItem)
        .filter(
          (item: ActivityTimelineItem | null): item is ActivityTimelineItem =>
            item != null,
        )
    : [];
  const total = Number(value?.totalActivities ?? 0);
  return {
    ok: true,
    status: 200,
    data: {
      items,
      nextCursor:
        typeof value?.nextCursor === "string" && value.nextCursor
          ? value.nextCursor
          : null,
      totalActivities: Number.isFinite(total) ? total : 0,
    },
  };
}
