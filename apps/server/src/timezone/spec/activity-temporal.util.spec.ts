import { describe, expect, it } from '@jest/globals';
import {
  classifyActivityTimeOfDay,
  formatActivityTemporalFacts,
  weekdayFromYmd,
} from '../activity-temporal.util';

describe('activity-temporal.util (I-17B + P2 unified activity time facts)', () => {
  it('formats 16:29 CST (08:29 UTC) as Friday afternoon today, never morning', () => {
    const facts = formatActivityTemporalFacts({
      startTime: '2026-12-25T08:29:00.000Z',
      athleteTimezone: 'Asia/Shanghai',
      anchorLocalDate: '2026-12-25',
    });
    expect(facts).toEqual({
      localDate: '2026-12-25',
      dayOfWeek: 'Friday',
      localTime: '16:29',
      localDateTime: '2026-12-25 16:29',
      localTimeOfDay: 'afternoon',
      timezone: 'Asia/Shanghai',
      relativeDay: 'today',
    });
  });

  it('formats 06:15 CST (prev-day 22:15 UTC) as Saturday early_morning today, never yesterday/night', () => {
    const facts = formatActivityTemporalFacts({
      startTime: '2026-12-25T22:15:00.000Z',
      athleteTimezone: 'Asia/Shanghai',
      anchorLocalDate: '2026-12-26',
    });
    expect(facts).toEqual({
      localDate: '2026-12-26',
      dayOfWeek: 'Saturday',
      localTime: '06:15',
      localDateTime: '2026-12-26 06:15',
      localTimeOfDay: 'early_morning',
      timezone: 'Asia/Shanghai',
      relativeDay: 'today',
    });
  });

  it('formats 16:59 CET (15:59 UTC) in Europe/Berlin as Friday afternoon, never Saturday', () => {
    const facts = formatActivityTemporalFacts({
      startTime: '2026-12-25T15:59:00.000Z',
      activityTimezone: 'Europe/Berlin',
      athleteTimezone: 'UTC',
      anchorLocalDate: '2026-12-25',
    });
    expect(facts).toEqual({
      localDate: '2026-12-25',
      dayOfWeek: 'Friday',
      localTime: '16:59',
      localDateTime: '2026-12-25 16:59',
      localTimeOfDay: 'afternoon',
      timezone: 'Europe/Berlin',
      relativeDay: 'today',
    });
  });

  it('handles DST transitions and cross-midnight America/New_York UTC instants', () => {
    // 2026-07-18T01:30:00Z = 2026-07-17 21:30 EDT (Friday evening)
    const edt = formatActivityTemporalFacts({
      startTime: '2026-07-18T01:30:00.000Z',
      athleteTimezone: 'America/New_York',
      anchorLocalDate: '2026-07-18',
    });
    expect(edt).toEqual({
      localDate: '2026-07-17',
      dayOfWeek: 'Friday',
      localTime: '21:30',
      localDateTime: '2026-07-17 21:30',
      localTimeOfDay: 'evening',
      timezone: 'America/New_York',
      relativeDay: 'yesterday',
    });

    // Europe/Berlin summer time (CEST = UTC+2)
    const cest = formatActivityTemporalFacts({
      startTime: '2026-06-15T04:10:00.000Z',
      athleteTimezone: 'Europe/Berlin',
    });
    expect(cest).toEqual({
      localDate: '2026-06-15',
      dayOfWeek: 'Monday',
      localTime: '06:10',
      localDateTime: '2026-06-15 06:10',
      localTimeOfDay: 'early_morning',
      timezone: 'Europe/Berlin',
    });
  });

  it('classifies all 24 hours accurately and computes weekdays from YYYY-MM-DD', () => {
    expect(classifyActivityTimeOfDay(0)).toBe('night');
    expect(classifyActivityTimeOfDay(4)).toBe('night');
    expect(classifyActivityTimeOfDay(5)).toBe('early_morning');
    expect(classifyActivityTimeOfDay(7)).toBe('early_morning');
    expect(classifyActivityTimeOfDay(8)).toBe('morning');
    expect(classifyActivityTimeOfDay(11)).toBe('morning');
    expect(classifyActivityTimeOfDay(12)).toBe('afternoon');
    expect(classifyActivityTimeOfDay(17)).toBe('afternoon');
    expect(classifyActivityTimeOfDay(18)).toBe('evening');
    expect(classifyActivityTimeOfDay(21)).toBe('evening');
    expect(classifyActivityTimeOfDay(22)).toBe('night');
    expect(weekdayFromYmd('2026-12-25')).toBe('Friday');
    expect(weekdayFromYmd('2027-07-17')).toBe('Saturday');
  });
});
