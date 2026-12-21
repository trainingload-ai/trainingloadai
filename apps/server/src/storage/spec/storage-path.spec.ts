import { describe, expect, it } from '@jest/globals';
import { promises as fsp } from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  ensureSecureStorageParent,
  localStorageKey,
  normalizeStorageKey,
  publicStoragePath,
  publicStorageUrlPath,
  redactStorageKeyForLog,
  resolveStoragePath,
  storageKeyToUrlPath,
} from '../storage-path';

describe('local storage path contract', () => {
  it('normalizes portable object keys without changing hierarchy', () => {
    expect(normalizeStorageKey('activity/42/record.parquet')).toBe(
      'activity/42/record.parquet',
    );
    expect(storageKeyToUrlPath('活动/晨跑 1.fit')).toBe(
      '%E6%B4%BB%E5%8A%A8/%E6%99%A8%E8%B7%91%201.fit',
    );
  });

  it.each([
    '',
    '.',
    '..',
    '../secret',
    'safe/../secret',
    '/absolute/path',
    'C:\\absolute\\path',
    'double//separator',
  ])('rejects unsafe key %j', (key) => {
    expect(() => normalizeStorageKey(key)).toThrow();
  });

  it('resolves a valid key beneath the configured root', () => {
    expect(resolveStoragePath('/data/uploads', 'activity/42.fit')).toBe(
      path.resolve('/data/uploads/activity/42.fit'),
    );
  });

  it('partitions new local objects by visibility', () => {
    expect(localStorageKey('activity/42.fit', 'private')).toBe(
      'private/activity/42.fit',
    );
    expect(localStorageKey('maps/42.png', 'public')).toBe('public/maps/42.png');
    expect(localStorageKey('public/maps/42.png', 'public')).toBe(
      'public/maps/42.png',
    );
    expect(() => localStorageKey('private/activity/42.fit', 'public')).toThrow(
      /conflicts/,
    );
  });

  it('maps only the public namespace to the static asset tree', () => {
    expect(publicStoragePath('/data/uploads')).toBe(
      path.resolve('/data/uploads/public'),
    );
    expect(publicStorageUrlPath('public/maps/活动 42.png')).toBe(
      'maps/%E6%B4%BB%E5%8A%A8%2042.png',
    );
    expect(publicStorageUrlPath('maps/42.png')).toBe('maps/42.png');
    expect(() => publicStorageUrlPath('private/42.fit')).toThrow(/conflicts/);
  });

  it('creates the same missing parent safely for concurrent local writes', async () => {
    const root = await fsp.mkdtemp(
      path.join(os.tmpdir(), 'storage-path-concurrency-'),
    );
    const target = path.join(root, 'private', '2026', '10', '25', 'file.fit');

    try {
      await expect(
        Promise.all(
          Array.from({ length: 32 }, () =>
            ensureSecureStorageParent(root, target),
          ),
        ),
      ).resolves.toHaveLength(32);
      await expect(fsp.lstat(path.dirname(target))).resolves.toMatchObject({});
    } finally {
      await fsp.rm(root, { recursive: true, force: true });
    }
  });

  it.each(['13800138000', 'runner13800138000', '138-0013-8000'])(
    'retains only a hash and allowlisted extension for %s',
    (name) => {
      expect(redactStorageKeyForLog(`private/2026/12/21/${name}.fit`)).toMatch(
        /^\[redacted:[0-9a-f]{8}\]\.fit$/,
      );
    },
  );

  it('redacts legacy PII keys, full paths, and new keys consistently for logs', () => {
    const emailKey =
      '2026/12/21/84468595-4a92-4e6c-819d-ffee5f8938fa-alice.runner@example.com_18456789012_ACTIVITY.fit';
    const phoneKey =
      '2026/12/21/4ba8ad39-ec4d-41ba-ac92-0d1ba99049ba-8613800138000_18456789013.fit';
    const localFullPath = `/data/cache/storage/private/${emailKey}`;
    const customPiiKey = 'users/alice@example.com/13800138000.gpx';
    const newKey = '2026/12/21/84468595-4a92-4e6c-819d-ffee5f8938fa.fit';

    const redactedEmail = redactStorageKeyForLog(emailKey);
    const redactedPhone = redactStorageKeyForLog(phoneKey);
    const redactedFullPath = redactStorageKeyForLog(localFullPath);
    const redactedCustom = redactStorageKeyForLog(customPiiKey);
    const redactedNew = redactStorageKeyForLog(newKey);

    expect(redactedEmail).toMatch(/^\[redacted:[0-9a-f]{8}\]\.fit$/);
    expect(redactedPhone).toMatch(/^\[redacted:[0-9a-f]{8}\]\.fit$/);
    expect(redactedFullPath).toMatch(/^\[redacted:[0-9a-f]{8}\]\.fit$/);
    expect(redactedCustom).toMatch(/^\[redacted:[0-9a-f]{8}\]\.gpx$/);
    expect(redactedNew).toMatch(/^\[redacted:[0-9a-f]{8}\]\.fit$/);

    const combined = [
      redactedEmail,
      redactedPhone,
      redactedFullPath,
      redactedCustom,
      redactedNew,
    ].join('\n');
    expect(combined).not.toContain('alice.runner@example.com');
    expect(combined).not.toContain('alice@example.com');
    expect(combined).not.toContain('8613800138000');
    expect(combined).not.toContain('13800138000');
    expect(combined).not.toContain('/data/cache/storage');
    expect(redactStorageKeyForLog('')).toBe('[redacted:empty]');
    expect(redactStorageKeyForLog('2026/12/21/backup.13800138000')).toMatch(
      /^\[redacted:[0-9a-f]{8}\]$/,
    );
    expect(
      redactStorageKeyForLog('2026/12/21/user@example.com.13800138000'),
    ).not.toContain('13800138000');
  });
});
