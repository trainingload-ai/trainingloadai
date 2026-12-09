import { clamp } from "@/lib/utils";

export type TsbZone =
  | "danger"
  | "optimal"
  | "neutral"
  | "fresh"
  | "peak"
  | "transition";

export type ACRatioZone = "low" | "optimal" | "high" | "danger";
export type MonotonyZone = "none" | "low" | "moderate" | "high";
export type IntensityZone = "none" | "low" | "optimal" | "high";

export const TSB_DOMAIN = { min: -40, max: 40 } as const;
export const AC_RATIO_DOMAIN = { min: 0, max: 2.0 } as const;
/**
 * Backend normalizes training monotony to [0, 1] via:
 * monotony = avg(load) / (stddev(load) + avg(load))
 */
export const MONOTONY_DOMAIN = { min: 0, max: 1.0 } as const;
export const INTENSITY_DOMAIN = { min: 0, max: 1400 } as const;

export function toTrackPercent(value: number, min: number, max: number): number {
  if (!Number.isFinite(value) || max <= min) return 0;
  return clamp(((value - min) / (max - min)) * 100, 0, 100);
}

export function classifyTsbZone(value: number | undefined): TsbZone {
  if (value === undefined || !Number.isFinite(value)) return "neutral";
  if (value < -30) return "danger";
  if (value <= -10) return "optimal";
  if (value <= 5) return "neutral";
  if (value <= 15) return "fresh";
  if (value <= 25) return "peak";
  return "transition";
}

export function classifyAcRatioZone(
  value: number | undefined,
): ACRatioZone {
  if (value === undefined || !Number.isFinite(value)) return "low";
  if (value < 0.8) return "low";
  if (value <= 1.3) return "optimal";
  if (value <= 1.5) return "high";
  return "danger";
}

export function classifyMonotonyZone(
  value: number | undefined,
): MonotonyZone {
  if (value === undefined || !Number.isFinite(value)) return "none";
  if (value < 0.6) return "low";
  if (value <= 0.8) return "moderate";
  return "high";
}

export function classifyIntensityZone(
  value: number | undefined,
): IntensityZone {
  if (value === undefined || !Number.isFinite(value)) return "none";
  if (value < 600) return "low";
  if (value <= 1000) return "optimal";
  return "high";
}

export function getVo2MaxDomain(thresholds: {
  fair: number;
  good: number;
  veryGood: number;
  excellent: number;
}): { min: number; max: number } {
  const min = Math.max(20, Math.floor((thresholds.fair - 8) / 5) * 5);
  const max = Math.max(60, Math.ceil((thresholds.excellent + 10) / 5) * 5);
  return { min, max };
}

export function extractRecentPmcTrend(
  series: Array<{ fitness?: number; fatigue?: number }> | undefined,
  field: "fitness" | "fatigue",
): { points: number[]; delta7d: number | null } {
  if (!series || series.length === 0) {
    return { points: [], delta7d: null };
  }
  const recent = series
    .slice(-14)
    .map((item) => item[field])
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));

  if (recent.length === 0) {
    return { points: [], delta7d: null };
  }

  const latest = recent[recent.length - 1];
  const sevenDaysBackIndex = Math.max(0, recent.length - 8);
  const delta7d =
    recent.length >= 2
      ? Number((latest - recent[sevenDaysBackIndex]).toFixed(1))
      : null;

  return { points: recent, delta7d };
}

/**
 * Strip trailing parenthetical numeric range from i18n status labels when the
 * range gauge already renders explicit tick marks underneath.
 */
export function stripStatusRangeSuffix(label: string): string {
  return label.replace(/\s*[（(][^()（）]*[)）]\s*$/, "").trim() || label;
}
