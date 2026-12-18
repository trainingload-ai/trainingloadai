import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, jest } from '@jest/globals';
import { PlanWorkoutExternalSyncDispatcher } from '../application/plan-workout-external-sync-dispatcher.service';
import { PlanWorkoutExternalSyncService } from '../application/plan-workout-external-sync.service';
import { IntervalsIcuPlanSyncService } from '@/api/intervals-icu/intervals-icu-plan-sync.service';

function makeHarness(overrides?: {
  workout?: Record<string, unknown> | null;
  ancestors?: Record<string, { movedFromWorkoutId: string | null }>;
  connections?: Array<Record<string, unknown>>;
  mappings?: Array<Record<string, unknown>>;
  syncStates?: Array<Record<string, unknown>>;
  timezone?: string;
  capabilityResolver?: { resolve: jest.Mock };
  statusExtension?: { isProviderEnabled: jest.Mock };
}) {
  const workout =
    overrides?.workout === undefined
      ? {
          id: 'w-1',
          userId: 'u-1',
          status: 'PLANNED',
          sportType: 'CYCLING',
          sportDefinitionCode: 'ROAD_CYCLING',
          subSportType: null,
          scheduledDate: new Date('2026-11-05T00:00:00.000Z'),
          movedFromWorkoutId: null,
          links: [],
        }
      : overrides.workout;

  const workoutsRepo = {
    findFirst: jest.fn(async (args: any) => {
      const id = args?.where?.id;
      const userId = args?.where?.userId;
      if (workout && id === workout.id && userId === workout.userId) {
        return workout;
      }
      if (overrides?.ancestors && id && id in overrides.ancestors) {
        return overrides.ancestors[id];
      }
      return null;
    }),
  };

  const linksRepo = {
    findMappings: jest.fn(async () => overrides?.mappings ?? []),
  };

  const connectionsService = {
    model: () => ({
      findMany: jest.fn(async () => overrides?.connections ?? []),
    }),
  };

  const userQuery = {
    bodyMetrics: () => ({
      findFirst: jest.fn(async () =>
        overrides?.timezone ? { value: overrides.timezone } : { value: 'Asia/Shanghai' },
      ),
    }),
  };

  const prisma = {
    externalPlanSyncState: {
      findMany: jest.fn(async () => overrides?.syncStates ?? []),
    },
  };

  const dispatcher = new PlanWorkoutExternalSyncDispatcher();

  const service = new PlanWorkoutExternalSyncService(
    workoutsRepo as any,
    linksRepo as any,
    connectionsService as any,
    dispatcher,
    userQuery as any,
    prisma as any,
    overrides?.capabilityResolver as any,
    overrides?.statusExtension as any,
  );

  return {
    service,
    dispatcher,
    workoutsRepo,
    linksRepo,
    connectionsService,
  };
}

