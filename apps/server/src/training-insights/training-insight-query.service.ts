import { effectiveTimezoneQuery } from '@/api/user/effective-timezone-query';
import { Injectable } from '@nestjs/common';
import { SportType } from '@prisma/client';
import dayjs = require('dayjs');
import isoWeek = require('dayjs/plugin/isoWeek');
import timezonePlugin = require('dayjs/plugin/timezone');
import utcPlugin = require('dayjs/plugin/utc');
import { ActivityQueryService } from '@/api/activity/activity-query.service';
import { UserQueryService } from '@/api/user/user-query.service';
import { PMCService } from '@/training-load/pmc.service';
import { PlanQueryService } from '@/api/plan/application/plan-query.service';
import { normalizeIanaTimezone } from '@/timezone/athlete-timezone';
import {
  calendarWeekRange,
  type CalendarWeekStart,
} from '@shared/calendar-week';
import { computeReliableAcRatio } from '@shared/fitness-thresholds';
import { addCalendarDays, isCalendarDate } from '@shared/plan-calendar';
import {
  computeActivityStreakSummary,
  dayOfWeekLabel,
  resolveActivityLocalYmd,
} from '@/api/ai/core/calendar-facts.util';
import {
  formatActivityTemporalFactsFromRow,
  resolveActivityEffectiveTimezoneFromRow,
  type ActivityTemporalRow,
} from '@/timezone/activity-temporal.util';
import {
  extractProviderSportTypeFromSources,
  resolveEffectiveAiSportType,
} from '@/api/ai/core/ai-activity-sport.util';

export const READINESS_SPORT_ALIASES: Record<
  string,
  'RUN' | 'CYCLING' | 'SWIM'
> = {
  RUN: SportType.RUN,
  RUNNING: SportType.RUN,
  CYCLING: SportType.CYCLING,
  CYCLE: SportType.CYCLING,
  BIKE: SportType.CYCLING,
  BIKING: SportType.CYCLING,
  RIDE: SportType.CYCLING,
  RIDING: SportType.CYCLING,
  SWIM: SportType.SWIM,
  SWIMMING: SportType.SWIM,
};

export function normalizeReadinessSportType(
  value?: string,
): 'RUN' | 'CYCLING' | 'SWIM' | undefined {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return undefined;
  const upper = trimmed.toUpperCase();
  if (upper === 'ALL') return undefined;
  const resolved = READINESS_SPORT_ALIASES[upper];
  if (!resolved) {
    throw new Error(`Unsupported sportType filter: ${trimmed}`);
  }
  return resolved;
}

dayjs.extend(isoWeek['default'] || isoWeek);
dayjs.extend(utcPlugin['default'] || utcPlugin);
dayjs.extend(timezonePlugin['default'] || timezonePlugin);

type LoadPeriod = {
  userId: string;
  from: string;
  to: string;
  sportType?: string;
};

type PmcLoadField =
  | 'runningValue'
  | 'cyclingValue'
  | 'swimmingValue'
  | 'dailyValue';

const LOAD_FIELDS = {
  dailyValue: true,
  runningValue: true,
  cyclingValue: true,
  swimmingValue: true,
} as const;
const SERIES_FIELDS = {
  ...LOAD_FIELDS,
  date: true,
  ATL: true,
  CTL: true,
  TSB: true,
} as const;

function sumStoredLoad(
  rows: readonly Record<PmcLoadField, number | null>[],
  field: PmcLoadField,
) {
  return rows.reduce((sum, row) => sum + Number(row[field] ?? 0), 0);
}

@Injectable()
export class TrainingInsightQueryService {
  constructor(
    private readonly pmc: PMCService,
    private readonly activities: ActivityQueryService,
    private readonly plans: PlanQueryService,
    private readonly users: UserQueryService,
  ) {}

