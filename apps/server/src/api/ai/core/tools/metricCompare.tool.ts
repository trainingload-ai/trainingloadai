import type { CoachMetricCardPayload } from '@shared/coach-metric-card';
import {
  aiToolError,
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import {
  buildCompactEpistemicHeader,
  deriveEpistemicConfidenceFromSource,
  formatCompactAnchorString,
} from '../epistemic-header';

type Input = {
  metric: string;
  sportType?: string;
  presentCard?: boolean;
};

type Output = {
  metric: string;
  compareKey: string;
  unit?: string;
  sportType: string | null;
  estimatedOnly: boolean;
  manualCurrent: {
    value: number;
    displayPace?: string;
    recordedAt: string | null;
  } | null;
  estimatedCurrent: {
    value: number;
    displayPace?: string;
    recordedAt: string | null;
  } | null;
  automaticCurrent: {
    value: number;
    displayPace?: string;
    recordedAt: string | null;
  } | null;
  delta: number | null;
  deltaPct: number | null;
  effectiveCurrent: number | null;
  displayPace?: string;
  effectiveSource: 'MANUAL' | 'AUTO' | 'ESTIMATED' | null;
  effectiveRecordedAt: string | null;
  autoUpdate: {
    supported: boolean;
    enabled: boolean | null;
    behavior: string;
  };
  metricCard?: CoachMetricCardPayload;
};

export const metricCompareTool: AiToolDef<Input, Output> = buildAiTool({
  name: 'metric.compare',
  description:
    'Compare manual, estimated, and AUTO-applied values for one metric family and return the authoritative effectiveCurrent/effectiveSource/effectiveRecordedAt plus auto-update state. Always rely on effectiveCurrent and effectiveSource; when auto-update is off, estimates remain advisory and do not override MANUAL, and same-timestamp ties favor MANUAL.',
  cost: 'low',
  searchHint: 'compare ftp vs eftp cp vs ecp manual vs estimated',
  isEnabled: async (ctx) => hasSignedInUser(ctx),
  maxResultChars: 4_000,
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['metric'],
    properties: {
      metric: {
        type: 'string',
        description:
          'Metric family to compare, for example ftp, eftp, cp, ecp, vo2Max, lthr, maxHr, restingHr, pMax, tp, or cs.',
      },
      sportType: {
        type: 'string',
        description:
          'Optional sport type for sport-specific metrics: RUN, CYCLING, SWIM.',
      },
      presentCard: {
        type: 'boolean',
        description:
          'Deprecated no-op. Source comparison JSON cards are retired; present metric comparisons in prose and a Markdown table.',
      },
    },
  },
  validateInput: async (_ctx, input) =>
    String(input?.metric ?? '').trim()
      ? { ok: true }
      : aiToolError('Missing metric name', 'INVALID_INPUT'),
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  summarizeForModel: ({ output }) => {
    const { metricCard: _retiredMetricCard, ...rest } = output;
    void _retiredMetricCard;
    const isVo2Max =
      String(output.compareKey ?? output.metric ?? '').toLowerCase() ===
      'vo2max';
    const effectiveSrc = output.effectiveSource ?? undefined;
    return {
      epistemic: buildCompactEpistemicHeader({
        tier:
          effectiveSrc === 'MANUAL'
            ? 'FACT_DB'
            : effectiveSrc === 'ESTIMATED'
              ? 'MODEL_ESTIMATE'
              : effectiveSrc === 'AUTO'
                ? 'DERIVED_FROM_ANCHOR'
                : 'UNVERIFIED_MISSING',
        source: effectiveSrc,
        basis: output.compareKey ?? output.metric,
        confidence: deriveEpistemicConfidenceFromSource({
          source: effectiveSrc,
        }),
        anchor:
          output.effectiveCurrent != null
            ? formatCompactAnchorString({
                metric: output.metric,
                value: output.effectiveCurrent,
                unit: output.unit,
                displayValue: output.displayPace,
                source: effectiveSrc,
              })
            : undefined,
        notLabComparable: isVo2Max,
      }),
      ...rest,
      cardPresented: false,
    };
  },
  execute: async (ctx, input) => {
    return ctx.coachTools.metricCompare(ctx, input);
  },
});
