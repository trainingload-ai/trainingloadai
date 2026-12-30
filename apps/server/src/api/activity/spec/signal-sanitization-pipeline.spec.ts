import { describe, expect, it, jest } from '@jest/globals';
import { Logger } from '@nestjs/common';
import { SportType, type Activity } from '@prisma/client';
import type { CanonicalActivityPayload } from '@/importing/canonical-activity.types';
import type { SensorRecord } from '@/sensor/sensor-data.service';
import { PowerEngineService } from '@/analyze/power/power-engine.service';
import { ActivityService } from '../activity.service';
import { ActivityAiReviewService } from '../activity-ai-review.service';
import type { MetricsContext } from '../metrics/context';
import { ActivityPeakMetricWriterService } from '../metrics/shared/peak-metric-writer.service';
import { ActivityStatisticsTask } from '../metrics/tasks/activity-statistics.task';
import { HeartRateBaseTask } from '../metrics/tasks/heart-rate-base.task';
import { MaxMeanHeartRateTask } from '../metrics/tasks/max-mean-heart-rate.task';
import { MaxMeanPowerTask } from '../metrics/tasks/max-mean-power.task';
import { PeakPaceTask } from '../metrics/tasks/peak-pace.task';
import { PowerBaseTask } from '../metrics/tasks/power-base.task';
import { PowerCogganBikeTask } from '../metrics/tasks/power-coggan-bike.task';
import { RecordsBootstrapTask } from '../metrics/tasks/records-bootstrap.task';

const START_MS = Date.parse('2026-10-15T07:00:00.000Z');

function makeRecord(sec: number, overrides: Record<string, unknown> = {}) {
  const tMs = START_MS + sec * 1_000;
  return {
    time: new Date(tMs).toISOString(),
    tMs,
    ...overrides,
  };
}

