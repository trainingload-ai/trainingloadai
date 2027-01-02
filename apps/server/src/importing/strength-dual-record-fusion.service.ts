import {
  Injectable,
  Logger,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  $Enums,
  ActivityProcessingStatus,
  ActivityStatus,
  ActivityStrengthFusionStatus,
  ActivityTitleSource,
  type ImportSourceKind,
  Prisma,
  SportType,
  type ThirdPartyProvider,
} from '@prisma/client';
import {
  classifyProviderActivityTitle,
  normalizeActivityTitle,
  resolveMergedActivityTitle,
} from '@shared/activity-title';
import type { StrengthLoadV1 } from '@shared/strength-workout-ir';
import { createActivityInputReplayJob } from '@/analyze/activity-recompute-job.writer';
import {
  migrateActivePlanLinksForActivityFusion,
  restoreMigratedPlanLinksForActivityUnmerge,
  unlinkActivePlanLinksForHiddenActivities,
} from '@/api/plan/persistence/plan-activity-link.repository';
import { strengthLoadToColumns } from '@/api/workout/strength/strength-load-columns';
import { BusinessException } from '@/filters/business-exception/business.exception';
import { BUSINESS_ERROR_CODE } from '@/filters/business-exception/business-exception.error.codes';
import { lockFitnessUser } from '@/prisma/fitness-write-lock';
import { PrismaService } from '@/prisma/prisma.service';
import { generateRandomDights } from '@/utils';
import type { CanonicalActivityPayload } from './canonical-activity.types';
import { replaceCanonicalStrengthRows } from './canonical-strength.materializer';
import { providerFromSourceKind } from './external-provider-identity';
import { importJsonValue } from './import-item-job.types';
import {
  buildStrengthFusionPairKey,
  evaluateStrengthDualRecordMatch,
  isGymAppProvider,
  isPhysiologySideEligible,
  isPhysiologySourceKind,
  isStrengthDetailSideEligible,
  isStrengthFamilyActivity,
  resolveStrengthFusionInterval,
  selectUniqueStrengthDualRecordMatch,
  STRENGTH_DUAL_RECORD_FUSION_POLICY,
  type StrengthDualRecordMatchEvidence,
} from './strength-dual-record-fusion.policy';

export type IncomingStrengthSetInput = {
  plannedSetGroupId?: string | null;
  setIndex: number;
  sourceSequenceIndex?: number | null;
  setType: 'WARMUP' | 'WORK' | 'FAILURE' | 'DROP';
  completedReps?: number | null;
  completedDurationSeconds?: number | null;
  startedAt?: Date | string | null;
  restAfterSeconds?: number | null;
  load: StrengthLoadV1;
  actualRpe?: number | null;
  actualRir?: number | null;
  completedAt?: Date | string | null;
  /** String-typed so Managed providers can pass provider-specific set sources (e.g. HEVY/LYFTA/LIFTOSAUR). */
  source?: string | null;
};

export type IncomingStrengthExerciseInput = {
  orderIndex?: number;
  exerciseCode?: string | null;
  name: string;
  equipmentCode?: string | null;
  supersetKey?: string | null;
  notes?: string | null;
  sets: IncomingStrengthSetInput[];
};

export type IncomingStrengthSourceInput = {
  /** String-typed so Managed providers can pass HEVY/LYFTA/LIFTOSAUR/WGER without Core enum coupling. */
  sourceKind: string;
  provider: string;
  sourceUid: string;
  externalId?: string | null;
  accountRef?: string | null;
  sourceChecksum?: string | null;
  sourceUpdatedAt?: Date | null;
  metadata?: Record<string, unknown> | null;
  thirdPartyActivityId?: number | null;
};

export type IncomingStrengthWorkoutSummary = {
  title?: string | null;
  description?: string | null;
  startTime: Date;
  endTime?: Date | null;
  durationSeconds?: number | null;
  timezone?: string | null;
  sportType?: string | null;
  sportDefinitionCode?: string | null;
  sessionRpe?: number | null;
};

export type StrengthFusionAttemptResult =
  | {
      fused: true;
      alreadyFused?: boolean;
      fusionId: string;
      survivorActivityId: number;
      survivorActivityHashId: string;
      absorbedActivityId: number | null;
      matchScore: number;
    }
  | {
      fused: false;
      reason: 'NOT_ELIGIBLE' | 'NO_MATCH' | 'AMBIGUOUS' | 'BLACKLISTED';
    };

export type StrengthFusionUnmergeResult = {
  fusionId: string;
  status: 'UNMERGED';
  survivorActivityId: number;
  survivorActivityHashId: string;
  restoredActivityId: number;
  restoredActivityHashId: string;
};

const FUSION_CANDIDATE_INCLUDE = {
  activitySources: {
    where: { isActive: true },
    orderBy: [{ isPrimary: 'desc' as const }, { createdAt: 'asc' as const }],
    select: {
      id: true,
      sourceKind: true,
      provider: true,
      sourceUid: true,
      externalId: true,
      accountRef: true,
      isPrimary: true,
      metadata: true,
    },
  },
  strengthFusions: {
    where: { status: ActivityStrengthFusionStatus.ACTIVE },
    select: {
      id: true,
      pairKey: true,
      physiologySourceUid: true,
      strengthSourceUid: true,
      matchScore: true,
      absorbedActivityId: true,
    },
  },
  strengthExercises: {
    orderBy: { orderIndex: 'asc' as const },
    include: {
      sets: {
        select: { id: true, source: true },
      },
    },
  },
  parquetFiles: {
    select: {
      type: true,
      pointCount: true,
    },
  },
} satisfies Prisma.ActivityInclude;

type FusionCandidateRow = Prisma.ActivityGetPayload<{
  include: typeof FUSION_CANDIDATE_INCLUDE;
}>;

type StoredStrengthSummarySnapshot = {
  title: string | null;
  titleSource: string | null;
  originalTitle: string | null;
  description: string | null;
  startTime: string | null;
  endTime: string | null;
  durationSeconds: number | null;
  timezone: string | null;
  sessionRpe: number | null;
  provider: string | null;
  sourceKind: string | null;
  externalId: string | null;
};

type StoredFusionEvidence = StrengthDualRecordMatchEvidence & {
  physiologyProvider: string;
  strengthProvider: string;
  strengthSourceKind: string;
  physiologyStartedAt: string | null;
  physiologyDurationSecondsSnapshot: number | null;
  strengthStartedAt: string | null;
  strengthDurationSecondsSnapshot: number | null;
  absorbedActivityHashId: string | null;
  thirdPartyActivityId: number | null;
  migratedThirdPartyMappingIds: number[];
  migratedPlanLinkIds: string[];
  clearedFitExerciseCount: number;
  previousWatchTitle: string | null;
  previousWatchTitleSource: string | null;
  previousWatchOriginalTitle: string | null;
  appliedFusionTitle?: string | null;
  titleUpgradedByFusion: boolean;
  strengthSummary: StoredStrengthSummarySnapshot;
};

const MAX_SUPERSET_KEY_LENGTH = 64;

function normalizeSupersetKey(
  value: string | null | undefined,
): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, MAX_SUPERSET_KEY_LENGTH);
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Shared survivor restoration logic used by both explicit `unmerge` and
 * remote Gym App workout deletion while fused into a Watch survivor:
 * 1. Restores native FIT strength sets from the physiology source's `CanonicalActivitySnapshot`.
 * 2. Restores the Watch activity's original title if fusion had upgraded it and the user never customized it.
 */
