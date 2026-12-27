import { describe, expect, it, jest } from '@jest/globals';
import { AccountDeletionService } from '../account-deletion.service';

describe('AccountDeletionService userLocationContext synchronous cleanup', () => {
  it('deletes t_user_location_context inside the synchronous requestDeletion transaction', async () => {
    const previousSecret = process.env.ACCOUNT_DELETION_SECRET;
    process.env.ACCOUNT_DELETION_SECRET =
      'test-account-deletion-fixture-key-32bytes';
    try {
      const deleteLocationMany = jest.fn(async () => ({ count: 1 }));
      const tx = {
        $queryRaw: jest.fn(async () => [{ id: 'user-1' }]),
        accountDeletionJob: {
          findUnique: jest.fn(async () => null),
          findFirst: jest.fn(async () => null),
          create: jest.fn(async () => ({
            id: 'del-job-1',
            status: 'QUEUED',
            requestedAt: new Date('2026-12-24T12:00:00.000Z'),
          })),
        },
        t_user: {
          findUnique: jest.fn(async () => ({
            id: 'user-1',
            email: 'athlete@example.invalid',
            image: null,
            preferredLocale: 'en',
            accountDeletionRequestedAt: null,
          })),
          update: jest.fn(async () => ({})),
        },
        t_user_sessions: { deleteMany: jest.fn(async () => ({ count: 1 })) },
        oauthAccessToken: { deleteMany: jest.fn(async () => ({ count: 0 })) },
        oauthRefreshToken: { deleteMany: jest.fn(async () => ({ count: 0 })) },
        oauthConsent: { deleteMany: jest.fn(async () => ({ count: 0 })) },
        userLocationContext: { deleteMany: deleteLocationMany },
        t_user_verifications: {
          deleteMany: jest.fn(async () => ({ count: 0 })),
        },
        activity: { findMany: jest.fn(async () => []) },
        activitySource: { findMany: jest.fn(async () => []) },
        activityImportDraft: { findMany: jest.fn(async () => []) },
        userDataExportJob: { findMany: jest.fn(async () => []) },
        t_user_accounts: { findMany: jest.fn(async () => []) },
      };

      const prisma = {
        selfHostInstance: { findUnique: jest.fn(async () => null) },
        $transaction: jest.fn(async (work: (client: typeof tx) => unknown) =>
          work(tx),
        ),
      };
      const service = new AccountDeletionService(
        prisma as never,
        {
          assertDeletionAllowed: jest.fn(async () => undefined),
          snapshot: jest.fn(async () => ({})),
        } as never,
        { deleteAllForUser: jest.fn(async () => undefined) } as never,
        { emitAsync: jest.fn(async () => []) } as never,
        { listParquetPathsForUser: jest.fn(async () => []) } as never,
        {
          sourceObjects: () => ({ findMany: jest.fn(async () => []) }),
        } as never,
        {
          model: () => ({ findMany: jest.fn(async () => []) }),
        } as never,
        {
          users: (client?: typeof tx) => (client ?? tx).t_user,
          accounts: (client?: typeof tx) => (client ?? tx).t_user_accounts,
        } as never,
        { revokeLocalCredentials: jest.fn(async () => undefined) } as never,
        { listStorageKeysForUser: jest.fn(async () => []) } as never,
      );

      const res = await service.requestDeletion({
        userId: 'user-1',
        idempotencyKey: 'idem-delete-1',
        confirmation: {
          confirmPermanentDeletion: true,
          acknowledgeAsyncDeletion: true,
          acknowledgeExternalObligations: true,
        },
      });

      expect(res.accepted).toBe(true);
      expect(deleteLocationMany).toHaveBeenCalledTimes(1);
      expect(deleteLocationMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
      });
    } finally {
      if (previousSecret === undefined) {
        delete process.env.ACCOUNT_DELETION_SECRET;
      } else {
        process.env.ACCOUNT_DELETION_SECRET = previousSecret;
      }
    }
  });
});
