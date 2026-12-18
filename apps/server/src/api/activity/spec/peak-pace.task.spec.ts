import { describe, expect, it, jest } from '@jest/globals';
import { SportType } from '@prisma/client';
import { estimateCriticalSpeedFromPeaks } from '@/algorithm/cs';
import { findBestTimeForDistance } from '@/algorithm/window-analysis.util';
import {
  normalizePeakPaceSeries,
  PeakPaceTask,
} from '../metrics/tasks/peak-pace.task';

describe('normalizePeakPaceSeries', () => {
  it('does not combine a chronological point with a decoder backfill tail', () => {
    const series = normalizePeakPaceSeries([
      { time: '2026-07-25T12:42:07.000Z', distance: 0 },
      { time: '2026-07-25T12:42:59.000Z', distance: 148.51 },
      { time: '2026-07-25T13:44:00.000Z', distance: 10814.17 },
      { time: '2026-07-25T12:43:00.000Z', distance: 10814.17 },
    ]);

    const best5kSeconds = findBestTimeForDistance(series, 5000);
    expect(best5kSeconds).not.toBeNull();
    expect(5000 / best5kSeconds!).toBeLessThan(5);
  });
});

describe('PeakPaceTask canonicalRecords reuse', () => {
  it('does not re-query SensorDataService when canonicalRecords is an empty array', async () => {
    const sensorDataService = {
      getLengthSeriesAsDistance: jest.fn(async () => []),
      getRecordSeriesMulti: jest.fn(async () => []),
    };
    const task = new PeakPaceTask(
      sensorDataService as never,
      { buildPeakMetricsCachePatch: jest.fn(() => ({})) } as never,
      {} as never,
    );

    const ctx = await task.exec({
      inputs: {
        activity: { id: 501, sportType: SportType.RUN },
        canonicalRecords: [],
      },
      outputs: {},
      cache: {},
    } as never);

    expect(sensorDataService.getRecordSeriesMulti).not.toHaveBeenCalled();
    expect(ctx.outputs.peakPace?.bestDistances).toEqual({});
    expect(ctx.outputs.peakPace?.bestTimes).toEqual({});
  });

  it('falls back to SensorDataService when canonicalRecords is undefined', async () => {
    const sensorDataService = {
      getLengthSeriesAsDistance: jest.fn(async () => []),
      getRecordSeriesMulti: jest.fn(async () => []),
    };
    const task = new PeakPaceTask(
      sensorDataService as never,
      { buildPeakMetricsCachePatch: jest.fn(() => ({})) } as never,
      {} as never,
    );

    await task.exec({
      inputs: {
        activity: { id: 502, sportType: SportType.RUN },
        canonicalRecords: undefined,
      },
      outputs: {},
      cache: {},
    } as never);

    expect(sensorDataService.getRecordSeriesMulti).toHaveBeenCalledTimes(1);
    expect(sensorDataService.getRecordSeriesMulti).toHaveBeenCalledWith(502, [
      'speed',
    ]);
  });
});

