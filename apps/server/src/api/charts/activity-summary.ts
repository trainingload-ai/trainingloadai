import { BadRequestException } from '@nestjs/common';
import { Prisma, type SportType } from '@prisma/client';
import { READY_ACTIVITY_SQL_PREDICATE } from '@/utils/activity-ready-where';

export type SummaryKey =
  | 'count'
  | 'distance'
  | 'speed'
  | 'duration'
  | 'power'
  | 'heartRate'
  | 'cadence'
  | 'time'
  | 'climb'
  | 'elevation'
  | 'energy'
  | 'calories'
  | 'hr';

export type SummaryPeriod = 'day' | 'week' | 'month' | 'year';
export type SummaryAggregation = 'avg' | 'min' | 'max' | 'sum';

export type SummaryRow = {
  period: Date | string | null;
  value: number | bigint | null;
};

export type MetricSummaryRow = SummaryRow & {
  isTotal: number;
  samples?: bigint;
  total?: number | bigint | null;
  low?: number | null;
  high?: number | null;
};

export type ActivityStats = {
  period: Date | string | null;
  isTotal: number;
  samples: bigint;
  avg?: number | null;
  min?: number | null;
  max?: number | null;
  sum?: number | bigint | null;
};

type Metric = {
  value: Prisma.Sql;
  details: Prisma.Sql;
} & ({ kind: 'count' } | { kind: 'sum' | 'avg'; column: Prisma.Sql });

function additive(column: Prisma.Sql): Metric {
  return {
    kind: 'sum',
    column,
    value: Prisma.sql`SUM(${column})`,
    details: Prisma.sql`, COUNT(*) AS samples, MIN(${column}) AS low, MAX(${column}) AS high`,
  };
}

function average(column: Prisma.Sql, peak: Prisma.Sql): Metric {
  // Daily means ignore missing values. Legacy range metadata uses the full
  // activity count as denominator and compares per-activity peaks for extrema.
  return {
    kind: 'avg',
    column,
    value: Prisma.sql`AVG(${column})`,
    details: Prisma.sql`, COUNT(*) AS samples, SUM(${column}) AS total,
      MIN(${peak}) AS low, MAX(${peak}) AS high`,
  };
}

export function summaryMetric(key: SummaryKey): Metric {
  switch (typeof key === 'string' ? key.toLowerCase() : '') {
    case 'count':
      return {
        kind: 'count',
        value: Prisma.sql`COUNT(*)`,
        details: Prisma.empty,
      };
    case 'duration':
    case 'time':
      return additive(Prisma.sql`"elapsed_time"`);
    case 'distance':
      return additive(Prisma.sql`"distance"`);
    case 'elevation':
    case 'climb':
      return additive(Prisma.sql`"ascent"`);
    case 'energy':
    case 'calories':
      return additive(Prisma.sql`"calories"`);
    case 'speed':
      return average(Prisma.sql`"avg_speed"`, Prisma.sql`"max_speed"`);
    case 'power':
      return average(Prisma.sql`"avg_power"`, Prisma.sql`"max_power"`);
    case 'hr':
    case 'heartrate':
      return average(
        Prisma.sql`"avg_heart_rate"`,
        Prisma.sql`"max_heart_rate"`,
      );
    case 'cadence':
      return average(Prisma.sql`"avg_cadence"`, Prisma.sql`"max_cadence"`);
    default:
      throw new BadRequestException('Unsupported chart metric');
  }
}

// V2 applies each statistic to the same per-activity reading, including zeros.
export function activityAggregation(
  metric: Metric,
  agg: SummaryAggregation = metric.kind === 'avg' ? 'avg' : 'sum',
) {
  if (metric.kind === 'count') {
    if (agg !== 'sum')
      throw new BadRequestException('Activity count only supports sum');
    return { agg, columns: Prisma.sql`COUNT(*) AS samples, COUNT(*) AS sum` };
  }
  const allowed =
    metric.kind === 'sum'
      ? ['avg', 'min', 'max', 'sum']
      : ['avg', 'min', 'max'];
  if (!allowed.includes(agg)) {
    throw new BadRequestException('Unsupported chart aggregation');
  }
  const { column } = metric;
  const sum =
    metric.kind === 'sum' ? Prisma.sql`, SUM(${column}) AS sum` : Prisma.empty;
  return {
    agg,
    columns: Prisma.sql`COUNT(${column}) AS samples, AVG(${column})::float8 AS avg,
      MIN(${column}) AS min, MAX(${column}) AS max${sum}`,
  };
}

