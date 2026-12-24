import { createHash } from 'node:crypto';
import type {
  CoachMetricCardDeepLink,
  CoachMetricCardKpi,
  CoachMetricCardPayload,
  CoachMetricCardSuppressionReason,
  TimeSeriesMetricBucket,
  TimeSeriesMetricSeries,
  ZoneDistributionSegment,
} from '@shared/coach-metric-card';
import type { CoachHealthVisualization } from '@shared/ai-coach-schema';
import type { PmcProjectionResult } from '@shared/pmc-projection';
import type { TrainingVisualizationV2 } from '@shared/training-exploration';
import type {
  TrainingAnalysisMeasure,
  TrainingDatasetV1,
} from '@shared/training-visualization';
import type { VdotForecastResult } from '@shared/vdot-forecast';
import {
  ACWR_MIN_RELIABLE_CTL,
  classifyAcRatioZone,
  type AcRatioSuppressionReason,
  type PmcDataMaturity,
} from '@shared/fitness-thresholds';
import {
  aggregateNumericSeriesByPeriod,
  assertMetricCardBudget,
  buildCoverageNote,
  computeMetricCoverage,
  type AggregatedPmcResult,
  type ResolvedMetricHorizon,
} from './metric-card-policy';

export interface MetricCardProjectionMeta {
  cardPresented: boolean;
  cardSuppressedReason?: CoachMetricCardSuppressionReason;
  resolvedRange?: { from: string; to: string; days: number };
  granularity: string;
  aggregationMethod: string;
  downsampled: boolean;
  truncationNote?: string;
}

export function buildModelSummaryMeta(args: {
  card?: CoachMetricCardPayload | null;
  horizon?: ResolvedMetricHorizon | null;
  cardSuppressedReason?: CoachMetricCardSuppressionReason;
}): MetricCardProjectionMeta {
  if (args.card) {
    return {
      cardPresented: true,
      ...(args.card.resolvedRange
        ? { resolvedRange: args.card.resolvedRange }
        : {}),
      granularity: args.card.granularity,
      aggregationMethod: args.card.aggregationMethod,
      downsampled: args.card.downsampled,
      ...(args.card.truncationNote
        ? { truncationNote: args.card.truncationNote }
        : {}),
    };
  }
  const reason = args.cardSuppressedReason ?? args.horizon?.suppressionReason;
  return {
    cardPresented: false,
    ...(reason ? { cardSuppressedReason: reason } : {}),
    ...(args.horizon?.resolvedRange
      ? { resolvedRange: args.horizon.resolvedRange }
      : {}),
    granularity: args.horizon?.granularity ?? 'SINGLE',
    aggregationMethod: args.horizon?.aggregationMethod ?? 'NONE',
    downsampled: args.horizon?.downsampled ?? false,
    ...(args.horizon?.truncationNote
      ? { truncationNote: args.horizon.truncationNote }
      : {}),
  };
}

function isZh(lang?: string): boolean {
  return String(lang ?? '')
    .toLowerCase()
    .startsWith('zh');
}

function fingerprintOf(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(value))
    .digest('hex')
    .slice(0, 24);
}

function formatNum(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  return Number.isInteger(value) ? String(value) : value.toFixed(decimals);
}

function formatPace(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec) || sec <= 0) {
    return '—';
  }
  const rounded = Math.round(sec);
  const mins = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return `${mins}:${rem < 10 ? '0' : ''}${rem}`;
}

function formatDurationSec(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec) || sec <= 0) {
    return '0m';
  }
  const totalMins = Math.round(sec / 60);
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function formatDeltaPct(
  current: number | null | undefined,
  previous: number | null | undefined,
): {
  text?: string;
  tone?: 'positive' | 'negative' | 'neutral';
  ratio: number | null;
} {
  if (
    current == null ||
    previous == null ||
    !Number.isFinite(current) ||
    !Number.isFinite(previous)
  ) {
    return { ratio: null };
  }
  if (previous === 0) {
    if (current === 0) return { text: '0%', tone: 'neutral', ratio: 0 };
    return { text: `+${formatNum(current, 0)}`, tone: 'positive', ratio: null };
  }
  const ratio = (current - previous) / Math.abs(previous);
  const pct = Math.round(ratio * 100);
  if (pct === 0) return { text: '0%', tone: 'neutral', ratio: 0 };
  return {
    text: `${pct > 0 ? '+' : ''}${pct}%`,
    tone: pct > 0 ? 'positive' : 'negative',
    ratio: Number(ratio.toFixed(3)),
  };
}

function normalizeSportFilter(
  sport?: string | null,
): 'all' | 'RUN' | 'CYCLING' | 'SWIM' | 'STRENGTH' | undefined {
  const s = String(sport ?? '')
    .trim()
    .toUpperCase();
  if (s === 'RUN' || s === 'CYCLING' || s === 'SWIM' || s === 'STRENGTH') {
    return s;
  }
  if (s === 'ALL') return 'all';
  return undefined;
}

const ZONE_COLOR_TOKENS = [
  'zone1',
  'zone2',
  'zone3',
  'zone4',
  'zone5',
  'zone6',
  'zone7',
] as const;

export function projectPmcRangeCard(args: {
  aggregated: AggregatedPmcResult;
  horizon: ResolvedMetricHorizon;
  lang?: string;
  observedAt: string;
  unitSystem?: 'metric' | 'imperial';
  toolName?: string;
  title?: string;
}): CoachMetricCardPayload | null {
  if (args.horizon.suppressed || args.aggregated.points.length === 0) {
    return null;
  }
  const zh = isZh(args.lang);
  const latest = args.aggregated.latest;
  const kpis: CoachMetricCardKpi[] = [
    {
      key: 'ctl',
      label: zh ? '体能 CTL' : 'Fitness CTL',
      value: latest?.ctl ?? null,
      displayValue: formatNum(latest?.ctl, 1),
      colorToken: 'fitness',
      priority: 'primary',
    },
    {
      key: 'atl',
      label: zh ? '疲劳 ATL' : 'Fatigue ATL',
      value: latest?.atl ?? null,
      displayValue: formatNum(latest?.atl, 1),
      colorToken: 'fatigue',
      priority: 'primary',
    },
    {
      key: 'tsb',
      label: zh ? '状态 TSB' : 'Form TSB',
      value: latest?.tsb ?? null,
      displayValue:
        latest?.tsb != null && latest.tsb > 0
          ? `+${formatNum(latest.tsb, 1)}`
          : formatNum(latest?.tsb, 1),
      colorToken: 'form',
      priority: 'secondary',
    },
    {
      key: 'load',
      label: zh ? '总负荷' : 'Total Load',
      value: args.aggregated.totalLoad,
      displayValue: formatNum(args.aggregated.totalLoad, 0),
      unit: 'TSS',
      colorToken: 'actual',
      priority: 'secondary',
    },
  ];

  const coverage = computeMetricCoverage(
    args.aggregated.observedDays,
    args.horizon.days,
    'days',
  );
  const coverageNote = buildCoverageNote(coverage, args.lang);
  const truncationNote =
    [args.horizon.truncationNote, coverageNote].filter(Boolean).join(' · ') ||
    undefined;

  return assertMetricCardBudget({
    kind: 'coach_metric_card',
    schemaVersion: 1,
    archetype: 'dual_panel_pmc',
    metricKey: 'pmcCombined',
    title: args.title || (zh ? '体能与负荷趋势 (PMC)' : 'Fitness & Load (PMC)'),
    requestedRange: args.horizon.requestedRange,
    resolvedRange: args.horizon.resolvedRange,
    granularity: args.horizon.granularity,
    aggregationMethod: args.horizon.aggregationMethod,
    downsampled: args.horizon.downsampled,
    ...(truncationNote ? { truncationNote } : {}),
    coverage,
    unitSystem: args.unitSystem ?? 'metric',
    observedAt: args.observedAt,
    kpis,
    deepLink: {
      target: 'pmc',
      params: {
        from: args.horizon.resolvedRange.from,
        to: args.horizon.resolvedRange.to,
      },
    },
    provenance: {
      toolName: args.toolName ?? 'pmc.range',
      source: 'PMC',
      fingerprint: fingerprintOf({
        tool: args.toolName ?? 'pmc.range',
        range: args.horizon.resolvedRange,
        granularity: args.horizon.granularity,
        count: args.aggregated.points.length,
        latest,
      }),
    },
    body: {
      points: args.aggregated.points,
      optimalTsbBand: [-30, -10],
    },
  });
}

export function projectPmcProjectionCard(args: {
  result: PmcProjectionResult;
  lang?: string;
  observedAt: string;
  unitSystem?: 'metric' | 'imperial';
}): CoachMetricCardPayload | null {
  const zh = isZh(args.lang);
  const historySlice = Array.isArray(args.result.history)
    ? args.result.history.slice(-60)
    : [];
  const futureSlice = Array.isArray(args.result.forecast)
    ? args.result.forecast.slice(0, 28)
    : [];
  const points = [
    ...historySlice.map((p) => ({
      key: p.date,
      label: `${p.date.slice(5, 7)}/${p.date.slice(8, 10)}`,
      ctl:
        p.ctl != null && Number.isFinite(p.ctl)
          ? Number(p.ctl.toFixed(1))
          : null,
      atl:
        p.atl != null && Number.isFinite(p.atl)
          ? Number(p.atl.toFixed(1))
          : null,
      tsb:
        p.tsb != null && Number.isFinite(p.tsb)
          ? Number(p.tsb.toFixed(1))
          : null,
      load:
        p.load != null && Number.isFinite(p.load)
          ? Number(p.load.toFixed(1))
          : 0,
      projected: false,
    })),
    ...futureSlice.map((p) => ({
      key: p.date,
      label: `${p.date.slice(5, 7)}/${p.date.slice(8, 10)}`,
      ctl:
        p.ctl != null && Number.isFinite(p.ctl)
          ? Number(p.ctl.toFixed(1))
          : null,
      atl:
        p.atl != null && Number.isFinite(p.atl)
          ? Number(p.atl.toFixed(1))
          : null,
      tsb:
        p.tsb != null && Number.isFinite(p.tsb)
          ? Number(p.tsb.toFixed(1))
          : null,
      load:
        p.load != null && Number.isFinite(p.load)
          ? Number(p.load.toFixed(1))
          : 0,
      projected: true,
    })),
  ];
  if (points.length === 0) return null;

  const current = historySlice.at(-1);
  const endProj = futureSlice.at(-1);
  const ctlDelta =
    current?.ctl != null && endProj?.ctl != null
      ? Number((endProj.ctl - current.ctl).toFixed(1))
      : null;
  const from = points[0].key;
  const to = points[points.length - 1].key;
  const days = Math.max(
    1,
    Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1,
  );

  const scenarioLabel =
    args.result.scenario === 'AUTO'
      ? zh
        ? '计划 + 习惯推演'
        : 'Plan + Habit'
      : args.result.scenario === 'HABIT'
        ? zh
          ? '习惯推演'
          : 'Habit'
        : zh
          ? '完全休息推演'
          : 'Rest';

  return assertMetricCardBudget({
    kind: 'coach_metric_card',
    schemaVersion: 1,
    archetype: 'dual_panel_pmc',
    metricKey: 'pmcProjection',
    sportType: normalizeSportFilter(args.result.scope),
    title: zh ? 'PMC 未来 28 天推演' : 'PMC 28-Day Projection',
    subtitle: scenarioLabel,
    requestedRange: { from, to, days },
    resolvedRange: { from, to, days },
    granularity: 'DAY',
    aggregationMethod: 'END_OF_PERIOD_AND_SUM',
    downsampled: false,
    unitSystem: args.unitSystem ?? 'metric',
    observedAt: args.observedAt,
    kpis: [
      {
        key: 'ctl',
        label: zh ? '28天后 CTL' : '+28d CTL',
        value: endProj?.ctl ?? null,
        displayValue: formatNum(endProj?.ctl, 1),
        colorToken: 'fitness',
        deltaText:
          ctlDelta != null
            ? `${ctlDelta > 0 ? '+' : ''}${formatNum(ctlDelta, 1)}`
            : undefined,
        deltaTone:
          ctlDelta == null
            ? undefined
            : ctlDelta > 0
              ? 'positive'
              : ctlDelta < 0
                ? 'negative'
                : 'neutral',
        priority: 'primary',
      },
      {
        key: 'atl',
        label: zh ? '28天后 ATL' : '+28d ATL',
        value: endProj?.atl ?? null,
        displayValue: formatNum(endProj?.atl, 1),
        colorToken: 'fatigue',
        priority: 'primary',
      },
      {
        key: 'tsb',
        label: zh ? '28天后 TSB' : '+28d TSB',
        value: endProj?.tsb ?? null,
        displayValue:
          endProj?.tsb != null && endProj.tsb > 0
            ? `+${formatNum(endProj.tsb, 1)}`
            : formatNum(endProj?.tsb, 1),
        colorToken: 'form',
        priority: 'secondary',
      },
    ],
    deepLink: {
      target: 'pmc',
      params: {
        from,
        to,
        tab: 'projection',
        scenario: args.result.scenario,
      },
    },
    provenance: {
      toolName: 'pmc.projection',
      source: 'PMC',
      fingerprint: args.result.projectionId.slice(0, 24),
    },
    body: {
      points,
      scenario: args.result.scenario,
      optimalTsbBand: [-30, -10],
    },
  });
}

