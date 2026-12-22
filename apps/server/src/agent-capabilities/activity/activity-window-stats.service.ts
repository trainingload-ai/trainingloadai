import { randomUUID } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { activityParquetFileDelegate } from '@/sensor/persistence/sensor-file.repository';
import {
  defaultDuckDBOptions,
  loadDuckDBModule,
} from '@/runtime/duckdb-runtime';
import {
  STORAGE_PORT,
  type StoragePort,
} from '@/storage/storage.port';

export type ActivityStreamSample = {
  elapsedSec: number;
  paused?: boolean;
  distanceMeters: number | null;
  powerWatts: number | null;
  heartRateBpm: number | null;
  speedMps: number | null;
  cadence: number | null;
};

export type ActivityWindowSpec =
  | {
      label?: string;
      startSec: number;
      endSec: number;
    }
  | {
      label?: string;
      startMeters: number;
      endMeters: number;
    };

export type ActivityWindowStat = {
  index: number;
  label: string;
  mode: 'time' | 'distance';
  start: number;
  end: number;
  sampleCount: number;
  validCoveragePercent: number;
  durationSec: number | null;
  distanceMeters: number | null;
  avgPowerWatts: number | null;
  normalizedPowerWatts: number | null;
  avgHeartRateBpm: number | null;
  avgSpeedMetersPerSecond: number | null;
  avgPaceSecPerKm: number | null;
  avgCadence: number | null;
};

export type ActivityWindowDrift = {
  comparedFromLabel: string;
  comparedToLabel: string;
  powerFadePercent: number | null;
  paceFadePercent: number | null;
  heartRateDriftPercent: number | null;
  aerobicDecouplingPercent: number | null;
};

export type ActivitySampledPoint = {
  elapsedSec: number;
  distanceMeters: number | null;
  powerWatts: number | null;
  heartRateBpm: number | null;
  speedMps: number | null;
  cadence: number | null;
};

const MAX_SAMPLED_OVERVIEW_POINTS = 300;
export const MAX_PARQUET_ROWS = 86_400;

function round(value: number, digits = 1): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function mean(values: number[]): number | null {
  if (!values.length) return null;
  let total = 0;
  for (const v of values) total += v;
  return total / values.length;
}

/**
 * Computes Coggan-style 30-second rolling-average Normalized Power (NP) on ordered samples.
 * Returns null if fewer than 30 valid power samples exist.
 */
export function computeNormalizedPower(
  samples: readonly ActivityStreamSample[],
): number | null {
  const valid = samples.filter(
    (s) => s.powerWatts !== null && Number.isFinite(s.powerWatts) && s.powerWatts >= 0,
  );
  if (valid.length < 30) return null;

  const fourthPowers: number[] = [];
  let left = 0;
  let sum = 0;
  for (let right = 0; right < valid.length; right += 1) {
    sum += valid[right].powerWatts!;
    while (
      left < right &&
      valid[right].elapsedSec - valid[left].elapsedSec >= 30
    ) {
      sum -= valid[left].powerWatts!;
      left += 1;
    }
    const count = right - left + 1;
    const span = valid[right].elapsedSec - valid[left].elapsedSec;
    if (count >= 25 || span >= 29) {
      const rollingAvg = sum / count;
      fourthPowers.push(rollingAvg ** 4);
    }
  }
  if (!fourthPowers.length) return null;
  const avgFourth = mean(fourthPowers);
  if (avgFourth === null || avgFourth <= 0) return null;
  return round(avgFourth ** 0.25, 1);
}

