import dayjs = require('dayjs');
import utc = require('dayjs/plugin/utc');
import type { PMCData } from '@prisma/client';
import {
  calendarWeekRange,
  type CalendarWeekStart,
} from '@shared/calendar-week';
import {
  COACH_METRIC_CARD_MAX_COMPARISON_ROWS,
  COACH_METRIC_CARD_MAX_CURVE_SEGMENTS,
  COACH_METRIC_CARD_MAX_JSON_BYTES,
  COACH_METRIC_CARD_MAX_PER_TURN,
  COACH_METRIC_CARD_MAX_PMC_POINTS,
  COACH_METRIC_CARD_MAX_SNAPSHOT_ITEMS,
  COACH_METRIC_CARD_MAX_TIME_SERIES_BUCKETS,
  COACH_METRIC_CARD_MAX_ZONE_SEGMENTS,
  estimateCoachMetricCardBytes,
  type CoachMetricAggregationMethod,
  type CoachMetricCardArchetype,
  type CoachMetricCardCoverage,
  type CoachMetricCardPayload,
  type CoachMetricCardRange,
  type CoachMetricCardSuppressionReason,
  type CoachMetricGranularity,
  type DualPanelPmcPoint,
  type TimeSeriesMetricBucket,
} from '@shared/coach-metric-card';
import { isCalendarDate } from '@shared/plan-calendar';

dayjs.extend(utc);

export const MAX_SERVER_QUERY_DAYS = 3_650; // ~10 years safety bound for text macro summaries

export type MetricHorizonKind =
  | 'pmc'
  | 'flow'
  | 'strength'
  | 'rate'
  | 'threshold_or_weight'
  | 'health'
  | 'curve_profile'
  | 'zone_distribution'
  | 'period_comparison'
  | 'kpi_snapshot';

export interface ResolvedMetricHorizon {
  kind: MetricHorizonKind;
  days: number;
  suppressed: boolean;
  suppressionReason?: CoachMetricCardSuppressionReason;
  maxVisualDays?: number;
  granularity: CoachMetricGranularity;
  aggregationMethod: CoachMetricAggregationMethod;
  downsampled: boolean;
  allowSleepStages: boolean;
  allowBaselineBand: boolean;
  truncationNote?: string;
  requestedRange: CoachMetricCardRange;
  resolvedRange: CoachMetricCardRange;
}

const HEALTH_METRIC_KEYS = new Set([
  'sleep',
  'hrv',
  'restingHeartRate',
  'sleepHeartRate',
  'stress',
  'bodyBattery',
  'spo2',
  'steps',
]);

const STRENGTH_METRIC_KEYS = new Set([
  'totalVolumeKg',
  'sessions',
  'totalSets',
  'strength',
  'strength_volume',
  'strength_sessions',
  'strength_sets',
]);

const RATE_METRIC_KEYS = new Set([
  'speed',
  'pace',
  'avgSpeed',
  'avgPace',
  'power',
  'avgPower',
  'heartRate',
  'avgHeartRate',
  'AVG_SPEED_KMH',
  'AVG_PACE_SEC_PER_KM',
  'AVG_POWER',
  'AVG_HEART_RATE',
]);

const THRESHOLD_OR_WEIGHT_KEYS = new Set([
  'ftp',
  'eftp',
  'cp',
  'ecp',
  'wPrime',
  'pmax',
  'pMax',
  'tp',
  'cs',
  'dPrime',
  'aerobicThresholdPace',
  'lthr',
  'maxHeartRate',
  'maxHr',
  'vo2Max',
  'vdot',
  'weight',
  'height',
  'VO2_MAX',
  'WEIGHT',
  'HEIGHT',
  'FTP',
  'CP',
  'LTHR',
  'MAX_HEART_RATE',
  'THRESHOLD_PACE',
  'CRITICAL_SPEED',
]);

export function inclusiveCalendarDays(from: string, to: string): number {
  if (!isCalendarDate(from) || !isCalendarDate(to) || from > to) {
    throw new Error('Invalid date range: use inclusive YYYY-MM-DD dates');
  }
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
}

