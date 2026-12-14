"use client";

import React, { useMemo } from "react";
import dayjs from "dayjs";
import { useLocale, useTranslations } from "next-intl";
import { getLocalIanaTimezone, useChartSummaryRows } from "@/api/charts";
import { useStore } from "@/lib/store";
import ChartContainer from "@/components/ChartContainer";
import { useChartPalette } from "@/hooks/useChartPalette";
import { cn } from "@/lib/utils";
import {
  MetricHistoryChartByKey,
  RangeDays,
} from "../FitnessStatus/MetricHistoryChart";
import { MetricHistoryRangeTabs } from "../FitnessStatus/MetricHistoryRangeTabs";
import type { DashboardOverviewMetricKey } from "@/hooks/useDashboardOverviewConfig";
import {
  type OverviewSummaryKey,
  asMetricHistoryKey,
  isOverviewSummaryKey,
} from "./overview-model";
import {
  ChartSkeleton,
  SmoothChartFrame,
  useRetainedData,
} from "@/components/charts/ChartSkeleton";
import {
  SummaryMetricComparisonChart,
  formatDeltaBadge,
  formatMetricDisplay,
} from "./SummaryMetricComparisonChart";
import {
  normalizeSummaryPointValue,
  summarizeComparisonSeries,
} from "./summary-comparison-model";

type EnduranceSport = "RUN" | "CYCLING" | "SWIM";

const SPEED_SPORT_OPTIONS: ReadonlyArray<{
  id: EnduranceSport;
  zh: string;
  en: string;
}> = [
  { id: "RUN", zh: "跑步", en: "Run" },
  { id: "CYCLING", zh: "骑行", en: "Cycling" },
  { id: "SWIM", zh: "游泳", en: "Swim" },
];

