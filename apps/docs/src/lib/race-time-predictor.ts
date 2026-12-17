import {
  VDOT_MAX,
  VDOT_MIN,
  computeVdotForDistanceTime,
  formatRaceDuration,
  isSupportedVdot,
  predictTimeForVdot,
} from "@shared/vdot";
import {
  KM_PER_MILE,
  RACE_DISTANCES_KM,
  formatPaceClock,
  isValidDistanceKm,
  isValidPaceSecPerKm,
  kmToDistance,
  pacePartsToSeconds,
  paceToSecPerKm,
  parsePositiveNumber,
  raceDistanceKm,
  secPerKmToPace,
  solveTimeSec,
  timePartsToSeconds,
  type DistanceUnit,
  type PaceUnit,
  type RacePreset,
} from "./running-pace";
import {
  estimateThresholdWindow,
  type ThresholdRecord,
} from "./threshold-records";
import { trainingPaceBands, type PaceBand } from "./vdot-calculator";
import { PACE_BAND_PATH } from "./pace-band-link";

export const PREDICT_RACE_KEYS = ["5k", "10k", "half", "marathon"] as const;

export type PredictRaceKey = (typeof PREDICT_RACE_KEYS)[number];

export const ENDURANCE_TIERS = ["light", "standard", "high"] as const;

export type EnduranceTier = (typeof ENDURANCE_TIERS)[number];

export const CORE_TRAINING_ZONES = ["E", "M", "T", "I"] as const;

export type CoreTrainingZoneKey = (typeof CORE_TRAINING_ZONES)[number];

export const RACE_PREDICTOR_UNIT_STORAGE_KEY = "tl_race_predictor_unit";

type EnduranceCalibrationConfig = {
  /** Riegel-style durability exponent for this weekly-volume tier. */
  exponent: number;
  /** Weight assigned to the fatigue-calibrated projection vs. pure VDOT. */
  riegelWeight: number;
  /** Base fractional faster bound per distance-doubling step. */
  idealSpread: number;
  /** Base fractional slower bound per distance-doubling step. */
  conservativeSpread: number;
};

const ENDURANCE_CALIBRATION: Record<EnduranceTier, EnduranceCalibrationConfig> = {
  light: {
    exponent: 1.125,
    riegelWeight: 0.7,
    idealSpread: 0.016,
    conservativeSpread: 0.028,
  },
  standard: {
    exponent: 1.07,
    riegelWeight: 0.5,
    idealSpread: 0.015,
    conservativeSpread: 0.022,
  },
  high: {
    exponent: 1.048,
    riegelWeight: 0.5,
    idealSpread: 0.012,
    conservativeSpread: 0.018,
  },
};

export type QuickRacePresetId = "half_145" | "tenk_50" | "fivek_22";

export type QuickRacePreset = {
  id: QuickRacePresetId;
  preset: RacePreset;
  hours: string;
  minutes: string;
  seconds: string;
};

export const QUICK_RACE_PRESETS: readonly QuickRacePreset[] = [
  { id: "half_145", preset: "half", hours: "1", minutes: "45", seconds: "00" },
  { id: "tenk_50", preset: "10k", hours: "", minutes: "50", seconds: "00" },
  { id: "fivek_22", preset: "5k", hours: "", minutes: "22", seconds: "00" },
] as const;

/** Daniels' published table steps by 0.1 VDOT. Round the score once, then look up. */
export function roundVdot(value: number) {
  return Math.round(value * 10) / 10;
}

export type PredictionRange = {
  idealSec: number;
  expectedSec: number;
  conservativeSec: number;
};

export type PredictedRaceRow = {
  key: PredictRaceKey | "custom";
  distanceKm: number;
  timeSec: number | null;
  paceSecPerKm: number | null;
  range: PredictionRange | null;
  isSource: boolean;
};

export type RaceTimePrediction = {
  /** Unrounded score from `computeVdotForDistanceTime`. Display rounds once. */
  vdot: number | null;
  vdotSupported: boolean;
  endurance: EnduranceTier | null;
  sourceDistanceKm: number;
  sourceTimeSec: number;
  rows: PredictedRaceRow[];
};

function sameDistance(a: number, b: number) {
  return Math.abs(a - b) < 0.0005;
}

