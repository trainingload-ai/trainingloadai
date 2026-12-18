import type { CurveProfileBody } from "@shared/coach-metric-card";

export type PowerProfileDurationKey = "5s" | "1m" | "5m" | "FTP";

export const POWER_PROFILE_DURATION_ORDER: readonly PowerProfileDurationKey[] = [
  "5s",
  "1m",
  "5m",
  "FTP",
] as const;

export const POWER_PROFILE_TIER_KEYS = [
  "worldClass",
  "exceptional",
  "excellent",
  "veryGood",
  "good",
  "moderate",
  "fair",
  "novice",
  "untrained",
] as const;

export type PowerProfileTierKey = (typeof POWER_PROFILE_TIER_KEYS)[number];

export type PowerProfileRiderType =
  | "allRounder"
  | "sprinter"
  | "anaerobic"
  | "climber"
  | "timeTrialist";

export type PowerProfileGenderStandard = "male" | "female";

export type PowerProfileGridRow = Record<PowerProfileDurationKey, number>;

// Authoritative Coggan 9-tier W/kg power profiling standards (Men, World Class -> Untrained).
export const MALE_POWER_PROFILE_GRID: readonly PowerProfileGridRow[] = [
  { "5s": 22.75, "1m": 10.56, "5m": 6.86, FTP: 5.93 },
  { "5s": 20.94, "1m": 9.85, "5m": 6.12, FTP: 5.26 },
  { "5s": 19.12, "1m": 9.15, "5m": 5.48, FTP: 4.69 },
  { "5s": 17.31, "1m": 8.44, "5m": 4.85, FTP: 4.12 },
  { "5s": 15.49, "1m": 7.74, "5m": 4.21, FTP: 3.55 },
  { "5s": 13.68, "1m": 7.03, "5m": 3.58, FTP: 2.98 },
  { "5s": 11.86, "1m": 6.33, "5m": 2.95, FTP: 2.41 },
  { "5s": 10.04, "1m": 5.63, "5m": 2.31, FTP: 1.83 },
  { "5s": 8.23, "1m": 4.92, "5m": 1.68, FTP: 1.26 },
];

// Authoritative Coggan 9-tier W/kg power profiling standards (Women, World Class -> Untrained).
export const FEMALE_POWER_PROFILE_GRID: readonly PowerProfileGridRow[] = [
  { "5s": 17.65, "1m": 8.54, "5m": 5.96, FTP: 5.0 },
  { "5s": 16.33, "1m": 7.99, "5m": 5.37, FTP: 4.51 },
  { "5s": 15.01, "1m": 7.43, "5m": 4.79, FTP: 4.01 },
  { "5s": 13.69, "1m": 6.88, "5m": 4.2, FTP: 3.5 },
  { "5s": 12.37, "1m": 6.32, "5m": 3.62, FTP: 3.0 },
  { "5s": 11.05, "1m": 5.77, "5m": 3.03, FTP: 2.5 },
  { "5s": 9.73, "1m": 5.21, "5m": 2.45, FTP: 1.99 },
  { "5s": 8.4, "1m": 4.65, "5m": 1.87, FTP: 1.49 },
  { "5s": 7.0, "1m": 4.1, "5m": 1.28, FTP: 0.99 },
];

export function resolvePowerProfileGrid(gender?: string | null): {
  grid: readonly PowerProfileGridRow[];
  standard: PowerProfileGenderStandard;
  isDefaultMaleFallback: boolean;
} {
  const normalized =
    typeof gender === "string" ? gender.trim().toLowerCase() : "";
  if (normalized === "female" || normalized === "f") {
    return {
      grid: FEMALE_POWER_PROFILE_GRID,
      standard: "female",
      isDefaultMaleFallback: false,
    };
  }
  if (normalized === "male" || normalized === "m") {
    return {
      grid: MALE_POWER_PROFILE_GRID,
      standard: "male",
      isDefaultMaleFallback: false,
    };
  }
  return {
    grid: MALE_POWER_PROFILE_GRID,
    standard: "male",
    isDefaultMaleFallback: true,
  };
}

