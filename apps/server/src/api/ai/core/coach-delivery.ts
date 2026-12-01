import type { CoachPlanDraftData } from '@shared/ai-coach-schema';
import type { AiToolContext } from './tool.types';

type DeliveryStep = {
  toolResults?: Array<{ toolName?: string; output?: unknown }>;
};
const draftKinds: Record<string, string> = {
  present_coach_plan_draft: 'coach_plan_draft',
  present_plan_workout_adjustment_draft: 'plan_workout_adjustment_draft',
  coach_decision_draft: 'coach_decision_draft',
};

export function isCoachDraftDelivery(result: {
  toolName?: string;
  output?: unknown;
}): boolean {
  if (
    ['plan_calendar_edit', 'plan.calendar_edit'].includes(result.toolName ?? '')
  ) {
    const draft = result.output as {
      stage?: string;
      requestedAction?: string;
    } | null;
    return (
      draft?.requestedAction !== 'READ' &&
      ['READY', 'NEEDS_ATTENTION', 'APPLIED'].includes(draft?.stage ?? '')
    );
  }
  const kind = draftKinds[result.toolName ?? ''];
  const output = result.output as { kind?: unknown; error?: unknown } | null;
  return Boolean(kind && output?.kind === kind && !output.error);
}

export function needsCoachDeliverySummary(steps: DeliveryStep[]): boolean {
  return steps.at(-1)?.toolResults?.some(isCoachDraftDelivery) ?? false;
}

export function needsPlanConflictReply(steps: DeliveryStep[]): boolean {
  return (
    steps.at(-1)?.toolResults?.some((result) => {
      const output = result.output as {
        kind?: unknown;
        needsReassessment?: unknown;
      } | null;
      return (
        result.toolName === 'plan_build_schedule' &&
        output?.kind === 'plan_schedule_needs_decision' &&
        !output.needsReassessment
      );
    }) ?? false
  );
}

export function needsPlanGenerationFailureReply(
  steps: DeliveryStep[],
): boolean {
  return (
    steps.at(-1)?.toolResults?.some((result) => {
      const output = result.output as {
        code?: unknown;
        retryable?: unknown;
      } | null;
      return (
        result.toolName === 'plan_build_schedule' &&
        output?.code === 'PLAN_WEEK_GENERATION_FAILED' &&
        output.retryable === false
      );
    }) ?? false
  );
}

/** Reserve at most one extra step to explain a draft, conflict or stopped generation. */
export function coachStepBudgetReached(
  steps: DeliveryStep[],
  maxSteps: number,
): boolean {
  return (
    steps.length >= maxSteps &&
    !(
      steps.length === maxSteps &&
      (needsCoachDeliverySummary(steps) ||
        needsPlanConflictReply(steps) ||
        needsPlanGenerationFailureReply(steps))
    )
  );
}

export function describeDeliveredFixedPlan(
  ctx: Pick<AiToolContext, 'i18n' | 'lang'>,
  draft: CoachPlanDraftData,
): string {
  if (
    draft.planningMode === 'ROLLING' ||
    !Number.isInteger(draft.periodWeeks) ||
    draft.periodWeeks < 1 ||
    !draft.workouts?.length
  ) {
    return '';
  }
  return ctx.i18n.t('common.coachRuntime.planDraftSummaryFallback', {
    lang: ctx.lang,
    args: { weeks: draft.periodWeeks, sessions: draft.workouts.length },
  });
}

export function describeDeliveredCalendarDraft(
  ctx: Pick<AiToolContext, 'i18n' | 'lang'>,
  draft: import('@shared/plan-calendar-draft').CalendarWorkingDraft,
): string {
  if (!['READY', 'NEEDS_ATTENTION', 'APPLIED'].includes(draft.stage)) return '';
  return ctx.i18n.t(
    draft.stage === 'APPLIED'
      ? 'common.coachRuntime.calendarEditAppliedFallback'
      : draft.stage === 'READY'
        ? 'common.coachRuntime.calendarEditReadyFallback'
        : 'common.coachRuntime.calendarEditAttentionFallback',
    { lang: ctx.lang, args: { count: draft.edits.length } },
  );
}

export const COACH_DELIVERY_SUMMARY_INSTRUCTION = `
Final delivery phase: the draft has already been rendered to the user. Do not call any tools, create another artifact, or save/apply anything.
Write a concise coaching explanation in the user's language after the card. Ground it exclusively in the confirmed brief, evidence already returned, and the actual successful tool output (including description, schedule and qualityReport).
Explain why this specific structure fits the athlete's goal and current context, the key frequency/intensity/progression/recovery choices actually present, and any material uncertainty or quality warning. Do not invent evidence, medical claims, guaranteed outcomes, or design choices absent from the draft. Do not restate the whole calendar or expose internal reasoning/tool diagnostics.
For a calendar working draft, say that changes are retained in the draft and the published schedule is unchanged until the athlete confirms in conversation or with the calendar button. For an APPLIED calendar result, state that the changes are already applied; do not describe it as pending or ask for another click. If its stage is NEEDS_ATTENTION, explain the specific issues and affected weeks/courses; do not call it ready or waiting for confirmation. For other plan proposals, clearly say it is a draft/proposal, not saved, activated or applied. For a READY calendar draft, ask the athlete to confirm in this conversation or with the calendar button; for APPLIED, acknowledge completion without another action. For other proposals, end with the matching Save/Apply control or what the athlete can revise. Use a few short paragraphs or bullets, not a generic 'done' acknowledgement. A plan card's description does not replace this final response.
`;

export const COACH_PLAN_CONFLICT_REPLY_INSTRUCTION = `
The weekly planner stopped on a conflict and retained accepted progress. This step only delivers that result to the athlete; do not schedule more weeks, reassess, or change the plan.
Explain the specific conflict and the completed/next week in the athlete's language. Distinguish athlete constraints from a contradiction in your own course design. Do not ask the athlete to resolve technical validation or representation rules.
If a genuinely new athlete fact or preference is required, use ask_user_question to present the concrete question and coherent alternatives. Otherwise explain that generation could not finish and progress is retained for repair; do not claim the plan is complete, saved, or waiting for confirmation. Never end without visible content.
`;

export const COACH_PLAN_GENERATION_FAILURE_REPLY_INSTRUCTION = `
The same week failed again after a retry. This final step only explains the failure; do not call tools, schedule more weeks, reassess, or ask the athlete to solve technical validation.
Explain the specific failure and the completed/next week in the athlete's language, using the returned reason and accepted summaries. Say that accepted progress is retained and can be resumed later. Do not invent a conflict between athlete requirements or claim that the plan is complete, saved, or started. Never end without visible content.
`;
