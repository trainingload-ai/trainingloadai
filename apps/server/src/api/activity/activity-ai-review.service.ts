import { publicRuntimeText } from '@/utils/public-runtime-copy';
import { frozenSnapshotLoad, LoadReadoutService } from './load-readout.service';
import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { $Enums, type ActivityAiReview, Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AiUsageService, type ParsedAiUsage } from '@/api/ai/ai-usage.service';
import { UserService } from '@/api/user/user.service';
import { PMCService } from '@/training-load/pmc.service';
import { SensorDataService } from '@/sensor/sensor-data.service';
import {
  buildUnifiedActivityAnalysisInput,
  type ActivityForCoachUnifiedInput,
} from '@/api/ai/activity-coach-unified-input';
import { hashActivityCoachDedupe } from '@/api/ai/activity-coach-evidence-hash';
import {
  activityReviewHasExpectedScript,
  firstLineVerdict,
  markdownPlainSummary,
  readStoredCoachMarkdown,
  validateActivityReviewMarkdown,
} from '@/api/ai/activity-coach-envelope';
import {
  ACTIVITY_AI_REVIEW_PROMPT_VERSION,
  ACTIVITY_COACH_MARKDOWN_FORMAT,
  ACTIVITY_COACH_EVIDENCE_VERSION,
} from '@/api/ai/activity-coach.constants';
import type { UnifiedActivityAnalysisInput } from '@/api/ai/dto/ai.type';
import type { AiModelPurpose } from '@shared/ai-model';
import { readyActivityWhere } from '@/utils/activity-ready-where';
import { resolveSupportedLocale } from '@/utils/locale.util';
import { AiDataConsentService } from '@/ai-data-consent/ai-data-consent.service';
import { RuntimeCapabilityService } from '@/runtime-capabilities/runtime-capability.service';
import {
  FEATURE_ACCESS_POLICY,
  type FeatureAccessPolicy,
} from '@/access/feature-access-policy.port';
import { featureAllowed } from '@/access/feature-access.types';

type GenerationGate =
  | { ok: true }
  | { ok: false; code: string; message: string };

export type PreparedActivityAiReview = {
  outcome: 'READY';
  review: {
    id: string;
    lockedAt: Date;
    activityId: number;
    userId: string;
    trigger: $Enums.ActivityAiReviewTrigger;
  };
  lang: ReturnType<typeof resolveSupportedLocale>;
  unifiedInput: UnifiedActivityAnalysisInput;
  evidenceSnapshot: {
    version: string;
    unifiedInput: UnifiedActivityAnalysisInput;
    lang: ReturnType<typeof resolveSupportedLocale>;
  };
  evidenceHash: string;
};

export type SkippedActivityAiReview = {
  outcome: 'SKIPPED';
  activityId: number;
  code: string;
};

function runningClaim(id: string, lockedAt: Date) {
  return { id, status: $Enums.ActivityAiReviewStatus.RUNNING, lockedAt };
}

function lostClaim(activityId: number): SkippedActivityAiReview {
  return { outcome: 'SKIPPED', activityId, code: 'ACTIVITY_REVIEW_LEASE_LOST' };
}

function usesCurrentContract(review: ActivityAiReview) {
  return (
    review.promptVersion === ACTIVITY_AI_REVIEW_PROMPT_VERSION &&
    review.evidenceVersion === ACTIVITY_COACH_EVIDENCE_VERSION
  );
}

const PRIOR_SUCCEEDED_META_KEY = '_priorSucceeded';

type PersistedPriorSucceeded = {
  trigger: $Enums.ActivityAiReviewTrigger;
  promptVersion: string;
  evidenceVersion: string;
  evidenceHash: string;
  attempts: number;
  availableAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  originalMetadata: Prisma.JsonValue | null;
};

function metadataAsObject(
  value: Prisma.JsonValue | null | undefined,
): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function stripPriorSucceededMeta(
  value: Prisma.JsonValue | null | undefined,
): Prisma.InputJsonValue | typeof Prisma.DbNull {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return (value as Prisma.InputJsonValue | null) ?? Prisma.DbNull;
  }
  const copy = { ...(value as Record<string, unknown>) };
  delete copy[PRIOR_SUCCEEDED_META_KEY];
  return copy as Prisma.InputJsonValue;
}

function serializePriorSucceeded(
  prior: PriorSucceeded,
): PersistedPriorSucceeded {
  const cleanMeta = stripPriorSucceededMeta(prior.metadata);
  return {
    trigger: prior.trigger,
    promptVersion: prior.promptVersion,
    evidenceVersion: prior.evidenceVersion,
    evidenceHash: prior.evidenceHash,
    attempts: prior.attempts,
    availableAt: prior.availableAt ? prior.availableAt.toISOString() : null,
    startedAt: prior.startedAt ? prior.startedAt.toISOString() : null,
    finishedAt: prior.finishedAt ? prior.finishedAt.toISOString() : null,
    originalMetadata:
      cleanMeta === Prisma.DbNull ? null : (cleanMeta as Prisma.JsonValue),
  };
}

