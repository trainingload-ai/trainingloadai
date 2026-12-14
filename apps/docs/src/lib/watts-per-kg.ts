/**
 * Pure cycling power-to-weight (W/kg), Dr. Andrew Coggan 4-duration power
 * profile, Zwift category, and Gain-Watts vs. Lose-Weight calculation engine.
 *
 * Strictly numeric constants, typed identifiers, and pure math functions:
 * zero hardcoded display prose. All UI copy lives in packages/messages/docs/en.json.
 */

export const WATTS_PER_KG_PATH = "/watts-per-kg-calculator" as const;
export const WATTS_PER_KG_CHART_IMAGE =
  "/images/charts/cycling-watts-per-kg-coggan-chart.png" as const;
export const WATTS_PER_KG_OG_IMAGE =
  "/og/watts-per-kg-calculator.png" as const;

/** Exact international avoirdupois pound in kilograms. */
export const KG_PER_LB = 0.45359237;
export const LB_PER_KG = 1 / KG_PER_LB;

export const WKG_GENDERS = ["male", "female"] as const;
export type WkgGender = (typeof WKG_GENDERS)[number];

export const WEIGHT_UNITS = ["kg", "lbs"] as const;
export type WeightUnit = (typeof WEIGHT_UNITS)[number];

export const POWER_DURATIONS = ["5s", "1m", "5m", "ftp"] as const;
export type PowerDuration = (typeof POWER_DURATIONS)[number];

export const COGGAN_TIER_IDS = [
  "world_class",
  "exceptional",
  "excellent",
  "very_good",
  "good",
  "moderate",
  "fair",
  "untrained",
] as const;
export type CogganTierId = (typeof COGGAN_TIER_IDS)[number];

export const ZWIFT_CATEGORY_IDS = ["A", "B", "C", "D"] as const;
export type ZwiftCategoryId = (typeof ZWIFT_CATEGORY_IDS)[number];

export const RIDER_TYPE_IDS = [
  "sprinter",
  "puncheur",
  "all_rounder",
  "climber_tt",
] as const;
export type RiderTypeId = (typeof RIDER_TYPE_IDS)[number];

export const WEIGHT_MIN_KG = 35;
export const WEIGHT_MAX_KG = 160;
/**
 * Pound bounds chosen as the 1-decimal values strictly inside [35, 160] kg
 * so switching kg <-> lbs and clamping never produces an out-of-range value.
 */
export const WEIGHT_MIN_LBS = Math.ceil((WEIGHT_MIN_KG / KG_PER_LB) * 10) / 10; // 77.2
export const WEIGHT_MAX_LBS = Math.floor((WEIGHT_MAX_KG / KG_PER_LB) * 10) / 10; // 352.7

export const POWER_BOUNDS: Readonly<
  Record<PowerDuration, { readonly min: number; readonly max: number }>
> = {
  "5s": { min: 150, max: 2500 },
  "1m": { min: 100, max: 1500 },
  "5m": { min: 80, max: 1000 },
  ftp: { min: 50, max: 700 },
};

export const TARGET_WKG_MIN = 1.0;
export const TARGET_WKG_MAX = 7.5;
export const TARGET_WKG_PRESETS = [3.0, 3.5, 4.0, 4.5, 5.0] as const;

export const DEFAULT_GENDER: WkgGender = "male";
export const DEFAULT_WEIGHT_UNIT: WeightUnit = "kg";
export const DEFAULT_FTP_WATTS = 250;
export const DEFAULT_WEIGHT_KG = 70;
export const DEFAULT_PROFILE_WATTS: Readonly<
  Record<Exclude<PowerDuration, "ftp">, number>
> = {
  "5s": 950,
  "1m": 470,
  "5m": 300,
};

/**
 * Conservative healthy body-weight floor and max recommended single-goal
 * weight-loss percentage for the Gain-Watts vs. Lose-Weight simulator.
 */
export const HEALTHY_WEIGHT_FLOOR_KG: Readonly<Record<WkgGender, number>> = {
  male: 55,
  female: 45,
};
export const MAX_RECOMMENDED_WEIGHT_LOSS_PCT = 10;

export type CogganRangeBand = {
  readonly min: number;
  /** Exclusive upper bound (null for World Class top tier). */
  readonly maxExclusive: number | null;
};

