import { coachPlanStageForTool } from '@shared/coach-plan-timeline';
import type { CoachPlanProgress } from '@shared/ai-coach-run-contract';
import type { AiToolContext } from './tool.types';
import { planScheduleProgress } from './plan-schedule-state';

export function coachPlanModelProgress(
  ctx: AiToolContext,
  args: {
    assessmentAttempted: boolean;
    delivered: boolean;
    adjusting?: boolean;
  },
): CoachPlanProgress | undefined {
  if (ctx.activeSkillName !== 'plan-builder') return;
  if (args.delivered) return { stage: 'explanation' };
  if (ctx.planScheduling?.needsReassessment) return { stage: 'reassessment' };
  const progress = planScheduleProgress(ctx);
  if (progress?.complete) return { stage: 'draft' };
  if (progress)
    return {
      stage: 'weekly',
      currentWeek: progress.completedThroughWeek + 1,
      totalWeeks: progress.periodWeeks,
    };
  if (args.adjusting) return { stage: 'direction', adjusting: true };
  if (args.assessmentAttempted)
    return { stage: 'feasibility', adjusting: false };
  return { stage: 'direction' };
}

export function coachPlanToolProgress(
  ctx: AiToolContext,
  toolName: string,
  completed = false,
): CoachPlanProgress | undefined {
  if (ctx.activeSkillName !== 'plan-builder') return;
  const stage = coachPlanStageForTool(toolName);
  if (!stage) return;
  const assessment = ctx.planSuitability?.latest;
  const schedule = planScheduleProgress(ctx);
  return {
    stage,
    ...(stage === 'feasibility' ? { adjusting: false } : {}),
    ...(stage === 'weekly' && schedule
      ? {
          currentWeek:
            Math.min(
              schedule.periodWeeks,
              schedule.completedThroughWeek + (schedule.complete ? 0 : 1),
            ) || 1,
          totalWeeks: schedule.periodWeeks,
        }
      : {}),
    ...(stage === 'weekly' && completed && schedule
      ? {
          outcome: schedule.complete
            ? ('ready' as const)
            : ('needs_adjustment' as const),
        }
      : {}),
    ...(stage === 'feasibility' && completed && assessment
      ? {
          outcome:
            assessment.status.toLowerCase() as CoachPlanProgress['outcome'],
        }
      : {}),
  };
}
