"use client";

import { useId, useMemo, useState } from "react";
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useChartPalette } from "@/hooks/useChartPalette";
import {
  computePmcLoadBarAxisMax,
  computeTsbPanelDomain,
  resolveTsbBarColor,
} from "@/app/[locale]/(main)/_home/components/pmc-dual-panel-model";
import { MinimalTooltipCard } from "./MetricCardShell";
import {
  METRIC_AXIS_TICK_STYLE,
  METRIC_CURSOR_STYLE,
  METRIC_INNER_Y_TICK_STYLE,
} from "./metric-card-color";

export interface PurePmcDualPanelPoint {
  key: string;
  label: string;
  ctl: number | null;
  atl: number | null;
  tsb: number | null;
  load: number | null;
  projected?: boolean;
}

export function PurePmcDualPanelChart({
  points,
  density = "page",
  heightPx,
  labels,
  optimalTsbBand = [-30, -10],
}: {
  points: PurePmcDualPanelPoint[];
  density?: "page" | "embedded";
  heightPx?: number;
  optimalTsbBand?: [number, number];
  labels: {
    ctl: string;
    atl: string;
    tsb: string;
    load: string;
    tsbPanelTitle: string;
    optimalBandLabel: string;
  };
}) {
  const [hoveredPanel, setHoveredPanel] = useState<"top" | "bottom" | null>(
    null,
  );
  const { colors } = useChartPalette();
  const uid = useId().replace(/:/g, "");
  const syncId = `pure-pmc-dual-${uid}`;
  const ctlGradientId = `purePmcCtl-${uid}`;

  const chartData = useMemo(
    () =>
      points.map((pt) => ({
        ...pt,
        ctlSolid: pt.projected ? null : pt.ctl,
        atlSolid: pt.projected ? null : pt.atl,
        ctlProjected: pt.projected ? pt.ctl : null,
        atlProjected: pt.projected ? pt.atl : null,
      })),
    [points],
  );

  // Connect projection line smoothly from the last historical point
  const bridgedData = useMemo(() => {
    const firstProjIdx = chartData.findIndex((p) => p.projected);
    if (firstProjIdx <= 0) return chartData;
    return chartData.map((row, idx) =>
      idx === firstProjIdx - 1
        ? { ...row, ctlProjected: row.ctl, atlProjected: row.atl }
        : row,
    );
  }, [chartData]);

  const firstProjectedLabel = useMemo(
    () => points.find((p) => p.projected)?.label,
    [points],
  );
  const lastProjectedLabel = useMemo(
    () => [...points].reverse().find((p) => p.projected)?.label,
    [points],
  );

  const tsbDomain = useMemo(
    () =>
      computeTsbPanelDomain(
        points.flatMap((p) => (p.tsb != null ? [p.tsb] : [])),
      ),
    [points],
  );
  const loadAxisMax = useMemo(
    () =>
      computePmcLoadBarAxisMax(
        points.flatMap((p) => (p.load != null ? [p.load] : [])),
      ),
    [points],
  );

  const isCompact = density === "embedded";
  const resolvedHeight = heightPx ?? (isCompact ? 210 : 260);
  const [bandLow, bandHigh] = optimalTsbBand;

  const renderUnifiedTooltip = ({
    active,
    payload,
  }: {
    active?: boolean;
    payload?: ReadonlyArray<{ payload?: PurePmcDualPanelPoint }>;
  }) => {
    if (!active || !payload?.length) return null;
    const pt = payload[0]?.payload;
    if (!pt) return null;
    const fmt = (v: number | null) =>
      v == null ? "—" : Number.isInteger(v) ? String(v) : v.toFixed(1);
    return (
      <MinimalTooltipCard
        compact={isCompact}
        header={pt.key}
        rows={[
          { label: labels.ctl, value: fmt(pt.ctl), color: colors.fitness },
          { label: labels.atl, value: fmt(pt.atl), color: colors.fatigue },
          { label: labels.tsb, value: fmt(pt.tsb), color: colors.form },
          {
            label: labels.load,
            value: pt.load != null ? `${Math.round(pt.load)} TSS` : "—",
            color: colors.actual,
          },
        ]}
      />
    );
  };

  return (
    <div
      className="flex w-full flex-col gap-1"
      style={{ height: resolvedHeight }}
      onMouseLeave={() => setHoveredPanel(null)}
    >
      {/* Top panel: TSS bars + CTL/ATL curves */}
      <div
        className="min-h-0 flex-[3]"
        onMouseEnter={() => setHoveredPanel("top")}
      >
        <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
          <ComposedChart
            data={bridgedData}
            syncId={syncId}
            margin={{ top: 6, right: 4, bottom: 0, left: 4 }}
          >
            <defs>
              <linearGradient id={ctlGradientId} x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor={colors.fitness}
                  stopOpacity={0.18}
                />
                <stop
                  offset="100%"
                  stopColor={colors.fitness}
                  stopOpacity={0.0}
                />
              </linearGradient>
            </defs>
            <CartesianGrid
              vertical={false}
              stroke="currentColor"
              strokeOpacity={0.05}
            />
            <XAxis dataKey="label" hide />
            <YAxis
              yAxisId="fitness"
              mirror
              width={1}
              tick={METRIC_INNER_Y_TICK_STYLE}
              tickLine={false}
              axisLine={false}
              tickMargin={4}
              tickCount={isCompact ? 3 : 4}
            />
            <YAxis
              yAxisId="load"
              orientation="right"
              hide
              domain={[0, loadAxisMax]}
            />
            {firstProjectedLabel && lastProjectedLabel ? (
              <ReferenceArea
                yAxisId="fitness"
                x1={firstProjectedLabel}
                x2={lastProjectedLabel}
                fill={colors.fitness}
                fillOpacity={0.06}
              />
            ) : null}
            <Tooltip
              cursor={METRIC_CURSOR_STYLE}
              wrapperStyle={
                hoveredPanel === "bottom"
                  ? { visibility: "hidden", pointerEvents: "none" }
                  : undefined
              }
              content={(props) =>
                hoveredPanel === "bottom" ? null : renderUnifiedTooltip(props)
              }
            />
            <Bar
              yAxisId="load"
              dataKey="load"
              fill={colors.actual}
              fillOpacity={0.18}
              radius={[2, 2, 0, 0]}
              maxBarSize={10}
              isAnimationActive={false}
            />
            <Area
              yAxisId="fitness"
              type="monotone"
              dataKey="ctlSolid"
              stroke={colors.fitness}
              strokeWidth={2}
              fill={`url(#${ctlGradientId})`}
              dot={false}
              connectNulls={false}
              isAnimationActive={false}
              activeDot={{
                r: 3.5,
                fill: colors.fitness,
                strokeWidth: 2,
                stroke: "var(--card)",
              }}
            />
            <Line
              yAxisId="fitness"
              type="monotone"
              dataKey="atlSolid"
              stroke={colors.fatigue}
              strokeWidth={1.75}
              dot={false}
              connectNulls={false}
              isAnimationActive={false}
              activeDot={{
                r: 3.5,
                fill: colors.fatigue,
                strokeWidth: 2,
                stroke: "var(--card)",
              }}
            />
            {firstProjectedLabel ? (
              <Line
                yAxisId="fitness"
                type="monotone"
                dataKey="ctlProjected"
                stroke={colors.fitness}
                strokeWidth={2}
                strokeDasharray="4 3"
                dot={false}
                connectNulls={false}
                isAnimationActive={false}
              />
            ) : null}
            {firstProjectedLabel ? (
              <Line
                yAxisId="fitness"
                type="monotone"
                dataKey="atlProjected"
                stroke={colors.fatigue}
                strokeWidth={1.5}
                strokeDasharray="4 3"
                dot={false}
                connectNulls={false}
                isAnimationActive={false}
              />
            ) : null}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Bottom panel: independent TSB axis with optimal & danger bands */}
      <div
        className="flex min-h-0 flex-[2] flex-col"
        onMouseEnter={() => setHoveredPanel("bottom")}
      >
        <div className="flex items-center justify-between px-1 text-caption leading-none text-muted-foreground">
          <span>{labels.tsbPanelTitle}</span>
          <span>{labels.optimalBandLabel}</span>
        </div>
        <div className="min-h-0 flex-1">
          <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
            <ComposedChart
              data={bridgedData}
              syncId={syncId}
              margin={{ top: 4, right: 4, bottom: 0, left: 4 }}
            >
              <CartesianGrid
                vertical={false}
                stroke="currentColor"
                strokeOpacity={0.05}
              />
              <XAxis
                dataKey="label"
                tick={METRIC_AXIS_TICK_STYLE}
                tickLine={false}
                axisLine={false}
                tickMargin={6}
                interval={isCompact ? "preserveStartEnd" : "preserveEnd"}
                minTickGap={isCompact ? 44 : 28}
              />
              <YAxis
                mirror
                width={1}
                domain={tsbDomain}
                ticks={isCompact ? [-30, 0, 10] : [-30, -10, 0, 10]}
                tick={METRIC_INNER_Y_TICK_STYLE}
                tickLine={false}
                axisLine={false}
                tickMargin={4}
              />
              <ReferenceArea
                y1={bandLow}
                y2={bandHigh}
                fill={colors.recovery}
                fillOpacity={0.12}
                ifOverflow="extendDomain"
              />
              {tsbDomain[0] < bandLow ? (
                <ReferenceArea
                  y1={tsbDomain[0]}
                  y2={bandLow}
                  fill={colors.danger}
                  fillOpacity={0.08}
                  ifOverflow="extendDomain"
                />
              ) : null}
              <ReferenceLine
                y={0}
                stroke="currentColor"
                strokeOpacity={0.3}
                strokeDasharray="3 3"
              />
              <Tooltip
                cursor={METRIC_CURSOR_STYLE}
                wrapperStyle={
                  hoveredPanel !== "bottom"
                    ? { visibility: "hidden", pointerEvents: "none" }
                    : undefined
                }
                content={(props) =>
                  hoveredPanel === "bottom"
                    ? renderUnifiedTooltip(props)
                    : null
                }
              />
              <Bar
                dataKey="tsb"
                maxBarSize={8}
                radius={[2, 2, 2, 2]}
                isAnimationActive={false}
              >
                {bridgedData.map((entry) => (
                  <Cell
                    key={entry.key}
                    fill={
                      entry.tsb != null
                        ? resolveTsbBarColor(entry.tsb, colors)
                        : colors.form
                    }
                    fillOpacity={entry.projected ? 0.25 : 0.45}
                  />
                ))}
              </Bar>
              <Line
                type="monotone"
                dataKey="tsb"
                stroke={colors.form}
                strokeWidth={1.5}
                dot={false}
                connectNulls={false}
                isAnimationActive={false}
                activeDot={{
                  r: 3,
                  fill: colors.form,
                  strokeWidth: 2,
                  stroke: "var(--card)",
                }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
