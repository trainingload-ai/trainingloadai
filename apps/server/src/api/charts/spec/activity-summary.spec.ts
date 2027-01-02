import { describe, expect, it, jest } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import { execFileSync } from 'node:child_process';
import type { Prisma } from '@prisma/client';
import { ChartsService } from '../charts.service';
import { ChartsController } from '../charts.controller';

function setup() {
  const prisma = {
    $queryRawUnsafe: jest.fn(async () => []),
    $queryRaw: jest.fn(async (_query: Prisma.Sql): Promise<unknown[]> => []),
  };
  const aggregate = jest.fn(async () => ({}));
  const service = new ChartsService(
    {} as never,
    {} as never,
    {} as never,
    prisma as never,
    {} as never,
    { t: (key: string) => key } as never,
    {} as never,
    { aggregate } as never,
  );
  return {
    service,
    query: prisma.$queryRaw,
    reads: () =>
      prisma.$queryRaw.mock.calls.length +
      prisma.$queryRawUnsafe.mock.calls.length +
      aggregate.mock.calls.length,
  };
}

describe('Activity metric summaries', () => {
  it('returns rows and metadata from one consistent read', async () => {
    const { service, reads } = setup();
    const result = await service.getActivityMetricSummary('owner', 'count');
    expect(result).toEqual({
      rows: [],
      metadata: { avg: '0.00', max: '0.00', min: '0.00', sum: '0.00' },
    });
    expect(reads()).toBe(1);
  });

  it('reports missing v2 readings without a synthetic zero or a separate query', async () => {
    const { service, reads } = setup();
    const result = await service.getActivityMetricSummary('owner', 'energy', {
      aggVersion: '2',
    });
    expect(result).toEqual({
      aggVersion: 2,
      agg: 'sum',
      rows: [],
      metadata: { avg: null, min: null, max: null, sum: null, samples: 0 },
    });
    expect(reads()).toBe(1);
  });

  it.each([
    { key: 'hr', agg: 'sum', aggVersion: '2' },
    { key: 'count', agg: 'min', aggVersion: '2' },
    { key: 'distance', agg: 'median', aggVersion: '2' },
    { key: 'distance', agg: ['min', 'max'], aggVersion: '2' },
    { key: 'distance', agg: 'avg', aggVersion: '3' },
  ] as const)(
    'rejects unsupported agg=$agg for $key in v$aggVersion before reading',
    async ({ key, agg, aggVersion }) => {
      const { service, reads } = setup();
      await expect(
        service.getActivityMetricSummary('owner', key, {
          agg: agg as never,
          aggVersion: aggVersion as never,
        }),
      ).rejects.toThrow(BadRequestException);
      expect(reads()).toBe(0);
    },
  );

  it('computes selected metric totals, daily means and missing dates on PostgreSQL', async () => {
    const { service, query } = setup();
    const options = {
      timeRange: { start: '2026-12-01T00:00:00Z', end: '2026-12-03T23:59:59Z' },
      sportType: 'Run' as const,
    };
    const read = () =>
      Promise.all([
        service.getActivityMetricSummary('owner', 'power', options),
        service.getActivityMetricSummary('owner', 'distance', options),
        service.getActivityMetricSummary('owner', 'count', options),
        service.getChartRowsByMode('owner', 'distance', {
          mode: 'day',
          end: '2026-12-03',
          days: 3,
          sportType: 'Run',
        }),
        service.getChartMetadataByMode('owner', 'power', {
          mode: 'month',
          end: '2026-12-03',
          sportType: 'Run',
        }),
        service.getActivityMetricSummary('owner', 'distance', {
          ...options,
          aggVersion: '2',
          agg: 'avg',
        }),
      ]);

    // Execute the emitted statements together, outside Jest's VM for PGlite's WASM imports.
    await read();
    const statements = query.mock.calls.map(([sql]) => ({
      text: sql.text,
      values: sql.values,
    }));
    const results: unknown[][] = JSON.parse(
      execFileSync(
        process.execPath,
        [
          '-e',
          `
      const { PGlite } = require(process.argv[1]);
      (async () => {
        const statements = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
        const db = await PGlite.create();
        try {
          await db.exec(\`
            CREATE TYPE enum_sport_type AS ENUM ('RUN','CYCLING');
            CREATE TABLE t_activity (
              user_id text, sport_type enum_sport_type, start_time timestamp,
              state int, merged_into_activity_id int, processing_status text, ready_at timestamp,
              avg_power double precision, max_power double precision, distance double precision
            );
            INSERT INTO t_activity VALUES
              ('owner','RUN','2026-12-01 10:00',1,NULL,'READY',NULL,100,150,20),
              ('owner','RUN','2026-12-01 11:00',1,NULL,'READY',NULL,NULL,NULL,40),
              ('owner','RUN','2026-12-03 10:00',1,NULL,NULL,'2026-12-03',200,220,70),
              ('other','RUN','2026-12-01 10:00',1,NULL,'READY',NULL,900,900,900),
              ('owner','CYCLING','2026-12-01 10:00',1,NULL,'READY',NULL,900,900,900),
              ('owner','RUN','2026-12-01 10:00',0,NULL,'READY',NULL,900,900,900),
              ('owner','RUN','2026-12-01 10:00',1,99,'READY',NULL,900,900,900),
              ('owner','RUN','2026-12-01 10:00',1,NULL,'ANALYZING',NULL,900,900,900),
              ('owner','RUN','2026-11-29 10:00',1,NULL,'READY',NULL,900,900,900);
          \`);
          const results = [];
          for (const q of statements) results.push((await db.query(q.text, q.values)).rows);
          process.stdout.write(JSON.stringify(results));
        } finally {
          await db.close();
        }
      })();
      `,
          require.resolve('@electric-sql/pglite'),
        ],
        {
          input: JSON.stringify(statements),
          encoding: 'utf8',
          env: { ...process.env, TZ: 'UTC' },
        },
      ),
    );
    for (const rows of results) query.mockResolvedValueOnce(rows);
    const [power, distance, count, series, metadata, dailyDistance] =
      await read();
    expect(power.rows.map((row) => row.value)).toEqual([100, 0, 200]);
    expect(power.metadata).toEqual({
      avg: '100.00',
      min: '150.00',
      max: '220.00',
      sum: '300.00',
    });
    expect(distance.metadata).toEqual({
      avg: '43.33',
      min: '20.00',
      max: '70.00',
      sum: '130.00',
    });
    expect(count.metadata).toEqual({
      avg: '3.00',
      min: '3.00',
      max: '3.00',
      sum: '3.00',
    });
    expect(series.map((row) => row.value)).toEqual([60, 0, 70]);
    expect(metadata).toEqual({ avg: '150.00' });
    expect(dailyDistance.rows.map((row) => row.value)).toEqual([30, null, 70]);
    expect(dailyDistance.metadata).toEqual({
      ...distance.metadata,
      samples: 3,
    });
  }, 20_000);

  it('includes both UTC date buckets when the range crosses midnight', async () => {
    const { service } = setup();
    const result = await service.getActivityMetricSummary('owner', 'time', {
      timeRange: { start: '2026-11-01T23:50:00Z', end: '2026-11-02T00:10:00Z' },
    });
    expect(result.rows).toEqual([
      { time: '2026-11-01T00:00:00.000Z', value: 0 },
      { time: '2026-11-02T00:00:00.000Z', value: 0 },
    ]);
  });

  it('rejects incomplete ranges instead of silently reading the entire history', async () => {
    const { service, reads } = setup();
    const controller = new ChartsController(service);
    await expect(
      controller.getActivityMetricSummary('owner', 'count', '2026-12-01'),
    ).rejects.toThrow();
    await expect(
      controller.getActivityMetricSummary(
        'owner',
        'count',
        undefined,
        '2026-12-03',
      ),
    ).rejects.toThrow();
    expect(reads()).toBe(0);
  });

  it('uses the same UTC reference for range predicates and daily buckets', async () => {
    const { service, query } = setup();
    const result = await service.getActivityMetricSummary('owner', 'count', {
      timeRange: { start: '2026-12-01T23:30:00', end: '2026-12-02T00:30:00' },
    });
    expect(query.mock.calls[0][0].values).toEqual([
      'owner',
      new Date('2026-12-01T23:30:00Z'),
      new Date('2026-12-02T00:30:00Z'),
    ]);
    expect(result.rows.map((row) => row.time)).toEqual([
      '2026-12-01T00:00:00.000Z',
      '2026-12-02T00:00:00.000Z',
    ]);
  });

  it.each([
    { mode: 'week', first: '2026-10-19', last: '2026-12-07', count: 8 },
    { mode: 'month', first: '2026-01-01', last: '2026-12-01', count: 12 },
    { mode: 'year', first: '2022-01-01', last: '2026-01-01', count: 5 },
  ] as const)(
    'keeps $mode buckets aligned across empty periods',
    async ({ mode, first, last, count }) => {
      const { service, query } = setup();
      query.mockResolvedValueOnce([{ period: new Date(last), value: 101.25 }]);
      const rows = await service.getChartRowsByMode('owner', 'duration', {
        mode,
        end: '2026-12-12',
      });
      expect(rows).toHaveLength(count);
      expect(rows[0]).toEqual({
        time: new Date(first).toISOString(),
        value: 0,
      });
      expect(rows[rows.length - 1]).toEqual({
        time: new Date(last).toISOString(),
        value: 101.25,
      });
    },
  );

  it('rejects unsupported periods, invalid dates and metrics before querying', async () => {
    const { service, reads } = setup();
    await expect(
      service.getChartRowsByMode('owner', 'count', {
        mode: 'quarter' as never,
        end: '2026-12-12',
      }),
    ).rejects.toThrow();
    await expect(
      service.getChartMetadataByMode('owner', 'count', {
        mode: 'day',
        end: 'not-a-date',
      }),
    ).rejects.toThrow();
    await expect(
      service.getActivityMetricSummary('owner', 'watts' as never),
    ).rejects.toThrow();
    expect(reads()).toBe(0);
  });
});
