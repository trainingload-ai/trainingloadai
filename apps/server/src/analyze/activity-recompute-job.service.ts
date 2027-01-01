import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/prisma/prisma.service';
import { Prisma, SportType, UserFitnessMetricType } from '@prisma/client';
import { UserService } from '@/api/user/user.service';
import { withSerializableRetry } from '@/prisma/prisma-transaction-errors';
import { resolveAthleteTimezone } from '@/timezone/athlete-timezone';
import dayjs = require('dayjs');
import utc = require('dayjs/plugin/utc');
import timezone = require('dayjs/plugin/timezone');
import {
  createActivityInputReplayJob,
  type ActivityInputReplayJobInput,
} from './activity-recompute-job.writer';

dayjs.extend(utc);
dayjs.extend(timezone);

export type FitnessMetricRecomputeType =
  | 'LTHR'
  | 'MHR'
  | 'RHR'
  | 'FTP'
  | 'CP'
  | 'W_PRIME'
  | 'P_MAX'
  | 'CS'
  | 'TP'
  | 'VO2_MAX';

type ScheduleFitnessMetricChangeArgs = {
  userId: string;
  metricType: FitnessMetricRecomputeType;
  originalType: UserFitnessMetricType;
  sportType?: SportType;
  changedTimes: number[];
};

export type FitnessContextRecomputeType =
  | 'ZONE_HEART_RATE'
  | 'ZONE_POWER'
  | 'ZONE_PACE'
  | 'PROFILE';

type ScheduleContextChangeArgs = {
  userId: string;
  contextType: FitnessContextRecomputeType;
  sportType?: SportType;
  changedTimes: number[];
  triggerPayload?: Record<string, unknown>;
};

export const MAX_COALESCED_RECOMPUTE_TRIGGERS = 50;
const MAX_COALESCED_CHANGED_INSTANTS = 64;

type CoalescedRecomputeTrigger = {
  reason: string;
  metricType: string;
  sportType: string;
  originalType?: string;
  changedInstants: string[];
};

function asPlainObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function normalizeIsoInstants(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const valid = values
    .filter((item): item is string => typeof item === 'string')
    .filter((item) => Number.isFinite(Date.parse(item)));
  return [...new Set(valid)].sort().slice(-MAX_COALESCED_CHANGED_INSTANTS);
}

function mergeStringArrays(existing: unknown, incoming: unknown): string[] {
  const out = new Set<string>();
  for (const source of [existing, incoming]) {
    if (!Array.isArray(source)) continue;
    for (const item of source) {
      if (typeof item === 'string' && item.length > 0) out.add(item);
    }
  }
  return [...out];
}

function triggerIdentity(entry: CoalescedRecomputeTrigger): string {
  return [
    entry.reason,
    entry.metricType,
    entry.sportType,
    entry.originalType ?? '',
  ].join(':');
}

function normalizeTriggerEntries(value: unknown): CoalescedRecomputeTrigger[] {
  if (!Array.isArray(value)) return [];
  const result: CoalescedRecomputeTrigger[] = [];
  for (const raw of value) {
    const obj = asPlainObject(raw);
    if (
      typeof obj.reason !== 'string' ||
      typeof obj.metricType !== 'string' ||
      typeof obj.sportType !== 'string'
    ) {
      continue;
    }
    result.push({
      reason: obj.reason,
      metricType: obj.metricType,
      sportType: obj.sportType,
      ...(typeof obj.originalType === 'string'
        ? { originalType: obj.originalType }
        : {}),
      changedInstants: normalizeIsoInstants(obj.changedInstants),
    });
  }
  return result;
}

