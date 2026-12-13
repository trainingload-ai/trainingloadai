import { describe, expect, it, jest } from '@jest/globals';
import { SportType, ZoneBase } from '@prisma/client';
import { PaceService } from '../pace.service';

function createPaceService(options: {
  setting?: {
    benchmark?: ZoneBase | null;
    zones: Array<{ order: number; name: string; min?: number | null; max?: number | null }>;
  } | null;
  profile?: { tp?: number; cs?: number; vo2max?: number } | null;
  activityZoneRows?: Array<{
    order: number;
    name: string;
    color?: string | null;
    min?: number | null;
    max?: number | null;
    duration: number;
    avg?: number | null;
  }>;
}) {
  const prisma = {
    userZoneSetting: {
      findFirst: jest.fn(async () => options.setting ?? null),
    },
  };
  const activityRead = {
    zones: () => ({
      findMany: jest.fn(async () => options.activityZoneRows ?? []),
    }),
  };
  const userService = {
    getComposedUserProfile: jest.fn(async () => options.profile ?? null),
  };
  return new PaceService(
    prisma as never,
    {} as never,
    activityRead as never,
    userService as never,
  );
}

describe('HOME-06: PaceService.getPaceZonesDistribution canonical units and sources', () => {
  const range = [{ start: '2026-12-01', end: '2026-12-07' }];

  it('resolves percentage RUN TP=4 m/s zones to sec/km instead of returning raw 80-100', async () => {
    const service = createPaceService({
      setting: {
        benchmark: ZoneBase.TP,
        zones: [{ order: 1, name: 'Z4', min: 80, max: 100 }],
      },
      profile: { tp: 4 },
      activityZoneRows: [],
    });

    const [dist] = await service.getPaceZonesDistribution(
      range,
      'user-1',
      SportType.RUN,
    );
    expect(dist.zones[0]).toMatchObject({
      name: 'Z4',
      min: 250,
      max: 312.5,
      boundUnit: 'SEC_PER_KM',
      boundSource: 'SETTING_RESOLVED',
    });
  });

  it('converts persisted activity sec/m FRIEL bounds to sec/km and never overwrites them with changed settings', async () => {
    const service = createPaceService({
      setting: null,
      profile: null,
      activityZoneRows: [
        {
          order: 1,
          name: 'Z1',
          min: 0.391,
          max: 0.41,
          duration: 600,
          avg: 0.4,
        },
      ],
    });

    const [dist] = await service.getPaceZonesDistribution(
      range,
      'user-1',
      SportType.RUN,
    );
    expect(dist.zones[0]).toMatchObject({
      name: 'Z1',
      min: 391,
      max: 410,
      boundUnit: 'SEC_PER_KM',
      boundSource: 'ACTIVITY',
      duration: 600,
    });
  });

  it('resolves CYCLING (km/h with reciprocal inversion) and SWIM (sec/100m) percentage zones', async () => {
    const bikeService = createPaceService({
      setting: {
        benchmark: ZoneBase.TP,
        zones: [{ order: 1, name: 'Z4', min: 80, max: 100 }],
      },
      profile: { tp: 8 },
    });
    const [bikeDist] = await bikeService.getPaceZonesDistribution(
      range,
      'user-1',
      SportType.CYCLING,
    );
    expect(bikeDist.zones[0]).toMatchObject({
      min: 23,
      max: 28.8,
      boundUnit: 'KMH',
      boundSource: 'SETTING_RESOLVED',
    });

    const swimService = createPaceService({
      setting: {
        benchmark: ZoneBase.TP,
        zones: [{ order: 1, name: 'Z4', min: 80, max: 100 }],
      },
      profile: { tp: 1 },
    });
    const [swimDist] = await swimService.getPaceZonesDistribution(
      range,
      'user-1',
      SportType.SWIM,
    );
    expect(swimDist.zones[0]).toMatchObject({
      min: 100,
      max: 125,
      boundUnit: 'SEC_PER_100M',
      boundSource: 'SETTING_RESOLVED',
    });
  });

  it('preserves explicit PERCENT boundUnit when percentage setting lacks threshold', async () => {
    const service = createPaceService({
      setting: {
        benchmark: ZoneBase.TP,
        zones: [{ order: 1, name: 'Z4', min: 80, max: 100 }],
      },
      profile: {},
    });
    const [dist] = await service.getPaceZonesDistribution(
      range,
      'user-1',
      SportType.RUN,
    );
    expect(dist.zones[0]).toMatchObject({
      min: 80,
      max: 100,
      boundUnit: 'PERCENT',
      boundSource: 'SETTING_PERCENT',
    });
  });
});
