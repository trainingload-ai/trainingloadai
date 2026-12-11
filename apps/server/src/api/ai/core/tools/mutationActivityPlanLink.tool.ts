import { CoachActionType, PlanWorkoutActivityLinkSource } from '@prisma/client';
import type { CoachPendingEntityProposal } from '@shared/coach-pending-proposal';
import { readyActivityWhere } from '@/utils/activity-ready-where';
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

    let activityName: string | null = null;
    let activityDate: string | null = null;
    let sportType: string | null = null;
    let workoutName: string | null = null;
    let workoutDate: string | null = null;
    let planId: string | null = null;
    let previousWorkoutId: string | null = null;
    let previousWorkoutName: string | null = null;

    if (ctx.prisma?.activity?.findFirst) {
      const activity = await ctx.prisma.activity.findFirst({
        where: readyActivityWhere({ hashId, userId }),
        select: {
          id: true,
          activityName: true,
          sportType: true,
          startTime: true,
        },
      });
      if (!activity) {
        throw new Error(
          ctx.i18n.t('common.error.activity_not_found_or_no_permission') ||
            'Activity not found',
        );
      }
      activityName = activity.activityName ?? null;
      sportType = activity.sportType ? String(activity.sportType) : null;
      activityDate = activity.startTime
        ? new Date(activity.startTime).toISOString().slice(0, 10)
        : null;

      if (ctx.prisma.planWorkout?.findUnique) {
        const targetWorkout = await ctx.prisma.planWorkout.findUnique({
          where: { id: workoutId },
          select: {
            id: true,
            userId: true,
            planId: true,
            name: true,
            sportType: true,
            scheduledDate: true,
            plan: { select: { status: true } },
          },
        });
        if (
          !targetWorkout ||
          targetWorkout.userId !== userId ||
          targetWorkout.plan?.status === 'COMPLETED' ||
          targetWorkout.plan?.status === 'CANCELLED'
        ) {
          throw new Error('Workout not found');
        }
        planId = targetWorkout.planId ?? null;
        workoutName = targetWorkout.name ?? null;
        workoutDate = targetWorkout.scheduledDate
          ? new Date(targetWorkout.scheduledDate).toISOString().slice(0, 10)
          : null;
        if (!sportType && targetWorkout.sportType) {
          sportType = String(targetWorkout.sportType);
        }
      }

      if (ctx.prisma.planWorkoutActivityLink?.findMany) {
        const activeLinks = await ctx.prisma.planWorkoutActivityLink.findMany({
          where: { activityId: activity.id, unlinkedAt: null },
          select: {
            planWorkoutId: true,
            source: true,
            planWorkout: { select: { name: true } },
          },
        });
        const lockedAuto = activeLinks.find(
          (link) =>
            link.source === PlanWorkoutActivityLinkSource.AUTO &&
            link.planWorkoutId !== workoutId,
        );
        if (lockedAuto) {
          throw new Error('Activity is locked to its recorded workout');
        }
        const alreadyLinkedSame = activeLinks.find(
          (link) => link.planWorkoutId === workoutId,
        );
        if (alreadyLinkedSame) {
          throw new Error('Activity is already linked to this workout');
        }
        const existingOther = activeLinks.find(
          (link) => link.planWorkoutId !== workoutId,
        );
        if (existingOther) {
          previousWorkoutId = existingOther.planWorkoutId;
          previousWorkoutName = existingOther.planWorkout?.name ?? null;
        }
      }
    }

    const actLabel = activityName?.trim() || hashId.slice(0, 8);
    const wkLabel = workoutName?.trim() || workoutId.slice(0, 8);
    const dateSuffix = workoutDate ? ` (${workoutDate})` : '';
    const summary = `Link ${actLabel} → ${wkLabel}${dateSuffix}`;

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
