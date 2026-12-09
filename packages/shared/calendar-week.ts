import { addCalendarDays, calendarIsoWeekday } from "./plan-calendar";

export type CalendarWeekStart = "monday" | "sunday";

export function isCalendarWeekStart(
  value: unknown,
): value is CalendarWeekStart {
  return value === "monday" || value === "sunday";
}

export function calendarWeekFirstIsoDay(preference: CalendarWeekStart): 1 | 7 {
  return preference === "sunday" ? 7 : 1;
}

export function calendarWeekRange(
  date: string,
  preference: CalendarWeekStart = "monday",
  weekOffset = 0,
) {
  if (!Number.isInteger(weekOffset)) throw new Error("Invalid week offset");
  const firstDay = calendarWeekFirstIsoDay(preference);
  const from = addCalendarDays(
    date,
    -((calendarIsoWeekday(date) - firstDay + 7) % 7) + weekOffset * 7,
  );
  return { from, to: addCalendarDays(from, 6) };
}

export function calendarWeekContext(
  date: string,
  preference: CalendarWeekStart = "monday",
) {
  const currentWeek = calendarWeekRange(date, preference);
  const nextWeek = calendarWeekRange(date, preference, 1);
  return {
    calendarWeekStart: preference,
    currentWeek,
    previousWeek: calendarWeekRange(date, preference, -1),
    nextWeek,
    defaultPlanningWindow: { from: date, to: nextWeek.to },
  };
}

export function defaultPlanningWindow(
  date: string,
  preference: CalendarWeekStart = "monday",
) {
  return calendarWeekContext(date, preference).defaultPlanningWindow;
}
