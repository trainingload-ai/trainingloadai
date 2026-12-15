import {
  computeVdotForDistanceTime,
  isSupportedVdot,
  predictTimeForVdot,
} from "@shared/vdot";
import {
  COOPER_1_5_MILE_DISTANCE_M,
  COOPER_AGE_BRACKET_IDS,
  COOPER_AGE_NORMS,
  COOPER_DISTANCE_UNITS,
  COOPER_DURATION_SECONDS,
  COOPER_EXPERIENCED_NORMS,
  COOPER_MAX_AGE,
  COOPER_MAX_DISTANCE_M,
  COOPER_MAX_MILE15_SEC,
  COOPER_MAX_TARGET_VO2,
  COOPER_MIN_AGE,
  COOPER_MIN_DISTANCE_M,
  COOPER_MIN_MILE15_SEC,
  COOPER_MIN_TARGET_VO2,
  COOPER_MODES,
  COOPER_RATING_IDS,
  COOPER_SEXES,
  COOPER_TEST_CHART_IMAGE,
  COOPER_TEST_OG_IMAGE,
  COOPER_TEST_PATH,
  COOPER_TRACK_PACING_DISTANCES_M,
  COOPER_UNIT_BOUNDS,
  METERS_PER_KM,
  METERS_PER_MILE,
  METERS_PER_TRACK_LAP,
  buildTrackPacingRows,
  classifyCooperBand,
  classifyCooperDistance,
  cooper15MileVo2Max,
  cooperDistanceMFromVo2Max,
  cooperVo2MaxFromDistanceM,
  distanceToMeters,
  formatCooperClock,
  formatCooperPace,
  getCooperAgeNormRow,
  metersToUnit,
  type CooperAgeBracketId,
  type CooperAgeNormRow,
  type CooperDistanceUnit,
  type CooperExperiencedNormRow,
  type CooperMode,
  type CooperNormBand,
  type CooperRatingId,
  type CooperSex,
  type CooperTrackPacingRow,
  type CooperUnitBound,
} from "./cooper-test-data";

export {
  COOPER_1_5_MILE_DISTANCE_M,
  COOPER_AGE_BRACKET_IDS,
  COOPER_AGE_NORMS,
  COOPER_DISTANCE_UNITS,
  COOPER_DURATION_SECONDS,
  COOPER_EXPERIENCED_NORMS,
  COOPER_MAX_AGE,
  COOPER_MAX_DISTANCE_M,
  COOPER_MAX_MILE15_SEC,
  COOPER_MAX_TARGET_VO2,
  COOPER_MIN_AGE,
  COOPER_MIN_DISTANCE_M,
  COOPER_MIN_MILE15_SEC,
  COOPER_MIN_TARGET_VO2,
  COOPER_MODES,
  COOPER_RATING_IDS,
  COOPER_SEXES,
  COOPER_TEST_CHART_IMAGE,
  COOPER_TEST_OG_IMAGE,
  COOPER_TEST_PATH,
  COOPER_TRACK_PACING_DISTANCES_M,
  COOPER_UNIT_BOUNDS,
  METERS_PER_KM,
  METERS_PER_MILE,
  METERS_PER_TRACK_LAP,
  buildTrackPacingRows,
  classifyCooperBand,
  classifyCooperDistance,
  cooper15MileVo2Max,
  cooperDistanceMFromVo2Max,
  cooperVo2MaxFromDistanceM,
  distanceToMeters,
  formatCooperClock,
  formatCooperPace,
  getCooperAgeNormRow,
  metersToUnit,
  type CooperAgeBracketId,
  type CooperAgeNormRow,
  type CooperDistanceUnit,
  type CooperExperiencedNormRow,
  type CooperMode,
  type CooperNormBand,
  type CooperRatingId,
  type CooperSex,
  type CooperTrackPacingRow,
  type CooperUnitBound,
};

export type CooperQueryState = {
  mode: CooperMode;
  sex: CooperSex;
  ageText: string;
  unit: CooperDistanceUnit;
  distanceText: string;
  targetVo2Text: string;
  mile15TimeText: string;
};

