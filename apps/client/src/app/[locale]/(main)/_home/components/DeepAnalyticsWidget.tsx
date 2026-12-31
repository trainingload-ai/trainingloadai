"use client";

import { ChartRetry, ChartRetryButton } from "@/components/charts/ChartRetry";
import type { UseQueryResult } from "@tanstack/react-query";
import { chartReadDenied } from "@/api/chart-read";
import {
  isValidElement,
  cloneElement,
  type ComponentProps,
  type ReactElement,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import dayjs from "dayjs";
import { useLocale, useTranslations } from "next-intl";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Button } from "@/components/ui/button";
import { isCalendarDate } from "@shared/plan-calendar";
import { overviewBars } from "@trainingloadai/design-tokens/charts";
import { SimpleUplotChart } from "@/components/charts/uplot/SimpleUplotChart";
import { useStore, type SportType } from "@/lib/store";
import type { Time } from "@/components/DateSelector/types";
import type {
  HomeWidgetSpan,
  HomeWidgetSportFilter,
} from "@shared/home-workbench";
import { usePMCData } from "@/api/usePMC";
import { usePowerDurationCurve, usePowerMmpHistory } from "@/api/use-power";
import { usePaceDistanceCurve } from "@/api/use-pace";
import { useHeartRateDurationCurve } from "@/api/use-heart-rate";
import { useUserProfile } from "@/hooks/useUserProfile";
import { useIsMobile } from "@/hooks/use-mobile";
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
import { ChartTitle, CurveGrid, HomeChartDialog } from "./HomeChartControls";
import { HomeComparisonFrame, HomeMetricValue } from "./HomeComparisonPlot";
import { PeriodTabs } from "./HomePeriodTrend";
import { PowerProfileWidget } from "./PowerProfileWidget";
import { BestDistanceWidget } from "./BestDistanceWidget";

const ALL_TIME_RANGE: Time[] = [{ mode: "all-time" }];

type AnalyticsRange = "30d" | "90d" | "ytd";

export type PmcRange = "7d" | "14d" | "30d";

export const DEFAULT_PMC_RANGE: PmcRange = "7d";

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
  if (
    !from ||
    !to ||
    !isCalendarDate(from) ||
    !isCalendarDate(to) ||
    from > to
  ) {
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

export function extractPmcCalendarDateKey(
  raw: string | undefined,
): string | null {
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
  const factor = systemUnit === "imperial" ? (isSwim ? 0.9144 : 1.609344) : 1;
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
    startDate: end
      .subtract(days - 1, "day")
      .startOf("day")
      .toISOString(),
    endDate: end.toISOString(),
  };
}

function inferAnalyticsRangeFromDates(
  from: string | undefined,
  to: string | undefined,
  fallback: AnalyticsRange,
): AnalyticsRange {
  if (
    !from ||
    !to ||
    !isCalendarDate(from) ||
    !isCalendarDate(to) ||
    from > to
  ) {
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
  expanded,
  options = RANGE_OPTIONS as ReadonlyArray<RangeOption<T>>,
}: {
  value: T;
  onChange: (next: T) => void;
  expanded?: boolean;
  options?: ReadonlyArray<RangeOption<T>>;
}) {
  const t = useTranslations("V2HomePage.deepAnalytics");
  return (
    <PeriodTabs
      expanded={expanded}
      value={value}
      onChange={onChange}
      items={options.map((opt) => ({ key: opt.id, label: t(opt.labelKey) }))}
    />
  );
}

function ComparePbToggle({
  active,
  onToggle,
}: {
  active: boolean;
  onToggle: () => void;
}) {
  const t = useTranslations("V2HomePage.deepAnalytics");
  return (
    <button
      type="button"
      aria-pressed={active}
      data-testid="compare-pb-toggle"
      onClick={onToggle}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-control px-2 py-1 text-caption font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "bg-brand-soft text-brand-text"
          : "bg-muted text-muted-foreground hover:text-foreground",
      )}
    >
      <svg
        aria-hidden="true"
        width="12"
        height="8"
        viewBox="0 0 12 8"
        className="shrink-0"
      >
        <line
          x1="1"
          y1="4"
          x2="11"
          y2="4"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeDasharray="3 2"
          strokeLinecap="round"
        />
      </svg>
      <span>{t("comparePb")}</span>
    </button>
  );
}

