import { PlanCalendarDraftService } from '../application/plan-calendar-draft.service';
import type { CalendarWorkingDraft } from '@shared/plan-calendar-draft';

type DraftRow = {
  id: string;
  userId: string;
  planId: string;
  current: boolean | null;
  revision: number;
  data: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
};

function makeHarness(initialRow: DraftRow | null) {
  let row: DraftRow | null = initialRow
    ? {
        ...initialRow,
        data: JSON.parse(JSON.stringify(initialRow.data)),
      }
    : null;

  const planWorkouts = [
    {
      id: 'w-1',
      planId: 'plan-1',
      revision: 1,
      weekIndex: 3,
      dayIndex: 1,
      dayOffset: 14,
      sessionIndex: 1,
      scheduledDate: new Date('2026-12-15T00:00:00.000Z'),
      name: 'Easy Run',
      notes: 'Easy pace',
      sportType: 'RUN',
      sportDefinitionCode: 'ROAD_RUNNING',
      status: 'PLANNED',
      origin: 'COACH',
      structureKind: 'ENDURANCE',
      dslVersion: 1,
      text: 'work 30m',
      plannedDurationSeconds: 1800,
      estimatedLoad: 35,
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
      updatedAt: new Date('2026-12-01T00:00:00.000Z'),
      links: [],
    },
    {
      id: 'w-2',
      planId: 'plan-1',
      revision: 1,
      weekIndex: 4,
      dayIndex: 1,
      dayOffset: 21,
      sessionIndex: 1,
      scheduledDate: new Date('2026-12-22T00:00:00.000Z'),
      name: 'Tempo Run',
      notes: 'Steady tempo',
      sportType: 'RUN',
      sportDefinitionCode: 'ROAD_RUNNING',
      status: 'PLANNED',
      origin: 'COACH',
      structureKind: 'ENDURANCE',
      dslVersion: 1,
      text: 'work 40m',
      plannedDurationSeconds: 2400,
      estimatedLoad: 50,
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
      updatedAt: new Date('2026-12-01T00:00:00.000Z'),
      links: [],
    },
  ];

  const tx = {
    $executeRaw: jest.fn().mockResolvedValue(1),
    planCalendarDraft: {
      findMany: jest.fn(
        async (args?: { where?: { current?: boolean | null } }) => {
          if (!row) return [];
          if (args?.where?.current === true && row.current !== true) return [];
          if (args?.where?.current === null && row.current !== null) return [];
          return [row];
        },
      ),
      findFirst: jest.fn(async (args?: { where?: { current?: boolean } }) => {
        if (!row) return null;
        if (args?.where?.current === true && row.current !== true) return null;
        return row;
      }),
      findUniqueOrThrow: jest.fn(async () => row!),
      create: jest.fn(
        async ({
          data,
        }: {
          data: {
            userId: string;
            planId: string;
            data: Record<string, unknown>;
          };
        }) => {
          row = {
            id: 'draft-created',
            userId: data.userId,
            planId: data.planId,
            current: true,
            revision: 1,
            data: JSON.parse(JSON.stringify(data.data)),
            createdAt: new Date('2026-12-12T04:00:00.000Z'),
            updatedAt: new Date('2026-12-12T04:00:00.000Z'),
          };
          return row;
        },
      ),
      update: jest.fn(
        async ({
          data,
        }: {
          data: { data?: Record<string, unknown>; current?: boolean | null };
        }) => {
          row = {
            ...row!,
            revision: row!.revision + 1,
            data: JSON.parse(JSON.stringify(data.data ?? row!.data)),
            current: data.current !== undefined ? data.current : row!.current,
            updatedAt: new Date('2026-12-12T04:05:00.000Z'),
          };
          return row;
        },
      ),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    planProposalPreview: {
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    coachRunAttempt: {
      findFirst: jest.fn().mockResolvedValue(null),
    },
    coachDecision: {
      findMany: jest.fn().mockResolvedValue([]),
    },
  };

  const prisma = {
    ...tx,
    $transaction: jest.fn(async (fn: (client: typeof tx) => Promise<unknown>) =>
      fn(tx),
    ),
  };

  const planSource = {
    id: 'plan-1',
    userId: 'user-1',
    title: 'Primary Plan',
    status: 'ACTIVE',
    startDate: new Date('2026-12-01T00:00:00.000Z'),
    periodWeeks: 6,
    generationMetadata: null,
    workouts: planWorkouts,
  };

  const storage = {
    findPlan: jest.fn(async () => planSource),
    source: jest.fn(async () => planSource),
    calendarDateContext: jest.fn(async () => ({
      markers: [],
      competitions: [],
    })),
  };

  const starts = {
    workingDraftTimeContext: jest.fn(async () => ({
      date: '2026-12-12',
      timeZone: 'UTC',
      refreshAt: '2026-12-13T00:00:00.000Z',
    })),
    confirmCalendarAdjustment: jest.fn(async () => ({
      planId: 'plan-1',
      versionId: 'ver-1',
      readbackVerified: true as const,
      addedWorkoutCount: 0,
      changedWorkoutCount: 1,
      deletedWorkoutCount: 0,
    })),
    notifyCalendarDraftConfirmed: jest.fn(async () => undefined),
  };

  const workoutDefinitions = {
    resolve: jest.fn(() => ({
      kind: 'ENDURANCE' as const,
      version: 1 as const,
      text: 'work 30m',
      structure: {
        kind: 'ENDURANCE' as const,
        version: 1 as const,
        blocks: [],
      },
      summary: {
        kind: 'ENDURANCE' as const,
        durationSeconds: 1800,
        stepCount: 1,
        hardSession: false,
      },
      warnings: [],
    })),
  };

  const workoutService = {
    buildPlanBlocksFromWorkoutSteps: jest.fn(() => []),
  };

  const workoutPersistence = {
    hydrateSummary: jest.fn(() => ({ durationSeconds: 1800 })),
  };

  const service = new PlanCalendarDraftService(
    prisma as never,
    storage as never,
    starts as never,
    workoutService as never,
    workoutDefinitions as never,
    workoutPersistence as never,
  );

  return {
    service,
    getRow: () => row,
    starts,
    tx,
  };
}

describe('PlanCalendarDraftService session attribution and appliedAt receipts (P2-1, P2-2)', () => {
  it('writes sourceSessionId in patch() and preserves it on subsequent UI patch() without sessionId', async () => {
    const { service, getRow } = makeHarness(null);

    const created = await service.patch(
      'user-1',
      'plan-1',
      null,
      null,
      [{ kind: 'DELETE', workoutId: 'w-1', expectedRevision: 1 }],
      { skipLoadPreview: true, sessionId: 'sess-coach-1' },
    );
    expect(created.sourceSessionId).toBe('sess-coach-1');
    expect((getRow()!.data as CalendarWorkingDraft).sourceSessionId).toBe(
      'sess-coach-1',
    );

    // Subsequent UI edit omits sessionId -> preserves original sourceSessionId
    const uiEdited = await service.patch(
      'user-1',
      'plan-1',
      created.id,
      created.revision,
      [
        {
          kind: 'UPDATE',
          intent: 'MOVE',
          workoutId: 'w-1',
          expectedRevision: 1,
          targetDate: '2026-12-16',
        },
      ],
      { skipLoadPreview: true },
    );
    expect(uiEdited.sourceSessionId).toBe('sess-coach-1');
  });

  it('writes sourceSessionId in operate() and preserves it when called without sessionId', async () => {
    const { service } = makeHarness(null);

    const operated = await service.operate(
      'user-1',
      'plan-1',
      null,
      null,
      'op-key-1',
      {
        kind: 'POSTPONE',
        selection: { from: '2026-12-14', to: '2026-12-20' },
        days: 1,
      },
      undefined,
      undefined,
      { sessionId: 'sess-operate-1::branch:b1' },
    );
    expect(operated.sourceSessionId).toBe('sess-operate-1::branch:b1');

    // Re-running with another key without sessionId preserves existing sourceSessionId
    const operatedAgain = await service.operate(
      'user-1',
      'plan-1',
      operated.id,
      operated.revision,
      'op-key-2',
      {
        kind: 'POSTPONE',
        selection: { from: '2026-12-21', to: '2026-12-27' },
        days: 1,
      },
    );
    expect(operatedAgain.sourceSessionId).toBe('sess-operate-1::branch:b1');
  });

  it('updates sourceSessionId in undo() when supplied and preserves existing sourceSessionId when omitted', async () => {
    const { service } = makeHarness({
      id: 'draft-undo',
      userId: 'user-1',
      planId: 'plan-1',
      current: true,
      revision: 2,
      createdAt: new Date('2026-12-12T04:00:00.000Z'),
      updatedAt: new Date('2026-12-12T04:00:00.000Z'),
      data: {
        title: 'Primary Plan',
        stage: 'READY',
        sourceSessionId: 'sess-initial',
        edits: [
          { kind: 'DELETE', workoutId: 'w-1', expectedRevision: 1 },
          { kind: 'DELETE', workoutId: 'w-2', expectedRevision: 1 },
        ],
        workouts: {},
        progress: { completed: 2, total: 2 },
        createdAt: '2026-12-12T04:00:00.000Z',
        lastUserEditAt: '2026-12-12T04:00:00.000Z',
      },
    });

    // UI undo without sessionId preserves sess-initial
    const afterUiUndo = await service.undo(
      'user-1',
      'plan-1',
      'draft-undo',
      2,
      ['w-1'],
    );
    expect(afterUiUndo.sourceSessionId).toBe('sess-initial');
    expect(afterUiUndo.stage).toBe('EDITING');

    // Coach undo with explicit sessionId updates sourceSessionId
    const afterCoachUndo = await service.undo(
      'user-1',
      'plan-1',
      'draft-undo',
      afterUiUndo.revision,
      ['w-2'],
      { sessionId: 'sess-coach-override' },
    );
    expect(afterCoachUndo.sourceSessionId).toBe('sess-coach-override');
    expect(afterCoachUndo.stage).toBe('DISCARDED');
  });

  it('sets appliedAt on confirm() and preserves the first appliedAt on idempotent retry', async () => {
    const { service, starts } = makeHarness({
      id: 'draft-confirm',
      userId: 'user-1',
      planId: 'plan-1',
      current: true,
      revision: 3,
      createdAt: new Date('2026-12-12T04:00:00.000Z'),
      updatedAt: new Date('2026-12-12T04:00:00.000Z'),
      data: {
        title: 'Primary Plan',
        stage: 'READY',
        sourceSessionId: 'sess-confirm',
        edits: [{ kind: 'DELETE', workoutId: 'w-1', expectedRevision: 1 }],
        workouts: {},
        progress: { completed: 1, total: 1 },
        review: {
          adjustmentId: 'adj-1',
          versionId: 'ver-1',
          revision: 3,
        },
        createdAt: '2026-12-12T04:00:00.000Z',
        lastUserEditAt: '2026-12-12T04:00:00.000Z',
      },
    });

    const firstConfirm = await service.confirm(
      'user-1',
      'plan-1',
      'draft-confirm',
      3,
    );
    expect(firstConfirm.stage).toBe('APPLIED');
    expect(typeof firstConfirm.appliedAt).toBe('string');
    const firstAppliedAt = firstConfirm.appliedAt!;
    expect(Number.isFinite(Date.parse(firstAppliedAt))).toBe(true);
    expect(starts.confirmCalendarAdjustment).toHaveBeenCalledTimes(1);

    // Wait a tick and retry confirm idempotently -> must not overwrite appliedAt
    await new Promise((resolve) => setTimeout(resolve, 10));
    const retryConfirm = await service.confirm(
      'user-1',
      'plan-1',
      'draft-confirm',
      3,
    );
    expect(retryConfirm.stage).toBe('APPLIED');
    expect(retryConfirm.appliedAt).toBe(firstAppliedAt);
    expect(starts.confirmCalendarAdjustment).toHaveBeenCalledTimes(1);
  });
});
