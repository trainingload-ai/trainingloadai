import { describe, expect, it, jest } from '@jest/globals';
import * as crypto from 'crypto';
import { promises as fsp } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { SensorDataService } from '../sensor-data.service';
import { SensorFileQueryService } from '../sensor-file-query.service';
import { SensorFileRepository } from '../persistence/sensor-file.repository';
import {
  findBestDistanceWindowForTime,
  findBestTimeWindowForDistance,
} from '@/algorithm/window-analysis.util';
import { normalizePeakPaceSeries } from '@/api/activity/metrics/tasks/peak-pace.task';

type SensorDataInternals = {
  buildRecordSeriesSQL(
    path: string,
    columns: string[],
    extra: unknown,
    present: Set<string>,
  ): string;
  ensureLocalParquetFiles(keys: string[]): Promise<unknown>;
};

function createService() {
  const prisma = {
    activityParquetFile: {
      findMany: jest.fn(async () => []),
      findFirst: jest.fn(async () => null),
      findUnique: jest.fn(async () => null),
      upsert: jest.fn(async () => ({ id: 'parquet-1' })),
    },
    storageObjectGarbage: {
      upsert: jest.fn(async () => ({ id: 'garbage-1' })),
    },
    $transaction: jest.fn(async (run: (tx: unknown) => Promise<unknown>) =>
      run(prisma),
    ),
  };
  const storageService = {
    uploadFile: jest.fn(async () => ({ fileKey: 'staging/record.parquet' })),
    getFileWithKey: jest.fn(async () => undefined as Buffer | undefined),
  };
  const service = Object.create(SensorDataService.prototype) as Record<
    string,
    unknown
  >;
  service.prisma = prisma;
  service.storageService = storageService;
  service.configService = { get: jest.fn(() => 'R2') };
  service.sensorFiles = new SensorFileQueryService(
    new SensorFileRepository(prisma as never),
  );
  service.logger = {
    log: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
    error: jest.fn(),
  };
  service.localParquetFilePromises = new Map();
  service.convertRecordToParquet = jest.fn(async () => Buffer.from('parquet'));
  return {
    service: service as unknown as SensorDataService,
    prisma,
    storageService,
  };
}

function createServiceWithoutStorageOverride() {
  const fixture = createService();
  const internal = fixture.service as unknown as Record<string, unknown>;
  internal.configService = { get: jest.fn(() => undefined) };
  return fixture;
}

