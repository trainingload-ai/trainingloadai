"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dayjs from "dayjs";
import { useLocale, useTranslations } from "next-intl";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Button } from "@/components/ui/button";
import { isCalendarDate } from "@shared/plan-calendar";
import { SimpleUplotChart } from "@/components/charts/uplot/SimpleUplotChart";
import { useStore, type SportType } from "@/lib/store";
import type { Time } from "@/components/DateSelector/types";
import type { HomeWidgetSportFilter } from "@shared/home-workbench";
import { usePMCData } from "@/api/usePMC";
import {
  usePowerDurationCurve,
  usePowerMmpHistory,
} from "@/api/use-power";
import { usePaceDistanceCurve } from "@/api/use-pace";
import { useHeartRateDurationCurve } from "@/api/use-heart-rate";
import { useUserProfile } from "@/hooks/useUserProfile";
import { useChartPalette } from "@/hooks/useChartPalette";
import { MinimalTooltipCard } from "@/components/metric-cards/MetricCardShell";
import { PurePmcDualPanelChart } from "@/components/metric-cards/PurePmcDualPanelChart";
import { PureCurveProfileChart } from "@/components/metric-cards/PureCurveProfileChart";
import {
  formatMetricValue,
  getMetricDisplayName,
  getMetricDisplayUnit,
} from "@/lib/metric-display";
import type { PmcDualPanelPoint } from "./pmc-dual-panel-model";
import {
  ChartSkeleton,
  SmoothChartFrame,
  useRetainedData,
  type ChartSkeletonVariant,
} from "@/components/charts/ChartSkeleton";
import { cn } from "@/lib/utils";

type AnalyticsRange = "30d" | "90d" | "ytd";

export type PmcRange = "7d" | "14d" | "30d";

export const DEFAULT_PMC_RANGE: PmcRange = "30d";

type DeepAnalyticsRangeLabelKey =
  | "range7d"
  | "range14d"
  | "range30d"
  | "range90d"
  | "rangeYtd";

type RangeOption<T extends string> = {
  readonly id: T;
  readonly labelKey: DeepAnalyticsRangeLabelKey;
};

const RANGE_OPTIONS: ReadonlyArray<RangeOption<AnalyticsRange>> = [
  { id: "30d", labelKey: "range30d" },
  { id: "90d", labelKey: "range90d" },
  { id: "ytd", labelKey: "rangeYtd" },
];

export const PMC_RANGE_OPTIONS: ReadonlyArray<RangeOption<PmcRange>> = [
  { id: "7d", labelKey: "range7d" },
  { id: "14d", labelKey: "range14d" },
  { id: "30d", labelKey: "range30d" },
];

export function normalizePmcRange(
  raw: unknown,
  fallback: PmcRange = DEFAULT_PMC_RANGE,
): PmcRange {
  if (raw === "7d" || raw === "14d" || raw === "30d") {
    return raw;
  }
  return fallback;
}

export function inferPmcRangeFromDates(
  from: string | undefined,
  to: string | undefined,
  fallback: PmcRange = DEFAULT_PMC_RANGE,
): PmcRange {
  if (!from || !to || !isCalendarDate(from) || !isCalendarDate(to) || from > to) {
    return fallback;
  }
  const span = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  if (!Number.isFinite(span)) return fallback;
  if (span <= 7) return "7d";
  if (span <= 14) return "14d";
  return "30d";
}

export function buildPmcDateWindow(
  range: PmcRange,
  today: string,
  customRange?: { from: string; to: string } | null,
): { startDate: string; endDate: string } {
  if (customRange) {
    return {
      startDate: customRange.from,
      endDate: customRange.to,
    };
  }
  const safeRange = normalizePmcRange(range);
  const days = safeRange === "7d" ? 7 : safeRange === "14d" ? 14 : 30;
  const end = dayjs(today);
  return {
    startDate: end.subtract(days - 1, "day").format("YYYY-MM-DD"),
    endDate: today,
  };
}

export function extractPmcCalendarDateKey(raw: string | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const match = /^(\d{4}-\d{2}-\d{2})(?:T|$)/.exec(raw.trim());
  if (match) return match[1];
  const parsed = dayjs(raw);
  return parsed.isValid() ? parsed.format("YYYY-MM-DD") : null;
}

export function mapPmcDualPanelRows(
  rows:
    | ReadonlyArray<{
        date: string;
        fitness?: number | null;
        fatigue?: number | null;
        form?: number | null;
        value?: number | null;
      }>
    | undefined,
): PmcDualPanelPoint[] {
  const result: PmcDualPanelPoint[] = [];
  for (const row of rows ?? []) {
    const fullDate = extractPmcCalendarDateKey(row.date);
    if (!fullDate) continue;
    result.push({
      date: `${fullDate.slice(5, 7)}/${fullDate.slice(8, 10)}`,
      fullDate,
      ctl: Number(row.fitness?.toFixed(1) ?? 0),
      atl: Number(row.fatigue?.toFixed(1) ?? 0),
      tsb: Number(row.form?.toFixed(1) ?? 0),
      tss: Math.round(row.value ?? 0),
    });
  }
  return result;
}

