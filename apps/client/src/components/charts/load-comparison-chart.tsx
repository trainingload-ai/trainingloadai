"use client";

import { inlineAxisInset, useTickWidth } from "@/components/charts/svg/inline-axis";
import { overviewBars } from "@trainingloadai/design-tokens/charts";
import { palette as tokenPalette } from "@trainingloadai/design-tokens/colors";

import { useId, useState } from "react";
import {
  ChartContainer,
  ChartTooltipFrame,
  type ChartConfig,
} from "@/components/ui/chart";
import {
  buildLinearPath,
  buildRoundedRectPath,
  computeNiceTicks,
  SvgTooltipPortal,
  useSvgChartSize,
} from "@/components/charts/svg/SvgChartPrimitives";
import { cn } from "@/lib/utils";

export type LoadComparisonChartPoint = {
  key: string;
  label: string;
  actual: number | null;
  planned: number;
  activityCount?: number;
  selectionKey?: string;
};

export function LoadComparisonChart({
  data,
  actualLabel,
  plannedLabel,
  ariaLabel,
  className,
  selectedKey,
  onPointSelect,
  xAxisHeight = 30,
  compact = false,
  activityCountLabel,
}: {
  data: LoadComparisonChartPoint[];
  actualLabel: string;
  plannedLabel: string;
  ariaLabel: string;
  className?: string;
  selectedKey?: string;
  onPointSelect?: (key: string) => void;
  xAxisHeight?: number;
  compact?: boolean;
  activityCountLabel?: (count: number) => string;
}) {
  const patternId = `load-comparison-${useId().replace(/:/g, "")}`;
  const { ref, size } = useSvgChartSize(480, 176);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const config = {
    actual: {
      label: actualLabel,
      theme: {
        light: tokenPalette["violet-600"],
        dark: tokenPalette["violet-400"],
      },
    },
    planned: {
      label: plannedLabel,
      theme: {
        light: tokenPalette["violet-600"],
        dark: tokenPalette["violet-400"],
      },
    },
  } satisfies ChartConfig;

  const selectedIndex = data.findIndex(
    (point) => (point.selectionKey ?? point.key) === selectedKey,
  );
  const maxLoad = data.reduce(
    (max, point) => Math.max(max, point.actual ?? 0, point.planned),
    0,
  );
  const { max: yMax, ticks } = computeNiceTicks(0, Math.max(1, maxLoad), 4, true);

  const tickWidth = useTickWidth(ref, ticks.map(String), size.width);
  const margin = {
    top: 12,
    right: 2,
    bottom: Math.max(20, xAxisHeight),
    left: compact ? 0 : 2,
  };
  const plotW = Math.max(1, size.width - margin.left - margin.right);
  const plotH = Math.max(1, size.height - margin.top - margin.bottom);
  const inset = inlineAxisInset(plotW, data.length, tickWidth + overviewBars.barMaxWidth / 2 + 6);
  const slotW = (plotW - inset) / Math.max(1, data.length);
  const labelStep = compact && slotW < 40 ? 2 : 1;
  const barW = Math.min(overviewBars.barMaxWidth, slotW * overviewBars.barWidthFactor);

  const xCenter = (index: number) => margin.left + index * slotW + slotW / 2;
  const yToPx = (val: number) =>
    margin.top + plotH - (Math.max(0, val) / Math.max(1, yMax)) * plotH;

  const actualLinePath = buildLinearPath(
    data.map((pt, idx) =>
      pt.actual == null ? null : { x: xCenter(idx), y: yToPx(pt.actual) },
    ),
  );

  const hoveredPoint = hoverIdx != null ? data[hoverIdx] : null;

  return (
    <div className="relative">
      <ChartContainer
        config={config}
        role={onPointSelect ? "group" : "img"}
        aria-label={ariaLabel}
        className={cn(
          "aspect-auto h-44 w-full rounded-none bg-transparent tabular-nums dark:bg-transparent",
          onPointSelect && "cursor-pointer",
          className,
        )}
      >
        <div
          ref={ref}
          className="relative h-full w-full select-none"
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
              <pattern
                id={patternId}
                width="6"
                height="6"
                patternUnits="userSpaceOnUse"
              >
                <rect
                  width="6"
                  height="6"
                  fill="var(--color-planned)"
                  fillOpacity={0.1}
                />
                <path
                  d="M-1 1L1-1 M0 6L6 0 M5 7L7 5"
                  stroke="var(--color-planned)"
                  strokeWidth={1}
                  strokeOpacity={0.42}
                />
              </pattern>
            </defs>

            {/* Horizontal grid lines + right Y axis ticks */}
            {ticks.map((tick) => {
              const y = yToPx(tick);
              return (
                <g key={tick}>
                  <line
                    x1={margin.left}
                    x2={margin.left + plotW}
                    y1={y}
                    y2={y}
                    stroke="var(--chart-grid)"
                    strokeOpacity={0.45}
                    strokeDasharray="2 3"
                  />
                  <text
                    data-chart-y=""
                    x={margin.left + plotW - 1}
                    y={y + 3}
                    textAnchor="end"
                    fontSize={11}
                    fill="var(--muted-foreground)"
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            {/* Selected point vertical reference line */}
            {selectedIndex >= 0 ? (
              <line
                x1={xCenter(selectedIndex)}
                x2={xCenter(selectedIndex)}
                y1={margin.top}
                y2={margin.top + plotH}
                stroke="var(--color-actual)"
                strokeDasharray="3 3"
                strokeOpacity={0.28}
              />
            ) : null}

            {/* Hover column highlight */}
            {hoverIdx != null ? (
              <rect
                x={margin.left + hoverIdx * slotW + 2}
                y={margin.top}
                width={Math.max(0, slotW - 4)}
                height={plotH}
                rx={6}
                fill="var(--muted-foreground)"
                fillOpacity={0.05}
              />
            ) : null}

            {/* Planned bars (hatched pattern) */}
            {data.map((point, idx) => {
              const cx = xCenter(idx);
              const y = yToPx(point.planned);
              const h = Math.max(0, margin.top + plotH - y);
              if (h <= 0) return null;
              return (
                <path
                  key={`planned-${point.key}`}
                  d={buildRoundedRectPath(
                    cx - barW / 2,
                    y,
                    barW,
                    h,
                    [overviewBars.barRadius, overviewBars.barRadius, 0, 0],
                  )}
                  fill={`url(#${patternId})`}
                  stroke="var(--color-planned)"
                  strokeOpacity={0.24}
                  strokeWidth={1}
                />
              );
            })}

            {/* Actual line */}
            {actualLinePath ? (
              <path
                d={actualLinePath}
                fill="none"
                stroke="var(--color-actual)"
                strokeWidth={2.5}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ) : null}

            {/* Actual dots */}
            {data.map((point, idx) => {
              if (point.actual == null) return null;
              const cx = xCenter(idx);
              const cy = yToPx(point.actual);
              const isActive = hoverIdx === idx;
              return (
                <circle
                  key={`dot-${point.key}`}
                  cx={cx}
                  cy={cy}
                  r={isActive ? 5 : 3}
                  fill="var(--color-actual)"
                  fillOpacity={isActive ? 1 : 0.4}
                  stroke={isActive ? "var(--background)" : "none"}
                  strokeWidth={isActive ? 2 : 0}
                />
              );
            })}

            {/* X axis labels + interactive column overlays */}
            {data.map((point, idx) => {
              const cx = xCenter(idx);
              const slotLeft = margin.left + idx * slotW;
              return (
                <g key={`x-${point.key}`}>
                  {idx % labelStep === 0 && (
                    <text
                      x={cx}
                      y={margin.top + plotH + (compact ? 16 : 18)}
                      textAnchor="middle"
                      fontSize={11}
                      fill="var(--muted-foreground)"
                    >
                      {point.label}
                    </text>
                  )}
                  <rect
                    x={slotLeft}
                    y={margin.top}
                    width={slotW}
                    height={plotH + margin.bottom}
                    fill="transparent"
                    onMouseEnter={() => setHoverIdx(idx)}
                    onClick={
                      onPointSelect
                        ? () =>
                            onPointSelect(point.selectionKey ?? point.key)
                        : undefined
                    }
                  />
                </g>
              );
            })}
          </svg>

          {hoveredPoint && hoverIdx != null ? (
            <SvgTooltipPortal
              x={xCenter(hoverIdx)}
              y={margin.top + 4}
              containerWidth={size.width}
              containerHeight={size.height}
            >
              <ChartTooltipFrame>
                <div className="font-medium text-foreground">
                  {activityCountLabel && hoveredPoint.activityCount != null
                    ? `${hoveredPoint.key} · ${activityCountLabel(hoveredPoint.activityCount)}`
                    : hoveredPoint.key}
                </div>
                <div className="grid gap-1">
                  <div className="flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2 text-muted-foreground">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 rounded-micro"
                        style={{ backgroundColor: "var(--color-actual)" }}
                      />
                      {actualLabel}
                    </span>
                    <span className="font-mono font-medium tabular-nums text-foreground">
                      {hoveredPoint.actual?.toLocaleString() ?? "—"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2 text-muted-foreground">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 rounded-micro opacity-50"
                        style={{ backgroundColor: "var(--color-planned)" }}
                      />
                      {plannedLabel}
                    </span>
                    <span className="font-mono font-medium tabular-nums text-foreground">
                      {hoveredPoint.planned.toLocaleString()}
                    </span>
                  </div>
                </div>
              </ChartTooltipFrame>
            </SvgTooltipPortal>
          ) : null}
        </div>
      </ChartContainer>

      {onPointSelect ? (
        <div className="sr-only focus-within:not-sr-only focus-within:absolute focus-within:inset-x-3 focus-within:bottom-2 focus-within:z-10 focus-within:flex focus-within:justify-center focus-within:gap-1 focus-within:rounded-control focus-within:bg-background focus-within:p-1 focus-within:shadow-sm">
          {data.map((point) => {
            const pointKey = point.selectionKey ?? point.key;
            return (
              <button
                key={pointKey}
                type="button"
                aria-pressed={pointKey === selectedKey}
                onClick={() => onPointSelect(pointKey)}
                className="rounded-sm px-2 py-1 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {point.label}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
