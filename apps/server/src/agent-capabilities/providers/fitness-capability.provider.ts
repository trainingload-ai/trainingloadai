import { Injectable } from '@nestjs/common';
import { SportType, UserFitnessMetricType } from '@prisma/client';
import { z } from 'zod';
import { PaceService } from '@/api/pace/pace.service';
import { UserService } from '@/api/user/user.service';
import { MCP_SCOPE } from '@/oauth/oauth-scopes';
import type { UserZoneSetting } from '@/utils/zones';
import type {
  AgentCapabilityDefinition,
  AgentCapabilityProvider,
} from '../capability.types';

const date = z.string().date();
const sportType = z.enum(['RUN', 'CYCLING', 'SWIM']);
const metricType = z.enum([
  'CP',
  'W_PRIME',
  'FTP',
  'MAX_HR',
  'RESTING_HR',
  'LTHR',
  'AET_HR',
  'CS',
  'TP',
  'AET_PACE',
  'VO2_MAX',
  'P_MAX',
]);
const rangeShape = { from: date, to: date };
const boundedYearRange = z
  .object(rangeShape)
  .strict()
  .refine((value) => value.from <= value.to, 'from must not be later than to')
  .refine(
    (value) =>
      new Date(`${value.to}T00:00:00Z`).getTime() -
        new Date(`${value.from}T00:00:00Z`).getTime() <=
      365 * 86_400_000,
    'range cannot exceed 366 days',
  );

const trendInput = boundedYearRange.safeExtend({
  metric: metricType,
  sportType: sportType.default('RUN'),
  source: z.enum(['ESTIMATED', 'AUTO', 'MANUAL']).default('ESTIMATED'),
  limit: z.number().int().min(1).max(366).default(180),
});
const trendOutput = z.object({
  range: z.object(rangeShape),
  metric: metricType,
  sportType: sportType.nullable(),
  source: z.enum(['ESTIMATED', 'AUTO', 'MANUAL']),
  unit: z.string(),
  points: z
    .array(
      z.object({
        recordedAt: z.string().datetime({ offset: true }),
        value: z.number().finite(),
        secondaryValue: z.number().finite().nullable(),
      }),
    )
    .max(366),
  truncated: z.boolean(),
});

const METERS_PER_MILE = 1609.344;
const METERS_PER_100YD = 91.44;
const MPS_TO_KMH = 3.6;
const MPS_TO_MPH = MPS_TO_KMH / 1.609344;
const PACE_ZONE_SEMANTICS = 'LOWER_VALUE_IS_FASTER' as const;