function toPositiveFinite(value: unknown): number | null {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : null;
}

/**
 * Resolve 4 canonical Power Profile wattage points (5s, 1m, 5m, FTP) from a power
 * duration curve row and optional athlete profile FTP.
 * FTP follows Coggan convention: max(20m * 0.95, 60m), falling back to profile FTP
 * only when the selected range has power data but lacks 20m/60m efforts.
 */
export function resolvePowerProfileWatts(
  row: Record<string, unknown> | null | undefined,
  profileFtp?: number | null,
): Partial<Record<PowerProfileDurationKey, number>> {
  if (!row) return {};
  const result: Partial<Record<PowerProfileDurationKey, number>> = {};

  const p5s = toPositiveFinite(row["5s"]);
  const p1m = toPositiveFinite(row["1m"]);
  const p5m = toPositiveFinite(row["5m"]);
  const p20m = toPositiveFinite(row["20m"]);
  const p60m = toPositiveFinite(row["60m"]);

  if (p5s != null) result["5s"] = Math.round(p5s);
  if (p1m != null) result["1m"] = Math.round(p1m);
  if (p5m != null) result["5m"] = Math.round(p5m);

  const curveFtp = Math.max(p20m != null ? p20m * 0.95 : 0, p60m ?? 0);
  if (curveFtp > 0) {
    result.FTP = Math.round(curveFtp);
  } else {
    const hasAnyCurveEffort = p5s != null || p1m != null || p5m != null;
    const fallbackFtp = toPositiveFinite(profileFtp);
    if (hasAnyCurveEffort && fallbackFtp != null) {
      result.FTP = Math.round(fallbackFtp);
    }
  }

  return result;
}

export function findPowerProfileCellPositionAndRatio(
  grid: readonly PowerProfileGridRow[],
  value: number,
  key: PowerProfileDurationKey,
): { rowIndex: number | null; ratio: number } {
  if (!Number.isFinite(value) || value <= 0) {
    return { rowIndex: null, ratio: 0 };
  }
  const size = grid.length;
  if (size === 0) return { rowIndex: null, ratio: 0 };

  if (value >= grid[0]![key]) return { rowIndex: 0, ratio: 1 };
  for (let i = 0; i < size - 1; i++) {
    const upper = grid[i]![key];
    const lower = grid[i + 1]![key];
    if (value <= upper && value > lower) {
      const span = Math.max(upper - lower, 1e-6);
      const ratio = (value - lower) / span;
      return { rowIndex: i, ratio: Math.max(0, Math.min(1, ratio)) };
    }
  }

  return {
    rowIndex: size - 1,
    ratio: Math.max(0, Math.min(1, value / grid[size - 1]![key])),
  };
}

/**
 * Continuous tier score in [0, 9] where 0 is top of World Class and 9 is bottom of Untrained.
 */
export function scorePowerProfileValue(
  grid: readonly PowerProfileGridRow[],
  key: PowerProfileDurationKey,
  value: number,
): number | null {
  const pos = findPowerProfileCellPositionAndRatio(grid, value, key);
  if (pos.rowIndex == null) return null;
  return pos.rowIndex + (1 - pos.ratio);
}

/**
 * Classify athlete rider archetype across 5 canonical profiles based on relative
 * tier differences across 5s, 1m, 5m, and FTP.
 */
