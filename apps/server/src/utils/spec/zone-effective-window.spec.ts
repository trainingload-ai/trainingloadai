import { describe, expect, it, jest } from '@jest/globals';
import { SportType, ZoneBase, ZoneType } from '@prisma/client';
import {
  computeZoneEffectiveFrom,
  resolveEffectiveDistributionWindow,
  resolveZoneEffectiveFrom,
  type ZoneSettingVersionHistoryRow,
} from '../zone-effective-window';
import { isSameZones } from '../zones';

const HRR_ZONES = [
  { order: 1, name: 'Z1', color: '#94a3b8', min: 110, max: 123 },
  { order: 2, name: 'Z2', color: '#38bdf8', min: 123, max: 136 },
  { order: 3, name: 'Z3', color: '#22c55e', min: 136, max: 149 },
  { order: 4, name: 'Z4', color: '#f59e0b', min: 149, max: 162 },
  { order: 5, name: 'Z5', color: '#ef4444', min: 162, max: 175 },
];

const CUSTOM_PACE_ZONES = [
  { order: 1, name: 'Easy', min: 490, max: 566 },
  { order: 2, name: 'Steady', min: 432, max: 490 },
  { order: 3, name: 'Tempo', min: 387, max: 432 },
  { order: 4, name: 'Threshold', min: 360, max: 387 },
  { order: 5, name: 'VO2', min: 320, max: 360 },
];

function versionRow(
  overrides: Partial<ZoneSettingVersionHistoryRow> & {
    id: string;
    createdAt: string | Date;
  },
): ZoneSettingVersionHistoryRow {
  return {
    sportType: SportType.RUN,
    zoneType: ZoneType.HEART_RATE,
    benchmark: ZoneBase.HRR,
    zones: HRR_ZONES,
    rawPayload: null,
    ...overrides,
  };
}

