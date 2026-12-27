import { describe, expect, it, jest } from '@jest/globals';
import { ActivityRecomputeWorkerService } from '../activity-recompute.worker';

function job(overrides: Record<string, unknown> = {}) {
  return {
    id: 'job-1',
    userId: 'user-1',
    metricType: 'ACTIVITY_INPUT' as const,
    sportType: undefined,
    recomputeFrom: new Date('2026-01-01T00:00:00.000Z'),
    recomputeTo: new Date('2026-01-31T00:00:00.000Z'),
    lookbackDays: 60,
    priority: 100,
    replayCheckpoint: {
      schemaVersion: 1,
      nextEffectiveFrom: '2026-01-10T00:00:00.000Z',
      lastActivityId: 42,
    },
    includeActivityIds: [42],
    lockToken: 'owner-old',
    ...overrides,
  };
}

describe('ActivityRecomputeWorkerService claim fencing', () => {
  it('uses the UTC claim instant for reap and claim queries and increments attempts on expired RUNNING takeover', async () => {
    const $queryRaw = jest.fn(async (..._args: unknown[]) => []);
    const worker = new ActivityRecomputeWorkerService(
      { $queryRaw } as never,
      {} as never,
      {} as never,
    );
    await (
      worker as unknown as { claimBatch(size: number): Promise<unknown> }
    ).claimBatch(1);
    expect($queryRaw).toHaveBeenCalledTimes(2);

    const [reapParts, ...reapParameters] = $queryRaw.mock.calls[0];
    const reapSql = (reapParts as TemplateStringsArray).join('?');
    expect(reapSql).toContain("SET status='DEAD'");
    expect(reapSql).toContain('attempts=j.attempts + 1');
    expect(reapSql).toContain('attempts + 1 >= COALESCE(max_attempts, ?)');
    expect(reapSql).toContain('DELETE FROM t_activity_analysis_lease');
    expect(reapSql).not.toContain('NOW()');
    const reapClaimTime = reapParameters[0] as Date;
    expect(reapClaimTime).toBeInstanceOf(Date);

    const [parts, ...parameters] = $queryRaw.mock.calls[1];
    const sql = (parts as TemplateStringsArray).join('?');
    expect(sql).toContain(
      "attempts=CASE WHEN j.status = 'RUNNING' THEN j.attempts + 1 ELSE j.attempts END",
    );
    expect(sql).toContain('attempts < COALESCE(max_attempts, ?)');
    expect(sql).toContain('attempts + 1 < COALESCE(max_attempts, ?)');
    expect(sql).toContain(
      "started_at=COALESCE(j.started_at, ?::timestamptz AT TIME ZONE 'UTC')",
    );
    expect(sql).toContain('updated_at=?');
    expect(sql).not.toContain('NOW()');
    const claimTime = parameters[0] as Date;
    expect(claimTime).toBe(reapClaimTime);
    const dates = parameters.filter(
      (value): value is Date => value instanceof Date,
    );
    expect(dates.filter((value) => value === claimTime)).toHaveLength(5);
  });

  it('passes the persisted cursor and owner token into Replay', async () => {
    const updateMany = jest.fn(async () => ({ count: 1 }));
    const prisma = {
      activityRecomputeJob: { updateMany },
      $transaction: jest.fn(),
    };
    const executor = {
      executeMetricChangeRecompute: jest.fn(async () => ({
        completed: true,
        nextCheckpoint: null,
        processedActivities: 12,
      })),
    };
    const worker = new ActivityRecomputeWorkerService(
      prisma as never,
      { get: jest.fn(() => 3) } as never,
      executor as never,
    );

    await (
      worker as unknown as { processJob(input: unknown): Promise<void> }
    ).processJob(job());

    expect(executor.executeMetricChangeRecompute).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceJobId: 'job-1',
        effectiveFrom: new Date('2026-01-10T00:00:00.000Z'),
        sourceLockToken: 'owner-old',
        includeActivityIds: [42],
        maxActivities: 100,
      }),
    );
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'job-1',
          status: 'RUNNING',
          lockToken: 'owner-old',
        },
        data: expect.objectContaining({ status: 'COMPLETED', lockToken: null }),
      }),
    );
  });

  it('does not let a stale worker overwrite the new owner result', async () => {
    const prisma = {
      activityRecomputeJob: {
        // Completion fenced out because another worker already claimed it.
        updateMany: jest.fn(async () => ({ count: 0 })),
      },
      $transaction: jest.fn(),
    };
    const executor = {
      executeMetricChangeRecompute: jest.fn(async () => ({
        completed: true,
        nextCheckpoint: null,
        processedActivities: 12,
      })),
    };
    const worker = new ActivityRecomputeWorkerService(
      prisma as never,
      { get: jest.fn(() => 3) } as never,
      executor as never,
    );

    await (
      worker as unknown as { processJob(input: unknown): Promise<void> }
    ).processJob(job());

    expect(prisma.activityRecomputeJob.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ lockToken: 'owner-old' }),
      }),
    );
    // A fenced result is discarded; it must not enter the generic failure
    // transaction and mutate attempts/checkpoint owned by the new worker.
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('forces PMC recompute from 24h before recomputeFrom when an activity is deleted or hidden', async () => {
    const updateMany = jest.fn(async () => ({ count: 1 }));
    const prisma = {
      activityRecomputeJob: { updateMany },
      $transaction: jest.fn(),
    };
    const executor = {
      executeMetricChangeRecompute: jest.fn(async () => ({
        completed: true,
        nextCheckpoint: null,
        processedActivities: 0,
      })),
    };
    const worker = new ActivityRecomputeWorkerService(
      prisma as never,
      { get: jest.fn(() => 3) } as never,
      executor as never,
    );

    await (
      worker as unknown as { processJob(input: unknown): Promise<void> }
    ).processJob(
      job({
        replayCheckpoint: null,
        triggerSource: 'activity_deleted',
        recomputeFrom: new Date('2026-11-27T17:00:00.000Z'),
      }),
    );

    expect(executor.executeMetricChangeRecompute).toHaveBeenCalledWith(
      expect.objectContaining({
        effectiveFrom: new Date('2026-11-27T17:00:00.000Z'),
        forcePmcRecomputeFrom: new Date('2026-11-26T17:00:00.000Z'),
      }),
    );
  });

  it.each([
    { reason: 'FITNESS_METRIC_CHANGED', metricType: 'FTP' as const },
    { reason: 'FITNESS_CONTEXT_CHANGED', metricType: 'ZONE_POWER' as const },
    {
      reason: 'ACTIVITY_TIMELINE_DATA_REPAIR',
      metricType: 'DATA_REPAIR' as const,
    },
    { reason: 'PER_USER_DATA_MIGRATION', metricType: 'DATA_REPAIR' as const },
  ])(
    'extends effectiveTo to at least now for delayed suffix job ($reason)',
    async ({ reason, metricType }) => {
      const updateMany = jest.fn(async () => ({ count: 1 }));
      const prisma = {
        activityRecomputeJob: { updateMany },
        $transaction: jest.fn(),
      };
      const executor = {
        executeMetricChangeRecompute: jest.fn(async () => ({
          completed: true,
          nextCheckpoint: null,
          processedActivities: 1,
        })),
      };
      const worker = new ActivityRecomputeWorkerService(
        prisma as never,
        { get: jest.fn(() => 3) } as never,
        executor as never,
      );
      const staleTo = new Date('2026-01-10T09:52:44.000Z');
      const beforeRun = Date.now();

      await (
        worker as unknown as { processJob(input: unknown): Promise<void> }
      ).processJob(
        job({
          reason,
          metricType,
          replayCheckpoint: null,
          recomputeFrom: new Date('2026-01-10T00:00:00.000Z'),
          recomputeTo: staleTo,
        }),
      );

      const call = (
        executor.executeMetricChangeRecompute.mock.calls[0] as unknown[]
      )[0] as { effectiveTo: Date };
      expect(call.effectiveTo.getTime()).toBeGreaterThanOrEqual(beforeRun);
      expect(call.effectiveTo.getTime()).toBeGreaterThan(staleTo.getTime());
    },
  );

  it('preserves future recomputeTo on delayed suffix jobs and keeps explicit recomputeTo on ACTIVITY_INPUT jobs', async () => {
    const updateMany = jest.fn(async () => ({ count: 1 }));
    const prisma = {
      activityRecomputeJob: { updateMany },
      $transaction: jest.fn(),
    };
    const executor = {
      executeMetricChangeRecompute: jest.fn(async () => ({
        completed: true,
        nextCheckpoint: null,
        processedActivities: 0,
      })),
    };
    const worker = new ActivityRecomputeWorkerService(
      prisma as never,
      { get: jest.fn(() => 3) } as never,
      executor as never,
    );

    const futureTo = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await (
      worker as unknown as { processJob(input: unknown): Promise<void> }
    ).processJob(
      job({
        reason: 'FITNESS_METRIC_CHANGED',
        metricType: 'FTP',
        replayCheckpoint: null,
        recomputeTo: futureTo,
      }),
    );
    expect(
      (executor.executeMetricChangeRecompute.mock.calls[0] as unknown[])[0] as {
        effectiveTo: Date;
      },
    ).toMatchObject({ effectiveTo: futureTo });

    const fixedInputTo = new Date('2026-01-15T12:00:00.000Z');
    await (
      worker as unknown as { processJob(input: unknown): Promise<void> }
    ).processJob(
      job({
        reason: 'ACTIVITY_INPUT_CHANGED',
        metricType: 'ACTIVITY_INPUT',
        replayCheckpoint: null,
        recomputeTo: fixedInputTo,
      }),
    );
    expect(
      (executor.executeMetricChangeRecompute.mock.calls[1] as unknown[])[0] as {
        effectiveTo: Date;
      },
    ).toMatchObject({ effectiveTo: fixedInputTo });
  });

  it('forwards checkpoint afterActivityId and extends fixed ACTIVITY_INPUT effectiveTo to persisted checkpoint replayTo', async () => {
    const updateMany = jest.fn(async () => ({ count: 1 }));
    const prisma = {
      activityRecomputeJob: { updateMany },
      $transaction: jest.fn(),
    };
    const executor = {
      executeMetricChangeRecompute: jest.fn(async () => ({
        completed: true,
        nextCheckpoint: null,
        processedActivities: 2,
      })),
    };
    const worker = new ActivityRecomputeWorkerService(
      prisma as never,
      { get: jest.fn(() => 3) } as never,
      executor as never,
    );

    const fixedInputTo = new Date('2026-03-01T10:00:00.000Z');
    const expandedReplayTo = new Date('2026-03-01T14:00:00.000Z');
    await (
      worker as unknown as { processJob(input: unknown): Promise<void> }
    ).processJob(
      job({
        reason: 'ACTIVITY_INPUT_CHANGED',
        metricType: 'ACTIVITY_INPUT',
        recomputeFrom: new Date('2026-03-01T00:00:00.000Z'),
        recomputeTo: fixedInputTo,
        replayCheckpoint: {
          schemaVersion: 1,
          nextEffectiveFrom: '2026-03-01T11:40:00.000Z',
          lastActivityId: 309,
          afterActivityId: 309,
          replayTo: expandedReplayTo.toISOString(),
        },
      }),
    );

    expect(executor.executeMetricChangeRecompute).toHaveBeenCalledWith(
      expect.objectContaining({
        effectiveFrom: new Date('2026-03-01T11:40:00.000Z'),
        afterActivityId: 309,
        effectiveTo: expandedReplayTo,
      }),
    );
  });
});
