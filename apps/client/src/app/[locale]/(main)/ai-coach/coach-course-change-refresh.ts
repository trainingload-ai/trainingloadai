import type { QueryClient } from "@tanstack/react-query";

const courseTools = new Set([
  "plan.calendar_edit",
  "plan_calendar_edit",
  "PlanCalendarEdit",
  "coach_decision_draft",
  "CoachDecisionDraft",
  "coach_decision_apply",
  "CoachDecisionApplied",
  "present_independent_workout_draft",
  "PresentIndependentWorkoutDraft",
  "calendar.day_markers.propose_update",
  "metric.propose_mutation",
  "mutation_user_fitness_metric",
  "competition.propose_mutation",
  "mutation_competition_event",
  "activity.propose_delete",
  "activity.propose_mutation",
  "mutation_activity_delete",
  "memory.propose_update",
]);
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {};

/** Coalesce actual course updates; ordinary messages never start a polling loop. */
export function createCoachCourseChangeRefresh(client: QueryClient) {
  const plans = new Set<string>();
  let dirty = false;
  let hadChangesInTurn = false;
  let allPlans = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clearTimer = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const flush = (notify = true) => {
    clearTimer();
    if (!dirty) return;
    const keys: unknown[][] = [
      ["calendar-working-drafts"],
      ["coach-pending-entity-proposals"],
      ["coach-course-detail"],
      ...(allPlans
        ? [["calendar-working-draft"]]
        : [...plans].map((id) => ["calendar-working-draft", id])),
    ];
    dirty = false;
    allPlans = false;
    plans.clear();
    for (const queryKey of keys)
      void client
        .cancelQueries({ queryKey })
        .then(() =>
          client.invalidateQueries({ queryKey }, { cancelRefetch: true }),
        );
    if (notify && typeof window !== "undefined")
      window.dispatchEvent(new Event("coach-course-changes"));
  };
  return {
    receive(part: { type: string; data: unknown }) {
      const data = record(part.data);
      const calendar = record(data.calendarEdit);
      const activity =
        part.type === "data-coach-activity" &&
        (typeof calendar.planId === "string" ||
          (courseTools.has(String(data.toolName)) &&
            ["completed", "failed", "cancelled", "interrupted"].includes(
              String(data.status),
            )));
      const result =
        part.type === "data-coach-tool" && courseTools.has(String(data.name));
      if (!activity && !result) return;
      const planId = calendar.planId ?? record(data.input).planId;
      if (typeof planId === "string") plans.add(planId);
      dirty = true;
      hadChangesInTurn = true;
      timer ??= setTimeout(() => flush(), 1000);
    },
    finish(notify = true) {
      dirty = true;
      allPlans = true;
      hadChangesInTurn = false;
      flush(notify);
    },
    finishIfDirty(notify = true) {
      if (!dirty && !hadChangesInTurn) return false;
      dirty = true;
      allPlans = true;
      hadChangesInTurn = false;
      flush(notify);
      return true;
    },
    cancel() {
      clearTimer();
      dirty = false;
      hadChangesInTurn = false;
      allPlans = false;
      plans.clear();
    },
  };
}
