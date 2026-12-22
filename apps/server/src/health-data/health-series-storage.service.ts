/**
 * 高频健康时序的持久化边界。
 * Parquet 同时保留测量值和缺失数据状态；关系型元数据负责数量、质量、所有权、
 * 分区身份和对象生命周期。
 */
import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  DuckDBConnection,
  DuckDBInstance,
  DuckDBAppender,
} from '@duckdb/node-api';
import { createHash, randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import * as path from 'path';
import {
  HealthSeriesValueType,
  StorageStrategy,
  type HealthDataProvider,
  type HealthSeriesFile,
} from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { HealthDataRepository } from './persistence/health-data.repository';
import { STORAGE_PORT, type StoragePort } from '@/storage/storage.port';
import { StorageObjectGarbageCollectorService } from '@/sensor/parquet-garbage-collector.service';
import { loadDuckDBModule } from '@/runtime/duckdb-runtime';
import { setImmediate as yieldToLoop } from 'node:timers/promises';
import { healthSeriesParquetScan } from './health-series-parquet';
import { mapParquetReads } from '@/sensor/parquet-reads';

const HEALTH_SERIES_READ_CONCURRENCY = 4;
const HEALTH_SERIES_SNAPSHOT_QUERY_CHUNK_SIZE = 500;

function snapshotManifestStatus(manifest: unknown): string | null {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return null;
  }
  const status = (manifest as { status?: unknown }).status;
  return typeof status === 'string' ? status : null;
}

function assertWritableSnapshot(
  partition: Pick<
    HealthSeriesPartition,
    'userId' | 'snapshotId' | 'canonicalChecksum'
  >,
  snapshot:
    | {
        userId: string;
        canonicalChecksum: string;
        manifestStatus: string | null;
      }
    | undefined,
) {
  if (!snapshot || snapshot.userId !== partition.userId) {
    throw new Error('Invalid health series snapshot owner');
  }
  if (snapshot.manifestStatus !== 'WRITING') {
    throw new Error('Health series snapshot revision conflict');
  }
  if (
    partition.canonicalChecksum !== undefined &&
    (typeof partition.canonicalChecksum !== 'string' ||
      partition.canonicalChecksum.trim().length === 0 ||
      snapshot.canonicalChecksum !== partition.canonicalChecksum)
  ) {
    throw new Error('Health series snapshot revision conflict');
  }
}

/**
 * 健康时序 Parquet 分区中的单条规范记录。
 * 非有效观测会保留用于审计和覆盖率统计，但常规读取只返回
 * `status === 'valid'` 的记录。
 */
export type HealthSeriesParquetRow = {
  /** Point 或 interval 起始绝对时刻，使用 Unix epoch 毫秒。 */
  timestampUtcMs: number;
  /** Interval 的绝对结束时刻，不包含该时刻，使用 Unix epoch 毫秒。 */
  endTimestampUtcMs?: number;
  /** 不带时区后缀的当地墙上时间。 */
  localTimestamp?: string;
  /** 记录起始时刻的 UTC 偏移秒数。 */
  offsetSeconds?: number;
  /** 规范数值；非有效状态时通常不存在。 */
  value?: number;
  /** 测量可用状态，例如 `valid`、`gap` 或 `off_wrist`。 */
  status: string;
  /** 来源提供的置信度。 */
  quality?: number;
  /** 来源数值的统计含义。 */
  aggregation?: string;
  /** 可选的来源活动分类。 */
  activityType?: string;
  /** 可选的来源强度分类。 */
  intensity?: string;
  /** FIT 或 provider 的来源消息名。 */
  sourceMessage: string;
  /** 来源消息的零基索引。 */
  sourceIndex: number;
  /** 附加审计元数据；适用时包含原始 sentinel。 */
  attributes?: Record<string, unknown>;
};