function mergeTriggerPayloads(
  existingPayload: unknown,
  incomingPayload: unknown,
  incomingEntry: CoalescedRecomputeTrigger,
): Prisma.InputJsonValue {
  const existing = asPlainObject(existingPayload);
  const incoming = asPlainObject(incomingPayload);
  const existingTriggers = normalizeTriggerEntries(existing.triggers);
  const existingTotal =
    typeof existing.totalTriggerCount === 'number' &&
    Number.isFinite(existing.totalTriggerCount) &&
    existing.totalTriggerCount >= existingTriggers.length
      ? Math.floor(existing.totalTriggerCount)
      : existingTriggers.length;

  const byKey = new Map<string, CoalescedRecomputeTrigger>();
  for (const entry of existingTriggers) {
    byKey.set(triggerIdentity(entry), entry);
  }
  const incomingKey = triggerIdentity(incomingEntry);
  const prev = byKey.get(incomingKey);
  if (prev) {
    byKey.delete(incomingKey);
    byKey.set(incomingKey, {
      ...prev,
      changedInstants: normalizeIsoInstants([
        ...prev.changedInstants,
        ...incomingEntry.changedInstants,
      ]),
    });
  } else {
    byKey.set(incomingKey, {
      ...incomingEntry,
      changedInstants: normalizeIsoInstants(incomingEntry.changedInstants),
    });
  }

  let triggers = [...byKey.values()];
  if (triggers.length > MAX_COALESCED_RECOMPUTE_TRIGGERS) {
    triggers = triggers.slice(-MAX_COALESCED_RECOMPUTE_TRIGGERS);
  }
  const mergedChangedInstants = normalizeIsoInstants([
    ...normalizeIsoInstants(existing.changedInstants),
    ...normalizeIsoInstants(incoming.changedInstants),
    ...incomingEntry.changedInstants,
  ]);

  return {
    ...existing,
    ...incoming,
    schemaVersion: 1,
    changedInstants: mergedChangedInstants,
    triggers,
    totalTriggerCount: existingTotal + 1,
  } as Prisma.InputJsonValue;
}

/**
 * 活动复算任务调度器。
 * 这里只负责“要不要创建 DB job、什么时候可执行、如何去重”，真正复算由 worker 调用 orchestrator 完成。
 */
@Injectable()
export class ActivityRecomputeJobService {
  private readonly logger = new Logger(ActivityRecomputeJobService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly userService: UserService,
  ) {}

  scheduleActivityInputReplay(input: ActivityInputReplayJobInput) {
    return this.prisma.$transaction((tx) =>
      createActivityInputReplayJob(tx, input),
    );
  }

  /**
   * 只有会改变历史活动分析结果的基准指标才会触发复算。
   */
  mapFitnessMetricTypeToRecomputeType(
    type: UserFitnessMetricType,
  ): FitnessMetricRecomputeType | null {
    if (type === UserFitnessMetricType.LTHR) return 'LTHR';
    if (type === UserFitnessMetricType.MAX_HR) return 'MHR';
    if (type === UserFitnessMetricType.RESTING_HR) return 'RHR';
    if (type === UserFitnessMetricType.FTP) return 'FTP';
    if (type === UserFitnessMetricType.CP) return 'CP';
    if (type === UserFitnessMetricType.W_PRIME) return 'W_PRIME';
    if (type === UserFitnessMetricType.P_MAX) return 'P_MAX';
    if (type === UserFitnessMetricType.CS) return 'CS';
    if (type === UserFitnessMetricType.TP) return 'TP';
    if (type === UserFitnessMetricType.VO2_MAX) return 'VO2_MAX';
    return null;
  }

  private affectedPipelines(metricType: FitnessMetricRecomputeType) {
    switch (metricType) {
      case 'LTHR':
      case 'MHR':
      case 'RHR':
        return [
          'HEART_RATE_ANALYSIS',
          'TRAINING_EFFECT',
          'VO2MAX',
          'FITNESS_SNAPSHOT',
        ];
      case 'FTP':
      case 'CP':
      case 'W_PRIME':
      case 'P_MAX':
        return ['POWER_ANALYSIS', 'TRAINING_LOAD', 'FITNESS_SNAPSHOT'];
      case 'CS':
      case 'TP':
      case 'VO2_MAX':
        return ['PACE_ANALYSIS', 'TRAINING_LOAD', 'VO2MAX', 'FITNESS_SNAPSHOT'];
      default:
        return ['FITNESS_SNAPSHOT'];
    }
  }

  private async getUserTimezone(userId: string) {
    return resolveAthleteTimezone({
      preferred: await this.userService.getPreferredTimezone(userId),
      fallback: this.configService.get<string>(
        'activityRecomputePolicy.defaultTimezone',
      ),
    });
  }

