import type {
  CoachMetricCardPayload,
  CoachMetricCardSuppressionReason,
} from '@shared/coach-metric-card';
import {
  aiToolError,
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import {
  buildModelSummaryMeta,
  projectMetricHistoryCard,
  type MetricCardProjectionMeta,
} from '../coach-metric-card-projector';
import { resolveMetricHorizon } from '../metric-card-policy';
import {
  buildCompactEpistemicHeader,
  deriveEpistemicConfidenceFromSource,
} from '../epistemic-header';

type Input = {
  metric: string;
  source?: 'auto' | 'manual';
  sportType?: string;
  from?: string;
  to?: string;
  limit?: number;
  presentCard?: boolean;
};

type HistoryPoint = {
  id: string;
  date: string;
  value: number;
  displayPace?: string;
};

type Output = {
  metric: string;
  category: 'body' | 'fitness';
  resolvedMetricType: string;
  source: 'body' | 'auto' | 'manual';
  sportType?: string;
  unit?: string;
  range: {
    from?: string;
    to?: string;
  };
  truncated: boolean;
  summary: {
    count: number;
    start?: { date: string; value: number; displayPace?: string };
    latest?: { date: string; value: number; displayPace?: string };
    previous?: { date: string; value: number; displayPace?: string };
    deltaFromStart?: number;
    deltaFromStartPct?: number;
    deltaFromPrevious?: number;
    deltaFromPreviousPct?: number;
    min?: number;
    max?: number;
    avg?: number;
    minDisplayPace?: string;
    maxDisplayPace?: string;
    avgDisplayPace?: string;
  };
  points: HistoryPoint[];
  metricCard?: CoachMetricCardPayload;
  cardSuppressedReason?: CoachMetricCardSuppressionReason;
} & Partial<MetricCardProjectionMeta>;

export const metricHistoryTool: AiToolDef<Input, Output> = buildAiTool({
  name: 'metric.history',
  description:
    'Fetch signed-in user metric history for body or fitness metrics. Use this for weight, VO2max, FTP, eFTP, CP, eCP, LTHR, max HR, and similar trend questions.',
  cost: 'low',
  searchHint: 'metric trend history changes over time',
  isEnabled: async (ctx) => hasSignedInUser(ctx),
  maxResultChars: 8_000,
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['metric'],
    properties: {
      metric: {
        type: 'string',
        description:
          'Metric to query: weight, vo2Max, ftp, eftp, cp, ecp, lthr, maxHr, restingHr, pMax, tp, or cs.',
      },
      source: {
        type: 'string',
        description:
          'Optional for metrics that support both manual and estimated history (such as ftp, cp, vo2Max): auto or manual. Ignored when the metric itself already implies a fixed source, such as eftp or ecp.',
      },
      sportType: {
        type: 'string',
        description:
          'Optional sport type for sport-specific metrics: RUN, CYCLING, SWIM, run, cycle, swim.',
      },
      from: { type: 'string', description: 'Optional start date YYYY-MM-DD' },
      to: { type: 'string', description: 'Optional end date YYYY-MM-DD' },
      limit: {
        type: 'number',
        description: 'Max points returned, default 24, max 120',
      },
      presentCard: {
        type: 'boolean',
        description:
          'Set true ONLY when the athlete asks to view a metric history chart card.',
      },
    },
  },
  validateInput: async (_ctx, input) =>
    String(input?.metric ?? '').trim()
      ? { ok: true }
      : aiToolError('Missing metric name', 'INVALID_INPUT'),
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  summarizeForModel: ({ input, output }) => {
    const totalCount = output.points.length;
    const recentPoints = output.points.slice(-24);
    const returnedCount = recentPoints.length;
    const sliceTruncated = totalCount > returnedCount;
    const truncated = Boolean(output.truncated || sliceTruncated);
    const isVo2Max =
      output.resolvedMetricType === 'VO2_MAX' ||
      String(output.metric ?? '').toLowerCase() === 'vo2max';
    return {
      epistemic: buildCompactEpistemicHeader({
        tier:
          output.source === 'auto' || isVo2Max ? 'MODEL_ESTIMATE' : 'FACT_DB',
        source: output.source === 'manual' ? 'MANUAL' : 'ESTIMATED',
        basis: output.resolvedMetricType ?? output.metric,
        confidence: deriveEpistemicConfidenceFromSource({
          source: output.source === 'manual' ? 'MANUAL' : 'ESTIMATED',
          sampleCount: totalCount,
        }),
        notLabComparable: isVo2Max,
        truncation: truncated
          ? { total: totalCount, returned: returnedCount, truncated: true }
          : null,
      }),
      metric: output.metric,
      category: output.category,
      resolvedMetricType: output.resolvedMetricType,
      source: output.source,
      sportType: output.sportType,
      unit: output.unit,
      range: output.range,
      totalCount,
      returnedCount,
      truncated,
      hasMore: truncated,
      summary: output.summary,
      recentPoints,
      cardPresented: Boolean(
        input.presentCard === true &&
        output.metricCard &&
        !output.cardSuppressedReason,
      ),
      ...(output.cardSuppressedReason
        ? { cardSuppressedReason: output.cardSuppressedReason }
        : {}),
      ...(output.granularity ? { granularity: output.granularity } : {}),
      ...(output.aggregationMethod
        ? { aggregationMethod: output.aggregationMethod }
        : {}),
      downsampled: output.downsampled ?? false,
      ...(output.truncationNote
        ? { truncationNote: output.truncationNote }
        : {}),
    };
  },
  execute: async (ctx, input) => {
    const data = await ctx.coachTools.metricHistory(ctx, input);
    const observedAt = (ctx.currentTurnStartedAt ?? new Date()).toISOString();
    const fromStr = data.range.from ?? data.points[0]?.date.slice(0, 10);
    const toStr = data.range.to ?? data.points.at(-1)?.date.slice(0, 10);
    const horizon =
      fromStr && toStr && fromStr <= toStr
        ? resolveMetricHorizon({
            archetype: 'time_series_metric',
            metricKey: data.metric,
            from: fromStr,
            to: toStr,
            observedPointCount: data.points.length,
            lang: ctx.lang,
          })
        : null;
    const metricCard = projectMetricHistoryCard({
      output: data,
      horizon,
      lang: ctx.lang,
      observedAt,
    });
    const meta = buildModelSummaryMeta({
      card: metricCard,
      horizon,
    });
    return {
      ...data,
      ...meta,
      ...(metricCard ? { metricCard } : {}),
    };
  },
});
