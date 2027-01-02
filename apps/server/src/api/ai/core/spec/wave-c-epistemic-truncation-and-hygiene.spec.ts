import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it, jest } from '@jest/globals';
import {
  buildCompactEpistemicHeader,
  COMPACT_EPISTEMIC_MAX_CHARS,
  COMPACT_EPISTEMIC_MAX_TOKENS,
  estimateCompactHeaderTokens,
  formatCompactAnchorString,
  type CompactEpistemicHeader,
} from '../epistemic-header';
import {
  detectLowDistanceForDuration,
  detectPossibleDuplicateActivity,
  formatActivityIntensityFacts,
} from '../activity-intensity-facts';
import { ActivityIntensityEvidenceService } from '../activity-intensity-evidence.service';
import {
  COACH_ACTION_PROMISE_DELIVERY_ONLY_CORRECTION_SYSTEM_INSTRUCTION,
  detectUnbackedActionPromise,
  resolveCoachUnbackedActionPromiseFallbackCopy,
} from '../coach-visible-output-policy';
import { METRIC_INTERPRETATION_PROMPT_LINES } from '../prompt-contracts/metric-interpretation.contract';
import { trainingWeekSummaryTool } from '../tools/trainingWeekSummary.tool';
import { pmcRangeTool } from '../tools/pmcRange.tool';
import { pmcProjectionTool } from '../tools/pmcProjection.tool';
import { activityDayViewTool } from '../tools/activityDayView.tool';
import { currentTimeTool } from '../tools/currentTime.tool';
import { planExecutionContextTool } from '../tools/planExecutionContext.tool';
import { metricHistoryTool } from '../tools/metricHistory.tool';
import { metricCurrentTool } from '../tools/metricCurrent.tool';
import { metricCompareTool } from '../tools/metricCompare.tool';
import { metricForecastTool } from '../tools/metricForecast.tool';
import { trainingAggregateTool } from '../tools/trainingAggregate.tool';
import { presentTrainingVisualizationTool } from '../tools/presentTrainingVisualization.tool';
import { trainingBaselineTool } from '../tools/trainingBaseline.tool';
import { planByIdTool } from '../tools/planById.tool';
import { planRecentTool } from '../tools/planRecent.tool';
import { planActiveTool } from '../tools/planActive.tool';
import { planCalendarEditTool } from '../tools/planCalendarEdit.tool';
import { planProposalPreviewTool } from '../tools/planProposalPreview.tool';
import { bestsSummaryTool } from '../tools/bestsSummary.tool';
import { activitySearchTool } from '../tools/activitySearch.tool';
import { docsSearchTool } from '../tools/docsSearch.tool';
import { zoneRangesProfileTool } from '../tools/zoneRangesProfile.tool';
import { trainingReadinessTool } from '../tools/trainingReadiness.tool';
import { activityByHashIdTool } from '../tools/activityByHashId.tool';
import { workoutIntensityStrategyTool } from '../tools/workoutIntensityStrategy.tool';
import { fitnessCalculateTool } from '../tools/fitnessAssessment.tools';
import { memoryProposeUpdateTool } from '../tools/memoryProposeUpdate.tool';
import { trainingPlanContextTool } from '../tools/trainingPlanContext.tool';
import { AiPlanExecutionAdviceService } from '../../ai-plan-execution-advice.service';
import { createAiFallbackI18n } from '../../spec/ai-fallback-i18n.test-util';

const dummyCtx = {
  currentTurnCalendar: {
    date: '2027-01-02',
    timezone: 'Asia/Shanghai',
  },
} as never;

function assertCompactEpistemicBudget(header: unknown) {
  expect(header).toBeDefined();
  const h = header as CompactEpistemicHeader;
  const serialized = JSON.stringify({ epistemic: h });
  expect(serialized.length).toBeLessThanOrEqual(COMPACT_EPISTEMIC_MAX_CHARS);
  expect(estimateCompactHeaderTokens(h)).toBeLessThanOrEqual(
    COMPACT_EPISTEMIC_MAX_TOKENS,
  );
  expect(serialized.toLowerCase()).not.toContain('vdot');
}

