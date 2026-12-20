export const HIKING_CALORIE_PATH = "/hiking-calorie-calculator";
export const HIKING_CALORIE_OG_IMAGE = "/og/hiking-calorie-calculator.png";

export const KG_PER_LB = 0.45359237;
export const KM_PER_MILE = 1.609344;
export const METERS_PER_FOOT = 0.3048;
export const WATTS_TO_KCAL_PER_HOUR = 0.859845;
export const PANDOLF_RMR_WATTS_PER_KG = 1.5;

export type HikingWeightUnit = "kg" | "lb";
export type HikingDistanceUnit = "km" | "mi";
export type HikingElevationUnit = "m" | "ft";
export type HikingGradeInputMode = "grade" | "elevation";

export type HikingTerrainId =
  | "paved"
  | "dirt"
  | "rocky"
  | "gravel"
  | "sandSnow";

export type HikingTerrainOption = {
  id: HikingTerrainId;
  eta: number;
};

export const HIKING_TERRAIN_OPTIONS: readonly HikingTerrainOption[] = [
  { id: "paved", eta: 1.0 },
  { id: "dirt", eta: 1.1 },
  { id: "rocky", eta: 1.2 },
  { id: "gravel", eta: 1.5 },
  { id: "sandSnow", eta: 2.1 },
] as const;

export const HIKING_TERRAIN_ETA_BY_ID: Readonly<
  Record<HikingTerrainId, number>
> = {
  paved: 1.0,
  dirt: 1.1,
  rocky: 1.2,
  gravel: 1.5,
  sandSnow: 2.1,
};

export const HIKING_QUICK_DURATION_MINUTES = [
  30, 60, 90, 120, 180, 240,
] as const;

export const HIKING_DEFAULTS = {
  weightUnit: "kg" as HikingWeightUnit,
  distanceUnit: "km" as HikingDistanceUnit,
  elevationUnit: "m" as HikingElevationUnit,
  gradeMode: "grade" as HikingGradeInputMode,
  bodyWeightKgText: "70",
  bodyWeightLbText: "154.3",
  packWeightKgText: "5",
  packWeightLbText: "11",
  speedKmhText: "4.5",
  speedMphText: "2.8",
  gradePctText: "5",
  distanceKmText: "9",
  distanceMiText: "5.6",
  elevationGainMText: "450",
  elevationGainFtText: "1476",
  terrainId: "dirt" as HikingTerrainId,
  durationMinutesText: "120",
} as const;

export const HIKING_LIMITS = {
  bodyWeightKg: { min: 25, max: 250 },
  bodyWeightLb: { min: 55, max: 551 },
  packWeightKg: { min: 0, max: 40 },
  packWeightLb: { min: 0, max: 88.2 },
  speedKmh: { min: 0.5, max: 12 },
  speedMph: { min: 0.3, max: 7.5 },
  gradePct: { min: -20, max: 30 },
  distanceKm: { min: 0.1, max: 200 },
  distanceMi: { min: 0.1, max: 124.3 },
  elevationGainM: { min: -5000, max: 10000 },
  elevationGainFt: { min: -16400, max: 32800 },
  durationMinutes: { min: 5, max: 1440 },
} as const;

export type HikingValidationErrorCode =
  | "empty"
  | "invalid_format"
  | "out_of_range";

export type HikingParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: HikingValidationErrorCode };

export function parseHikingNumber(
  raw: string,
  limits: { min: number; max: number },
  allowNegative = false,
): HikingParseResult<number> {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, code: "empty" };
  const pattern = allowNegative ? /^[+-]?\d+(?:\.\d+)?$/ : /^\+?\d+(?:\.\d+)?$/;
  if (!pattern.test(trimmed)) {
    return { ok: false, code: "invalid_format" };
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value)) {
    return { ok: false, code: "invalid_format" };
  }
  if (value < limits.min || value > limits.max) {
    return { ok: false, code: "out_of_range" };
  }
  return { ok: true, value };
}

export function weightToKg(value: number, unit: HikingWeightUnit): number {
  return unit === "kg" ? value : value * KG_PER_LB;
}

export function convertHikingWeight(
  value: number,
  from: HikingWeightUnit,
  to: HikingWeightUnit,
): number {
  if (from === to) return value;
  const converted = to === "lb" ? value / KG_PER_LB : value * KG_PER_LB;
  return Math.round(converted * 10) / 10;
}

export function distanceToKm(value: number, unit: HikingDistanceUnit): number {
  return unit === "km" ? value : value * KM_PER_MILE;
}

export function convertHikingDistance(
  value: number,
  from: HikingDistanceUnit,
  to: HikingDistanceUnit,
): number {
  if (from === to) return value;
  const converted = to === "mi" ? value / KM_PER_MILE : value * KM_PER_MILE;
  return Math.round(converted * 10) / 10;
}