export async function restoreWatchSurvivorAfterStrengthDetach(
  tx: Prisma.TransactionClient,
  args: {
    userId: string;
    survivorActivityId: number;
    survivorActivityName?: string | null;
    survivorTitleSource?: ActivityTitleSource | null;
    physiologySourceUid?: string | null;
    matchEvidence?: unknown;
  },
): Promise<{
  restoredFitSetCount: number;
  titleRestored: boolean;
}> {
  const evidence = asObject(
    args.matchEvidence,
  ) as Partial<StoredFusionEvidence> | null;

  let restoredFitSetCount = 0;
  const physiologySource = args.physiologySourceUid
    ? await tx.activitySource.findFirst({
        where: {
          userId: args.userId,
          activityId: args.survivorActivityId,
          sourceUid: args.physiologySourceUid,
        },
        include: {
          canonicalSnapshot: {
            select: { payload: true },
          },
        },
      })
    : await tx.activitySource.findFirst({
        where: {
          userId: args.userId,
          activityId: args.survivorActivityId,
          isActive: true,
        },
        orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
        include: {
          canonicalSnapshot: {
            select: { payload: true },
          },
        },
      });
  const snapshotPayload = physiologySource?.canonicalSnapshot
    ?.payload as unknown as CanonicalActivityPayload | undefined;
  if (
    Array.isArray(snapshotPayload?.strengthSets) &&
    snapshotPayload.strengthSets.length > 0
  ) {
    await replaceCanonicalStrengthRows(
      tx,
      args.survivorActivityId,
      snapshotPayload.strengthSets,
    );
    restoredFitSetCount = snapshotPayload.strengthSets.length;
  }

  let titleRestored = false;
  const appliedFusionTitle =
    typeof evidence?.appliedFusionTitle === 'string' &&
    evidence.appliedFusionTitle.trim().length > 0
      ? evidence.appliedFusionTitle
      : null;
  const titleStillMatchesFusion =
    args.survivorTitleSource !== ActivityTitleSource.USER_CUSTOM ||
    (appliedFusionTitle != null &&
      args.survivorActivityName === appliedFusionTitle);
  if (
    evidence?.titleUpgradedByFusion === true &&
    titleStillMatchesFusion &&
    typeof evidence.previousWatchTitle === 'string' &&
    evidence.previousWatchTitle.trim().length > 0
  ) {
    const previousTitleSource =
      evidence.previousWatchTitleSource === ActivityTitleSource.AUTO ||
      evidence.previousWatchTitleSource ===
        ActivityTitleSource.PROVIDER_DEFAULT ||
      evidence.previousWatchTitleSource ===
        ActivityTitleSource.PROVIDER_CUSTOM
        ? evidence.previousWatchTitleSource
        : null;
    await tx.activity.update({
      where: { id: args.survivorActivityId },
      data: {
        activityName: evidence.previousWatchTitle,
        titleSource: previousTitleSource,
        originalTitle:
          typeof evidence.previousWatchOriginalTitle === 'string'
            ? evidence.previousWatchOriginalTitle
            : null,
      },
    });
    titleRestored = true;
  }

  return { restoredFitSetCount, titleRestored };
}

function parseOptionalDate(
  value: Date | string | null | undefined,
): Date | null {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value : null;
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = new Date(value);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
  }
  return null;
}

function hasHrStreamEvidence(activity: FusionCandidateRow): boolean {
  for (const source of activity.activitySources) {
    const meta = asObject(source.metadata);
    const quality = asObject(meta?.datasetQuality);
    const hrCoverage =
      typeof quality?.heartRateCoverage === 'number'
        ? quality.heartRateCoverage
        : 0;
    if (hrCoverage > 0) return true;
  }
  const hasRecordParquet = activity.parquetFiles.some(
    (file) =>
      (file.type === 'record' || file.type == null) &&
      Number(file.pointCount) > 0,
  );
  return (
    hasRecordParquet &&
    ((typeof activity.avgHeartRate === 'number' && activity.avgHeartRate > 0) ||
      (typeof activity.maxHeartRate === 'number' && activity.maxHeartRate > 0))
  );
}

function resolvePersistedImportSourceKind(value: string): ImportSourceKind {
  const allowed = Object.values($Enums.ImportSourceKind) as string[];
  return (allowed.includes(value) ? value : 'UNKNOWN') as ImportSourceKind;
}

function resolvePersistedThirdPartyProvider(
  value: string | null | undefined,
): ThirdPartyProvider | null {
  if (!value) return null;
  const allowed = Object.values($Enums.ThirdPartyProvider) as string[];
  return (allowed.includes(value) ? value : 'unknown') as ThirdPartyProvider;
}

function resolvePersistedStrengthSetSource(
  value: string | null | undefined,
): Prisma.ActivityStrengthSetCreateManyInput['source'] {
  const candidate = value ?? 'APP';
  const allowed = Object.values($Enums.ActivityStrengthSetSource) as string[];
  return (
    allowed.includes(candidate) ? candidate : 'APP'
  ) as Prisma.ActivityStrengthSetCreateManyInput['source'];
}

function metadataStrengthProvider(metadata: unknown): string | null {
  const meta = asObject(metadata);
  const candidate = meta?.strengthProvider ?? meta?.gymAppProvider;
  return typeof candidate === 'string' && candidate.trim().length > 0
    ? candidate.trim().toLowerCase()
    : null;
}

function resolveSourceProviderLabel(source: {
  provider?: string | null;
  sourceKind?: string | null;
  metadata?: unknown;
}): string {
  const provider =
    typeof source.provider === 'string' && source.provider.trim().length > 0
      ? source.provider.trim().toLowerCase()
      : null;
  if (provider && provider !== 'unknown') return provider;
  const metaProvider = metadataStrengthProvider(source.metadata);
  if (metaProvider) return metaProvider;
  if (source.sourceKind) {
    const inferred = providerFromSourceKind(source.sourceKind);
    if (inferred) return String(inferred).toLowerCase();
  }
  return 'upload';
}

function pickPrimaryPhysiologySource(activity: FusionCandidateRow) {
  return (
    activity.activitySources.find(
      (source) => source.isPrimary && isPhysiologySourceKind(source.sourceKind),
    ) ??
    activity.activitySources.find((source) =>
      isPhysiologySourceKind(source.sourceKind),
    ) ??
    null
  );
}

function pickPrimaryGymAppSource(activity: FusionCandidateRow) {
  const matches = (source: FusionCandidateRow['activitySources'][number]) =>
    isGymAppProvider(
      source.provider && String(source.provider) !== 'unknown'
        ? source.provider
        : metadataStrengthProvider(source.metadata),
      source.sourceKind,
    );
  return (
    activity.activitySources.find(
      (source) => source.isPrimary && matches(source),
    ) ??
    activity.activitySources.find((source) => matches(source)) ??
    null
  );
}

function hasNonFitSets(activity: FusionCandidateRow): boolean {
  return activity.strengthExercises.some((exercise) =>
    exercise.sets.some((set) => String(set.source).toUpperCase() !== 'FIT'),
  );
}

function resolveIncomingTitleForFusion(rawTitle: string | null | undefined): {
  activityName: string;
  titleSource: ActivityTitleSource;
  originalTitle: string | null;
} | null {
  const normalized = normalizeActivityTitle(rawTitle);
  if (!normalized) return null;
  const classified = classifyProviderActivityTitle(normalized);
  return {
    activityName: normalized,
    titleSource:
      classified === 'PROVIDER_DEFAULT'
        ? ActivityTitleSource.PROVIDER_DEFAULT
        : ActivityTitleSource.PROVIDER_CUSTOM,
    originalTitle: normalized,
  };
}

function earlierDate(
  a: Date | null | undefined,
  b: Date | null | undefined,
): Date {
  if (a && b) return a.getTime() <= b.getTime() ? a : b;
  return a ?? b ?? new Date();
}

@Injectable()
export class StrengthDualRecordFusionService {
  private readonly logger = new Logger(StrengthDualRecordFusionService.name);

  constructor(private readonly prisma: PrismaService) {}

  private async runLocked<T>(
    userId: string,
    externalTx: Prisma.TransactionClient | undefined,
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    if (externalTx) {
      if (typeof externalTx.$queryRaw === 'function') {
        await lockFitnessUser(externalTx, userId);
      }
      return work(externalTx);
    }
    return this.prisma.$transaction(async (tx) => {
      if (typeof tx.$queryRaw === 'function') {
        await lockFitnessUser(tx, userId);
      }
      return work(tx);
    });
  }