function summarizeSlice(
  slice: readonly ActivityStreamSample[],
  meta: {
    index: number;
    label: string;
    mode: 'time' | 'distance';
    start: number;
    end: number;
  },
): ActivityWindowStat {
  const powers: number[] = [];
  const hrs: number[] = [];
  const speeds: number[] = [];
  const cadences: number[] = [];
  let validMetricSamples = 0;

  for (const s of slice) {
    const hasAny =
      (s.powerWatts !== null && s.powerWatts >= 0) ||
      (s.heartRateBpm !== null && s.heartRateBpm > 0) ||
      (s.speedMps !== null && s.speedMps >= 0) ||
      (s.cadence !== null && s.cadence >= 0);
    if (hasAny) validMetricSamples += 1;
    if (s.powerWatts !== null && Number.isFinite(s.powerWatts) && s.powerWatts >= 0) {
      powers.push(s.powerWatts);
    }
    if (
      s.heartRateBpm !== null &&
      Number.isFinite(s.heartRateBpm) &&
      s.heartRateBpm > 0
    ) {
      hrs.push(s.heartRateBpm);
    }
    if (s.speedMps !== null && Number.isFinite(s.speedMps) && s.speedMps >= 0) {
      speeds.push(s.speedMps);
    }
    if (s.cadence !== null && Number.isFinite(s.cadence) && s.cadence >= 0) {
      cadences.push(s.cadence);
    }
  }

  const first = slice[0];
  const last = slice.at(-1);
  const durationSec =
    first && last ? Math.max(0, round(last.elapsedSec - first.elapsedSec, 1)) : null;
  const firstDist = slice.find((s) => s.distanceMeters !== null)?.distanceMeters ?? null;
  const lastDist =
    [...slice].reverse().find((s) => s.distanceMeters !== null)?.distanceMeters ?? null;
  const distanceMeters =
    firstDist !== null && lastDist !== null && lastDist >= firstDist
      ? round(lastDist - firstDist, 1)
      : null;

  let expectedPoints = slice.length;
  if (meta.mode === 'time') {
    expectedPoints = Math.max(1, Math.round(meta.end - meta.start));
  }
  const validCoveragePercent =
    slice.length === 0
      ? 0
      : Math.min(
          100,
          round(
            (validMetricSamples / Math.max(slice.length, expectedPoints)) * 100,
            1,
          ),
        );

  const avgPower = mean(powers);
  const avgHr = mean(hrs);
  const avgSpeed = mean(speeds);
  const avgCadence = mean(cadences);
  const avgPaceSecPerKm =
    avgSpeed !== null && avgSpeed > 0.1 ? round(1000 / avgSpeed, 1) : null;

  return {
    index: meta.index,
    label: meta.label,
    mode: meta.mode,
    start: meta.start,
    end: meta.end,
    sampleCount: slice.length,
    validCoveragePercent,
    durationSec,
    distanceMeters,
    avgPowerWatts: avgPower !== null ? round(avgPower, 1) : null,
    normalizedPowerWatts: computeNormalizedPower(slice),
    avgHeartRateBpm: avgHr !== null ? round(avgHr, 1) : null,
    avgSpeedMetersPerSecond: avgSpeed !== null ? round(avgSpeed, 3) : null,
    avgPaceSecPerKm,
    avgCadence: avgCadence !== null ? round(avgCadence, 1) : null,
  };
}

function computeDriftBetween(
  first: ActivityWindowStat,
  last: ActivityWindowStat,
): ActivityWindowDrift {
  const pctChange = (a: number | null, b: number | null): number | null => {
    if (a === null || b === null || a <= 0) return null;
    return round(((b - a) / a) * 100, 1);
  };

  const powerFadePercent = pctChange(first.avgPowerWatts, last.avgPowerWatts);
  const paceFadePercent = pctChange(
    first.avgSpeedMetersPerSecond,
    last.avgSpeedMetersPerSecond,
  );
  const heartRateDriftPercent = pctChange(
    first.avgHeartRateBpm,
    last.avgHeartRateBpm,
  );

  // Aerobic decoupling: drop in output-per-heartbeat ratio (Pw:Hr or Pa:Hr)
  let aerobicDecouplingPercent: number | null = null;
  if (first.avgHeartRateBpm && last.avgHeartRateBpm) {
    const out1 = first.avgPowerWatts ?? first.avgSpeedMetersPerSecond;
    const out2 = last.avgPowerWatts ?? last.avgSpeedMetersPerSecond;
    if (out1 && out2 && out1 > 0 && out2 > 0) {
      const ef1 = out1 / first.avgHeartRateBpm;
      const ef2 = out2 / last.avgHeartRateBpm;
      aerobicDecouplingPercent = round(((ef1 - ef2) / ef1) * 100, 1);
    }
  }

  return {
    comparedFromLabel: first.label,
    comparedToLabel: last.label,
    powerFadePercent,
    paceFadePercent,
    heartRateDriftPercent,
    aerobicDecouplingPercent,
  };
}

