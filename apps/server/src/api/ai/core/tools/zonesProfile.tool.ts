import type { CoachMetricCardPayload } from '@shared/coach-metric-card';
import {
  aiToolError,
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import { SportType } from '@prisma/client';
import { projectProfileZonesCard } from '../coach-metric-card-projector';

type Output = {
  kind: 'profile_zones';
  timezone?: string | null;
  heartRateZoneModel?: string | null;
  paceZoneModel?: string | null;
  powerZoneModel?: string | null;
  maxHeartRate?: number | null;
  restingHeartRate?: number | null;
  lthr?: number | null;
  ftp?: number | null;
  cp?: number | null;
  vo2max?: number | null;
  tp?: number | null;
  cs?: number | null;
  weight?: number | null;
  zoneAvailability?: {
    hasHeartRateZones: boolean;
    hasPaceZones: boolean;
    hasPowerZones: boolean;
  };
  zoneStatus?: {
    heartRate: {
      configured: boolean;
      source: 'custom' | 'derived' | 'none';
      zoneCount: number;
    };
    pace: {
      configured: boolean;
      source: 'custom' | 'derived' | 'none';
      zoneCount: number;
    };
    power: {
      configured: boolean;
      source: 'custom' | 'derived' | 'none';
      zoneCount: number;
    };
  };
  metricCard?: CoachMetricCardPayload;
};

export const zonesProfileTool: AiToolDef<
  { sportType?: string; presentCard?: boolean },
  Output
> = buildAiTool({
  name: 'profile.zones',
  description:
    'Fetch sport-specific zone availability/threshold profile (defaults to RUN). For actual zone benchmark, model and automatic-update state use profile.zone_ranges; never infer a named model from zone count.',
  cost: 'low',
  searchHint: 'user zones thresholds',
  isEnabled: async (ctx) => hasSignedInUser(ctx),
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      sportType: { type: 'string', enum: Object.values(SportType) },
      presentCard: {
        type: 'boolean',
        description:
          'Set true ONLY when the athlete explicitly asks to inspect their threshold/zone summary card. Omit or set false for silent background lookups.',
      },
    },
  },
  validateInput: (_ctx, input) =>
    input.sportType !== undefined &&
    !Object.values(SportType).includes(input.sportType as SportType)
      ? aiToolError('Invalid sportType', 'INVALID_INPUT')
      : { ok: true },
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  summarizeForModel: ({ input, output }) => {
    const { metricCard, ...rest } = output;
    return {
      ...rest,
      cardPresented: Boolean(input.presentCard === true && metricCard),
    };
  },
  execute: async (ctx, { sportType }) => {
    const data = await ctx.coachTools.zonesProfile(ctx, { sportType });
    const observedAt = (ctx.currentTurnStartedAt ?? new Date()).toISOString();
    const metricCard = projectProfileZonesCard({
      output: data,
      lang: ctx.lang,
      observedAt,
    });
    return { kind: 'profile_zones' as const, ...data, metricCard };
  },
});
