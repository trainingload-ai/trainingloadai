import { beforeAll, describe, expect, it, jest } from '@jest/globals';

import { encryptAccountDeletionValue } from '../account-deletion-crypto';
import { AccountDeletionWorker } from '../account-deletion.worker';
import { registerAccountDeletionNotifier } from '../account-deletion-notifier.port';

type CompletionEmailJob = {
  notificationEmailCiphertext: string;
  notificationLocale: string | null;
};

type WorkerWithCompletionEmail = {
  sendCompletionEmail: (job: CompletionEmailJob) => Promise<void>;
};

describe('AccountDeletionWorker completion email', () => {
  beforeAll(() => {
    process.env.ACCOUNT_DELETION_SECRET = 'account-deletion-worker-test';
  });

  function createWorker(mailEnabled = true) {
    const mail = {
      notifyCompletion: jest.fn(async () => undefined),
    };
    const unregister = registerAccountDeletionNotifier(mail);
    const worker = new AccountDeletionWorker(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { isEnabled: jest.fn(() => mailEnabled) } as never,
      { beforeUserDeletion: jest.fn(async () => undefined) } as never,
    );
    return {
      mail,
      unregister,
      worker: worker as unknown as WorkerWithCompletionEmail,
    };
  }

  it('passes the stored locale to the localized completion email', async () => {
    const { mail, unregister, worker } = createWorker();

    await worker.sendCompletionEmail({
      notificationEmailCiphertext:
        encryptAccountDeletionValue('runner@example.com'),
      notificationLocale: 'de',
    });

    expect(mail.notifyCompletion).toHaveBeenCalledWith({
      email: 'runner@example.com',
      locale: 'de',
    });
    unregister();
  });

  it('propagates email failures so the persistent job can retry', async () => {
    const { mail, unregister, worker } = createWorker();
    mail.notifyCompletion.mockRejectedValueOnce(new Error('smtp unavailable'));

    await expect(
      worker.sendCompletionEmail({
        notificationEmailCiphertext:
          encryptAccountDeletionValue('runner@example.com'),
        notificationLocale: 'en',
      }),
    ).rejects.toThrow('smtp unavailable');
    unregister();
  });

  it('completes without attempting email when mail is disabled', async () => {
    const { mail, unregister, worker } = createWorker(false);

    await worker.sendCompletionEmail({
      notificationEmailCiphertext:
        encryptAccountDeletionValue('runner@example.com'),
      notificationLocale: 'en',
    });

    expect(mail.notifyCompletion).not.toHaveBeenCalled();
    unregister();
  });

  it('reaps exhausted expired running leases into MANUAL_REVIEW and increments attempts with max_attempts gate on claim', async () => {
    const queryRawUnsafe = jest
      .fn<(...args: unknown[]) => Promise<unknown[]>>()
      .mockResolvedValueOnce([
        {
          id: 'del-poison-1',
          resume_stage: 'DELETING_STORAGE',
          attempts: 10,
          max_attempts: 10,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'del-ok-1',
          user_id: 'user-del-1',
          subject_hash: 'hash-1',
          lock_token: 'tok-1',
          resume_stage: 'REVOKING_PROVIDERS',
        },
      ]);
    const worker = new AccountDeletionWorker(
      { $queryRawUnsafe: queryRawUnsafe } as never,
      { get: jest.fn(() => 300_000) } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { isEnabled: jest.fn(() => false) } as never,
      { beforeUserDeletion: jest.fn(async () => undefined) } as never,
    );

    const claimed = await (
      worker as unknown as { claim(batchSize: number): Promise<unknown[]> }
    ).claim(1);

    expect(queryRawUnsafe).toHaveBeenCalledTimes(2);
    const reapSql = String(queryRawUnsafe.mock.calls[0]?.[0] ?? '');
    expect(reapSql).toContain("SET status = 'MANUAL_REVIEW'");
    expect(reapSql).toContain('attempts + 1 >= COALESCE(max_attempts, $1)');
    expect(queryRawUnsafe.mock.calls[0]?.[1]).toBe(10);
    expect(queryRawUnsafe.mock.calls[0]?.[2]).toBe(
      'LEASE_EXPIRED_MAX_ATTEMPTS',
    );

    const claimSql = String(queryRawUnsafe.mock.calls[1]?.[0] ?? '');
    expect(claimSql).toContain('attempts < COALESCE(max_attempts, $4)');
    expect(claimSql).toContain('attempts + 1 < COALESCE(max_attempts, $4)');
    expect(claimSql).toContain('THEN j.attempts + 1');
    expect(claimed).toHaveLength(1);
  });

  it('aborts without purging or retrying when advance() detects a lost lease', async () => {
    const mail = { notifyCompletion: jest.fn(async () => undefined) };
    const unregister = registerAccountDeletionNotifier(mail);
    try {
      const updateMany = jest.fn(async () => ({ count: 0 }));
      const transaction = jest.fn();
      const beforeUserDeletion = jest.fn(async () => undefined);
      const deleteUsers = jest.fn(async () => ({ count: 1 }));
      const revokeAndDisconnect = jest.fn(async () => undefined);
      const collectStorageManifest = jest.fn(async () => ({
        private: [],
        public: [],
      }));

      const worker = new AccountDeletionWorker(
        {
          accountDeletionJob: {
            findFirst: jest.fn(async () => ({
              id: 'del-lease-lost-1',
              userId: 'user-stale-1',
              subjectHash: 'hash-stale-1',
              lockToken: 'tok-stale-1',
              resumeStage: 'REVOKING_PROVIDERS',
              attempts: 9,
              maxAttempts: 10,
              storageManifest: { private: [], public: [] },
              notificationEmailCiphertext:
                encryptAccountDeletionValue('runner@example.com'),
              notificationLocale: 'en',
            })),
            updateMany,
          },
          $transaction: transaction,
        } as never,
        { get: jest.fn(() => 300_000) } as never,
        { collectStorageManifest } as never,
        { revokeAndDisconnect } as never,
        { deleteFile: jest.fn(async () => undefined) } as never,
        { users: jest.fn(() => ({ deleteMany: deleteUsers })) } as never,
        { isEnabled: jest.fn(() => true) } as never,
        { beforeUserDeletion } as never,
      );

      await (
        worker as unknown as {
          process(claim: {
            id: string;
            userId: string | null;
            subjectHash: string;
            lockToken: string;
            resumeStage: string;
          }): Promise<void>;
        }
      ).process({
        id: 'del-lease-lost-1',
        userId: 'user-stale-1',
        subjectHash: 'hash-stale-1',
        lockToken: 'tok-stale-1',
        resumeStage: 'REVOKING_PROVIDERS',
      });

      expect(revokeAndDisconnect).toHaveBeenCalledTimes(1);
      // Only the advance() updateMany ran; retryOrEscalate() must NOT be called.
      expect(updateMany).toHaveBeenCalledTimes(1);
      expect(updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: 'del-lease-lost-1',
            lockToken: 'tok-stale-1',
            leaseExpiresAt: { gt: expect.any(Date) },
          }),
        }),
      );
      expect(collectStorageManifest).not.toHaveBeenCalled();
      expect(transaction).not.toHaveBeenCalled();
      expect(beforeUserDeletion).not.toHaveBeenCalled();
      expect(deleteUsers).not.toHaveBeenCalled();
      expect(mail.notifyCompletion).not.toHaveBeenCalled();
    } finally {
      unregister();
    }
  });

  it('aborts without deleting files or purging when persistManifest() detects a lost lease', async () => {
    const mail = { notifyCompletion: jest.fn(async () => undefined) };
    const unregister = registerAccountDeletionNotifier(mail);
    try {
      const updateMany = jest.fn(async () => ({ count: 0 }));
      const deleteFile = jest.fn(async () => undefined);
      const transaction = jest.fn();
      const beforeUserDeletion = jest.fn(async () => undefined);
      const deleteUsers = jest.fn(async () => ({ count: 1 }));

      const worker = new AccountDeletionWorker(
        {
          accountDeletionJob: {
            findFirst: jest.fn(async () => ({
              id: 'del-manifest-lost-1',
              userId: 'user-stale-2',
              subjectHash: 'hash-stale-2',
              lockToken: 'tok-stale-2',
              resumeStage: 'DELETING_STORAGE',
              attempts: 9,
              maxAttempts: 10,
              storageManifest: { private: [], public: [] },
              notificationEmailCiphertext:
                encryptAccountDeletionValue('runner@example.com'),
              notificationLocale: 'en',
            })),
            updateMany,
          },
          $transaction: transaction,
        } as never,
        { get: jest.fn(() => 300_000) } as never,
        {
          collectStorageManifest: jest.fn(async () => ({
            private: ['private/key-1'],
            public: [],
          })),
        } as never,
        { revokeAndDisconnect: jest.fn(async () => undefined) } as never,
        { deleteFile } as never,
        { users: jest.fn(() => ({ deleteMany: deleteUsers })) } as never,
        { isEnabled: jest.fn(() => true) } as never,
        { beforeUserDeletion } as never,
      );

      await (
        worker as unknown as {
          process(claim: {
            id: string;
            userId: string | null;
            subjectHash: string;
            lockToken: string;
            resumeStage: string;
          }): Promise<void>;
        }
      ).process({
        id: 'del-manifest-lost-1',
        userId: 'user-stale-2',
        subjectHash: 'hash-stale-2',
        lockToken: 'tok-stale-2',
        resumeStage: 'DELETING_STORAGE',
      });

      expect(updateMany).toHaveBeenCalledTimes(1);
      expect(deleteFile).not.toHaveBeenCalled();
      expect(transaction).not.toHaveBeenCalled();
      expect(beforeUserDeletion).not.toHaveBeenCalled();
      expect(deleteUsers).not.toHaveBeenCalled();
      expect(mail.notifyCompletion).not.toHaveBeenCalled();
    } finally {
      unregister();
    }
  });

  it('aborts inside purgeDatabase transaction when FOR UPDATE lease check misses, preventing user deletion, email, and retryOrEscalate', async () => {
    const mail = { notifyCompletion: jest.fn(async () => undefined) };
    const unregister = registerAccountDeletionNotifier(mail);
    try {
      const txQueryRawUnsafe = jest
        .fn<(...args: unknown[]) => Promise<unknown[]>>()
        .mockResolvedValueOnce([]);
      const outerUpdateMany = jest.fn(async () => ({ count: 1 }));
      const beforeUserDeletion = jest.fn(async () => undefined);
      const deleteUsers = jest.fn(async () => ({ count: 1 }));

      const worker = new AccountDeletionWorker(
        {
          accountDeletionJob: {
            findFirst: jest.fn(async () => ({
              id: 'del-purge-lost-1',
              userId: 'user-stale-3',
              subjectHash: 'hash-stale-3',
              lockToken: 'tok-stale-3',
              resumeStage: 'PURGING_DATABASE',
              attempts: 9,
              maxAttempts: 10,
              storageManifest: { private: [], public: [] },
              notificationEmailCiphertext:
                encryptAccountDeletionValue('runner@example.com'),
              notificationLocale: 'en',
            })),
            updateMany: outerUpdateMany,
          },
          $transaction: jest.fn(
            async (work: (tx: unknown) => Promise<unknown>) =>
              work({ $queryRawUnsafe: txQueryRawUnsafe }),
          ),
        } as never,
        { get: jest.fn(() => 300_000) } as never,
        {
          collectStorageManifest: jest.fn(async () => ({
            private: [],
            public: [],
          })),
        } as never,
        { revokeAndDisconnect: jest.fn(async () => undefined) } as never,
        { deleteFile: jest.fn(async () => undefined) } as never,
        { users: jest.fn(() => ({ deleteMany: deleteUsers })) } as never,
        { isEnabled: jest.fn(() => true) } as never,
        { beforeUserDeletion } as never,
      );

      await (
        worker as unknown as {
          process(claim: {
            id: string;
            userId: string | null;
            subjectHash: string;
            lockToken: string;
            resumeStage: string;
          }): Promise<void>;
        }
      ).process({
        id: 'del-purge-lost-1',
        userId: 'user-stale-3',
        subjectHash: 'hash-stale-3',
        lockToken: 'tok-stale-3',
        resumeStage: 'PURGING_DATABASE',
      });

      expect(txQueryRawUnsafe).toHaveBeenCalledTimes(1);
      const lockSql = String(txQueryRawUnsafe.mock.calls[0]?.[0] ?? '');
      expect(lockSql).toContain("status = 'PURGING_DATABASE'");
      expect(lockSql).toContain(
        "lease_expires_at > (NOW() AT TIME ZONE 'UTC')",
      );
      expect(lockSql).toContain('FOR UPDATE');
      expect(beforeUserDeletion).not.toHaveBeenCalled();
      expect(deleteUsers).not.toHaveBeenCalled();
      expect(mail.notifyCompletion).not.toHaveBeenCalled();
      expect(outerUpdateMany).not.toHaveBeenCalled();
    } finally {
      unregister();
    }
  });
});
