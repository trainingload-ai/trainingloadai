export const RACE_WEIGHT_PATH = "/race-weight-calculator" as const;
export const RACE_WEIGHT_OG_IMAGE = "/og/race-weight-calculator.png" as const;

export const LB_TO_KG = 0.45359237;
export const KG_TO_LB = 1 / LB_TO_KG;
export const INCH_TO_CM = 2.54;
export const MILE_TO_KM = 1.609344;
export const REDS_BMI_FLOOR = 18.5;
export const PACE_GAIN_SEC_PER_KM_PER_KG = 2.74;
export const MAX_EFFECTIVE_LOSS_RATIO = 0.08;

export type RaceWeightSex = "male" | "female";
export type RaceWeightUnitSystem = "metric" | "imperial";
export type RaceWeightSport = "running" | "cycling" | "triathlon";
export type RaceWeightFormulaMode = "lbm" | "stillman";
export type RaceDistanceId = "5k" | "10k" | "half_marathon" | "marathon";

export interface TargetBodyFatRange {
  readonly min: number;
  readonly max: number;
  readonly recreationalMin: number;
  readonly recreationalMax: number;
}

export const TARGET_BODY_FAT_RANGES: Readonly<
  Record<RaceWeightSex, Readonly<Record<RaceWeightSport, TargetBodyFatRange>>>
> = {
  male: {
    running: { min: 6, max: 11, recreationalMin: 8, recreationalMax: 12 },
    cycling: { min: 7, max: 12, recreationalMin: 9, recreationalMax: 13 },
    triathlon: { min: 7, max: 12, recreationalMin: 9, recreationalMax: 13 },
  },
  female: {
    running: { min: 13, max: 19, recreationalMin: 15, recreationalMax: 20 },
    cycling: { min: 14, max: 20, recreationalMin: 16, recreationalMax: 21 },
    triathlon: { min: 14, max: 20, recreationalMin: 16, recreationalMax: 21 },
  },
} as const;

export const RACE_DISTANCE_KM: Readonly<Record<RaceDistanceId, number>> = {
  "5k": 5,
  "10k": 10,
  half_marathon: 21.0975,
  marathon: 42.195,
} as const;

export const RACE_DISTANCE_DEFAULT_TIMES: Readonly<
  Record<RaceDistanceId, string>
> = {
  "5k": "22:30",
  "10k": "47:00",
  half_marathon: "1:45:00",
  marathon: "3:45:00",
} as const;

export const RACE_DISTANCE_IDS: readonly RaceDistanceId[] = [
  "5k",
  "10k",
  "half_marathon",
  "marathon",
] as const;

export const RACE_WEIGHT_BODY_FAT_PRESETS: Readonly<
  Record<RaceWeightSex, readonly number[]>
> = {
  male: [10, 14, 18, 22],
  female: [17, 21, 25, 29],
} as const;

export const RACE_WEIGHT_LIMITS = {
  heightCm: { min: 130, max: 225 },
  heightFt: { min: 4, max: 7 },
  heightIn: { min: 0, max: 11.9 },
  weightKg: { min: 35, max: 180 },
  weightLb: { min: 77, max: 400 },
  bodyFatPct: { min: 5, max: 45 },
  finishTimeSec: { min: 600, max: 43200 },
} as const;

export interface RaceWeightQueryState {
  sex: RaceWeightSex;
  unitSystem: RaceWeightUnitSystem;
  heightCmText: string;
  heightFtText: string;
  heightInText: string;
  weightText: string;
  sport: RaceWeightSport;
  bodyFatText: string;
  raceDistance: RaceDistanceId;
  raceTimeText: string;
}

export function createDefaultRaceWeightState(): RaceWeightQueryState {
  return {
    sex: "male",
    unitSystem: "metric",
    heightCmText: "175",
    heightFtText: "5",
    heightInText: "9",
    weightText: "72",
    sport: "running",
    bodyFatText: "",
    raceDistance: "marathon",
    raceTimeText: "3:45:00",
  };
}

export function cmToFeetInches(cm: number): { feet: number; inches: number } {
  const totalInches = cm / INCH_TO_CM;
  let feet = Math.floor(totalInches / 12);
  let inches = Math.round((totalInches - feet * 12) * 10) / 10;
  if (inches >= 12) {
    feet += 1;
    inches = 0;
  }
  return { feet, inches };
}

export function feetInchesToCm(feet: number, inches: number): number {
  return (feet * 12 + inches) * INCH_TO_CM;
}

