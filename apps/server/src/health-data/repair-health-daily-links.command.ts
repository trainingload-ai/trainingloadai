import {
  healthDailyFactSourceWhere,
  healthSessionFactSourceWhere,
} from './health-fact-eligibility';
/**
 * Repair and idempotently backfill canonical health projections after provider
 * or daily-projection eligibility rules change.
 *
 * Dry-run by default (`--dry-run` or omitting `--apply`). Apply mode runs
 * under a PostgreSQL advisory lock to:
 * 1. Unlink ineligible/deleted daily samples and rebuild affected daily rows.
 * 2. Backfill unprojected eligible daily samples (`dailyMetricId = null`).
 * 3. Backfill unassociated eligible health sessions (`canonicalSessionId = null`).
 */
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { HealthDataProvider } from '@prisma/client';
import * as path from 'path';
import configuration from '@/config/config';
import { PrismaService } from '@/prisma/prisma.service';
import { HealthDataRepository } from './persistence/health-data.repository';
import { HealthDataIngestService } from './health-data-ingest.service';
import { HealthSessionAssociationService } from './health-session-association.service';
import { RepairHealthDailyLinksModule as RepairHealthDailyLinksFeatureModule } from './repair-health-daily-links.module';

const COMMAND_LOCK_KEY = 'starshards:repair-health-daily-links-v1';

@Module({
  imports: [
    ConfigModule.forRoot({
      load: [configuration],
      isGlobal: true,
      envFilePath: [
        path.resolve(process.cwd(), '.env'),
        path.resolve(process.cwd(), '../../.env'),
      ],
    }),
    RepairHealthDailyLinksFeatureModule,
  ],
})
class RepairHealthDailyLinksModule {}

/** Parsed CLI options for bounded health projection repair and backfill. */
export type RepairHealthDailyLinksOptions = {
  apply: boolean;
  all: boolean;
  limit: number;
  provider?: HealthDataProvider;
};

function argumentValue(argv: readonly string[], name: string) {
  return argv
    .find((argument) => argument.startsWith(`${name}=`))
    ?.slice(name.length + 1)
    .trim();
}

/**
 * Acquire a PostgreSQL session advisory lock for exclusive repair runs.
 */
async function acquireCommandLock() {
  // Hold the session-scoped advisory lock on a dedicated PG connection.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Client } = require('pg') as typeof import('pg');
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  const result = await client.query<{ acquired: boolean }>(
    'SELECT pg_try_advisory_lock(hashtext($1)) AS acquired',
    [COMMAND_LOCK_KEY],
  );
  if (!result.rows[0]?.acquired) {
    await client.end();
    throw new Error('another health daily-link repair is already running');
  }
  return async () => {
    try {
      await client.query('SELECT pg_advisory_unlock(hashtext($1))', [
        COMMAND_LOCK_KEY,
      ]);
    } finally {
      await client.end();
    }
  };
}

export type RepairHealthDailyLinksSummary = {
  mode: 'apply' | 'dry-run';
  provider: string | null;
  normalizedSourceCount: number;
  scannedSourceCount: number;
  repairedDailyMetricCount: number;
  scannedUnprojectedSampleCount: number;
  backfilledDailyMetricCount: number;
  scannedUnassociatedSessionCount: number;
  backfilledCanonicalSessionCount: number;
  hasMore: boolean;
};

export function parseRepairHealthDailyLinksOptions(
  argv: readonly string[] = process.argv,
): RepairHealthDailyLinksOptions {
  const rawLimit = argumentValue(argv, '--limit');
  const limit = rawLimit === undefined ? 100 : Number(rawLimit);
  if (!Number.isInteger(limit) || limit <= 0 || limit > 10_000) {
    throw new Error('--limit must be an integer between 1 and 10000');
  }
  const rawProvider = argumentValue(argv, '--provider');
  const provider = rawProvider
    ? (rawProvider.toUpperCase() as HealthDataProvider)
    : undefined;
  const apply = argv.includes('--apply') && !argv.includes('--dry-run');
  return {
    apply,
    all: argv.includes('--all'),
    limit,
    ...(provider ? { provider } : {}),
  };
}

