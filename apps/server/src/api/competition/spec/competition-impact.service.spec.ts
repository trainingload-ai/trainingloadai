import { describe, expect, it, jest } from '@jest/globals';
import { CompetitionAssessmentStatus } from '@prisma/client';
import {
  COMPETITION_IMPACT_PROMPT_VERSION,
  CompetitionImpactService,
} from '../competition-impact.service';
import { CompetitionRepository } from '../persistence/competition.repository';

const input = {
  schemaVersion: 1,
  locale: 'en',
  anchorDate: '2026-07-16',
  scope: {
    type: 'DAY_DECISION',
    startDate: '2026-07-16',
    endDate: '2026-07-16',
  },
  candidateSelection: {
    startDate: '2026-04-23',
    endDate: '2027-07-15',
    truncated: false,
    totalBeforeLimit: 1,
  },
  events: [
    {
      id: 'race-1',
      version: 1,
      title: 'Target race',
      sportType: 'RUN',
      sportDefinitionCode: null,
      distanceMeters: 10000,
      startDate: '2026-07-20',
      endDate: null,
      importance: 'HIGH',
      goalType: 'PERFORMANCE',
      targetTimeSeconds: null,
    },
  ],
  athlete: {
    personalizationReadiness: 'none',
    averageWeek: {
      activityCount: 0,
      activeDays: 0,
      totalDurationMin: 0,
      totalDistanceKm: 0,
      totalLoad: 0,
    },
    longestSession: null,
    recentLoad: { ctl: null, atl: null, tsb: null, dailyLoadLast7d: [] },
    dataFreshness: { latestActivityAt: null, latestPmcDate: null },
  },
} as const;

const fallbackResult = {
  schemaVersion: 1,
  assessmentDate: '2026-07-16',
  eventAssessments: [
    {
      eventId: 'race-1',
      relevant: true,
      confidence: 0.4,
      currentImpactLevel: 'HIGH',
      influenceWindow: {
        startDate: '2026-07-01',
        endDate: '2026-07-24',
        preEventWeeks: 3,
        postEventWeeks: 1,
      },
      phases: [],
      constraints: [],
      reasoningSummary: 'Conservative fallback.',
      evidence: [],
      assumptions: ['No recent data.'],
      riskFlags: ['AI_ASSESSMENT_UNAVAILABLE'],
    },
  ],
  combinedImpact: {
    overallLevel: 'HIGH',
    conflicts: [],
    strategySummary: 'Protect the event.',
  },
} as const;

describe('CompetitionImpactService prompt version & cache invalidation', () => {
  it('uses competition-impact-v4-coach-assessment and recomputes when older prompt versions exist', async () => {
    expect(COMPETITION_IMPACT_PROMPT_VERSION).toBe(
      'competition-impact-v4-coach-assessment',
    );

    const findUnique = jest.fn(
      async (args: { where: Record<string, unknown> }) => {
        const composite = args.where
          .userId_inputHash_promptVersion_schemaVersion as {
          promptVersion?: string;
        };
        if (composite?.promptVersion === 'competition-impact-v3-coach-voice') {
          return {
            id: 'stale-v3-assessment',
            status: CompetitionAssessmentStatus.SUCCESS,
            promptVersion: 'competition-impact-v3-coach-voice',
            result: fallbackResult,
            createdAt: new Date('2026-07-15T00:00:00.000Z'),
          };
        }
        return null;
      },
    );
    const freshResult = {
      ...fallbackResult,
      eventAssessments: [
        {
          ...fallbackResult.eventAssessments[0],
          confidence: 0.82,
          reasoningSummary:
            'You are four days out from race day, so staying fresh matters most right now.',
          riskFlags: [],
        },
      ],
    };
    const evaluate = jest.fn(async () => freshResult);
    const upsert = jest.fn(
      async (args: { create: Record<string, unknown> }) => ({
        id: 'assessment-v4',
        ...args.create,
        createdAt: new Date('2026-07-16T00:00:00.000Z'),
      }),
    );

    const service = new CompetitionImpactService(
      { buildInput: jest.fn(async () => input) } as never,
      {
        evaluate,
        model: () => 'test-model',
        provider: () => 'test-provider',
      } as never,
      { version: 'fallback-v2', build: jest.fn(() => fallbackResult) } as never,
      { isGranted: jest.fn(async () => true) } as never,
      new CompetitionRepository({
        competitionImpactAssessment: {
          findUnique,
          upsert,
        },
      } as never),
    );

    const response = await service.resolve({
      userId: 'user-1',
      scopeType: 'DAY_DECISION',
      scopeStartDate: '2026-07-16',
      scopeEndDate: '2026-07-16',
      anchorDate: '2026-07-16',
    });

    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId_inputHash_promptVersion_schemaVersion: expect.objectContaining(
            {
              promptVersion: 'competition-impact-v4-coach-assessment',
            },
          ),
        },
      }),
    );
    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(response).toMatchObject({
      assessmentId: 'assessment-v4',
      cacheHit: false,
      promptVersion: 'competition-impact-v4-coach-assessment',
      status: CompetitionAssessmentStatus.SUCCESS,
    });
  });
});

