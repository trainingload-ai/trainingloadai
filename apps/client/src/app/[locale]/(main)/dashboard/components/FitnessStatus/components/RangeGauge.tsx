"use client";

import React from "react";
import { cn } from "@/lib/utils";
import { toTrackPercent } from "../fitness-thresholds";

export type StatusPillTone =
  | "positive"
  | "info"
  | "warning"
  | "danger"
  | "peak"
  | "neutral";

const STATUS_PILL_CLASSES: Record<StatusPillTone, string> = {
  positive: "bg-success/12 text-success",
  info: "bg-info/12 text-info",
  warning: "bg-warning/12 text-warning",
  danger: "bg-destructive/12 text-destructive",
  peak: "bg-load/12 text-load",
  neutral: "bg-surface text-muted-foreground",
};

export function StatusPill({
  label,
  tone = "neutral",
  className,
}: {
  label: string;
  tone?: StatusPillTone;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-badge px-2 py-1 text-caption font-medium leading-none",
        STATUS_PILL_CLASSES[tone],
        className,
      )}
    >
      {label}
    </span>
  );
}

export interface RangeGaugeSegment {
  from: number;
  to: number;
  color: string;
}

export interface RangeGaugeTick {
  value: number;
  label: string;
  emphasize?: boolean;
}

/**
 * Semantic range gauge with segmented background zones, threshold ticks, and a
 * circular cursor dot. Preferred over left-filled progress bars for signed or
 * midpoint-optimal metrics (TSB, ACWR, Monotony, VO2max, Strain).
 */
export function RangeGauge({
  min,
  max,
  value,
  segments,
  ticks,
  cursorColor,
  zeroAxis = false,
  caption,
  ariaLabel,
}: {
  min: number;
  max: number;
  value: number | undefined;
  segments: RangeGaugeSegment[];
  ticks: RangeGaugeTick[];
  cursorColor: string;
  zeroAxis?: boolean;
  caption?: string;
  ariaLabel?: string;
}) {
  const hasValue = value !== undefined && Number.isFinite(value);
  const cursorPercent = hasValue ? toTrackPercent(value, min, max) : null;
  const zeroPercent =
    zeroAxis && min < 0 && max > 0 ? toTrackPercent(0, min, max) : null;

  return (
    <div className="flex w-full flex-col gap-2" aria-label={ariaLabel}>
      <div className="relative h-2 w-full">
        <div className="relative h-2 w-full overflow-hidden rounded-full bg-track">
          {segments.map((seg, index) => {
            const left = toTrackPercent(seg.from, min, max);
            const right = toTrackPercent(seg.to, min, max);
            const width = Math.max(0, right - left);
            return (
              <div
                key={`${seg.from}-${seg.to}-${index}`}
                className="absolute inset-y-0 opacity-30 dark:opacity-40"
                style={{
                  left: `${left}%`,
                  width: `${width}%`,
                  backgroundColor: seg.color,
                }}
              />
            );
          })}
          {ticks.map((tick) => {
            const pct = toTrackPercent(tick.value, min, max);
            if (pct <= 1 || pct >= 99) return null;
            return (
              <div
                key={`divider-${tick.value}`}
                className="absolute inset-y-0 w-px bg-card/80"
                style={{ left: `${pct}%` }}
              />
            );
          })}
        </div>

        {zeroPercent !== null ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-1 h-4 w-px bg-foreground/60"
            style={{ left: `${zeroPercent}%` }}
          />
        ) : null}

        {cursorPercent !== null ? (
          <div
            role="img"
            aria-label={ariaLabel ?? String(value)}
            className="pointer-events-none absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card shadow-sm"
            style={{
              left: `${cursorPercent}%`,
              backgroundColor: cursorColor,
            }}
          />
        ) : null}
      </div>

      <div className="relative h-4 w-full text-caption leading-none tabular-nums text-muted-foreground">
        {ticks.map((tick) => {
          const pct = toTrackPercent(tick.value, min, max);
          const alignClass =
            pct <= 6
              ? "translate-x-0"
              : pct >= 94
                ? "-translate-x-full"
                : "-translate-x-1/2";
          return (
            <span
              key={`tick-${tick.value}`}
              className={cn(
                "absolute top-0 whitespace-nowrap",
                alignClass,
                tick.emphasize && "font-semibold text-foreground",
              )}
              style={{ left: `${pct}%` }}
            >
              {tick.label}
            </span>
          );
        })}
      </div>

      {caption ? (
        <div className="text-caption leading-none text-muted-foreground">
          {caption}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Compact 14-day inline SVG trend sparkline for ATL/CTL cards.
 */
export function MetricSparkline({
  values,
  color,
  width = 76,
  height = 24,
  ariaLabel,
}: {
  values: number[];
  color: string;
  width?: number;
  height?: number;
  ariaLabel?: string;
}) {
  if (values.length < 2) return null;

  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = maxVal - minVal || 1;
  const padX = 3;
  const padY = 4;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const coords = values.map((val, idx) => {
    const x = padX + (idx / (values.length - 1)) * innerW;
    const y = padY + innerH - ((val - minVal) / span) * innerH;
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  });

  const polylinePoints = coords.map((c) => `${c.x},${c.y}`).join(" ");
  const last = coords[coords.length - 1];

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0 overflow-visible"
      role="img"
      aria-label={ariaLabel}
    >
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={polylinePoints}
      />
      <circle cx={last.x} cy={last.y} r="2.5" fill={color} />
    </svg>
  );
}
