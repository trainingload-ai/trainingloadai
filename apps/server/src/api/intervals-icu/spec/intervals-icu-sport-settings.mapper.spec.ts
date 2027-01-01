import { describe, expect, it, jest } from '@jest/globals';
import {
  ChangeSource,
  ThirdPartyProvider,
  ZoneBase,
  ZoneType,
} from '@prisma/client';
import {
  applyIntervalsIcuSportSettingsMetrics,
  mapIntervalsIcuAthleteToSportSettingsMetrics,
  mapIntervalsIcuAthleteToZoneSettings,
} from '../intervals-icu-sport-settings.mapper';

describe('mapIntervalsIcuAthleteToSportSettingsMetrics', () => {
  it('prefers outdoor ftp over indoor_ftp and maps threshold_pace to TP for RUN and CS for SWIM', () => {
    const writes = mapIntervalsIcuAthleteToSportSettingsMetrics({
      icu_resting_hr: 48,
      sportSettings: [
        {
          types: ['Ride'],
          ftp: 260,
          indoor_ftp: 250,
          max_hr: 190,
          lthr: 170,
          threshold_pace: 5.0,
        },
        {
          types: ['Run'],
          threshold_pace: 3.8,
        },
        {
          types: ['Swim'],
          threshold_pace: 1.4,
        },
      ],
    });

    expect(writes).toEqual([
      { type: 'RESTING_HR', value: 48, sport: 'UNKNOWN' },
      { type: 'FTP', value: 260, sport: 'CYCLING' },
      { type: 'LTHR', value: 170, sport: 'CYCLING' },
      { type: 'MAX_HR', value: 190, sport: 'CYCLING' },
      { type: 'TP', value: 3.8, sport: 'RUN' },
      { type: 'CS', value: 1.4, sport: 'SWIM' },
    ]);
  });

  it('handles all three ftp / indoor_ftp combinations cleanly', () => {
    // 1. Both outdoor ftp and indoor_ftp valid -> only outdoor ftp emitted.
    expect(
      mapIntervalsIcuAthleteToSportSettingsMetrics({
        sportSettings: [{ types: ['Ride'], ftp: 280, indoor_ftp: 265 }],
      }),
    ).toEqual([{ type: 'FTP', value: 280, sport: 'CYCLING' }]);

    // 2. Outdoor ftp missing/invalid, indoor_ftp valid -> falls back to indoor_ftp.
    expect(
      mapIntervalsIcuAthleteToSportSettingsMetrics({
        sportSettings: [{ types: ['Ride'], ftp: null, indoor_ftp: 255 }],
      }),
    ).toEqual([{ type: 'FTP', value: 255, sport: 'CYCLING' }]);
    expect(
      mapIntervalsIcuAthleteToSportSettingsMetrics({
        sportSettings: [{ types: ['Ride'], ftp: 0, indoor_ftp: 255 }],
      }),
    ).toEqual([{ type: 'FTP', value: 255, sport: 'CYCLING' }]);

    // 3. Only outdoor ftp present -> emits outdoor ftp.
    expect(
      mapIntervalsIcuAthleteToSportSettingsMetrics({
        sportSettings: [{ types: ['Ride'], ftp: 275, indoor_ftp: null }],
      }),
    ).toEqual([{ type: 'FTP', value: 275, sport: 'CYCLING' }]);
  });

  it('ignores provider placeholders and values outside intrinsic metric bounds', () => {
    const writes = mapIntervalsIcuAthleteToSportSettingsMetrics({
      icu_resting_hr: 0,
      sportSettings: [
        {
          types: ['Ride'],
          ftp: 0,
          indoor_ftp: 29,
          max_hr: 0,
          lthr: 0,
          threshold_pace: 0,
          p_max: 49,
          w_prime: 499,
        },
        {
          types: ['Run'],
          threshold_pace: 0.2,
        },
        {
          types: ['Run'],
          threshold_pace: 12.5,
        },
        {
          types: ['Swim'],
          threshold_pace: 3.5,
        },
      ],
    });

    expect(writes).toEqual([]);
  });
});