export type CogganTierRow = {
  readonly id: CogganTierId;
  /** Ordinal rank: 0 = untrained, 7 = world_class. */
  readonly rank: number;
  readonly "5s": CogganRangeBand;
  readonly "1m": CogganRangeBand;
  readonly "5m": CogganRangeBand;
  readonly ftp: CogganRangeBand;
};

/**
 * Contiguous Dr. Andrew Coggan 8-tier cycling W/kg power profile tables
 * (ordered top-to-bottom: World Class -> Untrained) with zero gaps between
 * adjacent tiers.
 */
export const COGGAN_POWER_PROFILE: Readonly<
  Record<WkgGender, readonly CogganTierRow[]>
> = {
  male: [
    {
      id: "world_class",
      rank: 7,
      "5s": { min: 23.16, maxExclusive: null },
      "1m": { min: 11.12, maxExclusive: null },
      "5m": { min: 7.25, maxExclusive: null },
      ftp: { min: 6.04, maxExclusive: null },
    },
    {
      id: "exceptional",
      rank: 6,
      "5s": { min: 20.89, maxExclusive: 23.16 },
      "1m": { min: 10.17, maxExclusive: 11.12 },
      "5m": { min: 6.61, maxExclusive: 7.25 },
      ftp: { min: 5.51, maxExclusive: 6.04 },
    },
    {
      id: "excellent",
      rank: 5,
      "5s": { min: 18.63, maxExclusive: 20.89 },
      "1m": { min: 9.22, maxExclusive: 10.17 },
      "5m": { min: 5.97, maxExclusive: 6.61 },
      ftp: { min: 4.98, maxExclusive: 5.51 },
    },
    {
      id: "very_good",
      rank: 4,
      "5s": { min: 16.36, maxExclusive: 18.63 },
      "1m": { min: 8.27, maxExclusive: 9.22 },
      "5m": { min: 5.33, maxExclusive: 5.97 },
      ftp: { min: 4.44, maxExclusive: 4.98 },
    },
    {
      id: "good",
      rank: 3,
      "5s": { min: 14.1, maxExclusive: 16.36 },
      "1m": { min: 7.32, maxExclusive: 8.27 },
      "5m": { min: 4.69, maxExclusive: 5.33 },
      ftp: { min: 3.9, maxExclusive: 4.44 },
    },
    {
      id: "moderate",
      rank: 2,
      "5s": { min: 11.83, maxExclusive: 14.1 },
      "1m": { min: 6.37, maxExclusive: 7.32 },
      "5m": { min: 4.05, maxExclusive: 4.69 },
      ftp: { min: 3.36, maxExclusive: 3.9 },
    },
    {
      id: "fair",
      rank: 1,
      "5s": { min: 9.57, maxExclusive: 11.83 },
      "1m": { min: 5.42, maxExclusive: 6.37 },
      "5m": { min: 3.41, maxExclusive: 4.05 },
      ftp: { min: 2.83, maxExclusive: 3.36 },
    },
    {
      id: "untrained",
      rank: 0,
      "5s": { min: 0, maxExclusive: 9.57 },
      "1m": { min: 0, maxExclusive: 5.42 },
      "5m": { min: 0, maxExclusive: 3.41 },
      ftp: { min: 0, maxExclusive: 2.83 },
    },
  ],
  female: [
    {
      id: "world_class",
      rank: 7,
      "5s": { min: 18.67, maxExclusive: null },
      "1m": { min: 9.01, maxExclusive: null },
      "5m": { min: 6.32, maxExclusive: null },
      ftp: { min: 5.36, maxExclusive: null },
    },
    {
      id: "exceptional",
      rank: 6,
      "5s": { min: 16.88, maxExclusive: 18.67 },
      "1m": { min: 8.22, maxExclusive: 9.01 },
      "5m": { min: 5.74, maxExclusive: 6.32 },
      ftp: { min: 4.87, maxExclusive: 5.36 },
    },
    {
      id: "excellent",
      rank: 5,
      "5s": { min: 15.08, maxExclusive: 16.88 },
      "1m": { min: 7.44, maxExclusive: 8.22 },
      "5m": { min: 5.17, maxExclusive: 5.74 },
      ftp: { min: 4.38, maxExclusive: 4.87 },
    },
    {
      id: "very_good",
      rank: 4,
      "5s": { min: 13.28, maxExclusive: 15.08 },
      "1m": { min: 6.65, maxExclusive: 7.44 },
      "5m": { min: 4.59, maxExclusive: 5.17 },
      ftp: { min: 3.88, maxExclusive: 4.38 },
    },
    {
      id: "good",
      rank: 3,
      "5s": { min: 11.49, maxExclusive: 13.28 },
      "1m": { min: 5.87, maxExclusive: 6.65 },
      "5m": { min: 4.02, maxExclusive: 4.59 },
      ftp: { min: 3.39, maxExclusive: 3.88 },
    },
    {
      id: "moderate",
      rank: 2,
      "5s": { min: 9.69, maxExclusive: 11.49 },
      "1m": { min: 5.08, maxExclusive: 5.87 },
      "5m": { min: 3.44, maxExclusive: 4.02 },
      ftp: { min: 2.89, maxExclusive: 3.39 },
    },
    {
      id: "fair",
      rank: 1,
      "5s": { min: 7.89, maxExclusive: 9.69 },
      "1m": { min: 4.3, maxExclusive: 5.08 },
      "5m": { min: 2.86, maxExclusive: 3.44 },
      ftp: { min: 2.4, maxExclusive: 2.89 },
    },
    {
      id: "untrained",
      rank: 0,
      "5s": { min: 0, maxExclusive: 7.89 },
      "1m": { min: 0, maxExclusive: 4.3 },
      "5m": { min: 0, maxExclusive: 2.86 },
      ftp: { min: 0, maxExclusive: 2.4 },
    },
  ],
};

