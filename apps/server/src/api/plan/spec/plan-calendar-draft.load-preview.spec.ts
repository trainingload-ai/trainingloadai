import { PlanCalendarDraftService } from '../application/plan-calendar-draft.service';
import type { CalendarWorkingEdit } from '@shared/plan-calendar-draft';

type StoredDraftRow = {
  id: string;
  userId: string;
  planId: string;
  current: boolean | null;
  revision: number;
  data: Record<string, unknown>;
  updatedAt: Date;
};

type PublishedWorkoutFixture = {
  id: string;
  planId?: string;
  scheduledDate: Date;
  status: string;
  sportType: string;
  estimatedLoad: number;
  revision: number;
  links: unknown[];
  createdAt?: Date;
  updatedAt?: Date;
  name?: string;
  text?: string;
  structureKind?: string;
  structure?: Record<string, unknown>;
  summary?: Record<string, unknown>;
};

function createStatefulDraftHarness(options?: {
  todayYmd?: string;
  workouts?: PublishedWorkoutFixture[];
  markers?: Array<{
    id: string;
    date: Date;
    type: string;
    note: string | null;
    updatedAt: Date;
  }>;
}) {
  const todayYmd = options?.todayYmd ?? '2026-12-12';
  const publishedWorkouts: PublishedWorkoutFixture[] = options?.workouts
    ? options.workouts.map((w) => ({ ...w }))
    : [
        {
          id: 'wk-existing',
          scheduledDate: new Date('2026-12-15T00:00:00.000Z'),
          status: 'PLANNED',
          sportType: 'RUN',
          estimatedLoad: 55,
          revision: 1,
          links: [],
        },
      ];

  let row: StoredDraftRow = {
    id: 'draft-1',
    userId: 'user-1',
    planId: 'plan-1',
    current: true,
    revision: 1,
    updatedAt: new Date('2026-12-12T00:00:00.000Z'),
    data: {
      title: 'Primary Plan',
      stage: 'EDITING',
      edits: [],
      workouts: {},
      progress: { completed: 0, total: 0 },
    },
  };

  const tx = {
    $executeRaw: jest.fn().mockResolvedValue(1),
    planCalendarDraft: {
      findMany: jest.fn().mockImplementation(async () =>
        row.current ? [structuredClone(row)] : [],
      ),
      findFirst: jest.fn().mockImplementation(async () =>
        row.current ? structuredClone(row) : null,
      ),
      findUniqueOrThrow: jest.fn().mockImplementation(async () => ({
        userId: row.userId,
      })),
      update: jest
        .fn()
        .mockImplementation(
          async ({
            data,
          }: {
            data: {
              revision?: { increment: number };
              data?: Record<string, unknown>;
              current?: boolean | null;
            };
          }) => {
            row = {
              ...row,
              revision: row.revision + (data.revision?.increment ?? 0),
              data: structuredClone(data.data ?? row.data),
              current: data.current !== undefined ? data.current : row.current,
              updatedAt: new Date(row.updatedAt.getTime() + 1000),
            };
            return structuredClone(row);
          },
        ),
    },
    planProposalPreview: {
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    coachRunAttempt: {
      findFirst: jest.fn().mockResolvedValue(null),
    },
  };

  const prisma = {
    planCalendarDraft: tx.planCalendarDraft,
    $transaction: jest.fn(async (fn: (client: typeof tx) => Promise<unknown>, _options?: unknown) =>
      fn(tx),
    ),
  };

  const storage = {
    source: jest.fn().mockImplementation(async () => ({
      id: 'plan-1',
      userId: 'user-1',
      title: 'Primary Plan',
      status: 'ACTIVE',
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      workouts: publishedWorkouts.map((w) => ({
        planId: 'plan-1',
        createdAt: new Date('2026-12-01T00:00:00.000Z'),
        updatedAt: new Date('2026-12-01T00:00:00.000Z'),
        ...w,
      })),
    })),
    calendarDateContext: jest.fn().mockResolvedValue({
      markers: options?.markers ?? [],
      competitions: [],
    }),
  };

  const starts = {
    workingDraftTimeContext: jest.fn().mockResolvedValue({
      date: todayYmd,
      timeZone: 'Asia/Shanghai',
      refreshAt: '2026-12-12T16:00:00.000Z',
    }),
    reviewWorkingCalendarDraft: jest.fn().mockResolvedValue({ ok: true }),
    confirmCalendarAdjustment: jest.fn(),
    notifyCalendarDraftConfirmed: jest.fn(),
  };

  const workoutService = {
    buildPlanBlocksFromWorkoutSteps: jest.fn().mockReturnValue([]),
  };

  const workoutDefinitionService = {
    resolve: jest.fn().mockImplementation((_def, meta: { sportType: string }) => ({
      text: 'work 60m',
      kind: 'ENDURANCE',
      version: 1,
      structure: { blocks: [] },
      summary: { durationSeconds: 3600, sportType: meta.sportType },
    })),
  };

  const workoutPersistence = {
    hydrateSummary: jest
      .fn()
      .mockImplementation((w: PublishedWorkoutFixture) => w.summary ?? { durationSeconds: 3600 }),
  };

  const loadEstimator = {
    estimateForViewerWorkouts: jest
      .fn()
      .mockImplementation(
        async (
          _userId: string,
          targets: Array<{ key: string }>,
        ) => targets.map(() => ({ estimatedLoad: 72 })),
      ),
  };

  const pmcService = {
    getStoredSliceAsOf: jest.fn().mockResolvedValue({
      daily: [
        { date: new Date('2026-12-08T00:00:00.000Z'), dailyValue: 60 },
        { date: new Date('2026-12-10T00:00:00.000Z'), dailyValue: 60 },
      ],
      latest: { CTL: 42, ATL: 46, TSB: -4 },
    }),
  };

  const pmcProjection = {
    get: jest.fn().mockResolvedValue({
      current: { ctl: 42, atl: 46, tsb: -4 },
      todayProjection: { date: todayYmd, ctl: 42.1, atl: 46.5, tsb: -4.4 },
      forecast: [
        { date: '2026-12-13', ctl: 42.4, atl: 48.2, tsb: -5.8 },
        { date: '2026-12-20', ctl: 44.5, atl: 55.1, tsb: -10.6 },
        { date: '2026-12-26', ctl: 45.2, atl: 51.0, tsb: -5.8 },
      ],
    }),
  };

  const users = {
    getPreferredCalendarWeekStart: jest.fn().mockResolvedValue('monday'),
  };

  const service = new PlanCalendarDraftService(
    prisma as never,
    storage as never,
    starts as never,
    workoutService as never,
    workoutDefinitionService as never,
    workoutPersistence as never,
    loadEstimator as never,
    pmcProjection as never,
    pmcService as never,
    users as never,
  );

  return {
    service,
    prisma,
    storage,
    starts,
    loadEstimator,
    pmcService,
    pmcProjection,
    publishedWorkouts,
  };
}

const makeAddEdit = (
  candidateKey: string,
  targetDate: string,
  name: string,
): CalendarWorkingEdit => ({
  kind: 'ADD',
  candidateKey,
  targetDate,
  workout: {
    sportType: 'RUN',
    name,
    definition: {
      kind: 'ENDURANCE',
      version: 1,
      source: 'TEXT',
      text: 'work 60m',
    },
  },
});

const FROZEN_SYSTEM_TIME = new Date('2026-12-14T12:00:00.000Z');

describe('PlanCalendarDraftService loadPreview freshness & explicit skipLoadPreview (DC02)', () => {
  beforeEach(() => {
    jest.useFakeTimers({
      doNotFake: [
        'nextTick',
        'setImmediate',
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
      ],
    });
    jest.setSystemTime(FROZEN_SYSTEM_TIME);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('recomputes loadPreview in review() within 1 second when a new published workout is added in the same week after patch() (DC02)', async () => {
    let now = 1_765_500_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);

    const { service, publishedWorkouts, pmcService, pmcProjection } =
      createStatefulDraftHarness({
        todayYmd: '2026-12-12',
        workouts: [
          {
            id: 'wk-14',
            scheduledDate: new Date('2026-12-14T00:00:00.000Z'),
            status: 'PLANNED',
            sportType: 'RUN',
            estimatedLoad: 90,
            revision: 1,
            links: [],
            name: 'Monday Hard Run',
          },
          {
            id: 'wk-17',
            scheduledDate: new Date('2026-12-17T00:00:00.000Z'),
            status: 'PLANNED',
            sportType: 'RUN',
            estimatedLoad: 90,
            revision: 1,
            links: [],
            name: 'Thursday Hard Run',
          },
        ],
      });

    // 1. Move 2026-12-17 (load 90) -> 2026-12-16; weekly load is 180 and no 3-day streak exists.
    const patched = await service.patch('user-1', 'plan-1', 'draft-1', 1, [
      {
        kind: 'UPDATE',
        workoutId: 'wk-17',
        expectedRevision: 1,
        targetDate: '2026-12-16',
      },
    ]);

    expect(patched.stage).toBe('EDITING');
    expect(patched.loadPreview?.weeklyLoads).toEqual([
      expect.objectContaining({
        weekStart: '2026-12-14',
        weekEnd: '2026-12-20',
        plannedLoad: 180,
        draftTotalLoad: 180,
      }),
    ]);
    expect(
      patched.loadPreview?.loadGuardrailWarnings.some(
        (w) => w.code === 'CONSECUTIVE_HARD_DAYS',
      ),
    ).toBe(false);
    expect(pmcService.getStoredSliceAsOf).toHaveBeenCalledTimes(1);
    expect(pmcProjection.get).toHaveBeenCalledTimes(1);

    // 2. Another request adds a published workout on 2026-12-15 (load 90) in the same week.
    // Draft revision stays unchanged, and review() runs within 1 second (500ms later).
    publishedWorkouts.push({
      id: 'wk-15',
      scheduledDate: new Date('2026-12-15T00:00:00.000Z'),
      status: 'PLANNED',
      sportType: 'RUN',
      estimatedLoad: 90,
      revision: 1,
      links: [],
      name: 'Tuesday Hard Run',
    });
    now += 500;

    const reviewed = await service.review(
      'user-1',
      'plan-1',
      'draft-1',
      patched.revision,
      { runId: 'run-1', attemptId: 'att-1' },
    );

    // 3. review() MUST recompute loadPreview against the latest published schedule.
    expect(pmcService.getStoredSliceAsOf).toHaveBeenCalledTimes(2);
    expect(pmcProjection.get).toHaveBeenCalledTimes(2);
    expect(reviewed.stage).toBe('READY');
    expect(reviewed.loadPreview?.weeklyLoads).toEqual([
      expect.objectContaining({
        weekStart: '2026-12-14',
        weekEnd: '2026-12-20',
        plannedLoad: 270,
        draftTotalLoad: 270,
      }),
    ]);
    expect(reviewed.loadPreview?.loadGuardrailWarnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'CONSECUTIVE_HARD_DAYS',
          date: '2026-12-16',
          consecutiveDays: 3,
        }),
      ]),
    );
  });

  it('supports explicit patch({ skipLoadPreview: true }) and computes the identical loadPreview once inside review()', async () => {
    const markers = [
      {
        id: 'm-1',
        date: new Date('2026-12-16T00:00:00.000Z'),
        type: 'REST',
        note: 'Rest day',
        updatedAt: new Date('2026-12-12T00:00:00.000Z'),
      },
    ];
    const baseline = createStatefulDraftHarness({ markers });
    const baselinePatched = await baseline.service.patch(
      'user-1',
      'plan-1',
      'draft-1',
      1,
      [makeAddEdit('cand-1', '2026-12-16', 'Threshold Run')],
    );
    const baselineReviewed = await baseline.service.review(
      'user-1',
      'plan-1',
      'draft-1',
      baselinePatched.revision,
    );

    const skipped = createStatefulDraftHarness({ markers });
    const patched = await skipped.service.patch(
      'user-1',
      'plan-1',
      'draft-1',
      1,
      [makeAddEdit('cand-1', '2026-12-16', 'Threshold Run')],
      { skipLoadPreview: true },
    );

    expect(patched.loadPreview).toBeUndefined();
    expect(skipped.loadEstimator.estimateForViewerWorkouts).not.toHaveBeenCalled();
    expect(skipped.pmcService.getStoredSliceAsOf).not.toHaveBeenCalled();
    expect(skipped.pmcProjection.get).not.toHaveBeenCalled();

    const reviewed = await skipped.service.review(
      'user-1',
      'plan-1',
      'draft-1',
      patched.revision,
      { runId: 'run-1', attemptId: 'att-1' },
    );

    expect(skipped.loadEstimator.estimateForViewerWorkouts).toHaveBeenCalledTimes(1);
    expect(skipped.pmcService.getStoredSliceAsOf).toHaveBeenCalledTimes(1);
    expect(skipped.pmcProjection.get).toHaveBeenCalledTimes(1);
    expect(reviewed.stage).toBe('READY');
    expect(reviewed.loadPreview).toEqual(baselineReviewed.loadPreview);
    expect(
      (reviewed.afterWorkouts?.['cand-1'] as { estimatedLoad?: number })
        ?.estimatedLoad,
    ).toBe(72);
    expect(reviewed.calendarContext?.conflicts).toEqual([
      { date: '2026-12-16', kind: 'REST', title: 'Rest day' },
    ]);
    expect(reviewed.calendarContext?.confirmationToken).toMatch(/^[a-f0-9]{64}$/);
  });

  it('recomputes loadPreview in review() after undo() mutates the draft', async () => {
    const { service, loadEstimator, pmcProjection } = createStatefulDraftHarness();

    const patched = await service.patch('user-1', 'plan-1', 'draft-1', 1, [
      makeAddEdit('cand-1', '2026-12-16', 'Threshold Run'),
      makeAddEdit('cand-2', '2026-12-18', 'Easy Run'),
    ]);
    expect(patched.loadPreview?.estimatedLoadDelta).toBe(144);
    expect(loadEstimator.estimateForViewerWorkouts).toHaveBeenCalledTimes(1);
    expect(pmcProjection.get).toHaveBeenCalledTimes(1);

    const undone = await service.undo(
      'user-1',
      'plan-1',
      'draft-1',
      patched.revision,
      ['cand-2'],
    );
    const reviewed = await service.review(
      'user-1',
      'plan-1',
      'draft-1',
      undone.revision,
    );

    expect(loadEstimator.estimateForViewerWorkouts).toHaveBeenCalledTimes(2);
    expect(pmcProjection.get).toHaveBeenCalledTimes(2);
    expect(reviewed.loadPreview?.estimatedLoadDelta).toBe(72);
  });

  it('WE03: reports unestimatedWorkoutCount instead of silently treating unknown load as zero', async () => {
    const { service, loadEstimator } = createStatefulDraftHarness();
    loadEstimator.estimateForViewerWorkouts.mockResolvedValueOnce([
      { estimatedLoad: null, estimatedLoadSource: 'NONE' },
    ]);

    const patched = await service.patch('user-1', 'plan-1', 'draft-1', 1, [
      makeAddEdit('cand-unknown', '2026-12-16', 'Unrated Session'),
    ]);

    expect(
      (patched.afterWorkouts?.['cand-unknown'] as { estimatedLoad?: number | null })
        ?.estimatedLoad,
    ).toBeNull();
    expect(patched.loadPreview?.unestimatedWorkoutCount).toBe(1);
    expect(patched.loadPreview?.weeklyLoads[0]?.unestimatedWorkoutCount).toBe(1);
  });

  it('LP01: excludes SKIPPED and DONE workouts uniformly from weekly baseline, delta, and consecutive hard-day warnings', async () => {
    const { service } = createStatefulDraftHarness({
      todayYmd: '2026-12-13',
      workouts: [
        {
          id: 'wk-14',
          scheduledDate: new Date('2026-12-14T00:00:00.000Z'),
          status: 'PLANNED',
          sportType: 'RUN',
          estimatedLoad: 90,
          revision: 1,
          links: [],
        },
        {
          id: 'wk-15-skipped',
          scheduledDate: new Date('2026-12-15T00:00:00.000Z'),
          status: 'SKIPPED',
          sportType: 'RUN',
          estimatedLoad: 90,
          revision: 1,
          links: [],
        },
        {
          id: 'wk-17',
          scheduledDate: new Date('2026-12-17T00:00:00.000Z'),
          status: 'PLANNED',
          sportType: 'RUN',
          estimatedLoad: 90,
          revision: 1,
          links: [],
        },
      ],
    });

    const moveEdit: CalendarWorkingEdit = {
      kind: 'UPDATE',
      workoutId: 'wk-17',
      expectedRevision: 1,
      targetDate: '2026-12-16',
    };
    const patched = await service.patch('user-1', 'plan-1', 'draft-1', 1, [
      moveEdit,
    ]);

    expect(patched.loadPreview?.weeklyLoads[0]).toMatchObject({
      plannedLoad: 180,
      draftTotalLoad: 180,
      deltaLoad: 0,
    });
    expect(
      patched.loadPreview?.loadGuardrailWarnings.filter(
        (w) => w.code === 'CONSECUTIVE_HARD_DAYS',
      ),
    ).toHaveLength(0);
  });

  it('LP02: settles consecutive hard-day streak before an empty gap day even when a later hard day follows', async () => {
    const { service } = createStatefulDraftHarness({
      todayYmd: '2026-12-13',
      workouts: [
        {
          id: 'wk-14',
          scheduledDate: new Date('2026-12-14T00:00:00.000Z'),
          status: 'PLANNED',
          sportType: 'RUN',
          estimatedLoad: 90,
          revision: 1,
          links: [],
        },
        {
          id: 'wk-15',
          scheduledDate: new Date('2026-12-15T00:00:00.000Z'),
          status: 'PLANNED',
          sportType: 'RUN',
          estimatedLoad: 90,
          revision: 1,
          links: [],
        },
        {
          id: 'wk-17',
          scheduledDate: new Date('2026-12-17T00:00:00.000Z'),
          status: 'PLANNED',
          sportType: 'RUN',
          estimatedLoad: 90,
          revision: 1,
          links: [],
        },
        {
          id: 'wk-18',
          scheduledDate: new Date('2026-12-18T00:00:00.000Z'),
          status: 'PLANNED',
          sportType: 'RUN',
          estimatedLoad: 90,
          revision: 1,
          links: [],
        },
      ],
    });

    // Moving wk-17 to Dec 16 creates hard streak Dec 14-16, empty Dec 17, hard Dec 18
    const patched = await service.patch('user-1', 'plan-1', 'draft-1', 1, [
      {
        kind: 'UPDATE',
        workoutId: 'wk-17',
        expectedRevision: 1,
        targetDate: '2026-12-16',
      },
    ]);

    const hardWarnings =
      patched.loadPreview?.loadGuardrailWarnings.filter(
        (w) => w.code === 'CONSECUTIVE_HARD_DAYS',
      ) ?? [];
    expect(hardWarnings).toHaveLength(1);
    expect(hardWarnings[0]).toMatchObject({
      date: '2026-12-16',
      consecutiveDays: 3,
    });
  });

  it('LP03: uses on-demand sourceWorkoutsForDraft instead of full source() during patch and review', async () => {
    const harness = createStatefulDraftHarness({
      todayYmd: '2026-12-13',
      workouts: [
        {
          id: 'wk-1',
          scheduledDate: new Date('2026-12-15T00:00:00.000Z'),
          status: 'PLANNED',
          sportType: 'RUN',
          estimatedLoad: 55,
          revision: 1,
          links: [],
        },
      ],
    });
    const sourceWorkoutsForDraft = jest.fn(async (planId: string, tx: any) =>
      harness.storage.source(planId, tx),
    );
    (harness.storage as any).sourceWorkoutsForDraft = sourceWorkoutsForDraft;

    const patched = await harness.service.patch('user-1', 'plan-1', 'draft-1', 1, [
      {
        kind: 'UPDATE',
        workoutId: 'wk-1',
        expectedRevision: 1,
        targetDate: '2026-12-16',
      },
    ]);
    expect(sourceWorkoutsForDraft).toHaveBeenCalledWith(
      'plan-1',
      expect.anything(),
      expect.objectContaining({ fullWorkoutIds: ['wk-1'] }),
    );

    await harness.service.review(
      'user-1',
      'plan-1',
      'draft-1',
      patched.revision,
    );
    expect(sourceWorkoutsForDraft).toHaveBeenLastCalledWith(
      'plan-1',
      expect.anything(),
      expect.objectContaining({
        window: expect.objectContaining({
          from: expect.any(String),
          to: expect.any(String),
        }),
      }),
    );
  });

  it('runs computeLoadPreview strictly outside Serializable $transaction so single-connection PGlite cannot deadlock', async () => {
    const harness = createStatefulDraftHarness({});
    let inTransaction = false;
    const origTx = harness.prisma.$transaction;
    expect(origTx).toBeDefined();
    harness.prisma.$transaction = jest.fn(
      async (fn: (tx: unknown) => Promise<unknown>, opts?: unknown) => {
        inTransaction = true;
        try {
          return await origTx(fn, opts);
        } finally {
          inTransaction = false;
        }
      },
    ) as typeof harness.prisma.$transaction;
    const assertOutsideTx = (label: string) => {
      if (inTransaction) {
        throw new Error(`${label} was called inside active $transaction`);
      }
    };
    const origSlice = harness.pmcService.getStoredSliceAsOf;
    harness.pmcService.getStoredSliceAsOf = jest.fn(async (args) => {
      assertOutsideTx('pmcService.getStoredSliceAsOf');
      return origSlice(args);
    });
    const origProj = harness.pmcProjection.get;
    harness.pmcProjection.get = jest.fn(async (...args) => {
      assertOutsideTx('pmcProjection.get');
      return origProj(...args);
    });

    const patched = await harness.service.patch('user-1', 'plan-1', 'draft-1', 1, [
      makeAddEdit('cand-pglite-1', '2026-12-16', 'Easy Run'),
    ]);
    const reviewed = await harness.service.review(
      'user-1',
      'plan-1',
      'draft-1',
      patched.revision,
    );
    expect(reviewed.stage).toBe('READY');
    expect(reviewed.loadPreview).toBeDefined();
    expect(harness.pmcService.getStoredSliceAsOf).toHaveBeenCalledTimes(2);
    expect(harness.pmcProjection.get).toHaveBeenCalledTimes(2);
  });

  it('returns the committed READY draft even when post-commit load preview persistence throws', async () => {
    const harness = createStatefulDraftHarness({});
    const patched = await harness.service.patch('user-1', 'plan-1', 'draft-1', 1, [
      makeAddEdit('cand-postcommit-1', '2026-12-16', 'Easy Run'),
    ]);
    // Keep existing planCalendarDraft delegates while forcing post-commit updateMany to fail.
    (
      harness.prisma.planCalendarDraft as unknown as {
        updateMany?: jest.Mock;
      }
    ).updateMany = jest.fn().mockRejectedValueOnce(new Error('write timeout'));

    const reviewed = await harness.service.review(
      'user-1',
      'plan-1',
      'draft-1',
      patched.revision,
    );
    expect(reviewed.stage).toBe('READY');
    expect(reviewed.review?.versionId).toBeDefined();
    expect(reviewed.issues).toBeUndefined();
  });
});
