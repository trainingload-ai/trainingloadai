import { SportType, ZoneType } from '@prisma/client';
import type { CoachMetricCardPayload } from '@shared/coach-metric-card';
import type { RunPaceBenchmarkConflict } from '@/api/user/composed-user-profile';
import {
  validateZoneOverrideInput,
  type HypotheticalZonePreview,
  type ResolvedZoneAnchorEnvelopeItem,
  type ZoneOverrideInput,
} from '@/api/user/resolved-zones.query';
import {
  aiToolError,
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
import {
  buildCompactEpistemicHeader,
  deriveEpistemicConfidenceFromSource,
  formatCompactAnchorString,
} from '../epistemic-header';

type FocusMetric = 'pace' | 'heartRate' | 'power';

type Input = {
  sportType?: string;
  /** Optional: which intensity tab the UI should open first when multiple metrics exist. */
  focusMetric?: FocusMetric;
  presentCard?: boolean;
  /**
   * Optional read-only what-if override using explicit unit-suffixed fields.
   * Never writes to the database and suppresses persistent settings cards.
   */
  override?: ZoneOverrideInput;
};

type ZoneItem = {
  order: number;
  name?: string;
  min?: number;
  max?: number;
  color?: string;
  displayRange?: string;
  percentRange?: string;
  formulaNote?: string;
};

type Output = {
  kind: 'profile_zone_ranges';
  sportType: string;
  focusMetric?: FocusMetric;
  isOverridePreview?: boolean;
  overrideApplied?: ZoneOverrideInput;
  anchors?: {
    pace: ResolvedZoneAnchorEnvelopeItem | null;
    heartRate: ResolvedZoneAnchorEnvelopeItem | null;
    power: ResolvedZoneAnchorEnvelopeItem | null;
  };
  hypotheticalPreviews?: HypotheticalZonePreview[];
  pace: {
    basis?: CoachZoneBasis;
    configured: boolean;
    benchmark?: string | null;
    benchmarkConflict?: RunPaceBenchmarkConflict;
    paceSemantics?: typeof PACE_ZONE_SEMANTICS;
    preferredUnitSystem?: PaceUnitSystem;
    swimPoolLengthUnit?: 'METER' | 'YARD';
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

function resolveOverrideSport(raw?: string): SportType | null {
  const value = String(raw ?? '')
    .trim()
    .toUpperCase();
  if (!value) return SportType.RUN;
  if (value === 'RUN' || value === 'RUNNING') return SportType.RUN;
  if (value === 'CYCLING' || value === 'CYCLE' || value === 'BIKE') {
    return SportType.CYCLING;
  }
  if (value === 'SWIM' || value === 'SWIMMING') return SportType.SWIM;
  return null;
}

export const zoneRangesProfileTool: AiToolDef<Input, Output> = buildAiTool({
  name: 'profile.zone_ranges',
  aliases: ['profile.zones.ranges', 'zone_ranges'],
  description:
    'Fetch resolved pace/heart-rate/power boundaries and their authoritative basis, or preview deterministic read-only what-if zones via optional `override` (using explicit unit-suffixed fields like ftpWatts, thresholdPaceSecPerKm, thresholdPaceSecPer100m, thresholdSpeedMps, paceText, maxHrBpm, restingHrBpm, lthrBpm — never unitless thresholdPace; zero database writes). Saved/custom zone counts do not identify a named model. For pace zones, always quote the pre-formatted displayRange / paceRangePerKm / paceRangePerMi directly and never invert pace bounds (Z1 is slowest, Z5 is fastest).',
  cost: 'low',
  searchHint:
    'resolved pace heart-rate power zone ranges preview what-if override',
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
          'Set true ONLY when the athlete explicitly asks to view their live zone boundaries card. Ignored when `override` is provided.',
      },
      override: {
        type: 'object',
        additionalProperties: false,
        description:
          'Optional read-only what-if threshold override for deterministic zone preview (zero database writes). Use explicit unit-suffixed fields only; provide at most one pace/speed field and match sportType.',
        properties: {
          ftpWatts: {
            type: 'number',
            description: 'Hypothetical FTP in watts (CYCLING or RUN).',
          },
          cpWatts: {
            type: 'number',
            description:
              'Hypothetical Critical Power in watts (CYCLING or RUN).',
          },
          thresholdPaceSecPerKm: {
            type: 'number',
            description:
              'Hypothetical RUN threshold pace in seconds per km (e.g. 280 for 4:40/km). Mutually exclusive with other pace/speed fields.',
          },
          thresholdPaceSecPer100m: {
            type: 'number',
            description:
              'Hypothetical SWIM threshold pace in seconds per 100m (e.g. 100 for 1:40/100m). Mutually exclusive with other pace/speed fields.',
          },
          thresholdPaceSecPer100yd: {
            type: 'number',
            description:
              'Hypothetical SWIM threshold pace in seconds per 100yd (e.g. 95 for 1:35/100yd). Mutually exclusive with other pace/speed fields.',
          },
          thresholdSpeedMps: {
            type: 'number',
            description:
              'Hypothetical threshold speed in meters per second (RUN or SWIM). Mutually exclusive with other pace/speed fields.',
          },
          paceText: {
            type: 'string',
            description:
              'Hypothetical human pace string with unit suffix (e.g. "4:40/km", "7:30/mi", "1:40/100m", "1:35/100yd"). Mutually exclusive with other pace/speed fields.',
          },
          maxHrBpm: {
            type: 'number',
            description: 'Hypothetical max heart rate in bpm.',
          },
          restingHrBpm: {
            type: 'number',
            description: 'Hypothetical resting heart rate in bpm.',
          },
          lthrBpm: {
            type: 'number',
            description: 'Hypothetical lactate threshold heart rate in bpm.',
          },
          vo2maxMlKgMin: {
            type: 'number',
            description:
              'Hypothetical running aerobic fitness score in ml/kg/min for RUN pace zones.',
          },
          model: {
            type: 'string',
            enum: [
              'FRIEL',
              'DANIELS',
              'CS',
              'VANCE',
              'STRYD',
              'MHR',
              'KARVONEN',
            ],
            description:
              'Optional zone model to preview (e.g. FRIEL, DANIELS, CS, VANCE, STRYD, MHR, KARVONEN).',
          },
        },
      },
    },
  },
  validateInput: (_ctx, input) => {
    if (input?.override === undefined) return { ok: true };
    const sport = resolveOverrideSport(input.sportType);
    if (!sport) {
      return aiToolError(
        `Unsupported sportType "${input.sportType}" for zone override. Use RUN, CYCLING, or SWIM.`,
        'INVALID_INPUT',
      );
    }
    const validation = validateZoneOverrideInput(sport, input.override);
    if (validation.ok === false) {
      return aiToolError(validation.error, validation.code);
    }
    return { ok: true };
  },
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  summarizeForModel: ({ input, output }) => {
    const {
      metricCard,
      pace,
      anchors,
      hypotheticalPreviews,
      unitHints,
      ...rest
    } = output;
    const unitSystem: PaceUnitSystem = pace.preferredUnitSystem ?? 'METRIC';
    const swimPoolLengthUnit = pace.swimPoolLengthUnit;
    const summarizeAnchorMetadata = (
      item: ResolvedZoneAnchorEnvelopeItem | null | undefined,
    ) => {
      if (!item) return null;
      const { levels: _omittedLevels, ...meta } = item;
      return meta;
    };
    const sanitizedAnchors = anchors
      ? {
          pace: summarizeAnchorMetadata(anchors.pace),
          heartRate: summarizeAnchorMetadata(anchors.heartRate),
          power: summarizeAnchorMetadata(anchors.power),
        }
      : undefined;
    const sanitizedHypotheticalPreviews = hypotheticalPreviews?.map(
      (preview) =>
        preview.zoneType === ZoneType.PACE
          ? {
              ...preview,
              levels: preview.levels.map(
                ({ min: _min, max: _max, ...level }) => level,
              ),
            }
          : preview,
    );
    const primaryAnchor =
      (output.focusMetric === 'power'
        ? anchors?.power
        : output.focusMetric === 'heartRate'
          ? anchors?.heartRate
          : output.focusMetric === 'pace'
            ? anchors?.pace
            : null) ??
      (output.recommendedMetric === 'power'
        ? anchors?.power
        : output.recommendedMetric === 'heartRate'
          ? anchors?.heartRate
          : output.recommendedMetric === 'pace'
            ? anchors?.pace
            : null) ??
      anchors?.pace ??
      anchors?.power ??
      anchors?.heartRate ??
      null;
    const anchorSource = output.isOverridePreview
      ? 'WHAT_IF_OVERRIDE'
      : (primaryAnchor?.benchmarkSource ??
        (primaryAnchor?.source === 'explicit'
          ? 'CUSTOM'
          : primaryAnchor?.source === 'default'
            ? 'MANUAL'
            : primaryAnchor?.source === 'auto_estimated'
              ? 'AUTO'
              : undefined));
    const epistemic = buildCompactEpistemicHeader({
      tier: primaryAnchor ? 'DERIVED_FROM_ANCHOR' : 'UNVERIFIED_MISSING',
      source: anchorSource,
      basis: primaryAnchor?.benchmark ?? primaryAnchor?.model ?? undefined,
      confidence: primaryAnchor
        ? deriveEpistemicConfidenceFromSource({ source: anchorSource })
        : 'LOW',
      anchor: primaryAnchor
        ? formatCompactAnchorString({
            metric: primaryAnchor.benchmark ?? undefined,
            value: primaryAnchor.benchmarkValue,
            unit: primaryAnchor.benchmarkUnit,
            displayValue: primaryAnchor.benchmarkDisplay,
            source: anchorSource,
          })
        : undefined,
      unitSystem,
      notLabComparable: primaryAnchor?.benchmark === 'VO2MAX',
    });
    return {
      epistemic,
      ...rest,
      ...(sanitizedAnchors ? { anchors: sanitizedAnchors } : {}),
      ...(sanitizedHypotheticalPreviews?.length
        ? { hypotheticalPreviews: sanitizedHypotheticalPreviews }
        : {}),
      unitHints: {
        ...unitHints,
        pace: 'formatted_pace (quote displayRange / paceRangePerKm / paceRangePerMi directly)',
      },
      pace: {
        ...pace,
        paceSemantics: pace.paceSemantics ?? PACE_ZONE_SEMANTICS,
        preferredUnitSystem: unitSystem,
        ...(swimPoolLengthUnit ? { swimPoolLengthUnit } : {}),
        conversionRule: pace.conversionRule ?? PACE_ZONE_CONVERSION_RULE,
        zones: pace.zones.map((zone) =>
          summarizePaceZoneForModel(zone, {
            sportType: output.sportType,
            unitSystem,
            swimPoolLengthUnit,
          }),
        ),
      },
      cardPresented: Boolean(
        !output.isOverridePreview && input.presentCard === true && metricCard,
      ),
    };
  },
  execute: async (
    ctx,
    { sportType, focusMetric: rawFocusMetric, override },
  ) => {
    const data = await ctx.coachTools.zoneRangesProfile(ctx, {
      sportType,
      ...(override ? { override } : {}),
    });
    const focusMetric = normalizeFocusMetric(rawFocusMetric);
    const isOverridePreview = Boolean(override || data.isOverridePreview);
    const observedAt = (ctx.currentTurnStartedAt ?? new Date()).toISOString();
    const resolvedUnitSystem: PaceUnitSystem =
      data.pace?.preferredUnitSystem ??
      (typeof ctx.userService?.getUnitSystem === 'function' &&
      ctx.session?.user?.id
        ? await ctx.userService.getUnitSystem(ctx.session.user.id)
        : 'METRIC');
    const metricCard = isOverridePreview
      ? null
      : projectProfileZoneRangesCard({
          output: { ...data, ...(focusMetric ? { focusMetric } : {}) },
          lang: ctx.lang,
          observedAt,
          unitSystem: resolvedUnitSystem === 'IMPERIAL' ? 'imperial' : 'metric',
        });
    return {
      kind: 'profile_zone_ranges' as const,
      ...data,
      ...(isOverridePreview ? { isOverridePreview: true } : {}),
      ...(override ? { overrideApplied: override } : {}),
      ...(focusMetric ? { focusMetric } : {}),
      ...(metricCard ? { metricCard } : {}),
    };
  },
});