describe('PeakPaceTask SWIM pool and open-water support', () => {
  it('computes complete DISTANCE and TIME peaks for 25-53s/length pool swims and feeds valid SWIM CS', async () => {
    // 60 lengths x 25m = 1500m, starting slightly faster (~17-20s/25m -> 35-40s/50m)
    // and settling at 25-40s per length (>10s gap that previously zeroed all peaks).
    const startMs = Date.parse('2026-12-01T07:00:00.000Z');
    const lengthSeries: Array<{ time: string; distance: string }> = [
      { time: new Date(startMs).toISOString(), distance: '0' },
    ];
    let elapsedMs = 0;
    let cumulativeDistanceM = 0;
    for (let i = 0; i < 30; i++) {
      // 50m pool lengths at 34s -> 42s (1.47 m/s -> 1.19 m/s)
      const lengthSec = i < 4 ? 34 : i < 10 ? 37 : 40;
      elapsedMs += lengthSec * 1000;
      cumulativeDistanceM += 50;
      lengthSeries.push({
        time: new Date(startMs + elapsedMs).toISOString(),
        distance: String(cumulativeDistanceM),
      });
    }

    const sensorDataService = {
      getLengthSeriesAsDistance: jest.fn(async () => lengthSeries),
      getRecordSeriesMulti: jest.fn(async () => []),
    };
    const task = new PeakPaceTask(
      sensorDataService as never,
      { buildPeakMetricsCachePatch: jest.fn(() => ({})) } as never,
      {} as never,
    );

    const ctx = await task.exec({
      inputs: {
        activity: { id: 601, sportType: SportType.SWIM },
        canonicalRecords: [],
      },
      outputs: {},
      cache: {},
    } as never);

    const dist = ctx.outputs.peakPace?.DISTANCE ?? {};
    const time = ctx.outputs.peakPace?.TIME ?? {};
    expect(Object.keys(dist)).toEqual(
      expect.arrayContaining(['50', '100', '200', '400', '800', '1500']),
    );
    expect(Object.keys(time)).toEqual(
      expect.arrayContaining(['60s', '300s', '600s']),
    );
    expect(
      ctx.outputs.peakPace?.distanceWindows?.['400']?.parameters?.maxGapSeconds,
    ).toBe(180);
    expect(
      ctx.outputs.peakPace?.timeWindows?.['300s']?.parameters?.maxGapSeconds,
    ).toBe(180);
    expect(sensorDataService.getRecordSeriesMulti).not.toHaveBeenCalled();

    // Feed generated pool peaks (plus 2 supporting swim sessions) into Plan 3 CS estimator
    const swimPeaks = [
      ...Object.entries(dist).map(([k, v]) => ({
        activityId: 601,
        scaleType: 'DISTANCE' as const,
        scaleValue: Number(k),
        speedMps: v,
      })),
      ...Object.entries(time).map(([k, v]) => ({
        activityId: 601,
        scaleType: 'TIME' as const,
        scaleValue: Number(k.replace(/s$/, '')),
        speedMps: v,
      })),
      {
        activityId: 602,
        scaleType: 'TIME' as const,
        scaleValue: 300,
        speedMps: 1.15,
      },
      {
        activityId: 603,
        scaleType: 'TIME' as const,
        scaleValue: 300,
        speedMps: 1.12,
      },
    ];
    const swimCs = estimateCriticalSpeedFromPeaks({
      sport: 'SWIM',
      peaks: swimPeaks,
    });
    expect(swimCs.ok).toBe(true);
    if (!swimCs.ok) return;
    expect(swimCs.cs).toBeGreaterThan(1.1);
    expect(swimCs.cs).toBeLessThan(1.5);
    expect(swimCs.dPrimeM).toBeGreaterThanOrEqual(0);
    expect(swimCs.dPrimeM).toBeLessThanOrEqual(150);
  });

  it('falls back to canonicalRecords for open-water swims when length Parquet is empty', async () => {
    const startMs = Date.parse('2026-12-02T07:00:00.000Z');
    const openWaterRecords = Array.from({ length: 601 }, (_, sec) => ({
      time: new Date(startMs + sec * 1000).toISOString(),
      distance: sec * 1.25,
    }));
    const sensorDataService = {
      getLengthSeriesAsDistance: jest.fn(async () => []),
      getRecordSeriesMulti: jest.fn(async () => []),
    };
    const task = new PeakPaceTask(
      sensorDataService as never,
      { buildPeakMetricsCachePatch: jest.fn(() => ({})) } as never,
      {} as never,
    );

    const ctx = await task.exec({
      inputs: {
        activity: { id: 604, sportType: SportType.SWIM },
        canonicalRecords: openWaterRecords,
      },
      outputs: {},
      cache: {},
    } as never);

    expect(sensorDataService.getLengthSeriesAsDistance).toHaveBeenCalledWith(
      604,
    );
    expect(sensorDataService.getRecordSeriesMulti).not.toHaveBeenCalled();
    expect(ctx.outputs.peakPace?.DISTANCE?.['400']).toBeCloseTo(1.25, 2);
    expect(ctx.outputs.peakPace?.TIME?.['300s']).toBeCloseTo(1.25, 2);
  });

  it('computes uncontaminated main-set peak paces across <=180s rest, >180s rest, and 4x100m float intervals', async () => {
    function makeSwimSeries(
      blocks: Array<
        | { kind: 'swim'; lengths: number; lengthSec: number }
        | { kind: 'rest'; seconds: number }
      >,
    ): Array<{ time: string; distance: string }> {
      const baseMs = Date.parse('2026-12-03T07:00:00.000Z');
      let cursorMs = baseMs;
      let prevEndMs: number | null = null;
      let cumulativeM = 0;
      const out: Array<{ time: string; distance: string }> = [];
      for (const b of blocks) {
        if (b.kind === 'rest') {
          cursorMs += b.seconds * 1000;
          continue;
        }
        const avgSpeed = 25 / b.lengthSec;
        for (let i = 0; i < b.lengths; i++) {
          const startMs = cursorMs;
          const dist = avgSpeed * b.lengthSec;
          if (out.length === 0 || (prevEndMs !== null && startMs > prevEndMs)) {
            out.push({
              time: new Date(startMs).toISOString(),
              distance: String(cumulativeM),
            });
          }
          cumulativeM += dist;
          cursorMs += b.lengthSec * 1000;
          out.push({
            time: new Date(cursorMs).toISOString(),
            distance: String(cumulativeM),
          });
          prevEndMs = cursorMs;
        }
      }
      return out;
    }

    const runSwimTask = async (
      id: number,
      series: Array<{ time: string; distance: string }>,
    ) => {
      const task = new PeakPaceTask(
        {
          getLengthSeriesAsDistance: jest.fn(async () => series),
          getRecordSeriesMulti: jest.fn(async () => []),
        } as never,
        { buildPeakMetricsCachePatch: jest.fn(() => ({})) } as never,
        {} as never,
      );
      return task.exec({
        inputs: {
          activity: { id, sportType: SportType.SWIM },
          canonicalRecords: [],
        },
        outputs: {},
        cache: {},
      } as never);
    };

    // 1. 100m warmup (4x25m @ 20s) + 60s rest + 400m main set (16x25m @ 16s = 256s)
    const shortRestCtx = await runSwimTask(
      610,
      makeSwimSeries([
        { kind: 'swim', lengths: 4, lengthSec: 20 },
        { kind: 'rest', seconds: 60 },
        { kind: 'swim', lengths: 16, lengthSec: 16 },
      ]),
    );
    expect(shortRestCtx.outputs.peakPace?.bestTimes?.['400']).toBeCloseTo(
      256,
      4,
    );

    // 2. 100m warmup + 200s rest (>180s) + 400m main set (16x25m @ 16s = 256s)
    const longRestCtx = await runSwimTask(
      611,
      makeSwimSeries([
        { kind: 'swim', lengths: 4, lengthSec: 20 },
        { kind: 'rest', seconds: 200 },
        { kind: 'swim', lengths: 16, lengthSec: 16 },
      ]),
    );
    expect(longRestCtx.outputs.peakPace?.bestTimes?.['400']).toBeCloseTo(
      256,
      4,
    );

    // 3. 4x100m w/ 25s rest, non-exact float lengths (25/22) + 3rd rep sprint 60s
    const intervalsCtx = await runSwimTask(
      612,
      makeSwimSeries([
        { kind: 'swim', lengths: 4, lengthSec: 22 },
        { kind: 'rest', seconds: 25 },
        { kind: 'swim', lengths: 4, lengthSec: 22 },
        { kind: 'rest', seconds: 25 },
        { kind: 'swim', lengths: 4, lengthSec: 15 },
        { kind: 'rest', seconds: 25 },
        { kind: 'swim', lengths: 4, lengthSec: 22 },
      ]),
    );
    expect(intervalsCtx.outputs.peakPace?.bestTimes?.['100']).toBeCloseTo(
      60,
      4,
    );
    expect(intervalsCtx.outputs.peakPace?.bestDistances?.['60s']).toBeCloseTo(
      100,
      4,
    );
  });
});
