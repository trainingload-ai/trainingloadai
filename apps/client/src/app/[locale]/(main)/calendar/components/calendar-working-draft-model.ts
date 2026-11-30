import type { CalendarWorkingDraft } from "@shared/plan-calendar-draft";
import type { PlanWorkout } from "@/api/plans";
import type {
  CalendarEditDraft,
  CalendarDraftEntry,
} from "./calendar-edit-draft";

/** Keep original snapshots across every move and conversation. */
export function calendarWorkingProjection(
  draft: CalendarWorkingDraft | null | undefined,
): CalendarEditDraft | null {
  if (!draft?.edits.length || ["DISCARDED", "APPLIED"].includes(draft.stage))
    return null;
  const entries: Record<string, CalendarDraftEntry> = {};
  for (const edit of draft.edits) {
    const id = edit.kind === "ADD" ? edit.candidateKey : edit.workoutId;
    const before = draft.workouts[id] as PlanWorkout | undefined;
    const preview = draft.afterWorkouts?.[id] as PlanWorkout | undefined;
    if (edit.kind === "ADD") {
      if (!preview) continue;
      entries[id] = {
        kind: "ADD",
        after: { ...preview, scheduledDate: edit.targetDate },
        payload: {
          ...preview,
          notes: preview.notes ?? "",
          sportDefinitionCode: preview.sportDefinitionCode ?? "",
          blocks: null,
          definition: edit.workout.definition,
        },
      };
    } else if (before)
      entries[id] =
        edit.kind === "DELETE" || edit.kind === "SKIP"
          ? { kind: edit.kind, before }
          : {
              kind: "UPDATE",
              before,
              intent: edit.intent,
              after: { ...before, ...preview, scheduledDate: edit.targetDate },
            };
  }
  return { batchId: draft.id, entries };
}
