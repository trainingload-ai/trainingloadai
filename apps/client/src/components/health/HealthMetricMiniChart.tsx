"use client";

import { comparisonClass } from "@/lib/overview-comparison";

import { inlineAxisInset, useTickWidth } from "@/components/charts/svg/inline-axis";

import { useTranslations } from "next-intl";
import {
  palette as tokenPalette,
  visualColors as tokenVisual,
} from "@trainingloadai/design-tokens/colors";

import { overviewBars } from "@trainingloadai/design-tokens/charts";
import { OverviewBarGradient } from "@/components/charts/svg/OverviewBarGradient";
import { useId, useState, type ReactNode } from "react";
import type { HealthIntradayResponse } from "@/api/health-data";
import type { HealthRange } from "@/components/metrics/metric-chart-policy";
import {
  buildAreaPath,
  buildBandAreaPath,
  buildMonotonePath,
  buildRoundedRectPath,
  computeNiceTicks,
  selectTickIndices,
  SvgTooltipPortal,
  useSvgChartSize,
} from "@/components/charts/svg/SvgChartPrimitives";
import {
  getMetricColor,
  getMetricComparisonColor,
} from "@/lib/chart-data-utils";
import {
  alignIntradaySeriesByTimeOfDay,
  formatHealthDate as formatDate,
  formatHealthDuration as formatDuration,
  getHealthBaselineStatus,
  getHealthHrvReference,
  getHealthHrvValueStatus,
  buildSleepTrendPoints,
  type HealthBaseline,
  type HealthChartPoint,
  type HealthOverviewCard,
  type HealthHrvReferenceStatus,
} from "./health-overview-model";
import { getHealthValueColorClass } from "./health-value-colors";

import {
  SleepIntradayTimeline,
  SLEEP_STAGE_COLORS,
} from "./SleepTimelineChart";

type SleepHoverStage =
  | "unclassifiedSleep"
  | "core"
  | "deep"
  | "rem"
  | "awake"
  | "total"
  | "average"
  | "previous";

type ComparisonPoint = HealthChartPoint & {
  rollingAverage?: number;
  averageSampleCount?: number;
  averageCore?: number;
  averageDeep?: number;
  averageRem?: number;
  averageAwake?: number;
  trendBoundary?: boolean;
  comparisonValue?: number;
  comparisonMin?: number;
  comparisonMax?: number;
  timestamp?: number;
  time?: string;
};

