import { isCalendarDate } from "./plan-calendar";

export const COACH_METRIC_CARD_ARCHETYPES = [
  "dual_panel_pmc",
  "time_series_metric",
  "curve_profile",
  "zone_distribution",
  "period_comparison",
  "kpi_snapshot",
] as const;

export type CoachMetricCardArchetype =
  (typeof COACH_METRIC_CARD_ARCHETYPES)[number];

export const COACH_METRIC_GRANULARITIES = [
  "SINGLE",
  "DAY",
  "WEEK",
  "MONTH",
  "QUARTER",
  "YEAR",
  "CATEGORY",
] as const;

export type CoachMetricGranularity =
  (typeof COACH_METRIC_GRANULARITIES)[number];

export const COACH_METRIC_AGGREGATION_METHODS = [
  "NONE",
  "SUM",
  "MEAN",
  "DURATION_WEIGHTED_MEAN",
  "END_OF_PERIOD",
  "END_OF_PERIOD_AND_SUM",
  "MAX",
  "MIN",
  "RECOMPUTED_RATIO",
] as const;

export type CoachMetricAggregationMethod =
  (typeof COACH_METRIC_AGGREGATION_METHODS)[number];

export const COACH_METRIC_CARD_SUPPRESSION_REASONS = [
  "RANGE_EXCEEDS_VISUAL_LIMIT",
  "UNSUPPORTED_CROSS_SPORT_RATE",
  "NO_DATA",
  "CARD_BUDGET_EXCEEDED",
] as const;

export type CoachMetricCardSuppressionReason =
  (typeof COACH_METRIC_CARD_SUPPRESSION_REASONS)[number];

export const COACH_METRIC_CARD_MAX_PMC_POINTS = 90;
export const COACH_METRIC_CARD_MAX_TIME_SERIES_BUCKETS = 60;
export const COACH_METRIC_CARD_MAX_CURVE_SEGMENTS = 10;
export const COACH_METRIC_CARD_MAX_ZONE_SEGMENTS = 7;
export const COACH_METRIC_CARD_MAX_COMPARISON_ROWS = 6;
export const COACH_METRIC_CARD_MAX_SNAPSHOT_ITEMS = 10;
export const COACH_METRIC_CARD_MAX_JSON_BYTES = 12_288;
export const COACH_METRIC_CARD_MAX_PER_TURN = 3;

export const COACH_METRIC_CARD_DEEP_LINK_TARGETS = [
  "pmc",
  "pace",
  "power",
  "hr",
  "health",
  "fitness_metric",
  "analysis",
  "activity",
  "competitions",
  "calendar",
  "best_distance",
  "activities_stats",
] as const;

export type CoachMetricCardDeepLinkTarget =
  (typeof COACH_METRIC_CARD_DEEP_LINK_TARGETS)[number];

export interface CoachMetricCardKpi {
  key: string;
  label: string;
  value: number | null;
  displayValue: string;
  unit?: string;
  colorToken?: string;
  deltaText?: string;
  deltaTone?: "positive" | "negative" | "neutral";
  priority: "primary" | "secondary";
}

export interface CoachMetricCardDeepLink {
  target: CoachMetricCardDeepLinkTarget;
  params?: Record<string, string>;
}

export interface CoachMetricCardRange {
  from: string;
  to: string;
  days: number;
}

export interface CoachMetricCardCoverage {
  observedCount: number;
  expectedCount: number;
  unit: "days" | "activities" | "minutes";
  ratio: number;
}

export interface CoachMetricCardProvenance {
  toolName: string;
  source: string;
  provider?: string;
  fingerprint: string;
}

export interface CoachMetricCardPayloadBase {
  kind: "coach_metric_card";
  schemaVersion: 1;
  archetype: CoachMetricCardArchetype;
  metricKey: string;
  sportType?: "all" | "RUN" | "CYCLING" | "SWIM" | "STRENGTH";
  title: string;
  subtitle?: string;
  requestedRange?: CoachMetricCardRange;
  resolvedRange?: CoachMetricCardRange;
  granularity: CoachMetricGranularity;
  aggregationMethod: CoachMetricAggregationMethod;
  downsampled: boolean;
  truncationNote?: string;
  coverage?: CoachMetricCardCoverage;
  unitSystem: "metric" | "imperial";
  observedAt: string;
  kpis: CoachMetricCardKpi[];
  deepLink: CoachMetricCardDeepLink;
  provenance: CoachMetricCardProvenance;
}

export interface DualPanelPmcPoint {
  key: string;
  label: string;
  ctl: number | null;
  atl: number | null;
  tsb: number | null;
  load: number | null;
  projected?: boolean;
}

export interface DualPanelPmcBody {
  points: DualPanelPmcPoint[];
  scenario?: "AUTO" | "HABIT" | "REST";
  optimalTsbBand?: [number, number];
}

export interface TimeSeriesMetricSeries {
  key: string;
  label: string;
  colorToken: string;
  role?: "primary" | "comparison" | "planned" | "actual" | "stack" | "forecast";
}

