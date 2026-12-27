import { normalizeIanaTimezone } from './athlete-timezone';
import {
  classifyActivityEnvironment,
  type ActivityEnvironmentCandidate,
} from '@/activity/indoor-virtual-activity.policy';

export type ActivityTimeOfDay =
  | 'predawn' // 00:00-04:59
  | 'early_morning' // 05:00-07:59
  | 'morning' // 08:00-11:59
  | 'afternoon' // 12:00-17:59
  | 'evening' // 18:00-21:59
  | 'late_night'; // 22:00-23:59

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

export type ActivityTimezoneResolutionInput = ActivityEnvironmentCandidate & {
  activityTimezone?: string | null;
  athleteTimezone?: string | null;
  preferAthleteTimezone?: boolean;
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
  if (hour >= 0 && hour < 5) return 'predawn';
  if (hour >= 5 && hour < 8) return 'early_morning';
  if (hour >= 8 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 18) return 'afternoon';
  if (hour >= 18 && hour < 22) return 'evening';
  return 'late_night';
}

export function classifyTimeOfDayFromLocalTime(
  localTime: string | null | undefined,
): ActivityTimeOfDay | 'daytime' {
  const raw = String(localTime ?? '').trim();
  if (!raw) return 'daytime';
  const match = /^(\d{1,2}):\d{2}/.exec(raw);
  if (!match) return 'daytime';
  const hour = Number(match[1]);
  if (!Number.isFinite(hour) || hour < 0 || hour > 24) return 'daytime';
  return classifyActivityTimeOfDay(hour === 24 ? 0 : hour);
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
 * Resolve the authoritative display IANA timezone for an activity.
 *
 * - Outdoor activities: activityTimezone -> athleteTimezone -> UTC
 *   (preserves true travel timezone when recording outdoors abroad).
 * - Indoor/virtual activities: athleteTimezone -> activityTimezone -> UTC
 *   (prevents synthetic virtual-world GPS tracks such as Zwift Watopia/London
 *   from overriding the athlete's real clock, including historical DB rows).
 */
export function resolveEffectiveActivityTimezone(
  input: ActivityTimezoneResolutionInput,
): string {
  const athleteTz = normalizeIanaTimezone(input.athleteTimezone);
  const activityTz = normalizeIanaTimezone(input.activityTimezone);
  const isIndoorOrVirtual =
    input.preferAthleteTimezone === true ||
    classifyActivityEnvironment({
      sportType: input.sportType,
      sportDefinitionCode: input.sportDefinitionCode,
      subSport: input.subSport,
      subSportName: input.subSportName,
      activityName: input.activityName,
      startLat: input.startLat,
      startLng: input.startLng,
      fileName: input.fileName,
      metadata: input.metadata,
      activitySources: input.activitySources,
    }).isIndoorOrVirtual;

  if (isIndoorOrVirtual) {
    return athleteTz ?? activityTz ?? 'UTC';
  }
  return activityTz ?? athleteTz ?? 'UTC';
}

/**
 * Single authoritative formatter for activity timestamps exposed to LLMs.
 *
 * Timezone priority:
 * - Outdoor: activityTimezone -> athleteTimezone -> UTC
 * - Indoor/Virtual: athleteTimezone -> activityTimezone -> UTC
 * Always computes server-side `localDate`, `dayOfWeek`, `localTime`,
 * `localDateTime`, `localTimeOfDay`, and optional `relativeDay` so LLM layers
 * never receive bare UTC ISO strings or guess weekdays/time-of-day.
 */
export function formatActivityTemporalFacts(
  input: ActivityTimezoneResolutionInput & {
    startTime: Date | string | null | undefined;
    anchorLocalDate?: string | null;
  },
): ActivityTemporalFacts | null {
  if (input.startTime == null) return null;
  const date =
    input.startTime instanceof Date
      ? input.startTime
      : new Date(String(input.startTime));
  if (!Number.isFinite(date.getTime())) return null;

  const timezone = resolveEffectiveActivityTimezone(input);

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
