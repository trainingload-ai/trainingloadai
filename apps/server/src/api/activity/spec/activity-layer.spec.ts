import { describe, expect, it, jest } from '@jest/globals';
import * as polyline from '@mapbox/polyline';
import {
  computePolylineBoundsAndCenter,
  decimateEncodedPolyline,
  MAX_OVERVIEW_POLYLINE_POINTS,
} from '@/utils/activity-polyline.util';
import { ActivityMapDerivationService } from '../activity-map-derivation.service';
import { ActivityService } from '../activity.service';

function makeDensePolyline(pointCount: number): string {
  const coords: Array<[number, number]> = [];
  for (let i = 0; i < pointCount; i++) {
    coords.push([31.2 + i * 0.0001, 121.4 + i * 0.0001]);
  }
  return polyline.encode(coords);
}

describe('activity-polyline.util overview decimation & bounds', () => {
  it('keeps short polylines untouched and decimates dense tracks while preserving endpoints', () => {
    const shortTrack = makeDensePolyline(40);
    expect(decimateEncodedPolyline(shortTrack, MAX_OVERVIEW_POLYLINE_POINTS)).toBe(
      shortTrack,
    );

    const denseTrack = makeDensePolyline(3600);
    const decimated = decimateEncodedPolyline(
      denseTrack,
      MAX_OVERVIEW_POLYLINE_POINTS,
    );
    const originalCoords = polyline.decode(denseTrack);
    const decimatedCoords = polyline.decode(decimated);

    expect(decimatedCoords).toHaveLength(MAX_OVERVIEW_POLYLINE_POINTS);
    expect(decimatedCoords[0]).toEqual(originalCoords[0]);
    expect(decimatedCoords[decimatedCoords.length - 1]).toEqual(
      originalCoords[originalCoords.length - 1],
    );
    expect(decimated.length).toBeLessThan(denseTrack.length / 5);
  });

  it('computes bounds ([SW, NE] lat/lng) and center ([lng, lat]) accurately in one pass', () => {
    const p1 = polyline.encode([
      [30.0, 120.0],
      [31.0, 122.0],
    ]);
    const p2 = polyline.encode([
      [32.0, 121.0],
      [30.5, 124.0],
    ]);
    const result = computePolylineBoundsAndCenter([
      { polyline: p1 },
      { polyline: p2 },
    ]);

    expect(result.bounds).toEqual([
      [30.0, 120.0],
      [32.0, 124.0],
    ]);
    expect(result.center).toEqual([122.0, 31.0]);
    expect(computePolylineBoundsAndCenter([])).toEqual({});
  });
});

