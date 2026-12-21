import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BusinessException } from '@/filters/business-exception/business.exception';
import { BUSINESS_ERROR_CODE } from '@/filters/business-exception/business-exception.error.codes';
import { I18nService } from 'nestjs-i18n';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { v4 as uuidv4 } from 'uuid';
import { CreateFileResponseDto } from './dto/dto';
import * as fs from 'fs';
import { promises as fsp } from 'fs';
import * as path from 'path';
import {
  assertReadableStoragePath,
  DEFAULT_LOCAL_STORAGE_PATH,
  ensureSecureStorageParent,
  extractAllowedStorageExtension,
  localStorageKey,
  LOCAL_PRIVATE_NAMESPACE,
  LOCAL_PUBLIC_NAMESPACE,
  normalizeStorageKey,
  publicStorageUrlPath,
  redactStorageKeyForLog,
  resolveStoragePath,
} from './storage-path';
import { toStorageBusinessException } from './storage-error';
import {
  type StorageBucketTarget,
  type StorageDeleteFilesResult,
  type StorageMultipartPart,
  type StoragePort,
  type StorageUploadOptions,
  type StorageVisibility,
} from './storage.port';
import {
  REMOTE_OBJECT_STORAGE_PORT,
  type RemoteObjectStoragePort,
} from './remote-object-storage.port';
import { forEachWithConcurrency } from '@/utils/async-concurrency.util';

export type {
  StorageBucketTarget,
  StorageDeleteFilesResult,
  StorageMultipartPart,
  StorageUploadOptions,
  StorageVisibility,
} from './storage.port';
export type { RemoteDeleteManyResult } from './remote-object-storage.port';
export {
  ALLOWED_STORAGE_EXTENSIONS,
  extractAllowedStorageExtension,
  redactStorageKeyForLog,
} from './storage-path';

const REMOTE_DELETE_BATCH_SIZE = 1000;
const BULK_DELETE_CONCURRENCY = 16;
const BULK_TRANSFER_CONCURRENCY = 8;
const BULK_EVENT_LOOP_YIELD_INTERVAL = 200;
const STORAGE_ERROR_CODES = new Set([
  'AccessDenied',
  'NoSuchKey',
  'NoSuchBucket',
  'NoSuchUpload',
  'InvalidRequest',
  'InvalidArgument',
  'InternalError',
  'ServiceUnavailable',
  'RequestTimeout',
  'SlowDown',
  'Throttling',
  'TimeoutError',
  'AbortError',
  'NotFound',
  'ENOENT',
  'EPERM',
  'EACCES',
  'ENOSPC',
  'EDQUOT',
  'EIO',
  'EINTR',
  'EMFILE',
  'ETIMEDOUT',
  'ECONNRESET',
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'SELF_HOST_STORAGE_INVALID_PATH',
  'SELF_HOST_STORAGE_FILE_NOT_FOUND',
  'SELF_HOST_STORAGE_NOT_WRITABLE',
  'SELF_HOST_STORAGE_NO_SPACE',
  'SELF_HOST_STORAGE_IO_ERROR',
]);

function safeStorageCode(value: unknown): string | undefined {
  return typeof value === 'string' && STORAGE_ERROR_CODES.has(value)
    ? value
    : undefined;
}

function yieldEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

function extractSafeStorageErrorCode(error: unknown): string {
  if (!error || typeof error !== 'object') return 'UNKNOWN';
  if (error instanceof BusinessException) {
    const response = error.getResponse();
    const responseMessage =
      response && typeof response === 'object'
        ? (response as { message?: unknown }).message
        : response;
    return (
      safeStorageCode(responseMessage) ??
      safeStorageCode(error.message) ??
      'UNKNOWN'
    );
  }
  const { code, name } = error as NodeJS.ErrnoException;
  return safeStorageCode(code) ?? safeStorageCode(name) ?? 'UNKNOWN';
}

function formatStorageErrorForLog(error: unknown): string {
  return `code=${extractSafeStorageErrorCode(error)}`;
}

@Injectable()
export class StorageService implements OnModuleDestroy, StoragePort {
  private readonly logger = new Logger(StorageService.name);
  private readonly usesRemoteStorage: boolean;
  private readonly localStoragePath: string;
  private cleanupIntervalId?: NodeJS.Timeout;
  private readonly TEMP_FILE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
  private readonly CLEANUP_INTERVAL_MS = 60 * 60 * 1000; // 1 hour

  constructor(
    private readonly configService: ConfigService,
    private readonly i18n: I18nService,
    @Optional()
    @Inject(REMOTE_OBJECT_STORAGE_PORT)
    private readonly remoteStorage?: RemoteObjectStoragePort,
  ) {
    // 从环境变量获取存储策略，默认为本地存储
    const configuredStrategy =
      this.configService.get<string>('STORAGE_STRATEGY') || 'LOCAL';
    this.usesRemoteStorage = configuredStrategy !== 'LOCAL';
    if (this.usesRemoteStorage && !this.remoteStorage) {
      throw new Error(
        `External storage strategy ${configuredStrategy} requires a Managed storage adapter`,
      );
    }
    this.localStoragePath = path.resolve(
      this.usesRemoteStorage
        ? this.configService.get<string>('LOCAL_STORAGE_CACHE_PATH') ||
            '/data/cache/storage'
        : this.configService.get<string>('LOCAL_STORAGE_PATH') ||
            DEFAULT_LOCAL_STORAGE_PATH,
    );

    this.logger.log(
      `使用存储策略: ${this.usesRemoteStorage ? 'EXTERNAL' : 'LOCAL'}`,
    );

    if (this.usesRemoteStorage) {
      // 远端对象存储模式也初始化本地临时缓存目录。
      this.initializeLocalStorage();
      this.startTempCleanupScheduler();
    } else {
      this.initializeLocalStorage();
    }
  }

