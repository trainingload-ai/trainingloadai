import { normalizeIanaTimezone } from './athlete-timezone';

export type ActivityTimeOfDay =
  | 'night' // 00:00-04:59, 22:00-23:59
  | 'early_morning' // 05:00-07:59
  | 'morning' // 08:00-11:59
  | 'afternoon' // 12:00-17:59
  | 'evening'; // 18:00-21:59

export type ActivityRelativeDay = 'today' | 'yesterday' | 'tomorrow';

export type ActivityTemporalFacts = {
  /** Calendar date in the activity/athlete local timezone (YYYY-MM-DD). */
  localDate: string;
  /** Server-computed English weekday name (Monday..Sunday). */
  dayOfWeek: string;
  /** 24-hour local clock time (HH:mm). */
  localTime: string;
  /** Combined local timestamp without UTC Z suffix (YYYY-MM-DD HH:mm). */
  localDateTime: string;
  /** Fine-grained local period of day derived from localHour. */
  localTimeOfDay: ActivityTimeOfDay;
  /** Resolved IANA timezone used for formatting. */
  timezone: string;
  /** Relative day compared against anchorLocalDate when within [-1, +1] days. */
  relativeDay?: ActivityRelativeDay;
};

const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

const dateTimeFormatters = new Map<string, Intl.DateTimeFormat>();
const MAX_FORMATTERS = 128;

function getDateTimeFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = dateTimeFormatters.get(timeZone);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  if (dateTimeFormatters.size >= MAX_FORMATTERS) {
    dateTimeFormatters.delete(dateTimeFormatters.keys().next().value!);
  }
  dateTimeFormatters.set(timeZone, formatter);
  return formatter;
}

export function classifyActivityTimeOfDay(hour: number): ActivityTimeOfDay {
  if (hour >= 5 && hour < 8) return 'early_morning';
  if (hour >= 8 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 18) return 'afternoon';
  if (hour >= 18 && hour < 22) return 'evening';
  return 'night';
}

export function weekdayFromYmd(ymd: string): string {
  const dt = new Date(`${ymd}T00:00:00.000Z`);
  return WEEKDAY_NAMES[dt.getUTCDay()] ?? 'Monday';
}

function relativeDayFromYmds(
  localDate: string,
  anchorLocalDate?: string | null,
): ActivityRelativeDay | undefined {
  if (!anchorLocalDate || !/^\d{4}-\d{2}-\d{2}$/.test(anchorLocalDate)) {
    return undefined;
  }
  const diffDays = Math.round(
    (Date.parse(`${localDate}T00:00:00.000Z`) -
      Date.parse(`${anchorLocalDate}T00:00:00.000Z`)) /
      86_400_000,
  );
  if (diffDays === 0) return 'today';
  if (diffDays === -1) return 'yesterday';
  if (diffDays === 1) return 'tomorrow';
  return undefined;
}

/**
 * Single authoritative formatter for activity timestamps exposed to LLMs.
 *
 * Timezone priority: activityTimezone -> athleteTimezone -> UTC.
 * Always computes server-side `localDate`, `dayOfWeek`, `localTime`,
 * `localDateTime`, `localTimeOfDay`, and optional `relativeDay` so LLM layers
 * never receive bare UTC ISO strings or guess weekdays/time-of-day.
 */
export function formatActivityTemporalFacts(input: {
  startTime: Date | string | null | undefined;
  activityTimezone?: string | null;
  athleteTimezone?: string | null;
  anchorLocalDate?: string | null;
}): ActivityTemporalFacts | null {
  if (input.startTime == null) return null;
  const date =
    input.startTime instanceof Date
      ? input.startTime
      : new Date(String(input.startTime));
  if (!Number.isFinite(date.getTime())) return null;

  const timezone =
    normalizeIanaTimezone(input.activityTimezone) ??
    normalizeIanaTimezone(input.athleteTimezone) ??
    'UTC';

  const parts = getDateTimeFormatter(timezone).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? '';
  const year = part('year');
  const month = part('month');
  const day = part('day');
  let hour = Number(part('hour'));
  if (!Number.isFinite(hour) || hour === 24) hour = 0;
  const minute = part('minute').padStart(2, '0');
  if (!year || !month || !day) return null;

  const localDate = `${year}-${month}-${day}`;
  const localTime = `${String(hour).padStart(2, '0')}:${minute}`;
  const relativeDay = relativeDayFromYmds(localDate, input.anchorLocalDate);

  return {
    localDate,
    dayOfWeek: weekdayFromYmd(localDate),
    localTime,
    localDateTime: `${localDate} ${localTime}`,
    localTimeOfDay: classifyActivityTimeOfDay(hour),
    timezone,
    ...(relativeDay ? { relativeDay } : {}),
  };
}