function calibratePredictedTime(
  sourceDistanceKm: number,
  sourceTimeSec: number,
  targetDistanceKm: number,
  vdotTimeSec: number,
  tier: EnduranceTier,
): PredictionRange {
  const cfg = ENDURANCE_CALIBRATION[tier];
  const riegelSec =
    sourceTimeSec * (targetDistanceKm / sourceDistanceKm) ** cfg.exponent;
  const expectedSec =
    (1 - cfg.riegelWeight) * vdotTimeSec + cfg.riegelWeight * riegelSec;
  const logGap = Math.abs(Math.log(targetDistanceKm / sourceDistanceKm));
  const gapFactor = Math.min(2.4, Math.max(0.5, logGap / Math.log(2)));
  const marathonFactor =
    targetDistanceKm >= 30 && targetDistanceKm > sourceDistanceKm ? 1.2 : 1.0;
  const idealSec = expectedSec * (1 - cfg.idealSpread * gapFactor);
  const conservativeSec =
    expectedSec * (1 + cfg.conservativeSpread * gapFactor * marathonFactor);

  return {
    idealSec,
    expectedSec,
    conservativeSec,
  };
}

export function sourceTimeFromPace(
  distanceKm: number,
  paceSecPerKm: number,
): number | null {
  if (!Number.isFinite(distanceKm) || !Number.isFinite(paceSecPerKm)) return null;
  if (!isValidPaceSecPerKm(paceSecPerKm)) return null;
  return solveTimeSec(distanceKm, paceSecPerKm);
}

/**
 * Predict finish times across 5K, 10K, Half, Marathon (and an optional custom target).
 * When `endurance` is omitted, returns pure Daniels VDOT equivalents for callers
 * such as education tables and the VDOT calculator.
 */
export function predictRaceTimes(input: {
  distanceKm: number;
  timeSec: number;
  customDistanceKm?: number | null;
  endurance?: EnduranceTier;
}): RaceTimePrediction | null {
  if (
    !isValidDistanceKm(input.distanceKm) ||
    !Number.isFinite(input.timeSec) ||
    input.timeSec <= 0
  ) {
    return null;
  }

  const rawVdot = computeVdotForDistanceTime(
    input.distanceKm * 1000,
    input.timeSec,
  );
  const vdot = rawVdot != null && Number.isFinite(rawVdot) ? rawVdot : null;
  const tableVdot = vdot == null ? null : roundVdot(vdot);
  const vdotSupported = tableVdot != null && isSupportedVdot(tableVdot);
  const endurance = input.endurance ?? null;

  const targets: Array<{ key: PredictedRaceRow["key"]; distanceKm: number }> = [
    { key: "5k", distanceKm: RACE_DISTANCES_KM["5k"] },
    { key: "10k", distanceKm: RACE_DISTANCES_KM["10k"] },
    { key: "half", distanceKm: RACE_DISTANCES_KM.half },
    { key: "marathon", distanceKm: RACE_DISTANCES_KM.marathon },
  ];

  if (
    input.customDistanceKm != null &&
    isValidDistanceKm(input.customDistanceKm) &&
    !targets.some((row) => sameDistance(row.distanceKm, input.customDistanceKm!))
  ) {
    targets.push({ key: "custom", distanceKm: input.customDistanceKm });
  }

  const rows = targets.map((target) => {
    const isSource = sameDistance(target.distanceKm, input.distanceKm);
    const predicted = vdotSupported
      ? predictTimeForVdot(target.distanceKm * 1000, tableVdot)
      : null;
    const pureVdotSec =
      predicted != null && Number.isFinite(predicted) && predicted > 0
        ? predicted
        : null;

    if (pureVdotSec == null) {
      return {
        key: target.key,
        distanceKm: target.distanceKm,
        timeSec: null,
        paceSecPerKm: null,
        range: null,
        isSource,
      };
    }

    if (endurance == null) {
      return {
        key: target.key,
        distanceKm: target.distanceKm,
        timeSec: pureVdotSec,
        paceSecPerKm: pureVdotSec / target.distanceKm,
        range: null,
        isSource,
      };
    }

    if (isSource) {
      return {
        key: target.key,
        distanceKm: target.distanceKm,
        timeSec: input.timeSec,
        paceSecPerKm: input.timeSec / target.distanceKm,
        range: null,
        isSource: true,
      };
    }

    const range = calibratePredictedTime(
      input.distanceKm,
      input.timeSec,
      target.distanceKm,
      pureVdotSec,
      endurance,
    );
    return {
      key: target.key,
      distanceKm: target.distanceKm,
      timeSec: range.expectedSec,
      paceSecPerKm: range.expectedSec / target.distanceKm,
      range,
      isSource: false,
    };
  });

  return {
    vdot,
    vdotSupported,
    endurance,
    sourceDistanceKm: input.distanceKm,
    sourceTimeSec: input.timeSec,
    rows,
  };
}