  /**
   * 初始化本地存储
   */
  private initializeLocalStorage(): void {
    // 确保本地存储目录存在
    if (!fs.existsSync(this.localStoragePath)) {
      fs.mkdirSync(this.localStoragePath, { recursive: true });
      this.logger.log('Created local storage directory');
    }
    const stat = fs.lstatSync(this.localStoragePath);
    if (!stat.isDirectory()) {
      throw new Error(
        `Local storage root is not a directory: ${this.localStoragePath}`,
      );
    }
    fs.accessSync(this.localStoragePath, fs.constants.R_OK | fs.constants.W_OK);
    if (!this.usesRemoteStorage) {
      for (const namespace of [
        LOCAL_PUBLIC_NAMESPACE,
        LOCAL_PRIVATE_NAMESPACE,
      ]) {
        const namespacePath = path.join(this.localStoragePath, namespace);
        if (!fs.existsSync(namespacePath)) {
          fs.mkdirSync(namespacePath, { mode: 0o750 });
        }
        const namespaceStat = fs.lstatSync(namespacePath);
        if (namespaceStat.isSymbolicLink() || !namespaceStat.isDirectory()) {
          throw new Error(
            `Local storage namespace is not a real directory: ${namespacePath}`,
          );
        }
        fs.accessSync(namespacePath, fs.constants.R_OK | fs.constants.W_OK);
      }
    }
    this.logger.log('Initialized local storage');
  }

  /**
   * 启动临时文件定时清理，仅在远端缓存模式下启用
   */
  private startTempCleanupScheduler(): void {
    if (this.cleanupIntervalId) return;
    this.cleanupIntervalId = setInterval(
      () =>
        this.cleanupTempFiles().catch((e) =>
          this.logger.error(
            `[startTempCleanupScheduler] Failed to clean expired cache files (${formatStorageErrorForLog(e)})`,
          ),
        ),
      this.CLEANUP_INTERVAL_MS,
    );
    this.logger.log('临时文件清理任务已启动（每小时执行一次）');
  }

  /**
   * 停止临时文件清理任务
   */
  private stopTempCleanupScheduler(): void {
    if (this.cleanupIntervalId) {
      clearInterval(this.cleanupIntervalId);
      this.cleanupIntervalId = undefined;
      this.logger.log('临时文件清理任务已停止');
    }
  }

  /**
   * 清理超过 TTL 的临时文件（递归扫描临时目录）
   */
  private async cleanupTempFiles(): Promise<void> {
    if (!this.usesRemoteStorage) return;
    const now = Date.now();

    const walk = async (dir: string): Promise<void> => {
      let entries: fs.Dirent[] = [];
      try {
        entries = await fsp.readdir(dir, { withFileTypes: true });
      } catch (error) {
        this.logger.warn(
          `Failed to scan local cache directory during cleanup (${formatStorageErrorForLog(error)})`,
        );
        return;
      }
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        try {
          if (entry.isDirectory()) {
            await walk(fullPath);
          } else if (entry.isFile()) {
            const stat = await fsp.stat(fullPath);
            const age = now - stat.mtimeMs; // Use mtime as cache expiration baseline.
            if (age > this.TEMP_FILE_TTL_MS) {
              await fsp.unlink(fullPath);
              this.logger.debug(
                `Cleaned expired cache file: ${redactStorageKeyForLog(fullPath)}`,
              );
            }
          }
        } catch (error) {
          this.logger.warn(
            `Failed to clean expired cache file: ${redactStorageKeyForLog(fullPath)} (${formatStorageErrorForLog(error)})`,
          );
        }
      }
    };

