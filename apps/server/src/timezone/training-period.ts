import type { Prisma } from '@prisma/client';
import { effectiveTimezoneQuery } from '@/api/user/effective-timezone-query';
import { normalizeIanaTimezone } from '@/timezone/athlete-timezone';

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

export async function accountZone(
  db: Prisma.TransactionClient,
  userId: string,
  asOf: Date,
) {
  return (
    normalizeIanaTimezone(
      (await db.userBodyMetric.findFirst(effectiveTimezoneQuery(userId, asOf)))
        ?.value,
    ) ?? 'UTC'
  );
}
