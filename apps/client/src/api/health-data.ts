import { useQuery } from "@tanstack/react-query";
import { fetchChartData } from "./chart-read";
import { apiFetch } from "@/lib/api";
import { useSimpleApiQuery } from "@/hooks/useApiQuery";

import type {
  HealthHrvType,
  HealthIntradayMetricKey,
  HealthIntradayResponse,
  HealthOverviewResponse,
} from "@shared/health-overview";

export type {
  DailyHealthData,
  DailyHealthMetric,
  HealthIntradayMetricKey,
  HealthIntradayPoint,
  HealthIntradayResponse,
  HealthOverviewResponse,
} from "@shared/health-overview";

function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export async function getHealthOverview(days = 30, endDate = localDateKey(), signal?: AbortSignal) {
  const params = new URLSearchParams({ days: String(days), endDate });
  const data = await fetchChartData<HealthOverviewResponse>(
    `/health-data/overview?${params.toString()}`,
    { signal },
  );
  if (data != null && (!Array.isArray(data.days) || data.days.some((day) =>
    typeof day?.date !== "string" || !Array.isArray(day.metrics) || day.metrics.some((metric) => typeof metric?.type !== "string"),
  ))) {
    throw new Error("Invalid health overview");
  }
  return data ?? { startDate: "", endDate: "", days: [] };
}

export function useHealthOverview(days = 30, endDate = localDateKey(), enabled = true) {
  const effectiveEndDate = endDate || localDateKey();
  return useQuery({
    queryKey: ["health-data", "overview", String(days), effectiveEndDate],
    queryFn: ({ signal }) => getHealthOverview(days, effectiveEndDate, signal),
    enabled,
    staleTime: 5 * 60 * 1000,
  });
}

export async function getHealthIntraday(
  key: HealthIntradayMetricKey,
  endDate = localDateKey(),
  hrvType?: HealthHrvType,
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ key, endDate });
  if (hrvType) params.set("hrvType", hrvType);
  const data = await fetchChartData<HealthIntradayResponse>(
    `/health-data/intraday?${params.toString()}`,
    { signal },
  );
  if (data != null && [data.current, data.previous].some((points) =>
    !Array.isArray(points) || points.some((p) => typeof p?.time !== "string"),
  )) {
    throw new Error("Invalid health samples");
  }
  return data ?? {
    key,
    granularity: "intraday" as const,
    currentDate: endDate,
    previousDate: "",
    current: [],
    previous: [],
  };
}

export function useHealthIntraday(
  key: HealthIntradayMetricKey,
  enabled = true,
  endDate = localDateKey(),
  hrvType?: HealthHrvType,
) {
  return useQuery({
    queryKey: ["health-data", "intraday", key, endDate, hrvType ?? ""],
    queryFn: ({ signal }) => getHealthIntraday(key, endDate, hrvType, signal),
    enabled,
    staleTime: 5 * 60 * 1000,
  });
}

export interface BodyWeightHistoryPoint {
  date: string;
  value: number;
  source: "HEALTH" | "MANUAL";
}

export interface BodyWeightHistoryResponse {
  startDate: string;
  endDate: string;
  points: BodyWeightHistoryPoint[];
  latestValue: number | null;
  latestDate: string | null;
}

export async function getBodyWeightHistory(
  days = 365,
  endDate = localDateKey(),
): Promise<BodyWeightHistoryResponse> {
  const params = new URLSearchParams({ days: String(days), endDate });
  return (
    (await apiFetch<BodyWeightHistoryResponse>(
      `/health-data/body-weight?${params.toString()}`,
      { suppressErrorToast: true },
    )) ?? {
      startDate: "",
      endDate,
      points: [],
      latestValue: null,
      latestDate: null,
    }
  );
}

export function useHealthObservations(
  days = 30,
  endDate = localDateKey(),
  enabled = true,
) {
  return useSimpleApiQuery<
    import("@shared/health-observations").HealthObservationOverview
  >(
    ["health-data", "observations", String(days), endDate],
    async () =>
      (await apiFetch<
        import("@shared/health-observations").HealthObservationOverview
      >(
        `/health-data/observations?${new URLSearchParams({ days: String(days), endDate })}`,
        { suppressErrorToast: true },
      )) ?? {
        startDate: "",
        endDate: "",
        items: [],
        reports: [],
        truncated: false,
      },
    { enabled, staleTime: 5 * 60 * 1000 },
  );
}
