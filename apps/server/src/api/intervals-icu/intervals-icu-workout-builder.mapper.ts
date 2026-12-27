/// <reference lib="es2022.intl" />

import { createHash } from 'node:crypto';
import type { IntervalsIcuEventPayload } from '@/integrations/intervals-icu/intervals-icu.client';
import type { PlanDeliverySnapshot } from '@/api/plan/application/plan-delivery-read.service';
import type {
  EndurancePlanBlock,
  EnduranceWorkRestStep,
  EnduranceWorkoutStepTarget,
} from '@shared/endurance-workout-ir';
import type {
  StrengthExerciseIrV1,
  StrengthLoadV1,
  StrengthPrescriptionV1,
  StrengthSetGroupIrV1,
  StrengthWorkoutIrV1,
} from '@shared/strength-workout-ir';

export const INTERVALS_WORKOUT_ADAPTER_VERSION = 'intervals-v2';
export const INTERVALS_EXTERNAL_ID_PREFIX = 'trainingloadai:workout:';
export const LEGACY_INTERVALS_EXTERNAL_ID_PREFIX =
  'trainingload.ai:plan_workout:';
export const INTERVALS_MAX_NAME_LENGTH = 200;
export const INTERVALS_MAX_DESCRIPTION_LENGTH = 4000;
export const METERS_PER_MILE = 1609.344;
export const METERS_PER_YARD = 0.9144;
export const METERS_PER_100_YARDS = 91.44;

export type IntervalsUnitSystem = 'METRIC' | 'IMPERIAL';

export type IntervalsWorkoutIssue = {
  code: string;
  path: string;
  severity: 'ERROR' | 'WARNING';
};

export type IntervalsWorkoutMapperOptions = {
  unitSystem?: IntervalsUnitSystem;
  poolLength?: number | null;
  poolLengthUnit?: 'METER' | 'YARD' | null;
  /** Optional athlete LTHR (bpm) for translating bpm HR targets into % LTHR. */
  lthr?: number | null;
  /** Optional athlete max HR (bpm) for translating bpm HR targets into % HR. */
  maxHr?: number | null;
  planTitle?: string | null;
};

export type IntervalsMappedWorkout = {
  status: 'LOSSLESS' | 'DEGRADED' | 'UNSUPPORTED';
  adapterVersion: string;
  payload: IntervalsIcuEventPayload | null;
  payloadHash: string;
  issues: IntervalsWorkoutIssue[];
};

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B\uFEFF]/g;

const GRAPHEME_SEGMENTER =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('en', { granularity: 'grapheme' })
    : null;

const SPORT_DEFAULT_NAMES: Record<string, string> = {
  Run: 'Running Workout',
  Ride: 'Cycling Workout',
  Swim: 'Swim Workout',
  WeightTraining: 'Strength Workout',
  Yoga: 'Stretching & Mobility',
  Workout: 'Workout',
};

const SWIM_STROKE_LABELS: Record<string, string> = {
  FREESTYLE: 'Freestyle',
  BREASTSTROKE: 'Breaststroke',
  BACKSTROKE: 'Backstroke',
  BUTTERFLY: 'Butterfly',
  MEDLEY: 'IM',
  DRILL: 'Drill',
};

const SWIM_TRAINING_TYPE_LABELS: Record<string, string> = {
  KICK: 'Kick',
  PULL: 'Pull',
  DRILL: 'Drill',
};

const SWIM_EQUIPMENT_LABELS: Record<string, string> = {
  FINS: 'Fins',
  KICKBOARD: 'Kickboard',
  PADDLES: 'Paddles',
  PULL_BUOY: 'Pull Buoy',
  SNORKEL: 'Snorkel',
};

function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function externalIdForIntervalsWorkout(workoutId: string): string {
  return `${INTERVALS_EXTERNAL_ID_PREFIX}${workoutId}`;
}

export function legacyExternalIdForIntervalsWorkout(workoutId: string): string {
  return `${LEGACY_INTERVALS_EXTERNAL_ID_PREFIX}${workoutId}`;
}

export function isIntervalsManagedExternalId(
  value?: string | null,
): boolean {
  if (!value) return false;
  return (
    value.startsWith(INTERVALS_EXTERNAL_ID_PREFIX) ||
    value.startsWith(LEGACY_INTERVALS_EXTERNAL_ID_PREFIX)
  );
}

export function workoutIdFromIntervalsExternalId(
  value?: string | null,
): string | null {
  if (!value) return null;
  if (value.startsWith(INTERVALS_EXTERNAL_ID_PREFIX)) {
    return value.slice(INTERVALS_EXTERNAL_ID_PREFIX.length).trim() || null;
  }
  if (value.startsWith(LEGACY_INTERVALS_EXTERNAL_ID_PREFIX)) {
    return (
      value.slice(LEGACY_INTERVALS_EXTERNAL_ID_PREFIX.length).trim() || null
    );
  }
  return null;
}

