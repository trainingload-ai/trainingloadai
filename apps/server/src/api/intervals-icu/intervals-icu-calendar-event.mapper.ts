import {
  CalendarDayMarkerType,
  CompetitionGoalType,
  CompetitionImportance,
} from '@prisma/client';
import type { CompetitionEventWriteInput } from '@/api/competition/competition-event.types';
import type { IntervalsIcuEvent } from '@/integrations/intervals-icu/intervals-icu.client';
import { normalizeIanaTimezone } from '@/timezone/user-timezone-initializer.service';
import { mapIntervalsSport } from './intervals-icu-workout-doc.mapper';

/** Non-workout Intervals.icu calendar categories synced inbound alongside workouts. */
export const INTERVALS_ICU_CALENDAR_AUX_CATEGORIES = [
  'RACE_A',
  'RACE_B',
  'RACE_C',
  'SICK',
  'INJURED',
  'HOLIDAY',
] as const;

export const MAX_EXTERNAL_DAY_MARKER_DAYS = 366;
const MAX_COMPETITION_SPAN_DAYS = 31;
const MAX_COMPETITION_TITLE_LENGTH = 120;
const MAX_COMPETITION_NOTES_LENGTH = 4000;
const MAX_COMPETITION_DISTANCE_METERS = 1_000_000;
const MAX_MARKER_NOTE_LENGTH = 2000;

export type IntervalsCalendarCategoryKind =
  | 'WORKOUT'
  | 'RACE'
  | 'DAY_MARKER'
  | 'IGNORE';

export type ParsedIntervalsRaceEvent = {
  externalEventId: string;
  input: CompetitionEventWriteInput;
};

export type ParsedIntervalsDayMarkerEvent = {
  externalEventId: string;
  type: CalendarDayMarkerType;
  dates: string[];
  note: string | null;
};

function cleanString(value: unknown): string | null {
  const text = typeof value === 'string' ? value.trim() : '';
  return text.length ? text : null;
}

function normalizeCategory(category: unknown): string | null {
  const text = cleanString(category);
  return text ? text.toUpperCase() : null;
}

function parseRealYmd(raw: unknown): string | null {
  const text = cleanString(raw);
  if (!text) return null;
  const candidate = text.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(candidate)) return null;
  const parsed = new Date(`${candidate}T00:00:00.000Z`);
  if (
    !Number.isFinite(parsed.valueOf()) ||
    parsed.toISOString().slice(0, 10) !== candidate
  ) {
    return null;
  }
  return candidate;
}