export function mapMaxPowerHistoryPoints(
  data:
    | ReadonlyArray<{
        time?: string;
        bucketStart?: string;
        date?: string;
        value?: number | null;
        maxPower?: number | null;
      }>
    | undefined,
): Array<{ dateKey: string; label: string; watts: number }> {
  const points: Array<{ dateKey: string; label: string; watts: number }> = [];
  for (const item of data ?? []) {
    const rawDate = item.time ?? item.bucketStart ?? item.date;
    const dateKey = extractPmcCalendarDateKey(rawDate);
    if (!dateKey) continue;
    const watts = Math.round(Number(item.value ?? item.maxPower ?? 0));
    if (!Number.isFinite(watts) || watts <= 0) continue;
    points.push({
      dateKey,
      label: `${dateKey.slice(5, 7)}/${dateKey.slice(8, 10)}`,
      watts,
    });
  }
  return points;
}

export function convertPaceCurveSeconds(
  metricSeconds: number,
  sport: SportType,
  systemUnit: "metric" | "imperial",
): { paceSec: number; unit: string } {
  const isSwim = sport === "SWIM";
  const factor =
    systemUnit === "imperial" ? (isSwim ? 0.9144 : 1.609344) : 1;
  const unit = isSwim
    ? systemUnit === "imperial"
      ? "/100yd"
      : "/100m"
    : systemUnit === "imperial"
      ? "/mi"
      : "/km";
  return {
    paceSec: Math.round(metricSeconds * factor),
    unit,
  };
}

function buildTimeForRange(
  range: AnalyticsRange,
  customRange?: { from: string; to: string } | null,
): Time {
  if (customRange) {
    return {
      mode: "range",
      startDate: dayjs(customRange.from).startOf("day").toISOString(),
      endDate: dayjs(customRange.to).endOf("day").toISOString(),
    };
  }
  const end = dayjs().endOf("day");
  if (range === "ytd") {
    // HOME-03: Cap YTD at today so Web and Mobile query identical windows.
    return {
      mode: "range",
      startDate: end.startOf("year").toISOString(),
      endDate: end.toISOString(),
    };
  }
  const days = range === "90d" ? 90 : 30;
  return {
    mode: "range",
    startDate: end.subtract(days - 1, "day").startOf("day").toISOString(),
    endDate: end.toISOString(),
  };
}

function inferAnalyticsRangeFromDates(
  from: string | undefined,
  to: string | undefined,
  fallback: AnalyticsRange,
): AnalyticsRange {
  if (!from || !to || !isCalendarDate(from) || !isCalendarDate(to) || from > to) {
    return fallback;
  }
  const span = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  if (!Number.isFinite(span)) return fallback;
  if (span <= 45) return "30d";
  if (span <= 120) return "90d";
  return "ytd";
}

function useAnalyticsDateRange(
  defaultRange: AnalyticsRange,
  initialFrom?: string,
  initialTo?: string,
) {
  const validCustom = useMemo(
    () =>
      initialFrom &&
      initialTo &&
      isCalendarDate(initialFrom) &&
      isCalendarDate(initialTo) &&
      initialFrom <= initialTo
        ? { from: initialFrom, to: initialTo }
        : null,
    [initialFrom, initialTo],
  );
  const [range, setRangeState] = useState<AnalyticsRange>(() =>
    inferAnalyticsRangeFromDates(initialFrom, initialTo, defaultRange),
  );
  const [customRange, setCustomRange] = useState<{
    from: string;
    to: string;
  } | null>(validCustom);
  const prevKeyRef = useRef(`${initialFrom ?? ""}|${initialTo ?? ""}`);

  useEffect(() => {
    const nextKey = `${initialFrom ?? ""}|${initialTo ?? ""}`;
    if (prevKeyRef.current !== nextKey) {
      prevKeyRef.current = nextKey;
      setCustomRange(validCustom);
      setRangeState(
        inferAnalyticsRangeFromDates(initialFrom, initialTo, defaultRange),
      );
    }
  }, [defaultRange, initialFrom, initialTo, validCustom]);

  const setRange = (next: AnalyticsRange) => {
    setCustomRange(null);
    setRangeState(next);
  };

  return {
    range,
    setRange,
    customRange,
    customRangeLabel: customRange
      ? `${customRange.from} – ${customRange.to}`
      : undefined,
  };
}

