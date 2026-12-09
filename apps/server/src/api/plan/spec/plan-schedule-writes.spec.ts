import { describe, expect, it } from '@jest/globals';
import { PlanWriteSupport } from '../application/plan-write.support';
import { PlanLoadEstimatorService } from '../application/plan-load-estimator.service';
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
    calendarValidation: {
      assertCandidate: async () => undefined,
      assertStored: async () => undefined,
    },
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
    Object.assign(s.service, {
      workouts: {
        findMany: async ({ where }: any) => where.planId === null
          ? [independent]
          : [{ ...linkedWorkout, plan: s.plan() }],
      },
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
});
