import { describe, expect, it, jest } from '@jest/globals';
import dayjs = require('dayjs');
import utc = require('dayjs/plugin/utc');
import { MetricSource, SportType, UserFitnessMetricType } from '@prisma/client';
import { PMCService } from '../pmc.service';
import { PMCController } from '../pmc.controller';
import { PmcRepository } from '../persistence/pmc.repository';
import { ActivityReadService } from '../../api/activity/activity-read.service';
import { LoadReadoutService } from '../../api/activity/load-readout.service';
import { UserQueryService } from '../../api/user/user-query.service';
import { UserIdentityRepository } from '../../api/user/persistence/user-identity.repository';
import { PMC_ALGORITHM_VERSION } from '../pmc-formula';

jest.mock('@/oauth/oauth-hybrid-auth.guard', () => ({
  OAuthHybridAuthGuard: class {},
}));

dayjs.extend(utc);

function pmcDependencies(prisma: object) {
  const activityRead = new ActivityReadService(prisma as never);
  const users = new UserQueryService(
    new UserIdentityRepository(prisma as never),
  );
  return [
    new PmcRepository(
      prisma as never,
      { requestUpdate: async () => ({}) } as never,
    ),
    activityRead,
    new LoadReadoutService(prisma as never, activityRead, users, {} as never),
    users,
  ] as const;
}

function createPmcService(
  prisma: object,
  overrides?: { userService?: object; analysisConfigs?: object },
): PMCService {
  return new PMCService(
    prisma as never,
    (overrides?.userService ?? {}) as never,
    ...pmcDependencies(prisma),
    (overrides?.analysisConfigs ?? {}) as never,
    {} as never,
  );
}

type PmcInternals = {
  calculatePMCMetrics(
    dailyLoadData: Array<{
      date: Date;
      dailyValue: number;
      cyclingValue: number;
      runningValue: number;
      swimmingValue: number;
      otherValue: number;
      activityCount: number;
      totalDuration: number;
    }>,
    startDate: Date,
    endDate: Date,
    seed: { ctl: number; atl: number },
    constants: { ctlTimeConstant: number; atlTimeConstant: number },
  ): Array<{ ctl: number; atl: number; tsb: number }>;
  updatePMCExtremes(
    results: Array<{ ctl: number; atl: number }>,
  ): Promise<unknown>;
};

