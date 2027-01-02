import {
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import {
  COACH_ACTIVITY_SECTIONS,
  type CoachActivitySection,
} from '@shared/ai-coach-schema';
import {
  formatActivityTemporalFactsFromRow,
  weekdayFromYmd,
  type ActivityTemporalRow,
} from '@/timezone/activity-temporal.util';
import { buildCompactEpistemicHeader } from '../epistemic-header';

type Input = {
  /** 日历日 YYYY-MM-DD */
  date: string;
  sportType?: string;
  section?: CoachActivitySection;
  presentCard?: boolean;
};

export type ActivityDayViewToolOutput = {
  kind: 'activity_day_view';
  date: string;
  section?: CoachActivitySection;
  items: Array<{
    hashId: string;
    activityName?: string;
    displayTitle?: string;
    sportType: string;
    sportDefinitionCode?: string;
    mapThumbnailUrl?: string;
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
    loadSource?: string;
    tss?: number;
    trimp?: number;
    vo2max?: number;
  }>;
};

export const activityDayViewTool: AiToolDef<Input, ActivityDayViewToolOutput> =
  buildAiTool({
    name: 'activity.day_view',
    aliases: ['activity_day_view', 'activities_on_day'],
    description:
      'Completed logged activities on one calendar date in each activity’s recorded timezone, falling back to the athlete timezone. Use activityDate and linkedWorkout as the recorded day and existing course match. Each matching activity is clickable. Specify section to open a requested analysis section. If multiple activities match, let the athlete choose.',
    cost: 'low',
    searchHint: 'activities on date day summary completed workouts',
    isEnabled: async (ctx) => hasSignedInUser(ctx),
    maxResultChars: 12_000,
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['date'],
      properties: {
        date: {
          type: 'string',
          description: 'Calendar date YYYY-MM-DD.',
        },
        sportType: {
          type: 'string',
          description: 'Optional sport filter (e.g. RUN, CYCLING).',
        },
        section: { type: 'string', enum: [...COACH_ACTIVITY_SECTIONS] },
        presentCard: {
          type: 'boolean',
          description:
            'Set true when the athlete explicitly asks to view/open activities on that day (automatically shown when section is set). Omit or set false for silent background lookups.',
        },
      },
    },
    checkPermissions: async (ctx) => requireSignedInUser(ctx),
    summarizeForModel: ({ ctx, output }) => {
      const athleteTz = ctx?.currentTurnCalendar?.timezone ?? 'UTC';
      const anchorDate = ctx?.currentTurnCalendar?.date ?? null;
      const totalCount = output.items.length;
      const slicedItems = output.items.slice(0, 15);
      const returnedCount = slicedItems.length;
      const truncated = totalCount > returnedCount;
      return {
        epistemic: buildCompactEpistemicHeader({
          tier: 'FACT_DB',
          source: 'ACTIVITY_LOG',
          confidence: 'HIGH',
          truncation: truncated
            ? { total: totalCount, returned: returnedCount, truncated: true }
            : null,
        }),
        date: output.date,
        dayOfWeek: weekdayFromYmd(output.date),
        count: totalCount,
        totalCount,
        returnedCount,
        truncated,
        hasMore: truncated,
        items: slicedItems.map((item) => {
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
            item.localDate ??
            item.activityDate ??
            temporal?.localDate ??
            output.date;
          return {
            ...rest,
            ...(resolvedLoad !== undefined ? { load: resolvedLoad } : {}),
            ...(resolvedLoadSource !== undefined
              ? { loadSource: resolvedLoadSource }
              : {}),
            localDate,
            dayOfWeek:
              item.dayOfWeek ??
              temporal?.dayOfWeek ??
              weekdayFromYmd(localDate),
            ...((item.localTime ?? temporal?.localTime)
              ? { localTime: item.localTime ?? temporal?.localTime }
              : {}),
            ...((item.localDateTime ?? temporal?.localDateTime)
              ? { localDateTime: item.localDateTime ?? temporal?.localDateTime }
              : {}),
            ...((item.localTimeOfDay ?? temporal?.localTimeOfDay)
              ? {
                  localTimeOfDay:
                    item.localTimeOfDay ?? temporal?.localTimeOfDay,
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
    execute: async (ctx, { date, sportType, section }) => ({
      ...(await ctx.coachTools.activitiesDayView(ctx, { date, sportType })),
      ...(section ? { section } : {}),
    }),
  });
