import { describe, expect, it, jest } from '@jest/globals';
import type { PMCData } from '@prisma/client';
import {
  COACH_METRIC_CARD_MAX_JSON_BYTES,
  COACH_METRIC_CARD_MAX_PER_TURN,
  COACH_METRIC_CARD_MAX_PMC_POINTS,
  COACH_METRIC_CARD_MAX_TIME_SERIES_BUCKETS,
  estimateCoachMetricCardBytes,
  isCoachMetricCardPayload,
  type CoachMetricCardPayload,
} from '@shared/coach-metric-card';
import {
  aggregateNumericSeriesByPeriod,
  aggregatePmcRecords,
  assertMetricCardBudget,
  buildCoverageNote,
  computeMetricCoverage,
  resolveMetricHorizon,
} from '../metric-card-policy';
import { projectPmcRangeCard } from '../coach-metric-card-projector';
import { buildCoachUiCardToolUseBlocks } from '../tool-loop-agent.runtime';
import { pmcRangeTool } from '../tools/pmcRange.tool';
import { presentCoachHealthTool } from '../tools/presentCoachHealth.tool';
import { CoachToolsService } from '../coach-tools.service';
import type { AiToolContext } from '../tool.types';

jest.mock('@/api/activity/activity.service', () => ({
  ActivityService: class {},
}));
jest.mock('@/api/pace/pace.service', () => ({ PaceService: class {} }));

function makeDailyPmcRecords(from: string, days: number): PMCData[] {
  const startMs = Date.parse(from);
  return Array.from({ length: days }, (_, idx) => {
    const date = new Date(startMs + idx * 86_400_000);
    return {
      date,
      dailyValue: idx % 3 === 0 ? 0 : 60,
      CTL: 40 + (idx % 20),
      ATL: 45 + (idx % 15),
      TSB: -5 - (idx % 10),
    } as PMCData;
  });
}

