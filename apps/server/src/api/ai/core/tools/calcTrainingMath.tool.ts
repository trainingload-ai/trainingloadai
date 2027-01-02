import { PaceZoneModel, SportType } from '@prisma/client';
import { getVdotFromRace as computeRunningFitnessIndex } from '@/algorithm/vo2max';
import { predictRaceTime } from '@/algorithm/predictRaceTime';
import { generatePaceZonesFromProfile } from '@/api/pace/pace.utils';
import {
  METERS_PER_100YD,
  METERS_PER_MILE,
  MPS_TO_KMH,
  MPS_TO_MPH,
  formatDurationHms,
  formatPaceFromSpeedMps,
  formatPaceZoneBoundary,
  parseStrictDurationSeconds,
  parseStrictPaceText,
  type PaceUnitSystem,
} from '../pace-zone-formatting';
import {
  aiToolError,
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';

const MIN_SPEED_MPS = 0.2;
const MAX_SPEED_MPS = 20;
const MIN_RACE_DISTANCE_M = 400;
const MAX_RACE_DISTANCE_M = 100_000;
const MIN_RACE_TIME_S = 45;
const MAX_RACE_TIME_S = 86_400;
const MIN_FITNESS_INDEX = 20;
const MAX_FITNESS_INDEX = 85;
const DEFAULT_RIEGEL_EXPONENT = 1.06;
const MIN_RIEGEL_EXPONENT = 1.02;
const MAX_RIEGEL_EXPONENT = 1.15;

export const RACE_DISTANCE_PRESETS: Record<string, number> = {
  '1500M': 1500,
  '1MI': METERS_PER_MILE,
  '3K': 3000,
  '5K': 5000,
  '10K': 10_000,
  '15K': 15_000,
  '10MI': 10 * METERS_PER_MILE,
  HM: 21_097.5,
  FM: 42_195,
};

type RacePresetKey = keyof typeof RACE_DISTANCE_PRESETS;

export type CalcTrainingMathInput = {
  mode: 'pace_speed' | 'race_equivalents';
  sportType?: 'RUN' | 'CYCLING' | 'SWIM';
  unitSystem?: PaceUnitSystem;
  /** pace_speed inputs (provide exactly one speed/pace source) */
  speedMps?: number;
  speedKmh?: number;
  speedMph?: number;
  paceText?: string;
  /** Shared distance/time inputs (pace_speed from distance+time, or race_equivalents) */
  distanceMeters?: number;
  racePreset?: RacePresetKey;
  timeSeconds?: number;
  timeText?: string;
  /** Optional treadmill incline percentage (-15 to 30) for pace_speed */
  inclinePercent?: number;
  /** Optional custom split distances in meters (max 10) for pace_speed */
  splitDistancesMeters?: number[];
  /** Optional Riegel exponent (1.02 to 1.15, default 1.06) for race_equivalents */
  riegelExponent?: number;
};

type SplitSummary = {
  label: string;
  distanceMeters: number;
  timeSeconds: number;
  displayTime: string;
};

type RacePredictionEntry = {
  distanceMeters: number;
  timeSeconds: number;
  displayTime: string;
  pacePerKm: string;
  pacePerMi: string;
};

export type CalcTrainingMathOutput =
  | {
      kind: 'calc_training_math';
      mode: 'pace_speed';
      sportType: 'RUN' | 'CYCLING' | 'SWIM';
      speedMps: number;
      speedKmh: number;
      speedMph: number;
      paceSecPerKm: number;
      pacePerKm: string;
      paceSecPerMi: number;
      pacePerMi: string;
      paceSecPer100m: number;
      pacePer100m: string;
      paceSecPer100yd: number;
      pacePer100yd: string;
      splits: SplitSummary[];
      treadmillEquivalent?: {
        inclinePercent: number;
        flatEquivalentSpeedMps: number;
        flatEquivalentSpeedKmh: number;
        flatEquivalentSpeedMph: number;
        flatEquivalentPacePerKm: string;
        flatEquivalentPacePerMi: string;
        method: string;
      };
    }
  | {
      kind: 'calc_training_math';
      mode: 'race_equivalents';
      sportType: 'RUN';
      confidence: 'MODEL_ESTIMATE';
      inputSummary: {
        distanceMeters: number;
        timeSeconds: number;
        displayTime: string;
        pacePerKm: string;
        pacePerMi: string;
      };
      fitnessIndex: number;
      fitnessIndexLabel: string;
      predictions: {
        '5K': RacePredictionEntry;
        '10K': RacePredictionEntry;
        HM: RacePredictionEntry;
        FM: RacePredictionEntry;
      };
      riegelExponent: number;
      riegelPredictions: {
        '5K': RacePredictionEntry;
        '10K': RacePredictionEntry;
        HM: RacePredictionEntry;
        FM: RacePredictionEntry;
      };
      trainingPaces: Array<{
        level: number;
        name: string;
        displayRange: string;
        paceRangePerKm?: string;
        paceRangePerMi?: string;
      }>;
      caveats: string[];
    };

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function resolveSport(raw?: string): 'RUN' | 'CYCLING' | 'SWIM' | null {
  if (raw === undefined || String(raw).trim() === '') return 'RUN';
  const upper = String(raw).trim().toUpperCase();
  if (upper === 'RUN' || upper === 'CYCLING' || upper === 'SWIM') return upper;
  return null;
}

function resolveTimeSeconds(
  timeSeconds: unknown,
  timeText: unknown,
): { ok: true; value: number } | { ok: false; error: string } {
  const hasNum = timeSeconds !== undefined;
  const hasText = timeText !== undefined;
  if (hasNum && hasText) {
    return {
      ok: false,
      error: 'Provide either timeSeconds or timeText, not both',
    };
  }
  if (!hasNum && !hasText) {
    return { ok: false, error: 'Provide timeSeconds or timeText' };
  }
  if (hasNum) {
    if (!isPositiveFinite(timeSeconds)) {
      return {
        ok: false,
        error: 'timeSeconds must be a positive finite number',
      };
    }
    return { ok: true, value: timeSeconds };
  }
  const parsed = parseStrictDurationSeconds(timeText);
  if (parsed === null) {
    return {
      ok: false,
      error:
        'timeText must be formatted as "mm:ss" or "hh:mm:ss" with valid minutes/seconds 00-59',
    };
  }
  return { ok: true, value: parsed };
}

function resolveDistanceMeters(
  distanceMeters: unknown,
  racePreset: unknown,
): { ok: true; value: number } | { ok: false; error: string } {
  const hasDist = distanceMeters !== undefined;
  const hasPreset = racePreset !== undefined;
  if (hasDist && hasPreset) {
    return {
      ok: false,
      error: 'Provide either distanceMeters or racePreset, not both',
    };
  }
  if (!hasDist && !hasPreset) {
    return { ok: false, error: 'Provide distanceMeters or racePreset' };
  }
  if (hasDist) {
    if (!isPositiveFinite(distanceMeters)) {
      return {
        ok: false,
        error: 'distanceMeters must be a positive finite number',
      };
    }
    return { ok: true, value: distanceMeters };
  }
  const key = String(racePreset ?? '')
    .trim()
    .toUpperCase();
  const mapped = RACE_DISTANCE_PRESETS[key];
  if (!mapped) {
    return {
      ok: false,
      error: `Unsupported racePreset "${racePreset}". Allowed presets: ${Object.keys(RACE_DISTANCE_PRESETS).join(', ')}`,
    };
  }
  return { ok: true, value: mapped };
}

function resolvePaceSpeedInput(input: CalcTrainingMathInput):
  | {
      ok: true;
      sportType: 'RUN' | 'CYCLING' | 'SWIM';
      speedMps: number;
      inclinePercent?: number;
      splitDistancesMeters?: number[];
    }
  | { ok: false; error: string } {
  const sportType = resolveSport(input.sportType);
  if (!sportType) {
    return {
      ok: false,
      error: `Unsupported sportType "${input.sportType}". Use RUN, CYCLING, or SWIM.`,
    };
  }

  const hasDistTime =
    input.distanceMeters !== undefined ||
    input.racePreset !== undefined ||
    input.timeSeconds !== undefined ||
    input.timeText !== undefined;
  const sourcesPresent = [
    input.speedMps !== undefined ? 'speedMps' : null,
    input.speedKmh !== undefined ? 'speedKmh' : null,
    input.speedMph !== undefined ? 'speedMph' : null,
    input.paceText !== undefined ? 'paceText' : null,
    hasDistTime ? 'distance+time' : null,
  ].filter((item): item is string => item !== null);

  if (sourcesPresent.length === 0) {
    return {
      ok: false,
      error:
        'pace_speed requires one speed/pace source: speedMps, speedKmh, speedMph, paceText, or distanceMeters/racePreset + timeSeconds/timeText',
    };
  }
  if (sourcesPresent.length > 1) {
    return {
      ok: false,
      error: `Provide only one speed/pace source (got mutually exclusive inputs: ${sourcesPresent.join(', ')})`,
    };
  }

  let speedMps: number;
  if (input.speedMps !== undefined) {
    if (!isPositiveFinite(input.speedMps)) {
      return { ok: false, error: 'speedMps must be a positive finite number' };
    }
    speedMps = input.speedMps;
  } else if (input.speedKmh !== undefined) {
    if (!isPositiveFinite(input.speedKmh)) {
      return { ok: false, error: 'speedKmh must be a positive finite number' };
    }
    speedMps = input.speedKmh / MPS_TO_KMH;
  } else if (input.speedMph !== undefined) {
    if (!isPositiveFinite(input.speedMph)) {
      return { ok: false, error: 'speedMph must be a positive finite number' };
    }
    speedMps = input.speedMph / MPS_TO_MPH;
  } else if (input.paceText !== undefined) {
    const parsed = parseStrictPaceText(input.paceText);
    if (!parsed) {
      return {
        ok: false,
        error:
          'paceText must be formatted like "4:40/km", "7:30/mi", "1:40/100m", or "1:35/100yd" with valid seconds 00-59',
      };
    }
    speedMps = parsed.speedMps;
  } else {
    const dist = resolveDistanceMeters(input.distanceMeters, input.racePreset);
    if (dist.ok === false) return dist;
    if (dist.value > 500_000) {
      return {
        ok: false,
        error: 'distanceMeters must be between 1 and 500000 meters',
      };
    }
    const time = resolveTimeSeconds(input.timeSeconds, input.timeText);
    if (time.ok === false) return time;
    if (time.value > 172_800) {
      return {
        ok: false,
        error: 'timeSeconds must be between 1 and 172800 seconds',
      };
    }
    speedMps = dist.value / time.value;
  }

  if (
    !Number.isFinite(speedMps) ||
    speedMps < MIN_SPEED_MPS ||
    speedMps > MAX_SPEED_MPS
  ) {
    return {
      ok: false,
      error: `Computed speed (${Number.isFinite(speedMps) ? roundTo(speedMps, 4) : String(speedMps)} m/s) is outside supported bounds [${MIN_SPEED_MPS}, ${MAX_SPEED_MPS}] m/s`,
    };
  }

  let inclinePercent: number | undefined;
  if (input.inclinePercent !== undefined) {
    if (sportType !== 'RUN') {
      return {
        ok: false,
        error:
          'inclinePercent treadmill equivalence is only supported for sportType="RUN"',
      };
    }
    if (
      typeof input.inclinePercent !== 'number' ||
      !Number.isFinite(input.inclinePercent) ||
      input.inclinePercent < -15 ||
      input.inclinePercent > 30
    ) {
      return {
        ok: false,
        error: 'inclinePercent must be a finite number between -15 and 30',
      };
    }
    inclinePercent = input.inclinePercent;
  }

  let splitDistancesMeters: number[] | undefined;
  if (input.splitDistancesMeters !== undefined) {
    if (
      !Array.isArray(input.splitDistancesMeters) ||
      input.splitDistancesMeters.length === 0 ||
      input.splitDistancesMeters.length > 10 ||
      input.splitDistancesMeters.some(
        (d) => !isPositiveFinite(d) || d > 500_000,
      )
    ) {
      return {
        ok: false,
        error:
          'splitDistancesMeters must be an array of 1–10 positive finite distances (<= 500000 m)',
      };
    }
    splitDistancesMeters = input.splitDistancesMeters;
  }

  return {
    ok: true,
    sportType,
    speedMps,
    ...(inclinePercent !== undefined ? { inclinePercent } : {}),
    ...(splitDistancesMeters ? { splitDistancesMeters } : {}),
  };
}

function resolveRaceEquivalentsInput(input: CalcTrainingMathInput):
  | {
      ok: true;
      distanceMeters: number;
      timeSeconds: number;
      riegelExponent: number;
      fitnessIndex: number;
    }
  | { ok: false; error: string } {
  const sportType = resolveSport(input.sportType);
  if (sportType !== 'RUN') {
    return {
      ok: false,
      error:
        'race_equivalents currently supports RUN performances only (omit sportType or pass "RUN")',
    };
  }
  const dist = resolveDistanceMeters(input.distanceMeters, input.racePreset);
  if (dist.ok === false) return dist;
  if (dist.value < MIN_RACE_DISTANCE_M || dist.value > MAX_RACE_DISTANCE_M) {
    return {
      ok: false,
      error: `distanceMeters must be between ${MIN_RACE_DISTANCE_M} and ${MAX_RACE_DISTANCE_M} meters`,
    };
  }
  const time = resolveTimeSeconds(input.timeSeconds, input.timeText);
  if (time.ok === false) return time;
  if (time.value < MIN_RACE_TIME_S || time.value > MAX_RACE_TIME_S) {
    return {
      ok: false,
      error: `timeSeconds must be between ${MIN_RACE_TIME_S} and ${MAX_RACE_TIME_S} seconds`,
    };
  }

  let riegelExponent = DEFAULT_RIEGEL_EXPONENT;
  if (input.riegelExponent !== undefined) {
    if (
      typeof input.riegelExponent !== 'number' ||
      !Number.isFinite(input.riegelExponent) ||
      input.riegelExponent < MIN_RIEGEL_EXPONENT ||
      input.riegelExponent > MAX_RIEGEL_EXPONENT
    ) {
      return {
        ok: false,
        error: `riegelExponent must be a finite number between ${MIN_RIEGEL_EXPONENT} and ${MAX_RIEGEL_EXPONENT}`,
      };
    }
    riegelExponent = input.riegelExponent;
  }

  const speedMps = dist.value / time.value;
  if (!Number.isFinite(speedMps) || speedMps < 1.0 || speedMps > 9.5) {
    return {
      ok: false,
      error: `Input race pace (${Number.isFinite(speedMps) ? roundTo(speedMps, 2) : 'invalid'} m/s) is outside the supported running model range [1.0, 9.5] m/s`,
    };
  }

  const fitnessIndex = computeRunningFitnessIndex(dist.value, time.value);
  if (
    !Number.isFinite(fitnessIndex) ||
    fitnessIndex < MIN_FITNESS_INDEX ||
    fitnessIndex > MAX_FITNESS_INDEX
  ) {
    return {
      ok: false,
      error: `Input race performance yields a running fitness index (${Number.isFinite(fitnessIndex) ? roundTo(fitnessIndex, 1) : 'invalid'}) outside the supported physiological model range [${MIN_FITNESS_INDEX}, ${MAX_FITNESS_INDEX}]`,
    };
  }

  return {
    ok: true,
    distanceMeters: dist.value,
    timeSeconds: time.value,
    riegelExponent,
    fitnessIndex,
  };
}

function buildSplitEntry(
  label: string,
  distanceMeters: number,
  speedMps: number,
): SplitSummary {
  const timeSeconds = roundTo(distanceMeters / speedMps, 1);
  return {
    label,
    distanceMeters,
    timeSeconds,
    displayTime:
      formatDurationHms(timeSeconds) ?? `${Math.round(timeSeconds)}s`,
  };
}

function buildPredictionEntry(
  distanceMeters: number,
  timeSeconds: number,
): RacePredictionEntry {
  const roundedSec = Math.round(timeSeconds);
  const speedMps = distanceMeters / roundedSec;
  return {
    distanceMeters,
    timeSeconds: roundedSec,
    displayTime: formatDurationHms(roundedSec) ?? `${roundedSec}s`,
    pacePerKm:
      formatPaceFromSpeedMps(speedMps, 'RUN', 'METRIC') ??
      `${roundTo(1000 / speedMps, 1)} s/km`,
    pacePerMi:
      formatPaceFromSpeedMps(speedMps, 'RUN', 'IMPERIAL') ??
      `${roundTo(METERS_PER_MILE / speedMps, 1)} s/mi`,
  };
}

export function computeTrainingMath(
  input: CalcTrainingMathInput,
  preferredUnitSystem: PaceUnitSystem = 'METRIC',
): CalcTrainingMathOutput {
  if (input.mode === 'pace_speed') {
    const resolved = resolvePaceSpeedInput(input);
    if (resolved.ok === false) {
      throw new Error(resolved.error);
    }
    const { sportType, speedMps, inclinePercent, splitDistancesMeters } =
      resolved;
    const paceSecPerKm = roundTo(1000 / speedMps, 2);
    const paceSecPerMi = roundTo(METERS_PER_MILE / speedMps, 2);
    const paceSecPer100m = roundTo(100 / speedMps, 2);
    const paceSecPer100yd = roundTo(METERS_PER_100YD / speedMps, 2);

    const defaultSplits: Array<{ label: string; distanceMeters: number }> =
      sportType === 'SWIM'
        ? [
            { label: '100m', distanceMeters: 100 },
            { label: '400m', distanceMeters: 400 },
            { label: '1000m', distanceMeters: 1000 },
            { label: '1500m', distanceMeters: 1500 },
          ]
        : sportType === 'CYCLING'
          ? [
              { label: '10K', distanceMeters: 10_000 },
              { label: '20K', distanceMeters: 20_000 },
              { label: '40K', distanceMeters: 40_000 },
              { label: '100K', distanceMeters: 100_000 },
            ]
          : [
              { label: '1K', distanceMeters: 1000 },
              { label: '1mi', distanceMeters: METERS_PER_MILE },
              { label: '5K', distanceMeters: 5000 },
              { label: '10K', distanceMeters: 10_000 },
              { label: 'HM', distanceMeters: 21_097.5 },
              { label: 'FM', distanceMeters: 42_195 },
            ];

    const splits = splitDistancesMeters
      ? splitDistancesMeters.map((dist) =>
          buildSplitEntry(
            dist >= 1000 && dist % 1000 === 0
              ? `${dist / 1000}K`
              : `${roundTo(dist, 1)}m`,
            dist,
            speedMps,
          ),
        )
      : defaultSplits.map((item) =>
          buildSplitEntry(item.label, item.distanceMeters, speedMps),
        );

    let treadmillEquivalent:
      | Extract<
          CalcTrainingMathOutput,
          { mode: 'pace_speed' }
        >['treadmillEquivalent']
      | undefined;
    if (inclinePercent !== undefined) {
      // ACSM running oxygen cost equivalence: VO2 = 0.2*v + 0.9*v*grade + 3.5
      // Flat equivalent speed v_flat satisfies 0.2*v_flat = (0.2 + 0.9*grade)*v.
      const grade = inclinePercent / 100;
      const gradeMultiplier = Math.max(0.5, 1 + 4.5 * grade);
      const flatSpeedMps = Math.min(
        MAX_SPEED_MPS,
        Math.max(MIN_SPEED_MPS, speedMps * gradeMultiplier),
      );
      treadmillEquivalent = {
        inclinePercent,
        flatEquivalentSpeedMps: roundTo(flatSpeedMps, 4),
        flatEquivalentSpeedKmh: roundTo(flatSpeedMps * MPS_TO_KMH, 2),
        flatEquivalentSpeedMph: roundTo(flatSpeedMps * MPS_TO_MPH, 2),
        flatEquivalentPacePerKm:
          formatPaceFromSpeedMps(flatSpeedMps, 'RUN', 'METRIC') ?? '—',
        flatEquivalentPacePerMi:
          formatPaceFromSpeedMps(flatSpeedMps, 'RUN', 'IMPERIAL') ?? '—',
        method: 'ACSM running incline metabolic equivalence',
      };
    }

    return {
      kind: 'calc_training_math',
      mode: 'pace_speed',
      sportType,
      speedMps: roundTo(speedMps, 4),
      speedKmh: roundTo(speedMps * MPS_TO_KMH, 2),
      speedMph: roundTo(speedMps * MPS_TO_MPH, 2),
      paceSecPerKm,
      pacePerKm: formatPaceFromSpeedMps(speedMps, 'RUN', 'METRIC') ?? '—',
      paceSecPerMi,
      pacePerMi: formatPaceFromSpeedMps(speedMps, 'RUN', 'IMPERIAL') ?? '—',
      paceSecPer100m,
      pacePer100m:
        formatPaceFromSpeedMps(speedMps, 'SWIM', 'METRIC', 'METER') ?? '—',
      paceSecPer100yd,
      pacePer100yd:
        formatPaceFromSpeedMps(speedMps, 'SWIM', 'IMPERIAL', 'YARD') ?? '—',
      splits,
      ...(treadmillEquivalent ? { treadmillEquivalent } : {}),
    };
  }

  const resolved = resolveRaceEquivalentsInput(input);
  if (resolved.ok === false) {
    throw new Error(resolved.error);
  }
  const { distanceMeters, timeSeconds, riegelExponent, fitnessIndex } =
    resolved;
  const inputSpeedMps = distanceMeters / timeSeconds;
  const unitSystem: PaceUnitSystem = input.unitSystem ?? preferredUnitSystem;

  const predictDistance = (targetDist: number): RacePredictionEntry => {
    const predictedSec = predictRaceTime(fitnessIndex, targetDist);
    if (!predictedSec || !Number.isFinite(predictedSec) || predictedSec <= 0) {
      throw new Error(`Unable to compute equivalent time for ${targetDist}m`);
    }
    return buildPredictionEntry(targetDist, predictedSec);
  };

  const predictRiegel = (targetDist: number): RacePredictionEntry => {
    const predictedSec =
      timeSeconds * Math.pow(targetDist / distanceMeters, riegelExponent);
    return buildPredictionEntry(targetDist, predictedSec);
  };

  const generatedZones = generatePaceZonesFromProfile(
    {
      vo2max: fitnessIndex,
      paceZoneModel: PaceZoneModel.DANIELS,
    },
    SportType.RUN,
  );
  const trainingPaces = (generatedZones?.zones ?? []).map((zone, idx) => {
    const formatted = formatPaceZoneBoundary(zone.min, zone.max, {
      sportType: 'RUN',
      unitSystem,
    });
    return {
      level: zone.order ?? idx + 1,
      name: zone.name ?? `Z${idx + 1}`,
      displayRange: formatted.displayRange ?? '—',
      ...(formatted.paceRangePerKm
        ? { paceRangePerKm: formatted.paceRangePerKm }
        : {}),
      ...(formatted.paceRangePerMi
        ? { paceRangePerMi: formatted.paceRangePerMi }
        : {}),
    };
  });

  return {
    kind: 'calc_training_math',
    mode: 'race_equivalents',
    sportType: 'RUN',
    confidence: 'MODEL_ESTIMATE',
    inputSummary: {
      distanceMeters: roundTo(distanceMeters, 1),
      timeSeconds: roundTo(timeSeconds, 1),
      displayTime:
        formatDurationHms(timeSeconds) ?? `${Math.round(timeSeconds)}s`,
      pacePerKm: formatPaceFromSpeedMps(inputSpeedMps, 'RUN', 'METRIC') ?? '—',
      pacePerMi:
        formatPaceFromSpeedMps(inputSpeedMps, 'RUN', 'IMPERIAL') ?? '—',
    },
    fitnessIndex: roundTo(fitnessIndex, 1),
    fitnessIndexLabel: 'Effective running fitness index (aerobic pace model)',
    predictions: {
      '5K': predictDistance(5000),
      '10K': predictDistance(10_000),
      HM: predictDistance(21_097.5),
      FM: predictDistance(42_195),
    },
    riegelExponent,
    riegelPredictions: {
      '5K': predictRiegel(5000),
      '10K': predictRiegel(10_000),
      HM: predictRiegel(21_097.5),
      FM: predictRiegel(42_195),
    },
    trainingPaces,
    caveats: [
      'Model estimate derived from a single race/time-trial performance; assumes comparable aerobic endurance volume, pacing execution, flat course, and mild weather.',
      'Longer-distance predictions (e.g. half marathon and marathon from a 5K/10K) require specific long-run endurance preparation and are not guaranteed race outcomes.',
      'This running fitness index is not directly comparable to a laboratory or watch VO2max measurement.',
    ],
  };
}

export const calcTrainingMathTool: AiToolDef<
  CalcTrainingMathInput,
  CalcTrainingMathOutput
> = buildAiTool({
  name: 'calc.training_math',
  aliases: ['training.math', 'calc.pace_speed'],
  kind: 'read',
  isReadOnly: true,
  isConcurrencySafe: true,
  cost: 'low',
  maxResultChars: 6_000,
  searchHint:
    'pace speed conversion treadmill incline split time race equivalent prediction 5k 10k half marathon',
  description:
    'Pure, read-only deterministic training math calculator (zero database access). Use mode="pace_speed" to convert between m/s, km/h, mph, min:sec/km, min:sec/mi, min:sec/100m, min:sec/100yd, distance+time, treadmill incline equivalence, and split tables. Use mode="race_equivalents" to compute aerobic-model and Riegel equivalent race times (5K/10K/HM/FM) and reference running training paces from a valid race result. Always use this instead of mental math.',
  isEnabled: async (ctx) => hasSignedInUser(ctx),
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['mode'],
    properties: {
      mode: {
        type: 'string',
        enum: ['pace_speed', 'race_equivalents'],
        description:
          'pace_speed for bidirectional pace/speed/split/treadmill conversions; race_equivalents for equivalent race finish times and suggested running training paces.',
      },
      sportType: {
        type: 'string',
        enum: ['RUN', 'CYCLING', 'SWIM'],
        description:
          'Optional sport type (defaults to RUN; race_equivalents supports RUN only).',
      },
      unitSystem: {
        type: 'string',
        enum: ['METRIC', 'IMPERIAL'],
        description:
          'Optional display unit preference for training pace ranges.',
      },
      speedMps: {
        type: 'number',
        description: 'Speed in meters per second (0.2–20 m/s) for pace_speed.',
      },
      speedKmh: {
        type: 'number',
        description: 'Speed in km/h (0.72–72 km/h) for pace_speed.',
      },
      speedMph: {
        type: 'number',
        description: 'Speed in mph for pace_speed.',
      },
      paceText: {
        type: 'string',
        maxLength: 64,
        description:
          'Human pace string with unit suffix, e.g. "4:40/km", "7:30/mi", "1:40/100m", "1:35/100yd" (seconds must be 00–59).',
      },
      distanceMeters: {
        type: 'number',
        description:
          'Distance in meters (400–100000 for race_equivalents; 1–500000 for pace_speed).',
      },
      racePreset: {
        type: 'string',
        enum: ['1500M', '1MI', '3K', '5K', '10K', '15K', '10MI', 'HM', 'FM'],
        description:
          'Standard race distance preset (alternative to distanceMeters).',
      },
      timeSeconds: {
        type: 'number',
        description: 'Elapsed net time in seconds (alternative to timeText).',
      },
      timeText: {
        type: 'string',
        maxLength: 64,
        description:
          'Elapsed net time as "mm:ss" or "hh:mm:ss" with valid minutes/seconds 00–59 (alternative to timeSeconds).',
      },
      inclinePercent: {
        type: 'number',
        description:
          'Optional treadmill incline percentage (-15 to 30, RUN only) to also compute flat-equivalent running speed/pace.',
      },
      splitDistancesMeters: {
        type: 'array',
        maxItems: 10,
        items: { type: 'number' },
        description:
          'Optional custom split distances in meters (up to 10 items) for pace_speed.',
      },
      riegelExponent: {
        type: 'number',
        description:
          'Optional Riegel endurance exponent (1.02–1.15, default 1.06) for race_equivalents.',
      },
    },
  },
  validateInput: (_ctx, input) => {
    if (
      !input ||
      (input.mode !== 'pace_speed' && input.mode !== 'race_equivalents')
    ) {
      return aiToolError(
        'mode must be "pace_speed" or "race_equivalents"',
        'INVALID_INPUT',
      );
    }
    const check =
      input.mode === 'pace_speed'
        ? resolvePaceSpeedInput(input)
        : resolveRaceEquivalentsInput(input);
    if (check.ok === false) {
      return aiToolError(check.error, 'INVALID_INPUT');
    }
    return { ok: true };
  },
  summarizeForModel: ({ output }) => output,
  execute: async (ctx, input) => {
    const unitSystem: PaceUnitSystem =
      input.unitSystem ??
      (ctx.session?.user?.id &&
      typeof ctx.userService?.getUnitSystem === 'function'
        ? await ctx.userService
            .getUnitSystem(ctx.session.user.id)
            .catch((): PaceUnitSystem => 'METRIC')
        : 'METRIC');
    return computeTrainingMath(input, unitSystem);
  },
});
