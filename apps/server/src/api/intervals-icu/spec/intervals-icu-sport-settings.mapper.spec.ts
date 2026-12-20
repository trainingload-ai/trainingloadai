import { describe, expect, it } from '@jest/globals';
import { mapIntervalsIcuAthleteToSportSettingsMetrics } from '../intervals-icu-sport-settings.mapper';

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