describe('PMCService daily replay', () => {
  const at = new Date('2026-11-30T00:00:00Z');
  const activity = {
    id: 1,
    sportType: 'RUN',
    elapsedTime: 61,
    startTime: new Date('2026-12-01T01:00:00Z'),
    timezone: null,
  };
  it('decays a sparse seed to the day before a rebuild, as the chart does', async () => {
    const seed = {
      date: new Date('2026-11-01'),
      CTL: 80,
      ATL: 40,
      version: PMC_ALGORITHM_VERSION,
    };
    const service = createPmcService({
      pMCData: { findFirst: async () => seed, findMany: async () => [] },
      activity: { findMany: async () => [] },
    });
    jest.spyOn(service['pmc'], 'saveDailySeries').mockResolvedValue(undefined);
    jest
      .spyOn(service['pmc'], 'findExtremeFirst')
      .mockResolvedValue({ value: 100 } as never);
    const chart = await service.getPMCData('athlete', at, at, {
      ensureCurrent: false,
    });
    const rebuilt = await service.calculatePMC({
      userId: 'athlete',
      startDate: new Date('2027-01-11'),
      endDate: new Date('2027-01-11'),
    });
    expect(rebuilt[0]).toMatchObject({
      date: at,
      ctl: chart[0].ctl,
      atl: chart[0].atl,
    });
  });
  it('retains the earliest local day when replacing a previous algorithm seed', async () => {
    const first = {
      ...activity,
      timezone: 'America/Los_Angeles',
      fitnessMetricsSnapshot: {
        pmcLocalDate: '2026-11-30',
        resolutionVersion: 4,
        actualLoad: 100,
        actualLoadSource: 'PACE',
      },
    };
    const service = createPmcService({
      pMCData: {
        findFirst: async () => ({
          date: at,
          version: 'obsolete',
          CTL: 0,
          ATL: 0,
        }),
      },
      activity: { findFirst: async () => first, findMany: async () => [first] },
    });
    jest.spyOn(service['pmc'], 'saveDailySeries').mockResolvedValue(undefined);
    jest
      .spyOn(service['pmc'], 'findExtremeFirst')
      .mockResolvedValue({ value: 100 } as never);
    const result = await service.calculatePMC({
      userId: 'athlete',
      startDate: new Date('2027-01-31'),
      endDate: new Date('2027-01-31'),
    });
    expect(result[0]).toMatchObject({ date: at, dailyValue: 100 });
    expect(result[1].ctl).toBeGreaterThan(0);
    expect(result[1].ctl).toBeLessThan(result[0].ctl);
  });

  it('uses stored load and local day without consulting settings or raw source payloads', async () => {
    const findMany = jest.fn(async () => [
      {
        ...activity,
        fitnessMetricsSnapshot: {
          pmcLocalDate: '2026-11-30',
          resolutionVersion: 4,
          actualLoad: 27,
          actualLoadSource: 'PACE',
        },
      },
    ]);
    const service = createPmcService({ activity: { findMany } });
    const rows = await service['calculateDailyLoad']('athlete', at, at);
    expect(rows).toMatchObject([
      { date: at, dailyValue: 27, runningValue: 27, totalDuration: 61 },
    ]);
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.not.objectContaining({
          activitySources: expect.anything(),
        }),
      }),
    );
  });
  it('batches legacy loads and only fetches timezone evidence when a day is missing', async () => {
    const findMany = jest.fn(async () => [activity, { ...activity, id: 2 }]);
    const body = jest.fn(async () => [
      {
        type: 'TIMEZONE',
        value: 'America/Los_Angeles',
        effectiveDate: new Date('2026-09-01'),
      },
    ]);
    const service = createPmcService({
      activity: { findMany },
      userBodyMetric: { findMany: body },
    });
    const batch = jest
      .spyOn(service['loadReadout'], 'batchGetActualLoad')
      .mockResolvedValue(
        new Map([
          [1, { actualLoad: 13, actualLoadSource: 'PACE' as const }],
          [2, { actualLoad: 17, actualLoadSource: 'PACE' as const }],
        ]),
      );
    const rows = await service['calculateDailyLoad']('athlete', at, at);
    expect(rows).toMatchObject([
      { date: at, dailyValue: 30, activityCount: 2, totalDuration: 122 },
    ]);
    expect(batch).toHaveBeenCalledWith([1, 2]);
    expect(body).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 'athlete',
          type: 'TIMEZONE',
          effectiveDate: { lte: new Date('2026-12-01T23:59:59.999Z') },
        },
      }),
    );
  });
});

describe('PMCService.getVo2MaxHistory', () => {
  it('uses the latest effective timeline value for the current VO2max card', async () => {
    const getEffectiveUserFitnessMetric = jest.fn(async () => ({ value: 47 }));
    const resolveAt = jest.fn(async () => ({
      defaultVdotSource: 'FACTOR',
    }));
    const service = createPmcService(
      {},
      {
        userService: { getEffectiveUserFitnessMetric },
        analysisConfigs: { resolveAt },
      },
    );

    const current = await (
      service as unknown as {
        getCurrentRunningVo2Max(userId: string): Promise<{
          value?: number;
        }>;
      }
    ).getCurrentRunningVo2Max('user-1');

    expect(current.value).toBe(47);
    expect(getEffectiveUserFitnessMetric).toHaveBeenCalledWith(
      'user-1',
      UserFitnessMetricType.VO2_MAX,
      expect.any(Date),
      SportType.UNKNOWN,
    );
  });

  it('returns the causal AUTO timeline instead of non-effective estimates', async () => {
    const findMany = jest.fn(async () => [
      {
        recordedAt: new Date('2026-11-01T10:00:00.000Z'),
        value: 41.25,
      },
      {
        recordedAt: new Date('2026-11-02T10:00:00.000Z'),
        value: 42.5,
      },
    ]);
    const service = createPmcService({
      userFitnessMetric: { findMany },
    });

    const rows = await service.getVo2MaxHistory(
      'user-1',
      new Date('2026-11-01T00:00:00.000Z'),
      new Date('2026-11-03T00:00:00.000Z'),
    );

    expect(rows).toEqual([
      { date: new Date('2026-11-01T10:00:00.000Z'), value: 41.25 },
      { date: new Date('2026-11-02T10:00:00.000Z'), value: 42.5 },
    ]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          type: UserFitnessMetricType.VO2_MAX,
          source: MetricSource.AUTO,
          sport: SportType.UNKNOWN,
        }),
      }),
    );
  });
});

