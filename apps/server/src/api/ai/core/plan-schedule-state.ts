import {
  isCalendarDate,
  type ScheduleConstraints,
} from '@shared/plan-calendar';
import { parseCoachPlanDraftData } from '@shared/ai-coach-schema';
import { validPlanWeekTargets } from '@shared/plan-quality';
import { asRecord } from './ai-common.util';
import type { AiToolContext } from './tool.types';

type Suitability = NonNullable<AiToolContext['planSuitability']>;

/** Private execution state; only summaries are returned to the conversational model. */
export type PlanScheduleCheckpoint = {
  version: 1;
  evidenceRevision?: string;
  assessment: NonNullable<Suitability['latest']>;
  binding: {
    assessmentId: string;
    startDate: string;
    scheduleConstraints?: ScheduleConstraints;
  };
  accepted?: Suitability['stagedPhases'];
  calendarBound?: boolean;
  decisionRequired?: { weekIndex: number; reason: string };
  needsReassessment?: boolean;
};

export type PlanScheduleState = {
  build?: (
    ctx: AiToolContext,
    input: import('./tools/planBuildSchedule.tool').PlanScheduleInput,
  ) => Promise<unknown>;
  evidenceRevision?: string;
  needsReassessment?: boolean;
  readEvidence?: (
    sports: readonly string[],
  ) => Promise<{ revision: string; facts: unknown }>;
  originalStartDate?: string;
  originalScheduleConstraints?: ScheduleConstraints;
  binding?: PlanScheduleCheckpoint['binding'];
  failure?: {
    status: 'FAILED' | 'NEEDS_DECISION';
    weekIndex: number;
    reason: string;
  };
  save?: (checkpoint: PlanScheduleCheckpoint) => Promise<void>;
};

export function planScheduleProgress(ctx: AiToolContext) {
  const assessment = ctx.planSuitability?.latest;
  if (
    !ctx.planScheduling ||
    ctx.planWeekTask ||
    ctx.planQuestionReview ||
    ctx.activeSkillName !== 'plan-builder' ||
    assessment?.status !== 'READY' ||
    assessment.skillName !== 'plan-builder'
  )
    return undefined;
  const accepted = ctx.planSuitability?.stagedPhases;
  const completedThroughWeek =
    accepted?.assessmentId === assessment.assessmentId
      ? accepted.completedThroughWeek
      : 0;
  return {
    assessmentId: assessment.assessmentId,
    periodWeeks: assessment.constraints.periodWeeks,
    completedThroughWeek,
    complete: completedThroughWeek === assessment.constraints.periodWeeks,
    blocked: ctx.planScheduling.failure?.status === 'NEEDS_DECISION',
  };
}

export async function checkpointPlanSchedule(ctx: AiToolContext) {
  const state = ctx.planScheduling;
  const assessment = ctx.planSuitability?.latest;
  const binding =
    state?.binding ??
    (state?.originalStartDate && assessment
      ? {
          assessmentId: assessment.assessmentId,
          startDate: state.originalStartDate,
          scheduleConstraints: state.originalScheduleConstraints,
        }
      : undefined);
  if (
    !state ||
    !binding ||
    !assessment ||
    assessment.skillName !== 'plan-builder' ||
    binding.assessmentId !== assessment.assessmentId
  )
    return;
  ctx.signal.throwIfAborted();
  await state.save?.({
    version: 1,
    evidenceRevision: state.evidenceRevision,
    assessment,
    binding,
    calendarBound: Boolean(state.binding),
    accepted: ctx.planSuitability?.stagedPhases,
    needsReassessment: state.needsReassessment,
    ...(state.failure?.status === 'NEEDS_DECISION'
      ? {
          decisionRequired: {
            weekIndex: state.failure.weekIndex,
            reason: state.failure.reason,
          },
        }
      : {}),
  });
}

export async function planScheduleEvidenceIsCurrent(ctx: AiToolContext) {
  const state = ctx.planScheduling;
  return (
    !state?.readEvidence ||
    !state.evidenceRevision ||
    (
      await state.readEvidence(
        ctx.planSuitability?.latest?.constraints.requiredSports ?? [],
      )
    ).revision === state.evidenceRevision
  );
}

export function readPlanScheduleCheckpoint(
  raw: unknown,
): PlanScheduleCheckpoint | undefined {
  const value = asRecord(raw);
  const assessment = asRecord(value?.assessment);
  const binding = asRecord(value?.binding);
  const constraints = asRecord(assessment?.constraints);
  if (
    value?.version !== 1 ||
    !['READY', 'NEEDS_INPUT', 'NEEDS_ADJUSTMENT'].includes(
      String(assessment?.status),
    ) ||
    assessment.skillName !== 'plan-builder' ||
    typeof assessment.assessmentId !== 'string' ||
    binding?.assessmentId !== assessment.assessmentId ||
    typeof binding.startDate !== 'string' ||
    !isCalendarDate(binding.startDate) ||
    !constraints ||
    (assessment.status === 'READY' &&
      !validPlanWeekTargets(
        assessment.weekTargets,
        Number(constraints.periodWeeks),
      ))
  )
    return undefined;
  if (value.accepted !== undefined) {
    const accepted = asRecord(value.accepted);
    const parsed = parseCoachPlanDraftData(accepted?.draft, {
      allowEmptyWorkouts: true,
    });
    if (
      assessment.status !== 'READY' ||
      !accepted ||
      accepted.assessmentId !== assessment.assessmentId ||
      !parsed.ok ||
      !Number.isInteger(accepted.completedThroughWeek) ||
      Number(accepted.completedThroughWeek) < 1 ||
      Number(accepted.completedThroughWeek) > Number(constraints.periodWeeks) ||
      parsed.data.qualityContract?.startDate !== binding.startDate
    )
      return undefined;
  }
  return value as unknown as PlanScheduleCheckpoint;
}
