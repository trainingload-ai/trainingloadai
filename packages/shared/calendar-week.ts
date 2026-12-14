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

export function calendarMonthRange(date: string, monthOffset = 0) {
  if (!Number.isInteger(monthOffset)) throw new Error("Invalid month offset");
  const [yearStr, monthStr] = date.split("-");
  const year = Number(yearStr);
  const monthIndex = Number(monthStr) - 1 + monthOffset;
  const start = new Date(Date.UTC(year, monthIndex, 1));
  const end = new Date(Date.UTC(year, monthIndex + 1, 0));
  const from = start.toISOString().slice(0, 10);
  const to = end.toISOString().slice(0, 10);
  return {
    month: from.slice(0, 7),
    from,
    to,
    daysInMonth: end.getUTCDate(),
  };
}

export function calendarMonthContext(date: string) {
  const current = calendarMonthRange(date, 0);
  const dayOfMonth = Number(date.slice(8, 10));
  return {
    currentMonth: {
      ...current,
      dayOfMonth,
      remainingDays: Math.max(0, current.daysInMonth - dayOfMonth),
    },
    nextMonth: calendarMonthRange(date, 1),
  };
}

export function calendarWeekContext(
  date: string,
  preference: CalendarWeekStart = "monday",
) {
  const currentWeek = calendarWeekRange(date, preference);
  const nextWeek = calendarWeekRange(date, preference, 1);
  const monthContext = calendarMonthContext(date);
  return {
    calendarWeekStart: preference,
    currentWeek,
    previousWeek: calendarWeekRange(date, preference, -1),
    nextWeek,
    currentMonth: monthContext.currentMonth,
    nextMonth: monthContext.nextMonth,
    defaultPlanningWindow: { from: date, to: nextWeek.to },
  };
}

export function defaultPlanningWindow(
  date: string,
  preference: CalendarWeekStart = "monday",
) {
  return calendarWeekContext(date, preference).defaultPlanningWindow;
}