export type ZwiftCategoryBand = {
  readonly id: ZwiftCategoryId;
  readonly minWkg: number;
  readonly maxExclusiveWkg: number | null;
  readonly minFtpWattsMaleFloor: number;
};

/**
 * Classic Zwift Pace Group W/kg thresholds alongside Category Enforcement
 * open-race FTP watt floor reference values.
 */
export const ZWIFT_CATEGORY_BANDS: readonly ZwiftCategoryBand[] = [
  { id: "A", minWkg: 4.0, maxExclusiveWkg: null, minFtpWattsMaleFloor: 250 },
  { id: "B", minWkg: 3.2, maxExclusiveWkg: 4.0, minFtpWattsMaleFloor: 200 },
  { id: "C", minWkg: 2.5, maxExclusiveWkg: 3.2, minFtpWattsMaleFloor: 150 },
  { id: "D", minWkg: 0, maxExclusiveWkg: 2.5, minFtpWattsMaleFloor: 0 },
];

export function isWkgGender(value: string): value is WkgGender {
  return value === "male" || value === "female";
}

export function isWeightUnit(value: string): value is WeightUnit {
  return value === "kg" || value === "lbs";
}

export function weightLimits(unit: WeightUnit): {
  readonly min: number;
  readonly max: number;
} {
  return unit === "lbs"
    ? { min: WEIGHT_MIN_LBS, max: WEIGHT_MAX_LBS }
    : { min: WEIGHT_MIN_KG, max: WEIGHT_MAX_KG };
}

export function toWeightKg(value: number, unit: WeightUnit): number {
  return unit === "lbs" ? value * KG_PER_LB : value;
}

export function fromWeightKg(kg: number, unit: WeightUnit): number {
  return unit === "lbs" ? kg / KG_PER_LB : kg;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function formatOneDecimal(value: number): string {
  if (!Number.isFinite(value)) return "";
  const rounded = Math.round(value * 10) / 10;
  return String(rounded);
}

/**
 * Convert a typed weight string to the opposite unit, rounding to 1 decimal
 * and clamping within the target unit's valid inclusive limits so valid inputs
 * never break when toggling kg <-> lbs.
 */
export function convertWeightText(
  rawText: string,
  fromUnit: WeightUnit,
  toUnit: WeightUnit,
): string {
  if (fromUnit === toUnit) return rawText;
  const parsed = Number(rawText.trim());
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return rawText;
  }
  const limits = weightLimits(toUnit);
  const converted =
    toUnit === "lbs" ? parsed / KG_PER_LB : parsed * KG_PER_LB;
  const clamped = clamp(Math.round(converted * 10) / 10, limits.min, limits.max);
  return formatOneDecimal(clamped);
}

export function parseBoundedNumber(
  raw: string,
  min: number,
  max: number,
): number | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 10) return null;
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < min || value > max) return null;
  return value;
}

export function parseWeightInput(raw: string, unit: WeightUnit): number | null {
  const limits = weightLimits(unit);
  return parseBoundedNumber(raw, limits.min, limits.max);
}

export function parsePowerInput(
  raw: string,
  duration: PowerDuration,
): number | null {
  const bounds = POWER_BOUNDS[duration];
  return parseBoundedNumber(raw, bounds.min, bounds.max);
}