  async getSnapshot(args: {
    userId: string;
    asOf?: string;
    sportType?: string;
    calendarWeekStart?: CalendarWeekStart;
  }) {
    const timezone = await this.timezone(args.userId);
    const asOf = args.asOf ?? dayjs().tz(timezone).format('YYYY-MM-DD');
    if (!isCalendarDate(asOf)) throw new Error('Invalid asOf date');
    const sportType = this.sportType(args.sportType);
    const loadField = this.loadField(sportType);
    // PMC and scheduledDate store calendar keys. Activities store instants,
    // so only their inclusive cutoff uses the athlete's local time zone.
    const day = dayjs.utc(asOf);
    const [rows, recent, plannedWorkouts, calendarWeekStart] =
      await Promise.all([
        this.pmc.listRange(
          args.userId,
          day.subtract(55, 'day').toDate(),
          day.endOf('day').toDate(),
          { orderBy: 'asc', select: SERIES_FIELDS },
        ),
        this.activities.getRecentActivitiesForAi({
          userId: args.userId,
          limit: 20,
          sportType,
          to: dayjs.tz(asOf, timezone).endOf('day').toDate(),
        }),
        this.plans.listWorkoutsForMcp({
          userId: args.userId,
          from: day.toDate(),
          to: day.add(7, 'day').endOf('day').toDate(),
          sportType,
          offset: 0,
          limit: 3,
        }),
        args.calendarWeekStart ??
          this.users.getPreferredCalendarWeekStart(args.userId),
      ]);
    const records = rows.map((row) => ({
      date: row.date.toISOString().slice(0, 10),
      load: Number(row[loadField] ?? 0),
      atl: row.ATL,
      ctl: row.CTL,
      tsb: row.TSB,
    }));

    const window = (days: number, offsetDays = 0) => {
      const end = addCalendarDays(asOf, -offsetDays);
      const start = addCalendarDays(end, -(days - 1));
      const selected = records.filter(
        (row) => row.date >= start && row.date <= end,
      );
      const totalLoad = this.sum(selected);
      return {
        rawLoad: totalLoad,
        summary: {
          totalLoad: this.round(totalLoad, 1),
          avgDailyLoad: this.round(totalLoad / days, 1),
          activeDays: selected.filter((row) => row.load >= 10).length,
        },
      };
    };

    const latest = records.at(-1);
    const currentWeek = calendarWeekRange(asOf, calendarWeekStart);
    const previousWeek = calendarWeekRange(asOf, calendarWeekStart, -1);
    const elapsedDays = Math.max(
      1,
      Math.min(7, dayjs.utc(asOf).diff(dayjs.utc(currentWeek.from), 'day') + 1),
    );
    const previousWeekSameElapsedTo = addCalendarDays(
      previousWeek.from,
      elapsedDays - 1,
    );
    const currentWeekLoad = this.sum(
      records.filter((row) => row.date >= currentWeek.from && row.date <= asOf),
    );
    const previousWeekLoad = this.sum(
      records.filter(
        (row) =>
          row.date >= previousWeek.from &&
          row.date <= previousWeekSameElapsedTo,
      ),
    );
    const previousFullWeekLoad = this.sum(
      records.filter(
        (row) => row.date >= previousWeek.from && row.date <= previousWeek.to,
      ),
    );
    const last7 = window(7);
    const last14 = window(14);
    const last28 = window(28);

    const activityStreak = computeActivityStreakSummary(
      recent.map((activity) => ({
        sportType: resolveEffectiveAiSportType(
          activity.sportType ? String(activity.sportType) : null,
          activity.sportDefinitionCode ?? null,
          extractProviderSportTypeFromSources(activity.activitySources),
        ),
        startTime: activity.startTime,
        timezone: resolveActivityEffectiveTimezoneFromRow(
          activity as ActivityTemporalRow,
          timezone,
        ),
      })),
      asOf,
      timezone,
    );

    const scoredDays = records.filter((row) => row.load > 0).length;
    const acwrReadout = computeReliableAcRatio({
      atl: this.finite(latest?.atl),
      ctl: this.finite(latest?.ctl),
      scoredDays,
    });

    return {
      asOf,
      dayOfWeek: dayOfWeekLabel(asOf).dayOfWeek,
      timezone,
      sportType,
      loadField,
      latestAvailableDate: latest?.date,
      dataMaturity: acwrReadout.dataMaturity,
      ...(acwrReadout.suppressedReason
        ? { acRatioSuppressedReason: acwrReadout.suppressedReason }
        : {}),
      current: {
        ATL: this.optionalFinite(latest?.atl),
        CTL: this.optionalFinite(latest?.ctl),
        TSB: this.optionalFinite(latest?.tsb),
        AC_ratio: acwrReadout.acRatio ?? undefined,
      },
      activityStreak,
      windows: {
        last7: last7.summary,
        last14: last14.summary,
        last28: last28.summary,
      },
      deltas: {
        load7VsPrev7: this.round(last7.rawLoad - window(7, 7).rawLoad, 1),
        load14VsPrev14: this.round(last14.rawLoad - window(14, 14).rawLoad, 1),
        load28VsPrev28: this.round(last28.rawLoad - window(28, 28).rawLoad, 1),
      },
      week: {
        from: currentWeek.from,
        to: currentWeek.to,
        calendarWeekStart,
        currentLoad: this.round(currentWeekLoad, 1),
        previousLoad: this.round(previousWeekLoad, 1),
        previousFullWeekLoad: this.round(previousFullWeekLoad, 1),
        elapsedDays,
        comparisonWindow:
          elapsedDays < 7
            ? ('SAME_ELAPSED_DAYS' as const)
            : ('FULL_WEEK' as const),
        delta: this.round(currentWeekLoad - previousWeekLoad, 1),
        deltaPct:
          previousWeekLoad > 0
            ? this.round(
                ((currentWeekLoad - previousWeekLoad) / previousWeekLoad) * 100,
                1,
              )
            : undefined,
      },
      recentActivities: recent.slice(0, 7).map((activity) => {
        const temporalRow = activity as ActivityTemporalRow;
        const temporal = formatActivityTemporalFactsFromRow(temporalRow, {
          athleteTimezone: timezone,
          anchorLocalDate: asOf,
        });
        const localDate =
          temporal?.localDate ??
          resolveActivityLocalYmd(
            {
              startTime: activity.startTime,
              timezone:
                temporal?.timezone ??
                resolveActivityEffectiveTimezoneFromRow(temporalRow, timezone),
            },
            timezone,
          );
        const effectiveSportType = resolveEffectiveAiSportType(
          activity.sportType ? String(activity.sportType) : null,
          activity.sportDefinitionCode ?? null,
          extractProviderSportTypeFromSources(activity.activitySources),
        );
        return {
          hashId: activity.hashId,
          sportType: effectiveSportType,
          ...(activity.sportDefinitionCode
            ? { sportDefinitionCode: activity.sportDefinitionCode }
            : {}),
          startTime: activity.startTime?.toISOString(),
          ...(localDate
            ? {
                activityDate: localDate,
                localDate,
                dayOfWeek:
                  temporal?.dayOfWeek ?? dayOfWeekLabel(localDate).dayOfWeek,
              }
            : {}),
          ...(temporal
            ? {
                localTime: temporal.localTime,
                localDateTime: temporal.localDateTime,
                localTimeOfDay: temporal.localTimeOfDay,
                timezone: temporal.timezone,
                ...(temporal.relativeDay
                  ? { relativeDay: temporal.relativeDay }
                  : {}),
              }
            : {}),
          durationMin:
            typeof activity.timerTime === 'number'
              ? this.round(activity.timerTime / 60, 1)
              : typeof activity.elapsedTime === 'number'
                ? this.round(activity.elapsedTime / 60, 1)
                : undefined,
          distanceKm:
            typeof activity.distance === 'number'
              ? this.round(activity.distance / 1000, 2)
              : undefined,
          avgHr:
            typeof activity.avgHeartRate === 'number'
              ? Math.round(activity.avgHeartRate)
              : undefined,
          avgPower:
            typeof activity.avgPower === 'number'
              ? Math.round(activity.avgPower)
              : undefined,
          load:
            typeof activity.aiLoad === 'number'
              ? this.round(activity.aiLoad, 1)
              : undefined,
        };
      }),
      plannedWorkouts: plannedWorkouts.slice(0, 3).map((workout) => ({
        id: workout.id,
        scheduledDate:
          workout.scheduledDate?.toISOString().slice(0, 10) ?? null,
        sportType: String(workout.sportType),
        name: workout.name ?? null,
        status: String(workout.status),
        plannedDurationMin:
          workout.plannedDurationSeconds == null
            ? null
            : this.round(workout.plannedDurationSeconds / 60, 1),
        estimatedLoad: workout.estimatedLoad ?? null,
      })),
    };
  }