export const COOPER_DEFAULTS: Readonly<CooperQueryState> = {
  mode: "12min",
  sex: "male",
  ageText: "30",
  unit: "m",
  distanceText: "2400",
  targetVo2Text: "50",
  mile15TimeText: "12:00",
};

export function createDefaultCooperQueryState(): CooperQueryState {
  return { ...COOPER_DEFAULTS };
}

export function isCooperMode(value: string): value is CooperMode {
  return (COOPER_MODES as readonly string[]).includes(value);
}

export function isCooperDistanceUnit(
  value: string,
): value is CooperDistanceUnit {
  return (COOPER_DISTANCE_UNITS as readonly string[]).includes(value);
}

export function isCooperSex(value: string): value is CooperSex {
  return value === "male" || value === "female";
}

export function parseCooperAge(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d{1,3}$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (
    !Number.isInteger(parsed) ||
    parsed < COOPER_MIN_AGE ||
    parsed > COOPER_MAX_AGE
  ) {
    return null;
  }
  return parsed;
}

export function parseCooperDistanceInput(
  raw: string,
  unit: CooperDistanceUnit,
): { unitValue: number; distanceM: number } | null {
  const trimmed = raw.trim();
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return null;
  const unitValue = Number(trimmed);
  if (!Number.isFinite(unitValue)) return null;
  const bounds = COOPER_UNIT_BOUNDS[unit];
  if (unitValue < bounds.min || unitValue > bounds.max) return null;
  const distanceM = distanceToMeters(unitValue, unit);
  if (distanceM < COOPER_MIN_DISTANCE_M || distanceM > COOPER_MAX_DISTANCE_M) {
    return null;
  }
  return { unitValue, distanceM };
}

export function formatUnitValue(
  value: number,
  unit: CooperDistanceUnit,
): string {
  const bounds = COOPER_UNIT_BOUNDS[unit];
  const factor = 10 ** bounds.decimals;
  const rounded = Math.round(value * factor) / factor;
  const clamped = Math.min(bounds.max, Math.max(bounds.min, rounded));
  if (bounds.decimals === 0) {
    return String(Math.round(clamped));
  }
  return String(Number(clamped.toFixed(bounds.decimals)));
}

/**
 * Convert distance input across m/km/mi/laps and auto-clamp cleanly to the
 * destination unit's valid bounds so toggling units never creates an invalid state.
 */
export function convertCooperDistanceText(
  raw: string,
  fromUnit: CooperDistanceUnit,
  toUnit: CooperDistanceUnit,
): string {
  if (fromUnit === toUnit) return raw;
  const trimmed = raw.trim();
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return formatUnitValue(
      metersToUnit(Number(COOPER_DEFAULTS.distanceText), toUnit),
      toUnit,
    );
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return formatUnitValue(
      metersToUnit(Number(COOPER_DEFAULTS.distanceText), toUnit),
      toUnit,
    );
  }
  const meters = Math.min(
    COOPER_MAX_DISTANCE_M,
    Math.max(COOPER_MIN_DISTANCE_M, distanceToMeters(parsed, fromUnit)),
  );
  return formatUnitValue(metersToUnit(meters, toUnit), toUnit);
}

export function parseTargetVo2Input(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (
    !Number.isFinite(parsed) ||
    parsed < COOPER_MIN_TARGET_VO2 ||
    parsed > COOPER_MAX_TARGET_VO2
  ) {
    return null;
  }
  return parsed;
}

export function parseMile15TimeToSeconds(raw: string): number | null {
  const trimmed = raw.trim();
  const match = /^(\d{1,2}):([0-5]\d)$/.exec(trimmed);
  if (!match) return null;
  const minutes = Number(match[1]);
  const seconds = Number(match[2]);
  const totalSeconds = minutes * 60 + seconds;
  if (
    totalSeconds < COOPER_MIN_MILE15_SEC ||
    totalSeconds > COOPER_MAX_MILE15_SEC
  ) {
    return null;
  }
  return totalSeconds;
}

export function isValidMile15Format(raw: string): boolean {
  return /^(\d{1,2}):([0-5]\d)$/.test(raw.trim());
}

