import { describe, expect, it, jest } from '@jest/globals';
import { promises as fsp } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { StorageService } from '../storage.service';
import { BUSINESS_ERROR_CODE } from '@/filters/business-exception/business-exception.error.codes';
import type { RemoteObjectStoragePort } from '../remote-object-storage.port';

function remoteStorageMock(): jest.Mocked<RemoteObjectStoragePort> {
  return {
    upload: jest.fn(async () => undefined),
    createMultipart: jest.fn(async () => 'remote-upload'),
    uploadPart: jest.fn(async () => undefined),
    listParts: jest.fn(async () => []),
    completeMultipart: jest.fn(async () => undefined),
    abortMultipart: jest.fn(async () => undefined),
    storedFileSize: jest.fn(async () => null),
    openReadStream: jest.fn(),
    delete: jest.fn(async () => undefined),
    publicAssetUrl: jest.fn(() => null),
    objectUrl: jest.fn(() => 'https://storage.invalid/object'),
  };
}

async function createService(fileKey: string) {
  const localStoragePath = await fsp.mkdtemp(
    path.join(os.tmpdir(), 'storage-service-'),
  );
  const service = Object.create(StorageService.prototype) as Record<
    string,
    unknown
  >;
  const remoteStorage = remoteStorageMock();
  service.usesRemoteStorage = true;
  service.localStoragePath = localStoragePath;
  service.remoteStorage = remoteStorage;
  service.logger = {
    log: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  };
  service.generateFileKey = jest.fn(() => fileKey);

  return {
    service: service as unknown as StorageService,
    remoteStorage,
    localStoragePath,
    cleanup: () => fsp.rm(localStoragePath, { recursive: true, force: true }),
  };
}

async function createLocalMultipartService(fileKey: string) {
  const localStoragePath = await fsp.mkdtemp(
    path.join(os.tmpdir(), 'storage-multipart-'),
  );
  const service = Object.create(StorageService.prototype) as Record<
    string,
    unknown
  >;
  service.usesRemoteStorage = false;
  service.localStoragePath = localStoragePath;
  service.generateFileKey = jest.fn(() => fileKey);
  return {
    service: service as unknown as StorageService,
    localStoragePath,
    cleanup: () => fsp.rm(localStoragePath, { recursive: true, force: true }),
  };
}

async function createLocalService(fileKey: string) {
  const fixture = await createLocalMultipartService(fileKey);
  const internal = fixture.service as unknown as Record<string, unknown>;
  internal.logger = {
    log: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  };
  internal.i18n = { t: jest.fn(() => 'internal error') };
  return fixture;
}

const parquetFile = {
  buffer: Buffer.from('parquet-data'),
  originalname: 'activity_1785_records.parquet',
  mimetype: 'application/octet-stream',
  size: 12,
} as Express.Multer.File;

describe('StorageService remote durability boundary', () => {
  it('returns the generated key only after remote upload is durable', async () => {
    const fileKey = '2026/08/03/activity_1785_records.parquet';
    const { service, remoteStorage, localStoragePath, cleanup } =
      await createService(fileKey);
    let finishUpload!: () => void;
    const uploadFinished = new Promise<void>((resolve) => {
      finishUpload = resolve;
    });
    remoteStorage.upload.mockImplementationOnce(() => uploadFinished);

    try {
      let settled = false;
      const upload = service.uploadFile(parquetFile).finally(() => {
        settled = true;
      });
      await new Promise((resolve) => setImmediate(resolve));

      expect(settled).toBe(false);
      await expect(
        fsp.stat(path.join(localStoragePath, fileKey)),
      ).rejects.toMatchObject({ code: 'ENOENT' });

      finishUpload();
      await expect(upload).resolves.toMatchObject({ fileKey });
      await expect(
        fsp.readFile(path.join(localStoragePath, fileKey)),
      ).resolves.toEqual(parquetFile.buffer);
    } finally {
      await cleanup();
    }
  });

  it('propagates remote failures and does not return a key', async () => {
    const fileKey = '2026/08/03/failed.parquet';
    const { service, remoteStorage, localStoragePath, cleanup } =
      await createService(fileKey);
    const uploadError = new Error('remote unavailable');
    remoteStorage.upload.mockRejectedValueOnce(uploadError);

    try {
      await expect(service.uploadFile(parquetFile)).rejects.toBe(uploadError);
      await expect(
        fsp.stat(path.join(localStoragePath, fileKey)),
      ).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await cleanup();
    }
  });

  it('keeps the previous local cache when a custom-key upload fails', async () => {
    const fileKey = 'canonical/activity_1785_records.parquet';
    const { service, remoteStorage, localStoragePath, cleanup } =
      await createService(fileKey);
    const localPath = path.join(localStoragePath, fileKey);
    const previousContent = Buffer.from('previous-parquet');
    await fsp.mkdir(path.dirname(localPath), { recursive: true });
    await fsp.writeFile(localPath, previousContent);
    const uploadError = new Error('remote unavailable');
    remoteStorage.upload.mockRejectedValueOnce(uploadError);

    try {
      await expect(
        service.uploadFileWithCustomKey(parquetFile, fileKey),
      ).rejects.toBe(uploadError);
      await expect(fsp.readFile(localPath)).resolves.toEqual(previousContent);
    } finally {
      await cleanup();
    }
  });
});