export function elevationToMeters(
  value: number,
  unit: HikingElevationUnit,
): number {
  return unit === "m" ? value : value * METERS_PER_FOOT;
}

export function convertHikingElevation(
  value: number,
  from: HikingElevationUnit,
  to: HikingElevationUnit,
): number {
  if (from === to) return value;
  const converted =
    to === "ft" ? value / METERS_PER_FOOT : value * METERS_PER_FOOT;
  return Math.round(converted);
}

/**
 * Compute average percent grade from horizontal distance (km) and elevation change (m).
 * Clamped to Pandolf/downhill valid bounds [-20%, +30%].
 */
export function computeGradeFromElevation(
  distanceKm: number,
  elevationMeters: number,
): number {
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) return 0;
  const rawGrade = (elevationMeters / (distanceKm * 1000)) * 100;
  return Math.min(
    HIKING_LIMITS.gradePct.max,
    Math.max(HIKING_LIMITS.gradePct.min, rawGrade),
  );
}

/**
 * Downhill metabolic correction factor relative to flat Pandolf cost (G = 0).
 * - For -10% <= G < 0: f = 1 - 0.025 * |G| (minimum 0.75 at -10%)
 * - For G < -10%: f = 0.75 + 0.015 * (|G| - 10) (eccentric braking rises on steep descents)
 */
export function downhillMetabolicFactor(gradePct: number): number {
  if (gradePct >= 0) return 1;
  const absGrade = Math.abs(gradePct);
  if (absGrade <= 10) {
    return 1 - 0.025 * absGrade;
  }
  return 0.75 + 0.015 * (absGrade - 10);
}

/**
 * Pandolf et al. (1977) load-carriage metabolic rate in watts (with downhill correction).
 *
 * Uphill / Flat (G >= 0):
 *   M = 1.5*W + 2.0*(W + L)*(L/W)^2 + eta*(W + L)*(1.5*V^2 + 0.35*V*G)
 *
 * Downhill (G < 0):
 *   M_flat = Pandolf(W, L, V, 0, eta)
 *   M = M_flat * downhillMetabolicFactor(G)
 */
export function computePandolfWatts(params: {
  bodyWeightKg: number;
  packWeightKg: number;
  speedMs: number;
  gradePct: number;
  terrainEta: number;
}): number {
  const { bodyWeightKg: W, packWeightKg: L, speedMs: V, gradePct: G, terrainEta: eta } = params;
  const totalMass = W + L;
  const loadRatio = L / W;
  const standingAndLoad = 1.5 * W + 2.0 * totalMass * Math.pow(loadRatio, 2);

  if (G >= 0) {
    return standingAndLoad + eta * totalMass * (1.5 * V * V + 0.35 * V * G);
  }

  const mFlat = standingAndLoad + eta * totalMass * (1.5 * V * V);
  return mFlat * downhillMetabolicFactor(G);
}

export type HikingCalculationInput = {
  bodyWeightKg: number;
  packWeightKg: number;
  speedKmh: number;
  gradePct: number;
  terrainId: HikingTerrainId;
  durationMinutes: number;
  elevationGainM?: number;
};

export type HikingCalculationResult = {
  bodyWeightKg: number;
  packWeightKg: number;
  speedKmh: number;
  speedMph: number;
  speedMs: number;
  gradePct: number;
  terrainId: HikingTerrainId;
  terrainEta: number;
  durationMinutes: number;
  distanceKm: number;
  distanceMi: number;
  elevationGainM: number;
  elevationGainFt: number;
  downhillFactor: number;
  metabolicWatts: number;
  rmrWatts: number;
  kcalPerHour: number;
  totalKcal: number;
  netKcalPerHour: number;
  netKcal: number;
  kcalPerKm: number;
  kcalPerMile: number;
  carbsPerHourMin: number;
  carbsPerHourMax: number;
  totalCarbsMin: number;
  totalCarbsMax: number;
};