/** Four core Daniels training pace bands (E, M, T, I) for the Scorecard preview. */
export function predictTrainingPaces(
  vdot: number | null,
  unit: DistanceUnit = "km",
): PaceBand[] | null {
  if (vdot == null || !Number.isFinite(vdot)) return null;
  const bands = trainingPaceBands(vdot, unit);
  if (!bands) return null;
  const allowed = new Set<string>(CORE_TRAINING_ZONES);
  return bands.filter((band) => allowed.has(band.zone));
}

/** Source row keeps the typed time. Other rows stay float until display. */
export function displayedRaceTimeSec(
  row: PredictedRaceRow,
  sourceTimeSec: number | null,
) {
  if (row.isSource && sourceTimeSec != null && sourceTimeSec > 0) {
    return sourceTimeSec;
  }
  return row.timeSec;
}

export function displayedRacePaceSecPerKm(
  row: PredictedRaceRow,
  source: { sourceTimeSec: number; sourceDistanceKm: number } | null,
) {
  if (row.isSource && source && source.sourceDistanceKm > 0) {
    return source.sourceTimeSec / source.sourceDistanceKm;
  }
  return row.paceSecPerKm;
}

/** One rounding, at display. */
export function formatPredictedClock(totalSeconds: number) {
  return formatRaceDuration(totalSeconds);
}

export { VDOT_MAX, VDOT_MIN };

export type DistanceGap = "close" | "step" | "large";

export type RaceTimeShareState = {
  mode: "race" | "pace";
  preset: RacePreset | "custom";
  unit: DistanceUnit;
  endurance: EnduranceTier;
  hours: string;
  minutes: string;
  seconds: string;
  paceMinutes: string;
  paceSeconds: string;
  paceUnit: PaceUnit;
  distance: string;
  target: string;
  example: boolean;
};

export const EMPTY_RACE_TIME_SHARE: RaceTimeShareState = {
  mode: "race",
  preset: "10k",
  unit: "km",
  endurance: "standard",
  hours: "",
  minutes: "",
  seconds: "",
  paceMinutes: "",
  paceSeconds: "",
  paceUnit: "min_per_km",
  distance: "",
  target: "",
  example: false,
};

/** Realistic instant default shown on mount (10K · 50:00, standard volume) for zero empty state. */
export const DEFAULT_RACE_TIME_SHARE: RaceTimeShareState = {
  ...EMPTY_RACE_TIME_SHARE,
  preset: "10k",
  minutes: "50",
  seconds: "00",
  endurance: "standard",
  example: false,
};

/** Legacy explicit example (`example=1`). */
export const EXAMPLE_RACE_TIME_SHARE: RaceTimeShareState = {
  ...DEFAULT_RACE_TIME_SHARE,
  example: true,
};

const SHARE_KEYS = [
  "mode",
  "race",
  "unit",
  "endurance",
  "h",
  "m",
  "s",
  "pm",
  "ps",
  "pu",
  "d",
  "target",
  "example",
] as const;

const FIELD_MAX = 32;
const QUERY_MAX = 400;

function searchParams(search: string) {
  const raw = search.startsWith("?") ? search.slice(1) : search;
  return new URLSearchParams(raw);
}

function clipField(value: string) {
  return value.trim().slice(0, FIELD_MAX);
}

/**
 * Ratio of the longer distance to the shorter one.
 * `>= 3` large, `>= 1.8` step, otherwise close. Non-positive inputs are close.
 */
export function distanceGap(sourceKm: number, targetKm: number): DistanceGap {
  if (!(sourceKm > 0) || !(targetKm > 0) || !Number.isFinite(sourceKm) || !Number.isFinite(targetKm)) {
    return "close";
  }
  const ratio = Math.max(sourceKm, targetKm) / Math.min(sourceKm, targetKm);
  if (ratio >= 3) return "large";
  if (ratio >= 1.8) return "step";
  return "close";
}

export function highlightedRaceKey(
  rows: PredictedRaceRow[],
): PredictedRaceRow["key"] {
  if (rows.some((row) => row.key === "custom")) return "custom";
  return "marathon";
}

