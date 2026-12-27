import { describe, expect, it } from '@jest/globals';
import { calendarWeekContext, calendarWeekRange } from '@shared/calendar-week';
import { resolveAthleteClock } from '../athlete-relative-day';
import { buildCoachSystemPrompt } from '../coach.prompt';

describe('athlete calendar weeks', () => {
  it.each([
    ['2026-12-01', 'sunday', '2026-11-29', '2026-12-05'],
    ['2026-12-01', 'monday', '2026-11-30', '2026-12-06'],
    ['2026-11-29', 'sunday', '2026-11-29', '2026-12-05'],
    ['2026-11-29', 'monday', '2026-11-23', '2026-11-29'],
    ['2027-01-01', 'sunday', '2026-12-27', '2027-01-02'],
    ['2026-03-29', 'sunday', '2026-03-29', '2026-04-04'],
  ] as const)('resolves %s with %s start', (...[date, preference, from, to]) => {
    expect(calendarWeekRange(date, preference)).toEqual({ from, to });
  });

  it.each(['Europe/Berlin', 'Asia/Shanghai'])(
    'gives the Coach exact account-local weeks in %s',
    async (timezone) => {
      const clock = await resolveAthleteClock({
        userId: 'synthetic-athlete',
        now: new Date('2026-11-29T22:30:00Z'),
        userService: {
          getPreferredTimezone: async () => timezone,
          getPreferredCalendarWeekStart: async () => 'sunday',
        },
      });
      expect(clock.calendarWeekStart).toBe('sunday');
      expect(
        calendarWeekContext(clock.athleteLocalToday, clock.calendarWeekStart),
      ).toMatchObject({
        currentWeek: { from: '2026-11-29', to: '2026-12-05' },
        nextWeek: { from: '2026-12-06', to: '2026-12-12' },
        previousWeek: { from: '2026-11-22', to: '2026-11-28' },
      });
      const prompt = buildCoachSystemPrompt('en', null, clock);
      expect(prompt).toContain('This week: 2026-11-29 through 2026-12-05');
      expect(prompt).toContain('Next week: 2026-12-06 through 2026-12-12');
      expect(prompt).toContain(
        'plan-relative week/day is anchored to the agreed plan start date',
      );
    },
  );
});
