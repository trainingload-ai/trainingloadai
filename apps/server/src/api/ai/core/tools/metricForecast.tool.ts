import type { VdotForecastResult } from '@shared/vdot-forecast';
import type { CoachMetricCardPayload } from '@shared/coach-metric-card';
import {
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import { projectMetricForecastCard } from '../coach-metric-card-projector';
import { buildCompactEpistemicHeader } from '../epistemic-header';

type Input = {
  metric: 'vdot' | 'vo2Max';
  horizonWeeks?: 4;
  presentCard?: boolean;
};

type Output = VdotForecastResult & { metricCard?: CoachMetricCardPayload };

export const metricForecastTool: AiToolDef<Input, Output> = buildAiTool({
  name: 'metric.forecast',
  description:
    "Read the signed-in runner's four-week VO2max forecast. The athlete-facing product name is 最大摄氧量 in Simplified Chinese or VO2max in English. Use for next month or expected improvement/decline. Returns weekly estimates, intervals labeled by intervalKind: REFERENCE is a model-based reference range without an empirical coverage guarantee; CALIBRATED_80 is a validated 80% prediction interval, cutoff and evidence coverage from the same service as the home card. A full metric interpretation also needs the authoritative current metric and relevant history. The forecast uses historical metric values only; it cannot quantify proposed training changes. An unavailable result has no numerical forecast.",
  searchHint:
    'future forecast prediction next month four weeks VO2max 最大摄氧量 一个月 四周 预测 提升 趋势',
  cost: 'low',
  maxResultChars: 8_000,
  isEnabled: async (ctx) => hasSignedInUser(ctx),
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['metric'],
    properties: {
      metric: { type: 'string', enum: ['vdot', 'vo2Max'] },
      horizonWeeks: { type: 'integer', enum: [4] },
      presentCard: {
        type: 'boolean',
        description:
          'Set true ONLY when the athlete asks to view the 4-week VO2max forecast card.',
      },
    },
  },
  execute: async (ctx) => {
    const data = await ctx.pmc.getVdotForecast(ctx.session.user.id);
    const observedAt = (ctx.currentTurnStartedAt ?? new Date()).toISOString();
    const metricCard = projectMetricForecastCard({
      output: data,
      lang: ctx.lang,
      observedAt,
    });
    if (!metricCard) {
      return data;
    }
    return {
      ...data,
      metricCard,
    };
  },
  summarizeForModel: ({ input, output }) => {
    const { dailyForecasts: _daily, ...rest } = output;
    const metricCard = 'metricCard' in rest ? rest.metricCard : undefined;
    const { metricCard: _card, ...rawSummary } = rest as Record<
      string,
      unknown
    >;
    const summary: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(rawSummary)) {
      const safeKey = key.replace(/vdot/gi, 'vo2Max');
      const safeValue =
        typeof value === 'string'
          ? value.replace(/\bvdot\b/gi, 'VO2max')
          : value;
      summary[safeKey] = safeValue;
    }
    const intervalKind =
      typeof summary.intervalKind === 'string'
        ? summary.intervalKind
        : undefined;
    const isAvailable = summary.status === 'AVAILABLE';
    return {
      epistemic: buildCompactEpistemicHeader({
        tier: isAvailable ? 'MODEL_ESTIMATE' : 'UNVERIFIED_MISSING',
        source:
          typeof summary.source === 'string'
            ? summary.source
            : 'MODEL_FORECAST',
        basis: 'VO2_MAX',
        confidence: intervalKind === 'CALIBRATED_80' ? 'MEDIUM' : 'LOW',
        notLabComparable: true,
      }),
      ...summary,
      cardPresented: Boolean(input.presentCard === true && metricCard),
    };
  },
});
