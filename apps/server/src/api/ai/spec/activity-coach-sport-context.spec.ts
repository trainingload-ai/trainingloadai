import { describe, expect, it, jest } from '@jest/globals';
import { SportType } from '@prisma/client';
import {
  buildActivityReviewGenerationContext,
  buildUnifiedActivityAnalysisInput,
} from '../activity-coach-unified-input';
import { resolveActivityCoachSportContext } from '../activity-coach-sport-context';

describe('resolveActivityCoachSportContext', () => {
  it('uses the endurance family with subtype-specific trail guidance', () => {
    const context = resolveActivityCoachSportContext({
      sportType: SportType.RUN,
      sportDefinitionCode: 'TRAIL_RUNNING',
    });

    expect(context.family).toBe('RUN');
    expect(context.sportCode).toBe('TRAIL_RUNNING');
    expect(context.coachingFocus).toContain('effort relative to elevation');
    expect(context.forbiddenInferences).toContain(
      'judge execution from flat-road pace alone',
    );
  });

  it('treats strength as OTHER with a strict strength-only evidence policy', () => {
    const context = resolveActivityCoachSportContext({
      sportType: SportType.UNKNOWN,
      sportDefinitionCode: 'STRENGTH_TRAINING',
    });

    expect(context.family).toBe('OTHER');
    expect(context.allowedMetricDomains).toEqual([
      'duration',
      'heart_rate',
      'calories',
      'load',
      'session_rpe',
      'strength',
    ]);
    expect(context.forbiddenInferences).toEqual(
      expect.arrayContaining([
        'pace',
        'elevation',
        'cadence',
        'stride mechanics',
      ]),
    );
  });

  it('treats generic workouts as recorded-data-only evidence', () => {
    const context = resolveActivityCoachSportContext({
      sportType: SportType.UNKNOWN,
      sportDefinitionCode: 'OTHER',
    });

    expect(context.sportLabel).toBe('Generic workout');
    expect(context.allowedMetricDomains).toEqual([
      'duration',
      'heart_rate',
      'calories',
      'load',
      'session_rpe',
    ]);
    expect(context.forbiddenInferences).toEqual(
      expect.arrayContaining(['exact workout modality']),
    );
  });
});