function readPersistedPriorSucceeded(
  review: ActivityAiReview | null,
): PriorSucceeded | null {
  if (!review || review.status === $Enums.ActivityAiReviewStatus.SUCCEEDED) {
    return null;
  }
  const meta = metadataAsObject(review.metadata);
  const raw = meta[PRIOR_SUCCEEDED_META_KEY];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (
    typeof rec.promptVersion !== 'string' ||
    typeof rec.evidenceVersion !== 'string' ||
    typeof rec.evidenceHash !== 'string' ||
    typeof rec.trigger !== 'string'
  ) {
    return null;
  }
  const parseDate = (v: unknown) =>
    typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v) : null;
  return {
    trigger: rec.trigger as $Enums.ActivityAiReviewTrigger,
    promptVersion: rec.promptVersion,
    evidenceVersion: rec.evidenceVersion,
    evidenceHash: rec.evidenceHash,
    evidence: review.evidence,
    metadata: (rec.originalMetadata as Prisma.JsonValue | null) ?? null,
    attempts: typeof rec.attempts === 'number' ? rec.attempts : 0,
    availableAt: parseDate(rec.availableAt) ?? new Date(0),
    startedAt: parseDate(rec.startedAt),
    finishedAt: parseDate(rec.finishedAt),
  };
}

function usesCurrentContractVersions(versions: {
  promptVersion: string;
  evidenceVersion: string;
}) {
  return (
    versions.promptVersion === ACTIVITY_AI_REVIEW_PROMPT_VERSION &&
    versions.evidenceVersion === ACTIVITY_COACH_EVIDENCE_VERSION
  );
}

// A refresh replaces these fields before generation but retains the previous
// markdown. Restore its matching evidence and timing if that refresh fails.
function successfulReviewState(review: ActivityAiReview) {
  const cleanMeta = stripPriorSucceededMeta(review.metadata);
  return {
    trigger: review.trigger,
    promptVersion: review.promptVersion,
    evidenceVersion: review.evidenceVersion,
    evidenceHash: review.evidenceHash,
    evidence: review.evidence,
    metadata:
      cleanMeta === Prisma.DbNull ? null : (cleanMeta as Prisma.JsonValue),
    attempts: review.attempts,
    availableAt: review.availableAt,
    startedAt: review.startedAt,
    finishedAt: review.finishedAt,
  };
}

type PriorSucceeded = ReturnType<typeof successfulReviewState>;
type LanguageRepair = { reviewId: string; evidenceHash: string };

function restoreSuccess(prior: PriorSucceeded) {
  return {
    ...prior,
    status: $Enums.ActivityAiReviewStatus.SUCCEEDED,
    evidence: prior.evidence ?? Prisma.DbNull,
    metadata: prior.metadata ?? Prisma.DbNull,
    lockedAt: null,
    failedAt: null,
    errorCode: null,
    errorMessage: null,
  };
}

@Injectable()
export class ActivityAiReviewService {
  private readonly logger = new Logger(ActivityAiReviewService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly aiUsage: AiUsageService,
    private readonly userService: UserService,
    private readonly pmcService: PMCService,
    private readonly aiDataConsent: AiDataConsentService,
    private readonly loadReadout: LoadReadoutService,
    @Inject(FEATURE_ACCESS_POLICY)
    private readonly featureAccess: FeatureAccessPolicy,
    private readonly sensors: SensorDataService,
    private readonly config: ConfigService,
    private readonly capabilities?: RuntimeCapabilityService,
  ) {}

  /** Resolve the deployment-neutral activity review access gate. */
  private async getGenerationGate(args: {
    userId: string;
    trigger: $Enums.ActivityAiReviewTrigger;
    allowWithoutConsent?: boolean;
  }): Promise<GenerationGate> {
    // A historical lock cannot authorize model execution after upgrade.
    if (args.trigger !== $Enums.ActivityAiReviewTrigger.MANUAL) {
      return {
        ok: false,
        code: 'ACTIVITY_REVIEW_DISABLED',
        message: 'Automatic activity reviews are retired',
      };
    }
    if (
      !args.allowWithoutConsent &&
      !(await this.aiDataConsent.isGranted(args.userId))
    ) {
      return {
        ok: false,
        code: 'AI_DATA_CONSENT_REQUIRED',
        message: 'Explicit AI data sharing consent is required',
      };
    }
    const access = await this.featureAccess.evaluate(args.userId, [
      'ai.activityReview',
    ]);
    if (!featureAllowed(access, 'ai.activityReview')) {
      return {
        ok: false,
        code: 'AI_FEATURE_ACCESS_REQUIRED',
        message: 'Activity AI review is not enabled for this account',
      };
    }
    return { ok: true };
  }