/**
 * Truncates text at UTF-16 grapheme boundaries without splitting surrogate pairs or ZWJ emoji.
 */
export function truncateGraphemeSafe(
  text: string,
  maxLength: number,
  onTruncate?: () => void,
): string {
  if (text.length <= maxLength) return text;
  onTruncate?.();
  const limit = Math.max(1, maxLength - 1);
  if (!GRAPHEME_SEGMENTER) {
    let sliced = text.slice(0, limit);
    if (sliced.length > 0) {
      const lastCode = sliced.charCodeAt(sliced.length - 1);
      if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
        sliced = sliced.slice(0, -1);
      }
    }
    return `${sliced.replace(/\u200D+$/g, '').trimEnd()}…`;
  }
  let out = '';
  for (const seg of GRAPHEME_SEGMENTER.segment(text)) {
    if (out.length + seg.segment.length > limit) break;
    out += seg.segment;
  }
  return `${out.replace(/\u200D+$/g, '').trimEnd()}…`;
}

export function normalizeIntervalsWorkoutName(
  raw: string | null | undefined,
  intervalsType: string,
  hooks?: {
    onEmptyFallback?: () => void;
    onTruncate?: () => void;
  },
): string {
  const cleaned = String(raw ?? '')
    .replace(CONTROL_CHARS_RE, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!cleaned) {
    hooks?.onEmptyFallback?.();
    return SPORT_DEFAULT_NAMES[intervalsType] ?? 'Workout';
  }
  return truncateGraphemeSafe(
    cleaned,
    INTERVALS_MAX_NAME_LENGTH,
    hooks?.onTruncate,
  );
}