export function parseTargetWkgInput(raw: string): number | null {
  return parseBoundedNumber(raw, TARGET_WKG_MIN, TARGET_WKG_MAX);
}

export function calculateWattsPerKg(
  watts: number,
  weightKg: number,
): number | null {
  if (!Number.isFinite(watts) || watts <= 0) return null;
  if (!Number.isFinite(weightKg) || weightKg <= 0) return null;
  return watts / weightKg;
}

export function formatCogganRange(band: CogganRangeBand): string {
  if (band.maxExclusive == null) {
    return `≥ ${band.min.toFixed(2)}`;
  }
  if (band.min === 0) {
    return `< ${band.maxExclusive.toFixed(2)}`;
  }
  const displayMax = Math.max(band.min, band.maxExclusive - 0.01);
  return `${band.min.toFixed(2)}–${displayMax.toFixed(2)}`;
}

export function formatZwiftRange(band: ZwiftCategoryBand): string {
  if (band.maxExclusiveWkg == null) {
    return `≥ ${band.minWkg.toFixed(2)}`;
  }
  if (band.minWkg === 0) {
    return `< ${band.maxExclusiveWkg.toFixed(2)}`;
  }
  const displayMax = Math.max(band.minWkg, band.maxExclusiveWkg - 0.01);
  return `${band.minWkg.toFixed(2)}–${displayMax.toFixed(2)}`;
}

/**
 * Classify a W/kg value into one of the 8 contiguous Coggan tiers for a given
 * gender and duration (5s, 1m, 5m, or ftp). Guaranteed zero gaps.
 */
export function classifyCogganTier(
  wkg: number,
  gender: WkgGender,
  duration: PowerDuration = "ftp",
): CogganTierRow {
  const rows = COGGAN_POWER_PROFILE[gender];
  for (const row of rows) {
    const band = row[duration];
    if (
      wkg >= band.min &&
      (band.maxExclusive == null || wkg < band.maxExclusive)
    ) {
      return row;
    }
  }
  return rows[rows.length - 1];
}

/**
 * Return the next higher Coggan tier above `tierId`, or null when already at
 * World Class.
 */
export function getNextCogganTier(
  tierId: CogganTierId,
  gender: WkgGender,
): CogganTierRow | null {
  const rows = COGGAN_POWER_PROFILE[gender];
  const index = rows.findIndex((row) => row.id === tierId);
  if (index <= 0) return null;
  return rows[index - 1];
}

export function classifyZwiftCategory(ftpWkg: number): ZwiftCategoryBand {
  for (const band of ZWIFT_CATEGORY_BANDS) {
    if (
      ftpWkg >= band.minWkg &&
      (band.maxExclusiveWkg == null || ftpWkg < band.maxExclusiveWkg)
    ) {
      return band;
    }
  }
  return ZWIFT_CATEGORY_BANDS[ZWIFT_CATEGORY_BANDS.length - 1];
}

export type WeightFloorWarning = "below_floor" | "large_drop" | "already_met" | null;

export type ImprovementSimulation = {
  readonly currentWkg: number;
  readonly targetWkg: number;
  readonly wattsNeeded: number;
  readonly targetWatts: number;
  readonly weightToLoseKg: number;
  readonly weightToLoseLbs: number;
  readonly targetWeightKg: number;
  readonly targetWeightLbs: number;
  readonly weightLossPercent: number;
  readonly healthyFloorKg: number;
  readonly healthyFloorLbs: number;
  readonly warning: WeightFloorWarning;
};

/**
 * Simulate Gain-Watts vs. Lose-Weight pathways to reach `targetWkg`.
 * Flags unsafe target weights that drop below the healthy floor or require
 * >10% body-weight reduction.
 */
