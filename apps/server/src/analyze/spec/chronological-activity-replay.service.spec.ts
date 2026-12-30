import { describe, expect, it, jest } from '@jest/globals';
import { MetricSource, SportType, UserFitnessMetricType } from '@prisma/client';
import {
  ACTIVITY_READY_EVENT,
  ActivityReadyEvent,
} from '../activity-ready.events';
import {
  ChronologicalActivityReplayService,
  DEFAULT_REPLAY_MAX_ACTIVITIES,
  FitnessEvidenceRevisionDriftError,
  MAX_CAUSAL_ACTIVITY_SPAN_MS,
  MAX_CAUSAL_PAGE_EXPANSION_MULTIPLIER,
  REPLAY_ACTIVITY_PAGE_SELECT,
  selectCausallyClosedActivityPage,
} from '../chronological-activity-replay.service';
import type { ActivityFitnessContextResolverService } from '../activity-fitness-context-resolver.service';

function activity(id: number, start: string, end: string) {
  return {
    id,
    startTime: new Date(start),
    endTime: new Date(end),
    timerTime: null,
    elapsedTime: null,
  };
}

describe('selectCausallyClosedActivityPage', () => {
  it('extends a page through all overlapping and equal-time activities', () => {
    const rows = [
      activity(1, '2026-01-01T10:00:00Z', '2026-01-01T11:00:00Z'),
      activity(2, '2026-01-01T10:30:00Z', '2026-01-01T12:00:00Z'),
      activity(3, '2026-01-01T12:00:00Z', '2026-01-01T12:30:00Z'),
      activity(4, '2026-01-01T13:00:00Z', '2026-01-01T14:00:00Z'),
    ];

    const page = selectCausallyClosedActivityPage(
      rows,
      1,
      new Date('2026-01-02T00:00:00Z'),
    );

    expect(page.activities.map((row) => row.id)).toEqual([1, 2, 3]);
    expect(page.replayTo).toEqual(new Date('2026-01-01T12:30:00Z'));
    expect(page.nextCheckpoint).toEqual({
      schemaVersion: 1,
      nextEffectiveFrom: '2026-01-01T13:00:00.000Z',
      lastActivityId: 3,
    });
  });

  it('is pagination invariant for non-overlapping activities', () => {
    const rows = [
      activity(1, '2026-01-01T10:00:00Z', '2026-01-01T10:30:00Z'),
      activity(2, '2026-01-01T11:00:00Z', '2026-01-01T11:30:00Z'),
      activity(3, '2026-01-01T12:00:00Z', '2026-01-01T12:30:00Z'),
    ];
    const first = selectCausallyClosedActivityPage(
      rows,
      2,
      new Date('2026-01-02T00:00:00Z'),
    );
    const second = selectCausallyClosedActivityPage(
      rows.slice(2),
      2,
      new Date('2026-01-02T00:00:00Z'),
    );
    expect([
      ...first.activities.map((row) => row.id),
      ...second.activities.map((row) => row.id),
    ]).toEqual(rows.map((row) => row.id));
  });

  it('expands replayTo on final page when an activity straddles requestedReplayTo', () => {
    const requestedReplayTo = new Date('2026-12-19T09:52:44.000Z');
    const empty = selectCausallyClosedActivityPage([], 10, requestedReplayTo);
    expect(empty).toEqual({
      activities: [],
      replayTo: requestedReplayTo,
      nextCheckpoint: null,
    });

    // activities.length <= limit branch
    const straddling = [
      activity(1, '2026-12-19T09:47:22.000Z', '2026-12-19T12:29:38.000Z'),
    ];
    const singlePage = selectCausallyClosedActivityPage(
      straddling,
      10,
      requestedReplayTo,
    );
    expect(singlePage.activities.map((row) => row.id)).toEqual([1]);
    expect(singlePage.replayTo).toEqual(new Date('2026-12-19T12:29:38.000Z'));
    expect(singlePage.nextCheckpoint).toBeNull();

    // !next?.startTime branch (activities.length > limit, all consumed by overlap chain)
    const overlapChain = [
      activity(1, '2026-12-19T09:47:22.000Z', '2026-12-19T12:29:38.000Z'),
      activity(2, '2026-12-19T11:00:00.000Z', '2026-12-19T13:00:00.000Z'),
    ];
    const exhaustedPage = selectCausallyClosedActivityPage(
      overlapChain,
      1,
      requestedReplayTo,
    );
    expect(exhaustedPage.activities.map((row) => row.id)).toEqual([1, 2]);
    expect(exhaustedPage.replayTo).toEqual(
      new Date('2026-12-19T13:00:00.000Z'),
    );
    expect(exhaustedPage.nextCheckpoint).toBeNull();
  });

  it('clamps single-activity causal span to 7 days so a 10-year poison pill cannot drag years of activities into one page', () => {
    const poisonStart = new Date('2016-09-12T22:06:32.000Z');
    const poisonEnd = new Date('2026-12-27T11:04:13.000Z');
    const withinSevenDays = new Date(
      poisonStart.getTime() + 3 * 24 * 60 * 60 * 1000,
    );
    const beyondSevenDays = new Date(
      poisonStart.getTime() + 30 * 24 * 60 * 60 * 1000,
    );
    const rows = [
      {
        id: 8352,
        startTime: poisonStart,
        endTime: poisonEnd,
        timerTime: 7231,
        elapsedTime: 2_529_042,
      },
      activity(
        8353,
        withinSevenDays.toISOString(),
        new Date(withinSevenDays.getTime() + 3600_000).toISOString(),
      ),
      activity(
        8354,
        beyondSevenDays.toISOString(),
        new Date(beyondSevenDays.getTime() + 3600_000).toISOString(),
      ),
    ];

    const page = selectCausallyClosedActivityPage(rows, 1, poisonEnd);
    expect(page.activities.map((row) => row.id)).toEqual([8352, 8353]);
    expect(page.replayTo).toEqual(
      new Date(poisonStart.getTime() + MAX_CAUSAL_ACTIVITY_SPAN_MS),
    );
    expect(page.nextCheckpoint).toEqual({
      schemaVersion: 1,
      nextEffectiveFrom: beyondSevenDays.toISOString(),
      lastActivityId: 8353,
    });
  });

  it('caps causal page expansion at 5x maxActivities and emits a checkpoint', () => {
    const baseMs = Date.parse('2026-01-01T00:00:00.000Z');
    const rows = Array.from({ length: 12 }, (_, idx) =>
      activity(
        idx + 1,
        new Date(baseMs + idx * 10 * 60_000).toISOString(),
        new Date(baseMs + (idx + 2) * 60 * 60_000).toISOString(),
      ),
    );

    const limit = 2;
    const page = selectCausallyClosedActivityPage(
      rows,
      limit,
      new Date('2026-01-05T00:00:00.000Z'),
    );
    expect(page.activities).toHaveLength(
      limit * MAX_CAUSAL_PAGE_EXPANSION_MULTIPLIER,
    );
    expect(page.nextCheckpoint).toEqual({
      schemaVersion: 1,
      nextEffectiveFrom: rows[10].startTime.toISOString(),
      lastActivityId: 10,
    });
  });

  it('bounds loadCausallyClosedActivityPage with 7-day span cap, 5x page cap, and WARN logs', async () => {
    const poisonStart = new Date('2016-09-12T22:06:32.000Z');
    const poisonEnd = new Date('2026-12-27T11:04:13.000Z');
    const baseRows = Array.from({ length: 12 }, (_, idx) => ({
      id: 9000 + idx,
      startTime: new Date(poisonStart.getTime() + idx * 60 * 60 * 1000),
      endTime:
        idx === 0
          ? poisonEnd
          : new Date(poisonStart.getTime() + (idx + 2) * 60 * 60 * 1000),
      timerTime: 3600,
      elapsedTime: idx === 0 ? 2_529_042 : 3600,
    }));
    // Add an activity 30 days later that must NOT be pulled in by the clamped 7-day span.
    const farLater = {
      id: 9999,
      startTime: new Date(poisonStart.getTime() + 30 * 24 * 60 * 60 * 1000),
      endTime: new Date(poisonStart.getTime() + (30 * 24 + 1) * 60 * 60 * 1000),
      timerTime: 3600,
      elapsedTime: 3600,
    };
    const allRows = [...baseRows, farLater];
    const findMany = jest.fn(async (args: Record<string, unknown>) => {
      const rawWhere = args.where as {
        AND?: Array<{
          startTime?: { gte?: Date; lte?: Date };
          OR?: Array<{
            startTime?: { gt?: Date } | Date;
            id?: { gt?: number };
          }>;
        }>;
        startTime?: { gte?: Date; lte?: Date };
        OR?: Array<{ startTime?: { gt?: Date } | Date; id?: { gt?: number } }>;
      };
      const where = rawWhere.AND?.[0] ?? rawWhere;
      const take = (args.take as number) ?? allRows.length;
      return allRows
        .filter((row) => {
          if (where.startTime?.gte && row.startTime < where.startTime.gte)
            return false;
          if (where.startTime?.lte && row.startTime > where.startTime.lte)
            return false;
          if (where.OR) {
            const gtTime = where.OR[0]?.startTime as { gt?: Date } | undefined;
            const eqTime = where.OR[1]?.startTime as Date | undefined;
            const gtId = where.OR[1]?.id?.gt;
            const afterTime = gtTime?.gt && row.startTime > gtTime.gt;
            const sameTimeAfterId =
              eqTime &&
              gtId != null &&
              row.startTime.getTime() === eqTime.getTime() &&
              row.id > gtId;
            if (!afterTime && !sameTimeAfterId) return false;
          }
          return true;
        })
        .slice(0, take);
    });
    const service = new ChronologicalActivityReplayService(
      { activity: { findMany } } as never,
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
      {} as never,
    );
    const warn = jest.fn();
    Object.assign(service, {
      logger: { warn, log: jest.fn(), debug: jest.fn() },
    });

    const page = await (
      service as unknown as {
        loadCausallyClosedActivityPage(
          request: Record<string, unknown>,
          replayTo: Date,
        ): Promise<{
          activities: Array<{ id: number }>;
          replayTo: Date;
          nextCheckpoint: {
            nextEffectiveFrom: string;
            lastActivityId: number;
          } | null;
        }>;
      }
    ).loadCausallyClosedActivityPage(
      {
        userId: 'user-1',
        sourceJobType: 'USER_POST_PROCESS',
        sourceJobId: 'job-1',
        effectiveFrom: poisonStart,
        maxActivities: 2,
      },
      poisonEnd,
    );

    expect(page.activities).toHaveLength(10);
    expect(page.activities.map((a) => a.id)).not.toContain(9999);
    expect(page.replayTo).toEqual(
      new Date(poisonStart.getTime() + MAX_CAUSAL_ACTIVITY_SPAN_MS),
    );
    expect(page.nextCheckpoint).toEqual({
      schemaVersion: 1,
      nextEffectiveFrom: baseRows[10].startTime.toISOString(),
      lastActivityId: baseRows[9].id,
    });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('Clamped causal activity span activityId=9000'),
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(
        'Causal page expansion capped reason=maxPageActivities',
      ),
    );
  });
});

