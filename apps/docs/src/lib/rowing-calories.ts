export const ROWING_CALORIE_PATH = "/rowing-calorie-calculator";
export const ROWING_CALORIE_OG_IMAGE = "/og/rowing-calorie-calculator.png";

export const KG_TO_LB_DIVISOR = 0.45359237;
export const CONCEPT2_PACE_FACTOR = 2.8;
export const CONCEPT2_BASE_CAL_PER_HR = 300;
export const CONCEPT2_WATTS_TO_CAL_PER_HR = 3.4416;
export const CONCEPT2_WEIGHT_SLOPE_PER_LB = 1.714;
export const CONCEPT2_REFERENCE_WEIGHT_LB = 175;

export type RowingInputMode = "split" | "watts" | "monitor";
export type RowingWeightUnit = "kg" | "lb";

export const ROWING_QUICK_DURATION_MINUTES = [15, 20, 30, 45, 60] as const;

export const ROWING_REFERENCE_SPLITS_SEC = [
  105, // 1:45.0
  120, // 2:00.0
  125, // 2:05.0
  135, // 2:15.0
  150, // 2:30.0
  165, // 2:45.0
  180, // 3:00.0
] as const;

export const ROWING_DEFAULTS = {
  mode: "split" as RowingInputMode,
  splitText: "2:05.0",
  wattsText: "179.2",
  monitorCalPerHrText: "917",
  durationText: "30:00",
  weightUnit: "kg" as RowingWeightUnit,
  weightKgText: "70",
  weightLbText: "154",
} as const;

export const ROWING_LIMITS = {
  splitSec: { min: 45, max: 600 },
  watts: { min: 1, max: 2500 },
  monitorCalPerHr: { min: 50, max: 10000 },
  durationSec: { min: 10, max: 43200 },
  weightKg: { min: 25, max: 250 },
  weightLb: { min: 55, max: 551 },
} as const;

export type RowingValidationErrorCode =
  | "empty"
  | "invalid_format"
  | "invalid_seconds"
  | "non_positive"
  | "out_of_range";

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: RowingValidationErrorCode };

export function parseRowingSplitSeconds(raw: string): ParseResult<number> {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, code: "empty" };

  const match = /^(-?\d+):(\d{1,2}(?:\.\d+)?)$/.exec(trimmed);
  if (!match) return { ok: false, code: "invalid_format" };

  const mins = Number(match[1]);
  const secs = Number(match[2]);
  if (!Number.isFinite(mins) || !Number.isFinite(secs)) {
    return { ok: false, code: "invalid_format" };
  }
  if (mins < 0 || secs < 0) return { ok: false, code: "non_positive" };
  if (secs >= 60) return { ok: false, code: "invalid_seconds" };

  const total = mins * 60 + secs;
  if (total <= 0) return { ok: false, code: "non_positive" };
  if (
    total < ROWING_LIMITS.splitSec.min ||
    total > ROWING_LIMITS.splitSec.max
  ) {
    return { ok: false, code: "out_of_range" };
  }
  return { ok: true, value: total };
}

export function parseRowingDurationSeconds(raw: string): ParseResult<number> {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, code: "empty" };

  if (trimmed.includes(":")) {
    const parts = trimmed.split(":");
    if (parts.length !== 2 && parts.length !== 3) {
      return { ok: false, code: "invalid_format" };
    }
    if (parts.some((part) => !/^-?\d+$/.test(part.trim()))) {
      return { ok: false, code: "invalid_format" };
    }
    const nums = parts.map((part) => Number(part.trim()));
    if (nums.some((n) => !Number.isFinite(n))) {
      return { ok: false, code: "invalid_format" };
    }
    if (nums.some((n) => n < 0)) {
      return { ok: false, code: "non_positive" };
    }

    let total = 0;
    if (nums.length === 2) {
      const [mins, secs] = nums;
      if (secs >= 60) return { ok: false, code: "invalid_seconds" };
      total = mins * 60 + secs;
    } else {
      const [hours, mins, secs] = nums;
      if (mins >= 60 || secs >= 60) {
        return { ok: false, code: "invalid_seconds" };
      }
      total = hours * 3600 + mins * 60 + secs;
    }

    if (total <= 0) return { ok: false, code: "non_positive" };
    if (
      total < ROWING_LIMITS.durationSec.min ||
      total > ROWING_LIMITS.durationSec.max
    ) {
      return { ok: false, code: "out_of_range" };
    }
    return { ok: true, value: total };
  }

  if (!/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    return { ok: false, code: "invalid_format" };
  }
  const minutes = Number(trimmed);
  if (!Number.isFinite(minutes)) return { ok: false, code: "invalid_format" };
  if (minutes <= 0) return { ok: false, code: "non_positive" };
  const total = minutes * 60;
  if (
    total < ROWING_LIMITS.durationSec.min ||
    total > ROWING_LIMITS.durationSec.max
  ) {
    return { ok: false, code: "out_of_range" };
  }
  return { ok: true, value: total };
}

