import type { ZoneIntensity } from "@shared/zone-intensity";
import { Time } from "@/components/DateSelector/types";
import { timeToRange } from "@/lib/timeRange";
import { fetchChartRows } from "./chart-read";
import { apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/query-keys";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { SportType } from "@/lib/store";

const PACE_ANALYTICS_STALE_TIME_MS = 5 * 60_000;
const PACE_ANALYTICS_GC_TIME_MS = 15 * 60_000;
const PACE_ZONES_STALE_TIME_MS = 10 * 60_000;
const PACE_ZONES_GC_TIME_MS = 30 * 60_000;

type PaceDistanceKey =
  | "400m"
  | "800m"
  | "1k"
  | "1500m"
  | "1mi"
  | "3k"
  | "5k"
  | "10k"
  | "20k"
  | "21.1k"
  | "42.2k"
  | "50m"
  | "100m"
  | "200m"
  | "400m_swim"
  | "800m_swim"
  | "1500m_swim";

export interface PaceCurveItem {
  timeRange: { start?: string; end?: string };
  [key: string]: number | { start?: string; end?: string } | undefined;
}

const RUN_CURVE_TARGETS: ReadonlyArray<{
  key: PaceDistanceKey;
  targetM: number;
  fallbackKeys?: readonly string[];
}> = [
  { key: "400m", targetM: 400, fallbackKeys: ["400m"] },
  { key: "800m", targetM: 800, fallbackKeys: ["800m"] },
  { key: "1k", targetM: 1000, fallbackKeys: ["1k"] },
  { key: "1500m", targetM: 1500, fallbackKeys: ["1500m"] },
  { key: "1mi", targetM: 1609, fallbackKeys: ["1mi"] },
  { key: "3k", targetM: 3000, fallbackKeys: ["3k"] },
  { key: "5k", targetM: 5000, fallbackKeys: ["5k"] },
  { key: "10k", targetM: 10000, fallbackKeys: ["10k"] },
  { key: "21.1k", targetM: 21097, fallbackKeys: ["21.1k", "20k"] },
  { key: "42.2k", targetM: 42195, fallbackKeys: ["42.2k"] },
];

const RUN_CYCLING_DISTANCES: { key: PaceDistanceKey; label: string }[] = [
  { key: "400m", label: "400m" },
  { key: "800m", label: "800m" },
  { key: "1500m", label: "1500m" },
  { key: "1mi", label: "1mi" },
  { key: "3k", label: "3k" },
  { key: "5k", label: "5k" },
  { key: "10k", label: "10k" },
  { key: "20k", label: "20k" },
  { key: "42.2k", label: "42.2k" },
];

const SWIM_DISTANCES: { key: PaceDistanceKey; label: string }[] = [
  { key: "50m", label: "50m" },
  { key: "100m", label: "100m" },
  { key: "200m", label: "200m" },
  { key: "400m_swim", label: "400m" },
  { key: "800m_swim", label: "800m" },
  { key: "1500m_swim", label: "1500m" },
];

function getDistancesBySportType(sportType: SportType) {
  if (sportType === "SWIM") return SWIM_DISTANCES;
  return RUN_CYCLING_DISTANCES;
}

async function getPaceCurveByTimeRanges(
  timeRanges: Time[],
  sportType: SportType,
  signal?: AbortSignal,
): Promise<PaceCurveItem[]> {
  const ranges = timeRanges.map((t) => timeToRange(t)).filter(Boolean) as {
    start?: string;
    end?: string;
  }[];
  if (!ranges.length) return [];
  if (sportType === "all") return [];
  const isRun = sportType === "RUN";
  const res = await fetchChartRows<
    Array<{
      timeRange: { start?: string; end?: string };
      values: Record<
        string,
        | {
            paceSec: number;
            timeSec: number;
            paceBaseM?: number | null;
          }
        | undefined
      >;
    }>
  >("/pace/distance-performance", {
    signal,
    method: "POST",
    body: JSON.stringify({
      sportType,
      ranges,
      ...(isRun
        ? {
            mode: "distance",
            targets: RUN_CURVE_TARGETS.map((item) => item.targetM),
          }
        : {}),
    }),
  });
  return (
    res?.map((row) => {
      const item: PaceCurveItem = { timeRange: row.timeRange };
      if (isRun) {
        RUN_CURVE_TARGETS.forEach(({ key, targetM, fallbackKeys }) => {
          const direct = row.values[String(targetM)];
          const fallback = fallbackKeys
            ?.map((fk) => row.values[fk])
            .find(Boolean);
          const v = direct ?? fallback;
          item[key] = v?.paceSec ?? 0;
        });
        if (!item["20k"] && item["21.1k"]) {
          item["20k"] = item["21.1k"];
        }
        return item;
      }
      const distances = getDistancesBySportType(sportType);
      distances.forEach(({ key }) => {
        const v = row.values[key];
        item[key] = v?.paceSec ?? 0;
      });
      return item;
    }) || []
  );
}

export interface PaceBestPerformanceItem {
  timeRange: { start?: string; end?: string };
  values: Record<
    string,
    | {
        paceSec: number;
        timeSec: number;
        paceBaseM?: number | null;
        activityId?: number;
        activityTime?: string;
      }
    | undefined
  >;
  topValues?: Record<
    string,
    Array<{
      paceSec: number;
      timeSec: number;
      paceBaseM?: number | null;
      activityId?: number;
      activityTime?: string;
    }>
  >;
}

async function getPaceBestPerformance(
  timeRanges: Time[],
  sportType: SportType,
  distances?: number[],
  mode: "distance" | "time" = "distance",
  targets?: number[],
  limit: number = 1,
  signal?: AbortSignal,
): Promise<PaceBestPerformanceItem[]> {
  const ranges = timeRanges.map((t) => timeToRange(t)).filter(Boolean) as {
    start?: string;
    end?: string;
  }[];
  if (!ranges.length) return [];
  if (sportType === "all") return [];
  const res = await fetchChartRows<PaceBestPerformanceItem[]>(
    "/pace/distance-performance",
    {
      signal,
      method: "POST",
      body: JSON.stringify({
        sportType,
        ranges,
        distances,
        mode,
        targets,
        limit,
      }),
    },
  );
  return res || [];
}

export function usePaceBestPerformance(
  timeRanges: Time[] | null,
  sportType: SportType,
  distances?: number[],
  mode: "distance" | "time" = "distance",
  targets?: number[],
  limit: number = 1,
) {
  return useQuery({
    queryKey: queryKeys.pace.bestPerformance(
      timeRanges,
      sportType,
      distances,
      mode,
      targets,
      limit,
    ),
    queryFn: ({ signal }) =>
      getPaceBestPerformance(
        timeRanges!,
        sportType,
        distances,
        mode,
        targets,
        limit,
        signal,
      ),
    enabled: !!timeRanges && !!sportType && sportType !== "all",
    staleTime: PACE_ANALYTICS_STALE_TIME_MS,
    gcTime: PACE_ANALYTICS_GC_TIME_MS,
    placeholderData: keepPreviousData,
  });
}

export function usePaceDistanceCurve(
  timeRanges: Time[] | null,
  sportType: SportType,
) {
  return useQuery({
    queryKey: queryKeys.pace.distanceCurve(timeRanges, sportType),
    queryFn: ({ signal }) =>
      getPaceCurveByTimeRanges(timeRanges!, sportType, signal),
    enabled: !!timeRanges && timeRanges.length > 0 && sportType !== "all",
    staleTime: PACE_ANALYTICS_STALE_TIME_MS,
    gcTime: PACE_ANALYTICS_GC_TIME_MS,
    placeholderData: keepPreviousData,
  });
}

type PaceDistancePerformanceValue = {
  paceSec: number;
  timeSec: number;
};

export interface PaceDistancePerformanceItem {
  timeRange: { start?: string; end?: string };
  [key: string]:
    | PaceDistancePerformanceValue
    | { start?: string; end?: string }
    | undefined;
}

export type PaceZoneBoundUnit =
  | "SEC_PER_KM"
  | "SEC_PER_100M"
  | "KMH"
  | "SEC_PER_M"
  | "PERCENT";

export type PaceZoneBoundSource =
  | "ACTIVITY"
  | "SETTING_RESOLVED"
  | "SETTING_CUSTOM"
  | "SETTING_PERCENT";

export interface PaceZoneValue {
  name: string;
  order?: number;
  duration?: number;
  percent?: number;
  min?: number;
  max?: number;
  avg?: number;
  color?: string;
  boundUnit?: PaceZoneBoundUnit;
  boundSource?: PaceZoneBoundSource;
}

export interface PaceZoneResponse {
  benchmark?: unknown;
  zones: PaceZoneValue[];
}

async function getPaceZones(
  activityId?: string | null,
  sportType?: SportType | string,
): Promise<PaceZoneResponse> {
  const params = new URLSearchParams();
  if (activityId) params.append("activityId", activityId);
  if (sportType && sportType !== "all") params.append("sportType", sportType);
  const qs = params.toString();
  const response = await apiFetch<PaceZoneResponse>(
    qs ? `/pace/zones?${qs}` : "/pace/zones",
  );

  return response ?? { zones: [] };
}

export function useResolvedPaceZones(
  activityId?: string | null,
  sportType?: SportType | string,
) {
  return useQuery({
    queryKey: queryKeys.pace.zones(activityId, sportType),
    queryFn: () => getPaceZones(activityId, sportType),
    staleTime: PACE_ZONES_STALE_TIME_MS,
    gcTime: PACE_ZONES_GC_TIME_MS,
    enabled: Boolean(activityId || (sportType && sportType !== "all")),
  });
}

export interface PaceZonesDistributionByRange {
  intensity?: ZoneIntensity;
  timeRange: { start?: string; end?: string };
  zones: PaceZoneValue[];
  benchmark?: unknown;
  zoneEffectiveFrom?: string | null;
  truncatedByZoneChange?: boolean;
}

async function getPaceZonesDistributionByTimeRanges(
  timeRanges: Time[],
  sportType: SportType,
  signal?: AbortSignal,
): Promise<PaceZonesDistributionByRange[]> {
  const ranges = timeRanges
    .map((t) => timeToRange(t))
    .filter((r): r is { start?: string; end?: string } => Boolean(r));
  if (!ranges.length || sportType === "all") return [];
  const data = await fetchChartRows("/activities/pace/zones", {
    signal,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ timeRanges: ranges, sportType }),
  });
  return (data || []) as PaceZonesDistributionByRange[];
}

