import { describe, expect, it, jest } from '@jest/globals';
import { SportType } from '@prisma/client';
import { buildUnifiedActivityAnalysisInput } from '../../activity-coach-unified-input';
import { activityByHashIdTool } from '../tools/activityByHashId.tool';
import { activitySearchTool } from '../tools/activitySearch.tool';
import { ActivityQueryService } from '@/api/activity/activity-query.service';
import { CoachToolsService } from '../coach-tools.service';

describe('CI-23-3: activity.byHashId pw_hr & historical baseline transparency + activity.search bulk drift', () => {
  it('preserves power.pw_hr (and hr.pwHr compat) and flags >=5% historical snapshot FTP drift', async () => {
    const unified = await buildUnifiedActivityAnalysisInput(
      {
        id: 101,
        userId: 'u-cyclist',
        sportType: SportType.CYCLING,
        sportDefinitionCode: 'ROAD_CYCLING',
        startTime: new Date('2026-11-28T07:00:00.000Z'),
        timezone: 'Asia/Shanghai',
        timerTime: 7200,
        elapsedTime: 7200,
        distance: 62000,
        ascent: 540,
        avgHeartRate: 138,
        maxHeartRate: 162,
        avgPower: 182,
        maxPower: 310,
        pwHr: 3.4,
        coggan: {
          isopower: 186,
          variabilityIndex: 1.02,
          intensityFactor: 1.03,
          bikeStress: 211,
          efficiencyFactor: 1.35,
        },
        fitnessMetricsSnapshot: {
          ftpValue: 181,
          lthrValue: 168,
          maxHrValue: 190,
          restHrValue: 50,
          pmcLocalDate: '2026-11-28',
        },
        activityZones: [],
        activitySources: [],
      } as never,
      'u-cyclist',
      {
        ftp: 282,
        lthr: 170,
        maxHeartRate: 190,
        restingHeartRate: 50,
        timezone: 'Asia/Shanghai',
      } as never,
    );

    expect(unified.power.pw_hr).toBe(3.4);
    expect(unified.user_baseline.baseline_scope).toBe('activity_time_snapshot');
    expect(unified.user_baseline.ftp).toBe(181);
    expect(unified.user_baseline.current_account_baseline).toMatchObject({
      ftp: 282,
    });
    expect(unified.user_baseline.baseline_mismatch_note).toContain('181W');
    expect(unified.user_baseline.baseline_mismatch_note).toContain('282W');
    expect(unified.user_baseline.baseline_mismatch_note).toContain(
      'historical baseline',
    );

    const summary = activityByHashIdTool.summarizeForModel!({
      ctx: {} as never,
      input: { hashId: 'ride-101' },
      output: unified,
      maxChars: 8000,
    }) as Record<string, any>;

    expect(summary.power.pw_hr).toBe(3.4);
    expect(summary.hr.pwHr).toBe(3.4);
    expect(summary.user_baseline.baseline_scope).toBe('activity_time_snapshot');
    expect(summary.user_baseline.current_account_baseline.ftp).toBe(282);
    expect(summary.user_baseline.baseline_mismatch_note).toContain('181W');
  });

  it('omits baseline_mismatch_note when snapshot and current account FTP differ by less than 5%', async () => {
    const unified = await buildUnifiedActivityAnalysisInput(
      {
        id: 102,
        userId: 'u-cyclist',
        sportType: SportType.CYCLING,
        sportDefinitionCode: 'ROAD_CYCLING',
        startTime: new Date('2026-12-20T07:00:00.000Z'),
        timezone: 'Asia/Shanghai',
        timerTime: 5400,
        distance: 48000,
        avgHeartRate: 140,
        avgPower: 205,
        pwHr: 2.1,
        fitnessMetricsSnapshot: {
          ftpValue: 276,
          lthrValue: 170,
          pmcLocalDate: '2026-12-20',
        },
        activityZones: [],
        activitySources: [],
      } as never,
      'u-cyclist',
      { ftp: 282, lthr: 170, timezone: 'Asia/Shanghai' } as never,
    );

    expect(unified.user_baseline.baseline_scope).toBe('activity_time_snapshot');
    expect(unified.user_baseline.current_account_baseline).toBeUndefined();
    expect(unified.user_baseline.baseline_mismatch_note).toBeUndefined();
  });

  it('filters weekend long rides and returns compact drift metrics for 10 rides in a single activity.search call', async () => {
    // 10 Saturday/Sunday rides (>= 90 min) + 2 Wednesday rides (should be excluded by weekdays).
    const weekendDates = [
      '2026-12-27', // Sun
      '2026-12-26', // Sat
      '2026-12-20', // Sun
      '2026-12-19', // Sat
      '2026-12-13', // Sun
      '2026-12-12', // Sat
      '2026-12-06', // Sun
      '2026-12-05', // Sat
      '2026-11-29', // Sun
      '2026-11-28', // Sat
    ];
    const dbRows = [
      {
        id: 200,
        userId: 'u-cyclist',
        hashId: 'wed-1',
        sportType: SportType.CYCLING,
        sportDefinitionCode: 'ROAD_CYCLING',
        activityName: 'Midweek Ride',
        startTime: new Date('2026-12-23T01:00:00.000Z'), // Wed in Asia/Shanghai
        timezone: 'Asia/Shanghai',
        timerTime: 6000,
        elapsedTime: 6000,
        distance: 50000,
        ascent: 400,
        avgHeartRate: 141,
        avgPower: 195,
        pwHr: 4.0,
        paHr: null,
        coggan: {
          bikeStress: 90,
          isopower: 202,
          intensityFactor: 0.72,
          efficiencyFactor: 1.43,
        },
        fitnessMetricsSnapshot: { ftpValue: 282 },
        activitySources: [],
        planWorkoutLinks: [],
      },
      ...weekendDates.map((ymd, idx) => ({
        id: 100 + idx,
        userId: 'u-cyclist',
        hashId: `wknd-${idx + 1}`,
        sportType: SportType.CYCLING,
        sportDefinitionCode: 'ROAD_CYCLING',
        activityName: `Weekend Long Ride #${idx + 1}`,
        startTime: new Date(`${ymd}T01:00:00.000Z`), // 09:00 Asia/Shanghai
        timezone: 'Asia/Shanghai',
        timerTime: 7200 + idx * 300,
        elapsedTime: 7200 + idx * 300,
        distance: 65000,
        ascent: 620,
        avgHeartRate: 138 + (idx % 4),
        avgPower: 185 + idx,
        pwHr: Number((2.5 + idx * 0.3).toFixed(1)),
        paHr: null,
        coggan: {
          bikeStress: 115,
          isopower: 192 + idx,
          intensityFactor: 0.68,
          efficiencyFactor: 1.39,
        },
        fitnessMetricsSnapshot: { ftpValue: idx < 3 ? 282 : 181 },
        activitySources: [],
        planWorkoutLinks: [],
      })),
    ];

    const findMany = jest.fn(async () => dbRows);
    const activityQuery = new ActivityQueryService(
      { activity: { findMany } } as never,
      {
        bodyMetrics: () => ({ findFirst: jest.fn(async () => null) }),
      } as never,
      { t: (k: string) => k } as never,
      {} as never,
      {
        batchGetActualLoad: jest.fn(
          async () =>
            new Map(
              dbRows.map((r) => [
                r.id,
                { actualLoad: 115, actualLoadSource: 'COGGAN' },
              ]),
            ),
        ),
      } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {
        listVersions: jest.fn(async () => []),
        resolveFromVersionsOrDefault: jest.fn(() => ({
          defaultVdotSource: 'FACTOR',
          vo2maxCorrectionFactor: 1,
        })),
      } as never,
    );

    const coachTools = Object.assign(
      Object.create(CoachToolsService.prototype),
      { activityQuery },
    ) as CoachToolsService;

    const ctx = {
      lang: 'en',
      currentTurnCalendar: { date: '2026-12-28', timezone: 'Asia/Shanghai' },
      session: { user: { id: 'u-cyclist' } },
      userService: {
        getPreferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
      },
      i18n: { t: (k: string) => k },
    } as never;

    const searchResult = await coachTools.activitySearch(ctx, {
      sportType: 'CYCLING',
      weekdays: ['Saturday', 'Sunday'],
      minDurationMin: 90,
      limit: 10,
    });

    // Prisma where includes minDurationMin >= 5400s filter.
    expect(
      JSON.stringify((findMany.mock.calls[0][0] as { where: unknown }).where),
    ).toContain('"gte":5400');

    expect(searchResult.items).toHaveLength(10);
    expect(searchResult.items.every((item) => item.hashId !== 'wed-1')).toBe(
      true,
    );

    const modelSummary = activitySearchTool.summarizeForModel!({
      ctx,
      input: {
        sportType: 'CYCLING',
        weekdays: ['Saturday', 'Sunday'],
        minDurationMin: 90,
        limit: 10,
      },
      output: searchResult as never,
      maxChars: 8000,
    }) as Record<string, any>;

    expect(modelSummary.returnedCount).toBe(10);
    expect(modelSummary.items[0]).toMatchObject({
      hashId: 'wknd-1',
      dayOfWeek: 'Sunday',
      avgHr: 138,
      avgPower: 185,
      pwHr: 2.5,
      np: 192,
      if: 0.68,
      ef: 1.39,
      snapshotFtp: 282,
    });
    expect(modelSummary.items[9]).toMatchObject({
      hashId: 'wknd-10',
      dayOfWeek: 'Saturday',
      pwHr: 5.2,
      snapshotFtp: 181,
    });
  });
});
