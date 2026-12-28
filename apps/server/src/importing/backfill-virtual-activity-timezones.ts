import {
  normalizeIndoorOrVirtualSportDefinitionCode,
  type ActivityEnvironment,
} from '@/activity/indoor-virtual-activity.policy';
import {
  classifyActivityEnvironmentFromRow,
  toActivityEnvironmentCandidateFromRow,
  type ActivityTemporalRow,
} from '@/timezone/activity-temporal.util';
import {
  calendarDateInTimezone,
  normalizeIanaTimezone,
} from '@/timezone/athlete-timezone';

export type VirtualTimezoneBackfillSourceRow = {
  id: string;
  isPrimary: boolean;
  isActive?: boolean | null;
  metadata: unknown;
};

export type VirtualTimezoneBackfillCandidate = {
  id: number;
  userId: string;
  hashId: string;
  sportType: string | null;
  sportDefinitionCode: string | null;
  subSport: number | null;
  activityName: string | null;
  startTime: Date | null;
  timezone: string | null;
  startLat: number | { toNumber(): number } | null;
  startLng: number | { toNumber(): number } | null;
  activitySources: readonly VirtualTimezoneBackfillSourceRow[];
  fitnessMetricsSnapshot: {
    activityId: number;
    pmcLocalDate: string | null;
  } | null;
};

export type VirtualTimezoneSourcePatch = {
  sourceId: string;
  nextMetadata: Record<string, unknown>;
};

export type VirtualTimezoneBackfillPlan = {
  environment: ActivityEnvironment;
  isVirtual: boolean;
  isIndoorOrVirtual: boolean;
  environmentSignals: string[];
  shouldClearTimezone: boolean;
  nextSportDefinitionCode: string | null;
  shouldUpdateSportDefinitionCode: boolean;
  sourcePatches: VirtualTimezoneSourcePatch[];
  nextPmcLocalDate: string | null;
  shouldUpdatePmcLocalDate: boolean;
  shouldApply: boolean;
};

export type VirtualTimezoneBackfillSample = {
  activityId: number;
  hashIdMasked: string;
  environment: ActivityEnvironment;
  beforeTimezone: string | null;
  afterTimezone: string | null;
  beforeSportDefinitionCode: string | null;
  afterSportDefinitionCode: string | null;
  beforePmcLocalDate: string | null;
  afterPmcLocalDate: string | null;
  sourcePatchesCount: number;
  environmentSignals: string[];
  wouldUpdate: boolean;
};

export type VirtualTimezoneBackfillReport = {
  mode: 'dry-run' | 'apply';
  userId: string | null;
  batchSize: number;
  batches: number;
  scanned: number;
  matchedVirtual: number;
  matchedIndoorSportFixes: number;
  plannedTimezoneClears: number;
  appliedTimezoneClears: number;
  plannedSportDefinitionUpdates: number;
  appliedSportDefinitionUpdates: number;
  plannedSourceMetadataPatches: number;
  appliedSourceMetadataPatches: number;
  plannedPmcDateUpdates: number;
  appliedPmcDateUpdates: number;
  affectedUserIds: string[];
  samples: VirtualTimezoneBackfillSample[];
};

export type VirtualTimezoneBackfillDb = {
  activity: {
    findMany: (args: {
      where: {
        state: 1;
        mergedIntoActivityId: null;
        userId?: string;
        id?: { gt: number };
      };
      orderBy: { id: 'asc' };
      take: number;
      select: {
        id: true;
        userId: true;
        hashId: true;
        sportType: true;
        sportDefinitionCode: true;
        subSport: true;
        activityName: true;
        startTime: true;
        timezone: true;
        startLat: true;
        startLng: true;
        activitySources: {
          where: { isActive: true };
          orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }];
          select: {
            id: true;
            isPrimary: true;
            isActive: true;
            metadata: true;
          };
        };
        fitnessMetricsSnapshot: {
          select: {
            activityId: true;
            pmcLocalDate: true;
          };
        };
      };
    }) => Promise<VirtualTimezoneBackfillCandidate[]>;
    updateMany: (args: {
      where: {
        id: number;
        timezone?: { not: null };
        sportDefinitionCode?: string | null;
      };
      data: {
        timezone?: null;
        sportDefinitionCode?: string;
      };
    }) => Promise<{ count: number }>;
  };
  activitySource: {
    update: (args: {
      where: { id: string };
      data: { metadata: Record<string, unknown> };
    }) => Promise<unknown>;
  };
  activityFitnessMetricsSnapshot: {
    updateMany: (args: {
      where: { activityId: number };
      data: { pmcLocalDate: string };
    }) => Promise<{ count: number }>;
  };
};

