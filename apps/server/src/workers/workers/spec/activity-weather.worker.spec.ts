import { describe, expect, it, jest } from '@jest/globals';
import { ActivityWeatherWorkerService } from '../activity-weather.worker';

describe('ActivityWeatherWorkerService', () => {
  it('reaps exhausted expired leases into UNAVAILABLE and claims only rows below maxAttempts with SKIP LOCKED', async () => {
    const queryRaw = jest
      .fn<(...args: unknown[]) => Promise<unknown[]>>()
      .mockResolvedValueOnce([
        {
          id: 'weather-poison',
          activity_id: 99,
          attempt_count: 3,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'weather-1',
          activity_id: 42,
          user_id: 'user-1',
          attempt_count: 2,
        },
      ]);
    const service = new ActivityWeatherWorkerService(
      { $queryRaw: queryRaw } as never,
      {
        get: jest.fn(() => ({
          enabled: true,
          pollMs: 1_000,
          batchSize: 5,
          concurrency: 1,
          maxAttempts: 3,
          leaseMs: 300_000,
        })),
      } as never,
      { isEnabled: jest.fn(() => true) } as never,
    );

    const claimed = await (
      service as unknown as {
        claimBatch(): Promise<Array<Record<string, unknown>>>;
      }
    ).claimBatch();

    expect(queryRaw).toHaveBeenCalledTimes(2);
    const reapStrings = queryRaw.mock.calls[0]![0] as TemplateStringsArray;
    const reapSql = reapStrings.join('?');
    expect(reapSql).toContain("status = 'UNAVAILABLE'");
    expect(reapSql).toContain("unavailable_reason = 'RETRY_EXHAUSTED'");
    expect(reapSql).toContain('attempt_count >= ?');
    expect(queryRaw.mock.calls[0]![3]).toBe('LEASE_EXPIRED_MAX_ATTEMPTS');

    const claimStrings = queryRaw.mock.calls[1]![0] as TemplateStringsArray;
    const claimSql = claimStrings.join('?');
    expect(claimSql).toContain('FOR UPDATE SKIP LOCKED');
    expect(claimSql).toContain('attempt_count < ?');
    expect(claimSql).toContain("status = 'PENDING'");
    expect(claimSql).toContain("status = 'PROCESSING'");
    expect(queryRaw.mock.calls[1]![1]).toBe(3);
    expect(queryRaw.mock.calls[1]![2]).toBe(1);
    expect(claimed).toEqual([
      expect.objectContaining({
        id: 'weather-1',
        activityId: 42,
        userId: 'user-1',
        attemptCount: 2,
        lockToken: expect.any(String),
      }),
    ]);
  });
});
