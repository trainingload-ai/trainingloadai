import { ImportIdentityConflictError } from '../import-identity-conflict.error';
import { describe, expect, it, jest } from '@jest/globals';
import { ImportItemWorkerService } from '../import-item.worker';
import {
  ImportSourceDataUnavailableError,
  ImportSourceFetchError,
} from '../import-item-provider.port';
import { IntervalsIcuApiError } from '../../integrations/intervals-icu/intervals-icu.client';
import { registerExternalActivityOriginRoutingExtension } from '../external-activity-origin-routing.port';

const job = {
  id: 'item',
  userId: 'owner',
  sourceObjectId: 'source',
  batchJobId: 'batch',
  sourceKind: 'FILE',
};

function setup(attempts = 0, claimed = true) {
  const items = {
    findFirst: jest.fn(async () => ({ attempts })),
    updateMany: jest.fn(async () => ({ count: claimed ? 1 : 0 })),
    update: jest.fn(async () => ({})),
    findUnique: jest.fn(async () => ({
      attempts: attempts + 1,
      activityId: 42,
    })),
  };
  const activityUpdate = jest.fn(async () => ({ count: 0 }));
  const outerActivityUpdate = jest.fn(async () => ({ count: 0 }));
  const tx = { importItemJob: items, activity: { updateMany: activityUpdate } };
  const prisma = {
    $transaction: jest.fn(async (work: (client: unknown) => unknown) =>
      work(tx),
    ),
    activity: { updateMany: outerActivityUpdate },
  };
  const router = {
    keepUnavailableSource: jest.fn(async () => undefined),
    routePersistedIntervalsDiscovery: jest.fn(async () => ({
      kind: 'KEEP_BLOCKED_SOURCE',
    })),
  };
  const mirrors = { markOriginImportFailed: jest.fn(async () => undefined) };
  const refreshBatchProgress = jest.fn(async () => undefined);
  const args: unknown[] = Array.from({ length: 19 }, () => ({}));
  args[5] = undefined;
  args[0] = prisma;
  args[1] = { get: () => 3 };
  args[12] = { refreshBatchProgress };
  args[16] = { itemJobs: () => items };
  args[17] = mirrors;
  args[18] = router;
  const service = new ImportItemWorkerService(
    ...(args as ConstructorParameters<typeof ImportItemWorkerService>),
  );
  const worker = service as unknown as {
    activeLeaseTokens: Map<string, string>;
    failClaimedItem: (item: unknown, error: unknown) => Promise<void>;
  };
  worker.activeLeaseTokens.set(job.id, 'lease');
  return {
    worker,
    items,
    tx,
    prisma,
    router,
    mirrors,
    activityUpdate,
    outerActivityUpdate,
    refreshBatchProgress,
  };
}

