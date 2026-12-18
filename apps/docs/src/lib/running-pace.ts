export const KM_PER_MILE = 1.609344;

export const RACE_DISTANCES_KM = {
  "5k": 5,
  "10k": 10,
  half: 21.0975,
  marathon: 42.195,
} as const;

export const PACE_PRESET_DISTANCES_KM = {
  "5k": 5,
  "10k": 10,
  "15k": 15,
  half: 21.0975,
  marathon: 42.195,
} as const;

export type RacePreset = keyof typeof RACE_DISTANCES_KM;
export type PaceDistancePreset = keyof typeof PACE_PRESET_DISTANCES_KM;
export type DistanceUnit = "km" | "mi";
export type PaceUnit = "min_per_km" | "min_per_mi";
export type SolveFor = "pace" | "time" | "distance";
export type SplitStep = "1km" | "5km" | "1mi";

export type TimeParts = {
  hours: number;
  minutes: number;
  seconds: number;
};

export type PaceParts = {
  minutes: number;
  seconds: number;
};

export type SplitRow = {
  label: string;
  distanceKm: number;
  elapsedSec: number;
  /** Seconds since the previous checkpoint. The first row starts at zero. */
  splitSec: number;
  isFinish: boolean;
};

export type PaceCalculatorState = {
  solveFor: SolveFor;
  preset: PaceDistancePreset | "custom";
  distanceUnit: DistanceUnit;
  paceUnit: PaceUnit;
  distanceText: string;
  hours: string;
  minutes: string;
  seconds: string;
  paceMinutes: string;
  paceSeconds: string;
  chart: PaceDistancePreset | "custom";
  /** Split checkpoint interval step for the splits table. */
  splitStep: SplitStep;
  /** Split pacing strategy percentage (-5 = negative split, 0 = even, +5 = positive). */
  splitStrategy: number;
  /** True only after an explicit example request that still matches the sample. */
  example: boolean;
};

/** Default prefilled state: Half Marathon in 1:50:00 so pace, 4-unit speeds, and splits open immediately. */
export const DEFAULT_PACE_CALCULATOR: PaceCalculatorState = {
  solveFor: "pace",
  preset: "half",
  distanceUnit: "km",
  paceUnit: "min_per_km",
  distanceText: "21.0975",
  hours: "1",
  minutes: "50",
  seconds: "00",
  paceMinutes: "5",
  paceSeconds: "13",
  chart: "half",
  splitStep: "1km",
  splitStrategy: 0,
  example: false,
};

/** Cleared state used when the user explicitly clicks Reset. */
export const EMPTY_PACE_CALCULATOR: PaceCalculatorState = {
  solveFor: "pace",
  preset: "5k",
  distanceUnit: "km",
  paceUnit: "min_per_km",
  distanceText: "",
  hours: "",
  minutes: "",
  seconds: "",
  paceMinutes: "",
  paceSeconds: "",
  chart: "5k",
  splitStep: "1km",
  splitStrategy: 0,
  example: false,
};

/** Explicit sample: 5 km in 25:00 solves to 5:00 min/km. */
export const PACE_CALCULATOR_EXAMPLE: PaceCalculatorState = {
  solveFor: "pace",
  preset: "5k",
  distanceUnit: "km",
  paceUnit: "min_per_km",
  distanceText: "5",
  hours: "",
  minutes: "25",
  seconds: "00",
  paceMinutes: "5",
  paceSeconds: "00",
  chart: "5k",
  splitStep: "1km",
  splitStrategy: 0,
  example: true,
};

export const MIN_SPLIT_STRATEGY_PERCENT = -5;
export const MAX_SPLIT_STRATEGY_PERCENT = 5;

export function clampSplitStrategy(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const clamped = Math.min(
    MAX_SPLIT_STRATEGY_PERCENT,
    Math.max(MIN_SPLIT_STRATEGY_PERCENT, value),
  );
  return Math.round(clamped * 2) / 2;
}

const MAX_DISTANCE_KM = 500;
const MAX_TIME_SEC = 48 * 3600;
const MIN_PACE_SEC_PER_KM = 90; // 1:30 /km
const MAX_PACE_SEC_PER_KM = 20 * 60; // 20:00 /km
const MAX_SPLIT_ROWS = 80;

export function distanceToKm(value: number, unit: DistanceUnit): number {
  return unit === "mi" ? value * KM_PER_MILE : value;
}

export function kmToDistance(km: number, unit: DistanceUnit): number {
  return unit === "mi" ? km / KM_PER_MILE : km;
}

export function paceToSecPerKm(secPerUnit: number, unit: PaceUnit): number {
  return unit === "min_per_mi" ? secPerUnit / KM_PER_MILE : secPerUnit;
}

export function secPerKmToPace(secPerKm: number, unit: PaceUnit): number {
  return unit === "min_per_mi" ? secPerKm * KM_PER_MILE : secPerKm;
}

