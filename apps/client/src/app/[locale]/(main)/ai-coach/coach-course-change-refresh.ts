import type { QueryClient } from "@tanstack/react-query";

const calendarEditTools = new Set([
  "plan.calendar_edit",
  "plan_calendar_edit",
  "PlanCalendarEdit",
]);

const memoryTools = new Set([
  "memory.propose_update",
  "memory_propose_update",
  "memory.update",
  "memory_update",
  "athlete_memory.propose_update",
  "athlete_memory_propose_update",
  "athlete_memory.update",
  "athlete_memory_update",
]);

const courseTools = new Set([
  ...calendarEditTools,
  ...memoryTools,
  "coach_decision_draft",
  "CoachDecisionDraft",
  "coach_decision_apply",
  "CoachDecisionApplied",
  "present_independent_workout_draft",
  "PresentIndependentWorkoutDraft",
  "calendar.day_markers.propose_update",
  "calendar_day_markers_propose_update",
  "metric.propose_mutation",
  "metric_propose_mutation",
  "mutation_user_fitness_metric",
  "competition.propose_mutation",
  "competition_propose_mutation",
  "mutation_competition_event",
  "activity.propose_delete",
  "activity_propose_delete",
  "activity.propose_mutation",
  "activity_propose_mutation",
  "mutation_activity_delete",
  "mutation_activity_plan_link",
  "activity.link_plan_workout",
  "activity_link_plan_workout",
  "activity.propose_plan_link",
  "activity_propose_plan_link",
  "mutation_activity_plan_unlink",
  "activity.unlink_plan",
  "activity_unlink_plan",
  "activity.propose_plan_unlink",
  "activity_propose_plan_unlink",
  "fitness.calculate",
  "fitness_calculate",
  "FitnessAssessment",
]);
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {};

/** Coalesce actual course updates; ordinary messages never start a polling loop. */
export function createCoachCourseChangeRefresh(client: QueryClient) {
  const plans = new Set<string>();
  let dirty = false;
  let memoryDirty = false;
  let pendingRunning = false;
  let hadChangesInTurn = false;
  let needsTurnEndRefresh = false;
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
      ...(memoryDirty ? [["athlete-memory", "document"]] : []),
      ...(allPlans
        ? [["calendar-working-draft"]]
        : [...plans].map((id) => ["calendar-working-draft", id])),
    ];
    dirty = false;
    memoryDirty = false;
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
      const isTerminalStatus = [
        "completed",
        "failed",
        "cancelled",
        "interrupted",
      ].includes(String(data.status));
      const activity =
        part.type === "data-coach-activity" &&
        (typeof calendar.planId === "string" ||
          (courseTools.has(String(data.toolName)) && isTerminalStatus));
      const result =
        part.type === "data-coach-tool" && courseTools.has(String(data.name));
      if (!activity && !result) return;
      const isCalendarEdit =
        (part.type === "data-coach-activity" &&
          (typeof calendar.planId === "string" ||
            calendarEditTools.has(String(data.toolName)))) ||
        (part.type === "data-coach-tool" &&
          calendarEditTools.has(String(data.name)));
      const planId = calendar.planId ?? record(data.input).planId;
      if (typeof planId === "string") plans.add(planId);
      if (
        memoryTools.has(String(data.toolName)) ||
        memoryTools.has(String(data.name))
      ) {
        memoryDirty = true;
      }
      pendingRunning =
        part.type === "data-coach-activity" &&
        typeof calendar.planId === "string" &&
        !isTerminalStatus;
      dirty = true;
      hadChangesInTurn = true;
      if (isCalendarEdit) {
        // Calendar working drafts keep coachAssessmentComplete=false until the
        // coach turn finishes, so a mid-turn debounced flush cannot replace the
        // terminal turn-end refresh.
        needsTurnEndRefresh = true;
      }
      timer ??= setTimeout(() => flush(), 1000);
    },
    finish(notify = true) {
      dirty = true;
      allPlans = true;
      pendingRunning = false;
      hadChangesInTurn = false;
      needsTurnEndRefresh = false;
      flush(notify);
    },
    finishIfDirty(notify = true) {
      if (!dirty && !pendingRunning && !needsTurnEndRefresh) {
        if (!hadChangesInTurn) return false;
        hadChangesInTurn = false;
        return true;
      }
      dirty = true;
      allPlans = true;
      pendingRunning = false;
      hadChangesInTurn = false;
      needsTurnEndRefresh = false;
      flush(notify);
      return true;
    },
    cancel() {
      clearTimer();
      dirty = false;
      memoryDirty = false;
      pendingRunning = false;
      hadChangesInTurn = false;
      needsTurnEndRefresh = false;
      allPlans = false;
      plans.clear();
    },
  };
}