  private nextNightlyAvailableAt(now: Date, timezoneName: string) {
    const hour =
      this.configService.get<number>(
        'activityRecomputePolicy.nightlyStartHour',
      ) ?? 2;
    const jitterMax =
      this.configService.get<number>(
        'activityRecomputePolicy.nightlyJitterMinutes',
      ) ?? 60;
    const jitterMinutes =
      jitterMax > 0 ? Math.floor(Math.random() * (jitterMax + 1)) : 0;

    const localDate = dayjs(now).tz(timezoneName).format('YYYY-MM-DD');
    const midnight = dayjs.utc(localDate);
    const localTime = hour * 60 + jitterMinutes;
    const onDate = (day: typeof midnight) =>
      dayjs.tz(
        day.add(localTime, 'minute').format('YYYY-MM-DD HH:mm'),
        timezoneName,
      );
    const target = onDate(midnight);
    return (
      target.isAfter(now) ? target : onDate(midnight.add(1, 'day'))
    ).toDate();
  }

  private async upsertScheduledJob(
    data: Prisma.ActivityRecomputeJobUncheckedCreateInput,
    incomingTrigger?: CoalescedRecomputeTrigger,
  ) {
    const effectiveTrigger: CoalescedRecomputeTrigger = incomingTrigger ?? {
      reason:
        typeof data.reason === 'string' && data.reason.length > 0
          ? data.reason
          : 'FITNESS_METRIC_CHANGED',
      metricType: data.metricType,
      sportType: data.sportType ?? 'ALL',
      changedInstants: normalizeIsoInstants(
        asPlainObject(data.triggerPayload).changedInstants,
      ),
    };
    return withSerializableRetry(() =>
      this.prisma.$transaction(
        async (tx) => {
          let dedupeKey = data.dedupeKey;
          while (true) {
            // Seed the row without aborting this transaction on a dedupe race.
            // Only this unique constraint is ignored; other failures still escape.
            // Raw Date parameters are timestamptz; these columns store UTC timestamps.
            await tx.$executeRaw`
              INSERT INTO t_activity_recompute_job
                (id, user_id, metric_type, recompute_from, recompute_to,
                 lookback_days, available_at, dedupe_key, created_at, updated_at)
              VALUES (${randomUUID()}, ${data.userId}, ${data.metricType},
                (${data.recomputeFrom}::timestamptz AT TIME ZONE 'UTC'),
                (${data.recomputeTo}::timestamptz AT TIME ZONE 'UTC'),
                ${data.lookbackDays},
                (${data.availableAt}::timestamptz AT TIME ZONE 'UTC'),
                ${dedupeKey}, NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC')
              ON CONFLICT (dedupe_key) DO NOTHING
            `;
            // The worker claims this same row with FOR UPDATE SKIP LOCKED.
            // Read Committed sees the latest status and range after any lock wait.
            const [current] = await tx.$queryRaw<
              Array<{
                id: string;
                status: string;
                recomputeFrom: Date;
                recomputeTo: Date | null;
                priority?: number | null;
                lookbackDays?: number | null;
                availableAt?: Date | null;
                affectedPipelines?: unknown;
                triggerPayload?: unknown;
              }>
            >`
              SELECT id, status::text AS status,
                recompute_from AS "recomputeFrom",
                recompute_to AS "recomputeTo",
                priority,
                lookback_days AS "lookbackDays",
                available_at AS "availableAt",
                affected_pipelines AS "affectedPipelines",
                trigger_payload AS "triggerPayload"
              FROM t_activity_recompute_job
              WHERE dedupe_key = ${dedupeKey}
              FOR UPDATE
            `;
            // A concurrent cleanup may remove an existing row before we lock it.
            if (!current) continue;
            if (current.status === 'RUNNING') {
              dedupeKey += ':followup';
              continue;
            }
            const isExistingActiveRow =
              current.status === 'SCHEDULED' || current.status === 'FAILED';
            const mergedRecomputeFrom =
              isExistingActiveRow &&
              current.recomputeFrom instanceof Date &&
              current.recomputeFrom < data.recomputeFrom
                ? current.recomputeFrom
                : data.recomputeFrom;
            const mergedRecomputeTo =
              isExistingActiveRow &&
              current.recomputeTo instanceof Date &&
              current.recomputeTo > data.recomputeTo
                ? current.recomputeTo
                : data.recomputeTo;
            const mergedPriority =
              isExistingActiveRow &&
              typeof current.priority === 'number' &&
              Number.isFinite(current.priority)
                ? Math.max(current.priority, data.priority ?? 100)
                : (data.priority ?? 100);
            const mergedLookbackDays =
              isExistingActiveRow &&
              typeof current.lookbackDays === 'number' &&
              Number.isFinite(current.lookbackDays)
                ? Math.max(current.lookbackDays, data.lookbackDays)
                : data.lookbackDays;
            const mergedAvailableAt =
              current.status === 'SCHEDULED' &&
              current.availableAt instanceof Date &&
              Number.isFinite(current.availableAt.getTime()) &&
              current.availableAt < data.availableAt
                ? current.availableAt
                : data.availableAt;
            const mergedAffectedPipelines = isExistingActiveRow
              ? mergeStringArrays(
                  current.affectedPipelines,
                  data.affectedPipelines,
                )
              : mergeStringArrays([], data.affectedPipelines);
            const mergedTriggerPayload = mergeTriggerPayloads(
              isExistingActiveRow ? current.triggerPayload : null,
              data.triggerPayload,
              effectiveTrigger,
            );
            const job = await tx.activityRecomputeJob.update({
              where: { id: current.id },
              data: {
                ...data,
                dedupeKey,
                status: 'SCHEDULED',
                attempts: 0,
                lastError: null,
                lastErrorCode: null,
                replayCheckpoint: Prisma.DbNull,
                lockToken: null,
                leaseExpiresAt: null,
                startedAt: null,
                completedAt: null,
                recomputeFrom: mergedRecomputeFrom,
                recomputeTo: mergedRecomputeTo,
                priority: mergedPriority,
                lookbackDays: mergedLookbackDays,
                availableAt: mergedAvailableAt,
                affectedPipelines: mergedAffectedPipelines,
                triggerPayload: mergedTriggerPayload,
              },
            });
            return { scheduled: true as const, job };
          }
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          maxWait: 10_000,
          timeout: 10_000,
        },
      ),
    );
  }

