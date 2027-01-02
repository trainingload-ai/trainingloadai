import type { CoachMetricCardPayload } from '@shared/coach-metric-card';
import {
  aiToolError,
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import { SportType } from '@prisma/client';
import {
  formatPaceFromSpeedMps,
  type PaceUnitSystem,
} from '../pace-zone-formatting';

type Output = {
  kind: 'profile_zones';
  sportType?: string;
  timezone?: string | null;
  unitSystem?: PaceUnitSystem;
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
  tpDisplayPace?: string | null;
  cs?: number | null;
  csDisplayPace?: string | null;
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
          'Deprecated no-op. Threshold summary strip JSON cards are retired; summarize thresholds in prose or use profile.zone_ranges for zone boundaries.',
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
    const { metricCard: _retiredMetricCard, ...rest } = output;
    void _retiredMetricCard;
    const sport = output.sportType ?? input.sportType ?? SportType.RUN;
    const unitSystem = output.unitSystem ?? 'METRIC';
    const tpDisplayPace =
      output.tpDisplayPace ??
      (typeof output.tp === 'number' && output.tp > 0
        ? (formatPaceFromSpeedMps(output.tp, sport, unitSystem) ?? null)
        : null);
    const csDisplayPace =
      output.csDisplayPace ??
      (typeof output.cs === 'number' && output.cs > 0
        ? (formatPaceFromSpeedMps(output.cs, sport, unitSystem) ?? null)
        : null);
    return {
      ...rest,
      ...(tpDisplayPace ? { tpDisplayPace } : {}),
      ...(csDisplayPace ? { csDisplayPace } : {}),
      cardPresented: false,
    };
  },
  execute: async (ctx, { sportType }) => {
    const data = await ctx.coachTools.zonesProfile(ctx, { sportType });
    return { kind: 'profile_zones' as const, ...data };
  },
});