export function distanceKmFromInput(text: string, unit: DistanceUnit) {
  const value = parsePositiveNumber(text);
  if (value == null) return null;
  const km = unit === "mi" ? value * KM_PER_MILE : value;
  return isValidDistanceKm(km) ? km : null;
}

export function formatDistanceInput(km: number, unit: DistanceUnit) {
  const value = kmToDistance(km, unit);
  return String(Number(value.toFixed(6)));
}

export function convertDistanceInput(
  text: string,
  from: DistanceUnit,
  to: DistanceUnit,
) {
  if (from === to) return text;
  const km = distanceKmFromInput(text, from);
  if (km == null) return text;
  return formatDistanceInput(km, to);
}

export function convertPaceInput(
  minutes: string,
  seconds: string,
  from: PaceUnit,
  to: PaceUnit,
) {
  if (from === to) return { minutes, seconds };
  const perUnit = pacePartsToSeconds({
    minutes: Number(minutes || 0),
    seconds: Number(seconds || 0),
  });
  if (perUnit == null) return { minutes, seconds };
  const perKm = paceToSecPerKm(perUnit, from);
  const next = secPerKmToPace(perKm, to);
  let wholeMinutes = Math.floor(next / 60);
  let remainder = Number((next - wholeMinutes * 60).toFixed(3));
  if (remainder >= 60) {
    wholeMinutes += 1;
    remainder = 0;
  }
  return {
    minutes: String(wholeMinutes),
    seconds: String(remainder),
  };
}

/** Convert distance + total seconds into pace parts (minutes, zero-padded seconds) for inline editing. */
export function pacePartsFromDistanceTime(
  distanceKm: number,
  timeSec: number,
  unit: DistanceUnit,
): { minutes: string; seconds: string } | null {
  if (
    !Number.isFinite(distanceKm) ||
    distanceKm <= 0 ||
    !Number.isFinite(timeSec) ||
    timeSec <= 0
  ) {
    return null;
  }
  const perKm = timeSec / distanceKm;
  const perUnit = unit === "mi" ? perKm * KM_PER_MILE : perKm;
  const rounded = Math.round(perUnit);
  const wholeMinutes = Math.floor(rounded / 60);
  const remainder = rounded % 60;
  return {
    minutes: String(wholeMinutes),
    seconds: String(remainder).padStart(2, "0"),
  };
}

/** Convert inline pace parts in the active distance unit into finish-time clock parts. */
export function timePartsFromPace(
  distanceKm: number,
  paceMinutes: string,
  paceSeconds: string,
  unit: DistanceUnit,
): { hours: string; minutes: string; seconds: string } | null {
  const paceUnit: PaceUnit = unit === "mi" ? "min_per_mi" : "min_per_km";
  const perUnit = pacePartsToSeconds({
    minutes: Number(paceMinutes || 0),
    seconds: Number(paceSeconds || 0),
  });
  if (perUnit == null) return null;
  const perKm = paceToSecPerKm(perUnit, paceUnit);
  const totalSec = sourceTimeFromPace(distanceKm, perKm);
  if (totalSec == null) return null;
  const rounded = Math.round(totalSec);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  return {
    hours: hours > 0 ? String(hours) : "",
    minutes: hours > 0 ? String(minutes).padStart(2, "0") : String(minutes),
    seconds: String(seconds).padStart(2, "0"),
  };
}

export function presetForDistanceKm(distanceKm: number): RacePreset | null {
  for (const key of PREDICT_RACE_KEYS) {
    if (sameDistance(raceDistanceKm(key), distanceKm)) return key;
  }
  return null;
}

export function sourceDistanceKm(state: RaceTimeShareState) {
  if (state.preset !== "custom") return raceDistanceKm(state.preset);
  return distanceKmFromInput(state.distance, state.unit);
}

export function predictFromShare(
  state: RaceTimeShareState,
): RaceTimePrediction | null {
  const distanceKm = sourceDistanceKm(state);
  if (distanceKm == null) return null;
  const timeSec =
    state.mode === "race"
      ? timePartsToSeconds({
          hours: Number(state.hours || 0),
          minutes: Number(state.minutes || 0),
          seconds: Number(state.seconds || 0),
        })
      : sourceTimeFromPace(
          distanceKm,
          paceToSecPerKm(
            pacePartsToSeconds({
              minutes: Number(state.paceMinutes || 0),
              seconds: Number(state.paceSeconds || 0),
            }) ?? Number.NaN,
            state.paceUnit,
          ),
        );
  if (timeSec == null) return null;
  return predictRaceTimes({
    distanceKm,
    timeSec,
    customDistanceKm: state.target.trim()
      ? distanceKmFromInput(state.target, state.unit)
      : null,
    endurance: state.endurance,
  });
}

