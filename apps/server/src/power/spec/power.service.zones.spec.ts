import { PowerZoneModel, SportType, ZoneBase, ZoneType } from '@prisma/client';
import { UserService } from '@/api/user/user.service';
import { powerService } from '../power.service';

const baseActivity = {
  id: 42,
  userId: 'user-1',
  hashId: 'act-power-hash',
  sportType: SportType.CYCLING,
  startTime: new Date('2026-10-15T08:00:00.000Z'),
};

const persistedPowerRows = [
  {
    name: 'Active Recovery',
    order: 1,
    duration: 300,
    percent: 20,
    min: 0,
    max: 166,
    avg: 140,
    color: '#94a3b8',
  },
  {
    name: 'Endurance',
    order: 2,
    duration: 600,
    percent: 40,
    min: 166,
    max: 225,
    avg: 200,
    color: '#3b82f6',
  },
  {
    name: 'Tempo',
    order: 3,
    duration: 300,
    percent: 20,
    min: 225,
    max: 269,
    avg: 250,
    color: '#22c55e',
  },
  {
    name: 'Threshold',
    order: 4,
    duration: 180,
    percent: 12,
    min: 269,
    max: 314,
    avg: 295,
    color: '#eab308',
  },
  {
    name: 'VO2 Max',
    order: 5,
    duration: 60,
    percent: 4,
    min: 314,
    max: 358,
    avg: 335,
    color: '#f97316',
  },
  {
    name: 'Anaerobic',
    order: 6,
    duration: 45,
    percent: 3,
    min: 358,
    max: 447,
    avg: 390,
    color: '#ef4444',
  },
  {
    name: 'Neuromuscular',
    order: 7,
    duration: 15,
    percent: 1,
    min: 447,
    max: null,
    avg: 520,
    color: '#a855f7',
  },
];

function createMockPrisma() {
  const deleteMany = jest.fn().mockResolvedValue({ count: 7 });
  const createMany = jest.fn().mockResolvedValue({ count: 7 });
  const executeRawUnsafe = jest.fn().mockResolvedValue(1);
  const tx = {
    $executeRawUnsafe: executeRawUnsafe,
    activityZone: {
      deleteMany,
      createMany,
    },
  };
  const prisma = {
    $transaction: jest.fn(async (cb: (client: typeof tx) => Promise<void>) =>
      cb(tx),
    ),
  };
  return { prisma, deleteMany, createMany, executeRawUnsafe };
}

function createSensorRecords() {
  return [
    { time: '2026-10-15T08:00:00.000Z', power: 150 },
    { time: '2026-10-15T08:00:01.000Z', power: 210 },
    { time: '2026-10-15T08:00:02.000Z', power: 280 },
    { time: '2026-10-15T08:00:03.000Z', power: 340 },
    { time: '2026-10-15T08:00:04.000Z', power: 480 },
  ];
}