describe('PMCService.getPMCData', () => {
  function createService(args: {
    history?: unknown[];
    seedRecord?: unknown;
    hasTodayRecord?: boolean;
  }): PMCService {
    const prisma = {
      pMCData: {
        findMany: async () => args.history ?? [],
        findFirst: async (query?: { select?: Record<string, unknown> }) =>
          query?.select?.id
            ? args.hasTodayRecord === false
              ? null
              : { id: 'today-pmc', version: PMC_ALGORITHM_VERSION }
            : (args.seedRecord ?? null),
      },
    };

    return createPmcService(prisma);
  }

  it('uses the six prior civil dates for rolling metrics and skips the seed when the first date is stored', async () => {
    const findFirst = jest.fn(async () => null);
    const service = createPmcService({
      pMCData: {
        findFirst,
        findMany: async () => [
          { date: new Date('2024-02-23'), CTL: 50, ATL: 40, dailyValue: 70 },
          { date: new Date('2024-03-01'), CTL: 39, ATL: 20, dailyValue: 35 },
        ],
      },
    });
    const rows = await new PMCController(service, {} as never).getPMCData(
      { startDate: '2024-02-29', endDate: '2024-03-01' },
      'athlete',
      null,
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      date: '2024-02-29T00:00:00.000Z',
      fitness: 43.34,
      fatigue: 16.97,
      value: 0,
      monotony: 0.29,
    });
    expect(rows[1]).toMatchObject({
      date: '2024-03-01T00:00:00.000Z',
      fitness: 39,
      fatigue: 20,
      form: 19,
      value: 35,
      monotony: 0.29,
    });
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('decays the last persisted CTL/ATL for missing days instead of returning zero', async () => {
    const today = dayjs.utc('2026-05-13').startOf('day');
    const service = createService({
      seedRecord: {
        date: today.subtract(1, 'day').toDate(),
        CTL: 20,
        ATL: 50,
        TSB: -30,
      },
    });

    const rows = await service.getPMCData(
      'user-1',
      today.toDate(),
      today.endOf('day').toDate(),
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      dailyValue: 0,
      ctl: 19.53,
      atl: 43.34,
      tsb: -23.81,
    });
  });

  it('uses persisted rows when they exist in the requested range', async () => {
    const today = dayjs.utc('2026-05-13').startOf('day');
    const service = createService({
      seedRecord: {
        date: today.subtract(1, 'day').toDate(),
        CTL: 20,
        ATL: 50,
        TSB: -30,
      },
      history: [
        {
          date: today.toDate(),
          updatedAt: today.add(8, 'hour').toDate(),
          dailyValue: 100,
          CTL: 25,
          ATL: 60,
          TSB: -35,
          cyclingValue: 0,
          runningValue: 100,
          swimmingValue: 0,
          otherValue: 0,
          activityCount: 1,
          totalDuration: 3600,
        },
      ],
    });

    const rows = await service.getPMCData(
      'user-1',
      today.toDate(),
      today.endOf('day').toDate(),
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      dailyValue: 100,
      ctl: 25,
      atl: 60,
      tsb: -35,
      runningValue: 100,
      activityCount: 1,
      calculatedAt: today.add(8, 'hour').toDate(),
    });
  });

  it('calculates and persists before reading when the requested range includes today and today has no PMC row', async () => {
    const today = dayjs.utc().startOf('day');
    const service = createService({ hasTodayRecord: false });
    const calculateSpy = jest
      .spyOn(service, 'calculatePMC')
      .mockResolvedValue([]);

    await service.getPMCData(
      'user-1',
      today.subtract(6, 'day').toDate(),
      today.endOf('day').toDate(),
    );

    expect(calculateSpy).toHaveBeenCalledTimes(1);
    expect(calculateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        recalculateAll: true,
      }),
    );
  });

  it('does not calculate or persist when a read-only caller disables current PMC materialization', async () => {
    const today = dayjs.utc().startOf('day');
    const service = createService({ hasTodayRecord: false });
    const calculateSpy = jest
      .spyOn(service, 'calculatePMC')
      .mockResolvedValue([]);

    await service.getPMCData(
      'demo-owner',
      today.subtract(6, 'day').toDate(),
      today.endOf('day').toDate(),
      { ensureCurrent: false },
    );

    expect(calculateSpy).not.toHaveBeenCalled();
  });
});