export function SummaryMetricChart({
  metricKey,
  height = "h-[260px] md:h-[290px]",
  title,
  accentColor,
  comparisonColor,
  titleIcon,
  defaultRangeDays = "7",
  appearance = "default",
  sportTypeOverride,
  fallbackSportType = "RUN",
}: {
  metricKey: OverviewSummaryKey;
  height?: string;
  title?: string;
  accentColor?: string;
  comparisonColor?: string;
  titleIcon?: React.ReactNode;
  defaultRangeDays?: RangeDays;
  appearance?: "default" | "soft" | "canvas";
  sportTypeOverride?: "all" | "RUN" | "CYCLING" | "SWIM";
  fallbackSportType?: EnduranceSport;
}) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const t = useTranslations("dashboard");
  const tError = useTranslations("ErrorBoundary");
  const { dashboardFilters, systemUnit } = useStore();
  const rawSelectedSportType = (sportTypeOverride ??
    dashboardFilters.selectedSportType) as typeof dashboardFilters.selectedSportType;
  const needsSpeedSportFallback =
    metricKey === "speed" && rawSelectedSportType === "all";
  const [legacySpeedSport, setLegacySpeedSport] =
    React.useState<EnduranceSport>(fallbackSportType);
  React.useEffect(() => {
    setLegacySpeedSport(fallbackSportType);
  }, [fallbackSportType]);
  const selectedSportType = (
    needsSpeedSportFallback ? legacySpeedSport : rawSelectedSportType
  ) as typeof dashboardFilters.selectedSportType;
  const [rangeDays, setRangeDays] = React.useState<RangeDays>(defaultRangeDays);
  const rangeDaysNumber = Number(rangeDays);

  const timezone = React.useMemo(() => getLocalIanaTimezone(), []);
  const currentEndDate = dayjs().format("YYYY-MM-DD");
  const previousEndDate = React.useMemo(
    () =>
      dayjs(currentEndDate)
        .subtract(rangeDaysNumber, "day")
        .format("YYYY-MM-DD"),
    [currentEndDate, rangeDaysNumber],
  );

  const {
    data: currentData,
    isLoading: currentLoading,
    isError: currentError,
    refetch: refetchCurrent,
  } = useChartSummaryRows(metricKey, {
    mode: "day",
    endDate: currentEndDate,
    timezone,
    days: rangeDaysNumber,
    sportType: selectedSportType,
  });

  const {
    data: previousData,
    isLoading: previousLoading,
    isError: previousError,
    refetch: refetchPrevious,
  } = useChartSummaryRows(metricKey, {
    mode: "day",
    endDate: previousEndDate,
    timezone,
    days: rangeDaysNumber,
    sportType: selectedSportType,
  });

  const { getMetricColor, getMetricComparisonColor } = useChartPalette();
  const isLoading = currentLoading || previousLoading;
  const hasAnyError = currentError || previousError;
  const isInitialError =
    !isLoading &&
    ((currentError && !currentData) ||
      (previousError && !previousData && !currentData));
  const retryAll = React.useCallback(() => {
    void Promise.allSettled([refetchCurrent(), refetchPrevious()]);
  }, [refetchCurrent, refetchPrevious]);
  const rangeControl = (
    <MetricHistoryRangeTabs
      allowedRangeDays={["7", "14", "30"]}
      disabled={false}
      onValueChange={setRangeDays}
      rangeDays={rangeDays}
      rangeLabel={(days) => `${days}${t("fitnessStatus.restDays.unit")}`}
    />
  );

  const mergedData = useMemo(() => {
    if (!currentData && !previousData) return [];
    const toDayKey = (time: string) => {
      const match = /^(\d{4}-\d{2}-\d{2})(?:T|$)/.exec(time);
      return match ? match[1] : dayjs(time).format("YYYY-MM-DD");
    };
    const currentByDay = new Map(
      currentData?.map((row) => [toDayKey(row.time), row.value]),
    );
    const previousByDay = new Map(
      previousData?.map((row) => [toDayKey(row.time), row.value]),
    );
    const currentStart = dayjs(currentEndDate)
      .subtract(rangeDaysNumber - 1, "day")
      .startOf("day");
    const previousStart = currentStart.subtract(rangeDaysNumber, "day");
    return Array.from({ length: rangeDaysNumber }, (_, index) => {
      const currentDay = currentStart.add(index, "day");
      const previousDay = previousStart.add(index, "day");
      const currentValue = currentByDay.get(currentDay.format("YYYY-MM-DD"));
      const previousValue = previousByDay.get(previousDay.format("YYYY-MM-DD"));
      return {
        time: currentDay.format("YYYY-MM-DD"),
        previousTime: previousDay.format("YYYY-MM-DD"),
        current: normalizeSummaryPointValue(metricKey, currentValue),
        previous: normalizeSummaryPointValue(metricKey, previousValue),
      };
    });
  }, [currentData, currentEndDate, metricKey, previousData, rangeDaysNumber]);
  const rawHasData = mergedData.some(
    (row) => row.current != null || row.previous != null,
  );
  const retainedMergedData = useRetainedData(mergedData, isLoading && !rawHasData);
  const displayData =
    isLoading && retainedMergedData.length > 0 ? retainedMergedData : mergedData;
  const hasDisplayData = displayData.some(
    (row) => row.current != null || row.previous != null,
  );
  const isInitialLoading = isLoading && !hasDisplayData;
  const isRefetching = isLoading && hasDisplayData;
  const loadingVariant =
    metricKey === "distance" ||
    metricKey === "duration" ||
    metricKey === "count" ||
    metricKey === "climb" ||
    metricKey === "calories"
      ? "bar"
      : "area";

  const sportFallbackControl = needsSpeedSportFallback ? (
    <div
      className="inline-flex shrink-0 items-center rounded-control bg-muted p-1 text-caption"
      role="group"
      aria-label={zh ? "选择运动" : "Select sport"}
    >
      {SPEED_SPORT_OPTIONS.map((option) => (
        <button
          key={option.id}
          type="button"
          onClick={() => setLegacySpeedSport(option.id)}
          className={cn(
            "rounded-control px-2 py-1 transition-all",
            legacySpeedSport === option.id
              ? "bg-background font-medium text-foreground shadow-xs dark:bg-foreground/15"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {zh ? option.zh : option.en}
        </button>
      ))}
    </div>
  ) : null;

  const currentSummary = useMemo(
    () =>
      summarizeComparisonSeries(
        metricKey,
        displayData.map((point) => point.current),
      ),
    [displayData, metricKey],
  );
  const previousSummary = useMemo(
    () =>
      summarizeComparisonSeries(
        metricKey,
        displayData.map((point) => point.previous),
      ),
    [displayData, metricKey],
  );
  const currentFormatted =
    currentSummary == null
      ? null
      : formatMetricDisplay(
          metricKey,
          currentSummary,
          systemUnit,
          selectedSportType,
        );
  const previousFormatted =
    previousSummary == null
      ? null
      : formatMetricDisplay(
          metricKey,
          previousSummary,
          systemUnit,
          selectedSportType,
        );
  const deltaBadge = formatDeltaBadge(
    metricKey,
    currentSummary,
    previousSummary,
    systemUnit,
    selectedSportType,
  );

  if (appearance === "canvas") {
    return (
      <div
        className="flex min-h-0 flex-col gap-5"
        data-testid={`summary-metric-panel-${metricKey}`}
        data-appearance="canvas"
      >
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div
            className={cn(
              "flex flex-wrap items-baseline gap-2 transition-opacity duration-200",
              isRefetching ? "opacity-60" : "opacity-100",
            )}
          >
            {isInitialLoading ? (
              <div className="flex motion-safe:animate-pulse items-baseline gap-2">
                <div className="h-8 w-24 rounded-md bg-foreground/[0.08]" />
                <div className="h-4 w-8 rounded-full bg-foreground/[0.06]" />
              </div>
            ) : (
              <>
                <p
                  className="text-3xl font-semibold leading-none tabular-nums text-foreground"
                  data-testid="summary-metric-primary-value"
                >
                  {currentFormatted?.value ?? "—"}
                </p>
                {currentFormatted?.unit ? (
                  <span className="text-sm font-normal text-muted-foreground">
                    {currentFormatted.unit}
                  </span>
                ) : null}
                {deltaBadge ? (
                  <span
                    data-testid="summary-metric-delta"
                    className="text-xs font-medium tabular-nums text-muted-foreground"
                  >
                    {deltaBadge.text}
                  </span>
                ) : null}
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {sportFallbackControl}
            {rangeControl}
          </div>
        </header>

        <div className="relative overflow-hidden rounded-surface bg-surface px-3 pt-3 pb-2">
          {previousFormatted && !isInitialLoading ? (
            <div
              data-testid="summary-metric-comparison-value"
              className={cn(
                "mb-1 flex items-center justify-end gap-2 text-caption text-muted-foreground transition-opacity duration-200",
                isRefetching ? "opacity-60" : "opacity-100",
              )}
            >
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-foreground/25"
              />
              <span>{t("comparison")}</span>
              <span className="font-medium tabular-nums text-foreground/80">
                {previousFormatted.value}
                {previousFormatted.unit ? ` ${previousFormatted.unit}` : ""}
              </span>
            </div>
          ) : null}
          <div className={cn("relative w-full", height)}>
            <SmoothChartFrame
              isInitialLoading={isInitialLoading}
              isRefetching={isRefetching}
              isEmpty={isInitialError || (!isLoading && !hasDisplayData)}
              skeleton={
                <ChartSkeleton
                  variant={loadingVariant}
                  className="px-1 pt-2 pb-1"
                />
              }
              empty={
                isInitialError ? (
                  <div
                    role="alert"
                    className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground"
                  >
                    <span>{tError("loadFailed")}</span>
                    <button
                      type="button"
                      onClick={retryAll}
                      className="rounded-control bg-muted px-3 py-1 text-caption font-medium text-foreground transition-colors hover:bg-secondary"
                    >
                      {tError("retry")}
                    </button>
                  </div>
                ) : (
                  <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                    {t("noData")}
                  </div>
                )
              }
            >
              <SummaryMetricComparisonChart
                data={displayData}
                metricKey={metricKey}
                sportType={selectedSportType}
                primaryColor={accentColor ?? getMetricColor(metricKey)}
                comparisonColor={
                  comparisonColor ?? getMetricComparisonColor(metricKey)
                }
                hideHeader
              />
            </SmoothChartFrame>
          </div>
        </div>
      </div>
    );
  }

  return (
    <ChartContainer
      accentColor={accentColor}
      isLoading={isRefetching}
      loadingVariant={loadingVariant}
      height={height}
      title={title}
      titleIcon={titleIcon}
      appearance={appearance}
      infoContent={
        sportFallbackControl ? (
          <div className="flex items-center gap-1">
            {sportFallbackControl}
            {rangeControl}
          </div>
        ) : (
          rangeControl
        )
      }
    >
      <SmoothChartFrame
        isInitialLoading={isInitialLoading}
        isRefetching={isRefetching}
        isEmpty={isInitialError || (!isLoading && !hasDisplayData)}
        skeleton={<ChartSkeleton variant={loadingVariant} className="px-1 pt-2 pb-1" />}
        empty={
          isInitialError || hasAnyError ? (
            <div
              role="alert"
              className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground"
            >
              <span>{tError("loadFailed")}</span>
              <button
                type="button"
                onClick={retryAll}
                className="rounded-control bg-muted px-3 py-1 text-caption font-medium text-foreground transition-colors hover:bg-secondary"
              >
                {tError("retry")}
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
              {t("noData")}
            </div>
          )
        }
      >
        <SummaryMetricComparisonChart
          data={displayData}
          metricKey={metricKey}
          sportType={selectedSportType}
          primaryColor={accentColor ?? getMetricColor(metricKey)}
          comparisonColor={comparisonColor ?? getMetricComparisonColor(metricKey)}
        />
      </SmoothChartFrame>
    </ChartContainer>
  );
}

/**
 * 概览指标图表
 * @param metricKey 指标键
 * @param height 高度
 * @param title 标题
 * @param accentColor 主色调
 * @param comparisonColor 对比色调
 * @param titleIcon 标题图标
 * @param defaultRangeDays 默认范围天数
 */
export function OverviewMetricChart({
  metricKey,
  height = "h-[260px] md:h-[290px]",
  title,
  accentColor,
  comparisonColor,
  titleIcon,
  defaultRangeDays = "7",
  appearance = "default",
}: {
  metricKey: DashboardOverviewMetricKey;
  height?: string;
  title?: string;
  accentColor?: string;
  comparisonColor?: string;
  titleIcon?: React.ReactNode;
  defaultRangeDays?: RangeDays;
  appearance?: "default" | "soft";
}) {
  const t = useTranslations("dashboard");
  // 判断是否是概览指标
  if (isOverviewSummaryKey(metricKey)) {
    return (
      <SummaryMetricChart
        metricKey={metricKey}
        height={height}
        title={title}
        accentColor={accentColor}
        comparisonColor={comparisonColor}
        titleIcon={titleIcon}
        defaultRangeDays={defaultRangeDays}
        appearance={appearance}
      />
    );
  }
  // 转换为历史指标键
  const historyKey = asMetricHistoryKey(metricKey);
  if (!historyKey) {
    return (
      <ChartContainer
        accentColor={accentColor}
        isLoading={false}
        height={height}
        title={title}
        titleIcon={titleIcon}
        appearance={appearance}
      >
        <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
          {t("noData")}
        </div>
      </ChartContainer>
    );
  }
  return (
    <MetricHistoryChartByKey
      metricKey={historyKey}
      ignoreZeroValues
      defaultRangeDays={defaultRangeDays}
      allowedRangeDays={["7", "14", "30"]}
      showComparison
      height={height}
      title={title}
      accentColor={accentColor}
      comparisonColor={comparisonColor}
      titleIcon={titleIcon}
      appearance={appearance}
    />
  );
}

export function PreviewChart({
  metricKey,
}: {
  metricKey: DashboardOverviewMetricKey;
}) {
  const t = useTranslations("dashboard");
  if (isOverviewSummaryKey(metricKey)) {
    return (
      <SummaryMetricChart
        metricKey={metricKey}
        height="h-[200px]"
        defaultRangeDays="7"
      />
    );
  }
  const historyKey = asMetricHistoryKey(metricKey);
  if (!historyKey) {
    return (
      <ChartContainer isLoading={false} height="h-[200px]">
        <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
          {t("noData")}
        </div>
      </ChartContainer>
    );
  }
  return (
    <MetricHistoryChartByKey
      metricKey={historyKey}
      ignoreZeroValues
      defaultRangeDays="7"
      allowedRangeDays={["7", "14", "30"]}
      showComparison
      height="h-[200px]"
    />
  );
}
