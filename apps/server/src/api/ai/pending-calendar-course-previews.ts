import { addCalendarDays, isCalendarDate } from '@shared/plan-calendar';
import type { WorkoutDefinitionService } from '@/api/workout/workout-definition.service';
import { calendarWorkoutPreview } from '@/api/plan/application/calendar-workout-preview';

type Decision = {
  id: string;
  decisionType: string;
  payload: unknown;
  context: { planId: string; plan: { startDate: Date | null } | null };
};
type Preview = ReturnType<typeof calendarWorkoutPreview>;
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** Historical proposals retain executable before/after versions without inventing published identities. */
export function pendingCalendarCoursePreviews(
  decision: Decision,
  definitions?: WorkoutDefinitionService,
) {
  const versions: Record<
    string,
    { kind: 'ADD' | 'UPDATE' | 'DELETE'; before?: Preview; after?: Preview }
  > = {};
  const additions: Preview[] = [];
  if (!definitions) return { additions, versions };
  const payload = record(decision.payload);
  const start = decision.context.plan?.startDate?.toISOString().slice(0, 10);
  const dateOf = (dto: Record<string, unknown>, anchor = start) => {
    const week = Number(dto.weekIndex),
      day = Number(dto.dayIndex);
    return (
      text(dto.scheduledDate) ||
      (anchor &&
      Number.isInteger(week) &&
      week > 0 &&
      Number.isInteger(day) &&
      day >= 1 &&
      day <= 7
        ? addCalendarDays(anchor, (week - 1) * 7 + day - 1)
        : '')
    );
  };
  const preview = (
    id: string,
    dto: Record<string, unknown>,
    date = dateOf(dto),
  ) => {
    if (!isCalendarDate(date) || !text(dto.sportType)) return undefined;
    try {
      const kind =
        text(dto.structureKind) ||
        text(record(dto.structure).kind) ||
        (dto.sportType === 'STRENGTH' ? 'STRENGTH' : 'ENDURANCE');
      const definition = definitions.resolve(
        (dto.definition ??
          (dto.structure
            ? {
                kind,
                version: 1,
                source: 'STRUCTURE',
                structure: dto.structure,
              }
            : {
                kind,
                version: 1,
                source: 'TEXT',
                text: text(dto.text),
              })) as Parameters<WorkoutDefinitionService['resolve']>[0],
      );
      return calendarWorkoutPreview(
        id,
        { ...dto, scheduledDate: date } as Parameters<
          typeof calendarWorkoutPreview
        >[1],
        definition,
        decision.context.planId,
      );
    } catch {
      // Keep invalid historical proposals available for reassessment, never fabricate a prescription.
      return undefined;
    }
  };
  const inputs =
    decision.decisionType === 'PLAN_WORKOUT_ADD'
      ? [payload.dto ?? payload.change]
      : decision.decisionType === 'PLAN_WORKOUT_SCHEDULE' &&
          Array.isArray(payload.additions)
        ? payload.additions
        : [];
  inputs.forEach((input, index) => {
    const value = record(input),
      dto = record(value.dto ?? input);
    const after = preview(`coach-decision:${decision.id}:${index}`, dto);
    if (after) {
      additions.push(after);
      versions[after.id] = { kind: 'ADD', after };
    }
  });
  for (const input of Array.isArray(payload.verifiedChanges)
    ? payload.verifiedChanges
    : []) {
    const change = record(input),
      id = text(change.workoutId),
      before = record(change.before),
      dto = record(change.dto);
    if (!id) continue;
    // A changed plan position must not inherit the previous scheduledDate.
    const after = { ...before, ...dto };
    if (
      !dto.scheduledDate &&
      (dto.weekIndex !== undefined || dto.dayIndex !== undefined)
    )
      delete after.scheduledDate;
    versions[id] = {
      kind: 'UPDATE',
      before: preview(id, before),
      after: preview(id, after),
    };
  }
  const presentation = record(payload.presentation),
    calendar = record(presentation.calendarDraft);
  const workouts = Array.isArray(calendar.workouts)
    ? calendar.workouts.map(record)
    : [];
  for (const input of Array.isArray(presentation.rows)
    ? presentation.rows
    : []) {
    const row = record(input),
      id = text(row.workoutId) || text(row.candidateKey);
    if (!id || row.disposition === 'PRESERVE' || row.changeKind === 'PRESERVED')
      continue;
    const candidate = workouts.find(
      (workout) =>
        workout.sourceWorkoutId === id || workout.candidateKey === id,
    );
    const before =
      row.changeKind === 'ADDED'
        ? undefined
        : preview(
            id,
            {
              ...candidate,
              name: row.beforeName || row.name,
              sportType: row.beforeSportType || row.sportType,
              definition: undefined,
              structure: undefined,
              text: row.before,
            },
            text(row.beforeScheduledDate) || text(row.scheduledDate),
          );
    const after =
      row.changeKind === 'DELETED' || !candidate
        ? undefined
        : preview(
            id,
            candidate,
            text(row.scheduledDate) ||
              dateOf(
                candidate,
                text(presentation.calendarDraftStartDate) || start,
              ),
          );
    versions[id] = {
      kind:
        row.changeKind === 'ADDED'
          ? 'ADD'
          : row.changeKind === 'DELETED'
            ? 'DELETE'
            : 'UPDATE',
      before,
      after,
    };
    if (row.changeKind === 'ADDED' && after) additions.push(after);
  }
  return { additions, versions };
}