export function paceToSpeed(
  secPerKm: number,
  unit: "km/h" | "mph",
): number | null {
  if (!isValidPaceSecPerKm(secPerKm)) return null;
  const kmPerHour = 3600 / secPerKm;
  return unit === "mph" ? kmPerHour / KM_PER_MILE : kmPerHour;
}

export function timePartsToSeconds(parts: TimeParts): number | null {
  const hours = Number(parts.hours);
  const minutes = Number(parts.minutes);
  const seconds = Number(parts.seconds);
  if (![hours, minutes, seconds].every(Number.isFinite)) return null;
  if (hours < 0 || minutes < 0 || seconds < 0) return null;
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return null;
  if (minutes >= 60 || seconds >= 60) return null;
  const total = hours * 3600 + minutes * 60 + seconds;
  if (total <= 0 || total > MAX_TIME_SEC) return null;
  return total;
}

export function secondsToTimeParts(total: number): TimeParts {
  const safe = Math.max(0, Math.round(total));
  return {
    hours: Math.floor(safe / 3600),
    minutes: Math.floor((safe % 3600) / 60),
    seconds: safe % 60,
  };
}

export function pacePartsToSeconds(parts: PaceParts): number | null {
  const minutes = Number(parts.minutes);
  const seconds = Number(parts.seconds);
  if (![minutes, seconds].every(Number.isFinite)) return null;
  if (!Number.isInteger(minutes)) return null;
  if (minutes < 0 || seconds < 0 || seconds >= 60) return null;
  const total = minutes * 60 + seconds;
  if (total <= 0) return null;
  return total;
}

/** Unit changes retain fractional seconds; only result labels round to seconds. */
export function convertPaceParts(
  parts: PaceParts,
  from: PaceUnit,
  to: PaceUnit,
): PaceParts | null {
  const total = pacePartsToSeconds(parts);
  if (total == null) return null;
  const converted = Number(
    secPerKmToPace(paceToSecPerKm(total, from), to).toFixed(6),
  );
  return {
    minutes: Math.floor(converted / 60),
    seconds: Number((converted % 60).toFixed(6)),
  };
}

/** Display rounding. Call this once, on a value that is still in seconds. */
export function roundClockSeconds(total: number): number {
  if (!Number.isFinite(total)) return 0;
  return Math.round(total);
}

export function secondsToPaceParts(total: number): PaceParts {
  const safe = Math.max(0, Math.round(total));
  return {
    minutes: Math.floor(safe / 60),
    seconds: safe % 60,
  };
}