interface SummaryItem {
  label: string;
  value: string;
  dotColor?: string;
}

function comparisonRetry(
  enabled: boolean,
  query: Pick<UseQueryResult, "isPaused" | "isError" | "isFetching" | "refetch">,
) {
  return {
    comparisonOffline: enabled && query.isPaused,
    retryComparison: enabled && !query.isFetching && !query.isPaused && query.isError
      ? () => void query.refetch({ cancelRefetch: false })
      : undefined,
  };
}

type CurveChartProps = ComponentProps<typeof PureCurveProfileChart>;

function MobileOverviewCurve({
  chart,
}: {
  chart: ReactElement<CurveChartProps>;
}) {
  const t = useTranslations("V2HomePage.deepAnalytics");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const { segments, valueUnit, valueFormat, comparisonLabel } =
    chart.props.body;
  const valid = segments.filter(
    ({ value }) => value != null && Number.isFinite(value) && value > 0,
  );
  const point = valid.find(({ key }) => key === selectedKey) ?? valid[0];
  if (!point) return chart;

  const pace = valueFormat === "pace_sec";
  const format = pace ? formatPaceSec : String;
  const hasComparison = segments.some(
    ({ comparisonValue }) =>
      comparisonValue != null &&
      Number.isFinite(comparisonValue) &&
      comparisonValue > 0,
  );

  return (
    <HomeComparisonFrame
      summary={
        <>
          <div className="min-w-0">
            <HomeMetricValue
              value={point.value}
              format={format}
              primary={(value) => ({ value: format(value), unit: valueUnit })}
            />
            <div className="text-caption text-muted-foreground">
              {pace ? t("distance") : t("duration")} {point.label}
            </div>
          </div>
          {hasComparison && (
            <span className="text-caption text-muted-foreground">
              ┄ {comparisonLabel}
            </span>
          )}
        </>
      }
    >
      {cloneElement(chart, {
        highlightedKey: point.key,
        onPointSelect: setSelectedKey,
      })}
    </HomeComparisonFrame>
  );
}

