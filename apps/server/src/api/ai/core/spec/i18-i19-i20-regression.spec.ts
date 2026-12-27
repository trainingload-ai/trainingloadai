import { Test } from '@nestjs/testing';
import { describe, expect, it, jest } from '@jest/globals';
import { ImportSourceKind, SportType } from '@prisma/client';
import {
  classifyActivityEnvironment,
  extractProviderEnvironmentMetadata,
} from '@/activity/indoor-virtual-activity.policy';
import { mapTrackSwapActivityToCanonicalPayload } from '@/importing/source-adapters/trackswap-canonical.mapper';
import { UserTimezoneInitializerService } from '@/timezone/user-timezone-initializer.service';
import {
  classifyActivityTimeOfDay,
  classifyTimeOfDayFromLocalTime,
  formatActivityTemporalFacts,
} from '@/timezone/activity-temporal.util';
import { buildUnifiedActivityAnalysisInput } from '@/api/ai/activity-coach-unified-input';
import { buildTodaySuggestionSeedContext } from '@/api/ai/today-suggestion/today-suggestion-agent.service';
import type { TodaySuggestionConstraintProjection } from '@/api/ai/today-suggestion/today-suggestion.types';
import { resolveEffectiveAiSportType } from '@/api/ai/core/ai-activity-sport.util';
import { activityLocalTimingInZone } from '@/api/plan/plan-link-calendar.util';
import { ExternalProviderConnectionService } from '@/integrations/external-provider/external-provider-connection.service';
import { ExternalProviderStatusQueryService } from '@/integrations/external-provider/external-provider-status-query.service';
import { UserIdentityRepository } from '@/api/user/persistence/user-identity.repository';
import { UserQueryService } from '@/api/user/user-query.service';
import { PlanWorkoutRepository } from '@/api/plan/persistence/plan-workout.repository';
import { EXTERNAL_PROVIDER_CAPABILITY_RESOLVER } from '@/integrations/external-provider/external-provider-capability-resolver.port';
import { integrationStatusTool } from '@/api/ai/core/tools/integrationStatus.tool';
import { PrismaService } from '@/prisma/prisma.service';
import {
  NO_THIRD_PARTY_DIRECTION,
  thirdPartyDirections,
} from '@shared/third-party-integration';