export function predictEquivalentRacesFromPerformance(
  distanceM: number,
  timeSec: number,
): {
  vdot: number | null;
  equivalent5kSec: number | null;
  equivalent10kSec: number | null;
} {
  const rawVdot = computeVdotForDistanceTime(distanceM, timeSec);
  if (rawVdot == null || !Number.isFinite(rawVdot)) {
    return { vdot: null, equivalent5kSec: null, equivalent10kSec: null };
  }
  const roundedVdot = Math.round(rawVdot * 10) / 10;
  if (!isSupportedVdot(roundedVdot)) {
    return { vdot: roundedVdot, equivalent5kSec: null, equivalent10kSec: null };
  }
  const pred5k = predictTimeForVdot(5000, roundedVdot);
  const pred10k = predictTimeForVdot(10000, roundedVdot);
  return {
    vdot: roundedVdot,
    equivalent5kSec:
      pred5k != null && Number.isFinite(pred5k) && pred5k > 0 ? pred5k : null,
    equivalent10kSec:
      pred10k != null && Number.isFinite(pred10k) && pred10k > 0
        ? pred10k
        : null,
  };
}

export function buildRacePredictorHrefFromCooper(
  distanceM: number,
  timeSec: number,
): string {
  const distanceKm = Number((distanceM / METERS_PER_KM).toFixed(2));
  const rounded = Math.round(timeSec);
  const minutes = Math.floor(rounded / 60);
  const seconds = rounded % 60;
  return `/race-time-predictor?mode=race&race=custom&unit=km&d=${distanceKm}&m=${minutes}&s=${seconds}`;
}

export function buildVdotHrefFromCooper(
  distanceM: number,
  timeSec: number,
): string {
  return `/vdot-calculator?d=${Math.round(distanceM)}&t=${Math.round(timeSec)}&unit=km`;
}

export type Cooper12MinResult = {
  distanceM: number;
  distanceKm: number;
  distanceMiles: number;
  laps400m: number;
  vo2Max: number;
  rating: CooperRatingId;
  normRow: CooperAgeNormRow;
  experiencedRating: CooperRatingId;
  masMps: number;
  masKmh: number;
  paceSecPerKm: number;
  paceSecPerMi: number;
  lap400mSec: number;
  vdot: number | null;
  equivalent5kSec: number | null;
  equivalent10kSec: number | null;
  racePredictorHref: string;
  vdotHref: string;
};

export function calculateCooper12Min(input: {
  distanceM: number;
  sex: CooperSex;
  age: number;
}): Cooper12MinResult | null {
  const { distanceM, sex, age } = input;
  if (
    !Number.isFinite(distanceM) ||
    distanceM < COOPER_MIN_DISTANCE_M ||
    distanceM > COOPER_MAX_DISTANCE_M ||
    !Number.isInteger(age) ||
    age < COOPER_MIN_AGE ||
    age > COOPER_MAX_AGE
  ) {
    return null;
  }

  const distanceKm = distanceM / METERS_PER_KM;
  const distanceMiles = distanceM / METERS_PER_MILE;
  const laps400m = distanceM / METERS_PER_TRACK_LAP;
  const vo2Max = Number(cooperVo2MaxFromDistanceM(distanceM).toFixed(1));
  const { rating, normRow } = classifyCooperDistance(distanceM, sex, age);
  const experiencedBand =
    COOPER_EXPERIENCED_NORMS.find((row) => row.sex === sex) ??
    COOPER_EXPERIENCED_NORMS[0];
  const experiencedRating = classifyCooperBand(distanceM, experiencedBand);
  const masMps = distanceM / COOPER_DURATION_SECONDS;
  const masKmh = masMps * 3.6;
  const paceSecPerKm = COOPER_DURATION_SECONDS / distanceKm;
  const paceSecPerMi = COOPER_DURATION_SECONDS / distanceMiles;
  const lap400mSec = COOPER_DURATION_SECONDS / laps400m;
  const races = predictEquivalentRacesFromPerformance(
    distanceM,
    COOPER_DURATION_SECONDS,
  );

  return {
    distanceM,
    distanceKm,
    distanceMiles,
    laps400m,
    vo2Max,
    rating,
    normRow,
    experiencedRating,
    masMps,
    masKmh,
    paceSecPerKm,
    paceSecPerMi,
    lap400mSec,
    ...races,
    racePredictorHref: buildRacePredictorHrefFromCooper(
      distanceM,
      COOPER_DURATION_SECONDS,
    ),
    vdotHref: buildVdotHrefFromCooper(distanceM, COOPER_DURATION_SECONDS),
  };
}

