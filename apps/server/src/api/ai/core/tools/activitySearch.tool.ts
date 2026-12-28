import {
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import {
  formatActivityTemporalFacts,
  weekdayFromYmd,
} from '@/timezone/activity-temporal.util';

type Input = {
  text?: string;
  sportType?: string;
  from?: string;
  to?: string;
  limit?: number;
  sortBy?: 'startTime' | 'distance' | 'duration' | 'load';
  order?: 'asc' | 'desc';
};

type Output = {
  items: Array<{
    hashId: string;
    activityName?: string;
    displayTitle?: string;
    titleSource?: string | null;
    description?: string;
    sportType?: string;
    sportDefinitionCode?: string;
    startTime?: string;
    timezone?: string;
    activityDate?: string | null;
    localDate?: string;
    dayOfWeek?: string;
    localTime?: string;
    localDateTime?: string;
    localTimeOfDay?: string;
    relativeDay?: string;
    linkedWorkout?: {
      id: string;
      planId: string | null;
      name: string | null;
    } | null;
    durationMin?: number;
    distanceKm?: number;
    avgHr?: number;
    avgPower?: number;
    load?: number;
  }>;
};

export const activitySearchTool: AiToolDef<Input, Output> = buildAiTool({
  name: 'activity.search',
  description:
    'Search and rank logged activities using their recorded local dates, or the athlete timezone when an activity has none. Use activityDate for the calendar day and linkedWorkout for an existing course match; startTime is a UTC instant. Use this to find a workout before calling activity.byHashId.',
  cost: 'low',
  searchHint: 'find workout by date',
  maxResultChars: 5_000,
  isEnabled: async (ctx) => hasSignedInUser(ctx),
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      text: {
        type: 'string',
        description: 'Optional text search over activity name or description',
      },
      sportType: { type: 'string', description: 'Optional sport type filter' },
      from: { type: 'string', description: 'Optional start date YYYY-MM-DD' },
      to: { type: 'string', description: 'Optional end date YYYY-MM-DD' },
      limit: { type: 'number', description: 'Max results, default 8, max 12' },
      sortBy: {
        type: 'string',
        description: 'Sort by startTime, distance, duration, or load',
      },
      order: { type: 'string', description: 'asc or desc' },
    },
  },
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  summarizeForModel: ({ ctx, input, output }) => {
    const athleteTz = ctx?.currentTurnCalendar?.timezone ?? 'UTC';
    const anchorDate = ctx?.currentTurnCalendar?.date ?? null;
    const cap = Math.max(
      1,
      Math.min(12, Math.floor(Number(input.limit ?? 8) || 8)),
    );
    const sliced = output.items.slice(0, cap);
    return {
      itemCount: output.items.length,
      totalMatched: output.items.length,
      returnedCount: sliced.length,
      hasMore: output.items.length > sliced.length,
      items: sliced.map((item) => {
        const temporal = formatActivityTemporalFacts({
          startTime: item.startTime,
          activityTimezone: item.timezone,
          athleteTimezone: athleteTz,
          anchorLocalDate: anchorDate,
          sportType: item.sportType,
          sportDefinitionCode: item.sportDefinitionCode,
          activityName: item.activityName ?? item.displayTitle,
        });
        const localDate =
          item.localDate ?? item.activityDate ?? temporal?.localDate ?? null;
        const dayOfWeek =
          item.dayOfWeek ??
          temporal?.dayOfWeek ??
          (localDate ? weekdayFromYmd(localDate) : undefined);
        return {
          hashId: item.hashId,
          activityName: item.activityName,
          displayTitle: item.displayTitle,
          titleSource: item.titleSource ?? null,
          sportType: item.sportType,
          ...(item.sportDefinitionCode
            ? { sportDefinitionCode: item.sportDefinitionCode }
            : {}),
          activityDate: localDate,
          ...(localDate ? { localDate } : {}),
          ...(dayOfWeek ? { dayOfWeek } : {}),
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
          linkedWorkout: item.linkedWorkout,
          durationMin: item.durationMin,
          distanceKm: item.distanceKm,
          load: item.load,
        };
      }),
    };
  },
  execute: async (ctx, input) => ctx.coachTools.activitySearch(ctx, input),
});