export function clockPartsFromSeconds(total: number) {
  if (!Number.isFinite(total) || total <= 0) {
    return { hours: "", minutes: "", seconds: "" };
  }
  const rounded = Math.round(total);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  return {
    hours: hours > 0 ? String(hours) : "",
    minutes: hours > 0 ? String(minutes).padStart(2, "0") : String(minutes),
    seconds: String(seconds).padStart(2, "0"),
  };
}

/** Pure adapter: convert a detected activity file window into predictor share state. */
export function applyActivityWindowToShare(
  current: RaceTimeShareState,
  window: RaceActivityWindow,
): RaceTimeShareState {
  const parts = clockPartsFromSeconds(window.timeSec);
  const preset = presetForDistanceKm(window.distanceKm);
  return {
    ...current,
    mode: "race",
    example: false,
    preset: preset ?? "custom",
    distance:
      preset == null
        ? formatDistanceInput(window.distanceKm, current.unit)
        : current.distance,
    hours: parts.hours,
    minutes: parts.minutes,
    seconds: parts.seconds,
  };
}

/**
 * Build an English-only `/pace-band-generator` link with the shared cross-tool contract:
 * `/pace-band-generator?distance=<slug>&time=<seconds>&unit=<km|mi>`.
 * Always omits locale prefix because `/pace-band-generator` is an English-only route.
 */
export function buildPaceBandHref(input: {
  key: PredictedRaceRow["key"];
  distanceKm: number;
  timeSec: number | null;
  unit: DistanceUnit;
}): string | null {
  if (
    input.timeSec == null ||
    !Number.isFinite(input.timeSec) ||
    input.timeSec <= 0
  ) {
    return null;
  }
  const distanceSlug =
    input.key === "custom"
      ? String(Number(input.distanceKm.toFixed(3)))
      : input.key;
  const params = new URLSearchParams({
    distance: distanceSlug,
    time: String(Math.round(input.timeSec)),
    unit: input.unit,
  });
  return `${PACE_BAND_PATH}?${params.toString()}`;
}

/** Build a clean plain-text summary suitable for LINE, X, or running club chat. */
export function formatPredictionSummary(input: {
  title: string;
  sourceLabel: string;
  tierLabel: string;
  vdotLabel: string;
  vdot: number | null;
  unit: DistanceUnit;
  unitPaceSuffix: string;
  rangeLabel: string;
  rows: Array<{
    label: string;
    timeSec: number | null;
    paceSecPerKm: number | null;
    range: PredictionRange | null;
    isSource: boolean;
    sourceMark: string;
  }>;
}): string {
  const lines: string[] = [
    `${input.title} — ${input.sourceLabel}`,
    `${input.tierLabel}${input.vdot != null ? ` · ${input.vdotLabel} ${roundVdot(input.vdot).toFixed(1)}` : ""}`,
    "",
  ];

  for (const row of input.rows) {
    if (row.timeSec == null || row.paceSecPerKm == null) continue;
    const paceSec =
      input.unit === "mi" ? row.paceSecPerKm * KM_PER_MILE : row.paceSecPerKm;
    const timeText = formatPredictedClock(row.timeSec);
    const paceText = `${formatPaceClock(paceSec)}${input.unitPaceSuffix}`;
    if (row.isSource) {
      lines.push(`${row.label}: ${timeText} (${paceText}) [${row.sourceMark}]`);
    } else if (row.range) {
      lines.push(
        `${row.label}: ${timeText} (${paceText}) · ${input.rangeLabel}: ${formatPredictedClock(row.range.idealSec)}–${formatPredictedClock(row.range.conservativeSec)}`,
      );
    } else {
      lines.push(`${row.label}: ${timeText} (${paceText})`);
    }
  }

  lines.push("", "trainingload.ai");
  return lines.join("\n");
}

const unitStorageListeners = new Set<() => void>();