  /**
   * Path 1 (direct): Watch activity already exists, and a Gym App workout is
   * arriving before any standalone Gym App Activity row has been created.
   */
  async tryFuseIncomingStrengthIntoWatch(args: {
    userId: string;
    strengthSource: IncomingStrengthSourceInput;
    summary: IncomingStrengthWorkoutSummary;
    exercises: IncomingStrengthExerciseInput[];
    tx?: Prisma.TransactionClient;
  }): Promise<StrengthFusionAttemptResult> {
    if (
      !isGymAppProvider(
        args.strengthSource.provider,
        args.strengthSource.sourceKind,
      ) ||
      args.exercises.length === 0
    ) {
      return { fused: false, reason: 'NOT_ELIGIBLE' };
    }
    if (
      !isStrengthFamilyActivity({
        sportType: args.summary.sportType ?? SportType.STRENGTH,
        sportDefinitionCode:
          args.summary.sportDefinitionCode ?? 'STRENGTH_TRAINING',
      })
    ) {
      return { fused: false, reason: 'NOT_ELIGIBLE' };
    }

    const incomingInterval = resolveStrengthFusionInterval({
      startTime: args.summary.startTime,
      endTime: args.summary.endTime,
      elapsedTime: args.summary.durationSeconds,
      timerTime: args.summary.durationSeconds,
    });
    if (!incomingInterval) {
      return { fused: false, reason: 'NOT_ELIGIBLE' };
    }

    return this.runLocked(args.userId, args.tx, async (tx) => {
      const existingActive = await tx.activityStrengthFusion.findFirst({
        where: {
          userId: args.userId,
          strengthSourceUid: args.strengthSource.sourceUid,
          status: ActivityStrengthFusionStatus.ACTIVE,
          activity: { state: 1, mergedIntoActivityId: null },
        },
        orderBy: { fusedAt: 'desc' },
        include: {
          activity: {
            select: {
              id: true,
              hashId: true,
              state: true,
              mergedIntoActivityId: true,
            },
          },
        },
      });
      if (
        existingActive &&
        existingActive.activity.state === 1 &&
        existingActive.activity.mergedIntoActivityId == null
      ) {
        await this.refreshFusedStrengthRowsOnSurvivor(tx, {
          userId: args.userId,
          survivorActivityId: existingActive.activity.id,
          strengthSource: args.strengthSource,
          summary: args.summary,
          exercises: args.exercises,
        });
        return {
          fused: true,
          alreadyFused: true,
          fusionId: existingActive.id,
          survivorActivityId: existingActive.activity.id,
          survivorActivityHashId: existingActive.activity.hashId,
          absorbedActivityId: existingActive.absorbedActivityId,
          matchScore: existingActive.matchScore,
        };
      }

      const windowMs =
        STRENGTH_DUAL_RECORD_FUSION_POLICY.maxStartDiffSeconds * 1000;
      const [watchCandidates, unmergedFusions] = await Promise.all([
        tx.activity.findMany({
          where: {
            userId: args.userId,
            state: 1,
            mergedIntoActivityId: null,
            startTime: {
              gte: new Date(incomingInterval.startMs - windowMs),
              lte: new Date(incomingInterval.startMs + windowMs),
            },
          },
          include: FUSION_CANDIDATE_INCLUDE,
        }),
        tx.activityStrengthFusion.findMany({
          where: {
            userId: args.userId,
            strengthSourceUid: args.strengthSource.sourceUid,
            status: ActivityStrengthFusionStatus.UNMERGED,
          },
          select: { pairKey: true },
        }),
      ]);

      const unmergedPairKeys = new Set(
        unmergedFusions.map((row) => row.pairKey),
      );
      let blacklistedCount = 0;

      const scored: Array<{
        watch: FusionCandidateRow;
        physiologySource: NonNullable<
          ReturnType<typeof pickPrimaryPhysiologySource>
        >;
        pairKey: string;
        score: number;
        evidence: StrengthDualRecordMatchEvidence;
      }> = [];

      for (const watch of watchCandidates) {
        const physiologySource = pickPrimaryPhysiologySource(watch);
        const eligible = isPhysiologySideEligible({
          state: watch.state,
          mergedIntoActivityId: watch.mergedIntoActivityId,
          sportType: watch.sportType,
          sportDefinitionCode: watch.sportDefinitionCode,
          avgHeartRate: watch.avgHeartRate,
          maxHeartRate: watch.maxHeartRate,
          hasHrStream: hasHrStreamEvidence(watch),
          hasActivePhysiologySource: Boolean(physiologySource),
          hasActiveGymAppSource: Boolean(pickPrimaryGymAppSource(watch)),
          hasActiveFusion: watch.strengthFusions.length > 0,
          hasNonFitStrengthSets: hasNonFitSets(watch),
        });
        if (!eligible || !physiologySource) continue;

        const pairKey = buildStrengthFusionPairKey(
          physiologySource.sourceUid,
          args.strengthSource.sourceUid,
        );
        if (unmergedPairKeys.has(pairKey)) {
          blacklistedCount += 1;
          continue;
        }

        const match = evaluateStrengthDualRecordMatch({
          physiology: {
            startTime: watch.startTime,
            endTime: watch.endTime,
            elapsedTime: watch.elapsedTime,
            timerTime: watch.timerTime,
          },
          strength: {
            startTime: args.summary.startTime,
            endTime: args.summary.endTime,
            elapsedTime: args.summary.durationSeconds,
            timerTime: args.summary.durationSeconds,
          },
        });
        if (!match) continue;
        scored.push({
          watch,
          physiologySource,
          pairKey,
          score: match.score,
          evidence: match.evidence,
        });
      }

      const selection = selectUniqueStrengthDualRecordMatch(scored);
      if (selection.ambiguous) {
        this.logger.log(
          `Skipped ambiguous strength fusion userId=${args.userId} strengthSourceUid=${args.strengthSource.sourceUid} margin=${selection.margin}`,
        );
        return { fused: false, reason: 'AMBIGUOUS' };
      }
      if (!selection.best) {
        return {
          fused: false,
          reason: blacklistedCount > 0 ? 'BLACKLISTED' : 'NO_MATCH',
        };
      }

      const chosen = selection.best;
      const clearedFit = await tx.activityStrengthExercise.deleteMany({
        where: {
          activityId: chosen.watch.id,
          sets: { some: { source: 'FIT' }, every: { source: 'FIT' } },
        },
      });

      const strengthEndTime =
        args.summary.endTime ??
        (args.summary.durationSeconds != null
          ? new Date(
              args.summary.startTime.getTime() +
                args.summary.durationSeconds * 1000,
            )
          : null);

      const persistedSourceKind = resolvePersistedImportSourceKind(
        args.strengthSource.sourceKind,
      );
      const persistedProvider = resolvePersistedThirdPartyProvider(
        args.strengthSource.provider,
      );
      const sourceMetadata = {
        ...(args.strengthSource.metadata ?? {}),
        strengthProvider: resolveSourceProviderLabel(args.strengthSource),
      };

      await tx.activitySource.upsert({
        where: {
          activity_source_identity_unique: {
            userId: args.userId,
            sourceKind: persistedSourceKind,
            sourceUid: args.strengthSource.sourceUid,
          },
        },
        update: {
          activityId: chosen.watch.id,
          provider: persistedProvider,
          accountRef: args.strengthSource.accountRef ?? null,
          externalId: args.strengthSource.externalId ?? null,
          sourceChecksum: args.strengthSource.sourceChecksum ?? null,
          sourceUpdatedAt:
            args.strengthSource.sourceUpdatedAt ?? strengthEndTime ?? null,
          metadata: importJsonValue(sourceMetadata),
          isPrimary: false,
          isActive: true,
          lastImportedAt: new Date(),
        },
        create: {
          activityId: chosen.watch.id,
          userId: args.userId,
          sourceKind: persistedSourceKind,
          provider: persistedProvider,
          sourceUid: args.strengthSource.sourceUid,
          accountRef: args.strengthSource.accountRef ?? null,
          externalId: args.strengthSource.externalId ?? null,
          sourceChecksum: args.strengthSource.sourceChecksum ?? null,
          sourceUpdatedAt:
            args.strengthSource.sourceUpdatedAt ?? strengthEndTime ?? null,
          metadata: importJsonValue(sourceMetadata),
          isPrimary: false,
          isActive: true,
          lastImportedAt: new Date(),
        },
      });

      const migratedThirdPartyMappingIds: number[] = [];
      if (args.strengthSource.thirdPartyActivityId != null) {
        const mapping = await tx.activityThirdPartyMapping.upsert({
          where: {
            thirdPartyActivityId: args.strengthSource.thirdPartyActivityId,
          },
          update: {
            activityId: chosen.watch.id,
            mappingType: 'FUZZY',
            confidence: chosen.score,
            isActive: true,
            isPrimary: false,
            lastSyncedAt: new Date(),
          },
          create: {
            activityId: chosen.watch.id,
            thirdPartyActivityId: args.strengthSource.thirdPartyActivityId,
            mappingType: 'FUZZY',
            confidence: chosen.score,
            matchingFields: importJsonValue({
              fusionPairKey: chosen.pairKey,
              matcherVersion: STRENGTH_DUAL_RECORD_FUSION_POLICY.matcherVersion,
            }),
            isActive: true,
            isPrimary: false,
            syncDirection: 'IMPORT',
            lastSyncedAt: new Date(),
            createdBy: 'strength-dual-record-fusion',
          },
          select: { id: true },
        });
        migratedThirdPartyMappingIds.push(mapping.id);
      }

      await this.writeStrengthExercisesOntoActivity(
        tx,
        chosen.watch.id,
        args.exercises,
      );

      const incomingTitle = resolveIncomingTitleForFusion(args.summary.title);
      const mergedTitle = incomingTitle
        ? resolveMergedActivityTitle({
            existing: {
              activityName: chosen.watch.activityName,
              titleSource: chosen.watch.titleSource,
              originalTitle: chosen.watch.originalTitle,
            },
            incoming: incomingTitle,
            sameSource: false,
          })
        : null;
      const shouldUpgradeTitle = Boolean(
        mergedTitle?.changed &&
        chosen.watch.titleSource !== ActivityTitleSource.USER_CUSTOM,
      );

      const survivorPatch: Prisma.ActivityUpdateInput = {};
      if (shouldUpgradeTitle && mergedTitle) {
        survivorPatch.activityName = mergedTitle.activityName;
        survivorPatch.titleSource =
          mergedTitle.titleSource as ActivityTitleSource;
        survivorPatch.originalTitle = mergedTitle.originalTitle;
      }
      if (chosen.watch.sessionRpe == null && args.summary.sessionRpe != null) {
        survivorPatch.sessionRpe = args.summary.sessionRpe;
      }
      if (Object.keys(survivorPatch).length > 0) {
        await tx.activity.update({
          where: { id: chosen.watch.id },
          data: survivorPatch,
        });
      }

      const physiologyProvider = resolveSourceProviderLabel(
        chosen.physiologySource,
      );
      const strengthProvider = resolveSourceProviderLabel(args.strengthSource);
      const watchDuration =
        chosen.watch.elapsedTime ?? chosen.watch.timerTime ?? null;
      const evidence: StoredFusionEvidence = {
        ...chosen.evidence,
        physiologyProvider,
        strengthProvider,
        strengthSourceKind: args.strengthSource.sourceKind,
        physiologyStartedAt: chosen.watch.startTime?.toISOString() ?? null,
        physiologyDurationSecondsSnapshot: watchDuration,
        strengthStartedAt: args.summary.startTime.toISOString(),
        strengthDurationSecondsSnapshot:
          args.summary.durationSeconds ??
          chosen.evidence.strengthDurationSeconds,
        absorbedActivityHashId: null,
        thirdPartyActivityId: args.strengthSource.thirdPartyActivityId ?? null,
        migratedThirdPartyMappingIds,
        migratedPlanLinkIds: [],
        clearedFitExerciseCount: clearedFit.count,
        previousWatchTitle: chosen.watch.activityName ?? null,
        previousWatchTitleSource: chosen.watch.titleSource ?? null,
        previousWatchOriginalTitle: chosen.watch.originalTitle ?? null,
        appliedFusionTitle:
          shouldUpgradeTitle && mergedTitle ? mergedTitle.activityName : null,
        titleUpgradedByFusion: shouldUpgradeTitle,
        strengthSummary: {
          title: args.summary.title ?? null,
          titleSource: incomingTitle?.titleSource ?? null,
          originalTitle: incomingTitle?.originalTitle ?? null,
          description: args.summary.description ?? null,
          startTime: args.summary.startTime.toISOString(),
          endTime: strengthEndTime?.toISOString() ?? null,
          durationSeconds:
            args.summary.durationSeconds ??
            Math.round(chosen.evidence.strengthDurationSeconds),
          timezone: args.summary.timezone ?? chosen.watch.timezone ?? null,
          sessionRpe: args.summary.sessionRpe ?? null,
          provider: strengthProvider,
          sourceKind: args.strengthSource.sourceKind,
          externalId: args.strengthSource.externalId ?? null,
        },
      };

      await tx.activityStrengthFusion.deleteMany({
        where: {
          userId: args.userId,
          pairKey: chosen.pairKey,
          status: ActivityStrengthFusionStatus.ACTIVE,
          activity: {
            OR: [{ state: { not: 1 } }, { mergedIntoActivityId: { not: null } }],
          },
        },
      });

      const fusion = await tx.activityStrengthFusion.create({
        data: {
          userId: args.userId,
          activityId: chosen.watch.id,
          absorbedActivityId: null,
          physiologySourceUid: chosen.physiologySource.sourceUid,
          strengthSourceUid: args.strengthSource.sourceUid,
          pairKey: chosen.pairKey,
          status: ActivityStrengthFusionStatus.ACTIVE,
          matchScore: chosen.score,
          matchEvidence: importJsonValue(evidence),
        },
      });

      await tx.activityAiReview.deleteMany({
        where: { activityId: chosen.watch.id, userId: args.userId },
      });

      await createActivityInputReplayJob(tx, {
        userId: args.userId,
        effectiveFrom: earlierDate(
          chosen.watch.startTime,
          args.summary.startTime,
        ),
        includeActivityIds: [chosen.watch.id],
        triggerSource: 'strength_dual_record_fusion',
        affectedPipelines: [
          'ACTIVITY_ANALYSIS',
          'FITNESS_TIMELINE',
          'TRAINING_LOAD',
          'PMC',
        ],
      });

      return {
        fused: true,
        fusionId: fusion.id,
        survivorActivityId: chosen.watch.id,
        survivorActivityHashId: chosen.watch.hashId,
        absorbedActivityId: null,
        matchScore: chosen.score,
      };
    });
  }

