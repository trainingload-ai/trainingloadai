import { describe, expect, it, jest } from '@jest/globals';
import * as calendarDates from '../plan-link-calendar.util';
import * as schedule from '@shared/plan-calendar';
import { PlanCalendarValidationService } from '../application/plan-calendar-validation.service';
import { PlanWriteSupport } from '../application/plan-write.support';
import { PlanLoadEstimatorService } from '../application/plan-load-estimator.service';
import { PlanSummaryService } from '../application/plan-summary.service';
import { WorkoutService } from '@/api/workout/workout.service';
import { WorkoutDefinitionService } from '@/api/workout/workout-definition.service';
import { WorkoutCodecRegistry } from '@/api/workout/workout-codec.registry';
import { EnduranceWorkoutCodec } from '@/api/workout/codecs/endurance-workout.codec';
import { StrengthWorkoutCodec } from '@/api/workout/codecs/strength-workout.codec';
import { FreeformWorkoutCodec } from '@/api/workout/codecs/freeform-workout.codec';
import { PlanWorkoutMutabilityPolicy } from '../application/plan-workout-mutability.policy';
import type { ScheduleConstraints } from '@shared/plan-calendar';

const constraints: ScheduleConstraints = {
  version: 1,
  revision: 1,
  calendarTimeZone: 'Asia/Shanghai',
  fixedRestWeekdays: [3, 5],
  unavailableDates: [],
  availableDateOverrides: [],
  effectiveFrom: '2026-11-16',
  confirmation: { source: 'USER', reference: 'message-1' },
};
const dto = (dayIndex: number) => ({
  weekIndex: 1,
  dayIndex,
  sportType: 'RUN' as const,
  definition: {
    kind: 'FREEFORM' as const,
    version: 1 as const,
    source: 'STRUCTURE' as const,
    structure: {
      kind: 'FREEFORM' as const,
      version: 1 as const,
      text: 'Easy session',
      durationSeconds: 1800,
    },
  },
});

/** The in-memory database boundary rolls back transactions; all write and calendar logic is real. */
function setup(
  status = 'DRAFT',
  useConstraints = true,
  timezone: string | null = 'Asia/Shanghai',
) {
  let plan: any = {
    id: 'p',
    userId: 'u',
    title: 'Base',
    sourceType: 'MANUAL',
    periodWeeks: 1,
    status,
    startDate: status === 'DRAFT' ? null : new Date('2099-11-22T00:00:00Z'),
    generationMetadata: useConstraints
      ? { scheduleConstraints: constraints }
      : {},
  };
  let rows: any[] = [
    {
      id: 'a',
      userId: 'u',
      planId: 'p',
      dayOffset: 3,
      sessionIndex: 1,
      status: 'PLANNED',
      structureKind: 'FREEFORM',
      sportType: 'RUN',
      text: 'Easy session',
      links: [],
      scheduledDate:
        status === 'DRAFT' ? null : new Date('2099-11-25T00:00:00Z'),
      plannedDurationSeconds: 1800,
    },
  ];
  const matches = (row: any, where: any) =>
    Object.entries(where ?? {}).every(([key, value]) =>
      typeof value === 'object' && value !== null ? true : row[key] === value,
    );
  const hydrate = (row: any) =>
    row ? { ...row, plan: { ...plan }, links: row.links ?? [] } : null;
  const workouts = {
    findMany: async ({ where }: any) =>
      rows.filter((row) => matches(row, where)).map(hydrate),
    findFirst: async ({ where }: any) =>
      hydrate(rows.find((row) => matches(row, where))),
    findUnique: async ({ where }: any) =>
      hydrate(rows.find((row) => row.id === where.id)),
    create: async ({ data }: any) => {
      const row = { id: `new-${rows.length}`, links: [], ...data };
      rows.push(row);
      return hydrate(row);
    },
    update: async ({ where, data }: any) => {
      const row = rows.find((row) => row.id === where.id);
      Object.assign(row, data);
      return hydrate(row);
    },
    updateExternalMappings: async () => undefined,
    deleteExercises: async () => undefined,
  };
  const workoutService = new WorkoutService({} as never);
  const service = Object.create(PlanWriteSupport.prototype) as PlanWriteSupport;
  Object.assign(service, {
    calendarValidation: new PlanCalendarValidationService({
      otherWorkouts: async () => [],
      activePlans: async () => [],
      changedDates: async () => [],
    } as never),
    prisma: {
      $transaction: async (run: any) => {
        const saved = structuredClone({ plan, rows });
        try {
          return await run({});
        } catch (e) {
          plan = saved.plan;
          rows = saved.rows;
          throw e;
        }
      },
    },
    plans: {
      findFirst: async () => null,
      findUnique: async () => ({ ...plan, workouts: rows }),
      update: async ({ data }: any) => {
        Object.assign(plan, data);
        return { ...plan };
      },
    },
    workouts,
    workoutService,
    workoutDefinitionService: new WorkoutDefinitionService(
      new WorkoutCodecRegistry(
        new EnduranceWorkoutCodec(workoutService),
        new StrengthWorkoutCodec(),
        new FreeformWorkoutCodec(),
      ),
    ),
    links: {
      findFirst: async () => null,
      deleteSteps: async () => undefined,
      updateManyMappings: async () => undefined,
    },
    userService: { getPreferredTimezone: async () => timezone },
    workoutMutability: new PlanWorkoutMutabilityPolicy(),
    planLoadEstimator: Object.assign(new PlanLoadEstimatorService(
      {} as never, { getComposedUserProfile: async () => ({}) } as never, workoutService, {} as never, {} as never,
    ), {
      applyForPlan: async () => undefined,
      applyForWorkout: async () => undefined,
    }),
    coachContext: {
      ensureContext: async () => undefined,
      appendEvent: async () => undefined,
    },
    logger: { warn: () => undefined },
  });
  return { service, plan: () => plan, rows: () => rows };
}

