import type { Prisma } from '@prisma/client';
import { accountZone } from '@/timezone/training-period';
import dayjs = require('dayjs');
import utc = require('dayjs/plugin/utc');
import timezonePlugin = require('dayjs/plugin/timezone');

dayjs.extend(utc);
dayjs.extend(timezonePlugin);

export const ATHLETE_CHANGE_DOMAINS = [
  'activity',
  'load',
  'plan',
  'health',
  'memory',
  'competition',
  'delivery',
] as const;

export type AthleteChangeDomain = (typeof ATHLETE_CHANGE_DOMAINS)[number];

export type AthleteChangeType =
  | 'created'
  | 'updated'
  | 'recomputed'
  | 'deleted'
  | 'withdrawn';

export type AthleteChangeSummary = {
  date?: string | null;
  sportType?: string | null;
  status?: string | null;
  revision?: number | null;
  metricType?: string | null;
  provider?: string | null;
  workoutId?: string | null;
  syncState?: string | null;
  markerType?: string | null;
  version?: number | null;
  semanticVersion?: number | null;
};

export type AthleteChangeItem = {
  eventId: string;
  seq: number;
  section: AthleteChangeDomain;
  entityType: string;
  entityId: string;
  changeType: AthleteChangeType;
  occurredAt: string | null;
  committedAt: string;
  lateArrival: boolean;
  summary: AthleteChangeSummary | null;
};

export type ReadAthleteChangesOptions = {
  domains: readonly AthleteChangeDomain[];
  afterSeq?: number;
  highWaterSeq?: number;
  since?: Date;
  limit: number;
  asOf: Date;
};

export type ReadAthleteChangesResult =
  | {
      status: 'RESET_REQUIRED';
      reason: 'RETENTION_EXPIRED' | 'SEQUENCE_OUT_OF_RANGE';
    }
  | {
      status: 'OK';
      timezone: string;
      highWaterSeq: number;
      retentionFloorSeq: number;
      coverage: 'COMPLETE' | 'PARTIAL';
      resyncRange: { from: string; through: string } | null;
      hasMoreAfterLimit: boolean;
      items: AthleteChangeItem[];
    };

const LATE_ARRIVAL_MS = 24 * 60 * 60 * 1000;

const VALID_CHANGE_TYPES = new Set<AthleteChangeType>([
  'created',
  'updated',
  'recomputed',
  'deleted',
  'withdrawn',
]);

const VALID_DOMAINS = new Set<string>(ATHLETE_CHANGE_DOMAINS);

function toSafeNumber(value: bigint | number | null | undefined): number {
  const num = typeof value === 'bigint' ? Number(value) : Number(value ?? 0);
  if (!Number.isSafeInteger(num) || num < 0) {
    throw new RangeError('Change sequence exceeds safe integer range');
  }
  return num;
}