function formatTime(value: string | number, locale: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function formatPointValue(
  card: HealthOverviewCard,
  value: number,
  locale: string,
) {
  if (card.key === "sleep") return formatDuration(value, locale);
  const formatted = new Intl.NumberFormat(locale, {
    maximumFractionDigits: card.key === "spo2" || card.key === "hrv" ? 1 : 0,
  }).format(value);
  return card.latestUnit ? `${formatted} ${card.latestUnit}` : formatted;
}

function formatAxisValue(
  card: HealthOverviewCard,
  value: number,
  locale: string,
) {
  if (!Number.isFinite(value)) return "";
  if (card.key === "sleep") {
    return new Intl.NumberFormat(locale, {
      style: "unit",
      unit: "hour",
      unitDisplay: "narrow",
    }).format(Math.round(value / 3600));
  }
  return new Intl.NumberFormat(locale, {
    notation: Math.abs(value) >= 1000 ? "compact" : "standard",
    maximumFractionDigits: card.key === "spo2" ? 1 : 0,
  }).format(value);
}

function HealthTooltip({
  card,
  locale,
  point,
  intraday,
  baseline,
  sleepStage,
}: {
  sleepStage?: SleepHoverStage | null;
  card: HealthOverviewCard;
  locale: string;
  point?: ComparisonPoint;
  intraday?: boolean;
  baseline?: HealthBaseline | null;
}) {
  const t = useTranslations("HealthOverview");
  if (!point) return null;
  const labels = {
    current: t("chart.current"),
    previous: t("chart.previous"),
    range: t("chart.range"),
    baseline: t("chart.baseline"),
    totalSleep: t("chart.sleepDuration"),
    timeInBed: t("timeInBed"),
    unclassifiedSleep: t("unclassifiedSleep"),
    core: t("chart.core"),
    deep: t("chart.deep"),
    rem: t("chart.rem"),
    awake: t("chart.awake"),
  };
  const rows: Array<{
    color: string;
    label: string;
    value: string;
    hrvStatus?: HealthHrvReferenceStatus;
  }> = [];
  const accentColor = getMetricColor(card.key);
  const comparisonColor = getMetricComparisonColor(card.key);

  if (card.chartKind === "sleep") {
    if (!sleepStage || point.trendBoundary) return null;
    if (sleepStage === "previous") {
      if (point.comparisonValue != null)
        rows.push({
          color: comparisonColor,
          label: labels.previous,
          value: formatDuration(point.comparisonValue, locale),
        });
    } else if (sleepStage === "total") {
      if (point.value != null)
        rows.push({
          color: tokenVisual.sleep.average,
          label:
            point.sleepValueKind === "timeInBed"
              ? labels.timeInBed
              : labels.totalSleep,
          value: formatDuration(point.value, locale),
        });
    } else if (sleepStage === "average") {
      if (point.rollingAverage != null)
        rows.push({
          color: tokenVisual.sleep.average,
          label: t("chart.recentAverage"),
          value: formatDuration(point.rollingAverage, locale),
        });
    } else {
      const average = {
        core: point.averageCore,
        deep: point.averageDeep,
        rem: point.averageRem,
        awake: point.averageAwake,
        unclassifiedSleep:
          point.rollingAverage == null
            ? undefined
            : Math.max(
                0,
                point.rollingAverage -
                  (point.averageCore ?? 0) -
                  (point.averageDeep ?? 0) -
                  (point.averageRem ?? 0),
              ),
      }[sleepStage];
      const actual =
        sleepStage === "unclassifiedSleep" &&
        point.sleepValueKind === "timeInBed"
          ? point.value
          : point[sleepStage];
      const color =
        sleepStage === "unclassifiedSleep"
          ? tokenPalette["slate-400"]
          : tokenVisual.sleep[sleepStage];
      const label =
        sleepStage === "unclassifiedSleep" &&
        point.sleepValueKind === "timeInBed"
          ? labels.timeInBed
          : labels[sleepStage];
      if (actual != null)
        rows.push({ color, label, value: formatDuration(actual, locale) });
      if (average != null)
        rows.push({
          color,
          label: t("chart.recentAverage"),
          value: formatDuration(average, locale),
        });
    }
  } else {
    if (point.value != null) {
      const hrvStatus =
        (card.key === "hrv" || card.key === "restingHeartRate")
          ? getHealthHrvValueStatus(point.value, baseline)
          : undefined;
      rows.push({
        color: accentColor,
        label: hrvStatus
          ? `${labels.current} · ${t(`overview.${hrvStatus === "building" ? "buildingBaseline" : `${hrvStatus}Baseline`}`)}`
          : labels.current,
        value: formatPointValue(card, point.value, locale),
        hrvStatus,
      });
    }
    if (point.comparisonValue != null) {
      rows.push({
        color: comparisonColor,
        label: labels.previous,
        value: formatPointValue(card, point.comparisonValue, locale),
      });
    }
    if (card.chartKind === "range" && point.min != null && point.max != null) {
      rows.push({
        color: accentColor,
        label: labels.range,
        value: `${formatPointValue(card, point.min, locale)} – ${formatPointValue(card, point.max, locale)}`,
      });
    }
  }

  if (baseline) {
    rows.push({
      color: comparisonColor,
      label: labels.baseline,
      value: `${formatPointValue(card, baseline.lower, locale)} – ${formatPointValue(card, baseline.upper, locale)}`,
    });
  }

  if (rows.length === 0) return null;
  return (
    <div className="grid min-w-32 gap-2 rounded-popover bg-popover px-3 py-2 text-caption text-popover-foreground shadow-popover">
      <div className="font-medium">
        {intraday && point.time
          ? formatTime(point.time, locale)
          : formatDate(point.date, locale, true)}
      </div>
      {rows.map((row) => (
        <div
          key={row.label}
          className="flex items-center justify-between gap-4"
        >
          <span className="flex items-center gap-2 text-muted-foreground">
            <span
              className={`h-2.5 w-2.5 rounded-micro ${row.hrvStatus ? getHealthValueColorClass(card.key, row.hrvStatus, locale) : ""}`}
              style={{
                backgroundColor: row.hrvStatus ? "currentColor" : row.color,
              }}
            />
            {row.label}
          </span>
          <span className="font-mono font-medium tabular-nums text-foreground">
            {row.value}
          </span>
        </div>
      ))}
    </div>
  );
}

function alignDailyPoints(
  currentPoints: HealthChartPoint[],
  previousPoints: HealthChartPoint[],
): ComparisonPoint[] {
  return currentPoints.map((point, index) => {
    const previous = previousPoints[index];
    return {
      ...point,
      comparisonValue: previous?.value,
      comparisonMin: previous?.min,
      comparisonMax: previous?.max,
    };
  });
}

function alignIntradayPoints(intraday: HealthIntradayResponse): ComparisonPoint[] {
  return alignIntradaySeriesByTimeOfDay(intraday).map((point) => ({
    date: point.date,
    time: point.time,
    value: point.value,
    comparisonValue: point.comparisonValue,
  }));
}

function averagePointValue(values: Array<number | undefined>) {
  let total = 0;
  let count = 0;
  for (const value of values) {
    if (value == null || !Number.isFinite(value)) continue;
    total += value;
    count += 1;
  }
  return count > 0 ? total / count : undefined;
}

// A table retains its minimum content width in WebKit, even with sr-only.
// Clip its wrapper so hidden columns cannot widen a mobile detail sheet.
function ScreenReaderTable({ children }: { children: ReactNode }) {
  return (
    <div className="sr-only">
      <table>{children}</table>
    </div>
  );
}

function LatestValueSummary({
  card,
  locale,
  currentPoints,
  previousPoints,
  intraday,
  hidePrimaryValue = false,
}: {
  card: HealthOverviewCard;
  locale: string;
  currentPoints: HealthChartPoint[];
  previousPoints: HealthChartPoint[];
  intraday?: HealthIntradayResponse;
  hidePrimaryValue?: boolean;
}) {
  const current =
    averagePointValue(intraday?.current.map((point) => point.value) ?? []) ??
    averagePointValue(currentPoints.map((point) => point.value));
  const previous =
    averagePointValue(intraday?.previous.map((point) => point.value) ?? []) ??
    averagePointValue(previousPoints.map((point) => point.value));
  const delta = current != null && previous != null ? current - previous : null;
  const arrow =
    delta == null || Math.abs(delta) < 0.05 ? "→" : delta > 0 ? "↑" : "↓";
  const date = intraday?.currentDate ?? currentPoints.at(-1)?.date;
  const t = useTranslations("HealthOverview");

  const hrvReference =
    card.key === "hrv" ? getHealthHrvReference(card, current, date) : null;
  const valueColor = getHealthValueColorClass(card.key, hrvReference?.status, locale);
  const hrvStatusLabel = hrvReference
    ? t(
        `overview.${hrvReference.status === "building" ? "buildingBaseline" : `${hrvReference.status}Baseline`}`,
      )
    : null;

  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center">
      {!hidePrimaryValue ? (
        <div className="flex items-baseline gap-2 pc:in-data-overview-column:gap-1">
          <span
            className={`font-mono text-4xl font-semibold tabular-nums pc:in-data-overview-column:font-sans pc:in-data-overview-column:text-display ${valueColor}`}
            data-health-value={card.key}
          >
            {current == null
              ? "—"
              : new Intl.NumberFormat(locale, {
                  maximumFractionDigits: card.key === "hrv" ? 1 : 0,
                }).format(hrvReference?.value ?? current)}
          </span>
          <span className="text-sm text-muted-foreground pc:in-data-overview-column:text-caption">
            {card.latestUnit}
          </span>
        </div>
      ) : null}
      {hrvStatusLabel ? (
        <p
          className={`text-mobile-caption pc:text-xs ${valueColor}`}
          data-health-status={hrvReference?.status}
        >
          {hrvStatusLabel}
          {hrvReference?.baseline ? (
            <span className="ml-2 text-muted-foreground">
              {new Intl.NumberFormat(locale, {
                maximumFractionDigits: 1,
              }).format(hrvReference.baseline.lower)}
              –
              {new Intl.NumberFormat(locale, {
                maximumFractionDigits: 1,
              }).format(hrvReference.baseline.upper)}{" "}
              {card.latestUnit}
            </span>
          ) : null}
        </p>
      ) : null}
      <div className={`flex items-center gap-2 text-mobile-caption pc:text-xs ${comparisonClass(locale,delta)}`}>
        <span
          className="inline-flex min-w-7 items-center justify-center rounded-badge bg-muted px-2 py-1 font-mono text-body font-semibold"
          aria-hidden="true"
        >
          {arrow}
        </span>
        <span>
          {delta == null
            ? t("chart.noPreviousDay")
            : t("chart.comparison", {
                value: new Intl.NumberFormat(locale, {
                  minimumFractionDigits: Math.abs(delta) >= 10 ? 0 : 1,
                  maximumFractionDigits: Math.abs(delta) >= 10 ? 0 : 1,
                }).format(Math.abs(delta)),
                unit: card.latestUnit,
              })}
        </span>
      </div>
      {date ? (
        <time
          dateTime={date}
          className="text-caption text-muted-foreground"
        >
          {formatDate(date.slice(0, 10), locale, true)}
        </time>
      ) : null}
    </div>
  );
}