export type CooperTargetVo2Result = {
  targetVo2Max: number;
  requiredDistanceM: number;
  requiredDistanceKm: number;
  requiredDistanceMiles: number;
  requiredLaps400m: number;
  paceSecPerKm: number;
  paceSecPerMi: number;
  lap400mSec: number;
  masMps: number;
  masKmh: number;
  rating: CooperRatingId;
  normRow: CooperAgeNormRow;
  racePredictorHref: string;
};

export function calculateCooperTargetVo2(input: {
  targetVo2Max: number;
  sex: CooperSex;
  age: number;
}): CooperTargetVo2Result | null {
  const { targetVo2Max, sex, age } = input;
  if (
    !Number.isFinite(targetVo2Max) ||
    targetVo2Max < COOPER_MIN_TARGET_VO2 ||
    targetVo2Max > COOPER_MAX_TARGET_VO2 ||
    !Number.isInteger(age) ||
    age < COOPER_MIN_AGE ||
    age > COOPER_MAX_AGE
  ) {
    return null;
  }

  const requiredDistanceM = cooperDistanceMFromVo2Max(targetVo2Max);
  const requiredDistanceKm = requiredDistanceM / METERS_PER_KM;
  const requiredDistanceMiles = requiredDistanceM / METERS_PER_MILE;
  const requiredLaps400m = requiredDistanceM / METERS_PER_TRACK_LAP;
  const masMps = requiredDistanceM / COOPER_DURATION_SECONDS;
  const masKmh = masMps * 3.6;
  const paceSecPerKm = COOPER_DURATION_SECONDS / requiredDistanceKm;
  const paceSecPerMi = COOPER_DURATION_SECONDS / requiredDistanceMiles;
  const lap400mSec = COOPER_DURATION_SECONDS / requiredLaps400m;
  const { rating, normRow } = classifyCooperDistance(
    requiredDistanceM,
    sex,
    age,
  );

  return {
    targetVo2Max,
    requiredDistanceM,
    requiredDistanceKm,
    requiredDistanceMiles,
    requiredLaps400m,
    paceSecPerKm,
    paceSecPerMi,
    lap400mSec,
    masMps,
    masKmh,
    rating,
    normRow,
    racePredictorHref: buildRacePredictorHrefFromCooper(
      requiredDistanceM,
      COOPER_DURATION_SECONDS,
    ),
  };
}

export type Cooper15MileResult = {
  totalSeconds: number;
  vo2Max: number;
  equivalent12MinDistanceM: number;
  rating: CooperRatingId;
  normRow: CooperAgeNormRow;
  paceSecPerKm: number;
  paceSecPerMi: number;
  lap400mSec: number;
  masMps: number;
  masKmh: number;
  vdot: number | null;
  equivalent5kSec: number | null;
  equivalent10kSec: number | null;
  racePredictorHref: string;
  vdotHref: string;
};

