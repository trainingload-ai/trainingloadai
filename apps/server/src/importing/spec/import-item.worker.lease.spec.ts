import { Prisma } from '@prisma/client';
import { importingJobRepository } from '@/importing/spec/importing-job.fixture';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { Logger } from '@nestjs/common';
import {
  CLAIM_LOCK_USERS_SQL,
  CLAIM_LOCKED_USERS_ITEMS_SQL,
  HEALTH_LOCK_BUSY_MAX_WAIT_MS,
  ImportItemWorkerService,
} from '../import-item.worker';
import { ImportingJobService } from '../importing-job.service';

function createService(prisma: unknown, config: unknown = {}) {
  return new ImportItemWorkerService(
    prisma as never,
    config as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { refreshBatchProgress: async () => undefined } as never,
    {} as never,
    {} as never,
    {} as never,
    new ImportingJobService(importingJobRepository(prisma as never)) as never,
    {} as never,
    {} as never,
  );
}

describe('ImportItemWorkerService leases', () => {
  it('reclaims expired in-progress items with a fresh lease using two-statement transactional locking', async () => {
    const $queryRawUnsafe = jest
      .fn<(...args: unknown[]) => Promise<unknown>>()
      .mockResolvedValueOnce([{ user_id: 'user-1' }])
      .mockResolvedValueOnce([
        {
          id: 'item-1',
          batch_job_id: 'batch-1',
          user_id: 'user-1',
          source_object_id: 'source-1',
          source_kind: 'UNKNOWN',
          lock_token: 'claimed-token',
        },
      ]);
    const $transaction = jest.fn(
      async (
        work: (tx: { $queryRawUnsafe: typeof $queryRawUnsafe }) => unknown,
      ) => work({ $queryRawUnsafe }),
    );
    const service = createService(
      { $transaction, $queryRawUnsafe },
      { get: jest.fn(() => 60_000) },
    );

    await expect(
      (
        service as unknown as { claimBatch: (...args: unknown[]) => unknown }
      ).claimBatch(2),
    ).resolves.toEqual([
      {
        id: 'item-1',
        batchJobId: 'batch-1',
        userId: 'user-1',
        sourceObjectId: 'source-1',
        sourceKind: 'UNKNOWN',
        lockToken: 'claimed-token',
      },
    ]);
    expect($transaction).toHaveBeenCalledTimes(1);
    expect($queryRawUnsafe).toHaveBeenCalledTimes(2);

    const [lockSql, lockNow, limit] = $queryRawUnsafe.mock.calls[0];
    expect(lockSql).toContain('ordered_users AS MATERIALIZED');
    expect(lockSql).toContain("status IN ('NORMALIZING','DEDUPING'");
    expect(lockSql).toContain('lease_expires_at IS NULL');
    expect(lockSql).toContain('DISTINCT ON (user_id)');
    expect(lockSql).toContain('NOT EXISTS');
    expect(lockSql).toContain('pg_try_advisory_xact_lock');
    expect(lockSql).toContain("request_context->>'source' = 'garmin_history'");
    expect(lockSql).toContain(
      'priority_tier ASC, position ASC, created_at ASC',
    );
    expect(lockSql).not.toContain('NOW()');
    expect(lockNow).toBeInstanceOf(Date);
    expect(limit).toBe(2);

    const [claimSql, claimNow, lockedUserIds, token, leaseExpiresAt] =
      $queryRawUnsafe.mock.calls[1];
    expect(claimSql).toContain('j.user_id = ANY($2::text[])');
    expect(claimSql).toContain('NOT EXISTS');
    expect(claimSql).toContain('FOR UPDATE OF j SKIP LOCKED');
    expect(claimSql).toContain(
      "started_at=COALESCE(j.started_at, ($1::timestamptz AT TIME ZONE 'UTC'))",
    );
    expect(claimSql).toContain(
      "lease_expires_at=($4::timestamptz AT TIME ZONE 'UTC')",
    );
    expect(claimSql).toContain(
      "updated_at=($1::timestamptz AT TIME ZONE 'UTC')",
    );
    expect(claimSql).not.toContain('NOW()');
    expect(claimNow).toBe(lockNow);
    expect(lockedUserIds).toEqual(['user-1']);
    expect(typeof token).toBe('string');
    expect(leaseExpiresAt).toBeInstanceOf(Date);
  });

  it('returns early without executing the second claim statement when no users are locked or batchSize <= 0', async () => {
    const $queryRawUnsafe = jest.fn(async () => []);
    const $transaction = jest.fn(
      async (
        work: (tx: { $queryRawUnsafe: typeof $queryRawUnsafe }) => unknown,
      ) => work({ $queryRawUnsafe }),
    );
    const service = createService(
      { $transaction, $queryRawUnsafe },
      { get: jest.fn(() => 60_000) },
    );

    await expect(
      (
        service as unknown as { claimBatch: (...args: unknown[]) => unknown }
      ).claimBatch(0),
    ).resolves.toEqual([]);
    expect($transaction).not.toHaveBeenCalled();
    expect($queryRawUnsafe).not.toHaveBeenCalled();

    await expect(
      (
        service as unknown as { claimBatch: (...args: unknown[]) => unknown }
      ).claimBatch(3),
    ).resolves.toEqual([]);
    expect($transaction).toHaveBeenCalledTimes(1);
    expect($queryRawUnsafe).toHaveBeenCalledTimes(1);
  });

  it('rejects status writes after another worker owns the item', async () => {
    const updateMany = jest.fn(async () => ({ count: 0 }));
    const service = createService({ importItemJob: { updateMany } });
    (
      service as unknown as { activeLeaseTokens: Map<string, string> }
    ).activeLeaseTokens.set('item-1', 'old-token');

    await expect(
      (
        service as unknown as { markStatus: (...args: unknown[]) => unknown }
      ).markStatus('item-1', 'MATERIALIZING'),
    ).rejects.toThrow('lease lost');
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'item-1', lockToken: 'old-token' },
      }),
    );
  });

  it('reports terminal failures without forwarding the provider exception or its stack', async () => {
    const update = jest.fn(async () => ({ count: 1 }));
    const importItemJob = {
      updateMany: update,
      update,
      findUnique: async () => ({ attempts: 6, activityId: null }),
    };
    const service = createService(
      {
        $transaction: async (work: (tx: unknown) => Promise<unknown>) =>
          work({ importItemJob }),
      },
      { get: () => 6 },
    );
    const captureException = jest.fn();
    const error = jest.fn();
    Object.assign(service, {
      logger: { error },
      errorReporter: { captureException },
      extension: undefined,
    });
    const raw = new Error(
      '13800138000_ACTIVITY.fit alice@example.com_12345.fit',
    );
    await (
      service as unknown as {
        failClaimedItem(job: unknown, failure: unknown): Promise<void>;
      }
    ).failClaimedItem(
      { id: 'item', batchJobId: 'batch', userId: 'user', sourceKind: 'FILE' },
      raw,
    );
    expect(captureException).toHaveBeenCalledTimes(1);
    const [reported, context] = captureException.mock.calls[0] as [
      Error,
      unknown,
    ];
    expect(reported).not.toBe(raw);
    expect(reported.stack).toBeUndefined();
    expect(reported.message).toMatch(/errorId=uid:[a-f0-9]{12}$/);
    expect(context).toMatchObject({
      source: 'worker_dead',
      attempts: 6,
      itemId: 'item',
    });
    expect(
      JSON.stringify([reported.message, context, error.mock.calls]),
    ).not.toMatch(/13800138000|alice@example\.com/);
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ lastError: raw.message }),
      }),
    );
  });

  it('fans out canonical payloads with one bulk insert', async () => {
    const aggregate = jest.fn(async () => ({ _max: { position: 4 } }));
    const createMany = jest.fn(async () => ({ count: 2 }));
    const update = jest.fn(async () => ({ id: 'parent-item' }));
    const service = createService({
      importItemJob: { aggregate, createMany, update },
    });
    const payloads = [
      { source: { kind: 'UNKNOWN', sourceUid: 'activity-1' } },
      { source: { kind: 'UNKNOWN', sourceUid: 'activity-2' } },
    ];

    await (
      service as unknown as {
        fanOutCanonicalPayloads: (...args: unknown[]) => unknown;
      }
    ).fanOutCanonicalPayloads({
      jobId: 'parent-item',
      batchJobId: 'batch-1',
      userId: 'user-1',
      sourceObjectId: 'source-1',
      payloads,
    });

    expect(createMany).toHaveBeenCalledTimes(1);
    expect(createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          sourceUid: 'activity-1',
          position: 5,
          status: 'QUEUED',
        }),
        expect.objectContaining({
          sourceUid: 'activity-2',
          position: 6,
          status: 'QUEUED',
        }),
      ],
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'parent-item' },
      data: expect.objectContaining({
        status: 'SKIPPED',
        lastErrorCode: 'spawned_child_items',
        lastError: 'Spawned 2 canonical item jobs',
      }),
    });
  });

  it('allocates fan-out child positions past batch.totalCount when later files are unregistered', async () => {
    const findUnique = jest.fn(async () => ({ totalCount: 10 }));
    const batchUpdate = jest.fn(async () => ({
      id: 'batch-1',
      totalCount: 12,
    }));
    const aggregate = jest.fn(async () => ({ _max: { position: 0 } }));
    const createMany = jest.fn(async () => ({ count: 2 }));
    const updateMany = jest.fn(async () => ({ count: 1 }));
    const itemFindUnique = jest.fn(async () => ({
      id: 'parent-item',
      userId: 'user-1',
      sourceKind: 'FILE',
      sourceObjectId: 'source-1',
      sourceRevision: null,
      sourceRef: null,
      sourceObject: {
        id: 'source-1',
        sourceUid: 'uid-0',
        importRevokedAt: null,
        importRevision: null,
      },
    }));
    const itemFindFirst = jest.fn(async () => ({
      id: 'parent-item',
      userId: 'user-1',
      sourceKind: 'FILE',
      sourceObjectId: 'source-1',
      sourceRevision: null,
      sourceRef: null,
      sourceObject: {
        id: 'source-1',
        sourceUid: 'uid-0',
        importRevokedAt: null,
        importRevision: null,
      },
    }));
    const tx = {
      $executeRaw: jest.fn(async () => 0),
      $queryRaw: jest.fn(async () => [{ id: 'batch-1' }]),
      t_user: {
        findUnique: jest.fn(async () => ({ id: 'user-1', deletedAt: null })),
      },
      importBatchJob: { findUnique, update: batchUpdate },
      importSourceObject: { update: jest.fn(async () => ({})) },
      importItemJob: {
        findUnique: itemFindUnique,
        findFirst: itemFindFirst,
        aggregate,
        createMany,
        updateMany,
      },
    };
    const prisma = {
      ...tx,
      $transaction: jest.fn(
        async (work: (client: unknown) => Promise<unknown>) => work(tx),
      ),
    };
    const service = createService(prisma);
    (
      service as unknown as { activeLeaseTokens: Map<string, string> }
    ).activeLeaseTokens.set('parent-item', 'lease-1');

    await (
      service as unknown as {
        fanOutCanonicalPayloads: (...args: unknown[]) => Promise<void>;
      }
    ).fanOutCanonicalPayloads({
      jobId: 'parent-item',
      batchJobId: 'batch-1',
      userId: 'user-1',
      sourceObjectId: 'source-1',
      payloads: [
        { source: { kind: 'FILE', sourceUid: 'activity-1' } },
        { source: { kind: 'FILE', sourceUid: 'activity-2' } },
      ],
    });

    expect(tx.$queryRaw).toHaveBeenCalled();
    expect(createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          sourceUid: 'activity-1',
          position: 10,
          status: 'QUEUED',
        }),
        expect.objectContaining({
          sourceUid: 'activity-2',
          position: 11,
          status: 'QUEUED',
        }),
      ],
    });
    expect(batchUpdate).toHaveBeenCalledWith({
      where: { id: 'batch-1' },
      data: { totalCount: { increment: 2 } },
    });
  });
});