export function simulateWkgImprovement(input: {
  readonly ftpWatts: number;
  readonly weightKg: number;
  readonly gender: WkgGender;
  readonly targetWkg: number;
}): ImprovementSimulation {
  const currentWkg = input.ftpWatts / input.weightKg;
  const targetWkg = input.targetWkg;
  const wattsNeeded = Math.max(0, targetWkg * input.weightKg - input.ftpWatts);
  const targetWatts = input.ftpWatts + wattsNeeded;
  const weightToLoseKg = Math.max(
    0,
    input.weightKg - input.ftpWatts / targetWkg,
  );
  const weightToLoseLbs = weightToLoseKg / KG_PER_LB;
  const targetWeightKg = Math.max(0, input.weightKg - weightToLoseKg);
  const targetWeightLbs = targetWeightKg / KG_PER_LB;
  const weightLossPercent =
    input.weightKg > 0 ? (weightToLoseKg / input.weightKg) * 100 : 0;
  const healthyFloorKg = HEALTHY_WEIGHT_FLOOR_KG[input.gender];
  const healthyFloorLbs = healthyFloorKg / KG_PER_LB;

  let warning: WeightFloorWarning = null;
  if (currentWkg >= targetWkg - 1e-9) {
    warning = "already_met";
  } else if (targetWeightKg < healthyFloorKg) {
    warning = "below_floor";
  } else if (weightLossPercent > MAX_RECOMMENDED_WEIGHT_LOSS_PCT) {
    warning = "large_drop";
  }

  return {
    currentWkg,
    targetWkg,
    wattsNeeded,
    targetWatts,
    weightToLoseKg,
    weightToLoseLbs,
    targetWeightKg,
    targetWeightLbs,
    weightLossPercent,
    healthyFloorKg,
    healthyFloorLbs,
    warning,
  };
}

export type DurationProfileMetric = {
  readonly duration: PowerDuration;
  readonly watts: number;
  readonly wkg: number;
  readonly tier: CogganTierRow;
  /** Continuous tier score on a 0..8 scale for cross-duration comparison. */
  readonly continuousScore: number;
};

export type PowerProfileResult = {
  readonly metrics: readonly DurationProfileMetric[];
  readonly riderType: RiderTypeId;
  readonly strongestDuration: PowerDuration;
  readonly limiterDuration: PowerDuration;
};

function continuousTierScore(
  wkg: number,
  gender: WkgGender,
  duration: PowerDuration,
): number {
  const rows = COGGAN_POWER_PROFILE[gender];
  const matched = classifyCogganTier(wkg, gender, duration);
  const band = matched[duration];

  if (matched.rank === 0) {
    const ceiling = band.maxExclusive ?? 1;
    return clamp(wkg / ceiling, 0, 0.999);
  }
  if (band.maxExclusive == null) {
    const previous = rows[1][duration];
    const step = Math.max(0.01, band.min - previous.min);
    return 7 + clamp((wkg - band.min) / step, 0, 1);
  }
  const span = Math.max(0.01, band.maxExclusive - band.min);
  return matched.rank + clamp((wkg - band.min) / span, 0, 0.999);
}

/**
 * Evaluate a 4-duration power profile (5s / 1m / 5m / FTP) against Coggan
 * benchmarks and classify the rider's phenotype.
 */
export function evaluatePowerProfile(input: {
  readonly gender: WkgGender;
  readonly weightKg: number;
  readonly watts: Readonly<Record<PowerDuration, number>>;
}): PowerProfileResult {
  const metrics: DurationProfileMetric[] = POWER_DURATIONS.map((duration) => {
    const watts = input.watts[duration];
    const wkg = watts / input.weightKg;
    const tier = classifyCogganTier(wkg, input.gender, duration);
    const continuousScore = continuousTierScore(wkg, input.gender, duration);
    return { duration, watts, wkg, tier, continuousScore };
  });

  const byDuration = Object.fromEntries(
    metrics.map((item) => [item.duration, item.continuousScore]),
  ) as Record<PowerDuration, number>;

  let strongest = metrics[0];
  let limiter = metrics[0];
  for (const item of metrics) {
    if (item.continuousScore > strongest.continuousScore) strongest = item;
    if (item.continuousScore < limiter.continuousScore) limiter = item;
  }

  const spread = strongest.continuousScore - limiter.continuousScore;
  const maxMiddle = Math.max(byDuration["1m"], byDuration["5m"]);

  let riderType: RiderTypeId = "all_rounder";
  if (spread >= 0.75) {
    if (
      byDuration["5s"] >= maxMiddle &&
      byDuration["5s"] >= byDuration.ftp &&
      byDuration["5s"] - byDuration.ftp >= 0.5
    ) {
      riderType = "sprinter";
    } else if (
      maxMiddle >= byDuration["5s"] &&
      maxMiddle >= byDuration.ftp &&
      maxMiddle - byDuration.ftp >= 0.45
    ) {
      riderType = "puncheur";
    } else if (
      byDuration.ftp >= byDuration["5s"] &&
      byDuration.ftp >= byDuration["1m"]
    ) {
      riderType = "climber_tt";
    } else if (strongest.duration === "5s") {
      riderType = "sprinter";
    } else if (strongest.duration === "ftp") {
      riderType = "climber_tt";
    } else {
      riderType = "puncheur";
    }
  }

  return {
    metrics,
    riderType,
    strongestDuration: strongest.duration,
    limiterDuration: limiter.duration,
  };
}

