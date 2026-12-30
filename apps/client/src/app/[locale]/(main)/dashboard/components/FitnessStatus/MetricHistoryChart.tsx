import { useVdotForecast } from "@/api/vdot-forecast";
import React from "react";
import { chartRetryAction } from "@/api/chart-read";
import { ChartRetry } from "@/components/charts/ChartRetry";
import { useSimpleApiQuery } from "@/hooks/useApiQuery";
import { apiFetch } from "@/lib/api";
import { getBodyWeightHistory } from "@/api/health-data";
import dayjs from "dayjs";
import { useStore } from "@/lib/store";
import { SportType as ApiSportType } from "@/api/activities";
import {
  getUserFitnessMetricAutoHistory,
  getUserFitnessMetricEffectiveHistory,
} from "@/api/settings";
import { MetricHistoryChartView } from "./MetricHistoryChartView";
import {
  buildManualMetricSegments,
  getFitnessMetricType,
  getPmcSportValue,
  getWeeklySummaryQueryKey,
  isFitnessMetricKey,
  metricHistoryWindows,
  METRIC_HISTORY_CONFIG,
} from "./metric-history-chart-model";
import type {
  HistoryItem,
  MetricKey,
  RangeDays,
} from "./metric-history-chart-types";

const KG_TO_LB = 2.20462;
const METERS_TO_FEET = 3.28084;
const METERS_PER_MILE = 1609.344;
const METERS_PER_100_YARDS = 91.44;

function normalizeWPrimeToKj(value: number): number {
  return value >= 100 ? Number((value / 1000).toFixed(2)) : value;
}

function normalizeThresholdHistoryValue(args: {
  metricKey: MetricKey;
  value: number;
  sportType: ApiSportType;
  systemUnit: "metric" | "imperial";
}): number {
  const { metricKey, value, sportType, systemUnit } = args;
  if (!Number.isFinite(value)) return value;
  if (metricKey === "wPrime") {
    return normalizeWPrimeToKj(value);
  }
  if (metricKey === "weight") {
    return systemUnit === "imperial"
      ? Number((value * KG_TO_LB).toFixed(1))
      : value;
  }
  if (metricKey === "dPrime") {
    return systemUnit === "imperial"
      ? Math.round(value * METERS_TO_FEET)
      : value;
  }
  if (metricKey === "tp" || metricKey === "cs") {
    if (sportType === ApiSportType.SWIM) {
      const secPer100m = value < 10 ? 100 / value : value;
      return systemUnit === "imperial"
        ? secPer100m * (METERS_PER_100_YARDS / 100)
        : secPer100m;
    }
    const secPerKm = value < 20 ? 1000 / value : value;
    return systemUnit === "imperial"
      ? secPerKm * (METERS_PER_MILE / 1000)
      : secPerKm;
  }
  if (metricKey === "aetPace") {
    return systemUnit === "imperial"
      ? value * (METERS_PER_MILE / 1000)
      : value;
  }
  return value;
}

