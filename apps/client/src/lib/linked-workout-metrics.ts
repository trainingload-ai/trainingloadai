import {
  addCalendarDays,
  calendarIsoWeekday,
  isCalendarDate,
} from "@shared/plan-calendar";
import { resolveUserDisplayTimezone } from "@/lib/user-timezone";

export type LinkedWorkoutLinkInput = {
  role?: string | null;
  unlinkedAt?: string | null;
  actualLoad?: number | null;
  activityId?: number | null;
  activity?: { hashId?: string | null; title?: string | null } | null;
};

export type LinkedWorkoutMetricsInput = {
  id?: string | null;
  status?: string | null;
  scheduledDate?: string | null;
  dayOffset?: number | null;
  estimatedLoad?: number | null;
  links?: ReadonlyArray<LinkedWorkoutLinkInput> | null;
};

export type LinkedWorkoutDayMetrics = {
  dateKey: string;
  plannedCount: number;
  completedCount: number;
  plannedLoad: number;
  actualLoad: number;
};

export type LinkedWorkoutWindowMetrics = {
  startDate: string;
  endDate: string;
  dateKeys: string[];
  plannedCount: number;
  completedCount: number;
  completionRate: number | null;
  plannedLoad: number;
  actualLoad: number;
  plannedLoadSoFar: number;
  actualLoadSoFar: number;
  paceDeltaPct: number | null;
  paceReference: "today" | "yesterday" | null;
  days: LinkedWorkoutDayMetrics[];
  byDate: Record<string, LinkedWorkoutDayMetrics>;
};

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const UTC_MIDNIGHT_DATE_RE = /^(\d{4}-\d{2}-\d{2})T00:00:00(?:\.000)?Z$/;
const DATE_PREFIX_RE = /^(\d{4}-\d{2}-\d{2})/;

function nonnegativeFinite(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

function formatDateInTimeZone(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  }
}

/** Resolve "today" as a YYYY-MM-DD civil date in the user's local IANA timezone. */
export function resolveLocalTodayDateKey(
  timeZone?: string | null,
  now: Date = new Date(),
): string {
  return formatDateInTimeZone(now, resolveUserDisplayTimezone(timeZone));
}

/**
 * Resolve a date-only string, UTC-midnight DB date, or instant timestamp into
 * a YYYY-MM-DD calendar date in the user's local timezone.
 */
export function toLocalCalendarDateKey(
  value: string | Date | null | undefined,
  timeZone?: string | null,
): string | null {
  if (!value) return null;
  const resolvedTz = resolveUserDisplayTimezone(timeZone);
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return formatDateInTimeZone(value, resolvedTz);
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (DATE_ONLY_RE.test(trimmed)) {
    return isCalendarDate(trimmed) ? trimmed : null;
  }
  const utcMidnightMatch = UTC_MIDNIGHT_DATE_RE.exec(trimmed);
  if (utcMidnightMatch) {
    return isCalendarDate(utcMidnightMatch[1]) ? utcMidnightMatch[1] : null;
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return formatDateInTimeZone(parsed, resolvedTz);
  }
  const prefixMatch = DATE_PREFIX_RE.exec(trimmed);
  if (prefixMatch && isCalendarDate(prefixMatch[1])) {
    return prefixMatch[1];
  }
  return null;
}

/** Resolve a workout's calendar date key using scheduledDate or planStartDate + dayOffset. */
export function resolveWorkoutLocalDateKey(
  workout: LinkedWorkoutMetricsInput,
  options?: { planStartDate?: string | null; timeZone?: string | null },
): string | null {
  const fromScheduled = toLocalCalendarDateKey(
    workout.scheduledDate,
    options?.timeZone,
  );
  if (fromScheduled) return fromScheduled;

  const planStart = toLocalCalendarDateKey(
    options?.planStartDate,
    options?.timeZone,
  );
  if (
    planStart &&
    typeof workout.dayOffset === "number" &&
    Number.isInteger(workout.dayOffset) &&
    workout.dayOffset >= 0
  ) {
    return addCalendarDays(planStart, workout.dayOffset);
  }
  return null;
}

/** Return the 7 calendar date keys (Monday through Sunday) containing anchorDateKey. */
export function getNaturalWeekDateKeys(anchorDateKey: string): string[] {
  const normalized = toLocalCalendarDateKey(anchorDateKey);
  if (!normalized) return [];
  const isoDay = calendarIsoWeekday(normalized); // 1 = Mon .. 7 = Sun
  const monday = addCalendarDays(normalized, -(isoDay - 1));
  return Array.from({ length: 7 }, (_, index) =>
    addCalendarDays(monday, index),
  );
}

/** Active PRIMARY activity link on a workout (excludes SECONDARY and unlinked records). */
export function getPrimaryWorkoutLink(
  workout: LinkedWorkoutMetricsInput,
): LinkedWorkoutLinkInput | null {
  const links = workout.links;
  if (!Array.isArray(links) || links.length === 0) return null;
  return (
    links.find((link) => link.role === "PRIMARY" && !link.unlinkedAt) ?? null
  );
}

/** Actual load from the workout's active PRIMARY linked activity (0 when unlinked). */
export function getWorkoutPrimaryActualLoad(
  workout: LinkedWorkoutMetricsInput,
): number {
  const primary = getPrimaryWorkoutLink(workout);
  if (!primary) return 0;
  return nonnegativeFinite(primary.actualLoad);
}

/**
 * Unified completion rule: a workout is counted as completed only when its
 * status is DONE and it has an active PRIMARY linked activity.
 */
export function isLinkedCompletedWorkout(
  workout: LinkedWorkoutMetricsInput,
): boolean {
  return workout.status === "DONE" && getPrimaryWorkoutLink(workout) !== null;
}

