import { describe, expect, it, jest } from '@jest/globals';
import { SportType, UserFitnessMetricType } from '@prisma/client';
import {
  ActivityRecomputeJobService,
  MAX_COALESCED_RECOMPUTE_TRIGGERS,
} from '../activity-recompute-job.service';

describe('ActivityRecomputeJobService', () => {
  it('scans a direct MANUAL change through the complete causal suffix', async () => {
    const update = jest.fn(async ({ data }: { data: object }) => ({
      id: 'job-1',
      ...data,
    }));
    const findNextManualFitnessMetric = jest.fn();
    const transaction = {
      $executeRaw: jest.fn(async () => 1),
      $queryRaw: jest.fn(async () => [
        {
          id: 'job-1',
          status: 'SCHEDULED',
          recomputeFrom: new Date('2026-01-01T00:00:00.000Z'),
          recomputeTo: new Date('2026-01-02T00:00:00.000Z'),
        },
      ]),
      activityRecomputeJob: {
        update,
      },
    };
    const prisma = {
      $transaction: jest.fn(
        async (work: (tx: typeof transaction) => Promise<unknown>) =>
          work(transaction),
      ),
    };
    const service = new ActivityRecomputeJobService(
      prisma as never,
      { get: jest.fn(() => undefined) } as never,
      {
        getActivityRecomputePolicyForUser: jest.fn(async () => ({
          lookbackDays: 7,
          entitlement: 'FREE',
        })),
        getPreferredTimezone: jest.fn(async () => 'UTC'),
        findNextManualFitnessMetric,
      } as never,
    );

    await service.scheduleFitnessMetricChangeRecompute({
      userId: 'user-1',
      metricType: 'FTP',
      originalType: UserFitnessMetricType.FTP,
      sportType: SportType.CYCLING,
      changedTimes: [Date.parse('2026-01-01T00:00:00.000Z')],
    });

    expect(findNextManualFitnessMetric).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith({
      where: { id: 'job-1' },
      data: expect.objectContaining({
        recomputeFrom: new Date('2026-01-01T00:00:00.000Z'),
        recomputeTo: expect.any(Date),
        lookbackDays: 7,
        priority: 100,
      }),
    });
  });

  it.each([
    [
      '2026-03-08T00:30:00.000Z',
      undefined,
      undefined,
      'UTC',
      '2026-03-08T02:00:00.000Z',
    ],
    [
      '2026-03-07T23:59:00.000Z',
      'Bad/Profile',
      'Bad/Override',
      'UTC',
      '2026-03-08T02:00:00.000Z',
    ],
    [
      '2026-03-08T04:50:00.000Z',
      'America/New_York',
      undefined,
      'America/New_York',
      '2026-03-08T07:00:00.000Z',
    ],
    [
      '2026-03-08T00:30:00.000Z',
      undefined,
      'Asia/Shanghai',
      'Asia/Shanghai',
      '2026-03-08T18:00:00.000Z',
    ],
  ])(
    'schedules a recompute in a validated timezone at %s (%s, %s)',
    async (now, preferred, fallback, zone, availableAt) => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date(now));
      try {
        const update = jest.fn(async ({ data }: { data: object }) => ({
          id: 'job',
          ...data,
        }));
        const tx = {
          $executeRaw: jest.fn(async () => 1),
          $queryRaw: jest.fn(async () => [
            {
              id: 'job',
              status: 'SCHEDULED',
              recomputeFrom: new Date('2026-01-01T00:00:00.000Z'),
              recomputeTo: new Date(now),
            },
          ]),
          activityRecomputeJob: { update },
        };
        const service = new ActivityRecomputeJobService(
          {
            $transaction: async (
              callback: (transaction: typeof tx) => unknown,
            ) => callback(tx),
          } as never,
          {
            get: (key: string) =>
              ({
                'activityRecomputePolicy.defaultTimezone': fallback,
                'activityRecomputePolicy.nightlyJitterMinutes': 0,
              })[key],
          } as never,
          {
            getPreferredTimezone: async () => preferred,
            getActivityRecomputePolicyForUser: async () => ({
              lookbackDays: 7,
              entitlement: 'FREE',
            }),
          } as never,
        );
        await service.scheduleContextChangeRecompute({
          userId: 'user-1',
          contextType: 'PROFILE',
          changedTimes: [Date.parse('2026-01-01T00:00:00.000Z')],
        });
        expect(update).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              availableAt: new Date(availableAt),
              triggerPayload: expect.objectContaining({ timezone: zone }),
            }),
          }),
        );
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it('does not drop a context change that arrives while the deduplicated job is running', async () => {
    const update = jest.fn(
      async ({ data }: { data: { dedupeKey: string } }) => ({
        id: 'job-followup',
        ...data,
      }),
    );
    const queryRaw = jest
      .fn<
        () => Promise<
          Array<{
            id: string;
            status: string;
            recomputeFrom: Date;
            recomputeTo: Date;
          }>
        >
      >()
      .mockResolvedValueOnce([
        {
          id: 'job-running',
          status: 'RUNNING',
          recomputeFrom: new Date('2026-01-01T00:00:00.000Z'),
          recomputeTo: new Date('2026-01-02T00:00:00.000Z'),
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'job-followup',
          status: 'SCHEDULED',
          recomputeFrom: new Date('2026-01-03T00:00:00.000Z'),
          recomputeTo: new Date('2026-01-04T00:00:00.000Z'),
        },
      ]);
    const transaction = {
      $executeRaw: jest.fn(async () => 1),
      $queryRaw: queryRaw,
      activityRecomputeJob: { update },
    };
    const prisma = {
      $transaction: jest.fn(
        async (work: (tx: typeof transaction) => Promise<unknown>) =>
          work(transaction),
      ),
    };
    const service = new ActivityRecomputeJobService(
      prisma as never,
      { get: jest.fn(() => undefined) } as never,
      {
        getActivityRecomputePolicyForUser: jest.fn(async () => ({
          lookbackDays: 7,
          entitlement: 'FREE',
        })),
        getPreferredTimezone: jest.fn(async () => 'UTC'),
      } as never,
    );

    const result = await service.scheduleContextChangeRecompute({
      userId: 'user-1',
      contextType: 'PROFILE',
      changedTimes: [Date.parse('2026-01-03T00:00:00.000Z')],
    });

    expect(result.scheduled).toBe(true);
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({
      where: { id: 'job-followup' },
      data: expect.objectContaining({
        dedupeKey: expect.stringContaining(':followup'),
        recomputeFrom: new Date('2026-01-03T00:00:00.000Z'),
      }),
    });
  });

  it('clamps recomputeTo >= recomputeFrom when MHR/RHR effective date is ahead of current UTC time', async () => {
    jest.useFakeTimers();
    try {
      jest.setSystemTime(new Date('2026-12-14T16:45:00.000Z'));
      const futureUtcMidnight = new Date('2026-12-15T00:00:00.000Z');
      const update = jest.fn(
        async ({ data }: { data: Record<string, unknown> }) => ({
          id: 'job-rhr',
          ...data,
        }),
      );
      const transaction = {
        $executeRaw: jest.fn(async () => 1),
        $queryRaw: jest.fn(async () => [
          {
            id: 'job-rhr',
            status: 'SCHEDULED',
            recomputeFrom: futureUtcMidnight,
            recomputeTo: futureUtcMidnight,
          },
        ]),
        activityRecomputeJob: { update },
      };
      const prisma = {
        $transaction: jest.fn(
          async (work: (tx: typeof transaction) => Promise<unknown>) =>
            work(transaction),
        ),
      };
      const service = new ActivityRecomputeJobService(
        prisma as never,
        { get: jest.fn(() => undefined) } as never,
        {
          getActivityRecomputePolicyForUser: jest.fn(async () => ({
            lookbackDays: 30,
            entitlement: 'PRO',
          })),
          getPreferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
        } as never,
      );

      const result = await service.scheduleFitnessMetricChangeRecompute({
        userId: 'user-1',
        metricType: 'RHR',
        originalType: 'RESTING_HR' as never,
        changedTimes: [Number.NaN, futureUtcMidnight.getTime()],
      });

      expect(result.scheduled).toBe(true);
      expect(update).toHaveBeenCalledWith({
        where: { id: 'job-rhr' },
        data: expect.objectContaining({
          recomputeFrom: futureUtcMidnight,
          recomputeTo: futureUtcMidnight,
        }),
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('coalesces 17 distinct (metricType, sport) and context saves into 1 user-day job with MIN(recomputeFrom), MAX(priority/lookback), bounded deduplicated triggers, and :followup when RUNNING', async () => {
    jest.useFakeTimers();
    try {
      jest.setSystemTime(new Date('2026-12-30T10:00:00.000Z'));

      type Row = {
        id: string;
        dedupeKey: string;
        status: string;
        recomputeFrom: Date;
        recomputeTo: Date;
        priority: number;
        lookbackDays: number;
        availableAt: Date;
        affectedPipelines: unknown;
        triggerPayload: unknown;
        attempts: number;
        lastError: string | null;
      };
      const rowsByKey = new Map<string, Row>();
      let seq = 0;
      const transaction = {
        $executeRaw: jest.fn(
          async (_strings: TemplateStringsArray, ...params: unknown[]) => {
            const [
              id,
              _userId,
              _metricType,
              recomputeFrom,
              recomputeTo,
              lookbackDays,
              availableAt,
              dedupeKey,
            ] = params as [
              string,
              string,
              string,
              Date,
              Date,
              number,
              Date,
              string,
            ];
            if (!rowsByKey.has(dedupeKey)) {
              seq += 1;
              rowsByKey.set(dedupeKey, {
                id: id || `job-${seq}`,
                dedupeKey,
                status: 'SCHEDULED',
                recomputeFrom,
                recomputeTo,
                priority: 100,
                lookbackDays,
                availableAt,
                affectedPipelines: [],
                triggerPayload: null,
                attempts: 0,
                lastError: null,
              });
            }
            return 1;
          },
        ),
        $queryRaw: jest.fn(
          async (_strings: TemplateStringsArray, dedupeKey: string) => {
            const row = rowsByKey.get(dedupeKey);
            return row ? [row] : [];
          },
        ),
        activityRecomputeJob: {
          update: jest.fn(
            async ({
              where,
              data,
            }: {
              where: { id: string };
              data: Record<string, unknown>;
            }) => {
              const target = [...rowsByKey.values()].find(
                (row) => row.id === where.id,
              )!;
              Object.assign(target, data);
              return { ...target };
            },
          ),
        },
      };
      const prisma = {
        $transaction: jest.fn(
          async (work: (tx: typeof transaction) => Promise<unknown>) =>
            work(transaction),
        ),
      };
      const service = new ActivityRecomputeJobService(
        prisma as never,
        {
          get: (key: string) =>
            key === 'activityRecomputePolicy.nightlyJitterMinutes'
              ? 0
              : undefined,
        } as never,
        {
          getActivityRecomputePolicyForUser: jest.fn(async () => ({
            lookbackDays: 30,
            entitlement: 'PRO',
          })),
          getPreferredTimezone: jest.fn(async () => 'UTC'),
        } as never,
      );

      const combinations: Array<{
        metricType:
          | 'FTP'
          | 'CP'
          | 'W_PRIME'
          | 'P_MAX'
          | 'LTHR'
          | 'MHR'
          | 'RHR'
          | 'CS'
          | 'TP'
          | 'VO2_MAX';
        originalType: UserFitnessMetricType;
        sportType?: SportType;
        at: string;
      }> = [
        {
          metricType: 'FTP',
          originalType: UserFitnessMetricType.FTP,
          sportType: SportType.CYCLING,
          at: '2026-12-10T00:00:00.000Z',
        },
        {
          metricType: 'CP',
          originalType: UserFitnessMetricType.CP,
          sportType: SportType.CYCLING,
          at: '2026-12-12T00:00:00.000Z',
        },
        {
          metricType: 'W_PRIME',
          originalType: UserFitnessMetricType.W_PRIME,
          sportType: SportType.CYCLING,
          at: '2026-12-13T00:00:00.000Z',
        },
        {
          metricType: 'P_MAX',
          originalType: UserFitnessMetricType.P_MAX,
          sportType: SportType.CYCLING,
          at: '2026-12-14T00:00:00.000Z',
        },
        {
          metricType: 'FTP',
          originalType: UserFitnessMetricType.FTP,
          sportType: SportType.RUN,
          at: '2026-12-15T00:00:00.000Z',
        },
        {
          metricType: 'CP',
          originalType: UserFitnessMetricType.CP,
          sportType: SportType.RUN,
          at: '2026-12-16T00:00:00.000Z',
        },
        {
          metricType: 'LTHR',
          originalType: UserFitnessMetricType.LTHR,
          sportType: SportType.RUN,
          at: '2026-12-05T00:00:00.000Z',
        },
        {
          metricType: 'LTHR',
          originalType: UserFitnessMetricType.LTHR,
          sportType: SportType.CYCLING,
          at: '2026-12-17T00:00:00.000Z',
        },
        {
          metricType: 'LTHR',
          originalType: UserFitnessMetricType.LTHR,
          sportType: SportType.SWIM,
          at: '2026-12-18T00:00:00.000Z',
        },
        {
          metricType: 'MHR',
          originalType: UserFitnessMetricType.MAX_HR,
          sportType: SportType.UNKNOWN,
          at: '2026-12-01T00:00:00.000Z',
        },
        {
          metricType: 'RHR',
          originalType: UserFitnessMetricType.RESTING_HR,
          sportType: SportType.UNKNOWN,
          at: '2026-12-19T00:00:00.000Z',
        },
        {
          metricType: 'CS',
          originalType: UserFitnessMetricType.CS,
          sportType: SportType.RUN,
          at: '2026-12-20T00:00:00.000Z',
        },
        {
          metricType: 'CS',
          originalType: UserFitnessMetricType.CS,
          sportType: SportType.SWIM,
          at: '2026-12-21T00:00:00.000Z',
        },
        {
          metricType: 'TP',
          originalType: UserFitnessMetricType.TP,
          sportType: SportType.RUN,
          at: '2026-12-22T00:00:00.000Z',
        },
        {
          metricType: 'VO2_MAX',
          originalType: UserFitnessMetricType.VO2_MAX,
          sportType: SportType.UNKNOWN,
          at: '2026-12-23T00:00:00.000Z',
        },
        {
          metricType: 'MHR',
          originalType: UserFitnessMetricType.MAX_HR,
          sportType: SportType.RUN,
          at: '2026-12-24T00:00:00.000Z',
        },
        {
          metricType: 'MHR',
          originalType: UserFitnessMetricType.MAX_HR,
          sportType: SportType.CYCLING,
          at: '2026-12-25T00:00:00.000Z',
        },
      ];

      for (const combo of combinations) {
        await service.scheduleFitnessMetricChangeRecompute({
          userId: 'user-burst',
          metricType: combo.metricType,
          originalType: combo.originalType,
          sportType: combo.sportType,
          changedTimes: [Date.parse(combo.at)],
        });
      }

      // Context change on the same day also coalesces into the same job.
      await service.scheduleContextChangeRecompute({
        userId: 'user-burst',
        contextType: 'PROFILE',
        changedTimes: [Date.parse('2026-12-03T00:00:00.000Z')],
      });

      expect(rowsByKey.size).toBe(1);
      const coalesced = rowsByKey.get(
        'fitness-timeline:user-burst:2026-12-31',
      )!;
      expect(coalesced).toBeDefined();
      expect(coalesced.recomputeFrom).toEqual(
        new Date('2026-12-01T00:00:00.000Z'),
      );
      expect(coalesced.priority).toBe(100);
      expect(coalesced.lookbackDays).toBe(30);
      const payload = coalesced.triggerPayload as {
        triggers: unknown[];
        totalTriggerCount: number;
      };
      expect(payload.triggers).toHaveLength(18);
      expect(payload.triggers.length).toBeLessThanOrEqual(
        MAX_COALESCED_RECOMPUTE_TRIGGERS,
      );
      expect(payload.totalTriggerCount).toBe(18);

      // Re-awaken a FAILED row cleanly while preserving MAX(priority) and MIN(recomputeFrom).
      coalesced.status = 'FAILED';
      coalesced.priority = 200;
      coalesced.attempts = 2;
      coalesced.lastError = 'PREVIOUS_ERROR';
      await service.scheduleFitnessMetricChangeRecompute({
        userId: 'user-burst',
        metricType: 'FTP',
        originalType: UserFitnessMetricType.FTP,
        sportType: SportType.CYCLING,
        changedTimes: [Date.parse('2026-12-26T00:00:00.000Z')],
      });
      expect(coalesced.status).toBe('SCHEDULED');
      expect(coalesced.priority).toBe(200);
      expect(coalesced.attempts).toBe(0);
      expect(coalesced.lastError).toBeNull();
      expect(coalesced.recomputeFrom).toEqual(
        new Date('2026-12-01T00:00:00.000Z'),
      );

      // When the primary key is RUNNING, a new change lands in `:followup`.
      coalesced.status = 'RUNNING';
      await service.scheduleFitnessMetricChangeRecompute({
        userId: 'user-burst',
        metricType: 'LTHR',
        originalType: UserFitnessMetricType.LTHR,
        sportType: SportType.RUN,
        changedTimes: [Date.parse('2026-12-29T00:00:00.000Z')],
      });
      expect(rowsByKey.size).toBe(2);
      expect(
        rowsByKey.has('fitness-timeline:user-burst:2026-12-31:followup'),
      ).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  it('deduplicates and caps changedInstants to 64 on the very first trigger insert', async () => {
    const update = jest.fn(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'job-first-cap',
        ...data,
      }),
    );
    const transaction = {
      $executeRaw: jest.fn(async () => 1),
      $queryRaw: jest.fn(async () => [
        {
          id: 'job-first-cap',
          status: 'SCHEDULED',
          recomputeFrom: new Date('2026-01-01T00:00:00.000Z'),
          recomputeTo: new Date('2026-12-31T00:00:00.000Z'),
          triggerPayload: null,
        },
      ]),
      activityRecomputeJob: { update },
    };
    const prisma = {
      $transaction: jest.fn(
        async (work: (tx: typeof transaction) => Promise<unknown>) =>
          work(transaction),
      ),
    };
    const service = new ActivityRecomputeJobService(
      prisma as never,
      { get: jest.fn(() => undefined) } as never,
      {
        getActivityRecomputePolicyForUser: jest.fn(async () => ({
          lookbackDays: 30,
          entitlement: 'PRO',
        })),
        getPreferredTimezone: jest.fn(async () => 'UTC'),
      } as never,
    );

    const baseMs = Date.parse('2026-06-01T00:00:00.000Z');
    const changedTimes: number[] = [];
    for (let i = 0; i < 80; i += 1) {
      const ts = baseMs + i * 3600_000;
      changedTimes.push(ts, ts);
    }

    await service.scheduleFitnessMetricChangeRecompute({
      userId: 'user-cap',
      metricType: 'FTP',
      originalType: UserFitnessMetricType.FTP,
      sportType: SportType.CYCLING,
      changedTimes,
    });

    const savedData = (
      update.mock.calls[0] as [{ data: Record<string, unknown> }]
    )[0].data;
    const triggerPayload = savedData.triggerPayload as {
      triggers: Array<{ changedInstants: string[] }>;
    };
    expect(triggerPayload.triggers).toHaveLength(1);
    const instants = triggerPayload.triggers[0]!.changedInstants;
    expect(instants.length).toBeLessThanOrEqual(64);
    expect(new Set(instants).size).toBe(instants.length);
    expect([...instants].sort()).toEqual(instants);
  });
});
