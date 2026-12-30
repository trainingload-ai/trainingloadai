import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { chartReadDenied, chartRetryAction, fetchChartData } from "./chart-read";
import { apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/query-keys";
import dayjs from "dayjs";
import { useMemo } from "react";
import { calcClampedPercent } from "@/lib/utils";
import {
  AC_RATIO_DOMAIN,
  MONOTONY_DOMAIN,
  TSB_DOMAIN,
  classifyAcRatioZone,
  classifyIntensityZone,
  classifyMonotonyZone,
  classifyTsbZone,
  extractRecentPmcTrend,
  toTrackPercent,
  type ACRatioZone,
  type IntensityZone,
  type MonotonyZone,
  type TsbZone,
} from "@/app/[locale]/(main)/dashboard/components/FitnessStatus/fitness-thresholds";

// PMC Data Type Definition
export interface PMCData {
  date: string;
  fitness: number;
  fatigue: number;
  form: number;
  value: number;
  activityCount?: number;
  running?: number;
  cycling?: number;
  swimming?: number;
}

// PMC Calculation Response Type
export interface PMCCalculateResponse {
  message: string;
  dataCount: number;
  dateRange: {
    startDate: string;
    endDate: string;
  };
}

// PMC Data Query Parameters
export interface PMCDataParams {
  startDate?: string;
  endDate?: string;
  sportType?: string;
}

export interface FitnessStatusData {
  vo2Max?: number;
  vo2MaxSourcePreference?: "HEARTRATE" | "FACTOR" | "STANDARD";
  thresholdPaceSecPerKm?: number;
  paceZoneModel?: "FRIEL" | "DANIELS";
  paceZoneBenchmark?: "TP" | "VO2MAX" | "CS" | "CUSTOM";
  paceZones?: Array<{
    order: number;
    name: string;
    fastestPaceSecPerKm?: number;
    slowestPaceSecPerKm?: number;
  }>;
  vo2MaxClassification?: {
    level: "EXCELLENT" | "VERY_GOOD" | "GOOD" | "FAIR" | "POOR";
    thresholds: {
      fair: number;
      good: number;
      veryGood: number;
      excellent: number;
    };
    method: "DEFAULT" | "AGE_GENDER";
    gender?: "MALE" | "FEMALE";
    ageBand?: "20-29" | "30-39" | "40-49" | "50-59" | "60-69" | "70-79";
  };
  ctl: number;
  atl: number;
  tsb: number;
  acRatio: number;
  monotony: number;
  intensity: number;
  restDays: number;
}

export interface PMCExtremes {
  model: string;
  ctl: number;
  atl: number;
  ctlRecordedAt?: string | null;
  atlRecordedAt?: string | null;
}

export type { TsbZone, ACRatioZone, MonotonyZone, IntensityZone };

const PMC_STALE_TIME_MS = 5 * 60_000;
const PMC_GC_TIME_MS = 15 * 60_000;
const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function normalizePmcDateOnly(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (DATE_ONLY_PATTERN.test(trimmed)) return trimmed;
  const parsed = dayjs(trimmed);
  return parsed.isValid() ? parsed.format("YYYY-MM-DD") : trimmed;
}

export function slicePmcSeries(
  rows: PMCData[] | undefined,
  startDate?: string,
  endDate?: string,
): PMCData[] | undefined {
  if (!rows) return rows;
  if (!startDate && !endDate) return rows;
  return rows.filter((row) => {
    const key = String(row.date).slice(0, 10);
    if (startDate && key < startDate) return false;
    if (endDate && key > endDate) return false;
    return true;
  });
}

function getSharedRecentPmcWindow() {
  const today = dayjs();
  return {
    startDate: today.subtract(30, "day").format("YYYY-MM-DD"),
    endDate: today.add(6, "day").format("YYYY-MM-DD"),
  };
}

/**
 * FitnessStatus 专用：获取 PMC 概览数据 + 相关派生状态
 * 把 /pmc/status、/pmc/extremes 以及一些百分比/区间判断集中在一个 hook 里
 */
export function useFitnessStatus(enabled = true) {
  return useQuery({
    enabled,
    queryKey: queryKeys.pmc.fitnessStatus(),
    queryFn: async ({ signal }) => (await fetchChartData<FitnessStatusData>("/pmc/status", { signal })) ?? null,
    staleTime: PMC_STALE_TIME_MS,
    gcTime: PMC_GC_TIME_MS,
    placeholderData: keepPreviousData,
  });
}

export function useDashboardPMC() {
  const fitnessQuery = useFitnessStatus();
  const extremesQuery = useQuery({
    queryKey: queryKeys.pmc.extremes(),
    queryFn: () => apiFetch<PMCExtremes>("/pmc/extremes"),
    staleTime: PMC_STALE_TIME_MS,
    gcTime: PMC_GC_TIME_MS,
    placeholderData: keepPreviousData,
  });

  const trendRange = useMemo(
    () => ({
      startDate: dayjs().subtract(14, "day").format("YYYY-MM-DD"),
      endDate: dayjs().format("YYYY-MM-DD"),
    }),
    [],
  );

  const recentPmcQuery = usePMCData(trendRange, { chartRead: true });

  const fitnessDenied = chartReadDenied(fitnessQuery.error);
  const fitnessData = fitnessDenied ? undefined : fitnessQuery.data ?? undefined;
  const fitnessPending = fitnessQuery.isPending;
  const pmcExtremes = chartReadDenied(extremesQuery.error) ? undefined : extremesQuery.data;
  const recentPmcSeries = chartReadDenied(recentPmcQuery.error) ? undefined : recentPmcQuery.data;
  const isPending = fitnessQuery.isPending || extremesQuery.isPending;

  const metrics = useMemo(() => {
    const atlPercent = calcClampedPercent(fitnessData?.atl, pmcExtremes?.atl);
    const ctlPercent = calcClampedPercent(fitnessData?.ctl, pmcExtremes?.ctl);

    const atlTrend = extractRecentPmcTrend(recentPmcSeries, "fatigue");
    const ctlTrend = extractRecentPmcTrend(recentPmcSeries, "fitness");

    const tsbValue =
      fitnessData?.tsb !== undefined && Number.isFinite(fitnessData.tsb)
        ? fitnessData.tsb
        : 0;
    const tsbDomainMin = TSB_DOMAIN.min;
    const tsbDomainMax = TSB_DOMAIN.max;
    const tsbFillPercent = toTrackPercent(tsbValue, tsbDomainMin, tsbDomainMax);
    const tsbZone: TsbZone = classifyTsbZone(fitnessData?.tsb);

    const acRatioValue =
      fitnessData?.acRatio !== undefined && Number.isFinite(fitnessData.acRatio)
        ? fitnessData.acRatio
        : 0;
    const acRatioFillPercent = toTrackPercent(
      acRatioValue,
      AC_RATIO_DOMAIN.min,
      AC_RATIO_DOMAIN.max,
    );
    const acRatioZone: ACRatioZone = classifyAcRatioZone(fitnessData?.acRatio);

    const monotonyValue =
      fitnessData?.monotony !== undefined &&
      Number.isFinite(fitnessData.monotony)
        ? fitnessData.monotony
        : undefined;
    const monotonyFillPercent =
      monotonyValue !== undefined
        ? toTrackPercent(
            monotonyValue,
            MONOTONY_DOMAIN.min,
            MONOTONY_DOMAIN.max,
          )
        : 0;
    const monotonyZone: MonotonyZone = classifyMonotonyZone(monotonyValue);
    const intensityZone: IntensityZone = classifyIntensityZone(
      fitnessData?.intensity,
    );

    return {
      fitnessData,
      fitnessPending,
      pmcExtremes,
      isPending,
      atlPercent,
      ctlPercent,
      atlSeries14d: atlTrend.points,
      atlDelta7d: atlTrend.delta7d,
      ctlSeries14d: ctlTrend.points,
      ctlDelta7d: ctlTrend.delta7d,
      tsbValue,
      tsbDomainMin,
      tsbDomainMax,
      tsbFillPercent,
      tsbZone,
      acRatioValue,
      acRatioFillPercent,
      acRatioZone,
      monotonyValue,
      monotonyFillPercent,
      monotonyZone,
      intensityZone,
    };
  }, [fitnessData, fitnessPending, isPending, pmcExtremes, recentPmcSeries]);

  return {
    ...metrics,
    fitnessRetry: chartRetryAction([fitnessQuery]),
    trendRetry: chartRetryAction([fitnessQuery, extremesQuery, recentPmcQuery]),
  };
}

/**
 * Smart calculate PMC data
 * Calculate PMC data for the last 60 days, update if data exists, create new if not
 */
export function useSmartCalculatePMC() {
  return useMutation<PMCCalculateResponse>({
    mutationFn: async () => {
      const data = await apiFetch<PMCCalculateResponse>("/pmc/calculate", {
        method: "POST",
      });
      if (!data) throw new Error("__ALREADY_TOASTED__");
      return data;
    },
  });
}

/**
 * Get PMC data
 * Query PMC data by date range, aggregated by day
 * @param params Query parameters
 */
export function usePMCData(
  params?: PMCDataParams,
  options?: { enabled?: boolean; chartRead?: boolean },
) {
  const normalizedStart = normalizePmcDateOnly(params?.startDate);
  const normalizedEnd = normalizePmcDateOnly(params?.endDate);
  const normalizedSport =
    params?.sportType && params.sportType !== "all"
      ? params.sportType
      : undefined;

  const sharedWindow = useMemo(() => getSharedRecentPmcWindow(), []);
  const canShareRecentWindow =
    !normalizedSport &&
    Boolean(normalizedStart && normalizedEnd) &&
    normalizedStart! >= sharedWindow.startDate &&
    normalizedEnd! <= sharedWindow.endDate;

  const fetchParams: PMCDataParams | undefined = canShareRecentWindow
    ? sharedWindow
    : params
      ? {
          ...(normalizedStart ? { startDate: normalizedStart } : {}),
          ...(normalizedEnd ? { endDate: normalizedEnd } : {}),
          ...(normalizedSport ? { sportType: normalizedSport } : {}),
        }
      : undefined;

  return useQuery<PMCData[] | undefined>({
    queryKey: queryKeys.pmc.series(fetchParams),
    queryFn: async (context) => {
      const searchParams = new URLSearchParams();

      if (fetchParams?.startDate) {
        searchParams.append("startDate", fetchParams.startDate);
      }
      if (fetchParams?.endDate) {
        searchParams.append("endDate", fetchParams.endDate);
      }
      if (fetchParams?.sportType && fetchParams.sportType !== "all") {
        searchParams.append("sportType", fetchParams.sportType);
      }

      const qs = searchParams.toString();
      const url = qs ? `/pmc/data?${qs}` : "/pmc/data";
      // Calendar hydration also uses this series. Keep non-chart requests
      // independent of the overview queue and its local error handling.
      const data = options?.chartRead
        ? await fetchChartData<PMCData[]>(url, { signal: context.signal })
        : await apiFetch<PMCData[]>(url);
      if (data != null && (!Array.isArray(data) || data.some((row) => typeof row?.date !== "string"))) {
        throw new Error("Invalid PMC series");
      }
      return data ?? [];
    },
    select: canShareRecentWindow
      ? (rows) => slicePmcSeries(rows, normalizedStart, normalizedEnd)
      : undefined,
    enabled: options?.enabled ?? true,
    staleTime: PMC_STALE_TIME_MS,
    gcTime: PMC_GC_TIME_MS,
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
  });
}

/**
 * Get PMC data for the last 60 days (default query)
 */
export function useRecentPMCData() {
  const endDate = dayjs().format("YYYY-MM-DD");
  const startDate = dayjs().subtract(60, "day").format("YYYY-MM-DD");

  return usePMCData({
    startDate,
    endDate,
  });
}