describe('StorageService local multipart uploads', () => {
  it('stores replaceable chunks and assembles them in part order', async () => {
    const fileKey = '2026/09/14/garmin.zip';
    const { service, localStoragePath, cleanup } =
      await createLocalMultipartService(fileKey);
    const firstPath = path.join(localStoragePath, 'first.chunk');
    const secondPath = path.join(localStoragePath, 'second.chunk');
    await fsp.writeFile(firstPath, 'first-');
    await fsp.writeFile(secondPath, 'second');

    try {
      const multipart = await service.createMultipartUpload(
        'garmin.zip',
        'private',
      );
      await service.uploadMultipartPartFromPath({
        ...multipart,
        partNumber: 2,
        filePath: secondPath,
        size: 6,
      });
      await service.uploadMultipartPartFromPath({
        ...multipart,
        partNumber: 1,
        filePath: firstPath,
        size: 6,
      });

      const parts = await service.listMultipartParts(multipart);
      expect(parts).toEqual([
        { partNumber: 1, size: 6 },
        { partNumber: 2, size: 6 },
      ]);
      await service.completeMultipartUpload({ ...multipart, parts });

      await expect(
        fsp.readFile(path.join(localStoragePath, multipart.fileKey), 'utf8'),
      ).resolves.toBe('first-second');
      expect(multipart.fileKey).toBe(`private/${fileKey}`);
      await expect(service.storedFileSize(multipart.fileKey)).resolves.toBe(12);
    } finally {
      await cleanup();
    }
  });
});