  /**
   * Path 1 (post-materialization): A Gym App Activity row already exists (e.g.
   * created via StrengthActivityService.replaceImported). Attempt to fuse it
   * into an existing Watch Survivor Activity.
   */
  async tryFuseForStrengthActivity(args: {
    userId: string;
    activityId: number;
    tx?: Prisma.TransactionClient;
  }): Promise<StrengthFusionAttemptResult> {
    return this.runLocked(args.userId, args.tx, async (tx) => {
      const gymActivity = await tx.activity.findFirst({
        where: {
          id: args.activityId,
          userId: args.userId,
          state: 1,
          mergedIntoActivityId: null,
        },
        include: FUSION_CANDIDATE_INCLUDE,
      });
      if (!gymActivity) return { fused: false, reason: 'NOT_ELIGIBLE' };

      const gymSource = pickPrimaryGymAppSource(gymActivity);
      const gymEligible = isStrengthDetailSideEligible({
        state: gymActivity.state,
        mergedIntoActivityId: gymActivity.mergedIntoActivityId,
        sportType: gymActivity.sportType,
        sportDefinitionCode: gymActivity.sportDefinitionCode,
        avgHeartRate: gymActivity.avgHeartRate,
        hasHrStream: hasHrStreamEvidence(gymActivity),
        hasActiveGymAppSource: Boolean(gymSource),
        hasActivePhysiologySource: Boolean(
          pickPrimaryPhysiologySource(gymActivity),
        ),
        hasActiveFusion: gymActivity.strengthFusions.length > 0,
        strengthExerciseCount: gymActivity.strengthExercises.length,
      });
      if (!gymEligible || !gymSource) {
        return { fused: false, reason: 'NOT_ELIGIBLE' };
      }

      const gymInterval = resolveStrengthFusionInterval({
        startTime: gymActivity.startTime,
        endTime: gymActivity.endTime,
        elapsedTime: gymActivity.elapsedTime,
        timerTime: gymActivity.timerTime,
      });
      if (!gymInterval) return { fused: false, reason: 'NOT_ELIGIBLE' };

      const windowMs =
        STRENGTH_DUAL_RECORD_FUSION_POLICY.maxStartDiffSeconds * 1000;
      const [watchCandidates, unmergedFusions] = await Promise.all([
        tx.activity.findMany({
          where: {
            userId: args.userId,
            id: { not: gymActivity.id },
            state: 1,
            mergedIntoActivityId: null,
            startTime: {
              gte: new Date(gymInterval.startMs - windowMs),
              lte: new Date(gymInterval.startMs + windowMs),
            },
          },
          include: FUSION_CANDIDATE_INCLUDE,
        }),
        tx.activityStrengthFusion.findMany({
          where: {
            userId: args.userId,
            strengthSourceUid: gymSource.sourceUid,
            status: ActivityStrengthFusionStatus.UNMERGED,
          },
          select: { pairKey: true },
        }),
      ]);

      const unmergedPairKeys = new Set(
        unmergedFusions.map((row) => row.pairKey),
      );
      let blacklistedCount = 0;

      const scored: Array<{
        watch: FusionCandidateRow;
        physiologySource: NonNullable<
          ReturnType<typeof pickPrimaryPhysiologySource>
        >;
        pairKey: string;
        score: number;
        evidence: StrengthDualRecordMatchEvidence;
      }> = [];

      for (const watch of watchCandidates) {
        const physiologySource = pickPrimaryPhysiologySource(watch);
        const eligible = isPhysiologySideEligible({
          state: watch.state,
          mergedIntoActivityId: watch.mergedIntoActivityId,
          sportType: watch.sportType,
          sportDefinitionCode: watch.sportDefinitionCode,
          avgHeartRate: watch.avgHeartRate,
          maxHeartRate: watch.maxHeartRate,
          hasHrStream: hasHrStreamEvidence(watch),
          hasActivePhysiologySource: Boolean(physiologySource),
          hasActiveGymAppSource: Boolean(pickPrimaryGymAppSource(watch)),
          hasActiveFusion: watch.strengthFusions.length > 0,
          hasNonFitStrengthSets: hasNonFitSets(watch),
        });
        if (!eligible || !physiologySource) continue;

        const pairKey = buildStrengthFusionPairKey(
          physiologySource.sourceUid,
          gymSource.sourceUid,
        );
        if (unmergedPairKeys.has(pairKey)) {
          blacklistedCount += 1;
          continue;
        }

        const match = evaluateStrengthDualRecordMatch({
          physiology: {
            startTime: watch.startTime,
            endTime: watch.endTime,
            elapsedTime: watch.elapsedTime,
            timerTime: watch.timerTime,
          },
          strength: {
            startTime: gymActivity.startTime,
            endTime: gymActivity.endTime,
            elapsedTime: gymActivity.elapsedTime,
            timerTime: gymActivity.timerTime,
          },
        });
        if (!match) continue;
        scored.push({
          watch,
          physiologySource,
          pairKey,
          score: match.score,
          evidence: match.evidence,
        });
      }

      const selection = selectUniqueStrengthDualRecordMatch(scored);
      if (selection.ambiguous) {
        this.logger.log(
          `Skipped ambiguous strength fusion for gymActivity=${gymActivity.id} margin=${selection.margin}`,
        );
        return { fused: false, reason: 'AMBIGUOUS' };
      }
      if (!selection.best) {
        return {
          fused: false,
          reason: blacklistedCount > 0 ? 'BLACKLISTED' : 'NO_MATCH',
        };
      }

      return this.fuseActivityPair(tx, {
        userId: args.userId,
        watchActivity: selection.best.watch,
        physiologySource: selection.best.physiologySource,
        gymActivity,
        gymSource,
        pairKey: selection.best.pairKey,
        score: selection.best.score,
        matchEvidence: selection.best.evidence,
      });
    });
  }

