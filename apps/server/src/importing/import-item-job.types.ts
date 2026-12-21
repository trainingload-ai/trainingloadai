import { createHash } from 'crypto';
import type { ImportItemJob, ImportSourceObject, Prisma } from '@prisma/client';
import type { CanonicalActivityPayload } from './canonical-activity.types';
import type { ActivityDatasetRepair } from './activity-dataset-repair';

/** Persisted discriminators for source objects shared by import producers and readers. */
export const ImportSourceObjectType = {
  ACTIVITY_FILE: 'activity_file',
  THIRD_PARTY_ACTIVITY: 'third_party_activity',
  THIRD_PARTY_ACTIVITY_FILE: 'third_party_activity_file',
  THIRD_PARTY_HEALTH_FILE: 'third_party_health_file',
  THIRD_PARTY_MIXED_FIT: 'third_party_mixed_fit',
  HEALTH: 'HEALTH',
  PERSONAL_ACTIVITY: 'ACTIVITY',
} as const;

/** Prisma Json 字段的对象形态。 */
export type ImportJsonRecord = Record<string, unknown>;

/**
 * `ImportItemJob.sourceRef` 常见字段。
 * Json 列无法由 Prisma 生成精确类型；读侧经 {@link asImportItemSourceRef} 断言。
 */
export type ImportItemSourceRef = {
  /** 直通 canonical 载荷（fan-out 子任务）。 */
  kind?: 'canonical_payload' | string;
  payload?: CanonicalActivityPayload;
  repair?: ActivityDatasetRepair;
  externalId?: string | number;
  fileKey?: string;
  fileName?: string;
  connectionId?: string;
  authorization?: unknown;
  thirdPartyActivityId?: string | number;
  workoutId?: string | number;
};

/**
 * `ImportSourceObject.metadata` / 部分 `rawPayload` 上导入管线会读写的字段。
 */
export type ImportSourceObjectMeta = ImportJsonRecord & {
  connectionId?: string;
  thirdPartyActivityId?: string | number;
  workoutId?: string | number;
  externalId?: string | number;
  fileKey?: string;
  fileName?: string;
  fitUrl?: string;
  summary?: ImportJsonRecord | unknown;
  region?: string;
  planWorkoutId?: string | number | null;
  suuntoGuideExternalId?: string | null;
  activityName?: string | null;
  downloadedFileEndpoint?: string | null;
  downloadedFileContentType?: string | null;
  downloadedFileName?: string | null;
  source?: string;
};

export type ImportItemJobWithSource = ImportItemJob & {
  sourceObject: ImportSourceObject | null;
};

/** 带非空 sourceObject 的 job（normalize 构建阶段）。 */
export type ImportItemJobWithSourceObject = ImportItemJob & {
  sourceObject: ImportSourceObject;
};

export type ImportJobJsonFields = {
  sourceRef?: unknown;
  sourceObject?: {
    metadata?: unknown;
    rawPayload?: unknown;
    externalId?: string | null;
  } | null;
  sourceUid?: string;
};

export function asImportJsonRecord(value: unknown): ImportJsonRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  return value as ImportJsonRecord;
}

export function asImportJsonRecordOrUndefined(
  value: unknown,
): ImportJsonRecord | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return value as ImportJsonRecord;
}

export function asImportItemSourceRef(value: unknown): ImportItemSourceRef {
  return asImportJsonRecord(value) as ImportItemSourceRef;
}

export function asImportSourceObjectMeta(
  value: unknown,
): ImportSourceObjectMeta {
  return asImportJsonRecord(value) as ImportSourceObjectMeta;
}

export function importJsonValue(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

/**
 * Redacts import identifiers (`sourceUid` / `externalId`) for server logs using
 * a deterministic short SHA-256 prefix so phone-number-like substrings derived
 * from uploaded filenames never enter log output in plaintext.
 */
export function redactImportIdentifierForLog(
  value: string | number | null | undefined,
): string {
  const normalized =
    typeof value === 'string'
      ? value.trim()
      : typeof value === 'number' && Number.isFinite(value)
        ? String(value)
        : '';
  if (!normalized) return '[redacted:empty]';
  const shortHash = createHash('sha256')
    .update(normalized)
    .digest('hex')
    .slice(0, 12);
  return `[redacted:${shortHash}]`;
}

/** Redacts sensitive identifier keys on structured import pipeline log data. */
export function redactImportLogData(
  data?: Record<string, unknown>,
): Record<string, unknown> | undefined {
  if (!data) return data;
  const sanitized: Record<string, unknown> = { ...data };
  for (const field of ['sourceUid', 'externalId'] as const) {
    if (field in sanitized && sanitized[field] != null) {
      const value = sanitized[field];
      if (typeof value === 'string' && value.startsWith('[redacted:')) {
        continue;
      }
      sanitized[field] = redactImportIdentifierForLog(
        typeof value === 'string' || typeof value === 'number'
          ? value
          : String(value),
      );
    }
  }
  return sanitized;
}

export function readImportString(...candidates: unknown[]): string | undefined {
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim();
    }
    if (typeof candidate === 'number' && Number.isFinite(candidate)) {
      return String(candidate);
    }
  }
  return undefined;
}

export function readImportNumber(...candidates: unknown[]): number | undefined {
  for (const candidate of candidates) {
    if (typeof candidate === 'number' && Number.isFinite(candidate)) {
      return candidate;
    }
    if (typeof candidate === 'string' && candidate.trim()) {
      const parsed = Number(candidate);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return undefined;
}

export function pickImportField(
  ...sources: Array<ImportJsonRecord | null | undefined>
): {
  string(...keys: string[]): string | undefined;
  number(...keys: string[]): number | undefined;
  record(key: string): ImportJsonRecord | undefined;
} {
  return {
    string(...keys: string[]) {
      for (const source of sources) {
        if (!source) continue;
        for (const key of keys) {
          const value = readImportString(source[key]);
          if (value != null) return value;
        }
      }
      return undefined;
    },
    number(...keys: string[]) {
      for (const source of sources) {
        if (!source) continue;
        for (const key of keys) {
          const value = readImportNumber(source[key]);
          if (value != null) return value;
        }
      }
      return undefined;
    },
    record(key: string) {
      for (const source of sources) {
        if (!source) continue;
        const value = source[key];
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          return value as ImportJsonRecord;
        }
      }
      return undefined;
    },
  };
}

/** markStatus 允许附带的可写字段。 */
export type ImportItemJobStatusExtra = {
  completedAt?: Date | null;
  lastError?: string | null;
  lastErrorCode?: string | null;
  availableAt?: Date;
  attempts?: number;
  startedAt?: Date | null;
};
export const IMPORT_ACTIVITY_START_IN_FUTURE =
  'IMPORT_ACTIVITY_START_IN_FUTURE';
