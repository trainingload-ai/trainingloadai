import { describe, expect, it, jest } from '@jest/globals';
import { PlanWriteSupport } from '../application/plan-write.support';

function setup(kind: 'STRENGTH' | 'FREEFORM') {
  const tx = { $executeRaw: jest.fn(async () => 1) };
  const create = jest.fn(async (rows: Record<string, unknown>[]) =>
    rows.map((row, index) => ({ id: 'new-workout-' + index, ...row })),
  );
  const service = Object.create(PlanWriteSupport.prototype) as PlanWriteSupport;
  Object.assign(service, {
    ensurePrimaryPlanRow: async () => ({
      id: 'primary',
      startDate: new Date('2026-12-07T00:00:00Z'),
    }),
    resolveWorkoutDefinitionInput: () => ({
      kind,
      version: 1,
      text: 'Existing prescription',
      summary: { durationSeconds: 1800 },
      structure: { kind },
    }),
    workoutPersistence: { replaceStrength: jest.fn(async () => undefined) },
    getPlanDetail: async () => ({ plan: { id: 'primary' } }),
    workouts: {
      findMany: async () => [
        { dayOffset: 3, sessionIndex: 2, status: 'DONE' },
        { dayOffset: 1, sessionIndex: 2, status: 'PLANNED' },
      ],
      createScheduledBatch: create,
    },
    coachContext: { appendEvent: async () => undefined },
    planLoadEstimator: { applyForWorkout: async () => undefined },
  });
  return { service, tx, create };
}

describe('primary plan append sport classification', () => {
  it('promotes a legacy unknown strength course while keeping its requested date and session', async () => {
    const { service, tx, create } = setup('STRENGTH');
    await service.appendWorkoutsToPrimaryPlan(
      'athlete',
      {
        source: 'template',
        workouts: [
          {
            weekIndex: 1,
            dayIndex: 1,
            sportType: 'UNKNOWN',
            sportDefinitionCode: 'STRENGTH_TRAINING',
            scheduledDate: '2026-12-10',
            text: 'Existing prescription',
          },
        ],
      },
      { tx: tx as never },
    );
    expect(create).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          sportType: 'STRENGTH',
          sportDefinitionCode: 'STRENGTH_TRAINING',
          structureKind: 'STRENGTH',
          scheduledDate: new Date('2026-12-10T00:00:00Z'),
          dayOffset: 3,
          sessionIndex: 3,
        }),
      ],
      tx,
    );
  });

  it('retains an endurance sport when appending to the same primary plan', async () => {
    const { service, tx, create } = setup('FREEFORM');
    await service.appendWorkoutsToPrimaryPlan(
      'athlete',
      {
        source: 'manual',
        startDate: '2026-12-07',
        workouts: [
          {
            weekIndex: 1,
            dayIndex: 2,
            sportType: 'RUN',
            sportDefinitionCode: 'ROAD_RUNNING',
            text: 'Existing prescription',
          },
        ],
      },
      { tx: tx as never },
    );
    expect(create).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          sportType: 'RUN',
          sportDefinitionCode: 'ROAD_RUNNING',
          dayOffset: 1,
          sessionIndex: 3,
        }),
      ],
      tx,
    );
  });
});
