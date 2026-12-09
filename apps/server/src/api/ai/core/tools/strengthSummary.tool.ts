import type {
  CoachMetricCardPayload,
  CoachMetricCardSuppressionReason,
} from '@shared/coach-metric-card';
import {
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import {
  buildModelSummaryMeta,
  projectStrengthSummaryCard,
  type MetricCardProjectionMeta,
  type StrengthSummaryData,
} from '../coach-metric-card-projector';
import {
  MAX_SERVER_QUERY_DAYS,
  resolveMetricHorizon,
} from '../metric-card-policy';

type Input = {
  from?: string;
  to?: string;
  days?: number;
  metric?: 'totalVolumeKg' | 'sessions' | 'totalSets';
  presentCard?: boolean;
};

type Output = StrengthSummaryData &
  Partial<MetricCardProjectionMeta> & {
    kind: 'strength_summary';
    metricCard?: CoachMetricCardPayload;
    cardSuppressedReason?: CoachMetricCardSuppressionReason;
  };

export const strengthSummaryTool: AiToolDef<Input, Output> = buildAiTool({
  name: 'strength.summary',
  description:
    'Query strength training summary (totalVolumeKg, sessions, and totalSets with warmup/working/failure breakdown) over a date range with comparison to the previous equal period. Supports <=365d chart cards (DAY/WEEK/MONTH) and returns macro summary facts without forcing a card for >365d.',
  cost: 'low',
  searchHint:
    'strength volume sessions sets warmup working failure gym lifting 力量 训练 容量 组数 次数',
  isEnabled: async (ctx) => hasSignedInUser(ctx),
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      from: {
        type: 'string',
        description: 'Optional inclusive start date YYYY-MM-DD',
      },
      to: {
        type: 'string',
        description: 'Optional inclusive end date YYYY-MM-DD',
      },
      days: {
        type: 'integer',
        minimum: 1,
        maximum: MAX_SERVER_QUERY_DAYS,
        description: 'Number of days when from is omitted (default 30).',
      },
      metric: {
        type: 'string',
        enum: ['totalVolumeKg', 'sessions', 'totalSets'],
        description:
          'Primary strength metric to highlight (default totalVolumeKg).',
      },
      presentCard: {
        type: 'boolean',
        description:
          'Set true ONLY when the athlete asks to view a strength chart card. Omit or set false for silent background analysis.',
      },
    },
  },
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  summarizeForModel: ({ input, output }) => {
    const { metricCard, daily, ...rest } = output;
    const cardPresented = Boolean(
      input.presentCard === true && metricCard && !output.cardSuppressedReason,
    );
    return {
      ...rest,
      dailyCount: daily.length,
      cardPresented,
    };
  },
  execute: async (ctx, input) => {
    const data = await ctx.coachTools.strengthSummary(ctx, input);
    const observedAt = (ctx.currentTurnStartedAt ?? new Date()).toISOString();
    const horizon = resolveMetricHorizon({
      archetype: 'time_series_metric',
      metricKey: data.metric,
      from: data.from,
      to: data.to,
      lang: ctx.lang,
    });
    const metricCard = projectStrengthSummaryCard({
      data,
      horizon,
      lang: ctx.lang,
      observedAt,
    });
    const meta = buildModelSummaryMeta({
      card: metricCard,
      horizon,
    });
    return {
      kind: 'strength_summary' as const,
      ...data,
      ...meta,
      ...(metricCard ? { metricCard } : {}),
    };
  },
});
