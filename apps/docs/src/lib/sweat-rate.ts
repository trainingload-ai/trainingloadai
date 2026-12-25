export const SWEAT_RATE_PATH = "/sweat-rate-calculator" as const;
export const SWEAT_RATE_OG_IMAGE = "/og/sweat-rate-calculator.png" as const;

export const LB_TO_KG = 0.45359237;
export const KG_TO_LB = 1 / LB_TO_KG;
export const FL_OZ_TO_ML = 29.5735;
export const ML_TO_FL_OZ = 1 / FL_OZ_TO_ML;
export const GASTRIC_CAP_MIN_ML_HR = 900;
export const GASTRIC_CAP_MAX_ML_HR = 1000;
export const FLUID_REPLACEMENT_MIN_RATIO = 0.6;
export const FLUID_REPLACEMENT_MAX_RATIO = 0.8;
export const SODIUM_REPLACEMENT_MIN_RATIO = 0.5;
export const SODIUM_REPLACEMENT_MAX_RATIO = 0.75;
export const DEFAULT_URINE_STOP_ML = 300;
export const DEFAULT_URINE_STOP_OZ = 10;

export type SweatUnitSystem = "metric" | "imperial";
export type SweatSodiumPresetId = "low" | "average" | "salty" | "very_salty";
export type DehydrationRiskTierId =
  | "overhydrated"
  | "optimal"
  | "mild"
  | "decline"
  | "high";

export interface SweatSodiumPresetSpec {
  readonly id: SweatSodiumPresetId;
  readonly mgPerLiter: number;
}

export const SWEAT_SODIUM_PRESETS: readonly SweatSodiumPresetSpec[] = [
  { id: "low", mgPerLiter: 500 },
  { id: "average", mgPerLiter: 900 },
  { id: "salty", mgPerLiter: 1200 },
  { id: "very_salty", mgPerLiter: 1600 },
] as const;

export const SWEAT_RATE_LIMITS = {
  weightKg: { min: 35, max: 180 },
  weightLb: { min: 77, max: 400 },
  hours: { min: 0, max: 12 },
  minutes: { min: 0, max: 59 },
  totalDurationMinutes: { min: 15, max: 720 },
  fluidMl: { min: 0, max: 10000 },
  fluidOz: { min: 0, max: 340 },
  urineMl: { min: 0, max: 3000 },
  urineOz: { min: 0, max: 100 },
} as const;

export interface SweatRateQueryState {
  unitSystem: SweatUnitSystem;
  preWeightText: string;
  postWeightText: string;
  hoursText: string;
  minutesText: string;
  fluidIntakeText: string;
  urineOutputText: string;
  sodiumPreset: SweatSodiumPresetId;
}

export function createDefaultSweatRateState(): SweatRateQueryState {
  return {
    unitSystem: "metric",
    preWeightText: "70.0",
    postWeightText: "68.8",
    hoursText: "1",
    minutesText: "0",
    fluidIntakeText: "300",
    urineOutputText: "0",
    sodiumPreset: "average",
  };
}

export function getSweatSodiumPreset(
  id: SweatSodiumPresetId,
): SweatSodiumPresetSpec {
  return (
    SWEAT_SODIUM_PRESETS.find((preset) => preset.id === id) ??
    SWEAT_SODIUM_PRESETS[1]
  );
}

export function weightToKg(value: number, unitSystem: SweatUnitSystem): number {
  return unitSystem === "metric" ? value : value * LB_TO_KG;
}

export function volumeToMl(value: number, unitSystem: SweatUnitSystem): number {
  return unitSystem === "metric" ? value : value * FL_OZ_TO_ML;
}

export function convertSweatWeight(
  value: number,
  from: SweatUnitSystem,
  to: SweatUnitSystem,
): number {
  if (from === to) return value;
  const converted = from === "metric" ? value * KG_TO_LB : value * LB_TO_KG;
  return Math.round(converted * 10) / 10;
}

export function convertSweatVolume(
  value: number,
  from: SweatUnitSystem,
  to: SweatUnitSystem,
): number {
  if (from === to) return value;
  if (from === "metric") {
    return Math.round(value * ML_TO_FL_OZ * 10) / 10;
  }
  return Math.round(value * FL_OZ_TO_ML);
}

