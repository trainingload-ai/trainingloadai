import {
  AiCoachMemoryExtractionWorker,
  resolveMemoryExtractionLeaseMs,
  resolveMemoryExtractionMaxAttempts,
} from './ai-coach-memory-extraction.worker';
import { MemoryDocumentConflictError } from '@/athlete-memory/domain/memory-document';
import {
  MemoryIsolationError,
  MemoryValidationError,
} from '@/athlete-memory/domain/memory-time';
import { PrismaAthleteMemoryDocumentStore } from '@/athlete-memory/infrastructure/persistence/prisma-athlete-memory-document.store';

jest.mock('@/prisma/prisma.service', () => ({ PrismaService: class {} }));
jest.mock('@/api/user/user.service', () => ({ UserService: class {} }));
jest.mock('@/runtime-capabilities/runtime-capability.service', () => ({
  RuntimeCapabilityService: class {},
}));

function fixture() {
  const at = new Date('2026-12-09T00:00:00Z');
  const job = {
    id: 'job',
    userId: 'athlete',
    sessionId: 'session',
    sourceMessageId: 'source',
    attempts: 1,
  };
  const message = {
    id: 'source',
    role: 'USER',
    content: 'Please remember I prefer evenings.',
    message: null,
    sequence: 1,
    createdAt: at,
  };
  const updateMany = jest.fn(
    async (_input: { data: { leaseExpiresAt?: Date } }) => ({ count: 1 }),
  );
  const prisma = {
    aiCoachMessage: {
      findFirst: async () => message,
      findMany: async () => [message],
    },
    aiCoachMemoryExtractionJob: { updateMany },
  };
  const documents = {
    read: jest.fn(async () => ({
      markdown: '- Prefers mornings',
      timing: [],
      version: 2,
      userEditedAt: null as Date | null,
    })),
    apply: jest.fn(async () => ({ applied: true })),
  };
  const judge = {
    reviseDocument: jest.fn(async (_input: unknown) => ({
      decision: {
        operation: 'UPDATE',
        markdown: '- Prefers evenings',
        timing: [],
      },
      model: 'fixture-model',
    })),
  };
  const preferences = { get: jest.fn(async () => ({ enabled: true })) };
  const worker = new AiCoachMemoryExtractionWorker(
    prisma as never,
    { getPreferredTimezone: async () => 'Asia/Shanghai' } as never,
    documents as never,
    preferences as never,
    judge as never,
    { isGranted: async () => true } as never,
  );
  const run = () =>
    (worker as unknown as { process(job: unknown): Promise<void> }).process(
      job,
    );
  return { run, documents, judge, preferences, updateMany, at };
}