describe('Wave C: Compact Epistemic Envelope (<= 65 tokens, 0 VDOT leak)', () => {
  it('builds minimal top-level header within 65 tokens and strips VDOT references', () => {
    const header = buildCompactEpistemicHeader({
      tier: 'DERIVED_FROM_ANCHOR',
      source: 'AUTO',
      basis: 'VDOT',
      confidence: 'LOW',
      anchor: formatCompactAnchorString({
        metric: 'VDOT',
        value: 52,
        unit: 'ml/kg/min',
        source: 'AUTO',
        sampleCount: 1,
        confidence: 'LOW',
      }),
      anchorDriftedTo: formatCompactAnchorString({
        metric: 'FTP',
        value: 190,
        unit: 'W',
        source: 'MANUAL',
      }),
      unitSystem: 'IMPERIAL',
      notLabComparable: true,
      truncation: { total: 120, returned: 24, truncated: true },
    });

    assertCompactEpistemicBudget(header);
    expect(header.anchor).toContain('VO2max');
    expect(header.notLabComparable).toBe(true);
    expect(header.truncation).toEqual({
      total: 120,
      returned: 24,
      truncated: true,
    });
    expect(JSON.stringify(header).toLowerCase()).not.toContain('vdot');
  });

  it('omits truncation when not truncated and keeps headers compact across core analysis tools', () => {
    const zoneSummary = zoneRangesProfileTool.summarizeForModel!({
      ctx: dummyCtx,
      input: { sportType: 'CYCLING' },
      output: {
        kind: 'profile_zone_ranges',
        sportType: 'CYCLING',
        isOverridePreview: true,
        anchors: {
          pace: null,
          heartRate: null,
          power: {
            zoneType: 'POWER',
            sportType: 'CYCLING',
            source: 'default',
            model: 'FRIEL',
            benchmark: 'FTP',
            benchmarkValue: 260,
            benchmarkUnit: 'W',
            benchmarkSource: 'WHAT_IF_OVERRIDE',
            benchmarkDisplay: '260 W',
            unit: 'W',
            levels: [],
          },
        },
        pace: { configured: false, preferredUnitSystem: 'IMPERIAL', zones: [] },
        heartRate: { configured: false, zones: [] },
        power: { configured: true, benchmark: 'FTP', zones: [] },
        priority: ['power', 'heartRate'],
        availablePriority: ['power'],
        recommendedMetric: 'power',
        unitHints: { pace: 'sec_per_meter', heartRate: 'bpm', power: 'watt' },
      } as never,
    }) as Record<string, unknown>;
    assertCompactEpistemicBudget(zoneSummary.epistemic);
    expect(zoneSummary.epistemic).toMatchObject({
      tier: 'DERIVED_FROM_ANCHOR',
      source: 'WHAT_IF_OVERRIDE',
      basis: 'FTP',
      unitSystem: 'IMPERIAL',
    });

    const forecastSummary = metricForecastTool.summarizeForModel!({
      ctx: dummyCtx,
      input: { metric: 'vo2Max' },
      output: {
        status: 'AVAILABLE',
        source: 'MODEL',
        intervalKind: 'REFERENCE',
        vdotScore: 48.5,
        note: 'Estimated VDOT trend',
        dailyForecasts: [],
      } as never,
    }) as Record<string, unknown>;
    assertCompactEpistemicBudget(forecastSummary.epistemic);
    expect(JSON.stringify(forecastSummary).toLowerCase()).not.toContain('vdot');
    expect(forecastSummary.epistemic).toMatchObject({
      tier: 'MODEL_ESTIMATE',
      basis: 'VO2_MAX',
      confidence: 'LOW',
      notLabComparable: true,
    });

    const currentSummary = metricCurrentTool.summarizeForModel!({
      ctx: dummyCtx,
      input: { sportType: 'RUN' },
      output: {
        sportType: 'RUN',
        timezone: 'Asia/Shanghai',
        asOf: '2027-01-02T00:00:00.000Z',
        selectionPolicy: {
          effectiveSources: ['MANUAL', 'AUTO'],
          precedence: 'NEWEST_RECORDED_AT',
          tieBreaker: 'MANUAL',
          estimatedBehavior: 'advisory',
        },
        items: [
          {
            metric: 'vo2Max',
            effectiveCurrent: 51,
            effectiveSource: 'AUTO',
          },
        ],
      },
    }) as Record<string, unknown>;
    assertCompactEpistemicBudget(currentSummary.epistemic);
    expect(currentSummary.epistemic).toMatchObject({
      tier: 'DERIVED_FROM_ANCHOR',
      source: 'AUTO',
      notLabComparable: true,
    });

    const compareSummary = metricCompareTool.summarizeForModel!({
      ctx: dummyCtx,
      input: { metric: 'ftp', sportType: 'CYCLING' },
      output: {
        metric: 'ftp',
        compareKey: 'ftp',
        unit: 'W',
        sportType: 'CYCLING',
        estimatedOnly: false,
        manualCurrent: { value: 250, recordedAt: '2026-12-01' },
        estimatedCurrent: { value: 265, recordedAt: '2027-01-01' },
        automaticCurrent: null,
        delta: 15,
        deltaPct: 6,
        effectiveCurrent: 250,
        effectiveSource: 'MANUAL',
        effectiveRecordedAt: '2026-12-01',
        autoUpdate: { supported: true, enabled: false, behavior: 'off' },
      },
    }) as Record<string, unknown>;
    assertCompactEpistemicBudget(compareSummary.epistemic);
    expect(compareSummary.epistemic).toMatchObject({
      tier: 'FACT_DB',
      source: 'MANUAL',
      confidence: 'HIGH',
    });

    const readinessSummary = trainingReadinessTool.summarizeForModel!({
      ctx: dummyCtx,
      input: {},
      output: {
        asOf: '2027-01-02',
        latestAvailableDate: '2027-01-01',
        sportType: 'RUN',
        recentActivities: [],
      } as never,
    }) as Record<string, unknown>;
    assertCompactEpistemicBudget(readinessSummary.epistemic);

    const byHashSummary = activityByHashIdTool.summarizeForModel!({
      ctx: dummyCtx,
      input: { hashId: 'act-1' },
      output: {
        sportType: 'CYCLING',
        start_time: '2027-01-01 07:30',
        duration_min: 60,
        user_baseline: {
          ftp: 110,
          current_account_baseline: { ftp: 190 },
        },
      } as never,
    }) as Record<string, unknown>;
    assertCompactEpistemicBudget(byHashSummary.epistemic);
    expect(byHashSummary.epistemic).toMatchObject({
      tier: 'DERIVED_FROM_ANCHOR',
      anchor: 'FTP 110 W (SNAPSHOT)',
      anchorDriftedTo: 'FTP 190 W (CURRENT)',
    });

    const strategySummary = workoutIntensityStrategyTool.summarizeForModel!({
      ctx: dummyCtx,
      input: { sportType: 'RUN' },
      output: {
        kind: 'workout_intensity_strategy',
        sportType: 'RUN',
        unitSystem: 'METRIC',
        anchorDate: '2027-01-02',
        range: { from: '2026-11-01', to: '2027-01-02' },
        recentData: {},
        thresholds: {},
        candidates: [
          {
            metric: 'pace',
            dslToken: 'pace',
            hasZones: true,
            zoneCount: 5,
            benchmark: 'TP',
            hasFixedAnchor: true,
            fixedAnchorSource: 'MANUAL',
            recentCoverage: {},
            expressionOptions: [],
            reliabilityScore: 95,
            recommendationHint: 'ok',
            exampleZoneTargets: [],
            cautions: [],
          },
        ],
        recommendation: {},
        zoneHintsByGoal: {},
        selectedZoneRanges: { metric: 'pace', zones: [] },
        decisionRubric: {},
      } as never,
    }) as Record<string, unknown>;
    assertCompactEpistemicBudget(strategySummary.epistemic);

    const calcSummary = fitnessCalculateTool.summarizeForModel!({
      ctx: dummyCtx,
      input: { calculationId: 'calc-1' },
      output: {
        metric: 'FTP',
        confidence: 'HIGH',
        estimate: 265,
      } as never,
    }) as Record<string, unknown>;
    assertCompactEpistemicBudget(calcSummary.epistemic);
  });
});

