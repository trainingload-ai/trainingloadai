import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { STORAGE_PORT, type StoragePort } from '../storage/storage.port';
import { PrismaService } from 'src/prisma/prisma.service';
import type { DuckDBConnection, DuckDBInstance } from '@duckdb/node-api';
import * as os from 'os';
import * as path from 'path';
import { promises as fsp } from 'fs';
import * as crypto from 'crypto';
import { ActivityLengthType, ActivityRecordType } from 'trackswap';
import dayjs = require('dayjs');
import { $Enums, Activity } from '@prisma/client';
import { round } from 'lodash';
import { ConfigService } from '@nestjs/config';
import { SensorFileQueryService } from './sensor-file-query.service';
import { SeriesStatistics } from './series-statistics';
import {
  defaultDuckDBOptions,
  loadDuckDBModule,
} from '@/runtime/duckdb-runtime';
import { mapParquetReads } from './parquet-reads';
import type {
  TimelineTrackPoint,
  TimelineTrackResponse,
} from '@shared/activity-timeline';

export const PARQUET_CACHE_MAX_BYTES = 512 * 1024 * 1024;
export const PARQUET_CACHE_MAX_FILES = 256;

export type NonGpsStreamRecord = {
  elapsedSec: number;
  paused?: boolean;
  distanceMeters: number | null;
  powerWatts: number | null;
  heartRateBpm: number | null;
  speedMps: number | null;
  cadence: number | null;
};

export async function evictParquetCache(
  cacheDir: string,
  options: {
    maxBytes?: number;
    maxFiles?: number;
    protectedPath?: string;
    protectedPaths?: ReadonlySet<string> | readonly string[];
  } = {},
): Promise<{
  evictedCount: number;
  remainingBytes: number;
  skippedProtected: boolean;
}> {
  const maxBytes = Math.max(1, options.maxBytes ?? PARQUET_CACHE_MAX_BYTES);
  const maxFiles = Math.max(1, options.maxFiles ?? PARQUET_CACHE_MAX_FILES);
  const protectedSet = new Set<string>();
  if (options.protectedPath) protectedSet.add(options.protectedPath);
  if (options.protectedPaths) {
    for (const p of options.protectedPaths) {
      if (p) protectedSet.add(p);
    }
  }
  let entries: string[];
  try {
    entries = await fsp.readdir(cacheDir);
  } catch {
    return { evictedCount: 0, remainingBytes: 0, skippedProtected: false };
  }
  const files: Array<{ filePath: string; size: number; mtimeMs: number }> = [];
  let totalBytes = 0;
  for (const name of entries) {
    if (name.endsWith('.tmp')) continue;
    const filePath = path.join(cacheDir, name);
    try {
      const stat = await fsp.stat(filePath);
      if (!stat.isFile()) continue;
      totalBytes += stat.size;
      files.push({ filePath, size: stat.size, mtimeMs: stat.mtimeMs });
    } catch {
      // Ignore concurrent deletion (ENOENT)
    }
  }
  if (totalBytes <= maxBytes && files.length <= maxFiles) {
    return {
      evictedCount: 0,
      remainingBytes: totalBytes,
      skippedProtected: false,
    };
  }
  files.sort((a, b) => a.mtimeMs - b.mtimeMs);
  let remainingFiles = files.length;
  let evictedCount = 0;
  let skippedProtected = false;
  for (const entry of files) {
    if (totalBytes <= maxBytes && remainingFiles <= maxFiles) break;
    if (protectedSet.has(entry.filePath)) {
      skippedProtected = true;
      continue;
    }
    try {
      await fsp.unlink(entry.filePath);
      totalBytes = Math.max(0, totalBytes - entry.size);
      remainingFiles -= 1;
      evictedCount += 1;
    } catch {
      // Safely ignore ENOENT from concurrent eviction
    }
  }
  return { evictedCount, remainingBytes: totalBytes, skippedProtected };
}

export interface SensorRecord extends ActivityRecordType {
  activityId: number;
  activityHashId?: string;

  // 新增clength字段，用于存储步长
  clength?: number;
  // 保留原有的计算字段
  climb?: number;
  descend?: number;
  // 增强版本的计算字段
  enhancedClimb?: number;
  enhancedDescend?: number;
  grade?: number;
  // Grade Adjusted Pace (GAP)，坡度配速（单位：秒/米）
  gap?: number;
  aePace?: number;
  aePower?: number;
  /** 模型估算功率；与设备事实字段 power 永久分轨。 */
  calculatedPower?: number;
  vo2?: number;
}

export interface SensorLength extends ActivityLengthType {
  activityId: number;
}

export interface ActivityParquetInfo {
  activityId: number;
  parquetPath: string;
  pointCount: number;
}

export type ActivityMidpointTrackRecordResult =
  | {
      status: 'available';
      recordedAt: Date;
      latitude: number;
      longitude: number;
      trackStartAt: Date;
      trackEndAt: Date;
      deltaMs: number;
    }
  | {
      status: 'unavailable';
      reason:
        | 'MISSING_TRACK_TIME'
        | 'MISSING_MIDPOINT_LOCATION'
        | 'INVALID_MIDPOINT_LOCATION';
    };

/** DuckDB `getRows()` 返回的列数组。 */
type DuckDBResultRow = unknown[];
/** DESCRIBE / 查询结果可能是数组或带 column_name 的对象。 */
type DuckDBDescribeRow = DuckDBResultRow | { column_name?: unknown };

function duckField(row: unknown, key: string): unknown {
  if (row && typeof row === 'object' && key in row) {
    return (row as Record<string, unknown>)[key];
  }
  return undefined;
}
type DuckDBQueryParam = string | number | Date | null;
type DuckDBNormalizedRow = Record<string, unknown>;
type ParquetCell = string | number | Date | bigint | null;
type ParquetNormalizedRow = Record<string, ParquetCell>;

/**
 * 已上传、但尚未挂到 Activity 上的 Parquet 文件。
 *
 * 导入链路先生成这份 staging descriptor，随后再和 canonical primary、
 * Activity 摘要及 laps 一起在数据库事务中提交。上传后的对象使用唯一 key，
 * 因此提交前不会影响现有活动读取。
 */
export interface StagedActivityParquetFile extends ActivityParquetInfo {
  type: 'record' | 'length';
  fileSize: number;
  storageStrategy: $Enums.StorageStrategy;
  checksum: string;
}

type RetiredParquetFile = Pick<
  StagedActivityParquetFile,
  'activityId' | 'parquetPath'
>;

const PARQUET_GARBAGE_GRACE_MS = 60 * 60 * 1000;

export interface SensorDataQuery {
  activityIds?: number[];
  startTime?: Date;
  endTime?: Date;
  metrics?: string[];
  groupBy?: string;
  limit?: number;
}

type MetricPresence = {
  nonNullCount: number;
  positiveCount: number;
  positiveWith?: Record<string, number>;
};

export type PositiveSampleGroup = readonly [string, string, ...string[]];

export function hasPositiveSample(
  presence: Record<string, MetricPresence>,
  [metric, ...others]: PositiveSampleGroup,
): boolean {
  return (presence[metric]?.positiveWith?.[others.join(',')] ?? 0) > 0;
}

const PARQUET_READ_CONCURRENCY = 8;

@Injectable()
export class SensorDataService implements OnModuleDestroy {
  private duckDB: DuckDBInstance | undefined;
  private connection: DuckDBConnection | undefined;
  private duckDBInitialization: Promise<void> | undefined;
  private duckDBTimestampValue:
    | (typeof import('@duckdb/node-api'))['DuckDBTimestampValue']
    | undefined;
  private readonly logger = new Logger(SensorDataService.name);
  private readonly localParquetFilePromises = new Map<
    string,
    Promise<string>
  >();
  /** In-process reference counts for parquet-cache files currently in use. */
  private activeParquetCachePaths?: Map<string, number>;
  private parquetCacheEvictionDeferred = false;
  private parquetCacheMaxBytes = PARQUET_CACHE_MAX_BYTES;
  private parquetCacheMaxFiles = PARQUET_CACHE_MAX_FILES;

  constructor(
    @Inject(STORAGE_PORT) private storageService: StoragePort,
    private prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly sensorFiles: SensorFileQueryService,
  ) {}

