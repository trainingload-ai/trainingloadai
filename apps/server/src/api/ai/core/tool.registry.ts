import { planCalendarEditTool } from './tools/planCalendarEdit.tool';
import { pmcProjectionTool } from './tools/pmcProjection.tool';
import {
  fitnessMethodsTool,
  fitnessEvidenceTool,
  fitnessCalculateTool,
  fitnessApplyTool,
  fitnessTrackTool,
} from './tools/fitnessAssessment.tools';
import type { ActiveCoachSkill } from './skill.types';
import {
  isAiToolEnabled,
  matchesAiToolSkill,
  toolMatchesName,
  type AiToolContext,
  type AiToolDef,
} from './tool.types';
import { activityByHashIdTool } from './tools/activityByHashId.tool';
import { activitySeriesTool } from './tools/activitySeries.tool';
import { pmcRangeTool } from './tools/pmcRange.tool';
import { zonesProfileTool } from './tools/zonesProfile.tool';
import { zoneRangesProfileTool } from './tools/zoneRangesProfile.tool';
import { workoutIntensityStrategyTool } from './tools/workoutIntensityStrategy.tool';
import { compareBlocksTool } from './tools/compareBlocks.tool';
import { healthSummaryTool } from './tools/healthSummary.tool';
import { trainingReadinessTool } from './tools/trainingReadiness.tool';
import { docsSearchTool } from './tools/docsSearch.tool';
import { docsGetTool } from './tools/docsGet.tool';
import { activitySearchTool } from './tools/activitySearch.tool';
import { skillActivateTool } from './tools/skillActivate.tool';
import { metricHistoryTool } from './tools/metricHistory.tool';
import { metricForecastTool } from './tools/metricForecast.tool';
import { currentTimeTool } from './tools/currentTime.tool';
import { metricCurrentTool } from './tools/metricCurrent.tool';
import { metricCompareTool } from './tools/metricCompare.tool';
import { trainingWeekSummaryTool } from './tools/trainingWeekSummary.tool';
import { strengthSummaryTool } from './tools/strengthSummary.tool';
import { trainingBaselineTool } from './tools/trainingBaseline.tool';
import { trainingPlanContextTool } from './tools/trainingPlanContext.tool';
import { bestsSummaryTool } from './tools/bestsSummary.tool';
import { profileCurrentTool } from './tools/profileCurrent.tool';
import { athleteStateAnswerTool } from './tools/athleteStateAnswer.tool';
import { askUserQuestionTool } from './tools/askUserQuestion.tool';
import { presentCoachPlanDraftTool } from './tools/presentCoachPlanDraft.tool';
import { planStagePhaseTool } from './tools/planStagePhase.tool';
import { planBuildScheduleTool } from './tools/planBuildSchedule.tool';
import { planActiveTool } from './tools/planActive.tool';
import { planByIdTool } from './tools/planById.tool';
import { planRecentTool } from './tools/planRecent.tool';
import { planDayViewTool } from './tools/planDayView.tool';
import { planScheduleViewTool } from './tools/planScheduleView.tool';
import { planExecutionContextTool } from './tools/planExecutionContext.tool';
import { activityDayViewTool } from './tools/activityDayView.tool';
import { activityDescriptionMutationTool } from './tools/mutationActivityDescription.tool';
import { activitySessionRpeMutationTool } from './tools/mutationActivitySessionRpe.tool';
import { activityPlanLinkMutationTool } from './tools/mutationActivityPlanLink.tool';
import { activityPlanUnlinkMutationTool } from './tools/mutationActivityPlanUnlink.tool';
import { activityProposeDeleteTool } from './tools/mutationDeleteActivity.tool';
import { metricProposeMutationTool } from './tools/mutationUserFitnessMetric.tool';
import { userBodyWeightMutationTool } from './tools/mutationUserBodyWeight.tool';
import { coachDecisionDraftTool } from './tools/coachDecisionDraft.tool';
import { coachDecisionApplyTool } from './tools/coachDecisionApply.tool';
import { competitionEventsListTool } from './tools/competitionEventsList.tool';
import { competitionImpactResolveTool } from './tools/competitionImpactResolve.tool';
import { competitionProposeMutationTool } from './tools/mutationCompetitionEvent.tool';
import { calendarDayMarkersListTool } from './tools/calendarDayMarkersList.tool';
import { calendarDayMarkersProposeUpdateTool } from './tools/calendarDayMarkersProposeUpdate.tool';
import { memoryProposeUpdateTool } from './tools/memoryProposeUpdate.tool';
import { integrationStatusTool } from './tools/integrationStatus.tool';
import { trainingDataCoverageTool } from './tools/trainingDataCoverage.tool';
import { coachTaskSubmitResultTool } from './tools/coachTaskSubmitResult.tool';
import { trainingAggregateTool } from './tools/trainingAggregate.tool';
import { presentTrainingVisualizationTool } from './tools/presentTrainingVisualization.tool';
import { presentCoachHealthTool } from './tools/presentCoachHealth.tool';
import { planProposalPreviewTool } from './tools/planProposalPreview.tool';
import { planSuitabilityAssessTool } from './tools/planSuitabilityAssess.tool';
import { webSearchTool } from './tools/webSearch.tool';
import { webFetchTool } from './tools/webFetch.tool';