describe('buildUnifiedActivityAnalysisInput', () => {
  it.each([
    {
      sportType: SportType.RUN,
      saved: null,
      metricDistributions: [
        {
          metric: 'CADENCE',
          unit: 'spm',
          activeAverage: 164,
          average: 158,
          max: 184,
        },
      ],
      expected: { avg: 164, max: 184, unit: 'spm' },
    },
    {
      sportType: SportType.RUN,
      saved: 71,
      metricDistributions: [
        {
          metric: 'CADENCE',
          unit: 'spm',
          activeAverage: 164,
          average: 160,
          max: 185,
        },
      ],
      expected: { avg: 164, max: 185, unit: 'spm' },
    },
    {
      sportType: SportType.CYCLING,
      saved: null,
      metricDistributions: [
        {
          metric: 'CADENCE',
          unit: 'rpm',
          activeAverage: 82,
          average: 76,
          max: 92,
        },
      ],
      expected: { avg: 82, max: 92, unit: 'rpm' },
    },
    {
      // Legacy historical running activity with single-foot avgCadence and no metricDistributions yet
      sportType: SportType.RUN,
      saved: 81,
      metricDistributions: undefined,
      expected: { avg: 162, unit: 'spm' },
    },
    {
      // Persisted metricDistributions(CADENCE) in 100-129 spm (slow jog / brisk walk) must NEVER be double-multiplied
      sportType: SportType.RUN,
      saved: null,
      metricDistributions: [
        {
          metric: 'CADENCE',
          unit: 'spm',
          activeAverage: 112,
          average: 108,
          max: 128,
        },
      ],
      expected: { avg: 112, max: 128, unit: 'spm' },
    },
    {
      // Legacy running maxCadence in 126..129 must never overflow > 250 or drop cadence.max
      sportType: SportType.RUN,
      saved: 81,
      savedMax: 128,
      metricDistributions: undefined,
      expected: { avg: 162, max: 128, unit: 'spm' },
    },
    {
      // Walking/hiking legacy cadence in 100..129 spm must never be doubled
      sportType: SportType.RUN,
      sportDefinitionCode: 'WALKING',
      saved: 112,
      savedMax: 126,
      metricDistributions: undefined,
      expected: { avg: 112, max: 126, unit: 'spm' },
    },
    {
      sportType: SportType.RUN,
      saved: null,
      metricDistributions: [
        {
          metric: 'CADENCE',
          unit: 'spm',
          activeAverage: null,
          average: 0,
          max: 0,
        },
      ],
      expected: {},
    },
  ])(
    'reads cadence from Postgres metricDistributions / t_activity for $sportType (saved=$saved) without DuckDB reads',
    async ({
      sportType,
      sportDefinitionCode,
      saved,
      savedMax,
      metricDistributions,
      expected,
    }) => {
      const readCadenceStats = jest.fn(async () => ({}));
      const input = await buildUnifiedActivityAnalysisInput(
        {
          sportType,
          sportDefinitionCode,
          avgCadence: saved,
          maxCadence: savedMax,
          metricDistributions,
        } as never,
        undefined,
        undefined,
        undefined,
        readCadenceStats,
      );
      const hasCanonicalDistribution =
        metricDistributions != null &&
        metricDistributions.some(
          (item) =>
            (item.activeAverage != null && item.activeAverage > 0) ||
            (item.average != null && item.average > 0) ||
            (item.max != null && item.max > 0),
        );
      if (hasCanonicalDistribution) {
        expect(readCadenceStats).not.toHaveBeenCalled();
      }
      expect(input.cadence).toEqual(expected);
    },
  );

  it('prefers readCadenceStats over partial t_activity columns when metricDistributions is absent and respects source tag to prevent double-multiplication', async () => {
    // When t_activity.avgCadence is set but maxCadence is null and metricDistributions
    // was not preloaded, readCadenceStats must still be consulted so cadence.max is preserved.
    const readDist = jest.fn(async () => ({
      avgValue: 170,
      maxValue: 186,
      source: 'distribution' as const,
    }));
    const withMax = await buildUnifiedActivityAnalysisInput(
      {
        sportType: SportType.RUN,
        avgCadence: 160,
        maxCadence: null,
      } as never,
      undefined,
      undefined,
      undefined,
      readDist,
    );
    expect(readDist).toHaveBeenCalledTimes(1);
    expect(withMax.cadence).toEqual({ avg: 170, max: 186, unit: 'spm' });

    // Distribution values in [65, 125) (e.g. slow jog / brisk walk) must NEVER be doubled
    const readSlowDist = jest.fn(async () => ({
      avgValue: 112,
      maxValue: 124,
      source: 'distribution' as const,
    }));
    const slowJog = await buildUnifiedActivityAnalysisInput(
      {
        sportType: SportType.RUN,
        avgCadence: 112,
        maxCadence: null,
      } as never,
      undefined,
      undefined,
      undefined,
      readSlowDist,
    );
    expect(slowJog.cadence).toEqual({ avg: 112, max: 124, unit: 'spm' });

    // Legacy t_activity fallback values (source='activity') in [65, 125) ARE normalized to spm
    const readLegacyAct = jest.fn(async () => ({
      avgValue: 84,
      maxValue: 92,
      source: 'activity' as const,
    }));
    const legacyRun = await buildUnifiedActivityAnalysisInput(
      {
        sportType: SportType.RUN,
        avgCadence: 84,
        maxCadence: null,
      } as never,
      undefined,
      undefined,
      undefined,
      readLegacyAct,
    );
    expect(legacyRun.cadence).toEqual({ avg: 168, max: 184, unit: 'spm' });
  });

  it('reports distance/time pace and actual pace load without inventing heart-rate evidence', async () => {
    const input = await buildUnifiedActivityAnalysisInput({
      sportType: SportType.RUN,
      timerTime: 1410,
      distance: 2200,
      avgSpeed: 1.294,
      avgHeartRate: null,
      maxHeartRate: null,
      trimp: null,
      actualLoad: 1.7499,
      actualLoadSource: 'PACE',
      activityZones: [
        { zoneType: 'PACE', name: 'Z1', percent: 0, duration: 0 },
      ],
    } as never);
    expect(input.hr.available).toBe(false);
    expect(input.hr.primary_zone).toBeUndefined();
    expect(input.pace?.primary_zone).toBeUndefined();
    expect(input.pace?.average_sec_per_km).toBe(640.9);
    expect(input.pace?.average_formatted).toBe('10:41/km');
    expect(input.activity_fatigue).toMatchObject({
      actual_load: 1.7499,
      source: 'PACE',
    });
    expect(input.activity_fatigue.trimp).toBeUndefined();
  });

  it('resolves a coordinate timezone through the CommonJS tz-lookup export', async () => {
    const input = await buildUnifiedActivityAnalysisInput(
      {
        sportType: SportType.RUN,
        startTime: new Date('2026-08-24T13:25:00.000Z'),
        startLat: 31.2304,
        startLng: 121.4737,
        timezone: null,
        timerTime: 1200,
      } as never,
      'user-1',
      {},
    );

    expect(input.start_time).toBe('2026-08-24 21:25');
    expect(input.temporal_context).toEqual({
      activity_local_date: '2026-08-24',
      activity_day_of_week: 'Monday',
      activity_local_time: '21:25',
      activity_time_of_day: 'evening',
      activity_timezone: 'Asia/Shanghai',
      historical_load_as_of: '2026-08-24',
      historical_load_window_days: 14,
    });
    expect(JSON.stringify(input)).not.toContain('31.2304');
    expect(JSON.stringify(input)).not.toContain('121.4737');
    expect(JSON.stringify(input)).not.toContain('user-1');
  });

  it('skips PMC history when the activity start time is missing', async () => {
    const listRange = jest.fn(async () => []);

    const input = await buildUnifiedActivityAnalysisInput(
      {
        sportType: SportType.UNKNOWN,
        sportDefinitionCode: 'STRENGTH_TRAINING',
        startTime: null,
        timezone: 'UTC',
        timerTime: 1800,
      } as never,
      'user-1',
      {},
      { listRange },
    );

    expect(listRange).not.toHaveBeenCalled();
    expect(input.start_time).toBeUndefined();
    expect(input.temporal_context).toBeUndefined();
    expect(input.historical_load?.daily_load_last_7d).toBeUndefined();
    expect(
      input.historical_load?.days_without_recorded_activity_last_14d,
    ).toBeUndefined();
  });

  it('uses PMC calendar keys and counts recorded activities even without a load score', async () => {
    const rows = Array.from({ length: 14 }, (_, index) => ({
      date: new Date(Date.UTC(2026, 10, 26 - index)),
      dailyValue: 0,
      activityCount: index === 0 || index === 3 ? 1 : 0,
      ATL: 0,
      CTL: 0,
      TSB: 0,
    }));
    const listRange = jest.fn(async () => rows);
    const activity = {
      sportType: SportType.RUN,
      startTime: new Date('2026-11-26T02:00:00.000Z'),
      timezone: 'Asia/Shanghai',
    } as never;

    const complete = await buildUnifiedActivityAnalysisInput(
      activity,
      'user-1',
      {},
      { listRange },
    );
    expect(listRange).toHaveBeenCalledWith(
      'user-1',
      new Date('2026-11-13T00:00:00.000Z'),
      new Date('2026-11-26T00:00:00.000Z'),
      { orderBy: 'desc' },
    );
    expect(complete.historical_load).toMatchObject({
      daily_load_last_7d: [0, 0, 0, 0, 0, 0, 0],
      days_without_recorded_activity_last_14d: 12,
    });

    listRange.mockResolvedValueOnce(rows.slice(0, 3));
    const partial = await buildUnifiedActivityAnalysisInput(
      activity,
      'user-1',
      {},
      { listRange },
    );
    expect(partial.historical_load?.daily_load_last_7d).toBeUndefined();
    expect(
      partial.historical_load?.days_without_recorded_activity_last_14d,
    ).toBeUndefined();

    listRange.mockResolvedValueOnce([]);
    const unavailable = await buildUnifiedActivityAnalysisInput(
      activity,
      'user-1',
      {},
      { listRange },
    );
    expect(unavailable.historical_load).toBeUndefined();
  });

  it('marks an old imported activity as historical without changing stable evidence', async () => {
    const input = await buildUnifiedActivityAnalysisInput(
      {
        sportType: SportType.RUN,
        startTime: new Date('2026-07-29T11:00:00.000Z'),
        timezone: 'Asia/Shanghai',
        timerTime: 1500,
      } as never,
      'user-1',
      {},
      { listRange: jest.fn(async () => []) },
    );

    expect(input.temporal_context?.historical_load_as_of).toBe('2026-07-29');
    expect(
      buildActivityReviewGenerationContext(
        input,
        new Date('2026-10-26T12:00:00.000Z'),
      ),
    ).toEqual({
      review_local_date: '2026-10-26',
      activity_age_days: 89,
      recency: 'historical',
    });
    expect(input).not.toHaveProperty('review_context');
  });

  it('labels heart-rate, pace and power zone models without collapsing unknowns to Karvonen', async () => {
    const unlabeled = await buildUnifiedActivityAnalysisInput(
      {
        sportType: SportType.RUN,
        startTime: new Date('2026-07-17T08:00:00.000Z'),
        timezone: 'UTC',
        timerTime: 3600,
      } as never,
      'user-1',
      {},
    );
    expect(unlabeled.hr.zone_type).toBeUndefined();
    expect(unlabeled.power.zone_type).toBeUndefined();
    expect(unlabeled.pace?.zone_type).toBeUndefined();

    const labeled = await buildUnifiedActivityAnalysisInput(
      {
        sportType: SportType.RUN,
        startTime: new Date('2026-07-17T08:00:00.000Z'),
        timezone: 'UTC',
        timerTime: 3600,
      } as never,
      'user-1',
      {
        heartRateZoneModel: 'KARVONEN',
        paceZoneModel: 'DANIELS',
        powerZoneModel: 'STRYD',
      },
    );
    expect(labeled.hr.zone_type).toBe('Karvonen (HRR)');
    expect(labeled.pace?.zone_type).toBe('Jack Daniels (VO2max)');
    expect(labeled.power.zone_type).toBe('Stryd Run (5 zones, FTP)');
  });

  it('removes endurance evidence and includes completed strength work', async () => {
    const input = await buildUnifiedActivityAnalysisInput(
      {
        sportType: SportType.UNKNOWN,
        sportDefinitionCode: 'STRENGTH_TRAINING',
        startTime: new Date('2026-07-17T08:00:00.000Z'),
        timezone: 'UTC',
        timerTime: 3600,
        distance: 5000,
        ascent: 300,
        avgHeartRate: 122,
        avgPower: 240,
        avgCadence: 88,
        sessionRpe: 8,
        strengthExercises: [
          {
            name: 'Back Squat',
            exerciseCode: 'BACK_SQUAT',
            equipmentCode: 'BARBELL',
            sets: [
              {
                setIndex: 0,
                sourceSequenceIndex: 8,
                setType: 'WORKING',
                completedReps: 6,
                completedDurationSeconds: 46,
                startedAt: new Date('2026-07-17T08:29:14.000Z'),
                restAfterSeconds: 269,
                loadType: 'ABSOLUTE',
                loadValue: 50,
                loadUnit: 'KG',
                actualRpe: 8,
                actualRir: 2,
                completedAt: new Date('2026-07-17T08:30:00.000Z'),
                source: 'APP',
              },
            ],
          },
        ],
      } as never,
      'user-1',
      {},
      { listRange: jest.fn(async () => []) },
    );

    expect(input.sport_context.sportCode).toBe('STRENGTH_TRAINING');
    expect(input.distance_km).toBeUndefined();
    expect(input.ascent_m).toBeUndefined();
    expect(input.power.avg).toBeUndefined();
    expect(input.cadence.avg).toBeUndefined();
    expect(input.hr.avg).toBe(122);
    expect(input.session_rpe).toBe(8);
    expect(input.strength).toMatchObject({
      exercise_count: 1,
      set_count: 1,
      completed_set_count: 1,
      completed_reps: 6,
      timed_set_seconds: 46,
      rest_seconds: 269,
      volume_load_kg: 300,
    });
    expect(input.strength?.exercises[0].sets[0]).toMatchObject({
      source_sequence_index: 8,
      reps: 6,
      duration_seconds: 46,
      started_at: '2026-07-17T08:29:14.000Z',
      rest_after_seconds: 269,
      load_type: 'ABSOLUTE',
      load_value: 50,
      load_unit: 'KG',
      rpe: 8,
      rir: 2,
    });
  });

  it('keeps recorded generic evidence without inventing a modality', async () => {
    const input = await buildUnifiedActivityAnalysisInput(
      {
        sportType: SportType.UNKNOWN,
        sportDefinitionCode: 'OTHER',
        timerTime: 1800,
        distance: 5000,
        avgHeartRate: 112,
        maxHeartRate: 148,
        calories: 210,
        avgPower: 240,
        avgCadence: 88,
        actualLoad: 18,
        actualLoadSource: 'HEART_RATE',
      } as never,
      'user-1',
      {},
      { listRange: jest.fn(async () => []) },
    );

    expect(input.sport_context).toMatchObject({
      sportCode: 'OTHER',
      sportLabel: 'Generic workout',
    });
    expect(input.duration_min).toBe(30);
    expect(input.hr).toMatchObject({ available: true, avg: 112, max: 148 });
    expect(input.calories).toBe(210);
    expect(input.activity_fatigue).toMatchObject({
      actual_load: 18,
      source: 'HEART_RATE',
    });
    expect(input.distance_km).toBeUndefined();
    expect(input.power.avg).toBeUndefined();
    expect(input.cadence.avg).toBeUndefined();
  });

  it('still marks generic heart-rate evidence available when only max HR exists', async () => {
    const input = await buildUnifiedActivityAnalysisInput({
      sportType: SportType.UNKNOWN,
      sportDefinitionCode: 'OTHER',
      timerTime: 600,
      avgHeartRate: null,
      maxHeartRate: 141,
    } as never);

    expect(input.hr).toMatchObject({ available: true, max: 141 });
  });
});