export function subscribeStoredDistanceUnit(onStoreChange: () => void) {
  unitStorageListeners.add(onStoreChange);
  if (typeof window === "undefined") {
    return () => {
      unitStorageListeners.delete(onStoreChange);
    };
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key === RACE_PREDICTOR_UNIT_STORAGE_KEY) {
      onStoreChange();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    unitStorageListeners.delete(onStoreChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function readStoredDistanceUnit(): DistanceUnit | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(RACE_PREDICTOR_UNIT_STORAGE_KEY);
    return raw === "km" || raw === "mi" ? raw : null;
  } catch {
    return null;
  }
}

export function writeStoredDistanceUnit(unit: DistanceUnit) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(RACE_PREDICTOR_UNIT_STORAGE_KEY, unit);
  } catch {
    // Ignore storage errors in private browsing or restricted contexts.
  }
  for (const listener of unitStorageListeners) {
    listener();
  }
}

type ShareParamSource = Record<string, string | string[] | undefined>;

function firstParam(value: string | string[] | undefined) {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (!text || text.length > FIELD_MAX) return null;
  return text;
}

function paramsRecord(search: string): ShareParamSource {
  const params = searchParams(search);
  const record: ShareParamSource = {};
  for (const key of SHARE_KEYS) {
    const value = params.get(key);
    if (value != null) record[key] = value;
  }
  return record;
}

export function hasRaceTimeShareParams(params: ShareParamSource): boolean {
  return SHARE_KEYS.some((key) => firstParam(params[key]) != null);
}

export function readRaceTimeInputs(
  params: ShareParamSource,
): RaceTimeShareState {
  const present = SHARE_KEYS.filter((key) => firstParam(params[key]) != null);
  if (present.length === 0) return { ...DEFAULT_RACE_TIME_SHARE };
  const total = present.reduce(
    (sum, key) => sum + (firstParam(params[key])?.length ?? 0),
    0,
  );
  if (total > QUERY_MAX) return { ...DEFAULT_RACE_TIME_SHARE };

  const next: RaceTimeShareState = { ...EMPTY_RACE_TIME_SHARE };
  const mode = firstParam(params.mode);
  if (mode === "race" || mode === "pace") next.mode = mode;

  const race = firstParam(params.race);
  if (
    race === "5k" ||
    race === "10k" ||
    race === "half" ||
    race === "marathon" ||
    race === "custom"
  ) {
    next.preset = race;
  }

  const unit = firstParam(params.unit);
  if (unit === "km" || unit === "mi") next.unit = unit;

  const endurance = firstParam(params.endurance);
  if (
    endurance === "light" ||
    endurance === "standard" ||
    endurance === "high"
  ) {
    next.endurance = endurance;
  }

  const hours = firstParam(params.h);
  const minutes = firstParam(params.m);
  const seconds = firstParam(params.s);
  if (hours != null) next.hours = clipField(hours);
  if (minutes != null) next.minutes = clipField(minutes);
  if (seconds != null) next.seconds = clipField(seconds);

  const paceMinutes = firstParam(params.pm);
  const paceSeconds = firstParam(params.ps);
  if (paceMinutes != null) next.paceMinutes = clipField(paceMinutes);
  if (paceSeconds != null) next.paceSeconds = clipField(paceSeconds);

  const paceUnit = firstParam(params.pu);
  if (paceUnit === "mi" || paceUnit === "min_per_mi") next.paceUnit = "min_per_mi";
  if (paceUnit === "km" || paceUnit === "min_per_km") next.paceUnit = "min_per_km";

  const distance = firstParam(params.d);
  const target = firstParam(params.target);
  if (distance != null) next.distance = clipField(distance);
  if (target != null) next.target = clipField(target);

  if (firstParam(params.example) === "1") next.example = true;

  const hasAnyTimeOrPace =
    next.hours !== "" ||
    next.minutes !== "" ||
    next.seconds !== "" ||
    next.paceMinutes !== "" ||
    next.paceSeconds !== "";

  if (!hasAnyTimeOrPace) {
    if (next.example) {
      return {
        ...EXAMPLE_RACE_TIME_SHARE,
        unit: next.unit,
        preset: next.preset,
        endurance: next.endurance,
      };
    }
    return {
      ...DEFAULT_RACE_TIME_SHARE,
      unit: next.unit,
      preset: next.preset,
      endurance: next.endurance,
      distance: next.distance,
      target: next.target,
    };
  }

  // If a legacy share link used mode=pace, keep its exact pace values while also
  // syncing H:MM:SS when valid so the streamlined single-mode UI displays it cleanly.
  if (next.mode === "pace") {
    const distanceKm = sourceDistanceKm(next);
    const perUnit = pacePartsToSeconds({
      minutes: Number(next.paceMinutes || 0),
      seconds: Number(next.paceSeconds || 0),
    });
    if (distanceKm != null && perUnit != null) {
      const totalSec = sourceTimeFromPace(
        distanceKm,
        paceToSecPerKm(perUnit, next.paceUnit),
      );
      if (totalSec != null) {
        const parts = clockPartsFromSeconds(totalSec);
        next.hours = parts.hours;
        next.minutes = parts.minutes;
        next.seconds = parts.seconds;
      }
    }
  }

  return next;
}

