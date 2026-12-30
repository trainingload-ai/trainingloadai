import {
  calendarWeekRange,
  type CalendarWeekStart,
} from '@shared/calendar-week';
import { addCalendarDays, isCalendarDate } from '@shared/plan-calendar';
import { dayDiffByYmd, localDateYmd } from './ai-common.util';

const DAY_OF_WEEK_FULL = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

const DAY_OF_WEEK_SHORT = [
  'Sun',
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
] as const;

export type DayOfWeekInfo = {
  dayOfWeek: string;
  shortDayOfWeek: string;
  /** ISO-8601 weekday: Monday = 1 .. Sunday = 7. */
  isoWeekday: number;
};

export function dayOfWeekLabel(ymd: string): DayOfWeekInfo {
  if (!isCalendarDate(ymd)) {
    return { dayOfWeek: 'Unknown', shortDayOfWeek: 'Unk', isoWeekday: 0 };
  }
  const parsed = new Date(`${ymd}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) {
    return { dayOfWeek: 'Unknown', shortDayOfWeek: 'Unk', isoWeekday: 0 };
  }
  const utcDay = parsed.getUTCDay();
  return {
    dayOfWeek: DAY_OF_WEEK_FULL[utcDay] ?? 'Unknown',
    shortDayOfWeek: DAY_OF_WEEK_SHORT[utcDay] ?? 'Unk',
    isoWeekday: utcDay === 0 ? 7 : utcDay,
  };
}

export type WorkoutExecutionState =
  | 'COMPLETED'
  | 'MISSED_OR_UNLINKED'
  | 'SKIPPED'
  | 'TODAY_PLANNED'
  | 'UPCOMING_PLANNED';

export type WorkoutExecutionInfo = {
  executionState: WorkoutExecutionState;
  completed: boolean;
};

export type RelativeDayAnchorLabel =
  | 'yesterday'
  | 'today'
  | 'tomorrow'
  | 'day_after_tomorrow'
  | `in_${number}_days`
  | `${number}_days_ago`;

export type RelativeDayAnchor = {
  dayOffset: number;
  relativeDay: RelativeDayAnchorLabel;
};

/**
 * Derive an explicit athlete-local execution state for a calendar workout so
 * models never treat an uncompleted past PLANNED row as a finished session.
 */
export function resolveWorkoutExecutionState(
  workout: {
    date?: string | null;
    scheduledDate?: string | null;
    status?: string | null;
    linkedActivityCount?: number | null;
    matched?: boolean | null;
  },
  todayYmd?: string | null,
): WorkoutExecutionInfo {
  const status = String(workout.status ?? '').toUpperCase();
  const linked =
    Number(workout.linkedActivityCount ?? 0) > 0 || workout.matched === true;
  if (status === 'DONE' || linked) {
    return { executionState: 'COMPLETED', completed: true };
  }
  if (status === 'SKIPPED') {
    return { executionState: 'SKIPPED', completed: false };
  }
  const dateYmd = (workout.date ?? workout.scheduledDate ?? '').slice(0, 10);
  if (
    todayYmd &&
    isCalendarDate(todayYmd) &&
    dateYmd &&
    isCalendarDate(dateYmd)
  ) {
    if (dateYmd < todayYmd) {
      return { executionState: 'MISSED_OR_UNLINKED', completed: false };
    }
    if (dateYmd === todayYmd) {
      return { executionState: 'TODAY_PLANNED', completed: false };
    }
    return { executionState: 'UPCOMING_PLANNED', completed: false };
  }
  return { executionState: 'UPCOMING_PLANNED', completed: false };
}

/**
 * Compute server-side calendar day offset and semantic relative-day label
 * against the athlete-local anchor date.
 */
export function relativeDayAnchor(
  dateYmd: string | null | undefined,
  todayYmd: string | null | undefined,
): RelativeDayAnchor | null {
  if (
    !dateYmd ||
    !todayYmd ||
    !isCalendarDate(dateYmd) ||
    !isCalendarDate(todayYmd)
  ) {
    return null;
  }
  const dayOffset = dayDiffByYmd(todayYmd, dateYmd);
  if (!Number.isFinite(dayOffset)) return null;
  let relativeDay: RelativeDayAnchorLabel;
  if (dayOffset === -1) relativeDay = 'yesterday';
  else if (dayOffset === 0) relativeDay = 'today';
  else if (dayOffset === 1) relativeDay = 'tomorrow';
  else if (dayOffset === 2) relativeDay = 'day_after_tomorrow';
  else if (dayOffset > 2) relativeDay = `in_${dayOffset}_days`;
  else relativeDay = `${Math.abs(dayOffset)}_days_ago`;
  return { dayOffset, relativeDay };
}

export function buildWeekDayLookup(
  from: string,
  to: string,
  maxDays = 21,
  todayYmd?: string,
): string {
  if (!isCalendarDate(from) || !isCalendarDate(to) || from > to) return '';
  const hasToday = Boolean(todayYmd && isCalendarDate(todayYmd));
  const items: string[] = [];
  let cursor = from;
  while (cursor <= to && items.length < maxDays) {
    const { shortDayOfWeek } = dayOfWeekLabel(cursor);
    let suffix = '';
    if (hasToday) {
      const anchor = relativeDayAnchor(cursor, todayYmd);
      if (anchor) {
        if (anchor.dayOffset === -1) suffix = '[-1d/yesterday]';
        else if (anchor.dayOffset === 0) suffix = '[0d/today]';
        else if (anchor.dayOffset === 1) suffix = '[+1d/tomorrow]';
        else if (anchor.dayOffset >= 2 && anchor.dayOffset <= 7) {
          suffix = `[+${anchor.dayOffset}d]`;
        }
      }
    }
    items.push(`${cursor}(${shortDayOfWeek})${suffix}`);
    cursor = addCalendarDays(cursor, 1);
  }
  return items.join(', ');
}

export type ActivityStreakInput = {
  sportType?: string | null;
  activityDate?: string | null;
  localDate?: string | null;
  startTime?: Date | string | null;
  timezone?: string | null;
};

export type SportStreakInfo = {
  days: number;
  from: string;
  to: string;
  includesToday: boolean;
};

export type ActivityStreakSummary = {
  asOf: string;
  consecutiveActiveDays: {
    days: number;
    from: string | null;
    to: string | null;
    includesToday: boolean;
  };
  consecutiveSportDays: Record<string, SportStreakInfo>;
  last7dActiveDays: number;
  last7dSessionCount: number;
  last7dBySport: Record<string, number>;
  last7dDates: string[];
};

export function resolveActivityLocalYmd(
  input: ActivityStreakInput,
  fallbackTimezone?: string | null,
): string | null {
  if (input.localDate && isCalendarDate(input.localDate)) {
    return input.localDate;
  }
  if (input.activityDate && isCalendarDate(input.activityDate)) {
    return input.activityDate;
  }
  if (!input.startTime) return null;
  const dateObj =
    input.startTime instanceof Date
      ? input.startTime
      : new Date(String(input.startTime));
  if (Number.isNaN(dateObj.getTime())) return null;
  const tz = input.timezone || fallbackTimezone || 'UTC';
  return (
    localDateYmd(dateObj, tz) ??
    localDateYmd(dateObj, 'UTC') ??
    dateObj.toISOString().slice(0, 10)
  );
}

function computeConsecutiveRun(
  dates: ReadonlySet<string>,
  asOfYmd: string,
): {
  days: number;
  from: string | null;
  to: string | null;
  includesToday: boolean;
} {
  if (!isCalendarDate(asOfYmd) || dates.size === 0) {
    return { days: 0, from: null, to: null, includesToday: false };
  }
  const includesToday = dates.has(asOfYmd);
  const yesterday = addCalendarDays(asOfYmd, -1);
  let anchor: string | null = null;
  if (includesToday) {
    anchor = asOfYmd;
  } else if (dates.has(yesterday)) {
    anchor = yesterday;
  }
  if (!anchor) {
    return { days: 0, from: null, to: null, includesToday: false };
  }
  let days = 0;
  let cursor = anchor;
  let earliest = anchor;
  while (dates.has(cursor) && days < 366) {
    days += 1;
    earliest = cursor;
    cursor = addCalendarDays(cursor, -1);
  }
  return {
    days,
    from: earliest,
    to: anchor,
    includesToday,
  };
}

export function computeActivityStreakSummary(
  activities: ReadonlyArray<ActivityStreakInput>,
  asOfYmd: string,
  timezone?: string | null,
): ActivityStreakSummary {
  const safeAsOf = isCalendarDate(asOfYmd)
    ? asOfYmd
    : new Date().toISOString().slice(0, 10);
  const last7From = addCalendarDays(safeAsOf, -6);

  const allDates = new Set<string>();
  const datesBySport = new Map<string, Set<string>>();
  const last7DatesSet = new Set<string>();
  const last7dBySport: Record<string, number> = {};
  let last7dSessionCount = 0;

  for (const activity of activities) {
    const localYmd = resolveActivityLocalYmd(activity, timezone);
    if (!localYmd || localYmd > safeAsOf) continue;
    allDates.add(localYmd);

    const sport = String(activity.sportType ?? '')
      .trim()
      .toUpperCase();
    if (sport) {
      let set = datesBySport.get(sport);
      if (!set) {
        set = new Set<string>();
        datesBySport.set(sport, set);
      }
      set.add(localYmd);
    }

    if (localYmd >= last7From && localYmd <= safeAsOf) {
      last7DatesSet.add(localYmd);
      last7dSessionCount += 1;
      if (sport) {
        last7dBySport[sport] = (last7dBySport[sport] ?? 0) + 1;
      }
    }
  }

  const consecutiveActiveDays = computeConsecutiveRun(allDates, safeAsOf);
  const consecutiveSportDays: Record<string, SportStreakInfo> = {};
  for (const [sport, sportDates] of [...datesBySport.entries()].sort(
    ([a], [b]) => a.localeCompare(b),
  )) {
    const streak = computeConsecutiveRun(sportDates, safeAsOf);
    if (streak.days > 0 && streak.from && streak.to) {
      consecutiveSportDays[sport] = {
        days: streak.days,
        from: streak.from,
        to: streak.to,
        includesToday: streak.includesToday,
      };
    }
  }

  const last7dDates = [...last7DatesSet]
    .sort()
    .map((date) => `${date} (${dayOfWeekLabel(date).shortDayOfWeek})`);

  return {
    asOf: safeAsOf,
    consecutiveActiveDays,
    consecutiveSportDays,
    last7dActiveDays: last7DatesSet.size,
    last7dSessionCount,
    last7dBySport,
    last7dDates,
  };
}

export type ProjectedScheduleSummaryWorkout = {
  date: string | null;
  state: string;
  status?: string | null;
  linkedActivityCount?: number | null;
  name?: string | null;
  sportType?: string | null;
  durationMinutes?: number | null;
};

export type ProjectedScheduleWeekSummary = {
  from: string;
  to: string;
  totalSessions: number;
  publishedSessionCount: number;
  pendingAddCount: number;
  pendingDeleteCount: number;
  bySport: Record<string, number>;
  emptyDays: string[];
  multiSessionDays: Array<{
    date: string;
    dayOfWeek: string;
    count: number;
    sports: string[];
    workoutNames: string[];
  }>;
  completedPastSessions?: number;
  missedOrUnlinkedPastSessions?: number;
};

export type ProjectedScheduleDaySummary = {
  date: string;
  dayOfWeek: string;
  dayOffset?: number;
  relativeDay?: RelativeDayAnchorLabel;
  sessions: Array<{
    name: string | null;
    sportType: string;
    durationMinutes: number | null;
    state: string;
    status?: string | null;
    linkedActivityCount?: number;
    executionState?: WorkoutExecutionState;
    completed?: boolean;
  }>;
};

export type ProjectedScheduleSummary = {
  from: string;
  to: string;
  weeks: ProjectedScheduleWeekSummary[];
  days: ProjectedScheduleDaySummary[];
};

export function buildProjectedScheduleSummary(
  workouts: ReadonlyArray<ProjectedScheduleSummaryWorkout>,
  from: string,
  to: string,
  calendarWeekStart: CalendarWeekStart = 'monday',
  maxDays = 42,
  todayYmd?: string,
): ProjectedScheduleSummary {
  const safeFrom = isCalendarDate(from) ? from : to;
  const safeTo = isCalendarDate(to) && to >= safeFrom ? to : safeFrom;
  const activeWorkouts = workouts.filter(
    (w) =>
      w.state !== 'PENDING_DELETE' &&
      w.date &&
      w.date >= safeFrom &&
      w.date <= safeTo,
  );
  const pendingDeletesByDate = new Map<string, number>();
  for (const w of workouts) {
    if (
      w.state === 'PENDING_DELETE' &&
      w.date &&
      w.date >= safeFrom &&
      w.date <= safeTo
    ) {
      pendingDeletesByDate.set(
        w.date,
        (pendingDeletesByDate.get(w.date) ?? 0) + 1,
      );
    }
  }

  const byDate = new Map<string, ProjectedScheduleSummaryWorkout[]>();
  for (const w of activeWorkouts) {
    if (!w.date) continue;
    const list = byDate.get(w.date) ?? [];
    list.push(w);
    byDate.set(w.date, list);
  }

  const days: ProjectedScheduleDaySummary[] = [];
  const weekBuckets = new Map<
    string,
    { from: string; to: string; dates: string[] }
  >();

  const hasTodayAnchor = Boolean(todayYmd && isCalendarDate(todayYmd));
  let cursor = safeFrom;
  while (cursor <= safeTo && days.length < maxDays) {
    const { dayOfWeek } = dayOfWeekLabel(cursor);
    const dayAnchor = hasTodayAnchor
      ? relativeDayAnchor(cursor, todayYmd)
      : null;
    const daySessions = byDate.get(cursor) ?? [];
    days.push({
      date: cursor,
      dayOfWeek,
      ...(dayAnchor
        ? {
            dayOffset: dayAnchor.dayOffset,
            relativeDay: dayAnchor.relativeDay,
          }
        : {}),
      sessions: daySessions.map((s) => {
        const execInfo = hasTodayAnchor
          ? resolveWorkoutExecutionState({ ...s, date: cursor }, todayYmd)
          : null;
        return {
          name: s.name ?? null,
          sportType: String(s.sportType ?? 'UNKNOWN'),
          durationMinutes: s.durationMinutes ?? null,
          state: s.state,
          ...(s.status !== undefined ? { status: s.status } : {}),
          ...(typeof s.linkedActivityCount === 'number'
            ? { linkedActivityCount: s.linkedActivityCount }
            : {}),
          ...(execInfo
            ? {
                executionState: execInfo.executionState,
                completed: execInfo.completed,
              }
            : {}),
        };
      }),
    });

    const weekRange = calendarWeekRange(cursor, calendarWeekStart);
    const weekKey = `${weekRange.from}..${weekRange.to}`;
    let bucket = weekBuckets.get(weekKey);
    if (!bucket) {
      bucket = { from: weekRange.from, to: weekRange.to, dates: [] };
      weekBuckets.set(weekKey, bucket);
    }
    bucket.dates.push(cursor);
    cursor = addCalendarDays(cursor, 1);
  }

  const weeks: ProjectedScheduleWeekSummary[] = [];
  for (const bucket of weekBuckets.values()) {
    const bySport: Record<string, number> = {};
    const emptyDays: string[] = [];
    const multiSessionDays: ProjectedScheduleWeekSummary['multiSessionDays'] =
      [];
    let totalSessions = 0;
    let publishedSessionCount = 0;
    let pendingAddCount = 0;
    let pendingDeleteCount = 0;
    let completedPastSessions = 0;
    let missedOrUnlinkedPastSessions = 0;
    const trackPastAdherence = Boolean(todayYmd && isCalendarDate(todayYmd));

    for (const date of bucket.dates) {
      pendingDeleteCount += pendingDeletesByDate.get(date) ?? 0;
      const { dayOfWeek } = dayOfWeekLabel(date);
      const daySessions = byDate.get(date) ?? [];
      if (daySessions.length === 0) {
        emptyDays.push(`${date} (${dayOfWeek})`);
        continue;
      }
      totalSessions += daySessions.length;
      const sports: string[] = [];
      const workoutNames: string[] = [];
      for (const s of daySessions) {
        if (s.state === 'PENDING_ADD') {
          pendingAddCount += 1;
        } else {
          publishedSessionCount += 1;
        }
        const sport = String(s.sportType ?? 'UNKNOWN').toUpperCase();
        bySport[sport] = (bySport[sport] ?? 0) + 1;
        sports.push(sport);
        if (s.name) workoutNames.push(s.name);
        if (trackPastAdherence && date < todayYmd!) {
          const status = String(s.status ?? '').toUpperCase();
          const linked = Number(s.linkedActivityCount ?? 0) > 0;
          if (status === 'DONE' || linked) {
            completedPastSessions += 1;
          } else if (
            s.state === 'PUBLISHED' &&
            (status === 'PLANNED' || status === 'IN_PROGRESS')
          ) {
            missedOrUnlinkedPastSessions += 1;
          }
        }
      }
      if (daySessions.length >= 2) {
        multiSessionDays.push({
          date,
          dayOfWeek,
          count: daySessions.length,
          sports,
          workoutNames,
        });
      }
    }

    weeks.push({
      from: bucket.dates[0] ?? bucket.from,
      to: bucket.dates[bucket.dates.length - 1] ?? bucket.to,
      totalSessions,
      publishedSessionCount,
      pendingAddCount,
      pendingDeleteCount,
      bySport,
      emptyDays,
      multiSessionDays,
      ...(trackPastAdherence
        ? { completedPastSessions, missedOrUnlinkedPastSessions }
        : {}),
    });
  }

  return {
    from: safeFrom,
    to: days[days.length - 1]?.date ?? safeTo,
    weeks,
    days,
  };
}

const ADHERENCE_BLOCKING_MARKER_TYPES = new Set([
  'REST',
  'SICK',
  'INJURED',
  'VACATION',
]);

export type ScheduleAdherenceWorkoutInput = {
  scheduledDate: string | null;
  status: string;
  linkedActivityCount: number;
};

export type ScheduleAdherenceDayMarkerInput = {
  date: string;
  type: string;
};

export type ScheduleAdherenceActivityInput = {
  localDate: string | null;
  linked: boolean;
};

export type ScheduleAdherenceWindowSummary = {
  scheduledPastCount: number;
  completedCount: number;
  missedOrUnlinkedCount: number;
  skippedCount: number;
  unlinkedActivityCount: number;
};

export type ScheduleAdherenceSummary = {
  asOf: string;
  last7d: ScheduleAdherenceWindowSummary;
  last14d: ScheduleAdherenceWindowSummary;
  consecutiveMissedScheduledDays: number;
  consecutiveMissedScheduledSessions: number;
  lastCompletedScheduledDate: string | null;
  upcomingScheduledNext14dCount: number;
  staleScheduleSignal: 'NONE' | 'UNLINKED_ACTIVITY_PRESENT' | 'LIKELY_STALE';
};

export function computeScheduleAdherenceSummary(args: {
  workouts: ReadonlyArray<ScheduleAdherenceWorkoutInput>;
  dayMarkers?: ReadonlyArray<ScheduleAdherenceDayMarkerInput>;
  activities?: ReadonlyArray<ScheduleAdherenceActivityInput>;
  asOfYmd: string;
  hasActiveSyncOrProcessing?: boolean;
}): ScheduleAdherenceSummary {
  const safeAsOf = isCalendarDate(args.asOfYmd)
    ? args.asOfYmd
    : new Date().toISOString().slice(0, 10);
  const yesterday = addCalendarDays(safeAsOf, -1);
  const last7From = addCalendarDays(safeAsOf, -7);
  const last14From = addCalendarDays(safeAsOf, -14);
  const upcomingTo = addCalendarDays(safeAsOf, 14);

  const blockingMarkerDates = new Set<string>();
  for (const marker of args.dayMarkers ?? []) {
    if (
      marker.date &&
      ADHERENCE_BLOCKING_MARKER_TYPES.has(
        String(marker.type ?? '').toUpperCase(),
      )
    ) {
      blockingMarkerDates.add(marker.date.slice(0, 10));
    }
  }

  const summarizeWindow = (from: string): ScheduleAdherenceWindowSummary => {
    let scheduledPastCount = 0;
    let completedCount = 0;
    let missedOrUnlinkedCount = 0;
    let skippedCount = 0;

    for (const workout of args.workouts) {
      const date = workout.scheduledDate?.slice(0, 10) ?? null;
      if (!date || date < from || date > yesterday) continue;
      const status = String(workout.status ?? '').toUpperCase();
      if (status === 'MOVED') continue;
      if (status === 'SKIPPED') {
        skippedCount += 1;
        continue;
      }
      const completed = status === 'DONE' || workout.linkedActivityCount > 0;
      if (completed) {
        scheduledPastCount += 1;
        completedCount += 1;
        continue;
      }
      if (blockingMarkerDates.has(date)) continue;
      scheduledPastCount += 1;
      missedOrUnlinkedCount += 1;
    }

    let unlinkedActivityCount = 0;
    for (const activity of args.activities ?? []) {
      const date = activity.localDate?.slice(0, 10) ?? null;
      if (!date || date < from || date > yesterday) continue;
      if (!activity.linked) unlinkedActivityCount += 1;
    }

    return {
      scheduledPastCount,
      completedCount,
      missedOrUnlinkedCount,
      skippedCount,
      unlinkedActivityCount,
    };
  };

  const last7d = summarizeWindow(last7From);
  const last14d = summarizeWindow(last14From);

  const pastExpectedByDate = new Map<
    string,
    { completed: number; missed: number }
  >();
  let lastCompletedScheduledDate: string | null = null;
  let upcomingScheduledNext14dCount = 0;

  for (const workout of args.workouts) {
    const date = workout.scheduledDate?.slice(0, 10) ?? null;
    if (!date) continue;
    const status = String(workout.status ?? '').toUpperCase();
    if (status === 'MOVED') continue;
    const completed = status === 'DONE' || workout.linkedActivityCount > 0;

    if (date >= safeAsOf && date <= upcomingTo) {
      if (status === 'PLANNED' || status === 'IN_PROGRESS') {
        upcomingScheduledNext14dCount += 1;
      }
      continue;
    }
    if (date >= safeAsOf) continue;

    if (completed) {
      if (!lastCompletedScheduledDate || date > lastCompletedScheduledDate) {
        lastCompletedScheduledDate = date;
      }
    }
    if (date < last14From || status === 'SKIPPED') continue;
    if (!completed && blockingMarkerDates.has(date)) continue;

    const bucket = pastExpectedByDate.get(date) ?? { completed: 0, missed: 0 };
    if (completed) bucket.completed += 1;
    else bucket.missed += 1;
    pastExpectedByDate.set(date, bucket);
  }

  let consecutiveMissedScheduledDays = 0;
  let consecutiveMissedScheduledSessions = 0;
  const sortedExpectedDatesDesc = [...pastExpectedByDate.keys()].sort((a, b) =>
    b.localeCompare(a),
  );
  for (const date of sortedExpectedDatesDesc) {
    const bucket = pastExpectedByDate.get(date)!;
    if (bucket.completed > 0) break;
    if (bucket.missed > 0) {
      consecutiveMissedScheduledDays += 1;
      consecutiveMissedScheduledSessions += bucket.missed;
    }
  }

  const hasStaleMissPattern =
    (last7d.scheduledPastCount >= 3 &&
      last7d.completedCount === 0 &&
      last7d.missedOrUnlinkedCount >= 3) ||
    consecutiveMissedScheduledDays >= 4;

  let staleScheduleSignal: ScheduleAdherenceSummary['staleScheduleSignal'] =
    'NONE';
  if (
    !args.hasActiveSyncOrProcessing &&
    upcomingScheduledNext14dCount > 0 &&
    hasStaleMissPattern
  ) {
    staleScheduleSignal =
      last7d.unlinkedActivityCount > 0
        ? 'UNLINKED_ACTIVITY_PRESENT'
        : 'LIKELY_STALE';
  }

  return {
    asOf: safeAsOf,
    last7d,
    last14d,
    consecutiveMissedScheduledDays,
    consecutiveMissedScheduledSessions,
    lastCompletedScheduledDate,
    upcomingScheduledNext14dCount,
    staleScheduleSignal,
  };
}