export function kgToLb(kg: number): number {
  return kg * KG_TO_LB;
}

export function lbToKg(lb: number): number {
  return lb * LB_TO_KG;
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function parseBoundedNumber(
  raw: string,
  bounds: { min: number; max: number },
): { ok: true; value: number } | { ok: false } {
  const trimmed = raw.trim();
  if (!trimmed || !/^\d*(?:\.\d+)?$/.test(trimmed)) return { ok: false };
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < bounds.min || value > bounds.max) {
    return { ok: false };
  }
  return { ok: true, value };
}

export function parseRaceClock(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(":");
  if (parts.length !== 2 && parts.length !== 3) return null;
  if (!parts.every((part) => /^\d+$/.test(part))) return null;

  const numbers = parts.map(Number);
  if (numbers.length === 2) {
    const [minutes, seconds] = numbers;
    if (seconds >= 60) return null;
    const total = minutes * 60 + seconds;
    if (
      total < RACE_WEIGHT_LIMITS.finishTimeSec.min ||
      total > RACE_WEIGHT_LIMITS.finishTimeSec.max
    ) {
      return null;
    }
    return total;
  }

  const [hours, minutes, seconds] = numbers;
  if (minutes >= 60 || seconds >= 60) return null;
  const total = hours * 3600 + minutes * 60 + seconds;
  if (
    total < RACE_WEIGHT_LIMITS.finishTimeSec.min ||
    total > RACE_WEIGHT_LIMITS.finishTimeSec.max
  ) {
    return null;
  }
  return total;
}

