import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { I18nService } from 'nestjs-i18n';
import { PrismaService } from '@/prisma/prisma.service';
import {
  reportServerErrorSafely,
  SERVER_ERROR_REPORTER,
  type ServerErrorReporterPort,
} from '@/observability/server-error-reporter.port';
import { lockFitnessUser } from '@/prisma/fitness-write-lock';
import { ImportingJobService } from './importing-job.service';
import { importErrorId, importReportError } from './import-log-id';
import {
  ChronologicalActivityReplayService,
  FitnessEvidenceRevisionDriftError,
} from '@/analyze/chronological-activity-replay.service';
import {
  DEFAULT_POST_PROCESS_MAX_WAIT_MS,
  DEFAULT_POST_PROCESS_QUIET_MS,
  MAX_EVIDENCE_DRIFT_DEFERRALS,
  postProcessCoalescingSql,
  postProcessWindowMs,
} from './post-process-coalescing';
import {
  IMPORT_BATCH_SETTLED_EVENT,
  type ImportBatchSettled,
} from './importing.events';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { NotificationDomainService } from '@/notification/notification-domain.service';
import { UserService } from '@/api/user/user.service';
import { UserQueryService } from '@/api/user/user-query.service';
import { ThirdPartyAutoExportOrchestratorService } from '@/workers/third-party-auto-export-orchestrator.service';
import {
  startWorkerPolling,
  WorkerDrainProgress,
} from '@/workers/worker-drain-progress';
import { Prisma, SportType, type ImportPipelineStage } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { emitAthleteStateReassessRequested } from '@/athlete-state/athlete-state.events';
import {
  PLAN_WORKOUTS_CHANGED_EVENT,
  PlanWorkoutsChangedEvent,
} from '@/api/plan/events/plan.events';
import { retractInferredLinksForFailedActivities } from '@/api/plan/persistence/plan-activity-link.repository';
import { resolveActivityCalendarDayStr } from '@/api/plan/plan-link-calendar.util';
import {
  IMPORT_COMPLETION_PRESENTER,
  type ImportCompletionPresenter,
} from './import-completion-presenter.port';
import {
  IMPORT_ACTIVITY_START_IN_FUTURE,
  MAX_FUTURE_ACTIVITY_START_MS,
} from './import-item-job.types';

const IMPORT_BATCH_RECOVERY_INTERVAL_MS = 5 * 60_000;

// Require the full set under the batch lock. An unknown skip reason, an
// already published activity or a different source still deserves a summary.
const ONLY_AUTHORIZATION_SKIPS = Prisma.sql`
  b.total_count > 0 AND b.skipped_count = b.total_count
  AND b.success_count = 0 AND b.failed_count = 0
  AND (
    SELECT COUNT(*) = b.total_count AND BOOL_AND(
      i.user_id = b.user_id AND i.source_kind = b.source_kind
      AND i.status = 'SKIPPED' AND i.activity_id IS NULL
      AND i.outcome IS NOT DISTINCT FROM 'AUTHORIZATION_CHANGED'
    )
    FROM t_import_item_job i WHERE i.batch_job_id = b.id
  )
`;

const DEAD_BATCH_NOTICE_MISSING = Prisma.sql`
(
          b.notification_sent_at IS NULL
          OR (EXISTS (
            SELECT 1 FROM t_notification n
            WHERE n.user_id = j.user_id AND n.dedupe_key = 'import-batch:' || b.id
              AND n.cancelled_at IS NULL
              AND (
                n.kind = 'IMPORT_BATCH_COMPLETED'
                OR (n.kind = 'IMPORT_BATCH_PARTIAL_FAILED'
                  AND n.data->>'postProcessingFailed' IS DISTINCT FROM 'true')
              )
          ) AND NOT (
            b.request_context->'authorizationSkipNoticeHandled' IS NOT DISTINCT FROM 'true'::jsonb
            AND ${ONLY_AUTHORIZATION_SKIPS}
          ))
        )
`;

function jsonRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

const SPORT_TYPE_VALUES = new Set<string>(Object.values(SportType));

function asSportTypes(value: unknown): SportType[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is SportType =>
      typeof item === 'string' && SPORT_TYPE_VALUES.has(item),
  );
}

function backoffMs(attempts: number) {
  // 后处理失败通常是外部依赖或瞬时数据库问题，退避重试避免持续打满队列。
  const base = 60_000;
  const max = 60 * 60_000;
  const pow = Math.min(10, Math.max(0, attempts));
  return Math.min(max, base * Math.pow(2, pow));
}

