import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { PlanWriteSupport } from '../application/plan-write.support';
import { PlanWorkoutMutabilityPolicy } from '../application/plan-workout-mutability.policy';

function setup(date: string) {
  const remove = jest.fn(async () => undefined);
  const tx = { $executeRaw: jest.fn(async () => 0) };
  const service = Object.create(PlanWriteSupport.prototype) as PlanWriteSupport;
  Object.assign(service, {
    prisma: {
      $transaction: async (run: (db: object) => Promise<unknown>) => run(tx),
    },
    workouts: {
      lockForUpdate: jest.fn(async () => undefined),
      findUnique: async () => ({
        id: 'independent',
        userId: 'owner',
        planId: null,
        status: 'PLANNED',
        scheduledDate: new Date(date),
      }),
      delete: remove,
    },
    userService: { getPreferredTimezone: async () => 'Asia/Shanghai' },
    workoutMutability: new PlanWorkoutMutabilityPolicy(),
    assertWorkoutHasNoActivityLink: async () => undefined,
    markExternalMappings: async () => undefined,
    emitWorkoutsChanged: async () => undefined,
  });
  return { service, remove };
}

afterEach(() => jest.useRealTimers());
describe('independent workout historical deletion', () => {
  it('rejects deleting yesterday without reaching the delete operation', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-08T06:00:00Z'));
    const { service, remove } = setup('2026-12-07T00:00:00Z');
    await expect(
      service.deleteIndependentWorkout('owner', 'independent'),
    ).rejects.toThrow('Historical workouts cannot be changed');
    expect(remove).not.toHaveBeenCalled();
  });
  it('still permits deleting an unlinked planned workout scheduled for today', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-08T06:00:00Z'));
    const { service, remove } = setup('2026-12-08T00:00:00Z');
    await expect(
      service.deleteIndependentWorkout('owner', 'independent'),
    ).resolves.toEqual({ success: true });
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
