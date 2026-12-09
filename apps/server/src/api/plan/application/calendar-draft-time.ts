import dayjs = require('dayjs');
import utc = require('dayjs/plugin/utc');
import timezone = require('dayjs/plugin/timezone');
import type { CalendarWorkingDraft } from '@shared/plan-calendar-draft';

dayjs.extend(utc);
dayjs.extend(timezone);

export function calendarDraftTimeContext(
  timeZone: string,
): NonNullable<CalendarWorkingDraft['timeContext']> {
  const local = dayjs.utc(Date.now()).tz(timeZone);
  return {
    date: local.format('YYYY-MM-DD'),
    timeZone,
    refreshAt: local.endOf('day').add(1, 'millisecond').toISOString(),
  };
}