describe('ActivityMapDerivationService.getActivitiesLayersBatch', () => {
  it('resolves cached segments and legacy rows in batched queries with zero DuckDB calls', async () => {
    const segA = polyline.encode([
      [31.2, 121.4],
      [31.21, 121.41],
    ]);
    const legacyB = makeDensePolyline(1200);
    const prisma = {
      activityPolylineSegment: {
        findMany: jest.fn(async () => [{ activityId: 1, polyline: segA }]),
      },
      activityPolyline: {
        findMany: jest.fn(async () => [{ activityId: 2, polyline: legacyB }]),
      },
    };
    const sensorData = { getActivitiesLocationData: jest.fn() };
    const thumbJobs = { enqueueForActivity: jest.fn(async () => undefined) };

    const service = new ActivityMapDerivationService(
      prisma as never,
      sensorData as never,
      thumbJobs as never,
      { t: jest.fn((key: string) => key) } as never,
    );

    const maps = await service.getActivitiesLayersBatch(
      [
        { id: 1, hashId: 'h-1', userId: 'u-1', elapsedTime: 1800 },
        { id: 2, hashId: 'h-2', userId: 'u-1', elapsedTime: 7200 },
      ],
      { maxPointsPerPolyline: MAX_OVERVIEW_POLYLINE_POINTS },
    );

    expect(prisma.activityPolylineSegment.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.activityPolyline.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.activityPolyline.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { activityId: { in: [2] } },
      }),
    );
    expect(sensorData.getActivitiesLocationData).not.toHaveBeenCalled();
    expect(thumbJobs.enqueueForActivity).not.toHaveBeenCalled();
    expect(maps).toHaveLength(2);
    expect(maps[0]).toEqual({ hashId: 'h-1', polyline: segA });
    expect(maps[1].hashId).toBe('h-2');
    expect(polyline.decode(maps[1].polyline)).toHaveLength(
      MAX_OVERVIEW_POLYLINE_POINTS,
    );
  });

  it('batches cold cache misses into a single DuckDB getActivitiesLocationData call and persists results', async () => {
    const coldTrack = polyline.encode([
      [39.9, 116.4],
      [39.91, 116.41],
    ]);
    const tx = {
      $executeRaw: jest.fn(async () => 1),
      activityPolyline: {
        upsert: jest.fn(async () => undefined),
        deleteMany: jest.fn(async () => undefined),
      },
    };
    const prisma = {
      activityPolylineSegment: {
        findMany: jest.fn(async () => []),
      },
      activityPolyline: {
        findMany: jest.fn(async () => []),
      },
      $transaction: jest.fn(async (fn: (client: typeof tx) => Promise<void>) =>
        fn(tx),
      ),
    };
    const sensorData = {
      getActivitiesLocationData: jest.fn(async () => [
        { hashId: 'h-10', polyline: coldTrack },
      ]),
    };
    const thumbJobs = { enqueueForActivity: jest.fn(async () => undefined) };

    const service = new ActivityMapDerivationService(
      prisma as never,
      sensorData as never,
      thumbJobs as never,
      { t: jest.fn((key: string) => key) } as never,
    );

    const maps = await service.getActivitiesLayersBatch(
      [
        { id: 10, hashId: 'h-10', userId: 'u-1', elapsedTime: 3600 },
        { id: 11, hashId: 'h-11', userId: 'u-1', elapsedTime: 3600 },
      ],
      { samplingPercentage: 50, maxPointsPerPolyline: MAX_OVERVIEW_POLYLINE_POINTS },
    );

    expect(sensorData.getActivitiesLocationData).toHaveBeenCalledTimes(1);
    // Persisted backfill always reads at 100% fidelity so detail polylines are never degraded.
    expect(sensorData.getActivitiesLocationData).toHaveBeenCalledWith(
      [10, 11],
      100,
    );
    expect(maps).toEqual([{ hashId: 'h-10', polyline: coldTrack }]);
    expect(thumbJobs.enqueueForActivity).toHaveBeenCalledTimes(1);
  });

  it('persists full multi-segment detail while decimating overview response on mixed-duration batches (AD01)', async () => {
    const longRideCached = makeDensePolyline(500);
    const shortSeg1 = makeDensePolyline(60);
    const shortSeg2 = makeDensePolyline(5);
    const persistedCalls: Array<{ activityId: number; polylines: string[] }> = [];
    const tx = {
      $executeRaw: jest.fn(async () => 1),
      activityPolyline: {
        upsert: jest.fn(async () => undefined),
        deleteMany: jest.fn(async () => undefined),
      },
    };
    const prisma = {
      activityPolylineSegment: {
        findMany: jest.fn(async () => [
          { activityId: 1, polyline: longRideCached },
        ]),
      },
      activityPolyline: {
        findMany: jest.fn(async () => []),
      },
      $transaction: jest.fn(async (fn: (client: typeof tx) => Promise<void>) =>
        fn(tx),
      ),
    };
    const sensorData = {
      getActivitiesLocationData: jest.fn(async () => [
        { hashId: 'short-run', polyline: shortSeg1 },
        { hashId: 'short-run', polyline: shortSeg2 },
      ]),
    };
    const thumbJobs = { enqueueForActivity: jest.fn(async () => undefined) };
    const service = new ActivityMapDerivationService(
      prisma as never,
      sensorData as never,
      thumbJobs as never,
      { t: jest.fn((key: string) => key) } as never,
    );
    const persistSpy = jest.spyOn(
      service as unknown as { persistPolylines: (id: number, v: string[]) => Promise<string[]> },
      'persistPolylines',
    );
    persistSpy.mockImplementation(async (activityId: number, polylines: string[]) => {
      persistedCalls.push({ activityId, polylines });
      return polylines;
    });

    const maps = await service.getActivitiesLayersBatch(
      [
        { id: 1, hashId: 'long-ride', userId: 'u-1', elapsedTime: 36000 },
        { id: 2, hashId: 'short-run', userId: 'u-1', elapsedTime: 600 },
      ],
      { samplingPercentage: 10, maxPointsPerPolyline: 40 },
    );

    expect(sensorData.getActivitiesLocationData).toHaveBeenCalledWith([2], 100);
    expect(persistedCalls).toEqual([
      { activityId: 2, polylines: [shortSeg1, shortSeg2] },
    ]);
    const shortRunMaps = maps.filter((m) => m.hashId === 'short-run');
    expect(shortRunMaps).toHaveLength(2);
    expect(polyline.decode(shortRunMaps[0].polyline)).toHaveLength(40);
    expect(polyline.decode(shortRunMaps[1].polyline)).toHaveLength(5);
  });

  it('honors samplingPercentage in readOnly mode without persisting to cache (AD01)', async () => {
    const track = makeDensePolyline(20);
    const prisma = {
      activityPolylineSegment: { findMany: jest.fn(async () => []) },
      activityPolyline: { findMany: jest.fn(async () => []) },
      $transaction: jest.fn(),
    };
    const sensorData = {
      getActivitiesLocationData: jest.fn(async () => [
        { hashId: 'ro-1', polyline: track },
      ]),
    };
    const service = new ActivityMapDerivationService(
      prisma as never,
      sensorData as never,
      { enqueueForActivity: jest.fn(async () => undefined) } as never,
      { t: jest.fn((key: string) => key) } as never,
    );

    await service.getActivitiesLayersBatch(
      [{ id: 9, hashId: 'ro-1', userId: 'u-1', elapsedTime: 36000 }],
      { readOnly: true, samplingPercentage: 10, maxPointsPerPolyline: 120 },
    );

    expect(sensorData.getActivitiesLocationData).toHaveBeenCalledWith([9], 10);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('ActivityService.getActivitiesLayer query optimization', () => {
  it('filters to GPS-capable activities, projects minimal fields, and uses batched derivation', async () => {
    const track = polyline.encode([
      [31.2, 121.4],
      [31.22, 121.44],
    ]);
    const findMany = jest.fn(async (_query: { where: { AND: unknown[] }; take: number; select: Record<string, boolean> }) => [
      {
        id: 101,
        hashId: 'hash-101',
        elapsedTime: 1800,
        startTime: new Date('2026-12-10T08:00:00.000Z'),
      },
    ]);
    const getActivitiesLayersBatch = jest.fn(async () => [
      { hashId: 'hash-101', polyline: track },
    ]);
    const getActivityLayerByHash = jest.fn();

    const service = Object.create(ActivityService.prototype) as ActivityService;
    Object.assign(service, {
      prisma: { activity: { findMany } },
      mapDerivation: {
        getActivitiesLayersBatch,
        getActivityLayerByHash,
      },
      logger: { error: jest.fn(), debug: jest.fn(), log: jest.fn() },
      i18n: { t: jest.fn((k: string) => k) },
    });

    const result = await service.getActivitiesLayer('user-1', { take: 5 });

    expect(findMany).toHaveBeenCalledTimes(1);
    const queryArg = findMany.mock.calls[0]?.[0] as {
      where: { AND: unknown[] };
      take: number;
      select: Record<string, boolean>;
    };
    expect(queryArg.take).toBe(5);
    expect(queryArg.select).toEqual({
      id: true,
      hashId: true,
      elapsedTime: true,
      startTime: true,
    });
    expect(queryArg.where.AND).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          OR: expect.arrayContaining([
            { startLat: { not: null }, startLng: { not: null } },
            { polylineSegments: { some: {} } },
            { polyline: { isNot: null } },
          ]),
        }),
      ]),
    );
    expect(getActivityLayerByHash).not.toHaveBeenCalled();
    expect(getActivitiesLayersBatch).toHaveBeenCalledWith(
      [
        {
          id: 101,
          hashId: 'hash-101',
          userId: 'user-1',
          elapsedTime: 1800,
        },
      ],
      expect.objectContaining({
        maxPointsPerPolyline: MAX_OVERVIEW_POLYLINE_POINTS,
      }),
    );
    expect(result.maps).toEqual([
      {
        hashId: 'hash-101',
        polyline: track,
        startTime: '2026-12-10T08:00:00.000Z',
      },
    ]);
    expect(result.bounds).toEqual([
      [31.2, 121.4],
      [31.22, 121.44],
    ]);
    expect(result.center).toEqual([121.42, 31.21]);
  });
});