export type ParsedVirtualTimezoneBackfillArgs = {
  apply: boolean;
  batchSize: number;
  sampleLimit: number;
  userId: string | null;
};

function asObjectRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? { ...(value as Record<string, unknown>) }
    : {};
}

function maskHashId(hashId: string): string {
  const trimmed = String(hashId ?? '').trim();
  if (trimmed.length <= 6) return '***';
  return `${trimmed.slice(0, 4)}***${trimmed.slice(-2)}`;
}

function hasNonEmptyStringArray(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((item) => typeof item === 'string' && item.trim().length > 0)
  );
}

export function parseVirtualTimezoneBackfillArgs(
  argv: readonly string[],
): ParsedVirtualTimezoneBackfillArgs {
  let apply = false;
  let batchSize = 200;
  let sampleLimit = 25;
  let userId: string | null = null;

  for (const rawArg of argv) {
    const arg = String(rawArg ?? '').trim();
    if (!arg || arg === '--dry-run') continue;
    if (arg === '--apply') {
      apply = true;
      continue;
    }
    if (arg.startsWith('--batch-size=')) {
      const parsed = Number(arg.slice('--batch-size='.length));
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1000) {
        throw new Error('INVALID_BATCH_SIZE');
      }
      batchSize = parsed;
      continue;
    }
    if (arg.startsWith('--sample-limit=')) {
      const parsed = Number(arg.slice('--sample-limit='.length));
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 200) {
        throw new Error('INVALID_SAMPLE_LIMIT');
      }
      sampleLimit = parsed;
      continue;
    }
    if (arg.startsWith('--user-id=')) {
      const parsed = arg.slice('--user-id='.length).trim();
      if (!parsed) throw new Error('INVALID_USER_ID');
      userId = parsed;
      continue;
    }
    throw new Error('UNKNOWN_ARGUMENT');
  }

  return { apply, batchSize, sampleLimit, userId };
}

/**
 * Pure, idempotent planner for repairing historical virtual and misclassified
 * indoor activities:
 * - Clears synthetic GPS timezones (e.g. Zwift Watopia -> Pacific/Guadalcanal)
 *   and recomputes `pmcLocalDate` for `VIRTUAL` rows;
 * - Normalizes misclassified `ROAD_CYCLING` / `ROAD_RUNNING` / empty generic
 *   `sportDefinitionCode` values to `INDOOR_CYCLING` / `TREADMILL_RUNNING` for
 *   both `VIRTUAL` and `INDOOR` rows (preserving existing indoor codes and
 *   `WALKING` / `HIKING`);
 * - Backfills `ActivitySource.metadata.environment` and `environmentSignals`.
 */
