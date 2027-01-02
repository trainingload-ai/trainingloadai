import type { PlanQueryService } from '@/api/plan/application/plan-query.service';
import type { CoachMetricCardPayload } from '@shared/coach-metric-card';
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
import { buildCompactEpistemicHeader } from '../epistemic-header';

type Input = {
  asOf?: string;
  sportType?: string;
  weekOffset?: number;
  presentCard?: boolean;
};

type ActivitySummary = {
  hashId: string;
  activityName?: string;
  displayTitle?: string;
  titleSource?: string | null;
  linkedWorkout?: {
    id: string;
    planId: string | null;
    name: string | null;
  } | null;
  sportType: string;
  sportDefinitionCode?: string;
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
  load?: number | null;
};

type Output = {
  plan: Awaited<ReturnType<PlanQueryService['reviewPlan']>>;
  sportType?: string;
  loadField: 'dailyValue' | 'runningValue' | 'cyclingValue' | 'swimmingValue';
  anchorDate: string;
  week: {
    from: string;
    to: string;
    isoWeek: number;
    isoWeekYear: number;
  };
  summary: {
    totalLoad: number | null;
    avgDailyLoad: number | null;
    activeDays: number;
    restDays: number;
    ATL?: number;
    CTL?: number;
    TSB?: number;
    AC_ratio?: number;
    activityCount: number;
    totalDurationMin: number;
    totalDistanceKm: number;
    avgSessionDurationMin: number;
    longestSessionMin: number;
    longestDistanceKm: number;
    loadPerActiveDay: number | null;
  };
  comparison: {
    previousWeek: {
      from: string;
      to: string;
      totalLoad: number | null;
      activityCount: number;
      totalDurationMin: number;
      totalDistanceKm: number;
    };
    loadDelta: number | null;
    loadDeltaPct?: number;
    activityDelta: number;
    durationDeltaMin: number;
    distanceDeltaKm: number;
  };
  activities: ActivitySummary[];
  metricCard?: CoachMetricCardPayload;
};

export const trainingWeekSummaryTool: AiToolDef<Input, Output> = buildAiTool({
  name: 'training.weekSummary',
  description:
    'Summarize one account calendar week in the athlete timezone using their saved first weekday (Monday or Sunday), including load, ATL/CTL/TSB snapshot, session count, duration, distance, and comparison with the same elapsed part of the previous week. Use plan.completed and plan.assessableDue for completion. Report unknown sessions separately. Use the returned exact dates rather than assuming ISO week boundaries.',
  cost: 'low',
  searchHint: 'weekly training summary this week last week load volume',
  isEnabled: async (ctx) => hasSignedInUser(ctx),
  maxResultChars: 6_000,
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      asOf: {
        type: 'string',
        description:
          'Optional anchor date in YYYY-MM-DD. The returned week will contain this date unless weekOffset is set.',
      },
      sportType: {
        type: 'string',
        description: 'Optional sport filter: RUN, CYCLING, SWIM.',
      },
      weekOffset: {
        type: 'number',
        description:
          'Optional number of weeks back from the anchor week. 0 means current week.',
      },
      presentCard: {
        type: 'boolean',
        description:
          'Deprecated no-op. Weekly comparison JSON cards are retired; present week-over-week comparisons in prose and a Markdown table.',
      },
    },
  },
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  summarizeForModel: ({ ctx, output }) => {
    const athleteTz = ctx?.currentTurnCalendar?.timezone ?? 'UTC';
    const anchorDate =
      ctx?.currentTurnCalendar?.date ?? output.anchorDate ?? null;
    const totalCount = output.activities.length;
    const slicedActivities = output.activities.slice(0, 8);
    const returnedCount = slicedActivities.length;
    const truncated = totalCount > returnedCount;

    // Count distinct local days with at least one recorded activity so light
    // strength/stretching days are not misread as zero-activity rest days.
    const recordedDates = new Set<string>();
    for (const item of output.activities) {
      const temporal = formatActivityTemporalFactsFromRow(
        {
          ...(item as ActivityTemporalRow),
          startTime: item.startTime,
          activityName: item.activityName ?? item.displayTitle,
        },
        {
          athleteTimezone: athleteTz,
          anchorLocalDate: anchorDate,
        },
      );
      const localDate =
        item.localDate ?? item.activityDate ?? temporal?.localDate;
      if (localDate) recordedDates.add(localDate);
    }
    const recordedActivityDays =
      recordedDates.size > 0
        ? recordedDates.size
        : Math.max(
            output.summary.activeDays,
            Math.min(output.summary.activityCount, 7),
          );

    const { restDays, ...summaryWithoutRestDays } = output.summary;
    return {
      epistemic: buildCompactEpistemicHeader({
        tier: 'FACT_DB',
        source: 'DB_AGGREGATE',
        basis: output.sportType ?? 'ALL_SPORTS',
        confidence: 'HIGH',
        truncation: truncated
          ? { total: totalCount, returned: returnedCount, truncated: true }
          : null,
      }),
      sportType: output.sportType,
      week: output.week,
      plan: output.plan,
      summary: {
        ...summaryWithoutRestDays,
        daysWithoutLoad10Plus: restDays,
        recordedActivityDays,
      },
      comparison: output.comparison,
      totalCount,
      returnedCount,
      truncated,
      hasMore: truncated,
      activities: slicedActivities.map((item) => {
        const { startTime, ...itemRest } = item;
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
          ...itemRest,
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
      cardPresented: false,
    };
  },
  execute: async (ctx, input) => {
    return ctx.coachTools.trainingWeekSummary(ctx, input);
  },
});
