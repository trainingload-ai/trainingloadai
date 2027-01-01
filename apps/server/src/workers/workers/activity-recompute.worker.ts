import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/prisma/prisma.service';
import { ActivityRecomputeExecutorService } from '@/analyze/activity-recompute-executor.service';
import { Prisma, type SportType } from '@prisma/client';
import {
  startWorkerPolling,
  WorkerDrainProgress,
} from '../worker-drain-progress';
import { randomUUID } from 'node:crypto';

type RecomputeMetricType =
  | 'LTHR'
  | 'MHR'
  | 'RHR'
  | 'FTP'
  | 'CP'
  | 'W_PRIME'
  | 'P_MAX'
  | 'CS'
  | 'TP'
  | 'VO2_MAX'
  | 'ZONE_HEART_RATE'
  | 'ZONE_POWER'
  | 'ZONE_PACE'
  | 'PROFILE'
  | 'ACTIVITY_INPUT'
  | 'DATA_REPAIR';

const ACTIVITY_RECOMPUTE_LEASE_EXPIRED_ERROR =
  'Activity recompute lease expired after reaching maximum attempts';
const ACTIVITY_RECOMPUTE_LEASE_EXPIRED_CODE =
  'ACTIVITY_RECOMPUTE_LEASE_EXPIRED';
export const DEFAULT_ACTIVITY_RECOMPUTE_INTER_JOB_YIELD_MS = 500;
export const DEFAULT_ACTIVITY_RECOMPUTE_RSS_BACKPRESSURE_MIB = 1920;
export const DEFAULT_ACTIVITY_RECOMPUTE_RSS_WARN_COOLDOWN_MS = 60_000;
const BYTES_PER_MIB = 1024 * 1024;

function toMiB(bytes: number): number {
  return Math.round((bytes / BYTES_PER_MIB) * 10) / 10;
}

function readProcessMemoryMiB() {
  const usage = process.memoryUsage();
  return {
    rssBytes: usage.rss,
    rssMiB: toMiB(usage.rss),
    heapUsedMiB: toMiB(usage.heapUsed),
    externalMiB: toMiB(usage.external),
    arrayBuffersMiB: toMiB(usage.arrayBuffers),
  };
}

const SUFFIX_RECOMPUTE_REASONS = new Set([
  'FITNESS_METRIC_CHANGED',
  'FITNESS_CONTEXT_CHANGED',
  'ACTIVITY_TIMELINE_DATA_REPAIR',
  'PER_USER_DATA_MIGRATION',
  'PER_USER_STALLED_ANALYSIS_RECOVERY',
]);

function shouldExtendEffectiveToNow(job: {
  reason?: string;
  metricType: RecomputeMetricType;
}) {
  if (job.reason) {
    return SUFFIX_RECOMPUTE_REASONS.has(job.reason);
  }
  return job.metricType !== 'ACTIVITY_INPUT';
}

function backoffMs(attempts: number) {
  const base = 60_000;
  const max = 60 * 60_000;
  const pow = Math.min(10, Math.max(0, attempts));
  return Math.min(max, base * Math.pow(2, pow));
}

function checkpointEffectiveFrom(value: unknown): Date | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = (value as Record<string, unknown>).nextEffectiveFrom;
  if (typeof raw !== 'string') return null;
  const parsed = new Date(raw);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

function checkpointAfterActivityId(value: unknown): number | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return undefined;
  const raw = (value as Record<string, unknown>).afterActivityId;
  return typeof raw === 'number' && Number.isSafeInteger(raw) ? raw : undefined;
}

function checkpointReplayTo(value: unknown): Date | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = (value as Record<string, unknown>).replayTo;
  if (typeof raw !== 'string') return null;
  const parsed = new Date(raw);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

function includeActivityIds(value: unknown): number[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const raw = (value as Record<string, unknown>).includeActivityIds;
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(raw.filter((id): id is number => Number.isSafeInteger(id))),
  );
}

function stableReplayErrorCode(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /^[A-Z][A-Z0-9_]{2,63}$/.test(message)
    ? message
    : 'ACTIVITY_RECOMPUTE_EXECUTION_FAILED';
}

function checkpointStats(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { hasCheckpoint: false, hasPendingPmc: false };
  }
  const checkpoint = value as Record<string, unknown>;
  return {
    hasCheckpoint: true,
    hasPendingPmc:
      typeof checkpoint.pendingPmcRecomputeFrom === 'string' &&
      checkpoint.pendingPmcRecomputeFrom.length > 0,
    nextEffectiveFrom:
      typeof checkpoint.nextEffectiveFrom === 'string'
        ? checkpoint.nextEffectiveFrom
        : null,
  };
}