describe('PMCService.ensureCurrentPMC', () => {
  it('shares only in-flight checks by user and retries after a failed check', async () => {
    const findFirst = jest.fn(async () => ({
      id: 'today',
      version: PMC_ALGORITHM_VERSION,
    }));
    const service = createPmcService({ pMCData: { findFirst } });
    await Promise.all([
      ...Array.from({ length: 16 }, () => service.ensureCurrentPMC('a')),
      service.ensureCurrentPMC('b'),
    ]);
    expect(findFirst).toHaveBeenCalledTimes(2);
    findFirst.mockRejectedValueOnce(new Error('temporarily unavailable'));
    const failed = await Promise.allSettled([
      service.ensureCurrentPMC('a'),
      service.ensureCurrentPMC('a'),
    ]);
    expect(failed.map((entry) => entry.status)).toEqual([
      'rejected',
      'rejected',
    ]);
    await service.ensureCurrentPMC('a');
    expect(findFirst).toHaveBeenCalledTimes(4);
  });

  function createService(
    hasTodayRecord: boolean,
    version = PMC_ALGORITHM_VERSION,
  ): PMCService {
    const prisma = {
      pMCData: {
        findFirst: async () =>
          hasTodayRecord ? { id: 'today-pmc', version } : null,
      },
    };

    return createPmcService(prisma);
  }

  it('calculates through today when today has no PMC row', async () => {
    const service = createService(false);
    const calculateSpy = jest
      .spyOn(service, 'calculatePMC')
      .mockResolvedValue([]);

    await service.ensureCurrentPMC('user-1');

    expect(calculateSpy).toHaveBeenCalledTimes(1);
    expect(calculateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        recalculateAll: true,
      }),
    );
  });

  it('does not recalculate when today already has a PMC row', async () => {
    const service = createService(true);
    const calculateSpy = jest
      .spyOn(service, 'calculatePMC')
      .mockResolvedValue([]);

    await service.ensureCurrentPMC('user-1');

    expect(calculateSpy).not.toHaveBeenCalled();
  });

  it('recalculates when today uses an older PMC algorithm version', async () => {
    const service = createService(true, '1.0');
    const calculateSpy = jest
      .spyOn(service, 'calculatePMC')
      .mockResolvedValue([]);

    await service.ensureCurrentPMC('user-1');

    expect(calculateSpy).toHaveBeenCalledTimes(1);
  });
});