function replayHarness(args?: {
  activities?: ReturnType<typeof replayActivity>[];
  snapshotFingerprint?: string | null;
  resolvedFingerprint?: string;
  provenanceFingerprint?: string;
  zeroDuration?: boolean;
}) {
  const activities = args?.activities ?? [
    replayActivity(
      42,
      '2026-01-01T10:00:00.000Z',
      args?.zeroDuration
        ? '2026-01-01T10:00:00.000Z'
        : '2026-01-01T11:00:00.000Z',
    ),
  ];
  const revision = { value: BigInt(1) };
  const replayCheckpoint = { value: null as unknown };
  const sourceJob = {
    findFirst: jest.fn(async () => ({ id: 'job-1' })),
    findUnique: jest.fn(async () => ({
      replayCheckpoint: replayCheckpoint.value,
    })),
    updateMany: jest.fn(
      async ({ data }: { data: { replayCheckpoint: unknown } }) => {
        replayCheckpoint.value = data.replayCheckpoint;
        return { count: 1 };
      },
    ),
  };
  const tx = {
    $queryRaw: jest.fn(async () => []),
    fitnessEvidenceRevision: {
      findUnique: jest.fn(async () => ({ revision: revision.value })),
      findUniqueOrThrow: jest.fn(async () => ({ revision: revision.value })),
    },
    activityAnalysisLease: {
      findUnique: jest.fn(async () => ({
        ownerToken: 'owner-1',
        leaseExpiresAt: new Date(Date.now() + 60_000),
      })),
    },
    activityRecomputeJob: sourceJob,
    userPostProcessJob: sourceJob,
    activity: {
      update: jest.fn(async () => ({})),
      findUnique: jest.fn(async () => ({
        id: 42,
        coggan: null,
        trimp: null,
        bikeScore: null,
        govss: null,
        swimScore: null,
        activitySources: [],
      })),
    },
    activityFitnessMetricsSnapshot: {
      update: jest.fn(async () => ({})),
      findUniqueOrThrow: jest.fn(async () => ({
        pmcLocalDate: '2026-01-01',
        sport: SportType.RUN,
      })),
    },
  };
  const activityFindMany = jest.fn(
    async (query: { select?: Record<string, unknown>; take?: number }) =>
      query.take == null ? [] : activities,
  );
  const prisma = {
    fitnessEvidenceRevision: {
      upsert: jest.fn(async () => ({ revision: revision.value })),
    },
    activity: {
      findMany: activityFindMany,
      findUnique: jest.fn(async () => ({
        id: 42,
        coggan: null,
        trimp: null,
        bikeScore: null,
        govss: null,
        swimScore: null,
        activitySources: [],
      })),
    },
    activityFitnessMetricsSnapshot: {
      findUnique: jest.fn(async () => ({
        calculationFingerprint: args?.snapshotFingerprint ?? 'calculation-1',
        provenanceFingerprint: args?.provenanceFingerprint ?? 'provenance-1',
        provenance: {},
        ftpValue: null,
        cpValue: null,
        cpValue2: null,
        maxHrValue: null,
        lthrValue: null,
        restHrValue: null,
        csValue: null,
        csValue2: null,
      })),
    },
    activityRecomputeJob: sourceJob,
    userPostProcessJob: sourceJob,
    $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) =>
      callback(tx),
    ),
  };
  const users = {
    listTimelineFitnessMetrics: jest.fn(
      async (_userId?: string, _through?: Date) => [],
    ),
    getComposedUserProfile: jest.fn(async () => ({})),
    checkAutoUpdatePermission: jest.fn(async () => true),
    applyTimelineProjectionBatch: jest.fn(async () => ({})),
    saveTimelineEstimatesBatch: jest.fn(async () => ({})),
  };
  const metrics = {
    computeHeavy: jest.fn(async ({ activity }: { activity: unknown }) => ({
      context: { inputs: { activity } },
      tasks: [],
    })),
    commitComputedHeavy: jest.fn(async () => ({})),
    commitResolvedSnapshot: jest.fn(async () => ({})),
  };
  const observations = {
    prepare: jest.fn(async () => ({ prepared: true })),
    refreshPreparedVo2Rows: jest.fn(async () => undefined),
    calculate: jest.fn(
      async (_input: {
        eligibleActivityIds: number[];
        effectiveAt?: Date;
      }) => [],
    ),
  };
  const resolved = {
    calculationFingerprint: args?.resolvedFingerprint ?? 'calculation-1',
    provenanceFingerprint: args?.provenanceFingerprint ?? 'provenance-1',
    resolutionVersion: 3,
    activityId: 42,
    activityStart: activities[0].startTime,
    activityEnd:
      activities[0].endTime ??
      new Date(
        activities[0].startTime.getTime() +
          Math.max(
            0,
            activities[0].timerTime ?? 0,
            activities[0].elapsedTime ?? 0,
          ) *
            1000,
      ),
    sport: SportType.RUN,
    profile: {},
    analysisConfig: {
      fingerprint: 'config-1',
      loadSources: [],
    },
    inputFingerprints: {
      overall: 'input-1',
      dimensions: {
        HEART_RATE: 'hr',
        POWER: 'power',
        PACE: 'pace',
        PROFILE: 'profile',
        LOAD: 'load',
      },
    },
    metrics: {},
    zones: [],
    bodyMetrics: [],
  };
  const contexts = {
    resolve: jest.fn(
      async (
        _input: Parameters<ActivityFitnessContextResolverService['resolve']>[0],
      ) => resolved,
    ),
  };
  const lease = {
    userId: 'user-1',
    sourceJobType: 'ACTIVITY_RECOMPUTE' as const,
    sourceJobId: 'job-1',
    priority: 100,
    dataRepair: false,
    ownerToken: 'owner-1',
    leaseExpiresAt: new Date(Date.now() + 60_000),
  };
  const leases = {
    acquire: jest.fn(async () => lease),
    heartbeat: jest.fn(async () => true),
    assertOwned: jest.fn(async () => undefined),
    release: jest.fn(async () => undefined),
  };
  const impacts = {
    dimensionsForContextChange: jest.fn(() => ['FULL']),
    shouldRecomputePmc: jest.fn(() => false),
  };
  const loadReadout = {
    getUserLoadSources: jest.fn(async () => []),
    loadValueForActivity: jest.fn(() => null),
    loadReadoutForActivity: jest.fn(() => ({
      actualLoad: null,
      actualLoadSource: null,
    })),
  };
  const events = { emitAsync: jest.fn(async () => []) };
  const importJobs = {
    postProcessJobs: jest.fn(() => sourceJob),
  };
  const analysisConfigs = {
    listAutoUpdateVersions: jest.fn(
      async (_userId?: string, _through?: Date) => [],
    ),
  };
  const service = new ChronologicalActivityReplayService(
    prisma as never,
    users as never,
    metrics as never,
    observations as never,
    contexts as never,
    leases as never,
    impacts as never,
    loadReadout as never,
    analysisConfigs as never,
    importJobs as never,
    events as never,
  );
  return {
    service,
    prisma,
    tx,
    users,
    metrics,
    observations,
    contexts,
    resolved,
    leases,
    impacts,
    loadReadout,
    analysisConfigs,
    events,
    revision,
    replayCheckpoint,
  };
}

function replayActivity(id: number, start: string, end: string) {
  return {
    id,
    userId: 'user-1',
    startTime: new Date(start),
    endTime: new Date(end),
    timerTime: (Date.parse(end) - Date.parse(start)) / 1000,
    elapsedTime: (Date.parse(end) - Date.parse(start)) / 1000,
    sportType: SportType.RUN,
    processingStatus: 'READY',
    eftp: null,
    ecp: null,
    ewPrime: null,
    epmax: null,
  };
}

