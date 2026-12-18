import { describe, expect, it, jest } from '@jest/globals';
import type { CoachHealthMetric } from '@shared/ai-coach-schema';
import { isCoachMetricCardPayload } from '@shared/coach-metric-card';
import { CoachToolsService } from '../coach-tools.service';
import { buildCoachUiCardToolUseBlocks } from '../tool-loop-agent.runtime';
import { strengthSummaryTool } from '../tools/strengthSummary.tool';
import { presentCoachHealthTool } from '../tools/presentCoachHealth.tool';
import { pmcProjectionTool } from '../tools/pmcProjection.tool';
import { compareBlocksTool } from '../tools/compareBlocks.tool';
import { bestsSummaryTool } from '../tools/bestsSummary.tool';
import { metricHistoryTool } from '../tools/metricHistory.tool';
import { metricCompareTool } from '../tools/metricCompare.tool';
import { metricForecastTool } from '../tools/metricForecast.tool';
import { trainingWeekSummaryTool } from '../tools/trainingWeekSummary.tool';
import { trainingReadinessTool } from '../tools/trainingReadiness.tool';
import { zonesProfileTool } from '../tools/zonesProfile.tool';
import { PaceZoneModel, SportType } from '@prisma/client';
import { generatePaceZonesFromProfile } from '@/api/pace/pace.utils';
import { projectProfileZoneRangesCard } from '../coach-metric-card-projector';
import {
  formatPaceFromBaseSeconds,
  formatPaceZoneBoundary,
} from '../pace-zone-formatting';
import { workoutIntensityStrategyTool } from '../tools/workoutIntensityStrategy.tool';
import { zoneRangesProfileTool } from '../tools/zoneRangesProfile.tool';
import type { AiToolContext } from '../tool.types';

jest.mock('@/api/activity/activity.service', () => ({
  ActivityService: class {},
}));
jest.mock('@/api/pace/pace.service', () => ({ PaceService: class {} }));