function formatPeriodTime(period: Date | string): string {
  if (typeof period === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(period)) {
    return period;
  }
  return new Date(period).toISOString();
}

export function activityPoints(rows: ActivityStats[], agg: SummaryAggregation) {
  return rows.flatMap((row) => {
    if (row.isTotal || !row.period) return [];
    const value = row[agg];
    return {
      time: formatPeriodTime(row.period),
      value: value == null ? null : Number(Number(value).toFixed(2)),
      samples: Number(row.samples),
    };
  });
}

export function activityMetadata(metric: Metric, row?: ActivityStats) {
  const samples = Number(row?.samples ?? 0);
  if (metric.kind === 'count') return { samples, sum: samples.toFixed(2) };
  const format = (value?: number | bigint | null) =>
    value == null ? null : Number(value).toFixed(2);
  return {
    samples,
    avg: format(row?.avg),
    min: format(row?.min),
    max: format(row?.max),
    ...(metric.kind === 'sum' && { sum: format(row?.sum) }),
  };
}

export function summaryFilter(
  userId: string,
  sportType?: SportType,
  range?: { start: Date; end: Date; exclusiveEnd?: boolean },
) {
  const filters = [
    Prisma.sql`"user_id" = ${userId}`,
    Prisma.raw(READY_ACTIVITY_SQL_PREDICATE),
  ];
  if (sportType)
    filters.push(Prisma.sql`"sport_type" = ${sportType}::"enum_sport_type"`);
  if (range) {
    const valid = range.exclusiveEnd
      ? range.start < range.end
      : range.start <= range.end;
    if (!valid) throw new BadRequestException('Invalid chart range');
    // Prisma binds Date as timestamptz. start_time stores UTC without a zone.
    if (range.exclusiveEnd) {
      filters.push(
        Prisma.sql`"start_time" >= (${range.start}::timestamptz AT TIME ZONE 'UTC')
          AND "start_time" < (${range.end}::timestamptz AT TIME ZONE 'UTC')`,
      );
    } else {
      filters.push(
        Prisma.sql`"start_time" BETWEEN (${range.start}::timestamptz AT TIME ZONE 'UTC')
          AND (${range.end}::timestamptz AT TIME ZONE 'UTC')`,
      );
    }
  }
  return Prisma.join(filters, ' AND ');
}

export function summaryPoints(rows: SummaryRow[]) {
  return rows.map((row) => ({
    time: row.period != null ? formatPeriodTime(row.period) : new Date(0).toISOString(),
    value: Number(Number(row.value ?? 0).toFixed(2)),
  }));
}

export function summaryPointsNullable(rows: SummaryRow[], nullableMissing: boolean) {
  return rows.map((row) => ({
    time: row.period != null ? formatPeriodTime(row.period) : new Date(0).toISOString(),
    value:
      nullableMissing && row.value == null
        ? null
        : Number(Number(row.value ?? 0).toFixed(2)),
  }));
}

export function rangeMetadata(metric: Metric, row?: MetricSummaryRow) {
  const value = Number(row?.value ?? 0);
  if (metric.kind === 'count') {
    const count = value.toFixed(2);
    return { avg: count, min: count, max: count, sum: count };
  }
  const total = metric.kind === 'sum' ? value : Number(row?.total ?? 0);
  const samples = Number(row?.samples ?? 0);
  return {
    avg: (samples ? total / samples : 0).toFixed(2),
    min: Number(row?.low ?? 0).toFixed(2),
    max: Number(row?.high ?? 0).toFixed(2),
    sum: total.toFixed(2),
  };
}