export function classifyMetricHorizonKind(
  archetype: CoachMetricCardArchetype,
  metricKey: string,
): MetricHorizonKind {
  if (archetype === 'dual_panel_pmc') return 'pmc';
  if (archetype === 'curve_profile') return 'curve_profile';
  if (archetype === 'zone_distribution') return 'zone_distribution';
  if (archetype === 'period_comparison') return 'period_comparison';
  if (archetype === 'kpi_snapshot') return 'kpi_snapshot';
  const normalized = metricKey.trim();
  if (HEALTH_METRIC_KEYS.has(normalized)) return 'health';
  if (STRENGTH_METRIC_KEYS.has(normalized)) return 'strength';
  if (RATE_METRIC_KEYS.has(normalized)) return 'rate';
  if (THRESHOLD_OR_WEIGHT_KEYS.has(normalized)) return 'threshold_or_weight';
  return 'flow';
}

function isZhLang(lang?: string): boolean {
  return String(lang ?? '')
    .toLowerCase()
    .startsWith('zh');
}

export function resolveMetricHorizon(args: {
  archetype: CoachMetricCardArchetype;
  metricKey: string;
  from: string;
  to: string;
  observedPointCount?: number;
  lang?: string;
  requestedGranularity?: CoachMetricGranularity;
}): ResolvedMetricHorizon {
  const days = inclusiveCalendarDays(args.from, args.to);
  const zh = isZhLang(args.lang);
  const kind = classifyMetricHorizonKind(args.archetype, args.metricKey);
  const range: CoachMetricCardRange = { from: args.from, to: args.to, days };

  if (kind === 'curve_profile') {
    const isPace = /pace|speed|bests/i.test(args.metricKey);
    return {
      kind,
      days,
      suppressed: false,
      granularity: 'CATEGORY',
      aggregationMethod: isPace ? 'MIN' : 'MAX',
      downsampled: false,
      allowSleepStages: false,
      allowBaselineBand: false,
      requestedRange: range,
      resolvedRange: range,
    };
  }

  if (kind === 'period_comparison') {
    return {
      kind,
      days,
      suppressed: false,
      granularity: 'CATEGORY',
      aggregationMethod: 'SUM',
      downsampled: false,
      allowSleepStages: false,
      allowBaselineBand: false,
      requestedRange: range,
      resolvedRange: range,
    };
  }

  if (kind === 'kpi_snapshot') {
    return {
      kind,
      days,
      suppressed: false,
      granularity: 'SINGLE',
      aggregationMethod: 'NONE',
      downsampled: false,
      allowSleepStages: false,
      allowBaselineBand: false,
      requestedRange: range,
      resolvedRange: range,
    };
  }

  if (kind === 'zone_distribution') {
    if (days > 365) {
      return {
        kind,
        days,
        suppressed: true,
        suppressionReason: 'RANGE_EXCEEDS_VISUAL_LIMIT',
        maxVisualDays: 365,
        granularity: 'CATEGORY',
        aggregationMethod: 'RECOMPUTED_RATIO',
        downsampled: false,
        allowSleepStages: false,
        allowBaselineBand: false,
        truncationNote: zh
          ? `所选跨度 ${days} 天超过区间分布卡 365 天可视化上限，已以文字汇总呈现。`
          : `Requested ${days}-day range exceeds the 365-day visual limit for zone distribution cards; summarizing in prose.`,
        requestedRange: range,
        resolvedRange: range,
      };
    }
    return {
      kind,
      days,
      suppressed: false,
      granularity: 'CATEGORY',
      aggregationMethod: 'RECOMPUTED_RATIO',
      downsampled: false,
      allowSleepStages: false,
      allowBaselineBand: false,
      truncationNote:
        days > 90
          ? zh
            ? '跨度超过 90 天，期间个人阈值或区间边界可能变动，占比仅供参考。'
            : 'Span exceeds 90 days; personal thresholds or zone boundaries may have changed during this period.'
          : undefined,
      requestedRange: range,
      resolvedRange: range,
    };
  }

  if (kind === 'pmc') {
    if (days > 365) {
      return {
        kind,
        days,
        suppressed: true,
        suppressionReason: 'RANGE_EXCEEDS_VISUAL_LIMIT',
        maxVisualDays: 365,
        granularity: 'YEAR',
        aggregationMethod: 'END_OF_PERIOD_AND_SUM',
        downsampled: true,
        allowSleepStages: false,
        allowBaselineBand: false,
        truncationNote: zh
          ? `所选跨度 ${days} 天超过 PMC 图表卡 365 天上限，未渲染图表卡；已返回年度宏观摘要供文字分析。`
          : `Requested ${days}-day range exceeds the 365-day PMC chart limit; card suppressed and annual summary facts returned.`,
        requestedRange: range,
        resolvedRange: range,
      };
    }
    if (days > 90 || args.requestedGranularity === 'WEEK') {
      return {
        kind,
        days,
        suppressed: false,
        granularity: 'WEEK',
        aggregationMethod: 'END_OF_PERIOD_AND_SUM',
        downsampled: days > 90,
        allowSleepStages: false,
        allowBaselineBand: false,
        truncationNote:
          days > 90
            ? zh
              ? `跨度 ${days} 天，已自动按周聚合（周总负荷 + 周末 CTL/ATL/TSB）。`
              : `${days}-day span automatically aggregated weekly (weekly load sum + end-of-week CTL/ATL/TSB).`
            : undefined,
        requestedRange: range,
        resolvedRange: range,
      };
    }
    return {
      kind,
      days,
      suppressed: false,
      granularity: 'DAY',
      aggregationMethod: 'END_OF_PERIOD_AND_SUM',
      downsampled: false,
      allowSleepStages: false,
      allowBaselineBand: false,
      requestedRange: range,
      resolvedRange: range,
    };
  }

  if (kind === 'health') {
    if (days > 90) {
      return {
        kind,
        days,
        suppressed: true,
        suppressionReason: 'RANGE_EXCEEDS_VISUAL_LIMIT',
        maxVisualDays: 90,
        granularity: 'MONTH',
        aggregationMethod: 'MEAN',
        downsampled: true,
        allowSleepStages: false,
        allowBaselineBand: false,
        truncationNote: zh
          ? `所选健康跨度 ${days} 天超过 90 天可视化上限，未渲染图表卡；已返回阶段均值与覆盖率事实。`
          : `Requested ${days}-day health range exceeds the 90-day visual limit; card suppressed and period mean/coverage facts returned.`,
        requestedRange: range,
        resolvedRange: range,
      };
    }
    if (days > 30) {
      return {
        kind,
        days,
        suppressed: false,
        granularity: 'WEEK',
        aggregationMethod: args.metricKey === 'steps' ? 'MEAN' : 'MEAN',
        downsampled: true,
        allowSleepStages: false,
        allowBaselineBand: true,
        truncationNote: zh
          ? `跨度 ${days} 天，已自动按周均值聚合（保留个人基线参考）。`
          : `${days}-day span automatically aggregated as weekly means (personal baseline preserved).`,
        requestedRange: range,
        resolvedRange: range,
      };
    }
    return {
      kind,
      days,
      suppressed: false,
      granularity: days === 1 ? 'SINGLE' : 'DAY',
      aggregationMethod: days === 1 ? 'NONE' : 'MEAN',
      downsampled: false,
      allowSleepStages: args.metricKey === 'sleep' && days <= 14,
      allowBaselineBand: true,
      requestedRange: range,
      resolvedRange: range,
    };
  }

  if (kind === 'threshold_or_weight') {
    const isWeight = /weight/i.test(args.metricKey);
    const agg: CoachMetricAggregationMethod = isWeight
      ? 'MEAN'
      : 'END_OF_PERIOD';
    if (days > 365) {
      return {
        kind,
        days,
        suppressed: true,
        suppressionReason: 'RANGE_EXCEEDS_VISUAL_LIMIT',
        maxVisualDays: 365,
        granularity: 'YEAR',
        aggregationMethod: agg,
        downsampled: true,
        allowSleepStages: false,
        allowBaselineBand: false,
        truncationNote: zh
          ? `所选跨度 ${days} 天超过 365 天可视化上限，未渲染图表卡；已返回期初、期末与极值事实。`
          : `Requested ${days}-day range exceeds the 365-day visual limit; card suppressed and start/end/extreme facts returned.`,
        requestedRange: range,
        resolvedRange: range,
      };
    }
    if (days > 180) {
      return {
        kind,
        days,
        suppressed: false,
        granularity: 'MONTH',
        aggregationMethod: agg,
        downsampled: true,
        allowSleepStages: false,
        allowBaselineBand: false,
        truncationNote: zh
          ? `跨度 ${days} 天，已自动按月聚合（${isWeight ? '月均' : '月末有效值'}）。`
          : `${days}-day span automatically aggregated monthly (${isWeight ? 'monthly mean' : 'end-of-month value'}).`,
        requestedRange: range,
        resolvedRange: range,
      };
    }
    const sparseFits =
      args.observedPointCount == null ||
      args.observedPointCount <= COACH_METRIC_CARD_MAX_TIME_SERIES_BUCKETS;
    if (!sparseFits) {
      return {
        kind,
        days,
        suppressed: false,
        granularity: 'WEEK',
        aggregationMethod: agg,
        downsampled: true,
        allowSleepStages: false,
        allowBaselineBand: false,
        truncationNote: zh
          ? `记录点较多，已自动按周聚合。`
          : `Automatically aggregated weekly to stay readable.`,
        requestedRange: range,
        resolvedRange: range,
      };
    }
    return {
      kind,
      days,
      suppressed: false,
      granularity: 'DAY',
      aggregationMethod: agg,
      downsampled: false,
      allowSleepStages: false,
      allowBaselineBand: false,
      requestedRange: range,
      resolvedRange: range,
    };
  }

  // flow, strength, rate
  const agg: CoachMetricAggregationMethod =
    kind === 'rate'
      ? /speed|pace/i.test(args.metricKey)
        ? 'RECOMPUTED_RATIO'
        : 'DURATION_WEIGHTED_MEAN'
      : 'SUM';

  if (days > 365) {
    return {
      kind,
      days,
      suppressed: true,
      suppressionReason: 'RANGE_EXCEEDS_VISUAL_LIMIT',
      maxVisualDays: 365,
      granularity: 'YEAR',
      aggregationMethod: agg,
      downsampled: true,
      allowSleepStages: false,
      allowBaselineBand: false,
      truncationNote: zh
        ? `所选跨度 ${days} 天超过 365 天可视化上限，未渲染图表卡；已返回宏观汇总事实供文字回答。`
        : `Requested ${days}-day range exceeds the 365-day visual limit; card suppressed and macro summary facts returned.`,
      requestedRange: range,
      resolvedRange: range,
    };
  }

  if (days > 180) {
    return {
      kind,
      days,
      suppressed: false,
      granularity: 'MONTH',
      aggregationMethod: agg,
      downsampled: true,
      allowSleepStages: false,
      allowBaselineBand: false,
      truncationNote: zh
        ? `跨度 ${days} 天，已自动按月聚合。`
        : `${days}-day span automatically aggregated monthly.`,
      requestedRange: range,
      resolvedRange: range,
    };
  }

  if (days > 30 || args.requestedGranularity === 'WEEK') {
    return {
      kind,
      days,
      suppressed: false,
      granularity: 'WEEK',
      aggregationMethod: agg,
      downsampled: days > 30,
      allowSleepStages: false,
      allowBaselineBand: false,
      truncationNote:
        days > 30
          ? zh
            ? `跨度 ${days} 天，已自动按周聚合。`
            : `${days}-day span automatically aggregated weekly.`
          : undefined,
      requestedRange: range,
      resolvedRange: range,
    };
  }

  return {
    kind,
    days,
    suppressed: false,
    granularity: 'DAY',
    aggregationMethod: agg,
    downsampled: false,
    allowSleepStages: false,
    allowBaselineBand: false,
    requestedRange: range,
    resolvedRange: range,
  };
}