describe('PMCService.getExtremes', () => {
  it('returns only rounded per-athlete peaks without loading daily history or writing demo data', async () => {
    const aggregate = jest.fn(async () => ({
      _min: { date: new Date('2010-01-01') },
      _max: { date: new Date(), CTL: 54.256, ATL: 83.491 },
    }));
    const service = createPmcService({ pMCData: { aggregate } });
    await expect(
      service.getExtremes('demo', { ensureCurrent: false }),
    ).resolves.toEqual({ ctl: 54.26, atl: 83.49 });
    expect(aggregate).toHaveBeenCalledTimes(1);
    expect(aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'demo' },
        _max: expect.objectContaining({ CTL: true, ATL: true }),
      }),
    );
  });

  it('rereads an empty aggregate when another writer publishes today before the freshness check', async () => {
    const today = new Date();
    const aggregate = jest
      .fn(async () => ({
        _min: { date: today },
        _max: { date: today, CTL: 12, ATL: 45 },
      }))
      .mockResolvedValueOnce({
        _min: { date: null },
        _max: { date: null, CTL: null, ATL: null },
      });
    const findFirst = jest.fn(async () => ({
      id: 'today',
      version: PMC_ALGORITHM_VERSION,
    }));
    const service = createPmcService({ pMCData: { aggregate, findFirst } });
    const calculate = jest.spyOn(service, 'calculatePMC').mockResolvedValue([]);
    const peaks = { ctl: 12, atl: 45 };
    await expect(service.getExtremes('athlete')).resolves.toEqual(peaks);
    expect(aggregate).toHaveBeenCalledTimes(2);

    // Once today's data is visible from the start, a single aggregate suffices.
    await expect(service.getExtremes('athlete')).resolves.toEqual(peaks);
    expect(aggregate).toHaveBeenCalledTimes(3);
    expect(calculate).not.toHaveBeenCalled();
  });

  it('refreshes an empty history before reporting new peaks but leaves past-only history alone', async () => {
    const empty = {
      _min: { date: null },
      _max: { date: null, CTL: null, ATL: null },
    };
    const aggregate = jest
      .fn(async () => ({
        _min: { date: new Date('2020-01-01') },
        _max: { date: new Date('2020-02-01'), CTL: 12, ATL: 45 },
      }))
      .mockResolvedValueOnce(empty)
      .mockResolvedValueOnce(empty);
    const findFirst = jest.fn(async () => null);
    const service = createPmcService({ pMCData: { aggregate, findFirst } });
    const calculate = jest.spyOn(service, 'calculatePMC').mockResolvedValue([]);
    await expect(
      service.getExtremes('demo', { ensureCurrent: false }),
    ).resolves.toEqual({ ctl: 0, atl: 0 });
    await expect(service.getExtremes('new')).resolves.toEqual({
      ctl: 12,
      atl: 45,
    });
    await expect(service.getExtremes('historical')).resolves.toEqual({
      ctl: 12,
      atl: 45,
    });
    expect(calculate).toHaveBeenCalledTimes(1);
    expect(calculate).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'new' }),
    );
    expect(findFirst).toHaveBeenCalledTimes(1);
  });
});

describe('PMCService.getStoredSliceAsOf', () => {
  it('reads the latest CTL/ATL/TSB and daily values without recalculating', async () => {
    const findFirst = jest.fn(async () => ({ CTL: 40, ATL: 36, TSB: 4 }));
    const findMany = jest.fn(async () => [
      { date: new Date('2026-06-15T00:00:00.000Z'), dailyValue: 42 },
    ]);
    const calculatePMC = jest.fn();
    const service = createPmcService({ pMCData: { findFirst, findMany } });
    jest
      .spyOn(service, 'calculatePMC')
      .mockImplementation(calculatePMC as never);

    const slice = await service.getStoredSliceAsOf({
      userId: 'user-1',
      asOfDate: new Date('2026-06-15T00:00:00.000Z'),
      fromDate: new Date('2026-05-26T00:00:00.000Z'),
    });

    expect(slice.latest).toEqual({ CTL: 40, ATL: 36, TSB: 4 });
    expect(slice.daily).toHaveLength(1);
    expect(calculatePMC).not.toHaveBeenCalled();
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 'user-1',
          date: { lte: new Date('2026-06-15T00:00:00.000Z') },
        },
      }),
    );
  });
});

describe('PMCService.calculatePMCMetrics', () => {
  it('continues from the persisted CTL/ATL seed before the recompute window', () => {
    const service = createPmcService({});
    const date = dayjs.utc('2026-08-01').startOf('day').toDate();

    const rows = (service as unknown as PmcInternals).calculatePMCMetrics(
      [
        {
          date,
          dailyValue: 100,
          cyclingValue: 0,
          runningValue: 100,
          swimmingValue: 0,
          otherValue: 0,
          activityCount: 1,
          totalDuration: 3600,
        },
      ],
      date,
      date,
      { ctl: 20, atl: 50 },
      { ctlTimeConstant: 42, atlTimeConstant: 7 },
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ ctl: 21.88, atl: 56.66, tsb: -34.77 });
  });
});

