"use client";

import { useQuery } from "@tanstack/react-query";
import {
  listIndependentWorkoutDrafts,
  type IndependentWorkoutDraft,
  type PlanWorkout,
  type CreateScheduledWorkoutDto,
} from "@/api/plans";
import {
  fetchPendingCourseChanges,
  type PendingCoachDecision,
} from "@/api/ai-coach";
import type { CalendarEditDraft } from "./calendar-edit-draft";

export function useIndependentCalendarDrafts(enabled = true) {
  return useQuery({
    queryKey: ["independent-workout-drafts"],
    queryFn: listIndependentWorkoutDrafts,
    enabled,
    retry: false,
    staleTime: 30_000,
  });
}

export function usePendingCourseCalendarAdditions() {
  return useQuery({
    queryKey: ["coach-pending-course-changes"],
    queryFn: fetchPendingCourseChanges,
    retry: false,
    staleTime: 30_000,
  });
}

export function calendarAdditionEntries(
  workouts: PlanWorkout[],
): CalendarEditDraft["entries"] {
  return Object.fromEntries(
    workouts.map((workout) => [
      workout.id,
      {
        kind: "ADD" as const,
        after: workout,
        payload: {
          ...workout,
          notes: workout.notes ?? "",
          sportDefinitionCode: workout.sportDefinitionCode ?? "",
          blocks: null,
          definition: {
            kind: workout.structure.kind,
            version: 1,
            source: "STRUCTURE",
            structure: workout.structure,
          } as NonNullable<CreateScheduledWorkoutDto["definition"]>,
        },
      },
    ]),
  );
}

export function independentCalendarEntries(
  drafts: IndependentWorkoutDraft[],
): CalendarEditDraft["entries"] {
  return calendarAdditionEntries(
    drafts.flatMap((draft) =>
      draft.state === "READY" && draft.calendarWorkout
        ? [draft.calendarWorkout]
        : [],
    ),
  );
}

/** Historical local proposals use the same calendar before/after projection. */
export function pendingDecisionCalendarEntries(
  decisions: PendingCoachDecision[],
): CalendarEditDraft["entries"] {
  const entries: CalendarEditDraft["entries"] = {};
  // The API orders newest first. Retain its first version for each course.
  for (const decision of decisions) {
    const current = calendarAdditionEntries(decision.calendarWorkouts ?? []);
    for (const [id, version] of Object.entries(decision.calendarCourseVersions ?? {})) {
      const { before, after } = version;
      if (version.kind === "ADD" && after) Object.assign(current, calendarAdditionEntries([after]));
      else if (before && after) current[id] = { kind: "UPDATE", before, after };
      else if (before && !after && version.kind === "DELETE") current[id] = { kind: "DELETE", before };
    }
    for (const [id, entry] of Object.entries(current)) entries[id] ??= entry;
  }
  return entries;
}