/**
 * Execute preview scan or locked repair + backfill across daily samples and
 * canonical health sessions. Emits PII-free aggregate counters only.
 */
export async function runHealthDailyLinksRepair(
  deps: {
    prisma: Pick<PrismaService, '$executeRawUnsafe'>;
    health: HealthDataRepository;
    healthIngest: Pick<HealthDataIngestService, 'rebuildDailyMetric'>;
    healthSessions: Pick<
      HealthSessionAssociationService,
      'reassociateExternalSession'
    >;
  },
  options: RepairHealthDailyLinksOptions,
): Promise<RepairHealthDailyLinksSummary> {
  const { prisma, health, healthIngest, healthSessions } = deps;
  const providerFilter = options.provider ? { provider: options.provider } : {};

  const normalizeProjectionEligibility = () =>
    prisma.$executeRawUnsafe(`
        UPDATE "t_external_health_sample"
        SET "project_to_daily" = false
        WHERE "project_to_daily" = true
          AND (
            "metric_type"::text = 'HEART_RATE_SAMPLE_BPM'
            OR "metadata"->>'grain' = 'POINT'
            OR "metadata"->>'dailyProjection' = 'disabled_until_increment_semantics_confirmed'
            OR "metadata"->>'normalizationStatus' = 'provider_separate_until_confirmed'
          )
      `);

  let normalizedSourceCount = options.apply
    ? await normalizeProjectionEligibility()
    : 0;
  let scanned = 0;
  let repaired = 0;
  let cursorId: string | undefined;
  const pageSize = Math.min(250, options.all ? 250 : options.limit);

  // Pass 1: Unlink ineligible or deleted daily source samples and rebuild affected metrics.
  while (true) {
    const dailyFactFilter = healthDailyFactSourceWhere();
    const page = await health.samples().findMany({
      where: {
        ...providerFilter,
        dailyMetricId: { not: null },
        OR: [
          { projectToDaily: false },
          { deletedAt: { not: null } },
          { NOT: dailyFactFilter },
        ],
        ...(cursorId ? { id: { gt: cursorId } } : {}),
      },
      orderBy: { id: 'asc' },
      take: pageSize,
      select: {
        id: true,
        dailyMetricId: true,
        dailyMetric: {
          select: { userId: true, date: true, metricType: true },
        },
      },
    });
    if (page.length === 0) {
      if (options.apply) {
        const newlyNormalized = await normalizeProjectionEligibility();
        normalizedSourceCount += newlyNormalized;
        if (newlyNormalized > 0) {
          cursorId = undefined;
          continue;
        }
      }
      break;
    }
    scanned += page.length;
    cursorId = page.at(-1)?.id;

    const affected = new Map<
      string,
      { userId: string; date: Date; metricType: string }
    >();
    for (const source of page) {
      if (!source.dailyMetricId || !source.dailyMetric) continue;
      affected.set(source.dailyMetricId, {
        userId: source.dailyMetric.userId,
        date: source.dailyMetric.date,
        metricType: String(source.dailyMetric.metricType),
      });
    }

    if (options.apply) {
      for (const metric of affected.values()) {
        await health.runTransaction(
          async (tx) => {
            await healthIngest.rebuildDailyMetric(
              {
                userId: metric.userId,
                localDate: metric.date,
                metricType: metric.metricType,
              },
              tx,
            );
          },
          { timeout: 30_000 },
        );
        repaired += 1;
      }
    }

    if (!options.all && scanned >= options.limit) break;
  }

  // Pass 2: Backfill eligible daily samples that have not yet been linked to a daily metric.
  let scannedUnprojectedSamples = 0;
  let backfilledDailyMetrics = 0;
  let sampleCursorId: string | undefined;
  const backfilledMetricKeys = new Set<string>();

  while (true) {
    const page = await health.samples().findMany({
      where: {
        ...healthDailyFactSourceWhere(),
        ...providerFilter,
        dailyMetricId: null,
        deletedAt: null,
        projectToDaily: true,
        value: { not: null },
        ...(sampleCursorId ? { id: { gt: sampleCursorId } } : {}),
      },
      orderBy: { id: 'asc' },
      take: pageSize,
      select: {
        id: true,
        userId: true,
        localDate: true,
        metricType: true,
      },
    });
    if (page.length === 0) break;
    scannedUnprojectedSamples += page.length;
    sampleCursorId = page.at(-1)?.id;

    const pendingKeys: Array<{
      userId: string;
      localDate: Date;
      metricType: string;
    }> = [];
    for (const sample of page) {
      const key = `${sample.userId}|${sample.localDate.toISOString().slice(0, 10)}|${sample.metricType}`;
      if (backfilledMetricKeys.has(key)) continue;
      backfilledMetricKeys.add(key);
      pendingKeys.push({
        userId: sample.userId,
        localDate: sample.localDate,
        metricType: String(sample.metricType),
      });
    }

    if (options.apply) {
      for (const metric of pendingKeys) {
        await health.runTransaction(
          async (tx) => {
            await healthIngest.rebuildDailyMetric(metric, tx);
          },
          { timeout: 30_000 },
        );
        backfilledDailyMetrics += 1;
      }
    }

    if (!options.all && scannedUnprojectedSamples >= options.limit) break;
  }

  // Pass 3: Idempotently associate eligible historical sessions (e.g. SLEEP/NAP)
  // that were stored before their provider became eligible for canonical projection.
  let scannedUnassociatedSessions = 0;
  let backfilledCanonicalSessions = 0;
  let sessionCursorId: string | undefined;

  while (true) {
    const page = await health.providerSessions().findMany({
      where: {
        ...healthSessionFactSourceWhere(),
        ...providerFilter,
        canonicalSessionId: null,
        deletedAt: null,
        ...(sessionCursorId ? { id: { gt: sessionCursorId } } : {}),
      },
      orderBy: { id: 'asc' },
      take: pageSize,
      select: {
        id: true,
      },
    });
    if (page.length === 0) break;
    scannedUnassociatedSessions += page.length;
    sessionCursorId = page.at(-1)?.id;

    if (options.apply) {
      for (const session of page) {
        const result = await healthSessions.reassociateExternalSession(
          session.id,
        );
        if (result.canonicalSessionId) {
          backfilledCanonicalSessions += 1;
        }
      }
    }

    if (!options.all && scannedUnassociatedSessions >= options.limit) break;
  }

  return {
    mode: options.apply ? 'apply' : 'dry-run',
    provider: options.provider ?? null,
    normalizedSourceCount,
    scannedSourceCount: scanned,
    repairedDailyMetricCount: repaired,
    scannedUnprojectedSampleCount: scannedUnprojectedSamples,
    backfilledDailyMetricCount: backfilledDailyMetrics,
    scannedUnassociatedSessionCount: scannedUnassociatedSessions,
    backfilledCanonicalSessionCount: backfilledCanonicalSessions,
    hasMore:
      !options.all &&
      (scanned >= options.limit ||
        scannedUnprojectedSamples >= options.limit ||
        scannedUnassociatedSessions >= options.limit),
  };
}

/** Run CLI preview scan or locked repair/backfill transaction sequence. */
async function run() {
  const options = parseRepairHealthDailyLinksOptions(process.argv);
  const app = await NestFactory.createApplicationContext(
    RepairHealthDailyLinksModule,
    { logger: ['error', 'warn'] },
  );
  let releaseLock: (() => Promise<void>) | undefined;
  try {
    const prisma = app.get(PrismaService);
    const healthIngest = app.get(HealthDataIngestService);
    const healthSessions = app.get(HealthSessionAssociationService);
    const health = app.get(HealthDataRepository);
    if (options.apply) releaseLock = await acquireCommandLock();

    const summary = await runHealthDailyLinksRepair(
      { prisma, health, healthIngest, healthSessions },
      options,
    );
    console.log(JSON.stringify(summary));
  } finally {
    await releaseLock?.();
    await app.close();
  }
}

if (require.main === module) {
  void run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