function usePmcDateRange(
  initialRange?: string,
  initialFrom?: string,
  initialTo?: string,
) {
  const fallbackRange = normalizePmcRange(initialRange, DEFAULT_PMC_RANGE);
  const validCustom = useMemo(
    () =>
      initialFrom &&
      initialTo &&
      isCalendarDate(initialFrom) &&
      isCalendarDate(initialTo) &&
      initialFrom <= initialTo
        ? { from: initialFrom, to: initialTo }
        : null,
    [initialFrom, initialTo],
  );
  const resolveInitialRange = () =>
    validCustom
      ? inferPmcRangeFromDates(validCustom.from, validCustom.to, fallbackRange)
      : fallbackRange;

  const [range, setRangeState] = useState<PmcRange>(resolveInitialRange);
  const [customRange, setCustomRange] = useState<{
    from: string;
    to: string;
  } | null>(validCustom);
  const prevKeyRef = useRef(
    `${initialRange ?? ""}|${initialFrom ?? ""}|${initialTo ?? ""}`,
  );

  useEffect(() => {
    const nextKey = `${initialRange ?? ""}|${initialFrom ?? ""}|${initialTo ?? ""}`;
    if (prevKeyRef.current !== nextKey) {
      prevKeyRef.current = nextKey;
      setCustomRange(validCustom);
      setRangeState(
        validCustom
          ? inferPmcRangeFromDates(
              validCustom.from,
              validCustom.to,
              fallbackRange,
            )
          : fallbackRange,
      );
    }
  }, [fallbackRange, initialFrom, initialRange, initialTo, validCustom]);

  const setRange = (next: PmcRange) => {
    setCustomRange(null);
    setRangeState(normalizePmcRange(next, DEFAULT_PMC_RANGE));
  };

  return {
    range,
    setRange,
    customRange,
    customRangeLabel: customRange
      ? `${customRange.from} – ${customRange.to}`
      : undefined,
  };
}

function formatPaceSec(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "--";
  const rounded = Math.round(sec);
  const mins = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return `${mins}:${rem < 10 ? "0" : ""}${rem}`;
}