/**
 * AI Coach 可用工具清单注册表
 *
 * 说明：
 * - 这里返回的是“可暴露给模型调用的工具集合”
 * - 默认以只读查询为主；写操作须包在 mutationToolFactory 内并落入 CoachAction 审计链（见 mutation_*）
 */
export function sortToolsBySkillPreference(
  tools: AiToolDef[],
  activeSkill?: ActiveCoachSkill | null,
) {
  if (!activeSkill?.suggestedTools?.length) return tools;

  const preferred = activeSkill.suggestedTools;
  const scoreOf = (tool: AiToolDef) => {
    const index = preferred.findIndex((name) => toolMatchesName(tool, name));
    return index === -1 ? Number.MAX_SAFE_INTEGER : index;
  };

  return [...tools].sort((a, b) => {
    const scoreDelta = scoreOf(a) - scoreOf(b);
    if (scoreDelta !== 0) return scoreDelta;
    return a.name.localeCompare(b.name);
  });
}

const CORE_ALWAYS_ON_TOOL_NAMES = [
  'skill_activate',
  'ask_user_question',
  'fitness.methods',
  'web.search',
  'web.fetch',
  'coach_task_submit_result',
  // Globally accessible single-plan schedule read/edit, Day Markers & Tier-1/Tier-2 mutation tools.
  'plan.active',
  'plan.schedule_view',
  'plan.day_view',
  'plan.calendar_edit',
  'calendar.day_markers.list',
  'calendar.day_markers.propose_update',
  'metric.propose_mutation',
  'competition.propose_mutation',
  'activity.propose_delete',
  'memory.propose_update',
  'mutation_user_body_weight',
  'mutation_activity_description',
  'mutation_activity_session_rpe',
];

const BRANCH_ALWAYS_ON_TOOL_NAMES = [
  'coach_decision_draft',
  'coach_decision_apply',
  'review.explain',
];

export function scopeToolsByActiveSkill(
  tools: AiToolDef[],
  activeSkill?: ActiveCoachSkill | null,
): AiToolDef[] {
  const available = tools.filter(
    (tool) =>
      !tool.requiresActiveSkill || matchesAiToolSkill(tool, activeSkill?.name),
  );
  if (!activeSkill) return available;

  const suggestedTools = activeSkill.suggestedTools ?? [];
  const alwaysOnNames = [
    ...CORE_ALWAYS_ON_TOOL_NAMES,
    ...BRANCH_ALWAYS_ON_TOOL_NAMES,
  ];

  const scoped = available.filter((tool) => {
    if (alwaysOnNames.some((name) => toolMatchesName(tool, name))) {
      return true;
    }

    if (!matchesAiToolSkill(tool, activeSkill.name)) return false;

    if (tool.applicableSkills?.length) return true;

    return suggestedTools.some((name) => toolMatchesName(tool, name));
  });

  return scoped.length > 0 ? scoped : available;
}

