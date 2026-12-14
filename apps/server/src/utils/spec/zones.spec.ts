import { describe, expect, it } from '@jest/globals';
import {
  fillTimedValuesToZones,
  fillValueToPaceZones,
  resolveHeartRateSettings,
  resolvePaceZoneSettings,
} from '../zones';
import { SportType, ZoneBase } from '@prisma/client';

describe('fillValueToPaceZones', () => {
  it('keeps configured pace zones when there are no speed samples', () => {
    const zones = fillValueToPaceZones(
      [],
      [
        { name: 'z1', order: 1, min: 0.3, max: 0.4 },
        { name: 'z2', order: 2, min: 0.4, max: 0.5 },
      ],
      1,
    );

    expect(zones).toEqual([
      {
        name: 'z1',
        order: 1,
        min: 0.3,
        max: 0.4,
        duration: 0,
        avg: 0,
        percent: 0,
      },
      {
        name: 'z2',
        order: 2,
        min: 0.4,
        max: 0.5,
        duration: 0,
        avg: 0,
        percent: 0,
      },
    ]);
  });
});

describe('fillTimedValuesToZones', () => {
  it('uses observed seconds, preserves zero, and does not bridge long gaps', () => {
    const zones = fillTimedValuesToZones(
      [
        { tMs: 0, value: 0 },
        { tMs: 5_000, value: 150 },
        { tMs: 10_000, value: 300 },
        { tMs: 30_000, value: 300 },
      ],
      [
        { name: 'z1', min: 0, max: 100 },
        { name: 'z2', min: 100, max: 200 },
        { name: 'z3', min: 200 },
      ],
    );

    expect(zones).toEqual([
      expect.objectContaining({ name: 'z1', duration: 5, avg: 0, percent: 50 }),
      expect.objectContaining({
        name: 'z2',
        duration: 5,
        avg: 150,
        percent: 50,
      }),
      expect.objectContaining({ name: 'z3', duration: 0, percent: 0 }),
    ]);
  });
});

describe('resolveHeartRateSettings', () => {
  it('uses MAXHR × 88% instead of treating MAXHR as LTHR', () => {
    const zones = resolveHeartRateSettings(
      {
        benchmark: ZoneBase.LTHR,
        zones: [{ name: 'z1', min: 80, max: 90 }],
      },
      { maxHeartRate: 190 },
    );

    expect(zones).toEqual([{ name: 'z1', min: 134, max: 150 }]);
  });

  it('returns undefined when neither LTHR nor MAXHR is available', () => {
    expect(
      resolveHeartRateSettings(
        {
          benchmark: ZoneBase.LTHR,
          zones: [{ name: 'z1', min: 80, max: 90 }],
        },
        {},
      ),
    ).toBeUndefined();
  });
});