export function calculateHikingCalories(
  input: HikingCalculationInput,
): HikingCalculationResult | null {
  const {
    bodyWeightKg,
    packWeightKg,
    speedKmh,
    gradePct,
    terrainId,
    durationMinutes,
  } = input;

  if (
    !Number.isFinite(bodyWeightKg) ||
    bodyWeightKg < HIKING_LIMITS.bodyWeightKg.min ||
    bodyWeightKg > HIKING_LIMITS.bodyWeightKg.max ||
    !Number.isFinite(packWeightKg) ||
    packWeightKg < HIKING_LIMITS.packWeightKg.min ||
    packWeightKg > HIKING_LIMITS.packWeightKg.max ||
    !Number.isFinite(speedKmh) ||
    speedKmh < HIKING_LIMITS.speedKmh.min ||
    speedKmh > HIKING_LIMITS.speedKmh.max ||
    !Number.isFinite(gradePct) ||
    gradePct < HIKING_LIMITS.gradePct.min ||
    gradePct > HIKING_LIMITS.gradePct.max ||
    !Number.isFinite(durationMinutes) ||
    durationMinutes < HIKING_LIMITS.durationMinutes.min ||
    durationMinutes > HIKING_LIMITS.durationMinutes.max
  ) {
    return null;
  }

  const terrainEta = HIKING_TERRAIN_ETA_BY_ID[terrainId];
  const speedMs = speedKmh / 3.6;
  const speedMph = speedKmh / KM_PER_MILE;
  const hours = durationMinutes / 60;
  const distanceKm = speedKmh * hours;
  const distanceMi = distanceKm / KM_PER_MILE;
  const elevationGainM =
    input.elevationGainM != null && Number.isFinite(input.elevationGainM)
      ? input.elevationGainM
      : (gradePct / 100) * distanceKm * 1000;
  const elevationGainFt = elevationGainM / METERS_PER_FOOT;

  const metabolicWatts = computePandolfWatts({
    bodyWeightKg,
    packWeightKg,
    speedMs,
    gradePct,
    terrainEta,
  });
  const rmrWatts = PANDOLF_RMR_WATTS_PER_KG * bodyWeightKg;
  const kcalPerHour = metabolicWatts * WATTS_TO_KCAL_PER_HOUR;
  const totalKcal = kcalPerHour * hours;
  const netKcalPerHour = Math.max(
    0,
    (metabolicWatts - rmrWatts) * WATTS_TO_KCAL_PER_HOUR,
  );
  const netKcal = netKcalPerHour * hours;
  const kcalPerKm = distanceKm > 0 ? totalKcal / distanceKm : 0;
  const kcalPerMile = distanceMi > 0 ? totalKcal / distanceMi : 0;

  // Practical endurance trail fueling band (30-60g carbs/hr for longer hikes)
  const carbsPerHourMin = durationMinutes < 60 ? 0 : 30;
  const carbsPerHourMax = durationMinutes < 60 ? 30 : 60;
  const totalCarbsMin = Math.round(carbsPerHourMin * hours);
  const totalCarbsMax = Math.round(carbsPerHourMax * hours);

  return {
    bodyWeightKg,
    packWeightKg,
    speedKmh,
    speedMph,
    speedMs,
    gradePct,
    terrainId,
    terrainEta,
    durationMinutes,
    distanceKm,
    distanceMi,
    elevationGainM,
    elevationGainFt,
    downhillFactor: downhillMetabolicFactor(gradePct),
    metabolicWatts,
    rmrWatts,
    kcalPerHour,
    totalKcal,
    netKcalPerHour,
    netKcal,
    kcalPerKm,
    kcalPerMile,
    carbsPerHourMin,
    carbsPerHourMax,
    totalCarbsMin,
    totalCarbsMax,
  };
}

export type HikingScenarioId =
  | "flatPaved"
  | "rollingDirt"
  | "dayHike"
  | "heavyBackpacking"
  | "steepAscent"
  | "gentleDescent";

export type HikingReferenceRow = {
  id: HikingScenarioId;
  bodyWeightKg: number;
  packWeightKg: number;
  speedKmh: number;
  gradePct: number;
  terrainId: HikingTerrainId;
  durationMinutes: number;
  metabolicWatts: number;
  kcalPerHour: number;
  totalKcal: number;
  netKcal: number;
  isDefault: boolean;
};

const HIKING_REFERENCE_SCENARIOS: ReadonlyArray<{
  id: HikingScenarioId;
  bodyWeightKg: number;
  packWeightKg: number;
  speedKmh: number;
  gradePct: number;
  terrainId: HikingTerrainId;
  durationMinutes: number;
  isDefault?: boolean;
}> = [
  {
    id: "flatPaved",
    bodyWeightKg: 70,
    packWeightKg: 0,
    speedKmh: 4.8,
    gradePct: 0,
    terrainId: "paved",
    durationMinutes: 60,
  },
  {
    id: "gentleDescent",
    bodyWeightKg: 70,
    packWeightKg: 5,
    speedKmh: 5.0,
    gradePct: -6,
    terrainId: "dirt",
    durationMinutes: 60,
  },
  {
    id: "rollingDirt",
    bodyWeightKg: 70,
    packWeightKg: 5,
    speedKmh: 4.5,
    gradePct: 3,
    terrainId: "dirt",
    durationMinutes: 90,
  },
  {
    id: "dayHike",
    bodyWeightKg: 70,
    packWeightKg: 5,
    speedKmh: 4.5,
    gradePct: 5,
    terrainId: "dirt",
    durationMinutes: 120,
    isDefault: true,
  },
  {
    id: "heavyBackpacking",
    bodyWeightKg: 80,
    packWeightKg: 15,
    speedKmh: 4.0,
    gradePct: 8,
    terrainId: "rocky",
    durationMinutes: 180,
  },
  {
    id: "steepAscent",
    bodyWeightKg: 70,
    packWeightKg: 10,
    speedKmh: 3.5,
    gradePct: 12,
    terrainId: "rocky",
    durationMinutes: 120,
  },
];