function AnalyticsCardShell<T extends string = AnalyticsRange>({
  title,
  range,
  onRangeChange,
  rangeOptions,
  detailAction,
  retryComparison,
  curve,
  customRangeLabel,
  highlighted,
  onDismissFocus,
  summaryItems,
  footer,
  isLoading,
  isEmpty,
  isError = false,
  offline,
  retrying,
  comparisonOffline,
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
  detailAction?: React.ReactNode;
  retryComparison?: () => void;
  curve?: Pick<
    React.ComponentProps<typeof CurveGrid>,
    "unit" | "items" | "compare" | "slots" | "dimension"
  > & { sportType: SportType };
  customRangeLabel?: string;
  highlighted?: boolean;
  onDismissFocus?: () => void;
  zh: boolean;
  summaryItems?: SummaryItem[];
  footer?: React.ReactNode;
  isLoading?: boolean;
  isEmpty?: boolean;
  isError?: boolean;
  offline?: boolean;
  retrying?: boolean;
  comparisonOffline?: boolean;
  onRetry?: () => void;
  hasLoadedOnce?: boolean;
  skeletonVariant?: Extract<ChartSkeletonVariant, "area" | "bar">;
  skeletonSummaryCount?: number;
  containerHeightClassName?: string;
  children: React.ReactNode;
}) {
  const t = useTranslations("V2HomePage.deepAnalytics");
  const tError = useTranslations("ErrorBoundary");
  const mobile = useIsMobile();
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const isInitialLoading = Boolean(isLoading) && !hasLoadedOnce;
  const isInitialError = Boolean(isError) && !hasLoadedOnce;
  const isRefetching = Boolean(isLoading) && hasLoadedOnce;
  const retryFailedSeries = () => {
    onRetry?.();
    retryComparison?.();
  };
  const initialError = (
    <ChartRetry
      role="alert"
      className="h-full min-h-[180px]"
      offline={offline}
      retrying={retrying}
      onRetry={retryFailedSeries}
    />
  );
  const comparisonError = comparisonOffline ? (
    <span role="status" className="text-caption text-muted-foreground">{tError("offline")}</span>
  ) : retryComparison && (
    <ChartRetryButton
      label={t("allTimeBest") + " · " + tError("retry")}
      onRetry={retryComparison}
    />
  );

  const unavailable = isInitialLoading || isInitialError || isEmpty;
  const summary = !curve ? (
      <div
        className={cn(
          "mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 transition-opacity duration-200",
          isRefetching ? "opacity-60" : "opacity-100",
        )}
      >
        {!unavailable && summaryItems?.length ? summaryItems.map((item) => (
          <div key={item.label} className="flex min-w-24 items-center gap-2">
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
        )) : Array.from({ length: skeletonSummaryCount }, (_, i) => (
          <span key={i} aria-hidden="true" className="min-w-24 text-caption text-muted-foreground">—</span>
        ))}
      </div>
    ) : null;

  return (
    <article
      data-deep-link-focused={highlighted ? "true" : undefined}
      data-deep-link-range={customRangeLabel ?? undefined}
      className={cn(
        "@container flex flex-col rounded-card bg-card p-3 shadow-card",
        highlighted && "ring-2 ring-inset ring-ring",
        containerHeightClassName,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <ChartTitle title={title} onClick={() => setExpanded(true)} />
          {customRangeLabel ? (
            <span className="shrink-0 rounded-badge bg-muted px-2 py-1 text-caption tabular-nums text-muted-foreground">
              {customRangeLabel}
            </span>
          ) : null}
        </div>
        <div data-home-widget-tools className="flex min-w-0 flex-wrap items-center gap-2">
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
              <HugeIcon
                icon={Cancel01Icon}
                className="size-3.5"
                aria-hidden="true"
              />
            </Button>
          ) : null}
        </div>
      </div>

      {summary}

      <div className={cn("mt-2 flex min-h-0 flex-1 flex-col", mobile && curve && "flex-auto")}>
        <SmoothChartFrame
          className="flex-1"
          isInitialLoading={isInitialLoading}
          isRefetching={isRefetching}
          isEmpty={isInitialError || Boolean(isEmpty)}
          skeleton={
            <ChartSkeleton
              variant={skeletonVariant}
              summaryCount={0}
            />
          }
          empty={
            isInitialError ? (
              initialError
            ) : (
              <div className="flex h-full min-h-[180px] items-center justify-center text-xs text-muted-foreground">
                {t("noDataInRange")}
              </div>
            )
          }
        >
          {mobile && curve && isValidElement<CurveChartProps>(children) ? (
            <MobileOverviewCurve
              key={`${curve.sportType}:${customRangeLabel ?? range}:${curve.unit}`}
              chart={children}
            />
          ) : children}
          {footer}
          {comparisonError}
        </SmoothChartFrame>
      </div>
      <HomeChartDialog
        open={expanded}
        onOpenChange={(open) => {
          setExpanded(open);
          setSelected(null);
        }}
        title={
          curve && curve.unit.length > 4 ? `${title} (${curve.unit})` : title
        }
      >
        <RangePills
          expanded
          value={range}
          onChange={(next) => {
            setSelected(null);
            onRangeChange(next);
          }}
          options={rangeOptions}
        />

        {customRangeLabel && (
          <span className="text-sm text-muted-foreground">
            {customRangeLabel}
          </span>
        )}
        {curve ? (
          <CurveGrid
            {...curve}
            caption={title}
            items={unavailable ? [] : curve.items}
            selected={selected}
            select={setSelected}
          />
        ) : summary}
        <div className={cn("relative grid min-w-0 grid-cols-1", curve ? "h-64" : "h-72")}>
          {isInitialLoading ? (
            <ChartSkeleton variant={skeletonVariant} />
          ) : isInitialError ? (
            initialError
          ) : isEmpty ? (
            <p className="place-self-center text-caption text-muted-foreground">{t("noDataInRange")}</p>
          ) : !curve ? children : (
            isValidElement<CurveChartProps>(children) &&
              cloneElement(children, { heightPx: 256, highlightedKey: selected })
          )}
        </div>
        {detailAction && (
          <div className="flex min-h-8 flex-wrap items-center justify-end gap-2">
            {!unavailable && comparisonError}
            {detailAction}
          </div>
        )}
      </HomeChartDialog>
    </article>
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
  const { range, setRange, customRange, customRangeLabel } = usePmcDateRange(
    initialRange,
    initialFrom,
    initialTo,
  );
  const { colors } = useChartPalette();

  const today = dayjs().format("YYYY-MM-DD");
  const { startDate, endDate } = useMemo(
    () => buildPmcDateWindow(range, today, customRange),
    [customRange, range, today],
  );

  const { data, isLoading, isPlaceholderData, isError, error, isPaused, isFetching, refetch } = usePMCData({ startDate, endDate }, { chartRead: true });

  // HOME-24: Keep server PMC calendar date keys intact without negative-offset TZ shifts.
  const rawChartData = useMemo<PmcDualPanelPoint[]>(
    () => mapPmcDualPanelRows(data),
    [data],
  );
  const chartData = useRetainedData(
    rawChartData,
    isLoading && rawChartData.length === 0,
  );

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
          label: t("dailyLoad"),
          value: `${formatMetricValue("load", latest.tss)} ${getMetricDisplayUnit("load", localeKey)}`,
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
      skeletonSummaryCount={4}
      isLoading={!isPaused && (isLoading || isPlaceholderData)}
      isError={isError || isPaused}
      offline={isPaused}
      retrying={isFetching}
      onRetry={() => void refetch({ cancelRefetch: false })}
      hasLoadedOnce={!chartReadDenied(error) && !isPlaceholderData && !isLoading && chartData.length > 0}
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
  const [comparePb, setComparePb] = useState(true);

  const timeRanges = useMemo(
    () => [buildTimeForRange(range, customRange)],
    [customRange, range],
  );
  const { data, isLoading, isPlaceholderData, isError, error, isPaused, isFetching, refetch } =
    usePowerDurationCurve(timeRanges, sportType);
  const pbQuery = usePowerDurationCurve(
    comparePb ? ALL_TIME_RANGE : null,
    sportType,
  );
  const { data: profile } = useUserProfile();
  const weight =
    typeof profile?.weight === "number" &&
    Number.isFinite(profile.weight) &&
    profile.weight > 0
      ? profile.weight
      : null;

  const row = data?.[0] as Record<string, unknown> | undefined;
  const pbRow = comparePb && !pbQuery.isPlaceholderData && !chartReadDenied(pbQuery.error)
    ? (pbQuery.data?.[0] as Record<string, unknown> | undefined)
    : undefined;

  const rawChartData = useMemo(() => {
    if (!row) return [];
    return POWER_POINTS.map((p) => {
      const val = Number(row[p.key] ?? 0);
      const pbVal = pbRow ? Number(pbRow[p.key] ?? 0) : 0;
      return {
        key: p.key,
        label: p.label,
        watts: Number.isFinite(val) ? Math.round(val) : 0,
        pbWatts:
          comparePb && Number.isFinite(pbVal) && pbVal > 0
            ? Math.round(pbVal)
            : null,
      };
    }).filter((d) => d.watts > 0);
  }, [comparePb, pbRow, row]);
  const chartData = useRetainedData(
    rawChartData,
    isLoading && rawChartData.length === 0,
  );

  return (
    <AnalyticsCardShell
      {...comparisonRetry(comparePb, pbQuery)}
      curve={{
        sportType,
        unit: "W",
        dimension: "duration",
        compare: comparePb,
        slots: POWER_POINTS,
        items: chartData.map((d) => ({
          key: d.key,
          label: d.label,
          current: String(d.watts),
          best: d.pbWatts == null ? null : String(d.pbWatts),
        })),
      }}
      title={title}
      range={range}
      onRangeChange={setRange}
      detailAction={
        <ComparePbToggle
          active={comparePb}
          onToggle={() => setComparePb((prev) => !prev)}
        />
      }
      customRangeLabel={customRangeLabel}
      highlighted={highlighted}
      onDismissFocus={onDismissFocus}
      zh={zh}
      isLoading={!isPaused && (isLoading || isPlaceholderData)}
      isError={isError || isPaused}
      offline={isPaused}
      retrying={isFetching}
      onRetry={() => void refetch({ cancelRefetch: false })}
      hasLoadedOnce={!chartReadDenied(error) && !isPlaceholderData && !isLoading && chartData.length > 0}
      isEmpty={!isLoading && rawChartData.length === 0}
      containerHeightClassName="h-full min-h-[288px]"
    >
      <PureCurveProfileChart
        inlineRightAxis
        density="page"
        heightPx={218}
        body={{
          curveVariant: "area",
          valueUnit: "W",
          valueFormat: "number",
          comparisonLabel: t("allTimeBest"),
          segments: chartData.map((d) => ({
            key: d.key,
            label: d.label,
            value: d.watts,
            comparisonValue: d.pbWatts,
            displayValue: weight
              ? `${d.watts} W (${(d.watts / weight).toFixed(2)} W/kg)`
              : `${d.watts} W`,
            colorToken: "power",
          })),
        }}
        labels={{
          profile: t("profile"),
          level: t("level"),
          value: t("power"),
          primary: t("peakPower"),
          comparison: t("allTimeBest"),
          comparisonDelta: t("vsPbDelta"),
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
  const { data, isLoading, isPlaceholderData, isError, error, isPaused, isFetching, refetch } =
    usePowerMmpHistory(time, sportType, "week", "5m");
  const { getMetricColor } = useChartPalette();
  const barColor = getMetricColor("power");

  // HOME-09: Read server's `time` date key instead of undefined `bucketStart ?? date`.
  const rawChartData = useMemo(() => mapMaxPowerHistoryPoints(data), [data]);
  const chartData = useRetainedData(
    rawChartData,
    isLoading && rawChartData.length === 0,
  );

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
        ...overviewBars,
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
      isLoading={!isPaused && (isLoading || isPlaceholderData)}
      isError={isError || isPaused}
      offline={isPaused}
      retrying={isFetching}
      onRetry={() => void refetch({ cancelRefetch: false })}
      hasLoadedOnce={!chartReadDenied(error) && !isPlaceholderData && !isLoading && chartData.length > 0}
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
  const [comparePb, setComparePb] = useState(true);

  const timeRanges = useMemo(
    () => [buildTimeForRange(range, customRange)],
    [customRange, range],
  );
  const resolvedSport: SportType = sportType === "all" ? "RUN" : sportType;
  const { data, isLoading, isPlaceholderData, isError, error, isPaused, isFetching, refetch } =
    usePaceDistanceCurve(timeRanges, resolvedSport);
  const pbQuery = usePaceDistanceCurve(
    comparePb ? ALL_TIME_RANGE : null,
    resolvedSport,
  );

  const halfMarathonLabel = t("halfMarathonShort");
  const row = data?.[0] as Record<string, unknown> | undefined;
  const pbRow = comparePb && !pbQuery.isPlaceholderData && !chartReadDenied(pbQuery.error)
    ? (pbQuery.data?.[0] as Record<string, unknown> | undefined)
    : undefined;

  const keys = useMemo(() => {
    if (resolvedSport === "SWIM") {
      return [
        { key: "50m", fallbackKey: undefined, label: "50m" },
        { key: "100m", fallbackKey: undefined, label: "100m" },
        { key: "200m", fallbackKey: undefined, label: "200m" },
        { key: "400m_swim", fallbackKey: undefined, label: "400m" },
        { key: "800m_swim", fallbackKey: undefined, label: "800m" },
        { key: "1500m_swim", fallbackKey: undefined, label: "1500m" },
      ] as const;
    }
    return systemUnit === "imperial"
      ? ([
          { key: "400m", fallbackKey: undefined, label: "400m" },
          { key: "800m", fallbackKey: undefined, label: "800m" },
          { key: "1mi", fallbackKey: "1500m", label: "1mi" },
          { key: "3k", fallbackKey: undefined, label: "3k" },
          { key: "5k", fallbackKey: undefined, label: "5k" },
          { key: "10k", fallbackKey: undefined, label: "10k" },
          { key: "21.1k", fallbackKey: "20k", label: halfMarathonLabel },
        ] as const)
      : ([
          { key: "400m", fallbackKey: undefined, label: "400m" },
          { key: "800m", fallbackKey: undefined, label: "800m" },
          { key: "1k", fallbackKey: "1500m", label: "1k" },
          { key: "3k", fallbackKey: undefined, label: "3k" },
          { key: "5k", fallbackKey: undefined, label: "5k" },
          { key: "10k", fallbackKey: undefined, label: "10k" },
          { key: "21.1k", fallbackKey: "20k", label: halfMarathonLabel },
        ] as const);
  }, [halfMarathonLabel, resolvedSport, systemUnit]);

  const { unit } = convertPaceCurveSeconds(0, resolvedSport, systemUnit);
  // HOME-10: Apply user's metric/imperial unit conversion across title, axis, summary, and tooltip.
  const rawChartData = useMemo(() => {
    if (!row) return [];
    const readVal = (
      source: Record<string, unknown> | undefined,
      primaryKey: string,
      fallbackKey?: string,
    ) => {
      if (!source) return 0;
      const primary = Number(source[primaryKey] ?? 0);
      if (Number.isFinite(primary) && primary > 0) return primary;
      if (fallbackKey) {
        const fb = Number(source[fallbackKey] ?? 0);
        if (Number.isFinite(fb) && fb > 0) return fb;
      }
      return 0;
    };
    return keys
      .map((k) => {
        const val = readVal(row, k.key, k.fallbackKey);
        const pbVal = readVal(pbRow, k.key, k.fallbackKey);
        const converted =
          val > 0
            ? convertPaceCurveSeconds(val, resolvedSport, systemUnit).paceSec
            : 0;
        const pbConverted =
          comparePb && pbVal > 0
            ? convertPaceCurveSeconds(pbVal, resolvedSport, systemUnit).paceSec
            : null;
        return {
          key: k.key,
          label: k.label,
          paceSec: converted,
          pbPaceSec: pbConverted,
        };
      })
      .filter((d) => Number.isFinite(d.paceSec) && d.paceSec > 0);
  }, [comparePb, keys, pbRow, resolvedSport, row, systemUnit]);
  const chartData = useRetainedData(
    rawChartData,
    isLoading && rawChartData.length === 0,
  );

  return (
    <AnalyticsCardShell
      {...comparisonRetry(comparePb, pbQuery)}
      curve={{
        sportType,
        unit: unit,
        dimension: "distance",
        compare: comparePb,
        slots: keys,
        items: chartData.map((d) => ({
          key: d.key,
          label: d.label,
          current: formatPaceSec(d.paceSec),
          best: d.pbPaceSec == null ? null : formatPaceSec(d.pbPaceSec),
        })),
      }}
      title={title}
      range={range}
      onRangeChange={setRange}
      detailAction={
        <ComparePbToggle
          active={comparePb}
          onToggle={() => setComparePb((prev) => !prev)}
        />
      }
      customRangeLabel={customRangeLabel}
      highlighted={highlighted}
      onDismissFocus={onDismissFocus}
      zh={zh}
      isLoading={!isPaused && (isLoading || isPlaceholderData)}
      isError={isError || isPaused}
      offline={isPaused}
      retrying={isFetching}
      onRetry={() => void refetch({ cancelRefetch: false })}
      hasLoadedOnce={!chartReadDenied(error) && !isPlaceholderData && !isLoading && chartData.length > 0}
      isEmpty={!isLoading && rawChartData.length === 0}
      containerHeightClassName="h-full min-h-[288px]"
    >
      <PureCurveProfileChart
        inlineRightAxis
        density="page"
        heightPx={218}
        body={{
          curveVariant: "area",
          yAxisReversed: true,
          valueUnit: unit,
          valueFormat: "pace_sec",
          comparisonLabel: t("allTimeBest"),
          segments: chartData.map((d) => ({
            key: d.key,
            label: d.label,
            value: d.paceSec,
            comparisonValue: d.pbPaceSec,
            displayValue: `${formatPaceSec(d.paceSec)} ${unit}`,
            colorToken: "speed",
          })),
        }}
        labels={{
          profile: t("distance"),
          level: t("pace"),
          value: unit,
          primary: t("bestPace"),
          comparison: t("allTimeBest"),
          comparisonDelta: t("vsPbDelta"),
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
  const [comparePb, setComparePb] = useState(true);

  const timeRanges = useMemo(
    () => [buildTimeForRange(range, customRange)],
    [customRange, range],
  );
  const { data, isLoading, isPlaceholderData, isError, error, isPaused, isFetching, refetch } =
    useHeartRateDurationCurve(timeRanges, sportType);
  const pbQuery = useHeartRateDurationCurve(
    comparePb ? ALL_TIME_RANGE : null,
    sportType,
  );

  const row = data?.[0] as Record<string, unknown> | undefined;
  const pbRow = comparePb && !pbQuery.isPlaceholderData && !chartReadDenied(pbQuery.error)
    ? (pbQuery.data?.[0] as Record<string, unknown> | undefined)
    : undefined;

  const rawChartData = useMemo(() => {
    if (!row) return [];
    return HR_POINTS.map((p) => {
      const val = Number(row[p.key] ?? 0);
      const pbVal = pbRow ? Number(pbRow[p.key] ?? 0) : 0;
      return {
        key: p.key,
        label: p.label,
        bpm: Number.isFinite(val) ? Math.round(val) : 0,
        pbBpm:
          comparePb && Number.isFinite(pbVal) && pbVal > 0
            ? Math.round(pbVal)
            : null,
      };
    }).filter((d) => d.bpm > 0);
  }, [comparePb, pbRow, row]);
  const chartData = useRetainedData(
    rawChartData,
    isLoading && rawChartData.length === 0,
  );

  return (
    <AnalyticsCardShell
      {...comparisonRetry(comparePb, pbQuery)}
      curve={{
        sportType,
        unit: "bpm",
        dimension: "duration",
        compare: comparePb,
        slots: HR_POINTS,
        items: chartData.map((d) => ({
          key: d.key,
          label: d.label,
          current: String(d.bpm),
          best: d.pbBpm == null ? null : String(d.pbBpm),
        })),
      }}
      title={title}
      range={range}
      onRangeChange={setRange}
      detailAction={
        <ComparePbToggle
          active={comparePb}
          onToggle={() => setComparePb((prev) => !prev)}
        />
      }
      customRangeLabel={customRangeLabel}
      highlighted={highlighted}
      onDismissFocus={onDismissFocus}
      zh={zh}
      isLoading={!isPaused && (isLoading || isPlaceholderData)}
      isError={isError || isPaused}
      offline={isPaused}
      retrying={isFetching}
      onRetry={() => void refetch({ cancelRefetch: false })}
      hasLoadedOnce={!chartReadDenied(error) && !isPlaceholderData && !isLoading && chartData.length > 0}
      isEmpty={!isLoading && rawChartData.length === 0}
      containerHeightClassName="h-full min-h-[288px]"
    >
      <PureCurveProfileChart
        inlineRightAxis
        density="page"
        heightPx={218}
        body={{
          curveVariant: "area",
          valueUnit: "bpm",
          valueFormat: "number",
          comparisonLabel: t("allTimeBest"),
          segments: chartData.map((d) => ({
            key: d.key,
            label: d.label,
            value: d.bpm,
            comparisonValue: d.pbBpm,
            displayValue: `${d.bpm} bpm`,
            colorToken: "heartRate",
          })),
        }}
        labels={{
          profile: t("duration"),
          level: t("hr"),
          value: "bpm",
          primary: t("peakHr"),
          comparison: t("allTimeBest"),
          comparisonDelta: t("vsPbDelta"),
        }}
      />
    </AnalyticsCardShell>
  );
}

export function DeepAnalyticsWidget({
  metricKey,
  sportType,
  title,
  span = 1,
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
  span?: HomeWidgetSpan;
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
      return <PowerProfileWidget title={title} sportType={resolvedSport} />;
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
    case "bestDistance":
      return (
        <BestDistanceWidget
          title={title}
          sportType={resolvedSport}
          span={span}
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
