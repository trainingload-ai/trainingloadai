import dayjs, { type Dayjs } from "dayjs";
import "dayjs/locale/zh-cn";

export const CALENDAR_INITIAL_LOOKBACK_DAYS = 14;
export const CALENDAR_INITIAL_LOOKAHEAD_DAYS = 28;
const MONTH_GRID_EDGE_PADDING_DAYS = 6;

export type CalendarDateWindowYmd = {
  start: string;
  end: string;
};

/**
 * Computes a compact initial fetch window (~48-64 days instead of 7 months)
 * that simultaneously covers:
 * - Mobile timeline visible area around the anchor date (`[-14d, +28d]`), and
 * - Desktop full month grid for both Monday-start and Sunday-start locales
 *   (`[monthStart - 6d, monthEnd + 6d]`).
 *
 * Independent of viewport width and week-start preference so SSR prefetch
 * always produces an exact TanStack Query cache hit on both PC and Mobile.
 */
export function calendarInitialFetchRange(anchor: Dayjs): {
  start: Dayjs;
  end: Dayjs;
} {
  const normalized = anchor.startOf("day");
  const lookbackStart = normalized.subtract(
    CALENDAR_INITIAL_LOOKBACK_DAYS,
    "day",
  );
  const monthGridStart = normalized
    .startOf("month")
    .subtract(MONTH_GRID_EDGE_PADDING_DAYS, "day");
  const start = lookbackStart.isBefore(monthGridStart, "day")
    ? lookbackStart
    : monthGridStart;

  const lookaheadEnd = normalized.add(CALENDAR_INITIAL_LOOKAHEAD_DAYS, "day");
  const monthGridEnd = normalized
    .endOf("month")
    .startOf("day")
    .add(MONTH_GRID_EDGE_PADDING_DAYS, "day");
  const end = lookaheadEnd.isAfter(monthGridEnd, "day")
    ? lookaheadEnd
    : monthGridEnd;

  return { start, end };
}

export function calendarInitialFetchRangeYmd(
  anchorYmd: string,
): CalendarDateWindowYmd {
  const { start, end } = calendarInitialFetchRange(dayjs(anchorYmd));
  return {
    start: start.format("YYYY-MM-DD"),
    end: end.format("YYYY-MM-DD"),
  };
}

export function calendarScrollFetchRange(month: Dayjs) {
  return {
    start: month.startOf("month").subtract(12, "week"),
    end: month.endOf("month").add(14, "week"),
  };
}

export function startOfCalendarWeek(date: Dayjs, weekStartsOn: 0 | 1) {
  return date.startOf("day").subtract((date.day() - weekStartsOn + 7) % 7, "day");
}

export function generateCalendarWeeks(
  month: Dayjs,
  locale = "en",
  weekStartsOn: 0 | 1 = 1,
): Dayjs[][] {
  const dayjsLocale = locale.startsWith("zh") ? "zh-cn" : "en";
  const localized = month.locale(dayjsLocale);
  const first = startOfCalendarWeek(localized.startOf("month"), weekStartsOn);
  const last = startOfCalendarWeek(localized.endOf("month"), weekStartsOn);
  const weeks: Dayjs[][] = [];
  for (let week = first; !week.isAfter(last); week = week.add(1, "week")) {
    weeks.push(Array.from({ length: 7 }, (_, index) => week.add(index, "day")));
  }
  return weeks;
}