/**
 * DB 驱动的活动复算 worker。
 * 设计上让 t_activity_recompute_job 成为唯一调度事实源，避免再出现进程内队列丢任务/多实例不可见的问题。
 */
@Injectable()
export class ActivityRecomputeWorkerService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(ActivityRecomputeWorkerService.name);
  private timer: NodeJS.Timeout | null = null;
  private stopping = false;
  private draining = false;
  private cancelDrainYield: (() => void) | null = null;
  private lastRssBackpressureWarnAt: number | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly recomputeExecutor: ActivityRecomputeExecutorService,
  ) {}

  private enabled() {
    return (
      this.configService.get<boolean>('activityRecomputeWorker.enabled') ?? true
    );
  }

  onModuleInit() {
    if (!this.enabled()) return;
    const pollMs =
      this.configService.get<number>('activityRecomputeWorker.pollMs') ?? 1000;
    this.timer = startWorkerPolling(this.logger, pollMs, () => this.drain());
  }

  onModuleDestroy() {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.cancelDrainYield?.();
    this.cancelDrainYield = null;
  }

  private interJobYieldMs() {
    const configured = this.configService?.get?.<number>(
      'activityRecomputeWorker.interJobYieldMs',
    );
    if (
      typeof configured === 'number' &&
      Number.isFinite(configured) &&
      configured >= 0
    ) {
      return Math.floor(configured);
    }
    return DEFAULT_ACTIVITY_RECOMPUTE_INTER_JOB_YIELD_MS;
  }

  private rssBackpressureMiB() {
    const configured = this.configService?.get?.<number>(
      'activityRecomputeWorker.rssBackpressureMiB',
    );
    if (
      typeof configured === 'number' &&
      Number.isFinite(configured) &&
      configured >= 0
    ) {
      return configured;
    }
    return DEFAULT_ACTIVITY_RECOMPUTE_RSS_BACKPRESSURE_MIB;
  }

  private rssBackpressureWarnCooldownMs() {
    const configured = this.configService?.get?.<number>(
      'activityRecomputeWorker.rssBackpressureWarnCooldownMs',
    );
    if (
      typeof configured === 'number' &&
      Number.isFinite(configured) &&
      configured >= 0
    ) {
      return Math.floor(configured);
    }
    return DEFAULT_ACTIVITY_RECOMPUTE_RSS_WARN_COOLDOWN_MS;
  }

  private isRssBackpressured(nowMs = Date.now()) {
    const ceilingMiB = this.rssBackpressureMiB();
    if (ceilingMiB <= 0) {
      this.lastRssBackpressureWarnAt = null;
      return false;
    }
    const mem = readProcessMemoryMiB();
    if (mem.rssBytes >= ceilingMiB * BYTES_PER_MIB) {
      const cooldownMs = this.rssBackpressureWarnCooldownMs();
      if (
        this.lastRssBackpressureWarnAt === null ||
        nowMs - this.lastRssBackpressureWarnAt >= cooldownMs
      ) {
        this.lastRssBackpressureWarnAt = nowMs;
        this.logger.warn(
          `[activity-recompute][memory] ${JSON.stringify({
            event: 'ACTIVITY_RECOMPUTE_RSS_BACKPRESSURE',
            rssMiB: mem.rssMiB,
            ceilingMiB,
            heapUsedMiB: mem.heapUsedMiB,
            externalMiB: mem.externalMiB,
            arrayBuffersMiB: mem.arrayBuffersMiB,
          })}`,
        );
      }
      return true;
    }
    this.lastRssBackpressureWarnAt = null;
    return false;
  }

  private async yieldBetweenJobs(delayMs: number): Promise<void> {
    if (delayMs <= 0 || this.stopping) return;
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (this.cancelDrainYield === done) {
          this.cancelDrainYield = null;
        }
        resolve();
      };
      this.cancelDrainYield = done;
      const timer = setTimeout(done, delayMs);
      timer.unref?.();
    });
  }

  private defaultMaxAttempts() {
    const configured =
      this.configService?.get?.<number>(
        'activityRecomputeWorker.maxAttempts',
      ) ?? 3;
    return Math.max(1, Math.floor(configured) || 3);
  }

  /**
   * Atomically transitions expired RUNNING recompute jobs whose crashed lease
   * exhausts max_attempts into DEAD so poison-pill jobs cannot loop forever.
   */
  private async reapExhaustedExpiredLeases(
    now: Date,
    defaultMaxAttempts: number,
  ) {
    const deadRows = await this.prisma.$queryRaw<
      Array<{
        id: string;
        user_id: string;
        metric_type: string;
        attempts: number;
        max_attempts: number;
      }>
    >`
      WITH expired AS (
        SELECT id
        FROM t_activity_recompute_job
        WHERE status = 'RUNNING'
          AND (lease_expires_at IS NULL OR lease_expires_at <= (${now}::timestamptz AT TIME ZONE 'UTC'))
          AND attempts + 1 >= COALESCE(max_attempts, ${defaultMaxAttempts})
          AND NOT EXISTS (
            SELECT 1
            FROM t_activity_analysis_lease lease
            WHERE lease.source_job_type = 'ACTIVITY_RECOMPUTE'
              AND lease.source_job_id = t_activity_recompute_job.id
              AND lease.lease_expires_at > (${now}::timestamptz AT TIME ZONE 'UTC')
          )
        ORDER BY lease_expires_at ASC NULLS FIRST, id ASC
        LIMIT 50
        FOR UPDATE SKIP LOCKED
      ),
      dead_jobs AS (
        UPDATE t_activity_recompute_job j
        SET status='DEAD',
            attempts=j.attempts + 1,
            last_error=${ACTIVITY_RECOMPUTE_LEASE_EXPIRED_ERROR},
            last_error_code=${ACTIVITY_RECOMPUTE_LEASE_EXPIRED_CODE},
            failure_stats=jsonb_build_object(
              'schemaVersion', 1,
              'stage', 'LEASE_EXPIRY_RECOVERY',
              'errorCode', ${ACTIVITY_RECOMPUTE_LEASE_EXPIRED_CODE}::text,
              'attempts', j.attempts + 1,
              'maxAttempts', COALESCE(j.max_attempts, ${defaultMaxAttempts}::int),
              'metricType', j.metric_type
            ),
            completed_at=(${now}::timestamptz AT TIME ZONE 'UTC'),
            lock_token=NULL,
            lease_expires_at=NULL,
            updated_at=(${now}::timestamptz AT TIME ZONE 'UTC')
        FROM expired
        WHERE j.id = expired.id
        RETURNING
          j.id,
          j.user_id,
          j.metric_type,
          j.attempts::int AS attempts,
          COALESCE(j.max_attempts, ${defaultMaxAttempts}::int)::int AS max_attempts
      ),
      cleaned_leases AS (
        DELETE FROM t_activity_analysis_lease
        WHERE source_job_type = 'ACTIVITY_RECOMPUTE'
          AND source_job_id IN (SELECT id FROM dead_jobs)
          AND lease_expires_at <= (${now}::timestamptz AT TIME ZONE 'UTC')
      )
      SELECT id, user_id, metric_type, attempts, max_attempts
      FROM dead_jobs;
    `;
    for (const row of deadRows) {
      const alert = {
        event: 'ACTIVITY_RECOMPUTE_JOB_DEAD',
        severity: 'ERROR',
        jobId: row.id,
        userId: row.user_id,
        errorCode: ACTIVITY_RECOMPUTE_LEASE_EXPIRED_CODE,
        attempts: Number(row.attempts),
        maxAttempts: Number(row.max_attempts),
        metricType: row.metric_type,
      };
      this.logger.error(`[activity-recompute][alert] ${JSON.stringify(alert)}`);
    }
  }

  private async claimBatch(batchSize: number, now = new Date()) {
    const defaultMaxAttempts = this.defaultMaxAttempts();
    await this.reapExhaustedExpiredLeases(now, defaultMaxAttempts);
    const lockToken = randomUUID();
    const leaseExpiresAt = new Date(now.getTime() + 5 * 60_000);
    // 多实例 worker 可以并发部署；SKIP LOCKED 保证同一条 job 只会被一个实例领取。
    const rows = await this.prisma.$queryRaw<
      Array<{
        id: string;
        user_id: string;
        reason: string;
        metric_type: string;
        sport_type: SportType | null;
        recompute_from: Date;
        recompute_to: Date;
        lookback_days: number;
        priority: number;
        replay_checkpoint: unknown;
        trigger_source: string | null;
        trigger_payload: unknown;
        lock_token: string;
      }>
    >`
      WITH picked AS (
        SELECT id
        FROM t_activity_recompute_job
        WHERE (
          (
            status IN ('SCHEDULED','FAILED')
            AND available_at <= (${now}::timestamptz AT TIME ZONE 'UTC')
            AND attempts < COALESCE(max_attempts, ${defaultMaxAttempts})
          )
          OR (
            status = 'RUNNING'
            AND (lease_expires_at IS NULL OR lease_expires_at <= (${now}::timestamptz AT TIME ZONE 'UTC'))
            AND attempts + 1 < COALESCE(max_attempts, ${defaultMaxAttempts})
            AND NOT EXISTS (
              SELECT 1
              FROM t_activity_analysis_lease lease
              WHERE lease.source_job_type = 'ACTIVITY_RECOMPUTE'
                AND lease.source_job_id = t_activity_recompute_job.id
                AND lease.lease_expires_at > (${now}::timestamptz AT TIME ZONE 'UTC')
            )
          )
        )
        ORDER BY priority DESC, available_at ASC, created_at ASC
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE t_activity_recompute_job j
      SET status='RUNNING',
          attempts=CASE WHEN j.status = 'RUNNING' THEN j.attempts + 1 ELSE j.attempts END,
          started_at=COALESCE(j.started_at, ${now}::timestamptz AT TIME ZONE 'UTC'),
          completed_at=NULL,
          lock_token=${lockToken},
          lease_expires_at=${leaseExpiresAt}::timestamptz AT TIME ZONE 'UTC',
          updated_at=${now}::timestamptz AT TIME ZONE 'UTC'
      FROM picked
      WHERE j.id = picked.id
      RETURNING
        j.id,
        j.user_id,
        j.reason,
        j.metric_type,
        j.sport_type,
        j.recompute_from,
        j.recompute_to,
        j.lookback_days,
        j.priority,
        j.replay_checkpoint,
        j.trigger_source,
        j.trigger_payload,
        j.lock_token;
      `;

    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      reason: r.reason,
      metricType: r.metric_type as RecomputeMetricType,
      sportType: r.sport_type ?? undefined,
      recomputeFrom: r.recompute_from,
      recomputeTo: r.recompute_to,
      lookbackDays: r.lookback_days,
      priority: r.priority,
      replayCheckpoint: r.replay_checkpoint,
      triggerSource: r.trigger_source ?? undefined,
      includeActivityIds: includeActivityIds(r.trigger_payload),
      lockToken: r.lock_token,
    }));
  }

  private async processJob(job: {
    id: string;
    userId: string;
    reason?: string;
    metricType: RecomputeMetricType;
    sportType?: SportType;
    recomputeFrom: Date;
    recomputeTo: Date;
    lookbackDays: number;
    priority: number;
    replayCheckpoint: unknown;
    triggerSource?: string;
    includeActivityIds: number[];
    lockToken: string;
  }) {
    const startedAt = Date.now();
    let finalStatus:
      | 'COMPLETED'
      | 'YIELDED'
      | 'FENCED'
      | 'CAPACITY_DEFERRED'
      | 'FAILED'
      | 'DEAD' = 'FAILED';
    const heartbeat = setInterval(() => {
      void this.prisma.activityRecomputeJob.updateMany({
        where: {
          id: job.id,
          status: 'RUNNING',
          lockToken: job.lockToken,
        },
        data: { leaseExpiresAt: new Date(Date.now() + 5 * 60_000) },
      });
    }, 60_000);
    heartbeat.unref?.();
    try {
      this.logger.log(
        `[活动复算][消费] 开始 任务ID=${job.id} 用户ID=${job.userId} 类型=${job.metricType} 运动类型=${job.sportType ?? 'ALL'} 回溯天数=${job.lookbackDays}`,
      );
      const persistedEffectiveFrom = checkpointEffectiveFrom(
        job.replayCheckpoint,
      );
      const persistedAfterActivityId = checkpointAfterActivityId(
        job.replayCheckpoint,
      );
      const persistedReplayTo = checkpointReplayTo(job.replayCheckpoint);
      const isActivityRemovalTrigger =
        job.triggerSource === 'activity_deleted' ||
        job.triggerSource === 'activities_batch_deleted' ||
        job.triggerSource === 'activity_source_removed_or_reselected';
      // Shift PMC bounds by +/-24h so PMC recomputation covers the deleted/hidden
      // activity's local calendar day regardless of west or east IANA timezone
      // offsets (IMP05: e.g., UTC+8 early morning deletes while UTC is prior day).
      const forcePmcRecomputeFrom =
        !persistedEffectiveFrom && isActivityRemovalTrigger
          ? new Date(job.recomputeFrom.getTime() - 24 * 60 * 60 * 1000)
          : undefined;
      const forcePmcRecomputeTo =
        !persistedEffectiveFrom && isActivityRemovalTrigger
          ? new Date(
              Math.max(job.recomputeTo.getTime(), job.recomputeFrom.getTime()) +
                24 * 60 * 60 * 1000,
            )
          : undefined;
      const baseEffectiveTo = shouldExtendEffectiveToNow(job)
        ? new Date(Math.max(job.recomputeTo.getTime(), Date.now()))
        : job.recomputeTo;
      const effectiveTo =
        persistedReplayTo && persistedReplayTo > baseEffectiveTo
          ? persistedReplayTo
          : baseEffectiveTo;
      const replayResult =
        await this.recomputeExecutor.executeMetricChangeRecompute({
          sourceJobId: job.id,
          userId: job.userId,
          metricType: job.metricType,
          sportType: job.sportType,
          effectiveFrom: persistedEffectiveFrom ?? job.recomputeFrom,
          ...(persistedAfterActivityId != null
            ? { afterActivityId: persistedAfterActivityId }
            : {}),
          effectiveTo,
          lookbackDays: job.lookbackDays,
          priority: job.priority,
          dataRepair: job.metricType === 'DATA_REPAIR',
          maxActivities: 100,
          includeActivityIds: job.includeActivityIds,
          sourceLockToken: job.lockToken,
          ...(forcePmcRecomputeFrom ? { forcePmcRecomputeFrom } : {}),
          ...(forcePmcRecomputeTo ? { forcePmcRecomputeTo } : {}),
        });
      if (!replayResult.completed && replayResult.nextCheckpoint) {
        const yielded = await this.prisma.activityRecomputeJob.updateMany({
          where: {
            id: job.id,
            status: 'RUNNING',
            lockToken: job.lockToken,
          },
          data: {
            status: 'SCHEDULED',
            availableAt: new Date(Date.now() + 1_000),
            lastError: null,
            lastErrorCode: null,
            failureStats: Prisma.DbNull,
            lockToken: null,
            leaseExpiresAt: null,
          },
        });
        if (yielded.count !== 1) {
          throw new Error('ACTIVITY_RECOMPUTE_JOB_FENCED');
        }
        finalStatus = 'YIELDED';
        this.logger.log(
          `[活动复算][消费] 已保存重放 checkpoint 并让出执行权 任务ID=${job.id} 已处理=${replayResult.processedActivities}`,
        );
        return;
      }
      const completed = await this.prisma.activityRecomputeJob.updateMany({
        where: {
          id: job.id,
          status: 'RUNNING',
          lockToken: job.lockToken,
        },
        data: {
          status: 'COMPLETED',
          completedAt: new Date(),
          lastError: null,
          lastErrorCode: null,
          failureStats: Prisma.DbNull,
          lockToken: null,
          leaseExpiresAt: null,
        },
      });
      if (completed.count !== 1) {
        throw new Error('ACTIVITY_RECOMPUTE_JOB_FENCED');
      }
      finalStatus = 'COMPLETED';
      this.logger.log(
        `[活动复算][消费] 完成 任务ID=${job.id} 耗时=${Date.now() - startedAt}ms`,
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (
        msg === 'ACTIVITY_RECOMPUTE_JOB_FENCED' ||
        msg === 'ACTIVITY_REPLAY_SOURCE_JOB_FENCED'
      ) {
        finalStatus = 'FENCED';
        this.logger.warn(
          `[活动复算][消费] 任务所有权已转移，丢弃旧 worker 结果 任务ID=${job.id}`,
        );
        return;
      }
      if (msg === 'ACTIVITY_ANALYSIS_CAPACITY_UNAVAILABLE') {
        finalStatus = 'CAPACITY_DEFERRED';
        await this.prisma.activityRecomputeJob.updateMany({
          where: {
            id: job.id,
            status: 'RUNNING',
            lockToken: job.lockToken,
          },
          data: {
            status: 'SCHEDULED',
            availableAt: new Date(Date.now() + 5_000),
            lastError: null,
            lastErrorCode: null,
            failureStats: Prisma.DbNull,
            lockToken: null,
            leaseExpiresAt: null,
          },
        });
        this.logger.log(
          `[活动复算][消费] 全局重放容量已满，任务让出且不计失败 任务ID=${job.id}`,
        );
        return;
      }
      const errorCode = stableReplayErrorCode(e);
      const failure = await this.prisma.$transaction(async (tx) => {
        const owned = await tx.activityRecomputeJob.findFirst({
          where: {
            id: job.id,
            status: 'RUNNING',
            lockToken: job.lockToken,
          },
          select: {
            attempts: true,
            maxAttempts: true,
            replayCheckpoint: true,
          },
        });
        if (!owned) return null;
        const attempts = owned.attempts + 1;
        const maxAttempts =
          owned.maxAttempts ??
          this.configService.get<number>(
            'activityRecomputeWorker.maxAttempts',
          ) ??
          3;
        const dead = attempts >= maxAttempts;
        const delay = backoffMs(attempts);
        const failureStats = {
          schemaVersion: 1,
          stage: 'CHRONOLOGICAL_REPLAY',
          errorCode,
          attempts,
          maxAttempts,
          metricType: job.metricType,
          durationMs: Date.now() - startedAt,
          includeActivityCount: job.includeActivityIds.length,
          ...checkpointStats(owned.replayCheckpoint),
        } satisfies Prisma.InputJsonObject;
        const updated = await tx.activityRecomputeJob.updateMany({
          where: {
            id: job.id,
            status: 'RUNNING',
            lockToken: job.lockToken,
          },
          data: {
            status: dead ? 'DEAD' : 'FAILED',
            attempts,
            lastError: msg,
            lastErrorCode: errorCode,
            failureStats,
            availableAt: new Date(Date.now() + delay),
            completedAt: dead ? new Date() : null,
            lockToken: null,
            leaseExpiresAt: null,
          },
        });
        return updated.count === 1
          ? { dead, attempts, maxAttempts, delay, failureStats }
          : null;
      });
      if (!failure) {
        finalStatus = 'FENCED';
        this.logger.warn(
          `[活动复算][消费] 失败结果未写入：任务所有权已转移 任务ID=${job.id}`,
        );
        return;
      }
      if (failure.dead) {
        finalStatus = 'DEAD';
        const alert = {
          event: 'ACTIVITY_RECOMPUTE_JOB_DEAD',
          severity: 'ERROR',
          jobId: job.id,
          userId: job.userId,
          errorCode,
          stats: failure.failureStats,
        };
        this.logger.error(`[活动复算][运营告警] ${JSON.stringify(alert)}`);
        return;
      }
      finalStatus = 'FAILED';
      this.logger.warn(
        `[活动复算][消费] 任务失败待重试 任务ID=${job.id} 错误码=${errorCode} 重试次数=${failure.attempts} 重试延迟毫秒=${failure.delay} 错误=${msg}`,
      );
    } finally {
      clearInterval(heartbeat);
      const mem = readProcessMemoryMiB();
      this.logger.log(
        `[activity-recompute][memory] ${JSON.stringify({
          event: 'ACTIVITY_RECOMPUTE_JOB_MEMORY',
          jobId: job.id,
          status: finalStatus,
          durationMs: Date.now() - startedAt,
          rssMiB: mem.rssMiB,
          heapUsedMiB: mem.heapUsedMiB,
          externalMiB: mem.externalMiB,
          arrayBuffersMiB: mem.arrayBuffersMiB,
        })}`,
      );
    }
  }

  private async drain() {
    if (this.stopping || this.draining) return;
    this.draining = true;
    const batchSize =
      this.configService.get<number>('activityRecomputeWorker.batchSize') ?? 5;
    const concurrency =
      this.configService.get<number>('activityRecomputeWorker.concurrency') ??
      1;
    const yieldMs = this.interJobYieldMs();
    const progress = new WorkerDrainProgress(
      this.logger,
      'ActivityRecompute',
      async () => ({
        remaining: await this.prisma.activityRecomputeJob.count({
          where: {
            status: { in: ['SCHEDULED', 'FAILED', 'RUNNING'] },
          },
        }),
      }),
    );

    try {
      while (!this.stopping) {
        if (this.isRssBackpressured()) return;
        const batch = await this.claimBatch(
          Math.max(1, Math.min(batchSize, concurrency)),
        );
        if (!batch.length || this.stopping) return;
        await progress.runBatch(
          batch,
          (job) => `jobId=${job.id} metric=${job.metricType}`,
          (job) => this.processJob(job),
        );
        if (this.stopping) return;
        if (this.isRssBackpressured()) return;
        await this.yieldBetweenJobs(yieldMs);
      }
    } finally {
      this.draining = false;
    }
  }
}
