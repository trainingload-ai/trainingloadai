import { calendarDraftTimeContext } from '../application/calendar-draft-time';

describe('calendar draft date boundary', () => {
  it.each([
    ['Asia/Shanghai', '2026-12-09T15:59:59Z', '2026-12-09', '2026-12-09T16:00:00.000Z'],
    ['America/New_York', '2026-03-08T05:00:00Z', '2026-03-08', '2026-03-09T04:00:00.000Z'],
    ['America/New_York', '2026-11-01T04:00:00Z', '2026-11-01', '2026-11-02T05:00:00.000Z'],
  ])('uses the next local midnight in %s, including daylight saving changes', (zone, now, date, refreshAt) => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.parse(now));
    try {
      expect(calendarDraftTimeContext(zone)).toEqual({ date, timeZone: zone, refreshAt });
    } finally { clock.mockRestore(); }
  });
});
