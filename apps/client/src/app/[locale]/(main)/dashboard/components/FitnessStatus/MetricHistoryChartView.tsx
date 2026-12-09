import { palette as tokenPalette } from '@trainingloadai/design-tokens/colors';
import type { VdotForecastResult } from "@shared/vdot-forecast";
import { metricForecastEnd } from "@/lib/metric-forecast-window";
import React from "react";
import uPlot from "uplot";
import { renderToStaticMarkup } from "react-dom/server";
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
import { createInnerYAxisTickDesign } from "@/components/charts/uplot/uPlotPlugins";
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
  buildMetricZones,
  formatMetricRangeLabel,
  formatWeeklyMetricValue,
  getMetricYRange,
} from "./metric-history-chart-view-model";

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
  rangeDays: RangeDays;
  onRangeDaysChange: (rangeDays: RangeDays) => void;
  allowedRangeDays?: readonly RangeDays[];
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
  appearance?: "default" | "soft";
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

export function MetricHistoryChartView({
  metricKey,
  forecast,
  history,
  comparisonHistory,
  periodStart,
  comparisonPeriodStart,
  isLoading,
  rangeDays,
  onRangeDaysChange,
  allowedRangeDays,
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
}: MetricHistoryChartViewProps) {
  const t = useTranslations("dashboard.fitnessStatus");
  const tDashboard = useTranslations("dashboard");
  const tForecast = useTranslations("VdotForecast");
  const locale = useLocale();
  const { systemUnit } = useStore();
  const chartLabel = title || t(`${metricKey}.title`);
  const isPaceMetric = metricKey === "tp" || metricKey === "cs";
  const isBpmMetric =
    metricKey === "maxHr" || metricKey === "restingHr" || metricKey === "lthr";
  // weekPressure 的 API 返回最近 N 天的每日训练负荷，不是 N 个周聚合点。
  // 其余 week* 指标才使用周粒度和“周”范围标签。
  const isWeeklyMetric =
    metricKey.startsWith("week") && metricKey !== "weekPressure";

  const axisDateFormatter = React.useMemo(() => {
    return new Intl.DateTimeFormat(locale, {
      month: "2-digit",
      day: "2-digit",
      timeZone: forecast?.timezone,
    });
  }, [locale, forecast?.timezone]);

  const tooltipDateFormatter = React.useMemo(() => {
    return new Intl.DateTimeFormat(locale, {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: forecast?.timezone,
    });
  }, [locale, forecast?.timezone]);

  const numberFormatter = React.useMemo(() => {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  }, [locale]);

  const integerFormatter = React.useMemo(() => {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  }, [locale]);

  const yValueFormatter = React.useCallback(
    (v: number) => {
      if (!Number.isFinite(v)) return "--";
      if (isBpmMetric) return integerFormatter.format(Math.round(v));
      if (!isPaceMetric) return numberFormatter.format(v);
      return formatSecondsToTime(v, { showHours: false, roundSeconds: true });
    },
    [integerFormatter, isBpmMetric, isPaceMetric, numberFormatter],
  );

  const weeklyValueFormatter = React.useCallback(
    (v: number) => {
      return formatWeeklyMetricValue({
        integerFormatter,
        metricKey,
        systemUnit,
        value: v,
      });
    },
    [integerFormatter, metricKey, systemUnit],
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
      if (metricKey === "acRatio" || metricKey === "monotony") {
        return new Intl.NumberFormat(locale, {
          maximumFractionDigits: 1,
        }).format(Math.round(v * 10) / 10);
      }
      if (metricKey === "vo2Max" && dataMax - dataMin < 4) {
        return new Intl.NumberFormat(locale, {
          maximumFractionDigits: 1,
        }).format(Math.round(v * 10) / 10);
      }
      return integerFormatter.format(Math.round(v));
    },
    [
      dataMax,
      dataMin,
      integerFormatter,
      isPaceMetric,
      isWeeklyMetric,
      locale,
      metricKey,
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

  const uplotData = React.useMemo((): uPlot.AlignedData => {
    const hasHistory = !!history && history.length > 0;
    const hasVo2Points =
      metricKey === "vo2Max" &&
      !!vo2ActivityPoints &&
      vo2ActivityPoints.length > 0;

    if (!hasHistory && !hasVo2Points) return [[], []];

    if (metricKey !== "vo2Max") {
      const xVals: number[] = [];
      const yVals: Array<number | null> = [];

      let lastX = -Infinity;
      history?.forEach((row) => {
        const x = dayjs(row.date).valueOf() / 1000;
        if (!Number.isFinite(x)) return;

        let safeX = x;
        if (safeX <= lastX) {
          if (safeX === lastX) safeX += 0.00001;
          else return;
        }

        const raw = row[dataKey];
        const y = typeof raw === "number" && Number.isFinite(raw) ? raw : null;

        xVals.push(safeX);
        yVals.push(y);
        lastX = safeX;
      });

      const previousByDayOffset = new Map(
        (comparisonHistory ?? []).map((row) => [
          dayjs(row.date)
            .startOf("day")
            .diff(dayjs(comparisonPeriodStart), "day"),
          row,
        ]),
      );
      const previousVals = xVals.map((x) => {
        const offset = dayjs(x * 1000)
          .startOf("day")
          .diff(dayjs(periodStart), "day");
        const raw = previousByDayOffset.get(offset)?.[dataKey];
        return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
      });
      return [xVals, yVals, previousVals];
    }

    const lineValueByX = new Map<number, number | null>();
    for (const row of history ?? []) {
      const x = dayjs(row.date).valueOf() / 1000;
      if (!Number.isFinite(x)) continue;
      const raw = row[dataKey];
      const y = typeof raw === "number" && Number.isFinite(raw) ? raw : null;
      lineValueByX.set(x, y);
    }

    const pointValueByX = new Map<number, number | null>();
    for (const point of vo2ActivityPoints ?? []) {
      const x = dayjs(point.date).valueOf() / 1000;
      if (!Number.isFinite(x)) continue;
      const raw = point.value;
      const y = typeof raw === "number" && Number.isFinite(raw) ? raw : null;
      pointValueByX.set(x, y);
    }

    const allX = new Set<number>();
    for (const row of history ?? []) {
      const x = dayjs(row.date).valueOf() / 1000;
      if (Number.isFinite(x)) allX.add(x);
    }
    for (const point of vo2ActivityPoints ?? []) {
      const x = dayjs(point.date).valueOf() / 1000;
      if (Number.isFinite(x)) allX.add(x);
    }

    const forecastByX = new Map<
      number,
      { point: number; lower80: number; upper80: number }
    >();
    let forecastAnchor: number | null = null;
    if (forecast?.status === "READY") {
      let lastHistoryX: number | null = null;
      let lastHistoryY: number | null = null;
      for (const [x, y] of lineValueByX.entries()) {
        if (y !== null && (lastHistoryX === null || x > lastHistoryX)) {
          lastHistoryX = x;
          lastHistoryY = y;
        }
      }

      const cutoffAnchor =
        dayjs
          .tz(forecast.cutoffDate, forecast.timezone)
          .endOf("day")
          .valueOf() / 1000;
      const anchor = lastHistoryX ?? cutoffAnchor;
      forecastAnchor = anchor;
      const baseLevel = forecast.estimatedCurrentLevel;
      const anchorLevel = lastHistoryY ?? baseLevel;
      const levelOffset =
        lastHistoryY !== null && baseLevel !== null
          ? lastHistoryY - baseLevel
          : 0;

      if (anchorLevel !== null) {
        forecastByX.set(anchor, {
          point: anchorLevel,
          lower80: anchorLevel,
          upper80: anchorLevel,
        });
      }
      // Always forecast 7 days regardless of selected historical window
      const endDate = metricForecastEnd(forecast.cutoffDate, "7");
      const curve = forecast.dailyForecasts?.length
        ? forecast.dailyForecasts
        : forecast.forecasts.map((week) => ({ ...week, date: week.endDate }));
      for (const week of curve.filter((point) => point.date <= endDate)) {
        const weekX =
          dayjs.tz(week.date, forecast.timezone).endOf("day").valueOf() / 1000;
        if (weekX <= anchor) continue;
        forecastByX.set(weekX, {
          point: week.point + levelOffset,
          lower80: week.lower80 + levelOffset,
          upper80: week.upper80 + levelOffset,
        });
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
    rangeDays,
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
        contentEl.innerHTML = renderToStaticMarkup(
          <div className="flex flex-col gap-1.5">
            <div className="font-medium">
              {week ? `${week.startDate} – ${week.endDate}` : dateLabel}
            </div>
            <div>
              {tForecast(isFuture ? "chartLabel" : "currentEstimate")}{" "}
              {prediction.toFixed(1)}
            </div>
            {isFuture &&
            typeof lower === "number" &&
            typeof upper === "number" ? (
              <div className="text-muted-foreground">
                {tForecast(
                  forecast?.intervalKind === "REFERENCE"
                    ? "referenceInterval"
                    : "interval",
                  {
                    lower: lower.toFixed(1),
                    upper: upper.toFixed(1),
                  },
                )}
              </div>
            ) : null}
          </div>,
        );
        return;
      }
      const content = (
        <>
          <div className="font-medium">{dateLabel}</div>
          <div className="grid gap-1.5">
            <div className="flex w-full flex-wrap gap-2 items-center">
              <div
                className="shrink-0 rounded-micro border-border bg-(--color-bg) h-2.5 w-2.5"
                style={{ "--color-bg": color } as React.CSSProperties}
              />
              <div className="flex flex-col">
                <div className="flex flex-1 justify-between leading-none items-center gap-4">
                  <span className="text-foreground font-mono font-medium tabular-nums">
                    {typeof yVal === "number"
                      ? metricValueFormatter(yVal)
                      : "--"}
                  </span>
                </div>
                <span className="text-[0.70rem] uppercase text-muted-foreground">
                  {chartLabel}
                </span>
              </div>
            </div>
            {typeof comparisonVal === "number" ? (
              <div className="flex w-full flex-wrap gap-2 items-center">
                <div
                  className="shrink-0 rounded-micro border-border bg-(--color-bg) h-2.5 w-2.5"
                  style={
                    { "--color-bg": comparisonColor } as React.CSSProperties
                  }
                />
                <div className="flex flex-col">
                  <span className="text-foreground font-mono font-medium tabular-nums">
                    {metricValueFormatter(comparisonVal)}
                  </span>
                  <span className="text-[0.70rem] uppercase text-muted-foreground">
                    {tDashboard("comparison")}
                  </span>
                </div>
              </div>
            ) : null}
            {typeof activityVal === "number" ? (
              <div className="flex w-full flex-wrap gap-2 items-center">
                <div
                  className="shrink-0 rounded-micro border-border bg-(--color-bg) h-2.5 w-2.5"
                  style={{ "--color-bg": tokenPalette["blue-500"] } as React.CSSProperties}
                />
                <div className="flex flex-col">
                  <div className="flex flex-1 justify-between leading-none items-center gap-4">
                    <span className="text-foreground font-mono font-medium tabular-nums">
                      {metricValueFormatter(activityVal)}
                    </span>
                  </div>
                  <span className="text-[0.70rem] uppercase text-muted-foreground">
                    {t("activityVo2MaxLabel")}
                  </span>
                </div>
              </div>
            ) : null}
          </div>
        </>
      );

      contentEl.innerHTML = renderToStaticMarkup(content);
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

      ctx.save();
      zones.forEach((zone) => {
        const y1 = u.valToPos(zone.y1, "y", true);
        const y2 = u.valToPos(zone.y2, "y", true);
        const yTop = clamp(Math.min(y1, y2), top, top + height);
        const yBottom = clamp(Math.max(y1, y2), top, top + height);
        const rectH = Math.max(0, yBottom - yTop);
        if (rectH <= 0) return;

        ctx.globalAlpha = Math.min(0.045, zone.fillOpacity * 0.4);
        ctx.fillStyle = zone.fill;
        ctx.fillRect(left, yTop, width, rectH);
        ctx.globalAlpha = 1;

        if (!withLabels) return;

        ctx.globalAlpha = 0.5;
        ctx.fillStyle = zone.labelFill;
        ctx.font =
          '10px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
        ctx.textAlign = "right";
        ctx.textBaseline =
          zone.labelPosition === "insideBottomRight" ? "bottom" : "top";
        const x = left + width - 6;
        const y =
          zone.labelPosition === "insideBottomRight" ? yBottom - 4 : yTop + 4;
        ctx.fillText(zone.label, x, y);
        ctx.globalAlpha = 1;
      });
      ctx.restore();
    };

    return {
      hooks: {
        drawClear: [(u) => drawZones(u, false)],
        draw: [(u) => drawZones(u, true)],
      },
    };
  }, [dataMax, dataMin, metricKey, t]);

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
            ctx.textAlign = "left";
            ctx.textBaseline = "top";
            ctx.fillText(
              tForecast("chartLabel"),
              px + (scaleX === 1 && pxRatio > 1 ? 5 * pxRatio : 5),
              top + (scaleX === 1 && pxRatio > 1 ? 4 * pxRatio : 4),
            );
            ctx.restore();
          },
        ],
      },
    }),
    [cssVar, forecast, metricKey, tForecast],
  );

  const uplotOptions = React.useMemo((): uPlot.Options => {
    const { axisStroke, gridStroke } = resolveAxisColors(cssVar);
    const smoothPaths = uPlot.paths.spline?.();
    const mutedComparisonStroke = hexToRgba(comparisonColor, 0.38);

    const yRange = (_u: uPlot, min: number, max: number): [number, number] => {
      return getMetricYRange({ max, metricKey, min });
    };

    const { axes, plugins: yAxisPlugins } = createInnerYAxisTickDesign({
      axisStroke,
      gridStroke,
      tickCount: 4,
      yAlign: "left",
      formatXValue: (v) => axisDateFormatter.format(new Date(Number(v) * 1000)),
      formatYValue: yAxisTickFormatter,
    });

    const scales = createScales();
    (scales.y as unknown as uPlot.Scale).range = yRange;

    return createUplotOptions({
      width: chartAreaSize.width,
      height: chartAreaSize.height,
      padding: [6, 14, 8, 4],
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
                points: { show: false },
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
                fill: createAreaGradient(color, 0.16),
                width: 2,
                paths: smoothPaths,
                spanGaps: true,
                points: { show: false },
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
    tooltipPlugin,
    zonesPlugin,
    forecastPlugin,
    tForecast,
    manualSegmentsPlugin,
    yAxisTickFormatter,
    metricKey,
    tDashboard,
  ]);

  return (
    <div
      className="flex flex-col gap-1.5"
      data-testid="metric-history-chart-view"
      data-forecast-end={
        forecast && uplotData[0].length
          ? dayjs
              .unix(Number(uplotData[0].at(-1)))
              .tz(forecast.timezone)
              .format("YYYY-MM-DD")
          : undefined
      }
    >
      <ChartContainer
        infoContent={
          isWeeklyMetric ? null : (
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
        isLoading={isLoading}
        title={title}
        accentColor={accentColor}
        titleIcon={titleIcon}
        appearance={appearance}
      >
        <MetricHistoryChartCanvas
          chartAreaSize={chartAreaSize}
          isLoading={isLoading}
          noDataLabel={tDashboard("noData")}
          options={uplotOptions}
          setChartWrapperNode={setChartWrapperNode}
          tooltip={tooltip}
          uplotData={uplotData}
        />
      </ChartContainer>
    </div>
  );
}
