import type { Prisma } from '@prisma/client';

/** Hard UTF-8 byte ceiling for persisted metric originPayload JSONB columns. */
export const MAX_METRIC_ORIGIN_PAYLOAD_BYTES = 4096;

const MAX_DEPTH = 4;
const MAX_KEYS_PER_OBJECT = 48;
const MAX_GENERIC_ARRAY_ITEMS = 32;
const MAX_SOURCE_ACTIVITY_IDS = 64;
const MAX_STRING_CHARS = 256;

const STRIPPED_HEAVY_KEYS = new Set([
  'athlete',
  'rawathlete',
  'raw_athlete',
  'rawpayload',
  'raw_payload',
  'raw',
  'payload',
  'activity',
  'activities',
  'wellness',
  'laps',
  'samples',
  'records',
  'streams',
  'sportsettings',
  'sport_settings',
  'rawresponse',
  'raw_response',
  'workouts',
  'events',
]);

/**
 * Keys preserved with highest priority when an oversized payload must degrade
 * into a compact truncated summary. Covers every key actively read by causal
 * replay, power-peak evidence, monthly baseline cooldown/downstream checks,
 * zone delete tombstones, and provenance audits.
 */
const PRIORITY_SUMMARY_KEYS = [
  'activityId',
  'sourceActivityIds',
  'manualUpdatedAt',
  'pendingDownstream',
  'method',
  'action',
  'source',
  'provider',
  'trigger',
  'eventType',
  'reason',
  'externalId',
  'athleteId',
  'metricType',
  'sportType',
  'type',
  'sport',
  'recordedAt',
  'effectiveDate',
  'syncedAt',
  'calculationId',
  'model',
  'windowDays',
] as const;

function utf8JsonBytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value) ?? 'null', 'utf8');
}

function truncateString(value: string, maxChars = MAX_STRING_CHARS): string {
  if (value.length <= maxChars) return value;
  let cut = Math.max(0, maxChars - 3);
  // Avoid splitting a UTF-16 surrogate pair (high surrogate 0xD800..0xDBFF),
  // which would emit lone-surrogate JSON rejected by PostgreSQL jsonb (22P02).
  if (cut > 0 && cut < value.length) {
    const code = value.charCodeAt(cut - 1);
    if (code >= 0xd800 && code <= 0xdbff) {
      cut -= 1;
    }
  }
  return `${value.slice(0, cut)}...`;
}

function sanitizeJsonValue(
  value: unknown,
  depth: number,
  keyName?: string,
): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : null;
  }
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'string') return truncateString(value);

  if (Array.isArray(value)) {
    if (keyName === 'sourceActivityIds') {
      const ids: number[] = [];
      for (const item of value) {
        if (typeof item === 'number' && Number.isInteger(item) && item > 0) {
          ids.push(item);
          if (ids.length >= MAX_SOURCE_ACTIVITY_IDS) break;
        }
      }
      return ids;
    }
    if (depth >= MAX_DEPTH) return undefined;
    const items: unknown[] = [];
    const limit = Math.min(value.length, MAX_GENERIC_ARRAY_ITEMS);
    for (let index = 0; index < limit; index += 1) {
      const cleaned = sanitizeJsonValue(value[index], depth + 1);
      if (cleaned !== undefined) items.push(cleaned);
    }
    return items;
  }

  if (typeof value === 'object') {
    if (depth >= MAX_DEPTH) return undefined;
    const record = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    let keptKeys = 0;
    const visitEntry = (key: string, entry: unknown) => {
      if (entry === undefined || typeof entry === 'function') return;
      if (STRIPPED_HEAVY_KEYS.has(key.toLowerCase())) return;
      if (keptKeys >= MAX_KEYS_PER_OBJECT) return;
      const cleaned = sanitizeJsonValue(entry, depth + 1, key);
      if (cleaned !== undefined) {
        out[key] = cleaned;
        keptKeys += 1;
      }
    };
    if (depth === 0) {
      const seenPriority = new Set<string>();
      for (const key of PRIORITY_SUMMARY_KEYS) {
        if (Object.prototype.hasOwnProperty.call(record, key)) {
          seenPriority.add(key);
          visitEntry(key, record[key]);
          if (keptKeys >= MAX_KEYS_PER_OBJECT) break;
        }
      }
      for (const [key, entry] of Object.entries(record)) {
        if (keptKeys >= MAX_KEYS_PER_OBJECT) break;
        if (seenPriority.has(key)) continue;
        visitEntry(key, entry);
      }
    } else {
      for (const [key, entry] of Object.entries(record)) {
        if (keptKeys >= MAX_KEYS_PER_OBJECT) break;
        visitEntry(key, entry);
      }
    }
    return out;
  }

  return undefined;
}