  async getTrainingLoad(args: LoadPeriod) {
    const [period, timezone] = await Promise.all([
      this.loadPeriod(args),
      this.timezone(args.userId),
    ]);
    const { range, sportType, rows, loadField, totalLoad } = period;
    return {
      range,
      timezone,
      sportType,
      totalLoad: this.round(totalLoad, 1),
      series: rows.map((row) => ({
        date: row.date.toISOString().slice(0, 10),
        load: this.round(Number(row[loadField] ?? 0), 1),
        atl: this.finite(row.ATL),
        ctl: this.finite(row.CTL),
        tsb: this.finite(row.TSB),
      })),
    };
  }

  private async loadPeriod(args: LoadPeriod) {
    const from = dayjs.utc(args.from).startOf('day');
    const to = dayjs.utc(args.to).endOf('day');
    if (!from.isValid() || !to.isValid() || to.isBefore(from)) {
      throw new Error('Invalid training load range');
    }
    if (to.startOf('day').diff(from, 'day') > 179) {
      throw new Error('Training load range cannot exceed 180 days');
    }
    const sportType = this.sportType(args.sportType);
    const loadField = this.loadField(sportType);
    const rows = await this.pmc.listRange(
      args.userId,
      from.toDate(),
      to.toDate(),
      { orderBy: 'asc', select: SERIES_FIELDS },
    );
    return {
      range: { from: args.from, to: args.to },
      sportType: sportType ?? null,
      loadField,
      rows,
      totalLoad: sumStoredLoad(rows, loadField),
    };
  }

