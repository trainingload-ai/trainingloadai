import { describe, expect, it, jest } from '@jest/globals';
import { SportType } from '@prisma/client';
import {
  explorationDisplayUnit,
  formatExplorationValue,
} from '@shared/training-chart-model';
import { isTrainingVisualizationV2 } from '@shared/training-exploration';
import { TrainingInsightQueryService } from '@/training-insights/training-insight-query.service';
import { CoachToolsService } from '../coach-tools.service';
import {
  queryTrainingExploration,
  summarizeExploration,
} from '../training-exploration';
import { validateAiToolInput, type AiToolContext } from '../tool.types';
import { trainingAggregateTool } from '../tools/trainingAggregate.tool';
import { bestsSummaryTool } from '../tools/bestsSummary.tool';
import { zonesProfileTool } from '../tools/zonesProfile.tool';
import { profileCurrentTool } from '../tools/profileCurrent.tool';
import { compareBlocksTool } from '../tools/compareBlocks.tool';
import { strengthSummaryTool } from '../tools/strengthSummary.tool';

describe('Wave B determinism & formatting fixes (D-P1-8, 10, 16, 17 & D-P2-1)', () => {
  describe('D-P1-10: training-exploration SWIM / IMPERIAL / 25 YARD / 25 METER unit accuracy', () => {
    it('formats SWIM activity relationship pace in /100yd for METRIC + 25 YARD pool and /100m for IMPERIAL + 25 METER pool', async () => {
      const swimRow = {
        hashId: 'swim-1',
        activityName: 'Pool Swim',
        startTime: new Date('2026-12-10T08:00:00.000Z'),
        timezone: 'UTC',
        sportType: SportType.SWIM,
        timerTime: 1800,
        distance: 1500,
        avgSpeed: 1.0, // 100 s/100m = 1:40/100m, 91.44 s/100yd = 1:31/100yd
        avgHeartRate: 145,
        avgPower: null,
        avgCadence: null,
      };

      const ctxMetricYard = {
        session: { user: { id: 'swimmer-yard' } },
        currentTurnCalendar: { timezone: 'UTC' },
        lang: 'en',
        activities: { findMany: jest.fn(async () => [swimRow]) },
        userService: {
          getUnitSystem: jest.fn(async () => 'METRIC'),
          getDefaultSwimPool: jest.fn(async () => ({
            poolLength: 25,
            poolLengthUnit: 'YARD',
            isCustomConfigured: true,
          })),
        },
      } as unknown as AiToolContext;

      const yardViz = await queryTrainingExploration(ctxMetricYard, {
        source: 'RELATIONSHIP',
        from: '2026-12-01',
        to: '2026-12-15',
        measures: ['HEART_RATE', 'PACE'],
        sportTypes: ['SWIM'],
      });
      expect(isTrainingVisualizationV2(yardViz)).toBe(true);
      expect(yardViz.panels[0].y).toMatchObject({
        unit: 's/100yd',
        reverse: true,
      });
      expect(yardViz.panels[0].series[0].points[0].y).toBeCloseTo(91.44, 2);
      expect(formatExplorationValue(91.44, yardViz.panels[0].y)).toBe('1:31');
      expect(explorationDisplayUnit(yardViz.panels[0].y)).toBe('min/100yd');

      const yardSummary = summarizeExploration(yardViz);
      expect(yardSummary.panels[0].series[0].plottedRange).toMatchObject({
        displayMinPace: '1:31/100yd',
        displayMaxPace: '1:31/100yd',
      });

      const ctxImperialMeter = {
        ...ctxMetricYard,
        userService: {
          getUnitSystem: jest.fn(async () => 'IMPERIAL'),
          getDefaultSwimPool: jest.fn(async () => ({
            poolLength: 25,
            poolLengthUnit: 'METER',
            isCustomConfigured: true,
          })),
        },
      } as unknown as AiToolContext;

      const meterViz = await queryTrainingExploration(ctxImperialMeter, {
        source: 'RELATIONSHIP',
        from: '2026-12-01',
        to: '2026-12-15',
        measures: ['HEART_RATE', 'PACE'],
        sportTypes: ['SWIM'],
      });
      expect(isTrainingVisualizationV2(meterViz)).toBe(true);
      expect(meterViz.panels[0].y).toMatchObject({
        unit: 's/100m',
        reverse: true,
      });
      expect(meterViz.panels[0].series[0].points[0].y).toBeCloseTo(100, 2);
      expect(explorationDisplayUnit(meterViz.panels[0].y)).toBe('min/100m');
    });

    it('converts RUN activity relationship PACE/SPEED/DISTANCE to s/mi, mph, mi for IMPERIAL accounts', async () => {
      const runRow = {
        hashId: 'run-imp-1',
        activityName: 'Tempo Run',
        startTime: new Date('2026-12-10T08:00:00.000Z'),
        timezone: 'UTC',
        sportType: SportType.RUN,
        timerTime: 2400,
        distance: 8046.72, // 5.0 miles
        avgSpeed: 3.3528, // ~7.5 mph, ~8:00/mi
        avgHeartRate: 160,
        avgPower: null,
        avgCadence: 176,
      };
      const ctx = {
        session: { user: { id: 'runner-imp' } },
        currentTurnCalendar: { timezone: 'UTC' },
        lang: 'en',
        activities: { findMany: jest.fn(async () => [runRow]) },
        userService: {
          getUnitSystem: jest.fn(async () => 'IMPERIAL'),
        },
      } as unknown as AiToolContext;

      const paceViz = await queryTrainingExploration(ctx, {
        source: 'RELATIONSHIP',
        from: '2026-12-01',
        to: '2026-12-15',
        measures: ['DISTANCE_KM', 'PACE'],
        sportTypes: ['RUN'],
      });
      expect(isTrainingVisualizationV2(paceViz)).toBe(true);
      expect(paceViz.panels[0].x.unit).toBe('mi');
      expect(paceViz.panels[0].y).toMatchObject({
        unit: 's/mi',
        reverse: true,
      });
      expect(paceViz.panels[0].series[0].points[0].x).toBeCloseTo(5.0, 2);
      expect(paceViz.panels[0].series[0].points[0].y).toBeCloseTo(480, 0);

      const speedViz = await queryTrainingExploration(ctx, {
        source: 'RELATIONSHIP',
        from: '2026-12-01',
        to: '2026-12-15',
        measures: ['HEART_RATE', 'SPEED'],
        sportTypes: ['RUN'],
      });
      expect(isTrainingVisualizationV2(speedViz)).toBe(true);
      expect(speedViz.panels[0].y.unit).toBe('mph');
      expect(speedViz.panels[0].series[0].points[0].y).toBeCloseTo(7.5, 1);
    });

    it('converts SWIM METRIC_HISTORY TP relationship values from s/km to s/100m or s/100yd', async () => {
      const ctx = {
        session: { user: { id: 'swimmer-hist' } },
        currentTurnCalendar: { timezone: 'UTC' },
        lang: 'en',
        coachTools: {
          trainingAggregate: jest.fn(async () => ({
            query: { metricSource: 'MANUAL' },
            rows: [{ label: '2026-12-10', values: { TP: 1000, LTHR: 165 } }],
            truncated: false,
            coverage: { TP: 1, LTHR: 1 },
          })),
        },
        userService: {
          getUnitSystem: jest.fn(async () => 'METRIC'),
          getDefaultSwimPool: jest.fn(async () => ({
            poolLength: 25,
            poolLengthUnit: 'YARD',
            isCustomConfigured: true,
          })),
        },
      } as unknown as AiToolContext;

      const viz = await queryTrainingExploration(ctx, {
        source: 'RELATIONSHIP',
        relationshipBasis: 'METRIC_HISTORY',
        from: '2026-12-01',
        to: '2026-12-15',
        measures: ['LTHR', 'TP'],
        sportTypes: ['SWIM'],
      });
      expect(isTrainingVisualizationV2(viz)).toBe(true);
      expect(viz.panels[0].y).toMatchObject({ unit: 's/100yd', reverse: true });
      expect(viz.panels[0].series[0].points[0].y).toBeCloseTo(91.44, 2);
    });
  });

  describe('D-P1-8 & D-P1-17: athlete timezone, RUN sport filter, imperial mismatch caution, same-elapsed-days week delta', () => {
    it('compares mid-week currentLoad against same elapsed days of previous week in both TrainingInsightQueryService and CoachToolsService', async () => {
      // 2026-12-09 is Wednesday (3 elapsed days: Mon Dec 7, Tue Dec 8, Wed Dec 9).
      // Previous week Mon-Wed (Nov 30 - Dec 2) = 30+30+30 = 90; Thu-Sun (Dec 3-6) = 200 (full prev week = 290).
      const pmcRows = [
        { date: new Date('2026-11-30T00:00:00.000Z'), dailyValue: 30 },
        { date: new Date('2026-12-01T00:00:00.000Z'), dailyValue: 30 },
        { date: new Date('2026-12-02T00:00:00.000Z'), dailyValue: 30 },
        { date: new Date('2026-12-05T00:00:00.000Z'), dailyValue: 100 },
        { date: new Date('2026-12-06T00:00:00.000Z'), dailyValue: 100 },
        { date: new Date('2026-12-07T00:00:00.000Z'), dailyValue: 40 },
        { date: new Date('2026-12-08T00:00:00.000Z'), dailyValue: 30 },
        { date: new Date('2026-12-09T00:00:00.000Z'), dailyValue: 20 },
      ];

      const insightService = new TrainingInsightQueryService(
        { listRange: jest.fn(async () => pmcRows) } as never,
        { getRecentActivitiesForAi: jest.fn(async () => []) } as never,
        { listWorkoutsForMcp: jest.fn(async () => []) } as never,
        {
          getPreferredCalendarWeekStart: jest.fn(async () => 'monday'),
          bodyMetrics: () => ({
            findFirst: jest.fn(async () => ({ value: 'UTC' })),
          }),
        } as never,
      );
      const snapshot = await insightService.getSnapshot({
        userId: 'u-1',
        asOf: '2026-12-09',
        calendarWeekStart: 'monday',
      });
      expect(snapshot.week).toMatchObject({
        currentLoad: 90,
        previousLoad: 90,
        previousFullWeekLoad: 290,
        elapsedDays: 3,
        comparisonWindow: 'SAME_ELAPSED_DAYS',
        delta: 0,
        deltaPct: 0,
      });

      const coachTools = new CoachToolsService(
        {} as never,
        { getRecentActivitiesForAi: jest.fn(async () => []) } as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
      const fallback = await coachTools.trainingReadiness(
        {
          session: { user: { id: 'u-1' } },
          calendarWeekStart: 'monday',
          currentTurnCalendar: { date: '2026-12-09', timezone: 'UTC' },
          pmc: { listRange: jest.fn(async () => pmcRows) },
        } as never,
        { asOf: '2026-12-09' },
      );
      expect(fallback.week).toMatchObject({
        currentLoad: 90,
        previousLoad: 90,
        previousFullWeekLoad: 290,
        elapsedDays: 3,
        comparisonWindow: 'SAME_ELAPSED_DAYS',
        delta: 0,
      });
    });

    it('excludes WALKING/HIKING via buildAiSportTypePrismaFilter and formats mismatch caution in /mi for IMPERIAL in workoutIntensityStrategy', async () => {
      const findMany = jest.fn(async () => []);
      const service = new CoachToolsService(
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
      const ctx = {
        session: { user: { id: 'runner-imp-1' } },
        i18n: { t: (k: string) => k },
        currentTurnStartedAt: new Date('2027-01-02T03:00:00.000Z'),
        currentTurnCalendar: {
          date: '2027-01-01',
          timezone: 'America/Los_Angeles',
        },
        activities: { findMany },
        userService: {
          getPreferredTimezone: jest.fn(async () => 'America/Los_Angeles'),
          getUnitSystem: jest.fn(async () => 'IMPERIAL'),
          getDefaultSwimPool: jest.fn(async () => ({
            poolLength: 25,
            poolLengthUnit: 'YARD',
            isCustomConfigured: false,
          })),
          getComposedUserProfile: jest.fn(async () => ({
            timezone: 'America/Los_Angeles',
            vo2max: 65,
            tp: 1000 / 375, // 6:15/km (~10:03/mi) vs VO2max 65 T-pace (~3:24/km)
            paceZoneModel: 'DANIELS',
          })),
          getPaceZoneSettingResolved: jest.fn(async () => ({
            benchmark: 'VO2MAX',
            model: 'DANIELS',
            zones: [
              { order: 1, name: 'Z1', min: 0.22, max: 0.27 },
              { order: 2, name: 'Z2', min: 0.2, max: 0.22 },
            ],
          })),
          getHeartRateZoneSetting: jest.fn(async () => ({ zones: [] })),
          getPowerZoneSettingResolved: jest.fn(async () => ({ zones: [] })),
          getFitnessMetricPairs: jest.fn(async () => ({
            effective: {},
            effectiveDetails: {},
            manual: {},
            estimated: {},
            automatic: {},
          })),
          listAutoUpdateConfigs: jest.fn(async () => []),
          isAutoUpdateMetricSupported: jest.fn(() => true),
        },
      } as unknown as AiToolContext;

      const out = await service.workoutIntensityStrategy(ctx, {
        sportType: 'RUN',
      });
      // Verify Prisma where excludes WALKING / INDOOR_WALKING / HIKING
      expect(JSON.stringify(findMany.mock.calls[0]?.[0])).toContain(
        '"notIn":["WALKING","INDOOR_WALKING","HIKING"]',
      );
      // Verify imperial caution uses /mi rather than hardcoded /km
      const mismatchCaution = out.recommendation.notesGuidance.find((c) =>
        c.includes('BENCHMARK_MISMATCH'),
      );
      expect(mismatchCaution).toBeDefined();
      expect(mismatchCaution).toContain('/mi');
      expect(mismatchCaution).not.toContain('/km');
    });

    it('R1 P2-2: parses metricHistory (parseHistoryRange) and pmcRange date boundaries in UTC without host-timezone drift', async () => {
      const findManyMetrics = jest.fn(async () => []);
      const listRangePmc = jest.fn(async () => []);
      const service = new CoachToolsService(
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
      const ctx = {
        session: { user: { id: 'tz-boundary-1' } },
        i18n: { t: (k: string) => k },
        currentTurnCalendar: {
          date: '2026-12-15',
          timezone: 'America/Los_Angeles',
        },
        users: {
          fitnessMetrics: () => ({ findMany: findManyMetrics }),
        },
        pmc: { listRange: listRangePmc },
        userService: {
          getUnitSystem: jest.fn(async () => 'METRIC'),
          getPreferredTimezone: jest.fn(async () => 'America/Los_Angeles'),
        },
      } as unknown as AiToolContext;

      await service.metricHistory(ctx, {
        metric: 'ftp',
        source: 'manual',
        sportType: 'CYCLING',
        from: '2026-12-01',
        to: '2026-12-15',
      });
      expect(findManyMetrics).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            recordedAt: {
              gte: new Date('2026-12-01T00:00:00.000Z'),
              lte: new Date('2026-12-15T23:59:59.999Z'),
            },
          }),
        }),
      );

      await service.pmcRange(ctx, {
        from: '2026-12-01',
        to: '2026-12-15',
      });
      expect(listRangePmc).toHaveBeenCalledWith(
        'tz-boundary-1',
        new Date('2026-12-01T00:00:00.000Z'),
        new Date('2026-12-15T23:59:59.999Z'),
        { orderBy: 'asc' },
      );
    });
  });

  describe('D-P1-16: training.aggregate preserves STRENGTH / STRETCHING / WALKING sport filters', () => {
    it('passes STRENGTH filter into Prisma query instead of dropping it to all-sports', async () => {
      const findMany = jest.fn(async () => []);
      const service = new CoachToolsService(
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
      const ctx = {
        session: { user: { id: 'lifter-1' } },
        i18n: { t: (k: string) => k },
        currentTurnCalendar: { date: '2026-12-20', timezone: 'UTC' },
        activities: { findMany },
        userService: { getPreferredTimezone: jest.fn(async () => 'UTC') },
      } as unknown as AiToolContext;

      const query = {
        source: 'ACTIVITIES' as const,
        from: '2026-12-01',
        to: '2026-12-20',
        groupBy: 'WEEK' as const,
        measures: ['ACTIVITY_COUNT', 'DURATION_MIN'] as const,
        sportTypes: ['STRENGTH'],
      };
      await expect(
        validateAiToolInput(trainingAggregateTool, ctx, query as never),
      ).resolves.toEqual({ ok: true });

      const result = await service.trainingAggregate(ctx, query as never);
      expect(result.query.sportTypes).toEqual(['STRENGTH']);
      expect(JSON.stringify(findMany.mock.calls[0]?.[0])).toContain(
        '"sportType":"STRENGTH"',
      );
    });

    it('rejects unsupported sport filter strings deterministically instead of dropping them', async () => {
      const service = new CoachToolsService(
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
      const ctx = {
        session: { user: { id: 'u-1' } },
        i18n: { t: (k: string) => k },
        currentTurnCalendar: { date: '2026-12-20', timezone: 'UTC' },
        activities: { findMany: jest.fn(async () => []) },
        userService: { getPreferredTimezone: jest.fn(async () => 'UTC') },
      } as unknown as AiToolContext;

      await expect(
        service.trainingAggregate(ctx, {
          source: 'ACTIVITIES',
          from: '2026-12-01',
          to: '2026-12-20',
          groupBy: 'DAY',
          measures: ['ACTIVITY_COUNT'],
          sportTypes: ['QUIDDITCH'],
        }),
      ).rejects.toThrow(/Unsupported sport/i);
    });
  });

  describe('D-P2-1: deterministic formatted fields (displayTime, displayPace, durationMin, totalLoadPct, displayVolume)', () => {
    it('adds displayTime to bests.summary while preserving numeric timeSec and paceSec', async () => {
      const out = await bestsSummaryTool.summarizeForModel!({
        ctx: {
          currentTurnCalendar: { timezone: 'UTC', date: '2026-12-20' },
        } as never,
        input: { sportType: 'RUN' },
        output: {
          sportType: 'RUN',
          mode: 'distance',
          unitSystem: 'METRIC',
          range: {},
          itemCount: 1,
          items: [
            {
              key: '10000',
              paceSec: 275,
              timeSec: 2750,
              paceBaseM: 1000,
              topResults: [{ paceSec: 275, timeSec: 2750, paceBaseM: 1000 }],
            },
          ],
        },
      });
      expect(out).toMatchObject({
        items: [
          expect.objectContaining({
            timeSec: 2750,
            displayTime: '45:50',
            displayPace: '4:35/km',
            topResults: [
              expect.objectContaining({
                timeSec: 2750,
                displayTime: '45:50',
                displayPace: '4:35/km',
              }),
            ],
          }),
        ],
      });
    });

    it('adds tpDisplayPace/csDisplayPace to profile.zones and aerobicThresholdDisplayPace (zero VDOT) to profile.current', async () => {
      const zpSummary = await zonesProfileTool.summarizeForModel!({
        ctx: {} as never,
        input: { sportType: 'RUN' },
        output: {
          kind: 'profile_zones',
          sportType: 'RUN',
          unitSystem: 'METRIC',
          tp: 3.571429,
          cs: 3.703704,
        },
      });
      expect(zpSummary).toMatchObject({
        tp: 3.571429,
        tpDisplayPace: '4:40/km',
        cs: 3.703704,
        csDisplayPace: '4:30/km',
      });

      const pcSummary = await profileCurrentTool.summarizeForModel!({
        ctx: {} as never,
        input: { sportType: 'RUN' },
        output: {
          sportType: 'RUN',
          timezone: 'UTC',
          unitSystem: 'IMPERIAL',
          demographics: { age: 30, gender: 'M' },
          body: { heightCm: 175, weightKg: 68 },
          zones: {
            heartRateModel: 'MHR',
            paceModel: 'FRIEL',
            powerModel: 'FRIEL',
          },
          zoneAvailability: {
            hasHeartRateZones: true,
            hasPaceZones: true,
            hasPowerZones: false,
          },
          zoneStatus: {
            heartRate: { configured: true, source: 'derived', zoneCount: 5 },
            pace: { configured: true, source: 'derived', zoneCount: 5 },
            power: { configured: false, source: 'none', zoneCount: 0 },
          },
          loadSources: ['PACE'],
          altitude: { model: null, threshold: null },
          runSpecific: {
            aerobicThresholdPaceSec: 300,
            defaultVdotSource: 'FACTOR',
            vo2maxCorrectionFactor: 1,
          },
          defaultSwimPool: {
            poolLength: 25,
            poolLengthUnit: 'YARD',
            isCustomConfigured: false,
          },
        },
      });
      expect(pcSummary).toMatchObject({
        runSpecific: expect.objectContaining({
          aerobicThresholdPaceSec: 300,
          aerobicThresholdDisplayPace: '8:03/mi',
          defaultFitnessIndexSource: 'FACTOR',
        }),
      });
      expect(JSON.stringify(pcSummary)).not.toMatch(/vdot/i);
    });

    it('adds displayPace to metric.history summary for TP/CS (including SWIM 25 YARD pool)', async () => {
      const service = new CoachToolsService(
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
      const ctx = {
        session: { user: { id: 'swimmer-hist-2' } },
        i18n: { t: (k: string) => k },
        currentTurnCalendar: {
          date: '2026-12-20',
          timezone: 'America/New_York',
        },
        users: {
          fitnessMetrics: () => ({
            findMany: jest.fn(async () => [
              {
                id: 'm2',
                recordedAt: new Date('2026-12-15T01:00:00.000Z'), // Dec 14 local NY
                value: 1.0,
              },
              {
                id: 'm1',
                recordedAt: new Date('2026-12-01T00:00:00.000Z'), // UTC midnight -> Dec 1
                value: 0.9,
              },
            ]),
          }),
        },
        userService: {
          getUnitSystem: jest.fn(async () => 'METRIC'),
          getDefaultSwimPool: jest.fn(async () => ({
            poolLength: 25,
            poolLengthUnit: 'YARD',
            isCustomConfigured: true,
          })),
        },
      } as unknown as AiToolContext;

      const hist = await service.metricHistory(ctx, {
        metric: 'cs',
        source: 'manual',
        sportType: 'SWIM',
      });
      expect(hist.points[0].date).toBe('2026-12-01');
      expect(hist.points[1].date).toBe('2026-12-14');
      expect(hist.summary).toMatchObject({
        start: expect.objectContaining({ displayPace: '1:42/100yd' }),
        latest: expect.objectContaining({ displayPace: '1:31/100yd' }),
        minDisplayPace: '1:42/100yd',
        maxDisplayPace: '1:31/100yd',
      });
    });

    it('adds durationMin, displayTime, and totalLoadPct to compare.blocks and imperial displayVolume to strength.summary', async () => {
      const cbSummary = await compareBlocksTool.summarizeForModel!({
        ctx: {} as never,
        input: {
          periodA: { from: '2026-12-08', to: '2026-12-14' },
          periodB: { from: '2026-12-01', to: '2026-12-07' },
        },
        output: {
          periodA: {
            from: '2026-12-08',
            to: '2026-12-14',
            days: 7,
            totalLoad: 360,
            activeDays: 5,
          },
          periodB: {
            from: '2026-12-01',
            to: '2026-12-07',
            days: 7,
            totalLoad: 300,
            activeDays: 4,
          },
          delta: { totalLoad: 60, activeDays: 1, avgDailyLoad: 8.6 },
          zones: {
            periodA: [
              {
                zoneType: 'HEART_RATE',
                totals: [{ name: 'Z2', duration_s: 5400, percent: 75 }],
              },
            ],
            periodB: [],
          },
        },
      });
      expect(cbSummary).toMatchObject({
        delta: expect.objectContaining({ totalLoad: 60, totalLoadPct: 20 }),
        zones: {
          periodA: [
            {
              zoneType: 'HEART_RATE',
              totals: [
                expect.objectContaining({
                  duration_s: 5400,
                  durationMin: 90,
                  displayTime: '1:30:00',
                }),
              ],
            },
          ],
        },
      });

      const strengthSummary = await strengthSummaryTool.summarizeForModel!({
        ctx: {} as never,
        input: { presentCard: false },
        output: {
          kind: 'strength_summary',
          metric: 'totalVolumeKg',
          unitSystem: 'IMPERIAL',
          from: '2026-12-01',
          to: '2026-12-14',
          days: 14,
          current: {
            sessions: 4,
            totalSets: 40,
            warmupSets: 8,
            workingSets: 30,
            failureSets: 2,
            totalReps: 320,
            totalVolumeKg: 10_000,
            durationSeconds: 7200,
          },
          previous: {
            sessions: 3,
            totalSets: 30,
            warmupSets: 6,
            workingSets: 24,
            failureSets: 0,
            totalReps: 240,
            totalVolumeKg: 8_000,
            durationSeconds: 5400,
          },
          daily: [],
        },
      });
      expect(strengthSummary).toMatchObject({
        unitSystem: 'IMPERIAL',
        current: expect.objectContaining({
          totalVolumeKg: 10_000,
          totalVolumeLb: 22_046,
          displayVolume: '22046 lb',
          durationMin: 120,
          displayTime: '2:00:00',
        }),
      });
    });
  });

  describe('PR R1 P1-7, P1-8 & P2-4, P2-5, P2-6 regressions', () => {
    it('P1-7: mixed RUN + SWIM RELATIONSHIP keeps point pace values aligned with shared axis unit (no 10x/17.6x mismatch)', async () => {
      const ctx = {
        session: { user: { id: 'tri-1' } },
        currentTurnCalendar: { timezone: 'UTC' },
        lang: 'en',
        activities: {
          findMany: jest.fn(async () => [
            {
              hashId: 'run-1',
              activityName: 'Easy Run',
              startTime: new Date('2026-12-10T08:00:00.000Z'),
              timezone: 'UTC',
              sportType: SportType.RUN,
              sportDefinitionCode: 'ROAD_RUNNING',
              timerTime: 1800,
              distance: 6000,
              avgSpeed: 1000 / 300, // 5:00/km = 300 s/km
              avgHeartRate: 145,
              avgPower: null,
              avgCadence: null,
            },
            {
              hashId: 'swim-1',
              activityName: 'Pool Swim',
              startTime: new Date('2026-12-11T08:00:00.000Z'),
              timezone: 'UTC',
              sportType: SportType.SWIM,
              sportDefinitionCode: 'POOL_SWIMMING',
              timerTime: 1800,
              distance: 1800,
              avgSpeed: 1.0, // 1:40/100m = 1000 s/km = 16:40/km on shared s/km axis
              avgHeartRate: 135,
              avgPower: null,
              avgCadence: null,
            },
          ]),
        },
        userService: {
          getUnitSystem: jest.fn(async () => 'METRIC'),
          getDefaultSwimPool: jest.fn(async () => ({
            poolLength: 25,
            poolLengthUnit: 'METER',
            isCustomConfigured: true,
          })),
        },
      } as unknown as AiToolContext;

      const viz = await queryTrainingExploration(ctx, {
        source: 'RELATIONSHIP',
        from: '2026-12-01',
        to: '2026-12-15',
        measures: ['HEART_RATE', 'PACE'],
        sportTypes: ['RUN', 'SWIM'],
      });
      expect(viz.panels[0].y.unit).toBe('s/km');
      const swimSeries = viz.panels[0].series.find((s) => s.id === 'SWIM');
      expect(swimSeries?.points[0].y).toBeCloseTo(1000, 1);

      const summary = summarizeExploration(viz);
      const swimSummary = summary.panels[0].series.find(
        (s) => s.label === 'SWIM',
      );
      expect(swimSummary?.plottedRange?.displayMinPace).toBe('16:40/km');
    });

    it('P1-8: ZONE_DISTRIBUTION never passes WALKING/HIKING strings to Prisma userZoneSetting, and RELATIONSHIP classifies WALKING/HIKING series accurately', async () => {
      const zoneSettingFindMany = jest.fn(
        async (args?: { where?: { sportType?: unknown } }) => {
          const sportFilter = args?.where?.sportType;
          const serialized = JSON.stringify(sportFilter ?? '');
          if (serialized.includes('WALKING') || serialized.includes('HIKING')) {
            throw new Error(`Invalid Prisma SportType enum: ${serialized}`);
          }
          return [];
        },
      );
      const findMany = jest.fn(async () => [
        {
          hashId: 'walk-1',
          activityName: 'Morning Walk',
          startTime: new Date('2026-12-10T08:00:00.000Z'),
          timezone: 'UTC',
          sportType: SportType.RUN,
          sportDefinitionCode: 'WALKING',
          timerTime: 2400,
          distance: 3200,
          avgSpeed: 1.33,
          avgHeartRate: 105,
          avgPower: null,
          avgCadence: null,
          activityZones: [
            { order: 1, name: 'Z1', duration: 2400, min: 90, max: 120 },
          ],
        },
        {
          hashId: 'hike-1',
          activityName: 'Trail Hike',
          startTime: new Date('2026-12-11T08:00:00.000Z'),
          timezone: 'UTC',
          sportType: SportType.RUN,
          sportDefinitionCode: 'HIKING',
          timerTime: 3600,
          distance: 4500,
          avgSpeed: 1.25,
          avgHeartRate: 118,
          avgPower: null,
          avgCadence: null,
          activityZones: [
            { order: 1, name: 'Z1', duration: 3600, min: 90, max: 120 },
          ],
        },
      ]);

      const ctx = {
        session: { user: { id: 'walker-1' } },
        currentTurnCalendar: { timezone: 'UTC' },
        lang: 'en',
        activities: { findMany },
        prisma: {
          userZoneSetting: { findMany: zoneSettingFindMany },
          userProfile: { findUnique: jest.fn(async () => null) },
          userFitnessMetric: { findMany: jest.fn(async () => []) },
          userSetting: { findMany: jest.fn(async () => []) },
        },
        userService: {
          getUnitSystem: jest.fn(async () => 'METRIC'),
        },
      } as unknown as AiToolContext;

      const zoneViz = await queryTrainingExploration(ctx, {
        source: 'ZONE_DISTRIBUTION',
        from: '2026-12-01',
        to: '2026-12-15',
        zoneType: 'HEART_RATE',
        sportTypes: ['WALKING', 'HIKING'],
      });
      expect(zoneViz.panels.length).toBeGreaterThan(0);

      const relViz = await queryTrainingExploration(ctx, {
        source: 'RELATIONSHIP',
        from: '2026-12-01',
        to: '2026-12-15',
        measures: ['HEART_RATE', 'DURATION_MIN'],
        sportTypes: ['WALKING', 'HIKING'],
      });
      const lastFindManyArg = findMany.mock.calls.at(-1)?.[0] as {
        select?: Record<string, unknown>;
      };
      expect(lastFindManyArg?.select?.sportDefinitionCode).toBe(true);
      const seriesLabels = relViz.panels[0].series.map((s) => s.label).sort();
      expect(seriesLabels).toEqual(['HIKING', 'WALKING']);
    });

    it('P2-4: metricCompare passes swimPoolLengthUnit for SWIM METRIC + 25 YARD pool', async () => {
      const service = new CoachToolsService(
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
      const ctx = {
        session: { user: { id: 'swimmer-cmp-1' } },
        i18n: { t: (k: string) => k },
        currentTurnCalendar: { date: '2026-12-20', timezone: 'UTC' },
        userService: {
          isAutoUpdateMetricSupported: jest.fn(() => false),
          getUserFitnessMetric: jest.fn(async (_u, _t, _d, _s, source) =>
            source === 'MANUAL'
              ? { value: 1.0, recordedAt: new Date('2026-12-10T00:00:00.000Z') }
              : null,
          ),
          getEffectiveUserFitnessMetric: jest.fn(async () => ({
            value: 1.0,
            source: 'MANUAL',
            recordedAt: new Date('2026-12-10T00:00:00.000Z'),
          })),
          getUnitSystem: jest.fn(async () => 'METRIC'),
          getDefaultSwimPool: jest.fn(async () => ({
            poolLength: 25,
            poolLengthUnit: 'YARD',
            isCustomConfigured: true,
          })),
        },
      } as unknown as AiToolContext;

      const cmp = await service.metricCompare(ctx, {
        metric: 'cs',
        sportType: 'SWIM',
      });
      expect(cmp.displayPace).toBe('1:31/100yd');
      expect(cmp.manualCurrent?.displayPace).toBe('1:31/100yd');
    });

    it('P2-5: trainingAggregate normalizes sportType aliases before assertTrainingAnalysisQuery and rejects invalid sports', async () => {
      const findMany = jest.fn(async () => []);
      const service = new CoachToolsService(
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
      const ctx = {
        session: { user: { id: 'alias-1' } },
        i18n: { t: (k: string) => k },
        currentTurnCalendar: { date: '2026-12-20', timezone: 'UTC' },
        activities: { findMany },
        userService: { getPreferredTimezone: jest.fn(async () => 'UTC') },
      } as unknown as AiToolContext;

      const res = await service.trainingAggregate(ctx, {
        source: 'ACTIVITIES',
        from: '2026-12-01',
        to: '2026-12-20',
        groupBy: 'SPORT',
        measures: ['ACTIVITY_COUNT'],
        sportTypes: [
          'STRENGTH_TRAINING',
          'WALK',
          'HIKE',
          'BIKE',
          'strength',
        ] as never,
      });
      expect(res.query.sportTypes).toEqual([
        'STRENGTH',
        'WALKING',
        'HIKING',
        'CYCLING',
      ]);

      await expect(
        service.trainingAggregate(ctx, {
          source: 'ACTIVITIES',
          from: '2026-12-01',
          to: '2026-12-20',
          groupBy: 'DAY',
          measures: ['ACTIVITY_COUNT'],
          sportTypes: ['QUIDDITCH'] as never,
        }),
      ).rejects.toThrow(/Unsupported sportType/i);
    });

    it('P2-6: compareBlocks uses UTC calendar keys for PMC and athlete-local day bounds for activity zone queries', async () => {
      const listRange = jest.fn(async () => []);
      const getActivitiesWithZonesForAi = jest.fn(async () => [
        {
          activityZones: [
            { zoneType: 'HEART_RATE', name: 'Z2', duration: 1800 },
          ],
        },
      ]);
      const service = new CoachToolsService(
        {} as never,
        { getActivitiesWithZonesForAi } as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
      const ctx = {
        session: { user: { id: 'la-athlete-1' } },
        i18n: { t: (k: string) => k },
        currentTurnCalendar: {
          date: '2026-12-20',
          timezone: 'America/Los_Angeles',
        },
        pmc: { listRange },
        userService: {
          getPreferredTimezone: jest.fn(async () => 'America/Los_Angeles'),
        },
      } as unknown as AiToolContext;

      await service.compareBlocks(ctx, {
        periodA: { from: '2026-12-08', to: '2026-12-15' },
        periodB: { from: '2026-12-01', to: '2026-12-07' },
      });

      // PMC keeps UTC calendar boundaries
      expect(listRange).toHaveBeenCalledWith(
        'la-athlete-1',
        new Date('2026-12-08T00:00:00.000Z'),
        new Date('2026-12-15T23:59:59.999Z'),
      );
      // Activities use America/Los_Angeles (UTC-8 in Dec) local day bounds so evening local runs past UTC midnight are included
      expect(getActivitiesWithZonesForAi).toHaveBeenCalledWith({
        userId: 'la-athlete-1',
        from: new Date('2026-12-08T08:00:00.000Z'),
        to: new Date('2026-12-16T07:59:59.999Z'),
      });
    });
  });
});