describe('PlanWorkoutExternalSyncService', () => {
  // 2026-11-03 18:00 UTC -> 2026-11-04 02:00 Asia/Shanghai (localToday = 2026-11-04, window = [2026-11-04, 2026-11-11))
  const NOW_SHANGHAI_NOV_4 = new Date('2026-11-03T18:00:00.000Z');

  it('throws 404 when workout does not exist or belongs to another user', async () => {
    const { service } = makeHarness({ workout: null });
    await expect(
      service.getExternalSyncStatus('u-1', 'missing', {
        now: NOW_SHANGHAI_NOV_4,
      }),
    ).rejects.toThrow(NotFoundException);
  });

  it('aggregates SYNCED, DEGRADED, FAILED, CONFLICT, UNSUPPORTED, PENDING, and lineage states', async () => {
    const { service, dispatcher } = makeHarness({
      workout: {
        id: 'w-moved',
        userId: 'u-1',
        status: 'PLANNED',
        sportType: 'CYCLING',
        sportDefinitionCode: 'ROAD_CYCLING',
        subSportType: null,
        scheduledDate: new Date('2026-11-05T00:00:00.000Z'),
        movedFromWorkoutId: 'w-origin',
        links: [],
      },
      ancestors: {
        'w-origin': { movedFromWorkoutId: null },
      },
      connections: [
        {
          id: 'conn-garmin',
          userId: 'u-1',
          provider: 'garmin',
          region: 'international',
          status: 'ACTIVE',
          lastError: null,
          metadata: {},
        },
        {
          id: 'conn-intervals',
          userId: 'u-1',
          provider: 'intervals_icu',
          region: '',
          status: 'ACTIVE',
          lastError: null,
          metadata: {},
        },
        {
          id: 'conn-coros',
          userId: 'u-1',
          provider: 'coros',
          region: '',
          status: 'ACTIVE',
          lastError: null,
          metadata: {},
        },
      ],
      mappings: [
        {
          id: 'm-garmin',
          userId: 'u-1',
          provider: 'garmin',
          connectionId: 'conn-garmin',
          planWorkoutId: 'w-origin',
          syncState: 'SYNCED',
          deliveryQuality: 'DEGRADED',
          lastPushedAt: new Date('2026-11-04T01:00:00.000Z'),
          remoteDeletedAt: null,
          lastErrorCode: null,
          lastError: null,
          metadata: {
            warnings: [{ code: 'CADENCE_DROPPED', message: 'Cadence target omitted' }],
          },
        },
        {
          id: 'm-intervals',
          userId: 'u-1',
          provider: 'intervals_icu',
          connectionId: 'conn-intervals',
          planWorkoutId: 'w-moved',
          syncState: 'FAILED',
          deliveryQuality: null,
          lastPushedAt: new Date('2026-11-04T01:05:00.000Z'),
          remoteDeletedAt: null,
          lastErrorCode: 'HTTP_502',
          lastError: 'Upstream Bearer secret_token_123 error',
          metadata: {},
        },
        {
          id: 'm-coros',
          userId: 'u-1',
          provider: 'coros',
          connectionId: 'conn-coros',
          planWorkoutId: 'w-moved',
          syncState: 'SKIPPED_UNSUPPORTED',
          deliveryQuality: 'UNSUPPORTED',
          lastPushedAt: null,
          remoteDeletedAt: null,
          lastErrorCode: 'COROS_UNSUPPORTED_SPORT',
          lastError: 'Unsupported sport',
          metadata: {},
        },
      ],
      capabilityResolver: {
        resolve: jest.fn(({ provider }: any) => ({
          completedActivities: { import: 'AUTOMATIC', export: 'UNSUPPORTED' },
          plannedWorkouts: {
            import: 'UNSUPPORTED',
            export:
              provider === 'garmin' ||
              provider === 'intervals_icu' ||
              provider === 'coros'
                ? 'AUTOMATIC'
                : 'UNSUPPORTED',
          },
          wellness: { import: 'UNSUPPORTED', export: 'UNSUPPORTED' },
          athleteProfile: { import: 'UNSUPPORTED', export: 'UNSUPPORTED' },
        })),
      },
    });

    dispatcher.registerAdapter({
      provider: 'garmin',
      syncSingleWorkout: jest.fn(async () => undefined),
    });
    dispatcher.registerAdapter({
      provider: 'intervals_icu',
      syncSingleWorkout: jest.fn(async () => undefined),
    });
    dispatcher.registerAdapter({
      provider: 'coros',
      syncSingleWorkout: jest.fn(async () => undefined),
    });

    const res = await service.getExternalSyncStatus('u-1', 'w-moved', {
      now: NOW_SHANGHAI_NOV_4,
    });

    expect(res.localToday).toBe('2026-11-04');
    expect(res.windowEndExclusive).toBe('2026-11-11');
    expect(res.windowEligibility).toBe('ELIGIBLE');
    expect(res.providers.map((p) => p.provider)).toEqual([
      'garmin',
      'intervals_icu',
      'coros',
    ]);
    expect(res.providers[0]).toMatchObject({
      provider: 'garmin',
      status: 'DEGRADED',
      canSync: true,
      deliveryQuality: 'DEGRADED',
      errorCode: 'CADENCE_DROPPED',
    });
    expect(res.providers[1]).toMatchObject({
      provider: 'intervals_icu',
      status: 'FAILED',
      canSync: true,
      errorCode: 'HTTP_502',
    });
    expect(res.providers[1].errorMessage).toContain('[REDACTED]');
    expect(res.providers[2]).toMatchObject({
      provider: 'coros',
      status: 'UNSUPPORTED',
      canSync: false,
      errorCode: 'COROS_UNSUPPORTED_SPORT',
    });
  });

  it('strictly blocks +7d (OUT_OF_WINDOW) and past dates (PAST_DATE) on GET and POST', async () => {
    const syncSpy = jest.fn(async () => undefined);

    // +7d exact boundary: localToday = 2026-11-04, scheduledDate = 2026-11-11 -> OUT_OF_WINDOW!
    const outOfWindow = makeHarness({
      workout: {
        id: 'w-future',
        userId: 'u-1',
        status: 'PLANNED',
        sportType: 'RUN',
        sportDefinitionCode: null,
        subSportType: null,
        scheduledDate: new Date('2026-11-11T00:00:00.000Z'),
        movedFromWorkoutId: null,
        links: [],
      },
      connections: [
        {
          id: 'conn-intervals',
          userId: 'u-1',
          provider: 'intervals_icu',
          region: '',
          status: 'ACTIVE',
          lastError: null,
          metadata: {},
        },
      ],
    });
    outOfWindow.dispatcher.registerAdapter({
      provider: 'intervals_icu',
      syncSingleWorkout: syncSpy,
    });

    const statusFuture = await outOfWindow.service.getExternalSyncStatus(
      'u-1',
      'w-future',
      { now: NOW_SHANGHAI_NOV_4 },
    );
    expect(statusFuture.windowEligibility).toBe('OUT_OF_WINDOW');
    expect(statusFuture.providers[0]).toMatchObject({
      provider: 'intervals_icu',
      status: 'OUT_OF_WINDOW',
      canSync: false,
    });

    await expect(
      outOfWindow.service.syncWorkoutToProvider(
        'u-1',
        'w-future',
        'intervals_icu',
        { now: NOW_SHANGHAI_NOV_4 },
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'WORKOUT_OUTSIDE_SYNC_WINDOW',
      }),
    });
    expect(syncSpy).not.toHaveBeenCalled();

    // Past date: localToday = 2026-11-04, scheduledDate = 2026-11-03 -> PAST_DATE!
    const past = makeHarness({
      workout: {
        id: 'w-past',
        userId: 'u-1',
        status: 'PLANNED',
        sportType: 'RUN',
        sportDefinitionCode: null,
        subSportType: null,
        scheduledDate: new Date('2026-11-03T00:00:00.000Z'),
        movedFromWorkoutId: null,
        links: [],
      },
      connections: [
        {
          id: 'conn-intervals',
          userId: 'u-1',
          provider: 'intervals_icu',
          region: '',
          status: 'ACTIVE',
          lastError: null,
          metadata: {},
        },
      ],
    });
    past.dispatcher.registerAdapter({
      provider: 'intervals_icu',
      syncSingleWorkout: syncSpy,
    });

    const statusPast = await past.service.getExternalSyncStatus(
      'u-1',
      'w-past',
      { now: NOW_SHANGHAI_NOV_4 },
    );
    expect(statusPast.windowEligibility).toBe('PAST_DATE');
    expect(statusPast.providers[0]).toMatchObject({
      provider: 'intervals_icu',
      status: 'PAST_DATE',
      canSync: false,
    });

    await expect(
      past.service.syncWorkoutToProvider('u-1', 'w-past', 'intervals_icu', {
        now: NOW_SHANGHAI_NOV_4,
      }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'WORKOUT_IN_PAST' }),
    });
    expect(syncSpy).not.toHaveBeenCalled();
  });

  it('allows syncing day +6 inside [localToday, localToday+7d) and returns refreshed status', async () => {
    let synced = false;
    const mappings: Array<Record<string, unknown>> = [];
    const { service, dispatcher, linksRepo } = makeHarness({
      workout: {
        id: 'w-day6',
        userId: 'u-1',
        status: 'PLANNED',
        sportType: 'RUN',
        sportDefinitionCode: null,
        subSportType: null,
        scheduledDate: new Date('2026-11-10T00:00:00.000Z'), // Nov 4 + 6 = Nov 10 (last valid day!)
        movedFromWorkoutId: null,
        links: [],
      },
      connections: [
        {
          id: 'conn-intervals',
          userId: 'u-1',
          provider: 'intervals_icu',
          region: '',
          status: 'ACTIVE',
          lastError: null,
          metadata: {},
        },
      ],
    });

    linksRepo.findMappings.mockImplementation(async () => mappings);
    const syncSpy = jest.fn(async () => {
      synced = true;
      mappings.push({
        id: 'm-1',
        userId: 'u-1',
        provider: 'intervals_icu',
        connectionId: 'conn-intervals',
        planWorkoutId: 'w-day6',
        syncState: 'SYNCED',
        deliveryQuality: 'LOSSLESS',
        lastPushedAt: new Date('2026-11-04T02:10:00.000Z'),
        remoteDeletedAt: null,
        lastErrorCode: null,
        lastError: null,
        metadata: {},
      });
    });
    dispatcher.registerAdapter({
      provider: 'intervals_icu',
      syncSingleWorkout: syncSpy,
    });

    const result = await service.syncWorkoutToProvider(
      'u-1',
      'w-day6',
      'intervals_icu',
      { now: NOW_SHANGHAI_NOV_4 },
    );

    expect(synced).toBe(true);
    expect(syncSpy).toHaveBeenCalledWith({
      userId: 'u-1',
      workoutId: 'w-day6',
      timezone: 'Asia/Shanghai',
      localToday: '2026-11-04',
    });
    expect(result.provider).toBe('intervals_icu');
    expect(result.item).toMatchObject({
      provider: 'intervals_icu',
      status: 'SYNCED',
      canSync: true,
      deliveryQuality: 'LOSSLESS',
    });
  });

  it('marks INVALID or blocked connections as FAILED with canSync=false and blocks POST', async () => {
    const { service, dispatcher } = makeHarness({
      connections: [
        {
          id: 'conn-intervals',
          userId: 'u-1',
          provider: 'intervals_icu',
          region: '',
          status: 'INVALID',
          lastError: 'Token revoked',
          metadata: {},
        },
      ],
      syncStates: [
        {
          connectionId: 'conn-intervals',
          blockedReason: 'AUTH_REVOKED',
          lastErrorCode: 'HTTP_401',
        },
      ],
    });
    dispatcher.registerAdapter({
      provider: 'intervals_icu',
      syncSingleWorkout: jest.fn(async () => undefined),
    });

    const status = await service.getExternalSyncStatus('u-1', 'w-1', {
      now: NOW_SHANGHAI_NOV_4,
    });
    expect(status.providers[0]).toMatchObject({
      provider: 'intervals_icu',
      status: 'FAILED',
      canSync: false,
      errorCode: 'AUTH_REVOKED',
    });

    await expect(
      service.syncWorkoutToProvider('u-1', 'w-1', 'intervals_icu', {
        now: NOW_SHANGHAI_NOV_4,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('keeps configuration-fixable UNSUPPORTED errors retryable inside 7-day window while locking hard unsupported sports', async () => {
    const syncSpy = jest.fn(async () => undefined);
    const { service, dispatcher } = makeHarness({
      workout: {
        id: 'w-cfg',
        userId: 'u-1',
        status: 'PLANNED',
        sportType: 'RUN',
        sportDefinitionCode: null,
        scheduledDate: new Date('2026-11-06T00:00:00.000Z'),
        movedFromWorkoutId: null,
        links: [],
      },
      connections: [
        {
          id: 'conn-garmin',
          userId: 'u-1',
          provider: 'garmin',
          region: 'international',
          status: 'ACTIVE',
          lastError: null,
          metadata: {},
        },
        {
          id: 'conn-coros',
          userId: 'u-1',
          provider: 'coros',
          region: '',
          status: 'ACTIVE',
          lastError: null,
          metadata: {},
        },
      ],
      mappings: [
        {
          id: 'm-target',
          userId: 'u-1',
          provider: 'garmin',
          connectionId: 'conn-garmin',
          planWorkoutId: 'w-cfg',
          syncState: 'SKIPPED_UNSUPPORTED',
          deliveryQuality: 'UNSUPPORTED',
          lastPushedAt: null,
          remoteDeletedAt: null,
          lastErrorCode: 'TARGET_RANGE_INVALID',
          lastError: 'TARGET_RANGE_INVALID',
          metadata: {},
        },
        {
          id: 'm-hard',
          userId: 'u-1',
          provider: 'coros',
          connectionId: 'conn-coros',
          planWorkoutId: 'w-cfg',
          syncState: 'SKIPPED_UNSUPPORTED',
          deliveryQuality: 'UNSUPPORTED',
          lastPushedAt: null,
          remoteDeletedAt: null,
          lastErrorCode: 'COROS_UNSUPPORTED_SPORT',
          lastError: 'COROS_UNSUPPORTED_SPORT',
          metadata: {},
        },
      ],
      capabilityResolver: {
        resolve: jest.fn(() => ({
          completedActivities: { import: 'AUTOMATIC', export: 'UNSUPPORTED' },
          plannedWorkouts: { import: 'UNSUPPORTED', export: 'AUTOMATIC' },
          wellness: { import: 'UNSUPPORTED', export: 'UNSUPPORTED' },
          athleteProfile: { import: 'UNSUPPORTED', export: 'UNSUPPORTED' },
        })),
      },
    });
    dispatcher.registerAdapter({
      provider: 'garmin',
      syncSingleWorkout: syncSpy,
    });
    dispatcher.registerAdapter({
      provider: 'coros',
      syncSingleWorkout: jest.fn(async () => undefined),
    });

    const res = await service.getExternalSyncStatus('u-1', 'w-cfg', {
      now: NOW_SHANGHAI_NOV_4,
    });
    expect(res.providers[0]).toMatchObject({
      provider: 'garmin',
      status: 'UNSUPPORTED',
      canSync: true,
      errorCode: 'TARGET_RANGE_INVALID',
    });
    expect(res.providers[1]).toMatchObject({
      provider: 'coros',
      status: 'UNSUPPORTED',
      canSync: false,
      errorCode: 'COROS_UNSUPPORTED_SPORT',
    });

    await service.syncWorkoutToProvider('u-1', 'w-cfg', 'garmin', {
      now: NOW_SHANGHAI_NOV_4,
    });
    expect(syncSpy).toHaveBeenCalledTimes(1);
  });

  it('IntervalsIcuPlanSyncService registers single-workout adapter and forces sync even when auto export is off', async () => {
    const dispatcher = new PlanWorkoutExternalSyncDispatcher();
    const syncUploadSpy = jest.fn(async () => ({ enabled: true }));
    const intervalsService = new IntervalsIcuPlanSyncService(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { run: (_id: string, fn: () => unknown) => fn() } as any,
      undefined,
      undefined,
      dispatcher,
    );
    (intervalsService as any).syncUploadWindow = syncUploadSpy;

    expect(dispatcher.hasAdapter('intervals_icu')).toBe(true);
    const adapter = dispatcher.getAdapter('intervals_icu')!;
    await adapter.syncSingleWorkout({
      userId: 'u-1',
      workoutId: 'w-9',
      timezone: 'Asia/Shanghai',
      localToday: '2026-11-04',
    });

    expect(syncUploadSpy).toHaveBeenCalledWith({
      userId: 'u-1',
      timezone: 'Asia/Shanghai',
      weekStart: '2026-11-04',
      windowDays: 7,
      trigger: 'manual',
      onlyWorkoutId: 'w-9',
      force: true,
    });
  });

  it('XS11: ignores stale mapping from previous externalAthleteId on reused connection slot', async () => {
    const { service, dispatcher } = makeHarness({
      connections: [
        {
          id: 'conn-intervals',
          userId: 'u-1',
          provider: 'intervals_icu',
          region: '',
          status: 'ACTIVE',
          externalAthleteId: 'i999',
          lastError: null,
          metadata: {},
        },
      ],
      mappings: [
        {
          id: 'm-old-athlete',
          userId: 'u-1',
          provider: 'intervals_icu',
          connectionId: 'conn-intervals',
          externalAthleteId: 'i111',
          planWorkoutId: 'w-1',
          syncState: 'SYNCED',
          deliveryQuality: 'LOSSLESS',
          lastPushedAt: new Date('2026-11-04T01:00:00.000Z'),
          remoteDeletedAt: null,
          lastErrorCode: null,
          lastError: null,
          metadata: {},
        },
      ],
    });
    dispatcher.registerAdapter({
      provider: 'intervals_icu',
      syncSingleWorkout: jest.fn(async () => ({
        outcome: 'PARTIAL_FAILURE',
        export: { failed: 1, errors: ['w-1: INTERVALS_PLAN_ACCOUNT_MISMATCH'] },
      })),
    });

    const status = await service.getExternalSyncStatus('u-1', 'w-1', {
      now: NOW_SHANGHAI_NOV_4,
    });
    expect(status.providers[0]).toMatchObject({
      provider: 'intervals_icu',
      status: 'NOT_SYNCED',
      canSync: true,
    });

    const push = await service.syncWorkoutToProvider('u-1', 'w-1', 'intervals_icu', {
      now: NOW_SHANGHAI_NOV_4,
    });
    expect(push.item).toMatchObject({
      provider: 'intervals_icu',
      status: 'FAILED',
      errorCode: 'ACCOUNT_MISMATCH',
    });
  });

  it('XS13: returns FAILED instead of NOT_SYNCED when initial push fails on remote LIST 503 with no mapping persisted', async () => {
    const { service, dispatcher } = makeHarness({
      connections: [
        {
          id: 'conn-intervals',
          userId: 'u-1',
          provider: 'intervals_icu',
          region: '',
          status: 'ACTIVE',
          externalAthleteId: 'i42',
          lastError: null,
          metadata: {},
        },
      ],
      mappings: [],
    });
    dispatcher.registerAdapter({
      provider: 'intervals_icu',
      syncSingleWorkout: jest.fn(async () => ({
        enabled: true,
        outcome: 'PARTIAL_FAILURE',
        export: {
          discovered: 1,
          created: 0,
          failed: 1,
          errors: ['w-1: Intervals.icu API HTTP 503 Service Unavailable'],
        },
      })),
    });

    const res = await service.syncWorkoutToProvider('u-1', 'w-1', 'intervals_icu', {
      now: NOW_SHANGHAI_NOV_4,
    });
    expect(res.item).toMatchObject({
      provider: 'intervals_icu',
      status: 'FAILED',
      canSync: true,
      errorCode: 'UPSTREAM_UNAVAILABLE',
    });
    expect(res.providers[0]?.status).toBe('FAILED');
  });

  it('blocks in-app sync and marks canSync=false for EXTERNAL_AI and THIRD_PARTY workouts', async () => {
    for (const origin of ['EXTERNAL_AI', 'THIRD_PARTY'] as const) {
      const { service, dispatcher } = makeHarness({
        workout: {
          id: 'w-ext',
          userId: 'u-1',
          origin,
          status: 'PLANNED',
          sportType: 'RUN',
          sportDefinitionCode: 'RUNNING',
          subSportType: null,
          scheduledDate: new Date('2026-11-05T00:00:00.000Z'),
          movedFromWorkoutId: null,
          links: [],
        },
        connections: [
          {
            id: 'conn-intervals',
            userId: 'u-1',
            provider: 'intervals_icu',
            region: '',
            status: 'ACTIVE',
            externalAthleteId: 'i42',
            lastError: null,
            metadata: {},
          },
        ],
        mappings: [],
      });
      const syncSingleWorkout = jest.fn(async () => ({ enabled: true }));
      dispatcher.registerAdapter({
        provider: 'intervals_icu',
        syncSingleWorkout: syncSingleWorkout as any,
      });

      const status = await service.getExternalSyncStatus('u-1', 'w-ext', {
        now: NOW_SHANGHAI_NOV_4,
      });
      expect(status.providers[0]).toMatchObject({
        provider: 'intervals_icu',
        canSync: false,
        errorCode: 'WORKOUT_READ_ONLY_ORIGIN',
      });

      await expect(
        service.syncWorkoutToProvider('u-1', 'w-ext', 'intervals_icu', {
          now: NOW_SHANGHAI_NOV_4,
        }),
      ).rejects.toThrow(BadRequestException);
      expect(syncSingleWorkout).not.toHaveBeenCalled();
    }
  });
});