export interface YearlyPmcSummary {
  year: string;
  totalLoad: number;
  activeDays: number;
  observedDays: number;
  peakCtl: number | null;
  endCtl: number | null;
  endAtl: number | null;
  endTsb: number | null;
}

export interface AggregatedPmcResult {
  points: DualPanelPmcPoint[];
  yearlySummary: YearlyPmcSummary[];
  activeDays: number;
  restDays: number;
  observedDays: number;
  totalLoad: number;
  avgDailyLoad: number;
  latest: {
    date: string;
    ctl: number | null;
    atl: number | null;
    tsb: number | null;
    load: number | null;
  } | null;
  earliest: {
    date: string;
    ctl: number | null;
    atl: number | null;
    tsb: number | null;
  } | null;
  peakCtl: { date: string; value: number } | null;
}

function round1(value: number): number {
  return Number(value.toFixed(1));
}

function finiteOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

export function aggregatePmcRecords(args: {
  records: ReadonlyArray<
    Pick<PMCData, 'date' | 'dailyValue' | 'CTL' | 'ATL' | 'TSB'>
  >;
  from: string;
  to: string;
  granularity: 'DAY' | 'WEEK' | 'MONTH' | 'YEAR';
  calendarWeekStart?: CalendarWeekStart;
}): AggregatedPmcResult {
  const days = inclusiveCalendarDays(args.from, args.to);
  const sorted = [...args.records].sort(
    (a, b) => a.date.getTime() - b.date.getTime(),
  );

  // Always compute macro annual summaries for >365d text answers & overall KPIs
  const yearMap = new Map<
    string,
    {
      totalLoad: number;
      activeDays: number;
      observedDays: number;
      peakCtl: number | null;
      endCtl: number | null;
      endAtl: number | null;
      endTsb: number | null;
    }
  >();

  let totalLoad = 0;
  let activeDays = 0;
  let observedDays = 0;
  let peakCtl: { date: string; value: number } | null = null;
  let latest: AggregatedPmcResult['latest'] = null;
  let earliest: AggregatedPmcResult['earliest'] = null;

  for (const row of sorted) {
    const dateKey = dayjs.utc(row.date).format('YYYY-MM-DD');
    const year = dateKey.slice(0, 4);
    const load = finiteOrNull(row.dailyValue);
    const ctl = finiteOrNull(row.CTL);
    const atl = finiteOrNull(row.ATL);
    const tsb = finiteOrNull(row.TSB);

    if (load !== null) {
      totalLoad += load;
      if (load >= 10) activeDays += 1;
    }
    if (ctl !== null || atl !== null || tsb !== null || load !== null) {
      observedDays += 1;
    }
    if (ctl !== null && (peakCtl === null || ctl > peakCtl.value)) {
      peakCtl = { date: dateKey, value: round1(ctl) };
    }
    if (earliest === null && (ctl !== null || atl !== null || tsb !== null)) {
      earliest = {
        date: dateKey,
        ctl: ctl === null ? null : round1(ctl),
        atl: atl === null ? null : round1(atl),
        tsb: tsb === null ? null : round1(tsb),
      };
    }
    if (ctl !== null || atl !== null || tsb !== null) {
      latest = {
        date: dateKey,
        ctl: ctl === null ? null : round1(ctl),
        atl: atl === null ? null : round1(atl),
        tsb: tsb === null ? null : round1(tsb),
        load: load === null ? null : round1(load),
      };
    }

    const yr = yearMap.get(year) ?? {
      totalLoad: 0,
      activeDays: 0,
      observedDays: 0,
      peakCtl: null,
      endCtl: null,
      endAtl: null,
      endTsb: null,
    };
    if (load !== null) {
      yr.totalLoad += load;
      if (load >= 10) yr.activeDays += 1;
    }
    if (ctl !== null || atl !== null || tsb !== null || load !== null) {
      yr.observedDays += 1;
    }
    if (ctl !== null && (yr.peakCtl === null || ctl > yr.peakCtl)) {
      yr.peakCtl = round1(ctl);
    }
    if (ctl !== null) yr.endCtl = round1(ctl);
    if (atl !== null) yr.endAtl = round1(atl);
    if (tsb !== null) yr.endTsb = round1(tsb);
    yearMap.set(year, yr);
  }

  const yearlySummary: YearlyPmcSummary[] = [...yearMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([year, yr]) => ({
      year,
      totalLoad: round1(yr.totalLoad),
      activeDays: yr.activeDays,
      observedDays: yr.observedDays,
      peakCtl: yr.peakCtl,
      endCtl: yr.endCtl,
      endAtl: yr.endAtl,
      endTsb: yr.endTsb,
    }));

  const points: DualPanelPmcPoint[] = [];
  if (args.granularity === 'DAY') {
    const byDate = new Map<string, (typeof sorted)[number]>();
    for (const row of sorted) {
      byDate.set(dayjs.utc(row.date).format('YYYY-MM-DD'), row);
    }
    if (sorted.length > 0) {
      for (
        let cursor = dayjs.utc(args.from);
        cursor.format('YYYY-MM-DD') <= args.to;
        cursor = cursor.add(1, 'day')
      ) {
        const key = cursor.format('YYYY-MM-DD');
        const row = byDate.get(key);
        const ctl = row ? finiteOrNull(row.CTL) : null;
        const atl = row ? finiteOrNull(row.ATL) : null;
        const tsb = row ? finiteOrNull(row.TSB) : null;
        const load = row ? finiteOrNull(row.dailyValue) : 0;
        points.push({
          key,
          label: cursor.format('MM/DD'),
          ctl: ctl === null ? null : round1(ctl),
          atl: atl === null ? null : round1(atl),
          tsb: tsb === null ? null : round1(tsb),
          load: load === null ? 0 : round1(load),
        });
      }
    }
  } else if (args.granularity === 'WEEK' || args.granularity === 'MONTH') {
    const bucketMap = new Map<
      string,
      {
        label: string;
        loadSum: number;
        ctl: number | null;
        atl: number | null;
        tsb: number | null;
      }
    >();
    for (const row of sorted) {
      const dateStr = dayjs.utc(row.date).format('YYYY-MM-DD');
      const key =
        args.granularity === 'WEEK'
          ? calendarWeekRange(dateStr, args.calendarWeekStart ?? 'monday').from
          : dateStr.slice(0, 7);
      const label =
        args.granularity === 'WEEK'
          ? `${key.slice(5, 7)}/${key.slice(8, 10)}`
          : `${key.slice(2, 4)}/${key.slice(5, 7)}`;
      const entry = bucketMap.get(key) ?? {
        label,
        loadSum: 0,
        ctl: null,
        atl: null,
        tsb: null,
      };
      const load = finiteOrNull(row.dailyValue);
      const ctl = finiteOrNull(row.CTL);
      const atl = finiteOrNull(row.ATL);
      const tsb = finiteOrNull(row.TSB);
      if (load !== null) entry.loadSum += load;
      if (ctl !== null) entry.ctl = round1(ctl);
      if (atl !== null) entry.atl = round1(atl);
      if (tsb !== null) entry.tsb = round1(tsb);
      bucketMap.set(key, entry);
    }
    for (const [key, entry] of [...bucketMap.entries()].sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      points.push({
        key,
        label: entry.label,
        ctl: entry.ctl,
        atl: entry.atl,
        tsb: entry.tsb,
        load: round1(entry.loadSum),
      });
    }
  }

  return {
    points,
    yearlySummary,
    activeDays,
    restDays: Math.max(0, days - activeDays),
    observedDays,
    totalLoad: round1(totalLoad),
    avgDailyLoad: round1(totalLoad / Math.max(days, 1)),
    latest,
    earliest,
    peakCtl,
  };
}