describe('PMCService.updatePMCExtremes', () => {
  it('reads independent extreme types in parallel and only persists larger values', async () => {
    let resolveCtl!: (value: { value: number }) => void;
    const ctlResult = new Promise<{ value: number }>((resolve) => {
      resolveCtl = resolve;
    });
    const findFirst = jest.fn((query: { where: { valueType: string } }) =>
      query.where.valueType === 'CTL'
        ? ctlResult
        : Promise.resolve({ value: 20 }),
    );
    const create = jest.fn(async () => ({ id: 'extreme-1' }));
    const service = createPmcService({ pMCExtreme: { findFirst, create } });

    const updatePromise = (
      service as unknown as PmcInternals
    ).updatePMCExtremes([
      { ctl: 12, atl: 14 },
      { ctl: 11, atl: 15 },
    ]);

    await Promise.resolve();
    expect(findFirst).toHaveBeenCalledTimes(2);

    resolveCtl({ value: 10 });
    await updatePromise;

    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({
      data: { valueType: 'CTL', value: 12 },
    });
  });
});

describe('PMCService query API', () => {
  it.each([
    ['female', 'AGE_GENDER', 'FEMALE'],
    ['MALE', 'AGE_GENDER', 'MALE'],
    [undefined, 'DEFAULT', undefined],
    ['unknown', 'DEFAULT', undefined],
  ])(
    'reuses the running profile for VO2 max classification (%s)',
    async (gender, method, normalized) => {
      const userService = {
        getEffectiveUserFitnessMetric: jest.fn(async () => ({ value: 45 })),
        getComposedUserProfile: jest.fn(async () => ({ age: 34, gender })),
        getPaceZoneSettingResolved: jest.fn(async () => ({ zones: [] })),
      };
      const service = createPmcService(
        {},
        {
          userService,
          analysisConfigs: { resolveAt: jest.fn(async () => null) },
        },
      );
      jest.spyOn(service, 'getPMCData').mockResolvedValue([]);
      const { vo2MaxClassification } =
        await service.getFitnessStatus('athlete');
      expect(vo2MaxClassification.method).toBe(method);
      expect(vo2MaxClassification.gender).toBe(normalized);
      expect(userService.getComposedUserProfile).toHaveBeenCalledTimes(1);
    },
  );

  it('listRange reads a date window through the repository', async () => {
    const findMany = jest.fn(async () => [
      { date: new Date('2026-08-01'), dailyValue: 40 },
    ]);
    const service = createPmcService({ pMCData: { findMany } });

    const rows = await service.listRange(
      'user-1',
      new Date('2026-08-01T00:00:00.000Z'),
      new Date('2026-08-07T00:00:00.000Z'),
      { orderBy: 'desc' },
    );

    expect(rows).toHaveLength(1);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 'user-1',
          date: {
            gte: new Date('2026-08-01T00:00:00.000Z'),
            lte: new Date('2026-08-07T00:00:00.000Z'),
          },
        },
        orderBy: { date: 'desc' },
      }),
    );
  });

  it('sumLoadBySport returns numeric sport totals', async () => {
    const aggregate = jest.fn(async () => ({
      _sum: {
        dailyValue: 100,
        runningValue: 40,
        cyclingValue: 60,
        swimmingValue: null,
      },
    }));
    const service = createPmcService({ pMCData: { aggregate } });

    await expect(
      service.sumLoadBySport(
        'user-1',
        new Date('2026-08-01T00:00:00.000Z'),
        new Date('2026-08-07T00:00:00.000Z'),
      ),
    ).resolves.toEqual({
      dailyValue: 100,
      runningValue: 40,
      cyclingValue: 60,
      swimmingValue: 0,
    });
  });
});