describe('powerService.getPowerZones regression guards', () => {
  it('maps lowercase composed profile ftp/cp to uppercase FTP/CP and persists all 7 power zones without custom zone settings', async () => {
    const { prisma, deleteMany, createMany } = createMockPrisma();
    const sensorDataService = {
      getRecordSeriesMulti: jest.fn().mockResolvedValue(createSensorRecords()),
    };
    const activityRead = {
      findReadyByHashId: jest.fn().mockResolvedValue(baseActivity),
      zones: () => ({
        findMany: jest.fn().mockResolvedValue([]),
      }),
    };
    const composedProfile = {
      ftp: 296,
      cp: 311,
      powerZoneModel: PowerZoneModel.FRIEL,
    };
    const fakeUserService = {
      users: {
        zoneSettings: () => ({
          findUnique: jest.fn().mockResolvedValue(null),
        }),
      },
      getComposedUserProfile: jest.fn().mockResolvedValue(composedProfile),
      getPowerZoneSettingResolved: jest.fn(),
    };
    fakeUserService.getPowerZoneSettingResolved.mockImplementation(
      (
        userId: string,
        sportType?: SportType,
        userProfile?: {
          FTP?: number;
          CP?: number;
          powerZoneModel?: PowerZoneModel;
        },
      ) =>
        UserService.prototype.getPowerZoneSettingResolved.call(
          fakeUserService,
          userId,
          sportType,
          userProfile,
        ),
    );

    const service = new powerService(
      sensorDataService as never,
      prisma as never,
      fakeUserService as never,
      activityRead as never,
    );

    const result = await service.getPowerZones(baseActivity.hashId, {
      userId: baseActivity.userId,
    });

    expect(fakeUserService.getPowerZoneSettingResolved).toHaveBeenCalledWith(
      baseActivity.userId,
      SportType.CYCLING,
      {
        FTP: 296,
        CP: 311,
        powerZoneModel: PowerZoneModel.FRIEL,
      },
    );
    expect(result?.benchmark).toBe(ZoneBase.FTP);
    expect(result?.zones).toHaveLength(7);
    expect(result?.zones[0]).toMatchObject({
      order: 1,
      name: 'Active Recovery',
      min: 0,
      max: 166,
    });
    expect(result?.zones[3]).toMatchObject({
      order: 4,
      name: 'Threshold',
      min: 269,
      max: 314,
    });
    expect(deleteMany).toHaveBeenCalledWith({
      where: { activityId: baseActivity.id, zoneType: ZoneType.POWER },
    });
    expect(createMany).toHaveBeenCalledTimes(1);
    expect(createMany.mock.calls[0][0].data).toHaveLength(7);
  });

  it('preserves persisted power zones and does not clear t_activity_zone when resolved zones are empty', async () => {
    const { prisma, deleteMany, createMany } = createMockPrisma();
    const sensorDataService = {
      getRecordSeriesMulti: jest.fn().mockResolvedValue(createSensorRecords()),
    };
    const activityRead = {
      findReadyByHashId: jest.fn().mockResolvedValue(baseActivity),
      zones: () => ({
        findMany: jest.fn().mockResolvedValue(persistedPowerRows),
      }),
    };
    const userService = {
      getComposedUserProfile: jest.fn().mockResolvedValue({
        ftp: undefined,
        cp: undefined,
        powerZoneModel: PowerZoneModel.FRIEL,
      }),
      getPowerZoneSettingResolved: jest.fn().mockResolvedValue({
        benchmark: undefined,
        zones: [],
      }),
    };

    const service = new powerService(
      sensorDataService as never,
      prisma as never,
      userService as never,
      activityRead as never,
    );

    const result = await service.getPowerZones(baseActivity.hashId, {
      userId: baseActivity.userId,
    });

    expect(result?.zones).toHaveLength(7);
    expect(result?.zones[0]).toMatchObject({
      name: 'Active Recovery',
      order: 1,
      duration: 300,
    });
    expect(sensorDataService.getRecordSeriesMulti).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(deleteMany).not.toHaveBeenCalled();
    expect(createMany).not.toHaveBeenCalled();
  });

  it('preserves persisted power zones when getPowerZoneSettingResolved returns undefined', async () => {
    const { prisma, deleteMany } = createMockPrisma();
    const sensorDataService = {
      getRecordSeriesMulti: jest.fn(),
    };
    const activityRead = {
      findReadyByHashId: jest.fn().mockResolvedValue(baseActivity),
      zones: () => ({
        findMany: jest.fn().mockResolvedValue(persistedPowerRows),
      }),
    };
    const userService = {
      getComposedUserProfile: jest.fn().mockResolvedValue({}),
      getPowerZoneSettingResolved: jest.fn().mockResolvedValue(undefined),
    };

    const service = new powerService(
      sensorDataService as never,
      prisma as never,
      userService as never,
      activityRead as never,
    );

    const result = await service.getPowerZones(baseActivity.hashId, {
      userId: baseActivity.userId,
    });

    expect(result?.zones).toHaveLength(7);
    expect(sensorDataService.getRecordSeriesMulti).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(deleteMany).not.toHaveBeenCalled();
  });
});
