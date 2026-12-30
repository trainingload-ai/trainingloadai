import { fetchChartData } from "./chart-read";
import { keepPreviousData, useMutation, useQueries, useQuery } from "@tanstack/react-query";
import { readStrengthHistory, strengthHistoryBatches, validateStrengthSummary } from "@shared/home-trend";
import { apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/query-keys";
import { SportType } from "@/lib/store";
import dayjs from "dayjs";

const CHART_META_STALE_TIME_MS = 30 * 60_000;
const CHART_META_GC_TIME_MS = 60 * 60_000;
const CHART_SUMMARY_STALE_TIME_MS = 5 * 60_000;
const CHART_SUMMARY_GC_TIME_MS = 15 * 60_000;

export interface ChartConfig {
  id: string;
  name: string;
  description?: string;
  type: "line" | "bar" | "scatter" | "heatmap";
  metric: string;
  dimension: string;
  filters?: Record<string, unknown>;
  timeRange?: {
    start: string;
    end: string;
  };
  config?: Record<string, unknown>;
  location?: string;
  position?: number;
  isVisible?: boolean;
}

export interface ChartResult {
  data: Array<{
    dimension: string;
    value: number;
    count?: number;
  }>;
  config: ChartConfig;
  metadata?: {
    totalPoints: number;
    timeRange?: string;
    activityCount?: number;
  };
}

export type SummaryMetricKey =
  | "count"
  | "distance"
  | "speed"
  | "duration"
  | "power"
  | "heartRate"
  | "cadence"
  | "time"
  | "climb"
  | "elevation"
  | "calories"
  | "hr";

export function getLocalIanaTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone?.trim();
    return tz || "UTC";
  } catch {
    return "UTC";
  }
}

export interface SummaryMetricResponse {
  aggVersion?: 1 | 2;
  agg?: "avg" | "min" | "max" | "sum";
  rows: Array<{ time: string; value: number | null; samples?: number }>;
  metadata: {
    avg?: string | null;
    max?: string | null;
    min?: string | null;
    sum?: string | null;
    samples?: number;
  };
}

export interface ChartSummaryMetaDataResponse {
  avg?: string;
  max?: string;
  min?: string;
  sum?: string;
}

export interface ChartSummaryRowsResponse {
  time: string;
  value: number | null;
}

export type ActivityMetricSummaryParams = {
  mode?:
    | "day"
    | "week"
    | "month"
    | "year"
    | "range"
    | "all-time"
    | "past-minutes";
  start?: string;
  end?: string;
  startDate?: string;
  endDate?: string;
  timezone?: string;
  sportType?: SportType;
  agg?: "avg" | "max" | "min" | "sum";
  aggVersion?: "1" | "2";
};

export async function getActivityMetricSummary(
  key: SummaryMetricKey,
  params?: ActivityMetricSummaryParams,
) {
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
  const res = await apiFetch<SummaryMetricResponse>(
    `/charts/summary/metric?${search.toString()}`,
  );
  return res ?? { rows: [], metadata: {} };
}

// Get chart configs - Use useQuery as this is fetching data
export function useGetChartConfigs(location?: string) {
  return useQuery<ChartConfig[] | undefined>({
    queryKey: queryKeys.charts.configs(location),
    queryFn: () => {
      const url = location
        ? `/charts/config?location=${location}`
        : "/charts/config";
      return apiFetch<ChartConfig[]>(url);
    },
  });
}

// Activity overview (by key)
export function useActivityMetricSummary(
  key: SummaryMetricKey,
  params?: ActivityMetricSummaryParams,
  options?: {
    enabled?: boolean;
    initialData?: SummaryMetricResponse;
  },
) {
  return useQuery<SummaryMetricResponse>({
    queryKey: queryKeys.charts.activityMetricSummary(key, params),
    queryFn: () => getActivityMetricSummary(key, params),
    enabled: options?.enabled,
    initialData: options?.initialData,
    staleTime: CHART_SUMMARY_STALE_TIME_MS,
    gcTime: CHART_SUMMARY_GC_TIME_MS,
    placeholderData: keepPreviousData,
  });
}

/**
 * Get chart summary metadata
 * @param key
 * @param params
 * @returns
 */
