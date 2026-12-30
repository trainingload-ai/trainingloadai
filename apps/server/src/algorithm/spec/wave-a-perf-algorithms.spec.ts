import { describe, expect, it, jest } from '@jest/globals';
import { promises as fsp } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { BodyMetricType, SportType } from '@prisma/client';
import {
  selectLthrEstimate,
  type LthrObservationForAggregation,
} from '../lthr-observation';
import { computeEPOCFromHR } from '../epoc';
import { computeGOVSS, computeRunningPower } from '../GOVSS';
import { resampleObservedPower } from '../coggan';
import {
  computeNormalizedRollingValue,
  resampleObservedValues,
} from '../time-series-metrics';
import { computeAerobicDecoupling } from '../AerobicDecoupling';
import {
  evictParquetCache,
  SensorDataService,
} from '@/sensor/sensor-data.service';
import {
  ActivityWindowStatsService,
  computeActivityWindowStats,
  computeNormalizedPower,
  type ActivityStreamSample,
} from '@/agent-capabilities/activity/activity-window-stats.service';
import { ActivityCapabilityProvider } from '@/agent-capabilities/providers/activity-capability.provider';
import {
  ActivityQueryService,
  MAX_AI_ZONE_SUMMARY_ACTIVITIES,
  MAX_UNPAGINATED_ACTIVITY_LIST_ROWS,
} from '@/api/activity/activity-query.service';
import {
  MAX_PMC_QUERY_SPAN_DAYS,
  PMCService,
} from '@/training-load/pmc.service';
import { ActivityMapDerivationService } from '@/api/activity/activity-map-derivation.service';
import { StrengthActivityService } from '@/api/activity/strength-activity.service';

/** Reference O(L^2 log L) LTHR cluster selector for exact equivalence verification. */
function referenceSelectLthr(
  observations: LthrObservationForAggregation[],
  at: Date,
) {
  const DAY_MS = 86_400_000;
  const eligible = observations.filter(
    (row) =>
      Number.isFinite(row.candidateBpm) &&
      row.candidateBpm > 0 &&
      row.observedAt.getTime() >= at.getTime() - 90 * DAY_MS &&
      row.observedAt.getTime() <= at.getTime(),
  );
  if (!eligible.length) return null;
  const supportStart = at.getTime() - 42 * DAY_MS;
  const weightedMedian = (rows: Array<{ value: number; weight: number }>) => {
    const sorted = [...rows].sort((a, b) => a.value - b.value);
    const total = sorted.reduce((s, r) => s + r.weight, 0);
    let cum = 0;
    for (const r of sorted) {
      cum += r.weight;
      if (cum >= total / 2) return r.value;
    }
    return sorted[sorted.length - 1]?.value ?? 0;
  };
  const clusters = eligible.map((center) => {
    const rows = eligible.filter(
      (r) => Math.abs(r.candidateBpm - center.candidateBpm) <= 3,
    );
    const recentSupport = rows.filter(
      (r) => r.observedAt.getTime() >= supportStart,
    ).length;
    const weightedRows = rows.map((r) => ({
      value: r.candidateBpm,
      weight:
        Math.max(0.1, Math.min(1, r.qualityWeight ?? 1)) *
        Math.pow(
          0.5,
          Math.max(0, (at.getTime() - r.observedAt.getTime()) / DAY_MS) / 28,
        ),
    }));
    return {
      rows,
      recentSupport,
      value: Math.round(weightedMedian(weightedRows)),
      totalWeight: weightedRows.reduce((s, r) => s + r.weight, 0),
    };
  });
  const best = clusters
    .filter((c) => c.recentSupport >= 2)
    .sort(
      (a, b) =>
        b.value - a.value ||
        b.recentSupport - a.recentSupport ||
        b.totalWeight - a.totalWeight,
    )[0];
  if (!best) return null;
  const vals = best.rows.map((r) => r.candidateBpm);
  return {
    value: best.value,
    supportCount: best.recentSupport,
    observationIds: best.rows.map((r) => r.id),
    rangeMin: Math.min(...vals),
    rangeMax: Math.max(...vals),
  };
}