export function downsampleOverview(
  samples: readonly ActivityStreamSample[],
  maxPoints = MAX_SAMPLED_OVERVIEW_POINTS,
): ActivitySampledPoint[] {
  const cap = Math.max(1, Math.min(maxPoints, MAX_SAMPLED_OVERVIEW_POINTS));
  if (samples.length <= cap) {
    return samples.map((s) => ({
      elapsedSec: round(s.elapsedSec, 1),
      distanceMeters: s.distanceMeters !== null ? round(s.distanceMeters, 1) : null,
      powerWatts: s.powerWatts !== null ? round(s.powerWatts, 1) : null,
      heartRateBpm: s.heartRateBpm !== null ? round(s.heartRateBpm, 1) : null,
      speedMps: s.speedMps !== null ? round(s.speedMps, 3) : null,
      cadence: s.cadence !== null ? round(s.cadence, 1) : null,
    }));
  }
  const bucketSize = samples.length / cap;
  const result: ActivitySampledPoint[] = [];
  for (let i = 0; i < cap; i += 1) {
    const startIdx = Math.floor(i * bucketSize);
    const endIdx = Math.max(startIdx + 1, Math.floor((i + 1) * bucketSize));
    const bucket = samples.slice(startIdx, endIdx);
    const mid = bucket[Math.floor(bucket.length / 2)] ?? bucket[0];
    const powers = bucket
      .map((s) => s.powerWatts)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const hrs = bucket
      .map((s) => s.heartRateBpm)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const speeds = bucket
      .map((s) => s.speedMps)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const cads = bucket
      .map((s) => s.cadence)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const avgP = mean(powers);
    const avgH = mean(hrs);
    const avgS = mean(speeds);
    const avgC = mean(cads);
    result.push({
      elapsedSec: round(mid.elapsedSec, 1),
      distanceMeters: mid.distanceMeters !== null ? round(mid.distanceMeters, 1) : null,
      powerWatts: avgP !== null ? round(avgP, 1) : null,
      heartRateBpm: avgH !== null ? round(avgH, 1) : null,
      speedMps: avgS !== null ? round(avgS, 3) : null,
      cadence: avgC !== null ? round(avgC, 1) : null,
    });
  }
  return result;
}

/**
 * Pure deterministic window statistics kernel.
 * Never exposes GPS coordinates or raw full-resolution sensor streams.
 */