  async comparePeriods(args: {
    userId: string;
    periodA: { from: string; to: string };
    periodB: { from: string; to: string };
    sportType?: string;
  }) {
    const [timezone, periodA, periodB] = await Promise.all([
      this.timezone(args.userId),
      this.loadPeriod({
        userId: args.userId,
        ...args.periodA,
        sportType: args.sportType,
      }),
      this.loadPeriod({
        userId: args.userId,
        ...args.periodB,
        sportType: args.sportType,
      }),
    ]);
    const summarize = (period: typeof periodA) => {
      const days =
        dayjs.utc(period.range.to).diff(dayjs.utc(period.range.from), 'day') +
        1;
      return {
        ...period.range,
        days,
        totalLoad: this.round(period.totalLoad, 1),
        averageDailyLoad: this.round(period.totalLoad / days, 1),
        activeDays: period.rows.filter(
          (row) => Number(row[period.loadField] ?? 0) >= 10,
        ).length,
      };
    };
    const a = summarize(periodA);
    const b = summarize(periodB);
    const deltaLoad = periodA.totalLoad - periodB.totalLoad;
    return {
      timezone,
      sportType: periodA.sportType,
      periodA: a,
      periodB: b,
      delta: {
        totalLoad: this.round(deltaLoad, 1),
        averageDailyLoad: this.round(
          periodA.totalLoad / a.days - periodB.totalLoad / b.days,
          1,
        ),
        activeDays: a.activeDays - b.activeDays,
        totalLoadPercent:
          periodB.totalLoad > 0
            ? this.round((deltaLoad / periodB.totalLoad) * 100, 1)
            : null,
      },
    };
  }