  /**
   * 加载活动教练分析输入，获取活动的相关数据来构建教练证据包
   * @param activityId
   * @param userId
   * @returns
   */
  async loadActivityForCoachAnalysis(
    activityId: number,
    userId: string,
  ): Promise<ActivityForCoachUnifiedInput> {
    const activity = await this.prisma.activity.findFirst({
      where: readyActivityWhere({ id: activityId, userId }),
      include: {
        laps: true,
        activityZones: true,
        trimp: true,
        epoc: true,
        vo2max: true,
        coggan: true,
        bikeScore: true,
        fitnessMetricsSnapshot: true,
        metricDistributions: {
          where: { metric: 'CADENCE' },
          select: {
            metric: true,
            unit: true,
            average: true,
            activeAverage: true,
            max: true,
          },
        },
        activitySources: {
          where: { isActive: true },
          orderBy: [{ isPrimary: 'desc' }, { lastImportedAt: 'desc' }],
          take: 2,
          select: { isPrimary: true, metadata: true },
        },
        strengthExercises: {
          orderBy: { orderIndex: 'asc' },
          include: { sets: { orderBy: { setIndex: 'asc' } } },
        },
      },
    });
    if (!activity) {
      throw new Error(`Activity not found for AI coach: ${activityId}`);
    }
    return {
      ...activity,
      ...(frozenSnapshotLoad(activity.fitnessMetricsSnapshot) ??
        (await this.loadReadout.getActualLoadForActivity(activity.id))),
    };
  }
  /**
   * 构建教练证据包
   * @param args
   * @returns
   */
  async buildCoachEvidenceBundle(args: {
    activityId: number;
    userId: string;
    lang: ReturnType<typeof resolveSupportedLocale>;
  }): Promise<{
    activity: ActivityForCoachUnifiedInput;
    unifiedInput: UnifiedActivityAnalysisInput;
    evidenceHash: string;
    evidenceSnapshot: {
      version: string;
      unifiedInput: UnifiedActivityAnalysisInput;
      lang: ReturnType<typeof resolveSupportedLocale>;
    };
  }> {
    // 先取 活动
    const activity = await this.loadActivityForCoachAnalysis(
      args.activityId,
      args.userId,
    );
    // 再取 用户配置
    const profile = await this.userService.getComposedUserProfile(
      args.userId,
      activity.sportType,
    );
    // 最后构建教练证据包（直接复用 Postgres 已查出的 metricDistributions / t_activity，零 DuckDB 读取）
    const unifiedInput = await buildUnifiedActivityAnalysisInput(
      activity,
      args.userId,
      profile,
      this.pmcService,
    );
    // 计算教练证据包哈希
    const evidenceHash = await hashActivityCoachDedupe({
      unifiedInput,
      lang: args.lang,
    });
    return {
      activity,
      unifiedInput,
      evidenceHash,
      evidenceSnapshot: {
        version: ACTIVITY_COACH_EVIDENCE_VERSION,
        unifiedInput,
        lang: args.lang,
      },
    };
  }