export type WattsPerKgQueryState = {
  readonly gender: WkgGender;
  readonly weightUnit: WeightUnit;
  readonly ftpText: string;
  readonly weightText: string;
  /** Empty string means automatic "next Coggan tier" target. */
  readonly targetWkgText: string;
  readonly profileExpanded: boolean;
  readonly p5sText: string;
  readonly p1mText: string;
  readonly p5mText: string;
};

export function createDefaultWattsPerKgState(): WattsPerKgQueryState {
  return {
    gender: DEFAULT_GENDER,
    weightUnit: DEFAULT_WEIGHT_UNIT,
    ftpText: String(DEFAULT_FTP_WATTS),
    weightText: String(DEFAULT_WEIGHT_KG),
    targetWkgText: "",
    profileExpanded: false,
    p5sText: String(DEFAULT_PROFILE_WATTS["5s"]),
    p1mText: String(DEFAULT_PROFILE_WATTS["1m"]),
    p5mText: String(DEFAULT_PROFILE_WATTS["5m"]),
  };
}

function readShortNumericToken(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 8) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  return trimmed;
}

export function parseWattsPerKgQuery(search: string): WattsPerKgQueryState {
  const defaults = createDefaultWattsPerKgState();
  const raw = search.startsWith("?") ? search.slice(1) : search;
  if (!raw) return defaults;
  const params = new URLSearchParams(raw);

  const gParam = params.get("g")?.trim().toLowerCase() ?? "";
  const gender: WkgGender = isWkgGender(gParam) ? gParam : defaults.gender;

  const uParam = params.get("u")?.trim().toLowerCase() ?? "";
  const weightUnit: WeightUnit = isWeightUnit(uParam)
    ? uParam
    : defaults.weightUnit;

  const ftpText = readShortNumericToken(params.get("ftp")) ?? defaults.ftpText;
  const defaultWeightForUnit =
    weightUnit === "lbs"
      ? convertWeightText(defaults.weightText, "kg", "lbs")
      : defaults.weightText;
  const weightText =
    readShortNumericToken(params.get("w")) ?? defaultWeightForUnit;

  const targetWkgText =
    readShortNumericToken(params.get("target")) ?? defaults.targetWkgText;
  const profileExpanded = params.get("profile") === "1";
  const p5sText = readShortNumericToken(params.get("p5s")) ?? defaults.p5sText;
  const p1mText = readShortNumericToken(params.get("p1m")) ?? defaults.p1mText;
  const p5mText = readShortNumericToken(params.get("p5m")) ?? defaults.p5mText;

  return {
    gender,
    weightUnit,
    ftpText,
    weightText,
    targetWkgText,
    profileExpanded,
    p5sText,
    p1mText,
    p5mText,
  };
}

/**
 * Serialize calculator state into URL query string.
 * Returns "" on untouched defaults so the canonical URL stays clean.
 */
export function serializeWattsPerKgQuery(state: WattsPerKgQueryState): string {
  const defaults = createDefaultWattsPerKgState();
  const isDefault =
    state.gender === defaults.gender &&
    state.weightUnit === defaults.weightUnit &&
    state.ftpText.trim() === defaults.ftpText &&
    state.weightText.trim() === defaults.weightText &&
    state.targetWkgText.trim() === defaults.targetWkgText &&
    !state.profileExpanded;

  if (isDefault) return "";

  const params = new URLSearchParams();
  if (state.gender !== defaults.gender) params.set("g", state.gender);
  if (state.ftpText.trim()) params.set("ftp", state.ftpText.trim());
  if (state.weightText.trim()) params.set("w", state.weightText.trim());
  if (state.weightUnit !== defaults.weightUnit) {
    params.set("u", state.weightUnit);
  }
  if (state.targetWkgText.trim()) {
    params.set("target", state.targetWkgText.trim());
  }
  if (state.profileExpanded) {
    params.set("profile", "1");
    if (state.p5sText.trim()) params.set("p5s", state.p5sText.trim());
    if (state.p1mText.trim()) params.set("p1m", state.p1mText.trim());
    if (state.p5mText.trim()) params.set("p5m", state.p5mText.trim());
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}
