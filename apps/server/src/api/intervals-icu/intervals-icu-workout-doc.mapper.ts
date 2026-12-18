import type { SportType } from '@prisma/client';
import type { IntervalsIcuEvent } from '@/integrations/intervals-icu/intervals-icu.client';
import type {
  PlanBlock,
  WorkRestBlock,
  WorkRestStep,
} from '@/api/workout/workout.service';
import { defaultSportDefinitionCode } from '@/sports/sport-catalog.types';
import type { EnduranceWorkoutStepTarget } from '@shared/endurance-workout-ir';

/** Structured workout_doc attached to an Intervals.icu calendar event. */
export type IntervalsIcuWorkoutDoc = {
  steps?: IntervalsIcuWorkoutDocStep[];
  duration?: number;
  distance?: number;
};

/** Single workout_doc step: leaf (time/distance + targets) or repeat group with reps + steps. */
export type IntervalsIcuWorkoutDocStep = {
  text?: string;
  duration?: number;
  distance?: number;
  reps?: number;
  ramp?: boolean;
  freeride?: boolean;
  steps?: IntervalsIcuWorkoutDocStep[];
  power?: IntervalsIcuTargetSpec;
  hr?: IntervalsIcuTargetSpec;
  pace?: IntervalsIcuTargetSpec;
  cadence?: IntervalsIcuTargetSpec;
};

/** Target specification for power, heart rate, pace, or cadence. */
export type IntervalsIcuTargetSpec = {
  start?: number;
  end?: number;
  value?: number;
  units?: string;
};

/** Local planned workout draft parsed from an Intervals.icu calendar event. */
export type ParsedIntervalsCalendarWorkout = {
  scheduledDate: string;
  sportType: SportType;
  sportDefinitionCode: string;
  structureKind: 'ENDURANCE' | 'FREEFORM';
  name: string | null;
  notes: string | null;
  text: string | null;
  plannedDurationSeconds: number | null;
  icuTrainingLoad: number | null;
  blocks: PlanBlock[];
};

const STRUCTURED_ENDURANCE_SPORTS = new Set<string>(['RUN', 'CYCLING', 'SWIM']);

const DEFAULT_SPORT_NAMES: Record<string, string> = {
  RUN: 'Running Workout',
  CYCLING: 'Cycling Workout',
  SWIM: 'Swim Workout',
  STRENGTH: 'Strength Workout',
  STRETCHING: 'Stretching & Mobility',
  UNKNOWN: 'Workout',
};

function cleanString(value: unknown): string | null {
  const text = typeof value === 'string' ? value.trim() : '';
  return text.length ? text : null;
}

function positiveNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : null;
}

function positiveRoundedInt(value: unknown): number | null {
  const n = positiveNumber(value);
  return n != null ? Math.round(n) : null;
}

function eventDate(event: IntervalsIcuEvent): string | null {
  const value =
    cleanString(event.start_date_local) ?? cleanString(event.end_date_local);
  if (!value) return null;
  const ymd = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(ymd) ? ymd : null;
}

