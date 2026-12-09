import type { CoachMetricCardPayload } from '@shared/coach-metric-card';
import {
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import { projectTrainingReadinessCard } from '../coach-metric-card-projector';

type Input = {
  asOf?: string;
  sportType?: string;
  presentCard?: boolean;
};

type WindowSummary = {
  totalLoad: number;
  avgDailyLoad: number;
  activeDays: number;
};

type RecentActivity = {
  hashId: string;
  sportType: string;
  startTime?: string;
  durationMin?: number;
  distanceKm?: number;
  avgHr?: number;
  avgPower?: number;
  load?: number;
};

type Output = {
  asOf: string;
  sportType?: string;
  loadField: 'dailyValue' | 'runningValue' | 'cyclingValue' | 'swimmingValue';
  latestAvailableDate?: string;
  current: {
    ATL?: number;
    CTL?: number;
    TSB?: number;
    AC_ratio?: number;
  };
  windows: {
    last7: WindowSummary;
    last14: WindowSummary;
    last28: WindowSummary;
  };
  deltas: {
    load7VsPrev7: number;
    load14VsPrev14: number;
    load28VsPrev28: number;
  };
  week: {
    currentLoad: number;
    previousLoad: number;
    delta: number;
    deltaPct?: number;
  };
  recentActivities: RecentActivity[];
  metricCard?: CoachMetricCardPayload;
};

export const trainingReadinessTool: AiToolDef<Input, Output> = buildAiTool({
  name: 'training.readiness',
  description:
    'Fetch a compact readiness snapshot for the signed-in athlete: latest ATL/CTL/TSB, rolling 7/14/28 day load, week-over-week load, and recent sessions.',
  cost: 'low',
  searchHint: 'fatigue readiness snapshot',
  isEnabled: async (ctx) => hasSignedInUser(ctx),
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      asOf: {
        type: 'string',
        description: 'Optional anchor date in YYYY-MM-DD. Defaults to today.',
      },
      sportType: {
        type: 'string',
        description:
          'Optional sport filter: RUN, CYCLING, SWIM, run, cycle, swim.',
      },
      presentCard: {
        type: 'boolean',
        description:
          'Set true ONLY when the athlete asks to view a readiness gauge/snapshot card.',
      },
    },
  },
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  summarizeForModel: ({ input, output }) => {
    const { metricCard, ...rest } = output;
    return {
      ...rest,
      cardPresented: Boolean(input.presentCard === true && metricCard),
    };
  },
  execute: async (ctx, input) => {
    const data = await ctx.coachTools.trainingReadiness(ctx, input);
    const observedAt = (ctx.currentTurnStartedAt ?? new Date()).toISOString();
    const metricCard = projectTrainingReadinessCard({
      output: data,
      lang: ctx.lang,
      observedAt,
    });
    return { ...data, metricCard };
  },
});
