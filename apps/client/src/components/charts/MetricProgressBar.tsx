"use client";

import React from "react";
import { clamp, cn } from "@/lib/utils";

export interface MetricProgressBarProps {
  /** Completion percentage (0-100). Clamped automatically. */
  percent: number;
  /** Calibrated solid fill color from `@trainingloadai/design-tokens/charts`. */
  fillColor: string;
  /** Calibrated track color from `@trainingloadai/design-tokens/charts`. */
  trackColor: string;
  /** Accessible label for the progressbar role. */
  ariaLabel: string;
  /** Optional ARIA value override (defaults to rounded clamped percent). */
  ariaValueNow?: number;
  /** Optional external right-side text label (e.g. "95%" or "—"), never overlaid on the bar. */
  valueLabel?: string;
  /** Optional wrapper class name. */
  className?: string;
}

/**
 * Shared compact solid-fill progress bar for right-column dashboard mini cards.
 * Keeps the percentage text outside the bar on the right so light/dark fills
 * never collide with label contrast at any progress percentage.
 */
export function MetricProgressBar({
  percent,
  fillColor,
  trackColor,
  ariaLabel,
  ariaValueNow,
  valueLabel,
  className,
}: MetricProgressBarProps) {
  const safePercent = clamp(percent, 0, 100);
  const resolvedValueNow = ariaValueNow ?? Math.round(safePercent);

  return (
    <div className={cn("flex min-w-0 flex-1 items-center gap-2", className)}>
      <div
        role="progressbar"
        aria-label={ariaLabel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={resolvedValueNow}
        data-metric-bar-track={trackColor}
        className="relative h-2 min-w-0 flex-1 overflow-hidden rounded-full"
        style={{ backgroundColor: trackColor }}
      >
        <div
          data-metric-bar-fill={fillColor}
          className="h-full rounded-full transition-[width] duration-300"
          style={{
            width: `${safePercent}%`,
            backgroundColor: fillColor,
          }}
        />
      </div>
      {valueLabel !== undefined ? (
        <span
          data-metric-bar-label=""
          className="shrink-0 text-right text-caption font-medium leading-none tabular-nums text-muted-foreground"
        >
          {valueLabel}
        </span>
      ) : null}
    </div>
  );
}