describe('SensorDataService canonical Parquet staging', () => {
  it('initializes DuckDB lazily before executing a query', async () => {
    const { service } = createService();
    const internal = service as unknown as Record<string, unknown>;
    const getRows = jest.fn(async () => [[1]]);
    const run = jest.fn(async () => ({ getRows }));
    const ensureDuckDBInitialized = jest.fn(async () => {
      internal.connection = { run };
    });
    internal.ensureDuckDBInitialized = ensureDuckDBInitialized;

    const executeQuery = internal.executeQuery as (
      sql: string,
    ) => Promise<unknown[][]>;

    await expect(executeQuery.call(service, 'SELECT 1')).resolves.toEqual([
      [1],
    ]);
    expect(ensureDuckDBInitialized).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith('SELECT 1');
  });

  it('closes DuckDB query results in finally on success and error without masking primary errors', async () => {
    const { service } = createService();
    const internal = service as unknown as Record<string, unknown>;
    const executeQuery = internal.executeQuery as (
      sql: string,
      params?: unknown[],
    ) => Promise<unknown[][]>;

    // 1. Direct query success calls closeSync
    const closeSyncSuccess = jest.fn();
    internal.ensureDuckDBInitialized = jest.fn(async () => undefined);
    internal.connection = {
      run: jest.fn(async () => ({
        getRows: jest.fn(async () => [[42]]),
        closeSync: closeSyncSuccess,
      })),
    };
    await expect(executeQuery.call(service, 'SELECT 42')).resolves.toEqual([
      [42],
    ]);
    expect(closeSyncSuccess).toHaveBeenCalledTimes(1);

    // 2. Direct query error calls destroySync fallback and propagates original error
    const destroySyncError = jest.fn();
    internal.connection = {
      run: jest.fn(async () => ({
        getRows: jest.fn(async () => {
          throw new Error('duckdb read failed');
        }),
        destroySync: destroySyncError,
      })),
    };
    await expect(executeQuery.call(service, 'SELECT fail')).rejects.toThrow(
      'duckdb read failed',
    );
    expect(destroySyncError).toHaveBeenCalledTimes(1);

    // 3. Prepared query calls closeSync even when getRows throws, and closeSync error does not swallow primary error
    const closeSyncThrows = jest.fn(() => {
      throw new Error('close failure');
    });
    const preparedDestroy = jest.fn();
    internal.connection = {
      prepare: jest.fn(async () => ({
        bindInteger: jest.fn(),
        run: jest.fn(async () => ({
          getRows: jest.fn(async () => {
            throw new Error('prepared primary failure');
          }),
          closeSync: closeSyncThrows,
        })),
        destroySync: preparedDestroy,
      })),
    };
    await expect(executeQuery.call(service, 'SELECT ?', [1])).rejects.toThrow(
      'prepared primary failure',
    );
    expect(closeSyncThrows).toHaveBeenCalledTimes(1);
    expect(preparedDestroy).toHaveBeenCalledTimes(1);
  });

  it('releases the temporary DESCRIBE DuckDB result in appendParquetRows on both success and failure', async () => {
    const { service } = createService();
    const internal = service as unknown as {
      appendParquetRows(
        conn: unknown,
        tableName: string,
        rows: Array<Record<string, unknown>>,
      ): Promise<void>;
    };

    const describeCloseSuccess = jest.fn();
    const appenderClose = jest.fn();
    const connSuccess = {
      run: jest.fn(async () => ({
        getRows: jest.fn(async () => [['heartRate']]),
        closeSync: describeCloseSuccess,
      })),
      createAppender: jest.fn(async () => ({
        columnType: jest.fn(() => ({ typeId: 4 })),
        appendDataChunk: jest.fn(),
        closeSync: appenderClose,
      })),
    };

    await internal.appendParquetRows(connSuccess, 'tmp_records', []);
    expect(describeCloseSuccess).toHaveBeenCalledTimes(1);
    expect(appenderClose).toHaveBeenCalledTimes(1);

    const describeCloseError = jest.fn(() => {
      throw new Error('secondary close failure');
    });
    const connError = {
      run: jest.fn(async () => ({
        getRows: jest.fn(async () => {
          throw new Error('describe read failed');
        }),
        closeSync: describeCloseError,
      })),
      createAppender: jest.fn(),
    };

    await expect(
      internal.appendParquetRows(connError, 'tmp_records', []),
    ).rejects.toThrow('describe read failed');
    expect(describeCloseError).toHaveBeenCalledTimes(1);
    expect(connError.createAppender).not.toHaveBeenCalled();
  });

  it('records LOCAL metadata when no storage strategy is configured', async () => {
    const { service } = createServiceWithoutStorageOverride();

    await expect(
      service.stageSensorData({ id: 42, hashId: 'hash-42' } as never, [
        { activityId: 42, timestamp: new Date() } as never,
      ]),
    ).resolves.toMatchObject({ storageStrategy: 'LOCAL' });
  });

  it('reads a legacy Parquet without calculatedPower as a nullable column', () => {
    const { service } = createService();
    const sql = (
      service as unknown as SensorDataInternals
    ).buildRecordSeriesSQL(
      '/tmp/legacy-record.parquet',
      ['power', 'calculatedPower'],
      undefined,
      new Set(['timestamp', 'distance', 'power']),
    );

    expect(sql).toContain('"power" AS "power"');
    expect(sql).toContain('NULL AS "calculatedPower"');
    expect(sql).toContain('WHERE "power" IS NOT NULL');
    expect(sql).not.toContain('"calculatedPower" IS NOT NULL');
  });

  it('bounds chart reads in SQL without changing legacy unlimited reads', async () => {
    const { service } = createService();
    const internal = service as unknown as Record<string, unknown>;
    internal.getActivityParquetInfo = jest.fn(async () => ({
      parquetPath: 'record.parquet',
    }));
    internal.ensureLocalParquetFiles = jest.fn(async () => [
      '/tmp/record.parquet',
    ]);
    internal.getParquetColumns = jest.fn(
      async () => new Set(['timestamp', 'heartRate']),
    );
    const execute = jest.fn(async (_sql: string, _params: unknown[]) => []);
    internal.executeQuery = execute;
    await service.getRecordSeriesMulti(7, ['heartRate'], undefined, 120001);
    expect(execute.mock.calls[0][0]).toMatch(/ORDER BY[\s\S]+LIMIT 120001$/);
    await service.getRecordSeriesMulti(7, ['heartRate']);
    expect(execute.mock.calls[1][0]).not.toContain('LIMIT');
    await expect(
      service.getRecordSeriesMulti(7, ['heartRate'], undefined, 1.5),
    ).rejects.toThrow('Invalid sensor series row limit');
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it.each(['Asia/Shanghai', 'America/La_Paz', undefined])(
    'returns explicit UTC sensor times regardless of display timezone %s',
    (timezone) => {
      const { service } = createService();
      const sql = (
        service as unknown as SensorDataInternals
      ).buildRecordSeriesSQL(
        '/tmp/records.parquet',
        ['heartRate'],
        timezone,
        new Set(['timestamp', 'heartRate']),
      );
      expect(sql).toContain('%Y-%m-%dT%H:%M:%S.%gZ');
      expect(sql).not.toContain('timezone(');
    },
  );

  it('loads multiple activity manifests with one query and preserves input order', async () => {
    const { service, prisma } = createService();
    prisma.activityParquetFile.findMany.mockResolvedValueOnce([
      { activityId: 7, parquetPath: '7.parquet', pointCount: 70 },
      { activityId: 3, parquetPath: '3.parquet', pointCount: 30 },
    ] as never);

    await expect(
      service.getActivitiesParquetInfo([3, 9, 7, 3]),
    ).resolves.toEqual([
      { activityId: 3, parquetPath: '3.parquet', pointCount: 30 },
      { activityId: 7, parquetPath: '7.parquet', pointCount: 70 },
      { activityId: 3, parquetPath: '3.parquet', pointCount: 30 },
    ]);
    expect(prisma.activityParquetFile.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.activityParquetFile.findMany).toHaveBeenCalledWith({
      where: { activityId: { in: [3, 9, 7] }, type: 'record' },
      select: {
        activityId: true,
        parquetPath: true,
        pointCount: true,
      },
    });
  });

  it('uploads staged record data without changing the live DB pointer', async () => {
    const { service, prisma, storageService } = createService();

    const staged = await service.stageSensorData(
      { id: 42, hashId: 'hash-42' } as never,
      [{ activityId: 42, timestamp: new Date() } as never],
    );

    expect(staged).toMatchObject({
      activityId: 42,
      type: 'record',
      parquetPath: 'staging/record.parquet',
      pointCount: 1,
      storageStrategy: 'R2',
    });
    expect(storageService.uploadFile).toHaveBeenCalledTimes(1);
    expect(prisma.activityParquetFile.upsert).not.toHaveBeenCalled();
  });

  it('keeps the legacy store method atomic at the manifest level', async () => {
    const { service, prisma } = createService();

    await service.storeSensorData({ id: 42, hashId: 'hash-42' } as never, [
      { activityId: 42, timestamp: new Date() } as never,
    ]);

    expect(prisma.activityParquetFile.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { activityId_type: { activityId: 42, type: 'record' } },
        update: expect.objectContaining({
          parquetPath: 'staging/record.parquet',
          pointCount: 1,
        }),
      }),
    );
  });

  it('retires the previous manifest path in the same transaction', async () => {
    const { service, prisma } = createService();
    prisma.activityParquetFile.findUnique.mockResolvedValueOnce({
      parquetPath: 'old/record.parquet',
    } as never);

    await service.storeSensorData({ id: 42, hashId: 'hash-42' } as never, [
      { activityId: 42, timestamp: new Date() } as never,
    ]);

    expect(prisma.storageObjectGarbage.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          bucket_objectKey: {
            bucket: 'default',
            objectKey: 'old/record.parquet',
          },
        },
        create: expect.objectContaining({ reason: 'manifest_replaced' }),
      }),
    );
  });
});