export function parseRaceTimeQuery(search: string): RaceTimeShareState {
  return readRaceTimeInputs(paramsRecord(search));
}

export function buildRaceTimeSearch(
  currentSearch: string,
  state: RaceTimeShareState,
): string {
  const params = searchParams(currentSearch);
  for (const key of SHARE_KEYS) params.delete(key);

  const active = state.example || predictFromShare(state) != null;
  if (!active) {
    const query = params.toString();
    return query ? `?${query}` : "";
  }

  const setOrDelete = (key: string, value: string) => {
    const trimmed = value.trim();
    if (trimmed) params.set(key, trimmed);
    else params.delete(key);
  };

  if (state.example) params.set("example", "1");
  params.set("mode", state.mode);
  params.set("race", state.preset);
  params.set("unit", state.unit);
  params.set("endurance", state.endurance);
  setOrDelete("h", state.hours);
  setOrDelete("m", state.minutes);
  setOrDelete("s", state.seconds);
  setOrDelete("pm", state.paceMinutes);
  setOrDelete("ps", state.paceSeconds);
  if (state.mode === "pace" || state.paceMinutes.trim() || state.paceSeconds.trim()) {
    params.set("pu", state.paceUnit === "min_per_mi" ? "mi" : "km");
  }
  if (state.preset === "custom") setOrDelete("d", state.distance);
  setOrDelete("target", state.target);

  const query = params.toString();
  return query ? `?${query}` : "";
}

export const RACE_WINDOW_TARGETS = [
  { key: "1500", meters: 1500 },
  { key: "3k", meters: 3000 },
  { key: "5k", meters: 5000 },
  { key: "10k", meters: 10000 },
  { key: "half", meters: 21097.5 },
  { key: "marathon", meters: 42195 },
] as const;

export type RaceWindowKey = (typeof RACE_WINDOW_TARGETS)[number]["key"] | "activity";

export type RaceActivityWindow = {
  key: RaceWindowKey;
  startSeconds: number;
  endSeconds: number;
  distanceKm: number;
  timeSec: number;
  vdot: number | null;
};

const MIN_RACE_METERS = 1500;
const MAX_RACE_METERS = 42195;

function distanceSamples(records: ThresholdRecord[]) {
  return records.filter(
    (record) =>
      record.distance != null &&
      Number.isFinite(record.distance) &&
      record.distance >= 0 &&
      Number.isFinite(record.seconds),
  );
}

/** A race window must stay continuous. Gaps over 10 s and distance rollbacks are not filled. */
function spansCleanDistance(
  records: ThresholdRecord[],
  startSeconds: number,
  endSeconds: number,
) {
  const samples = distanceSamples(records).filter(
    (record) =>
      record.seconds >= startSeconds - 1e-6 &&
      record.seconds <= endSeconds + 1e-6,
  );
  if (samples.length < 2 || endSeconds <= startSeconds) return false;
  let covered = 0;
  for (let index = 1; index < samples.length; index += 1) {
    const gap = samples[index].seconds - samples[index - 1].seconds;
    const previous = samples[index - 1].distance ?? 0;
    const next = samples[index].distance ?? 0;
    if (gap <= 0) continue;
    if (gap > 10 || next + 1e-6 < previous) return false;
    covered += gap;
  }
  return covered >= (endSeconds - startSeconds) * 0.95;
}