function useMetricHistoryData({
  metricKey,
  startDate,
  endDate,
  sportType,
  rangeDaysNumber,
  enabled,
  systemUnit,
}: {
  metricKey: MetricKey;
  startDate: dayjs.Dayjs;
  endDate: dayjs.Dayjs;
  sportType: ApiSportType;
  rangeDaysNumber: number;
  enabled: boolean;
  systemUnit: "metric" | "imperial";
}) {
  return useSimpleApiQuery<HistoryItem[]>(
    [
      `metric-history-${metricKey}`,
      startDate.format("YYYY-MM-DD"),
      endDate.format("YYYY-MM-DD"),
      String(sportType),
      String(rangeDaysNumber),
      systemUnit,
    ],
    async () => {
      if (metricKey === "weight") {
        const res = await getBodyWeightHistory(
          rangeDaysNumber,
          endDate.format("YYYY-MM-DD"),
        );
        return res.points.map((point) => ({
          date: point.date,
          value: normalizeThresholdHistoryValue({
            metricKey,
            value: point.value,
            sportType,
            systemUnit,
          }),
        }));
      }

      if (metricKey === "dPrime") {
        const rows = await getUserFitnessMetricAutoHistory(
          "CS",
          sportType,
          {
            startDate: startDate.toISOString(),
            endDate: endDate.toISOString(),
          },
        );
        return rows
          .filter(
            (r): r is typeof r & { value2: number } =>
              typeof r.value2 === "number" &&
              Number.isFinite(r.value2) &&
              r.value2 > 0,
          )
          .map((r) => ({
            date: r.recordedAt,
            value: normalizeThresholdHistoryValue({
              metricKey,
              value: r.value2,
              sportType,
              systemUnit,
            }),
          }));
      }

      if (isFitnessMetricKey(metricKey)) {
        const rows = await getUserFitnessMetricAutoHistory(
          getFitnessMetricType(metricKey),
          sportType,
          {
            startDate: startDate.toISOString(),
            endDate: endDate.toISOString(),
          },
        );
        return rows.map((r) => ({
          date: r.recordedAt,
          value: normalizeThresholdHistoryValue({
            metricKey,
            value: r.value,
            sportType,
            systemUnit,
          }),
        }));
      }

      const isWeeklyMetricKey = metricKey.startsWith("week");
      if (isWeeklyMetricKey) {
        if (metricKey === "weekPressure") {
          const startKey = startDate.format("YYYY-MM-DD");
          const endKey = endDate.format("YYYY-MM-DD");
          const rows =
            (await apiFetch<
              Array<{
                date: string;
                value: number;
                running?: number;
                cycling?: number;
                swimming?: number;
              }>
            >(`/pmc/data?startDate=${startKey}&endDate=${endKey}`)) ?? [];

          // HOME-24: Index PMC calendar date keys directly without negative-offset TZ shift.
          const dayMap = new Map<string, number>();
          for (const r of rows) {
            const match = /^(\d{4}-\d{2}-\d{2})(?:T|$)/.exec(String(r.date ?? ""));
            const dayKey = match ? match[1] : dayjs(r.date).format("YYYY-MM-DD");
            dayMap.set(
              dayKey,
              (dayMap.get(dayKey) ?? 0) + getPmcSportValue(r, sportType),
            );
          }

          const series: Array<{ date: string; value: number }> = [];
          let cursor = dayjs(startKey).startOf("day");
          const endDay = dayjs(endKey).startOf("day");
          while (cursor.isSame(endDay) || cursor.isBefore(endDay, "day")) {
            const key = cursor.format("YYYY-MM-DD");
            series.push({ date: key, value: dayMap.get(key) ?? 0 });
            cursor = cursor.add(1, "day");
          }

          return series.slice(-Math.max(1, rangeDaysNumber));
        }
        const end = endDate.toISOString();
        const totalWeeks = Math.max(1, rangeDaysNumber);
        const summaryKey = getWeeklySummaryQueryKey(metricKey);

        const batchSize = 8;
        const batches = Math.max(1, Math.ceil(totalWeeks / batchSize));
        const merged = new Map<string, number>();

        for (let i = 0; i < batches; i++) {
          const batchEnd = dayjs(end)
            .subtract(i * batchSize, "week")
            .toISOString();
          const data =
            (await apiFetch<Array<{ time: string; value: number }>>(
              `/charts/summary/rows?key=${summaryKey}&mode=week&end=${batchEnd}&sportType=${sportType === ApiSportType.UNKNOWN ? "all" : sportType}`,
            )) ?? [];
          for (const r of data) {
            if (!r?.time) continue;
            if (!Number.isFinite(r.value)) continue;
            merged.set(r.time, r.value);
          }
        }

        return Array.from(merged.entries())
          .map(([date, value]) => ({ date, value }))
          .sort((a, b) => dayjs(a.date).valueOf() - dayjs(b.date).valueOf())
          .slice(-totalWeeks);
      }

      const data = await apiFetch<HistoryItem[]>(
        `/pmc/data?startDate=${startDate.format("YYYY-MM-DD")}&endDate=${endDate.format("YYYY-MM-DD")}`,
      );
      return (data ?? []).map((row) => {
        const match = /^(\d{4}-\d{2}-\d{2})(?:T|$)/.exec(String(row.date ?? ""));
        return match ? { ...row, date: match[1] } : row;
      });
    },
    {
      enabled,
      placeholderData: (previousData) => previousData,
      gcTime: 5 * 60 * 1000,
      refetchOnWindowFocus: false,
    },
  );
}

