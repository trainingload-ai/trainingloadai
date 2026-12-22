import { AthleteStateUpdates } from '@/athlete-state/updates/athlete-state-updates.service';
import { describe, expect, it, jest } from '@jest/globals';
import { Prisma } from '@prisma/client';
import { Test } from '@nestjs/testing';
import { EventEmitter2, EventEmitterModule } from '@nestjs/event-emitter';
import { PrismaService } from '@/prisma/prisma.service';
import {
  HASHTEXT_ADVISORY_XACT_LOCK_SQL,
  REGISTERED_ADVISORY_XACT_LOCK_SQL,
  TRY_HASHTEXT_ADVISORY_XACT_LOCK_SQL,
} from '@/prisma/hashtext-advisory-lock';
import { ATHLETE_STATE_REASSESS_REQUESTED_EVENT } from '@/athlete-state/athlete-state.events';
import {
  consolidateHealthCandidates,
  HealthDataIngestService,
} from '../health-data-ingest.service';
import {
  HealthDataRepository,
  HealthUserLockBusyError,
  MAX_DAILY_LOCK_ATTEMPTS,
} from '../persistence/health-data.repository';

function createService() {
  const prisma = {
    $queryRawUnsafe: jest.fn(async () => [{ locked: true }]),
    $executeRawUnsafe: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    externalHealthSample: {
      upsert: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      findMany: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      updateMany: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    },
    userDailyHealthMetric: {
      upsert: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      update: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      findMany: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      findUnique: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    },
  };
  (prisma as unknown as { $transaction: unknown }).$transaction = jest.fn(
    async (callback: (client: never) => unknown) => callback(prisma as never),
  );
  return {
    prisma,
    service: new HealthDataIngestService(
      prisma as never,
      new HealthDataRepository(prisma as never),
      { requestUpdate: jest.fn(async () => ({})) } as never,
    ),
  };
}