  private async findLatestAiReviewForActivity(args: {
    activityId: number;
    userId: string;
    language?: string;
  }) {
    return await this.prisma.activityAiReview.findFirst({
      where: {
        activityId: args.activityId,
        userId: args.userId,
        ...(args.language
          ? { language: resolveSupportedLocale(args.language) }
          : {}),
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async findReviewExcerpts(
    userId: string,
    activityIds: number[],
    lang: string,
  ) {
    if (!activityIds.length) return new Map<number, string>();
    const reviews = await this.prisma.activityAiReview.findMany({
      where: {
        userId,
        activityId: { in: activityIds },
        language: resolveSupportedLocale(lang),
        status: $Enums.ActivityAiReviewStatus.SUCCEEDED,
        promptVersion: ACTIVITY_AI_REVIEW_PROMPT_VERSION,
        evidenceVersion: ACTIVITY_COACH_EVIDENCE_VERSION,
      },
      orderBy: [{ activityId: 'asc' }, { updatedAt: 'desc' }, { id: 'asc' }],
      distinct: ['activityId'],
      select: { activityId: true, summary: true, verdict: true },
    });
    const excerpts = new Map<number, string>();
    for (const row of reviews) {
      const excerpt = (row.summary?.trim() || row.verdict?.trim())?.slice(
        0,
        480,
      );
      if (excerpt && activityReviewHasExpectedScript(excerpt, lang))
        excerpts.set(row.activityId, excerpt);
    }
    return excerpts;
  }

  private hasLiveManualLease(
    review: ActivityAiReview | null,
  ): review is ActivityAiReview & { lockedAt: Date; status: 'RUNNING' } {
    return (
      review?.trigger === 'MANUAL' &&
      review.status === 'RUNNING' &&
      review.lockedAt !== null &&
      Date.now() - review.lockedAt.getTime() <
        (this.config?.get<number>('activityAiReview.lockTimeoutMs') ??
          15 * 60_000)
    );
  }

  async beginManualReview(args: {
    activityId: number;
    userId: string;
    language?: string;
    metadata?: Record<string, unknown>;
    languageRepair?: LanguageRepair;
  }) {
    this.capabilities?.require('ai');
    const language = resolveSupportedLocale(args.language ?? 'zh');
    const identity = {
      activityId: args.activityId,
      userId: args.userId,
      language,
    };
    const existing = await this.findLatestAiReviewForActivity(identity);
    const persistedPrior =
      existing && !this.hasLiveManualLease(existing)
        ? readPersistedPriorSucceeded(existing)
        : null;
    // A platform-funded repair may replace only the mismatched snapshot that
    // was approved during the cache probe (including an expired repair lease
    // whose prior delivered record is preserved in metadata), never join a new
    // paid request.
    const repair = args.languageRepair;
    const repairEligibleSucceeded = Boolean(
      existing &&
      repair &&
      existing.id === repair.reviewId &&
      existing.status === 'SUCCEEDED' &&
      usesCurrentContract(existing) &&
      existing.evidenceHash === repair.evidenceHash &&
      !readStoredCoachMarkdown(existing.content, language),
    );
    const repairEligibleExpiredLease = Boolean(
      existing &&
      repair &&
      persistedPrior &&
      existing.id === repair.reviewId &&
      !this.hasLiveManualLease(existing) &&
      usesCurrentContractVersions(persistedPrior) &&
      persistedPrior.evidenceHash === repair.evidenceHash &&
      Boolean(readStoredCoachMarkdown(existing.content)) &&
      !readStoredCoachMarkdown(existing.content, language),
    );
    if (repair && !repairEligibleSucceeded && !repairEligibleExpiredLease) {
      throw new ConflictException('ACTIVITY_REVIEW_CHANGED');
    }
    const { evidenceSnapshot, evidenceHash } =
      await this.buildCoachEvidenceBundle({
        activityId: args.activityId,
        userId: args.userId,
        lang: language,
      });
    if (repair && evidenceHash !== repair.evidenceHash) {
      throw new ConflictException('ACTIVITY_REVIEW_CHANGED');
    }

    // Automatic jobs left by older versions have no consumer. Only another
    // live manual request for the same evidence may be joined.
    if (
      this.hasLiveManualLease(existing) &&
      existing.evidenceHash === evidenceHash &&
      usesCurrentContract(existing)
    ) {
      return {
        id: existing.id,
        status: existing.status,
        lockedAt: existing.lockedAt,
        joinOnly: true,
        priorSucceeded: undefined,
      };
    }

    // Keep successive lease identities distinct even within one millisecond.
    const now = new Date(
      Math.max(
        Date.now(),
        (existing?.lockedAt?.getTime() ?? 0) + 1,
        (existing?.updatedAt?.getTime() ?? 0) + 1,
      ),
    );
    const started = {
      status: $Enums.ActivityAiReviewStatus.RUNNING,
      attempts: 0,
      lockedAt: now,
      startedAt: now,
      updatedAt: now,
      finishedAt: null,
      failedAt: null,
    };

    const priorSucceeded =
      existing?.status === $Enums.ActivityAiReviewStatus.SUCCEEDED
        ? successfulReviewState(existing)
        : (persistedPrior ?? undefined);

    const metadataWithLease: Record<string, unknown> = {
      ...(args.metadata ?? {}),
      ...(priorSucceeded
        ? {
            [PRIOR_SUCCEEDED_META_KEY]: serializePriorSucceeded(priorSucceeded),
          }
        : {}),
    };

    const data = {
      ...started,
      trigger: $Enums.ActivityAiReviewTrigger.MANUAL,
      language,
      promptVersion: ACTIVITY_AI_REVIEW_PROMPT_VERSION,
      evidenceVersion: ACTIVITY_COACH_EVIDENCE_VERSION,
      evidenceHash,
      evidence: evidenceSnapshot as unknown as Prisma.InputJsonValue,
      metadata: metadataWithLease as unknown as Prisma.InputJsonValue,
      availableAt: new Date(),
      errorCode: null,
      errorMessage: null,
    };
    const select = { id: true, status: true, lockedAt: true };
    const replace = (row: ActivityAiReview) =>
      this.prisma.activityAiReview.update({
        where: {
          id: row.id,
          updatedAt: row.updatedAt,
          status: row.status,
          lockedAt: row.lockedAt,
          trigger: row.trigger,
          evidenceHash: row.evidenceHash,
          promptVersion: row.promptVersion,
          evidenceVersion: row.evidenceVersion,
        },
        data: {
          ...data,
          updatedAt:
            row.updatedAt >= now ? new Date(row.updatedAt.getTime() + 1) : now,
        },
        select,
      });
    try {
      const queued = existing
        ? await replace(existing)
        : await this.prisma.activityAiReview.create({
            data: { ...data, activityId: args.activityId, userId: args.userId },
            select,
          });
      return { ...queued, priorSucceeded, joinOnly: false };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        (error.code === 'P2002' || error.code === 'P2025')
      ) {
        if (repair) throw new ConflictException('ACTIVITY_REVIEW_CHANGED');
        const raced = await this.findLatestAiReviewForActivity(identity);
        if (
          this.hasLiveManualLease(raced) &&
          raced.evidenceHash === evidenceHash &&
          usesCurrentContract(raced)
        ) {
          return {
            id: raced.id,
            status: raced.status,
            lockedAt: raced.lockedAt,
            joinOnly: true,
            priorSucceeded: undefined,
          };
        }
      }
      throw error;
    }
  }

  /** Restore the last valid result or release an interrupted manual request. */
  async recoverInlineRunFailure(args: {
    reviewId: string;
    lockedAt: Date;
    priorSucceeded?: PriorSucceeded;
    error: unknown;
  }): Promise<void> {
    if (args.priorSucceeded) {
      await this.prisma.activityAiReview.updateMany({
        where: runningClaim(args.reviewId, args.lockedAt),
        data: restoreSuccess(args.priorSucceeded),
      });
      return;
    }
    const message =
      args.error instanceof Error
        ? args.error.message
        : String(args.error ?? 'Unknown error');
    await this.prisma.activityAiReview.updateMany({
      where: runningClaim(args.reviewId, args.lockedAt),
      data: {
        status: $Enums.ActivityAiReviewStatus.DEAD,
        lockedAt: null,
        failedAt: new Date(),
        errorCode: 'INLINE_RUN_FAILED',
        errorMessage: message.slice(0, 500),
      },
    });
  }

  /**
   * Check the manual claim and rebuild the evidence before generation.
   * Model execution deliberately lives in AiService so Activity remains the
   * owner of activity facts without depending on the AI orchestration module.
   */
  async prepareGeneration(
    reviewId: string,
    options: {
      lockedAt: Date;
      allowWithoutConsent?: boolean;
      priorSucceeded?: PriorSucceeded;
      languageRepair?: LanguageRepair;
    },
  ): Promise<PreparedActivityAiReview | SkippedActivityAiReview> {
    this.capabilities?.require('ai');
    const review = await this.prisma.activityAiReview.findUnique({
      where: { id: reviewId },
      select: {
        id: true,
        activityId: true,
        userId: true,
        trigger: true,
        language: true,
        status: true,
        lockedAt: true,
      },
    });
    if (!review) throw new Error(`Activity AI review not found: ${reviewId}`);
    if (
      review.status !== 'RUNNING' ||
      review.lockedAt?.getTime() !== options.lockedAt.getTime()
    )
      return lostClaim(review.activityId);
    const gate = await this.getGenerationGate({
      userId: review.userId,
      trigger: review.trigger,
      allowWithoutConsent: options.allowWithoutConsent,
    });

    if (gate.ok === false) {
      const skipped = await this.prisma.activityAiReview.updateMany({
        where: runningClaim(review.id, options.lockedAt),
        data: options.priorSucceeded
          ? restoreSuccess(options.priorSucceeded)
          : {
              status: $Enums.ActivityAiReviewStatus.SKIPPED,
              finishedAt: new Date(),
              failedAt: null,
              lockedAt: null,
              errorCode: gate.code,
              errorMessage: gate.message,
            },
      });
      if (!skipped.count) return lostClaim(review.activityId);
      return {
        outcome: 'SKIPPED' as const,
        activityId: review.activityId,
        code: gate.code,
      };
    }

    const lang = resolveSupportedLocale(review.language);
    const { unifiedInput, evidenceSnapshot, evidenceHash } =
      await this.buildCoachEvidenceBundle({
        activityId: review.activityId,
        userId: review.userId,
        lang,
      });

    // Evidence collection can outlive the lease. Avoid starting a stale model run.
    const current = await this.prisma.activityAiReview.findUnique({
      where: runningClaim(review.id, options.lockedAt),
      select: { id: true, evidenceHash: true },
    });
    if (!current) return lostClaim(review.activityId);
    const repair = options.languageRepair;
    if (
      repair &&
      (current.id !== repair.reviewId ||
        current.evidenceHash !== repair.evidenceHash ||
        evidenceHash !== repair.evidenceHash)
    ) {
      throw new ConflictException('ACTIVITY_REVIEW_CHANGED');
    }

    return {
      outcome: 'READY',
      review: {
        id: review.id,
        lockedAt: options.lockedAt,
        activityId: review.activityId,
        userId: review.userId,
        trigger: review.trigger,
      },
      lang,
      unifiedInput,
      evidenceSnapshot,
      evidenceHash,
    };
  }

  /** Persist a manually requested review and its aggregate usage atomically. */
  async persistGeneratedReview(args: {
    prepared: PreparedActivityAiReview;
    markdown: string;
    provider: string | null;
    model: string;
    operationId: string;
    usage: ParsedAiUsage;
  }) {
    const markdown = validateActivityReviewMarkdown(
      args.markdown,
      args.prepared.lang,
    );
    const {
      inputTokens,
      outputTokens,
      cachedInputTokens,
      uncachedInputTokens: billableInputTokens,
      weightedTokens,
    } = this.aiUsage.computeUsageMetrics(args.usage);
    const costMicroYuan = null;
    const now = new Date();

    const summary = markdownPlainSummary(markdown);
    const verdict = firstLineVerdict(markdown);
    const evidence = args.prepared
      .evidenceSnapshot as unknown as Prisma.InputJsonValue;

    const { id, lockedAt, activityId } = args.prepared.review;
    const currentRow = await this.prisma.activityAiReview.findUnique({
      where: { id },
      select: { metadata: true },
    });
    const cleanedMetadata = stripPriorSucceededMeta(currentRow?.metadata);
    const saved = await this.prisma.activityAiReview.updateMany({
      where: runningClaim(id, lockedAt),
      data: {
        status: $Enums.ActivityAiReviewStatus.SUCCEEDED,
        evidence,
        evidenceHash: args.prepared.evidenceHash,
        content: markdown,
        verdict,
        summary,
        metadata: cleanedMetadata,
        provider: args.provider,
        model: args.model,
        inputTokens,
        outputTokens,
        cachedInputTokens,
        billableInputTokens,
        weightedTokens,
        costMicroYuan,
        finishedAt: now,
        generatedAt: now,
        failedAt: null,
        lockedAt: null,
        errorCode: null,
        errorMessage: null,
      },
    });
    if (!saved.count) return lostClaim(activityId);

    return {
      outcome: 'SUCCEEDED' as const,
      activityId,
      reviewId: id,
      markdown,
      weightedTokens,
    };
  }

  /** Persist the recoverable result, then record its single upstream usage event. */
  async persistCoachMarkdownFromAnalysis(args: {
    activityId: number;
    userId: string;
    operationId: string;
    lang: string;
    markdown: string;
    provider: string;
    model: string;
    purpose: AiModelPurpose;
    unifiedInput: UnifiedActivityAnalysisInput;
    evidenceHash: string;
    usage: ParsedAiUsage;
  }) {
    if (!args.markdown?.trim()) return;
    const trimmed = validateActivityReviewMarkdown(args.markdown, args.lang);

    const {
      inputTokens,
      outputTokens,
      cachedInputTokens,
      uncachedInputTokens: billableInputTokens,
      weightedTokens,
    } = this.aiUsage.computeUsageMetrics(args.usage);
    const costMicroYuan = null;
    const now = new Date();
    const evidenceSnapshot = {
      version: ACTIVITY_COACH_EVIDENCE_VERSION,
      unifiedInput: args.unifiedInput,
      lang: args.lang,
    };
    const summary = markdownPlainSummary(trimmed);
    const verdict = firstLineVerdict(trimmed);

    const existing = await this.findLatestAiReviewForActivity({
      activityId: args.activityId,
      userId: args.userId,
      language: args.lang,
    });

    const rowData = {
      status: $Enums.ActivityAiReviewStatus.SUCCEEDED,
      language: args.lang,
      promptVersion: ACTIVITY_AI_REVIEW_PROMPT_VERSION,
      evidenceVersion: ACTIVITY_COACH_EVIDENCE_VERSION,
      evidenceHash: args.evidenceHash,
      evidence: evidenceSnapshot as unknown as Prisma.InputJsonValue,
      content: trimmed,
      verdict,
      summary,
      provider: args.provider,
      model: args.model,
      inputTokens,
      outputTokens,
      cachedInputTokens,
      billableInputTokens,
      weightedTokens,
      costMicroYuan,
      finishedAt: now,
      generatedAt: now,
      failedAt: null,
      errorCode: null,
      errorMessage: null,
      trigger: $Enums.ActivityAiReviewTrigger.MANUAL,
    };

    const persisted = await this.prisma.$transaction(async (tx) => {
      if (existing) {
        return await tx.activityAiReview.update({
          where: { id: existing.id },
          data: rowData,
          select: { id: true },
        });
      }
      return await tx.activityAiReview.create({
        data: {
          activityId: args.activityId,
          userId: args.userId,
          ...rowData,
        },
        select: { id: true },
      });
    });
    try {
      await this.aiUsage.recordUsageEvent({
        userId: args.userId,
        operationId: args.operationId,
        callKey: `${args.operationId}:activity-analysis:0`,
        kind: $Enums.AiUsageKind.ACTIVITY_ANALYSIS,
        provider: args.provider,
        model: args.model,
        purpose: args.purpose,
        usage: args.usage,
        entityId: String(args.activityId),
        now,
      });
    } catch (error) {
      this.logger.error(
        `[Activity AI] usage 落库失败 operationId=${args.operationId} reviewId=${persisted.id}: ${String(error)}`,
      );
    }
    return persisted;
  }
  /**
   * 获取活动AI分析复盘
   * @param args
   * @returns
   */
  async getAiReviewForActivityHash(args: {
    userId: string;
    activityHashId: string;
    language?: string;
  }) {
    const activity = await this.prisma.activity.findFirst({
      where: readyActivityWhere({
        hashId: args.activityHashId,
        userId: args.userId,
      }),
      select: { id: true },
    });
    if (!activity) {
      return { found: false as const, reason: 'ACTIVITY_NOT_FOUND' as const };
    }

    const language = resolveSupportedLocale(args.language);
    const row = await this.findLatestAiReviewForActivity({
      activityId: activity.id,
      userId: args.userId,
      language,
    });

    const currentContract = row !== null && usesCurrentContract(row);
    const succeeded = row?.status === $Enums.ActivityAiReviewStatus.SUCCEEDED;
    const liveLease = this.hasLiveManualLease(row);
    const expiredPrior =
      !succeeded && !liveLease ? readPersistedPriorSucceeded(row) : null;
    const expiredPriorCurrent =
      expiredPrior !== null && usesCurrentContractVersions(expiredPrior);
    const storedContent = row?.content ?? null;
    const markdown =
      currentContract && succeeded
        ? readStoredCoachMarkdown(storedContent, language)
        : expiredPriorCurrent
          ? readStoredCoachMarkdown(storedContent, language)
          : null;
    // Older clients auto-start on DEAD and poll unfinished states indefinitely.
    // Only a live manual request has a producer now that the worker is gone.
    const usable =
      (currentContract && (Boolean(markdown) || liveLease)) ||
      (expiredPriorCurrent && Boolean(markdown));
    const needsLanguageRepair =
      (currentContract && succeeded && !markdown) ||
      (expiredPriorCurrent &&
        Boolean(readStoredCoachMarkdown(storedContent)) &&
        !markdown);
    const status = usable
      ? liveLease
        ? row.status
        : $Enums.ActivityAiReviewStatus.SUCCEEDED
      : $Enums.ActivityAiReviewStatus.SKIPPED;
    const effectiveEvidenceHash =
      currentContract && (succeeded || liveLease)
        ? row.evidenceHash
        : expiredPriorCurrent
          ? expiredPrior.evidenceHash
          : null;

    return {
      found: true as const,
      activityId: activity.id,
      reviewId: row?.id ?? null,
      status,
      needsLanguageRepair,
      markdown,
      summary: usable ? (row?.summary ?? null) : null,
      verdict: usable ? (row?.verdict ?? null) : null,
      evidenceHash:
        usable || needsLanguageRepair ? effectiveEvidenceHash : null,
      updatedAt: usable && row?.updatedAt ? row.updatedAt.toISOString() : null,
    };
  }

  /** Replace the dedicated Demo account's pre-reviewed, non-model snapshots. */
  async replacePublicDemoReviews(args: {
    userId: string;
  }): Promise<{ reviewCount: number; liveAnalysisHashId: string | null }> {
    const activities = await this.prisma.activity.findMany({
      where: readyActivityWhere({ userId: args.userId }),
      orderBy: { startTime: 'asc' },
      select: {
        id: true,
        hashId: true,
        activityName: true,
        sportType: true,
        startTime: true,
        timerTime: true,
        elapsedTime: true,
        distance: true,
        avgHeartRate: true,
        maxHeartRate: true,
        avgPower: true,
      },
    });
    const loadByActivity = await this.loadReadout.batchGetActualLoad(
      activities.map((activity) => activity.id),
    );
    const sportNames: Record<string, { zh: string; en: string }> = {
      RUN: { zh: '跑步', en: 'run' },
      SWIM: { zh: '游泳', en: 'swim' },
      CYCLING: { zh: '骑行', en: 'ride' },
      STRETCHING: { zh: '拉伸', en: 'mobility session' },
      STRENGTH: { zh: '力量训练', en: 'strength session' },
      UNKNOWN: { zh: '训练', en: 'workout' },
    };
    // Keep the newest activity uncached for an explicit Demo analysis request.
    const liveAnalysisActivity = activities.at(-1) ?? null;
    const rows = activities.slice(0, -1).flatMap((activity) => {
      const load = loadByActivity.get(activity.id);
      const durationSeconds =
        Number(activity.timerTime) || Number(activity.elapsedTime) || 0;
      const durationMinutes = Math.max(1, Math.round(durationSeconds / 60));
      const distanceKm = Number(activity.distance)
        ? (Number(activity.distance) / 1_000).toFixed(2)
        : null;
      const sport =
        sportNames[String(activity.sportType ?? 'UNKNOWN')] ??
        sportNames.UNKNOWN;
      const actualLoad = Number(load?.actualLoad ?? 0).toFixed(1);
      const loadSource = load?.actualLoadSource ?? 'HEART_RATE';
      const zh = [
        '### 训练结论',
        `这次${sport.zh}完成记录完整，实际负荷为 **${actualLoad}**（${loadSource}）。`,
        '',
        `- 时长：${durationMinutes} 分钟${distanceKm ? `；距离：${distanceKm} 公里` : ''}`,
        `- 心率：平均 ${Math.round(Number(activity.avgHeartRate) || 0)} bpm，最高 ${Math.round(Number(activity.maxHeartRate) || 0)} bpm`,
        ...(Number(activity.avgPower)
          ? [`- 平均功率：${Math.round(Number(activity.avgPower))} W`]
          : []),
        '',
        '这次训练已经计入当前周期负荷。按原计划安排恢复即可，不需要为了补数字额外加练。',
      ].join('\n');
      const en = [
        '### Training verdict',
        `This ${sport.en} has a complete activity record and produced an actual load of **${actualLoad}** (${loadSource}).`,
        '',
        `- Duration: ${durationMinutes} min${distanceKm ? `; distance: ${distanceKm} km` : ''}`,
        `- Heart rate: ${Math.round(Number(activity.avgHeartRate) || 0)} bpm average, ${Math.round(Number(activity.maxHeartRate) || 0)} bpm maximum`,
        ...(Number(activity.avgPower)
          ? [`- Average power: ${Math.round(Number(activity.avgPower))} W`]
          : []),
        '',
        'The session is already included in the current cycle load. Follow the planned recovery and do not add work merely to increase the numbers.',
      ].join('\n');
      const generatedAt = new Date(
        (activity.startTime?.getTime() ?? Date.now()) +
          Math.max(durationSeconds, 60) * 1_000,
      );
      const content = {
        format: ACTIVITY_COACH_MARKDOWN_FORMAT,
        byLang: { zh, en },
      } as Prisma.InputJsonValue;
      return (['zh', 'en'] as const).map((language) => ({
        activityId: activity.id,
        userId: args.userId,
        status: $Enums.ActivityAiReviewStatus.SUCCEEDED,
        trigger: $Enums.ActivityAiReviewTrigger.IMPORT,
        language,
        promptVersion: ACTIVITY_AI_REVIEW_PROMPT_VERSION,
        evidenceVersion: ACTIVITY_COACH_EVIDENCE_VERSION,
        evidenceHash: `public-demo:${activity.hashId}:${language}:v1`,
        evidence: {
          version: ACTIVITY_COACH_EVIDENCE_VERSION,
          curated: true,
          actualLoad: load?.actualLoad ?? null,
          actualLoadSource: load?.actualLoadSource ?? null,
        } as Prisma.InputJsonValue,
        content,
        verdict: publicRuntimeText(language, 'reviewDemoVerdict'),
        summary: publicRuntimeText(language, 'reviewDemoSummary', {
          load: actualLoad,
        }),
        provider: 'public-demo',
        model: 'curated-v1',
        attempts: 1,
        availableAt: generatedAt,
        startedAt: generatedAt,
        finishedAt: generatedAt,
        generatedAt,
        metadata: {
          publicDemo: true,
          activityTitle: activity.activityName,
        } as Prisma.InputJsonValue,
      }));
    });

    await this.prisma.$transaction(async (tx) => {
      await tx.activityAiReview.deleteMany({ where: { userId: args.userId } });
      if (rows.length > 0) {
        await tx.activityAiReview.createMany({ data: rows });
      }
    });
    return {
      reviewCount: rows.length,
      liveAnalysisHashId: liveAnalysisActivity?.hashId ?? null,
    };
  }
}