describe('Signal sanitization SSOT pipeline (Wave B)', () => {
  it('cleans HR 255 bpm and 1s 232 bpm optical spikes in preprocessComputedFields + RecordsBootstrapTask so HeartRateBaseTask and MaxMeanHeartRateTask agree', async () => {
    const start = new Date(START_MS);
    const stageSensorData = jest.fn(
      async (_activity: Activity, _records: SensorRecord[]) => ({
        type: 'record',
        parquetPath: 'staged/hr-test.parquet',
      }),
    );
    const activityService = Object.create(
      ActivityService.prototype,
    ) as ActivityService;
    Object.assign(activityService, {
      logger: new Logger('SignalSanitizationPipelineTest'),
      userService: { getComposedUserProfile: jest.fn(async () => ({})) },
      sensorDataService: { stageSensorData },
    });

    // 40s run at 148 bpm with a FIT bad byte (255) at s=10 and a 1s optical spike (232) at s=20,
    // plus a real 6s sustained surge to 176 bpm at s=28..33.
    const rawRecords = Array.from({ length: 40 }, (_, sec) => {
      let heartRate = 148;
      if (sec === 10) heartRate = 255;
      else if (sec === 20) heartRate = 232;
      else if (sec === 26) heartRate = 158;
      else if (sec === 27) heartRate = 167;
      else if (sec >= 28 && sec <= 33) heartRate = 176;
      else if (sec === 34) heartRate = 166;
      else if (sec === 35) heartRate = 157;
      return {
        timestamp: new Date(START_MS + sec * 1_000).toISOString(),
        distance: sec * 3.2,
        speed: 3.2,
        heartRate,
      };
    });

    await activityService.stageParquetFilesByCanonicalPayload(
      {
        id: 101,
        userId: 'user-1',
        sportType: SportType.RUN,
        startTime: start,
      } as Activity,
      {
        source: { kind: 'FILE', sourceUid: 'hr.fit' },
        identity: {
          sourceUid: 'hr.fit',
          dedupeKey: 'hr',
          datasetChecksum: 'hr',
        },
        summary: {
          sportType: SportType.RUN,
          startTime: start.toISOString(),
          elapsedTime: 40,
        },
        laps: [],
        lengths: [],
        records: rawRecords,
      } as CanonicalActivityPayload,
    );

    const stagedRecords = stageSensorData.mock.calls[0][1];
    expect(stagedRecords[10].heartRate).toBeUndefined();
    expect(stagedRecords[20].heartRate).toBeUndefined();
    expect(stagedRecords[30].heartRate).toBe(176);

    // Also verify legacy Parquet path via RecordsBootstrapTask produces the exact same clean HR stream
    const bootstrapTask = new RecordsBootstrapTask(
      {
        getRecordSeriesMulti: jest.fn(async () =>
          rawRecords.map((r) => ({
            time: r.timestamp,
            distance: String(r.distance),
            speed: r.speed,
            heartRate: r.heartRate,
          })),
        ),
      } as never,
      {} as never,
    );

    const baseCtx: MetricsContext = {
      inputs: {
        activity: {
          id: 101,
          sportType: SportType.RUN,
          startTime: start,
          timezone: 'UTC',
        } as Activity,
        userId: 'user-1',
        sportType: SportType.RUN,
      },
      cache: {},
      outputs: {},
      errors: {},
    };

    const bootstrapped = await bootstrapTask.pre(baseCtx);
    const hrBaseTask = new HeartRateBaseTask({} as never, {} as never);
    const mmhrTask = new MaxMeanHeartRateTask(
      new ActivityPeakMetricWriterService({} as never),
    );

    const afterHrBase = await hrBaseTask.exec(bootstrapped);
    const afterMmhr = await mmhrTask.exec(afterHrBase);

    expect(afterHrBase.outputs.heartRateBase?.max).toBe(176);
    expect(afterMmhr.outputs.maxMeanHeartRate?.['1s']).toBe(176);
    expect(afterMmhr.outputs.maxMeanHeartRate?.['5s']).toBe(176);
  });

  it('cleans 1s 4500W power spike so PowerBase.maxPower, Coggan NP/TSS, BikeScore, and MaxMeanPowerTask 1s MMP all stay clean and consistent while keeping a real 1000W sprint', async () => {
    // 10-minute ride at 220W, with a genuine 5s 1000W sprint (s=200..204)
    // and an isolated 1s 4500W spike at s=100.
    const cleanRows = Array.from({ length: 600 }, (_, sec) => ({
      time: new Date(START_MS + sec * 1_000).toISOString(),
      distance: String(sec * 9),
      speed: 9,
      heartRate: 150,
      power: sec >= 200 && sec <= 204 ? 1000 : 220,
    }));
    const spikedRows = cleanRows.map((row, sec) =>
      sec === 100 ? { ...row, power: 4500 } : row,
    );

    const runPowerPipeline = async (rows: typeof cleanRows) => {
      const bootstrap = new RecordsBootstrapTask(
        { getRecordSeriesMulti: jest.fn(async () => rows) } as never,
        {} as never,
      );
      const powerEngine = new PowerEngineService();
      const powerBase = new PowerBaseTask(
        {} as never,
        {} as never,
        powerEngine,
        {} as never,
        {} as never,
      );
      const cogganBike = new PowerCogganBikeTask(powerEngine, {} as never);
      const mmp = new MaxMeanPowerTask(
        new ActivityPeakMetricWriterService({} as never),
      );

      let ctx: MetricsContext = {
        inputs: {
          activity: {
            id: 202,
            sportType: SportType.CYCLING,
            startTime: new Date(START_MS),
            timezone: 'UTC',
          } as Activity,
          userId: 'user-1',
          sportType: SportType.CYCLING,
          measuredPowerEvidence: 'RELIABLE',
        },
        cache: {
          powerPreload: {
            powerZones: { zones: [] } as never,
            context: { FTP: 250, CP: 245, userWeight: 70 },
          },
        },
        outputs: {},
        errors: {},
      };

      ctx = await bootstrap.pre(ctx);
      ctx = await powerBase.exec(ctx);
      ctx = await cogganBike.exec(ctx);
      ctx = await mmp.exec(ctx);
      return ctx;
    };

    const cleanResult = await runPowerPipeline(cleanRows);
    const spikedResult = await runPowerPipeline(spikedRows);

    expect(spikedResult.outputs.powerBase?.maxPower).toBe(1000);
    expect(spikedResult.outputs.maxMeanPower?.['1s']).toBe(1000);
    expect(
      Math.abs(
        spikedResult.outputs.powerBase!.avgPower -
          cleanResult.outputs.powerBase!.avgPower,
      ),
    ).toBeLessThan(1);
    // An uncleaned 1s 4500W spike inflates 30s rolling NP (4th power) by > 25W;
    // after sanitization NP, TSS, and BikeScore stay within ~1% of the clean ride.
    expect(
      Math.abs(
        spikedResult.outputs.powerCoggan!.isopower -
          cleanResult.outputs.powerCoggan!.isopower,
      ),
    ).toBeLessThan(2);
    expect(
      Math.abs(
        spikedResult.outputs.powerCoggan!.bikeStress -
          cleanResult.outputs.powerCoggan!.bikeStress,
      ),
    ).toBeLessThan(1);
    expect(
      Math.abs(
        spikedResult.outputs.powerBikeScore!.bikeScore -
          cleanResult.outputs.powerBikeScore!.bikeScore,
      ),
    ).toBeLessThan(1);
  });

  it('prevents an 800m 1s GPS distance teleport from creating fake 1km/5km PBs in PeakPaceTask', async () => {
    // 2000s run at steady 3.0 m/s (6000m total), with a 1s +800m GPS teleport at s=500.
    const rawRows = Array.from({ length: 2001 }, (_, sec) => ({
      time: new Date(START_MS + sec * 1_000).toISOString(),
      distance: String(sec * 3 + (sec >= 500 ? 800 : 0)),
      speed: 3,
    }));

    const bootstrap = new RecordsBootstrapTask(
      { getRecordSeriesMulti: jest.fn(async () => rawRows) } as never,
      {} as never,
    );
    const peakPace = new PeakPaceTask(
      {
        getLengthSeriesAsDistance: jest.fn(async () => []),
        getRecordSeriesMulti: jest.fn(async () => []),
      } as never,
      { buildPeakMetricsCachePatch: jest.fn(() => ({})) } as never,
      {} as never,
    );

    const bootstrapped = await bootstrap.pre({
      inputs: {
        activity: {
          id: 303,
          sportType: SportType.RUN,
          startTime: new Date(START_MS),
          timezone: 'UTC',
        } as Activity,
        userId: 'user-1',
        sportType: SportType.RUN,
      },
      cache: {},
      outputs: {},
      errors: {},
    });

    const result = await peakPace.exec(bootstrapped);
    // True 1km pace at 3.0 m/s is ~333.3s; without clamping, 800m teleport made 1km ~67s!
    expect(result.outputs.peakPace?.bestTimes?.['1000']).toBeCloseTo(
      1000 / 3,
      0,
    );
    expect(result.outputs.peakPace?.DISTANCE?.['1000']).toBeCloseTo(3.0, 2);
    expect(result.outputs.peakPace?.bestTimes?.['5000']).toBeCloseTo(
      5000 / 3,
      0,
    );
  });

  it('persists normalized active avgCadence/maxCadence in ActivityStatisticsTask and builds AI coach input with 0 DuckDB calls', async () => {
    const deleteMany = jest.fn(async () => ({ count: 0 }));
    const createMany = jest.fn(async () => ({ count: 0 }));
    const activityUpdate = jest.fn(async () => ({ id: 404 }));
    const terrainDeleteMany = jest.fn(async () => ({ count: 0 }));

    const prisma = {
      $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          activityMetricDistribution: { deleteMany, createMany },
          activityTerrainSummary: {
            deleteMany: terrainDeleteMany,
            upsert: jest.fn(),
          },
          activity: { update: activityUpdate },
        }),
      ),
    };

    const statsTask = new ActivityStatisticsTask(prisma as never);
    // Running records with FIT single-foot cadence (86 -> 172 spm), a 0-cadence stop, and FIT 255 bad byte
    const records = [
      makeRecord(0, { cadence: 86 }),
      makeRecord(1, { cadence: 88 }),
      makeRecord(2, { cadence: 0 }),
      makeRecord(3, { cadence: 255 }),
      makeRecord(4, { cadence: 90 }),
      makeRecord(5, { cadence: 88 }),
    ];

    const executed = await statsTask.exec({
      inputs: {
        activity: { id: 404, sportType: SportType.RUN } as Activity,
        sportType: SportType.RUN,
        canonicalRecords: records,
      },
      cache: {},
      outputs: {},
      errors: {},
    });
    await statsTask.post(executed);

    const cadenceDist = executed.outputs.activityStatistics?.distributions.find(
      (d) => d.metric === 'CADENCE',
    );
    expect(cadenceDist?.unit).toBe('spm');
    expect(cadenceDist?.max).toBe(180);
    expect(cadenceDist?.activeAverage).toBeCloseTo((172 + 176 + 180) / 3, 2);

    expect(activityUpdate).toHaveBeenCalledWith({
      where: { id: 404 },
      data: {
        avgCadence: 176,
        maxCadence: 180,
      },
    });

    // Now verify ActivityAiReviewService builds coach evidence with 0 DuckDB calls
    const getRecordSeriesStats = jest.fn(async () => ({
      avgValue: 99,
      maxValue: 99,
    }));
    const reviews = Object.create(
      ActivityAiReviewService.prototype,
    ) as ActivityAiReviewService;
    Object.assign(reviews, {
      userService: { getComposedUserProfile: jest.fn(async () => ({})) },
      sensors: { getRecordSeriesStats },
      loadActivityForCoachAnalysis: jest.fn(async () => ({
        id: 404,
        sportType: SportType.RUN,
        avgCadence: 176,
        maxCadence: 180,
        metricDistributions: [
          {
            metric: 'CADENCE',
            unit: 'spm',
            average: cadenceDist!.average,
            activeAverage: cadenceDist!.activeAverage,
            max: cadenceDist!.max,
          },
        ],
      })),
    });

    const bundle = await reviews.buildCoachEvidenceBundle({
      activityId: 404,
      userId: 'user-1',
      lang: 'en',
    });
    expect(getRecordSeriesStats).toHaveBeenCalledTimes(0);
    expect(bundle.unifiedInput.cadence).toEqual({
      avg: 176,
      max: 180,
      unit: 'spm',
    });

    // Legacy historical activity without metricDistributions still normalizes single-foot avgCadence
    Object.assign(reviews, {
      loadActivityForCoachAnalysis: jest.fn(async () => ({
        id: 405,
        sportType: SportType.RUN,
        avgCadence: 83,
        maxCadence: 92,
      })),
    });
    const legacyBundle = await reviews.buildCoachEvidenceBundle({
      activityId: 405,
      userId: 'user-1',
      lang: 'en',
    });
    expect(getRecordSeriesStats).toHaveBeenCalledTimes(0);
    expect(legacyBundle.unifiedInput.cadence).toEqual({
      avg: 166,
      max: 184,
      unit: 'spm',
    });
  });
});