    await walk(this.localStoragePath);
  }

  /**
   * Upload a file through the configured storage port.
   * @param file
   * @param bucket
   * @param req
   * @returns
   */
  async uploadFile(
    file: Express.Multer.File,
    bucket?: StorageBucketTarget,
    req?: unknown,
    options?: StorageUploadOptions,
  ): Promise<CreateFileResponseDto> {
    // Route uploads to local storage or the configured remote adapter.
    if (this.usesRemoteStorage) {
      return await this.uploadFileToRemote(file, bucket, req, options);
    } else {
      return await this.uploadFileToLocal(file, bucket, req);
    }
  }

  /**
   * Upload multiple files with bounded concurrency to avoid saturating
   * remote sockets or local file descriptors.
   */
  async uploadFiles(
    files: Express.Multer.File[],
    bucket?: StorageBucketTarget,
  ): Promise<CreateFileResponseDto[]> {
    const results = new Array<CreateFileResponseDto>(files.length);
    await forEachWithConcurrency(
      files,
      BULK_TRANSFER_CONCURRENCY,
      async (file, index) => {
        results[index] = await this.uploadFile(file, bucket);
        if (index > 0 && index % BULK_EVENT_LOOP_YIELD_INTERVAL === 0) {
          await yieldEventLoop();
        }
      },
    );
    return results;
  }

  /**
   * Persist a file that Multer streamed to disk without loading the whole file
   * into memory. This is intended for large archives such as Garmin exports.
   */
  async uploadFileFromPath(
    file: Pick<
      Express.Multer.File,
      'path' | 'originalname' | 'mimetype' | 'size'
    >,
    bucket?: StorageBucketTarget,
    req?: unknown,
  ): Promise<CreateFileResponseDto> {
    let fileKey = this.generateFileKey(file.originalname);
    if (this.usesRemoteStorage) {
      await this.remote().upload({
        fileKey,
        body: fs.createReadStream(file.path),
        contentType: file.mimetype,
        contentLength: file.size,
        target: bucket,
      });
      // The request must not return until the archive is durable: the worker
      // can run in another process that cannot see this process's temp file.
    } else {
      fileKey = this.localWriteKey(fileKey, bucket);
      await this.copySourceFileAtomically(fileKey, file.path);
      await fsp.unlink(file.path).catch(() => undefined);
    }

    return {
      name: file.originalname,
      size: file.size,
      type: file.originalname?.split('.')?.pop() || 'zip',
      url: this.getFileUrl(fileKey, req, bucket),
      fileKey,
    };
  }

  /** Start a multipart object without exposing storage credentials to clients. */
  async createMultipartUpload(
    originalName: string,
    bucket?: StorageBucketTarget,
  ): Promise<{ fileKey: string; uploadId: string }> {
    let fileKey = this.generateFileKey(originalName);
    if (this.usesRemoteStorage) {
      const uploadId = await this.remote().createMultipart({
        fileKey,
        contentType: 'application/zip',
        target: bucket,
      });
      return { fileKey, uploadId };
    }

    fileKey = this.localWriteKey(fileKey, bucket);
    const uploadId = uuidv4();
    await fsp.mkdir(this.localMultipartDirectory(uploadId), {
      recursive: true,
    });
    return { fileKey, uploadId };
  }

  /** Upload or replace one bounded multipart chunk from disk. */
  async uploadMultipartPartFromPath(args: {
    fileKey: string;
    uploadId: string;
    partNumber: number;
    filePath: string;
    size: number;
    bucket?: StorageBucketTarget;
  }): Promise<void> {
    const fileKey = normalizeStorageKey(args.fileKey);
    if (!Number.isSafeInteger(args.partNumber) || args.partNumber <= 0) {
      throw new Error('Invalid multipart part number');
    }
    if (this.usesRemoteStorage) {
      await this.remote().uploadPart({
        fileKey,
        uploadId: args.uploadId,
        partNumber: args.partNumber,
        body: fs.createReadStream(args.filePath),
        size: args.size,
        target: args.bucket,
      });
      return;
    }

    const directory = this.localMultipartDirectory(args.uploadId);
    await fsp.mkdir(directory, { recursive: true });
    const destination = path.join(directory, `${args.partNumber}.part`);
    const temporary = `${destination}.${uuidv4()}.tmp`;
    try {
      await fsp.copyFile(args.filePath, temporary);
      await fsp.rename(temporary, destination);
    } finally {
      await fsp.unlink(temporary).catch(() => undefined);
    }
  }

  /** List durable chunks so interrupted browser uploads can resume. */
  async listMultipartParts(args: {
    fileKey: string;
    uploadId: string;
    bucket?: StorageBucketTarget;
  }): Promise<StorageMultipartPart[]> {
    const fileKey = normalizeStorageKey(args.fileKey);
    if (this.usesRemoteStorage) {
      return this.remote().listParts({
        fileKey,
        uploadId: args.uploadId,
        target: args.bucket,
      });
    }

    const directory = this.localMultipartDirectory(args.uploadId);
    const entries = await fsp.readdir(directory, { withFileTypes: true });
    const parts: StorageMultipartPart[] = [];
    for (const entry of entries) {
      const match = entry.isFile() ? entry.name.match(/^(\d+)\.part$/) : null;
      if (!match) continue;
      const partNumber = Number(match[1]);
      const stat = await fsp.stat(path.join(directory, entry.name));
      parts.push({ partNumber, size: stat.size });
    }
    return parts.sort((a, b) => a.partNumber - b.partNumber);
  }

  /** Assemble all verified chunks into the final private object. */
  async completeMultipartUpload(args: {
    fileKey: string;
    uploadId: string;
    parts: StorageMultipartPart[];
    bucket?: StorageBucketTarget;
  }): Promise<void> {
    const fileKey = normalizeStorageKey(args.fileKey);
    if (
      args.parts.length === 0 ||
      args.parts.some(
        (part) =>
          !Number.isSafeInteger(part.partNumber) || part.partNumber <= 0,
      )
    ) {
      throw new Error('Multipart upload contains an invalid part number');
    }
    if (this.usesRemoteStorage) {
      await this.remote().completeMultipart({
        fileKey,
        uploadId: args.uploadId,
        parts: args.parts,
        target: args.bucket,
      });
      return;
    }

    const destination = resolveStoragePath(this.localStoragePath, fileKey);
    const directory = this.localMultipartDirectory(args.uploadId);
    await ensureSecureStorageParent(this.localStoragePath, destination);
    const stagingPath = `${destination}.${process.pid}.${uuidv4()}.tmp`;
    let handle: Awaited<ReturnType<typeof fsp.open>> | undefined;
    try {
      handle = await fsp.open(stagingPath, 'wx', 0o600);
      for (const part of args.parts) {
        const partPath = resolveStoragePath(
          directory,
          `${part.partNumber}.part`,
        );
        await assertReadableStoragePath(directory, partPath);
        for await (const chunk of fs.createReadStream(partPath)) {
          await this.writeBufferFully(handle, chunk as Buffer);
        }
      }
      await handle.sync();
      await handle.close();
      handle = undefined;
      await fsp.rename(stagingPath, destination);
      await this.syncDirectory(path.dirname(destination));
      await fsp.rm(directory, { recursive: true, force: true });
    } catch (error) {
      await handle?.close().catch(() => undefined);
      await fsp.unlink(stagingPath).catch(() => undefined);
      throw error;
    }
  }

  async abortMultipartUpload(args: {
    fileKey: string;
    uploadId: string;
    bucket?: StorageBucketTarget;
  }): Promise<void> {
    const fileKey = normalizeStorageKey(args.fileKey);
    if (this.usesRemoteStorage) {
      await this.remote().abortMultipart({
        fileKey,
        uploadId: args.uploadId,
        target: args.bucket,
      });
      return;
    }
    await fsp.rm(this.localMultipartDirectory(args.uploadId), {
      recursive: true,
      force: true,
    });
  }

  async storedFileSize(
    fileKey: string,
    bucket?: StorageBucketTarget,
  ): Promise<number | null> {
    const localPath = await this.findLocalObjectPath(fileKey, bucket);
    if (localPath) {
      return (await fsp.stat(localPath)).size;
    }
    if (!this.usesRemoteStorage) return null;
    return this.remote().storedFileSize(fileKey, bucket);
  }

  /** Copy a stored object to a local path without buffering it in memory. */
  async copyFileToPath(
    fileKey: string,
    destinationPath: string,
    bucket?: StorageBucketTarget,
  ): Promise<void> {
    await fsp.mkdir(path.dirname(destinationPath), { recursive: true });
    const cachedPath = await this.findLocalObjectPath(fileKey, bucket);
    if (cachedPath) {
      await fsp.copyFile(cachedPath, destinationPath);
      return;
    }

    if (!this.usesRemoteStorage) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.STORAGE_FILE_NOT_FOUND,
        message: 'SELF_HOST_STORAGE_FILE_NOT_FOUND',
      });
    }

    const body = await this.remote().openReadStream(fileKey, bucket);
    await pipeline(body, fs.createWriteStream(destinationPath));
  }

  /** Open a stored object as a stream without loading it into memory. */
  async openReadStream(
    fileKey: string,
    bucket?: StorageBucketTarget,
  ): Promise<Readable> {
    const cachedPath = await this.findLocalObjectPath(fileKey, bucket);
    if (cachedPath) {
      return fs.createReadStream(cachedPath);
    }

    if (!this.usesRemoteStorage) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.STORAGE_FILE_NOT_FOUND,
        message: 'SELF_HOST_STORAGE_FILE_NOT_FOUND',
      });
    }

    return this.remote().openReadStream(fileKey, bucket);
  }

  /**
   * 使用 key 来获取文件
   * @param key
   * @param bucket 可选的存储桶名称，由远端存储适配器决定
   */
  async getFileWithKey(key: string, bucket?: StorageBucketTarget) {
    // 远端模式采用本地缓存优先，导入解析可立即读取刚上传的文件。
    if (this.usesRemoteStorage) {
      // 本地优先读取，命中则直接返回；否则从远端拉取并写入缓存。
      const fullPath = resolveStoragePath(this.localStoragePath, key);
      try {
        if (fs.existsSync(fullPath)) {
          await assertReadableStoragePath(this.localStoragePath, fullPath);
          return await fsp.readFile(fullPath);
        }
      } catch (error) {
        // Fall back to remote storage when the local cache entry cannot be read.
        this.logger.warn(
          `Failed to read local cache for ${redactStorageKeyForLog(key)} (${formatStorageErrorForLog(error)}); falling back to remote storage`,
        );
      }
      this.logger.debug(
        `Downloading object from remote storage: ${redactStorageKeyForLog(key)}`,
      );
      const buffer = await this.downloadFileFromRemote(key, bucket);
      // Populate local cache for subsequent reads.
      if (buffer) {
        try {
          await this.writeLocalCacheAtomically(key, buffer);
        } catch (error) {
          this.logger.warn(
            `Failed to write local cache for ${redactStorageKeyForLog(key)} (${formatStorageErrorForLog(error)})`,
          );
        }
        return buffer;
      }
      this.logger.warn(
        `Failed to download object from remote storage: ${redactStorageKeyForLog(key)}`,
      );
      return undefined;
    } else {
      return await this.downloadFileFromLocal(key, bucket);
    }
  }

  /**
   * Download multiple objects with bounded concurrency while preserving input order.
   */
  async getFilesWithKey(
    keys: string[],
    bucket?: StorageBucketTarget,
  ): Promise<Buffer[]> {
    const results = new Array<Buffer>(keys.length);
    await forEachWithConcurrency(
      keys,
      BULK_TRANSFER_CONCURRENCY,
      async (key, index) => {
        results[index] = (await this.getFileWithKey(key, bucket)) as Buffer;
        if (index > 0 && index % BULK_EVENT_LOOP_YIELD_INTERVAL === 0) {
          await yieldEventLoop();
        }
      },
    );
    return results;
  }

  /**
   * Delete a single object.
   */
  async deleteFile(
    fileKey: string,
    bucket?: StorageBucketTarget,
  ): Promise<void> {
    if (this.usesRemoteStorage) {
      await this.remote().delete(fileKey, bucket);
      // Clean up local cache best-effort without failing the remote delete.
      try {
        await this.deleteFileFromLocal(fileKey);
      } catch {}
      return;
    } else {
      return await this.deleteFileFromLocal(fileKey, bucket);
    }
  }

  /**
   * Delete multiple objects using batched remote deletes (up to 1,000 keys per
   * request) or bounded concurrency fallback, followed by silent bounded local
   * cache cleanup and a single redacted summary log entry. Propagates partial
   * remote failures accurately in the returned result.
   */
  async deleteFiles(
    fileKeys: string[],
    bucket?: StorageBucketTarget,
  ): Promise<StorageDeleteFilesResult> {
    if (fileKeys.length === 0) {
      return { total: 0, succeeded: 0, failed: 0 };
    }

    const startedAt = Date.now();
    let succeeded = 0;
    let failed = 0;
    const failedKeys: string[] = [];
    const errorCodeSet = new Set<string>();

    const recordSafeErrorCodes = (codes?: readonly string[]) => {
      if (!codes) return;
      for (const code of codes) {
        errorCodeSet.add(safeStorageCode(code) ?? 'UNKNOWN');
      }
    };

    if (this.usesRemoteStorage) {
      const remote = this.remote();
      if (typeof remote.deleteMany === 'function') {
        for (
          let offset = 0;
          offset < fileKeys.length;
          offset += REMOTE_DELETE_BATCH_SIZE
        ) {
          const chunk = fileKeys.slice(
            offset,
            offset + REMOTE_DELETE_BATCH_SIZE,
          );
          try {
            const batchResult = await remote.deleteMany(chunk, bucket);
            if (batchResult && typeof batchResult === 'object') {
              const normalizedDeleted = Math.max(
                0,
                Math.min(
                  chunk.length,
                  Math.trunc(batchResult.deletedCount ?? 0),
                ),
              );
              const normalizedFailed = Math.max(
                0,
                Math.trunc(batchResult.failedCount ?? 0),
                batchResult.failedKeys?.length ?? 0,
                chunk.length - normalizedDeleted,
              );
              succeeded += normalizedDeleted;
              failed += normalizedFailed;
              if (batchResult.failedKeys?.length) {
                failedKeys.push(...batchResult.failedKeys);
              }
              recordSafeErrorCodes(batchResult.errorCodes);
            } else {
              succeeded += chunk.length;
            }
          } catch (error) {
            failed += chunk.length;
            failedKeys.push(...chunk);
            errorCodeSet.add(extractSafeStorageErrorCode(error));
          }
          if (offset + REMOTE_DELETE_BATCH_SIZE < fileKeys.length) {
            await yieldEventLoop();
          }
        }
      } else {
        await forEachWithConcurrency(
          fileKeys,
          BULK_DELETE_CONCURRENCY,
          async (key, index) => {
            try {
              await remote.delete(key, bucket);
              succeeded += 1;
            } catch (error) {
              failed += 1;
              failedKeys.push(key);
              errorCodeSet.add(extractSafeStorageErrorCode(error));
            }
            if (index > 0 && index % BULK_EVENT_LOOP_YIELD_INTERVAL === 0) {
              await yieldEventLoop();
            }
          },
        );
      }

      let localCacheFailed = 0;
      const localCacheErrorCodeSet = new Set<string>();
      await forEachWithConcurrency(
        fileKeys,
        BULK_DELETE_CONCURRENCY,
        async (key, index) => {
          try {
            await this.deleteFileFromLocal(key, undefined, {
              silent: true,
            });
          } catch (error) {
            localCacheFailed += 1;
            localCacheErrorCodeSet.add(extractSafeStorageErrorCode(error));
          }
          if (index > 0 && index % BULK_EVENT_LOOP_YIELD_INTERVAL === 0) {
            await yieldEventLoop();
          }
        },
      );
      if (localCacheFailed > 0) {
        this.logger.warn(
          `Bulk delete local cache cleanup completed with failures: total=${fileKeys.length} failed=${localCacheFailed} errorCodes=${Array.from(localCacheErrorCodeSet).join(',') || 'UNKNOWN'}`,
        );
      }
    } else {
      await forEachWithConcurrency(
        fileKeys,
        BULK_DELETE_CONCURRENCY,
        async (key, index) => {
          try {
            await this.deleteFileFromLocal(key, bucket, { silent: true });
            succeeded += 1;
          } catch (error) {
            failed += 1;
            failedKeys.push(key);
            errorCodeSet.add(extractSafeStorageErrorCode(error));
          }
          if (index > 0 && index % BULK_EVENT_LOOP_YIELD_INTERVAL === 0) {
            await yieldEventLoop();
          }
        },
      );
    }

    const errorCodes = Array.from(errorCodeSet);
    const durationMs = Date.now() - startedAt;
    if (failed > 0) {
      this.logger.warn(
        `Bulk delete completed with failures: total=${fileKeys.length} succeeded=${succeeded} failed=${failed} errorCodes=${errorCodes.join(',') || 'none'} durationMs=${durationMs}`,
      );
    } else {
      this.logger.log(
        `Bulk delete completed: total=${fileKeys.length} succeeded=${succeeded} failed=0 durationMs=${durationMs}`,
      );
    }

    return {
      total: fileKeys.length,
      succeeded,
      failed,
      ...(failedKeys.length > 0 ? { failedKeys } : {}),
      ...(errorCodes.length > 0 ? { errorCodes } : {}),
    };
  }

  /**
   * 使用自定义文件键上传文件
   * @param file 文件对象
   * @param customKey 自定义文件键路径
   * @param bucket 远端对象目标
   * @param req 请求对象，用于获取区域信息
   * @returns
   */
  async uploadFileWithCustomKey(
    file: Express.Multer.File,
    customKey: string,
    bucket?: StorageBucketTarget,
    req?: unknown,
  ): Promise<CreateFileResponseDto> {
    this.logger.debug(
      `当前存储策略：${this.usesRemoteStorage ? 'EXTERNAL' : 'LOCAL'}`,
    );
    if (this.usesRemoteStorage) {
      return await this.uploadFileToRemoteWithCustomKey(
        file,
        customKey,
        bucket,
        req,
      );
    } else {
      return await this.uploadFileToLocalWithCustomKey(
        file,
        customKey,
        bucket,
        req,
      );
    }
  }

  /**
   * 生成基于当前日期的文件夹路径
   * @returns 格式为 YYYY/MM/DD 的路径字符串
   */
  private generateDatePath(): string {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');

    return `${year}/${month}/${day}`;
  }

  /**
   * Generate a date-partitioned object key using a random UUID and an
   * allowlisted lowercase extension only so original filenames (which may
   * contain emails, phone numbers, or numeric pseudo-extensions) are never
   * embedded in storage keys.
   */
  private generateFileKey(originalName?: string): string {
    const datePath = this.generateDatePath();
    const safeExt = extractAllowedStorageExtension(originalName);
    return normalizeStorageKey(`${datePath}/${uuidv4()}${safeExt}`);
  }

  private localVisibility(target?: StorageBucketTarget): StorageVisibility {
    if (typeof target === 'string') {
      return target === 'public' ? 'public' : 'private';
    }
    return target?.visibility ?? 'private';
  }

  private localWriteKey(fileKey: string, target?: StorageBucketTarget): string {
    return localStorageKey(fileKey, this.localVisibility(target));
  }

  private localObjectKeys(
    fileKey: string,
    target?: StorageBucketTarget,
  ): string[] {
    const normalizedKey = normalizeStorageKey(fileKey);
    if (this.usesRemoteStorage) return [normalizedKey];
    if (
      normalizedKey.startsWith(`${LOCAL_PUBLIC_NAMESPACE}/`) ||
      normalizedKey.startsWith(`${LOCAL_PRIVATE_NAMESPACE}/`)
    ) {
      return [normalizedKey];
    }
    // Prefer the v1 namespace, then fall back to a legacy unprefixed object.
    return [this.localWriteKey(normalizedKey, target), normalizedKey];
  }

  private async findLocalObjectPath(
    fileKey: string,
    target?: StorageBucketTarget,
  ): Promise<string | null> {
    for (const candidateKey of this.localObjectKeys(fileKey, target)) {
      const candidatePath = resolveStoragePath(
        this.localStoragePath,
        candidateKey,
      );
      try {
        await assertReadableStoragePath(this.localStoragePath, candidatePath);
        return candidatePath;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    return null;
  }

  private localMultipartDirectory(uploadId: string): string {
    if (!/^[a-f0-9-]{36}$/i.test(uploadId)) {
      throw new Error('Invalid local multipart upload id');
    }
    return resolveStoragePath(this.localStoragePath, `.multipart/${uploadId}`);
  }

  public publicAssetUrl(
    fileKey: string,
    baseUrl?: string | null,
  ): string | null {
    if (!this.usesRemoteStorage) {
      if (
        normalizeStorageKey(fileKey).startsWith(`${LOCAL_PRIVATE_NAMESPACE}/`)
      ) {
        return null;
      }
      // LOCAL mode must never inherit a stale managed CDN base URL.
      const base = this.localApiBaseUrl();
      return `${base}/uploads/${publicStorageUrlPath(fileKey)}`;
    }
    return this.remote().publicAssetUrl(fileKey, undefined, baseUrl);
  }

  private getFileUrl(
    fileKey: string,
    req?: unknown,
    bucket?: StorageBucketTarget,
  ): string {
    if (this.usesRemoteStorage) {
      return this.remote().objectUrl(fileKey, bucket);
    }
    const normalizedKey = normalizeStorageKey(fileKey);
    if (!normalizedKey.startsWith(`${LOCAL_PUBLIC_NAMESPACE}/`)) return '';
    return `${this.localApiBaseUrl()}/uploads/${publicStorageUrlPath(normalizedKey)}`;
  }

  private localApiBaseUrl(explicitBaseUrl?: string | null): string {
    const configuredBaseUrl =
      explicitBaseUrl ||
      process.env.SELF_HOST_PUBLIC_API_URL ||
      process.env.NEXT_PUBLIC_API_URL;
    if (configuredBaseUrl?.trim()) {
      return configuredBaseUrl.trim().replace(/\/+$/, '');
    }
    return '';
  }

  /**
   * 上传文件到本地存储
   * @param file
   * @param req 请求对象，用于获取区域信息
   * @returns
   */
  private async uploadFileToLocal(
    file: Express.Multer.File,
    bucket?: StorageBucketTarget,
    req?: unknown,
  ): Promise<CreateFileResponseDto> {
    this.logger.log('准备上传文件到本地存储');

    const fileKey = this.localWriteKey(
      this.generateFileKey(file?.originalname),
      bucket,
    );
    try {
      await this.writeLocalFileAtomically(fileKey, file.buffer);
      this.logger.log(
        `Uploaded object to local storage: ${redactStorageKeyForLog(fileKey)}`,
      );

      return {
        name: file.originalname,
        size: file.size,
        type: file.originalname?.split('.')?.pop() || 'gpx',
        url: this.getFileUrl(fileKey, req, bucket),
        fileKey: fileKey,
      };
    } catch (err) {
      this.logger.error(
        `[uploadFileToLocal] Failed to upload object to local storage (${formatStorageErrorForLog(err)})`,
      );
      throw toStorageBusinessException(err);
    }
  }

  /**
   * Upload a file to local storage under an explicit custom key.
   */
  private async uploadFileToLocalWithCustomKey(
    file: Express.Multer.File,
    customKey: string,
    bucket?: StorageBucketTarget,
    req?: unknown,
  ): Promise<CreateFileResponseDto> {
    this.logger.log(
      `Uploading object to local storage with custom key: ${redactStorageKeyForLog(customKey)}`,
    );

    try {
      const normalizedKey = this.localWriteKey(customKey, bucket);
      await this.writeLocalFileAtomically(normalizedKey, file.buffer);
      this.logger.log(
        `Uploaded object to local storage: ${redactStorageKeyForLog(normalizedKey)}`,
      );

      return {
        name: file.originalname,
        size: file.size,
        type: file.originalname?.split('.')?.pop() || 'gpx',
        url: this.getFileUrl(normalizedKey, req, bucket),
        fileKey: normalizedKey,
      };
    } catch (err) {
      this.logger.error(
        `[uploadFileToLocalWithCustomKey] Failed to upload object with custom key (${formatStorageErrorForLog(err)})`,
      );
      throw toStorageBusinessException(err);
    }
  }

  /**
   * Download an object from local storage.
   */
  private async downloadFileFromLocal(
    fileKey: string,
    bucket?: StorageBucketTarget,
  ): Promise<Buffer> {
    try {
      const fullPath = await this.findLocalObjectPath(fileKey, bucket);
      if (!fullPath) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.STORAGE_FILE_NOT_FOUND,
          message: 'SELF_HOST_STORAGE_FILE_NOT_FOUND',
        });
      }
      return await fsp.readFile(fullPath);
    } catch (err) {
      if (err instanceof BusinessException) {
        throw err;
      }
      this.logger.error(
        `[downloadFileFromLocal] Failed to read local object ${redactStorageKeyForLog(fileKey)} (${formatStorageErrorForLog(err)})`,
      );
      throw toStorageBusinessException(err);
    }
  }

  /**
   * Delete an object from local storage or the local cache directory.
   */
  private async deleteFileFromLocal(
    fileKey: string,
    bucket?: StorageBucketTarget,
    options?: { silent?: boolean },
  ): Promise<void> {
    try {
      for (const candidateKey of this.localObjectKeys(fileKey, bucket)) {
        const fullPath = resolveStoragePath(
          this.localStoragePath,
          candidateKey,
        );
        try {
          await assertReadableStoragePath(this.localStoragePath, fullPath);
          await fsp.unlink(fullPath);
          if (!options?.silent) {
            this.logger.debug(
              `Deleted local object: ${redactStorageKeyForLog(candidateKey)}`,
            );
          }
        } catch (candidateErr) {
          if ((candidateErr as NodeJS.ErrnoException)?.code === 'ENOENT') {
            continue;
          }
          throw candidateErr;
        }
      }
    } catch (err) {
      if (!options?.silent) {
        this.logger.error(
          `Failed to delete local object: ${redactStorageKeyForLog(fileKey)} (${formatStorageErrorForLog(err)})`,
        );
      }
      throw toStorageBusinessException(err);
    }
  }

  private async uploadFileToRemote(
    file: Express.Multer.File,
    bucket?: StorageBucketTarget,
    req?: unknown,
    options?: StorageUploadOptions,
  ): Promise<CreateFileResponseDto> {
    const fileKey = this.generateFileKey(file?.originalname);
    // Remote storage is authoritative; only return the key after durability is confirmed.
    await this.remote().upload({
      fileKey,
      body: file.buffer,
      contentType: file.mimetype,
      contentLength: file.size,
      target: bucket,
    });

    if (!options?.skipLocalCache) {
      // Local cache write failures must not fail a durable remote upload.
      try {
        await this.writeLocalCacheAtomically(fileKey, file.buffer);
      } catch (error) {
        this.logger.warn(
          `Remote upload succeeded, but local cache write failed for ${redactStorageKeyForLog(fileKey)} (${formatStorageErrorForLog(error)})`,
        );
      }
    }

    return {
      name: file.originalname,
      size: file.size,
      type: file.originalname?.split('.')?.pop() || 'gpx',
      url: this.getFileUrl(fileKey, req, bucket),
      fileKey: fileKey,
    };
  }

  private async uploadFileToRemoteWithCustomKey(
    file: Express.Multer.File,
    customKey: string,
    bucket?: StorageBucketTarget,
    req?: unknown,
  ): Promise<CreateFileResponseDto> {
    const normalizedKey = normalizeStorageKey(customKey);
    await this.remote().upload({
      fileKey: normalizedKey,
      body: file.buffer,
      contentType: file.mimetype,
      contentLength: file.size,
      target: bucket,
    });

    try {
      await this.writeLocalCacheAtomically(normalizedKey, file.buffer);
    } catch (error) {
      this.logger.warn(
        `Remote upload succeeded, but local cache write failed for ${redactStorageKeyForLog(normalizedKey)} (${formatStorageErrorForLog(error)})`,
      );
    }

    return {
      name: file.originalname,
      size: file.size,
      type: file.originalname?.split('.')?.pop() || 'gpx',
      url: this.getFileUrl(normalizedKey, req, bucket),
      fileKey: normalizedKey,
    };
  }

  private async writeLocalCacheAtomically(
    fileKey: string,
    buffer: Buffer,
  ): Promise<void> {
    await this.writeLocalFileAtomically(fileKey, buffer);
  }

  private async writeLocalFileAtomically(
    fileKey: string,
    buffer: Buffer,
  ): Promise<string> {
    const fullPath = resolveStoragePath(this.localStoragePath, fileKey);
    await ensureSecureStorageParent(this.localStoragePath, fullPath);
    const stagingPath = `${fullPath}.${process.pid}.${uuidv4()}.tmp`;
    let handle: Awaited<ReturnType<typeof fsp.open>> | undefined;
    try {
      handle = await fsp.open(stagingPath, 'wx', 0o600);
      await handle.writeFile(buffer);
      await handle.sync();
      await handle.close();
      handle = undefined;
      await fsp.rename(stagingPath, fullPath);
      await this.syncDirectory(path.dirname(fullPath));
      return fullPath;
    } finally {
      await handle?.close().catch(() => undefined);
      await fsp.unlink(stagingPath).catch(() => undefined);
    }
  }

  private async copySourceFileAtomically(
    fileKey: string,
    sourcePath: string,
  ): Promise<void> {
    const fullPath = resolveStoragePath(this.localStoragePath, fileKey);
    await ensureSecureStorageParent(this.localStoragePath, fullPath);
    const stagingPath = `${fullPath}.${process.pid}.${uuidv4()}.tmp`;
    try {
      await pipeline(
        fs.createReadStream(sourcePath),
        fs.createWriteStream(stagingPath, { flags: 'wx', mode: 0o600 }),
      );
      const handle = await fsp.open(stagingPath, 'r');
      try {
        await handle.sync();
      } finally {
        await handle.close();
      }
      await fsp.rename(stagingPath, fullPath);
      await this.syncDirectory(path.dirname(fullPath));
    } finally {
      await fsp.unlink(stagingPath).catch(() => undefined);
    }
  }

  private async syncDirectory(directory: string): Promise<void> {
    let handle: Awaited<ReturnType<typeof fsp.open>> | undefined;
    try {
      handle = await fsp.open(directory, 'r');
      await handle.sync();
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (!['EINVAL', 'ENOTSUP', 'EISDIR', 'EPERM'].includes(code ?? '')) {
        throw error;
      }
    } finally {
      await handle?.close().catch(() => undefined);
    }
  }

  private async writeBufferFully(
    handle: Awaited<ReturnType<typeof fsp.open>>,
    buffer: Buffer,
  ): Promise<void> {
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesWritten } = await handle.write(
        buffer,
        offset,
        buffer.length - offset,
      );
      if (bytesWritten <= 0) {
        throw new Error('Local storage write made no forward progress');
      }
      offset += bytesWritten;
    }
  }

  private async downloadFileFromRemote(
    fileKey: string,
    bucket?: StorageBucketTarget,
  ): Promise<Buffer> {
    try {
      const body = await this.remote().openReadStream(fileKey, bucket);
      const streamToBuffer = (stream: Readable): Promise<Buffer> => {
        return new Promise((resolve, reject) => {
          const chunks: Buffer[] = [];
          stream.on('data', (chunk: Buffer | string) => {
            chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
          });
          stream.on('end', () => resolve(Buffer.concat(chunks)));
          stream.on('error', reject);
        });
      };

      return await streamToBuffer(body);
    } catch (err) {
      this.logger.error(
        `Failed to download object from remote storage: ${redactStorageKeyForLog(fileKey)} (${formatStorageErrorForLog(err)})`,
      );
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: this.i18n.t('error.common.internal_server_error'),
      });
    }
  }

  private remote(): RemoteObjectStoragePort {
    if (!this.remoteStorage) {
      throw new Error('Managed remote object storage adapter is unavailable');
    }
    return this.remoteStorage;
  }

  async onModuleDestroy() {
    this.stopTempCleanupScheduler();
  }
}