export function aggregateNumericSeriesByPeriod(args: {
  points: ReadonlyArray<{ date: string; value: number | null }>;
  granularity: 'DAY' | 'WEEK' | 'MONTH';
  method: 'SUM' | 'MEAN' | 'END_OF_PERIOD' | 'MAX' | 'MIN';
  calendarWeekStart?: CalendarWeekStart;
  /** True for flow metrics where empty days represent 0; false for physiological/rate metrics where missing stays null. */
  missingAsZero?: boolean;
}): Array<{ key: string; label: string; value: number | null }> {
  const buckets = new Map<
    string,
    { label: string; values: number[]; hasObserved: boolean }
  >();
  for (const pt of [...args.points].sort((a, b) =>
    a.date.localeCompare(b.date),
  )) {
    const key =
      args.granularity === 'WEEK'
        ? calendarWeekRange(pt.date, args.calendarWeekStart ?? 'monday').from
        : args.granularity === 'MONTH'
          ? pt.date.slice(0, 7)
          : pt.date;
    const label =
      args.granularity === 'MONTH'
        ? `${key.slice(2, 4)}/${key.slice(5, 7)}`
        : `${key.slice(5, 7)}/${key.slice(8, 10)}`;
    const bucket = buckets.get(key) ?? {
      label,
      values: [],
      hasObserved: false,
    };
    if (pt.value !== null && Number.isFinite(pt.value)) {
      bucket.values.push(pt.value);
      bucket.hasObserved = true;
    }
    buckets.set(key, bucket);
  }

  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, bucket]) => {
      if (!bucket.hasObserved) {
        return {
          key,
          label: bucket.label,
          value: args.missingAsZero ? 0 : null,
        };
      }
      let value: number;
      switch (args.method) {
        case 'SUM':
          value = bucket.values.reduce((acc, v) => acc + v, 0);
          break;
        case 'MEAN':
          value =
            bucket.values.reduce((acc, v) => acc + v, 0) / bucket.values.length;
          break;
        case 'END_OF_PERIOD':
          value = bucket.values[bucket.values.length - 1];
          break;
        case 'MAX':
          value = Math.max(...bucket.values);
          break;
        case 'MIN':
          value = Math.min(...bucket.values);
          break;
      }
      return {
        key,
        label: bucket.label,
        value: Number(value.toFixed(2)),
      };
    });
}