describe('Wave C: Today Suggestion ActivityIntensityFacts hardening (D-P1-5)', () => {
  it('populates anchor, source, confidence, drift, unitSystem (IMPERIAL), localTimeOfDayBucket, and relativeDayLabel in athlete timezone', () => {
    // 2027-01-01T14:30:00Z = 06:30 local in America/Los_Angeles (early_morning, yesterday vs 2027-01-02)
    const facts = formatActivityIntensityFacts({
      hashId: 'run-imp-1',
      sportType: 'RUN',
      sportDefinitionCode: 'ROAD_RUNNING',
      startTime: '2027-01-01T14:30:00.000Z',
      athleteTimezone: 'America/Los_Angeles',
      anchorLocalDate: '2027-01-02',
      unitSystem: 'IMPERIAL',
      timerTime: 3600,
      distance: 12000,
      avgSpeed: 12000 / 3600, // 5:00/km = 8:03/mi
      maxHeartRate: 168,
      lthrValue: 160,
      anchorInput: {
        lthrValue: 160,
        source: 'AUTO',
        sampleCount: 1,
        currentLthrValue: 172,
        currentLthrSource: 'MANUAL',
      },
      peaks: [
        {
          type: 'pace',
          scaleType: 'DISTANCE',
          scaleValue: 1000,
          value: 4.0, // 4:10/km = 6:42/mi
          startElapsedSec: 2400,
          endElapsedSec: 2650,
        },
      ],
      distributions: [
        {
          metric: 'PACE',
          unit: 's/m',
          q25: 0.29,
          median: 0.3,
          q75: 0.32,
        },
      ],
    });

    expect(facts).toBeDefined();
    expect(facts?.unitSystem).toBe('IMPERIAL');
    expect(facts?.avgPace).toBe('8:03/mi');
    expect(facts?.avgPacePerKm).toBeUndefined();
    expect(facts?.peaks?.pace1km?.pace).toBe('6:42/mi');
    expect(facts?.distribution?.paceMed).toBe('8:03/mi');
    expect(facts?.source).toBe('AUTO');
    expect(facts?.confidence).toBe('LOW');
    expect(facts?.anchor).toBe('LTHR 160 bpm (AUTO, n=1, LOW)');
    expect(facts?.anchorDriftedTo).toBe('LTHR 172 bpm (MANUAL)');
    expect(facts?.localTimeOfDayBucket).toBe('early_morning');
    expect(facts?.relativeDayLabel).toBe('yesterday');
    expect(facts?.possibleDuplicate).toBeUndefined();
    expect(facts?.lowDistanceForDuration).toBeUndefined();
  });

  it('flags possibleDuplicate ONLY for overlapping same-family activities and NEVER for brick workouts or same-day separate sessions', () => {
    // 1. Overlapping same-family dual-recorded runs -> MUST flag
    expect(
      detectPossibleDuplicateActivity(
        {
          hashId: 'run-a',
          sportType: 'RUN',
          startTime: '2027-01-02T07:00:00Z',
          timerTime: 2700,
        },
        [
          {
            hashId: 'run-a',
            sportType: 'RUN',
            startTime: '2027-01-02T07:00:00Z',
            timerTime: 2700,
          },
          {
            hashId: 'run-b',
            sportType: 'RUN',
            sportDefinitionCode: 'ROAD_RUNNING',
            startTime: '2027-01-02T07:02:00Z',
            timerTime: 2640,
          },
        ],
      ),
    ).toBe(true);

    // 2. Brick workout: CYCLING 07:00-08:00 immediately followed by RUN 08:00-08:30 (or slight overlap) -> MUST NOT flag
    expect(
      detectPossibleDuplicateActivity(
        {
          hashId: 'brick-ride',
          sportType: 'CYCLING',
          startTime: '2027-01-02T07:00:00Z',
          timerTime: 3600,
        },
        [
          {
            hashId: 'brick-ride',
            sportType: 'CYCLING',
            startTime: '2027-01-02T07:00:00Z',
            timerTime: 3600,
          },
          {
            hashId: 'brick-run',
            sportType: 'RUN',
            startTime: '2027-01-02T07:58:00Z',
            timerTime: 1800,
          },
        ],
      ),
    ).toBe(false);

    // 3. Same-day morning run + evening run (no overlap) -> MUST NOT flag
    expect(
      detectPossibleDuplicateActivity(
        {
          hashId: 'am-run',
          sportType: 'RUN',
          startTime: '2027-01-02T07:00:00Z',
          timerTime: 2700,
        },
        [
          {
            hashId: 'am-run',
            sportType: 'RUN',
            startTime: '2027-01-02T07:00:00Z',
            timerTime: 2700,
          },
          {
            hashId: 'pm-run',
            sportType: 'RUN',
            startTime: '2027-01-02T18:00:00Z',
            timerTime: 2700,
          },
        ],
      ),
    ).toBe(false);
  });

  it('flags lowDistanceForDuration ONLY for distance-endurance GPS/distance drops and NEVER for strength, stretching, yoga, or distance-less indoor sessions', () => {
    // 1. Long outdoor run with severely dropped distance (45m, 0.3km) -> MUST flag
    expect(
      detectLowDistanceForDuration({
        sportType: 'RUN',
        sportDefinitionCode: 'ROAD_RUNNING',
        timerTime: 2700,
        distance: 300,
      }),
    ).toBe(true);

    // 2. Outdoor run >= 20m with 0 distance -> MUST flag
    expect(
      detectLowDistanceForDuration({
        sportType: 'RUN',
        sportDefinitionCode: 'ROAD_RUNNING',
        timerTime: 1800,
        distance: 0,
      }),
    ).toBe(true);

    // 3. Strength training -> MUST NOT flag
    expect(
      detectLowDistanceForDuration({
        sportType: 'STRENGTH',
        timerTime: 3600,
        distance: 0,
      }),
    ).toBe(false);

    // 4. Stretching / Yoga -> MUST NOT flag
    expect(
      detectLowDistanceForDuration({
        sportType: 'OTHER',
        sportDefinitionCode: 'STRETCHING',
        timerTime: 1800,
        distance: 0,
      }),
    ).toBe(false);
    expect(
      detectLowDistanceForDuration({
        sportType: 'OTHER',
        sportDefinitionCode: 'YOGA',
        timerTime: 3600,
        distance: null,
      }),
    ).toBe(false);

    // 5. Distance-less indoor spin / treadmill -> MUST NOT flag
    expect(
      detectLowDistanceForDuration({
        sportType: 'CYCLING',
        sportDefinitionCode: 'INDOOR_CYCLING',
        environment: 'INDOOR',
        timerTime: 3600,
        distance: 0,
      }),
    ).toBe(false);
    expect(
      detectLowDistanceForDuration({
        sportType: 'RUN',
        sportDefinitionCode: 'TREADMILL_RUNNING',
        environment: 'INDOOR',
        timerTime: 2400,
        distance: null,
      }),
    ).toBe(false);
  });

  it('ActivityIntensityEvidenceService wires snapshot anchor drift, unit system, timezone, and duplicate checks end-to-end', async () => {
    const activities = {
      findMany: jest.fn(async () => [
        {
          id: 1,
          hashId: 'ride-1',
          activityName: 'Morning Ride',
          sportType: 'CYCLING',
          sportDefinitionCode: 'ROAD_CYCLING',
          subSport: null,
          startTime: new Date('2027-01-02T01:00:00.000Z'), // 09:00 Asia/Shanghai (morning)
          timezone: 'Asia/Shanghai',
          startLat: 31.2,
          startLng: 121.5,
          timerTime: 3600,
          elapsedTime: 3600,
          distance: 30000,
          avgSpeed: 8.33,
          maxHeartRate: 165,
          viPace: null,
          paHr: 2.1,
        },
      ]),
      zones: () => ({
        findMany: jest.fn(async () => [
          {
            activityId: 1,
            zoneType: 'POWER',
            order: 4,
            duration: 1200,
            percent: 33,
          },
        ]),
      }),
    };
    const prisma = {
      activityPeakMetric: { findMany: jest.fn(async () => []) },
      activityMetricDistribution: { findMany: jest.fn(async () => []) },
      activityCoggan: {
        findMany: jest.fn(async () => [
          { activityId: 1, intensityFactor: 0.92, variabilityIndex: 1.05 },
        ]),
      },
      activityTrainingEffect: { findMany: jest.fn(async () => []) },
      activityFitnessMetricsSnapshot: {
        findMany: jest.fn(async () => [
          {
            activityId: 1,
            ftpValue: 110,
            cpValue: null,
            maxHrValue: 185,
            lthrValue: 168,
            csValue: null,
            provenance: { FTP: { source: 'AUTO', sampleCount: 1 } },
          },
        ]),
      },
    };
    const users = {
      settings: () => ({
        findFirst: jest.fn(async () => ({ value: 'METRIC' })),
      }),
      fitnessMetrics: () => ({
        findMany: jest.fn(async () => [
          {
            type: 'FTP',
            sport: 'CYCLING',
            source: 'MANUAL',
            value: 190,
            recordedAt: new Date('2027-01-02T00:00:00.000Z'),
            createdAt: new Date('2027-01-02T00:00:00.000Z'),
          },
        ]),
      }),
    };
    const service = new ActivityIntensityEvidenceService(
      activities as never,
      prisma as never,
      users as never,
    );

    const factsMap = await service.loadFactsForActivities(
      'u1',
      [
        {
          hashId: 'ride-1',
          sportType: 'CYCLING',
          startTime: '2027-01-02T01:00:00.000Z',
          durationMinutes: 60,
        },
        {
          hashId: 'ride-dup',
          sportType: 'CYCLING',
          startTime: '2027-01-02T01:05:00.000Z',
          durationMinutes: 55,
        },
      ],
      3,
      { athleteTimezone: 'Asia/Shanghai', anchorLocalDate: '2027-01-02' },
    );

    const rideFacts = factsMap.get('ride-1');
    expect(rideFacts).toMatchObject({
      unitSystem: 'METRIC',
      anchor: 'FTP 110 W (AUTO, n=1, LOW)',
      source: 'AUTO',
      confidence: 'LOW',
      anchorDriftedTo: 'FTP 190 W (MANUAL)',
      localTimeOfDayBucket: 'morning',
      relativeDayLabel: 'today',
      possibleDuplicate: true,
    });
  });
});

