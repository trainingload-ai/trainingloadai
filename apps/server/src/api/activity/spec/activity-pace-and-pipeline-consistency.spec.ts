import { describe, expect, it, jest } from '@jest/globals';
import { PaceBaseTask } from '../metrics/tasks/pace-base.task';
import { resolveCanonicalAverageSpeed } from '@/utils/activity-average-speed';
import { executeCanonicalDatasetCommit } from '@/importing/canonical-dataset-commit';
import type { CanonicalActivityRecord } from '../metrics/context';

describe('Canonical average speed and staged canonicalRecords passthrough', () => {
  it('computes identical canonical average speed across preview, materialization, PaceBase, and charts', async () => {
    const distance = 5000;
    const timerTime = 1500; // 3.3333 m/s (5:00 /km)
    const elapsedTime = 1600;
    const expectedSpeed = distance / timerTime;

    expect(
      resolveCanonicalAverageSpeed({
        distance,
        timerTime,
        elapsedTime,
        avgSpeed: 3.1,
        fallbackAvgSpeed: 3.45,
      }),
    ).toBeCloseTo(expectedSpeed, 6);

    const saveActivityPaceActivityFields = jest.fn(async () => undefined);
    const task = new PaceBaseTask(
      {} as never,
      {} as never,
      {} as never,
      {
        computePaceInternals: jest.fn(() => ({
          base: {
            avgSpeed: 3.45, // Positive-only GPS sample mean differs from distance/timerTime
            avgGap: 3.5,
            xPace: 3.42,
            xGap: 3.48,
            viPace: 1.01,
            viGap: 1.01,
            avgAerobicEfficiency: 1.4,
          },
          zones: [],
        })),
      } as never,
      { saveActivityPaceActivityFields } as never,
    );

    const ctx: any = {
      inputs: {
        userId: 'user-1',
        activity: {
          id: 42,
          sportType: 'RUN',
          startTime: new Date('2026-12-20T01:00:00Z'),
          distance,
          timerTime,
          elapsedTime,
        },
        canonicalRecords: [
          { time: '2026-12-20T01:00:00Z', speed: 0 },
          { time: '2026-12-20T01:00:01Z', speed: 3.45 },
        ],
      },
      cache: {
        pacePreload: { paceZones: {}, context: {} },
      },
      outputs: {},
    };

    const executed = await task.exec(ctx);
    expect(executed.outputs.paceBase.avgSpeed).toBeCloseTo(expectedSpeed, 6);
    await task.post(executed);
    expect(saveActivityPaceActivityFields).toHaveBeenCalledWith(
      42,
      expect.objectContaining({
        avgSpeed: expectedSpeed,
      }),
      undefined,
    );
  });

  it('falls back to PaceEngine sample mean when distance or duration is unavailable', async () => {
    const task = new PaceBaseTask(
      {} as never,
      {} as never,
      {} as never,
      {
        computePaceInternals: jest.fn(() => ({
          base: {
            avgSpeed: 3.25,
            avgGap: 3.3,
            xPace: 3.25,
            xGap: 3.3,
            viPace: 1,
            viGap: 1,
            avgAerobicEfficiency: null,
          },
          zones: [],
        })),
      } as never,
      {
        saveActivityPaceActivityFields: jest.fn(async () => undefined),
      } as never,
    );

    const executed = await task.exec({
      inputs: {
        userId: 'user-1',
        activity: {
          id: 43,
          sportType: 'RUN',
          startTime: new Date('2026-12-20T01:00:00Z'),
          distance: null,
          timerTime: null,
          elapsedTime: null,
        },
        canonicalRecords: [{ time: '2026-12-20T01:00:01Z', speed: 3.25 }],
      },
      cache: { pacePreload: { paceZones: {}, context: {} } },
      outputs: {},
    } as never);

    expect(executed.outputs.paceBase?.avgSpeed).toBe(3.25);
  });

  it('passes in-memory canonicalRecords from staged Parquet creation directly into LIGHT metrics', async () => {
    const inMemoryRecords: CanonicalActivityRecord[] = [
      { tMs: Date.parse('2026-12-20T01:00:00.000Z'), time: '2026-12-20T01:00:00.000Z', speed: 3.3, heartRate: 145 },
      { tMs: Date.parse('2026-12-20T01:00:01.000Z'), time: '2026-12-20T01:00:01.000Z', speed: 3.4, heartRate: 148 },
    ];
    const stageParquetFilesByCanonicalPayload = jest.fn(
      async (
        _activity: unknown,
        _payload: unknown,
        options?: {
          onCanonicalRecords?: (records: CanonicalActivityRecord[]) => void;
        },
      ) => {
        options?.onCanonicalRecords?.(inMemoryRecords);
        return [
          {
            dataType: 'RECORD',
            storageKey: 'activities/42/record.parquet',
          },
        ] as any;
      },
    );
    const runLightMetricsPipeline = jest.fn(async () => undefined);
    const commitStagedDataset = jest.fn(async () => ({ id: 42 }) as any);
    const scheduleAfterCanonicalCommit = jest.fn(async () => undefined);
    const publish = jest.fn(async () => undefined);

    await executeCanonicalDatasetCommit(
      {
        materializer: { commitStagedDataset },
        activityService: {
          stageParquetFilesByCanonicalPayload,
          retireStagedParquetFiles: jest.fn(async () => undefined),
          runLightMetricsPipeline,
          generateParquetFileByCanonicalPayload: jest.fn(async () => undefined),
        },
        activityMapDerivation: { scheduleAfterCanonicalCommit },
      },
      {
        materialized: {
          activity: { id: 42 } as any,
          shouldRebuild: true,
          pendingCommit: {
            activityId: 42,
            expectedPrimarySourceId: 'source-1',
            canonicalSnapshotId: 'snapshot-1',
          } as any,
        } as any,
        payload: { summary: { sportType: 'RUN' } } as any,
        userId: 'user-1',
        batchJobId: 'batch-1',
        sourceObjectId: 'source-obj-1',
        itemJobId: 'item-1',
        itemLockToken: 'lock-1',
        publishStagedLightMetrics: publish,
      },
    );

    expect(runLightMetricsPipeline).toHaveBeenCalledWith(42, 'user-1', {
      publish,
      canonicalRecords: inMemoryRecords,
    });
    expect(scheduleAfterCanonicalCommit).toHaveBeenCalledWith(42, 'user-1');
  });
});
