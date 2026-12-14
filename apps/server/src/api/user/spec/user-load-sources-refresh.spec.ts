import { describe, expect, it, jest } from '@jest/globals';
import { execFileSync } from 'node:child_process';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ActivityActualLoadSource, SportType } from '@prisma/client';
import { UserService } from '../user.service';
import { UserAnalysisConfigService } from '../user-analysis-config.service';
import { PMCService } from '@/training-load/pmc.service';
import { PmcInvalidateListener } from '@/training-load/events/pmc-invalidate.listener';
import { PMC_INVALIDATE_EVENT } from '@/training-load/events/pmc.events';
import { LoadReadoutService } from '@/api/activity/load-readout.service';

describe('UserService loadSources refresh (SQL + synchronous PMC)', () => {
  it('executes the PostgreSQL batch snapshot update cleanly for both enum values and NULL', async () => {
    let capturedSql = '';
    let capturedValues: unknown[] = [];
    const prisma = {
      activity: {
        findFirst: jest.fn(async () => null),
      },
      activityFitnessMetricsSnapshot: {
        findMany: jest.fn(async () => [
          {
            activityId: 501,
            pmcLocalDate: '2026-12-10',
            actualLoad: 119,
            actualLoadSource: ActivityActualLoadSource.POWER,
            resolvedLoadSources: ['POWER', 'HEART_RATE', 'PACE', 'SESSIONRPE'],
            activity: {
              id: 501,
              startTime: new Date('2026-12-10T06:00:00.000Z'),
              sportType: SportType.CYCLING,
              coggan: { bikeStress: 119 },
              trimp: { trimp100: 5.71 },
            },
          },
          {
            activityId: 502,
            pmcLocalDate: '2026-12-11',
            actualLoad: 95,
            actualLoadSource: ActivityActualLoadSource.POWER,
            resolvedLoadSources: ['POWER', 'HEART_RATE', 'PACE', 'SESSIONRPE'],
            activity: {
              id: 502,
              startTime: new Date('2026-12-11T06:00:00.000Z'),
              sportType: SportType.CYCLING,
              coggan: { bikeStress: 95 },
              trimp: null,
            },
          },
        ]),
      },
      activityAiReview: {
        deleteMany: jest.fn(async () => ({ count: 0 })),
      },
      $queryRaw: jest.fn(async () => []),
      $executeRaw: jest.fn(
        async (strings: TemplateStringsArray, ...values: unknown[]) => {
          capturedSql = strings.reduce(
            (out, part, index) => out + (index ? `$${index}` : '') + part,
            '',
          );
          capturedValues = values.map((v) =>
            v instanceof Date ? v.toISOString() : v,
          );
          return 2;
        },
      ),
      $transaction: jest.fn(
        async (callback: (tx: unknown) => Promise<unknown>) => callback(prisma),
      ),
    };

    const service = new UserService(
      prisma as never,
      { t: jest.fn((key: string) => key) } as never,
      {} as never,
      {} as never,
      { emitAsync: jest.fn(async () => []) } as never,
      {
        profiles: () => ({
          findUnique: jest.fn(async () => ({
            loadSources: 'POWER,HEART_RATE,PACE,SESSIONRPE',
          })),
          upsert: jest.fn(async () => ({})),
        }),
      } as never,
      { recordCurrentVersion: jest.fn(async () => ({})) } as never,
      {
        observe: async (
          _userId: unknown,
          _tx: unknown,
          write: () => Promise<unknown>,
        ) => write(),
      } as never,
    );
    jest
      .spyOn(service, 'getComposedUserProfile')
      .mockResolvedValue({} as never);

    await service.updateUserProfile('user-sql', {
      loadSources: ['HEART_RATE', 'PACE', 'SESSIONRPE'],
    });

    expect(capturedSql).toContain('t_activity_fitness_metrics_snapshot');

    const output = execFileSync(
      process.execPath,
      [
        '-e',
        `
      process.env.TZ = 'UTC';
      const { PGlite } = require(process.argv[1]);
      const fs = require('node:fs');
      (async () => {
        const db = await PGlite.create();
        try {
          await db.exec(\`
            CREATE TYPE "enum_activity_actual_load_source" AS ENUM (
              'POWER', 'HEART_RATE', 'PACE', 'SESSION_RPE'
            );
            CREATE TABLE t_activity_fitness_metrics_snapshot (
              activity_id integer PRIMARY KEY,
              user_id text NOT NULL,
              resolved_load_sources jsonb,
              actual_load double precision,
              actual_load_source "enum_activity_actual_load_source",
              updated_at timestamp(3)
            );
            INSERT INTO t_activity_fitness_metrics_snapshot
              (activity_id, user_id, resolved_load_sources, actual_load, actual_load_source, updated_at)
            VALUES
              (501, 'user-sql', '["POWER","HEART_RATE","PACE","SESSIONRPE"]'::jsonb, 119, 'POWER', '2026-12-10 06:00:00'),
              (502, 'user-sql', '["POWER","HEART_RATE","PACE","SESSIONRPE"]'::jsonb, 95, 'POWER', '2026-12-11 06:00:00');
          \`);
          const input = JSON.parse(fs.readFileSync(0, 'utf8'));
          await db.query(input.sql, input.values);
          const rows = (await db.query(
            'SELECT activity_id, resolved_load_sources, actual_load, actual_load_source FROM t_activity_fitness_metrics_snapshot ORDER BY activity_id ASC'
          )).rows;
          console.log(JSON.stringify(rows));
        } finally {
          await db.close();
        }
      })().catch(error => { console.error(error); process.exitCode = 1; });
      `,
        require.resolve('@electric-sql/pglite'),
      ],
      {
        input: JSON.stringify({ sql: capturedSql, values: capturedValues }),
        encoding: 'utf8',
        timeout: 25_000,
      },
    );

    const rows = JSON.parse(output) as Array<{
      activity_id: number;
      resolved_load_sources: string[];
      actual_load: number | null;
      actual_load_source: string | null;
    }>;

    expect(rows).toEqual([
      {
        activity_id: 501,
        resolved_load_sources: ['HEART_RATE', 'PACE', 'SESSIONRPE'],
        actual_load: 5.71,
        actual_load_source: 'HEART_RATE',
      },
      {
        activity_id: 502,
        resolved_load_sources: ['HEART_RATE', 'PACE', 'SESSIONRPE'],
        actual_load: null,
        actual_load_source: null,
      },
    ]);
  }, 30_000);

  it('synchronously refreshes frozen snapshot from 119 (POWER) to 5.71 (HEART_RATE) and recalculates PMC dailyValue/CTL/ATL', async () => {
    const events = new EventEmitter2();
    const activityStart = new Date('2026-12-10T06:00:00.000Z');
    const snapshotState: {
      activityId: number;
      userId: string;
      resolutionVersion: number;
      pmcLocalDate: string;
      actualLoad: number | null;
      actualLoadSource: ActivityActualLoadSource | null;
      resolvedLoadSources: string[];
    } = {
      activityId: 501,
      userId: 'user-e2e',
      resolutionVersion: 4,
      pmcLocalDate: '2026-12-10',
      actualLoad: 119,
      actualLoadSource: ActivityActualLoadSource.POWER,
      resolvedLoadSources: ['POWER', 'HEART_RATE', 'PACE', 'SESSIONRPE'],
    };
    const profileState: { loadSources: string | null } = {
      loadSources: 'POWER,HEART_RATE,PACE,SESSIONRPE',
    };
    const savedSeries: Array<{
      date: Date;
      dailyValue: number;
      ctl: number;
      atl: number;
      tsb: number;
    }> = [];

    const prisma = {
      activity: {
        findFirst: jest.fn(async () => null),
        findMany: jest.fn(async () => [
          {
            id: 501,
            sportType: SportType.CYCLING,
            startTime: activityStart,
            timezone: 'UTC',
            elapsedTime: 3600,
            timerTime: 3600,
            fitnessMetricsSnapshot: {
              resolutionVersion: snapshotState.resolutionVersion,
              actualLoad: snapshotState.actualLoad,
              actualLoadSource: snapshotState.actualLoadSource,
              pmcLocalDate: snapshotState.pmcLocalDate,
            },
          },
        ]),
      },
      activityFitnessMetricsSnapshot: {
        findMany: jest.fn(async () => [
          {
            ...snapshotState,
            activity: {
              id: 501,
              startTime: activityStart,
              sportType: SportType.CYCLING,
              sportDefinitionCode: null,
              sessionRpe: null,
              timerTime: 3600,
              elapsedTime: 3600,
              coggan: { bikeStress: 119 },
              trimp: { trimp100: 5.71 },
              bikeScore: null,
              govss: null,
              swimScore: null,
              activitySources: [],
            },
          },
        ]),
        update: jest.fn(
          async ({
            data,
          }: {
            data: {
              resolvedLoadSources: string[];
              actualLoad: number | null;
              actualLoadSource: ActivityActualLoadSource | null;
            };
          }) => {
            snapshotState.resolvedLoadSources = data.resolvedLoadSources;
            snapshotState.actualLoad = data.actualLoad;
            snapshotState.actualLoadSource = data.actualLoadSource;
            return snapshotState;
          },
        ),
      },
      activityAiReview: {
        deleteMany: jest.fn(async () => ({ count: 0 })),
      },
      userAnalysisConfigVersion: {
        findMany: jest.fn(async () => []),
        create: jest.fn(async ({ data }: { data: unknown }) => data),
        update: jest.fn(async () => ({})),
      },
      $queryRaw: jest.fn(async () => []),
      $transaction: jest.fn(
        async (callback: (tx: unknown) => Promise<unknown>) => callback(prisma),
      ),
    };

    const userQuery = {
      profiles: () => ({
        findUnique: jest.fn(async () => ({ ...profileState })),
        upsert: jest.fn(
          async ({ update }: { update: { loadSources?: string | null } }) => {
            if ('loadSources' in update) {
              profileState.loadSources = update.loadSources ?? null;
            }
            return profileState;
          },
        ),
      }),
      bodyMetrics: () => ({
        findMany: jest.fn(async () => []),
      }),
    };

    const analysisConfigs = new UserAnalysisConfigService(
      prisma as never,
      userQuery as never,
    );
    const loadReadout = new LoadReadoutService(
      prisma as never,
      {
        findFirst: prisma.activity.findFirst,
        findMany: prisma.activity.findMany,
      } as never,
      userQuery as never,
      analysisConfigs,
    );
    const userService = new UserService(
      prisma as never,
      { t: jest.fn((key: string) => key) } as never,
      {} as never,
      {} as never,
      events,
      userQuery as never,
      analysisConfigs,
      {
        observe: async (
          _userId: unknown,
          _tx: unknown,
          write: () => Promise<unknown>,
        ) => write(),
      } as never,
    );
    jest
      .spyOn(userService, 'getComposedUserProfile')
      .mockResolvedValue({} as never);

    const pmcRepo = {
      findFirst: jest.fn(async () => null),
      findExtremeFirst: jest.fn(async () => ({ value: 999 })),
      createExtreme: jest.fn(async () => ({})),
      saveDailySeries: jest.fn(
        async (
          _userId: string,
          results: Array<{
            date: Date;
            dailyValue: number;
            ctl: number;
            atl: number;
            tsb: number;
          }>,
        ) => {
          savedSeries.length = 0;
          savedSeries.push(...results);
        },
      ),
    };
    const pmcService = new PMCService(
      prisma as never,
      userService,
      pmcRepo as never,
      {
        findFirst: prisma.activity.findFirst,
        findMany: prisma.activity.findMany,
      } as never,
      loadReadout,
      userQuery as never,
      analysisConfigs,
      {} as never,
    );
    const listener = new PmcInvalidateListener(pmcService, events);
    events.on(PMC_INVALIDATE_EVENT, (event) => listener.handle(event));

    await userService.updateUserProfile('user-e2e', {
      loadSources: ['HEART_RATE', 'PACE', 'SESSIONRPE'],
    });

    // 1. Snapshot immediately refreshed to 5.71 (HEART_RATE)
    expect(snapshotState.actualLoad).toBe(5.71);
    expect(snapshotState.actualLoadSource).toBe(
      ActivityActualLoadSource.HEART_RATE,
    );
    expect(snapshotState.resolvedLoadSources).toEqual([
      'HEART_RATE',
      'PACE',
      'SESSIONRPE',
    ]);

    // 2. PMC synchronously recalculated with 5.71 instead of 119
    expect(pmcRepo.saveDailySeries).toHaveBeenCalledTimes(1);
    const activityDay = savedSeries.find(
      (row) => row.date.toISOString().slice(0, 10) === '2026-12-10',
    );
    expect(activityDay).toBeDefined();
    expect(activityDay?.dailyValue).toBeCloseTo(5.71, 2);
    expect(activityDay?.ctl).toBeGreaterThan(0);
    expect(activityDay?.ctl).toBeLessThan(1);
    expect(activityDay?.atl).toBeGreaterThan(0);
    expect(activityDay?.atl).toBeLessThan(2);
  });
});
