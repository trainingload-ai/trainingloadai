"use client";

import { useMemo } from "react";
import {
  computeLinkedWorkoutMetrics,
  getNaturalWeekDateKeys,
  resolveLocalTodayDateKey,
  type LinkedWorkoutMetricsInput,
  type LinkedWorkoutWindowMetrics,
} from "@/lib/linked-workout-metrics";
import { resolveUserDisplayTimezone } from "@/lib/user-timezone";

export type UseLinkedWorkoutMetricsOptions = {
  workouts: readonly LinkedWorkoutMetricsInput[] | null | undefined;
  /** Explicit calendar dates to aggregate. Defaults to the natural Mon-Sun week of anchorDateKey/today. */
  dateKeys?: readonly string[];
  /** Anchor YYYY-MM-DD used when `dateKeys` is omitted. Defaults to resolved local today. */
  anchorDateKey?: string | null;
  /** Override local "today" YYYY-MM-DD (useful for server-supplied todayDate or tests). */
  todayKey?: string | null;
  planStartDate?: string | null;
  timeZone?: string | null;
};

export type UseLinkedWorkoutMetricsResult = {
  metrics: LinkedWorkoutWindowMetrics;
  todayKey: string;
  timeZone: string;
};

/**
 * Shared React hook for unified linked-only completion and training load metrics
 * across Plan, Home, and Calendar views.
 */
export function useLinkedWorkoutMetrics(
  options: UseLinkedWorkoutMetricsOptions,
): UseLinkedWorkoutMetricsResult {
  const { workouts, dateKeys, anchorDateKey, todayKey, planStartDate, timeZone } =
    options;

  const resolvedTimeZone = resolveUserDisplayTimezone(timeZone);
  const resolvedTodayKey = todayKey ?? resolveLocalTodayDateKey(resolvedTimeZone);
  const effectiveAnchor = anchorDateKey ?? resolvedTodayKey;
  const dateKeysSignature = dateKeys ? dateKeys.join(",") : "";

  const effectiveDateKeys = useMemo(
    () =>
      dateKeysSignature
        ? dateKeysSignature.split(",")
        : getNaturalWeekDateKeys(effectiveAnchor),
    [dateKeysSignature, effectiveAnchor],
  );

  const metrics = useMemo(
    () =>
      computeLinkedWorkoutMetrics({
        workouts,
        dateKeys: effectiveDateKeys,
        todayKey: resolvedTodayKey,
        planStartDate,
        timeZone: resolvedTimeZone,
      }),
    [
      workouts,
      effectiveDateKeys,
      resolvedTodayKey,
      planStartDate,
      resolvedTimeZone,
    ],
  );

  return {
    metrics,
    todayKey: resolvedTodayKey,
    timeZone: resolvedTimeZone,
  };
}
