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
  projectPmcRangeCard,
} from '../coach-metric-card-projector';
import type { YearlyPmcSummary } from '../metric-card-policy';
import { buildCompactEpistemicHeader } from '../epistemic-header';

type Input = {
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
  granularity?: 'day' | 'week';
  presentCard?: boolean;
};

type Output = {
  kind: 'pmc_range';
  from: string;
  to: string;
  granularity: 'day' | 'week';
  resolvedGranularity: string;
  aggregationMethod: string;
  downsampled: boolean;
  truncationNote?: string;
  cardSuppressedReason?: CoachMetricCardSuppressionReason;
  points: Array<{
    date: string; // start of day/week
    dailyValue?: number;
    ATL?: number;
    CTL?: number;
    TSB?: number;
  }>;
  yearlySummary?: YearlyPmcSummary[];
  summary: {
    activeDays: number;
    restDays: number;
    totalLoad: number;
    avgDailyLoad: number;
    latest?: {
      date: string;
      ctl: number | null;
      atl: number | null;
      tsb: number | null;
      load: number | null;
    };
    earliest?: {
      date: string;
      ctl: number | null;
      atl: number | null;
      tsb: number | null;
    };
    peakCtl?: { date: string; value: number };
  };
  metricCard?: CoachMetricCardPayload;
};

export const pmcRangeTool: AiToolDef<Input, Output> = buildAiTool({
  name: 'pmc.range',
  description:
    'Query PMC (ATL/CTL/TSB and load) for any date range. Returns daily points for <=90d, weekly aggregation for 91–365d, and macro annual summary facts (without forcing a chart card) for >365d.',
  cost: 'low',
  searchHint: 'date range pmc load',
  isEnabled: async (ctx) => hasSignedInUser(ctx),
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['from', 'to'],
    properties: {
      from: { type: 'string', description: 'Start date YYYY-MM-DD' },
      to: { type: 'string', description: 'End date YYYY-MM-DD' },
      granularity: { type: 'string', description: 'day or week (optional)' },
      presentCard: {
        type: 'boolean',
        description:
          'Set true ONLY when the athlete explicitly asks to view a PMC card. Omit or set false for silent background load analysis.',
      },
    },
  },
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  summarizeForModel: ({ input, output }) => {
    const { metricCard, ...rest } = output;
    const cardPresented = Boolean(
      input.presentCard === true && metricCard && !output.cardSuppressedReason,
    );
    const totalCount = rest.points.length;
    const slicedPoints = rest.points.slice(-30);
    const returnedCount = slicedPoints.length;
    const truncated = totalCount > returnedCount;
    const { restDays, ...summaryWithoutRestDays } = rest.summary;
    const scoredDayCount =
      rest.granularity === 'day'
        ? rest.points.filter((pt) => Number(pt.dailyValue ?? 0) > 0).length
        : rest.summary.activeDays;
    const recordedActivityDays = Math.max(
      rest.summary.activeDays,
      scoredDayCount,
    );
    return {
      ...rest,
      epistemic: buildCompactEpistemicHeader({
        tier: 'DERIVED_FROM_ANCHOR',
        source: 'PMC_SERIES',
        basis: 'LOAD',
        confidence: rest.points.length >= 14 ? 'HIGH' : 'MEDIUM',
        truncation: truncated
          ? { total: totalCount, returned: returnedCount, truncated: true }
          : null,
      }),
      summary: {
        ...summaryWithoutRestDays,
        daysWithoutLoad10Plus: restDays,
        recordedActivityDays,
      },
      points: slicedPoints,
      totalCount,
      returnedCount,
      truncated,
      hasMore: truncated,
      cardPresented,
      ...(output.cardSuppressedReason
        ? { cardSuppressedReason: output.cardSuppressedReason }
        : {}),
      resolvedRange: {
        from: output.from,
        to: output.to,
        days:
          Math.round(
            (Date.parse(output.to) - Date.parse(output.from)) / 86_400_000,
          ) + 1,
      },
      granularity: output.resolvedGranularity,
      aggregationMethod: output.aggregationMethod,
      downsampled: output.downsampled,
      ...(output.truncationNote
        ? { truncationNote: output.truncationNote }
        : {}),
    };
  },
  execute: async (ctx, { from, to, granularity }) => {
    const data = await ctx.coachTools.pmcRange(ctx, { from, to, granularity });
    const observedAt = (ctx.currentTurnStartedAt ?? new Date()).toISOString();
    const metricCard =
      data.horizon && data.aggregated
        ? projectPmcRangeCard({
            aggregated: data.aggregated,
            horizon: data.horizon,
            lang: ctx.lang,
            observedAt,
            toolName: 'pmc.range',
          })
        : null;
    const meta = buildModelSummaryMeta({
      card: metricCard,
      horizon: data.horizon,
      cardSuppressedReason: data.cardSuppressedReason,
    });
    return {
      kind: 'pmc_range' as const,
      from: data.from,
      to: data.to,
      granularity: data.granularity,
      resolvedGranularity: meta.granularity,
      aggregationMethod: meta.aggregationMethod,
      downsampled: meta.downsampled,
      ...(meta.truncationNote ? { truncationNote: meta.truncationNote } : {}),
      ...(meta.cardSuppressedReason
        ? { cardSuppressedReason: meta.cardSuppressedReason }
        : {}),
      points: data.points,
      yearlySummary: data.yearlySummary,
      summary: data.summary,
      ...(metricCard ? { metricCard } : {}),
    };
  },
});