export function computeMetricCoverage(
  observedCount: number,
  expectedCount: number,
  unit: CoachMetricCardCoverage['unit'],
): CoachMetricCardCoverage {
  const safeExpected = Math.max(1, Math.round(expectedCount));
  const safeObserved = Math.max(
    0,
    Math.min(safeExpected, Math.round(observedCount)),
  );
  return {
    observedCount: safeObserved,
    expectedCount: safeExpected,
    unit,
    ratio: Number((safeObserved / safeExpected).toFixed(3)),
  };
}

export function buildCoverageNote(
  coverage: CoachMetricCardCoverage,
  lang?: string,
): string | undefined {
  if (coverage.ratio >= 0.9) return undefined;
  const zh = isZhLang(lang);
  if (coverage.unit === 'days') {
    return zh
      ? `已记录 ${coverage.observedCount}/${coverage.expectedCount} 天`
      : `Recorded ${coverage.observedCount}/${coverage.expectedCount} days`;
  }
  if (coverage.unit === 'activities') {
    return zh
      ? `覆盖 ${coverage.observedCount}/${coverage.expectedCount} 次活动`
      : `Covered ${coverage.observedCount}/${coverage.expectedCount} activities`;
  }
  return zh
    ? `覆盖 ${coverage.observedCount}/${coverage.expectedCount} 分钟`
    : `Covered ${coverage.observedCount}/${coverage.expectedCount} min`;
}

