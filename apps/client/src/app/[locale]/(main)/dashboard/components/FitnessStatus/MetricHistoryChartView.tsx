import { palette as tokenPalette } from '@trainingloadai/design-tokens/colors';
import type { VdotForecastResult } from "@shared/vdot-forecast";
import { vdotForecastWeek } from "@shared/metric-forecast-window";
import React from "react";
import uPlot from "uplot";
import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import timezone from "dayjs/plugin/timezone";
import { useLocale, useTranslations } from "next-intl";
import ChartContainer from "@/components/ChartContainer";
import {
  useElementSize,
  useCssVarResolver,
} from "@/components/charts/uplot/useElementSize";
import {
  createUplotOptions,
  createScales,
  DEFAULT_CURSOR,
  DEFAULT_LEGEND,
  resolveAxisColors,
  DEFAULT_PADDING,
} from "@/components/charts/uplot/uPlotConfig";
import { useUplotDomTooltip } from "@/components/charts/uplot/useUplotDomTooltip";
import { drawBandLabel, insetPlotRange, plotObstacles } from "@/components/charts/uplot/plot-labels";
import { createInnerYAxisTickDesign } from "@/components/charts/uplot/uPlotPlugins";
import { resolvePaceAreaFillBaseline } from "@/lib/chart-data-utils";
import { formatSecondsToTime } from "@/utils/timeFormatter";
import { useStore } from "@/lib/store";
import { MetricHistoryChartCanvas } from "./MetricHistoryChartCanvas";
import { MetricHistoryRangeTabs } from "./MetricHistoryRangeTabs";
import type {
  HistoryItem,
  ManualMetricSegment,
  MetricKey,
  RangeDays,
} from "./metric-history-chart-types";
import {
  aggregateHistoryByDay,
  buildMetricZones,
  computeNonOverlappingZoneLabelPositions,
  computeUniqueDateAxisSplits,
  formatMetricRangeLabel,
  formatUniqueAxisTickLabels,
  formatWeeklyMetricValue,
  getMetricYRange,
  METRIC_HISTORY_CANVAS_Y_AXIS_SIZE,
  resolveMetricHistoryChartPadding,
  vo2TimeAxis,
} from "./metric-history-chart-view-model";
import { isSlowMovingTrendMetricKey } from "./metric-history-chart-model";

dayjs.extend(utc);
dayjs.extend(timezone);

type MetricHistoryChartViewProps = {
  metricKey: MetricKey;
  forecast?: VdotForecastResult;
  history: HistoryItem[] | undefined;
  comparisonHistory?: HistoryItem[];
  periodStart: string;
  comparisonPeriodStart: string;
  isLoading: boolean;
  isRefetching?: boolean;
  rangeDays: RangeDays;
  onRangeDaysChange: (rangeDays: RangeDays) => void;
  allowedRangeDays?: readonly RangeDays[];
  hideRangeTabs?: boolean;
  showComparison?: boolean;
  color: string;
  dataKey: keyof HistoryItem;
  dataMax: number;
  dataMin: number;
  manualSegments?: ManualMetricSegment[];
  vo2ActivityPoints?: HistoryItem[];
  height?: string;
  title?: string;
  accentColor?: string;
  comparisonColor?: string;
  titleIcon?: React.ReactNode;
  appearance?: "default" | "soft" | "canvas";
  isSynthesizedBaseline?: boolean;
  unit?: string;
  sportType?: "all" | "RUN" | "CYCLING" | "SWIM";
};