describe('StorageService local path boundary', () => {
  it.each(['../escape.bin', '/tmp/escape.bin', '..\\escape.bin'])(
    'rejects a custom key outside the configured root: %s',
    async (fileKey) => {
      const { service, cleanup } = await createLocalService('unused');

      try {
        await expect(
          service.uploadFileWithCustomKey(parquetFile, fileKey),
        ).rejects.toThrow();
      } finally {
        await cleanup();
      }
    },
  );

  it('rejects writes through a symlinked parent directory', async () => {
    const { service, localStoragePath, cleanup } =
      await createLocalService('unused');
    const outside = await fsp.mkdtemp(
      path.join(os.tmpdir(), 'storage-outside-'),
    );
    await fsp.mkdir(path.join(localStoragePath, 'private'));
    await fsp.symlink(
      outside,
      path.join(localStoragePath, 'private', 'redirect'),
    );

    try {
      await expect(
        service.uploadFileWithCustomKey(
          parquetFile,
          'redirect/escaped.parquet',
        ),
      ).rejects.toThrow();
      await expect(
        fsp.stat(path.join(outside, 'escaped.parquet')),
      ).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await cleanup();
      await fsp.rm(outside, { recursive: true, force: true });
    }
  });

  it('rejects reads through a symlinked file', async () => {
    const { service, localStoragePath, cleanup } =
      await createLocalService('unused');
    const outside = await fsp.mkdtemp(
      path.join(os.tmpdir(), 'storage-outside-'),
    );
    const outsideFile = path.join(outside, 'private.txt');
    await fsp.writeFile(outsideFile, 'private');
    await fsp.symlink(outsideFile, path.join(localStoragePath, 'linked.txt'));

    try {
      await expect(service.getFileWithKey('linked.txt')).rejects.toMatchObject({
        response: { code: BUSINESS_ERROR_CODE.STORAGE_INVALID_PATH },
      });
    } finally {
      await cleanup();
      await fsp.rm(outside, { recursive: true, force: true });
    }
  });

  it.each([
    ['ENOSPC', BUSINESS_ERROR_CODE.STORAGE_NO_SPACE],
    ['EDQUOT', BUSINESS_ERROR_CODE.STORAGE_NO_SPACE],
    ['EACCES', BUSINESS_ERROR_CODE.STORAGE_NOT_WRITABLE],
    ['EROFS', BUSINESS_ERROR_CODE.STORAGE_NOT_WRITABLE],
  ])(
    'reports %s with a stable storage error code',
    async (errno, expectedCode) => {
      const { service, cleanup } = await createLocalService('unused');
      const internal = service as unknown as Record<string, unknown>;
      internal.writeLocalFileAtomically = jest.fn(async () => {
        throw Object.assign(new Error(errno), { code: errno });
      });

      try {
        await expect(service.uploadFile(parquetFile)).rejects.toMatchObject({
          response: { code: expectedCode },
        });
      } finally {
        await cleanup();
      }
    },
  );

  it('stores default uploads privately without publishing a static URL', async () => {
    const fileKey = '2026/10/17/activity.parquet';
    const { service, localStoragePath, cleanup } =
      await createLocalService(fileKey);
    try {
      const result = await service.uploadFile(parquetFile);
      expect(result).toMatchObject({
        fileKey: `private/${fileKey}`,
        url: '',
      });
      await expect(
        fsp.readFile(path.join(localStoragePath, result.fileKey)),
      ).resolves.toEqual(parquetFile.buffer);
      await expect(service.getFileWithKey(fileKey)).resolves.toEqual(
        parquetFile.buffer,
      );
    } finally {
      await cleanup();
    }
  });

  it('publishes only explicit public uploads from the public namespace', async () => {
    const { service, localStoragePath, cleanup } =
      await createLocalService('unused');
    try {
      const result = await service.uploadFileWithCustomKey(
        parquetFile,
        'maps/activity 42.png',
        'public',
      );
      expect(result).toMatchObject({
        fileKey: 'public/maps/activity 42.png',
        url: '/uploads/maps/activity%2042.png',
      });
      expect(service.publicAssetUrl('maps/activity 42.png')).toBe(
        '/uploads/maps/activity%2042.png',
      );
      expect(
        service.publicAssetUrl(
          'maps/activity 42.png',
          'https://stale-r2.example',
        ),
      ).toBe('/uploads/maps/activity%2042.png');
      expect(service.publicAssetUrl('private/activity.fit')).toBeNull();
      await expect(
        fsp.readFile(path.join(localStoragePath, result.fileKey)),
      ).resolves.toEqual(parquetFile.buffer);
      await expect(
        service.getFileWithKey('maps/activity 42.png', 'public'),
      ).resolves.toEqual(parquetFile.buffer);
      await service.deleteFile('maps/activity 42.png', 'public');
      await expect(
        fsp.stat(path.join(localStoragePath, result.fileKey)),
      ).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await cleanup();
    }
  });

  it('keeps legacy unprefixed local objects readable during upgrades', async () => {
    const { service, localStoragePath, cleanup } =
      await createLocalService('unused');
    const legacyKey = '2025/01/01/legacy.fit';
    const legacyPath = path.join(localStoragePath, legacyKey);
    await fsp.mkdir(path.dirname(legacyPath), { recursive: true });
    await fsp.writeFile(legacyPath, 'legacy');
    try {
      await expect(service.getFileWithKey(legacyKey)).resolves.toEqual(
        Buffer.from('legacy'),
      );
    } finally {
      await cleanup();
    }
  });
});