describe('strength.summary & P1 metric card tools', () => {
  it('computes strength volume, sessions, and warmup/working/failure sets and suppresses >365d', async () => {
    const findMany = jest.fn(async () => [
      {
        id: 1,
        startTime: new Date('2026-12-05T10:00:00Z'),
        timerTime: 3600,
        elapsedTime: 3600,
        strengthExercises: [
          {
            sets: [
              {
                setType: 'WARMUP',
                completedReps: 10,
                loadValue: 40,
                loadUnit: 'KG',
                actualRpe: 6,
                actualRir: 4,
              },
              {
                setType: 'WORKING',
                completedReps: 8,
                loadValue: 100,
                loadUnit: 'KG',
                actualRpe: 8,
                actualRir: 2,
              },
              {
                setType: 'WORKING',
                completedReps: 6,
                loadValue: 110,
                loadUnit: 'KG',
                actualRpe: 10,
                actualRir: 0,
              },
            ],
          },
        ],
      },
    ]);
    const coachTools = new CoachToolsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const ctx = {
      lang: 'zh',
      session: { user: { id: 'u1' } },
      currentTurnCalendar: { date: '2026-12-10', timezone: 'Asia/Shanghai' },
      currentTurnStartedAt: new Date('2026-12-10T08:00:00Z'),
      i18n: { t: (k: string) => k },
      activities: { findMany },
      coachTools,
    } as unknown as AiToolContext;

    const setsOut = await strengthSummaryTool.execute(ctx, {
      from: '2026-12-01',
      to: '2026-12-10',
      metric: 'totalSets',
      presentCard: true,
    });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [
            expect.objectContaining({
              userId: 'u1',
              mergedIntoActivityId: null,
            }),
            { state: 1 },
            { OR: [{ processingStatus: 'READY' }, { readyAt: { not: null } }] },
          ],
        },
      }),
    );
    expect(setsOut.current.sessions).toBe(1);
    expect(setsOut.current.totalSets).toBe(3);
    expect(setsOut.current.warmupSets).toBe(1);
    expect(setsOut.current.workingSets).toBe(1);
    expect(setsOut.current.failureSets).toBe(1);
    expect(setsOut.current.totalVolumeKg).toBe(400 + 800 + 660);
    expect(isCoachMetricCardPayload(setsOut.metricCard)).toBe(true);
    expect(setsOut.metricCard?.archetype).toBe('time_series_metric');
    if (setsOut.metricCard?.archetype === 'time_series_metric') {
      expect(setsOut.metricCard.body.chartVariant).toBe('stacked_bar');
    }

    // >365d must NOT throw and must suppress card
    const longOut = await strengthSummaryTool.execute(ctx, {
      from: '2024-01-01',
      to: '2026-12-10',
      metric: 'totalVolumeKg',
      presentCard: true,
    });
    expect(longOut.cardSuppressedReason).toBe('RANGE_EXCEEDS_VISUAL_LIMIT');
    expect(longOut.metricCard).toBeUndefined();
    expect(longOut.current.totalVolumeKg).toBe(1860);

    // Silent lookup without presentCard does not emit CoachMetricCard
    const silentBlocks = buildCoachUiCardToolUseBlocks({
      tools: [strengthSummaryTool],
      calls: [
        { id: 's1', name: 'strength.summary', input: { metric: 'totalSets' } },
      ],
      results: [
        {
          id: 's1',
          name: 'strength.summary',
          input: { metric: 'totalSets' },
          output: setsOut,
          ok: true,
        },
      ],
    });
    expect(
      silentBlocks.some(
        (b) => b.type === 'tool_use' && b.name === 'CoachMetricCard',
      ),
    ).toBe(false);

    const cardBlocks = buildCoachUiCardToolUseBlocks({
      tools: [strengthSummaryTool],
      calls: [
        {
          id: 's2',
          name: 'strength.summary',
          input: { metric: 'totalSets', presentCard: true },
        },
      ],
      results: [
        {
          id: 's2',
          name: 'strength.summary',
          input: { metric: 'totalSets', presentCard: true },
          output: setsOut,
          ok: true,
        },
      ],
    });
    expect(
      cardBlocks.some(
        (b) => b.type === 'tool_use' && b.name === 'CoachMetricCard',
      ),
    ).toBe(true);
  });

  it.each<[CoachHealthMetric, string, number]>([
    ['stress', 'STRESS_LEVEL_AVG', 34],
    ['bodyBattery', 'BODY_BATTERY_LATEST', 72],
    ['spo2', 'SPO2_AVG_PERCENT', 97.5],
    ['steps', 'STEP_COUNT', 9500],
  ])(
    'projects 24x7 health metric %s into time_series_metric CoachMetricCard',
    async (metric, type, val) => {
      const getOverview = jest.fn(async () => ({
        startDate: '2026-12-01',
        endDate: '2026-12-10',
        days: [
          {
            date: '2026-12-09',
            timezone: 'UTC',
            metrics: [{ type, value: val, provider: 'GARMIN', unit: null }],
          },
          {
            date: '2026-12-10',
            timezone: 'UTC',
            metrics: [{ type, value: val, provider: 'GARMIN', unit: null }],
          },
        ],
      }));
      const ctx = {
        lang: 'en',
        session: { user: { id: 'u1' } },
        currentTurnCalendar: { date: '2026-12-10', timezone: 'UTC' },
        currentTurnStartedAt: new Date('2026-12-10T08:00:00Z'),
        healthData: { getOverview },
      } as unknown as AiToolContext;

      const out = await presentCoachHealthTool.execute(ctx, {
        metric,
        from: '2026-12-01',
        to: '2026-12-10',
        mode: 'TREND',
      });
      expect(isCoachMetricCardPayload(out.metricCard)).toBe(true);
      expect(out.metricCard?.metricKey).toBe(metric);
      expect(out.metricCard?.archetype).toBe('time_series_metric');
    },
  );

  it('projects pmc.projection, compare.blocks, bests.summary, metric.*, training.*, profile.zones* into valid CoachMetricCardPayload', async () => {
    const ctx = {
      lang: 'zh',
      session: { user: { id: 'u1' } },
      currentTurnStartedAt: new Date('2026-12-10T08:00:00Z'),
      pmc: {
        getProjection: async () => ({
          projectionId: 'a'.repeat(64),
          asOf: '2026-12-10T08:00:00Z',
          timezone: 'Asia/Shanghai',
          today: '2026-12-10',
          targetDate: '2027-01-07',
          scope: 'ALL',
          scenario: 'AUTO',
          availability: 'READY',
          basis: 'MIXED',
          model: { version: 'v1', ctlTimeConstant: 42, atlTimeConstant: 7 },
          baseline: {
            date: '2026-12-10',
            ctl: 50,
            atl: 55,
            initializedFromZero: false,
          },
          loadSources: { actual: ['TSS'], planned: ['EST'] },
          current: null,
          history: [
            {
              date: '2026-12-09',
              load: 60,
              ctl: 50,
              atl: 55,
              tsb: -5,
              basis: 'ACTUAL',
              plannedLoad: null,
              habitLoad: null,
            },
          ],
          todayProjection: null,
          forecast: [
            {
              date: '2026-12-11',
              load: 70,
              ctl: 51,
              atl: 57,
              tsb: -6,
              basis: 'PLAN',
              plannedLoad: 70,
              habitLoad: null,
            },
          ],
          coverage: {
            historyStart: '2026-10-10',
            historyDays: 60,
            planDays: 14,
            habitDays: 14,
            unknownDays: 0,
            projectedDays: 28,
            firstUnknownDate: null,
          },
          issues: [],
        }),
        getVdotForecast: async () => ({
          forecastId: 'f1',
          status: 'READY',
          asOf: '2026-12-10T08:00:00Z',
          cutoffDate: '2026-12-10',
          timezone: 'Asia/Shanghai',
          source: 'FACTOR',
          modelVersion: 'v1',
          intervalKind: 'CALIBRATED_80',
          lastObservationAt: '2026-12-09',
          history: [],
          estimatedCurrentLevel: 52.0,
          forecasts: [
            {
              week: 1,
              startDate: '2026-12-11',
              endDate: '2026-12-17',
              point: 52.3,
              lower80: 51.5,
              upper80: 53.1,
            },
            {
              week: 4,
              startDate: '2027-01-01',
              endDate: '2027-01-07',
              point: 53.0,
              lower80: 51.8,
              upper80: 54.2,
            },
          ],
        }),
      },
      coachTools: {
        compareBlocks: async () => ({
          periodA: {
            from: '2026-10-01',
            to: '2026-10-30',
            days: 30,
            totalLoad: 1200,
            activeDays: 18,
          },
          periodB: {
            from: '2026-11-01',
            to: '2026-11-30',
            days: 30,
            totalLoad: 1500,
            activeDays: 21,
          },
          delta: { totalLoad: 300, activeDays: 3, avgDailyLoad: 10 },
        }),
        bestsSummary: async () => ({
          sportType: 'RUN',
          mode: 'distance' as const,
          range: { from: '2026-01-01', to: '2026-12-10' },
          itemCount: 2,
          items: [
            {
              key: '5k',
              paceSec: 250,
              timeSec: 1250,
              paceBaseM: 1000,
              topResults: [],
            },
            {
              key: '10k',
              paceSec: 262,
              timeSec: 2620,
              paceBaseM: 1000,
              topResults: [],
            },
          ],
        }),
        metricHistory: async (
          _c: unknown,
          i: { from?: string; to?: string },
        ) => ({
          metric: 'ftp',
          category: 'fitness' as const,
          resolvedMetricType: 'FTP',
          source: 'auto' as const,
          sportType: 'CYCLING',
          unit: 'W',
          range: { from: i.from ?? '2026-09-01', to: i.to ?? '2026-12-10' },
          truncated: false,
          summary: {
            count: 2,
            start: { date: '2026-09-01', value: 245 },
            latest: { date: '2026-12-10', value: 260 },
            deltaFromStart: 15,
            deltaFromStartPct: 6.1,
          },
          points: [
            { id: '1', date: '2026-09-01', value: 245 },
            { id: '2', date: '2026-12-10', value: 260 },
          ],
        }),
        metricCompare: async () => ({
          metric: 'ftp',
          compareKey: 'FTP',
          unit: 'W',
          sportType: 'CYCLING',
          estimatedOnly: false,
          manualCurrent: { value: 255, recordedAt: '2026-10-01' },
          automaticCurrent: { value: 262, recordedAt: '2026-12-01' },
          estimatedCurrent: { value: 265, recordedAt: '2026-12-08' },
          delta: 7,
          deltaPct: 2.7,
          effectiveCurrent: 262,
          effectiveSource: 'AUTO' as const,
          effectiveRecordedAt: '2026-12-01',
          autoUpdate: { supported: true, enabled: true, behavior: 'auto' },
        }),
        trainingWeekSummary: async () => ({
          plan: {completed: 2, assessableDue: 4, linked: ['w1'], manual:['w2'], unknown:['w5']},
          sportType: 'RUN',
          loadField: 'runningValue' as const,
          anchorDate: '2026-12-10',
          week: {
            from: '2026-12-07',
            to: '2026-12-13',
            isoWeek: 50,
            isoWeekYear: 2026,
          },
          summary: {
            totalLoad: 320,
            avgDailyLoad: 45.7,
            activeDays: 5,
            restDays: 2,
            activityCount: 5,
            totalDurationMin: 280,
            totalDistanceKm: 48,
            avgSessionDurationMin: 56,
            longestSessionMin: 95,
            longestDistanceKm: 18,
            loadPerActiveDay: 64,
          },
          comparison: {
            previousWeek: {
              from: '2026-11-30',
              to: '2026-12-06',
              totalLoad: 280,
              activityCount: 4,
              totalDurationMin: 240,
              totalDistanceKm: 40,
            },
            loadDelta: 40,
            loadDeltaPct: 14.3,
            activityDelta: 1,
            durationDeltaMin: 40,
            distanceDeltaKm: 8,
          },
          activities: [],
        }),
        trainingReadiness: async () => ({
          asOf: '2026-12-10',
          loadField: 'dailyValue' as const,
          current: { ATL: 62, CTL: 55, TSB: -7, AC_ratio: 1.13 },
          windows: {
            last7: { totalLoad: 380, avgDailyLoad: 54.3, activeDays: 5 },
            last14: { totalLoad: 740, avgDailyLoad: 52.9, activeDays: 10 },
            last28: { totalLoad: 1420, avgDailyLoad: 50.7, activeDays: 20 },
          },
          deltas: { load7VsPrev7: 20, load14VsPrev14: 30, load28VsPrev28: 60 },
          week: { currentLoad: 320, previousLoad: 280, delta: 40 },
          recentActivities: [],
        }),
        zonesProfile: async () => ({
          ftp: 260,
          lthr: 172,
          maxHeartRate: 192,
          cp: 270,
        }),
        zoneRangesProfile: async () => ({
          sportType: 'RUN',
          pace: {
            configured: true,
            benchmark: 'TP 4:15/km',
            zones: [
              { order: 1, name: 'Z1', min: 0.34, max: 0.38 },
              { order: 2, name: 'Z2', min: 0.3, max: 0.34 },
            ],
          },
          heartRate: { configured: false, zones: [] },
          power: { configured: false, zones: [] },
          priority: ['pace' as const, 'heartRate' as const, 'power' as const],
          availablePriority: ['pace' as const],
          recommendedMetric: 'pace' as const,
          unitHints: {
            pace: 'sec_per_meter' as const,
            heartRate: 'bpm' as const,
            power: 'watt' as const,
          },
        }),
      },
    } as unknown as AiToolContext;

    const proj = await pmcProjectionTool.execute(ctx, {
      scope: 'ALL',
      scenario: 'AUTO',
      historyDays: 60,
      presentCard: true,
    });
    expect(isCoachMetricCardPayload(proj.metricCard)).toBe(true);
    expect(proj.metricCard?.archetype).toBe('dual_panel_pmc');

    const cmp = await compareBlocksTool.execute(ctx, {
      periodA: { from: '2026-10-01', to: '2026-10-30' },
      periodB: { from: '2026-11-01', to: '2026-11-30' },
      presentCard: true,
    });
    expect(isCoachMetricCardPayload(cmp.metricCard)).toBe(true);
    expect(cmp.metricCard?.archetype).toBe('period_comparison');

    const bests = await bestsSummaryTool.execute(ctx, {
      sportType: 'RUN',
      presentCard: true,
    });
    expect(isCoachMetricCardPayload(bests.metricCard)).toBe(true);
    expect(bests.metricCard?.archetype).toBe('curve_profile');

    const hist = await metricHistoryTool.execute(ctx, {
      metric: 'ftp',
      from: '2026-09-01',
      to: '2026-12-10',
      presentCard: true,
    });
    expect(isCoachMetricCardPayload(hist.metricCard)).toBe(true);
    expect(hist.metricCard?.archetype).toBe('time_series_metric');

    const histLong = await metricHistoryTool.execute(ctx, {
      metric: 'ftp',
      from: '2024-01-01',
      to: '2026-12-10',
      presentCard: true,
    });
    expect(histLong.cardSuppressedReason).toBe('RANGE_EXCEEDS_VISUAL_LIMIT');
    expect(histLong.metricCard).toBeUndefined();

    const mCmp = await metricCompareTool.execute(ctx, {
      metric: 'ftp',
      presentCard: true,
    });
    expect(isCoachMetricCardPayload(mCmp.metricCard)).toBe(true);
    expect(mCmp.metricCard?.archetype).toBe('period_comparison');

    const fc = await metricForecastTool.execute(ctx, {
      metric: 'vo2Max',
      presentCard: true,
    });
    expect(isCoachMetricCardPayload(fc.metricCard)).toBe(true);
    expect(fc.metricCard?.archetype).toBe('time_series_metric');

    const wk = await trainingWeekSummaryTool.execute(ctx, {
      presentCard: true,
    });
    expect(await trainingWeekSummaryTool.summarizeForModel!({ input: {}, output: wk, ctx, maxChars: 4096 })).toMatchObject({
      plan: {completed: 2, assessableDue: 4, linked: ['w1'], manual:['w2'], unknown:['w5']},
    });
    expect(isCoachMetricCardPayload(wk.metricCard)).toBe(true);
    expect(wk.metricCard?.archetype).toBe('period_comparison');

    const ready = await trainingReadinessTool.execute(ctx, {
      presentCard: true,
    });
    expect(isCoachMetricCardPayload(ready.metricCard)).toBe(true);
    expect(ready.metricCard?.archetype).toBe('kpi_snapshot');

    const pz = await zonesProfileTool.execute(ctx, { presentCard: true });
    expect(isCoachMetricCardPayload(pz.metricCard)).toBe(true);
    expect(pz.metricCard?.archetype).toBe('kpi_snapshot');

    const pzr = await zoneRangesProfileTool.execute(ctx, { presentCard: true });
    expect(isCoachMetricCardPayload(pzr.metricCard)).toBe(true);
    expect(pzr.metricCard?.archetype).toBe('zone_distribution');
  });

  it('V1: keeps sec_per_meter in UI output, strips raw min/max in summarizeForModel, and formats VO2max 21.85 and 36 monotonically', async () => {
    const service = new CoachToolsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const runCase = async (
      vo2max: number,
      unitSystem: 'METRIC' | 'IMPERIAL',
    ) => {
      const setting = generatePaceZonesFromProfile(
        { vo2max, paceZoneModel: PaceZoneModel.DANIELS },
        SportType.RUN,
      )!;
      const ctx = {
        session: { user: { id: 'athlete-1' } },
        lang: 'en',
        currentTurnStartedAt: new Date('2026-12-18T00:00:00Z'),
        i18n: { t: (key: string) => key },
        coachTools: service,
        userService: {
          getComposedUserProfile: async () => ({
            vo2max,
            paceZoneModel: PaceZoneModel.DANIELS,
          }),
          getPaceZoneSettingResolved: async () => ({
            ...setting,
            model: PaceZoneModel.DANIELS,
            configurationSource: 'generated',
          }),
          getHeartRateZoneSetting: async () => ({
            benchmark: 'LTHR',
            zones: [{ order: 1, name: 'Z1', min: 110, max: 130 }],
          }),
          getPowerZoneSettingResolved: async () => ({
            benchmark: 'FTP',
            zones: [],
          }),
          getFitnessMetricPairs: async () => ({
            manual: { VO2_MAX: vo2max },
            estimated: { VO2_MAX: 21.85 },
            automatic: { VO2_MAX: 21.85 },
            effective: { VO2_MAX: vo2max },
            effectiveDetails: {
              VO2_MAX: {
                value: vo2max,
                source: vo2max === 36 ? 'MANUAL' : 'AUTO',
                recordedAt: new Date('2026-12-18T00:00:00Z'),
              },
            },
          }),
          listAutoUpdateConfigs: async () => [],
          isAutoUpdateMetricSupported: () => true,
          getUnitSystem: async () => unitSystem,
        },
      } as unknown as AiToolContext;

      const output = await zoneRangesProfileTool.execute(ctx, {
        sportType: 'RUN',
        presentCard: true,
      });
      const summary = (await zoneRangesProfileTool.summarizeForModel!({
        input: { sportType: 'RUN', presentCard: true },
        output,
        ctx,
        maxChars: 8000,
      })) as any;
      return { output, summary };
    };

    const metric21 = await runCase(21.85, 'METRIC');
    expect(metric21.output.unitHints.pace).toBe('sec_per_meter');
    expect(metric21.output.pace.zones[0].min).toBeCloseTo(0.5997, 3);
    expect(metric21.output.pace.zones[0].max).toBeCloseTo(0.75217, 3);
    expect(metric21.output.pace.paceSemantics).toBe('LOWER_VALUE_IS_FASTER');
    expect(metric21.output.pace.preferredUnitSystem).toBe('METRIC');
    expect(metric21.output.pace.conversionRule).toContain('DO NOT invert');

    // Model summary strips raw min/max on pace zones while keeping heartRate min/max.
    expect(metric21.summary.pace.zones[0]).not.toHaveProperty('min');
    expect(metric21.summary.pace.zones[0]).not.toHaveProperty('max');
    expect(metric21.summary.pace.zones[0]).toMatchObject({
      order: 1,
      displayRange: '10:00–12:32/km',
      paceRangePerKm: '10:00–12:32/km',
      paceRangePerMi: '16:05–20:11/mi',
      fasterBoundFormatted: '10:00/km',
      slowerBoundFormatted: '12:32/km',
      fasterSecPerKm: 600,
      slowerSecPerKm: 752,
    });
    expect(metric21.summary.pace.zones[4]).toMatchObject({
      order: 5,
      displayRange: '6:43–7:03/km',
      paceRangePerKm: '6:43–7:03/km',
      paceRangePerMi: '10:49–11:20/mi',
    });
    expect(metric21.summary.heartRate.zones[0]).toMatchObject({
      min: 110,
      max: 130,
    });
    // Z1 is strictly slower than Z5 (fasterSecPerKm strictly decreases).
    const secPerKmList = metric21.summary.pace.zones.map(
      (z: any) => z.fasterSecPerKm,
    );
    for (let i = 1; i < secPerKmList.length; i++) {
      expect(secPerKmList[i]).toBeLessThan(secPerKmList[i - 1]);
    }

    const metric36 = await runCase(36, 'METRIC');
    expect(metric36.output.pace.basis).toMatchObject({
      benchmarkMetric: 'VO2MAX',
      benchmarkValue: 36,
      benchmarkSource: 'MANUAL',
      effectiveMode: 'LATEST_MANUAL_OR_AUTO',
    });
    expect(metric36.summary.pace.zones[0].displayRange).toBe('6:46–8:29/km');
    expect(metric36.summary.pace.zones[4].displayRange).toBe('4:33–4:46/km');

    const imperial21 = await runCase(21.85, 'IMPERIAL');
    expect(imperial21.summary.pace.preferredUnitSystem).toBe('IMPERIAL');
    expect(imperial21.summary.pace.zones[0]).toMatchObject({
      displayRange: '16:05–20:11/mi',
      fasterBoundFormatted: '16:05/mi',
      slowerBoundFormatted: '20:11/mi',
    });
    expect(imperial21.output.metricCard?.unitSystem).toBe('imperial');
    const cardBody = imperial21.output.metricCard?.body as {
      segments?: Array<{ rangeLabel: string }>;
    };
    expect(cardBody.segments?.[0]?.rangeLabel).toBe('16:05–20:11/mi');
  });

  it('V2 & V9: formats workout.intensity_strategy, bests.summary, and projectProfileZoneRangesCard in imperial/swim/cycling', async () => {
    const strategySummary = (await workoutIntensityStrategyTool.summarizeForModel!({
      input: { sportType: 'RUN' },
      output: {
        kind: 'workout_intensity_strategy',
        sportType: 'RUN',
        workoutGoal: 'tempo',
        unitSystem: 'IMPERIAL',
        preferredPaceUnit: 'sec/mi',
        defaultSwimPoolLength: 25,
        defaultSwimPoolLengthUnit: 'YARD',
        swimPoolConfigured: false,
        anchorDate: '2026-12-18',
        range: { from: '2026-10-23', to: '2026-12-18', weeks: 8 },
        recentData: {
          activityCount: 4,
          metrics: {
            pace: { activityCount: 4, ratio: 1, status: 'strong' },
            heartRate: { activityCount: 4, ratio: 1, status: 'strong' },
            power: { activityCount: 0, ratio: 0, status: 'none' },
          },
        },
        thresholds: {
          pace: {
            tp: 4,
            tpUnit: 'm/s',
            tpDisplayPace: '6:42/mi',
            cs: null,
            csUnit: 'm/s',
            csDisplayPace: null,
            vo2max: 36,
          },
          heartRate: { lthr: 170, maxHeartRate: 190, restingHeartRate: 50 },
          power: { ftp: null, cp: null },
        },
        zoneHintsByGoal: { easy: ['z1'], moderate: ['z2'], hard: ['z4'] },
        selectedZoneRanges: {
          metric: 'pace',
          benchmark: 'VO2MAX',
          unit: 'sec_per_meter',
          zones: [{ order: 1, name: 'Z1 Easy', min: 0.5997, max: 0.75217 }],
        },
        candidates: [],
        recommendation: {
          primaryMetric: 'pace',
          expression: 'zone',
          fallbackOrder: ['pace'],
          dslExamples: ['work 30m pace z2'],
          reasons: [],
          notesGuidance: [],
        },
        decisionRubric: [],
      },
      ctx: {} as AiToolContext,
      maxChars: 7000,
    })) as any;

    expect(strategySummary.selectedZoneRanges.zones[0]).not.toHaveProperty('min');
    expect(strategySummary.selectedZoneRanges.zones[0]).not.toHaveProperty('max');
    expect(strategySummary.selectedZoneRanges.zones[0]).toMatchObject({
      displayRange: '16:05–20:11/mi',
      paceRangePerKm: '10:00–12:32/km',
      paceRangePerMi: '16:05–20:11/mi',
    });
    expect(strategySummary.thresholds.pace).toMatchObject({
      tpUnit: 'm/s',
      tpDisplayPace: '6:42/mi',
    });

    const bestsSummary = (await bestsSummaryTool.summarizeForModel!({
      input: { sportType: 'RUN' },
      output: {
        sportType: 'RUN',
        mode: 'distance',
        range: { from: '2026-01-01', to: '2026-12-18' },
        itemCount: 1,
        items: [
          {
            key: '5000',
            paceSec: 250,
            timeSec: 1250,
            paceBaseM: 1000,
            topResults: [{ paceSec: 250, timeSec: 1250, paceBaseM: 1000 }],
          },
        ],
      },
      ctx: {} as AiToolContext,
      maxChars: 3000,
    })) as any;
    expect(bestsSummary.items[0]).toMatchObject({
      paceBaseM: 1000,
      displayPace: '4:10/km',
      topResult: { paceBaseM: 1000, displayPace: '4:10/km' },
    });

    // V9: projectProfileZoneRangesCard imperial RUN, SWIM, and CYCLING
    const imperialRunCard = projectProfileZoneRangesCard({
      output: {
        sportType: 'RUN',
        pace: {
          configured: true,
          benchmark: 'VO2MAX',
          zones: [{ order: 1, name: 'Z1', min: 0.5997, max: 0.75217 }],
        },
        heartRate: { configured: false, zones: [] },
        power: { configured: false, zones: [] },
      },
      lang: 'en',
      observedAt: '2026-12-18T00:00:00Z',
      unitSystem: 'imperial',
    });
    expect(
      (imperialRunCard?.body as { segments: Array<{ rangeLabel: string }> })
        .segments[0].rangeLabel,
    ).toBe('16:05–20:11/mi');

    const imperialSwimCard = projectProfileZoneRangesCard({
      output: {
        sportType: 'SWIM',
        pace: {
          configured: true,
          benchmark: 'CS',
          zones: [{ order: 1, name: 'Z1', min: 1.0, max: 1.2 }],
        },
        heartRate: { configured: false, zones: [] },
        power: { configured: false, zones: [] },
      },
      lang: 'en',
      observedAt: '2026-12-18T00:00:00Z',
      unitSystem: 'imperial',
    });
    expect(
      (imperialSwimCard?.body as { segments: Array<{ rangeLabel: string }> })
        .segments[0].rangeLabel,
    ).toBe('1:31–1:50/100yd');

    const metricCyclingCard = projectProfileZoneRangesCard({
      output: {
        sportType: 'CYCLING',
        focusMetric: 'pace',
        pace: {
          configured: true,
          benchmark: 'CUSTOM',
          zones: [{ order: 1, name: 'Z1', min: 0.12, max: 0.15 }],
        },
        heartRate: { configured: false, zones: [] },
        power: { configured: false, zones: [] },
      },
      lang: 'en',
      observedAt: '2026-12-18T00:00:00Z',
      unitSystem: 'metric',
    });
    expect(
      (metricCyclingCard?.body as { segments: Array<{ rangeLabel: string }> })
        .segments[0].rangeLabel,
    ).toBe('24.0–30.0 km/h');
  });

  it('formats imperial bests.summary displayPace (/mi and /100yd) and handles open/zero pace zone bounds cleanly', async () => {
    expect(formatPaceFromBaseSeconds(250, 1000, 'RUN', 'IMPERIAL')).toBe(
      '6:42/mi',
    );
    expect(formatPaceFromBaseSeconds(100, 100, 'SWIM', 'IMPERIAL')).toBe(
      '1:31/100yd',
    );
    expect(formatPaceFromBaseSeconds(250, 1000, 'RUN', 'METRIC')).toBe(
      '4:10/km',
    );

    const imperialBestsSummary = (await bestsSummaryTool.summarizeForModel!({
      input: { sportType: 'RUN' },
      output: {
        sportType: 'RUN',
        mode: 'distance',
        unitSystem: 'IMPERIAL',
        range: { from: '2026-01-01', to: '2026-12-18' },
        itemCount: 1,
        items: [
          {
            key: '5000',
            paceSec: 250,
            timeSec: 1250,
            paceBaseM: 1000,
            topResults: [{ paceSec: 250, timeSec: 1250, paceBaseM: 1000 }],
          },
        ],
      },
      ctx: {} as AiToolContext,
      maxChars: 3000,
    })) as any;
    expect(imperialBestsSummary.items[0]).toMatchObject({
      paceBaseM: 1000,
      displayPace: '6:42/mi',
      topResult: { paceBaseM: 1000, displayPace: '6:42/mi' },
    });

    // Single-sided open pace bounds & zero bounds in formatPaceZoneBoundary
    expect(
      formatPaceZoneBoundary(0.36, undefined, { sportType: 'RUN' }),
    ).toMatchObject({
      fasterBoundFormatted: '6:00/km',
      displayRange: '≥ 6:00/km',
      paceRangePerKm: '≥ 6:00/km',
      paceRangePerMi: '≥ 9:39/mi',
    });
    expect(
      formatPaceZoneBoundary(undefined, 0.42, { sportType: 'RUN' }),
    ).toMatchObject({
      slowerBoundFormatted: '7:00/km',
      displayRange: '≤ 7:00/km',
      paceRangePerKm: '≤ 7:00/km',
    });
    expect(
      formatPaceZoneBoundary(0, 0, { sportType: 'RUN' }).displayRange,
    ).toBeUndefined();
    expect(
      formatPaceZoneBoundary(0.12, 0, { sportType: 'CYCLING' }),
    ).toMatchObject({
      fasterBoundFormatted: '30.0 km/h',
      displayRange: '≤ 30.0 km/h',
    });
    expect(
      formatPaceZoneBoundary(0, 0.15, { sportType: 'CYCLING' }),
    ).toMatchObject({
      slowerBoundFormatted: '24.0 km/h',
      displayRange: '≥ 24.0 km/h',
    });
    expect(
      formatPaceZoneBoundary(0, 0, { sportType: 'CYCLING' }).displayRange,
    ).toBeUndefined();

    // Open & zero bounds in projectProfileZoneRangesCard (no orphaned '/km' or ' km/h')
    const runEdgeCard = projectProfileZoneRangesCard({
      output: {
        sportType: 'RUN',
        pace: {
          configured: true,
          benchmark: 'CUSTOM',
          zones: [
            { order: 1, name: 'Z1', min: 0.36, max: undefined },
            { order: 2, name: 'Z2', min: undefined, max: 0.42 },
            { order: 3, name: 'Z3', min: 0, max: 0 },
          ],
        },
        heartRate: { configured: false, zones: [] },
        power: { configured: false, zones: [] },
      },
      lang: 'en',
      observedAt: '2026-12-18T00:00:00Z',
      unitSystem: 'metric',
    });
    expect(
      (runEdgeCard?.body as { segments: Array<{ rangeLabel: string }> }).segments.map(
        (s) => s.rangeLabel,
      ),
    ).toEqual(['≥ 6:00/km', '≤ 7:00/km', '—']);

    const cyclingEdgeCard = projectProfileZoneRangesCard({
      output: {
        sportType: 'CYCLING',
        focusMetric: 'pace',
        pace: {
          configured: true,
          benchmark: 'CUSTOM',
          zones: [
            { order: 1, name: 'Z1', min: 0.12, max: 0 },
            { order: 2, name: 'Z2', min: 0, max: 0.15 },
            { order: 3, name: 'Z3', min: 0, max: 0 },
          ],
        },
        heartRate: { configured: false, zones: [] },
        power: { configured: false, zones: [] },
      },
      lang: 'en',
      observedAt: '2026-12-18T00:00:00Z',
      unitSystem: 'metric',
    });
    expect(
      (
        cyclingEdgeCard?.body as { segments: Array<{ rangeLabel: string }> }
      ).segments.map((s) => s.rangeLabel),
    ).toEqual(['≤ 30.0 km/h', '≥ 24.0 km/h', '—']);
  });
});