export function parseRowingPositiveNumber(
  raw: string,
  limits: { min: number; max: number },
): ParseResult<number> {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, code: "empty" };
  if (!/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    return { ok: false, code: "invalid_format" };
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return { ok: false, code: "invalid_format" };
  if (value <= 0) return { ok: false, code: "non_positive" };
  if (value < limits.min || value > limits.max) {
    return { ok: false, code: "out_of_range" };
  }
  return { ok: true, value };
}

export function splitSecondsToWatts(splitSecPer500m: number): number {
  const paceSecondsPerMeter = splitSecPer500m / 500;
  return CONCEPT2_PACE_FACTOR / Math.pow(paceSecondsPerMeter, 3);
}

export function wattsToSplitSeconds(watts: number): number | null {
  if (!Number.isFinite(watts) || watts <= 0) return null;
  return 500 * Math.cbrt(CONCEPT2_PACE_FACTOR / watts);
}

export function wattsToMonitorCalPerHr(watts: number): number {
  return CONCEPT2_BASE_CAL_PER_HR + CONCEPT2_WATTS_TO_CAL_PER_HR * watts;
}

export function monitorCalPerHrToWatts(calPerHr: number): number {
  return Math.max(
    0,
    (calPerHr - CONCEPT2_BASE_CAL_PER_HR) / CONCEPT2_WATTS_TO_CAL_PER_HR,
  );
}

export function weightToLb(weight: number, unit: RowingWeightUnit): number {
  return unit === "kg" ? weight / KG_TO_LB_DIVISOR : weight;
}

export function convertWeightValue(
  weight: number,
  fromUnit: RowingWeightUnit,
  toUnit: RowingWeightUnit,
): number {
  if (fromUnit === toUnit) return weight;
  if (toUnit === "lb") {
    return Math.round((weight / KG_TO_LB_DIVISOR) * 10) / 10;
  }
  return Math.round(weight * KG_TO_LB_DIVISOR * 10) / 10;
}

