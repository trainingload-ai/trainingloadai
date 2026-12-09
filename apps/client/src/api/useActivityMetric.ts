import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/query-keys";
import { ACTIVITY_ANALYSIS_CACHE } from "@/lib/activity-analysis-cache";
import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import customParseFormat from "dayjs/plugin/customParseFormat";

dayjs.extend(utc);
dayjs.extend(customParseFormat);

export type MetricId =
  | "speed"
  | "elevation"
  | "heartRate"
  | "power"
  | "aePower"
  | "re"
  | "ei"
  | "temperature"
  | "distance"
  | "climb"
  | "descend"
  | "enhancedelevation"
  | "enhancedSlope"
  | "slope"
  | "cadence"
  | "stepLength"
  | "cycleLength16"
  | "stanceTime"
  | "verticalOscillation"
  | "verticalRatio"
  | "flightTime"
  | "flightRatio"
  | "totalSteps"
  | "altitude"
  | "enhancedAltitude"
  | "pace";

export type Dimension =
  | "second"
  | "minute"
  | "hour"
  | "day"
  | "week"
  | "month"
  | "year";

export type AggregationType = "avg" | "sum" | "max" | "min" | "count";

export interface ChartValue {
  distance?: number;
  time?: string;
  // Direct field when supporting single aggregation type, e.g., metric
  [metric: string]: string | number | undefined;
  // Format when supporting multiple aggregation types, e.g., avg_metric, max_metric
}

export interface MetricSeriesResult extends FetchMetricResponse {
  startTime?: number;
  endTime?: number;
  totalDistance?: number; // only for distance
}

export const buildActivityMetricUrl = (
  activityId: string,
  metric?: MetricId,
) => {
  if (!metric) return "";

  const params = new URLSearchParams({
    activityId,
    metric,
  });

  return `/charts/execute/activity?${params.toString()}`;
};

export type FetchMetricResponse = {
  rows: ChartValue[];
  metadata: {
    avg?: string;
    max?: string;
    min?: string;
    sum?: string;
    count?: string;
    [key: string]: string | number | undefined;
  };
};

export async function fetchActivityMetricSeries(
  activityId: string,
  metric: MetricId,
  signal?: AbortSignal,
): Promise<MetricSeriesResult> {
  const response = await apiFetch<FetchMetricResponse>(
    buildActivityMetricUrl(activityId, metric),
    { signal },
  );

  if (!response?.rows?.length) {
    return {
      rows: [],
      metadata: {},
      startTime: undefined,
      endTime: undefined,
    };
  }

  return response;
}

export function useActivityMetricSeries(
  activityId: string,
  metric?: MetricId,
  enabled: boolean = true,
) {
  return useQuery<MetricSeriesResult>({
    ...ACTIVITY_ANALYSIS_CACHE,
    queryKey: queryKeys.activity.metricSeries(activityId, metric),

    queryFn: ({ signal }) =>
      fetchActivityMetricSeries(activityId, metric!, signal),
    enabled: !!activityId && !!metric && enabled,
  });
}

export const buildActivityMetricAvailabilityUrl = (
  activityId: string,
  metrics: MetricId[],
) => {
  const uniqueMetrics = Array.from(new Set(metrics)).sort();
  if (!activityId || uniqueMetrics.length === 0) return "";
  const params = new URLSearchParams({
    activityId,
    metrics: uniqueMetrics.join(","),
  });
  return `/charts/execute/activity/availability?${params.toString()}`;
};

export type FetchMetricAvailabilityResponse = {
  availableMetrics?: MetricId[];
};

export async function fetchActivityMetricAvailability(
  activityId: string,
  metrics: MetricId[],
  signal?: AbortSignal,
): Promise<MetricId[]> {
  const url = buildActivityMetricAvailabilityUrl(activityId, metrics);
  if (!url) return [];
  const response = await apiFetch<FetchMetricAvailabilityResponse>(url, {
    signal,
  });
  return Array.isArray(response?.availableMetrics)
    ? response.availableMetrics
    : [];
}

export function useActivityMetricAvailability(
  activityId: string,
  metrics: MetricId[],
) {
  const sortedMetrics = useMemo(
    () => Array.from(new Set(metrics)).sort(),
    [metrics],
  );
  const metricsKey = sortedMetrics.join(",");
  const query = useQuery<MetricId[]>({
    ...ACTIVITY_ANALYSIS_CACHE,
    queryKey: queryKeys.activity.metricAvailability(activityId, metricsKey),
    queryFn: ({ signal }) =>
      fetchActivityMetricAvailability(activityId, sortedMetrics, signal),
    enabled: Boolean(activityId) && sortedMetrics.length > 0,
  });

  const availableMetrics = useMemo(
    () => new Set<MetricId>(query.data ?? []),
    [query.data],
  );

  return {
    availableMetrics,
    isLoading: sortedMetrics.length > 0 && query.isLoading,
  };
}