describe('import worker polling', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function polling() {
    function row(id: string): {
      id: string;
      user_id: string;
      batch_job_id: string;
      source_object_id: string;
      source_kind: string;
      lock_token: string;
      source_revision: string | null;
      started_at?: Date | null;
    } {
      return {
        id,
        user_id: 'user',
        batch_job_id: id,
        source_object_id: id,
        source_kind: 'FILE',
        lock_token: 'token-' + id,
        source_revision: null,
      };
    }
    const claim = jest
      .fn<(...args: unknown[]) => Promise<ReturnType<typeof row>[]>>()
      .mockResolvedValue([]);
    let pendingClaimRows: ReturnType<typeof row>[] = [];
    const queryRawUnsafe = async (sql: string, ...args: unknown[]) => {
      if (sql === CLAIM_LOCK_USERS_SQL) {
        const rows = await claim(sql, ...args);
        pendingClaimRows = rows;
        const userIds = Array.from(new Set(rows.map((item) => item.user_id)));
        return userIds.map((user_id) => ({ user_id }));
      }
      if (sql === CLAIM_LOCKED_USERS_ITEMS_SQL) {
        const rows = pendingClaimRows;
        pendingClaimRows = [];
        return rows;
      }
      throw new Error(`Unexpected raw query in polling test: ${sql}`);
    };
    const updateMany = jest.fn(async (_args: unknown) => ({ count: 1 }));
    const service = createService(
      {
        $queryRawUnsafe: queryRawUnsafe,
        $transaction: async (work: (tx: unknown) => Promise<unknown>) =>
          work({
            $queryRawUnsafe: queryRawUnsafe,
            importItemJob: { updateMany },
          }),
        importItemJob: { count: async () => 0, updateMany },
      },
      {
        get: (key: string) =>
          (
            ({
              'importItemWorker.pollMs': 1000,
              'importItemWorker.batchSize': 10,
              'importItemWorker.concurrency': 2,
              'importItemWorker.leaseMs': 60_000,
            }) as Record<string, number>
          )[key],
      },
    );
    const preprocess = jest.fn(async (_job: { id: string }) => ({
      finished: true,
    }));
    Object.assign(service, {
      extension: { supportsPreprocess: () => true, preprocess },
    });
    return { service, claim, updateMany, preprocess, row };
  }

  it.each([
    ['HEALTH_USER_LOCK_BUSY', { code: 'HEALTH_USER_LOCK_BUSY' }],
    ['P2010/55P03', { code: 'P2010', meta: { code: '55P03' } }],
    [
      'Prisma 6 unknown 55P03',
      new Prisma.PrismaClientUnknownRequestError(
        'Invalid `tx.$executeRawUnsafe()` invocation:\nError occurred during query execution:\nConnectorError(ConnectorError { user_facing_error: None, kind: QueryError(PostgresError { code: "55P03", message: "canceling statement due to lock timeout", severity: "ERROR", detail: None }), transient: false })',
        { clientVersion: '6.19.3' },
      ),
    ],
    [
      'nested cause Prisma 6 unknown 55P03',
      Object.assign(new Error('wrapped lock timeout'), {
        cause: new Prisma.PrismaClientUnknownRequestError(
          'Error occurred during query execution:\nConnectorError(ConnectorError { user_facing_error: None, kind: QueryError(PostgresError { code: "55P03", message: "lock not available", severity: "ERROR", detail: None }), transient: false })',
          { clientVersion: '6.19.3' },
        ),
      }),
    ],
  ])(
    'requeues a busy health writer (%s) without spending an attempt or reporting failure',
    async (_label, error) => {
      const { service, claim, row, preprocess, updateMany } = polling();
      claim.mockResolvedValueOnce([row('a')]);
      preprocess.mockRejectedValueOnce(error);
      const now = Date.now();
      service.onModuleInit();
      await jest.advanceTimersByTimeAsync(100);
      await service.onModuleDestroy();
      expect(updateMany).toHaveBeenCalledWith({
        where: { id: 'a', userId: 'user', lockToken: 'token-a' },
        data: {
          status: 'QUEUED',
          availableAt: expect.any(Date),
          lockToken: null,
          leaseExpiresAt: null,
        },
      });
      expect(
        (
          updateMany.mock.calls[0][0] as { data: { availableAt: Date } }
        ).data.availableAt.getTime(),
      ).toBeGreaterThan(now);
      expect(Logger.prototype.error).not.toHaveBeenCalled();
    },
  );

  it('bounds continuous 55P03 lock-busy requeues by startedAt wait window, logs a sanitized warning, and degrades to failClaimedItem', async () => {
    const warnSpy = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    const { service, claim, row, preprocess, updateMany } = polling();
    const failClaimedItem = jest.fn(async () => undefined);
    Object.assign(service, { failClaimedItem });
    const lockError = new Prisma.PrismaClientUnknownRequestError(
      'Error occurred during query execution:\nConnectorError(ConnectorError { user_facing_error: None, kind: QueryError(PostgresError { code: "55P03", message: "canceling statement due to lock timeout", severity: "ERROR", detail: None }), transient: false })',
      { clientVersion: '6.19.3' },
    );

    // 1) Within budget: requeued without spending attempts or warning.
    claim.mockResolvedValueOnce([
      {
        ...row('within'),
        started_at: new Date(
          Date.now() - (HEALTH_LOCK_BUSY_MAX_WAIT_MS - 60_000),
        ),
      },
    ]);
    preprocess.mockRejectedValueOnce(lockError);
    service.onModuleInit();
    await jest.advanceTimersByTimeAsync(100);
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'within', userId: 'user', lockToken: 'token-within' },
        data: expect.objectContaining({ status: 'QUEUED', lockToken: null }),
      }),
    );
    expect(failClaimedItem).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();

    // 2) Exceeding budget: logs sanitized warn (no PII) and falls back to failClaimedItem.
    updateMany.mockClear();
    claim.mockResolvedValueOnce([
      {
        ...row('expired'),
        started_at: new Date(
          Date.now() - (HEALTH_LOCK_BUSY_MAX_WAIT_MS + 1_000),
        ),
      },
    ]);
    preprocess.mockRejectedValueOnce(lockError);
    await jest.advanceTimersByTimeAsync(1_000);
    await service.onModuleDestroy();

    expect(updateMany).not.toHaveBeenCalled();
    expect(failClaimedItem).toHaveBeenCalledTimes(1);
    expect(failClaimedItem).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'expired', lockToken: 'token-expired' }),
      lockError,
      undefined,
    );
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(String(warnSpy.mock.calls[0]?.[0])).toContain(
      'Health user lock wait budget exceeded',
    );
    expect(String(warnSpy.mock.calls[0]?.[0])).not.toMatch(
      /55P03|PostgresError|ConnectorError/,
    );
  });

  it('catches a failed first claim and resumes on one poll timer', async () => {
    const { service, claim } = polling();
    claim.mockRejectedValueOnce(new Error('temporarily unavailable'));
    service.onModuleInit();
    service.onModuleInit();
    await jest.advanceTimersByTimeAsync(1001);
    expect(claim).toHaveBeenCalledTimes(2);
    expect(Logger.prototype.error).toHaveBeenCalledTimes(1);
    await service.onModuleDestroy();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('keeps heartbeats and the drain guard alive until all started items settle', async () => {
    const { service, claim, row, preprocess, updateMany } = polling();
    claim.mockResolvedValueOnce([]).mockResolvedValueOnce([row('a'), row('b')]);
    let finish!: () => void;
    preprocess.mockImplementation(async ({ id }) => {
      if (id === 'b')
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
      return { finished: true };
    });
    Object.assign(service, {
      importBatchService: {
        refreshBatchProgress: async (batch: string) => {
          if (batch === 'a') throw new Error('failed to refresh progress');
        },
      },
    });
    service.onModuleInit();
    await jest.advanceTimersByTimeAsync(32_000);
    expect(claim.mock.calls.map((call) => call[2])).toEqual([2, 2]);
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'b', lockToken: 'token-b' },
      data: { leaseExpiresAt: expect.any(Date) },
    });
    let stopped = false;
    const shutdown = Promise.resolve(service.onModuleDestroy()).then(() => {
      stopped = true;
    });
    await jest.advanceTimersByTimeAsync(1);
    expect(stopped).toBe(false);
    finish();
    await shutdown;
    await jest.advanceTimersByTimeAsync(60_000);
    expect(claim).toHaveBeenCalledTimes(2);
    expect(Logger.prototype.error).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('releases an unstarted item using its exact claim if shutdown races the claim', async () => {
    const { service, claim, row, preprocess, updateMany } = polling();
    let claimed!: () => void;
    claim.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          claimed = () => resolve([row('a')]);
        }),
    );
    service.onModuleInit();
    const stopping = service.onModuleDestroy();
    claimed();
    await stopping;
    expect(preprocess).not.toHaveBeenCalled();
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        id: 'a',
        userId: 'user',
        status: 'NORMALIZING',
        lockToken: 'token-a',
      },
      data: expect.objectContaining({
        status: 'QUEUED',
        lockToken: null,
        leaseExpiresAt: null,
      }),
    });
  });
});