  async getBreakdown(args: { userId: string; from: string; to: string }) {
    const timezone = await this.timezone(args.userId);
    const from = dayjs.utc(args.from).startOf('day');
    const to = dayjs.utc(args.to).endOf('day');
    if (!from.isValid() || !to.isValid() || to.isBefore(from)) {
      throw new Error('Invalid training breakdown range');
    }
    if (to.startOf('day').diff(from, 'day') > 179) {
      throw new Error('Training breakdown range cannot exceed 180 days');
    }
    const rows = await this.pmc.listRange(
      args.userId,
      from.toDate(),
      to.toDate(),
      { orderBy: 'asc', select: LOAD_FIELDS },
    );
    const totalLoad = sumStoredLoad(rows, 'dailyValue');
    const definitions = [
      ['RUN', 'runningValue'],
      ['CYCLING', 'cyclingValue'],
      ['SWIM', 'swimmingValue'],
    ] as const;
    const items = definitions.map(([sportType, field]) => {
      const load = sumStoredLoad(rows, field);
      return {
        sportType,
        load,
        sharePercent:
          totalLoad > 0 ? this.round((load / totalLoad) * 100, 1) : 0,
        activeDays: rows.filter((row) => Number(row[field] ?? 0) >= 10).length,
      };
    });
    const attributedLoad = items.reduce((sum, item) => sum + item.load, 0);
    const otherLoad = Math.max(0, totalLoad - attributedLoad);
    return {
      range: { from: args.from, to: args.to },
      timezone,
      totalLoad: this.round(totalLoad, 1),
      activeDays: rows.filter((row) => Number(row.dailyValue ?? 0) >= 10)
        .length,
      items: items.map((item) => ({ ...item, load: this.round(item.load, 1) })),
      other: {
        load: this.round(otherLoad, 1),
        sharePercent:
          totalLoad > 0 ? this.round((otherLoad / totalLoad) * 100, 1) : 0,
      },
    };
  }

  async getReadiness(args: {
    userId: string;
    asOf?: string;
    sportType?: string;
  }) {
    const snapshot = await this.getSnapshot(args);
    const latest = snapshot.latestAvailableDate
      ? dayjs(snapshot.latestAvailableDate)
      : null;
    const freshnessDays = latest
      ? Math.max(0, dayjs(snapshot.asOf).diff(latest, 'day'))
      : null;
    const ratio = snapshot.current.AC_ratio ?? null;
    const tsb = snapshot.current.TSB ?? null;
    const ratioBand: 'UNKNOWN' | 'LOW' | 'BALANCED' | 'HIGH' =
      ratio == null
        ? 'UNKNOWN'
        : ratio < 0.8
          ? 'LOW'
          : ratio <= 1.3
            ? 'BALANCED'
            : 'HIGH';
    const formBand:
      | 'UNKNOWN'
      | 'VERY_NEGATIVE'
      | 'NEGATIVE'
      | 'NEUTRAL'
      | 'POSITIVE' =
      tsb == null
        ? 'UNKNOWN'
        : tsb <= -20
          ? 'VERY_NEGATIVE'
          : tsb < -10
            ? 'NEGATIVE'
            : tsb < 10
              ? 'NEUTRAL'
              : 'POSITIVE';
    const dataStatus: 'NO_DATA' | 'CURRENT' | 'STALE' =
      freshnessDays == null
        ? 'NO_DATA'
        : freshnessDays <= 2
          ? 'CURRENT'
          : 'STALE';
    return {
      asOf: snapshot.asOf,
      timezone: snapshot.timezone,
      sportType: snapshot.sportType ?? null,
      latestAvailableDate: snapshot.latestAvailableDate ?? null,
      dataStatus,
      dataMaturity: snapshot.dataMaturity,
      ...(snapshot.acRatioSuppressedReason
        ? { acRatioSuppressedReason: snapshot.acRatioSuppressedReason }
        : {}),
      freshnessDays,
      signals: {
        atl: snapshot.current.ATL ?? null,
        ctl: snapshot.current.CTL ?? null,
        tsb,
        acuteChronicRatio: ratio,
        ratioBand,
        formBand,
        last7Load: snapshot.windows.last7.totalLoad,
        previous7Load: this.round(
          snapshot.windows.last7.totalLoad - snapshot.deltas.load7VsPrev7,
          1,
        ),
        activeDaysLast7: snapshot.windows.last7.activeDays,
      },
      advisory:
        'These are observational training-load signals, not a medical assessment or a directive to train.',
    };
  }