function MetricHistoryChartData({
  metricKey,
  enabled = true,
  ignoreZeroValues = false,
  defaultRangeDays,
  rangeDays: controlledRangeDays,
  onRangeDaysChange,
  allowedRangeDays,
  hideRangeTabs = false,
  showComparison = false,
  height,
  overview,
  title,
  accentColor,
  comparisonColor,
  titleIcon,
  appearance = "default",
  sportTypeOverride,
  fallbackCurrentValue,
  unit,
}: {
  metricKey: MetricKey;
  enabled?: boolean;
  ignoreZeroValues?: boolean;
  defaultRangeDays?: RangeDays;
  rangeDays?: RangeDays;
  onRangeDaysChange?: (rangeDays: RangeDays) => void;
  allowedRangeDays?: readonly RangeDays[];
  hideRangeTabs?: boolean;
  showComparison?: boolean;
  height?: string;
  overview?: boolean;
  title?: string;
  accentColor?: string;
  comparisonColor?: string;
  titleIcon?: React.ReactNode;
  appearance?: "default" | "soft" | "canvas";
  sportTypeOverride?: "all" | "RUN" | "CYCLING" | "SWIM";
  fallbackCurrentValue?: number | null;
  unit?: string;
}) {
  const [internalRangeDays, setInternalRangeDays] = React.useState<RangeDays>(
    defaultRangeDays ?? "7",
  );
  const rangeDays = controlledRangeDays ?? internalRangeDays;
  const setRangeDays = onRangeDaysChange ?? setInternalRangeDays;
  const config = METRIC_HISTORY_CONFIG[metricKey];
  const { dashboardFilters, systemUnit } = useStore();
  const selectedSportType = sportTypeOverride ?? dashboardFilters.selectedSportType;
  const sportType: ApiSportType =
    selectedSportType === "all"
      ? ApiSportType.UNKNOWN
      : (selectedSportType as unknown as ApiSportType);

  const rangeDaysNumber = Number(rangeDays);
  const today = dayjs().format("YYYY-MM-DD");
  const { startDate, endDate, comparisonStartDate, comparisonEndDate } =
    React.useMemo(
      () => metricHistoryWindows(metricKey, rangeDaysNumber, today),
      [metricKey, rangeDaysNumber, today],
    );

  const isFitnessMetric = isFitnessMetricKey(metricKey);

  const primary = useMetricHistoryData({
    metricKey,
    startDate,
    endDate,
    sportType,
    rangeDaysNumber,
    enabled,
    systemUnit,
  });
  const comparison = useMetricHistoryData({
    metricKey,
    startDate: comparisonStartDate,
    endDate: comparisonEndDate,
    sportType,
    rangeDaysNumber,
    enabled: enabled && showComparison,
    systemUnit,
  });

  const manual = useSimpleApiQuery(
    ["fitness-metric-manual-history", metricKey, sportType],
    async () => {
      if (!isFitnessMetric) return [];
      return await getUserFitnessMetricEffectiveHistory(
        getFitnessMetricType(metricKey),
        sportType,
      );
    },
    {
      enabled: enabled && isFitnessMetric,
      placeholderData: (previous) => previous,
      gcTime: 5 * 60 * 1000,
      refetchOnWindowFocus: false,
    },
  );

  const history = overview && primary.isPlaceholderData ? undefined : primary.data;
  const comparisonHistory = overview && comparison.isPlaceholderData ? undefined : comparison.data;
  const manualRows = overview && manual.isPlaceholderData ? undefined : manual.data;
  const isLoading = primary.isLoading || !!(overview && primary.isPlaceholderData);
  const { isFetching } = primary;
  const comparisonLoading = comparison.isLoading || !!(overview && comparison.isPlaceholderData);
  const comparisonFetching = comparison.isFetching;
  const manualRowsLoading = manual.isLoading || !!(overview && manual.isPlaceholderData);
  const effectiveFallbackHistory = React.useMemo<HistoryItem[] | undefined>(() => {
    if (history && history.length > 0) return history;
    if (isFitnessMetric && manualRows && manualRows.length > 0) {
      const startMs = startDate.valueOf();
      const endMs = endDate.valueOf();
      const normalized = manualRows
        .map((row) => {
          const rawVal = metricKey === "dPrime" ? row.value2 : row.value;
          if (typeof rawVal !== "number" || !Number.isFinite(rawVal) || rawVal <= 0) {
            return null;
          }
          return {
            date: row.recordedAt,
            ms: dayjs(row.recordedAt).valueOf(),
            value: normalizeThresholdHistoryValue({
              metricKey,
              value: rawVal,
              sportType,
              systemUnit,
            }),
          };
        })
        .filter((row): row is NonNullable<typeof row> => row !== null && Number.isFinite(row.ms))
        .sort((a, b) => a.ms - b.ms);

      const inWindow = normalized.filter((r) => r.ms >= startMs && r.ms <= endMs);
      if (inWindow.length > 0) {
        return inWindow.map((r) => ({ date: r.date, value: r.value }));
      }
      const latestPrior = [...normalized].reverse().find((r) => r.ms <= endMs);
      if (latestPrior) {
        return [{ date: latestPrior.date, value: latestPrior.value }];
      }
    }

    if (
      !isLoading &&
      !manualRowsLoading &&
      typeof fallbackCurrentValue === "number" &&
      Number.isFinite(fallbackCurrentValue) &&
      fallbackCurrentValue > 0
    ) {
      const val =
        metricKey === "tp" || metricKey === "cs" || metricKey === "aetPace"
          ? fallbackCurrentValue
          : normalizeThresholdHistoryValue({
              metricKey,
              value: fallbackCurrentValue,
              sportType,
              systemUnit,
            });
      return [{ date: endDate.format("YYYY-MM-DD"), value: val }];
    }
    return history;
  }, [
    endDate,
    fallbackCurrentValue,
    history,
    isFitnessMetric,
    isLoading,
    manualRows,
    manualRowsLoading,
    metricKey,
    sportType,
    startDate,
    systemUnit,
  ]);

  const isSynthesizedBaseline =
    (!history || history.length === 0) &&
    Boolean(effectiveFallbackHistory && effectiveFallbackHistory.length === 1);

  const displayHistory = React.useMemo(() => {
    const source = effectiveFallbackHistory;
    if (!source || !ignoreZeroValues) return source;
    return source.map((row) => {
      const raw = row[config.dataKey];
      if (typeof raw !== "number" || raw !== 0) return row;
      const cloned = { ...row } as HistoryItem;
      delete (cloned as unknown as Record<string, unknown>)[
        String(config.dataKey)
      ];
      return cloned;
    });
  }, [config.dataKey, effectiveFallbackHistory, ignoreZeroValues]);
  const displayComparisonHistory = React.useMemo(() => {
    if (!comparisonHistory || !ignoreZeroValues) return comparisonHistory;
    return comparisonHistory.map((row) => {
      const raw = row[config.dataKey];
      if (typeof raw !== "number" || raw !== 0) return row;
      const cloned = { ...row } as HistoryItem;
      delete (cloned as unknown as Record<string, unknown>)[
        String(config.dataKey)
      ];
      return cloned;
    });
  }, [comparisonHistory, config.dataKey, ignoreZeroValues]);
  const { data: vdotForecast } = useVdotForecast(
    enabled && metricKey === "vo2Max",
  );
  const vo2Activity = useSimpleApiQuery<HistoryItem[]>(
    [
      "metric-history-vo2-activity",
      startDate.format("YYYY-MM-DD"),
      endDate.format("YYYY-MM-DD"),
    ],
    async () => {
      if (metricKey !== "vo2Max") return [];
      const startDateParam = startDate.format("YYYY-MM-DD");
      const endDateParam = endDate.format("YYYY-MM-DD");
      const params = new URLSearchParams({
        startDate: startDateParam,
        endDate: endDateParam,
      });
      return (
        (await apiFetch<HistoryItem[]>(
          `/pmc/vo2max-activity-history?${params.toString()}`,
        )) ?? []
      );
    },
    {
      enabled: enabled && metricKey === "vo2Max",
      placeholderData: (previousData) => previousData,
      gcTime: 5 * 60 * 1000,
      refetchOnWindowFocus: false,
    },
  );
  const vo2ActivityHistory = overview && vo2Activity.isPlaceholderData ? undefined : vo2Activity.data;
  const displayVo2ActivityHistory = React.useMemo(() => {
    if (!vo2ActivityHistory || !ignoreZeroValues) return vo2ActivityHistory;
    return vo2ActivityHistory.map((row) => {
      if (typeof row.value !== "number" || row.value !== 0) return row;
      const cloned = { ...row };
      delete (cloned as Record<string, unknown>).value;
      return cloned;
    });
  }, [ignoreZeroValues, vo2ActivityHistory]);

  const manualSegments = React.useMemo(() => {
    if (!isFitnessMetric || metricKey === "dPrime") return undefined;
    const onlyManual = manualRows
      ?.filter((row) => row.source === "MANUAL")
      .map((row) => ({
        ...row,
        value: normalizeThresholdHistoryValue({
          metricKey,
          value: row.value,
          sportType,
          systemUnit,
        }),
      }));
    return buildManualMetricSegments({
      endDate,
      manualRows: onlyManual,
      startDate,
    });
  }, [endDate, isFitnessMetric, manualRows, metricKey, sportType, startDate, systemUnit]);

  const dataValues =
    displayHistory
      ?.map((h) => h[config.dataKey] as number)
      .filter((v) => typeof v === "number") ?? [];
  const manualValues = manualSegments?.map((s) => s.value) ?? [];
  const comparisonValues =
    displayComparisonHistory
      ?.map((h) => h[config.dataKey] as number)
      .filter((v) => typeof v === "number") ?? [];
  const vo2ActivityValues =
    metricKey === "vo2Max"
      ? (displayVo2ActivityHistory
          ?.map((h) => h[config.dataKey] as number)
          .filter((v) => typeof v === "number") ?? [])
      : [];
  const allValues = [
    ...dataValues,
    ...comparisonValues,
    ...manualValues,
    ...vo2ActivityValues,
  ].filter((v) => Number.isFinite(v));
  const dataMax = allValues.length > 0 ? Math.max(...allValues) : 0;
  const dataMin = allValues.length > 0 ? Math.min(...allValues) : 0;
  const combinedLoading =
    isLoading ||
    (isFitnessMetric && manualRowsLoading && !displayHistory?.length) ||
    (showComparison && comparisonLoading);
  const combinedRefetching =
    isFetching || (showComparison && comparisonFetching);

  if (overview) {
    const reads = [
      primary,
      ...(showComparison ? [comparison] : []),
      ...(isFitnessMetric && !history?.length ? [manual] : []),
      ...(metricKey === "vo2Max" ? [vo2Activity] : []),
    ];
    const retry = chartRetryAction(reads);
    // A current value can seed a successful empty series, but cannot stand
    // in for a failed read of the selected history window.
    if (retry) {
      return (
        <div className="rounded-surface bg-surface px-2 pt-3 pb-2">
          <ChartRetry role="alert" className={height} {...retry} />
        </div>
      );
    }
  }
  return (
    <MetricHistoryChartView
      metricKey={metricKey}
      forecast={vdotForecast?.status === "READY" ? vdotForecast : undefined}
      history={displayHistory}
      comparisonHistory={displayComparisonHistory}
      periodStart={startDate.toISOString()}
      comparisonPeriodStart={comparisonStartDate.toISOString()}
      isLoading={combinedLoading}
      isRefetching={combinedRefetching}
      rangeDays={rangeDays}
      onRangeDaysChange={setRangeDays}
      allowedRangeDays={allowedRangeDays}
      hideRangeTabs={hideRangeTabs}
      showComparison={showComparison}
      color={config.color}
      dataKey={config.dataKey}
      dataMax={dataMax}
      dataMin={dataMin}
      manualSegments={manualSegments}
      vo2ActivityPoints={
        metricKey === "vo2Max" ? displayVo2ActivityHistory : undefined
      }
      height={height}
      title={title}
      accentColor={accentColor}
      comparisonColor={comparisonColor}
      titleIcon={titleIcon}
      appearance={appearance}
      isSynthesizedBaseline={isSynthesizedBaseline}
      unit={unit}
      sportType={selectedSportType}
    />
  );
}

