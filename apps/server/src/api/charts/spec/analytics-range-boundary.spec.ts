import { describe, expect, it, jest } from '@jest/globals';
import { powerService } from '@/power/power.service';
import { PaceService } from '@/api/pace/pace.service';
import { HeartRateService } from '@/heart-rate/heart-rate.service';

describe('HOME-03: Analytics services preserve exact ISO timestamp boundaries without double-expanding by server timezone', () => {
  const startIso = '2026-12-02T16:00:00.000Z'; // 2026-12-03 00:00 Asia/Shanghai
  const endIso = '2026-12-09T15:59:59.999Z'; // 2026-12-09 23:59:59.999 Asia/Shanghai

  it('powerService.getPowerDurationCurve preserves exact ISO timestamps instead of snapping to UTC 00:00..23:59', async () => {
    const groupBy = jest.fn(async () => []);
    const service = new powerService(
      {} as never,
      { activityPeakMetric: { groupBy } } as never,
      {} as never,
      {} as never,
    );

    await service.getPowerDurationCurve(
      [{ start: startIso, end: endIso }],
      'user-1',
      'CYCLING',
    );

    const callArg = (groupBy.mock.calls[0] as unknown[])[0] as {
      where: { activity: { AND: Array<{ startTime?: { gte: Date; lte: Date } }> } };
    };
    expect(callArg.where.activity.AND[0].startTime).toEqual({
      gte: new Date(startIso),
      lte: new Date(endIso),
    });
  });

  it('PaceService.getPaceZonesDistribution preserves exact ISO timestamps', async () => {
    const findMany = jest.fn(async () => []);
    const prisma = {
      userZoneSetting: {
        findFirst: jest.fn(async () => null),
        findMany: jest.fn(async () => []),
      },
      user: { findUnique: jest.fn(async () => null) },
      userFitnessMetric: { findFirst: jest.fn(async () => null) },
    };
    const service = new PaceService(
      prisma as never,
      {} as never,
      { zones: () => ({ findMany }) } as never,
      {} as never,
    );

    await service.getPaceZonesDistribution(
      [{ start: startIso, end: endIso }],
      'user-1',
      'RUN',
    );

    const callArg = (findMany.mock.calls[0] as unknown[])[0] as {
      where: { activity: { AND: Array<{ startTime?: { gte: Date; lte: Date } }> } };
    };
    expect(callArg.where.activity.AND[0].startTime).toEqual({
      gte: new Date(startIso),
      lte: new Date(endIso),
    });
  });

  it('HeartRateService.getHeartRateDurationCurve preserves exact ISO timestamps', async () => {
    const groupBy = jest.fn(async () => []);
    const service = new HeartRateService(
      {} as never,
      { activityPeakMetric: { groupBy } } as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await service.getHeartRateDurationCurve(
      [{ start: startIso, end: endIso }],
      'user-1',
      'RUN',
    );

    const callArg = (groupBy.mock.calls[0] as unknown[])[0] as {
      where: { activity: { AND: Array<{ startTime?: { gte: Date; lte: Date } }> } };
    };
    expect(callArg.where.activity.AND[0].startTime).toEqual({
      gte: new Date(startIso),
      lte: new Date(endIso),
    });
  });
});
