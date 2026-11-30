import type { CoachPlanGeneration } from '@shared/coach-plan-generation';
import type { PlanScheduleCheckpoint } from './plan-schedule-state';
import type { AiToolContext } from './tool.types';

export function projectPlanGeneration(
  checkpoint: Pick<PlanScheduleCheckpoint, 'assessment' | 'binding' | 'accepted'>,
  calendarTimeZone = 'UTC',
): CoachPlanGeneration | undefined {
  const { assessment, binding, accepted } = checkpoint;
  if (assessment.status !== 'READY' || binding.assessmentId !== assessment.assessmentId) return;
  const valid = accepted?.assessmentId === assessment.assessmentId ? accepted : undefined;
  return {
    version: 1,
    assessmentId: assessment.assessmentId,
    startDate: binding.startDate,
    calendarTimeZone: binding.calendarTimeZone ?? binding.scheduleConstraints?.calendarTimeZone ?? valid?.draft.scheduleConstraints?.calendarTimeZone ?? calendarTimeZone,
    periodWeeks: assessment.constraints.periodWeeks,
    completedThroughWeek: valid?.completedThroughWeek ?? 0,
    draft: {
      title: assessment.goalSummary!,
      periodWeeks: assessment.constraints.periodWeeks,
      workouts: structuredClone(valid?.draft.workouts ?? []),
    },
  };
}

export async function publishPlanGeneration(ctx: AiToolContext) {
  const assessment = ctx.planSuitability?.latest;
  const binding = ctx.planScheduling?.binding;
  if (!assessment || !binding || !ctx.onPlanGeneration) return;
  const generation = projectPlanGeneration({ assessment, binding, accepted: ctx.planSuitability?.stagedPhases }, ctx.currentTurnCalendar?.timezone);
  if (generation) await ctx.onPlanGeneration(generation);
}