describe('Wave C: Non-silent truncation across all summarizeForModel tools (D-P1-4)', () => {
  it('reports explicit truncated/totalCount/returnedCount when capped and false when under cap', async () => {
    // 1. metric.history (cap 24)
    const mkPoints = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: `p-${i}`,
        date: `2026-12-${String((i % 28) + 1).padStart(2, '0')}`,
        value: 200 + i,
      }));
    const mhOver = metricHistoryTool.summarizeForModel!({
      ctx: dummyCtx,
      input: { metric: 'ftp' },
      output: {
        metric: 'ftp',
        category: 'fitness',
        resolvedMetricType: 'FTP',
        source: 'manual',
        sportType: 'CYCLING',
        unit: 'W',
        range: { from: '2026-01-01', to: '2026-12-31' },
        truncated: false,
        summary: {} as never,
        points: mkPoints(30),
      } as never,
    }) as Record<string, unknown>;
    expect(mhOver).toMatchObject({
      truncated: true,
      hasMore: true,
      totalCount: 30,
      returnedCount: 24,
    });
    assertCompactEpistemicBudget(mhOver.epistemic);

    const mhUnder = metricHistoryTool.summarizeForModel!({
      ctx: dummyCtx,
      input: { metric: 'ftp' },
      output: {
        metric: 'ftp',
        category: 'fitness',
        resolvedMetricType: 'FTP',
        source: 'manual',
        sportType: 'CYCLING',
        unit: 'W',
        range: { from: '2026-12-01', to: '2026-12-10' },
        truncated: false,
        summary: {} as never,
        points: mkPoints(5),
      } as never,
    }) as Record<string, unknown>;
    expect(mhUnder).toMatchObject({
      truncated: false,
      hasMore: false,
      totalCount: 5,
      returnedCount: 5,
    });

    // 2. training.aggregate (cap 24)
    const taOver = trainingAggregateTool.summarizeForModel!({
      ctx: dummyCtx,
      input: { source: 'ACTIVITIES' } as never,
      output: {
        schemaVersion: 1,
        query: { source: 'ACTIVITIES' },
        timezone: 'UTC',
        summary: {},
        coverage: {},
        complete: true,
        truncated: false,
        rows: Array.from({ length: 30 }, (_, i) => ({ bucket: `b-${i}` })),
      } as never,
    }) as Record<string, unknown>;
    expect(taOver).toMatchObject({
      truncated: true,
      hasMore: true,
      totalCount: 30,
      returnedCount: 24,
    });
    assertCompactEpistemicBudget(taOver.epistemic);

    // 3. present_training_visualization (cap 24)
    const vizOver = presentTrainingVisualizationTool.summarizeForModel!({
      ctx: dummyCtx,
      input: { source: 'ACTIVITIES' } as never,
      output: {
        schemaVersion: 1,
        title: 'Weekly Distance',
        view: 'BAR',
        summary: {},
        provenance: {},
        rows: Array.from({ length: 28 }, (_, i) => ({ bucket: `w-${i}` })),
      } as never,
    }) as Record<string, unknown>;
    expect(vizOver).toMatchObject({
      truncated: true,
      hasMore: true,
      totalCount: 28,
      returnedCount: 24,
    });

    // 4. pmc.range (cap 30)
    const pmcOver = pmcRangeTool.summarizeForModel!({
      ctx: dummyCtx,
      input: { from: '2026-10-01', to: '2026-12-31' },
      output: {
        kind: 'pmc_range',
        from: '2026-10-01',
        to: '2026-12-31',
        granularity: 'day',
        resolvedGranularity: 'day',
        aggregationMethod: 'daily',
        downsampled: false,
        points: Array.from({ length: 45 }, (_, i) => ({
          date: `2026-11-${String((i % 30) + 1).padStart(2, '0')}`,
          dailyValue: i % 2 === 0 ? 50 : 0,
        })),
        summary: {
          activeDays: 20,
          restDays: 25,
          totalLoad: 1100,
          avgDailyLoad: 24.4,
        },
      },
    }) as Record<string, unknown>;
    expect(pmcOver).toMatchObject({
      truncated: true,
      hasMore: true,
      totalCount: 45,
      returnedCount: 30,
    });

    // 5. pmc.projection (cap 14)
    const projOver = pmcProjectionTool.summarizeForModel!({
      ctx: dummyCtx,
      input: {},
      output: {
        history: Array.from({ length: 20 }, (_, i) => ({ date: `d-${i}` })),
      } as never,
    }) as Record<string, unknown>;
    expect(projOver).toMatchObject({
      truncated: true,
      hasMore: true,
      totalCount: 20,
      returnedCount: 14,
      omittedHistoricalDays: 6,
    });

    // 6. training.weekSummary (cap 8)
    const weekOver = trainingWeekSummaryTool.summarizeForModel!({
      ctx: dummyCtx,
      input: {},
      output: {
        plan: null as never,
        loadField: 'dailyValue',
        anchorDate: '2027-01-02',
        week: {
          from: '2026-12-28',
          to: '2027-01-03',
          isoWeek: 53,
          isoWeekYear: 2026,
        },
        summary: {
          totalLoad: 300,
          avgDailyLoad: 42.9,
          activeDays: 4,
          restDays: 3,
          activityCount: 10,
          totalDurationMin: 400,
          totalDistanceKm: 50,
          avgSessionDurationMin: 40,
          longestSessionMin: 90,
          longestDistanceKm: 18,
          loadPerActiveDay: 75,
        },
        comparison: {} as never,
        activities: Array.from({ length: 10 }, (_, i) => ({
          hashId: `act-${i}`,
          sportType: 'RUN',
          localDate: `2026-12-${28 + (i % 5)}`,
        })),
      },
    }) as Record<string, unknown>;
    expect(weekOver).toMatchObject({
      truncated: true,
      hasMore: true,
      totalCount: 10,
      returnedCount: 8,
    });

    // 7. training.baseline (cap 2)
    const baseOver = trainingBaselineTool.summarizeForModel!({
      ctx: dummyCtx,
      input: {},
      output: {
        loadField: 'dailyValue',
        anchorDate: '2027-01-02',
        range: { from: '2026-12-01', to: '2026-12-28' },
        coverage: {},
        personalizationReadiness: 'adequate',
        averageWeek: {},
        activeWeekAverage: {},
        peakWeek: {},
        longestSession: {},
        trend: {},
        weeks: [{ w: 1 }, { w: 2 }, { w: 3 }, { w: 4 }],
      } as never,
    }) as Record<string, unknown>;
    expect(baseOver).toMatchObject({
      truncated: true,
      hasMore: true,
      totalCount: 4,
      returnedCount: 2,
    });

    // 8. activity.day_view (cap 15)
    const dayOver = activityDayViewTool.summarizeForModel!({
      ctx: dummyCtx,
      input: { date: '2027-01-02' },
      output: {
        kind: 'activity_day_view',
        date: '2027-01-02',
        items: Array.from({ length: 18 }, (_, i) => ({
          hashId: `d-${i}`,
          sportType: 'RUN',
          load: 40,
          loadSource: 'HEART_RATE',
          tss: 42,
        })),
      },
    }) as Record<string, unknown>;
    expect(dayOver).toMatchObject({
      truncated: true,
      hasMore: true,
      totalCount: 18,
      returnedCount: 15,
    });

    // 9. plan.recent & plan.active (cap 80)
    const workouts90 = Array.from({ length: 90 }, (_, i) => ({ id: `w-${i}` }));
    const prOver = planRecentTool.summarizeForModel!({
      ctx: dummyCtx,
      input: {},
      output: {
        asOf: '2027-01-02',
        plan: null,
        today: {} as never,
        tomorrow: {} as never,
        currentWeek: {} as never,
        allWorkouts: workouts90 as never,
      },
    }) as Record<string, unknown>;
    expect(prOver).toMatchObject({
      truncated: true,
      hasMore: true,
      totalCount: 90,
      returnedCount: 80,
      workoutInventory: expect.objectContaining({
        total: 90,
        returned: 80,
        truncated: true,
        hasMore: true,
      }),
    });

    const paUnder = planActiveTool.summarizeForModel!({
      ctx: dummyCtx,
      input: {},
      output: {
        asOf: '2027-01-02',
        plan: null,
        today: {} as never,
        tomorrow: {} as never,
        currentWeek: {} as never,
        allWorkouts: workouts90.slice(0, 10) as never,
      },
    }) as Record<string, unknown>;
    expect(paUnder).toMatchObject({
      truncated: false,
      hasMore: false,
      totalCount: 10,
      returnedCount: 10,
    });

    // 10. plan.by_id pendingCalendarAdjustments (cap 12)
    const byIdSummary = planByIdTool.summarizeForModel!({
      ctx: dummyCtx,
      input: { planId: 'p1' },
      output: {
        asOf: '2027-01-02',
        plan: null,
        today: {} as never,
        tomorrow: {} as never,
        currentWeek: {} as never,
        pendingCalendarAdjustments: [],
        pendingCalendarAdjustmentsMeta: {
          totalCount: 15,
          returnedCount: 12,
          truncated: true,
          hasMore: true,
        },
      },
    }) as Record<string, unknown>;
    expect(byIdSummary.truncated).toBe(true);
    expect(byIdSummary.pendingCalendarAdjustmentsMeta).toMatchObject({
      totalCount: 15,
      returnedCount: 12,
      truncated: true,
    });

    // 11. plan.calendar_edit warnings (cap 5)
    const calSummary = planCalendarEditTool.summarizeForModel!({
      ctx: dummyCtx,
      input: { action: 'EDIT' } as never,
      output: {
        id: 'd1',
        planId: 'p1',
        revision: 1,
        requestedAction: 'EDIT',
        stage: 'READY',
        edits: [],
        warnings: Array.from({ length: 7 }, (_, i) => ({
          code: `W_${i}`,
          message: `warn ${i}`,
        })),
      } as never,
    }) as Record<string, unknown>;
    expect(calSummary).toMatchObject({
      warningsTotalCount: 7,
      warningsReturnedCount: 5,
      warningsTruncated: true,
      warningsOmittedCount: 2,
    });

    // 12. plan.proposal_preview (firstTrainingDates cap 3, changedRows cap 12)
    const prevSummary = planProposalPreviewTool.summarizeForModel!({
      ctx: { ...dummyCtx, calendarScheduleOnly: true } as never,
      input: { mode: 'START', planId: 'p1' } as never,
      output: {
        previewId: 'prev-1',
        mode: 'START',
        expiresAt: '2027-01-03T00:00:00Z',
        decisionType: 'START_PLAN',
        decisionPayload: { planId: 'p1' },
        presentation: {
          startDate: '2027-01-05',
          counts: {},
          scheduleRulePeriods: [],
          relatedCalendarConflicts: [],
          warnings: [],
          rows: Array.from({ length: 15 }, (_, i) => ({
            changeKind: 'MOVED',
            name: `Workout ${i}`,
            scheduledDate: `2027-01-${String(5 + i).padStart(2, '0')}`,
          })),
        },
      } as never,
    }) as Record<string, unknown>;
    expect(prevSummary).toMatchObject({
      firstTrainingDatesTotalCount: 15,
      firstTrainingDatesTruncated: true,
      changedRowsTotalCount: 15,
      changedRowsReturnedCount: 12,
      changedRowsTruncated: true,
    });

    // 13. bests.summary, activity.search, docs.search
    const bestsOver = bestsSummaryTool.summarizeForModel!({
      ctx: dummyCtx,
      input: { sportType: 'RUN', limitPerTarget: 1 },
      output: {
        sportType: 'RUN',
        mode: 'distance',
        range: {},
        itemCount: 8,
        items: Array.from({ length: 8 }, (_, i) => ({
          key: `${i + 1}km`,
          paceSec: 270,
          paceBaseM: 1000,
          timeSec: 270 * (i + 1),
          topResults: [
            { paceSec: 270, paceBaseM: 1000, timeSec: 270, activityId: 1 },
            { paceSec: 275, paceBaseM: 1000, timeSec: 275, activityId: 2 },
          ],
        })),
      } as never,
    }) as Record<string, unknown>;
    expect(bestsOver).toMatchObject({
      truncated: true,
      totalCount: 8,
      returnedCount: 6,
    });

    const searchOver = activitySearchTool.summarizeForModel!({
      ctx: dummyCtx,
      input: { limit: 2 },
      output: {
        items: [
          { hashId: 'a1', sportType: 'RUN' },
          { hashId: 'a2', sportType: 'RUN' },
          { hashId: 'a3', sportType: 'RUN' },
        ],
      } as never,
    }) as Record<string, unknown>;
    expect(searchOver).toMatchObject({
      truncated: true,
      totalCount: 3,
      returnedCount: 2,
    });

    const docsOver = docsSearchTool.summarizeForModel!({
      ctx: dummyCtx,
      input: { query: 'pmc', topK: 1 },
      output: {
        query: 'pmc',
        locale: 'en',
        items: [
          {
            id: '1',
            title: 'A',
            description: '',
            url: '/a',
            slug: 'a',
            score: 1,
            snippet: 'abc',
          },
          {
            id: '2',
            title: 'B',
            description: '',
            url: '/b',
            slug: 'b',
            score: 0.9,
            snippet: 'def',
          },
        ],
      },
    }) as Record<string, unknown>;
    expect(docsOver).toMatchObject({
      truncated: true,
      totalCount: 2,
      returnedCount: 1,
    });

    // 14. training.plan_context compactMetricTrend (cap 8) & compactBests (cap 6)
    const planCtxOut = await trainingPlanContextTool.execute(
      {
        session: { user: { id: 'u1' } },
        currentTurnCalendar: { date: '2027-01-02', timezone: 'UTC' },
        coachTools: {
          currentTime: async () => ({
            athleteLocalToday: '2027-01-02',
            athleteTimezone: 'UTC',
            user: { date: '2027-01-02' },
            server: { date: '2027-01-02' },
          }),
          profileCurrent: async () => ({
            sportType: 'RUN',
            timezone: 'UTC',
            body: { heightCm: 175 },
          }),
          trainingBaseline: async () => ({
            sportType: 'RUN',
            anchorDate: '2027-01-02',
            personalizationReadiness: 'adequate',
            weeks: [],
          }),
          trainingWeekSummary: async () => ({ summary: {} }),
          trainingReadiness: async () => ({
            latestAvailableDate: '2027-01-02',
          }),
          pmcRange: async () => ({
            from: '2026-12-06',
            to: '2027-01-02',
            points: [],
            summary: {
              activeDays: 0,
              restDays: 28,
              totalLoad: 0,
              avgDailyLoad: 0,
            },
          }),
          metricCurrent: async () => ({ items: [] }),
          metricHistory: async () => ({
            metric: 'vo2Max',
            source: 'auto',
            sportType: 'RUN',
            unit: 'ml/kg/min',
            range: {},
            summary: {},
            points: mkPoints(12),
          }),
          bestsSummary: async () => ({
            sportType: 'RUN',
            mode: 'distance',
            range: {},
            itemCount: 9,
            items: Array.from({ length: 9 }, (_, i) => ({
              key: `${i + 1}k`,
              paceSec: 280,
              paceBaseM: 1000,
              timeSec: 1200,
            })),
          }),
          workoutIntensityStrategy: async () => ({
            sportType: 'RUN',
            unitSystem: 'METRIC',
            selectedZoneRanges: null,
          }),
        },
        prisma: {
          coachSummary: {
            findMany: async () => [],
          },
        },
        planService: { listPlans: async () => ({ plans: [] }) },
        planQuery: { findCoachPlanSnapshot: async () => null },
        coachReviews: { latestCompletedSummary: async () => null },
      } as never,
      { sportType: 'RUN' },
    );
    expect(planCtxOut.capabilities.metricTrends[0]).toMatchObject({
      totalCount: 12,
      returnedCount: 8,
      truncated: true,
      hasMore: true,
    });
    expect(planCtxOut.capabilities.recentBests).toMatchObject({
      totalCount: 9,
      returnedCount: 6,
      truncated: true,
      hasMore: true,
    });
  });
});

