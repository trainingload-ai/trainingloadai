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
});
