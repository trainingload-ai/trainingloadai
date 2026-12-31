import {
  formatActivityIntensityFacts,
  formatPaceSecPerKm,
  formatPeakWindowMinutes,
} from '../activity-intensity-facts';

describe('formatActivityIntensityFacts (I-29 objective precomputed facts)', () => {
  it('formats u_4d8525db78c4 12/30 13km progression run into compact objective facts with zero hardcoded pattern label', () => {
    const facts = formatActivityIntensityFacts({
      sportType: 'RUN',
      sportDefinitionCode: 'ROAD_RUNNING',
      timerTime: 3900,
      distance: 13010,
      avgSpeed: 13010 / 3900, // ~5:00/km
      maxHeartRate: 167,
      viPace: 1.023,
      paHr: -0.72,
      lthrValue: 166,
      intensityFactor: 0.952,
      variabilityIndex: 1.031,
      trainingEffect: 3.23,
      recoveryHours: 49,
      zones: [
        { zoneType: 'HEART_RATE', order: 2, duration: 45, percent: 1.2 },
        { zoneType: 'HEART_RATE', order: 3, duration: 2450, percent: 65.7 },
        { zoneType: 'HEART_RATE', order: 4, duration: 1236, percent: 33.1 },
        { zoneType: 'HEART_RATE', order: 5, duration: 0, percent: 0 },
        { zoneType: 'PACE', order: 3, duration: 355, percent: 9.1 },
        { zoneType: 'PACE', order: 4, duration: 144, percent: 3.7 },
        { zoneType: 'POWER', order: 4, duration: 1580, percent: 40.5 },
        { zoneType: 'POWER', order: 5, duration: 530, percent: 13.6 },
      ],
      peaks: [
        {
          type: 'hr',
          scaleType: 'TIME',
          scaleValue: 300,
          value: 165.8,
          startElapsedSec: 3540,
          endElapsedSec: 3840,
        },
        {
          type: 'hr',
          scaleType: 'TIME',
          scaleValue: 600,
          value: 163.7,
          startElapsedSec: 3240,
          endElapsedSec: 3840,
        },
        {
          type: 'hr',
          scaleType: 'TIME',
          scaleValue: 1200,
          value: 158.5,
          startElapsedSec: 2640,
          endElapsedSec: 3840,
        },
        {
          type: 'pace',
          scaleType: 'DISTANCE',
          scaleValue: 1000,
          value: 1000 / 250, // 4:10/km
          startElapsedSec: 3600,
          endElapsedSec: 3850,
        },
        {
          type: 'pace',
          scaleType: 'DISTANCE',
          scaleValue: 3000,
          value: 1000 / 258, // 4:18/km
          startElapsedSec: 3060,
          endElapsedSec: 3840,
        },
        {
          type: 'pace',
          scaleType: 'DISTANCE',
          scaleValue: 5000,
          value: 1000 / 268, // 4:28/km
          startElapsedSec: 2520,
          endElapsedSec: 3860,
        },
        {
          type: 'power',
          scaleType: 'TIME',
          scaleValue: 600,
          value: 383.2,
          startElapsedSec: 3240,
          endElapsedSec: 3840,
        },
      ],
      distributions: [
        {
          metric: 'HEART_RATE',
          unit: 'bpm',
          q25: 139.2,
          median: 144.1,
          q75: 153.4,
        },
        {
          metric: 'PACE',
          unit: 's/m',
          q25: 286 / 1000, // 4:46/km
          median: 303 / 1000, // 5:03/km
          q75: 323 / 1000, // 5:23/km
        },
      ],
    });

    expect(facts).toEqual({
      avgPacePerKm: '5:00/km',
      maxHr: 167,
      lthr: 166,
      intensityFactor: 0.95,
      trainingEffect: 3.2,
      recoveryHours: 49,
      zoneMinutes: {
        hrZ3: 41,
        hrZ4Plus: 21,
        hrZ4PlusPct: 33,
        paceZ3Plus: 8,
        powerZ4Plus: 35,
        powerZ4PlusPct: 54,
      },
      peaks: {
        hr5m: { value: 166, windowMin: '59-64m' },
        hr10m: { value: 164, windowMin: '54-64m' },
        hr20m: { value: 159, windowMin: '44-64m' },
        pace1km: { pacePerKm: '4:10/km', windowMin: '60-64m' },
        pace3km: { pacePerKm: '4:18/km', windowMin: '51-64m' },
        pace5km: { pacePerKm: '4:28/km', windowMin: '42-64m' },
        power10m: { value: 383, windowMin: '54-64m' },
      },
      distribution: {
        hrQ25: 139,
        hrMed: 144,
        hrQ75: 153,
        paceQ25: '4:46/km',
        paceMed: '5:03/km',
        paceQ75: '5:23/km',
      },
      variability: {
        viPace: 1.02,
        viPower: 1.03,
        paHrPct: -0.7,
      },
    });

    // Hard red line: zero hardcoded classifier / pattern enum fields.
    expect(facts).not.toHaveProperty('pattern');
    expect(facts).not.toHaveProperty('peakTiming');
    const serialized = JSON.stringify(facts);
    expect(serialized).not.toContain('PROGRESSION_FINISH');
    expect(serialized).not.toContain('SUSTAINED_THRESHOLD_OR_TEMPO');
    expect(serialized).not.toContain('INTERVAL_OR_VARIABLE');
    expect(serialized).not.toContain('POSITIVE_SPLIT_FADE');
    expect(serialized).not.toContain('MIXED_MODERATE');
    expect(serialized).not.toContain('STEADY_AEROBIC');
  });

  it('omits zero-minute high-intensity zones for a pure Z2 steady easy run', () => {
    const facts = formatActivityIntensityFacts({
      sportType: 'RUN',
      timerTime: 3000, // 50m
      avgSpeed: 1000 / 340, // 5:40/km
      maxHeartRate: 144,
      lthrValue: 166,
      intensityFactor: 0.72,
      trainingEffect: 2.3,
      recoveryHours: 14,
      viPace: 1.01,
      paHr: 0,
      zones: [
        { zoneType: 'HEART_RATE', order: 2, duration: 2950, percent: 98.3 },
        { zoneType: 'HEART_RATE', order: 3, duration: 50, percent: 1.7 },
        { zoneType: 'HEART_RATE', order: 4, duration: 0, percent: 0 },
      ],
      peaks: [
        {
          type: 'hr',
          scaleType: 'TIME',
          scaleValue: 600,
          value: 138,
          startElapsedSec: 1200,
          endElapsedSec: 1800,
        },
      ],
      distributions: [
        {
          metric: 'heartRate',
          unit: 'bpm',
          q25: 132,
          median: 135,
          q75: 138,
        },
      ],
    });

    expect(facts).toEqual({
      avgPacePerKm: '5:40/km',
      maxHr: 144,
      lthr: 166,
      intensityFactor: 0.72,
      trainingEffect: 2.3,
      recoveryHours: 14,
      peaks: {
        hr10m: { value: 138, windowMin: '20-30m' },
      },
      distribution: {
        hrQ25: 132,
        hrMed: 135,
        hrQ75: 138,
      },
      variability: {
        viPace: 1.01,
      },
    });
    expect(facts).not.toHaveProperty('zoneMinutes');
    expect(facts).not.toHaveProperty('pattern');
  });

  it('omits running pace fields for cycling while preserving power and HR facts', () => {
    const facts = formatActivityIntensityFacts({
      sportType: 'CYCLING',
      timerTime: 3600,
      avgSpeed: 8.5,
      maxHeartRate: 172,
      viPace: 1.05,
      intensityFactor: 0.88,
      variabilityIndex: 1.04,
      zones: [
        { zoneType: 'POWER', order: 4, duration: 900, percent: 25 },
        { zoneType: 'PACE', order: 3, duration: 600, percent: 16 },
      ],
      peaks: [
        {
          type: 'power',
          scaleType: 'TIME',
          scaleValue: 600,
          value: 285,
          startElapsedSec: 1800,
          endElapsedSec: 2400,
        },
        {
          type: 'pace',
          scaleType: 'DISTANCE',
          scaleValue: 1000,
          value: 9.2,
          startElapsedSec: 1200,
          endElapsedSec: 1320,
        },
      ],
    });

    expect(facts).toEqual({
      maxHr: 172,
      intensityFactor: 0.88,
      zoneMinutes: {
        powerZ4Plus: 15,
        powerZ4PlusPct: 25,
      },
      peaks: {
        power10m: { value: 285, windowMin: '30-40m' },
      },
      variability: {
        viPower: 1.04,
      },
    });
    expect(facts?.avgPacePerKm).toBeUndefined();
    expect(facts?.peaks?.pace1km).toBeUndefined();
  });

  it('returns undefined for SUMMARY_ONLY, strength training, <15 min activities, and empty-metric rows', () => {
    expect(
      formatActivityIntensityFacts({
        sportType: 'RUN',
        dataAvailability: 'SUMMARY_ONLY',
        timerTime: 3600,
        maxHeartRate: 160,
      }),
    ).toBeUndefined();

    expect(
      formatActivityIntensityFacts({
        sportType: 'STRENGTH',
        timerTime: 3600,
        maxHeartRate: 140,
      }),
    ).toBeUndefined();

    expect(
      formatActivityIntensityFacts({
        sportType: 'UNKNOWN',
        sportDefinitionCode: 'STRENGTH_TRAINING',
        timerTime: 3600,
        maxHeartRate: 140,
      }),
    ).toBeUndefined();

    expect(
      formatActivityIntensityFacts({
        sportType: 'RUN',
        timerTime: 14 * 60 + 59,
        maxHeartRate: 165,
      }),
    ).toBeUndefined();

    expect(
      formatActivityIntensityFacts({
        sportType: 'CYCLING',
        timerTime: 2400,
        maxHeartRate: null,
        intensityFactor: 0,
        trainingEffect: 0,
        recoveryHours: 0,
        zones: [],
        peaks: [],
        distributions: [],
      }),
    ).toBeUndefined();
  });

  it('rounds pace seconds safely at minute boundaries and formats minute spans', () => {
    expect(formatPaceSecPerKm(299.8)).toBe('5:00/km');
    expect(formatPaceSecPerKm(250)).toBe('4:10/km');
    expect(formatPeakWindowMinutes(3240, 3840)).toBe('54-64m');
    expect(formatPeakWindowMinutes(null, 3840)).toBeUndefined();
  });
});