  async scheduleFitnessMetricChangeRecompute(
    args: ScheduleFitnessMetricChangeArgs,
  ) {
    const changedTimes = args.changedTimes.filter(Number.isFinite);
    if (changedTimes.length === 0) {
      return { scheduled: false, reason: 'no_changes' as const };
    }

    const policy = await this.userService.getActivityRecomputePolicyForUser(
      args.userId,
    );
    const lookbackDays = policy.lookbackDays;
    const now = new Date();
    // 套餐 lookback 只保留为主动增强能力与审计信息。已接受的 MANUAL
    // 指标变更必须从其真实生效时刻重放，否则会制造同一用户时间线不一致。
    const recomputeFrom = new Date(Math.min(...changedTimes));
    // Cross-metric projections can propagate past a later same-type MANUAL
    // point (for example MAX_HR affects VO2Max and load). Scan the complete
    // suffix; dependency fingerprints prevent unnecessary Parquet reads.
    // Clamp recomputeTo >= recomputeFrom so future-dated or east-of-UTC local-day
    // midnight metrics never persist an inverted range.
    const recomputeTo = new Date(
      Math.max(now.getTime(), recomputeFrom.getTime()),
    );

    const timezoneName = await this.getUserTimezone(args.userId);
    const availableAt = this.nextNightlyAvailableAt(now, timezoneName);
    const scheduledLocalDay = dayjs(availableAt)
      .tz(timezoneName)
      .format('YYYY-MM-DD');
    const sport = args.sportType ?? 'ALL';
    // Executor always performs a full cross-metric/cross-sport chronological
    // replay, so coalesce all metric and context invalidations per user and
    // scheduled local day (with `:followup` preserved when RUNNING).
    const dedupeKey = ['fitness-timeline', args.userId, scheduledLocalDay].join(
      ':',
    );
    const changedInstants = [...changedTimes]
      .sort((a, b) => a - b)
      .map((t) => new Date(t).toISOString());

    const payload = {
      schemaVersion: 1,
      originalType: args.originalType,
      changedInstants,
      timezone: timezoneName,
      entitlement: policy.entitlement,
    };

    const data: Prisma.ActivityRecomputeJobUncheckedCreateInput = {
      dedupeKey,
      userId: args.userId,
      reason: 'FITNESS_METRIC_CHANGED',
      metricType: args.metricType,
      sportType: args.sportType,
      affectedPipelines: this.affectedPipelines(args.metricType),
      recomputeFrom,
      recomputeTo,
      lookbackDays,
      status: 'SCHEDULED' as const,
      availableAt,
      priority: 100,
      replayCheckpoint: Prisma.DbNull,
      attempts: 0,
      maxAttempts:
        this.configService.get<number>('activityRecomputeWorker.maxAttempts') ??
        3,
      lastError: null,
      triggerSource: 'manual_fitness_metric',
      triggerPayload: payload,
      startedAt: null,
      completedAt: null,
    };

    const result = await this.upsertScheduledJob(data, {
      reason: 'FITNESS_METRIC_CHANGED',
      metricType: args.metricType,
      sportType: sport,
      originalType: args.originalType,
      changedInstants,
    });
    if (!result.scheduled) return result;
    const job = result.job;

    this.logger.log(
      `[活动复算] 已创建夜间任务：任务ID=${job.id}, 用户ID=${args.userId}, 类型=${args.metricType}, 运动类型=${sport}, 回溯天数=${lookbackDays}, availableAt=${availableAt.toISOString()}`,
    );
    return { scheduled: true, job };
  }

