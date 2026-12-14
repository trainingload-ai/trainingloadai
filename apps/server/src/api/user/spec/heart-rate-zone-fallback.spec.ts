import { describe, expect, it, jest } from '@jest/globals';
import { SportType, ZoneBase, ZoneType } from '@prisma/client';
import { UserService } from '../user.service';
import { HeartRateService } from '@/heart-rate/heart-rate.service';

function createUserServiceWithZones(
  rowsBySport: Partial<
    Record<
      SportType,
      {
        benchmark: ZoneBase;
        zones: Array<{ order: number; name: string; min: number; max: number }>;
      }
    >
  >,
  profile: Record<string, unknown> = { maxHeartRate: 190, lthr: 170 },
) {
  const findUnique = jest.fn(
    async ({
      where,
    }: {
      where: {
        userId_sportType_zoneType: {
          userId: string;
          sportType: SportType;
          zoneType: ZoneType;
        };
      };
    }) => {
      const { sportType, zoneType } = where.userId_sportType_zoneType;
      if (zoneType !== ZoneType.HEART_RATE) return null;
      const hit = rowsBySport[sportType];
      return hit ? { id: 1, sportType, zoneType, ...hit } : null;
    },
  );
  const findMany = jest.fn(
    async ({
      where,
    }: {
      where: { userId: string; sportType?: SportType; zoneType?: ZoneType };
    }) => {
      return Object.entries(rowsBySport)
        .filter(
          ([sport]) =>
            !where.sportType || sport === where.sportType,
        )
        .map(([sport, row]) => ({
          id: 1,
          sportType: sport,
          zoneType: ZoneType.HEART_RATE,
          ...row,
        }));
    },
  );

  const service = new UserService(
    {
      userZoneSetting: { findUnique, findMany },
    } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {
      zoneSettings: () => ({ findUnique, findMany }),
    } as never,
    {} as never,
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
    .mockResolvedValue(profile as never);
  return { service, findUnique };
}

describe('Heart rate zone specialization and general fallback', () => {
  it('uses sport-specific HR zones when configured for the requested sport', async () => {
    const { service } = createUserServiceWithZones({
      UNKNOWN: {
        benchmark: ZoneBase.CUSTOM,
        zones: [
          { order: 1, name: 'General Z1', min: 100, max: 120 },
          { order: 2, name: 'General Z2', min: 120, max: 140 },
        ],
      },
      RUN: {
        benchmark: ZoneBase.CUSTOM,
        zones: [
          { order: 1, name: 'Run Z1', min: 110, max: 135 },
          { order: 2, name: 'Run Z2', min: 135, max: 155 },
        ],
      },
    });

    const runResult = await service.getHeartRateZoneSetting(
      'athlete-1',
      SportType.RUN,
    );
    expect(runResult.configurationSource).toBe('saved');
    expect(runResult.zones.map((z) => z.name)).toEqual(['Run Z1', 'Run Z2']);
    expect(runResult.zones[0]).toMatchObject({ min: 110, max: 135 });
  });

  it('falls back to general (UNKNOWN) HR zones when sport-specific zones are absent for CYCLING or SWIM', async () => {
    const { service } = createUserServiceWithZones({
      UNKNOWN: {
        benchmark: ZoneBase.CUSTOM,
        zones: [
          { order: 1, name: 'General Z1', min: 100, max: 125 },
          { order: 2, name: 'General Z2', min: 125, max: 145 },
        ],
      },
    });

    const cyclingResult = await service.getHeartRateZoneSetting(
      'athlete-1',
      SportType.CYCLING,
    );
    expect(cyclingResult.configurationSource).toBe('saved');
    expect(cyclingResult.zones.map((z) => z.name)).toEqual([
      'General Z1',
      'General Z2',
    ]);

    const swimResult = await service.getHeartRateZoneSetting(
      'athlete-1',
      SportType.SWIM,
    );
    expect(swimResult.configurationSource).toBe('saved');
    expect(swimResult.zones.map((z) => z.name)).toEqual([
      'General Z1',
      'General Z2',
    ]);

    const status = await service.getZoneSourceStatus(
      'athlete-1',
      SportType.CYCLING,
    );
    expect(status.heartRate).toEqual({
      configured: true,
      source: 'custom',
      zoneCount: 2,
    });
  });

  it('falls back to profile-derived general HR zones when no custom HR zone rows exist', async () => {
    const { service } = createUserServiceWithZones(
      {},
      { maxHeartRate: 190, restingHeartRate: 50 },
    );

    const swimResult = await service.getHeartRateZoneSetting(
      'athlete-1',
      SportType.SWIM,
    );
    expect(swimResult.configurationSource).toBe('generated');
    expect(swimResult.zones.length).toBeGreaterThan(0);
  });

  it('returns resolved HR zone definitions with 0 duration when distribution query has no activities in range', async () => {
    const { service: userService } = createUserServiceWithZones({
      UNKNOWN: {
        benchmark: ZoneBase.CUSTOM,
        zones: [
          { order: 1, name: 'General Z1', min: 100, max: 125 },
          { order: 2, name: 'General Z2', min: 125, max: 145 },
        ],
      },
    });

    const hrService = new HeartRateService(
      {
        zones: () => ({
          findMany: jest.fn(async () => []),
        }),
      } as never,
      {} as never,
      {} as never,
      userService,
      {} as never,
    );

    const dist = await hrService.getHeartRateZonesDistribution(
      [{ start: '2026-12-01', end: '2026-12-07' }],
      'athlete-1',
      SportType.SWIM,
    );

    expect(dist).toHaveLength(1);
    expect(dist[0]?.zones).toEqual([
      expect.objectContaining({
        order: 1,
        name: 'General Z1',
        min: 100,
        max: 125,
        duration: 0,
        percent: 0,
      }),
      expect.objectContaining({
        order: 2,
        name: 'General Z2',
        min: 125,
        max: 145,
        duration: 0,
        percent: 0,
      }),
    ]);
  });
});