function BaselineDot({
  locale,
  cx,
  cy,
  value,
  baseline,
  accentColor,
  metricKey,
  date,
  radius = 3.75,
}: {
  cx?: number;
  cy?: number;
  value?: number;
  baseline?: HealthBaseline | null;
  accentColor: string;
  locale: string;
  metricKey?: HealthOverviewCard["key"];
  date?: string;
  radius?: number;
}) {
  if (cx == null || cy == null || value == null) return null;
  const status = baseline ? getHealthBaselineStatus(value, baseline) : null;
  const hrvStatus =
    metricKey === "hrv" || metricKey === "restingHeartRate" ? getHealthHrvValueStatus(value, baseline) : undefined;
  return (
    <circle
      cx={cx}
      cy={cy}
      r={radius}
      className={
        hrvStatus && metricKey ? getHealthValueColorClass(metricKey, hrvStatus, locale) : undefined
      }
      fill={
        hrvStatus
          ? "currentColor"
          : status === "within"
            ? accentColor
            : "hsl(var(--amber-500))"
      }
      data-health-point-status={hrvStatus}
      data-health-point-date={date}
      stroke="var(--card)"
      strokeWidth={1.5}
    />
  );
}

type HealthMetricMiniChartProps = {
  card: HealthOverviewCard;
  locale: string;
  rangeDays: HealthRange;
  currentPoints: HealthChartPoint[];
  previousPoints: HealthChartPoint[];
  baseline?: HealthBaseline | null;
  intraday?: HealthIntradayResponse;
  sleepByDay?: boolean;
  span?: 1 | 2;
  hideLatestPrimaryValue?: boolean;
};

export function HealthMetricMiniChart(props: HealthMetricMiniChartProps) {
  const { card, rangeDays, intraday, locale, span } = props;
  if (rangeDays === "latest" && card.key === "sleep" && intraday?.current.length) {
    return <SleepIntradayTimeline intraday={intraday} locale={locale} span={span} />;
  }
  if (
    rangeDays === "latest" &&
    (card.key === "hrv" || card.key === "restingHeartRate")
  ) {
    return (
      <LatestValueSummary
        card={card}
        locale={locale}
        currentPoints={props.currentPoints}
        previousPoints={props.previousPoints}
        intraday={card.key === "hrv" ? undefined : intraday}
        hidePrimaryValue={props.hideLatestPrimaryValue}
      />
    );
  }

  // The plot owns its observer. Summaries and timelines have no plot node.
  return <HealthMetricPlot {...props} key={card.key + rangeDays} />;
}

