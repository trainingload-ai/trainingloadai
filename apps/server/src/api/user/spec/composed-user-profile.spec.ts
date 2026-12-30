import { describe, expect, it } from '@jest/globals';
import {
  BodyMetricType,
  HeartRateZoneModel,
  MetricSource,
  PaceZoneModel,
  PowerZoneModel,
  SportType,
  UserFitnessMetricType,
} from '@prisma/client';
import {
  DEFAULT_ZONE_MODELS,
  composeUserProfile,
  composedFitnessMetricWhere,
  parseLoadSourcesCsv,
  parsePreferredSportsCsv,
  thresholdPaceToMetersPerSecond,
} from '../composed-user-profile';

describe('composed user profile helpers', () => {
  it.each([
    undefined,
    HeartRateZoneModel.MHR,
    HeartRateZoneModel.FRIEL,
    HeartRateZoneModel.KARVONEN,
  ])(
    'defaults missing models to MHR while preserving stored %s',
    (heartRateZoneModel) => {
      const profile = composeUserProfile({
        sport: SportType.RUN,
        base: { heartRateZoneModel },
        bodyMetrics: [],
        fitnessMetrics: [],
      });
      expect(profile.heartRateZoneModel).toBe(
        heartRateZoneModel ?? DEFAULT_ZONE_MODELS.heartRate,
      );
      expect(profile.paceZoneModel).toBe(PaceZoneModel.DANIELS);
      expect(profile.powerZoneModel).toBe(PowerZoneModel.FRIEL);
    },
  );

  it('parses preferred sports and load sources without leaking unknown tokens', () => {
    expect(parsePreferredSportsCsv('run, SWIM, foo, run')).toEqual([
      'RUN',
      'SWIM',
    ]);
    expect(parseLoadSourcesCsv(null)).toEqual([
      'HEART_RATE',
      'POWER',
      'PACE',
      'SESSIONRPE',
    ]);
    expect(parseLoadSourcesCsv('PACE,bogus,PACE')).toEqual(['PACE']);
  });

  it('converts threshold pace from sec/km when value2 is present', () => {
    expect(thresholdPaceToMetersPerSecond(3.2, 250)).toBe(4);
    expect(thresholdPaceToMetersPerSecond(250, null)).toBe(4);
    expect(thresholdPaceToMetersPerSecond(3.5, null)).toBe(3.5);
  });

  it('drops noisy AUTO run CS and AUTO MAX_HR > 210 in the fitness query, not after assembly', () => {
    const runWhere = composedFitnessMetricWhere(
      'user-1',
      SportType.RUN,
      new Date('2026-08-02T00:00:00.000Z'),
    );
    expect(runWhere.NOT).toEqual([
      {
        type: UserFitnessMetricType.MAX_HR,
        source: MetricSource.AUTO,
        value: { gt: 210 },
      },
      {
        type: UserFitnessMetricType.CS,
        sport: SportType.RUN,
        source: MetricSource.AUTO,
        value: { lt: 1.8 },
      },
    ]);
    expect(
      composedFitnessMetricWhere(
        'user-1',
        SportType.CYCLING,
        new Date('2026-08-02T00:00:00.000Z'),
      ).NOT,
    ).toEqual([
      {
        type: UserFitnessMetricType.MAX_HR,
        source: MetricSource.AUTO,
        value: { gt: 210 },
      },
    ]);
  });

  it('excludes stale/contradictory AUTO VO2_MAX and falls back to Friel TP pace zones while preserving MANUAL MAX_HR 1970 baseline', () => {
    const profile = composeUserProfile({
      sport: SportType.RUN,
      base: { paceZoneModel: PaceZoneModel.DANIELS },
      bodyMetrics: [],
      asOf: new Date('2026-12-26T00:00:00.000Z'),
      fitnessMetrics: [
        {
          type: UserFitnessMetricType.MAX_HR,
          sport: SportType.UNKNOWN,
          source: MetricSource.MANUAL,
          recordedAt: new Date('1970-01-01T00:00:00.000Z'),
          createdAt: new Date('2026-12-23T20:11:11.000Z'),
          value: 175,
        },
        {
          type: UserFitnessMetricType.MAX_HR,
          sport: SportType.UNKNOWN,
          source: MetricSource.AUTO,
          recordedAt: new Date('2014-03-01T08:00:00.000Z'),
          value: 240,
        },
        {
          type: UserFitnessMetricType.VO2_MAX,
          sport: SportType.UNKNOWN,
          source: MetricSource.AUTO,
          recordedAt: new Date('2023-09-10T00:00:00.000Z'),
          value: 65.63,
        },
        {
          type: UserFitnessMetricType.TP,
          sport: SportType.RUN,
          source: MetricSource.AUTO,
          recordedAt: new Date('2025-01-03T00:00:00.000Z'),
          value: 1000 / 375.308,
          value2: 375.308,
        },
      ],
    });

    expect(profile.maxHeartRate).toBe(175);
    expect(profile.vo2max).toBeUndefined();
    expect(profile.paceZoneModel).toBe(PaceZoneModel.FRIEL);
    expect(profile.paceZoneBenchmarkFallback).toMatchObject({
      code: 'STALE_AUTO_VO2MAX',
      staleReferenceOnly: true,
      excludedVo2max: 65.63,
      fallbackBenchmark: 'TP',
    });

    // Strictly honors 120-day VO2_MAX truncation window even without TP/CS
    const stale121d = composeUserProfile({
      sport: SportType.RUN,
      base: { paceZoneModel: PaceZoneModel.DANIELS },
      bodyMetrics: [],
      asOf: new Date('2026-12-26T00:00:00.000Z'),
      fitnessMetrics: [
        {
          type: UserFitnessMetricType.VO2_MAX,
          sport: SportType.UNKNOWN,
          source: MetricSource.AUTO,
          recordedAt: new Date('2026-08-20T00:00:00.000Z'), // 128 days old
          value: 52,
        },
      ],
    });
    expect(stale121d.vo2max).toBeUndefined();
    expect(stale121d.paceZoneBenchmarkFallback).toMatchObject({
      code: 'STALE_AUTO_VO2MAX',
      staleReferenceOnly: true,
      excludedVo2max: 52,
      fallbackBenchmark: null,
    });
  });

  it('never expires or overrides an explicit MANUAL VO2_MAX', () => {
    const profile = composeUserProfile({
      sport: SportType.RUN,
      base: { paceZoneModel: PaceZoneModel.DANIELS },
      bodyMetrics: [],
      asOf: new Date('2026-12-26T00:00:00.000Z'),
      fitnessMetrics: [
        {
          type: UserFitnessMetricType.VO2_MAX,
          sport: SportType.UNKNOWN,
          source: MetricSource.MANUAL,
          recordedAt: new Date('2023-09-10T00:00:00.000Z'),
          value: 55,
        },
        {
          type: UserFitnessMetricType.TP,
          sport: SportType.RUN,
          source: MetricSource.AUTO,
          recordedAt: new Date('2025-01-03T00:00:00.000Z'),
          value: 1000 / 375.308,
          value2: 375.308,
        },
      ],
    });

    expect(profile.vo2max).toBe(55);
    expect(profile.paceZoneModel).toBe(PaceZoneModel.DANIELS);
    expect(profile.paceZoneBenchmarkFallback).toBeUndefined();
  });

  it('assembles a run profile and omits power on swim', () => {
    const bodyMetrics = [
      { type: BodyMetricType.WEIGHT, value: '70' },
      { type: BodyMetricType.WEIGHT, value: '68' },
      { type: BodyMetricType.TIMEZONE, value: 'Asia/Shanghai' },
    ];
    const run = composeUserProfile({
      sport: SportType.RUN,
      base: {
        preferredSports: 'RUN',
        loadSources: 'PACE,HEART_RATE',
        defaultVdotSource: 'AUTO',
      },
      bodyMetrics,
      fitnessMetrics: [
        {
          type: UserFitnessMetricType.TP,
          sport: SportType.RUN,
          source: MetricSource.MANUAL,
          recordedAt: new Date('2026-08-01T00:00:00.000Z'),
          value: 4,
          value2: 250,
        },
        {
          type: UserFitnessMetricType.FTP,
          sport: SportType.RUN,
          source: MetricSource.MANUAL,
          recordedAt: new Date('2026-08-01T00:00:00.000Z'),
          value: 280,
        },
        {
          type: UserFitnessMetricType.CS,
          sport: SportType.RUN,
          source: MetricSource.MANUAL,
          recordedAt: new Date('2026-08-01T00:00:00.000Z'),
          value: 3.2,
          value2: 120,
        },
      ],
    });

    expect(run.weight).toBe(70);
    expect(run.timezone).toBe('Asia/Shanghai');
    expect(run.tp).toBe(4);
    expect(run.cs).toBe(3.2);
    expect(run.dPrime).toBe(120);
    expect(run.ftp).toBe(280);
    expect(run.defaultVdotSource).toBe('AUTO');
    expect(run.loadSources).toEqual(['PACE', 'HEART_RATE']);

    const swim = composeUserProfile({
      sport: SportType.SWIM,
      base: { defaultVdotSource: 'AUTO' },
      bodyMetrics,
      fitnessMetrics: [
        {
          type: UserFitnessMetricType.FTP,
          sport: SportType.SWIM,
          source: MetricSource.MANUAL,
          recordedAt: new Date('2026-08-01T00:00:00.000Z'),
          value: 200,
        },
      ],
    });
    expect(swim.ftp).toBeUndefined();
    expect(swim.tp).toBeUndefined();
    expect(swim.defaultVdotSource).toBeUndefined();
  });

  it('calculates age at the activity instant instead of wall-clock now', () => {
    const profile = composeUserProfile({
      sport: SportType.RUN,
      base: null,
      bodyMetrics: [{ type: BodyMetricType.BIRTHDAY, value: '2000-06-15' }],
      fitnessMetrics: [],
      asOf: new Date('2020-06-14T12:00:00.000Z'),
    });

    expect(profile.age).toBe(19);
  });

  it('includes SWIM CS, TP, and dPrime in composed SWIM profile', () => {
    const swim = composeUserProfile({
      sport: SportType.SWIM,
      base: null,
      bodyMetrics: [],
      fitnessMetrics: [
        {
          type: UserFitnessMetricType.CS,
          sport: SportType.SWIM,
          source: MetricSource.MANUAL,
          recordedAt: new Date('2026-08-01T00:00:00.000Z'),
          value: 1.25,
          value2: 35,
        },
        {
          type: UserFitnessMetricType.TP,
          sport: SportType.SWIM,
          source: MetricSource.MANUAL,
          recordedAt: new Date('2026-08-01T00:00:00.000Z'),
          value: 1.3,
        },
      ],
    });

    expect(swim.cs).toBe(1.25);
    expect(swim.dPrime).toBe(35);
    expect(swim.tp).toBe(1.3);
    expect(swim.vo2max).toBeUndefined();
  });
});