/** 单个用户、快照、指标、本地日期 Parquet 文件的完整写入单元。 */
export type HealthSeriesPartition = {
  /** 所属用户。 */
  userId: string;
  /** 生成本次不可变分区版本的规范快照。 */
  snapshotId: string;
  /** 可选的预期规范快照校验和；传入时必须在锁内严格匹配才允许写入。 */
  canonicalChecksum?: string;
  /** 来源 provider。 */
  provider: HealthDataProvider;
  /** 稳定的 provider、账号或导出命名空间。 */
  sourceNamespace: string;
  /** 与 provider 无关的时序指标代码。 */
  metricCode: string;
  /** 去重时 point 身份和 interval 事件身份采用不同规则。 */
  valueType: 'POINT' | 'INTERVAL';
  /** 分区内全部记录共享的单位。 */
  unit: string;
  /** 使用 UTC 零点表示的数据库本地日期键。 */
  localDate: Date;
  /** 代表性的 UTC 偏移秒数。 */
  offsetSeconds?: number;
  /** 用于本地日期分区的 IANA 时区。 */
  timezone?: string;
  /** 同一日期和指标拆为多个文件时使用的稳定分片号。 */
  part?: number;
  /** 待写入记录，包含非有效状态观测。 */
  rows: HealthSeriesParquetRow[];
};

/**
 * 将高频健康时序存为 Parquet，并在当前快照之间解析有效读取记录。冲突选优依次
 * 比较点置信度、有效覆盖数量、有效比例和新鲜度；interval 会保留来源事件身份。
 */
