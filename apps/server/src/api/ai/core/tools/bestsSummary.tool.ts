import type { CoachMetricCardPayload } from '@shared/coach-metric-card';
import {
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import { projectBestsSummaryCard } from '../coach-metric-card-projector';
import {
  formatDurationHms,
  formatPaceFromBaseSeconds,
  type PaceUnitSystem,
} from '../pace-zone-formatting';
import { formatActivityTemporalFacts } from '@/timezone/activity-temporal.util';

type Input = {
  sportType?: string;
  from?: string;
  to?: string;
  mode?: 'distance' | 'time';
  targets?: number[];
  limitPerTarget?: number;
  presentCard?: boolean;
};

type BestEntry = {
  key: string;
  paceSec: number;
  timeSec: number;
  displayTime?: string;
  paceBaseM: number;
  displayPace?: string;
  activityId?: string;
  activityTime?: string;
  topResults: Array<{
    paceSec: number;
    timeSec: number;
    displayTime?: string;
    paceBaseM: number;
    displayPace?: string;
    activityId?: string;
    activityTime?: string;
  }>;
};

type Output = {
  sportType: string;
  mode: 'distance' | 'time';
  unitSystem?: PaceUnitSystem;
  range: {
    from?: string;
    to?: string;
  };
  itemCount: number;
  items: BestEntry[];
  metricCard?: CoachMetricCardPayload;
};

export const bestsSummaryTool: AiToolDef<Input, Output> = buildAiTool({
  name: 'bests.summary',
  description:
    'Fetch best distance or fixed-time performance summaries for the signed-in user. Use this for best 5k, 10k, marathon, or best distance in 60 minutes style questions.',
  cost: 'medium',
  searchHint: 'personal best pr best distance best 5k 10k pace',
  isEnabled: async (ctx) => hasSignedInUser(ctx),
  maxResultChars: 6_000,
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      sportType: {
        type: 'string',
        description:
          'Optional sport type: RUN, CYCLING, SWIM. Defaults to RUN.',
      },
      from: { type: 'string', description: 'Optional start date YYYY-MM-DD.' },
      to: { type: 'string', description: 'Optional end date YYYY-MM-DD.' },
      mode: {
        type: 'string',
        description:
          'distance for best times over standard distances, time for best distances over fixed durations.',
      },
      targets: {
        type: 'array',
        description:
          'Optional custom targets. In distance mode use meters; in time mode use seconds.',
      },
      limitPerTarget: {
        type: 'number',
        description:
          'How many top results to keep per target, default 1, max 5.',
      },
      presentCard: {
        type: 'boolean',
        description:
          'Set true ONLY when the athlete asks to view a best-performance curve card.',
      },
    },
  },
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  summarizeForModel: ({ ctx, input, output }) => {
    const athleteTz = ctx?.currentTurnCalendar?.timezone ?? 'UTC';
    const anchorDate = ctx?.currentTurnCalendar?.date ?? null;
    const formatBestTime = (rawTime?: string) => {
      if (!rawTime) return {};
      const temporal = formatActivityTemporalFacts({
        startTime: rawTime,
        athleteTimezone: athleteTz,
        anchorLocalDate: anchorDate,
      });
      if (!temporal) return { activityTime: rawTime };
      return {
        localDate: temporal.localDate,
        dayOfWeek: temporal.dayOfWeek,
        localTime: temporal.localTime,
        localDateTime: temporal.localDateTime,
        localTimeOfDay: temporal.localTimeOfDay,
        timezone: temporal.timezone,
        ...(temporal.relativeDay ? { relativeDay: temporal.relativeDay } : {}),
      };
    };
    const limitPerTarget = Math.max(
      1,
      Math.min(5, Math.floor(Number(input.limitPerTarget ?? 1) || 1)),
    );
    const slicedItems = output.items.slice(0, 6);
    const truncated = output.items.length > slicedItems.length;
    return {
      sportType: output.sportType,
      mode: output.mode,
      range: output.range,
      itemCount: output.itemCount,
      totalCount: output.items.length,
      totalMatched: output.items.length,
      returnedCount: slicedItems.length,
      truncated,
      hasMore: truncated,
      limitPerTarget,
      cardPresented: Boolean(input.presentCard === true && output.metricCard),
      items: slicedItems.map((item) => {
        const displayPace =
          item.displayPace ??
          formatPaceFromBaseSeconds(
            item.paceSec,
            item.paceBaseM,
            output.sportType,
            output.unitSystem,
          );
        const displayTime = item.displayTime ?? formatDurationHms(item.timeSec);
        const rawTopResults = item.topResults ?? [];
        const topResults = rawTopResults
          .slice(0, limitPerTarget)
          .map((entry, idx) => {
            const entryDisplayPace =
              entry.displayPace ??
              formatPaceFromBaseSeconds(
                entry.paceSec,
                entry.paceBaseM,
                output.sportType,
                output.unitSystem,
              );
            const entryDisplayTime =
              entry.displayTime ?? formatDurationHms(entry.timeSec);
            return {
              rank: idx + 1,
              paceSec: entry.paceSec,
              paceBaseM: entry.paceBaseM,
              ...(entryDisplayPace ? { displayPace: entryDisplayPace } : {}),
              timeSec: entry.timeSec,
              ...(entryDisplayTime ? { displayTime: entryDisplayTime } : {}),
              activityId: entry.activityId,
              ...formatBestTime(entry.activityTime),
            };
          });
        const topResultsTruncated = rawTopResults.length > topResults.length;
        const top = topResults[0] ?? null;
        return {
          key: item.key,
          paceSec: item.paceSec,
          ...(topResultsTruncated
            ? {
                topResultsTotalCount: rawTopResults.length,
                topResultsReturnedCount: topResults.length,
                topResultsTruncated: true,
              }
            : {}),
          paceBaseM: item.paceBaseM,
          ...(displayPace ? { displayPace } : {}),
          timeSec: item.timeSec,
          ...(displayTime ? { displayTime } : {}),
          activityId: item.activityId,
          ...formatBestTime(item.activityTime),
          topResult: top,
          topResults,
          returnedTopCount: topResults.length,
          totalTopMatched: rawTopResults.length,
        };
      }),
    };
  },
  execute: async (ctx, input) => {
    const data = await ctx.coachTools.bestsSummary(ctx, input);
    const observedAt = (ctx.currentTurnStartedAt ?? new Date()).toISOString();
    const metricCard = projectBestsSummaryCard({
      output: data,
      lang: ctx.lang,
      observedAt,
    });
    return {
      ...data,
      ...(metricCard ? { metricCard } : {}),
    };
  },
});
