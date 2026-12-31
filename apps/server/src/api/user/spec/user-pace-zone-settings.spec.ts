import { describe, expect, it, jest } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import {
  ChangeSource,
  PaceZoneModel,
  SportType,
  ThirdPartyProvider,
  ZoneBase,
  ZoneType,
} from '@prisma/client';
import type { UserZoneSetting } from '@/utils/zones';
import { UserService } from '../user.service';

function createService(
  saved: UserZoneSetting | null,
  profile = {
    paceZoneModel: PaceZoneModel.DANIELS,
    vo2max: 16.9,
    tp: 4,
    cs: 5,
  },
) {
  const service = new UserService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {
      zoneSettings: () => ({ findUnique: jest.fn(async () => saved) }),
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
  return service;
}

const zones = [{ name: 'Configured zone', order: 1, min: 80, max: 100 }];

describe('UserService pace zone calculation benchmark', () => {
  it('generates Daniels from VDOT despite an available TP', async () => {
    const result = await createService(null).getPaceZoneSettingResolved(
      'user-1',
      SportType.RUN,
    );
    expect(result).toMatchObject({
      benchmark: ZoneBase.VO2MAX,
      model: PaceZoneModel.DANIELS,
      configurationSource: 'generated',
    });
    expect(result.zones[2].min * 1000).toBeCloseTo(582.839, 2);
  });

  it.each([
    [ZoneBase.TP, 0.25, 0.3125],
    [ZoneBase.CS, 0.2, 0.25],
    [ZoneBase.VO2MAX, 0.536212, 0.670265],
  ])(
    'uses the saved %s benchmark regardless of the automatic model',
    async (benchmark, min, max) => {
      const result = await createService({
        benchmark,
        zones,
      }).getPaceZoneSettingResolved('user-1', SportType.RUN);
      expect(result).toMatchObject({
        benchmark,
        configurationSource: 'saved',
        model: null,
      });
      expect(result.zones).toHaveLength(1);
      expect(result.zones[0].min).toBeCloseTo(min as number, 6);
      expect(result.zones[0].max).toBeCloseTo(max as number, 6);
    },
  );

  it.each([
    [ZoneBase.TP, { tp: undefined }],
    [ZoneBase.CS, { cs: undefined }],
    [ZoneBase.VO2MAX, { vo2max: undefined }],
    [ZoneBase.VO2MAX, { vo2max: -1 }],
  ])(
    'does not replace missing or invalid saved %s with another benchmark',
    async (benchmark, missing) => {
      const service = createService(
        { benchmark, zones },
        {
          paceZoneModel: PaceZoneModel.DANIELS,
          vo2max: 16.9,
          tp: 4,
          cs: 5,
          ...missing,
        },
      );
      await expect(
        service.getPaceZoneSettingResolved('user-1', SportType.RUN),
      ).resolves.toEqual({
        benchmark,
        configurationSource: 'saved',
        model: null,
        zones: [],
      });
    },
  );

  it('preserves absolute custom zones', async () => {
    const customZones = [{ name: 'Custom', min: 0.3, max: 0.4 }];
    const result = await createService({
      benchmark: ZoneBase.CUSTOM,
      zones: customZones,
    }).getPaceZoneSettingResolved('user-1', SportType.RUN);
    expect(result.zones).toEqual(customZones);
    expect(result.benchmark).toBe(ZoneBase.CUSTOM);
  });

  it('normalizes invalid sportType to RUN across saved and generated pace/power zone resolution', async () => {
    const invalidSport = 'INVALID_SPORT' as unknown as SportType;
    const generatedPace = await createService(null).getPaceZoneSettingResolved(
      'user-1',
      invalidSport,
    );
    expect(generatedPace.configurationSource).toBe('generated');
    expect(generatedPace.zones.length).toBeGreaterThan(0);

    const savedPace = await createService({
      benchmark: ZoneBase.TP,
      zones,
    }).getPaceZoneSettingResolved('user-1', invalidSport);
    expect(savedPace.configurationSource).toBe('saved');
    expect(savedPace.zones).toHaveLength(1);

    const generatedPower = await createService(null, {
      paceZoneModel: PaceZoneModel.DANIELS,
      ftp: 260,
      vo2max: 16.9,
      tp: 4,
      cs: 5,
    } as never).getPowerZoneSettingResolved('user-1', invalidSport);
    expect(generatedPower.configurationSource).toBe('generated');
    expect(generatedPower.zones.length).toBeGreaterThan(0);
  });

  it('rejects dirty seconds saved under non-CUSTOM pace benchmark with INVALID_ZONE_PERCENT_RANGE', async () => {
    const service = createService(null);
    let caught: unknown;
    try {
      await service.upsertZoneSetting(
        'user-1',
        SportType.RUN,
        ZoneType.PACE,
        [
          { name: 'Z1', min: 315, max: 360 },
          { name: 'Z2', min: 270, max: 315 },
        ],
        ZoneBase.TP,
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(BadRequestException);
    expect((caught as BadRequestException).getResponse()).toMatchObject({
      code: 'INVALID_ZONE_PERCENT_RANGE',
    });
  });

  it('rejects out-of-range and non-monotonic CUSTOM pace zones on write', async () => {
    const service = createService(null);
    await expect(
      service.upsertZoneSetting(
        'user-1',
        SportType.RUN,
        ZoneType.PACE,
        [{ name: 'Z1', min: 60, max: 110 }],
        ZoneBase.CUSTOM,
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'INVALID_CUSTOM_PACE_RANGE' }),
    });

    await expect(
      service.upsertZoneSetting(
        'user-1',
        SportType.RUN,
        ZoneType.PACE,
        [
          { name: 'Z1', min: 300, max: 400 },
          { name: 'Z2', min: 350, max: 450 },
        ],
        ZoneBase.CUSTOM,
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'INVALID_ZONE_MONOTONICITY' }),
    });
  });

  it('ZN02: rejects TP 2.5 m/s with 30% Z1 on save (0.75 m/s < 0.8 m/s) and reports diagnostic status if threshold later drops', async () => {
    const lowTpService = createService(null, {
      paceZoneModel: PaceZoneModel.DANIELS,
      vo2max: 16.9,
      tp: 2.5,
      cs: 5,
    });
    await expect(
      lowTpService.upsertZoneSetting(
        'user-1',
        SportType.RUN,
        ZoneType.PACE,
        [
          { name: 'Z1', min: 30, max: 78 },
          { name: 'Z2', min: 78, max: 88 },
        ],
        ZoneBase.TP,
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'INVALID_ZONE_PERCENT_RANGE',
        zoneIndex: 0,
      }),
    });

    // If a zone was previously saved under a higher TP and TP later drops to 2.5 m/s,
    // getPaceZoneSettingResolved returns an explicit diagnostic resolutionIssue.
    const droppedTpService = createService(
      {
        benchmark: ZoneBase.TP,
        zones: [
          { name: 'Z1', order: 1, min: 30, max: 78 },
          { name: 'Z2', order: 2, min: 78, max: 88 },
        ],
      },
      {
        paceZoneModel: PaceZoneModel.DANIELS,
        vo2max: 16.9,
        tp: 2.5,
        cs: 5,
      },
    );
    await expect(
      droppedTpService.getPaceZoneSettingResolved('user-1', SportType.RUN),
    ).resolves.toMatchObject({
      benchmark: ZoneBase.TP,
      configurationSource: 'saved',
      zones: [],
      resolutionIssue: 'PHYSIOLOGICAL_BOUNDS_EXCEEDED',
    });

    // Raising Z1 min to 32% (0.80 m/s) resolves cleanly
    const recoveredService = createService(
      {
        benchmark: ZoneBase.TP,
        zones: [
          { name: 'Z1', order: 1, min: 32, max: 78 },
          { name: 'Z2', order: 2, min: 78, max: 88 },
        ],
      },
      {
        paceZoneModel: PaceZoneModel.DANIELS,
        vo2max: 16.9,
        tp: 2.5,
        cs: 5,
      },
    );
    const resolved = await recoveredService.getPaceZoneSettingResolved(
      'user-1',
      SportType.RUN,
    );
    expect(resolved.zones).toHaveLength(2);
    expect(resolved.resolutionIssue).toBeUndefined();
  });

  it('ZN04: accepts single CUSTOM cycling zone 5-9 km/h on write with explicit DISPLAY unit', async () => {
    const service = createService(null);
    const fakeTx = {
      userZoneSetting: {
        findUnique: jest.fn(async () => ({ id: 1, zones: [] })),
        upsert: jest.fn(async () => ({ id: 1, zones: [] })),
      },
      userZones: {
        deleteMany: jest.fn(async () => ({ count: 0 })),
        createMany: jest.fn(async () => ({ count: 1 })),
      },
      userZoneSettingVersion: {
        create: jest.fn(async () => ({ createdAt: new Date() })),
      },
    };
    (service as any).prisma = {
      $transaction: jest.fn(async (fn: (tx: typeof fakeTx) => Promise<unknown>) =>
        fn(fakeTx),
      ),
    };
    (service as any).zoneVersions = {
      recordZoneVersion: jest.fn(async () => undefined),
    };
    (service as any).events = {
      emitAsync: jest.fn(async () => undefined),
    };
    await expect(
      service.upsertZoneSetting(
        'user-1',
        SportType.CYCLING,
        ZoneType.PACE,
        [{ name: 'Z1', min: 5, max: 9 }],
        ZoneBase.CUSTOM,
      ),
    ).resolves.toBeDefined();
  });

  it('preserves USER_MANUAL zones when preserveUserManual is set and updates SYSTEM_IMPORTED zones', async () => {
    const service = createService(null);
    const manualTx = {
      userZoneSetting: {
        findUnique: jest.fn(async () => ({
          id: 1,
          changeSource: ChangeSource.USER_MANUAL,
          benchmark: ZoneBase.FTP,
          zones: [{ order: 1, min: 0, max: 60, name: 'Custom Z1', color: null }],
        })),
        upsert: jest.fn(async () => ({ id: 1, zones: [] })),
      },
      userZones: {
        deleteMany: jest.fn(async () => ({ count: 0 })),
        createMany: jest.fn(async () => ({ count: 2 })),
      },
      userZoneSettingVersion: {
        create: jest.fn(async () => ({ createdAt: new Date() })),
      },
    };
    (service as any).prisma = {
      $transaction: jest.fn(async (fn: (tx: typeof manualTx) => Promise<unknown>) =>
        fn(manualTx),
      ),
    };
    (service as any).events = {
      emitAsync: jest.fn(async () => undefined),
    };

    const skipped = await service.upsertZoneSetting(
      'user-1',
      SportType.CYCLING,
      ZoneType.POWER,
      [
        { name: 'Z1', min: 0, max: 55 },
        { name: 'Z2', min: 55, max: null },
      ],
      ZoneBase.FTP,
      {
        changeSource: ChangeSource.SYSTEM_IMPORTED,
        preserveUserManual: true,
        originProvider: ThirdPartyProvider.intervals_icu,
      },
    );
    expect(skipped).toBeNull();
    expect(manualTx.userZoneSetting.upsert).not.toHaveBeenCalled();
    expect(manualTx.userZones.deleteMany).not.toHaveBeenCalled();

    manualTx.userZoneSetting.findUnique.mockResolvedValueOnce({
      id: 1,
      changeSource: ChangeSource.SYSTEM_IMPORTED,
      benchmark: ZoneBase.FTP,
      zones: [{ order: 1, min: 0, max: 50, name: 'Old Z1', color: null }],
    });
    const updated = await service.upsertZoneSetting(
      'user-1',
      SportType.CYCLING,
      ZoneType.POWER,
      [
        { name: 'Z1', min: 0, max: 55 },
        { name: 'Z2', min: 55, max: null },
      ],
      ZoneBase.FTP,
      {
        changeSource: ChangeSource.SYSTEM_IMPORTED,
        preserveUserManual: true,
        originProvider: ThirdPartyProvider.intervals_icu,
      },
    );
    expect(updated).toBeDefined();
    expect(manualTx.userZoneSetting.upsert).toHaveBeenCalledTimes(1);
  });
});
