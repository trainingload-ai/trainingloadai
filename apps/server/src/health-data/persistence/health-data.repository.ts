import { setTimeout as delay } from 'node:timers/promises';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import {
  TRY_HASHTEXT_ADVISORY_XACT_LOCK_SQL,
  isLockNotAvailable,
} from '@/prisma/hashtext-advisory-lock';
import {
  prismaModel,
  type PrismaClientSlice,
  type PrismaTx,
} from '@/prisma/prisma-db';

export const MAX_DAILY_LOCK_ATTEMPTS = 4;
const MAX_LOCK_CAUSE_DEPTH = 8;

export class HealthUserLockBusyError extends Error {
  readonly code = 'HEALTH_USER_LOCK_BUSY';

  constructor(readonly cause?: unknown) {
    super('HEALTH_USER_LOCK_BUSY');
  }
}

export function isHealthUserLockBusy(error: unknown): boolean {
  if (isLockNotAvailable(error)) return true;
  const visited = new Set<unknown>();
  let current: unknown = error;
  for (let depth = 0; depth < MAX_LOCK_CAUSE_DEPTH; depth += 1) {
    if (!current || typeof current !== 'object' || visited.has(current)) {
      return false;
    }
    visited.add(current);
    if (
      current instanceof HealthUserLockBusyError ||
      (current as { code?: unknown }).code === 'HEALTH_USER_LOCK_BUSY'
    ) {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/** Bounded exponential backoff plus jitter for real-time health lock retries. */
export function healthDailyLockRetryDelayMs(attempt: number): number {
  const backoffMs = Math.min(1000, 150 * 2 ** Math.max(0, attempt - 1));
  const jitterMs = Math.floor(Math.random() * 100);
  return backoffMs + jitterMs;
}

export type LockedHealthSnapshotRow = {
  id: string;
  userId: string;
  sourceObjectId: string;
  canonicalChecksum: string;
  manifestStatus: string | null;
};

@Injectable()
export class HealthDataRepository {
  constructor(private readonly prisma: PrismaService) {}

  dailyMetrics(tx?: PrismaClientSlice<'userDailyHealthMetric'>) {
    return prismaModel(this.prisma, tx).userDailyHealthMetric;
  }

  dailyMetricRevisions(tx?: PrismaClientSlice<'healthDailyFactRevision'>) {
    return prismaModel(this.prisma, tx).healthDailyFactRevision;
  }

  observations(tx?: PrismaClientSlice<'externalHealthObservation'>) {
    return prismaModel(this.prisma, tx).externalHealthObservation;
  }

  samples(tx?: PrismaClientSlice<'externalHealthSample'>) {
    return prismaModel(this.prisma, tx).externalHealthSample;
  }

  providerSessions(tx?: PrismaClientSlice<'externalHealthSession'>) {
    return prismaModel(this.prisma, tx).externalHealthSession;
  }

  activities(tx?: PrismaClientSlice<'activity'>) {
    return prismaModel(this.prisma, tx).activity;
  }

  providerSegments(tx?: PrismaClientSlice<'externalHealthSessionSegment'>) {
    return prismaModel(this.prisma, tx).externalHealthSessionSegment;
  }

  sessions(tx?: PrismaClientSlice<'canonicalHealthSession'>) {
    return prismaModel(this.prisma, tx).canonicalHealthSession;
  }

  snapshots(tx?: PrismaClientSlice<'canonicalHealthSnapshot'>) {
    return prismaModel(this.prisma, tx).canonicalHealthSnapshot;
  }

  seriesFiles(tx?: PrismaClientSlice<'healthSeriesFile'>) {
    return prismaModel(this.prisma, tx).healthSeriesFile;
  }

  runTransaction<T>(
    fn: (tx: PrismaTx) => Promise<T>,
    options?: {
      maxWait?: number;
      timeout?: number;
      isolationLevel?: Prisma.TransactionIsolationLevel;
    },
  ): Promise<T> {
    return this.prisma.$transaction(fn, options);
  }

  /**
   * Lock canonical health snapshot rows in deterministic ID order so staging
   * series writes and publication transitions never race or deadlock.
   */
  async lockSnapshots(
    tx: PrismaTx,
    snapshotIds: readonly string[],
  ): Promise<LockedHealthSnapshotRow[]> {
    const ids = [...new Set(snapshotIds)].sort();
    if (!ids.length) return [];
    return tx.$queryRaw<LockedHealthSnapshotRow[]>`
      SELECT
        id,
        user_id AS "userId",
        source_object_id AS "sourceObjectId",
        canonical_checksum AS "canonicalChecksum",
        manifest->>'status' AS "manifestStatus"
      FROM t_canonical_health_snapshot
      WHERE id = ANY(${ids}::text[])
      ORDER BY id ASC
      FOR UPDATE
    `;
  }

  async lockDailyUser(tx: PrismaTx, userId: string) {
    // Bound subsequent blocking statements even in caller-owned transactions.
    // Try the user lock without raising a PostgreSQL error on every collision:
    // Prisma logs SQL errors before a worker can catch and requeue them.
    await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '1500ms'");
    try {
      for (const waitMs of [0, 10, 30, 90, 270, 500, 600]) {
        if (waitMs) await delay(waitMs);
        const [lock] = await tx.$queryRawUnsafe<Array<{ locked: boolean }>>(
          TRY_HASHTEXT_ADVISORY_XACT_LOCK_SQL,
          `health-daily-user|${userId}`,
        );
        if (lock.locked) return;
      }
      throw new HealthUserLockBusyError();
    } catch (error) {
      if (isLockNotAvailable(error)) throw new HealthUserLockBusyError(error);
      throw error;
    }
  }

  /**
   * Retry lock contention outside the transaction with bounded exponential
   * backoff + jitter so real-time callers (e.g. Intervals/Apple Health) recover
   * cleanly without ever retrying inside an aborted PostgreSQL transaction.
   */
  async withDailyLockRetry<T>(
    work: () => Promise<T>,
    options?: {
      maxAttempts?: number;
      wait?: (attempt: number) => Promise<void>;
    },
  ): Promise<T> {
    const maxAttempts = Math.max(
      1,
      options?.maxAttempts ?? MAX_DAILY_LOCK_ATTEMPTS,
    );
    const wait =
      options?.wait ??
      (async (attempt: number) => {
        await delay(healthDailyLockRetryDelayMs(attempt));
      });
    let attempt = 0;
    while (true) {
      try {
        return await work();
      } catch (error) {
        if (!isHealthUserLockBusy(error) || ++attempt >= maxAttempts) {
          throw error;
        }
        await wait(attempt);
      }
    }
  }

  /** Serialize source registration with publication for the same athlete. */
  runDailyPublicationTransaction<T>(
    userId: string,
    fn: (tx: PrismaTx) => Promise<T>,
    options?: {
      retryOnLockBusy?: boolean;
      maxAttempts?: number;
      wait?: (attempt: number) => Promise<void>;
    },
  ) {
    const run = () =>
      this.runTransaction(
        async (tx) => {
          await this.lockDailyUser(tx, userId);
          return fn(tx);
        },
        { timeout: 30_000 },
      );
    return options?.retryOnLockBusy
      ? this.withDailyLockRetry(run, options)
      : run();
  }

  transaction(operations: Prisma.PrismaPromise<unknown>[]) {
    return this.prisma.$transaction(operations);
  }
}
