import type { Activity } from "@/api/activities";

export type ActivityDetailPayload = Activity & {
  avgCadence?: number | string | null;
  avgSpeed?: number | string | null;
  enhancedAscent?: number | string | null;
  enhancedAvgSpeed?: number | string | null;
  enhancedMaxSpeed?: number | string | null;
  timerTime?: number | string | null;
  totalDistance?: number | string | null;
  totalElapsedTime?: number | string | null;
  totalTimerTime?: number | string | null;
};

function firstFiniteNumber(...values: unknown[]) {
  for (const value of values) {
    if (value == null || value === "") continue;
    const number = typeof value === "number" ? value : Number(value);
    if (Number.isFinite(number)) return number;
  }
  return undefined;
}

function normalizeRunningCadence(
  value: number | undefined,
  sportType: string | null | undefined,
) {
  if (value == null || String(sportType ?? "").toUpperCase() !== "RUN") {
    return value;
  }
  // FIT running cadence is strides/min; the UI convention is steps/min.
  return value > 0 && value < 130 ? value * 2 : value;
}

export function normalizeActivityDetail(
  payload: ActivityDetailPayload,
): Activity {
  const averageCadence = normalizeRunningCadence(
    firstFiniteNumber(payload.averageCadence, payload.avgCadence),
    payload.sportType,
  );
  const maxCadence = normalizeRunningCadence(
    firstFiniteNumber(payload.maxCadence),
    payload.sportType,
  );
  return {
    ...payload,
    distance: firstFiniteNumber(payload.distance, payload.totalDistance),
    duration: firstFiniteNumber(
      payload.duration,
      payload.elapsedTime,
      payload.totalElapsedTime,
    ),
    movingTime: firstFiniteNumber(
      payload.movingTime,
      payload.timerTime,
      payload.totalTimerTime,
    ),
    elevationGain: firstFiniteNumber(
      payload.elevationGain,
      payload.enhancedAscent,
      payload.ascent,
    ),
    averageSpeed: firstFiniteNumber(
      payload.averageSpeed,
      payload.enhancedAvgSpeed,
      payload.avgSpeed,
    ),
    maxSpeed: firstFiniteNumber(payload.maxSpeed, payload.enhancedMaxSpeed),
    averageCadence,
    maxCadence,
    averageWatts: firstFiniteNumber(payload.averageWatts, payload.avgPower),
    maxWatts: firstFiniteNumber(payload.maxWatts, payload.maxPower),
  };
}
