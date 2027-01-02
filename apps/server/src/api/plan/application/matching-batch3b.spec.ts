import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@thallesp/nestjs-better-auth', () => ({
  AuthGuard: class {},
  AllowAnonymous: () => () => undefined,
  Session: () => () => undefined,
}));
jest.mock('@/oauth/oauth-hybrid-auth.guard', () => ({
  OAuthHybridAuthGuard: class {},
}));

import { ConflictException } from '@nestjs/common';
import {
  PlanWorkoutActivityLinkRole,
  PlanWorkoutActivityLinkSource,
  SportType,
} from '@prisma/client';
import dayjs = require('dayjs');
import { PlanWriteSupport } from './plan-write.support';
import { PlanLinkMatcherService } from './plan-link-matcher.service';
import { PlanExecutionContextService } from './plan-execution-context.service';
import { matchWorkoutDay } from './workout-day-matching';
import { PlanWorkoutsChangedEvent } from '../events/plan.events';
import { ActivityController } from '@/api/activity/activity.controller';
import { ActivityQueryService } from '@/api/activity/activity-query.service';
import { UserPostProcessWorkerService } from '@/importing/user-post-process.worker';
import { AiPlanExecutionAdviceService } from '@/api/ai/ai-plan-execution-advice.service';
import {
  buildPlanSnapshotFromRow,
  getPlanAnchorDayIndex,
  normalizePlanDate,
} from '@/api/ai/core/tools/plan-snapshot.shared';
import { activityPlanLinkMutationTool } from '@/api/ai/core/tools/mutationActivityPlanLink.tool';
import { CoachPendingProposalService } from '@/api/ai/coach-pending-proposal.service';
import { PlanQueryService } from './plan-query.service';

