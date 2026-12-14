"use client";

import { useState } from "react";
import { useLocale } from "next-intl";
import { ChartContainer, ChartTooltipFrame } from "@/components/ui/chart";
import {
  SvgTooltipPortal,
  useSvgChartSize,
} from "@/components/charts/svg/SvgChartPrimitives";

export type ReviewComparisonPoint = {
  metric: string;
  label: string;
  value: number;
  change: string;
  current: string;
  previous: string;
};

export function ReviewPeriodComparisonChart({
  title,
  currentLabel,
  previousLabel,
  points,
}: {
  title: string;
  currentLabel: string;
  previousLabel: string;
  points: ReviewComparisonPoint[];
}) {
  const locale = useLocale();
  const chartHeight = points.length * 32 + 42;
  const { ref, size } = useSvgChartSize(480, chartHeight);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const tickFormatter = new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const values = points.map((point) => point.value);
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const interval = Math.max((max - min) / 5, 0.001);
  const scale = 10 ** Math.floor(Math.log10(interval));
  const step =
    (interval <= scale
      ? 1
      : interval <= 2 * scale
        ? 2
        : interval <= 5 * scale
          ? 5
          : 10) * scale;
  const firstTick = min === max ? -1 : Math.floor(min / step);
  const lastTick = min === max ? 1 : Math.ceil(max / step);
  const ticks = Array.from(
    { length: lastTick - firstTick + 1 },
    (_, index) => (firstTick + index) * step,
  );
  const domainMin = ticks[0] ?? -step;
  const domainMax = ticks[ticks.length - 1] ?? step;
  const span = Math.max(1e-6, domainMax - domainMin);

  const margin = { top: 10, right: 16, bottom: 26, left: 132 };
  const plotW = Math.max(1, size.width - margin.left - margin.right);
  const plotH = Math.max(1, chartHeight - margin.top - margin.bottom);
  const rowH = plotH / Math.max(1, points.length);
  const barH = Math.min(13, Math.max(6, rowH * 0.45));

  const xToPx = (val: number) =>
    margin.left + ((val - domainMin) / span) * plotW;
  const zeroX = xToPx(0);
  const hoveredPoint = hoverIdx != null ? points[hoverIdx] : null;

  return (
    <ChartContainer
      config={{
        value: {
          label: title,
          theme: {
            light: "var(--color-palette-teal-700)",
            dark: "var(--color-palette-teal-600)",
          },
        },
      }}
      className="aspect-auto w-full"
      style={{ height: chartHeight }}
    >
      <div
        ref={ref}
        className="relative h-full w-full select-none tabular-nums"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <svg
          role="img"
          aria-label={title}
          width={size.width}
          height={chartHeight}
          viewBox={`0 0 ${size.width} ${chartHeight}`}
          className="block h-full w-full overflow-visible"
        >
          {/* Vertical dashed grid lines + bottom X axis ticks */}
          {ticks.map((tickVal) => {
            const x = xToPx(tickVal);
            return (
              <g key={tickVal}>
                <line
                  x1={x}
                  x2={x}
                  y1={margin.top}
                  y2={margin.top + plotH}
                  stroke="var(--chart-grid)"
                  strokeDasharray="3 3"
                />
                <text
                  x={x}
                  y={margin.top + plotH + 16}
                  textAnchor="middle"
                  fontSize={11}
                  fill="var(--muted-foreground)"
                >
                  {tickFormatter.format(tickVal)}
                </text>
              </g>
            );
          })}

          {/* Zero baseline reference line */}
          <line
            x1={zeroX}
            x2={zeroX}
            y1={margin.top}
            y2={margin.top + plotH}
            stroke="var(--muted-foreground)"
            strokeOpacity={0.5}
          />

          {/* Rows & diverging horizontal bars */}
          {points.map((point, idx) => {
            const rowTop = margin.top + idx * rowH;
            const cy = rowTop + rowH / 2;
            const valX = xToPx(point.value);
            const barX = Math.min(zeroX, valX);
            const barW = Math.max(1, Math.abs(valX - zeroX));
            const isHovered = hoverIdx === idx;
            const labelText =
              point.label.length > 16
                ? `${point.label.slice(0, 15)}…`
                : point.label;

            return (
              <g
                key={point.metric}
                onMouseEnter={() => setHoverIdx(idx)}
              >
                <rect
                  x={margin.left}
                  y={rowTop}
                  width={plotW}
                  height={rowH}
                  fill={isHovered ? "var(--muted)" : "transparent"}
                  fillOpacity={isHovered ? 0.45 : 0}
                />
                <text
                  x={margin.left - 10}
                  y={cy + 4}
                  textAnchor="end"
                  fontSize={11}
                  fill="var(--muted-foreground)"
                >
                  {labelText}
                </text>
                <rect
                  x={barX}
                  y={cy - barH / 2}
                  width={barW}
                  height={barH}
                  rx={2}
                  ry={2}
                  fill="var(--color-value)"
                />
              </g>
            );
          })}
        </svg>

        {hoveredPoint && hoverIdx != null ? (
          <SvgTooltipPortal
            x={xToPx(hoveredPoint.value)}
            y={margin.top + hoverIdx * rowH}
            containerWidth={size.width}
            containerHeight={chartHeight}
          >
            <ChartTooltipFrame>
              <div className="font-medium text-foreground">
                {hoveredPoint.label}
              </div>
              <div className="grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 tabular-nums">
                <span className="text-muted-foreground">{currentLabel}</span>
                <span className="text-end font-mono">
                  {hoveredPoint.current}
                </span>
                <span className="text-muted-foreground">{previousLabel}</span>
                <span className="text-end font-mono">
                  {hoveredPoint.previous}
                </span>
                <span className="text-muted-foreground">{title}</span>
                <span className="text-end font-mono font-medium">
                  {hoveredPoint.change}
                </span>
              </div>
            </ChartTooltipFrame>
          </SvgTooltipPortal>
        ) : null}
      </div>
    </ChartContainer>
  );
}
