import type { Prisma, SportType } from '@prisma/client';
import { effectiveTimezoneQuery } from '@/api/user/effective-timezone-query';
import { normalizeIanaTimezone } from '@/timezone/athlete-timezone';
import { readyActivityWhere } from '@/utils/activity-ready-where';

import {
  calendarWeekRange,
  type CalendarWeekStart,
} from '@shared/calendar-week';
import { addCalendarDays, isCalendarDate } from '@shared/plan-calendar';
import dayjs = require('dayjs');
import utc = require('dayjs/plugin/utc');
import timezonePlugin = require('dayjs/plugin/timezone');
dayjs.extend(utc);
dayjs.extend(timezonePlugin);

export type ReviewPeriod =
  | { weekOf: string }
  | { from: string; through: string };

// Compare civil dates and wall-clock time, including across a DST change.
// Each midnight is localized separately. Adding 168 hours would shift it.
export function resolveReviewPeriod(
  period: ReviewPeriod,
  timezone: string,
  first: CalendarWeekStart = 'monday',
  asOf: Date,
) {
  const { from, to: through } =
    'weekOf' in period
      ? calendarWeekRange(period.weekOf, first)
      : { from: period.from, to: period.through };
  const range = { from, through };
  if (
    !isCalendarDate(range.from) ||
    !isCalendarDate(range.through) ||
    range.from > range.through
  )
    throw new RangeError('Invalid review period');
  const days = dayjs.utc(range.through).diff(dayjs.utc(range.from), 'day') + 1;
  const local = (date: string) => dayjs.tz(date, timezone).toDate();
  const start = local(range.from),
    end = local(addCalendarDays(range.through, 1));
  const until = new Date(Math.min(end.valueOf(), asOf.valueOf()));
  const previousStart = local(addCalendarDays(range.from, -days));
  const clock = dayjs(until).tz(timezone);
  const previousEnd =
    asOf >= end
      ? start
      : asOf <= start
        ? previousStart
        : local(
            addCalendarDays(clock.format('YYYY-MM-DD'), -days) +
              clock.format('[T]HH:mm:ss.SSS'),
          );
  return {
    range,
    timezone,
    asOf,
    current: { gte: start, lt: until },
    previous: { gte: previousStart, lt: previousEnd },
  };
}

type Period = ReturnType<typeof resolveReviewPeriod>;
type Session = {
  id: string;
  status: string;
  day: string;
  independent: boolean;
  completedAt: Date | null;
  hasHistory: boolean;
  links: { activityId: number; manual: boolean }[];
};

export function classifyReviewPlan(
  sessions: Session[],
  period: Period,
  coveredDays: Set<string>,
) {
  const rows = [...new Map(sessions.map((s) => [s.id, s])).values()];
  const today = dayjs(period.asOf).tz(period.timezone).format('YYYY-MM-DD');
  const evidence: Record<
    | 'linked'
    | 'manual'
    | 'skipped'
    | 'missed'
    | 'unknown'
    | 'future'
    | 'movedPlaceholder'
    | 'independent',
    string[]
  > = {
    linked: [],
    manual: [],
    skipped: [],
    missed: [],
    unknown: [],
    future: [],
    movedPlaceholder: [],
    independent: [],
  };
  const candidates = rows.filter(
    (s) =>
      !s.independent &&
      s.day <= today &&
      !['MOVED', 'SKIPPED'].includes(s.status),
  );
  const assigned = new Set<string>(),
    claimed = new Set<number>();
  // Prefer explicit bindings. Competing claims at equal priority stay unknown.
  for (const manual of [true, false]) {
    const claims = new Map<number, Set<string>>();
    for (const s of candidates) {
      if (assigned.has(s.id)) continue;
      for (const link of s.links) {
        if (link.manual !== manual || claimed.has(link.activityId)) continue;
        const ids = claims.get(link.activityId) ?? new Set<string>();
        ids.add(s.id);
        claims.set(link.activityId, ids);
      }
    }
    for (const [activityId, ids] of claims) {
      claimed.add(activityId);
      if (ids.size === 1) assigned.add([...ids][0]);
    }
  }
  for (const row of rows) {
    const { id, status, day, completedAt } = row;
    if (row.independent) evidence.independent.push(id);
    else if (status === 'MOVED') evidence.movedPlaceholder.push(id);
    else if (day > today) evidence.future.push(id);
    else if (status === 'SKIPPED') evidence.skipped.push(id);
    else if (assigned.has(id)) evidence.linked.push(id);
    else if (
      status === 'DONE' &&
      completedAt &&
      completedAt <= period.asOf &&
      !row.hasHistory &&
      !row.links.length
    )
      evidence.manual.push(id);
    else if (day === today && status === 'PLANNED' && !row.links.length)
      evidence.future.push(id);
    else if (
      status === 'PLANNED' &&
      !row.hasHistory &&
      !row.links.length &&
      coveredDays.has(day)
    )
      evidence.missed.push(id);
    else evidence.unknown.push(id);
  }
  const completed = evidence.linked.length + evidence.manual.length;
  const assessableDue =
    completed + evidence.skipped.length + evidence.missed.length;
  return {
    ...evidence,
    completed,
    assessableDue,
    completionRate: assessableDue ? completed / assessableDue : null,
  };
}

