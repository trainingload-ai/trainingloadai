"use client";

import { useId, useMemo } from "react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { TimeSeriesMetricBody } from "@shared/coach-metric-card";
import { useChartPalette } from "@/hooks/useChartPalette";
import { MinimalTooltipCard } from "./MetricCardShell";
import {
  METRIC_AXIS_TICK_STYLE,
  METRIC_CURSOR_STYLE,
  METRIC_INNER_Y_TICK_STYLE,
  resolveMetricColorToken,
} from "./metric-card-color";

function formatSeriesValue(
  value: number | null | undefined,
  format: TimeSeriesMetricBody["valueFormat"],
  unit: string,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  if (format === "pace_sec") {
    const rounded = Math.round(value);
    const mins = Math.floor(rounded / 60);
    const rem = rounded % 60;
    return `${mins}:${rem < 10 ? "0" : ""}${rem}${unit ? ` ${unit}` : ""}`;
  }
  if (format === "duration_sec") {
    const mins = Math.round(value / 60);
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
  }
  if (format === "distance_m") {
    const km = value / 1000;
    return `${km.toFixed(1)} km`;
  }
  if (format === "percent") {
    return `${value.toFixed(1)}%`;
  }
  const formatted = Number.isInteger(value)
    ? value.toLocaleString()
    : value.toFixed(1);
  return unit ? `${formatted} ${unit}` : formatted;
}

function formatYAxisTick(
  val: number,
  format: TimeSeriesMetricBody["valueFormat"],
): string {
  if (!Number.isFinite(val)) return "";
  if (format === "pace_sec") {
    const rounded = Math.round(val);
    const mins = Math.floor(rounded / 60);
    const rem = rounded % 60;
    return `${mins}:${rem < 10 ? "0" : ""}${rem}`;
  }
  if (format === "duration_sec") {
    return `${(val / 3600).toFixed(1)}h`;
  }
  if (format === "distance_m") {
    return `${(val / 1000).toFixed(0)}k`;
  }
  if (Math.abs(val) >= 1000) {
    const k = val / 1000;
    return Number.isInteger(k) ? `${k}k` : `${k.toFixed(1)}k`;
  }
  return Number.isInteger(val) ? String(val) : val.toFixed(1);
}

