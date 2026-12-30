import { Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { SensorDataService } from '@/sensor/sensor-data.service';
import { resampleObservedPower } from '@/algorithm/coggan';
import { computeNormalizedRollingValue } from '@/algorithm/time-series-metrics';
import {
  computeAerobicDecoupling,
  computeWindowEfficiencyFactor,
} from '@/algorithm/AerobicDecoupling';
import type { SensorData } from '@/analyze/analyze.interface';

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
 * Computes Coggan 30-second rolling-average Normalized Power (NP) using the
 * shared 1Hz observed-timeline kernel (`resampleObservedPower` +
 * `computeNormalizedRollingValue`) so MCP window stats match `t_activity_coggan`.
 */
export function computeNormalizedPower(
  samples: readonly ActivityStreamSample[],
): number | null {
  const timedPowerSamples = samples.map((s) => ({
    tMs: s.elapsedSec * 1000,
    power:
      s.powerWatts !== null &&
      Number.isFinite(s.powerWatts) &&
      s.powerWatts >= 0
        ? s.powerWatts
        : null,
  }));
  if (timedPowerSamples.length === 0) return null;

  const timeline = resampleObservedPower(timedPowerSamples);
  if (timeline.coveredSeconds < 30) return null;

  const normalized = computeNormalizedRollingValue(timeline.values, 30);
  if (
    !Number.isFinite(normalized.value) ||
    normalized.value <= 0 ||
    normalized.completeWindows === 0
  ) {
    return null;
  }
  return round(normalized.value, 1);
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
    if (
      s.powerWatts !== null &&
      Number.isFinite(s.powerWatts) &&
      s.powerWatts >= 0
    ) {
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
    first && last
      ? Math.max(0, round(last.elapsedSec - first.elapsedSec, 1))
      : null;
  const firstDist =
    slice.find((s) => s.distanceMeters !== null)?.distanceMeters ?? null;
  const lastDist =
    [...slice].reverse().find((s) => s.distanceMeters !== null)
      ?.distanceMeters ?? null;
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

function toDecouplingSensorData(
  samples: readonly ActivityStreamSample[],
  offsetMs = 0,
): SensorData[] {
  const baseSec = samples[0]?.elapsedSec ?? 0;
  return samples.map((s) => {
    const tMs = offsetMs + Math.max(0, s.elapsedSec - baseSec) * 1000;
    return {
      time: new Date(tMs).toISOString(),
      tMs,
      distance: s.distanceMeters != null ? String(s.distanceMeters) : '',
      heartRate: s.heartRateBpm ?? undefined,
      power: s.powerWatts ?? undefined,
      speed: s.speedMps ?? undefined,
    };
  });
}

function computeDriftBetween(
  first: ActivityWindowStat,
  last: ActivityWindowStat,
  slices?: {
    firstSlice: readonly ActivityStreamSample[];
    lastSlice: readonly ActivityStreamSample[];
    combinedSlice?: readonly ActivityStreamSample[];
  },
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

  // Delegate aerobic decoupling to the shared time-weighted algorithm kernel
  // (`computeAerobicDecoupling`) so MCP drift matches persisted Pw:Hr / Pa:Hr.
  let aerobicDecouplingPercent: number | null = null;
  const usePower =
    first.avgPowerWatts != null &&
    last.avgPowerWatts != null &&
    first.avgPowerWatts > 0 &&
    last.avgPowerWatts > 0;
  const metricKey: 'power' | 'speed' = usePower ? 'power' : 'speed';

  if (slices?.combinedSlice && slices.combinedSlice.length >= 2) {
    const decoupling = computeAerobicDecoupling(
      toDecouplingSensorData(slices.combinedSlice),
      metricKey,
      {
        warmUpSeconds: 0,
        minHalfCoveredSeconds: 1,
        minMetric: metricKey === 'power' ? 1 : 0.1,
      },
    );
    if (typeof decoupling === 'number' && Number.isFinite(decoupling)) {
      aerobicDecouplingPercent = round(decoupling, 1);
    }
  } else if (
    slices &&
    slices.firstSlice.length >= 2 &&
    slices.lastSlice.length >= 2
  ) {
    // Evaluate each window independently with the same time-weighted EF rules
    // as `computeAerobicDecoupling` so unequal-length windows never bleed into
    // each other across a concatenated midpoint.
    const efOptions = {
      minHr: 1,
      minMetric: metricKey === 'power' ? 1 : 0.1,
      minCoveredSeconds: 1,
    };
    const firstEf = computeWindowEfficiencyFactor(
      toDecouplingSensorData(slices.firstSlice),
      metricKey,
      efOptions,
    );
    const lastEf = computeWindowEfficiencyFactor(
      toDecouplingSensorData(slices.lastSlice),
      metricKey,
      efOptions,
    );
    if (
      typeof firstEf === 'number' &&
      firstEf > 0 &&
      typeof lastEf === 'number' &&
      lastEf > 0
    ) {
      aerobicDecouplingPercent = round(((firstEf - lastEf) / firstEf) * 100, 1);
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
      distanceMeters:
        s.distanceMeters !== null ? round(s.distanceMeters, 1) : null,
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
      distanceMeters:
        mid.distanceMeters !== null ? round(mid.distanceMeters, 1) : null,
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
      ? Math.max(
          0,
          round(ordered.at(-1)!.elapsedSec - ordered[0].elapsedSec, 1),
        )
      : 0;
  const distances = ordered
    .map((s) => s.distanceMeters)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const totalDistanceMeters =
    distances.length >= 2
      ? Math.max(0, round(distances.at(-1)! - distances[0], 1))
      : null;

  const windowSlices: ActivityStreamSample[][] = [];
  const computedWindows = windows.map((spec, index) => {
    if ('startSec' in spec) {
      const slice = ordered.filter(
        (s) => s.elapsedSec >= spec.startSec && s.elapsedSec <= spec.endSec,
      );
      windowSlices.push(slice);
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
    windowSlices.push(slice);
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
      drift = computeDriftBetween(first, last, {
        firstSlice: windowSlices[0],
        lastSlice: windowSlices[windowSlices.length - 1],
      });
    }
  } else if (
    computedWindows.length === 1 &&
    computedWindows[0].sampleCount >= 4
  ) {
    const only = windows[0];
    if ('startSec' in only) {
      const mid = (only.startSec + only.endSec) / 2;
      const firstHalfSlice = ordered.filter(
        (s) => s.elapsedSec >= only.startSec && s.elapsedSec <= mid,
      );
      const secondHalfSlice = ordered.filter(
        (s) => s.elapsedSec > mid && s.elapsedSec <= only.endSec,
      );
      const firstHalf = summarizeSlice(firstHalfSlice, {
        index: 0,
        label: `${computedWindows[0].label} (1st half)`,
        mode: 'time',
        start: only.startSec,
        end: mid,
      });
      const secondHalf = summarizeSlice(secondHalfSlice, {
        index: 1,
        label: `${computedWindows[0].label} (2nd half)`,
        mode: 'time',
        start: mid,
        end: only.endSec,
      });
      if (firstHalf.sampleCount > 0 && secondHalf.sampleCount > 0) {
        drift = computeDriftBetween(firstHalf, secondHalf, {
          firstSlice: firstHalfSlice,
          lastSlice: secondHalfSlice,
          combinedSlice: windowSlices[0],
        });
      }
    } else {
      const mid = (only.startMeters + only.endMeters) / 2;
      const firstHalfSlice = ordered.filter(
        (s) =>
          s.distanceMeters !== null &&
          s.distanceMeters >= only.startMeters &&
          s.distanceMeters <= mid,
      );
      const secondHalfSlice = ordered.filter(
        (s) =>
          s.distanceMeters !== null &&
          s.distanceMeters > mid &&
          s.distanceMeters <= only.endMeters,
      );
      const firstHalf = summarizeSlice(firstHalfSlice, {
        index: 0,
        label: `${computedWindows[0].label} (1st half)`,
        mode: 'distance',
        start: only.startMeters,
        end: mid,
      });
      const secondHalf = summarizeSlice(secondHalfSlice, {
        index: 1,
        label: `${computedWindows[0].label} (2nd half)`,
        mode: 'distance',
        start: mid,
        end: only.endMeters,
      });
      if (firstHalf.sampleCount > 0 && secondHalf.sampleCount > 0) {
        drift = computeDriftBetween(firstHalf, secondHalf, {
          firstSlice: firstHalfSlice,
          lastSlice: secondHalfSlice,
          combinedSlice: windowSlices[0],
        });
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
    @Optional() private readonly sensorData?: SensorDataService,
  ) {}

  /**
   * Reads non-GPS physiological stream columns through the shared
   * SensorDataService (singleton DuckDB + bounded local parquet-cache).
   * Returns `null` when no record stream exists (manual entry or summary-only import).
   */
  async readNonGpsStream(
    activityId: number,
  ): Promise<ActivityStreamSample[] | null> {
    if (!this.sensorData) return null;
    try {
      return await this.sensorData.getNonGpsStreamRecords(
        activityId,
        MAX_PARQUET_ROWS,
      );
    } catch (error) {
      this.logger.warn(
        `Unable to read activity stream parquet for activity ${activityId}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
      return null;
    }
  }

  /**
   * Fast path for whole-activity window requests that do not require sampled
   * overview or single-window split fade/drift metrics: reads persisted
   * Postgres aggregates (`t_activity`, `t_activity_coggan`,
   * `t_activity_parquet_file`) directly instead of opening Parquet.
   *
   * Falls back to `null` (shared `SensorDataService` stream computation) when:
   * - no record stream exists (`pointCount <= 0`, e.g. manual/summary-only);
   * - the requested window does not cover the full activity span including
   *   pauses (`Math.max(timerTime, elapsedTime) - 1`);
   * - single-window fade/drift metrics (`powerFadePercent`, `paceFadePercent`,
   *   `heartRateDriftPercent`) are required and `pointCount >= 4` (since those
   *   split metrics are not persisted on `t_activity`).
   */
  async tryReadPersistedWindowStats(
    activityId: number,
    windows: readonly ActivityWindowSpec[],
    options: {
      includeSampledOverview?: boolean;
      includeSingleWindowFadeAndDrift?: boolean;
    } = {},
  ): Promise<{
    totalSamples: number;
    totalDurationSec: number;
    totalDistanceMeters: number | null;
    windows: ActivityWindowStat[];
    drift: ActivityWindowDrift | null;
  } | null> {
    if (
      options.includeSampledOverview ||
      !this.prisma ||
      windows.length !== 1 ||
      !('startSec' in windows[0])
    ) {
      return null;
    }
    const spec = windows[0];
    if (spec.startSec > 0) return null;
    // Persisted tables do not store 1st-half vs 2nd-half `powerFadePercent`,
    // `paceFadePercent`, or `heartRateDriftPercent`. Short-circuit BEFORE
    // issuing a DB join whenever single-window fade/drift is required.
    const requireFadeAndDrift =
      options.includeSingleWindowFadeAndDrift !== false;
    if (requireFadeAndDrift) {
      return null;
    }
    const row = await this.prisma.activity
      ?.findUnique({
        where: { id: activityId },
        select: {
          timerTime: true,
          elapsedTime: true,
          distance: true,
          avgPower: true,
          avgHeartRate: true,
          avgSpeed: true,
          avgCadence: true,
          coggan: { select: { isopower: true } },
          parquetFiles: {
            where: { type: 'record' },
            select: { pointCount: true },
            take: 1,
          },
        },
      })
      .catch(() => null);
    if (!row) return null;

    // Manual or summary-only activities without a record stream must fall back
    // so callers return `hasStreamData: false`, `windows: []`, and limitations.
    const pointCount = Number(row.parquetFiles?.[0]?.pointCount ?? 0);
    if (!Number.isFinite(pointCount) || pointCount <= 0) {
      return null;
    }

    // Account for pauses (`elapsedTime > timerTime`): partial windows like
    // `[0, timerTime]` on a paused activity must not match whole-activity stats.
    const timerSec = Number(row.timerTime ?? 0);
    const elapsedSec = Number(row.elapsedTime ?? 0);
    const fullSpanSec = Math.max(
      Number.isFinite(timerSec) ? timerSec : 0,
      Number.isFinite(elapsedSec) ? elapsedSec : 0,
    );
    if (!(fullSpanSec > 0) || spec.endSec < fullSpanSec - 1) {
      return null;
    }

    const avgSpeed =
      typeof row.avgSpeed === 'number' &&
      Number.isFinite(row.avgSpeed) &&
      row.avgSpeed > 0
        ? row.avgSpeed
        : null;
    const validCoveragePercent = round(
      Math.min(100, Math.max(0, (pointCount / fullSpanSec) * 100)),
      1,
    );
    const label = spec.label ?? `W1 (${spec.startSec}-${spec.endSec}s)`;
    return {
      totalSamples: pointCount,
      totalDurationSec: round(fullSpanSec, 1),
      totalDistanceMeters:
        typeof row.distance === 'number' && Number.isFinite(row.distance)
          ? round(row.distance, 1)
          : null,
      windows: [
        {
          index: 0,
          label,
          mode: 'time',
          start: spec.startSec,
          end: spec.endSec,
          sampleCount: pointCount,
          validCoveragePercent,
          durationSec: round(fullSpanSec, 1),
          distanceMeters:
            typeof row.distance === 'number' && Number.isFinite(row.distance)
              ? round(row.distance, 1)
              : null,
          avgPowerWatts:
            typeof row.avgPower === 'number' &&
            Number.isFinite(row.avgPower) &&
            row.avgPower > 0
              ? round(row.avgPower, 1)
              : null,
          normalizedPowerWatts:
            typeof row.coggan?.isopower === 'number' &&
            Number.isFinite(row.coggan.isopower) &&
            row.coggan.isopower > 0
              ? round(row.coggan.isopower, 1)
              : null,
          avgHeartRateBpm:
            typeof row.avgHeartRate === 'number' &&
            Number.isFinite(row.avgHeartRate) &&
            row.avgHeartRate > 0
              ? round(row.avgHeartRate, 1)
              : null,
          avgSpeedMetersPerSecond: avgSpeed != null ? round(avgSpeed, 3) : null,
          avgPaceSecPerKm:
            avgSpeed != null && avgSpeed > 0.1
              ? round(1000 / avgSpeed, 1)
              : null,
          avgCadence:
            typeof row.avgCadence === 'number' &&
            Number.isFinite(row.avgCadence) &&
            row.avgCadence > 0
              ? round(row.avgCadence, 1)
              : null,
        },
      ],
      drift: null,
    };
  }
}