function mergeBucketsByPairs(
  buckets: TimeSeriesMetricBucket[],
  method: CoachMetricAggregationMethod,
): TimeSeriesMetricBucket[] {
  const merged: TimeSeriesMetricBucket[] = [];
  for (let i = 0; i < buckets.length; i += 2) {
    const a = buckets[i];
    const b = buckets[i + 1];
    if (!b) {
      merged.push(a);
      continue;
    }
    const keys = new Set([...Object.keys(a.values), ...Object.keys(b.values)]);
    const values: Record<string, number | null> = {};
    for (const k of keys) {
      const va = a.values[k] ?? null;
      const vb = b.values[k] ?? null;
      if (va === null && vb === null) {
        values[k] = null;
      } else if (va === null) {
        values[k] = vb;
      } else if (vb === null) {
        values[k] = va;
      } else if (method === 'SUM') {
        values[k] = Number((va + vb).toFixed(2));
      } else if (method === 'END_OF_PERIOD') {
        values[k] = vb;
      } else if (method === 'MAX') {
        values[k] = Math.max(va, vb);
      } else if (method === 'MIN') {
        values[k] = Math.min(va, vb);
      } else {
        values[k] = Number(((va + vb) / 2).toFixed(2));
      }
    }
    merged.push({
      key: a.key,
      label: a.label,
      values,
    });
  }
  return merged;
}