  /**
   * Path 2: Gym App activity arrived first, and Watch activity just arrived
   * through CanonicalActivityMaterializer. Absorb the Gym App activity into the
   * Watch Survivor and converge to the exact same canonical state as Path 1.
   */
  async tryFuseForWatchActivity(args: {
    userId: string;
    activityId: number;
    tx?: Prisma.TransactionClient;
  }): Promise<StrengthFusionAttemptResult> {
    return this.runLocked(args.userId, args.tx, async (tx) => {
      const watchActivity = await tx.activity.findFirst({
        where: {
          id: args.activityId,
          userId: args.userId,
          state: 1,
          mergedIntoActivityId: null,
        },
        include: FUSION_CANDIDATE_INCLUDE,
      });
      if (!watchActivity) return { fused: false, reason: 'NOT_ELIGIBLE' };

      const physiologySource = pickPrimaryPhysiologySource(watchActivity);
      const watchEligible = isPhysiologySideEligible({
        state: watchActivity.state,
        mergedIntoActivityId: watchActivity.mergedIntoActivityId,
        sportType: watchActivity.sportType,
        sportDefinitionCode: watchActivity.sportDefinitionCode,
        avgHeartRate: watchActivity.avgHeartRate,
        maxHeartRate: watchActivity.maxHeartRate,
        hasHrStream: hasHrStreamEvidence(watchActivity),
        hasActivePhysiologySource: Boolean(physiologySource),
        hasActiveGymAppSource: Boolean(pickPrimaryGymAppSource(watchActivity)),
        hasActiveFusion: watchActivity.strengthFusions.length > 0,
        hasNonFitStrengthSets: hasNonFitSets(watchActivity),
      });
      if (!watchEligible || !physiologySource) {
        return { fused: false, reason: 'NOT_ELIGIBLE' };
      }

      const watchInterval = resolveStrengthFusionInterval({
        startTime: watchActivity.startTime,
        endTime: watchActivity.endTime,
        elapsedTime: watchActivity.elapsedTime,
        timerTime: watchActivity.timerTime,
      });
      if (!watchInterval) return { fused: false, reason: 'NOT_ELIGIBLE' };

      const windowMs =
        STRENGTH_DUAL_RECORD_FUSION_POLICY.maxStartDiffSeconds * 1000;
      const [gymCandidates, unmergedFusions] = await Promise.all([
        tx.activity.findMany({
          where: {
            userId: args.userId,
            id: { not: watchActivity.id },
            state: 1,
            mergedIntoActivityId: null,
            startTime: {
              gte: new Date(watchInterval.startMs - windowMs),
              lte: new Date(watchInterval.startMs + windowMs),
            },
          },
          include: FUSION_CANDIDATE_INCLUDE,
        }),
        tx.activityStrengthFusion.findMany({
          where: {
            userId: args.userId,
            physiologySourceUid: physiologySource.sourceUid,
            status: ActivityStrengthFusionStatus.UNMERGED,
          },
          select: { pairKey: true },
        }),
      ]);

      const unmergedPairKeys = new Set(
        unmergedFusions.map((row) => row.pairKey),
      );
      let blacklistedCount = 0;

      const scored: Array<{
        gym: FusionCandidateRow;
        gymSource: NonNullable<ReturnType<typeof pickPrimaryGymAppSource>>;
        pairKey: string;
        score: number;
        evidence: StrengthDualRecordMatchEvidence;
      }> = [];

      for (const gym of gymCandidates) {
        const gymSource = pickPrimaryGymAppSource(gym);
        const eligible = isStrengthDetailSideEligible({
          state: gym.state,
          mergedIntoActivityId: gym.mergedIntoActivityId,
          sportType: gym.sportType,
          sportDefinitionCode: gym.sportDefinitionCode,
          avgHeartRate: gym.avgHeartRate,
          hasHrStream: hasHrStreamEvidence(gym),
          hasActiveGymAppSource: Boolean(gymSource),
          hasActivePhysiologySource: Boolean(pickPrimaryPhysiologySource(gym)),
          hasActiveFusion: gym.strengthFusions.length > 0,
          strengthExerciseCount: gym.strengthExercises.length,
        });
        if (!eligible || !gymSource) continue;

        const pairKey = buildStrengthFusionPairKey(
          physiologySource.sourceUid,
          gymSource.sourceUid,
        );
        if (unmergedPairKeys.has(pairKey)) {
          blacklistedCount += 1;
          continue;
        }

        const match = evaluateStrengthDualRecordMatch({
          physiology: {
            startTime: watchActivity.startTime,
            endTime: watchActivity.endTime,
            elapsedTime: watchActivity.elapsedTime,
            timerTime: watchActivity.timerTime,
          },
          strength: {
            startTime: gym.startTime,
            endTime: gym.endTime,
            elapsedTime: gym.elapsedTime,
            timerTime: gym.timerTime,
          },
        });
        if (!match) continue;
        scored.push({
          gym,
          gymSource,
          pairKey,
          score: match.score,
          evidence: match.evidence,
        });
      }

      const selection = selectUniqueStrengthDualRecordMatch(scored);
      if (selection.ambiguous) {
        this.logger.log(
          `Skipped ambiguous strength fusion for watchActivity=${watchActivity.id} margin=${selection.margin}`,
        );
        return { fused: false, reason: 'AMBIGUOUS' };
      }
      if (!selection.best) {
        return {
          fused: false,
          reason: blacklistedCount > 0 ? 'BLACKLISTED' : 'NO_MATCH',
        };
      }

      return this.fuseActivityPair(tx, {
        userId: args.userId,
        watchActivity,
        physiologySource,
        gymActivity: selection.best.gym,
        gymSource: selection.best.gymSource,
        pairKey: selection.best.pairKey,
        score: selection.best.score,
        matchEvidence: selection.best.evidence,
      });
    });
  }