describe('Wave C: Zero-breaking summarizeForModel semantic cleanup (D-P1-9, D-P2-2, D-P2-4)', () => {
  it('replaces restDays with daysWithoutLoad10Plus + recordedActivityDays ONLY in summarizeForModel while keeping raw output intact', () => {
    const rawWeekOutput = {
      plan: null as never,
      loadField: 'dailyValue' as const,
      anchorDate: '2027-01-02',
      week: {
        from: '2026-12-28',
        to: '2027-01-03',
        isoWeek: 53,
        isoWeekYear: 2026,
      },
      summary: {
        totalLoad: 180,
        avgDailyLoad: 25.7,
        activeDays: 3,
        restDays: 4,
        activityCount: 5,
        totalDurationMin: 220,
        totalDistanceKm: 25,
        avgSessionDurationMin: 44,
        longestSessionMin: 60,
        longestDistanceKm: 10,
        loadPerActiveDay: 60,
      },
      comparison: {} as never,
      activities: [
        { hashId: 'a1', sportType: 'RUN', localDate: '2026-12-28' },
        { hashId: 'a2', sportType: 'STRENGTH', localDate: '2026-12-29' },
        { hashId: 'a3', sportType: 'RUN', localDate: '2026-12-30' },
        { hashId: 'a4', sportType: 'STRETCHING', localDate: '2026-12-31' },
        { hashId: 'a5', sportType: 'RUN', localDate: '2027-01-02' },
      ],
    };
    const modelWeek = trainingWeekSummaryTool.summarizeForModel!({
      ctx: dummyCtx,
      input: {},
      output: rawWeekOutput,
    }) as { summary: Record<string, unknown> };

    expect(rawWeekOutput.summary.restDays).toBe(4);
    expect(modelWeek.summary).not.toHaveProperty('restDays');
    expect(modelWeek.summary.daysWithoutLoad10Plus).toBe(4);
    expect(modelWeek.summary.recordedActivityDays).toBe(5);

    const rawPmcOutput = {
      kind: 'pmc_range' as const,
      from: '2026-12-27',
      to: '2027-01-02',
      granularity: 'day' as const,
      resolvedGranularity: 'day',
      aggregationMethod: 'daily',
      downsampled: false,
      points: [
        { date: '2026-12-27', dailyValue: 40 },
        { date: '2026-12-28', dailyValue: 5 },
        { date: '2026-12-29', dailyValue: 0 },
      ],
      summary: {
        activeDays: 1,
        restDays: 2,
        totalLoad: 45,
        avgDailyLoad: 15,
      },
    };
    const modelPmc = pmcRangeTool.summarizeForModel!({
      ctx: dummyCtx,
      input: { from: '2026-12-27', to: '2027-01-02' },
      output: rawPmcOutput,
    }) as { summary: Record<string, unknown> };

    expect(rawPmcOutput.summary.restDays).toBe(2);
    expect(modelPmc.summary).not.toHaveProperty('restDays');
    expect(modelPmc.summary.daysWithoutLoad10Plus).toBe(2);
    expect(modelPmc.summary.recordedActivityDays).toBe(2);
  });

  it('removes tss in activity.day_view summarizeForModel while keeping load + loadSource and raw output tss intact', () => {
    const rawOutput = {
      kind: 'activity_day_view' as const,
      date: '2027-01-02',
      items: [
        {
          hashId: 'a1',
          sportType: 'CYCLING',
          load: 68,
          loadSource: 'POWER',
          tss: 68,
        },
        {
          hashId: 'a2',
          sportType: 'CYCLING',
          tss: 52,
        },
      ],
    };
    const model = activityDayViewTool.summarizeForModel!({
      ctx: dummyCtx,
      input: { date: '2027-01-02' },
      output: rawOutput,
    }) as { items: Array<Record<string, unknown>> };

    expect(rawOutput.items[0].tss).toBe(68);
    expect(model.items[0]).not.toHaveProperty('tss');
    expect(model.items[0].load).toBe(68);
    expect(model.items[0].loadSource).toBe('POWER');
    expect(model.items[1]).not.toHaveProperty('tss');
    expect(model.items[1].load).toBe(52);
    expect(model.items[1].loadSource).toBe('POWER');
  });

  it('hides server.date in time.current summarizeForModel while preserving athlete localDate and raw output', () => {
    const rawTime = {
      calendarWeekStart: 'monday' as const,
      currentWeek: { from: '2026-12-28', to: '2027-01-03' },
      previousWeek: { from: '2026-12-21', to: '2026-12-27' },
      nextWeek: { from: '2027-01-04', to: '2027-01-10' },
      unixMs: 1_798_900_000_000,
      athleteTimezone: 'America/Los_Angeles',
      athleteLocalToday: '2027-01-01',
      serverTimezone: 'UTC',
      server: {
        iso: '2027-01-02T05:00:00.000Z',
        date: '2027-01-02',
        time: '05:00',
        weekday: 'Saturday',
        offset: '+00:00',
      },
      userTimezone: 'America/Los_Angeles',
      user: {
        iso: '2027-01-01T21:00:00-08:00',
        date: '2027-01-01',
        time: '21:00',
        weekday: 'Friday',
        offset: '-08:00',
      },
    };
    const model = currentTimeTool.summarizeForModel!({
      ctx: dummyCtx,
      input: {},
      output: rawTime,
    }) as Record<string, unknown>;

    expect(rawTime.server.date).toBe('2027-01-02');
    expect(model).not.toHaveProperty('server');
    expect(model).not.toHaveProperty('serverTimezone');
    expect(model.localDate).toBe('2027-01-01');
    expect(model.athleteLocalToday).toBe('2027-01-01');
  });

  it('adds scheduledDate/dayOfWeek/dayOffset/relativeDay boundaries to plan.execution_context WorkoutSlice', async () => {
    const output = await planExecutionContextTool.execute(
      {
        session: { user: { id: 'u1' } },
        planExecutionContext: {
          buildContext: async () => ({
            workoutMatching: [],
            factHash: 'fh-1',
            contextId: 'c-1',
            contextHeadEventSeq: 1,
            plan: { id: 'p-1', title: 'Base', goal: '10K', status: 'ACTIVE' },
            day: {
              date: '2027-01-02',
              completionState: 'PLANNED',
              plannedWorkouts: [
                {
                  id: 'w-today',
                  name: 'Easy Run',
                  notes: null,
                  text: 'E 30m',
                  status: 'PLANNED',
                  sportType: 'RUN',
                  scheduledDate: '2027-01-02',
                  weekIndex: 1,
                  dayIndex: 6,
                  expectedLoad: 35,
                },
              ],
            },
            tomorrow: {
              date: '2027-01-03',
              plannedWorkouts: [
                {
                  id: 'w-tmr',
                  name: 'Long Run',
                  notes: null,
                  text: 'L 75m',
                  status: 'PLANNED',
                  sportType: 'RUN',
                  scheduledDate: '2027-01-03',
                  weekIndex: 1,
                  dayIndex: 7,
                  expectedLoad: 70,
                },
              ],
            },
            nextWorkouts: [
              {
                id: 'w-next',
                name: 'Tempo',
                notes: null,
                text: 'T 20m',
                status: 'PLANNED',
                sportType: 'RUN',
                scheduledDate: '2027-01-05',
                weekIndex: 2,
                dayIndex: 2,
                expectedLoad: 55,
              },
            ],
            recentLoad: { tsb: 2, ctl: 42, atl: 40 },
          }),
        },
      } as never,
      { date: '2027-01-02' },
    );

    expect(output.day.dayOfWeek).toBe('Saturday');
    expect(output.day.plannedWorkouts[0]).toMatchObject({
      scheduledDate: '2027-01-02',
      dayOfWeek: 'Saturday',
      dayOffset: 0,
      relativeDay: 'today',
    });
    expect(output.tomorrow.plannedWorkouts[0]).toMatchObject({
      scheduledDate: '2027-01-03',
      dayOfWeek: 'Sunday',
      dayOffset: 1,
      relativeDay: 'tomorrow',
    });
    expect(output.nextWorkouts[0]).toMatchObject({
      scheduledDate: '2027-01-05',
      dayOfWeek: 'Tuesday',
      dayOffset: 3,
      relativeDay: 'in_3_days',
    });
    expect(output.dateRange).toEqual({ from: '2027-01-02', to: '2027-01-05' });

    const summarized = planExecutionContextTool.summarizeForModel!({
      ctx: dummyCtx,
      input: {},
      output,
    }) as Record<string, unknown>;
    assertCompactEpistemicBudget(summarized.epistemic);
  });

  it('distinguishes unscheduled REST_DAY from explicit REST_MARKER in AiPlanExecutionAdviceService fallback', async () => {
    const mkService = (dayLedgerState: 'FUTURE_OPEN' | 'REST_MARKER') =>
      new AiPlanExecutionAdviceService(
        { generateTrainingAdviceSnippet: jest.fn() } as never,
        { $queryRaw: jest.fn(async () => []), $executeRaw: jest.fn() } as never,
        {
          buildContext: jest.fn(async () => ({
            factHash: 'fh-rest',
            contextId: null,
            anchor: {
              surface: 'HOME_TODAY',
              anchorDate: '2027-01-02',
              timezone: 'UTC',
              planId: 'p1',
              planWorkoutId: null,
              activityId: null,
            },
            plan: {
              id: 'p1',
              title: 'Plan',
              goal: '5K',
              periodWeeks: 8,
              currentWeekIndex: 1,
            },
            currentWeek: {
              from: '2026-12-28',
              to: '2027-01-03',
              days: [
                {
                  date: '2027-01-02',
                  dayOfWeek: 'Saturday',
                  state: dayLedgerState,
                  ...(dayLedgerState === 'REST_MARKER'
                    ? { marker: 'REST' }
                    : {}),
                },
              ],
            },
            day: {
              date: '2027-01-02',
              completionState: 'REST_DAY',
              plannedWorkouts: [],
              linkedActivities: [],
              unlinkedActivities: [],
            },
            tomorrow: { date: '2027-01-03', plannedWorkouts: [] },
            nextWorkouts: [],
            recentLoad: { tsb: 0, ctl: 30, atl: 30 },
            recentEvents: [],
            competitionContext: { activeInfluences: [] },
          })),
        } as never,
        createAiFallbackI18n(),
        {
          evaluate: jest.fn(async () => ({
            schemaVersion: 1,
            features: { 'ai.planAdvice': { allowed: true, reason: 'GRANTED' } },
          })),
        } as never,
      );

    const openDay = await mkService('FUTURE_OPEN').generatePlanExecutionAdvice({
      userId: 'u1',
      locale: 'en',
      allowAi: false,
      body: { surface: 'HOME_TODAY', anchorDate: '2027-01-02' },
    });
    expect(openDay.summary).toContain('no specific session on the schedule');
    expect(openDay.summary.toLowerCase()).not.toContain('rest day');

    const explicitRestDay = await mkService(
      'REST_MARKER',
    ).generatePlanExecutionAdvice({
      userId: 'u1',
      locale: 'en',
      allowAi: false,
      body: { surface: 'HOME_TODAY', anchorDate: '2027-01-02' },
    });
    expect(explicitRestDay.summary.toLowerCase()).toContain('rest day');
  });

  it('aligns PR #318 policy copy and memory.propose_update direct-write summary metadata', () => {
    expect(metricCompareTool.description).not.toContain(
      'Manual is not necessarily effective when a newer AUTO record exists',
    );
    const joinedContract = METRIC_INTERPRETATION_PROMPT_LINES.join('\n');
    expect(joinedContract).not.toContain('sec_per_km = sec_per_meter * 1000');
    expect(joinedContract).toContain('projectedZones');

    const memSummary = memoryProposeUpdateTool.summarizeForModel!({
      ctx: dummyCtx,
      input: { operation: 'UPDATE', summary: 'Save knee note' },
      output: {
        kind: 'athlete_memory_updated',
        status: 'APPLIED',
        category: 'memory',
        operation: 'UPDATE',
        summary: 'Save knee note',
        section: 'Preferences and regular constraints',
        documentVersion: 2,
        addedLines: ['- Avoid downhill sprints'],
        removedLines: [],
        instruction: 'Saved directly.',
      },
    }) as Record<string, unknown>;
    expect(memSummary.directWrite).toBe(true);
    expect(memSummary.requiresConfirmationBar).toBe(false);
  });
});