type Db = Prisma.TransactionClient;
export type ReviewRequest = {
  period: ReviewPeriod;
  asOf: Date;
  sport?: SportType;
  compare?: 'previous_elapsed';
  training: boolean;
  plan: boolean;
};
type LoadRow = {
  fitnessMetricsSnapshot?: { actualLoad?: number | null } | null;
  coggan?: { bikeStress?: number | null } | null;
  trimp?: { trimp100?: number | null } | null;
};

export function readActivityActualLoad(row: LoadRow) {
  return (
    [
      row.fitnessMetricsSnapshot?.actualLoad,
      row.coggan?.bikeStress,
      row.trimp?.trimp100,
    ].find(
      (value): value is number =>
        typeof value === 'number' && Number.isFinite(value) && value >= 0,
    ) ?? null
  );
}

export function reviewActivityTotals(
  rows: Array<
    LoadRow & { timerTime?: number | null; elapsedTime?: number | null }
  >,
) {
  let seconds = 0,
    missingDuration = 0,
    total = 0,
    covered = 0;
  for (const row of rows) {
    const duration = row.timerTime ?? row.elapsedTime;
    if (duration != null && Number.isFinite(duration) && duration >= 0)
      seconds += duration;
    else missingDuration++;
    const value = readActivityActualLoad(row);
    if (value !== null) {
      total += value;
      covered++;
    }
  }
  return {
    durationMinutes: Math.round(seconds / 6) / 10,
    missingDuration,
    covered,
    total: covered ? Math.round(total * 100) / 100 : null,
  };
}

export async function readTrainingReview(
  db: Db,
  userId: string,
  options: ReviewRequest,
) {
  const { asOf, sport, training } = options;
  const [zone, first] = await Promise.all([
    db.userBodyMetric.findFirst(effectiveTimezoneQuery(userId, asOf)),
    db.userSetting.findUnique({
      where: { userId_category: { userId, category: 'CALENDAR_WEEK_START' } },
      select: { value: true },
    }),
  ]);
  const timezone = normalizeIanaTimezone(zone?.value) ?? 'UTC';
  const period = resolveReviewPeriod(
    options.period,
    timezone,
    first?.value === 'sunday' ? 'sunday' : 'monday',
    asOf,
  );
  const activities = (startTime: Period['current'], load: boolean) =>
    db.activity.findMany({
      where: readyActivityWhere({
        userId,
        startTime,
        ...(sport ? { sportType: sport } : {}),
      }),
      orderBy: [{ startTime: 'asc' }, { hashId: 'asc' }],
      select: {
        hashId: true,
        startTime: true,
        timerTime: true,
        elapsedTime: true,
        ...(load
          ? {
              fitnessMetricsSnapshot: { select: { actualLoad: true } },
              coggan: { select: { bikeStress: true } },
              trimp: { select: { trimp100: true } },
            }
          : {}),
      },
    });
  const [rows, previous, plan] = await Promise.all([
    activities(period.current, training),
    options.compare ? activities(period.previous, false) : null,
    options.plan ? readReviewPlan(db, userId, period, sport) : undefined,
  ]);
  // Activity is the canonical row, uniquely identified by hashId, not a source upload.
  const totals = reviewActivityTotals(rows);
  const prior = previous && reviewActivityTotals(previous);
  const local = (date: Date) => dayjs(date).tz(timezone).format();
  const last = rows.at(-1)?.startTime;
  const partialDuration =
    totals.missingDuration > 0 || !!prior?.missingDuration;
  return {
    asOf: local(asOf),
    timezone,
    range: period.range,
    observedThrough: local(period.current.lt),
    activities: {
      count: rows.length,
      durationMinutes: totals.durationMinutes,
      ids: rows.map((a) => a.hashId),
      lastStart: last ? local(last) : null,
      source: 'ready_activities' as const,
    },
    ...(training
      ? {
          load: {
            total: totals.total,
            unit: 'training_load' as const,
            coveredActivities: totals.covered,
            totalActivities: rows.length,
          },
        }
      : {}),
    ...(prior
      ? {
          comparison: {
            previousMinutes: prior.durationMinutes,
            deltaMinutes: partialDuration
              ? null
              : Math.round(
                  (totals.durationMinutes - prior.durationMinutes) * 10,
                ) / 10,
          },
        }
      : {}),
    ...(plan ? { plan } : {}),
    limitations: [
      ...(!rows.length ? ['NO_ACTIVITIES'] : []),
      ...(partialDuration ? ['PARTIAL_DURATION'] : []),
      ...(training && totals.covered < rows.length ? ['PARTIAL_LOAD'] : []),
      ...(plan && !plan.hasPlan ? ['NO_PLAN'] : []),
      ...(plan?.unknown.length ? ['INCOMPLETE_ACTIVITY_SOURCE'] : []),
    ],
  };
}