describe('resolvePaceZoneSettings', () => {
  it('converts CUSTOM running pace zones from sec/km to sec/m', () => {
    const zones = resolvePaceZoneSettings(
      {
        benchmark: ZoneBase.CUSTOM,
        zones: [
          { name: 'z1', order: 1, min: 300, max: 360 },
          { name: 'z2', order: 2, min: 240, max: 300 },
        ],
      },
      { sportType: SportType.RUN },
    );

    expect(zones).toEqual([
      { name: 'z1', order: 1, min: 0.3, max: 0.36 },
      { name: 'z2', order: 2, min: 0.24, max: 0.3 },
    ]);
  });

  it('converts CUSTOM swimming pace zones from sec/100m to sec/m and stays idempotent for sec/m', () => {
    expect(
      resolvePaceZoneSettings(
        {
          benchmark: ZoneBase.CUSTOM,
          zones: [{ name: 'z1', order: 1, min: 90, max: 110 }],
        },
        { sportType: SportType.SWIM },
      ),
    ).toEqual([{ name: 'z1', order: 1, min: 0.9, max: 1.1 }]);

    expect(
      resolvePaceZoneSettings(
        {
          benchmark: ZoneBase.CUSTOM,
          zones: [{ name: 'z1', order: 1, min: 0.24, max: 0.3 }],
        },
        { sportType: SportType.RUN },
      ),
    ).toEqual([{ name: 'z1', order: 1, min: 0.24, max: 0.3 }]);
  });

  it('circuit-breaks dirty percentage pace zones (> 200%) stored under TP', () => {
    const zones = resolvePaceZoneSettings(
      {
        benchmark: ZoneBase.TP,
        zones: [
          { name: 'z1', order: 1, min: 315, max: 360 },
          { name: 'z2', order: 2, min: 270, max: 315 },
        ],
      },
      { tp: 3.0, sportType: SportType.RUN },
    );
    expect(zones).toBeUndefined();
  });

  it('circuit-breaks physiologically implausible resolved speeds for RUN and SWIM', () => {
    // 10.0 m/s * 100% = 10 m/s (> 8.5 m/s running upper bound)
    expect(
      resolvePaceZoneSettings(
        {
          benchmark: ZoneBase.TP,
          zones: [{ name: 'z4', order: 1, min: 95, max: 105 }],
        },
        { tp: 10.0, sportType: SportType.RUN },
      ),
    ).toBeUndefined();

    // 4.0 m/s * 100% = 4 m/s (> 3.0 m/s swimming upper bound)
    expect(
      resolvePaceZoneSettings(
        {
          benchmark: ZoneBase.CS,
          zones: [{ name: 'z4', order: 1, min: 95, max: 105 }],
        },
        { cs: 4.0, sportType: SportType.SWIM },
      ),
    ).toBeUndefined();
  });

  it('converts valid CUSTOM cycling speed zones (km/h) cleanly', () => {
    const zones = resolvePaceZoneSettings(
      {
        benchmark: ZoneBase.CUSTOM,
        zones: [{ name: 'z2', order: 1, min: 24, max: 30 }],
      },
      { sportType: SportType.CYCLING },
    );
    expect(zones).toEqual([
      { name: 'z2', order: 1, min: 0.12, max: 0.15 },
    ]);
  });

  it('ZN04: resolves single low-speed CUSTOM cycling zone 5-9 km/h consistently with multi-zone and stays idempotent for sec/m', () => {
    const single = resolvePaceZoneSettings(
      {
        benchmark: ZoneBase.CUSTOM,
        zones: [{ name: 'z1', order: 1, min: 5, max: 9 }],
      },
      { sportType: SportType.CYCLING, valueUnit: 'DISPLAY' },
    );
    expect(single).toEqual([{ name: 'z1', order: 1, min: 0.4, max: 0.72 }]);

    const singleInferred = resolvePaceZoneSettings(
      {
        benchmark: ZoneBase.CUSTOM,
        zones: [{ name: 'z1', order: 1, min: 5, max: 9 }],
      },
      { sportType: SportType.CYCLING },
    );
    expect(singleInferred).toEqual([{ name: 'z1', order: 1, min: 0.4, max: 0.72 }]);

    const multi = resolvePaceZoneSettings(
      {
        benchmark: ZoneBase.CUSTOM,
        zones: [
          { name: 'z1', order: 1, min: 5, max: 9 },
          { name: 'z2', order: 2, min: 9, max: 15 },
        ],
      },
      { sportType: SportType.CYCLING, valueUnit: 'DISPLAY' },
    );
    expect(multi?.[0]).toEqual({ name: 'z1', order: 1, min: 0.4, max: 0.72 });
    expect(multi?.[1]).toEqual({ name: 'z2', order: 2, min: 0.24, max: 0.4 });

    const legacySecPerMeter = resolvePaceZoneSettings(
      {
        benchmark: ZoneBase.CUSTOM,
        zones: [{ name: 'z3', order: 1, min: 0.09, max: 0.12 }],
      },
      { sportType: SportType.CYCLING },
    );
    expect(legacySecPerMeter).toEqual([
      { name: 'z3', order: 1, min: 0.09, max: 0.12 },
    ]);
  });
});

