export const MCP_MAX_TRAINING_RANGE_DAYS = 180;

const DAY_MS = 86_400_000;

/**
 * MCP date ranges are inclusive: 2026-01-01 through 2026-01-01 is one day.
 * Inputs have already passed Zod's ISO date validation before this runs.
 */
export function isMcpDateRangeWithinInclusiveDays(
  from: string,
  to: string,
  maximumDays: number,
) {
  const start = new Date(`${from}T00:00:00Z`).getTime();
  const end = new Date(`${to}T00:00:00Z`).getTime();
  return end - start <= (maximumDays - 1) * DAY_MS;
}