describe('ChronologicalActivityReplayService', () => {
  const request = {
    userId: 'user-1',
    sourceJobType: 'ACTIVITY_RECOMPUTE' as const,
    sourceJobId: 'job-1',
    sourceLockToken: 'lock-1',
    effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
    effectiveTo: new Date('2026-01-02T00:00:00.000Z'),
  };

  it('estimates this activity before resolving thresholds and computing its load', async () => {
    const harness = replayHarness({
      snapshotFingerprint: 'old',
      resolvedFingerprint: 'new',
    });
    const order: string[] = [];
    harness.observations.calculate.mockImplementation(async (input) => {
      if (!input.eligibleActivityIds.includes(42)) return [];
      order.push('estimate');
      return [
        {
          metric: 'FTP',
          sport: 'RUN',
          value: 300,
          effectiveAt: new Date('2026-01-01T11:00:00Z'),
          evidenceFingerprint: 'current-estimate',
          sourceActivityIds: [42],
        },
      ] as never;
    });
    const resolve = harness.contexts.resolve.getMockImplementation()!;
    harness.contexts.resolve.mockImplementation(async (input) => {
      order.push('context');
      expect(input.activityEstimates).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ metric: 'FTP', value: 300 }),
        ]),
      );
      return resolve(input);
    });
    const compute = harness.metrics.computeHeavy.getMockImplementation()!;
    harness.metrics.computeHeavy.mockImplementation(async (input) => {
      order.push('load');
      return compute(input);
    });

    await harness.service.replay(request);

    expect(order.slice(0, 3)).toEqual(['estimate', 'context', 'load']);
  });

  it('does not borrow an overlapping activity when estimating the current activity', async () => {
    const harness = replayHarness({
      activities: [
        replayActivity(42, '2026-01-01T10:00:00Z', '2026-01-01T11:00:00Z'),
        replayActivity(43, '2026-01-01T10:30:00Z', '2026-01-01T11:30:00Z'),
      ],
    });
    const inputs: number[][] = [];
    harness.observations.calculate.mockImplementation(async (input) => {
      inputs.push([...input.eligibleActivityIds]);
      return [];
    });

    await harness.service.replay(request);

    expect(inputs.slice(0, 2)).toEqual([[42], [43]]);
    expect(inputs.at(-1)).toEqual([42, 43]);
  });

  it('stops before HEAVY or publication when estimating current evidence fails', async () => {
    const harness = replayHarness({
      snapshotFingerprint: 'old',
      resolvedFingerprint: 'new',
    });
    harness.observations.calculate.mockRejectedValueOnce(
      new Error('invalid-evidence'),
    );
    await expect(harness.service.replay(request)).rejects.toThrow(
      'invalid-evidence',
    );
    expect(harness.metrics.computeHeavy).not.toHaveBeenCalled();
    expect(harness.users.applyTimelineProjectionBatch).not.toHaveBeenCalled();
    expect(harness.leases.release).toHaveBeenCalledTimes(1);
  });

  it('reads and commits evidence through the end of an admitted future activity', async () => {
    const start = new Date('2026-01-02T00:00:00.000Z');
    const end = new Date('2026-01-02T01:00:00.000Z');
    const pending = replayActivity(42, start.toISOString(), end.toISOString());
    pending.processingStatus = 'ANALYZING';
    const harness = replayHarness({ activities: [pending] });

    const result = await harness.service.replay({
      ...request,
      effectiveFrom: start,
      effectiveTo: start,
      includeActivityEnds: true,
      includeActivityIds: [42],
    });

    expect(result).toMatchObject({ completed: true, processedActivities: 1 });
    expect(harness.users.listTimelineFitnessMetrics).toHaveBeenCalledWith(
      'user-1',
      end,
    );
    expect(harness.users.applyTimelineProjectionBatch).toHaveBeenCalledWith(
      expect.objectContaining({ replaceFrom: start, replaceTo: end }),
      expect.anything(),
    );
    expect(harness.observations.calculate).toHaveBeenCalledWith(
      expect.objectContaining({ effectiveAt: end, eligibleActivityIds: [42] }),
    );
  });

  it('does not read high-frequency records when every calculation fingerprint hits', async () => {
    const harness = replayHarness();

    const result = await harness.service.replay(request);

    expect(result).toEqual(
      expect.objectContaining({
        processedActivities: 1,
        fingerprintHits: 1,
        highFrequencyReads: 0,
      }),
    );
    expect(harness.metrics.computeHeavy).not.toHaveBeenCalled();
    expect(harness.metrics.commitComputedHeavy).not.toHaveBeenCalled();
    expect(harness.users.applyTimelineProjectionBatch).toHaveBeenCalledTimes(1);
    expect(harness.users.saveTimelineEstimatesBatch).toHaveBeenCalledWith(
      expect.objectContaining({ scopes: expect.any(Array) }),
      harness.tx,
    );
    expect(harness.leases.release).toHaveBeenCalledTimes(1);
  });

  it('adds a fingerprint-hit ANALYZING activity to PMC when it first becomes READY', async () => {
    const pending = replayActivity(
      42,
      '2026-01-01T10:00:00.000Z',
      '2026-01-01T11:00:00.000Z',
    );
    pending.processingStatus = 'ANALYZING';
    const harness = replayHarness({ activities: [pending] });

    const result = await harness.service.replay(request);

    expect(result).toEqual(
      expect.objectContaining({
        fingerprintHits: 1,
        pmcRecomputeFrom: new Date('2026-01-01T00:00:00.000Z'),
      }),
    );
    expect(harness.metrics.computeHeavy).not.toHaveBeenCalled();
    expect(harness.metrics.commitResolvedSnapshot).toHaveBeenCalledTimes(1);
    expect(harness.tx.activity.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 42 },
        data: expect.objectContaining({ processingStatus: 'READY' }),
      }),
    );
    expect(harness.events.emitAsync).toHaveBeenCalledTimes(1);
  });

  it('adds a newly READY HEAVY activity to PMC even when its load value is unchanged', async () => {
    const pending = replayActivity(
      42,
      '2026-01-01T10:00:00.000Z',
      '2026-01-01T11:00:00.000Z',
    );
    pending.processingStatus = 'ANALYZING';
    const harness = replayHarness({
      activities: [pending],
      snapshotFingerprint: 'old-calculation',
      resolvedFingerprint: 'new-calculation',
    });
    harness.impacts.shouldRecomputePmc.mockReturnValue(false);
    harness.loadReadout.loadReadoutForActivity.mockReturnValue({
      actualLoad: 42,
      actualLoadSource: 'POWER',
    });

    const result = await harness.service.replay(request);

    expect(result).toEqual(
      expect.objectContaining({
        pmcRecomputeFrom: new Date('2026-01-01T00:00:00.000Z'),
      }),
    );
    expect(harness.metrics.commitComputedHeavy).toHaveBeenCalledTimes(1);
    expect(harness.events.emitAsync).toHaveBeenCalledTimes(1);
  });

  it('keeps zero-duration local estimates out of the shared timeline until analysis succeeds', async () => {
    const harness = replayHarness({ zeroDuration: true });
    harness.observations.calculate.mockImplementation(async (input) =>
      input.eligibleActivityIds.includes(42)
        ? ([
            {
              metric: 'FTP',
              sport: 'RUN',
              value: 300,
              effectiveAt: new Date('2026-01-01T10:00:00Z'),
              evidenceFingerprint: 'zero-duration-estimate',
              sourceActivityIds: [42],
            },
          ] as never)
        : [],
    );
    const resolve = harness.contexts.resolve.getMockImplementation()!;
    harness.contexts.resolve.mockImplementation(async (input) => {
      expect(input.activityEstimates).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ metric: 'FTP', value: 300 }),
        ]),
      );
      expect(
        input.projector.resolve({
          metric: 'FTP',
          sport: 'RUN',
          at: new Date('2026-01-01T10:00:00Z'),
        }).origin,
      ).toBe('UNAVAILABLE');
      return resolve(input);
    });

    await harness.service.replay(request);

    expect(harness.observations.calculate).toHaveBeenCalledTimes(3);
    expect(harness.observations.calculate.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({ eligibleActivityIds: [] }),
    );
    expect(harness.observations.calculate.mock.calls[2]?.[0]).toEqual(
      expect.objectContaining({ eligibleActivityIds: [42] }),
    );
  });

  it('stops the user replay immediately when one activity HEAVY calculation fails', async () => {
    const activities = [
      replayActivity(
        42,
        '2026-01-01T10:00:00.000Z',
        '2026-01-01T11:00:00.000Z',
      ),
      replayActivity(
        43,
        '2026-01-01T12:00:00.000Z',
        '2026-01-01T13:00:00.000Z',
      ),
    ];
    const harness = replayHarness({
      activities,
      snapshotFingerprint: 'old',
      resolvedFingerprint: 'new',
    });
    harness.metrics.computeHeavy.mockRejectedValueOnce(new Error('broken'));

    await expect(harness.service.replay(request)).rejects.toThrow('broken');

    expect(harness.contexts.resolve).toHaveBeenCalledTimes(1);
    expect(harness.metrics.commitComputedHeavy).not.toHaveBeenCalled();
    expect(harness.users.applyTimelineProjectionBatch).not.toHaveBeenCalled();
    expect(harness.leases.release).toHaveBeenCalledTimes(1);
  });

  it('rejects a HEAVY commit after the source job token is fenced', async () => {
    const harness = replayHarness({
      snapshotFingerprint: 'old-calculation',
      resolvedFingerprint: 'new-calculation',
    });
    harness.tx.activityRecomputeJob.findFirst.mockResolvedValueOnce(null);

    await expect(harness.service.replay(request)).rejects.toThrow(
      'ACTIVITY_REPLAY_SOURCE_JOB_FENCED',
    );

    expect(harness.metrics.computeHeavy).toHaveBeenCalledTimes(1);
    expect(harness.metrics.commitComputedHeavy).not.toHaveBeenCalled();
    expect(harness.tx.activity.update).not.toHaveBeenCalled();
    expect(harness.users.applyTimelineProjectionBatch).not.toHaveBeenCalled();
  });

  it('restarts at most three times when fitness evidence changes during calculation', async () => {
    const harness = replayHarness();
    let revision = BigInt(0);
    harness.prisma.fitnessEvidenceRevision.upsert.mockImplementation(
      async () => ({ revision: (revision += BigInt(1)) }),
    );

    await expect(harness.service.replay(request)).rejects.toThrow(
      'FITNESS_EVIDENCE_REVISION_DRIFT',
    );

    expect(harness.prisma.activity.findMany).toHaveBeenCalledTimes(6);
    expect(harness.metrics.computeHeavy).not.toHaveBeenCalled();
    expect(harness.leases.release).toHaveBeenCalledTimes(1);
  });

  it('persists pending PMC work before emitting and recovers it after an event failure', async () => {
    const harness = replayHarness({
      snapshotFingerprint: 'old-calculation',
      resolvedFingerprint: 'new-calculation',
    });
    harness.impacts.shouldRecomputePmc.mockReturnValue(true);
    harness.loadReadout.loadReadoutForActivity
      .mockReturnValueOnce({ actualLoad: 10, actualLoadSource: 'POWER' })
      .mockReturnValueOnce({ actualLoad: 20, actualLoadSource: 'POWER' });
    harness.events.emitAsync.mockRejectedValueOnce(
      new Error('pmc unavailable'),
    );

    await expect(harness.service.replay(request)).rejects.toThrow(
      'pmc unavailable',
    );

    expect(harness.replayCheckpoint.value).toEqual(
      expect.objectContaining({
        pendingPmcRecomputeFrom: '2026-01-01T00:00:00.000Z',
        pendingPmcRecomputeTo: '2026-01-02T00:00:00.000Z',
      }),
    );

    harness.prisma.activityFitnessMetricsSnapshot.findUnique.mockResolvedValue({
      calculationFingerprint: 'new-calculation',
      provenanceFingerprint: 'provenance-1',
      provenance: {},
      ftpValue: null,
      cpValue: null,
      cpValue2: null,
      maxHrValue: null,
      lthrValue: null,
      restHrValue: null,
      csValue: null,
      csValue2: null,
    });
    harness.impacts.shouldRecomputePmc.mockReturnValue(false);

    await expect(harness.service.replay(request)).resolves.toEqual(
      expect.objectContaining({ fingerprintHits: 1 }),
    );
    expect(harness.events.emitAsync).toHaveBeenCalledTimes(2);
    expect(harness.replayCheckpoint.value).not.toEqual(
      expect.objectContaining({
        pendingPmcRecomputeFrom: expect.anything(),
      }),
    );
  });

  it('persists pending PMC work in the same transaction as each changed activity load', async () => {
    const activities = [
      replayActivity(
        42,
        '2026-01-01T10:00:00.000Z',
        '2026-01-01T11:00:00.000Z',
      ),
      replayActivity(
        43,
        '2026-01-01T12:00:00.000Z',
        '2026-01-01T13:00:00.000Z',
      ),
    ];
    const harness = replayHarness({
      activities,
      snapshotFingerprint: 'old-calculation',
      resolvedFingerprint: 'new-calculation',
    });
    harness.impacts.shouldRecomputePmc.mockReturnValue(true);
    harness.loadReadout.loadReadoutForActivity
      .mockReturnValueOnce({ actualLoad: 10, actualLoadSource: 'POWER' })
      .mockReturnValueOnce({ actualLoad: 20, actualLoadSource: 'POWER' });
    harness.metrics.computeHeavy
      .mockImplementationOnce(async ({ activity }: { activity: unknown }) => ({
        context: { inputs: { activity } },
        tasks: [],
      }))
      .mockRejectedValueOnce(new Error('second activity failed'));

    await expect(harness.service.replay(request)).rejects.toThrow(
      'second activity failed',
    );

    expect(harness.events.emitAsync).not.toHaveBeenCalled();
    expect(harness.replayCheckpoint.value).toEqual(
      expect.objectContaining({
        pendingPmcRecomputeFrom: '2026-01-01T00:00:00.000Z',
        pendingPmcRecomputeTo: '2026-01-02T00:00:00.000Z',
      }),
    );
  });

  it('persists ESTIMATED estimates even when auto-update is enabled and promotes AUTO simultaneously', async () => {
    const harness = replayHarness();
    const effectiveAt = new Date('2026-01-01T11:00:00.000Z');
    harness.observations.calculate.mockResolvedValue([
      {
        metric: 'FTP',
        sport: 'CYCLING',
        value: 280,
        evidenceFingerprint: 'ev-ftp-280',
        sourceActivityIds: [42],
      } as never,
    ]);

    const result = await harness.service.replay(request);

    expect(result.projectionChanges).toBe(1);
    expect(result.estimatedOnlyChanges).toBe(1);
    expect(harness.users.applyTimelineProjectionBatch).toHaveBeenCalledWith(
      expect.objectContaining({
        projections: [
          expect.objectContaining({
            type: 'FTP',
            sport: 'CYCLING',
            value: 280,
            effectiveAt,
          }),
        ],
      }),
      harness.tx,
    );
    expect(harness.users.saveTimelineEstimatesBatch).toHaveBeenCalledWith(
      expect.objectContaining({
        replacementReason: 'CHRONOLOGICAL_REPLAY',
        projections: [
          expect.objectContaining({
            type: 'FTP',
            sport: 'CYCLING',
            value: 280,
            effectiveAt,
          }),
        ],
      }),
      harness.tx,
    );
  });

  it('ignores a 28/32/34-style midnight AUTO LTHR batch during DATA_REPAIR', async () => {
    const activityStart = new Date('2026-07-16T01:10:00.000Z');
    const activity = replayActivity(
      28,
      activityStart.toISOString(),
      '2026-07-16T02:05:11.000Z',
    );
    const harness = replayHarness({ activities: [activity] });
    const midnightBatch = ['2026-06-01', '2026-07-01', '2026-07-16'].flatMap(
      (day) =>
        (['RUN', 'CYCLING'] as const).map((sport) => ({
          id: `auto-${sport}-${day}`,
          type: UserFitnessMetricType.LTHR,
          sport: sport === 'RUN' ? SportType.RUN : SportType.CYCLING,
          value: sport === 'RUN' ? 168 : 162,
          value2: null,
          source: MetricSource.AUTO,
          recordedAt: new Date(`${day}T00:00:00.000Z`),
          originPayload: null,
          projectionFingerprint: null,
          originChecksum: null,
        })),
    );
    const activityTimed = {
      id: 'auto-activity-end',
      type: UserFitnessMetricType.LTHR,
      sport: SportType.RUN,
      value: 171,
      value2: null,
      source: MetricSource.AUTO,
      recordedAt: new Date('2026-07-15T11:05:33.000Z'),
      originPayload: { sourceActivityIds: [8801] },
      projectionFingerprint: 'activity-end',
      originChecksum: null,
    };
    const manual = {
      id: 'manual-lthr',
      type: UserFitnessMetricType.LTHR,
      sport: SportType.RUN,
      value: 164,
      value2: null,
      source: MetricSource.MANUAL,
      recordedAt: new Date('2026-07-15T12:00:00.000Z'),
      originPayload: null,
      projectionFingerprint: null,
      originChecksum: null,
    };
    harness.users.listTimelineFitnessMetrics.mockResolvedValue([
      ...midnightBatch,
      activityTimed,
      manual,
    ]);
    let resolvedValue:
      | { origin?: string; value?: number | null; effectiveAt?: Date }
      | undefined;
    harness.contexts.resolve.mockImplementation(
      async (args: {
        activity: { id: number; startTime: Date; endTime: Date };
        projector: {
          resolve: (input: { metric: string; sport: string; at: Date }) => {
            origin?: string;
            value?: number | null;
            effectiveAt?: Date;
          };
        };
      }) => {
        resolvedValue = args.projector.resolve({
          metric: 'LTHR',
          sport: 'RUN',
          at: args.activity.startTime,
        });
        return {
          ...harness.resolved,
          calculationFingerprint: 'calculation-1',
          provenanceFingerprint: 'provenance-1',
          resolutionVersion: 3,
          activityId: args.activity.id,
          activityStart: args.activity.startTime,
          activityEnd: args.activity.endTime,
          sport: SportType.RUN,
          metrics: {},
        };
      },
    );
    const warn = jest.spyOn(
      (
        harness.service as unknown as {
          logger: { warn: (message: string) => void };
        }
      ).logger,
      'warn',
    );

    await harness.service.replay({
      userId: 'legacy-athlete',
      sourceJobType: 'ACTIVITY_RECOMPUTE',
      sourceJobId: 'legacy-replay',
      effectiveFrom: activityStart,
      effectiveTo: new Date('2026-07-17T00:00:00.000Z'),
      dataRepair: true,
    });

    expect(resolvedValue).toEqual(
      expect.objectContaining({
        origin: 'MANUAL',
        value: 164,
        effectiveAt: manual.recordedAt,
      }),
    );
    const nonCausalWarns = warn.mock.calls.filter((call) =>
      String(call[0]).includes('Ignored non-causal AUTO midnight projections'),
    );
    expect(nonCausalWarns).toHaveLength(1);
    const payloadJson = String(nonCausalWarns[0][0]).replace(
      /^.*Ignored non-causal AUTO midnight projections\s*/,
      '',
    );
    const parsed = JSON.parse(payloadJson) as {
      userId: string;
      ignoredCount: number;
      types: Record<string, number>;
      sports: Record<string, number>;
      samples: Array<{
        id: string;
        type: string;
        sport: string;
        recordedAt: string;
      }>;
    };
    expect(parsed.userId).toBe('legacy-athlete');
    expect(parsed.ignoredCount).toBe(midnightBatch.length);
    expect(parsed.types).toEqual({
      [UserFitnessMetricType.LTHR]: midnightBatch.length,
    });
    expect(parsed.sports).toEqual({
      [SportType.RUN]: 3,
      [SportType.CYCLING]: 3,
    });
    expect(parsed.samples).toHaveLength(Math.min(3, midnightBatch.length));
    expect(parsed.samples[0]).toMatchObject({
      id: midnightBatch[0].id,
      type: UserFitnessMetricType.LTHR,
      sport: SportType.RUN,
      recordedAt: midnightBatch[0].recordedAt.toISOString(),
    });
    expect(harness.users.applyTimelineProjectionBatch).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'legacy-athlete',
        replacementReason: 'DATA_REPAIR_REPLAY',
      }),
      harness.tx,
    );
  });

  it('safely skips empty inverted replay windows without calling applyTimelineProjectionBatch', async () => {
    const harness = replayHarness();
    const warn = jest.spyOn(
      (
        harness.service as unknown as {
          logger: { warn: (message: string) => void };
        }
      ).logger,
      'warn',
    );

    const result = await harness.service.replay({
      userId: 'athlete-1',
      sourceJobType: 'ACTIVITY_RECOMPUTE',
      sourceJobId: 'recompute-mhr-inverted',
      effectiveFrom: new Date('2026-12-15T00:00:00.000Z'),
      effectiveTo: new Date('2026-12-14T16:45:00.000Z'),
    });

    expect(result).toMatchObject({
      processedActivities: 0,
      projectionChanges: 0,
      estimatedOnlyChanges: 0,
      completed: true,
      nextCheckpoint: null,
    });
    expect(harness.users.applyTimelineProjectionBatch).not.toHaveBeenCalled();
    expect(harness.users.saveTimelineEstimatesBatch).not.toHaveBeenCalled();
    expect(
      warn.mock.calls.some((call) =>
        String(call[0]).includes('Skipping empty inverted replay window'),
      ),
    ).toBe(true);
  });

  it('clears evidenceDriftDeferrals from checkpoint after committing a replay page', async () => {
    const harness = replayHarness();
    harness.replayCheckpoint.value = {
      evidenceDriftDeferrals: 3,
    };

    await harness.service.replay({
      userId: 'athlete-1',
      sourceJobType: 'USER_POST_PROCESS',
      sourceJobId: 'post-1',
      effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
      effectiveTo: new Date('2026-01-02T00:00:00.000Z'),
    });

    expect(
      (harness.replayCheckpoint.value as Record<string, unknown>)
        .evidenceDriftDeferrals,
    ).toBeUndefined();
  });

  it.each([
    { label: 'auto-update enabled', autoUpdateEnabled: true },
    { label: 'auto-update disabled', autoUpdateEnabled: false },
  ])(
    'expands replaceTo past a straddling activity end even without includeActivityEnds ($label)',
    async ({ autoUpdateEnabled }) => {
      const effectiveFrom = new Date('2026-12-19T00:00:00.000Z');
      const effectiveTo = new Date('2026-12-19T09:52:44.176Z');
      const expectedEnd = new Date('2026-12-19T12:29:38.000Z');
      const straddling = {
        ...replayActivity(
          101,
          '2026-12-19T09:47:22.000Z',
          expectedEnd.toISOString(),
        ),
        endTime: null,
        timerTime: 9483,
        elapsedTime: 9736,
        sportType: SportType.CYCLING,
      };
      const harness = replayHarness({ activities: [straddling as never] });
      harness.analysisConfigs.listAutoUpdateVersions.mockResolvedValue(
        autoUpdateEnabled
          ? []
          : ([
              {
                metric: UserFitnessMetricType.FTP,
                enabled: false,
                effectiveAt: new Date('2026-01-01T00:00:00.000Z'),
                version: 1,
              },
            ] as never),
      );
      harness.observations.calculate.mockImplementation(async (input) => {
        if (!input.eligibleActivityIds.includes(101)) return [];
        return [
          {
            metric: 'FTP',
            sport: 'CYCLING',
            value: 280,
            effectiveAt: expectedEnd,
            evidenceFingerprint: 'ftp-101',
            sourceActivityIds: [101],
          },
        ] as never;
      });

      const result = await harness.service.replay({
        userId: 'user-1',
        sourceJobType: 'ACTIVITY_RECOMPUTE',
        sourceJobId: 'job-straddle',
        effectiveFrom,
        effectiveTo,
        // Intentionally omit includeActivityEnds to verify unconditional causal closure.
      });

      expect(result).toMatchObject({
        completed: true,
        processedActivities: 1,
        projectionChanges: autoUpdateEnabled ? 1 : 0,
        estimatedOnlyChanges: 1,
      });
      expect(harness.users.listTimelineFitnessMetrics).toHaveBeenCalledWith(
        'user-1',
        expectedEnd,
      );
      expect(
        harness.analysisConfigs.listAutoUpdateVersions,
      ).toHaveBeenCalledWith('user-1', expectedEnd);
      expect(harness.users.applyTimelineProjectionBatch).toHaveBeenCalledWith(
        expect.objectContaining({
          replaceFrom: effectiveFrom,
          replaceTo: expectedEnd,
          projections: autoUpdateEnabled
            ? [
                expect.objectContaining({
                  type: UserFitnessMetricType.FTP,
                  sport: SportType.CYCLING,
                  value: 280,
                  effectiveAt: expectedEnd,
                }),
              ]
            : [],
        }),
        harness.tx,
      );
      expect(harness.users.saveTimelineEstimatesBatch).toHaveBeenCalledWith(
        expect.objectContaining({
          replaceFrom: effectiveFrom,
          replaceTo: expectedEnd,
          projections: [
            expect.objectContaining({
              type: UserFitnessMetricType.FTP,
              sport: SportType.CYCLING,
              value: 280,
              effectiveAt: expectedEnd,
            }),
          ],
        }),
        harness.tx,
      );
    },
  );

  it('closes chained tail-overlapping activities to a fixed point and loads tail evidence', async () => {
    const effectiveFrom = new Date('2026-12-19T00:00:00.000Z');
    const effectiveTo = new Date('2026-12-19T09:52:44.000Z');
    const activityA = {
      ...replayActivity(
        201,
        '2026-12-19T09:47:22.000Z',
        '2026-12-19T12:29:38.000Z',
      ),
      endTime: null,
      timerTime: 9483,
      elapsedTime: 9736,
      sportType: SportType.CYCLING,
    };
    const activityB = replayActivity(
      202,
      '2026-12-19T11:00:00.000Z',
      '2026-12-19T13:00:00.000Z',
    );
    const activityC = replayActivity(
      203,
      '2026-12-19T12:45:00.000Z',
      '2026-12-19T12:55:00.000Z',
    );
    const activityD = replayActivity(
      204,
      '2026-12-19T14:00:00.000Z',
      '2026-12-19T14:30:00.000Z',
    );
    const allActivities = [activityA, activityB, activityC, activityD];

    const harness = replayHarness({ activities: [activityA as never] });
    harness.prisma.activity.findMany.mockImplementation((async (query: {
      select?: Record<string, unknown>;
      where?: {
        AND?: Array<{
          startTime?: { gte?: Date; lte?: Date; lt?: Date };
          OR?: Array<{
            startTime?: Date | { gt?: Date };
            id?: { gt?: number };
          }>;
        }>;
      };
      take?: number;
    }) => {
      if (query.take == null) return [];
      const base = query.where?.AND?.[0];
      const minStart = base?.startTime?.gte;
      const maxStart = base?.startTime?.lte;
      const cursorOr = base?.OR;
      const filtered = allActivities
        .filter((item) => {
          if (minStart && item.startTime < minStart) return false;
          if (maxStart && item.startTime > maxStart) return false;
          if (cursorOr && cursorOr.length === 2) {
            const gtStart = (cursorOr[0].startTime as { gt?: Date })?.gt;
            const eqStart = cursorOr[1].startTime as Date;
            const gtId = cursorOr[1].id?.gt ?? -Infinity;
            const after =
              (gtStart != null && item.startTime > gtStart) ||
              (item.startTime.getTime() === eqStart.getTime() &&
                item.id > gtId);
            if (!after) return false;
          }
          return true;
        })
        .sort(
          (left, right) =>
            left.startTime.getTime() - right.startTime.getTime() ||
            left.id - right.id,
        );
      return typeof query.take === 'number'
        ? filtered.slice(0, query.take)
        : filtered;
    }) as never);

    const tailManual = {
      id: 'manual-tail-lthr',
      userId: 'user-1',
      type: UserFitnessMetricType.LTHR,
      sport: SportType.RUN,
      value: 172,
      value2: null,
      source: MetricSource.MANUAL,
      recordedAt: new Date('2026-12-19T10:30:00.000Z'),
      originChecksum: 'tail-manual-1',
      projectionFingerprint: null,
    };
    harness.users.listTimelineFitnessMetrics.mockImplementation(
      async (_userId: string, through: Date) =>
        through >= tailManual.recordedAt ? ([tailManual] as never) : [],
    );
    harness.analysisConfigs.listAutoUpdateVersions.mockImplementation(
      async (_userId: string, through: Date) =>
        [
          {
            metric: UserFitnessMetricType.FTP,
            enabled: false,
            effectiveAt: new Date('2026-12-19T00:00:00.000Z'),
            version: 1,
          },
          ...(through >= new Date('2026-12-19T11:30:00.000Z')
            ? [
                {
                  metric: UserFitnessMetricType.FTP,
                  enabled: true,
                  effectiveAt: new Date('2026-12-19T11:30:00.000Z'),
                  version: 2,
                },
              ]
            : []),
        ] as never,
    );

    let lthrSeenByB: number | null | undefined;
    const defaultResolve = harness.contexts.resolve.getMockImplementation()!;
    harness.contexts.resolve.mockImplementation(async (args) => {
      if (args.activity.id === 202) {
        lthrSeenByB = args.projector.resolve({
          metric: 'LTHR',
          sport: 'RUN',
          at: args.activity.startTime!,
        }).value;
      }
      return defaultResolve(args);
    });

    harness.observations.calculate.mockImplementation(async (input) => {
      const results = [];
      if (input.eligibleActivityIds.includes(201)) {
        results.push({
          metric: 'FTP',
          sport: 'CYCLING',
          value: 280,
          effectiveAt: new Date('2026-12-19T12:29:38.000Z'),
          evidenceFingerprint: 'ftp-201',
          sourceActivityIds: [201],
        });
      }
      if (input.eligibleActivityIds.includes(203)) {
        results.push({
          metric: 'CS',
          sport: 'RUN',
          value: 4.1,
          effectiveAt: new Date('2026-12-19T12:55:00.000Z'),
          evidenceFingerprint: 'cs-203',
          sourceActivityIds: [203],
        });
      }
      if (input.eligibleActivityIds.includes(202)) {
        results.push({
          metric: 'FTP',
          sport: 'RUN',
          value: 310,
          effectiveAt: new Date('2026-12-19T13:00:00.000Z'),
          evidenceFingerprint: 'ftp-202',
          sourceActivityIds: [202],
        });
      }
      return results as never;
    });

    const result = await harness.service.replay({
      userId: 'user-1',
      sourceJobType: 'ACTIVITY_RECOMPUTE',
      sourceJobId: 'job-tail-closure',
      effectiveFrom,
      effectiveTo,
    });

    const expectedCutoff = new Date('2026-12-19T13:00:00.000Z');
    expect(result).toMatchObject({
      completed: true,
      processedActivities: 3,
      nextCheckpoint: null,
    });
    expect(lthrSeenByB).toBe(172);
    expect(harness.users.listTimelineFitnessMetrics).toHaveBeenCalledWith(
      'user-1',
      expectedCutoff,
    );
    expect(harness.analysisConfigs.listAutoUpdateVersions).toHaveBeenCalledWith(
      'user-1',
      expectedCutoff,
    );

    const autoCall = (
      harness.users.applyTimelineProjectionBatch.mock.calls[0] as unknown[]
    )[0] as {
      replaceTo: Date;
      projections: Array<{
        type: UserFitnessMetricType;
        sport: SportType;
        effectiveAt: Date;
      }>;
    };
    expect(autoCall.replaceTo).toEqual(expectedCutoff);
    expect(autoCall.projections).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: UserFitnessMetricType.FTP,
          sport: SportType.CYCLING,
          effectiveAt: new Date('2026-12-19T12:29:38.000Z'),
        }),
        expect.objectContaining({
          type: UserFitnessMetricType.CS,
          sport: SportType.RUN,
          effectiveAt: new Date('2026-12-19T12:55:00.000Z'),
        }),
        expect.objectContaining({
          type: UserFitnessMetricType.FTP,
          sport: SportType.RUN,
          effectiveAt: expectedCutoff,
        }),
      ]),
    );
    const estimateCall = (
      harness.users.saveTimelineEstimatesBatch.mock.calls[0] as unknown[]
    )[0] as {
      replaceTo: Date;
      projections: Array<{
        type: UserFitnessMetricType;
        sport: SportType;
        effectiveAt: Date;
      }>;
    };
    expect(estimateCall.replaceTo).toEqual(expectedCutoff);
    expect(estimateCall.projections).toHaveLength(3);
  });

  it('guards corrupted endTime < startTime and negative durations from emitting pre-start ACTIVITY_END', async () => {
    const effectiveFrom = new Date('2026-12-19T00:00:00.000Z');
    const effectiveTo = new Date('2026-12-19T06:00:00.000Z');
    const corruptedEndBeforeStart = {
      ...replayActivity(
        301,
        '2026-12-19T00:05:00.000Z',
        '2026-12-18T23:55:00.000Z',
      ),
      timerTime: 1800,
      elapsedTime: 1800,
    };
    const negativeDurations = {
      ...replayActivity(
        302,
        '2026-12-19T01:00:00.000Z',
        '2026-12-19T01:00:00.000Z',
      ),
      endTime: null,
      timerTime: -120,
      elapsedTime: -60,
    };
    const prior = replayActivity(
      300,
      '2026-12-18T10:00:00.000Z',
      '2026-12-18T11:00:00.000Z',
    );
    const harness = replayHarness({
      activities: [
        corruptedEndBeforeStart as never,
        negativeDurations as never,
      ],
    });
    harness.prisma.activity.findMany.mockImplementation(
      async (query: { select?: Record<string, unknown>; take?: number }) =>
        query.take == null
          ? [prior]
          : [corruptedEndBeforeStart, negativeDurations],
    );
    harness.observations.calculate.mockImplementation(async (input) => {
      const effectiveAt = input.effectiveAt!;
      return [
        {
          metric: 'FTP',
          sport: 'RUN',
          value: input.eligibleActivityIds.includes(302) ? 290 : 275,
          effectiveAt,
          evidenceFingerprint: `fp-${effectiveAt.toISOString()}`,
          sourceActivityIds: [...input.eligibleActivityIds],
        },
      ] as never;
    });

    const result = await harness.service.replay({
      userId: 'user-1',
      sourceJobType: 'ACTIVITY_RECOMPUTE',
      sourceJobId: 'job-corrupted-time',
      effectiveFrom,
      effectiveTo,
    });

    expect(result).toMatchObject({ completed: true, processedActivities: 2 });
    const autoCall = (
      harness.users.applyTimelineProjectionBatch.mock.calls[0] as unknown[]
    )[0] as {
      replaceFrom: Date;
      replaceTo: Date;
      projections: Array<{ effectiveAt: Date }>;
    };
    expect(autoCall.projections.length).toBeGreaterThan(0);
    for (const projection of autoCall.projections) {
      expect(projection.effectiveAt.getTime()).toBeGreaterThanOrEqual(
        effectiveFrom.getTime(),
      );
      expect(projection.effectiveAt.getTime()).toBeLessThanOrEqual(
        autoCall.replaceTo.getTime(),
      );
    }
    expect(
      autoCall.projections.map((projection) =>
        projection.effectiveAt.toISOString(),
      ),
    ).toEqual(['2026-12-19T00:35:00.000Z', '2026-12-19T01:00:00.000Z']);
  });

  it('retains newly READY activity IDs across FitnessEvidenceRevisionDriftError retries and honors dataRepair / suppressAthleteStateReassessment', async () => {
    const first = {
      ...replayActivity(
        501,
        '2026-01-01T08:00:00.000Z',
        '2026-01-01T09:00:00.000Z',
      ),
      state: 1,
      mergedIntoActivityId: null,
      processingStatus: 'ANALYZING',
    };
    const second = {
      ...replayActivity(
        502,
        '2026-01-01T10:00:00.000Z',
        '2026-01-01T11:00:00.000Z',
      ),
      state: 1,
      mergedIntoActivityId: null,
      processingStatus: 'ANALYZING',
    };

    const harness = replayHarness({ activities: [first, second] });
    const emitSpy = jest.fn();
    (harness.events as any).emit = emitSpy;

    let calls = 0;
    const origApply =
      harness.users.applyTimelineProjectionBatch.getMockImplementation()!;
    harness.users.applyTimelineProjectionBatch.mockImplementation(
      async (...args) => {
        calls += 1;
        if (calls === 1) {
          first.processingStatus = 'READY';
          throw new FitnessEvidenceRevisionDriftError();
        }
        return origApply(...args);
      },
    );

    await harness.service.replay(request);

    expect(emitSpy).toHaveBeenCalledTimes(1);
    const [eventName, payload] = emitSpy.mock.calls[0];
    expect(eventName).toBe(ACTIVITY_READY_EVENT);
    expect(payload).toBeInstanceOf(ActivityReadyEvent);
    if (!(payload instanceof ActivityReadyEvent))
      throw new Error('Expected a ready event');
    expect(payload.activityIds).toEqual(expect.arrayContaining([501, 502]));
    expect(payload.latestActivityStartTime).toEqual(
      new Date('2026-01-01T10:00:00.000Z'),
    );

    for (const flags of [
      { dataRepair: true },
      { suppressAthleteStateReassessment: true },
    ]) {
      const suppressedActivity = {
        ...replayActivity(
          601,
          '2026-01-01T12:00:00.000Z',
          '2026-01-01T13:00:00.000Z',
        ),
        state: 1,
        mergedIntoActivityId: null,
        processingStatus: 'ANALYZING',
      };
      const h2 = replayHarness({ activities: [suppressedActivity] });
      const emit2 = jest.fn();
      (h2.events as any).emit = emit2;
      await h2.service.replay({ ...request, ...flags });
      expect(emit2).not.toHaveBeenCalled();
    }
  });

  it('P1-1: replays 1:1 poison pill 8352 followed by another activity with bounded end and zero TIMELINE_PROJECTION_OUT_OF_RANGE', async () => {
    const poisonStart = '2016-09-12T22:06:32.000Z';
    const poisonEnd = '2026-12-27T11:04:13.000Z';
    const laterStart = '2016-10-12T22:06:32.000Z';
    const laterEnd = '2016-10-12T23:06:32.000Z';
    const poison = {
      ...replayActivity(8352, poisonStart, poisonEnd),
      elapsedTime: 2_529_042,
      timerTime: 7_231,
      processingStatus: 'READY',
    };
    const later = {
      ...replayActivity(8353, laterStart, laterEnd),
      processingStatus: 'READY',
    };
    const allActivities = [poison, later];

    const harness = replayHarness({ activities: allActivities });
    const projectionBatches: Array<{
      replaceFrom: Date;
      replaceTo: Date;
      projections: Array<{ effectiveAt: Date; value: number }>;
    }> = [];
    const assertStrictBatchBounds = (input: {
      replaceFrom: Date;
      replaceTo: Date;
      projections: Array<{ effectiveAt: Date; value: number }>;
    }) => {
      expect(input.replaceTo.getTime()).toBeGreaterThanOrEqual(
        input.replaceFrom.getTime(),
      );
      for (const item of input.projections) {
        if (
          item.effectiveAt < input.replaceFrom ||
          item.effectiveAt > input.replaceTo
        ) {
          throw new Error('TIMELINE_PROJECTION_OUT_OF_RANGE');
        }
      }
      projectionBatches.push(input);
    };
    harness.users.applyTimelineProjectionBatch.mockImplementation(
      async (input: unknown) => {
        assertStrictBatchBounds(
          input as {
            replaceFrom: Date;
            replaceTo: Date;
            projections: Array<{ effectiveAt: Date; value: number }>;
          },
        );
        return {};
      },
    );
    harness.users.saveTimelineEstimatesBatch.mockImplementation(
      async (input: unknown) => {
        assertStrictBatchBounds(
          input as {
            replaceFrom: Date;
            replaceTo: Date;
            projections: Array<{ effectiveAt: Date; value: number }>;
          },
        );
        return {};
      },
    );
    harness.observations.calculate.mockImplementation(
      async ({ eligibleActivityIds }: { eligibleActivityIds: number[] }) =>
        eligibleActivityIds.length > 0
          ? [
              {
                metric: 'FTP',
                sport: 'RUN',
                value: 250 + eligibleActivityIds.length * 10,
                evidenceFingerprint: `ev-${eligibleActivityIds.join(',')}`,
                sourceActivityIds: [...eligibleActivityIds],
              },
            ]
          : [],
    );

    const evaluateWhere = (
      row: (typeof allActivities)[number],
      clause: Record<string, unknown>,
    ): boolean => {
      if (Array.isArray(clause.AND)) {
        return (clause.AND as Record<string, unknown>[]).every((c) =>
          evaluateWhere(row, c),
        );
      }
      if (Array.isArray(clause.OR)) {
        const matched = (clause.OR as Record<string, unknown>[]).some((c) =>
          evaluateWhere(row, c),
        );
        if (!matched) return false;
      }
      const st = clause.startTime as
        | Date
        | { gte?: Date; lte?: Date; gt?: Date; lt?: Date }
        | undefined;
      if (st instanceof Date) {
        if (row.startTime.getTime() !== st.getTime()) return false;
      } else if (st && typeof st === 'object') {
        if (st.gte && row.startTime < st.gte) return false;
        if (st.lte && row.startTime > st.lte) return false;
        if (st.gt && row.startTime <= st.gt) return false;
        if (st.lt && row.startTime >= st.lt) return false;
      }
      const et = clause.endTime as { gte?: Date } | undefined;
      if (et?.gte && row.endTime < et.gte) return false;
      const idFilter = clause.id as { gt?: number; lte?: number } | undefined;
      if (idFilter?.gt != null && row.id <= idFilter.gt) return false;
      if (idFilter?.lte != null && row.id > idFilter.lte) return false;
      return true;
    };
    harness.prisma.activity.findMany.mockImplementation(
      async (query: {
        where?: Record<string, unknown>;
        take?: number;
        select?: Record<string, unknown>;
      }) => {
        const matched = allActivities
          .filter((row) =>
            query.where ? evaluateWhere(row, query.where) : true,
          )
          .sort(
            (a, b) =>
              a.startTime.getTime() - b.startTime.getTime() || a.id - b.id,
          );
        return query.take != null ? matched.slice(0, query.take) : matched;
      },
    );

    // Page 1: maxActivities = 1 picks poison pill 8352; next activity is 30d later.
    const page1 = await harness.service.replay({
      userId: 'user-1',
      sourceJobType: 'USER_POST_PROCESS',
      sourceJobId: 'job-poison-8352',
      effectiveFrom: new Date(poisonStart),
      effectiveTo: new Date(poisonEnd),
      maxActivities: 1,
    });

    expect(page1.completed).toBe(false);
    expect(page1.processedActivities).toBe(1);
    expect(page1.nextCheckpoint).toEqual({
      schemaVersion: 1,
      nextEffectiveFrom: laterStart,
      lastActivityId: 8352,
    });
    const expectedBoundedEnd = new Date(
      Date.parse(poisonStart) + MAX_CAUSAL_ACTIVITY_SPAN_MS,
    );
    const page1AutoBatch = projectionBatches[0];
    expect(page1AutoBatch.projections).toHaveLength(1);
    expect(page1AutoBatch.projections[0].effectiveAt).toEqual(
      expectedBoundedEnd,
    );

    // Page 2: replays the subsequent activity cleanly to completion.
    const page2 = await harness.service.replay({
      userId: 'user-1',
      sourceJobType: 'USER_POST_PROCESS',
      sourceJobId: 'job-poison-8352',
      effectiveFrom: new Date(page1.nextCheckpoint!.nextEffectiveFrom),
      effectiveTo: new Date(poisonEnd),
      maxActivities: 1,
    });
    expect(page2.completed).toBe(true);
    expect(page2.processedActivities).toBe(1);
  });

  it('P1-1: defers cross-page ACTIVITY_END when 5x overlap chain truncates and publishes it legally on the next page', async () => {
    const baseMs = Date.parse('2026-02-01T00:00:00.000Z');
    // 7 overlapping activities; maxActivities=1 -> 5x cap = 5 on page 1.
    // Activity 1 ends at +4h which is AFTER page 1's projectionReplaceTo (+0h49m59.999s).
    const allActivities = Array.from({ length: 7 }, (_, idx) => ({
      ...replayActivity(
        100 + idx,
        new Date(baseMs + idx * 10 * 60_000).toISOString(),
        new Date(baseMs + (4 + idx * 0.1) * 3600_000).toISOString(),
      ),
      processingStatus: 'ANALYZING',
    }));

    const harness = replayHarness({ activities: allActivities });
    const committedAutoProjections: Array<{
      effectiveAt: Date;
      sourceActivityIds: number[];
    }> = [];
    const strictApply = (
      input: {
        replaceFrom: Date;
        replaceTo: Date;
        projections: Array<{
          effectiveAt: Date;
          originPayload?: { sourceActivityIds?: number[] };
        }>;
      },
      recordAuto: boolean,
    ) => {
      expect(input.replaceTo.getTime()).toBeGreaterThanOrEqual(
        input.replaceFrom.getTime(),
      );
      for (const item of input.projections) {
        if (
          item.effectiveAt < input.replaceFrom ||
          item.effectiveAt > input.replaceTo
        ) {
          throw new Error('TIMELINE_PROJECTION_OUT_OF_RANGE');
        }
        if (recordAuto) {
          committedAutoProjections.push({
            effectiveAt: item.effectiveAt,
            sourceActivityIds: item.originPayload?.sourceActivityIds ?? [],
          });
        }
      }
      return {};
    };
    harness.users.applyTimelineProjectionBatch.mockImplementation(
      async (input: unknown) => strictApply(input as never, true),
    );
    harness.users.saveTimelineEstimatesBatch.mockImplementation(
      async (input: unknown) => strictApply(input as never, false),
    );
    harness.observations.calculate.mockImplementation(
      async ({ eligibleActivityIds }: { eligibleActivityIds: number[] }) =>
        eligibleActivityIds.length > 0
          ? [
              {
                metric: 'FTP',
                sport: 'RUN',
                value: 200 + eligibleActivityIds.length * 5,
                evidenceFingerprint: `overlap-${eligibleActivityIds.sort((a, b) => a - b).join(',')}`,
                sourceActivityIds: [...eligibleActivityIds].sort(
                  (a, b) => a - b,
                ),
              },
            ]
          : [],
    );

    const evaluateWhere = (
      row: (typeof allActivities)[number],
      clause: Record<string, unknown>,
    ): boolean => {
      if (Array.isArray(clause.AND)) {
        return (clause.AND as Record<string, unknown>[]).every((c) =>
          evaluateWhere(row, c),
        );
      }
      if (Array.isArray(clause.OR)) {
        if (
          !(clause.OR as Record<string, unknown>[]).some((c) =>
            evaluateWhere(row, c),
          )
        ) {
          return false;
        }
      }
      if (
        clause.processingStatus === 'READY' &&
        row.processingStatus !== 'READY'
      )
        return false;
      const st = clause.startTime as
        | Date
        | { gte?: Date; lte?: Date; gt?: Date; lt?: Date }
        | undefined;
      if (st instanceof Date) {
        if (row.startTime.getTime() !== st.getTime()) return false;
      } else if (st && typeof st === 'object') {
        if (st.gte && row.startTime < st.gte) return false;
        if (st.lte && row.startTime > st.lte) return false;
        if (st.gt && row.startTime <= st.gt) return false;
        if (st.lt && row.startTime >= st.lt) return false;
      }
      const et = clause.endTime as { gte?: Date } | undefined;
      if (et?.gte && row.endTime < et.gte) return false;
      const idFilter = clause.id as { gt?: number; lte?: number } | undefined;
      if (idFilter?.gt != null && row.id <= idFilter.gt) return false;
      if (idFilter?.lte != null && row.id > idFilter.lte) return false;
      return true;
    };
    harness.prisma.activity.findMany.mockImplementation(
      async (query: { where?: Record<string, unknown>; take?: number }) => {
        const matched = allActivities
          .filter((row) =>
            query.where ? evaluateWhere(row, query.where) : true,
          )
          .sort(
            (a, b) =>
              a.startTime.getTime() - b.startTime.getTime() || a.id - b.id,
          );
        return query.take != null ? matched.slice(0, query.take) : matched;
      },
    );
    harness.tx.activity.update.mockImplementation(
      async ({ where }: { where: { id: number } }) => {
        const found = allActivities.find((a) => a.id === where.id);
        if (found) found.processingStatus = 'READY';
        return {};
      },
    );

    let effectiveFrom = new Date(baseMs);
    let afterActivityId: number | undefined;
    let effectiveTo = new Date(baseMs + 24 * 3600_000);
    let pages = 0;
    let totalProcessed = 0;
    let completed = false;
    while (!completed && pages < 5) {
      pages += 1;
      const result = await harness.service.replay({
        userId: 'user-1',
        sourceJobType: 'USER_POST_PROCESS',
        sourceJobId: 'job-overlap-5x',
        effectiveFrom,
        afterActivityId,
        effectiveTo,
        maxActivities: 1,
      });
      totalProcessed += result.processedActivities;
      completed = result.completed;
      if (result.nextCheckpoint) {
        effectiveFrom = new Date(result.nextCheckpoint.nextEffectiveFrom);
        afterActivityId = result.nextCheckpoint.afterActivityId;
        if (result.nextCheckpoint.replayTo) {
          const cpTo = new Date(result.nextCheckpoint.replayTo);
          if (cpTo > effectiveTo) effectiveTo = cpTo;
        }
      }
    }

    expect(completed).toBe(true);
    expect(pages).toBe(2);
    expect(totalProcessed).toBe(7);
    // Page 1 deferred all cross-page ACTIVITY_ENDs; Page 2 published them all legally.
    const finalSources = committedAutoProjections.at(-1)?.sourceActivityIds;
    expect(finalSources).toEqual([100, 101, 102, 103, 104, 105, 106]);
  });

  it('P1-2: converges monotonically for 11 same-millisecond activities (maxActivities=2) without overwriting projections', async () => {
    const sameStartIso = '2026-01-01T00:00:00.000Z';
    const sameEndIso = '2026-01-01T01:00:00.000Z';
    const allActivities = Array.from({ length: 11 }, (_, idx) => ({
      ...replayActivity(200 + idx, sameStartIso, sameEndIso),
      processingStatus: 'ANALYZING',
    }));

    const harness = replayHarness({ activities: allActivities });
    const storedProjections = new Map<
      string,
      { effectiveAt: Date; sourceActivityIds: number[] }
    >();
    const applyBatch = (
      input: {
        replaceFrom: Date;
        replaceTo: Date;
        projections: Array<{
          type: string;
          sport: string;
          effectiveAt: Date;
          originPayload?: { sourceActivityIds?: number[] };
        }>;
      },
      record: boolean,
    ) => {
      if (input.replaceTo < input.replaceFrom) {
        throw new Error('INVALID_TIMELINE_PROJECTION_RANGE');
      }
      for (const item of input.projections) {
        if (
          item.effectiveAt < input.replaceFrom ||
          item.effectiveAt > input.replaceTo
        ) {
          throw new Error('TIMELINE_PROJECTION_OUT_OF_RANGE');
        }
      }
      if (record) {
        for (const [k, existing] of storedProjections.entries()) {
          if (
            existing.effectiveAt >= input.replaceFrom &&
            existing.effectiveAt <= input.replaceTo
          ) {
            storedProjections.delete(k);
          }
        }
        for (const item of input.projections) {
          storedProjections.set(
            `${item.type}:${item.sport}:${item.effectiveAt.toISOString()}`,
            {
              effectiveAt: item.effectiveAt,
              sourceActivityIds: item.originPayload?.sourceActivityIds ?? [],
            },
          );
        }
      }
      return {};
    };
    harness.users.applyTimelineProjectionBatch.mockImplementation(
      async (input: unknown) => applyBatch(input as never, true),
    );
    harness.users.saveTimelineEstimatesBatch.mockImplementation(
      async (input: unknown) => applyBatch(input as never, false),
    );
    harness.observations.calculate.mockImplementation(
      async ({ eligibleActivityIds }: { eligibleActivityIds: number[] }) =>
        eligibleActivityIds.length > 0
          ? [
              {
                metric: 'FTP',
                sport: 'RUN',
                value: 200 + eligibleActivityIds.length,
                evidenceFingerprint: `same-ms-${eligibleActivityIds.sort((a, b) => a - b).join(',')}`,
                sourceActivityIds: [...eligibleActivityIds].sort(
                  (a, b) => a - b,
                ),
              },
            ]
          : [],
    );

    const evaluateWhere = (
      row: (typeof allActivities)[number],
      clause: Record<string, unknown>,
    ): boolean => {
      if (Array.isArray(clause.AND)) {
        return (clause.AND as Record<string, unknown>[]).every((c) =>
          evaluateWhere(row, c),
        );
      }
      if (Array.isArray(clause.OR)) {
        if (
          !(clause.OR as Record<string, unknown>[]).some((c) =>
            evaluateWhere(row, c),
          )
        ) {
          return false;
        }
      }
      if (
        clause.processingStatus === 'READY' &&
        row.processingStatus !== 'READY'
      )
        return false;
      const st = clause.startTime as
        | Date
        | { gte?: Date; lte?: Date; gt?: Date; lt?: Date }
        | undefined;
      if (st instanceof Date) {
        if (row.startTime.getTime() !== st.getTime()) return false;
      } else if (st && typeof st === 'object') {
        if (st.gte && row.startTime < st.gte) return false;
        if (st.lte && row.startTime > st.lte) return false;
        if (st.gt && row.startTime <= st.gt) return false;
        if (st.lt && row.startTime >= st.lt) return false;
      }
      const et = clause.endTime as { gte?: Date } | undefined;
      if (et?.gte && row.endTime < et.gte) return false;
      const idFilter = clause.id as { gt?: number; lte?: number } | undefined;
      if (idFilter?.gt != null && row.id <= idFilter.gt) return false;
      if (idFilter?.lte != null && row.id > idFilter.lte) return false;
      return true;
    };
    harness.prisma.activity.findMany.mockImplementation(
      async (query: { where?: Record<string, unknown>; take?: number }) => {
        const matched = allActivities
          .filter((row) =>
            query.where ? evaluateWhere(row, query.where) : true,
          )
          .sort(
            (a, b) =>
              a.startTime.getTime() - b.startTime.getTime() || a.id - b.id,
          );
        return query.take != null ? matched.slice(0, query.take) : matched;
      },
    );
    harness.tx.activity.update.mockImplementation(
      async ({ where }: { where: { id: number } }) => {
        const found = allActivities.find((a) => a.id === where.id);
        if (found) found.processingStatus = 'READY';
        return {};
      },
    );

    let effectiveFrom = new Date(sameStartIso);
    let afterActivityId: number | undefined;
    const effectiveTo = new Date('2026-01-02T00:00:00.000Z');
    const seenCursors = new Set<string>();
    let pages = 0;
    let totalProcessed = 0;
    let completed = false;

    while (!completed && pages < 5) {
      const cursorKey = `${effectiveFrom.toISOString()}#${afterActivityId ?? 'none'}`;
      expect(seenCursors.has(cursorKey)).toBe(false);
      seenCursors.add(cursorKey);
      pages += 1;

      const result = await harness.service.replay({
        userId: 'user-1',
        sourceJobType: 'USER_POST_PROCESS',
        sourceJobId: 'job-same-ms',
        effectiveFrom,
        afterActivityId,
        effectiveTo,
        maxActivities: 2,
      });
      totalProcessed += result.processedActivities;
      completed = result.completed;
      if (result.nextCheckpoint) {
        expect(result.nextCheckpoint.afterActivityId).toBe(209);
        effectiveFrom = new Date(result.nextCheckpoint.nextEffectiveFrom);
        afterActivityId = result.nextCheckpoint.afterActivityId;
      }
    }

    expect(completed).toBe(true);
    expect(pages).toBe(2);
    expect(totalProcessed).toBe(11);
    // Page 1 skipped projection write (same-ms continuation); Page 2 wrote all 11 intact.
    expect(harness.users.applyTimelineProjectionBatch).toHaveBeenCalledTimes(1);
    const persisted = [...storedProjections.values()];
    expect(persisted).toHaveLength(1);
    expect(persisted[0].effectiveAt).toEqual(new Date(sameEndIso));
    expect(persisted[0].sourceActivityIds).toEqual([
      200, 201, 202, 203, 204, 205, 206, 207, 208, 209, 210,
    ]);
  });

  it('P1-2: preserves expanded replayTo on tailCapReason so fixed effectiveTo jobs never hit inverted window and drop tail activities', async () => {
    const requestedReplayTo = new Date('2026-03-01T10:00:00.000Z');
    // Activity 300 straddles requestedReplayTo (09:30 -> 14:00); 11 tail activities
    // start between 10:10 and 11:50 (all > requestedReplayTo and <= 14:00).
    // With maxActivities=2 (5x=10), page 1 caps in the tail at 10 activities.
    const straddler = {
      ...replayActivity(
        300,
        '2026-03-01T09:30:00.000Z',
        '2026-03-01T14:00:00.000Z',
      ),
      processingStatus: 'READY',
    };
    const tailActivities = Array.from({ length: 11 }, (_, idx) => ({
      ...replayActivity(
        301 + idx,
        new Date(
          Date.parse('2026-03-01T10:10:00.000Z') + idx * 10 * 60_000,
        ).toISOString(),
        new Date(
          Date.parse('2026-03-01T10:40:00.000Z') + idx * 10 * 60_000,
        ).toISOString(),
      ),
      processingStatus: 'READY',
    }));
    const allActivities = [straddler, ...tailActivities];

    const harness = replayHarness({ activities: allActivities });
    const evaluateWhere = (
      row: (typeof allActivities)[number],
      clause: Record<string, unknown>,
    ): boolean => {
      if (Array.isArray(clause.AND)) {
        return (clause.AND as Record<string, unknown>[]).every((c) =>
          evaluateWhere(row, c),
        );
      }
      if (Array.isArray(clause.OR)) {
        if (
          !(clause.OR as Record<string, unknown>[]).some((c) =>
            evaluateWhere(row, c),
          )
        ) {
          return false;
        }
      }
      const st = clause.startTime as
        | Date
        | { gte?: Date; lte?: Date; gt?: Date; lt?: Date }
        | undefined;
      if (st instanceof Date) {
        if (row.startTime.getTime() !== st.getTime()) return false;
      } else if (st && typeof st === 'object') {
        if (st.gte && row.startTime < st.gte) return false;
        if (st.lte && row.startTime > st.lte) return false;
        if (st.gt && row.startTime <= st.gt) return false;
        if (st.lt && row.startTime >= st.lt) return false;
      }
      const et = clause.endTime as { gte?: Date } | undefined;
      if (et?.gte && row.endTime < et.gte) return false;
      const idFilter = clause.id as { gt?: number; lte?: number } | undefined;
      if (idFilter?.gt != null && row.id <= idFilter.gt) return false;
      if (idFilter?.lte != null && row.id > idFilter.lte) return false;
      return true;
    };
    harness.prisma.activity.findMany.mockImplementation(
      async (query: { where?: Record<string, unknown>; take?: number }) => {
        const matched = allActivities
          .filter((row) =>
            query.where ? evaluateWhere(row, query.where) : true,
          )
          .sort(
            (a, b) =>
              a.startTime.getTime() - b.startTime.getTime() || a.id - b.id,
          );
        return query.take != null ? matched.slice(0, query.take) : matched;
      },
    );

    const page1 = await harness.service.replay({
      userId: 'user-1',
      sourceJobType: 'ACTIVITY_RECOMPUTE',
      sourceJobId: 'job-fixed-tail',
      effectiveFrom: new Date('2026-03-01T00:00:00.000Z'),
      effectiveTo: requestedReplayTo,
      maxActivities: 2,
    });

    expect(page1.completed).toBe(false);
    expect(page1.processedActivities).toBe(10);
    expect(page1.nextCheckpoint).toEqual({
      schemaVersion: 1,
      nextEffectiveFrom: tailActivities[9].startTime.toISOString(),
      lastActivityId: tailActivities[8].id,
      replayTo: '2026-03-01T14:00:00.000Z',
    });

    // Page 2 resumes with the persisted expanded replayTo (not the stale 10:00 cap).
    const resumedEffectiveTo = new Date(
      Math.max(
        requestedReplayTo.getTime(),
        Date.parse(page1.nextCheckpoint!.replayTo!),
      ),
    );
    const page2 = await harness.service.replay({
      userId: 'user-1',
      sourceJobType: 'ACTIVITY_RECOMPUTE',
      sourceJobId: 'job-fixed-tail',
      effectiveFrom: new Date(page1.nextCheckpoint!.nextEffectiveFrom),
      afterActivityId: page1.nextCheckpoint!.afterActivityId,
      effectiveTo: resumedEffectiveTo,
      maxActivities: 2,
    });

    expect(page2.completed).toBe(true);
    expect(page2.processedActivities).toBe(2);
  });

  it('P2 X1: aligns EXTERNAL_METRIC and prior ACTIVITY_END context across a T0 < T1 same-millisecond boundary split while keeping committed projections <= T1 - 1ms', async () => {
    const t0Iso = '2026-04-01T08:00:00.000Z';
    const t1Iso = '2026-04-01T09:00:00.000Z';
    const t1Minus1Ms = new Date(Date.parse(t1Iso) - 1);
    // Activity 400 starts at T0 and ends at T1 (straddles T0..T1).
    // Activities 401..405 all start at T1 and end at T1 + 1h.
    // With maxActivities=1 (5x cap = 5), Page 1 takes [400, 401, 402, 403, 404]
    // and splits at T1 (afterActivityId=404); Page 2 takes [405].
    const priorEndingAtT1 = {
      ...replayActivity(400, t0Iso, t1Iso),
      processingStatus: 'ANALYZING',
    };
    const sameMsAtT1 = Array.from({ length: 5 }, (_, idx) => ({
      ...replayActivity(401 + idx, t1Iso, '2026-04-01T10:00:00.000Z'),
      processingStatus: 'ANALYZING',
    }));
    const allActivities = [priorEndingAtT1, ...sameMsAtT1];

    const harness = replayHarness({ activities: allActivities });
    harness.users.listTimelineFitnessMetrics.mockResolvedValue([
      {
        id: 9001,
        userId: 'user-1',
        type: UserFitnessMetricType.FTP,
        sport: SportType.RUN,
        value: 320,
        value2: null,
        recordedAt: new Date(t1Iso),
        source: MetricSource.MANUAL,
        originPayload: null,
      },
    ]);

    // Prior activity 400 produces LTHR=174 when it completes at T1.
    harness.observations.calculate.mockImplementation(
      async ({ eligibleActivityIds }: { eligibleActivityIds: number[] }) => {
        const obs: Array<{
          metric: 'LTHR';
          sport: 'RUN';
          value: number;
          evidenceFingerprint: string;
          sourceActivityIds: number[];
        }> = [];
        if (eligibleActivityIds.includes(400)) {
          obs.push({
            metric: 'LTHR',
            sport: 'RUN',
            value: 174,
            evidenceFingerprint: 'lthr-400',
            sourceActivityIds: [400],
          });
        }
        return obs;
      },
    );

    const seenContextByActivity = new Map<
      number,
      { ftp: number | null; lthr: number | null }
    >();
    harness.contexts.resolve.mockImplementation(
      async ({
        activity,
        projector,
      }: {
        activity: { id: number; startTime: Date; endTime: Date };
        projector: {
          resolve: (q: { metric: string; sport: string; at: Date }) => {
            value: number | null;
          };
        };
      }) => {
        const ftp = projector.resolve({
          metric: 'FTP',
          sport: 'RUN',
          at: activity.startTime,
        }).value;
        const lthr = projector.resolve({
          metric: 'LTHR',
          sport: 'RUN',
          at: activity.startTime,
        }).value;
        seenContextByActivity.set(activity.id, { ftp, lthr });
        return {
          activityId: activity.id,
          activityStart: activity.startTime,
          activityEnd: activity.endTime,
          sport: SportType.RUN,
          metrics: {},
          analysisConfig: { loadSources: ['POWER', 'HR', 'PACE'] },
          calculationFingerprint: `fp-${activity.id}-${ftp}-${lthr}`,
          provenanceFingerprint: `prov-${activity.id}`,
          provenance: {},
          inputDimensionFingerprints: {},
          analysisConfigFingerprint: 'cfg',
        };
      },
    );

    const autoCommitCalls: Array<{
      replaceFrom: Date;
      replaceTo: Date;
      projections: Array<{ effectiveAt: Date; value: number; type: string }>;
    }> = [];
    const strictCheck = (
      input: {
        replaceFrom: Date;
        replaceTo: Date;
        projections: Array<{ effectiveAt: Date; value: number; type: string }>;
      },
      record: boolean,
    ) => {
      expect(input.replaceTo.getTime()).toBeGreaterThanOrEqual(
        input.replaceFrom.getTime(),
      );
      for (const p of input.projections) {
        if (
          p.effectiveAt < input.replaceFrom ||
          p.effectiveAt > input.replaceTo
        ) {
          throw new Error('TIMELINE_PROJECTION_OUT_OF_RANGE');
        }
      }
      if (record) autoCommitCalls.push(input);
      return {};
    };
    harness.users.applyTimelineProjectionBatch.mockImplementation(
      async (input: unknown) => strictCheck(input as never, true),
    );
    harness.users.saveTimelineEstimatesBatch.mockImplementation(
      async (input: unknown) => strictCheck(input as never, false),
    );

    const evaluateWhere = (
      row: (typeof allActivities)[number],
      clause: Record<string, unknown>,
    ): boolean => {
      if (Array.isArray(clause.AND)) {
        return (clause.AND as Record<string, unknown>[]).every((c) =>
          evaluateWhere(row, c),
        );
      }
      if (Array.isArray(clause.OR)) {
        if (
          !(clause.OR as Record<string, unknown>[]).some((c) =>
            evaluateWhere(row, c),
          )
        ) {
          return false;
        }
      }
      if (
        clause.processingStatus === 'READY' &&
        row.processingStatus !== 'READY'
      )
        return false;
      const st = clause.startTime as
        | Date
        | { gte?: Date; lte?: Date; gt?: Date; lt?: Date }
        | undefined;
      if (st instanceof Date) {
        if (row.startTime.getTime() !== st.getTime()) return false;
      } else if (st && typeof st === 'object') {
        if (st.gte && row.startTime < st.gte) return false;
        if (st.lte && row.startTime > st.lte) return false;
        if (st.gt && row.startTime <= st.gt) return false;
        if (st.lt && row.startTime >= st.lt) return false;
      }
      const et = clause.endTime as { gte?: Date } | undefined;
      if (et?.gte && row.endTime < et.gte) return false;
      const idFilter = clause.id as { gt?: number; lte?: number } | undefined;
      if (idFilter?.gt != null && row.id <= idFilter.gt) return false;
      if (idFilter?.lte != null && row.id > idFilter.lte) return false;
      return true;
    };
    harness.prisma.activity.findMany.mockImplementation(
      async (query: { where?: Record<string, unknown>; take?: number }) => {
        const matched = allActivities
          .filter((row) =>
            query.where ? evaluateWhere(row, query.where) : true,
          )
          .sort(
            (a, b) =>
              a.startTime.getTime() - b.startTime.getTime() || a.id - b.id,
          );
        return query.take != null ? matched.slice(0, query.take) : matched;
      },
    );
    harness.tx.activity.update.mockImplementation(
      async ({ where }: { where: { id: number } }) => {
        const found = allActivities.find((a) => a.id === where.id);
        if (found) found.processingStatus = 'READY';
        return {};
      },
    );

    const page1 = await harness.service.replay({
      userId: 'user-1',
      sourceJobType: 'USER_POST_PROCESS',
      sourceJobId: 'job-x1',
      effectiveFrom: new Date(t0Iso),
      effectiveTo: new Date('2026-04-01T12:00:00.000Z'),
      maxActivities: 1,
    });
    expect(page1.completed).toBe(false);
    expect(page1.nextCheckpoint).toEqual({
      schemaVersion: 1,
      nextEffectiveFrom: t1Iso,
      lastActivityId: 404,
      afterActivityId: 404,
    });
    // Page 1 committed strictly <= T1 - 1ms (zero T1 projections leaked).
    expect(autoCommitCalls).toHaveLength(1);
    expect(autoCommitCalls[0].replaceTo).toEqual(t1Minus1Ms);
    expect(autoCommitCalls[0].projections).toEqual([]);

    const page2 = await harness.service.replay({
      userId: 'user-1',
      sourceJobType: 'USER_POST_PROCESS',
      sourceJobId: 'job-x1',
      effectiveFrom: new Date(page1.nextCheckpoint!.nextEffectiveFrom),
      afterActivityId: page1.nextCheckpoint!.afterActivityId,
      effectiveTo: new Date('2026-04-01T12:00:00.000Z'),
      maxActivities: 1,
    });
    expect(page2.completed).toBe(true);
    expect(page2.processedActivities).toBe(1);

    // Every T1 activity across both pages observed the exact same FTP=320 and LTHR=174.
    for (const id of [401, 402, 403, 404, 405]) {
      expect(seenContextByActivity.get(id)).toEqual({ ftp: 320, lthr: 174 });
    }
    // Page 2 legally committed activity 400's LTHR=174 projection at T1.
    expect(autoCommitCalls).toHaveLength(2);
    expect(autoCommitCalls[1].projections).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: UserFitnessMetricType.LTHR,
          value: 174,
          effectiveAt: new Date(t1Iso),
        }),
      ]),
    );
  });

  it('P2 X2: preserves prior ACTIVITY_END (startTime < T && end === T) context across isSameMsContinuation slices with zero duplicate or lost projections', async () => {
    const tIso = '2026-05-01T09:00:00.000Z';
    const priorReadyEndingAtT = {
      ...replayActivity(500, '2026-05-01T08:00:00.000Z', tIso),
      processingStatus: 'READY',
    };
    // 11 activities all starting at T (maxActivities=2 -> 5x cap = 10 -> Page 1 isSameMsContinuation).
    const sameMsAtT = Array.from({ length: 11 }, (_, idx) => ({
      ...replayActivity(501 + idx, tIso, '2026-05-01T10:00:00.000Z'),
      processingStatus: 'ANALYZING',
    }));
    const allActivities = [priorReadyEndingAtT, ...sameMsAtT];

    const harness = replayHarness({ activities: allActivities });
    harness.observations.calculate.mockImplementation(
      async ({ eligibleActivityIds }: { eligibleActivityIds: number[] }) => {
        if (!eligibleActivityIds.includes(500)) return [];
        const hasLater = eligibleActivityIds.some((id) => id >= 501);
        return [
          {
            metric: 'FTP',
            sport: 'RUN',
            value: hasLater ? 265 : 250,
            evidenceFingerprint: hasLater ? 'ftp-all' : 'ftp-500',
            sourceActivityIds: [...eligibleActivityIds].sort((a, b) => a - b),
          },
        ];
      },
    );

    const seenFtpByActivity = new Map<number, number | null>();
    harness.contexts.resolve.mockImplementation(
      async ({
        activity,
        projector,
      }: {
        activity: { id: number; startTime: Date; endTime: Date };
        projector: {
          resolve: (q: { metric: string; sport: string; at: Date }) => {
            value: number | null;
          };
        };
      }) => {
        const ftp = projector.resolve({
          metric: 'FTP',
          sport: 'RUN',
          at: activity.startTime,
        }).value;
        seenFtpByActivity.set(activity.id, ftp);
        return {
          activityId: activity.id,
          activityStart: activity.startTime,
          activityEnd: activity.endTime,
          sport: SportType.RUN,
          metrics: {},
          analysisConfig: { loadSources: ['POWER', 'HR', 'PACE'] },
          calculationFingerprint: `fp-${activity.id}-${ftp}`,
          provenanceFingerprint: `prov-${activity.id}`,
          provenance: {},
          inputDimensionFingerprints: {},
          analysisConfigFingerprint: 'cfg',
        };
      },
    );

    const committedBatches: Array<{
      replaceFrom: Date;
      replaceTo: Date;
      projections: Array<{
        effectiveAt: Date;
        value: number;
        originPayload?: { sourceActivityIds?: number[] };
      }>;
    }> = [];
    const strictCheck = (
      input: {
        replaceFrom: Date;
        replaceTo: Date;
        projections: Array<{
          effectiveAt: Date;
          value: number;
          originPayload?: { sourceActivityIds?: number[] };
        }>;
      },
      record: boolean,
    ) => {
      expect(input.replaceTo.getTime()).toBeGreaterThanOrEqual(
        input.replaceFrom.getTime(),
      );
      for (const p of input.projections) {
        if (
          p.effectiveAt < input.replaceFrom ||
          p.effectiveAt > input.replaceTo
        ) {
          throw new Error('TIMELINE_PROJECTION_OUT_OF_RANGE');
        }
      }
      if (record) committedBatches.push(input);
      return {};
    };
    harness.users.applyTimelineProjectionBatch.mockImplementation(
      async (input: unknown) => strictCheck(input as never, true),
    );
    harness.users.saveTimelineEstimatesBatch.mockImplementation(
      async (input: unknown) => strictCheck(input as never, false),
    );

    const evaluateWhere = (
      row: (typeof allActivities)[number],
      clause: Record<string, unknown>,
    ): boolean => {
      if (Array.isArray(clause.AND)) {
        return (clause.AND as Record<string, unknown>[]).every((c) =>
          evaluateWhere(row, c),
        );
      }
      if (Array.isArray(clause.OR)) {
        if (
          !(clause.OR as Record<string, unknown>[]).some((c) =>
            evaluateWhere(row, c),
          )
        ) {
          return false;
        }
      }
      if (
        clause.processingStatus === 'READY' &&
        row.processingStatus !== 'READY'
      )
        return false;
      const st = clause.startTime as
        | Date
        | { gte?: Date; lte?: Date; gt?: Date; lt?: Date }
        | undefined;
      if (st instanceof Date) {
        if (row.startTime.getTime() !== st.getTime()) return false;
      } else if (st && typeof st === 'object') {
        if (st.gte && row.startTime < st.gte) return false;
        if (st.lte && row.startTime > st.lte) return false;
        if (st.gt && row.startTime <= st.gt) return false;
        if (st.lt && row.startTime >= st.lt) return false;
      }
      const et = clause.endTime as { gte?: Date } | undefined;
      if (et?.gte && row.endTime < et.gte) return false;
      const idFilter = clause.id as { gt?: number; lte?: number } | undefined;
      if (idFilter?.gt != null && row.id <= idFilter.gt) return false;
      if (idFilter?.lte != null && row.id > idFilter.lte) return false;
      return true;
    };
    harness.prisma.activity.findMany.mockImplementation(
      async (query: { where?: Record<string, unknown>; take?: number }) => {
        const matched = allActivities
          .filter((row) =>
            query.where ? evaluateWhere(row, query.where) : true,
          )
          .sort(
            (a, b) =>
              a.startTime.getTime() - b.startTime.getTime() || a.id - b.id,
          );
        return query.take != null ? matched.slice(0, query.take) : matched;
      },
    );
    harness.tx.activity.update.mockImplementation(
      async ({ where }: { where: { id: number } }) => {
        const found = allActivities.find((a) => a.id === where.id);
        if (found) found.processingStatus = 'READY';
        return {};
      },
    );

    const page1 = await harness.service.replay({
      userId: 'user-1',
      sourceJobType: 'USER_POST_PROCESS',
      sourceJobId: 'job-x2',
      effectiveFrom: new Date(tIso),
      effectiveTo: new Date('2026-05-01T12:00:00.000Z'),
      maxActivities: 2,
    });
    expect(page1.completed).toBe(false);
    expect(page1.processedActivities).toBe(10);
    expect(page1.nextCheckpoint).toEqual({
      schemaVersion: 1,
      nextEffectiveFrom: tIso,
      lastActivityId: 510,
      afterActivityId: 510,
    });
    // Page 1 is a same-ms continuation slice so no projection batch write occurred yet.
    expect(committedBatches).toHaveLength(0);

    const page2 = await harness.service.replay({
      userId: 'user-1',
      sourceJobType: 'USER_POST_PROCESS',
      sourceJobId: 'job-x2',
      effectiveFrom: new Date(page1.nextCheckpoint!.nextEffectiveFrom),
      afterActivityId: page1.nextCheckpoint!.afterActivityId,
      effectiveTo: new Date('2026-05-01T12:00:00.000Z'),
      maxActivities: 2,
    });
    expect(page2.completed).toBe(true);
    expect(page2.processedActivities).toBe(1);

    // Every same-ms activity on both Page 1 (501..510) and Page 2 (511) saw FTP=250 from prior activity 500.
    for (let id = 501; id <= 511; id += 1) {
      expect(seenFtpByActivity.get(id)).toBe(250);
    }
    // Final slice committed both the T projection (FTP=250 from 500) and T+1h projection (FTP=265 from all 12) once.
    expect(committedBatches).toHaveLength(1);
    expect(committedBatches[0].projections).toHaveLength(2);
    expect(committedBatches[0].projections[0]).toMatchObject({
      effectiveAt: new Date(tIso),
      value: 250,
    });
    expect(committedBatches[0].projections[1]).toMatchObject({
      effectiveAt: new Date('2026-05-01T10:00:00.000Z'),
      value: 265,
    });
  });
});