describe('ZN01: unified pace/speed zone bucketing across fillTimedValuesToZones and fillValueToPaceZones', () => {
  const tp3RunZones = resolvePaceZoneSettings(
    {
      benchmark: ZoneBase.TP,
      zones: [
        { name: 'Z1', order: 1, min: 65, max: 78 },
        { name: 'Z2', order: 2, min: 78, max: 88 },
        { name: 'Z3', order: 3, min: 88, max: 95 },
        { name: 'Z4', order: 4, min: 95, max: 102 },
        { name: 'Z5', order: 5, min: 102, max: 115 },
      ],
    },
    { tp: 3, sportType: SportType.RUN },
  )!;

  it('never buckets slowest out-of-range pace (1 m/s) into fastest zone Z5 and matches fillValueToPaceZones', () => {
    const samples60s = (speedMps: number) =>
      Array.from({ length: 61 }, (_, i) => ({
        tMs: i * 1000,
        value: 1 / speedMps,
      }));
    const records60s = (speedMps: number) =>
      Array.from({ length: 60 }, () => ({ speed: speedMps }));

    // 1 m/s (1.0 sec/m) is slower than Z1 -> 0s in all zones including Z5
    const slowTimed = fillTimedValuesToZones(samples60s(1.0), tp3RunZones);
    const slowFixed = fillValueToPaceZones(records60s(1.0), tp3RunZones, 1);
    expect(slowTimed.every((z) => z.duration === 0)).toBe(true);
    expect(slowFixed.every((z) => z.duration === 0)).toBe(true);

    // 2.2 m/s -> Z1, 3.3 m/s -> Z5, 4.0 m/s (faster than Z5) -> uncovered
    expect(
      fillTimedValuesToZones(samples60s(2.2), tp3RunZones).find((z) => z.name === 'Z1')?.duration,
    ).toBe(60);
    expect(
      fillTimedValuesToZones(samples60s(3.3), tp3RunZones).find((z) => z.name === 'Z5')?.duration,
    ).toBe(60);
    expect(
      fillTimedValuesToZones(samples60s(4.0), tp3RunZones).every((z) => z.duration === 0),
    ).toBe(true);

    // Cycling 7.2 km/h (0.5 sec/m) is slower than 10-20/20-30/30-40 km/h -> not Z3
    const bikeZones = resolvePaceZoneSettings(
      {
        benchmark: ZoneBase.CUSTOM,
        zones: [
          { name: 'Z1', order: 1, min: 10, max: 20 },
          { name: 'Z2', order: 2, min: 20, max: 30 },
          { name: 'Z3', order: 3, min: 30, max: 40 },
        ],
      },
      { sportType: SportType.CYCLING, valueUnit: 'DISPLAY' },
    )!;
    const slowBike = fillTimedValuesToZones(samples60s(2.0), bikeZones);
    expect(slowBike.every((z) => z.duration === 0)).toBe(true);
    expect(
      fillTimedValuesToZones(samples60s(4.0), bikeZones).find((z) => z.name === 'Z1')?.duration,
    ).toBe(60);
    expect(
      fillTimedValuesToZones(samples60s(10.0), bikeZones).find((z) => z.name === 'Z3')?.duration,
    ).toBe(60);

    // Gap between zones is not absorbed into the last zone
    const gappedZones = [
      { name: 'Z1', order: 1, min: 0.4, max: 0.5 },
      { name: 'Z2', order: 2, min: 0.25, max: 0.3 },
    ];
    expect(
      fillTimedValuesToZones(
        [
          { tMs: 0, value: 0.35 },
          { tMs: 5000, value: 0.35 },
        ],
        gappedZones,
      ).every((z) => z.duration === 0),
    ).toBe(true);
  });
});