describe('mapIntervalsIcuAthleteToZoneSettings & applyIntervalsIcuSportSettingsMetrics', () => {
  it('maps Ride power & HR zones, Run HR & pace & power zones, Swim HR & pace zones, and Other general HR zones', () => {
    const mapped = mapIntervalsIcuAthleteToZoneSettings({
      sportSettings: [
        {
          types: ['Ride', 'VirtualRide'],
          ftp: 250,
          lthr: 183,
          max_hr: 202,
          power_zones: [55, 75, 90, 105, 120, 150, 999],
          power_zone_names: [
            'Active Recovery',
            'Endurance',
            'Tempo',
            'Threshold',
            'VO2 Max',
            'Anaerobic',
            'Neuromuscular',
          ],
          hr_zones: [147, 163, 171, 182, 187, 192, 202],
          hr_zone_names: [
            'Recovery',
            'Aerobic',
            'Tempo',
            'SubThreshold',
            'SuperThreshold',
            'Aerobic Capacity',
            'Anaerobic',
          ],
        },
        {
          types: ['Run', 'TrailRun'],
          ftp: 310,
          threshold_pace: 4.1,
          power_zones: [80, 90, 100, 110, 999],
          hr_zones: [154, 163, 172, 182, 202],
          pace_zones: [77.5, 87.7, 94.3, 100, 103.4, 111.5, 999],
          pace_zone_names: [
            'Easy',
            'Aerobic',
            'Tempo',
            'Threshold',
            'VO2',
            'Fast',
            'Sprint',
          ],
        },
        {
          types: ['Swim'],
          threshold_pace: 1.25,
          hr_zones: [140, 155, 170, 185],
          pace_zones: [80, 90, 100, 108, 999],
        },
        {
          types: ['Other'],
          hr_zones: [145, 165, 185, 200],
        },
      ],
    });

    expect(mapped).toEqual([
      {
        sport: 'CYCLING',
        zoneType: ZoneType.POWER,
        benchmark: ZoneBase.FTP,
        zones: [
          { name: 'Active Recovery', min: 0, max: 55, color: null },
          { name: 'Endurance', min: 55, max: 75, color: null },
          { name: 'Tempo', min: 75, max: 90, color: null },
          { name: 'Threshold', min: 90, max: 105, color: null },
          { name: 'VO2 Max', min: 105, max: 120, color: null },
          { name: 'Anaerobic', min: 120, max: 150, color: null },
          { name: 'Neuromuscular', min: 150, max: null, color: null },
        ],
      },
      {
        sport: 'CYCLING',
        zoneType: ZoneType.HEART_RATE,
        benchmark: ZoneBase.CUSTOM,
        zones: [
          { name: 'Recovery', min: 0, max: 147, color: null },
          { name: 'Aerobic', min: 147, max: 163, color: null },
          { name: 'Tempo', min: 163, max: 171, color: null },
          { name: 'SubThreshold', min: 171, max: 182, color: null },
          { name: 'SuperThreshold', min: 182, max: 187, color: null },
          { name: 'Aerobic Capacity', min: 187, max: 192, color: null },
          { name: 'Anaerobic', min: 192, max: 202, color: null },
        ],
      },
      {
        sport: 'RUN',
        zoneType: ZoneType.POWER,
        benchmark: ZoneBase.FTP,
        zones: [
          { name: 'Z1', min: 0, max: 80, color: null },
          { name: 'Z2', min: 80, max: 90, color: null },
          { name: 'Z3', min: 90, max: 100, color: null },
          { name: 'Z4', min: 100, max: 110, color: null },
          { name: 'Z5', min: 110, max: null, color: null },
        ],
      },
      {
        sport: 'RUN',
        zoneType: ZoneType.HEART_RATE,
        benchmark: ZoneBase.CUSTOM,
        zones: [
          { name: 'Z1', min: 0, max: 154, color: null },
          { name: 'Z2', min: 154, max: 163, color: null },
          { name: 'Z3', min: 163, max: 172, color: null },
          { name: 'Z4', min: 172, max: 182, color: null },
          { name: 'Z5', min: 182, max: 202, color: null },
        ],
      },
      {
        sport: 'RUN',
        zoneType: ZoneType.PACE,
        benchmark: ZoneBase.TP,
        zones: [
          { name: 'Easy', min: null, max: 78, color: null },
          { name: 'Aerobic', min: 78, max: 88, color: null },
          { name: 'Tempo', min: 88, max: 94, color: null },
          { name: 'Threshold', min: 94, max: 100, color: null },
          { name: 'VO2', min: 100, max: 103, color: null },
          { name: 'Fast', min: 103, max: 112, color: null },
          { name: 'Sprint', min: 112, max: null, color: null },
        ],
      },
      {
        sport: 'SWIM',
        zoneType: ZoneType.HEART_RATE,
        benchmark: ZoneBase.CUSTOM,
        zones: [
          { name: 'Z1', min: 0, max: 140, color: null },
          { name: 'Z2', min: 140, max: 155, color: null },
          { name: 'Z3', min: 155, max: 170, color: null },
          { name: 'Z4', min: 170, max: 185, color: null },
        ],
      },
      {
        sport: 'SWIM',
        zoneType: ZoneType.PACE,
        benchmark: ZoneBase.CS,
        zones: [
          { name: 'Z1', min: null, max: 80, color: null },
          { name: 'Z2', min: 80, max: 90, color: null },
          { name: 'Z3', min: 90, max: 100, color: null },
          { name: 'Z4', min: 100, max: 108, color: null },
          { name: 'Z5', min: 108, max: null, color: null },
        ],
      },
      {
        sport: 'UNKNOWN',
        zoneType: ZoneType.HEART_RATE,
        benchmark: ZoneBase.CUSTOM,
        zones: [
          { name: 'Z1', min: 0, max: 145, color: null },
          { name: 'Z2', min: 145, max: 165, color: null },
          { name: 'Z3', min: 165, max: 185, color: null },
          { name: 'Z4', min: 185, max: 200, color: null },
        ],
      },
    ]);
  });

  it('gracefully skips missing, malformed, non-ascending, or out-of-bounds zone arrays', () => {
    const mapped = mapIntervalsIcuAthleteToZoneSettings({
      sportSettings: [
        {
          types: ['Ride'],
          ftp: 250,
          power_zones: [90, 75, 105], // non-ascending
          hr_zones: [150], // fewer than 2 zones
        },
        {
          types: ['Run'],
          threshold_pace: null, // pace_zones requires valid threshold_pace
          pace_zones: [78, 88, 95, 102, 999],
          hr_zones: [120, 320], // 320 bpm out of physiological bounds
        },
        {
          types: ['Swim'],
          threshold_pace: 1.2,
          pace_zones: [10, 50, 100], // 10% below PACE minBound 30
        },
      ],
    });
    expect(mapped).toEqual([]);
  });

  it('applies zones fail-open per zone type and produces deterministic idempotent payloads on re-sync', async () => {
    const upsertImportedFitnessMetric = jest.fn(async () => ({ id: 'm-1' }));
    const upsertZoneSetting = jest
      .fn<(...args: unknown[]) => Promise<unknown>>()
      .mockRejectedValueOnce(new Error('temporary validation failure'))
      .mockResolvedValue({ id: 'z-1' });
    const onZoneError = jest.fn();

    const athlete = {
      sportSettings: [
        {
          types: ['Ride'],
          ftp: 250,
          power_zones: [55, 75, 90, 105, 999],
          hr_zones: [147, 163, 182, 202],
        },
      ],
    };

    const first = await applyIntervalsIcuSportSettingsMetrics({
      userService: { upsertImportedFitnessMetric, upsertZoneSetting },
      userId: 'user-1',
      athlete,
      onZoneError,
    });
    expect(first).toEqual({
      totalMapped: 1,
      written: 1,
      zonesTotalMapped: 2,
      zonesWritten: 1,
    });
    expect(onZoneError).toHaveBeenCalledTimes(1);
    expect(upsertZoneSetting).toHaveBeenCalledWith(
      'user-1',
      'CYCLING',
      ZoneType.HEART_RATE,
      expect.any(Array),
      ZoneBase.CUSTOM,
      expect.objectContaining({
        changeSource: ChangeSource.SYSTEM_IMPORTED,
        originProvider: ThirdPartyProvider.intervals_icu,
        originExternalId: 'sport-settings:HEART_RATE:CYCLING',
      }),
    );

    // Re-sync writes exact same deterministic originExternalId & zone payload
    upsertZoneSetting.mockClear();
    const second = await applyIntervalsIcuSportSettingsMetrics({
      userService: { upsertImportedFitnessMetric, upsertZoneSetting },
      userId: 'user-1',
      athlete,
    });
    expect(second).toEqual({
      totalMapped: 1,
      written: 1,
      zonesTotalMapped: 2,
      zonesWritten: 2,
    });
    expect(upsertZoneSetting).toHaveBeenCalledTimes(2);
    expect(upsertZoneSetting).toHaveBeenCalledWith(
      'user-1',
      'CYCLING',
      ZoneType.POWER,
      expect.any(Array),
      ZoneBase.FTP,
      expect.objectContaining({
        changeSource: ChangeSource.SYSTEM_IMPORTED,
        preserveUserManual: true,
      }),
    );

    // Skipped USER_MANUAL zone (upsertZoneSetting returns null) is not counted as written
    upsertZoneSetting.mockReset();
    upsertZoneSetting
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'z-hr' });
    const preserved = await applyIntervalsIcuSportSettingsMetrics({
      userService: { upsertImportedFitnessMetric, upsertZoneSetting },
      userId: 'user-1',
      athlete,
    });
    expect(preserved.zonesTotalMapped).toBe(2);
    expect(preserved.zonesWritten).toBe(1);
  });

  it('rejects booleans, arrays, objects, and blank strings in numberValue', () => {
    const writes = mapIntervalsIcuAthleteToSportSettingsMetrics({
      icu_resting_hr: true as unknown as number,
      sportSettings: [
        {
          types: ['Ride'],
          ftp: [260] as unknown as number,
          indoor_ftp: '   ' as unknown as number,
          lthr: {} as unknown as number,
          max_hr: false as unknown as number,
          p_max: '1150' as unknown as number,
        },
      ],
    });
    expect(writes).toEqual([
      {
        type: 'P_MAX',
        value: 1150,
        sport: 'CYCLING',
      },
    ]);
  });

  it('never embeds the raw 700+ KB athlete object in metric rawPayload and keeps each metric payload under 1 KB', async () => {
    const upsertImportedFitnessMetric = jest.fn(async () => ({ id: 'm-1' }));
    const bloatedAthlete = {
      id: 'i99999',
      icu_resting_hr: 50,
      sportSettings: [
        {
          types: ['Ride'],
          ftp: 270,
          lthr: 172,
          max_hr: 192,
          extraBlob: 'a'.repeat(720_000),
        },
      ],
    };
    expect(
      Buffer.byteLength(JSON.stringify(bloatedAthlete), 'utf8'),
    ).toBeGreaterThan(700_000);

    const recordedAt = new Date('2026-12-30T10:00:00.000Z');
    const result = await applyIntervalsIcuSportSettingsMetrics({
      userService: { upsertImportedFitnessMetric },
      userId: 'user-synthetic-1',
      athlete: bloatedAthlete as never,
      recordedAt,
      rawPayload: {
        source: 'intervals_icu_sport_settings_sync',
        reason: 'manual',
      },
    });

    expect(result.written).toBe(4);
    expect(upsertImportedFitnessMetric).toHaveBeenCalledTimes(4);
    for (const [callArg] of upsertImportedFitnessMetric.mock
      .calls as unknown as Array<[{ rawPayload: Record<string, unknown> }]>) {
      expect(callArg.rawPayload).not.toHaveProperty('athlete');
      expect(callArg.rawPayload).toMatchObject({
        source: 'intervals_icu_sport_settings_sync',
        reason: 'manual',
        provider: ThirdPartyProvider.intervals_icu,
        athleteId: 'i99999',
        recordedAt: recordedAt.toISOString(),
      });
      expect(
        Buffer.byteLength(JSON.stringify(callArg.rawPayload), 'utf8'),
      ).toBeLessThan(1024);
    }
  });
});