  async getActivityStatistics(args: {
    userId: string;
    from: string;
    to: string;
    sportType?: string;
  }) {
    const timezone = await this.timezone(args.userId);
    const from = dayjs.tz(args.from, timezone).startOf('day');
    const to = dayjs.tz(args.to, timezone).endOf('day');
    if (!from.isValid() || !to.isValid() || to.isBefore(from)) {
      throw new Error('Invalid activity statistics range');
    }
    if (to.startOf('day').diff(from, 'day') > 365) {
      throw new Error('Activity statistics range cannot exceed 366 days');
    }
    const sportType = this.sportType(args.sportType);
    const limit = 1_000;
    const rows = await this.activities.getStatisticsRowsForMcp({
      userId: args.userId,
      from: from.toDate(),
      to: to.toDate(),
      sportType,
      limit,
    });
    const selected = rows.slice(0, limit);
    const summarize = (items: typeof selected) => {
      const durations = items.flatMap((item) => {
        const seconds = item.timerTime ?? item.elapsedTime;
        return typeof seconds === 'number' && Number.isFinite(seconds)
          ? [seconds]
          : [];
      });
      const distances = items.flatMap((item) =>
        typeof item.distance === 'number' && Number.isFinite(item.distance)
          ? [item.distance]
          : [],
      );
      const loads = items.flatMap((item) =>
        typeof item.actualLoad === 'number' && Number.isFinite(item.actualLoad)
          ? [item.actualLoad]
          : [],
      );
      const percentage = (covered: number) =>
        items.length > 0 ? this.round((covered / items.length) * 100, 1) : 0;
      return {
        activityCount: items.length,
        activeDays: new Set(
          items.flatMap((item) =>
            item.startTime
              ? [dayjs(item.startTime).tz(timezone).format('YYYY-MM-DD')]
              : [],
          ),
        ).size,
        durationMinutes:
          durations.length > 0
            ? this.round(
                durations.reduce((sum, value) => sum + value, 0) / 60,
                1,
              )
            : null,
        distanceKm:
          distances.length > 0
            ? this.round(
                distances.reduce((sum, value) => sum + value, 0) / 1_000,
                2,
              )
            : null,
        trainingLoad:
          loads.length > 0
            ? this.round(
                loads.reduce((sum, value) => sum + value, 0),
                1,
              )
            : null,
        coverage: {
          durationPercent: percentage(durations.length),
          distancePercent: percentage(distances.length),
          trainingLoadPercent: percentage(loads.length),
        },
      };
    };
    const buckets = new Map<string, typeof selected>();
    for (const row of selected) {
      const key = resolveEffectiveAiSportType(
        row.sportType ? String(row.sportType) : null,
        (row as { sportDefinitionCode?: string | null }).sportDefinitionCode ??
          null,
        extractProviderSportTypeFromSources(
          (
            row as {
              activitySources?: ReadonlyArray<{ metadata?: unknown }> | null;
            }
          ).activitySources,
        ),
      );
      buckets.set(key, [...(buckets.get(key) ?? []), row]);
    }
    return {
      range: { from: args.from, to: args.to },
      timezone,
      sportType: sportType ?? null,
      totals: summarize(selected),
      bySport: [...buckets]
        .map(([type, items]) => ({ sportType: type, ...summarize(items) }))
        .sort((left, right) => right.activityCount - left.activityCount),
      truncated: rows.length > limit,
      countingRule:
        'Statistics use up to the 1,000 most recent ready activities in the requested range. Coverage reports how many included activities stored each metric.',
    };
  }