export function classifyPowerProfileRiderType(args: {
  grid: readonly PowerProfileGridRow[];
  values: Partial<Record<PowerProfileDurationKey, number>>;
}): PowerProfileRiderType | null {
  const v5s = args.values["5s"];
  const v1m = args.values["1m"];
  const v5m = args.values["5m"];
  const vFtp = args.values.FTP;
  if (v5s == null || v1m == null || v5m == null || vFtp == null) {
    return null;
  }

  const s5 = scorePowerProfileValue(args.grid, "5s", v5s);
  const s1 = scorePowerProfileValue(args.grid, "1m", v1m);
  const s5m = scorePowerProfileValue(args.grid, "5m", v5m);
  const sFtp = scorePowerProfileValue(args.grid, "FTP", vFtp);
  if (s5 == null || s1 == null || s5m == null || sFtp == null) {
    return null;
  }

  const scores = [s5, s1, s5m, sFtp];
  const scoreSpan = Math.max(...scores) - Math.min(...scores);
  if (scoreSpan <= 1.0) {
    return "allRounder";
  }

  const meanScore = (s5 + s1 + s5m + sFtp) / 4;
  // Lower score means higher tier; larger positive advantage means strongest relative dimension.
  const adv5s = meanScore - s5;
  const adv1m = meanScore - s1;
  const adv5m = meanScore - s5m;
  const advFtp = meanScore - sFtp;

  const maxAdv = Math.max(adv5s, adv1m, adv5m, advFtp);
  if (adv5s === maxAdv) return "sprinter";
  if (adv1m === maxAdv) return "anaerobic";
  if (adv5m === maxAdv) return "climber";
  return "timeTrialist";
}

export interface PowerProfileDimensionMetric {
  key: PowerProfileDurationKey;
  watts: number | null;
  wkg: number | null;
  tierIndex: number | null;
  tierKey: PowerProfileTierKey | null;
  ratio: number;
  score: number | null;
}

export interface PowerProfileAnalysis {
  standard: PowerProfileGenderStandard;
  isDefaultMaleFallback: boolean;
  grid: readonly PowerProfileGridRow[];
  hasWeight: boolean;
  hasAnyData: boolean;
  dimensions: PowerProfileDimensionMetric[];
  overallTierIndex: number | null;
  overallTierKey: PowerProfileTierKey | null;
  riderType: PowerProfileRiderType | null;
  strongestDimension: PowerProfileDimensionMetric | null;
  weakestDimension: PowerProfileDimensionMetric | null;
}

function finalizePowerProfileAnalysis(args: {
  grid: readonly PowerProfileGridRow[];
  standard: PowerProfileGenderStandard;
  isDefaultMaleFallback: boolean;
  hasWeight: boolean;
  dimensions: PowerProfileDimensionMetric[];
  wkgValues: Partial<Record<PowerProfileDurationKey, number>>;
}): PowerProfileAnalysis {
  const {
    grid,
    standard,
    isDefaultMaleFallback,
    hasWeight,
    dimensions,
    wkgValues,
  } = args;

  const validScores = dimensions
    .map((d) => d.score)
    .filter((s): s is number => s != null && Number.isFinite(s));
  const overallTierIndex =
    validScores.length > 0
      ? Math.max(
          0,
          Math.min(
            POWER_PROFILE_TIER_KEYS.length - 1,
            Math.floor(
              validScores.reduce((sum, s) => sum + s, 0) / validScores.length,
            ),
          ),
        )
      : null;

  const riderType = hasWeight
    ? classifyPowerProfileRiderType({ grid, values: wkgValues })
    : null;

  const scoredDimensions = dimensions.filter(
    (d): d is PowerProfileDimensionMetric & { score: number } =>
      d.score != null && Number.isFinite(d.score),
  );
  // Lower score corresponds to higher Coggan tier.
  let strongestDimension: PowerProfileDimensionMetric | null = null;
  let weakestDimension: PowerProfileDimensionMetric | null = null;
  if (scoredDimensions.length >= 2) {
    const sortedByBest = [...scoredDimensions].sort(
      (a, b) => a.score - b.score,
    );
    strongestDimension = sortedByBest[0] ?? null;
    weakestDimension = sortedByBest[sortedByBest.length - 1] ?? null;
  } else if (scoredDimensions.length === 1) {
    strongestDimension = scoredDimensions[0] ?? null;
  }

  return {
    standard,
    isDefaultMaleFallback,
    grid,
    hasWeight,
    hasAnyData: dimensions.some((d) => d.watts != null || d.wkg != null),
    dimensions,
    overallTierIndex,
    overallTierKey:
      overallTierIndex != null
        ? POWER_PROFILE_TIER_KEYS[overallTierIndex]!
        : null,
    riderType,
    strongestDimension,
    weakestDimension,
  };
}

