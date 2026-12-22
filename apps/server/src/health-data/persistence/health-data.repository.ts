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

export class HealthUserLockBusyError extends Error {
  readonly code = 'HEALTH_USER_LOCK_BUSY';

  constructor(readonly cause?: unknown) {
    super('HEALTH_USER_LOCK_BUSY');
  }
}

@Injectable()
export class HealthDataRepository {
  constructor(private readonly prisma: PrismaService) {}

  dailyMetrics(tx?: PrismaClientSlice<'userDailyHealthMetric'>) {
    return prismaModel(this.prisma, tx).userDailyHealthMetric;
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

  /** Serialize source registration with publication for the same athlete. */
  runDailyPublicationTransaction<T>(
    userId: string,
    fn: (tx: PrismaTx) => Promise<T>,
  ) {
    return this.runTransaction(
      async (tx) => {
        await this.lockDailyUser(tx, userId);
        return fn(tx);
      },
      { timeout: 30_000 },
    );
  }

  transaction(operations: Prisma.PrismaPromise<unknown>[]) {
    return this.prisma.$transaction(operations);
  }
}