function windowFromRange(
  records: ThresholdRecord[],
  key: RaceWindowKey,
  startSeconds: number,
  endSeconds: number,
): RaceActivityWindow | null {
  if (!spansCleanDistance(records, startSeconds, endSeconds)) return null;
  const estimate = estimateThresholdWindow(
    records,
    "RACE",
    startSeconds,
    endSeconds,
  );
  if (
    !estimate?.distanceKm ||
    estimate.distanceKm * 1000 < MIN_RACE_METERS - 1 ||
    estimate.distanceKm * 1000 > MAX_RACE_METERS + 1
  ) {
    return null;
  }
  const rawVdot = computeVdotForDistanceTime(
    estimate.distanceKm * 1000,
    estimate.seconds,
  );
  return {
    key,
    startSeconds: estimate.startSeconds,
    endSeconds: estimate.endSeconds,
    distanceKm: estimate.distanceKm,
    timeSec: estimate.seconds,
    vdot: rawVdot != null && Number.isFinite(rawVdot) ? rawVdot : null,
  };
}

/**
 * Fastest continuous window of `meters` inside the activity.
 * A gap over 10 seconds or a distance rollback rejects that window.
 * An easy effort lowers VDOT; it is still returned. There is no effort correction.
 */
export function fastestRaceWindow(
  records: ThresholdRecord[],
  meters: number,
  key: RaceWindowKey,
): RaceActivityWindow | null {
  if (!(meters >= MIN_RACE_METERS) || meters > MAX_RACE_METERS) return null;
  const samples = distanceSamples(records);
  let best: RaceActivityWindow | null = null;
  let end = 1;
  for (let start = 0; start < samples.length - 1; start += 1) {
    const origin = samples[start];
    if (!origin || origin.distance == null) continue;
    if (end <= start) end = start + 1;
    let blockedAt = -1;
    while (end < samples.length) {
      const previous = samples[end - 1];
      const next = samples[end];
      if (!previous || !next || previous.distance == null || next.distance == null) {
        blockedAt = end;
        break;
      }
      const gap = next.seconds - previous.seconds;
      if (gap > 10 || next.distance + 1e-6 < previous.distance) {
        blockedAt = end;
        break;
      }
      if (next.distance - origin.distance >= meters) break;
      end += 1;
    }
    if (blockedAt >= 0) {
      start = blockedAt - 1;
      end = blockedAt + 1;
      continue;
    }
    if (end >= samples.length) break;
    const previous = samples[end - 1];
    const next = samples[end];
    if (!previous || !next || previous.distance == null || next.distance == null) break;
    const span = next.distance - previous.distance;
    const ratio =
      span === 0 ? 1 : (origin.distance + meters - previous.distance) / span;
    const endSeconds = previous.seconds + ratio * (next.seconds - previous.seconds);
    const duration = endSeconds - origin.seconds;
    if (!(duration > 0) || (best && duration >= best.timeSec - 1e-6)) continue;
    const window = windowFromRange(records, key, origin.seconds, endSeconds);
    if (window && (!best || window.timeSec < best.timeSec)) best = window;
  }
  return best;
}

function wholeActivityWindow(records: ThresholdRecord[]) {
  const samples = distanceSamples(records);
  const first = samples[0];
  const last = samples.at(-1);
  if (!first || !last) return null;
  return windowFromRange(records, "activity", first.seconds, last.seconds);
}

/** Standard distances that fit, plus the whole activity when it is 1500 m–marathon. */
export function listRaceWindows(records: ThresholdRecord[]): RaceActivityWindow[] {
  const windows = RACE_WINDOW_TARGETS.flatMap((target) => {
    const window = fastestRaceWindow(records, target.meters, target.key);
    return window ? [window] : [];
  });
  const activity = wholeActivityWindow(records);
  if (
    activity &&
    !windows.some(
      (window) =>
        Math.abs(window.startSeconds - activity.startSeconds) < 1 &&
        Math.abs(window.endSeconds - activity.endSeconds) < 1,
    )
  ) {
    windows.push(activity);
  }
  return windows;
}

/** Manual window. Same 1500 m–marathon and gap rules as the automatic search. */
export function raceWindowBetween(
  records: ThresholdRecord[],
  startSeconds: number,
  endSeconds: number,
) {
  return windowFromRange(records, "activity", startSeconds, endSeconds);
}

/** Highest VDOT among the windows. Ties keep the earlier list entry. */
export function bestRaceWindow(records: ThresholdRecord[]) {
  let best: RaceActivityWindow | null = null;
  for (const window of listRaceWindows(records)) {
    if (window.vdot == null) continue;
    const score = best?.vdot;
    if (score == null || window.vdot > score) best = window;
  }
  return best;
}
