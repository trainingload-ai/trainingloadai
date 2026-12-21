import {
  classifyProviderActivityTitle,
  isActivityTitleSource,
  isAppleHealthDefaultActivityTitle,
  isBackendAutoFallbackActivityTitle,
  isLegacyUnknownActivityTitle,
  normalizeActivityTitle,
  type ActivityTitleSource,
} from '@shared/activity-title';

export type ActivityTitleBackfillBucket =
  | 'INTERVALS_ICU_RECOVERED'
  | 'STRAVA_RECOVERED'
  | 'APPLE_HEALTH_DEFAULT'
  | 'REMAINING_AUTO'
  | 'REMAINING_PROVIDER_DEFAULT'
  | 'REMAINING_PROVIDER_CUSTOM'
  | 'SKIPPED_USER_CUSTOM'
  | 'ALREADY_CLASSIFIED';

export type ActivityTitleBackfillSourceRow = {
  sourceKind: string;
  isPrimary: boolean;
  isActive?: boolean | null;
  metadata: unknown;
};

export type ActivityTitleBackfillCandidate = {
  id: number;
  hashId: string;
  activityName: string | null;
  titleSource: ActivityTitleSource | string | null;
  originalTitle: string | null;
  activitySources: readonly ActivityTitleBackfillSourceRow[];
};

export type ActivityTitleBackfillPlan = {
  bucket: ActivityTitleBackfillBucket;
  shouldUpdate: boolean;
  nextActivityName: string | null;
  nextTitleSource: ActivityTitleSource;
  nextOriginalTitle: string | null;
};

export type ActivityTitleBackfillSample = {
  activityId: number;
  hashIdMasked: string;
  bucket: ActivityTitleBackfillBucket;
  beforeTitleRedacted: string | null;
  afterTitleRedacted: string | null;
  beforeTitleSource: string | null;
  afterTitleSource: ActivityTitleSource;
  wouldUpdate: boolean;
};

export type ActivityTitleBackfillReport = {
  mode: 'dry-run' | 'apply';
  batchSize: number;
  batches: number;
  scanned: number;
  plannedUpdates: number;
  appliedUpdates: number;
  buckets: Record<ActivityTitleBackfillBucket, number>;
  samples: ActivityTitleBackfillSample[];
};

export type ActivityTitleBackfillDb = {
  activity: {
    findMany: (args: {
      where?: { id?: { gt: number } };
      orderBy: { id: 'asc' };
      take: number;
      select: {
        id: true;
        hashId: true;
        activityName: true;
        titleSource: true;
        originalTitle: true;
        activitySources: {
          where: { isActive: true };
          orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }];
          select: {
            sourceKind: true;
            isPrimary: true;
            isActive: true;
            metadata: true;
          };
        };
      };
    }) => Promise<ActivityTitleBackfillCandidate[]>;
    updateMany: (args: {
      where: {
        id: number;
        OR: Array<
          { titleSource: null } | { titleSource: { not: 'USER_CUSTOM' } }
        >;
      };
      data: {
        activityName: string | null;
        titleSource: ActivityTitleSource;
        originalTitle: string | null;
      };
    }) => Promise<{ count: number }>;
  };
};

export type ParsedBackfillCliArgs = {
  apply: boolean;
  batchSize: number;
  sampleLimit: number;
};

function readMetadataString(metadata: unknown, key: string): string | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return null;
  }
  const value = (metadata as Record<string, unknown>)[key];
  return typeof value === 'string' ? normalizeActivityTitle(value) : null;
}

function findSourceMetadataTitle(
  sources: readonly ActivityTitleBackfillSourceRow[],
  sourceKind: string,
  metadataKey: string,
): string | null {
  const active = sources.filter(
    (source) =>
      source.isActive !== false &&
      String(source.sourceKind ?? '').toUpperCase() === sourceKind,
  );
  const prioritized = [
    ...active.filter((source) => source.isPrimary),
    ...active.filter((source) => !source.isPrimary),
  ];
  for (const source of prioritized) {
    const candidate = readMetadataString(source.metadata, metadataKey);
    if (candidate) return candidate;
  }
  return null;
}

