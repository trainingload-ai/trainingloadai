/**
 * Shared fitness/readiness threshold constants and zone classifiers
 * consumed identically by Web, Mobile, and AI Coach readiness cards (AS08).
 *
 * Boundary convention (inclusive upper bounds):
 * - TSB: < -30 danger | <= -10 optimal | <= 5 neutral | <= 15 fresh | <= 25 peak | > 25 transition
 * - ACWR: < 0.8 low | <= 1.3 optimal | <= 1.5 high | > 1.5 danger
 * - Monotony: < 0.6 low | <= 0.8 moderate | > 0.8 high
 * - Intensity: < 600 low | <= 1000 optimal | > 1000 high
 */

export type TsbZone =
  | "danger"
  | "optimal"
  | "neutral"
  | "fresh"
  | "peak"
  | "transition";

export type ACRatioZone = "low" | "optimal" | "high" | "danger";
export type AcRatioZone = ACRatioZone;
export type PmcDataMaturity = "ESTABLISHED" | "SPARSE" | "ZERO";
export type AcRatioSuppressionReason = "COLD_START_LOW_CTL";
export type MonotonyZone = "none" | "low" | "moderate" | "high";
export type IntensityZone = "none" | "low" | "optimal" | "high";

export const ACWR_MIN_RELIABLE_CTL = 15;
export const PMC_ESTABLISHED_MIN_SCORED_DAYS = 10;

export const TSB_DOMAIN = { min: -40, max: 40 } as const;
export const TSB_THRESHOLDS = {
  dangerMaxExclusive: -30,
  optimalMaxInclusive: -10,
  neutralMaxInclusive: 5,
  freshMaxInclusive: 15,
  peakMaxInclusive: 25,
} as const;

export const AC_RATIO_DOMAIN = { min: 0, max: 2.0 } as const;
export const AC_RATIO_THRESHOLDS = {
  lowMaxExclusive: 0.8,
  optimalMaxInclusive: 1.3,
  highMaxInclusive: 1.5,
} as const;

/**
 * Backend normalizes training monotony to [0, 1] via:
 * monotony = avg(load) / (stddev(load) + avg(load))
 */
export const MONOTONY_DOMAIN = { min: 0, max: 1.0 } as const;
export const MONOTONY_THRESHOLDS = {
  min: 0,
  low: 0.6,
  moderate: 0.8,
  max: 1,
} as const;

export const INTENSITY_DOMAIN = {
  min: 0,
  low: 600,
  optimal: 1000,
  max: 1400,
} as const;

export function classifyTsbZone(value: number | null | undefined): TsbZone {
  if (typeof value !== "number" || !Number.isFinite(value)) return "neutral";
  if (value < TSB_THRESHOLDS.dangerMaxExclusive) return "danger";
  if (value <= TSB_THRESHOLDS.optimalMaxInclusive) return "optimal";
  if (value <= TSB_THRESHOLDS.neutralMaxInclusive) return "neutral";
  if (value <= TSB_THRESHOLDS.freshMaxInclusive) return "fresh";
  if (value <= TSB_THRESHOLDS.peakMaxInclusive) return "peak";
  return "transition";
}

export function classifyAcRatioZone(
  value: number | null | undefined,
): ACRatioZone {
  if (typeof value !== "number" || !Number.isFinite(value)) return "low";
  if (value < AC_RATIO_THRESHOLDS.lowMaxExclusive) return "low";
  if (value <= AC_RATIO_THRESHOLDS.optimalMaxInclusive) return "optimal";
  if (value <= AC_RATIO_THRESHOLDS.highMaxInclusive) return "high";
  return "danger";
}

export function classifyMonotonyZone(
  value: number | null | undefined,
): MonotonyZone {
  if (typeof value !== "number" || !Number.isFinite(value)) return "none";
  if (value < MONOTONY_THRESHOLDS.low) return "low";
  if (value <= MONOTONY_THRESHOLDS.moderate) return "moderate";
  return "high";
}

export function classifyIntensityZone(
  value: number | null | undefined,
): IntensityZone {
  if (typeof value !== "number" || !Number.isFinite(value)) return "none";
  if (value < INTENSITY_DOMAIN.low) return "low";
  if (value <= INTENSITY_DOMAIN.optimal) return "optimal";
  return "high";
}

export function classifyPmcDataMaturity(input: {
  ctl?: number | null;
  scoredDays?: number | null;
}): PmcDataMaturity {
  const ctl =
    typeof input.ctl === "number" && Number.isFinite(input.ctl)
      ? input.ctl
      : 0;
  const scoredDays =
    typeof input.scoredDays === "number" && Number.isFinite(input.scoredDays)
      ? input.scoredDays
      : 0;
  if (
    ctl >= ACWR_MIN_RELIABLE_CTL ||
    scoredDays >= PMC_ESTABLISHED_MIN_SCORED_DAYS
  ) {
    return "ESTABLISHED";
  }
  if (ctl > 0 || scoredDays > 0) {
    return "SPARSE";
  }
  return "ZERO";
}

export function computeReliableAcRatio(input: {
  atl?: number | null;
  ctl?: number | null;
  scoredDays?: number | null;
  dataMaturity?: PmcDataMaturity | null;
}): {
  acRatio: number | null;
  suppressedReason: AcRatioSuppressionReason | null;
  dataMaturity: PmcDataMaturity;
} {
  const atl =
    typeof input.atl === "number" && Number.isFinite(input.atl)
      ? input.atl
      : null;
  const ctl =
    typeof input.ctl === "number" && Number.isFinite(input.ctl)
      ? input.ctl
      : null;
  const dataMaturity =
    input.dataMaturity ??
    classifyPmcDataMaturity({ ctl, scoredDays: input.scoredDays });
  if (atl == null || ctl == null || ctl <= 0) {
    return { acRatio: null, suppressedReason: null, dataMaturity };
  }
  if (dataMaturity !== "ESTABLISHED" || ctl < ACWR_MIN_RELIABLE_CTL) {
    return {
      acRatio: null,
      suppressedReason: "COLD_START_LOW_CTL",
      dataMaturity,
    };
  }
  return {
    acRatio: Math.round((atl / ctl) * 100) / 100,
    suppressedReason: null,
    dataMaturity,
  };
}
