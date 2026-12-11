import { CoachActionType, type Prisma } from '@prisma/client';
import { aiToolError, requireSignedInUser } from '../tool.types';
import { mutationToolFactory } from '../mutation-tool.factory';
import {
  captureActivityPlanLinkSnapshot,
  restoreActivityPlanLinkSnapshot,
} from '@/api/plan/persistence/activity-plan-link-undo.store';

type Input = { hashId: string };

type UiPayload = { hashId: string };

/**
 * Remove active plan-workout links for an activity (Tier-2: direct write + 30s reversible undo).
 */
export const activityPlanUnlinkMutationBundle = mutationToolFactory<
  Input,
  UiPayload
>({
  name: 'mutation_activity_plan_unlink',
  aliases: ['activity.unlink_plan'],
  description:
    'Remove all active plan-workout links for this activity (hashId) (reversible within 30s via the receipt card Undo button). Use when the user explicitly wants to detach the workout from the calendar plan.',
  searchHint: 'unlink activity plan detach scheduled unbind',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['hashId'],
    properties: {
      hashId: { type: 'string', description: 'Activity hash id' },
    },
  },
  cost: 'medium',
  type: CoachActionType.ACTIVITY_UNLINK,
  riskTier: 'low',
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
  async exec(ctx, input, _runtime, tx) {
    const userId = ctx.session!.user!.id;
    const hashId = String(input.hashId).trim();

    const reverseSnapshot = await captureActivityPlanLinkSnapshot(tx, {
      userId,
      hashId,
    });

    await ctx.planService.removeActivityPlanLinkByHash(userId, hashId, { tx });

    return {
      forwardData: { hashId } as Prisma.InputJsonValue,
      reverseData: (reverseSnapshot ?? {}) as unknown as Prisma.InputJsonValue,
      summary: 'Removed plan links from this activity.',
      payloadForUi: { hashId },
    };
  },
  async undo({ prisma, userId, reverseData }) {
    await restoreActivityPlanLinkSnapshot({ prisma, userId, reverseData });
  },
});

export const activityPlanUnlinkMutationTool =
  activityPlanUnlinkMutationBundle.tool;
