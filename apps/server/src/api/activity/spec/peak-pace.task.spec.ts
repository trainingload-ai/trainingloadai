import { describe, expect, it, jest } from '@jest/globals';
import { SportType } from '@prisma/client';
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
