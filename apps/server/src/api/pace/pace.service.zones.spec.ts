import { SportType } from '@prisma/client';
import { PaceService } from './pace.service';
import { powerService } from '@/power/power.service';

describe('Zone endpoints without sportType query parameter (BUG-API-013)', () => {
  it('PaceService.getPaceZones defaults sportType to RUN instead of crashing when omitted', async () => {
    const getPaceZoneSettingResolved = jest
      .fn()
      .mockResolvedValue({ zones: [] });
    const service = new PaceService(
      {} as never,
      {} as never,
      {} as never,
      { getPaceZoneSettingResolved } as never,
    );

    const res = await service.getPaceZones(undefined, {
      userId: 'user-1',
      sportType: undefined,
    });

    expect(res).toEqual({ zones: [] });
    expect(getPaceZoneSettingResolved).toHaveBeenCalledWith(
      'user-1',
      SportType.RUN,
    );
  });

  it('powerService.getPowerZones defaults sportType to CYCLING instead of crashing when omitted', async () => {
    const getPowerZoneSettingResolved = jest
      .fn()
      .mockResolvedValue({ zones: [] });
    const service = new powerService(
      {} as never,
      {} as never,
      { getPowerZoneSettingResolved } as never,
      {} as never,
    );

    const res = await service.getPowerZones(undefined, {
      userId: 'user-1',
      sportType: undefined,
    });

    expect(res).toEqual({ zones: [] });
    expect(getPowerZoneSettingResolved).toHaveBeenCalledWith(
      'user-1',
      SportType.CYCLING,
    );
  });
});

describe('PaceService.getPaceZones empty-zone guard', () => {
  const activity = {
    id: 99,
    userId: 'user-1',
    hashId: 'act-pace-hash',
    sportType: SportType.RUN,
    startTime: new Date('2026-10-15T08:00:00.000Z'),
  };

  const persistedPaceRows = [
    {
      name: 'Easy',
      order: 1,
      duration: 900,
      percent: 60,
      min: 0.3,
      max: 0.36,
      avg: 0.33,
      color: '#3b82f6',
    },
    {
      name: 'Tempo',
      order: 2,
      duration: 600,
      percent: 40,
      min: 0.25,
      max: 0.3,
      avg: 0.27,
      color: '#22c55e',
    },
  ];

  it('returns persisted pace zones without recalculating or clearing t_activity_zone when resolved zones are empty', async () => {
    const deleteMany = jest.fn();
    const prisma = {
      $transaction: jest.fn(),
      activityZone: { deleteMany },
    };
    const sensorDataService = {
      getRecordSeriesMulti: jest.fn(),
    };
    const activityRead = {
      findReadyByHashId: jest.fn().mockResolvedValue(activity),
      zones: () => ({
        findMany: jest.fn().mockResolvedValue(persistedPaceRows),
      }),
    };
    const userService = {
      getComposedUserProfile: jest.fn().mockResolvedValue({}),
      getPaceZoneSettingResolved: jest.fn().mockResolvedValue({
        benchmark: undefined,
        zones: [],
      }),
    };

    const service = new PaceService(
      prisma as never,
      sensorDataService as never,
      activityRead as never,
      userService as never,
    );

    const res = await service.getPaceZones(activity.hashId, {
      userId: activity.userId,
    });

    expect(res.zones).toHaveLength(2);
    expect(res.zones[0]).toMatchObject({
      name: 'Easy',
      order: 1,
      duration: 900,
    });
    expect(sensorDataService.getRecordSeriesMulti).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it('returns persisted pace zones without clearing t_activity_zone when resolved zones are null or undefined', async () => {
    const prisma = {
      $transaction: jest.fn(),
    };
    const sensorDataService = {
      getRecordSeriesMulti: jest.fn(),
    };
    const activityRead = {
      findReadyByHashId: jest.fn().mockResolvedValue(activity),
      zones: () => ({
        findMany: jest.fn().mockResolvedValue(persistedPaceRows),
      }),
    };
    const userService = {
      getComposedUserProfile: jest.fn().mockResolvedValue({}),
      getPaceZoneSettingResolved: jest.fn().mockResolvedValue(null),
    };

    const service = new PaceService(
      prisma as never,
      sensorDataService as never,
      activityRead as never,
      userService as never,
    );

    const res = await service.getPaceZones(activity.hashId, {
      userId: activity.userId,
    });

    expect(res.zones).toHaveLength(2);
    expect(sensorDataService.getRecordSeriesMulti).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('returns empty zones without recalculating when neither persisted nor resolved pace zones exist', async () => {
    const prisma = {
      $transaction: jest.fn(),
    };
    const sensorDataService = {
      getRecordSeriesMulti: jest.fn(),
    };
    const activityRead = {
      findReadyByHashId: jest.fn().mockResolvedValue(activity),
      zones: () => ({
        findMany: jest.fn().mockResolvedValue([]),
      }),
    };
    const userService = {
      getComposedUserProfile: jest.fn().mockResolvedValue({}),
      getPaceZoneSettingResolved: jest.fn().mockResolvedValue({ zones: [] }),
    };

    const service = new PaceService(
      prisma as never,
      sensorDataService as never,
      activityRead as never,
      userService as never,
    );

    const res = await service.getPaceZones(activity.hashId, {
      userId: activity.userId,
    });

    expect(res).toEqual({ zones: [] });
    expect(sensorDataService.getRecordSeriesMulti).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
