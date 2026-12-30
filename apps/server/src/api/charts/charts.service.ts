import { BadRequestException, Injectable } from '@nestjs/common';
import {
  hasPositiveSample,
  type PositiveSampleGroup,
  SensorDataService,
} from 'src/sensor/sensor-data.service';
import { ActivityService } from '../activity/activity.service';
import { ActivityQueryService } from '../activity/activity-query.service';
import { PrismaService } from 'src/prisma/prisma.service';
import { UserService } from '../user/user.service';
import { calculateTimedWPrimeBalance } from '@/algorithm/wprime';
import { $Enums, Prisma } from '@prisma/client';
import dayjs = require('dayjs');
import isoWeek = require('dayjs/plugin/isoWeek');
import utc = require('dayjs/plugin/utc');
import timezonePlugin = require('dayjs/plugin/timezone');
import { round } from 'lodash';
import { SeriesStatistics } from '@/sensor/series-statistics';
import { I18nService } from 'nestjs-i18n';
import { PMCService } from '@/training-load/pmc.service';
import { ActivityReadService } from '../activity/activity-read.service';
import { BusinessException } from '@/filters/business-exception/business.exception';
import { BUSINESS_ERROR_CODE } from '@/filters/business-exception/business-exception.error.codes';
import { readyActivityWhere } from '@/utils/activity-ready-where';
import { resolveCanonicalAverageSpeed } from '@/utils/activity-average-speed';
import {
  calendarDateInTimezone,
  normalizeIanaTimezone,
} from '@/timezone/athlete-timezone';
import {
  type ActivityStats,
  type MetricSummaryRow,
  type SummaryAggregation,
  type SummaryKey,
  type SummaryPeriod,
  type SummaryRow,
  activityAggregation,
  activityMetadata,
  activityPoints,
  rangeMetadata,
  summaryFilter,
  summaryMetric,
  summaryPoints,
  summaryPointsNullable,
} from './activity-summary';
import {
  CALCULATED_POWER_MODEL_VERSION,
  CYCLING_CALCULATED_POWER_MODEL,
  isMeasuredPowerSample,
  RUNNING_CALCULATED_POWER_MODEL,
} from '@/algorithm/power';

dayjs.extend(isoWeek['default'] || isoWeek);
dayjs.extend(utc);
dayjs.extend(timezonePlugin);

const CALENDAR_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function isCalendarDateString(value: unknown): value is string {
  return typeof value === 'string' && CALENDAR_DATE_PATTERN.test(value);
}

function parseCalendarDate(value: string): string {
  const match = CALENDAR_DATE_PATTERN.exec(value);
  if (!match) {
    throw new BadRequestException('Invalid chart date');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new BadRequestException('Invalid chart date');
  }
  return value;
}

function requireChartTimezone(timezone?: string): string {
  if (!timezone) return 'UTC';
  const normalized = normalizeIanaTimezone(timezone);
  if (!normalized) {
    throw new BadRequestException('Invalid chart timezone');
  }
  return normalized;
}

function addCalendarDays(dateKey: string, delta: number): string {
  return dayjs.utc(dateKey).add(delta, 'day').format('YYYY-MM-DD');
}

function localDayStartUtc(dateKey: string, timezone: string): Date {
  if (timezone === 'UTC') {
    return new Date(`${dateKey}T00:00:00.000Z`);
  }
  return dayjs.tz(`${dateKey} 00:00:00`, timezone).utc().toDate();
}

function localDayEndExclusiveUtc(dateKey: string, timezone: string): Date {
  return localDayStartUtc(addCalendarDays(dateKey, 1), timezone);
}

function resolveCalendarAnchorDate(
  explicitDate: string | undefined,
  fallbackInstantOrDate: string | undefined,
  timezone: string,
): string {
  if (explicitDate) return parseCalendarDate(explicitDate);
  if (!fallbackInstantOrDate) {
    throw new BadRequestException('Invalid chart date');
  }
  if (isCalendarDateString(fallbackInstantOrDate)) {
    return parseCalendarDate(fallbackInstantOrDate);
  }
  return calendarDateInTimezone(
    chartDate(fallbackInstantOrDate).toDate(),
    timezone,
  );
}

function chartDate(end: string) {
  // Activity timestamps are stored as UTC. Match PostgreSQL date_trunc even
  // when the application server runs in a timezone west of UTC.
  const date = dayjs.utc(end);
  if (typeof end !== 'string' || !end || !date.isValid()) {
    throw new BadRequestException('Invalid chart date');
  }
  return date;
}

function chartEnd(mode: SummaryPeriod, end: string) {
  if (!['day', 'week', 'month', 'year'].includes(mode)) {
    throw new BadRequestException('Invalid chart period');
  }
  return chartDate(end);
}

export interface MultiMetricChartResult {
  rows: Array<{ time?: string; distance?: string } & Record<string, number>>;
  metadata: {
    avg?: number | null;
    max?: number | null;
    min?: number | null;
    sum?: number | null;
    count?: string;
    [key: string]: string | number | null | undefined;
  };
}

const RUNNING_DYNAMICS_DERIVED_METRICS = new Set([
  'stepLength',
  'verticalRatio',
  'flightTime',
  'flightRatio',
  'totalSteps',
]);

const SAMPLE_INPUTS = {
  aePower: ['heartRate', 'power'],
  speedPower: ['speed', 'power'],
  stepLength: ['speed', 'cadence'],
  verticalRatio: ['verticalOscillation', 'stepLength'],
  verticalRatioFromSpeed: ['verticalOscillation', 'speed', 'cadence'],
  flightTime: ['cadence', 'stanceTime'],
  flightPercent: ['cadence', 'stanceTimePercent'],
} as const;

type RunningDynamicsSourceRow = {
  time?: string;
  distance?: string;
  cadence?: number;
  speed?: number;
  totalCycles?: number;
  stanceTime?: number;
  stanceTimePercent?: number;
  verticalOscillation?: number;
  verticalRatio?: number;
  stepLength?: number;
};

const positiveMetric = (value: unknown): number | null => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

/** FIT 跑步 cadence 以 strides/min 表示，返回每一步长度（毫米）。 */
function deriveStepLengthMm(row: RunningDynamicsSourceRow): number | null {
  const speed = positiveMetric(row.speed);
  const cadence = positiveMetric(row.cadence);
  if (speed === null || cadence === null) return null;
  return (speed * 60 * 1000) / (cadence * 2);
}

function roundedSummary(stats: SeriesStatistics, count = stats.count) {
  return {
    avg: round(stats.average, 2),
    min: round(stats.min, 2),
    max: round(stats.max, 2),
    sum: round(stats.sum, 2),
    count: count.toString(),
  };
}

function summarizeDerivedRows(
  rows: MultiMetricChartResult['rows'],
  metric: string,
): MultiMetricChartResult {
  const stats = new SeriesStatistics();
  for (const row of rows) stats.add(positiveMetric(row[metric]));
  return { rows, metadata: { ...roundedSummary(stats), derived: 1 } };
}