export function planVirtualActivityTimezoneBackfill(
  row: VirtualTimezoneBackfillCandidate,
  athleteTimezone: string | null,
): VirtualTimezoneBackfillPlan {
  const temporalRow = row as ActivityTemporalRow;
  const env = classifyActivityEnvironmentFromRow(temporalRow);
  const currentSportCode = row.sportDefinitionCode ?? null;
  if (!env.isIndoorOrVirtual) {
    return {
      environment: env.environment,
      isVirtual: false,
      isIndoorOrVirtual: false,
      environmentSignals: [],
      shouldClearTimezone: false,
      nextSportDefinitionCode: currentSportCode,
      shouldUpdateSportDefinitionCode: false,
      sourcePatches: [],
      nextPmcLocalDate: row.fitnessMetricsSnapshot?.pmcLocalDate ?? null,
      shouldUpdatePmcLocalDate: false,
      shouldApply: false,
    };
  }

  const normalizedSportCode = normalizeIndoorOrVirtualSportDefinitionCode({
    sportType: row.sportType,
    sportDefinitionCode: currentSportCode,
    classification: env,
    candidate: toActivityEnvironmentCandidateFromRow(temporalRow),
  });
  const shouldUpdateSportDefinitionCode = Boolean(
    normalizedSportCode &&
    normalizedSportCode !== (currentSportCode?.trim().toUpperCase() ?? null),
  );
  const nextSportDefinitionCode = shouldUpdateSportDefinitionCode
    ? normalizedSportCode
    : currentSportCode;

  // For non-virtual INDOOR rows, only repair rows whose sportDefinitionCode was
  // misclassified (e.g. trainer=true + ROAD_CYCLING) so clean indoor activities
  // such as STRENGTH_TRAINING/POOL_SWIMMING/INDOOR_CYCLING are not churned.
  if (env.environment === 'INDOOR' && !shouldUpdateSportDefinitionCode) {
    return {
      environment: env.environment,
      isVirtual: false,
      isIndoorOrVirtual: true,
      environmentSignals: env.environmentSignals,
      shouldClearTimezone: false,
      nextSportDefinitionCode: currentSportCode,
      shouldUpdateSportDefinitionCode: false,
      sourcePatches: [],
      nextPmcLocalDate: row.fitnessMetricsSnapshot?.pmcLocalDate ?? null,
      shouldUpdatePmcLocalDate: false,
      shouldApply: false,
    };
  }

  const isVirtual = env.environment === 'VIRTUAL';
  const shouldClearTimezone = isVirtual && row.timezone !== null;
  const targetEnvironment = env.environment;
  const sourcePatches: VirtualTimezoneSourcePatch[] = [];
  for (const source of row.activitySources) {
    if (source.isActive === false) continue;
    const currentMeta = asObjectRecord(source.metadata);
    const hasEnvironment =
      String(currentMeta.environment ?? '')
        .trim()
        .toUpperCase() === targetEnvironment;
    const hasSignals =
      env.environmentSignals.length === 0 ||
      hasNonEmptyStringArray(currentMeta.environmentSignals);
    if (!hasEnvironment || !hasSignals) {
      sourcePatches.push({
        sourceId: source.id,
        nextMetadata: {
          ...currentMeta,
          environment: targetEnvironment,
          ...(env.environmentSignals.length > 0
            ? { environmentSignals: env.environmentSignals }
            : {}),
        },
      });
    }
  }

  const normalizedAthleteTz = normalizeIanaTimezone(athleteTimezone) ?? 'UTC';
  const nextPmcLocalDate =
    isVirtual && row.fitnessMetricsSnapshot && row.startTime
      ? calendarDateInTimezone(row.startTime, normalizedAthleteTz)
      : (row.fitnessMetricsSnapshot?.pmcLocalDate ?? null);
  const shouldUpdatePmcLocalDate = Boolean(
    isVirtual &&
    row.fitnessMetricsSnapshot &&
    nextPmcLocalDate &&
    row.fitnessMetricsSnapshot.pmcLocalDate !== nextPmcLocalDate,
  );

  return {
    environment: env.environment,
    isVirtual,
    isIndoorOrVirtual: true,
    environmentSignals: env.environmentSignals,
    shouldClearTimezone,
    nextSportDefinitionCode,
    shouldUpdateSportDefinitionCode,
    sourcePatches,
    nextPmcLocalDate,
    shouldUpdatePmcLocalDate,
    shouldApply:
      shouldClearTimezone ||
      shouldUpdateSportDefinitionCode ||
      sourcePatches.length > 0 ||
      shouldUpdatePmcLocalDate,
  };
}