describe('metric-card-policy & Owner D2 horizon rules', () => {
  it('suppresses >365d PMC (3-year span) without throwing and returns macro annual summaries', async () => {
    const records = makeDailyPmcRecords('2023-12-10', 1096);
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
      session: { user: { id: 'athlete-1' } },
      i18n: { t: (k: string) => k },
      pmc: { listRange: jest.fn(async () => records) },
      coachTools,
      currentTurnStartedAt: new Date('2026-12-10T00:00:00Z'),
    } as unknown as AiToolContext;

    const output = await pmcRangeTool.execute(ctx, {
      from: '2023-12-10',
      to: '2026-12-10',
      presentCard: true,
    });

    expect(output.cardSuppressedReason).toBe('RANGE_EXCEEDS_VISUAL_LIMIT');
    expect(output.metricCard).toBeUndefined();
    expect(output.points).toEqual([]);
    expect(output.yearlySummary?.map((y) => y.year)).toEqual([
      '2023',
      '2024',
      '2025',
      '2026',
    ]);
    expect(output.summary.totalLoad).toBeGreaterThan(0);

    // Runtime must NOT emit a UI card when cardSuppressedReason is set
    const blocks = buildCoachUiCardToolUseBlocks({
      tools: [pmcRangeTool],
      calls: [
        {
          id: 'pmc-3y',
          name: 'pmc.range',
          input: { from: '2023-12-10', to: '2026-12-10', presentCard: true },
        },
      ],
      results: [
        {
          id: 'pmc-3y',
          name: 'pmc.range',
          input: { from: '2023-12-10', to: '2026-12-10', presentCard: true },
          output,
          ok: true,
        },
      ],
    });
    expect(
      blocks.some((b) => b.type === 'tool_use' && b.name === 'CoachMetricCard'),
    ).toBe(false);
    expect(
      blocks.some((b) => b.type === 'tool_use' && b.name === 'PmcRange'),
    ).toBe(false);
  });

  it('aggregates 91-365d PMC weekly with summed load and end-of-week CTL/ATL/TSB', () => {
    const records = makeDailyPmcRecords('2026-01-01', 180);
    const horizon = resolveMetricHorizon({
      archetype: 'dual_panel_pmc',
      metricKey: 'pmcCombined',
      from: '2026-01-01',
      to: '2026-06-29',
      lang: 'zh',
    });

    expect(horizon.suppressed).toBe(false);
    expect(horizon.granularity).toBe('WEEK');
    expect(horizon.downsampled).toBe(true);
    expect(horizon.aggregationMethod).toBe('END_OF_PERIOD_AND_SUM');

    const aggregated = aggregatePmcRecords({
      records,
      from: '2026-01-01',
      to: '2026-06-29',
      granularity: 'WEEK',
    });
    expect(aggregated.points.length).toBeLessThanOrEqual(53);
    expect(aggregated.points.length).toBeGreaterThanOrEqual(25);

    const card = projectPmcRangeCard({
      aggregated,
      horizon,
      lang: 'zh',
      observedAt: '2026-06-29T00:00:00Z',
    });
    expect(card).not.toBeNull();
    expect(isCoachMetricCardPayload(card)).toBe(true);
    expect(card?.archetype).toBe('dual_panel_pmc');
    expect(card?.granularity).toBe('WEEK');
    expect(card?.downsampled).toBe(true);
    expect(estimateCoachMetricCardBytes(card!)).toBeLessThanOrEqual(
      COACH_METRIC_CARD_MAX_JSON_BYTES,
    );
  });

  it('suppresses >90d health queries without throwing and returns macro summary facts', async () => {
    const getOverview = jest.fn(async () => ({
      startDate: '2026-06-01',
      endDate: '2026-10-31',
      days: [
        {
          date: '2026-07-01',
          timezone: 'Asia/Shanghai',
          metrics: [
            { type: 'HRV_RMSSD_MS', value: 55, provider: 'GARMIN', unit: 'ms' },
          ],
        },
        {
          date: '2026-10-15',
          timezone: 'Asia/Shanghai',
          metrics: [
            { type: 'HRV_RMSSD_MS', value: 65, provider: 'GARMIN', unit: 'ms' },
          ],
        },
      ],
    }));
    const ctx = {
      lang: 'zh',
      session: { user: { id: 'athlete-1' } },
      currentTurnCalendar: { date: '2026-10-31', timezone: 'Asia/Shanghai' },
      currentTurnStartedAt: new Date('2026-10-31T08:00:00Z'),
      healthData: { getOverview },
    } as unknown as AiToolContext;

    const output = await presentCoachHealthTool.execute(ctx, {
      metric: 'hrv',
      from: '2026-06-01',
      to: '2026-10-31',
      mode: 'TREND',
    });

    expect(output.cardSuppressedReason).toBe('RANGE_EXCEEDS_VISUAL_LIMIT');
    expect(output.cardPresented).toBe(false);
    expect(output.metricCard).toBeUndefined();
    expect(output.value).toBe(60);
    expect(output.knownDays).toBe(2);
  });

  it('keeps missing physiological observations as null (never 0) while flow rest days are 0', () => {
    const phys = aggregateNumericSeriesByPeriod({
      points: [
        { date: '2026-10-01', value: 52 },
        { date: '2026-10-02', value: null },
        { date: '2026-10-03', value: 58 },
      ],
      granularity: 'DAY',
      method: 'MEAN',
      missingAsZero: false,
    });
    expect(phys.map((p) => p.value)).toEqual([52, null, 58]);

    const flow = aggregateNumericSeriesByPeriod({
      points: [
        { date: '2026-10-01', value: 10 },
        { date: '2026-10-02', value: null },
        { date: '2026-10-03', value: 15 },
      ],
      granularity: 'DAY',
      method: 'SUM',
      missingAsZero: true,
    });
    expect(flow.map((p) => p.value)).toEqual([10, 0, 15]);
  });

  it('adds coverage note when observed ratio is below 90%', () => {
    const low = computeMetricCoverage(21, 30, 'days');
    expect(low.ratio).toBe(0.7);
    expect(buildCoverageNote(low, 'zh')).toContain('21/30');
    const high = computeMetricCoverage(29, 30, 'days');
    expect(buildCoverageNote(high, 'zh')).toBeUndefined();
  });

  it('allows curve_profile on multi-year spans and warns on 91-365d zone_distribution', () => {
    const curve = resolveMetricHorizon({
      archetype: 'curve_profile',
      metricKey: 'powerCurve',
      from: '2023-01-01',
      to: '2026-12-01',
      lang: 'zh',
    });
    expect(curve.suppressed).toBe(false);

    const zonesMid = resolveMetricHorizon({
      archetype: 'zone_distribution',
      metricKey: 'hrZones',
      from: '2026-01-01',
      to: '2026-06-30',
      lang: 'zh',
    });
    expect(zonesMid.suppressed).toBe(false);
    expect(zonesMid.truncationNote).toBeTruthy();

    const zonesLong = resolveMetricHorizon({
      archetype: 'zone_distribution',
      metricKey: 'hrZones',
      from: '2024-01-01',
      to: '2026-06-30',
      lang: 'zh',
    });
    expect(zonesLong.suppressed).toBe(true);
    expect(zonesLong.suppressionReason).toBe('RANGE_EXCEEDS_VISUAL_LIMIT');
  });

  it('caps metric cards at 3 per turn in buildCoachUiCardToolUseBlocks', () => {
    const makeCard = (idx: number): CoachMetricCardPayload => ({
      kind: 'coach_metric_card',
      schemaVersion: 1,
      archetype: 'kpi_snapshot',
      metricKey: `metric-${idx}`,
      title: `Card ${idx}`,
      granularity: 'SINGLE',
      aggregationMethod: 'NONE',
      downsampled: false,
      unitSystem: 'metric',
      observedAt: '2026-12-10T00:00:00Z',
      kpis: [
        {
          key: 'v',
          label: 'Val',
          value: idx,
          displayValue: String(idx),
          priority: 'primary',
        },
      ],
      deepLink: { target: 'analysis' },
      provenance: {
        toolName: 'training.readiness',
        source: 'PMC',
        fingerprint: `fp-${idx}`,
      },
      body: { snapshotVariant: 'readiness_strip' },
    });

    const calls = [1, 2, 3, 4, 5].map((idx) => ({
      id: `call-${idx}`,
      name: 'training.readiness',
      input: { presentCard: true },
    }));
    const results = [1, 2, 3, 4, 5].map((idx) => ({
      id: `call-${idx}`,
      name: 'training.readiness',
      input: { presentCard: true },
      output: { metricCard: makeCard(idx) },
      ok: true,
    }));

    const blocks = buildCoachUiCardToolUseBlocks({
      tools: [],
      calls,
      results,
    });
    const metricCards = blocks.filter(
      (b) => b.type === 'tool_use' && b.name === 'CoachMetricCard',
    );
    expect(metricCards).toHaveLength(COACH_METRIC_CARD_MAX_PER_TURN);
  });

  it('enforces <= 12 KB JSON budget and point limits via assertMetricCardBudget', () => {
    const hugeBuckets = Array.from({ length: 180 }, (_, idx) => ({
      key: `2026-01-${String((idx % 28) + 1).padStart(2, '0')}-${idx}`,
      label: `Day ${idx}`,
      start: '2026-01-01',
      end: '2026-01-02',
      values: {
        a: idx,
        b: idx * 2,
        c: idx * 3,
        d: idx * 4,
        e: idx * 5,
      },
    }));
    const card: CoachMetricCardPayload = {
      kind: 'coach_metric_card',
      schemaVersion: 1,
      archetype: 'time_series_metric',
      metricKey: 'distance',
      title: 'Oversized Card',
      granularity: 'DAY',
      aggregationMethod: 'SUM',
      downsampled: false,
      unitSystem: 'metric',
      observedAt: '2026-12-10T00:00:00Z',
      kpis: [
        {
          key: 'total',
          label: 'Total',
          value: 100,
          displayValue: '100',
          priority: 'primary',
        },
      ],
      deepLink: { target: 'activities_stats' },
      provenance: {
        toolName: 'present_training_visualization',
        source: 'ACTIVITIES',
        fingerprint: 'huge-fp',
      },
      body: {
        chartVariant: 'bar',
        valueUnit: 'km',
        valueFormat: 'number',
        zeroBaseline: true,
        series: [
          { key: 'a', label: 'A', colorToken: 'distance', role: 'primary' },
        ],
        buckets: hugeBuckets,
      },
    };

    const bounded = assertMetricCardBudget(card);
    expect(bounded.downsampled).toBe(true);
    if (bounded.archetype !== 'time_series_metric') {
      throw new Error('expected time_series_metric');
    }
    expect(bounded.body.buckets.length).toBeLessThanOrEqual(
      COACH_METRIC_CARD_MAX_TIME_SERIES_BUCKETS,
    );
    expect(estimateCoachMetricCardBytes(bounded)).toBeLessThanOrEqual(
      COACH_METRIC_CARD_MAX_JSON_BYTES,
    );

    const hugePmc: CoachMetricCardPayload = {
      kind: 'coach_metric_card',
      schemaVersion: 1,
      archetype: 'dual_panel_pmc',
      metricKey: 'pmcCombined',
      title: 'Oversized PMC',
      granularity: 'DAY',
      aggregationMethod: 'END_OF_PERIOD_AND_SUM',
      downsampled: false,
      unitSystem: 'metric',
      observedAt: '2026-12-10T00:00:00Z',
      kpis: [],
      deepLink: { target: 'pmc' },
      provenance: { toolName: 'pmc.range', source: 'PMC', fingerprint: 'pmc' },
      body: {
        points: Array.from({ length: 240 }, (_, i) => ({
          key: `2026-01-${i}`,
          label: `P${i}`,
          ctl: 50,
          atl: 55,
          tsb: -5,
          load: 70,
        })),
      },
    };
    const boundedPmc = assertMetricCardBudget(hugePmc);
    if (boundedPmc.archetype !== 'dual_panel_pmc') {
      throw new Error('expected dual_panel_pmc');
    }
    expect(boundedPmc.body.points.length).toBeLessThanOrEqual(
      COACH_METRIC_CARD_MAX_PMC_POINTS,
    );
    expect(estimateCoachMetricCardBytes(boundedPmc)).toBeLessThanOrEqual(
      COACH_METRIC_CARD_MAX_JSON_BYTES,
    );
  });
});
