import type { ZoneIntensity } from "@shared/zone-intensity";
import { Time } from "@/components/DateSelector/types";
import { fetchChartRows } from "./chart-read";
import { apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/query-keys";
import { timeToRange } from "@/lib/timeRange";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { SportType } from "@/lib/store";

const HR_ANALYTICS_STALE_TIME_MS = 5 * 60_000;
const HR_ANALYTICS_GC_TIME_MS = 15 * 60_000;
const HR_ZONES_STALE_TIME_MS = 10 * 60_000;
const HR_ZONES_GC_TIME_MS = 30 * 60_000;

export interface HeartRatePowerRatioData {
  time: string;
  distance: number;
  heartRate: number;
  power: number;
  ratio: number;
}

/**
 * Hook to get heart rate power ratio
 */
export function useHeartRatePowerRatio(activityId: string) {
  return useQuery({
    queryKey: queryKeys.heartRate.powerRatio(activityId),
    queryFn: async () => {
      try {
        const data = await apiFetch<HeartRatePowerRatioData[]>(
          `/activities/${activityId}/heart-power-ratio`,
        );
        return data || [];
      } catch (error) {
        console.error("Failed to get heart rate power ratio data:", error);
        return [];
      }
    },
    enabled: !!activityId,
    staleTime: HR_ANALYTICS_STALE_TIME_MS,
    gcTime: HR_ANALYTICS_GC_TIME_MS,
  });
}

export interface TrimpMinuteData {
  time: string;
  hrPercent: number;
  cumulativeTrimp: number;
  trimp: number;
}

const fetchTrimpPerMinute = async (
  activityId: string,
): Promise<TrimpMinuteData[]> => {
  const url = `/heart-rate/${activityId}/trimp`;
  const res = await apiFetch<TrimpMinuteData[]>(url);
  return res || [];
};

export const useTrimpPerMinute = (
  activityId: string,
  enabled: boolean = true,
) => {
  return useQuery({
    queryKey: queryKeys.heartRate.trimpPerMinute(activityId),
    queryFn: () => fetchTrimpPerMinute(activityId),
    enabled: !!activityId && enabled,
    staleTime: HR_ANALYTICS_STALE_TIME_MS,
    gcTime: HR_ANALYTICS_GC_TIME_MS,
  });
};

/**
 * Hook to get heart rate data by time range
 */
export function useHeartRateDurationCurve(
  timeRanges: Time[] | null,
  sportType: SportType | "all",
) {
  return useQuery({
    queryKey: queryKeys.heartRate.durationCurve(timeRanges, sportType),
    queryFn: ({ signal }) =>
      getHeartRateDurationCurveByTimeRanges(timeRanges!, sportType, signal),
    enabled: !!timeRanges && timeRanges.length > 0,
    staleTime: HR_ANALYTICS_STALE_TIME_MS,
    gcTime: HR_ANALYTICS_GC_TIME_MS,
    placeholderData: keepPreviousData,
  });
}

export interface HeartRateZonesDistributionByRange {
  intensity?: ZoneIntensity;
  timeRange: { start?: string; end?: string };
  zones: HeartRateZoneValue[];
  benchmark?: unknown;
  zoneEffectiveFrom?: string | null;
  truncatedByZoneChange?: boolean;
}

async function getHeartRateZonesDistributionByTimeRanges(
  timeRanges: Time[],
  sportType: SportType | "all",
  signal?: AbortSignal,
): Promise<HeartRateZonesDistributionByRange[]> {
  const ranges = timeRanges
    .map((time) => timeToRange(time))
    .filter((r): r is { start?: string; end?: string } => Boolean(r));
  const payload: {
    timeRanges: { start?: string; end?: string }[];
    sportType?: SportType | "all";
  } = { timeRanges: ranges };
  if (sportType) payload.sportType = sportType;

  const data = await fetchChartRows("/activities/heart-rate/zones", {
    signal,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return (data || []) as HeartRateZonesDistributionByRange[];
}

export function useHeartRateZonesDistribution(
  timeRanges: Time[] | null,
  sportType: SportType | "all",
) {
  return useQuery<HeartRateZonesDistributionByRange[]>({
    queryKey: queryKeys.heartRate.zonesDistribution(timeRanges, sportType),
    queryFn: ({ signal }) =>
      getHeartRateZonesDistributionByTimeRanges(timeRanges!, sportType, signal),
    enabled: !!timeRanges && timeRanges.length > 0,
    staleTime: HR_ANALYTICS_STALE_TIME_MS,
    gcTime: HR_ANALYTICS_GC_TIME_MS,
    placeholderData: keepPreviousData,
  });
}

/**
 * API function to get heart rate data by time range
 */
async function getHeartRateDurationCurveByTimeRanges(
  timeRanges: Time[],
  sportType: "all" | SportType,
  signal?: AbortSignal,
): Promise<
  {
    timeRange: { start?: string; end?: string };
    "1s": number;
    "5s": number;
    "10s": number;
    "20s": number;
    "30s": number;
    "1m": number;
    "3m": number;
    "5m": number;
    "10m": number;
    "20m": number;
    "30m": number;
    "60m": number;
    "2h": number;
    "3h": number;
    "6h": number;
  }[]
> {
  const data = await fetchChartRows<
    Array<{
      timeRange: { start?: string; end?: string };
      "1s": number;
      "5s": number;
      "10s": number;
      "20s": number;
      "30s": number;
      "1m": number;
      "3m": number;
      "5m": number;
      "10m": number;
      "20m": number;
      "30m": number;
      "60m": number;
      "2h": number;
      "3h": number;
      "6h": number;
    }>
  >("/activities/heart-rate/duration-curve", {
    signal,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    credentials: "include",
    body: JSON.stringify({
      timeRanges: timeRanges.map((time) => {
        const range = timeToRange(time);
        return {
          start: range?.start,
          end: range?.end,
        };
      }),
      sportType,
    }),
  });
  return (data || []) as Array<{
    timeRange: { start?: string; end?: string };
    "1s": number;
    "5s": number;
    "10s": number;
    "20s": number;
    "30s": number;
    "1m": number;
    "3m": number;
    "5m": number;
    "10m": number;
    "20m": number;
    "30m": number;
    "60m": number;
    "2h": number;
    "3h": number;
    "6h": number;
  }>;
}

/**
 * Get activity heart rate duration curve
 */
async function getHeartRateDurationCurveByActivity(activityId: string) {
  const url = `/activities/${activityId}/heart-rate/duration-curve`;
  return apiFetch<{ duration: number; bpm: number }[]>(url);
}

/**
 * Hook to get activity heart rate duration curve
 */
export function useActivityHeartRateDurationCurve(activityId: string | null) {
  return useQuery({
    queryKey: queryKeys.heartRate.activityDurationCurve(activityId),
    queryFn: () => getHeartRateDurationCurveByActivity(activityId!),
    enabled: !!activityId,
    staleTime: HR_ANALYTICS_STALE_TIME_MS,
    gcTime: HR_ANALYTICS_GC_TIME_MS,
  });
}

export interface HeartRateZoneValue {
  name: string;
  min?: number;
  max?: number;
  percent?: number;
  duration?: number;
  avg?: number;
  color?: string;
}

export interface HeartRateZonesResponse {
  zones: HeartRateZoneValue[];
  benchmark?: unknown;
}

/**
 * Get heart rate zones
 */
async function getHeartRateZones(
  activityId?: string | null,
  sportType?: SportType | "UNKNOWN",
) {
  const params = new URLSearchParams();
  if (activityId) params.append("activityId", activityId);
  if (sportType) params.append("sportType", sportType);
  const qs = params.toString();
  return apiFetch<HeartRateZonesResponse>(
    qs ? `/heart-rate/zones?${qs}` : "/heart-rate/zones",
  );
}

/**
 * Hook to get heart rate zones
 */
export function useHeartRateZones(
  activityId?: string | null,
  sportType?: SportType | "UNKNOWN",
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.heartRate.zones(
      activityId,
      sportType as SportType | undefined,
    ),
    queryFn: () => getHeartRateZones(activityId, sportType),
    staleTime: HR_ZONES_STALE_TIME_MS,
    gcTime: HR_ZONES_GC_TIME_MS,
    enabled: enabled && (!!activityId || !!sportType),
  });
}

export interface HeartRateBase {
  avg: number;
  max: number;
  min: number;
  reserve?: number;
  intensity?: number;
  userMaxHR?: number;
  avgPctMax?: number;
  maxPctMax?: number;
  calories?: number;
  trimp?: number;
  hrTss?: number;
  paHr?: number;
  pwHr?: number;
  peakEpoc?: number;
  maxHrDrop?: number;
}

/**
 * Hook to get heart rate base stats
 */
export function useHeartRateBase(activityId: string) {
  return useQuery({
    queryKey: queryKeys.heartRate.base(activityId),
    queryFn: async () => {
      const response = await apiFetch<HeartRateBase>(
        `/activities/${activityId}/heart-rate/base`,
      );
      return response;
    },
    enabled: !!activityId,
    staleTime: HR_ANALYTICS_STALE_TIME_MS,
    gcTime: HR_ANALYTICS_GC_TIME_MS,
  });
}

export interface EpocDataPoint {
  time: number;
  distance: number;
  epoc: number;
  hr: number;
}

const fetchEpocData = async (activityId: string): Promise<EpocDataPoint[]> => {
  const url = `/heart-rate/${activityId}/epoc`;
  const res = await apiFetch<EpocDataPoint[]>(url);
  return res || [];
};

export const useEpocData = (activityId: string, enabled: boolean = true) => {
  return useQuery({
    queryKey: queryKeys.heartRate.epoc(activityId),
    queryFn: () => fetchEpocData(activityId),
    enabled: !!activityId && enabled,
    staleTime: HR_ANALYTICS_STALE_TIME_MS,
    gcTime: HR_ANALYTICS_GC_TIME_MS,
  });
};
