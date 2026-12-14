import { vdotFromRace } from "./vdot-calculator";
import {
  AGE_GRADING_CHART_IMAGE,
  AGE_GRADING_DISTANCES,
  AGE_GRADING_DISTANCE_IDS,
  AGE_GRADING_GENDERS,
  AGE_GRADING_MAX_AGE,
  AGE_GRADING_MAX_TIME_SECONDS,
  AGE_GRADING_MIN_AGE,
  AGE_GRADING_MIN_RECORD_RATIO,
  AGE_GRADING_MODES,
  AGE_GRADING_OG_IMAGE,
  AGE_GRADING_PATH,
  CHART_REFERENCE_LEVEL_PERCENTS,
  QUICK_REFERENCE_AGES,
  WMA_LEVEL_IDS,
  buildQuickAgeReferenceRows,
  buildScoreTierChartRows,
  finishTimeForTargetPercent,
  formatClockDuration,
  getWmaAgeFactor,
  type AgeFactorProfile,
  type AgeGradingDistanceConfig,
  type AgeGradingDistanceId,
  type AgeGradingGender,
  type AgeGradingMode,
  type QuickAgeReferenceRow,
  type QuickReferenceAge,
  type ScoreTierChartRow,
  type WmaLevelId,
} from "./age-grading-data";

export {
  AGE_GRADING_CHART_IMAGE,
  AGE_GRADING_DISTANCES,
  AGE_GRADING_DISTANCE_IDS,
  AGE_GRADING_GENDERS,
  AGE_GRADING_MAX_AGE,
  AGE_GRADING_MAX_TIME_SECONDS,
  AGE_GRADING_MIN_AGE,
  AGE_GRADING_MIN_RECORD_RATIO,
  AGE_GRADING_MODES,
  AGE_GRADING_OG_IMAGE,
  AGE_GRADING_PATH,
  CHART_REFERENCE_LEVEL_PERCENTS,
  QUICK_REFERENCE_AGES,
  WMA_LEVEL_IDS,
  buildQuickAgeReferenceRows,
  buildScoreTierChartRows,
  finishTimeForTargetPercent,
  formatClockDuration,
  getWmaAgeFactor,
  type AgeFactorProfile,
  type AgeGradingDistanceConfig,
  type AgeGradingDistanceId,
  type AgeGradingGender,
  type AgeGradingMode,
  type QuickAgeReferenceRow,
  type QuickReferenceAge,
  type ScoreTierChartRow,
  type WmaLevelId,
};

export type RunnerInputState = {
  gender: AgeGradingGender;
  ageText: string;
  distanceId: AgeGradingDistanceId;
  timeText: string;
};

export type AgeGradingQueryState = {
  mode: AgeGradingMode;
  single: RunnerInputState;
  runnerA: RunnerInputState;
  runnerB: RunnerInputState;
};

export const AGE_GRADING_DEFAULTS: Readonly<AgeGradingQueryState> = {
  mode: "single",
  single: {
    gender: "male",
    ageText: "45",
    distanceId: "5k",
    timeText: "22:00",
  },
  runnerA: {
    gender: "female",
    ageText: "52",
    distanceId: "5k",
    timeText: "25:30",
  },
  runnerB: {
    gender: "male",
    ageText: "28",
    distanceId: "10k",
    timeText: "44:00",
  },
};

export function createDefaultAgeGradingQueryState(): AgeGradingQueryState {
  return {
    mode: AGE_GRADING_DEFAULTS.mode,
    single: { ...AGE_GRADING_DEFAULTS.single },
    runnerA: { ...AGE_GRADING_DEFAULTS.runnerA },
    runnerB: { ...AGE_GRADING_DEFAULTS.runnerB },
  };
}

export function isAgeGradingDistanceId(
  value: string,
): value is AgeGradingDistanceId {
  return (AGE_GRADING_DISTANCE_IDS as readonly string[]).includes(value);
}

export function isAgeGradingGender(value: string): value is AgeGradingGender {
  return value === "male" || value === "female";
}

export function getAgeGradingDistanceConfig(
  distanceId: AgeGradingDistanceId,
): AgeGradingDistanceConfig {
  return AGE_GRADING_DISTANCES[distanceId];
}

export function parseIntegerAge(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d{1,3}$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (
    !Number.isInteger(parsed) ||
    parsed < AGE_GRADING_MIN_AGE ||
    parsed > AGE_GRADING_MAX_AGE
  ) {
    return null;
  }
  return parsed;
}

/**
 * Parse a `MM:SS` (or `M:SS`, `MMM:SS`) or `H:MM:SS` (`HH:MM:SS`) time string
 * into total integer seconds.
 */
