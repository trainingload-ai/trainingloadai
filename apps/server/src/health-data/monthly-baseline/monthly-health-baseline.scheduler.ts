import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { HealthMetricType, Prisma } from '@prisma/client';
import { CronJob } from 'cron';
import dayjs = require('dayjs');
import utc = require('dayjs/plugin/utc');
import timezonePlugin = require('dayjs/plugin/timezone');
import { HealthDataRepository } from '@/health-data/persistence/health-data.repository';
import { PrismaService } from '@/prisma/prisma.service';
import { AthleteClockService } from '@/timezone/athlete-clock.service';
import {
  isMonthlyBaselineDueForUser,
  MONTHLY_BASELINE_WINDOW_DAYS,
} from './monthly-health-baseline.algorithm';
import { MonthlyHealthBaselineService } from './monthly-health-baseline.service';

dayjs.extend(utc);
dayjs.extend(timezonePlugin);

const DEFAULT_SYNC_CRON = '15 * * * *';
const DEFAULT_TARGET_LOCAL_HOUR = 3;
const DEFAULT_BATCH_SIZE = 100;
const DEFAULT_MAX_USERS_PER_RUN = 1000;
const CANDIDATE_LOOKBACK_DAYS = MONTHLY_BASELINE_WINDOW_DAYS + 2;

export type MonthlyBaselineBatchResult = {
  scanned: number;
  due: number;
  updatedUsers: number;
  skipped: number;
  failed: number;
};

