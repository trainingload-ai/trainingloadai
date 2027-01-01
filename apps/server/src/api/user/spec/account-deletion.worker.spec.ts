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
});
