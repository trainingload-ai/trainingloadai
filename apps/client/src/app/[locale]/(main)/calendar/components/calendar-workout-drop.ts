import type { PlanWorkout } from "@/api/plans";
import { calendarToday, canMoveCalendarWorkout } from "./calendar-move-model";

export type CalendarDropAppearance = "available" | "blocked" | "origin" | "target";

export const calendarDropDayClass: Record<CalendarDropAppearance, string> = {
  available: "",
  origin: "opacity-75",
  blocked:
    "cursor-not-allowed opacity-60 [background-image:repeating-linear-gradient(-45deg,transparent,transparent_7px,color-mix(in_srgb,var(--muted-foreground)_14%,transparent)_7px,color-mix(in_srgb,var(--muted-foreground)_14%,transparent)_8px)] dark:[background-image:repeating-linear-gradient(-45deg,transparent,transparent_7px,color-mix(in_srgb,var(--foreground)_7.5%,transparent)_7px,color-mix(in_srgb,var(--foreground)_7.5%,transparent)_8px)]",
  target: "bg-brand/14 hover:bg-brand/14 dark:bg-brand/20 dark:hover:bg-brand/20",
};

export function canDropCalendarWorkout(workout: PlanWorkout | undefined, date: string): workout is PlanWorkout & {
  planId: string;
  revision: number;
  scheduledDate: string;
} {
  if (!canMoveCalendarWorkout(workout)) return false;
  const window = workout.calendarMoveWindow;
  return date >= (window?.from ?? workout.calendarTodayYmd ?? calendarToday()) &&
    date !== workout.scheduledDate && (!window?.through || date <= window.through) &&
    (!window?.before || date < window.before);
}

export function calendarDropAppearance(
  workout: PlanWorkout | undefined,
  date: string,
  hovered: boolean,
): CalendarDropAppearance | undefined {
  if (!workout) return undefined;
  if (date === workout.scheduledDate) return "origin";
  if (!canDropCalendarWorkout(workout, date)) return "blocked";
  return hovered ? "target" : "available";
}