describe('Current memory document extraction', () => {
  it('merges new evidence into the current document with its optimistic version', async () => {
    const f = fixture();
    await f.run();
    expect(f.judge.reviseDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        document: { markdown: '- Prefers mornings', timing: [] },
      }),
    );
    expect(f.documents.apply).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedVersion: 2,
        markdown: '- Prefers evenings',
        sourceMessageId: 'source',
      }),
    );
  });
  it('re-reads and re-merges after a concurrent document edit', async () => {
    const f = fixture();
    f.documents.apply.mockRejectedValueOnce(
      new MemoryValidationError('Memory document version conflict'),
    );
    f.documents.read
      .mockResolvedValueOnce({
        markdown: '- Prefers mornings',
        timing: [],
        version: 2,
        userEditedAt: null,
      })
      .mockResolvedValueOnce({
        markdown: '- User added a constraint',
        timing: [],
        version: 3,
        userEditedAt: null,
      });
    await f.run();
    expect(f.judge.reviseDocument).toHaveBeenCalledTimes(2);
    expect(f.documents.apply).toHaveBeenLastCalledWith(
      expect.objectContaining({ expectedVersion: 3 }),
    );
  });
  it('does not recreate content from a message older than an explicit user save', async () => {
    const f = fixture();
    f.documents.read.mockResolvedValue({
      markdown: '',
      timing: [],
      version: 3,
      userEditedAt: new Date(f.at.getTime() + 1),
    });
    await f.run();
    expect(f.judge.reviseDocument).not.toHaveBeenCalled();
    expect(f.documents.apply).not.toHaveBeenCalled();
  });
  it('does not send disabled memory to the judge', async () => {
    const f = fixture();
    f.preferences.get.mockResolvedValue({ enabled: false });
    await f.run();
    expect(f.documents.read).not.toHaveBeenCalled();
    expect(f.judge.reviseDocument).not.toHaveBeenCalled();
  });
  it('renews the same owned lease after a slow model call before applying output', async () => {
    const f = fixture();
    const order: string[] = [];
    f.updateMany.mockImplementation(async (input) => {
      if (input.data.leaseExpiresAt) order.push('lease');
      return { count: 1 };
    });
    f.judge.reviseDocument.mockImplementation(async () => {
      order.push('judge');
      return {
        decision: {
          operation: 'UPDATE',
          markdown: '- Prefers evenings',
          timing: [],
        },
        model: 'fixture-model',
      };
    });
    f.documents.apply.mockImplementation(async () => {
      order.push('apply');
      return { applied: true };
    });
    await f.run();
    expect(order).toEqual(['lease', 'judge', 'lease', 'apply']);
  });

  it('S13: defers extraction while a coach run for the session is still active', async () => {
    const f = fixture();
    const updateMany = jest.fn(async () => ({ count: 1 }));
    const findFirstRun = jest.fn(async () => ({ id: 'run-active-1' }));
    const worker = new AiCoachMemoryExtractionWorker(
      {
        aiCoachMessage: {
          findFirst: async () => ({
            id: 'source',
            role: 'USER',
            content: 'Remember no Wednesday workouts',
            message: null,
            sequence: 1,
            createdAt: f.at,
          }),
          findMany: async () => [],
        },
        aiCoachMemoryExtractionJob: { updateMany },
        coachRun: {
          findFirst: findFirstRun,
        },
      } as never,
      { getPreferredTimezone: async () => 'Asia/Shanghai' } as never,
      f.documents as never,
      f.preferences as never,
      f.judge as never,
      { isGranted: async () => true } as never,
    );
    await (
      worker as unknown as { process(job: unknown): Promise<void> }
    ).process({
      id: 'job',
      userId: 'athlete',
      sessionId: 'session',
      sourceMessageId: 'source',
      attempts: 1,
    });
    expect(findFirstRun).toHaveBeenCalledTimes(1);
    const runQuery = (findFirstRun.mock.calls as unknown[][])[0]?.[0] as {
      where?: Record<string, unknown>;
      select?: Record<string, unknown>;
    };
    expect(runQuery).toEqual({
      where: {
        userId: 'athlete',
        sessionId: 'session',
        status: 'running',
        startedAt: { gte: new Date(f.at.getTime() - 60_000) },
      },
      select: { id: true },
    });
    expect(runQuery.where).not.toHaveProperty('createdAt');
    expect(f.judge.reviseDocument).not.toHaveBeenCalled();
    expect(f.documents.apply).not.toHaveBeenCalled();
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'PENDING', attempts: 0 }),
      }),
    );
  });

  it('S13: skips judge and write when an explicit memory proposal exists for sourceMessageId in any state', async () => {
    for (const state of ['PROPOSED', 'APPLIED', 'REJECTED'] as const) {
      const f = fixture();
      const updateMany = jest.fn(async () => ({ count: 1 }));
      const worker = new AiCoachMemoryExtractionWorker(
        {
          aiCoachMessage: {
            findFirst: async () => ({
              id: 'source',
              role: 'USER',
              content: 'Remember no Wednesday workouts',
              message: null,
              sequence: 1,
              createdAt: f.at,
            }),
            findMany: async () => [],
          },
          aiCoachMemoryExtractionJob: { updateMany },
          coachDecision: {
            findMany: jest.fn(async () => [
              {
                state,
                payload: {
                  payload: {
                    kind: 'athlete_memory_update',
                    sourceMessageId: 'source',
                  },
                },
              },
            ]),
          },
        } as never,
        { getPreferredTimezone: async () => 'Asia/Shanghai' } as never,
        f.documents as never,
        f.preferences as never,
        f.judge as never,
        { isGranted: async () => true } as never,
      );
      await (
        worker as unknown as { process(job: unknown): Promise<void> }
      ).process({
        id: 'job',
        userId: 'athlete',
        sessionId: 'session',
        sourceMessageId: 'source',
        attempts: 1,
      });
      expect(f.judge.reviseDocument).not.toHaveBeenCalled();
      expect(f.documents.apply).not.toHaveBeenCalled();
      expect(updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'SUCCEEDED',
            decisionJson: expect.objectContaining({
              operation: 'SKIPPED_EXPLICIT_PROPOSAL',
              sourceMessageId: 'source',
            }),
          }),
        }),
      );
    }
  });
});

