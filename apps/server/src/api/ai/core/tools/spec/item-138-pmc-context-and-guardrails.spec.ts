import { describe, expect, it, jest } from '@jest/globals';
import { CoachActionType } from '@prisma/client';
import { calendarMonthContext, calendarWeekContext } from '@shared/calendar-week';
import { coachCalendarWeekPromptLines } from '../../athlete-relative-day';
import {
  COACH_TOOL_DEFINITIONS,
  getCoachTools,
  scopeToolsByActiveSkill,
} from '../../tool.registry';
import { COACH_MUTATION_UNDO_BUNDLES } from '../../coach-mutation-undo-bundles';
import { getCoachSkillByName } from '../../skill.registry';
import { planScheduleViewTool } from '../planScheduleView.tool';
import { summarizeProjectedWorkoutForModel } from '../plan-schedule-view.shared';
import { planCalendarEditTool } from '../planCalendarEdit.tool';
import {
  activityPlanLinkMutationBundle,
  activityPlanLinkMutationTool,
} from '../mutationActivityPlanLink.tool';
import { activityPlanUnlinkMutationTool } from '../mutationActivityPlanUnlink.tool';
import { PlanExecutionContextService } from '@/api/plan/application/plan-execution-context.service';
import { PlanRepository } from '@/api/plan/persistence/plan.repository';
import { PlanWorkoutRepository } from '@/api/plan/persistence/plan-workout.repository';
import { CoachContextRepository } from '@/api/plan/persistence/coach-context.repository';
import { ActivityReadService } from '@/api/activity/activity-read.service';
import { UserQueryService } from '@/api/user/user-query.service';
import { UserIdentityRepository } from '@/api/user/persistence/user-identity.repository';
import { PmcProjectionService } from '@/training-load/pmc-projection.service';
import { PlanCalendarDraftService } from '@/api/plan/application/plan-calendar-draft.service';
import { CoachTrainingFactContextService } from '../../coach-training-fact-context.service';
import { TrainingDataCoverageQueryService } from '../../training-data-coverage-query.service';
import type { AiToolContext } from '../../tool.types';
import type { CalendarWorkingDraft } from '@shared/plan-calendar-draft';

function utcDate(ymd: string) {
  return new Date(`${ymd}T00:00:00.000Z`);
}

