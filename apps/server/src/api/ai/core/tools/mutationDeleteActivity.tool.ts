import type { CoachPendingEntityProposal } from '@shared/coach-pending-proposal';
import { readyActivityWhere } from '@/utils/activity-ready-where';
import {
  activityLocalTimingInZone,
  resolveActivityCalendarDayStr,
} from '@/api/plan/plan-link-calendar.util';
import { normalizeIanaTimezone } from '@/timezone/athlete-timezone';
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

export type ActivityProposeDeleteOutput = {
  kind: 'pending_entity_proposal';
  status: 'PENDING_UI_CONFIRMATION';
  category: 'activities';
  proposal: CoachPendingEntityProposal;
  instruction: string;
};

/**
 * Tier-1 pre-commit proposal tool for irreversible activity deletion.
 * Globally reachable; never deletes directly — enters the "Activities" group
 * of the UI confirmation bar and executes only when the athlete clicks confirm.
 */
export const activityProposeDeleteTool: AiToolDef<
  Input,
  ActivityProposeDeleteOutput
> = buildAiTool({
  name: 'activity.propose_delete',
  aliases: [
    'activity.propose_mutation',
    'mutation_activity_delete',
    'activity.delete_hard',
  ],
  kind: 'draft',
  isReadOnly: false,
  isConcurrencySafe: false,
  description:
    'Propose permanently deleting one activity by hashId for the signed-in athlete. NEVER deletes directly — stages a pending deletion proposal in the "Activities" group of the UI confirmation bar (including activity name, date, and distance) and executes ONLY when the athlete clicks "Confirm changes". This action is irreversible once confirmed.',
  searchHint: 'propose delete activity remove workout record irreversible',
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
    let sportType: string | null = null;
    let activityDate: string | null = null;
    let activityTime: string | null = null;
    let activityTimezone: string | null = null;
    let distanceMeters: number | null = null;
    let durationSeconds: number | null = null;

    if (ctx.prisma?.activity?.findFirst) {
      try {
        const row = await ctx.prisma.activity.findFirst({
          where: readyActivityWhere({ hashId, userId }),
          select: {
            activityName: true,
            sportType: true,
            startTime: true,
            timezone: true,
            distance: true,
            timerTime: true,
            elapsedTime: true,
          },
        });
        if (!row) {
          throw new Error(
            ctx.i18n.t('common.error.activity_not_found_or_no_permission') ||
              'Activity not found',
          );
        }
        activityName = row.activityName ?? null;
        sportType = row.sportType ? String(row.sportType) : null;
        const resolvedTz =
          normalizeIanaTimezone(row.timezone) ??
          normalizeIanaTimezone(ctx.currentTurnCalendar?.timezone) ??
          'UTC';
        activityTimezone = resolvedTz;
        if (row.startTime) {
          const timing = activityLocalTimingInZone(row.startTime, resolvedTz);
          activityDate =
            timing?.localDate ??
            resolveActivityCalendarDayStr(
              row.startTime,
              row.timezone,
              null,
              ctx.currentTurnCalendar?.timezone,
            );
          activityTime = timing?.localTime ?? null;
        }
        distanceMeters =
          typeof row.distance === 'number' && Number.isFinite(row.distance)
            ? row.distance
            : null;
        durationSeconds =
          typeof row.timerTime === 'number' && Number.isFinite(row.timerTime)
            ? row.timerTime
            : typeof row.elapsedTime === 'number' &&
                Number.isFinite(row.elapsedTime)
              ? row.elapsedTime
              : null;
      } catch (err) {
        if (err instanceof Error && /not found|permission/i.test(err.message)) {
          throw err;
        }
      }
    }

    const kmText =
      distanceMeters != null && distanceMeters > 0
        ? ` ${(distanceMeters / 1000).toFixed(1)} km`
        : '';
    const durText =
      !kmText && durationSeconds != null && durationSeconds > 0
        ? ` ${Math.max(1, Math.round(durationSeconds / 60))} min`
        : '';
    const title = activityName?.trim() || sportType || hashId.slice(0, 8);
    const whenText = activityDate
      ? `${activityDate}${activityTime ? ` ${activityTime}` : ''} `
      : '';
    const summary = `Delete ${whenText}${title}${kmText}${durText}`;

    const proposal = await ctx.pendingProposals!.createProposal({
      userId,
      category: 'activities',
      summary,
      rationale: input.rationale ?? null,
      dedupeKey: `activity-delete:${hashId}`,
      payload: {
        kind: 'activity_delete',
        hashId,
        activityName,
        sportType,
        activityDate,
        activityTime,
        timezone: activityTimezone,
        distanceMeters,
        durationSeconds,
      },
    });

    return {
      kind: 'pending_entity_proposal',
      status: 'PENDING_UI_CONFIRMATION',
      category: 'activities',
      proposal,
      instruction:
        'Activity deletion is staged in the confirmation bar under Activities. Nothing has been deleted yet. Clearly state which activity will be permanently removed and guide the athlete to click "Confirm changes" in the confirmation bar below.',
    };
  },
});

export const activityDeleteMutationTool = activityProposeDeleteTool;