describe('short replay transaction conflicts', () => {
  it('retries a rolled-back serialization failure without invoking HEAVY again', async () => {
    const transaction = jest
      .fn<(...args: unknown[]) => Promise<number>>()
      .mockRejectedValueOnce({ code: 'P2034' })
      .mockResolvedValueOnce(42);
    const service = Object.create(ChronologicalActivityReplayService.prototype);
    service.prisma = { $transaction: transaction };
    const work = jest.fn();
    await expect(service.withReplayTransaction(work)).resolves.toBe(42);
    expect(transaction).toHaveBeenCalledTimes(2);
    expect(transaction).toHaveBeenLastCalledWith(
      work,
      expect.objectContaining({ isolationLevel: 'ReadCommitted' }),
    );
  });
  it('does not retry a constraint violation', async () => {
    const error = { code: 'P2002' };
    const transaction = jest
      .fn<(...args: unknown[]) => Promise<number>>()
      .mockRejectedValue(error);
    const service = Object.create(ChronologicalActivityReplayService.prototype);
    service.prisma = { $transaction: transaction };
    await expect(service.withReplayTransaction(jest.fn())).rejects.toBe(error);
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it('passes explicit REPLAY_ACTIVITY_PAGE_SELECT and bounded default take when loading a replay page', async () => {
    const harness = replayHarness();
    await harness.service.replay({
      userId: 'user-1',
      sourceJobType: 'ACTIVITY_RECOMPUTE',
      sourceJobId: 'job-select-check',
      effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
      effectiveTo: new Date('2026-01-02T00:00:00.000Z'),
    });

    const pageQueryCall = harness.prisma.activity.findMany.mock.calls.find(
      (call) => (call[0] as { take?: number })?.take != null,
    );
    expect(pageQueryCall).toBeDefined();
    expect(pageQueryCall?.[0]).toMatchObject({
      select: REPLAY_ACTIVITY_PAGE_SELECT,
      take: DEFAULT_REPLAY_MAX_ACTIVITIES + 1,
    });
    expect(DEFAULT_REPLAY_MAX_ACTIVITIES).toBe(50);
  });
});
