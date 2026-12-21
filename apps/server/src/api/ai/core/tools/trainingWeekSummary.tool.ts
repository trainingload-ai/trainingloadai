import type { PlanQueryService } from '@/api/plan/application/plan-query.service';
import type { CoachMetricCardPayload } from '@shared/coach-metric-card';
import {
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import { projectTrainingWeekSummaryCard } from '../coach-metric-card-projector';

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
  startTime?: string;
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
          'Set true ONLY when the athlete asks to view a weekly training summary comparison card.',
      },
    },
  },
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  summarizeForModel: ({ input, output }) => ({
    sportType: output.sportType,
    week: output.week,
    plan: output.plan,
    summary: output.summary,
    comparison: output.comparison,
    activities: output.activities.slice(0, 8),
    cardPresented: Boolean(input.presentCard === true && output.metricCard),
  }),
  execute: async (ctx, input) => {
    const data = await ctx.coachTools.trainingWeekSummary(ctx, input);
    const observedAt = (ctx.currentTurnStartedAt ?? new Date()).toISOString();
    const metricCard = projectTrainingWeekSummaryCard({
      output: data,
      lang: ctx.lang,
      observedAt,
    });
    return { ...data, metricCard };
  },
});
