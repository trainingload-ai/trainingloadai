function positiveFinite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : null;
}

/**
 * Canonical activity average speed in m/s shared across draft preview,
 * materialization, PaceBase persistence, and speed/pace chart summaries.
 *
 * Priority:
 * 1. `distance / effectiveDuration` where `effectiveDuration` prefers `timerTime`
 *    (moving/active timer seconds) over `elapsedTime` when both distance and
 *    duration are positive finite numbers.
 * 2. Explicit positive finite `avgSpeed` (e.g., FIT session summary when distance
 *    or duration is unavailable).
 * 3. Sensor-derived `fallbackAvgSpeed` (e.g., PaceEngine timeline mean).
 */
export function resolveCanonicalAverageSpeed(input: {
  distance?: number | null;
  timerTime?: number | null;
  elapsedTime?: number | null;
  avgSpeed?: number | null;
  fallbackAvgSpeed?: number | null;
}): number | null {
  const distance = positiveFinite(input.distance);
  const duration =
    positiveFinite(input.timerTime) ?? positiveFinite(input.elapsedTime);
  if (distance != null && duration != null) {
    return distance / duration;
  }
  return (
    positiveFinite(input.avgSpeed) ??
    positiveFinite(input.fallbackAvgSpeed) ??
    null
  );
}
