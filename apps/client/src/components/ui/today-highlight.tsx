"use client";

import React from "react";
import { cn } from "@/lib/utils";

/**
 * Shared Plan A "Today" highlight primitives:
 * - Compact vertical bar columns / day strips use a full-height soft green
 *   background column (`todayColumnBgClassName` / `todayCompactSlotClassName`)
 *   paired with `todayDateLabelClassName` and `<TodayDot />` under the date
 *   (no top green cap on bars).
 * - Card-level surfaces (e.g. Calendar cells) can also combine
 *   `todayCardContainerClassName` with `todayColumnBgClassName` or `<TodayDot />`.
 */
export const todayDateLabelClassName = "font-semibold text-foreground";

export const todayCardContainerClassName = "relative overflow-hidden";

/** Full-height soft-green background strip for today's column (`bg-brand-soft`). */
export const todayColumnBgClassName =
  "relative overflow-hidden rounded-control bg-brand-soft";

export const todayCompactSlotClassName = todayColumnBgClassName;

export function TodayAccentBar({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-today-accent="bar"
      className={cn(
        "pointer-events-none absolute inset-x-0 top-0 z-10 h-[2px] bg-brand",
        className,
      )}
    />
  );
}

export function TodayDot({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-calendar-marker="today"
      className={cn(
        "inline-block h-2 w-2 shrink-0 rounded-full bg-brand",
        className,
      )}
    />
  );
}