export function useChartSummaryMetadata(
  key: SummaryMetricKey,
  params?: {
    mode?: "day" | "week" | "month" | "year";
    end?: string;
    endDate?: string;
    timezone?: string;
    sportType?: SportType;
  },
) {
  return useQuery<ChartSummaryMetaDataResponse>({
    queryKey: queryKeys.charts.summaryMetadata(key, params),
    queryFn: async () => {
      const search = new URLSearchParams();
      search.set("key", key);
      if (params?.endDate) {
        search.set("endDate", params.endDate);
      } else if (params?.end) {
        search.set("end", params.end);
      }
      if (params?.timezone) search.set("timezone", params.timezone);
      if (params?.mode) search.set("mode", params.mode);
      if (params?.sportType) search.set("sportType", params.sportType);
      const res = await apiFetch(
        `/charts/summary/metadata?${search.toString()}`,
      );
      return res as ChartSummaryMetaDataResponse;
    },
    staleTime: CHART_SUMMARY_STALE_TIME_MS,
    gcTime: CHART_SUMMARY_GC_TIME_MS,
    placeholderData: keepPreviousData,
  });
}

/**
 * Get chart summary rows
 * @param key
 * @param params
 * @returns
 */
export function useChartSummaryRows(
  key: SummaryMetricKey,
  params?: {
    mode?: "day" | "week" | "month" | "year";
    end?: string;
    endDate?: string;
    timezone?: string;
    days?: number;
    sportType?: SportType;
  },
) {
  return useQuery<ChartSummaryRowsResponse[] | undefined>({
    queryKey: queryKeys.charts.summaryRows(key, params),
    enabled: !!(params?.endDate || params?.end),
    queryFn: async ({ signal }) => {
      const search = new URLSearchParams();
      search.set("key", key);
      if (params?.endDate) {
        search.set("endDate", params.endDate);
      } else if (params?.end) {
        search.set("end", params.end);
      }
      if (params?.timezone) search.set("timezone", params.timezone);
      if (params?.mode) search.set("mode", params.mode);
      if (params?.days) search.set("days", String(params.days));
      if (params?.sportType) search.set("sportType", params.sportType);
      const res = await fetchChartData<ChartSummaryRowsResponse[]>(
        `/charts/summary/rows?${search.toString()}`,
        { signal },
      );
      if (res != null && (!Array.isArray(res) || res.some((row) =>
        typeof row?.time !== "string" || (row.value !== null && !Number.isFinite(row.value)),
      ))) {
        throw new Error("Invalid chart rows");
      }
      return res ?? [];
    },
    staleTime: CHART_SUMMARY_STALE_TIME_MS,
    gcTime: CHART_SUMMARY_GC_TIME_MS,
    placeholderData: keepPreviousData,
  });
}

export type WeeklySummaryKey =
  | "weekPressure"
  | "weekCount"
  | "weekDuration"
  | "weekDistance"
  | "weekSpeed"
  | "weekPower"
  | "weekHeartRate"
  | "weekClimb"
  | "weekCalories";

/**
 * Dashboard 周总结卡片：本周/上周或滚动近7天/前7天对比数据
 */
export type WeeklySummaryPairResponse = Record<
  WeeklySummaryKey,
  { current: number | null; previous: number | null }
>;

export type WeeklySummaryPairParams = {
  end?: string;
  weekDate?: string;
  endDate?: string;
  timezone?: string;
  window?: "week" | "rolling7d";
  sportType?: SportType;
};

export function buildWeeklySummaryPairSearch(params: WeeklySummaryPairParams) {
  const search = new URLSearchParams();
  if (params.weekDate) search.set("weekDate", params.weekDate);
  if (params.endDate) search.set("endDate", params.endDate);
  if (params.end && !params.weekDate && !params.endDate) {
    search.set("end", params.end);
  }
  if (params.timezone) search.set("timezone", params.timezone);
  if (params.window) search.set("window", params.window);
  if (params.sportType) search.set("sportType", params.sportType);
  return search;
}

export function useWeeklySummaryPair(
  params?: WeeklySummaryPairParams,
  enabled = true,
) {
  const hasAnchor = Boolean(params?.weekDate || params?.endDate || params?.end);
  return useQuery<WeeklySummaryPairResponse | null>({
    queryKey: queryKeys.charts.weeklySummaryPair(params),
    enabled: enabled && hasAnchor,
    queryFn: async ({ signal }) => {
      if (!params || !hasAnchor) return null;
      const search = buildWeeklySummaryPairSearch(params);
      const res = await fetchChartData<WeeklySummaryPairResponse>(
        `/charts/summary/week-pair?${search.toString()}`,
        { signal },
      );
      return res ?? null;
    },
    staleTime: CHART_SUMMARY_STALE_TIME_MS,
    gcTime: CHART_SUMMARY_GC_TIME_MS,
    placeholderData: keepPreviousData,
  });
}

/**
 * FitnessStatus ISO week summary pair (passes calendar weekDate + IANA timezone so
 * western-hemisphere Sunday nights never roll into next week).
 */
export function useDashboardWeeklySummaryPair(
  sportType: SportType,
  enabled = true,
) {
  const weekDate = dayjs().format("YYYY-MM-DD");
  const timezone = getLocalIanaTimezone();
  return useWeeklySummaryPair(
    { weekDate, timezone, window: "week", sportType },
    enabled,
  );
}