function isExcludedWorkout(workout: LinkedWorkoutMetricsInput): boolean {
  if (workout.status === "MOVED") return true;
  if (typeof workout.id === "string" && workout.id.startsWith("original:")) {
    return true;
  }
  return false;
}

/**
 * Compute unified linked-only completion and load metrics for an explicit list
 * of calendar date keys.
 *
 * Rules:
 * - Planned count: non-MOVED, non-original-snapshot workouts in `dateKeys`.
 * - Completed count: planned workouts with `status === "DONE"` AND an active
 *   `PRIMARY` activity link (`!unlinkedAt`).
 * - Planned load: sum of positive finite `estimatedLoad`.
 * - Actual load: sum of active `PRIMARY` link `actualLoad` (unlinked activities
 *   and unlinked DONE workouts do not contribute).
 */
export function computeLinkedWorkoutMetrics(input: {
  workouts: readonly LinkedWorkoutMetricsInput[] | null | undefined;
  dateKeys: readonly string[];
  todayKey?: string | null;
  planStartDate?: string | null;
  timeZone?: string | null;
}): LinkedWorkoutWindowMetrics {
  const dateKeys = [...input.dateKeys];
  const days: LinkedWorkoutDayMetrics[] = dateKeys.map((dateKey) => ({
    dateKey,
    plannedCount: 0,
    completedCount: 0,
    plannedLoad: 0,
    actualLoad: 0,
  }));
  const byDate: Record<string, LinkedWorkoutDayMetrics> = {};
  for (const day of days) {
    byDate[day.dateKey] = day;
  }

  let plannedCount = 0;
  let completedCount = 0;
  let plannedLoad = 0;
  let actualLoad = 0;

  for (const workout of input.workouts ?? []) {
    if (isExcludedWorkout(workout)) continue;
    const dateKey = resolveWorkoutLocalDateKey(workout, {
      planStartDate: input.planStartDate,
      timeZone: input.timeZone,
    });
    if (!dateKey) continue;
    const bucket = byDate[dateKey];
    if (!bucket) continue;

    const est = nonnegativeFinite(workout.estimatedLoad);
    const actual = getWorkoutPrimaryActualLoad(workout);
    const completed = isLinkedCompletedWorkout(workout);

    bucket.plannedCount += 1;
    bucket.plannedLoad += est;
    bucket.actualLoad += actual;
    if (completed) {
      bucket.completedCount += 1;
    }

    plannedCount += 1;
    plannedLoad += est;
    actualLoad += actual;
    if (completed) {
      completedCount += 1;
    }
  }

  const normalizedTodayKey = input.todayKey
    ? toLocalCalendarDateKey(input.todayKey, input.timeZone)
    : null;

  let plannedLoadSoFar = 0;
  let actualLoadSoFar = 0;
  let paceDeltaPct: number | null = null;
  let paceReference: "today" | "yesterday" | null = null;

  if (normalizedTodayKey && days.length > 0) {
    const todayBucket = byDate[normalizedTodayKey];
    const includeToday = Boolean(
      todayBucket && (todayBucket.actualLoad > 0 || todayBucket.completedCount > 0),
    );
    paceReference = includeToday ? "today" : "yesterday";
    for (const day of days) {
      const inRange = includeToday
        ? day.dateKey <= normalizedTodayKey
        : day.dateKey < normalizedTodayKey;
      if (!inRange) continue;
      plannedLoadSoFar += day.plannedLoad;
      actualLoadSoFar += day.actualLoad;
    }
    if (plannedLoadSoFar > 0) {
      paceDeltaPct = Math.round(
        ((actualLoadSoFar - plannedLoadSoFar) / plannedLoadSoFar) * 100,
      );
    }
  }

  return {
    startDate: dateKeys[0] ?? "",
    endDate: dateKeys[dateKeys.length - 1] ?? "",
    dateKeys,
    plannedCount,
    completedCount,
    completionRate:
      plannedCount > 0 ? Math.round((completedCount / plannedCount) * 100) : null,
    plannedLoad,
    actualLoad,
    plannedLoadSoFar,
    actualLoadSoFar,
    paceDeltaPct,
    paceReference,
    days,
    byDate,
  };
}

/** Convenience wrapper computing unified linked-only metrics for a Monday-Sunday natural week. */
export function computeLinkedWeekMetrics(input: {
  workouts: readonly LinkedWorkoutMetricsInput[] | null | undefined;
  anchorDateKey: string;
  todayKey?: string | null;
  planStartDate?: string | null;
  timeZone?: string | null;
}): LinkedWorkoutWindowMetrics {
  const dateKeys = getNaturalWeekDateKeys(input.anchorDateKey);
  return computeLinkedWorkoutMetrics({
    workouts: input.workouts,
    dateKeys,
    todayKey: input.todayKey,
    planStartDate: input.planStartDate,
    timeZone: input.timeZone,
  });
}

/**
 * Latest scheduled date (>= todayKey) across published, non-MOVED workouts.
 * Replaces legacy `generatedThrough` to determine the scheduled horizon.
 */
export function computeScheduledThroughDate(
  workouts: readonly LinkedWorkoutMetricsInput[] | null | undefined,
  todayKey: string,
  options?: { planStartDate?: string | null; timeZone?: string | null },
): string | null {
  const normalizedToday = toLocalCalendarDateKey(todayKey, options?.timeZone);
  if (!normalizedToday) return null;

  let maxDate: string | null = null;
  for (const workout of workouts ?? []) {
    if (isExcludedWorkout(workout)) continue;
    const dateKey = resolveWorkoutLocalDateKey(workout, options);
    if (!dateKey || dateKey < normalizedToday) continue;
    if (!maxDate || dateKey > maxDate) {
      maxDate = dateKey;
    }
  }
  return maxDate;
}
