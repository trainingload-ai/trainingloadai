"use client";
import { palette as tokenPalette } from '@trainingloadai/design-tokens/colors';


import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  ChartBarLineIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { motion, useReducedMotion } from "framer-motion";
import { useFormatter, useTranslations } from "next-intl";
import { useContext, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { CoachActivityPreviewContext, CoachChartPreviewContext, CoachLocalPreviewContext, type CoachChartView } from "./coach-preview-panel";
import { readCoachActivityView } from "@shared/ai-coach-schema";
import { Link } from "@/i18n/navigation";
import {
  isTrainingVisualizationV1,
  type TrainingAnalysisMeasure,
  type TrainingVisualizationSeries,
  type TrainingVisualizationV1,
} from "@shared/training-visualization";
import {
  ChartContainer,
  ChartTooltipFrame,
  type ChartConfig,
} from "@/components/ui/chart";
import {
  buildAreaPath,
  buildMonotonePath,
  buildRoundedRectPath,
  computeNiceTicks,
  selectTickIndices,
  SvgTooltipPortal,
  useSvgChartSize,
} from "@/components/charts/svg/SvgChartPrimitives";
import { getMetricColor, getMetricColorRule } from "@/lib/chart-data-utils";
import { CoachCard } from "./cards/CoachCard";
import { isTrainingVisualizationV2 } from "@shared/training-exploration";
import { TrainingExplorationCard } from "./training-exploration-card";
import { CoachPreviewCard, CoachPreviewMetrics } from "./cards/coach-preview-card";

const TRAINING_MEASURE_METRIC_KEYS: Record<
  Exclude<
    TrainingAnalysisMeasure,
    "RUNNING_LOAD" | "CYCLING_LOAD" | "SWIMMING_LOAD" | "OTHER_LOAD"
  >,
  string
> = {
  ACTIVITY_COUNT: "count",
  DURATION_MIN: "duration",
  DISTANCE_KM: "distance",
  AVG_SPEED_KMH: "speed",
  AVG_PACE_SEC_PER_KM: "pace",
  AVG_DISTANCE_KM: "distance",
  AVG_DURATION_MIN: "duration",
  AVG_HEART_RATE: "heartRate",
  AVG_POWER: "power",
  DAILY_LOAD: "atl",
  ATL: "atl",
  CTL: "ctl",
  TSB: "tsb",
  CP: "cp",
  W_PRIME: "power",
  FTP: "ftp",
  MAX_HR: "maxHr",
  RESTING_HR: "restingHr",
  LTHR: "lthr",
  AET_HR: "heartRate",
  CS: "speed",
  TP: "pace",
  AET_PACE: "pace",
  VO2_MAX: "vo2Max",
  P_MAX: "power",
  WEIGHT: "neutral",
  HEIGHT: "distance",
};

function trainingMeasureTheme(key: TrainingAnalysisMeasure) {
  switch (key) {
    case "RUNNING_LOAD":
      return { light: tokenPalette["emerald-500"], dark: tokenPalette["emerald-400"] };
    case "CYCLING_LOAD":
      return { light: tokenPalette["orange-500"], dark: tokenPalette["orange-400"] };
    case "SWIMMING_LOAD":
      return { light: tokenPalette["cyan-500"], dark: tokenPalette["cyan-400"] };
    case "OTHER_LOAD":
      return { light: tokenPalette["rose-500"], dark: tokenPalette["rose-400"] };
    default: {
      const rule = getMetricColorRule(TRAINING_MEASURE_METRIC_KEYS[key]);
      return { light: rule.color, dark: rule.comparisonColor };
    }
  }
}

function trainingMeasureColor(key: TrainingAnalysisMeasure) {
  return trainingMeasureTheme(key).light;
}

function chartSeriesColor(key: TrainingAnalysisMeasure) {
  return `var(--color-${key})`;
}

function TrainingSeriesDot({ measure }: { measure: TrainingAnalysisMeasure }) {
  const theme = trainingMeasureTheme(measure);
  return (
    <span aria-hidden className="relative h-2 w-2 shrink-0">
      <span
        className="absolute inset-0 rounded-full dark:hidden"
        style={{ backgroundColor: theme.light }}
      />
      <span
        className="absolute inset-0 hidden rounded-full dark:block"
        style={{ backgroundColor: theme.dark }}
      />
    </span>
  );
}

const MAX_LINE_CHART_ROWS = 160;
const MAX_BAR_CHART_ROWS = 80;

function sampleChartRows(
  rows: TrainingVisualizationV1["rows"],
  maxRows: number,
) {
  if (rows.length <= maxRows) return rows;
  return Array.from(
    { length: maxRows },
    (_, index) => rows[Math.round((index * (rows.length - 1)) / (maxRows - 1))],
  );
}

function toChartRows(rows: TrainingVisualizationV1["rows"]) {
  return rows.map((row) => ({
    label: row.label,
    ...row.values,
  }));
}

function formatValue(value: unknown, unit: string, swimmingPace = false) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  if (unit === "s/km") {
    const seconds = Math.round(swimmingPace ? value / 10 : value);
    const distance = swimmingPace ? "100m" : "km";
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}/${distance}`;
  }
  const digits = Number.isInteger(value) ? 0 : value < 10 ? 2 : 1;
  return `${value.toLocaleString(undefined, { maximumFractionDigits: digits })}${
    unit === "count" || unit === "load" ? "" : ` ${unit}`
  }`;
}

function trainingMeasureLabel(
  measure: TrainingAnalysisMeasure,
  t: ReturnType<typeof useTranslations<"AiCoachPage.trainingVisualization">>,
) {
  return measure === "ATL" || measure === "CTL" || measure === "TSB" ? measure : t(`measures.${measure}`);
}

function TrainingVisualizationSvgPlot({
  data,
  series,
  variant,
  heightPx,
  historyDomain,
  historyTick,
  swimmingPace,
  compact = false,
  areaGradientPrefix,
}: {
  data: Array<Record<string, unknown>>;
  series: Array<TrainingVisualizationSeries & { label: string }>;
  variant: "LINE" | "AREA" | "BAR" | "STACKED_BAR";
  heightPx: number;
  historyDomain?: (bounds: [number, number]) => [number, number];
  historyTick?: (value: number) => string;
  swimmingPace: boolean;
  compact?: boolean;
  areaGradientPrefix: string;
}) {
  const { ref, size } = useSvgChartSize(compact ? 300 : 620, heightPx);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const isBar = variant === "BAR" || variant === "STACKED_BAR";
  const isStacked = variant === "STACKED_BAR";
  const isArea = variant === "AREA";

  const yAxisWidth = historyDomain ? 54 : compact ? 34 : 38;
  const margin = {
    top: compact ? 8 : 12,
    right: compact ? 8 : 12,
    bottom: compact ? 20 : 24,
    left: yAxisWidth,
  };
  const plotW = Math.max(1, size.width - margin.left - margin.right);
  const plotH = Math.max(1, heightPx - margin.top - margin.bottom);

  let rawMin = Infinity;
  let rawMax = -Infinity;
  for (const row of data) {
    if (isStacked) {
      let sum = 0;
      for (const s of series) {
        const v = row[s.key];
        if (typeof v === "number" && Number.isFinite(v) && v > 0) sum += v;
      }
      rawMin = Math.min(rawMin, 0);
      rawMax = Math.max(rawMax, sum);
    } else {
      for (const s of series) {
        const v = row[s.key];
        if (typeof v === "number" && Number.isFinite(v)) {
          rawMin = Math.min(rawMin, v);
          rawMax = Math.max(rawMax, v);
        }
      }
    }
  }
  if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax)) {
    rawMin = 0;
    rawMax = 10;
  }

  let domainLo = isBar ? Math.min(0, rawMin) : rawMin;
  let domainHi = isBar ? Math.max(1, rawMax) : rawMax;
  if (historyDomain && !isBar) {
    [domainLo, domainHi] = historyDomain([rawMin, rawMax]);
  }
  const { min: yMin, max: yMax, ticks: yTicks } = computeNiceTicks(
    domainLo,
    domainHi,
    compact ? 4 : 5,
  );
  const ySpan = Math.max(1e-6, yMax - yMin);
  const slotW = plotW / Math.max(1, data.length);

  const xPos = (idx: number) => {
    if (isBar) return margin.left + idx * slotW + slotW / 2;
    if (data.length <= 1) return margin.left + plotW / 2;
    return margin.left + (idx / (data.length - 1)) * plotW;
  };
  const yPos = (val: number) =>
    margin.top + plotH - ((val - yMin) / ySpan) * plotH;
  const zeroY = yPos(Math.max(yMin, Math.min(yMax, 0)));

  const xTickIndices = selectTickIndices(
    data.length,
    plotW,
    compact ? 44 : 54,
    true,
  );

  const handlePointerMove = (event: React.MouseEvent<SVGSVGElement>) => {
    if (data.length === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const relX = ((event.clientX - rect.left) / rect.width) * size.width;
    const clamped = Math.max(margin.left, Math.min(margin.left + plotW, relX));
    let nextIdx: number;
    if (isBar) {
      nextIdx = Math.max(
        0,
        Math.min(data.length - 1, Math.floor((clamped - margin.left) / slotW)),
      );
    } else if (data.length <= 1) {
      nextIdx = 0;
    } else {
      const ratio = (clamped - margin.left) / plotW;
      nextIdx = Math.max(
        0,
        Math.min(data.length - 1, Math.round(ratio * (data.length - 1))),
      );
    }
    setHoverIdx(nextIdx);
  };

  const hoveredRow = hoverIdx != null ? data[hoverIdx] : null;
  const hoverX = hoverIdx != null ? xPos(hoverIdx) : 0;

  return (
    <div
      ref={ref}
      className="relative h-full w-full select-none tabular-nums"
      onMouseLeave={() => setHoverIdx(null)}
    >
      <svg
        aria-hidden="true"
        width={size.width}
        height={heightPx}
        viewBox={`0 0 ${size.width} ${heightPx}`}
        className="block h-full w-full overflow-visible"
        onMouseMove={handlePointerMove}
      >
        {isArea ? (
          <defs>
            {series.map((item) => (
              <linearGradient
                key={item.key}
                id={`${areaGradientPrefix}-${item.key}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop
                  offset="5%"
                  stopColor={chartSeriesColor(item.key)}
                  stopOpacity={0.2}
                />
                <stop
                  offset="95%"
                  stopColor={chartSeriesColor(item.key)}
                  stopOpacity={0}
                />
              </linearGradient>
            ))}
          </defs>
        ) : null}

        {/* Cartesian horizontal grid */}
        <g data-chart-grid="">
          {yTicks.map((tick) => {
            const y = yPos(tick);
            return (
              <line
                key={tick}
                x1={margin.left}
                x2={margin.left + plotW}
                y1={y}
                y2={y}
                stroke="var(--chart-grid)"
                strokeDasharray="3 3"
                strokeOpacity={0.45}
              />
            );
          })}
        </g>

        {/* Y axis labels */}
        <g data-chart-axis="y">
          {yTicks.map((tick) => (
            <text
              key={tick}
              x={margin.left - 8}
              y={yPos(tick) + 3}
              textAnchor="end"
              fontSize={compact ? 10 : 11}
              fill="var(--muted-foreground)"
            >
              {historyTick
                ? historyTick(tick)
                : Number.isInteger(tick)
                  ? String(tick)
                  : tick.toFixed(1)}
            </text>
          ))}
        </g>

        {/* X axis labels */}
        <g data-chart-axis="x">
          {xTickIndices.map((idx) => (
            <text
              key={`${String(data[idx]?.label ?? idx)}-${idx}`}
              x={xPos(idx)}
              y={margin.top + plotH + (compact ? 14 : 16)}
              textAnchor="middle"
              fontSize={compact ? 10 : 11}
              fill="var(--muted-foreground)"
            >
              {String(data[idx]?.label ?? "")}
            </text>
          ))}
        </g>

        {/* Hover cursor */}
        {hoverIdx != null ? (
          isBar ? (
            <rect
              x={margin.left + hoverIdx * slotW + 2}
              y={margin.top}
              width={Math.max(0, slotW - 4)}
              height={plotH}
              rx={6}
              fill="var(--muted-foreground)"
              fillOpacity={0.05}
            />
          ) : (
            <line
              x1={hoverX}
              x2={hoverX}
              y1={margin.top}
              y2={margin.top + plotH}
              stroke="var(--muted-foreground)"
              strokeDasharray="2 2"
              strokeOpacity={0.7}
              strokeWidth={2}
            />
          )
        ) : null}

        {/* Bars */}
        {isBar
          ? (() => {
              const sCount = isStacked ? 1 : Math.max(1, series.length);
              const barGap = sCount > 1 ? 2 : 0;
              const rawBarW = (slotW * 0.72 - barGap * (sCount - 1)) / sCount;
              const barW = Math.max(3, Math.min(34, rawBarW));
              const groupW = barW * sCount + barGap * (sCount - 1);

              return series.map((item, sIdx) => (
                <g key={item.key} data-chart-series-bar={item.key}>
                  {data.map((row, rIdx) => {
                    const rawVal = row[item.key];
                    if (typeof rawVal !== "number" || !Number.isFinite(rawVal)) {
                      return null;
                    }
                    let yTop: number;
                    let yBot: number;
                    let x: number;
                    if (isStacked) {
                      let below = 0;
                      for (let prev = 0; prev < sIdx; prev++) {
                        const prevVal = row[series[prev].key];
                        if (typeof prevVal === "number" && prevVal > 0) {
                          below += prevVal;
                        }
                      }
                      yBot = yPos(below);
                      yTop = yPos(below + Math.max(0, rawVal));
                      x = xPos(rIdx) - barW / 2;
                    } else {
                      const vy = yPos(rawVal);
                      yTop = Math.min(vy, zeroY);
                      yBot = Math.max(vy, zeroY);
                      x = xPos(rIdx) - groupW / 2 + sIdx * (barW + barGap);
                    }
                    const h = Math.max(0, yBot - yTop);
                    if (h <= 0) return null;
                    const roundTop =
                      !isStacked || sIdx === series.length - 1;
                    return (
                      <path
                        key={`${item.key}-${rIdx}`}
                        d={buildRoundedRectPath(
                          x,
                          yTop,
                          barW,
                          h,
                          roundTop ? [4, 4, 0, 0] : [0, 0, 0, 0],
                        )}
                        fill={chartSeriesColor(item.key)}
                        fillOpacity={hoverIdx === rIdx ? 0.9 : 0.68}
                      />
                    );
                  })}
                </g>
              ));
            })()
          : null}

        {/* Area & Line series */}
        {!isBar
          ? series.map((item, index) => {
              const pts = data.map((row, rIdx) => {
                const v = row[item.key];
                return typeof v === "number" && Number.isFinite(v)
                  ? { x: xPos(rIdx), y: yPos(v), idx: rIdx }
                  : null;
              });
              const lineD = buildMonotonePath(pts);
              const areaD = isArea
                ? buildAreaPath(pts, margin.top + plotH, true)
                : "";
              const activePt = hoverIdx != null ? pts[hoverIdx] : null;
              const strokeWidth = compact ? 2.25 : index === 0 ? 2.5 : 2;
              const strokeOpacity = compact ? 0.9 : index === 0 ? 0.92 : 0.76;

              return (
                <g key={item.key}>
                  {areaD ? (
                    <path
                      d={areaD}
                      fill={`url(#${areaGradientPrefix}-${item.key})`}
                    />
                  ) : null}
                  {lineD ? (
                    <path
                      data-chart-series-line={item.key}
                      d={lineD}
                      fill="none"
                      stroke={chartSeriesColor(item.key)}
                      strokeWidth={strokeWidth}
                      strokeOpacity={strokeOpacity}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ) : null}
                  {activePt ? (
                    <circle
                      cx={activePt.x}
                      cy={activePt.y}
                      r={5}
                      fill={chartSeriesColor(item.key)}
                      stroke="var(--card)"
                      strokeWidth={2}
                    />
                  ) : null}
                </g>
              );
            })
          : null}
      </svg>

      {hoveredRow && hoverIdx != null ? (
        <SvgTooltipPortal
          x={hoverX}
          y={margin.top + 4}
          containerWidth={size.width}
          containerHeight={heightPx}
        >
          <ChartTooltipFrame className="bg-popover shadow-popover backdrop-blur-none">
            <div className="font-medium text-foreground">
              {String(hoveredRow.label ?? "")}
            </div>
            <div className="grid gap-1">
              {series.map((item) => {
                const rawVal = hoveredRow[item.key];
                if (rawVal == null) return null;
                const color =
                  trainingMeasureColor(item.key) || getMetricColor("neutral");
                return (
                  <div
                    key={item.key}
                    className="flex min-w-40 flex-1 items-center gap-2"
                  >
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: color }}
                    />
                    <span className="text-muted-foreground">{item.label}</span>
                    <span className="ml-auto pl-3 font-mono font-medium tabular-nums text-foreground">
                      {formatValue(Number(rawVal), item.unit, swimmingPace)}
                    </span>
                  </div>
                );
              })}
            </div>
          </ChartTooltipFrame>
        </SvgTooltipPortal>
      ) : null}
    </div>
  );
}