describe('AiCoachMemoryExtractionWorker claim, backoff, recovery, and apply tx timeout', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    delete process.env.MEMORY_EXTRACTION_POLL_MS;
  });

  function rawJobRow(overrides: Record<string, unknown> = {}) {
    const now = new Date('2026-12-17T01:25:00.000Z');
    return {
      id: 'job-1',
      user_id: 'athlete-1',
      session_id: 'session-1',
      source_message_id: 'msg-1',
      status: 'RUNNING' as const,
      attempts: 1,
      lease_owner: 'owner-1',
      lease_expires_at: new Date(now.getTime() + 120_000),
      model: null,
      policy_version: 'v1',
      decision_json: null,
      last_error: null,
      next_retry_at: null,
      created_at: now,
      started_at: now,
      finished_at: null,
      ...overrides,
    };
  }

  it('claims pending and expired-lease jobs via a single atomic CTE without interactive $transaction', async () => {
    const queryRaw = jest.fn();
    const transaction = jest.fn(() => {
      throw new Error('claim() must not open an interactive $transaction');
    });
    const worker = new AiCoachMemoryExtractionWorker(
      {
        $queryRaw: queryRaw,
        $transaction: transaction,
      } as never,
      { getPreferredTimezone: async () => 'UTC' } as never,
      {} as never,
      {} as never,
      {} as never,
      { isGranted: async () => true } as never,
    );

    const pendingRow = rawJobRow({ id: 'job-pending', attempts: 1 });
    const recoveredStartedAt = new Date('2026-12-17T01:00:00.000Z');
    const expiredLeaseRow = rawJobRow({
      id: 'job-expired-lease',
      attempts: 2,
      started_at: recoveredStartedAt,
    });
    queryRaw
      .mockResolvedValueOnce([pendingRow])
      .mockResolvedValueOnce([expiredLeaseRow])
      .mockResolvedValueOnce([]);

    const claim = () =>
      (worker as unknown as { claim(): Promise<any> }).claim();

    const first = await claim();
    const second = await claim();
    const empty = await claim();

    expect(transaction).not.toHaveBeenCalled();
    expect(queryRaw).toHaveBeenCalledTimes(3);

    const [strings] = queryRaw.mock.calls[0] as [TemplateStringsArray];
    const sql = strings.join('?');
    expect(sql).toContain('WITH picked AS');
    expect(sql).toContain('FOR UPDATE SKIP LOCKED');
    expect(sql).toContain('LIMIT 1');
    expect(sql).toContain('UPDATE "t_ai_coach_memory_extraction_job" j');
    expect(sql).toContain('"status" = \'PENDING\'');
    expect(sql).toContain('"status" = \'FAILED\'');
    expect(sql).toContain(
      '("status" = \'RUNNING\' AND "lease_expires_at" < ?)',
    );
    expect(sql).toContain('"started_at" = COALESCE(j."started_at", ?)');
    expect(sql).toContain('RETURNING');

    expect(first).toEqual(
      expect.objectContaining({
        id: 'job-pending',
        userId: 'athlete-1',
        sessionId: 'session-1',
        sourceMessageId: 'msg-1',
        status: 'RUNNING',
        attempts: 1,
        policyVersion: 'v1',
      }),
    );
    expect(second).toEqual(
      expect.objectContaining({
        id: 'job-expired-lease',
        attempts: 2,
        startedAt: recoveredStartedAt,
      }),
    );
    expect(empty).toBeNull();
  });

  it('backs off idle polling up to 10s and resets to base interval when work is processed or notified', async () => {
    jest.useFakeTimers();
    process.env.MEMORY_EXTRACTION_POLL_MS = '2000';
    const setTimeoutSpy = jest.spyOn(global, 'setTimeout');

    const queryRaw = jest.fn().mockResolvedValue([]);
    const worker = new AiCoachMemoryExtractionWorker(
      { $queryRaw: queryRaw } as never,
      { getPreferredTimezone: async () => 'UTC' } as never,
      {} as never,
      {} as never,
      {} as never,
      { isGranted: async () => true } as never,
    );

    const processSpy = jest
      .spyOn(
        worker as unknown as { process(job: unknown): Promise<void> },
        'process',
      )
      .mockResolvedValue(undefined);

    const scheduledDelays = () =>
      setTimeoutSpy.mock.calls.map((call) => call[1]);

    worker.onModuleInit();
    await jest.advanceTimersByTimeAsync(0);
    // Tick 1: empty => 4000ms
    expect(scheduledDelays()).toEqual([4_000]);

    // Tick 2: empty => 8000ms
    await jest.advanceTimersByTimeAsync(4_000);
    expect(scheduledDelays()).toEqual([4_000, 8_000]);

    // Tick 3: empty => 10000ms (capped)
    await jest.advanceTimersByTimeAsync(8_000);
    expect(scheduledDelays()).toEqual([4_000, 8_000, 10_000]);

    // Tick 4: empty => stays capped at 10000ms
    await jest.advanceTimersByTimeAsync(10_000);
    expect(scheduledDelays()).toEqual([4_000, 8_000, 10_000, 10_000]);

    // Enqueue notification resets idle backoff immediately to base interval (2000ms)
    worker.notifyWorkAvailable();
    expect(scheduledDelays().at(-1)).toBe(2_000);

    // Next tick claims a job => processes it and stays at base interval (2000ms)
    queryRaw.mockResolvedValueOnce([rawJobRow()]).mockResolvedValueOnce([]);
    await jest.advanceTimersByTimeAsync(2_000);
    expect(processSpy).toHaveBeenCalledTimes(1);
    expect(scheduledDelays().at(-1)).toBe(2_000);

    worker.onModuleDestroy();
  });

  it('pulls a backed-off timer earlier on notifyWorkAvailable() without ever pushing back an already-sooner timer', async () => {
    jest.useFakeTimers();
    process.env.MEMORY_EXTRACTION_POLL_MS = '2000';
    const setTimeoutSpy = jest.spyOn(global, 'setTimeout');

    const queryRaw = jest.fn().mockResolvedValue([]);
    const worker = new AiCoachMemoryExtractionWorker(
      { $queryRaw: queryRaw } as never,
      { getPreferredTimezone: async () => 'UTC' } as never,
      {} as never,
      {} as never,
      {} as never,
      { isGranted: async () => true } as never,
    );
    const processSpy = jest
      .spyOn(
        worker as unknown as { process(job: unknown): Promise<void> },
        'process',
      )
      .mockResolvedValue(undefined);

    worker.onModuleInit();
    await jest.advanceTimersByTimeAsync(0); // tick 1 -> 4000ms
    await jest.advanceTimersByTimeAsync(4_000); // tick 2 -> 8000ms
    await jest.advanceTimersByTimeAsync(8_000); // tick 3 -> 10000ms (backed off)
    expect(queryRaw).toHaveBeenCalledTimes(3);

    // 1000ms into the 10000ms backoff window, new work arrives -> pulls timer earlier to +2000ms
    await jest.advanceTimersByTimeAsync(1_000);
    const timerCallsBeforeNotify = setTimeoutSpy.mock.calls.length;
    worker.notifyWorkAvailable();
    expect(setTimeoutSpy.mock.calls.length).toBe(timerCallsBeforeNotify + 1);
    expect(setTimeoutSpy.mock.calls.at(-1)?.[1]).toBe(2_000);

    // Enqueue a job to be claimed on the next tick, then spam notifyWorkAvailable() every 500ms (< baseMs)
    queryRaw.mockResolvedValueOnce([rawJobRow()]).mockResolvedValueOnce([]);
    for (let step = 0; step < 3; step += 1) {
      await jest.advanceTimersByTimeAsync(500);
      worker.notifyWorkAvailable();
      // Must NOT clear/reschedule an already-sooner timer
      expect(setTimeoutSpy.mock.calls.length).toBe(timerCallsBeforeNotify + 1);
    }

    // Remaining 500ms elapses (total 2000ms from first notify) -> tick fires on time without starvation
    await jest.advanceTimersByTimeAsync(500);
    expect(processSpy).toHaveBeenCalledTimes(1);

    // While a tick is currently running and sees an empty queue, a mid-tick notify keeps next delay at baseMs (2000ms)
    let resolveInFlight!: (rows: unknown[]) => void;
    queryRaw.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveInFlight = resolve;
        }),
    );
    await jest.advanceTimersByTimeAsync(2_000); // enters tick(), awaiting queryRaw
    worker.notifyWorkAvailable();
    resolveInFlight([]);
    await jest.advanceTimersByTimeAsync(0);
    expect(setTimeoutSpy.mock.calls.at(-1)?.[1]).toBe(2_000);

    worker.onModuleDestroy();
  });

  it('logs explicit recovery after consecutive tick failures and does not repeat recovery logs', async () => {
    const queryRaw = jest
      .fn()
      .mockRejectedValueOnce(new Error('transient db stall 1'))
      .mockRejectedValueOnce(new Error('transient db stall 2'))
      .mockResolvedValue([]);

    const worker = new AiCoachMemoryExtractionWorker(
      { $queryRaw: queryRaw } as never,
      { getPreferredTimezone: async () => 'UTC' } as never,
      {} as never,
      {} as never,
      {} as never,
      { isGranted: async () => true } as never,
    );

    const logger = (
      worker as unknown as {
        logger: {
          error: (...args: unknown[]) => void;
          log: (...args: unknown[]) => void;
        };
      }
    ).logger;
    const errorSpy = jest.spyOn(logger, 'error').mockImplementation(() => {});
    const logSpy = jest.spyOn(logger, 'log').mockImplementation(() => {});

    const tick = () => (worker as unknown as { tick(): Promise<void> }).tick();

    await tick();
    await tick();
    expect(errorSpy).toHaveBeenCalledTimes(2);
    expect(errorSpy.mock.calls[0][0]).toContain('consecutiveFailures=1');
    expect(errorSpy.mock.calls[1][0]).toContain('consecutiveFailures=2');
    expect(logSpy).not.toHaveBeenCalled();

    // Next tick succeeds => logs recovery once
    await tick();
    expect(logSpy).toHaveBeenCalledTimes(1);
    expect(logSpy.mock.calls[0][0]).toContain(
      'Memory worker tick recovered after 2 consecutive failure(s)',
    );

    // Subsequent healthy tick stays quiet
    await tick();
    expect(logSpy).toHaveBeenCalledTimes(1);
  });

  it('configures explicit maxWait=5000 and timeout=15000 for PrismaAthleteMemoryDocumentStore.apply()', async () => {
    const transaction = jest.fn(async (_cb: unknown, options?: unknown) => {
      return { applied: false, options };
    });
    const store = new PrismaAthleteMemoryDocumentStore(
      { $transaction: transaction } as never,
      { isEnabled: jest.fn(async () => true) } as never,
      { requestUpdate: jest.fn(async () => undefined) } as never,
    );

    await store.apply({
      userId: 'athlete-1',
      expectedVersion: 1,
      jobId: 'job-1',
      leaseOwner: 'owner-1',
      sourceMessageId: 'msg-1',
      markdown: '- Prefers morning runs',
      timing: [],
      lineage: [],
      model: 'fixture-model',
    } as never);

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transaction.mock.calls[0]?.[1]).toEqual({
      maxWait: 5_000,
      timeout: 15_000,
    });
  });

  it('passes structured validationFeedback on inner retry #2 and succeeds without leaking document prose to logs or DB', async () => {
    const f = fixture();
    const feedback =
      'lineage[0].previousLines[0] does not uniquely match any complete line in input document.markdown.';
    f.judge.reviseDocument
      .mockRejectedValueOnce(
        new MemoryValidationError(
          'Memory document lineage validation failed [code=UNKNOWN_PREVIOUS_LINE, index=0, previousIndex=0]',
          {
            code: 'UNKNOWN_PREVIOUS_LINE',
            validationFeedback: feedback,
          },
        ),
      )
      .mockResolvedValueOnce({
        decision: {
          operation: 'UPDATE',
          markdown: '- Prefers evenings',
          timing: [],
          lineage: [
            {
              text: '- Prefers evenings',
              previousLines: ['- Prefers mornings'],
              usesSourceMessage: true,
            },
          ],
        },
        model: 'fixture-model',
      } as never);

    await f.run();

    expect(f.judge.reviseDocument).toHaveBeenCalledTimes(2);
    expect(f.judge.reviseDocument.mock.calls[0]?.[0]).toMatchObject({
      validationFeedback: undefined,
    });
    expect(f.judge.reviseDocument.mock.calls[1]?.[0]).toMatchObject({
      validationFeedback: feedback,
    });
    expect(f.documents.apply).toHaveBeenCalledTimes(1);
  });

  it('writes only sanitized error.message to logger and DB lastError when both inner attempts fail', async () => {
    const f = fixture();
    const sanitizedMessage =
      'Memory document lineage validation failed [code=UNKNOWN_PREVIOUS_LINE, index=1, previousIndex=0]';
    const memoryOnlyFeedback =
      'In-memory retry guidance referencing sensitive-token-never-logged';
    f.judge.reviseDocument.mockRejectedValue(
      new MemoryValidationError(sanitizedMessage, {
        code: 'UNKNOWN_PREVIOUS_LINE',
        validationFeedback: memoryOnlyFeedback,
      }),
    );

    const warnCalls: string[] = [];
    const warnSpy = jest
      .spyOn((await import('@nestjs/common')).Logger.prototype, 'warn')
      .mockImplementation((msg: unknown) => {
        warnCalls.push(String(msg));
      });
    try {
      await f.run();
    } finally {
      warnSpy.mockRestore();
    }

    const failedWrite = f.updateMany.mock.calls
      .map(
        (call) => (call as unknown[])[0] as { data?: Record<string, unknown> },
      )
      .find((arg) => arg?.data?.status === 'FAILED');
    expect(failedWrite?.data?.lastError).toBe(sanitizedMessage);
    expect(String(failedWrite?.data?.lastError)).not.toContain(
      'sensitive-token-never-logged',
    );
    expect(warnCalls.some((msg) => msg.includes(sanitizedMessage))).toBe(true);
    expect(
      warnCalls.some((msg) => msg.includes('sensitive-token-never-logged')),
    ).toBe(false);
  });

  it('preserves provenance in PrismaAthleteMemoryDocumentStore.apply() after normalizing CRLF, missing "- " prefix, and read-refresh suffix', async () => {
    let persistedUpdate: Record<string, unknown> | undefined;
    const tx = {
      $executeRaw: jest.fn(async () => 1),
      aiCoachMemoryExtractionJob: {
        findFirst: jest.fn(async () => ({
          id: 'job-prov-1',
          userId: 'athlete-1',
          sessionId: 'session-1',
          sourceMessageId: 'msg-2',
          status: 'RUNNING',
          leaseOwner: 'owner-1',
        })),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      aiCoachMessage: {
        findFirst: jest.fn(async () => ({
          id: 'msg-2',
          userId: 'athlete-1',
          sessionId: 'session-1',
          role: 'USER',
          createdAt: new Date('2026-12-20T00:00:00Z'),
        })),
      },
      athleteMemoryDocument: {
        findUnique: jest.fn(async () => ({
          userId: 'athlete-1',
          markdown: '# Athlete memory\n\n- Left knee pain',
          timing: [
            {
              text: '- Left knee pain',
              reviewAfter: '2026-12-10T00:00:00.000Z',
            },
          ],
          provenance: [
            { text: '# Athlete memory', sourceMessageIds: [] },
            { text: '- Left knee pain', sourceMessageIds: ['msg-1'] },
          ],
          version: 2,
          updatedAt: new Date('2026-12-09T00:00:00Z'),
          userEditedAt: null,
        })),
        update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          persistedUpdate = data;
          return data;
        }),
      },
    };
    const store = new PrismaAthleteMemoryDocumentStore(
      {
        $transaction: jest.fn(async (cb: (client: typeof tx) => unknown) =>
          cb(tx),
        ),
      } as never,
      { isEnabled: jest.fn(async () => true) } as never,
      { requestUpdate: jest.fn(async () => undefined) } as never,
    );

    const applied = await store.apply({
      userId: 'athlete-1',
      expectedVersion: 2,
      jobId: 'job-prov-1',
      leaseOwner: 'owner-1',
      sourceMessageId: 'msg-2',
      markdown: '# Athlete memory\r\n\r\n- Left knee pain improving after rest',
      timing: [],
      lineage: [
        {
          text: 'Left knee pain improving after rest  ',
          previousLines: ['Left knee pain'],
          usesSourceMessage: true,
        },
      ],
      model: 'fixture-model',
    } as never);

    expect(applied.applied).toBe(true);
    expect(persistedUpdate?.markdown).toBe(
      '# Athlete memory\n\n- Left knee pain improving after rest',
    );
    expect(persistedUpdate?.provenance).toEqual([
      { text: '# Athlete memory', sourceMessageIds: [] },
      {
        text: '- Left knee pain improving after rest',
        sourceMessageIds: ['msg-1', 'msg-2'],
      },
    ]);
  });

  it('safely parses and clamps MEMORY_EXTRACTION_LEASE_MS and MEMORY_EXTRACTION_MAX_ATTEMPTS', () => {
    for (const invalid of [
      undefined,
      '',
      '   ',
      'abc',
      'Infinity',
      'NaN',
      '0',
      '-5',
      '60000ms',
    ]) {
      expect(resolveMemoryExtractionLeaseMs(invalid)).toBe(120_000);
      expect(resolveMemoryExtractionMaxAttempts(invalid)).toBe(5);
    }

    expect(resolveMemoryExtractionLeaseMs('1000')).toBe(30_000);
    expect(resolveMemoryExtractionLeaseMs('999999')).toBe(300_000);
    expect(resolveMemoryExtractionLeaseMs('90000')).toBe(90_000);

    expect(resolveMemoryExtractionMaxAttempts('1')).toBe(1);
    expect(resolveMemoryExtractionMaxAttempts('99')).toBe(10);
    expect(resolveMemoryExtractionMaxAttempts('7')).toBe(7);
  });

  describe('deferral attempt preservation and failure retry governance', () => {
    afterEach(() => {
      delete process.env.MEMORY_EXTRACTION_MAX_ATTEMPTS;
    });

    function createStatefulJobHarness(options?: {
      activeRunForDeferrals?: number;
      startedAt?: Date | null;
    }) {
      const at = new Date('2026-12-20T00:00:00Z');
      let remainingDeferrals = options?.activeRunForDeferrals ?? 0;
      const jobState = {
        id: 'job-gov-1',
        userId: 'athlete-1',
        sessionId: 'session-1',
        sourceMessageId: 'msg-1',
        status: 'PENDING' as
          | 'PENDING'
          | 'RUNNING'
          | 'FAILED'
          | 'SUCCEEDED'
          | 'DEAD',
        attempts: 0,
        leaseOwner: null as string | null,
        leaseExpiresAt: null as Date | null,
        model: null as string | null,
        policyVersion: 'v1',
        decisionJson: null as unknown,
        lastError: null as string | null,
        nextRetryAt: null as Date | null,
        createdAt: at,
        startedAt: (options?.startedAt ?? null) as Date | null,
        finishedAt: null as Date | null,
      };
      const message = {
        id: 'msg-1',
        role: 'USER',
        content: 'Please remember I prefer morning runs.',
        message: null,
        sequence: 1,
        createdAt: at,
      };
      const prisma = {
        aiCoachMessage: {
          findFirst: jest.fn(async () => message),
          findMany: jest.fn(async () => [message]),
        },
        coachRun: {
          findFirst: jest.fn(async () => {
            if (remainingDeferrals > 0) {
              remainingDeferrals -= 1;
              return { id: 'run-active' };
            }
            return null;
          }),
        },
        aiCoachMemoryExtractionJob: {
          findFirst: jest.fn(async () =>
            jobState.status === 'PENDING' || jobState.status === 'FAILED'
              ? { ...jobState }
              : null,
          ),
          findUnique: jest.fn(async () => ({ ...jobState })),
          updateMany: jest.fn(
            async ({
              data,
            }: {
              where?: Record<string, unknown>;
              data: Record<string, unknown>;
            }) => {
              if (data.status !== undefined) {
                jobState.status = data.status as typeof jobState.status;
              }
              if (
                typeof data.attempts === 'object' &&
                data.attempts !== null &&
                'increment' in data.attempts
              ) {
                jobState.attempts += (
                  data.attempts as { increment: number }
                ).increment;
              } else if (typeof data.attempts === 'number') {
                jobState.attempts = data.attempts;
              }
              if ('leaseOwner' in data) {
                jobState.leaseOwner = data.leaseOwner as string | null;
              }
              if ('leaseExpiresAt' in data) {
                jobState.leaseExpiresAt = data.leaseExpiresAt as Date | null;
              }
              if ('startedAt' in data) {
                jobState.startedAt = data.startedAt as Date | null;
              }
              if ('lastError' in data) {
                jobState.lastError = data.lastError as string | null;
              }
              if ('nextRetryAt' in data) {
                jobState.nextRetryAt = data.nextRetryAt as Date | null;
              }
              if ('finishedAt' in data) {
                jobState.finishedAt = data.finishedAt as Date | null;
              }
              return { count: 1 };
            },
          ),
        },
      };
      const documents = {
        read: jest.fn(async () => ({
          markdown: '# Athlete memory',
          timing: [],
          version: 1,
          userEditedAt: null as Date | null,
        })),
        apply: jest.fn(async () => ({ applied: true })),
      };
      const judge = {
        reviseDocument: jest.fn(async () => ({
          decision: {
            operation: 'UPDATE',
            markdown: '# Athlete memory\n- Prefers morning runs',
            timing: [],
            lineage: [
              {
                text: '- Prefers morning runs',
                previousLines: [],
                usesSourceMessage: true,
              },
            ],
          },
          model: 'fixture-model',
        })),
      };
      const worker = new AiCoachMemoryExtractionWorker(
        prisma as never,
        { getPreferredTimezone: async () => 'UTC' } as never,
        documents as never,
        { get: jest.fn(async () => ({ enabled: true })) } as never,
        judge as never,
        { isGranted: async () => true } as never,
      );
      return { worker, jobState, prisma, documents, judge };
    }

    it('rewinds attempts on deferIfTurnStillRunning so 5 consecutive deferrals still leave full retry budget', async () => {
      const h = createStatefulJobHarness({ activeRunForDeferrals: 5 });
      h.judge.reviseDocument.mockRejectedValue(new Error('ETIMEDOUT'));

      // 5 consecutive deferrals while the streaming turn is running.
      for (let i = 0; i < 5; i += 1) {
        await h.worker.processAvailableOnce();
        expect(h.jobState.status).toBe('PENDING');
        expect(h.jobState.attempts).toBe(0);
      }
      expect(h.judge.reviseDocument).not.toHaveBeenCalled();

      // Once the turn finishes, the job still retains all 5 transient retry attempts.
      for (let attempt = 1; attempt <= 4; attempt += 1) {
        await h.worker.processAvailableOnce();
        expect(h.jobState.attempts).toBe(attempt);
        expect(h.jobState.status).toBe('FAILED');
      }
      await h.worker.processAvailableOnce();
      expect(h.jobState.attempts).toBe(5);
      expect(h.jobState.status).toBe('DEAD');
      expect(h.jobState.finishedAt).toBeInstanceOf(Date);
    });

    it('stops deferring after the 10-minute deferral cap so an orphaned running CoachRun cannot stall extraction forever', async () => {
      const h = createStatefulJobHarness({
        activeRunForDeferrals: 99,
        startedAt: new Date(Date.now() - 11 * 60_000),
      });

      await h.worker.processAvailableOnce();
      expect(h.prisma.coachRun.findFirst).not.toHaveBeenCalled();
      expect(h.judge.reviseDocument).toHaveBeenCalledTimes(1);
      expect(h.documents.apply).toHaveBeenCalledTimes(1);
    });

    it('caps deterministic MemoryValidationError outer retries at Math.min(maxAttempts, 2) (at most 4 LLM calls) without leaking validationFeedback', async () => {
      const h = createStatefulJobHarness();
      const sanitizedMsg =
        'Memory document lineage validation failed [code=MISSING_LINEAGE_FOR_CHANGED_LINE, missingCount=1, headings=0, comments=0, bullets=1, other=0]';
      const secretFeedback =
        '1 new or rewritten non-heading line(s) in markdown are missing from lineage. Missing lines:\n  - Secret medical fact never logged';
      h.judge.reviseDocument.mockRejectedValue(
        new MemoryValidationError(sanitizedMsg, {
          code: 'MISSING_LINEAGE_FOR_CHANGED_LINE',
          validationFeedback: secretFeedback,
        }),
      );

      const warnCalls: string[] = [];
      const warnSpy = jest
        .spyOn((await import('@nestjs/common')).Logger.prototype, 'warn')
        .mockImplementation((msg: unknown) => {
          warnCalls.push(String(msg));
        });

      try {
        // Outer attempt #1 -> 2 inner LLM calls -> FAILED
        await h.worker.processAvailableOnce();
        expect(h.jobState.attempts).toBe(1);
        expect(h.jobState.status).toBe('FAILED');
        expect(h.judge.reviseDocument).toHaveBeenCalledTimes(2);

        // Outer attempt #2 -> 2 more inner LLM calls (4 total) -> DEAD
        await h.worker.processAvailableOnce();
        expect(h.jobState.attempts).toBe(2);
        expect(h.jobState.status).toBe('DEAD');
        expect(h.jobState.nextRetryAt).toBeNull();
        expect(h.jobState.finishedAt).toBeInstanceOf(Date);
        expect(h.judge.reviseDocument).toHaveBeenCalledTimes(4);
      } finally {
        warnSpy.mockRestore();
      }

      expect(h.jobState.lastError).toBe(sanitizedMsg);
      expect(h.jobState.lastError).not.toContain('Secret medical fact');
      expect(warnCalls).toHaveLength(2);
      expect(warnCalls[0]).toContain('attempt=1 dead=false');
      expect(warnCalls[1]).toContain('attempt=2 dead=true');
      for (const line of warnCalls) {
        expect(line).toContain(sanitizedMsg);
        expect(line).not.toContain('Secret medical fact');
      }

      // Respect lower configured maxAttempts (Math.min(1, 2) === 1).
      process.env.MEMORY_EXTRACTION_MAX_ATTEMPTS = '1';
      const hSingle = createStatefulJobHarness();
      hSingle.judge.reviseDocument.mockRejectedValue(
        new MemoryValidationError(sanitizedMsg, {
          code: 'MISSING_LINEAGE_FOR_CHANGED_LINE',
          validationFeedback: secretFeedback,
        }),
      );
      await hSingle.worker.processAvailableOnce();
      expect(hSingle.jobState.attempts).toBe(1);
      expect(hSingle.jobState.status).toBe('DEAD');
      expect(hSingle.judge.reviseDocument).toHaveBeenCalledTimes(2);
    });

    it('preserves full maxAttempts retry budget for MemoryDocumentConflictError and transient network errors', async () => {
      const hConflict = createStatefulJobHarness();
      hConflict.documents.apply.mockRejectedValue(
        new MemoryDocumentConflictError('Memory document version conflict'),
      );

      for (let attempt = 1; attempt <= 4; attempt += 1) {
        await hConflict.worker.processAvailableOnce();
        expect(hConflict.jobState.attempts).toBe(attempt);
        expect(hConflict.jobState.status).toBe('FAILED');
      }
      await hConflict.worker.processAvailableOnce();
      expect(hConflict.jobState.attempts).toBe(5);
      expect(hConflict.jobState.status).toBe('DEAD');

      const hNetwork = createStatefulJobHarness();
      hNetwork.judge.reviseDocument.mockRejectedValue(
        new Error('ECONNRESET upstream provider timeout'),
      );
      for (let attempt = 1; attempt <= 4; attempt += 1) {
        await hNetwork.worker.processAvailableOnce();
        expect(hNetwork.jobState.attempts).toBe(attempt);
        expect(hNetwork.jobState.status).toBe('FAILED');
      }
      await hNetwork.worker.processAvailableOnce();
      expect(hNetwork.jobState.attempts).toBe(5);
      expect(hNetwork.jobState.status).toBe('DEAD');
    });

    it('marks MemoryIsolationError DEAD immediately on attempt 1 without inner retry', async () => {
      const h = createStatefulJobHarness();
      h.documents.apply.mockRejectedValue(
        new MemoryIsolationError('Memory job lease was lost'),
      );

      await h.worker.processAvailableOnce();
      expect(h.jobState.attempts).toBe(1);
      expect(h.jobState.status).toBe('DEAD');
      expect(h.jobState.nextRetryAt).toBeNull();
      expect(h.jobState.finishedAt).toBeInstanceOf(Date);
      expect(h.judge.reviseDocument).toHaveBeenCalledTimes(1);
    });
  });
});
