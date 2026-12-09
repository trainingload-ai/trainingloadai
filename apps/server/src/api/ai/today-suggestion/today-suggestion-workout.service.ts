import {
  Injectable,
  OnModuleInit,
  UnprocessableEntityException,
} from '@nestjs/common';
import { CoachActionType } from '@prisma/client';
import type { TodaySuggestionWorkoutExecutionResult } from '@shared/ai-today-suggestion-contract';
import { PlanWorkoutRepository } from '@/api/plan/persistence/plan-workout.repository';
import { CoachActionService } from '../core/coach-action.service';

/**
 * Today suggestion is pure daily guidance and no longer creates standalone
 * `planId: null` workouts directly. This service keeps DI compatibility and
 * registers the historical undo handler for previously created standalone workouts.
 */
@Injectable()
export class TodaySuggestionWorkoutService implements OnModuleInit {
  constructor(
    private readonly planWorkouts: PlanWorkoutRepository,
    private readonly actions: CoachActionService,
  ) {}

  onModuleInit() {
    this.actions.registerUndoHandler(
      CoachActionType.INDEPENDENT_WORKOUT_CREATE,
      async ({ prisma, userId, reverseData }) => {
        const snapshot =
          reverseData &&
          typeof reverseData === 'object' &&
          !Array.isArray(reverseData)
            ? (reverseData as Record<string, unknown>)
            : {};
        const workoutId = String(snapshot.workoutId ?? '');
        const generationToken = String(snapshot.generationToken ?? '');
        const revision = Number(snapshot.revision);
        const updatedAt = String(snapshot.updatedAt ?? '');
        const workout = await this.planWorkouts.findFirst(
          {
            where: { id: workoutId, userId, planId: null },
            select: {
              id: true,
              status: true,
              revision: true,
              createdAt: true,
              updatedAt: true,
              _count: { select: { links: true, externalMappings: true } },
            },
          },
          prisma,
        );
        if (!workout) throw new Error('TODAY_WORKOUT_NOT_FOUND');
        if (
          workout.status !== 'PLANNED' ||
          workout.revision !== revision ||
          workout.updatedAt.toISOString() !== updatedAt ||
          workout._count.links > 0 ||
          workout._count.externalMappings > 0
        ) {
          throw new Error('TODAY_WORKOUT_NO_LONGER_REVERSIBLE');
        }
        await this.planWorkouts.delete({ where: { id: workout.id } }, prisma);
        await prisma.todaySuggestionEngagementState.updateMany({
          where: { userId, generationToken, workoutId: workout.id },
          data: {
            workoutId: null,
            workoutActionId: null,
            resolvedAt: null,
            resolution: null,
            selectedIntent: null,
          },
        });
      },
    );
  }

  async create(_args: {
    userId: string;
    generationToken: string;
  }): Promise<TodaySuggestionWorkoutExecutionResult> {
    throw new UnprocessableEntityException(
      'TODAY_SUGGESTION_WORKOUT_NOT_OFFERED',
    );
  }
}
