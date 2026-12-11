import { CoachActionType, type Prisma } from '@prisma/client';
import { aiToolError, requireSignedInUser } from '../tool.types';
import { mutationToolFactory } from '../mutation-tool.factory';
import {
  captureActivityPlanLinkSnapshot,
  restoreActivityPlanLinkSnapshot,
} from '@/api/plan/persistence/activity-plan-link-undo.store';

type Input = {
  hashId: string;
  /** PlanWorkout.id (cuid) */
  workoutId: string;
};

type UiPayload = {
  hashId: string;
  workoutId: string;
  planId: string;
  linkedPlanWorkout: {
    planId: string;
    workoutId: string;
    name: string | null;
    sportType: string | null;
    source: string;
  };
};

/**
 * Link an activity to a plan workout as the PRIMARY match (Tier-2: direct write + 30s reversible undo).
 */
export const activityPlanLinkMutationBundle = mutationToolFactory<
  Input,
  UiPayload
>({
  name: 'mutation_activity_plan_link',
  aliases: ['activity.link_plan_workout'],
  description:
    'Link the athlete\'s activity (hashId) to one plan workout as the PRIMARY match (reversible within 30s via the receipt card Undo button). Replaces any prior link from that activity and any existing PRIMARY link on the target workout. Requires an ACTIVE plan owned by the user; COMPLETED/CANCELLED plans are rejected. Call only after the user clearly asks to attach this activity to a planned session; prefer plan.schedule_view / plan.day_view to resolve workoutId.',
  searchHint: 'link activity plan workout attach scheduled session match bind',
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
    },
  },
  cost: 'medium',
  type: CoachActionType.ACTIVITY_LINK,
  riskTier: 'low',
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
  async exec(ctx, input, runtime, tx) {
    const userId = ctx.session!.user!.id;
    const hashId = String(input.hashId).trim();
    const workoutId = String(input.workoutId).trim();

    const reverseSnapshot = await captureActivityPlanLinkSnapshot(tx, {
      userId,
      hashId,
      targetWorkoutId: workoutId,
    });

    const result = await ctx.planService.replaceActivityPlanLinkByHash(
      userId,
      hashId,
      { workoutId },
      {
        source: 'ai',
        action: 'activity_plan_link',
        toolCallId: runtime.messageId ?? null,
      },
      undefined,
      { tx },
    );

    const lp = result.linkedPlanWorkout;
    const title = String(lp.name ?? '').trim() || workoutId.slice(0, 8);

    return {
      forwardData: {
        hashId,
        workoutId,
        planId: lp.planId,
      } as Prisma.InputJsonValue,
      reverseData: (reverseSnapshot ?? {}) as unknown as Prisma.InputJsonValue,
      summary: `Linked activity to plan workout "${title}".`,
      payloadForUi: {
        hashId,
        workoutId,
        planId: lp.planId,
        linkedPlanWorkout: lp,
      },
    };
  },
  async undo({ prisma, userId, reverseData }) {
    await restoreActivityPlanLinkSnapshot({ prisma, userId, reverseData });
  },
});

export const activityPlanLinkMutationTool = activityPlanLinkMutationBundle.tool;