describe('Item 138: PMC closed loop, month/week panorama & write-confirmation hardening', () => {
  describe('Pillar 1 & 2: LoadReadoutService unification, unscoredDurationMinutes, currentMonth & currentWeek', () => {
    it('injects currentMonth and nextMonth boundaries into # Time prompt lines', () => {
      const monthCtx = calendarMonthContext('2026-12-11');
      expect(monthCtx.currentMonth).toEqual({
        month: '2026-12',
        from: '2026-12-01',
        to: '2026-12-31',
        daysInMonth: 31,
        dayOfMonth: 11,
        remainingDays: 20,
      });
      expect(monthCtx.nextMonth).toEqual({
        month: '2027-01',
        from: '2027-01-01',
        to: '2027-01-31',
        daysInMonth: 31,
      });

      const weekCtx = calendarWeekContext('2026-12-11', 'monday');
      expect(weekCtx.currentMonth.from).toBe('2026-12-01');
      expect(weekCtx.nextMonth.from).toBe('2027-01-01');

      const lines = coachCalendarWeekPromptLines({
        timezone: 'Asia/Shanghai',
        athleteLocalToday: '2026-12-11',
        generatedAt: '2026-12-11T04:00:00Z',
        calendarWeekStart: 'monday',
      });
      expect(lines.join('\n')).toContain(
        'Current calendar month: 2026-12-01..2026-12-31 (day 11/31, remainingDays: 20).',
      );
      expect(lines.join('\n')).toContain(
        'Next calendar month: 2027-01-01..2027-01-31.',
      );
    });

    it('delegates activity load to LoadReadoutService (preserving sessionRpe) and tracks unscoredDurationMinutes without fabricating TSS', async () => {
      const prisma = {
        userSetting: { findUnique: jest.fn(async () => null) },
        userBodyMetric: { findFirst: jest.fn(async () => ({ value: 'UTC' })) },
        coachContext: {
          findFirst: jest.fn(async () => null),
          findUnique: jest.fn(async () => null),
        },
        plan: {
          findFirst: jest.fn(async () => ({
            id: 'plan-1',
            title: 'Primary Plan',
            goal: '10K',
            status: 'ACTIVE',
            startDate: utcDate('2026-12-01'),
            endDate: utcDate('2026-12-31'),
            periodWeeks: 5,
            planningMode: 'ROLLING',
            generatedThrough: utcDate('2026-12-31'),
            updatedAt: new Date('2026-12-11T00:00:00Z'),
          })),
        },
        planWorkout: {
          findFirst: jest.fn(async () => null),
          findMany: jest.fn(async () => [
            {
              id: 'w-mon-done',
              planId: 'plan-1',
              scheduledDate: utcDate('2026-12-07'),
              dayOffset: 6,
              sessionIndex: 1,
              sportType: 'RUN',
              status: 'DONE',
              name: 'Easy Run',
              notes: null,
              text: 'work 40m',
              structureKind: 'ENDURANCE',
              dslVersion: 1,
              plannedDurationSeconds: 2400,
              plannedSessionRpe: null,
              estimatedLoad: 38,
              updatedAt: new Date('2026-12-07T08:00:00Z'),
              links: [],
            },
            {
              id: 'w-tue-missed',
              planId: 'plan-1',
              scheduledDate: utcDate('2026-12-08'),
              dayOffset: 7,
              sessionIndex: 1,
              sportType: 'STRENGTH',
              status: 'PLANNED',
              name: 'Strength A',
              notes: null,
              text: 'squat 3x8',
              structureKind: 'STRENGTH',
              dslVersion: 1,
              plannedDurationSeconds: 2700,
              plannedSessionRpe: 6,
              estimatedLoad: 35,
              updatedAt: new Date('2026-12-08T08:00:00Z'),
              links: [],
            },
            {
              id: 'w-fri-today',
              planId: 'plan-1',
              scheduledDate: utcDate('2026-12-11'),
              dayOffset: 10,
              sessionIndex: 1,
              sportType: 'RUN',
              status: 'PLANNED',
              name: 'Threshold Run',
              notes: null,
              text: 'work 50m',
              structureKind: 'ENDURANCE',
              dslVersion: 1,
              plannedDurationSeconds: 3000,
              plannedSessionRpe: null,
              estimatedLoad: 68,
              updatedAt: new Date('2026-12-11T08:00:00Z'),
              links: [],
            },
            {
              id: 'w-sun-long',
              planId: 'plan-1',
              scheduledDate: utcDate('2026-12-13'),
              dayOffset: 12,
              sessionIndex: 1,
              sportType: 'RUN',
              status: 'PLANNED',
              name: 'Long Run',
              notes: null,
              text: 'work 80m',
              structureKind: 'ENDURANCE',
              dslVersion: 1,
              plannedDurationSeconds: 4800,
              plannedSessionRpe: null,
              estimatedLoad: 85,
              updatedAt: new Date('2026-12-11T08:00:00Z'),
              links: [],
            },
          ]),
        },
        activity: {
          findFirst: jest.fn(async () => null),
          findMany: jest.fn(async () => [
            {
              id: 101,
              hashId: 'act-rpe-mon',
              activityName: 'Strength with RPE',
              sportType: 'STRENGTH',
              startTime: new Date('2026-12-07T09:00:00Z'),
              timezone: 'UTC',
              timerTime: 3600,
              elapsedTime: 3600,
              distance: null,
              avgHeartRate: null,
              avgPower: null,
              sessionRpe: 6,
              updatedAt: new Date('2026-12-07T10:00:00Z'),
              coggan: null,
              bikeScore: null,
              govss: null,
              swimScore: null,
              trimp: null,
              planWorkoutLinks: [
                {
                  role: 'PRIMARY',
                  source: 'MANUAL',
                  unlinkedAt: null,
                  planWorkout: { id: 'w-mon-done', planId: 'plan-1' },
                },
              ],
            },
            {
              id: 102,
              hashId: 'act-unscored-wed',
              activityName: 'Watch-free Jog',
              sportType: 'RUN',
              startTime: new Date('2026-12-09T09:00:00Z'),
              timezone: 'UTC',
              timerTime: 2400, // 40 min
              elapsedTime: 2400,
              distance: 6000,
              avgHeartRate: null,
              avgPower: null,
              sessionRpe: null,
              updatedAt: new Date('2026-12-09T10:00:00Z'),
              coggan: null,
              bikeScore: null,
              govss: null,
              swimScore: null,
              trimp: null,
              planWorkoutLinks: [],
            },
          ]),
        },
        calendarDayMarker: {
          findMany: jest.fn(async () => [
            { date: utcDate('2026-12-10'), type: 'REST', note: null },
            { date: utcDate('2026-12-24'), type: 'VACATION', note: 'Holiday' },
          ]),
        },
        coachEvent: { findMany: jest.fn(async () => []) },
      };

      const loadReadout = {
        batchGetActualLoad: jest.fn(async () =>
          new Map([
            [101, { actualLoad: 60, actualLoadSource: 'SESSIONRPE' as const }],
            [102, { actualLoad: null, actualLoadSource: null }],
          ]),
        ),
      };

      const pmc = {
        getStoredSliceAsOf: jest.fn(async () => ({
          latest: { CTL: 32.4, ATL: 38.2, TSB: -5.8 },
          daily: [
            { date: utcDate('2026-11-16'), dailyValue: 180, CTL: 26, ATL: 25, TSB: 1 },
            { date: utcDate('2026-11-23'), dailyValue: 210, CTL: 28, ATL: 30, TSB: -2 },
            { date: utcDate('2026-12-02'), dailyValue: 240, CTL: 30.2, ATL: 34, TSB: -3.8 },
            { date: utcDate('2026-12-04'), dailyValue: 0, CTL: 30.4, ATL: 33, TSB: -2.6 },
            { date: utcDate('2026-12-07'), dailyValue: 60, CTL: 32.4, ATL: 38.2, TSB: -5.8 },
          ],
        })),
      };

      const service = new PlanExecutionContextService(
        prisma as never,
        pmc as never,
        undefined as never,
        undefined as never,
        new PlanRepository(prisma as never),
        new PlanWorkoutRepository(prisma as never),
        new CoachContextRepository(prisma as never),
        new ActivityReadService(prisma as never),
        new UserQueryService(new UserIdentityRepository(prisma as never)),
        undefined,
        loadReadout as never,
      );

      const context = await service.buildContext({
        userId: 'athlete-1',
        surface: 'COACH_CHAT',
        anchorDate: '2026-12-11',
        timezone: 'UTC',
      });

      expect(loadReadout.batchGetActualLoad).toHaveBeenCalledWith(
        expect.arrayContaining([101, 102]),
      );

      // Current month panorama
      expect(context.currentMonth).toMatchObject({
        month: '2026-12',
        from: '2026-12-01',
        to: '2026-12-31',
        elapsedDays: 11,
        remainingDays: 20,
        completedLoad: 60,
        plannedRemainingLoad: 153,
        completedSessions: 2,
        plannedRemainingSessions: 2,
        missedSessions: 1,
        unscoredDurationMinutes: 40,
        unscoredActivityCount: 1,
        sportMixMinutes: { STRENGTH: 60, RUN: 40 },
      });
      expect(context.currentMonth.dayMarkers).toEqual([
        { date: '2026-12-10', type: 'REST' },
        { date: '2026-12-24', type: 'VACATION', note: 'Holiday' },
      ]);

      // Current week day-by-day ledger (includes Monday..Thursday before today!)
      expect(context.currentWeek).toMatchObject({
        from: '2026-12-07',
        to: '2026-12-13',
        actualLoad: 60,
        plannedTotalLoad: 226,
        unscoredDurationMinutes: 40,
        unscoredActivityCount: 1,
      });
      expect(context.currentWeek.days).toHaveLength(7);
      expect(
        context.currentWeek.days.map((d) => [d.date, d.state]),
      ).toEqual([
        ['2026-12-07', 'DONE'],
        ['2026-12-08', 'MISSED'],
        ['2026-12-09', 'EXTRA'],
        ['2026-12-10', 'REST_MARKER'],
        ['2026-12-11', 'TODAY_PLANNED'],
        ['2026-12-12', 'FUTURE_OPEN'],
        ['2026-12-13', 'FUTURE_PLANNED'],
      ]);
      // SessionRPE activity got load 60 from LoadReadoutService; watch-free run stayed null (honest PMC)
      expect(context.currentWeek.days[0].actual?.[0]).toMatchObject({
        hashId: 'act-rpe-mon',
        load: 60,
        linked: true,
      });
      expect(context.currentWeek.days[2].actual?.[0]).toMatchObject({
        hashId: 'act-unscored-wed',
        load: null,
        min: 40,
        linked: false,
      });

      // Weekly loads last 4 weeks & PMC snapshot
      expect(context.weeklyLoadsLast4w).toHaveLength(4);
      expect(context.weeklyLoadsLast4w.map((w) => w.load)).toEqual([
        0, 180, 210, 240,
      ]);
      expect(context.pmcSnapshot).toMatchObject({
        ctl: 32.4,
        atl: 38.2,
        tsb: -5.8,
        acwr: 1.18,
        ctlRamp7d: 2,
        dataMaturity: 'ESTABLISHED',
      });

      // CoachTrainingFactContext surfaces all 4 panoramic structures
      const factSvc = new CoachTrainingFactContextService(
        service,
        new TrainingDataCoverageQueryService(
          { findMany: async () => [] } as never,
          {} as never,
          {} as never,
        ),
        { findMany: async () => [] } as never,
      );
      const factOutput = await factSvc.build('athlete-1', '2026-12-11', 'UTC');
      const facts = factOutput.facts as Record<string, unknown>;
      expect(facts.currentMonth).toBeDefined();
      expect(facts.currentWeek).toBeDefined();
      expect(facts.weeklyLoadsLast4w).toBeDefined();
      expect(facts.pmcSnapshot).toBeDefined();
    });

    it('plan.schedule_view defaults to currentWeek.from..nextWeek.to, supports current_month preset, and estimates PENDING_ADD load', async () => {
      const estimateForViewerWorkouts = jest.fn(async () => [
        { estimatedLoad: 48.4, estimatedLoadSource: 'PACE' as const },
      ]);
      const ctx = {
        session: { user: { id: 'athlete-1' } },
        currentTurnCalendar: { date: '2026-12-11', timezone: 'UTC' },
        calendarWeekStart: 'monday' as const,
        planLoadEstimator: { estimateForViewerWorkouts },
        planQuery: {
          findCoachPlanSnapshot: jest.fn(async () => ({
            id: 'plan-1',
            title: 'Primary Plan',
            status: 'ACTIVE',
            periodWeeks: 4,
            startDate: utcDate('2026-12-01'),
            planningMode: 'ROLLING',
            workouts: [],
          })),
        },
        planService: {
          getPlanDetail: jest.fn(async () => ({
            plan: {
              id: 'plan-1',
              workouts: [
                {
                  id: 'w-mon-done',
                  revision: 1,
                  dayOffset: 6,
                  sessionIndex: 1,
                  scheduledDate: '2026-12-07',
                  sportType: 'RUN',
                  name: 'Monday Easy',
                  status: 'DONE',
                  plannedDurationSeconds: 2400,
                  estimatedLoad: 42,
                  links: [{ id: 'l1' }],
                },
              ],
            },
          })),
        },
        calendarDrafts: {
          current: jest.fn(async () => ({
            id: 'draft-1',
            planId: 'plan-1',
            title: 'Primary Plan',
            revision: 2,
            stage: 'READY',
            updatedAt: '2026-12-11T00:00:00Z',
            progress: { completed: 1, total: 1 },
            workouts: {},
            edits: [
              {
                kind: 'ADD',
                candidateKey: 'cand-1',
                targetDate: '2026-12-12',
                workout: {
                  sportType: 'RUN',
                  name: 'Saturday Aerobic',
                  definition: {
                    kind: 'ENDURANCE',
                    version: 1,
                    source: 'TEXT',
                    text: 'work 45m',
                  },
                },
              },
            ],
            afterWorkouts: {
              'cand-1': {
                name: 'Saturday Aerobic',
                sportType: 'RUN',
                text: 'work 45m',
                structureKind: 'ENDURANCE',
                summary: { durationSeconds: 2700 },
              },
            },
          })),
          dateContext: jest.fn(async () => ({
            markers: [],
            competitions: [],
            conflicts: [],
          })),
        },
      } as unknown as AiToolContext;

      const defaultView = await planScheduleViewTool.execute(ctx, {});
      expect(defaultView.from).toBe('2026-12-07');
      expect(defaultView.to).toBe('2026-12-20');
      expect(estimateForViewerWorkouts).toHaveBeenCalledTimes(1);

      const pendingAdd = defaultView.workouts.find(
        (w) => w.state === 'PENDING_ADD',
      );
      expect(pendingAdd?.estimatedLoad).toBe(48.4);

      const summarized = defaultView.workouts.map(
        summarizeProjectedWorkoutForModel,
      );
      expect(summarized[0]).toMatchObject({
        workoutId: 'w-mon-done',
        estimatedLoad: 42,
        status: 'DONE',
        linkedActivityCount: 1,
      });
      expect(summarized[1]).toMatchObject({
        draftItemId: 'cand-1',
        estimatedLoad: 48.4,
        status: 'PENDING_ADD',
        linkedActivityCount: 0,
      });

      const monthView = await planScheduleViewTool.execute(ctx, {
        preset: 'current_month',
      });
      expect(monthView.from).toBe('2026-12-01');
      expect(monthView.to).toBe('2026-12-31');
    });
  });

  describe('Pillar 3: PMC draftOverlay sandbox, PlanCalendarDraftService loadPreview & soft guardrails', () => {
    it('releases pmc.range and pmc.projection to planning, schedule and review skills', () => {
      for (const name of [
        'plan-builder',
        'schedule-management',
        'plan-week-review',
        'week-review',
      ]) {
        const skill = getCoachSkillByName(name);
        expect(skill?.suggestedTools).toContain('pmc.range');
        expect(skill?.suggestedTools).toContain('pmc.projection');
      }
    });

    it('PmcProjectionService applies read-only draftOverlay (ADD/UPDATE/DELETE) without mutating DB', async () => {
      const pmc = {
        findMany: jest.fn(async () => [
          {
            date: new Date('2026-08-12T00:00:00Z'),
            CTL: 40,
            ATL: 40,
            version: '2.0-exponential-time-constant',
            runningValue: 40,
            cyclingValue: 0,
            swimmingValue: 0,
          },
        ]),
        findFirst: jest.fn(async () => ({
          date: new Date('2026-01-01T00:00:00Z'),
        })),
      };
      const activities = { findMany: jest.fn(async () => []) };
      const loads = { batchGetActualLoad: jest.fn(async () => new Map()) };
      const plans = {
        list: jest.fn(async () => [
          {
            id: 'w-delete',
            scheduledDate: utcDate('2026-12-12'),
            estimatedLoad: 60,
            estimatedLoadSource: 'PACE',
            estimatedLoadInputs: {},
            estimatedLoadComputedAt: new Date(),
            links: [],
          },
          {
            id: 'w-move',
            scheduledDate: utcDate('2026-12-13'),
            estimatedLoad: 50,
            estimatedLoadSource: 'PACE',
            estimatedLoadInputs: {},
            estimatedLoadComputedAt: new Date(),
            links: [],
          },
        ]),
      };
      const users = { getPreferredTimezone: jest.fn(async () => 'UTC') };

      const service = new PmcProjectionService(
        pmc as never,
        plans as never,
        activities as never,
        loads as never,
        users as never,
      );
      const now = new Date('2026-12-11T12:00:00Z');
      const baseline = await service.get(
        'athlete-1',
        {
          scope: 'ALL',
          scenario: 'AUTO',
          forecastDays: 28,
          draftOverlay: { edits: [], sandboxMode: true },
        },
        now,
      );
      const withDraft = await service.get(
        'athlete-1',
        {
          scope: 'ALL',
          scenario: 'AUTO',
          forecastDays: 28,
          draftOverlay: {
            sandboxMode: true,
            edits: [
              { kind: 'DELETE', workoutId: 'w-delete' },
              {
                kind: 'UPDATE',
                workoutId: 'w-move',
                targetDate: '2026-12-14',
                estimatedLoad: 90,
              },
              {
                kind: 'ADD',
                targetDate: '2026-12-15',
                sportType: 'RUN',
                estimatedLoad: 120,
              },
            ],
          },
        },
        now,
      );

      const d12 = withDraft.forecast.find((p) => p.date === '2026-12-12');
      const d13 = withDraft.forecast.find((p) => p.date === '2026-12-13');
      const d14 = withDraft.forecast.find((p) => p.date === '2026-12-14');
      const d15 = withDraft.forecast.find((p) => p.date === '2026-12-15');
      expect(d12?.load).toBe(0); // deleted
      expect(d13?.load).toBe(0); // moved away
      expect(d14?.load).toBe(90); // moved + updated load
      expect(d15?.load).toBe(120); // added load
      expect(d15!.atl!).toBeGreaterThan(
        baseline.forecast.find((p) => p.date === '2026-12-15')!.atl!,
      );
    });

    it('PlanCalendarDraftService computes loadPreview + soft loadGuardrailWarnings while keeping stage READY', async () => {
      const savedDraftRow = {
        id: 'draft-1',
        userId: 'athlete-1',
        planId: 'plan-1',
        revision: 1,
        current: true,
        updatedAt: new Date('2026-12-11T00:00:00Z'),
        data: {
          id: 'draft-1',
          planId: 'plan-1',
          title: 'Primary Plan',
          revision: 1,
          stage: 'EDITING',
          timeContext: {
            date: '2026-12-11',
            timeZone: 'UTC',
            refreshAt: '2026-12-12T00:00:00Z',
          },
          edits: [
            {
              kind: 'ADD',
              candidateKey: 'c1',
              targetDate: '2026-12-14',
              workout: {
                sportType: 'RUN',
                name: 'Hard 1',
                definition: {
                  kind: 'ENDURANCE',
                  version: 1,
                  source: 'TEXT',
                  text: 'work 75m',
                },
              },
            },
            {
              kind: 'ADD',
              candidateKey: 'c2',
              targetDate: '2026-12-15',
              workout: {
                sportType: 'RUN',
                name: 'Hard 2',
                definition: {
                  kind: 'ENDURANCE',
                  version: 1,
                  source: 'TEXT',
                  text: 'work 75m',
                },
              },
            },
            {
              kind: 'ADD',
              candidateKey: 'c3',
              targetDate: '2026-12-16',
              workout: {
                sportType: 'RUN',
                name: 'Hard 3',
                definition: {
                  kind: 'ENDURANCE',
                  version: 1,
                  source: 'TEXT',
                  text: 'work 75m',
                },
              },
            },
          ],
          workouts: {},
          afterWorkouts: {
            c1: { sportType: 'RUN', text: 'work 75m', structureKind: 'ENDURANCE' },
            c2: { sportType: 'RUN', text: 'work 75m', structureKind: 'ENDURANCE' },
            c3: { sportType: 'RUN', text: 'work 75m', structureKind: 'ENDURANCE' },
          },
          progress: { completed: 3, total: 3 },
          updatedAt: '2026-12-11T00:00:00Z',
        } as CalendarWorkingDraft,
      };

      const tx = {
        $executeRaw: jest.fn(async () => 0),
        planCalendarDraft: {
          findMany: jest.fn(async () => [savedDraftRow]),
          findFirst: jest.fn(async () => savedDraftRow),
          findUniqueOrThrow: jest.fn(async () => ({ userId: 'athlete-1' })),
          update: jest.fn(async ({ data }: { data: { data: unknown } }) => {
            savedDraftRow.revision += 1;
            savedDraftRow.data = data.data as CalendarWorkingDraft;
            return savedDraftRow;
          }),
        },
        planProposalPreview: { updateMany: jest.fn(async () => ({ count: 0 })) },
      };
      const prisma = {
        ...tx,
        $transaction: jest.fn(async (fn: (client: typeof tx) => unknown) =>
          fn(tx),
        ),
      };
      const storage = {
        source: jest.fn(async () => ({
          id: 'plan-1',
          userId: 'athlete-1',
          workouts: [],
        })),
        calendarDateContext: jest.fn(async () => ({
          markers: [],
          competitions: [],
        })),
      };
      const starts = {
        workingDraftTimeContext: jest.fn(async () => ({
          date: '2026-12-11',
          timeZone: 'UTC',
          refreshAt: '2026-12-12T00:00:00Z',
        })),
        reviewWorkingCalendarDraft: jest.fn(async () => ({})),
      };
      const loadEstimator = {
        estimateForViewerWorkouts: jest.fn(async () => [
          { estimatedLoad: 110, estimatedLoadSource: 'PACE' },
          { estimatedLoad: 110, estimatedLoadSource: 'PACE' },
          { estimatedLoad: 110, estimatedLoadSource: 'PACE' },
        ]),
      };
      const pmcService = {
        getStoredSliceAsOf: jest.fn(async () => ({
          latest: { CTL: 35, ATL: 40, TSB: -5 },
          daily: [{ date: utcDate('2026-12-08'), dailyValue: 200 }],
        })),
      };
      const pmcProjection = {
        get: jest.fn(async () => ({
          current: { date: '2026-12-11', ctl: 35, atl: 40, tsb: -5 },
          todayProjection: { date: '2026-12-11', ctl: 35, atl: 40, tsb: -5 },
          forecast: [
            { date: '2026-12-13', ctl: 34, atl: 36, tsb: -2 },
            { date: '2026-12-16', ctl: 41, atl: 70, tsb: -29 },
            { date: '2026-12-20', ctl: 42, atl: 58, tsb: -16 },
            { date: '2026-12-25', ctl: 40, atl: 48, tsb: -8 },
          ],
        })),
      };
      const users = {
        getPreferredCalendarWeekStart: jest.fn(async () => 'monday' as const),
      };

      const draftService = new PlanCalendarDraftService(
        prisma as never,
        storage as never,
        starts as never,
        {} as never,
        {} as never,
        {} as never,
        loadEstimator as never,
        pmcProjection as never,
        pmcService as never,
        users as never,
      );

      const reviewed = await draftService.review('athlete-1', 'plan-1', 'draft-1', 1);

      // Soft guardrail (#1 A): stage remains READY, confirmation is never hard-blocked!
      expect(reviewed.stage).toBe('READY');
      expect(reviewed.loadPreview).toBeDefined();
      expect(reviewed.loadPreview!.estimatedLoadDelta).toBe(330);
      expect(reviewed.loadPreview!.weeklyLoads[0]).toMatchObject({
        weekStart: '2026-12-14',
        draftTotalLoad: 330,
        deltaLoad: 330,
        rampPct: 65,
      });
      expect(reviewed.loadPreview!.projectedPmc?.endOfNextWeek).toMatchObject({
        date: '2026-12-20',
        ctl: 42,
        atl: 58,
        tsb: -16,
      });
      const codes = reviewed.loadPreview!.loadGuardrailWarnings.map(
        (w) => w.code,
      );
      expect(codes).toEqual(
        expect.arrayContaining([
          'WEEKLY_RAMP_HIGH',
          'PROJECTED_TSB_DEEP_FATIGUE',
          'CONSECUTIVE_HARD_DAYS',
        ]),
      );

      // Tool summary exposes loadPreview to the model
      const summary = (await planCalendarEditTool.summarizeForModel!({
        ctx: {
          session: { user: { id: savedDraftRow.userId } },
          calendarDrafts: draftService,
        } as AiToolContext,
        input: { action: 'REVIEW' },
        output: { ...reviewed, requestedAction: 'REVIEW' },
        maxChars: 10_000,
      })) as Record<string, unknown>;
      expect(summary.loadPreview).toEqual(reviewed.loadPreview);
      expect(String(summary.instruction)).toContain('loadGuardrailWarnings');
    });
  });

  describe('Pillar 4: Remove coach_decision_apply & upgrade activity_plan_link/unlink to Tier-2 reversible globally', () => {
    it('completely removes coach_decision_apply from COACH_TOOL_DEFINITIONS and runtime tool exposure', async () => {
      expect(
        COACH_TOOL_DEFINITIONS.some((t) => t.name === 'coach_decision_apply'),
      ).toBe(false);

      const tools = await getCoachTools({
        ctx: {
          session: { user: { id: 'athlete-1' } },
          branchId: 'branch-1',
          coachBranching: {
            canUseDecisionTools: jest.fn(async () => true),
          },
          calendarDrafts: {},
        } as unknown as AiToolContext,
        scopeBySkill: true,
        activeSkill: getCoachSkillByName('schedule-management'),
      });
      expect(tools.some((t) => t.name === 'coach_decision_apply')).toBe(false);
    });

    it('makes mutation_activity_plan_link and unlink globally reachable (CORE_ALWAYS_ON) as Tier-1 pending proposals while preserving legacy undo handlers', async () => {
      expect(activityPlanLinkMutationTool.kind).toBe('draft');
      expect(activityPlanUnlinkMutationTool.kind).toBe('draft');
      expect(activityPlanLinkMutationTool.applicableSkills).toBeUndefined();
      expect(activityPlanUnlinkMutationTool.applicableSkills).toBeUndefined();

      expect(
        COACH_MUTATION_UNDO_BUNDLES.some(
          (b) => b.type === CoachActionType.ACTIVITY_LINK,
        ),
      ).toBe(true);
      expect(
        COACH_MUTATION_UNDO_BUNDLES.some(
          (b) => b.type === CoachActionType.ACTIVITY_UNLINK,
        ),
      ).toBe(true);

      // Reachable even under readiness-check or default chat (not locked to PLAN_REVIEW_SKILLS)
      const scoped = scopeToolsByActiveSkill(
        [activityPlanLinkMutationTool, activityPlanUnlinkMutationTool],
        getCoachSkillByName('readiness-check'),
      );
      expect(scoped.map((t) => t.name)).toEqual([
        'mutation_activity_plan_link',
        'mutation_activity_plan_unlink',
      ]);
    });

    it('stages activity_plan_link and activity_plan_unlink into pendingProposals without mutating DB directly, and preserves legacy undo snapshot restoration', async () => {
      type LinkRow = {
        id: string;
        planId: string | null;
        planWorkoutId: string;
        activityId: number;
        source: 'MANUAL' | 'AUTO';
        role: 'PRIMARY';
        autoMarkedWorkoutDone: boolean;
        linkedAt: Date;
        unlinkedAt: Date | null;
      };
      const links: LinkRow[] = [
        {
          id: 'link-old-1',
          planId: 'plan-1',
          planWorkoutId: 'w-old',
          activityId: 501,
          source: 'MANUAL',
          role: 'PRIMARY',
          autoMarkedWorkoutDone: true,
          linkedAt: new Date('2026-12-10T08:00:00Z'),
          unlinkedAt: null,
        },
      ];
      const workouts = new Map<
        string,
        {
          id: string;
          userId: string;
          planId: string;
          name: string;
          sportType: string;
          scheduledDate: Date;
          status: string;
          completedAt: Date | null;
          plan: { status: string };
        }
      >([
        [
          'w-old',
          {
            id: 'w-old',
            userId: 'athlete-1',
            planId: 'plan-1',
            name: 'Old Easy Run',
            sportType: 'RUN',
            scheduledDate: new Date('2026-12-10T00:00:00Z'),
            status: 'DONE',
            completedAt: new Date('2026-12-10T08:00:00Z'),
            plan: { status: 'ACTIVE' },
          },
        ],
        [
          'w-new',
          {
            id: 'w-new',
            userId: 'athlete-1',
            planId: 'plan-1',
            name: 'New Threshold',
            sportType: 'RUN',
            scheduledDate: new Date('2026-12-11T00:00:00Z'),
            status: 'PLANNED',
            completedAt: null,
            plan: { status: 'ACTIVE' },
          },
        ],
      ]);
      const matchStates = new Map<
        number,
        {
          activityId: number;
          userId: string;
          outcome: string;
          reason: string | null;
          candidateWorkoutIds: string[];
          suppressedAt: Date | null;
        }
      >();

      const tx = {
        activity: {
          findFirst: jest.fn(async () => ({
            id: 501,
            activityName: 'Threshold Run',
            sportType: 'RUN',
            startTime: new Date('2026-12-10T22:00:00Z'),
            timezone: 'Asia/Tokyo',
          })),
        },
        planWorkoutActivityLink: {
          findMany: jest.fn(async ({ where }: { where: Record<string, unknown> }) =>
            links
              .filter((l) => {
                if (where.unlinkedAt === null && l.unlinkedAt !== null) return false;
                if (where.activityId != null && l.activityId !== where.activityId)
                  return false;
                if (
                  where.planWorkoutId != null &&
                  l.planWorkoutId !== where.planWorkoutId
                )
                  return false;
                return true;
              })
              .map((l) => ({
                ...l,
                planWorkout: workouts.get(l.planWorkoutId) ?? null,
              })),
          ),
          updateMany: jest.fn(
            async ({
              where,
              data,
            }: {
              where: {
                id?: string;
                unlinkedAt?: null;
                OR?: Array<{
                  activityId?: { in: number[] };
                  planWorkoutId?: { in: string[] };
                }>;
              };
              data: { unlinkedAt: Date | null };
            }) => {
              let count = 0;
              for (const l of links) {
                if (where.id && l.id !== where.id) continue;
                if (where.unlinkedAt === null && l.unlinkedAt !== null) continue;
                if (where.OR) {
                  const matched = where.OR.some(
                    (cond) =>
                      (cond.activityId?.in.includes(l.activityId) ?? false) ||
                      (cond.planWorkoutId?.in.includes(l.planWorkoutId) ?? false),
                  );
                  if (!matched) continue;
                }
                l.unlinkedAt = data.unlinkedAt;
                count += 1;
              }
              return { count };
            },
          ),
          create: jest.fn(async ({ data }: { data: Omit<LinkRow, 'id'> }) => {
            const row: LinkRow = { id: `link-created-${links.length + 1}`, ...data };
            links.push(row);
            return row;
          }),
        },
        planWorkout: {
          findUnique: jest.fn(async ({ where }: { where: { id: string } }) =>
            workouts.get(where.id) ?? null,
          ),
          findMany: jest.fn(
            async ({ where }: { where: { id: { in: string[] } } }) =>
              where.id.in
                .map((id) => workouts.get(id))
                .filter(Boolean),
          ),
          updateMany: jest.fn(
            async ({
              where,
              data,
            }: {
              where: { id: string; userId: string };
              data: { status: string; completedAt: Date | null };
            }) => {
              const row = workouts.get(where.id);
              if (!row || row.userId !== where.userId) return { count: 0 };
              row.status = data.status;
              row.completedAt = data.completedAt;
              return { count: 1 };
            },
          ),
        },
        planActivityMatchState: {
          findMany: jest.fn(
            async ({ where }: { where: { activityId: { in: number[] } } }) =>
              where.activityId.in
                .map((id) => matchStates.get(id))
                .filter(Boolean),
          ),
          upsert: jest.fn(
            async ({
              where,
              create,
            }: {
              where: { activityId: number };
              create: {
                activityId: number;
                userId: string;
                outcome: string;
                reason: string | null;
                candidateWorkoutIds: string[];
                suppressedAt: Date | null;
              };
            }) => {
              matchStates.set(where.activityId, create);
              return create;
            },
          ),
          deleteMany: jest.fn(
            async ({ where }: { where: { activityId: number } }) => {
              const existed = matchStates.delete(where.activityId);
              return { count: existed ? 1 : 0 };
            },
          ),
        },
      };

      const createProposal = jest.fn(
        async (args: {
          userId: string;
          category: string;
          summary: string;
          payload: unknown;
        }) => ({
          id: `prop-${createProposal.mock.calls.length}`,
          category: args.category,
          decisionType:
            (args.payload as { kind?: string }).kind === 'activity_plan_link'
              ? 'ENTITY_ACTIVITY_PLAN_LINK'
              : 'ENTITY_ACTIVITY_PLAN_UNLINK',
          state: 'PROPOSED',
          summary: args.summary,
          payload: args.payload,
          createdAt: new Date().toISOString(),
        }),
      );
      const replaceActivityPlanLinkByHash = jest.fn();
      const removeActivityPlanLinkByHash = jest.fn();

      const ctx = {
        session: { user: { id: 'athlete-1' } },
        i18n: { t: () => '' },
        planQuery: {
          findActivityForLinkProposal: jest.fn(
            async (userId: string, hashId: string) =>
              userId === 'athlete-1' && hashId === 'act-501'
                ? {
                    ...(await tx.activity.findFirst()),
                    planWorkoutLinks: await tx.planWorkoutActivityLink.findMany(
                      {
                        where: { activityId: 501, unlinkedAt: null },
                      },
                    ),
                  }
                : null,
          ),
          findWorkoutForLinkProposal: jest.fn(
            async (userId: string, id: string) =>
              workouts.get(id)?.userId === userId ? workouts.get(id) : null,
          ),
        },
        planService: {
          replaceActivityPlanLinkByHash,
          removeActivityPlanLinkByHash,
        },
        pendingProposals: { createProposal },
      } as unknown as AiToolContext;

      await expect(
        activityPlanLinkMutationTool.execute(ctx, {
          hashId: 'other-activity',
          workoutId: 'w-new',
        }),
      ).rejects.toThrow('Activity not found');
      await expect(
        activityPlanLinkMutationTool.execute(ctx, {
          hashId: 'act-501',
          workoutId: 'other-workout',
        }),
      ).rejects.toThrow('Workout not found');
      await expect(
        activityPlanLinkMutationTool.execute(ctx, {
          hashId: 'act-501',
          workoutId: 'w-old',
        }),
      ).rejects.toThrow('already linked');
      links[0].source = 'AUTO';
      await expect(
        activityPlanUnlinkMutationTool.execute(ctx, {
          hashId: 'act-501',
        }),
      ).rejects.toThrow('locked');
      await expect(
        activityPlanLinkMutationTool.execute(ctx, {
          hashId: 'act-501',
          workoutId: 'w-new',
        }),
      ).rejects.toThrow('locked');
      links[0].source = 'MANUAL';
      expect(createProposal).not.toHaveBeenCalled();

      // 1) Propose link: validates ownership & stages proposal without mutating DB
      const linkResult = await activityPlanLinkMutationTool.execute(ctx, {
        hashId: 'act-501',
        workoutId: 'w-new',
      });
      expect(linkResult).toMatchObject({
        kind: 'pending_entity_proposal',
        status: 'PENDING_UI_CONFIRMATION',
        category: 'activities',
        proposal: {
          decisionType: 'ENTITY_ACTIVITY_PLAN_LINK',
          payload: {
            kind: 'activity_plan_link',
            activityDate: '2026-12-11',
            hashId: 'act-501',
            workoutId: 'w-new',
            previousWorkoutId: 'w-old',
          },
        },
      });
      expect(replaceActivityPlanLinkByHash).not.toHaveBeenCalled();

      // 2) Propose unlink: validates active links & stages proposal without mutating DB
      const unlinkResult = await activityPlanUnlinkMutationTool.execute(ctx, {
        hashId: 'act-501',
      });
      expect(unlinkResult).toMatchObject({
        kind: 'pending_entity_proposal',
        status: 'PENDING_UI_CONFIRMATION',
        category: 'activities',
        proposal: {
          decisionType: 'ENTITY_ACTIVITY_PLAN_UNLINK',
          payload: {
            kind: 'activity_plan_unlink',
            activityDate: '2026-12-11',
            hashId: 'act-501',
          },
        },
      });
      expect(removeActivityPlanLinkByHash).not.toHaveBeenCalled();

      // 3) Legacy undo handler remains registered & functional for historical receipts
      links[0].unlinkedAt = new Date('2026-12-11T10:00:00Z');
      workouts.get('w-old')!.status = 'PLANNED';
      workouts.get('w-old')!.completedAt = null;
      await activityPlanLinkMutationBundle.undoHandler({
        prisma: tx as never,
        users: {} as never,
        userId: 'athlete-1',
        reverseData: {
          activityId: 501,
          hashId: 'act-501',
          targetWorkoutId: 'w-new',
          previousLinkedPlanWorkoutId: 'w-old',
          priorLinks: [
            {
              id: 'link-old-1',
              planId: 'plan-1',
              planWorkoutId: 'w-old',
              activityId: 501,
              source: 'MANUAL',
              role: 'PRIMARY',
              autoMarkedWorkoutDone: true,
              linkedAt: '2026-12-10T08:00:00.000Z',
            },
          ],
          priorWorkouts: [
            {
              workoutId: 'w-old',
              status: 'DONE',
              completedAt: '2026-12-10T08:00:00.000Z',
            },
          ],
          priorMatchStates: [],
        },
      });
      expect(links.filter((l) => l.unlinkedAt === null).map((l) => l.id)).toEqual([
        'link-old-1',
      ]);
      expect(workouts.get('w-old')?.status).toBe('DONE');
    });
  });
});