function hexToRgba(color: string, alpha: number): string {
  const trimmed = color.trim();
  const hexMatch = trimmed.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    let hex = hexMatch[1];
    if (hex.length === 3) {
      hex = hex
        .split("")
        .map((c) => c + c)
        .join("");
    }
    const r = Number.parseInt(hex.slice(0, 2), 16);
    const g = Number.parseInt(hex.slice(2, 4), 16);
    const b = Number.parseInt(hex.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  const rgbMatch = trimmed.match(/^rgba?\((\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) {
    return `rgba(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}, ${alpha})`;
  }
  return color;
}

function createAreaGradient(color: string, topAlpha = 0.18) {
  return (u: uPlot) => {
    const top = u.bbox?.top ?? 0;
    const height = u.bbox?.height ?? 0;
    if (!height || height <= 0) return "transparent";
    const grad = u.ctx.createLinearGradient(0, top, 0, top + height);
    grad.addColorStop(0, hexToRgba(color, topAlpha));
    grad.addColorStop(1, hexToRgba(color, 0));
    return grad;
  };
}

function createTextElement<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className: string,
  text: string,
): HTMLElementTagNameMap[K] {
  const el = doc.createElement(tag);
  if (className) el.className = className;
  el.textContent = text;
  return el;
}

function createMetricTooltipRow(
  doc: Document,
  options: {
    color: string;
    valueText: string;
    labelText: string;
    wrapValue?: boolean;
  },
): HTMLDivElement {
  const row = doc.createElement("div");
  row.className = "flex w-full flex-wrap gap-2 items-center";

  const swatch = doc.createElement("div");
  swatch.className = "shrink-0 rounded-micro bg-(--color-bg) h-2.5 w-2.5";
  swatch.style.setProperty("--color-bg", options.color);
  row.appendChild(swatch);

  const col = doc.createElement("div");
  col.className = "flex flex-col";

  const valueSpan = createTextElement(
    doc,
    "span",
    "text-foreground font-mono font-medium tabular-nums",
    options.valueText,
  );
  if (options.wrapValue) {
    const valueRow = doc.createElement("div");
    valueRow.className = "flex flex-1 justify-between leading-none items-center gap-4";
    valueRow.appendChild(valueSpan);
    col.appendChild(valueRow);
  } else {
    col.appendChild(valueSpan);
  }

  col.appendChild(
    createTextElement(
      doc,
      "span",
      "text-caption uppercase text-muted-foreground",
      options.labelText,
    ),
  );
  row.appendChild(col);
  return row;
}

export function renderMetricHistoryTooltipDom(
  contentEl: HTMLDivElement,
  payload:
    | {
        kind: "prediction";
        dateText: string;
        estimateText: string;
        intervalText?: string | null;
      }
    | {
        kind: "metric";
        dateText: string;
        primary: { color: string; valueText: string; labelText: string };
        comparison?: { color: string; valueText: string; labelText: string } | null;
        activity?: { color: string; valueText: string; labelText: string } | null;
      },
): void {
  const doc = contentEl.ownerDocument;
  if (payload.kind === "prediction") {
    const wrapper = doc.createElement("div");
    wrapper.className = "flex flex-col gap-2";
    wrapper.appendChild(
      createTextElement(doc, "div", "font-medium", payload.dateText),
    );
    wrapper.appendChild(
      createTextElement(doc, "div", "", payload.estimateText),
    );
    if (payload.intervalText) {
      wrapper.appendChild(
        createTextElement(
          doc,
          "div",
          "text-muted-foreground",
          payload.intervalText,
        ),
      );
    }
    contentEl.replaceChildren(wrapper);
    return;
  }

  const dateEl = createTextElement(doc, "div", "font-medium", payload.dateText);
  const gridEl = doc.createElement("div");
  gridEl.className = "grid gap-2";
  gridEl.appendChild(
    createMetricTooltipRow(doc, { ...payload.primary, wrapValue: true }),
  );
  if (payload.comparison) {
    gridEl.appendChild(
      createMetricTooltipRow(doc, { ...payload.comparison, wrapValue: false }),
    );
  }
  if (payload.activity) {
    gridEl.appendChild(
      createMetricTooltipRow(doc, { ...payload.activity, wrapValue: true }),
    );
  }
  contentEl.replaceChildren(dateEl, gridEl);
}

export function MetricHistoryChartView({
  metricKey,
  forecast,
  history,
  comparisonHistory,
  periodStart,
  comparisonPeriodStart,
  isLoading,
  isRefetching = false,
  rangeDays,
  onRangeDaysChange,
  allowedRangeDays,
  hideRangeTabs = false,
  showComparison = false,
  color,
  dataKey,
  dataMax,
  dataMin,
  manualSegments,
  vo2ActivityPoints,
  height = "h-[200px]",
  title,
  accentColor,
  comparisonColor = tokenPalette["slate-400"],
  titleIcon,
  appearance = "default",
  isSynthesizedBaseline = false,
  unit,
  sportType,
}: MetricHistoryChartViewProps) {
  const t = useTranslations("dashboard.fitnessStatus");
  const tDashboard = useTranslations("dashboard");
  const tForecast = useTranslations("VdotForecast");
  const locale = useLocale();
  const { systemUnit } = useStore();
  const chartLabel = title || t(`${metricKey}.title`);
  const isCanvasAppearance = appearance === "canvas";
  const isPaceMetric =
    metricKey === "tp" || metricKey === "cs" || metricKey === "aetPace";
  const isBpmMetric =
    metricKey === "maxHr" || metricKey === "restingHr" || metricKey === "lthr";
  // weekPressure returns daily load points rather than weekly buckets.
  const isWeeklyMetric =
    metricKey.startsWith("week") && metricKey !== "weekPressure";

  // VO2 uses actual timestamps and local query boundaries when no forecast is available.
  // Other metrics are aggregated into UTC calendar days.
  const chartTimeZone = metricKey === "vo2Max" ? forecast?.timezone : "UTC";
  const axisDateFormatter = React.useMemo(() => {
    if (isCanvasAppearance) {
      return new Intl.DateTimeFormat(locale, {
        month: "short",
        day: "numeric",
        timeZone: chartTimeZone,
      });
    }
    return new Intl.DateTimeFormat(locale, {
      month: "2-digit",
      day: "2-digit",
      timeZone: chartTimeZone,
    });
  }, [isCanvasAppearance, locale, chartTimeZone]);

  const tooltipDateFormatter = React.useMemo(() => {
    return new Intl.DateTimeFormat(locale, {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: chartTimeZone,
    });
  }, [locale, chartTimeZone]);

  const numberFormatter = React.useMemo(() => {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  }, [locale]);

  const oneDecimalFormatter = React.useMemo(() => {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  }, [locale]);

  const integerFormatter = React.useMemo(() => {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  }, [locale]);

  const yValueFormatter = React.useCallback(
    (v: number) => {
      if (!Number.isFinite(v)) return "--";
      if (isBpmMetric || metricKey === "dPrime") {
        return integerFormatter.format(Math.round(v));
      }
      if (metricKey === "weight" || metricKey === "wPrime") {
        const formatted = oneDecimalFormatter.format(Math.round(v * 10) / 10);
        return unit ? `${formatted} ${unit}` : formatted;
      }
      if (!isPaceMetric) {
        const formatted = numberFormatter.format(v);
        return unit && isCanvasAppearance ? `${formatted} ${unit}` : formatted;
      }
      return formatSecondsToTime(v, { showHours: false, roundSeconds: true });
    },
    [
      integerFormatter,
      isBpmMetric,
      isCanvasAppearance,
      isPaceMetric,
      metricKey,
      numberFormatter,
      oneDecimalFormatter,
      unit,
    ],
  );

  const weeklyValueFormatter = React.useCallback(
    (v: number) => {
      return formatWeeklyMetricValue({
        integerFormatter,
        metricKey,
        systemUnit,
        value: v,
        sportType,
      });
    },
    [integerFormatter, metricKey, sportType, systemUnit],
  );

  const metricValueFormatter = React.useCallback(
    (v: number) => {
      if (isWeeklyMetric) return weeklyValueFormatter(v);
      return yValueFormatter(v);
    },
    [isWeeklyMetric, weeklyValueFormatter, yValueFormatter],
  );

  const yAxisTickFormatter = React.useCallback(
    (v: number) => {
      if (!Number.isFinite(v)) return "";
      if (isWeeklyMetric) return weeklyValueFormatter(v);
      if (isPaceMetric) {
        return formatSecondsToTime(v, { showHours: false, roundSeconds: true });
      }
      if (
        metricKey === "acRatio" ||
        metricKey === "monotony" ||
        metricKey === "weight" ||
        metricKey === "wPrime"
      ) {
        return oneDecimalFormatter.format(Math.round(v * 10) / 10);
      }
      if (metricKey === "vo2Max" && dataMax - dataMin < 4) {
        return oneDecimalFormatter.format(Math.round(v * 10) / 10);
      }
      return integerFormatter.format(Math.round(v));
    },
    [
      dataMax,
      dataMin,
      integerFormatter,
      isPaceMetric,
      isWeeklyMetric,
      metricKey,
      oneDecimalFormatter,
      weeklyValueFormatter,
    ],
  );

  const rangeLabel = React.useCallback(
    (days: RangeDays) => {
      return formatMetricRangeLabel({
        days,
        isWeeklyMetric,
        locale,
        t,
      });
    },
    [isWeeklyMetric, locale, t],
  );

  const { ref: chartAreaRef, size: chartAreaSize } =
    useElementSize<HTMLDivElement>();
  const chartWrapperRef = React.useRef<HTMLDivElement>(null);
  const setChartWrapperNode = React.useCallback(
    (node: HTMLDivElement | null) => {
      chartAreaRef(node);
      chartWrapperRef.current = node;
    },
    [chartAreaRef],
  );
  const cssVar = useCssVarResolver();
  const windowStart = dayjs(periodStart).valueOf() / 1000;
  const windowEnd =
    dayjs(periodStart)
      .add(Number(rangeDays) - 1, "day")
      .endOf("day")
      .valueOf() / 1000;

  const uplotData = React.useMemo((): uPlot.AlignedData => {
    const hasHistory = !!history && history.length > 0;
    const hasVo2Points =
      metricKey === "vo2Max" &&
      !!vo2ActivityPoints &&
      vo2ActivityPoints.length > 0;

    if (!hasHistory && !hasVo2Points) return [[], []];

    if (metricKey !== "vo2Max") {
      const aggregated = aggregateHistoryByDay(history, dataKey);
      if (aggregated.length === 0) return [[], []];
      const xVals = aggregated.map((point) => point.xSec);
      const yVals = aggregated.map((point) => point.value);

      const comparisonAggregated = aggregateHistoryByDay(
        comparisonHistory,
        dataKey,
      );
      const comparisonStartSec = dayjs(comparisonPeriodStart)
        .startOf("day")
        .valueOf();
      const periodStartSec = dayjs(periodStart).startOf("day").valueOf();
      const previousByDayOffset = new Map(
        comparisonAggregated.map((point) => [
          Math.round((point.xSec * 1000 - comparisonStartSec) / 86400000),
          point.value,
        ]),
      );
      const previousVals = xVals.map((x) => {
        const offset = Math.round((x * 1000 - periodStartSec) / 86400000);
        return previousByDayOffset.get(offset) ?? null;
      });
      return [xVals, yVals, previousVals];
    }

    // A previous query may still be visible while the new range loads.
    const inWindow = (x: number) => x >= windowStart && x <= windowEnd;
    const lineValueByX = new Map<number, number | null>();
    for (const row of history ?? []) {
      const x = dayjs(row.date).valueOf() / 1000;
      if (!inWindow(x)) continue;
      const raw = row[dataKey];
      const y = typeof raw === "number" && Number.isFinite(raw) ? raw : null;
      lineValueByX.set(x, y);
    }

    const pointValueByX = new Map<number, number | null>();
    for (const point of vo2ActivityPoints ?? []) {
      const x = dayjs(point.date).valueOf() / 1000;
      if (!inWindow(x)) continue;
      const raw = point.value;
      const y = typeof raw === "number" && Number.isFinite(raw) ? raw : null;
      pointValueByX.set(x, y);
    }

    const allX = new Set([...lineValueByX.keys(), ...pointValueByX.keys()]);
    if (allX.size === 0) return [[], []];

    const forecastByX = new Map<
      number,
      { point: number; lower80: number; upper80: number }
    >();
    let forecastAnchor: number | null = null;
    const week = vdotForecastWeek(forecast);
    if (forecast && week?.points.length) {
      let lastHistoryX: number | null = null;
      let lastHistoryY: number | null = null;
      for (const [x, y] of lineValueByX.entries()) {
        if (y !== null && (lastHistoryX === null || x > lastHistoryX)) {
          lastHistoryX = x;
          lastHistoryY = y;
        }
      }

      // Join a same-day reading directly, but never start a forecast weeks in the past.
      const cutoff = dayjs.tz(forecast.cutoffDate, forecast.timezone);
      const anchor =
        lastHistoryX !== null && lastHistoryX >= cutoff.valueOf() / 1000
          ? lastHistoryX
          : cutoff.endOf("day").valueOf() / 1000;
      forecastAnchor = anchor;
      const anchorLevel = anchor === lastHistoryX ? lastHistoryY : forecast.estimatedCurrentLevel;

      if (anchorLevel !== null && anchor >= windowStart) {
        forecastByX.set(anchor, {
          point: anchorLevel,
          lower80: anchorLevel,
          upper80: anchorLevel,
        });
      }
      for (const point of week.points) {
        const x = dayjs.tz(point.date, forecast.timezone).endOf("day").valueOf() / 1000;
        if (x <= anchor || x < windowStart) continue;
        forecastByX.set(x, point);
      }
      for (const x of forecastByX.keys()) allX.add(x);
    }
    const xVals = Array.from(allX).sort((a, b) => a - b);
    const yVals = xVals.map((x) => lineValueByX.get(x) ?? null);
    const pointVals = xVals.map((x) => pointValueByX.get(x) ?? null);
    const previousByDayOffset = new Map(
      (comparisonHistory ?? []).map((row) => [
        dayjs(row.date)
          .startOf("day")
          .diff(dayjs(comparisonPeriodStart), "day"),
        row,
      ]),
    );
    const previousVals = xVals.map((x) => {
      if (forecastAnchor !== null && x > forecastAnchor) return null;
      const offset = dayjs(x * 1000)
        .startOf("day")
        .diff(dayjs(periodStart), "day");
      const raw = previousByDayOffset.get(offset)?.[dataKey];
      return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
    });
    return [
      xVals,
      yVals,
      pointVals,
      previousVals,
      xVals.map((x) => forecastByX.get(x)?.point ?? null),
      xVals.map((x) => forecastByX.get(x)?.upper80 ?? null),
      xVals.map((x) => forecastByX.get(x)?.lower80 ?? null),
    ];
  }, [
    comparisonHistory,
    comparisonPeriodStart,
    dataKey,
    history,
    metricKey,
    periodStart,
    vo2ActivityPoints,
    forecast,
    windowStart,
    windowEnd,
  ]);

  const renderTooltip = React.useCallback(
    ({ idx, contentEl }: { idx: number; contentEl: HTMLDivElement }) => {
      const xVal = uplotData[0][idx];
      const yVal = uplotData[1][idx];
      const activityVal =
        metricKey === "vo2Max" && Array.isArray(uplotData[2])
          ? uplotData[2][idx]
          : null;
      const comparisonSeriesIndex = metricKey === "vo2Max" ? 3 : 2;
      const comparisonVal =
        showComparison && Array.isArray(uplotData[comparisonSeriesIndex])
          ? uplotData[comparisonSeriesIndex][idx]
          : null;
      const dateLabel = tooltipDateFormatter.format(
        new Date(Number(xVal) * 1000),
      );

      const prediction = metricKey === "vo2Max" ? uplotData[4]?.[idx] : null;
      if (typeof prediction === "number") {
        const isFuture =
          forecast &&
          Number(xVal) >
            dayjs
              .tz(forecast.cutoffDate, forecast.timezone)
              .endOf("day")
              .valueOf() /
              1000;
        const week = forecast?.forecasts.find(
          (item) =>
            dayjs.tz(item.endDate, forecast.timezone).endOf("day").valueOf() /
              1000 ===
            xVal,
        );
        const lower = uplotData[6]?.[idx];
        const upper = uplotData[5]?.[idx];
        renderMetricHistoryTooltipDom(contentEl, {
          kind: "prediction",
          dateText: week ? `${week.startDate} – ${week.endDate}` : dateLabel,
          estimateText: `${tForecast(isFuture ? "chartLabel" : "currentEstimate")} ${prediction.toFixed(1)}`,
          intervalText:
            isFuture && typeof lower === "number" && typeof upper === "number"
              ? tForecast(
                  forecast?.intervalKind === "REFERENCE"
                    ? "referenceInterval"
                    : "interval",
                  {
                    lower: lower.toFixed(1),
                    upper: upper.toFixed(1),
                  },
                )
              : null,
        });
        return;
      }
      renderMetricHistoryTooltipDom(contentEl, {
        kind: "metric",
        dateText: dateLabel,
        primary: {
          color,
          valueText:
            typeof yVal === "number" ? metricValueFormatter(yVal) : "--",
          labelText: chartLabel,
        },
        comparison:
          typeof comparisonVal === "number"
            ? {
                color: comparisonColor,
                valueText: metricValueFormatter(comparisonVal),
                labelText: tDashboard("comparison"),
              }
            : null,
        activity:
          typeof activityVal === "number"
            ? {
                color: tokenPalette["blue-500"],
                valueText: metricValueFormatter(activityVal),
                labelText: t("activityVo2MaxLabel"),
              }
            : null,
      });
    },
    [
      chartLabel,
      color,
      comparisonColor,
      metricKey,
      metricValueFormatter,
      showComparison,
      tDashboard,
      tForecast,
      forecast,
      tooltipDateFormatter,
      uplotData,
    ],
  );

  const { plugin: tooltipPlugin, tooltip } = useUplotDomTooltip({
    wrapperRef: chartWrapperRef,
    render: renderTooltip,
  });

  // uPlot scales are expressed in CSS pixels here. Use the same formatted
  // values and font as the tick plugin, leaving space for the last marker.
  const tickColumn = React.useCallback((ctx: CanvasRenderingContext2D) => {
    if (!isCanvasAppearance) return 0;
    const [lo, hi] = getMetricYRange({ min: dataMin, max: dataMax, metricKey });
    ctx.save();
    ctx.font = "11px system-ui, -apple-system, sans-serif";
    const widths = Array.from({ length: 4 }, (_, index) =>
      ctx.measureText(yAxisTickFormatter(lo + ((hi - lo) * index) / 3)).width,
    );
    ctx.restore();
    return Math.ceil(Math.max(18, ...widths)) + 12;
  }, [dataMin, dataMax, metricKey, isCanvasAppearance, yAxisTickFormatter]);

  const zonesPlugin = React.useMemo((): uPlot.Plugin => {
    const clamp = (v: number, min: number, max: number) =>
      Math.max(min, Math.min(max, v));

    const drawZones = (u: uPlot, withLabels: boolean) => {
      const zones = buildMetricZones({
        dataMax,
        dataMin,
        metricKey,
        t,
      });
      if (zones.length === 0) return;

      const { left, top, width, height } = u.bbox;
      const ctx = u.ctx;
      const pxRatio =
        (typeof window !== "undefined" && window.devicePixelRatio) || 1;
      const tMatrix = ctx?.getTransform?.();
      const scaleX = tMatrix?.a ?? 1;
      const dprScale = scaleX === 1 && pxRatio > 1 ? pxRatio : 1;

      ctx.save();
      const bandBoxes: Array<{
        id: string;
        zone: (typeof zones)[number];
        yTop: number;
        yBottom: number;
      }> = [];

      zones.forEach((zone, index) => {
        const y1 = u.valToPos(zone.y1, "y", true);
        const y2 = u.valToPos(zone.y2, "y", true);
        const yTop = clamp(Math.min(y1, y2), top, top + height);
        const yBottom = clamp(Math.max(y1, y2), top, top + height);
        const rectH = Math.max(0, yBottom - yTop);
        if (rectH <= 0) return;

        if (!withLabels) {
          ctx.globalAlpha = Math.min(0.06, zone.fillOpacity * 0.55);
          ctx.fillStyle = zone.fill;
          ctx.fillRect(left, yTop, width, rectH);
          ctx.globalAlpha = 1;
          return;
        }

        bandBoxes.push({
          id: `${metricKey}-${index}`,
          zone,
          yTop,
          yBottom,
        });
      });

      if (withLabels && bandBoxes.length > 0) {
        const fontSize = Math.round(11 * dprScale);
        const layout = computeNonOverlappingZoneLabelPositions(
          bandBoxes.map((box) => ({
            id: box.id,
            yTop: box.yTop,
            yBottom: box.yBottom,
            preferred: box.zone.labelPosition,
          })),
          {
            minBandHeightPx: 14 * dprScale,
            minLabelGapPx: 16 * dprScale,
            paddingPx: 4 * dprScale,
          },
        );
        const byId = new Map(bandBoxes.map((box) => [box.id, box]));
        const obstacles = plotObstacles(u);
        const axisWidth = tickColumn(ctx) * dprScale;
        ctx.font = `${fontSize}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;
        for (const item of layout) {
          const box = byId.get(item.id);
          if (!box) continue;
          ctx.globalAlpha = 0.85;
          ctx.fillStyle = box.zone.labelFill;
          drawBandLabel(
            ctx, box.zone.label,
            { left: left + 4 * dprScale, right: left + width - axisWidth, top: box.yTop, bottom: box.yBottom },
            obstacles, item.baseline, dprScale, cssVar("var(--surface)"),
          );
        }
        ctx.globalAlpha = 1;
      }
      ctx.restore();
    };

    return {
      hooks: {
        drawClear: [(u) => drawZones(u, false)],
        draw: [(u) => drawZones(u, true)],
      },
    };
  }, [cssVar, dataMax, dataMin, metricKey, t, tickColumn]);

  const singlePointBaselinePlugin = React.useMemo((): uPlot.Plugin | null => {
    if (uplotData[0].length !== 1) return null;
    const onlyVal = uplotData[1]?.[0];
    if (typeof onlyVal !== "number" || !Number.isFinite(onlyVal)) return null;
    return {
      hooks: {
        draw: [
          (u) => {
            const { left, width } = u.bbox;
            const y = u.valToPos(onlyVal, "y", true);
            if (!Number.isFinite(y)) return;
            const ctx = u.ctx;
            ctx.save();
            ctx.strokeStyle = color;
            ctx.globalAlpha = 0.35;
            ctx.lineWidth = 1.5;
            ctx.setLineDash([5, 5]);
            ctx.beginPath();
            ctx.moveTo(left, y);
            ctx.lineTo(left + width - tickColumn(ctx) * uPlot.pxRatio, y);
            ctx.stroke();
            ctx.restore();
          },
        ],
      },
    };
  }, [color, tickColumn, uplotData]);

  const manualSegmentsPlugin = React.useMemo((): uPlot.Plugin | null => {
    if (!manualSegments || manualSegments.length === 0) return null;

    return {
      hooks: {
        draw: [
          (u) => {
            const ctx = u.ctx;
            ctx.save();
            ctx.strokeStyle = cssVar("var(--primary)");
            ctx.globalAlpha = 0.55;
            ctx.lineWidth = 1.5;
            ctx.setLineDash([6, 4]);
            manualSegments.forEach((seg) => {
              const x1 = u.valToPos(seg.start, "x", true);
              const x2 = u.valToPos(seg.end, "x", true);
              const y = u.valToPos(seg.value, "y", true);
              if (![x1, x2, y].every((n) => Number.isFinite(n))) return;
              ctx.beginPath();
              ctx.moveTo(x1, y);
              ctx.lineTo(x2, y);
              ctx.stroke();
            });
            ctx.restore();
          },
        ],
      },
    };
  }, [cssVar, manualSegments]);

  const forecastPlugin = React.useMemo(
    (): uPlot.Plugin => ({
      hooks: {
        drawClear: [
          (u) => {
            if (metricKey !== "vo2Max" || !forecast) return;
            const points = Array.from(u.data[0])
              .map((x, index) => ({
                x,
                upper: u.data[5]?.[index],
                lower: u.data[6]?.[index],
              }))
              .filter(
                (point) =>
                  typeof point.upper === "number" &&
                  typeof point.lower === "number",
              );
            if (points.length < 2) return;
            const ctx = u.ctx;
            ctx.save();
            ctx.beginPath();
            ctx.rect(u.bbox.left, u.bbox.top, u.bbox.width, u.bbox.height);
            ctx.clip();
            ctx.beginPath();
            points.forEach((point, index) => {
              const x = u.valToPos(point.x, "x", true);
              const y = u.valToPos(point.upper!, "y", true);
              if (index === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            });
            [...points]
              .reverse()
              .forEach((point) =>
                ctx.lineTo(
                  u.valToPos(point.x, "x", true),
                  u.valToPos(point.lower!, "y", true),
                ),
              );
            ctx.closePath();
            ctx.globalAlpha = 0.12;
            ctx.fillStyle = cssVar("var(--foreground)");
            ctx.fill();
            ctx.restore();
          },
        ],
        draw: [
          (u) => {
            if (metricKey !== "vo2Max" || forecast?.status !== "READY") return;
            const firstForecastIdx = Array.from(u.data[4] ?? []).findIndex(
              (v) => typeof v === "number",
            );
            if (firstForecastIdx < 0) return;
            const boundaryX = u.data[0]?.[firstForecastIdx];
            if (typeof boundaryX !== "number" || !Number.isFinite(boundaryX)) {
              return;
            }
            const px = u.valToPos(boundaryX, "x", true);
            const { left, top, width, height } = u.bbox;
            if (px < left || px > left + width) return;

            const ctx = u.ctx;
            const pxRatio =
              (typeof window !== "undefined" && window.devicePixelRatio) || 1;
            const tMatrix = ctx?.getTransform?.();
            const scaleX = tMatrix?.a ?? 1;
            const fontSize =
              scaleX === 1 && pxRatio > 1 ? Math.round(10 * pxRatio) : 10;
            const dashUnit = scaleX === 1 && pxRatio > 1 ? 4 * pxRatio : 4;

            ctx.save();
            ctx.strokeStyle = cssVar("var(--foreground)");
            ctx.globalAlpha = 0.26;
            ctx.lineWidth = scaleX === 1 && pxRatio > 1 ? pxRatio : 1;
            ctx.setLineDash([dashUnit, dashUnit]);
            ctx.beginPath();
            ctx.moveTo(px, top);
            ctx.lineTo(px, top + height);
            ctx.stroke();
            ctx.setLineDash([]);

            ctx.fillStyle = cssVar("var(--foreground)");
            ctx.globalAlpha = 0.48;
            ctx.font = `${fontSize}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
            const label = tForecast("chartLabel");
            const gap = scaleX === 1 && pxRatio > 1 ? 5 * pxRatio : 5;
            const fitsRight = px + gap + ctx.measureText(label).width <= left + width - tickColumn(ctx) * uPlot.pxRatio;
            ctx.textAlign = fitsRight ? "left" : "right";
            ctx.textBaseline = "top";
            ctx.fillText(
              label,
              px + (fitsRight ? gap : -gap),
              top + (scaleX === 1 && pxRatio > 1 ? 4 * pxRatio : 4),
            );
            ctx.restore();
          },
        ],
      },
    }),
    [cssVar, forecast, metricKey, tForecast, tickColumn],
  );

  const uplotOptions = React.useMemo((): uPlot.Options => {
    const { axisStroke, gridStroke } = resolveAxisColors(cssVar);
    const smoothPaths = uPlot.paths.spline?.();
    const mutedComparisonStroke = hexToRgba(comparisonColor, 0.38);
    const xSeries = Array.from(uplotData[0] ?? []);
    const isSinglePoint = xSeries.length === 1;
    const isSparseSeries = xSeries.length > 0 && xSeries.length <= 5;

    const yRange = (_u: uPlot, min: number, max: number): [number, number] => {
      return getMetricYRange({ max, metricKey, min });
    };

    const maxXTicks = chartAreaSize.width < 360 ? 3 : chartAreaSize.width < 520 ? 4 : 5;
    const timeEnd = Math.max(windowEnd, xSeries.at(-1) ?? windowEnd);
    const dateSplits = () => metricKey === "vo2Max"
      ? vo2TimeAxis(windowStart, timeEnd, maxXTicks)
      : computeUniqueDateAxisSplits(xSeries, maxXTicks);
    const formatXLabel = (v: number) =>
      axisDateFormatter.format(new Date(Number(v) * 1000));

    const { axes, plugins: yAxisPlugins } = createInnerYAxisTickDesign({
      axisStroke,
      gridStroke,
      tickCount: 4,
      yAlign: isCanvasAppearance ? "right" : "left",
      fontSizePx: isCanvasAppearance ? 11 : 12,
      labelBackground: cssVar("var(--card)"),
      formatXValue: formatXLabel,
      formatYValue: yAxisTickFormatter,
    });
    if (axes[0]) {
      axes[0] = {
        ...axes[0],
        size: isCanvasAppearance ? 28 : 22,
        splits: dateSplits,
        values: (_u, splits) => formatUniqueAxisTickLabels(splits, formatXLabel),
      };
    }
    if (isCanvasAppearance && axes[1]) {
      axes[1].size = METRIC_HISTORY_CANVAS_Y_AXIS_SIZE;
    }

    const scales = createScales();
    const padding = resolveMetricHistoryChartPadding(isCanvasAppearance);
    if (isCanvasAppearance) padding[1] = 6; // Last date already has the tick column.
    scales.x = {
      time: false,
      range: (plot, min, max) => {
        if (metricKey === "vo2Max") {
          min = windowStart;
          max = timeEnd;
        } else if (isSinglePoint) {
          min = Number(xSeries[0]) - 86400;
          max = Number(xSeries[0]) + 86400;
        }
        return insetPlotRange(
          [min, max],
          chartAreaSize.width - padding[1] - padding[3],
          tickColumn(plot.ctx),
          "right",
        );
      },
    };
    // Pace is stored in seconds. Faster readings belong at the top.
    scales.y = { ...scales.y, range: yRange, dir: isPaceMetric ? -1 : 1 };

    return createUplotOptions({
      width: chartAreaSize.width,
      height: chartAreaSize.height,
      padding,
      cursor: DEFAULT_CURSOR,
      legend: DEFAULT_LEGEND,
      scales,
      axes,
      series:
        metricKey === "vo2Max"
          ? [
              {},
              {
                label: chartLabel,
                stroke: color,
                fill: createAreaGradient(color, 0.16),
                width: 2,
                paths: smoothPaths,
                spanGaps: true,
                points: {
                  show: Array.from(uplotData[1] ?? []).filter(Number.isFinite).length === 1,
                  size: 7,
                  fill: color,
                },
              },
              {
                label: "activity-vo2max",
                stroke: "transparent",
                width: 0,
                paths: () => null,
                points: {
                  show: true,
                  size: 4.5,
                  width: 1,
                  fill: tokenPalette["blue-500"],
                  stroke: tokenPalette["blue-500"],
                },
              },
              {
                label: tDashboard("comparison"),
                stroke: mutedComparisonStroke,
                width: 1.25,
                dash: [3, 4],
                paths: smoothPaths,
                spanGaps: true,
                points: { show: false },
              },
              {
                label: tForecast("chartLabel"),
                stroke: cssVar("var(--foreground)"),
                width: 1.75,
                dash: [4, 4],
                paths: smoothPaths,
                spanGaps: true,
                points: { show: false },
              },
              {
                label: "upper80",
                stroke: "transparent",
                width: 0,
                points: { show: false },
              },
              {
                label: "lower80",
                stroke: "transparent",
                width: 0,
                points: { show: false },
              },
            ]
          : [
              {},
              {
                label: chartLabel,
                stroke: color,
                fill: isSinglePoint
                  ? undefined
                  : createAreaGradient(color, isCanvasAppearance ? 0.12 : 0.16),
                fillTo: isPaceMetric
                  ? (u, _idx, _min, max) =>
                      resolvePaceAreaFillBaseline(u.scales.y.max, max)
                  : undefined,
                width: 2,
                paths: isSinglePoint ? undefined : smoothPaths,
                spanGaps: true,
                points: {
                  show: isSinglePoint || isSparseSeries,
                  size: isSinglePoint ? 8 : 5,
                  fill: color,
                  stroke: color,
                },
              },
              {
                label: tDashboard("comparison"),
                stroke: mutedComparisonStroke,
                width: 1.25,
                dash: [3, 4],
                paths: smoothPaths,
                spanGaps: true,
                points: { show: false },
              },
            ],
      plugins: [
        zonesPlugin,
        forecastPlugin,
        tooltipPlugin,
        ...(singlePointBaselinePlugin ? [singlePointBaselinePlugin] : []),
        ...(manualSegmentsPlugin ? [manualSegmentsPlugin] : []),
        ...yAxisPlugins,
      ],
    });
  }, [
    axisDateFormatter,
    chartAreaSize.height,
    chartAreaSize.width,
    chartLabel,
    color,
    comparisonColor,
    cssVar,
    isCanvasAppearance,
    isPaceMetric,
    tooltipPlugin,
    zonesPlugin,
    tickColumn,
    forecastPlugin,
    tForecast,
    manualSegmentsPlugin,
    singlePointBaselinePlugin,
    uplotData,
    yAxisTickFormatter,
    windowStart,
    windowEnd,
    metricKey,
    tDashboard,
  ]);

  const forecastEnd =
    forecast && uplotData[4]?.at(-1) != null
      ? dayjs.unix(Number(uplotData[0].at(-1))).tz(forecast.timezone).format("YYYY-MM-DD")
      : undefined;
  const forecastDays = forecast && forecastEnd
    ? dayjs(forecastEnd).diff(dayjs(forecast.cutoffDate), "day")
    : 0;

  const showSinglePointHint =
    isCanvasAppearance &&
    !isLoading &&
    uplotData[0].length === 1 &&
    (isSynthesizedBaseline || isSlowMovingTrendMetricKey(metricKey));

  const canvasNode = (
    <MetricHistoryChartCanvas
      chartAreaSize={chartAreaSize}
      isLoading={isLoading}
      isRefetching={isRefetching}
      noDataLabel={tDashboard("noData")}
      options={uplotOptions}
      setChartWrapperNode={setChartWrapperNode}
      tooltip={tooltip}
      uplotData={uplotData}
    />
  );

  if (isCanvasAppearance) {
    return (
      <div
        className="flex flex-col gap-2"
        data-testid="metric-history-chart-view"
        data-appearance="canvas"
        data-forecast-end={forecastEnd}
      >
        {forecastDays > 0 && (
          <p className="text-xs text-muted-foreground">
            {tForecast("historyAndForecastDays", { days: forecastDays })}
          </p>
        )}
        <div className="relative overflow-hidden rounded-surface bg-surface px-2 pt-3 pb-2">
          <div className={`relative w-full ${height}`}>{canvasNode}</div>
          {showSinglePointHint ? (
            <p
              data-testid="metric-single-point-hint"
              className="px-2 pt-1 text-center text-caption text-muted-foreground"
            >
              {t("singlePointTrendHint")}
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div
      className="flex flex-col gap-2"
      data-testid="metric-history-chart-view"
      data-forecast-end={forecastEnd}
    >
      <ChartContainer
        infoContent={
          isWeeklyMetric || hideRangeTabs ? null : (
            <MetricHistoryRangeTabs
              allowedRangeDays={allowedRangeDays}
              disabled={isLoading}
              onValueChange={onRangeDaysChange}
              rangeDays={rangeDays}
              rangeLabel={rangeLabel}
            />
          )
        }
        height={height}
        isLoading={isLoading && !uplotData[0].length}
        title={title}
        accentColor={accentColor}
        titleIcon={titleIcon}
        appearance={appearance}
      >
        {canvasNode}
      </ChartContainer>
    </div>
  );
}