/** Maps Intervals.icu event.type to canonical SportType and valid sportDefinitionCode. */
export function mapIntervalsSport(value: unknown): {
  sportType: SportType;
  sportDefinitionCode: string;
} {
  const raw = String(value ?? '').trim();
  const normalized = raw.replace(/[\s_-]+/g, '').toLowerCase();

  if (normalized === 'trailrun' || normalized === 'trailrunning') {
    return {
      sportType: 'RUN' as SportType,
      sportDefinitionCode: 'TRAIL_RUNNING',
    };
  }
  if (
    normalized === 'virtualrun' ||
    normalized === 'treadmill' ||
    normalized === 'treadmillrun' ||
    normalized === 'treadmillrunning' ||
    normalized === 'indoorrun'
  ) {
    return {
      sportType: 'RUN' as SportType,
      sportDefinitionCode: 'TREADMILL_RUNNING',
    };
  }
  if (normalized === 'walk' || normalized === 'walking') {
    return {
      sportType: 'RUN' as SportType,
      sportDefinitionCode: 'WALKING',
    };
  }
  if (normalized === 'hike' || normalized === 'hiking') {
    return {
      sportType: 'RUN' as SportType,
      sportDefinitionCode: 'HIKING',
    };
  }
  if (normalized.includes('run')) {
    return {
      sportType: 'RUN' as SportType,
      sportDefinitionCode: 'ROAD_RUNNING',
    };
  }

  if (
    normalized === 'virtualride' ||
    normalized === 'indoorride' ||
    normalized === 'indoorcycling' ||
    normalized === 'spinning'
  ) {
    return {
      sportType: 'CYCLING' as SportType,
      sportDefinitionCode: 'INDOOR_CYCLING',
    };
  }
  if (
    normalized === 'mountainbikeride' ||
    normalized === 'mtb' ||
    normalized === 'mountainbike' ||
    normalized === 'mountainbiking'
  ) {
    return {
      sportType: 'CYCLING' as SportType,
      sportDefinitionCode: 'MOUNTAIN_BIKING',
    };
  }
  if (normalized === 'gravelride' || normalized === 'gravelcycling') {
    return {
      sportType: 'CYCLING' as SportType,
      sportDefinitionCode: 'GRAVEL_CYCLING',
    };
  }
  if (
    normalized === 'ebikeride' ||
    normalized === 'emountainbikeride' ||
    normalized === 'ebiking'
  ) {
    return {
      sportType: 'CYCLING' as SportType,
      sportDefinitionCode: 'E_BIKING',
    };
  }
  if (
    normalized.includes('ride') ||
    normalized.includes('bike') ||
    normalized.includes('cycling')
  ) {
    return {
      sportType: 'CYCLING' as SportType,
      sportDefinitionCode: 'ROAD_CYCLING',
    };
  }

  if (normalized === 'openwaterswim' || normalized === 'openwaterswimming') {
    return {
      sportType: 'SWIM' as SportType,
      sportDefinitionCode: 'OPEN_WATER_SWIMMING',
    };
  }
  if (normalized.includes('swim')) {
    return {
      sportType: 'SWIM' as SportType,
      sportDefinitionCode: 'POOL_SWIMMING',
    };
  }

  if (
    normalized.includes('strength') ||
    normalized.includes('weight') ||
    normalized === 'gym'
  ) {
    return {
      sportType: 'STRENGTH' as SportType,
      sportDefinitionCode: 'STRENGTH_TRAINING',
    };
  }

  if (
    normalized.includes('yoga') ||
    normalized.includes('pilates') ||
    normalized.includes('stretch') ||
    normalized.includes('mobility')
  ) {
    return {
      sportType: 'STRETCHING' as SportType,
      sportDefinitionCode: 'STRETCHING',
    };
  }

  if (normalized.includes('row')) {
    return {
      sportType: 'UNKNOWN' as SportType,
      sportDefinitionCode: 'ROWING',
    };
  }
  if (normalized.includes('elliptical')) {
    return {
      sportType: 'UNKNOWN' as SportType,
      sportDefinitionCode: 'ELLIPTICAL',
    };
  }
  if (normalized === 'hiit') {
    return {
      sportType: 'UNKNOWN' as SportType,
      sportDefinitionCode: 'HIIT',
    };
  }
  if (normalized === 'crossfit') {
    return {
      sportType: 'UNKNOWN' as SportType,
      sportDefinitionCode: 'CROSSFIT',
    };
  }

  return {
    sportType: 'UNKNOWN' as SportType,
    sportDefinitionCode: defaultSportDefinitionCode('UNKNOWN'),
  };
}

/** Intervals sport type string -> canonical SportType. */
export function mapIntervalsSportType(value: unknown): SportType {
  return mapIntervalsSport(value).sportType;
}

function inferStepKind(text: string | null): WorkRestStep['stepKind'] {
  const normalized = String(text ?? '')
    .trim()
    .toLowerCase();
  if (!normalized) return 'WORK';
  if (normalized.includes('warm')) return 'WARMUP';
  if (normalized.includes('cool')) return 'COOLDOWN';
  if (normalized.includes('easy') || normalized.includes('recovery')) {
    return 'RECOVERY';
  }
  if (normalized.includes('rest')) return 'REST';
  return 'WORK';
}

