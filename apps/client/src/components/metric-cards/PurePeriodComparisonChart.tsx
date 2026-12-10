"use client";

import { useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { PeriodComparisonBody } from "@shared/coach-metric-card";
import { useChartPalette } from "@/hooks/useChartPalette";
import { cn } from "@/lib/utils";
import { MinimalTooltipCard } from "./MetricCardShell";
import {
  METRIC_AXIS_TICK_STYLE,
  METRIC_INNER_Y_TICK_STYLE,
  resolveMetricColorToken,
} from "./metric-card-color";

export function PurePeriodComparisonChart({
  body,
  density = "page",
  heightPx,
  effectiveBadgeLabel,
}: {
  body: PeriodComparisonBody;
  density?: "page" | "embedded";
  heightPx?: number;
  effectiveBadgeLabel: string;
}) {
  const palette = useChartPalette();
  const isCompact = density === "embedded";

  if (body.comparisonVariant === "source_compare") {
    return (
      <div className="space-y-2">
        {body.rows.map((row) => (
          <div
            key={row.key}
            className="grid grid-cols-3 gap-2 rounded-control bg-surface p-2"
          >
            {body.periods.map((period) => {
              const cell = row.values[period.key];
              const isEffective = row.effectiveKey === period.key;
              return (
                <div
                  key={period.key}
                  className={cn(
                    "min-w-0 rounded-control px-2 py-2",
                    isEffective ? "bg-card shadow-card" : "bg-transparent",
                  )}
                >
                  <div className="flex items-center gap-1 text-caption text-muted-foreground">
                    <span className="truncate">{period.label}</span>
                    {isEffective ? (
                      <span className="shrink-0 rounded-badge bg-success-soft px-1 py-1 text-caption font-medium text-success">
                        {effectiveBadgeLabel}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-1 truncate text-sm font-semibold tabular-nums text-foreground">
                    {cell?.display ?? "—"}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    );
  }

  if (body.comparisonVariant === "grouped_bars") {
    const chartData = useMemo(
      () =>
        body.rows.map((row) => ({
          label: row.label,
          ...Object.fromEntries(
            body.periods.map((p) => [p.key, row.values[p.key]?.raw ?? 0]),
          ),
          __row: row,
        })),
      [body.periods, body.rows],
    );
    const resolvedHeight = heightPx ?? (isCompact ? 156 : 200);
    return (
      <div className="w-full" style={{ height: resolvedHeight }}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
          <BarChart
            data={chartData}
            margin={{ top: 12, right: 6, left: 2, bottom: 0 }}
          >
            <CartesianGrid
              vertical={false}
              stroke="currentColor"
              strokeOpacity={0.05}
            />
            <XAxis
              dataKey="label"
              axisLine={false}
              tickLine={false}
              tickMargin={6}
              tick={METRIC_AXIS_TICK_STYLE}
            />
            <YAxis
              mirror
              width={1}
              axisLine={false}
              tickLine={false}
              tickMargin={4}
              tickCount={isCompact ? 3 : 4}
              tick={METRIC_INNER_Y_TICK_STYLE}
            />
            <Tooltip
              cursor={{ fill: "currentColor", fillOpacity: 0.04 }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const row = (payload[0]?.payload as { __row?: PeriodComparisonBody["rows"][number] })?.__row;
                if (!row) return null;
                return (
                  <MinimalTooltipCard
                    compact={isCompact}
                    header={row.label}
                    rows={body.periods.map((p) => ({
                      label: p.label,
                      value: row.values[p.key]?.display ?? "—",
                      color: resolveMetricColorToken(p.colorToken, palette),
                    }))}
                  />
                );
              }}
            />
            {body.periods.map((period) => (
              <Bar
                key={period.key}
                dataKey={period.key}
                fill={resolveMetricColorToken(period.colorToken, palette)}
                maxBarSize={18}
                radius={[3, 3, 0, 0]}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    );
  }

  // diverging_delta horizontal % bar chart + compact table values
  const data = useMemo(
    () =>
      body.rows.map((row) => ({
        key: row.key,
        label: row.label,
        deltaPct:
          row.deltaRatio != null ? Number((row.deltaRatio * 100).toFixed(1)) : 0,
        deltaDisplay: row.deltaDisplay ?? "0%",
        deltaTone: row.deltaTone ?? "neutral",
        row,
      })),
    [body.rows],
  );

  const absMax = Math.max(
    10,
    ...data.map((d) => Math.abs(d.deltaPct)),
  );
  const domainBound = Math.ceil(absMax / 10) * 10;
  const resolvedHeight =
    heightPx ?? Math.max(isCompact ? 132 : 160, data.length * 32 + 32);

  return (
    <div className="space-y-2">
      <div className="w-full" style={{ height: resolvedHeight }}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
          <BarChart
            layout="vertical"
            data={data}
            margin={{ top: 6, right: 12, left: 4, bottom: 2 }}
          >
            <CartesianGrid
              horizontal={false}
              stroke="currentColor"
              strokeOpacity={0.05}
            />
            <XAxis
              type="number"
              domain={[-domainBound, domainBound]}
              axisLine={false}
              tickLine={false}
              tickMargin={4}
              tickCount={isCompact ? 3 : 5}
              tickFormatter={(v: number) => `${v > 0 ? "+" : ""}${v}%`}
              tick={METRIC_AXIS_TICK_STYLE}
            />
            <YAxis
              type="category"
              dataKey="label"
              width={isCompact ? 76 : 104}
              axisLine={false}
              tickLine={false}
              tickMargin={6}
              interval={0}
              tick={METRIC_AXIS_TICK_STYLE}
            />
            <ReferenceLine
              x={0}
              stroke="currentColor"
              strokeOpacity={0.3}
            />
            <Tooltip
              cursor={{ fill: "currentColor", fillOpacity: 0.04 }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const item = payload[0]?.payload as (typeof data)[number] | undefined;
                if (!item) return null;
                return (
                  <MinimalTooltipCard
                    compact={isCompact}
                    header={item.label}
                    rows={[
                      ...body.periods.map((p) => ({
                        label: p.label,
                        value: item.row.values[p.key]?.display ?? "—",
                        color: resolveMetricColorToken(p.colorToken, palette),
                      })),
                      { label: "Δ", value: item.deltaDisplay },
                    ]}
                  />
                );
              }}
            />
            <Bar
              dataKey="deltaPct"
              maxBarSize={14}
              radius={3}
              isAnimationActive={false}
            >
              {data.map((entry) => (
                <Cell
                  key={entry.key}
                  fill={
                    entry.deltaTone === "positive"
                      ? palette.colors.recovery
                      : entry.deltaTone === "negative"
                        ? palette.colors.warning
                        : palette.colors.fitness
                  }
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