export function analyzePowerProfile(args: {
  watts: Partial<Record<PowerProfileDurationKey, number>>;
  weightKg?: number | null;
  gender?: string | null;
}): PowerProfileAnalysis {
  const { grid, standard, isDefaultMaleFallback } = resolvePowerProfileGrid(
    args.gender,
  );
  const hasWeight =
    typeof args.weightKg === "number" &&
    Number.isFinite(args.weightKg) &&
    args.weightKg > 0;
  const weight = hasWeight ? args.weightKg! : null;

  const wkgValues: Partial<Record<PowerProfileDurationKey, number>> = {};
  const dimensions: PowerProfileDimensionMetric[] =
    POWER_PROFILE_DURATION_ORDER.map((key) => {
      const watts = toPositiveFinite(args.watts[key]);
      if (watts == null) {
        return {
          key,
          watts: null,
          wkg: null,
          tierIndex: null,
          tierKey: null,
          ratio: 0,
          score: null,
        };
      }
      const rawWkg = weight != null ? watts / weight : null;
      if (rawWkg == null) {
        return {
          key,
          watts: Math.round(watts),
          wkg: null,
          tierIndex: null,
          tierKey: null,
          ratio: 0,
          score: null,
        };
      }
      // Score and classify on the canonical 2-decimal W/kg displayed to the athlete so
      // Overview cards and serialized AI Coach cards always yield identical tier & rider type.
      const wkg = Number(rawWkg.toFixed(2));
      wkgValues[key] = wkg;
      const pos = findPowerProfileCellPositionAndRatio(grid, wkg, key);
      const score = pos.rowIndex != null ? pos.rowIndex + (1 - pos.ratio) : null;
      const tierIndex =
        pos.rowIndex != null
          ? Math.max(
              0,
              Math.min(POWER_PROFILE_TIER_KEYS.length - 1, pos.rowIndex),
            )
          : null;
      return {
        key,
        watts: Math.round(watts),
        wkg,
        tierIndex,
        tierKey: tierIndex != null ? POWER_PROFILE_TIER_KEYS[tierIndex]! : null,
        ratio: pos.ratio,
        score,
      };
    });

  return finalizePowerProfileAnalysis({
    grid,
    standard,
    isDefaultMaleFallback,
    hasWeight,
    dimensions,
    wkgValues,
  });
}

function normalizeProfileDurationKey(
  raw: string,
): PowerProfileDurationKey | null {
  const normalized = raw.trim().toLowerCase().replace(/\s+/g, "");
  if (normalized === "5s" || normalized === "5sec") return "5s";
  if (normalized === "1m" || normalized === "1min" || normalized === "60s") {
    return "1m";
  }
  if (normalized === "5m" || normalized === "5min" || normalized === "300s") {
    return "5m";
  }
  if (
    normalized === "ftp" ||
    normalized === "60m" ||
    normalized === "60min" ||
    normalized === "20m" ||
    normalized === "threshold"
  ) {
    return "FTP";
  }
  return null;
}

function extractNumberWithRegex(
  text: string | undefined,
  pattern: RegExp,
): number | null {
  if (!text) return null;
  const match = text.match(pattern);
  if (!match?.[1]) return null;
  return toPositiveFinite(Number(match[1]));
}

/**
 * Parse a `profile_bars` CoachMetricCard body into the unified Coggan 9-tier
 * PowerProfileAnalysis when the segments carry canonical 5s/1m/5m/FTP W/kg data.
 * Returns null for generic non-power-profile bar payloads so callers can fall back.
 */
