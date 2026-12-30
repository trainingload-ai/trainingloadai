import type { CoachMetricCardPayload } from '@shared/coach-metric-card';
import type { RunPaceBenchmarkConflict } from '@/api/user/composed-user-profile';
import {
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import type { CoachZoneBasis } from '../coach-zone-basis';
import { projectProfileZoneRangesCard } from '../coach-metric-card-projector';
import {
  PACE_ZONE_CONVERSION_RULE,
  PACE_ZONE_SEMANTICS,
  summarizePaceZoneForModel,
  type PaceUnitSystem,
  type PaceZoneItem,
} from '../pace-zone-formatting';

type FocusMetric = 'pace' | 'heartRate' | 'power';

type Input = {
  sportType?: string;
  /** Optional: which intensity tab the UI should open first when multiple metrics exist. */
  focusMetric?: FocusMetric;
  presentCard?: boolean;
};

type ZoneItem = {
  order: number;
  name?: string;
  min?: number;
  max?: number;
  color?: string;
};

type Output = {
  kind: 'profile_zone_ranges';
  sportType: string;
  focusMetric?: FocusMetric;
  pace: {
    basis?: CoachZoneBasis;
    configured: boolean;
    benchmark?: string | null;
    benchmarkConflict?: RunPaceBenchmarkConflict;
    paceSemantics?: typeof PACE_ZONE_SEMANTICS;
    preferredUnitSystem?: PaceUnitSystem;
    conversionRule?: typeof PACE_ZONE_CONVERSION_RULE;
    zones: PaceZoneItem[];
  };
  heartRate: {
    basis?: CoachZoneBasis;
    configured: boolean;
    benchmark?: string | null;
    zones: ZoneItem[];
  };
  power: {
    basis?: CoachZoneBasis;
    configured: boolean;
    benchmark?: string | null;
    zones: ZoneItem[];
  };
  /** Sport-aware preferred metric order before availability filtering. */
  priority: FocusMetric[];
  /** Preferred metric order filtered to metrics with configured/resolved zones. */
  availablePriority: FocusMetric[];
  /** First usable metric for DSL zone targets, or null when no zones exist. */
  recommendedMetric?: FocusMetric | null;
  unitHints: {
    pace: 'sec_per_meter';
    heartRate: 'bpm';
    power: 'watt';
  };
  metricCard?: CoachMetricCardPayload;
};

function normalizeFocusMetric(raw: unknown): FocusMetric | undefined {
  if (raw === 'pace' || raw === 'heartRate' || raw === 'power') return raw;
  const s = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (s === 'pace') return 'pace';
  if (s === 'power') return 'power';
  if (s === 'heartrate' || s === 'heart_rate' || s === 'hr') {
    return 'heartRate';
  }
  return undefined;
}

export const zoneRangesProfileTool: AiToolDef<Input, Output> = buildAiTool({
  name: 'profile.zone_ranges',
  aliases: ['profile.zones.ranges', 'zone_ranges'],
  description:
    'Fetch resolved pace/heart-rate/power boundaries and their authoritative basis: explicit model, benchmark value/unit/source, current mode and auto-update setting. Saved/custom zone counts do not identify a named model. For pace zones, always quote the pre-formatted displayRange / paceRangePerKm / paceRangePerMi directly and never invert pace bounds (Z1 is slowest, Z5 is fastest).',
  cost: 'low',
  searchHint: 'resolved pace heart-rate power zone ranges',
  isEnabled: async (ctx) => hasSignedInUser(ctx),
  maxResultChars: 8_000,
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      sportType: {
        type: 'string',
        description:
          'Optional sport type for zone resolving: RUN, CYCLING, SWIM. Defaults to RUN.',
      },
      focusMetric: {
        type: 'string',
        enum: ['pace', 'heartRate', 'power'],
        description:
          'Optional: when the UI shows multiple zone types, open this tab first (e.g. match plan intensity).',
      },
      presentCard: {
        type: 'boolean',
        description:
          'Set true ONLY when the athlete explicitly asks to view their zone boundaries card. Omit or set false for silent background lookups.',
      },
    },
  },
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  summarizeForModel: ({ input, output }) => {
    const { metricCard, pace, unitHints, ...rest } = output;
    const unitSystem: PaceUnitSystem = pace.preferredUnitSystem ?? 'METRIC';
    return {
      ...rest,
      unitHints: {
        ...unitHints,
        pace: 'formatted_pace (quote displayRange / paceRangePerKm / paceRangePerMi directly)',
      },
      pace: {
        ...pace,
        paceSemantics: pace.paceSemantics ?? PACE_ZONE_SEMANTICS,
        preferredUnitSystem: unitSystem,
        conversionRule: pace.conversionRule ?? PACE_ZONE_CONVERSION_RULE,
        zones: pace.zones.map((zone) =>
          summarizePaceZoneForModel(zone, {
            sportType: output.sportType,
            unitSystem,
          }),
        ),
      },
      cardPresented: Boolean(input.presentCard === true && metricCard),
    };
  },
  execute: async (ctx, { sportType, focusMetric: rawFocusMetric }) => {
    const data = await ctx.coachTools.zoneRangesProfile(ctx, { sportType });
    const focusMetric = normalizeFocusMetric(rawFocusMetric);
    const observedAt = (ctx.currentTurnStartedAt ?? new Date()).toISOString();
    const resolvedUnitSystem: PaceUnitSystem =
      data.pace?.preferredUnitSystem ??
      (typeof ctx.userService?.getUnitSystem === 'function' &&
      ctx.session?.user?.id
        ? await ctx.userService.getUnitSystem(ctx.session.user.id)
        : 'METRIC');
    const metricCard = projectProfileZoneRangesCard({
      output: { ...data, ...(focusMetric ? { focusMetric } : {}) },
      lang: ctx.lang,
      observedAt,
      unitSystem: resolvedUnitSystem === 'IMPERIAL' ? 'imperial' : 'metric',
    });
    return {
      kind: 'profile_zone_ranges' as const,
      ...data,
      ...(focusMetric ? { focusMetric } : {}),
      ...(metricCard ? { metricCard } : {}),
    };
  },
});