function hasPrimaryAppleHealthSource(
  sources: readonly ActivityTitleBackfillSourceRow[],
): boolean {
  return sources.some(
    (source) =>
      source.isActive !== false &&
      source.isPrimary &&
      String(source.sourceKind ?? '').toUpperCase() === 'APPLE_HEALTH',
  );
}

/**
 * Deterministic 4-bucket backfill planner for historical `t_activity` titles.
 * - Strictly skips `USER_CUSTOM`.
 * - Bucket 1/2: Recovers Intervals.icu `metadata.listActivityName` and Strava
 *   `metadata.activityName` when current title matches backend English fallback
 *   (or legacy `"UNKNOWN"`). When both exist, prefers `PROVIDER_CUSTOM` over
 *   `PROVIDER_DEFAULT`, breaking ties in favor of Intervals.icu.
 * - Bucket 3: Apple Health primary source with one of the 13 `defaultName`s.
 * - Bucket 4: Remaining unclassified rows aligned with
 *   `inferEffectiveActivityTitleSource()` -> `AUTO` (fallback / `"UNKNOWN"`),
 *   `PROVIDER_DEFAULT` (exact provider default template), or
 *   `PROVIDER_CUSTOM` (any other non-empty title).
 */
export function planActivityTitleBackfill(
  row: ActivityTitleBackfillCandidate,
): ActivityTitleBackfillPlan {
  const storedSource = isActivityTitleSource(row.titleSource)
    ? row.titleSource
    : null;
  const currentName = normalizeActivityTitle(row.activityName);
  const currentOriginal = normalizeActivityTitle(row.originalTitle);

  if (storedSource === 'USER_CUSTOM') {
    return {
      bucket: 'SKIPPED_USER_CUSTOM',
      shouldUpdate: false,
      nextActivityName: row.activityName,
      nextTitleSource: 'USER_CUSTOM',
      nextOriginalTitle: row.originalTitle,
    };
  }

  const isLegacyUnknown = isLegacyUnknownActivityTitle(currentName);
  const matchesBackendFallback =
    currentName === null ||
    isLegacyUnknown ||
    isBackendAutoFallbackActivityTitle(currentName);

  // Bucket 1 & 2: Intervals.icu / Strava metadata title recovery
  if (matchesBackendFallback) {
    const intervalsTitle = findSourceMetadataTitle(
      row.activitySources,
      'INTERVALS_ICU',
      'listActivityName',
    );
    const stravaTitle = findSourceMetadataTitle(
      row.activitySources,
      'STRAVA',
      'activityName',
    );
    const intervalsSource = intervalsTitle
      ? (classifyProviderActivityTitle(intervalsTitle) ?? 'PROVIDER_CUSTOM')
      : null;
    const stravaSource = stravaTitle
      ? (classifyProviderActivityTitle(stravaTitle) ?? 'PROVIDER_CUSTOM')
      : null;

    const chosen: {
      bucket: 'INTERVALS_ICU_RECOVERED' | 'STRAVA_RECOVERED';
      title: string;
      source: ActivityTitleSource;
    } | null =
      intervalsTitle && stravaTitle
        ? stravaSource === 'PROVIDER_CUSTOM' &&
          intervalsSource !== 'PROVIDER_CUSTOM'
          ? {
              bucket: 'STRAVA_RECOVERED',
              title: stravaTitle,
              source: stravaSource,
            }
          : {
              bucket: 'INTERVALS_ICU_RECOVERED',
              title: intervalsTitle,
              source: intervalsSource!,
            }
        : intervalsTitle
          ? {
              bucket: 'INTERVALS_ICU_RECOVERED',
              title: intervalsTitle,
              source: intervalsSource!,
            }
          : stravaTitle
            ? {
                bucket: 'STRAVA_RECOVERED',
                title: stravaTitle,
                source: stravaSource!,
              }
            : null;

    if (chosen) {
      const shouldUpdate =
        chosen.title !== row.activityName ||
        chosen.source !== storedSource ||
        chosen.title !== currentOriginal;
      return {
        bucket: chosen.bucket,
        shouldUpdate,
        nextActivityName: chosen.title,
        nextTitleSource: chosen.source,
        nextOriginalTitle: chosen.title,
      };
    }
  }

  // Bucket 3: Apple Health primary source matching one of the 13 defaultName values
  if (
    currentName !== null &&
    hasPrimaryAppleHealthSource(row.activitySources) &&
    isAppleHealthDefaultActivityTitle(currentName)
  ) {
    const nextTitleSource: ActivityTitleSource = 'PROVIDER_DEFAULT';
    const shouldUpdate =
      currentName !== row.activityName ||
      nextTitleSource !== storedSource ||
      currentName !== currentOriginal;
    return {
      bucket: 'APPLE_HEALTH_DEFAULT',
      shouldUpdate,
      nextActivityName: currentName,
      nextTitleSource,
      nextOriginalTitle: currentName,
    };
  }

  // Already-classified rows that did not require upstream recovery stay untouched.
  if (storedSource !== null) {
    return {
      bucket: 'ALREADY_CLASSIFIED',
      shouldUpdate: false,
      nextActivityName: row.activityName,
      nextTitleSource: storedSource,
      nextOriginalTitle: row.originalTitle,
    };
  }

  // Bucket 4: Unclassified remaining rows (aligned with inferEffectiveActivityTitleSource)
  if (matchesBackendFallback) {
    return {
      bucket: 'REMAINING_AUTO',
      shouldUpdate: true,
      nextActivityName: row.activityName,
      nextTitleSource: 'AUTO',
      nextOriginalTitle: currentOriginal,
    };
  }

  if (classifyProviderActivityTitle(currentName) === 'PROVIDER_DEFAULT') {
    return {
      bucket: 'REMAINING_PROVIDER_DEFAULT',
      shouldUpdate: true,
      nextActivityName: currentName,
      nextTitleSource: 'PROVIDER_DEFAULT',
      nextOriginalTitle: currentOriginal ?? currentName,
    };
  }

  return {
    bucket: 'REMAINING_PROVIDER_CUSTOM',
    shouldUpdate: true,
    nextActivityName: currentName,
    nextTitleSource: 'PROVIDER_CUSTOM',
    nextOriginalTitle: currentOriginal,
  };
}