describe('CompetitionImpactService fallback persistence', () => {
  it('persists and returns a safe fallback when AI or validation fails', async () => {
    const upsert = jest.fn(
      async (args: { create: Record<string, unknown> }) => ({
        id: 'assessment-1',
        ...args.create,
        createdAt: new Date('2026-07-16T00:00:00.000Z'),
      }),
    );
    const prisma = {
      competitionImpactAssessment: {
        findUnique: jest.fn(async () => null),
        upsert,
      },
    };
    const service = new CompetitionImpactService(
      { buildInput: jest.fn(async () => input) } as never,
      {
        evaluate: jest.fn(async () => {
          throw new Error('COMPETITION_IMPACT_INVALID_OUTPUT');
        }),
        model: () => 'test-model',
        provider: () => 'test-provider',
      } as never,
      { version: 'fallback-v1', build: jest.fn(() => fallbackResult) } as never,
      { isGranted: jest.fn(async () => true) } as never,
      new CompetitionRepository(prisma as never),
    );

    const response = await service.resolve({
      userId: 'user-1',
      scopeType: 'DAY_DECISION',
      scopeStartDate: '2026-07-16',
      scopeEndDate: '2026-07-16',
      anchorDate: '2026-07-16',
    });

    expect(response).toMatchObject({
      status: CompetitionAssessmentStatus.FALLBACK,
      fallbackVersion: 'fallback-v1',
      cacheHit: false,
      result: fallbackResult,
    });
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          status: CompetitionAssessmentStatus.FALLBACK,
          fallbackVersion: 'fallback-v1',
          errorCode: 'COMPETITION_IMPACT_INVALID_OUTPUT',
        }),
      }),
    );
  });

  it('does not call the AI evaluator without explicit data-sharing consent', async () => {
    const evaluate = jest.fn(async () => fallbackResult);
    const upsert = jest.fn(
      async (args: { create: Record<string, unknown> }) => ({
        id: 'assessment-2',
        ...args.create,
        createdAt: new Date('2026-07-16T00:00:00.000Z'),
      }),
    );
    const service = new CompetitionImpactService(
      { buildInput: jest.fn(async () => input) } as never,
      {
        evaluate,
        model: () => 'test-model',
        provider: () => 'deepseek',
      } as never,
      { version: 'fallback-v1', build: jest.fn(() => fallbackResult) } as never,
      { isGranted: jest.fn(async () => false) } as never,
      new CompetitionRepository({
        competitionImpactAssessment: {
          findUnique: jest.fn(async () => null),
          upsert,
        },
      } as never),
    );

    await expect(
      service.resolve({
        userId: 'user-1',
        scopeType: 'DAY_DECISION',
        scopeStartDate: '2026-07-16',
        scopeEndDate: '2026-07-16',
        anchorDate: '2026-07-16',
      }),
    ).resolves.toMatchObject({
      status: CompetitionAssessmentStatus.FALLBACK,
      result: fallbackResult,
    });
    expect(evaluate).not.toHaveBeenCalled();
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          errorCode: 'COMPETITION_IMPACT_AI_DATA_CONSENT_REQUIRED',
        }),
      }),
    );
  });
});