export function parsePositiveNumber(value: string): number | null {
  const raw = value.trim().replace(",", ".");
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

export function isValidDistanceKm(km: number): boolean {
  return Number.isFinite(km) && km > 0 && km <= MAX_DISTANCE_KM;
}

export function isValidPaceSecPerKm(secPerKm: number): boolean {
  // Unit conversion can land one floating-point step beyond an exact boundary.
  const tolerance = Number.EPSILON * MAX_PACE_SEC_PER_KM;
  return (
    Number.isFinite(secPerKm) &&
    secPerKm >= MIN_PACE_SEC_PER_KM - tolerance &&
    secPerKm <= MAX_PACE_SEC_PER_KM + tolerance
  );
}

export function solvePaceSecPerKm(
  distanceKm: number,
  timeSec: number,
): number | null {
  if (
    !isValidDistanceKm(distanceKm) ||
    timeSec <= 0 ||
    timeSec > MAX_TIME_SEC
  ) {
    return null;
  }
  const pace = timeSec / distanceKm;
  return isValidPaceSecPerKm(pace) ? pace : null;
}

export function solveTimeSec(
  distanceKm: number,
  paceSecPerKm: number,
): number | null {
  if (!isValidDistanceKm(distanceKm) || !isValidPaceSecPerKm(paceSecPerKm)) {
    return null;
  }
  const time = paceSecPerKm * distanceKm;
  return time > 0 && time <= MAX_TIME_SEC ? time : null;
}

export function solveDistanceKm(
  timeSec: number,
  paceSecPerKm: number,
): number | null {
  if (
    timeSec <= 0 ||
    timeSec > MAX_TIME_SEC ||
    !isValidPaceSecPerKm(paceSecPerKm)
  ) {
    return null;
  }
  const km = timeSec / paceSecPerKm;
  return isValidDistanceKm(km) ? km : null;
}

export type PaceResult = {
  kind: SolveFor;
  secPerKm: number;
  timeSec: number;
  distanceKm: number;
};

export function calculatePace(state: PaceCalculatorState): PaceResult | null {
  const distance = parsePositiveNumber(state.distanceText);
  const distanceKm =
    state.preset === "custom"
      ? distance == null
        ? null
        : distanceToKm(distance, state.distanceUnit)
      : raceDistanceKm(state.preset);
  const timeSec = timePartsToSeconds({
    hours: Number(state.hours || 0),
    minutes: Number(state.minutes || 0),
    seconds: Number(state.seconds || 0),
  });
  const rawPace = pacePartsToSeconds({
    minutes: Number(state.paceMinutes || 0),
    seconds: Number(state.paceSeconds || 0),
  });
  const secPerKm =
    rawPace == null ? null : paceToSecPerKm(rawPace, state.paceUnit);
  if (state.solveFor === "pace" && distanceKm != null && timeSec != null) {
    const pace = solvePaceSecPerKm(distanceKm, timeSec);
    return pace == null
      ? null
      : { kind: "pace", secPerKm: pace, timeSec, distanceKm };
  }
  if (state.solveFor === "time" && distanceKm != null && secPerKm != null) {
    const time = solveTimeSec(distanceKm, secPerKm);
    return time == null
      ? null
      : { kind: "time", secPerKm, timeSec: time, distanceKm };
  }
  if (state.solveFor === "distance" && timeSec != null && secPerKm != null) {
    const km = solveDistanceKm(timeSec, secPerKm);
    return km == null
      ? null
      : { kind: "distance", secPerKm, timeSec, distanceKm: km };
  }
  return null;
}

/** Unit changes preserve the calculation, including fractional pace seconds. */
export function changePaceUnit(
  state: PaceCalculatorState,
  paceUnit: PaceUnit,
): PaceCalculatorState {
  if (paceUnit === state.paceUnit) return state;
  const distanceUnit: DistanceUnit = paceUnit === "min_per_mi" ? "mi" : "km";
  const splitStep: SplitStep =
    paceUnit === "min_per_mi"
      ? "1mi"
      : state.splitStep === "1mi"
        ? "1km"
        : state.splitStep;
  const pace = convertPaceParts(
    {
      minutes: Number(state.paceMinutes || 0),
      seconds: Number(state.paceSeconds || 0),
    },
    state.paceUnit,
    paceUnit,
  );
  return {
    ...state,
    paceUnit,
    distanceUnit,
    splitStep,
    distanceText:
      convertDistanceText(state.distanceText, state.distanceUnit, distanceUnit) ??
      state.distanceText,
    ...(pace
      ? {
          paceMinutes: String(pace.minutes),
          paceSeconds: String(pace.seconds).padStart(2, "0"),
        }
      : {}),
  };
}

/** Switching the unknown keeps the last valid calculation as the new inputs. */
export function changePaceSolveFor(
  state: PaceCalculatorState,
  solveFor: SolveFor,
): PaceCalculatorState {
  if (solveFor === state.solveFor) return state;
  const next = {
    ...state,
    solveFor,
    example: false,
    chart: solveFor === "distance" ? ("custom" as const) : state.chart,
  };
  const result = calculatePace(state);
  if (!result) return next;
  const total = Number(result.timeSec.toFixed(6));
  const pace = convertPaceParts(
    {
      minutes: Math.floor(result.secPerKm / 60),
      seconds: result.secPerKm % 60,
    },
    "min_per_km",
    state.paceUnit,
  )!;
  return {
    ...next,
    preset: state.solveFor === "distance" ? "custom" : state.preset,
    distanceText: String(
      Number(kmToDistance(result.distanceKm, state.distanceUnit).toFixed(6)),
    ),
    hours: String(Math.floor(total / 3600)),
    minutes: String(Math.floor((total % 3600) / 60)),
    seconds: String(Number((total % 60).toFixed(6))).padStart(2, "0"),
    paceMinutes: String(pace.minutes),
    paceSeconds: `${pace.seconds < 10 ? "0" : ""}${pace.seconds}`,
  };
}

export type PaceMatrixColumn = {
  offset: number;
  label: string;
  secPerKm: number;
};

export type PaceMatrixRow = {
  id: string;
  label: string;
  distanceKm: number;
  milestoneKey?: "5k" | "10k" | "15k" | "half" | "marathon";
  isMilestone: boolean;
  times: number[];
};

export type PaceMatrix = {
  columns: PaceMatrixColumn[];
  rows: PaceMatrixRow[];
};

type PaceTarget = Pick<PaceResult, "distanceKm" | "timeSec">;

// Dividing the target by distance and multiplying back can move an exact
// half-second below the rounding boundary. Keep the original elapsed value.
function elapsedAtDistance(
  secPerKm: number,
  distanceKm: number,
  target?: PaceTarget,
): number {
  return target?.distanceKm === distanceKm
    ? target.timeSec
    : secPerKm * distanceKm;
}

/**
 * Build a Runna-style distance x nearby-pace matrix (-10s, -5s, current, +5s, +10s)
 * from 1 km to Marathon (or 1 mi to 26.2 mi), highlighting key race milestones.
 */
export function buildPaceMatrix(
  secPerKm: number,
  paceUnit: PaceUnit,
  distanceUnit: DistanceUnit,
  target?: PaceTarget,
): PaceMatrix | null {
  if (!isValidPaceSecPerKm(secPerKm)) return null;
  const current = secPerKmToPace(secPerKm, paceUnit);
  const unitSuffix = paceUnit === "min_per_mi" ? "/mi" : "/km";
  const columns: PaceMatrixColumn[] = [-10, -5, 0, 5, 10].flatMap((offset) => {
    const candidate = paceToSecPerKm(current + offset, paceUnit);
    if (!isValidPaceSecPerKm(candidate)) return [];
    return [
      {
        offset,
        label: `${formatPaceClock(current + offset)}${unitSuffix}`,
        secPerKm: candidate,
      },
    ];
  });
  if (columns.length === 0) return null;

  type CheckPoint = {
    id: string;
    label: string;
    distanceKm: number;
    milestoneKey?: "5k" | "10k" | "15k" | "half" | "marathon";
    isMilestone: boolean;
  };

  const checkpoints: CheckPoint[] = [];
  if (distanceUnit === "km") {
    for (let km = 1; km <= 42; km += 1) {
      const milestoneKey =
        km === 5 ? "5k" : km === 10 ? "10k" : km === 15 ? "15k" : undefined;
      checkpoints.push({
        id: `km-${km}`,
        label: milestoneKey ? `${km}K` : `${km} km`,
        distanceKm: km,
        milestoneKey,
        isMilestone: Boolean(milestoneKey),
      });
      if (km === 21) {
        checkpoints.push({
          id: "half",
          label: "Half Marathon",
          distanceKm: RACE_DISTANCES_KM.half,
          milestoneKey: "half",
          isMilestone: true,
        });
      }
    }
    checkpoints.push({
      id: "marathon",
      label: "Marathon",
      distanceKm: RACE_DISTANCES_KM.marathon,
      milestoneKey: "marathon",
      isMilestone: true,
    });
  } else {
    for (let mi = 1; mi <= 26; mi += 1) {
      checkpoints.push({
        id: `mi-${mi}`,
        label: `${mi} mi`,
        distanceKm: mi * KM_PER_MILE,
        isMilestone: false,
      });
      if (mi === 3) {
        checkpoints.push({
          id: "5k",
          label: "5K (3.11 mi)",
          distanceKm: RACE_DISTANCES_KM["5k"],
          milestoneKey: "5k",
          isMilestone: true,
        });
      } else if (mi === 6) {
        checkpoints.push({
          id: "10k",
          label: "10K (6.21 mi)",
          distanceKm: RACE_DISTANCES_KM["10k"],
          milestoneKey: "10k",
          isMilestone: true,
        });
      } else if (mi === 13) {
        checkpoints.push({
          id: "half",
          label: "Half Marathon",
          distanceKm: RACE_DISTANCES_KM.half,
          milestoneKey: "half",
          isMilestone: true,
        });
      }
    }
    checkpoints.push({
      id: "marathon",
      label: "Marathon",
      distanceKm: RACE_DISTANCES_KM.marathon,
      milestoneKey: "marathon",
      isMilestone: true,
    });
  }

  const rows: PaceMatrixRow[] = checkpoints.map((point) => ({
    ...point,
    times: columns.map((col) =>
      elapsedAtDistance(
        col.secPerKm,
        point.distanceKm,
        col.offset === 0 ? target : undefined,
      ),
    ),
  }));

  return { columns, rows };
}

export function buildPaceComparison(secPerKm: number, unit: PaceUnit) {
  if (!isValidPaceSecPerKm(secPerKm)) return [];
  const current = secPerKmToPace(secPerKm, unit);
  return [-10, -5, 0, 5, 10].flatMap((offset) => {
    const pace = paceToSecPerKm(current + offset, unit);
    if (!isValidPaceSecPerKm(pace)) return [];
    return [
      {
        offset,
        label: formatPaceClock(current + offset),
        times: Object.fromEntries(
          Object.entries(RACE_DISTANCES_KM).map(([key, km]) => [
            key,
            solveTimeSec(km, pace)!,
          ]),
        ) as Record<RacePreset, number>,
      },
    ];
  });
}

export function formatClock(totalSeconds: number): string {
  const { hours, minutes, seconds } = secondsToTimeParts(totalSeconds);
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  if (hours > 0) return `${hours}:${mm}:${ss}`;
  return `${minutes}:${ss}`;
}

export function formatPaceClock(totalSeconds: number): string {
  const { minutes, seconds } = secondsToPaceParts(totalSeconds);
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function convertDistanceText(
  text: string,
  from: DistanceUnit,
  to: DistanceUnit,
): string | null {
  const value = parsePositiveNumber(text);
  if (value == null || from === to) return value == null ? null : String(value);
  const km = distanceToKm(value, from);
  if (!Number.isFinite(km)) return null;
  return String(Number(kmToDistance(km, to).toFixed(6)));
}

export function formatDistance(
  km: number,
  unit: DistanceUnit,
  digits = 3,
): string {
  const value = kmToDistance(km, unit);
  const rounded =
    value >= 100
      ? value.toFixed(1)
      : value
          .toFixed(Math.max(0, digits))
          .replace(/(\.\d*?)0+$/, "$1")
          .replace(/\.$/, "");
  return unit === "mi" ? `${rounded} mi` : `${rounded} km`;
}

export function raceDistanceKm(preset: PaceDistancePreset): number {
  return PACE_PRESET_DISTANCES_KM[preset];
}

export function matchPaceDistancePreset(
  distanceKm: number,
): PaceDistancePreset | null {
  for (const [key, km] of Object.entries(PACE_PRESET_DISTANCES_KM) as Array<
    [PaceDistancePreset, number]
  >) {
    if (Math.abs(km - distanceKm) < 0.01) return key;
  }
  return null;
}

function splitStepConfig(
  unit: DistanceUnit,
  step?: SplitStep,
): { stepKm: number; stepUnit: DistanceUnit; labelMultiplier: number } {
  const resolved: SplitStep = step ?? (unit === "mi" ? "1mi" : "1km");
  if (resolved === "1mi") {
    return { stepKm: KM_PER_MILE, stepUnit: "mi", labelMultiplier: 1 };
  }
  if (resolved === "5km") {
    return { stepKm: 5, stepUnit: "km", labelMultiplier: 5 };
  }
  return { stepKm: 1, stepUnit: "km", labelMultiplier: 1 };
}

export function buildSplitChart({
  distanceKm,
  paceSecPerKm,
  unit,
  step,
  splitStrategyPercent = 0,
  target,
}: {
  target?: PaceTarget;
  distanceKm: number;
  paceSecPerKm: number;
  unit: DistanceUnit;
  step?: SplitStep;
  /** Negative values = negative split (start slower, finish faster); positive = positive split. */
  splitStrategyPercent?: number;
}): SplitRow[] | null {
  if (!isValidDistanceKm(distanceKm) || !isValidPaceSecPerKm(paceSecPerKm)) {
    return null;
  }

  const strategy = clampSplitStrategy(splitStrategyPercent) / 100;
  // Integrate linear instantaneous pace p(x) = paceAvg * (1 - s * (1 - 2x / D))
  // so elapsed(D) = paceAvg * D is preserved exactly with zero finish drift.
  const elapsedAt = (markKm: number) =>
    paceSecPerKm * ((1 - strategy) * markKm + (strategy / distanceKm) * markKm * markKm);

  const { stepKm, stepUnit, labelMultiplier } = splitStepConfig(unit, step);
  const rows: SplitRow[] = [];
  const maxMarks = Math.min(
    Math.floor(distanceKm / stepKm + 1e-9),
    MAX_SPLIT_ROWS - 1,
  );
  let previousSec = 0;

  for (let i = 1; i <= maxMarks; i += 1) {
    const markKm = i * stepKm;
    if (markKm >= distanceKm - 1e-6) break;
    const elapsedSec = elapsedAt(markKm);
    rows.push({
      label: stepUnit === "mi" ? `${i} mi` : `${i * labelMultiplier} km`,
      distanceKm: markKm,
      elapsedSec,
      splitSec: elapsedSec - previousSec,
      isFinish: false,
    });
    previousSec = elapsedSec;
  }

  const finishSec = elapsedAtDistance(paceSecPerKm, distanceKm, target);
  rows.push({
    label: formatDistance(distanceKm, stepUnit, 4),
    distanceKm,
    elapsedSec: finishSec,
    splitSec: finishSec - previousSec,
    isFinish: true,
  });

  return rows;
}

export type DisplaySplitRow = SplitRow & {
  segmentKm: number;
  displaySplitSec: number;
  displayElapsedSec: number;
};

/**
 * Round each cumulative time once, then derive the segment from the difference.
 * Displayed segments add up to the once-rounded finish time.
 */
export function formatSplitTable(rows: SplitRow[]): DisplaySplitRow[] {
  let previousSec = 0;
  let previousKm = 0;
  return rows.map((row) => {
    const displayElapsedSec = roundClockSeconds(row.elapsedSec);
    const displaySplitSec = displayElapsedSec - previousSec;
    const segmentKm = Math.max(0, row.distanceKm - previousKm);
    previousSec = displayElapsedSec;
    previousKm = row.distanceKm;
    return { ...row, segmentKm, displaySplitSec, displayElapsedSec };
  });
}

export function formatSplitsPlainText({
  heading,
  columns,
  finishLabel,
  rows,
  paceUnit,
  paceUnitSuffix,
}: {
  heading: string;
  columns: {
    checkpoint: string;
    pace: string;
    split: string;
    elapsed: string;
  };
  finishLabel: string;
  rows: DisplaySplitRow[];
  paceUnit: PaceUnit;
  paceUnitSuffix: string;
}): string {
  const tableRows = rows.map((row) => {
    const checkpoint = row.isFinish
      ? `${finishLabel} (${row.label})`
      : row.label;
    const segPaceSecPerKm =
      row.segmentKm > 0 ? row.splitSec / row.segmentKm : 0;
    const segPace =
      segPaceSecPerKm > 0
        ? `${formatPaceClock(secPerKmToPace(segPaceSecPerKm, paceUnit))} ${paceUnitSuffix}`
        : "—";
    return [
      checkpoint,
      segPace,
      formatClock(row.displaySplitSec),
      formatClock(row.displayElapsedSec),
    ];
  });
  const header = [
    columns.checkpoint,
    columns.pace,
    columns.split,
    columns.elapsed,
  ];
  const all = [header, ...tableRows];
  const widths = header.map((_, col) =>
    Math.max(...all.map((line) => line[col].length)),
  );
  const formatLine = (line: string[]) =>
    line
      .map((cell, idx) =>
        idx === 0 ? cell.padEnd(widths[idx]) : cell.padStart(widths[idx]),
      )
      .join("  ");
  return [heading, formatLine(header), ...tableRows.map(formatLine)].join("\n");
}

const PACE_QUERY_KEYS = [
  "solve",
  "race",
  "unit",
  "pu",
  "chart",
  "step",
  "split",
  "h",
  "m",
  "s",
  "pm",
  "ps",
  "d",
  "example",
] as const;

const MAX_PARAM_LENGTH = 32;
export const MAX_PACE_QUERY_LENGTH = 512;

function searchParamsFrom(search: string): URLSearchParams {
  const raw = search.startsWith("?") ? search.slice(1) : search;
  return new URLSearchParams(raw);
}

function cleanInt(value: string, maxLen: number): string {
  return value.replace(/\D/g, "").slice(0, maxLen);
}

export function cleanSeconds(value: string): string {
  const raw = value.trim().replace(",", ".");
  if (!raw) return "";
  const match = /^(\d{0,2})(\.\d{0,6})?/.exec(raw);
  if (!match) return "";
  const whole = match[1] ?? "";
  const frac = match[2] ?? "";
  if (!whole && !frac) return "";
  if (!whole) return `0${frac}`;
  return `${whole}${frac}`;
}

function readSplitStrategy(value: string | null): number | null {
  if (value == null) return null;
  const trimmed = value.trim();
  if (!trimmed || !/^[+-]?\d+(\.\d+)?$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return null;
  return clampSplitStrategy(parsed);
}

function samePaceInputs(
  left: PaceCalculatorState,
  right: PaceCalculatorState,
): boolean {
  return (
    left.solveFor === right.solveFor &&
    left.preset === right.preset &&
    left.distanceUnit === right.distanceUnit &&
    left.paceUnit === right.paceUnit &&
    left.distanceText === right.distanceText &&
    left.hours === right.hours &&
    left.minutes === right.minutes &&
    left.seconds === right.seconds &&
    left.paceMinutes === right.paceMinutes &&
    left.paceSeconds === right.paceSeconds &&
    left.chart === right.chart &&
    left.splitStep === right.splitStep &&
    left.splitStrategy === right.splitStrategy
  );
}

function isDefaultOrBlankPaceState(state: PaceCalculatorState): boolean {
  return (
    !state.example &&
    (samePaceInputs(state, DEFAULT_PACE_CALCULATOR) ||
      samePaceInputs(state, EMPTY_PACE_CALCULATOR))
  );
}

function cleanDistanceText(value: string): string {
  const raw = value
    .trim()
    .replace(",", ".")
    .replace(/[^\d.]/g, "");
  const [whole, ...rest] = raw.split(".");
  const head = (whole ?? "").slice(0, 6);
  if (rest.length === 0) return head;
  const frac = rest.join("").slice(0, 6);
  if (!head && !frac) return "";
  return `${head || "0"}.${frac}`;
}

function readSolveFor(value: string | null): SolveFor | null {
  if (value === "pace" || value === "time" || value === "distance")
    return value;
  return null;
}

function readPreset(
  value: string | null,
): PaceCalculatorState["preset"] | null {
  if (
    value === "5k" ||
    value === "10k" ||
    value === "15k" ||
    value === "half" ||
    value === "marathon" ||
    value === "custom"
  ) {
    return value;
  }
  return null;
}

function readSplitStep(value: string | null): SplitStep | null {
  if (value === "1km" || value === "5km" || value === "1mi") return value;
  return null;
}

export function readPaceChart(value: string | null): PaceCalculatorState["chart"] | null {
  return readPreset(value);
}

function readDistanceUnit(value: string | null): DistanceUnit | null {
  if (value === "km" || value === "mi") return value;
  return null;
}

function readPaceUnit(value: string | null): PaceUnit | null {
  if (value === "km") return "min_per_km";
  if (value === "mi") return "min_per_mi";
  return null;
}

/**
 * Restore a shared calculator link.
 * A blank URL opens with the default Half Marathon 2:00:00 prefill so visitors
 * see instant results. `example=1` restores the 5K sample only when other
 * fields still match it. Present keys win, including an explicit empty part.
 */
export function paceStateFromParams(
  read: (key: string) => string | null,
  totalLength = 0,
): PaceCalculatorState {
  if (totalLength > MAX_PACE_QUERY_LENGTH) return { ...DEFAULT_PACE_CALCULATOR };

  const raw = (key: string) => {
    const value = read(key);
    if (value == null || value.length > MAX_PARAM_LENGTH) return null;
    return value;
  };

  const present = PACE_QUERY_KEYS.some((key) => raw(key) != null);
  if (!present) return { ...DEFAULT_PACE_CALCULATOR };

  const exampleRequested = raw("example") === "1";
  const base: PaceCalculatorState = exampleRequested
    ? { ...PACE_CALCULATOR_EXAMPLE }
    : { ...EMPTY_PACE_CALCULATOR };

  const solve = readSolveFor(raw("solve"));
  const preset = readPreset(raw("race"));
  const distanceUnit = readDistanceUnit(raw("unit"));
  const paceUnit = readPaceUnit(raw("pu"));
  const chart = readPaceChart(raw("chart"));
  const splitStep = readSplitStep(raw("step"));
  const splitStrategy = readSplitStrategy(raw("split"));

  const distance = raw("d");
  const hours = raw("h");
  const minutes = raw("m");
  const seconds = raw("s");
  const paceMinutes = raw("pm");
  const paceSeconds = raw("ps");

  const hasTimeParam = hours != null || minutes != null || seconds != null;
  const hasPaceParam = paceMinutes != null || paceSeconds != null;
  const inferredSolve: SolveFor | null =
    solve ?? (hasPaceParam && !hasTimeParam ? "time" : null);

  const resolvedUnit = distanceUnit ?? base.distanceUnit;
  const next: PaceCalculatorState = {
    ...base,
    ...(inferredSolve ? { solveFor: inferredSolve } : {}),
    ...(preset ? { preset } : {}),
    ...(distanceUnit ? { distanceUnit } : {}),
    ...(paceUnit ? { paceUnit } : {}),
    ...(chart ? { chart } : preset ? { chart: preset } : {}),
    splitStep: splitStep ?? (resolvedUnit === "mi" ? "1mi" : "1km"),
    ...(splitStrategy != null ? { splitStrategy } : {}),
    example: false,
  };

  if (distance != null) next.distanceText = cleanDistanceText(distance);
  if (hours != null) next.hours = cleanInt(hours, 2);
  if (minutes != null) next.minutes = cleanInt(minutes, 2);
  if (seconds != null) next.seconds = cleanSeconds(seconds);
  if (paceMinutes != null) next.paceMinutes = cleanInt(paceMinutes, 2);
  if (paceSeconds != null) next.paceSeconds = cleanSeconds(paceSeconds);

  // If every provided parameter sanitized away to nothing, fall back cleanly to default.
  if (!exampleRequested && samePaceInputs(next, EMPTY_PACE_CALCULATOR)) {
    return { ...DEFAULT_PACE_CALCULATOR };
  }

  // If a partial link only sets options (e.g. ?unit=mi or ?chart=5k) without
  // providing time or pace values, seed 5:00/km pace so every race preset is valid.
  if (!exampleRequested && !hasTimeParam && !hasPaceParam && solve == null) {
    next.solveFor = "time";
    next.paceMinutes = "5";
    next.paceSeconds = "00";
    if (preset == null && chart == null) {
      next.preset = DEFAULT_PACE_CALCULATOR.preset;
      next.chart = DEFAULT_PACE_CALCULATOR.chart;
    } else if (preset == null && chart != null) {
      next.preset = chart;
    }
  }

  next.example =
    exampleRequested && samePaceInputs(next, PACE_CALCULATOR_EXAMPLE);
  return next;
}

export function parsePaceCalculatorQuery(search: string): PaceCalculatorState {
  const params = searchParamsFrom(search);
  return paceStateFromParams(
    (key) => (params.has(key) ? params.get(key) : null),
    params.toString().length,
  );
}

function paceUnitParam(unit: PaceUnit): string {
  return unit === "min_per_mi" ? "mi" : "km";
}

/**
 * Encode solve-for, inputs, units, race preset, split strategy, and chart selection.
 * Default prefilled or blank states keep the URL clean unless full share mode is requested.
 */
export function buildPaceCalculatorSearch(
  currentSearch: string,
  state: PaceCalculatorState,
  options?: { full?: boolean },
): string {
  const params = searchParamsFrom(currentSearch);
  for (const key of PACE_QUERY_KEYS) params.delete(key);

  const full = options?.full === true;
  if (!full && isDefaultOrBlankPaceState(state)) {
    const query = params.toString();
    return query ? `?${query}` : "";
  }

  if (
    !full &&
    state.example &&
    samePaceInputs(state, PACE_CALCULATOR_EXAMPLE)
  ) {
    params.set("example", "1");
    const query = params.toString();
    return query ? `?${query}` : "";
  }

  const blank = EMPTY_PACE_CALCULATOR;
  const splitValue = String(clampSplitStrategy(state.splitStrategy));
  const fields: Array<[string, string, string]> = [
    ["solve", state.solveFor, blank.solveFor],
    ["race", state.preset, blank.preset],
    ["unit", state.distanceUnit, blank.distanceUnit],
    ["pu", paceUnitParam(state.paceUnit), "km"],
    ["chart", state.chart, blank.chart],
    ["step", state.splitStep, state.distanceUnit === "mi" ? "1mi" : "1km"],
    ["split", splitValue, "0"],
    ["h", cleanInt(state.hours, 2), ""],
    ["m", cleanInt(state.minutes, 2), ""],
    ["s", cleanSeconds(state.seconds), ""],
    ["pm", cleanInt(state.paceMinutes, 2), ""],
    ["ps", cleanSeconds(state.paceSeconds), ""],
  ];

  for (const [key, value, fallback] of fields) {
    if (full || value !== fallback) params.set(key, value);
  }

  const distanceText = cleanDistanceText(state.distanceText);
  if (full || state.preset === "custom") {
    params.set("d", distanceText);
  }
  if (full && state.example) params.set("example", "1");

  const query = params.toString();
  return query ? `?${query}` : "";
}

/** Build a deep link to /vdot-calculator carrying the solved distance, time, and unit. */
export function buildVdotCalculatorHref(
  prefix: string,
  result: PaceResult | null,
  distanceUnit: DistanceUnit,
): string {
  if (!result) return `${prefix}/vdot-calculator`;
  const params = new URLSearchParams({
    d: String(Math.round(result.distanceKm * 1000)),
    t: String(Math.round(result.timeSec)),
    unit: distanceUnit,
  });
  return `${prefix}/vdot-calculator?${params.toString()}`;
}

/** Build a deep link to /race-time-predictor carrying the solved distance and finish time. */
export function buildRacePredictorHref(
  prefix: string,
  state: PaceCalculatorState,
  result: PaceResult | null,
): string {
  if (!result) return `${prefix}/race-time-predictor`;
  const timeParts = secondsToTimeParts(result.timeSec);
  const matchedPreset = (
    Object.entries(RACE_DISTANCES_KM) as Array<[RacePreset, number]>
  ).find(([, km]) => Math.abs(km - result.distanceKm) < 0.01)?.[0];
  const race = matchedPreset ?? "custom";
  const params = new URLSearchParams({
    mode: "race",
    race,
    unit: state.distanceUnit,
    h: String(timeParts.hours),
    m: String(timeParts.minutes).padStart(2, "0"),
    s: String(timeParts.seconds).padStart(2, "0"),
  });
  if (race === "custom") {
    params.set(
      "d",
      String(Number(kmToDistance(result.distanceKm, state.distanceUnit).toFixed(3))),
    );
  }
  return `${prefix}/race-time-predictor?${params.toString()}`;
}

/**
 * Build a deep link to /pace-band-generator using the shared query contract:
 * ?distance=...&time=...&unit=...&strategy=...
 */
export function buildPaceBandHref({
  preset,
  distanceKm,
  timeSec,
  splitStep,
  splitStrategy,
}: {
  preset: PaceDistancePreset | "custom";
  distanceKm: number;
  timeSec: number;
  splitStep: SplitStep;
  splitStrategy: number;
}): string {
  const matched =
    preset !== "custom" ? preset : matchPaceDistancePreset(distanceKm);
  const distance = matched ?? String(Number(distanceKm.toFixed(4)));
  const unit =
    splitStep === "1mi" ? "mi" : splitStep === "5km" ? "5km" : "km";
  const params = new URLSearchParams({
    distance,
    time: formatClock(roundClockSeconds(timeSec)),
    unit,
    strategy: String(clampSplitStrategy(splitStrategy)),
  });
  return `/pace-band-generator?${params.toString()}`;
}
