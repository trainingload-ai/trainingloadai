import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { DuckDBInstance } from '@duckdb/node-api';
import {
  createBoundedDuckDBInstance,
  DEFAULT_DUCKDB_MEMORY_LIMIT,
  DEFAULT_DUCKDB_THREADS,
} from '@/runtime/duckdb-runtime';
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
    const snapshotRows = ['a', 'b', 'c'].map((id) => ({
      id,
      userId: query.userId,
      sourceObjectId: `src-${id}`,
      canonicalChecksum: `checksum-${id}`,
      manifest: { status: 'WRITING' },
      manifestStatus: 'WRITING',
    }));
    const prisma = {
      $queryRaw: jest.fn(async () => snapshotRows),
      canonicalHealthSnapshot: {
        findMany: async () => snapshotRows,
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
      { enqueueObjects: jest.fn(async () => undefined) } as never,
      new HealthDataRepository(prisma as never),
    );
    const partitions = ['a', 'b', 'c'].map((snapshotId, index) => ({
      userId: query.userId,
      snapshotId,
      canonicalChecksum: `checksum-${snapshotId}`,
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
      $queryRaw: jest.fn(async () => [
        {
          id: 'snapshot-1',
          userId: 'user-1',
          sourceObjectId: 'src-1',
          canonicalChecksum: 'checksum-1',
          manifestStatus: 'WRITING',
        },
        {
          id: 'snapshot-2',
          userId: 'user-1',
          sourceObjectId: 'src-2',
          canonicalChecksum: 'checksum-2',
          manifestStatus: 'WRITING',
        },
        {
          id: 'snapshot-3',
          userId: 'user-1',
          sourceObjectId: 'src-3',
          canonicalChecksum: 'checksum-3',
          manifestStatus: 'WRITING',
        },
      ]),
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

  it('locks snapshots before reading old paths, rejects READY/stale revisions, and routes rollbacks through GC without direct delete', async () => {
    const events: string[] = [];
    const uploadFile = jest.fn(async () => ({
      fileKey: 'health/staged-new.parquet',
    }));
    const deleteFile = jest.fn(async () => undefined);
    const enqueueObjects = jest.fn(async () => undefined);
    const lockedState = {
      id: 'snap-1',
      userId: 'user-1',
      sourceObjectId: 'src-1',
      canonicalChecksum: 'rev-2',
      manifestStatus: 'READY',
    };
    const prisma = {
      $queryRaw: jest.fn(async () => {
        events.push('lockSnapshots');
        return [lockedState];
      }),
      canonicalHealthSnapshot: {
        findMany: jest.fn(async () => [
          {
            id: 'snap-1',
            userId: 'user-1',
            canonicalChecksum: 'rev-1',
            manifest: { status: 'WRITING' },
          },
        ]),
      },
      healthSeriesFile: {
        findMany: jest.fn(async () => {
          events.push('readPrevious');
          return [
            {
              id: 'series-1',
              snapshotId: 'snap-1',
              parquetPath: 'health/old.parquet',
            },
          ];
        }),
        update: jest.fn(
          async ({ data }: { data: Record<string, unknown> }) => ({
            id: 'series-1',
            ...data,
          }),
        ),
        create: jest.fn(
          async ({ data }: { data: Record<string, unknown> }) => ({
            id: 'series-1',
            ...data,
          }),
        ),
      },
      $transaction: jest.fn(
        async (callback: (tx: unknown) => Promise<unknown>) => callback(prisma),
      ),
    };
    service = new HealthSeriesStorageService(
      prisma as never,
      { uploadFile, deleteFile } as never,
      { get: () => 'LOCAL' } as never,
      { enqueueObjects } as never,
      new HealthDataRepository(prisma as never),
    );
    const basePartition = {
      userId: 'user-1',
      snapshotId: 'snap-1',
      canonicalChecksum: 'rev-1',
      provider: 'GARMIN' as const,
      sourceNamespace: 'garmin',
      metricCode: 'heart_rate',
      valueType: 'POINT' as const,
      unit: 'bpm',
      localDate: new Date('2026-07-18T00:00:00.000Z'),
      rows: [
        {
          timestampUtcMs: new Date('2026-07-18T01:00:00.000Z').valueOf(),
          status: 'off_wrist',
          sourceMessage: 'monitoringMesgs',
          sourceIndex: 0,
        },
      ],
    };

    // Stale worker races after snapshot already moved to READY / rev-2.
    await expect(service.storePartitionsBatch([basePartition])).rejects.toThrow(
      'revision conflict',
    );
    expect(prisma.healthSeriesFile.update).not.toHaveBeenCalled();
    expect(prisma.healthSeriesFile.create).not.toHaveBeenCalled();
    expect(deleteFile).not.toHaveBeenCalled();
    expect(enqueueObjects).toHaveBeenCalledWith(
      [{ objectKey: 'health/staged-new.parquet' }],
      'health_series_manifest_write_failed',
      0,
    );

    // Writable matching revision locks before reading old path and writes explicit nulls for missing extrema/tz.
    events.length = 0;
    enqueueObjects.mockClear();
    lockedState.canonicalChecksum = 'rev-1';
    lockedState.manifestStatus = 'WRITING';
    await service.storePartition(basePartition);
    expect(events).toEqual(['lockSnapshots', 'readPrevious']);
    expect(prisma.healthSeriesFile.update).toHaveBeenCalledWith({
      where: { id: 'series-1' },
      data: expect.objectContaining({
        minValue: null,
        maxValue: null,
        offsetSeconds: null,
        timezone: null,
        validPointCount: 0,
      }),
    });
    expect(enqueueObjects).toHaveBeenCalledWith(
      [{ objectKey: 'health/old.parquet' }],
      'health_series_manifest_replaced',
      60 * 60 * 1000,
      prisma,
    );
    expect(deleteFile).not.toHaveBeenCalled();
  });

  it('applies explicit DuckDB memory_limit and threads caps and closes connection/instance on success and error', async () => {
    // 1) Verify real DuckDB applies bounded threads & memory_limit and closes cleanly.
    const realInstance = await createBoundedDuckDBInstance();
    try {
      const conn = await realInstance.connect();
      try {
        const res = await conn.run(
          "SELECT current_setting('threads') AS threads, current_setting('memory_limit') AS memory_limit",
        );
        const rows = await res.getRows();
        expect(Number(rows[0]?.[0])).toBe(Number(DEFAULT_DUCKDB_THREADS));
        expect(String(rows[0]?.[1])).toMatch(/244\.1\s*MiB|256(?:\.0)?\s*MB/i);
      } finally {
        conn.disconnectSync?.();
      }
    } finally {
      realInstance.closeSync();
    }

    // 2) Verify HealthSeriesStorageService passes explicit caps and closes connection/instance on error and destroy.
    const disconnectSync = jest.fn();
    const closeSync = jest.fn();
    const run = jest.fn(async () => {
      throw new Error('duckdb query boom');
    });
    const createSpy = jest
      .spyOn(DuckDBInstance, 'create')
      .mockResolvedValueOnce({
        connect: jest.fn(async () => ({ run, disconnectSync })),
        closeSync,
      } as never);
    try {
      const prisma = {
        healthSeriesFile: { findMany: jest.fn(async () => []) },
      };
      service = new HealthSeriesStorageService(
        prisma as never,
        {} as never,
        { get: () => 'LOCAL' } as never,
        { enqueueObjects: jest.fn(async () => undefined) } as never,
        new HealthDataRepository(prisma as never),
      );
      await expect(
        service.storePartition({
          userId: 'user-1',
          snapshotId: 'snap-1',
          provider: 'GARMIN',
          sourceNamespace: 'garmin',
          metricCode: 'heart_rate',
          valueType: 'POINT',
          unit: 'bpm',
          localDate: new Date('2026-07-18T00:00:00.000Z'),
          rows: [
            {
              timestampUtcMs: 1_700_000_000_000,
              value: 60,
              status: 'valid',
              sourceMessage: 'monitoringMesgs',
              sourceIndex: 0,
            },
          ],
        }),
      ).rejects.toThrow('duckdb query boom');

      expect(createSpy).toHaveBeenCalledWith(':memory:', {
        memory_limit: DEFAULT_DUCKDB_MEMORY_LIMIT,
        threads: DEFAULT_DUCKDB_THREADS,
      });
      expect(disconnectSync).toHaveBeenCalledTimes(1);
      await service.onModuleDestroy();
      service = undefined;
      expect(closeSync).toHaveBeenCalledTimes(1);
    } finally {
      createSpy.mockRestore();
    }
  });
});