describe('CompetitionImpactService in-flight deduplication', () => {
  const aiResult = {
    schemaVersion: 1,
    assessmentDate: '2026-07-16',
    eventAssessments: [
      {
        eventId: 'race-1',
        relevant: true,
        confidence: 0.9,
        currentImpactLevel: 'HIGH',
        influenceWindow: {
          startDate: '2026-07-01',
          endDate: '2026-07-24',
          preEventWeeks: 3,
          postEventWeeks: 1,
        },
        phases: [],
        constraints: [],
        reasoningSummary: 'Peak race taper.',
        evidence: [],
        assumptions: [],
        riskFlags: [],
      },
    ],
    combinedImpact: {
      overallLevel: 'HIGH',
      conflicts: [],
      strategySummary: 'Taper cleanly for target race.',
    },
  } as const;

  const baseArgs = {
    userId: 'user-1',
    scopeType: 'DAY_DECISION' as const,
    scopeStartDate: '2026-07-16',
    scopeEndDate: '2026-07-16',
    anchorDate: '2026-07-16',
  };

  function createDeferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  it('deduplicates 4 concurrent resolve() calls for the same (userId, inputHash) into a single evaluator call', async () => {
    const deferred = createDeferred<typeof aiResult>();
    const evaluate = jest.fn(() => deferred.promise);
    const upsert = jest.fn(
      async (args: { create: Record<string, unknown> }) => ({
        id: 'assessment-shared-1',
        ...args.create,
        createdAt: new Date('2026-07-16T00:00:00.000Z'),
      }),
    );
    const service = new CompetitionImpactService(
      { buildInput: jest.fn(async () => input) } as never,
      {
        evaluate,
        model: () => 'test-model',
        provider: () => 'test-provider',
      } as never,
      { version: 'fallback-v1', build: jest.fn(() => fallbackResult) } as never,
      { isGranted: jest.fn(async () => true) } as never,
      new CompetitionRepository({
        competitionImpactAssessment: {
          findUnique: jest.fn(async () => null),
          upsert,
        },
      } as never),
    );

    const pendingCalls = [
      service.resolve(baseArgs),
      service.resolve(baseArgs),
      service.resolve(baseArgs),
      service.resolve(baseArgs),
    ];

    // Wait a tick for all 4 callers to pass buildInput + cache miss and join in-flight.
    await new Promise((resolve) => setImmediate(resolve));
    expect(evaluate).toHaveBeenCalledTimes(1);

    deferred.resolve(aiResult);
    const results = await Promise.all(pendingCalls);

    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledTimes(1);
    for (const res of results) {
      expect(res).toMatchObject({
        assessmentId: 'assessment-shared-1',
        status: CompetitionAssessmentStatus.SUCCESS,
        result: aiResult,
      });
    }
  });

  it('deduplicates concurrent resolveForContext() background refreshes and mixed resolve() calls', async () => {
    const deferred = createDeferred<typeof aiResult>();
    const evaluate = jest.fn(() => deferred.promise);
    const upsert = jest.fn(
      async (args: { create: Record<string, unknown> }) => ({
        id: 'assessment-bg-1',
        ...args.create,
        createdAt: new Date('2026-07-16T00:00:00.000Z'),
      }),
    );
    const service = new CompetitionImpactService(
      { buildInput: jest.fn(async () => input) } as never,
      {
        evaluate,
        model: () => 'test-model',
        provider: () => 'test-provider',
      } as never,
      { version: 'fallback-v1', build: jest.fn(() => fallbackResult) } as never,
      { isGranted: jest.fn(async () => true) } as never,
      new CompetitionRepository({
        competitionImpactAssessment: {
          findUnique: jest.fn(async () => null),
          upsert,
        },
      } as never),
    );

    const contextResults = await Promise.all([
      service.resolveForContext(baseArgs),
      service.resolveForContext(baseArgs),
      service.resolveForContext(baseArgs),
      service.resolveForContext(baseArgs),
    ]);
    for (const ctx of contextResults) {
      expect(ctx.status).toBe(CompetitionAssessmentStatus.FALLBACK);
    }

    const directResolve = service.resolve(baseArgs);
    await new Promise((resolve) => setImmediate(resolve));
    expect(evaluate).toHaveBeenCalledTimes(1);

    deferred.resolve(aiResult);
    const resolved = await directResolve;
    expect(resolved).toMatchObject({
      assessmentId: 'assessment-bg-1',
      status: CompetitionAssessmentStatus.SUCCESS,
      result: aiResult,
    });
    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledTimes(1);
  });

  it('does not share in-flight evaluations across different users', async () => {
    const deferredA = createDeferred<typeof aiResult>();
    const deferredB = createDeferred<typeof aiResult>();
    const evaluate = jest
      .fn()
      .mockReturnValueOnce(deferredA.promise)
      .mockReturnValueOnce(deferredB.promise);
    const upsert = jest.fn(
      async (args: { create: Record<string, unknown> }) => ({
        id: `assessment-${String(args.create.userId)}`,
        ...args.create,
        createdAt: new Date('2026-07-16T00:00:00.000Z'),
      }),
    );
    const service = new CompetitionImpactService(
      { buildInput: jest.fn(async () => input) } as never,
      {
        evaluate,
        model: () => 'test-model',
        provider: () => 'test-provider',
      } as never,
      { version: 'fallback-v1', build: jest.fn(() => fallbackResult) } as never,
      { isGranted: jest.fn(async () => true) } as never,
      new CompetitionRepository({
        competitionImpactAssessment: {
          findUnique: jest.fn(async () => null),
          upsert,
        },
      } as never),
    );

    const callA = service.resolve({ ...baseArgs, userId: 'user-a' });
    const callB = service.resolve({ ...baseArgs, userId: 'user-b' });
    await new Promise((resolve) => setImmediate(resolve));

    expect(evaluate).toHaveBeenCalledTimes(2);
    deferredA.resolve(aiResult);
    deferredB.resolve(aiResult);
    const [resA, resB] = await Promise.all([callA, callB]);
    expect(resA.assessmentId).toBe('assessment-user-a');
    expect(resB.assessmentId).toBe('assessment-user-b');
  });

  it('cleans up in-flight state after failure so subsequent calls retry cleanly', async () => {
    const evaluate = jest.fn(async () => aiResult);
    const upsert = jest
      .fn<
        (args: {
          create: Record<string, unknown>;
        }) => Promise<Record<string, unknown>>
      >()
      .mockRejectedValueOnce(new Error('DB transient error'))
      .mockImplementationOnce(
        async (args: { create: Record<string, unknown> }) => ({
          id: 'assessment-retry-ok',
          ...args.create,
          createdAt: new Date('2026-07-16T00:00:00.000Z'),
        }),
      );
    const service = new CompetitionImpactService(
      { buildInput: jest.fn(async () => input) } as never,
      {
        evaluate,
        model: () => 'test-model',
        provider: () => 'test-provider',
      } as never,
      { version: 'fallback-v1', build: jest.fn(() => fallbackResult) } as never,
      { isGranted: jest.fn(async () => true) } as never,
      new CompetitionRepository({
        competitionImpactAssessment: {
          findUnique: jest.fn(async () => null),
          upsert,
        },
      } as never),
    );

    await expect(service.resolve(baseArgs)).rejects.toThrow(
      'DB transient error',
    );

    const retried = await service.resolve(baseArgs);
    expect(retried).toMatchObject({
      assessmentId: 'assessment-retry-ok',
      status: CompetitionAssessmentStatus.SUCCESS,
    });
    expect(evaluate).toHaveBeenCalledTimes(2);
  });
});