export function MetricHistoryChartByKey({
  metricKey,
  enabled,
  ignoreZeroValues,
  defaultRangeDays,
  rangeDays,
  onRangeDaysChange,
  allowedRangeDays,
  hideRangeTabs,
  showComparison,
  height,
  overview,
  title,
  accentColor,
  comparisonColor,
  titleIcon,
  appearance = "default",
  sportTypeOverride,
  fallbackCurrentValue,
  unit,
}: {
  metricKey: MetricKey;
  enabled?: boolean;
  ignoreZeroValues?: boolean;
  defaultRangeDays?: RangeDays;
  rangeDays?: RangeDays;
  onRangeDaysChange?: (rangeDays: RangeDays) => void;
  allowedRangeDays?: readonly RangeDays[];
  hideRangeTabs?: boolean;
  showComparison?: boolean;
  height?: string;
  overview?: boolean;
  title?: string;
  accentColor?: string;
  comparisonColor?: string;
  titleIcon?: React.ReactNode;
  appearance?: "default" | "soft" | "canvas";
  sportTypeOverride?: "all" | "RUN" | "CYCLING" | "SWIM";
  fallbackCurrentValue?: number | null;
  unit?: string;
}) {
  return (
    <MetricHistoryChartData
      overview={overview}
      metricKey={metricKey}
      enabled={enabled}
      ignoreZeroValues={ignoreZeroValues}
      defaultRangeDays={defaultRangeDays}
      rangeDays={rangeDays}
      onRangeDaysChange={onRangeDaysChange}
      allowedRangeDays={allowedRangeDays}
      hideRangeTabs={hideRangeTabs}
      showComparison={showComparison}
      height={height}
      title={title}
      accentColor={accentColor}
      comparisonColor={comparisonColor}
      titleIcon={titleIcon}
      appearance={appearance}
      sportTypeOverride={sportTypeOverride}
      fallbackCurrentValue={fallbackCurrentValue}
      unit={unit}
    />
  );
}

export type {
  HistoryItem,
  MetricKey,
  RangeDays,
} from "./metric-history-chart-types";
