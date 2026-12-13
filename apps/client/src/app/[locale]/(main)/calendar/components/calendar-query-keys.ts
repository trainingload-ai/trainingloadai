/**
 * Pure (SSR + Client safe) query keys and endpoint constants shared between
 * `src/server/calendar-server.ts` and Calendar client hooks.
 */
export const CALENDAR_ACTIVE_PLAN_META_KEY = [
  "active-plan",
  "calendar-meta",
] as const;

export const CALENDAR_ACTIVE_PLAN_META_PATH =
  "/plans/active?from=1970-01-01&through=1970-01-01";

export const CALENDAR_DAY_MARKER_QUERY_KEY = [
  "plans",
  "calendar",
  "day-markers",
] as const;

export const calendarWorkingDraftKey = (planId: string) =>
  ["calendar-working-draft", planId] as const;
