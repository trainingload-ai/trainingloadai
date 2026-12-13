import { fork, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { PrismaClient } from '@prisma/client';
import { postgresTimezoneFixture } from '@/spec/postgres-timezone.fixture';
import { PmcRepository } from '../persistence/pmc.repository';

describe('PMC daily series persistence', () => {
  const native = Boolean(process.env.PLAN_SYNC_TEST_NATIVE_POSTGRES_BIN);
  let database: ChildProcess;
  let client: PrismaClient;
  let series: PmcRepository;
  let statements = 0;
  const requestUpdate = jest.fn(async (): Promise<void> => undefined);
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const day = (offset: number) => new Date(today.getTime() + 86400000 * offset);
  const rows = Array.from({ length: 104 }, (_, index) => ({
    date: day(index - 102),
    dailyValue: index,
    ctl: index / 2,
    atl: index / 3,
    tsb: index / 6,
    runningValue: index,
    activityCount: 1,
    totalDuration: 1200,
  }));

  beforeAll(async () => {
    const binary = native
      ? '../../api/plan/spec/plan-sync-native-postgres.mjs'
      : '../../api/ai/core/spec/coach-run-postgres.mjs';
    database = fork(resolve(__dirname, binary), [], {
      execArgv: [],
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
    const address = await new Promise<string>((done, reject) => {
      database.once('message', (server: { address: string }) =>
        done(server.address),
      );
      database.once('error', reject);
      database.once('exit', (code) =>
        reject(new Error('Test database exited: ' + code)),
      );
    });
    const db = new PrismaClient({
      datasourceUrl: `postgresql://postgres:postgres@${address}/postgres?connection_limit=${native ? 3 : 1}&sslmode=disable`,
      log: [{ emit: 'event', level: 'query' }],
    });
    db.$on('query', ({ query }) => {
      if (query.includes('t_user_pmc_data')) statements++;
    });
    client = db;
    await client.$executeRaw`INSERT INTO t_user(id) VALUES ('a'), ('b'), ('c'), ('d')`;
    series = new PmcRepository(client as never, { requestUpdate } as never);
  }, 30000);

  afterAll(async () => {
    await client?.$disconnect();
    if (database?.connected) {
      await new Promise<void>((done) => {
        database.once('exit', () => done());
        database.send('close');
      });
    }
  });

  it('bounds write round trips, keeps row identity, and notifies only on changes in the current window', async () => {
    await series.saveDailySeries('b', rows.slice(-1), 'unrelated');
    statements = 0;
    await series.saveDailySeries('a', rows, 'v1', true);
    const initialCost = statements;
    const original = await series.listRange('a', day(-102), day(1));
    expect(original).toHaveLength(104);
    expect(requestUpdate).toHaveBeenCalledTimes(1);
    statements = 0;
    await series.saveDailySeries('a', rows, 'v1', true);
    const replayCost = statements;
    expect(requestUpdate).toHaveBeenCalledTimes(1);
    await series.saveDailySeries('a', [{ ...rows[0], ctl: 7 }], 'v1', true);
    expect(requestUpdate).toHaveBeenCalledTimes(1);
    const changed = rows.map((row) => ({
      ...row,
      ctl: 11.75,
      cyclingValue: 5.5,
    }));
    await series.saveDailySeries('a', changed, 'v2', true);
    expect(requestUpdate).toHaveBeenCalledTimes(2);
    const updated = await series.listRange('a', day(-102), day(1));
    expect(updated.map((r) => r.id)).toEqual(original.map((r) => r.id));
    expect(updated[102]).toMatchObject({
      CTL: 11.75,
      ATL: 34,
      TSB: 17,
      runningValue: 102,
      cyclingValue: 5.5,
      version: 'v2',
    });
    expect(await series.listRange('b', day(-102), day(1))).toMatchObject([
      { version: 'unrelated' },
    ]);
    expect(initialCost).toBeLessThanOrEqual(4);
    expect(replayCost).toBeLessThanOrEqual(4);
  });

  it('keeps optional values and row IDs across mixed insert and update chunks', async () => {
    const long = Array.from({ length: 1001 }, (_, i) => ({
      ...rows[0],
      date: day(i - 1000),
      dailyValue: i,
    }));
    await series.saveDailySeries(
      'c',
      [
        { ...long[499], swimmingValue: 11 },
        { ...long[500], swimmingValue: 13 },
      ],
      'seed',
    );
    const original = await series.listRange('c', day(-501), day(-500));
    statements = 0;
    await series.saveDailySeries('c', long, 'mixed');
    expect(statements).toBeLessThanOrEqual(5);
    const stored = await series.listRange('c', day(-1000), day(0), {
      orderBy: 'asc',
    });
    expect(stored).toHaveLength(1001);
    expect(
      stored
        .slice(499, 501)
        .map((row) => row.id)
        .sort(),
    ).toEqual(original.map((row) => row.id).sort());
    expect(stored[499]).toMatchObject({
      dailyValue: 499,
      swimmingValue: 11,
      version: 'mixed',
    });
    expect(stored[500]).toMatchObject({
      dailyValue: 500,
      swimmingValue: 13,
      version: 'mixed',
    });
  });

  (native ? it : it.skip)(
    'serializes overlapping replays across a mixed batch boundary',
    async () => {
      const { raceWithPlanWriteCheckpoint } =
        await import('../../api/plan/spec/plan-start.fixture');
      const history = Array.from({ length: 501 }, (_, index) => ({
        ...rows[0],
        date: day(index - 500),
        dailyValue: index,
      }));
      await client.$executeRaw`INSERT INTO t_user(id) VALUES ('overlap'), ('independent')`;
      // Yesterday already exists. A short replay inserts today before updating
      // yesterday, while a long replay reaches yesterday in its first batch.
      await series.saveDailySeries('overlap', [history[499]], 'seed');
      const result = await raceWithPlanWriteCheckpoint(
        client,
        (hold) => {
          const paused = client.$extends({
            query: {
              pMCData: {
                async createManyAndReturn({ args, query }) {
                  const inserted = await query(args);
                  await hold();
                  return inserted;
                },
              },
            },
          });
          const short = new PmcRepository(
            paused as never,
            { requestUpdate } as never,
          );
          return short.saveDailySeries('overlap', history.slice(-2), 'short');
        },
        () => series.saveDailySeries('overlap', history, 'long'),
        {
          whileBlocked: async () => {
            await series.saveDailySeries(
              'independent',
              [history[500]],
              'other',
            );
          },
        },
      );
      if (result.status === 'rejected') throw result.reason;
      const actual = await series.listRange('overlap', day(-500), day(0));
      expect(actual).toHaveLength(history.length);
      expect(actual.every((row) => row.version === 'long')).toBe(true);
    },
    15000,
  );

  it('replaces the entire series on replay', async () => {
    const replay = () =>
      series.saveDailySeries(
        'd',
        rows.map((row) => ({ ...row, ctl: 88 })),
        'two',
      );
    if (native) {
      const { raceWithPlanWriteCheckpoint } =
        await import('../../api/plan/spec/plan-start.fixture');
      // Hold the first write after its inserts until PostgreSQL reports the
      // replay waiting on its transaction. A third session sees no partial data.
      const result = await raceWithPlanWriteCheckpoint(
        client,
        (hold) => {
          requestUpdate.mockImplementationOnce(hold);
          return series.saveDailySeries('d', rows, 'one', true);
        },
        replay,
        {
          whileBlocked: async () => {
            expect(await series.listRange('d', day(-102), day(1))).toEqual([]);
          },
        },
      );
      if (result.status === 'rejected') throw result.reason;
    } else {
      // PGlite has a single connection, so only test replay semantics here.
      await series.saveDailySeries('d', rows, 'one');
      await replay();
    }
    const saved = await series.listRange('d', day(-102), day(1));
    expect(saved).toMatchObject(
      rows.map(({ date, dailyValue }) => ({
        date,
        dailyValue,
        version: 'two',
        CTL: 88,
      })),
    );
  });

  it('rolls back both existing and new dates if the downstream update fails', async () => {
    await series.saveDailySeries('b', [{ ...rows[11], ctl: 99 }], 'original');
    const before = await series.listRange('b', day(-102), day(1));
    requestUpdate.mockRejectedValueOnce(new Error('update unavailable'));
    await expect(
      series.saveDailySeries('b', rows, 'rolled-back', true),
    ).rejects.toThrow('update unavailable');
    expect(await series.listRange('b', day(-102), day(1))).toEqual(before);
  });
});

describe('PMC update timestamps', () => {
  const fixture = postgresTimezoneFixture();
  it('writes the same UTC day and clock for inserts and conflicting rows', async () => {
    const db = await fixture.inZone('Asia/Shanghai');
    const series = new PmcRepository(
      db as never,
      { requestUpdate: async () => undefined } as never,
    );
    const row = {
      date: new Date('2026-12-11'),
      dailyValue: 30,
      ctl: 10,
      atl: 20,
      tsb: -10,
      activityCount: 1,
      totalDuration: 100,
    };
    await series.saveDailySeries(fixture.userId, [row], 'v1');
    const before = Date.now();
    await series.saveDailySeries(
      fixture.userId,
      [{ ...row, dailyValue: 40 }],
      'v2',
    );
    const updated = await db.pMCData.findFirstOrThrow({
      where: { userId: fixture.userId },
    });
    expect(updated.date).toEqual(row.date);
    expect(updated.dailyValue).toBe(40);
    expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(updated.updatedAt.getTime()).toBeLessThanOrEqual(Date.now());
  });
});
