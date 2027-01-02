import type {
  PmcProjectionResult,
  PmcProjectionSelection,
} from '@shared/pmc-projection';
import {
  PMC_PROJECTION_SCENARIOS,
  PMC_PROJECTION_SCOPES,
} from '@shared/pmc-projection';
import type { CoachMetricCardPayload } from '@shared/coach-metric-card';
import {
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import { projectPmcProjectionCard } from '../coach-metric-card-projector';
import { buildCompactEpistemicHeader } from '../epistemic-header';

type Input = PmcProjectionSelection & { presentCard?: boolean };
type Output = PmcProjectionResult & {
  contextChanged: boolean;
  metricCard?: CoachMetricCardPayload;
};

export const pmcProjectionTool: AiToolDef<Input, Output> = buildAiTool({
  name: 'pmc.projection',
  description:
    'Read the signed-in athlete’s actual PMC baseline and conditional next-28-day CTL/ATL/TSB outlook from the same service as /pmc. AUTO uses scheduled loads and eligible habits for unscheduled days; HABIT ignores plans; REST assumes no additional training. Respect the requested sport and scenario. Missing load is not rest. A contextChanged result means the page result changed; explain the refreshed evidence. These are load scenarios, not predictions of race performance, physiology or guaranteed plan completion.',
  searchHint:
    'PMC future next month four weeks fitness fatigue form CTL ATL TSB projection 未来 四周 体能 疲劳 状态 推演',
  cost: 'low',
  maxResultChars: 18000,
  isEnabled: async (ctx) => hasSignedInUser(ctx),
  checkPermissions: requireSignedInUser,
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['scope', 'scenario', 'historyDays'],
    properties: {
      scope: { type: 'string', enum: [...PMC_PROJECTION_SCOPES] },
      scenario: { type: 'string', enum: [...PMC_PROJECTION_SCENARIOS] },
      historyDays: { type: 'integer', enum: [60, 90] },
      expectedProjectionId: {
        type: 'string',
        pattern: '^[a-f0-9]{64}$',
        description:
          'Page result reference from validated client selection, when present.',
      },
      presentCard: {
        type: 'boolean',
        description:
          'Set true ONLY when the athlete explicitly asks to view the 28-day PMC projection chart card.',
      },
    },
  },
  execute: async (ctx, input) => {
    const result = await ctx.pmc.getProjection(ctx.session.user.id, input);
    const observedAt = (ctx.currentTurnStartedAt ?? new Date()).toISOString();
    const metricCard = projectPmcProjectionCard({
      result,
      lang: ctx.lang,
      observedAt,
    });
    return {
      ...result,
      contextChanged:
        !!input.expectedProjectionId &&
        input.expectedProjectionId !== result.projectionId,
      ...(metricCard ? { metricCard } : {}),
    };
  },
  summarizeForModel: ({ input, output }) => {
    const { metricCard, ...rest } = output;
    const totalCount = rest.history.length;
    const slicedHistory = rest.history.slice(-14);
    const returnedCount = slicedHistory.length;
    const truncated = totalCount > returnedCount;
    return {
      ...rest,
      epistemic: buildCompactEpistemicHeader({
        tier: 'MODEL_ESTIMATE',
        source: 'PMC_PROJECTION',
        basis: 'LOAD',
        confidence: 'MEDIUM',
        truncation: truncated
          ? { total: totalCount, returned: returnedCount, truncated: true }
          : null,
      }),
      history: slicedHistory,
      totalCount,
      returnedCount,
      truncated,
      hasMore: truncated,
      omittedHistoricalDays: Math.max(0, totalCount - returnedCount),
      cardPresented: Boolean(input.presentCard === true && metricCard),
    };
  },
});
