import { readCoachPlanCalendar } from '@shared/ai-coach-schema';
import { isCalendarDate } from '@shared/plan-calendar';

export const COACH_PLAN_CALENDAR_TOOL = 'PlanCalendarView';
const DEFAULT_PRIMARY_PLAN_TITLE = 'Training Plan';

export function coachPlanCalendarBlock(
  callId: string,
  input: Record<string, unknown>,
  output: unknown,
) {
  if (!output || typeof output !== 'object') return null;
  const snapshot = output as {
    asOf?: unknown;
    from?: unknown;
    plan?: { id?: unknown; title?: unknown };
  };
  const initialDate = isCalendarDate(input.calendarFrom)
    ? input.calendarFrom
    : isCalendarDate(input.from)
      ? input.from
      : isCalendarDate(snapshot.asOf)
        ? snapshot.asOf
        : snapshot.from;
  const rawTitle =
    typeof snapshot.plan?.title === 'string' ? snapshot.plan.title.trim() : '';
  const calendar = readCoachPlanCalendar({
    planId: snapshot.plan?.id,
    title: rawTitle || DEFAULT_PRIMARY_PLAN_TITLE,
    initialDate,
  });
  return calendar
    ? {
        type: 'tool_use' as const,
        id: `${callId}:calendar`,
        name: COACH_PLAN_CALENDAR_TOOL,
        input: calendar,
      }
    : null;
}