  /**
   * Losslessly unmerge an ACTIVE dual-record fusion:
   * - Permanently marks the pair UNMERGED to prevent re-merging on future syncs.
   * - Resurrects the absorbed Gym App activity or recreates a standalone one.
   * - Moves Gym App ActivitySource, ActivityThirdPartyMapping, and strength rows back.
   * - Restores native FIT strength sets from CanonicalActivitySnapshot when present.
   * - Re-enqueues PMC replay from min(start) for both activities.
   */
  async unmerge(args: {
    userId: string;
    activityHashId: string;
  }): Promise<StrengthFusionUnmergeResult> {
    return this.runLocked(args.userId, undefined, async (tx) => {
      const survivor = await tx.activity.findFirst({
        where: {
          hashId: args.activityHashId,
          userId: args.userId,
          state: 1,
          mergedIntoActivityId: null,
        },
        select: {
          id: true,
          hashId: true,
          userId: true,
          startTime: true,
          endTime: true,
          elapsedTime: true,
          timerTime: true,
          timezone: true,
          activityName: true,
          titleSource: true,
          originalTitle: true,
        },
      });
      if (!survivor) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.ACTIVITY_NOT_FOUND,
          message: 'Activity not found or access denied',
        });
      }

      const fusion = await tx.activityStrengthFusion.findFirst({
        where: {
          userId: args.userId,
          activityId: survivor.id,
          status: ActivityStrengthFusionStatus.ACTIVE,
        },
        orderBy: { fusedAt: 'desc' },
      });
      if (!fusion) {
        throw new UnprocessableEntityException(
          'No active dual-record strength fusion exists for this activity',
        );
      }

      const evidence = asObject(
        fusion.matchEvidence,
      ) as Partial<StoredFusionEvidence> | null;
      const strengthSummary = asObject(
        evidence?.strengthSummary,
      ) as Partial<StoredStrengthSummarySnapshot> | null;

      const strengthSource = await tx.activitySource.findFirst({
        where: {
          userId: args.userId,
          sourceUid: fusion.strengthSourceUid,
        },
      });

      const now = new Date();
      let restoredActivity: {
        id: number;
        hashId: string;
        startTime: Date | null;
      };

      if (fusion.absorbedActivityId != null) {
        const existingAbsorbed = await tx.activity.findFirst({
          where: {
            id: fusion.absorbedActivityId,
            userId: args.userId,
          },
          select: { id: true, hashId: true, startTime: true },
        });
        if (existingAbsorbed) {
          restoredActivity = await tx.activity.update({
            where: { id: existingAbsorbed.id },
            data: {
              state: 1,
              mergedIntoActivityId: null,
              processingStatus: ActivityProcessingStatus.ANALYZING,
              processingUpdatedAt: now,
              readyAt: null,
            },
            select: { id: true, hashId: true, startTime: true },
          });
        } else {
          restoredActivity = await this.createRestoredGymActivity(tx, {
            userId: args.userId,
            survivor,
            strengthSource,
            strengthSummary,
            now,
          });
        }
      } else {
        restoredActivity = await this.createRestoredGymActivity(tx, {
          userId: args.userId,
          survivor,
          strengthSource,
          strengthSummary,
          now,
        });
      }

      await tx.activityStrengthFusion.update({
        where: { id: fusion.id },
        data: {
          status: ActivityStrengthFusionStatus.UNMERGED,
          unmergedAt: now,
          absorbedActivityId: restoredActivity.id,
        },
      });

      if (strengthSource) {
        await tx.activitySource.update({
          where: { id: strengthSource.id },
          data: {
            activityId: restoredActivity.id,
            isPrimary: true,
            isActive: true,
          },
        });
      }

      const migratedMappingIds = Array.isArray(
        evidence?.migratedThirdPartyMappingIds,
      )
        ? evidence.migratedThirdPartyMappingIds.filter(
            (id): id is number =>
              typeof id === 'number' && Number.isInteger(id),
          )
        : [];
      if (migratedMappingIds.length > 0) {
        await tx.activityThirdPartyMapping.updateMany({
          where: {
            id: { in: migratedMappingIds },
            activityId: survivor.id,
          },
          data: {
            activityId: restoredActivity.id,
            isPrimary: true,
            isActive: true,
          },
        });
      } else if (typeof evidence?.thirdPartyActivityId === 'number') {
        await tx.activityThirdPartyMapping.updateMany({
          where: {
            thirdPartyActivityId: evidence.thirdPartyActivityId,
            activityId: survivor.id,
          },
          data: {
            activityId: restoredActivity.id,
            isPrimary: true,
            isActive: true,
          },
        });
      } else if (strengthSource?.externalId) {
        await tx.activityThirdPartyMapping.updateMany({
          where: {
            activityId: survivor.id,
            isPrimary: false,
            isActive: true,
            thirdPartyActivity: {
              externalId: strengthSource.externalId,
            },
          },
          data: {
            activityId: restoredActivity.id,
            isPrimary: true,
            isActive: true,
          },
        });
      }

      // Move all non-FIT strength exercises from the survivor back to the gym activity.
      const survivorExercises = await tx.activityStrengthExercise.findMany({
        where: { activityId: survivor.id },
        orderBy: { orderIndex: 'asc' },
        include: { sets: { select: { source: true } } },
      });
      const gymExercises = survivorExercises.filter(
        (exercise) =>
          exercise.sets.length === 0 ||
          exercise.sets.some(
            (set) => String(set.source).toUpperCase() !== 'FIT',
          ),
      );
      if (gymExercises.length > 0) {
        const existingGymMax = await tx.activityStrengthExercise.findFirst({
          where: { activityId: restoredActivity.id },
          orderBy: { orderIndex: 'desc' },
          select: { orderIndex: true },
        });
        let nextOrderIndex = Number(existingGymMax?.orderIndex ?? -1) + 1;
        for (const exercise of gymExercises) {
          await tx.activityStrengthExercise.update({
            where: { id: exercise.id },
            data: {
              activityId: restoredActivity.id,
              orderIndex: nextOrderIndex,
            },
          });
          nextOrderIndex += 1;
        }
      }

      // Restore native FIT strength sets & watch original title (if upgraded by fusion).
      await restoreWatchSurvivorAfterStrengthDetach(tx, {
        userId: args.userId,
        survivorActivityId: survivor.id,
        survivorActivityName: survivor.activityName,
        survivorTitleSource: survivor.titleSource,
        physiologySourceUid: fusion.physiologySourceUid,
        matchEvidence: fusion.matchEvidence,
      });

      // Move back PlanWorkoutActivityLinks that were migrated from the gym activity during fusion.
      const migratedPlanLinkIds = Array.isArray(evidence?.migratedPlanLinkIds)
        ? evidence.migratedPlanLinkIds.filter(
            (id): id is string => typeof id === 'string' && id.length > 0,
          )
        : [];
      await restoreMigratedPlanLinksForActivityUnmerge(tx, {
        migratedPlanLinkIds,
        survivorActivityId: survivor.id,
        restoredActivityId: restoredActivity.id,
      });

      await tx.activityAiReview.deleteMany({
        where: {
          userId: args.userId,
          activityId: { in: [survivor.id, restoredActivity.id] },
        },
      });

      await createActivityInputReplayJob(tx, {
        userId: args.userId,
        effectiveFrom: earlierDate(
          survivor.startTime,
          restoredActivity.startTime,
        ),
        includeActivityIds: [survivor.id, restoredActivity.id],
        triggerSource: 'strength_dual_record_unmerge',
        affectedPipelines: [
          'ACTIVITY_ANALYSIS',
          'FITNESS_TIMELINE',
          'TRAINING_LOAD',
          'PMC',
        ],
      });