export function parseFinishTimeToSeconds(raw: string): number | null {
  const trimmed = raw.trim();
  const hmsMatch = /^(\d{1,2}):([0-5]\d):([0-5]\d)$/.exec(trimmed);
  if (hmsMatch) {
    const hours = Number(hmsMatch[1]);
    const minutes = Number(hmsMatch[2]);
    const seconds = Number(hmsMatch[3]);
    const total = hours * 3600 + minutes * 60 + seconds;
    return total > 0 ? total : null;
  }

  const msMatch = /^(\d{1,3}):([0-5]\d)$/.exec(trimmed);
  if (!msMatch) return null;
  const minutes = Number(msMatch[1]);
  const seconds = Number(msMatch[2]);
  const total = minutes * 60 + seconds;
  return total > 0 ? total : null;
}

export function getMinFinishTimeSeconds(
  distanceId: AgeGradingDistanceId,
  gender: AgeGradingGender,
): number {
  const openStandard =
    AGE_GRADING_DISTANCES[distanceId].openStandardSeconds[gender];
  return Math.floor(openStandard * AGE_GRADING_MIN_RECORD_RATIO) + 1;
}

export function isFinishTimeWithinBounds(
  distanceId: AgeGradingDistanceId,
  gender: AgeGradingGender,
  finishTimeSeconds: number,
): boolean {
  if (!Number.isFinite(finishTimeSeconds)) return false;
  const openStandard =
    AGE_GRADING_DISTANCES[distanceId].openStandardSeconds[gender];
  return (
    finishTimeSeconds > openStandard * AGE_GRADING_MIN_RECORD_RATIO &&
    finishTimeSeconds < AGE_GRADING_MAX_TIME_SECONDS
  );
}

export function classifyWmaLevel(ageGradedPercent: number): WmaLevelId {
  if (ageGradedPercent >= 100) return "world_record";
  if (ageGradedPercent >= 90) return "world_class";
  if (ageGradedPercent >= 80) return "national_class";
  if (ageGradedPercent >= 70) return "regional_class";
  if (ageGradedPercent >= 60) return "local_class";
  return "recreational";
}

export function buildVdotHrefForAgeGrading(
  distanceId: AgeGradingDistanceId,
  finishTimeSeconds: number,
): string {
  const config = AGE_GRADING_DISTANCES[distanceId];
  return `/vdot-calculator?d=${config.distanceMeters}&t=${Math.round(finishTimeSeconds)}&unit=${config.defaultPaceUnit}`;
}

