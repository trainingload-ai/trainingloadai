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