describe('unavailable import source completion', () => {
  it('retains the source and completes without touching existing activity data', async () => {
    const h = setup();
    const error = new ImportSourceDataUnavailableError(
      'SAMPLES_ABSENT',
      'records',
      false,
    );
    await h.worker.failClaimedItem(job, error);
    expect(h.items.updateMany).toHaveBeenCalledWith({
      where: { id: 'item', userId: 'owner', lockToken: 'lease' },
      data: expect.objectContaining({
        status: 'SKIPPED',
        outcome: 'UPSTREAM_DATA_UNAVAILABLE',
        analysisRequired: false,
        lastErrorCode: 'SAMPLES_ABSENT',
      }),
    });
    expect(h.router.keepUnavailableSource).toHaveBeenCalledWith(
      { userId: 'owner', sourceObjectId: 'source', error },
      h.tx,
    );
    expect(h.mirrors.markOriginImportFailed).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'UPSTREAM_DATA_UNAVAILABLE' }),
      h.tx,
    );
    expect(h.activityUpdate).not.toHaveBeenCalled();
  });

  it('does not route or change a source when the item lease has been replaced', async () => {
    const h = setup(0, false);
    await h.worker.failClaimedItem(
      job,
      new ImportSourceDataUnavailableError('SAMPLES_ABSENT', 'records', false),
    );
    expect(h.router.keepUnavailableSource).not.toHaveBeenCalled();
    expect(h.mirrors.markOriginImportFailed).not.toHaveBeenCalled();
  });

  it('keeps unknown availability failures on the existing bounded retry path', async () => {
    const h = setup();
    await h.worker.failClaimedItem(
      job,
      new ImportSourceDataUnavailableError(
        'SAMPLES_UNAVAILABLE',
        'records',
        true,
        404,
      ),
    );
    expect(h.items.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'FAILED',
          lastErrorCode: 'SAMPLES_UNAVAILABLE',
        }),
      }),
    );
    expect(h.router.keepUnavailableSource).not.toHaveBeenCalled();
    expect(h.activityUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 42, userId: 'owner', processingStatus: { not: 'READY' } },
      }),
    );
  });

  it('retains a mirror when an unknown availability failure exhausts automatic retries', async () => {
    const h = setup(2);
    await h.worker.failClaimedItem(
      job,
      new ImportSourceDataUnavailableError(
        'SAMPLES_UNAVAILABLE',
        'records',
        true,
        404,
      ),
    );
    expect(h.router.keepUnavailableSource).toHaveBeenCalledTimes(1);
    expect(h.items.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'SKIPPED' }),
      }),
    );
  });

  it('keeps a transport failure retryable without misclassifying the source as unavailable', async () => {
    const h = setup();
    await h.worker.failClaimedItem(
      job,
      new ImportSourceFetchError(
        'STRAVA_ACTIVITY_DETAIL_TRANSPORT',
        'activity_detail',
        true,
      ),
    );
    expect(h.items.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'FAILED',
          lastErrorCode: 'STRAVA_ACTIVITY_DETAIL_TRANSPORT',
        }),
      }),
    );
    expect(h.router.keepUnavailableSource).not.toHaveBeenCalled();
  });

  it('ends an access-denied fetch without using the remaining retry budget', async () => {
    const h = setup();
    await h.worker.failClaimedItem(
      job,
      new ImportSourceFetchError(
        'STRAVA_ACTIVITY_DETAIL_ACCESS_DENIED',
        'activity_detail',
        false,
        403,
      ),
    );
    expect(h.items.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'DEAD',
          lastErrorCode: 'STRAVA_ACTIVITY_DETAIL_ACCESS_DENIED',
        }),
      }),
    );
    expect(h.router.keepUnavailableSource).not.toHaveBeenCalled();
  });

  it('uses the same lease-fenced completion for the existing origin-routing case', async () => {
    const unregister = registerExternalActivityOriginRoutingExtension({
      route: async () => null,
      matchesUnavailableOriginError: () => true,
    });
    try {
      const h = setup();
      await h.worker.failClaimedItem(
        { ...job, sourceKind: 'INTERVALS_ICU' },
        new IntervalsIcuApiError(422, 'unavailable', 'source restriction'),
      );
      expect(h.router.routePersistedIntervalsDiscovery).toHaveBeenCalledWith(
        expect.objectContaining({ confirmedOriginUnavailable: true }),
        h.tx,
      );
      expect(h.items.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'SKIPPED',
            lastErrorCode: 'INTERVALS_ICU_ORIGIN_DATA_UNAVAILABLE',
          }),
        }),
      );
    } finally {
      unregister();
    }
  });
});

it('terminates an ownership conflict immediately without retrying or changing a foreign projection', async () => {
  const h = setup();
  await h.worker.failClaimedItem(
    job,
    new ImportIdentityConflictError('Ownership conflict'),
  );
  expect(h.items.updateMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { id: 'item', lockToken: 'lease' },
      data: expect.objectContaining({
        status: 'DEAD',
        attempts: { increment: 1 },
        lastErrorCode: 'IMPORT_IDENTITY_CONFLICT',
        completedAt: expect.any(Date),
      }),
    }),
  );
  expect(h.items.update).not.toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({ availableAt: expect.any(Date) }),
    }),
  );
});

it('updates activity processingStatus inside the same failure transaction after refreshBatchProgress for non-revisioned items', async () => {
  const h = setup();
  const order: string[] = [];
  h.refreshBatchProgress.mockImplementation(async () => {
    order.push('refreshBatchProgress');
  });
  h.activityUpdate.mockImplementation(async () => {
    order.push('tx.activity.updateMany');
    return { count: 1 };
  });

  await h.worker.failClaimedItem(
    job,
    new ImportSourceFetchError(
      'STRAVA_ACTIVITY_DETAIL_ACCESS_DENIED',
      'activity_detail',
      false,
      403,
    ),
  );

  expect(order).toEqual(['refreshBatchProgress', 'tx.activity.updateMany']);
  expect(h.refreshBatchProgress).toHaveBeenCalledWith('batch', h.tx, 'DEAD');
  expect(h.activityUpdate).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { id: 42, userId: 'owner', processingStatus: { not: 'READY' } },
      data: expect.objectContaining({ processingStatus: 'FAILED' }),
    }),
  );
  expect(h.outerActivityUpdate).not.toHaveBeenCalled();
});
