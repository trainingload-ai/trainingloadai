import { clamp } from "@/lib/utils";
export {
  AC_RATIO_DOMAIN,
  AC_RATIO_THRESHOLDS,
  INTENSITY_DOMAIN,
  MONOTONY_DOMAIN,
  MONOTONY_THRESHOLDS,
  TSB_DOMAIN,
  TSB_THRESHOLDS,
  classifyAcRatioZone,
  classifyIntensityZone,
  classifyMonotonyZone,
  classifyTsbZone,
  type ACRatioZone,
  type IntensityZone,
  type MonotonyZone,
  type TsbZone,
} from "@shared/fitness-thresholds";

export function toTrackPercent(value: number, min: number, max: number): number {
  if (!Number.isFinite(value) || max <= min) return 0;
  return clamp(((value - min) / (max - min)) * 100, 0, 100);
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
