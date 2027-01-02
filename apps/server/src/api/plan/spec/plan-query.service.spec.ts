import { describe, expect, it, jest } from '@jest/globals';
import { PlanQueryService } from '../application/plan-query.service';
import { readyActivityWhere } from '@/utils/activity-ready-where';

describe('PlanQueryService.findExportablePlan', () => {
  it('excludes THIRD_PARTY workouts in query filter while preserving TRAININGLOADAI and EXTERNAL_AI', async () => {
    const findFirst = jest.fn(async () => ({
      id: 'plan-1',
      workouts: [],
    }));
    const service = new PlanQueryService(
      {} as never,
      { findFirst } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const today = new Date('2026-12-18T00:00:00Z');
    await service.findExportablePlan({
      userId: 'user-1',
      planId: 'plan-1',
      today,
    });

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          workouts: expect.objectContaining({
            where: expect.objectContaining({
              origin: { not: 'THIRD_PARTY' },
              scheduledDate: { gte: today },
            }),
          }),
        }),
      }),
    );
  });

  it('filters links by readyActivityWhere in findCoachPlanSnapshot and findFitnessTestWorkout', async () => {
    const planFindFirst = jest
      .fn<(...args: unknown[]) => Promise<unknown>>()
      .mockResolvedValueOnce({ id: 'plan-1', planningMode: 'FIXED' })
      .mockResolvedValueOnce({ id: 'plan-1', workouts: [] });
    const workoutFindFirst = jest.fn(async () => null);
    const service = new PlanQueryService(
      {} as never,
      { findFirst: planFindFirst } as never,
      { findFirst: workoutFindFirst } as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await service.findCoachPlanSnapshot({
      userId: 'user-1',
      planId: 'plan-1',
    });

    expect(planFindFirst).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        include: expect.objectContaining({
          workouts: expect.objectContaining({
            include: expect.objectContaining({
              links: expect.objectContaining({
                where: {
                  unlinkedAt: null,
                  activity: readyActivityWhere({ userId: 'user-1' }),
                },
              }),
            }),
          }),
        }),
      }),
    );

    await service.findFitnessTestWorkout('user-1', 'workout-1');

    expect(workoutFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          links: expect.objectContaining({
            where: {
              unlinkedAt: null,
              role: 'PRIMARY',
              activity: readyActivityWhere({ userId: 'user-1' }),
            },
          }),
        }),
      }),
    );
  });
});