function HealthMetricPlot({
  card,
  locale,
  rangeDays,
  currentPoints,
  previousPoints,
  baseline,
  intraday,
  sleepByDay = false,
}: HealthMetricMiniChartProps) {
  const t = useTranslations("HealthOverview");
  const [hoveredSleepStage, setHoveredSleepStage] =
    useState<SleepHoverStage | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const { ref, size } = useSvgChartSize(420, 200);
  const barId = `health-bar-${useId().replace(/:/g, "")}`;

  const hasIntraday = intraday != null && intraday.current.length > 0;
  const isIntraday = rangeDays === "latest" && hasIntraday;
  const hrvIntraday = isIntraday && card.key === "hrv";
  const usesPersonalBaseline =
    rangeDays !== "latest" &&
    (card.key === "hrv" || card.key === "restingHeartRate");
  const sleepTrend =
    card.chartKind === "sleep" && rangeDays !== "latest" && !sleepByDay;
  const trendPoints: ComparisonPoint[] = sleepTrend
    ? buildSleepTrendPoints(currentPoints, card.points).map((point) => ({
        ...point,
        timestamp: Date.parse(`${point.date}T00:00:00Z`),
      }))
    : [];
  const boundary = (point: ComparisonPoint, side: number): ComparisonPoint => ({
    ...point,
    timestamp: (point.timestamp ?? 0) + side * 43_200_000,
    trendBoundary: true,
    value: 0,
    core: 0,
    deep: 0,
    rem: 0,
    awake: 0,
    unclassifiedSleep: 0,
  });
  const data: ComparisonPoint[] = sleepTrend
    ? trendPoints.length
      ? [
          boundary(trendPoints[0], -1),
          ...trendPoints,
          boundary(trendPoints.at(-1)!, 1),
        ]
      : []
    : usesPersonalBaseline
      ? currentPoints
      : hrvIntraday
        ? intraday!.current.map((point) => ({
            date: intraday!.currentDate,
            time: point.time,
            timestamp: Date.parse(point.time),
            value: point.value,
          }))
        : isIntraday
          ? alignIntradayPoints(intraday!)
          : alignDailyPoints(currentPoints, previousPoints);

  const accentColor = getMetricColor(card.key);
  const comparisonColor = getMetricComparisonColor(card.key);
  const showDailyDots =
    card.chartKind === "sleep" || card.key === "hrv" || data.length === 1;

  const sleepAxis = card.chartKind === "sleep";
  const isContinuousNumericX = hrvIntraday || sleepTrend;
  const isBarLike = card.chartKind === "bar" || card.chartKind === "sleep" || card.chartKind === "range";

  const xTimestamps = isContinuousNumericX
    ? data.map((d) => d.timestamp ?? 0)
    : [];
  const minTs = xTimestamps.length ? Math.min(...xTimestamps) : 0;
  const maxTs = xTimestamps.length ? Math.max(...xTimestamps) : 1;
  const tsSpan = Math.max(1, maxTs - minTs);

  // Compute Y domain
  const yValues: number[] = [];
  for (const pt of data) {
    if (card.chartKind === "sleep") {
      const unclassified =
        pt.sleepValueKind === "timeInBed"
          ? (pt.value ?? 0)
          : (pt.unclassifiedSleep ?? 0);
      const stackTotal =
        unclassified +
        (pt.core ?? 0) +
        (pt.deep ?? 0) +
        (pt.rem ?? 0) +
        (pt.awake ?? 0);
      if (stackTotal > 0) yValues.push(stackTotal);
      if (pt.comparisonValue != null) yValues.push(pt.comparisonValue);
      if (pt.rollingAverage != null) yValues.push(pt.rollingAverage);
      if (sleepTrend && pt.rollingAverage != null) {
        const avgStack =
          Math.max(
            0,
            pt.rollingAverage -
              (pt.averageCore ?? 0) -
              (pt.averageDeep ?? 0) -
              (pt.averageRem ?? 0),
          ) +
          (pt.averageCore ?? 0) +
          (pt.averageDeep ?? 0) +
          (pt.averageRem ?? 0) +
          (pt.averageAwake ?? 0);
        yValues.push(avgStack);
      }
    } else {
      if (pt.value != null && Number.isFinite(pt.value)) yValues.push(pt.value);
      if (pt.comparisonValue != null && Number.isFinite(pt.comparisonValue)) {
        yValues.push(pt.comparisonValue);
      }
      if (card.chartKind === "range") {
        if (pt.min != null && Number.isFinite(pt.min)) yValues.push(pt.min);
        if (pt.max != null && Number.isFinite(pt.max)) yValues.push(pt.max);
      }
    }
  }
  if (usesPersonalBaseline && baseline) {
    yValues.push(baseline.lower, baseline.upper, baseline.center);
  }

  const rawMin = yValues.length ? Math.min(...yValues) : 0;
  const rawMax = yValues.length ? Math.max(...yValues) : 10;
  const zeroBased = card.chartKind === "bar" || card.chartKind === "sleep";
  const yPad = zeroBased ? 0 : Math.max(1, (rawMax - rawMin) * 0.12);
  const { min: yMin, max: yMax, ticks: yTicks } = computeNiceTicks(
    zeroBased ? 0 : rawMin - yPad,
    zeroBased ? Math.max(1, rawMax) : rawMax + yPad,
    4,
  );
  const tickLabels = yTicks.map(tick => formatAxisValue(card, tick, locale));
  const tickWidth = useTickWidth(ref, tickLabels, size.width);
  const margin = { top: 10, right: 3, bottom: 23, left: 3 };
  const gridW = Math.max(1, size.width - margin.left - margin.right);
  const plotH = Math.max(1, size.height - margin.top - margin.bottom);
  const slots = isBarLike && !isContinuousNumericX;
  const markRadius = card.chartKind === "bar" ? overviewBars.barMaxWidth + 2 : slots ? 8 : 5;
  const inset = slots
    ? inlineAxisInset(gridW, data.length, tickWidth + markRadius + 6)
    : tickWidth + markRadius + 6;
  const start = margin.left + inset;
  const plotW = Math.max(1, gridW - inset - (slots ? 0 : 15));
  const slotW = plotW / Math.max(1, data.length);
  const xPos = (idx: number) => {
    if (data.length <= 1) return start + plotW / 2;
    if (isContinuousNumericX) return start + (((data[idx]?.timestamp ?? minTs) - minTs) / tsSpan) * plotW;
    return start + (slots ? (idx + 0.5) * slotW : idx * plotW / (data.length - 1));
  };
  const ySpan = Math.max(1e-6, yMax - yMin);
  const yPos = (val: number) =>
    margin.top + plotH - ((val - yMin) / ySpan) * plotH;

  const formatXTick = (pt: ComparisonPoint) =>
    isIntraday && pt.time
      ? formatTime(pt.time, locale)
      : formatDate(
          sleepTrend && pt.timestamp != null
            ? new Date(pt.timestamp).toISOString().slice(0, 10)
            : pt.date,
          locale,
        );

  // Choose X tick indices (skip trendBoundary endpoints)
  const tickCandidateIndices = sleepTrend
    ? data
        .map((pt, i) => (pt.trendBoundary ? -1 : i))
        .filter((i) => i >= 0)
    : data.map((_, i) => i);
  const pickedOffsets = selectTickIndices(
    tickCandidateIndices.length,
    plotW,
    sleepAxis ? 34 : 48,
    true,
  );
  const xTickIndices = pickedOffsets.map((offset) => tickCandidateIndices[offset]);

  const hoveredPoint = hoverIdx != null ? data[hoverIdx] : undefined;
  const hoverX = hoverIdx != null ? xPos(hoverIdx) : 0;

  const renderSharedAxesAndGrid = () => (
    <>
      {yTicks.map((tick, index) => {
        const y = yPos(tick);
        return (
          <g key={tick}>
            <line
              x1={margin.left}
              x2={margin.left + gridW}
              y1={y}
              y2={y}
              stroke="currentColor"
              strokeOpacity={isBarLike ? 0.1 : 0.05}
              strokeDasharray={isBarLike ? "2 3" : undefined}
            />
            <text
              data-chart-y=""
              x={margin.left + 1}
              y={y + 3}
              textAnchor="start"
              pointerEvents="none"
              fontSize={10}
              fill="currentColor"
              fillOpacity={0.72}
            >
              {tickLabels[index]}
            </text>
          </g>
        );
      })}
      {xTickIndices.map((idx) => {
        const pt = data[idx];
        if (!pt) return null;
        return (
          <text
            key={`${pt.date}-${idx}`}
            x={xPos(idx)}
            y={margin.top + plotH + 17}
            textAnchor="middle"
            fontSize={10}
            fill="currentColor"
            fillOpacity={0.72}
          >
            {formatXTick(pt)}
          </text>
        );
      })}
      {hoverIdx != null ? (
        <line
          x1={hoverX}
          x2={hoverX}
          y1={margin.top}
          y2={margin.top + plotH}
          stroke="var(--muted-foreground)"
          strokeDasharray="3 3"
          strokeOpacity={0.45}
        />
      ) : null}
    </>
  );

  const renderComparisonLine = () => {
    const pts = data.map((pt, idx) =>
      pt.comparisonValue != null && Number.isFinite(pt.comparisonValue)
        ? { x: xPos(idx), y: yPos(pt.comparisonValue), idx }
        : null,
    );
    const d = buildMonotonePath(pts);
    return (
      <g>
        {d ? (
          <path
            d={d}
            fill="none"
            stroke={comparisonColor}
            strokeWidth={1.5}
            strokeDasharray="5 4"
            strokeLinecap="round"
          />
        ) : null}
        {showDailyDots
          ? pts.map((pt) =>
              pt ? (
                <circle
                  key={`cmp-${pt.idx}`}
                  cx={pt.x}
                  cy={pt.y}
                  r={hoverIdx === pt.idx ? 4 : 3}
                  fill={comparisonColor}
                />
              ) : null,
            )
          : null}
      </g>
    );
  };

  const renderHitOverlays = (onEnterIdx?: (idx: number) => void) =>
    data.map((pt, idx) => {
      if (pt.trendBoundary) return null;
      const cx = xPos(idx);
      const left = idx ? (cx + xPos(idx - 1)) / 2 : margin.left;
      const right = idx < data.length - 1 ? (cx + xPos(idx + 1)) / 2 : margin.left + gridW;
      return (
        <rect
          key={`hit-${pt.date}-${idx}`}
          x={left}
          y={margin.top}
          width={Math.max(0, right - left)}
          height={plotH}
          fill="transparent"
          onMouseEnter={() => {
            setHoverIdx(idx);
            onEnterIdx?.(idx);
          }}
        />
      );
    });

  // 1. Sleep chart
  if (card.chartKind === "sleep") {
    const sleepColors = {
      unclassifiedSleep: tokenPalette["slate-400"],
      core: SLEEP_STAGE_COLORS.core,
      deep: SLEEP_STAGE_COLORS.deep,
      rem: SLEEP_STAGE_COLORS.rem,
      awake: SLEEP_STAGE_COLORS.awake,
    };
    const sleepTablePoints: ComparisonPoint[] = sleepTrend ? trendPoints : data;
    const sleepBarW = Math.min(
      overviewBars.barMaxWidth,
      sleepTrend
        ? Math.max(1, plotW / Math.max(1, trendPoints.length) * overviewBars.barWidthFactor)
        : slotW * 0.34,
    );

    const sleepAvgLayers = sleepTrend
      ? (["unclassified", "core", "deep", "rem", "awake"] as const).map(
          (layerKey, layerIdx) => {
            const fill =
              layerKey === "unclassified"
                ? tokenPalette["slate-400"]
                : SLEEP_STAGE_COLORS[layerKey];
            const fillOpacity = layerKey === "unclassified" ? 0.14 : 0.16;
            const bandPts = data.map((pt, idx) => {
              if (pt.rollingAverage == null) return null;
              const u = Math.max(
                0,
                pt.rollingAverage -
                  (pt.averageCore ?? 0) -
                  (pt.averageDeep ?? 0) -
                  (pt.averageRem ?? 0),
              );
              const vals = [
                u,
                pt.averageCore ?? 0,
                pt.averageDeep ?? 0,
                pt.averageRem ?? 0,
                pt.averageAwake ?? 0,
              ];
              let lo = 0;
              for (let k = 0; k < layerIdx; k++) lo += vals[k];
              const hi = lo + vals[layerIdx];
              return { x: xPos(idx), yLow: yPos(lo), yHigh: yPos(hi) };
            });
            return {
              key: layerKey,
              fill,
              fillOpacity,
              d: buildBandAreaPath(bandPts, true),
            };
          },
        )
      : [];

    const rollingAvgPts = sleepTrend
      ? data.map((pt, idx) =>
          pt.rollingAverage != null && Number.isFinite(pt.rollingAverage)
            ? { x: xPos(idx), y: yPos(pt.rollingAverage), pt, idx }
            : null,
        )
      : [];

    return (
      <div
        className="h-full"
        onFocusCapture={(event) => {
          if ((event.target as Element).matches(":focus-visible"))
            setHoveredSleepStage(sleepTrend ? "average" : "total");
        }}
        onKeyDownCapture={(event) => {
          if (event.key.startsWith("Arrow"))
            setHoveredSleepStage(sleepTrend ? "average" : "total");
        }}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null))
            setHoveredSleepStage(null);
        }}
      >
        <ScreenReaderTable>
          <caption>
            {t("chart.sleep")}
            {sleepTrend ? ` · ${t("chart.recentAverage")}` : ""}
          </caption>
          <thead>
            <tr>
              <th scope="col">{t("chart.current")}</th>
              <th scope="col">{t("chart.sleep")}</th>
              <th scope="col">{t("unclassifiedSleep")}</th>
              <th scope="col">
                {t(sleepTrend ? "chart.recentAverage" : "chart.previous")}
              </th>
              {(["core", "deep", "rem", "awake"] as const).map((stage) => (
                <th key={stage} scope="col">
                  {t(`chart.${stage}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sleepTablePoints.map((point) => (
              <tr key={point.date}>
                <th scope="row">{formatDate(point.date, locale, true)}</th>
                <td>
                  {point.sleepValueKind === "timeInBed"
                    ? t("timeInBed")
                    : t("chart.sleepDuration")}{" "}
                  {point.value == null
                    ? "—"
                    : formatDuration(point.value, locale)}
                </td>
                <td>
                  {point.unclassifiedSleep == null
                    ? "—"
                    : formatDuration(point.unclassifiedSleep, locale)}
                </td>
                <td>
                  {(sleepTrend
                    ? point.rollingAverage
                    : point.comparisonValue) == null
                    ? "—"
                    : formatDuration(
                        (sleepTrend
                          ? point.rollingAverage
                          : point.comparisonValue)!,
                        locale,
                      )}
                </td>
                {(["core", "deep", "rem", "awake"] as const).map((stage) => {
                  const average = {
                    core: point.averageCore,
                    deep: point.averageDeep,
                    rem: point.averageRem,
                    awake: point.averageAwake,
                  }[stage];
                  return (
                    <td key={stage}>
                      {point[stage] == null
                        ? "—"
                        : formatDuration(point[stage]!, locale)}
                      {average == null
                        ? ""
                        : ` · ${t("chart.recentAverage")}: ${formatDuration(average, locale)}`}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </ScreenReaderTable>

        <div
          ref={ref}
          data-health-chart="sleep"
          className="relative h-full w-full select-none tabular-nums"
          onMouseLeave={() => {
            setHoverIdx(null);
            setHoveredSleepStage(null);
          }}
        >
          <svg
            aria-hidden="true"
            width={size.width}
            height={size.height}
            viewBox={`0 0 ${size.width} ${size.height}`}
            className="block h-full w-full overflow-visible"
          >
            <defs>
              {Object.entries(sleepColors).map(([key, color]) => (
                <OverviewBarGradient key={key} id={`${barId}-${key}`} color={color} />
              ))}
            </defs>
            {renderSharedAxesAndGrid()}

            {/* Stacked rolling-average area bands for sleep trend */}
            {sleepAvgLayers.map((layer) =>
              layer.d ? (
                <path
                  key={layer.key}
                  d={layer.d}
                  fill={layer.fill}
                  fillOpacity={layer.fillOpacity}
                />
              ) : null,
            )}

            {/* Sleep stacked bars (+ comparison bar when not in trend mode) */}
            {data.map((pt, idx) => {
              if (pt.trendBoundary) return null;
              const cx = xPos(idx);
              const pairGap = 2;
              const stackX = sleepTrend
                ? cx - sleepBarW / 2
                : cx + pairGap / 2;
              const prevX = cx - sleepBarW - pairGap / 2;

              const stages = (Object.keys(sleepColors) as (keyof typeof sleepColors)[])
                .map((key) => ({
                  key,
                  val: key === "unclassifiedSleep" && pt.sleepValueKind === "timeInBed"
                    ? pt.value ?? 0
                    : pt[key] ?? 0,
                }))
                .filter(({ val }) => val > 0);

              let acc = 0;
              return (
                <g key={`${pt.date}-${idx}`}>
                  {!sleepTrend &&
                  pt.comparisonValue != null &&
                  pt.comparisonValue > 0 ? (
                    <path
                      d={buildRoundedRectPath(
                        prevX,
                        yPos(pt.comparisonValue),
                        sleepBarW,
                        Math.max(0, yPos(0) - yPos(pt.comparisonValue)),
                        [overviewBars.barRadius, overviewBars.barRadius, 0, 0],
                      )}
                      fill={comparisonColor}
                      onMouseEnter={() => {
                        setHoverIdx(idx);
                        setHoveredSleepStage("previous");
                      }}
                    />
                  ) : null}
                  {stages.map((st, stageIndex) => {
                    const isTop = stageIndex === stages.length - 1;
                    const yBot = yPos(acc);
                    acc += st.val;
                    const yTop = yPos(acc);
                    const h = Math.max(0, yBot - yTop);
                    if (h <= 0) return null;
                    return (
                      <path
                        key={st.key}
                        d={buildRoundedRectPath(
                          stackX,
                          yTop,
                          sleepBarW,
                          h,
                          isTop
                            ? [overviewBars.barRadius, overviewBars.barRadius, 0, 0]
                            : [0, 0, 0, 0],
                        )}
                        fill={`url(#${barId}-${st.key})`}
                        stroke={st.key === "awake" ? "var(--chart-grid)" : undefined}
                        strokeWidth={0.6}
                        onMouseEnter={() => {
                          setHoverIdx(idx);
                          setHoveredSleepStage(st.key);
                        }}
                      />
                    );
                  })}
                </g>
              );
            })}

            {/* Rolling average line */}
            {sleepTrend ? (
              <g>
                <path
                  d={buildMonotonePath(rollingAvgPts)}
                  fill="none"
                  stroke={tokenVisual.sleep.average}
                  strokeWidth={2}
                  strokeLinecap="round"
                />
                {rollingAvgPts.map((item) =>
                  item && !item.pt.trendBoundary ? (
                    <circle
                      key={`avg-${item.idx}`}
                      cx={item.x}
                      cy={item.y}
                      r={hoverIdx === item.idx ? 4 : 3}
                      fill={tokenVisual.sleep.average}
                      onMouseEnter={() => {
                        setHoverIdx(item.idx);
                        setHoveredSleepStage("average");
                      }}
                    />
                  ) : null,
                )}
              </g>
            ) : null}
          </svg>

          {hoveredPoint && hoveredSleepStage ? (
            <SvgTooltipPortal
              x={hoverX}
              y={margin.top + 4}
              containerWidth={size.width}
              containerHeight={size.height}
            >
              <HealthTooltip
                card={card}
                locale={locale}
                point={hoveredPoint}
                intraday={isIntraday}
                sleepStage={hoveredSleepStage}
              />
            </SvgTooltipPortal>
          ) : null}
        </div>
      </div>
    );
  }

  // 2. Personal baseline scatter (HRV & resting heart rate)
  if (usesPersonalBaseline) {
    const latestValue =
      card.key === "hrv"
        ? averagePointValue(currentPoints.map((point) => point.value))
        : currentPoints.at(-1)?.value;
    const status =
      latestValue == null || baseline == null
        ? null
        : (card.key === "hrv" || card.key === "restingHeartRate")
          ? getHealthHrvValueStatus(latestValue, baseline)
          : getHealthBaselineStatus(latestValue, baseline);
    const statusLabel =
      baseline == null || status == null || status === "building"
        ? t("chart.buildingBaseline")
        : status === "within"
          ? t("chart.withinBaseline")
          : status === "above"
            ? t("chart.aboveBaseline")
            : t("chart.belowBaseline");

    return (
      <div className="h-full">
        {card.key === "hrv" ? (
          <ScreenReaderTable>
            <caption>
              {t("overview.hrv")} · {t("chart.baseline")}
              {baseline
                ? ` ${formatPointValue(card, baseline.lower, locale)} – ${formatPointValue(card, baseline.upper, locale)}`
                : ""}
            </caption>
            <thead>
              <tr>
                <th scope="col">{t("chart.current")}</th>
                <th scope="col">{t("overview.hrv")}</th>
                <th scope="col">{t("chart.baseline")}</th>
              </tr>
            </thead>
            <tbody>
              {currentPoints.map((point) => {
                const pointStatus = getHealthHrvValueStatus(
                  point.value,
                  baseline,
                );
                return (
                  <tr key={point.date}>
                    <th scope="row">{formatDate(point.date, locale, true)}</th>
                    <td>
                      {point.value == null
                        ? "—"
                        : formatPointValue(card, point.value, locale)}
                    </td>
                    <td>
                      {t(
                        `overview.${pointStatus === "building" ? "buildingBaseline" : `${pointStatus}Baseline`}`,
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </ScreenReaderTable>
        ) : null}
        <div
          ref={ref}
          data-health-chart="baseline"
          className="relative h-full w-full select-none tabular-nums"
          role="img"
          aria-label={statusLabel}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <svg
            aria-hidden="true"
            width={size.width}
            height={size.height}
            viewBox={`0 0 ${size.width} ${size.height}`}
            className="block h-full w-full overflow-visible"
          >
            {renderSharedAxesAndGrid()}
            {baseline ? (
              <>
                <rect
                  x={margin.left}
                  y={Math.min(yPos(baseline.lower), yPos(baseline.upper))}
                  width={gridW}
                  height={Math.abs(yPos(baseline.upper) - yPos(baseline.lower))}
                  fill={accentColor}
                  fillOpacity={0.1}
                />
                <line
                  x1={margin.left}
                  x2={margin.left + gridW}
                  y1={yPos(baseline.center)}
                  y2={yPos(baseline.center)}
                  stroke={accentColor}
                  strokeDasharray="4 4"
                  strokeOpacity={0.55}
                />
              </>
            ) : null}
            {data.map((pt, idx) =>
              pt.value != null ? (
                <BaselineDot
                  locale={locale}
                  key={`${pt.date}-${idx}`}
                  cx={xPos(idx)}
                  cy={yPos(pt.value)}
                  value={pt.value}
                  baseline={baseline}
                  accentColor={accentColor}
                  metricKey={card.key}
                  date={pt.date}
                  radius={hoverIdx === idx ? 5 : 3.75}
                />
              ) : null,
            )}
            {renderHitOverlays()}
          </svg>

          {hoveredPoint ? (
            <SvgTooltipPortal
              x={hoverX}
              y={margin.top + 4}
              containerWidth={size.width}
              containerHeight={size.height}
            >
              <HealthTooltip
                card={card}
                locale={locale}
                point={hoveredPoint}
                intraday={isIntraday}
                baseline={baseline}
              />
            </SvgTooltipPortal>
          ) : null}
        </div>
      </div>
    );
  }

  // 3. Range chart (floating [min, max] bars + value line + comparison line)
  if (card.chartKind === "range") {
    const rangeBarW = Math.max(4, Math.min(16, slotW * 0.42));
    const valuePts = data.map((pt, idx) =>
      pt.value != null && Number.isFinite(pt.value)
        ? { x: xPos(idx), y: yPos(pt.value), idx }
        : null,
    );
    return (
      <div
        ref={ref}
        data-health-chart="range"
        className="relative h-full w-full select-none tabular-nums"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <svg
          aria-hidden="true"
          width={size.width}
          height={size.height}
          viewBox={`0 0 ${size.width} ${size.height}`}
          className="block h-full w-full overflow-visible"
        >
          {renderSharedAxesAndGrid()}
          {data.map((pt, idx) => {
            if (pt.min == null || pt.max == null) return null;
            const yTop = yPos(pt.max);
            const yBot = yPos(pt.min);
            const h = Math.max(2, yBot - yTop);
            return (
              <rect
                key={`rng-${pt.date}-${idx}`}
                x={xPos(idx) - rangeBarW / 2}
                y={yTop}
                width={rangeBarW}
                height={h}
                rx={4}
                ry={4}
                fill={accentColor}
                fillOpacity={0.21}
              />
            );
          })}
          <path
            d={buildMonotonePath(valuePts)}
            fill="none"
            stroke={accentColor}
            strokeWidth={2}
            strokeLinecap="round"
          />
          {data.length === 1 && valuePts[0] ? (
            <circle
              cx={valuePts[0].x}
              cy={valuePts[0].y}
              r={3}
              fill={accentColor}
            />
          ) : null}
          {hoverIdx != null && valuePts[hoverIdx] ? (
            <circle
              cx={valuePts[hoverIdx]!.x}
              cy={valuePts[hoverIdx]!.y}
              r={4}
              fill={accentColor}
              stroke="var(--card)"
              strokeWidth={2}
            />
          ) : null}
          {renderComparisonLine()}
          {renderHitOverlays()}
        </svg>

        {hoveredPoint ? (
          <SvgTooltipPortal
            x={hoverX}
            y={margin.top + 4}
            containerWidth={size.width}
            containerHeight={size.height}
          >
            <HealthTooltip
              card={card}
              locale={locale}
              point={hoveredPoint}
              intraday={isIntraday}
            />
          </SvgTooltipPortal>
        ) : null}
      </div>
    );
  }

  // 4. Grouped bar chart (comparison + current)
  if (card.chartKind === "bar") {
    const pairGap = 2;
    const barW = Math.max(1, Math.min(overviewBars.barMaxWidth, (slotW * 0.72 - pairGap) / 2));
    const groupW = barW * 2 + pairGap;
    return (
      <div
        ref={ref}
        data-health-chart="bar"
        className="relative h-full w-full select-none tabular-nums"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <svg
          aria-hidden="true"
          width={size.width}
          height={size.height}
          viewBox={`0 0 ${size.width} ${size.height}`}
          className="block h-full w-full overflow-visible"
        >
          <defs>
            <OverviewBarGradient id={barId} color={accentColor} />
          </defs>
          {renderSharedAxesAndGrid()}
          {data.map((pt, idx) => {
            const left = xPos(idx) - groupW / 2;
            const cmpH =
              pt.comparisonValue != null && pt.comparisonValue > 0
                ? Math.max(0, yPos(0) - yPos(pt.comparisonValue))
                : 0;
            const curH =
              pt.value != null && pt.value > 0
                ? Math.max(0, yPos(0) - yPos(pt.value))
                : 0;
            return (
              <g key={`bar-${pt.date}-${idx}`}>
                {cmpH > 0 ? (
                  <path
                    d={buildRoundedRectPath(
                      left,
                      yPos(pt.comparisonValue!),
                      barW,
                      cmpH,
                      [overviewBars.barRadius, overviewBars.barRadius, 0, 0],
                    )}
                    fill={comparisonColor}
                  />
                ) : null}
                {curH > 0 ? (
                  <path
                    d={buildRoundedRectPath(
                      left + barW + pairGap,
                      yPos(pt.value!),
                      barW,
                      curH,
                      [overviewBars.barRadius, overviewBars.barRadius, 0, 0],
                    )}
                    fill={`url(#${barId})`}
                  />
                ) : null}
              </g>
            );
          })}
          {renderHitOverlays()}
        </svg>

        {hoveredPoint ? (
          <SvgTooltipPortal
            x={hoverX}
            y={margin.top + 4}
            containerWidth={size.width}
            containerHeight={size.height}
          >
            <HealthTooltip
              card={card}
              locale={locale}
              point={hoveredPoint}
              intraday={isIntraday}
            />
          </SvgTooltipPortal>
        ) : null}
      </div>
    );
  }

  // 5. Default line chart (+ HRV intraday scatter)
  const linePts = data.map((pt, idx) =>
    pt.value != null && Number.isFinite(pt.value)
      ? { x: xPos(idx), y: yPos(pt.value), idx }
      : null,
  );
  const mainPath = hrvIntraday ? "" : buildMonotonePath(linePts);

  return (
    <div
      ref={ref}
      data-health-chart="line"
      className="relative h-full w-full select-none tabular-nums"
      onMouseLeave={() => setHoverIdx(null)}
    >
      <svg
        aria-hidden="true"
        width={size.width}
        height={size.height}
        viewBox={`0 0 ${size.width} ${size.height}`}
        className="block h-full w-full overflow-visible"
      >
        {renderSharedAxesAndGrid()}
        {mainPath ? (
          <path
            d={mainPath}
            fill="none"
            stroke={accentColor}
            strokeWidth={2}
            strokeLinecap="round"
          />
        ) : null}
        {showDailyDots
          ? linePts.map((pt) =>
              pt ? (
                <circle
                  key={`pt-${pt.idx}`}
                  cx={pt.x}
                  cy={pt.y}
                  r={hoverIdx === pt.idx ? 4 : 3}
                  fill={accentColor}
                />
              ) : null,
            )
          : null}
        {!showDailyDots && hoverIdx != null && linePts[hoverIdx] ? (
          <circle
            cx={linePts[hoverIdx]!.x}
            cy={linePts[hoverIdx]!.y}
            r={4}
            fill={accentColor}
            stroke="var(--card)"
            strokeWidth={2}
          />
        ) : null}
        {renderComparisonLine()}
        {renderHitOverlays()}
      </svg>

      {hoveredPoint ? (
        <SvgTooltipPortal
          x={hoverX}
          y={margin.top + 4}
          containerWidth={size.width}
          containerHeight={size.height}
        >
          <HealthTooltip
            card={card}
            locale={locale}
            point={hoveredPoint}
            intraday={isIntraday}
          />
        </SvgTooltipPortal>
      ) : null}
    </div>
  );
}
