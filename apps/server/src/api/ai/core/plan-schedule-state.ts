import {
  isCalendarDate,
  type ScheduleConstraints,
} from '@shared/plan-calendar';
import { parseCoachPlanDraftData } from '@shared/ai-coach-schema';
import { validPlanWeekTargets } from '@shared/plan-quality';
import { asRecord } from './ai-common.util';
import type { AiToolContext } from './tool.types';
import { validPendingWeek } from './plan-week-state';

type Suitability = NonNullable<AiToolContext['planSuitability']>;

/** Match an explicit continuation, never a new brief or a changed goal. */
export function isPlanScheduleRetryPrompt(prompt: string): boolean {
  const text = prompt.normalize('NFKC').trim().replace(/[。.!！?？]+$/u, '').trim();
  return /^(?:(?:生成失败了?|失败了?)[,，\s]*)?(?:请)?(?:重试|继续(?:生成)?|接着(?:生成)?|重新尝试)(?:一下)?$/u.test(text) ||
    /^(?:please\s+)?(?:retry|try again|continue generating(?: the plan)?|resume(?: the plan)?)$/i.test(text) ||
    /^(?:réessayer|réessaie|riprova|reintentar|inténtalo de nuevo|erneut versuchen|tente novamente|再試行|もう一度|다시 시도)$/iu.test(text);
}

/** Private execution state; only summaries are returned to the conversational model. */
export type PlanScheduleCheckpoint = {
  version: 1;
  evidenceRevision?: string;
  assessment: NonNullable<Suitability['latest']>;
  binding: {
    assessmentId: string;
    startDate: string;
    calendarTimeZone?: string;
    scheduleConstraints?: ScheduleConstraints;
  };
  accepted?: Suitability['stagedPhases'];
  pendingWeek?: import('./plan-week-state').PlanWeekPending;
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
  currentFacts?: unknown;
  initialEvidence?: Awaited<ReturnType<typeof import('./plan-schedule-evidence').readPlanScheduleEvidence>>['facts'];
  prepareEvidence?: () => Promise<void>;
  needsReassessment?: boolean;
  generationFailedThisTurn?: boolean;
  resuming?: boolean;
  readCache?: Map<string, unknown>;
  readEvidence?: (
    sports: readonly string[],
  ) => Promise<{ revision: string; facts: unknown }>;
  originalStartDate?: string;
  originalScheduleConstraints?: ScheduleConstraints;
  binding?: PlanScheduleCheckpoint['binding'];
  pendingWeek?: PlanScheduleCheckpoint['pendingWeek'];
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
    pendingWeek: state.pendingWeek,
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
  if (!state?.readEvidence || !state.evidenceRevision) return true;
  const current = await state.readEvidence(ctx.planSuitability?.latest?.constraints.requiredSports ?? []);
  if (current.revision === state.evidenceRevision) return true;
  if (ctx.planGenerationFirst && asRecord(asRecord(current.facts)?.athlete)?.status !== 'DISABLED') {
    state.evidenceRevision = current.revision;
    state.currentFacts = current.facts;
    return true;
  }
  return false;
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
  if (value.pendingWeek !== undefined && !validPendingWeek(value.pendingWeek, assessment.assessmentId,
    Number(asRecord(value.accepted)?.completedThroughWeek ?? 0), Number(constraints.periodWeeks), binding.startDate)) return undefined;
  return value as unknown as PlanScheduleCheckpoint;
}