describe('StorageService provider initialization', () => {
  it('does not require a remote adapter in LOCAL mode', async () => {
    const localStoragePath = await fsp.mkdtemp(
      path.join(os.tmpdir(), 'storage-constructor-'),
    );
    const configService = {
      get: jest.fn((key: string) => {
        if (key === 'STORAGE_STRATEGY') return 'LOCAL';
        if (key === 'LOCAL_STORAGE_PATH') return localStoragePath;
        return undefined;
      }),
    };

    try {
      const service = new StorageService(
        configService as never,
        { t: jest.fn(() => 'internal error') } as never,
      );
      expect(
        (service as unknown as Record<string, unknown>).remoteStorage,
      ).toBeUndefined();
      await expect(
        fsp.stat(path.join(localStoragePath, 'public')),
      ).resolves.toMatchObject({});
      await expect(
        fsp.stat(path.join(localStoragePath, 'private')),
      ).resolves.toMatchObject({});
      await service.onModuleDestroy();
    } finally {
      await fsp.rm(localStoragePath, { recursive: true, force: true });
    }
  });

  it('fails fast when external storage lacks a Managed adapter', () => {
    const configService = {
      get: jest.fn((key: string) => {
        if (key === 'STORAGE_STRATEGY') return 'REMOTE';
        return undefined;
      }),
    };

    expect(
      () =>
        new StorageService(
          configService as never,
          { t: jest.fn(() => 'internal error') } as never,
        ),
    ).toThrow('requires a Managed storage adapter');
  });
});