describe('SensorDataService activity midpoint track record', () => {
  function midpointService(rows: unknown[][]) {
    const { service } = createService();
    const internals = service as unknown as Record<string, unknown>;
    internals.ensureDuckDBInitialized = jest.fn(async () => undefined);
    internals.getActivityParquetInfo = jest.fn(async () => ({
      activityId: 42,
      parquetPath: 'activity/42/record.parquet',
      pointCount: 100,
    }));
    internals.ensureLocalParquetFiles = jest.fn(async () => [
      '/tmp/activity-42-record.parquet',
    ]);
    const executeQuery = jest
      .fn<(sql: string) => Promise<unknown[][]>>()
      .mockResolvedValueOnce(rows[0] as unknown[][])
      .mockResolvedValueOnce(rows[1] as unknown[][]);
    internals.executeQuery = executeQuery;
    return { service, executeQuery };
  }

  it('uses the real one-hour timeline midpoint and resolves equal distance earlier', async () => {
    const start = Date.parse('2026-08-15T06:00:00.000Z');
    const end = Date.parse('2026-08-15T07:00:00.000Z');
    const { service, executeQuery } = midpointService([
      [[start, end]],
      [[start + 30 * 60_000, 31.23, 121.474]],
    ]);

    await expect(service.getActivityMidpointTrackRecord(42)).resolves.toEqual({
      status: 'available',
      recordedAt: new Date(start + 30 * 60_000),
      latitude: 31.23,
      longitude: 121.474,
      trackStartAt: new Date(start),
      trackEndAt: new Date(end),
      deltaMs: 0,
    });
    const nearestSql = executeQuery.mock.calls[1]?.[0] ?? '';
    expect(nearestSql).toContain('ORDER BY');
    expect(nearestSql).toContain('try_cast(timestamp AS TIMESTAMP) ASC');
  });

  it('does not fall back to a start point outside the midpoint tolerance', async () => {
    const start = Date.parse('2026-08-15T06:00:00.000Z');
    const end = Date.parse('2026-08-15T07:00:00.000Z');
    const { service } = midpointService([
      [[start, end]],
      [[start, 31.23, 121.474]],
    ]);

    await expect(service.getActivityMidpointTrackRecord(42)).resolves.toEqual({
      status: 'unavailable',
      reason: 'MISSING_MIDPOINT_LOCATION',
    });
  });
});