export interface TimeSeriesMetricBucket {
  key: string;
  label: string;
  start?: string;
  end?: string;
  values: Record<string, number | null>;
  ciLow?: number | null;
  ciHigh?: number | null;
}

export interface TimeSeriesMetricBody {
  chartVariant:
    | "bar"
    | "stacked_bar"
    | "area"
    | "line"
    | "sleep_stages"
    | "planned_vs_actual";
  valueUnit: string;
  valueFormat: "number" | "duration_sec" | "pace_sec" | "distance_m" | "percent";
  yAxisReversed?: boolean;
  zeroBaseline?: boolean;
  series: TimeSeriesMetricSeries[];
  buckets: TimeSeriesMetricBucket[];
  baselineBand?: {
    low: number;
    high: number;
    label: string;
    status?: "within" | "above" | "below";
  };
  referenceLine?: { value: number; label: string };
}

export interface CurveProfileSegment {
  key: string;
  label: string;
  subtitle?: string;
  value: number | null;
  displayValue: string;
  comparisonValue?: number | null;
  percentOfMax?: number;
  accessoryText?: string;
  colorToken?: string;
}

export interface CurveProfileBody {
  curveVariant: "area" | "profile_bars";
  yAxisReversed?: boolean;
  valueUnit: string;
  valueFormat: "number" | "pace_sec";
  segments: CurveProfileSegment[];
  comparisonLabel?: string;
}

export interface ZoneDistributionSegment {
  order: number;
  name: string;
  rangeLabel: string;
  colorToken: string;
  durationSec?: number;
  percent?: number;
  comparisonPercent?: number;
}

export interface ZoneDistributionBody {
  mode: "distribution" | "ranges";
  zoneType: "PACE" | "POWER" | "HEART_RATE";
  benchmarkLabel?: string;
  totalDurationSec?: number;
  segments: ZoneDistributionSegment[];
}

export interface PeriodComparisonPeriod {
  key: string;
  label: string;
  rangeLabel?: string;
  colorToken?: string;
}

export interface PeriodComparisonRow {
  key: string;
  label: string;
  values: Record<string, { raw: number | null; display: string }>;
  deltaRatio?: number | null;
  deltaDisplay?: string;
  deltaTone?: "positive" | "negative" | "neutral";
  effectiveKey?: string;
}

export interface PeriodComparisonBody {
  comparisonVariant: "diverging_delta" | "grouped_bars" | "source_compare";
  periods: PeriodComparisonPeriod[];
  rows: PeriodComparisonRow[];
}

export interface KpiSnapshotItem {
  id: string;
  title: string;
  subtitle?: string;
  sportType?: string;
  metrics: Array<{ label: string; value: string }>;
  badge?: string;
  mapThumbnailUrl?: string | null;
  mapThumbnailDarkUrl?: string | null;
  href?: string;
}

export interface KpiSnapshotBody {
  snapshotVariant:
    | "gauge"
    | "threshold_bar"
    | "readiness_strip"
    | "activity_list"
    | "event_list";
  gauge?: {
    value: number;
    min: number;
    max: number;
    fillPercent: number;
    statusLabel: string;
    statusTone: "optimal" | "warning" | "danger" | "neutral";
  };
  thresholdBar?: {
    percentOfHistoricalBest: number;
    accessoryText?: string;
    colorToken: string;
  };
  items?: KpiSnapshotItem[];
}

export type CoachMetricCardPayload =
  | (CoachMetricCardPayloadBase & {
      archetype: "dual_panel_pmc";
      body: DualPanelPmcBody;
    })
  | (CoachMetricCardPayloadBase & {
      archetype: "time_series_metric";
      body: TimeSeriesMetricBody;
    })
  | (CoachMetricCardPayloadBase & {
      archetype: "curve_profile";
      body: CurveProfileBody;
    })
  | (CoachMetricCardPayloadBase & {
      archetype: "zone_distribution";
      body: ZoneDistributionBody;
    })
  | (CoachMetricCardPayloadBase & {
      archetype: "period_comparison";
      body: PeriodComparisonBody;
    })
  | (CoachMetricCardPayloadBase & {
      archetype: "kpi_snapshot";
      body: KpiSnapshotBody;
    });

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isFiniteOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value));
}

function isValidRange(value: unknown): value is CoachMetricCardRange {
  if (!isRecord(value)) return false;
  return (
    isCalendarDate(value.from) &&
    isCalendarDate(value.to) &&
    typeof value.days === "number" &&
    Number.isFinite(value.days) &&
    value.days >= 1
  );
}

function isValidKpi(value: unknown): value is CoachMetricCardKpi {
  if (!isRecord(value)) return false;
  return (
    typeof value.key === "string" &&
    typeof value.label === "string" &&
    isFiniteOrNull(value.value) &&
    typeof value.displayValue === "string" &&
    (value.priority === "primary" || value.priority === "secondary")
  );
}

