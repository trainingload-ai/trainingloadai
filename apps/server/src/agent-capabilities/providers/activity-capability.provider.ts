import {
  timeWindowSchema,
  distanceWindowSchema,
  activityWindowStatSchema,
  activityWindowDriftSchema,
} from '../activity/window-schemas';
import { Injectable, Optional } from '@nestjs/common';
import dayjs = require('dayjs');
import timezone = require('dayjs/plugin/timezone');
import utc = require('dayjs/plugin/utc');
import { z } from 'zod';
import {
  ActivityLoadSortLimitError,
  ActivityQueryService,
} from '@/api/activity/activity-query.service';
import { StrengthActivityService } from '@/api/activity/strength-activity.service';
import { PrismaService } from '@/prisma/prisma.service';
import { activityParquetFileDelegate } from '@/sensor/persistence/sensor-file.repository';
import { BUSINESS_ERROR_CODE } from '@/filters/business-exception/business-exception.error.codes';
import { BusinessException } from '@/filters/business-exception/business.exception';
import { MCP_SCOPE } from '@/oauth/oauth-scopes';
import { UserService } from '@/api/user/user.service';
import { addCalendarDays, assertCalendarTimeZone } from '@shared/plan-calendar';
import { isActivityTitleSource } from '@shared/activity-title';
import { resolveLocalizedActivityTitleOrNull } from '@/utils/activity-title-copy';
import { McpCursorService } from '../mcp-cursor.service';
import {
  ActivityWindowStatsService,
  computeActivityWindowStats,
} from '../activity/activity-window-stats.service';
import {
  buildActivityDataLimitation,
  dataLimitationSchema,
} from '../profile/athlete-readiness-check';
import type {
  AgentCapabilityDefinition,
  AgentCapabilityProvider,
} from '../capability.types';
import {
  CapabilityInputError,
  CapabilityNotFoundError,
} from '../capability.types';

const dateTime = z.string().datetime({ offset: true });
dayjs.extend(utc);
dayjs.extend(timezone);

const activityTimeZone = z
  .string()
  .max(80)
  .refine((value) => {
    try {
      assertCalendarTimeZone(value);
      return !/^[+-]/.test(value);
    } catch {
      return false;
    }
  }, 'Expected an IANA time zone');
