import {
  addCalendarDays,
  calendarIsoWeekday,
  isCalendarDate,
  scheduleDateConflict,
  type ScheduleConstraints,
} from '@shared/plan-calendar';
import type {
  CalendarDraftOperation,
  CalendarWorkingEdit,
} from '@shared/plan-calendar-draft';
import type { PlanCalendarEdit } from '@shared/plan-proposal';

export type CalendarDraftCourse = {
  id: string;
  revision: number;
  date: string;
  sportType: string;
  mutable: boolean;
  immutabilityReason?: string | null;
};
export function mergeCalendarDraftEdits(
  current: CalendarWorkingEdit[],
  incoming: CalendarWorkingEdit[],
) {
  const key = (e: CalendarWorkingEdit) =>
    e.kind === 'ADD' ? e.candidateKey : e.workoutId;
  const edits = new Map(current.map((e) => [key(e), e]));
  for (const e of incoming) {
    const prior = edits.get(key(e));
    if (prior?.kind === 'ADD') {
      if (e.kind === 'DELETE' || e.kind === 'SKIP') { edits.delete(key(e)); continue; }
      if (e.kind === 'UPDATE') {
        edits.set(key(e), { ...prior, targetDate: e.targetDate, workout: e.workout ?? prior.workout });
        continue;
      }
    }
    edits.set(
      key(e),
      e.kind === 'UPDATE' && prior?.kind === 'UPDATE'
        ? { ...prior, ...e, workout: e.workout ?? prior.workout }
        : e,
    );
  }
  return [...edits.values()];
}

/** Enumerate the entire scope once, against the projected working schedule. */
export function prepareCalendarDraftOperation(
  courses: CalendarDraftCourse[],
  edits: CalendarWorkingEdit[],
  operation: CalendarDraftOperation,
  bounds: {
    start: string;
    today: string;
    fixedRestWeekdays: number[];
    unavailableDates: string[];
    constraintsAt?: (date: string) => ScheduleConstraints | undefined;
  },
): {
  edits: CalendarWorkingEdit[];
  selected: number;
  protected: number;
  protectedCourses: Array<{ workoutId: string; date: string; reason: string }>;
} {
  const selection = operation.selection;
  if (
    !selection.workoutIds?.length &&
    !selection.from &&
    !selection.weekdays?.length
  )
    throw new Error('CALENDAR_SCOPE_REQUIRED');
  if (
    [selection.from, selection.to, operation.targetDate].some(
      (d) => d !== undefined && !isCalendarDate(d),
    ) ||
    (selection.from && selection.to && selection.from > selection.to)
  )
    throw new Error('CALENDAR_DATE_INVALID');
  if (
    operation.kind === 'POSTPONE' &&
    (!Number.isInteger(operation.days) ||
      operation.days! < 1 ||
      operation.days! > 366)
  )
    throw new Error('CALENDAR_POSTPONE_DAYS_REQUIRED');
  const weekdays = operation.targetWeekdays;
  if (
    operation.kind === 'MOVE' &&
    !operation.targetDate &&
    (!weekdays?.length ||
      weekdays.some((d) => !Number.isInteger(d) || d < 1 || d > 7))
  )
    throw new Error('CALENDAR_TARGET_REQUIRED');
  const deleted = new Set(
    edits.flatMap((e) =>
      e.kind === 'DELETE' || e.kind === 'SKIP' ? [e.workoutId] : [],
    ),
  );
  const dates = new Map(
    edits.flatMap((e) =>
      e.kind === 'UPDATE' ? [[e.workoutId, e.targetDate] as const] : [],
    ),
  );
  const sportTypes = new Map(
    edits.flatMap((e) =>
      e.kind === 'UPDATE' && e.workout?.sportType
        ? [[e.workoutId, e.workout.sportType] as const]
        : [],
    ),
  );
  const allCourses: CalendarDraftCourse[] = [
    ...courses,
    ...edits.flatMap((edit) =>
      edit.kind === 'ADD'
        ? [
            {
              id: edit.candidateKey,
              revision: 0,
              date: edit.targetDate,
              sportType: edit.workout.sportType,
              mutable: true,
              immutabilityReason: null,
            },
          ]
        : [],
    ),
  ];
  const projected = allCourses
    .filter((c) => !deleted.has(c.id))
    .map((c) => ({
      ...c,
      date: dates.get(c.id) ?? c.date,
      sportType: sportTypes.get(c.id) ?? c.sportType,
    }));
  const ids = selection.workoutIds && new Set(selection.workoutIds);
  if (ids && [...ids].some((id) => !allCourses.some((c) => c.id === id)))
    throw new Error('CALENDAR_WORKOUT_NOT_FOUND');
  const selected = projected.filter(
    (c) =>
      (!ids || ids.has(c.id)) &&
      (!selection.from || c.date >= selection.from) &&
      (!selection.to || c.date <= selection.to) &&
      (!selection.weekdays?.length ||
        selection.weekdays.includes(calendarIsoWeekday(c.date))) &&
      (!selection.sportTypes?.length ||
        selection.sportTypes.includes(c.sportType)),
  );
  const result: CalendarWorkingEdit[] = [];
  for (const course of selected.filter((c) => c.mutable)) {
    if (operation.kind === 'DELETE' || operation.kind === 'SKIP') {
      result.push({
        kind: operation.kind,
        workoutId: course.id,
        expectedRevision: course.revision,
      });
      continue;
    }
    const targets =
      operation.kind === 'POSTPONE'
        ? [addCalendarDays(course.date, operation.days!)]
        : operation.targetDate
          ? [operation.targetDate]
          : weekdays!.map((day) =>
              addCalendarDays(
                course.date,
                day - calendarIsoWeekday(course.date),
              ),
            );
    const valid = targets.filter(
      (d) =>
        d >= bounds.start &&
        d >= bounds.today &&
        (Boolean(operation.targetDate) || (bounds.constraintsAt
          ? !scheduleDateConflict(d, bounds.constraintsAt(d))
          : !bounds.fixedRestWeekdays.includes(calendarIsoWeekday(d)) &&
            !bounds.unavailableDates.includes(d))),
    );
    // Prefer free dates, then avoid adding another session of the same sport nearby.
    const score = (day: string) =>
      projected.reduce(
        (v, c) =>
          c.id === course.id
            ? v
            : v +
              (c.date === day
                ? 100
                : Math.abs(Date.parse(day) - Date.parse(c.date)) === 86400000 &&
                    c.sportType === course.sportType
                  ? 10
                  : 0),
        0,
      );
    valid.sort(
      (a, b) =>
        score(a) - score(b) ||
        Math.abs(Date.parse(a) - Date.parse(course.date)) -
          Math.abs(Date.parse(b) - Date.parse(course.date)) ||
        a.localeCompare(b),
    );
    const targetDate = valid[0];
    if (!targetDate) throw new Error('CALENDAR_NO_AVAILABLE_TARGET');
    if (targetDate !== course.date)
      result.push({
        kind: 'UPDATE',
        workoutId: course.id,
        expectedRevision: course.revision,
        targetDate,
        intent: operation.kind,
      });
    course.date = targetDate;
  }
  const protectedCourses = selected
    .filter((c) => !c.mutable)
    .map((c) => ({
      workoutId: c.id,
      date: c.date,
      reason: c.immutabilityReason ?? 'PROTECTED',
    }));
  return {
    edits: result,
    selected: selected.length,
    protected: protectedCourses.length,
    protectedCourses,
  };
}