export function parseBoundedDecimal(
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

export function parseBoundedInt(
  raw: string,
  bounds: { min: number; max: number },
): { ok: true; value: number } | { ok: false } {
  const trimmed = raw.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) return { ok: false };
  const value = Number(trimmed);
  if (
    !Number.isInteger(value) ||
    value < bounds.min ||
    value > bounds.max
  ) {
    return { ok: false };
  }
  return { ok: true, value };
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function roundToNearest5(value: number): number {
  return Math.round(value / 5) * 5;
}

export interface SweatRateResult {
  readonly preWeightKg: number;
  readonly postWeightKg: number;
  readonly durationMinutes: number;
  readonly durationHours: number;
  readonly fluidIntakeMl: number;
  readonly urineOutputMl: number;
  readonly bodyMassLossKg: number;
  readonly bodyMassLossLb: number;
  readonly rawTotalSweatLossL: number;
  readonly totalSweatLossL: number;
  readonly totalSweatLossOz: number;
  readonly isOverHydrated: boolean;
  readonly sweatRateLPerHr: number;
  readonly sweatRateMlPerHr: number;
  readonly sweatRateOzPerHr: number;
  readonly dehydrationPct: number;
  readonly dehydrationTier: DehydrationRiskTierId;
  readonly targetFluidMinMlHr: number;
  readonly targetFluidMaxMlHr: number;
  readonly targetFluidMinOzHr: number;
  readonly targetFluidMaxOzHr: number;
  readonly hitsGastricCap: boolean;
  readonly per20MinMinMl: number;
  readonly per20MinMaxMl: number;
  readonly per20MinMinOz: number;
  readonly per20MinMaxOz: number;
  readonly sodiumConcentrationMgL: number;
  readonly sodiumLossMgHr: number;
  readonly targetSodiumMinMgHr: number;
  readonly targetSodiumMaxMgHr: number;
}

export function classifyDehydrationTier(
  dehydrationPct: number,
  isOverHydrated: boolean,
): DehydrationRiskTierId {
  if (isOverHydrated) return "overhydrated";
  if (dehydrationPct < 1.0) return "optimal";
  if (dehydrationPct <= 2.0) return "mild";
  if (dehydrationPct <= 3.0) return "decline";
  return "high";
}

export function calculateSweatRate(input: {
  preWeightKg: number;
  postWeightKg: number;
  durationMinutes: number;
  fluidIntakeMl: number;
  urineOutputMl: number;
  sodiumConcentrationMgL: number;
}): SweatRateResult {
  const {
    preWeightKg,
    postWeightKg,
    durationMinutes,
    fluidIntakeMl,
    urineOutputMl,
    sodiumConcentrationMgL,
  } = input;

  const durationHours = durationMinutes / 60;
  const bodyMassLossKg = preWeightKg - postWeightKg;
  const rawTotalSweatLossL =
    bodyMassLossKg + fluidIntakeMl / 1000 - urineOutputMl / 1000;
  const isOverHydrated = rawTotalSweatLossL <= 0 || bodyMassLossKg < 0;
  const totalSweatLossL = Math.max(0, rawTotalSweatLossL);
  const sweatRateLPerHr = isOverHydrated
    ? 0
    : totalSweatLossL / durationHours;
  const sweatRateMlPerHr = Math.round(sweatRateLPerHr * 1000);
  const sweatRateOzPerHr = round1(sweatRateLPerHr * 1000 * ML_TO_FL_OZ);
  const dehydrationPct = round2((bodyMassLossKg / preWeightKg) * 100);
  const dehydrationTier = classifyDehydrationTier(
    dehydrationPct,
    isOverHydrated,
  );

  const rawFluidMinMlHr = Math.round(
    sweatRateLPerHr * 1000 * FLUID_REPLACEMENT_MIN_RATIO,
  );
  const rawFluidMaxMlHr = Math.round(
    sweatRateLPerHr * 1000 * FLUID_REPLACEMENT_MAX_RATIO,
  );

  const targetFluidMinMlHr = isOverHydrated
    ? 0
    : Math.min(rawFluidMinMlHr, GASTRIC_CAP_MIN_ML_HR);
  const targetFluidMaxMlHr = isOverHydrated
    ? 0
    : Math.min(rawFluidMaxMlHr, GASTRIC_CAP_MAX_ML_HR);
  const hitsGastricCap =
    !isOverHydrated &&
    (rawFluidMinMlHr >= GASTRIC_CAP_MIN_ML_HR ||
      rawFluidMaxMlHr >= GASTRIC_CAP_MAX_ML_HR);

  const per20MinMinMl = Math.round(targetFluidMinMlHr / 3);
  const per20MinMaxMl = Math.round(targetFluidMaxMlHr / 3);

  const sodiumLossMgHr = isOverHydrated
    ? 0
    : Math.round(sweatRateLPerHr * sodiumConcentrationMgL);
  const targetSodiumMinMgHr = isOverHydrated
    ? 0
    : roundToNearest5(sodiumLossMgHr * SODIUM_REPLACEMENT_MIN_RATIO);
  const targetSodiumMaxMgHr = isOverHydrated
    ? 0
    : roundToNearest5(sodiumLossMgHr * SODIUM_REPLACEMENT_MAX_RATIO);

  return {
    preWeightKg,
    postWeightKg,
    durationMinutes,
    durationHours,
    fluidIntakeMl,
    urineOutputMl,
    bodyMassLossKg: round2(bodyMassLossKg),
    bodyMassLossLb: round2(bodyMassLossKg * KG_TO_LB),
    rawTotalSweatLossL: round2(rawTotalSweatLossL),
    totalSweatLossL: round2(totalSweatLossL),
    totalSweatLossOz: round1(totalSweatLossL * 1000 * ML_TO_FL_OZ),
    isOverHydrated,
    sweatRateLPerHr: round2(sweatRateLPerHr),
    sweatRateMlPerHr,
    sweatRateOzPerHr,
    dehydrationPct,
    dehydrationTier,
    targetFluidMinMlHr,
    targetFluidMaxMlHr,
    targetFluidMinOzHr: round1(targetFluidMinMlHr * ML_TO_FL_OZ),
    targetFluidMaxOzHr: round1(targetFluidMaxMlHr * ML_TO_FL_OZ),
    hitsGastricCap,
    per20MinMinMl,
    per20MinMaxMl,
    per20MinMinOz: round1(per20MinMinMl * ML_TO_FL_OZ),
    per20MinMaxOz: round1(per20MinMaxMl * ML_TO_FL_OZ),
    sodiumConcentrationMgL,
    sodiumLossMgHr,
    targetSodiumMinMgHr,
    targetSodiumMaxMgHr,
  };
}

export function serializeSweatRateQuery(state: SweatRateQueryState): string {
  const defaults = createDefaultSweatRateState();
  const params = new URLSearchParams();
  if (state.unitSystem !== defaults.unitSystem) {
    params.set("unit", state.unitSystem);
  }
  if (state.preWeightText !== defaults.preWeightText) {
    params.set("pre", state.preWeightText);
  }
  if (state.postWeightText !== defaults.postWeightText) {
    params.set("post", state.postWeightText);
  }
  if (state.hoursText !== defaults.hoursText) params.set("h", state.hoursText);
  if (state.minutesText !== defaults.minutesText) {
    params.set("m", state.minutesText);
  }
  if (state.fluidIntakeText !== defaults.fluidIntakeText) {
    params.set("fluid", state.fluidIntakeText);
  }
  if (state.urineOutputText !== defaults.urineOutputText) {
    params.set("urine", state.urineOutputText);
  }
  if (state.sodiumPreset !== defaults.sodiumPreset) {
    params.set("na", state.sodiumPreset);
  }
  const serialized = params.toString();
  return serialized ? `?${serialized}` : "";
}

export function parseSweatRateQuery(search: string): SweatRateQueryState {
  const defaults = createDefaultSweatRateState();
  const params = new URLSearchParams(search);

  const unitSystem: SweatUnitSystem =
    params.get("unit") === "imperial" ? "imperial" : "metric";
  const weightBounds =
    unitSystem === "metric"
      ? SWEAT_RATE_LIMITS.weightKg
      : SWEAT_RATE_LIMITS.weightLb;
  const fluidBounds =
    unitSystem === "metric"
      ? SWEAT_RATE_LIMITS.fluidMl
      : SWEAT_RATE_LIMITS.fluidOz;
  const urineBounds =
    unitSystem === "metric"
      ? SWEAT_RATE_LIMITS.urineMl
      : SWEAT_RATE_LIMITS.urineOz;

  const rawPre = params.get("pre");
  const preWeightText =
    rawPre && parseBoundedDecimal(rawPre, weightBounds).ok
      ? rawPre.trim()
      : unitSystem === "imperial"
        ? String(convertSweatWeight(70, "metric", "imperial"))
        : defaults.preWeightText;

  const rawPost = params.get("post");
  const postWeightText =
    rawPost && parseBoundedDecimal(rawPost, weightBounds).ok
      ? rawPost.trim()
      : unitSystem === "imperial"
        ? String(convertSweatWeight(68.8, "metric", "imperial"))
        : defaults.postWeightText;

  const rawHours = params.get("h");
  const hoursText =
    rawHours && parseBoundedInt(rawHours, SWEAT_RATE_LIMITS.hours).ok
      ? rawHours.trim()
      : defaults.hoursText;

  const rawMinutes = params.get("m");
  const minutesText =
    rawMinutes && parseBoundedInt(rawMinutes, SWEAT_RATE_LIMITS.minutes).ok
      ? rawMinutes.trim()
      : defaults.minutesText;

  const rawFluid = params.get("fluid");
  const fluidIntakeText =
    rawFluid && parseBoundedDecimal(rawFluid, fluidBounds).ok
      ? rawFluid.trim()
      : unitSystem === "imperial"
        ? String(convertSweatVolume(300, "metric", "imperial"))
        : defaults.fluidIntakeText;

  const rawUrine = params.get("urine");
  const urineOutputText =
    rawUrine && parseBoundedDecimal(rawUrine, urineBounds).ok
      ? rawUrine.trim()
      : defaults.urineOutputText;

  const rawNa = params.get("na") as SweatSodiumPresetId | null;
  const sodiumPreset: SweatSodiumPresetId = SWEAT_SODIUM_PRESETS.some(
    (preset) => preset.id === rawNa,
  )
    ? (rawNa as SweatSodiumPresetId)
    : defaults.sodiumPreset;

  return {
    unitSystem,
    preWeightText,
    postWeightText,
    hoursText,
    minutesText,
    fluidIntakeText,
    urineOutputText,
    sodiumPreset,
  };
}
