import { describe, expect, it } from '@jest/globals';
import { postgresTimezoneFixture } from '@/spec/postgres-timezone.fixture';
import { ChartsController } from '../charts.controller';
import { ChartsService } from '../charts.service';

describe('Activity summary UTC boundaries / PostgreSQL', () => {
  const fixture = postgresTimezoneFixture();
  const { userId } = fixture;
  const unused = {} as never;

  function chartsFor(db: Awaited<ReturnType<typeof fixture.inZone>>) {
    return new ChartsService(
      unused,
      unused,
      unused,
      db as never,
      unused,
      unused,
      unused,
      unused,
    );
  }

  it('opts in to equal activity weights and separates zero, missing readings and empty UTC days', async () => {
    const db = await fixture.inZone('UTC');
    const activities = [
      { day: 1, avgPower: 0, maxPower: 60, elapsedTime: 10 },
      { day: 1, avgPower: 200, maxPower: 450, elapsedTime: 40 },
      { day: 1, avgPower: null, maxPower: null },
      { day: 3, avgPower: 400, maxPower: 600 },
      { day: 4, avgPower: null, maxPower: null },
    ];
    await db.activity.createMany({
      data: activities.map(({ day, ...data }, i) => ({
        ...data,
        userId,
        hashId: `power-${i}`,
        startTime: new Date(Date.UTC(2026, 11, day, 23, i)),
        processingStatus: 'READY' as const,
      })),
    });
    await fixture.inZone('Asia/Shanghai');
    const controller = new ChartsController(chartsFor(db));
    const read = (version?: '1' | '2', agg?: 'avg' | 'max') =>
      controller.getActivityMetricSummary(
        userId,
        'power',
        '2026-12-01',
        '2026-12-04T23:59:59Z',
        'all',
        agg,
        version,
      );
    const legacy = await read(undefined, 'avg');
    expect(await read('1', 'max')).toEqual(legacy);
    expect(await read(undefined, 'max')).toEqual(legacy);
    expect(legacy.rows.map((row) => row.value)).toEqual([100, 0, 400, 0]);
    expect(legacy.metadata).toEqual({
      avg: '120.00',
      min: '60.00',
      max: '600.00',
      sum: '600.00',
    });
    expect(await read('2')).toEqual({
      aggVersion: 2,
      agg: 'avg',
      rows: [
        { time: '2026-12-01T00:00:00.000Z', value: 100, samples: 2 },
        { time: '2026-12-02T00:00:00.000Z', value: null, samples: 0 },
        { time: '2026-12-03T00:00:00.000Z', value: 400, samples: 1 },
        { time: '2026-12-04T00:00:00.000Z', value: null, samples: 0 },
      ],
      metadata: { avg: '200.00', min: '0.00', max: '400.00', samples: 3 },
    });
    expect((await read('2', 'max')).rows.map((row) => row.value)).toEqual([
      200,
      null,
      400,
      null,
    ]);
  });

  it('selects daily statistics on individual activities and keeps range statistics independent', async () => {
    const db = await fixture.inZone('UTC');
    await db.activity.createMany({
      data: [
        { day: 1, elapsedTime: 2 },
        { day: 1, elapsedTime: 5 },
        { day: 1, elapsedTime: null },
        { day: 3, elapsedTime: 0 },
        { day: null, elapsedTime: 1000 },
      ].map(({ day, elapsedTime }, i) => ({
        userId,
        hashId: `time-${i}`,
        startTime: day === null ? null : new Date(Date.UTC(2026, 11, day)),
        elapsedTime,
        processingStatus: 'READY' as const,
      })),
    });
    const charts = chartsFor(db);
    const options = {
      aggVersion: '2' as const,
      timeRange: { start: '2026-12-01', end: '2026-12-03' },
    };
    for (const [agg, value] of [
      ['avg', 3.5],
      ['min', 2],
      ['max', 5],
      ['sum', 7],
    ] as const) {
      const result = await charts.getActivityMetricSummary(userId, 'duration', {
        ...options,
        agg,
      });
      expect(result).toEqual({
        aggVersion: 2,
        agg,
        rows: [
          { time: '2026-12-01T00:00:00.000Z', value, samples: 2 },
          { time: '2026-12-02T00:00:00.000Z', value: null, samples: 0 },
          { time: '2026-12-03T00:00:00.000Z', value: 0, samples: 1 },
        ],
        metadata: {
          avg: '2.33',
          min: '0.00',
          max: '5.00',
          sum: '7.00',
          samples: 3,
        },
      });
    }
    const all = await charts.getActivityMetricSummary(userId, 'time', {
      aggVersion: '2',
    });
    expect(all).toMatchObject({
      agg: 'sum',
      metadata: { sum: '7.00', samples: 3 },
    });
    expect(all.rows.map((row) => row.value)).toEqual([7, 0]);
    const count = await charts.getActivityMetricSummary(
      userId,
      'count',
      options,
    );
    expect(count).toEqual({
      aggVersion: 2,
      agg: 'sum',
      rows: [
        { time: '2026-12-01T00:00:00.000Z', value: 3, samples: 3 },
        { time: '2026-12-02T00:00:00.000Z', value: 0, samples: 0 },
        { time: '2026-12-03T00:00:00.000Z', value: 1, samples: 1 },
      ],
      metadata: { sum: '4.00', samples: 4 },
    });
  });

  it.each(['UTC', 'Asia/Shanghai', 'America/New_York'])(
    'includes both endpoints and excludes adjacent milliseconds in %s',
    async (zone) => {
      const db = await fixture.inZone('UTC');
      const start = '2026-11-01T00:00:00.000Z';
      const end = '2026-11-01T23:59:59.999Z';
      await db.activity.createMany({
        data: [
          [Date.parse(start) - 1, 100],
          [Date.parse(start), 1],
          [Date.parse(end), 2],
          [Date.parse(end) + 1, 1000],
        ].map(([time, distance]) => ({
          userId,
          hashId: String(time),
          startTime: new Date(time),
          distance,
          processingStatus: 'READY' as const,
        })),
      });
      await fixture.inZone(zone);
      const charts = chartsFor(db);
      const options = { mode: 'day' as const, end: '2026-11-01', days: 1 };
      const summary = await charts.getActivityMetricSummary(
        userId,
        'distance',
        {
          timeRange: { start, end },
        },
      );
      const rows = await charts.getChartRowsByMode(userId, 'distance', options);
      const metadata = await charts.getChartMetadataByMode(
        userId,
        'distance',
        options,
      );
      const expected = [{ time: start, value: 3 }];
      expect({ summary, rows, metadata }).toMatchObject({
        summary: { rows: expected, metadata: { sum: '3.00' } },
        rows: expected,
        metadata: { sum: '3.00' },
      });
    },
  );
});
