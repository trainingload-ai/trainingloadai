import {
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import {
  formatActivityTemporalFactsFromRow,
  weekdayFromYmd,
  type ActivityTemporalRow,
} from '@/timezone/activity-temporal.util';

type Input = {
  text?: string;
  sportType?: string;
  from?: string;
  to?: string;
  weekdays?: Array<string | number>;
  minDurationMin?: number;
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
    ascentM?: number;
    avgHr?: number;
    avgPower?: number;
    pwHr?: number;
    paHr?: number;
    np?: number;
    if?: number;
    ef?: number;
    snapshotFtp?: number;
    load?: number | null;
    loadSource?: string | null;
  }>;
};

export const activitySearchTool: AiToolDef<Input, Output> = buildAiTool({
  name: 'activity.search',
  description:
    'Search and rank logged activities across full history using recorded local dates (or athlete timezone). Use for past/typical sessions, named routes (text), sport-specific lookups, and cross-sport load comparisons. Supports weekdays and minDurationMin filters and returns compact per-session metrics (load, loadSource, avgHr, avgPower, pwHr/paHr aerobic decoupling %, np, if, ef W/bpm, snapshotFtp) for up to 20 workouts in 1 call without looping activity.byHashId.',
  cost: 'low',
  searchHint: 'find workout by date',
  maxResultChars: 8_000,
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
      weekdays: {
        type: 'array',
        description:
          'Optional local day-of-week filter, e.g. ["Saturday", "Sunday"] or numeric weekdays (0/7=Sun..6=Sat)',
        items: {
          oneOf: [{ type: 'string' }, { type: 'integer' }],
        },
      },
      minDurationMin: {
        type: 'number',
        description: 'Optional minimum activity duration in minutes',
      },
      limit: { type: 'number', description: 'Max results, default 8, max 20' },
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
      Math.min(20, Math.floor(Number(input.limit ?? 8) || 8)),
    );
    const sliced = output.items.slice(0, cap);
    const truncated = output.items.length > sliced.length;
    return {
      itemCount: output.items.length,
      totalCount: output.items.length,
      totalMatched: output.items.length,
      returnedCount: sliced.length,
      truncated,
      hasMore: truncated,
      items: sliced.map((item) => {
        const temporal = formatActivityTemporalFactsFromRow(
          {
            ...(item as ActivityTemporalRow),
            activityName: item.activityName ?? item.displayTitle,
          },
          {
            athleteTimezone: athleteTz,
            anchorLocalDate: anchorDate,
          },
        );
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
          ...(item.ascentM != null ? { ascentM: item.ascentM } : {}),
          ...(item.avgHr != null ? { avgHr: item.avgHr } : {}),
          ...(item.avgPower != null ? { avgPower: item.avgPower } : {}),
          ...(item.pwHr != null ? { pwHr: item.pwHr } : {}),
          ...(item.paHr != null ? { paHr: item.paHr } : {}),
          ...(item.np != null ? { np: item.np } : {}),
          ...(item.if != null ? { if: item.if } : {}),
          ...(item.ef != null ? { ef: item.ef } : {}),
          ...(item.snapshotFtp != null
            ? { snapshotFtp: item.snapshotFtp }
            : {}),
          load: item.load,
          ...(item.loadSource != null ? { loadSource: item.loadSource } : {}),
        };
      }),
    };
  },
  execute: async (ctx, input) => ctx.coachTools.activitySearch(ctx, input),
});
