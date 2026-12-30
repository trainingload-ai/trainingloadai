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

const WALKING_OR_HIKING_SPORT_CODES = new Set([
  "WALKING",
  "HIKING",
  "INDOOR_WALKING",
  "TREADMILL_WALKING",
]);
const SINGLE_FOOT_RUN_CADENCE_MIN = 65;
const SINGLE_FOOT_RUN_CADENCE_MAX_EXCLUSIVE = 125;

function isWalkingOrHikingSportCode(
  sportDefinitionCode: string | null | undefined,
) {
  if (!sportDefinitionCode) return false;
  return WALKING_OR_HIKING_SPORT_CODES.has(
    sportDefinitionCode.trim().toUpperCase(),
  );
}

function normalizeRunningCadence(
  value: number | undefined,
  sportType: string | null | undefined,
  sportDefinitionCode?: string | null,
) {
  if (
    value == null ||
    String(sportType ?? "").toUpperCase() !== "RUN" ||
    isWalkingOrHikingSportCode(sportDefinitionCode)
  ) {
    return value;
  }
  // FIT running cadence is strides/min; the UI convention is steps/min.
  // Align with backend SSOT: only double [65, 125) so [125, 129] never
  // overflows > 250 and already-spm values are never double-multiplied.
  return value >= SINGLE_FOOT_RUN_CADENCE_MIN &&
    value < SINGLE_FOOT_RUN_CADENCE_MAX_EXCLUSIVE
    ? value * 2
    : value;
}

export function normalizeActivityDetail(
  payload: ActivityDetailPayload,
): Activity {
  const sportDefinitionCode =
    payload.sportDefinitionCode ?? payload.subSportType;
  const averageCadence = normalizeRunningCadence(
    firstFiniteNumber(payload.averageCadence, payload.avgCadence),
    payload.sportType,
    sportDefinitionCode,
  );
  const maxCadence = normalizeRunningCadence(
    firstFiniteNumber(payload.maxCadence),
    payload.sportType,
    sportDefinitionCode,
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
