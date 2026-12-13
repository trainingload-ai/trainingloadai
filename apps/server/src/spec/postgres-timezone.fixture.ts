import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
} from '@jest/globals';
import { fork, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';

/** One isolated database and one physical session for SET and the tested queries. */
export function postgresTimezoneFixture(seedUser = true) {
  let database: ChildProcess;
  let db: PrismaClient;
  const userId = 'timezone-fixture';
  beforeAll(async () => {
    database = fork(
      resolve(
        __dirname,
        process.env.PLAN_SYNC_TEST_NATIVE_POSTGRES_BIN
          ? '../api/plan/spec/plan-sync-native-postgres.mjs'
          : '../api/ai/core/spec/coach-run-postgres.mjs',
      ),
      [],
      {
        execArgv: [],
        stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      },
    );
    const address = await new Promise<string>((done, reject) => {
      database.once('message', (server: { address: string }) =>
        done(server.address),
      );
      database.once('error', reject);
      database.once('exit', (code) =>
        reject(new Error('Test database exited: ' + code)),
      );
    });
    db = new PrismaClient({
      datasourceUrl: `postgresql://postgres:postgres@${address}/postgres?connection_limit=1&sslmode=disable`,
    });
  }, 30000);

  beforeEach(async () => {
    if (seedUser)
      await db.$executeRaw`INSERT INTO t_user (id) VALUES (${userId})`;
  });

  afterEach(async () => {
    if (seedUser && db) await db.t_user.delete({ where: { id: userId } });
  });

  afterAll(async () => {
    await db?.$disconnect();
    if (database?.connected) {
      await new Promise<void>((done) => {
        database.once('exit', () => done());
        database.send('close');
      });
    }
  });

  return {
    userId,
    async inZone(zone: string) {
      await db.$queryRaw`SELECT set_config('TimeZone', ${zone}, false)`;
      const [session] = await db.$queryRaw<
        { zone: string }[]
      >`SELECT current_setting('TimeZone') AS zone`;
      expect(session.zone).toBe(zone);
      return db;
    },
  };
}
