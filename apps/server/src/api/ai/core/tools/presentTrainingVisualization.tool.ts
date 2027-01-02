import { publicRuntimeText } from '@/utils/public-runtime-copy';
import type {
  CoachMetricCardPayload,
  CoachMetricCardSuppressionReason,
} from '@shared/coach-metric-card';
import {
  isExplorationQuery,
  type ExplorationQuery,
  type TrainingVisualizationV2,
} from '@shared/training-exploration';
import {
  queryTrainingExploration,
  summarizeExploration,
} from '../training-exploration';
import { buildCompactEpistemicHeader } from '../epistemic-header';
import {
  TRAINING_VISUALIZATION_INTENTS,
  TRAINING_VISUALIZATION_VIEWS,
  type TrainingAnalysisQuery,
  type TrainingVisualizationIntent,
  type TrainingVisualizationV1,
  type TrainingVisualizationView,
} from '@shared/training-visualization';
import {
  aiToolError,
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import { buildTrainingVisualization } from '../training-analytics';
import {
  buildModelSummaryMeta,
  projectExplorationCard,
  projectTrainingDatasetCard,
  type MetricCardProjectionMeta,
} from '../coach-metric-card-projector';
import { resolveMetricHorizon } from '../metric-card-policy';
import { trainingAnalysisQueryProperties } from './trainingAggregate.tool';
import {
  trainingQueryConstraints,
  validateTrainingQuery,
} from './trainingQuery.contract';

type Input = (TrainingAnalysisQuery | ExplorationQuery) & {
  intent: TrainingVisualizationIntent;
  preferredView?: TrainingVisualizationView;
  title?: string;
  subtitle?: string;
  presentation?: 'SUMMARY' | 'CHART';
  currentVo2Max?: boolean;
};

type VisualizationMeta = Partial<MetricCardProjectionMeta> & {
  metricCard?: CoachMetricCardPayload;
  cardSuppressedReason?: CoachMetricCardSuppressionReason;
};

type Output = (TrainingVisualizationV1 | TrainingVisualizationV2) &
  VisualizationMeta;

export const presentTrainingVisualizationTool: AiToolDef<Input, Output> =
  buildAiTool({
    name: 'present_training_visualization',
    description:
      'Query real data and place a chart/table card when the athlete asks to visualize or chart data. Supports activity statistics, PMC, and METRICS history including VO2_MAX, FTP, CP, heart-rate/pace thresholds, height and weight, activity signals, zone distributions, plan versus actual execution, and scatter plots. Note: does not plot pw_hr/pa_hr cardiac drift—answer drift trends directly in prose/table from activity.search without calling this tool unless a chart was explicitly requested. Never pass chart points or calculated values.',
    searchHint:
      'show chart graph visualize trend comparison training analytics fitness metric history VO2max VDOT height weight FTP CP LTHR',
    cost: 'low',
    maxResultChars: 3_500,
    isEnabled: async (ctx) => hasSignedInUser(ctx),
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['source', 'intent'],
      allOf: trainingQueryConstraints,
      properties: {
        ...trainingAnalysisQueryProperties,
        presentation: {
          type: 'string',
          enum: ['SUMMARY', 'CHART'],
          description:
            'SUMMARY for compact aggregate values with a chart link. CHART when the athlete asks for a visualization.',
        },
        currentVo2Max: {
          type: 'boolean',
          description:
            'Only for a current VO2 max lookup. Uses the effective record and opens a chart for its source.',
        },
        intent: {
          type: 'string',
          enum: TRAINING_VISUALIZATION_INTENTS,
          description:
            'The analytical relationship the visual must communicate.',
        },
        preferredView: {
          type: 'string',
          enum: TRAINING_VISUALIZATION_VIEWS,
          description:
            'Optional preference only. The server may choose a compatible view.',
        },
        title: {
          type: 'string',
          maxLength: 80,
          description:
            'Short title in the user language. Do not include findings.',
        },
        subtitle: {
          type: 'string',
          maxLength: 120,
          description: 'Optional short scope label in the user language.',
        },
      },
    },
    checkPermissions: async (ctx) => requireSignedInUser(ctx),
    validateInput: (_ctx, input) => {
      if (
        input.currentVo2Max &&
        (input.source !== 'METRICS' ||
          input.presentation !== 'SUMMARY' ||
          !Array.isArray(input.measures) ||
          input.measures.length !== 1 ||
          input.measures[0] !== 'VO2_MAX' ||
          input.metricSource != null)
      ) {
        return aiToolError(
          'Current VO2 max requires a VO2_MAX-only METRICS summary',
          'INVALID_INPUT',
        );
      }
      return validateTrainingQuery(input);
    },
    summarizeForModel: ({ output }) => {
      const projectionMeta = {
        cardPresented: output.cardPresented ?? !output.cardSuppressedReason,
        ...(output.cardSuppressedReason
          ? { cardSuppressedReason: output.cardSuppressedReason }
          : {}),
        ...(output.resolvedRange
          ? { resolvedRange: output.resolvedRange }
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
      if (output.schemaVersion === 2) {
        return {
          epistemic: buildCompactEpistemicHeader({
            tier: 'FACT_DB',
            source: 'TRAINING_EXPLORATION',
            confidence: 'HIGH',
          }),
          ...summarizeExploration(output),
          ...projectionMeta,
        };
      }
      const totalCount = output.rows.length;
      const slicedRows = output.rows.slice(0, 24);
      const returnedCount = slicedRows.length;
      const truncated = totalCount > returnedCount;
      return {
        epistemic: buildCompactEpistemicHeader({
          tier: 'FACT_DB',
          source: 'DB_AGGREGATE',
          confidence: 'HIGH',
          truncation: truncated
            ? { total: totalCount, returned: returnedCount, truncated: true }
            : null,
        }),
        title: output.title,
        view: output.view,
        viewAdjustmentReason: output.viewAdjustmentReason,
        summary: output.summary,
        provenance: output.provenance,
        rowCount: totalCount,
        totalCount,
        returnedCount,
        truncated,
        hasMore: truncated,
        rows: slicedRows,
        ...projectionMeta,
      };
    },
    execute: async (ctx, input) => {
      const observedAt = (ctx.currentTurnStartedAt ?? new Date()).toISOString();
      if (isExplorationQuery(input)) {
        const horizon =
          input.source === 'ZONE_DISTRIBUTION' && input.from && input.to
            ? resolveMetricHorizon({
                archetype: 'zone_distribution',
                metricKey:
                  input.zoneType === 'POWER'
                    ? 'powerZonesCycling'
                    : input.zoneType === 'PACE'
                      ? 'paceZonesRun'
                      : 'hrZones',
                from: input.from,
                to: input.to,
                lang: ctx.lang,
              })
            : input.source === 'POWER_DURATION' && input.from && input.to
              ? resolveMetricHorizon({
                  archetype: 'curve_profile',
                  metricKey: 'powerCurve',
                  from: input.from,
                  to: input.to,
                  lang: ctx.lang,
                })
              : null;

        const chart = await queryTrainingExploration(ctx, input);
        const rawUnitSystem =
          input.source === 'ZONE_DISTRIBUTION' &&
          typeof ctx.userService?.getUnitSystem === 'function' &&
          ctx.session?.user?.id
            ? await ctx.userService.getUnitSystem(ctx.session.user.id)
            : 'METRIC';
        const metricCard = projectExplorationCard({
          chart,
          horizon,
          lang: ctx.lang,
          observedAt,
          unitSystem: rawUnitSystem === 'IMPERIAL' ? 'imperial' : 'metric',
        });
        const meta = buildModelSummaryMeta({
          card: metricCard,
          horizon,
        });

        if (
          input.presentation === 'SUMMARY' &&
          ['ZONE_DISTRIBUTION', 'POWER_DURATION'].includes(input.source)
        ) {
          const highlights = chart.panels
            .flatMap((panel) =>
              panel.series.flatMap((series) => {
                const points = series.points.filter(
                  (point) => point.y !== null,
                );
                const selected =
                  input.source === 'POWER_DURATION'
                    ? points.filter(
                        (point) => point.x === 300 || point.x === 1200,
                      )
                    : points.reduce<typeof points>(
                        (top, candidate) =>
                          !top.length || candidate.y! > top[0].y!
                            ? [candidate]
                            : top,
                        [],
                      );
                return selected.map((point) => ({
                  label: [
                    panel.label,
                    series.label,
                    input.source === 'POWER_DURATION'
                      ? `${point.x / 60} min`
                      : panel.x.categories?.[point.x],
                  ]
                    .filter(Boolean)
                    .join(' · '),
                  value: point.y!,
                  unit: panel.y.unit,
                }));
              }),
            )
            .slice(0, 8);
          return {
            ...chart,
            panels: [],
            detail: chart.notes.includes('NO_DATA') ? undefined : true,
            highlights,
            observedAt,
            ...meta,
            ...(metricCard ? { metricCard } : {}),
          };
        }

        return {
          ...chart,
          ...meta,
          ...(metricCard ? { metricCard } : {}),
        };
      }

      const isPmcDual =
        input.source === 'PMC' &&
        input.groupBy !== 'SPORT' &&
        input.measures.some((m) => m === 'CTL' || m === 'ATL' || m === 'TSB');
      const horizon = resolveMetricHorizon({
        archetype: isPmcDual ? 'dual_panel_pmc' : 'time_series_metric',
        metricKey: isPmcDual ? 'pmcCombined' : (input.measures[0] ?? 'load'),
        from: input.from,
        to: input.to,
        lang: ctx.lang,
        requestedGranularity:
          input.groupBy === 'DAY' ||
          input.groupBy === 'WEEK' ||
          input.groupBy === 'MONTH'
            ? input.groupBy
            : undefined,
      });

      const resolvedGroupBy =
        input.groupBy === 'DAY' ||
        input.groupBy === 'WEEK' ||
        input.groupBy === 'MONTH'
          ? horizon.suppressed
            ? 'MONTH'
            : horizon.granularity === 'MONTH'
              ? 'MONTH'
              : horizon.granularity === 'WEEK'
                ? 'WEEK'
                : input.groupBy
          : input.groupBy;

      const current = input.currentVo2Max
        ? (
            await ctx.coachTools.metricCurrent(ctx, { metrics: ['vo2Max'] })
          ).items.find((metric) => metric && 'effectiveCurrent' in metric)
        : undefined;

      const query: TrainingAnalysisQuery = {
        source: input.source,
        from: input.from,
        to: input.to,
        groupBy: resolvedGroupBy,
        measures: input.measures,
        sportTypes: input.sportTypes,
        metricSource:
          current && 'effectiveSource' in current
            ? (current.effectiveSource ?? 'ESTIMATED')
            : input.metricSource,
        limit: input.limit,
      };
      const dataset = await ctx.coachTools.trainingAggregate(ctx, query);
      const title =
        String(input.title ?? '')
          .trim()
          .slice(0, 80) || publicRuntimeText(ctx.lang, 'trainingAnalysis');
      const subtitle =
        String(input.subtitle ?? '')
          .trim()
          .slice(0, 120) || undefined;

      const visualization = buildTrainingVisualization({
        dataset,
        intent: input.intent,
        preferredView: input.preferredView,
        title,
        subtitle,
      });

      const metricCard = projectTrainingDatasetCard({
        dataset,
        horizon,
        title,
        subtitle,
        lang: ctx.lang,
        observedAt,
        toolName: 'present_training_visualization',
      });
      const meta = buildModelSummaryMeta({
        card: metricCard,
        horizon,
      });

      const effective =
        current && 'effectiveCurrent' in current ? current : null;
      const observationDate =
        effective?.effectiveRecordedAt ??
        (input.currentVo2Max
          ? dataset.rows.filter((row) => row.values.VO2_MAX != null).at(-1)?.end
          : undefined);

      if (input.presentation === 'SUMMARY') {
        return {
          ...visualization,
          summary: effective
            ? {
                ...visualization.summary,
                VO2_MAX:
                  effective.effectiveCurrent ?? visualization.summary.VO2_MAX,
              }
            : visualization.summary,
          view: 'METRIC_STRIP',
          rows: [],
          detail:
            (dataset.query.source === 'METRICS' &&
              dataset.query.measures.length === 1 &&
              dataset.query.measures[0] === 'VO2_MAX') ||
            (dataset.rows.length &&
              dataset.query.measures.some(
                (measure) => dataset.summary[measure] != null,
              ))
              ? { limit: dataset.query.limit }
              : undefined,
          observedAt,
          observationDate: observationDate ?? undefined,
          ...meta,
          ...(metricCard ? { metricCard } : {}),
        };
      }

      return {
        ...visualization,
        ...meta,
        ...(metricCard ? { metricCard } : {}),
      };
    },
  });
