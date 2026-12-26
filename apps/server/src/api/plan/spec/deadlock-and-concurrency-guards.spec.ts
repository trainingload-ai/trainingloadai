import { describe, expect, it, jest } from '@jest/globals';
import { CoachDecisionState } from '@prisma/client';
import { COACH_ENTITY_PROPOSAL_DECISION_TYPES } from '@shared/coach-pending-proposal';
import { AthleteStateRepository } from '@/athlete-state/infrastructure/athlete-state.repository';
import { CoachPendingProposalService } from '@/api/ai/coach-pending-proposal.service';
import { PlanExternalSyncService } from '../application/plan-external-sync.service';
import { PlanCalendarDraftService } from '../application/plan-calendar-draft.service';
import { PlanActivityLinkService } from '../application/plan-activity-link.service';

describe('Deadlock & concurrency guards (Phase A regressions)', () => {
  it('AthleteStateRepository.saveAssessment uses dedicated advisory lock instead of t_user FOR UPDATE', async () => {
    const rawSqlCalls: Array<{ sql: string; args: unknown[] }> = [];
    const tx: any = {
      $queryRaw: jest.fn(async () => [{ user_id: 'u-1' }]),
      $queryRawUnsafe: jest.fn(async (sql: string, ...args: unknown[]) => {
        rawSqlCalls.push({ sql, args });
        return [];
      }),
      $executeRawUnsafe: jest.fn(async (sql: string, ...args: unknown[]) => {
        rawSqlCalls.push({ sql, args });
        return 1;
      }),
      athleteStateAssessment: {
        findFirst: jest.fn(async () => null),
        findUnique: jest.fn(async () => null),
        create: jest.fn(async ({ data }: any) => ({ id: 'asm-1', ...data })),
        findMany: jest.fn(async () => []),
        updateMany: jest.fn(async () => ({ count: 0 })),
      },
      coachAssessmentCase: {
        updateMany: jest.fn(async () => ({ count: 0 })),
      },
    };
    const prisma: any = {
      $transaction: jest.fn(async (fn: any) => fn(tx)),
    };
    const repo = new AthleteStateRepository(prisma);
    await repo.saveAssessment({
      userId: 'u-1',
      evidence: {
        evidenceHash: 'hash-1',
        latestSourceAt: new Date('2026-12-09T00:00:00Z'),
        expiresAt: new Date('2026-12-10T00:00:00Z'),
        snapshot: {
          asOf: '2026-12-09T00:00:00Z',
          timezone: 'UTC',
        },
      } as never,
      result: {
        state: 'NORMAL',
        confidence: 'HIGH',
        decisionReadiness: 'READY',
        dimensions: {},
        hypotheses: [],
        evidenceRequests: [],
        safetyFlags: [],
        limitations: [],
      } as never,
    });

    expect(
      rawSqlCalls.some((call) => /t_user.*FOR\s+UPDATE/i.test(call.sql)),
    ).toBe(false);
    expect(
      rawSqlCalls.some(
        (call) =>
          call.sql.includes('pg_advisory_xact_lock') &&
          call.args.includes('athlete-state-assessment:u-1'),
      ),
    ).toBe(true);
  });

  it('PlanActivityLinkService.unlinkHiddenActivitiesInTransaction locks activities in deterministic ascending order', async () => {
    const lockedActivities: number[] = [];
    const lockedWorkouts: string[] = [];
    const links: any = {
      lockLinkTargets: jest.fn(async (activityId: number) => {
        lockedActivities.push(activityId);
        return true;
      }),
      findMany: jest
        .fn<() => Promise<{ planWorkoutId: string }[]>>()
        .mockResolvedValueOnce([{ planWorkoutId: 'w-b' }])
        .mockResolvedValueOnce([{ planWorkoutId: 'w-a' }])
        .mockResolvedValueOnce([{ planWorkoutId: 'w-c' }])
        .mockResolvedValueOnce([]),
      updateMany: jest.fn(async () => ({ count: 3 })),
    };
    const workouts: any = {
      lockForUpdate: jest.fn(async (wid: string) => {
        lockedWorkouts.push(wid);
      }),
      updateMany: jest.fn(async () => ({ count: 3 })),
    };
    const service = new PlanActivityLinkService({} as never, links, workouts);
    await service.unlinkHiddenActivitiesInTransaction(
      [30, 10, 20, 10],
      {} as never,
    );

    expect(lockedActivities).toEqual([10, 20, 30]);
    expect(lockedWorkouts).toEqual(['w-a', 'w-b', 'w-c']);
  });

  it('CoachPendingProposalService applies memory proposal atomically inside one transaction with preserveProvenance and locks withdraw/discardAll', async () => {
    const lockKeys: string[] = [];
    const upsertedDates: string[] = [];
    const stored = [
      {
        id: 'prop-mem-1',
        branchId: 'b-1',
        contextId: 'c-1',
        state: CoachDecisionState.PROPOSED,
        riskTier: 'LOW',
        decisionType: COACH_ENTITY_PROPOSAL_DECISION_TYPES.memory,
        payload: {
          summary: 'Update memory',
          dedupeKey: 'mem-1',
          payload: {
            kind: 'athlete_memory_update',
            operation: 'UPDATE',
            summary: 'Update memory',
            expectedDocumentVersion: 3,
            beforeMarkdown: 'old',
            afterMarkdown: 'new',
            addedLines: ['new'],
            removedLines: ['old'],
          },
        },
        rationale: null,
        createdAt: new Date('2026-12-09T00:00:00Z'),
        context: { userId: 'u-1' },
      },
      {
        id: 'prop-marker-1',
        branchId: 'b-1',
        contextId: 'c-1',
        state: CoachDecisionState.PROPOSED,
        riskTier: 'LOW',
        decisionType: COACH_ENTITY_PROPOSAL_DECISION_TYPES.dayMarkers,
        payload: {
          summary: 'Mark rest',
          dedupeKey: 'dm-1',
          payload: {
            kind: 'day_marker_update',
            dates: ['2026-12-15', '2026-12-12', '2026-12-14', '2026-12-12'],
            type: 'REST',
            note: null,
          },
        },
        rationale: null,
        createdAt: new Date('2026-12-09T00:01:00Z'),
        context: { userId: 'u-1' },
      },
    ];
    const tx: any = {
      $executeRawUnsafe: jest.fn(async (_sql: string, key: string) => {
        lockKeys.push(key);
        return 1;
      }),
      coachDecision: {
        findFirst: jest.fn(
          async ({ where }: any) =>
            stored.find(
              (r) =>
                r.id === where.id && (!where.state || r.state === where.state),
            ) ?? null,
        ),
        findUnique: jest.fn(
          async ({ where }: any) =>
            stored.find((r) => r.id === where.id) ?? null,
        ),
        findMany: jest.fn(async () => stored),
        updateMany: jest.fn(async ({ where, data }: any) => {
          let count = 0;
          for (const row of stored) {
            if (where.id && typeof where.id === 'string' && row.id !== where.id)
              continue;
            if (where.id?.in && !where.id.in.includes(row.id)) continue;
            if (where.state && row.state !== where.state) continue;
            row.state = data.state;
            count += 1;
          }
          return { count };
        }),
      },
      calendarDayMarker: {
        upsert: jest.fn(async ({ create }: any) => {
          upsertedDates.push(create.date.toISOString().slice(0, 10));
          return create;
        }),
      },
    };
    const prisma: any = {
      ...tx,
      $transaction: jest.fn(async (fn: any) => fn(tx)),
    };
    const memoryDocuments: any = {
      save: jest.fn(async () => ({ version: 4 })),
      notifyChanged: jest.fn(async () => undefined),
    };
    const service = new CoachPendingProposalService(
      prisma,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      memoryDocuments,
    );

    const res = await service.confirmProposals('u-1', [
      'prop-mem-1',
      'prop-marker-1',
    ]);
    expect(res.appliedIds).toEqual(['prop-mem-1', 'prop-marker-1']);
    expect(res.failed).toEqual([]);
    expect(stored[0].state).toBe(CoachDecisionState.SUPERSEDED);
    expect(memoryDocuments.save).not.toHaveBeenCalled();
    expect(memoryDocuments.notifyChanged).not.toHaveBeenCalled();
    expect(upsertedDates).toEqual(['2026-12-12', '2026-12-14', '2026-12-15']);

    lockKeys.length = 0;
    await service.withdrawProposal('u-1', 'prop-mem-1');
    await service.discardAll('u-1', ['prop-mem-1', 'prop-marker-1']);
    expect(lockKeys.filter((k) => k === 'u-1').length).toBeGreaterThanOrEqual(
      2,
    );
  });

  it('PlanCalendarDraftService.current avoids Serializable write transaction when no edits are expired', async () => {
    const draftRow = {
      id: 'draft-1',
      userId: 'u-1',
      planId: 'plan-1',
      current: true,
      revision: 2,
      updatedAt: new Date('2026-12-09T08:00:00Z'),
      data: {
        title: 'Primary',
        stage: 'EDITING',
        edits: [
          {
            kind: 'ADD',
            candidateKey: 'c-1',
            targetDate: '2026-12-12',
            workout: { sportType: 'RUN', name: 'Easy' },
          },
        ],
        workouts: {},
        progress: { completed: 1, total: 1 },
      },
    };
    const prisma: any = {
      planCalendarDraft: {
        findMany: jest.fn(async () => [draftRow]),
      },
      $transaction: jest.fn(async () => {
        throw new Error('Should not open Serializable write tx for clean read');
      }),
    };
    const starts: any = {
      workingDraftTimeContext: jest.fn(async () => ({
        date: '2026-12-09',
        timezone: 'UTC',
      })),
    };
    const storage: any = {
      calendarDateContext: jest.fn(async () => ({
        markers: [],
        competitions: [],
      })),
    };
    const service = new PlanCalendarDraftService(
      prisma,
      storage,
      starts,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const current = await service.current('u-1', 'plan-1');
    expect(current?.id).toBe('draft-1');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('PlanExternalSyncService.createIndependentWorkout attaches remote workouts to the user primary plan', async () => {
    const primaryPlan = {
      id: 'primary-plan-1',
      startDate: new Date('2026-12-01T00:00:00Z'),
      status: 'ACTIVE',
    };
    const createdRow = {
      id: 'w-ext-1',
      userId: 'u-1',
      planId: primaryPlan.id,
      dayOffset: 4,
      sessionIndex: 1,
      updatedAt: new Date('2026-12-09T00:00:00Z'),
      revision: 1,
    };
    const tx: any = {
      $executeRawUnsafe: jest.fn(async () => 1),
      $queryRaw: jest.fn(async () => [{ pg_advisory_xact_lock: '' }]),
    };
    const prisma: any = {
      $transaction: jest.fn(async (work: any) => work(tx)),
    };
    const plans: any = {
      findFirst: jest.fn(async () => primaryPlan),
    };
    const workouts: any = {
      findMany: jest.fn(async () => []),
      create: jest.fn(async () => createdRow),
      findFirst: jest.fn(async () => createdRow),
    };
    const links: any = {
      deleteSteps: jest.fn(async () => undefined),
    };
    const service = new PlanExternalSyncService(
      prisma,
      { buildWorkoutPlanSteps: () => [] } as never,
      { applyForWorkout: async () => undefined } as never,
      plans,
      workouts,
      links,
      {} as never,
      {} as never,
      { assertStored: async () => undefined } as never,
    );

    await service.createIndependentWorkout({
      userId: 'u-1',
      scheduledDate: new Date('2026-12-05T00:00:00Z'),
      sportType: 'RUN',
      blocks: [],
    });

    expect(workouts.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'u-1',
          planId: 'primary-plan-1',
          dayOffset: 4,
          sessionIndex: 1,
        }),
      }),
      tx,
    );
  });
});