function isRestStepKind(stepKind: WorkRestStep['stepKind']) {
  return stepKind === 'REST' || stepKind === 'RECOVERY';
}

function extractRange(
  spec: IntervalsIcuTargetSpec | undefined,
): { low: number; high: number; midpoint: number } | null {
  if (!spec || typeof spec !== 'object') return null;
  const start =
    typeof spec.start === 'number' && Number.isFinite(spec.start)
      ? spec.start
      : typeof spec.value === 'number' && Number.isFinite(spec.value)
        ? spec.value
        : null;
  const end =
    typeof spec.end === 'number' && Number.isFinite(spec.end)
      ? spec.end
      : typeof spec.value === 'number' && Number.isFinite(spec.value)
        ? spec.value
        : start;
  if (start == null || end == null) return null;
  const low = Math.min(start, end);
  const high = Math.max(start, end);
  return { low, high, midpoint: (low + high) / 2 };
}

function clampZone(raw: number, maxZone: number): number {
  return Math.max(1, Math.min(maxZone, Math.round(raw)));
}

function inferPaceZoneFromThresholdPercent(percent: number): number {
  if (percent < 78) return 1;
  if (percent < 88) return 2;
  if (percent < 95) return 3;
  if (percent < 102) return 4;
  if (percent < 110) return 5;
  return 6;
}

function mapPowerTarget(
  power: IntervalsIcuTargetSpec | undefined,
): Pick<WorkRestStep, 'power' | 'powerWatts' | 'primaryTargetMeta'> {
  const range = extractRange(power);
  if (!range || !power) return {};
  const units = String(power.units ?? '')
    .trim()
    .toLowerCase();

  if (units === 'power_zone' || units === 'zone') {
    const zoneIndex = clampZone(range.midpoint, 7);
    return {
      primaryTargetMeta: {
        kind: 'POWER_ZONE',
        zoneIndex,
        zoneLabel: `Z${zoneIndex}`,
        zoneSource: 'intervals_icu_workout_doc',
        resolutionMode: 'DYNAMIC_ZONE',
        zoneBasis: {
          source: 'intervals_icu_workout_doc',
          basis: 'FTP',
          zoneLow: range.low,
          zoneHigh: range.high,
        },
      },
    };
  }

  if (units === 'w' || units === 'watts' || units === 'watt') {
    if (range.high <= 0) return {};
    return {
      powerWatts: Math.round(range.midpoint),
      primaryTargetMeta: {
        kind: 'POWER_CUSTOM',
        value: Math.round(range.low),
        valueHigh: Math.round(range.high),
        unit: 'W',
        resolutionMode: 'FIXED_VALUE',
      },
    };
  }

  if (units.includes('ftp') || units.includes('%')) {
    return {
      power: Math.max(0, range.midpoint) / 100,
      primaryTargetMeta: {
        kind: 'POWER_ZONE',
        value: range.low,
        valueHigh: range.high,
        unit: '%',
        zoneBasis: {
          source: 'intervals_icu_workout_doc',
          basis: 'FTP',
        },
      },
    };
  }

  return {};
}

function mapHrTarget(
  hr: IntervalsIcuTargetSpec | undefined,
): Pick<
  WorkRestStep,
  'heartRatePercent' | 'heartRateBpm' | 'primaryTargetMeta'
> {
  const range = extractRange(hr);
  if (!range || !hr) return {};
  const units = String(hr.units ?? '')
    .trim()
    .toLowerCase();

  if (units === 'hr_zone' || units === 'zone') {
    const zoneIndex = clampZone(range.midpoint, 5);
    return {
      primaryTargetMeta: {
        kind: 'HEART_RATE_ZONE',
        zoneIndex,
        zoneLabel: `Z${zoneIndex}`,
        zoneSource: 'intervals_icu_workout_doc',
        resolutionMode: 'DYNAMIC_ZONE',
        zoneBasis: {
          source: 'intervals_icu_workout_doc',
          basis: 'LTHR',
          zoneLow: range.low,
          zoneHigh: range.high,
        },
      },
    };
  }

  if (units === 'bpm') {
    if (range.high <= 0) return {};
    return {
      heartRateBpm: Math.round(range.midpoint),
      primaryTargetMeta: {
        kind: 'HEART_RATE_CUSTOM',
        value: Math.round(range.low),
        valueHigh: Math.round(range.high),
        unit: 'bpm',
        resolutionMode: 'FIXED_VALUE',
      },
    };
  }

  if (units.includes('lthr') || units.includes('hr') || units.includes('%')) {
    const basis = units.includes('lthr') ? 'LTHR' : 'MAX_HR';
    return {
      heartRatePercent: Math.round(range.midpoint),
      primaryTargetMeta: {
        kind: 'HEART_RATE_ZONE',
        value: range.low,
        valueHigh: range.high,
        unit: '%',
        zoneBasis: {
          source: 'intervals_icu_workout_doc',
          basis,
        },
      },
    };
  }

  return {};
}