describe('StorageService PII redaction, skipLocalCache, and bounded bulk operations', () => {
  function serializeLoggerArg(arg: unknown, depth = 0): string {
    if (depth > 4) return '[max-depth]';
    if (arg instanceof Error) {
      return JSON.stringify({
        name: arg.name,
        message: arg.message,
        stack: arg.stack,
        code: (arg as { code?: unknown }).code,
        cause: arg.cause ? serializeLoggerArg(arg.cause, depth + 1) : undefined,
      });
    }
    if (arg && typeof arg === 'object') {
      try {
        return JSON.stringify(arg);
      } catch {
        return String(arg);
      }
    }
    return String(arg);
  }

  function serializeAllLoggerCalls(logger: {
    log: jest.Mock;
    warn: jest.Mock;
    error: jest.Mock;
    debug: jest.Mock;
  }): string {
    return [
      ...logger.log.mock.calls,
      ...logger.warn.mock.calls,
      ...logger.error.mock.calls,
      ...logger.debug.mock.calls,
    ]
      .flat()
      .map((arg) => serializeLoggerArg(arg))
      .join('\n');
  }

  it('generates UUID-only file keys with allowlisted extensions and rejects numeric phone pseudo-extensions', async () => {
    const { service, cleanup } = await createLocalService('unused');
    const internal = service as unknown as {
      generateFileKey: (originalName?: string) => string;
    };
    // Restore prototype method instead of fixture mock.
    internal.generateFileKey =
      StorageService.prototype['generateFileKey'].bind(service);

    try {
      const phoneKey = internal.generateFileKey('13800138000_activity.fit');
      const emailKey = internal.generateFileKey('user@example.com.fit');
      const upperExtKey = internal.generateFileKey(
        'nested/path/8613800138000_run.GPX',
      );
      const noExtKey = internal.generateFileKey('alice@example.com_raw');
      const numericPhoneExtKey = internal.generateFileKey('backup.13800138000');
      const emailPhoneExtKey = internal.generateFileKey(
        'user@example.com.13800138000',
      );
      const emailOnlyKey = internal.generateFileKey('alice@example.com');

      const uuidKeyPattern =
        /^\d{4}\/\d{2}\/\d{2}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.[a-z0-9]{1,16})?$/;

      expect(phoneKey).toMatch(uuidKeyPattern);
      expect(phoneKey.endsWith('.fit')).toBe(true);
      expect(phoneKey).not.toContain('13800138000');
      expect(phoneKey).not.toContain('activity');

      expect(emailKey).toMatch(uuidKeyPattern);
      expect(emailKey.endsWith('.fit')).toBe(true);
      expect(emailKey).not.toContain('user@example.com');
      expect(emailKey).not.toContain('example');

      expect(upperExtKey).toMatch(uuidKeyPattern);
      expect(upperExtKey.endsWith('.gpx')).toBe(true);
      expect(upperExtKey).not.toContain('8613800138000');

      expect(noExtKey).toMatch(uuidKeyPattern);
      expect(noExtKey).not.toContain('alice');

      expect(numericPhoneExtKey).toMatch(
        /^\d{4}\/\d{2}\/\d{2}\/[0-9a-f-]{36}$/,
      );
      expect(numericPhoneExtKey).not.toContain('13800138000');

      expect(emailPhoneExtKey).toMatch(/^\d{4}\/\d{2}\/\d{2}\/[0-9a-f-]{36}$/);
      expect(emailPhoneExtKey).not.toContain('13800138000');
      expect(emailPhoneExtKey).not.toContain('example');

      expect(emailOnlyKey).toMatch(/^\d{4}\/\d{2}\/\d{2}\/[0-9a-f-]{36}$/);
      expect(emailOnlyKey).not.toContain('.com');
    } finally {
      await cleanup();
    }
  });

  it('skips local cache writes when uploadFile is called with skipLocalCache: true', async () => {
    const fileKey = '2026/12/21/skip-cache.fit';
    const { service, remoteStorage, localStoragePath, cleanup } =
      await createService(fileKey);

    try {
      const result = await service.uploadFile(
        parquetFile,
        'private',
        undefined,
        {
          skipLocalCache: true,
        },
      );

      expect(result.fileKey).toBe(fileKey);
      expect(remoteStorage.upload).toHaveBeenCalledTimes(1);
      await expect(
        fsp.stat(path.join(localStoragePath, fileKey)),
      ).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await cleanup();
    }
  });

  it('batches 2,500 remote deletes into 3 deleteMany calls and logs a single redacted INFO summary', async () => {
    const { service, remoteStorage, localStoragePath, cleanup } =
      await createService('unused');
    const deleteMany = jest.fn(async () => undefined);
    remoteStorage.deleteMany = deleteMany;

    const keys = Array.from({ length: 2500 }, (_, index) =>
      index % 2 === 0
        ? `2026/12/21/uuid-${index}-user@example.com.fit`
        : `2026/12/21/uuid-${index}-13800138000.fit`,
    );

    // Seed several local cache files to verify silent bounded cleanup.
    for (const key of keys.slice(0, 5)) {
      const fullPath = path.join(localStoragePath, key);
      await fsp.mkdir(path.dirname(fullPath), { recursive: true });
      await fsp.writeFile(fullPath, 'cached');
    }

    try {
      const summary = await service.deleteFiles(keys, 'private');

      expect(summary).toEqual({
        total: 2500,
        succeeded: 2500,
        failed: 0,
      });
      expect(deleteMany).toHaveBeenCalledTimes(3);
      expect(deleteMany.mock.calls[0]?.[0]).toHaveLength(1000);
      expect(deleteMany.mock.calls[1]?.[0]).toHaveLength(1000);
      expect(deleteMany.mock.calls[2]?.[0]).toHaveLength(500);
      expect(remoteStorage.delete).not.toHaveBeenCalled();

      for (const key of keys.slice(0, 5)) {
        await expect(
          fsp.stat(path.join(localStoragePath, key)),
        ).rejects.toMatchObject({ code: 'ENOENT' });
      }

      const logger = (
        service as unknown as {
          logger: {
            log: jest.Mock;
            warn: jest.Mock;
            error: jest.Mock;
            debug: jest.Mock;
          };
        }
      ).logger;
      expect(logger.log).toHaveBeenCalledTimes(1);
      expect(String(logger.log.mock.calls[0]?.[0])).toContain(
        'total=2500 succeeded=2500 failed=0',
      );

      const allLogOutput = serializeAllLoggerCalls(logger);
      expect(allLogOutput).not.toContain('user@example.com');
      expect(allLogOutput).not.toContain('13800138000');
    } finally {
      await cleanup();
    }
  });

  it('propagates AccessDenied partial failures from deleteMany and logs redacted warning with errorCodes', async () => {
    const { service, remoteStorage, cleanup } = await createService('unused');
    const failedKey = '2026/12/21/uuid-1-alice@example.com_13800138000.fit';
    const okKey = '2026/12/21/uuid-2-ok.fit';
    remoteStorage.deleteMany = jest.fn(async () => ({
      deletedCount: 1,
      failedCount: 1,
      failedKeys: [failedKey],
      errorCodes: ['AccessDenied'],
    }));

    try {
      const result = await service.deleteFiles([failedKey, okKey], 'private');
      expect(result).toEqual({
        total: 2,
        succeeded: 1,
        failed: 1,
        failedKeys: [failedKey],
        errorCodes: ['AccessDenied'],
      });

      const logger = (
        service as unknown as {
          logger: {
            log: jest.Mock;
            warn: jest.Mock;
            error: jest.Mock;
            debug: jest.Mock;
          };
        }
      ).logger;
      expect(logger.log).not.toHaveBeenCalled();
      expect(logger.warn).toHaveBeenCalledTimes(1);
      const allLogs = serializeAllLoggerCalls(logger);
      expect(allLogs).toContain('succeeded=1 failed=1');
      expect(allLogs).toContain('AccessDenied');
      expect(allLogs).not.toContain('alice@example.com');
      expect(allLogs).not.toContain('13800138000');
    } finally {
      await cleanup();
    }
  });

  it('drops phone numbers and filenames supplied as storage codes and error names', async () => {
    const { service, remoteStorage, cleanup } = await createService('unused');
    const unsafe = [
      '13800138000',
      'runner13800138000',
      '138-0013-8000',
      'runner.fit',
    ];
    const logger = (
      service as unknown as {
        logger: Parameters<typeof serializeAllLoggerCalls>[0];
      }
    ).logger;
    try {
      remoteStorage.deleteMany = jest.fn(async () => ({
        deletedCount: 0,
        failedCount: 1,
        failedKeys: ['x.fit'],
        errorCodes: unsafe,
      }));
      const result = await service.deleteFiles(['x.fit']);
      expect(result.errorCodes).toEqual(['UNKNOWN']);
      for (const value of unsafe) {
        remoteStorage.deleteMany = jest.fn(async () => {
          throw Object.assign(new Error(value), { name: value, code: value });
        });
        expect((await service.deleteFiles(['x.fit'])).errorCodes).toEqual([
          'UNKNOWN',
        ]);
        expect(serializeAllLoggerCalls(logger)).not.toContain(value);
      }
    } finally {
      await cleanup();
    }
  });

  it('redacts PII from all logger arguments on remote download failure and logs remote download start at debug level', async () => {
    const legacyKey =
      '2026/12/21/uuid-alice.runner@example.com_13800138000.fit';
    const { service, remoteStorage, cleanup } = await createService(legacyKey);
    (service as unknown as Record<string, unknown>).i18n = {
      t: jest.fn(() => 'internal error'),
    };
    remoteStorage.openReadStream.mockRejectedValueOnce(
      Object.assign(new Error(`Stored file has no body: ${legacyKey}`), {
        code: 'NoSuchKey',
      }),
    );

    try {
      await expect(
        service.getFileWithKey(legacyKey, 'private'),
      ).rejects.toThrow();

      const logger = (
        service as unknown as {
          logger: {
            log: jest.Mock;
            warn: jest.Mock;
            error: jest.Mock;
            debug: jest.Mock;
          };
        }
      ).logger;
      // Remote download start is downgraded to debug (non-blocking #3).
      expect(logger.log).not.toHaveBeenCalled();
      expect(logger.debug).toHaveBeenCalledTimes(1);
      expect(logger.error).toHaveBeenCalledTimes(1);
      // Error logger must receive only a single redacted message, never a raw Error object with PII.
      expect(logger.error.mock.calls[0]).toHaveLength(1);
      const allLogs = serializeAllLoggerCalls(logger);
      expect(allLogs).toContain('code=NoSuchKey');
      expect(allLogs).not.toContain('alice.runner@example.com');
      expect(allLogs).not.toContain('13800138000');
    } finally {
      await cleanup();
    }
  });

  it('bounds fallback concurrency to <= 16 when remote adapter does not implement deleteMany', async () => {
    const { service, remoteStorage, cleanup } = await createService('unused');
    let active = 0;
    let peak = 0;
    remoteStorage.delete.mockImplementation(async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active -= 1;
    });

    const keys = Array.from(
      { length: 40 },
      (_, index) => `2026/12/21/key-${index}.fit`,
    );

    try {
      await service.deleteFiles(keys);
      expect(remoteStorage.delete).toHaveBeenCalledTimes(40);
      expect(peak).toBeLessThanOrEqual(16);
      expect(peak).toBeGreaterThan(1);
    } finally {
      await cleanup();
    }
  });

  it('downgrades single local delete logs to debug and redacts PII keys', async () => {
    const legacyKey = '2026/12/21/uuid-alice@example.com_13800138000.fit';
    const { service, localStoragePath, cleanup } =
      await createLocalService(legacyKey);
    const fullPath = path.join(localStoragePath, 'private', legacyKey);
    await fsp.mkdir(path.dirname(fullPath), { recursive: true });
    await fsp.writeFile(fullPath, 'fit');

    try {
      await service.deleteFile(legacyKey, 'private');

      const logger = (
        service as unknown as {
          logger: { log: jest.Mock; debug: jest.Mock };
        }
      ).logger;
      expect(logger.log).not.toHaveBeenCalled();
      expect(logger.debug).toHaveBeenCalledTimes(1);
      const debugLine = String(logger.debug.mock.calls[0]?.[0]);
      expect(debugLine).not.toContain('alice@example.com');
      expect(debugLine).not.toContain('13800138000');
      expect(debugLine).toContain('[redacted:');
    } finally {
      await cleanup();
    }
  });

  it('bounds uploadFiles and getFilesWithKey concurrency to <= 8 while preserving order', async () => {
    const { service, cleanup } = await createService('unused');
    const internal = service as unknown as {
      uploadFile: jest.Mock;
      getFileWithKey: jest.Mock;
    };

    let activeUploads = 0;
    let peakUploads = 0;
    internal.uploadFile = jest.fn(async (file: Express.Multer.File) => {
      activeUploads += 1;
      peakUploads = Math.max(peakUploads, activeUploads);
      await new Promise((resolve) => setTimeout(resolve, 2));
      activeUploads -= 1;
      return {
        name: file.originalname,
        size: file.size,
        type: 'fit',
        url: '',
        fileKey: `key/${file.originalname}`,
      };
    });

    let activeDownloads = 0;
    let peakDownloads = 0;
    internal.getFileWithKey = jest.fn(async (key: string) => {
      activeDownloads += 1;
      peakDownloads = Math.max(peakDownloads, activeDownloads);
      await new Promise((resolve) => setTimeout(resolve, 2));
      activeDownloads -= 1;
      return Buffer.from(key);
    });

    const files = Array.from({ length: 20 }, (_, i) => ({
      ...parquetFile,
      originalname: `file-${i}.fit`,
    })) as Express.Multer.File[];
    const keys = files.map((f) => `key/${f.originalname}`);

    try {
      const uploaded = await service.uploadFiles(files);
      expect(uploaded.map((entry) => entry.fileKey)).toEqual(keys);
      expect(peakUploads).toBeLessThanOrEqual(8);
      expect(peakUploads).toBeGreaterThan(1);

      const buffers = await service.getFilesWithKey(keys);
      expect(buffers.map((buf) => buf.toString('utf8'))).toEqual(keys);
      expect(peakDownloads).toBeLessThanOrEqual(8);
      expect(peakDownloads).toBeGreaterThan(1);
    } finally {
      await cleanup();
    }
  });

  it('suppresses per-item error logs during LOCAL silent bulk delete failures and emits one redacted summary warning', async () => {
    const { service, localStoragePath, cleanup } =
      await createLocalService('unused');
    const keys = Array.from({ length: 50 }, (_, index) =>
      index % 2 === 0
        ? `2026/12/21/uuid-${index}-alice@example.com.fit`
        : `2026/12/21/uuid-${index}-13800138000.fit`,
    );
    for (const key of keys) {
      const fullPath = path.join(localStoragePath, 'private', key);
      await fsp.mkdir(path.dirname(fullPath), { recursive: true });
      await fsp.writeFile(fullPath, 'fit');
    }
    const unlinkSpy = jest.spyOn(fsp, 'unlink').mockRejectedValue(
      Object.assign(new Error('EACCES: alice@example.com 13800138000'), {
        code: 'EACCES',
      }),
    );

    try {
      const result = await service.deleteFiles(keys, 'private');
      expect(result).toMatchObject({
        total: 50,
        succeeded: 0,
        failed: 50,
        errorCodes: ['SELF_HOST_STORAGE_NOT_WRITABLE'],
      });
      expect([...(result.failedKeys ?? [])].sort()).toEqual([...keys].sort());

      const logger = (
        service as unknown as {
          logger: Parameters<typeof serializeAllLoggerCalls>[0];
        }
      ).logger;
      expect(logger.error).not.toHaveBeenCalled();
      expect(logger.warn).toHaveBeenCalledTimes(1);
      const allLogs = serializeAllLoggerCalls(logger);
      expect(allLogs).toContain('total=50 succeeded=0 failed=50');
      expect(allLogs).toContain('SELF_HOST_STORAGE_NOT_WRITABLE');
      expect(allLogs).not.toContain('alice@example.com');
      expect(allLogs).not.toContain('13800138000');
    } finally {
      unlinkSpy.mockRestore();
      await cleanup();
    }
  });

  it('summarizes silent local cache cleanup failures during REMOTE bulk delete without per-item error log spam', async () => {
    const { service, remoteStorage, localStoragePath, cleanup } =
      await createService('unused');
    remoteStorage.deleteMany = jest.fn(async () => undefined);
    const keys = Array.from(
      { length: 40 },
      (_, index) =>
        `2026/12/21/uuid-${index}-runner13800138000@example.com.fit`,
    );
    for (const key of keys) {
      const fullPath = path.join(localStoragePath, key);
      await fsp.mkdir(path.dirname(fullPath), { recursive: true });
      await fsp.writeFile(fullPath, 'cached');
    }
    const unlinkSpy = jest.spyOn(fsp, 'unlink').mockRejectedValue(
      Object.assign(new Error('EACCES: runner13800138000@example.com'), {
        code: 'EACCES',
      }),
    );

    try {
      const result = await service.deleteFiles(keys, 'private');
      expect(result).toEqual({
        total: 40,
        succeeded: 40,
        failed: 0,
      });

      const logger = (
        service as unknown as {
          logger: Parameters<typeof serializeAllLoggerCalls>[0];
        }
      ).logger;
      expect(logger.error).not.toHaveBeenCalled();
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(logger.log).toHaveBeenCalledTimes(1);
      const allLogs = serializeAllLoggerCalls(logger);
      expect(allLogs).toContain('total=40 failed=40');
      expect(allLogs).toContain('SELF_HOST_STORAGE_NOT_WRITABLE');
      expect(allLogs).not.toContain('runner13800138000@example.com');
      expect(allLogs).not.toContain('13800138000');
    } finally {
      unlinkSpy.mockRestore();
      await cleanup();
    }
  });

  it('still logs a single redacted error and throws BusinessException on non-silent single local delete failure', async () => {
    const legacyKey = '2026/12/21/uuid-alice@example.com_13800138000.fit';
    const { service, localStoragePath, cleanup } =
      await createLocalService(legacyKey);
    const fullPath = path.join(localStoragePath, 'private', legacyKey);
    await fsp.mkdir(path.dirname(fullPath), { recursive: true });
    await fsp.writeFile(fullPath, 'fit');
    const unlinkSpy = jest.spyOn(fsp, 'unlink').mockRejectedValueOnce(
      Object.assign(new Error(`EACCES: ${legacyKey}`), {
        code: 'EACCES',
      }),
    );

    try {
      await expect(service.deleteFile(legacyKey, 'private')).rejects.toThrow(
        'SELF_HOST_STORAGE_NOT_WRITABLE',
      );
      const logger = (
        service as unknown as {
          logger: Parameters<typeof serializeAllLoggerCalls>[0];
        }
      ).logger;
      expect(logger.error).toHaveBeenCalledTimes(1);
      const allLogs = serializeAllLoggerCalls(logger);
      expect(allLogs).toContain('code=EACCES');
      expect(allLogs).not.toContain('alice@example.com');
      expect(allLogs).not.toContain('13800138000');
    } finally {
      unlinkSpy.mockRestore();
      await cleanup();
    }
  });
});