  async getConsistency(args: {
    userId: string;
    days: number;
    asOf?: string;
    sportType?: string;
  }) {
    const timezone = await this.timezone(args.userId);
    const asOf = args.asOf
      ? dayjs.tz(args.asOf, timezone).startOf('day')
      : dayjs().tz(timezone).startOf('day');
    if (!asOf.isValid()) throw new Error('Invalid consistency date');
    const from = asOf.subtract(args.days - 1, 'day').startOf('day');
    const sportType = this.sportType(args.sportType);
    const loadField = this.loadField(sportType);
    const rows = await this.pmc.listRange(
      args.userId,
      dayjs.utc(from.format('YYYY-MM-DD')).toDate(),
      dayjs.utc(asOf.format('YYYY-MM-DD')).endOf('day').toDate(),
      { orderBy: 'asc', select: { ...LOAD_FIELDS, date: true } },
    );
    const series = rows.map((row) => ({
      date: row.date.toISOString().slice(0, 10),
      load: Number(row[loadField] ?? 0),
    }));
    const loads = series.map((row) => row.load);
    const mean =
      loads.length > 0
        ? loads.reduce((sum, value) => sum + value, 0) / loads.length
        : 0;
    const variance =
      loads.length > 0
        ? loads.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
          loads.length
        : 0;
    const standardDeviation = Math.sqrt(variance);
    let longestActiveDayStreak = 0;
    let currentStreak = 0;
    let previousDate: dayjs.Dayjs | null = null;
    for (const point of series) {
      const pointDate = dayjs.utc(point.date);
      const consecutive =
        previousDate != null && pointDate.diff(previousDate, 'day') === 1;
      currentStreak =
        point.load >= 10 ? (consecutive ? currentStreak + 1 : 1) : 0;
      longestActiveDayStreak = Math.max(longestActiveDayStreak, currentStreak);
      previousDate = pointDate;
    }
    const currentActiveDayStreak =
      series.at(-1)?.date === asOf.format('YYYY-MM-DD') ? currentStreak : 0;
    const weeks = new Map<
      string,
      {
        weekStart: string;
        load: number;
        activeDays: number;
        storedDays: number;
      }
    >();
    const calendarWeekStart = await this.users.getPreferredCalendarWeekStart(
      args.userId,
    );
    for (const point of series) {
      const weekStart = calendarWeekRange(point.date, calendarWeekStart).from;
      const bucket = weeks.get(weekStart) ?? {
        weekStart,
        load: 0,
        activeDays: 0,
        storedDays: 0,
      };
      bucket.load += point.load;
      bucket.activeDays += point.load >= 10 ? 1 : 0;
      bucket.storedDays += 1;
      weeks.set(weekStart, bucket);
    }
    const weekly = [...weeks.values()].map((week) => ({
      ...week,
      load: this.round(week.load, 1),
    }));
    return {
      range: {
        from: from.format('YYYY-MM-DD'),
        to: asOf.format('YYYY-MM-DD'),
        days: args.days,
      },
      timezone,
      sportType: sportType ?? null,
      storedDays: series.length,
      coveragePercent: this.round((series.length / args.days) * 100, 1),
      activeDays: series.filter((point) => point.load >= 10).length,
      longestActiveDayStreak,
      currentActiveDayStreak,
      dailyLoadMean: this.round(mean, 1),
      dailyLoadStandardDeviation: this.round(standardDeviation, 1),
      loadVariabilityCoefficient:
        mean > 0 ? this.round(standardDeviation / mean, 2) : null,
      weekly,
      countingRule:
        'An active day has stored load of at least 10. Missing PMC dates are not converted to zero and break streaks; coverage shows the stored-day share.',
    };
  }

  private sportType(value?: string): 'RUN' | 'CYCLING' | 'SWIM' | undefined {
    return normalizeReadinessSportType(value);
  }

  private loadField(sportType?: SportType): PmcLoadField {
    if (sportType === SportType.RUN) return 'runningValue';
    if (sportType === SportType.CYCLING) return 'cyclingValue';
    if (sportType === SportType.SWIM) return 'swimmingValue';
    return 'dailyValue';
  }

  private async timezone(userId: string) {
    const metric = await this.users
      .bodyMetrics()
      .findFirst(effectiveTimezoneQuery(userId));
    return normalizeIanaTimezone(metric?.value) ?? 'UTC';
  }

  private sum(rows: Array<{ load: number }>) {
    return rows.reduce(
      (sum, row) => sum + (Number.isFinite(row.load) ? row.load : 0),
      0,
    );
  }

  private finite(value: unknown) {
    return typeof value === 'number' && Number.isFinite(value)
      ? this.round(value, 1)
      : null;
  }

  private optionalFinite(value: unknown) {
    return this.finite(value) ?? undefined;
  }

  private round(value: number, digits: number) {
    const factor = 10 ** digits;
    return Math.round(value * factor) / factor;
  }
}
