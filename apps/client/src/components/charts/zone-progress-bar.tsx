"use client";

import React from "react";
import { cn } from "@/lib/utils";

/**
 * Shared zone / profile distribution progress bar restored from the 2db26de5
 * visual structure (soft zone-tinted track, colored diagonal-striped fill bar,
 * and right-aligned value overlay) while following Plan A spacing and typography.
 */
export function ZoneProgressBar({
  percent,
  color,
  ariaLabel,
  valueLabel,
  className,
}: {
  percent: number | null;
  color: string;
  ariaLabel: string;
  valueLabel: string;
  className?: string;
}) {
  const safePercent =
    percent === null ? null : Math.min(100, Math.max(0, percent));

  return (
    <span
      className={cn(
        "relative flex h-[22px] w-full overflow-hidden rounded-xs",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "absolute inset-0",
          safePercent !== null && safePercent > 0
            ? "opacity-10 dark:opacity-[0.16]"
            : "bg-surface/80 dark:bg-surface",
        )}
        style={
          safePercent !== null && safePercent > 0
            ? { backgroundColor: color }
            : undefined
        }
      />
      {safePercent !== null ? (
        <span
          aria-label={ariaLabel}
          className="absolute inset-y-0 left-0 overflow-hidden rounded-xs transition-[width] duration-300"
          role="img"
          style={{ width: `${safePercent}%` }}
        >
          <span
            aria-hidden="true"
            className="absolute inset-0 opacity-25"
            style={{ backgroundColor: color }}
          />
          <span
            aria-hidden="true"
            className="absolute inset-0 opacity-40"
            style={{
              backgroundImage: `repeating-linear-gradient(118deg, transparent 0, transparent 9px, ${color} 9px, ${color} 11px)`,
            }}
          />
        </span>
      ) : null}
      <span className="pointer-events-none relative flex w-full items-center justify-end px-2 text-right text-caption font-semibold tabular-nums text-foreground/80">
        {valueLabel}
      </span>
    </span>
  );
}
