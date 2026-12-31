import type { CalendarWorkingDraft } from "@shared/plan-calendar-draft";
import type { PlanWorkout } from "@/api/plans";
import type { PlanProposalPresentationRow } from "@shared/plan-proposal";
import { formatWorkoutDuration } from "@/lib/workout-display-utils";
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
              after: preview
                ? {
                    ...before,
                    ...preview,
                    blocks:
                      preview.structure?.kind === "ENDURANCE"
                        ? (preview.structure.blocks as PlanWorkout["blocks"])
                        : preview.structure
                          ? undefined
                          : before.blocks,
                    scheduledDate: edit.targetDate,
                  }
                : { ...before, scheduledDate: edit.targetDate },
            };
  }
  return { batchId: draft.id, entries };
}

export type CalendarWorkingChangeRow = PlanProposalPresentationRow & {
  hasWorkoutPreview: boolean;
};

export function calendarWorkingChangeRows(
  draft: CalendarWorkingDraft,
): CalendarWorkingChangeRow[] {
  if (draft.stage === "DISCARDED" || draft.stage === "APPLIED") return [];
  // Confirmation must include every edit, even without a renderable calendar snapshot.
  return draft.edits.map((edit) => {
    const id = edit.kind === "ADD" ? edit.candidateKey : edit.workoutId;
    const before =
      edit.kind === "ADD"
        ? undefined
        : (draft.workouts[id] as PlanWorkout | undefined);
    const scheduled = edit.kind === "ADD" || edit.kind === "UPDATE";
    const preview = scheduled
      ? (draft.afterWorkouts?.[id] as PlanWorkout | undefined)
      : undefined;
    const proposed = scheduled ? edit.workout : undefined;
    const after = preview ?? (scheduled && !proposed ? before : undefined);
    return {
      workoutId: edit.kind === "ADD" ? undefined : edit.workoutId,
      candidateKey: id,
      hasWorkoutPreview: Boolean(scheduled ? after : before),
      name: preview?.name ?? proposed?.name ?? before?.name ?? "",
      scheduledDate: scheduled ? edit.targetDate : undefined,
      sportType:
        preview?.sportType ?? proposed?.sportType ?? before?.sportType ?? "",
      beforeName: before?.name ?? undefined,
      beforeScheduledDate: before?.scheduledDate ?? undefined,
      beforeSportType: before?.sportType,
      changeKind:
        edit.kind === "ADD" ? "ADDED" : scheduled ? "CHANGED" : "DELETED",
      disposition: "APPLY",
      before:
        before && (!proposed || preview)
          ? formatWorkoutDuration(before.summary?.durationSeconds)
          : "",
      after: after ? formatWorkoutDuration(after.summary?.durationSeconds) : "",
      rationale: "",
    };
  });
}

export function canConfirmCalendarWorkingDraft(
  draft: CalendarWorkingDraft | null | undefined,
) {
  return (
    draft?.stage === "READY" &&
    draft.review?.revision === draft.revision &&
    (!draft.review?.coaching || draft.review.coachAssessmentComplete === true)
  );
}

export function isWaitingForCoachAssessment(
  draft: CalendarWorkingDraft | null | undefined,
) {
  return Boolean(
    draft?.stage === "READY" &&
      draft.review?.revision === draft.revision &&
      draft.review?.coaching &&
      !draft.review.coachAssessmentComplete,
  );
}

export function isCheckingCalendarWorkingDraft(
  draft: CalendarWorkingDraft | null | undefined,
) {
  return Boolean(
    draft &&
      (["ARRANGING", "CHECKING", "EDITING"].includes(draft.stage) ||
        (draft.stage === "READY" && draft.review?.revision !== draft.revision)),
  );
}