      return {
        fusionId: fusion.id,
        status: 'UNMERGED',
        survivorActivityId: survivor.id,
        survivorActivityHashId: survivor.hashId,
        restoredActivityId: restoredActivity.id,
        restoredActivityHashId: restoredActivity.hashId,
      };
    });
  }

  private async fuseActivityPair(
    tx: Prisma.TransactionClient,
    args: {
      userId: string;
      watchActivity: FusionCandidateRow;
      physiologySource: NonNullable<
        ReturnType<typeof pickPrimaryPhysiologySource>
      >;
      gymActivity: FusionCandidateRow;
      gymSource: NonNullable<ReturnType<typeof pickPrimaryGymAppSource>>;
      pairKey: string;
      score: number;
      matchEvidence: StrengthDualRecordMatchEvidence;
    },
  ): Promise<StrengthFusionAttemptResult> {
    const { watchActivity, gymActivity, physiologySource, gymSource } = args;

    const clearedFit = await tx.activityStrengthExercise.deleteMany({
      where: {
        activityId: watchActivity.id,
        sets: { some: { source: 'FIT' }, every: { source: 'FIT' } },
      },
    });

    // Move Gym App strength exercises (with their sets and plannedSetGroupId links) onto Watch Survivor.
    const existingWatchMax = await tx.activityStrengthExercise.findFirst({
      where: { activityId: watchActivity.id },
      orderBy: { orderIndex: 'desc' },
      select: { orderIndex: true },
    });
    let nextOrderIndex = Number(existingWatchMax?.orderIndex ?? -1) + 1;
    for (const exercise of gymActivity.strengthExercises) {
      await tx.activityStrengthExercise.update({
        where: { id: exercise.id },
        data: {
          activityId: watchActivity.id,
          orderIndex: nextOrderIndex,
        },
      });
      nextOrderIndex += 1;
    }

    // Move Gym App ActivitySource(s) onto Watch Survivor as secondary source(s).
    await tx.activitySource.updateMany({
      where: {
        activityId: gymActivity.id,
        isActive: true,
      },
      data: {
        activityId: watchActivity.id,
        isPrimary: false,
      },
    });

    // Migrate active third-party mappings from Gym App activity onto Watch Survivor.
    const gymMappings = await tx.activityThirdPartyMapping.findMany({
      where: {
        activityId: gymActivity.id,
        isActive: true,
      },
      select: { id: true, thirdPartyActivityId: true },
    });
    const migratedThirdPartyMappingIds = gymMappings.map((row) => row.id);
    if (migratedThirdPartyMappingIds.length > 0) {
      await tx.activityThirdPartyMapping.updateMany({
        where: { id: { in: migratedThirdPartyMappingIds } },
        data: {
          activityId: watchActivity.id,
          isPrimary: false,
          mappingType: 'FUZZY',
          confidence: args.score,
        },
      });
    }

    // Migrate PlanWorkoutActivityLink if Watch Survivor is not yet linked.
    const migratedPlanLinkIds = await migrateActivePlanLinksForActivityFusion(
      tx,
      {
        survivorActivityId: watchActivity.id,
        absorbedActivityId: gymActivity.id,
      },
    );

    // Merge title while strictly protecting USER_CUSTOM titles.
    let nextTitlePatch: {
      activityName: string;
      titleSource: ActivityTitleSource;
      originalTitle: string | null;
    } | null = null;
    if (watchActivity.titleSource !== ActivityTitleSource.USER_CUSTOM) {
      if (
        gymActivity.titleSource === ActivityTitleSource.USER_CUSTOM &&
        normalizeActivityTitle(gymActivity.activityName)
      ) {
        nextTitlePatch = {
          activityName: normalizeActivityTitle(gymActivity.activityName)!,
          titleSource: ActivityTitleSource.USER_CUSTOM,
          originalTitle: gymActivity.originalTitle ?? null,
        };
      } else {
        const incomingTitle = resolveIncomingTitleForFusion(
          gymActivity.originalTitle ?? gymActivity.activityName,
        );
        if (incomingTitle) {
          const merged = resolveMergedActivityTitle({
            existing: {
              activityName: watchActivity.activityName,
              titleSource: watchActivity.titleSource,
              originalTitle: watchActivity.originalTitle,
            },
            incoming: incomingTitle,
            sameSource: false,
          });
          if (merged.changed) {
            nextTitlePatch = {
              activityName: merged.activityName,
              titleSource: merged.titleSource as ActivityTitleSource,
              originalTitle: merged.originalTitle,
            };
          }
        }
      }
    }

    const survivorUpdate: Prisma.ActivityUpdateInput = {};
    if (nextTitlePatch) {
      survivorUpdate.activityName = nextTitlePatch.activityName;
      survivorUpdate.titleSource = nextTitlePatch.titleSource;
      survivorUpdate.originalTitle = nextTitlePatch.originalTitle;
    }
    if (watchActivity.sessionRpe == null && gymActivity.sessionRpe != null) {
      survivorUpdate.sessionRpe = gymActivity.sessionRpe;
    }
    if (Object.keys(survivorUpdate).length > 0) {
      await tx.activity.update({
        where: { id: watchActivity.id },
        data: survivorUpdate,
      });
    }

    // Soft-hide the absorbed Gym App activity so old hashIds alias to the survivor
    // and PMC eliminates any temporary RPE double-counting.
    await tx.activity.update({
      where: { id: gymActivity.id },
      data: {
        state: 0,
        mergedIntoActivityId: watchActivity.id,
      },
    });
    // Ensure no unmigrated active plan links remain pointing at the hidden activity
    // (e.g. when the watch survivor was already linked to a plan workout).
    await unlinkActivePlanLinksForHiddenActivities(
      tx,
      [gymActivity.id],
      new Date(),
    );

    const physiologyProvider = resolveSourceProviderLabel(physiologySource);
    const strengthProvider = resolveSourceProviderLabel(gymSource);
    const evidence: StoredFusionEvidence = {
      ...args.matchEvidence,
      physiologyProvider,
      strengthProvider,
      strengthSourceKind: String(gymSource.sourceKind),
      physiologyStartedAt: watchActivity.startTime?.toISOString() ?? null,
      physiologyDurationSecondsSnapshot:
        watchActivity.elapsedTime ?? watchActivity.timerTime ?? null,
      strengthStartedAt: gymActivity.startTime?.toISOString() ?? null,
      strengthDurationSecondsSnapshot:
        gymActivity.elapsedTime ?? gymActivity.timerTime ?? null,
      absorbedActivityHashId: gymActivity.hashId,
      thirdPartyActivityId: gymMappings[0]?.thirdPartyActivityId ?? null,
      migratedThirdPartyMappingIds,
      migratedPlanLinkIds,
      clearedFitExerciseCount: clearedFit.count,
      previousWatchTitle: watchActivity.activityName ?? null,
      previousWatchTitleSource: watchActivity.titleSource ?? null,
      previousWatchOriginalTitle: watchActivity.originalTitle ?? null,
      appliedFusionTitle: nextTitlePatch ? nextTitlePatch.activityName : null,
      titleUpgradedByFusion: Boolean(nextTitlePatch),
      strengthSummary: {
        title: gymActivity.activityName ?? null,
        titleSource: gymActivity.titleSource ?? null,
        originalTitle: gymActivity.originalTitle ?? null,
        description: gymActivity.description ?? null,
        startTime: gymActivity.startTime?.toISOString() ?? null,
        endTime: gymActivity.endTime?.toISOString() ?? null,
        durationSeconds:
          gymActivity.elapsedTime ?? gymActivity.timerTime ?? null,
        timezone: gymActivity.timezone ?? watchActivity.timezone ?? null,
        sessionRpe: gymActivity.sessionRpe ?? null,
        provider: strengthProvider,
        sourceKind: String(gymSource.sourceKind),
        externalId: gymSource.externalId ?? null,
      },
    };

    await tx.activityStrengthFusion.deleteMany({
      where: {
        userId: args.userId,
        pairKey: args.pairKey,
        status: ActivityStrengthFusionStatus.ACTIVE,
        activity: {
          OR: [{ state: { not: 1 } }, { mergedIntoActivityId: { not: null } }],
        },
      },
    });

    const fusion = await tx.activityStrengthFusion.create({
      data: {
        userId: args.userId,
        activityId: watchActivity.id,
        absorbedActivityId: gymActivity.id,
        physiologySourceUid: physiologySource.sourceUid,
        strengthSourceUid: gymSource.sourceUid,
        pairKey: args.pairKey,
        status: ActivityStrengthFusionStatus.ACTIVE,
        matchScore: args.score,
        matchEvidence: importJsonValue(evidence),
      },
    });

    await tx.activityAiReview.deleteMany({
      where: {
        userId: args.userId,
        activityId: { in: [watchActivity.id, gymActivity.id] },
      },
    });

    await createActivityInputReplayJob(tx, {
      userId: args.userId,
      effectiveFrom: earlierDate(
        watchActivity.startTime,
        gymActivity.startTime,
      ),
      includeActivityIds: [watchActivity.id, gymActivity.id],
      triggerSource: 'strength_dual_record_fusion',
      affectedPipelines: [
        'ACTIVITY_ANALYSIS',
        'FITNESS_TIMELINE',
        'TRAINING_LOAD',
        'PMC',
      ],
    });

    return {
      fused: true,
      fusionId: fusion.id,
      survivorActivityId: watchActivity.id,
      survivorActivityHashId: watchActivity.hashId,
      absorbedActivityId: gymActivity.id,
      matchScore: args.score,
    };
  }

  private async refreshFusedStrengthRowsOnSurvivor(
    tx: Prisma.TransactionClient,
    args: {
      userId: string;
      survivorActivityId: number;
      strengthSource: IncomingStrengthSourceInput;
      summary: IncomingStrengthWorkoutSummary;
      exercises: IncomingStrengthExerciseInput[];
    },
  ) {
    // Replace only non-FIT (and 0-set) strength exercises while preserving watch physiology/FIT assets.
    await tx.activityStrengthExercise.deleteMany({
      where: {
        activityId: args.survivorActivityId,
        OR: [
          { sets: { none: {} } },
          { sets: { some: { source: { not: 'FIT' } } } },
        ],
      },
    });
    await this.writeStrengthExercisesOntoActivity(
      tx,
      args.survivorActivityId,
      args.exercises,
    );
    await tx.activitySource.updateMany({
      where: {
        userId: args.userId,
        sourceUid: args.strengthSource.sourceUid,
      },
      data: {
        sourceChecksum: args.strengthSource.sourceChecksum ?? undefined,
        sourceUpdatedAt: args.strengthSource.sourceUpdatedAt ?? new Date(),
        lastImportedAt: new Date(),
      },
    });
    await tx.activityAiReview.deleteMany({
      where: { activityId: args.survivorActivityId, userId: args.userId },
    });
  }

  private async writeStrengthExercisesOntoActivity(
    tx: Prisma.TransactionClient,
    activityId: number,
    exercises: IncomingStrengthExerciseInput[],
  ) {
    const existingMax = await tx.activityStrengthExercise.findFirst({
      where: { activityId },
      orderBy: { orderIndex: 'desc' },
      select: { orderIndex: true },
    });
    let nextOrderIndex = Number(existingMax?.orderIndex ?? -1) + 1;

    for (const exercise of exercises) {
      const created = await tx.activityStrengthExercise.create({
        data: {
          activityId,
          orderIndex: nextOrderIndex,
          exerciseCode: exercise.exerciseCode?.trim() || null,
          name: exercise.name.trim(),
          equipmentCode: exercise.equipmentCode?.trim() || null,
          supersetKey: normalizeSupersetKey(exercise.supersetKey),
          notes: exercise.notes?.trim() || null,
        },
      });
      nextOrderIndex += 1;

      if (exercise.sets.length === 0) continue;
      await tx.activityStrengthSet.createMany({
        data: exercise.sets.map((set, idx) => ({
          exerciseId: created.id,
          plannedSetGroupId: set.plannedSetGroupId ?? null,
          setIndex: Number.isInteger(set.setIndex) ? set.setIndex : idx,
          sourceSequenceIndex: set.sourceSequenceIndex ?? null,
          setType: set.setType,
          completedReps: set.completedReps ?? null,
          completedDurationSeconds: set.completedDurationSeconds ?? null,
          startedAt: parseOptionalDate(set.startedAt),
          restAfterSeconds: set.restAfterSeconds ?? null,
          ...strengthLoadToColumns(set.load),
          actualRpe: set.actualRpe ?? null,
          actualRir: set.actualRir ?? null,
          completedAt: parseOptionalDate(set.completedAt),
          source: resolvePersistedStrengthSetSource(set.source),
        })),
      });
    }
  }

  private async createRestoredGymActivity(
    tx: Prisma.TransactionClient,
    args: {
      userId: string;
      survivor: {
        startTime: Date | null;
        endTime: Date | null;
        elapsedTime: number | null;
        timerTime: number | null;
        timezone: string | null;
      };
      strengthSource: {
        provider: ThirdPartyProvider | null;
        externalId: string | null;
      } | null;
      strengthSummary: Partial<StoredStrengthSummarySnapshot> | null;
      now: Date;
    },
  ) {
    const thirdPartyRow =
      args.strengthSource?.provider && args.strengthSource.externalId
        ? await tx.thirdPartyActivity.findFirst({
            where: {
              userId: args.userId,
              provider: args.strengthSource.provider,
              externalId: args.strengthSource.externalId,
            },
            select: {
              activityName: true,
              startTime: true,
              endTime: true,
              elapsedTime: true,
              movingTime: true,
            },
          })
        : null;

    const startTime =
      parseOptionalDate(args.strengthSummary?.startTime) ??
      thirdPartyRow?.startTime ??
      args.survivor.startTime ??
      args.now;
    const durationSeconds =
      (typeof args.strengthSummary?.durationSeconds === 'number' &&
      args.strengthSummary.durationSeconds > 0
        ? Math.round(args.strengthSummary.durationSeconds)
        : null) ??
      thirdPartyRow?.elapsedTime ??
      thirdPartyRow?.movingTime ??
      args.survivor.elapsedTime ??
      args.survivor.timerTime ??
      null;
    const endTime =
      parseOptionalDate(args.strengthSummary?.endTime) ??
      thirdPartyRow?.endTime ??
      (durationSeconds != null
        ? new Date(startTime.getTime() + durationSeconds * 1000)
        : args.survivor.endTime);

    const rawTitle =
      normalizeActivityTitle(args.strengthSummary?.title) ??
      normalizeActivityTitle(thirdPartyRow?.activityName) ??
      'Strength Training';
    const resolvedTitle = resolveIncomingTitleForFusion(rawTitle);

    const provider = args.strengthSource?.provider ?? null;
    const externalId = args.strengthSource?.externalId ?? null;
    const existingProviderActivity =
      provider && externalId
        ? await tx.activity.findFirst({
            where: {
              userId: args.userId,
              thirdPartyProvider: provider,
              thirdPartyActivityId: externalId,
            },
            select: { id: true },
          })
        : null;

    return tx.activity.create({
      data: {
        hashId: generateRandomDights(),
        userId: args.userId,
        activityName: resolvedTitle?.activityName ?? rawTitle,
        titleSource:
          resolvedTitle?.titleSource ?? ActivityTitleSource.PROVIDER_DEFAULT,
        originalTitle: resolvedTitle?.originalTitle ?? rawTitle,
        description: args.strengthSummary?.description ?? null,
        sportType: SportType.STRENGTH,
        sportDefinitionCode: 'STRENGTH_TRAINING',
        timestamp: startTime,
        startTime,
        endTime: endTime ?? undefined,
        elapsedTime: durationSeconds ?? undefined,
        timerTime: durationSeconds ?? undefined,
        timezone:
          args.strengthSummary?.timezone ?? args.survivor.timezone ?? undefined,
        ...(typeof args.strengthSummary?.sessionRpe === 'number'
          ? { sessionRpe: args.strengthSummary.sessionRpe }
          : {}),
        ...(!existingProviderActivity && provider
          ? {
              thirdPartyProvider: provider,
              thirdPartyActivityId: externalId ?? undefined,
            }
          : {}),
        status: ActivityStatus.FINISHED,
        state: 1,
        processingStatus: ActivityProcessingStatus.ANALYZING,
        processingUpdatedAt: args.now,
        readyAt: null,
      },
      select: { id: true, hashId: true, startTime: true },
    });
  }
}