export function analyzePowerProfileFromCurveBody(
  body: CurveProfileBody,
  gender?: string | null,
): PowerProfileAnalysis | null {
  if (body.curveVariant !== "profile_bars" || body.segments.length === 0) {
    return null;
  }

  const unitLower = (body.valueUnit || "").trim().toLowerCase();
  const unitIsWkg = unitLower.includes("w/kg");
  const unitIsWatts = unitLower === "w" || unitLower === "watts";

  const wkgByKey: Partial<Record<PowerProfileDurationKey, number>> = {};
  const wattsByKey: Partial<Record<PowerProfileDurationKey, number>> = {};
  let matchedCount = 0;

  for (const seg of body.segments) {
    const key =
      normalizeProfileDurationKey(seg.key) ??
      normalizeProfileDurationKey(seg.label);
    if (!key) continue;
    matchedCount += 1;

    const rawVal = toPositiveFinite(seg.value);
    const is20mKey = seg.key.trim().toLowerCase() === "20m";
    const scale = is20mKey ? 0.95 : 1;

    let wkg: number | null = unitIsWkg && rawVal != null ? rawVal * scale : null;
    let watts: number | null =
      unitIsWatts && rawVal != null ? Math.round(rawVal * scale) : null;

    if (wkg == null) {
      wkg =
        extractNumberWithRegex(seg.displayValue, /(\d+(?:\.\d+)?)\s*w\/kg/i) ??
        extractNumberWithRegex(seg.accessoryText, /(\d+(?:\.\d+)?)\s*w\/kg/i);
    }
    if (watts == null) {
      const parsedWatts =
        extractNumberWithRegex(seg.accessoryText, /(\d+(?:\.\d+)?)\s*w(?![/a-z])/i) ??
        extractNumberWithRegex(seg.subtitle, /(\d+(?:\.\d+)?)\s*w(?![/a-z])/i) ??
        extractNumberWithRegex(seg.displayValue, /(\d+(?:\.\d+)?)\s*w(?![/a-z])/i);
      if (parsedWatts != null) watts = Math.round(parsedWatts);
    }

    if (wkg != null) wkgByKey[key] = Number(wkg.toFixed(2));
    if (watts != null) wattsByKey[key] = watts;
  }

  const hasAnyWkg = Object.keys(wkgByKey).length > 0;
  if (matchedCount < 2 || !hasAnyWkg) {
    return null;
  }

  const inferredGender =
    gender ??
    (body.comparisonLabel && /female|women|女性/i.test(body.comparisonLabel)
      ? "female"
      : null);
  const { grid, standard, isDefaultMaleFallback } =
    resolvePowerProfileGrid(inferredGender);

  const dimensions: PowerProfileDimensionMetric[] =
    POWER_PROFILE_DURATION_ORDER.map((key) => {
      const wkg = wkgByKey[key] ?? null;
      const watts = wattsByKey[key] ?? null;
      if (wkg == null) {
        return {
          key,
          watts,
          wkg: null,
          tierIndex: null,
          tierKey: null,
          ratio: 0,
          score: null,
        };
      }
      const pos = findPowerProfileCellPositionAndRatio(grid, wkg, key);
      const score = pos.rowIndex != null ? pos.rowIndex + (1 - pos.ratio) : null;
      const tierIndex =
        pos.rowIndex != null
          ? Math.max(
              0,
              Math.min(POWER_PROFILE_TIER_KEYS.length - 1, pos.rowIndex),
            )
          : null;
      return {
        key,
        watts,
        wkg: Number(wkg.toFixed(2)),
        tierIndex,
        tierKey: tierIndex != null ? POWER_PROFILE_TIER_KEYS[tierIndex]! : null,
        ratio: pos.ratio,
        score,
      };
    });

  return finalizePowerProfileAnalysis({
    grid,
    standard,
    isDefaultMaleFallback,
    hasWeight: true,
    dimensions,
    wkgValues: wkgByKey,
  });
}