function measureLabel(measure: TrainingAnalysisMeasure, zh: boolean): string {
  const labels: Partial<Record<string, [string, string]>> = {
    ACTIVITY_COUNT: ['训练次数', 'Sessions'],
    DURATION_MIN: ['训练时长', 'Duration'],
    DISTANCE_KM: ['距离', 'Distance'],
    AVG_SPEED_KMH: ['平均速度', 'Avg Speed'],
    AVG_PACE_SEC_PER_KM: ['平均配速', 'Avg Pace'],
    AVG_DURATION_MIN: ['单次均长', 'Avg Duration'],
    AVG_DISTANCE_KM: ['单次均距', 'Avg Distance'],
    AVG_HEART_RATE: ['平均心率', 'Avg HR'],
    AVG_POWER: ['平均功率', 'Avg Power'],
    DAILY_LOAD: ['训练负荷', 'Load'],
    ATL: ['疲劳 ATL', 'Fatigue ATL'],
    CTL: ['体能 CTL', 'Fitness CTL'],
    TSB: ['状态 TSB', 'Form TSB'],
    RUNNING_LOAD: ['跑步负荷', 'Run Load'],
    CYCLING_LOAD: ['骑行负荷', 'Bike Load'],
    SWIMMING_LOAD: ['游泳负荷', 'Swim Load'],
    OTHER_LOAD: ['其他负荷', 'Other Load'],
    VO2_MAX: ['最大摄氧量', 'VO2max'],
    FTP: ['FTP', 'FTP'],
    CP: ['CP', 'CP'],
    LTHR: ['乳酸阈值心率', 'LTHR'],
    MAX_HR: ['最大心率', 'Max HR'],
    TP: ['阈值配速', 'Threshold Pace'],
    CS: ['临界速度', 'Critical Speed'],
    P_MAX: ['最大功率', 'Pmax'],
    WEIGHT: ['体重', 'Weight'],
    HEIGHT: ['身高', 'Height'],
  };
  const pair = labels[measure];
  return pair ? (zh ? pair[0] : pair[1]) : measure;
}

function measureUnit(measure: TrainingAnalysisMeasure): string {
  switch (String(measure)) {
    case 'DISTANCE_KM':
    case 'AVG_DISTANCE_KM':
      return 'km';
    case 'DURATION_MIN':
    case 'AVG_DURATION_MIN':
      return 'min';
    case 'AVG_SPEED_KMH':
      return 'km/h';
    case 'AVG_PACE_SEC_PER_KM':
    case 'TP':
      return '/km';
    case 'AVG_HEART_RATE':
    case 'LTHR':
    case 'MAX_HR':
      return 'bpm';
    case 'AVG_POWER':
    case 'FTP':
    case 'CP':
    case 'P_MAX':
      return 'W';
    case 'VO2_MAX':
      return 'ml/kg/min';
    case 'WEIGHT':
      return 'kg';
    case 'HEIGHT':
      return 'cm';
    case 'CS':
      return 'm/s';
    case 'DAILY_LOAD':
    case 'RUNNING_LOAD':
    case 'CYCLING_LOAD':
    case 'SWIMMING_LOAD':
    case 'OTHER_LOAD':
      return 'TSS';
    default:
      return '';
  }
}

function measureColorToken(measure: TrainingAnalysisMeasure): string {
  switch (String(measure)) {
    case 'CTL':
      return 'fitness';
    case 'ATL':
      return 'fatigue';
    case 'TSB':
      return 'form';
    case 'AVG_HEART_RATE':
    case 'LTHR':
    case 'MAX_HR':
      return 'heartRate';
    case 'AVG_POWER':
    case 'FTP':
    case 'CP':
    case 'P_MAX':
      return 'power';
    case 'AVG_PACE_SEC_PER_KM':
    case 'AVG_SPEED_KMH':
    case 'TP':
    case 'CS':
      return 'speed';
    case 'DISTANCE_KM':
    case 'AVG_DISTANCE_KM':
      return 'distance';
    case 'DURATION_MIN':
    case 'AVG_DURATION_MIN':
      return 'duration';
    case 'RUNNING_LOAD':
      return 'fitness';
    case 'CYCLING_LOAD':
      return 'power';
    case 'SWIMMING_LOAD':
      return 'speed';
    case 'OTHER_LOAD':
      return 'warning';
    default:
      return 'actual';
  }
}

function measureDeepLinkTarget(
  source: TrainingDatasetV1['query']['source'],
  measure: TrainingAnalysisMeasure,
): CoachMetricCardDeepLink['target'] {
  if (source === 'PMC') return 'pmc';
  const key = String(measure);
  if (
    key === 'AVG_PACE_SEC_PER_KM' ||
    key === 'AVG_SPEED_KMH' ||
    key === 'TP' ||
    key === 'CS'
  ) {
    return 'pace';
  }
  if (key === 'AVG_POWER' || key === 'FTP' || key === 'CP' || key === 'P_MAX') {
    return 'power';
  }
  if (key === 'AVG_HEART_RATE' || key === 'LTHR' || key === 'MAX_HR') {
    return 'hr';
  }
  if (source === 'METRICS') return 'fitness_metric';
  return 'activities_stats';
}

