"use client";

import { useId, useMemo } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { CurveProfileBody } from "@shared/coach-metric-card";
import { ZoneProgressBar } from "@/components/charts/zone-progress-bar";
import { useChartPalette } from "@/hooks/useChartPalette";
import { cn } from "@/lib/utils";
import { MinimalTooltipCard } from "./MetricCardShell";
import {
  METRIC_AXIS_TICK_STYLE,
  METRIC_CURSOR_STYLE,
  METRIC_INNER_Y_TICK_STYLE,
  resolveMetricColorToken,
} from "./metric-card-color";

function formatPaceSec(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "--";
  const rounded = Math.round(sec);
  const mins = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return `${mins}:${rem < 10 ? "0" : ""}${rem}`;
}

export function PureCurveProfileChart({
  body,
  density = "page",
  heightPx,
  labels,
}: {
  body: CurveProfileBody;
  density?: "page" | "embedded";
  heightPx?: number;
  labels: {
    profile: string;
    level: string;
    value: string;
    primary: string;
    comparison?: string;
  };
}) {
  const palette = useChartPalette();
  const uid = useId().replace(/:/g, "");
  const gradId = `pureCurveFill-${uid}`;
  const isCompact = density === "embedded";
  const resolvedHeight = heightPx ?? (isCompact ? 156 : 200);
  const strokeColor = resolveMetricColorToken(
    body.segments[0]?.colorToken ?? (body.yAxisReversed ? "speed" : "power"),
    palette,
  );
  const hasComparison = useMemo(
    () => body.segments.some((s) => s.comparisonValue != null),
    [body.segments],
  );
  const chartData = useMemo(
    () =>
      body.segments.map((seg) => ({
        label: seg.label,
        value: seg.value,
        comparisonValue: seg.comparisonValue ?? null,
        displayValue: seg.displayValue,
        accessoryText: seg.accessoryText,
      })),
    [body.segments],
  );

  if (body.curveVariant === "profile_bars") {
    return (
      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col overflow-hidden rounded-control",
          !isCompact && "h-full",
        )}
      >
        <div className="grid shrink-0 grid-cols-[minmax(84px,112px)_minmax(0,1fr)_60px] items-center bg-surface px-2 py-2 text-caption font-medium text-muted-foreground">
          <div>{labels.profile}</div>
          <div>{labels.level}</div>
          <div className="text-right">{labels.value}</div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          {body.segments.map((seg) => {
            const color = resolveMetricColorToken(seg.colorToken, palette);
            const safePct = Math.min(100, Math.max(0, seg.percentOfMax ?? 0));
            const barText = seg.accessoryText || `${Math.round(safePct)}%`;
            return (
              <div
                key={seg.key}
                className="relative grid min-h-0 flex-1 grid-cols-[minmax(84px,112px)_minmax(0,1fr)_60px] items-center bg-card px-2 py-1 text-caption"
              >
                <span
                  aria-hidden="true"
                  className="absolute inset-0 opacity-[0.04] dark:opacity-[0.08]"
                  style={{ backgroundColor: color }}
                />
                <div className="relative z-[1] flex min-w-0 items-center gap-2 pr-2">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0"
                    style={{ backgroundColor: color }}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium leading-tight text-foreground">
                      {seg.label}
                    </div>
                    {seg.subtitle ? (
                      <div className="truncate text-caption leading-tight text-muted-foreground">
                        {seg.subtitle}
                      </div>
                    ) : null}
                  </div>
                </div>
                <div className="relative z-[1] pr-2">
                  <ZoneProgressBar
                    percent={safePct}
                    color={color}
                    ariaLabel={`${seg.label} ${barText}`}
                    valueLabel={barText}
                  />
                </div>
                <div className="relative z-[1] text-right text-caption font-medium tabular-nums text-foreground">
                  {seg.displayValue}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="w-full" style={{ height: resolvedHeight }}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
        <ComposedChart
          data={chartData}
          margin={{ top: 12, right: 6, left: 2, bottom: 0 }}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity={0.2} />
              <stop offset="100%" stopColor={strokeColor} stopOpacity={0.0} />
            </linearGradient>
          </defs>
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
            interval={isCompact ? "preserveStartEnd" : 0}
          />
          <YAxis
            mirror
            width={1}
            reversed={Boolean(body.yAxisReversed)}
            domain={
              body.yAxisReversed
                ? ["dataMin - 15", "dataMax + 15"]
                : ["dataMin - 10", "dataMax + 5"]
            }
            tickFormatter={(v: number) =>
              body.valueFormat === "pace_sec"
                ? formatPaceSec(v)
                : String(Math.round(v))
            }
            tick={METRIC_INNER_Y_TICK_STYLE}
            tickLine={false}
            axisLine={false}
            tickMargin={4}
            tickCount={isCompact ? 3 : 4}
          />
          <Tooltip
            cursor={METRIC_CURSOR_STYLE}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const pt = payload[0]?.payload as
                | {
                    label: string;
                    value: number | null;
                    comparisonValue: number | null;
                    displayValue: string;
                    accessoryText?: string;
                  }
                | undefined;
              if (!pt) return null;
              const rows = [
                {
                  label: labels.primary,
                  value: pt.displayValue,
                  color: strokeColor,
                },
                ...(pt.comparisonValue != null
                  ? [
                      {
                        label: body.comparisonLabel || labels.comparison || "",
                        value:
                          body.valueFormat === "pace_sec"
                            ? `${formatPaceSec(pt.comparisonValue)} ${body.valueUnit}`
                            : `${Math.round(pt.comparisonValue)} ${body.valueUnit}`.trim(),
                        color: palette.plannedDashedStroke,
                      },
                    ]
                  : []),
                ...(pt.accessoryText
                  ? [{ label: "Date", value: pt.accessoryText }]
                  : []),
              ];
              return (
                <MinimalTooltipCard
                  compact={isCompact}
                  header={pt.label}
                  rows={rows}
                />
              );
            }}
          />
          <Area
            type="monotone"
            dataKey="value"
            stroke={strokeColor}
            strokeWidth={2}
            fill={`url(#${gradId})`}
            dot={false}
            connectNulls={false}
            isAnimationActive={false}
            activeDot={{
              r: 3.5,
              fill: strokeColor,
              strokeWidth: 2,
              stroke: "var(--card)",
            }}
          />
          {hasComparison ? (
            <Line
              type="monotone"
              dataKey="comparisonValue"
              stroke={palette.plannedDashedStroke}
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
  );
}
