import { BadRequestException, HttpStatus } from '@nestjs/common';
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@/oauth/oauth-hybrid-auth.guard', () => ({
  OAuthHybridAuthGuard: class {},
}));

import { PlanController } from '../controllers/plan.controller';
import {
  PlanDeliveryWindowService,
  formatDeliveryWindowEtag,
  matchesIfNoneMatch,
  parseDeliveryWindowDays,
} from '../application/plan-delivery-window.service';
import type { PlanDeliverySnapshot } from '../application/plan-delivery-read.service';

function makeSnapshot(
  overrides: Partial<PlanDeliverySnapshot> & { id: string },
): PlanDeliverySnapshot {
  return {
    id: overrides.id,
    revision: overrides.revision ?? 1,
    status: overrides.status ?? 'PLANNED',
    name: overrides.name ?? 'Easy Run',
    description: overrides.description ?? '',
    sportType: overrides.sportType ?? 'RUN',
    sportDefinitionCode: overrides.sportDefinitionCode ?? 'RUN',
    scheduledDate: overrides.scheduledDate ?? '2026-12-10',
    ...(overrides.poolLength != null ? { poolLength: overrides.poolLength } : {}),
    ...(overrides.poolLengthUnit != null
      ? { poolLengthUnit: overrides.poolLengthUnit }
      : {}),
    structure: overrides.structure ?? {
      kind: 'ENDURANCE',
      version: 1,
      blocks: [],
    },
    text: overrides.text ?? '30m easy',
    checksum: overrides.checksum ?? `chk-${overrides.id}`,
  };
}

