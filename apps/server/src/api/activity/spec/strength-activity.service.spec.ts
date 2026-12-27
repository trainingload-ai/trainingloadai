import 'reflect-metadata';
import { describe, expect, it, jest } from '@jest/globals';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ActivityStrengthExerciseDto } from '../dto/strength-activity.dto';
import { WorkoutPersistenceService } from '@/api/plan/workout-persistence.service';
import { PlanQueryService } from '@/api/plan/application/plan-query.service';
import { PlanRepository } from '@/api/plan/persistence/plan.repository';
import { PlanWorkoutRepository } from '@/api/plan/persistence/plan-workout.repository';
import { PlanActivityLinkRepository } from '@/api/plan/persistence/plan-activity-link.repository';
import { CoachContextRepository } from '@/api/plan/persistence/coach-context.repository';
import { StrengthActivityService } from '../strength-activity.service';

function createPlanQuery(prisma: object) {
  return new PlanQueryService(
    prisma as never,
    new PlanRepository(prisma as never),
    new PlanWorkoutRepository(prisma as never),
    new PlanActivityLinkRepository(prisma as never),
    new CoachContextRepository(prisma as never),
    {} as never,
  );
}

function createService(prisma: object) {
  return new StrengthActivityService(
    prisma as never,
    new WorkoutPersistenceService(new PlanWorkoutRepository({} as never)),
    createPlanQuery(prisma),
    { tryAutoLinkForActivity: async () => undefined } as never,
    { tryFuseForStrengthActivity: async () => ({ fused: false, reason: 'NO_MATCH' }) } as never,
    { emitAsync: async () => [] } as never,
  );
}

