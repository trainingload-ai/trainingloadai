import { describe, expect, it, jest } from '@jest/globals';
import { PlanWriteSupport } from '../application/plan-write.support';

function createPlanWriteSupportHarness(options: {
  hasEarlier?: boolean;
  hasLater?: boolean;
}) {
  const capturedWhere: Array<Record<string, unknown>> = [];
  const plans = {
    findUnique: jest.fn(async (args: any) => {
      if (args.select) {
        return {
          id: 'plan-1',
          userId: 'user-1',
          planningMode: 'ROLLING',
          status: 'ACTIVE',
          startDate: new Date('2026-12-01T00:00:00.000Z'),
        };
      }
      if (args.include?.workouts?.where) {
        capturedWhere.push(args.include.workouts.where);
      }
      return {
        id: 'plan-1',
        userId: 'user-1',
        title: 'Primary Plan',
        planningMode: 'ROLLING',
        status: 'ACTIVE',
        startDate: new Date('2026-12-01T00:00:00.000Z'),
        endDate: null,
        createdAt: new Date('2026-12-01T00:00:00.000Z'),
        updatedAt: new Date('2026-12-01T00:00:00.000Z'),
        workouts: [],
      };
    }),
  };

  const workouts = {
    findFirst: jest.fn(async (args: any) => {
      const dateCond = args?.where?.scheduledDate;
      if (dateCond?.lt) {
        return options.hasEarlier ? { id: 'wk-earlier' } : null;
      }
      if (dateCond?.gt) {
        return options.hasLater ? { id: 'wk-later' } : null;
      }
      return { scheduledDate: new Date('2027-12-13T00:00:00.000Z') };
    }),
  };

  const support = Object.create(PlanWriteSupport.prototype) as PlanWriteSupport;
  (support as any).plans = plans;
  (support as any).workouts = workouts;
  (support as any).attachActualLoadToWorkouts = jest.fn(async () => undefined);
  (support as any).resolvePlanTargetsForRead = jest.fn(
    async (_userId: string, plan: any) => plan,
  );
  (support as any).normalizePlanRow = jest.fn((plan: any) => ({
    id: plan.id,
    title: plan.title,
    workouts: plan.workouts,
  }));

  return { support, plans, workouts, capturedWhere };
}

describe('LP04: PlanWriteSupport home read window pruning and boundary metadata', () => {
  it('prunes distant future workouts for scope=home without extending to 365d latestWorkout', async () => {
    const { support, workouts, capturedWhere } = createPlanWriteSupportHarness({
      hasEarlier: true,
      hasLater: true,
    });

    const result = await support.getPlanDetail('user-1', 'plan-1', {
      scope: 'home',
    });

    // Must not extend the home window to 2027-12-13
    const win = result.plan.workoutWindow!;
    expect(win.bounded).toBe(true);
    expect(win.hasEarlierWorkouts).toBe(true);
    expect(win.hasLaterWorkouts).toBe(true);
    const spanDays =
      (Date.parse(win.through) - Date.parse(win.from)) / (24 * 60 * 60 * 1000);
    expect(spanDays).toBe(28);
    expect(capturedWhere).toHaveLength(1);
    // Only the two boundary existence checks run (lt / gt), not the latestWorkout extension query
    expect(workouts.findFirst).toHaveBeenCalledTimes(2);
  });

  it('distinguishes empty history and no distant workouts cleanly', async () => {
    const { support } = createPlanWriteSupportHarness({
      hasEarlier: false,
      hasLater: false,
    });

    const result = await support.getPlanDetail('user-1', 'plan-1', {
      scope: 'home',
    });

    expect(result.plan.workoutWindow).toMatchObject({
      bounded: true,
      hasEarlierWorkouts: false,
      hasLaterWorkouts: false,
    });
  });

  it('honors explicit from/through range without silently extending to distant future', async () => {
    const { support } = createPlanWriteSupportHarness({
      hasEarlier: true,
      hasLater: true,
    });

    const result = await support.getPlanDetail('user-1', 'plan-1', {
      from: '2026-12-07',
      through: '2026-12-21',
    });

    expect(result.plan.workoutWindow).toEqual({
      from: '2026-12-07',
      through: '2026-12-21',
      bounded: true,
      hasEarlierWorkouts: true,
      hasLaterWorkouts: true,
    });
  });
});
