import { ActivityAssociationService } from '../activity-association.service';
import { ActivityDatasetSelectorService } from '../activity-dataset-selector.service';
import type { CanonicalActivityPayload } from '../canonical-activity.types';
import { describe, expect, it, jest } from '@jest/globals';

function payload(kind: string, checksum = 'a'.repeat(64)) {
  return {
    source: { kind, sourceUid: `${kind}:1`, sourceChecksum: checksum },
    identity: { dedupeKey: 'dedupe', datasetChecksum: checksum },
    summary: {
      sportType: 'RUN',
      startTime: '2026-08-05T10:00:00.000Z',
      elapsedTime: 3600,
      distance: 10000,
    },
    laps: [],
    records: [],
    lengths: [],
  } as never;
}

function setup() {
  const activity = {
    id: 1,
    userId: 'user-1',
    sportType: 'RUN',
    startTime: new Date('2026-08-05T10:00:20.000Z'),
    elapsedTime: 3590,
    distance: 9950,
  };
  const prisma = {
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
  return {
    activity,
    prisma,
    service: new ActivityAssociationService(prisma as never),
  };
}

describe('ActivityAssociationService', () => {
  it('associates identical SHA-256 across manual and third-party sources', async () => {
    const { activity, prisma, service } = setup();
    prisma.activitySource.findFirst.mockResolvedValue({ activity } as never);

    await expect(
      service.resolve({ userId: 'user-1', payload: payload('INTERVALS_ICU') }),
    ).resolves.toMatchObject({
      activity: { id: 1 },
      reason: 'checksum',
      mappingType: 'EXACT',
      confidence: 1,
    });
  });

  it('auto-fuzzy-matches a unique cross-source candidate', async () => {
    const { activity, prisma, service } = setup();
    prisma.activity.findMany.mockResolvedValue([activity] as never);

    await expect(
      service.resolve({
        userId: 'user-1',
        payload: payload('FILE', 'b'.repeat(64)),
      }),
    ).resolves.toMatchObject({
      activity: { id: 1 },
      reason: 'fuzzy',
      mappingType: 'FUZZY',
    });

    prisma.activity.findMany.mockResolvedValue([activity] as never);
    await expect(
      service.resolve({
        userId: 'user-1',
        payload: payload('INTERVALS_ICU', 'c'.repeat(64)),
      }),
    ).resolves.toMatchObject({
      activity: { id: 1 },
      reason: 'fuzzy',
      mappingType: 'FUZZY',
    });
  });

  it('associates one source-independent canonical dedupe candidate', async () => {
    const { activity, prisma, service } = setup();
    prisma.activitySource.findMany.mockResolvedValue([
      { activityId: activity.id, activity },
    ] as never);

    await expect(
      service.resolve({
        userId: 'user-1',
        payload: payload('INTERVALS_ICU', 'e'.repeat(64)),
      }),
    ).resolves.toMatchObject({
      activity: { id: 1 },
      reason: 'dedupe',
      mappingType: 'FUZZY',
      confidence: 0.98,
    });
  });

  it('does not use an ambiguous canonical dedupe key', async () => {
    const { activity, prisma, service } = setup();
    prisma.activitySource.findMany.mockResolvedValue([
      { activityId: 1, activity },
      { activityId: 2, activity: { ...activity, id: 2 } },
    ] as never);
    prisma.activity.findMany.mockResolvedValue([] as never);

    await expect(
      service.resolve({
        userId: 'user-1',
        payload: payload('INTERVALS_ICU', 'f'.repeat(64)),
      }),
    ).resolves.toMatchObject({ activity: null, reason: 'new' });
  });

  it('associates matching HealthKit workout UUID across direct watch upload and Apple Health', async () => {
    const { activity, prisma, service } = setup();
    prisma.activitySource.findFirst
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce({
        activity,
        sourceKind: 'FILE',
      } as never);

    await expect(
      service.resolve({
        userId: 'user-1',
        payload: {
          source: {
            kind: 'APPLE_HEALTH',
            sourceUid: 'apple_health:hk-1',
            externalId: 'HK:550E8400-E29B-41D4-A716-446655440000',
            sourceChecksum: '9'.repeat(64),
          },
          identity: {
            dedupeKey: 'dedupe-hk',
            datasetChecksum: '9'.repeat(64),
          },
          summary: {
            sportType: 'RUN',
            startTime: '2026-08-05T10:00:00.000Z',
            elapsedTime: 3600,
            distance: 10000,
          },
          laps: [],
          records: [],
          lengths: [],
        } as never,
      }),
    ).resolves.toMatchObject({
      activity: { id: 1 },
      reason: 'provider',
      mappingType: 'EXACT',
      confidence: 1,
      matchingFields: {
        healthKitWorkoutExternalId: 'hk:550e8400-e29b-41d4-a716-446655440000',
        matchedSourceKind: 'FILE',
      },
    });
  });

  it('does not auto-merge when two fuzzy candidates are equally plausible', async () => {
    const { activity, prisma, service } = setup();
    prisma.activity.findMany.mockResolvedValue([
      activity,
      { ...activity, id: 2 },
    ] as never);

    await expect(
      service.resolve({
        userId: 'user-1',
        payload: payload('FILE', 'd'.repeat(64)),
      }),
    ).resolves.toMatchObject({ activity: null, reason: 'new' });
  });

  describe('truncated GPS prefix auto-merge', () => {
    const baseStartIso = '2026-08-05T10:00:00.000Z';
    const baseStartMs = Date.parse(baseStartIso);
    const metersPerDegLat = 111_320;
    const baseLat = 40.0;
    const baseLng = -105.0;

    function buildRecords(args: {
      startMs: number;
      durationSeconds: number;
      richMetrics: boolean;
      stepSeconds?: number;
    }): CanonicalActivityPayload['records'] {
      const stepSeconds = args.stepSeconds ?? 2;
      const records: CanonicalActivityPayload['records'] = [];
      for (let sec = 0; sec <= args.durationSeconds; sec += stepSeconds) {
        const travelMeters =
          sec <= 388
            ? (sec / 388) * 607
            : 607 +
              ((sec - 388) / Math.max(1, args.durationSeconds - 388)) * 77;
        records.push({
          timestamp: new Date(args.startMs + sec * 1000).toISOString(),
          positionLat: baseLat + travelMeters / metersPerDegLat,
          positionLong: baseLng,
          speed: 1.6,
          ...(args.richMetrics
            ? { heartRate: 152, cadence: 170, power: 230 }
            : {}),
        });
      }
      return records;
    }

    function buildShortPayload(): CanonicalActivityPayload {
      const records = buildRecords({
        startMs: baseStartMs,
        durationSeconds: 388,
        richMetrics: false,
      });
      return {
        source: {
          kind: 'FILE',
          sourceUid: 'file:short-1',
          sourceChecksum: '1'.repeat(64),
        },
        identity: {
          sourceUid: 'file:short-1',
          dedupeKey: 'dedupe-short',
          datasetChecksum: '1'.repeat(64),
        },
        summary: {
          sportType: 'RUN',
          startTime: new Date(baseStartMs).toISOString(),
          elapsedTime: 388,
          distance: 607,
          startLat: records[0]!.positionLat,
          startLng: records[0]!.positionLong,
          endLat: records[records.length - 1]!.positionLat,
          endLng: records[records.length - 1]!.positionLong,
        },
        laps: [],
        records,
        lengths: [],
      };
    }

    function buildLongPayload(): CanonicalActivityPayload {
      const startMs = baseStartMs + 5_000;
      const records = buildRecords({
        startMs,
        durationSeconds: 599,
        richMetrics: true,
      });
      return {
        source: {
          kind: 'GARMIN',
          sourceUid: 'garmin:long-1',
          sourceChecksum: '2'.repeat(64),
        },
        identity: {
          sourceUid: 'garmin:long-1',
          dedupeKey: 'dedupe-long',
          datasetChecksum: '2'.repeat(64),
        },
        summary: {
          sportType: 'RUN',
          startTime: new Date(startMs).toISOString(),
          elapsedTime: 599,
          distance: 684,
          startLat: records[0]!.positionLat,
          startLng: records[0]!.positionLong,
          endLat: records[records.length - 1]!.positionLat,
          endLng: records[records.length - 1]!.positionLong,
        },
        laps: [{ index: 0, elapsedTime: 599, distance: 684 }],
        records,
        lengths: [],
      };
    }

    function toTimelineSegment(
      records: CanonicalActivityPayload['records'],
    ): [number, number, number][] {
      return records.map((r) => [
        Date.parse(r.timestamp!),
        r.positionLong!,
        r.positionLat!,
      ]);
    }

    it('merges short-first then long-second via Parquet track and lets dataset selector promote the complete higher-score source', async () => {
      const { prisma } = setup();
      const shortPayload = buildShortPayload();
      const longPayload = buildLongPayload();
      const existingShortActivity = {
        id: 101,
        userId: 'user-1',
        sportType: 'RUN',
        startTime: new Date(shortPayload.summary.startTime!),
        elapsedTime: shortPayload.summary.elapsedTime,
        distance: shortPayload.summary.distance,
        startLat: shortPayload.summary.startLat,
        startLng: shortPayload.summary.startLng,
        endLat: shortPayload.summary.endLat,
        endLng: shortPayload.summary.endLng,
      };
      prisma.activity.findMany.mockResolvedValue([
        existingShortActivity,
      ] as never);

      const getActivityTimelineTrack = jest.fn(async () => ({
        status: 'available' as const,
        segments: [toTimelineSegment(shortPayload.records)],
      }));
      const service = new ActivityAssociationService(
        prisma as never,
        { getActivityTimelineTrack } as never,
      );

      const decision = await service.resolve({
        userId: 'user-1',
        payload: longPayload,
      });

      expect(decision).toMatchObject({
        activity: { id: 101 },
        reason: 'fuzzy',
        mappingType: 'FUZZY',
        matchingFields: {
          matchRule: 'truncated_gps_prefix_overlap',
          gpsPrefixOverlap: {
            shorterSide: 'right',
            shorterElapsedSeconds: 388,
            longerElapsedSeconds: 599,
          },
        },
      });
      expect(getActivityTimelineTrack).toHaveBeenCalledWith(101);

      const selector = new ActivityDatasetSelectorService();
      const shortQuality = selector.evaluate(shortPayload);
      const longQuality = selector.evaluate(longPayload);
      expect(longQuality.score).toBeGreaterThanOrEqual(shortQuality.score + 10);
      expect(
        selector.shouldPromote({
          incoming: longQuality,
          current: shortQuality,
          sameChecksum: false,
          incomingSourceKind: 'GARMIN',
          currentSourceKind: 'FILE',
        }),
      ).toBe(true);
    });

    it('merges long-first then short-second symmetrically and keeps the complete higher-score source as primary', async () => {
      const { prisma } = setup();
      const shortPayload = buildShortPayload();
      const longPayload = buildLongPayload();
      const existingLongActivity = {
        id: 202,
        userId: 'user-1',
        sportType: 'RUN',
        startTime: new Date(longPayload.summary.startTime!),
        elapsedTime: longPayload.summary.elapsedTime,
        distance: longPayload.summary.distance,
        startLat: longPayload.summary.startLat,
        startLng: longPayload.summary.startLng,
        endLat: longPayload.summary.endLat,
        endLng: longPayload.summary.endLng,
      };
      prisma.activity.findMany.mockResolvedValue([
        existingLongActivity,
      ] as never);

      const getActivityTimelineTrack = jest.fn(async () => ({
        status: 'available' as const,
        segments: [toTimelineSegment(longPayload.records)],
      }));
      const service = new ActivityAssociationService(
        prisma as never,
        { getActivityTimelineTrack } as never,
      );

      const decision = await service.resolve({
        userId: 'user-1',
        payload: shortPayload,
      });

      expect(decision).toMatchObject({
        activity: { id: 202 },
        reason: 'fuzzy',
        mappingType: 'FUZZY',
        matchingFields: {
          matchRule: 'truncated_gps_prefix_overlap',
          gpsPrefixOverlap: {
            shorterSide: 'left',
            shorterElapsedSeconds: 388,
            longerElapsedSeconds: 599,
          },
        },
      });

      const selector = new ActivityDatasetSelectorService();
      expect(
        selector.shouldPromote({
          incoming: selector.evaluate(shortPayload),
          current: selector.evaluate(longPayload),
          sameChecksum: false,
          incomingSourceKind: 'FILE',
          currentSourceKind: 'GARMIN',
        }),
      ).toBe(false);
    });

    it('falls back to primary canonicalSnapshot records when Parquet track is unavailable', async () => {
      const { prisma } = setup();
      const shortPayload = buildShortPayload();
      const longPayload = buildLongPayload();
      const existingShortActivity = {
        id: 303,
        userId: 'user-1',
        sportType: 'RUN',
        startTime: new Date(shortPayload.summary.startTime!),
        elapsedTime: shortPayload.summary.elapsedTime,
        distance: shortPayload.summary.distance,
        startLat: shortPayload.summary.startLat,
        startLng: shortPayload.summary.startLng,
      };
      prisma.activity.findMany.mockResolvedValue([
        existingShortActivity,
      ] as never);
      prisma.activitySource.findFirst
        .mockResolvedValueOnce(null as never) // checksum lookup
        .mockResolvedValueOnce({
          canonicalSnapshot: { payload: { records: shortPayload.records } },
        } as never);

      const getActivityTimelineTrack = jest.fn(async () => ({
        status: 'unavailable' as const,
        reason: 'NO_TRACK' as const,
      }));
      const service = new ActivityAssociationService(
        prisma as never,
        { getActivityTimelineTrack } as never,
      );

      await expect(
        service.resolve({ userId: 'user-1', payload: longPayload }),
      ).resolves.toMatchObject({
        activity: { id: 303 },
        reason: 'fuzzy',
        matchingFields: { matchRule: 'truncated_gps_prefix_overlap' },
      });
    });

    it('degrades safely without throwing when candidate Parquet track loading fails', async () => {
      const { prisma } = setup();
      const shortPayload = buildShortPayload();
      const longPayload = buildLongPayload();
      prisma.activity.findMany.mockResolvedValue([
        {
          id: 404,
          userId: 'user-1',
          sportType: 'RUN',
          startTime: new Date(shortPayload.summary.startTime!),
          elapsedTime: shortPayload.summary.elapsedTime,
          distance: shortPayload.summary.distance,
          startLat: shortPayload.summary.startLat,
          startLng: shortPayload.summary.startLng,
        },
      ] as never);

      const getActivityTimelineTrack = jest.fn(async () => {
        throw new Error('storage read timeout');
      });
      const service = new ActivityAssociationService(
        prisma as never,
        { getActivityTimelineTrack } as never,
      );

      await expect(
        service.resolve({ userId: 'user-1', payload: longPayload }),
      ).resolves.toMatchObject({ activity: null, reason: 'new' });
    });

    it('skips trajectory I/O when metadata pre-gates fail (start diff > 10s or indoor activity)', async () => {
      const { prisma } = setup();
      const shortPayload = buildShortPayload();
      const longPayload = buildLongPayload();
      const getActivityTimelineTrack = jest.fn(async () => ({
        status: 'available' as const,
        segments: [toTimelineSegment(shortPayload.records)],
      }));
      const service = new ActivityAssociationService(
        prisma as never,
        { getActivityTimelineTrack } as never,
      );

      // Start diff = 15s (> 10s) and indoor candidate without startLat/startLng.
      prisma.activity.findMany.mockResolvedValue([
        {
          id: 505,
          userId: 'user-1',
          sportType: 'RUN',
          startTime: new Date(baseStartMs - 10_000),
          elapsedTime: 388,
          distance: 607,
          startLat: shortPayload.summary.startLat,
          startLng: shortPayload.summary.startLng,
        },
        {
          id: 506,
          userId: 'user-1',
          sportType: 'RUN',
          startTime: new Date(baseStartMs + 5_000),
          elapsedTime: 388,
          distance: 607,
          startLat: null,
          startLng: null,
        },
      ] as never);

      await expect(
        service.resolve({ userId: 'user-1', payload: longPayload }),
      ).resolves.toMatchObject({ activity: null, reason: 'new' });
      expect(getActivityTimelineTrack).not.toHaveBeenCalled();
    });

    it('merges APPLE_HEALTH summary (no GPS, timerTime-only, UNKNOWN+WALKING) with STRAVA GPS activity at 0s/0m diff (I-08-B #1)', async () => {
      const { prisma, service } = setup();
      const stravaActivity = {
        id: 701,
        userId: 'user-1',
        sportType: 'RUN',
        sportDefinitionCode: 'WALKING',
        startTime: new Date('2026-12-17T12:25:24.000Z'),
        elapsedTime: 3651,
        timerTime: 3651,
        distance: 11618.9,
        startLat: 31.2304,
        startLng: 121.4737,
        endLat: 31.2404,
        endLng: 121.4837,
      };
      prisma.activity.findMany.mockResolvedValue([stravaActivity] as never);

      const appleHealthPayload: CanonicalActivityPayload = {
        source: {
          kind: 'APPLE_HEALTH',
          sourceUid: 'apple_health:walk-1',
          sourceChecksum: '7'.repeat(64),
        },
        identity: {
          sourceUid: 'apple_health:walk-1',
          dedupeKey: 'dedupe-ah-walk',
          datasetChecksum: '7'.repeat(64),
        },
        summary: {
          sportType: 'UNKNOWN',
          subSportType: 'WALKING',
          startTime: '2026-12-17T12:25:24.000Z',
          timerTime: 3651,
          elapsedTime: undefined,
          distance: 11618.9,
        },
        laps: [],
        records: [],
        lengths: [],
      };

      await expect(
        service.resolve({ userId: 'user-1', payload: appleHealthPayload }),
      ).resolves.toMatchObject({
        activity: { id: 701 },
        reason: 'fuzzy',
        mappingType: 'FUZZY',
      });
    });

    it('triggers truncated GPS prefix match when candidate has null/zero cold-start startLat but valid endLat and timerTime-only duration (I-08-B #3)', async () => {
      const { prisma } = setup();
      const shortPayload = buildShortPayload();
      const longPayload = buildLongPayload();
      const existingColdStartShort = {
        id: 702,
        userId: 'user-1',
        sportType: 'RUN',
        startTime: new Date(shortPayload.summary.startTime!),
        elapsedTime: null,
        timerTime: 388,
        distance: 607,
        startLat: 0,
        startLng: 0,
        endLat: shortPayload.summary.endLat,
        endLng: shortPayload.summary.endLng,
      };
      prisma.activity.findMany.mockResolvedValue([
        existingColdStartShort,
      ] as never);

      const getActivityTimelineTrack = jest.fn(async () => ({
        status: 'available' as const,
        segments: [toTimelineSegment(shortPayload.records)],
      }));
      const service = new ActivityAssociationService(
        prisma as never,
        { getActivityTimelineTrack } as never,
      );

      await expect(
        service.resolve({ userId: 'user-1', payload: longPayload }),
      ).resolves.toMatchObject({
        activity: { id: 702 },
        reason: 'fuzzy',
        matchingFields: { matchRule: 'truncated_gps_prefix_overlap' },
      });
    });

    it('filters fuzzyMatch candidates to state=1 and mergedIntoActivityId=null and merges cross-source treadmill runs symmetrically', async () => {
      const startIso = '2026-12-30T16:00:00.000Z';
      const garminTreadmill = {
        id: 801,
        userId: 'user-1',
        sportType: 'RUN',
        sportDefinitionCode: 'TREADMILL_RUNNING',
        subSport: 1,
        activityName: 'Treadmill Run',
        startTime: new Date(startIso),
        elapsedTime: 1080,
        timerTime: 1080,
        distance: 3000,
        startLat: null,
        startLng: null,
        endLat: null,
        endLng: null,
        avgHeartRate: 144,
        avgPower: 328.6,
        activitySources: [{ metadata: { deviceName: 'Garmin fenix 8 Pro' } }],
      };
      const stravaPayload = {
        source: {
          kind: 'STRAVA',
          sourceUid: 'strava:treadmill-1',
          sourceChecksum: '8'.repeat(64),
        },
        identity: {
          sourceUid: 'strava:treadmill-1',
          dedupeKey: 'dedupe-strava-treadmill',
          datasetChecksum: '8'.repeat(64),
        },
        summary: {
          sportType: 'RUN',
          subSportType: 'TREADMILL_RUNNING',
          name: 'Treadmill Run',
          startTime: startIso,
          elapsedTime: 1081,
          timerTime: 1081,
          distance: 2836.6,
          avgHeartRate: 144,
          avgPower: 328.6,
        },
        metadata: { deviceName: 'Garmin fēnix 8 Pro' },
        laps: [],
        records: [],
        lengths: [],
      } as unknown as CanonicalActivityPayload;

      const { prisma, service } = setup();
      prisma.activity.findMany.mockResolvedValueOnce([
        garminTreadmill,
      ] as never);

      const decision = await service.resolve({
        userId: 'user-1',
        payload: stravaPayload,
      });
      expect(decision).toMatchObject({
        activity: { id: 801 },
        reason: 'fuzzy',
        mappingType: 'FUZZY',
        matchingFields: {
          matchRule: 'indoor_telemetry_cross_source',
        },
      });
      expect(decision.confidence).toBeGreaterThanOrEqual(0.85);
      expect(prisma.activity.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: 'user-1',
            state: 1,
            mergedIntoActivityId: null,
          }),
        }),
      );
    });

    it('filters canonical dedupeKey candidates to state=1 and mergedIntoActivityId=null so hidden or merged activities never interfere', async () => {
      const { activity, prisma, service } = setup();
      prisma.activitySource.findMany.mockResolvedValueOnce([
        {
          activityId: 901,
          activity: {
            ...activity,
            id: 901,
            state: 0,
            mergedIntoActivityId: null,
          },
        },
        {
          activityId: 902,
          activity: { ...activity, id: 902, state: 1, mergedIntoActivityId: 1 },
        },
        {
          activityId: 1,
          activity: {
            ...activity,
            id: 1,
            state: 1,
            mergedIntoActivityId: null,
          },
        },
      ] as never);

      await expect(
        service.resolve({
          userId: 'user-1',
          payload: payload('INTERVALS_ICU', 'e'.repeat(64)),
        }),
      ).resolves.toMatchObject({
        activity: { id: 1 },
        reason: 'dedupe',
        mappingType: 'FUZZY',
        confidence: 0.98,
      });

      expect(prisma.activitySource.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: 'user-1',
            dedupeKey: 'dedupe',
            isActive: true,
            activity: {
              state: 1,
              mergedIntoActivityId: null,
            },
          }),
        }),
      );
    });
  });
});