describe('HealthDataIngestService', () => {
  it.each([
    ['BODY_MASS_KG', 70, 'kg'],
    ['RESTING_HEART_RATE_BPM', 55, 'bpm'],
    ['HRV_SDNN_MS', 40, 'ms'],
    ['SLEEP_ASLEEP_SECONDS', 28000, 's'],
    ['SLEEP_SCORE', 80, 'score'],
    ['SLEEP_AVG_HEART_RATE_BPM', 55, 'bpm'],
    ['STEP_COUNT', 2000, 'count'],
    ['VO2_MAX', 50, 'ml/kg/min'],
  ] as const)(
    'persists %s measurements without starting a background AI assessment',
    async (metricType, value, unit) => {
      const { prisma } = createService();
      const module = await Test.createTestingModule({
        imports: [EventEmitterModule.forRoot()],
        providers: [
          HealthDataIngestService,
          HealthDataRepository,
          {
            provide: AthleteStateUpdates,
            useValue: { requestUpdate: jest.fn(async () => ({})) },
          },
          { provide: PrismaService, useValue: prisma },
        ],
      }).compile();
      await module.init();
      const requested = jest.fn();
      module
        .get(EventEmitter2)
        .on(ATHLETE_STATE_REASSESS_REQUESTED_EVENT, requested);
      const date = new Date('2026-06-20T00:00:00.000Z');
      const candidate = {
        provider: 'INTERVALS_ICU' as const,
        metricType,
        externalId: `wellness:${metricType}`,
        localDate: date,
        startTime: date,
        endTime: new Date('2026-06-21T00:00:00.000Z'),
        value,
        unit,
      };
      prisma.externalHealthSample.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          { ...candidate, sourcePriority: 60, aggregation: 'LATEST' },
        ]);
      prisma.externalHealthSample.upsert.mockResolvedValueOnce({
        id: 'sample',
      });
      prisma.externalHealthSample.updateMany.mockResolvedValue({ count: 0 });
      prisma.userDailyHealthMetric.upsert.mockResolvedValueOnce({
        id: 'daily',
      });
      try {
        await module
          .get(HealthDataIngestService)
          .replaceProviderDailyCandidates({
            userId: 'athlete',
            provider: 'INTERVALS_ICU',
            localDate: date,
            managedMetricTypes: [metricType],
            candidates: [candidate],
          });
        expect(prisma.externalHealthSample.upsert).toHaveBeenCalledTimes(1);
        expect(prisma.userDailyHealthMetric.upsert).toHaveBeenCalledWith(
          expect.objectContaining({
            update: expect.objectContaining({
              value,
              selectedProvider: 'INTERVALS_ICU',
            }),
          }),
        );
        expect(requested).not.toHaveBeenCalled();
      } finally {
        await module.close();
      }
    },
  );

  it('keeps only the highest-quality semantic source within one provider', () => {
    const result = consolidateHealthCandidates([
      {
        provider: 'INTERVALS_ICU',
        externalId: 'garmin:hrv:raw',
        startTime: new Date('2026-06-20T00:00:00.000Z'),
        endTime: new Date('2026-06-20T08:00:00.000Z'),
        value: 80,
        unit: 'ms',
        timezone: null,
        sourceName: 'Garmin',
        sourcePriority: 55,
        sourceNamespace: 'garmin',
        aggregation: 'AVG',
        metadata: { qualityRank: 0, sampleCount: 100 },
      },
      {
        provider: 'INTERVALS_ICU',
        externalId: 'garmin:hrv:nightly-summary',
        startTime: new Date('2026-06-20T00:00:00.000Z'),
        endTime: new Date('2026-06-20T08:00:00.000Z'),
        value: 45,
        unit: 'ms',
        timezone: null,
        sourceName: 'Garmin',
        sourcePriority: 55,
        sourceNamespace: 'garmin',
        aggregation: 'AVG',
        metadata: { qualityRank: 10, sampleCount: 1 },
      },
    ]);

    expect(result).toMatchObject({
      value: 45,
      qualityRank: 10,
      lowerQualityCandidateCount: 1,
      candidateCount: 1,
    });
  });

  it('does not double-count partially overlapping SUM intervals', () => {
    const result = consolidateHealthCandidates([
      {
        provider: 'INTERVALS_ICU',
        externalId: 'garmin:steps:a',
        startTime: new Date('2026-06-20T00:00:00.000Z'),
        endTime: new Date('2026-06-20T04:00:00.000Z'),
        value: 400,
        unit: 'count',
        timezone: null,
        sourceName: 'Garmin',
        sourcePriority: 55,
        sourceNamespace: 'garmin',
        aggregation: 'SUM',
        metadata: { sampleCount: 4 },
      },
      {
        provider: 'INTERVALS_ICU',
        externalId: 'garmin:steps:b',
        startTime: new Date('2026-06-20T02:00:00.000Z'),
        endTime: new Date('2026-06-20T06:00:00.000Z'),
        value: 500,
        unit: 'count',
        timezone: null,
        sourceName: 'Garmin',
        sourcePriority: 55,
        sourceNamespace: 'garmin',
        aggregation: 'SUM',
        metadata: { sampleCount: 5 },
      },
    ]);

    expect(result).toMatchObject({
      value: 700,
      overlapCandidateCount: 1,
      candidateCount: 2,
      sampleCount: 7,
    });
  });

  it('discounts overlapping coverage when combining weighted averages', () => {
    const result = consolidateHealthCandidates([
      {
        provider: 'INTERVALS_ICU',
        externalId: 'garmin:hr:a',
        startTime: new Date('2026-06-20T00:00:00.000Z'),
        endTime: new Date('2026-06-20T04:00:00.000Z'),
        value: 60,
        unit: 'bpm',
        timezone: null,
        sourceName: 'Garmin',
        sourcePriority: 55,
        sourceNamespace: 'garmin',
        aggregation: 'AVG',
        metadata: { sampleCount: 4 },
      },
      {
        provider: 'INTERVALS_ICU',
        externalId: 'garmin:hr:b',
        startTime: new Date('2026-06-20T02:00:00.000Z'),
        endTime: new Date('2026-06-20T06:00:00.000Z'),
        value: 80,
        unit: 'bpm',
        timezone: null,
        sourceName: 'Garmin',
        sourcePriority: 55,
        sourceNamespace: 'garmin',
        aggregation: 'AVG',
        metadata: { sampleCount: 4 },
      },
    ]);

    expect(result).toMatchObject({
      overlapCandidateCount: 1,
      candidateCount: 2,
      sampleCount: 6,
    });
    expect(result?.value).toBeCloseTo(73.333333, 5);
  });

  it('isolates incompatible unit or aggregation groups deterministically', () => {
    const result = consolidateHealthCandidates([
      {
        provider: 'INTERVALS_ICU',
        externalId: 'garmin:steps:count',
        startTime: new Date('2026-06-20T00:00:00.000Z'),
        endTime: new Date('2026-06-20T01:00:00.000Z'),
        value: 100,
        unit: 'count',
        timezone: null,
        sourceName: 'Garmin',
        sourcePriority: 55,
        sourceNamespace: 'garmin',
        aggregation: 'SUM',
        metadata: { sampleCount: 10 },
      },
      {
        provider: 'INTERVALS_ICU',
        externalId: 'garmin:steps:invalid-unit',
        startTime: new Date('2026-06-20T01:00:00.000Z'),
        endTime: new Date('2026-06-20T02:00:00.000Z'),
        value: 999,
        unit: 'm',
        timezone: null,
        sourceName: 'Garmin',
        sourcePriority: 55,
        sourceNamespace: 'garmin',
        aggregation: 'SUM',
        metadata: { sampleCount: 2 },
      },
    ]);

    expect(result).toMatchObject({
      value: 100,
      unit: 'count',
      incompatibleCandidateCount: 1,
      candidateCount: 1,
    });
  });

  it('uses observation end time before source update time for LATEST', () => {
    const result = consolidateHealthCandidates([
      {
        provider: 'INTERVALS_ICU',
        externalId: 'garmin:body-battery:older-observation',
        startTime: new Date('2026-06-20T08:00:00.000Z'),
        endTime: new Date('2026-06-20T08:00:00.000Z'),
        sourceUpdatedAt: new Date('2026-06-21T12:00:00.000Z'),
        value: 30,
        unit: 'score',
        timezone: null,
        sourceName: 'Garmin',
        sourcePriority: 55,
        sourceNamespace: 'garmin',
        aggregation: 'LATEST',
        metadata: null,
      },
      {
        provider: 'INTERVALS_ICU',
        externalId: 'garmin:body-battery:newer-observation',
        startTime: new Date('2026-06-20T18:00:00.000Z'),
        endTime: new Date('2026-06-20T18:00:00.000Z'),
        sourceUpdatedAt: new Date('2026-06-20T19:00:00.000Z'),
        value: 70,
        unit: 'score',
        timezone: null,
        sourceName: 'Garmin',
        sourcePriority: 55,
        sourceNamespace: 'garmin',
        aggregation: 'LATEST',
        metadata: null,
      },
    ]);

    expect(result?.value).toBe(70);
  });

  it('stores the external candidate and selects it when no daily metric exists', async () => {
    const { prisma, service } = createService();
    prisma.externalHealthSample.upsert.mockResolvedValueOnce({});
    prisma.externalHealthSample.findMany.mockResolvedValueOnce([
      {
        provider: 'MANUAL',
        externalId: 'polar:daily:user:20260703:STEP_COUNT',
        startTime: new Date('2026-07-03T00:00:00.000Z'),
        endTime: new Date('2026-07-04T00:00:00.000Z'),
        value: 12345,
        unit: 'count',
        timezone: null,
        sourceName: 'Polar',
        sourcePriority: 70,
        sourceNamespace: 'polar:api',
        aggregation: 'SUM',
        metadata: null,
      },
    ]);
    prisma.userDailyHealthMetric.upsert.mockResolvedValueOnce({
      id: 'daily-metric-1',
    });

    await expect(
      service.ingestCandidate({
        userId: 'user-1',
        candidate: {
          provider: 'MANUAL',
          metricType: 'STEP_COUNT',
          externalId: 'polar:daily:user:20260703:STEP_COUNT',
          localDate: new Date('2026-07-03T00:00:00.000Z'),
          startTime: new Date('2026-07-03T00:00:00.000Z'),
          endTime: new Date('2026-07-04T00:00:00.000Z'),
          value: 12345,
          unit: 'count',
          sourceObjectId: 'source-1',
          snapshotId: 'snapshot-1',
          sourceNamespace: 'polar:api',
          sourcePriority: 70,
          aggregation: 'SUM',
          sourceName: 'Polar',
          metadata: { providerField: 'steps' },
        },
      }),
    ).resolves.toEqual({ projected: true, selected: true });

    expect(prisma.externalHealthSample.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          provider: 'MANUAL',
          metricType: 'STEP_COUNT',
          value: 12345,
          sourcePriority: 70,
          sourceObjectId: 'source-1',
          snapshotId: 'snapshot-1',
          sourceNamespace: 'polar:api',
          aggregation: 'SUM',
        }),
      }),
    );
    expect(prisma.userDailyHealthMetric.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          selectedProvider: 'MANUAL',
          value: 12345,
        }),
      }),
    );
    expect(prisma.externalHealthSample.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        userId: 'user-1',
        localDate: new Date('2026-07-03T00:00:00.000Z'),
        metricType: 'STEP_COUNT',
        deletedAt: null,
        projectToDaily: true,
      }),
      data: { dailyMetricId: 'daily-metric-1' },
    });
  });

  it('keeps the selected provider when the incoming provider has lower priority', async () => {
    const { prisma, service } = createService();
    prisma.externalHealthSample.upsert.mockResolvedValueOnce({});
    prisma.externalHealthSample.findMany.mockResolvedValueOnce([
      {
        provider: 'MANUAL',
        externalId: 'manual:20260703:STEP_COUNT',
        startTime: new Date('2026-07-03T00:00:00.000Z'),
        endTime: new Date('2026-07-04T00:00:00.000Z'),
        value: 10000,
        unit: 'count',
        timezone: null,
        sourceName: 'Manual',
        sourcePriority: 80,
        sourceNamespace: 'manual',
        aggregation: 'SUM',
        metadata: null,
      },
      {
        provider: 'GARMIN',
        externalId: 'garmin:daily:user:20260703:STEP_COUNT',
        startTime: new Date('2026-07-03T00:00:00.000Z'),
        endTime: new Date('2026-07-04T00:00:00.000Z'),
        value: 9000,
        unit: 'count',
        timezone: null,
        sourceName: 'GARMIN',
        sourcePriority: 40,
        sourceNamespace: 'garmin:personal',
        aggregation: 'SUM',
        metadata: null,
      },
    ]);
    prisma.userDailyHealthMetric.upsert.mockResolvedValueOnce({});

    await expect(
      service.ingestCandidate({
        userId: 'user-1',
        candidate: {
          provider: 'GARMIN',
          metricType: 'STEP_COUNT',
          externalId: 'garmin:daily:user:20260703:STEP_COUNT',
          localDate: new Date('2026-07-03T00:00:00.000Z'),
          startTime: new Date('2026-07-03T00:00:00.000Z'),
          endTime: new Date('2026-07-04T00:00:00.000Z'),
          value: 9000,
          unit: 'count',
          sourceName: 'GARMIN',
        },
      }),
    ).resolves.toEqual({ projected: true, selected: false });

    expect(prisma.userDailyHealthMetric.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          selectedProvider: 'MANUAL',
          value: 10000,
          sourceBreakdown: expect.objectContaining({
            MANUAL: expect.objectContaining({ value: 10000 }),
            GARMIN: expect.objectContaining({
              value: 9000,
              priority: 40,
            }),
          }),
        }),
      }),
    );
  });

  it('merges complementary same-provider chunks before selecting the provider', async () => {
    const { prisma, service } = createService();
    prisma.externalHealthSample.findMany.mockResolvedValueOnce([
      {
        provider: 'INTERVALS_ICU',
        externalId: 'garmin:chunk:1',
        startTime: new Date('2026-06-20T00:00:00.000Z'),
        endTime: new Date('2026-06-20T01:00:00.000Z'),
        value: 190,
        unit: 'count',
        timezone: 'Asia/Shanghai',
        sourceName: 'Garmin 24x7 FIT',
        sourcePriority: 55,
        sourceNamespace: 'garmin:china:export',
        aggregation: 'SUM',
        metadata: { sampleCount: 3 },
      },
      {
        provider: 'INTERVALS_ICU',
        externalId: 'garmin:chunk:2',
        startTime: new Date('2026-06-20T01:00:00.000Z'),
        endTime: new Date('2026-06-20T05:00:00.000Z'),
        value: 4922,
        unit: 'count',
        timezone: 'Asia/Shanghai',
        sourceName: 'Garmin 24x7 FIT',
        sourcePriority: 55,
        sourceNamespace: 'garmin:china:export',
        aggregation: 'SUM',
        metadata: { sampleCount: 10 },
      },
      {
        provider: 'INTERVALS_ICU',
        externalId: 'garmin:chunk:2:duplicate',
        startTime: new Date('2026-06-20T01:00:00.000Z'),
        endTime: new Date('2026-06-20T05:00:00.000Z'),
        value: 4922,
        unit: 'count',
        timezone: 'Asia/Shanghai',
        sourceName: 'Garmin 24x7 FIT',
        sourcePriority: 55,
        sourceNamespace: 'garmin:china:export',
        aggregation: 'SUM',
        metadata: { sampleCount: 10 },
      },
    ]);
    prisma.userDailyHealthMetric.upsert.mockResolvedValueOnce({});

    await service.rebuildDailyMetric({
      userId: 'user-1',
      localDate: new Date('2026-06-20T00:00:00.000Z'),
      metricType: 'STEP_COUNT',
    });

    expect(prisma.externalHealthSample.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ projectToDaily: true }),
      }),
    );

    expect(prisma.userDailyHealthMetric.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          selectedProvider: 'INTERVALS_ICU',
          value: 5112,
          sourceBreakdown: expect.objectContaining({
            INTERVALS_ICU: expect.objectContaining({
              candidateCount: 2,
              duplicateCandidateCount: 1,
              sampleCount: 13,
            }),
          }),
        }),
      }),
    );
    expect(prisma.$queryRawUnsafe).toHaveBeenCalledWith(
      TRY_HASHTEXT_ADVISORY_XACT_LOCK_SQL,
      'health-daily-user|user-1',
    );
    expect(prisma.$executeRawUnsafe.mock.calls.slice(0, 3)).toEqual([
      ["SET LOCAL lock_timeout = '1500ms'"],
      [
        HASHTEXT_ADVISORY_XACT_LOCK_SQL,
        'health-daily|user-1|2026-06-20|STEP_COUNT',
      ],
      [
        REGISTERED_ADVISORY_XACT_LOCK_SQL,
        'health-daily|user-1|2026-06-20|STEP_COUNT',
      ],
    ]);
  });

  it('atomically removes a missing authoritative candidate and reselects another provider', async () => {
    const { prisma, service } = createService();
    prisma.externalHealthSample.findMany
      .mockResolvedValueOnce([{ externalId: 'apple:steps' }])
      .mockResolvedValueOnce([
        {
          provider: 'INTERVALS_ICU',
          externalId: 'garmin:steps',
          startTime: new Date('2026-06-20T00:00:00.000Z'),
          endTime: new Date('2026-06-21T00:00:00.000Z'),
          value: 5000,
          unit: 'count',
          timezone: 'Asia/Shanghai',
          sourceName: 'Garmin',
          sourcePriority: 55,
          sourceNamespace: 'garmin:china:export',
          aggregation: 'SUM',
          metadata: { sampleCount: 10 },
        },
      ]);
    prisma.externalHealthSample.updateMany.mockResolvedValueOnce({ count: 1 });
    prisma.userDailyHealthMetric.upsert.mockResolvedValueOnce({});

    await service.replaceProviderDailyCandidates({
      userId: 'user-1',
      provider: 'MANUAL',
      connectionId: 'connection-1',
      localDate: new Date('2026-06-20T00:00:00.000Z'),
      managedMetricTypes: ['STEP_COUNT'],
      candidates: [],
    });

    expect(prisma.externalHealthSample.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          provider: 'MANUAL',
          connectionId: 'connection-1',
          metricType: { in: ['STEP_COUNT'] },
        }),
        data: { deletedAt: expect.any(Date) },
      }),
    );
    expect(prisma.userDailyHealthMetric.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          selectedProvider: 'INTERVALS_ICU',
          value: 5000,
        }),
      }),
    );
  });

  it('unlinks deleted and raw-only sources before attaching valid sources', async () => {
    const { prisma, service } = createService();
    prisma.externalHealthSample.findMany.mockResolvedValueOnce([
      {
        provider: 'MANUAL',
        externalId: 'polar:steps',
        startTime: new Date('2026-07-03T00:00:00.000Z'),
        endTime: new Date('2026-07-04T00:00:00.000Z'),
        value: 5000,
        unit: 'count',
        timezone: null,
        sourceName: 'Polar',
        sourcePriority: 70,
        sourceNamespace: 'polar:api',
        aggregation: 'LATEST',
        metadata: null,
      },
    ]);
    prisma.userDailyHealthMetric.upsert.mockResolvedValueOnce({
      id: 'daily-metric-1',
    });

    await service.rebuildDailyMetric({
      userId: 'user-1',
      localDate: new Date('2026-07-03T00:00:00.000Z'),
      metricType: 'STEP_COUNT',
    });

    expect(prisma.externalHealthSample.updateMany).toHaveBeenNthCalledWith(1, {
      where: {
        userId: 'user-1',
        localDate: new Date('2026-07-03T00:00:00.000Z'),
        metricType: 'STEP_COUNT',
        OR: expect.arrayContaining([
          { projectToDaily: false },
          { deletedAt: { not: null } },
        ]),
      },
      data: { dailyMetricId: null },
    });
  });

  it('persists raw-only eligibility and does not create a daily metric', async () => {
    const { prisma, service } = createService();
    prisma.externalHealthSample.upsert.mockResolvedValueOnce({
      id: 'raw-sample-1',
      dailyMetricId: null,
    });

    await expect(
      service.ingestCandidate({
        userId: 'user-1',
        candidate: {
          provider: 'INTERVALS_ICU',
          metricType: 'STEP_COUNT',
          externalId: 'suunto:raw-steps:1',
          localDate: new Date('2026-07-03T00:00:00.000Z'),
          startTime: new Date('2026-07-03T08:00:00.000Z'),
          endTime: new Date('2026-07-03T08:00:00.000Z'),
          value: 123,
          unit: 'count',
          projectToDaily: false,
        },
      }),
    ).resolves.toEqual({ projected: false, selected: false });

    expect(prisma.externalHealthSample.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ projectToDaily: false }),
        update: expect.objectContaining({ projectToDaily: false }),
      }),
    );
    expect(prisma.userDailyHealthMetric.upsert).not.toHaveBeenCalled();
  });

  it('ingests independent health candidates with at most four workers', async () => {
    const { prisma, service } = createService();
    let active = 0;
    let peak = 0;
    prisma.externalHealthSample.upsert.mockImplementation(async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active -= 1;
      return { id: 'sample', dailyMetricId: null };
    });
    const localDate = new Date('2026-07-03T00:00:00.000Z');

    await expect(
      service.ingestCandidates({
        userId: 'user-1',
        candidates: Array.from({ length: 7 }, (_, index) => ({
          provider: 'INTERVALS_ICU' as const,
          metricType: 'HEART_RATE_SAMPLE_BPM',
          externalId: `suunto:heart-rate:${index}`,
          localDate,
          startTime: new Date(`2026-07-03T08:0${index}:00.000Z`),
          endTime: new Date(`2026-07-03T08:0${index}:00.000Z`),
          value: 120 + index,
          unit: 'bpm',
          projectToDaily: false,
        })),
      }),
    ).resolves.toMatchObject({ sampleCount: 7, projectedCount: 0 });

    expect(peak).toBe(4);
    expect(prisma.externalHealthSample.upsert).toHaveBeenCalledTimes(7);
  });

  it('retires the original day when a complete raw source summary moves local dates', async () => {
    const { prisma, service } = createService();
    prisma.externalHealthSample.findMany.mockResolvedValueOnce([
      { externalId: 'source:hydration:one', dailyMetricId: null },
    ]);
    prisma.externalHealthSample.updateMany.mockResolvedValueOnce({ count: 1 });
    await service.replaceProviderRawCandidates({
      userId: 'user-1',
      provider: 'MANUAL',
      connectionId: 'connection-1',
      localDate: new Date('2026-11-02T00:00:00Z'),
      managedMetricTypes: ['HYDRATION_ML'],
      externalIdPrefix: 'source:hydration:',
      candidates: [],
    });
    const where = prisma.externalHealthSample.updateMany.mock.calls[0][0].where;
    expect(where).not.toHaveProperty('localDate');
    expect(where).toMatchObject({
      userId: 'user-1',
      provider: 'MANUAL',
      connectionId: 'connection-1',
      projectToDaily: false,
      externalId: { startsWith: 'source:hydration:' },
    });
  });

  it('tombstones raw points missing from an authoritative provider day', async () => {
    const { prisma, service } = createService();
    prisma.externalHealthSample.findMany.mockResolvedValueOnce([
      { externalId: 'polar:continuous-hr:user:2026-07-03:08:00:00:0' },
    ]);
    prisma.externalHealthSample.updateMany.mockResolvedValueOnce({ count: 1 });

    await expect(
      service.replaceProviderRawCandidates({
        userId: 'user-1',
        provider: 'MANUAL',
        connectionId: 'connection-1',
        localDate: new Date('2026-07-03T00:00:00.000Z'),
        managedMetricTypes: ['HEART_RATE_SAMPLE_BPM'],
        candidates: [],
      }),
    ).resolves.toMatchObject({
      sampleCount: 0,
      previousCount: 1,
      deletedCount: 1,
      rebuiltCount: 0,
    });

    expect(prisma.externalHealthSample.updateMany).toHaveBeenCalledWith({
      where: {
        userId: 'user-1',
        provider: 'MANUAL',
        connectionId: 'connection-1',
        localDate: new Date('2026-07-03T00:00:00.000Z'),
        metricType: { in: ['HEART_RATE_SAMPLE_BPM'] },
        projectToDaily: false,
        deletedAt: null,
      },
      data: { deletedAt: expect.any(Date) },
    });
  });

  it('cleans and rebuilds the old day when a scoped source moves dates', async () => {
    const { prisma, service } = createService();
    prisma.externalHealthSample.findMany
      .mockResolvedValueOnce([
        { externalId: 'suunto:sleep:1:SLEEP_SCORE', dailyMetricId: 'old-day' },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    prisma.externalHealthSample.upsert.mockResolvedValueOnce({
      id: 'sample-1',
      dailyMetricId: 'old-day',
    });
    prisma.externalHealthSample.updateMany.mockResolvedValueOnce({ count: 0 });
    prisma.userDailyHealthMetric.findMany.mockResolvedValueOnce([
      {
        date: new Date('2026-06-20T00:00:00.000Z'),
        metricType: 'SLEEP_SCORE',
      },
    ]);
    prisma.userDailyHealthMetric.findUnique
      .mockResolvedValueOnce({ id: 'old-day', value: 80, semanticVersion: 1 })
      .mockResolvedValueOnce(null);

    await service.replaceProviderDailyCandidates({
      userId: 'user-1',
      provider: 'INTERVALS_ICU',
      localDate: new Date('2026-06-21T00:00:00.000Z'),
      managedMetricTypes: ['SLEEP_SCORE'],
      externalIdPrefix: 'suunto:sleep:1:',
      candidates: [
        {
          provider: 'INTERVALS_ICU',
          metricType: 'SLEEP_SCORE',
          externalId: 'suunto:sleep:1:SLEEP_SCORE',
          localDate: new Date('2026-06-21T00:00:00.000Z'),
          startTime: new Date('2026-06-20T22:00:00.000Z'),
          endTime: new Date('2026-06-21T06:00:00.000Z'),
          value: 80,
          unit: 'score',
        },
      ],
    });

    expect(prisma.externalHealthSample.findMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: expect.not.objectContaining({
          localDate: expect.anything(),
        }),
      }),
    );
    expect(prisma.userDailyHealthMetric.update).toHaveBeenCalledWith({
      where: {
        userId_date_metricType: {
          userId: 'user-1',
          date: new Date('2026-06-20T00:00:00.000Z'),
          metricType: 'SLEEP_SCORE',
        },
      },
      data: expect.objectContaining({
        value: null,
        semanticVersion: 2,
        revisions: {
          create: expect.objectContaining({ status: 'WITHDRAWN', version: 2 }),
        },
      }),
    });
  });

  it('writes explicit null and DbNull when replacing a sample with omitted optional quality/metadata fields', async () => {
    const { prisma, service } = createService();
    prisma.externalHealthSample.upsert.mockResolvedValueOnce({
      id: 'sample-1',
      dailyMetricId: null,
    });

    await service.upsertExternalSample({
      userId: 'user-1',
      candidate: {
        provider: 'GARMIN',
        metricType: 'STEP_COUNT',
        externalId: 'garmin:steps:1',
        localDate: new Date('2026-06-20T00:00:00.000Z'),
        startTime: new Date('2026-06-20T00:00:00.000Z'),
        endTime: new Date('2026-06-21T00:00:00.000Z'),
        value: 4500,
        unit: 'count',
      },
    });

    expect(prisma.externalHealthSample.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          connectionId: null,
          sourceObjectId: null,
          snapshotId: null,
          sourceNamespace: null,
          timezone: null,
          sourceName: null,
          sourceUpdatedAt: null,
          rawPayload: Prisma.DbNull,
          metadata: Prisma.DbNull,
          deletedAt: null,
        }),
      }),
    );
  });

  it('retries daily user lock contention outside the transaction with bounded attempts and rethrows on exhaustion', async () => {
    const wait = jest.fn(async () => undefined);
    const repo = new HealthDataRepository({} as never);
    const unknown55p03 = new Prisma.PrismaClientUnknownRequestError(
      'Error occurred during query execution:\nConnectorError(ConnectorError { user_facing_error: None, kind: QueryError(PostgresError { code: "55P03", message: "canceling statement due to lock timeout", severity: "ERROR", detail: None }), transient: false })',
      { clientVersion: '6.19.3' },
    );

    const transientWork = jest
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new HealthUserLockBusyError())
      .mockRejectedValueOnce(unknown55p03)
      .mockResolvedValueOnce('ok');
    await expect(
      repo.withDailyLockRetry(transientWork, { wait }),
    ).resolves.toBe('ok');
    expect(transientWork).toHaveBeenCalledTimes(3);
    expect(wait).toHaveBeenCalledTimes(2);

    wait.mockClear();
    const busy = new HealthUserLockBusyError();
    const exhaustedWork = jest
      .fn<() => Promise<string>>()
      .mockRejectedValue(busy);
    await expect(repo.withDailyLockRetry(exhaustedWork, { wait })).rejects.toBe(
      busy,
    );
    expect(exhaustedWork).toHaveBeenCalledTimes(MAX_DAILY_LOCK_ATTEMPTS);
    expect(wait).toHaveBeenCalledTimes(MAX_DAILY_LOCK_ATTEMPTS - 1);

    wait.mockClear();
    const nonLockError = new Error('constraint violation');
    const nonLockWork = jest
      .fn<() => Promise<string>>()
      .mockRejectedValue(nonLockError);
    await expect(repo.withDailyLockRetry(nonLockWork, { wait })).rejects.toBe(
      nonLockError,
    );
    expect(nonLockWork).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();
  });

  it('chunks large daily key rebuilds into bounded set-based batches under parameter limits', async () => {
    const dailyFindMany = jest.fn(async () => []);
    const dailyCreateMany = jest.fn(async () => ({ count: 0 }));
    const revisionCreateMany = jest.fn(async () => ({ count: 0 }));
    const sampleFindMany = jest.fn(async () => []);
    const sampleUpdateMany = jest.fn(async () => ({ count: 0 }));
    const $executeRaw = jest.fn(async () => 0);
    const $executeRawUnsafe = jest.fn(async () => 0);
    const $queryRawUnsafe = jest.fn(async () => [{ locked: true }]);
    const tx = {
      $executeRaw,
      $executeRawUnsafe,
      $queryRawUnsafe,
      userDailyHealthMetric: {
        findMany: dailyFindMany,
        createMany: dailyCreateMany,
        findUnique: jest.fn(),
        upsert: jest.fn(),
      },
      healthDailyFactRevision: {
        createMany: revisionCreateMany,
      },
      externalHealthSample: {
        findMany: sampleFindMany,
        updateMany: sampleUpdateMany,
      },
    };
    const prisma = {
      ...tx,
      $transaction: jest.fn(
        async (work: (client: unknown) => Promise<unknown>) => work(tx),
      ),
    };
    const service = new HealthDataIngestService(
      prisma as never,
      new HealthDataRepository(prisma as never),
      { requestUpdate: jest.fn(async () => ({})) } as never,
    );
    const baseMs = Date.UTC(2020, 0, 1);
    const keys = Array.from({ length: 1250 }, (_, index) => ({
      localDate: new Date(baseMs + index * 86_400_000),
      metricType: 'STEP_COUNT',
    }));

    await expect(
      service.rebuildDailyMetrics({ userId: 'user-1', keys }),
    ).resolves.toEqual({ rebuiltCount: 1250 });

    // 1250 keys / 200 per chunk = 7 bounded transactions & 7 set-based queries.
    expect(prisma.$transaction).toHaveBeenCalledTimes(7);
    expect(dailyFindMany).toHaveBeenCalledTimes(7);
    expect(sampleFindMany).toHaveBeenCalledTimes(7);
    expect(tx.userDailyHealthMetric.findUnique).not.toHaveBeenCalled();
    for (const call of dailyFindMany.mock.calls as Array<
      [{ where: { date: { in: Date[] } } }]
    >) {
      expect(call[0].where.date.in.length).toBeLessThanOrEqual(200);
    }
  });

  it.each(['standalone', 'shared-tx'] as const)(
    'defers Athlete State requestUpdate until all 200-key chunks finish (%s) and passes the newest changed date',
    async (mode) => {
      jest.useFakeTimers().setSystemTime(new Date('2026-08-10T12:00:00.000Z'));
      try {
        const events: string[] = [];
        const olderRecentDate = new Date('2026-07-20T00:00:00.000Z');
        const newestRecentDate = new Date('2026-08-09T00:00:00.000Z');
        const olderKey = `${olderRecentDate.toISOString().slice(0, 10)}|SLEEP_SCORE`;
        const newestKey = `${newestRecentDate.toISOString().slice(0, 10)}|SLEEP_SCORE`;
        let chunkIndex = 0;

        const dailyFindMany = jest.fn(async () => []);
        const dailyCreateMany = jest.fn(async () => {
          events.push(`chunk-write:${++chunkIndex}`);
          return { count: 1 };
        });
        const revisionCreateMany = jest.fn(async () => ({ count: 1 }));
        const sampleFindMany = jest.fn(
          async ({
            where,
          }: {
            where: { localDate: { in: Date[] }; metricType: { in: string[] } };
          }) => {
            const dates = new Set(
              where.localDate.in.map((d) => d.toISOString().slice(0, 10)),
            );
            const result: Array<Record<string, unknown>> = [];
            if (dates.has('2026-07-20')) {
              result.push({
                id: 'sample-old',
                localDate: olderRecentDate,
                metricType: 'SLEEP_SCORE',
                deletedAt: null,
                dailyMetricId: null,
                snapshotId: null,
                snapshot: null,
                provider: 'GARMIN',
                externalId: 'garmin:sleep:old',
                startTime: olderRecentDate,
                endTime: new Date(+olderRecentDate + 3600_000),
                value: 72,
                unit: 'score',
                timezone: 'UTC',
                sourceName: 'Garmin',
                sourcePriority: 60,
                sourceUpdatedAt: null,
                sourceNamespace: 'garmin',
                aggregation: 'SCORE',
                metadata: null,
              });
            }
            if (dates.has('2026-08-09')) {
              result.push({
                id: 'sample-new',
                localDate: newestRecentDate,
                metricType: 'SLEEP_SCORE',
                deletedAt: null,
                dailyMetricId: null,
                snapshotId: null,
                snapshot: null,
                provider: 'GARMIN',
                externalId: 'garmin:sleep:new',
                startTime: newestRecentDate,
                endTime: new Date(+newestRecentDate + 3600_000),
                value: 88,
                unit: 'score',
                timezone: 'UTC',
                sourceName: 'Garmin',
                sourcePriority: 60,
                sourceUpdatedAt: null,
                sourceNamespace: 'garmin',
                aggregation: 'SCORE',
                metadata: null,
              });
            }
            return result;
          },
        );
        const $executeRaw = jest.fn(async () => 0);
        const $executeRawUnsafe = jest.fn(async () => 0);
        const $queryRawUnsafe = jest.fn(async () => [{ locked: true }]);
        const tx = {
          $executeRaw,
          $executeRawUnsafe,
          $queryRawUnsafe,
          userDailyHealthMetric: {
            findMany: dailyFindMany,
            createMany: dailyCreateMany,
            findUnique: jest.fn(),
            upsert: jest.fn(),
          },
          healthDailyFactRevision: {
            createMany: revisionCreateMany,
          },
          externalHealthSample: {
            findMany: sampleFindMany,
            updateMany: jest.fn(async () => ({ count: 0 })),
          },
        };
        const prisma = {
          ...tx,
          $transaction: jest.fn(
            async (work: (client: unknown) => Promise<unknown>) => {
              const out = await work(tx);
              events.push(`tx-commit:${chunkIndex}`);
              return out;
            },
          ),
        };
        const requestUpdate = jest.fn(
          async (
            input: { healthDate?: Date; triggerRef?: string },
            dbArg?: unknown,
          ) => {
            events.push(
              `requestUpdate:${input.triggerRef}:${dbArg ? 'tx' : 'post-tx'}`,
            );
            return { status: 'QUEUED' };
          },
        );
        const service = new HealthDataIngestService(
          prisma as never,
          new HealthDataRepository(prisma as never),
          { requestUpdate } as never,
        );

        // 210 STEP_COUNT filler days between 2025-01-01 and 2025-07-29 + two recent SLEEP_SCORE
        // days placed across separate 200-key chunks (older in chunk 1, newest in chunk 2).
        const fillerStart = Date.UTC(2025, 0, 1);
        const keys = [
          { localDate: olderRecentDate, metricType: 'SLEEP_SCORE' },
          ...Array.from({ length: 199 }, (_, index) => ({
            localDate: new Date(fillerStart + index * 86_400_000),
            metricType: 'STEP_COUNT',
          })),
          ...Array.from({ length: 5 }, (_, index) => ({
            localDate: new Date(Date.UTC(2026, 7, 1 + index)),
            metricType: 'STEP_COUNT',
          })),
          { localDate: newestRecentDate, metricType: 'SLEEP_SCORE' },
        ];
        expect(olderKey).not.toBe(newestKey);

        await service.rebuildDailyMetrics(
          { userId: 'user-1', keys },
          mode === 'shared-tx' ? (tx as never) : undefined,
        );

        expect(dailyFindMany).toHaveBeenCalledTimes(2);
        expect(requestUpdate).toHaveBeenCalledTimes(1);
        expect(requestUpdate).toHaveBeenCalledWith(
          {
            userId: 'user-1',
            triggerType: 'HEALTH_FACT_CHANGED',
            healthDate: newestRecentDate,
            triggerRef: '2026-08-09:SLEEP_SCORE',
          },
          mode === 'shared-tx' ? tx : undefined,
        );
        if (mode === 'standalone') {
          expect(events).toEqual([
            'chunk-write:1',
            'tx-commit:1',
            'chunk-write:2',
            'tx-commit:2',
            'requestUpdate:2026-08-09:SLEEP_SCORE:post-tx',
          ]);
        } else {
          expect(events).toEqual([
            'chunk-write:1',
            'chunk-write:2',
            'requestUpdate:2026-08-09:SLEEP_SCORE:tx',
          ]);
        }
      } finally {
        jest.useRealTimers();
      }
    },
  );
});