export function usePaceZonesDistribution(
  timeRanges: Time[] | null,
  sportType: SportType,
) {
  return useQuery<PaceZonesDistributionByRange[]>({
    queryKey: queryKeys.pace.zonesDistribution(timeRanges, sportType),
    queryFn: ({ signal }) =>
      getPaceZonesDistributionByTimeRanges(timeRanges!, sportType, signal),
    enabled: !!timeRanges && timeRanges.length > 0 && sportType !== "all",
    staleTime: PACE_ANALYTICS_STALE_TIME_MS,
    gcTime: PACE_ANALYTICS_GC_TIME_MS,
    placeholderData: keepPreviousData,
  });
}

async function getPaceDistancePerformanceByTimeRanges(
  timeRanges: Time[],
  sportType: SportType,
  signal?: AbortSignal,
): Promise<PaceDistancePerformanceItem[]> {
  const ranges = timeRanges.map((t) => timeToRange(t)).filter(Boolean) as {
    start?: string;
    end?: string;
  }[];
  if (!ranges.length) return [];
  if (sportType === "all") return [];
  const res = await fetchChartRows<
    {
      timeRange: { start?: string; end?: string };
      values: Record<
        string,
        | {
            paceSec: number;
            timeSec: number;
            paceBaseM?: number | null;
          }
        | undefined
      >;
    }[]
  >("/pace/distance-performance", {
    signal,
    method: "POST",
    body: JSON.stringify({
      sportType,
      ranges,
    }),
  });
  const items: PaceDistancePerformanceItem[] =
    res?.map((row) => {
      const item: PaceDistancePerformanceItem = {
        timeRange: row.timeRange,
      };
      const distances = getDistancesBySportType(sportType);
      distances.forEach(({ key }) => {
        const v = row.values[key];
        if (v) {
          item[key] = { paceSec: v.paceSec, timeSec: v.timeSec };
        } else {
          item[key] = undefined;
        }
      });
      return item;
    }) || [];
  return items;
}