export function maskActivityHashId(hashId: string): string {
  const trimmed = String(hashId ?? '').trim();
  if (trimmed.length <= 6) return '***';
  return `${trimmed.slice(0, 4)}…${trimmed.slice(-2)}`;
}

/**
 * Redacts user/custom activity titles in dry-run samples while retaining
 * non-identifying system/provider template literals for auditability.
 */
export function redactTitleForBackfillLog(
  title: string | null | undefined,
): string | null {
  const normalized = normalizeActivityTitle(title);
  if (!normalized) return null;
  if (
    isBackendAutoFallbackActivityTitle(normalized) ||
    classifyProviderActivityTitle(normalized) === 'PROVIDER_DEFAULT'
  ) {
    return normalized;
  }
  return `<redacted:${normalized.length}chars>`;
}

export function parseBackfillCliArgs(
  argv: readonly string[],
): ParsedBackfillCliArgs {
  const hasApply = argv.includes('--apply');
  const hasDryRun = argv.includes('--dry-run');
  if (hasApply && hasDryRun) {
    throw new Error('BACKFILL_CONFLICTING_MODE_FLAGS');
  }

  const readNumericOption = (name: string, fallback: number): number => {
    const prefix = `--${name}=`;
    const raw = argv
      .find((arg) => arg.startsWith(prefix))
      ?.slice(prefix.length);
    if (raw === undefined) return fallback;
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      throw new Error(
        `BACKFILL_INVALID_${name.toUpperCase().replace(/-/g, '_')}`,
      );
    }
    return parsed;
  };

  const batchSize = Math.min(5000, readNumericOption('batch-size', 500));
  const sampleLimit = Math.min(100, readNumericOption('sample-limit', 20));

  return {
    apply: hasApply,
    batchSize,
    sampleLimit,
  };
}

