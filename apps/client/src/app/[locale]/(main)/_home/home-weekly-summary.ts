import type { V2HomePlanWorkout } from "@/api/v2-home";
import {
  computeLinkedWorkoutMetrics,
  type ActivityLoadInput,
} from "@/lib/linked-workout-metrics";

export type HomeWeeklySessionBar = {
  completed: number;
  planned: number;
};

export type HomeWeeklySummary = {
  actualLoad: number;
  completedSessions: number;
  plannedLoad: number;
  plannedSessions: number;
  sessionBars: HomeWeeklySessionBar[];
};

export type HomeWeeklyActualPoint = {
  activityCount?: number;
  actual?: number;
};

export type HomeWeeklyActualSummary = {
  activityCount: number;
  activityCountsByDay: number[];
  load: number;
};

export function buildHomeWeeklyActualSummary(
  points: HomeWeeklyActualPoint[],
): HomeWeeklyActualSummary {
  const activityCountsByDay = Array.from({ length: 7 }, (_, index) => {
    const count = Number(points[index]?.activityCount ?? 0);
    return Number.isFinite(count) ? Math.max(0, Math.round(count)) : 0;
  });

  return {
    activityCount: activityCountsByDay.reduce((sum, count) => sum + count, 0),
    activityCountsByDay,
    load: points.slice(0, 7).reduce((sum, point) => {
      const load = point.actual;
      return typeof load === "number" && Number.isFinite(load) && load >= 0
        ? sum + load
        : sum;
    }, 0),
  };
}

export function formatHomeWeekday(locale: string, dateKey: string) {
  return new Intl.DateTimeFormat(locale, {
    weekday: "long",
    timeZone: "UTC",
  }).format(homeDate(dateKey));
}

export function formatHomeMonthDay(locale: string, dateKey: string) {
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(homeDate(dateKey));
}

function homeDate(dateKey: string) {
  const [year, month, day] = dateKey
    .slice(0, 10)
    .split("-")
    .map((value) => Number(value));
  return new Date(Date.UTC(year, month - 1, day, 12));
}

/**
 * Compute weekly sessions (linked-only completion) and load (all activities
 * when supplied) on Home using the shared calculation across Plan, Home, and Calendar.
 */
export function buildHomeWeeklySummary(
  workouts: V2HomePlanWorkout[] | undefined,
  dateKeys: readonly string[],
  options?: {
    timeZone?: string | null;
    todayKey?: string | null;
    activities?: readonly ActivityLoadInput[] | null;
    dailyActualLoadByDate?: Readonly<Record<string, number>> | null;
  },
): HomeWeeklySummary {
  const metrics = computeLinkedWorkoutMetrics({
    workouts,
    activities: options?.activities,
    dailyActualLoadByDate: options?.dailyActualLoadByDate,
    dateKeys,
    todayKey: options?.todayKey,
    timeZone: options?.timeZone,
  });

  return {
    actualLoad: metrics.actualLoad,
    completedSessions: metrics.completedCount,
    plannedLoad: Math.round(metrics.plannedLoad),
    plannedSessions: metrics.plannedCount,
    sessionBars: metrics.days.map((day) => ({
      completed: day.completedCount,
      planned: day.plannedCount,
    })),
  };
}
