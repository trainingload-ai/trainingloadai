export const TRACK_SPLIT_PATH = "/track-split-calculator";
export const TRACK_SPLIT_OG_IMAGE = "/og/track-split-calculator.png";

export const METERS_PER_MILE = 1609.344;
export const TRACK_LANE_1_METERS = 400;
export const TRACK_LANE_WIDTH_METERS = 1.22;
export const TRACK_OUTER_MEASUREMENT_OFFSET_METERS = 0.1;

export const TRACK_LANES = [1, 2, 3, 4, 5, 6, 7, 8] as const;
export type TrackLane = (typeof TRACK_LANES)[number];

export type TrackInputMode = "time" | "pace";
export type TrackPaceUnit = "km" | "mi";
export type TrackSplitStepMode = "full_lap" | "half_lap";

export type TrackDistancePresetId =
  | "800m"
  | "1500m"
  | "1600m"
  | "1mile"
  | "3000m"
  | "3200m"
  | "5000m"
  | "10000m"
  | "custom";

export type TrackDistancePreset = {
  id: Exclude<TrackDistancePresetId, "custom">;
  meters: number;
  defaultTimeSec: number;
};

export const TRACK_DISTANCE_PRESETS: readonly TrackDistancePreset[] = [
  { id: "800m", meters: 800, defaultTimeSec: 150 },
  { id: "1500m", meters: 1500, defaultTimeSec: 270 },
  { id: "1600m", meters: 1600, defaultTimeSec: 320 },
  { id: "1mile", meters: METERS_PER_MILE, defaultTimeSec: 322 },
  { id: "3000m", meters: 3000, defaultTimeSec: 690 },
  { id: "3200m", meters: 3200, defaultTimeSec: 736 },
  { id: "5000m", meters: 5000, defaultTimeSec: 1200 },
  { id: "10000m", meters: 10000, defaultTimeSec: 2400 },
] as const;

export const TRACK_DEFAULTS = {
  mode: "time" as TrackInputMode,
  distancePresetId: "5000m" as TrackDistancePresetId,
  customDistanceText: "5000",
  targetTimeText: "20:00",
  paceText: "4:00",
  paceUnit: "km" as TrackPaceUnit,
  lane: 1 as TrackLane,
  stepMode: "full_lap" as TrackSplitStepMode,
} as const;

export const TRACK_LIMITS = {
  distanceMeters: { min: 100, max: 50000 },
  totalSeconds: { min: 10, max: 21600 },
  paceSecPerKm: { min: 120, max: 900 },
  paceSecPerMile: { min: 193, max: 1448 },
} as const;

export const TRACK_REFERENCE_PACES_SEC_PER_KM = [
  180, // 3:00/km
  200, // 3:20/km
  210, // 3:30/km
  225, // 3:45/km
  240, // 4:00/km
  255, // 4:15/km
  270, // 4:30/km
  300, // 5:00/km
  330, // 5:30/km
  360, // 6:00/km
  390, // 6:30/km
] as const;

export type TrackValidationCode =
  | "empty"
  | "invalid_format"
  | "invalid_seconds"
  | "non_positive"
  | "out_of_range";

export type TrackParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: TrackValidationCode };

/**
 * World Athletics standard 400m outdoor track lane length formula:
 * Lane 1 = 400.00 m (measured 0.30 m from inside kerb).
 * Lanes 2–8 = 400 + 2 * PI * ((n - 1) * 1.22 - 0.10) (measured 0.20 m from inner line).
 */
export function getTrackLaneDistanceMeters(lane: TrackLane): number {
  if (lane === 1) return TRACK_LANE_1_METERS;
  return (
    TRACK_LANE_1_METERS +
    2 *
      Math.PI *
      ((lane - 1) * TRACK_LANE_WIDTH_METERS -
        TRACK_OUTER_MEASUREMENT_OFFSET_METERS)
  );
}

export function isTrackLane(value: number): value is TrackLane {
  return (
    Number.isInteger(value) && value >= 1 && value <= 8
  );
}

export function getPresetDistanceMeters(
  presetId: Exclude<TrackDistancePresetId, "custom">,
): number {
  return (
    TRACK_DISTANCE_PRESETS.find((preset) => preset.id === presetId)?.meters ??
    5000
  );
}