describe('completed canonical import payloads', () => {
  function setup() {
    const payload = {
      identity: {
        datasetChecksum: 'checksum',
        dedupeKey: 'dedupe',
        sourceUid: 'uid',
      },
      source: { kind: 'FILE', sourceUid: 'uid' },
      records: [{ heartRate: 145 }],
    };
    const snapshot = {
      id: 'snapshot',
      userId: 'user',
      itemJobId: 'item',
      sourceObjectId: 'source',
      batchJobId: 'batch',
      schemaVersion: 'v1',
      dedupeKey: 'dedupe',
      payload,
    };
    const job = {
      id: 'item',
      userId: 'user',
      sourceObjectId: 'source',
      batchJobId: 'batch',
      sourceKind: 'FILE',
      sourceUid: 'uid',
      sourceRevision: 'r1',
      lockToken: 'lease',
      dedupeKey: 'dedupe',
      sourceObject: {
        id: 'source',
        userId: 'user',
        sourceKind: 'FILE',
        sourceUid: 'uid',
        importRevision: 'r1',
      },
      sourceRef: {
        kind: 'canonical_payload',
        compactOnCompletion: true,
        payload,
        authorization: { accountRef: 'account' },
      } as Record<string, unknown>,
    };
    const prisma = {
      $transaction: async (work: (tx: unknown) => Promise<unknown>) =>
        work(prisma),
      $executeRaw: async () => 1,
      $queryRaw: async () => [],
      t_user: {
        findUnique: async () => ({ accountDeletionRequestedAt: null }),
      },
      importSourceObject: { update: async () => ({}) },
      activity: {
        updateMany: jest.fn(async (_args: unknown) => ({ count: 1 })),
        findFirstOrThrow: jest.fn(async () => ({
          sessionRpe: null as number | null,
        })),
      },
      importItemJob: {
        findUnique: async () => job,
        findFirst: async () => job,
        updateMany: async ({ data }: { data: object }) => {
          Object.assign(job, data);
          return { count: 1 };
        },
      },
      canonicalActivitySnapshot: {
        findUnique: async ({ where }: { where: Record<string, unknown> }) =>
          Object.entries(where).every(([key, value]) =>
            key === 'payload'
              ? payload.identity.datasetChecksum ===
                (value as { equals: string }).equals
              : snapshot[key as keyof typeof snapshot] === value,
          )
            ? snapshot
            : null,
      },
    };
    const worker = createService(prisma) as unknown as {
      activeLeaseTokens: Map<string, string>;
      completeActivityItem(...args: unknown[]): Promise<void>;
      processCanonicalPayload(args: unknown): Promise<void>;
      buildNormalizeInput(jobId: string): Promise<unknown>;
    };
    worker.activeLeaseTokens.set(job.id, 'lease');
    const complete = () =>
      worker.completeActivityItem(job.id, job.batchJobId, prisma, job);
    const replay = () => {
      job.lockToken = 'new-lease';
      worker.activeLeaseTokens.set(job.id, job.lockToken);
      return worker.buildNormalizeInput(job.id);
    };
    const ingestActivity = {
      id: 111,
      userId: 'user',
      sessionRpe: null as number | null,
      processingStatus: 'MATERIALIZED',
      readyAt: null,
      updatedAt: new Date('2026-12-10T10:00:00Z'),
    };
    const stage = jest.fn(async () => {
      throw new Error('reached staging');
    });
    const log = jest.fn();
    Object.assign(worker, {
      logger: { log },
      extension: undefined,
      thirdPartyProjector: { project: async () => null },
      externalActivityMirrors: { resolveForImportedActivity: async () => null },
      materializer: {
        materialize: async () => ({
          activity: ingestActivity,
          selection: {
            reason: 'first_source',
            incomingSourceUid: payload.source.sourceUid,
            matchingFields: { externalId: payload.identity.dedupeKey },
          },
          pendingCommit: {},
          shouldRebuild: true,
        }),
      },
      activityService: { stageParquetFilesByCanonicalPayload: stage },
    });
    const process = () =>
      worker.processCanonicalPayload({
        jobId: job.id,
        userId: 'user',
        sourceObjectId: 'source',
        batchJobId: 'batch',
        payload,
        directInput: job,
      });
    return {
      job,
      snapshot,
      complete,
      replay,
      payload,
      process,
      log,
      worker,
      stage,
      ingestActivity,
      write: prisma.activity.updateMany,
      read: prisma.activity.findFirstOrThrow,
    };
  }

  it('keeps raw identifiers out of materialization, extension and selection logs', async () => {
    const { payload, process, log, worker } = setup();
    const sourceUid = '13800138000_ACTIVITY.fit';
    const externalId = 'alice@example.com_12345.fit';
    Object.assign(payload.source, {
      sourceUid,
      externalId,
      fileName: sourceUid,
    });
    payload.identity.dedupeKey = externalId;
    Object.assign(worker, {
      extension: {
        afterMaterialize: async () => [
          { message: sourceUid, data: { externalId } },
        ],
      },
    });
    await expect(process()).rejects.toThrow('reached staging');
    const lines = JSON.stringify(log.mock.calls);
    expect(lines).toMatch(/uid:[a-f0-9]{12}/);
    expect(lines).toContain('first_source');
    expect(lines).not.toMatch(/13800138000|alice@example\.com/);
    expect(payload.source).toMatchObject({ sourceUid, externalId });
  });

  it('fills a validated missing RPE before staging after an interrupted direct import', async () => {
    const { job, process, stage, write, ingestActivity, complete } = setup();
    job.sourceRef.fallbackSessionRpe = 7;
    await expect(process()).rejects.toThrow('reached staging');
    expect(write).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: 111,
        userId: 'user',
        sessionRpe: null,
      }),
      data: { sessionRpe: 7 },
    });
    expect(write.mock.invocationCallOrder[0]).toBeLessThan(
      stage.mock.invocationCallOrder[0],
    );
    expect(ingestActivity.sessionRpe).toBe(7);
    await complete();
    expect(job.sourceRef).not.toHaveProperty('fallbackSessionRpe');
  });

  it('keeps cleared ratings after release, readiness or concurrent edits', async () => {
    for (const kind of ['ready', 'released', 'cleared', 'edited']) {
      const { job, process, write, read, ingestActivity } = setup();
      job.sourceRef.fallbackSessionRpe = 7;
      if (kind === 'ready') ingestActivity.processingStatus = 'READY';
      if (kind === 'released') Object.assign(job, { activityId: 111 });
      write.mockResolvedValueOnce({ count: 0 });
      if (kind === 'edited') read.mockResolvedValueOnce({ sessionRpe: 3 });
      await expect(process()).rejects.toThrow('reached staging');
      if (kind === 'ready' || kind === 'released') {
        expect(write).not.toHaveBeenCalled();
      } else {
        expect(write).toHaveBeenCalledWith(
          expect.objectContaining({
            where: expect.objectContaining({
              processingStatus: 'MATERIALIZED',
              readyAt: null,
              updatedAt: ingestActivity.updatedAt,
              activitySources: {
                some: expect.objectContaining({
                  isPrimary: true,
                  isActive: true,
                  userId: 'user',
                  sourceUid: 'uid',
                  sourceObjectId: 'source',
                }),
              },
            }),
          }),
        );
      }
      expect(ingestActivity.sessionRpe).toBe(kind === 'edited' ? 3 : null);
    }
  });

  it('does not overwrite a rating, use invalid input, or change legacy jobs', async () => {
    for (const value of [undefined, null, 0, 11, '7', NaN, 5]) {
      const { job, process, write, ingestActivity } = setup();
      if (value !== undefined) job.sourceRef.fallbackSessionRpe = value;
      if (value === 5) ingestActivity.sessionRpe = 3;
      await expect(process()).rejects.toThrow('reached staging');
      expect(write).not.toHaveBeenCalled();
    }
  });

  it('cannot apply another owner’s, stale, or revoked rating and fails before staging if persistence fails', async () => {
    for (const kind of ['owner', 'source', 'revoked', 'write']) {
      const { job, process, stage, write } = setup();
      job.sourceRef.fallbackSessionRpe = 6;
      if (kind === 'owner') job.sourceObject.userId = 'other';
      if (kind === 'source') job.sourceObject.sourceUid = 'other';
      if (kind === 'revoked')
        Object.assign(job.sourceObject, { importRevokedAt: new Date() });
      if (kind === 'write')
        write.mockRejectedValueOnce(new Error('write failed'));
      await expect(process()).rejects.toThrow();
      expect(stage).not.toHaveBeenCalled();
      expect(write).toHaveBeenCalledTimes(kind === 'write' ? 1 : 0);
    }
  });

  it('keeps the original input until completion, then replays its authorized snapshot', async () => {
    const { job, payload, complete, replay } = setup();
    await complete();
    expect(job.sourceRef).toMatchObject({
      kind: 'canonical_snapshot',
      authorization: { accountRef: 'account' },
    });
    expect(job.sourceRef).not.toHaveProperty('payload');
    await expect(replay()).resolves.toMatchObject({ directPayload: payload });
  });

  it('preserves legacy references and inputs changed by normalization', async () => {
    for (const changed of [true, false]) {
      const { job, snapshot, complete, payload } = setup();
      if (changed) snapshot.dedupeKey = 'recalculated';
      else delete job.sourceRef.compactOnCompletion;
      await complete();
      expect(job.sourceRef).toMatchObject({
        kind: 'canonical_payload',
        payload,
      });
    }
  });

  it.each([
    ['id', 'moved'],
    ['itemJobId', 'another-item'],
    ['sourceObjectId', 'another-source'],
    ['userId', 'another-owner'],
    ['batchJobId', 'another-batch'],
    ['schemaVersion', 'v2'],
    ['dedupeKey', 'different'],
  ])('refuses a snapshot with a different %s', async (key, value) => {
    const { complete, snapshot, replay } = setup();
    await complete();
    Object.assign(snapshot, { [key]: value });
    await expect(replay()).rejects.toThrow('IMPORT_SNAPSHOT_MISMATCH');
  });

  it('rejects substituted datasets and does not bypass source revocation', async () => {
    const { complete, job, snapshot, replay } = setup();
    await complete();
    snapshot.payload.identity.datasetChecksum = 'substituted';
    await expect(replay()).rejects.toThrow('IMPORT_SNAPSHOT_MISMATCH');
    snapshot.payload.identity.datasetChecksum = 'checksum';
    job.sourceObject.importRevision = 'r2';
    await expect(replay()).rejects.toThrow('IMPORT_SOURCE_REVISION_CHANGED');
    Object.assign(job.sourceObject, { importRevokedAt: new Date() });
    await expect(replay()).rejects.toThrow('IMPORT_SOURCE_REVOKED');
  });
});
