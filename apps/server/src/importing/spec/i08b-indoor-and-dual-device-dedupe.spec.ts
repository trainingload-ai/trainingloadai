import { describe, expect, it, jest } from '@jest/globals';
import { ActivityAssociationService } from '../activity-association.service';
import {
  ActivityDatasetSelectorService,
  type DatasetQuality,
} from '../activity-dataset-selector.service';
import {
  computeTimeIntervalIoU,
  evaluateCrossSourceActivityMatch,
  evaluateSameSourceDualDeviceMatch,
} from '../cross-source-activity-match.policy';
import { buildCanonicalDedupeKey } from '../source-adapters/trackswap-canonical.mapper';
import type { CanonicalActivityPayload } from '../canonical-activity.types';

function makeBasePrisma() {
  return {
    activityThirdPartyMapping: { findUnique: jest.fn(async () => null) },
    activitySource: {
      findUnique: jest.fn(async () => null),
      findFirst: jest.fn(async () => null),
      findMany: jest.fn(async () => []),
    },
    activity: {
      findUnique: jest.fn(async () => null),
      findMany: jest.fn(async () => []),
    },
  };
}

describe('I-08-B: cross-source indoor 0.0s & same-source dual-device 1.0s deduplication (T-08-1, T-08-2, T-08-3)', () => {
  describe('T-08-1: Group A (u_4d8525db78c4) cross-source indoor cycling 0.0s diff', () => {
    it('normalizes null and 0 distance to identical canonical dedupe keys', () => {
      const intervalsKey = buildCanonicalDedupeKey({
        sourceUid: 'intervals:1',
        sportType: 'CYCLING',
        startTime: '2026-12-25T02:18:44.000Z',
        distance: undefined,
        elapsedTime: 5486,
      });
      const stravaKey = buildCanonicalDedupeKey({
        sourceUid: 'strava:2',
        sportType: 'CYCLING',
        startTime: '2026-12-25T02:18:44.000Z',
        distance: 0,
        elapsedTime: 5486,
      });
      expect(intervalsKey).toBe(stravaKey);
    });

    it('matches Intervals.icu INDOOR_CYCLING (distance=null) and Strava ROAD_CYCLING (distance=0, trainer=true) symmetrically in both arrival orders', async () => {
      const startIso = '2026-12-25T02:18:44.000Z';
      const intervalsActivityRow = {
        id: 101,
        userId: 'u-kickr',
        sportType: 'CYCLING',
        sportDefinitionCode: 'INDOOR_CYCLING',
        subSport: null,
        activityName: 'KICKR',
        startTime: new Date(startIso),
        elapsedTime: 5486,
        timerTime: 5398,
        distance: null,
        startLat: null,
        startLng: null,
        endLat: null,
        endLng: null,
        avgHeartRate: 132,
        maxHeartRate: 152,
        avgPower: 217.11,
        activitySources: [
          {
            metadata: {
              providerSportType: 'VirtualRide',
              trainer: true,
            },
          },
        ],
      };
      const stravaActivityRow = {
        id: 102,
        userId: 'u-kickr',
        sportType: 'CYCLING',
        sportDefinitionCode: 'ROAD_CYCLING',
        subSport: null,
        activityName: 'Morning Ride',
        startTime: new Date(startIso),
        elapsedTime: 5486,
        timerTime: 5486,
        distance: 0,
        startLat: null,
        startLng: null,
        endLat: null,
        endLng: null,
        avgHeartRate: 132,
        maxHeartRate: 152,
        avgPower: 217.11,
        activitySources: [
          {
            metadata: {
              trainer: true,
              deviceName: 'Wahoo ELEMNT BOLT',
            },
          },
        ],
      };

      const stravaPayload = {
        source: {
          kind: 'STRAVA',
          sourceUid: 'strava:kickr-2',
          sourceChecksum: 'b'.repeat(64),
        },
        identity: { dedupeKey: 'dk-strava', datasetChecksum: 'b'.repeat(64) },
        summary: {
          sportType: 'CYCLING',
          subSportType: 'ROAD_CYCLING',
          name: 'Morning Ride',
          startTime: startIso,
          elapsedTime: 5486,
          timerTime: 5486,
          distance: 0,
          avgHeartRate: 132,
          avgPower: 217.11,
        },
        metadata: { trainer: true, deviceName: 'Wahoo ELEMNT BOLT' },
        laps: [],
        records: [],
        lengths: [],
      } as unknown as CanonicalActivityPayload;

      const intervalsPayload = {
        source: {
          kind: 'INTERVALS_ICU',
          sourceUid: 'intervals:kickr-1',
          sourceChecksum: 'a'.repeat(64),
        },
        identity: { dedupeKey: 'dk-int', datasetChecksum: 'a'.repeat(64) },
        summary: {
          sportType: 'CYCLING',
          subSportType: 'INDOOR_CYCLING',
          name: 'KICKR',
          startTime: startIso,
          elapsedTime: 5486,
          timerTime: 5398,
          distance: undefined,
          avgHeartRate: 132,
          avgPower: 217.11,
        },
        metadata: { providerSportType: 'VirtualRide' },
        laps: [],
        records: [],
        lengths: [],
      } as unknown as CanonicalActivityPayload;

      // Order 1: Intervals first, Strava arrives second
      const prisma1 = makeBasePrisma();
      prisma1.activity.findMany.mockResolvedValueOnce([
        intervalsActivityRow,
      ] as never);
      const service1 = new ActivityAssociationService(prisma1 as never);
      const res1 = await service1.resolve({
        userId: 'u-kickr',
        payload: stravaPayload,
      });
      expect(res1).toMatchObject({
        activity: { id: 101 },
        reason: 'fuzzy',
        mappingType: 'FUZZY',
        matchingFields: {
          matcherVersion: 'cross-source-v3',
          matchRule: 'indoor_zero_distance_cross_source',
        },
      });
      expect(res1.confidence).toBeGreaterThanOrEqual(0.85);

      // Order 2: Strava first, Intervals arrives second
      const prisma2 = makeBasePrisma();
      prisma2.activity.findMany.mockResolvedValueOnce([
        stravaActivityRow,
      ] as never);
      const service2 = new ActivityAssociationService(prisma2 as never);
      const res2 = await service2.resolve({
        userId: 'u-kickr',
        payload: intervalsPayload,
      });
      expect(res2).toMatchObject({
        activity: { id: 102 },
        reason: 'fuzzy',
        mappingType: 'FUZZY',
        matchingFields: {
          matcherVersion: 'cross-source-v3',
          matchRule: 'indoor_zero_distance_cross_source',
        },
      });
      expect(res2.confidence).toBeGreaterThanOrEqual(0.85);
    });
  });

  describe('T-08-2: Group B (u_5a453949f600) same-source Strava dual-watch 1.0s diff & power promotion', () => {
    const amazfitStart = '2026-12-28T06:43:56.000Z';
    const garminStart = '2026-12-28T06:43:55.000Z';

    const amazfitRow = {
      id: 201,
      userId: 'u-dual-watch',
      sportType: 'RUN',
      sportDefinitionCode: 'ROAD_RUNNING',
      subSport: null,
      activityName: 'Morning Run',
      startTime: new Date(amazfitStart),
      elapsedTime: 4441,
      timerTime: 4292,
      distance: 13050.5,
      startLat: 31.2304,
      startLng: 121.4737,
      endLat: 31.2306,
      endLng: 121.4739,
      avgHeartRate: 140,
      avgPower: 265,
      activitySources: [
        {
          sourceKind: 'STRAVA',
          sourceUid: 'strava:amazfit-1',
          isPrimary: true,
          metadata: {
            deviceName: 'Amazfit Cheetah (Round)',
            datasetQuality: { score: 96, powerCoverage: 1 },
          },
        },
      ],
    };

    const garminRow = {
      id: 202,
      userId: 'u-dual-watch',
      sportType: 'RUN',
      sportDefinitionCode: 'ROAD_RUNNING',
      subSport: null,
      activityName: 'Morning Run',
      startTime: new Date(garminStart),
      elapsedTime: 4448,
      timerTime: 4296,
      distance: 13017.6,
      startLat: 31.2305,
      startLng: 121.4738,
      endLat: 31.2305,
      endLng: 121.4738,
      avgHeartRate: 135,
      avgPower: null,
      activitySources: [
        {
          sourceKind: 'STRAVA',
          sourceUid: 'strava:garmin-2',
          isPrimary: true,
          metadata: {
            deviceName: 'Garmin Forerunner 55',
            datasetQuality: { score: 74, powerCoverage: 0 },
          },
        },
      ],
    };

    const amazfitPayload = {
      source: {
        kind: 'STRAVA',
        sourceUid: 'strava:amazfit-1',
        sourceChecksum: '1'.repeat(64),
      },
      identity: { dedupeKey: 'dk-a', datasetChecksum: '1'.repeat(64) },
      summary: {
        sportType: 'RUN',
        subSportType: 'ROAD_RUNNING',
        name: 'Morning Run',
        startTime: amazfitStart,
        elapsedTime: 4441,
        timerTime: 4292,
        distance: 13050.5,
        startLat: 31.2304,
        startLng: 121.4737,
        endLat: 31.2306,
        endLng: 121.4739,
        avgHeartRate: 140,
        avgPower: 265,
      },
      metadata: { deviceName: 'Amazfit Cheetah (Round)' },
      laps: [],
      records: [],
      lengths: [],
    } as unknown as CanonicalActivityPayload;

    const garminPayload = {
      source: {
        kind: 'STRAVA',
        sourceUid: 'strava:garmin-2',
        sourceChecksum: '2'.repeat(64),
      },
      identity: { dedupeKey: 'dk-g', datasetChecksum: '2'.repeat(64) },
      summary: {
        sportType: 'RUN',
        subSportType: 'ROAD_RUNNING',
        name: 'Morning Run',
        startTime: garminStart,
        elapsedTime: 4448,
        timerTime: 4296,
        distance: 13017.6,
        startLat: 31.2305,
        startLng: 121.4738,
        endLat: 31.2305,
        endLng: 121.4738,
        avgHeartRate: 135,
      },
      metadata: { deviceName: 'Garmin Forerunner 55' },
      laps: [],
      records: [],
      lengths: [],
    } as unknown as CanonicalActivityPayload;

    it('merges same-source STRAVA + STRAVA dual-watch recordings in both arrival orders', async () => {
      // Order 1: Garmin arrived first, Amazfit arrives second via Strava webhook
      const prisma1 = makeBasePrisma();
      prisma1.activity.findMany
        .mockResolvedValueOnce([] as never) // cross-source fuzzyMatch finds nothing
        .mockResolvedValueOnce([garminRow] as never); // sameSourceDualDeviceMatch finds Garmin Strava row
      const service1 = new ActivityAssociationService(prisma1 as never);
      const res1 = await service1.resolve({
        userId: 'u-dual-watch',
        payload: amazfitPayload,
      });
      expect(res1).toMatchObject({
        activity: { id: 202 },
        reason: 'fuzzy',
        mappingType: 'FUZZY',
        matchingFields: {
          matchRule: 'same_source_dual_device',
          sameSourceKind: 'STRAVA',
          leftDevice: 'amazfit cheetah (round)',
          rightDevice: 'garmin forerunner 55',
        },
      });
      expect(res1.confidence).toBeGreaterThanOrEqual(0.9);

      // Order 2: Amazfit arrived first, Garmin arrives second via Strava webhook
      const prisma2 = makeBasePrisma();
      prisma2.activity.findMany
        .mockResolvedValueOnce([] as never)
        .mockResolvedValueOnce([amazfitRow] as never);
      const service2 = new ActivityAssociationService(prisma2 as never);
      const res2 = await service2.resolve({
        userId: 'u-dual-watch',
        payload: garminPayload,
      });
      expect(res2).toMatchObject({
        activity: { id: 201 },
        reason: 'fuzzy',
        mappingType: 'FUZZY',
        matchingFields: {
          matchRule: 'same_source_dual_device',
          sameSourceKind: 'STRAVA',
        },
      });
    });

    it('promotes power-equipped Amazfit Cheetah over non-power Garmin Forerunner 55 regardless of arrival order', () => {
      const selector = new ActivityDatasetSelectorService();
      const amazfitQuality: DatasetQuality = {
        version: 'v2',
        profile: 'RUN',
        score: 96,
        recordCount: 4292,
        recordDensity: 1,
        gpsCoverage: 1,
        heartRateCoverage: 1,
        powerCoverage: 1,
        cadenceCoverage: 1,
        speedCoverage: 1,
        lapCount: 13,
        lengthCount: 0,
      };
      const garminQuality: DatasetQuality = {
        version: 'v2',
        profile: 'RUN',
        score: 74,
        recordCount: 4296,
        recordDensity: 1,
        gpsCoverage: 1,
        heartRateCoverage: 1,
        powerCoverage: 0,
        cadenceCoverage: 0.9,
        speedCoverage: 1,
        lapCount: 13,
        lengthCount: 0,
      };

      // Garmin first, Amazfit second -> Amazfit MUST promote
      expect(
        selector.shouldPromote({
          incoming: amazfitQuality,
          current: garminQuality,
          sameChecksum: false,
          incomingSourceKind: 'STRAVA',
          currentSourceKind: 'STRAVA',
        }),
      ).toBe(true);

      // Amazfit first, Garmin second -> Garmin MUST NOT demote Amazfit
      expect(
        selector.shouldPromote({
          incoming: garminQuality,
          current: amazfitQuality,
          sameChecksum: false,
          incomingSourceKind: 'STRAVA',
          currentSourceKind: 'STRAVA',
        }),
      ).toBe(false);

      // Even if total score gap < 10, full power channel promotes over non-power equal score
      expect(
        selector.shouldPromote({
          incoming: { ...amazfitQuality, score: 85 },
          current: { ...garminQuality, score: 82 },
          sameChecksum: false,
          incomingSourceKind: 'STRAVA',
          currentSourceKind: 'STRAVA',
        }),
      ).toBe(true);
    });

    it('merges dual-watch recordings with up to 50s start offset when time IoU >= 0.85', () => {
      const baseMs = Date.parse('2026-12-28T07:00:00.000Z');
      const match = evaluateSameSourceDualDeviceMatch({
        leftStartMs: baseMs,
        rightStartMs: baseMs + 50_000,
        leftElapsedTime: 3600,
        rightElapsedTime: 3570,
        leftDistance: 10020,
        rightDistance: 9980,
        leftStartLat: 31.23,
        leftStartLng: 121.47,
        rightStartLat: 31.2301,
        rightStartLng: 121.4701,
        leftDevice: 'Garmin Forerunner 965',
        rightDevice: 'COROS PACE 3',
      });
      expect(match).not.toBeNull();
      expect(match?.evidence.timeIntervalIoU).toBeGreaterThanOrEqual(0.85);
    });
  });

  describe('T-08-3: Strict anti-false-merge guardrails (warmup + main, separate workouts, same-watch split)', () => {
    it('NEVER merges sequential warmup (15min) + main set (45min) with 30s gap (IoU = 0)', () => {
      const warmupStart = Date.parse('2026-12-28T07:00:00.000Z');
      const mainStart = warmupStart + (900 + 30) * 1000;

      expect(computeTimeIntervalIoU(warmupStart, 900, mainStart, 2700)).toBe(0);
      expect(
        evaluateSameSourceDualDeviceMatch({
          leftStartMs: warmupStart,
          rightStartMs: mainStart,
          leftElapsedTime: 900,
          rightElapsedTime: 2700,
          leftDistance: 2500,
          rightDistance: 8500,
          leftDevice: 'Garmin Forerunner 965',
          rightDevice: 'Amazfit Cheetah',
        }),
      ).toBeNull();
      expect(
        evaluateCrossSourceActivityMatch({
          startDiffSeconds: 930,
          leftElapsedTime: 900,
          rightElapsedTime: 2700,
          leftDistance: 2500,
          rightDistance: 8500,
        }),
      ).toBeNull();
    });

    it('NEVER merges same-day morning + evening runs from the same watch', () => {
      const morning = Date.parse('2026-12-28T07:00:00.000Z');
      const evening = Date.parse('2026-12-28T18:30:00.000Z');
      expect(
        evaluateSameSourceDualDeviceMatch({
          leftStartMs: morning,
          rightStartMs: evening,
          leftElapsedTime: 3600,
          rightElapsedTime: 3600,
          leftDistance: 10000,
          rightDistance: 10000,
          leftDevice: 'Garmin Forerunner 55',
          rightDevice: 'Garmin Forerunner 55',
        }),
      ).toBeNull();
    });

    it('NEVER merges same-minute start with incompatible distances (2km vs 13km)', () => {
      const start = Date.parse('2026-12-28T07:00:00.000Z');
      expect(
        evaluateSameSourceDualDeviceMatch({
          leftStartMs: start,
          rightStartMs: start + 2_000,
          leftElapsedTime: 3600,
          rightElapsedTime: 3600,
          leftDistance: 2000,
          rightDistance: 13000,
          leftDevice: 'Amazfit Cheetah',
          rightDevice: 'Garmin Forerunner 55',
        }),
      ).toBeNull();
    });

    it('NEVER merges same-watch slightly offset split recordings beyond tight duplicate bounds', () => {
      const start = Date.parse('2026-12-28T07:00:00.000Z');
      expect(
        evaluateSameSourceDualDeviceMatch({
          leftStartMs: start,
          rightStartMs: start + 20_000,
          leftElapsedTime: 1800,
          rightElapsedTime: 1775,
          leftDistance: 5000,
          rightDistance: 4940,
          leftDevice: 'Garmin Forerunner 55',
          rightDevice: 'Garmin Forerunner 55',
        }),
      ).toBeNull();
    });
  });
});
