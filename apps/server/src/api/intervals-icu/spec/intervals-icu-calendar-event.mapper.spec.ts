import { describe, expect, it } from '@jest/globals';
import {
  CalendarDayMarkerType,
  CompetitionGoalType,
  CompetitionImportance,
} from '@prisma/client';
import {
  classifyIntervalsCalendarCategory,
  expandIntervalsCalendarDateRange,
  mapIntervalsDayMarkerType,
  mapIntervalsRaceImportance,
  parseIntervalsDayMarkerEvent,
  parseIntervalsRaceEvent,
} from '../intervals-icu-calendar-event.mapper';

describe('intervals-icu-calendar-event.mapper', () => {
  describe('category classification and enum mappings', () => {
    it('classifies workouts, races, day markers, and ignores TARGET/NOTE', () => {
      expect(classifyIntervalsCalendarCategory('WORKOUT')).toBe('WORKOUT');
      expect(classifyIntervalsCalendarCategory(undefined)).toBe('WORKOUT');
      expect(classifyIntervalsCalendarCategory('RACE_A')).toBe('RACE');
      expect(classifyIntervalsCalendarCategory('RACE_B')).toBe('RACE');
      expect(classifyIntervalsCalendarCategory('RACE_C')).toBe('RACE');
      expect(classifyIntervalsCalendarCategory('SICK')).toBe('DAY_MARKER');
      expect(classifyIntervalsCalendarCategory('INJURED')).toBe('DAY_MARKER');
      expect(classifyIntervalsCalendarCategory('HOLIDAY')).toBe('DAY_MARKER');
      expect(classifyIntervalsCalendarCategory('TARGET')).toBe('IGNORE');
      expect(classifyIntervalsCalendarCategory('NOTE')).toBe('IGNORE');
      expect(classifyIntervalsCalendarCategory('UNKNOWN_CAT')).toBe('IGNORE');
    });

    it('maps RACE_A/B/C to CRITICAL/HIGH/MEDIUM aligned with calendar A/B/C grades', () => {
      expect(mapIntervalsRaceImportance('RACE_A')).toBe(
        CompetitionImportance.CRITICAL,
      );
      expect(mapIntervalsRaceImportance('RACE_B')).toBe(
        CompetitionImportance.HIGH,
      );
      expect(mapIntervalsRaceImportance('RACE_C')).toBe(
        CompetitionImportance.MEDIUM,
      );
      expect(mapIntervalsRaceImportance('WORKOUT')).toBeNull();
    });

    it('maps SICK/INJURED/HOLIDAY to SICK/INJURED/VACATION', () => {
      expect(mapIntervalsDayMarkerType('SICK')).toBe(
        CalendarDayMarkerType.SICK,
      );
      expect(mapIntervalsDayMarkerType('INJURED')).toBe(
        CalendarDayMarkerType.INJURED,
      );
      expect(mapIntervalsDayMarkerType('HOLIDAY')).toBe(
        CalendarDayMarkerType.VACATION,
      );
      expect(mapIntervalsDayMarkerType('NOTE')).toBeNull();
    });
  });

  describe('expandIntervalsCalendarDateRange', () => {
    it('applies half-open [start, end) semantics when end_date_local is next-day midnight', () => {
      expect(
        expandIntervalsCalendarDateRange(
          '2026-12-19T00:00:00',
          '2026-12-20T00:00:00',
        ),
      ).toEqual(['2026-12-19']);

      const tenDays = expandIntervalsCalendarDateRange(
        '2026-12-20T00:00:00',
        '2026-12-30T00:00:00',
      );
      expect(tenDays).toHaveLength(10);
      expect(tenDays[0]).toBe('2026-12-20');
      expect(tenDays[9]).toBe('2026-12-29');
    });

    it('handles missing end_date_local, same-day end, and non-midnight end timestamps', () => {
      expect(expandIntervalsCalendarDateRange('2026-12-19T00:00:00')).toEqual([
        '2026-12-19',
      ]);
      expect(
        expandIntervalsCalendarDateRange(
          '2026-12-19T00:00:00',
          '2026-12-19T00:00:00',
        ),
      ).toEqual(['2026-12-19']);
      expect(
        expandIntervalsCalendarDateRange(
          '2026-12-20T09:00:00',
          '2026-12-22T18:00:00',
        ),
      ).toEqual(['2026-12-20', '2026-12-21', '2026-12-22']);
    });

    it('caps malformed multi-year spans at 366 days', () => {
      const capped = expandIntervalsCalendarDateRange(
        '2026-01-01T00:00:00',
        '2030-01-01T00:00:00',
      );
      expect(capped).toHaveLength(366);
      expect(capped[0]).toBe('2026-01-01');
    });
  });

  describe('parseIntervalsRaceEvent', () => {
    it('parses a far-future race with half-open single-day end_date_local', () => {
      const parsed = parseIntervalsRaceEvent(
        {
          id: 778899,
          category: 'RACE_A',
          type: 'Run',
          name: 'Spring Marathon',
          description: 'Target sub-3h',
          distance: 42195,
          start_date_local: '2027-04-17T07:30:00',
          end_date_local: '2027-04-18T00:00:00',
        },
        'Asia/Shanghai',
      );

      expect(parsed).toEqual({
        externalEventId: '778899',
        input: {
          title: 'Spring Marathon',
          sportType: 'RUN',
          sportDefinitionCode: 'ROAD_RUNNING',
          distanceMeters: 42195,
          startDate: '2027-04-17',
          endDate: null,
          startTimeMinute: 450,
          timezone: 'Asia/Shanghai',
          importance: CompetitionImportance.CRITICAL,
          goalType: CompetitionGoalType.FINISH,
          targetTimeSeconds: null,
          location: null,
          notes: 'Target sub-3h',
        },
      });
    });

    it('clears startTimeMinute and timezone for all-day midnight races', () => {
      const parsed = parseIntervalsRaceEvent(
        {
          id: 'race-b-1',
          category: 'RACE_B',
          type: 'Ride',
          name: 'Gran Fondo',
          start_date_local: '2027-06-05T00:00:00',
          end_date_local: '2027-06-08T00:00:00',
          distance: 180000,
        },
        'UTC',
      );

      expect(parsed?.input).toMatchObject({
        title: 'Gran Fondo',
        sportType: 'CYCLING',
        startDate: '2027-06-05',
        endDate: '2027-06-07',
        startTimeMinute: null,
        timezone: null,
        importance: CompetitionImportance.HIGH,
        distanceMeters: 180000,
      });
    });
  });

  describe('parseIntervalsDayMarkerEvent', () => {
    it('expands a 10-day HOLIDAY event and merges name + description into note', () => {
      const parsed = parseIntervalsDayMarkerEvent({
        id: 5511,
        category: 'HOLIDAY',
        name: 'Winter Break',
        description: 'Travel without bike',
        start_date_local: '2026-12-20T00:00:00',
        end_date_local: '2026-12-30T00:00:00',
      });

      expect(parsed).toEqual({
        externalEventId: '5511',
        type: CalendarDayMarkerType.VACATION,
        dates: [
          '2026-12-20',
          '2026-12-21',
          '2026-12-22',
          '2026-12-23',
          '2026-12-24',
          '2026-12-25',
          '2026-12-26',
          '2026-12-27',
          '2026-12-28',
          '2026-12-29',
        ],
        note: 'Winter Break\nTravel without bike',
      });
    });
  });
});
