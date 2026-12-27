import type {
  ImportSourceKind,
  SportType,
  ThirdPartyProvider,
} from '@prisma/client';

export type CanonicalJson =
  | string
  | number
  | boolean
  | null
  | CanonicalJson[]
  | { [key: string]: CanonicalJson };

export interface CanonicalSourceRef {
  kind: ImportSourceKind;
  provider?: ThirdPartyProvider | null;
  sourceUid: string;
  accountRef?: string;
  externalId?: string;
  fileName?: string;
  fileKey?: string;
  rawStorageKey?: string;
  /** 原始输入的 SHA-256；JSON 或文件与结构化字段的复合来源使用稳定内容 hash。
   * 复合来源另在 metadata.rawFileChecksum 保留原始文件的字节校验值。 */
  sourceChecksum?: string;
}

export interface CanonicalActivityIdentity {
  sourceUid: string;
  sourceVersion?: string;
  dedupeKey: string;
  /** 来源无关的 canonical 数据集 SHA-256，用于缺少原始字节时的精确关联。 */
  datasetChecksum: string;
}

export type CanonicalWorkoutFeel =
  | 'very_weak'
  | 'weak'
  | 'normal'
  | 'strong'
  | 'very_strong';

export type CanonicalHrSourceKind = 'chest_strap' | 'optical' | 'unknown';

export interface ActivityFitContext {
  workoutFeel?: CanonicalWorkoutFeel;
  avgTemperatureC?: number;
  maxTemperatureC?: number;
  minTemperatureC?: number;
  aerobicTrainingEffect?: number;
  anaerobicTrainingEffect?: number;
  recoveryHrBpm?: number;
  recoveryHrDropBpm?: number;
  hrSourceKind?: CanonicalHrSourceKind;
  deviceName?: string;
  manufacturer?: string;
  product?: string;
  hasPowerMeter?: boolean;
}

export interface CoachActivityFitContext {
  workoutFeel?: CanonicalWorkoutFeel;
  avgTemperatureC?: number;
  maxTemperatureC?: number;
  recoveryHrBpm?: number;
  recoveryHrDropBpm?: number;
  hrSourceKind?: CanonicalHrSourceKind;
  aerobicTrainingEffect?: number;
  anaerobicTrainingEffect?: number;
}

export interface CanonicalActivitySummary {
  name?: string;
  description?: string;
  sportType: SportType;
  /** 平台无关的精确运动代码，例如 TRAIL_RUNNING；优先于仅用于统计的大类。 */
  subSportType?: string | null;
  /** FIT SubSport 枚举整数值；未知或非 FIT 来源省略 */
  subSport?: number | null;
  startTime?: string;
  endTime?: string;
  timezone?: string;
  timestamp?: string;
  distance?: number;
  elapsedTime?: number;
  timerTime?: number;
  ascent?: number;
  descent?: number;
  enhancedAscent?: number;
  enhancedDescent?: number;
  avgHeartRate?: number;
  maxHeartRate?: number;
  avgPower?: number;
  maxPower?: number;
  avgSpeed?: number;
  maxSpeed?: number;
  avgCadence?: number;
  maxCadence?: number;
  calories?: number;
  startLat?: number;
  startLng?: number;
  endLat?: number;
  endLng?: number;
  poolLength?: number;
  poolLengthUnit?: string;
  numLaps?: number;
  numLengths?: number;
  numActiveLengths?: number;
  sessionRpe?: number;
  workoutFeel?: CanonicalWorkoutFeel;
  avgTemperatureC?: number;
  maxTemperatureC?: number;
  minTemperatureC?: number;
  aerobicTrainingEffect?: number;
  anaerobicTrainingEffect?: number;
  recoveryHrBpm?: number;
  recoveryHrDropBpm?: number;
  hrSourceKind?: CanonicalHrSourceKind;
  deviceName?: string;
  manufacturer?: string;
  product?: string;
  hasPowerMeter?: boolean;
}

export interface CanonicalLap {
  index?: number;
  activityName?: string;
  sportType?: string;
  startTime?: string;
  endTime?: string;
  elapsedTime?: number;
  timerTime?: number;
  distance?: number;
  ascent?: number;
  descent?: number;
  avgHeartRate?: number;
  maxHeartRate?: number;
  avgPower?: number;
  maxPower?: number;
  avgSpeed?: number;
  maxSpeed?: number;
  avgCadence?: number;
  maxCadence?: number;
  cycles?: number;
  avgGroundContactTime?: number;
  avgStrideLength?: number;
  avgVerticalOscillation?: number;
  avgVerticalRatio?: number;
  calories?: number;
}