function isValidDeepLink(value: unknown): value is CoachMetricCardDeepLink {
  if (!isRecord(value)) return false;
  return (
    COACH_METRIC_CARD_DEEP_LINK_TARGETS.includes(
      value.target as CoachMetricCardDeepLinkTarget,
    ) &&
    (value.params === undefined ||
      (isRecord(value.params) &&
        Object.values(value.params).every((item) => typeof item === "string")))
  );
}

function isValidBody(
  archetype: CoachMetricCardArchetype,
  body: unknown,
): boolean {
  if (!isRecord(body)) return false;
  switch (archetype) {
    case "dual_panel_pmc":
      return (
        Array.isArray(body.points) &&
        body.points.length <= COACH_METRIC_CARD_MAX_PMC_POINTS &&
        body.points.every(
          (point) =>
            isRecord(point) &&
            typeof point.key === "string" &&
            typeof point.label === "string" &&
            isFiniteOrNull(point.ctl) &&
            isFiniteOrNull(point.atl) &&
            isFiniteOrNull(point.tsb) &&
            isFiniteOrNull(point.load),
        )
      );
    case "time_series_metric":
      return (
        [
          "bar",
          "stacked_bar",
          "area",
          "line",
          "sleep_stages",
          "planned_vs_actual",
        ].includes(String(body.chartVariant)) &&
        typeof body.valueUnit === "string" &&
        [
          "number",
          "duration_sec",
          "pace_sec",
          "distance_m",
          "percent",
        ].includes(String(body.valueFormat)) &&
        Array.isArray(body.series) &&
        Array.isArray(body.buckets) &&
        body.buckets.length <= COACH_METRIC_CARD_MAX_TIME_SERIES_BUCKETS
      );
    case "curve_profile":
      return (
        (body.curveVariant === "area" || body.curveVariant === "profile_bars") &&
        typeof body.valueUnit === "string" &&
        (body.valueFormat === "number" || body.valueFormat === "pace_sec") &&
        Array.isArray(body.segments) &&
        body.segments.length <= COACH_METRIC_CARD_MAX_CURVE_SEGMENTS
      );
    case "zone_distribution":
      return (
        (body.mode === "distribution" || body.mode === "ranges") &&
        ["PACE", "POWER", "HEART_RATE"].includes(String(body.zoneType)) &&
        Array.isArray(body.segments) &&
        body.segments.length <= COACH_METRIC_CARD_MAX_ZONE_SEGMENTS
      );
    case "period_comparison":
      return (
        ["diverging_delta", "grouped_bars", "source_compare"].includes(
          String(body.comparisonVariant),
        ) &&
        Array.isArray(body.periods) &&
        Array.isArray(body.rows) &&
        body.rows.length <= COACH_METRIC_CARD_MAX_COMPARISON_ROWS
      );
    case "kpi_snapshot":
      return (
        [
          "gauge",
          "threshold_bar",
          "readiness_strip",
          "activity_list",
          "event_list",
        ].includes(String(body.snapshotVariant)) &&
        (body.items === undefined ||
          (Array.isArray(body.items) &&
            body.items.length <= COACH_METRIC_CARD_MAX_SNAPSHOT_ITEMS))
      );
  }
}

export function isCoachMetricCardPayload(
  value: unknown,
): value is CoachMetricCardPayload {
  if (!isRecord(value)) return false;
  if (value.kind !== "coach_metric_card" || value.schemaVersion !== 1) {
    return false;
  }
  const archetype = value.archetype as CoachMetricCardArchetype;
  if (!COACH_METRIC_CARD_ARCHETYPES.includes(archetype)) return false;
  if (
    typeof value.metricKey !== "string" ||
    !value.metricKey.trim() ||
    typeof value.title !== "string" ||
    !value.title.trim() ||
    typeof value.observedAt !== "string" ||
    !COACH_METRIC_GRANULARITIES.includes(
      value.granularity as CoachMetricGranularity,
    ) ||
    !COACH_METRIC_AGGREGATION_METHODS.includes(
      value.aggregationMethod as CoachMetricAggregationMethod,
    ) ||
    typeof value.downsampled !== "boolean" ||
    (value.unitSystem !== "metric" && value.unitSystem !== "imperial")
  ) {
    return false;
  }
  if (value.requestedRange !== undefined && !isValidRange(value.requestedRange)) {
    return false;
  }
  if (value.resolvedRange !== undefined && !isValidRange(value.resolvedRange)) {
    return false;
  }
  if (!Array.isArray(value.kpis) || !value.kpis.every(isValidKpi)) {
    return false;
  }
  if (!isValidDeepLink(value.deepLink)) {
    return false;
  }
  if (
    !isRecord(value.provenance) ||
    typeof value.provenance.toolName !== "string" ||
    typeof value.provenance.source !== "string" ||
    typeof value.provenance.fingerprint !== "string"
  ) {
    return false;
  }
  return isValidBody(archetype, value.body);
}

export function estimateCoachMetricCardBytes(
  card: CoachMetricCardPayload,
): number {
  const serialized = JSON.stringify(card);
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(serialized).length;
  }
  return serialized.length * 2;
}
