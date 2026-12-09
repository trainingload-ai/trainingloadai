import { addCalendarDays, isCalendarDate } from '@shared/plan-calendar';

export function requiresCourseDateCheck(type: string) {
  return [
    'PLAN_WORKOUT_ADD',
    'PLAN_WORKOUT_UPDATE',
    'PLAN_WORKOUT_BATCH_UPDATE',
    'PLAN_WORKOUT_SCHEDULE',
    'PLAN_WORKOUT_POSTPONE',
    'PLAN_WORKOUT_RESCHEDULE',
    'PLAN_ADAPTATION',
    'PLAN_START',
    'PLAN_SCHEDULE',
    'PLAN_SUPERSESSION',
  ].includes(type);
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

export function calendarProposalDates(
  payload: Record<string, unknown>,
  plan: {
    startDate: Date | null;
    workouts: Array<{ id: string; scheduledDate: Date | null }>;
  },
  canonicalProposal = false,
) {
  const presentation = record(payload.presentation);
  if (canonicalProposal && Array.isArray(presentation.rows))
    return [
      ...new Set(
        presentation.rows.flatMap((value) => {
          const row = record(value);
          if (
            ['PRESERVED', 'DELETED'].includes(String(row.changeKind)) ||
            row.disposition === 'PRESERVE'
          )
            return [];
          const date = row.scheduledDate ?? row.beforeScheduledDate;
          return isCalendarDate(date) ? [date] : [];
        }),
      ),
    ];
  const changes = [
    ...(Array.isArray(payload.changes) ? payload.changes : []),
    ...(Array.isArray(payload.additions) ? payload.additions : []),
  ];
  if (!changes.length) changes.push(payload);
  return [
    ...new Set(
      changes.flatMap((value) => {
        const change = record(value);
        const dto = record(change.dto ?? change.change ?? change);
        if (isCalendarDate(dto.scheduledDate)) return [dto.scheduledDate];
        if (plan.startDate && typeof dto.dayOffset === 'number')
          return [
            addCalendarDays(
              plan.startDate.toISOString().slice(0, 10),
              dto.dayOffset,
            ),
          ];
        if (
          plan.startDate &&
          typeof dto.weekIndex === 'number' &&
          typeof dto.dayIndex === 'number'
        )
          return [
            addCalendarDays(
              plan.startDate.toISOString().slice(0, 10),
              (dto.weekIndex - 1) * 7 + dto.dayIndex - 1,
            ),
          ];
        const date = plan.workouts.find(
          (workout) => workout.id === change.workoutId,
        )?.scheduledDate;
        return date ? [date.toISOString().slice(0, 10)] : [];
      }),
    ),
  ];
}