function mapPaceTarget(
  pace: IntervalsIcuTargetSpec | undefined,
  sportType?: SportType,
): Pick<WorkRestStep, 'paceKmh' | 'primaryTargetMeta'> {
  const range = extractRange(pace);
  if (!range || !pace) return {};
  const units = String(pace.units ?? '')
    .trim()
    .toLowerCase();
  const isSwim = sportType === ('SWIM' as SportType);
  const speedUnit = isSwim ? 'sec/100m' : 'sec/km';
  const basisMeters = isSwim ? 100 : 1000;

  if (units === 'pace_zone' || units === 'zone') {
    const zoneIndex = clampZone(range.midpoint, 7);
    return {
      primaryTargetMeta: {
        kind: 'SPEED',
        zoneIndex,
        zoneLabel: `Z${zoneIndex}`,
        zoneSource: 'intervals_icu_workout_doc',
        resolutionMode: 'DYNAMIC_ZONE',
        zoneBasis: {
          source: 'intervals_icu_workout_doc',
          basis: 'THRESHOLD_PACE',
          zoneLow: range.low,
          zoneHigh: range.high,
        },
      },
    };
  }

  if (units.includes('%pace') || units.includes('%')) {
    const zoneIndex = inferPaceZoneFromThresholdPercent(range.midpoint);
    return {
      primaryTargetMeta: {
        kind: 'SPEED',
        zoneIndex,
        zoneLabel: `Z${zoneIndex}`,
        zoneSource: 'intervals_icu_workout_doc',
        resolutionMode: 'DYNAMIC_ZONE',
        zoneBasis: {
          source: 'intervals_icu_workout_doc',
          basis: 'THRESHOLD_PACE',
          percentLow: range.low,
          percentHigh: range.high,
        },
      },
    };
  }

  if (units === 'm/s' || units === 'mps') {
    if (range.low <= 0 || range.high <= 0) return {};
    const fastSec = Math.round(basisMeters / range.high);
    const slowSec = Math.round(basisMeters / range.low);
    return {
      paceKmh: Number((range.midpoint * 3.6).toFixed(2)),
      primaryTargetMeta: {
        kind: 'SPEED',
        value: Math.min(fastSec, slowSec),
        valueHigh: Math.max(fastSec, slowSec),
        unit: speedUnit,
        resolutionMode: 'FIXED_VALUE',
      },
    };
  }

  if (units === 'km/h' || units === 'kph' || units === 'kmh') {
    if (range.low <= 0 || range.high <= 0) return {};
    const fastSec = Math.round((basisMeters * 3.6) / range.high);
    const slowSec = Math.round((basisMeters * 3.6) / range.low);
    return {
      paceKmh: Number(range.midpoint.toFixed(2)),
      primaryTargetMeta: {
        kind: 'SPEED',
        value: Math.min(fastSec, slowSec),
        valueHigh: Math.max(fastSec, slowSec),
        unit: speedUnit,
        resolutionMode: 'FIXED_VALUE',
      },
    };
  }

  if (units === 'sec/km' || units === 's/km' || units === 'sec/100m') {
    if (range.low <= 0 || range.high <= 0) return {};
    const unitMeters = units === 'sec/100m' ? 100 : 1000;
    const kmh = (unitMeters * 3.6) / range.midpoint;
    return {
      paceKmh: Number(kmh.toFixed(2)),
      primaryTargetMeta: {
        kind: 'SPEED',
        value: Math.round(range.low),
        valueHigh: Math.round(range.high),
        unit: units === 'sec/100m' ? 'sec/100m' : 'sec/km',
        resolutionMode: 'FIXED_VALUE',
      },
    };
  }

  return {};
}

