"use client";

import { useMemo } from "react";
import {
  computeLinkedWorkoutMetrics,
  getNaturalWeekDateKeys,
  resolveLocalTodayDateKey,
  type ActivityLoadInput,
  type LinkedWorkoutMetricsInput,
  type LinkedWorkoutWindowMetrics,
} from "@/lib/linked-workout-metrics";
import { resolveUserDisplayTimezone } from "@/lib/user-timezone";

export type UseLinkedWorkoutMetricsOptions = {
  workouts: readonly LinkedWorkoutMetricsInput[] | null | undefined;
  /** Optional list of all activities (linked + free) to aggregate total actualLoad. */
  activities?: readonly ActivityLoadInput[] | null;
  /** Optional pre-aggregated YYYY-MM-DD -> total actual load map (e.g. PMC daily values). */
  dailyActualLoadByDate?: Readonly<Record<string, number>> | null;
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
 * Shared React hook for unified training load (all activities when supplied)
 * and linked-only workout completion metrics across Plan, Home, and Calendar.
 */
export function useLinkedWorkoutMetrics(
  options: UseLinkedWorkoutMetricsOptions,
): UseLinkedWorkoutMetricsResult {
  const {
    workouts,
    activities,
    dailyActualLoadByDate,
    dateKeys,
    anchorDateKey,
    todayKey,
    planStartDate,
    timeZone,
  } = options;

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
        activities,
        dailyActualLoadByDate,
        dateKeys: effectiveDateKeys,
        todayKey: resolvedTodayKey,
        planStartDate,
        timeZone: resolvedTimeZone,
      }),
    [
      workouts,
      activities,
      dailyActualLoadByDate,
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
