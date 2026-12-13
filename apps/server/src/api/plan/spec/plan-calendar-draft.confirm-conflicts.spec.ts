import {
  ConflictException,
  NotFoundException,
  type ArgumentsHost,
  Logger,
} from '@nestjs/common';
import { PlanCalendarDraftService } from '../application/plan-calendar-draft.service';
import { BusinessException } from '@/filters/business-exception/business.exception';
import { BUSINESS_ERROR_CODE } from '@/filters/business-exception/business-exception.error.codes';
import { HttpExceptionFilter } from '@/filters/http-exception/http-exception.filter';
import { classifyCalendarDraftError } from '@shared/plan-calendar-draft';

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
  coachingAttempt?: { id: string } | null;
  confirmCalendarAdjustment?: jest.Mock;
}) {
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
      update: jest.fn().mockImplementation(async ({ data }) => ({
        ...options.draftRow,
        revision: options.draftRow.revision + 1,
        data: data.data ?? options.draftRow.data,
        current: data.current !== undefined ? data.current : options.draftRow.current,
        updatedAt: new Date('2026-12-12T04:00:00.000Z'),
      })),
    },
    coachRunAttempt: {
      findFirst: jest.fn().mockResolvedValue(options.coachingAttempt ?? null),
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
      markers: options.markers ?? [],
      competitions: [],
    }),
  };

  const starts = {
    workingDraftTimeContext: jest.fn().mockResolvedValue({
      date: '2026-12-12',
      timeZone: 'Asia/Shanghai',
      refreshAt: '2026-12-12T16:00:00.000Z',
    }),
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

  return { service, starts };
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

  it('throws CALENDAR_COACH_REVIEW_INCOMPLETE when coaching assessment has not completed', async () => {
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
      coachingAttempt: null,
    });

    await expect(
      service.confirm('user-1', 'plan-1', 'draft-1', 32),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'CALENDAR_COACH_REVIEW_INCOMPLETE' },
    });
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
  });
});
