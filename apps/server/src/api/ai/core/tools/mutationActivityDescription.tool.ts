import { CoachActionType, type Prisma } from '@prisma/client';
import {
  aiToolError,
  requireSignedInUser,
  type AiToolContext,
} from '../tool.types';
import { mutationToolFactory } from '../mutation-tool.factory';
import { CoachActionUndoError } from '../coach-action.service';
import { readyActivityWhere } from '@/utils/activity-ready-where';

const DESCRIPTION_MAX_LEN = 8000;

type Input = {
  hashId: string;
  /** 新的备注文案；传空字符串表示清空备注 */
  description: string;
};

type UiPayload = {
  hashId: string;
  activityId: number;
  description: string | null;
  activityName: string | null;
  sportType: string | null;
  unchanged: boolean;
};

function translateSummary(
  ctx: AiToolContext,
  key: string,
  args: Record<string, unknown>,
  fallback: string,
): string {
  const value = ctx.i18n?.t?.(key, { lang: ctx.lang, args });
  return typeof value === 'string' && value.trim() && value !== key
    ? value
    : fallback;
}

/**
 * 将单次室外/跑步机等活动的人类可读备注写入 Activity.description（LOW / 30s 内可撤销）。
 */
export const activityDescriptionMutationBundle = mutationToolFactory<
  Input,
  UiPayload
>({
  name: 'mutation_activity_description',
  aliases: ['activity.description_update'],
  description:
    "Update the user-visible notes/description text on one of the athlete's own activities (by hashId). Does not change metrics or sync data. Use when the user asks to add or edit notes on a specific workout.",
  searchHint: 'activity notes description memo',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['hashId', 'description'],
    properties: {
      hashId: {
        type: 'string',
        description: 'Activity hash id from earlier activity.* tool results',
      },
      description: {
        type: 'string',
        description: 'New notes text; use empty string to clear notes',
      },
    },
  },
  cost: 'low',
  type: CoachActionType.ACTIVITY_META_UPDATE,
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
    if (typeof input.description !== 'string') {
      return aiToolError('description must be a string', 'INVALID_INPUT');
    }
    if (input.description.length > DESCRIPTION_MAX_LEN) {
      return aiToolError(
        `description exceeds ${DESCRIPTION_MAX_LEN} characters`,
        'INVALID_INPUT',
      );
    }
    return { ok: true };
  },
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  async exec(ctx, input, _runtime, tx) {
    const userId = ctx.session!.user!.id;
    const hashId = String(input.hashId).trim();
    const newDescription =
      input.description.trim() === '' ? null : input.description.trim();

    const activity = await tx.activity.findFirst({
      where: readyActivityWhere({ hashId, userId }),
      select: {
        id: true,
        description: true,
        activityName: true,
        sportType: true,
        updatedAt: true,
      },
    });
    if (!activity) {
      throw new Error(
        ctx.i18n.t('common.error.activity_not_found_or_no_permission') ||
          'Activity not found',
      );
    }

    const previousDescription = activity.description ?? null;
    const same = previousDescription === newDescription;

    let writtenUpdatedAt: string | null =
      activity.updatedAt instanceof Date
        ? activity.updatedAt.toISOString()
        : null;
    if (!same) {
      const updated = await tx.activity.update({
        where: { id: activity.id },
        data: { description: newDescription },
        select: { updatedAt: true },
      });
      writtenUpdatedAt =
        updated?.updatedAt instanceof Date
          ? updated.updatedAt.toISOString()
          : null;
    }

    const title =
      String(activity.activityName ?? '').trim() || hashId.slice(0, 8);

    const summary = same
      ? translateSummary(
          ctx,
          'common.aiCoach.mutation.activityDescription.unchanged',
          { title },
          `Notes unchanged for "${title}".`,
        )
      : newDescription === null
        ? translateSummary(
            ctx,
            'common.aiCoach.mutation.activityDescription.cleared',
            { title },
            `Cleared notes on "${title}".`,
          )
        : translateSummary(
            ctx,
            'common.aiCoach.mutation.activityDescription.updated',
            { title },
            `Updated notes on "${title}".`,
          );

    return {
      forwardData: {
        hashId,
        previousDescription,
        newDescription,
      } as Prisma.InputJsonValue,
      reverseData: {
        activityId: activity.id,
        previousDescription,
        writtenDescription: newDescription,
        ...(writtenUpdatedAt ? { writtenUpdatedAt } : {}),
      } as Prisma.InputJsonValue,
      undoable: !same,
      summary,
      payloadForUi: {
        hashId,
        activityId: activity.id,
        description: newDescription,
        activityName: activity.activityName ?? null,
        sportType: activity.sportType ? String(activity.sportType) : null,
        unchanged: same,
      },
    };
  },
  async undo({ prisma, userId, reverseData }) {
    const d = reverseData as {
      activityId: number;
      previousDescription: string | null;
      writtenDescription?: string | null;
      writtenUpdatedAt?: string | null;
    };
    const where: Prisma.ActivityWhereInput = {
      id: d.activityId,
      userId,
      ...(d.writtenDescription !== undefined
        ? { description: d.writtenDescription }
        : {}),
      ...(d.writtenUpdatedAt
        ? { updatedAt: new Date(d.writtenUpdatedAt) }
        : {}),
    };
    const updated = await prisma.activity.updateMany({
      where,
      data: { description: d.previousDescription },
    });
    if (updated.count === 1) return;
    const existing = await prisma.activity.findFirst({
      where: { id: d.activityId, userId },
      select: { id: true },
    });
    if (!existing) return;
    throw new CoachActionUndoError(
      'CONFLICT',
      'Activity notes changed after this Coach action; refusing stale undo',
    );
  },
});

export const activityDescriptionMutationTool =
  activityDescriptionMutationBundle.tool;