describe('StrengthActivityService', () => {
  it('starts a free strength activity without creating a plan link', async () => {
    const prisma = {
      activity: {
        create: jest.fn(async () => ({ id: 43, hashId: 'free-strength' })),
      },
    };
    const service = createService(prisma);

    const result = await service.start('user-1', {
      startedAt: '2026-07-17T10:00:00.000Z',
      timezone: 'Asia/Shanghai',
    });

    expect(result).toEqual({
      activityId: 43,
      activityHashId: 'free-strength',
      workoutId: null,
      created: true,
    });
    expect(prisma.activity.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'user-1',
        sportDefinitionCode: 'STRENGTH_TRAINING',
        processingStatus: 'MATERIALIZED',
      }),
    });
  });

  it('starts a planned strength workout as an in-progress activity with materialized sets', async () => {
    const createSet = jest.fn(async () => ({}));
    const tx = {
      activity: {
        create: jest.fn(async () => ({ id: 42, hashId: 'strength-activity' })),
      },
      planWorkoutActivityLink: { create: jest.fn(async () => ({})) },
      planWorkout: { update: jest.fn(async () => ({})) },
      activityStrengthExercise: {
        create: jest.fn(async () => ({ id: 'actual-exercise-1' })),
      },
      activityStrengthSet: { create: createSet },
    };
    const prisma = {
      planWorkout: {
        findFirst: jest.fn(async () => ({
          id: 'workout-1',
          revision: 1,
          planId: 'plan-1',
          structureKind: 'STRENGTH',
          status: 'PLANNED',
          name: 'Lower body',
          notes: null,
          plan: { id: 'plan-1', status: 'ACTIVE' },
          strengthExercises: [
            {
              id: 'planned-exercise-1',
              name: 'Back Squat',
              exerciseCode: 'back-squat',
              equipmentCode: 'BARBELL',
              notes: null,
              setGroups: [
                {
                  id: 'planned-group-1',
                  setType: 'WORK',
                  setCount: 2,
                  loadType: 'ABSOLUTE',
                  loadValue: 80,
                  loadUnit: 'KG',
                  bodyweightOffsetDirection: null,
                },
              ],
            },
          ],
        })),
        update: tx.planWorkout.update,
      },
      planWorkoutActivityLink: {
        findFirst: jest.fn(async () => null),
        create: tx.planWorkoutActivityLink.create,
      },
      $transaction: jest.fn(async (callback: (value: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    Object.assign(tx.planWorkout, { findFirst: prisma.planWorkout.findFirst });
    Object.assign(tx.planWorkoutActivityLink, {
      findFirst: prisma.planWorkoutActivityLink.findFirst,
    });
    const service = createService(prisma);

    const result = await service.startPlanned('user-1', {
      planId: 'plan-1',
      workoutId: 'workout-1',
      startedAt: '2026-07-17T10:00:00.000Z',
      timezone: 'Asia/Shanghai',
    });

    expect(result).toEqual({
      activityId: 42,
      activityHashId: 'strength-activity',
      workoutId: 'workout-1',
      created: true,
    });
    expect(tx.planWorkout.update).toHaveBeenCalledWith({
      where: { id: 'workout-1', revision: 1, status: 'PLANNED' },
      data: { status: 'IN_PROGRESS', completedAt: null, skippedAt: null },
    });
    expect(createSet).toHaveBeenCalledTimes(2);
    expect(createSet).toHaveBeenNthCalledWith(1, {
      data: expect.objectContaining({
        plannedSetGroupId: 'planned-group-1',
        setIndex: 0,
        loadType: 'ABSOLUTE',
        loadValue: 80,
        loadUnit: 'KG',
      }),
    });
  });

  it('appends an exercise without replacing a linked planned workout', async () => {
    const createExercise = jest.fn(async () => ({ id: 'exercise-2' }));
    const createSet = jest.fn(async () => ({}));
    const tx = {
      activityStrengthExercise: {
        findFirst: jest.fn(async () => ({ orderIndex: 0 })),
        create: createExercise,
      },
      activityStrengthSet: { create: createSet },
    };
    const prisma = {
      activity: {
        findFirst: jest.fn(async () => ({
          id: 43,
          hashId: 'free-strength',
          userId: 'user-1',
          status: 'PADDING',
          strengthExercises: [],
        })),
      },
      planWorkoutActivityLink: {
        findFirst: jest.fn(async () => ({
          id: 'link-1',
          planWorkout: {
            id: 'workout-1',
            plannedDurationSeconds: null,
            plannedSessionRpe: null,
            strengthExercises: [],
          },
        })),
      },
      $transaction: jest.fn(async (callback: (value: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = createService(prisma);

    const result = await service.addExercise('free-strength', 'user-1', {
      name: 'Back Squat',
      sets: [
        {
          setIndex: 0,
          setType: 'WORK',
          load: { kind: 'ABSOLUTE', value: 0, unit: 'KG' },
          source: 'APP',
        },
      ],
    });

    expect(createExercise).toHaveBeenCalledWith({
      data: expect.objectContaining({
        activityId: 43,
        orderIndex: 1,
        name: 'Back Squat',
      }),
    });
    expect(createSet).toHaveBeenCalledWith({
      data: expect.objectContaining({
        exerciseId: 'exercise-2',
        setIndex: 0,
        loadType: 'ABSOLUTE',
        loadValue: 0,
        loadUnit: 'KG',
      }),
    });
    expect(result.planned?.workoutId).toBe('workout-1');
  });

  it('rejects adding an exercise to a finished strength activity', async () => {
    const transaction = jest.fn();
    const prisma = {
      activity: {
        findFirst: jest.fn(async () => ({
          id: 43,
          hashId: 'finished-strength',
          userId: 'user-1',
          status: 'FINISHED',
          strengthExercises: [],
        })),
      },
      $transaction: transaction,
    };
    const service = createService(prisma);

    await expect(
      service.addExercise('finished-strength', 'user-1', {
        name: 'Back Squat',
        sets: [
          {
            setIndex: 0,
            setType: 'WORK',
            load: { kind: 'OPEN' },
            source: 'APP',
          },
        ],
      }),
    ).rejects.toThrow('A completed strength activity cannot be edited');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('removes an owned exercise from an in-progress strength activity', async () => {
    const deleteExercise = jest.fn(async () => ({}));
    let activityLoadCount = 0;
    const prisma = {
      activity: {
        findFirst: jest.fn(async () => {
          activityLoadCount += 1;
          return activityLoadCount === 1
            ? {
                id: 43,
                hashId: 'free-strength',
                userId: 'user-1',
                status: 'PADDING',
                strengthExercises: [{ id: 'exercise-2', sets: [] }],
              }
            : {
                id: 43,
                hashId: 'free-strength',
                userId: 'user-1',
                status: 'PADDING',
                strengthExercises: [],
              };
        }),
      },
      activityStrengthExercise: {
        delete: deleteExercise,
      },
      planWorkoutActivityLink: {
        findFirst: jest.fn(async () => null),
      },
    };
    const service = createService(prisma);

    const result = await service.removeExercise(
      'free-strength',
      'exercise-2',
      'user-1',
    );

    expect(deleteExercise).toHaveBeenCalledWith({
      where: { id: 'exercise-2' },
    });
    expect(result.summary.exerciseCount).toBe(0);
  });

  it('rejects removing an exercise that does not belong to the activity', async () => {
    const deleteExercise = jest.fn();
    const prisma = {
      activity: {
        findFirst: jest.fn(async () => ({
          id: 43,
          hashId: 'free-strength',
          userId: 'user-1',
          status: 'PADDING',
          strengthExercises: [{ id: 'exercise-1', sets: [] }],
        })),
      },
      activityStrengthExercise: {
        delete: deleteExercise,
      },
    };
    const service = createService(prisma);

    await expect(
      service.removeExercise('free-strength', 'exercise-2', 'user-1'),
    ).rejects.toThrow('Activity not found or access denied');
    expect(deleteExercise).not.toHaveBeenCalled();
  });

  it('allows the internal import path to materialize a finished activity', async () => {
    const deleteMany = jest.fn(async () => ({}));
    const tx = {
      activityStrengthExercise: { deleteMany },
    };
    const prisma = {
      activity: {
        findFirst: jest.fn(async () => ({
          id: 44,
          hashId: 'imported-strength',
          userId: 'user-1',
          status: 'FINISHED',
          strengthExercises: [],
        })),
      },
      planWorkoutActivityLink: {
        findFirst: jest.fn(async () => null),
      },
      $transaction: jest.fn(async (callback: (value: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = createService(prisma);

    const result = await service.replaceImported(
      'imported-strength',
      'user-1',
      { exercises: [] },
    );

    expect(deleteMany).toHaveBeenCalledWith({ where: { activityId: 44 } });
    expect(result.activityHashId).toBe('imported-strength');
  });

  it('finishes a strength activity and completes its linked plan workout', async () => {
    const tx = {
      activity: { update: jest.fn(async () => ({})) },
      planWorkout: { update: jest.fn(async () => ({})) },
      planWorkoutActivityLink: { update: jest.fn(async () => ({})) },
      activityRecomputeJob: { create: jest.fn(async () => ({})) },
    };
    const prisma = {
      activity: {
        findFirst: jest.fn(async () => ({
          id: 42,
          hashId: 'strength-activity',
          userId: 'user-1',
          state: 1,
          startTime: new Date(Date.now() - 1_000),
          planWorkoutLinks: [
            {
              id: 'link-1',
              planWorkoutId: 'workout-1',
              planWorkout: { id: 'workout-1', structureKind: 'STRENGTH' },
            },
          ],
        })),
      },
      $transaction: jest.fn(async (callback: (value: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = createService(prisma);

    const result = await service.finish('strength-activity', 'user-1', {
      durationSeconds: 1800,
      sessionRpe: 7,
    });

    expect(result).toMatchObject({
      activityId: 42,
      activityHashId: 'strength-activity',
      workoutId: 'workout-1',
      durationSeconds: 1800,
    });
    expect(tx.activity.update).toHaveBeenCalledWith({
      where: { id: 42 },
      data: expect.objectContaining({
        timerTime: 1800,
        elapsedTime: 1800,
        sessionRpe: 7,
        status: 'FINISHED',
        processingStatus: 'ANALYZING',
        readyAt: null,
      }),
    });
    expect(tx.planWorkout.update).toHaveBeenCalledWith({
      where: { id: 'workout-1' },
      data: expect.objectContaining({ status: 'DONE' }),
    });
    expect(tx.activityRecomputeJob.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'user-1',
        metricType: 'ACTIVITY_INPUT',
      }),
    });
  });

  it('finishes a free strength activity without updating a plan workout', async () => {
    const tx = {
      activity: { update: jest.fn(async () => ({})) },
      planWorkout: { update: jest.fn(async () => ({})) },
      planWorkoutActivityLink: { update: jest.fn(async () => ({})) },
      activityRecomputeJob: { create: jest.fn(async () => ({})) },
    };
    const prisma = {
      activity: {
        findFirst: jest.fn(async () => ({
          id: 43,
          hashId: 'free-strength',
          userId: 'user-1',
          state: 1,
          sportDefinitionCode: 'STRENGTH_TRAINING',
          startTime: new Date(Date.now() - 1_000),
          planWorkoutLinks: [],
        })),
      },
      $transaction: jest.fn(async (callback: (value: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = createService(prisma);

    const result = await service.finish('free-strength', 'user-1', {
      durationSeconds: 1200,
      sessionRpe: 6,
    });

    expect(result).toMatchObject({
      activityHashId: 'free-strength',
      workoutId: null,
      durationSeconds: 1200,
    });
    expect(tx.activity.update).toHaveBeenCalledWith({
      where: { id: 43 },
      data: expect.objectContaining({
        processingStatus: 'ANALYZING',
        readyAt: null,
      }),
    });
    expect(tx.planWorkout.update).not.toHaveBeenCalled();
    expect(tx.planWorkoutActivityLink.update).not.toHaveBeenCalled();
  });

  it('returns actual strength summaries and the linked planned prescription', async () => {
    const prisma = {
      activity: {
        findFirst: jest.fn(async () => ({
          id: 42,
          hashId: 'activity-hash',
          userId: 'user-1',
          strengthExercises: [
            {
              id: 'actual-exercise-1',
              orderIndex: 0,
              name: 'Back Squat',
              sets: [
                {
                  id: 'actual-set-1',
                  setIndex: 0,
                  setType: 'WORK',
                  completedReps: 5,
                  completedDurationSeconds: null,
                  loadType: 'ABSOLUTE',
                  loadValue: 80,
                  loadUnit: 'KG',
                  bodyweightOffsetDirection: null,
                  actualRpe: 8,
                  actualRir: null,
                  completedAt: new Date('2026-07-16T12:00:00Z'),
                  source: 'APP',
                },
                {
                  id: 'actual-set-2',
                  setIndex: 1,
                  setType: 'WORK',
                  completedReps: 6,
                  completedDurationSeconds: null,
                  loadType: 'BODYWEIGHT_OFFSET',
                  loadValue: 10,
                  loadUnit: 'LB',
                  bodyweightOffsetDirection: 'ADDED',
                  actualRpe: null,
                  actualRir: 2,
                  completedAt: new Date('2026-07-16T12:05:00Z'),
                  source: 'MANUAL',
                },
              ],
            },
          ],
        })),
      },
      planWorkoutActivityLink: {
        findFirst: jest.fn(async () => ({
          planWorkout: {
            id: 'workout-1',
            plannedDurationSeconds: 2700,
            plannedSessionRpe: 7,
            strengthExercises: [
              {
                id: 'planned-exercise-1',
                orderIndex: 0,
                name: 'Back Squat',
                setGroups: [
                  {
                    id: 'planned-group-1',
                    orderIndex: 0,
                    setType: 'WORK',
                    setCount: 3,
                    prescriptionType: 'REPS',
                    repsMin: 5,
                    repsMax: 5,
                    durationSeconds: null,
                    amrap: false,
                    loadType: 'OPEN',
                    loadValue: null,
                    loadUnit: null,
                    bodyweightOffsetDirection: null,
                    targetRpe: 7,
                    targetRir: null,
                    restSeconds: 180,
                  },
                ],
              },
            ],
          },
        })),
      },
    };
    const service = createService(prisma);

    const result = await service.get('activity-hash', 'user-1');

    expect(result.summary).toEqual({
      kind: 'STRENGTH_ACTUAL',
      exerciseCount: 1,
      setCount: 2,
      completedSetCount: 2,
      workingSetCount: 2,
      completedReps: 11,
      timedSetSeconds: 0,
      volumeLoadKg: 400,
      volumeLoadLb: 60,
    });
    expect(result.planned).toMatchObject({
      workoutId: 'workout-1',
      structure: {
        kind: 'STRENGTH',
        durationSeconds: 2700,
        plannedSessionRpe: 7,
      },
      summary: {
        kind: 'STRENGTH',
        exerciseCount: 1,
        workingSetCount: 3,
      },
    });
  });

  it('rejects set completion when the activity is not owned by the user', async () => {
    const prisma = {
      activityStrengthSet: {
        findUnique: jest.fn(async () => ({
          id: 'set-1',
          exercise: {
            activity: { hashId: 'activity-hash', userId: 'someone-else' },
          },
        })),
        update: jest.fn(),
      },
    };
    const service = createService(prisma);

    await expect(
      service.completeSet('activity-hash', 'set-1', 'user-1', {
        completed: true,
      }),
    ).rejects.toThrow('Activity not found or access denied');
    expect(prisma.activityStrengthSet.update).not.toHaveBeenCalled();
  });

  it('rejects changing a set after the strength activity is finished', async () => {
    const update = jest.fn();
    const prisma = {
      activityStrengthSet: {
        findUnique: jest.fn(async () => ({
          id: 'set-1',
          exercise: {
            activity: {
              hashId: 'activity-hash',
              userId: 'user-1',
              status: 'FINISHED',
            },
          },
        })),
        update,
      },
    };
    const service = createService(prisma);

    await expect(
      service.completeSet('activity-hash', 'set-1', 'user-1', {
        completed: false,
      }),
    ).rejects.toThrow('A completed strength activity cannot be edited');
    expect(update).not.toHaveBeenCalled();
  });

  it('matches provider actual sets to planned group ids by exercise and order', async () => {
    const createSet = jest.fn(async () => ({}));
    const tx = {
      activityStrengthExercise: {
        deleteMany: jest.fn(async () => ({})),
        create: jest.fn(async () => ({ id: 'actual-exercise-1' })),
      },
      activityStrengthSet: { create: createSet },
    };
    const plannedWorkout = {
      id: 'workout-1',
      plannedDurationSeconds: 1800,
      plannedSessionRpe: 6,
      strengthExercises: [
        {
          id: 'planned-exercise-1',
          orderIndex: 0,
          name: 'Back Squat',
          setGroups: [
            {
              id: 'planned-group-1',
              orderIndex: 0,
              setType: 'WORK',
              setCount: 1,
              prescriptionType: 'REPS',
              repsMin: 5,
              repsMax: 5,
              durationSeconds: null,
              amrap: false,
              loadType: 'ABSOLUTE',
              loadValue: 80,
              loadUnit: 'KG',
              bodyweightOffsetDirection: null,
              targetRpe: null,
              targetRir: null,
              restSeconds: 180,
            },
          ],
        },
      ],
    };
    const prisma = {
      activity: {
        findFirst: jest.fn(async () => ({
          id: 42,
          hashId: 'activity-hash',
          userId: 'user-1',
          status: 'PADDING',
          strengthExercises: [],
        })),
      },
      planWorkoutActivityLink: {
        findFirst: jest.fn(async () => ({ planWorkout: plannedWorkout })),
      },
      planWorkoutSetGroup: {
        findMany: jest.fn(async () => [{ id: 'planned-group-1' }]),
      },
      $transaction: jest.fn(async (callback: (value: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = createService(prisma);

    await service.replace('activity-hash', 'user-1', {
      exercises: [
        {
          name: 'Back Squat',
          sets: [
            {
              setIndex: 0,
              setType: 'WORK',
              completedReps: 5,
              load: { kind: 'ABSOLUTE', value: 80, unit: 'KG' },
              source: 'APP',
            },
          ],
        },
      ],
    });

    expect(createSet).toHaveBeenCalledWith({
      data: expect.objectContaining({
        plannedSetGroupId: 'planned-group-1',
        setIndex: 0,
        completedReps: 5,
        source: 'APP',
      }),
    });
  });

  it('logs a completed free strength activity atomically and triggers auto-matching', async () => {
    const createActivity = jest.fn(async () => ({
      id: 99,
      hashId: 'logged-free-strength',
    }));
    const createExercise = jest.fn(async () => ({ id: 'ex-99' }));
    const createSet = jest.fn(async () => ({ id: 'set-99' }));
    const createReplayJob = jest.fn(async () => ({ id: 'job-99' }));
    const tx = {
      $executeRaw: jest.fn(async () => 1),
      activity: { create: createActivity },
      activityStrengthExercise: { create: createExercise },
      activityStrengthSet: { create: createSet },
      activityRecomputeJob: { create: createReplayJob },
    };
    const prisma = {
      $transaction: jest.fn(async (callback: (value: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const planLinkMatcher = {
      tryAutoLinkForActivity: jest.fn(async () => undefined),
    };
    const service = new StrengthActivityService(
      prisma as never,
      new WorkoutPersistenceService(new PlanWorkoutRepository({} as never)),
      createPlanQuery(prisma),
      planLinkMatcher as never,
      { tryFuseForStrengthActivity: async () => ({ fused: false, reason: 'NO_MATCH' }) } as never,
      { emitAsync: async () => [] } as never,
    );

    const result = await service.log('user-1', {
      activityName: 'Lower Body Strength',
      startedAt: '2026-12-03T10:00:00.000Z',
      timezone: 'Asia/Shanghai',
      durationSeconds: 2700,
      sessionRpe: 7,
      exercises: [
        {
          exerciseCode: 'backSquat',
          name: 'Back Squat',
          sets: [
            {
              setIndex: 0,
              setType: 'WORK',
              completedReps: 5,
              load: { kind: 'ABSOLUTE', value: 100, unit: 'KG' },
            },
          ],
        },
      ],
    });

    expect(result).toMatchObject({
      activityId: 99,
      activityHashId: 'logged-free-strength',
      workoutId: null,
      durationSeconds: 2700,
    });
    expect(createActivity).toHaveBeenCalledWith({
      data: expect.objectContaining({
        activityName: 'Lower Body Strength',
        sportType: 'STRENGTH',
        sportDefinitionCode: 'STRENGTH_TRAINING',
        status: 'FINISHED',
        timerTime: 2700,
        sessionRpe: 7,
      }),
    });
    expect(createSet).toHaveBeenCalledWith({
      data: expect.objectContaining({
        exerciseId: 'ex-99',
        completedReps: 5,
        source: 'MANUAL',
      }),
    });
    expect(planLinkMatcher.tryAutoLinkForActivity).toHaveBeenCalledWith(99);
  });

  it('retries a local-session upload without creating a second activity or completing its plan twice', async () => {
    const existing = {
      id: 99,
      hashId: 'stable-upload',
      timerTime: 900,
      endTime: new Date('2026-12-06T10:15:00Z'),
      planWorkoutLinks: [{ planWorkoutId: 'workout-1' }],
    };
    const findFirst = jest.fn(async (_query: unknown) => existing);
    const create = jest.fn();
    const tx = {
      $executeRaw: jest.fn(async () => 1),
      activity: { findFirst, create },
    };
    const prisma = {
      $transaction: jest.fn(async (callback: (value: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = createService(prisma);
    const input = {
      clientSessionId: '8831b91b-cac8-4d23-879e-ab937f7d1ad7',
      startedAt: '2026-12-06T10:00:00Z',
      durationSeconds: 900,
      workoutId: 'workout-1',
      planId: 'plan-1',
      exercises: [
        {
          name: 'Squat',
          sets: [
            {
              setIndex: 0,
              setType: 'WORK' as const,
              completedReps: 5,
              load: { kind: 'BODYWEIGHT' as const },
            },
          ],
        },
      ],
    };
    const first = await service.log('user-1', input);
    const second = await service.log('user-1', input);
    expect(second).toEqual(first);
    expect(first).toMatchObject({
      activityId: 99,
      workoutId: 'workout-1',
      durationSeconds: 900,
    });
    expect(create).not.toHaveBeenCalled();
    const identity = findFirst.mock.calls[0]?.[0];
    expect(identity).toMatchObject({
      where: {
        userId: 'user-1',
        hashId: expect.stringMatching(/^strength_[a-f0-9]{64}$/),
      },
    });
    await service.log('user-2', input);
    expect(findFirst.mock.calls[2]?.[0]).not.toEqual(identity);
  });

  it.each([false, true])(
    'logs a planned strength workout, including local uploads (%s)',
    async (local) => {
      const createActivity = jest.fn(async () => ({
        id: 100,
        hashId: 'logged-planned-strength',
      }));
      const createLink = jest.fn(async () => ({ id: 'link-100' }));
      const updateWorkout = jest.fn(async () => ({ id: 'workout-100' }));
      const tx = {
        $executeRaw: jest.fn(async () => 1),
        planWorkout: {
          findFirst: jest.fn(async () => ({
            id: 'workout-100',
            planId: 'plan-1',
            name: 'Planned Legs',
            notes: 'Keep RPE 7',
            structureKind: 'STRENGTH',
            revision: 2,
            status: 'PLANNED',
            plannedDurationSeconds: 2700,
            plannedSessionRpe: 7,
            plan: { id: 'plan-1', status: 'ACTIVE' },
            strengthExercises: local
              ? [
                  {
                    id: 'planned-squat',
                    name: 'Squat',
                    orderIndex: 0,
                    setGroups: [
                      {
                        id: 'planned-squat-group',
                        orderIndex: 0,
                        setType: 'WORK',
                        setCount: 1,
                        prescriptionType: 'REPS',
                        repsMin: 5,
                        repsMax: 5,
                        amrap: false,
                        loadType: 'ABSOLUTE',
                        loadValue: 80,
                        loadUnit: 'KG',
                      },
                    ],
                  },
                ]
              : [],
          })),
          update: updateWorkout,
        },
        planWorkoutActivityLink: {
          findFirst: jest.fn(async () => null),
          create: createLink,
        },
        activity: {
          create: createActivity,
          findFirst: jest.fn(async () => null),
        },
        activityStrengthExercise: {
          create: jest.fn(async () => ({ id: 'ex-1' })),
        },
        activityStrengthSet: { create: jest.fn(async () => ({ id: 'set-1' })) },
        activityRecomputeJob: {
          create: jest.fn(async () => ({ id: 'job-1' })),
        },
      };
      const prisma = {
        $transaction: jest.fn(async (callback: (value: typeof tx) => unknown) =>
          callback(tx),
        ),
      };
      const planLinkMatcher = {
        tryAutoLinkForActivity: jest.fn(async () => undefined),
      };
      const service = new StrengthActivityService(
        prisma as never,
        new WorkoutPersistenceService(new PlanWorkoutRepository({} as never)),
        createPlanQuery(prisma),
        planLinkMatcher as never,
        { tryFuseForStrengthActivity: async () => ({ fused: false, reason: 'NO_MATCH' }) } as never,
        { emitAsync: async () => [] } as never,
      );

      const result = await service.log('user-1', {
        ...(local
          ? {
              clientSessionId: '8831b91b-cac8-4d23-879e-ab937f7d1ad7',
              finishedAt: '2026-12-03T11:00:00.000Z',
            }
          : {}),
        planId: 'plan-1',
        workoutId: 'workout-100',
        startedAt: '2026-12-03T10:00:00.000Z',
        durationSeconds: 3000,
        exercises: [
          {
            name: local ? 'Row' : 'Back Squat',
            sets: [
              {
                setIndex: 0,
                setType: 'WORK',
                completedReps: 5,
                load: { kind: 'ABSOLUTE', value: 90, unit: 'KG' },
              },
            ],
          },
        ],
      });

      expect(result.workoutId).toBe('workout-100');
      if (local) {
        expect(tx.activityStrengthSet.create).toHaveBeenCalledWith({
          data: expect.objectContaining({ plannedSetGroupId: null }),
        });
        expect(createActivity).toHaveBeenCalledWith({
          data: expect.objectContaining({
            timerTime: 3000,
            elapsedTime: 3600,
            endTime: new Date('2026-12-03T11:00:00.000Z'),
          }),
        });
      }
      expect(createLink).toHaveBeenCalledWith({
        data: expect.objectContaining({
          planId: 'plan-1',
          planWorkoutId: 'workout-100',
          activityId: 100,
          source: 'MANUAL',
          role: 'PRIMARY',
          autoMarkedWorkoutDone: true,
        }),
      });
      expect(updateWorkout).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'DONE' }),
        }),
      );
      expect(planLinkMatcher.tryAutoLinkForActivity).not.toHaveBeenCalled();
    },
  );

  it('writes titleSource USER_CUSTOM for manual titles and AUTO for default Strength Training fallback', async () => {
    const createActivity = jest.fn(
      async (args: { data: Record<string, unknown> }) => ({
        id: 201,
        hashId: 'strength-title-check',
        ...args.data,
      }),
    );
    const tx = {
      $executeRaw: jest.fn(async () => 1),
      activity: { create: createActivity },
      activityStrengthExercise: {
        create: jest.fn(async () => ({ id: 'ex-201' })),
      },
      activityStrengthSet: { create: jest.fn(async () => ({ id: 'set-201' })) },
      activityRecomputeJob: { create: jest.fn(async () => ({ id: 'r-1' })) },
    };
    const prisma = {
      activity: { create: createActivity },
      $transaction: jest.fn(async (cb: (v: typeof tx) => unknown) => cb(tx)),
    };
    const service = new StrengthActivityService(
      prisma as never,
      new WorkoutPersistenceService(new PlanWorkoutRepository({} as never)),
      createPlanQuery(prisma),
      { tryAutoLinkForActivity: jest.fn(async () => undefined) } as never,
      { tryFuseForStrengthActivity: async () => ({ fused: false, reason: 'NO_MATCH' }) } as never,
      { emitAsync: async () => [] } as never,
    );

    // 1. User-entered title (with whitespace) -> trimmed USER_CUSTOM
    await service.log('user-1', {
      activityName: '  Upper Body Push  ',
      startedAt: '2026-12-03T10:00:00.000Z',
      durationSeconds: 1800,
      exercises: [],
    });
    expect(createActivity).toHaveBeenLastCalledWith({
      data: expect.objectContaining({
        activityName: 'Upper Body Push',
        titleSource: 'USER_CUSTOM',
        originalTitle: null,
      }),
    });

    // 2. Empty title without linked workout -> AUTO 'Strength Training'
    await service.log('user-1', {
      activityName: '   ',
      startedAt: '2026-12-03T10:00:00.000Z',
      durationSeconds: 1800,
      exercises: [],
    });
    expect(createActivity).toHaveBeenLastCalledWith({
      data: expect.objectContaining({
        activityName: 'Strength Training',
        titleSource: 'AUTO',
        originalTitle: null,
      }),
    });

    // 3. Free start -> AUTO 'Strength Training'
    await service.start('user-1', { startedAt: '2026-12-03T10:00:00.000Z' });
    expect(createActivity).toHaveBeenLastCalledWith({
      data: expect.objectContaining({
        activityName: 'Strength Training',
        titleSource: 'AUTO',
        originalTitle: null,
      }),
    });
  });

  it('rejects supersetKey longer than 64 characters in both DTO and service validation (P2-1)', async () => {
    const longKey = 's'.repeat(65);
    const dto = plainToInstance(ActivityStrengthExerciseDto, {
      name: 'Back Squat',
      supersetKey: longKey,
      sets: [],
    });
    const errors = await validate(dto);
    expect(errors.some((e) => e.property === 'supersetKey')).toBe(true);

    const service = createService({});
    await expect(
      service.log('user-1', {
        startedAt: '2026-12-03T10:00:00.000Z',
        durationSeconds: 1800,
        exercises: [
          {
            name: 'Back Squat',
            supersetKey: longKey,
            sets: [],
          },
        ],
      }),
    ).rejects.toThrow(/supersetKey/);
  });
});