function buildCompactSummary(
  source: unknown,
  maxBytes: number,
): Record<string, unknown> {
  const summary: Record<string, unknown> = { _truncated: true };
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return summary;
  }
  const record = source as Record<string, unknown>;
  for (const key of PRIORITY_SUMMARY_KEYS) {
    if (!(key in record)) continue;
    const raw = record[key];
    if (raw === undefined) continue;
    let candidateValue: unknown;
    if (key === 'sourceActivityIds' && Array.isArray(raw)) {
      const ids = raw
        .filter(
          (item): item is number =>
            typeof item === 'number' && Number.isInteger(item) && item > 0,
        )
        .slice(0, MAX_SOURCE_ACTIVITY_IDS);
      if (ids.length === 0) continue;
      candidateValue = ids;
    } else if (key === 'pendingDownstream' && raw && typeof raw === 'object') {
      const pending = raw as Record<string, unknown>;
      candidateValue = {
        ...(pending.fitnessInvalidate === true
          ? { fitnessInvalidate: true }
          : {}),
        ...(pending.planRevision === true ? { planRevision: true } : {}),
        ...(pending.bodyContextChange === true
          ? { bodyContextChange: true }
          : {}),
      };
    } else if (typeof raw === 'string') {
      candidateValue = truncateString(raw, 128);
    } else if (typeof raw === 'bigint') {
      candidateValue = truncateString(raw.toString(), 128);
    } else if (
      typeof raw === 'number' ||
      typeof raw === 'boolean' ||
      raw === null
    ) {
      candidateValue =
        typeof raw === 'number' && !Number.isFinite(raw) ? null : raw;
    } else if (raw instanceof Date) {
      candidateValue = Number.isFinite(raw.getTime())
        ? raw.toISOString()
        : null;
    } else {
      continue;
    }

    const trial = { ...summary, [key]: candidateValue };
    if (utf8JsonBytes(trial) <= maxBytes) {
      summary[key] = candidateValue;
    } else if (
      key === 'sourceActivityIds' &&
      Array.isArray(candidateValue) &&
      candidateValue.length > 1
    ) {
      // Preserve at least a prefix of sourceActivityIds so causal checks remain accurate.
      let count = Math.min(candidateValue.length, 8);
      while (count > 0) {
        const sliced = candidateValue.slice(0, count);
        if (utf8JsonBytes({ ...summary, [key]: sliced }) <= maxBytes) {
          summary[key] = sliced;
          break;
        }
        count -= 1;
      }
    }
  }
  return summary;
}

/**
 * Deterministically strips heavy nested provider payloads (such as raw
 * `athlete`, `activity`, `wellness`, or `samples` blobs) and enforces a hard
 * UTF-8 byte cap (default 4 KB) for `origin_payload` JSONB columns.
 */
export function sanitizeMetricOriginPayload(
  payload: unknown,
  maxBytes: number = MAX_METRIC_ORIGIN_PAYLOAD_BYTES,
): Prisma.InputJsonValue | null | undefined {
  if (payload === undefined) return undefined;
  if (payload === null) return null;

  const limit = Math.max(64, Math.floor(maxBytes));
  const cleaned = sanitizeJsonValue(payload, 0);
  if (cleaned === undefined || cleaned === null) return null;

  if (utf8JsonBytes(cleaned) <= limit) {
    return cleaned as Prisma.InputJsonValue;
  }

  return buildCompactSummary(payload, limit) as Prisma.InputJsonValue;
}