// A recent activity is not evidence that any other day was synchronized.
// Accept only full-day source windows fetched after the day ended. Pending
// imports or a still-processing activity veto a negative conclusion.
async function coveredReviewDays(
  db: Db,
  userId: string,
  period: Period,
  sessions: Session[],
) {
  const days = new Set(
    sessions
      .filter((s) => s.status === 'PLANNED' && !s.hasHistory && !s.independent)
      .map((s) => s.day),
  );
  const covered = new Set<string>();
  if (!days.size) return covered;
  const { gte, lt } = period.current;
  const [windows, unfinished] = await Promise.all([
    db.originActivitySyncRequest.findMany({
      where: { userId, windowStart: { lt }, windowEnd: { gt: gte } },
      select: {
        windowStart: true,
        windowEnd: true,
        status: true,
        startedAt: true,
        completedAt: true,
        sourceObjects: {
          where: {
            userId,
            resolutionStatus: { notIn: ['RESOLVED', 'NOT_FOUND', 'DISMISSED'] },
          },
          select: { id: true },
          take: 1,
        },
      },
    }),
    db.activity.findMany({
      where: {
        userId,
        state: 1,
        startTime: { gte, lt },
        readyAt: null,
        OR: [
          { processingStatus: null },
          { processingStatus: { not: 'READY' } },
        ],
      },
      select: { startTime: true },
    }),
  ]);
  for (const day of days) {
    const start = dayjs.tz(day, period.timezone).toDate();
    const end = dayjs.tz(addCalendarDays(day, 1), period.timezone).toDate();
    if (
      end > period.asOf ||
      unfinished.some(
        (a) => a.startTime && a.startTime >= start && a.startTime < end,
      )
    )
      continue;
    const sources = windows.filter(
      (w) => w.windowStart < end && w.windowEnd > start,
    );
    if (
      sources.length &&
      sources.every(
        (w) =>
          w.status === 'COMPLETED' &&
          w.completedAt &&
          w.completedAt <= period.asOf &&
          w.startedAt &&
          w.startedAt >= end &&
          w.windowStart <= start &&
          w.windowEnd >= end &&
          !w.sourceObjects.length,
      )
    )
      covered.add(day);
  }
  return covered;
}

export async function readReviewPlan(
  db: Db,
  userId: string,
  period: Period,
  sport?: SportType,
) {
  const primary = await db.plan.findFirst({
    where: { userId, status: 'ACTIVE' },
    select: { id: true, startDate: true },
  });
  const { from, through } = period.range;
  const days = [
    { scheduledDate: { gte: new Date(from), lte: new Date(through) } },
  ] as Prisma.PlanWorkoutWhereInput[];
  if (primary?.startDate) {
    const offset = (day: string) =>
      dayjs.utc(day).diff(dayjs.utc(primary.startDate), 'day');
    days.push({
      planId: primary.id,
      scheduledDate: null,
      dayOffset: { gte: offset(from), lte: offset(through) },
    });
  }
  const rows = await db.planWorkout.findMany({
    where: {
      userId,
      ...(sport ? { sportType: sport } : {}),
      AND: [
        {
          OR: [{ planId: null }, ...(primary ? [{ planId: primary.id }] : [])],
        },
        { OR: days },
      ],
    },
    orderBy: [{ scheduledDate: 'asc' }, { sessionIndex: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      planId: true,
      scheduledDate: true,
      dayOffset: true,
      status: true,
      completedAt: true,
      _count: { select: { links: true } },
      links: {
        where: {
          role: 'PRIMARY',
          unlinkedAt: null,
          linkedAt: { lte: period.asOf },
          activity: readyActivityWhere({
            userId,
            startTime: { lt: period.current.lt },
          }),
        },
        select: { activityId: true, source: true },
      },
    },
  });
  const sessions = rows.map((row) => ({
    id: row.id,
    status: row.status,
    completedAt: row.completedAt,
    independent: row.planId === null,
    day:
      row.scheduledDate?.toISOString().slice(0, 10) ??
      addCalendarDays(
        primary!.startDate!.toISOString().slice(0, 10),
        row.dayOffset,
      ),
    hasHistory: row._count.links > 0,
    links: row.links.map((l) => ({
      activityId: l.activityId,
      manual: l.source === 'MANUAL',
    })),
  }));
  return {
    hasPlan: !!primary,
    ...classifyReviewPlan(
      sessions,
      period,
      await coveredReviewDays(db, userId, period, sessions),
    ),
  };
}