describe('I-18 + I-19 + I-20 end-to-end production-persona regressions', () => {
  describe('I-18: Zwift London & Watopia virtual rides (u_aa2804513651 & u_1d144fba8ff9)', () => {
    it('classifies FIT, Strava, Intervals.icu, and Garmin virtual rides as VIRTUAL and suppresses fake GPS timezone on write', () => {
      // 1. FIT file from Zwift London with manufacturer=zwift and productName=KICKR CORE
      const fitPayload = mapTrackSwapActivityToCanonicalPayload({
        kind: ImportSourceKind.FILE,
        sourceUid: 'fit:zwift-london',
        fileName: '2026-12-26-zwift-london.fit',
        activity: {
          sport: 'cycling',
          sub_sport: 58,
          activityName: 'Zwift - 动态恢复',
          startTime: '2026-12-26T14:06:00.000Z',
          endTime: '2026-12-26T15:10:00.000Z',
          startPositionLat: 51.5074,
          startPositionLong: -0.1278,
          totalElapsedTime: 3840,
          totalTimerTime: 3840,
          totalDistance: 32000,
          deviceSummary: {
            manufacturer: 'zwift',
            productName: 'KICKR CORE',
          },
          laps: [],
        } as never,
      });
      expect(fitPayload.summary.timezone).toBeUndefined();
      expect(fitPayload.metadata?.environment).toBe('VIRTUAL');
      expect(fitPayload.metadata?.fitContext).toMatchObject({
        deviceName: 'KICKR CORE',
        manufacturer: 'zwift',
        product: 'KICKR CORE',
      });

      // 2. Strava VirtualRide in Watopia with Strava's own fake Pacific/Guadalcanal timezone
      const stravaPayload = mapTrackSwapActivityToCanonicalPayload({
        kind: ImportSourceKind.STRAVA,
        sourceUid: 'strava:watopia-1',
        activity: {
          sport: 'cycling',
          subSport: 'VirtualRide',
          activityName: 'Watopia Tempo',
          timezone: 'Pacific/Guadalcanal',
          startTime: '2026-12-25T15:59:00.000Z',
          startPositionLat: -11.63,
          startPositionLong: 166.95,
          totalElapsedTime: 3600,
          totalTimerTime: 3600,
          laps: [],
        } as never,
        metadata: {
          trainer: true,
          deviceName: 'Zwift',
          providerSportType: 'VirtualRide',
        },
      });
      expect(stravaPayload.summary.timezone).toBeUndefined();
      expect(stravaPayload.metadata?.environment).toBe('VIRTUAL');

      // 3. Intervals.icu list metadata extraction
      const intervalsMeta = extractProviderEnvironmentMetadata({
        type: 'VirtualRide',
        trainer: true,
        device_name: 'Zwift',
      });
      expect(intervalsMeta).toEqual({
        trainer: true,
        deviceName: 'Zwift',
        device_name: 'Zwift',
        providerSportType: 'VirtualRide',
      });
      expect(
        classifyActivityEnvironment({
          sportType: 'CYCLING',
          startLat: 51.5074,
          startLng: -0.1278,
          metadata: intervalsMeta,
        }),
      ).toMatchObject({
        environment: 'VIRTUAL',
        isIndoorOrVirtual: true,
      });

      // 4. Garmin summary metadata with VIRTUAL_RIDE
      const garminMeta = extractProviderEnvironmentMetadata({
        activityType: 'VIRTUAL_RIDE',
        deviceName: 'Zwift',
      });
      expect(
        classifyActivityEnvironment({
          sportType: 'CYCLING',
          startLat: -11.63,
          startLng: 166.95,
          metadata: garminMeta,
        }),
      ).toMatchObject({
        environment: 'VIRTUAL',
        isIndoorOrVirtual: true,
      });
    });

    it('blocks UserTimezoneInitializerService from initializing account TIMEZONE to Pacific/Guadalcanal on first Zwift Watopia ride', async () => {
      const createMetric = jest.fn(async () => undefined);
      const users = {
        bodyMetrics: jest.fn(() => ({
          findFirst: jest.fn(async () => null),
          create: createMetric,
        })),
      };
      const activityRead = {
        findFirst: jest.fn(async () => ({
          id: 901,
          timezone: 'Pacific/Guadalcanal',
          sportType: 'CYCLING',
          sportDefinitionCode: 'INDOOR_CYCLING',
          subSport: 58,
          activityName: 'Zwift - Watopia Flat Route',
          startLat: -11.63,
          startLng: 166.95,
          activitySources: [],
        })),
      };
      const prisma = {
        $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) =>
          cb({
            $executeRaw: jest.fn(async () => 1),
          }),
        ),
      };
      const initializer = new UserTimezoneInitializerService(
        prisma as never,
        users as never,
        activityRead as never,
      );

      const fromCoord = await initializer.initializeFromCoordinateActivity(
        'u_new_zwifter',
        {
          id: 901,
          timezone: 'Pacific/Guadalcanal',
          startLat: -11.63,
          startLng: 166.95,
          sportType: 'CYCLING',
          sportDefinitionCode: 'INDOOR_CYCLING',
          subSport: 58,
          activityName: 'Zwift - Watopia',
        },
      );
      expect(fromCoord.initialized).toBe(false);
      expect(fromCoord.timezone).toBeNull();
      expect(createMetric).not.toHaveBeenCalled();

      // When falling back to available signals with a valid client timezone,
      // the Watopia activity is ignored and Europe/Berlin client timezone wins.
      const fromSignals = await initializer.initializeFromAvailableSignals(
        'u_new_zwifter',
        'Europe/Berlin',
      );
      expect(fromSignals).toEqual({
        timezone: 'Europe/Berlin',
        initialized: true,
        source: 'CLIENT',
      });
    });

    it('self-heals historical dirty Europe/London & Pacific/Guadalcanal rows across TodaySuggestion, UnifiedInput, and temporal facts while preserving outdoor travel timezone', async () => {
      // Historical dirty Shanghai Zwift London ride (22:06 CST = 14:06Z)
      const projection: TodaySuggestionConstraintProjection = {
        userId: 'u_aa2804513651',
        locale: 'zh',
        date: '2026-12-26',
        timezone: 'Asia/Shanghai',
        localTime: '23:15',
        minutesUntilDayEnd: 45,
        constraints: [],
        highConcern: false,
        todayWorkouts: [],
        tomorrowWorkouts: [],
        dayMarkers: [],
        lightContext: {
          todayActivities: [
            {
              hashId: 'zwift_london_dirty',
              title: 'Zwift - 动态恢复',
              sportType: 'CYCLING',
              sportDefinitionCode: 'INDOOR_CYCLING',
              startTime: '2026-12-26T14:06:00.000Z',
              timezone: 'Europe/London',
              durationMinutes: 64,
              distanceKm: 31.2,
              avgHeartRate: 128,
              avgPower: 145,
            },
          ],
          recentActivities: [],
        },
        whitelistTriggerHash: 'hash_zwift',
      } as unknown as TodaySuggestionConstraintProjection;

      const seed = buildTodaySuggestionSeedContext(
        projection,
        'ACTIVITY_SYNCED',
      );
      const latest = (
        seed.triggerEvent as {
          latestActivities: Array<Record<string, unknown>>;
        }
      ).latestActivities[0];
      expect(latest).toMatchObject({
        hashId: 'zwift_london_dirty',
        sportType: 'CYCLING',
        sportDefinitionCode: 'INDOOR_CYCLING',
        environment: 'VIRTUAL',
        localDate: '2026-12-26',
        localTime: '22:06',
        localTimeOfDay: 'late_night',
        timezone: 'Asia/Shanghai',
      });

      // Activity coach unified input skips tzLookup for virtual rides and uses athlete timezone
      const unified = await buildUnifiedActivityAnalysisInput(
        {
          sportType: SportType.CYCLING,
          sportDefinitionCode: 'INDOOR_CYCLING',
          activityName: 'Zwift - 动态恢复',
          startTime: new Date('2026-12-26T14:06:00.000Z'),
          timezone: 'Europe/London',
          startLat: 51.5074,
          startLng: -0.1278,
          timerTime: 3840,
          distance: 31200,
          avgHeartRate: 128,
          avgPower: 145,
        } as never,
        'u_aa2804513651',
        { timezone: 'Asia/Shanghai' } as never,
      );
      expect(unified.start_time).toBe('2026-12-26 22:06');
      expect(unified.temporal_context).toMatchObject({
        activity_local_date: '2026-12-26',
        activity_local_time: '22:06',
        activity_time_of_day: 'late_night',
        activity_timezone: 'Asia/Shanghai',
      });

      // Outdoor travel ride preserves activityTimezone
      const outdoor = formatActivityTemporalFacts({
        startTime: '2026-08-15T06:30:00.000Z',
        activityTimezone: 'Europe/Zurich',
        athleteTimezone: 'Asia/Shanghai',
        sportType: 'CYCLING',
        sportDefinitionCode: 'ROAD_CYCLING',
        activityName: 'Zurich Lake Loop',
      });
      expect(outdoor).toMatchObject({
        timezone: 'Europe/Zurich',
        localTime: '08:30',
        localTimeOfDay: 'morning',
      });
    });
  });

  describe('I-19A & I-19B: RUN/WALKING semantics (u_8307d2c64c9d) & 02:24 predawn (u_acfda8319eb9)', () => {
    it('surfaces WALKING/HIKING instead of RUN and preserves sportDefinitionCode in compactActivity', () => {
      expect(resolveEffectiveAiSportType('RUN', 'WALKING')).toBe('WALKING');
      expect(resolveEffectiveAiSportType('RUN', 'INDOOR_WALKING')).toBe(
        'WALKING',
      );
      expect(resolveEffectiveAiSportType('RUN', 'HIKING')).toBe('HIKING');

      const projection: TodaySuggestionConstraintProjection = {
        userId: 'u_8307d2c64c9d',
        locale: 'it',
        date: '2026-12-26',
        timezone: 'Europe/Rome',
        localTime: '17:30',
        minutesUntilDayEnd: 390,
        constraints: [],
        highConcern: false,
        todayWorkouts: [],
        tomorrowWorkouts: [],
        dayMarkers: [],
        lightContext: {
          todayActivities: [
            {
              hashId: 'walk_1',
              title: 'San Salvo Camminata',
              sportType: 'RUN',
              sportDefinitionCode: 'WALKING',
              startTime: '2026-12-26T09:00:00.000Z',
              timezone: 'Europe/Rome',
              durationMinutes: 40,
              avgHeartRate: 92,
            },
            {
              hashId: 'walk_2',
              title: 'San Salvo Camminata',
              sportType: 'RUN',
              sportDefinitionCode: 'WALKING',
              startTime: '2026-12-26T14:30:00.000Z',
              timezone: 'Europe/Rome',
              durationMinutes: 35,
              avgHeartRate: 88,
            },
          ],
          recentActivities: [],
        },
        whitelistTriggerHash: 'hash_walk',
      } as unknown as TodaySuggestionConstraintProjection;

      const seed = buildTodaySuggestionSeedContext(
        projection,
        'ACTIVITY_SYNCED',
      );
      const activities = (
        seed.triggerEvent as {
          latestActivities: Array<Record<string, unknown>>;
        }
      ).latestActivities;
      expect(activities).toHaveLength(2);
      expect(activities[0]).toMatchObject({
        sportType: 'WALKING',
        sportDefinitionCode: 'WALKING',
      });
      expect(activities[1]).toMatchObject({
        sportType: 'WALKING',
        sportDefinitionCode: 'WALKING',
      });
    });

    it('splits predawn (00:00-04:59) from late_night (22:00-23:59) across all classifiers and exposes localTime + timeOfDay in TodaySuggestion baseContext', () => {
      expect(classifyActivityTimeOfDay(2)).toBe('predawn');
      expect(classifyActivityTimeOfDay(22)).toBe('late_night');
      expect(classifyTimeOfDayFromLocalTime('02:24')).toBe('predawn');
      expect(classifyTimeOfDayFromLocalTime('22:30')).toBe('late_night');
      expect(
        activityLocalTimingInZone('2026-12-26T18:24:00.000Z', 'Asia/Shanghai')
          ?.dayPeriod,
      ).toBe('predawn');
      expect(
        activityLocalTimingInZone('2026-12-26T14:30:00.000Z', 'Asia/Shanghai')
          ?.dayPeriod,
      ).toBe('late_night');

      const projection: TodaySuggestionConstraintProjection = {
        userId: 'u_acfda8319eb9',
        locale: 'zh',
        date: '2026-12-27',
        timezone: 'Asia/Shanghai',
        localTime: '02:24',
        minutesUntilDayEnd: 1296,
        constraints: [],
        highConcern: false,
        todayWorkouts: [],
        tomorrowWorkouts: [],
        dayMarkers: [],
        lightContext: { todayActivities: [], recentActivities: [] },
        whitelistTriggerHash: 'hash_predawn',
      } as unknown as TodaySuggestionConstraintProjection;

      const seed = buildTodaySuggestionSeedContext(projection, 'DAY_ROLLOVER');
      expect(seed.baseContext).toMatchObject({
        date: '2026-12-27',
        dayOfWeek: 'Sunday',
        localTime: '02:24',
        timeOfDay: 'predawn',
        partOfDay: 'predawn',
        minutesUntilDayEnd: 1296,
      });
    });
  });

  describe('I-20: Garmin 7-day rolling sync & integration.status (u_633debbed630)', () => {
    it('reports AUTOMATIC_ENABLED (never UNSUPPORTED) for International Garmin with WORKOUT_IMPORT and surfaces 7-day window + 2027 out-of-window count', async () => {
      const connections = {
        model: jest.fn(() => ({
          findMany: jest.fn(async () => [
            {
              id: 'garmin-conn-1',
              provider: 'garmin',
              region: 'international',
              status: 'ACTIVE',
              syncActivities: true,
              syncScheduledActivities: true,
              syncWellness: true,
              metadata: {
                region: 'international',
                permissions: [
                  'ACTIVITY_EXPORT',
                  'HEALTH_EXPORT',
                  'WORKOUT_IMPORT',
                ],
                planSync: {
                  windowDays: 7,
                  automaticDelivery: true,
                  exportPlannedWorkouts: true,
                  syncPlannedWorkouts: false,
                },
              },
            },
          ]),
        })),
      };

      // Simulate Managed resolver elevating Garmin Connect International capabilities
      // even when static THIRD_PARTY_CAPABILITIES['garmin'].plannedWorkouts is NONE.
      const capabilityResolver = {
        resolve: jest.fn(() => ({
          completedActivities: thirdPartyDirections('AUTOMATIC', 'UNSUPPORTED'),
          wellness: thirdPartyDirections('AUTOMATIC', 'UNSUPPORTED'),
          plannedWorkouts: thirdPartyDirections('UNSUPPORTED', 'AUTOMATIC'),
          athleteProfile: NO_THIRD_PARTY_DIRECTION,
        })),
      };

      const prisma = {
        userBodyMetric: {
          findFirst: jest.fn(async () => ({ value: 'Europe/Zurich' })),
        },
        externalPlanSyncState: {
          findMany: jest.fn(async () => [
            {
              connectionId: 'garmin-conn-1',
              blockedReason: null,
              lastDailySyncedLocalDate: '2026-12-26',
              lastSyncedAt: new Date('2026-12-26T15:30:00.000Z'),
              lastErrorCode: null,
            },
          ]),
        },
        $queryRawUnsafe: jest.fn(async () => [
          {
            connection_id: 'garmin-conn-1',
            sync_state: 'SYNCED',
            delivery_quality: 'LOSSLESS',
            cnt: 1,
            degraded_reason_codes: [],
          },
          {
            connection_id: 'garmin-conn-1',
            sync_state: 'SYNCED',
            delivery_quality: 'DEGRADED',
            cnt: 1,
            degraded_reason_codes: ['EFFORT_TEXT_ONLY'],
          },
        ]),
        planWorkout: {
          findMany: jest.fn(async () =>
            Array.from({ length: 23 }, (_, idx) => ({
              scheduledDate: new Date(Date.UTC(2027, 0, 3 + idx)),
            })),
          ),
        },
      };

      const module = await Test.createTestingModule({
        providers: [
          ExternalProviderStatusQueryService,
          UserIdentityRepository,
          UserQueryService,
          PlanWorkoutRepository,
          { provide: ExternalProviderConnectionService, useValue: connections },
          {
            provide: EXTERNAL_PROVIDER_CAPABILITY_RESOLVER,
            useValue: capabilityResolver,
          },
          { provide: PrismaService, useValue: prisma },
        ],
      }).compile();

      const statusService = module.get(ExternalProviderStatusQueryService);
      const [status] = await statusService.listForUser(
        'u_633debbed630',
        'garmin',
        new Date('2026-12-26T15:42:00.000Z'),
      );

      expect(status.operations.plannedWorkouts.export).toMatchObject({
        productMode: 'AUTOMATIC',
        effectiveMode: 'AUTOMATIC',
        state: 'AUTOMATIC_ENABLED',
      });
      expect(status.operations.wellness.import.state).toBe('AUTOMATIC_ENABLED');
      expect(status.planSyncSummary).toEqual({
        rollingWindowDays: 7,
        windowStartDate: '2026-12-26',
        windowEndDate: '2027-01-01',
        syncedCount: 2,
        losslessCount: 1,
        degradedCount: 1,
        degradedReasonCodes: ['EFFORT_TEXT_ONLY'],
        outOfWindowPlannedCount: 23,
        nextOutOfWindowDate: '2027-01-03',
        skippedUnsupportedCount: 0,
        failedCount: 0,
        blockedReason: null,
        lastDailySyncedLocalDate: '2026-12-26',
        lastSyncedAt: '2026-12-26T15:30:00.000Z',
        lastErrorCode: null,
      });

      // Verify integration.status tool exposes planSyncSemantics alongside statuses
      const toolOutput = await integrationStatusTool.execute(
        {
          session: { user: { id: 'u_633debbed630' } },
          integrationStatus: statusService,
        } as never,
        { provider: 'garmin' },
      );
      expect(toolOutput.planSyncSemantics.rollingWindowModel).toContain(
        '7 days',
      );
      expect(toolOutput.planSyncSemantics.degradedMeaning).toContain(
        'NOT a sync failure',
      );
    });

    it('preserves MISSING_PERMISSION for International Garmin without WORKOUT_IMPORT and UNSUPPORTED for China Garmin', async () => {
      const capabilityResolver = {
        resolveProductCapabilities: jest.fn(() => ({
          completedActivities: thirdPartyDirections('AUTOMATIC', 'UNSUPPORTED'),
          wellness: thirdPartyDirections('AUTOMATIC', 'UNSUPPORTED'),
          plannedWorkouts: thirdPartyDirections('UNSUPPORTED', 'AUTOMATIC'),
          athleteProfile: NO_THIRD_PARTY_DIRECTION,
        })),
        resolve: jest.fn(() => ({
          completedActivities: thirdPartyDirections('AUTOMATIC', 'UNSUPPORTED'),
          wellness: thirdPartyDirections('AUTOMATIC', 'UNSUPPORTED'),
          plannedWorkouts: NO_THIRD_PARTY_DIRECTION,
          athleteProfile: NO_THIRD_PARTY_DIRECTION,
        })),
      };

      const makeService = async (region: 'international' | 'china') => {
        const connections = {
          model: jest.fn(() => ({
            findMany: jest.fn(async () => [
              {
                id: `garmin-${region}`,
                provider: 'garmin',
                region,
                status: 'ACTIVE',
                metadata: { region, permissions: ['ACTIVITY_EXPORT'] },
              },
            ]),
          })),
        };
        const module = await Test.createTestingModule({
          providers: [
            ExternalProviderStatusQueryService,
            {
              provide: ExternalProviderConnectionService,
              useValue: connections,
            },
            {
              provide: EXTERNAL_PROVIDER_CAPABILITY_RESOLVER,
              useValue: capabilityResolver,
            },
          ],
        }).compile();
        return module.get(ExternalProviderStatusQueryService);
      };

      const [intlMissing] = await (
        await makeService('international')
      ).listForUser('u_intl_no_perm', 'garmin');
      expect(intlMissing.operations.plannedWorkouts.export.state).toBe(
        'MISSING_PERMISSION',
      );

      const [chinaStatus] = await (
        await makeService('china')
      ).listForUser('u_china', 'garmin');
      expect(chinaStatus.operations.plannedWorkouts.export.state).toBe(
        'UNSUPPORTED',
      );
    });
  });
});