describe('PlanDeliveryWindowService & GET /plans/delivery-window', () => {
  it('validates days parameter defaults to 7 and enforces 1..14', () => {
    expect(parseDeliveryWindowDays(undefined)).toBe(7);
    expect(parseDeliveryWindowDays('')).toBe(7);
    expect(parseDeliveryWindowDays('1')).toBe(1);
    expect(parseDeliveryWindowDays('14')).toBe(14);
    expect(() => parseDeliveryWindowDays('0')).toThrow(BadRequestException);
    expect(() => parseDeliveryWindowDays('15')).toThrow(BadRequestException);
    expect(() => parseDeliveryWindowDays('7.5')).toThrow(BadRequestException);
    expect(() => parseDeliveryWindowDays('abc')).toThrow(BadRequestException);
  });

  it('builds a deterministic 7-day window with multi-session ordering, swim pool length, and imperial unitSystem', async () => {
    const candidates = [
      {
        id: 'wk-day1-pm',
        planId: 'plan-1',
        scheduledDate: new Date('2026-12-10T00:00:00.000Z'),
        sessionIndex: 2,
      },
      {
        id: 'wk-day1-am',
        planId: 'plan-1',
        scheduledDate: new Date('2026-12-10T00:00:00.000Z'),
        sessionIndex: 1,
      },
      {
        id: 'wk-day2-swim',
        planId: 'plan-1',
        scheduledDate: new Date('2026-12-11T00:00:00.000Z'),
        sessionIndex: 1,
      },
    ];
    const snapshots = new Map<string, PlanDeliverySnapshot>([
      [
        'wk-day1-am',
        makeSnapshot({
          id: 'wk-day1-am',
          revision: 3,
          scheduledDate: '2026-12-10',
          name: 'Morning Run',
          checksum: 'chk-run-am',
        }),
      ],
      [
        'wk-day1-pm',
        makeSnapshot({
          id: 'wk-day1-pm',
          revision: 2,
          scheduledDate: '2026-12-10',
          name: 'Evening Mobility',
          sportType: 'STRETCHING',
          sportDefinitionCode: 'STRETCHING',
          checksum: 'chk-stretch-pm',
        }),
      ],
      [
        'wk-day2-swim',
        makeSnapshot({
          id: 'wk-day2-swim',
          revision: 1,
          scheduledDate: '2026-12-11',
          name: 'Threshold Swim',
          sportType: 'SWIM',
          sportDefinitionCode: 'SWIM',
          poolLength: 25,
          poolLengthUnit: 'YARD',
          checksum: 'chk-swim-25yd',
        }),
      ],
    ]);

    const planSync = {
      findExportWindowWorkouts: jest.fn(async () => candidates),
    };
    const deliveryRead = {
      snapshot: jest.fn(async (_userId: string, workoutId: string) =>
        snapshots.get(workoutId) ?? null,
      ),
    };
    const userQuery = {
      bodyMetrics: () => ({
        findFirst: jest.fn(async () => ({ value: 'America/Los_Angeles' })),
      }),
      settings: () => ({
        findUnique: jest.fn(async () => ({ value: 'IMPERIAL' })),
      }),
    };

    const service = new PlanDeliveryWindowService(
      planSync as never,
      deliveryRead as never,
      userQuery as never,
    );

    const now = new Date('2026-12-10T20:00:00.000Z');
    const result = await service.getWindow('user-1', { days: 7, now });

    expect(planSync.findExportWindowWorkouts).toHaveBeenCalledWith({
      userId: 'user-1',
      start: new Date('2026-12-10T00:00:00.000Z'),
      end: new Date('2026-12-16T23:59:59.999Z'),
    });
    expect(result.schemaVersion).toBe(1);
    expect(result.timezone).toBe('America/Los_Angeles');
    expect(result.unitSystem).toBe('imperial');
    expect(result.windowStart).toBe('2026-12-10');
    expect(result.windowEnd).toBe('2026-12-16');
    expect(result.windowHash).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(result.workouts.map((item) => item.planWorkoutId)).toEqual([
      'wk-day1-am',
      'wk-day1-pm',
      'wk-day2-swim',
    ]);
    expect(result.workouts[0]).toMatchObject({
      planWorkoutId: 'wk-day1-am',
      sessionIndex: 1,
      revision: 3,
      checksum: 'chk-run-am',
    });
    expect(result.workouts[2]?.snapshot).toMatchObject({
      poolLength: 25,
      poolLengthUnit: 'YARD',
    });

    // Repeated read produces an identical windowHash for ETag stability.
    const second = await service.getWindow('user-1', { days: 7, now });
    expect(second.windowHash).toBe(result.windowHash);
  });

  it('excludes MOVED or unavailable snapshots when building the delivery window', async () => {
    const planSync = {
      // findExportWindowWorkouts already filters MOVED/DONE/SKIPPED/linked at DB layer;
      // verify that a null snapshot is safely skipped too.
      findExportWindowWorkouts: jest.fn(async () => [
        {
          id: 'wk-planned',
          planId: 'plan-1',
          scheduledDate: new Date('2026-12-10T00:00:00.000Z'),
          sessionIndex: 1,
        },
        {
          id: 'wk-missing',
          planId: 'plan-1',
          scheduledDate: new Date('2026-12-11T00:00:00.000Z'),
          sessionIndex: 1,
        },
      ]),
    };
    const deliveryRead = {
      snapshot: jest.fn(async (_userId: string, id: string) =>
        id === 'wk-planned' ? makeSnapshot({ id }) : null,
      ),
    };
    const service = new PlanDeliveryWindowService(
      planSync as never,
      deliveryRead as never,
    );

    const window = await service.getWindow('user-1', {
      days: 7,
      now: new Date('2026-12-10T08:00:00.000Z'),
    });
    expect(window.workouts).toHaveLength(1);
    expect(window.workouts[0]?.planWorkoutId).toBe('wk-planned');
  });

  it('supports ETag and returns 304 Not Modified on matching If-None-Match', async () => {
    const windowResponse = {
      schemaVersion: 1 as const,
      windowHash: 'sha256:abc123',
      timezone: 'UTC',
      unitSystem: 'metric' as const,
      windowStart: '2026-12-10',
      windowEnd: '2026-12-16',
      workouts: [],
    };
    const deliveryWindow = {
      getWindow: jest.fn(async () => windowResponse),
    };
    const controller = new PlanController(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      deliveryWindow as never,
    );

    const makeRes = () => {
      const headers = new Map<string, string>();
      const end = jest.fn();
      const status = jest.fn(() => ({ end }));
      return {
        headers,
        end,
        status,
        setHeader: jest.fn((key: string, value: string) => {
          headers.set(key, value);
        }),
      };
    };

    const res200 = makeRes();
    const body200 = await controller.getDeliveryWindow(
      'user-1',
      '7',
      undefined,
      res200 as never,
    );
    expect(body200).toEqual(windowResponse);
    expect(res200.headers.get('ETag')).toBe(
      formatDeliveryWindowEtag('sha256:abc123'),
    );
    expect(res200.headers.get('Cache-Control')).toBe('private, no-cache');
    expect(res200.status).not.toHaveBeenCalled();

    const res304 = makeRes();
    const body304 = await controller.getDeliveryWindow(
      'user-1',
      '7',
      '"sha256:abc123"',
      res304 as never,
    );
    expect(body304).toBeUndefined();
    expect(res304.status).toHaveBeenCalledWith(HttpStatus.NOT_MODIFIED);
    expect(res304.end).toHaveBeenCalledTimes(1);

    expect(matchesIfNoneMatch('W/"sha256:abc123"', '"sha256:abc123"')).toBe(true);
    expect(matchesIfNoneMatch('"other", "sha256:abc123"', '"sha256:abc123"')).toBe(true);
    expect(matchesIfNoneMatch('"different"', '"sha256:abc123"')).toBe(false);
  });
});
