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

async function createLocalMultipartService(fileKey?: string) {
  const localStoragePath = await fsp.mkdtemp(
    path.join(os.tmpdir(), 'storage-multipart-'),
  );
  const service = Object.create(StorageService.prototype) as Record<
    string,
    unknown
  >;
  service.usesRemoteStorage = false;
  service.localStoragePath = localStoragePath;
  if (fileKey) service.generateFileKey = jest.fn(() => fileKey);
  return {
    service: service as unknown as StorageService,
    localStoragePath,
    cleanup: () => fsp.rm(localStoragePath, { recursive: true, force: true }),
  };
}

async function createLocalService(fileKey?: string) {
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

describe('StorageService privacy and bounded deletion', () => {
  const logger = () => ({ log: jest.fn(), warn: jest.fn(), error: jest.fn() });

  it('preserves original metadata but only keeps known extensions on random keys', async () => {
    const { service, cleanup } = await createLocalService();
    const logs = logger();
    Object.assign(service, { logger: logs });
    try {
      for (const [originalname, ext] of [
        ['alice@example.com_12345.FIT', '.fit'],
        ['13800138000_ACTIVITY.fit', '.fit'],
        ['Alice Smith.parquet', '.parquet'],
        ['Alice.Smith', ''],
        ['activity.13800138000', ''],
        ['alice@example.com', ''],
      ]) {
        const { fileKey, name } = await service.uploadFile({
          ...parquetFile,
          originalname,
        });
        expect(name).toBe(originalname);
        expect(path.extname(fileKey)).toBe(ext);
        expect(path.basename(fileKey, ext)).toMatch(/^[a-f0-9-]{36}$/);
        await service.deleteFile(fileKey);
      }
      expect(
        JSON.stringify(Object.values(logs).map((log) => log.mock.calls)),
      ).not.toMatch(/alice|smith|13800138000/i);
    } finally {
      await cleanup();
    }
  });

  it('deletes legacy local keys silently and reports only aggregate failures', async () => {
    const { service, localStoragePath, cleanup } = await createLocalService();
    const logs = logger();
    Object.assign(service, { logger: logs });
    const keys = Array.from(
      { length: 17 },
      (_, i) => `alice@example.com_${i}.fit`,
    );
    try {
      for (const key of keys)
        await fsp.writeFile(path.join(localStoragePath, key), 'fit');
      await service.deleteFiles(keys, { silent: true });
      expect(await fsp.readdir(localStoragePath)).toEqual([]);
      expect(logs.warn).not.toHaveBeenCalled();
      await expect(
        service.deleteFiles(['../13800138000.fit', ...keys], { silent: true }),
      ).rejects.toThrow('total=18 failed=1');
      expect(logs.warn.mock.calls).toEqual([
        ['Storage deletion total=18 failed=1 cacheFailed=0'],
      ]);
      expect(logs.log).not.toHaveBeenCalled();
      expect(logs.error).not.toHaveBeenCalled();
    } finally {
      await cleanup();
    }
  });

  it('delegates the entire list to native bulk deletion and evicts cached copies even on partial failure', async () => {
    const { service, remoteStorage, localStoragePath, cleanup } =
      await createService('unused');
    const logs = logger();
    Object.assign(service, { logger: logs });
    const keys = Array.from({ length: 1001 }, (_, i) => `private-${i}.fit`);
    const options = { silent: true, bucketName: 'archive' };
    remoteStorage.deleteFiles = jest.fn(async () => undefined);
    try {
      await service.deleteFiles([], options);
      expect(remoteStorage.deleteFiles).not.toHaveBeenCalled();
      await fsp.writeFile(path.join(localStoragePath, keys[0]), 'cache');
      await service.deleteFiles(keys, options);
      expect(remoteStorage.deleteFiles).toHaveBeenCalledTimes(1);
      expect(remoteStorage.deleteFiles).toHaveBeenCalledWith(keys, options);
      expect(await fsp.readdir(localStoragePath)).toEqual([]);

      await fsp.writeFile(path.join(localStoragePath, keys[0]), 'cache');
      remoteStorage.deleteFiles.mockRejectedValueOnce(
        new Error('Storage deletion total=2 failed=1'),
      );
      await expect(
        service.deleteFiles(keys.slice(0, 2), 'public'),
      ).rejects.toThrow('total=2 failed=1');
      expect(remoteStorage.deleteFiles).toHaveBeenLastCalledWith(
        keys.slice(0, 2),
        'public',
      );
      expect(await fsp.readdir(localStoragePath)).toEqual([]);
      remoteStorage.deleteFiles.mockRejectedValueOnce(
        new Error('private-0.fit'),
      );
      await expect(
        service.deleteFiles(keys.slice(0, 1), options),
      ).rejects.toThrow('failed=unknown');
      expect(remoteStorage.delete).not.toHaveBeenCalled();
      expect(
        JSON.stringify(Object.values(logs).map((log) => log.mock.calls)),
      ).not.toContain('private-');
    } finally {
      await cleanup();
    }
  });

  it('caps remote concurrency, preserves bucket routing and finishes after errors', async () => {
    const { service, remoteStorage, localStoragePath, cleanup } =
      await createService('unused');
    const logs = logger();
    Object.assign(service, { logger: logs });
    const keys = Array.from({ length: 25 }, (_, i) => `13800138000_${i}.fit`);
    let active = 0;
    let peak = 0;
    remoteStorage.delete.mockImplementation(async (key) => {
      peak = Math.max(peak, ++active);
      await new Promise<void>((resolve) => setImmediate(resolve));
      active--;
      if (key === keys[0] || key === keys[15])
        throw new Error(`alice@example.com ${key}`);
    });
    try {
      for (const key of keys)
        await fsp.writeFile(path.join(localStoragePath, key), 'cached');
      await expect(
        service.deleteFiles(keys, { silent: true, bucketName: 'objects' }),
      ).rejects.toThrow('total=25 failed=2');
      expect(peak).toBeLessThanOrEqual(8);
      expect(remoteStorage.delete).toHaveBeenCalledTimes(keys.length);
      expect(remoteStorage.delete).toHaveBeenLastCalledWith(keys[24], {
        bucketName: 'objects',
      });
      expect((await fsp.readdir(localStoragePath)).sort()).toEqual(
        [keys[0], keys[15]].sort(),
      );
      expect(logs.warn.mock.calls).toEqual([
        ['Storage deletion total=25 failed=2 cacheFailed=0'],
      ]);
      logs.warn.mockClear();
      await fsp.mkdir(path.join(localStoragePath, 'alice@example.com'));
      await service.deleteFiles(['alice@example.com'], { silent: true });
      expect(remoteStorage.delete).toHaveBeenLastCalledWith(
        'alice@example.com',
        undefined,
      );
      expect(logs.warn.mock.calls).toEqual([
        ['Storage deletion total=1 failed=0 cacheFailed=1'],
      ]);
      expect(logs.log).not.toHaveBeenCalled();
      expect(logs.error).not.toHaveBeenCalled();
    } finally {
      await cleanup();
    }
  });
});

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
