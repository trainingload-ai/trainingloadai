import { describe, expect, it, jest } from '@jest/globals';
import { IntervalsIcuPlanListener } from '../intervals-icu-plan-listener.service';

function createListenerHarness(syncResult: Record<string, unknown>) {
  const executedSql: string[] = [];
  const prisma = {
    $queryRaw: jest
      .fn<(...args: unknown[]) => Promise<unknown[]>>()
      .mockResolvedValueOnce([
        {
          connectionId: 'conn-1',
          userId: 'user-1',
          outboundRevision: BigInt(7),
          token: 'lease-1',
          retryCount: 0,
        },
      ])
      .mockResolvedValueOnce([{ held: true }]),
    $executeRaw: jest.fn(async (strings: TemplateStringsArray) => {
      executedSql.push(strings.join('?'));
      return 1;
    }),
  };
  const planSync = {
    syncUploadWindow: jest.fn(async () => syncResult),
  };

  const listener = new IntervalsIcuPlanListener(prisma as never, planSync as never);
  return { listener, prisma, planSync, executedSql };
}

describe('IntervalsIcuPlanListener (XS09 partial failure retry & revision guard)', () => {
  it('does not advance acknowledged_outbound_revision and schedules next_retry_at when withdrawal or upload fails with 503', async () => {
    const { listener, executedSql } = createListenerHarness({
      enabled: true,
      outcome: 'PARTIAL_FAILURE',
      export: {
        discovered: 0,
        deleted: 0,
        failed: 1,
        errors: ['withdraw:map-1: HTTP 503 Service Unavailable'],
      },
    });

    await listener.handle({ userId: 'user-1', reason: 'workout_deleted' });

    expect(executedSql).toHaveLength(1);
    expect(executedSql[0]).not.toContain('acknowledged_outbound_revision');
    expect(executedSql[0]).toContain('next_retry_at = clock_timestamp() +');
    expect(executedSql[0]).toContain("last_error_code = 'PARTIAL_FAILURE'");
  });

  it('advances acknowledged_outbound_revision when export succeeds with 0 retryable failures', async () => {
    const { listener, executedSql } = createListenerHarness({
      enabled: true,
      outcome: 'SUCCESS',
      export: {
        discovered: 1,
        created: 1,
        failed: 0,
        errors: [],
      },
    });

    await listener.handle({ userId: 'user-1', reason: 'workout_updated' });

    expect(executedSql).toHaveLength(1);
    expect(executedSql[0]).toContain('acknowledged_outbound_revision = GREATEST');
    expect(executedSql[0]).toContain('next_retry_at = NULL');
  });
});