/**
 * Home right-column activity stat cards (C52-C61): rolling 7 days vs prior 7 days
 * so the summary tile matches the rolling 7-day detail chart (HOME-26 A).
 */
export function useDashboardRolling7dSummaryPair(
  sportType: SportType,
  enabled = true,
) {
  const endDate = dayjs().format("YYYY-MM-DD");
  const timezone = getLocalIanaTimezone();
  return useWeeklySummaryPair(
    { endDate, timezone, window: "rolling7d", sportType },
    enabled,
  );
}

export interface StrengthSummaryBucket {
  sessions: number;
  totalSets: number;
  warmupSets?: number;
  workingSets?: number;
  failureSets?: number;
  totalReps: number;
  totalVolumeKg: number;
  durationSeconds: number;
}

export interface StrengthSummaryResponse {
  days: 7 | 14 | 30;
  range: { from: string; to: string };
  current: StrengthSummaryBucket;
  previous: StrengthSummaryBucket;
  daily: Array<StrengthSummaryBucket & { date: string }>;
  earlierDaily?: Array<StrengthSummaryBucket & { date: string }>;
}

async function fetchStrengthSummary(
  days: 7 | 14 | 30,
  endDate: string,
  timezone: string,
  signal: AbortSignal,
  earlierDays = 0,
) {
  const search = new URLSearchParams({ days: String(days), endDate, timezone });
  if (earlierDays) search.set("earlierDays", String(earlierDays));
  const data = await fetchChartData<StrengthSummaryResponse>(
    `/charts/strength-summary?${search}`,
    { signal },
  );
  return validateStrengthSummary(data);
}

export function useStrengthSummary(
  days: 7 | 14 | 30 = 7,
  enabled = true,
  endDate = dayjs().format("YYYY-MM-DD"),
) {
  const timezone = getLocalIanaTimezone();
  return useQuery({
    queryKey: ["charts", "strength-summary", days, endDate, timezone],
    queryFn: ({ signal }) => fetchStrengthSummary(days, endDate, timezone, signal),
    enabled,
    staleTime: CHART_SUMMARY_STALE_TIME_MS,
    gcTime: CHART_SUMMARY_GC_TIME_MS,
    placeholderData: keepPreviousData,
  });
}

export function useStrengthHistory(ends: readonly string[]) {
  const timezone = getLocalIanaTimezone();
  return useQueries({
    queries: strengthHistoryBatches(ends).map((batch) => ({
      queryKey: ["charts", "strength-summary", 30, batch[0], timezone, "daily", batch.length],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        readStrengthHistory<StrengthSummaryResponse["daily"][number]>(
          batch, signal, (end, earlierDays) =>
            fetchStrengthSummary(30, end, timezone, signal, earlierDays),
        ),
      staleTime: CHART_SUMMARY_STALE_TIME_MS,
      gcTime: CHART_SUMMARY_GC_TIME_MS,
    })),
  });
}

// Execute chart query - Use useMutation as this is a query operation (may involve complex calculation)
export function useExecuteChart() {
  return useMutation({
    mutationFn: (params: {
      metric: string;
      dimension: string;
      type?: string;
      sportType?: SportType;
      timeMode?: string;
      day?: string;
      startDate?: string;
      endDate?: string;
      granularity?: string;
    }) => {
      const searchParams = new URLSearchParams();
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined) {
          searchParams.append(key, value);
        }
      });

      return apiFetch<ChartResult>(
        `/charts/execute?${searchParams.toString()}`,
      );
    },
  });
}

// Get available metrics - Use useQuery as this is static data
export function useGetMetrics() {
  return useQuery({
    queryKey: queryKeys.charts.metrics(),
    queryFn: () => apiFetch<unknown>("/charts/metrics"),
    staleTime: CHART_META_STALE_TIME_MS,
    gcTime: CHART_META_GC_TIME_MS,
  });
}

// Get available dimensions - Use useQuery as this is static data
export function useGetDimensions() {
  return useQuery({
    queryKey: queryKeys.charts.dimensions(),
    queryFn: () => apiFetch<unknown>("/charts/dimensions"),
    staleTime: CHART_META_STALE_TIME_MS,
    gcTime: CHART_META_GC_TIME_MS,
  });
}

// Get chart templates - Use useQuery as this is fetching data
export function useGetChartTemplates() {
  return useQuery({
    queryKey: queryKeys.charts.templates(),
    queryFn: () => apiFetch<unknown>("/charts/templates"),
    staleTime: CHART_META_STALE_TIME_MS,
    gcTime: CHART_META_GC_TIME_MS,
  });
}
