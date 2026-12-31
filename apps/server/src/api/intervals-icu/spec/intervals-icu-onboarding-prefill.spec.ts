import { describe, expect, it } from '@jest/globals';
import { extractIntervalsIcuOnboardingPrefill } from '../intervals-icu-onboarding-prefill';

describe('extractIntervalsIcuOnboardingPrefill', () => {
  it('extracts kg weight, valid IANA timezone, preferred sports, and canonical fitness metrics (W, bpm, m/s)', () => {
    const prefill = extractIntervalsIcuOnboardingPrefill({
      id: 'i12345',
      icu_weight: 68.456,
      weight: 70,
      timezone: 'Asia/Shanghai',
      icu_resting_hr: 49,
      sportSettings: [
        {
          types: ['Run', 'TrailRun'],
          lthr: 172,
          max_hr: 192,
          threshold_pace: 4.15, // m/s (~4:01/km)
        },
        {
          types: ['Ride', 'VirtualRide'],
          ftp: 275,
          indoor_ftp: 260,
          lthr: 168,
        },
        {
          types: ['Swim'],
          threshold_pace: 1.15, // m/s
        },
        {
          types: ['WeightTraining'],
        },
      ],
    });

    expect(prefill.weightKg).toBe(68.46);
    expect(prefill.timezone).toBe('Asia/Shanghai');
    expect(prefill.preferredSports).toEqual([
      'RUN',
      'CYCLING',
      'SWIM',
      'STRENGTH',
    ]);
    expect(prefill.fitnessMetrics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'RESTING_HR',
          value: 49,
          sport: 'UNKNOWN',
        }),
        expect.objectContaining({ type: 'LTHR', value: 172, sport: 'RUN' }),
        expect.objectContaining({ type: 'MAX_HR', value: 192, sport: 'RUN' }),
        expect.objectContaining({ type: 'TP', value: 4.15, sport: 'RUN' }),
        expect.objectContaining({ type: 'FTP', value: 275, sport: 'CYCLING' }),
        expect.objectContaining({ type: 'CS', value: 1.15, sport: 'SWIM' }),
      ]),
    );
  });

  it('falls back to athlete.weight when icu_weight is invalid and rejects out-of-range/null values', () => {
    const prefill = extractIntervalsIcuOnboardingPrefill({
      icu_weight: 0,
      weight: 72.5,
      timezone: 'Invalid/Zone_Name',
      icu_resting_hr: 5, // out of intrinsic bounds
      sportSettings: [
        {
          types: ['Ride'],
          ftp: 9999, // out of intrinsic bounds
          indoor_ftp: 240,
        },
      ],
    });

    expect(prefill.weightKg).toBe(72.5);
    expect(prefill.timezone).toBeUndefined();
    expect(prefill.fitnessMetrics).toEqual([
      expect.objectContaining({ type: 'FTP', value: 240, sport: 'CYCLING' }),
    ]);

    const rejected = extractIntervalsIcuOnboardingPrefill({
      icu_weight: 500,
      weight: 10,
      sportSettings: [],
    });
    expect(rejected.weightKg).toBeUndefined();
    expect(rejected.preferredSports).toEqual([]);
  });

  it('handles null/undefined athlete safely', () => {
    expect(extractIntervalsIcuOnboardingPrefill(null)).toEqual({
      preferredSports: [],
      fitnessMetrics: [],
    });
    expect(extractIntervalsIcuOnboardingPrefill(undefined)).toEqual({
      preferredSports: [],
      fitnessMetrics: [],
    });
  });
});