export interface CanonicalRecord {
  /** 索引 */
  index?: number;
  /** 圈索引 */
  lapIndex?: number;
  /** 时间戳 */
  timestamp?: string;
  /** 位置纬度 */
  positionLat?: number;
  /** 位置经度 */
  positionLong?: number;
  /** 海拔 */
  altitude?: number;
  /** 增强海拔 */
  enhancedAltitude?: number;
  /** 距离 */
  distance?: number;
  speed?: number;
  heartRate?: number;
  power?: number;
  cadence?: number;
  totalCycles?: number;
  temperature?: number;
  grade?: number;
  gap?: number;
  stepLength?: number;
  stanceTime?: number;
  stanceTimePercent?: number;
  stanceTimeBalance?: number;
  verticalOscillation?: number;
  verticalRatio?: number;
  description?: string;
  accumulatedPower?: number;
}

export interface CanonicalLength {
  index?: number;
  startTime?: string;
  totalElapsedTime?: number;
  totalTimerTime?: number;
  totalDistance?: number;
  totalStrokes?: number;
  avgSpeed?: number;
  swimStroke?: string;
  avgSwimmingCadence?: number;
  messageIndex?: number | null;
}

export interface CanonicalStrengthExerciseLabel {
  category: string;
  /** FIT category-specific exercise-name enum value. */
  categorySubtype?: number;
  /** Stable Garmin FIT profile identifier such as `straightLegDeadlift`. */
  name?: string;
}

/** Ordered active/rest phase from a structured strength-training activity. */
export interface CanonicalStrengthSet {
  sequenceIndex: number;
  messageIndex?: number;
  setType: 'ACTIVE' | 'REST' | 'UNKNOWN';
  startTime?: string;
  timestamp?: string;
  durationSeconds?: number;
  repetitions?: number;
  /** FIT set weight is normalized to kilograms by the Garmin SDK. */
  weightKg?: number;
  exercises: CanonicalStrengthExerciseLabel[];
}

/** 标准化后的活动数据 */
export interface CanonicalActivityPayload {
  /** 来源信息 */
  source: CanonicalSourceRef;
  /** 身份信息 */
  identity: CanonicalActivityIdentity;
  /** 摘要信息 */
  summary: CanonicalActivitySummary;
  /** 圈信息 */
  laps: CanonicalLap[];
  /** 记录信息 */
  records: CanonicalRecord[];
  /** 长度信息 */
  lengths: CanonicalLength[];
  /** 力量训练 active/rest 阶段；旧 canonical 快照可能没有该字段。 */
  strengthSets?: CanonicalStrengthSet[];
  /** 元数据 */
  metadata?: Record<string, CanonicalJson>;
}

const VALID_WORKOUT_FEELS = new Set<string>([
  'very_weak',
  'weak',
  'normal',
  'strong',
  'very_strong',
]);

const VALID_HR_SOURCE_KINDS = new Set<string>([
  'chest_strap',
  'optical',
  'unknown',
]);

/** Validate a canonical 1-10 integer session RPE value. */
export function normalizeCanonicalSessionRpe(
  value: unknown,
): number | undefined {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > 10
  ) {
    return undefined;
  }
  return value;
}

function asFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

function asBoundedNumber(
  value: unknown,
  min: number,
  max: number,
): number | undefined {
  const numeric = asFiniteNumber(value);
  if (numeric === undefined || numeric < min || numeric > max) {
    return undefined;
  }
  return numeric;
}

function asTrimmedString(value: unknown, maxLength = 80): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLength);
}

/**
 * Safely read structured FIT context from t_activity_source.metadata (or payload.metadata).
 * Returns undefined when no valid FIT context fields are present.
 */