function parseChartTimestamp(value: string | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(
    value.includes('T') ? value : value.replace(' ', 'T'),
  );
  return Number.isFinite(parsed) ? parsed : null;
}

@Injectable()
export class ChartsService {
  constructor(
    private sensorDataService: SensorDataService,
    private activityService: ActivityService,
    private readonly activityQuery: ActivityQueryService,
    private prisma: PrismaService,
    private userService: UserService,
    private readonly i18n: I18nService,
    private readonly pmc: PMCService,
    private readonly activityRead: ActivityReadService,
  ) {}

  private async getWPrimeParameters(
    activity: NonNullable<
      Awaited<ReturnType<ActivityQueryService['getActivityMetricContext']>>
    >,
  ) {
    const snapshot =
      await this.prisma.activityFitnessMetricsSnapshot.findUnique({
        where: { activityId: activity.id },
        select: { cpValue: true, cpValue2: true },
      });
    const profile =
      snapshot?.cpValue == null || snapshot?.cpValue2 == null
        ? await this.userService.getComposedUserProfile(
            activity.userId,
            activity.sportType,
            activity.startTime ?? undefined,
          )
        : undefined;
    const cp = positiveMetric(snapshot?.cpValue ?? profile?.cp);
    const wPrime = positiveMetric(snapshot?.cpValue2 ?? profile?.wPrime);
    return cp && wPrime ? { cp, wPrime } : null;
  }

