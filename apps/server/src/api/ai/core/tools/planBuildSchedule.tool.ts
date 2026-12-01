import { isDeepStrictEqual } from 'node:util';
import {
  addCalendarDays,
  isCalendarDate,
  parseScheduleConstraints,
  scheduleConstraintsSchema,
} from '@shared/plan-calendar';
import { planScheduleProgress } from '../plan-schedule-state';
import { aiToolError, buildAiTool, requireSignedInUser } from '../tool.types';

export type PlanScheduleInput = {
  assessmentId: string;
  startDate?: string;
  scheduleConstraints?: unknown;
};

export const planBuildScheduleTool = buildAiTool<PlanScheduleInput, unknown>({
  name: 'plan.build_schedule',
  description:
    'Generate and validate every week of the latest READY assessment in order. First call: assessmentId, the agreed startDate and any date-effective scheduleConstraints, which must span the calendar through the last day of the final week; omit effectiveUntil unless the athlete set an end date. After a retryable failure, call again with only the same assessmentId; accepted weeks, date and constraints are kept and generation resumes at the first unaccepted week. When retryable=false, stop calling tools and explain the failure with retained progress. Returns plan_schedule_ready with actual course summaries, plan_schedule_needs_decision with a specific conflict, or an error.',
  applicableSkills: ['plan-builder'],
  requiresActiveSkill: true,
  kind: 'draft',
  isReadOnly: true,
  isConcurrencySafe: false,
  cost: 'high',
  executesModelTask: true,
  maxResultChars: 24_000,
  checkPermissions: requireSignedInUser,
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['assessmentId'],
    properties: {
      assessmentId: { type: 'string', minLength: 1 },
      startDate: {
        type: 'string',
        description:
          'Agreed YYYY-MM-DD for day 1 of the original plan. Required on the first call; omit on retries to inherit it.',
      },
      scheduleConstraints: scheduleConstraintsSchema,
    },
  },
  validateInput: (ctx, input) => {
    const progress = planScheduleProgress(ctx);
    if (!progress || progress.assessmentId !== input.assessmentId)
      return aiToolError(
        progress ? `Continue the existing READY assessment ${progress.assessmentId} at week ${progress.completedThroughWeek + 1}. Retry plan_build_schedule with that assessmentId; do not reassess or reset accepted weeks.` : 'Use the current READY plan-builder assessment with all weekly targets.',
        'PLAN_SUITABILITY_REQUIRED',
      );
    if (!ctx.planSuitability?.latest?.weekTargets?.length)
      return aiToolError(
        'Assess every weekly target before generating the schedule.',
        'PLAN_SUITABILITY_WEEK_TARGETS_INVALID',
      );
    const original = ctx.planScheduling?.originalStartDate;
    const startDate = input.startDate ?? original;
    if (
      !startDate ||
      !isCalendarDate(startDate) ||
      (original && startDate !== original)
    )
      return aiToolError(
        original
          ? `Keep the original startDate ${original}; omit startDate on retries.`
          : 'Supply the agreed calendar startDate.',
        'PLAN_PHASE_DATE_INVALID',
      );
    const binding = ctx.planScheduling?.binding;
    const { fixedTrainingWeekdays, periodWeeks } =
      ctx.planSuitability.latest.constraints;
    if (
      fixedTrainingWeekdays &&
      binding?.assessmentId !== input.assessmentId &&
      input.scheduleConstraints !== undefined
    ) {
      // Delivery requires the weekday rule to span the whole calendar. Checked before the
      // constraints are bound, while the Coach can still correct them; afterwards no weekly
      // task could repair the window and every week would fail on it.
      let supplied: ReturnType<typeof parseScheduleConstraints>;
      try {
        supplied = parseScheduleConstraints(input.scheduleConstraints);
      } catch {
        supplied = undefined;
      }
      const lastPlanDate = addCalendarDays(startDate, periodWeeks * 7 - 1);
      if (
        supplied &&
        (supplied.effectiveFrom > startDate ||
          (supplied.effectiveUntil && supplied.effectiveUntil < lastPlanDate))
      )
        return aiToolError(
          `scheduleConstraints must cover every plan date: ${periodWeeks} weeks from ${startDate} run through ${lastPlanDate}, which can be later than the event date. Set effectiveFrom to ${startDate} or earlier and effectiveUntil to ${lastPlanDate} or later, or omit effectiveUntil, then call again with the same assessmentId and startDate.`,
          'PLAN_PHASE_CONSTRAINTS_WINDOW_INVALID',
        );
    }
    if (
      binding?.assessmentId === input.assessmentId &&
      input.scheduleConstraints !== undefined &&
      !isDeepStrictEqual(
        parseScheduleConstraints(input.scheduleConstraints),
        binding.scheduleConstraints,
      )
    )
      return aiToolError(
        'Retain the accepted calendar constraints. Reassess if the athlete changed the schedule.',
        'PLAN_PHASE_CONSTRAINTS_ALREADY_SET',
      );
    return { ok: true };
  },
  execute: async (ctx, input) => {
    if (!ctx.planScheduling?.build)
      return {
        error: 'The internal weekly planner is unavailable for this task.',
        code: 'PLAN_WEEK_PLANNER_UNAVAILABLE',
        stage: 'execute',
      };
    return ctx.planScheduling.build(ctx, input);
  },
});
