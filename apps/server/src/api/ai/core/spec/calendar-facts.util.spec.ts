import { describe, expect, it } from '@jest/globals';
import {
  buildProjectedScheduleSummary,
  buildWeekDayLookup,
  relativeDayAnchor,
  resolveWorkoutExecutionState,
} from '../calendar-facts.util';
import {
  extractUpcomingScheduledTests,
  summarizeProjectedWorkoutForModel,
} from '../tools/plan-schedule-view.shared';
import { coachCalendarWeekPromptLines } from '../athlete-relative-day';

describe('calendar-facts execution state & relative day anchors (I-25)', () => {
  it('resolves past unlinked PLANNED workouts as MISSED_OR_UNLINKED and future workouts by anchor', () => {
    const today = '2026-12-30';

    expect(
      resolveWorkoutExecutionState(
        { date: '2026-12-29', status: 'PLANNED', linkedActivityCount: 0 },
        today,
      ),
    ).toEqual({ executionState: 'MISSED_OR_UNLINKED', completed: false });

    expect(
      resolveWorkoutExecutionState(
        { date: '2026-12-29', status: 'DONE', linkedActivityCount: 1 },
        today,
      ),
    ).toEqual({ executionState: 'COMPLETED', completed: true });

    expect(
      resolveWorkoutExecutionState(
        { date: '2026-12-29', status: 'SKIPPED', linkedActivityCount: 0 },
        today,
      ),
    ).toEqual({ executionState: 'SKIPPED', completed: false });

    expect(
      resolveWorkoutExecutionState(
        { date: '2026-12-30', status: 'PLANNED', linkedActivityCount: 0 },
        today,
      ),
    ).toEqual({ executionState: 'TODAY_PLANNED', completed: false });

    expect(
      resolveWorkoutExecutionState(
        { date: '2027-01-02', status: 'PLANNED', linkedActivityCount: 0 },
        today,
      ),
    ).toEqual({ executionState: 'UPCOMING_PLANNED', completed: false });
  });

  it('computes exact relativeDayAnchor across year boundaries (12/30 -> 12/29, 12/31, 01/01, 01/02)', () => {
    const today = '2026-12-30';

    expect(relativeDayAnchor('2026-12-27', today)).toEqual({
      dayOffset: -3,
      relativeDay: '3_days_ago',
    });
    expect(relativeDayAnchor('2026-12-29', today)).toEqual({
      dayOffset: -1,
      relativeDay: 'yesterday',
    });
    expect(relativeDayAnchor('2026-12-30', today)).toEqual({
      dayOffset: 0,
      relativeDay: 'today',
    });
    expect(relativeDayAnchor('2026-12-31', today)).toEqual({
      dayOffset: 1,
      relativeDay: 'tomorrow',
    });
    expect(relativeDayAnchor('2027-01-01', today)).toEqual({
      dayOffset: 2,
      relativeDay: 'day_after_tomorrow',
    });
    expect(relativeDayAnchor('2027-01-02', today)).toEqual({
      dayOffset: 3,
      relativeDay: 'in_3_days',
    });
  });

  it('annotates projectedScheduleSummary.days and summarizeProjectedWorkoutForModel with executionState and relativeDay', () => {
    const today = '2026-12-30';
    const workouts = [
      {
        date: '2026-12-29',
        state: 'PUBLISHED',
        status: 'PLANNED',
        linkedActivityCount: 0,
        name: '轻松跑',
        sportType: 'RUN',
        durationMinutes: 25,
      },
      {
        date: '2026-12-31',
        state: 'PUBLISHED',
        status: 'PLANNED',
        linkedActivityCount: 0,
        name: '轻松跑',
        sportType: 'RUN',
        durationMinutes: 25,
      },
      {
        date: '2027-01-02',
        state: 'PUBLISHED',
        status: 'PLANNED',
        linkedActivityCount: 0,
        name: '轻松跑',
        sportType: 'RUN',
        durationMinutes: 30,
      },
    ];

    const summary = buildProjectedScheduleSummary(
      workouts,
      '2026-12-28',
      '2027-01-03',
      'monday',
      42,
      today,
    );

    const dec29 = summary.days.find((d) => d.date === '2026-12-29');
    expect(dec29).toMatchObject({
      date: '2026-12-29',
      dayOfWeek: 'Tuesday',
      dayOffset: -1,
      relativeDay: 'yesterday',
    });
    expect(dec29?.sessions[0]).toMatchObject({
      name: '轻松跑',
      status: 'PLANNED',
      linkedActivityCount: 0,
      executionState: 'MISSED_OR_UNLINKED',
      completed: false,
    });

    const dec31 = summary.days.find((d) => d.date === '2026-12-31');
    expect(dec31).toMatchObject({
      dayOfWeek: 'Thursday',
      dayOffset: 1,
      relativeDay: 'tomorrow',
    });

    const jan02 = summary.days.find((d) => d.date === '2027-01-02');
    expect(jan02).toMatchObject({
      dayOfWeek: 'Saturday',
      dayOffset: 3,
      relativeDay: 'in_3_days',
    });

    const modelRowMissed = summarizeProjectedWorkoutForModel(
      {
        id: 'w-1229',
        workoutId: 'w-1229',
        revision: 1,
        state: 'PUBLISHED',
        origin: 'TRAININGLOADAI',
        mutable: false,
        date: '2026-12-29',
        scheduledDate: '2026-12-29',
        originalDate: '2026-12-29',
        targetDate: null,
        name: '轻松跑',
        sportType: 'RUN',
        durationMinutes: 25,
        estimatedLoad: 22,
        status: 'PLANNED',
        linkedActivityCount: 0,
      } as never,
      today,
    );
    expect(modelRowMissed).toMatchObject({
      date: '2026-12-29',
      dayOffset: -1,
      relativeDay: 'yesterday',
      executionState: 'MISSED_OR_UNLINKED',
      completed: false,
    });

    const modelRowJan02 = summarizeProjectedWorkoutForModel(
      {
        id: 'w-0102',
        workoutId: 'w-0102',
        revision: 1,
        state: 'PUBLISHED',
        origin: 'TRAININGLOADAI',
        mutable: true,
        date: '2027-01-02',
        scheduledDate: '2027-01-02',
        originalDate: '2027-01-02',
        targetDate: null,
        name: '轻松跑',
        sportType: 'RUN',
        durationMinutes: 30,
        estimatedLoad: 28,
        status: 'PLANNED',
        linkedActivityCount: 0,
      } as never,
      today,
    );
    expect(modelRowJan02).toMatchObject({
      date: '2027-01-02',
      dayOfWeek: 'Saturday',
      dayOffset: 3,
      relativeDay: 'in_3_days',
      executionState: 'UPCOMING_PLANNED',
      completed: false,
    });
  });

  it('includes relative day offsets in coachCalendarWeekPromptLines without breaking date(Dow) tokens', () => {
    const lookup = buildWeekDayLookup(
      '2026-12-28',
      '2027-01-03',
      14,
      '2026-12-30',
    );
    expect(lookup).toContain('2026-12-29(Tue)[-1d/yesterday]');
    expect(lookup).toContain('2026-12-30(Wed)[0d/today]');
    expect(lookup).toContain('2026-12-31(Thu)[+1d/tomorrow]');
    expect(lookup).toContain('2027-01-01(Fri)[+2d]');
    expect(lookup).toContain('2027-01-02(Sat)[+3d]');

    const promptLines = coachCalendarWeekPromptLines({
      timezone: 'Asia/Shanghai',
      athleteLocalToday: '2026-12-30',
      generatedAt: '2026-12-30T03:23:41Z',
      calendarWeekStart: 'monday',
    });
    const lookupLine = promptLines.find((line) =>
      line.includes('Date-to-weekday lookup'),
    );
    expect(lookupLine).toContain('2026-12-29(Tue)[-1d/yesterday]');
    expect(lookupLine).toContain('2027-01-02(Sat)[+3d]');
  });

  it('extracts upcoming scheduled test workouts beyond the current schedule window without extra DB queries', () => {
    const tests = extractUpcomingScheduledTests({
      published: [
        {
          id: 'w-easy',
          scheduledDate: '2027-01-01',
          dayOffset: 4,
          status: 'PLANNED',
          sportType: 'RUN',
          name: 'Easy Aerobic Run',
        } as never,
        {
          id: 'w-ramp',
          scheduledDate: '2027-01-22',
          dayOffset: 25,
          status: 'PLANNED',
          sportType: 'RUN',
          name: 'Ramp Test 1',
        } as never,
        {
          id: 'w-done-test',
          scheduledDate: '2027-01-18',
          dayOffset: 21,
          status: 'DONE',
          sportType: 'RUN',
          name: 'Threshold Test',
        } as never,
      ],
      startDate: '2026-12-28',
      afterYmd: '2027-01-10',
      todayYmd: '2026-12-30',
    });

    expect(tests).toEqual([
      {
        date: '2027-01-22',
        dayOfWeek: 'Friday',
        dayOffset: 23,
        relativeDay: 'in_23_days',
        sportType: 'RUN',
        name: 'Ramp Test 1',
      },
    ]);
  });
});