describe('computeZoneEffectiveFrom', () => {
  it('returns null when no explicit zone versions exist (pure dynamic model)', () => {
    expect(
      computeZoneEffectiveFrom([], {
        sportType: SportType.RUN,
        fallbackToUnknown: true,
      }),
    ).toBeNull();
  });

  it('keeps the earliest effective timestamp when later versions only change display name/color or repeat identical bounds', () => {
    const firstSave = '2026-12-27T20:19:00.000Z';
    const cosmeticEdit = '2026-12-29T10:00:00.000Z';
    const duplicateSave = '2026-12-30T11:30:00.000Z';

    const effective = computeZoneEffectiveFrom(
      [
        // Deliberately unsorted to verify deterministic chronological ordering.
        versionRow({
          id: 'v3',
          createdAt: duplicateSave,
          zones: [...HRR_ZONES].reverse(),
        }),
        versionRow({
          id: 'v1',
          createdAt: firstSave,
          zones: HRR_ZONES,
        }),
        versionRow({
          id: 'v2',
          createdAt: cosmeticEdit,
          zones: HRR_ZONES.map((z) => ({
            ...z,
            name: `Renamed ${z.name}`,
            color: '#000000',
          })),
        }),
      ],
      { sportType: SportType.RUN, fallbackToUnknown: true },
    );

    expect(effective?.toISOString()).toBe(firstSave);
  });

  it('updates effectiveFrom when boundaries change and later revert to an earlier boundary set', () => {
    const t1 = '2026-12-20T08:00:00.000Z';
    const t2 = '2026-12-25T08:00:00.000Z';
    const t3 = '2026-12-28T08:00:00.000Z';
    const altZones = HRR_ZONES.map((z) => ({
      ...z,
      min: z.min + 3,
      max: z.max + 3,
    }));

    const effective = computeZoneEffectiveFrom(
      [
        versionRow({ id: 'v1', createdAt: t1, zones: HRR_ZONES }),
        versionRow({ id: 'v2', createdAt: t2, zones: altZones }),
        versionRow({ id: 'v3', createdAt: t3, zones: HRR_ZONES }),
      ],
      { sportType: SportType.RUN, fallbackToUnknown: false },
    );

    expect(effective?.toISOString()).toBe(t3);
  });

  it('uses delete tombstone createdAt when reverting to default model', () => {
    const tSave = '2026-12-27T20:19:00.000Z';
    const tDelete = '2026-12-30T09:00:00.000Z';

    const effective = computeZoneEffectiveFrom(
      [
        versionRow({ id: 'v1', createdAt: tSave, zones: HRR_ZONES }),
        versionRow({
          id: 'v2',
          createdAt: tDelete,
          benchmark: null,
          zones: [],
          rawPayload: { action: 'delete' },
        }),
      ],
      { sportType: SportType.RUN, fallbackToUnknown: true },
    );

    expect(effective?.toISOString()).toBe(tDelete);
  });

  it('handles standalone pre-versioning delete tombstone without losing transition timestamp', () => {
    const tDelete = '2026-12-30T09:00:00.000Z';

    const effective = computeZoneEffectiveFrom(
      [
        versionRow({
          id: 'v1',
          createdAt: tDelete,
          benchmark: null,
          zones: [],
          rawAction: 'delete',
        }),
      ],
      { sportType: SportType.RUN, fallbackToUnknown: true },
    );

    expect(effective?.toISOString()).toBe(tDelete);
  });

  it('uses deletion timestamp when sport-specific setting is deleted and falls back to earlier UNKNOWN general setting', () => {
    const tUnknown = '2026-12-15T08:00:00.000Z';
    const tRunSave = '2026-12-22T08:00:00.000Z';
    const tRunDelete = '2026-12-29T08:00:00.000Z';
    const unknownZones = HRR_ZONES.map((z) => ({
      ...z,
      min: z.min - 5,
      max: z.max - 5,
    }));

    const effective = computeZoneEffectiveFrom(
      [
        versionRow({
          id: 'v1',
          sportType: SportType.UNKNOWN,
          createdAt: tUnknown,
          zones: unknownZones,
        }),
        versionRow({
          id: 'v2',
          sportType: SportType.RUN,
          createdAt: tRunSave,
          zones: HRR_ZONES,
        }),
        versionRow({
          id: 'v3',
          sportType: SportType.RUN,
          createdAt: tRunDelete,
          benchmark: null,
          zones: [],
          rawPayload: { action: 'delete' },
        }),
      ],
      { sportType: SportType.RUN, fallbackToUnknown: true },
    );

    expect(effective?.toISOString()).toBe(tRunDelete);
  });

  it('uses later UNKNOWN save timestamp when UNKNOWN is saved after RUN deletion', () => {
    const tRunSave = '2026-12-15T08:00:00.000Z';
    const tRunDelete = '2026-12-20T08:00:00.000Z';
    const tUnknownSave = '2026-12-28T08:00:00.000Z';

    const effective = computeZoneEffectiveFrom(
      [
        versionRow({
          id: 'v1',
          sportType: SportType.RUN,
          createdAt: tRunSave,
          zones: HRR_ZONES,
        }),
        versionRow({
          id: 'v2',
          sportType: SportType.RUN,
          createdAt: tRunDelete,
          benchmark: null,
          zones: [],
          rawPayload: { action: 'delete' },
        }),
        versionRow({
          id: 'v3',
          sportType: SportType.UNKNOWN,
          createdAt: tUnknownSave,
          zones: HRR_ZONES,
        }),
      ],
      { sportType: SportType.RUN, fallbackToUnknown: true },
    );

    expect(effective?.toISOString()).toBe(tUnknownSave);
  });

  it('ignores UNKNOWN edits while a RUN sport-specific setting remains active', () => {
    const tRunSave = '2026-12-20T08:00:00.000Z';
    const tUnknownSave = '2026-12-26T08:00:00.000Z';

    const effective = computeZoneEffectiveFrom(
      [
        versionRow({
          id: 'v1',
          sportType: SportType.RUN,
          createdAt: tRunSave,
          zones: HRR_ZONES,
        }),
        versionRow({
          id: 'v2',
          sportType: SportType.UNKNOWN,
          createdAt: tUnknownSave,
          zones: HRR_ZONES.map((z) => ({
            ...z,
            min: z.min + 4,
            max: z.max + 4,
          })),
        }),
      ],
      { sportType: SportType.RUN, fallbackToUnknown: true },
    );

    expect(effective?.toISOString()).toBe(tRunSave);
  });
});