export function parseTrackDurationSeconds(
  raw: string,
  limits: { min: number; max: number },
): TrackParseResult<number> {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, code: "empty" };

  const parts = trimmed.split(":");
  if (parts.length === 1) {
    if (!/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
      return { ok: false, code: "invalid_format" };
    }
    const seconds = Number(trimmed);
    if (!Number.isFinite(seconds)) return { ok: false, code: "invalid_format" };
    if (seconds <= 0) return { ok: false, code: "non_positive" };
    if (seconds < limits.min || seconds > limits.max) {
      return { ok: false, code: "out_of_range" };
    }
    return { ok: true, value: seconds };
  }

  if (parts.length !== 2 && parts.length !== 3) {
    return { ok: false, code: "invalid_format" };
  }

  const lastIdx = parts.length - 1;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i].trim();
    const pattern = i === lastIdx ? /^-?\d+(?:\.\d+)?$/ : /^-?\d+$/;
    if (!pattern.test(part)) return { ok: false, code: "invalid_format" };
  }

  const nums = parts.map((p) => Number(p.trim()));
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
  if (total < limits.min || total > limits.max) {
    return { ok: false, code: "out_of_range" };
  }
  return { ok: true, value: total };
}

export function parseTrackDistanceMeters(
  raw: string,
): TrackParseResult<number> {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, code: "empty" };
  if (!/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    return { ok: false, code: "invalid_format" };
  }
  const meters = Number(trimmed);
  if (!Number.isFinite(meters)) return { ok: false, code: "invalid_format" };
  if (meters <= 0) return { ok: false, code: "non_positive" };
  if (
    meters < TRACK_LIMITS.distanceMeters.min ||
    meters > TRACK_LIMITS.distanceMeters.max
  ) {
    return { ok: false, code: "out_of_range" };
  }
  return { ok: true, value: meters };
}