export function formatRaceClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function formatPaceClock(secondsPerUnit: number): string {
  const clamped = Math.max(0, Math.round(secondsPerUnit));
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function formatDeltaDuration(totalSeconds: number): string {
  const clamped = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;
  if (hours > 0) {
    return `${hours}h ${minutes}m ${seconds}s`;
  }
  if (minutes > 0) {
    return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  }
  return `${seconds}s`;
}

export interface PaceImpactEstimate {
  readonly distanceId: RaceDistanceId;
  readonly distanceKm: number;
  readonly currentFinishSec: number;
  readonly projectedFinishSec: number;
  readonly totalSecSaved: number;
  readonly secPerKmGain: number;
  readonly secPerMileGain: number;
  readonly effectiveLossKg: number;
  readonly effectiveLossLb: number;
  readonly wasCappedByEightPercent: boolean;
  readonly currentPaceSecPerKm: number;
  readonly projectedPaceSecPerKm: number;
  readonly currentPaceSecPerMile: number;
  readonly projectedPaceSecPerMile: number;
}

export interface RaceWeightResult {
  readonly mode: RaceWeightFormulaMode;
  readonly sex: RaceWeightSex;
  readonly sport: RaceWeightSport;
  readonly heightCm: number;
  readonly currentWeightKg: number;
  readonly currentWeightLb: number;
  readonly currentBmi: number;
  readonly bodyFatPct: number | null;
  readonly leanMassKg: number | null;
  readonly leanMassLb: number | null;
  readonly targetBodyFat: TargetBodyFatRange;
  readonly floorKg: number;
  readonly floorLb: number;
  readonly rawMinKg: number;
  readonly rawMaxKg: number;
  readonly targetMinKg: number;
  readonly targetMaxKg: number;
  readonly targetMidKg: number;
  readonly targetMinLb: number;
  readonly targetMaxLb: number;
  readonly targetMidLb: number;
  readonly deltaToMidKg: number;
  readonly deltaToMidLb: number;
  readonly deltaToMaxKg: number;
  readonly deltaToMaxLb: number;
  readonly wasClampedByFloor: boolean;
  readonly isAtOrBelowFloor: boolean;
  readonly isWithinRange: boolean;
  readonly paceImpact: PaceImpactEstimate | null;
}

export function calculateRaceWeight(input: {
  sex: RaceWeightSex;
  sport: RaceWeightSport;
  heightCm: number;
  currentWeightKg: number;
  bodyFatPct?: number | null;
  raceDistance?: RaceDistanceId;
  finishTimeSec?: number | null;
}): RaceWeightResult {
  const { sex, sport, heightCm, currentWeightKg } = input;
  const heightM = heightCm / 100;
  const floorKg = REDS_BMI_FLOOR * heightM * heightM;
  const currentBmi = currentWeightKg / (heightM * heightM);
  const targetBodyFat = TARGET_BODY_FAT_RANGES[sex][sport];

  const hasBodyFat =
    input.bodyFatPct != null &&
    Number.isFinite(input.bodyFatPct) &&
    input.bodyFatPct >= RACE_WEIGHT_LIMITS.bodyFatPct.min &&
    input.bodyFatPct <= RACE_WEIGHT_LIMITS.bodyFatPct.max;

  const mode: RaceWeightFormulaMode = hasBodyFat ? "lbm" : "stillman";
  const bodyFatPct = hasBodyFat ? (input.bodyFatPct as number) : null;

  let leanMassKg: number | null = null;
  let rawMinKg: number;
  let rawMaxKg: number;

  if (bodyFatPct != null) {
    leanMassKg = currentWeightKg * (1 - bodyFatPct / 100);
    rawMinKg = leanMassKg / (1 - targetBodyFat.min / 100);
    rawMaxKg = leanMassKg / (1 - targetBodyFat.max / 100);
  } else {
    const heightInches = heightCm / INCH_TO_CM;
    const baseLb = (sex === "male" ? 110 : 100) + 5 * (heightInches - 60);
    const sportFactor = sport === "running" ? 1.0 : 1.05;
    rawMinKg = baseLb * 0.9 * sportFactor * LB_TO_KG;
    rawMaxKg = baseLb * 0.97 * sportFactor * LB_TO_KG;
  }

  const targetMinKg = Math.max(rawMinKg, floorKg);
  const targetMaxKg = Math.max(rawMaxKg, floorKg);
  const targetMidKg = (targetMinKg + targetMaxKg) / 2;
  const wasClampedByFloor = rawMinKg < floorKg || rawMaxKg < floorKg;

  const isAtOrBelowFloor =
    currentWeightKg <= targetMinKg ||
    currentWeightKg <= floorKg ||
    (bodyFatPct != null && bodyFatPct <= targetBodyFat.min);

  const isWithinRange =
    !isAtOrBelowFloor &&
    currentWeightKg > targetMinKg &&
    currentWeightKg <= targetMaxKg;

  const deltaToMidKg = currentWeightKg - targetMidKg;
  const deltaToMaxKg = currentWeightKg - targetMaxKg;

  let paceImpact: PaceImpactEstimate | null = null;
  if (
    !isAtOrBelowFloor &&
    currentWeightKg > targetMidKg &&
    input.raceDistance &&
    input.finishTimeSec != null &&
    Number.isFinite(input.finishTimeSec) &&
    input.finishTimeSec > 0
  ) {
    const distanceKm = RACE_DISTANCE_KM[input.raceDistance];
    const distanceMiles = distanceKm / MILE_TO_KM;
    const maxAllowedLossKg = currentWeightKg * MAX_EFFECTIVE_LOSS_RATIO;
    const effectiveLossKg = Math.min(deltaToMidKg, maxAllowedLossKg);
    const wasCappedByEightPercent = deltaToMidKg > maxAllowedLossKg;
    const secPerKmGain = effectiveLossKg * PACE_GAIN_SEC_PER_KM_PER_KG;
    const secPerMileGain = secPerKmGain * MILE_TO_KM;
    const totalSecSaved = secPerKmGain * distanceKm;
    const projectedFinishSec = Math.max(
      60,
      input.finishTimeSec - totalSecSaved,
    );

    paceImpact = {
      distanceId: input.raceDistance,
      distanceKm,
      currentFinishSec: input.finishTimeSec,
      projectedFinishSec,
      totalSecSaved,
      secPerKmGain,
      secPerMileGain,
      effectiveLossKg,
      effectiveLossLb: kgToLb(effectiveLossKg),
      wasCappedByEightPercent,
      currentPaceSecPerKm: input.finishTimeSec / distanceKm,
      projectedPaceSecPerKm: projectedFinishSec / distanceKm,
      currentPaceSecPerMile: input.finishTimeSec / distanceMiles,
      projectedPaceSecPerMile: projectedFinishSec / distanceMiles,
    };
  }

  return {
    mode,
    sex,
    sport,
    heightCm,
    currentWeightKg,
    currentWeightLb: kgToLb(currentWeightKg),
    currentBmi,
    bodyFatPct,
    leanMassKg,
    leanMassLb: leanMassKg != null ? kgToLb(leanMassKg) : null,
    targetBodyFat,
    floorKg,
    floorLb: kgToLb(floorKg),
    rawMinKg,
    rawMaxKg,
    targetMinKg,
    targetMaxKg,
    targetMidKg,
    targetMinLb: kgToLb(targetMinKg),
    targetMaxLb: kgToLb(targetMaxKg),
    targetMidLb: kgToLb(targetMidKg),
    deltaToMidKg,
    deltaToMidLb: kgToLb(deltaToMidKg),
    deltaToMaxKg,
    deltaToMaxLb: kgToLb(deltaToMaxKg),
    wasClampedByFloor,
    isAtOrBelowFloor,
    isWithinRange,
    paceImpact,
  };
}

export function serializeRaceWeightQuery(state: RaceWeightQueryState): string {
  const defaults = createDefaultRaceWeightState();
  const params = new URLSearchParams();
  if (state.sex !== defaults.sex) params.set("sex", state.sex);
  if (state.unitSystem !== defaults.unitSystem) {
    params.set("unit", state.unitSystem);
  }
  if (state.unitSystem === "metric") {
    if (state.heightCmText !== defaults.heightCmText) {
      params.set("h", state.heightCmText);
    }
  } else {
    params.set("ft", state.heightFtText);
    params.set("in", state.heightInText);
  }
  if (state.weightText !== defaults.weightText) {
    params.set("w", state.weightText);
  }
  if (state.sport !== defaults.sport) params.set("sport", state.sport);
  if (state.bodyFatText.trim() !== defaults.bodyFatText) {
    params.set("bf", state.bodyFatText.trim());
  }
  if (state.raceDistance !== defaults.raceDistance) {
    params.set("dist", state.raceDistance);
  }
  if (state.raceTimeText !== defaults.raceTimeText) {
    params.set("time", state.raceTimeText);
  }
  const serialized = params.toString();
  return serialized ? `?${serialized}` : "";
}

export function parseRaceWeightQuery(search: string): RaceWeightQueryState {
  const defaults = createDefaultRaceWeightState();
  const params = new URLSearchParams(search);

  const sex: RaceWeightSex =
    params.get("sex") === "female" ? "female" : "male";
  const unitSystem: RaceWeightUnitSystem =
    params.get("unit") === "imperial" ? "imperial" : "metric";
  const rawSport = params.get("sport");
  const sport: RaceWeightSport =
    rawSport === "cycling" || rawSport === "triathlon" ? rawSport : "running";

  const rawHeightCm = params.get("h");
  const heightCmText =
    rawHeightCm &&
    parseBoundedNumber(rawHeightCm, RACE_WEIGHT_LIMITS.heightCm).ok
      ? rawHeightCm.trim()
      : defaults.heightCmText;

  const rawFt = params.get("ft");
  const rawIn = params.get("in");
  const heightFtText =
    rawFt && parseBoundedNumber(rawFt, RACE_WEIGHT_LIMITS.heightFt).ok
      ? rawFt.trim()
      : defaults.heightFtText;
  const heightInText =
    rawIn && parseBoundedNumber(rawIn, RACE_WEIGHT_LIMITS.heightIn).ok
      ? rawIn.trim()
      : defaults.heightInText;

  const weightBounds =
    unitSystem === "metric"
      ? RACE_WEIGHT_LIMITS.weightKg
      : RACE_WEIGHT_LIMITS.weightLb;
  const rawWeight = params.get("w");
  const weightText =
    rawWeight && parseBoundedNumber(rawWeight, weightBounds).ok
      ? rawWeight.trim()
      : unitSystem === "imperial"
        ? String(round1(kgToLb(72)))
        : defaults.weightText;

  const rawBf = params.get("bf");
  const bodyFatText =
    rawBf && parseBoundedNumber(rawBf, RACE_WEIGHT_LIMITS.bodyFatPct).ok
      ? rawBf.trim()
      : "";

  const rawDist = params.get("dist") as RaceDistanceId | null;
  const raceDistance: RaceDistanceId = RACE_DISTANCE_IDS.includes(
    rawDist as RaceDistanceId,
  )
    ? (rawDist as RaceDistanceId)
    : defaults.raceDistance;

  const rawTime = params.get("time");
  const raceTimeText =
    rawTime === ""
      ? ""
      : rawTime && parseRaceClock(rawTime) != null
        ? rawTime.trim()
        : defaults.raceTimeText;

  return {
    sex,
    unitSystem,
    heightCmText,
    heightFtText,
    heightInText,
    weightText,
    sport,
    bodyFatText,
    raceDistance,
    raceTimeText,
  };
}