export function usePaceDistancePerformance(
  timeRanges: Time[] | null,
  sportType: SportType,
) {
  return useQuery({
    queryKey: queryKeys.pace.distancePerformance(timeRanges, sportType),
    queryFn: ({ signal }) =>
      getPaceDistancePerformanceByTimeRanges(timeRanges!, sportType, signal),
    enabled: !!timeRanges && timeRanges.length > 0 && sportType !== "all",
    staleTime: PACE_ANALYTICS_STALE_TIME_MS,
    gcTime: PACE_ANALYTICS_GC_TIME_MS,
    placeholderData: keepPreviousData,
  });
}

export type CSProfile = {
  sportType: SportType;
  csMps: number | null;
  dPrimeM: number | null;
  r2: number | null;
  sampleCount: number | null;
  windowDays?: number | null;
  method?: string | null;
  calculatedAt?: string | null;
  predictions: Array<{
    key: PaceDistanceKey;
    distanceM: number;
    timeSec: number;
    paceSec: number;
  }>;
};

async function getPaceCS(
  sportType: SportType,
  windowDays?: number,
): Promise<CSProfile | null> {
  if (sportType === "all") return null;
  const qs = new URLSearchParams();
  qs.set("sportType", sportType);
  if (windowDays != null) qs.set("windowDays", String(windowDays));
  const res = await apiFetch(`/users/pace/cs?${qs.toString()}`, {
    method: "GET",
  });
  return res as CSProfile;
}

export function usePaceCS(sportType: SportType, windowDays?: number) {
  return useQuery({
    queryKey: queryKeys.pace.cs(sportType, windowDays),
    queryFn: () => getPaceCS(sportType, windowDays),
    enabled: sportType !== "all",
    staleTime: PACE_ANALYTICS_STALE_TIME_MS,
    gcTime: PACE_ANALYTICS_GC_TIME_MS,
    placeholderData: keepPreviousData,
  });
}
