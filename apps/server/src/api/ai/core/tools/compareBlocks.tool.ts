import type { CoachMetricCardPayload } from '@shared/coach-metric-card';
import {
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import { projectCompareBlocksCard } from '../coach-metric-card-projector';

type Period = { from: string; to: string };
type Input = { periodA: Period; periodB: Period; presentCard?: boolean };

type ZoneSummary = {
  zoneType: 'HEART_RATE' | 'POWER';
  totals: Array<{ name: string; duration_s: number; percent: number }>;
};

type Output = {
  periodA: {
    from: string;
    to: string;
    days: number;
    totalLoad: number;
    activeDays: number;
  };
  periodB: {
    from: string;
    to: string;
    days: number;
    totalLoad: number;
    activeDays: number;
  };
  delta: {
    totalLoad: number;
    activeDays: number;
    avgDailyLoad: number;
  };
  zones?: {
    periodA: ZoneSummary[];
    periodB: ZoneSummary[];
  };
  metricCard?: CoachMetricCardPayload;
};

export const compareBlocksTool: AiToolDef<Input, Output> = buildAiTool({
  name: 'compare.blocks',
  description:
    'Compare two time blocks (A vs B) for training load and intensity distribution (HR/Power zones). Uses already processed activity and PMC data.',
  cost: 'medium',
  searchHint: 'compare training blocks',
  isEnabled: async (ctx) => hasSignedInUser(ctx),
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['periodA', 'periodB'],
    properties: {
      periodA: {
        type: 'object',
        required: ['from', 'to'],
        additionalProperties: false,
        properties: {
          from: { type: 'string', description: 'YYYY-MM-DD' },
          to: { type: 'string', description: 'YYYY-MM-DD' },
        },
      },
      periodB: {
        type: 'object',
        required: ['from', 'to'],
        additionalProperties: false,
        properties: {
          from: { type: 'string', description: 'YYYY-MM-DD' },
          to: { type: 'string', description: 'YYYY-MM-DD' },
        },
      },
      presentCard: {
        type: 'boolean',
        description:
          'Set true ONLY when the athlete explicitly asks to view a period comparison card.',
      },
    },
  },
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  summarizeForModel: ({ input, output }) => {
    const { metricCard, ...rest } = output;
    return {
      ...rest,
      cardPresented: Boolean(input.presentCard === true && metricCard),
      evidenceScope: {
        kind: 'observational_load_comparison',
        equalWindowDays: output.periodA.days === output.periodB.days,
        zoneBasisComparability: 'not_verified',
        fitnessChangeEstablished: false,
        limits: [
          'Load deltas are not fitness or recovery changes.',
          'Zone totals do not include matched historical thresholds, boundaries and denominators; do not assume like-for-like percentages.',
        ],
      },
    };
  },
  execute: async (ctx, input) => {
    const data = await ctx.coachTools.compareBlocks(ctx, input);
    const observedAt = (ctx.currentTurnStartedAt ?? new Date()).toISOString();
    const metricCard = projectCompareBlocksCard({
      output: data,
      lang: ctx.lang,
      observedAt,
    });
    return { ...data, metricCard };
  },
});
