"use client";

import { useMemo, useState } from "react";
import type { PeriodComparisonBody } from "@shared/coach-metric-card";
import {
  buildRoundedRectPath,
  computeNiceTicks,
  SvgTooltipPortal,
  useSvgChartSize,
} from "@/components/charts/svg/SvgChartPrimitives";
import { useChartPalette } from "@/hooks/useChartPalette";
import { cn } from "@/lib/utils";
import { MinimalTooltipCard } from "./MetricCardShell";
import { resolveMetricColorToken } from "./metric-card-color";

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
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const divergingData = useMemo(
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

  const defaultHeight =
    body.comparisonVariant === "grouped_bars"
      ? (heightPx ?? (isCompact ? 156 : 200))
      : (heightPx ??
        Math.max(isCompact ? 132 : 160, divergingData.length * 32 + 32));

  const { ref, size } = useSvgChartSize(420, defaultHeight);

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
    const resolvedHeight = heightPx ?? (isCompact ? 156 : 200);
    const margin = { top: 14, right: 8, bottom: 22, left: 6 };
    const plotW = Math.max(1, size.width - margin.left - margin.right);
    const plotH = Math.max(1, resolvedHeight - margin.top - margin.bottom);

    const allVals = body.rows.flatMap((row) =>
      body.periods.map((p) => row.values[p.key]?.raw ?? 0),
    );
    const maxVal = Math.max(1, ...allVals);
    const { max: yMax, ticks: yTicks } = computeNiceTicks(
      0,
      maxVal,
      isCompact ? 3 : 4,
    );

    const slotW = plotW / Math.max(1, body.rows.length);
    const periodCount = Math.max(1, body.periods.length);
    const barGap = periodCount > 1 ? 3 : 0;
    const rawBarW = (slotW * 0.68 - barGap * (periodCount - 1)) / periodCount;
    const barW = Math.max(4, Math.min(18, rawBarW));
    const groupW = barW * periodCount + barGap * (periodCount - 1);
    const yToPx = (val: number) =>
      margin.top + plotH - (Math.max(0, val) / Math.max(1e-6, yMax)) * plotH;

    const hoveredRow = hoverIdx != null ? body.rows[hoverIdx] : null;
    const hoverX =
      hoverIdx != null ? margin.left + hoverIdx * slotW + slotW / 2 : 0;

    return (
      <div
        ref={ref}
        data-chart-kind="period-comparison-grouped"
        className="relative w-full select-none tabular-nums"
        style={{ height: resolvedHeight }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <svg
          aria-hidden="true"
          width={size.width}
          height={resolvedHeight}
          viewBox={`0 0 ${size.width} ${resolvedHeight}`}
          className="block h-full w-full overflow-visible"
        >
          {yTicks.map((tick) => {
            const y = yToPx(tick);
            return (
              <g key={tick}>
                <line
                  x1={margin.left}
                  x2={margin.left + plotW}
                  y1={y}
                  y2={y}
                  stroke="currentColor"
                  strokeOpacity={0.05}
                />
                <text
                  x={margin.left + 4}
                  y={y - 4}
                  textAnchor="start"
                  fontSize={10}
                  fill="currentColor"
                  fillOpacity={0.45}
                >
                  {Number.isInteger(tick) ? String(tick) : tick.toFixed(1)}
                </text>
              </g>
            );
          })}

          {body.rows.map((row, rowIdx) => {
            const slotLeft = margin.left + rowIdx * slotW;
            const groupLeft = slotLeft + (slotW - groupW) / 2;
            const isHovered = hoverIdx === rowIdx;

            return (
              <g key={row.key} onMouseEnter={() => setHoverIdx(rowIdx)}>
                <rect
                  x={slotLeft}
                  y={margin.top}
                  width={slotW}
                  height={plotH}
                  fill="currentColor"
                  fillOpacity={isHovered ? 0.04 : 0}
                />
                {body.periods.map((period, pIdx) => {
                  const raw = row.values[period.key]?.raw ?? 0;
                  const y = yToPx(raw);
                  const h = Math.max(0, margin.top + plotH - y);
                  if (h <= 0) return null;
                  return (
                    <path
                      key={period.key}
                      d={buildRoundedRectPath(
                        groupLeft + pIdx * (barW + barGap),
                        y,
                        barW,
                        h,
                        [3, 3, 0, 0],
                      )}
                      fill={resolveMetricColorToken(period.colorToken, palette)}
                    />
                  );
                })}
                <text
                  x={slotLeft + slotW / 2}
                  y={margin.top + plotH + 15}
                  textAnchor="middle"
                  fontSize={10}
                  fill="currentColor"
                  fillOpacity={0.45}
                >
                  {row.label}
                </text>
              </g>
            );
          })}
        </svg>

        {hoveredRow && hoverIdx != null ? (
          <SvgTooltipPortal
            x={hoverX}
            y={margin.top + 4}
            containerWidth={size.width}
            containerHeight={resolvedHeight}
          >
            <MinimalTooltipCard
              compact={isCompact}
              header={hoveredRow.label}
              rows={body.periods.map((p) => ({
                label: p.label,
                value: hoveredRow.values[p.key]?.display ?? "—",
                color: resolveMetricColorToken(p.colorToken, palette),
              }))}
            />
          </SvgTooltipPortal>
        ) : null}
      </div>
    );
  }

  // diverging_delta horizontal % bar chart
  const absMax = Math.max(10, ...divergingData.map((d) => Math.abs(d.deltaPct)));
  const domainBound = Math.ceil(absMax / 10) * 10;
  const resolvedHeight =
    heightPx ??
    Math.max(isCompact ? 132 : 160, divergingData.length * 32 + 32);

  const labelWidth = isCompact ? 76 : 104;
  const margin = { top: 6, right: 14, bottom: 22, left: labelWidth + 8 };
  const plotW = Math.max(1, size.width - margin.left - margin.right);
  const plotH = Math.max(1, resolvedHeight - margin.top - margin.bottom);
  const rowH = plotH / Math.max(1, divergingData.length);
  const barH = Math.min(14, Math.max(6, rowH * 0.48));

  const xToPx = (val: number) =>
    margin.left + ((val + domainBound) / (domainBound * 2)) * plotW;
  const zeroX = xToPx(0);
  const xTicks = isCompact
    ? [-domainBound, 0, domainBound]
    : [-domainBound, -domainBound / 2, 0, domainBound / 2, domainBound];

  const hoveredItem = hoverIdx != null ? divergingData[hoverIdx] : null;

  return (
    <div className="space-y-2">
      <div
        ref={ref}
        data-chart-kind="period-comparison-diverging"
        className="relative w-full select-none tabular-nums"
        style={{ height: resolvedHeight }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <svg
          aria-hidden="true"
          width={size.width}
          height={resolvedHeight}
          viewBox={`0 0 ${size.width} ${resolvedHeight}`}
          className="block h-full w-full overflow-visible"
        >
          {xTicks.map((tickVal) => {
            const x = xToPx(tickVal);
            return (
              <g key={tickVal}>
                <line
                  x1={x}
                  x2={x}
                  y1={margin.top}
                  y2={margin.top + plotH}
                  stroke="currentColor"
                  strokeOpacity={0.05}
                />
                <text
                  x={x}
                  y={margin.top + plotH + 14}
                  textAnchor="middle"
                  fontSize={10}
                  fill="currentColor"
                  fillOpacity={0.45}
                >
                  {tickVal > 0 ? `+${tickVal}%` : `${tickVal}%`}
                </text>
              </g>
            );
          })}

          <line
            x1={zeroX}
            x2={zeroX}
            y1={margin.top}
            y2={margin.top + plotH}
            stroke="currentColor"
            strokeOpacity={0.3}
          />

          {divergingData.map((entry, idx) => {
            const rowTop = margin.top + idx * rowH;
            const cy = rowTop + rowH / 2;
            const valX = xToPx(entry.deltaPct);
            const barX = Math.min(zeroX, valX);
            const barW = Math.max(1, Math.abs(valX - zeroX));
            const fill =
              entry.deltaTone === "positive"
                ? palette.colors.recovery
                : entry.deltaTone === "negative"
                  ? palette.colors.warning
                  : palette.colors.fitness;

            return (
              <g key={entry.key} onMouseEnter={() => setHoverIdx(idx)}>
                <rect
                  x={margin.left}
                  y={rowTop}
                  width={plotW}
                  height={rowH}
                  fill="currentColor"
                  fillOpacity={hoverIdx === idx ? 0.04 : 0}
                />
                <text
                  x={margin.left - 8}
                  y={cy + 3}
                  textAnchor="end"
                  fontSize={10}
                  fill="currentColor"
                  fillOpacity={0.45}
                >
                  {entry.label}
                </text>
                <rect
                  x={barX}
                  y={cy - barH / 2}
                  width={barW}
                  height={barH}
                  rx={3}
                  ry={3}
                  fill={fill}
                />
              </g>
            );
          })}
        </svg>

        {hoveredItem && hoverIdx != null ? (
          <SvgTooltipPortal
            x={xToPx(hoveredItem.deltaPct)}
            y={margin.top + hoverIdx * rowH}
            containerWidth={size.width}
            containerHeight={resolvedHeight}
          >
            <MinimalTooltipCard
              compact={isCompact}
              header={hoveredItem.label}
              rows={[
                ...body.periods.map((p) => ({
                  label: p.label,
                  value: hoveredItem.row.values[p.key]?.display ?? "—",
                  color: resolveMetricColorToken(p.colorToken, palette),
                })),
                { label: "Δ", value: hoveredItem.deltaDisplay },
              ]}
            />
          </SvgTooltipPortal>
        ) : null}
      </div>
    </div>
  );
}
