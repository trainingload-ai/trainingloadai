import {
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import type { ActivityStreakSummary } from '../calendar-facts.util';
import {
  formatActivityTemporalFactsFromRow,
  weekdayFromYmd,
  type ActivityTemporalRow,
} from '@/timezone/activity-temporal.util';

type Input = { limit?: number; sportType?: string; presentCard?: boolean };

type Output = {
  kind: 'activity_recent';
  summary?: ActivityStreakSummary;
  items: Array<{
    hashId: string;
    activityName?: string;
    displayTitle?: string;
    sportType: string;
    sportDefinitionCode?: string;
    mapThumbnailUrl?: string;
    startTime?: string;
    timezone?: string;
    activityDate?: string;
    localDate?: string;
    dayOfWeek?: string;
    localTime?: string;
    localDateTime?: string;
    localTimeOfDay?: string;
    relativeDay?: string;
    durationMin?: number;
    distanceKm?: number;
    avgHr?: number;
    avgPower?: number;
    load?: number;
    loadSource?: string;
    tss?: number;
    trimp?: number;
    vo2max?: number;
  }>;
};

export const recentActivitiesTool: AiToolDef<Input, Output> = buildAiTool({
  name: 'activity.recent',
  description: 'Fetch recent activities summaries for the signed-in user.',
  cost: 'low',
  searchHint: 'recent workouts summary',
  isEnabled: async (ctx) => hasSignedInUser(ctx),
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      limit: { type: 'number', description: 'Max items (default 10, max 20)' },
      sportType: { type: 'string', description: 'Optional sport type filter' },
      presentCard: {
        type: 'boolean',
        description:
          'Set true ONLY when the athlete explicitly asks to browse recent activities as a card. Omit or set false for silent background lookups.',
      },
    },
  },
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  summarizeForModel: ({ ctx, output }) => {
    const athleteTz = ctx?.currentTurnCalendar?.timezone ?? 'UTC';
    const anchorDate = ctx?.currentTurnCalendar?.date ?? null;
    return {
      kind: output.kind,
      ...(output.summary ? { summary: output.summary } : {}),
      items: output.items.map((item) => {
        const { startTime, tss: legacyTss, ...rest } = item;
        const resolvedLoad = rest.load !== undefined ? rest.load : legacyTss;
        const resolvedLoadSource =
          rest.loadSource ??
          (rest.load === undefined && legacyTss !== undefined
            ? 'POWER'
            : undefined);
        const temporal = formatActivityTemporalFactsFromRow(
          {
            ...(item as ActivityTemporalRow),
            startTime,
            activityName: item.activityName ?? item.displayTitle,
          },
          {
            athleteTimezone: athleteTz,
            anchorLocalDate: anchorDate,
          },
        );
        const localDate =
          item.localDate ?? item.activityDate ?? temporal?.localDate;
        return {
          ...rest,
          ...(resolvedLoad !== undefined ? { load: resolvedLoad } : {}),
          ...(resolvedLoadSource !== undefined
            ? { loadSource: resolvedLoadSource }
            : {}),
          ...(localDate ? { localDate } : {}),
          ...((item.dayOfWeek ??
          temporal?.dayOfWeek ??
          (localDate ? weekdayFromYmd(localDate) : undefined))
            ? {
                dayOfWeek:
                  item.dayOfWeek ??
                  temporal?.dayOfWeek ??
                  weekdayFromYmd(localDate!),
              }
            : {}),
          ...((item.localTime ?? temporal?.localTime)
            ? { localTime: item.localTime ?? temporal?.localTime }
            : {}),
          ...((item.localDateTime ?? temporal?.localDateTime)
            ? { localDateTime: item.localDateTime ?? temporal?.localDateTime }
            : {}),
          ...((item.localTimeOfDay ?? temporal?.localTimeOfDay)
            ? {
                localTimeOfDay: item.localTimeOfDay ?? temporal?.localTimeOfDay,
              }
            : {}),
          ...((item.timezone ?? temporal?.timezone)
            ? { timezone: item.timezone ?? temporal?.timezone }
            : {}),
          ...((item.relativeDay ?? temporal?.relativeDay)
            ? { relativeDay: item.relativeDay ?? temporal?.relativeDay }
            : {}),
        };
      }),
    };
  },
  execute: async (ctx, { limit, sportType }) => {
    const base = await ctx.coachTools.recentActivities(ctx, {
      limit,
      sportType,
    });
    return { kind: 'activity_recent' as const, ...base };
  },
});
