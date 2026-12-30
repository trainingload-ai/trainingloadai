import { Injectable, Logger } from '@nestjs/common';
import type { CanonicalActivityRecord, MetricsContext } from '../context';
import type { MetricsTask } from '../task';
import { SensorDataService } from '@/sensor/sensor-data.service';
import { detectSampleSec } from '@/algorithm/utils';
import { sanitizeCanonicalActivityRecords } from '@/algorithm/sensor-signal-sanitization';
import { PrismaService } from '@/prisma/prisma.service';

/**
 * Hard ceiling on rows loaded per activity during metrics bootstrap.
 * Aligned with SensorDataService.readRecordSeries's 120,001 row validator and
 * ActivitySeriesQueryService's 120,000 chart cap: covers 33.3 hours at 1 Hz
 * while preventing malformed multi-million-row Parquet files from exhausting
 * the Node.js heap.
 */
export const MAX_BOOTSTRAP_RECORD_ROWS = 120_000;

/**
 * 统一拉取并归一化活动 records（canonical 形式）。
 * 目标：避免每个 task 各自打 parquet IO；后续 task 只做 map/filter 纯计算。
 */
@Injectable()
export class RecordsBootstrapTask implements MetricsTask {
  key = 'recordsBootstrap' as const;

  private readonly logger = new Logger(RecordsBootstrapTask.name);

  constructor(
    private readonly sensorDataService: SensorDataService,
    private readonly prisma: PrismaService,
  ) {}

  async pre(ctx: MetricsContext) {
    const activity = ctx.inputs.activity;
    if (!activity?.id) return ctx;
    const sportType = activity.sportType ?? ctx.inputs.sportType;
    if (ctx.inputs.canonicalRecords) {
      const sanitizedCanonical = sanitizeCanonicalActivityRecords(
        ctx.inputs.canonicalRecords,
        sportType,
      );
      const sampleSec =
        ctx.cache.sampleSec ??
        (sanitizedCanonical.length > 0
          ? detectSampleSec(sanitizedCanonical)
          : undefined);
      return {
        ...ctx,
        inputs: {
          ...ctx.inputs,
          canonicalRecords: sanitizedCanonical,
        },
        cache: {
          ...ctx.cache,
          sampleSec,
        },
      };
    }

    try {
      const fields = [
        'distance',
        'speed',
        'enhancedSpeed',
        'heartRate',
        'power',
        'calculatedPower',
        'cadence',
        'grade',
        'altitude',
        'enhancedAltitude',
        'gap',
        'aePace',
      ] as const;

      const rows = await this.sensorDataService.getRecordSeriesMulti(
        activity.id,
        [...fields],
        activity.timezone,
        MAX_BOOTSTRAP_RECORD_ROWS,
      );

      if (rows && rows.length >= MAX_BOOTSTRAP_RECORD_ROWS) {
        this.logger.warn(
          `[recordsBootstrap] Reached bootstrap row cap activityId=${activity.id} maxRows=${MAX_BOOTSTRAP_RECORD_ROWS}`,
        );
      }

      const rawCanonical: CanonicalActivityRecord[] =
        rows?.map((r) => ({
          time: r.time,
          tMs: new Date(r.time).getTime(),
          distance:
            r.distance == null || r.distance === ''
              ? undefined
              : Number(r.distance),
          speed: r.speed ?? undefined,
          enhancedSpeed: r.enhancedSpeed ?? undefined,
          heartRate: r.heartRate ?? undefined,
          power: r.power ?? undefined,
          calculatedPower: r.calculatedPower ?? undefined,
          cadence: r.cadence ?? undefined,
          grade: r.grade ?? undefined,
          altitude: r.altitude ?? undefined,
          enhancedAltitude: r.enhancedAltitude ?? undefined,
          gap: r.gap ?? undefined,
          aePace: r.aePace ?? undefined,
        })) ?? [];

      const canonical = sanitizeCanonicalActivityRecords(
        rawCanonical,
        sportType,
      );

      // 计算采样间隔（单位：秒）
      const sampleSec =
        ctx.cache.sampleSec ??
        (rows && rows.length > 0 ? detectSampleSec(rows) : undefined);

      return {
        ...ctx,
        inputs: {
          ...ctx.inputs,
          canonicalRecords: canonical,
        },
        cache: {
          ...ctx.cache,
          sampleSec,
        },
      };
    } catch (e) {
      this.logger.warn(
        `[recordsBootstrap] 引导记录失败，活动ID=${activity.id}：${
          e instanceof Error ? e.message : String(e)
        }`,
      );
      throw e;
    }
  }

  async exec(ctx: MetricsContext) {
    return ctx;
  }

  async post(ctx: MetricsContext) {
    const activity = ctx.inputs.activity;
    const sampleSec = ctx.cache.sampleSec;
    if (
      !activity?.id ||
      sampleSec == null ||
      !Number.isFinite(sampleSec) ||
      sampleSec <= 0
    ) {
      return ctx;
    }

    try {
      await (ctx.persistenceTx ?? this.prisma).$executeRaw`
        UPDATE "t_activity"
        SET "sample_sec" = ${sampleSec}
        WHERE "id" = ${activity.id}
      `;
    } catch (e) {
      // PostgreSQL aborts the entire transaction after a failed statement.
      // Preserve the original error so Replay can roll back and retry safely.
      if (ctx.persistenceTx) throw e;
      this.logger.warn(
        `[recordsBootstrap] 保存 sampleSec 失败，活动ID=${activity.id}，sampleSec=${sampleSec}：${
          e instanceof Error ? e.message : String(e)
        }`,
      );
    }
    return ctx;
  }
}