export function normalizeIntervalsDescription(
  raw: string | null | undefined,
  maxLength = INTERVALS_MAX_DESCRIPTION_LENGTH,
  onTruncate?: () => void,
): string {
  const cleaned = String(raw ?? '')
    .replace(CONTROL_CHARS_RE, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\t+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return truncateGraphemeSafe(cleaned, maxLength, onTruncate);
}

export function mapIntervalsSportTypeOutbound(
  snapshot: Pick<PlanDeliverySnapshot, 'sportType' | 'structure'>,
  onFallback?: () => void,
): string {
  if (
    snapshot.structure.kind === 'STRENGTH' ||
    snapshot.sportType === 'STRENGTH'
  ) {
    return 'WeightTraining';
  }
  switch (snapshot.sportType) {
    case 'RUN':
      return 'Run';
    case 'CYCLING':
      return 'Ride';
    case 'SWIM':
      return 'Swim';
    case 'STRETCHING':
      return 'Yoga';
    case 'UNKNOWN':
      onFallback?.();
      return 'Workout';
    default:
      onFallback?.();
      return 'Workout';
  }
}

export function formatIntervalsDuration(totalSeconds: number): string {
  const rounded = Math.max(1, Math.round(totalSeconds));
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  let out = '';
  if (hours > 0) out += `${hours}h`;
  if (minutes > 0) out += `${minutes}m`;
  if (seconds > 0 || !out) out += `${seconds}s`;
  return out;
}

function formatCompactDecimal(value: number, maxDecimals = 2): string {
  const factor = 10 ** maxDecimals;
  const rounded = Math.round(value * factor) / factor;
  return String(rounded);
}

function formatPaceClock(secondsPerUnit: number): string {
  const rounded = Math.max(1, Math.round(secondsPerUnit));
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function convertDistanceToMeters(
  value: number | undefined,
  unit: string | undefined,
): number | null {
  if (!positive(value)) return null;
  switch ((unit ?? 'METERS').toUpperCase()) {
    case 'METERS':
    case 'M':
      return value;
    case 'KILOMETERS':
    case 'KM':
      return value * 1000;
    case 'YARDS':
    case 'YD':
    case 'Y':
      return value * METERS_PER_YARD;
    case 'MILES':
    case 'MI':
      return value * METERS_PER_MILE;
    default:
      return null;
  }
}

function formatDistanceToken(params: {
  value: number | undefined;
  unit: string | undefined;
  isSwim: boolean;
  poolLengthUnit: 'METER' | 'YARD';
  unitSystem: IntervalsUnitSystem;
}): string | null {
  const rawUnit = (params.unit ?? 'METERS').toUpperCase();
  const meters = convertDistanceToMeters(params.value, rawUnit);
  if (meters == null) return null;

  if (params.isSwim) {
    if (
      params.poolLengthUnit === 'YARD' ||
      rawUnit === 'YARDS' ||
      rawUnit === 'YD' ||
      rawUnit === 'Y'
    ) {
      const yards =
        rawUnit === 'YARDS' || rawUnit === 'YD' || rawUnit === 'Y'
          ? params.value!
          : meters / METERS_PER_YARD;
      return `${formatCompactDecimal(yards, 1)}y`;
    }
    return `${Math.round(meters)}mtr`;
  }

  if (rawUnit === 'MILES' || rawUnit === 'MI') {
    return `${formatCompactDecimal(params.value!, 2)}mi`;
  }
  if (rawUnit === 'YARDS' || rawUnit === 'YD' || rawUnit === 'Y') {
    return `${formatCompactDecimal(params.value!, 1)}y`;
  }
  if (params.unitSystem === 'IMPERIAL') {
    const miles = meters / METERS_PER_MILE;
    if (miles >= 0.25 && Math.abs(miles * 4 - Math.round(miles * 4)) < 0.02) {
      return `${formatCompactDecimal(miles, 2)}mi`;
    }
  }
  if (meters >= 1000 && meters % 100 === 0) {
    return `${formatCompactDecimal(meters / 1000, 2)}km`;
  }
  return `${Math.round(meters)}mtr`;
}

function formatEffortCue(
  intent: NonNullable<EnduranceWorkoutStepTarget['intensityIntent']>,
): string {
  const parts: string[] = [];
  if (intent.purpose?.trim()) {
    parts.push(intent.purpose.trim());
  } else if (intent.family && intent.family !== 'OTHER') {
    parts.push(
      intent.family
        .toLowerCase()
        .replace(/_/g, ' ')
        .replace(/^\w/, (c) => c.toUpperCase()),
    );
  }
  if (intent.auxiliaryRpe && positive(intent.auxiliaryRpe.low)) {
    const low = formatCompactDecimal(intent.auxiliaryRpe.low, 1);
    const high =
      positive(intent.auxiliaryRpe.high) &&
      intent.auxiliaryRpe.high !== intent.auxiliaryRpe.low
        ? formatCompactDecimal(intent.auxiliaryRpe.high, 1)
        : null;
    parts.push(high ? `RPE ${low}-${high}` : `RPE ${low}`);
  }
  return parts.join(' ');
}

/**
 * Sanitizes inline step cue text so it stays readable and cannot break step tokenization.
 */
function sanitizeStepLabel(raw: string): string {
  return raw
    .replace(CONTROL_CHARS_RE, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/^[-•*]+\s*/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function resolveSpeedPaceToken(
  meta: EnduranceWorkoutStepTarget,
  isSwim: boolean,
  poolLengthUnit: 'METER' | 'YARD',
  unitSystem: IntervalsUnitSystem,
): string | null {
  const rawLow = meta.value;
  const rawHigh = meta.valueHigh ?? meta.value;
  if (!positive(rawLow) || !positive(rawHigh)) return null;

  const unit = (meta.unit ?? '').trim().toLowerCase();

  const emitPace = (
    secA: number,
    secB: number,
    suffix: '/km' | '/mi' | '/100m' | '/100y',
  ) => {
    const faster = Math.min(secA, secB);
    const slower = Math.max(secA, secB);
    if (Math.round(faster) === Math.round(slower)) {
      return `${formatPaceClock(faster)}${suffix} Pace`;
    }
    return `${formatPaceClock(faster)}-${formatPaceClock(slower)}${suffix} Pace`;
  };

  if (unit === 'sec/km' || unit === 's/km' || unit === 'secs/km') {
    return emitPace(rawLow, rawHigh, '/km');
  }
  if (unit === 'sec/mi' || unit === 's/mi' || unit === 'secs/mi') {
    return emitPace(rawLow, rawHigh, '/mi');
  }
  if (unit === 'sec/100m' || unit === 's/100m' || unit === 'secs/100m') {
    return emitPace(rawLow, rawHigh, '/100m');
  }
  if (
    unit === 'sec/100yd' ||
    unit === 's/100yd' ||
    unit === 'sec/100y' ||
    unit === 's/100y' ||
    unit === 'secs/100y'
  ) {
    return emitPace(rawLow, rawHigh, '/100y');
  }

  // Convert speed (m/s, km/h, mph) to pace
  let mpsA: number | null = null;
  let mpsB: number | null = null;
  if (unit === 'm/s' || unit === 'mps') {
    mpsA = rawLow;
    mpsB = rawHigh;
  } else if (unit === 'km/h' || unit === 'kph') {
    mpsA = rawLow / 3.6;
    mpsB = rawHigh / 3.6;
  } else if (unit === 'mph') {
    mpsA = (rawLow * METERS_PER_MILE) / 3600;
    mpsB = (rawHigh * METERS_PER_MILE) / 3600;
  }
  if (!positive(mpsA) || !positive(mpsB)) return null;

  if (isSwim) {
    if (poolLengthUnit === 'YARD') {
      return emitPace(
        METERS_PER_100_YARDS / mpsA,
        METERS_PER_100_YARDS / mpsB,
        '/100y',
      );
    }
    return emitPace(100 / mpsA, 100 / mpsB, '/100m');
  }
  if (unit === 'mph' || unitSystem === 'IMPERIAL') {
    return emitPace(
      METERS_PER_MILE / mpsA,
      METERS_PER_MILE / mpsB,
      '/mi',
    );
  }
  return emitPace(1000 / mpsA, 1000 / mpsB, '/km');
}

function resolveHeartRateTarget(
  meta: EnduranceWorkoutStepTarget,
  options: IntervalsWorkoutMapperOptions,
  onBpmTextOnly: () => void,
): { token: string | null; labelCue: string | null } {
  const rawLow = meta.value;
  const rawHigh = meta.valueHigh ?? meta.value;
  const unit = (meta.unit ?? '').trim().toLowerCase();
  const basis = asRecord(meta.zoneBasis);
  const basisKind = String(basis.basis ?? '').toUpperCase();

  if (unit === '%' || unit === '%lthr' || unit === '%hr') {
    if (!positive(rawLow) || !positive(rawHigh)) {
      return { token: null, labelCue: null };
    }
    const low = Math.round(Math.min(rawLow, rawHigh));
    const high = Math.round(Math.max(rawLow, rawHigh));
    const suffix =
      unit === '%hr' || basisKind === 'MAX_HR' ? '% HR' : '% LTHR';
    return {
      token: low === high ? `${low}${suffix}` : `${low}-${high}${suffix}`,
      labelCue: null,
    };
  }

  if (unit === 'bpm' || (!unit && positive(rawLow))) {
    if (!positive(rawLow) || !positive(rawHigh)) {
      return { token: null, labelCue: null };
    }
    const low = Math.round(Math.min(rawLow, rawHigh));
    const high = Math.round(Math.max(rawLow, rawHigh));
    const bpmText = low === high ? `${low} bpm` : `${low}-${high} bpm`;

    const basisLthr =
      positive(basis.lthr)
        ? basis.lthr
        : positive(basis.thresholdHr)
          ? basis.thresholdHr
          : positive(options.lthr)
            ? options.lthr
            : null;
    if (basisLthr) {
      const lowPct = Math.max(30, Math.round((low / basisLthr) * 100));
      const highPct = Math.max(lowPct, Math.round((high / basisLthr) * 100));
      return {
        token:
          lowPct === highPct
            ? `${lowPct}% LTHR`
            : `${lowPct}-${highPct}% LTHR`,
        labelCue: `HR ${bpmText}`,
      };
    }

    const basisMaxHr = positive(basis.maxHr)
      ? basis.maxHr
      : positive(options.maxHr)
        ? options.maxHr
        : null;
    if (basisMaxHr) {
      const lowPct = Math.max(30, Math.round((low / basisMaxHr) * 100));
      const highPct = Math.max(lowPct, Math.round((high / basisMaxHr) * 100));
      return {
        token: lowPct === highPct ? `${lowPct}% HR` : `${lowPct}-${highPct}% HR`,
        labelCue: `HR ${bpmText}`,
      };
    }

    if (
      typeof meta.zoneIndex === 'number' &&
      Number.isInteger(meta.zoneIndex) &&
      meta.zoneIndex >= 1 &&
      meta.zoneIndex <= 7
    ) {
      return {
        token: `Z${meta.zoneIndex} HR`,
        labelCue: `HR ${bpmText}`,
      };
    }

    onBpmTextOnly();
    return {
      token: null,
      labelCue: `HR ${bpmText}`,
    };
  }

  if (
    typeof meta.zoneIndex === 'number' &&
    Number.isInteger(meta.zoneIndex) &&
    meta.zoneIndex >= 1 &&
    meta.zoneIndex <= 7
  ) {
    return { token: `Z${meta.zoneIndex} HR`, labelCue: null };
  }

  return { token: null, labelCue: null };
}

function resolvePowerTargetToken(meta: EnduranceWorkoutStepTarget): string | null {
  const rawLow = meta.value;
  const rawHigh = meta.valueHigh ?? meta.value;
  const unit = (meta.unit ?? '').trim().toLowerCase();
  if (!positive(rawLow) || !positive(rawHigh)) {
    if (
      typeof meta.zoneIndex === 'number' &&
      Number.isInteger(meta.zoneIndex) &&
      meta.zoneIndex >= 1 &&
      meta.zoneIndex <= 7
    ) {
      return `Z${meta.zoneIndex}`;
    }
    return null;
  }
  const low = Math.round(Math.min(rawLow, rawHigh));
  const high = Math.round(Math.max(rawLow, rawHigh));
  if (unit === 'w' || unit === 'watts') {
    return low === high ? `${low}w` : `${low}-${high}w`;
  }
  if (unit === '%' || unit === '%ftp') {
    return low === high ? `${low}%` : `${low}-${high}%`;
  }
  return low === high ? `${low}w` : `${low}-${high}w`;
}

function resolveCadenceTargetToken(
  meta: EnduranceWorkoutStepTarget,
): string | null {
  const rawLow = meta.value;
  const rawHigh = meta.valueHigh ?? meta.value;
  if (!positive(rawLow) || !positive(rawHigh)) return null;
  const low = Math.round(Math.min(rawLow, rawHigh));
  const high = Math.round(Math.max(rawLow, rawHigh));
  // Intervals.icu parser accepts "rpm" for both cycling and running cadence (ignores "spm").
  return low === high ? `${low}rpm` : `${low}-${high}rpm`;
}

function formatStrengthPrescription(prescription: StrengthPrescriptionV1): string {
  if (prescription.kind === 'TIME') {
    return `${Math.max(1, Math.round(prescription.durationSeconds))}s`;
  }
  if (prescription.amrap) {
    return prescription.repsMin > 0 ? `${prescription.repsMin}+ AMRAP` : 'AMRAP';
  }
  if (prescription.repsMin === prescription.repsMax) {
    return `${prescription.repsMin} reps`;
  }
  return `${prescription.repsMin}-${prescription.repsMax} reps`;
}

function formatStrengthLoad(load: StrengthLoadV1): string | null {
  switch (load.kind) {
    case 'ABSOLUTE':
      return `${formatCompactDecimal(load.value, 1)}${load.unit.toLowerCase()}`;
    case 'BODYWEIGHT':
      return 'bodyweight';
    case 'BODYWEIGHT_OFFSET': {
      const sign = load.direction === 'ASSISTED' ? '-' : '+';
      return `bodyweight ${sign}${formatCompactDecimal(load.value, 1)}${load.unit.toLowerCase()}`;
    }
    case 'PERCENT_1RM':
      return `${formatCompactDecimal(load.value, 0)}% 1RM`;
    case 'OPEN':
    default:
      return null;
  }
}

function formatStrengthSetGroup(group: StrengthSetGroupIrV1): string {
  const prefix =
    group.setType === 'WARMUP'
      ? 'Warmup '
      : group.setType === 'FAILURE'
        ? 'To failure '
        : group.setType === 'DROP'
          ? 'Drop set '
          : '';
  const prescription = formatStrengthPrescription(group.prescription);
  const load = formatStrengthLoad(group.load);
  const details: string[] = [];
  if (group.effort) {
    details.push(
      `${group.effort.kind} ${formatCompactDecimal(group.effort.value, 1)}`,
    );
  }
  if (positive(group.restSeconds)) {
    details.push(`rest ${Math.max(1, Math.round(group.restSeconds))}s`);
  }
  // Use Unicode "×" (not ASCII "4x") so Intervals.icu never mistakes strength sets for an endurance repeat header.
  const core = `${prefix}${group.setCount}×${prescription}${load ? ` @ ${load}` : ''}`;
  return details.length ? `${core} (${details.join(', ')})` : core;
}

function estimateStrengthDurationSeconds(
  structure: StrengthWorkoutIrV1,
): number | null {
  if (positive(structure.durationSeconds)) {
    return Math.round(structure.durationSeconds);
  }
  let total = 0;
  for (const exercise of structure.exercises) {
    for (const group of exercise.setGroups) {
      const sets = Math.max(1, group.setCount);
      const workSec =
        group.prescription.kind === 'TIME'
          ? Math.max(15, group.prescription.durationSeconds)
          : Math.max(30, group.prescription.repsMin * 4);
      const restSec = positive(group.restSeconds) ? group.restSeconds : 60;
      total += sets * (workSec + restSec);
    }
  }
  return total > 0 ? Math.round(total) : null;
}

function formatStrengthExerciseLines(
  exercises: StrengthExerciseIrV1[],
): string[] {
  const lines: string[] = [];
  exercises.forEach((exercise, index) => {
    const title = sanitizeStepLabel(exercise.name || exercise.exerciseCode || 'Exercise');
    const setsText = exercise.setGroups
      .map((group) => formatStrengthSetGroup(group))
      .join('; ');
    const note = exercise.notes ? sanitizeStepLabel(exercise.notes) : '';
    const line = `${title}${setsText ? `: ${setsText}` : ''}${note ? ` — ${note}` : ''}`;
    lines.push(line);
  });
  return lines;
}

function canonicalPayloadHash(payload: IntervalsIcuEventPayload): string {
  const canonical = {
    adapterVersion: INTERVALS_WORKOUT_ADAPTER_VERSION,
    category: payload.category ?? 'WORKOUT',
    type: payload.type ?? null,
    start_date_local: payload.start_date_local ?? null,
    name: payload.name ?? null,
    description: payload.description ?? null,
    moving_time: payload.moving_time ?? null,
    external_id: payload.external_id ?? null,
  };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export function mapIntervalsWorkout(
  snapshot: PlanDeliverySnapshot,
  options: IntervalsWorkoutMapperOptions = {},
): IntervalsMappedWorkout {
  const issues: IntervalsWorkoutIssue[] = [];
  const addIssue = (
    code: string,
    path: string,
    severity: 'ERROR' | 'WARNING' = 'ERROR',
  ) => issues.push({ code, path, severity });

  const unitSystem: IntervalsUnitSystem = options.unitSystem ?? 'METRIC';
  const intervalsType = mapIntervalsSportTypeOutbound(snapshot, () =>
    addIssue('SPORT_MAPPED_TO_WORKOUT', 'sportType', 'WARNING'),
  );
  const isSwim = intervalsType === 'Swim';

  const name = normalizeIntervalsWorkoutName(snapshot.name, intervalsType, {
    onEmptyFallback: () => addIssue('TITLE_EMPTY_FALLBACK', 'name', 'WARNING'),
    onTruncate: () => addIssue('TITLE_TRUNCATED', 'name', 'WARNING'),
  });

  const resolvedPoolLength = positive(snapshot.poolLength)
    ? snapshot.poolLength
    : positive(options.poolLength)
      ? options.poolLength
      : 25;
  const resolvedPoolUnit: 'METER' | 'YARD' =
    snapshot.poolLengthUnit === 'YARD' || snapshot.poolLengthUnit === 'METER'
      ? snapshot.poolLengthUnit
      : options.poolLengthUnit === 'YARD' || options.poolLengthUnit === 'METER'
        ? options.poolLengthUnit
        : unitSystem === 'IMPERIAL'
          ? 'YARD'
          : 'METER';

  const sanitizedNotes = normalizeIntervalsDescription(
    snapshot.description,
    1200,
    () => addIssue('DESCRIPTION_TRUNCATED', 'description', 'WARNING'),
  );
  const safeNotesLines = sanitizedNotes
    ? sanitizedNotes
        .split('\n')
        .map((line) => line.replace(/^[-•*]+\s+/, '').trim())
        .filter(Boolean)
    : [];

  let description = '';
  let movingTime: number | null = null;

  if (snapshot.structure.kind === 'STRENGTH') {
    const sections: string[] = [];
    if (safeNotesLines.length > 0) {
      sections.push(safeNotesLines.join('\n'));
    }
    if (positive(snapshot.structure.plannedSessionRpe)) {
      sections.push(
        `Session RPE: ${formatCompactDecimal(snapshot.structure.plannedSessionRpe, 1)}`,
      );
    }
    const exerciseLines = formatStrengthExerciseLines(
      snapshot.structure.exercises,
    );
    if (exerciseLines.length > 0) {
      sections.push(exerciseLines.join('\n'));
    }
    if (options.planTitle?.trim()) {
      sections.push(`Plan: ${sanitizeStepLabel(options.planTitle)}`);
    }
    // Single newline keeps all strength exercises in both event.description and workout_doc.description.
    description = normalizeIntervalsDescription(
      sections.join('\n'),
      INTERVALS_MAX_DESCRIPTION_LENGTH,
      () => addIssue('DESCRIPTION_TRUNCATED', 'description', 'WARNING'),
    );
    movingTime = estimateStrengthDurationSeconds(snapshot.structure);
  } else if (snapshot.structure.kind === 'FREEFORM') {
    const sections: string[] = [];
    const freeformText = normalizeIntervalsDescription(
      snapshot.structure.text || snapshot.description,
      2000,
      () => addIssue('DESCRIPTION_TRUNCATED', 'structure.text', 'WARNING'),
    );
    if (freeformText) {
      sections.push(
        freeformText
          .split('\n')
          .map((line) => line.replace(/^[-•*]+\s+/, '').trim())
          .filter(Boolean)
          .join('\n'),
      );
    }
    if (positive(snapshot.structure.durationSeconds)) {
      movingTime = Math.round(snapshot.structure.durationSeconds);
      sections.push(`Session\n- ${formatIntervalsDuration(movingTime)}`);
    }
    description = normalizeIntervalsDescription(
      sections.join('\n\n'),
      INTERVALS_MAX_DESCRIPTION_LENGTH,
      () => addIssue('DESCRIPTION_TRUNCATED', 'description', 'WARNING'),
    );
  } else {
    // ENDURANCE structured workout -> Intervals.icu Workout Builder syntax
    const sections: string[] = [];
    if (isSwim) {
      sections.push(
        `pool length: ${formatCompactDecimal(resolvedPoolLength, 1)}${resolvedPoolUnit === 'YARD' ? 'y' : 'm'}`,
      );
    }
    if (safeNotesLines.length > 0) {
      sections.push(safeNotesLines.join('\n'));
    }

    const renderStepLine = (
      step: EnduranceWorkRestStep,
      isRestBlock: boolean,
      path: string,
    ): string | null => {
      const durationMeta = step.durationMeta;
      const durationKind = durationMeta?.kind ?? 'TIME';
      let durationToken: string | null = null;
      if (durationKind === 'DISTANCE') {
        durationToken = formatDistanceToken({
          value: durationMeta?.value ?? step.duration,
          unit: durationMeta?.unit,
          isSwim,
          poolLengthUnit: resolvedPoolUnit,
          unitSystem,
        });
        if (!durationToken) {
          addIssue('DURATION_INVALID', path);
          return null;
        }
      } else if (durationKind === 'OPEN') {
        const est = positive(step.duration) ? step.duration : 60;
        durationToken = `${formatIntervalsDuration(est)} press lap`;
      } else {
        const secs = durationMeta?.value ?? step.duration;
        if (!positive(secs)) {
          addIssue('DURATION_INVALID', path);
          return null;
        }
        durationToken = formatIntervalsDuration(secs);
      }

      const labelParts: string[] = [];
      if (isSwim && step.swimMeta) {
        const stroke = step.swimMeta.stroke
          ? SWIM_STROKE_LABELS[step.swimMeta.stroke]
          : null;
        const trainType = step.swimMeta.trainingType
          ? SWIM_TRAINING_TYPE_LABELS[step.swimMeta.trainingType]
          : null;
        const equip = step.swimMeta.equipment
          ? SWIM_EQUIPMENT_LABELS[step.swimMeta.equipment]
          : null;
        if (stroke) labelParts.push(stroke);
        if (trainType && trainType !== stroke) labelParts.push(trainType);
        if (equip) labelParts.push(equip);
      }

      // Hydrate implicit legacy scalar targets when primaryTargetMeta is absent.
      let primary: EnduranceWorkoutStepTarget | null | undefined =
        step.primaryTargetMeta;
      if (!primary) {
        if (positive(step.powerWatts)) {
          primary = {
            kind: 'POWER_CUSTOM',
            value: step.powerWatts,
            unit: 'W',
          };
        } else if (positive(step.heartRateBpm)) {
          primary = {
            kind: 'HEART_RATE_CUSTOM',
            value: step.heartRateBpm,
            unit: 'bpm',
          };
        } else if (positive(step.paceKmh)) {
          primary = { kind: 'SPEED', value: step.paceKmh, unit: 'km/h' };
        } else if (positive(step.cadence)) {
          primary = { kind: 'CADENCE', value: step.cadence, unit: 'rpm' };
        } else if (positive(step.power)) {
          primary = {
            kind: 'POWER_CUSTOM',
            value: Math.round(step.power * 100),
            unit: '%',
          };
        } else if (positive(step.heartRatePercent)) {
          primary = {
            kind: 'HEART_RATE_CUSTOM',
            value: Math.round(step.heartRatePercent * 100),
            unit: '%',
          };
        }
      }

      const targetTokens: string[] = [];
      const intent = primary?.intensityIntent;
      if (intent?.auxiliaryRpe || primary?.resolutionMode === 'EFFORT_ONLY') {
        addIssue('EFFORT_TEXT_ONLY', path, 'WARNING');
        const cue = intent ? formatEffortCue(intent) : '';
        if (cue) labelParts.push(cue);
      }

      if (
        primary &&
        primary.kind !== 'NONE' &&
        primary.resolutionMode !== 'EFFORT_ONLY'
      ) {
        if (primary.kind === 'SPEED') {
          const paceToken = resolveSpeedPaceToken(
            primary,
            isSwim,
            resolvedPoolUnit,
            unitSystem,
          );
          if (paceToken) targetTokens.push(paceToken);
          else addIssue('TARGET_RANGE_INVALID', `${path}.primaryTargetMeta`);
        } else if (
          primary.kind === 'POWER_CUSTOM' ||
          primary.kind === 'POWER_ZONE'
        ) {
          const powerToken = resolvePowerTargetToken(primary);
          if (powerToken) targetTokens.push(powerToken);
          else addIssue('TARGET_RANGE_INVALID', `${path}.primaryTargetMeta`);
        } else if (
          primary.kind === 'HEART_RATE_CUSTOM' ||
          primary.kind === 'HEART_RATE_ZONE'
        ) {
          const hr = resolveHeartRateTarget(primary, options, () =>
            addIssue(
              'HR_BPM_TEXT_ONLY',
              `${path}.primaryTargetMeta`,
              'WARNING',
            ),
          );
          if (hr.labelCue) labelParts.push(hr.labelCue);
          if (hr.token) targetTokens.push(hr.token);
        } else if (primary.kind === 'CADENCE') {
          const cadToken = resolveCadenceTargetToken(primary);
          if (cadToken) targetTokens.push(cadToken);
          else addIssue('TARGET_RANGE_INVALID', `${path}.primaryTargetMeta`);
        }
      }

      if (
        step.secondaryTarget &&
        step.secondaryTarget.kind !== 'NONE' &&
        step.secondaryTarget.resolutionMode !== 'EFFORT_ONLY'
      ) {
        if (step.secondaryTarget.kind === 'CADENCE') {
          const cadToken = resolveCadenceTargetToken(step.secondaryTarget);
          if (cadToken) targetTokens.push(cadToken);
        } else if (
          step.secondaryTarget.kind === 'HEART_RATE_CUSTOM' ||
          step.secondaryTarget.kind === 'HEART_RATE_ZONE'
        ) {
          const hr = resolveHeartRateTarget(step.secondaryTarget, options, () =>
            addIssue(
              'HR_BPM_TEXT_ONLY',
              `${path}.secondaryTarget`,
              'WARNING',
            ),
          );
          if (hr.labelCue) labelParts.push(hr.labelCue);
          if (hr.token) targetTokens.push(hr.token);
        }
      }

      const isPureRest =
        (isRestBlock || step.stepKind === 'REST') &&
        step.stepKind !== 'RECOVERY' &&
        targetTokens.length === 0;
      const restSuffix = isPureRest ? ' intensity=rest' : '';

      const label = sanitizeStepLabel(labelParts.join(' '));
      const parts = [
        label || null,
        durationToken,
        targetTokens.length ? targetTokens.join(' ') : null,
      ].filter(Boolean);

      return `- ${parts.join(' ')}${restSuffix}`;
    };

    const blocks: EndurancePlanBlock[] = Array.isArray(snapshot.structure.blocks)
      ? snapshot.structure.blocks
      : [];

    if (blocks.length === 0) {
      addIssue('EMPTY_WORKOUT_STEPS', 'structure.blocks');
    }

    let repeatCounter = 0;
    const renderWorkRestBlock = (
      block: Extract<EndurancePlanBlock, { type: 'work' | 'rest' }>,
      blockIdx: number,
    ) => {
      type Phase = 'Warmup' | 'Main Set' | 'Cooldown';
      const groups: Array<{ phase: Phase; lines: string[] }> = [];
      block.steps.forEach((step, stepIdx) => {
        const line = renderStepLine(
          step,
          block.type === 'rest',
          `blocks[${blockIdx}].steps[${stepIdx}]`,
        );
        if (!line) return;
        const phase: Phase =
          step.stepKind === 'WARMUP'
            ? 'Warmup'
            : step.stepKind === 'COOLDOWN'
              ? 'Cooldown'
              : 'Main Set';
        const last = groups[groups.length - 1];
        if (last && last.phase === phase) {
          last.lines.push(line);
        } else {
          groups.push({ phase, lines: [line] });
        }
      });
      for (const group of groups) {
        sections.push(`${group.phase}\n${group.lines.join('\n')}`);
      }
    };

    blocks.forEach((block, blockIdx) => {
      if (block.type === 'repeat') {
        const rawChildren = Array.isArray(block.children) ? block.children : [];
        if (rawChildren.some((c) => (c as { type?: string }).type === 'repeat')) {
          addIssue('NESTED_REPEAT_UNSUPPORTED', `blocks[${blockIdx}].children`);
          return;
        }
        const repeatLines: string[] = [];
        rawChildren.forEach((child, childIdx) => {
          child.steps.forEach((step, stepIdx) => {
            const line = renderStepLine(
              step,
              child.type === 'rest',
              `blocks[${blockIdx}].children[${childIdx}].steps[${stepIdx}]`,
            );
            if (line) repeatLines.push(line);
          });
        });
        if (!repeatLines.length) {
          addIssue('EMPTY_REPEAT_BLOCK', `blocks[${blockIdx}]`);
          return;
        }
        const count =
          Number.isInteger(block.count) && block.count > 0 ? block.count : 1;
        if (count === 1) {
          sections.push(`Main Set\n${repeatLines.join('\n')}`);
        } else {
          repeatCounter += 1;
          const heading =
            repeatCounter === 1 ? `Main Set ${count}x` : `Set ${repeatCounter} ${count}x`;
          sections.push(`${heading}\n${repeatLines.join('\n')}`);
        }
      } else {
        renderWorkRestBlock(block, blockIdx);
      }
    });

    description = normalizeIntervalsDescription(
      sections.join('\n\n'),
      INTERVALS_MAX_DESCRIPTION_LENGTH,
      () => addIssue('DESCRIPTION_TRUNCATED', 'description', 'WARNING'),
    );
  }

  const hasErrors = issues.some((item) => item.severity === 'ERROR');
  if (hasErrors) {
    const errorHash = createHash('sha256')
      .update(
        JSON.stringify({
          adapterVersion: INTERVALS_WORKOUT_ADAPTER_VERSION,
          id: snapshot.id,
          scheduledDate: snapshot.scheduledDate,
          issues,
        }),
      )
      .digest('hex');
    return {
      status: 'UNSUPPORTED',
      adapterVersion: INTERVALS_WORKOUT_ADAPTER_VERSION,
      payload: null,
      payloadHash: errorHash,
      issues,
    };
  }

  const startDateLocal = snapshot.scheduledDate
    ? `${snapshot.scheduledDate.slice(0, 10)}T00:00:00`
    : undefined;

  const payload: IntervalsIcuEventPayload = {
    category: 'WORKOUT',
    type: intervalsType,
    ...(startDateLocal ? { start_date_local: startDateLocal } : {}),
    name,
    description: description || null,
    external_id: externalIdForIntervalsWorkout(snapshot.id),
    ...(positive(movingTime) ? { moving_time: movingTime } : {}),
  };

  const hasWarnings = issues.some((item) => item.severity === 'WARNING');
  return {
    status: hasWarnings ? 'DEGRADED' : 'LOSSLESS',
    adapterVersion: INTERVALS_WORKOUT_ADAPTER_VERSION,
    payload,
    payloadHash: canonicalPayloadHash(payload),
    issues,
  };
}