function mergePmcPointsByPairs(
  points: DualPanelPmcPoint[],
): DualPanelPmcPoint[] {
  const merged: DualPanelPmcPoint[] = [];
  for (let i = 0; i < points.length; i += 2) {
    const a = points[i];
    const b = points[i + 1];
    if (!b) {
      merged.push(a);
      continue;
    }
    merged.push({
      key: a.key,
      label: a.label,
      ctl: b.ctl ?? a.ctl,
      atl: b.atl ?? a.atl,
      tsb: b.tsb ?? a.tsb,
      load:
        a.load === null && b.load === null
          ? null
          : round1((a.load ?? 0) + (b.load ?? 0)),
      ...(a.projected || b.projected ? { projected: true } : {}),
    });
  }
  return merged;
}

/**
 * Enforces hard point counts and the 12 KB serialized JSON budget on a metric
 * card payload. Automatically reduces granularity or strips optional metadata
 * when over budget so SSE streaming and message persistence remain bounded.
 */
export function assertMetricCardBudget(
  input: CoachMetricCardPayload,
): CoachMetricCardPayload {
  let card: CoachMetricCardPayload = {
    ...input,
    title: input.title.trim().slice(0, 60),
    ...(input.subtitle ? { subtitle: input.subtitle.trim().slice(0, 80) } : {}),
    kpis: input.kpis.slice(0, 4),
  };

  if (card.archetype === 'dual_panel_pmc') {
    let pts = card.body.points;
    let downsampled = card.downsampled;
    while (pts.length > COACH_METRIC_CARD_MAX_PMC_POINTS) {
      pts = mergePmcPointsByPairs(pts);
      downsampled = true;
    }
    card = { ...card, downsampled, body: { ...card.body, points: pts } };
  } else if (card.archetype === 'time_series_metric') {
    let buckets = card.body.buckets;
    let downsampled = card.downsampled;
    while (buckets.length > COACH_METRIC_CARD_MAX_TIME_SERIES_BUCKETS) {
      buckets = mergeBucketsByPairs(buckets, card.aggregationMethod);
      downsampled = true;
    }
    card = { ...card, downsampled, body: { ...card.body, buckets } };
  } else if (card.archetype === 'curve_profile') {
    if (card.body.segments.length > COACH_METRIC_CARD_MAX_CURVE_SEGMENTS) {
      card = {
        ...card,
        body: {
          ...card.body,
          segments: card.body.segments.slice(
            0,
            COACH_METRIC_CARD_MAX_CURVE_SEGMENTS,
          ),
        },
      };
    }
  } else if (card.archetype === 'zone_distribution') {
    if (card.body.segments.length > COACH_METRIC_CARD_MAX_ZONE_SEGMENTS) {
      card = {
        ...card,
        body: {
          ...card.body,
          segments: card.body.segments.slice(
            0,
            COACH_METRIC_CARD_MAX_ZONE_SEGMENTS,
          ),
        },
      };
    }
  } else if (card.archetype === 'period_comparison') {
    if (card.body.rows.length > COACH_METRIC_CARD_MAX_COMPARISON_ROWS) {
      card = {
        ...card,
        body: {
          ...card.body,
          rows: card.body.rows.slice(0, COACH_METRIC_CARD_MAX_COMPARISON_ROWS),
        },
      };
    }
  } else if (card.archetype === 'kpi_snapshot') {
    if (
      card.body.items &&
      card.body.items.length > COACH_METRIC_CARD_MAX_SNAPSHOT_ITEMS
    ) {
      card = {
        ...card,
        body: {
          ...card.body,
          items: card.body.items.slice(0, COACH_METRIC_CARD_MAX_SNAPSHOT_ITEMS),
        },
      };
    }
  }

  // Byte budget check (<= 12 KB)
  if (estimateCoachMetricCardBytes(card) > COACH_METRIC_CARD_MAX_JSON_BYTES) {
    if (card.archetype === 'time_series_metric') {
      let buckets = card.body.buckets.map(
        ({ start: _s, end: _e, ...rest }) => rest,
      );
      while (
        buckets.length > 8 &&
        estimateCoachMetricCardBytes({
          ...card,
          body: { ...card.body, buckets },
        }) > COACH_METRIC_CARD_MAX_JSON_BYTES
      ) {
        buckets = mergeBucketsByPairs(buckets, card.aggregationMethod);
      }
      card = {
        ...card,
        downsampled: true,
        body: { ...card.body, buckets },
      };
    } else if (card.archetype === 'dual_panel_pmc') {
      let points = card.body.points;
      while (
        points.length > 12 &&
        estimateCoachMetricCardBytes({
          ...card,
          body: { ...card.body, points },
        }) > COACH_METRIC_CARD_MAX_JSON_BYTES
      ) {
        points = mergePmcPointsByPairs(points);
      }
      card = {
        ...card,
        downsampled: true,
        body: { ...card.body, points },
      };
    } else if (card.archetype === 'kpi_snapshot' && card.body.items) {
      let items = card.body.items;
      while (
        items.length > 2 &&
        estimateCoachMetricCardBytes({
          ...card,
          body: { ...card.body, items },
        }) > COACH_METRIC_CARD_MAX_JSON_BYTES
      ) {
        items = items.slice(0, items.length - 1);
      }
      card = { ...card, body: { ...card.body, items } };
    }
  }

  if (estimateCoachMetricCardBytes(card) > COACH_METRIC_CARD_MAX_JSON_BYTES) {
    card = {
      ...card,
      subtitle: undefined,
      truncationNote: card.truncationNote?.slice(0, 120),
    };
  }

  return card;
}

export const METRIC_CARD_UI_TOOL_NAMES = new Set([
  'CoachMetricCard',
  'TrainingVisualization',
  'CoachHealthVisualization',
  'PmcRange',
  'ProfileZones',
  'ProfileZoneRanges',
]);

/**
 * Limits metric card UI blocks projected in a single turn to at most 3 cards.
 * Keeps explicit/latest cards when a turn triggers more than the budget.
 */
export function capMetricCardBlocksPerTurn<
  T extends { type: string; name?: string },
>(blocks: T[], maxCards = COACH_METRIC_CARD_MAX_PER_TURN): T[] {
  const metricIndices: number[] = [];
  blocks.forEach((block, index) => {
    if (
      block.type === 'tool_use' &&
      typeof block.name === 'string' &&
      METRIC_CARD_UI_TOOL_NAMES.has(block.name)
    ) {
      metricIndices.push(index);
    }
  });
  if (metricIndices.length <= maxCards) return blocks;
  const keepMetricSet = new Set(metricIndices.slice(-maxCards));
  return blocks.filter((_block, index) =>
    metricIndices.includes(index) ? keepMetricSet.has(index) : true,
  );
}
