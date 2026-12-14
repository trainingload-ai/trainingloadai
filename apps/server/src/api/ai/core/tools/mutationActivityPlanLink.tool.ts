import { activityPlanLinkPreview } from './activity-plan-link-preview';
import { CoachActionType, PlanWorkoutActivityLinkSource } from '@prisma/client';
import type { CoachPendingEntityProposal } from '@shared/coach-pending-proposal';
import { restoreActivityPlanLinkSnapshot } from '@/api/plan/persistence/activity-plan-link-undo.store';
import type { CoachActionUndoHandler } from '../coach-action.service';
import {
  aiToolError,
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';

type Input = {
  hashId: string;
  /** PlanWorkout.id (cuid) */
  workoutId: string;
  rationale?: string;
};

export type ActivityPlanLinkProposalOutput = {
  kind: 'pending_entity_proposal';
  status: 'PENDING_UI_CONFIRMATION';
  category: 'activities';
  proposal: CoachPendingEntityProposal;
  instruction: string;
};

/**
 * Legacy undo handler retained for historical Tier-2 ACTIVITY_LINK receipts
 * created before activity-plan link/unlink converged into the confirmation bar.
 */
export const activityPlanLinkLegacyUndoBundle: {
  type: CoachActionType;
  undoHandler: CoachActionUndoHandler;
} = {
  type: CoachActionType.ACTIVITY_LINK,
  undoHandler: async ({ prisma, userId, reverseData }) => {
    await restoreActivityPlanLinkSnapshot({ prisma, userId, reverseData });
  },
};

/**
 * Tier-1 pre-commit proposal tool for linking an activity to a planned workout.
 * Validates ownership, plan state, and link locks without writing to the database —
 * stages a pending proposal in the "Activities" group of the confirmation bar.
 */
export const activityPlanLinkMutationTool: AiToolDef<
  Input,
  ActivityPlanLinkProposalOutput
> = buildAiTool({
  name: 'mutation_activity_plan_link',
  aliases: ['activity.link_plan_workout', 'activity.propose_plan_link'],
  kind: 'draft',
  isReadOnly: false,
  isConcurrencySafe: false,
  description:
    'Propose linking the athlete\'s activity (hashId) to one planned workout as the PRIMARY match. NEVER modifies the database directly — validates ownership/plan status and stages a pending proposal in the "Activities" group of the bottom confirmation bar. Replaces any prior link from that activity and any existing PRIMARY link on the target workout ONLY after the athlete clicks "Confirm changes". Prefer plan.schedule_view / plan.day_view to resolve workoutId.',
  searchHint: 'link activity plan workout attach scheduled session match bind propose',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['hashId', 'workoutId'],
    properties: {
      hashId: {
        type: 'string',
        description: 'Activity hash id',
      },
      workoutId: {
        type: 'string',
        description: 'Target PlanWorkout id (from plan tools)',
      },
      rationale: {
        type: 'string',
        maxLength: 500,
      },
    },
  },
  cost: 'medium',
  isEnabled: async (ctx) =>
    hasSignedInUser(ctx) && Boolean(ctx.pendingProposals),
  validateInput: async (ctx, input) => {
    const hashId = String(input?.hashId ?? '').trim();
    const workoutId = String(input?.workoutId ?? '').trim();
    if (!hashId) {
      return aiToolError(
        ctx.i18n.t('common.error.missing_activity_id') ||
          'Missing activity hash id',
        'INVALID_INPUT',
      );
    }
    if (!workoutId) {
      return aiToolError('workoutId is required', 'INVALID_INPUT');
    }
    return { ok: true };
  },
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  execute: async (ctx, input) => {
    const userId = ctx.session.user.id;
    const hashId = String(input.hashId).trim();
    const workoutId = String(input.workoutId).trim();

    const [activity, workout] = await Promise.all([
      activityPlanLinkPreview(ctx, hashId),
      ctx.planQuery.findWorkoutForLinkProposal(userId, workoutId),
    ]);
    const { activityName, activityDate, activeLinks } = activity;
    if (!workout) throw new Error('Workout not found');
    const workoutStatus =
      (workout as { status?: string | null }).status ?? null;
    if (workoutStatus === 'MOVED') {
      throw new Error(
        'Cannot link activity to a moved workout; choose the active rescheduled workout instead',
      );
    }
    if (
      activeLinks.some(
        (item) =>
          item.source === PlanWorkoutActivityLinkSource.AUTO &&
          item.planWorkoutId !== workoutId,
      )
    ) {
      throw new Error('Activity is locked to its recorded workout');
    }
    if (activeLinks.some((item) => item.planWorkoutId === workoutId)) {
      throw new Error('Activity is already linked to this workout');
    }

    const targetLinks =
      (
        workout as {
          links?: Array<{
            source?: string;
            activity?: { hashId?: string | null; activityName?: string | null } | null;
          }>;
        }
      ).links ?? [];
    const conflictingTargetLink = targetLinks.find(
      (item) => item.activity?.hashId && item.activity.hashId !== hashId,
    );
    if (
      conflictingTargetLink?.source === PlanWorkoutActivityLinkSource.AUTO
    ) {
      throw new Error('Target workout is locked to its recorded activity');
    }

    // Check staged pending proposals so two different activities cannot both target
    // the same workout silently.
    if (typeof ctx.pendingProposals?.listPending === 'function') {
      const pending = await ctx.pendingProposals.listPending(userId);
      const competing = pending.find(
        (item) =>
          item.state === 'PROPOSED' &&
          item.payload.kind === 'activity_plan_link' &&
          item.payload.workoutId === workoutId &&
          item.payload.hashId !== hashId,
      );
      if (competing && competing.payload.kind === 'activity_plan_link') {
        const competingLabel =
          competing.payload.activityName?.trim() || competing.payload.hashId;
        throw new Error(
          `Target workout already has a pending link proposal from another activity (${competingLabel}). Withdraw that proposal first or pick a different workout.`,
        );
      }
    }

    const sportType = activity.sportType ?? workout.sportType ?? null;
    const planId = workout.planId ?? null;
    const workoutName = workout.name ?? null;
    const workoutDate =
      workout.scheduledDate?.toISOString().slice(0, 10) ?? null;
    const workoutRevision =
      typeof (workout as { revision?: unknown }).revision === 'number'
        ? (workout as { revision: number }).revision
        : null;
    const previousWorkoutId = activeLinks[0]?.planWorkoutId ?? null;
    const previousWorkoutName = activeLinks[0]?.planWorkout?.name ?? null;
    const replacedActivityHashId =
      conflictingTargetLink?.activity?.hashId ?? null;
    const replacedActivityName =
      conflictingTargetLink?.activity?.activityName?.trim() ||
      (replacedActivityHashId ? replacedActivityHashId : null);

    const actLabel = activityName?.trim() || hashId.slice(0, 8);
    const wkLabel = workoutName?.trim() || workoutId.slice(0, 8);
    const dateSuffix = workoutDate ? ` (${workoutDate})` : '';
    const replaceSuffix = replacedActivityName
      ? ` (replaces ${replacedActivityName})`
      : '';
    const summary = `Link ${actLabel} → ${wkLabel}${dateSuffix}${replaceSuffix}`;

    const proposal = await ctx.pendingProposals!.createProposal({
      userId,
      category: 'activities',
      summary,
      rationale: input.rationale ?? null,
      dedupeKey: `activity-plan-link:${hashId}`,
      payload: {
        kind: 'activity_plan_link',
        hashId,
        workoutId,
        planId,
        activityName,
        activityDate,
        sportType,
        workoutName,
        workoutDate,
        previousWorkoutId,
        previousWorkoutName,
        replacedActivityHashId,
        replacedActivityName,
        expectedWorkoutRevision: workoutRevision,
        expectedWorkoutStatus: workoutStatus,
        expectedWorkoutDate: workoutDate,
      },
    });

    return {
      kind: 'pending_entity_proposal',
      status: 'PENDING_UI_CONFIRMATION',
      category: 'activities',
      proposal,
      instruction:
        'Activity-to-workout link is staged in the confirmation bar under Activities. Nothing has been changed yet. State which activity and planned workout will be linked and guide the athlete to click "Confirm changes" in the confirmation bar below.',
    };
  },
});

export const activityPlanLinkMutationBundle = activityPlanLinkLegacyUndoBundle;