function mapCadenceTarget(
  cadence: IntervalsIcuTargetSpec | undefined,
  sportType?: SportType,
): { cadence: number; target: EnduranceWorkoutStepTarget } | null {
  const range = extractRange(cadence);
  if (!range || range.high <= 0) return null;
  const unit = sportType === ('RUN' as SportType) ? 'spm' : 'rpm';
  return {
    cadence: Math.round(range.midpoint),
    target: {
      kind: 'CADENCE',
      value: Math.round(range.low),
      valueHigh: Math.round(range.high),
      unit,
      resolutionMode: 'FIXED_VALUE',
    },
  };
}

function mapLeafStep(
  step: IntervalsIcuWorkoutDocStep,
  sportType?: SportType,
): WorkRestStep | null {
  const distance = positiveRoundedInt(step.distance);
  const duration = positiveRoundedInt(step.duration);

  if (distance == null && duration == null) {
    return null;
  }

  const stepKind = inferStepKind(cleanString(step.text));
  const useDistance = distance != null;
  const durationMeta: WorkRestStep['durationMeta'] = useDistance
    ? {
        kind: 'DISTANCE',
        value: distance,
        unit: 'METERS',
      }
    : {
        kind: 'TIME',
        value: duration!,
        unit: 'SECONDS',
      };

  const powerTarget = mapPowerTarget(step.power);
  const hrTarget = !powerTarget.primaryTargetMeta ? mapHrTarget(step.hr) : {};
  const paceTarget =
    !powerTarget.primaryTargetMeta && !hrTarget.primaryTargetMeta
      ? mapPaceTarget(step.pace, sportType)
      : {};
  const cadenceMapped = mapCadenceTarget(step.cadence, sportType);

  const primary =
    powerTarget.primaryTargetMeta ??
    hrTarget.primaryTargetMeta ??
    paceTarget.primaryTargetMeta ??
    null;

  return {
    duration: useDistance ? 0 : duration!,
    stepKind,
    durationMeta,
    ...powerTarget,
    ...hrTarget,
    ...paceTarget,
    ...(cadenceMapped
      ? primary
        ? {
            cadence: cadenceMapped.cadence,
            secondaryTarget: cadenceMapped.target,
          }
        : {
            cadence: cadenceMapped.cadence,
            primaryTargetMeta: cadenceMapped.target,
          }
      : {}),
  };
}

const MAX_REPEAT_REPS = 50;
const MAX_FLATTENED_REPEAT_CHILDREN = 50;

type BlockMapResult = {
  block: PlanBlock | null;
  hadUnmappableStep: boolean;
};

function mapDocStepToBlock(
  step: IntervalsIcuWorkoutDocStep,
  sportType?: SportType,
  depth = 0,
): BlockMapResult {
  if (!step || typeof step !== 'object') {
    return { block: null, hadUnmappableStep: true };
  }
  const reps =
    typeof step.reps === 'number' && Number.isFinite(step.reps) && step.reps > 0
      ? Math.round(step.reps)
      : null;
  const nested = Array.isArray(step.steps) ? step.steps : [];

  if (reps != null && nested.length > 0) {
    if (depth > 2 || reps > MAX_REPEAT_REPS) {
      return { block: null, hadUnmappableStep: true };
    }
    const children: WorkRestBlock[] = [];
    let hadUnmappableStep = false;
    for (const child of nested) {
      const mapped = mapDocStepToBlock(child, sportType, depth + 1);
      if (mapped.hadUnmappableStep) hadUnmappableStep = true;
      if (!mapped.block) continue;
      if (mapped.block.type === 'repeat') {
        const expandedCount =
          mapped.block.count * mapped.block.children.length;
        if (children.length + expandedCount > MAX_FLATTENED_REPEAT_CHILDREN) {
          return { block: null, hadUnmappableStep: true };
        }
        for (let i = 0; i < mapped.block.count; i += 1) {
          for (const nestedChild of mapped.block.children) {
            children.push(nestedChild);
          }
        }
        continue;
      }
      if (children.length + 1 > MAX_FLATTENED_REPEAT_CHILDREN) {
        return { block: null, hadUnmappableStep: true };
      }
      children.push(mapped.block);
    }
    if (children.length === 0) {
      return { block: null, hadUnmappableStep: true };
    }
    return {
      block: {
        type: 'repeat',
        count: reps,
        children,
      },
      hadUnmappableStep,
    };
  }

  const leaf = mapLeafStep(step, sportType);
  if (!leaf) return { block: null, hadUnmappableStep: true };
  const blockType = isRestStepKind(leaf.stepKind) ? 'rest' : 'work';
  return {
    block: {
      type: blockType,
      steps: [leaf],
    },
    hadUnmappableStep: false,
  };
}