/** Static catalog: inspecting names must not execute permission checks or tools. */
export const COACH_TOOL_DEFINITIONS: readonly AiToolDef[] = [
  coachTaskSubmitResultTool,
  athleteStateAnswerTool,
  askUserQuestionTool,
  fitnessMethodsTool,
  fitnessEvidenceTool,
  fitnessCalculateTool,
  fitnessApplyTool,
  fitnessTrackTool,
  presentCoachPlanDraftTool,
  planStagePhaseTool,
  planBuildScheduleTool,
  planSuitabilityAssessTool,
  coachDecisionDraftTool,
  coachDecisionApplyTool,
  planProposalPreviewTool,
  planCalendarEditTool,
  planActiveTool,
  planByIdTool,
  planRecentTool,
  planDayViewTool,
  planScheduleViewTool,
  planExecutionContextTool,
  competitionEventsListTool,
  competitionImpactResolveTool,
  competitionProposeMutationTool,
  calendarDayMarkersListTool,
  calendarDayMarkersProposeUpdateTool,
  memoryProposeUpdateTool,
  skillActivateTool,
  activityByHashIdTool,
  activitySeriesTool,
  trainingAggregateTool,
  presentTrainingVisualizationTool,
  presentCoachHealthTool,
  pmcRangeTool,
  pmcProjectionTool,
  zonesProfileTool,
  zoneRangesProfileTool,
  workoutIntensityStrategyTool,
  compareBlocksTool,
  trainingReadinessTool,
  healthSummaryTool,
  docsSearchTool,
  docsGetTool,
  activitySearchTool,
  activityDayViewTool,
  metricHistoryTool,
  metricForecastTool,
  metricCurrentTool,
  metricCompareTool,
  currentTimeTool,
  trainingBaselineTool,
  trainingPlanContextTool,
  trainingWeekSummaryTool,
  strengthSummaryTool,
  bestsSummaryTool,
  profileCurrentTool,
  integrationStatusTool,
  trainingDataCoverageTool,
  webSearchTool,
  webFetchTool,
  activityDescriptionMutationTool,
  activitySessionRpeMutationTool,
  activityPlanLinkMutationTool,
  activityPlanUnlinkMutationTool,
  activityProposeDeleteTool,
  metricProposeMutationTool,
  userBodyWeightMutationTool,
  // Course writes use the confirmed shared calendar draft. Historical proposal
  // decisions remain available for replay and bound server tasks.
];

export async function getCoachTools(args: {
  ctx: AiToolContext;
  activeSkill?: ActiveCoachSkill | null;
  /** 为 false 时返回全部 enabled 工具，由 runtime 按步 scope（支持 skill.activate 后换工具集） */
  scopeBySkill?: boolean;
  /**
   * Server-owned tasks have a fixed capability envelope. Filter the static
   * catalog before evaluating enablement so an anonymous or restricted task
   * never probes unrelated user-bound capabilities.
   */
  candidateToolNames?: readonly string[];
}): Promise<AiToolDef[]> {
  // Keep historical planner capabilities for bound tasks, never as a second
  // course-writing workflow beside the current shared calendar draft.
  const currentPlanChat =
    Boolean(args.ctx.calendarDrafts) &&
    !args.ctx.calendarScheduleOnly &&
    !args.ctx.planQuestionReview &&
    !args.ctx.planScheduling?.originalStartDate &&
    !args.ctx.planSuitability?.latest &&
    !args.ctx.backgroundTask &&
    !args.ctx.planWeekTask;
  const historicalPlanTools = new Set([
    'plan.proposal_preview',
    'plan.suitability_assess',
    'plan.stage_phase',
    'plan.build_schedule',
    'present_coach_plan_draft',
    'coach_decision_draft',
  ]);
  const enabled: AiToolDef[] = [];
  const candidates = args.candidateToolNames
    ? new Set(args.candidateToolNames)
    : null;
  for (const tool of COACH_TOOL_DEFINITIONS) {
    if (candidates && !candidates.has(tool.name)) continue;
    if (currentPlanChat && historicalPlanTools.has(tool.name)) continue;
    if (args.ctx.branchId && tool.kind === 'mutation') continue;
    if (await isAiToolEnabled(tool, args.ctx)) enabled.push(tool);
  }

  const scoped =
    args.scopeBySkill === false
      ? enabled
      : scopeToolsByActiveSkill(enabled, args.activeSkill);

  return sortToolsBySkillPreference(scoped, args.activeSkill);
}
