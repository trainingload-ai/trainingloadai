import type { IndependentWorkoutDraft } from "@/api/plans";
import type { PlanProposalPresentationRow } from "@shared/plan-proposal";
import { formatWorkoutDuration } from "@/lib/workout-display-utils";
import type { PendingCoachDecision } from "@/api/ai-coach";

export function isCourseChangeDecision(type: string) {
  return (
    type.startsWith("PLAN_WORKOUT_") ||
    ["PLAN_ADAPTATION", "PLAN_SCHEDULE", "PLAN_SUPERSESSION"].includes(type)
  );
}

export function courseDecisionChangeCount(decision: PendingCoachDecision) {
  const presentation = decision.payload.presentation as
    | { rows?: Array<{ changeKind?: string }> }
    | undefined;
  if (
    ["PLAN_ADAPTATION", "PLAN_SCHEDULE", "PLAN_SUPERSESSION"].includes(
      decision.decisionType,
    ) &&
    presentation?.rows
  )
    return presentation.rows.filter((row) => row.changeKind !== "PRESERVED")
      .length;
  const updates = Array.isArray(decision.payload.changes)
    ? decision.payload.changes.length
    : 0;
  const additions = Array.isArray(decision.payload.additions)
    ? decision.payload.additions.length
    : 0;
  return updates + additions || 1;
}

/** Retained additions use the same compact comparison row as every shared-draft ADD. */
export function pendingAdditionComparisonRows(drafts: IndependentWorkoutDraft[]): PlanProposalPresentationRow[] {
  return drafts.map((draft) => ({
    candidateKey: draft.calendarWorkout?.id ?? `independent-draft:${draft.id}`,
    name: draft.workout.name ?? "", scheduledDate: draft.workout.scheduledDate,
    sportType: draft.workout.sportType, changeKind: "ADDED", disposition: "APPLY",
    before: "", after: formatWorkoutDuration(draft.calendarWorkout?.summary.durationSeconds), rationale: "",
  }));
}