export function TrainingVisualizationContent({
  value,
  onOpenMeasure,
}: {
  value: TrainingVisualizationV1;
  onOpenMeasure?: (measure: TrainingAnalysisMeasure) => void;
}) {
  const t = useTranslations("AiCoachPage.trainingVisualization");
  const format = useFormatter();
  const swimmingPace = value.provenance.sportTypes.length === 1 && value.provenance.sportTypes[0] === "SWIM";
  const reduceMotion = useReducedMotion();
  const animateCharts = !reduceMotion && process.env.NODE_ENV !== "test";
  const areaGradientPrefix = `training-area-${useId().replace(/:/g, "")}`;
  const series = value.series.map((item) => ({
    ...item,
    label: item.label || trainingMeasureLabel(item.key, t),
  }));
  const config = Object.fromEntries(
    series.map((item) => [
      item.key,
      {
        label: item.label,
        theme: trainingMeasureTheme(item.key),
      },
    ]),
  ) satisfies ChartConfig;
  const maxChartRows =
    value.view === "BAR" || value.view === "STACKED_BAR"
      ? MAX_BAR_CHART_ROWS
      : MAX_LINE_CHART_ROWS;
  const chartRows = sampleChartRows(value.rows, maxChartRows);
  const data = toChartRows(chartRows);
  // History curves show changes in a state (weight, threshold…), unlike bars
  // whose lengths need a zero baseline. Keep the actual scale visible on Y.
  const historyDomain =
    value.provenance.source === "METRICS"
      ? ([min, max]: [number, number]): [number, number] => {
          const padding = Math.max(
            (max - min) * 0.2,
            Math.abs(max) * 0.005,
            0.1,
          );
          return [Math.max(0, min - padding), max + padding];
        }
      : undefined;
  const historyTick = historyDomain
    ? (number: number) => Number(number.toFixed(2)).toString()
    : undefined;

  if (value.view === "METRIC_STRIP") {
    return (
      <CoachCard.StatGrid
        items={series.map((item) => {
          const detail = value.provenance.coverageDetails?.[item.key];
          const coverage = value.provenance.coverage[item.key];
          const displayValue = formatValue(value.summary[item.key], item.unit, swimmingPace);
          return {
            label: item.label,
            value: (
              <>
                {onOpenMeasure && value.summary[item.key] != null ? (
                  <Button size="auto" variant="link" onClick={() => onOpenMeasure(item.key)}
                    aria-label={`${t("openChart")} · ${item.label}`}>
                    {displayValue}
                  </Button>
                ) : displayValue}
                {value.observedAt && coverage != null && coverage < 1 ? (
                  <span className="block text-xs font-normal text-muted-foreground">
                    {detail && detail.total > 0
                      ? `${format.number(detail.known)}/${format.number(detail.total, detail.unit === "min" ? { style: "unit", unit: "minute" } : {})} · `
                      : null}
                    {t("coverageValue", { value: Math.round(coverage * 100) })}
                  </span>
                ) : null}
              </>
            ),
          };
        })}
      />
    );
  }

  if (value.view === "TABLE" || data.length === 0) {
    return <TrainingVisualizationTable value={value} series={series} />;
  }

  const plotVariant: "LINE" | "AREA" | "BAR" | "STACKED_BAR" =
    value.view === "BAR" ||
    value.view === "STACKED_BAR" ||
    value.view === "AREA"
      ? value.view
      : "LINE";

  return (
    <motion.div
      className="min-w-0 space-y-2"
      initial={animateCharts ? { opacity: 0, y: 6 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
    >
      {value.view !== "SMALL_MULTIPLES" && series.length > 1 ? (
        <div className="flex flex-wrap gap-x-4 gap-y-1 px-1 text-xs text-muted-foreground">
          {series.map((item) => (
            <span key={item.key} className="inline-flex items-center gap-2">
              <TrainingSeriesDot measure={item.key} />
              {item.label}
              {item.unit !== "load" && item.unit !== "count"
                ? ` (${item.unit})`
                : ""}
            </span>
          ))}
        </div>
      ) : null}
      {value.view === "SMALL_MULTIPLES" ? (
        <div className="grid min-w-0 gap-x-6 gap-y-4 md:grid-cols-2">
          {series.map((item) => (
            <div key={item.key} className="pt-2">
              <div className="mb-1 text-xs font-medium text-muted-foreground">
                {item.label}
              </div>
              <ChartContainer
                config={config}
                role="img"
                aria-label={`${value.title} · ${item.label}`}
                className="h-[140px] w-full rounded-none bg-transparent dark:bg-transparent"
              >
                <TrainingVisualizationSvgPlot
                  data={data}
                  series={[item]}
                  variant="LINE"
                  heightPx={140}
                  historyDomain={historyDomain}
                  historyTick={historyTick}
                  swimmingPace={swimmingPace}
                  compact
                  areaGradientPrefix={areaGradientPrefix}
                />
              </ChartContainer>
            </div>
          ))}
        </div>
      ) : (
        <ChartContainer
          config={config}
          role="img"
          aria-label={value.title}
          className="h-[220px] w-full rounded-none bg-transparent dark:bg-transparent"
        >
          <TrainingVisualizationSvgPlot
            data={data}
            series={series}
            variant={plotVariant}
            heightPx={220}
            historyDomain={historyDomain}
            historyTick={historyTick}
            swimmingPace={swimmingPace}
            areaGradientPrefix={areaGradientPrefix}
          />
        </ChartContainer>
      )}
      {chartRows.length < value.rows.length ? (
        <p className="text-xs leading-5 text-muted-foreground">
          {t("sampledData", {
            shown: chartRows.length,
            total: value.rows.length,
          })}
        </p>
      ) : null}
      <details className="pt-1 text-xs text-muted-foreground">
        <summary className="cursor-pointer select-none py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {t("showData")}
        </summary>
        <TrainingVisualizationTable value={value} series={series} />
      </details>
    </motion.div>
  );
}

function TrainingVisualizationTable({
  value,
  series,
}: {
  value: TrainingVisualizationV1;
  series: TrainingVisualizationSeries[];
}) {
  const t = useTranslations("AiCoachPage.trainingVisualization");
  const pageSize = 20;
  const openActivity = useContext(CoachActivityPreviewContext);
  const swimmingPace = value.provenance.sportTypes.length === 1 && value.provenance.sportTypes[0] === "SWIM";
  const [page, setPage] = useState(0);
  const pageCount = Math.max(1, Math.ceil(value.rows.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const startIndex = safePage * pageSize;
  const endIndex = Math.min(startIndex + pageSize, value.rows.length);
  const visibleRows = value.rows.slice(startIndex, endIndex);

  return (
    <div className="w-full min-w-0 max-w-full space-y-2 pt-1">
      <div className="w-full min-w-0 max-w-full overflow-x-auto rounded-control bg-card">
        <table className="w-full min-w-[360px] text-left text-xs">
          <thead className="bg-surface text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">
                {value.x.label || t("bucket")}
              </th>
              {series.map((item) => (
                <th
                  key={item.key}
                  className="px-3 py-2 text-right font-medium"
                >
                  {item.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => {
              const target = readCoachActivityView({ kind: "activity_detail", hashId: row.activityHashId, section: "overview" });
              return (
              <tr key={row.key} className="even:bg-surface/60">
                <td className="max-w-[220px] truncate px-3 py-2">
                  {target && openActivity ? (
                    <Button size="auto" variant="link" className="inline-block truncate" onClick={() => openActivity(target, row.label)}>
                      {row.label}
                    </Button>
                  ) : target ? (
                    <Link className="underline" href={`/activities/${target.hashId}`}>{row.label}</Link>
                  ) : row.label}
                  {target && row.start ? <span className="block text-muted-foreground">{row.start}</span> : null}
                </td>
                {series.map((item) => (
                  <td
                    key={item.key}
                    className="px-3 py-2 text-right tabular-nums"
                  >
                    {formatValue(row.values[item.key], item.unit, swimmingPace || row.sportType === "SWIM")}
                  </td>
                ))}
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {value.rows.length > pageSize ? (
        <div className="flex items-center justify-between gap-3 px-1">
          <span className="tabular-nums text-muted-foreground">
            {t("rowsRange", {
              start: startIndex + 1,
              end: endIndex,
              total: value.rows.length,
            })}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label={t("previousPage")}
              disabled={safePage === 0}
              onClick={() => setPage(Math.max(0, safePage - 1))}
              className="inline-flex h-7 w-7 items-center justify-center rounded-control bg-card text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35"
            >
              <HugeIcon icon={ArrowLeft01Icon} className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label={t("nextPage")}
              disabled={safePage >= pageCount - 1}
              onClick={() => setPage(Math.min(pageCount - 1, safePage + 1))}
              className="inline-flex h-7 w-7 items-center justify-center rounded-control bg-card text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35"
            >
              <HugeIcon icon={ArrowRight01Icon} className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function TrainingVisualizationCoverageNote({
  value,
}: {
  value: TrainingVisualizationV1;
}) {
  const t = useTranslations("AiCoachPage.trainingVisualization");
  if (value.provenance.complete && !value.provenance.truncated) return null;
  return (
    <p className="pt-2 text-xs leading-5 text-muted-foreground">
      {t("partialData")}
    </p>
  );
}

export function TrainingVisualizationCard({
  payload,
  chartRef,
  summary = false,
}: {
  payload: unknown;
  chartRef?: Pick<CoachChartView, "messageId" | "deliveryId">;
  summary?: boolean;
}) {
  const t = useTranslations("AiCoachPage.trainingVisualization");
  const openChart = useContext(CoachChartPreviewContext);
  const openLocal = useContext(CoachLocalPreviewContext);
  const id = useId();
  if (summary && openLocal) {
    const v2 = isTrainingVisualizationV2(payload) ? payload : null;
    const v1 = isTrainingVisualizationV1(payload) ? payload : null;
    const value = v2 ?? v1;
    if (!value) return null;
    const range = v2?.provenance.query ?? v1?.provenance;
    const dated = range && "from" in range && range.from && range.to ? `${range.from} – ${range.to}` : undefined;
    const metrics = v2?.highlights?.slice(0, 4).map(({ label, value, unit }) => ({
      label, value: formatValue(value, unit ?? ""),
    })) ?? v1?.series.filter(({ key }) => v1.summary[key] != null).slice(0, 4).map(({ key, label, unit }) => ({
      label: label || trainingMeasureLabel(key, t), value: formatValue(v1.summary[key], unit),
    })) ?? [];
    const requiresFetch = value.detail && chartRef && openChart;
    const hasData = v2 ? v2.panels.length > 0 || metrics.length > 0 : Boolean(v1?.rows.length || metrics.length);
    return (
      <CoachPreviewCard icon={ChartBarLineIcon} title={value.title}
        subtitle={[v1?.observationDate ?? dated ?? value.subtitle, v1?.provenance.metricSource
          ? t(`sources.${v1.provenance.metricSource}`) : undefined].filter(Boolean).join(" · ")}
        actionLabel={t("openChart")}
        onOpen={requiresFetch
          ? () => openChart({
              ...chartRef,
              fingerprint: value.provenance.fingerprint,
              ...(v1?.series?.[0]?.key ? { measure: v1.series[0].key } : {}),
              ...(v1?.provenance?.source ? { source: v1.provenance.source } : {}),
            }, value.title)
          : hasData ? () => openLocal(
              id,
              value.title,
              <TrainingVisualizationCard payload={value} />,
              {
                kind: "chart",
                measure: v1?.series?.[0]?.key,
                source: v1?.provenance?.source,
              },
            ) : undefined}
        actions={requiresFetch && v1?.view === "METRIC_STRIP" ? (
          <div className="flex flex-wrap gap-1">
            {v1.series.filter(({ key }) => v1.summary[key] != null).slice(0, 4).map(({ key, label }) => (
              <Button key={key} size="sm" variant="ghost" onClick={() => openChart({
                ...chartRef, fingerprint: value.provenance.fingerprint, measure: key,
              }, value.title)}>{t("openChart")} · {label || trainingMeasureLabel(key, t)}</Button>
            ))}
          </div>
        ) : undefined}>
        <CoachPreviewMetrics items={metrics} />
        {!hasData ? <p role="status" className="text-xs text-muted-foreground">{t("exploration.notes.NO_DATA")}</p> : null}
        {v2 && !metrics.length && v2.provenance.matchedCount > 0
          ? <p className="text-xs text-muted-foreground">{t("exploration.records")}: {v2.provenance.matchedCount} · {t("exploration.missing")}: {v2.provenance.missingCount}</p> : null}
      </CoachPreviewCard>
    );
  }
  if (isTrainingVisualizationV2(payload) && payload.highlights) {
    const { from, to } = payload.provenance.query;
    return (
      <CoachCard tone="neutral" dense title={payload.title}
        subtitle={from && to ? `${from} – ${to}` : payload.subtitle}>
        <div className="space-y-2">
          <CoachCard.StatGrid items={payload.highlights.map(({ label, value, unit }) => ({
            label, value: formatValue(value, unit ?? ""),
          }))} />
          {payload.notes
            .filter((note) => note !== "ZONE_CONFIG_CHANGED_AFTER_ACTIVITIES")
            .map((note) => (
              <p key={note} className="text-xs text-muted-foreground">{t(`exploration.notes.${note}`)}</p>
            ))}
          {payload.detail && chartRef?.messageId && openChart ? (
            <Button size="sm" variant="secondary" onClick={() => openChart({
              ...chartRef, fingerprint: payload.provenance.fingerprint,
            }, payload.title)}>{t("openChart")}</Button>
          ) : null}
        </div>
      </CoachCard>
    );
  }
  if (isTrainingVisualizationV2(payload))
    return <TrainingExplorationCard value={payload} />;
  if (!isTrainingVisualizationV1(payload)) return null;
  const range = `${payload.provenance.from} → ${payload.provenance.to}`;
  const sourceLabel = payload.provenance.metricSource
    ? t(`sources.${payload.provenance.metricSource}`)
    : undefined;
  const noValue = payload.series.every(({ key }) => payload.summary[key] == null);
  return (
    <CoachCard
      tone="neutral"
      icon={<HugeIcon icon={ChartBarLineIcon} className="h-4 w-4" />}
      title={payload.title}
      subtitle={[payload.subtitle, payload.observationDate ?? range, sourceLabel]
        .filter(Boolean)
        .join(" · ")}
      dense
      showAccent={false}
      className="w-full min-w-0 max-w-full"
    >
      <TrainingVisualizationContent
        value={payload}
        onOpenMeasure={payload.detail && chartRef?.messageId && openChart
          ? (measure) => openChart({ ...chartRef, fingerprint: payload.provenance.fingerprint, measure }, payload.title)
          : undefined}
      />
      {payload.observedAt && (payload.summary.ACTIVITY_COUNT === 0 || noValue) ? (
        <p role="status" className="text-xs text-muted-foreground">{t("exploration.notes.NO_DATA")}</p>
      ) : null}
      {noValue && payload.detail && chartRef?.messageId && openChart ? (
        <Button size="sm" variant="secondary" onClick={() => openChart({
          ...chartRef, fingerprint: payload.provenance.fingerprint,
        }, payload.title)}>{t("openChart")}</Button>
      ) : null}
      <TrainingVisualizationCoverageNote value={payload} />
    </CoachCard>
  );
}
