import { CoachActionType } from '@prisma/client';
import { TodaySuggestionWorkoutService } from './today-suggestion-workout.service';

describe('TodaySuggestionWorkoutService', () => {
  function harness() {
    const actions = {
      registerUndoHandler: jest.fn(),
    };
    const planWorkouts = {
      findFirst: jest.fn(),
      delete: jest.fn(),
    };
    return {
      service: new TodaySuggestionWorkoutService(
        planWorkouts as never,
        actions as never,
      ),
      actions,
      planWorkouts,
    };
  }

  it('rejects creating standalone workouts directly from today suggestion', async () => {
    const { service } = harness();
    await expect(
      service.create({
        userId: 'user-1',
        generationToken: '11111111-1111-5111-8111-111111111111',
      }),
    ).rejects.toThrow('TODAY_SUGGESTION_WORKOUT_NOT_OFFERED');
  });

  it('keeps the historical undo handler working while an independent workout is unchanged and unlinked', async () => {
    const { service, actions, planWorkouts } = harness();
    service.onModuleInit();
    expect(actions.registerUndoHandler).toHaveBeenCalledWith(
      CoachActionType.INDEPENDENT_WORKOUT_CREATE,
      expect.any(Function),
    );
    const handler = actions.registerUndoHandler.mock.calls[0]?.[1];
    const updatedAt = new Date('2026-10-28T01:00:00.000Z');
    planWorkouts.findFirst.mockResolvedValue({
      id: 'workout-1',
      status: 'PLANNED',
      revision: 0,
      createdAt: updatedAt,
      updatedAt,
      _count: { links: 0, externalMappings: 0 },
    });
    planWorkouts.delete.mockResolvedValue({});
    const prisma = {
      todaySuggestionEngagementState: {
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
    };

    await expect(
      handler({
        prisma,
        userId: 'user-1',
        reverseData: {
          workoutId: 'workout-1',
          generationToken: 'generation-1',
          revision: 0,
          updatedAt: updatedAt.toISOString(),
        },
      }),
    ).resolves.toBeUndefined();
    expect(planWorkouts.delete).toHaveBeenCalledWith(
      { where: { id: 'workout-1' } },
      prisma,
    );
  });
});
