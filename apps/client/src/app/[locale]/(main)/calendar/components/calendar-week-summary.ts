import type { Activity } from "@/api/activities";
import type { PlanWorkout } from "@/api/plans";
import {
  computeLinkedWorkoutMetrics,
  type ActivityLoadInput,
} from "@/lib/linked-workout-metrics";
import { getWorkoutPlannedDistanceMeters } from "@/lib/workout-display-utils";

function nonnegative(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

/**
 * Summarize a calendar week. Actual load counts all activities (linked and
 * unlinked) via the shared calculation across Home and Calendar, while
 * completedCount/plannedCount track linked workout completion.
 */
export function summarizeCalendarWeek(
  dates: string[],
  activitiesByDate: Record<string, Activity[]>,
  workoutsByDate: Record<string, PlanWorkout[]>,
  tssByDate?: Record<string, number>,
) {
  let totalDurationSec = 0;
  let totalDistanceMeters = 0;
  let plannedDurationSec: number | null = 0;
  let plannedDistanceMeters: number | null = 0;
  const sportCounts: Record<string, number> = {};
  const weekWorkouts: Array<PlanWorkout & { scheduledDate: string }> = [];
  const weekActivities: ActivityLoadInput[] = [];

  for (const date of dates) {
    for (const activity of activitiesByDate[date] ?? []) {
      const timerTime = (activity as Activity & { timerTime?: number })
        .timerTime;
      totalDurationSec += nonnegative(
        timerTime ?? activity.duration ?? activity.elapsedTime,
      );
      totalDistanceMeters += nonnegative(activity.distance);
      const sport = String(activity.sportType ?? "UNKNOWN").toUpperCase();
      sportCounts[sport] = (sportCounts[sport] ?? 0) + 1;
      weekActivities.push({
        dateKey: date,
        load: activity.load,
        tss: (activity as Activity & { tss?: number | null }).tss,
      });
    }
    for (const workout of workoutsByDate[date] ?? []) {
      // Original snapshots explain pending changes; only the projected course counts.
      if (workout.id?.startsWith("original:") || workout.status === "MOVED") {
        continue;
      }
      weekWorkouts.push({ ...workout, scheduledDate: date });
      const duration =
        workout.summary?.durationSeconds ??
        (workout as PlanWorkout & { plannedDurationSeconds?: number | null })
          .plannedDurationSeconds;
      plannedDurationSec =
        plannedDurationSec !== null &&
        typeof duration === "number" &&
        Number.isFinite(duration) &&
        duration >= 0
          ? plannedDurationSec + duration
          : null;
      const distance = getWorkoutPlannedDistanceMeters(workout);
      plannedDistanceMeters =
        plannedDistanceMeters !== null && distance !== null
          ? plannedDistanceMeters + distance
          : null;
    }
  }

  const hasDailyLoadMap =
    tssByDate != null && Object.keys(tssByDate).length > 0;

  const linked = computeLinkedWorkoutMetrics({
    workouts: weekWorkouts,
    dailyActualLoadByDate: hasDailyLoadMap ? tssByDate : undefined,
    activities:
      !hasDailyLoadMap && weekActivities.length > 0
        ? weekActivities
        : undefined,
    dateKeys: dates,
  });

  return {
    totalLoad: linked.actualLoad,
    totalDurationSec,
    totalDistanceMeters,
    completedCount: linked.completedCount,
    plannedCount: linked.plannedCount,
    plannedLoad: linked.plannedLoad,
    plannedDurationSec,
    plannedDistanceMeters,
    sportCounts,
  };
}

export function formatCalendarSummaryDuration(seconds: number | null) {
  if (seconds === null) return "—";
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h${minutes % 60}m` : `${minutes}m`;
}

export function formatCalendarSummaryDistance(meters: number | null) {
  if (meters === null) return "—";
  const kilometers = meters / 1000;
  return `${kilometers ? kilometers.toFixed(kilometers >= 100 ? 0 : 1) : 0} km`;
}