function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function formatMmSs(totalSeconds: number): string | undefined {
  if (!isPositiveFinite(totalSeconds)) return undefined;
  const rounded = Math.round(totalSeconds);
  const minutes = Math.floor(rounded / 60);
  const seconds = rounded % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function formatPaceRange(
  minSecPerMeter: number | null | undefined,
  maxSecPerMeter: number | null | undefined,
  distanceMeters: number,
  unitSuffix: string,
): { faster?: string; slower?: string; range?: string } {
  const fastText = isPositiveFinite(minSecPerMeter)
    ? formatMmSs(minSecPerMeter * distanceMeters)
    : undefined;
  const slowText = isPositiveFinite(maxSecPerMeter)
    ? formatMmSs(maxSecPerMeter * distanceMeters)
    : undefined;
  const faster = fastText ? `${fastText}${unitSuffix}` : undefined;
  const slower = slowText ? `${slowText}${unitSuffix}` : undefined;
  const range =
    fastText && slowText
      ? `${fastText}–${slowText}${unitSuffix}`
      : faster
        ? `≥ ${faster}`
        : slower
          ? `≤ ${slower}`
          : undefined;
  return { faster, slower, range };
}

function formatSpeedRange(
  minSecPerMeter: number | null | undefined,
  maxSecPerMeter: number | null | undefined,
  factor: number,
  unit: string,
): { faster?: string; slower?: string; range?: string } {
  const fasterVal = isPositiveFinite(minSecPerMeter)
    ? (factor / minSecPerMeter).toFixed(1)
    : undefined;
  const slowerVal = isPositiveFinite(maxSecPerMeter)
    ? (factor / maxSecPerMeter).toFixed(1)
    : undefined;
  const faster = fasterVal ? `${fasterVal} ${unit}` : undefined;
  const slower = slowerVal ? `${slowerVal} ${unit}` : undefined;
  const range =
    slowerVal && fasterVal
      ? `${slowerVal}–${fasterVal} ${unit}`
      : slower
        ? `≥ ${slower}`
        : faster
          ? `≤ ${faster}`
          : undefined;
  return { faster, slower, range };
}

function paceConversionRule(sportType: 'RUN' | 'CYCLING' | 'SWIM'): string {
  if (sportType === 'SWIM') {
    return 'sec_per_100m = seconds_per_meter * 100 (DO NOT invert 1/x); Z1 is slowest, Z5 is fastest';
  }
  if (sportType === 'CYCLING') {
    return 'km_per_hour = 3.6 / seconds_per_meter; lower seconds_per_meter is faster (Z1 is slowest, Z5 is fastest)';
  }
  return 'sec_per_km = seconds_per_meter * 1000 (DO NOT invert 1/x); Z1 is slowest, Z5 is fastest';
}

function formatPaceZoneFields(
  sportType: 'RUN' | 'CYCLING' | 'SWIM',
  minSecPerMeter: number | null | undefined,
  maxSecPerMeter: number | null | undefined,
) {
  if (sportType === 'CYCLING') {
    const kmh = formatSpeedRange(
      minSecPerMeter,
      maxSecPerMeter,
      MPS_TO_KMH,
      'km/h',
    );
    const mph = formatSpeedRange(
      minSecPerMeter,
      maxSecPerMeter,
      MPS_TO_MPH,
      'mph',
    );
    return {
      ...(kmh.faster ? { fasterBoundFormatted: kmh.faster } : {}),
      ...(kmh.slower ? { slowerBoundFormatted: kmh.slower } : {}),
      ...(kmh.range ? { displayRange: kmh.range } : {}),
      ...(kmh.faster ? { fasterSpeedKmh: kmh.faster } : {}),
      ...(kmh.slower ? { slowerSpeedKmh: kmh.slower } : {}),
      ...(kmh.range ? { speedRangeKmh: kmh.range } : {}),
      ...(mph.range ? { speedRangeMph: mph.range } : {}),
    };
  }
  if (sportType === 'SWIM') {
    const metric = formatPaceRange(minSecPerMeter, maxSecPerMeter, 100, '/100m');
    const imperial = formatPaceRange(
      minSecPerMeter,
      maxSecPerMeter,
      METERS_PER_100YD,
      '/100yd',
    );
    return {
      ...(metric.faster ? { fasterBoundFormatted: metric.faster } : {}),
      ...(metric.slower ? { slowerBoundFormatted: metric.slower } : {}),
      ...(metric.range ? { displayRange: metric.range } : {}),
      ...(metric.faster ? { fasterPacePer100m: metric.faster } : {}),
      ...(metric.slower ? { slowerPacePer100m: metric.slower } : {}),
      ...(metric.range ? { paceRangePer100m: metric.range } : {}),
      ...(imperial.range ? { paceRangePer100yd: imperial.range } : {}),
    };
  }
  const metric = formatPaceRange(minSecPerMeter, maxSecPerMeter, 1000, '/km');
  const imperial = formatPaceRange(
    minSecPerMeter,
    maxSecPerMeter,
    METERS_PER_MILE,
    '/mi',
  );
  return {
    ...(metric.faster ? { fasterBoundFormatted: metric.faster } : {}),
    ...(metric.slower ? { slowerBoundFormatted: metric.slower } : {}),
    ...(metric.range ? { displayRange: metric.range } : {}),
    ...(metric.faster ? { fasterPacePerKm: metric.faster } : {}),
    ...(metric.slower ? { slowerPacePerKm: metric.slower } : {}),
    ...(metric.range ? { paceRangePerKm: metric.range } : {}),
    ...(imperial.range ? { paceRangePerMi: imperial.range } : {}),
  };
}

const zonesInput = z.object({ sportType: sportType.default('RUN') }).strict();
const zone = z.object({
  order: z.number().int().nonnegative(),
  name: z.string(),
  minimum: z.number().finite().nullable(),
  maximum: z.number().finite().nullable(),
  fasterBoundFormatted: z.string().optional(),
  slowerBoundFormatted: z.string().optional(),
  displayRange: z.string().optional(),
  fasterPacePerKm: z.string().optional(),
  slowerPacePerKm: z.string().optional(),
  paceRangePerKm: z.string().optional(),
  paceRangePerMi: z.string().optional(),
  fasterPacePer100m: z.string().optional(),
  slowerPacePer100m: z.string().optional(),
  paceRangePer100m: z.string().optional(),
  paceRangePer100yd: z.string().optional(),
  fasterSpeedKmh: z.string().optional(),
  slowerSpeedKmh: z.string().optional(),
  speedRangeKmh: z.string().optional(),
  speedRangeMph: z.string().optional(),
});
const zoneSetting = z.object({
  type: z.enum(['HEART_RATE', 'PACE', 'POWER']),
  unit: z.string(),
  configured: z.boolean(),
  source: z.enum(['custom', 'derived', 'none']),
  model: z.string().nullable(),
  benchmark: z.string().nullable(),
  paceSemantics: z.literal(PACE_ZONE_SEMANTICS).optional(),
  conversionRule: z.string().optional(),
  zones: z.array(zone).max(12),
});
const zonesOutput = z.object({
  sportType,
  settings: z.array(zoneSetting).length(3),
});

const bestsInput = boundedYearRange.safeExtend({
  sportType: sportType.default('RUN'),
  mode: z.enum(['distance', 'time']).default('distance'),
  targets: z
    .array(z.number().finite().positive().max(500_000))
    .min(1)
    .max(12)
    .optional(),
  limitPerTarget: z.number().int().min(1).max(3).default(1),
});
const bestResult = z.object({
  paceSeconds: z.number().finite().positive(),
  timeSeconds: z.number().finite().positive(),
  paceBaseMeters: z.number().finite().positive(),
  activityHashId: z.string().nullable(),
  activityTime: z.string().datetime({ offset: true }).nullable(),
});
const bestsOutput = z.object({
  range: z.object(rangeShape),
  sportType,
  mode: z.enum(['distance', 'time']),
  targets: z
    .array(
      z.object({
        key: z.string(),
        results: z.array(bestResult).max(3),
      }),
    )
    .max(12),
});

@Injectable()
export class FitnessCapabilityProvider implements AgentCapabilityProvider {
  constructor(
    private readonly users: UserService,
    private readonly pace: PaceService,
  ) {}

  definitions(): AgentCapabilityDefinition[] {
    return [this.fitnessTrends(), this.trainingZones(), this.personalBests()];
  }

  private fitnessTrends(): AgentCapabilityDefinition<
    typeof trendInput,
    typeof trendOutput
  > {
    return {
      name: 'get_fitness_trends',
      title: 'Get fitness metric trends',
      description:
        'Read a bounded history for one athlete fitness metric and one explicit source track. Estimated values are advisory; AUTO or MANUAL values are profile records.',
      inputSchema: trendInput,
      outputSchema: trendOutput,
      requiredScopes: [MCP_SCOPE.PROFILE_READ],
      execute: async (context, input) => {
        const metric = input.metric as UserFitnessMetricType;
        const normalizedSport =
          metric === UserFitnessMetricType.VO2_MAX
            ? SportType.UNKNOWN
            : (input.sportType as SportType);
        const result = await this.users.listFitnessMetricTrendForMcp({
          userId: context.userId,
          type: metric,
          sportType: normalizedSport,
          source: input.source,
          from: new Date(`${input.from}T00:00:00.000Z`),
          to: new Date(`${input.to}T23:59:59.999Z`),
          limit: input.limit,
        });
        return {
          range: { from: input.from, to: input.to },
          metric: input.metric,
          sportType:
            normalizedSport === SportType.UNKNOWN ? null : input.sportType,
          source: input.source,
          unit: this.metricUnit(metric),
          points: result.items.map((item) => ({
            recordedAt: item.recordedAt.toISOString(),
            value: item.value,
            secondaryValue: item.value2 ?? null,
          })),
          truncated: result.truncated,
        };
      },
    };
  }

  private trainingZones(): AgentCapabilityDefinition<
    typeof zonesInput,
    typeof zonesOutput
  > {
    return {
      name: 'get_training_zones',
      title: 'Get training zones',
      description:
        'Read the athlete current resolved heart-rate, pace, and power zones, including whether each setting is custom, derived, or unavailable. For PACE zones, minimum/maximum are in seconds_per_meter where lower values are faster (Z1 slowest, Z5 fastest; do not invert 1/x); quote the pre-formatted pace/speed fields directly.',
      inputSchema: zonesInput,
      outputSchema: zonesOutput,
      requiredScopes: [MCP_SCOPE.PROFILE_READ],
      execute: async (context, input) => {
        const sport = input.sportType as SportType;
        const profile = await this.users.getComposedUserProfile(
          context.userId,
          sport,
        );
        const [status, heartRate, pace, power] = await Promise.all([
          this.users.getZoneSourceStatus(context.userId, sport, profile),
          this.users.getHeartRateZoneSetting(context.userId, sport, profile),
          this.users.getPaceZoneSettingResolved(context.userId, sport, profile),
          this.users.getPowerZoneSettingResolved(context.userId, sport, {
            FTP: profile?.ftp,
            CP: profile?.cp,
            powerZoneModel: profile?.powerZoneModel,
          }),
        ]);
        return {
          sportType: input.sportType,
          settings: [
            this.zone(
              'HEART_RATE',
              'bpm',
              status.heartRate,
              heartRate,
              input.sportType,
            ),
            this.zone(
              'PACE',
              'seconds_per_meter',
              status.pace,
              pace,
              input.sportType,
            ),
            this.zone('POWER', 'watts', status.power, power, input.sportType),
          ],
        };
      },
    };
  }

  private personalBests(): AgentCapabilityDefinition<
    typeof bestsInput,
    typeof bestsOutput
  > {
    return {
      name: 'get_personal_bests',
      title: 'Get personal bests',
      description:
        'Read processed best performances for standard or custom distance/time targets within a bounded date range. No route or raw sensor data is returned.',
      inputSchema: bestsInput,
      outputSchema: bestsOutput,
      requiredScopes: [MCP_SCOPE.ACTIVITY_READ],
      execute: async (context, input) => {
        const response = await this.pace.getDistancePerformanceByRanges(
          context.userId,
          input.sportType as SportType,
          [{ start: input.from, end: input.to }],
          input.targets,
          input.mode,
          input.limitPerTarget,
        );
        const first = response[0];
        const targetKeys = input.targets
          ? input.targets.map((target) =>
              input.mode === 'time' ? `${target}s` : String(target),
            )
          : Object.keys(first?.topValues ?? first?.values ?? {});
        return {
          range: { from: input.from, to: input.to },
          sportType: input.sportType,
          mode: input.mode,
          targets: targetKeys.slice(0, 12).map((key) => ({
            key,
            results: (first?.topValues?.[key] ?? []).map((result) => ({
              paceSeconds: result.paceSec,
              timeSeconds: result.timeSec,
              paceBaseMeters:
                result.paceBaseM ??
                (input.sportType === SportType.SWIM ? 100 : 1000),
              activityHashId: result.activityId ?? null,
              activityTime: result.activityTime ?? null,
            })),
          })),
        };
      },
    };
  }

  private metricUnit(metric: UserFitnessMetricType) {
    if (['CP', 'FTP', 'P_MAX'].includes(metric)) return 'watts';
    if (metric === UserFitnessMetricType.W_PRIME) return 'joules';
    if (['MAX_HR', 'RESTING_HR', 'LTHR', 'AET_HR'].includes(metric)) {
      return 'bpm';
    }
    if (metric === UserFitnessMetricType.AET_PACE) {
      return 'seconds_per_kilometer';
    }
    if (
      metric === UserFitnessMetricType.CS ||
      metric === UserFitnessMetricType.TP
    ) {
      return 'meters_per_second';
    }
    return 'milliliters_per_kilogram_per_minute';
  }

  private zone(
    type: 'HEART_RATE' | 'PACE' | 'POWER',
    unit: string,
    status: { configured: boolean; source: 'custom' | 'derived' | 'none' },
    setting: UserZoneSetting,
    sportType: 'RUN' | 'CYCLING' | 'SWIM',
  ) {
    return {
      type,
      unit,
      configured: status.configured,
      source: status.source,
      model: setting.model ?? null,
      benchmark: setting.benchmark ? String(setting.benchmark) : null,
      ...(type === 'PACE'
        ? {
            paceSemantics: PACE_ZONE_SEMANTICS,
            conversionRule: paceConversionRule(sportType),
          }
        : {}),
      zones: setting.zones.slice(0, 12).map((item, index) => ({
        order: item.order ?? index + 1,
        name: item.name,
        minimum: item.min ?? null,
        maximum: item.max ?? null,
        ...(type === 'PACE'
          ? formatPaceZoneFields(sportType, item.min, item.max)
          : {}),
      })),
    };
  }
}