describe('resolveZoneEffectiveFrom prisma adapters', () => {
  it('queries via $queryRaw when available and maps rawAction tombstones', async () => {
    const queryRaw = jest.fn(async () => [
      {
        id: 'v1',
        sportType: SportType.RUN,
        zoneType: ZoneType.PACE,
        benchmark: ZoneBase.CUSTOM,
        zones: CUSTOM_PACE_ZONES,
        rawAction: null,
        createdAt: new Date('2027-01-01T19:14:21.805Z'),
      },
    ]);

    const effective = await resolveZoneEffectiveFrom(
      { $queryRaw: queryRaw as never },
      {
        userId: 'athlete-1',
        zoneType: ZoneType.PACE,
        sportType: SportType.RUN,
      },
    );

    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(effective?.toISOString()).toBe('2027-01-01T19:14:21.805Z');
  });

  it('falls back to narrow userZoneSettingVersion.findMany select when $queryRaw is unavailable', async () => {
    const findMany = jest.fn(async () => [
      versionRow({
        id: 'v1',
        sportType: SportType.UNKNOWN,
        zoneType: ZoneType.HEART_RATE,
        createdAt: '2026-12-27T20:19:00.000Z',
      }),
    ]);

    const effective = await resolveZoneEffectiveFrom(
      { userZoneSettingVersion: { findMany } },
      {
        userId: 'athlete-1',
        zoneType: ZoneType.HEART_RATE,
        sportType: SportType.RUN,
        fallbackToUnknown: true,
      },
    );

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 'athlete-1',
          zoneType: ZoneType.HEART_RATE,
          sportType: { in: [SportType.RUN, SportType.UNKNOWN] },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    );
    expect(effective?.toISOString()).toBe('2026-12-27T20:19:00.000Z');
  });
});

describe('resolveEffectiveDistributionWindow', () => {
  const effectiveFrom = new Date('2026-12-27T20:19:00.000Z');

  it('does not truncate when effectiveFrom is null or earlier than rangeStart', () => {
    expect(
      resolveEffectiveDistributionWindow({
        rangeStart: new Date('2026-12-20T00:00:00.000Z'),
        rangeEnd: new Date('2027-01-02T23:59:59.999Z'),
        effectiveFrom: null,
      }),
    ).toEqual({
      effectiveStart: new Date('2026-12-20T00:00:00.000Z'),
      truncatedByZoneChange: false,
      isRangeCompletelyBeforeEffectiveFrom: false,
    });

    expect(
      resolveEffectiveDistributionWindow({
        rangeStart: new Date('2026-12-28T00:00:00.000Z'),
        rangeEnd: new Date('2027-01-02T23:59:59.999Z'),
        effectiveFrom,
      }),
    ).toEqual({
      effectiveStart: new Date('2026-12-28T00:00:00.000Z'),
      truncatedByZoneChange: false,
      isRangeCompletelyBeforeEffectiveFrom: false,
    });
  });

  it('truncates spanning ranges and flags historical ranges ending before effectiveFrom', () => {
    expect(
      resolveEffectiveDistributionWindow({
        rangeStart: new Date('2026-12-20T00:00:00.000Z'),
        rangeEnd: new Date('2027-01-02T23:59:59.999Z'),
        effectiveFrom,
      }),
    ).toEqual({
      effectiveStart: effectiveFrom,
      truncatedByZoneChange: true,
      isRangeCompletelyBeforeEffectiveFrom: false,
    });

    expect(
      resolveEffectiveDistributionWindow({
        rangeStart: new Date('2026-12-01T00:00:00.000Z'),
        rangeEnd: new Date('2026-12-20T23:59:59.999Z'),
        effectiveFrom,
      }),
    ).toEqual({
      effectiveStart: effectiveFrom,
      truncatedByZoneChange: true,
      isRangeCompletelyBeforeEffectiveFrom: true,
    });
  });
});

describe('isSameZones 4-decimal precision', () => {
  it('detects 0.004 sec/m pace boundary differences (~4 sec/km) that round(v, 2) masked', () => {
    expect(
      isSameZones(
        { zones: [{ name: 'Z3', min: 0.387, max: 0.432 }] },
        { zones: [{ name: 'Z3', min: 0.391, max: 0.432 }] },
      ),
    ).toBe(false);
  });

  it('treats floating-point micro noise and matching open-ended bounds as equal', () => {
    expect(
      isSameZones(
        {
          zones: [
            { name: 'Z1', min: 0.3870000001, max: 0.432 },
            { name: 'Z5', min: 0.32, max: undefined },
          ],
        },
        {
          zones: [
            { name: 'Z1', min: 0.387, max: 0.432 },
            { name: 'Z5', min: 0.32, max: undefined },
          ],
        },
      ),
    ).toBe(true);
  });

  it('returns false when one side has an open-ended bound and the other is finite', () => {
    expect(
      isSameZones(
        { zones: [{ name: 'Z5', min: 0.32, max: undefined }] },
        { zones: [{ name: 'Z5', min: 0.32, max: 0.36 }] },
      ),
    ).toBe(false);
  });
});
