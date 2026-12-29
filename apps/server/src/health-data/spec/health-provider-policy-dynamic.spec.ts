import { describe, expect, it, jest } from '@jest/globals';
import { HealthDataProvider, HealthMetricType } from '@prisma/client';
import {
  HEALTH_FACT_PROVIDERS,
  registerHealthDataProviderPolicyExtension,
  resolveHealthFactProviders,
} from '../health-data-provider-policy.port';
import {
  canEvaluateHealthProvider,
  healthDailyFactSourceWhere,
  healthSessionFactSourceWhere,
} from '../health-fact-eligibility';
import { HealthDataIngestService } from '../health-data-ingest.service';
import { HealthSessionAssociationService } from '../health-session-association.service';
import { HealthDataQueryService } from '../health-data-query.service';
import { HealthObservationService } from '../health-observation.service';
import { HealthDataRepository } from '../persistence/health-data.repository';
import {
  parseRepairHealthDailyLinksOptions,
  runHealthDailyLinksRepair,
} from '../repair-health-daily-links.command';

const SIMULATED_APPLE_HEALTH = 'APPLE_HEALTH' as unknown as HealthDataProvider;

function extractProviderInList(where: { AND?: unknown }): unknown[] {
  const clauses = Array.isArray(where.AND) ? where.AND : [];
  for (const clause of clauses) {
    if (
      clause &&
      typeof clause === 'object' &&
      'provider' in clause &&
      clause.provider &&
      typeof clause.provider === 'object' &&
      'in' in clause.provider &&
      Array.isArray(clause.provider.in)
    ) {
      return clause.provider.in;
    }
  }
  return [];
}