export function projectTrainingDatasetCard(args: {
  dataset: TrainingDatasetV1;
  horizon: ResolvedMetricHorizon;
  title: string;
  subtitle?: string;
  lang?: string;
  observedAt: string;
  unitSystem?: 'metric' | 'imperial';
  toolName?: string;
}): CoachMetricCardPayload | null {
  if (args.horizon.suppressed || args.dataset.rows.length === 0) {
    return null;
  }
  const zh = isZh(args.lang);
  const { query, rows, summary } = args.dataset;
  const sportType =
    query.sportTypes?.length === 1
      ? normalizeSportFilter(query.sportTypes[0])
      : 'all';

  // PMC dual panel when CTL/ATL/TSB are queried over time
  if (
    query.source === 'PMC' &&
    query.groupBy !== 'SPORT' &&
    query.measures.some((m) => m === 'CTL' || m === 'ATL' || m === 'TSB')
  ) {
    const points = rows.map((row) => ({
      key: row.key,
      label:
        row.label.length >= 10
          ? `${row.label.slice(5, 7)}/${row.label.slice(8, 10)}`
          : row.label,
      ctl: row.values.CTL ?? null,
      atl: row.values.ATL ?? null,
      tsb: row.values.TSB ?? null,
      load: row.values.DAILY_LOAD ?? null,
    }));
    const last = points.at(-1);
    const totalLoad = points.reduce((acc, p) => acc + (p.load ?? 0), 0);
    const kpis: CoachMetricCardKpi[] = [
      {
        key: 'ctl',
        label: zh ? '体能 CTL' : 'Fitness CTL',
        value: last?.ctl ?? summary.CTL ?? null,
        displayValue: formatNum(last?.ctl ?? summary.CTL, 1),
        colorToken: 'fitness',
        priority: 'primary',
      },
      {
        key: 'atl',
        label: zh ? '疲劳 ATL' : 'Fatigue ATL',
        value: last?.atl ?? summary.ATL ?? null,
        displayValue: formatNum(last?.atl ?? summary.ATL, 1),
        colorToken: 'fatigue',
        priority: 'primary',
      },
      {
        key: 'tsb',
        label: zh ? '状态 TSB' : 'Form TSB',
        value: last?.tsb ?? summary.TSB ?? null,
        displayValue: formatNum(last?.tsb ?? summary.TSB, 1),
        colorToken: 'form',
        priority: 'secondary',
      },
      ...(query.measures.includes('DAILY_LOAD')
        ? [
            {
              key: 'load',
              label: zh ? '总负荷' : 'Total Load',
              value: totalLoad,
              displayValue: formatNum(totalLoad, 0),
              unit: 'TSS',
              colorToken: 'actual',
              priority: 'secondary' as const,
            },
          ]
        : []),
    ];

    return assertMetricCardBudget({
      kind: 'coach_metric_card',
      schemaVersion: 1,
      archetype: 'dual_panel_pmc',
      metricKey: 'pmcCombined',
      sportType,
      title: args.title,
      subtitle: args.subtitle,
      requestedRange: args.horizon.requestedRange,
      resolvedRange: args.horizon.resolvedRange,
      granularity: args.horizon.granularity,
      aggregationMethod: args.horizon.aggregationMethod,
      downsampled: args.horizon.downsampled,
      ...(args.horizon.truncationNote
        ? { truncationNote: args.horizon.truncationNote }
        : {}),
      unitSystem: args.unitSystem ?? 'metric',
      observedAt: args.observedAt,
      kpis,
      deepLink: {
        target: 'pmc',
        params: { from: query.from, to: query.to },
      },
      provenance: {
        toolName: args.toolName ?? 'present_training_visualization',
        source: 'PMC',
        fingerprint: args.dataset.fingerprint,
      },
      body: {
        points,
        optimalTsbBand: [-30, -10],
      },
    });
  }

  const primaryMeasure = query.measures[0];
  const isPace =
    String(primaryMeasure) === 'AVG_PACE_SEC_PER_KM' ||
    String(primaryMeasure) === 'TP';
  const isStackedLoad =
    query.source === 'PMC' &&
    query.measures.every((m) =>
      ['RUNNING_LOAD', 'CYCLING_LOAD', 'SWIMMING_LOAD', 'OTHER_LOAD'].includes(
        m,
      ),
    );
  const isFlow = [
    'ACTIVITY_COUNT',
    'DURATION_MIN',
    'DISTANCE_KM',
    'DAILY_LOAD',
    'RUNNING_LOAD',
    'CYCLING_LOAD',
    'SWIMMING_LOAD',
    'OTHER_LOAD',
  ].includes(primaryMeasure);
  const chartVariant = isStackedLoad
    ? 'stacked_bar'
    : query.source === 'METRICS'
      ? 'line'
      : isFlow
        ? 'bar'
        : 'area';

  const series: TimeSeriesMetricSeries[] = query.measures.map((m, idx) => ({
    key: m,
    label: measureLabel(m, zh),
    colorToken: measureColorToken(m),
    role: isStackedLoad ? 'stack' : idx === 0 ? 'primary' : 'comparison',
  }));

  const buckets: TimeSeriesMetricBucket[] = rows.map((row) => ({
    key: row.key,
    label:
      row.label.length >= 10 && /^\d{4}-\d{2}-\d{2}/.test(row.label)
        ? `${row.label.slice(5, 7)}/${row.label.slice(8, 10)}`
        : row.label,
    ...(row.start ? { start: row.start } : {}),
    ...(row.end ? { end: row.end } : {}),
    values: Object.fromEntries(
      query.measures.map((m) => [m, row.values[m] ?? null]),
    ),
  }));

  const kpis: CoachMetricCardKpi[] = query.measures
    .slice(0, 4)
    .map((m, index) => {
      const val = summary[m] ?? null;
      const isMeasurePace =
        String(m) === 'AVG_PACE_SEC_PER_KM' || String(m) === 'TP';
      return {
        key: m,
        label: measureLabel(m, zh),
        value: val,
        displayValue: isMeasurePace ? formatPace(val) : formatNum(val, 1),
        unit: measureUnit(m) || undefined,
        colorToken: measureColorToken(m),
        priority: index === 0 ? 'primary' : 'secondary',
      };
    });

  const target = measureDeepLinkTarget(query.source, primaryMeasure);
  const params: Record<string, string> = {
    from: query.from,
    to: query.to,
    metric: primaryMeasure,
  };
  if (sportType && sportType !== 'all') params.sport = sportType;

  return assertMetricCardBudget({
    kind: 'coach_metric_card',
    schemaVersion: 1,
    archetype: 'time_series_metric',
    metricKey: primaryMeasure,
    sportType,
    title: args.title,
    subtitle: args.subtitle,
    requestedRange: args.horizon.requestedRange,
    resolvedRange: args.horizon.resolvedRange,
    granularity: args.horizon.granularity,
    aggregationMethod: args.horizon.aggregationMethod,
    downsampled: args.horizon.downsampled,
    ...(args.horizon.truncationNote
      ? { truncationNote: args.horizon.truncationNote }
      : {}),
    unitSystem: args.unitSystem ?? 'metric',
    observedAt: args.observedAt,
    kpis,
    deepLink: { target, params },
    provenance: {
      toolName: args.toolName ?? 'present_training_visualization',
      source: query.source,
      fingerprint: args.dataset.fingerprint,
    },
    body: {
      chartVariant,
      valueUnit: measureUnit(primaryMeasure),
      valueFormat: isPace ? 'pace_sec' : 'number',
      yAxisReversed: isPace,
      zeroBaseline: isFlow || isStackedLoad,
      series,
      buckets,
    },
  });
}