export async function runVirtualActivityTimezoneBackfill(args: {
  db: VirtualTimezoneBackfillDb;
  resolveAthleteTimezone: (userId: string) => Promise<string | null>;
  apply: boolean;
  batchSize?: number;
  sampleLimit?: number;
  userId?: string | null;
}): Promise<VirtualTimezoneBackfillReport> {
  const batchSize = Math.max(
    1,
    Math.min(1000, Math.floor(args.batchSize ?? 200)),
  );
  const sampleLimit = Math.max(
    0,
    Math.min(200, Math.floor(args.sampleLimit ?? 25)),
  );
  const userIdFilter = args.userId?.trim() || null;

  const timezoneCache = new Map<string, string | null>();
  const getAthleteTimezone = async (userId: string): Promise<string | null> => {
    if (timezoneCache.has(userId)) {
      return timezoneCache.get(userId) ?? null;
    }
    const resolved = normalizeIanaTimezone(
      await args.resolveAthleteTimezone(userId),
    );
    timezoneCache.set(userId, resolved);
    return resolved;
  };

  let cursorId = 0;
  let batches = 0;
  let scanned = 0;
  let matchedVirtual = 0;
  let matchedIndoorSportFixes = 0;
  let plannedTimezoneClears = 0;
  let appliedTimezoneClears = 0;
  let plannedSportDefinitionUpdates = 0;
  let appliedSportDefinitionUpdates = 0;
  let plannedSourceMetadataPatches = 0;
  let appliedSourceMetadataPatches = 0;
  let plannedPmcDateUpdates = 0;
  let appliedPmcDateUpdates = 0;
  const affectedUsers = new Set<string>();
  const samples: VirtualTimezoneBackfillSample[] = [];

  while (true) {
    const rows = await args.db.activity.findMany({
      where: {
        state: 1,
        mergedIntoActivityId: null,
        ...(userIdFilter ? { userId: userIdFilter } : {}),
        ...(cursorId > 0 ? { id: { gt: cursorId } } : {}),
      },
      orderBy: { id: 'asc' },
      take: batchSize,
      select: {
        id: true,
        userId: true,
        hashId: true,
        sportType: true,
        sportDefinitionCode: true,
        subSport: true,
        activityName: true,
        startTime: true,
        timezone: true,
        startLat: true,
        startLng: true,
        activitySources: {
          where: { isActive: true },
          orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
          select: {
            id: true,
            isPrimary: true,
            isActive: true,
            metadata: true,
          },
        },
        fitnessMetricsSnapshot: {
          select: {
            activityId: true,
            pmcLocalDate: true,
          },
        },
      },
    });
    if (rows.length === 0) break;

    batches += 1;
    for (const row of rows) {
      scanned += 1;
      cursorId = row.id;

      const quickEnv = classifyActivityEnvironmentFromRow(
        row as ActivityTemporalRow,
      );
      if (!quickEnv.isIndoorOrVirtual) continue;

      if (quickEnv.environment === 'VIRTUAL') {
        matchedVirtual += 1;
      }
      const athleteTz =
        quickEnv.environment === 'VIRTUAL'
          ? await getAthleteTimezone(row.userId)
          : null;
      const plan = planVirtualActivityTimezoneBackfill(row, athleteTz);
      if (!plan.shouldApply) continue;

      if (quickEnv.environment === 'INDOOR') {
        matchedIndoorSportFixes += 1;
      }
      affectedUsers.add(row.userId);
      if (plan.shouldClearTimezone) plannedTimezoneClears += 1;
      if (plan.shouldUpdateSportDefinitionCode) {
        plannedSportDefinitionUpdates += 1;
      }
      plannedSourceMetadataPatches += plan.sourcePatches.length;
      if (plan.shouldUpdatePmcLocalDate) plannedPmcDateUpdates += 1;

      if (samples.length < sampleLimit) {
        samples.push({
          activityId: row.id,
          hashIdMasked: maskHashId(row.hashId),
          environment: plan.environment,
          beforeTimezone: row.timezone,
          afterTimezone: plan.shouldClearTimezone ? null : row.timezone,
          beforeSportDefinitionCode: row.sportDefinitionCode,
          afterSportDefinitionCode: plan.nextSportDefinitionCode,
          beforePmcLocalDate: row.fitnessMetricsSnapshot?.pmcLocalDate ?? null,
          afterPmcLocalDate: plan.nextPmcLocalDate,
          sourcePatchesCount: plan.sourcePatches.length,
          environmentSignals: plan.environmentSignals,
          wouldUpdate: true,
        });
      }

      if (!args.apply) continue;

      if (plan.shouldClearTimezone) {
        const res = await args.db.activity.updateMany({
          where: { id: row.id, timezone: { not: null } },
          data: { timezone: null },
        });
        appliedTimezoneClears += res.count;
      }

      if (
        plan.shouldUpdateSportDefinitionCode &&
        plan.nextSportDefinitionCode
      ) {
        const res = await args.db.activity.updateMany({
          where: {
            id: row.id,
            sportDefinitionCode: row.sportDefinitionCode,
          },
          data: { sportDefinitionCode: plan.nextSportDefinitionCode },
        });
        appliedSportDefinitionUpdates += res.count;
      }

      for (const patch of plan.sourcePatches) {
        await args.db.activitySource.update({
          where: { id: patch.sourceId },
          data: { metadata: patch.nextMetadata },
        });
        appliedSourceMetadataPatches += 1;
      }

      if (plan.shouldUpdatePmcLocalDate && plan.nextPmcLocalDate) {
        const res = await args.db.activityFitnessMetricsSnapshot.updateMany({
          where: { activityId: row.id },
          data: { pmcLocalDate: plan.nextPmcLocalDate },
        });
        appliedPmcDateUpdates += res.count;
      }
    }

    if (rows.length < batchSize) break;
  }

  return {
    mode: args.apply ? 'apply' : 'dry-run',
    userId: userIdFilter,
    batchSize,
    batches,
    scanned,
    matchedVirtual,
    matchedIndoorSportFixes,
    plannedTimezoneClears,
    appliedTimezoneClears,
    plannedSportDefinitionUpdates,
    appliedSportDefinitionUpdates,
    plannedSourceMetadataPatches,
    appliedSourceMetadataPatches,
    plannedPmcDateUpdates,
    appliedPmcDateUpdates,
    affectedUserIds: [...affectedUsers].sort(),
    samples,
  };
}