describe('Dynamic HealthDataProviderPolicyExtension & sleep/daily backfill (CI-24-1)', () => {
  it('resolves newly registered eligibleFactProviders dynamically without module reload', () => {
    expect(resolveHealthFactProviders()).toEqual([...HEALTH_FACT_PROVIDERS]);
    expect(canEvaluateHealthProvider(SIMULATED_APPLE_HEALTH)).toBe(false);
    expect(extractProviderInList(healthDailyFactSourceWhere())).not.toContain(
      SIMULATED_APPLE_HEALTH,
    );
    expect(extractProviderInList(healthSessionFactSourceWhere())).not.toContain(
      SIMULATED_APPLE_HEALTH,
    );

    const unregister = registerHealthDataProviderPolicyExtension({
      priority: (provider) =>
        provider === SIMULATED_APPLE_HEALTH ? 250 : undefined,
      eligibleFactProviders: () => [
        SIMULATED_APPLE_HEALTH,
        HealthDataProvider.GARMIN, // duplicate should be deduped deterministically
      ],
    });

    try {
      const providers = resolveHealthFactProviders();
      expect(providers).toEqual([
        ...HEALTH_FACT_PROVIDERS,
        SIMULATED_APPLE_HEALTH,
      ]);
      expect(canEvaluateHealthProvider(SIMULATED_APPLE_HEALTH)).toBe(true);
      expect(extractProviderInList(healthDailyFactSourceWhere())).toContain(
        SIMULATED_APPLE_HEALTH,
      );
      expect(extractProviderInList(healthSessionFactSourceWhere())).toContain(
        SIMULATED_APPLE_HEALTH,
      );
    } finally {
      unregister();
    }

    expect(resolveHealthFactProviders()).toEqual([...HEALTH_FACT_PROVIDERS]);
    expect(canEvaluateHealthProvider(SIMULATED_APPLE_HEALTH)).toBe(false);
  });

  it('allows HealthDataIngestService, HealthSessionAssociationService, HealthDataQueryService, and HealthObservationService to project and query dynamically registered APPLE_HEALTH', async () => {
    const unregister = registerHealthDataProviderPolicyExtension({
      priority: (provider) =>
        provider === SIMULATED_APPLE_HEALTH ? 250 : undefined,
      eligibleFactProviders: () => [SIMULATED_APPLE_HEALTH],
    });

    try {
      // 1. Ingest daily projection reads dynamic healthDailyFactSourceWhere()
      const ingestPrisma = {
        $transaction: async (fn: (tx: unknown) => unknown) => fn(ingestPrisma),
        $queryRawUnsafe: jest.fn(async () => [{ locked: true }]),
        $executeRawUnsafe: jest.fn(async () => 0),
        externalHealthSample: {
          findMany: jest.fn(async () => [
            {
              id: 'sample-ah-1',
              userId: 'u-ah',
              provider: SIMULATED_APPLE_HEALTH,
              metricType: HealthMetricType.SLEEP_ASLEEP_SECONDS,
              localDate: new Date('2026-12-28T00:00:00.000Z'),
              startTime: new Date('2026-12-27T23:00:00.000Z'),
              endTime: new Date('2026-12-28T06:45:00.000Z'),
              value: 27900,
              valueJson: null,
              unit: 's',
              sourcePriority: 250,
              sourceUpdatedAt: new Date('2026-12-28T08:00:00.000Z'),
              updatedAt: new Date('2026-12-28T08:00:00.000Z'),
              sourceNamespace: 'apple_health',
              externalId: 'ah-sleep-1',
              deletedAt: null,
            },
          ]),
          updateMany: jest.fn(async () => ({ count: 1 })),
        },
        userDailyHealthMetric: {
          findUnique: jest.fn(async () => null),
          upsert: jest.fn(async () => ({ id: 'daily-ah-1' })),
        },
      };
      const ingestService = new HealthDataIngestService(
        ingestPrisma as never,
        new HealthDataRepository(ingestPrisma as never),
        { requestUpdate: jest.fn(async () => undefined) } as never,
      );
      await ingestService.rebuildDailyMetric(
        {
          userId: 'u-ah',
          localDate: new Date('2026-12-28T00:00:00.000Z'),
          metricType: HealthMetricType.SLEEP_ASLEEP_SECONDS,
        },
        ingestPrisma as never,
      );
      const ingestFindWhere = (
        ingestPrisma.externalHealthSample.findMany.mock.calls[0][0] as {
          where: { AND?: unknown };
        }
      ).where;
      expect(extractProviderInList(ingestFindWhere)).toContain(
        SIMULATED_APPLE_HEALTH,
      );
      expect(ingestPrisma.userDailyHealthMetric.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            selectedProvider: SIMULATED_APPLE_HEALTH,
            value: 27900,
          }),
        }),
      );

      // 2. Session association associates an APPLE_HEALTH sleep session instead of skipping
      const startTime = new Date('2026-12-27T23:00:00.000Z');
      const endTime = new Date('2026-12-28T06:45:00.000Z');
      const externalSessionRow = {
        id: 'ext-sleep-1',
        userId: 'u-ah',
        provider: SIMULATED_APPLE_HEALTH,
        sessionType: 'SLEEP',
        startTime,
        endTime,
        durationSec: 27900,
        localDate: new Date('2026-12-28T00:00:00.000Z'),
        sourcePriority: 250,
        sourceUpdatedAt: endTime,
        updatedAt: endTime,
        canonicalSessionId: null,
        summaryJson: { asleepSeconds: 27900 },
        deletedAt: null,
        externalId: 'ah-sleep-sess-1',
      };
      const sessionPrisma = {
        $transaction: async (fn: (tx: unknown) => unknown) => fn(sessionPrisma),
        $queryRawUnsafe: jest.fn(async () => [{ locked: true }]),
        $executeRawUnsafe: jest.fn(async () => 0),
        externalHealthSession: {
          findUnique: jest.fn(async () => externalSessionRow),
          findMany: jest.fn(async () => [externalSessionRow]),
          update: jest.fn(async () => ({
            ...externalSessionRow,
            canonicalSessionId: 'canon-sleep-1',
          })),
        },
        canonicalHealthSession: {
          findMany: jest.fn(async () => []),
          create: jest.fn(async () => ({ id: 'canon-sleep-1' })),
          update: jest.fn(async () => ({ id: 'canon-sleep-1' })),
        },
      };
      const sessionService = new HealthSessionAssociationService(
        sessionPrisma as never,
        new HealthDataRepository(sessionPrisma as never),
      );
      const reassociated = await sessionService.reassociateExternalSession(
        'ext-sleep-1',
        sessionPrisma as never,
      );
      expect(reassociated.canonicalSessionId).toBe('canon-sleep-1');
      expect(sessionPrisma.canonicalHealthSession.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: 'u-ah',
            sessionType: 'SLEEP',
            selectedProvider: SIMULATED_APPLE_HEALTH,
          }),
        }),
      );
      expect(sessionPrisma.externalHealthSession.update).toHaveBeenCalledWith({
        where: { id: 'ext-sleep-1' },
        data: { canonicalSessionId: 'canon-sleep-1' },
      });

      // 3. Query service passes dynamic provider filter including APPLE_HEALTH
      const queryPrisma = {
        $transaction: async (read: (client: unknown) => unknown) =>
          read(queryPrisma),
        userDailyHealthMetric: {
          findMany: jest.fn(async () => []),
        },
        externalHealthSample: {
          findMany: jest.fn(async () => []),
        },
        canonicalHealthSession: {
          findMany: jest.fn(async () => []),
        },
      };
      const queryService = new HealthDataQueryService(
        queryPrisma as never,
        new HealthDataRepository(queryPrisma as never),
        { readMetricRows: jest.fn(async () => []) } as never,
        {
          getWindow: jest.fn(async () => ({
            ruleVersion: '1.2',
            sessions: [],
            days: [],
          })),
        } as never,
      );
      await queryService.getOverview('u-ah', 7, '2026-12-28');
      const queryWhere = (
        queryPrisma.externalHealthSample.findMany.mock.calls[0][0] as {
          where: { AND?: unknown };
        }
      ).where;
      expect(extractProviderInList(queryWhere)).toContain(
        SIMULATED_APPLE_HEALTH,
      );

      // 4. Observation service resolves dynamic fact providers
      const obsPrisma = {
        externalHealthObservation: {
          findMany: jest.fn(async () => []),
        },
      };
      const obsService = new HealthObservationService(
        new HealthDataRepository(obsPrisma as never),
      );
      await obsService.overview('u-ah', 7, '2026-12-28');
      expect(obsPrisma.externalHealthObservation.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            provider: {
              in: expect.arrayContaining([SIMULATED_APPLE_HEALTH]),
            },
          }),
        }),
      );
    } finally {
      unregister();
    }
  });

  it('parses repair CLI options and backfills unprojected daily samples and unassociated sleep sessions in dry-run and apply modes without PII', async () => {
    const dryOpts = parseRepairHealthDailyLinksOptions([
      '--dry-run',
      '--provider=APPLE_HEALTH',
      '--limit=50',
    ]);
    expect(dryOpts).toEqual({
      apply: false,
      all: false,
      limit: 50,
      provider: SIMULATED_APPLE_HEALTH,
    });

    const unregister = registerHealthDataProviderPolicyExtension({
      priority: (provider) =>
        provider === SIMULATED_APPLE_HEALTH ? 250 : undefined,
      eligibleFactProviders: () => [SIMULATED_APPLE_HEALTH],
    });

    try {
      const prismaMock = {
        $transaction: async (fn: (tx: unknown) => unknown) => fn(prismaMock),
        $executeRawUnsafe: jest.fn(async () => 0),
        externalHealthSample: {
          findMany: jest
            .fn<(...args: unknown[]) => Promise<unknown[]>>()
            .mockResolvedValueOnce([]) // pass 1 ineligible
            .mockResolvedValueOnce([
              {
                id: 's1',
                userId: 'secret-user-id',
                localDate: new Date('2026-12-28T00:00:00.000Z'),
                metricType: HealthMetricType.SLEEP_ASLEEP_SECONDS,
              },
            ]) // pass 2 unprojected page 1
            .mockResolvedValueOnce([]), // pass 2 end
          updateMany: jest.fn(async () => ({ count: 0 })),
        },
        externalHealthSession: {
          findMany: jest
            .fn<(...args: unknown[]) => Promise<unknown[]>>()
            .mockResolvedValueOnce([{ id: 'sess-1' }]) // pass 3 unassociated page 1
            .mockResolvedValueOnce([]), // pass 3 end
        },
        userDailyHealthMetric: {
          findMany: jest.fn(async () => []),
        },
      };
      const healthRepo = new HealthDataRepository(prismaMock as never);
      const ingestMock = {
        rebuildDailyMetric: jest.fn(async () => undefined),
      };
      const sessionMock = {
        reassociateExternalSession: jest.fn(async () => ({
          canonicalSessionId: 'canon-1',
        })),
      };

      // Dry-run: counts without mutating
      const drySummary = await runHealthDailyLinksRepair(
        {
          prisma: prismaMock as never,
          health: healthRepo,
          healthIngest: ingestMock as never,
          healthSessions: sessionMock as never,
        },
        dryOpts,
      );
      expect(drySummary).toMatchObject({
        mode: 'dry-run',
        provider: 'APPLE_HEALTH',
        scannedUnprojectedSampleCount: 1,
        backfilledDailyMetricCount: 0,
        scannedUnassociatedSessionCount: 1,
        backfilledCanonicalSessionCount: 0,
      });
      expect(JSON.stringify(drySummary)).not.toContain('secret-user-id');
      expect(ingestMock.rebuildDailyMetric).not.toHaveBeenCalled();
      expect(sessionMock.reassociateExternalSession).not.toHaveBeenCalled();

      // Apply mode: rebuilds daily sample and associates sleep session
      prismaMock.externalHealthSample.findMany
        .mockResolvedValueOnce([]) // pass 1
        .mockResolvedValueOnce([
          {
            id: 's1',
            userId: 'secret-user-id',
            localDate: new Date('2026-12-28T00:00:00.000Z'),
            metricType: 'SLEEP_DURATION_SEC',
          },
        ]) // pass 2 page 1
        .mockResolvedValueOnce([]); // pass 2 end
      prismaMock.externalHealthSession.findMany
        .mockResolvedValueOnce([{ id: 'sess-1' }]) // pass 3 page 1
        .mockResolvedValueOnce([]); // pass 3 end

      const applySummary = await runHealthDailyLinksRepair(
        {
          prisma: prismaMock as never,
          health: healthRepo,
          healthIngest: ingestMock as never,
          healthSessions: sessionMock as never,
        },
        parseRepairHealthDailyLinksOptions([
          '--apply',
          '--provider=APPLE_HEALTH',
        ]),
      );
      expect(applySummary).toMatchObject({
        mode: 'apply',
        provider: 'APPLE_HEALTH',
        scannedUnprojectedSampleCount: 1,
        backfilledDailyMetricCount: 1,
        scannedUnassociatedSessionCount: 1,
        backfilledCanonicalSessionCount: 1,
      });
      expect(JSON.stringify(applySummary)).not.toContain('secret-user-id');
      expect(ingestMock.rebuildDailyMetric).toHaveBeenCalledTimes(1);
      expect(sessionMock.reassociateExternalSession).toHaveBeenCalledWith(
        'sess-1',
      );
    } finally {
      unregister();
    }
  });
});