  /**
   * 初始化 DuckDB
   */
  private async initializeDuckDB() {
    // DuckDB 只作为本进程内的查询引擎，实际数据仍落在 parquet 文件里。
    try {
      // Keep the native binding lazy so processes without Parquet work can start without it.
      const { DuckDBInstance, DuckDBTimestampValue } = await loadDuckDBModule();
      const instance = await DuckDBInstance.create(
        ':memory:',
        defaultDuckDBOptions(),
      );
      try {
        this.connection = await instance.connect();
      } catch (connectError) {
        instance.closeSync();
        throw connectError;
      }
      this.duckDB = instance;
      this.duckDBTimestampValue = DuckDBTimestampValue;
      this.logger.log('DuckDB 连接成功');
    } catch (error) {
      this.logger.error(
        `DuckDB 连接失败：${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    }
  }

  /**
   * ensure DuckDB init
   */
  private async ensureDuckDBInitialized() {
    if (this.connection) return;
    this.duckDBInitialization ??= this.initializeDuckDB().finally(() => {
      if (!this.connection) this.duckDBInitialization = undefined;
    });
    await this.duckDBInitialization;
    if (!this.connection || !this.duckDB) {
      throw new Error('DuckDB connection not initialized');
    }
  }

  /**
   * set sensor records to parquet file
   * @param activityEntity Activity
   * @param records SensorRecord[]
   * @returns ActivityParquetInfo
   */
  async storeSensorData(
    activityEntity: Activity,
    records: SensorRecord[],
  ): Promise<ActivityParquetInfo> {
    const staged = await this.stageSensorData(activityEntity, records);
    await this.persistStagedParquetFile(staged);
    return staged;
  }

  /** 上传 record Parquet，但不更新 ActivityParquetFile 指针。 */
  async stageSensorData(
    activityEntity: Activity,
    records: SensorRecord[],
  ): Promise<StagedActivityParquetFile> {
    // 传感器 record 统一转 parquet，再通过 StorageService 存储。数据库指针
    // 由调用方决定何时提交，以支持 canonical 数据集的两阶段切换。
    if (records.length === 0) {
      throw new Error('No records to store');
    }

    // 添加系统序列号和 hashId
    const parquetData = records.map((record) => ({
      ...record,
      activityId: activityEntity.id,
      hashId: activityEntity.hashId,
    }));
    const parquetBuffer = await this.convertRecordToParquet(parquetData);
    this.logger.log(
      `[storeSensorData] 读取到 records 长度： ${records.length}  ${activityEntity.id} (${activityEntity.hashId})，文件大小: ${parquetBuffer.length} bytes`,
    );

    // calculate file checksum
    const checksum = crypto
      .createHash('md5')
      .update(parquetBuffer)
      .digest('hex');

    // store to storage service - 使用 StorageService
    const parquetFile = {
      buffer: parquetBuffer,
      originalname: `activity_${activityEntity.id}_records.parquet`,
      mimetype: 'application/octet-stream',
      size: parquetBuffer.length,
    } as Express.Multer.File;
    // 上传文件到存储服务
    this.logger.log(
      `[storeSensorData] 开始上传活动文件 ${activityEntity.id} (${activityEntity.hashId})，file name: ${parquetFile.originalname}`,
    );
    const uploadResult = await this.storageService.uploadFile(parquetFile);
    const parquetPath = uploadResult.fileKey;
    // 数据库元数据必须与 StorageService 的 LOCAL 默认值一致。
    const storageStrategy =
      this.configService.get('STORAGE_STRATEGY') ||
      $Enums.StorageStrategy.LOCAL;
    this.logger.log(`[storeSensorData] 文件上传完毕, ${parquetPath}`);

    return {
      activityId: activityEntity.id,
      parquetPath,
      pointCount: records.length,
      type: 'record',
      fileSize: parquetBuffer.length,
      storageStrategy,
      checksum,
    };
  }

  /**
   * store sensor length data to parquet file
   */
  async storeSensorLength(
    activityEntity: Activity,
    lengths: SensorLength[],
  ): Promise<ActivityParquetInfo> {
    const staged = await this.stageSensorLength(activityEntity, lengths);
    await this.persistStagedParquetFile(staged);
    return staged;
  }

  /** 上传 length Parquet，但不更新 ActivityParquetFile 指针。 */
  async stageSensorLength(
    activityEntity: Activity,
    lengths: SensorLength[],
  ): Promise<StagedActivityParquetFile> {
    // 游泳 lengthMesg 单独落 parquet，避免和逐秒 record 混在同一 schema 里。
    if (lengths.length === 0) {
      throw new Error('No records to store');
    }
    this.logger.log(
      `[storeSensorLength] 开始处理长度数据：活动ID=${activityEntity.id} (${activityEntity.hashId})，记录数=${lengths.length}`,
    );

    // add activityId and hashId to sensor lengths
    const parquetData = lengths?.map((length) => ({
      activityId: activityEntity.id,
      hashId: activityEntity.hashId,
      ...length,
    }));
    const parquetBuffer = await this.convertLengthToParquet(parquetData);
    this.logger.log(
      `[storeSensorLength] 长度数据转换为 Parquet 完成：活动ID=${activityEntity.id} (${activityEntity.hashId})，文件大小=${parquetBuffer.length} 字节`,
    );

    // calculate file checksum
    const checksum = crypto
      .createHash('md5')
      .update(parquetBuffer)
      .digest('hex');

    // store to storage service - 使用 StorageService
    const parquetFile = {
      buffer: parquetBuffer,
      originalname: `activity_${activityEntity.id}_lengths.parquet`,
      mimetype: 'application/octet-stream',
      size: parquetBuffer.length,
    } as Express.Multer.File;
    // upload parquet file to storage service
    this.logger.log(
      `[storeSensorLength] 开始上传 Parquet 文件：活动ID=${activityEntity.id} (${activityEntity.hashId})，文件名=${parquetFile.originalname}`,
    );
    const uploadResult = await this.storageService.uploadFile(parquetFile);
    const parquetPath = uploadResult.fileKey;
    // 数据库元数据必须与 StorageService 的 LOCAL 默认值一致。
    const storageStrategy =
      this.configService.get('STORAGE_STRATEGY') ||
      $Enums.StorageStrategy.LOCAL;
    this.logger.log(`[storeSensorLength] Parquet 文件存储完成：${parquetPath}`);

    return {
      activityId: activityEntity.id,
      parquetPath,
      pointCount: lengths.length,
      type: 'length',
      fileSize: parquetBuffer.length,
      storageStrategy,
      checksum,
    };
  }

  private async persistStagedParquetFile(
    file: StagedActivityParquetFile,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const previous = (await this.sensorFiles.parquetFiles(tx).findUnique({
        where: {
          activityId_type: {
            activityId: file.activityId,
            type: file.type,
          },
        },
        select: { parquetPath: true },
      })) as { parquetPath: string } | null;
      await this.sensorFiles.parquetFiles(tx).upsert({
        where: {
          activityId_type: {
            activityId: file.activityId,
            type: file.type,
          },
        },
        update: {
          parquetPath: file.parquetPath,
          fileSize: file.fileSize,
          pointCount: file.pointCount,
          storageStrategy: file.storageStrategy,
          checksum: file.checksum,
        },
        create: {
          activityId: file.activityId,
          parquetPath: file.parquetPath,
          fileSize: file.fileSize,
          pointCount: file.pointCount,
          type: file.type,
          storageStrategy: file.storageStrategy,
          checksum: file.checksum,
        },
      });
      if (previous?.parquetPath && previous.parquetPath !== file.parquetPath) {
        await this.enqueueParquetGarbage(
          [
            {
              activityId: file.activityId,
              parquetPath: previous.parquetPath,
            },
          ],
          'manifest_replaced',
          PARQUET_GARBAGE_GRACE_MS,
          tx,
        );
      }
    });
  }

  async enqueueParquetGarbage(
    files: readonly RetiredParquetFile[],
    reason: string,
    delayMs = PARQUET_GARBAGE_GRACE_MS,
    client: Pick<PrismaService, 'storageObjectGarbage'> = this.prisma,
  ): Promise<void> {
    const availableAt = new Date(Date.now() + Math.max(0, delayMs));
    const unique = Array.from(
      new Map(
        files
          .filter((file) => String(file.parquetPath ?? '').trim())
          .map((file) => [file.parquetPath, file]),
      ).values(),
    );
    await Promise.all(
      unique.map((file) =>
        this.sensorFiles.garbage(client).upsert({
          where: {
            bucket_objectKey: {
              bucket: 'default',
              objectKey: file.parquetPath,
            },
          },
          create: {
            activityId: file.activityId,
            objectKey: file.parquetPath,
            bucket: 'default',
            reason,
            availableAt,
          },
          update: {
            activityId: file.activityId,
            reason,
            availableAt,
            lockedAt: null,
            lastError: null,
          },
        }),
      ),
    );
  }

  /**
   * 按时间维度聚合数据
   * 使用 DuckDB 直接从 Parquet 文件查询
   */
  async aggregateByTime(
    activityIds: number[],
    metric: string,
    timeGranularity: 'second' | 'minute' | 'hour' | 'day' | 'week' | 'month',
  ): Promise<any[]> {
    if (activityIds.length === 0) {
      return [];
    }

    try {
      const timeFormat = this.getTimeFormat(timeGranularity);
      const tsExpr = `try_cast(timestamp AS TIMESTAMP)`;
      const column = this.quoteIdentifier(this.mapMetricToColumn(metric));

      // 从数据库获取存储键，并确保本地可读路径
      const infos = await this.getActivitiesParquetInfo(activityIds, 'record');
      if (infos.length === 0) return [];
      return await this.withLocalParquetFiles(
        infos.map((i) => i.parquetPath),
        async (localPaths) => {
          const parquetFiles = localPaths.map(
            (p) => `'${p.replace(/'/g, "''")}'`,
          );
          const sql = `
        SELECT 
          strftime(${tsExpr}, '${timeFormat}') as time_period,
          AVG(${column}) as avg_value,
          SUM(${column}) as sum_value,
          MAX(${column}) as max_value,
          MIN(${column}) as min_value,
          COUNT(*) as point_count
        FROM read_parquet([${parquetFiles.join(', ')}], union_by_name=true)
        WHERE ${column} IS NOT NULL AND ${tsExpr} IS NOT NULL
        GROUP BY time_period
        ORDER BY time_period
      `;

