import { isDeepStrictEqual } from 'node:util';
import {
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
    'Generate and validate weeks from the latest READY assessment. The weekly planner produces all intents and prescriptions in one batch. The server validates and checkpoints courses deterministically; repairs send only failed courses. Retries retain the original date, accepted weeks, completed courses and failed candidates. Review actual summaries and explained GUIDANCE-volume variances before presenting the draft.',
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