describe('Codex Batch 3B — Matching & Execution Statistics (MA02–MA13)', () => {
  describe('MA02: optimistic concurrency and MOVED rejection on direct link', () => {
    function createWriteSupport(args: {
      workout: Record<string, unknown>;
      activityLinks?: Array<Record<string, unknown>>;
      workoutLinks?: Array<Record<string, unknown>>;
    }) {
      const links = {
        lockLinkTargets: jest.fn(async () => true),
        findMany: jest.fn(async (query: { where?: Record<string, unknown> }) => {
          if (query?.where && 'activityId' in query.where) {
            return args.activityLinks ?? [];
          }
          return args.workoutLinks ?? [];
        }),
        updateMany: jest.fn(async () => ({ count: 1 })),
        create: jest.fn(async () => ({
          planWorkout: {
            id: args.workout.id,
            planId: args.workout.planId ?? null,
            name: args.workout.name ?? 'Easy Run',
            sportType: args.workout.sportType ?? SportType.RUN,
          },
        })),
        putMatchState: jest.fn(async () => undefined),
        suppressMatching: jest.fn(async () => undefined),
      };
      const workouts = {
        findUnique: jest.fn(async () => args.workout),
      };
      const activityRead = {
        activity: jest.fn(() => ({
          findFirst: jest.fn(async () => ({
            id: 10,
            startTime: new Date('2026-12-13T08:00:00.000Z'),
            sportType: SportType.RUN,
            timezone: 'Asia/Shanghai',
          })),
        })),
      };
      const tx = {
        $executeRaw: jest.fn(async () => 1),
        planWorkout: {
          updateMany: jest.fn(async () => ({ count: 1 })),
        },
      };
      const prisma = {
        $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) =>
          fn(tx),
        ),
      };
      const support = new PlanWriteSupport(
        prisma as never,
        {} as never,
        { getPreferredTimezone: jest.fn(async () => 'Asia/Shanghai') } as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        { appendEvent: jest.fn(async () => undefined) } as never,
        {} as never,
        {} as never,
        {} as never,
        workouts as never,
        links as never,
        activityRead as never,
        {} as never,
        {} as never,
        {} as never,
        { emitAsync: jest.fn(async () => undefined) } as never,
      );
      return { support, links };
    }

    it('rejects linking an activity to a MOVED workout placeholder', async () => {
      const { support, links } = createWriteSupport({
        workout: {
          id: 'wk-moved',
          userId: 'u-1',
          planId: 'p-1',
          status: 'MOVED',
          revision: 3,
          scheduledDate: new Date('2026-12-13T00:00:00.000Z'),
          sportType: SportType.RUN,
          plan: { status: 'ACTIVE' },
        },
      });
      await expect(
        support.replaceActivityPlanLinkByHash('u-1', 'act-1', {
          workoutId: 'wk-moved',
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(links.create).not.toHaveBeenCalled();
    });

    it('rejects stale confirmation when workout date, revision, or target occupancy changed', async () => {
      const { support, links } = createWriteSupport({
        workout: {
          id: 'wk-b',
          userId: 'u-1',
          planId: 'p-1',
          status: 'PLANNED',
          revision: 2,
          scheduledDate: new Date('2026-12-14T00:00:00.000Z'),
          sportType: SportType.RUN,
          plan: { status: 'ACTIVE' },
        },
      });
      await expect(
        support.replaceActivityPlanLinkByHash('u-1', 'act-1', {
          workoutId: 'wk-b',
          expectedScheduledDate: '2026-12-13',
        }),
      ).rejects.toBeInstanceOf(ConflictException);

      const { support: occupiedSupport, links: occupiedLinks } =
        createWriteSupport({
          workout: {
            id: 'wk-b',
            userId: 'u-1',
            planId: 'p-1',
            status: 'DONE',
            revision: 2,
            scheduledDate: new Date('2026-12-13T00:00:00.000Z'),
            sportType: SportType.RUN,
            plan: { status: 'ACTIVE' },
          },
          workoutLinks: [
            {
              id: 'lnk-other',
              activityId: 20,
              planWorkoutId: 'wk-b',
              autoMarkedWorkoutDone: true,
              source: PlanWorkoutActivityLinkSource.MANUAL,
              activity: { hashId: 'act-2' },
            },
          ],
        });
      await expect(
        occupiedSupport.replaceActivityPlanLinkByHash('u-1', 'act-1', {
          workoutId: 'wk-b',
          expectedTargetActivityHashId: null,
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(occupiedLinks.suppressMatching).not.toHaveBeenCalled();
      expect(links.create).not.toHaveBeenCalled();
    });
  });

  describe('MA03: activity candidate query aligns with activity-local calendar day across timezones', () => {
    it('widens UTC query bounds and filters strictly by activity-local day (Shanghai & Los Angeles)', async () => {
      const capturedFilters: Array<Record<string, unknown>> = [];
      const activityQueryMock = {
        getActivities: jest.fn(async (_u, filters) => {
          capturedFilters.push(filters as Record<string, unknown>);
          return { activities: [], total: 0, externalActivityMirrors: [] };
        }),
      };
      const controller = new ActivityController(
        {} as never,
        activityQueryMock as never,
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
        {} as never,
        {} as never,
      );

      await controller.getActivities(
        'u-1',
        null,
        '1',
        '20',
        'RUN',
        '2026-12-13',
        '2026-12-13',
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        'startTime',
        'desc',
        'Asia/Shanghai',
      );
      expect(capturedFilters[0].calendarStartDate).toBe('2026-12-13');
      expect(capturedFilters[0].calendarEndDate).toBe('2026-12-13');
      expect((capturedFilters[0].startDate as Date).toISOString()).toBe(
        '2026-12-12T00:00:00.000Z',
      );

      // Verify ActivityQueryService filters by activity-local day using activity timezone
      const rows = [
        // Shanghai 2026-12-13 06:00 -> UTC 2026-12-12 22:00 (must match Dec 13)
        {
          id: 1,
          hashId: 'h1',
          startTime: new Date('2026-12-12T22:00:00.000Z'),
          timezone: 'Asia/Shanghai',
          sportType: SportType.RUN,
          planWorkoutLinks: [],
          activitySources: [],
        },
        // Shanghai 2026-12-14 06:00 -> UTC 2026-12-13 22:00 (must NOT match Dec 13)
        {
          id: 2,
          hashId: 'h2',
          startTime: new Date('2026-12-13T22:00:00.000Z'),
          timezone: 'Asia/Shanghai',
          sportType: SportType.RUN,
          planWorkoutLinks: [],
          activitySources: [],
        },
        // Los Angeles 2026-12-13 19:00 -> UTC 2026-12-14 03:00 (must match Dec 13 when recorded in LA)
        {
          id: 3,
          hashId: 'h3',
          startTime: new Date('2026-12-14T03:00:00.000Z'),
          timezone: 'America/Los_Angeles',
          sportType: SportType.RUN,
          planWorkoutLinks: [],
          activitySources: [],
        },
      ];
      const prisma = {
        activity: {
          findMany: jest.fn(async () => rows),
          count: jest.fn(async () => rows.length),
        },
      };
      const querySvc = new ActivityQueryService(
        prisma as never,
        {
          bodyMetrics: () => ({
            findFirst: jest.fn(async () => ({ value: 'Asia/Shanghai' })),
          }),
        } as never,
        { t: (k: string) => k } as never,
        {
          findActiveDateRange: jest.fn(async () => null),
          findLinkCandidatesForDates: jest.fn(async () => []),
        } as never,
        {
          batchGetActualLoad: jest.fn(async () => new Map()),
        } as never,
        {
          batchGetThumbUrls: jest.fn(async () => new Map()),
          getSucceededThumbUrlVariantMap: jest.fn(async () => new Map()),
        } as never,
        { ensureThumbsBestEffort: jest.fn(async () => undefined) } as never,
        {} as never,
        { listForUser: jest.fn(async () => []) } as never,
        {} as never,
      );
      const res = await querySvc.getActivities(
        'u-1',
        {
          startDate: new Date('2026-12-12T00:00:00.000Z'),
          endDate: new Date('2026-12-14T23:59:59.999Z'),
          calendarTimeZone: 'Asia/Shanghai',
          calendarStartDate: '2026-12-13',
          calendarEndDate: '2026-12-13',
        },
        {},
        1,
        20,
        { readOnly: true },
      );
      expect(res.activities.map((a) => a.hashId)).toEqual(['h1', 'h3']);
      expect(res.total).toBe(2);
    });
  });

  describe('MA05: terminally failed post-processing retracts inferred links & excludes failed activities', () => {
    it('retracts AUTO_MATCH links on dead batch and emits scoped day reconciliation while preserving MANUAL/AUTO links', async () => {
      const unlinkedLinkIds: string[] = [];
      const revertedWorkoutIds: string[] = [];
      const emittedEvents: unknown[] = [];

      const tx = {
        $executeRaw: jest.fn(async () => 1),
        activity: {
          findMany: jest.fn(async () => [
            {
              id: 501,
              startTime: new Date('2026-12-13T08:00:00.000Z'),
              timezone: 'Asia/Shanghai',
            },
          ]),
          updateMany: jest.fn(async () => ({ count: 1 })),
        },
        planWorkoutActivityLink: {
          findMany: jest.fn(async () => [
            {
              id: 'lnk-inferred',
              planWorkoutId: 'wk-1',
              autoMarkedWorkoutDone: true,
            },
          ]),
          updateMany: jest.fn(
            async (args: { where: { id: { in: string[] } } }) => {
              unlinkedLinkIds.push(...args.where.id.in);
              return { count: args.where.id.in.length };
            },
          ),
          findFirst: jest.fn(async () => null),
        },
        planWorkout: {
          updateMany: jest.fn(async (args: { where: { id: string } }) => {
            revertedWorkoutIds.push(args.where.id);
            return { count: 1 };
          }),
        },
        activityWorkoutMatchState: {
          updateMany: jest.fn(async () => ({ count: 1 })),
        },
      };
      const prisma = {
        $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) =>
          fn(tx),
        ),
      };
      const importJobs = {
        lockBatch: jest.fn(async () => undefined),
        postProcessJobs: jest.fn(() => ({
          findFirst: jest.fn(async () => ({ attempts: 5 })),
          updateMany: jest.fn(async () => ({ count: 1 })),
        })),
        batchJobs: jest.fn(() => ({
          findUnique: jest.fn(async () => ({
            successCount: 0,
            createdAt: new Date('2026-12-13T08:00:00.000Z'),
            completedAt: null,
            totalCount: 1,
            failedCount: 1,
            skippedCount: 0,
            sourceKind: 'FILE',
            status: 'FAILED',
          })),
          update: jest.fn(async () => undefined),
        })),
      };
      const worker = new UserPostProcessWorkerService(
        prisma as never,
        { get: () => 6 } as never,
        {} as never,
        {
          emitAsync: jest.fn(async (_name, payload) => {
            emittedEvents.push(payload);
          }),
        } as never,
        {
          emit: jest.fn(async () => undefined),
          ensureImportBatchFailureNotification: jest.fn(async () => undefined),
          create: jest.fn(async () => undefined),
        } as never,
        {} as never,
        { t: (k: string) => k } as never,
        {
          getPreferredLocale: jest.fn(async () => 'zh'),
          getPreferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
        } as never,
        importJobs as never,
        {} as never,
      );

      // Call private failClaimedJob to test dead batch terminal handling
      const ok = await (
        worker as unknown as {
          failClaimedJob: (
            j: { id: string; batchJobId: string; userId: string },
            m: string,
          ) => Promise<boolean>;
        }
      ).failClaimedJob(
        { id: 'pp-1', batchJobId: 'batch-1', userId: 'u-1' },
        'analysis failed',
      );
      expect(ok).toBe(true);
      expect(unlinkedLinkIds).toEqual(['lnk-inferred']);
      expect(revertedWorkoutIds).toEqual(['wk-1']);
      expect(emittedEvents).toHaveLength(1);
      const evt = emittedEvents[0] as PlanWorkoutsChangedEvent;
      expect(evt.reason).toBe('post_process_failed');
      expect(evt.workoutIds).toEqual(['wk-1']);
      expect(evt.affectedDays).toEqual(['2026-12-13']);
    });

    it('excludes FAILED + readyAt=null activities in PlanLinkMatcherService.tryAutoLinkForActivity', async () => {
      const capturedWheres: unknown[] = [];
      const matcher = new PlanLinkMatcherService(
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {
          findFirst: jest.fn(async (arg: { where: unknown }) => {
            capturedWheres.push(arg.where);
            return null;
          }),
        } as never,
        {} as never,
      );
      await matcher.tryAutoLinkForActivity(999);
      expect(capturedWheres[0]).toMatchObject({
        id: 999,
        OR: [
          { processingStatus: 'READY' },
          { processingStatus: 'ANALYZING' },
          {
            status: 'FINISHED',
            NOT: {
              processingStatus: { in: ['FAILED', 'PARTIAL_FAILED'] },
              readyAt: null,
            },
          },
        ],
      });
    });
  });

  describe('MA07: conflicting updated exercise details retract earlier inferred link', () => {
    it('retracts retained AUTO_MATCH when strength exercises become completely disjoint', () => {
      const decision = matchWorkoutDay(
        [
          {
            id: 1,
            linkedWorkoutId: 'wk-squat',
            sportType: 'STRENGTH',
            durationSeconds: 3600,
            distanceMeters: null,
            strengthExercises: [{ exerciseCode: 'BENCH_PRESS', name: 'Bench' }],
          },
        ],
        [
          {
            id: 'wk-squat',
            sportType: 'STRENGTH',
            durationSeconds: 3600,
            distanceMeters: null,
            strengthExercises: [{ exerciseCode: 'BACK_SQUAT', name: 'Squat' }],
          },
        ],
      );
      expect(decision.matches).toEqual([]);
      expect(decision.reviews).toEqual([
        {
          activityId: 1,
          reason: 'INSUFFICIENT_EVIDENCE',
          candidateWorkoutIds: ['wk-squat'],
        },
      ]);
    });
  });

  describe('MA08: scoped unlink/rebind notification never triggers full-user 1000-row scan', () => {
    it('ignores unscoped events and only reconciles affected days for scoped workoutIds/affectedDays', async () => {
      const workoutsFindMany = jest.fn(async () => [
        { scheduledDate: new Date('2026-12-13T00:00:00.000Z') },
      ]);
      const matchStatesFind = jest.fn(async () => []);
      const matcher = new PlanLinkMatcherService(
        {} as never,
        { getPreferredTimezone: jest.fn(async () => 'Asia/Shanghai') } as never,
        {} as never,
        { findMany: workoutsFindMany } as never,
        { findMatchStates: matchStatesFind } as never,
        {} as never,
        {} as never,
      );
      const requestedDays: string[] = [];
      jest
        .spyOn(
          matcher as unknown as {
            requestDay: (u: string, d: string) => Promise<void>;
          },
          'requestDay',
        )
        .mockImplementation(async (_u, d) => {
          requestedDays.push(d);
        });

      // Unscoped activity_unlink must be a no-op (no full-user scan)
      await matcher.onWorkoutsChanged(
        new PlanWorkoutsChangedEvent('u-1', 'activity_unlink'),
      );
      expect(workoutsFindMany).not.toHaveBeenCalled();
      expect(matchStatesFind).not.toHaveBeenCalled();
      expect(requestedDays).toEqual([]);

      // Scoped unlink reconciles only the exact affected day
      await matcher.onWorkoutsChanged(
        new PlanWorkoutsChangedEvent(
          'u-1',
          'activity_unlink',
          ['wk-1001'],
          'plan-1',
          undefined,
          ['2026-12-13'],
        ),
      );
      expect(workoutsFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: 'u-1', id: { in: ['wk-1001'] } },
        }),
      );
      expect(requestedDays).toEqual(['2026-12-13']);
    });
  });

  describe('MA09 & MA10: PlanExecutionContext excludes MOVED placeholders, preserves PARTIAL, and drops weekGenerations NOT_GENERATED bug', () => {
    function createExecutionService() {
      return new PlanExecutionContextService(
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
    }

    it('excludes MOVED placeholders from today/week/month totals and missed sessions, and marks partial multi-session days PARTIAL', () => {
      const service = createExecutionService();
      const ctx = (
        service as unknown as {
          assembleContext: (arg: Record<string, unknown>) => Record<string, unknown>;
        }
      ).assembleContext({
        args: { userId: 'u-1', surface: 'TODAY' },
        resolved: {
          planId: 'p-1',
          planWorkoutId: null,
          activityId: null,
          anchorActivity: null,
        },
        timezone: 'Asia/Shanghai',
        calendarWeekStart: 'monday',
        anchorDate: '2026-12-10',
        rows: {
          plan: {
            id: 'p-1',
            title: 'Primary Plan',
            goal: null,
            status: 'ACTIVE',
            startDate: new Date('2026-12-07T00:00:00.000Z'),
            endDate: null,
            periodWeeks: null,
            planningMode: 'ROLLING',
            generatedThrough: new Date('2026-12-31T00:00:00.000Z'),
            updatedAt: new Date('2026-12-10T00:00:00.000Z'),
          },
          workouts: [
            // Moved original on Dec 9 (must be excluded everywhere!)
            {
              id: 'wk-moved',
              planId: 'p-1',
              name: 'Tempo Run',
              sportType: SportType.RUN,
              status: 'MOVED',
              scheduledDate: new Date('2026-12-09T00:00:00.000Z'),
              dayOffset: 2,
              sessionIndex: 1,
              estimatedLoad: 40,
              plannedDurationSeconds: 2400,
              links: [],
            },
            // Rescheduled copy on Dec 10
            {
              id: 'wk-active',
              planId: 'p-1',
              name: 'Tempo Run',
              sportType: SportType.RUN,
              status: 'PLANNED',
              scheduledDate: new Date('2026-12-10T00:00:00.000Z'),
              dayOffset: 3,
              sessionIndex: 1,
              estimatedLoad: 40,
              plannedDurationSeconds: 2400,
              links: [],
            },
            // Two workouts on Dec 8: one DONE, one PLANNED -> must be PARTIAL
            {
              id: 'wk-d8-a',
              planId: 'p-1',
              name: 'Morning Run',
              sportType: SportType.RUN,
              status: 'DONE',
              scheduledDate: new Date('2026-12-08T00:00:00.000Z'),
              dayOffset: 1,
              sessionIndex: 1,
              estimatedLoad: 30,
              plannedDurationSeconds: 1800,
              links: [],
            },
            {
              id: 'wk-d8-b',
              planId: 'p-1',
              name: 'Evening Strength',
              sportType: SportType.STRENGTH,
              status: 'PLANNED',
              scheduledDate: new Date('2026-12-08T00:00:00.000Z'),
              dayOffset: 1,
              sessionIndex: 2,
              estimatedLoad: 20,
              plannedDurationSeconds: 1800,
              links: [],
            },
          ],
          dayActivities: [],
          windowActivities: [],
          dayMarkers: [],
          pmcRows: [],
          latestPmc: null,
          loadReadouts: new Map(),
          coachContext: null,
        },
        recentEvents: [],
        competitionContext: {
          activeInfluences: [],
          recentEvents: [],
          upcomingEvents: [],
        },
        workoutMatching: [],
      });

      const week = ctx.currentWeek as {
        plannedTotalLoad: number;
        days: Array<{ date: string; state: string }>;
      };
      const month = ctx.currentMonth as {
        plannedRemainingLoad: number;
        plannedRemainingSessions: number;
        missedSessions: number;
      };
      expect(week.plannedTotalLoad).toBe(90); // 40 + 30 + 20, excluding MOVED 40
      expect(week.days.find((d) => d.date === '2026-12-09')?.state).toBe(
        'REST_MARKER',
      );
      expect(week.days.find((d) => d.date === '2026-12-08')?.state).toBe(
        'PARTIAL',
      );
      expect(month.plannedRemainingLoad).toBe(40);
      expect(month.plannedRemainingSessions).toBe(1);
      expect(month.missedSessions).toBe(1); // Only wk-d8-b, never wk-moved
    });

    it('reports REST_DAY and EXTRA_ACTIVITY (never NOT_GENERATED) for active ROLLING plan without weekGenerations (MA10)', () => {
      const service = createExecutionService();
      const baseInput = {
        args: { userId: 'u-1', surface: 'TODAY' },
        resolved: {
          planId: 'p-1',
          planWorkoutId: null,
          activityId: null,
          anchorActivity: null,
        },
        timezone: 'Asia/Shanghai',
        calendarWeekStart: 'monday',
        anchorDate: '2026-12-13',
        recentEvents: [],
        competitionContext: {
          activeInfluences: [],
          recentEvents: [],
          upcomingEvents: [],
        },
        workoutMatching: [],
      };
      const plan = {
        id: 'p-1',
        title: 'Primary Plan',
        goal: null,
        status: 'ACTIVE',
        startDate: new Date('2026-12-01T00:00:00.000Z'),
        endDate: null,
        periodWeeks: null,
        planningMode: 'ROLLING',
        generatedThrough: null,
        updatedAt: new Date('2026-12-13T00:00:00.000Z'),
      };

      const restCtx = (
        service as unknown as {
          assembleContext: (arg: Record<string, unknown>) => {
            day: { completionState: string };
          };
        }
      ).assembleContext({
        ...baseInput,
        rows: {
          plan,
          workouts: [],
          dayActivities: [],
          windowActivities: [],
          dayMarkers: [
            { date: new Date('2026-12-13T00:00:00.000Z'), type: 'REST', note: null },
          ],
          pmcRows: [],
          latestPmc: null,
          loadReadouts: new Map(),
          coachContext: null,
        },
      });
      expect(restCtx.day.completionState).toBe('REST_DAY');

      const extraCtx = (
        service as unknown as {
          assembleContext: (arg: Record<string, unknown>) => {
            day: { completionState: string };
          };
        }
      ).assembleContext({
        ...baseInput,
        rows: {
          plan,
          workouts: [],
          dayActivities: [
            {
              id: 77,
              hashId: 'act-extra',
              activityName: 'Free Run',
              sportType: SportType.RUN,
              startTime: new Date('2026-12-13T01:00:00.000Z'),
              timezone: 'Asia/Shanghai',
              elapsedTime: 1800,
              planWorkoutLinks: [],
            },
          ],
          windowActivities: [],
          dayMarkers: [],
          pmcRows: [],
          latestPmc: null,
          loadReadouts: new Map(),
          coachContext: null,
        },
      });
      expect(extraCtx.day.completionState).toBe('EXTRA_ACTIVITY');
    });

    it('findCoachPlanSnapshot does not return NOT_GENERATED for ROLLING primary plan (MA10)', async () => {
      const plans = {
        findFirst: jest
          .fn<() => Promise<{ id: string; planningMode: string; title?: string; status?: string; workouts?: unknown[] }>>()
          .mockResolvedValueOnce({ id: 'p-1', planningMode: 'ROLLING' })
          .mockResolvedValueOnce({
            id: 'p-1',
            title: 'Rolling Plan',
            planningMode: 'ROLLING',
            status: 'ACTIVE',
            workouts: [],
          }),
      };
      const querySvc = new PlanQueryService(
        {} as never,
        plans as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
      const snapshot = await querySvc.findCoachPlanSnapshot({
        userId: 'u-1',
        asOf: '2026-12-13',
      });
      expect(
        (snapshot as { generationCoverage?: { status: string } })
          ?.generationCoverage?.status,
      ).toBe('GENERATED');
    });
  });

  describe('MA11: Sunday-start week elapsed days and UTC+13/+14 weekday accuracy', () => {
    it('computes elapsedDays=1 on Sunday for Sunday-start weeks and preserves calendar weekday in Pacific/Auckland', () => {
      const adviceSvc = new AiPlanExecutionAdviceService(
        {} as never,
        {} as never,
        {} as never,
        { t: (k: string) => k } as never,
        {} as never,
      );
      const context = {
        contextId: null,
        contextHeadEventSeq: null,
        userId: 'u-1',
        factHash: 'hash',
        anchor: {
          surface: 'TODAY',
          anchorDate: '2026-12-13', // Sunday
          timezone: 'Pacific/Auckland', // UTC+13 in December
          planId: 'p-1',
          planWorkoutId: null,
          activityId: null,
        },
        plan: {
          id: 'p-1',
          title: 'Plan',
          goal: null,
          status: 'ACTIVE',
          startDate: '2026-12-06',
          endDate: null,
          planningMode: 'ROLLING',
          generatedThrough: null,
          periodWeeks: null,
          currentWeekIndex: 2,
          currentDayIndex: 1,
          updatedAt: null,
        },
        day: {
          date: '2026-12-13',
          plannedWorkouts: [],
          linkedActivities: [],
          unlinkedActivities: [],
          completionState: 'REST_DAY',
        },
        tomorrow: { date: '2026-12-14', plannedWorkouts: [] },
        currentWorkout: null,
        linkedActivity: null,
        nextWorkouts: [],
        recentLoad: {
          ctl: 40,
          atl: 42,
          tsb: -2,
          currentWeekLoad: 10,
          previousWeekLoad: 70,
          week: {
            calendarWeekStart: 'sunday',
            currentWeek: { from: '2026-12-13', to: '2026-12-19' },
            previousWeek: { from: '2026-12-06', to: '2026-12-12' },
            nextWeek: { from: '2026-12-20', to: '2026-12-26' },
            currentMonth: { month: '2026-12', from: '2026-12-01', to: '2026-12-31' },
          },
          rolling7DayLoad: 70,
          loadUnit: 'recorded_load_points',
          dailyLoadLast7d: [10, 10, 10, 10, 10, 10, 10],
          restDaysLast14d: 2,
        },
        currentMonth: {},
        currentWeek: { from: '2026-12-13', to: '2026-12-19' },
        weeklyLoadsLast4w: [],
        pmcSnapshot: {},
        recentEvents: [],
        competitionContext: {
          activeInfluences: [],
          recentEvents: [],
          upcomingEvents: [],
        },
        workoutMatching: [],
      };
      const promptCtx = (
        adviceSvc as unknown as {
          buildPlanExecutionAdvicePromptContext: (args: {
            locale: string;
            context: unknown;
          }) => {
            weekday: string;
            groundingRules: {
              currentWeekElapsedDays: number;
              currentWeekComparison: string;
            };
          };
        }
      ).buildPlanExecutionAdvicePromptContext({ locale: 'en', context });

      expect(promptCtx.weekday).toBe('Sun');
      expect(promptCtx.groundingRules.currentWeekElapsedDays).toBe(1);
      expect(promptCtx.groundingRules.currentWeekComparison).toBe(
        'WEEK_TO_DATE_VS_FULL_PREVIOUS_WEEK',
      );
    });
  });

  describe('MA12: dual-side occupancy checks and same-batch target conflict detection', () => {
    it('rejects staging a second activity targeting the same workout and exposes replacedActivity in payload', async () => {
      const pendingList: Array<{
        id: string;
        state: 'PROPOSED';
        payload: Record<string, unknown>;
      }> = [];
      const createProposal = jest.fn(
        async (arg: { payload: Record<string, unknown>; summary: string }) => {
          const item = {
            id: `prop-${pendingList.length + 1}`,
            category: 'activities' as const,
            decisionType: 'ENTITY_ACTIVITY_PLAN_LINK',
            state: 'PROPOSED' as const,
            summary: arg.summary,
            payload: arg.payload,
            createdAt: new Date().toISOString(),
          };
          pendingList.push(item);
          return item;
        },
      );
      const makeCtx = () => ({
        session: { user: { id: 'u-1' } },
        i18n: { t: (k: string) => k },
        userService: { getPreferredTimezone: jest.fn(async () => 'Asia/Shanghai') },
        planQuery: {
          findActivityForLinkProposal: jest.fn(
            async (_u: string, hashId: string) => ({
              activityName: hashId === 'act-1' ? 'Run 1' : 'Run 2',
              sportType: SportType.RUN,
              startTime: new Date('2026-12-13T08:00:00.000Z'),
              timezone: 'Asia/Shanghai',
              planWorkoutLinks: [],
            }),
          ),
          findWorkoutForLinkProposal: jest.fn(async () => ({
            planId: 'p-1',
            name: 'Sunday Long Run',
            sportType: SportType.RUN,
            scheduledDate: new Date('2026-12-13T00:00:00.000Z'),
            status: 'DONE',
            revision: 4,
            links: [
              {
                id: 'lnk-old',
                source: PlanWorkoutActivityLinkSource.MANUAL,
                activityId: 90,
                activity: { hashId: 'act-prev', activityName: 'Old Run' },
              },
            ],
          })),
        },
        pendingProposals: {
          listPending: jest.fn(async () => pendingList),
          createProposal,
        },
      });

      const first = await activityPlanLinkMutationTool.execute(
        makeCtx() as never,
        { hashId: 'act-1', workoutId: 'wk-1' },
      );
      expect(first.proposal.payload).toMatchObject({
        hashId: 'act-1',
        workoutId: 'wk-1',
        replacedActivityHashId: 'act-prev',
        replacedActivityName: 'Old Run',
        expectedWorkoutRevision: 4,
      });

      // Second activity targeting the same wk-1 must be explicitly rejected
      await expect(
        activityPlanLinkMutationTool.execute(makeCtx() as never, {
          hashId: 'act-2',
          workoutId: 'wk-1',
        }),
      ).rejects.toThrow(/pending link proposal from another activity/i);
    });

    it('rejects same-batch confirmation when two proposals link different activities to the same workout', async () => {
      const rows = [
        {
          id: 'p1',
          decisionType: 'ENTITY_ACTIVITY_PLAN_LINK',
          state: 'PROPOSED',
          rationale: null,
          payload: {
            summary: 'Link A1 -> W1',
            payload: {
              kind: 'activity_plan_link',
              hashId: 'act-1',
              workoutId: 'wk-1',
            },
          },
          createdAt: new Date(),
        },
        {
          id: 'p2',
          decisionType: 'ENTITY_ACTIVITY_PLAN_LINK',
          state: 'PROPOSED',
          rationale: null,
          payload: {
            summary: 'Link A2 -> W1',
            payload: {
              kind: 'activity_plan_link',
              hashId: 'act-2',
              workoutId: 'wk-1',
            },
          },
          createdAt: new Date(),
        },
      ];
      const replaceMock = jest.fn();
      const prisma = {
        coachDecision: {
          findMany: jest.fn(async () => rows),
        },
      };
      const svc = new CoachPendingProposalService(
        prisma as never,
        { replaceActivityPlanLinkByHash: replaceMock } as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
      const res = await svc.confirmProposals('u-1', ['p1', 'p2']);
      expect(res.appliedIds).toEqual([]);
      expect(res.failed).toHaveLength(2);
      expect(res.failed[0].code).toBe('TARGET_WORKOUT_CONFLICT');
      expect(replaceMock).not.toHaveBeenCalled();
    });
  });

  describe('MA04 & MA13: process-timezone-independent plan snapshot dates and unified completion rollup', () => {
    it('normalizes UTC midnight DATE values without shifting west of UTC and counts only DONE with active PRIMARY link', () => {
      // Simulate a Date coming from Postgres DATE column (UTC midnight)
      const dec7 = new Date('2026-12-07T00:00:00.000Z');
      const dec13 = new Date('2026-12-13T00:00:00.000Z');
      const dec14 = new Date('2026-12-14T00:00:00.000Z');
      expect(normalizePlanDate(dec7)).toBe('2026-12-07');
      expect(normalizePlanDate(dec13)).toBe('2026-12-13');

      const anchor = dayjs('2026-12-13');
      const tomorrow = dayjs('2026-12-14');
      const idx = getPlanAnchorDayIndex(
        { startDate: dec7, periodWeeks: 2, planningMode: 'FIXED' },
        '2026-12-13',
      );
      expect(idx).toEqual({ weekIndex: 1, dayIndex: 7, dayOffset: 6 });

      const snap = buildPlanSnapshotFromRow(
        {
          id: 'p-1',
          title: 'Primary Plan',
          sourceType: 'MANUAL',
          status: 'ACTIVE',
          startDate: dec7,
          periodWeeks: 2,
          planningMode: 'FIXED',
          workouts: [
            {
              id: 'wk-done-linked',
              dayOffset: 6,
              scheduledDate: dec13,
              status: 'DONE',
              links: [
                { role: PlanWorkoutActivityLinkRole.PRIMARY, unlinkedAt: null },
              ],
            },
            {
              id: 'wk-done-manual-only',
              dayOffset: 5,
              scheduledDate: new Date('2026-12-12T00:00:00.000Z'),
              status: 'DONE',
              links: [],
            },
            {
              id: 'wk-moved',
              dayOffset: 4,
              scheduledDate: new Date('2026-12-11T00:00:00.000Z'),
              status: 'MOVED',
              links: [],
            },
            {
              id: 'wk-tomorrow',
              dayOffset: 7,
              scheduledDate: dec14,
              status: 'PLANNED',
              links: [],
            },
          ],
        },
        {},
        anchor,
        tomorrow,
      );

      expect(snap.plan?.startDate).toBe('2026-12-07');
      expect(snap.today.workouts.map((w) => w.id)).toEqual(['wk-done-linked']);
      expect(snap.tomorrow.workouts.map((w) => w.id)).toEqual(['wk-tomorrow']);
      // Denominator excludes MOVED (3 active workouts); completed requires DONE + active PRIMARY link (1)
      expect(snap.plan?.workoutCount).toBe(3);
      expect(snap.plan?.completedWorkoutCount).toBe(1);
      expect(snap.currentWeek.summary.workoutCount).toBe(2);
      expect(snap.currentWeek.summary.completedCount).toBe(1);
      expect(snap.currentWeek.summary.movedCount).toBe(1);
    });
  });
});