  async scheduleContextChangeRecompute(args: ScheduleContextChangeArgs) {
    const changedTimes = args.changedTimes.filter(Number.isFinite);
    if (changedTimes.length === 0) {
      return { scheduled: false, reason: 'no_changes' as const };
    }
    const policy = await this.userService.getActivityRecomputePolicyForUser(
      args.userId,
    );
    const now = new Date();
    const timezoneName = await this.getUserTimezone(args.userId);
    const availableAt = this.nextNightlyAvailableAt(now, timezoneName);
    const scheduledLocalDay = dayjs(availableAt)
      .tz(timezoneName)
      .format('YYYY-MM-DD');
    const sport = args.sportType ?? 'ALL';
    const dedupeKey = ['fitness-timeline', args.userId, scheduledLocalDay].join(
      ':',
    );
    const zonePipelines: Record<
      Exclude<FitnessContextRecomputeType, 'PROFILE'>,
      string[]
    > = {
      ZONE_HEART_RATE: ['HEART_RATE_ANALYSIS', 'FITNESS_SNAPSHOT'],
      ZONE_POWER: ['POWER_ANALYSIS', 'TRAINING_LOAD', 'FITNESS_SNAPSHOT'],
      ZONE_PACE: ['PACE_ANALYSIS', 'FITNESS_SNAPSHOT'],
    };
    const affectedPipelines =
      args.contextType === 'PROFILE'
        ? [
            'PROFILE',
            'HEART_RATE_ANALYSIS',
            'TRAINING_LOAD',
            'FITNESS_SNAPSHOT',
          ]
        : zonePipelines[args.contextType];
    const recomputeFrom = new Date(Math.min(...changedTimes));
    const recomputeTo = new Date(
      Math.max(now.getTime(), recomputeFrom.getTime()),
    );
    const changedInstants = [...changedTimes]
      .sort((left, right) => left - right)
      .map((value) => new Date(value).toISOString());
    const data: Prisma.ActivityRecomputeJobUncheckedCreateInput = {
      dedupeKey,
      userId: args.userId,
      reason: 'FITNESS_CONTEXT_CHANGED',
      metricType: args.contextType,
      sportType: args.sportType,
      affectedPipelines,
      recomputeFrom,
      recomputeTo,
      lookbackDays: policy.lookbackDays,
      status: 'SCHEDULED',
      availableAt,
      priority: 100,
      replayCheckpoint: Prisma.DbNull,
      attempts: 0,
      maxAttempts:
        this.configService.get<number>('activityRecomputeWorker.maxAttempts') ??
        3,
      lastError: null,
      triggerSource: 'fitness_context_change',
      triggerPayload: {
        changedInstants,
        timezone: timezoneName,
        entitlement: policy.entitlement,
        ...(args.triggerPayload ?? {}),
        schemaVersion: 1,
      } as Prisma.InputJsonValue,
      startedAt: null,
      completedAt: null,
    };
    const result = await this.upsertScheduledJob(data, {
      reason: 'FITNESS_CONTEXT_CHANGED',
      metricType: args.contextType,
      sportType: sport,
      changedInstants,
    });
    if (result.scheduled) {
      this.logger.log(
        `[活动复算] 已创建上下文变更任务：任务ID=${result.job.id}, 用户ID=${args.userId}, 类型=${args.contextType}, 运动类型=${sport}`,
      );
    }
    return result;
  }
}