function mapDocToBlocksWithDiagnostics(
  doc: IntervalsIcuWorkoutDoc,
  sportType?: SportType,
): { blocks: PlanBlock[]; hadUnmappableStep: boolean } {
  const steps = Array.isArray(doc.steps) ? doc.steps : [];
  const blocks: PlanBlock[] = [];
  let hadUnmappableStep = false;
  for (const step of steps) {
    const mapped = mapDocStepToBlock(step, sportType, 0);
    if (mapped.hadUnmappableStep) hadUnmappableStep = true;
    if (mapped.block) blocks.push(mapped.block);
  }
  return { blocks, hadUnmappableStep };
}

/** workout_doc.steps -> canonical PlanBlock[]. */
export function mapIntervalsIcuWorkoutDocToPlanBlocks(
  doc: IntervalsIcuWorkoutDoc,
  options?: { sportType?: SportType },
): PlanBlock[] {
  return mapDocToBlocksWithDiagnostics(doc, options?.sportType).blocks;
}

/**
 * Calendar event -> importable planned workout draft.
 * - Level 1 (ENDURANCE): structured endurance steps for RUN/CYCLING/SWIM.
 * - Level 2 (FREEFORM): lossless fallback for missing/unmappable workout_doc or non-endurance sports.
 * Returns null only when the event lacks a valid date or is not a WORKOUT category.
 */
export function parseIntervalsIcuCalendarEvent(
  event: IntervalsIcuEvent,
): ParsedIntervalsCalendarWorkout | null {
  if (!event || typeof event !== 'object') return null;
  const category = cleanString(event.category);
  if (category && category.toUpperCase() !== 'WORKOUT') {
    return null;
  }
  const scheduledDate = eventDate(event);
  if (!scheduledDate) return null;

  const { sportType, sportDefinitionCode } = mapIntervalsSport(event.type);
  const name = cleanString(event.name);
  const notes = cleanString(event.description);
  const doc =
    event.workout_doc && typeof event.workout_doc === 'object'
      ? (event.workout_doc as IntervalsIcuWorkoutDoc)
      : null;
  const plannedDurationSeconds =
    positiveRoundedInt(event.moving_time) ??
    positiveRoundedInt(doc?.duration) ??
    null;
  const icuTrainingLoad = positiveNumber(event.icu_training_load);

  if (doc && STRUCTURED_ENDURANCE_SPORTS.has(String(sportType))) {
    const { blocks, hadUnmappableStep } = mapDocToBlocksWithDiagnostics(
      doc,
      sportType,
    );
    if (blocks.length > 0 && !hadUnmappableStep) {
      return {
        scheduledDate,
        sportType,
        sportDefinitionCode,
        structureKind: 'ENDURANCE',
        name,
        notes,
        text: null,
        plannedDurationSeconds,
        icuTrainingLoad,
        blocks,
      };
    }
  }

  const fallbackName =
    name ?? DEFAULT_SPORT_NAMES[String(sportType)] ?? 'Workout';
  return {
    scheduledDate,
    sportType,
    sportDefinitionCode,
    structureKind: 'FREEFORM',
    name: fallbackName,
    notes,
    text: notes ?? fallbackName,
    plannedDurationSeconds,
    icuTrainingLoad,
    blocks: [],
  };
}