export function calculateCooper15Mile(input: {
  totalSeconds: number;
  sex: CooperSex;
  age: number;
}): Cooper15MileResult | null {
  const { totalSeconds, sex, age } = input;
  if (
    !Number.isFinite(totalSeconds) ||
    totalSeconds < COOPER_MIN_MILE15_SEC ||
    totalSeconds > COOPER_MAX_MILE15_SEC ||
    !Number.isInteger(age) ||
    age < COOPER_MIN_AGE ||
    age > COOPER_MAX_AGE
  ) {
    return null;
  }

  const rawVo2 = cooper15MileVo2Max(totalSeconds);
  const vo2Max = Number(rawVo2.toFixed(1));
  const equivalent12MinDistanceM = cooperDistanceMFromVo2Max(rawVo2);
  const { rating, normRow } = classifyCooperDistance(
    equivalent12MinDistanceM,
    sex,
    age,
  );
  const distanceKm = COOPER_1_5_MILE_DISTANCE_M / METERS_PER_KM;
  const paceSecPerKm = totalSeconds / distanceKm;
  const paceSecPerMi = totalSeconds / 1.5;
  const lap400mSec =
    totalSeconds / (COOPER_1_5_MILE_DISTANCE_M / METERS_PER_TRACK_LAP);
  const masMps = COOPER_1_5_MILE_DISTANCE_M / totalSeconds;
  const masKmh = masMps * 3.6;
  const races = predictEquivalentRacesFromPerformance(
    COOPER_1_5_MILE_DISTANCE_M,
    totalSeconds,
  );

  return {
    totalSeconds,
    vo2Max,
    equivalent12MinDistanceM,
    rating,
    normRow,
    paceSecPerKm,
    paceSecPerMi,
    lap400mSec,
    masMps,
    masKmh,
    ...races,
    racePredictorHref: buildRacePredictorHrefFromCooper(
      COOPER_1_5_MILE_DISTANCE_M,
      totalSeconds,
    ),
    vdotHref: buildVdotHrefFromCooper(COOPER_1_5_MILE_DISTANCE_M, totalSeconds),
  };
}

export function parseCooperQuery(search: string): CooperQueryState {
  const next = createDefaultCooperQueryState();
  const params = new URLSearchParams(search);

  const mode = params.get("mode");
  if (mode && isCooperMode(mode)) {
    next.mode = mode;
  }

  const sex = params.get("sex");
  if (sex && isCooperSex(sex)) {
    next.sex = sex;
  }

  const age = params.get("age");
  if (age && parseCooperAge(age) != null) {
    next.ageText = age.trim();
  }

  const unit = params.get("unit");
  if (unit && isCooperDistanceUnit(unit)) {
    next.unit = unit;
  }

  const dist = params.get("dist");
  if (dist && parseCooperDistanceInput(dist, next.unit) != null) {
    next.distanceText = dist.trim();
  } else if (unit && isCooperDistanceUnit(unit) && unit !== COOPER_DEFAULTS.unit) {
    next.distanceText = convertCooperDistanceText(
      COOPER_DEFAULTS.distanceText,
      COOPER_DEFAULTS.unit,
      unit,
    );
  }

  const vo2 = params.get("vo2");
  if (vo2 && parseTargetVo2Input(vo2) != null) {
    next.targetVo2Text = vo2.trim();
  }

  const time = params.get("time");
  if (time && parseMile15TimeToSeconds(time) != null) {
    next.mile15TimeText = time.trim();
  }

  return next;
}

export function serializeCooperQuery(state: CooperQueryState): string {
  const params = new URLSearchParams();

  if (state.mode === "target") {
    params.set("mode", "target");
    if (state.targetVo2Text.trim()) params.set("vo2", state.targetVo2Text.trim());
    params.set("sex", state.sex);
    if (state.ageText.trim()) params.set("age", state.ageText.trim());
    return `?${params.toString()}`;
  }

  if (state.mode === "mile15") {
    params.set("mode", "mile15");
    if (state.mile15TimeText.trim()) {
      params.set("time", state.mile15TimeText.trim());
    }
    params.set("sex", state.sex);
    if (state.ageText.trim()) params.set("age", state.ageText.trim());
    return `?${params.toString()}`;
  }

  const isDefault =
    state.unit === COOPER_DEFAULTS.unit &&
    state.distanceText.trim() === COOPER_DEFAULTS.distanceText &&
    state.sex === COOPER_DEFAULTS.sex &&
    state.ageText.trim() === COOPER_DEFAULTS.ageText;

  if (isDefault) return "";

  params.set("mode", "12min");
  params.set("unit", state.unit);
  if (state.distanceText.trim()) params.set("dist", state.distanceText.trim());
  params.set("sex", state.sex);
  if (state.ageText.trim()) params.set("age", state.ageText.trim());
  return `?${params.toString()}`;
}
