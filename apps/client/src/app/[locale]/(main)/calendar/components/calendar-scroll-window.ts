export const CALENDAR_WINDOW_INITIAL_BEFORE_WEEKS = 10;
export const CALENDAR_WINDOW_INITIAL_AFTER_WEEKS = 12;
export const CALENDAR_WINDOW_EXTEND_WEEKS = 8;
export const CALENDAR_WINDOW_MAX_WEEKS = 48;
export const CALENDAR_WINDOW_TRIM_KEEP_BEFORE_WEEKS = 10;
export const CALENDAR_WINDOW_TRIM_KEEP_AFTER_WEEKS = 12;

const DAY_MS = 86_400_000;
const MAX_PASSIVE_ANCHOR_DISTANCE_WEEKS = 24;

export type CalendarWeekWindow = {
  /** Inclusive week-start date (`YYYY-MM-DD`) of the first rendered week. */
  start: string;
  /** Inclusive week-start date (`YYYY-MM-DD`) of the last rendered week. */
  end: string;
};

function parseUtcMs(ymd: string): number {
  const [year, month, day] = ymd.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

function formatUtcMs(ms: number): string {
  const date = new Date(ms);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addWeeksYmd(ymd: string, weeks: number): string {
  return formatUtcMs(parseUtcMs(ymd) + weeks * 7 * DAY_MS);
}

export function diffWeeksYmd(startYmd: string, endYmd: string): number {
  return Math.round((parseUtcMs(endYmd) - parseUtcMs(startYmd)) / (7 * DAY_MS));
}

export function countWindowWeeks(window: CalendarWeekWindow): number {
  return Math.max(0, diffWeeksYmd(window.start, window.end) + 1);
}

export function createInitialWeekWindow(
  monthStartYmd: string,
  monthWeekCount: number,
): CalendarWeekWindow {
  const start = addWeeksYmd(
    monthStartYmd,
    -CALENDAR_WINDOW_INITIAL_BEFORE_WEEKS,
  );
  const lastMonthWeek = addWeeksYmd(
    monthStartYmd,
    Math.max(0, monthWeekCount - 1),
  );
  const end = addWeeksYmd(lastMonthWeek, CALENDAR_WINDOW_INITIAL_AFTER_WEEKS);
  return { start, end };
}

/**
 * Pure tail append for downward infinite scrolling: never trims the top edge
 * so active scroll momentum and `scrollTop` remain completely undisturbed.
 */
export function extendWeekWindowAfter(
  window: CalendarWeekWindow,
  weeks = CALENDAR_WINDOW_EXTEND_WEEKS,
): CalendarWeekWindow {
  return {
    start: window.start,
    end: addWeeksYmd(window.end, weeks),
  };
}

/**
 * Pure head prepend for upward infinite scrolling: keeps the bottom edge intact
 * so the scroll hook only needs to compensate by the prepended height delta.
 */
export function extendWeekWindowBefore(
  window: CalendarWeekWindow,
  weeks = CALENDAR_WINDOW_EXTEND_WEEKS,
): CalendarWeekWindow {
  return {
    start: addWeeksYmd(window.start, -weeks),
    end: window.end,
  };
}

/**
 * Ensure an anchor week (e.g. from keyboard navigation or explicit jump) is
 * present inside the rendered window with comfortable buffer, without shrinking
 * the opposite edge during passive navigation.
 */
export function ensureAnchorInWindow(
  window: CalendarWeekWindow,
  anchorWeekYmd: string,
  minBufferWeeks = 6,
): CalendarWeekWindow {
  const weeksFromStart = diffWeeksYmd(window.start, anchorWeekYmd);
  const weeksToEnd = diffWeeksYmd(anchorWeekYmd, window.end);

  if (
    weeksFromStart < -MAX_PASSIVE_ANCHOR_DISTANCE_WEEKS ||
    weeksToEnd < -MAX_PASSIVE_ANCHOR_DISTANCE_WEEKS
  ) {
    return {
      start: addWeeksYmd(anchorWeekYmd, -CALENDAR_WINDOW_INITIAL_BEFORE_WEEKS),
      end: addWeeksYmd(anchorWeekYmd, CALENDAR_WINDOW_INITIAL_AFTER_WEEKS),
    };
  }

  let nextStart = window.start;
  let nextEnd = window.end;

  if (weeksFromStart < minBufferWeeks) {
    nextStart = addWeeksYmd(anchorWeekYmd, -CALENDAR_WINDOW_INITIAL_BEFORE_WEEKS);
  }
  if (weeksToEnd < minBufferWeeks) {
    nextEnd = addWeeksYmd(anchorWeekYmd, CALENDAR_WINDOW_INITIAL_AFTER_WEEKS);
  }

  if (nextStart === window.start && nextEnd === window.end) {
    return window;
  }
  return { start: nextStart, end: nextEnd };
}

/**
 * Safely reclaim distant weeks ONLY when scrolling has completely rested and
 * the total rendered window exceeds `CALENDAR_WINDOW_MAX_WEEKS`.
 */
export function trimWeekWindowAround(
  window: CalendarWeekWindow,
  visibleStartWeekYmd: string,
  visibleEndWeekYmd: string,
  maxWeeks = CALENDAR_WINDOW_MAX_WEEKS,
): CalendarWeekWindow {
  if (countWindowWeeks(window) <= maxWeeks) {
    return window;
  }

  const targetStart = addWeeksYmd(
    visibleStartWeekYmd,
    -CALENDAR_WINDOW_TRIM_KEEP_BEFORE_WEEKS,
  );
  const targetEnd = addWeeksYmd(
    visibleEndWeekYmd,
    CALENDAR_WINDOW_TRIM_KEEP_AFTER_WEEKS,
  );

  const nextStart =
    diffWeeksYmd(window.start, targetStart) > 0 ? targetStart : window.start;
  const nextEnd =
    diffWeeksYmd(targetEnd, window.end) > 0 ? targetEnd : window.end;

  if (nextStart === window.start && nextEnd === window.end) {
    return window;
  }
  return { start: nextStart, end: nextEnd };
}