describe('Wave A Module 4: Algorithms, Memory/Cache, MCP & Query Hardening', () => {
  it('O(L log L) selectLthrEstimate matches O(L^2 log L) reference across 200 observations', () => {
    const at = new Date('2026-10-01T00:00:00Z');
    const observations: LthrObservationForAggregation[] = Array.from(
      { length: 200 },
      (_, i) => ({
        id: `obs-${i}`,
        activityId: i + 1,
        candidateBpm: 155 + ((i * 17) % 28) + (i % 3) * 0.25,
        observedAt: new Date(at.getTime() - (i % 85) * 86_400_000),
        protocol: 'OBSERVED' as const,
        qualityWeight: 0.5 + (i % 5) * 0.1,
      }),
    );

    const fast = selectLthrEstimate(observations, at);
    const ref = referenceSelectLthr(observations, at);

    expect(fast).not.toBeNull();
    expect(ref).not.toBeNull();
    expect(fast!.value).toBe(ref!.value);
    expect(fast!.supportCount).toBe(ref!.supportCount);
    expect(fast!.rangeMin).toBe(ref!.rangeMin);
    expect(fast!.rangeMax).toBe(ref!.rangeMax);
    expect(fast!.observationIds).toEqual(ref!.observationIds);
  });

  it('computeEPOCFromHR supports numeric tMs and includeCurve=false with exact numerical equivalence', () => {
    const baseMs = Date.parse('2026-08-01T07:00:00.000Z');
    const stringRows = Array.from({ length: 3600 }, (_, sec) => ({
      time: new Date(baseMs + sec * 1000).toISOString(),
      hr: 135 + Math.round(35 * Math.sin(sec / 300)),
      distance: sec * 3.2,
    }));
    const numericRows = stringRows.map((row, sec) => ({
      tMs: baseMs + sec * 1000,
      hr: row.hr,
    }));

    const full = computeEPOCFromHR(stringRows, 195, 55);
    const compact = computeEPOCFromHR(numericRows, 195, 55, {
      includeCurve: false,
    });

    expect(full.curve.length).toBe(3600);
    expect(compact.curve).toEqual([]);
    expect(compact.epoc).toBe(full.epoc);
    expect(compact.peakEpoc).toBe(full.peakEpoc);
    expect(compact.trainingEffect).toBe(full.trainingEffect);
    expect(compact.recoveryHours).toBe(full.recoveryHours);
  });

  it('computeGOVSS ring buffer produces exact bit-identical outputs to shift-based rolling windows', () => {
    const baseMs = Date.parse('2026-08-01T06:00:00.000Z');
    const records = Array.from({ length: 2400 }, (_, sec) => {
      // Include a 25-second gap around sec=1000 to verify ring reset equivalence
      const offsetSec = sec >= 1000 ? sec + 25 : sec;
      return {
        timestamp: new Date(baseMs + offsetSec * 1000),
        speed: 3.1 + 0.5 * Math.sin(sec / 90),
        enhancedSpeed: 3.1 + 0.5 * Math.sin(sec / 90),
        grade: 2 * Math.cos(sec / 120),
      };
    });

    // Reference shift-based loop on the same 1Hz values
    const weight = 68;
    const height = 1.76;
    const cv = 3.8;
    const actual = computeGOVSS(records, weight, height, cv);

    // Manually verify against classic array-shift reference on the exact same
    // resampled 1Hz timeline produced by resampleObservedValues.
    const speedTimeline = resampleObservedValues(
      records.map((r) => ({ tMs: r.timestamp.getTime(), value: r.speed })),
      10,
    );
    const gradeTimeline = resampleObservedValues(
      records.map((r) => ({ tMs: r.timestamp.getTime(), value: r.grade })),
      10,
    );
    let refTotal = 0;
    let refCount = 0;
    let rollingSpeed: number[] = [];
    let rollingSlope: number[] = [];
    let rollingPower: number[] = [];
    let sumSpeed = 0;
    let sumSlope = 0;
    let sumPower = 0;
    let initialSpeed = 0;
    for (let i = 0; i < speedTimeline.values.length; i++) {
      const s = speedTimeline.values[i];
      const g = gradeTimeline.values[i];
      if (s == null || g == null) {
        rollingSpeed = [];
        rollingSlope = [];
        rollingPower = [];
        sumSpeed = 0;
        sumSlope = 0;
        sumPower = 0;
        initialSpeed = 0;
        continue;
      }
      rollingSpeed.push(s);
      sumSpeed += s;
      rollingSlope.push(g / 100);
      sumSlope += g / 100;
      if (rollingSpeed.length > 120) {
        sumSpeed -= rollingSpeed.shift()!;
        sumSlope -= rollingSlope.shift()!;
      }
      const speed120 = sumSpeed / rollingSpeed.length;
      const slope120 = sumSlope / rollingSlope.length;
      const watts = computeRunningPower(
        weight,
        height,
        speed120,
        slope120,
        speed120,
        initialSpeed,
      );
      initialSpeed = speed120;
      rollingPower.push(watts);
      sumPower += watts;
      if (rollingPower.length > 30) {
        sumPower -= rollingPower.shift()!;
      }
      refTotal += Math.pow(sumPower / rollingPower.length, 4);
      refCount++;
    }
    const refLnp = Math.pow(refTotal / refCount, 0.25);
    expect(actual.lnp).toBeCloseTo(refLnp, 12);
    expect(actual.coveredSeconds).toBe(refCount);
    expect(actual.govss).toBeGreaterThan(0);
  });

  it('evictParquetCache enforces bounded LRU eviction by maxFiles and maxBytes while preserving protectedPath', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'parquet-lru-test-'));
    try {
      const f1 = path.join(dir, 'oldest.parquet');
      const f2 = path.join(dir, 'middle.parquet');
      const f3 = path.join(dir, 'newest.parquet');
      const tmp = path.join(dir, 'staging.tmp');
      await fsp.writeFile(f1, Buffer.alloc(100, 1));
      await fsp.writeFile(f2, Buffer.alloc(100, 2));
      await fsp.writeFile(f3, Buffer.alloc(100, 3));
      await fsp.writeFile(tmp, Buffer.alloc(50, 4));
      await fsp.utimes(f1, new Date(1000), new Date(1000));
      await fsp.utimes(f2, new Date(2000), new Date(2000));
      await fsp.utimes(f3, new Date(3000), new Date(3000));

      const res = await evictParquetCache(dir, {
        maxBytes: 220,
        maxFiles: 2,
        protectedPath: f3,
      });

      expect(res.evictedCount).toBe(1);
      expect(res.remainingBytes).toBe(200);
      await expect(fsp.stat(f1)).rejects.toThrow();
      await expect(fsp.stat(f2)).resolves.toBeDefined();
      await expect(fsp.stat(f3)).resolves.toBeDefined();
      await expect(fsp.stat(tmp)).resolves.toBeDefined();
    } finally {
      await fsp.rm(dir, { recursive: true, force: true });
    }
  });

  it('SensorDataService.onModuleDestroy closes both DuckDB connection and instance', async () => {
    const disconnectSync = jest.fn();
    const closeSync = jest.fn();
    const service = Object.create(
      SensorDataService.prototype,
    ) as SensorDataService;
    Object.assign(service, {
      connection: { disconnectSync },
      duckDB: { closeSync },
      logger: { log: jest.fn(), error: jest.fn() },
    });

    await service.onModuleDestroy();
    expect(disconnectSync).toHaveBeenCalledTimes(1);
    expect(closeSync).toHaveBeenCalledTimes(1);
  });

  it('ActivityWindowStatsService delegates stream reading to SensorDataService and shares Coggan NP & AerobicDecoupling kernels', async () => {
    const getNonGpsStreamRecords = jest.fn(async () => [
      {
        elapsedSec: 0,
        distanceMeters: 0,
        powerWatts: 250,
        heartRateBpm: 150,
        speedMps: 8.5,
        cadence: 90,
      },
    ]);
    const statsService = new ActivityWindowStatsService(undefined, {
      getNonGpsStreamRecords,
    } as never);
    const stream = await statsService.readNonGpsStream(42);
    expect(getNonGpsStreamRecords).toHaveBeenCalledWith(42, 86_400);
    expect(stream).toHaveLength(1);

    // Verify NP matches shared Coggan 1Hz kernel
    const samples: ActivityStreamSample[] = Array.from(
      { length: 120 },
      (_, i) => ({
        elapsedSec: i,
        distanceMeters: i * 9,
        powerWatts: i < 60 ? 220 : 280,
        heartRateBpm: i < 60 ? 145 : 165,
        speedMps: 9,
        cadence: 90,
      }),
    );
    const expectedNp =
      Math.round(
        computeNormalizedRollingValue(
          resampleObservedPower(
            samples.map((s) => ({
              tMs: s.elapsedSec * 1000,
              power: s.powerWatts,
            })),
          ).values,
          30,
        ).value * 10,
      ) / 10;
    expect(computeNormalizedPower(samples)).toBe(expectedNp);

    // Verify single-window aerobic decoupling matches computeAerobicDecoupling
    const computed = computeActivityWindowStats(samples, [
      { startSec: 0, endSec: 119, label: 'Full' },
    ]);
    const expectedDecoupling = computeAerobicDecoupling(
      samples.map((s) => ({
        time: new Date(s.elapsedSec * 1000).toISOString(),
        tMs: s.elapsedSec * 1000,
        distance: String(s.distanceMeters ?? 0),
        heartRate: s.heartRateBpm ?? undefined,
        power: s.powerWatts ?? undefined,
        speed: s.speedMps ?? undefined,
      })),
      'power',
      { warmUpSeconds: 0, minHalfCoveredSeconds: 1, minMetric: 1 },
    );
    expect(computed.drift?.aerobicDecouplingPercent).toBe(
      Math.round(expectedDecoupling! * 10) / 10,
    );
  });

  it('bounds getActivityList, getActivitiesWithZonesForAi, searchActivitiesForAi (keyset cursor), and getPMCData span', async () => {
    const findMany = jest.fn(async () => []);
    const queryService = Object.create(
      ActivityQueryService.prototype,
    ) as ActivityQueryService;
    Object.assign(queryService, {
      prisma: { activity: { findMany, count: jest.fn(async () => 0) } },
      planQuery: { findActiveDateRange: jest.fn(async () => null) },
      users: { bodyMetrics: () => ({ findFirst: jest.fn(async () => null) }) },
      loadReadout: { batchGetActualLoad: jest.fn(async () => new Map()) },
      externalActivityMirrors: { listForUser: jest.fn(async () => []) },
      logger: { error: jest.fn(), warn: jest.fn(), log: jest.fn() },
    });

    await queryService.getActivities('u1', {}, {}, undefined, undefined);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: MAX_UNPAGINATED_ACTIVITY_LIST_ROWS }),
    );

    findMany.mockClear();
    await queryService.getActivitiesWithZonesForAi({
      userId: 'u1',
      from: new Date('2026-01-01T00:00:00Z'),
      to: new Date('2026-06-01T00:00:00Z'),
    });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: MAX_AI_ZONE_SUMMARY_ACTIVITIES,
        select: {
          id: true,
          activityZones: {
            select: { zoneType: true, name: true, duration: true },
          },
        },
      }),
    );

    // Keyset cursor pagination on post-filtered searchActivitiesForAi
    const page1 = Array.from({ length: 100 }, (_, i) => ({
      id: 200 - i,
      hashId: `h${200 - i}`,
      sportType: SportType.RUN,
      startTime: new Date('2026-08-03T08:00:00Z'), // Monday
      timezone: 'UTC',
      activitySources: [],
      planWorkoutLinks: [],
    }));
    const searchFindMany = jest
      .fn()
      .mockResolvedValueOnce(page1)
      .mockResolvedValueOnce([]);
    Object.assign(queryService, {
      prisma: { activity: { findMany: searchFindMany } },
      enrichAiActivityRows: jest.fn(
        async (_u: string, rows: unknown[]) => rows,
      ),
    });
    await queryService.searchActivitiesForAi({
      userId: 'u1',
      weekdays: ['sunday'], // forces scanning past batch 1
      limit: 5,
    });
    expect(searchFindMany).toHaveBeenCalledTimes(2);
    expect(searchFindMany.mock.calls[1][0]).toMatchObject({
      cursor: { id: 101 },
      skip: 1,
    });

    // PMCService.getPMCData clamps extreme 50-year span to MAX_PMC_QUERY_SPAN_DAYS
    const pmcFindMany = jest.fn(async () => []);
    const pmcService = Object.create(PMCService.prototype) as PMCService;
    Object.assign(pmcService, {
      DEFAULT_CTL_TIME_CONSTANT: 42,
      DEFAULT_ATL_TIME_CONSTANT: 7,
      pmc: {
        findMany: pmcFindMany,
        findFirst: jest.fn(async () => null),
      },
      logger: { log: jest.fn(), warn: jest.fn() },
    });
    const rows = await pmcService.getPMCData(
      'u-pmc',
      new Date('1970-01-01T00:00:00Z'),
      new Date('2026-08-01T00:00:00Z'),
      { ensureCurrent: false },
    );
    expect(rows.length).toBeLessThanOrEqual(MAX_PMC_QUERY_SPAN_DAYS + 1);
  });

  it('uses two-pointer timezone resolution in PMC calculateDailyLoad, batch polylines in ensureThumbsBestEffort, and createMany in StrengthActivityService', async () => {
    // 1. Two-pointer timezone resolution in PMCService.calculateDailyLoad
    const pmcService = Object.create(PMCService.prototype) as PMCService;
    Object.assign(pmcService, {
      activityRead: {
        findMany: jest.fn(async () => [
          {
            id: 1,
            sportType: SportType.RUN,
            startTime: new Date('2026-05-01T23:30:00Z'), // Asia/Shanghai -> 2026-05-02
            timezone: null,
            fitnessMetricsSnapshot: {
              resolutionVersion: 4,
              actualLoad: 50,
              actualLoadSource: 'HEART_RATE',
              pmcLocalDate: null,
            },
          },
          {
            id: 2,
            sportType: SportType.RUN,
            startTime: new Date('2026-05-03T02:00:00Z'), // America/New_York -> 2026-05-02
            timezone: null,
            fitnessMetricsSnapshot: {
              resolutionVersion: 4,
              actualLoad: 40,
              actualLoadSource: 'HEART_RATE',
              pmcLocalDate: null,
            },
          },
        ]),
      },
      users: {
        bodyMetrics: () => ({
          findMany: jest.fn(async () => [
            // Desc order from DB
            {
              type: BodyMetricType.TIMEZONE,
              value: 'America/New_York',
              effectiveDate: new Date('2026-05-02T12:00:00Z'),
            },
            {
              type: BodyMetricType.TIMEZONE,
              value: 'Asia/Shanghai',
              effectiveDate: new Date('2026-01-01T00:00:00Z'),
            },
          ]),
        }),
      },
      loadReadout: { batchGetActualLoad: jest.fn(async () => new Map()) },
    });
    const daily = await (
      pmcService as unknown as {
        calculateDailyLoad: (
          userId: string,
          start: Date,
          end: Date,
        ) => Promise<Array<{ date: Date; dailyValue: number }>>;
      }
    ).calculateDailyLoad(
      'u-tz',
      new Date('2026-05-01T00:00:00Z'),
      new Date('2026-05-03T00:00:00Z'),
    );
    const may2 = daily.find(
      (d) => d.date.toISOString().slice(0, 10) === '2026-05-02',
    );
    expect(may2?.dailyValue).toBe(90);

    // 2. ActivityMapDerivationService.ensureThumbsBestEffort batches via getActivitiesLayersBatch
    const getActivitiesLayersBatch = jest.fn(async () => []);
    const mapService = Object.create(
      ActivityMapDerivationService.prototype,
    ) as ActivityMapDerivationService;
    Object.assign(mapService, {
      prisma: {
        activity: {
          findMany: jest.fn(async () => [
            { id: 1, userId: 'u1', hashId: 'h1' },
            { id: 2, userId: 'u1', hashId: 'h2' },
          ]),
        },
      },
      getActivitiesLayersBatch,
    });
    await mapService.ensureThumbsBestEffort([1, 2], 'u1');
    expect(getActivitiesLayersBatch).toHaveBeenCalledTimes(1);

    // 3. StrengthActivityService uses createMany for sets
    const createMany = jest.fn(async () => ({ count: 2 }));
    const createSingle = jest.fn();
    const strengthService = Object.create(
      StrengthActivityService.prototype,
    ) as StrengthActivityService;
    Object.assign(strengthService, {
      loadOwnedActivity: jest.fn(async () => ({
        id: 77,
        hashId: 'h77',
        userId: 'u1',
        state: 1,
        sportType: SportType.UNKNOWN,
      })),
      assertEditable: jest.fn(),
      validateExercises: jest.fn(),
      parseSessionDate: () => null,
      parseCompletedAt: () => null,
      get: jest.fn(async () => ({ ok: true })),
      prisma: {
        $transaction: jest.fn(async (cb: (tx: unknown) => unknown) =>
          cb({
            activityStrengthExercise: {
              findFirst: jest.fn(async () => ({ orderIndex: 0 })),
              create: jest.fn(async () => ({ id: 'ex-1' })),
            },
            activityStrengthSet: {
              createMany,
              create: createSingle,
            },
            activityAiReview: { deleteMany: jest.fn(async () => ({})) },
          }),
        ),
      },
    });
    await strengthService.addExercise('h77', 'u1', {
      name: 'Back Squat',
      sets: [
        {
          setIndex: 0,
          setType: 'WORK',
          load: { kind: 'FREE_WEIGHT', value: 100, unit: 'KG' },
        },
        {
          setIndex: 1,
          setType: 'WORK',
          load: { kind: 'FREE_WEIGHT', value: 105, unit: 'KG' },
        },
      ],
    } as never);
    expect(createMany).toHaveBeenCalledTimes(1);
    expect(createSingle).not.toHaveBeenCalled();
  });

  it('enforces MCP tryReadPersistedWindowStats contract for manual activities, paused spans, and single-window fade/drift parity', async () => {
    // 1. Manual / summary-only activity (pointCount === 0): fast path returns null,
    //    provider falls back to stream -> null -> hasStreamData: false + dataLimitation.
    const manualPrisma = {
      activity: {
        findUnique: jest.fn(async () => ({
          timerTime: 3600,
          elapsedTime: 3600,
          distance: 10_000,
          avgPower: 220,
          avgHeartRate: 150,
          avgSpeed: 2.78,
          avgCadence: 85,
          coggan: { isopower: 230 },
          parquetFiles: [{ pointCount: 0 }],
        })),
      },
    };
    const manualSensor = {
      getNonGpsStreamRecords: jest.fn(async () => null),
    };
    const manualWindowStats = new ActivityWindowStatsService(
      manualPrisma as never,
      manualSensor as never,
    );
    await expect(
      manualWindowStats.tryReadPersistedWindowStats(
        501,
        [{ startSec: 0, endSec: 3600 }],
        { includeSingleWindowFadeAndDrift: false },
      ),
    ).resolves.toBeNull();

    const provider = Object.create(
      ActivityCapabilityProvider.prototype,
    ) as ActivityCapabilityProvider;
    Object.assign(provider, {
      windowStats: manualWindowStats,
      getAuthorizedActivity: jest.fn(async () => ({
        id: 501,
        hashId: 'manual-501',
        sportType: SportType.RUN,
        timerTime: 3600,
        elapsedTime: 3600,
        distance: 10_000,
      })),
      loadActivityDataLimitations: jest.fn(async () => new Map()),
      round: (value: number, digits = 1) => {
        const f = 10 ** digits;
        return Math.round(value * f) / f;
      },
    });
    const windowStatsCap = (
      provider as unknown as {
        getActivityWindowStats: () => {
          execute: (
            ctx: { userId: string },
            input: {
              activityHashId: string;
              windows: Array<{ startSec: number; endSec: number }>;
              includeSampledOverview: boolean;
            },
          ) => Promise<{
            hasStreamData: boolean;
            totalSamples: number;
            windows: unknown[];
            drift: unknown;
            dataLimitation: { code: string } | null;
          }>;
        };
      }
    ).getActivityWindowStats();

    const manualOutput = await windowStatsCap.execute(
      { userId: 'u-mcp' },
      {
        activityHashId: 'manual-501',
        windows: [{ startSec: 0, endSec: 3600 }],
        includeSampledOverview: false,
      },
    );
    expect(manualOutput.hasStreamData).toBe(false);
    expect(manualOutput.totalSamples).toBe(0);
    expect(manualOutput.windows).toEqual([]);
    expect(manualOutput.drift).toBeNull();
    expect(manualOutput.dataLimitation).not.toBeNull();

    // 2. Paused activity (elapsedTime=4200 > timerTime=3600): partial window [0, 3600]
    //    must NOT hit persisted whole-activity fast path; [0, 4200] without fade/drift may.
    const pausedPrisma = {
      activity: {
        findUnique: jest.fn(async () => ({
          timerTime: 3600,
          elapsedTime: 4200,
          distance: 10_000,
          avgPower: 220,
          avgHeartRate: 150,
          avgSpeed: 2.78,
          avgCadence: 85,
          coggan: { isopower: 230 },
          parquetFiles: [{ pointCount: 3600 }],
        })),
      },
    };
    const pausedWindowStats = new ActivityWindowStatsService(
      pausedPrisma as never,
      {} as never,
    );
    await expect(
      pausedWindowStats.tryReadPersistedWindowStats(
        502,
        [{ startSec: 0, endSec: 3600 }],
        { includeSingleWindowFadeAndDrift: false },
      ),
    ).resolves.toBeNull();
    const pausedWholeNoDrift =
      await pausedWindowStats.tryReadPersistedWindowStats(
        502,
        [{ startSec: 0, endSec: 4200 }],
        { includeSingleWindowFadeAndDrift: false },
      );
    expect(pausedWholeNoDrift).not.toBeNull();
    expect(pausedWholeNoDrift?.totalSamples).toBe(3600);
    expect(pausedWholeNoDrift?.totalDurationSec).toBe(4200);

    // 3. Single-window fade/drift contract parity: when persisted tables lack
    //    powerFadePercent / paceFadePercent / heartRateDriftPercent, fast path
    //    falls back to SensorDataService stream so output matches computeActivityWindowStats 100%.
    const streamSamples: ActivityStreamSample[] = Array.from(
      { length: 600 },
      (_, i) => {
        const secondHalf = i >= 300;
        return {
          elapsedSec: i,
          distanceMeters: i * (secondHalf ? 3.0 : 3.4),
          powerWatts: secondHalf ? 220 : 260,
          heartRateBpm: secondHalf ? 164 : 148,
          speedMps: secondHalf ? 3.0 : 3.4,
          cadence: 88,
        };
      },
    );
    const streamPrisma = {
      activity: {
        findUnique: jest.fn(async () => ({
          timerTime: 600,
          elapsedTime: 600,
          distance: 1920,
          avgPower: 240,
          avgHeartRate: 156,
          avgSpeed: 3.2,
          avgCadence: 88,
          coggan: { isopower: 242 },
          parquetFiles: [{ pointCount: 600 }],
        })),
      },
    };
    const streamSensor = {
      getNonGpsStreamRecords: jest.fn(async () => streamSamples),
    };
    const streamWindowStats = new ActivityWindowStatsService(
      streamPrisma as never,
      streamSensor as never,
    );
    await expect(
      streamWindowStats.tryReadPersistedWindowStats(503, [
        { startSec: 0, endSec: 600 },
      ]),
    ).resolves.toBeNull();

    const streamProvider = Object.create(
      ActivityCapabilityProvider.prototype,
    ) as ActivityCapabilityProvider;
    Object.assign(streamProvider, {
      windowStats: streamWindowStats,
      getAuthorizedActivity: jest.fn(async () => ({
        id: 503,
        hashId: 'stream-503',
        sportType: SportType.CYCLING,
        timerTime: 600,
        elapsedTime: 600,
        distance: 1920,
      })),
      loadActivityDataLimitations: jest.fn(async () => new Map()),
      round: (value: number, digits = 1) => {
        const f = 10 ** digits;
        return Math.round(value * f) / f;
      },
    });
    const streamCap = (
      streamProvider as unknown as {
        getActivityWindowStats: () => {
          execute: (
            ctx: { userId: string },
            input: {
              activityHashId: string;
              windows: Array<{ startSec: number; endSec: number }>;
              includeSampledOverview: boolean;
            },
          ) => Promise<{
            hasStreamData: boolean;
            drift: {
              powerFadePercent: number | null;
              paceFadePercent: number | null;
              heartRateDriftPercent: number | null;
              aerobicDecouplingPercent: number | null;
            } | null;
          }>;
        };
      }
    ).getActivityWindowStats();

    const streamOutput = await streamCap.execute(
      { userId: 'u-mcp' },
      {
        activityHashId: 'stream-503',
        windows: [{ startSec: 0, endSec: 600 }],
        includeSampledOverview: false,
      },
    );
    const directStreamStats = computeActivityWindowStats(streamSamples, [
      { startSec: 0, endSec: 600 },
    ]);
    expect(streamSensor.getNonGpsStreamRecords).toHaveBeenCalledTimes(1);
    expect(streamOutput.hasStreamData).toBe(true);
    expect(streamOutput.drift).toEqual(directStreamStats.drift);
    expect(streamOutput.drift?.powerFadePercent).not.toBeNull();
    expect(streamOutput.drift?.paceFadePercent).not.toBeNull();
    expect(streamOutput.drift?.heartRateDriftPercent).not.toBeNull();
    expect(streamOutput.drift?.aerobicDecouplingPercent).not.toBeNull();
  });

  it('P1-1: protects active parquet-cache leases across concurrent/multi-file batches and re-downloads on utimes ENOENT', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'parquet-lease-'));
    const validParquet = Buffer.concat([
      Buffer.from('PAR1'),
      Buffer.alloc(32, 7),
      Buffer.from('PAR1'),
    ]);
    try {
      let fetchCount = 0;
      const storageService = {
        getFileWithKey: jest.fn(async () => {
          fetchCount += 1;
          return validParquet;
        }),
      };
      const service = Object.create(
        SensorDataService.prototype,
      ) as SensorDataService;
      Object.assign(service, {
        storageService,
        logger: { log: jest.fn(), warn: jest.fn(), error: jest.fn() },
        localParquetFilePromises: new Map(),
        activeParquetCachePaths: new Map(),
        parquetCacheEvictionDeferred: false,
        parquetCacheMaxBytes: 10 * 1024 * 1024,
        parquetCacheMaxFiles: 2,
      });

      // 1. Batch exceeding maxFiles (4 files > maxFiles=2): none of the earlier
      //    files in the batch may be evicted while work() is running.
      let insideBatchPaths: string[] = [];
      await service.withLocalParquetFiles(
        ['k1.parquet', 'k2.parquet', 'k3.parquet', 'k4.parquet'],
        async (paths) => {
          insideBatchPaths = paths;
          for (const p of paths) {
            await expect(fsp.stat(p)).resolves.toBeDefined();
          }
          // Even an explicit concurrent eviction respecting protectedPaths skips them
          const activeSet = (
            service as unknown as {
              getProtectedParquetCachePaths: () => ReadonlySet<string>;
            }
          ).getProtectedParquetCachePaths();
          const midEvict = await evictParquetCache(dir, {
            maxFiles: 2,
            protectedPaths: activeSet,
          });
          expect(midEvict.evictedCount).toBe(0);
          expect(midEvict.skippedProtected).toBe(true);
        },
        dir,
      );
      expect(insideBatchPaths).toHaveLength(4);
      // After lease release, deferred eviction trims directory back down to maxFiles=2.
      const remainingAfterRelease = (await fsp.readdir(dir)).filter(
        (n) => !n.endsWith('.tmp'),
      );
      expect(remainingAfterRelease.length).toBeLessThanOrEqual(2);

      // 2. Concurrent reader lease protects a file while another batch finishes.
      let releaseReader!: () => void;
      const readerEntered = new Promise<void>((resolve) => {
        // resolved inside reader work
        void service.withLocalParquetFiles(
          ['held.parquet'],
          async ([heldPath]) => {
            resolve();
            await new Promise<void>((r) => {
              releaseReader = r;
            });
            await expect(fsp.stat(heldPath)).resolves.toBeDefined();
          },
          dir,
        );
      });
      await readerEntered;
      await service.withLocalParquetFiles(
        ['other-a.parquet', 'other-b.parquet', 'other-c.parquet'],
        async () => undefined,
        dir,
      );
      releaseReader();

      // 3. Cache hit where utimes throws ENOENT must be treated as cache miss and re-fetched.
      const beforeRefetch = fetchCount;
      let existingPath = '';
      await service.withLocalParquetFiles(
        ['race-key.parquet'],
        async ([p]) => {
          existingPath = p;
        },
        dir,
      );
      await fsp.writeFile(existingPath, validParquet);
      const utimesSpy = jest
        .spyOn(fsp, 'utimes')
        .mockRejectedValueOnce(
          Object.assign(new Error('ENOENT: vanished'), { code: 'ENOENT' }),
        );
      try {
        await service.withLocalParquetFiles(
          ['race-key.parquet'],
          async ([p]) => {
            await expect(fsp.stat(p)).resolves.toBeDefined();
          },
          dir,
        );
        expect(fetchCount).toBeGreaterThan(beforeRefetch);
      } finally {
        utimesSpy.mockRestore();
      }
    } finally {
      await fsp.rm(dir, { recursive: true, force: true });
    }
  });

  it('P1-6: computes independent per-window EF decoupling for unequal-length windows (25.0% exact)', () => {
    // Window 1: 1000s @ 250W / 150bpm -> EF1 = 250/150 = 1.6667
    // Window 2: 800s  @ 200W / 160bpm -> EF2 = 200/160 = 1.25
    // Exact decoupling = ((1.6667 - 1.25) / 1.6667) * 100 = 25.0%
    const samples: ActivityStreamSample[] = [];
    for (let s = 0; s <= 1000; s += 1) {
      samples.push({
        elapsedSec: s,
        distanceMeters: s * 8,
        powerWatts: 250,
        heartRateBpm: 150,
        speedMps: 8,
        cadence: 90,
      });
    }
    for (let s = 1001; s <= 1800; s += 1) {
      samples.push({
        elapsedSec: s,
        distanceMeters: s * 8,
        powerWatts: 200,
        heartRateBpm: 160,
        speedMps: 8,
        cadence: 90,
      });
    }
    const stats = computeActivityWindowStats(samples, [
      { label: 'W1', startSec: 0, endSec: 1000 },
      { label: 'W2', startSec: 1000, endSec: 1800 },
    ]);
    expect(stats.drift?.aerobicDecouplingPercent).toBe(25);
  });

  it('P2-2: guards NaN qualityWeight and calibrates 50/50 floating-point ties in selectLthrEstimate', () => {
    const at = new Date('2026-08-01T12:00:00Z');
    const fourDaysAgo = new Date(at.getTime() - 4 * 86_400_000);
    // Prefix lower-bpm rows ensure `left > 0` for the 160/170/173 cluster.
    const tieObs: LthrObservationForAggregation[] = [
      {
        id: 'low-1',
        activityId: 1,
        candidateBpm: 140,
        observedAt: fourDaysAgo,
        protocol: 'OBSERVED',
        qualityWeight: 0.9,
      },
      {
        id: 'low-2',
        activityId: 2,
        candidateBpm: 145,
        observedAt: fourDaysAgo,
        protocol: 'OBSERVED',
        qualityWeight: 0.7,
      },
      {
        id: 'low-3',
        activityId: 3,
        candidateBpm: 150,
        observedAt: fourDaysAgo,
        protocol: 'OBSERVED',
        qualityWeight: 0.83,
      },
      {
        id: 'c-1',
        activityId: 4,
        candidateBpm: 168,
        observedAt: fourDaysAgo,
        protocol: 'OBSERVED',
        qualityWeight: 1,
      },
      {
        id: 'c-2',
        activityId: 5,
        candidateBpm: 170,
        observedAt: fourDaysAgo,
        protocol: 'OBSERVED',
        qualityWeight: 1,
      },
      {
        id: 'c-3',
        activityId: 6,
        candidateBpm: 173,
        observedAt: fourDaysAgo,
        protocol: 'OBSERVED',
        qualityWeight: 1,
      },
    ];
    const actualTie = selectLthrEstimate(tieObs, at);
    const refTie = referenceSelectLthr(tieObs, at);
    expect(actualTie?.value).toBe(170);
    expect(actualTie).toMatchObject(refTie!);

    // NaN qualityWeight must fall back to default weight 1 instead of poisoning prefix sums.
    const nanObs: LthrObservationForAggregation[] = [
      {
        id: 'n-1',
        activityId: 11,
        candidateBpm: 165,
        observedAt: fourDaysAgo,
        protocol: 'OBSERVED',
        qualityWeight: Number.NaN,
      },
      {
        id: 'n-2',
        activityId: 12,
        candidateBpm: 167,
        observedAt: fourDaysAgo,
        protocol: 'OBSERVED',
        qualityWeight: 1,
      },
    ];
    const nanResult = selectLthrEstimate(nanObs, at);
    expect(nanResult).not.toBeNull();
    expect(nanResult?.value).toBe(165);
  });

  it('P2-4: ensureThumbsBestEffort enqueues cached polylines too and isolates outer errors', async () => {
    const enqueueBestEffort = jest.fn();
    const warn = jest.fn();
    const mapService = Object.create(
      ActivityMapDerivationService.prototype,
    ) as ActivityMapDerivationService;
    Object.assign(mapService, {
      prisma: {
        activity: {
          findMany: jest.fn(async () => [
            { id: 10, userId: 'u1', hashId: 'h-cached' },
            { id: 11, userId: 'u1', hashId: 'h-miss' },
          ]),
        },
      },
      getActivitiesLayersBatch: jest.fn(async () => [
        { hashId: 'h-cached', polyline: 'poly_cached' },
        { hashId: 'h-miss', polyline: 'poly_miss' },
      ]),
      enqueueBestEffort,
      logger: { warn, log: jest.fn(), debug: jest.fn() },
    });

    await mapService.ensureThumbsBestEffort([10, 11], 'u1');
    expect(enqueueBestEffort).toHaveBeenCalledTimes(2);
    expect(enqueueBestEffort).toHaveBeenCalledWith(
      expect.objectContaining({
        activityId: 10,
        hashId: 'h-cached',
        polylines: ['poly_cached'],
      }),
    );
    expect(enqueueBestEffort).toHaveBeenCalledWith(
      expect.objectContaining({
        activityId: 11,
        hashId: 'h-miss',
        polylines: ['poly_miss'],
      }),
    );

    // Outer best-effort catch must swallow DB failures without throwing.
    Object.assign(mapService, {
      prisma: {
        activity: {
          findMany: jest.fn(async () => {
            throw new Error('DB_UNAVAILABLE');
          }),
        },
      },
    });
    await expect(
      mapService.ensureThumbsBestEffort([10], 'u1'),
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });

  it('P2-5: supports smart-recording NP (4s x 15 pts = 60s), short-circuits DB join when fade/drift required, and filters zero persisted metrics', async () => {
    // 1. 4-second smart recording: 15 points spanning 56s (>= 30s covered) -> finite NP
    const smartSamples: ActivityStreamSample[] = Array.from(
      { length: 15 },
      (_, i) => ({
        elapsedSec: i * 4,
        distanceMeters: i * 32,
        powerWatts: 250,
        heartRateBpm: 150,
        speedMps: 8,
        cadence: 90,
      }),
    );
    expect(computeNormalizedPower(smartSamples)).toBe(250);

    // 2. Default includeSingleWindowFadeAndDrift=true short-circuits BEFORE querying DB
    const findUnique = jest.fn();
    const svc = new ActivityWindowStatsService(
      { activity: { findUnique } } as never,
      {} as never,
    );
    await expect(
      svc.tryReadPersistedWindowStats(701, [{ startSec: 0, endSec: 3600 }]),
    ).resolves.toBeNull();
    expect(findUnique).not.toHaveBeenCalled();

    // 3. When includeSingleWindowFadeAndDrift=false, zero metrics map to null and coverage reflects pointCount/fullSpanSec
    const findUniqueZero = jest.fn(async () => ({
      timerTime: 1000,
      elapsedTime: 1000,
      distance: 5000,
      avgPower: 0,
      avgHeartRate: 0,
      avgSpeed: 5,
      avgCadence: 0,
      coggan: { isopower: 0 },
      parquetFiles: [{ pointCount: 500 }],
    }));
    const svcZero = new ActivityWindowStatsService(
      { activity: { findUnique: findUniqueZero } } as never,
      {} as never,
    );
    const res = await svcZero.tryReadPersistedWindowStats(
      702,
      [{ startSec: 0, endSec: 1000 }],
      { includeSingleWindowFadeAndDrift: false },
    );
    expect(res).not.toBeNull();
    expect(res?.windows[0].avgPowerWatts).toBeNull();
    expect(res?.windows[0].normalizedPowerWatts).toBeNull();
    expect(res?.windows[0].avgHeartRateBpm).toBeNull();
    expect(res?.windows[0].avgCadence).toBeNull();
    expect(res?.windows[0].validCoveragePercent).toBe(50);
  });

  it('P2-6: SensorDataService.onModuleDestroy awaits in-flight init, clears handles, and isolates disconnectSync errors', async () => {
    const disconnectSync = jest.fn(() => {
      throw new Error('disconnect failed');
    });
    const closeSync = jest.fn();
    let resolveInit!: () => void;
    const initPromise = new Promise<void>((resolve) => {
      resolveInit = resolve;
    });

    const service = Object.create(
      SensorDataService.prototype,
    ) as SensorDataService;
    Object.assign(service, {
      logger: { log: jest.fn(), error: jest.fn() },
      duckDBInitialization: initPromise.then(() => {
        Object.assign(service, {
          connection: { disconnectSync },
          duckDB: { closeSync },
        });
      }),
    });

    const destroyPromise = service.onModuleDestroy();
    resolveInit();
    await destroyPromise;

    expect(disconnectSync).toHaveBeenCalledTimes(1);
    expect(closeSync).toHaveBeenCalledTimes(1);
    expect(
      (service as unknown as { connection?: unknown }).connection,
    ).toBeUndefined();
    expect((service as unknown as { duckDB?: unknown }).duckDB).toBeUndefined();
    expect(
      (service as unknown as { duckDBInitialization?: unknown })
        .duckDBInitialization,
    ).toBeUndefined();
  });
});