function parseBoundedIntEnv(
  key: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = process.env[key];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

@Injectable()
export class MonthlyHealthBaselineSchedulerService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(
    MonthlyHealthBaselineSchedulerService.name,
  );
  private job: CronJob | null = null;
  private running = false;
  private lastHeartbeatUtcDate: string | null = null;
  /** Window-scoped cursor so capped runs advance across all candidate users (MB03). */
  private windowCursor: { windowKey: string; userId: string | null } = {
    windowKey: '',
    userId: null,
  };

  constructor(
    private readonly health: HealthDataRepository,
    private readonly athleteClock: AthleteClockService,
    private readonly baseline: MonthlyHealthBaselineService,
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  private utcHourWindowKey(now: Date): string {
    return now.toISOString().slice(0, 13);
  }

  private async fetchDistinctCandidateUserIds(args: {
    cutoffDate: Date;
    cursorUserId: string | null;
    pageSize: number;
  }): Promise<string[]> {
    if (this.prisma && typeof this.prisma.$queryRaw === 'function') {
      const rows = await this.prisma.$queryRaw<Array<{ user_id: string }>>(
        Prisma.sql`
          SELECT DISTINCT user_id
          FROM t_user_daily_health_metric
          WHERE metric_type IN (
            ${HealthMetricType.RESTING_HEART_RATE_BPM}::"enum_health_metric_type",
            ${HealthMetricType.BODY_MASS_KG}::"enum_health_metric_type"
          )
            AND date >= ${args.cutoffDate}
            AND value IS NOT NULL
            ${
              args.cursorUserId
                ? Prisma.sql`AND user_id > ${args.cursorUserId}`
                : Prisma.empty
            }
          ORDER BY user_id ASC
          LIMIT ${args.pageSize}
        `,
      );
      return rows.map((row) => row.user_id);
    }

    const rows = await this.health.dailyMetrics().findMany({
      where: {
        metricType: {
          in: [
            HealthMetricType.RESTING_HEART_RATE_BPM,
            HealthMetricType.BODY_MASS_KG,
          ],
        },
        date: { gte: args.cutoffDate },
        value: { not: null },
        ...(args.cursorUserId ? { userId: { gt: args.cursorUserId } } : {}),
      },
      distinct: ['userId'],
      orderBy: { userId: 'asc' },
      take: args.pageSize,
      select: { userId: true },
    });
    return rows.map((row) => row.userId);
  }

  onModuleInit(): void {
    if (!this.isEnabled()) {
      return;
    }
    this.startJob();
  }

  onModuleDestroy(): void {
    this.stopJob();
  }

  isEnabled(): boolean {
    const raw =
      process.env.MONTHLY_HEALTH_BASELINE_SYNC_ENABLED?.trim().toLowerCase();
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return process.env.NODE_ENV !== 'test';
  }

  private startJob(): void {
    if (this.job) return;
    const cronTime =
      process.env.MONTHLY_HEALTH_BASELINE_SYNC_CRON?.trim() ||
      DEFAULT_SYNC_CRON;
    try {
      this.job = CronJob.from({
        cronTime,
        onTick: () => void this.handleTick(),
        start: true,
      });
      const targetLocalHour = parseBoundedIntEnv(
        'MONTHLY_HEALTH_BASELINE_LOCAL_HOUR',
        DEFAULT_TARGET_LOCAL_HOUR,
        0,
        23,
      );
      this.logger.log(
        `[MonthlyBaseline] Scheduler started cron="${cronTime}" targetLocalHour=${targetLocalHour}`,
      );
    } catch (error) {
      this.stopJob();
      this.logger.error(
        `[MonthlyBaseline] Failed to register cron schedule="${cronTime}": ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private stopJob(): void {
    if (!this.job) return;
    this.job.stop();
    this.job = null;
  }

  async handleTick(): Promise<MonthlyBaselineBatchResult | null> {
    if (!this.isEnabled()) {
      return null;
    }
    if (this.running) {
      this.logger.debug(
        '[MonthlyBaseline] Previous batch still running; skipping tick',
      );
      return null;
    }
    this.running = true;
    try {
      return await this.runBatch(new Date());
    } catch (error) {
      this.logger.error(
        `[MonthlyBaseline] Batch tick failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    } finally {
      this.running = false;
    }
  }

  async runBatch(
    now: Date = new Date(),
    options?: {
      targetLocalHour?: number;
      batchSize?: number;
      maxUsers?: number;
    },
  ): Promise<MonthlyBaselineBatchResult> {
    const targetLocalHour =
      options?.targetLocalHour ??
      parseBoundedIntEnv(
        'MONTHLY_HEALTH_BASELINE_LOCAL_HOUR',
        DEFAULT_TARGET_LOCAL_HOUR,
        0,
        23,
      );
    const batchSize =
      options?.batchSize ??
      parseBoundedIntEnv(
        'MONTHLY_HEALTH_BASELINE_BATCH_SIZE',
        DEFAULT_BATCH_SIZE,
        1,
        500,
      );
    const maxUsers =
      options?.maxUsers ??
      parseBoundedIntEnv(
        'MONTHLY_HEALTH_BASELINE_MAX_USERS_PER_RUN',
        DEFAULT_MAX_USERS_PER_RUN,
        1,
        10_000,
      );

    const cutoffDate = new Date(
      Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate() - CANDIDATE_LOOKBACK_DAYS,
      ),
    );

    const windowKey = this.utcHourWindowKey(now);
    let cursorUserId: string | null =
      this.windowCursor.windowKey === windowKey
        ? this.windowCursor.userId
        : null;
    let scanned = 0;
    let due = 0;
    let updatedUsers = 0;
    let skipped = 0;
    let failed = 0;
    let reachedEnd = false;

    while (scanned < maxUsers) {
      const remaining = maxUsers - scanned;
      const pageSize = Math.min(batchSize, remaining);
      const userIds = await this.fetchDistinctCandidateUserIds({
        cutoffDate,
        cursorUserId,
        pageSize,
      });

      if (userIds.length === 0) {
        reachedEnd = true;
        break;
      }

      for (const userId of userIds) {
        scanned += 1;
        cursorUserId = userId;
        try {
          const clock = await this.athleteClock.resolve({
            userId,
            instant: now,
          });
          const localHour = dayjs(now).tz(clock.timezone).hour();
          if (localHour !== targetLocalHour) {
            skipped += 1;
            continue;
          }

          const lastDates = clock.localDate.endsWith('-01')
            ? []
            : await this.baseline.getLastCalibrationLocalDates(
                userId,
                clock.timezone,
              );

          const isDue = isMonthlyBaselineDueForUser({
            localDate: clock.localDate,
            localHour,
            targetLocalHour,
            lastCalibratedLocalDates: lastDates,
          });
          if (!isDue) {
            skipped += 1;
            continue;
          }

          due += 1;
          const result = await this.baseline.calibrateUser(userId, now);
          if (result.updatedMetrics.length > 0) {
            updatedUsers += 1;
          } else {
            skipped += 1;
          }
        } catch (error) {
          failed += 1;
          this.logger.error(
            `[MonthlyBaseline] Failed for userId=${userId}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }

      if (userIds.length < pageSize) {
        reachedEnd = true;
        break;
      }
    }

    this.windowCursor = {
      windowKey,
      userId: reachedEnd ? null : cursorUserId,
    };

    if (due > 0 || failed > 0) {
      this.logger.log(
        `[MonthlyBaseline] Batch completed scanned=${scanned} due=${due} updatedUsers=${updatedUsers} skipped=${skipped} failed=${failed}`,
      );
    } else {
      const utcDate = now.toISOString().slice(0, 10);
      if (now.getUTCHours() === 0 && this.lastHeartbeatUtcDate !== utcDate) {
        this.lastHeartbeatUtcDate = utcDate;
        this.logger.log(
          `[MonthlyBaseline] Daily heartbeat scanned=${scanned} due=${due} skipped=${skipped} failed=${failed}`,
        );
      } else {
        this.logger.debug(
          `[MonthlyBaseline] Batch idle scanned=${scanned} due=${due} skipped=${skipped} failed=${failed}`,
        );
      }
    }

    return { scanned, due, updatedUsers, skipped, failed };
  }
}