describe('Wave C: deliveryOnly action-promise correction & zero bare Chinese exceptions (D-P1-11, D-P1-18)', () => {
  it('provides delivery-only correction prompt and keeps PR #355 unbacked-promise guard intact', () => {
    expect(
      COACH_ACTION_PROMISE_DELIVERY_ONLY_CORRECTION_SYSTEM_INSTRUCTION,
    ).toContain('DELIVERY-ONLY');
    expect(
      COACH_ACTION_PROMISE_DELIVERY_ONLY_CORRECTION_SYSTEM_INSTRUCTION,
    ).toContain('0 staging or mutation tool calls');
    const detected = detectUnbackedActionPromise({
      text: 'I have updated your FTP to 260 W and saved it to your profile.',
      hasToolCalls: false,
      stagedActionReceiptCount: 0,
      committedWrite: false,
    });
    expect(detected).toEqual({
      detected: true,
      reason: 'unbacked_mutation_completion_claim',
    });
    const fallback = resolveCoachUnbackedActionPromiseFallbackCopy(
      'en',
      detected?.reason,
      { deliveryOnly: true },
    );
    expect(fallback).toContain('NOT been modified');
  });

  it('has zero bare Chinese user-facing BusinessException messages across apps/server/src', () => {
    const serverSrcDir = path.resolve(__dirname, '../../../../..');
    const cjk = /[\u4e00-\u9fff]/;
    const excRe =
      /throw\s+new\s+(BusinessException|BadRequestException|ConflictException|ForbiddenException|NotFoundException|UnprocessableEntityException)\s*\(\s*\{([\s\S]{0,300}?)\}/g;

    const walk = (dir: string): string[] => {
      const files: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === 'spec' || entry.name === '__tests__') continue;
          files.push(...walk(full));
        } else if (
          entry.name.endsWith('.ts') &&
          !entry.name.endsWith('.spec.ts')
        ) {
          files.push(full);
        }
      }
      return files;
    };

    const violations: string[] = [];
    for (const file of walk(serverSrcDir)) {
      const content = fs.readFileSync(file, 'utf8');
      for (const match of content.matchAll(excRe)) {
        const block = match[2] ?? '';
        const msgMatch = /message\s*:\s*(['"`])([\s\S]*?)\1/.exec(block);
        if (msgMatch && cjk.test(msgMatch[2])) {
          violations.push(
            `${path.relative(serverSrcDir, file)}: ${msgMatch[2]}`,
          );
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
