import {
  prepareCalendarDraftOperation,
  mergeCalendarDraftEdits,
} from '../application/calendar-draft-operations';
import { addCalendarDays, calendarIsoWeekday } from '@shared/plan-calendar';
import { calendarProposalDates } from '../application/calendar-proposal-dates';
const courses = Array.from({ length: 44 }, (_, i) => ({
  id: `swim-${i}`,
  revision: 1,
  date: addCalendarDays('2099-11-24', i * 7),
  sportType: 'SWIM',
  mutable: true,
}));
const bounds = {
  start: '2099-11-23',
  today: '2099-11-22',
  fixedRestWeekdays: [2, 5],
  unavailableDates: [],
};
describe('calendar operation selection and composition', () => {
  it('selects and moves a never-published addition while retaining its single ADD identity', () => {
    const addition = { kind: 'ADD' as const, candidateKey: 'pending-course', targetDate: '2099-11-25', workout: { sportType: 'RUN', definition: { kind: 'ENDURANCE', version: 1, source: 'TEXT', text: 'work 15m' } } };
    const result = prepareCalendarDraftOperation([], [addition] as never, {
      kind: 'MOVE', selection: { workoutIds: ['pending-course'] }, targetDate: '2099-11-26',
    }, { ...bounds, fixedRestWeekdays: [] });
    expect(result.selected).toBe(1);
    expect(mergeCalendarDraftEdits([addition] as never, result.edits)).toEqual([{ ...addition, targetDate: '2099-11-26' }]);
    expect(mergeCalendarDraftEdits([addition] as never, [{ kind: 'DELETE', workoutId: 'pending-course', expectedRevision: 0 }])).toEqual([]);
  });

  it('resolves dates for additions, batch updates and comparison rows without counting preserved or deleted courses', () => {
    const source = {
      startDate: new Date('2099-11-23'),
      workouts: [{ id: 'run', scheduledDate: new Date('2099-11-24') }],
    };
    expect(
      calendarProposalDates({ dto: { weekIndex: 1, dayIndex: 3 } }, source),
    ).toEqual(['2099-11-25']);
    expect(
      calendarProposalDates(
        {
          changes: [{ workoutId: 'run', dto: {} }],
          additions: [{ dto: { dayOffset: 4 } }],
        },
        source,
      ),
    ).toEqual(['2099-11-24', '2099-11-27']);
    expect(
      calendarProposalDates(
        { workoutId: 'run', weekIndex: 1, dayIndex: 3 },
        source,
      ),
    ).toEqual(['2099-11-25']);
    expect(
      calendarProposalDates(
        {
          presentation: {
            rows: [
              { changeKind: 'CHANGED', scheduledDate: '2099-11-25' },
              { changeKind: 'PRESERVED', scheduledDate: '2099-11-26' },
              { changeKind: 'DELETED', scheduledDate: '2099-11-27' },
            ],
          },
        },
        source,
        true,
      ),
    ).toEqual(['2099-11-25']);
    expect(
      calendarProposalDates(
        { dto: { scheduledDate: '2099-11-28' }, presentation: { rows: [] } },
        source,
      ),
    ).toEqual(['2099-11-28']);
  });
  it('moves every mutable course in a day, including mixed sports and test-labelled courses', () => {
    const day = '2099-11-24';
    const source = [
      { ...courses[0], id: 'run', sportType: 'RUN', date: day },
      {
        ...courses[0],
        id: 'mock-qa-strength',
        sportType: 'STRENGTH',
        date: day,
      },
      { ...courses[0], id: 'completed', date: day, mutable: false },
      { ...courses[0], id: 'unrelated', date: '2099-11-26' },
    ];
    const result = prepareCalendarDraftOperation(
      source,
      [],
      {
        kind: 'MOVE',
        selection: { from: day, to: day },
        targetDate: '2099-11-25',
      },
      bounds,
    );
    expect(result.selected).toBe(3);
    expect(result.protected).toBe(1);
    expect(
      result.edits.map((edit) => edit.kind === 'UPDATE' && edit.workoutId),
    ).toEqual(['run', 'mock-qa-strength']);
    expect(
      result.edits.every(
        (edit) => edit.kind === 'UPDATE' && edit.targetDate === '2099-11-25',
      ),
    ).toBe(true);
  });
  it('selects all 44 Tuesdays and retains every prescription for a recurring move', () => {
    expect(calendarIsoWeekday(courses[0].date)).toBe(2);
    const result = prepareCalendarDraftOperation(
      courses,
      [],
      { kind: 'MOVE', selection: { weekdays: [2] }, targetWeekdays: [1, 3] },
      bounds,
    );
    expect(result.edits).toHaveLength(44);
    expect(
      new Set(result.edits.map((e) => e.kind === 'UPDATE' && e.workoutId)).size,
    ).toBe(44);
    expect(
      result.edits.every(
        (e) =>
          e.kind === 'UPDATE' &&
          [1, 3].includes(calendarIsoWeekday(e.targetDate)) &&
          !e.workout,
      ),
    ).toBe(true);
  });
  it('selects against the current draft, and composes a delete with preceding moves', () => {
    const moved = prepareCalendarDraftOperation(
      courses,
      [],
      { kind: 'MOVE', selection: { weekdays: [2] }, targetWeekdays: [3] },
      bounds,
    ).edits;
    const deletion = prepareCalendarDraftOperation(
      courses,
      moved,
      { kind: 'DELETE', selection: { workoutIds: ['swim-0', 'swim-1'] } },
      bounds,
    ).edits;
    const merged = mergeCalendarDraftEdits(moved, deletion);
    expect(merged).toHaveLength(44);
    expect(merged.filter((e) => e.kind === 'DELETE')).toHaveLength(2);
    expect(
      prepareCalendarDraftOperation(
        courses,
        merged,
        { kind: 'DELETE', selection: { weekdays: [2] } },
        bounds,
      ).edits,
    ).toHaveLength(0);
  });
  it('postpones single and multiple courses with the same operation semantics and excludes protected courses', () => {
    const eligible = courses.map((c, i) => ({ ...c, mutable: i !== 0 }));
    const one = prepareCalendarDraftOperation(
      eligible,
      [],
      { kind: 'POSTPONE', selection: { workoutIds: ['swim-1'] }, days: 1 },
      bounds,
    );
    const many = prepareCalendarDraftOperation(
      eligible,
      [],
      { kind: 'POSTPONE', selection: { weekdays: [2] }, days: 1 },
      bounds,
    );
    expect(one.edits[0]).toEqual(many.edits[0]);
    expect(many.edits).toHaveLength(43);
    expect(many.protected).toBe(1);
  });
  it('honors explicit date overrides and rule validity periods', () => {
    const rules = {
      version: 1 as const,
      revision: 1,
      calendarTimeZone: 'UTC',
      fixedRestWeekdays: [5],
      availableDateOverrides: ['2099-11-27'],
      unavailableDates: [],
      effectiveFrom: '2099-11-23',
      effectiveUntil: '2099-11-30',
      confirmation: {
        source: 'USER' as const,
        reference: 'confirmed-exception',
      },
    };
    const result = prepareCalendarDraftOperation(
      courses,
      [],
      {
        kind: 'MOVE',
        selection: { workoutIds: ['swim-0', 'swim-1'] },
        targetWeekdays: [5],
      },
      { ...bounds, constraintsAt: () => rules },
    );
    expect(result.edits).toHaveLength(2);
  });
  it('rejects unavailable destinations and nonexistent ids without producing a partial batch', () => {
    expect(() =>
      prepareCalendarDraftOperation(
        courses,
        [],
        { kind: 'MOVE', selection: { weekdays: [2] }, targetWeekdays: [5] },
        bounds,
      ),
    ).toThrow('CALENDAR_NO_AVAILABLE_TARGET');
    expect(() =>
      prepareCalendarDraftOperation(
        courses,
        [],
        { kind: 'DELETE', selection: { workoutIds: ['another-athlete'] } },
        bounds,
      ),
    ).toThrow('CALENDAR_WORKOUT_NOT_FOUND');
  });
});