          const rows = await this.executeQuery(sql, []);
          const columns = [
            'time_period',
            'avg_value',
            'sum_value',
            'max_value',
            'min_value',
            'point_count',
          ];
          return this.normalizeRows(rows, columns);
        },
      );
    } catch (error) {
      this.logger.error(
        `[aggregateByTime] 按时间聚合失败：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return [];
    }
  }

  /**
   * 按距离维度聚合数据
   * 使用 DuckDB 直接从 Parquet 文件查询
   */
  async aggregateByDistance(
    activityIds: number[],
    metric: string,
    distanceBins: number[],
  ): Promise<any[]> {
    if (
      activityIds.length === 0 ||
      distanceBins?.some((bin) => !Number.isFinite(bin))
    ) {
      return [];
    }

    try {
      // 从数据库获取存储键，并确保本地可读路径
      const infos = await this.getActivitiesParquetInfo(activityIds, 'record');
      if (infos.length === 0) return [];
      return await this.withLocalParquetFiles(
        infos.map((i) => i.parquetPath),
        async (localPaths) => {
          const parquetFiles = localPaths.map(
            (p) => `'${p.replace(/'/g, "''")}'`,
          );

          const column = this.quoteIdentifier(this.mapMetricToColumn(metric));
          let sql: string;
          if (distanceBins && distanceBins.length > 0) {
            const binConditions = distanceBins
              .map((bin, index) => {
                const nextBin = distanceBins[index + 1];
                if (nextBin) {
                  return `WHEN distance >= ${bin} AND distance < ${nextBin} THEN '${bin}-${nextBin}'`;
                } else {
                  return `WHEN distance >= ${bin} THEN '${bin}+'`;
                }
              })
              .join(' ');
            sql = `
          SELECT 
            CASE ${binConditions} END as distance_bin,
            AVG(${column}) as avg_value,
            MAX(${column}) as max_value,
            MIN(${column}) as min_value,
            COUNT(*) as point_count
          FROM read_parquet([${parquetFiles.join(', ')}], union_by_name=true)
          WHERE ${column} IS NOT NULL AND distance IS NOT NULL
          GROUP BY distance_bin
          ORDER BY distance_bin
        `;
          } else {
            // 默认按 100 米分箱（可调），distance 单位为米
            const bucket = 100;
            sql = `
          SELECT 
            CAST(FLOOR(distance / ${bucket}) * ${bucket} AS INTEGER) AS distance_bin,
            AVG(${column}) as avg_value,
            MAX(${column}) as max_value,
            MIN(${column}) as min_value,
            COUNT(*) as point_count
          FROM read_parquet([${parquetFiles.join(', ')}], union_by_name=true)
          WHERE ${column} IS NOT NULL AND distance IS NOT NULL
          GROUP BY distance_bin
          ORDER BY distance_bin
        `;
          }

          const rows = await this.executeQuery(sql, []);
          const columns = [
            'distance_bin',
            'avg_value',
            'max_value',
            'min_value',
            'point_count',
          ];
          return this.normalizeRows(rows, columns);
        },
      );
    } catch (error) {
      this.logger.error(
        `按距离聚合数据失败: ${error instanceof Error ? error.message : String(error)}`,
      );
      return [];
    }
  }

  /**
   * 删除活动的传感器数据
   */
  async deleteSensorData(activityId: number): Promise<void> {
    const found = await this.prisma.$transaction(async (tx) => {
      const parquetFiles = (await this.sensorFiles.parquetFiles(tx).findMany({
        where: { activityId },
        select: { activityId: true, parquetPath: true },
      })) as Array<{ activityId: number; parquetPath: string }>;
      await this.enqueueParquetGarbage(
        parquetFiles,
        'activity_sensor_data_deleted',
        PARQUET_GARBAGE_GRACE_MS,
        tx,
      );
      await this.sensorFiles
        .parquetFiles(tx)
        .deleteMany({ where: { activityId } });
      return parquetFiles.length > 0;
    });
    if (!found) {
      await this.enqueueParquetGarbage(
        [{ activityId, parquetPath: this.getParquetKey(activityId) }],
        'legacy_inferred_path',
      );
    }
  }

  /**
   * 获取活动的 Parquet 文件信息
   */
  async getActivityParquetInfo(
    activityId: number,
    type: 'record' | 'length' = 'record',
  ): Promise<ActivityParquetInfo | null> {
    // 直接读取数据库记录
    const parquetInfo = (await this.sensorFiles.parquetFiles().findFirst({
      where: { activityId, type },
      select: { parquetPath: true, pointCount: true },
    })) as { parquetPath: string; pointCount: number } | null;
    if (!parquetInfo) return null;

    return {
      activityId,
      parquetPath: parquetInfo.parquetPath,
      pointCount: parquetInfo.pointCount,
    };
  }

  /**
   * 批量获取多个活动的 Parquet 文件信息
   */
  async getActivitiesParquetInfo(
    activityIds: number[],
    type: 'record' | 'length' = 'record',
  ): Promise<ActivityParquetInfo[]> {
    if (activityIds.length === 0) {
      return [];
    }

    const parquetFiles = (await this.sensorFiles.parquetFiles().findMany({
      where: {
        activityId: { in: [...new Set(activityIds)] },
        type,
      },
      select: {
        activityId: true,
        parquetPath: true,
        pointCount: true,
      },
    })) as Array<{
      activityId: number;
      parquetPath: string;
      pointCount: number;
    }>;
    const filesByActivityId = new Map(
      parquetFiles.map((file) => [file.activityId, file]),
    );

    return activityIds.flatMap((activityId) => {
      const file = filesByActivityId.get(activityId);
      return file
        ? [
            {
              activityId,
              parquetPath: file.parquetPath,
              pointCount: file.pointCount,
            },
          ]
        : [];
    });
  }

  /**
   * 读取真实时间轴中点附近的一条 GPS 记录。
   * 只查询 timestamp/positionLat/positionLong，不把完整轨迹载入 Node.js。
   */
  async getActivityMidpointTrackRecord(
    activityId: number,
  ): Promise<ActivityMidpointTrackRecordResult> {
    await this.ensureDuckDBInitialized();
    const info = await this.getActivityParquetInfo(activityId, 'record');
    if (!info) return { status: 'unavailable', reason: 'MISSING_TRACK_TIME' };

    try {
      return await this.withLocalParquetFiles(
        [info.parquetPath],
        async ([localPath]) => {
          if (!localPath)
            return { status: 'unavailable', reason: 'MISSING_TRACK_TIME' };
          const parquetPath = `'${localPath.replace(/'/g, "''")}'`;
          const boundsRows = await this.executeQuery(`
        SELECT
          epoch_ms(MIN(try_cast(timestamp AS TIMESTAMP))) AS start_ms,
          epoch_ms(MAX(try_cast(timestamp AS TIMESTAMP))) AS end_ms
        FROM read_parquet(${parquetPath}, union_by_name=true)
        WHERE try_cast(timestamp AS TIMESTAMP) IS NOT NULL
      `);
          const startMs = Number(boundsRows[0]?.[0]);
          const endMs = Number(boundsRows[0]?.[1]);
          if (
            !Number.isFinite(startMs) ||
            !Number.isFinite(endMs) ||
            endMs <= startMs
          ) {
            return { status: 'unavailable', reason: 'MISSING_TRACK_TIME' };
          }

          const midpointMs = startMs + (endMs - startMs) / 2;
          const roundedMidpointMs = Math.round(midpointMs);
          const pointRows = await this.executeQuery(`
          SELECT
            epoch_ms(try_cast(timestamp AS TIMESTAMP)) AS recorded_ms,
            try_cast(positionLat AS DOUBLE) AS latitude,
            try_cast(positionLong AS DOUBLE) AS longitude
          FROM read_parquet(${parquetPath}, union_by_name=true)
          WHERE try_cast(timestamp AS TIMESTAMP) IS NOT NULL
            AND try_cast(positionLat AS DOUBLE) IS NOT NULL
            AND try_cast(positionLong AS DOUBLE) IS NOT NULL
          ORDER BY
            ABS(epoch_ms(try_cast(timestamp AS TIMESTAMP)) - ${roundedMidpointMs}) ASC,
            try_cast(timestamp AS TIMESTAMP) ASC
          LIMIT 1
        `);
          if (!pointRows.length) {
            return {
              status: 'unavailable',
              reason: 'MISSING_MIDPOINT_LOCATION',
            };
          }

          const recordedMs = Number(pointRows[0]?.[0]);
          const latitude = Number(pointRows[0]?.[1]);
          const longitude = Number(pointRows[0]?.[2]);
          if (
            !Number.isFinite(recordedMs) ||
            !Number.isFinite(latitude) ||
            !Number.isFinite(longitude) ||
            latitude < -90 ||
            latitude > 90 ||
            longitude < -180 ||
            longitude > 180
          ) {
            return {
              status: 'unavailable',
              reason: 'INVALID_MIDPOINT_LOCATION',
            };
          }

          const deltaMs = Math.abs(recordedMs - midpointMs);
          const maxDeltaMs = Math.min(5 * 60_000, (endMs - startMs) * 0.1);
          if (deltaMs > maxDeltaMs) {
            return {
              status: 'unavailable',
              reason: 'MISSING_MIDPOINT_LOCATION',
            };
          }

          return {
            status: 'available',
            recordedAt: new Date(recordedMs),
            latitude,
            longitude,
            trackStartAt: new Date(startMs),
            trackEndAt: new Date(endMs),
            deltaMs,
          };
        },
      );
    } catch {
      this.logger.warn(
        `[activity-midpoint] activity=${activityId} code=MIDPOINT_QUERY_FAILED`,
      );
      return { status: 'unavailable', reason: 'MISSING_TRACK_TIME' };
    }
  }

  async getActivityTimelineTrack(
    activityId: number,
  ): Promise<TimelineTrackResponse> {
    const info = await this.getActivityParquetInfo(activityId, 'record');
    if (!info) return { status: 'unavailable', reason: 'NO_TRACK' };
    return this.withLocalParquetFiles(
      [info.parquetPath],
      async ([localPath]) => {
        const columns = await this.getParquetColumns(localPath);
        if (
          !['timestamp', 'positionLat', 'positionLong'].every((column) =>
            columns.has(column),
          )
        ) {
          return { status: 'unavailable', reason: 'NO_TRACK' };
        }
        const file = localPath.replace(/'/g, "''");
        const lap = columns.has('lapIndex')
          ? 'COALESCE(try_cast(lapIndex AS BIGINT), 0)'
          : '0';
        // Detect missing fixes before sampling. The endpoint budget includes every
        // segment endpoint, so a long activity keeps both its beginning and end.
        const rows = await this.executeQuery(`
      WITH raw AS (
        SELECT epoch_ms(try_cast(timestamp AS TIMESTAMP)) AS t,
          try_cast(positionLong AS DOUBLE) AS lon,
          try_cast(positionLat AS DOUBLE) AS lat, ${lap} AS lap
        FROM read_parquet('${file}', union_by_name=true)
      ), unique_times AS (
        SELECT *, COALESCE(isfinite(lon) AND isfinite(lat)
          AND lon BETWEEN -180 AND 180 AND lat BETWEEN -90 AND 90, false) AS valid
        FROM raw WHERE t IS NOT NULL
        QUALIFY ROW_NUMBER() OVER (PARTITION BY t ORDER BY
          valid DESC, lon, lat, lap) = 1
      ), boundaries AS (
        SELECT *, CASE WHEN NOT COALESCE(LAG(valid) OVER w, false)
          OR t - LAG(t) OVER w > 30000
          OR lap IS DISTINCT FROM LAG(lap) OVER w THEN 1 ELSE 0 END AS starts
        FROM unique_times WINDOW w AS (ORDER BY t)
      ), grouped AS (
        SELECT *, SUM(starts) OVER (ORDER BY t) AS segment FROM boundaries
      ), numbered AS (
        SELECT *, ROW_NUMBER() OVER (PARTITION BY segment ORDER BY t) AS rn,
          COUNT(*) OVER (PARTITION BY segment) AS n
        FROM grouped WHERE valid
      ), stats AS (
        SELECT COUNT(*) AS total, COALESCE(SUM(LEAST(n, 2)) FILTER (WHERE rn = 1), 0) AS endpoints
        FROM numbered
      )
      SELECT segment, t, lon, lat FROM numbered CROSS JOIN stats
      WHERE endpoints <= 6000 AND (rn = 1 OR rn = n OR
        (endpoints < 6000 AND rn > 1 AND rn < n AND
          (rn - 1) % GREATEST(1, CEIL(total / GREATEST(1, 6000 - endpoints))) = 0))
      UNION ALL
      SELECT -1, 0, 0, 0 FROM stats WHERE endpoints > 6000
      ORDER BY 1, 2
    `);
        if (rows[0] && Number(rows[0][0]) === -1) {
          return { status: 'unavailable', reason: 'TOO_FRAGMENTED' };
        }
        const segments: TimelineTrackPoint[][] = [];
        let previousSegment: number | null = null;
        for (const row of rows) {
          const segment = Number(row[0]);
          if (segment !== previousSegment) segments.push([]);
          segments[segments.length - 1].push([
            Number(row[1]),
            Number(row[2]),
            Number(row[3]),
          ]);
          previousSegment = segment;
        }
        return segments.length
          ? { status: 'available', segments }
          : { status: 'unavailable', reason: 'NO_TRACK' };
      },
    );
  }

  /**
   * 检查活动的传感器数据是否存在
   */
  async hasSensorData(activityId: number): Promise<boolean> {
    const record = (await this.sensorFiles.parquetFiles().findFirst({
      where: { activityId, type: 'record' },
    })) as { parquetPath: string } | null;
    if (!record?.parquetPath) return false;
    try {
      await this.storageService.getFileWithKey(record.parquetPath);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 从 Parquet 文件中提取坐标数据用于地图图层
   * @param activityIds 活动ID列表
   * @param samplingPercentage 采样百分比 (1-100)
   * @returns 包含编码后 polyline 的地图数据
   */
  async getActivitiesLocationData(
    activityIds: number[],
    samplingPercentage: number = 100,
  ): Promise<
    {
      hashId: string;
      polyline: string;
    }[]
  > {
    // 多活动地图图层直接从 parquet 读取 GPS 点，按采样率生成压缩 polyline。
    if (activityIds.length === 0) {
      return [];
    }

    await this.ensureDuckDBInitialized();

    // 获取活动的 Parquet 文件信息
    this.logger.log(`获取 ${activityIds.length} 个活动的 Parquet 文件信息`);
    const infos = await this.getActivitiesParquetInfo(activityIds, 'record');
    this.logger.log(`获取到 ${infos.length} 个活动的 Parquet 文件信息`);
    if (infos.length === 0) {
      return [];
    }

    // 计算采样间隔
    const samplingInterval = Math.max(1, Math.floor(100 / samplingPercentage));

    try {
      const rows = await this.withLocalParquetFiles(
        infos.map((i) => i.parquetPath),
        async (localPaths) => {
          const parquetFiles = localPaths.map(
            (p) => `'${p.replace(/'/g, "''")}'`,
          );
          // 查询坐标数据，按活动分组并进行采样
          const sql = `
        WITH sampled_data AS (
          SELECT 
            activityId,
            hashId,
            CAST(COALESCE(lapIndex, 0) AS BIGINT) AS routeSegmentIndex,
            positionLat,
            positionLong,
            distance,
            ROW_NUMBER() OVER (
              PARTITION BY activityId, CAST(COALESCE(lapIndex, 0) AS BIGINT)
              ORDER BY timestamp
            ) as row_num,
            COUNT(*) OVER (
              PARTITION BY activityId, CAST(COALESCE(lapIndex, 0) AS BIGINT)
            ) as segment_count
          FROM read_parquet([${parquetFiles.join(', ')}], union_by_name=true)
          WHERE positionLat IS NOT NULL AND positionLong IS NOT NULL
        )
        SELECT 
          activityId,
          hashId,
          routeSegmentIndex,
          positionLat,
          positionLong,
          distance,
        FROM sampled_data
        ${samplingInterval != 1 ? `WHERE row_num = 1 OR row_num = segment_count OR row_num % ${samplingInterval} = 1` : ''}
        ORDER BY activityId, routeSegmentIndex, row_num
      `;
          return this.executeQuery(sql);
        },
      );
      // this.logger.debug({
      //   msg: 'getActivitiesLocationData rows count',
      //   count: rows.length,
      // });
      // 按活动分组处理坐标数据
      const activityGroups = new Map<
        string,
        { hashId: string; coordinates: Array<[number, number]> }
      >();
      for (const row of rows) {
        const hashId = String(row[1]);
        const routeSegmentIndex = Number(row[2]);
        const positionLat = Number(row[3]);
        const positionLong = Number(row[4]);
        const groupKey = `${hashId}:${Number.isFinite(routeSegmentIndex) ? routeSegmentIndex : 0}`;

        if (!activityGroups.has(groupKey)) {
          activityGroups.set(groupKey, { hashId, coordinates: [] });
        }

        // polyline 编码需要 [positionLat, positionLong] 格式
        activityGroups
          .get(groupKey)!
          .coordinates.push([positionLat, positionLong]);
      }
      // 使用 @mapbox/polyline 编码坐标数据
      const polyline = await import('@mapbox/polyline');
      const maps = Array.from(activityGroups.values())
        .filter((group) => group.coordinates.length > 1)
        .map((group) => ({
          hashId: group.hashId,
          polyline: polyline.encode(group.coordinates),
        }));

      return maps;
    } catch (error) {
      this.logger.error(
        `[getActivitiesLocationData] 获取活动轨迹失败：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return [];
    }
  }

  /**
   * 根据活动 ID 获取 lengths 数据
   */
  async getSensorLengthByActivityId(activityId: number): Promise<Array<{
    timestamp: string;
    index: number | null;
    event: string | null;
    totalElapsedTime: number | null;
    totalStrokes: number | null;
    avgSpeed: number | null;
    swimStroke: string | null;
    avgSwimmingCadence: number | null;
    strokeCount: number | null;
    messageIndex: number | null;
    startTime: string | null;
  }> | null> {
    const info = await this.getActivityParquetInfo(activityId, 'length');
    if (!info) {
      this.logger.debug(
        `[getSensorLengthByActivityId] No length Parquet metadata found for activity ${activityId}`,
      );
      return null;
    }
    try {
      // 确保本地文件存在
      const rows = await this.withLocalParquetFiles(
        [info.parquetPath],
        async ([localPath]) => {
          const sql = `
        SELECT 
          COALESCE(strftime('%Y-%m-%d %H:%M:%S', try_cast(timestamp AS TIMESTAMP)), '') AS timestamp,
          index,
          event,
          totalElapsedTime,
          totalStrokes,
          avgSpeed,
          swimStroke,
          avgSwimmingCadence,
          messageIndex,
          strokeCount,
          COALESCE(strftime('%Y-%m-%d %H:%M:%S', try_cast(startTime AS TIMESTAMP)), '') AS startTime,
        FROM read_parquet('${localPath.replace(/'/g, "''")}', union_by_name=true)
        ORDER BY messageIndex, startTime
      `;
          return this.executeQuery(sql);
        },
      );
      const columns = [
        'timestamp',
        'index',
        'event',
        'totalElapsedTime',
        'totalStrokes',
        'avgSpeed',
        'swimStroke',
        'avgSwimmingCadence',
        'messageIndex',
        'strokeCount',
        'startTime',
      ];
      const normalized = this.normalizeRows(rows, columns) as Array<{
        timestamp: string;
        index: number | null;
        event: string | null;
        totalElapsedTime: number | null;
        totalStrokes: number | null;
        avgSpeed: number | null;
        swimStroke: string | null;
        avgSwimmingCadence: number | null;
        strokeCount: number | null;
        startTime: string | null;
        messageIndex: number | null;
      }>;
      return normalized;
    } catch (error) {
      this.logger.error(
        `[getSensorLengthByActivityId] 获取长度序列失败：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return [];
    }
  }

  /**
   * 返回游泳 lengthMesg 生成的按长度累积的时间/距离序列
   * 每行包含结束时间 time（ISO 字符串）与累计 distance（字符串，单位米）
   */
  async getLengthSeriesAsDistance(
    activityId: number,
  ): Promise<Array<{ time: string; distance: string }>> {
    // 游泳图表没有连续 GPS 距离时，用每段 length 的时间/速度累积出距离轴。
    const info = await this.getActivityParquetInfo(activityId, 'length');
    if (!info) {
      this.logger.debug(
        `[getLengthSeriesAsDistance] No length Parquet metadata found for activity ${activityId}`,
      );
      return [];
    }
    try {
      const rows = await this.withLocalParquetFiles(
        [info.parquetPath],
        async ([localPath]) => {
          const sql = `
        SELECT 
          try_cast(startTime AS TIMESTAMP) AS startTime,
          totalElapsedTime,
          avgSpeed,
          messageIndex
        FROM read_parquet('${localPath.replace(/'/g, "''")}', union_by_name=true)
        WHERE startTime IS NOT NULL AND totalElapsedTime IS NOT NULL
        ORDER BY messageIndex, startTime
      `;
          return this.executeQuery(sql);
        },
      );
      // 将每个 length 的结束时间与累计距离计算出来
      let cumulativeDistance = 0;
      let prevEndMs: number | null = null;
      const result: Array<{ time: string; distance: string }> = [];
      for (const r of rows || []) {
        const startTimeStr = r?.[0] ?? duckField(r, 'startTime');
        const elapsedS = r?.[1] ?? duckField(r, 'totalElapsedTime');
        const avgSpeed = r?.[2] ?? duckField(r, 'avgSpeed');
        if (startTimeStr == null || elapsedS == null) continue;
        const startMs = new Date(String(startTimeStr)).getTime();
        const elapsedNum = Number(elapsedS);
        if (!isFinite(startMs) || !isFinite(elapsedNum) || elapsedNum <= 0) {
          continue;
        }
        const dist =
          avgSpeed != null && isFinite(Number(avgSpeed))
            ? Number(avgSpeed) * elapsedNum
            : 0;
        if (dist <= 0) continue;

        const endMs = startMs + elapsedNum * 1000;
        // Skip non-monotonic overlapping records that would break chronological order.
        if (prevEndMs !== null && endMs <= prevEndMs) {
          continue;
        }

        // Insert a start/resume anchor before the first valid length and after any
        // pool-side rest or pause (startMs > prevEndMs) so the resumed length's
        // distance is preserved and rest time is not folded into the resumed lap.
        if (
          result.length === 0 ||
          (prevEndMs !== null && startMs > prevEndMs)
        ) {
          result.push({
            time: new Date(startMs).toISOString(),
            distance: String(cumulativeDistance),
          });
        }

        cumulativeDistance += dist;
        result.push({
          time: new Date(endMs).toISOString(),
          distance: String(cumulativeDistance),
        });
        prevEndMs = endMs;
      }
      return result;
    } catch (error) {
      this.logger.error(
        `[getLengthSeriesAsDistance] 生成距离序列失败：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return [];
    }
  }

  /**
   * 返回单活动的原始记录序列（多指标）
   * 结果每行包含 time、distance 以及各 metric 的列
   */
  /** Bounded unrounded samples for deterministic assessments. Missing rows are retained. */
  async getFitnessRecordSeries(
    activityId: number,
    maxSamples = 100_000,
  ): Promise<
    Array<{
      epochSeconds: number;
      heartRate: number | null;
      power: number | null;
    }>
  > {
    const info = await this.getActivityParquetInfo(activityId, 'record');
    if (!info) return [];
    const rows = await this.withLocalParquetFiles(
      [info.parquetPath],
      async ([localPath]) => {
        const columns = await this.getParquetColumns(localPath);
        const expr = (metric: string) => {
          const col = this.mapMetricToColumn(metric);
          return columns.has(col)
            ? `try_cast(${this.quoteIdentifier(col)} AS DOUBLE)`
            : 'NULL';
        };
        return this
          .executeQuery(`SELECT epoch_ms(try_cast(timestamp AS TIMESTAMP))/1000.0 AS epochSeconds,
      ${expr('heartRate')} AS heartRate, ${expr('power')} AS power
      FROM read_parquet('${localPath.replace(/'/g, "''")}') ORDER BY timestamp LIMIT ${Math.min(100_000, Math.max(1, Math.floor(maxSamples))) + 1}`);
      },
    );
    if (rows.length > maxSamples) throw new Error('FITNESS_RESOURCE_LIMIT');
    return this.normalizeRows(rows, ['epochSeconds', 'heartRate', 'power']).map(
      (r) => ({
        epochSeconds: Number(r.epochSeconds),
        heartRate: r.heartRate == null ? null : Number(r.heartRate),
        power: r.power == null ? null : Number(r.power),
      }),
    );
  }

  /**
   * Reads non-GPS physiological stream columns through the shared DuckDB
   * singleton and bounded local parquet-cache (never selects GPS coordinates).
   */
  async getNonGpsStreamRecords(
    activityId: number,
    maxRows = 86_400,
  ): Promise<NonGpsStreamRecord[] | null> {
    const info = await this.getActivityParquetInfo(activityId, 'record');
    if (!info?.parquetPath || info.pointCount <= 0) {
      return null;
    }
    const rows = await this.withLocalParquetFiles(
      [info.parquetPath],
      async ([localPath]) => {
        const available = await this.getParquetColumns(localPath);
        if (!available.has('timestamp')) {
          return [];
        }

        const escaped = localPath.replace(/'/g, "''");
        const numCol = (name: string) =>
          available.has(name) ? `try_cast("${name}" AS DOUBLE)` : 'NULL';
        const speedExpr = available.has('enhancedSpeed')
          ? available.has('speed')
            ? 'COALESCE(try_cast("enhancedSpeed" AS DOUBLE), try_cast("speed" AS DOUBLE))'
            : 'try_cast("enhancedSpeed" AS DOUBLE)'
          : numCol('speed');
        const pausedExpr = available.has('paused')
          ? 'try_cast("paused" AS BOOLEAN)'
          : available.has('isPaused')
            ? 'try_cast("isPaused" AS BOOLEAN)'
            : available.has('timerRunning')
              ? 'NOT try_cast("timerRunning" AS BOOLEAN)'
              : 'NULL';
        const safeLimit = Math.max(1, Math.min(86_400, Math.floor(maxRows)));

        return this.executeQuery(`
      SELECT
        epoch_ms(try_cast("timestamp" AS TIMESTAMP)) / 1000.0 AS epochSec,
        ${numCol('distance')} AS distanceMeters,
        ${numCol('power')} AS powerWatts,
        ${numCol('heartRate')} AS heartRateBpm,
        ${speedExpr} AS speedMps,
        ${numCol('cadence')} AS cadence,
        ${pausedExpr} AS paused
      FROM read_parquet('${escaped}')
      WHERE try_cast("timestamp" AS TIMESTAMP) IS NOT NULL
      ORDER BY try_cast("timestamp" AS TIMESTAMP) ASC
      LIMIT ${safeLimit}
    `);
      },
    );
    if (!rows.length) return [];

    let baseEpoch: number | null = null;
    const samples: NonGpsStreamRecord[] = [];
    const toNum = (v: unknown) => {
      if (v === null || v === undefined) return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };
    for (const row of rows) {
      const epoch = row[0] == null ? null : Number(row[0]);
      if (epoch === null || !Number.isFinite(epoch)) continue;
      if (baseEpoch === null) baseEpoch = epoch;
      samples.push({
        elapsedSec: Math.max(0, epoch - baseEpoch),
        paused: typeof row[6] === 'boolean' ? row[6] : undefined,
        distanceMeters: toNum(row[1]),
        powerWatts: toNum(row[2]),
        heartRateBpm: toNum(row[3]),
        speedMps: toNum(row[4]),
        cadence: toNum(row[5]),
      });
    }
    return samples;
  }

  getRecordSeriesMulti(
    activityId: number,
    metrics: string[],
    timezone?: string | null,
    maxRows?: number,
  ) {
    return this.readRecordSeries(activityId, metrics, timezone, { maxRows });
  }

  /** The summary and display values must come from the same immutable file. */
  async getRecordSeriesWithStats(
    activityId: number,
    metric: string,
    timezone?: string | null,
  ) {
    const stats = new SeriesStatistics();
    const rows = await this.readRecordSeries(activityId, [metric], timezone, {
      stats,
    });
    return { rows, stats };
  }

  private async readRecordSeries(
    activityId: number,
    metrics: string[],
    timezone: string | null | undefined,
    { maxRows, stats }: { maxRows?: number; stats?: SeriesStatistics },
  ): Promise<
    Array<{ time: string; distance: string } & Record<string, number>>
  > {
    if (
      maxRows !== undefined &&
      (!Number.isSafeInteger(maxRows) || maxRows < 1 || maxRows > 120001)
    ) {
      throw new Error('Invalid sensor series row limit');
    }
    const info = await this.getActivityParquetInfo(activityId, 'record');
    if (!info) {
      this.logger.debug(
        `[getRecordSeriesMulti] No record Parquet metadata found for activity ${activityId}`,
      );
      return [];
    }

    const queryMetrics = metrics.filter(
      (m) => m !== 'time' && m !== 'distance',
    );
    const rows = await this.withLocalParquetFiles(
      [info.parquetPath],
      async ([localPath]) => {
        const availableColumns = await this.getParquetColumns(localPath);

        // An absent column would otherwise yield one all-null row per sample.
        if (
          queryMetrics.length > 0 &&
          queryMetrics.length === metrics.length &&
          !queryMetrics.some((metric) =>
            availableColumns.has(this.mapMetricToColumn(metric)),
          )
        )
          return null;

        let sql = this.buildRecordSeriesSQL(
          localPath,
          queryMetrics,
          timezone,
          availableColumns,
        );
        if (maxRows !== undefined) {
          sql = `${sql.trim().replace(/;$/, '')} LIMIT ${maxRows}`;
        }

        return this.executeQuery(sql, []);
      },
    );
    if (!rows) return [];
    const columns = ['time', 'distance', ...queryMetrics];
    return rows.map((row) => {
      const record = this.normalizeRow(row, columns);
      const out = {
        time: record.time,
        distance: record.distance,
      } as { time: string; distance: string } & Record<string, number>;
      for (const metric of metrics) {
        const raw = record[metric];
        const value = raw == null ? undefined : Number(raw);
        // Accumulate unrounded source values before formatting the chart rows.
        if (stats && raw !== '') stats.add(value);
        out[metric] =
          value == null || Number.isNaN(value)
            ? undefined
            : Number(value.toFixed(2));
      }
      return out;
    });
  }

  /**
   * Check non-null and positive sample counts for multiple metrics in a single
   * Parquet scan so clients do not fan out one full-series query per metric.
   */
  async getRecordMetricPresence(
    activityId: number,
    metrics: string[],
    positiveGroups: readonly PositiveSampleGroup[] = [],
  ): Promise<Record<string, MetricPresence>> {
    const uniqueMetrics = Array.from(
      new Set(metrics.map((m) => m.trim()).filter(Boolean)),
    );
    const result: Record<string, MetricPresence> = {};
    for (const metric of uniqueMetrics) {
      result[metric] = { nonNullCount: 0, positiveCount: 0 };
    }
    if (uniqueMetrics.length === 0) return result;

    const info = await this.getActivityParquetInfo(activityId, 'record');
    if (!info) return result;

    return this.withLocalParquetFiles(
      [info.parquetPath],
      async ([localPath]) => {
        const availableColumns = await this.getParquetColumns(localPath);

        const colToMetrics = new Map<string, string[]>();
        for (const metric of uniqueMetrics) {
          const col = this.mapMetricToColumn(metric);
          if (!availableColumns.has(col)) continue;
          const list = colToMetrics.get(col) ?? [];
          list.push(metric);
          colToMetrics.set(col, list);
        }
        if (colToMetrics.size === 0) return result;

        const presentCols = [...colToMetrics.keys()];
        const selectParts: string[] = [];
        const outputCols: string[] = [];
        presentCols.forEach((col, index) => {
          const quoted = this.quoteIdentifier(col);
          const nonNullAlias = `nn_${index}`;
          const positiveAlias = `pos_${index}`;
          selectParts.push(
            `COUNT(${quoted}) AS ${nonNullAlias}`,
            `COUNT(CASE WHEN try_cast(${quoted} AS DOUBLE) > 0 THEN 1 END) AS ${positiveAlias}`,
          );
          outputCols.push(nonNullAlias, positiveAlias);
        });

        // A derived value needs every input on the same sample, even when
        // each pair of inputs overlaps on a different row.
        const groups = positiveGroups.filter((group) =>
          group.every(
            (key) =>
              uniqueMetrics.includes(key) &&
              colToMetrics.has(this.mapMetricToColumn(key)),
          ),
        );
        groups.forEach((group, index) => {
          const condition = group
            .map(
              (key) =>
                `try_cast(${this.quoteIdentifier(this.mapMetricToColumn(key))} AS DOUBLE) > 0`,
            )
            .join(' AND ');
          const alias = `group_${index}`;
          selectParts.push(`COUNT(*) FILTER (WHERE ${condition}) AS ${alias}`);
          outputCols.push(alias);
        });

        const sql = `
      SELECT
        ${selectParts.join(',\n        ')}
      FROM read_parquet('${localPath.replace(/'/g, "''")}', union_by_name=true)
    `;
        const rows = await this.executeQuery(sql, []);
        const [row] = this.normalizeRows(rows, outputCols);
        if (!row) return result;

        presentCols.forEach((col, index) => {
          const nonNullCount = Number(row[`nn_${index}`] ?? 0);
          const positiveCount = Number(row[`pos_${index}`] ?? 0);
          const counts = {
            nonNullCount: Number.isFinite(nonNullCount) ? nonNullCount : 0,
            positiveCount: Number.isFinite(positiveCount) ? positiveCount : 0,
          };
          for (const metric of colToMetrics.get(col) ?? []) {
            result[metric] = counts;
          }
        });
        groups.forEach(([key, ...others], index) => {
          const matched = (result[key].positiveWith ??= {});
          matched[others.join(',')] = Number(row[`group_${index}`] ?? 0);
        });
        return result;
      },
    );
  }

  /**
   * 构建记录序列查询 SQL
   */
  private buildRecordSeriesSQL(
    localPath: string,
    metrics: string[],
    timezone?: string | null,
    availableColumns?: ReadonlySet<string>,
  ): string {
    const tsExpr = 'try_cast("timestamp" AS TIMESTAMP)';
    const mapped = metrics.map((m) => this.mapMetricToColumn(m));

    // this.logger.debug(
    //   `[buildRecordSeriesSQL] 指标映射: ${JSON.stringify(
    //     metrics.map((m, i) => ({ original: m, mapped: mapped[i] })),
    //   )}`,
    // );

    // Parquet timestamps are UTC facts. Return explicit UTC even when callers
    // supply a display timezone; formatting local time must happen at the UI boundary.
    const timeExpr = `COALESCE(strftime(${tsExpr}, '%Y-%m-%dT%H:%M:%S.%gZ'), '')`;

    const metricExpressions = mapped.map((col, idx) => {
      const safeColumn = this.quoteIdentifier(col);
      const safeAlias = this.quoteIdentifier(metrics[idx]);
      return !availableColumns || availableColumns.has(col)
        ? `${safeColumn} AS ${safeAlias}`
        : `NULL AS ${safeAlias}`;
    });
    const selectParts = [
      `${timeExpr} AS time`,
      !availableColumns || availableColumns.has('distance')
        ? `COALESCE(CAST(distance AS VARCHAR), '') AS distance`
        : `'' AS distance`,
      ...metricExpressions,
    ];

    const whereParts = mapped
      .filter((col) => availableColumns?.has(col) ?? true)
      .map((col) => `${this.quoteIdentifier(col)} IS NOT NULL`);
    const whereClause =
      whereParts.length > 0 ? `WHERE ${whereParts.join(' OR ')}` : '';

    return `
      SELECT 
        ${selectParts.join(',\n        ')}
      FROM read_parquet('${localPath.replace(/'/g, "''")}', union_by_name=true)
      ${whereClause}
      ORDER BY ${tsExpr}
    `;
  }

  private quoteIdentifier(value: string): string {
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(value)) {
      throw new Error(`Unsupported sensor metric: ${value}`);
    }
    return `"${value}"`;
  }

  private async getParquetColumns(localPath: string): Promise<Set<string>> {
    const escapedPath = localPath.replace(/'/g, "''");
    const rows = await this.executeQuery(
      `DESCRIBE SELECT * FROM read_parquet('${escapedPath}', union_by_name=true)`,
    );
    return new Set(
      (rows ?? [])
        .map((row: DuckDBDescribeRow) =>
          Array.isArray(row) ? row[0] : row.column_name,
        )
        .filter((value: unknown): value is string => typeof value === 'string'),
    );
  }

  /**
   * 按时间粒度聚合（多指标）
   */
  async aggregateByTimeMulti(
    activityIds: number[],
    metrics: string[],
    timeGranularity: 'second' | 'minute' | 'hour' | 'day' | 'week' | 'month',
    agg: 'avg' | 'sum' | 'max' | 'min' | 'count' = 'avg',
  ): Promise<Array<{ time_period: string } & Record<string, number>>> {
    try {
      if (activityIds.length === 0 || metrics.length === 0) return [];
      if (!['avg', 'sum', 'max', 'min', 'count'].includes(agg)) return [];
      const timeFormat = this.getTimeFormat(timeGranularity);
      const aggFn = agg.toUpperCase();
      const selectMetrics = metrics
        .map((metric) => {
          const column = this.quoteIdentifier(this.mapMetricToColumn(metric));
          return `${aggFn}(${column}) AS ${this.quoteIdentifier(metric)}`;
        })
        .join(',\n          ');
      const infos = await this.getActivitiesParquetInfo(activityIds, 'record');
      if (infos.length === 0) return [];
      const rows = await this.withLocalParquetFiles(
        infos.map((info) => info.parquetPath),
        async (localPaths) => {
          const parquetFiles = localPaths
            .map((localPath) => `'${localPath.replace(/'/g, "''")}'`)
            .join(', ');

          const sql = `
      SELECT 
        strftime('${timeFormat}', try_cast(timestamp AS TIMESTAMP)) AS time_period,
        ${selectMetrics}
      FROM read_parquet([${parquetFiles}], union_by_name=true)
      WHERE try_cast(timestamp AS TIMESTAMP) IS NOT NULL
      GROUP BY time_period
      ORDER BY time_period
    `;
          return this.executeQuery(sql, []);
        },
      );
      const columns = ['time_period', ...metrics];
      const normalized = this.normalizeRows(rows, columns) as Array<
        { time_period: string } & Record<string, number>
      >;
      // 保留两位小数
      const rounded = normalized.map((r) => {
        const out = { time_period: r.time_period } as {
          time_period: string;
        } & Record<string, number | undefined>;
        for (const m of metrics) {
          const v = r[m];
          out[m] =
            v == null || Number.isNaN(Number(v))
              ? undefined
              : Number(Number(v).toFixed(2));
        }
        return out as { time_period: string } & Record<string, number>;
      });
      return rounded;
    } catch (error) {
      this.logger.error(
        `[aggregateByTimeMulti] 多指标按时间聚合失败：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return [];
    }
  }

  /**
   * 统计单活动序列的 min/max/avg（SQL 下推）
   */
  async getRecordSeriesStats(
    activityId: number,
    metric: string,
  ): Promise<{
    minValue?: number;
    maxValue?: number;
    avgValue?: number;
    sumValue?: number;
  }> {
    try {
      const info = await this.getActivityParquetInfo(activityId, 'record');
      if (!info) return {};
      const rows = await this.withLocalParquetFiles(
        [info.parquetPath],
        async ([localPath]) => {
          const column = this.quoteIdentifier(this.mapMetricToColumn(metric));
          const sql = `
      SELECT MIN(${column}),
             MAX(${column}),
             AVG(${column}),
             SUM(${column})
      FROM read_parquet('${localPath.replace(/'/g, "''")}', union_by_name=true)
      WHERE ${column} IS NOT NULL
    `;
          return this.executeQuery(sql, []);
        },
      );
      const r = rows?.[0] || [];
      const result = {
        minValue: r?.[0] != null ? Number(r?.[0]) : undefined,
        maxValue: r?.[1] != null ? Number(r?.[1]) : undefined,
        avgValue: r?.[2] != null ? Number(r?.[2]) : undefined,
        sumValue: r?.[3] != null ? Number(r?.[3]) : undefined,
      };
      // this.logger.debug({
      //   msg: '[SensorDataService] series stats for metric',
      //   metric,
      //   result,
      // });
      return result;
    } catch (error) {
      this.logger.error(
        `[getRecordSeriesStats] 获取序列统计失败：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return {};
    }
  }

  /**
   * Get average Left/Right Balance for an activity.
   * Handles filtering logic based on sport type (e.g., cycling ignores coasting).
   */
  async getAvgLeftRightBalance(
    activityId: number,
    sportType?: string,
  ): Promise<number | null> {
    // 骑行左右平衡按有功率且有踏频的片段计算，避免滑行段稀释均值。
    try {
      const info = await this.getActivityParquetInfo(activityId, 'record');
      if (!info) return null;
      const column = 'leftRightBalance';
      let whereClause = `${column} IS NOT NULL`;

      // Apply GoldenCheetah-style filtering for Cycling
      if (sportType === 'CYCLING') {
        // power > 0 AND cadence > 0
        whereClause += ` AND power > 0 AND cadence > 0`;
      }

      const rows = await this.withLocalParquetFiles(
        [info.parquetPath],
        async ([localPath]) => {
          const sql = `
        SELECT AVG(${column})
        FROM read_parquet('${localPath.replace(/'/g, "''")}', union_by_name=true)
        WHERE ${whereClause}
      `;
          return this.executeQuery(sql, []);
        },
      );
      const avg =
        rows?.[0]?.['avg(' + column + ')'] ??
        rows?.[0]?.['AVG(' + column + ')'] ??
        Object.values(rows?.[0] || {})[0];

      return avg != null ? Number(Number(avg).toFixed(2)) : null;
    } catch (error) {
      this.logger.error(
        `[getAvgLeftRightBalance] 计算左右平衡均值失败：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }

  private resolveLocalParquetCachePath(key: string, cacheDir: string): string {
    const keyHash = crypto.createHash('sha256').update(key).digest('hex');
    const safeName = path
      .basename(key)
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(-160);
    return path.join(cacheDir, `${keyHash}-${safeName}`);
  }

  private getActiveParquetCachePathsMap(): Map<string, number> {
    this.activeParquetCachePaths ??= new Map<string, number>();
    return this.activeParquetCachePaths;
  }

  private acquireParquetCachePaths(paths: readonly string[]): void {
    const active = this.getActiveParquetCachePathsMap();
    for (const filePath of paths) {
      active.set(filePath, (active.get(filePath) ?? 0) + 1);
    }
  }

  private releaseParquetCachePaths(paths: readonly string[]): void {
    const active = this.getActiveParquetCachePathsMap();
    for (const filePath of paths) {
      const current = active.get(filePath) ?? 0;
      if (current <= 1) {
        active.delete(filePath);
      } else {
        active.set(filePath, current - 1);
      }
    }
  }

  private getProtectedParquetCachePaths(
    extraPaths: readonly string[] = [],
  ): ReadonlySet<string> {
    const protectedSet = new Set<string>(
      this.getActiveParquetCachePathsMap().keys(),
    );
    for (const p of extraPaths) {
      if (p) protectedSet.add(p);
    }
    return protectedSet;
  }

  /**
   * Acquires in-process leases on all local parquet-cache paths for `keys`
   * before downloading or querying, preventing LRU eviction from deleting any
   * file in use by this call or concurrent readers.
   */
  async withLocalParquetFiles<T>(
    keys: string[],
    work: (localPaths: string[]) => Promise<T>,
    cacheDir = path.join(os.tmpdir(), 'parquet-cache'),
  ): Promise<T> {
    await fsp.mkdir(cacheDir, { recursive: true });
    const uniqueKeys = [...new Set(keys)];
    const leasedPaths = uniqueKeys.map((key) =>
      this.resolveLocalParquetCachePath(key, cacheDir),
    );
    this.acquireParquetCachePaths(leasedPaths);
    try {
      const localPaths = await this.ensureLocalParquetFiles(keys, cacheDir);
      return await work(localPaths);
    } finally {
      this.releaseParquetCachePaths(leasedPaths);
      if (this.parquetCacheEvictionDeferred) {
        const result = await evictParquetCache(cacheDir, {
          maxBytes: this.parquetCacheMaxBytes,
          maxFiles: this.parquetCacheMaxFiles,
          protectedPaths: this.getProtectedParquetCachePaths(),
        }).catch(() => ({
          evictedCount: 0,
          remainingBytes: 0,
          skippedProtected: false,
        }));
        if (!result.skippedProtected) {
          this.parquetCacheEvictionDeferred = false;
        }
      }
    }
  }

  /**
   * 确保将存储中的 parquet 文件拉取到本地临时目录，返回本地路径
   */
  private async ensureLocalParquetFiles(
    keys: string[],
    cacheDir = path.join(os.tmpdir(), 'parquet-cache'),
  ): Promise<string[]> {
    // DuckDB 读取本地路径；远端/本地存储统一先拉到系统临时 parquet-cache。
    await fsp.mkdir(cacheDir, { recursive: true });

    const uniqueKeys = [...new Set(keys)];
    const batchProtectedPaths = uniqueKeys.map((key) =>
      this.resolveLocalParquetCachePath(key, cacheDir),
    );
    const paths = await mapParquetReads(
      uniqueKeys,
      PARQUET_READ_CONCURRENCY,
      async (key) => {
        const dedupeKey = `${cacheDir}\0${key}`;
        let pending = this.localParquetFilePromises.get(dedupeKey);
        if (!pending) {
          pending = this.ensureLocalParquetFile(
            key,
            cacheDir,
            batchProtectedPaths,
          ).finally(() => this.localParquetFilePromises.delete(dedupeKey));
          this.localParquetFilePromises.set(dedupeKey, pending);
        }
        return pending;
      },
    );
    if (uniqueKeys.length === keys.length) return paths;
    const byKey = new Map(uniqueKeys.map((key, index) => [key, paths[index]]));
    return keys.map((key) => byKey.get(key)!);
  }

  private async ensureLocalParquetFile(
    key: string,
    cacheDir: string,
    batchProtectedPaths: readonly string[] = [],
  ): Promise<string> {
    const cachePath = this.resolveLocalParquetCachePath(key, cacheDir);

    if (await this.isValidParquetFile(cachePath)) {
      const now = new Date();
      try {
        await fsp.utimes(cachePath, now, now);
        return cachePath;
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
          return cachePath;
        }
        // Cache file was removed concurrently between validation and utimes;
        // treat as cache miss and re-download from storage.
      }
    }

    const buffer = await this.storageService.getFileWithKey(key);
    const bufferSize = Buffer.isBuffer(buffer) ? buffer.length : 0;
    if (!this.isValidParquetBuffer(buffer)) {
      throw new Error(
        `Downloaded object is not a valid Parquet file: ${key} (${bufferSize} bytes)`,
      );
    }

    // 不直接写最终路径：writeFile 会先截断文件，并发查询可能在
    // 写入完成前读到 0 字节或半个 Parquet。rename 使缓存只有“无”和
    // “完整文件”两种对外可见状态，也能覆盖历史损坏缓存。
    const stagingPath = `${cachePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
    try {
      await fsp.writeFile(stagingPath, buffer, { flag: 'wx' });
      await fsp.rename(stagingPath, cachePath);
    } finally {
      await fsp.unlink(stagingPath).catch(() => undefined);
    }

    const eviction = await evictParquetCache(cacheDir, {
      maxBytes: this.parquetCacheMaxBytes,
      maxFiles: this.parquetCacheMaxFiles,
      protectedPaths: this.getProtectedParquetCachePaths([
        cachePath,
        ...batchProtectedPaths,
      ]),
    });
    if (eviction.skippedProtected) {
      this.parquetCacheEvictionDeferred = true;
    }
    return cachePath;
  }

  private async isValidParquetFile(filePath: string): Promise<boolean> {
    let file: Awaited<ReturnType<typeof fsp.open>> | undefined;
    try {
      const stat = await fsp.stat(filePath);
      if (!stat.isFile() || stat.size < 12) return false;

      file = await fsp.open(filePath, 'r');
      const header = Buffer.allocUnsafe(4);
      const footer = Buffer.allocUnsafe(4);
      await file.read(header, 0, 4, 0);
      await file.read(footer, 0, 4, stat.size - 4);
      return this.hasValidParquetMagic(header, footer);
    } catch {
      return false;
    } finally {
      await file?.close().catch(() => undefined);
    }
  }

  private isValidParquetBuffer(buffer: Buffer | undefined): buffer is Buffer {
    if (!buffer || buffer.length < 12) return false;
    return this.hasValidParquetMagic(
      buffer.subarray(0, 4),
      buffer.subarray(buffer.length - 4),
    );
  }

  private hasValidParquetMagic(header: Buffer, footer: Buffer): boolean {
    return (
      header.equals(Buffer.from('PAR1')) &&
      (footer.equals(Buffer.from('PAR1')) || footer.equals(Buffer.from('PARE')))
    );
  }

  /**
   * 获取Parquet文件路径
   */
  private getParquetKey(activityId: number): string {
    const date = new Date();
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    return `records/${year}/${month}/activity_${activityId}.parquet`;
  }

  // 处理浮点数精度问题的辅助方法
  private normalizeFloat(value: unknown): number | null {
    if (value == null) return null;
    const numValue = Number(value);
    if (isNaN(numValue)) return null;
    // 保留6位小数精度，避免浮点数精度问题
    return round(numValue, 6);
  }

  /**
   * convert sensor records to Parquet format
   * @param data SensorRecord[]
   * @returns Buffer
   */
  private async convertRecordToParquet(data: SensorRecord[]): Promise<Buffer> {
    await this.ensureDuckDBInitialized();
    // Stream raw SensorRecord batches directly into DuckDB DataChunks via
    // appendParquetRows (which normalizes each 2048-row chunk on the fly) so
    // we never materialize a second 120k x 103-field array on the V8 heap.
    const conn = await this.duckDB.connect();
    const tableName = `tmp_records_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
    const tmpPath = path.join(os.tmpdir(), `${tableName}.parquet`);

    // create temp table with RecordMesgType fields
    const createSql = `
      CREATE TEMP TABLE ${tableName}(
        -- 系统字段
        activityId INTEGER,
        hashId VARCHAR(50),
        -- RecordMesgType 核心字段
        timestamp TIMESTAMP,
        positionLat DOUBLE,
        positionLong DOUBLE,
        altitude DOUBLE,
        enhancedAltitude DOUBLE,
        heartRate DOUBLE,
        cadence DOUBLE,
        distance DOUBLE,
        speed DOUBLE,
        enhancedSpeed DOUBLE,
        power DOUBLE,
        calculatedPower DOUBLE,
        compressedSpeedDistance DOUBLE,
        
        -- 环境和传感器数据
        grade DOUBLE,
        resistance DOUBLE,
        timeFromCourse DOUBLE,
        cycleLength DOUBLE,
        temperature DOUBLE,
        speed1s DOUBLE,
        cycles DOUBLE,
        totalCycles DOUBLE,
        compressedAccumulatedPower DOUBLE,
        accumulatedPower DOUBLE,
        leftRightBalance DOUBLE,
        gpsAccuracy DOUBLE,
        verticalSpeed DOUBLE,
        calories DOUBLE,
        
        -- 跑步动态
        verticalOscillation DOUBLE,
        stanceTimePercent DOUBLE,
        stanceTime DOUBLE,
        
        
        -- 功率相关
        
        leftTorqueEffectiveness DOUBLE,
        rightTorqueEffectiveness DOUBLE,
        leftPedalSmoothness DOUBLE,
        rightPedalSmoothness DOUBLE,
        combinedPedalSmoothness DOUBLE,
        leftPco DOUBLE,
        rightPco DOUBLE,
        leftPowerPhase DOUBLE,
        leftPowerPhasePeak DOUBLE,
        rightPowerPhase DOUBLE,
        rightPowerPhasePeak DOUBLE,
        
        -- 高级传感器
        cadence256 DOUBLE,
        fractionalCadence DOUBLE,
        totalHemoglobinConc DOUBLE,
        totalHemoglobinConcMin DOUBLE,
        totalHemoglobinConcMax DOUBLE,
        saturatedHemoglobinPercent DOUBLE,
        saturatedHemoglobinPercentMin DOUBLE,
        saturatedHemoglobinPercentMax DOUBLE,
        respirationRate DOUBLE,
        enhancedRespirationRate DOUBLE,
        
        -- 设备和环境
        deviceIndex DOUBLE,
        batterySoc DOUBLE,
        motorPower DOUBLE,
        cycleLength16 DOUBLE,
        absolutePressure DOUBLE,
        coreTemperature DOUBLE,
        
        -- 活动类型和状态
        sportType VARCHAR(50),
        strokeType VARCHAR(50),
        zone DOUBLE,
        ballSpeed DOUBLE,
        time128 DOUBLE,
        
        -- 电动自行车
        ebikeTravelRange DOUBLE,
        ebikeBatteryLevel DOUBLE,
        ebikeAssistMode DOUBLE,
        ebikeAssistLevelPercent DOUBLE,
        
        -- 潜水相关
        depth DOUBLE,
        nextStopDepth DOUBLE,
        nextStopTime DOUBLE,
        timeToSurface DOUBLE,
        ndlTime DOUBLE,
        cnsLoad DOUBLE,
        n2Load DOUBLE,
        airTimeRemaining DOUBLE,
        pressureSac DOUBLE,
        volumeSac DOUBLE,
        rmv DOUBLE,
        ascentRate DOUBLE,
        po2 DOUBLE,
        
        -- 高级指标
        grit DOUBLE,
        flow DOUBLE,
        currentStress DOUBLE,
        verticalRatio DOUBLE,
        stanceTimeBalance DOUBLE,
        stepLength DOUBLE,
        
        -- 计算字段（保持向后兼容）
        climb DOUBLE,
        descend DOUBLE,
        enhancedClimb DOUBLE,
        enhancedDescend DOUBLE,
        
        -- 兼容字段 ActivityRecordType
        index DOUBLE,
        lapIndex DOUBLE,
        hdop DOUBLE,
        vdop DOUBLE,
        pdop DOUBLE,
        turn DOUBLE,
        description VARCHAR(255),

        -- 配速与坡度配速
        pace DOUBLE,
        gap DOUBLE,
        aePace DOUBLE,
        aePower DOUBLE,
        -- 生理指标
        vo2 DOUBLE,
      );
    `;

    await conn.run(createSql);

    try {
      await this.appendParquetRows(
        conn,
        tableName,
        data as unknown as ParquetNormalizedRow[],
      );

      // export Parquet（ZSTD 压缩）
      const copySql = `COPY ${tableName} TO '${tmpPath}' (FORMAT PARQUET, COMPRESSION ZSTD)`;
      await conn.run(copySql);

      // read file content
      const buffer = await fsp.readFile(tmpPath);
      await fsp.unlink(tmpPath).catch(() => void 0);
      await conn.run(`DROP TABLE ${tableName}`);

      return buffer;
    } catch (error) {
      this.logger.error(
        `[convertRecordToParquet] 转换失败：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      // read file content failed, clean up temporary file and table
      await fsp.unlink(tmpPath).catch(() => void 0);
      await conn.run(`DROP TABLE IF EXISTS ${tableName}`).catch(() => void 0);
      throw error;
    } finally {
      // release prepared statement resource
      // disconnect independent connection
      try {
        conn.disconnectSync?.();
      } catch {}
    }
  }
  /**
   * convert SensorLengths to Parquet format
   * @param data  SensorLength[]
   * @returns  Buffer  Parquet file content
   */
  private async convertLengthToParquet(data: SensorLength[]): Promise<Buffer> {
    await this.ensureDuckDBInitialized();
    // Stream raw SensorLength rows directly in 2048-row chunks via appendParquetRows.
    const conn = await this.duckDB.connect();
    const tableName = `tmp_lengths_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
    const tmpPath = path.join(os.tmpdir(), `${tableName}.parquet`);

    // create temp table with schema matching RecordMesgType
    const createSql = `
      CREATE TEMP TABLE ${tableName}(
        -- 系统字段
        activityId INTEGER,
        hashId VARCHAR(50),
        -- RecordMesgType 核心字段
        timestamp TIMESTAMP,
        index INTEGER,
        messageIndex INTEGER,
        event VARCHAR(50),
        eventType VARCHAR(50),
        startTime TIMESTAMP,
        totalElapsedTime DOUBLE,
        totalTimerTime DOUBLE,
        totalStrokes DOUBLE,
        avgSpeed DOUBLE,
        swimStroke VARCHAR(50),
        avgSwimmingCadence DOUBLE,
        eventGroup VARCHAR(50),
        totalCalories DOUBLE,
        lengthType VARCHAR(50),
        playerScore DOUBLE,
        opponentScore DOUBLE,
        strokeCount DOUBLE,
        zoneCount DOUBLE,
        enhancedAvgRespirationRate DOUBLE,
        enHancedMaxRespirationRate DOUBLE,
        avgRespirationRate DOUBLE,
        maxRespirationRate DOUBLE,
      );
    `;

    await conn.run(createSql);

    try {
      await this.appendParquetRows(
        conn,
        tableName,
        data as unknown as ParquetNormalizedRow[],
      );

      // 导出为 Parquet（ZSTD 压缩）
      const copySql = `COPY ${tableName} TO '${tmpPath}' (FORMAT PARQUET, COMPRESSION ZSTD)`;
      await conn.run(copySql);

      // 读取文件并清理
      const buffer = await fsp.readFile(tmpPath);
      await fsp.unlink(tmpPath).catch(() => void 0);
      await conn.run(`DROP TABLE ${tableName}`);

      return buffer;
    } catch (error) {
      this.logger.error(
        `[convertLengthToParquet] 转换失败：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      // 清理临时文件和表
      await fsp.unlink(tmpPath).catch(() => void 0);
      await conn.run(`DROP TABLE IF EXISTS ${tableName}`).catch(() => void 0);
      throw error;
    } finally {
      // 释放 prepared statement 资源
      // 断开独立连接
      try {
        conn.disconnectSync?.();
      } catch {}
    }
  }

  /** Append bounded vectors, avoiding one asynchronous SQL execution per sensor point. */
  private async appendParquetRows(
    conn: DuckDBConnection,
    tableName: string,
    rows: ParquetNormalizedRow[],
  ): Promise<void> {
    const { DuckDBDataChunk, DuckDBTypeId } = await loadDuckDBModule();
    // Read the actual table schema so records and swim lengths share the same
    // writer without a second, manually ordered list of 103/25 bindings.
    const schemaResult = await conn.run(`DESCRIBE ${tableName}`);
    let schema: DuckDBResultRow[];
    try {
      schema = await schemaResult.getRows();
    } finally {
      this.releaseDuckDBResult(schemaResult);
    }
    const fields = schema.map((column) => String(column[0]));
    const appender = await conn.createAppender(tableName);
    const types = fields.map((_field, index) => appender.columnType(index));
    let closed = false;
    try {
      for (let offset = 0; offset < rows.length; offset += 2048) {
        const batch = rows.slice(offset, offset + 2048);
        const chunk = DuckDBDataChunk.create(types, batch.length);
        for (let column = 0; column < fields.length; column++) {
          const field = fields[column];
          const type = types[column].typeId;
          chunk.setColumnValues(
            column,
            batch.map((row) => {
              const value = row[field];
              if (value == null) return null;
              if (type === DuckDBTypeId.TIMESTAMP)
                return this.parquetTimestamp(value);
              if (type === DuckDBTypeId.VARCHAR) return String(value);
              if (type === DuckDBTypeId.INTEGER) {
                const number = Number(value);
                return Number.isFinite(number) ? Math.trunc(number) : null;
              }
              if (type === DuckDBTypeId.DOUBLE)
                return this.normalizeFloat(value);
              throw new Error('PARQUET_COLUMN_TYPE_UNSUPPORTED');
            }),
          );
        }
        appender.appendDataChunk(chunk);
        // Large files must yield to API requests and worker lease heartbeats.
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
      appender.closeSync();
      closed = true;
    } finally {
      if (!closed) {
        try {
          appender.closeSync();
        } catch {
          /* Preserve the original write error. */
        }
      }
    }
  }

  private parquetTimestamp(timestamp: unknown) {
    if (timestamp == null) return null;
    let timestampMs: number;
    if (typeof timestamp === 'bigint') timestampMs = Number(timestamp);
    else if (timestamp instanceof Date) timestampMs = timestamp.getTime();
    else if (typeof timestamp === 'number') timestampMs = timestamp;
    else if (typeof timestamp === 'string')
      timestampMs = dayjs(timestamp).valueOf();
    else timestampMs = dayjs(String(timestamp)).valueOf();
    const micros = BigInt(timestampMs * 1000);
    if (!this.duckDBTimestampValue) {
      throw new Error('DuckDB timestamp binding is not initialized');
    }
    return new this.duckDBTimestampValue(micros);
  }

  /**
   * get time format string for timestamp
   */
  private getTimeFormat(granularity: string): string {
    switch (granularity) {
      case 'second':
        return '%Y-%m-%d %H:%M:%S';
      case 'minute':
        return '%Y-%m-%d %H:%M';
      case 'hour':
        return '%Y-%m-%d %H';
      case 'day':
        return '%Y-%m-%d';
      case 'week':
        return '%Y-W%W';
      case 'month':
        return '%Y-%m';
      default:
        return '%Y-%m-%d';
    }
  }

  /**
   * execute query using DuckDB
   */
  private async executeQuery(
    sql: string,
    params: DuckDBQueryParam[] = [],
  ): Promise<DuckDBResultRow[]> {
    try {
      await this.ensureDuckDBInitialized();
      if (!this.connection) {
        throw new Error('DuckDB connection not initialized');
      }

      // 如果有参数，使用 prepared statement
      if (params && params.length > 0) {
        const prepared = await this.connection.prepare(sql);
        try {
          // 绑定参数
          for (let i = 0; i < params.length; i++) {
            const param = params[i];
            if (typeof param === 'string') {
              prepared.bindVarchar(i + 1, param);
            } else if (typeof param === 'number') {
              if (Number.isInteger(param)) {
                prepared.bindInteger(i + 1, param);
              } else {
                prepared.bindDouble(i + 1, param);
              }
            } else if (param instanceof Date) {
              prepared.bindVarchar(i + 1, param.toISOString());
            } else if (param === null) {
              prepared.bindNull(i + 1);
            } else {
              prepared.bindVarchar(i + 1, String(param));
            }
          }

          const result = await prepared.run();
          try {
            return await result.getRows();
          } finally {
            this.releaseDuckDBResult(result);
          }
        } finally {
          // 释放 prepared 资源，避免句柄泄漏
          try {
            prepared.destroySync();
          } catch {}
        }
      } else {
        // 没有参数，直接执行
        const result = await this.connection.run(sql);
        try {
          return await result.getRows();
        } finally {
          this.releaseDuckDBResult(result);
        }
      }
    } catch (error) {
      this.logger.error(
        `[executeQuery] 执行查询失败：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      throw error;
    }
  }

  private releaseDuckDBResult(result: unknown): void {
    if (!result || typeof result !== 'object') return;
    const disposable = result as {
      closeSync?: () => void;
      destroySync?: () => void;
    };
    try {
      if (typeof disposable.closeSync === 'function') {
        disposable.closeSync();
      } else if (typeof disposable.destroySync === 'function') {
        disposable.destroySync();
      }
    } catch {
      // Never mask query errors or fail on double-close during result cleanup.
    }
  }

  /**
   * normalize rows returned by DuckDB
   */
  private normalizeRows(
    rows: DuckDBResultRow[],
    columns: string[],
  ): DuckDBNormalizedRow[] {
    return (rows || []).map((row) => this.normalizeRow(row, columns));
  }

  private normalizeRow(
    row: DuckDBResultRow,
    columns: string[],
  ): DuckDBNormalizedRow {
    if (!Array.isArray(row)) return row;
    const result: DuckDBNormalizedRow = {};
    for (let i = 0; i < columns.length; i++) {
      const value = row[i];
      result[columns[i]] = typeof value === 'bigint' ? Number(value) : value;
    }
    return result;
  }

  /**
   * map client metric name (camelCase) to Parquet column name (snake_case)
   */
  private mapMetricToColumn(metric: string): string {
    if (!metric) return metric;
    const normalized = metric.replace(/[_\s]/g, '').toLowerCase();
    switch (normalized) {
      // 心率相关
      case 'heartrate':
        return 'heartRate';

      // 海拔相关
      case 'elevation':
      case 'ele':
        return 'altitude';
      case 'enhancedelevation':
      case 'enhancedele':
      case 'enhancedaltitude':
        return 'enhancedAltitude';

      // 位置相关
      case 'positionlat':
      case 'lat':
      case 'latitude':
        return 'positionLat';
      case 'positionlong':
      case 'lng':
      case 'lon':
      case 'longitude':
        return 'positionLong';

      // 速度相关
      case 'enhancedspeed':
        return 'enhancedSpeed';
      case 'speed1s':
        return 'speed1s';

      case 'grade':
        return 'grade';
      case 'gap':
        return `gap`;

      case 'aepace':
        return 'aePace';
      case 'aepower':
        return 'aePower';

      // 计算字段
      case 'climb':
        return 'climb';
      case 'descend':
        return 'descend';
      case 'enhancedclimb':
        return 'enhancedClimb';
      case 'enhanceddescend':
        return 'enhancedDescend';

      // 功率相关
      case 'accumulatedpower':
        return 'accumulatedPower';
      case 'compressedaccumulatedpower':
        return 'compressedAccumulatedPower';
      case 'motorpower':
        return 'motorPower';
      case 'calculatedpower':
        return 'calculatedPower';

      // 踏频相关
      case 'cadence256':
        return 'cadence256';
      case 'fractionalcadence':
        return 'fractionalCadence';

      // 平衡相关
      case 'leftrightbalance':
        return 'leftRightBalance';
      case 'stancetimebalance':
        return 'stanceTimeBalance';

      // GPS相关
      case 'gpsaccuracy':
        return 'gpsAccuracy';
      case 'verticalspeed':
        return 'verticalSpeed';

      // 跑步动态
      case 'verticaloscillation':
        return 'verticalOscillation';
      case 'stancetimepercent':
        return 'stanceTimePercent';
      case 'stancetime':
        return 'stanceTime';
      case 'verticalratio':
        return 'verticalRatio';
      case 'steplength':
        return 'stepLength';

      // 踏板相关
      case 'lefttorqueeffectiveness':
        return 'leftTorqueEffectiveness';
      case 'righttorqueeffectiveness':
        return 'rightTorqueEffectiveness';
      case 'leftpedalsmoothness':
        return 'leftPedalSmoothness';
      case 'rightpedalsmoothness':
        return 'rightPedalSmoothness';
      case 'combinedpedalsmoothness':
        return 'combinedPedalSmoothness';
      case 'leftpco':
        return 'leftPco';
      case 'rightpco':
        return 'rightPco';
      case 'leftpowerphase':
        return 'leftPowerPhase';
      case 'leftpowerphasepeak':
        return 'leftPowerPhasePeak';
      case 'rightpowerphase':
        return 'rightPowerPhase';
      case 'rightpowerphasepeak':
        return 'rightPowerPhasePeak';

      // 环境相关
      case 'absolutepressure':
        return 'absolutePressure';
      case 'coretemperature':
        return 'coreTemperature';

      // 血氧相关
      case 'totalhemoglobinconc':
        return 'totalHemoglobinConc';
      case 'totalhemoglobinconcmin':
        return 'totalHemoglobinConcMin';
      case 'totalhemoglobinconcmax':
        return 'totalHemoglobinConcMax';
      case 'saturatedhemoglobinpercent':
        return 'saturatedHemoglobinPercent';
      case 'saturatedhemoglobinpercentmin':
        return 'saturatedHemoglobinPercentMin';
      case 'saturatedhemoglobinpercentmax':
        return 'saturatedHemoglobinPercentMax';

      // 呼吸相关
      case 'respirationrate':
        return 'respirationRate';
      case 'enhancedrespirationrate':
        return 'enhancedRespirationRate';

      // 电池相关
      case 'batterysoc':
        return 'batterySoc';
      case 'ebikebatterylevel':
        return 'ebikeBatteryLevel';

      // 电动自行车相关
      case 'ebiketravelrange':
        return 'ebikeTravelRange';
      case 'ebikeassistmode':
        return 'ebikeAssistMode';
      case 'ebikeassistlevelpercent':
        return 'ebikeAssistLevelPercent';

      // 潜水相关
      case 'nextstopDepth':
        return 'nextStopDepth';
      case 'nextstoptime':
        return 'nextStopTime';
      case 'timetosurface':
        return 'timeToSurface';
      case 'ndltime':
        return 'ndlTime';
      case 'cnsload':
        return 'cnsLoad';
      case 'n2load':
        return 'n2Load';
      case 'airtimeremaining':
        return 'airTimeRemaining';
      case 'pressuresac':
        return 'pressureSac';
      case 'volumesac':
        return 'volumeSac';
      case 'ascentrate':
        return 'ascentRate';

      // 其他字段
      case 'sportType':
        return 'sportType';
      case 'stroketype':
        return 'strokeType';
      case 'ballspeed':
        return 'ballSpeed';
      case 'deviceindex':
        return 'deviceIndex';
      case 'timefromcourse':
        return 'timeFromCourse';
      case 'cyclelength':
        return 'cycleLength';
      case 'cyclelength16':
        return 'cycleLength16';
      case 'totalcycles':
      case 'totalstrokes':
        // RecordMesg 中为 FIT「累计周期/划数」列 totalCycles；长度消息 length Parquet 另有 totalStrokes
        return 'totalCycles';
      case 'currentness':
        return 'currentStress';
      case 'time128':
        return 'time128';

      default:
        return metric; // 其余与列名一致，如 speed/altitude/power/cadence/distance/temperature/calories/resistance/zone/grit/flow/po2/rmv/cycles
    }
  }

  /**
   * 关闭数据库连接
   */
  async onModuleDestroy() {
    const pendingInit = this.duckDBInitialization;
    if (pendingInit) {
      await pendingInit.catch(() => undefined);
    }
    const connection = this.connection;
    const duckDB = this.duckDB;
    this.connection = undefined;
    this.duckDB = undefined;
    this.duckDBInitialization = undefined;

    if (connection) {
      try {
        connection.disconnectSync?.();
      } catch (error) {
        this.logger.error(
          `Failed to disconnect DuckDB connection: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    if (duckDB) {
      try {
        duckDB.closeSync?.();
      } catch (error) {
        this.logger.error(
          `Failed to close DuckDB instance: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    this.logger.log('DuckDB connection and instance closed');
  }
}
