import type { CoachPlanDraftData } from '@shared/ai-coach-schema';
import type { AiToolContext } from './tool.types';

type DeliveryStep = {
  toolResults?: Array<{ toolName?: string; output?: unknown }>;
};
// Legacy replay-only delivery kinds kept strictly for historical session replay
// and bound task compatibility tests (not registered in active chat tools).
const deliveryKinds: Record<string, string> = {
  present_coach_plan_draft: 'coach_plan_draft',
  present_plan_workout_adjustment_draft: 'plan_workout_adjustment_draft',
  coach_decision_draft: 'coach_decision_draft',
  coach_decision_apply: 'coach_decision_apply',
  plan_pending_addition_undo: 'pending_course_addition_undone',
};

export function requiresCoachExplanation(result: {
  toolName?: string;
  output?: unknown;
}): boolean {
  if (
    ['plan_calendar_edit', 'plan.calendar_edit'].includes(result.toolName ?? '')
  ) {
    const draft = result.output as {
      stage?: string;
      requestedAction?: string;
      error?: unknown;
    } | null;
    return (
      !draft?.error && draft?.requestedAction !== 'READ' &&
      (draft?.requestedAction === 'UNDO' ||
        draft?.requestedAction === 'CANCEL_DRAFT_ITEM' ||
        ['EDITING', 'ARRANGING', 'CHECKING', 'READY', 'NEEDS_ATTENTION', 'APPLIED'].includes(draft?.stage ?? ''))
    );
  }
  // Historical draft deliveries still need an athlete-facing explanation.
  if (result.toolName === 'present_independent_workout_draft') {
    const output = result.output as { draftId?: unknown; error?: unknown } | null;
    return typeof output?.draftId === 'string' && Boolean(output.draftId) && !output.error;
  }
  const kind = deliveryKinds[result.toolName ?? ''];
  const output = result.output as { kind?: unknown; error?: unknown } | null;
  if (output?.kind === 'pending_entity_proposal' && !output.error) {
    return true;
  }
  return Boolean(kind && output?.kind === kind && !output.error);
}

function isUnfinishedCalendarResult(result: { toolName?: string; output?: unknown }): boolean {
  const output = result.output as { stage?: string; requestedAction?: string } | null;
  return ['plan_calendar_edit', 'plan.calendar_edit'].includes(result.toolName ?? '') &&
    output?.requestedAction !== 'UNDO' &&
    output?.requestedAction !== 'CANCEL_DRAFT_ITEM' &&
    ['EDITING', 'ARRANGING', 'CHECKING'].includes(output?.stage ?? '');
}

export function needsCoachDeliverySummary(steps: DeliveryStep[]): boolean {
  return steps.at(-1)?.toolResults?.some((result) =>
    requiresCoachExplanation(result) && !isUnfinishedCalendarResult(result)) ?? false;
}

/** Continue editing normally; reserve a truthful progress reply at the budget limit. */
export function needsCalendarProgressReply(steps: DeliveryStep[]): boolean {
  return steps.at(-1)?.toolResults?.some((result) =>
    requiresCoachExplanation(result) && isUnfinishedCalendarResult(result)) ?? false;
}

/** Reserve at most one extra step to explain a draft or progress boundary. */
export function coachStepBudgetReached(
  steps: DeliveryStep[],
  maxSteps: number,
): boolean {
  return (
    steps.length >= maxSteps &&
    !(
      steps.length === maxSteps &&
      (needsCoachDeliverySummary(steps) ||
        needsCalendarProgressReply(steps))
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
  const action = (draft as { requestedAction?: string }).requestedAction;
  const undone = action === 'UNDO' || action === 'CANCEL_DRAFT_ITEM';
  const inProgress = ['EDITING', 'ARRANGING', 'CHECKING'].includes(draft.stage);
  if (!undone && !inProgress && !['READY', 'NEEDS_ATTENTION', 'APPLIED'].includes(draft.stage)) return '';
  return ctx.i18n.t(
    undone
      ? 'common.coachRuntime.calendarEditUndoFallback'
      : inProgress
        ? 'common.coachRuntime.calendarEditInProgressFallback'
        : draft.stage === 'APPLIED'
      ? 'common.coachRuntime.calendarEditAppliedFallback'
      : draft.stage === 'READY'
        ? 'common.coachRuntime.calendarEditReadyFallback'
        : 'common.coachRuntime.calendarEditAttentionFallback',
    { lang: ctx.lang, args: { count: draft.edits.length } },
  );
}

export function describeDeliveredPendingAdditionUndo(
  ctx: Pick<AiToolContext, 'i18n' | 'lang'>,
  output: unknown,
): string {
  const result = output as { kind?: string; state?: string } | null;
  return result?.kind === 'pending_course_addition_undone' && result.state === 'DISCARDED'
    ? ctx.i18n.t('common.coachRuntime.pendingCourseAdditionUndoneFallback', { lang: ctx.lang })
    : '';
}

export const COACH_DELIVERY_SUMMARY_INSTRUCTION = `
Final delivery phase: the successful course change or proposal is already available to the user in the confirmation bar below. Do not call any tools, create another artifact, or save/apply anything.
Write a concise coaching explanation in the user's language grounded exclusively in the confirmed brief, evidence already returned, and the actual successful tool output (use projectedScheduleSummary for exact dates, weekdays, and counts).
For course changes, state only what actually changed in this turn, why it answers the latest request, and any material load/recovery/conflict impact. Do not repeat full prescriptions, dump raw DSL, or repeat identical closing boilerplate (such as confirmation-bar mechanics, unchanged full-week tables, or device-sync notes) already stated earlier in the same conversation.
For an EDITING, ARRANGING or CHECKING result, explain that progress is retained but validation is incomplete; never say it is ready or applied, and do not prompt the user to click confirm yet.
For a pending_course_addition_undone result, say that the selected never-published addition was cancelled (not a deletion from the published schedule).
For a CANCEL_DRAFT_ITEM or UNDO result, explain that only the selected pending changes were withdrawn, the published schedule is unchanged, and whether any edits remain pending. Never call an empty/discarded draft ready for confirmation.
For a READY calendar working draft, keep the confirmation cue natural and brief (never instruct the athlete to reply with a text confirmation phrase); mention the in-app calendar and one-way watch/platform sync only when asked or on the first schedule creation in a conversation (never claim reverse pull or cross-platform relay). If dated conflicts exist, state exact conflict dates/reasons factually and note that confirming opens the conflict dialog or they can pick another date. For an APPLIED result, confirm completion without asking for another click. For NEEDS_ATTENTION, explain the specific blockers and offer a concrete fix without asking to click a disabled confirm button.
`;
