import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { SensorDataService } from '../sensor-data.service';
import { ChartsService } from '../../api/charts/charts.service';

describe('sensor Parquet vector writer with real DuckDB', () => {
  let service: SensorDataService;
  let internal: {
    convertRecordToParquet(rows: unknown[]): Promise<Buffer>;
    convertLengthToParquet(rows: unknown[]): Promise<Buffer>;
    executeQuery(sql: string): Promise<unknown[][]>;
  };
  let directory: string;
  const start = Date.parse('2024-01-02T03:04:05.123Z');

  beforeEach(async () => {
    service = new SensorDataService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    Object.assign(service, {
      logger: { log: jest.fn(), debug: jest.fn(), error: jest.fn() },
    });
    internal = service as unknown as typeof internal;
    directory = await fs.mkdtemp(
      path.join(os.tmpdir(), 'sensor-parquet-roundtrip-'),
    );
  });
  afterEach(async () => {
    await service.onModuleDestroy();
    await fs.rm(directory, { recursive: true, force: true });
  });
  async function table(buffer: Buffer, filename = 'records.parquet') {
    const file = path.join(directory, filename);
    await fs.writeFile(file, buffer);
    return `read_parquet('${file.replace(/'/g, "''")}')`;
  }

  it('preserves timestamp precision, zero, null and row order across vector boundaries', async () => {
    const rows = Array.from({ length: 4500 }, (_, index) => ({
      activityId: 7,
      hashId: 'roundtrip',
      index,
      timestamp:
        index % 3 === 0
          ? new Date(start + index * 1000)
          : index % 3 === 1
            ? new Date(start + index * 1000).toISOString()
            : BigInt(start + index * 1000),
      power: index % 2 === 0 ? 0 : 123.12345678,
      cadence: 0,
      heartRate: index === 0 ? null : 150,
      description: "训练 'test' \\ 测试",
      positionLat: 31.12345678,
      depth: Number.NaN,
    }));
    const source = await table(await internal.convertRecordToParquet(rows));
    const schema = await internal.executeQuery(
      `DESCRIBE SELECT * FROM ${source}`,
    );
    expect(schema).toHaveLength(103);
    const result =
      await internal.executeQuery(`SELECT COUNT(*), COUNT(*) FILTER (WHERE power=0),
      COUNT(*) FILTER (WHERE cadence=0), COUNT(*) FILTER (WHERE depth IS NULL),
      MIN(epoch_ms(timestamp)), MAX(epoch_ms(timestamp)) FROM ${source}`);
    expect(result[0].map(Number)).toEqual([
      4500,
      2250,
      4500,
      4500,
      start,
      start + 4499 * 1000,
    ]);
    const boundary = await internal.executeQuery(
      `SELECT index,power,description FROM ${source} WHERE index IN (2047,2048,4095,4096) ORDER BY index`,
    );
    expect(boundary).toEqual(
      [2047, 2048, 4095, 4096].map((index) => [
        index,
        index % 2 ? 123.123457 : 0,
        "训练 'test' \\ 测试",
      ]),
    );
  });

  it('aggregates every statistic in one scan and accepts quoted local paths', async () => {
    const records = [0, 2.334, 2.334, null].map((speed, index) => ({
      activityId: 7,
      timestamp: new Date(start + index * 1000),
      speed,
      heartRate: 151,
    }));
    const file = path.join(directory, "athlete's records.parquet");
    await fs.writeFile(file, await internal.convertRecordToParquet(records));
    const findMany = jest.fn(async () => [
      {
        activityId: 7,
        parquetPath: file,
        pointCount: records.length,
      },
    ]);
    Object.assign(service, {
      sensorFiles: { parquetFiles: () => ({ findMany }) },
      ensureLocalParquetFiles: async () => [file],
    });

    const reads = jest.spyOn(internal, 'executeQuery');
    const result = await service.aggregateByTime([7], 'speed', 'minute');
    expect(result).toEqual([
      {
        time_period: '2024-01-02 03:04',
        sum_value: expect.closeTo(4.668, 5),
        avg_value: expect.closeTo(1.556, 5),
        min_value: 0,
        max_value: 2.334,
        point_count: 3,
      },
    ]);
    expect(reads).toHaveBeenCalledTimes(1);

    await expect(
      service.aggregateByTimeMulti([7], ['speed', 'heart_rate'], 'minute'),
    ).resolves.toEqual([
      { time_period: '2024-01-02 03:04', speed: 1.56, heart_rate: 151 },
    ]);
    expect(reads).toHaveBeenCalledTimes(2);
  });

  async function chartForSamples(samples: Record<string, number | null>[]) {
    const records = samples.map((row, index) => ({
      ...row,
      activityId: 7,
      timestamp: new Date(start + index * 1000),
    }));
    const file = path.join(directory, 'metrics.parquet');
    await fs.writeFile(file, await internal.convertRecordToParquet(records));
    return chartForParquet(file, records.length);
  }

  function chartForParquet(file: string, pointCount: number) {
    const findFirst = jest.fn(async () => ({ parquetPath: file, pointCount }));
    Object.assign(service, {
      sensorFiles: { parquetFiles: () => ({ findFirst }) },
      ensureLocalParquetFiles: async () => [file],
    });
    const chart = new ChartsService(
      service,
      {} as never,
      {
        getActivityMetricContext: async () => ({ id: 7, timezone: 'UTC' }),
      } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const reads = jest.spyOn(internal, 'executeQuery');
    return { chart, findFirst, reads };
  }

  it('requires paired measurements for ratio charts in a single presence scan', async () => {
    const { chart, findFirst, reads } = await chartForSamples([
      { power: 220, speed: 5, heartRate: null },
      { power: null, speed: 5, heartRate: 148 },
      { power: 0, speed: 3, heartRate: 150 },
    ]);
    await expect(
      chart.getActivityMetricAvailability(
        'ride-7',
        ['power', 'heartRate', 'aePower', 'ei'],
        'owner',
      ),
    ).resolves.toEqual({ availableMetrics: ['power', 'heartRate', 'ei'] });
    expect(findFirst).toHaveBeenCalledTimes(1);
    expect(reads).toHaveBeenCalledTimes(2);
  });

  const dynamics = ['stepLength', 'verticalRatio', 'flightTime', 'flightRatio'];

  it('does not combine running measurements from different samples', async () => {
    const { chart, reads } = await chartForSamples([
      { speed: 3, verticalOscillation: 80, stanceTime: 220 },
      { cadence: 90 },
    ]);
    await expect(
      chart.getActivityMetricAvailability('run', dynamics, 'owner'),
    ).resolves.toEqual({ availableMetrics: [] });
    expect(reads).toHaveBeenCalledTimes(2);
  });

  it('requires all three inputs for a derived vertical ratio in one sample', async () => {
    const { chart } = await chartForSamples([
      { speed: 3, cadence: 90, verticalOscillation: 0 },
      { speed: 3, verticalOscillation: 80 },
      { cadence: 90, verticalOscillation: 80 },
    ]);
    await expect(
      chart.getActivityMetricAvailability('run', dynamics, 'owner'),
    ).resolves.toEqual({ availableMetrics: ['stepLength'] });
  });

  it.each([
    {
      input: 'derived step length and stance time',
      samples: [
        { speed: 3, cadence: 90, verticalOscillation: 80, stanceTime: 220 },
      ],
      availableMetrics: dynamics,
    },
    {
      input: 'recorded step length and stance percentage',
      samples: [
        { stepLength: 1000, verticalOscillation: 80 },
        { cadence: 90, stanceTimePercent: 65 },
      ],
      availableMetrics: dynamics,
    },
    {
      input: 'direct device readings',
      samples: [{ stepLength: 1000 }, { verticalRatio: 8 }],
      availableMetrics: ['stepLength', 'verticalRatio'],
    },
    { input: 'empty data', samples: [], availableMetrics: [] },
  ])(
    'detects running dynamics from $input',
    async ({ samples, availableMetrics }) => {
      const { chart, reads } = await chartForSamples(samples);
      await expect(
        chart.getActivityMetricAvailability('run', dynamics, 'owner'),
      ).resolves.toEqual({ availableMetrics });
      expect(reads).toHaveBeenCalledTimes(2);
    },
  );

  it('ignores missing columns in older Parquet files', async () => {
    const file = path.join(directory, 'legacy.parquet');
    await internal.executeQuery(
      `COPY (SELECT 90 AS cadence, 3 AS speed) TO '${file.replace(/'/g, "''")}' (FORMAT PARQUET)`,
    );
    const { chart, reads } = chartForParquet(file, 1);
    await expect(
      chart.getActivityMetricAvailability('run', dynamics, 'owner'),
    ).resolves.toEqual({ availableMetrics: ['stepLength'] });
    expect(reads).toHaveBeenCalledTimes(2);
  });

  it('computes chart metadata before rounding, using one Parquet snapshot', async () => {
    const records = [0, 2.334, 2.334, null].map((speed, index) => ({
      activityId: 7,
      timestamp: new Date(start + index * 1000),
      speed,
    }));
    const file = path.join(directory, 'chart.parquet');
    await fs.writeFile(file, await internal.convertRecordToParquet(records));
    const findFirst = jest.fn(async () => ({
      parquetPath: file,
      pointCount: records.length,
    }));
    Object.assign(service, {
      sensorFiles: { parquetFiles: () => ({ findFirst }) },
      ensureLocalParquetFiles: async () => [file],
    });
    const chart = new ChartsService(
      service,
      {} as never,
      {
        getActivityMetricContext: async () => ({ id: 7, timezone: 'UTC' }),
      } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const result = await chart.executeChartForActivity(
      'ride-7',
      'speed',
      'owner',
    );

    expect(result.rows.map((row) => row.speed)).toEqual([0, 2.33, 2.33]);
    expect(result.metadata).toEqual({
      avg: 1.56,
      max: 2.33,
      min: 0,
      sum: 4.67,
      count: '3',
    });
    expect(findFirst).toHaveBeenCalledTimes(1);

    const reads = jest.spyOn(internal, 'executeQuery');
    const empty = await chart.executeChartForActivity(
      'ride-7',
      'absentMetric',
      'owner',
    );
    expect(empty).toEqual({
      rows: [],
      metadata: { avg: null, max: null, min: null, sum: null, count: '0' },
    });
    expect(reads).toHaveBeenCalledTimes(1);
    expect(reads.mock.calls[0][0]).toContain('DESCRIBE');
  });

  it('retains all swim-length columns and optional timestamp semantics', async () => {
    const rows = Array.from({ length: 2500 }, (_, index) => ({
      activityId: 8,
      hashId: 'swim',
      index,
      messageIndex: index,
      timestamp: new Date(start + index * 1000),
      startTime: index ? new Date(start) : null,
      event: 'length',
      eventType: 'stop',
      eventGroup: '7',
      lengthType: 'active',
      swimStroke: 'freestyle',
      totalElapsedTime: 0,
      totalTimerTime: 1.12345678,
      totalStrokes: 0,
      enHancedMaxRespirationRate: 27,
      enhancedAvgRespirationRate: 20,
    }));
    const source = await table(
      await internal.convertLengthToParquet(rows),
      'lengths.parquet',
    );
    expect(
      await internal.executeQuery(`DESCRIBE SELECT * FROM ${source}`),
    ).toHaveLength(25);
    const result =
      await internal.executeQuery(`SELECT COUNT(*),MIN(totalElapsedTime),MAX(totalTimerTime),
      COUNT(*) FILTER (WHERE startTime IS NULL),MIN(eventGroup),MAX(enHancedMaxRespirationRate) FROM ${source}`);
    expect(result[0]).toEqual([BigInt(2500), 0, 1.123457, BigInt(1), '7', 27]);
  });

  it('isolates concurrent file writers and recovers after an invalid timestamp', async () => {
    await expect(
      internal.convertRecordToParquet([
        { activityId: 9, timestamp: 'invalid' },
      ]),
    ).rejects.toThrow();
    const [left, right] = await Promise.all([
      internal.convertRecordToParquet([
        { activityId: 11, timestamp: new Date(start), power: 0 },
      ]),
      internal.convertRecordToParquet([
        { activityId: 12, timestamp: new Date(start), power: 99 },
      ]),
    ]);
    const l = await table(left, 'left.parquet'),
      r = await table(right, 'right.parquet');
    expect(
      await internal.executeQuery(`SELECT activityId,power FROM ${l}`),
    ).toEqual([[11, 0]]);
    expect(
      await internal.executeQuery(`SELECT activityId,power FROM ${r}`),
    ).toEqual([[12, 99]]);
  });
});
