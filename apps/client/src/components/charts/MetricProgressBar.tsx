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
  /** Optional embedded right-edge text label inside the bar (e.g. "95%" or "—"). */
  valueLabel?: string;
  /** Use fitness-status card ring backdrop styling instead of plain muted backdrop. */
  ring?: boolean;
  /** Optional container class name. */
  className?: string;
}

/**
 * Shared solid-fill progress bar for right-column dashboard mini cards.
 * Preserves the original 16px (`h-4`) rectangular (`rounded-micro`) bar with
 * the percentage label embedded at the right end, paired with Scheme A
 * calibrated light/dark fill and track tokens.
 */
export function MetricProgressBar({
  percent,
  fillColor,
  trackColor,
  ariaLabel,
  ariaValueNow,
  valueLabel,
  ring = false,
  className,
}: MetricProgressBarProps) {
  const safePercent = clamp(percent, 0, 100);
  const resolvedValueNow = ariaValueNow ?? Math.round(safePercent);

  return (
    <div
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={resolvedValueNow}
      data-metric-bar-track={trackColor}
      className={cn(
        "relative h-4 w-full flex-1 overflow-hidden rounded-micro",
        ring
          ? "bg-card ring-1 ring-inset ring-foreground/8 dark:bg-surface dark:ring-foreground/12"
          : "bg-muted",
        className,
      )}
    >
      <div
        className="absolute left-0 top-0 h-4 w-full"
        style={{ backgroundColor: trackColor }}
      />
      <div
        data-metric-bar-fill={fillColor}
        className="absolute left-0 top-0 h-4 rounded-micro transition-[width] duration-300"
        style={{
          width: `${safePercent}%`,
          backgroundColor: fillColor,
        }}
      />
      {valueLabel !== undefined ? (
        <span
          data-metric-bar-label=""
          className={cn(
            "pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 text-caption font-medium leading-none tabular-nums",
            safePercent >= 82 ? "text-foreground" : "text-foreground/85",
          )}
        >
          {valueLabel}
        </span>
      ) : null}
    </div>
  );
}
