export const DEFAULT_ATHLETE_TIMEZONE = 'UTC';

// Cache only Intl rules. A date or UTC offset depends on the instant (DST).
const dateFormatters = new Map<string, Intl.DateTimeFormat>();
const MAX_FORMATTERS = 128;

function calendarFormatter(timeZone: string) {
  const cached = dateFormatters.get(timeZone);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  if (dateFormatters.size >= MAX_FORMATTERS) {
    dateFormatters.delete(dateFormatters.keys().next().value!);
  }
  dateFormatters.set(timeZone, formatter);
  return formatter;
}

export function calendarDateInTimezone(
  instant: Date,
  timeZone: string,
): string {
  if (timeZone === 'UTC') return instant.toISOString().slice(0, 10);
  const parts = calendarFormatter(timeZone).formatToParts(instant);
  const part = (type: 'year' | 'month' | 'day') =>
    parts.find((p) => p.type === type)!.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function canonicalTimezone(timeZone: string) {
  return calendarFormatter(timeZone).resolvedOptions().timeZone;
}

export function normalizeIanaTimezone(value: unknown): string | null {
  const candidate = String(value ?? '').trim();
  if (!candidate) return null;
  try {
    calendarFormatter(candidate);
    return candidate;
  } catch {
    return null;
  }
}

export function resolveAthleteTimezone(args: {
  preferred?: string | null;
  requested?: string | null;
  fallback?: string | null;
}): string {
  return (
    normalizeIanaTimezone(args.preferred) ??
    normalizeIanaTimezone(args.requested) ??
    normalizeIanaTimezone(args.fallback) ??
    DEFAULT_ATHLETE_TIMEZONE
  );
}