export function readActivityFitContext(
  metadata: unknown,
): ActivityFitContext | undefined {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return undefined;
  }
  const raw = (metadata as Record<string, unknown>).fitContext;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const record = raw as Record<string, unknown>;
  const workoutFeel =
    typeof record.workoutFeel === 'string' &&
    VALID_WORKOUT_FEELS.has(record.workoutFeel)
      ? (record.workoutFeel as CanonicalWorkoutFeel)
      : undefined;
  const avgTemperatureC = asBoundedNumber(record.avgTemperatureC, -60, 80);
  const maxTemperatureC = asBoundedNumber(record.maxTemperatureC, -60, 80);
  const minTemperatureC = asBoundedNumber(record.minTemperatureC, -60, 80);
  const aerobicTrainingEffect = asBoundedNumber(
    record.aerobicTrainingEffect,
    0,
    5,
  );
  const anaerobicTrainingEffect = asBoundedNumber(
    record.anaerobicTrainingEffect,
    0,
    5,
  );
  const recoveryHrBpm = asBoundedNumber(record.recoveryHrBpm, 30, 220);
  const recoveryHrDropBpm = asBoundedNumber(record.recoveryHrDropBpm, 0, 190);
  const hrSourceKind =
    typeof record.hrSourceKind === 'string' &&
    VALID_HR_SOURCE_KINDS.has(record.hrSourceKind)
      ? (record.hrSourceKind as CanonicalHrSourceKind)
      : undefined;
  const deviceName = asTrimmedString(record.deviceName);
  const hasPowerMeter =
    typeof record.hasPowerMeter === 'boolean'
      ? record.hasPowerMeter
      : undefined;

  const result: ActivityFitContext = {
    ...(workoutFeel !== undefined ? { workoutFeel } : {}),
    ...(avgTemperatureC !== undefined ? { avgTemperatureC } : {}),
    ...(maxTemperatureC !== undefined ? { maxTemperatureC } : {}),
    ...(minTemperatureC !== undefined ? { minTemperatureC } : {}),
    ...(aerobicTrainingEffect !== undefined ? { aerobicTrainingEffect } : {}),
    ...(anaerobicTrainingEffect !== undefined
      ? { anaerobicTrainingEffect }
      : {}),
    ...(recoveryHrBpm !== undefined ? { recoveryHrBpm } : {}),
    ...(recoveryHrDropBpm !== undefined ? { recoveryHrDropBpm } : {}),
    ...(hrSourceKind !== undefined ? { hrSourceKind } : {}),
    ...(deviceName !== undefined ? { deviceName } : {}),
    ...(hasPowerMeter !== undefined ? { hasPowerMeter } : {}),
  };

  return Object.keys(result).length > 0 ? result : undefined;
}

/**
 * Resolve FIT context from an activity's source rows, preferring the primary source.
 */
export function readPrimaryActivityFitContext(
  sources?: ReadonlyArray<{
    isPrimary?: boolean | null;
    metadata?: unknown;
  }> | null,
): ActivityFitContext | undefined {
  if (!Array.isArray(sources) || sources.length === 0) return undefined;
  const primary = sources.find((source) => source?.isPrimary === true);
  const primaryContext = primary
    ? readActivityFitContext(primary.metadata)
    : undefined;
  if (primaryContext) return primaryContext;
  for (const source of sources) {
    if (source === primary) continue;
    const context = readActivityFitContext(source?.metadata);
    if (context) return context;
  }
  return undefined;
}

/**
 * Project ActivityFitContext to the compact AI Coach subset, omitting empty fields.
 */
export function toCoachActivityFitContext(
  fitContext: ActivityFitContext | undefined,
): CoachActivityFitContext | undefined {
  if (!fitContext) return undefined;
  const result: CoachActivityFitContext = {
    ...(fitContext.workoutFeel !== undefined
      ? { workoutFeel: fitContext.workoutFeel }
      : {}),
    ...(fitContext.avgTemperatureC !== undefined
      ? { avgTemperatureC: fitContext.avgTemperatureC }
      : {}),
    ...(fitContext.maxTemperatureC !== undefined
      ? { maxTemperatureC: fitContext.maxTemperatureC }
      : {}),
    ...(fitContext.recoveryHrBpm !== undefined
      ? { recoveryHrBpm: fitContext.recoveryHrBpm }
      : {}),
    ...(fitContext.recoveryHrDropBpm !== undefined
      ? { recoveryHrDropBpm: fitContext.recoveryHrDropBpm }
      : {}),
    ...(fitContext.hrSourceKind !== undefined
      ? { hrSourceKind: fitContext.hrSourceKind }
      : {}),
    ...(fitContext.aerobicTrainingEffect !== undefined
      ? { aerobicTrainingEffect: fitContext.aerobicTrainingEffect }
      : {}),
    ...(fitContext.anaerobicTrainingEffect !== undefined
      ? { anaerobicTrainingEffect: fitContext.anaerobicTrainingEffect }
      : {}),
  };
  return Object.keys(result).length > 0 ? result : undefined;
}