export function PureTimeSeriesChart({
  body,
  density = "page",
  heightPx,
}: {
  body: TimeSeriesMetricBody;
  density?: "page" | "embedded";
  heightPx?: number;
}) {
  const palette = useChartPalette();
  const uid = useId().replace(/:/g, "");
  const isCompact = density === "embedded";
  const resolvedHeight = heightPx ?? (isCompact ? 156 : 200);

  const chartData = useMemo(
    () =>
      body.buckets.map((bucket) => ({
        __key: bucket.key,
        __label: bucket.label,
        __ciRange:
          bucket.ciLow != null && bucket.ciHigh != null
            ? [bucket.ciLow, bucket.ciHigh]
            : undefined,
        ...bucket.values,
      })),
    [body.buckets],
  );

  const hasCiBand = useMemo(
    () => body.buckets.some((b) => b.ciLow != null && b.ciHigh != null),
    [body.buckets],
  );

  const resolvedSeries = useMemo(
    () =>
      body.series.map((s) => ({
        ...s,
        color: resolveMetricColorToken(s.colorToken, palette),
        gradId: `tsGrad-${uid}-${s.key.replace(/[^a-zA-Z0-9_-]/g, "")}`,
      })),
    [body.series, palette, uid],
  );

  const yDomain = useMemo<[number | string, number | string]>(() => {
    if (body.zeroBaseline !== false) return [0, "auto"];
    return ["dataMin - 2", "dataMax + 2"];
  }, [body.zeroBaseline]);

  const isStacked =
    body.chartVariant === "stacked_bar" || body.chartVariant === "sleep_stages";
  const isBar = body.chartVariant === "bar";
  const isArea = body.chartVariant === "area";
  const isPlannedActual = body.chartVariant === "planned_vs_actual";

  const ChartComponent =
    (isBar || isStacked) && !hasCiBand ? BarChart : ComposedChart;

  return (
    <div className="w-full" style={{ height: resolvedHeight }}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
        <ChartComponent
          data={chartData}
          margin={{ top: 12, right: 14, left: 10, bottom: 0 }}
        >
          <defs>
            {resolvedSeries.map((s) => (
              <linearGradient
                key={s.gradId}
                id={s.gradId}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop
                  offset="0%"
                  stopColor={s.color}
                  stopOpacity={isBar ? 0.92 : 0.22}
                />
                <stop
                  offset="100%"
                  stopColor={s.color}
                  stopOpacity={isBar ? 0.42 : 0.0}
                />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid
            vertical={false}
            stroke="currentColor"
            strokeOpacity={0.05}
          />
          <XAxis
            dataKey="__label"
            axisLine={false}
            tickLine={false}
            tickMargin={6}
            height={22}
            padding={{ left: 8, right: 8 }}
            interval={isCompact ? "preserveStartEnd" : "preserveEnd"}
            minTickGap={isCompact ? 44 : 28}
            tick={METRIC_AXIS_TICK_STYLE}
          />
          <YAxis
            mirror
            width={1}
            reversed={Boolean(body.yAxisReversed)}
            domain={yDomain}
            axisLine={false}
            tickLine={false}
            tickMargin={4}
            tickCount={isCompact ? 3 : 4}
            tickFormatter={(v: number) => formatYAxisTick(v, body.valueFormat)}
            tick={METRIC_INNER_Y_TICK_STYLE}
          />
          {body.baselineBand ? (
            <ReferenceArea
              y1={body.baselineBand.low}
              y2={body.baselineBand.high}
              fill={palette.colors.recovery}
              fillOpacity={0.12}
              ifOverflow="extendDomain"
            />
          ) : null}
          {body.referenceLine ? (
            <ReferenceLine
              y={body.referenceLine.value}
              stroke="currentColor"
              strokeOpacity={0.3}
              strokeDasharray="3 3"
            />
          ) : null}
          <Tooltip
            cursor={
              isBar || isStacked
                ? { fill: "currentColor", fillOpacity: 0.04 }
                : METRIC_CURSOR_STYLE
            }
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const raw = payload[0]?.payload as
                | Record<string, unknown>
                | undefined;
              if (!raw) return null;
              const header = String(raw.__key ?? raw.__label ?? "");
              const rows = resolvedSeries.map((s) => {
                const v = raw[s.key];
                const num = typeof v === "number" ? v : null;
                return {
                  label: s.label,
                  value: formatSeriesValue(num, body.valueFormat, body.valueUnit),
                  color: s.color,
                };
              });
              return (
                <MinimalTooltipCard
                  compact={isCompact}
                  header={header}
                  rows={rows}
                />
              );
            }}
          />

          {/* Confidence interval band for forecast series */}
          {hasCiBand ? (
            <Area
              type="monotone"
              dataKey="__ciRange"
              stroke="none"
              fill={resolvedSeries[0]?.color ?? palette.colors.fitness}
              fillOpacity={0.14}
              isAnimationActive={false}
            />
          ) : null}

          {/* Direct chart children (no React Fragments — Recharts 2.x requirement) */}
          {isStacked
            ? resolvedSeries.map((s, idx) => (
                <Bar
                  key={s.key}
                  dataKey={s.key}
                  stackId="stack"
                  fill={s.color}
                  fillOpacity={0.86}
                  maxBarSize={18}
                  radius={
                    idx === resolvedSeries.length - 1
                      ? [3, 3, 0, 0]
                      : [0, 0, 0, 0]
                  }
                  isAnimationActive={false}
                />
              ))
            : null}

          {isBar
            ? resolvedSeries.map((s) => (
                <Bar
                  key={s.key}
                  dataKey={s.key}
                  fill={
                    s.role === "comparison"
                      ? palette.plannedBarFill
                      : `url(#${s.gradId})`
                  }
                  maxBarSize={18}
                  radius={[4, 4, 2, 2]}
                  isAnimationActive={false}
                />
              ))
            : null}

          {isPlannedActual
            ? resolvedSeries.map((s) =>
                s.role === "planned" ? (
                  <Bar
                    key={s.key}
                    dataKey={s.key}
                    fill={palette.plannedBarFill}
                    maxBarSize={18}
                    radius={[3, 3, 0, 0]}
                    isAnimationActive={false}
                  />
                ) : (
                  <Line
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    stroke={s.color}
                    strokeWidth={2}
                    dot={{ r: 2.5, fill: s.color }}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                ),
              )
            : null}

          {isArea
            ? resolvedSeries.map((s) => (
                <Area
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  stroke={s.color}
                  strokeWidth={s.role === "comparison" ? 1.5 : 2}
                  strokeDasharray={
                    s.role === "comparison" || s.role === "forecast"
                      ? "4 3"
                      : undefined
                  }
                  fill={
                    s.role === "comparison" ? "none" : `url(#${s.gradId})`
                  }
                  dot={false}
                  connectNulls={false}
                  isAnimationActive={false}
                  activeDot={{
                    r: 3.5,
                    fill: s.color,
                    strokeWidth: 2,
                    stroke: "var(--card)",
                  }}
                />
              ))
            : null}

          {body.chartVariant === "line"
            ? resolvedSeries.map((s) => (
                <Line
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  stroke={s.color}
                  strokeWidth={s.role === "comparison" ? 1.5 : 2}
                  strokeDasharray={
                    s.role === "comparison" || s.role === "forecast"
                      ? "4 3"
                      : undefined
                  }
                  dot={chartData.length <= 14 ? { r: 2.5, fill: s.color } : false}
                  connectNulls={false}
                  isAnimationActive={false}
                  activeDot={{
                    r: 3.5,
                    fill: s.color,
                    strokeWidth: 2,
                    stroke: "var(--card)",
                  }}
                />
              ))
            : null}
        </ChartComponent>
      </ResponsiveContainer>
    </div>
  );
}
