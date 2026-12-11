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
  rationale?: string;
};

export type ActivityPlanUnlinkProposalOutput = {
  kind: 'pending_entity_proposal';
  status: 'PENDING_UI_CONFIRMATION';
  category: 'activities';
  proposal: CoachPendingEntityProposal;
  instruction: string;
};

/**
 * Legacy undo handler retained for historical Tier-2 ACTIVITY_UNLINK receipts
 * created before activity-plan link/unlink converged into the confirmation bar.
 */
export const activityPlanUnlinkLegacyUndoBundle: {
  type: CoachActionType;
  undoHandler: CoachActionUndoHandler;
} = {
  type: CoachActionType.ACTIVITY_UNLINK,
  undoHandler: async ({ prisma, userId, reverseData }) => {
    await restoreActivityPlanLinkSnapshot({ prisma, userId, reverseData });
  },
};

/**
 * Tier-1 pre-commit proposal tool for unlinking an activity from its planned workout(s).
 * Validates ownership and link locks without writing to the database — stages a pending
 * proposal in the "Activities" group of the confirmation bar.
 */
export const activityPlanUnlinkMutationTool: AiToolDef<
  Input,
  ActivityPlanUnlinkProposalOutput
> = buildAiTool({
  name: 'mutation_activity_plan_unlink',
  aliases: ['activity.unlink_plan', 'activity.propose_plan_unlink'],
  kind: 'draft',
  isReadOnly: false,
  isConcurrencySafe: false,
  description:
    'Propose removing active plan-workout links for this activity (hashId). NEVER modifies the database directly — validates ownership/link locks and stages a pending proposal in the "Activities" group of the bottom confirmation bar. Detaches the activity from the planned workout ONLY after the athlete clicks "Confirm changes".',
  searchHint: 'unlink activity plan detach scheduled unbind propose',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['hashId'],
    properties: {
      hashId: { type: 'string', description: 'Activity hash id' },
      rationale: { type: 'string', maxLength: 500 },
    },
  },
  cost: 'medium',
  isEnabled: async (ctx) =>
    hasSignedInUser(ctx) && Boolean(ctx.pendingProposals),
  validateInput: async (ctx, input) => {
    const hashId = String(input?.hashId ?? '').trim();
    if (!hashId) {
      return aiToolError(
        ctx.i18n.t('common.error.missing_activity_id') ||
          'Missing activity hash id',
        'INVALID_INPUT',
      );
    }
    return { ok: true };
  },
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  execute: async (ctx, input) => {
    const userId = ctx.session.user.id;
    const hashId = String(input.hashId).trim();

    let activityName: string | null = null;
    let activityDate: string | null = null;
    let sportType: string | null = null;
    let linkedWorkouts: Array<{
      planId?: string | null;
      workoutId: string;
      workoutName?: string | null;
      workoutDate?: string | null;
    }> = [];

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

      if (ctx.prisma.planWorkoutActivityLink?.findMany) {
        const activeLinks = await ctx.prisma.planWorkoutActivityLink.findMany({
          where: { activityId: activity.id, unlinkedAt: null },
          select: {
            planId: true,
            planWorkoutId: true,
            source: true,
            planWorkout: { select: { name: true, scheduledDate: true } },
          },
        });
        if (
          activeLinks.some(
            (link) => link.source === PlanWorkoutActivityLinkSource.AUTO,
          )
        ) {
          throw new Error('Activity is locked to its recorded workout');
        }
        if (activeLinks.length === 0) {
          throw new Error('Activity is not linked to any planned workout');
        }
        linkedWorkouts = activeLinks.map((link) => ({
          planId: link.planId ?? null,
          workoutId: link.planWorkoutId,
          workoutName: link.planWorkout?.name ?? null,
          workoutDate: link.planWorkout?.scheduledDate
            ? new Date(link.planWorkout.scheduledDate)
                .toISOString()
                .slice(0, 10)
            : null,
        }));
      }
    }

    const actLabel = activityName?.trim() || hashId.slice(0, 8);
    const firstWk = linkedWorkouts[0];
    const wkLabel = firstWk?.workoutName?.trim()
      ? ` ↔ ${firstWk.workoutName.trim()}`
      : '';
    const summary = `Unlink ${actLabel}${wkLabel}`;

    const proposal = await ctx.pendingProposals!.createProposal({
      userId,
      category: 'activities',
      summary,
      rationale: input.rationale ?? null,
      dedupeKey: `activity-plan-link:${hashId}`,
      payload: {
        kind: 'activity_plan_unlink',
        hashId,
        activityName,
        activityDate,
        sportType,
        linkedWorkouts,
      },
    });

    return {
      kind: 'pending_entity_proposal',
      status: 'PENDING_UI_CONFIRMATION',
      category: 'activities',
      proposal,
      instruction:
        'Activity-to-workout unlink is staged in the confirmation bar under Activities. Nothing has been changed yet. State which activity link will be removed and guide the athlete to click "Confirm changes" in the confirmation bar below.',
    };
  },
});

export const activityPlanUnlinkMutationBundle =
  activityPlanUnlinkLegacyUndoBundle;