function RangePills<T extends string>({
  value,
  onChange,
  options = RANGE_OPTIONS as ReadonlyArray<RangeOption<T>>,
}: {
  value: T;
  onChange: (next: T) => void;
  options?: ReadonlyArray<RangeOption<T>>;
}) {
  const t = useTranslations("V2HomePage.deepAnalytics");
  return (
    <div className="inline-flex shrink-0 items-center rounded-control bg-muted p-1 text-caption">
      {options.map((opt) => (
        <button
          key={opt.id}
          type="button"
          aria-pressed={value === opt.id}
          onClick={() => onChange(opt.id)}
          className={cn(
            "rounded-control px-2 py-1 transition-all",
            value === opt.id
              ? "bg-card font-medium text-foreground shadow-card"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {t(opt.labelKey)}
        </button>
      ))}
    </div>
  );
}

interface SummaryItem {
  label: string;
  value: string;
  dotColor?: string;
}

function AnalyticsCardShell<T extends string = AnalyticsRange>({
  title,
  range,
  onRangeChange,
  rangeOptions,
  customRangeLabel,
  highlighted,
  onDismissFocus,
  summaryItems,
  isLoading,
  isEmpty,
  isError = false,
  onRetry,
  hasLoadedOnce = false,
  skeletonVariant = "area",
  skeletonSummaryCount = 3,
  containerHeightClassName = "h-[288px]",
  children,
}: {
  title: string;
  range: T;
  onRangeChange: (next: T) => void;
  rangeOptions?: ReadonlyArray<RangeOption<T>>;
  customRangeLabel?: string;
  highlighted?: boolean;
  onDismissFocus?: () => void;
  zh: boolean;
  summaryItems?: SummaryItem[];
  isLoading?: boolean;
  isEmpty?: boolean;
  isError?: boolean;
  onRetry?: () => void;
  hasLoadedOnce?: boolean;
  skeletonVariant?: Extract<ChartSkeletonVariant, "area" | "bar">;
  skeletonSummaryCount?: number;
  containerHeightClassName?: string;
  children: React.ReactNode;
}) {
  const t = useTranslations("V2HomePage.deepAnalytics");
  const tError = useTranslations("ErrorBoundary");
  const isInitialLoading = Boolean(isLoading) && !hasLoadedOnce;
  const isInitialError = Boolean(isError) && !hasLoadedOnce;
  const isRefetching = Boolean(isLoading) && hasLoadedOnce;

  return (
    <div
      data-deep-link-focused={highlighted ? "true" : undefined}
      data-deep-link-range={customRangeLabel ?? undefined}
      className={cn(
        "flex flex-col rounded-card bg-card p-3 shadow-card",
        highlighted && "ring-2 ring-inset ring-ring",
        containerHeightClassName,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 truncate text-body font-semibold tracking-tight text-foreground">
            {title}
          </span>
          {customRangeLabel ? (
            <span className="shrink-0 rounded-badge bg-muted px-2 py-1 text-caption tabular-nums text-muted-foreground">
              {customRangeLabel}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <RangePills
            value={range}
            onChange={onRangeChange}
            options={rangeOptions}
          />
          {onDismissFocus ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-compact"
              aria-label={t("closeFocusedView")}
              onClick={onDismissFocus}
            >
              <HugeIcon icon={Cancel01Icon} className="size-3.5" aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      </div>

      {!isInitialLoading && summaryItems && summaryItems.length > 0 ? (
        <div
          className={cn(
            "mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 transition-opacity duration-200",
            isRefetching ? "opacity-60" : "opacity-100",
          )}
        >
          {summaryItems.map((item) => (
            <div key={item.label} className="flex items-center gap-2">
              {item.dotColor ? (
                <span
                  className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: item.dotColor }}
                />
              ) : null}
              <span className="text-caption text-muted-foreground">
                {item.label}
              </span>
              <span className="text-caption font-semibold tabular-nums text-foreground">
                {item.value}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      <div className="mt-2 min-h-0 flex-1">
        <SmoothChartFrame
          isInitialLoading={isInitialLoading}
          isRefetching={isRefetching}
          isEmpty={isInitialError || Boolean(isEmpty)}
          skeleton={
            <ChartSkeleton
              variant={skeletonVariant}
              summaryCount={skeletonSummaryCount}
            />
          }
          empty={
            isInitialError ? (
              <div
                role="alert"
                className="flex h-full flex-col items-center justify-center gap-2 text-xs text-muted-foreground"
              >
                <span>{tError("loadFailed")}</span>
                {onRetry ? (
                  <button
                    type="button"
                    onClick={onRetry}
                    className="rounded-control bg-muted px-3 py-1 text-caption font-medium text-foreground transition-colors hover:bg-secondary"
                  >
                    {tError("retry")}
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                {t("noDataInRange")}
              </div>
            )
          }
        >
          {children}
        </SmoothChartFrame>
      </div>
    </div>
  );
}

function PmcCombinedWidget({
  title,
  zh,
  initialRange,
  initialFrom,
  initialTo,
  highlighted,
  onDismissFocus,
}: {
  title: string;
  zh: boolean;
  initialRange?: string;
  initialFrom?: string;
  initialTo?: string;
  highlighted?: boolean;
  onDismissFocus?: () => void;
}) {
  const t = useTranslations("V2HomePage.deepAnalytics");
  const { range, setRange, customRange, customRangeLabel } =
    usePmcDateRange(initialRange, initialFrom, initialTo);
  const { colors } = useChartPalette();

  const today = dayjs().format("YYYY-MM-DD");
  const { startDate, endDate } = useMemo(
    () => buildPmcDateWindow(range, today, customRange),
    [customRange, range, today],
  );

  const { data, isLoading, isError, refetch } = usePMCData({
    startDate,
    endDate,
  });

  // HOME-24: Keep server PMC calendar date keys intact without negative-offset TZ shifts.
  const rawChartData = useMemo<PmcDualPanelPoint[]>(
    () => mapPmcDualPanelRows(data),
    [data],
  );
  const chartData = useRetainedData(rawChartData, isLoading && rawChartData.length === 0);

  const latest = chartData[chartData.length - 1];
  const localeKey = zh ? "zh" : "en";
  const summaryItems: SummaryItem[] | undefined = latest
    ? [
        {
          label: getMetricDisplayName("ctl", localeKey),
          value: formatMetricValue("ctl", latest.ctl),
          dotColor: colors.fitness,
        },
        {
          label: getMetricDisplayName("atl", localeKey),
          value: formatMetricValue("atl", latest.atl),
          dotColor: colors.fatigue,
        },
        {
          label: getMetricDisplayName("tsb", localeKey),
          value: formatMetricValue("tsb", latest.tsb),
          dotColor: colors.form,
        },
        {
          label: t("dailyTss"),
          value: `${formatMetricValue("tss", latest.tss)} ${getMetricDisplayUnit("tss", localeKey)}`,
          dotColor: colors.actual,
        },
      ]
    : undefined;

  const purePoints = useMemo(
    () =>
      chartData.map((row) => ({
        key: row.fullDate,
        label: row.date,
        ctl: row.ctl,
        atl: row.atl,
        tsb: row.tsb,
        load: row.tss,
      })),
    [chartData],
  );

  return (
    <AnalyticsCardShell
      title={title}
      range={range}
      onRangeChange={setRange}
      rangeOptions={PMC_RANGE_OPTIONS}
      customRangeLabel={customRangeLabel}
      highlighted={highlighted}
      onDismissFocus={onDismissFocus}
      zh={zh}
      summaryItems={summaryItems}
      isLoading={isLoading}
      isError={isError}
      onRetry={() => void refetch()}
      hasLoadedOnce={chartData.length > 0}
      isEmpty={!isLoading && rawChartData.length === 0}
      containerHeightClassName="h-[360px]"
    >
      <PurePmcDualPanelChart
        points={purePoints}
        density="page"
        heightPx={276}
        labels={{
          ctl: getMetricDisplayName("ctl", localeKey),
          atl: getMetricDisplayName("atl", localeKey),
          tsb: getMetricDisplayName("tsb", localeKey),
          load: t("dailyLoad"),
          loadUnit: getMetricDisplayUnit("load", localeKey),
          tsbPanelTitle: t("tsbPanelTitle"),
          optimalBandLabel: t("optimalBandLabel"),
        }}
      />
    </AnalyticsCardShell>
  );
}

const POWER_POINTS = [
  { key: "5s", label: "5s" },
  { key: "30s", label: "30s" },
  { key: "1m", label: "1m" },
  { key: "3m", label: "3m" },
  { key: "5m", label: "5m" },
  { key: "20m", label: "20m" },
  { key: "60m", label: "60m" },
] as const;

function PowerCurveWidget({
  title,
  sportType,
  zh,
  initialFrom,
  initialTo,
  highlighted,
  onDismissFocus,
}: {
  title: string;
  sportType: SportType;
  zh: boolean;
  initialFrom?: string;
  initialTo?: string;
  highlighted?: boolean;
  onDismissFocus?: () => void;
}) {
  const t = useTranslations("V2HomePage.deepAnalytics");
  const { range, setRange, customRange, customRangeLabel } =
    useAnalyticsDateRange("90d", initialFrom, initialTo);
  const timeRanges = [buildTimeForRange(range, customRange)];
  const { data, isLoading, isError, refetch } = usePowerDurationCurve(
    timeRanges,
    sportType,
  );

  const row = data?.[0] as Record<string, unknown> | undefined;
  const rawChartData = useMemo(() => {
    if (!row) return [];
    return POWER_POINTS.map((p) => {
      const val = Number(row[p.key] ?? 0);
      return {
        label: p.label,
        watts: Number.isFinite(val) ? Math.round(val) : 0,
      };
    }).filter((d) => d.watts > 0);
  }, [row]);
  const chartData = useRetainedData(rawChartData, isLoading && rawChartData.length === 0);

  const summaryItems = useMemo(
    () =>
      chartData
        .filter((d) => ["5s", "1m", "5m", "20m", "60m"].includes(d.label))
        .map((d) => ({ label: d.label, value: `${d.watts}` })),
    [chartData],
  );

  return (
    <AnalyticsCardShell
      title={`${title} (W)`}
      range={range}
      onRangeChange={setRange}
      customRangeLabel={customRangeLabel}
      highlighted={highlighted}
      onDismissFocus={onDismissFocus}
      zh={zh}
      summaryItems={summaryItems}
      isLoading={isLoading}
      isError={isError}
      onRetry={() => void refetch()}
      hasLoadedOnce={chartData.length > 0}
      isEmpty={!isLoading && rawChartData.length === 0}
    >
      <PureCurveProfileChart
        density="page"
        heightPx={204}
        body={{
          curveVariant: "area",
          valueUnit: "W",
          valueFormat: "number",
          segments: chartData.map((d) => ({
            key: d.label,
            label: d.label,
            value: d.watts,
            displayValue: `${d.watts} W`,
            colorToken: "power",
          })),
        }}
        labels={{
          profile: t("profile"),
          level: t("level"),
          value: t("power"),
          primary: t("peakPower"),
        }}
      />
    </AnalyticsCardShell>
  );
}

function MaxPowerHistoryWidget({
  title,
  sportType,
  zh,
}: {
  title: string;
  sportType: SportType;
  zh: boolean;
}) {
  const t = useTranslations("V2HomePage.deepAnalytics");
  const [range, setRange] = useState<AnalyticsRange>("90d");
  const time = buildTimeForRange(range);
  const { data, isLoading, isError, refetch } = usePowerMmpHistory(
    time,
    sportType,
    "week",
    "5m",
  );
  const { getMetricColor } = useChartPalette();
  const barColor = getMetricColor("power");

  // HOME-09: Read server's `time` date key instead of undefined `bucketStart ?? date`.
  const rawChartData = useMemo(() => mapMaxPowerHistoryPoints(data), [data]);
  const chartData = useRetainedData(rawChartData, isLoading && rawChartData.length === 0);

  const peak = chartData.reduce((m, d) => Math.max(m, d.watts), 0);
  const xValues = useMemo(() => chartData.map((_, i) => i), [chartData]);
  const xLabels = useMemo(() => chartData.map((d) => d.label), [chartData]);
  const series = useMemo(
    () => [
      {
        key: "watts",
        label: t("weekly5m"),
        values: chartData.map((d) => d.watts),
        type: "bars" as const,
        color: barColor,
        fillOpacity: 0.9,
        gradientBottomOpacity: 0.35,
        barMaxWidth: 16,
        barRadius: 4,
      },
    ],
    [barColor, chartData, t],
  );

  return (
    <AnalyticsCardShell
      title={`${title} (W)`}
      range={range}
      onRangeChange={setRange}
      zh={zh}
      summaryItems={
        peak > 0
          ? [
              {
                label: t("best5m"),
                value: `${peak}`,
                dotColor: barColor,
              },
            ]
          : undefined
      }
      isLoading={isLoading}
      isError={isError}
      onRetry={() => void refetch()}
      hasLoadedOnce={chartData.length > 0}
      isEmpty={!isLoading && rawChartData.length === 0}
      skeletonVariant="bar"
      skeletonSummaryCount={1}
    >
      <SimpleUplotChart
        xValues={xValues}
        xLabels={xLabels}
        series={series}
        yAxis={{
          side: "inner",
          domain: [0, "auto"],
          tickCount: 4,
          formatTick: (v) => String(Math.round(v)),
        }}
        padding={[14, 6, 4, 2]}
        renderTooltip={(idx) => {
          const pt = chartData[idx];
          if (!pt) return null;
          return (
            <MinimalTooltipCard
              header={pt.label}
              rows={[
                {
                  label: t("weekly5m"),
                  value: `${pt.watts} W`,
                  color: barColor,
                },
              ]}
            />
          );
        }}
      />
    </AnalyticsCardShell>
  );
}

function PowerProfileWidget({
  title,
  sportType,
}: {
  title: string;
  sportType: SportType;
  zh: boolean;
}) {
  const t = useTranslations("V2HomePage.deepAnalytics");
  const tError = useTranslations("ErrorBoundary");
  const [range, setRange] = useState<AnalyticsRange>("90d");
  const timeRanges = [buildTimeForRange(range)];
  const { data, isLoading, isError, refetch } = usePowerDurationCurve(
    timeRanges,
    sportType,
  );
  const { data: profile } = useUserProfile();
  const { progressColors } = useChartPalette();
  const hasWeight =
    typeof profile?.weight === "number" &&
    Number.isFinite(profile.weight) &&
    profile.weight > 0;
  const weight = hasWeight ? profile.weight! : null;

  const row = data?.[0] as Record<string, unknown> | undefined;
  const rawProfileBars = useMemo(() => {
    if (!row) return [];
    const specs = [
      {
        key: "5s",
        duration: "5s",
        subtitle: t("neuromuscular"),
        maxWkg: 22,
        maxWatts: 1500,
        color: progressColors.danger.fill,
      },
      {
        key: "1m",
        duration: "1m",
        subtitle: t("anaerobic"),
        maxWkg: 11,
        maxWatts: 750,
        color: progressColors.warning.fill,
      },
      {
        key: "5m",
        duration: "5m",
        subtitle: t("vo2Max"),
        maxWkg: 7.5,
        maxWatts: 500,
        color: progressColors.optimal.fill,
      },
      {
        key: "20m",
        duration: "20m",
        subtitle: t("threshold"),
        maxWkg: 6.2,
        maxWatts: 420,
        color: progressColors.fitness.fill,
      },
    ];
    return specs
      .map((s) => {
        const watts = Number(row[s.key] ?? 0);
        const wkg = weight && watts > 0 ? watts / weight : null;
        const pct = Math.min(
          100,
          Math.max(
            0,
            wkg != null
              ? (wkg / s.maxWkg) * 100
              : (watts / s.maxWatts) * 100,
          ),
        );
        return {
          ...s,
          watts: Math.round(watts),
          wkg: wkg != null ? Number(wkg.toFixed(2)) : null,
          pct,
        };
      })
      .filter((s) => s.watts > 0);
  }, [
    progressColors.danger.fill,
    progressColors.fitness.fill,
    progressColors.optimal.fill,
    progressColors.warning.fill,
    row,
    t,
    weight,
  ]);
  const profileBars = useRetainedData(
    rawProfileBars,
    isLoading && rawProfileBars.length === 0,
  );
  const isInitialLoading = isLoading && profileBars.length === 0;
  const isInitialError = isError && profileBars.length === 0;
  const isRefetching = isLoading && profileBars.length > 0;

  return (
    <div className="flex h-[288px] flex-col overflow-hidden rounded-card bg-card shadow-card">
      <div className="flex shrink-0 items-center justify-between gap-2 p-2">
        <span className="min-w-0 truncate text-body font-semibold tracking-tight text-foreground">
          {title}
        </span>
        <RangePills value={range} onChange={setRange} />
      </div>

      <SmoothChartFrame
        isInitialLoading={isInitialLoading}
        isRefetching={isRefetching}
        isEmpty={isInitialError || (!isLoading && rawProfileBars.length === 0)}
        className="flex-1"
        skeleton={<ChartSkeleton variant="zones" rowCount={4} />}
        empty={
          isInitialError ? (
            <div
              role="alert"
              className="flex h-full flex-col items-center justify-center gap-2 text-xs text-muted-foreground"
            >
              <span>{tError("loadFailed")}</span>
              <button
                type="button"
                onClick={() => void refetch()}
                className="rounded-control bg-muted px-3 py-1 text-caption font-medium text-foreground transition-colors hover:bg-secondary"
              >
                {tError("retry")}
              </button>
            </div>
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
              {t("noDataInRange")}
            </div>
          )
        }
      >
        <PureCurveProfileChart
          density="page"
          body={{
            curveVariant: "profile_bars",
            valueUnit: "W",
            valueFormat: "number",
            segments: profileBars.map((item) => ({
              key: item.key,
              label: item.duration,
              subtitle: item.subtitle,
              value: item.watts,
              displayValue: `${item.watts}W`,
              percentOfMax: item.pct,
              accessoryText:
                item.wkg != null
                  ? `${item.wkg.toFixed(2)} W/kg`
                  : `${Math.round(item.pct)}%`,
              colorToken:
                item.key === "5s"
                  ? "danger"
                  : item.key === "1m"
                    ? "warning"
                    : item.key === "5m"
                      ? "optimal"
                      : "fitness",
            })),
          }}
          labels={{
            profile: t("profile"),
            level: hasWeight ? t("wkg") : t("levelDistribution"),
            value: t("power"),
            primary: t("power"),
          }}
        />
      </SmoothChartFrame>
    </div>
  );
}

function PaceCurveWidget({
  title,
  sportType,
  zh,
  initialFrom,
  initialTo,
  highlighted,
  onDismissFocus,
}: {
  title: string;
  sportType: SportType;
  zh: boolean;
  initialFrom?: string;
  initialTo?: string;
  highlighted?: boolean;
  onDismissFocus?: () => void;
}) {
  const t = useTranslations("V2HomePage.deepAnalytics");
  const { systemUnit } = useStore();
  const { range, setRange, customRange, customRangeLabel } =
    useAnalyticsDateRange("90d", initialFrom, initialTo);
  const timeRanges = [buildTimeForRange(range, customRange)];
  const resolvedSport: SportType = sportType === "all" ? "RUN" : sportType;
  const { data, isLoading, isError, refetch } = usePaceDistanceCurve(
    timeRanges,
    resolvedSport,
  );

  const row = data?.[0] as Record<string, unknown> | undefined;
  const keys =
    resolvedSport === "SWIM"
      ? [
          { key: "50m", label: "50m" },
          { key: "100m", label: "100m" },
          { key: "200m", label: "200m" },
          { key: "400m_swim", label: "400m" },
          { key: "800m_swim", label: "800m" },
          { key: "1500m_swim", label: "1500m" },
        ]
      : [
          { key: "400m", label: "400m" },
          { key: "800m", label: "800m" },
          { key: "1500m", label: "1.5k" },
          { key: "3k", label: "3k" },
          { key: "5k", label: "5k" },
          { key: "10k", label: "10k" },
          { key: "20k", label: "20k" },
        ];

  const { unit } = convertPaceCurveSeconds(0, resolvedSport, systemUnit);
  // HOME-10: Apply user's metric/imperial unit conversion across title, axis, summary, and tooltip.
  const rawChartData = useMemo(() => {
    if (!row) return [];
    return keys
      .map((k) => {
        const val = Number(row[k.key] ?? 0);
        const converted =
          Number.isFinite(val) && val > 0
            ? convertPaceCurveSeconds(val, resolvedSport, systemUnit).paceSec
            : 0;
        return {
          label: k.label,
          paceSec: converted,
        };
      })
      .filter((d) => d.paceSec > 0);
  }, [keys, resolvedSport, row, systemUnit]);
  const chartData = useRetainedData(rawChartData, isLoading && rawChartData.length === 0);

  const summaryItems = useMemo(
    () =>
      chartData.slice(0, 5).map((d) => ({
        label: d.label,
        value: formatPaceSec(d.paceSec),
      })),
    [chartData],
  );

  return (
    <AnalyticsCardShell
      title={`${title} (${unit})`}
      range={range}
      onRangeChange={setRange}
      customRangeLabel={customRangeLabel}
      highlighted={highlighted}
      onDismissFocus={onDismissFocus}
      zh={zh}
      summaryItems={summaryItems}
      isLoading={isLoading}
      isError={isError}
      onRetry={() => void refetch()}
      hasLoadedOnce={chartData.length > 0}
      isEmpty={!isLoading && rawChartData.length === 0}
    >
      <PureCurveProfileChart
        density="page"
        heightPx={204}
        body={{
          curveVariant: "area",
          yAxisReversed: true,
          valueUnit: unit,
          valueFormat: "pace_sec",
          segments: chartData.map((d) => ({
            key: d.label,
            label: d.label,
            value: d.paceSec,
            displayValue: `${formatPaceSec(d.paceSec)} ${unit}`,
            colorToken: "speed",
          })),
        }}
        labels={{
          profile: t("distance"),
          level: t("pace"),
          value: unit,
          primary: t("bestPace"),
        }}
      />
    </AnalyticsCardShell>
  );
}

const HR_POINTS = [
  { key: "5s", label: "5s" },
  { key: "30s", label: "30s" },
  { key: "1m", label: "1m" },
  { key: "5m", label: "5m" },
  { key: "20m", label: "20m" },
  { key: "60m", label: "60m" },
] as const;

function HeartRateCurveWidget({
  title,
  sportType,
  zh,
  initialFrom,
  initialTo,
  highlighted,
  onDismissFocus,
}: {
  title: string;
  sportType: SportType;
  zh: boolean;
  initialFrom?: string;
  initialTo?: string;
  highlighted?: boolean;
  onDismissFocus?: () => void;
}) {
  const t = useTranslations("V2HomePage.deepAnalytics");
  const { range, setRange, customRange, customRangeLabel } =
    useAnalyticsDateRange("90d", initialFrom, initialTo);
  const timeRanges = [buildTimeForRange(range, customRange)];
  const { data, isLoading, isError, refetch } = useHeartRateDurationCurve(
    timeRanges,
    sportType,
  );

  const row = data?.[0] as Record<string, unknown> | undefined;
  const rawChartData = useMemo(() => {
    if (!row) return [];
    return HR_POINTS.map((p) => {
      const val = Number(row[p.key] ?? 0);
      return {
        label: p.label,
        bpm: Number.isFinite(val) ? Math.round(val) : 0,
      };
    }).filter((d) => d.bpm > 0);
  }, [row]);
  const chartData = useRetainedData(rawChartData, isLoading && rawChartData.length === 0);

  const summaryItems = useMemo(
    () =>
      chartData
        .filter((d) => ["1m", "5m", "20m", "60m"].includes(d.label))
        .map((d) => ({ label: d.label, value: `${d.bpm}` })),
    [chartData],
  );

  return (
    <AnalyticsCardShell
      title={`${title} (bpm)`}
      range={range}
      onRangeChange={setRange}
      customRangeLabel={customRangeLabel}
      highlighted={highlighted}
      onDismissFocus={onDismissFocus}
      zh={zh}
      summaryItems={summaryItems}
      isLoading={isLoading}
      isError={isError}
      onRetry={() => void refetch()}
      hasLoadedOnce={chartData.length > 0}
      isEmpty={!isLoading && rawChartData.length === 0}
    >
      <PureCurveProfileChart
        density="page"
        heightPx={204}
        body={{
          curveVariant: "area",
          valueUnit: "bpm",
          valueFormat: "number",
          segments: chartData.map((d) => ({
            key: d.label,
            label: d.label,
            value: d.bpm,
            displayValue: `${d.bpm} bpm`,
            colorToken: "heartRate",
          })),
        }}
        labels={{
          profile: t("duration"),
          level: t("hr"),
          value: "bpm",
          primary: t("peakHr"),
        }}
      />
    </AnalyticsCardShell>
  );
}

export function DeepAnalyticsWidget({
  metricKey,
  sportType,
  title,
  initialRange,
  initialFrom,
  initialTo,
  sportOverride,
  highlighted,
  onDismissFocus,
}: {
  metricKey: string;
  sportType?: HomeWidgetSportFilter;
  title: string;
  initialRange?: string;
  initialFrom?: string;
  initialTo?: string;
  sportOverride?: SportType;
  highlighted?: boolean;
  onDismissFocus?: () => void;
}) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const resolvedSport = (sportOverride ?? sportType ?? "all") as SportType;

  switch (metricKey) {
    case "pmcCombined":
      return (
        <PmcCombinedWidget
          title={title}
          zh={zh}
          initialRange={initialRange}
          initialFrom={initialFrom}
          initialTo={initialTo}
          highlighted={highlighted}
          onDismissFocus={onDismissFocus}
        />
      );
    case "powerCurve":
      return (
        <PowerCurveWidget
          title={title}
          sportType={resolvedSport}
          zh={zh}
          initialFrom={initialFrom}
          initialTo={initialTo}
          highlighted={highlighted}
          onDismissFocus={onDismissFocus}
        />
      );
    case "maxPower":
      return (
        <MaxPowerHistoryWidget
          title={title}
          sportType={resolvedSport}
          zh={zh}
        />
      );
    case "powerProfile":
      return (
        <PowerProfileWidget title={title} sportType={resolvedSport} zh={zh} />
      );
    case "paceCurve":
      return (
        <PaceCurveWidget
          title={title}
          sportType={resolvedSport}
          zh={zh}
          initialFrom={initialFrom}
          initialTo={initialTo}
          highlighted={highlighted}
          onDismissFocus={onDismissFocus}
        />
      );
    case "heartRateCurve":
      return (
        <HeartRateCurveWidget
          title={title}
          sportType={resolvedSport}
          zh={zh}
          initialFrom={initialFrom}
          initialTo={initialTo}
          highlighted={highlighted}
          onDismissFocus={onDismissFocus}
        />
      );
    default:
      return null;
  }
}
