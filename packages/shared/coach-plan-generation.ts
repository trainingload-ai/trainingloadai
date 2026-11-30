import { parseCoachPlanDraftData, type CoachPlanDraftData } from './ai-coach-schema';
import { isCalendarDate, calendarIsoWeekday } from './plan-calendar';

export function acceptedPlanCalendarWeekIndex(
  completed: number,
  startDate?: string,
  firstDayOfWeek = 1,
  workouts: readonly { weekIndex: number; dayIndex: number }[] = [],
): number {
  const lastCourseDay = workouts.reduce((last, workout) => workout.weekIndex <= completed
    ? Math.max(last, (workout.weekIndex - 1) * 7 + workout.dayIndex - 1) : last, 0);
  const offset = startDate ? (calendarIsoWeekday(startDate) - firstDayOfWeek + 7) % 7 : 0;
  return Math.floor((offset + lastCourseDay) / 7);
}

/** Only validated, accepted courses are public while the draft is being built. */
export type CoachPlanGeneration = {
  version: 1;
  assessmentId: string;
  startDate: string;
  calendarTimeZone?: string;
  periodWeeks: number;
  completedThroughWeek: number;
  draft: CoachPlanDraftData;
};

export function isCoachPlanGeneration(value: unknown): value is CoachPlanGeneration {
  if (!value || typeof value !== 'object') return false;
  const v = value as CoachPlanGeneration;
  if (v.calendarTimeZone !== undefined) {
    try { new Intl.DateTimeFormat('en', { timeZone: v.calendarTimeZone }).format(0); }
    catch { return false; }
  }
  if (v.version !== 1 || typeof v.assessmentId !== 'string' || !v.assessmentId ||
    !isCalendarDate(v.startDate) || !Number.isInteger(v.periodWeeks) || v.periodWeeks < 1 ||
    !Number.isInteger(v.completedThroughWeek) || v.completedThroughWeek < 0 || v.completedThroughWeek > v.periodWeeks) return false;
  const draft = parseCoachPlanDraftData(v.draft, { allowEmptyWorkouts: true });
  return draft.ok && draft.data.periodWeeks === v.periodWeeks &&
    draft.data.workouts.every(w => w.weekIndex <= v.completedThroughWeek);
}
