import { isCalendarDate } from "@shared/plan-calendar";

/**
 * Build a unified `/calendar` route with `?date=YYYY-MM-DD` when a valid civil
 * date is available, so Calendar opens that month/week, scrolls the date into
 * the vertical center of the viewport, selects it, and briefly highlights it.
 */
export function buildCalendarDateHref(date?: string | null): string {
  const normalized = typeof date === "string" ? date.trim().slice(0, 10) : "";
  return isCalendarDate(normalized)
    ? `/calendar?date=${encodeURIComponent(normalized)}`
    : "/calendar";
}