function countField(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function replayCheckpointEffectiveFrom(value: unknown): Date | null {
  const raw = jsonRecord(value).nextEffectiveFrom;
  if (typeof raw !== 'string') return null;
  const parsed = new Date(raw);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

function replayCheckpointAfterActivityId(value: unknown): number | undefined {
  const raw = jsonRecord(value).afterActivityId;
  return typeof raw === 'number' && Number.isSafeInteger(raw) ? raw : undefined;
}

function checkpointInstant(value: unknown, key: string): Date | null {
  const raw = jsonRecord(value)[key];
  if (typeof raw !== 'string') return null;
  const parsed = new Date(raw);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

/** 本任务自己的分页或未冲掉的 PMC 窗口必须接着跑，不能当成已被兄弟任务覆盖。 */
function hasOwnReplayCursor(value: unknown) {
  const record = jsonRecord(value);
  return (
    typeof record.nextEffectiveFrom === 'string' ||
    typeof record.pendingPmcRecomputeFrom === 'string' ||
    typeof record.pendingPmcRecomputeTo === 'string'
  );
}

/**
 * 兄弟任务写入的水位：一次已完成的顺序重放覆盖了
 * [replaySatisfiedFrom, replaySatisfiedThrough]。
 */
function replayWindowCovered(args: {
  checkpoint: unknown;
  effectiveFrom: Date | null;
  effectiveTo: Date | null;
}) {
  if (hasOwnReplayCursor(args.checkpoint)) return false;
  const from = checkpointInstant(args.checkpoint, 'replaySatisfiedFrom');
  const through = checkpointInstant(args.checkpoint, 'replaySatisfiedThrough');
  if (!from || !through || !args.effectiveFrom || !args.effectiveTo)
    return false;
  return (
    from.getTime() <= args.effectiveFrom.getTime() &&
    args.effectiveTo.getTime() <= through.getTime()
  );
}

// Prisma binds Dates as timestamptz; queue columns store UTC without a timezone.
const POST_PROCESS_NOW_SQL = "($1::timestamptz AT TIME ZONE 'UTC')";
const POST_PROCESS_LEASE_EXPIRED_ERROR =
  'Post-process lease expired after reaching maximum attempts';

function postProcessClaimableSql(alias: string) {
  return `(
    (
      ${alias}.status IN ('PENDING','FAILED')
      AND ${alias}.available_at <= ${POST_PROCESS_NOW_SQL}
      AND ${alias}.attempts < $7
    )
    OR (
      ${alias}.status = 'RUNNING'
      AND (${alias}.lease_expires_at IS NULL OR ${alias}.lease_expires_at <= ${POST_PROCESS_NOW_SQL})
      AND ${alias}.attempts + 1 < $7
      AND NOT EXISTS (
        SELECT 1
        FROM t_activity_analysis_lease lease
        WHERE lease.source_job_type = 'USER_POST_PROCESS'
          AND lease.source_job_id = ${alias}.id
          AND lease.lease_expires_at > ${POST_PROCESS_NOW_SQL}
      )
    )
  )`;
}

function postProcessBatchReadySql(batchIdSql: string) {
  return `EXISTS (
    SELECT 1 FROM t_import_batch_job b
    WHERE b.id = ${batchIdSql}
      AND (SELECT COUNT(*) FROM t_import_item_job i WHERE i.batch_job_id = b.id) >= b.total_count
      AND NOT EXISTS (
        SELECT 1 FROM t_import_item_job i
        WHERE i.batch_job_id = b.id AND i.status NOT IN ('DONE','SKIPPED','DEAD')
      )
  )`;
}

const TERMINAL_IMPORT_ITEM_STATUSES = ['DONE', 'SKIPPED', 'DEAD'] as const;

type ReadySiblingPostProcessJob = {
  id: string;
  batchJobId: string;
  recomputeFrom: Date | null;
  recomputeTo: Date | null;
  replayCheckpoint: unknown;
  batchJob: {
    totalCount: number;
    _count: { items: number };
    items: Array<{ id: string }>;
  } | null;
};

type ThirdPartyExportOutcome = {
  failedProviders: string[];
  failedCount: number;
};

type ImportPostProcessPolicy = {
  suppressAthleteStateReassessment: boolean;
  suppressThirdPartyExport: boolean;
};

/**
 * 维护/补数据批次仍需重算指标与 PMC，但不得再次触发面向用户的 AI 与外部回写。
 * 只有显式 true 才关闭副作用，普通导入保持既有行为。
 */
export function importPostProcessPolicy(
  requestContext: unknown,
): ImportPostProcessPolicy {
  const context = jsonRecord(requestContext);
  return {
    suppressAthleteStateReassessment:
      context.suppressAthleteStateReassessment === true,
    suppressThirdPartyExport: context.suppressThirdPartyExport === true,
  };
}

function thirdPartyExportFailureCount(result: unknown) {
  const data = jsonRecord(result);
  const declared = countField(data.failedCount);
  const rows = Array.isArray(data.results) ? data.results : [];
  const rowFailures = rows.filter(
    (row) => String(jsonRecord(row).status ?? '') === 'FAILED',
  ).length;
  return Math.max(declared, rowFailures);
}

@Injectable()
export class UserPostProcessWorkerService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(UserPostProcessWorkerService.name);
  private timer: NodeJS.Timeout | null = null;
  private stopping = false;
  private activeDrain: Promise<void> | null = null;
  private nextBatchRecoveryAt = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly chronologicalReplay: ChronologicalActivityReplayService,
    private readonly events: EventEmitter2,
    private readonly notificationDomain: NotificationDomainService,
    private readonly thirdPartyAutoExports: ThirdPartyAutoExportOrchestratorService,
    private readonly i18n: I18nService,
    private readonly userService: UserService,
    private readonly importJobs: ImportingJobService,
    private readonly usersQuery: UserQueryService,
    @Optional()
    @Inject(IMPORT_COMPLETION_PRESENTER)
    private readonly importCompletionPresenter?: ImportCompletionPresenter,
    @Optional()
    @Inject(SERVER_ERROR_REPORTER)
    private readonly errorReporter?: ServerErrorReporterPort,
  ) {}

  private async notificationLocale(userId: string) {
    return (
      (await this.userService?.getPreferredLocale(userId).catch(() => null)) ??
      'en'
    );
  }

  private translateNotification(
    lang: string,
    key: string,
    fallback: string,
    args?: Record<string, string | number>,
  ) {
    const translated = this.i18n?.t(key, { lang, args });
    return typeof translated === 'string' &&
      translated.trim() &&
      translated !== key
      ? translated
      : fallback.replace(/\{(\w+)\}/g, (_, name: string) =>
          args?.[name] == null ? `{${name}}` : String(args[name]),
        );
  }

  private enabled() {
    return (
      this.configService.get<boolean>('userPostProcessWorker.enabled') ?? true
    );
  }

  onModuleInit() {
    if (this.timer || !this.enabled()) return;
    this.stopping = false;
    const pollMs =
      this.configService.get<number>('userPostProcessWorker.pollMs') ?? 1000;
    this.timer = startWorkerPolling(this.logger, pollMs, () => this.drain());
  }

  async onModuleDestroy() {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    // The poller reports failures. Keep the database available until all jobs settle.
    await this.activeDrain?.catch(() => undefined);
  }

  private logImportPipelineEvent(args: {
    batchJobId?: string | null;
    postProcessJobId?: string | null;
    userId?: string | null;
    stage: ImportPipelineStage;
    message: string;
    data?: Record<string, unknown>;
    level?: 'INFO' | 'WARN' | 'ERROR';
  }) {
    const ctx = [
      `stage=${args.stage}`,
      args.batchJobId ? `batch=${args.batchJobId}` : null,
      args.postProcessJobId ? `postProcess=${args.postProcessJobId}` : null,
      args.userId ? `user=${args.userId}` : null,
    ]
      .filter(Boolean)
      .join(' ');
    const dataSuffix =
      args.data != null && Object.keys(args.data).length > 0
        ? ` data=${JSON.stringify(args.data)}`
        : '';
    const line = `[用户后处理] ${ctx} ${args.message}${dataSuffix}`;
    switch (args.level ?? 'INFO') {
      case 'ERROR':
        this.logger.error(line);
        break;
      case 'WARN':
        this.logger.warn(line);
        break;
      default:
        this.logger.log(line);
    }
  }

  private maxAttempts() {
    const configured =
      this.configService?.get?.<number>('userPostProcessWorker.maxAttempts') ??
      6;
    return Math.max(1, Math.floor(configured) || 6);
  }

  /**
   * Transitions expired RUNNING jobs whose crashed lease exhausts maxAttempts
   * to DEAD and finalizes their batches/activities with the same transaction
   * semantics as recordClaimedJobFailure.
   */
  private async reapExhaustedExpiredLeases(now: Date, maxAttempts: number) {
    const expired = await this.prisma.$queryRaw<
      Array<{ id: string; userId: string; batchJobId: string }>
    >`
      SELECT j.id, j.user_id AS "userId", j.batch_job_id AS "batchJobId"
      FROM t_user_post_process_job j
      WHERE j.status = 'RUNNING'
        AND (j.lease_expires_at IS NULL OR j.lease_expires_at <= (${now}::timestamptz AT TIME ZONE 'UTC'))
        AND j.attempts + 1 >= ${maxAttempts}
        AND NOT EXISTS (
          SELECT 1
          FROM t_activity_analysis_lease lease
          WHERE lease.source_job_type = 'USER_POST_PROCESS'
            AND lease.source_job_id = j.id
            AND lease.lease_expires_at > (${now}::timestamptz AT TIME ZONE 'UTC')
        )
      ORDER BY j.lease_expires_at ASC NULLS FIRST, j.id ASC
      LIMIT 50
    `;
    for (const candidate of expired) {
      if (this.stopping) return;
      try {
        const lang = await this.notificationLocale(candidate.userId);
        const finalized = await this.prisma.$transaction(async (tx) => {
          await lockFitnessUser(tx, candidate.userId);
          await this.importJobs.lockBatch(candidate.batchJobId, tx);
          const [deadRow] = await tx.$queryRaw<Array<{ attempts: number }>>`
            UPDATE t_user_post_process_job
            SET status = 'DEAD',
                attempts = attempts + 1,
                last_error = ${POST_PROCESS_LEASE_EXPIRED_ERROR},
                lock_token = NULL,
                lease_expires_at = NULL,
                completed_at = (${now}::timestamptz AT TIME ZONE 'UTC'),
                updated_at = (${now}::timestamptz AT TIME ZONE 'UTC')
            WHERE id = ${candidate.id}
              AND user_id = ${candidate.userId}
              AND status = 'RUNNING'
              AND (lease_expires_at IS NULL OR lease_expires_at <= (${now}::timestamptz AT TIME ZONE 'UTC'))
              AND attempts + 1 >= ${maxAttempts}
              AND NOT EXISTS (
                SELECT 1
                FROM t_activity_analysis_lease lease
                WHERE lease.source_job_type = 'USER_POST_PROCESS'
                  AND lease.source_job_id = t_user_post_process_job.id
                  AND lease.lease_expires_at > (${now}::timestamptz AT TIME ZONE 'UTC')
              )
            RETURNING attempts
          `;
          if (!deadRow) return null;
          await tx.$executeRaw`
            DELETE FROM t_activity_analysis_lease
            WHERE source_job_type = 'USER_POST_PROCESS'
              AND source_job_id = ${candidate.id}
              AND lease_expires_at <= (${now}::timestamptz AT TIME ZONE 'UTC')
          `;
          const deadReconcile = await this.finalizeDeadBatch(
            { batchJobId: candidate.batchJobId, userId: candidate.userId },
            lang,
            now,
            tx,
          );
          return { attempts: deadRow.attempts, deadReconcile };
        });
        if (!finalized) continue;
        if (
          finalized.deadReconcile.workoutIds.length > 0 ||
          finalized.deadReconcile.days.length > 0
        ) {
          await this.events
            ?.emitAsync(
              PLAN_WORKOUTS_CHANGED_EVENT,
              new PlanWorkoutsChangedEvent(
                candidate.userId,
                'post_process_failed',
                finalized.deadReconcile.workoutIds,
                null,
                undefined,
                finalized.deadReconcile.days,
              ),
            )
            .catch(() => undefined);
        }
        reportServerErrorSafely(
          this.errorReporter,
          importReportError(POST_PROCESS_LEASE_EXPIRED_ERROR),
          {
            source: 'worker_dead',
            workerName: 'user-post-process',
            userId: candidate.userId,
            jobId: candidate.id,
            attempts: finalized.attempts,
            maxAttempts,
          },
        );
        this.logImportPipelineEvent({
          batchJobId: candidate.batchJobId,
          postProcessJobId: candidate.id,
          userId: candidate.userId,
          stage: 'FAILED',
          message: 'Post-process lease expired after reaching maximum attempts',
          data: {
            attempts: finalized.attempts,
            maxAttempts,
          },
          level: 'ERROR',
        });
      } catch (error) {
        this.logger.error(
          `Failed to reap expired post-process job job=${candidate.id} batch=${candidate.batchJobId} errorId=${importErrorId(error)}`,
        );
      }
    }
  }

  private async claimBatch(batchSize: number, now = new Date()) {
    // 同一用户同时只领一条。已有未过期 RUNNING 时整户跳过；多条可领时只锁最早的一条。
    // 两个副本会抢这同一行，SKIP LOCKED 不会把该用户的另一条也标成 RUNNING。
    // 其它用户的最早一条仍可在同一批里并行领取。过期 RUNNING 接管时原子递增 attempts。
    const maxAttempts = this.maxAttempts();
    await this.reapExhaustedExpiredLeases(now, maxAttempts);
    const lockToken = randomUUID();
    const leaseExpiresAt = new Date(now.getTime() + this.leaseMs());
    const quietCutoff = new Date(now.getTime() - this.quietMs());
    const maxWaitCutoff = new Date(
      now.getTime() -
        postProcessWindowMs(
          this.configService.get<number>(
            'userPostProcessWorker.coalesceMaxWaitMs',
          ),
          DEFAULT_POST_PROCESS_MAX_WAIT_MS,
        ),
    );
    const rows = await this.prisma.$queryRawUnsafe<
      Array<{
        id: string;
        user_id: string;
        batch_job_id: string;
        lock_token: string;
      }>
    >(
      `
      WITH picked AS (
        SELECT j.id
        FROM t_user_post_process_job j
        WHERE ${postProcessClaimableSql('j')}
          AND ${postProcessBatchReadySql('j.batch_job_id')}
          AND ${postProcessCoalescingSql('j')}
          AND NOT EXISTS (
            SELECT 1
            FROM t_user_post_process_job running
            WHERE running.user_id = j.user_id
              AND running.id <> j.id
              AND running.status = 'RUNNING'
              AND running.lease_expires_at IS NOT NULL
              AND running.lease_expires_at > ${POST_PROCESS_NOW_SQL}
          )
          AND NOT EXISTS (
            SELECT 1
            FROM t_user_post_process_job earlier
            WHERE earlier.user_id = j.user_id
              AND earlier.id <> j.id
              AND ${postProcessClaimableSql('earlier')}
              AND ${postProcessBatchReadySql('earlier.batch_job_id')}
              AND ${postProcessCoalescingSql('earlier')}
              AND (
                earlier.created_at < j.created_at
                OR (earlier.created_at = j.created_at AND earlier.id < j.id)
              )
          )
        ORDER BY j.created_at ASC, j.id ASC
        LIMIT $2
        FOR UPDATE SKIP LOCKED
      )
      UPDATE t_user_post_process_job j
      SET status='RUNNING',
          attempts=CASE WHEN j.status = 'RUNNING' THEN j.attempts + 1 ELSE j.attempts END,
          started_at=COALESCE(j.started_at, ${POST_PROCESS_NOW_SQL}),
          lock_token=$3,
          lease_expires_at=($4::timestamptz AT TIME ZONE 'UTC'),
          updated_at=${POST_PROCESS_NOW_SQL}
      FROM picked
      WHERE j.id = picked.id
      RETURNING j.id, j.user_id, j.batch_job_id, j.lock_token;
      `,
      now,
      batchSize,
      lockToken,
      leaseExpiresAt,
      quietCutoff,
      maxWaitCutoff,
      maxAttempts,
    );

    return rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      batchJobId: row.batch_job_id,
      lockToken: row.lock_token,
    }));
  }

  private quietMs() {
    return postProcessWindowMs(
      this.configService.get<number>('userPostProcessWorker.coalesceQuietMs'),
      DEFAULT_POST_PROCESS_QUIET_MS,
    );
  }

  private leaseMs() {
    const configured =
      this.configService.get<number>('userPostProcessWorker.leaseMs') ??
      15 * 60_000;
    return Math.max(60_000, configured);
  }

  private async renewLease(job: { id: string; lockToken?: string }) {
    if (!job.lockToken) return;
    const result = await this.importJobs.postProcessJobs().updateMany({
      where: {
        id: job.id,
        status: 'RUNNING',
        lockToken: job.lockToken,
      },
      data: { leaseExpiresAt: new Date(Date.now() + this.leaseMs()) },
    });
    if (result.count !== 1) {
      this.logger.warn(`[用户后处理] 租约续期失败，job=${job.id}`);
    }
  }

  private publishSettlement(event: ImportBatchSettled) {
    try {
      this.events.emit(IMPORT_BATCH_SETTLED_EVENT, event);
    } catch {
      // A deployment listener cannot change a committed job's outcome.
    }
  }

  private async completeClaimedJob(
    job: { id: string; batchJobId: string; userId: string; lockToken?: string },
    batchStatus: 'COMPLETED' | 'PARTIAL_FAILED' | 'FAILED',
    exportOutcome?: ThirdPartyExportOutcome,
  ) {
    const lang = await this.notificationLocale(job.userId);
    const data = {
      status: 'COMPLETED' as const,
      completedAt: new Date(),
      lastError: null,
      lockToken: null,
      leaseExpiresAt: null,
    };
    await this.prisma.$transaction(async (tx) => {
      await this.importJobs.lockBatch(job.batchJobId, tx);
      if (!job.lockToken) {
        await this.importJobs.postProcessJobs(tx).update({
          where: { id: job.id },
          data,
        });
      } else {
        const result = await this.importJobs.postProcessJobs(tx).updateMany({
          where: {
            id: job.id,
            status: 'RUNNING',
            lockToken: job.lockToken,
            leaseExpiresAt: { gt: new Date() },
          },
          data,
        });
        if (result.count !== 1) {
          throw new Error(`User post-process lease lost: ${job.id}`);
        }
      }
      await this.importJobs.batchJobs(tx).update({
        where: { id: job.batchJobId },
        data: { status: batchStatus },
      });
      await this.sendBatchNotification({ ...job, lang, exportOutcome }, tx);
    });
  }

  private async deferEvidenceDrift(job: {
    id: string;
    userId: string;
    lockToken?: string;
  }): Promise<boolean> {
    const jobs = this.importJobs.postProcessJobs();
    const current = await jobs.findFirst({
      where: {
        id: job.id,
        userId: job.userId,
        status: 'RUNNING',
        ...(job.lockToken ? { lockToken: job.lockToken } : {}),
      },
      select: { replayCheckpoint: true },
    });
    if (!current) return false;
    const checkpoint = jsonRecord(current.replayCheckpoint);
    const deferrals = countField(checkpoint.evidenceDriftDeferrals);
    if (deferrals >= MAX_EVIDENCE_DRIFT_DEFERRALS) return false;
    const result = await jobs.updateMany({
      where: {
        id: job.id,
        userId: job.userId,
        status: 'RUNNING',
        ...(job.lockToken ? { lockToken: job.lockToken } : {}),
      },
      data: {
        status: 'PENDING',
        availableAt: new Date(Date.now() + Math.max(1_000, this.quietMs())),
        lockToken: null,
        leaseExpiresAt: null,
        lastError: null,
        replayCheckpoint: {
          ...checkpoint,
          evidenceDriftDeferrals: deferrals + 1,
        } as Prisma.InputJsonValue,
      },
    });
    if (result.count !== 1) return false;
    this.logger.log(
      `[activity-replay] retry-scheduled reason=EVIDENCE_REVISION_CHANGED job=${job.id} deferrals=${deferrals + 1}`,
    );
    return true;
  }

  private async failClaimedJob(
    job: { id: string; batchJobId: string; userId: string; lockToken?: string },
    message: string,
  ): Promise<boolean> {
    const outcome = await this.recordClaimedJobFailure(job, message);
    return outcome.updated;
  }

  private async recordClaimedJobFailure(
    job: { id: string; batchJobId: string; userId: string; lockToken?: string },
    message: string,
  ): Promise<
    | { updated: false }
    | {
        updated: true;
        exhausted: boolean;
        attempts: number;
        maxAttempts: number;
      }
  > {
    const maxAttempts =
      this.configService.get<number>('userPostProcessWorker.maxAttempts') ?? 6;
    const lang = await this.notificationLocale(job.userId);
    const outcome = await this.prisma.$transaction(async (tx) => {
      // Activity revision triggers also acquire this lock. Keep replay's lock order.
      await lockFitnessUser(tx, job.userId);
      await this.importJobs.lockBatch(job.batchJobId, tx);
      const jobs = this.importJobs.postProcessJobs(tx);
      const now = new Date();
      const where = {
        id: job.id,
        userId: job.userId,
        status: 'RUNNING' as const,
        ...(job.lockToken
          ? {
              lockToken: job.lockToken,
              leaseExpiresAt: { gt: now },
            }
          : {}),
      };
      const current = await jobs.findFirst({
        where,
        select: { attempts: true },
      });
      if (!current) return { updated: false as const };
      const attempts = current.attempts + 1;
      const exhausted = attempts >= maxAttempts;
      const updated = await jobs.updateMany({
        where,
        data: {
          status: exhausted ? 'DEAD' : 'FAILED',
          attempts,
          lastError: message,
          lockToken: null,
          leaseExpiresAt: null,
          ...(exhausted
            ? { completedAt: now }
            : { availableAt: new Date(Date.now() + backoffMs(attempts)) }),
        },
      });
      if (updated.count !== 1) return { updated: false as const };
      const deadReconcile = exhausted
        ? await this.finalizeDeadBatch(job, lang, now, tx)
        : null;
      return {
        updated: true as const,
        exhausted,
        attempts,
        maxAttempts,
        deadReconcile,
      };
    });
    if (
      outcome.updated &&
      outcome.deadReconcile &&
      (outcome.deadReconcile.workoutIds.length > 0 ||
        outcome.deadReconcile.days.length > 0)
    ) {
      await this.events
        ?.emitAsync(
          PLAN_WORKOUTS_CHANGED_EVENT,
          new PlanWorkoutsChangedEvent(
            job.userId,
            'post_process_failed',
            outcome.deadReconcile.workoutIds,
            null,
            undefined,
            outcome.deadReconcile.days,
          ),
        )
        .catch(() => undefined);
    }
    return outcome.updated
      ? {
          updated: true,
          exhausted: outcome.exhausted,
          attempts: outcome.attempts,
          maxAttempts: outcome.maxAttempts,
        }
      : { updated: false };
  }

  private async finalizeDeadBatch(
    job: { batchJobId: string; userId: string },
    lang: string,
    now: Date,
    tx: Prisma.TransactionClient,
  ): Promise<{ workoutIds: string[]; days: string[] }> {
    const batches = this.importJobs.batchJobs(tx);
    const batch = await batches.findUnique({
      where: { id: job.batchJobId, userId: job.userId },
      select: { successCount: true, createdAt: true, completedAt: true },
    });
    if (!batch) return { workoutIds: [], days: [] };
    await batches.update({
      where: { id: job.batchJobId },
      data: {
        status: batch.successCount > 0 ? 'PARTIAL_FAILED' : 'FAILED',
        completedAt: batch.completedAt ?? now,
      },
    });
    const failedActivityWhere: Prisma.ActivityWhereInput = {
      userId: job.userId,
      processingStatus: { not: 'READY' },
      readyAt: null,
      importItemJobs: {
        some: {
          batchJobId: job.batchJobId,
          userId: job.userId,
          status: 'DONE',
          analysisRequired: true,
        },
        none: {
          userId: job.userId,
          status: { notIn: ['SKIPPED', 'DEAD'] },
          analysisRequired: true,
          batchJob: { createdAt: { gt: batch.createdAt } },
        },
      },
    };
    const failedActivities =
      typeof tx.activity.findMany === 'function'
        ? await tx.activity.findMany({
            where: failedActivityWhere,
            select: { id: true, startTime: true, timezone: true },
          })
        : [];
    await tx.activity.updateMany({
      where: failedActivityWhere,
      data: {
        processingStatus: 'FAILED',
        processingUpdatedAt: now,
        readyAt: null,
      },
    });

    const affectedWorkoutIds = new Set<string>();
    const affectedDays = new Set<string>();
    const failedIds = failedActivities.map((item) => item.id);
    if (failedIds.length > 0) {
      const userTz =
        typeof this.userService?.getPreferredTimezone === 'function'
          ? await this.userService
              .getPreferredTimezone(job.userId, tx)
              .catch(() => null)
          : null;
      for (const item of failedActivities) {
        if (!item.startTime) continue;
        const day = resolveActivityCalendarDayStr(
          item.startTime,
          item.timezone,
          null,
          userTz ?? null,
        );
        if (day) affectedDays.add(day);
      }

      // Retract only inferred AUTO_MATCH links for terminally failed never-ready activities;
      // preserve MANUAL links, AUTO recorded locks, and manually completed workouts (MA05).
      const retractedWorkoutIds = await retractInferredLinksForFailedActivities(
        tx,
        { userId: job.userId, failedIds, now },
      );
      for (const workoutId of retractedWorkoutIds) {
        affectedWorkoutIds.add(workoutId);
      }
    }

    await this.sendBatchNotification(
      { ...job, lang, postProcessingFailed: true },
      tx,
    );
    return {
      workoutIds: [...affectedWorkoutIds],
      days: [...affectedDays],
    };
  }

  private async isSilentAssociatedNoRebuildBatch(
    args: {
      batchJobId: string;
      userId: string;
      batch: {
        status: string;
        successCount: number;
        failedCount: number;
        skippedCount: number;
      };
      exportOutcome?: ThirdPartyExportOutcome;
      postProcessingFailed?: boolean;
    },
    tx: Prisma.TransactionClient,
  ): Promise<boolean> {
    if (
      args.postProcessingFailed ||
      args.batch.failedCount > 0 ||
      args.batch.status === 'PARTIAL_FAILED' ||
      args.batch.status === 'FAILED' ||
      (args.exportOutcome?.failedCount ?? 0) > 0 ||
      args.batch.successCount <= 0
    ) {
      return false;
    }

    const itemJobs = this.importJobs.itemJobs(tx);
    if (typeof itemJobs?.findMany !== 'function') {
      return false;
    }

    const items = (await itemJobs.findMany({
      where: {
        batchJobId: args.batchJobId,
        userId: args.userId,
      },
      select: {
        status: true,
        outcome: true,
      },
    })) as Array<{ status: string; outcome: string | null }>;

    if (items.length === 0) {
      return false;
    }

    let doneCount = 0;
    for (const item of items) {
      if (item.status === 'SKIPPED') continue;
      if (item.status !== 'DONE') {
        return false;
      }
      if (item.outcome !== 'ASSOCIATED_NO_REBUILD') {
        return false;
      }
      doneCount += 1;
    }

    if (doneCount === 0) {
      return false;
    }

    this.logger.log(
      `[import-post-process] Suppressed completion notification for secondary-source association batch=${args.batchJobId} doneCount=${doneCount} skippedCount=${args.batch.skippedCount}`,
    );
    return true;
  }

  private async sendBatchNotification(
    args: {
      batchJobId: string;
      userId: string;
      lang: string;
      exportOutcome?: ThirdPartyExportOutcome;
      postProcessingFailed?: boolean;
    },
    tx: Prisma.TransactionClient,
  ) {
    // 通知按 batch 去重；即使 worker 重试，也只会保留同一 dedupeKey 的最终通知。
    const batch = await this.importJobs.batchJobs(tx).findUnique({
      where: { id: args.batchJobId, userId: args.userId },
      select: {
        sourceKind: true,
        status: true,
        totalCount: true,
        successCount: true,
        failedCount: true,
        skippedCount: true,
        requestContext: true,
      },
    });
    if (!batch) return;

    const requestContext = jsonRecord(batch.requestContext);
    const silentAuthorizationSkip =
      batch.skippedCount > 0 &&
      batch.skippedCount === batch.totalCount &&
      !args.exportOutcome?.failedCount &&
      this.importCompletionPresenter?.silentAuthorizationSkipSources?.includes(
        batch.sourceKind,
      ) &&
      (
        await tx.$queryRaw<{ id: string }[]>`
        SELECT b.id FROM t_import_batch_job b
        WHERE b.id = ${args.batchJobId} AND b.user_id = ${args.userId}
          AND ${ONLY_AUTHORIZATION_SKIPS}
      `
      ).length === 1;
    const silentAssociatedNoRebuild =
      requestContext.suppressCompletionNotification !== true &&
      !silentAuthorizationSkip &&
      (await this.isSilentAssociatedNoRebuildBatch(
        {
          batchJobId: args.batchJobId,
          userId: args.userId,
          batch,
          exportOutcome: args.exportOutcome,
          postProcessingFailed: args.postProcessingFailed,
        },
        tx,
      ));
    if (
      requestContext.suppressCompletionNotification === true ||
      silentAuthorizationSkip ||
      silentAssociatedNoRebuild
    ) {
      await this.importJobs.batchJobs(tx).update({
        where: { id: args.batchJobId },
        data: {
          notificationSentAt: new Date(),
          // A former worker may already have delivered a notice. Leave it
          // untouched and close recovery only while the same condition holds.
          ...(silentAuthorizationSkip &&
            args.postProcessingFailed && {
              requestContext: {
                ...requestContext,
                authorizationSkipNoticeHandled: true,
              } as Prisma.InputJsonObject,
            }),
        },
      });
      return;
    }
    const isIntervalsIcu = requestContext.source === 'intervals_icu';

    const hasExportFailures = (args.exportOutcome?.failedCount ?? 0) > 0;
    const kind =
      batch.failedCount > 0 ||
      batch.status === 'PARTIAL_FAILED' ||
      batch.status === 'FAILED' ||
      hasExportFailures
        ? 'IMPORT_BATCH_PARTIAL_FAILED'
        : 'IMPORT_BATCH_COMPLETED';
    const completed = kind === 'IMPORT_BATCH_COMPLETED';
    const summaryArgs = {
      totalCount: batch.totalCount,
      successCount: batch.successCount,
      failedCount: batch.failedCount,
      skippedCount: batch.skippedCount,
    };

    let title: string;
    let bodyMarkdown: string;
    const deploymentMessage = this.importCompletionPresenter?.resolve({
      requestContext,
      completed,
    });
    if (deploymentMessage) {
      title = this.translateNotification(
        args.lang,
        deploymentMessage.title.key,
        deploymentMessage.title.fallback,
      );
      bodyMarkdown = this.translateNotification(
        args.lang,
        deploymentMessage.body.key,
        deploymentMessage.body.fallback,
        summaryArgs,
      );
    } else if (isIntervalsIcu) {
      title = this.translateNotification(
        args.lang,
        completed
          ? 'common.notification.intervalsIcu.titleSyncCompleted'
          : 'common.notification.intervalsIcu.titleSyncCompletedWithFailures',
        completed
          ? 'Intervals.icu sync completed'
          : 'Intervals.icu sync completed with failures',
      );
      bodyMarkdown = this.translateNotification(
        args.lang,
        'common.notification.intervalsIcu.bodyBatchSummary',
        'Processed {totalCount} Intervals.icu activities.\n\n- Success: {successCount}\n- Failed: {failedCount}\n- Skipped: {skippedCount}',
        summaryArgs,
      );
    } else {
      title = this.translateNotification(
        args.lang,
        completed
          ? 'common.notification.importBatch.titleCompleted'
          : 'common.notification.importBatch.titleCompletedWithFailures',
        completed
          ? 'Import batch completed'
          : 'Import batch completed with failures',
      );
      bodyMarkdown = this.translateNotification(
        args.lang,
        'common.notification.importBatch.bodyBatchSummary',
        'Processed {totalCount} source objects.\n\n- Success: {successCount}\n- Failed: {failedCount}\n- Skipped: {skippedCount}',
        summaryArgs,
      );
    }

    if (hasExportFailures) {
      const providers = args.exportOutcome!.failedProviders.join(', ');
      bodyMarkdown += this.translateNotification(
        args.lang,
        'common.notification.importBatch.bodyThirdPartyExportFailures',
        '\n\nThird-party upload failed for {providers} ({failedCount} activities). Open connection settings or retry from the activity.',
        {
          providers,
          failedCount: args.exportOutcome!.failedCount,
        },
      );
    }

    if (args.postProcessingFailed) {
      bodyMarkdown += this.translateNotification(
        args.lang,
        'common.notification.importBatch.bodyPostProcessingFailed',
        '\n\nActivity analysis could not finish. Any activities that were already ready remain available.',
      );
    }

    const notice = {
      userId: args.userId,
      dedupeKey: `import-batch:${args.batchJobId}`,
      title,
      bodyMarkdown,
      data: {
        batchJobId: args.batchJobId,
        totalCount: batch.totalCount,
        successCount: batch.successCount,
        failedCount: batch.failedCount,
        skippedCount: batch.skippedCount,
        ...(args.postProcessingFailed
          ? { batchStatus: batch.status, postProcessingFailed: true }
          : {}),
        thirdPartyExportFailedProviders:
          args.exportOutcome?.failedProviders ?? [],
        thirdPartyExportFailedCount: args.exportOutcome?.failedCount ?? 0,
      },
    };
    if (args.postProcessingFailed)
      await this.notificationDomain.ensureImportBatchFailureNotification(
        notice,
        tx,
      );
    else
      await this.notificationDomain.ensureNotification({ ...notice, kind }, tx);

    await this.importJobs.batchJobs(tx).update({
      where: { id: args.batchJobId },
      data: { notificationSentAt: new Date() },
    });
  }

  /**
   * 跑第二段重度指标，依赖用户阈值与分区配置
   * @param args
   * @returns
   */
  private async getBatchAnalysisActivityIds(args: {
    batchJobId: string;
    userId: string;
    startedBy?: Date;
  }): Promise<number[]> {
    const doneItems = await this.importJobs.itemJobs().findMany({
      where: {
        batchJobId: args.batchJobId,
        userId: args.userId,
        status: 'DONE',
        activityId: { not: null },
        analysisRequired: true,
        ...(args.startedBy
          ? { activity: { startTime: { lte: args.startedBy } } }
          : {}),
      },
      select: { activityId: true },
    });
    return Array.from(
      new Set(
        doneItems
          .map((item) => item.activityId)
          .filter((id: unknown): id is number => typeof id === 'number'),
      ),
    );
  }

  /**
   * 判断是否批量同步到第三方平台
   * @param args
   * @returns
   */
  private async runBatchThirdPartyExports(args: {
    batchJobId: string;
    userId: string;
    postProcessJobId: string;
    activityIds: number[];
  }): Promise<ThirdPartyExportOutcome> {
    if (!args.activityIds.length) {
      return { failedProviders: [], failedCount: 0 };
    }

    this.logImportPipelineEvent({
      batchJobId: args.batchJobId,
      postProcessJobId: args.postProcessJobId,
      userId: args.userId,
      stage: 'POST_PROCESSING',
      message: `开始判断本批次活动是否需要回写第三方，共 ${args.activityIds.length} 个活动`,
      data: { activityCount: args.activityIds.length },
    });

    const {
      results,
      providerLabels = {},
      failures,
    } = await this.thirdPartyAutoExports.run({
      userId: args.userId,
      activityIds: args.activityIds,
    });

    const resultFailures = Object.entries(results)
      .map(([provider, result]) => ({
        provider,
        count: thirdPartyExportFailureCount(result),
      }))
      .filter((item) => item.count > 0);
    const failedCount =
      resultFailures.reduce((sum, item) => sum + item.count, 0) +
      failures.length;
    // Provider results and errors can contain file names and external identifiers.
    this.logImportPipelineEvent({
      batchJobId: args.batchJobId,
      postProcessJobId: args.postProcessJobId,
      userId: args.userId,
      stage: 'POST_PROCESSING',
      message: 'Third-party export checks completed',
      level: failedCount > 0 ? 'WARN' : 'INFO',
      data: {
        providerResults: Object.keys(results).length,
        providerErrors: failures.length,
        failedCount,
      },
    });
    return {
      failedProviders: Array.from(
        new Set([
          ...resultFailures.map(
            (item) => providerLabels[item.provider] ?? item.provider,
          ),
          ...failures.map(
            (item) =>
              item.displayName ??
              providerLabels[item.provider] ??
              item.provider,
          ),
        ]),
      ),
      failedCount,
    };
  }

  /**
   * 顺序重放按用户时间轴读取全部活动，不按 affectedSportTypes 裁剪。
   * 同用户其它已就绪批次只把起点前移，并把它尚未 READY 的活动并进同一次重放。
   */
  private async expandReplayWithReadySiblings(args: {
    jobId: string;
    userId: string;
    effectiveFrom: Date;
    activityIds: number[];
    now: Date;
  }) {
    const siblings = await this.listCoalescibleSiblingJobs(
      args.userId,
      args.jobId,
    );
    let effectiveFrom = args.effectiveFrom;
    const activityIds = new Set(args.activityIds);
    const covered: ReadySiblingPostProcessJob[] = [];
    const eligibleSiblings: ReadySiblingPostProcessJob[] = [];
    for (const sibling of siblings) {
      const siblingFrom = sibling.recomputeFrom;
      // Future timestamps are classified and replayed by the sibling's own job,
      // so they remain in scope when that job resumes from its own page cursor.
      if (!siblingFrom || (sibling.recomputeTo ?? siblingFrom) > args.now)
        continue;
      if (siblingFrom.getTime() < effectiveFrom.getTime()) {
        effectiveFrom = siblingFrom;
      }
      eligibleSiblings.push(sibling);
    }

    if (eligibleSiblings.length > 0) {
      const batchIds = [
        ...new Set(eligibleSiblings.map((sibling) => sibling.batchJobId)),
      ];
      const siblingDoneItems = await this.importJobs.itemJobs().findMany({
        where: {
          batchJobId: batchIds.length === 1 ? batchIds[0] : { in: batchIds },
          userId: args.userId,
          status: 'DONE',
          activityId: { not: null },
          analysisRequired: true,
          activity: { startTime: { lte: args.now } },
        },
        select: { activityId: true },
      });
      for (const item of siblingDoneItems) {
        if (typeof item.activityId === 'number') {
          activityIds.add(item.activityId);
        }
      }
      covered.push(...eligibleSiblings);
    }

    return {
      effectiveFrom,
      activityIds: Array.from(activityIds),
      siblings: covered.filter(
        (sibling) =>
          sibling.recomputeFrom != null &&
          sibling.recomputeFrom.getTime() >= effectiveFrom.getTime(),
      ),
    };
  }

  private async listCoalescibleSiblingJobs(userId: string, jobId: string) {
    const rows = (await this.importJobs.postProcessJobs().findMany({
      where: {
        userId,
        id: { not: jobId },
        status: { in: ['PENDING', 'FAILED'] },
        availableAt: { lte: new Date() },
      },
      select: {
        id: true,
        batchJobId: true,
        recomputeFrom: true,
        recomputeTo: true,
        replayCheckpoint: true,
        batchJob: {
          select: {
            totalCount: true,
            _count: { select: { items: true } },
            items: {
              where: {
                status: { notIn: [...TERMINAL_IMPORT_ITEM_STATUSES] },
              },
              select: { id: true },
              take: 1,
            },
          },
        },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    })) as ReadySiblingPostProcessJob[];
    return rows.filter((row) => {
      const batch = row.batchJob;
      if (!batch) return false;
      if (batch._count.items < batch.totalCount || batch.items.length > 0) {
        return false;
      }
      if (hasOwnReplayCursor(row.replayCheckpoint)) return false;
      if (
        replayWindowCovered({
          checkpoint: row.replayCheckpoint,
          effectiveFrom: row.recomputeFrom,
          effectiveTo: row.recomputeTo ?? row.recomputeFrom,
        })
      ) {
        return false;
      }
      return row.recomputeFrom != null;
    });
  }

  private async markSiblingReplaysSatisfied(args: {
    userId: string;
    sourceJobId: string;
    effectiveFrom: Date;
    satisfiedThrough: Date;
    siblings: ReadySiblingPostProcessJob[];
  }) {
    const satisfiedFrom = args.effectiveFrom.toISOString();
    const satisfiedThrough = args.satisfiedThrough.toISOString();
    const groupsByCheckpointKey = new Map<
      string,
      { checkpoint: Prisma.InputJsonValue; ids: string[] }
    >();
    for (const sibling of args.siblings) {
      const siblingFrom = sibling.recomputeFrom;
      const siblingTo = sibling.recomputeTo ?? siblingFrom;
      if (
        !siblingFrom ||
        !siblingTo ||
        siblingFrom.getTime() < args.effectiveFrom.getTime() ||
        siblingTo.getTime() > args.satisfiedThrough.getTime()
      ) {
        continue;
      }
      const mergedCheckpoint = {
        ...jsonRecord(sibling.replayCheckpoint),
        replaySatisfiedFrom: satisfiedFrom,
        replaySatisfiedThrough: satisfiedThrough,
        replaySatisfiedBy: args.sourceJobId,
      };
      const key = JSON.stringify(mergedCheckpoint);
      const group = groupsByCheckpointKey.get(key);
      if (group) {
        group.ids.push(sibling.id);
      } else {
        groupsByCheckpointKey.set(key, {
          checkpoint: mergedCheckpoint as Prisma.InputJsonValue,
          ids: [sibling.id],
        });
      }
    }
    for (const group of groupsByCheckpointKey.values()) {
      await this.importJobs.postProcessJobs().updateMany({
        where: {
          id: group.ids.length === 1 ? group.ids[0] : { in: group.ids },
          userId: args.userId,
          status: { in: ['PENDING', 'FAILED'] },
        },
        data: {
          replayCheckpoint: group.checkpoint,
        },
      });
    }
  }

  /**
   * 用户后处理任务
   * @param job
   * @returns
   */
  private async processJob(job: {
    id: string;
    userId: string;
    batchJobId: string;
    lockToken?: string;
  }) {
    // 批次 item 全部结束后：用户前置刷新 -> 用户全局 VO2Max 聚合 -> 第二段重度分析 -> PMC -> 发送完成通知。
    const heartbeat = setInterval(
      () => void this.renewLease(job).catch(() => undefined),
      Math.max(30_000, Math.floor(this.leaseMs() / 3)),
    );
    heartbeat.unref?.();
    let sourceKind = 'UNKNOWN';
    let userImport = false;
    let skipped = false;
    try {
      const row = await this.importJobs.postProcessJobs().findUnique({
        where: { id: job.id },
        select: {
          recomputeFrom: true,
          recomputeTo: true,
          affectedSportTypes: true,
          replayCheckpoint: true,
        },
      });
      if (!row) return;

      const batch = await this.importJobs.batchJobs().findUnique({
        where: { id: job.batchJobId },
        select: {
          requestContext: true,
          sourceKind: true,
          successCount: true,
          skippedCount: true,
        },
      });
      sourceKind = batch?.sourceKind ?? 'UNKNOWN';
      skipped = batch?.successCount === 0 && batch.skippedCount > 0;
      const context = jsonRecord(batch?.requestContext);
      const postProcessPolicy = importPostProcessPolicy(context);
      // Notification suppression alone is also used for silent user imports.
      // The release corpus explicitly suppresses both downstream side effects.
      userImport =
        !!batch &&
        context.source !== 'fit_activity_data_repair' &&
        context.trigger !== 'activity_source_primary_reselected' &&
        !(
          postProcessPolicy.suppressAthleteStateReassessment &&
          postProcessPolicy.suppressThirdPartyExport
        );

      const sportTypes = asSportTypes(row.affectedSportTypes);
      const now = new Date(Date.now());
      const cutoff = new Date(now.getTime() + MAX_FUTURE_ACTIVITY_START_MS);
      const loadActivityRange = (ids: number[]) =>
        ids.length
          ? this.prisma.activity.aggregate({
              where: { id: { in: ids } },
              _min: { startTime: true },
              _max: { startTime: true },
            })
          : null;
      const futureRejection = await this.importJobs.rejectFutureActivities({
        ...job,
        jobId: job.id,
        cutoff,
      });
      if ((futureRejection?.rejectedItemCount ?? 0) > 0) {
        this.logImportPipelineEvent({
          batchJobId: job.batchJobId,
          postProcessJobId: job.id,
          userId: job.userId,
          stage: 'POST_PROCESSING',
          level: 'WARN',
          message:
            'Rejected future-start activities during post-process fallback',
          data: {
            errorCode: IMPORT_ACTIVITY_START_IN_FUTURE,
            sourceKind,
            rejectedItemCount: futureRejection.rejectedItemCount,
            failedActivityCount: futureRejection.failedActivityCount,
            softDeletedActivityCount: futureRejection.softDeletedActivityCount,
          },
        });
      }
      const batchAnalysisActivityIds =
        await this.getBatchAnalysisActivityIds(job);
      const batchActivityRange = await loadActivityRange(
        batchAnalysisActivityIds,
      );
      const earliestActivity = batchActivityRange?._min.startTime;
      const replayStart =
        row.recomputeFrom &&
        row.recomputeFrom <= cutoff &&
        (!earliestActivity || row.recomputeFrom < earliestActivity)
          ? row.recomputeFrom
          : earliestActivity;
      const ownReplayFrom =
        replayCheckpointEffectiveFrom(row.replayCheckpoint) ??
        replayStart ??
        null;
      const ownReplayTo = batchActivityRange?._max.startTime ?? ownReplayFrom;
      // 新导入的历史活动可能改变滚动指标，并继续影响批次之后已经存在的活动。
      // recomputeTo 只保留原批次审计范围，正确性重放必须检查完整后缀。
      const heavyActivityIds = batchAnalysisActivityIds;
      const replayCovered = replayWindowCovered({
        checkpoint: row.replayCheckpoint,
        effectiveFrom: ownReplayFrom,
        effectiveTo: ownReplayTo,
      });
      const continueOwnCursor = hasOwnReplayCursor(row.replayCheckpoint);
      let replayFrom = ownReplayFrom;
      let replayActivityIds = batchAnalysisActivityIds;
      let coalescedSiblings: ReadySiblingPostProcessJob[] = [];
      if (
        !replayCovered &&
        !continueOwnCursor &&
        ownReplayFrom &&
        batchAnalysisActivityIds.length > 0
      ) {
        const expanded = await this.expandReplayWithReadySiblings({
          jobId: job.id,
          userId: job.userId,
          effectiveFrom: ownReplayFrom,
          activityIds: batchAnalysisActivityIds,
          now,
        });
        replayFrom = expanded.effectiveFrom;
        replayActivityIds = expanded.activityIds;
        coalescedSiblings = expanded.siblings;
      }

      if (replayCovered) {
        this.logImportPipelineEvent({
          batchJobId: job.batchJobId,
          postProcessJobId: job.id,
          userId: job.userId,
          stage: 'POST_PROCESSING',
          message: '同用户顺序重放已覆盖本批次窗口，跳过重复重放',
          data: {
            sportTypes,
            recomputeFrom: row.recomputeFrom?.toISOString() ?? null,
            recomputeTo: row.recomputeTo?.toISOString() ?? null,
            replaySatisfiedFrom:
              checkpointInstant(
                row.replayCheckpoint,
                'replaySatisfiedFrom',
              )?.toISOString() ?? null,
            replaySatisfiedThrough:
              checkpointInstant(
                row.replayCheckpoint,
                'replaySatisfiedThrough',
              )?.toISOString() ?? null,
          },
        });
      } else if (replayFrom && batchAnalysisActivityIds.length > 0) {
        this.logImportPipelineEvent({
          batchJobId: job.batchJobId,
          postProcessJobId: job.id,
          userId: job.userId,
          stage: 'POST_PROCESSING',
          message: '按活动时间顺序重放用户指标与重度分析',
          data: {
            sportTypes,
            recomputeFrom: row.recomputeFrom?.toISOString() ?? null,
            recomputeTo: row.recomputeTo?.toISOString() ?? null,
            effectiveFrom: replayFrom.toISOString(),
            coalescedSiblingCount: coalescedSiblings.length,
          },
        });
      }
      if (!replayCovered && replayFrom && batchAnalysisActivityIds.length > 0) {
        const effectiveFrom = replayFrom;
        const checkpointAfterActivityId = replayCheckpointAfterActivityId(
          row.replayCheckpoint,
        );
        const checkpointReplayTo = checkpointInstant(
          row.replayCheckpoint,
          'replayTo',
        );
        let replayTo = ownReplayTo && ownReplayTo > now ? ownReplayTo : now;
        if (checkpointReplayTo && checkpointReplayTo > replayTo) {
          replayTo = checkpointReplayTo;
        }
        const replayResult = await this.chronologicalReplay.replay({
          userId: job.userId,
          sourceJobType: 'USER_POST_PROCESS',
          sourceJobId: job.id,
          effectiveFrom,
          ...(checkpointAfterActivityId != null
            ? { afterActivityId: checkpointAfterActivityId }
            : {}),
          effectiveTo: replayTo,
          includeActivityEnds: true,
          includeActivityIds: replayActivityIds,
          maxActivities: 50,
          sourceLockToken: job.lockToken,
          suppressAthleteStateReassessment:
            postProcessPolicy.suppressAthleteStateReassessment,
        });
        if (!replayResult.completed) {
          const yielded = await this.importJobs.postProcessJobs().updateMany({
            where: {
              id: job.id,
              status: 'RUNNING',
              ...(job.lockToken ? { lockToken: job.lockToken } : {}),
            },
            data: {
              status: 'PENDING',
              availableAt: new Date(Date.now() + 1_000),
              lockToken: null,
              leaseExpiresAt: null,
              lastError: null,
            },
          });
          if (yielded.count !== 1) {
            throw new Error(`User post-process lease lost: ${job.id}`);
          }
          this.logImportPipelineEvent({
            batchJobId: job.batchJobId,
            postProcessJobId: job.id,
            userId: job.userId,
            stage: 'POST_PROCESSING',
            message: '顺序重放已保存分页 checkpoint，任务主动让出',
            data: {
              processedActivities: replayResult.processedActivities,
              nextCheckpoint: replayResult.nextCheckpoint,
            },
          });
          return;
        }
        // Persist the assessment request before declaring sibling replays
        // satisfied. A queue failure must leave the durable source retryable.

        if (
          heavyActivityIds.length > 0 &&
          !postProcessPolicy.suppressAthleteStateReassessment
        ) {
          await emitAthleteStateReassessRequested(this.events, {
            userId: job.userId,
            triggerType: 'ACTIVITY_READY',
            triggerRef: job.id,
          });
        }
        await this.markSiblingReplaysSatisfied({
          userId: job.userId,
          sourceJobId: job.id,
          effectiveFrom,
          satisfiedThrough: now,
          siblings: coalescedSiblings,
        });
      }
      // 判断是否批量同步到第三方平台
      const exportOutcome = postProcessPolicy.suppressThirdPartyExport
        ? { failedProviders: [], failedCount: 0 }
        : await this.runBatchThirdPartyExports({
            batchJobId: job.batchJobId,
            userId: job.userId,
            postProcessJobId: job.id,
            activityIds: heavyActivityIds,
          });
      if (postProcessPolicy.suppressThirdPartyExport) {
        this.logImportPipelineEvent({
          batchJobId: job.batchJobId,
          postProcessJobId: job.id,
          userId: job.userId,
          stage: 'POST_PROCESSING',
          message: '维护批次已关闭第三方活动回写',
        });
      }
      const finalStatus = await this.resolveFinalBatchStatus(job.batchJobId);
      await this.completeClaimedJob(job, finalStatus, exportOutcome);
      if (userImport)
        this.publishSettlement({
          userId: job.userId,
          sourceKind,
          outcome:
            finalStatus === 'FAILED'
              ? 'failed'
              : finalStatus === 'PARTIAL_FAILED'
                ? 'partial'
                : skipped
                  ? 'skipped'
                  : 'success',
        });

      this.logImportPipelineEvent({
        batchJobId: job.batchJobId,
        postProcessJobId: job.id,
        userId: job.userId,
        stage: 'NOTIFYING',
        message: '后处理已完成并已发送批次通知',
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (
        e instanceof FitnessEvidenceRevisionDriftError &&
        (await this.deferEvidenceDrift(job))
      )
        return;
      if (msg === 'ACTIVITY_ANALYSIS_CAPACITY_UNAVAILABLE') {
        await this.importJobs.postProcessJobs().updateMany({
          where: {
            id: job.id,
            status: 'RUNNING',
            ...(job.lockToken ? { lockToken: job.lockToken } : {}),
          },
          data: {
            status: 'PENDING',
            availableAt: new Date(Date.now() + 5_000),
            lockToken: null,
            leaseExpiresAt: null,
            lastError: null,
          },
        });
        this.logger.log(
          `[用户后处理] 全局重放容量已满，任务让出且不计失败 job=${job.id}`,
        );
        return;
      }
      const failure = await this.recordClaimedJobFailure(job, msg);
      if (!failure.updated) {
        this.logger.warn(
          `Post-process failure not recorded after lease loss job=${job.id}`,
        );
        return;
      }

      if (failure.exhausted) {
        if (userImport)
          this.publishSettlement({
            userId: job.userId,
            sourceKind,
            outcome: 'processing_failed',
          });
        reportServerErrorSafely(this.errorReporter, importReportError(msg), {
          source: 'worker_dead',
          workerName: 'user-post-process',
          userId: job.userId,
          jobId: job.id,
          attempts: failure.attempts,
          maxAttempts: failure.maxAttempts,
        });
      }

      const retryableEvidenceDrift =
        e instanceof FitnessEvidenceRevisionDriftError && !failure.exhausted;
      this.logImportPipelineEvent({
        batchJobId: job.batchJobId,
        postProcessJobId: job.id,
        userId: job.userId,
        stage: 'FAILED',
        message:
          e instanceof FitnessEvidenceRevisionDriftError
            ? 'FITNESS_EVIDENCE_REVISION_DRIFT'
            : `Post-processing failed errorId=${importErrorId(e)}`,
        data: retryableEvidenceDrift
          ? {
              retryable: true,
              attempts: failure.attempts,
              maxAttempts: failure.maxAttempts,
            }
          : undefined,
        level: retryableEvidenceDrift ? 'WARN' : 'ERROR',
      });
    } finally {
      clearInterval(heartbeat);
    }
  }

  private async resolveFinalBatchStatus(batchJobId: string) {
    // 后处理完成后再根据 item 计数写最终批次状态，保证前端整体完成判断稳定。
    const batch = await this.importJobs.batchJobs().findUnique({
      where: { id: batchJobId },
      select: { failedCount: true, successCount: true },
    });
    if (!batch) return 'FAILED' as const;
    if (batch.failedCount > 0 && batch.successCount > 0)
      return 'PARTIAL_FAILED' as const;
    if (batch.failedCount > 0 && batch.successCount === 0)
      return 'FAILED' as const;
    return 'COMPLETED' as const;
  }

  private async recoverDeadBatchNotifications() {
    const unpublished = await this.prisma.$queryRaw<
      Array<{ id: string; batchJobId: string; userId: string }>
    >`
      SELECT j.id, j.batch_job_id AS "batchJobId", j.user_id AS "userId"
      FROM t_user_post_process_job j
      JOIN t_import_batch_job b ON b.id = j.batch_job_id
      WHERE j.status = 'DEAD'
        AND ${DEAD_BATCH_NOTICE_MISSING}
      ORDER BY j.completed_at, j.id
      LIMIT 50
    `;
    for (const job of unpublished) {
      if (this.stopping) return;
      try {
        const lang = await this.notificationLocale(job.userId);
        await this.prisma.$transaction(async (tx) => {
          await lockFitnessUser(tx, job.userId);
          await this.importJobs.lockBatch(job.batchJobId, tx);
          const [pending] = await tx.$queryRaw<
            Array<{ completedAt: Date | null }>
          >`
            SELECT j.completed_at AS "completedAt" FROM t_user_post_process_job j
            JOIN t_import_batch_job b ON b.id = j.batch_job_id
            WHERE j.id = ${job.id} AND j.status = 'DEAD' AND ${DEAD_BATCH_NOTICE_MISSING}
          `;
          if (pending)
            await this.finalizeDeadBatch(
              job,
              lang,
              pending.completedAt ?? new Date(),
              tx,
            );
        });
      } catch (error) {
        this.logger.error(
          `Failed to recover import post-process notification batch=${job.batchJobId} errorId=${importErrorId(error)}`,
        );
      }
    }
  }

  private async recoverFinishedBatchesIfDue() {
    const now = Date.now();
    if (now < this.nextBatchRecoveryAt) return;
    this.nextBatchRecoveryAt = now + IMPORT_BATCH_RECOVERY_INTERVAL_MS;
    try {
      await this.importJobs.recoverFinishedBatches();
    } catch (error) {
      this.logger.error(
        `Failed to recover finished import batches errorId=${importErrorId(error)}`,
      );
    }
    try {
      await this.recoverDeadBatchNotifications();
    } catch (error) {
      this.logger.error(
        `Failed to find unpublished import post-process notifications errorId=${importErrorId(error)}`,
      );
    }
  }

  private async drain() {
    if (this.stopping || this.activeDrain) return;
    this.activeDrain = this.consumeBatches();
    try {
      await this.activeDrain;
    } finally {
      this.activeDrain = null;
    }
  }

  private async consumeBatches() {
    const batchSize =
      this.configService.get<number>('userPostProcessWorker.batchSize') ?? 5;
    const concurrency =
      this.configService.get<number>('userPostProcessWorker.concurrency') ?? 1;
    const progress = new WorkerDrainProgress(
      this.logger,
      '用户后处理队列',
      async () => ({
        remaining: await this.importJobs.postProcessJobs().count({
          where: {
            status: { in: ['PENDING', 'FAILED', 'RUNNING'] },
          },
        }),
      }),
    );

    // Each job starts its heartbeat in processJob, so claim only free slots.
    const limit = Math.max(
      1,
      Math.floor(Math.min(batchSize, concurrency)) || 1,
    );
    while (!this.stopping) {
      await this.recoverFinishedBatchesIfDue();
      if (this.stopping) return;
      const batch = await this.claimBatch(limit);
      if (!batch.length) return;
      await progress.runBatch(
        batch,
        (job) =>
          `批次ID=${job.batchJobId} 后处理ID=${job.id} 用户ID=${job.userId}`,
        (job) =>
          this.stopping ? this.releaseUnstarted(job) : this.processJob(job),
      );
    }
  }

  private async releaseUnstarted(job: {
    id: string;
    userId: string;
    lockToken: string;
  }) {
    await this.importJobs.postProcessJobs().updateMany({
      where: {
        id: job.id,
        userId: job.userId,
        status: 'RUNNING',
        lockToken: job.lockToken,
      },
      data: {
        status: 'PENDING',
        availableAt: new Date(),
        lockToken: null,
        leaseExpiresAt: null,
      },
    });
  }
}