export function buildRacePredictorHrefForAgeGrading(
  distanceId: AgeGradingDistanceId,
  finishTimeSeconds: number,
): string {
  const config = AGE_GRADING_DISTANCES[distanceId];
  const rounded = Math.round(finishTimeSeconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  const hourPart = hours > 0 ? `&h=${hours}` : "";

  if (config.racePredictorPreset === "custom") {
    const distanceValue =
      config.defaultPaceUnit === "mi"
        ? Number(config.distanceMiles.toFixed(2))
        : Number(config.distanceKm.toFixed(2));
    return `/race-time-predictor?mode=race&race=custom&unit=${config.defaultPaceUnit}&d=${distanceValue}${hourPart}&m=${minutes}&s=${seconds}`;
  }

  return `/race-time-predictor?mode=race&race=${config.racePredictorPreset}&unit=${config.defaultPaceUnit}${hourPart}&m=${minutes}&s=${seconds}`;
}

export type AgeGradingResult = {
  distanceId: AgeGradingDistanceId;
  gender: AgeGradingGender;
  age: number;
  finishTimeSeconds: number;
  openStandardSeconds: number;
  ageFactor: number;
  ageStandardSeconds: number;
  ageGradedPercent: number;
  ageGradedEquivalentSeconds: number;
  level: WmaLevelId;
  paceSecPerKm: number;
  paceSecPerMile: number;
  equivalentPaceSecPerKm: number;
  equivalentPaceSecPerMile: number;
  vdot: number | null;
  vdotHref: string;
  racePredictorHref: string;
};

export function calculateAgeGrading(input: {
  distanceId: AgeGradingDistanceId;
  gender: AgeGradingGender;
  age: number;
  finishTimeSeconds: number;
}): AgeGradingResult | null {
  const { distanceId, gender, age, finishTimeSeconds } = input;
  if (
    !Number.isInteger(age) ||
    age < AGE_GRADING_MIN_AGE ||
    age > AGE_GRADING_MAX_AGE ||
    !isFinishTimeWithinBounds(distanceId, gender, finishTimeSeconds)
  ) {
    return null;
  }

  const config = AGE_GRADING_DISTANCES[distanceId];
  const openStandardSeconds = config.openStandardSeconds[gender];
  const ageFactor = getWmaAgeFactor(distanceId, gender, age);
  const ageStandardSeconds = openStandardSeconds / ageFactor;
  const rawPercent = (ageStandardSeconds / finishTimeSeconds) * 100;
  const ageGradedPercent = Number(rawPercent.toFixed(1));
  const ageGradedEquivalentSeconds = Math.round(finishTimeSeconds * ageFactor);
  const level = classifyWmaLevel(ageGradedPercent);
  const vdot = vdotFromRace(config.distanceMeters, finishTimeSeconds);

  return {
    distanceId,
    gender,
    age,
    finishTimeSeconds,
    openStandardSeconds,
    ageFactor,
    ageStandardSeconds,
    ageGradedPercent,
    ageGradedEquivalentSeconds,
    level,
    paceSecPerKm: finishTimeSeconds / config.distanceKm,
    paceSecPerMile: finishTimeSeconds / config.distanceMiles,
    equivalentPaceSecPerKm: ageGradedEquivalentSeconds / config.distanceKm,
    equivalentPaceSecPerMile: ageGradedEquivalentSeconds / config.distanceMiles,
    vdot,
    vdotHref: buildVdotHrefForAgeGrading(distanceId, finishTimeSeconds),
    racePredictorHref: buildRacePredictorHrefForAgeGrading(
      distanceId,
      finishTimeSeconds,
    ),
  };
}

export type RunnerComparisonWinner = "runnerA" | "runnerB" | "tie";

export type RunnerComparisonResult = {
  runnerA: AgeGradingResult;
  runnerB: AgeGradingResult;
  winner: RunnerComparisonWinner;
  percentDifference: number;
};

export function compareTwoRunners(
  runnerA: AgeGradingResult,
  runnerB: AgeGradingResult,
): RunnerComparisonResult {
  const diff = Number(
    (runnerA.ageGradedPercent - runnerB.ageGradedPercent).toFixed(1),
  );
  const winner: RunnerComparisonWinner =
    diff > 0 ? "runnerA" : diff < 0 ? "runnerB" : "tie";

  return {
    runnerA,
    runnerB,
    winner,
    percentDifference: Math.abs(diff),
  };
}

function isValidClockParam(value: string | null): value is string {
  return value != null && parseFinishTimeToSeconds(value) != null;
}

export function parseAgeGradingQuery(search: string): AgeGradingQueryState {
  const next = createDefaultAgeGradingQueryState();
  const params = new URLSearchParams(search);

  const mode = params.get("mode");
  if (mode === "single" || mode === "compare") {
    next.mode = mode;
  }

  const g = params.get("g");
  if (g && isAgeGradingGender(g)) next.single.gender = g;
  const age = params.get("age");
  if (age && parseIntegerAge(age) != null) next.single.ageText = age.trim();
  const d = params.get("d");
  if (d && isAgeGradingDistanceId(d)) next.single.distanceId = d;
  const t = params.get("t");
  if (isValidClockParam(t)) next.single.timeText = t.trim();

  const ga = params.get("ga");
  if (ga && isAgeGradingGender(ga)) next.runnerA.gender = ga;
  const aa = params.get("aa");
  if (aa && parseIntegerAge(aa) != null) next.runnerA.ageText = aa.trim();
  const da = params.get("da");
  if (da && isAgeGradingDistanceId(da)) next.runnerA.distanceId = da;
  const ta = params.get("ta");
  if (isValidClockParam(ta)) next.runnerA.timeText = ta.trim();

  const gb = params.get("gb");
  if (gb && isAgeGradingGender(gb)) next.runnerB.gender = gb;
  const ab = params.get("ab");
  if (ab && parseIntegerAge(ab) != null) next.runnerB.ageText = ab.trim();
  const db = params.get("db");
  if (db && isAgeGradingDistanceId(db)) next.runnerB.distanceId = db;
  const tb = params.get("tb");
  if (isValidClockParam(tb)) next.runnerB.timeText = tb.trim();

  return next;
}

export function serializeAgeGradingQuery(state: AgeGradingQueryState): string {
  const params = new URLSearchParams();
  if (state.mode === "compare") {
    params.set("mode", "compare");
    params.set("ga", state.runnerA.gender);
    if (state.runnerA.ageText.trim())
      params.set("aa", state.runnerA.ageText.trim());
    params.set("da", state.runnerA.distanceId);
    if (state.runnerA.timeText.trim())
      params.set("ta", state.runnerA.timeText.trim());
    params.set("gb", state.runnerB.gender);
    if (state.runnerB.ageText.trim())
      params.set("ab", state.runnerB.ageText.trim());
    params.set("db", state.runnerB.distanceId);
    if (state.runnerB.timeText.trim())
      params.set("tb", state.runnerB.timeText.trim());
    return `?${params.toString()}`;
  }

  const isDefault =
    state.single.gender === AGE_GRADING_DEFAULTS.single.gender &&
    state.single.ageText.trim() === AGE_GRADING_DEFAULTS.single.ageText &&
    state.single.distanceId === AGE_GRADING_DEFAULTS.single.distanceId &&
    state.single.timeText.trim() === AGE_GRADING_DEFAULTS.single.timeText;

  if (isDefault) return "";

  params.set("g", state.single.gender);
  if (state.single.ageText.trim()) params.set("age", state.single.ageText.trim());
  params.set("d", state.single.distanceId);
  if (state.single.timeText.trim()) params.set("t", state.single.timeText.trim());
  return `?${params.toString()}`;
}