function sanitizeSummary(
  changeType: AthleteChangeType,
  raw: unknown,
): AthleteChangeSummary | null {
  if (changeType === 'deleted' || changeType === 'withdrawn') {
    return null;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const source = raw as Record<string, unknown>;
  const summary: AthleteChangeSummary = {};
  const strKeys = [
    'date',
    'sportType',
    'status',
    'metricType',
    'provider',
    'workoutId',
    'syncState',
    'markerType',
  ] as const;
  for (const key of strKeys) {
    const val = source[key];
    if (typeof val === 'string' && val.length > 0) {
      summary[key] = val;
    }
  }
  const intKeys = ['revision', 'version', 'semanticVersion'] as const;
  for (const key of intKeys) {
    const val = source[key];
    if (typeof val === 'number' && Number.isInteger(val)) {
      summary[key] = val;
    }
  }
  return Object.keys(summary).length > 0 ? summary : null;
}

function localDate(value: Date, timezone: string): string {
  return dayjs(value).tz(timezone).format('YYYY-MM-DD');
}

export async function readAthleteChanges(
  db: Prisma.TransactionClient,
  userId: string,
  options: ReadAthleteChangesOptions,
): Promise<ReadAthleteChangesResult> {
  const sequence = await db.athleteChangeSequence.findUnique({
    where: { userId },
    select: { lastSeq: true, retentionFloorSeq: true },
  });

  const lastSeq = toSafeNumber(sequence?.lastSeq ?? BigInt(0));
  const retentionFloorSeq = toSafeNumber(
    sequence?.retentionFloorSeq ?? BigInt(0),
  );

  if (options.afterSeq !== undefined) {
    if (options.afterSeq < retentionFloorSeq) {
      return { status: 'RESET_REQUIRED', reason: 'RETENTION_EXPIRED' };
    }
    if (options.afterSeq > lastSeq) {
      return { status: 'RESET_REQUIRED', reason: 'SEQUENCE_OUT_OF_RANGE' };
    }
    if (options.highWaterSeq !== undefined) {
      if (
        options.highWaterSeq < options.afterSeq ||
        options.highWaterSeq > lastSeq
      ) {
        return { status: 'RESET_REQUIRED', reason: 'SEQUENCE_OUT_OF_RANGE' };
      }
      if (
        options.highWaterSeq > 0 &&
        retentionFloorSeq >= options.highWaterSeq &&
        options.afterSeq < options.highWaterSeq
      ) {
        return { status: 'RESET_REQUIRED', reason: 'RETENTION_EXPIRED' };
      }
    }
  }

  const timezone = await accountZone(db, userId, options.asOf);
  const highWaterSeq = options.highWaterSeq ?? lastSeq;
  const take = Math.max(1, Math.min(options.limit, 100));

  const seqFilter: Prisma.BigIntFilter = { lte: BigInt(highWaterSeq) };
  if (options.afterSeq !== undefined) {
    seqFilter.gt = BigInt(options.afterSeq);
  }

  const rows = options.domains.length
    ? await db.athleteChangeLog.findMany({
        where: {
          userId,
          domain: { in: [...options.domains] },
          seq: seqFilter,
          ...(options.afterSeq === undefined && options.since
            ? { committedAt: { gte: options.since } }
            : {}),
        },
        orderBy: { seq: 'asc' },
        take: take + 1,
        select: {
          seq: true,
          domain: true,
          entityType: true,
          entityId: true,
          changeType: true,
          occurredAt: true,
          committedAt: true,
          metadata: true,
        },
      })
    : [];

  const hasMoreAfterLimit = rows.length > take;
  const items: AthleteChangeItem[] = rows
    .slice(0, take)
    .flatMap((row): AthleteChangeItem[] => {
      if (!VALID_DOMAINS.has(row.domain)) return [];
      const changeType: AthleteChangeType = VALID_CHANGE_TYPES.has(
        row.changeType as AthleteChangeType,
      )
        ? (row.changeType as AthleteChangeType)
        : 'updated';
      const seq = toSafeNumber(row.seq);
      const lateArrival =
        changeType === 'created' &&
        row.occurredAt != null &&
        row.committedAt.getTime() - row.occurredAt.getTime() > LATE_ARRIVAL_MS;
      return [
        {
          eventId: `chg:${seq}`,
          seq,
          section: row.domain as AthleteChangeDomain,
          entityType: row.entityType,
          entityId: row.entityId,
          changeType,
          occurredAt: row.occurredAt ? row.occurredAt.toISOString() : null,
          committedAt: row.committedAt.toISOString(),
          lateArrival,
          summary: sanitizeSummary(changeType, row.metadata),
        },
      ];
    });

  const isWindowMode = options.afterSeq === undefined;
  const resyncRange =
    isWindowMode && options.since
      ? {
          from: localDate(options.since, timezone),
          through: localDate(options.asOf, timezone),
        }
      : null;

  return {
    status: 'OK',
    timezone,
    highWaterSeq,
    retentionFloorSeq,
    coverage: isWindowMode ? 'PARTIAL' : 'COMPLETE',
    resyncRange,
    hasMoreAfterLimit,
    items,
  };
}