describe('plan calendar write boundaries', () => {
  it.each(['move', 'postpone', 'edit plan'])(
    'rejects moving a future session into the past via %s',
    async (kind) => {
      const s = setup('ACTIVE', false, 'Asia/Shanghai');
      jest.useFakeTimers({ now: new Date('2099-11-24T16:30:00Z') });
      try {
        const change =
          kind === 'edit plan'
            ? s.service.updatePlan('u', 'p', {
                workouts: [{ ...dto(3), id: 'a' }],
              })
            : s.service.updateWorkout('u', 'p', 'a', {
                ...dto(3),
                ...(kind === 'postpone' ? { reason: 'postpone' } : {}),
              });
        await expect(change).rejects.toThrow(
          'Historical workouts cannot be changed',
        );
        expect(s.rows()).toMatchObject([
          { id: 'a', status: 'PLANNED', dayOffset: 3 },
        ]);
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it('rejects duplicate or conflicting workout edits instead of silently keeping the last version', async () => {
    const s = setup('ACTIVE', false);
    await expect(
      s.service.updatePlan('u', 'p', {
        workouts: [
          { ...dto(2), id: 'a' },
          { ...dto(3), id: 'a' },
        ],
      }),
    ).rejects.toThrow(/only once/);
    await expect(
      s.service.updatePlan('u', 'p', {
        workouts: [{ ...dto(2), id: 'a' }],
        deletedWorkoutIds: ['a'],
      }),
    ).rejects.toThrow(/only once/);
    expect(s.rows()).toMatchObject([{ id: 'a', dayOffset: 3 }]);
  });

  it.each(['add', 'edit', 'postpone'])(
    'propagates load conflicts and rolls back the %s',
    async (kind) => {
      const s = setup('ACTIVE', false);
      const conflict = { code: 'P2034' };
      Object.assign(s.service, {
        planLoadEstimator: {
          applyForWorkout: async () => {
            throw conflict;
          },
        },
      });
      const change =
        kind === 'add'
          ? s.service.addWorkout('u', 'p', dto(2))
          : s.service.updateWorkout('u', 'p', 'a', {
              ...dto(2),
              ...(kind === 'postpone' ? { reason: 'postpone' } : {}),
            });
      await expect(change).rejects.toBe(conflict);
      expect(s.rows()).toMatchObject([
        { id: 'a', status: 'PLANNED', dayOffset: 3 },
      ]);
    },
  );

  it('uses the activation timezone to reject newly added workouts that are already in the past', async () => {
    const s = setup('ACTIVE', false, 'UTC');
    s.plan().activationTimezone = 'Asia/Shanghai';
    jest.useFakeTimers({ now: new Date('2099-11-24T16:30:00Z') });
    try {
      await expect(
        s.service.createPlanWorkout('u', 'p', {
          ...dto(3),
          scheduledDate: '2099-11-24',
        }),
      ).rejects.toThrow('Historical workouts cannot be changed');
      expect(s.rows()).toHaveLength(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('validates projected workout dates once before activating a plan', async () => {
    const s = setup('DRAFT', false);
    const validate = jest.spyOn(schedule, 'assessPlanSchedule');
    try {
      await s.service.activatePlan('u', 'p', '2099-11-22', undefined, {
        validatedStartPreview: true,
      });
      expect(validate).toHaveBeenCalledTimes(1);
      expect(validate.mock.calls[0][0]).toMatchObject({
        projectDates: false,
        workouts: [{ id: 'a', scheduledDate: '2099-11-25' }],
      });
    } finally {
      validate.mockRestore();
    }
  });

  it('uses the future plan origin and UTC day boundaries consistently in the list and summary', async () => {
    const s = setup('ACTIVE', false);
    Object.assign(s.plan(), { planningMode: 'ROLLING', periodWeeks: null });
    const findMany = jest.fn(async () => [
      {
        ...s.rows()[0],
        links: [{ activityId: 1, role: 'PRIMARY', unlinkedAt: null }],
      },
      {
        ...s.rows()[0],
        id: 'b',
        status: 'DONE',
        links: [{ activityId: 2, role: 'PRIMARY', unlinkedAt: null }],
      },
    ]);
    const batchGetActualLoad = jest.fn(
      async () => new Map([[2, { actualLoad: 22 }]]),
    );
    Object.assign(s.service, {
      plans: { findMany: async () => [s.plan()] },
      workouts: { findMany },
      loadReadout: { batchGetActualLoad },
      planSummary: Object.create(PlanSummaryService.prototype),
    });
    jest.useFakeTimers({ now: new Date('2099-01-01T12:34:56Z') });
    try {
      const { plans } = await s.service.listPlans('u');
      const range = { from: '2099-10-25', through: '2100-02-14' };
      expect(plans[0]).toMatchObject({
        workoutWindow: { ...range, bounded: true },
        generationCoverage: range,
        workoutCount: 2,
        completedWorkoutCount: 1,
        actualLoadTotal: 22,
      });
      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            userId: 'u',
            OR: [
              {
                planId: 'p',
                scheduledDate: {
                  gte: new Date(range.from),
                  lte: new Date(range.through),
                },
              },
            ],
          },
        }),
      );
      expect(batchGetActualLoad).toHaveBeenCalledWith([2]);
    } finally {
      jest.useRealTimers();
    }
  });

  it('hydrates activity loads from the caller transaction for both plan and workout details', async () => {
    const s = setup('ACTIVE', false);
    const tx = { name: 'calendar-edit' };
    s.rows()[0].links = [{ role: 'PRIMARY', activityId: 5, unlinkedAt: null }];
    const batchGetActualLoad = jest.fn(
      async () => new Map([[5, { actualLoad: 44 }]]),
    );
    Object.assign(s.service, { loadReadout: { batchGetActualLoad } });
    await s.service.getPlanDetail('u', 'p', tx as never);
    await s.service.getWorkoutDetail('u', 'p', 'a', tx as never);
    expect(batchGetActualLoad).toHaveBeenNthCalledWith(1, [5], tx);
    expect(batchGetActualLoad).toHaveBeenNthCalledWith(2, [5], tx);
  });

  it('reads one candidate set and one timezone for a paused plan with several workouts', async () => {
    const s = setup('PAUSED', false);
    const original = s.rows()[0];
    s.rows().push(
      { ...original, id: 'b', sessionIndex: 2 },
      { ...original, id: 'c', sessionIndex: 3 },
    );
    const getPreferredTimezone = jest.fn(async () => 'UTC');
    const findMany = jest.fn(async () => s.rows());
    Object.assign(s.service, {
      userService: { getPreferredTimezone },
      workouts: { findMany },
    });
    const result = await s.service.activatePlan(
      'u',
      'p',
      undefined,
      undefined,
      { validatedStartPreview: true },
    );
    expect(result.plan?.workouts).toHaveLength(3);
    expect(getPreferredTimezone).toHaveBeenCalledTimes(1);
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['2027-02-29', '2027-03-01'],
    ['2028-02-29', '2028-02-30'],
    ['2028-03-01', '2028-02-29'],
  ])(
    'rejects invalid calendar ranges from %s to %s before reading',
    async (start, end) => {
      const { service } = setup('ACTIVE', false);
      const findMany = jest.fn(async () => []);
      Object.assign(service, { workouts: { findMany } });
      await expect(
        service.listScheduledWorkouts('u', start, end),
      ).rejects.toThrow('Invalid scheduled workout date range');
      expect(findMany).not.toHaveBeenCalled();
    },
  );

  it('uses a single clock per plan and refreshes it on the next request across midnight', async () => {
    const s = setup('ACTIVE', true, 'UTC');
    const clock = jest.spyOn(calendarDates, 'activityCalendarYmdInZone');
    const row = s.rows()[0];
    const sessions = [
      { ...row, plan: s.plan() },
      { ...row, id: 'b', sessionIndex: 2, plan: s.plan() },
      { ...row, id: 'legacy', planId: null, plan: null },
    ];
    Object.assign(s.service, { workouts: { findMany: async () => sessions } });
    jest.useFakeTimers({ now: new Date('2099-11-24T15:59:59Z') });
    try {
      const read = () =>
        s.service.listScheduledWorkouts('u', '2099-11-25', '2099-11-25');
      const before = await read();
      expect(clock).toHaveBeenCalledTimes(2);
      expect(before.inPlan.map((w) => w.calendarTodayYmd)).toEqual([
        '2099-11-24',
        '2099-11-24',
      ]);
      jest.advanceTimersByTime(1000);
      const after = await read();
      expect(clock).toHaveBeenCalledTimes(4);
      expect(after.inPlan.map((w) => w.calendarTodayYmd)).toEqual([
        '2099-11-25',
        '2099-11-25',
      ]);
      expect(after.independent).toMatchObject([
        {
          id: 'legacy',
          calendarTodayYmd: '2099-11-24',
          calendarMoveAllowed: false,
        },
      ]);
    } finally {
      clock.mockRestore();
      jest.useRealTimers();
    }
  });

  it('includes actual activity loads when reading historical planned and independent sessions', async () => {
    const s = setup('ACTIVE', false);
    const linkedWorkout = {
      ...s.rows()[0],
      status: 'DONE',
      scheduledDate: new Date('2026-10-12T00:00:00Z'),
      links: [{
        id: 'primary',
        activityId: 42,
        role: 'PRIMARY',
        unlinkedAt: null,
        activity: { hashId: 'activity-42', activityName: 'Strength session' },
      }],
    };
    const independent = {
      ...linkedWorkout,
      id: 'independent',
      planId: null,
      plan: null,
      links: [{ ...linkedWorkout.links[0], activityId: 43 }],
    };
    const requests: number[][] = [];
    const resolveWorkouts = jest.fn(
      async (_userId: string, rows: unknown[]) => rows,
    );
    Object.assign(s.service, {
      workouts: {
        findMany: async () => [
          { ...linkedWorkout, plan: s.plan() },
          independent,
        ],
      },
      workoutTargetResolver: { resolveWorkouts },
      loadReadout: {
        batchGetActualLoad: async (ids: number[]) => {
          requests.push(ids);
          return new Map([
            [42, { actualLoad: 68, actualLoadSource: 'SESSION_RPE' }],
            [43, { actualLoad: 34, actualLoadSource: 'SESSION_RPE' }],
          ]);
        },
      },
    });
    const result = await s.service.listScheduledWorkouts('u', '2026-10-12', '2026-10-18');
    expect(result.inPlan[0].links[0]).toMatchObject({
      actualLoad: 68, actualLoadSource: 'SESSION_RPE',
    });
    expect(result.independent[0].links[0]).toMatchObject({
      actualLoad: 34, actualLoadSource: 'SESSION_RPE',
    });
    expect(requests).toEqual([[42, 43]]);
    expect(resolveWorkouts).toHaveBeenCalledTimes(1);
    expect(resolveWorkouts.mock.calls[0][1]).toHaveLength(2);
  });

  it.each([undefined, 1])(
    'moves a workout into an occupied day using an available session (preferred %s)',
    async (sessionIndex) => {
      const s = setup('ACTIVE', false);
      s.rows().push({
        ...s.rows()[0],
        id: 'target',
        dayOffset: 6,
        scheduledDate: new Date('2099-11-28T00:00:00Z'),
      });
      const result = await s.service.updateWorkout('u', 'p', 'a', {
        ...dto(7),
        sessionIndex,
      });
      expect(result.workout).toMatchObject({ dayOffset: 6, sessionIndex: 2 });
      expect(s.rows().find((row) => row.id === 'target')).toMatchObject({
        dayOffset: 6,
        sessionIndex: 1,
      });
    },
  );

  it('preserves the session when editing without changing the workout date', async () => {
    const s = setup('ACTIVE', false);
    s.rows()[0].sessionIndex = 2;
    const result = await s.service.updateWorkout('u', 'p', 'a', dto(4));
    expect(result.workout.sessionIndex).toBe(2);
  });

  it('requires a fresh coach preview for legacy direct DRAFT activation', async () => {
    const s = setup('DRAFT', false, null);
    await expect(
      s.service.activatePlan('u', 'p', '2026-11-22'),
    ).rejects.toMatchObject({
      response: { code: 'PLAN_START_REASSESSMENT_REQUIRED' },
    });
  });

  it('uses UTC calendar dates for a new athlete without a preferred time zone', async () => {
    const s = setup('DRAFT', false, null);
    const result = await s.service.activatePlan(
      'u',
      'p',
      undefined,
      undefined,
      { validatedStartPreview: true },
    );
    expect(result.plan?.startDate).toBe(new Date().toISOString().slice(0, 10));
  });
  it('uses an explicit date without computing today for an athlete without a time zone', async () => {
    const s = setup('DRAFT', false, null);
    const result = await s.service.activatePlan(
      'u',
      'p',
      '2026-11-22',
      undefined,
      { validatedStartPreview: true },
    );
    expect(result.plan?.startDate).toBe('2026-11-22');
  });
  it('resumes the original start date when an athlete has no preferred time zone', async () => {
    const s = setup('PAUSED', false, null);
    const result = await s.service.activatePlan(
      'u',
      'p',
      undefined,
      undefined,
      { validatedStartPreview: true },
    );
    expect(result.plan?.startDate).toBe('2099-11-22');
  });
  it('rejects Sunday activation when a Monday draft would put sessions on Wednesday rest', async () => {
    const s = setup();
    await expect(
      s.service.activatePlan('u', 'p', '2026-11-22', undefined, {
        validatedStartPreview: true,
      }),
    ).rejects.toMatchObject({
      response: {
        code: 'PLAN_SCHEDULE_INVALID',
        issues: [{ code: 'FIXED_REST_DAY', date: '2026-11-25' }],
      },
    });
    expect(s.plan().status).toBe('DRAFT');
    expect(s.rows()[0].scheduledDate).toBeNull();
  });
  it('keeps unknown historical weekday constraints unknown during a validated activation', async () => {
    const s = setup('DRAFT', false);
    const result = await s.service.activatePlan(
      'u',
      'p',
      '2026-11-22',
      undefined,
      { validatedStartPreview: true },
    );
    expect(result.plan?.startDate).toBe('2026-11-22');
    expect(result.plan?.workouts[0].scheduledDate).toBe('2026-11-25');
  });
  it('rolls back a single edit that moves onto a fixed rest day', async () => {
    const s = setup('ACTIVE');
    // 2099-11-22 is Sunday; day 4 falls on Wednesday.
    s.rows()[0].dayOffset = 1;
    s.rows()[0].scheduledDate = new Date('2099-11-23T00:00:00Z');
    await expect(
      s.service.updateWorkout('u', 'p', 'a', dto(4)),
    ).rejects.toMatchObject({ response: { code: 'PLAN_SCHEDULE_INVALID' } });
    expect(s.rows()[0].dayOffset).toBe(1);
  });
  it('checks combined daily duration after a batch rather than rejecting an intermediate exchange', async () => {
    const s = setup('ACTIVE');
    s.plan().generationMetadata.qualityContract = { maxDailyMinutes: 30 };
    s.rows()[0].dayOffset = 1;
    s.rows()[0].scheduledDate = new Date('2099-11-23T00:00:00Z');
    s.rows().push({
      ...s.rows()[0],
      id: 'b',
      dayOffset: 2,
      scheduledDate: new Date('2099-11-24T00:00:00Z'),
    });
    const result = await s.service.updateWorkouts('u', 'p', [
      { workoutId: 'a', dto: dto(3) },
      { workoutId: 'b', dto: dto(2) },
    ]);
    expect(result.after.map((w) => w?.scheduledDate)).toEqual([
      '2099-11-24',
      '2099-11-23',
    ]);
    await expect(
      s.service.updateWorkouts('u', 'p', [
        { workoutId: 'a', dto: { ...dto(2), sessionIndex: 2 } },
      ]),
    ).rejects.toMatchObject({
      response: { issues: [{ code: 'DAILY_TIME_BUDGET', date: '2099-11-23' }] },
    });
    expect(s.rows()[0].dayOffset).toBe(2);
  });
  it('atomically replaces only allowedDays with confirmed rules, retaining other limits and history', async () => {
    const s = setup();
    s.plan().generationMetadata.qualityContract = {
      allowedDays: [1],
      maxDailyMinutes: 60,
      requiredSports: ['RUN'],
    };
    const result = await s.service.updatePlan('u', 'p', {
      scheduleConstraints: { ...constraints, revision: 2 },
      qualityContractTransition: {
        mode: 'REPLACE_ALLOWED_DAYS',
        allowedDays: null,
      },
    });
    expect(result.plan?.generationMetadata).toMatchObject({
      scheduleConstraints: { revision: 2 },
      qualityContract: { maxDailyMinutes: 60, requiredSports: ['RUN'] },
      scheduleConstraintHistory: [{ qualityContract: { allowedDays: [1] } }],
    });
    expect(
      (result.plan?.generationMetadata as any).qualityContract.allowedDays,
    ).toBeUndefined();
  });
  it('resumes without moving completed or historical dates and rejects a new origin', async () => {
    const s = setup('PAUSED');
    s.rows()[0].status = 'DONE';
    const result = await s.service.activatePlan(
      'u',
      'p',
      undefined,
      undefined,
      { validatedStartPreview: true },
    );
    expect(result.plan?.startDate).toBe('2099-11-22');
    expect(result.plan?.workouts[0].scheduledDate).toBe('2099-11-25');
    const other = setup('PAUSED');
    await expect(
      other.service.activatePlan('u', 'p', '2099-11-23'),
    ).rejects.toThrow('Resuming a plan cannot change its start date');
  });

  it('ignores historical unscheduled workouts on ACTIVE/PAUSED plans while still enforcing Sunday rest and daily time limits on real scheduled workouts', async () => {
    const s = setup('ACTIVE', true, 'Asia/Shanghai');
    // 2099-11-23 is Monday: dayOffset 0 = Mon, 1 = Tue (2099-11-24), 2 = Wed (2099-11-25), 6 = Sun (2099-11-29).
    s.plan().startDate = new Date('2099-11-23T00:00:00Z');
    s.plan().periodWeeks = 2;
    s.plan().generationMetadata = {
      scheduleConstraints: {
        ...constraints,
        fixedRestWeekdays: [7],
        effectiveFrom: '2099-11-23',
      },
      qualityContract: { maxDailyMinutes: 70 },
    };
    s.rows()[0].dayOffset = 1;
    s.rows()[0].scheduledDate = new Date('2099-11-24T00:00:00Z');
    s.rows()[0].plannedDurationSeconds = 40 * 60;
    // Historical merged DRAFT/CANCELLED rows preserved with scheduledDate = null
    // whose dayOffset lands on Sunday and overlaps Tuesday's 40m session with 60m.
    s.rows().push(
      {
        ...s.rows()[0],
        id: 'legacy-null-tue',
        dayOffset: 1,
        sessionIndex: 2,
        scheduledDate: null,
        plannedDurationSeconds: 60 * 60,
      },
      {
        ...s.rows()[0],
        id: 'legacy-null-sun',
        dayOffset: 6,
        sessionIndex: 1,
        scheduledDate: null,
        plannedDurationSeconds: 50 * 60,
      },
    );

    // Valid edit on Tuesday (45m <= 70m, not Sunday) must succeed despite legacy null-date overlap.
    const updated = await s.service.updateWorkout('u', 'p', 'a', {
      ...dto(2),
      definition: {
        kind: 'FREEFORM',
        version: 1,
        source: 'STRUCTURE',
        structure: {
          kind: 'FREEFORM',
          version: 1,
          text: 'Updated easy run',
          durationSeconds: 45 * 60,
        },
      },
    });
    expect(updated.workout.scheduledDate).toBe('2099-11-24');

    // Valid new scheduled workout on Wednesday (dayIndex 3, 2099-11-25) must also succeed.
    const added = await s.service.addWorkout('u', 'p', dto(3));
    expect(added.workout.scheduledDate).toBe('2099-11-25');

    // Updating scheduleConstraints on ACTIVE plan must not pull legacy null-date rows into validation.
    const ruleUpdated = await s.service.updatePlan('u', 'p', {
      scheduleConstraints: {
        ...constraints,
        revision: 2,
        fixedRestWeekdays: [7],
        effectiveFrom: '2099-11-23',
      },
      qualityContractTransition: { mode: 'INHERIT' },
    });
    expect(ruleUpdated.plan?.generationMetadata).toMatchObject({
      scheduleConstraints: { revision: 2, fixedRestWeekdays: [7] },
    });

    // Moving a real scheduled workout onto Sunday (dayIndex 7 -> 2099-11-29) MUST still reject 422.
    await expect(
      s.service.updateWorkout('u', 'p', 'a', dto(7)),
    ).rejects.toMatchObject({
      response: {
        code: 'PLAN_SCHEDULE_INVALID',
        issues: expect.arrayContaining([
          expect.objectContaining({
            code: 'FIXED_REST_DAY',
            date: '2099-11-29',
          }),
        ]),
      },
    });

    // Adding another real 45m workout on Tuesday (45m + 45m = 90m > 70m hard limit) MUST still reject 422.
    await expect(
      s.service.addWorkout('u', 'p', {
        ...dto(2),
        sessionIndex: 3,
        definition: {
          kind: 'FREEFORM',
          version: 1,
          source: 'STRUCTURE',
          structure: {
            kind: 'FREEFORM',
            version: 1,
            text: 'Second Tuesday run',
            durationSeconds: 45 * 60,
          },
        },
      }),
    ).rejects.toMatchObject({
      response: {
        code: 'PLAN_SCHEDULE_INVALID',
        issues: expect.arrayContaining([
          expect.objectContaining({
            code: 'DAILY_TIME_BUDGET',
            date: '2099-11-24',
          }),
        ]),
      },
    });

    // Resuming a PAUSED plan with legacy null-date rows must not project them onto Sunday.
    s.plan().status = 'PAUSED';
    const resumed = await s.service.activatePlan(
      'u',
      'p',
      undefined,
      undefined,
      { validatedStartPreview: true },
    );
    expect(resumed.plan?.status).toBe('ACTIVE');
    expect(
      s.rows().find((row) => row.id === 'legacy-null-sun')?.scheduledDate,
    ).toBeNull();

    // Activating a DRAFT plan (projectDates: true) MUST still project null-date rows and reject Sunday conflict.
    const draftSetup = setup('DRAFT', true, 'Asia/Shanghai');
    draftSetup.plan().periodWeeks = 1;
    draftSetup.plan().generationMetadata = {
      scheduleConstraints: {
        ...constraints,
        fixedRestWeekdays: [7],
        effectiveFrom: '2099-11-23',
      },
      qualityContract: { maxDailyMinutes: 70 },
    };
    draftSetup.rows()[0].dayOffset = 6;
    draftSetup.rows()[0].scheduledDate = null;
    await expect(
      draftSetup.service.activatePlan('u', 'p', '2099-11-23', undefined, {
        validatedStartPreview: true,
      }),
    ).rejects.toMatchObject({
      response: {
        code: 'PLAN_SCHEDULE_INVALID',
        issues: expect.arrayContaining([
          expect.objectContaining({
            code: 'FIXED_REST_DAY',
            date: '2099-11-29',
          }),
        ]),
      },
    });
  });
});