export function computeActivityWindowStats(
  samples: readonly ActivityStreamSample[],
  windows: readonly ActivityWindowSpec[],
  options: { includeSampledOverview?: boolean } = {},
): {
  totalSamples: number;
  totalDurationSec: number;
  totalDistanceMeters: number | null;
  windows: ActivityWindowStat[];
  drift: ActivityWindowDrift | null;
  sampledOverview?: ActivitySampledPoint[];
} {
  const ordered = [...samples].sort((a, b) => a.elapsedSec - b.elapsedSec);
  const totalSamples = ordered.length;
  const totalDurationSec =
    ordered.length >= 2
      ? Math.max(0, round(ordered.at(-1)!.elapsedSec - ordered[0].elapsedSec, 1))
      : 0;
  const distances = ordered
    .map((s) => s.distanceMeters)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const totalDistanceMeters =
    distances.length >= 2
      ? Math.max(0, round(distances.at(-1)! - distances[0], 1))
      : null;

  const computedWindows = windows.map((spec, index) => {
    if ('startSec' in spec) {
      const slice = ordered.filter(
        (s) => s.elapsedSec >= spec.startSec && s.elapsedSec <= spec.endSec,
      );
      return summarizeSlice(slice, {
        index,
        label: spec.label ?? `W${index + 1} (${spec.startSec}-${spec.endSec}s)`,
        mode: 'time',
        start: spec.startSec,
        end: spec.endSec,
      });
    }
    const slice = ordered.filter(
      (s) =>
        s.distanceMeters !== null &&
        s.distanceMeters >= spec.startMeters &&
        s.distanceMeters <= spec.endMeters,
    );
    return summarizeSlice(slice, {
      index,
      label:
        spec.label ?? `W${index + 1} (${spec.startMeters}-${spec.endMeters}m)`,
      mode: 'distance',
      start: spec.startMeters,
      end: spec.endMeters,
    });
  });

  // Compute drift between first and last equal-span windows (within 20% tolerance),
  // or between first half and second half when only 1 window is requested.
  let drift: ActivityWindowDrift | null = null;
  if (computedWindows.length >= 2) {
    const first = computedWindows[0];
    const last = computedWindows.at(-1)!;
    const span1 = first.end - first.start;
    const span2 = last.end - last.start;
    const comparable =
      first.mode === last.mode &&
      span1 > 0 &&
      span2 > 0 &&
      Math.abs(span1 - span2) / Math.max(span1, span2) <= 0.2;
    if (comparable && first.sampleCount > 0 && last.sampleCount > 0) {
      drift = computeDriftBetween(first, last);
    }
  } else if (computedWindows.length === 1 && computedWindows[0].sampleCount >= 4) {
    const only = windows[0];
    if ('startSec' in only) {
      const mid = (only.startSec + only.endSec) / 2;
      const firstHalf = summarizeSlice(
        ordered.filter(
          (s) => s.elapsedSec >= only.startSec && s.elapsedSec <= mid,
        ),
        {
          index: 0,
          label: `${computedWindows[0].label} (1st half)`,
          mode: 'time',
          start: only.startSec,
          end: mid,
        },
      );
      const secondHalf = summarizeSlice(
        ordered.filter(
          (s) => s.elapsedSec > mid && s.elapsedSec <= only.endSec,
        ),
        {
          index: 1,
          label: `${computedWindows[0].label} (2nd half)`,
          mode: 'time',
          start: mid,
          end: only.endSec,
        },
      );
      if (firstHalf.sampleCount > 0 && secondHalf.sampleCount > 0) {
        drift = computeDriftBetween(firstHalf, secondHalf);
      }
    } else {
      const mid = (only.startMeters + only.endMeters) / 2;
      const firstHalf = summarizeSlice(
        ordered.filter(
          (s) =>
            s.distanceMeters !== null &&
            s.distanceMeters >= only.startMeters &&
            s.distanceMeters <= mid,
        ),
        {
          index: 0,
          label: `${computedWindows[0].label} (1st half)`,
          mode: 'distance',
          start: only.startMeters,
          end: mid,
        },
      );
      const secondHalf = summarizeSlice(
        ordered.filter(
          (s) =>
            s.distanceMeters !== null &&
            s.distanceMeters > mid &&
            s.distanceMeters <= only.endMeters,
        ),
        {
          index: 1,
          label: `${computedWindows[0].label} (2nd half)`,
          mode: 'distance',
          start: mid,
          end: only.endMeters,
        },
      );
      if (firstHalf.sampleCount > 0 && secondHalf.sampleCount > 0) {
        drift = computeDriftBetween(firstHalf, secondHalf);
      }
    }
  }

  return {
    totalSamples,
    totalDurationSec,
    totalDistanceMeters,
    windows: computedWindows,
    drift,
    ...(options.includeSampledOverview
      ? { sampledOverview: downsampleOverview(ordered) }
      : {}),
  };
}

@Injectable()
export class ActivityWindowStatsService {
  private readonly logger = new Logger(ActivityWindowStatsService.name);

  constructor(
    @Optional() private readonly prisma?: PrismaService,
    @Optional() @Inject(STORAGE_PORT) private readonly storage?: StoragePort,
  ) {}

