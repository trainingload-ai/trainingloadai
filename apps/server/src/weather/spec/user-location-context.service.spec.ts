import { describe, expect, it, jest } from '@jest/globals';
import { UserLocationSource } from '@prisma/client';
import { ActivityReadyEvent } from '@/analyze/activity-ready.events';
import {
  UserLocationContextService,
  fromCoordinateE2,
  toCoordinateE2,
} from '../user-location-context.service';
import { UserLocationActivityListener } from '../user-location-activity.listener';

const NOW = new Date('2026-12-24T12:00:00.000Z');

function makeConsent(granted = true) {
  return {
    isGranted: jest.fn(async () => granted),
  };
}

function makeUserQuery(accountDeletionRequestedAt: Date | null = null) {
  return {
    users: () => ({
      findUnique: jest.fn(async () => ({ accountDeletionRequestedAt })),
    }),
  };
}

function makePrisma(overrides: Record<string, unknown> = {}) {
  return {
    userLocationContext: {
      findUnique: jest.fn(async () => null),
      deleteMany: jest.fn(async () => ({ count: 1 })),
    },
    activity: {
      findMany: jest.fn(async () => []),
    },
    $queryRaw: jest.fn(async () => [{ observedAt: NOW }]),
    ...overrides,
  };
}

describe('UserLocationContextService', () => {
  it('rounds coordinates to 2 decimal places (e2) without negative zero', () => {
    expect(toCoordinateE2(31.2349)).toBe(3123);
    expect(toCoordinateE2(121.4751)).toBe(12148);
    expect(toCoordinateE2(-0.001)).toBe(0);
    expect(Object.is(toCoordinateE2(-0.001), -0)).toBe(false);
    expect(fromCoordinateE2(3123)).toBe(31.23);
  });

  it('enforces AiDataConsentService.isGranted() before writing or reading', async () => {
    const prisma = makePrisma();
    const consent = makeConsent(false);
    const service = new UserLocationContextService(
      prisma as never,
      consent as never,
      makeUserQuery() as never,
    );

    const clientResult = await service.upsertFromClient({
      userId: 'user-1',
      latitude: 31.23,
      longitude: 121.47,
      capturedAt: NOW.toISOString(),
      accuracyMeters: 500,
      now: NOW,
    });
    expect(clientResult).toEqual({
      ok: true,
      status: 'CONSENT_REQUIRED',
      observedAt: null,
    });

    const activityResult = await service.upsertFromActivity({
      userId: 'user-1',
      activityId: 42,
      latitude: 31.23,
      longitude: 121.47,
      observedAt: NOW,
      now: NOW,
    });
    expect(activityResult).toEqual({
      updated: false,
      reason: 'CONSENT_REQUIRED',
      observedAt: null,
    });

    const active = await service.getActiveLocation('user-1', NOW);
    expect(active).toBeNull();
    expect(consent.isGranted).toHaveBeenCalledTimes(3);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(prisma.userLocationContext.findUnique).not.toHaveBeenCalled();
  });

  it('rejects writes for accounts with pending deletion without throwing', async () => {
    const prisma = makePrisma();
    const service = new UserLocationContextService(
      prisma as never,
      makeConsent(true) as never,
      makeUserQuery(new Date('2026-12-24T10:00:00.000Z')) as never,
    );

    await expect(
      service.upsertFromClient({
        userId: 'user-1',
        latitude: 31.23,
        longitude: 121.47,
        capturedAt: NOW.toISOString(),
        now: NOW,
      }),
    ).resolves.toEqual({ ok: true, status: 'IGNORED', observedAt: null });

    await expect(
      service.upsertFromActivity({
        userId: 'user-1',
        activityId: 42,
        latitude: 31.23,
        longitude: 121.47,
        observedAt: NOW,
        now: NOW,
      }),
    ).resolves.toEqual({
      updated: false,
      reason: 'ACCOUNT_DELETING',
      observedAt: null,
    });
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('classifies same-grid client conflict within 15 minutes as THROTTLED and older out-of-order reports as IGNORED', async () => {
    const prisma = makePrisma({
      $queryRaw: jest.fn(async () => []),
      userLocationContext: {
        findUnique: jest.fn(async () => ({
          source: UserLocationSource.CLIENT,
          latitudeE2: 3123,
          longitudeE2: 12147,
          observedAt: new Date('2026-12-24T11:55:00.000Z'),
          updatedAt: new Date('2026-12-24T11:55:00.000Z'),
        })),
      },
    });
    const service = new UserLocationContextService(
      prisma as never,
      makeConsent(true) as never,
      makeUserQuery() as never,
    );

    // Newer observation on same grid within 15m -> THROTTLED
    await expect(
      service.upsertFromClient({
        userId: 'user-1',
        latitude: 31.231,
        longitude: 121.472,
        capturedAt: '2026-12-24T11:58:00.000Z',
        now: NOW,
      }),
    ).resolves.toEqual({
      ok: true,
      status: 'THROTTLED',
      observedAt: '2026-12-24T11:55:00.000Z',
    });

    // Older out-of-order observation -> IGNORED
    await expect(
      service.upsertFromClient({
        userId: 'user-1',
        latitude: 31.231,
        longitude: 121.472,
        capturedAt: '2026-12-24T11:50:00.000Z',
        now: NOW,
      }),
    ).resolves.toEqual({
      ok: true,
      status: 'IGNORED',
      observedAt: '2026-12-24T11:55:00.000Z',
    });
  });

  it('enforces the 7-day TTL in getActiveLocation and 30-day cutoff in pruneStaleLocations', async () => {
    const freshRow = {
      latitudeE2: 3123,
      longitudeE2: 12147,
      source: UserLocationSource.ACTIVITY,
      observedAt: new Date(NOW.getTime() - 6 * 86_400_000),
      accuracyMeters: null,
    };
    const expiredRow = {
      ...freshRow,
      observedAt: new Date(NOW.getTime() - 7 * 86_400_000 - 1_000),
    };
    const findUnique = jest
      .fn<() => Promise<typeof freshRow | null>>()
      .mockResolvedValueOnce(freshRow)
      .mockResolvedValueOnce(expiredRow);
    const deleteMany = jest.fn(async () => ({ count: 4 }));
    const prisma = makePrisma({
      userLocationContext: { findUnique, deleteMany },
    });
    const service = new UserLocationContextService(
      prisma as never,
      makeConsent(true) as never,
      makeUserQuery() as never,
    );

    const active = await service.getActiveLocation('user-1', NOW);
    expect(active).toEqual({
      latitude: 31.23,
      longitude: 121.47,
      source: UserLocationSource.ACTIVITY,
      observedAt: freshRow.observedAt,
      capturedAt: freshRow.observedAt.toISOString(),
      accuracyMeters: null,
    });

    await expect(service.getActiveLocation('user-1', NOW)).resolves.toBeNull();

    await expect(service.pruneStaleLocations(NOW)).resolves.toBe(4);
    expect(deleteMany).toHaveBeenCalledWith({
      where: {
        observedAt: {
          lt: new Date(NOW.getTime() - 30 * 86_400_000),
        },
      },
    });
  });

  it('starts and cleans up the periodic prune timer cleanly outside NODE_ENV=test', () => {
    const previousEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const service = new UserLocationContextService(
      makePrisma() as never,
      makeConsent(true) as never,
      makeUserQuery() as never,
    );
    try {
      service.onModuleInit();
      service.onModuleDestroy();
    } finally {
      process.env.NODE_ENV = previousEnv;
    }
  });
});

describe('UserLocationActivityListener', () => {
  it('picks the newest eligible outdoor activity from ACTIVITY_READY_EVENT and skips indoor/virtual ones', async () => {
    const recentNow = new Date();
    const newestVirtualTime = new Date(recentNow.getTime() - 10 * 60_000);
    const eligibleOutdoorTime = new Date(recentNow.getTime() - 60 * 60_000);
    const olderOutdoorTime = new Date(recentNow.getTime() - 3 * 3_600_000);

    const prisma = {
      activity: {
        findMany: jest.fn(async () => [
          {
            id: 300,
            state: 1,
            mergedIntoActivityId: null,
            processingStatus: 'READY',
            sportDefinitionCode: 'ROAD_CYCLING',
            subSport: 58, // virtual_activity -> blocked
            startLat: 51.5,
            startLng: -0.12,
            distance: 25_000,
            startTime: newestVirtualTime,
            activitySources: [
              { metadata: { fitContext: { deviceName: 'Zwift' } } },
            ],
          },
          {
            id: 299,
            state: 1,
            mergedIntoActivityId: null,
            processingStatus: 'READY',
            sportDefinitionCode: 'ROAD_RUNNING',
            subSport: 7,
            startLat: 31.2304,
            startLng: 121.4737,
            distance: 10_000,
            startTime: eligibleOutdoorTime,
            activitySources: [
              { metadata: { fitContext: { deviceName: 'Garmin' } } },
            ],
          },
          {
            id: 298,
            state: 1,
            mergedIntoActivityId: null,
            processingStatus: 'READY',
            sportDefinitionCode: 'ROAD_RUNNING',
            subSport: 7,
            startLat: 39.9042,
            startLng: 116.4074,
            distance: 8_000,
            startTime: olderOutdoorTime,
            activitySources: [],
          },
        ]),
      },
    };
    const userLocationContext = {
      upsertFromActivity: jest.fn(async () => ({
        updated: true,
        reason: 'UPDATED',
        observedAt: eligibleOutdoorTime.toISOString(),
      })),
      deleteForUser: jest.fn(async () => 1),
    };
    const listener = new UserLocationActivityListener(
      prisma as never,
      userLocationContext as never,
    );

    await listener.handleActivityReady(
      new ActivityReadyEvent('user-1', [298, 299, 300], newestVirtualTime),
    );

    expect(userLocationContext.upsertFromActivity).toHaveBeenCalledTimes(1);
    expect(userLocationContext.upsertFromActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        activityId: 299,
        latitude: 31.2304,
        longitude: 121.4737,
        observedAt: eligibleOutdoorTime,
      }),
    );
  });

  it('skips querying DB when latestActivityStartTime is older than 7 days', async () => {
    const prisma = { activity: { findMany: jest.fn() } };
    const userLocationContext = { upsertFromActivity: jest.fn() };
    const listener = new UserLocationActivityListener(
      prisma as never,
      userLocationContext as never,
    );

    await listener.handleActivityReady(
      new ActivityReadyEvent(
        'user-1',
        [1, 2],
        new Date(Date.now() - 8 * 86_400_000),
      ),
    );

    expect(prisma.activity.findMany).not.toHaveBeenCalled();
    expect(userLocationContext.upsertFromActivity).not.toHaveBeenCalled();
  });

  it('immediately deletes user location when AI_DATA_CONSENT_CHANGED_EVENT reports granted=false', async () => {
    const userLocationContext = {
      upsertFromActivity: jest.fn(),
      deleteForUser: jest.fn(async () => 1),
    };
    const listener = new UserLocationActivityListener(
      {} as never,
      userLocationContext as never,
    );

    await listener.handleAiDataConsentChanged({
      userId: 'user-1',
      granted: true,
      decidedAt: NOW.toISOString(),
    });
    expect(userLocationContext.deleteForUser).not.toHaveBeenCalled();

    await listener.handleAiDataConsentChanged({
      userId: 'user-1',
      granted: false,
      decidedAt: NOW.toISOString(),
    });
    expect(userLocationContext.deleteForUser).toHaveBeenCalledWith('user-1');
  });
});