function addUtcDays(ymd: string, delta: number): string {
  const date = new Date(`${ymd}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

/** True when an ISO local datetime ends exactly at midnight (00:00:00), indicating half-open [start, end). */
function isMidnightLocalDateTime(raw: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T00:00:00(?:\.0+)?(?:Z|[+-]\d{2}:\d{2})?$/i.test(
    raw.trim(),
  );
}

function parseStartTimeMinute(raw: unknown): number | null {
  const text = cleanString(raw);
  if (!text) return null;
  const match = text.match(/^\d{4}-\d{2}-\d{2}T(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }
  const total = hour * 60 + minute;
  return total > 0 ? total : null;
}

/**
 * Classifies an Intervals.icu calendar event category.
 * TARGET, NOTE, and unrecognized categories are ignored.
 */
export function classifyIntervalsCalendarCategory(
  category: unknown,
): IntervalsCalendarCategoryKind {
  const upper = normalizeCategory(category);
  if (!upper || upper === 'WORKOUT') return 'WORKOUT';
  if (upper === 'RACE_A' || upper === 'RACE_B' || upper === 'RACE_C') {
    return 'RACE';
  }
  if (upper === 'SICK' || upper === 'INJURED' || upper === 'HOLIDAY') {
    return 'DAY_MARKER';
  }
  return 'IGNORE';
}

/**
 * Maps Intervals.icu race category to CompetitionImportance aligned with
 * the calendar UI grade scale (A=CRITICAL, B=HIGH, C=MEDIUM, D=LOW).
 */
export function mapIntervalsRaceImportance(
  category: unknown,
): CompetitionImportance | null {
  switch (normalizeCategory(category)) {
    case 'RACE_A':
      return CompetitionImportance.CRITICAL;
    case 'RACE_B':
      return CompetitionImportance.HIGH;
    case 'RACE_C':
      return CompetitionImportance.MEDIUM;
    default:
      return null;
  }
}

/** Maps Intervals.icu availability/health status categories to CalendarDayMarkerType. */
export function mapIntervalsDayMarkerType(
  category: unknown,
): CalendarDayMarkerType | null {
  switch (normalizeCategory(category)) {
    case 'SICK':
      return CalendarDayMarkerType.SICK;
    case 'INJURED':
      return CalendarDayMarkerType.INJURED;
    case 'HOLIDAY':
      return CalendarDayMarkerType.VACATION;
    default:
      return null;
  }
}

/**
 * Expands an Intervals.icu calendar event [start_date_local, end_date_local) into
 * inclusive YYYY-MM-DD local dates.
 *
 * Rules:
 * - Intervals.icu all-day events encode end_date_local as exclusive next-day midnight
 *   (e.g. 2026-12-19T00:00:00 -> 2026-12-20T00:00:00 yields ['2026-12-19'];
 *   2026-12-20T00:00:00 -> 2026-12-30T00:00:00 yields 10 days 2026-12-20..2026-12-29).
 * - Missing end_date_local or end <= start yields [startDate].
 * - Same-day end_date_local or a non-midnight end time includes the end date.
 * - Capped at maxDays (default 366) to guard against malformed remote spans.
 */
export function expandIntervalsCalendarDateRange(
  startRaw?: string | null,
  endRaw?: string | null,
  maxDays = MAX_EXTERNAL_DAY_MARKER_DAYS,
): string[] {
  const startYmd = parseRealYmd(startRaw);
  if (!startYmd) return [];
  const cap = Math.max(
    1,
    Math.min(MAX_EXTERNAL_DAY_MARKER_DAYS, Math.trunc(maxDays)),
  );

  const endText = cleanString(endRaw);
  const endYmd = parseRealYmd(endText);
  let inclusiveEnd = startYmd;

  if (endYmd && endText && endYmd > startYmd) {
    inclusiveEnd = isMidnightLocalDateTime(endText)
      ? addUtcDays(endYmd, -1)
      : endYmd;
    if (inclusiveEnd < startYmd) {
      inclusiveEnd = startYmd;
    }
  }

  const dates: string[] = [];
  let cursor = startYmd;
  while (cursor <= inclusiveEnd && dates.length < cap) {
    dates.push(cursor);
    cursor = addUtcDays(cursor, 1);
  }
  return dates;
}

/** Parses an Intervals.icu RACE_A / RACE_B / RACE_C event into a CompetitionEvent write input. */
export function parseIntervalsRaceEvent(
  event: IntervalsIcuEvent,
  athleteTimezone?: string | null,
): ParsedIntervalsRaceEvent | null {
  const importance = mapIntervalsRaceImportance(event.category);
  if (!importance) return null;

  const externalEventId =
    event.id != null && String(event.id).trim()
      ? String(event.id).trim()
      : null;
  if (!externalEventId) return null;

  const days = expandIntervalsCalendarDateRange(
    event.start_date_local,
    event.end_date_local,
    MAX_COMPETITION_SPAN_DAYS + 1,
  );
  if (days.length === 0) return null;

  const startDate = days[0];
  const endDate = days.length > 1 ? days[days.length - 1] : null;
  const mappedSport = mapIntervalsSport(event.type);
  const rawTitle = cleanString(event.name) ?? 'Race';
  const title = rawTitle.slice(0, MAX_COMPETITION_TITLE_LENGTH);
  const rawNotes = cleanString(event.description);
  const notes = rawNotes
    ? rawNotes.slice(0, MAX_COMPETITION_NOTES_LENGTH)
    : null;
  const distanceMeters =
    typeof event.distance === 'number' &&
    Number.isFinite(event.distance) &&
    event.distance > 0 &&
    event.distance <= MAX_COMPETITION_DISTANCE_METERS
      ? event.distance
      : null;

  const validTimezone = normalizeIanaTimezone(athleteTimezone);
  const parsedMinute = parseStartTimeMinute(event.start_date_local);
  const startTimeMinute =
    parsedMinute != null && validTimezone ? parsedMinute : null;
  const timezone = startTimeMinute != null ? validTimezone : null;

  return {
    externalEventId,
    input: {
      title,
      sportType: mappedSport.sportType,
      sportDefinitionCode: mappedSport.sportDefinitionCode,
      distanceMeters,
      startDate,
      endDate,
      startTimeMinute,
      timezone,
      importance,
      goalType: CompetitionGoalType.FINISH,
      targetTimeSeconds: null,
      location: null,
      notes,
    },
  };
}

/** Parses an Intervals.icu SICK / INJURED / HOLIDAY event into expanded calendar day markers. */
export function parseIntervalsDayMarkerEvent(
  event: IntervalsIcuEvent,
): ParsedIntervalsDayMarkerEvent | null {
  const type = mapIntervalsDayMarkerType(event.category);
  if (!type) return null;

  const externalEventId =
    event.id != null && String(event.id).trim()
      ? String(event.id).trim()
      : null;
  if (!externalEventId) return null;

  const dates = expandIntervalsCalendarDateRange(
    event.start_date_local,
    event.end_date_local,
    MAX_EXTERNAL_DAY_MARKER_DAYS,
  );
  if (dates.length === 0) return null;

  const name = cleanString(event.name);
  const description = cleanString(event.description);
  let combinedNote: string | null = null;
  if (name && description && name !== description) {
    combinedNote = `${name}\n${description}`;
  } else {
    combinedNote = description ?? name ?? null;
  }
  const note = combinedNote
    ? combinedNote.slice(0, MAX_MARKER_NOTE_LENGTH)
    : null;

  return {
    externalEventId,
    type,
    dates,
    note,
  };
}
