import type { QueryClient, QueryKey } from "@tanstack/react-query";
import type { Activity } from "@/api/activities";
import { queryKeys } from "./query-keys";

// Raw analysis data is stable between processing revisions. Keep this policy
// local to activity data; editable segments retain their revision/refetch rules.
export const ACTIVITY_ANALYSIS_CACHE = {
  staleTime: 5 * 60_000,
  gcTime: 15 * 60_000,
  refetchOnWindowFocus: false,
} as const;

export const ACTIVITY_DETAIL_CACHE = {
  staleTime: 15_000,
  gcTime: 15 * 60_000,
  processingRefetchInterval: 3_000,
} as const;

export function isActivityProcessingStatus(
  status: Activity["processingStatus"] | string | null | undefined,
): boolean {
  if (!status) return false;
  const normalized = String(status).toUpperCase();
  return (
    normalized !== "READY" &&
    normalized !== "FAILED" &&
    normalized !== "PARTIAL_FAILED"
  );
}

const SINGLE_ACTIVITY_KEY_PREFIXES = new Set<string>([
  queryKeys.activity.detail("")[0],
  queryKeys.activity.layer("")[0],
  queryKeys.activity.readiness("")[0],
  queryKeys.activity.strength("")[0],
  queryKeys.activity.swimOverview("")[0],
  queryKeys.activity.planLink("")[0],
  queryKeys.activity.aiReview("", "")[0],
  queryKeys.activity.aiDigest("", "", true)[0],
  queryKeys.power.activityBase("")[0],
  queryKeys.power.activityZones("")[0],
  queryKeys.power.activityDurationCurve("")[0],
  queryKeys.heartRate.powerRatio("")[0],
  queryKeys.heartRate.trimpPerMinute("")[0],
  queryKeys.heartRate.activityDurationCurve("")[0],
  queryKeys.heartRate.base("")[0],
  queryKeys.heartRate.epoc("")[0],
  queryKeys.paceAnalysis.base("")[0],
]);

export function isSingleActivityScopedQuery(
  key: QueryKey,
  activityId?: string,
): boolean {
  if (isActivityAnalysisQuery(key, activityId)) return true;
  const prefix = typeof key[0] === "string" ? key[0] : "";
  if (!SINGLE_ACTIVITY_KEY_PREFIXES.has(prefix)) return false;
  if (activityId === undefined) return true;
  const keyActivityId = key[1];
  return typeof keyActivityId === "string" && keyActivityId === activityId;
}

export function isActivityAnalysisQuery(key: QueryKey, activityId?: string) {
  const id = typeof key[1] === "string" ? key[1] : "";
  if (!id || (activityId !== undefined && id !== activityId)) return false;
  return (
    key[0] === queryKeys.activity.metricSeries(id, "")[0] ||
    key[0] === queryKeys.activity.metricAvailability(id, "")[0] ||
    (key.length === 3 &&
      key.every(
        (value, index) => value === queryKeys.activity.timelineTrack(id)[index],
      ))
  );
}

export async function invalidateActivityAnalysisCaches(
  client: QueryClient,
  activityId?: string,
) {
  const filter = {
    predicate: (query: { queryKey: QueryKey }) =>
      isActivityAnalysisQuery(query.queryKey, activityId),
  };
  await client.cancelQueries(filter);
  await client.invalidateQueries(filter);
}

export async function invalidateActivityDetailAndAnalysisCaches(
  client: QueryClient,
  activityIds?: readonly string[],
) {
  const scopedIds =
    activityIds && activityIds.length > 0
      ? new Set(activityIds.filter((id) => typeof id === "string" && id.trim().length > 0))
      : null;

  const filter = {
    predicate: (query: { queryKey: QueryKey }) => {
      if (!scopedIds) {
        return isSingleActivityScopedQuery(query.queryKey);
      }
      for (const id of scopedIds) {
        if (isSingleActivityScopedQuery(query.queryKey, id)) return true;
      }
      return false;
    },
  };
  await client.cancelQueries(filter);
  await client.invalidateQueries(filter);
}

function analysisVersion(activity: Activity) {
  return JSON.stringify([
    activity.readyAt,
    activity.processingStatus,
    activity.processingUpdatedAt,
    activity.startTime,
    activity.endTime,
    activity.sportType,
    activity.timezone,
  ]);
}

export async function refreshActivityAnalysisCaches(
  client: QueryClient,
  activityId: string,
  previous: Activity | undefined,
  next: Activity | undefined,
) {
  if (!previous || !next || analysisVersion(previous) === analysisVersion(next))
    return;
  const filter = {
    predicate: (query: { queryKey: QueryKey }) =>
      isActivityAnalysisQuery(query.queryKey, activityId),
  };
  await client.cancelQueries(filter);
  // Let the detail response render immediately; analysis refetches in parallel.
  void client.invalidateQueries({
    ...filter,
    refetchType:
      next.processingStatus && next.processingStatus !== "READY"
        ? "none"
        : "active",
  });
}

export async function removeActivityAnalysisCaches(
  client: QueryClient,
  activityId: string,
) {
  const filter = {
    predicate: (query: { queryKey: QueryKey }) =>
      isSingleActivityScopedQuery(query.queryKey, activityId),
  };
  await client.cancelQueries(filter);
  client.removeQueries(filter);
}