  /**
   * 活动执行图表查询 (单指标，返回详细序列与统计元数据)
   */
  async executeChartForActivity(
    hashId: string,
    metric: string,
    userId?: string,
  ): Promise<MultiMetricChartResult> {
    // 单活动图表优先走传感器时序；少数派生指标在这里即时计算并返回同一 rows/metadata 形态。
    const activity = await this.activityQuery.getActivityMetricContext(
      hashId,
      userId,
    );
    if (!activity) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.ACTIVITY_NOT_FOUND,
        message: this.i18n?.t('common.error.activity_not_found'),
      });
    }

    // Special handling for W' Balance
    if (metric === 'w_prime_balance') {
      const parameters = await this.getWPrimeParameters(activity);
      if (!parameters) {
        return {
          rows: [],
          metadata: {
            avg: 0,
            max: 0,
            min: 0,
            count: '0',
            error: "No effective CP/W' setting found for this analysis",
          },
        };
      }

      const { cp, wPrime } = parameters;
      const powerRows = await this.sensorDataService.getRecordSeriesMulti(
        activity.id,
        ['power'],
        activity.timezone,
      );
      const balanceResult = calculateTimedWPrimeBalance(
        powerRows.map((row) => ({
          tMs: new Date(row.time).getTime(),
          power:
            row.power != null && Number.isFinite(row.power) ? row.power : null,
        })),
        cp,
        wPrime,
      );
      const balance = balanceResult.values;

      const rows = powerRows.map((r, i) => ({
        time: r.time,
        w_prime_balance:
          balance[i] == null ? null : Math.round(balance[i] as number),
      })) as unknown as MultiMetricChartResult['rows'];

      const stats = new SeriesStatistics();
      for (const value of balance) stats.add(value);

      return {
        rows,
        metadata: {
          avg: round(stats.average, 0),
          min: round(stats.min, 0),
          max: round(stats.max, 0),
          count: rows.length.toString(),
          cp,
          w_prime: wPrime,
          covered_seconds: balanceResult.coveredSeconds,
          unknown_seconds: balanceResult.unknownSeconds,
          tau_seconds: round(balanceResult.tau, 2),
        },
      };
    }

    if (metric === 'power') {
      const rawRows = await this.sensorDataService.getRecordSeriesMulti(
        activity.id,
        ['power', 'calculatedPower'],
        activity.timezone,
      );
      const measured = new SeriesStatistics();
      const calculated = new SeriesStatistics();
      for (const row of rawRows) {
        if (isMeasuredPowerSample(row.power)) measured.add(row.power);
        calculated.add(positiveMetric(row.calculatedPower));
      }
      const measuredCoverage = rawRows.length
        ? measured.count / rawRows.length
        : 0;
      // Measured coverage decides the source. Only estimated series need model metadata.
      const useCalculated = calculated.count > 0 && measuredCoverage < 0.5;
      const stats = useCalculated ? calculated : measured;
      const calculatedSummary = useCalculated
        ? await this.prisma.activityCalculatedPower.findUnique({
            where: { activityId: activity.id },
            select: { model: true, modelVersion: true },
          })
        : null;
      const source = useCalculated ? 'CALCULATED' : 'MEASURED';
      const model = useCalculated
        ? (calculatedSummary?.model ??
          (activity.sportType === $Enums.SportType.RUN
            ? RUNNING_CALCULATED_POWER_MODEL
            : CYCLING_CALCULATED_POWER_MODEL))
        : undefined;
      return {
        rows: rawRows,
        metadata: {
          ...roundedSummary(stats),
          powerSource: source,
          measuredCoverage: round(measuredCoverage, 4),
          ...(model
            ? {
                calculatedPowerModel: model,
                calculatedPowerModelVersion:
                  calculatedSummary?.modelVersion ??
                  CALCULATED_POWER_MODEL_VERSION,
              }
            : {}),
        },
      };
    }

    if (metric === 'aePower') {
      const rawRows = await this.sensorDataService.getRecordSeriesMulti(
        activity.id,
        ['power', 'heartRate'],
        activity.timezone,
      );

      const rows = rawRows.map((r) => {
        const p = Number(r.power ?? 0);
        const hr = Number(r.heartRate ?? 0);
        const value =
          Number.isFinite(p) && Number.isFinite(hr) && p > 0 && hr > 0
            ? round(p / hr, 2)
            : 0;
        return {
          time: r.time,
          distance: r.distance,
          aePower: value,
        };
      }) as unknown as MultiMetricChartResult['rows'];

      const stats = new SeriesStatistics();
      for (const row of rows) stats.add(positiveMetric(row.aePower));
      return { rows, metadata: { ...roundedSummary(stats, rows.length) } };
    }

    if (metric === 're') {
      const [rawRows, userWeight] = await Promise.all([
        this.sensorDataService.getRecordSeriesMulti(
          activity.id,
          ['speed', 'power'],
          activity.timezone,
        ),
        this.userService.getBodyWeightAt(
          activity.userId,
          activity.startTime ?? undefined,
        ),
      ]);

      const rows = rawRows.map((r) => {
        const speed = Number(r.speed ?? 0);
        const power = Number(r.power ?? 0);
        let value = 0;
        if (
          Number.isFinite(speed) &&
          Number.isFinite(power) &&
          speed > 0 &&
          power > 0 &&
          userWeight &&
          userWeight > 0
        ) {
          value = round(speed / (power / userWeight), 2);
        }
        return {
          time: r.time,
          distance: r.distance,
          re: value,
        };
      }) as unknown as MultiMetricChartResult['rows'];

      const stats = new SeriesStatistics();
      for (const row of rows) stats.add(positiveMetric(row.re));
      return {
        rows,
        metadata: {
          ...roundedSummary(stats, rows.length),
          weightKg: userWeight,
        },
      };
    }

    if (metric === 'ei') {
      const rawRows = await this.sensorDataService.getRecordSeriesMulti(
        activity.id,
        ['speed', 'power'],
        activity.timezone,
      );

      const rows = rawRows.map((r) => {
        const speed = Number(r.speed ?? 0);
        const power = Number(r.power ?? 0);
        const speedMPerMin = speed * 60;
        const value =
          Number.isFinite(speedMPerMin) &&
          Number.isFinite(power) &&
          speedMPerMin > 0 &&
          power > 0
            ? round(speedMPerMin / power, 2)
            : 0;
        return {
          time: r.time,
          distance: r.distance,
          ei: value,
        };
      }) as unknown as MultiMetricChartResult['rows'];

      const stats = new SeriesStatistics();
      for (const row of rows) stats.add(positiveMetric(row.ei));
      return { rows, metadata: { ...roundedSummary(stats, rows.length) } };
    }

    if (RUNNING_DYNAMICS_DERIVED_METRICS.has(metric)) {
      const sourceMetrics =
        metric === 'stepLength'
          ? ['stepLength', 'speed', 'cadence']
          : metric === 'verticalRatio'
            ? [
                'verticalRatio',
                'verticalOscillation',
                'stepLength',
                'speed',
                'cadence',
              ]
            : metric === 'totalSteps'
              ? ['totalCycles', 'cadence']
              : ['cadence', 'stanceTime', 'stanceTimePercent'];
      const sourceRows = (await this.sensorDataService.getRecordSeriesMulti(
        activity.id,
        sourceMetrics,
        activity.timezone,
      )) as RunningDynamicsSourceRow[];

      if (metric === 'stepLength') {
        const rows = sourceRows.flatMap((row) => {
          const value =
            positiveMetric(row.stepLength) ?? deriveStepLengthMm(row);
          return value === null
            ? []
            : [
                {
                  time: row.time,
                  distance: row.distance,
                  stepLength: round(value, 2),
                },
              ];
        }) as unknown as MultiMetricChartResult['rows'];
        return summarizeDerivedRows(rows, metric);
      }

      if (metric === 'verticalRatio') {
        const rows = sourceRows.flatMap((row) => {
          const recorded = positiveMetric(row.verticalRatio);
          const oscillation = positiveMetric(row.verticalOscillation);
          const stepLength =
            positiveMetric(row.stepLength) ?? deriveStepLengthMm(row);
          const value =
            recorded ??
            (oscillation !== null && stepLength !== null
              ? round((oscillation / stepLength) * 100, 2)
              : null);
          return value === null
            ? []
            : [
                {
                  time: row.time,
                  distance: row.distance,
                  verticalRatio: value,
                },
              ];
        }) as unknown as MultiMetricChartResult['rows'];
        return summarizeDerivedRows(rows, metric);
      }

      if (metric === 'totalSteps') {
        let maxCycles = 0;
        for (const row of sourceRows) {
          maxCycles = Math.max(maxCycles, positiveMetric(row.totalCycles) ?? 0);
        }
        if (maxCycles > 0) {
          const rows = sourceRows.flatMap((row) => {
            const cycles = positiveMetric(row.totalCycles);
            return cycles === null
              ? []
              : [
                  {
                    time: row.time,
                    distance: row.distance,
                    totalSteps: round(cycles * 2, 0),
                  },
                ];
          }) as unknown as MultiMetricChartResult['rows'];
          const totalSteps = maxCycles * 2;
          return {
            rows,
            metadata: {
              avg: round(totalSteps, 0),
              min: 0,
              max: round(totalSteps, 0),
              sum: round(totalSteps, 0),
              count: rows.length.toString(),
              derived: 1,
              source: 'RECORDED_CYCLES',
            },
          };
        }

        let totalSteps = 0;
        const rows = sourceRows.flatMap((row, index) => {
          const cadence = positiveMetric(row.cadence);
          const currentTime = parseChartTimestamp(row.time);
          const nextTime = parseChartTimestamp(sourceRows[index + 1]?.time);
          if (cadence === null || currentTime === null || nextTime === null) {
            return [];
          }
          const intervalSeconds = (nextTime - currentTime) / 1000;
          // FIT 常见为 1 秒记录；最多接受 30 秒 smart recording 间隔。
          if (intervalSeconds <= 0 || intervalSeconds > 30) return [];
          totalSteps += ((cadence * 2) / 60) * intervalSeconds;
          return [
            {
              time: row.time,
              distance: row.distance,
              totalSteps: round(totalSteps, 2),
            },
          ];
        }) as unknown as MultiMetricChartResult['rows'];
        return {
          rows,
          metadata: {
            avg: round(totalSteps, 0),
            min: 0,
            max: round(totalSteps, 0),
            sum: round(totalSteps, 0),
            count: rows.length.toString(),
            derived: 1,
            source: 'CADENCE_INTEGRATION',
          },
        };
      }

      const rows = sourceRows.flatMap((row) => {
        const cadence = positiveMetric(row.cadence);
        const stanceTime = positiveMetric(row.stanceTime);
        const stanceTimePercent = positiveMetric(row.stanceTimePercent);
        if (
          cadence === null ||
          (stanceTime === null && stanceTimePercent === null)
        ) {
          return [];
        }
        // FIT 跑步 cadence 是 strides/min；展示步频时按 steps/min 计算。
        const stepDurationMs = 60_000 / (cadence * 2);
        const flightTime =
          stanceTime !== null
            ? Math.max(0, stepDurationMs - stanceTime)
            : stepDurationMs * (1 - Math.min(stanceTimePercent!, 100) / 100);
        const value =
          metric === 'flightTime'
            ? round(flightTime, 2)
            : stanceTimePercent !== null
              ? round(Math.max(0, 100 - stanceTimePercent), 2)
              : round((flightTime / stepDurationMs) * 100, 2);
        return [
          {
            time: row.time,
            distance: row.distance,
            [metric]: value,
          },
        ];
      }) as unknown as MultiMetricChartResult['rows'];
      return summarizeDerivedRows(rows, metric);
    }

    const { rows, stats } =
      await this.sensorDataService.getRecordSeriesWithStats(
        activity.id,
        metric,
        activity.timezone,
      );
    const metadata = stats.count
      ? roundedSummary(stats, rows.length)
      : {
          avg: null,
          max: null,
          min: null,
          sum: null,
          count: rows.length.toString(),
        };
    if (
      (metric === 'speed' || metric === 'enhancedSpeed') &&
      stats.count > 0
    ) {
      const canonicalAvgSpeed = resolveCanonicalAverageSpeed({
        distance: activity.distance,
        timerTime: activity.timerTime,
        elapsedTime: activity.elapsedTime,
        avgSpeed: activity.avgSpeed,
        fallbackAvgSpeed: stats.average,
      });
      if (canonicalAvgSpeed != null) {
        metadata.avg = round(canonicalAvgSpeed, 2);
      }
    }
    return { rows, metadata };
  }

  /**
   * Lightweight single-call availability check for multiple activity metrics.
   * Mirrors `executeChartForActivity` availability semantics without transferring
   * full time-series rows for every candidate metric.
   */
  async getActivityMetricAvailability(
    hashId: string,
    metrics: string[],
    userId?: string,
  ): Promise<{ availableMetrics: string[] }> {
    const uniqueMetrics = Array.from(
      new Set(metrics.map((item) => item.trim()).filter(Boolean)),
    ).slice(0, 50);
    if (uniqueMetrics.length === 0) {
      return { availableMetrics: [] };
    }

    const activity = await this.activityQuery.getActivityMetricContext(
      hashId,
      userId,
    );
    if (!activity) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.ACTIVITY_NOT_FOUND,
        message: this.i18n?.t('common.error.activity_not_found'),
      });
    }

    const sourceMetrics = new Set<string>();
    const positiveGroups = new Set<PositiveSampleGroup>();
    const includeGroup = (group: PositiveSampleGroup) => {
      positiveGroups.add(group);
      for (const key of group) sourceMetrics.add(key);
    };
    for (const metric of uniqueMetrics) {
      switch (metric) {
        case 'power':
          sourceMetrics.add('power');
          sourceMetrics.add('calculatedPower');
          break;
        case 'aePower':
          includeGroup(SAMPLE_INPUTS.aePower);
          break;
        case 're':
        case 'ei':
          includeGroup(SAMPLE_INPUTS.speedPower);
          break;
        case 'w_prime_balance':
          sourceMetrics.add('power');
          break;
        case 'stepLength':
          sourceMetrics.add('stepLength');
          includeGroup(SAMPLE_INPUTS.stepLength);
          break;
        case 'verticalRatio':
          sourceMetrics.add('verticalRatio');
          includeGroup(SAMPLE_INPUTS.verticalRatio);
          includeGroup(SAMPLE_INPUTS.verticalRatioFromSpeed);
          break;
        case 'totalSteps':
          sourceMetrics.add('totalCycles');
          sourceMetrics.add('cadence');
          break;
        case 'flightTime':
        case 'flightRatio':
          includeGroup(SAMPLE_INPUTS.flightTime);
          includeGroup(SAMPLE_INPUTS.flightPercent);
          break;
        default:
          sourceMetrics.add(metric);
          break;
      }
    }

    const presence = await this.sensorDataService.getRecordMetricPresence(
      activity.id,
      [...sourceMetrics],
      [...positiveGroups],
    );
    const hasNonNull = (key: string) => (presence[key]?.nonNullCount ?? 0) > 0;
    const hasPositive = (key: string) =>
      (presence[key]?.positiveCount ?? 0) > 0;

    const availableMetrics: string[] = [];
    for (const metric of uniqueMetrics) {
      let available = false;
      switch (metric) {
        case 'power':
          available = hasNonNull('power') || hasNonNull('calculatedPower');
          break;
        case 'aePower':
          available = hasPositiveSample(presence, SAMPLE_INPUTS.aePower);
          break;
        case 're':
          available =
            hasPositiveSample(presence, SAMPLE_INPUTS.speedPower) &&
            (await this.userService.getBodyWeightAt(
              activity.userId,
              activity.startTime ?? undefined,
            )) != null;
          break;
        case 'ei':
          available = hasPositiveSample(presence, SAMPLE_INPUTS.speedPower);
          break;
        case 'w_prime_balance':
          available =
            hasNonNull('power') &&
            Boolean(await this.getWPrimeParameters(activity));
          break;
        case 'stepLength':
          available =
            hasPositive('stepLength') ||
            hasPositiveSample(presence, SAMPLE_INPUTS.stepLength);
          break;
        case 'verticalRatio':
          available =
            hasPositive('verticalRatio') ||
            hasPositiveSample(presence, SAMPLE_INPUTS.verticalRatio) ||
            hasPositiveSample(presence, SAMPLE_INPUTS.verticalRatioFromSpeed);
          break;
        case 'totalSteps':
          available =
            hasPositive('totalCycles') ||
            (presence.cadence?.positiveCount ?? 0) >= 2;
          break;
        case 'flightTime':
        case 'flightRatio':
          available =
            hasPositiveSample(presence, SAMPLE_INPUTS.flightTime) ||
            hasPositiveSample(presence, SAMPLE_INPUTS.flightPercent);
          break;
        default:
          available = hasNonNull(metric);
          break;
      }
      if (available) availableMetrics.push(metric);
    }

    return { availableMetrics };
  }

  async getActivityMetricSummary(
    userId: string,
    key: SummaryKey,
    opts?: {
      timeRange?: { start: string; end: string };
      calendarRange?: { startDate: string; endDate: string };
      timezone?: string;
      sportType?: 'all' | 'Cycling' | 'Run';
      agg?: SummaryAggregation;
      aggVersion?: '1' | '2';
    },
  ) {
    const metric = summaryMetric(key);
    const version = opts?.aggVersion;
    if (version !== undefined && version !== '1' && version !== '2') {
      throw new BadRequestException('Unsupported chart aggregation version');
    }
    const useLocalCalendar = Boolean(opts?.timezone || opts?.calendarRange);
    const tz = opts?.timezone ? requireChartTimezone(opts.timezone) : 'UTC';
    const range = opts?.timeRange;
    const calendarRange = opts?.calendarRange;

    let filterRange:
      | { start: Date; end: Date; exclusiveEnd?: boolean }
      | undefined;
    let fillCalendar: { startDate: string; endDate: string } | undefined;

    if (calendarRange) {
      const startDate = parseCalendarDate(calendarRange.startDate);
      const endDate = parseCalendarDate(calendarRange.endDate);
      if (startDate > endDate) {
        throw new BadRequestException('Invalid chart range');
      }
      filterRange = {
        start: localDayStartUtc(startDate, tz),
        end: localDayEndExclusiveUtc(endDate, tz),
        exclusiveEnd: true,
      };
      fillCalendar = { startDate, endDate };
    } else if (range) {
      const startUtc = chartDate(range.start).toDate();
      const endUtc = chartDate(range.end).toDate();
      filterRange = { start: startUtc, end: endUtc };
      if (useLocalCalendar) {
        fillCalendar = {
          startDate: calendarDateInTimezone(startUtc, tz),
          endDate: calendarDateInTimezone(endUtc, tz),
        };
      }
    }

    const where = summaryFilter(
      userId,
      this.mapSportType(opts?.sportType),
      filterRange,
    );
    const periodExpr = useLocalCalendar
      ? Prisma.sql`to_char(date_trunc('day', ("start_time" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}), 'YYYY-MM-DD')`
      : Prisma.sql`date_trunc('day', "start_time")`;

    // One scan and one snapshot for the daily series and full-range metadata.
    // Computing `period` once in a subquery lets PostgreSQL match GROUPING(period)
    // against GROUPING SETS ((period), ()) even when `period` uses a bound timezone parameter.
    const read = <T>(columns: Prisma.Sql) =>
      this.prisma.$queryRaw<T[]>(Prisma.sql`
        SELECT period,
               GROUPING(period) AS "isTotal",
               ${columns}
        FROM (
          SELECT "t_activity".*,
                 ${periodExpr} AS period
          FROM "t_activity"
          WHERE ${where}
          ${version === '2' && !filterRange ? Prisma.sql`AND "start_time" IS NOT NULL` : Prisma.empty}
        ) AS bucketed
        GROUP BY GROUPING SETS ((period), ())
        ORDER BY 1 ASC
      `);
    if (version === '2') {
      const { agg, columns } = activityAggregation(metric, opts?.agg);
      const rows = await read<ActivityStats>(columns);
      const points = activityPoints(rows, agg);
      const filled = fillCalendar
        ? this.fillMissingCalendarDays(points, fillCalendar, (time) => ({
            time,
            value: metric.kind === 'count' ? 0 : null,
            samples: 0,
          }))
        : this.fillMissingTimePoints(points, range, 'day', (time) => ({
            time,
            value: metric.kind === 'count' ? 0 : null,
            samples: 0,
          }));
      return {
        aggVersion: 2 as const,
        agg,
        rows: filled,
        metadata: activityMetadata(
          metric,
          rows.find((row) => row.isTotal),
        ),
      };
    }
    const rows = await read<MetricSummaryRow>(
      Prisma.sql`${metric.value} AS value${metric.details}`,
    );
    const points = summaryPoints(rows.filter((row) => !row.isTotal));
    return {
      rows: fillCalendar
        ? this.fillMissingCalendarDays(points, fillCalendar, (time) => ({
            time,
            value: 0,
          }))
        : this.fillMissingTimePoints(points, range, 'day', (time) => ({
            time,
            value: 0,
          })),
      metadata: rangeMetadata(
        metric,
        rows.find((row) => row.isTotal),
      ),
    };
  }

  async getChartRowsByMode(
    userId: string,
    key: SummaryKey,
    opts: {
      mode: SummaryPeriod;
      end: string;
      endDate?: string;
      timezone?: string;
      days?: number;
      sportType?: 'all' | 'Cycling' | 'Run';
    },
  ): Promise<Array<{ time: string; value: number | null }>> {
    const metric = summaryMetric(key);
    const { mode, end } = opts;
    if (!['day', 'week', 'month', 'year'].includes(mode)) {
      throw new BadRequestException('Invalid chart period');
    }

    const useLocalCalendar = Boolean(opts.timezone || opts.endDate);
    if (useLocalCalendar) {
      const tz = opts.timezone ? requireChartTimezone(opts.timezone) : 'UTC';
      const endKey = resolveCalendarAnchorDate(opts.endDate, end, tz);
      if (mode === 'day' && opts.days != null && !Number.isFinite(opts.days)) {
        throw new BadRequestException('Invalid chart day count');
      }
      const endUtcDate = dayjs.utc(endKey);
      let startKey = endKey;
      switch (mode) {
        case 'day': {
          const dayCount = Math.min(90, Math.max(1, Math.round(opts.days ?? 30)));
          startKey = addCalendarDays(endKey, -(dayCount - 1));
          break;
        }
        case 'week':
          startKey = endUtcDate
            .subtract(7, 'week')
            .startOf('isoWeek')
            .format('YYYY-MM-DD');
          break;
        case 'month':
          startKey = endUtcDate
            .subtract(11, 'month')
            .startOf('month')
            .format('YYYY-MM-DD');
          break;
        case 'year':
          startKey = endUtcDate
            .subtract(4, 'year')
            .startOf('year')
            .format('YYYY-MM-DD');
          break;
      }

      const where = summaryFilter(userId, this.mapSportType(opts.sportType), {
        start: localDayStartUtc(startKey, tz),
        end: localDayEndExclusiveUtc(endKey, tz),
        exclusiveEnd: true,
      });
      const rows = await this.prisma.$queryRaw<SummaryRow[]>(Prisma.sql`
        SELECT to_char(date_trunc(${mode}::text, ("start_time" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}), 'YYYY-MM-DD') AS period,
               ${metric.value} AS value
        FROM "t_activity"
        WHERE ${where}
        GROUP BY 1
        ORDER BY 1 ASC
      `);
      const nullableMissing = metric.kind === 'avg';
      const points = summaryPointsNullable(rows, nullableMissing);
      return this.fillMissingCalendarPeriods(
        points,
        { startDate: startKey, endDate: endKey },
        mode,
        (time) => ({ time, value: nullableMissing ? null : 0 }),
      );
    }

    const endDate = chartEnd(mode, end);
    let startDate = endDate;
    switch (mode) {
      case 'day':
        if (opts.days != null && !Number.isFinite(opts.days)) {
          throw new BadRequestException('Invalid chart day count');
        }
        startDate = endDate
          .subtract(
            Math.min(90, Math.max(1, Math.round(opts.days ?? 30))) - 1,
            'day',
          )
          .startOf('day');
        break;
      case 'week':
        startDate = endDate.subtract(7, 'week').startOf('isoWeek');
        break;
      case 'month':
        startDate = endDate.subtract(11, 'month').startOf('month');
        break;
      case 'year':
        startDate = endDate.subtract(4, 'year').startOf('year');
        break;
    }

    const where = summaryFilter(userId, this.mapSportType(opts.sportType), {
      start: startDate.toDate(),
      end: endDate.endOf('day').toDate(),
    });
    const rows = await this.prisma.$queryRaw<SummaryRow[]>(Prisma.sql`
      SELECT date_trunc(${mode}::text, "start_time") AS period, ${metric.value} AS value
      FROM "t_activity"
      WHERE ${where}
      GROUP BY 1
      ORDER BY 1 ASC
    `);
    return this.fillMissingTimePoints(
      summaryPoints(rows),
      { start: startDate.toISOString(), end: endDate.toISOString() },
      mode,
      (time) => ({ time, value: 0 }),
    );
  }

  /** Metadata covers only the latest period, unlike the multi-period series. */
  async getChartMetadataByMode(
    userId: string,
    key: SummaryKey,
    opts: {
      mode: SummaryPeriod;
      end: string;
      endDate?: string;
      timezone?: string;
      sportType?: 'all' | 'Cycling' | 'Run';
    },
  ): Promise<{ avg?: string; sum?: string }> {
    const metric = summaryMetric(key);
    const { mode, end } = opts;
    if (!['day', 'week', 'month', 'year'].includes(mode)) {
      throw new BadRequestException('Invalid chart period');
    }
    const useLocalCalendar = Boolean(opts.timezone || opts.endDate);
    let filterRange: { start: Date; end: Date; exclusiveEnd?: boolean };
    if (useLocalCalendar) {
      const tz = opts.timezone ? requireChartTimezone(opts.timezone) : 'UTC';
      const endKey = resolveCalendarAnchorDate(opts.endDate, end, tz);
      const startKey = dayjs
        .utc(endKey)
        .startOf(mode === 'week' ? 'isoWeek' : mode)
        .format('YYYY-MM-DD');
      filterRange = {
        start: localDayStartUtc(startKey, tz),
        end: localDayEndExclusiveUtc(endKey, tz),
        exclusiveEnd: true,
      };
    } else {
      const endDate = chartEnd(mode, end);
      filterRange = {
        start: endDate.startOf(mode === 'week' ? 'isoWeek' : mode).toDate(),
        end: endDate.endOf('day').toDate(),
      };
    }
    const where = summaryFilter(
      userId,
      this.mapSportType(opts.sportType),
      filterRange,
    );
    const [row] = await this.prisma.$queryRaw<
      Pick<SummaryRow, 'value'>[]
    >(Prisma.sql`
      SELECT ${metric.value} AS value
      FROM "t_activity"
      WHERE ${where}
    `);
    const value = Number(row?.value ?? 0).toFixed(2);
    return metric.kind === 'avg' ? { avg: value } : { sum: value };
  }

  /**
   * Weekly or rolling-7-day summary pair for home stat cards.
   */
  async getWeeklySummaryPair(
    userId: string,
    opts: {
      end?: string;
      weekDate?: string;
      endDate?: string;
      timezone?: string;
      window?: 'week' | 'rolling7d';
      sportType?: string;
    },
  ): Promise<
    Record<
      | 'weekPressure'
      | 'weekCount'
      | 'weekDuration'
      | 'weekDistance'
      | 'weekSpeed'
      | 'weekPower'
      | 'weekHeartRate'
      | 'weekClimb'
      | 'weekCalories',
      { current: number | null; previous: number | null }
    >
  > {
    if (
      opts.window !== undefined &&
      opts.window !== 'week' &&
      opts.window !== 'rolling7d'
    ) {
      throw new BadRequestException('Invalid summary window');
    }

    type WindowSpec = {
      activityStart: Date;
      activityEnd: Date;
      exclusiveEnd: boolean;
      pmcStart: Date;
      pmcEnd: Date;
    };

    const useCalendarWindow = Boolean(
      opts.window === 'rolling7d' ||
        opts.weekDate ||
        opts.endDate ||
        opts.timezone,
    );

    let currentWindow: WindowSpec;
    let previousWindow: WindowSpec;

    if (useCalendarWindow) {
      const tz = opts.timezone ? requireChartTimezone(opts.timezone) : 'UTC';
      const anchorKey = resolveCalendarAnchorDate(
        opts.endDate ?? opts.weekDate,
        opts.end,
        tz,
      );

      if (opts.window === 'rolling7d') {
        const curStartKey = addCalendarDays(anchorKey, -6);
        const curEndKey = anchorKey;
        const prevStartKey = addCalendarDays(anchorKey, -13);
        const prevEndKey = addCalendarDays(anchorKey, -7);
        currentWindow = {
          activityStart: localDayStartUtc(curStartKey, tz),
          activityEnd: localDayEndExclusiveUtc(curEndKey, tz),
          exclusiveEnd: true,
          pmcStart: dayjs.utc(curStartKey).startOf('day').toDate(),
          pmcEnd: dayjs.utc(curEndKey).endOf('day').toDate(),
        };
        previousWindow = {
          activityStart: localDayStartUtc(prevStartKey, tz),
          activityEnd: localDayEndExclusiveUtc(prevEndKey, tz),
          exclusiveEnd: true,
          pmcStart: dayjs.utc(prevStartKey).startOf('day').toDate(),
          pmcEnd: dayjs.utc(prevEndKey).endOf('day').toDate(),
        };
      } else {
        const curMondayKey = dayjs
          .utc(anchorKey)
          .startOf('isoWeek')
          .format('YYYY-MM-DD');
        const curSundayKey = addCalendarDays(curMondayKey, 6);
        const prevMondayKey = addCalendarDays(curMondayKey, -7);
        const prevSundayKey = addCalendarDays(curMondayKey, -1);
        currentWindow = {
          activityStart: localDayStartUtc(curMondayKey, tz),
          activityEnd: localDayEndExclusiveUtc(curSundayKey, tz),
          exclusiveEnd: true,
          pmcStart: dayjs.utc(curMondayKey).startOf('day').toDate(),
          pmcEnd: dayjs.utc(curSundayKey).endOf('day').toDate(),
        };
        previousWindow = {
          activityStart: localDayStartUtc(prevMondayKey, tz),
          activityEnd: localDayEndExclusiveUtc(prevSundayKey, tz),
          exclusiveEnd: true,
          pmcStart: dayjs.utc(prevMondayKey).startOf('day').toDate(),
          pmcEnd: dayjs.utc(prevSundayKey).endOf('day').toDate(),
        };
      }
    } else {
      const currentEnd = chartDate(opts.end ?? '').endOf('isoWeek');
      const prevEnd = currentEnd.subtract(1, 'week').endOf('isoWeek');
      currentWindow = {
        activityStart: currentEnd.startOf('isoWeek').startOf('day').toDate(),
        activityEnd: currentEnd.endOf('day').toDate(),
        exclusiveEnd: false,
        pmcStart: currentEnd.startOf('isoWeek').startOf('day').toDate(),
        pmcEnd: currentEnd.endOf('day').toDate(),
      };
      previousWindow = {
        activityStart: prevEnd.startOf('isoWeek').startOf('day').toDate(),
        activityEnd: prevEnd.endOf('day').toDate(),
        exclusiveEnd: false,
        pmcStart: prevEnd.startOf('isoWeek').startOf('day').toDate(),
        pmcEnd: prevEnd.endOf('day').toDate(),
      };
    }

    type WeeklyPairKey =
      | 'weekPressure'
      | 'weekCount'
      | 'weekDuration'
      | 'weekDistance'
      | 'weekSpeed'
      | 'weekPower'
      | 'weekHeartRate'
      | 'weekClimb'
      | 'weekCalories';
    const result: Record<
      WeeklyPairKey,
      { current: number | null; previous: number | null }
    > = {
      weekPressure: { current: 0, previous: 0 },
      weekCount: { current: 0, previous: 0 },
      weekDuration: { current: 0, previous: 0 },
      weekDistance: { current: 0, previous: 0 },
      weekSpeed: { current: null, previous: null },
      weekPower: { current: null, previous: null },
      weekHeartRate: { current: null, previous: null },
      weekClimb: { current: 0, previous: 0 },
      weekCalories: { current: 0, previous: 0 },
    };

    const mappedSport = this.mapSportType(opts?.sportType);
    const nullableAverage = (raw: number | null | undefined) => {
      if (raw == null) return null;
      const numeric = Number(raw);
      return Number.isFinite(numeric) ? numeric : null;
    };

    const summarizeWindow = async (spec: WindowSpec) => {
      const where: Prisma.ActivityWhereInput = {
        ...readyActivityWhere({ userId }),
        startTime: spec.exclusiveEnd
          ? { gte: spec.activityStart, lt: spec.activityEnd }
          : { gte: spec.activityStart, lte: spec.activityEnd },
      };
      if (mappedSport) where.sportType = mappedSport;

      const aggregate = await this.activityRead.aggregate({
        _count: { _all: true },
        _sum: {
          elapsedTime: true,
          distance: true,
          ascent: true,
          calories: true,
        },
        _avg: {
          avgSpeed: true,
          avgPower: true,
          avgHeartRate: true,
        },
        where,
      });

      return {
        weekCount: Number(aggregate._count?._all ?? 0),
        weekDuration: Number(aggregate._sum?.elapsedTime ?? 0),
        weekDistance: Number(aggregate._sum?.distance ?? 0),
        weekSpeed: nullableAverage(aggregate._avg?.avgSpeed),
        weekPower: nullableAverage(aggregate._avg?.avgPower),
        weekHeartRate: nullableAverage(aggregate._avg?.avgHeartRate),
        weekClimb: Number(aggregate._sum?.ascent ?? 0),
        weekCalories: Number(aggregate._sum?.calories ?? 0),
      };
    };

    const pickPressureField = () => {
      if (mappedSport === $Enums.SportType.RUN) return 'runningValue' as const;
      if (mappedSport === $Enums.SportType.CYCLING)
        return 'cyclingValue' as const;
      if (mappedSport === $Enums.SportType.SWIM)
        return 'swimmingValue' as const;
      return 'dailyValue' as const;
    };
    const field = pickPressureField();

    const sumWindowPressure = async (spec: WindowSpec) => {
      const sums = await this.pmc.sumLoadBySport(
        userId,
        spec.pmcStart,
        spec.pmcEnd,
      );
      const raw = sums[field];
      const v = Number(raw ?? 0);
      return Number.isFinite(v) ? v : 0;
    };

    const [current, previous, currentPressure, prevPressure] =
      await Promise.all([
        summarizeWindow(currentWindow),
        summarizeWindow(previousWindow),
        sumWindowPressure(currentWindow),
        sumWindowPressure(previousWindow),
      ]);

    const averageKeys = new Set<keyof typeof current>([
      'weekSpeed',
      'weekPower',
      'weekHeartRate',
    ]);

    for (const key of Object.keys(current) as Array<keyof typeof current>) {
      const currentValue = current[key];
      const previousValue = previous[key];
      if (averageKeys.has(key)) {
        result[key] = {
          current:
            typeof currentValue === 'number' && Number.isFinite(currentValue)
              ? currentValue
              : null,
          previous:
            typeof previousValue === 'number' && Number.isFinite(previousValue)
              ? previousValue
              : null,
        };
      } else {
        result[key] = {
          current:
            typeof currentValue === 'number' && Number.isFinite(currentValue)
              ? currentValue
              : 0,
          previous:
            typeof previousValue === 'number' && Number.isFinite(previousValue)
              ? previousValue
              : 0,
        };
      }
    }

    result.weekPressure = { current: currentPressure, previous: prevPressure };

    return result;
  }

  private fillMissingCalendarDays<T extends { time: string }>(
    rows: T[],
    range: { startDate: string; endDate: string },
    missing: (time: string) => T,
  ): T[] {
    const existingDates = new Map(rows.map((row) => [row.time, row]));
    const filledRows: T[] = [];
    let current = dayjs.utc(range.startDate);
    const endMs = dayjs.utc(range.endDate).valueOf();
    while (current.valueOf() <= endMs) {
      const time = current.format('YYYY-MM-DD');
      filledRows.push(existingDates.get(time) ?? missing(time));
      current = current.add(1, 'day');
    }
    return filledRows;
  }

  private fillMissingCalendarPeriods<T extends { time: string }>(
    rows: T[],
    range: { startDate: string; endDate: string },
    granularity: SummaryPeriod,
    missing: (time: string) => T,
  ): T[] {
    const existingDates = new Map(rows.map((row) => [row.time, row]));
    const filledRows: T[] = [];
    let current = dayjs
      .utc(range.startDate)
      .startOf(granularity === 'week' ? 'isoWeek' : granularity);
    const endMs = dayjs.utc(range.endDate).valueOf();
    while (current.valueOf() <= endMs) {
      const time = current.format('YYYY-MM-DD');
      filledRows.push(existingDates.get(time) ?? missing(time));
      current = current.add(1, granularity);
    }
    return filledRows;
  }

  /**
   * 填补缺失的时间点
   */
  private fillMissingTimePoints<T extends { time: string }>(
    rows: T[],
    range: { start: string; end: string } | undefined,
    granularity: SummaryPeriod,
    missing: (time: string) => T,
  ): T[] {
    if (!range) return rows;
    const start = dayjs.utc(range.start);
    const end = dayjs.utc(range.end).valueOf();
    // Both queries already truncate periods to UTC boundaries in PostgreSQL.
    const existingDates = new Map(rows.map((row) => [row.time, row]));
    const filledRows: T[] = [];
    let current = start.startOf(
      granularity === 'week' ? 'isoWeek' : granularity,
    );
    while (current.valueOf() <= end) {
      const time = current.toISOString();
      filledRows.push(existingDates.get(time) ?? missing(time));
      current = current.add(1, granularity);
    }
    return filledRows;
  }

  private mapSportType(
    val?: string | $Enums.SportType,
  ): $Enums.SportType | undefined {
    if (!val || val === 'all') return undefined;
    const raw = typeof val === 'string' ? val : val;
    const normalized =
      typeof raw === 'string' ? raw.toUpperCase().replace(/[\s-]/g, '_') : raw;
    if (typeof normalized !== 'string') return normalized;

    if (
      Object.values($Enums.SportType).includes(normalized as $Enums.SportType)
    ) {
      return normalized as $Enums.SportType;
    }

    const mappings: Record<string, $Enums.SportType> = {
      CYCLING: $Enums.SportType.CYCLING,
      RIDE: $Enums.SportType.CYCLING,
      BIKE: $Enums.SportType.CYCLING,
      BIKING: $Enums.SportType.CYCLING,
      RUN: $Enums.SportType.RUN,
      RUNNING: $Enums.SportType.RUN,
      WALK: $Enums.SportType.RUN,
      WALKING: $Enums.SportType.RUN,
      HIKE: $Enums.SportType.RUN,
      SWIM: $Enums.SportType.SWIM,
      SWIMMING: $Enums.SportType.SWIM,
    };

    return mappings[normalized] ?? $Enums.SportType.UNKNOWN;
  }

  async getStrengthSummary(
    userId: string,
    days: 7 | 14 | 30 = 7,
    opts?: { timezone?: string; endDate?: string; earlierDays?: number },
  ) {
    // Calendar charts can request up to 12 additional 30-day blocks. Keep
    // the comparison total scoped to the immediately preceding period.
    const requested = opts?.earlierDays ?? days;
    const earlierDays =
      Number.isInteger(requested) && requested >= days && requested <= 360
        ? requested
        : days;
    const useLocalCalendar = Boolean(opts?.timezone || opts?.endDate);
    const tz = opts?.timezone ? requireChartTimezone(opts.timezone) : 'UTC';
    const now = new Date();

    let currentStartKey: string;
    let currentEndKey: string;
    let queryStart: Date;
    let queryEnd: Date;
    let exclusiveEnd = false;

    if (useLocalCalendar) {
      currentEndKey = opts?.endDate
        ? parseCalendarDate(opts.endDate)
        : calendarDateInTimezone(now, tz);
      currentStartKey = addCalendarDays(currentEndKey, -(days - 1));
      const previousStartKey = addCalendarDays(currentStartKey, -earlierDays);
      queryStart = localDayStartUtc(previousStartKey, tz);
      queryEnd = localDayEndExclusiveUtc(currentEndKey, tz);
      exclusiveEnd = true;
    } else {
      const currentEnd = new Date(
        Date.UTC(
          now.getUTCFullYear(),
          now.getUTCMonth(),
          now.getUTCDate(),
          23,
          59,
          59,
          999,
        ),
      );
      const currentStart = new Date(
        currentEnd.getTime() - (days - 1) * 86_400_000,
      );
      currentStart.setUTCHours(0, 0, 0, 0);
      const previousStart = new Date(
        currentStart.getTime() - earlierDays * 86_400_000,
      );
      currentStartKey = currentStart.toISOString().slice(0, 10);
      currentEndKey = currentEnd.toISOString().slice(0, 10);
      queryStart = previousStart;
      queryEnd = currentEnd;
    }

    const rows = await this.activityRead.findMany({
      where: readyActivityWhere({
        userId,
        mergedIntoActivityId: null,
        startTime: exclusiveEnd
          ? { gte: queryStart, lt: queryEnd }
          : { gte: queryStart, lte: queryEnd },
        OR: [
          { sportDefinitionCode: 'STRENGTH_TRAINING' },
          { strengthExercises: { some: {} } },
        ],
      }),
      select: {
        startTime: true,
        timerTime: true,
        elapsedTime: true,
        strengthExercises: {
          select: {
            sets: {
              select: {
                setType: true,
                completedReps: true,
                loadValue: true,
                loadUnit: true,
                actualRpe: true,
                actualRir: true,
              },
            },
          },
        },
      },
      orderBy: { startTime: 'asc' },
    });

    type Bucket = {
      sessions: number;
      totalSets: number;
      warmupSets: number;
      workingSets: number;
      failureSets: number;
      totalReps: number;
      totalVolumeKg: number;
      durationSeconds: number;
    };
    const emptyBucket = (): Bucket => ({
      sessions: 0,
      totalSets: 0,
      warmupSets: 0,
      workingSets: 0,
      failureSets: 0,
      totalReps: 0,
      totalVolumeKg: 0,
      durationSeconds: 0,
    });
    const current = emptyBucket();
    const previous = emptyBucket();
    const comparisonStart = addCalendarDays(currentStartKey, -days);
    const dailyMap = new Map<string, Bucket>();
    for (let i = -earlierDays; i < days; i += 1) {
      dailyMap.set(addCalendarDays(currentStartKey, i), emptyBucket());
    }

    for (const row of rows) {
      if (!row.startTime) continue;
      const rowDayKey = useLocalCalendar
        ? calendarDateInTimezone(row.startTime, tz)
        : row.startTime.toISOString().slice(0, 10);
      const inCurrent =
        rowDayKey >= currentStartKey && rowDayKey <= currentEndKey;
      const dayBucket = dailyMap.get(rowDayKey);
      if (!dayBucket) continue;
      const target = inCurrent
        ? current
        : rowDayKey >= comparisonStart
          ? previous
          : undefined;

      const duration = Math.round(
        Number(row.timerTime ?? row.elapsedTime ?? 0) || 0,
      );
      let setsCount = 0;
      let warmupCount = 0;
      let workingCount = 0;
      let failureCount = 0;
      let repsCount = 0;
      let volumeKg = 0;

      for (const exercise of row.strengthExercises) {
        for (const set of exercise.sets) {
          setsCount += 1;
          const isWarmup = set.setType === 'WARMUP';
          const isFailure =
            !isWarmup &&
            ((set.actualRpe != null && set.actualRpe >= 9.5) ||
              (set.actualRir != null && set.actualRir <= 0.5));
          if (isWarmup) {
            warmupCount += 1;
          } else if (isFailure) {
            failureCount += 1;
          } else {
            workingCount += 1;
          }
          const reps = Number(set.completedReps ?? 0) || 0;
          repsCount += reps;
          const rawWeight = Number(set.loadValue ?? 0) || 0;
          if (rawWeight > 0 && reps > 0) {
            const weightKg =
              set.loadUnit === 'LB' ? rawWeight * 0.45359237 : rawWeight;
            volumeKg += weightKg * reps;
          }
        }
      }

      for (const bucket of target ? [target, dayBucket] : [dayBucket]) {
        bucket.sessions += 1;
        bucket.totalSets += setsCount;
        bucket.warmupSets += warmupCount;
        bucket.workingSets += workingCount;
        bucket.failureSets += failureCount;
        bucket.totalReps += repsCount;
        bucket.totalVolumeKg += volumeKg;
        bucket.durationSeconds += duration;
      }
    }

    const roundBucket = (b: Bucket): Bucket => ({
      sessions: b.sessions,
      totalSets: b.totalSets,
      warmupSets: b.warmupSets,
      workingSets: b.workingSets,
      failureSets: b.failureSets,
      totalReps: b.totalReps,
      totalVolumeKg: Math.round(b.totalVolumeKg),
      durationSeconds: b.durationSeconds,
    });

    const rowsByDate = [...dailyMap].map(([date, bucket]) => ({
      date,
      ...roundBucket(bucket),
    }));
    return {
      days,
      range: {
        from: currentStartKey,
        to: currentEndKey,
      },
      current: roundBucket(current),
      previous: roundBucket(previous),
      daily: rowsByDate.slice(earlierDays),
      earlierDaily: rowsByDate.slice(0, earlierDays),
    };
  }
}