export function projectExplorationCard(args: {
  chart: TrainingVisualizationV2;
  horizon?: ResolvedMetricHorizon | null;
  lang?: string;
  observedAt: string;
  unitSystem?: 'metric' | 'imperial';
}): CoachMetricCardPayload | null {
  if (args.horizon?.suppressed) return null;
  const zh = isZh(args.lang);
  const { chart } = args;
  const source = chart.provenance.query.source;

  if (source === 'ZONE_DISTRIBUTION') {
    const panel = chart.panels[0];
    const primary = panel?.series[0];
    const compare = panel?.series[1];
    if (!panel || !primary || !panel.x.categories?.length) return null;
    const total = primary.points.reduce((sum, pt) => sum + (pt.y ?? 0), 0);
    const zoneTypeRaw = (chart.provenance.query as { zoneType?: string })
      ?.zoneType;
    const zoneType: 'PACE' | 'POWER' | 'HEART_RATE' =
      zoneTypeRaw === 'POWER'
        ? 'POWER'
        : zoneTypeRaw === 'PACE'
          ? 'PACE'
          : 'HEART_RATE';
    const isMinutes = panel.y.unit === 'min';
    const segments: ZoneDistributionSegment[] = panel.x.categories
      .slice(0, 7)
      .map((cat, idx) => {
        const val = primary.points[idx]?.y ?? 0;
        const compVal = compare?.points[idx]?.y;
        const pct = isMinutes ? (total > 0 ? (val / total) * 100 : 0) : val;
        const durSec = isMinutes ? Math.round(val * 60) : undefined;
        return {
          order: idx + 1,
          name: cat,
          rangeLabel: '',
          colorToken: ZONE_COLOR_TOKENS[idx % ZONE_COLOR_TOKENS.length],
          ...(durSec !== undefined ? { durationSec: durSec } : {}),
          percent: Number(pct.toFixed(1)),
          ...(typeof compVal === 'number'
            ? { comparisonPercent: Number(compVal.toFixed(1)) }
            : {}),
        };
      });
    const topSeg = segments.reduce(
      (best, seg) => ((seg.percent ?? 0) > (best.percent ?? 0) ? seg : best),
      segments[0],
    );
    const totalDurationSec = isMinutes ? Math.round(total * 60) : undefined;
    const q = chart.provenance.query as {
      from?: string;
      to?: string;
      sportTypes?: string[];
    };
    const target: CoachMetricCardDeepLink['target'] =
      zoneType === 'POWER' ? 'power' : zoneType === 'PACE' ? 'pace' : 'hr';

    return assertMetricCardBudget({
      kind: 'coach_metric_card',
      schemaVersion: 1,
      archetype: 'zone_distribution',
      metricKey:
        zoneType === 'POWER'
          ? 'powerZonesCycling'
          : zoneType === 'PACE'
            ? 'paceZonesRun'
            : 'hrZones',
      sportType: normalizeSportFilter(q.sportTypes?.[0]),
      title: chart.title,
      subtitle: chart.subtitle,
      ...(args.horizon?.requestedRange
        ? { requestedRange: args.horizon.requestedRange }
        : {}),
      ...(args.horizon?.resolvedRange
        ? { resolvedRange: args.horizon.resolvedRange }
        : {}),
      granularity: 'CATEGORY',
      aggregationMethod: 'RECOMPUTED_RATIO',
      downsampled: false,
      ...(args.horizon?.truncationNote
        ? { truncationNote: args.horizon.truncationNote }
        : {}),
      unitSystem: args.unitSystem ?? 'metric',
      observedAt: args.observedAt,
      kpis: [
        ...(totalDurationSec !== undefined
          ? [
              {
                key: 'totalDuration',
                label: zh ? '总时长' : 'Total Time',
                value: totalDurationSec,
                displayValue: formatDurationSec(totalDurationSec),
                priority: 'primary' as const,
              },
            ]
          : []),
        ...(topSeg
          ? [
              {
                key: 'topZone',
                label: zh ? '主要区间' : 'Top Zone',
                value: topSeg.percent ?? null,
                displayValue: `${topSeg.name} ${formatNum(topSeg.percent, 0)}%`,
                colorToken: topSeg.colorToken,
                priority: 'secondary' as const,
              },
            ]
          : []),
      ],
      deepLink: {
        target,
        params: {
          ...(q.from ? { from: q.from } : {}),
          ...(q.to ? { to: q.to } : {}),
          ...(q.sportTypes?.[0] ? { sport: q.sportTypes[0] } : {}),
        },
      },
      provenance: {
        toolName: 'present_training_visualization',
        source: 'ZONES',
        fingerprint: chart.provenance.fingerprint,
      },
      body: {
        mode: 'distribution',
        zoneType,
        ...(totalDurationSec !== undefined ? { totalDurationSec } : {}),
        segments,
      },
    });
  }

  if (source === 'POWER_DURATION') {
    const panel = chart.panels[0];
    const primary = panel?.series[0];
    const compare = panel?.series[1];
    if (!panel || !primary || primary.points.length === 0) return null;
    const anchorSeconds = [5, 15, 30, 60, 180, 300, 1200, 3600];
    const formatSecLabel = (sec: number) =>
      sec >= 60 ? `${Math.round(sec / 60)}m` : `${sec}s`;
    const pickPoint = (pts: typeof primary.points, sec: number) =>
      pts.find((pt) => pt.x === sec) ??
      pts.reduce<(typeof primary.points)[number] | undefined>((closest, pt) => {
        if (pt.y == null) return closest;
        if (!closest)
          return Math.abs(pt.x - sec) <= sec * 0.15 ? pt : undefined;
        return Math.abs(pt.x - sec) < Math.abs(closest.x - sec) ? pt : closest;
      }, undefined);

    const segments = anchorSeconds
      .map((sec) => {
        const pt = pickPoint(primary.points, sec);
        if (!pt || pt.y == null) return null;
        const cmp = compare ? pickPoint(compare.points, sec) : undefined;
        return {
          key: formatSecLabel(sec),
          label: formatSecLabel(sec),
          value: Math.round(pt.y),
          displayValue: `${Math.round(pt.y)} W`,
          ...(cmp?.y != null ? { comparisonValue: Math.round(cmp.y) } : {}),
          colorToken: 'power',
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    if (segments.length === 0) return null;
    const keyAnchors = segments.filter((s) =>
      ['5s', '1m', '5m', '20m'].includes(s.key),
    );
    const q = chart.provenance.query as {
      from?: string;
      to?: string;
      sportTypes?: string[];
    };

    return assertMetricCardBudget({
      kind: 'coach_metric_card',
      schemaVersion: 1,
      archetype: 'curve_profile',
      metricKey: 'powerCurve',
      sportType: normalizeSportFilter(q.sportTypes?.[0]),
      title: chart.title || (zh ? '功率持续曲线' : 'Power Duration Curve'),
      subtitle: chart.subtitle,
      ...(args.horizon?.requestedRange
        ? { requestedRange: args.horizon.requestedRange }
        : {}),
      ...(args.horizon?.resolvedRange
        ? { resolvedRange: args.horizon.resolvedRange }
        : {}),
      granularity: 'CATEGORY',
      aggregationMethod: 'MAX',
      downsampled: false,
      unitSystem: args.unitSystem ?? 'metric',
      observedAt: args.observedAt,
      kpis: (keyAnchors.length ? keyAnchors : segments.slice(0, 4))
        .slice(0, 4)
        .map((s, i) => ({
          key: s.key,
          label: s.label,
          value: s.value,
          displayValue: formatNum(s.value, 0),
          unit: 'W',
          colorToken: 'power',
          priority: i < 2 ? 'primary' : 'secondary',
        })),
      deepLink: {
        target: 'power',
        params: {
          ...(q.from ? { from: q.from } : {}),
          ...(q.to ? { to: q.to } : {}),
          ...(q.sportTypes?.[0] ? { sport: q.sportTypes[0] } : {}),
        },
      },
      provenance: {
        toolName: 'present_training_visualization',
        source: 'POWER_DURATION',
        fingerprint: chart.provenance.fingerprint,
      },
      body: {
        curveVariant: 'area',
        valueUnit: 'W',
        valueFormat: 'number',
        segments,
        ...(compare?.label ? { comparisonLabel: compare.label } : {}),
      },
    });
  }

  return null;
}

const HEALTH_META: Record<
  string,
  {
    zh: string;
    en: string;
    unit: string;
    colorToken: string;
    variant: 'bar' | 'line' | 'area' | 'sleep_stages';
    zeroBaseline: boolean;
    valueFormat: 'number' | 'duration_sec' | 'percent';
  }
> = {
  sleep: {
    zh: '睡眠时长',
    en: 'Sleep',
    unit: 'h',
    colorToken: 'fitness',
    variant: 'bar',
    zeroBaseline: true,
    valueFormat: 'duration_sec',
  },
  hrv: {
    zh: 'HRV 心率变异性',
    en: 'HRV',
    unit: 'ms',
    colorToken: 'recovery',
    variant: 'line',
    zeroBaseline: false,
    valueFormat: 'number',
  },
  restingHeartRate: {
    zh: '静息心率',
    en: 'Resting HR',
    unit: 'bpm',
    colorToken: 'heartRate',
    variant: 'line',
    zeroBaseline: false,
    valueFormat: 'number',
  },
  sleepHeartRate: {
    zh: '睡眠心率',
    en: 'Sleeping HR',
    unit: 'bpm',
    colorToken: 'heartRate',
    variant: 'line',
    zeroBaseline: false,
    valueFormat: 'number',
  },
  stress: {
    zh: '压力指数',
    en: 'Stress',
    unit: '',
    colorToken: 'warning',
    variant: 'area',
    zeroBaseline: true,
    valueFormat: 'number',
  },
  bodyBattery: {
    zh: '身体电量',
    en: 'Body Battery',
    unit: '',
    colorToken: 'recovery',
    variant: 'area',
    zeroBaseline: true,
    valueFormat: 'number',
  },
  spo2: {
    zh: '血氧饱和度 (SpO2)',
    en: 'SpO2',
    unit: '%',
    colorToken: 'speed',
    variant: 'line',
    zeroBaseline: false,
    valueFormat: 'percent',
  },
  steps: {
    zh: '每日步数',
    en: 'Steps',
    unit: '',
    colorToken: 'distance',
    variant: 'bar',
    zeroBaseline: true,
    valueFormat: 'number',
  },
};

export function projectCoachHealthCard(args: {
  health: CoachHealthVisualization;
  horizon: ResolvedMetricHorizon;
  lang?: string;
  unitSystem?: 'metric' | 'imperial';
}): CoachMetricCardPayload | null {
  if (args.horizon.suppressed) return null;
  const zh = isZh(args.lang);
  const { scope, chart, baseline, comparison } = args.health;
  const meta = HEALTH_META[scope.metric] ?? HEALTH_META.hrv;
  const rawPoints = chart?.points ?? [];
  if (rawPoints.length === 0 && args.health.value === null) return null;

  const isSleep = scope.metric === 'sleep';
  const hasStages =
    isSleep &&
    args.horizon.allowSleepStages &&
    rawPoints.some(
      (p) => (p.deep ?? 0) > 0 || (p.core ?? 0) > 0 || (p.rem ?? 0) > 0,
    );

  let buckets: TimeSeriesMetricBucket[];
  let series: TimeSeriesMetricSeries[];
  let chartVariant: 'bar' | 'line' | 'area' | 'sleep_stages' = meta.variant;

  if (hasStages) {
    chartVariant = 'sleep_stages';
    series = [
      {
        key: 'deep',
        label: zh ? '深睡' : 'Deep',
        colorToken: 'fitness',
        role: 'stack',
      },
      {
        key: 'core',
        label: zh ? '核心' : 'Core',
        colorToken: 'speed',
        role: 'stack',
      },
      { key: 'rem', label: 'REM', colorToken: 'form', role: 'stack' },
      {
        key: 'awake',
        label: zh ? '清醒' : 'Awake',
        colorToken: 'warning',
        role: 'stack',
      },
    ];
    buckets = rawPoints.map((pt) => ({
      key: pt.date,
      label: `${pt.date.slice(5, 7)}/${pt.date.slice(8, 10)}`,
      values: {
        deep: pt.deep != null ? Math.round(pt.deep / 60) : null,
        core: pt.core != null ? Math.round(pt.core / 60) : null,
        rem: pt.rem != null ? Math.round(pt.rem / 60) : null,
        awake: pt.awake != null ? Math.round(pt.awake / 60) : null,
      },
    }));
  } else {
    series = [
      {
        key: scope.metric,
        label: zh ? meta.zh : meta.en,
        colorToken: meta.colorToken,
        role: 'primary',
      },
    ];
    const gran = args.horizon.granularity === 'WEEK' ? 'WEEK' : 'DAY';
    const aggregated = aggregateNumericSeriesByPeriod({
      points: rawPoints.map((pt) => ({
        date: pt.date,
        value: pt.value ?? null,
      })),
      granularity: gran,
      method: 'MEAN',
      missingAsZero: false,
    });
    buckets = aggregated.map((b) => ({
      key: b.key,
      label: b.label,
      values: { [scope.metric]: b.value },
    }));
  }

  const displayPrimary = isSleep
    ? formatDurationSec(args.health.value)
    : formatNum(args.health.value, scope.metric === 'steps' ? 0 : 1);

  const kpis: CoachMetricCardKpi[] = [
    {
      key: scope.metric,
      label:
        scope.mode === 'AVERAGE' || scope.mode === 'TREND'
          ? zh
            ? '阶段均值'
            : 'Period Mean'
          : zh
            ? '最新'
            : 'Latest',
      value: args.health.value,
      displayValue: displayPrimary,
      unit: isSleep ? undefined : meta.unit || undefined,
      colorToken: meta.colorToken,
      priority: 'primary',
    },
    ...(baseline
      ? [
          {
            key: 'baseline',
            label: zh ? '28天基线' : '28d Baseline',
            value: baseline.center,
            displayValue: `${formatNum(baseline.lower, 0)}–${formatNum(baseline.upper, 0)}`,
            unit: meta.unit || undefined,
            colorToken: 'recovery',
            priority: 'secondary' as const,
          },
        ]
      : []),
    ...(comparison?.value != null
      ? [
          {
            key: 'comparison',
            label: zh ? '对比期' : 'Comparison',
            value: comparison.value,
            displayValue: isSleep
              ? formatDurationSec(comparison.value)
              : formatNum(comparison.value, 1),
            unit: isSleep ? undefined : meta.unit || undefined,
            priority: 'secondary' as const,
          },
        ]
      : []),
  ];

  const coverage = computeMetricCoverage(
    args.health.knownDays,
    args.horizon.days,
    'days',
  );
  const coverageNote = buildCoverageNote(coverage, args.lang);
  const truncationNote =
    [args.horizon.truncationNote, coverageNote].filter(Boolean).join(' · ') ||
    undefined;

  const baselineBand =
    baseline && args.horizon.allowBaselineBand && !isSleep
      ? {
          low: baseline.lower,
          high: baseline.upper,
          label: zh ? '28天基线' : '28d Baseline',
        }
      : undefined;

  return assertMetricCardBudget({
    kind: 'coach_metric_card',
    schemaVersion: 1,
    archetype: 'time_series_metric',
    metricKey: scope.metric,
    title: zh ? meta.zh : meta.en,
    subtitle:
      [scope.provider, scope.hrvType].filter(Boolean).join(' · ') || undefined,
    requestedRange: args.horizon.requestedRange,
    resolvedRange: args.horizon.resolvedRange,
    granularity: args.horizon.granularity,
    aggregationMethod: args.horizon.aggregationMethod,
    downsampled: args.horizon.downsampled,
    ...(truncationNote ? { truncationNote } : {}),
    coverage,
    unitSystem: args.unitSystem ?? 'metric',
    observedAt: args.health.observedAt,
    kpis,
    deepLink: {
      target: 'health',
      params: {
        metric: scope.metric,
        from: scope.from,
        to: scope.to,
        ...(args.health.date ? { date: args.health.date } : {}),
      },
    },
    provenance: {
      toolName: 'present_coach_health',
      source: 'HEALTH',
      ...(scope.provider ? { provider: scope.provider } : {}),
      fingerprint: args.health.fingerprint.slice(0, 24),
    },
    body: {
      chartVariant,
      valueUnit: hasStages ? 'min' : meta.unit,
      valueFormat: hasStages ? 'number' : meta.valueFormat,
      zeroBaseline: meta.zeroBaseline,
      series,
      buckets,
      ...(baselineBand ? { baselineBand } : {}),
    },
  });
}

export interface StrengthSummaryData {
  metric: 'totalVolumeKg' | 'sessions' | 'totalSets';
  from: string;
  to: string;
  days: number;
  current: {
    sessions: number;
    totalSets: number;
    warmupSets: number;
    workingSets: number;
    failureSets: number;
    totalReps: number;
    totalVolumeKg: number;
    durationSeconds: number;
  };
  previous: {
    sessions: number;
    totalSets: number;
    warmupSets: number;
    workingSets: number;
    failureSets: number;
    totalReps: number;
    totalVolumeKg: number;
    durationSeconds: number;
  };
  daily: Array<{
    date: string;
    sessions: number;
    totalSets: number;
    warmupSets: number;
    workingSets: number;
    failureSets: number;
    totalReps: number;
    totalVolumeKg: number;
    durationSeconds: number;
  }>;
}

export function projectStrengthSummaryCard(args: {
  data: StrengthSummaryData;
  horizon: ResolvedMetricHorizon;
  lang?: string;
  observedAt: string;
  unitSystem?: 'metric' | 'imperial';
}): CoachMetricCardPayload | null {
  if (args.horizon.suppressed) return null;
  const zh = isZh(args.lang);
  const { metric, current, previous, daily } = args.data;
  const gran =
    args.horizon.granularity === 'MONTH'
      ? 'MONTH'
      : args.horizon.granularity === 'WEEK'
        ? 'WEEK'
        : 'DAY';

  const isSets = metric === 'totalSets';
  const isSessions = metric === 'sessions';
  const title = isSets
    ? zh
      ? '力量总组数'
      : 'Strength Sets'
    : isSessions
      ? zh
        ? '力量训练次数'
        : 'Strength Sessions'
      : zh
        ? '力量总容量'
        : 'Strength Volume';

  let series: TimeSeriesMetricSeries[];
  let buckets: TimeSeriesMetricBucket[];
  if (isSets) {
    series = [
      {
        key: 'warmup',
        label: zh ? '热身组' : 'Warmup',
        colorToken: 'fitness',
        role: 'stack',
      },
      {
        key: 'working',
        label: zh ? '正式组' : 'Working',
        colorToken: 'fatigue',
        role: 'stack',
      },
      {
        key: 'failure',
        label: zh ? '力竭组' : 'Failure',
        colorToken: 'warning',
        role: 'stack',
      },
    ];
    const warm = aggregateNumericSeriesByPeriod({
      points: daily.map((d) => ({ date: d.date, value: d.warmupSets })),
      granularity: gran,
      method: 'SUM',
      missingAsZero: true,
    });
    const work = aggregateNumericSeriesByPeriod({
      points: daily.map((d) => ({ date: d.date, value: d.workingSets })),
      granularity: gran,
      method: 'SUM',
      missingAsZero: true,
    });
    const fail = aggregateNumericSeriesByPeriod({
      points: daily.map((d) => ({ date: d.date, value: d.failureSets })),
      granularity: gran,
      method: 'SUM',
      missingAsZero: true,
    });
    buckets = warm.map((w, idx) => ({
      key: w.key,
      label: w.label,
      values: {
        warmup: w.value ?? 0,
        working: work[idx]?.value ?? 0,
        failure: fail[idx]?.value ?? 0,
      },
    }));
  } else {
    series = [
      {
        key: metric,
        label: title,
        colorToken: isSessions ? 'recovery' : 'warning',
        role: 'primary',
      },
    ];
    const agg = aggregateNumericSeriesByPeriod({
      points: daily.map((d) => ({
        date: d.date,
        value: isSessions ? d.sessions : d.totalVolumeKg,
      })),
      granularity: gran,
      method: 'SUM',
      missingAsZero: true,
    });
    buckets = agg.map((b) => ({
      key: b.key,
      label: b.label,
      values: { [metric]: b.value ?? 0 },
    }));
  }

  const primaryCurr = isSets
    ? current.totalSets
    : isSessions
      ? current.sessions
      : current.totalVolumeKg;
  const primaryPrev = isSets
    ? previous.totalSets
    : isSessions
      ? previous.sessions
      : previous.totalVolumeKg;
  const delta = formatDeltaPct(primaryCurr, primaryPrev);

  const kpis: CoachMetricCardKpi[] = [
    {
      key: metric,
      label: title,
      value: primaryCurr,
      displayValue: Math.round(primaryCurr).toLocaleString('en-US'),
      unit: isSets
        ? zh
          ? '组'
          : 'sets'
        : isSessions
          ? zh
            ? '次'
            : ''
          : 'kg',
      colorToken: isSessions ? 'recovery' : 'warning',
      deltaText: delta.text,
      deltaTone: delta.tone,
      priority: 'primary',
    },
    ...(isSets
      ? [
          {
            key: 'working',
            label: zh ? '正式组' : 'Working',
            value: current.workingSets,
            displayValue: String(current.workingSets),
            colorToken: 'fatigue',
            priority: 'secondary' as const,
          },
          {
            key: 'failure',
            label: zh ? '力竭组' : 'Failure',
            value: current.failureSets,
            displayValue: String(current.failureSets),
            colorToken: 'warning',
            priority: 'secondary' as const,
          },
        ]
      : [
          {
            key: 'sets',
            label: zh ? '总组数' : 'Sets',
            value: current.totalSets,
            displayValue: String(current.totalSets),
            priority: 'secondary' as const,
          },
          {
            key: 'duration',
            label: zh ? '累计时长' : 'Duration',
            value: current.durationSeconds,
            displayValue: formatDurationSec(current.durationSeconds),
            priority: 'secondary' as const,
          },
        ]),
  ];

  return assertMetricCardBudget({
    kind: 'coach_metric_card',
    schemaVersion: 1,
    archetype: 'time_series_metric',
    metricKey: metric,
    sportType: 'STRENGTH',
    title,
    requestedRange: args.horizon.requestedRange,
    resolvedRange: args.horizon.resolvedRange,
    granularity: args.horizon.granularity,
    aggregationMethod: 'SUM',
    downsampled: args.horizon.downsampled,
    ...(args.horizon.truncationNote
      ? { truncationNote: args.horizon.truncationNote }
      : {}),
    unitSystem: args.unitSystem ?? 'metric',
    observedAt: args.observedAt,
    kpis,
    deepLink: {
      target: 'activities_stats',
      params: {
        from: args.data.from,
        to: args.data.to,
        sport: 'STRENGTH',
        metric,
      },
    },
    provenance: {
      toolName: 'strength.summary',
      source: 'STRENGTH',
      fingerprint: fingerprintOf({
        metric,
        from: args.data.from,
        to: args.data.to,
        current,
      }),
    },
    body: {
      chartVariant: isSets ? 'stacked_bar' : 'bar',
      valueUnit: isSets ? (zh ? '组' : 'sets') : isSessions ? '' : 'kg',
      valueFormat: 'number',
      zeroBaseline: true,
      series,
      buckets,
    },
  });
}

export function projectCompareBlocksCard(args: {
  output: {
    periodA: {
      from: string;
      to: string;
      days: number;
      totalLoad: number;
      activeDays: number;
    };
    periodB: {
      from: string;
      to: string;
      days: number;
      totalLoad: number;
      activeDays: number;
    };
    delta: { totalLoad: number; activeDays: number; avgDailyLoad: number };
  };
  lang?: string;
  observedAt: string;
  unitSystem?: 'metric' | 'imperial';
}): CoachMetricCardPayload {
  const zh = isZh(args.lang);
  const { periodA, periodB } = args.output;
  const avgA = periodA.totalLoad / Math.max(periodA.days, 1);
  const avgB = periodB.totalLoad / Math.max(periodB.days, 1);
  const loadDelta = formatDeltaPct(periodB.totalLoad, periodA.totalLoad);
  const activeDelta = formatDeltaPct(periodB.activeDays, periodA.activeDays);
  const avgDelta = formatDeltaPct(avgB, avgA);

  return assertMetricCardBudget({
    kind: 'coach_metric_card',
    schemaVersion: 1,
    archetype: 'period_comparison',
    metricKey: 'compareBlocks',
    title: zh ? '阶段训练负荷对比' : 'Training Block Comparison',
    subtitle: `${periodA.from}..${periodA.to} vs ${periodB.from}..${periodB.to}`,
    granularity: 'CATEGORY',
    aggregationMethod: 'SUM',
    downsampled: false,
    unitSystem: args.unitSystem ?? 'metric',
    observedAt: args.observedAt,
    kpis: [
      {
        key: 'totalLoad',
        label: zh ? '阶段 B 总负荷' : 'Period B Load',
        value: periodB.totalLoad,
        displayValue: formatNum(periodB.totalLoad, 0),
        unit: 'TSS',
        deltaText: loadDelta.text,
        deltaTone: loadDelta.tone,
        colorToken: 'actual',
        priority: 'primary',
      },
      {
        key: 'activeDays',
        label: zh ? '活跃天数' : 'Active Days',
        value: periodB.activeDays,
        displayValue: `${periodB.activeDays}/${periodB.days}`,
        deltaText: activeDelta.text,
        deltaTone: activeDelta.tone,
        priority: 'secondary',
      },
    ],
    deepLink: {
      target: 'pmc',
      params: { from: periodB.from, to: periodB.to },
    },
    provenance: {
      toolName: 'compare.blocks',
      source: 'PMC',
      fingerprint: fingerprintOf(args.output),
    },
    body: {
      comparisonVariant: 'diverging_delta',
      periods: [
        {
          key: 'A',
          label: zh ? '阶段 A' : 'Period A',
          rangeLabel: `${periodA.from} – ${periodA.to}`,
          colorToken: 'muted',
        },
        {
          key: 'B',
          label: zh ? '阶段 B' : 'Period B',
          rangeLabel: `${periodB.from} – ${periodB.to}`,
          colorToken: 'fitness',
        },
      ],
      rows: [
        {
          key: 'totalLoad',
          label: zh ? '总负荷 (TSS)' : 'Total Load (TSS)',
          values: {
            A: {
              raw: periodA.totalLoad,
              display: formatNum(periodA.totalLoad, 0),
            },
            B: {
              raw: periodB.totalLoad,
              display: formatNum(periodB.totalLoad, 0),
            },
          },
          deltaRatio: loadDelta.ratio,
          deltaDisplay: loadDelta.text,
          deltaTone: loadDelta.tone,
        },
        {
          key: 'avgDailyLoad',
          label: zh ? '日均负荷' : 'Avg Daily Load',
          values: {
            A: { raw: Number(avgA.toFixed(1)), display: formatNum(avgA, 1) },
            B: { raw: Number(avgB.toFixed(1)), display: formatNum(avgB, 1) },
          },
          deltaRatio: avgDelta.ratio,
          deltaDisplay: avgDelta.text,
          deltaTone: avgDelta.tone,
        },
        {
          key: 'activeDays',
          label: zh ? '活跃天数' : 'Active Days',
          values: {
            A: { raw: periodA.activeDays, display: `${periodA.activeDays}d` },
            B: { raw: periodB.activeDays, display: `${periodB.activeDays}d` },
          },
          deltaRatio: activeDelta.ratio,
          deltaDisplay: activeDelta.text,
          deltaTone: activeDelta.tone,
        },
      ],
    },
  });
}

export function projectBestsSummaryCard(args: {
  output: {
    sportType: string;
    mode: 'distance' | 'time';
    range: { from?: string; to?: string };
    items: Array<{
      key: string;
      paceSec: number;
      timeSec: number;
      paceBaseM: number;
      activityTime?: string;
    }>;
  };
  lang?: string;
  observedAt: string;
  unitSystem?: 'metric' | 'imperial';
}): CoachMetricCardPayload | null {
  if (!args.output.items.length) return null;
  const zh = isZh(args.lang);
  const unit = args.output.sportType === 'SWIM' ? '/100m' : '/km';
  const segments = args.output.items.slice(0, 10).map((item) => ({
    key: item.key,
    label: item.key,
    value: Math.round(item.paceSec),
    displayValue: `${formatPace(item.paceSec)}${unit}`,
    accessoryText: item.activityTime?.slice(0, 10),
    colorToken: 'speed',
  }));

  return assertMetricCardBudget({
    kind: 'coach_metric_card',
    schemaVersion: 1,
    archetype: 'curve_profile',
    metricKey: 'paceCurve',
    sportType: normalizeSportFilter(args.output.sportType),
    title: zh ? '最佳配速成绩曲线' : 'Best Pace Performance Curve',
    subtitle:
      args.output.range.from && args.output.range.to
        ? `${args.output.range.from} – ${args.output.range.to}`
        : undefined,
    granularity: 'CATEGORY',
    aggregationMethod: 'MIN',
    downsampled: false,
    unitSystem: args.unitSystem ?? 'metric',
    observedAt: args.observedAt,
    kpis: segments.slice(0, 4).map((seg, i) => ({
      key: seg.key,
      label: seg.label,
      value: seg.value,
      displayValue: formatPace(seg.value),
      unit,
      colorToken: 'speed',
      priority: i < 2 ? 'primary' : 'secondary',
    })),
    deepLink: {
      target: 'best_distance',
      params: {
        sport: args.output.sportType,
        ...(args.output.range.from ? { from: args.output.range.from } : {}),
        ...(args.output.range.to ? { to: args.output.range.to } : {}),
      },
    },
    provenance: {
      toolName: 'bests.summary',
      source: 'BESTS',
      fingerprint: fingerprintOf(args.output),
    },
    body: {
      curveVariant: 'area',
      yAxisReversed: true,
      valueUnit: unit,
      valueFormat: 'pace_sec',
      segments,
    },
  });
}

export function projectMetricHistoryCard(args: {
  output: {
    metric: string;
    sportType?: string;
    unit?: string;
    range: { from?: string; to?: string };
    summary: {
      count: number;
      start?: { date: string; value: number };
      latest?: { date: string; value: number };
      deltaFromStart?: number;
      deltaFromStartPct?: number;
    };
    points: Array<{ date: string; value: number }>;
  };
  horizon?: ResolvedMetricHorizon | null;
  lang?: string;
  observedAt: string;
  unitSystem?: 'metric' | 'imperial';
}): CoachMetricCardPayload | null {
  if (args.horizon?.suppressed || args.output.points.length === 0) return null;
  const zh = isZh(args.lang);
  const gran =
    args.horizon?.granularity === 'MONTH'
      ? 'MONTH'
      : args.horizon?.granularity === 'WEEK'
        ? 'WEEK'
        : 'DAY';
  const method = /weight/i.test(args.output.metric) ? 'MEAN' : 'END_OF_PERIOD';
  const agg = aggregateNumericSeriesByPeriod({
    points: args.output.points.map((p) => ({
      date: p.date.slice(0, 10),
      value: p.value,
    })),
    granularity: gran,
    method,
    missingAsZero: false,
  });

  const latest = args.output.summary.latest;
  const deltaPct = args.output.summary.deltaFromStartPct;
  const isPace = /tp|cs|pace/i.test(args.output.metric);

  return assertMetricCardBudget({
    kind: 'coach_metric_card',
    schemaVersion: 1,
    archetype: 'time_series_metric',
    metricKey: args.output.metric,
    sportType: normalizeSportFilter(args.output.sportType),
    title: zh
      ? `${args.output.metric.toUpperCase()} 趋势`
      : `${args.output.metric.toUpperCase()} History`,
    ...(args.horizon?.requestedRange
      ? { requestedRange: args.horizon.requestedRange }
      : {}),
    ...(args.horizon?.resolvedRange
      ? { resolvedRange: args.horizon.resolvedRange }
      : {}),
    granularity: args.horizon?.granularity ?? 'DAY',
    aggregationMethod: method,
    downsampled: args.horizon?.downsampled ?? false,
    ...(args.horizon?.truncationNote
      ? { truncationNote: args.horizon.truncationNote }
      : {}),
    unitSystem: args.unitSystem ?? 'metric',
    observedAt: args.observedAt,
    kpis: [
      {
        key: 'latest',
        label: zh ? '最新' : 'Latest',
        value: latest?.value ?? null,
        displayValue: isPace
          ? formatPace(latest?.value)
          : formatNum(latest?.value, 1),
        unit: args.output.unit,
        colorToken: 'fitness',
        deltaText:
          deltaPct != null
            ? `${deltaPct > 0 ? '+' : ''}${formatNum(deltaPct, 1)}%`
            : undefined,
        deltaTone:
          deltaPct == null
            ? undefined
            : deltaPct > 0
              ? 'positive'
              : deltaPct < 0
                ? 'negative'
                : 'neutral',
        priority: 'primary',
      },
      {
        key: 'count',
        label: zh ? '记录点' : 'Records',
        value: args.output.summary.count,
        displayValue: String(args.output.summary.count),
        priority: 'secondary',
      },
    ],
    deepLink: {
      target: 'fitness_metric',
      params: {
        metric: args.output.metric,
        ...(args.output.sportType ? { sport: args.output.sportType } : {}),
        ...(args.output.range.from ? { from: args.output.range.from } : {}),
        ...(args.output.range.to ? { to: args.output.range.to } : {}),
      },
    },
    provenance: {
      toolName: 'metric.history',
      source: 'METRICS',
      fingerprint: fingerprintOf(args.output),
    },
    body: {
      chartVariant: 'line',
      valueUnit: args.output.unit ?? '',
      valueFormat: isPace ? 'pace_sec' : 'number',
      yAxisReversed: isPace,
      zeroBaseline: false,
      series: [
        {
          key: args.output.metric,
          label: args.output.metric.toUpperCase(),
          colorToken: 'fitness',
          role: 'primary',
        },
      ],
      buckets: agg.map((b) => ({
        key: b.key,
        label: b.label,
        values: { [args.output.metric]: b.value },
      })),
    },
  });
}

export function projectMetricCompareCard(args: {
  output: {
    metric: string;
    unit?: string;
    sportType: string | null;
    manualCurrent: { value: number; recordedAt: string | null } | null;
    automaticCurrent: { value: number; recordedAt: string | null } | null;
    estimatedCurrent: { value: number; recordedAt: string | null } | null;
    effectiveCurrent: number | null;
    effectiveSource: 'MANUAL' | 'AUTO' | 'ESTIMATED' | null;
  };
  lang?: string;
  observedAt: string;
  unitSystem?: 'metric' | 'imperial';
}): CoachMetricCardPayload {
  const zh = isZh(args.lang);
  const { output } = args;
  const unit = output.unit ?? '';
  const fmt = (v?: number | null) =>
    v == null ? '—' : `${formatNum(v, 1)}${unit ? ` ${unit}` : ''}`;

  return assertMetricCardBudget({
    kind: 'coach_metric_card',
    schemaVersion: 1,
    archetype: 'period_comparison',
    metricKey: output.metric,
    sportType: normalizeSportFilter(output.sportType),
    title: zh
      ? `${output.metric.toUpperCase()} 多源对照`
      : `${output.metric.toUpperCase()} Source Comparison`,
    granularity: 'CATEGORY',
    aggregationMethod: 'NONE',
    downsampled: false,
    unitSystem: args.unitSystem ?? 'metric',
    observedAt: args.observedAt,
    kpis: [
      {
        key: 'effective',
        label: zh ? '当前生效' : 'Effective',
        value: output.effectiveCurrent,
        displayValue: formatNum(output.effectiveCurrent, 1),
        unit: unit || undefined,
        colorToken: 'fitness',
        priority: 'primary',
      },
      ...(output.effectiveSource
        ? [
            {
              key: 'source',
              label: zh ? '权威来源' : 'Source',
              value: null,
              displayValue: output.effectiveSource,
              priority: 'secondary' as const,
            },
          ]
        : []),
    ],
    deepLink: {
      target: 'fitness_metric',
      params: {
        metric: output.metric,
        ...(output.sportType ? { sport: output.sportType } : {}),
      },
    },
    provenance: {
      toolName: 'metric.compare',
      source: 'METRICS',
      fingerprint: fingerprintOf(output),
    },
    body: {
      comparisonVariant: 'source_compare',
      periods: [
        { key: 'MANUAL', label: zh ? '手动' : 'Manual', colorToken: 'fitness' },
        {
          key: 'AUTO',
          label: zh ? '自动应用' : 'Auto',
          colorToken: 'recovery',
        },
        {
          key: 'ESTIMATED',
          label: zh ? '算法估算' : 'Estimated',
          colorToken: 'warning',
        },
      ],
      rows: [
        {
          key: output.metric,
          label: output.metric.toUpperCase(),
          values: {
            MANUAL: {
              raw: output.manualCurrent?.value ?? null,
              display: fmt(output.manualCurrent?.value),
            },
            AUTO: {
              raw: output.automaticCurrent?.value ?? null,
              display: fmt(output.automaticCurrent?.value),
            },
            ESTIMATED: {
              raw: output.estimatedCurrent?.value ?? null,
              display: fmt(output.estimatedCurrent?.value),
            },
          },
          effectiveKey: output.effectiveSource ?? undefined,
        },
      ],
    },
  });
}

export function projectMetricForecastCard(args: {
  output: VdotForecastResult;
  lang?: string;
  observedAt: string;
  unitSystem?: 'metric' | 'imperial';
}): CoachMetricCardPayload | null {
  if (args.output.status !== 'READY' || !args.output.forecasts?.length) {
    return null;
  }
  const zh = isZh(args.lang);
  const buckets: TimeSeriesMetricBucket[] = args.output.forecasts.map((w) => ({
    key: w.endDate,
    label: `W+${w.week}`,
    values: { forecast: Number(w.point.toFixed(1)) },
    ciLow: Number(w.lower80.toFixed(1)),
    ciHigh: Number(w.upper80.toFixed(1)),
  }));
  const finalWeek = args.output.forecasts.at(-1);
  const current = args.output.estimatedCurrentLevel;
  const delta =
    current != null && finalWeek
      ? Number((finalWeek.point - current).toFixed(1))
      : null;

  return assertMetricCardBudget({
    kind: 'coach_metric_card',
    schemaVersion: 1,
    archetype: 'time_series_metric',
    metricKey: 'vo2Max',
    sportType: 'RUN',
    title: zh ? 'VO2max 4 周趋势预测' : '4-Week VO2max Forecast',
    subtitle:
      args.output.intervalKind === 'CALIBRATED_80'
        ? zh
          ? '80% 校准预测区间'
          : 'Calibrated 80% interval'
        : zh
          ? '模型参考区间'
          : 'Model reference range',
    granularity: 'WEEK',
    aggregationMethod: 'NONE',
    downsampled: false,
    unitSystem: args.unitSystem ?? 'metric',
    observedAt: args.observedAt,
    kpis: [
      {
        key: 'forecast4w',
        label: zh ? '4 周后预计' : '+4w Forecast',
        value: finalWeek?.point ?? null,
        displayValue: formatNum(finalWeek?.point, 1),
        unit: 'ml/kg/min',
        colorToken: 'fitness',
        deltaText:
          delta != null
            ? `${delta > 0 ? '+' : ''}${formatNum(delta, 1)}`
            : undefined,
        deltaTone:
          delta == null
            ? undefined
            : delta > 0
              ? 'positive'
              : delta < 0
                ? 'negative'
                : 'neutral',
        priority: 'primary',
      },
      ...(current != null
        ? [
            {
              key: 'current',
              label: zh ? '当前值' : 'Current',
              value: current,
              displayValue: formatNum(current, 1),
              priority: 'secondary' as const,
            },
          ]
        : []),
    ],
    deepLink: {
      target: 'fitness_metric',
      params: { metricKey: 'vo2Max', metric: 'vo2Max' },
    },
    provenance: {
      toolName: 'metric.forecast',
      source: 'METRICS',
      fingerprint: fingerprintOf({
        current,
        weeks: args.output.forecasts,
      }),
    },
    body: {
      chartVariant: 'line',
      valueUnit: 'ml/kg/min',
      valueFormat: 'number',
      zeroBaseline: false,
      series: [
        {
          key: 'forecast',
          label: zh ? '预测值' : 'Forecast',
          colorToken: 'fitness',
          role: 'forecast',
        },
      ],
      buckets,
    },
  });
}

export function projectTrainingWeekSummaryCard(args: {
  output: {
    sportType?: string;
    week: { from: string; to: string };
    summary: {
      totalLoad: number;
      activityCount: number;
      totalDurationMin: number;
      totalDistanceKm: number;
      CTL?: number;
      TSB?: number;
    };
    comparison: {
      previousWeek: {
        from: string;
        to: string;
        totalLoad: number;
        activityCount: number;
        totalDurationMin: number;
        totalDistanceKm: number;
      };
    };
  };
  lang?: string;
  observedAt: string;
  unitSystem?: 'metric' | 'imperial';
}): CoachMetricCardPayload {
  const zh = isZh(args.lang);
  const { week, summary, comparison } = args.output;
  const prev = comparison.previousWeek;
  const loadD = formatDeltaPct(summary.totalLoad, prev.totalLoad);
  const distD = formatDeltaPct(summary.totalDistanceKm, prev.totalDistanceKm);
  const durD = formatDeltaPct(summary.totalDurationMin, prev.totalDurationMin);
  const cntD = formatDeltaPct(summary.activityCount, prev.activityCount);

  return assertMetricCardBudget({
    kind: 'coach_metric_card',
    schemaVersion: 1,
    archetype: 'period_comparison',
    metricKey: 'weekSummary',
    sportType: normalizeSportFilter(args.output.sportType),
    title: zh ? '自然周训练汇总对比' : 'Weekly Training Summary',
    subtitle: `${week.from} – ${week.to}`,
    requestedRange: { from: week.from, to: week.to, days: 7 },
    resolvedRange: { from: week.from, to: week.to, days: 7 },
    granularity: 'WEEK',
    aggregationMethod: 'SUM',
    downsampled: false,
    unitSystem: args.unitSystem ?? 'metric',
    observedAt: args.observedAt,
    kpis: [
      {
        key: 'load',
        label: zh ? '本周负荷' : 'Week Load',
        value: summary.totalLoad,
        displayValue: formatNum(summary.totalLoad, 0),
        unit: 'TSS',
        deltaText: loadD.text,
        deltaTone: loadD.tone,
        colorToken: 'actual',
        priority: 'primary',
      },
      {
        key: 'distance',
        label: zh ? '距离' : 'Distance',
        value: summary.totalDistanceKm,
        displayValue: formatNum(summary.totalDistanceKm, 1),
        unit: 'km',
        deltaText: distD.text,
        deltaTone: distD.tone,
        priority: 'primary',
      },
      {
        key: 'duration',
        label: zh ? '时长' : 'Duration',
        value: summary.totalDurationMin,
        displayValue: formatDurationSec(summary.totalDurationMin * 60),
        priority: 'secondary',
      },
    ],
    deepLink: {
      target: 'activities_stats',
      params: {
        from: week.from,
        to: week.to,
        ...(args.output.sportType ? { sport: args.output.sportType } : {}),
      },
    },
    provenance: {
      toolName: 'training.weekSummary',
      source: 'ACTIVITIES',
      fingerprint: fingerprintOf({ week, summary, prev }),
    },
    body: {
      comparisonVariant: 'diverging_delta',
      periods: [
        {
          key: 'prev',
          label: zh ? '上周' : 'Prev Week',
          rangeLabel: `${prev.from} – ${prev.to}`,
        },
        {
          key: 'curr',
          label: zh ? '本周' : 'This Week',
          rangeLabel: `${week.from} – ${week.to}`,
          colorToken: 'fitness',
        },
      ],
      rows: [
        {
          key: 'load',
          label: zh ? '总负荷' : 'Total Load',
          values: {
            prev: {
              raw: prev.totalLoad,
              display: `${formatNum(prev.totalLoad, 0)} TSS`,
            },
            curr: {
              raw: summary.totalLoad,
              display: `${formatNum(summary.totalLoad, 0)} TSS`,
            },
          },
          deltaRatio: loadD.ratio,
          deltaDisplay: loadD.text,
          deltaTone: loadD.tone,
        },
        {
          key: 'distance',
          label: zh ? '总距离' : 'Distance',
          values: {
            prev: {
              raw: prev.totalDistanceKm,
              display: `${formatNum(prev.totalDistanceKm, 1)} km`,
            },
            curr: {
              raw: summary.totalDistanceKm,
              display: `${formatNum(summary.totalDistanceKm, 1)} km`,
            },
          },
          deltaRatio: distD.ratio,
          deltaDisplay: distD.text,
          deltaTone: distD.tone,
        },
        {
          key: 'duration',
          label: zh ? '总时长' : 'Duration',
          values: {
            prev: {
              raw: prev.totalDurationMin,
              display: formatDurationSec(prev.totalDurationMin * 60),
            },
            curr: {
              raw: summary.totalDurationMin,
              display: formatDurationSec(summary.totalDurationMin * 60),
            },
          },
          deltaRatio: durD.ratio,
          deltaDisplay: durD.text,
          deltaTone: durD.tone,
        },
        {
          key: 'sessions',
          label: zh ? '训练次数' : 'Sessions',
          values: {
            prev: {
              raw: prev.activityCount,
              display: String(prev.activityCount),
            },
            curr: {
              raw: summary.activityCount,
              display: String(summary.activityCount),
            },
          },
          deltaRatio: cntD.ratio,
          deltaDisplay: cntD.text,
          deltaTone: cntD.tone,
        },
      ],
    },
  });
}

export const READINESS_STALE_OBSERVATION_DAYS = 7;

export function readinessObservationAgeDays(
  asOf: string | null | undefined,
  latestAvailableDate: string | null | undefined,
): number | null {
  if (!asOf || !latestAvailableDate) return null;
  const asOfMs = Date.parse(`${asOf.slice(0, 10)}T00:00:00Z`);
  const obsMs = Date.parse(`${latestAvailableDate.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(asOfMs) || !Number.isFinite(obsMs)) return null;
  return Math.max(0, Math.round((asOfMs - obsMs) / 86_400_000));
}

export function projectTrainingReadinessCard(args: {
  output: {
    asOf: string;
    latestAvailableDate?: string | null;
    sportType?: string;
    dataMaturity?: PmcDataMaturity;
    acRatioSuppressedReason?: AcRatioSuppressionReason;
    current: { ATL?: number; CTL?: number; TSB?: number; AC_ratio?: number };
    windows: {
      last7: { totalLoad: number; activeDays: number };
      last28: { totalLoad: number; activeDays: number };
    };
  };
  lang?: string;
  observedAt: string;
  unitSystem?: 'metric' | 'imperial';
}): CoachMetricCardPayload {
  const zh = isZh(args.lang);
  const { current, windows } = args.output;
  const isColdStartBaseline =
    args.output.acRatioSuppressedReason === 'COLD_START_LOW_CTL' ||
    args.output.dataMaturity === 'SPARSE' ||
    args.output.dataMaturity === 'ZERO' ||
    (typeof current.CTL === 'number' &&
      Number.isFinite(current.CTL) &&
      current.CTL > 0 &&
      current.CTL < ACWR_MIN_RELIABLE_CTL);
  const acwr = isColdStartBaseline ? undefined : current.AC_ratio;
  const hasGauge = typeof acwr === 'number' && Number.isFinite(acwr);
  const acZone = hasGauge ? classifyAcRatioZone(acwr) : null;
  const gaugeTone: 'optimal' | 'warning' | 'danger' | 'neutral' = !acZone
    ? 'neutral'
    : acZone === 'danger'
      ? 'danger'
      : acZone === 'high' || acZone === 'low'
        ? 'warning'
        : 'optimal';
  const gaugeLabel = !acZone
    ? ''
    : acZone === 'danger'
      ? zh
        ? '高过载风险 (>1.5)'
        : 'High overload (>1.5)'
      : acZone === 'high'
        ? zh
          ? '负荷偏高 (1.3–1.5)'
          : 'Elevated (1.3–1.5)'
        : acZone === 'low'
          ? zh
            ? '负荷偏低 (<0.8)'
            : 'Undertraining (<0.8)'
          : zh
            ? '最佳甜区 (0.8–1.3)'
            : 'Sweet spot (0.8–1.3)';

  const observationDate = args.output.latestAvailableDate?.trim() || null;
  const ageDays = readinessObservationAgeDays(
    args.output.asOf,
    observationDate,
  );
  const isStale =
    ageDays !== null && ageDays > READINESS_STALE_OBSERVATION_DAYS;
  const title = !observationDate
    ? zh
      ? '训练就绪度（暂无近期观测）'
      : 'Training Readiness (No Recent Data)'
    : isStale
      ? zh
        ? '历史训练就绪度（数据已断档）'
        : 'Historical Training Readiness (Stale Data)'
      : ageDays === 0
        ? zh
          ? '当前训练就绪度'
          : 'Training Readiness Snapshot'
        : zh
          ? '训练就绪度快照'
          : 'Training Readiness Snapshot';
  const baselineSubtitleNote = isColdStartBaseline
    ? zh
      ? ' · 基线建立中'
      : ' · Building baseline'
    : '';
  const subtitle = !observationDate
    ? zh
      ? `截至 ${args.output.asOf} · 暂无 PMC 观测记录`
      : `As of ${args.output.asOf} · No PMC observation`
    : ageDays === 0
      ? zh
        ? `观测日期 ${observationDate}${baselineSubtitleNote}`
        : `Observed ${observationDate}${baselineSubtitleNote}`
      : isStale
        ? zh
          ? `截至 ${args.output.asOf} · 指标观测于 ${observationDate}（${ageDays} 天前）${baselineSubtitleNote}`
          : `As of ${args.output.asOf} · Observed ${observationDate} (${ageDays}d ago)${baselineSubtitleNote}`
        : zh
          ? `截至 ${args.output.asOf} · 指标观测于 ${observationDate}${baselineSubtitleNote}`
          : `As of ${args.output.asOf} · Observed ${observationDate}${baselineSubtitleNote}`;

  return assertMetricCardBudget({
    kind: 'coach_metric_card',
    schemaVersion: 1,
    archetype: 'kpi_snapshot',
    metricKey: 'acRatio',
    sportType: normalizeSportFilter(args.output.sportType),
    title,
    subtitle,
    granularity: 'SINGLE',
    aggregationMethod: 'NONE',
    downsampled: false,
    unitSystem: args.unitSystem ?? 'metric',
    observedAt: observationDate ?? args.observedAt,
    kpis: [
      {
        key: 'ctl',
        label: 'CTL',
        value: current.CTL ?? null,
        displayValue: formatNum(current.CTL, 1),
        colorToken: 'fitness',
        priority: 'primary',
      },
      {
        key: 'atl',
        label: 'ATL',
        value: current.ATL ?? null,
        displayValue: formatNum(current.ATL, 1),
        colorToken: 'fatigue',
        priority: 'primary',
      },
      {
        key: 'tsb',
        label: 'TSB',
        value: current.TSB ?? null,
        displayValue: formatNum(current.TSB, 1),
        colorToken: 'form',
        priority: 'secondary',
      },
      {
        key: 'load7d',
        label: zh ? '近 7 天负荷' : '7d Load',
        value: windows.last7.totalLoad,
        displayValue: `${formatNum(windows.last7.totalLoad, 0)} TSS`,
        priority: 'secondary',
      },
    ],
    deepLink: {
      target: 'fitness_metric',
      params: { metricKey: 'acRatio' },
    },
    provenance: {
      toolName: 'training.readiness',
      source: 'PMC',
      fingerprint: fingerprintOf(args.output),
    },
    body: {
      snapshotVariant: hasGauge ? 'gauge' : 'readiness_strip',
      ...(hasGauge
        ? {
            gauge: {
              value: Number(acwr!.toFixed(2)),
              min: 0.4,
              max: 2.0,
              fillPercent: Math.min(
                100,
                Math.max(0, ((acwr! - 0.4) / 1.6) * 100),
              ),
              statusLabel: `ACWR ${acwr!.toFixed(2)} · ${gaugeLabel}`,
              statusTone: gaugeTone,
            },
          }
        : {}),
    },
  });
}

export function projectProfileZoneRangesCard(args: {
  output: {
    sportType: string;
    focusMetric?: 'pace' | 'heartRate' | 'power';
    pace: {
      configured: boolean;
      benchmark?: string | null;
      zones: Array<{
        order: number;
        name?: string;
        min?: number;
        max?: number;
      }>;
    };
    heartRate: {
      configured: boolean;
      benchmark?: string | null;
      zones: Array<{
        order: number;
        name?: string;
        min?: number;
        max?: number;
      }>;
    };
    power: {
      configured: boolean;
      benchmark?: string | null;
      zones: Array<{
        order: number;
        name?: string;
        min?: number;
        max?: number;
      }>;
    };
    recommendedMetric?: 'pace' | 'heartRate' | 'power' | null;
  };
  lang?: string;
  observedAt: string;
  unitSystem?: 'metric' | 'imperial';
}): CoachMetricCardPayload | null {
  const zh = isZh(args.lang);
  const pick =
    args.output.focusMetric ??
    args.output.recommendedMetric ??
    (args.output.pace.configured
      ? 'pace'
      : args.output.power.configured
        ? 'power'
        : 'heartRate');
  const section =
    pick === 'power'
      ? args.output.power
      : pick === 'pace'
        ? args.output.pace
        : args.output.heartRate;
  if (!section.zones.length) return null;

  const zoneType: 'PACE' | 'POWER' | 'HEART_RATE' =
    pick === 'power' ? 'POWER' : pick === 'pace' ? 'PACE' : 'HEART_RATE';

  const formatBoundary = (min?: number, max?: number) => {
    if (min == null && max == null) return '—';
    if (zoneType === 'POWER') {
      return max
        ? `${Math.round(min ?? 0)}–${Math.round(max)} W`
        : `${Math.round(min ?? 0)}+ W`;
    }
    if (zoneType === 'HEART_RATE') {
      return max
        ? `${Math.round(min ?? 0)}–${Math.round(max)} bpm`
        : `${Math.round(min ?? 0)}+ bpm`;
    }
    const isImperial = args.unitSystem === 'imperial';
    const sport = String(args.output.sportType ?? '')
      .trim()
      .toUpperCase();
    if (sport === 'CYCLING') {
      const factor = isImperial ? 3.6 / 1.609344 : 3.6;
      const unit = isImperial ? ' mph' : ' km/h';
      const slower = max != null && max > 0 ? (factor / max).toFixed(1) : '';
      const faster = min != null && min > 0 ? (factor / min).toFixed(1) : '';
      if (slower && faster) return `${slower}–${faster}${unit}`;
      if (slower) return `≥ ${slower}${unit}`;
      if (faster) return `≤ ${faster}${unit}`;
      return '—';
    }
    const base =
      sport === 'SWIM'
        ? isImperial
          ? 91.44
          : 100
        : isImperial
          ? 1609.344
          : 1000;
    const metricLapBase = sport === 'SWIM' ? 100 : 1000;
    const toSecPerMeter = (raw?: number) =>
      raw != null && raw > 0 ? (raw > 20 ? raw / metricLapBase : raw) : null;
    const unit =
      sport === 'SWIM'
        ? isImperial
          ? '/100yd'
          : '/100m'
        : isImperial
          ? '/mi'
          : '/km';
    const loSecPerM = toSecPerMeter(min);
    const hiSecPerM = toSecPerMeter(max);
    const lo = loSecPerM != null ? formatPace(loSecPerM * base) : '';
    const hi = hiSecPerM != null ? formatPace(hiSecPerM * base) : '';
    if (lo && hi) return `${lo}–${hi}${unit}`;
    if (lo) return `≥ ${lo}${unit}`;
    if (hi) return `≤ ${hi}${unit}`;
    return '—';
  };

  const segments: ZoneDistributionSegment[] = section.zones
    .slice(0, 7)
    .map((z, idx) => ({
      order: z.order || idx + 1,
      name: z.name || `Z${idx + 1}`,
      rangeLabel: formatBoundary(z.min, z.max),
      colorToken: ZONE_COLOR_TOKENS[idx % ZONE_COLOR_TOKENS.length],
    }));

  const title =
    zoneType === 'POWER'
      ? zh
        ? '功率训练区间边界'
        : 'Power Zone Ranges'
      : zoneType === 'PACE'
        ? zh
          ? '配速训练区间边界'
          : 'Pace Zone Ranges'
        : zh
          ? '心率训练区间边界'
          : 'Heart Rate Zone Ranges';

  return assertMetricCardBudget({
    kind: 'coach_metric_card',
    schemaVersion: 1,
    archetype: 'zone_distribution',
    metricKey:
      zoneType === 'POWER'
        ? 'powerZonesCycling'
        : zoneType === 'PACE'
          ? 'paceZonesRun'
          : 'hrZones',
    sportType: normalizeSportFilter(args.output.sportType),
    title,
    subtitle: section.benchmark ?? undefined,
    granularity: 'CATEGORY',
    aggregationMethod: 'NONE',
    downsampled: false,
    unitSystem: args.unitSystem ?? 'metric',
    observedAt: args.observedAt,
    kpis: section.benchmark
      ? [
          {
            key: 'benchmark',
            label: zh ? '区间基准' : 'Benchmark',
            value: null,
            displayValue: section.benchmark,
            priority: 'primary',
          },
        ]
      : [],
    deepLink: {
      target: 'fitness_metric',
      params: { sport: args.output.sportType, metric: pick },
    },
    provenance: {
      toolName: 'profile.zone_ranges',
      source: 'ZONES',
      fingerprint: fingerprintOf(args.output),
    },
    body: {
      mode: 'ranges',
      zoneType,
      ...(section.benchmark ? { benchmarkLabel: section.benchmark } : {}),
      segments,
    },
  });
}

export function projectProfileZonesCard(args: {
  output: {
    ftp?: number | null;
    lthr?: number | null;
    maxHeartRate?: number | null;
    cp?: number | null;
    weight?: number | null;
  };
  lang?: string;
  observedAt: string;
  unitSystem?: 'metric' | 'imperial';
}): CoachMetricCardPayload {
  const zh = isZh(args.lang);
  const kpis: CoachMetricCardKpi[] = [
    ...(args.output.ftp != null
      ? [
          {
            key: 'ftp',
            label: 'FTP',
            value: args.output.ftp,
            displayValue: formatNum(args.output.ftp, 0),
            unit: 'W',
            colorToken: 'power',
            priority: 'primary' as const,
          },
        ]
      : []),
    ...(args.output.lthr != null
      ? [
          {
            key: 'lthr',
            label: 'LTHR',
            value: args.output.lthr,
            displayValue: formatNum(args.output.lthr, 0),
            unit: 'bpm',
            colorToken: 'heartRate',
            priority: 'primary' as const,
          },
        ]
      : []),
    ...(args.output.maxHeartRate != null
      ? [
          {
            key: 'maxHr',
            label: zh ? '最大心率' : 'Max HR',
            value: args.output.maxHeartRate,
            displayValue: formatNum(args.output.maxHeartRate, 0),
            unit: 'bpm',
            priority: 'secondary' as const,
          },
        ]
      : []),
    ...(args.output.cp != null
      ? [
          {
            key: 'cp',
            label: 'CP',
            value: args.output.cp,
            displayValue: formatNum(args.output.cp, 0),
            unit: 'W',
            priority: 'secondary' as const,
          },
        ]
      : []),
  ];

  return assertMetricCardBudget({
    kind: 'coach_metric_card',
    schemaVersion: 1,
    archetype: 'kpi_snapshot',
    metricKey: 'profileZones',
    title: zh ? '个人体能阈值概览' : 'Fitness Threshold Summary',
    granularity: 'SINGLE',
    aggregationMethod: 'NONE',
    downsampled: false,
    unitSystem: args.unitSystem ?? 'metric',
    observedAt: args.observedAt,
    kpis:
      kpis.length > 0
        ? kpis
        : [
            {
              key: 'empty',
              label: zh ? '阈值状态' : 'Thresholds',
              value: null,
              displayValue: '—',
              priority: 'primary',
            },
          ],
    deepLink: { target: 'fitness_metric' },
    provenance: {
      toolName: 'profile.zones',
      source: 'ZONES',
      fingerprint: fingerprintOf(args.output),
    },
    body: {
      snapshotVariant: 'readiness_strip',
    },
  });
}
