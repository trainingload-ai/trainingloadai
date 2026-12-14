import type {
  CoachActivity,
  CoachPlanStage,
  CoachRunStatus,
} from "./ai-coach-run-contract";

export type CoachPlanTimelineGroup = {
  activity: CoachActivity;
  details: CoachActivity[];
};

const LEGACY_PLAN_GROUP_STAGES = new Set<CoachPlanStage>([
  "feasibility",
  "reassessment",
  "weekly",
  "draft",
]);

export function coachPlanStageForTool(
  name?: string,
): CoachPlanStage | undefined {
  const tool = name?.replace(/\./g, "_").toLowerCase();
  if (tool === "plan_suitability_assess") return "feasibility";
  if (tool === "plan_build_schedule" || tool === "plan_stage_phase")
    return "weekly";
  if (tool === "present_coach_plan_draft") return "draft";
  if (
    tool === "ask_user_question" ||
    tool === "time_current" ||
    tool === "plan_schedule_view" ||
    tool === "plan_day_view" ||
    tool === "plan_active" ||
    tool === "calendar_day_markers_list" ||
    /^(training_|profile_|integration_|competition_|bests_|metric_)/.test(
      tool ?? "",
    )
  )
    return "conditions";
  return undefined;
}

/** Project both historical calls and live business annotations through one view model. */
export function coachPlanTimelineGroups(
  activities: readonly CoachActivity[],
  runStatus: CoachRunStatus,
): CoachPlanTimelineGroup[] | null {
  if (
    !activities.some((a) => {
      const toolStage = coachPlanStageForTool(a.toolName);
      return (
        (a.planning?.stage !== undefined &&
          LEGACY_PLAN_GROUP_STAGES.has(a.planning.stage)) ||
        (toolStage !== undefined && LEGACY_PLAN_GROUP_STAGES.has(toolStage))
      );
    })
  )
    return null;
  const groups: CoachPlanTimelineGroup[] = [];
  let assessmentSeen = false;
  let draftSeen = false;
  for (let index = 0; index < activities.length; index++) {
    const source = activities[index];
    if (source.kind === "question" || source.kind === "artifact" || source.display === "hidden") continue;
    const toolStage = coachPlanStageForTool(source.toolName);
    let stage = source.planning?.stage ?? toolStage;
    if (
      toolStage === "feasibility" &&
      (source.status === "failed" ||
        (source.display === "hidden" && source.status === "waiting"))
    )
      stage = groups.at(-1)?.activity.planning?.stage ?? "direction";
    if (
      !stage &&
      source.kind === "skill" &&
      source.skillName === "plan-builder"
    )
      stage = "conditions";
    if (!stage && source.kind === "analysis") {
      const next = activities
        .slice(index + 1)
        .find((a) => a.kind === "tool" || a.kind === "analysis");
      const nextStage =
        next?.kind === "tool"
          ? coachPlanStageForTool(next.toolName)
          : undefined;
      stage = draftSeen
        ? "explanation"
        : nextStage === "feasibility"
          ? assessmentSeen
            ? "feasibility"
            : "direction"
          : (nextStage ??
            groups.at(-1)?.activity.planning?.stage ??
            "direction");
    }
    if (!stage) {
      groups.push({ activity: source, details: [] });
      continue;
    }
    assessmentSeen ||= toolStage === "feasibility";
    draftSeen ||= toolStage === "draft" && source.status === "completed";
    const previous = groups.at(-1);
    const planning = {
      ...(previous?.activity.planning?.stage === stage
        ? previous.activity.planning
        : {}),
      ...source.planning,
      stage,
    };
    const member = { ...source };
    if (previous?.activity.planning?.stage === stage) {
      previous.details.push(member);
      previous.activity = {
        ...previous.activity,
        planning,
        status: source.status,
        startedAt: [previous.activity.startedAt, source.startedAt]
          .filter(Boolean)
          .sort()[0],
        endedAt: [previous.activity.endedAt, source.endedAt]
          .filter(Boolean)
          .sort()
          .at(-1),
      };
    } else {
      groups.push({
        activity: {
          ...source,
          kind: "analysis",
          planning,
          labelKey: `planStages.${stage}`,
          toolName: undefined,
          publicSummary: undefined,
          display: undefined,
        },
        details: [member],
      });
    }
  }
  return groups.map((group, index) => {
    if (!group.activity.planning) return group;
    const last = index === groups.length - 1;
    const outcome = group.activity.planning.outcome;
    const later = groups.slice(index).flatMap((item) => item.details);
    const previewed = later.some(
      (a) =>
        coachPlanStageForTool(a.toolName) === "draft" &&
        a.status === "completed",
    );
    const assessed = later.some(
      (a) =>
        a.planning?.stage === "feasibility" && a.planning.outcome === "ready",
    );
    const scheduled = later.some(
      (a) => a.planning?.stage === "weekly" && a.planning.outcome === "ready",
    );
    const stage = group.activity.planning.stage;
    const verified =
      stage === "conditions"
        ? !last || runStatus === "completed"
        : stage === "explanation"
          ? runStatus === "completed"
          : stage === "draft"
            ? previewed
            : stage === "weekly"
              ? scheduled || previewed
              : assessed || scheduled || previewed;
    const lastTool = group.details.filter((a) => a.kind === "tool").at(-1);
    const rejected =
      lastTool?.status === "failed" ||
      (lastTool?.display === "hidden" && lastTool.status === "waiting");
    const hasUnrecoveredFailure =
      !verified &&
      (rejected ||
        (group.details.some((item) => item.status === "failed") &&
          group.details.at(-1)?.status === "failed"));
    let status: CoachActivity["status"] = verified
      ? "completed"
      : runStatus === "awaiting_input"
        ? "waiting"
        : group.activity.status;
    if (last && runStatus === "running") status = "running";
    else if (last && ["failed", "interrupted", "cancelled"].includes(runStatus))
      status = runStatus as CoachActivity["status"];
    else if (hasUnrecoveredFailure) status = "failed";
    if (
      !hasUnrecoveredFailure &&
      (outcome === "needs_input" || outcome === "needs_adjustment") &&
      !scheduled &&
      !previewed
    ) {
      // needs_input / needs_adjustment are completed business outcomes, not
      // execution failures; never turn them red on cancelled or completed runs.
      status =
        last && runStatus === "running"
          ? "running"
          : runStatus === "awaiting_input"
            ? "waiting"
            : last &&
                ["failed", "interrupted", "cancelled"].includes(runStatus)
              ? (runStatus as CoachActivity["status"])
              : group.activity.status === "failed"
                ? "failed"
                : "completed";
    } else if (
      last &&
      ["failed", "interrupted", "cancelled"].includes(runStatus)
    ) {
      status = runStatus as CoachActivity["status"];
    }
    return {
      ...group,
      activity: {
        ...group.activity,
        status,
        ...(status === "running" ? { endedAt: undefined } : {}),
      },
    };
  });
}
