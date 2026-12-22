import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { HealthSeriesStorageService } from '../health-series-storage.service';
import { HealthDataRepository } from '../persistence/health-data.repository';

describe('HealthSeriesStorageService', () => {
  let service: HealthSeriesStorageService | undefined;

  afterEach(async () => {
    await service?.onModuleDestroy();
    service = undefined;
  });

  function withPartitions(
    getFileWithKey: (key: string) => Promise<Buffer | undefined>,
  ) {
    const findMany = jest.fn(async () =>
      Array.from({ length: 10 }, (_, i) => ({
        parquetPath: String(i),
        valueType: 'POINT',
        pointCount: 1,
        validPointCount: 1,
      })),
    );
    const prisma = { healthSeriesFile: { findMany } };
    const storage = { getFileWithKey: jest.fn(getFileWithKey) };
    service = new HealthSeriesStorageService(
      prisma as never,
      storage as never,
      {} as never,
      {} as never,
      new HealthDataRepository(prisma as never),
    );
    const duckDB = jest.fn(async () => {
      throw new Error('unexpected connection');
    });
    Object.assign(service, { duckDB, logger: { warn: jest.fn() } });
    return { findMany, storage, duckDB };
  }

  const query = {
    userId: 'owner',
    metricCode: 'heart_rate',
    localDates: [new Date('2026-07-18T00:00:00Z')],
  };

  it('skips empty windows and partitions with no valid points', async () => {
    const { findMany, duckDB } = withPartitions(async () => undefined);
    await expect(
      service!.readMetricRows({ ...query, localDates: [] }),
    ).resolves.toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
    await expect(service!.readMetricRows(query)).resolves.toEqual([]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ validPointCount: { gt: 0 } }),
      }),
    );
    expect(duckDB).not.toHaveBeenCalled();
  });

  it('bounds concurrent downloads and avoids opening DuckDB for missing files', async () => {
    let pending = 0;
    let peak = 0;
    const { duckDB, storage } = withPartitions(async () => {
      peak = Math.max(peak, ++pending);
      await new Promise<void>((resolve) => setImmediate(resolve));
      pending--;
      return undefined;
    });
    await expect(service!.readMetricRows(query)).resolves.toEqual([]);
    expect(storage.getFileWithKey).toHaveBeenCalledTimes(10);
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(4);
    expect(duckDB).not.toHaveBeenCalled();
  });

  it('drains in-flight writes on error before cleaning the read directory', async () => {
    let pending = 0;
    const { duckDB, storage } = withPartitions(async (key) => {
      if (key === '0') throw new Error('read failed');
      pending++;
      await new Promise<void>((resolve) => setImmediate(resolve));
      pending--;
      return Buffer.from('data');
    });
    await expect(service!.readMetricRows(query)).rejects.toThrow('read failed');
    expect(pending).toBe(0);
    expect(storage.getFileWithKey.mock.calls.length).toBeGreaterThan(1);
    expect(storage.getFileWithKey.mock.calls.length).toBeLessThanOrEqual(4);
    expect(duckDB).not.toHaveBeenCalled();
  });

  it('shares one object per day while retaining snapshot eligibility and coverage', async () => {
    const buffers = new Map<string, Buffer>();
    const uploadFile = jest.fn(async ({ buffer }: Express.Multer.File) => {
      const fileKey = String(buffers.size);
      buffers.set(fileKey, buffer);
      return { fileKey };
    });
    const getFileWithKey = jest.fn(async (key: string) => buffers.get(key));
    const manifests = new Map<string, Record<string, unknown>>();
    const prisma = {
      canonicalHealthSnapshot: {
        findMany: async () =>
          ['a', 'b', 'c'].map((id) => ({ id, userId: query.userId })),
      },
      healthSeriesFile: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          manifests.set(String(data.snapshotId), data);
          return data;
        },
        findMany: async ({ where }: { where: { snapshotId?: unknown } }) =>
          where.snapshotId ? [] : [...manifests.values()],
      },
      $transaction: async (callback: (tx: unknown) => Promise<unknown>) =>
        callback(prisma),
    };
    service = new HealthSeriesStorageService(
      prisma as never,
      { uploadFile, getFileWithKey } as never,
      { get: () => 'LOCAL' } as never,
      {} as never,
      new HealthDataRepository(prisma as never),
    );
    const partitions = ['a', 'b', 'c'].map((snapshotId, index) => ({
      userId: query.userId,
      snapshotId,
      provider: 'GARMIN' as const,
      sourceNamespace: 'test',
      metricCode: query.metricCode,
      valueType: 'POINT' as const,
      unit: 'bpm',
      localDate: new Date(+query.localDates[0] + (index === 1 ? 86400000 : 0)),
      rows: Array.from({ length: index === 0 ? 2 : 1 }, (_, i) => ({
        timestampUtcMs: (index === 1 ? 3000 : 1000) + i * 1000,
        value: 60 + index,
        sourceMessage: 'test',
        sourceIndex: i,
        status: 'valid',
      })),
    }));
    await expect(
      service.storePartitionsBatch([{ ...partitions[0], userId: 'different' }]),
    ).rejects.toThrow('owner');
    const files = await service.storePartitionsBatch(partitions);
    expect(uploadFile).toHaveBeenCalledTimes(2);
    expect(files.map((file) => file.snapshotId)).toEqual(['a', 'b', 'c']);
    expect(
      (await service.readMetricRows(query)).map((row) => row.value),
    ).toEqual([60, 60, 61]);
    expect(getFileWithKey).toHaveBeenCalledTimes(2);
    manifests.delete('a');
    expect(
      (await service.readMetricRows(query)).map((row) => row.value),
    ).toEqual([62, 61]);
  });

  it('writes parquet and applies point/interval-specific deduplication', async () => {
    let uploadedBuffer: Buffer | undefined;
    let uploadIndex = 0;
    const uploadedBuffers = new Map<string, Buffer>();
    const storage = {
      uploadFile: jest.fn(async (file: Express.Multer.File) => {
        uploadedBuffer = file.buffer;
        const fileKey = `health/test-${uploadIndex}.parquet`;
        uploadIndex += 1;
        uploadedBuffers.set(fileKey, file.buffer);
        return { fileKey };
      }),
      deleteFile: jest.fn(async () => undefined),
      getFileWithKey: jest.fn(async (fileKey: string) =>
        uploadedBuffers.get(fileKey),
      ),
    };
    const prisma = {
      healthSeriesFile: {
        create: jest.fn(
          async ({ data }: { data: Record<string, unknown> }) => ({
            id: 'series-1',
            ...data,
          }),
        ),
        update: jest.fn(
          async ({ data }: { data: Record<string, unknown> }) => ({
            id: 'series-1',
            ...data,
          }),
        ),
        findMany: jest.fn(
          async ({ where }: { where: { snapshotId?: unknown } }) =>
            where.snapshotId
              ? [
                  {
                    id: 'series-1',
                    snapshotId: 'snapshot-1',
                    parquetPath: 'health/old.parquet',
                  },
                ]
              : [
                  {
                    parquetPath: 'health/missing.parquet',
                    valueType: 'POINT',
                    pointCount: 1,
                    validPointCount: 1,
                  },
                  {
                    parquetPath: 'health/test-0.parquet',
                    valueType: 'INTERVAL',
                    pointCount: 3,
                    validPointCount: 2,
                  },
                  {
                    parquetPath: 'health/test-0.parquet',
                    valueType: 'INTERVAL',
                    pointCount: 3,
                    validPointCount: 2,
                  },
                ],
        ),
      },
      $transaction: jest.fn(async (callback: (client: never) => unknown) =>
        callback(prisma as never),
      ),
    };
    const garbageCollector = { enqueueObjects: jest.fn(async () => undefined) };
    service = new HealthSeriesStorageService(
      prisma as never,
      storage as never,
      { get: () => 'LOCAL' } as never,
      garbageCollector as never,
      new HealthDataRepository(prisma as never),
    );

    const result = await service.storePartition({
      userId: 'user-1',
      snapshotId: 'snapshot-1',
      provider: 'GARMIN',
      sourceNamespace: 'garmin:china:export',
      metricCode: 'descent_m',
      valueType: 'INTERVAL',
      unit: 'm',
      localDate: new Date('2026-07-18T00:00:00.000Z'),
      offsetSeconds: 28_800,
      rows: [
        {
          timestampUtcMs: new Date('2026-07-18T01:00:00.000Z').valueOf(),
          endTimestampUtcMs: new Date('2026-07-18T01:01:00.000Z').valueOf(),
          offsetSeconds: 28_800,
          value: 2.864,
          status: 'valid',
          aggregation: 'sum',
          sourceMessage: 'monitoringMesgs',
          sourceIndex: 0,
        },
        {
          timestampUtcMs: new Date('2026-07-18T01:00:00.000Z').valueOf(),
          endTimestampUtcMs: new Date('2026-07-18T01:01:00.000Z').valueOf(),
          offsetSeconds: 28_800,
          value: 2.284,
          status: 'valid',
          aggregation: 'sum',
          sourceMessage: 'monitoringMesgs',
          sourceIndex: 1,
        },
        {
          timestampUtcMs: new Date('2026-07-18T01:05:00.000Z').valueOf(),
          offsetSeconds: 28_800,
          value: 65_535,
          status: 'invalid',
          aggregation: 'instant',
          sourceMessage: 'stressLevelMesgs',
          sourceIndex: 2,
        },
      ],
    });

    expect(uploadedBuffer?.subarray(0, 4).toString('ascii')).toBe('PAR1');
    expect(uploadedBuffer?.subarray(-4).toString('ascii')).toBe('PAR1');
    expect(result).toMatchObject({
      metricCode: 'descent_m',
      pointCount: 3,
      validPointCount: 2,
      minValue: 2.284,
      maxValue: 2.864,
      parquetPath: 'health/test-0.parquet',
    });
    expect(garbageCollector.enqueueObjects).toHaveBeenCalledWith(
      [{ objectKey: 'health/old.parquet' }],
      'health_series_manifest_replaced',
      60 * 60 * 1000,
      prisma,
    );

    await expect(
      service.readMetricRows({
        userId: 'user-1',
        metricCode: 'descent_m',
        localDates: [new Date('2026-07-18T00:00:00.000Z')],
      }),
    ).resolves.toEqual([
      expect.objectContaining({
        value: 2.864,
        status: 'valid',
        sourceMessage: 'monitoringMesgs',
        sourceIndex: 0,
      }),
      expect.objectContaining({
        value: 2.284,
        status: 'valid',
        sourceMessage: 'monitoringMesgs',
        sourceIndex: 1,
      }),
    ]);

    await service.storePartition({
      userId: 'user-1',
      snapshotId: 'snapshot-2',
      provider: 'GARMIN',
      sourceNamespace: 'garmin:china:export',
      metricCode: 'spo2_percent',
      valueType: 'POINT',
      unit: 'percent',
      localDate: new Date('2026-07-18T00:00:00.000Z'),
      rows: [
        {
          timestampUtcMs: new Date('2026-07-18T02:00:00.000Z').valueOf(),
          value: 96,
          status: 'valid',
          sourceMessage: 'spo2DataMesgs',
          sourceIndex: 0,
        },
        {
          timestampUtcMs: new Date('2026-07-18T02:01:00.000Z').valueOf(),
          value: 240,
          status: 'invalid',
          sourceMessage: 'spo2DataMesgs',
          sourceIndex: 1,
        },
      ],
    });
    await service.storePartition({
      userId: 'user-1',
      snapshotId: 'snapshot-3',
      provider: 'GARMIN',
      sourceNamespace: 'garmin:china:export',
      metricCode: 'spo2_percent',
      valueType: 'POINT',
      unit: 'percent',
      localDate: new Date('2026-07-18T00:00:00.000Z'),
      rows: [
        {
          timestampUtcMs: new Date('2026-07-18T02:00:00.000Z').valueOf(),
          value: 98,
          status: 'valid',
          sourceMessage: 'spo2DataMesgs',
          sourceIndex: 0,
        },
      ],
    });
    prisma.healthSeriesFile.findMany.mockResolvedValue([
      {
        parquetPath: 'health/test-2.parquet',
        valueType: 'POINT',
        pointCount: 1,
        validPointCount: 1,
      },
      {
        parquetPath: 'health/test-1.parquet',
        valueType: 'POINT',
        pointCount: 2,
        validPointCount: 1,
      },
    ]);
    await expect(
      service.readMetricRows({
        userId: 'user-1',
        metricCode: 'spo2_percent',
        localDates: [new Date('2026-07-18T00:00:00.000Z')],
      }),
    ).resolves.toEqual([
      expect.objectContaining({ value: 98, sourceIndex: 0 }),
    ]);

    expect(prisma.healthSeriesFile.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          snapshot: {
            manifest: { path: ['status'], equals: 'READY' },
          },
        }),
      }),
    );
  });
});