describe('SensorDataService local Parquet cache', () => {
  const parquetBuffer = Buffer.concat([
    Buffer.from('PAR1'),
    Buffer.alloc(8),
    Buffer.from('PAR1'),
  ]);

  function cachePathForKey(key: string): string {
    const keyHash = crypto.createHash('sha256').update(key).digest('hex');
    const safeName = path
      .basename(key)
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(-160);
    return path.join(os.tmpdir(), 'parquet-cache', `${keyHash}-${safeName}`);
  }

  it('limits concurrent cache reads and preserves the requested order including duplicates', async () => {
    const { service } = createService();
    const keys = Array.from({ length: 45 }, (_, i) => `file-${i}`);
    let pending = 0;
    let peak = 0;
    const load = jest.fn(async (key: string) => {
      peak = Math.max(peak, ++pending);
      await new Promise<void>((resolve) => setImmediate(resolve));
      pending--;
      return `local-${key}`;
    });
    Object.assign(service, { ensureLocalParquetFile: load });
    const requested = [keys[44], ...keys, keys[0]];
    const result = await (
      service as unknown as SensorDataInternals
    ).ensureLocalParquetFiles(requested);
    expect(result).toEqual(requested.map((key) => `local-${key}`));
    expect(load).toHaveBeenCalledTimes(keys.length);
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(8);
  });

  it('stops starting new downloads after a failure, drains in-flight reads and permits retry', async () => {
    const { service } = createService();
    let pending = 0;
    const load = jest.fn(async (key: string) => {
      if (key === '0') throw new Error('read failed');
      pending++;
      await new Promise<void>((resolve) => setImmediate(resolve));
      pending--;
      return key;
    });
    Object.assign(service, { ensureLocalParquetFile: load });
    const files = service as unknown as SensorDataInternals;
    const keys = Array.from({ length: 40 }, (_, i) => String(i));
    await expect(files.ensureLocalParquetFiles(keys)).rejects.toThrow(
      'read failed',
    );
    expect(pending).toBe(0);
    expect(load.mock.calls.length).toBeLessThanOrEqual(8);
    load.mockResolvedValueOnce('new');
    await expect(files.ensureLocalParquetFiles(['0'])).resolves.toEqual([
      'new',
    ]);
  });

  it('repairs an existing zero-byte cache file before returning it', async () => {
    const { service, storageService } = createService();
    const key = `test/${crypto.randomUUID()}.parquet`;
    const cachePath = cachePathForKey(key);
    await fsp.mkdir(path.dirname(cachePath), { recursive: true });
    await fsp.writeFile(cachePath, Buffer.alloc(0));
    storageService.getFileWithKey.mockResolvedValueOnce(parquetBuffer);

    try {
      await expect(
        (service as unknown as SensorDataInternals).ensureLocalParquetFiles([
          key,
        ]),
      ).resolves.toEqual([cachePath]);
      await expect(fsp.readFile(cachePath)).resolves.toEqual(parquetBuffer);
      expect(storageService.getFileWithKey).toHaveBeenCalledTimes(1);
    } finally {
      await fsp.unlink(cachePath).catch(() => undefined);
    }
  });

  it('coalesces concurrent downloads of the same object', async () => {
    const { service, storageService } = createService();
    const key = `test/${crypto.randomUUID()}.parquet`;
    const cachePath = cachePathForKey(key);
    let finishDownload!: (buffer: Buffer) => void;
    let markDownloadStarted!: () => void;
    const downloadStarted = new Promise<void>((resolve) => {
      markDownloadStarted = resolve;
    });
    storageService.getFileWithKey.mockImplementationOnce(
      () =>
        new Promise<Buffer>((resolve) => {
          finishDownload = resolve;
          markDownloadStarted();
        }),
    );

    try {
      const first = (
        service as unknown as SensorDataInternals
      ).ensureLocalParquetFiles([key]);
      const second = (
        service as unknown as SensorDataInternals
      ).ensureLocalParquetFiles([key]);
      await downloadStarted;

      expect(storageService.getFileWithKey).toHaveBeenCalledTimes(1);
      finishDownload(parquetBuffer);
      await expect(Promise.all([first, second])).resolves.toEqual([
        [cachePath],
        [cachePath],
      ]);
    } finally {
      await fsp.unlink(cachePath).catch(() => undefined);
    }
  });

  it('does not publish an invalid downloaded object', async () => {
    const { service, storageService } = createService();
    const key = `test/${crypto.randomUUID()}.parquet`;
    const cachePath = cachePathForKey(key);
    storageService.getFileWithKey.mockResolvedValueOnce(Buffer.alloc(0));

    await expect(
      (service as unknown as SensorDataInternals).ensureLocalParquetFiles([
        key,
      ]),
    ).rejects.toThrow('Downloaded object is not a valid Parquet file');
    await expect(fsp.stat(cachePath)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

describe('SensorDataService missing Parquet log level', () => {
  it('logs missing Parquet metadata at debug level (never warn) while preserving error logging for query failures', async () => {
    const { service } = createService();
    const logger = (
      service as unknown as {
        logger: {
          warn: jest.Mock;
          debug: jest.Mock;
          error: jest.Mock;
        };
      }
    ).logger;

    await expect(service.getSensorLengthByActivityId(101)).resolves.toBeNull();
    await expect(service.getLengthSeriesAsDistance(101)).resolves.toEqual([]);
    await expect(service.getRecordSeriesMulti(101, ['speed'])).resolves.toEqual(
      [],
    );

    expect(logger.warn).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
    expect(logger.debug).toHaveBeenCalledTimes(3);

    // Real I/O or DuckDB failure still logs at error level
    const internal = service as unknown as Record<string, unknown>;
    internal.getActivityParquetInfo = jest.fn(async () => ({
      parquetPath: 'activity/102/length.parquet',
    }));
    internal.ensureLocalParquetFiles = jest.fn(async () => {
      throw new Error('corrupt parquet object');
    });
    await expect(service.getSensorLengthByActivityId(102)).resolves.toEqual([]);
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});

describe('SensorDataService getLengthSeriesAsDistance', () => {
  it('prepends the (startTime_0, distance=0) anchor before the first valid pool length', async () => {
    const { service } = createService();
    const internal = service as unknown as Record<string, unknown>;
    internal.getActivityParquetInfo = jest.fn(async () => ({
      parquetPath: 'activity/701/length.parquet',
    }));
    internal.ensureLocalParquetFiles = jest.fn(async () => [
      '/tmp/activity-701-length.parquet',
    ]);
    internal.executeQuery = jest.fn(async () => [
      // Rest length (0 speed) before active swimming must not create an early anchor
      ['2026-12-01T07:00:00.000Z', 15, 0, 0],
      // First active 25m length: 25s @ 1.0 m/s
      ['2026-12-01T07:00:15.000Z', 25, 1.0, 1],
      // Second active 25m length: 25s @ 1.0 m/s
      ['2026-12-01T07:00:40.000Z', 25, 1.0, 2],
    ]);

    const series = await service.getLengthSeriesAsDistance(701);

    expect(series).toEqual([
      { time: '2026-12-01T07:00:15.000Z', distance: '0' },
      { time: '2026-12-01T07:00:40.000Z', distance: '25' },
      { time: '2026-12-01T07:01:05.000Z', distance: '50' },
    ]);
  });

  it('inserts a resume anchor after pool-side rest and preserves monotonic timestamps', async () => {
    const { service } = createService();
    const internal = service as unknown as Record<string, unknown>;
    internal.getActivityParquetInfo = jest.fn(async () => ({
      parquetPath: 'activity/702/length.parquet',
    }));
    internal.ensureLocalParquetFiles = jest.fn(async () => [
      '/tmp/activity-702-length.parquet',
    ]);
    internal.executeQuery = jest.fn(async () => [
      // Warmup 2x25m @ 20s (07:00:00 -> 07:00:40)
      ['2026-12-01T07:00:00.000Z', 20, 25 / 20, 0],
      ['2026-12-01T07:00:20.000Z', 20, 25 / 20, 1],
      // 60s pool-side rest (dist = 0)
      ['2026-12-01T07:00:40.000Z', 60, 0, 2],
      // Main set 2x25m @ 16s starting at 07:01:40
      ['2026-12-01T07:01:40.000Z', 16, 25 / 16, 3],
      ['2026-12-01T07:01:56.000Z', 16, 25 / 16, 4],
    ]);

    const series = await service.getLengthSeriesAsDistance(702);

    expect(series).toEqual([
      { time: '2026-12-01T07:00:00.000Z', distance: '0' },
      { time: '2026-12-01T07:00:20.000Z', distance: '25' },
      { time: '2026-12-01T07:00:40.000Z', distance: '50' },
      // Resume anchor at 07:01:40 keeps distance=50 so rest time is isolated on a flat plateau
      { time: '2026-12-01T07:01:40.000Z', distance: '50' },
      { time: '2026-12-01T07:01:56.000Z', distance: '75' },
      { time: '2026-12-01T07:02:12.000Z', distance: '100' },
    ]);
  });

  it('produces exact uncontaminated main-set peaks end-to-end from DuckDB length rows across rest pauses and float drift', async () => {
    const buildDuckRows = (
      blocks: Array<
        | { kind: 'swim'; lengths: number; lengthSec: number }
        | { kind: 'rest'; seconds: number }
      >,
    ) => {
      let cursorMs = Date.parse('2026-12-01T07:00:00.000Z');
      let msgIdx = 0;
      const rows: Array<[string, number, number, number]> = [];
      for (const b of blocks) {
        if (b.kind === 'rest') {
          rows.push([new Date(cursorMs).toISOString(), b.seconds, 0, msgIdx++]);
          cursorMs += b.seconds * 1000;
          continue;
        }
        const avgSpeed = 25 / b.lengthSec;
        for (let i = 0; i < b.lengths; i++) {
          rows.push([
            new Date(cursorMs).toISOString(),
            b.lengthSec,
            avgSpeed,
            msgIdx++,
          ]);
          cursorMs += b.lengthSec * 1000;
        }
      }
      return rows;
    };

    const runEndToEnd = async (
      blocks: Array<
        | { kind: 'swim'; lengths: number; lengthSec: number }
        | { kind: 'rest'; seconds: number }
      >,
    ) => {
      const { service } = createService();
      const internal = service as unknown as Record<string, unknown>;
      internal.getActivityParquetInfo = jest.fn(async () => ({
        parquetPath: 'activity/703/length.parquet',
      }));
      internal.ensureLocalParquetFiles = jest.fn(async () => [
        '/tmp/activity-703-length.parquet',
      ]);
      internal.executeQuery = jest.fn(async () => buildDuckRows(blocks));
      const raw = await service.getLengthSeriesAsDistance(703);
      return normalizePeakPaceSeries(raw);
    };

    // 1. 100m warmup (4x25m @ 20s) + 60s rest + 400m main set (16x25m @ 16s = 256s)
    const shortRest = await runEndToEnd([
      { kind: 'swim', lengths: 4, lengthSec: 20 },
      { kind: 'rest', seconds: 60 },
      { kind: 'swim', lengths: 16, lengthSec: 16 },
    ]);
    expect(
      findBestTimeWindowForDistance(shortRest, 400, 180)?.value,
    ).toBeCloseTo(256, 6);
    expect(
      findBestDistanceWindowForTime(shortRest, 256, 180)?.value,
    ).toBeCloseTo(400, 6);

    // 2. 100m warmup + 200s rest (>180s) + 400m main set (16x25m @ 16s = 256s)
    const longRest = await runEndToEnd([
      { kind: 'swim', lengths: 4, lengthSec: 20 },
      { kind: 'rest', seconds: 200 },
      { kind: 'swim', lengths: 16, lengthSec: 16 },
    ]);
    expect(
      findBestTimeWindowForDistance(longRest, 400, 180)?.value,
    ).toBeCloseTo(256, 6);
    expect(
      findBestDistanceWindowForTime(longRest, 256, 180)?.value,
    ).toBeCloseTo(400, 6);

    // 3. 4x100m w/ 25s rest, non-exact float lengths (25/22) + 3rd rep sprint 60s
    const intervals = await runEndToEnd([
      { kind: 'swim', lengths: 4, lengthSec: 22 },
      { kind: 'rest', seconds: 25 },
      { kind: 'swim', lengths: 4, lengthSec: 22 },
      { kind: 'rest', seconds: 25 },
      { kind: 'swim', lengths: 4, lengthSec: 15 },
      { kind: 'rest', seconds: 25 },
      { kind: 'swim', lengths: 4, lengthSec: 22 },
    ]);
    expect(
      findBestTimeWindowForDistance(intervals, 100, 180)?.value,
    ).toBeCloseTo(60, 6);
    expect(
      findBestDistanceWindowForTime(intervals, 60, 180)?.value,
    ).toBeCloseTo(100, 6);
  });
});