  /**
   * Reads non-GPS physiological stream columns from the activity's stored Parquet file.
   * Returns `null` when no record stream exists (manual entry or summary-only import).
   */
  async readNonGpsStream(
    activityId: number,
  ): Promise<ActivityStreamSample[] | null> {
    if (!this.prisma || !this.storage) return null;
    const parquet = await activityParquetFileDelegate(this.prisma)
      ?.findFirst({
        where: { activityId, type: 'record' },
        select: { parquetPath: true, pointCount: true },
      })
      .catch(() => null);
    if (!parquet?.parquetPath || parquet.pointCount <= 0) {
      return null;
    }

    const tempPath = join(
      tmpdir(),
      `tl-mcp-window-${activityId}-${randomUUID()}.parquet`,
    );
    try {
      await this.storage.copyFileToPath(
        parquet.parquetPath,
        tempPath,
        'private',
      );
      return await this.queryParquetWithDuckDb(tempPath);
    } catch (error) {
      this.logger.warn(
        `Unable to read activity stream parquet for activity ${activityId}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
      return null;
    } finally {
      await fsp.rm(tempPath, { force: true }).catch(() => undefined);
    }
  }

  private async queryParquetWithDuckDb(
    localPath: string,
  ): Promise<ActivityStreamSample[]> {
    const duckdb = await loadDuckDBModule();
    const instance = await duckdb.DuckDBInstance.create(
      ':memory:',
      defaultDuckDBOptions(),
    );
    try {
      const connection = await instance.connect();
      try {
        const escaped = localPath.replace(/'/g, "''");
        const describeReader = await connection.runAndReadAll(
          `DESCRIBE SELECT * FROM read_parquet('${escaped}')`,
        );
        const available = new Set<string>();
        for (const row of describeReader.getRows()) {
          if (typeof row[0] === 'string') available.add(row[0]);
        }

        if (!available.has('timestamp')) {
          return [];
        }

        const numCol = (name: string) =>
          available.has(name) ? `try_cast("${name}" AS DOUBLE)` : 'NULL';
        const speedExpr = available.has('enhancedSpeed')
          ? available.has('speed')
            ? 'COALESCE(try_cast("enhancedSpeed" AS DOUBLE), try_cast("speed" AS DOUBLE))'
            : 'try_cast("enhancedSpeed" AS DOUBLE)'
          : numCol('speed');

        // Intentionally NEVER selects positionLat / positionLong / GPS coordinates.
        const reader = await connection.runAndReadAll(`
          SELECT
            epoch_ms(try_cast("timestamp" AS TIMESTAMP)) / 1000.0 AS epochSec,
            ${numCol('distance')} AS distanceMeters,
            ${numCol('power')} AS powerWatts,
            ${numCol('heartRate')} AS heartRateBpm,
            ${speedExpr} AS speedMps,
            ${numCol('cadence')} AS cadence,
            ${available.has('paused') ? 'try_cast("paused" AS BOOLEAN)' : available.has('isPaused') ? 'try_cast("isPaused" AS BOOLEAN)' : available.has('timerRunning') ? 'NOT try_cast("timerRunning" AS BOOLEAN)' : 'NULL'} AS paused
          FROM read_parquet('${escaped}')
          WHERE try_cast("timestamp" AS TIMESTAMP) IS NOT NULL
          ORDER BY try_cast("timestamp" AS TIMESTAMP) ASC
          LIMIT ${MAX_PARQUET_ROWS}
        `);
        const rows = reader.getRows();
        if (!rows.length) return [];

        let baseEpoch: number | null = null;
        const samples: ActivityStreamSample[] = [];
        for (const row of rows) {
          const epoch = row[0] == null ? null : Number(row[0]);
          if (epoch === null || !Number.isFinite(epoch)) continue;
          if (baseEpoch === null) baseEpoch = epoch;
          const toNum = (v: unknown) => {
            if (v === null || v === undefined) return null;
            const n = Number(v);
            return Number.isFinite(n) ? n : null;
          };
          samples.push({
            elapsedSec: Math.max(0, epoch - baseEpoch),
            paused: typeof row[6] === 'boolean' ? row[6] : undefined,
            distanceMeters: toNum(row[1]),
            powerWatts: toNum(row[2]),
            heartRateBpm: toNum(row[3]),
            speedMps: toNum(row[4]),
            cadence: toNum(row[5]),
          });
        }
        return samples;
      } finally {
        connection.closeSync();
      }
    } finally {
      instance.closeSync();
    }
  }
}