export function formatTrackTimeTenths(seconds: number): string {
  const safe = Math.max(0, seconds);
  const totalTenths = Math.round(safe * 10);
  const tenths = totalTenths % 10;
  const wholeSeconds = Math.floor(totalTenths / 10);

  if (wholeSeconds < 60) {
    return `${wholeSeconds}.${tenths}s`;
  }
  const hours = Math.floor(wholeSeconds / 3600);
  const mins = Math.floor((wholeSeconds % 3600) / 60);
  const secs = wholeSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}.${tenths}`;
}

export function formatTrackClockMinSec(seconds: number): string {
  const wholeSeconds = Math.round(Math.max(0, seconds));
  const hours = Math.floor(wholeSeconds / 3600);
  const mins = Math.floor((wholeSeconds % 3600) / 60);
  const secs = wholeSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export type TrackSplitRow = {
  index: number;
  lapNumber: number;
  segmentDistanceMeters: number;
  cumulativeDistanceMeters: number;
  segmentSeconds: number;
  cumulativeSeconds: number;
  isFinish: boolean;
  isPartial: boolean;
};

export type TrackCalculationResult = {
  distanceMeters: number;
  totalSeconds: number;
  lane: TrackLane;
  laneLengthMeters: number;
  stepMode: TrackSplitStepMode;
  stepMeters: number;
  speedMps: number;
  speedKph: number;
  secPerKm: number;
  secPerMile: number;
  lap400Sec: number;
  laneLapSec: number;
  laneDeltaSec: number;
  split200Sec: number;
  split100Sec: number;
  totalLaps: number;
  remainderMeters: number;
  rows: TrackSplitRow[];
};

export function calculateTrackSplits(input: {
  distanceMeters: number;
  totalSeconds: number;
  lane: TrackLane;
  stepMode: TrackSplitStepMode;
}): TrackCalculationResult | null {
  if (
    !Number.isFinite(input.distanceMeters) ||
    !Number.isFinite(input.totalSeconds) ||
    input.distanceMeters <= 0 ||
    input.totalSeconds <= 0 ||
    !isTrackLane(input.lane)
  ) {
    return null;
  }

  const laneLengthMeters = getTrackLaneDistanceMeters(input.lane);
  const speedMps = input.distanceMeters / input.totalSeconds;
  const speedKph = speedMps * 3.6;
  const secPerKm = 1000 / speedMps;
  const secPerMile = METERS_PER_MILE / speedMps;
  const lap400Sec = TRACK_LANE_1_METERS / speedMps;
  const laneLapSec = laneLengthMeters / speedMps;
  const laneDeltaSec = laneLapSec - lap400Sec;
  const split200Sec = 200 / speedMps;
  const split100Sec = 100 / speedMps;
  const totalLaps = input.distanceMeters / laneLengthMeters;

  const stepMeters =
    input.stepMode === "half_lap" ? laneLengthMeters / 2 : laneLengthMeters;
  const epsilon = 0.05;
  const fullSteps = Math.floor((input.distanceMeters + epsilon) / stepMeters);

  const rows: TrackSplitRow[] = [];
  let prevDist = 0;
  let prevTime = 0;

  for (let i = 1; i <= fullSteps; i++) {
    const rawDist = i * stepMeters;
    const isExactFinish =
      Math.abs(input.distanceMeters - rawDist) <= epsilon &&
      i === fullSteps;
    const cumDist = isExactFinish ? input.distanceMeters : rawDist;
    const cumTime = isExactFinish ? input.totalSeconds : cumDist / speedMps;
    rows.push({
      index: i,
      lapNumber: input.stepMode === "half_lap" ? i / 2 : i,
      segmentDistanceMeters: cumDist - prevDist,
      cumulativeDistanceMeters: cumDist,
      segmentSeconds: cumTime - prevTime,
      cumulativeSeconds: cumTime,
      isFinish: isExactFinish,
      isPartial: false,
    });
    prevDist = cumDist;
    prevTime = cumTime;
  }

  if (input.distanceMeters - prevDist > epsilon) {
    rows.push({
      index: rows.length + 1,
      lapNumber: totalLaps,
      segmentDistanceMeters: input.distanceMeters - prevDist,
      cumulativeDistanceMeters: input.distanceMeters,
      segmentSeconds: input.totalSeconds - prevTime,
      cumulativeSeconds: input.totalSeconds,
      isFinish: true,
      isPartial: true,
    });
  }

  const rawRemainder = input.distanceMeters % laneLengthMeters;
  const remainderMeters =
    rawRemainder < epsilon || laneLengthMeters - rawRemainder < epsilon
      ? 0
      : rawRemainder;

  return {
    distanceMeters: input.distanceMeters,
    totalSeconds: input.totalSeconds,
    lane: input.lane,
    laneLengthMeters,
    stepMode: input.stepMode,
    stepMeters,
    speedMps,
    speedKph,
    secPerKm,
    secPerMile,
    lap400Sec,
    laneLapSec,
    laneDeltaSec,
    split200Sec,
    split100Sec,
    totalLaps,
    remainderMeters,
    rows,
  };
}

export type TrackPaceReferenceRow = {
  secPerKm: number;
  paceKmText: string;
  paceMileText: string;
  split200Text: string;
  split400Text: string;
  split800Text: string;
  split1000Text: string;
  split1600Text: string;
  split5000Text: string;
  isDefault: boolean;
};

export function buildTrackPaceReferenceRows(): TrackPaceReferenceRow[] {
  return TRACK_REFERENCE_PACES_SEC_PER_KM.map((secPerKm) => {
    const speedMps = 1000 / secPerKm;
    const secPerMile = METERS_PER_MILE / speedMps;
    return {
      secPerKm,
      paceKmText: formatTrackClockMinSec(secPerKm),
      paceMileText: formatTrackClockMinSec(secPerMile),
      split200Text: formatTrackTimeTenths(200 / speedMps),
      split400Text: formatTrackTimeTenths(400 / speedMps),
      split800Text: formatTrackTimeTenths(800 / speedMps),
      split1000Text: formatTrackTimeTenths(1000 / speedMps),
      split1600Text: formatTrackTimeTenths(1600 / speedMps),
      split5000Text: formatTrackClockMinSec(5000 / speedMps),
      isDefault: secPerKm === 240,
    };
  });
}

export type TrackLaneReferenceRow = {
  lane: TrackLane;
  lapMeters: number;
  extraMeters: number;
  lapSecAt400Km: number;
  deltaSecAt400Km: number;
};

export function buildTrackLaneReferenceRows(
  referencePaceSecPerKm = 240,
): TrackLaneReferenceRow[] {
  const speedMps = 1000 / referencePaceSecPerKm;
  const lane1Sec = TRACK_LANE_1_METERS / speedMps;
  return TRACK_LANES.map((lane) => {
    const lapMeters = getTrackLaneDistanceMeters(lane);
    const lapSecAt400Km = lapMeters / speedMps;
    return {
      lane,
      lapMeters,
      extraMeters: lapMeters - TRACK_LANE_1_METERS,
      lapSecAt400Km,
      deltaSecAt400Km: lapSecAt400Km - lane1Sec,
    };
  });
}

export type TrackSplitQueryState = {
  mode: TrackInputMode;
  distancePresetId: TrackDistancePresetId;
  customDistanceText: string;
  targetTimeText: string;
  paceText: string;
  paceUnit: TrackPaceUnit;
  lane: TrackLane;
  stepMode: TrackSplitStepMode;
};

const VALID_PRESET_IDS = new Set<string>([
  ...TRACK_DISTANCE_PRESETS.map((p) => p.id),
  "custom",
]);

export function parseTrackSplitQuery(
  params: URLSearchParams,
): TrackSplitQueryState {
  const modeParam = params.get("mode");
  const mode: TrackInputMode = modeParam === "pace" ? "pace" : "time";

  const presetParam = params.get("dist");
  const distancePresetId: TrackDistancePresetId =
    presetParam && VALID_PRESET_IDS.has(presetParam)
      ? (presetParam as TrackDistancePresetId)
      : TRACK_DEFAULTS.distancePresetId;

  const customParam = params.get("m");
  const customDistanceText =
    customParam && parseTrackDistanceMeters(customParam).ok
      ? customParam.trim()
      : TRACK_DEFAULTS.customDistanceText;

  const timeParam = params.get("time");
  const targetTimeText =
    timeParam &&
    parseTrackDurationSeconds(timeParam, TRACK_LIMITS.totalSeconds).ok
      ? timeParam.trim()
      : TRACK_DEFAULTS.targetTimeText;

  const puParam = params.get("pu");
  const paceUnit: TrackPaceUnit = puParam === "mi" ? "mi" : "km";

  const paceLimits =
    paceUnit === "km"
      ? TRACK_LIMITS.paceSecPerKm
      : TRACK_LIMITS.paceSecPerMile;
  const paceParam = params.get("pace");
  const paceText =
    paceParam && parseTrackDurationSeconds(paceParam, paceLimits).ok
      ? paceParam.trim()
      : TRACK_DEFAULTS.paceText;

  const laneNum = Number(params.get("lane"));
  const lane: TrackLane = isTrackLane(laneNum) ? laneNum : TRACK_DEFAULTS.lane;

  const stepParam = params.get("step");
  const stepMode: TrackSplitStepMode =
    stepParam === "200m" || stepParam === "half_lap" ? "half_lap" : "full_lap";

  return {
    mode,
    distancePresetId,
    customDistanceText,
    targetTimeText,
    paceText,
    paceUnit,
    lane,
    stepMode,
  };
}

export function buildTrackSplitSearch(state: TrackSplitQueryState): string {
  const isDefault =
    state.mode === TRACK_DEFAULTS.mode &&
    state.distancePresetId === TRACK_DEFAULTS.distancePresetId &&
    state.targetTimeText.trim() === TRACK_DEFAULTS.targetTimeText &&
    state.lane === TRACK_DEFAULTS.lane &&
    state.stepMode === TRACK_DEFAULTS.stepMode;

  if (isDefault) return "";

  const params = new URLSearchParams();
  if (state.mode !== TRACK_DEFAULTS.mode) params.set("mode", state.mode);
  if (state.distancePresetId !== TRACK_DEFAULTS.distancePresetId) {
    params.set("dist", state.distancePresetId);
  }
  if (state.distancePresetId === "custom") {
    params.set("m", state.customDistanceText.trim());
  }
  if (state.mode === "time") {
    params.set("time", state.targetTimeText.trim());
  } else {
    params.set("pace", state.paceText.trim());
    params.set("pu", state.paceUnit);
  }
  if (state.lane !== TRACK_DEFAULTS.lane) params.set("lane", String(state.lane));
  if (state.stepMode !== TRACK_DEFAULTS.stepMode) params.set("step", "200m");
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}