export async function runActivityTitleBackfill(options: {
  db: ActivityTitleBackfillDb;
  apply?: boolean;
  batchSize?: number;
  sampleLimit?: number;
}): Promise<ActivityTitleBackfillReport> {
  const apply = options.apply === true;
  const batchSize = Math.max(
    1,
    Math.min(5000, Math.trunc(options.batchSize ?? 500)),
  );
  const sampleLimit = Math.max(
    0,
    Math.min(100, Math.trunc(options.sampleLimit ?? 20)),
  );

  const buckets: Record<ActivityTitleBackfillBucket, number> = {
    INTERVALS_ICU_RECOVERED: 0,
    STRAVA_RECOVERED: 0,
    APPLE_HEALTH_DEFAULT: 0,
    REMAINING_AUTO: 0,
    REMAINING_PROVIDER_DEFAULT: 0,
    REMAINING_PROVIDER_CUSTOM: 0,
    SKIPPED_USER_CUSTOM: 0,
    ALREADY_CLASSIFIED: 0,
  };
  const samples: ActivityTitleBackfillSample[] = [];
  let cursorId: number | undefined;
  let batches = 0;
  let scanned = 0;
  let plannedUpdates = 0;
  let appliedUpdates = 0;

  for (;;) {
    const rows = await options.db.activity.findMany({
      ...(cursorId !== undefined ? { where: { id: { gt: cursorId } } } : {}),
      orderBy: { id: 'asc' },
      take: batchSize,
      select: {
        id: true,
        hashId: true,
        activityName: true,
        titleSource: true,
        originalTitle: true,
        activitySources: {
          where: { isActive: true },
          orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
          select: {
            sourceKind: true,
            isPrimary: true,
            isActive: true,
            metadata: true,
          },
        },
      },
    });
    if (rows.length === 0) break;
    batches += 1;

    for (const row of rows) {
      scanned += 1;
      const plan = planActivityTitleBackfill(row);
      buckets[plan.bucket] += 1;

      if (plan.shouldUpdate) {
        plannedUpdates += 1;
        if (samples.length < sampleLimit) {
          samples.push({
            activityId: row.id,
            hashIdMasked: maskActivityHashId(row.hashId),
            bucket: plan.bucket,
            beforeTitleRedacted: redactTitleForBackfillLog(row.activityName),
            afterTitleRedacted: redactTitleForBackfillLog(
              plan.nextActivityName,
            ),
            beforeTitleSource: row.titleSource ? String(row.titleSource) : null,
            afterTitleSource: plan.nextTitleSource,
            wouldUpdate: true,
          });
        }
        if (apply) {
          const result = await options.db.activity.updateMany({
            where: {
              id: row.id,
              OR: [
                { titleSource: null },
                { titleSource: { not: 'USER_CUSTOM' } },
              ],
            },
            data: {
              activityName: plan.nextActivityName,
              titleSource: plan.nextTitleSource,
              originalTitle: plan.nextOriginalTitle,
            },
          });
          appliedUpdates += result.count;
        }
      }
    }

    cursorId = rows[rows.length - 1].id;
    if (rows.length < batchSize) break;
  }

  return {
    mode: apply ? 'apply' : 'dry-run',
    batchSize,
    batches,
    scanned,
    plannedUpdates,
    appliedUpdates,
    buckets,
    samples,
  };
}
