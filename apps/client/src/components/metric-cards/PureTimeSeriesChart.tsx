"use client";

import { useId, useMemo, useState } from "react";
import type { TimeSeriesMetricBody } from "@shared/coach-metric-card";
import {
  buildAreaPath,
  buildBandAreaPath,
  buildMonotonePath,
  buildRoundedRectPath,
  computeNiceTicks,
  selectTickIndices,
  SvgTooltipPortal,
  useSvgChartSize,
} from "@/components/charts/svg/SvgChartPrimitives";
import { useChartPalette } from "@/hooks/useChartPalette";
import { MinimalTooltipCard } from "./MetricCardShell";
import { resolveMetricColorToken } from "./metric-card-color";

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
  const { ref, size } = useSvgChartSize(420, resolvedHeight);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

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

  const isStacked =
    body.chartVariant === "stacked_bar" || body.chartVariant === "sleep_stages";
  const isBar = body.chartVariant === "bar";
  const isArea = body.chartVariant === "area";
  const isPlannedActual = body.chartVariant === "planned_vs_actual";
  const isLine = body.chartVariant === "line";

  const margin = { top: 14, right: 14, bottom: 22, left: 10 };
  const plotW = Math.max(1, size.width - margin.left - margin.right);
  const plotH = Math.max(1, resolvedHeight - margin.top - margin.bottom);

  // Compute Y domain across all visible series, CI bands, baseline bands, and reference line
  const { yMin, yMax, yTicks } = useMemo(() => {
    let minVal = Infinity;
    let maxVal = -Infinity;

    for (const bucket of body.buckets) {
      if (isStacked) {
        let posSum = 0;
        let negSum = 0;
        for (const s of resolvedSeries) {
          const v = bucket.values[s.key];
          if (typeof v === "number" && Number.isFinite(v)) {
            if (v >= 0) posSum += v;
            else negSum += v;
          }
        }
        minVal = Math.min(minVal, negSum);
        maxVal = Math.max(maxVal, posSum);
      } else {
        for (const s of resolvedSeries) {
          const v = bucket.values[s.key];
          if (typeof v === "number" && Number.isFinite(v)) {
            minVal = Math.min(minVal, v);
            maxVal = Math.max(maxVal, v);
          }
        }
      }
      if (bucket.ciLow != null && Number.isFinite(bucket.ciLow)) {
        minVal = Math.min(minVal, bucket.ciLow);
      }
      if (bucket.ciHigh != null && Number.isFinite(bucket.ciHigh)) {
        maxVal = Math.max(maxVal, bucket.ciHigh);
      }
    }

    if (body.baselineBand) {
      minVal = Math.min(minVal, body.baselineBand.low, body.baselineBand.high);
      maxVal = Math.max(maxVal, body.baselineBand.low, body.baselineBand.high);
    }
    if (body.referenceLine && Number.isFinite(body.referenceLine.value)) {
      minVal = Math.min(minVal, body.referenceLine.value);
      maxVal = Math.max(maxVal, body.referenceLine.value);
    }

    if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
      minVal = 0;
      maxVal = 10;
    }

    const lo =
      body.zeroBaseline !== false ? Math.min(0, minVal) : minVal - 2;
    const hi =
      body.zeroBaseline !== false ? Math.max(1, maxVal) : maxVal + 2;

    const nice = computeNiceTicks(lo, hi, isCompact ? 3 : 4);
    return { yMin: nice.min, yMax: nice.max, yTicks: nice.ticks };
  }, [
    body.baselineBand,
    body.buckets,
    body.referenceLine,
    body.zeroBaseline,
    isCompact,
    isStacked,
    resolvedSeries,
  ]);

  const ySpan = Math.max(1e-6, yMax - yMin);
  const bucketCount = body.buckets.length;
  const usesCategorySlots = isBar || isStacked || isPlannedActual;
  const slotW = plotW / Math.max(1, bucketCount);

  const xPos = (idx: number) => {
    if (usesCategorySlots) {
      return margin.left + idx * slotW + slotW / 2;
    }
    if (bucketCount <= 1) return margin.left + plotW / 2;
    return margin.left + 8 + (idx / (bucketCount - 1)) * Math.max(1, plotW - 16);
  };

  const yPos = (val: number) => {
    const ratio = (val - yMin) / ySpan;
    return body.yAxisReversed
      ? margin.top + ratio * plotH
      : margin.top + plotH - ratio * plotH;
  };
  const baselineY = yPos(Math.max(yMin, Math.min(yMax, 0)));

  const xTickIndices = selectTickIndices(
    bucketCount,
    plotW,
    isCompact ? 48 : 36,
    true,
  );

  const hoveredBucket = hoverIdx != null ? body.buckets[hoverIdx] : null;
  const hoverX = hoverIdx != null ? xPos(hoverIdx) : 0;

  return (
    <div
      ref={ref}
      data-chart-kind="time-series"
      data-chart-variant={body.chartVariant}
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
                stopOpacity={isBar ? 0.42 : 0}
              />
            </linearGradient>
          ))}
        </defs>

        {/* Horizontal grid lines & inner Y axis labels */}
        {yTicks.map((tick) => {
          const y = yPos(tick);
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
                {formatYAxisTick(tick, body.valueFormat)}
              </text>
            </g>
          );
        })}

        {/* Baseline band */}
        {body.baselineBand ? (
          <rect
            x={margin.left}
            y={Math.min(
              yPos(body.baselineBand.low),
              yPos(body.baselineBand.high),
            )}
            width={plotW}
            height={Math.abs(
              yPos(body.baselineBand.high) - yPos(body.baselineBand.low),
            )}
            fill={palette.colors.recovery}
            fillOpacity={0.12}
          />
        ) : null}

        {/* Reference line */}
        {body.referenceLine ? (
          <line
            x1={margin.left}
            x2={margin.left + plotW}
            y1={yPos(body.referenceLine.value)}
            y2={yPos(body.referenceLine.value)}
            stroke="currentColor"
            strokeOpacity={0.3}
            strokeDasharray="3 3"
          />
        ) : null}

        {/* Hover cursor */}
        {hoverIdx != null ? (
          isBar || isStacked ? (
            <rect
              x={margin.left + hoverIdx * slotW + 1}
              y={margin.top}
              width={Math.max(0, slotW - 2)}
              height={plotH}
              fill="currentColor"
              fillOpacity={0.04}
            />
          ) : (
            <line
              x1={hoverX}
              x2={hoverX}
              y1={margin.top}
              y2={margin.top + plotH}
              stroke="currentColor"
              strokeOpacity={0.14}
              strokeWidth={1}
            />
          )
        ) : null}

        {/* Confidence interval band */}
        {hasCiBand ? (
          <path
            d={buildBandAreaPath(
              body.buckets.map((b, idx) =>
                b.ciLow != null && b.ciHigh != null
                  ? {
                      x: xPos(idx),
                      yHigh: yPos(b.ciHigh),
                      yLow: yPos(b.ciLow),
                    }
                  : null,
              ),
              true,
            )}
            fill={resolvedSeries[0]?.color ?? palette.colors.fitness}
            fillOpacity={0.14}
          />
        ) : null}

        {/* Stacked bar series */}
        {isStacked
          ? resolvedSeries.map((s, seriesIdx) => {
              const barW = Math.max(4, Math.min(18, slotW * 0.62));
              return (
                <g
                  key={s.key}
                  data-chart-bar-series="stacked"
                  data-series-key={s.key}
                  data-series-fill={s.color}
                >
                  {body.buckets.map((bucket, bIdx) => {
                    const val = bucket.values[s.key];
                    if (typeof val !== "number" || !Number.isFinite(val) || val <= 0) {
                      return null;
                    }
                    let below = 0;
                    for (let prev = 0; prev < seriesIdx; prev++) {
                      const prevVal = bucket.values[resolvedSeries[prev].key];
                      if (typeof prevVal === "number" && prevVal > 0) {
                        below += prevVal;
                      }
                    }
                    const yBottom = yPos(below);
                    const yTop = yPos(below + val);
                    const segH = Math.max(0, yBottom - yTop);
                    if (segH <= 0) return null;
                    const isTopSeries = seriesIdx === resolvedSeries.length - 1;
                    return (
                      <path
                        key={bucket.key}
                        d={buildRoundedRectPath(
                          xPos(bIdx) - barW / 2,
                          yTop,
                          barW,
                          segH,
                          isTopSeries ? [3, 3, 0, 0] : [0, 0, 0, 0],
                        )}
                        fill={s.color}
                        fillOpacity={0.86}
                      />
                    );
                  })}
                </g>
              );
            })
          : null}

        {/* Grouped bar series */}
        {isBar
          ? (() => {
              const sCount = Math.max(1, resolvedSeries.length);
              const gap = sCount > 1 ? 2 : 0;
              const rawW = (slotW * 0.68 - gap * (sCount - 1)) / sCount;
              const barW = Math.max(3, Math.min(18, rawW));
              const groupW = barW * sCount + gap * (sCount - 1);
              return resolvedSeries.map((s, sIdx) => (
                <g
                  key={s.key}
                  data-chart-bar-series="bar"
                  data-series-key={s.key}
                  data-series-fill={s.color}
                >
                  {body.buckets.map((bucket, bIdx) => {
                    const val = bucket.values[s.key];
                    if (typeof val !== "number" || !Number.isFinite(val)) {
                      return null;
                    }
                    const vy = yPos(val);
                    const top = Math.min(vy, baselineY);
                    const h = Math.max(0, Math.abs(vy - baselineY));
                    if (h <= 0) return null;
                    const x =
                      xPos(bIdx) - groupW / 2 + sIdx * (barW + gap);
                    return (
                      <path
                        key={bucket.key}
                        d={buildRoundedRectPath(x, top, barW, h, [4, 4, 2, 2])}
                        fill={
                          s.role === "comparison"
                            ? palette.plannedBarFill
                            : `url(#${s.gradId})`
                        }
                      />
                    );
                  })}
                </g>
              ));
            })()
          : null}

        {/* Planned vs actual combo */}
        {isPlannedActual
          ? resolvedSeries.map((s) => {
              if (s.role === "planned") {
                const barW = Math.max(4, Math.min(18, slotW * 0.56));
                return (
                  <g
                    key={s.key}
                    data-chart-bar-series="planned"
                    data-series-key={s.key}
                    data-series-fill={palette.plannedBarFill}
                  >
                    {body.buckets.map((bucket, bIdx) => {
                      const val = bucket.values[s.key];
                      if (typeof val !== "number" || !Number.isFinite(val) || val <= 0) {
                        return null;
                      }
                      const top = yPos(val);
                      const h = Math.max(0, baselineY - top);
                      return (
                        <path
                          key={bucket.key}
                          d={buildRoundedRectPath(
                            xPos(bIdx) - barW / 2,
                            top,
                            barW,
                            h,
                            [3, 3, 0, 0],
                          )}
                          fill={palette.plannedBarFill}
                        />
                      );
                    })}
                  </g>
                );
              }
              const pts = body.buckets.map((b, idx) => {
                const v = b.values[s.key];
                return typeof v === "number" && Number.isFinite(v)
                  ? { x: xPos(idx), y: yPos(v) }
                  : null;
              });
              const d = buildMonotonePath(pts);
              return (
                <g key={s.key}>
                  {d ? (
                    <path
                      d={d}
                      fill="none"
                      stroke={s.color}
                      strokeWidth={2}
                      strokeLinecap="round"
                    />
                  ) : null}
                  {pts.map((pt, idx) =>
                    pt ? (
                      <circle
                        key={body.buckets[idx].key}
                        cx={pt.x}
                        cy={pt.y}
                        r={hoverIdx === idx ? 3.5 : 2.5}
                        fill={s.color}
                      />
                    ) : null,
                  )}
                </g>
              );
            })
          : null}

        {/* Area series */}
        {isArea
          ? resolvedSeries.map((s) => {
              const pts = body.buckets.map((b, idx) => {
                const v = b.values[s.key];
                return typeof v === "number" && Number.isFinite(v)
                  ? { x: xPos(idx), y: yPos(v) }
                  : null;
              });
              const areaD =
                s.role === "comparison"
                  ? ""
                  : buildAreaPath(pts, margin.top + plotH, true);
              const lineD = buildMonotonePath(pts);
              const activePt = hoverIdx != null ? pts[hoverIdx] : null;
              return (
                <g key={s.key}>
                  {areaD ? <path d={areaD} fill={`url(#${s.gradId})`} /> : null}
                  {lineD ? (
                    <path
                      d={lineD}
                      fill="none"
                      stroke={s.color}
                      strokeWidth={s.role === "comparison" ? 1.5 : 2}
                      strokeDasharray={
                        s.role === "comparison" || s.role === "forecast"
                          ? "4 3"
                          : undefined
                      }
                      strokeLinecap="round"
                    />
                  ) : null}
                  {activePt ? (
                    <circle
                      cx={activePt.x}
                      cy={activePt.y}
                      r={3.5}
                      fill={s.color}
                      stroke="var(--card)"
                      strokeWidth={2}
                    />
                  ) : null}
                </g>
              );
            })
          : null}

        {/* Line series */}
        {isLine
          ? resolvedSeries.map((s) => {
              const pts = body.buckets.map((b, idx) => {
                const v = b.values[s.key];
                return typeof v === "number" && Number.isFinite(v)
                  ? { x: xPos(idx), y: yPos(v) }
                  : null;
              });
              const lineD = buildMonotonePath(pts);
              const showDots = bucketCount <= 14;
              const activePt = hoverIdx != null ? pts[hoverIdx] : null;
              return (
                <g key={s.key}>
                  {lineD ? (
                    <path
                      d={lineD}
                      fill="none"
                      stroke={s.color}
                      strokeWidth={s.role === "comparison" ? 1.5 : 2}
                      strokeDasharray={
                        s.role === "comparison" || s.role === "forecast"
                          ? "4 3"
                          : undefined
                      }
                      strokeLinecap="round"
                    />
                  ) : null}
                  {showDots
                    ? pts.map((pt, idx) =>
                        pt ? (
                          <circle
                            key={body.buckets[idx].key}
                            cx={pt.x}
                            cy={pt.y}
                            r={2.5}
                            fill={s.color}
                          />
                        ) : null,
                      )
                    : null}
                  {activePt ? (
                    <circle
                      cx={activePt.x}
                      cy={activePt.y}
                      r={3.5}
                      fill={s.color}
                      stroke="var(--card)"
                      strokeWidth={2}
                    />
                  ) : null}
                </g>
              );
            })
          : null}

        {/* X axis ticks */}
        {xTickIndices.map((idx) => (
          <text
            key={body.buckets[idx]?.key ?? idx}
            x={xPos(idx)}
            y={margin.top + plotH + 15}
            textAnchor="middle"
            fontSize={10}
            fill="currentColor"
            fillOpacity={0.45}
          >
            {body.buckets[idx]?.label}
          </text>
        ))}

        {/* Interactive hover hit zones */}
        {body.buckets.map((bucket, idx) => {
          const cx = xPos(idx);
          const halfW = usesCategorySlots
            ? slotW / 2
            : bucketCount <= 1
              ? plotW / 2
              : plotW / (bucketCount - 1) / 2;
          return (
            <rect
              key={`hit-${bucket.key}`}
              x={Math.max(margin.left, cx - halfW)}
              y={margin.top}
              width={Math.min(plotW, halfW * 2)}
              height={plotH}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(idx)}
            />
          );
        })}
      </svg>

      {hoveredBucket && hoverIdx != null ? (
        <SvgTooltipPortal
          x={hoverX}
          y={margin.top + 4}
          containerWidth={size.width}
          containerHeight={resolvedHeight}
        >
          <MinimalTooltipCard
            compact={isCompact}
            header={hoveredBucket.key || hoveredBucket.label}
            rows={resolvedSeries.map((s) => {
              const v = hoveredBucket.values[s.key];
              const num = typeof v === "number" ? v : null;
              return {
                label: s.label,
                value: formatSeriesValue(num, body.valueFormat, body.valueUnit),
                color: s.color,
              };
            })}
          />
        </SvgTooltipPortal>
      ) : null}
    </div>
  );
}
