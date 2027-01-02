import type { CoachMetricCardPayload } from '@shared/coach-metric-card';
import {
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import { formatDurationHms } from '../pace-zone-formatting';

type Period = { from: string; to: string };
type Input = { periodA: Period; periodB: Period; presentCard?: boolean };

type ZoneSummary = {
  zoneType: 'HEART_RATE' | 'POWER';
  totals: Array<{
    name: string;
    duration_s: number;
    durationMin?: number;
    displayTime?: string;
    percent: number;
  }>;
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
    totalLoadPct?: number | null;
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
          'Deprecated no-op. Period comparison JSON cards are retired; present period comparisons in prose and a Markdown table.',
      },
    },
  },
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  summarizeForModel: ({ output }) => {
    const { metricCard: _retiredMetricCard, zones, delta, ...rest } = output;
    void _retiredMetricCard;
    const enrichZoneSummaries = (items?: ZoneSummary[]) =>
      items?.map((group) => ({
        ...group,
        totals: group.totals.map((item) => {
          const durationMin =
            item.durationMin ?? Number((item.duration_s / 60).toFixed(1));
          const displayTime =
            item.displayTime ?? formatDurationHms(item.duration_s);
          return {
            ...item,
            durationMin,
            ...(displayTime ? { displayTime } : {}),
          };
        }),
      }));
    const totalLoadPct =
      delta.totalLoadPct !== undefined
        ? delta.totalLoadPct
        : output.periodB.totalLoad > 0
          ? Number(
              (
                ((output.periodA.totalLoad - output.periodB.totalLoad) /
                  output.periodB.totalLoad) *
                100
              ).toFixed(1),
            )
          : null;
    return {
      ...rest,
      delta: {
        ...delta,
        totalLoadPct,
      },
      ...(zones
        ? {
            zones: {
              periodA: enrichZoneSummaries(zones.periodA) ?? [],
              periodB: enrichZoneSummaries(zones.periodB) ?? [],
            },
          }
        : {}),
      cardPresented: false,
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
    return ctx.coachTools.compareBlocks(ctx, input);
  },
});
