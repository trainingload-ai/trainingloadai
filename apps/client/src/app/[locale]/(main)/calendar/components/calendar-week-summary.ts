import type { Activity } from "@/api/activities";
import type { PlanWorkout } from "@/api/plans";
import { computeLinkedWorkoutMetrics } from "@/lib/linked-workout-metrics";
import { getWorkoutPlannedDistanceMeters } from "@/lib/workout-display-utils";

function nonnegative(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

/**
 * Summarize a calendar week. Load (actual/planned) and workout completion
 * (completedCount/plannedCount) follow the unified linked-only calculation
 * shared across Plan, Home, and Calendar.
 */
export function summarizeCalendarWeek(
  dates: string[],
  activitiesByDate: Record<string, Activity[]>,
  workoutsByDate: Record<string, PlanWorkout[]>,
  _tssByDate?: Record<string, number>,
) {
  let totalDurationSec = 0;
  let totalDistanceMeters = 0;
  let plannedDurationSec: number | null = 0;
  let plannedDistanceMeters: number | null = 0;
  const sportCounts: Record<string, number> = {};
  const weekWorkouts: Array<PlanWorkout & { scheduledDate: string }> = [];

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

  const linked = computeLinkedWorkoutMetrics({
    workouts: weekWorkouts,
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
