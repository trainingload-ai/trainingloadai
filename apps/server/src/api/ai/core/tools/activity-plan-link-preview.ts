import { resolveActivityCalendarDayStr } from '@/api/plan/plan-link-calendar.util';
import type { AiToolContext } from '../tool.types';

/** Both confirmation cards use the same activity-local day as the calendar. */
export async function activityPlanLinkPreview(
  ctx: AiToolContext,
  hashId: string,
) {
  const activity = await ctx.planQuery.findActivityForLinkProposal(
    ctx.session.user.id,
    hashId,
  );
  if (!activity) {
    throw new Error(
      ctx.i18n.t('common.error.activity_not_found_or_no_permission') ||
        'Activity not found',
    );
  }
  const activityDate = activity.startTime
    ? resolveActivityCalendarDayStr(
        activity.startTime,
        activity.timezone,
        null,
        ctx.currentTurnCalendar?.timezone,
      )
    : null;
  return {
    activityName: activity.activityName ?? null,
    activityDate,
    activeLinks: activity.planWorkoutLinks,
    sportType: activity.sportType ?? null,
  };
}
