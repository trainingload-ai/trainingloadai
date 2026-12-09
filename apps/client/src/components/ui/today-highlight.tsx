"use client";

import React from "react";
import { cn } from "@/lib/utils";

/**
 * Shared Plan A "Today" highlight primitives:
 * bold date text + crisp green dot + 2px top brand accent bar.
 * Keeps neutral Zinc card surfaces calm while making today immediately scannable
 * across Calendar (month/week), Plan (two-week horizon), and Home weekly strips.
 */
export const todayDateLabelClassName = "font-semibold text-foreground";

export const todayCardContainerClassName = "relative overflow-hidden";

export const todayCompactSlotClassName =
  "relative overflow-hidden rounded-control bg-brand-soft/35";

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