export function buildHikingReferenceRows(): HikingReferenceRow[] {
  return HIKING_REFERENCE_SCENARIOS.map((scenario) => {
    const calc = calculateHikingCalories(scenario)!;
    return {
      id: scenario.id,
      bodyWeightKg: scenario.bodyWeightKg,
      packWeightKg: scenario.packWeightKg,
      speedKmh: scenario.speedKmh,
      gradePct: scenario.gradePct,
      terrainId: scenario.terrainId,
      durationMinutes: scenario.durationMinutes,
      metabolicWatts: calc.metabolicWatts,
      kcalPerHour: calc.kcalPerHour,
      totalKcal: calc.totalKcal,
      netKcal: calc.netKcal,
      isDefault: Boolean(scenario.isDefault),
    };
  });
}

export type HikingPublicQueryState = {
  packWeightKgText: string;
  speedKmhText: string;
  gradePctText: string;
  terrainId: HikingTerrainId;
  durationMinutesText: string;
};

const VALID_TERRAIN_IDS = new Set<string>(
  HIKING_TERRAIN_OPTIONS.map((item) => item.id),
);

/**
 * Privacy invariant: body weight is NEVER read from or written to URL query parameters.
 */
export function parseHikingPublicQuery(
  params: URLSearchParams,
): HikingPublicQueryState {
  const packParam = params.get("pack");
  const packWeightKgText =
    packParam && parseHikingNumber(packParam, HIKING_LIMITS.packWeightKg).ok
      ? packParam.trim()
      : HIKING_DEFAULTS.packWeightKgText;

  const speedParam = params.get("speed");
  const speedKmhText =
    speedParam && parseHikingNumber(speedParam, HIKING_LIMITS.speedKmh).ok
      ? speedParam.trim()
      : HIKING_DEFAULTS.speedKmhText;

  const gradeParam = params.get("grade");
  const gradePctText =
    gradeParam &&
    parseHikingNumber(gradeParam, HIKING_LIMITS.gradePct, true).ok
      ? gradeParam.trim()
      : HIKING_DEFAULTS.gradePctText;

  const terrainParam = params.get("terrain");
  const terrainId: HikingTerrainId =
    terrainParam && VALID_TERRAIN_IDS.has(terrainParam)
      ? (terrainParam as HikingTerrainId)
      : HIKING_DEFAULTS.terrainId;

  const durParam = params.get("dur");
  const durationMinutesText =
    durParam && parseHikingNumber(durParam, HIKING_LIMITS.durationMinutes).ok
      ? durParam.trim()
      : HIKING_DEFAULTS.durationMinutesText;

  return {
    packWeightKgText,
    speedKmhText,
    gradePctText,
    terrainId,
    durationMinutesText,
  };
}

export function buildHikingPublicSearch(state: HikingPublicQueryState): string {
  const isDefault =
    state.packWeightKgText.trim() === HIKING_DEFAULTS.packWeightKgText &&
    state.speedKmhText.trim() === HIKING_DEFAULTS.speedKmhText &&
    state.gradePctText.trim() === HIKING_DEFAULTS.gradePctText &&
    state.terrainId === HIKING_DEFAULTS.terrainId &&
    state.durationMinutesText.trim() === HIKING_DEFAULTS.durationMinutesText;
  if (isDefault) return "";

  const params = new URLSearchParams();
  if (state.packWeightKgText.trim() !== HIKING_DEFAULTS.packWeightKgText) {
    params.set("pack", state.packWeightKgText.trim());
  }
  if (state.speedKmhText.trim() !== HIKING_DEFAULTS.speedKmhText) {
    params.set("speed", state.speedKmhText.trim());
  }
  if (state.gradePctText.trim() !== HIKING_DEFAULTS.gradePctText) {
    params.set("grade", state.gradePctText.trim());
  }
  if (state.terrainId !== HIKING_DEFAULTS.terrainId) {
    params.set("terrain", state.terrainId);
  }
  if (state.durationMinutesText.trim() !== HIKING_DEFAULTS.durationMinutesText) {
    params.set("dur", state.durationMinutesText.trim());
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}