export function formatRowingSplit(seconds: number): string {
  const safe = Math.max(0, seconds);
  const roundedTenths = Math.round(safe * 10);
  const totalWholeSeconds = Math.floor(roundedTenths / 10);
  const tenths = roundedTenths % 10;
  const mins = Math.floor(totalWholeSeconds / 60);
  const secs = totalWholeSeconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}.${tenths}`;
}

export function formatRowingSplitShort(seconds: number): string {
  const rounded = Math.round(Math.max(0, seconds));
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function formatRowingDuration(seconds: number): string {
  const rounded = Math.round(Math.max(0, seconds));
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export type RowingCalculationInput =
  | {
      mode: "split";
      splitSecPer500m: number;
      durationSec: number;
      weight?: number | null;
      weightUnit?: RowingWeightUnit;
    }
  | {
      mode: "watts";
      avgWatts: number;
      durationSec: number;
      weight?: number | null;
      weightUnit?: RowingWeightUnit;
    }
  | {
      mode: "monitor";
      monitorCalPerHr: number;
      durationSec: number;
      weight?: number | null;
      weightUnit?: RowingWeightUnit;
    };

export type RowingCalculationResult = {
  mode: RowingInputMode;
  durationSec: number;
  avgWatts: number;
  equivalentSplitSec: number | null;
  monitorCalPerHr: number;
  monitorKcal: number;
  weightLb: number | null;
  personalCalPerHr: number | null;
  personalKcal: number | null;
  diffKcal: number | null;
};

export function calculateRowingCalories(
  input: RowingCalculationInput,
): RowingCalculationResult | null {
  if (
    !Number.isFinite(input.durationSec) ||
    input.durationSec <= 0 ||
    input.durationSec < ROWING_LIMITS.durationSec.min ||
    input.durationSec > ROWING_LIMITS.durationSec.max
  ) {
    return null;
  }

  let avgWatts: number;
  let monitorCalPerHr: number;
  let equivalentSplitSec: number | null;

  if (input.mode === "split") {
    if (
      !Number.isFinite(input.splitSecPer500m) ||
      input.splitSecPer500m < ROWING_LIMITS.splitSec.min ||
      input.splitSecPer500m > ROWING_LIMITS.splitSec.max
    ) {
      return null;
    }
    avgWatts = splitSecondsToWatts(input.splitSecPer500m);
    monitorCalPerHr = wattsToMonitorCalPerHr(avgWatts);
    equivalentSplitSec = input.splitSecPer500m;
  } else if (input.mode === "watts") {
    if (
      !Number.isFinite(input.avgWatts) ||
      input.avgWatts < ROWING_LIMITS.watts.min ||
      input.avgWatts > ROWING_LIMITS.watts.max
    ) {
      return null;
    }
    avgWatts = input.avgWatts;
    monitorCalPerHr = wattsToMonitorCalPerHr(avgWatts);
    equivalentSplitSec = wattsToSplitSeconds(avgWatts);
  } else {
    if (
      !Number.isFinite(input.monitorCalPerHr) ||
      input.monitorCalPerHr < ROWING_LIMITS.monitorCalPerHr.min ||
      input.monitorCalPerHr > ROWING_LIMITS.monitorCalPerHr.max
    ) {
      return null;
    }
    // Use entered Concept2 monitor Cal/hr directly — NEVER add +300 again.
    monitorCalPerHr = input.monitorCalPerHr;
    avgWatts = monitorCalPerHrToWatts(monitorCalPerHr);
    equivalentSplitSec = avgWatts > 0 ? wattsToSplitSeconds(avgWatts) : null;
  }

  const durationHours = input.durationSec / 3600;
  const monitorKcal = monitorCalPerHr * durationHours;

  let weightLb: number | null = null;
  let personalCalPerHr: number | null = null;
  let personalKcal: number | null = null;
  let diffKcal: number | null = null;

  if (input.weight != null) {
    const unit = input.weightUnit ?? "kg";
    const limits =
      unit === "kg" ? ROWING_LIMITS.weightKg : ROWING_LIMITS.weightLb;
    if (
      !Number.isFinite(input.weight) ||
      input.weight < limits.min ||
      input.weight > limits.max
    ) {
      return null;
    }
    weightLb = weightToLb(input.weight, unit);
    personalCalPerHr = Math.max(
      0,
      monitorCalPerHr -
        CONCEPT2_BASE_CAL_PER_HR +
        CONCEPT2_WEIGHT_SLOPE_PER_LB * weightLb,
    );
    personalKcal = personalCalPerHr * durationHours;
    diffKcal = Math.round(personalKcal) - Math.round(monitorKcal);
  }

  return {
    mode: input.mode,
    durationSec: input.durationSec,
    avgWatts,
    equivalentSplitSec,
    monitorCalPerHr,
    monitorKcal,
    weightLb,
    personalCalPerHr,
    personalKcal,
    diffKcal,
  };
}

export type RowingReferenceRow = {
  splitSec: number;
  splitText: string;
  splitShort: string;
  avgWatts: number;
  monitorCalPerHr: number;
  kcal20Min: number;
  kcal30Min: number;
  isDefault: boolean;
};

export function buildRowingReferenceRows(): RowingReferenceRow[] {
  return ROWING_REFERENCE_SPLITS_SEC.map((splitSec) => {
    const avgWatts = splitSecondsToWatts(splitSec);
    const monitorCalPerHr = wattsToMonitorCalPerHr(avgWatts);
    return {
      splitSec,
      splitText: formatRowingSplit(splitSec),
      splitShort: formatRowingSplitShort(splitSec),
      avgWatts,
      monitorCalPerHr,
      kcal20Min: monitorCalPerHr * (20 / 60),
      kcal30Min: monitorCalPerHr * (30 / 60),
      isDefault: splitSec === 125,
    };
  });
}

export type RowingPublicQueryState = {
  mode: RowingInputMode;
  splitText: string;
  wattsText: string;
  monitorCalPerHrText: string;
  durationText: string;
};

/**
 * Privacy invariant: body weight is NEVER read from or written to URL query parameters.
 */
export function parseRowingPublicQuery(
  params: URLSearchParams,
): RowingPublicQueryState {
  const modeParam = params.get("mode");
  const mode: RowingInputMode =
    modeParam === "watts" || modeParam === "monitor" ? modeParam : "split";

  const splitParam = params.get("split");
  const splitText =
    splitParam && parseRowingSplitSeconds(splitParam).ok
      ? splitParam.trim()
      : ROWING_DEFAULTS.splitText;

  const wattsParam = params.get("watts");
  const wattsText =
    wattsParam &&
    parseRowingPositiveNumber(wattsParam, ROWING_LIMITS.watts).ok
      ? wattsParam.trim()
      : ROWING_DEFAULTS.wattsText;

  const calParam = params.get("calhr");
  const monitorCalPerHrText =
    calParam &&
    parseRowingPositiveNumber(calParam, ROWING_LIMITS.monitorCalPerHr).ok
      ? calParam.trim()
      : ROWING_DEFAULTS.monitorCalPerHrText;

  const durParam = params.get("dur");
  const durationText =
    durParam && parseRowingDurationSeconds(durParam).ok
      ? durParam.trim()
      : ROWING_DEFAULTS.durationText;

  return {
    mode,
    splitText,
    wattsText,
    monitorCalPerHrText,
    durationText,
  };
}

export function buildRowingPublicSearch(state: RowingPublicQueryState): string {
  const isDefault =
    state.mode === ROWING_DEFAULTS.mode &&
    state.splitText.trim() === ROWING_DEFAULTS.splitText &&
    state.durationText.trim() === ROWING_DEFAULTS.durationText;
  if (isDefault) return "";

  const params = new URLSearchParams();
  if (state.mode !== ROWING_DEFAULTS.mode) params.set("mode", state.mode);
  if (state.mode === "split") params.set("split", state.splitText.trim());
  if (state.mode === "watts") params.set("watts", state.wattsText.trim());
  if (state.mode === "monitor") {
    params.set("calhr", state.monitorCalPerHrText.trim());
  }
  if (state.durationText.trim() !== ROWING_DEFAULTS.durationText) {
    params.set("dur", state.durationText.trim());
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}