@Injectable()
export class HealthSeriesStorageService implements OnModuleDestroy {
  private readonly logger = new Logger(HealthSeriesStorageService.name);
  private duckDBPromise?: Promise<DuckDBInstance>;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_PORT) private readonly storage: StoragePort,
    private readonly config: ConfigService,
    private readonly garbageCollector: StorageObjectGarbageCollectorService,
    private readonly health: HealthDataRepository,
  ) {}

  /** 延迟创建进程内用于 Parquet IO 的 DuckDB。 */
  private duckDB() {
    this.duckDBPromise ??= loadDuckDBModule()
      .then(({ DuckDBInstance }) =>
        DuckDBInstance.create(':memory:', {
          memory_limit: '256MB',
          threads: '2',
        }),
      )
      .catch((error) => {
        this.duckDBPromise = undefined;
        throw error;
      });
    return this.duckDBPromise;
  }

  /** 应用关闭时释放延迟创建的内存 DuckDB 实例。 */
  async onModuleDestroy() {
    const duckDB = await this.duckDBPromise?.catch(() => undefined);
    duckDB?.closeSync();
  }

  private appendText(appender: DuckDBAppender, value?: string) {
    if (value == null) appender.appendNull();
    else appender.appendVarchar(value);
  }

  private appendRow(appender: DuckDBAppender, row: HealthSeriesParquetRow) {
    appender.appendBigInt(BigInt(Math.trunc(row.timestampUtcMs)));
    if (row.endTimestampUtcMs == null) appender.appendNull();
    else appender.appendBigInt(BigInt(Math.trunc(row.endTimestampUtcMs)));
    this.appendText(appender, row.localTimestamp);
    if (row.offsetSeconds == null) appender.appendNull();
    else appender.appendInteger(Math.trunc(row.offsetSeconds));
    if (row.value == null) appender.appendNull();
    else appender.appendDouble(row.value);
    appender.appendVarchar(row.status);
    if (row.quality == null) appender.appendNull();
    else appender.appendDouble(row.quality);
    this.appendText(appender, row.aggregation);
    this.appendText(appender, row.activityType);
    this.appendText(appender, row.intensity);
    appender.appendVarchar(row.sourceMessage);
    appender.appendInteger(Math.trunc(row.sourceIndex));
    this.appendText(
      appender,
      row.attributes ? JSON.stringify(row.attributes) : undefined,
    );
  }

  private async toParquet(partitions: readonly HealthSeriesPartition[]) {
    const shared = partitions.length > 1;
    const duckDB = await this.duckDB();
    const connection = await duckDB.connect();
    const suffix = randomUUID().replace(/-/g, '');
    const tableName = `health_series_${suffix}`;
    const outputPath = path.join(tmpdir(), `${tableName}.parquet`);
    try {
      await connection.run(`
        CREATE TEMP TABLE ${tableName} (
          timestamp_utc_ms BIGINT NOT NULL,
          end_timestamp_utc_ms BIGINT,
          local_timestamp VARCHAR,
          offset_seconds INTEGER,
          value DOUBLE,
          status VARCHAR NOT NULL,
          quality DOUBLE,
          aggregation VARCHAR,
          activity_type VARCHAR,
          intensity VARCHAR,
          source_message VARCHAR NOT NULL,
          source_index INTEGER NOT NULL,
          attributes_json VARCHAR
          ${shared ? ', snapshot_id VARCHAR NOT NULL' : ''}
        )
      `);
      const appender = await connection.createAppender(tableName);
      try {
        let count = 0;
        for (const partition of partitions) {
          for (const row of partition.rows) {
            this.appendRow(appender, row);
            if (shared) appender.appendVarchar(partition.snapshotId);
            appender.endRow();
            if (++count % 2048 === 0) await yieldToLoop();
          }
        }
      } finally {
        appender.closeSync();
      }
      const escapedPath = outputPath.replace(/'/g, "''");
      await connection.run(
        `COPY ${tableName} TO '${escapedPath}' (FORMAT PARQUET, COMPRESSION ZSTD)`,
      );
      return await fs.readFile(outputPath);
    } finally {
      connection.disconnectSync?.();
      await fs.unlink(outputPath).catch(() => undefined);
    }
  }

  /**
   * 写入完整分区，记录有效数、总数、最小值和最大值；数据库写入失败时，
   * 将已上传的孤儿对象加入垃圾回收队列。
   */
  async storePartition(partition: HealthSeriesPartition) {
    const [file] = await this.storeGroup([partition]);
    return file;
  }

  /** Complete snapshot partitions in, manifests in the same order out. */
  async storePartitionsBatch(
    partitions: readonly HealthSeriesPartition[],
  ): Promise<HealthSeriesFile[]> {
    const groups = new Map<string, number[]>();
    const identities = new Set<string>();
    partitions.forEach((p, i) => {
      const date = p.localDate.toISOString().slice(0, 10);
      const identity = [p.metricCode, date, p.part ?? 0];
      const key = JSON.stringify([
        p.userId,
        p.provider,
        p.valueType,
        p.unit,
        ...identity,
      ]);
      const manifest = JSON.stringify([p.snapshotId, ...identity]);
      if (identities.has(manifest))
        throw new Error('Duplicate health series partition');
      identities.add(manifest);
      const group = groups.get(key) ?? [];
      group.push(i);
      groups.set(key, group);
    });
    if (!partitions.length) return [];
    const uniqueSnapshotIds = [
      ...new Set<string>(partitions.map((p) => p.snapshotId)),
    ];
    const snapshotById = new Map<
      string,
      {
        userId: string;
        canonicalChecksum: string;
        manifestStatus: string | null;
      }
    >();
    for (
      let offset = 0;
      offset < uniqueSnapshotIds.length;
      offset += HEALTH_SERIES_SNAPSHOT_QUERY_CHUNK_SIZE
    ) {
      const idChunk = uniqueSnapshotIds.slice(
        offset,
        offset + HEALTH_SERIES_SNAPSHOT_QUERY_CHUNK_SIZE,
      );
      const snapshots = await this.health.snapshots().findMany({
        where: { id: { in: idChunk } },
        select: {
          id: true,
          userId: true,
          canonicalChecksum: true,
          manifest: true,
        },
      });
      for (const snapshot of snapshots) {
        snapshotById.set(snapshot.id, {
          userId: snapshot.userId,
          canonicalChecksum: snapshot.canonicalChecksum,
          manifestStatus: snapshotManifestStatus(snapshot.manifest),
        });
      }
    }
    for (const partition of partitions) {
      assertWritableSnapshot(partition, snapshotById.get(partition.snapshotId));
    }
    const result = new Array<HealthSeriesFile>(partitions.length);
    for (const indexes of groups.values()) {
      const files = await this.storeGroup(indexes.map((i) => partitions[i]));
      indexes.forEach((i, j) => {
        result[i] = files[j];
      });
      await yieldToLoop();
    }
    return result;
  }

  private async storeGroup(partitions: readonly HealthSeriesPartition[]) {
    const partition = partitions[0];
    if (partitions.some((p) => !p.rows.length))
      throw new Error('No health series rows to store');
    const buffer = await this.toParquet(
      partitions.map((p) => ({
        ...p,
        rows: [...p.rows].sort(
          (a, b) =>
            a.timestampUtcMs - b.timestampUtcMs ||
            a.sourceIndex - b.sourceIndex,
        ),
      })),
    );
    const checksum = createHash('sha256').update(buffer).digest('hex');
    const part = partition.part ?? 0;
    const localDate = partition.localDate.toISOString().slice(0, 10);
    const uploaded = await this.storage.uploadFile({
      buffer,
      originalname: `health_${partition.snapshotId}_${partition.metricCode}_${localDate}_${part}.parquet`,
      mimetype: 'application/vnd.apache.parquet',
      size: buffer.length,
    } as Express.Multer.File);
    try {
      const dataRows = partitions.map((partition) => {
        const rows = partition.rows;
        const values = rows
          .filter((row) => row.status === 'valid')
          .map((row) => row.value)
          .filter((value): value is number => Number.isFinite(value));
        return {
          userId: partition.userId,
          snapshotId: partition.snapshotId,
          provider: partition.provider,
          sourceNamespace: partition.sourceNamespace,
          metricCode: partition.metricCode,
          valueType: partition.valueType,
          unit: partition.unit,
          localDate: partition.localDate,
          startTime: new Date(
            Math.min(...rows.map((row) => row.timestampUtcMs)),
          ),
          endTime: new Date(
            Math.max(
              ...rows.map((row) => row.endTimestampUtcMs ?? row.timestampUtcMs),
            ),
          ),
          offsetSeconds: partition.offsetSeconds ?? null,
          timezone: partition.timezone ?? null,
          part,
          pointCount: rows.length,
          validPointCount: rows.filter((row) => row.status === 'valid').length,
          minValue: values.length > 0 ? Math.min(...values) : null,
          maxValue: values.length > 0 ? Math.max(...values) : null,
          parquetPath: uploaded.fileKey,
          parquetSchemaVersion: partitions.length > 1 ? 'v2' : 'v1',
          fileSize: buffer.length,
          checksum,
          storageStrategy: (this.config.get('STORAGE_STRATEGY') ??
            StorageStrategy.LOCAL) as StorageStrategy,
        };
      });
      const snapshotIds = [
        ...new Set<string>(dataRows.map((data) => data.snapshotId)),
      ].sort();
      return await this.health.runTransaction(
        async (tx) => {
          const lockedSnapshots = await this.health.lockSnapshots(
            tx,
            snapshotIds,
          );
          const lockedById = new Map<string, (typeof lockedSnapshots)[number]>(
            lockedSnapshots.map((snapshot) => [snapshot.id, snapshot]),
          );
          for (const item of partitions) {
            assertWritableSnapshot(item, lockedById.get(item.snapshotId));
          }
          const records: HealthSeriesFile[] = [];
          const replaced = new Set<string>();
          const files = this.health.seriesFiles(tx);
          // Read previous paths only after locking target snapshots.
          const previous: Array<{
            id: string;
            snapshotId: string;
            parquetPath: string;
          }> = [];
          for (
            let offset = 0;
            offset < snapshotIds.length;
            offset += HEALTH_SERIES_SNAPSHOT_QUERY_CHUNK_SIZE
          ) {
            const idChunk = snapshotIds.slice(
              offset,
              offset + HEALTH_SERIES_SNAPSHOT_QUERY_CHUNK_SIZE,
            );
            const rows = await files.findMany({
              where: {
                snapshotId: { in: idChunk },
                metricCode: partition.metricCode,
                localDate: partition.localDate,
                part,
              },
              select: { id: true, snapshotId: true, parquetPath: true },
            });
            previous.push(...rows);
          }
          const bySnapshot = new Map<string, (typeof previous)[number]>(
            previous.map((file) => [file.snapshotId, file]),
          );
          for (const data of dataRows) {
            const existing = bySnapshot.get(data.snapshotId);
            const record = existing
              ? await files.update({
                  where: { id: existing.id },
                  data,
                })
              : await files.create({ data });
            if (
              existing?.parquetPath &&
              existing.parquetPath !== uploaded.fileKey
            ) {
              replaced.add(existing.parquetPath);
            }
            records.push(record);
          }
          if (replaced.size) {
            await this.garbageCollector.enqueueObjects(
              [...replaced].map((objectKey) => ({ objectKey })),
              'health_series_manifest_replaced',
              60 * 60 * 1000,
              tx,
            );
          }
          return records;
        },
        { timeout: 30000 },
      );
    } catch (error) {
      // Always route rollback orphans through reference-checked GC rather than
      // blind direct deletion, protecting live objects on ambiguous failures.
      await this.garbageCollector
        .enqueueObjects(
          [{ objectKey: uploaded.fileKey }],
          'health_series_manifest_write_failed',
          0,
        )
        .catch(() =>
          this.logger.error('[health-series] failed to queue orphan object'),
        );
      throw error;
    }
  }

  /**
   * 读取指定指标和日期范围内的有效记录，并对重叠快照文件进行确定性去重。
   * 非有效记录继续保留在存储中，但不会返回。
   */
  async readMetricRows(args: {
    userId: string;
    metricCode: string;
    localDates: Date[];
    provider?: HealthDataProvider;
  }): Promise<HealthSeriesParquetRow[]> {
    if (!args.localDates.length) return [];
    const files = await this.health.seriesFiles().findMany({
      where: {
        userId: args.userId,
        metricCode: args.metricCode,
        localDate: { in: args.localDates },
        validPointCount: { gt: 0 },
        ...(args.provider ? { provider: args.provider } : {}),
        snapshot: {
          manifest: { path: ['status'], equals: 'READY' },
        },
      },
      orderBy: [
        { localDate: 'asc' },
        { part: 'asc' },
        { updatedAt: 'asc' },
        { id: 'asc' },
      ],
      select: {
        parquetPath: true,
        snapshotId: true,
        parquetSchemaVersion: true,
        valueType: true,
        pointCount: true,
        validPointCount: true,
      },
    });
    if (files.length === 0) return [];

    const readDir = path.join(tmpdir(), `health-series-read-${randomUUID()}`);
    await fs.mkdir(readDir, { recursive: true });
    let connection: DuckDBConnection | undefined;
    try {
      const paths = [...new Set(files.map((file) => file.parquetPath))];
      const reads = await mapParquetReads(
        paths,
        HEALTH_SERIES_READ_CONCURRENCY,
        async (key, index) => {
          const buffer = await this.storage.getFileWithKey(key);
          if (!buffer) {
            this.logger.warn('[health-series] Parquet object missing');
            return null;
          }
          const localPath = path.join(readDir, `${index}.parquet`);
          await fs.writeFile(localPath, buffer);
          return [key, localPath] as const;
        },
      );
      const localPaths = new Map(reads.filter((file) => file != null));
      if (!localPaths.size) return [];
      const readable = files.filter((file) => localPaths.has(file.parquetPath));
      connection = await (await this.duckDB()).connect();
      const result = await connection.run(`
        SELECT
          timestamp_utc_ms,
          end_timestamp_utc_ms,
          local_timestamp,
          offset_seconds,
          value,
          status,
          quality,
          aggregation,
          activity_type,
          intensity,
          source_message,
          source_index,
          attributes_json,
          file_order
        FROM ${healthSeriesParquetScan(readable, localPaths)}
        WHERE status = 'valid'
        ORDER BY timestamp_utc_ms, source_index
      `);
      const rows = await result.getRows();
      const deduped = new Map<
        string,
        {
          row: HealthSeriesParquetRow;
          fileOrder: number;
          datasetCoverage: number;
          datasetQuality: number;
        }
      >();
      for (const row of rows) {
        const values = Array.isArray(row) ? row : Object.values(row);
        const timestampUtcMs = Number(values[0]);
        if (!Number.isFinite(timestampUtcMs)) continue;
        const endTimestampUtcMs =
          values[1] == null ? undefined : Number(values[1]);
        const candidate: HealthSeriesParquetRow = {
          timestampUtcMs,
          endTimestampUtcMs,
          localTimestamp: values[2] == null ? undefined : String(values[2]),
          offsetSeconds: values[3] == null ? undefined : Number(values[3]),
          value: values[4] == null ? undefined : Number(values[4]),
          status: String(values[5]),
          quality: values[6] == null ? undefined : Number(values[6]),
          aggregation: values[7] == null ? undefined : String(values[7]),
          activityType: values[8] == null ? undefined : String(values[8]),
          intensity: values[9] == null ? undefined : String(values[9]),
          sourceMessage: String(values[10]),
          sourceIndex: Number(values[11]),
          attributes: this.parseAttributes(values[12]),
        };
        const stableFileOrder = Number(values[13]);
        const localFile = readable[stableFileOrder];
        const valueType = localFile.valueType;
        const datasetCoverage = localFile.validPointCount;
        const datasetQuality =
          localFile.pointCount > 0 ? datasetCoverage / localFile.pointCount : 0;
        // Point 指标每个时刻最多选中一条记录；interval 在同一时间范围内可能合法地
        // 包含多个来源事件，因此来源指针属于事件身份。
        const key =
          valueType === HealthSeriesValueType.INTERVAL
            ? `${timestampUtcMs}|${endTimestampUtcMs ?? timestampUtcMs}|${candidate.sourceMessage}|${candidate.sourceIndex}`
            : `${timestampUtcMs}|${endTimestampUtcMs ?? timestampUtcMs}`;
        const existing = deduped.get(key);
        const candidateQuality = candidate.quality ?? 0;
        const existingQuality = existing?.row.quality ?? 0;
        // 跨快照冲突优先比较测量置信度，其次比较数据集覆盖数量和有效比例，
        // 最后才比较来源新鲜度。
        if (
          !existing ||
          candidateQuality > existingQuality ||
          (candidateQuality === existingQuality &&
            datasetCoverage > existing.datasetCoverage) ||
          (candidateQuality === existingQuality &&
            datasetCoverage === existing.datasetCoverage &&
            datasetQuality > existing.datasetQuality) ||
          (candidateQuality === existingQuality &&
            datasetCoverage === existing.datasetCoverage &&
            datasetQuality === existing.datasetQuality &&
            stableFileOrder > existing.fileOrder) ||
          (candidateQuality === existingQuality &&
            datasetCoverage === existing.datasetCoverage &&
            datasetQuality === existing.datasetQuality &&
            stableFileOrder === existing.fileOrder &&
            candidate.sourceIndex > existing.row.sourceIndex)
        ) {
          deduped.set(key, {
            row: candidate,
            fileOrder: stableFileOrder,
            datasetCoverage,
            datasetQuality,
          });
        }
      }
      return [...deduped.values()]
        .map((entry) => entry.row)
        .sort(
          (a, b) =>
            a.timestampUtcMs - b.timestampUtcMs ||
            (a.endTimestampUtcMs ?? a.timestampUtcMs) -
              (b.endTimestampUtcMs ?? b.timestampUtcMs) ||
            a.sourceIndex - b.sourceIndex,
        );
    } finally {
      connection?.disconnectSync?.();
      await fs.rm(readDir, { recursive: true, force: true });
    }
  }

  /** 仅当 Parquet JSON 单元格内容为对象时才返回解析结果。 */
  private parseAttributes(value: unknown) {
    if (value == null) return undefined;
    try {
      const parsed = JSON.parse(String(value)) as unknown;
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : undefined;
    } catch {
      return undefined;
    }
  }
}
