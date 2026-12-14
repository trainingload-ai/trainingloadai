import type {
  ActivityTimelineQuery,
  ActivityTimelineResponse,
  V2ActivitiesFeedQuery,
  V2ActivitiesFeedResponse,
} from "@/api/v2-activities";
import type {
  ActivityMetricSummaryParams,
  SummaryMetricKey,
  SummaryMetricResponse,
} from "@/api/charts";
import { buildBffServiceHeaders } from "@/lib/bff-upstream-headers";
import { getServerApiBaseUrl } from "@/lib/server-api-base-url";
import {
  emptyActivitiesFeed,
  emptyActivityTimeline,
  fetchActivitiesFeedDirect,
  fetchActivityTimelineDirect,
} from "@/server/activities-server";
import { headers } from "next/headers";
import { EMPTY_ACTIVITY_STATS_PREVIEW } from "./activity-stats-preview-model";

function logActivitiesServerError(
  stage: string,
  details: Record<string, unknown>,
  error?: unknown,
) {
  console.error(`[activities:ssr] ${stage}`, details, error ?? "");
}

function toActivityMetricSummaryUrl(
  key: SummaryMetricKey,
  params?: ActivityMetricSummaryParams,
): string {
  const search = new URLSearchParams();
  search.set("key", key);
  if (params?.startDate && params?.endDate) {
    search.set("startDate", params.startDate);
    search.set("endDate", params.endDate);
  } else if (params?.start && params?.end) {
    search.set("start", params.start);
    search.set("end", params.end);
  }
  if (params?.timezone) search.set("timezone", params.timezone);
  if (params?.mode) search.set("mode", params.mode);
  if (params?.sportType) search.set("sportType", params.sportType);
  if (params?.agg) search.set("agg", params.agg);
  if (params?.aggVersion) search.set("aggVersion", params.aggVersion);
  return `/charts/summary/metric?${search.toString()}`;
}

function unwrapSummaryMetricResponse(payload: unknown): SummaryMetricResponse {
  const maybeWrapped = payload as { data?: unknown };
  const value = maybeWrapped?.data ?? payload;
  const candidate = value as Partial<SummaryMetricResponse> | null | undefined;
  if (!candidate || !Array.isArray(candidate.rows)) {
    return EMPTY_ACTIVITY_STATS_PREVIEW;
  }
  return {
    ...(candidate.aggVersion ? { aggVersion: candidate.aggVersion } : {}),
    ...(candidate.agg ? { agg: candidate.agg } : {}),
    rows: candidate.rows
      .filter(
        (row): row is { time: string; value: number | null; samples?: number } =>
          typeof row?.time === "string" &&
          (typeof row?.value === "number" || row?.value === null),
      )
      .map((row) => ({
        time: row.time,
        value: row.value,
        ...(typeof row.samples === "number" ? { samples: row.samples } : {}),
      })),
    metadata:
      candidate.metadata && typeof candidate.metadata === "object"
        ? candidate.metadata
        : {},
  };
}

async function safeRequestHeaders(): Promise<Headers | null> {
  try {
    return await headers();
  } catch {
    return null;
  }
}

export async function getV2ActivitiesFeedServer(
  query?: V2ActivitiesFeedQuery,
): Promise<V2ActivitiesFeedResponse> {
  const requestHeaders = await safeRequestHeaders();
  try {
    const result = await fetchActivitiesFeedDirect(requestHeaders, query);
    if (!result.ok) {
      if (result.status >= 500) {
        logActivitiesServerError("feed returned an error", {
          status: result.status,
          errorMessage: result.errorMessage,
        });
      }
      return emptyActivitiesFeed();
    }
    return result.data;
  } catch (error) {
    logActivitiesServerError("feed request failed", {}, error);
    return emptyActivitiesFeed();
  }
}

export async function getActivityTimelineServer(
  query?: ActivityTimelineQuery,
): Promise<ActivityTimelineResponse> {
  const requestHeaders = await safeRequestHeaders();
  try {
    const result = await fetchActivityTimelineDirect(requestHeaders, query);
    if (!result.ok) {
      if (result.status >= 500) {
        logActivitiesServerError("timeline returned an error", {
          status: result.status,
          errorMessage: result.errorMessage,
        });
      }
      return emptyActivityTimeline();
    }
    return result.data;
  } catch (error) {
    logActivitiesServerError("timeline request failed", {}, error);
    return emptyActivityTimeline();
  }
}

export async function getActivityMetricSummaryServer(
  key: SummaryMetricKey,
  params?: ActivityMetricSummaryParams,
): Promise<SummaryMetricResponse> {
  const requestHeaders = await safeRequestHeaders();
  const source = requestHeaders ?? new Headers();

  const response = await fetch(
    `${getServerApiBaseUrl()}${toActivityMetricSummaryUrl(key, params)}`,
    {
      method: "GET",
      cache: "no-store",
      headers: buildBffServiceHeaders(source, {
        cookie: source.get("cookie") ?? "",
        "x-lang": source.get("x-lang") ?? "en",
        "X-Region": source.get("x-region") ?? "international",
      }),
    },
  ).catch(() => null);

  if (!response?.ok) {
    return EMPTY_ACTIVITY_STATS_PREVIEW;
  }

  const raw = await response.text().catch(() => "");
  if (!raw.trim()) return EMPTY_ACTIVITY_STATS_PREVIEW;

  try {
    return unwrapSummaryMetricResponse(JSON.parse(raw));
  } catch {
    return EMPTY_ACTIVITY_STATS_PREVIEW;
  }
}