const listActivitiesInputSchema = z
  .object({
    limit: z.number().int().min(1).max(20).default(10),
    cursor: z.string().min(16).max(1_024).optional(),
    sportType: z.string().trim().min(1).max(40).optional(),
    search: z.string().trim().min(1).max(120).optional(),
    day: z.iso
      .date()
      .optional()
      .describe(
        'A single local calendar day. Use instead of from/to for requests such as yesterday or November 20.',
      ),
    timezone: activityTimeZone
      .optional()
      .describe(
        'Time zone explicitly given by the user for day. Otherwise use their Trainingload.ai setting.',
      ),
    from: dateTime.optional(),
    to: dateTime.optional(),
    sortBy: z
      .enum(['startTime', 'distance', 'duration', 'load'])
      .default('startTime'),
    order: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict()
  .refine(
    (input) => !input.day || (!input.from && !input.to),
    'Use day or from/to, not both',
  )
  .refine(
    (input) => !input.timezone || Boolean(input.day),
    'timezone is only used with day',
  )
  .refine(
    (input) =>
      !input.from ||
      !input.to ||
      Date.parse(input.from) <= Date.parse(input.to),
    'from must not be later than to',
  )
  .refine((input) => {
    if (!input.from || !input.to) return true;
    return (
      new Date(input.to).getTime() - new Date(input.from).getTime() <=
      366 * 86_400_000
    );
  }, 'activity range cannot exceed 366 days');

const activityTitleSourceSchema = z.enum([
  'AUTO',
  'PROVIDER_DEFAULT',
  'PROVIDER_CUSTOM',
  'USER_CUSTOM',
]);

const linkedWorkoutSchema = z.object({
  id: z.string(),
  planId: z.string().nullable(),
  name: z.string().nullable(),
});

const activitySummarySchema = z.object({
  hashId: z.string(),
  activityName: z.string().nullable(),
  displayTitle: z.string().nullable().optional(),
  titleSource: activityTitleSourceSchema.nullable().optional(),
  linkedWorkout: linkedWorkoutSchema.nullable().optional(),
  sportType: z.string().nullable(),
  startTime: z.string().nullable(),
  durationMinutes: z.number().finite().nullable(),
  distanceKm: z.number().finite().nullable(),
  averageHeartRate: z.number().finite().nullable(),
  averagePowerWatts: z.number().finite().nullable(),
  trainingLoad: z.number().finite().nullable(),
  dataLimitation: dataLimitationSchema.nullable().optional(),
});
const listActivitiesOutputSchema = z.object({
  items: z.array(activitySummarySchema).max(20),
  nextCursor: z.string().nullable(),
  day: z.iso.date().optional(),
  timezone: z.string().optional(),
});

const getActivityInputSchema = z
  .object({ hashId: z.string().trim().min(1).max(128) })
  .strict();
const getActivityOutputSchema = z.object({
  activity: activitySummarySchema.extend({
    description: z.string().nullable(),
    elapsedMinutes: z.number().finite().nullable(),
    maximumHeartRate: z.number().finite().nullable(),
    normalizedPowerWatts: z.number().finite().nullable(),
    elevationGainMeters: z.number().finite().nullable(),
    calories: z.number().finite().nullable(),
    processingStatus: z.string().nullable(),
    sessionRpe: z.number().finite().nullable().optional(),
    weather: z
      .object({
        conditionCode: z.string().nullable(),
        temperatureC: z.number().finite().nullable(),
        apparentTemperatureC: z.number().finite().nullable(),
        humidityPct: z.number().finite().nullable(),
        windSpeedKph: z.number().finite().nullable(),
      })
      .nullable()
      .optional(),
    trainingEffect: z
      .object({
        aerobic: z.number().finite().nullable(),
        anaerobic: z.number().finite().nullable(),
        recoveryHours: z.number().finite().nullable(),
      })
      .nullable()
      .optional(),
    strength: z
      .object({
        detailsAvailability: z.enum(['RECORDED', 'UNKNOWN']),
        exerciseCount: z.number().int().nonnegative(),
        completedSets: z.number().int().nonnegative(),
        totalReps: z.number().int().nonnegative(),
        totalVolumeKg: z.number().finite().nullable(),
        exercises: z.array(
          z.object({
            name: z.string(),
            category: z.string().nullable(),
            equipment: z.string().nullable(),
            sets: z.array(
              z.object({
                setIndex: z.number().int().nonnegative(),
                status: z.string(),
                reps: z.number().int().nullable(),
                weightKg: z.number().finite().nullable(),
                durationSeconds: z.number().finite().nullable(),
                rpe: z.number().finite().nullable(),
              }),
            ),
          }),
        ),
      })
      .nullable()
      .optional(),
  }),
});
const activityZonesOutputSchema = z.object({
  hashId: z.string(),
  zones: z
    .array(
      z.object({
        zoneType: z.enum(['HEART_RATE', 'POWER', 'PACE']),
        order: z.number().int().nonnegative(),
        name: z.string().nullable(),
        durationMinutes: z.number().finite().nonnegative().nullable(),
        percent: z.number().finite().min(0).nullable(),
      }),
    )
    .max(30),
  truncated: z.boolean(),
});
const activitySplitsInputSchema = z
  .object({
    hashId: z.string().trim().min(1).max(128),
    limit: z.number().int().min(1).max(50).default(20),
    cursor: z.string().min(16).max(1_024).optional(),
  })
  .strict();
const splitSchema = z.object({
  index: z.number().int().nullable(),
  startTime: dateTime.nullable(),
  durationMinutes: z.number().finite().nonnegative().nullable(),
  elapsedMinutes: z.number().finite().nonnegative().nullable(),
  distanceKm: z.number().finite().nonnegative().nullable(),
  elevationGainMeters: z.number().finite().nullable(),
  averageSpeedMetersPerSecond: z.number().finite().nullable(),
  averageHeartRate: z.number().finite().nullable(),
  maximumHeartRate: z.number().finite().nullable(),
  averagePowerWatts: z.number().finite().nullable(),
  normalizedPowerWatts: z.number().finite().nullable(),
  averageCadence: z.number().finite().nullable(),
});
const activitySplitsOutputSchema = z.object({
  hashId: z.string(),
  items: z.array(splitSchema).max(50),
  nextCursor: z.string().nullable(),
});

const activityWindowStatsInputSchema = z
  .object({
    activityHashId: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .describe('Opaque activity hash ID.'),
    windows: z
      .array(z.union([timeWindowSchema, distanceWindowSchema]))
      .min(1)
      .max(12)
      .describe(
        '1 to 12 windows specified either by elapsed time seconds ([startSec, endSec]) or cumulative distance meters ([startMeters, endMeters]).',
      ),
    includeSampledOverview: z
      .boolean()
      .default(false)
      .describe(
        'When true, returns a downsampled non-GPS overview (<=300 points). Never returns raw 1Hz streams or GPS coordinates.',
      ),
  })
  .strict();

const activitySampledPointSchema = z.object({
  elapsedSec: z.number().finite(),
  distanceMeters: z.number().finite().nullable(),
  powerWatts: z.number().finite().nullable(),
  heartRateBpm: z.number().finite().nullable(),
  speedMps: z.number().finite().nullable(),
  cadence: z.number().finite().nullable(),
});

const activityWindowStatsOutputSchema = z.object({
  activityHashId: z.string(),
  sportType: z.string().nullable(),
  hasStreamData: z.boolean(),
  dataLimitation: dataLimitationSchema.nullable(),
  totalSamples: z.number().int().nonnegative(),
  totalDurationSec: z.number().finite().nonnegative().nullable(),
  totalDistanceMeters: z.number().finite().nonnegative().nullable(),
  windows: z.array(activityWindowStatSchema).max(12),
  drift: activityWindowDriftSchema.nullable(),
  sampledOverview: z.array(activitySampledPointSchema).max(300).optional(),
});

@Injectable()
export class ActivityCapabilityProvider implements AgentCapabilityProvider {
  constructor(
    private readonly activities: ActivityQueryService,
    private readonly cursors: McpCursorService,
    @Optional() private readonly users?: UserService,
    @Optional() private readonly strengthActivities?: StrengthActivityService,
    @Optional() private readonly prisma?: PrismaService,
    @Optional() private readonly windowStats?: ActivityWindowStatsService,
  ) {}

  definitions(): AgentCapabilityDefinition[] {
    return [
      this.listActivities(),
      this.getActivity(),
      this.getActivityZones(),
      this.getActivitySplits(),
      this.getActivityWindowStats(),
    ];
  }

  private listActivities(): AgentCapabilityDefinition<
    typeof listActivitiesInputSchema,
    typeof listActivitiesOutputSchema
  > {
    return {
      name: 'list_activities',
      title: 'List training activities',
      description:
        'List recent training or search by name, sport, range, or a single user-local calendar day. Use get_activity for a selected result. Returns no raw sensor stream or precise GPS track.',
      inputSchema: listActivitiesInputSchema,
      outputSchema: listActivitiesOutputSchema,
      requiredScopes: [MCP_SCOPE.ACTIVITY_READ],
      execute: async (context, input) => {
        const localZone = input.day
          ? (input.timezone ??
            (await this.users?.getPreferredTimezone(context.userId)) ??
            'UTC')
          : undefined;
        const to =
          input.day && localZone
            ? new Date(
                dayjs.tz(addCalendarDays(input.day, 1), localZone).valueOf() -
                  1,
              )
            : input.to
              ? new Date(input.to)
              : new Date();
        const from =
          input.day && localZone
            ? dayjs.tz(input.day, localZone).toDate()
            : input.from
              ? new Date(input.from)
              : new Date(to.getTime() - 90 * 86_400_000);
        const offset = this.cursors.decode(
          input.cursor,
          'activities',
          context.userId,
        );
        const activities = await this.searchActivities({
          userId: context.userId,
          limit: input.limit + 1,
          offset,
          sportType: input.sportType,
          search: input.search,
          from,
          to,
          sortBy: input.sortBy,
          order: input.order,
        });
        const hasMore = activities.length > input.limit;
        const page = activities.slice(0, input.limit);
        const [limitations, preferredLocale, fallbackTimezone] =
          await Promise.all([
            this.loadActivityDataLimitations(
              page
                .map((a) => (a as { id?: number }).id)
                .filter((id): id is number => typeof id === 'number'),
            ),
            this.resolveUserLocale(context.userId),
            localZone
              ? Promise.resolve(localZone)
              : page.some((a) => !(a as { timezone?: string | null }).timezone)
                ? this.resolveUserTimezone(context.userId)
                : Promise.resolve(null),
          ]);
        return {
          ...(input.day && localZone
            ? { day: input.day, timezone: localZone }
            : {}),
          items: page.map((activity) => {
            const actId = (activity as { id?: number }).id;
            const limitation =
              typeof actId === 'number' ? limitations.get(actId) : undefined;
            return {
              ...this.summaryForMcp(activity, {
                locale: preferredLocale,
                fallbackTimezone,
              }),
              ...(limitation ? { dataLimitation: limitation } : {}),
            };
          }),
          nextCursor: hasMore
            ? this.cursors.encode(
                'activities',
                context.userId,
                offset + input.limit,
              )
            : null,
        };
      },
    };
  }

  private getActivity(): AgentCapabilityDefinition<
    typeof getActivityInputSchema,
    typeof getActivityOutputSchema
  > {
    return {
      name: 'get_activity',
      title: 'Get an activity summary',
      description:
        'Read one authorized activity by opaque hash ID, including strength exercises/sets for STRENGTH workouts plus stored weather and training-effect summaries when available. Precise GPS route and raw sensor samples are excluded.',
      inputSchema: getActivityInputSchema,
      outputSchema: getActivityOutputSchema,
      requiredScopes: [MCP_SCOPE.ACTIVITY_READ],
      execute: async (context, input) => {
        const activity = await this.getAuthorizedActivity(
          input.hashId,
          context.userId,
        );
        const [
          extras,
          strengthDetail,
          limitations,
          preferredLocale,
          fallbackTimezone,
        ] = await Promise.all([
          this.loadActivityExtras(activity.id),
          String(activity.sportType ?? '').toUpperCase() === 'STRENGTH' &&
          this.strengthActivities
            ? this.strengthActivities
                .get(activity.hashId, context.userId)
                .catch(() => null)
            : Promise.resolve(null),
          typeof activity.id === 'number'
            ? this.loadActivityDataLimitations([activity.id])
            : Promise.resolve(new Map()),
          this.resolveUserLocale(context.userId),
          activity.timezone
            ? Promise.resolve(null)
            : this.resolveUserTimezone(context.userId),
        ]);
        const dataLimitation =
          typeof activity.id === 'number'
            ? (limitations.get(activity.id) ?? null)
            : null;
        const strength = strengthDetail
          ? {
              detailsAvailability: strengthDetail.detailsAvailability,
              exerciseCount: strengthDetail.exercises.length,
              completedSets: strengthDetail.summary.completedSetCount,
              totalReps: strengthDetail.summary.completedReps,
              totalVolumeKg:
                strengthDetail.detailsAvailability === 'UNKNOWN'
                  ? null
                  : this.round(
                      strengthDetail.summary.volumeLoadKg +
                        strengthDetail.summary.volumeLoadLb * 0.45359237,
                      1,
                    ),
              exercises: strengthDetail.exercises.slice(0, 40).map((ex) => ({
                name: ex.name,
                category: null,
                equipment: ex.equipmentCode ?? null,
                sets: ex.sets.slice(0, 20).map((s) => ({
                  setIndex: s.setIndex,
                  status: s.completedAt ? 'COMPLETED' : 'PENDING',
                  reps: s.completedReps ?? null,
                  weightKg:
                    s.load?.kind === 'ABSOLUTE' &&
                    typeof s.load.value === 'number'
                      ? s.load.unit === 'LB'
                        ? this.round(s.load.value * 0.45359237, 1)
                        : this.round(s.load.value, 1)
                      : null,
                  durationSeconds: s.completedDurationSeconds ?? null,
                  rpe: s.actualRpe ?? null,
                })),
              })),
            }
          : undefined;
        return {
          activity: {
            ...this.summaryForMcp(
              { ...activity, aiLoad: activity.actualLoad },
              { locale: preferredLocale, fallbackTimezone },
            ),
            description: activity.description ?? null,
            elapsedMinutes:
              typeof activity.elapsedTime === 'number'
                ? this.round(activity.elapsedTime / 60, 1)
                : null,
            maximumHeartRate:
              typeof activity.maxHeartRate === 'number'
                ? Math.round(activity.maxHeartRate)
                : null,
            normalizedPowerWatts:
              typeof activity.coggan?.isopower === 'number'
                ? Math.round(activity.coggan.isopower)
                : null,
            elevationGainMeters:
              typeof activity.enhancedAscent === 'number'
                ? this.round(activity.enhancedAscent, 1)
                : null,
            calories:
              typeof activity.calories === 'number'
                ? Math.round(activity.calories)
                : null,
            processingStatus: activity.processingStatus
              ? String(activity.processingStatus)
              : null,
            ...(extras.sessionRpe !== undefined
              ? { sessionRpe: extras.sessionRpe }
              : {}),
            ...(extras.weather !== undefined
              ? { weather: extras.weather }
              : {}),
            ...(extras.trainingEffect !== undefined
              ? { trainingEffect: extras.trainingEffect }
              : {}),
            ...(strength !== undefined ? { strength } : {}),
            ...(dataLimitation ? { dataLimitation } : {}),
          },
        };
      },
    };
  }

  private getActivityZones(): AgentCapabilityDefinition<
    typeof getActivityInputSchema,
    typeof activityZonesOutputSchema
  > {
    return {
      name: 'get_activity_zones',
      title: 'Get activity time in zones',
      description:
        'Read stored heart-rate, power, and pace zone distributions for one authorized activity. Returns aggregate duration and percentage only, never sensor samples.',
      inputSchema: getActivityInputSchema,
      outputSchema: activityZonesOutputSchema,
      requiredScopes: [MCP_SCOPE.ACTIVITY_READ],
      execute: async (context, input) => {
        const activity = await this.getAuthorizedActivity(
          input.hashId,
          context.userId,
        );
        const rows = [...activity.activityZones].sort(
          (left, right) =>
            String(left.zoneType).localeCompare(String(right.zoneType)) ||
            left.order - right.order,
        );
        return {
          hashId: activity.hashId,
          zones: rows.slice(0, 30).map((zone) => ({
            zoneType: String(zone.zoneType) as 'HEART_RATE' | 'POWER' | 'PACE',
            order: zone.order,
            name: zone.name ?? null,
            durationMinutes:
              typeof zone.duration === 'number'
                ? this.round(zone.duration / 60, 1)
                : null,
            percent:
              typeof zone.percent === 'number'
                ? this.round(zone.percent, 1)
                : null,
          })),
          truncated: rows.length > 30,
        };
      },
    };
  }

  private getActivitySplits(): AgentCapabilityDefinition<
    typeof activitySplitsInputSchema,
    typeof activitySplitsOutputSchema
  > {
    return {
      name: 'get_activity_splits',
      title: 'Get activity splits',
      description:
        'Read bounded lap or split summaries for one authorized activity with opaque pagination. Exact coordinates and raw sensor samples are excluded.',
      inputSchema: activitySplitsInputSchema,
      outputSchema: activitySplitsOutputSchema,
      requiredScopes: [MCP_SCOPE.ACTIVITY_READ],
      execute: async (context, input) => {
        const activity = await this.getAuthorizedActivity(
          input.hashId,
          context.userId,
        );
        const offset = this.cursors.decode(
          input.cursor,
          `activity-splits:${input.hashId}`,
          context.userId,
        );
        const rows = [...activity.laps].sort(
          (left, right) =>
            (left.index ?? Number.MAX_SAFE_INTEGER) -
              (right.index ?? Number.MAX_SAFE_INTEGER) ||
            (left.startTime?.getTime() ?? 0) -
              (right.startTime?.getTime() ?? 0),
        );
        const page = rows.slice(offset, offset + input.limit);
        return {
          hashId: activity.hashId,
          items: page.map((lap) => ({
            index: lap.index ?? null,
            startTime: lap.startTime?.toISOString() ?? null,
            durationMinutes:
              typeof lap.timerTime === 'number'
                ? this.round(lap.timerTime / 60, 1)
                : null,
            elapsedMinutes:
              typeof lap.elapsedTime === 'number'
                ? this.round(lap.elapsedTime / 60, 1)
                : null,
            distanceKm:
              typeof lap.distance === 'number'
                ? this.round(lap.distance / 1_000, 3)
                : null,
            elevationGainMeters:
              typeof lap.enhancedAscent === 'number'
                ? this.round(lap.enhancedAscent, 1)
                : typeof lap.ascent === 'number'
                  ? this.round(lap.ascent, 1)
                  : null,
            averageSpeedMetersPerSecond:
              typeof lap.avgSpeed === 'number'
                ? this.round(lap.avgSpeed, 3)
                : null,
            averageHeartRate:
              typeof lap.avgHeartRate === 'number'
                ? Math.round(lap.avgHeartRate)
                : null,
            maximumHeartRate:
              typeof lap.maxHeartRate === 'number'
                ? Math.round(lap.maxHeartRate)
                : null,
            averagePowerWatts:
              typeof lap.avgPower === 'number'
                ? Math.round(lap.avgPower)
                : null,
            normalizedPowerWatts:
              typeof lap.normalizedPower === 'number'
                ? Math.round(lap.normalizedPower)
                : null,
            averageCadence:
              typeof lap.avgCadence === 'number'
                ? this.round(lap.avgCadence, 1)
                : null,
          })),
          nextCursor:
            offset + input.limit < rows.length
              ? this.cursors.encode(
                  `activity-splits:${input.hashId}`,
                  context.userId,
                  offset + input.limit,
                )
              : null,
        };
      },
    };
  }

  private getActivityWindowStats(): AgentCapabilityDefinition<
    typeof activityWindowStatsInputSchema,
    typeof activityWindowStatsOutputSchema
  > {
    return {
      name: 'get_activity_window_stats',
      title: 'Compute deterministic activity window stats',
      description:
        'Compute exact server-side metrics (valid sample coverage, avg power, Normalized Power, avg HR, avg speed/pace, cadence, and fade/cardiac drift) over 1-12 time ([startSec, endSec]) or distance ([startMeters, endMeters]) windows without returning raw 1Hz streams or GPS coordinates. Optionally returns a <=300-point non-GPS overview.',
      inputSchema: activityWindowStatsInputSchema,
      outputSchema: activityWindowStatsOutputSchema,
      requiredScopes: [MCP_SCOPE.ACTIVITY_READ],
      outputBudgetBytes: 64 * 1024,
      execute: async (context, input) => {
        const activity = await this.getAuthorizedActivity(
          input.activityHashId,
          context.userId,
        );
        const persistedFastPath =
          this.windowStats &&
          typeof this.windowStats.tryReadPersistedWindowStats === 'function'
            ? await this.windowStats.tryReadPersistedWindowStats(
                activity.id,
                input.windows,
                {
                  includeSampledOverview: input.includeSampledOverview,
                  includeSingleWindowFadeAndDrift: true,
                },
              )
            : null;
        if (persistedFastPath) {
          const limitations =
            typeof activity.id === 'number'
              ? await this.loadActivityDataLimitations([activity.id])
              : new Map();
          return {
            activityHashId: activity.hashId,
            sportType: activity.sportType ? String(activity.sportType) : null,
            hasStreamData: true,
            dataLimitation:
              typeof activity.id === 'number'
                ? (limitations.get(activity.id) ?? null)
                : null,
            ...persistedFastPath,
          };
        }
        const [samples, limitations] = await Promise.all([
          this.windowStats
            ? this.windowStats.readNonGpsStream(activity.id)
            : Promise.resolve(null),
          typeof activity.id === 'number'
            ? this.loadActivityDataLimitations([activity.id])
            : Promise.resolve(new Map()),
        ]);

        const baseLimitation =
          typeof activity.id === 'number'
            ? (limitations.get(activity.id) ?? null)
            : null;

        if (!samples || samples.length === 0) {
          return {
            activityHashId: activity.hashId,
            sportType: activity.sportType ? String(activity.sportType) : null,
            hasStreamData: false,
            dataLimitation:
              baseLimitation ??
              buildActivityDataLimitation({ hasStreamData: false }),
            totalSamples: 0,
            totalDurationSec:
              typeof activity.timerTime === 'number'
                ? this.round(activity.timerTime, 1)
                : typeof activity.elapsedTime === 'number'
                  ? this.round(activity.elapsedTime, 1)
                  : null,
            totalDistanceMeters:
              typeof activity.distance === 'number'
                ? this.round(activity.distance, 1)
                : null,
            windows: [],
            drift: null,
          };
        }

        const computed = computeActivityWindowStats(samples, input.windows, {
          includeSampledOverview: input.includeSampledOverview,
        });
        return {
          activityHashId: activity.hashId,
          sportType: activity.sportType ? String(activity.sportType) : null,
          hasStreamData: true,
          dataLimitation: baseLimitation,
          ...computed,
        };
      },
    };
  }

  private async loadActivityDataLimitations(activityIds: number[]) {
    const result = new Map<
      number,
      NonNullable<ReturnType<typeof buildActivityDataLimitation>>
    >();
    if (!this.prisma || activityIds.length === 0) return result;
    const [sources, parquets] = await Promise.all([
      this.prisma.activitySource
        ?.findMany({
          where: { activityId: { in: activityIds }, isActive: true },
          select: {
            activityId: true,
            sourceKind: true,
            provider: true,
            isPrimary: true,
          },
        })
        .catch(() => []),
      activityParquetFileDelegate(this.prisma)
        ?.findMany({
          where: { activityId: { in: activityIds }, type: 'record' },
          select: { activityId: true, pointCount: true },
        })
        .catch(() => []),
    ]);

    const sourceByActivity = new Map<
      number,
      {
        sourceKind?: string | null;
        provider?: string | null;
        isPrimary?: boolean;
      }
    >();
    for (const row of sources ?? []) {
      const existing = sourceByActivity.get(row.activityId);
      if (!existing || row.isPrimary) {
        sourceByActivity.set(row.activityId, {
          sourceKind: row.sourceKind ? String(row.sourceKind) : null,
          provider: row.provider ? String(row.provider) : null,
          isPrimary: row.isPrimary,
        });
      }
    }
    const streamSet = new Set(
      (parquets ?? [])
        .filter((p) => (p.pointCount ?? 0) > 0)
        .map((p) => p.activityId),
    );

    for (const id of activityIds) {
      const src = sourceByActivity.get(id);
      const hasStreamData =
        parquets !== undefined && parquets !== null
          ? streamSet.has(id)
          : undefined;
      const limitation = buildActivityDataLimitation({
        sourceKind: src?.sourceKind,
        provider: src?.provider,
        hasStreamData:
          src?.sourceKind || src?.provider
            ? hasStreamData
            : hasStreamData === false
              ? false
              : undefined,
      });
      if (limitation) result.set(id, limitation);
    }
    return result;
  }

  private async resolveUserLocale(userId: string): Promise<string | null> {
    if (typeof this.users?.getPreferredLocale === 'function') {
      return this.users.getPreferredLocale(userId).catch(() => null);
    }
    return null;
  }

  private async resolveUserTimezone(userId: string): Promise<string | null> {
    if (typeof this.users?.getPreferredTimezone === 'function') {
      return this.users.getPreferredTimezone(userId).catch(() => null);
    }
    return null;
  }

  summaryForMcp(
    activity: {
      hashId: string;
      activityName?: string | null;
      titleSource?: string | null;
      sportType?: unknown;
      sportDefinitionCode?: string | null;
      startTime?: Date | string | null;
      timezone?: string | null;
      planWorkoutLinks?: Array<{
        planWorkout?: {
          id: string;
          planId: string | null;
          name: string | null;
        } | null;
      }>;
      timerTime?: number | null;
      elapsedTime?: number | null;
      distance?: number | null;
      avgHeartRate?: number | null;
      avgPower?: number | null;
      aiLoad?: number | null;
    },
    options?: {
      locale?: string | null;
      fallbackTimezone?: string | null;
    },
  ) {
    const linkedWorkout =
      activity.planWorkoutLinks?.[0]?.planWorkout ?? undefined;
    const displayTitle = resolveLocalizedActivityTitleOrNull(
      {
        activityName: activity.activityName,
        titleSource: activity.titleSource,
        sportType: activity.sportType ? String(activity.sportType) : null,
        sportDefinitionCode: activity.sportDefinitionCode ?? null,
        startTime: activity.startTime,
        timezone: activity.timezone ?? options?.fallbackTimezone ?? null,
      },
      options?.locale,
    );
    return {
      hashId: activity.hashId,
      activityName: activity.activityName ?? null,
      displayTitle,
      titleSource: isActivityTitleSource(activity.titleSource)
        ? activity.titleSource
        : null,
      ...(linkedWorkout !== undefined ? { linkedWorkout } : {}),
      sportType: activity.sportType ? String(activity.sportType) : null,
      startTime: activity.startTime
        ? new Date(activity.startTime).toISOString()
        : null,
      durationMinutes:
        typeof activity.timerTime === 'number'
          ? this.round(activity.timerTime / 60, 1)
          : typeof activity.elapsedTime === 'number'
            ? this.round(activity.elapsedTime / 60, 1)
            : null,
      distanceKm:
        typeof activity.distance === 'number'
          ? this.round(activity.distance / 1000, 2)
          : null,
      averageHeartRate:
        typeof activity.avgHeartRate === 'number'
          ? Math.round(activity.avgHeartRate)
          : null,
      averagePowerWatts:
        typeof activity.avgPower === 'number'
          ? Math.round(activity.avgPower)
          : null,
      trainingLoad:
        typeof activity.aiLoad === 'number'
          ? this.round(activity.aiLoad, 1)
          : null,
    };
  }

  private async loadActivityExtras(activityId: number | undefined) {
    if (!this.prisma || typeof activityId !== 'number') {
      return {
        sessionRpe: undefined,
        weather: undefined,
        trainingEffect: undefined,
      };
    }
    const [activityRow, weatherRow, teRow] = await Promise.all([
      this.prisma.activity
        ?.findUnique({
          where: { id: activityId },
          select: { sessionRpe: true },
        })
        .catch(() => null),
      this.prisma.activityWeatherSnapshot
        ?.findUnique({
          where: { activityId },
          select: {
            status: true,
            conditionCode: true,
            temperatureC: true,
            apparentTemperatureC: true,
            humidityPct: true,
            windSpeedKph: true,
          },
        })
        .catch(() => null),
      this.prisma.activityTrainingEffect
        ?.findUnique({
          where: { activityId },
          select: {
            aerobicTrainingEffect: true,
            anaerobicTrainingEffect: true,
            recoveryHours: true,
          },
        })
        .catch(() => null),
    ]);
    return {
      sessionRpe:
        typeof activityRow?.sessionRpe === 'number'
          ? activityRow.sessionRpe
          : undefined,
      weather:
        weatherRow && weatherRow.status === 'READY'
          ? {
              conditionCode: weatherRow.conditionCode ?? null,
              temperatureC: weatherRow.temperatureC ?? null,
              apparentTemperatureC: weatherRow.apparentTemperatureC ?? null,
              humidityPct: weatherRow.humidityPct ?? null,
              windSpeedKph: weatherRow.windSpeedKph ?? null,
            }
          : undefined,
      trainingEffect: teRow
        ? {
            aerobic: teRow.aerobicTrainingEffect ?? null,
            anaerobic: teRow.anaerobicTrainingEffect ?? null,
            recoveryHours: teRow.recoveryHours ?? null,
          }
        : undefined,
    };
  }

  private round(value: number, digits: number) {
    const factor = 10 ** digits;
    return Math.round(value * factor) / factor;
  }

  private async searchActivities(
    input: Parameters<ActivityQueryService['searchActivitiesForAi']>[0],
  ) {
    try {
      return await this.activities.searchActivitiesForAi(input);
    } catch (error) {
      if (error instanceof ActivityLoadSortLimitError) {
        throw new CapabilityInputError(error.message);
      }
      throw error;
    }
  }

  async getAuthorizedActivity(hashId: string, userId: string) {
    try {
      return await this.activities.getActivityByHashIdForAi(hashId, userId);
    } catch (error) {
      if (this.isActivityNotFound(error)) {
        throw new CapabilityNotFoundError('Activity not found');
      }
      throw error;
    }
  }

  private isActivityNotFound(error: unknown) {
    if (!(error instanceof BusinessException)) return false;
    const response = error.getResponse();
    return (
      typeof response === 'object' &&
      response !== null &&
      'code' in response &&
      response.code === BUSINESS_ERROR_CODE.ACTIVITY_NOT_FOUND
    );
  }
}
