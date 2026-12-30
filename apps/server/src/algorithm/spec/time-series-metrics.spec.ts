import { describe, expect, it } from '@jest/globals';
import {
  averageKnownValues,
  computeMaxMeanObservedWindows,
  computeNormalizedRollingValue,
  MAX_RESAMPLE_DURATION_SECONDS,
  primaryTimelineStartMs,
  resampleObservedValues,
  type TimedValueSample,
} from '../time-series-metrics';
import { PaceEngineService } from '@/analyze/pace/pace-engine.service';
import type { SensorData } from '@/analyze/analyze.interface';

const POISON_START_MS = Date.parse('2016-09-12T22:06:32.000Z');
const POISON_END_MS = Date.parse('2026-12-27T11:04:13.000Z');
const FIT_EPOCH_0_MS = Date.parse('1989-12-31T00:00:00.000Z');

describe('time-series-metrics OOM poison-pill hardening', () => {
  it('handles 1:1 activity 8352 poison pill (leading 2016 outlier + 7,270s 2026 cycling main segment) within tight latency and heap bounds', () => {
    // Reproduce t_activity.id = 8352: 7,271 1 Hz cycling points spanning
    // 2016-09-12T22:06:32Z -> 2026-12-27T11:04:13Z (10.3 years = ~324.6M seconds),
    // with avg_power = null and avg_heart_rate = null.
    const mainPointCount = 7270;
    const mainStartMs = POISON_END_MS - (mainPointCount - 1) * 1000;
    const records: SensorData[] = [
      {
        time: new Date(POISON_START_MS).toISOString(),
        tMs: POISON_START_MS,
        distance: '0',
        speed: 0.5,
      },
    ];
    for (let second = 0; second < mainPointCount; second++) {
      const tMs = mainStartMs + second * 1000;
      const speed = second % 2 === 0 ? 8.0 : 9.0; // ~30.6 km/h cycling
      records.push({
        time: new Date(tMs).toISOString(),
        tMs,
        distance: String((second + 1) * 8.5),
        speed,
        power: undefined,
        heartRate: undefined,
      });
    }
    expect(records).toHaveLength(7271);
    expect(records[records.length - 1].tMs - records[0].tMs).toBe(
      POISON_END_MS - POISON_START_MS,
    );

    const speedSamples: TimedValueSample[] = records.map((record) => ({
      tMs: record.tMs,
      value: record.speed ?? null,
    }));

    const heapBefore = process.memoryUsage().heapUsed;
    const startedAt = performance.now();

    const timeline = resampleObservedValues(speedSamples);
    const paceEngine = new PaceEngineService();
    const paceResult = paceEngine.computePaceInternals(records);
    const peaks = computeMaxMeanObservedWindows(speedSamples, {
      '1m': 60,
      '20m': 1200,
    });

    const elapsedMs = performance.now() - startedAt;
    const heapDeltaBytes = process.memoryUsage().heapUsed - heapBefore;

    expect(elapsedMs).toBeLessThan(500);
    expect(heapDeltaBytes).toBeLessThan(50 * 1024 * 1024);

    // The isolated 2016 outlier is dropped; the full ~2-hour 2026 ride is preserved.
    expect(timeline.durationSec).toBe(mainPointCount - 1);
    expect(timeline.coveredSeconds).toBe(mainPointCount - 1);
    expect(averageKnownValues(timeline.values)).toBeCloseTo(8.5, 2);
    expect(computeNormalizedRollingValue(timeline.values).value).toBeCloseTo(
      8.5,
      2,
    );

    expect(paceResult).not.toBeNull();
    expect(paceResult!.base.avgSpeed).toBeCloseTo(8.5, 2);
    expect(paceResult!.base.xPace).toBeGreaterThan(0);

    // Peak windows must be anchored to the selected 2026 primary segment, not 2016.
    expect(peaks['1m']).toBeDefined();
    expect(peaks['1m']!.startMs).toBeGreaterThanOrEqual(mainStartMs);
    expect(peaks['1m']!.endMs).toBeLessThanOrEqual(POISON_END_MS);
    expect(peaks['20m']).toBeDefined();
    expect(peaks['20m']!.value).toBeCloseTo(8.5, 2);
    expect(primaryTimelineStartMs(records)).toBe(mainStartMs);
  });

  it('drops a trailing 2026 outlier when the main ride lives in 2016', () => {
    const mainPointCount = 7270;
    const samples: TimedValueSample[] = Array.from(
      { length: mainPointCount },
      (_, second) => ({
        tMs: POISON_START_MS + second * 1000,
        value: 7.5,
      }),
    );
    samples.push({ tMs: POISON_END_MS, value: 1.0 });

    const timeline = resampleObservedValues(samples);
    expect(timeline.durationSec).toBe(mainPointCount - 1);
    expect(timeline.coveredSeconds).toBe(mainPointCount - 1);
    expect(averageKnownValues(timeline.values)).toBeCloseTo(7.5, 6);
  });

  it('drops FIT epoch-0 (1989-12-31) outliers mixed into a 2026 recording', () => {
    const rideStartMs = Date.parse('2026-06-15T06:00:00.000Z');
    const samples: TimedValueSample[] = [
      { tMs: FIT_EPOCH_0_MS, value: 150 },
      { tMs: FIT_EPOCH_0_MS + 1000, value: 151 },
      ...Array.from({ length: 3600 }, (_, second) => ({
        tMs: rideStartMs + second * 1000,
        value: 160,
      })),
    ];

    const timeline = resampleObservedValues(samples);
    expect(timeline.durationSec).toBe(3599);
    expect(timeline.coveredSeconds).toBe(3599);
    expect(averageKnownValues(timeline.values)).toBeCloseTo(160, 6);
  });

  it('hard-caps continuous multi-week spans to MAX_RESAMPLE_DURATION_SECONDS (7 days)', () => {
    // 10 continuous days with 1 sample every 6 hours (no single gap > 24h),
    // plus a dense 1-hour burst on day 8 that should be retained in the densest 7-day window.
    const startMs = Date.parse('2026-05-01T00:00:00.000Z');
    const samples: TimedValueSample[] = [];
    for (let hour = 0; hour <= 10 * 24; hour += 6) {
      samples.push({ tMs: startMs + hour * 3600 * 1000, value: 100 });
    }
    const denseStartMs = startMs + 8 * 86_400 * 1000;
    for (let second = 1; second <= 120; second++) {
      samples.push({ tMs: denseStartMs + second * 1000, value: 250 });
    }

    const timeline = resampleObservedValues(samples);
    expect(timeline.durationSec).toBeLessThanOrEqual(
      MAX_RESAMPLE_DURATION_SECONDS,
    );
    expect(timeline.values.length).toBeLessThanOrEqual(
      MAX_RESAMPLE_DURATION_SECONDS,
    );
    expect(timeline.coveredSeconds).toBe(120);
    // 1 second from the day-8 anchor (100) + 119 seconds from the dense burst (250)
    expect(averageKnownValues(timeline.values)).toBeCloseTo(
      (100 + 119 * 250) / 120,
      4,
    );
  });

  it('returns an empty timeline gracefully when every sample is separated by > 24h', () => {
    const baseMs = Date.parse('2026-01-01T00:00:00.000Z');
    const samples: TimedValueSample[] = [
      { tMs: baseMs, value: 200 },
      { tMs: baseMs + 2 * 86_400 * 1000, value: 210 },
      { tMs: baseMs + 5 * 86_400 * 1000, value: 220 },
    ];

    expect(resampleObservedValues(samples)).toEqual({
      values: [],
      durationSec: 0,
      coveredSeconds: 0,
    });
    expect(computeMaxMeanObservedWindows(samples, { '5s': 5 })).toEqual({});
  });

  it('computes primaryTimelineStartMs without spread stack overflow on 120,000 samples', () => {
    const startMs = Date.parse('2026-03-01T00:00:00.000Z');
    const records = Array.from({ length: 120_000 }, (_, i) => ({
      tMs: startMs + i * 1000,
    }));
    expect(primaryTimelineStartMs(records)).toBe(startMs);
  });
});
