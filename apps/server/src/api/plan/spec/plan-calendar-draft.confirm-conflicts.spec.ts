import {
  ConflictException,
  NotFoundException,
  type ArgumentsHost,
  Logger,
} from '@nestjs/common';
import { CoachDecisionState, CompetitionStatus } from '@prisma/client';
import { PlanCalendarDraftService } from '../application/plan-calendar-draft.service';
import { BusinessException } from '@/filters/business-exception/business.exception';
import { BUSINESS_ERROR_CODE } from '@/filters/business-exception/business-exception.error.codes';
import { HttpExceptionFilter } from '@/filters/http-exception/http-exception.filter';
import { classifyCalendarDraftError } from '@shared/plan-calendar-draft';
import { COACH_ENTITY_PROPOSAL_DECISION_TYPES } from '@shared/coach-pending-proposal';

function createServiceHarness(options: {
  draftRow: {
    id: string;
    userId: string;
    planId: string;
    current: boolean | null;
    revision: number;
    data: Record<string, unknown>;
    updatedAt: Date;
  };
  markers?: Array<{
    id: string;
    date: Date;
    type: string;
    note: string | null;
    updatedAt: Date;
  }>;
  competitions?: Array<{
    id: string;
    title: string;
    startDate: Date;
    endDate: Date | null;
    importance: string;
    version: number;
    status?: CompetitionStatus;
    deletedAt?: Date | null;
  }>;
  pendingDecisions?: Array<{
    id: string;
    decisionType: string;
    state?: CoachDecisionState;
    payload: unknown;
  }>;
  coachingAttempt?: {
    id: string;
    status?: string;
    heartbeatAt?: Date | null;
    startedAt?: Date;
    run?: { status: string } | null;
  } | null;
  confirmCalendarAdjustment?: jest.Mock;
  reviewWorkingCalendarDraft?: jest.Mock;
}) {
  const pendingDecisions = options.pendingDecisions ?? [];
  const allMarkers = options.markers ?? [];
  const allCompetitions = options.competitions ?? [];

  const tx = {
    $executeRaw: jest.fn().mockResolvedValue(1),
    planCalendarDraft: {
      findMany: jest.fn().mockResolvedValue([options.draftRow]),
      findFirst: jest.fn().mockImplementation(async (args?: { where?: { current?: boolean } }) => {
        if (args?.where?.current === true && options.draftRow.current !== true) {
          return null;
        }
        return options.draftRow;
      }),
      findUniqueOrThrow: jest.fn().mockResolvedValue(options.draftRow),
      update: jest.fn().mockImplementation(async ({ data }) => ({
        ...options.draftRow,
        revision: options.draftRow.revision + 1,
        data: data.data ?? options.draftRow.data,
        current: data.current !== undefined ? data.current : options.draftRow.current,
        updatedAt: new Date('2026-12-12T04:00:00.000Z'),
      })),
    },
    planProposalPreview: {
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    coachRunAttempt: {
      findFirst: jest.fn().mockResolvedValue(options.coachingAttempt ?? null),
    },
    coachDecision: {
      findMany: jest.fn().mockImplementation(async ({ where }: any) =>
        pendingDecisions.filter((row) => {
          const state = row.state ?? CoachDecisionState.PROPOSED;
          if (where?.state && state !== where.state) return false;
          if (
            where?.decisionType?.in &&
            !where.decisionType.in.includes(row.decisionType)
          ) {
            return false;
          }
          if (where?.id?.in && !where.id.in.includes(row.id)) return false;
          return true;
        }),
      ),
    },
    calendarDayMarker: {
      findMany: jest.fn().mockImplementation(async ({ where }: any) => {
        const requestedDates = Array.isArray(where?.date?.in)
          ? new Set(
              where.date.in.map((d: Date) => d.toISOString().slice(0, 10)),
            )
          : null;
        return allMarkers.filter((m) =>
          requestedDates
            ? requestedDates.has(m.date.toISOString().slice(0, 10))
            : true,
        );
      }),
    },
    competitionEvent: {
      findMany: jest.fn().mockImplementation(async ({ where }: any) => {
        const requestedIds = Array.isArray(where?.id?.in)
          ? new Set(where.id.in)
          : null;
        return allCompetitions
          .filter((e) => (requestedIds ? requestedIds.has(e.id) : true))
          .map((e) => ({
            ...e,
            status: e.status ?? CompetitionStatus.PLANNED,
            deletedAt: e.deletedAt ?? null,
          }));
      }),
    },
  };

  const prisma = {
    planCalendarDraft: tx.planCalendarDraft,
    $transaction: jest.fn(async (fn: (client: typeof tx) => Promise<unknown>) =>
      fn(tx),
    ),
  };

  const storage = {
    calendarDateContext: jest.fn().mockResolvedValue({
      markers: allMarkers,
      competitions: allCompetitions.filter(
        (e) =>
          (e.deletedAt ?? null) === null &&
          (e.status ?? CompetitionStatus.PLANNED) !==
            CompetitionStatus.CANCELLED,
      ),
    }),
  };

  const starts = {
    workingDraftTimeContext: jest.fn().mockResolvedValue({
      date: '2026-12-12',
      timeZone: 'Asia/Shanghai',
      refreshAt: '2026-12-12T16:00:00.000Z',
    }),
    ...(options.reviewWorkingCalendarDraft
      ? { reviewWorkingCalendarDraft: options.reviewWorkingCalendarDraft }
      : {}),
    confirmCalendarAdjustment:
      options.confirmCalendarAdjustment ??
      jest.fn().mockResolvedValue({
        planId: options.draftRow.planId,
        versionId: 'ver-1',
        readbackVerified: true,
        changedWorkoutCount: 1,
        addedWorkoutCount: 0,
        deletedWorkoutCount: 0,
        skippedWorkoutCount: 0,
      }),
    notifyCalendarDraftConfirmed: jest.fn().mockResolvedValue(undefined),
  };

  const service = new PlanCalendarDraftService(
    prisma as never,
    storage as never,
    starts as never,
    {} as never,
    {} as never,
    {} as never,
  );

  return { service, starts, tx, prisma };
}

function makeReadyDraftRow(overrides?: {
  revision?: number;
  stage?: string;
  review?: Record<string, unknown> | undefined;
}) {
  const revision = overrides?.revision ?? 32;
  return {
    id: 'draft-1',
    userId: 'user-1',
    planId: 'plan-1',
    current: true,
    revision,
    updatedAt: new Date('2026-12-12T03:00:00.000Z'),
    data: {
      title: 'Primary Plan',
      stage: overrides?.stage ?? 'READY',
      progress: { completed: 1, total: 1 },
      edits: [
        {
          kind: 'UPDATE',
          workoutId: 'wk-1',
          expectedRevision: 1,
          targetDate: '2026-12-15',
        },
      ],
      workouts: {
        'wk-1': { id: 'wk-1', scheduledDate: '2026-12-14', revision: 1 },
      },
      ...(overrides && 'review' in overrides
        ? overrides.review
          ? { review: overrides.review }
          : {}
        : {
            review: {
              adjustmentId: 'draft-1',
              versionId: 'ver-1',
              revision,
            },
          }),
    },
  };
}

describe('PlanCalendarDraftService.confirm structured 409 conflict codes', () => {
  it('throws CALENDAR_DRAFT_CHANGED when revision does not match', async () => {
    const { service } = createServiceHarness({
      draftRow: makeReadyDraftRow({ revision: 33 }),
    });

    await expect(
      service.confirm('user-1', 'plan-1', 'draft-1', 32),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'CALENDAR_DRAFT_CHANGED' },
    });
  });

  it('throws CALENDAR_DRAFT_REVIEW_REQUIRED when review is missing or mismatched', async () => {
    const { service } = createServiceHarness({
      draftRow: makeReadyDraftRow({ revision: 32, review: undefined }),
    });

    await expect(
      service.confirm('user-1', 'plan-1', 'draft-1', 32),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'CALENDAR_DRAFT_REVIEW_REQUIRED' },
    });
  });

  it('throws CALENDAR_DATE_CONFLICT_CONFIRMATION_REQUIRED with data.calendarContext preserved through HttpExceptionFilter', async () => {
    const { service } = createServiceHarness({
      draftRow: makeReadyDraftRow({ revision: 32 }),
      markers: [
        {
          id: 'm-1',
          date: new Date('2026-12-15T00:00:00.000Z'),
          type: 'REST',
          note: 'Recovery day',
          updatedAt: new Date('2026-12-12T00:00:00.000Z'),
        },
      ],
    });

    let caught: unknown;
    try {
      await service.confirm('user-1', 'plan-1', 'draft-1', 32);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ConflictException);
    const responseObj = (caught as ConflictException).getResponse() as {
      code?: string;
      calendarContext?: { conflicts?: unknown[]; confirmationToken?: string };
      data?: { calendarContext?: { conflicts?: unknown[]; confirmationToken?: string } };
    };
    expect(responseObj.code).toBe('CALENDAR_DATE_CONFLICT_CONFIRMATION_REQUIRED');
    expect(responseObj.calendarContext?.conflicts).toHaveLength(1);
    expect(responseObj.data?.calendarContext?.confirmationToken).toMatch(
      /^[a-f0-9]{64}$/,
    );

    // Verify HttpExceptionFilter preserves data.calendarContext over HTTP
    const jsonMock = jest.fn();
    const headerMock = jest.fn().mockReturnValue({ json: jsonMock });
    const statusMock = jest.fn().mockReturnValue({ header: headerMock });
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status: statusMock }),
        getRequest: () => ({
          method: 'POST',
          url: '/plans/plan-1/calendar-working-draft/draft-1/confirm',
        }),
      }),
    } as unknown as ArgumentsHost;

    const filter = new HttpExceptionFilter({
      warn: jest.fn(),
      error: jest.fn(),
    } as unknown as Logger);
    filter.catch(caught as ConflictException, host);

    expect(statusMock).toHaveBeenCalledWith(409);
    const body = jsonMock.mock.calls[0][0];
    expect(body.error_code).toBe('CALENDAR_DATE_CONFLICT_CONFIRMATION_REQUIRED');
    expect(body.data?.calendarContext?.conflicts).toEqual([
      { date: '2026-12-15', kind: 'REST', title: 'Recovery day' },
    ]);
    expect(body.data?.calendarContext?.confirmationToken).toMatch(
      /^[a-f0-9]{64}$/,
    );

    // Verify shared classifier reads the exact HTTP payload
    const classified = classifyCalendarDraftError({
      status: 409,
      errorCode: body.error_code,
      data: body.data,
    });
    expect(classified.kind).toBe('date_conflict');
    expect(classified.calendarContext?.confirmationToken).toBe(
      body.data.calendarContext.confirmationToken,
    );
  });

  it('throws CALENDAR_COACH_REVIEW_INCOMPLETE only when coaching attempt is actively running with fresh heartbeat', async () => {
    const { service } = createServiceHarness({
      draftRow: makeReadyDraftRow({
        revision: 32,
        review: {
          adjustmentId: 'draft-1',
          versionId: 'ver-1',
          revision: 32,
          coaching: { runId: 'run-1', attemptId: 'att-1' },
        },
      }),
      coachingAttempt: {
        id: 'att-1',
        status: 'running',
        heartbeatAt: new Date(),
        startedAt: new Date(),
        run: { status: 'running' },
      },
    });

    await expect(
      service.confirm('user-1', 'plan-1', 'draft-1', 32),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'CALENDAR_COACH_REVIEW_INCOMPLETE' },
    });
  });

  it.each([
    { label: 'missing attempt', coachingAttempt: null },
    {
      label: 'failed attempt',
      coachingAttempt: {
        id: 'att-1',
        status: 'failed',
        heartbeatAt: new Date(),
        startedAt: new Date(),
        run: { status: 'failed' },
      },
    },
    {
      label: 'interrupted attempt',
      coachingAttempt: {
        id: 'att-1',
        status: 'interrupted',
        heartbeatAt: new Date(),
        startedAt: new Date(),
        run: { status: 'interrupted' },
      },
    },
    {
      label: 'stale running heartbeat (>90s)',
      coachingAttempt: {
        id: 'att-1',
        status: 'running',
        heartbeatAt: new Date(Date.now() - 120_000),
        startedAt: new Date(Date.now() - 120_000),
        run: { status: 'running' },
      },
    },
  ])(
    'unlocks confirm without permanent deadlock for $label',
    async ({ coachingAttempt }) => {
      const { service } = createServiceHarness({
        draftRow: makeReadyDraftRow({
          revision: 32,
          review: {
            adjustmentId: 'draft-1',
            versionId: 'ver-1',
            revision: 32,
            coaching: { runId: 'run-1', attemptId: 'att-1' },
          },
        }),
        coachingAttempt,
      });

      const applied = await service.confirm('user-1', 'plan-1', 'draft-1', 32);
      expect(applied.stage).toBe('APPLIED');
    },
  );

  it('auto-rebases and confirms cleanly in one call when PLAN_PROPOSAL_CONFLICT is recoverable', async () => {
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    try {
      const reviewWorkingCalendarDraft = jest.fn().mockResolvedValue(undefined);
      const confirmCalendarAdjustment = jest
        .fn()
        .mockRejectedValueOnce(
          new BusinessException({
            code: BUSINESS_ERROR_CODE.PLAN_PROPOSAL_CONFLICT,
            message: 'Stale plan revision on unrelated workout',
          }),
        )
        .mockResolvedValueOnce({
          planId: 'plan-1',
          versionId: 'rebased-ver',
          addedWorkoutCount: 0,
          changedWorkoutCount: 1,
          deletedWorkoutCount: 0,
          skippedWorkoutCount: 0,
          readbackVerified: true,
        });
      const { service } = createServiceHarness({
        draftRow: makeReadyDraftRow({ revision: 32 }),
        reviewWorkingCalendarDraft,
        confirmCalendarAdjustment,
      });

      const applied = await service.confirm('user-1', 'plan-1', 'draft-1', 32);
      expect(applied.stage).toBe('APPLIED');
      expect(reviewWorkingCalendarDraft).toHaveBeenCalledTimes(1);
      expect(confirmCalendarAdjustment).toHaveBeenCalledTimes(2);
    } finally {
      warnSpy.mockRestore();
      logSpy.mockRestore();
    }
  });

  it('transitions draft to NEEDS_ATTENTION with concrete issues when auto-rebase fails', async () => {
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    try {
      const reviewWorkingCalendarDraft = jest.fn().mockRejectedValue(
        new BusinessException({
          code: BUSINESS_ERROR_CODE.PLAN_PROPOSAL_CONFLICT,
          message: 'Target workout revision changed concurrently',
        }),
      );
      const { service, tx } = createServiceHarness({
        draftRow: makeReadyDraftRow({ revision: 32 }),
        reviewWorkingCalendarDraft,
        confirmCalendarAdjustment: jest.fn().mockRejectedValue(
          new BusinessException({
            code: BUSINESS_ERROR_CODE.PLAN_PROPOSAL_CONFLICT,
            message: 'The adjustment comparison changed; refresh before confirming',
          }),
        ),
      });

      await expect(
        service.confirm('user-1', 'plan-1', 'draft-1', 32),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'CALENDAR_PLAN_CHANGED' },
      });

      expect(tx.planCalendarDraft.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            data: expect.objectContaining({
              stage: 'NEEDS_ATTENTION',
              issues: [
                expect.objectContaining({
                  code: 'CALENDAR_PLAN_CHANGED',
                  message: 'Target workout revision changed concurrently',
                }),
              ],
            }),
          }),
        }),
      );
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('self-heals stale empty EDITING drafts during list() and returns changeCount for non-empty drafts', async () => {
    const emptyZombieRow = {
      ...makeReadyDraftRow({ revision: 1, stage: 'EDITING', review: undefined }),
      updatedAt: new Date(Date.now() - 120_000),
      data: {
        title: 'Primary Plan',
        stage: 'EDITING',
        progress: { completed: 0, total: 0 },
        edits: [],
        workouts: {},
      },
    };
    const { service, tx } = createServiceHarness({
      draftRow: emptyZombieRow,
    });

    const listed = await service.list('user-1');
    expect(listed).toEqual([]);
    expect(tx.planCalendarDraft.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          current: null,
          data: expect.objectContaining({ stage: 'DISCARDED' }),
        }),
      }),
    );

    const readyHarness = createServiceHarness({
      draftRow: makeReadyDraftRow({ revision: 32 }),
    });
    const readyList = await readyHarness.service.list('user-1');
    expect(readyList).toEqual([
      expect.objectContaining({
        id: 'draft-1',
        changeCount: 1,
      }),
    ]);
  });

  it('maps PLAN_PROPOSAL_CONFLICT from confirmCalendarAdjustment to CALENDAR_PLAN_CHANGED and logs underlying cause', async () => {
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    try {
      const { service } = createServiceHarness({
        draftRow: makeReadyDraftRow({ revision: 32 }),
        confirmCalendarAdjustment: jest.fn().mockRejectedValue(
          new BusinessException({
            code: BUSINESS_ERROR_CODE.PLAN_PROPOSAL_CONFLICT,
            message: 'The adjustment comparison changed; refresh before confirming',
          }),
        ),
      });

      await expect(
        service.confirm('user-1', 'plan-1', 'draft-1', 32),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'CALENDAR_PLAN_CHANGED' },
      });

      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('planId=plan-1'),
      );
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('draftId=draft-1'),
      );
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('versionId=ver-1'),
      );
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining(
          'The adjustment comparison changed; refresh before confirming',
        ),
      );
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('maps missing PlanProposalPreview NotFoundException to CALENDAR_DRAFT_REVIEW_REQUIRED', async () => {
    const { service } = createServiceHarness({
      draftRow: makeReadyDraftRow({ revision: 32 }),
      confirmCalendarAdjustment: jest
        .fn()
        .mockRejectedValue(new NotFoundException('Calendar adjustment not found')),
    });

    await expect(
      service.confirm('user-1', 'plan-1', 'draft-1', 32),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'CALENDAR_DRAFT_REVIEW_REQUIRED' },
    });
  });

  it('classifyCalendarDraftError never misclassifies unclassified 409 as draft_changed', () => {
    expect(classifyCalendarDraftError({ status: 409 })).toEqual({
      kind: 'other',
    });
    expect(
      classifyCalendarDraftError({ status: 409, errorCode: 'UNKNOWN_409' }),
    ).toEqual({ kind: 'other' });
    expect(
      classifyCalendarDraftError({
        status: 409,
        errorCode: 'CALENDAR_DRAFT_CHANGED',
      }),
    ).toEqual({ kind: 'draft_changed' });
    expect(
      classifyCalendarDraftError({
        status: 409,
        errorCode: 'CALENDAR_DRAFT_REVIEW_REQUIRED',
      }),
    ).toEqual({ kind: 'review_required' });
    expect(
      classifyCalendarDraftError({
        status: 409,
        errorCode: 'CALENDAR_COACH_REVIEW_INCOMPLETE',
      }),
    ).toEqual({ kind: 'coach_review_incomplete' });
    expect(
      classifyCalendarDraftError({
        status: 409,
        errorCode: 'CALENDAR_PLAN_CHANGED',
      }),
    ).toEqual({ kind: 'plan_changed' });
    expect(
      classifyCalendarDraftError({ status: 409, errorCode: '10018' }),
    ).toEqual({ kind: 'plan_changed' });
    expect(
      classifyCalendarDraftError({
        status: 409,
        errorCode: 'CALENDAR_DRAFT_OPERATION_IN_PROGRESS',
      }),
    ).toEqual({ kind: 'operation_in_progress' });
    expect(
      classifyCalendarDraftError({
        status: 409,
        errorCode: 'CALENDAR_CONCURRENT_CONFLICT',
      }),
    ).toEqual({ kind: 'concurrent_conflict' });
  });

  it('maps exhausted P2034 serialization/deadlock retries in confirm() to HTTP 409 CALENDAR_CONCURRENT_CONFLICT instead of HTTP 500', async () => {
    const draftRow = {
      id: 'draft-p2034',
      userId: 'user-1',
      planId: 'plan-1',
      current: true,
      revision: 4,
      updatedAt: new Date('2026-12-12T04:00:00.000Z'),
      data: {
        id: 'draft-p2034',
        planId: 'plan-1',
        title: 'Primary Plan',
        revision: 4,
        stage: 'READY',
        edits: [],
        workouts: {},
        progress: { completed: 1, total: 1 },
        review: {
          adjustmentId: 'adj-p2034',
          versionId: 'ver-p2034',
          revision: 4,
        },
        updatedAt: '2026-12-12T04:00:00.000Z',
      },
    };
    const { service, prisma } = createServiceHarness({ draftRow });
    prisma.$transaction.mockRejectedValue(
      Object.assign(
        new Error(
          'Transaction failed due to a write conflict or a deadlock. Please retry your transaction',
        ),
        { code: 'P2034' },
      ),
    );

    let thrown: unknown;
    try {
      await service.confirm('user-1', 'plan-1', 'draft-p2034', 4);
    } catch (error) {
      thrown = error;
    }

    expect(prisma.$transaction).toHaveBeenCalledTimes(3);
    expect(thrown).toBeInstanceOf(ConflictException);
    expect(thrown).toMatchObject({
      status: 409,
      response: { code: 'CALENDAR_CONCURRENT_CONFLICT' },
    });

    const json = jest.fn();
    const response = {
      header: jest.fn().mockReturnThis(),
      json,
      status: jest.fn().mockReturnThis(),
    };
    const host = {
      switchToHttp: () => ({
        getRequest: () => ({
          method: 'POST',
          url: '/plans/plan-1/calendar-working-draft/draft-p2034/confirm',
        }),
        getResponse: () => response,
      }),
    } as unknown as ArgumentsHost;
    const filterLogger = { warn: jest.fn(), error: jest.fn() };
    new HttpExceptionFilter(filterLogger as unknown as Logger).catch(
      thrown as ConflictException,
      host,
    );

    expect(response.status).toHaveBeenCalledWith(409);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 409,
        error_code: 'CALENDAR_CONCURRENT_CONFLICT',
        errorCode: 'CALENDAR_CONCURRENT_CONFLICT',
      }),
    );
    expect(filterLogger.error).not.toHaveBeenCalled();
  });

  it('R3: does not load unselected pending proposals when pendingProposalIds is undefined or empty', async () => {
    const restMarker = {
      id: 'm-rest',
      date: new Date('2026-12-15T00:00:00.000Z'),
      type: 'REST',
      note: null,
      updatedAt: new Date('2026-12-10T00:00:00.000Z'),
    };
    const clearProposal = {
      id: 'prop-clear-15',
      decisionType: COACH_ENTITY_PROPOSAL_DECISION_TYPES.dayMarkers,
      payload: {
        summary: 'Clear REST on 2026-12-15',
        payload: {
          kind: 'day_marker_update',
          dates: ['2026-12-15'],
          type: null,
          note: null,
          existingMarkers: [
            {
              date: '2026-12-15',
              type: 'REST',
              note: null,
              updatedAt: '2026-12-10T00:00:00.000Z',
            },
          ],
        },
      },
    };

    const { service, starts, tx } = createServiceHarness({
      draftRow: makeReadyDraftRow({ revision: 32 }),
      markers: [restMarker],
      pendingDecisions: [clearProposal],
    });

    await expect(
      service.confirm('user-1', 'plan-1', 'draft-1', 32),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'CALENDAR_DATE_CONFLICT_CONFIRMATION_REQUIRED' },
    });
    expect(tx.coachDecision.findMany).not.toHaveBeenCalled();
    expect(starts.confirmCalendarAdjustment).not.toHaveBeenCalled();

    await expect(
      service.confirm('user-1', 'plan-1', 'draft-1', 32, undefined, []),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'CALENDAR_DATE_CONFLICT_CONFIRMATION_REQUIRED' },
    });
    expect(tx.coachDecision.findMany).not.toHaveBeenCalled();
    expect(starts.confirmCalendarAdjustment).not.toHaveBeenCalled();
  });

  it('R3: blocks move with VERSION_CONFLICT before committing when selected REST clear proposal is stale against INJURED', async () => {
    const { service, starts } = createServiceHarness({
      draftRow: makeReadyDraftRow({ revision: 32 }),
      markers: [
        {
          id: 'm-15',
          date: new Date('2026-12-15T00:00:00.000Z'),
          type: 'INJURED',
          note: 'Left hamstring',
          updatedAt: new Date('2026-12-12T00:00:00.000Z'),
        },
      ],
      pendingDecisions: [
        {
          id: 'prop-clear-15',
          decisionType: COACH_ENTITY_PROPOSAL_DECISION_TYPES.dayMarkers,
          payload: {
            summary: 'Clear REST on 2026-12-15',
            payload: {
              kind: 'day_marker_update',
              dates: ['2026-12-15'],
              type: null,
              note: null,
              existingMarkers: [
                {
                  date: '2026-12-15',
                  type: 'REST',
                  note: null,
                  updatedAt: '2026-12-10T00:00:00.000Z',
                },
              ],
            },
          },
        },
      ],
    });

    await expect(
      service.confirm('user-1', 'plan-1', 'draft-1', 32, undefined, [
        'prop-clear-15',
      ]),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'VERSION_CONFLICT' },
    });
    expect(starts.confirmCalendarAdjustment).not.toHaveBeenCalled();
  });

  it('R3: allows move when selected REST clear proposal snapshot still matches current marker', async () => {
    const { service, starts } = createServiceHarness({
      draftRow: makeReadyDraftRow({ revision: 32 }),
      markers: [
        {
          id: 'm-15',
          date: new Date('2026-12-15T00:00:00.000Z'),
          type: 'REST',
          note: null,
          updatedAt: new Date('2026-12-10T00:00:00.000Z'),
        },
      ],
      pendingDecisions: [
        {
          id: 'prop-clear-15',
          decisionType: COACH_ENTITY_PROPOSAL_DECISION_TYPES.dayMarkers,
          payload: {
            summary: 'Clear REST on 2026-12-15',
            payload: {
              kind: 'day_marker_update',
              dates: ['2026-12-15'],
              type: null,
              note: null,
              existingMarkers: [
                {
                  date: '2026-12-15',
                  type: 'REST',
                  note: null,
                  updatedAt: '2026-12-10T00:00:00.000Z',
                },
              ],
            },
          },
        },
      ],
    });

    const result = await service.confirm(
      'user-1',
      'plan-1',
      'draft-1',
      32,
      undefined,
      ['prop-clear-15'],
    );
    expect(result.stage).toBe('APPLIED');
    expect(starts.confirmCalendarAdjustment).toHaveBeenCalledTimes(1);
  });

  it('R3: blocks move with VERSION_CONFLICT before committing when selected competition CANCEL proposal has stale expectedVersion', async () => {
    const { service, starts } = createServiceHarness({
      draftRow: makeReadyDraftRow({ revision: 32 }),
      competitions: [
        {
          id: 'race-1',
          title: 'City 10K',
          startDate: new Date('2026-12-15T00:00:00.000Z'),
          endDate: new Date('2026-12-15T00:00:00.000Z'),
          importance: 'HIGH',
          version: 3,
          status: CompetitionStatus.PLANNED,
          deletedAt: null,
        },
      ],
      pendingDecisions: [
        {
          id: 'prop-cancel-race',
          decisionType: COACH_ENTITY_PROPOSAL_DECISION_TYPES.competitions,
          payload: {
            summary: 'Cancel City 10K',
            payload: {
              kind: 'competition_event_mutation',
              action: 'CANCEL',
              eventId: 'race-1',
              expectedVersion: 2,
            },
          },
        },
      ],
    });

    await expect(
      service.confirm('user-1', 'plan-1', 'draft-1', 32, undefined, [
        'prop-cancel-race',
      ]),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'VERSION_CONFLICT' },
    });
    expect(starts.confirmCalendarAdjustment).not.toHaveBeenCalled();
  });

  it('R3: counts same-batch RESTORE competition proposal as a calendar conflict and requires matching confirmationToken', async () => {
    const { service, starts } = createServiceHarness({
      draftRow: makeReadyDraftRow({ revision: 32 }),
      competitions: [
        {
          id: 'race-restore-1',
          title: 'Winter Half',
          startDate: new Date('2026-12-15T00:00:00.000Z'),
          endDate: new Date('2026-12-15T00:00:00.000Z'),
          importance: 'HIGH',
          version: 2,
          status: CompetitionStatus.CANCELLED,
          deletedAt: null,
        },
      ],
      pendingDecisions: [
        {
          id: 'prop-restore-race',
          decisionType: COACH_ENTITY_PROPOSAL_DECISION_TYPES.competitions,
          payload: {
            summary: 'Restore Winter Half',
            payload: {
              kind: 'competition_event_mutation',
              action: 'RESTORE',
              eventId: 'race-restore-1',
              expectedVersion: 2,
            },
          },
        },
      ],
    });

    let caught: unknown;
    try {
      await service.confirm('user-1', 'plan-1', 'draft-1', 32, undefined, [
        'prop-restore-race',
      ]);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ConflictException);
    const response = (caught as ConflictException).getResponse() as {
      code?: string;
      calendarContext?: {
        conflicts?: Array<{ date: string; kind: string; title?: string }>;
        confirmationToken?: string;
      };
    };
    expect(response.code).toBe('CALENDAR_DATE_CONFLICT_CONFIRMATION_REQUIRED');
    expect(response.calendarContext?.conflicts).toEqual([
      { date: '2026-12-15', kind: 'COMPETITION', title: 'Winter Half' },
    ]);
    expect(response.calendarContext?.confirmationToken).toMatch(/^[a-f0-9]{64}$/);
    expect(starts.confirmCalendarAdjustment).not.toHaveBeenCalled();

    // Passing the returned token allows confirmation.
    const applied = await service.confirm(
      'user-1',
      'plan-1',
      'draft-1',
      32,
      response.calendarContext!.confirmationToken,
      ['prop-restore-race'],
    );
    expect(applied.stage).toBe('APPLIED');
    expect(starts.confirmCalendarAdjustment).toHaveBeenCalledTimes(1);
  });
});
