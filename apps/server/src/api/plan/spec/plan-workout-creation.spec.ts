import { describe, expect, it, jest } from '@jest/globals';
import { validateSync } from 'class-validator';
import { PlanWriteSupport } from '../application/plan-write.support';
import { CreateCalendarWorkoutDto } from '../dto/create-scheduled-workout.dto';

const input = {
  scheduledDate: '2099-12-12',
  sportType: 'RUN' as const,
  text: 'Easy run',
  idempotencyKey: 'b0019665-9034-4b2d-a953-05bf593e61ee',
};

function fixture() {
  const receipts = new Map<
    string,
    { fingerprint: string; workoutId: string }
  >();
  const rows = new Map<
    string,
    { id: string; userId: string; planId: string }
  >();
  const tx = {
    $executeRawUnsafe: jest.fn(async () => undefined),
    independentWorkoutCreation: {
      findUnique: jest.fn(
        async ({
          where: {
            userId_key: { userId, key },
          },
        }) => receipts.get(userId + key),
      ),
      create: jest.fn(async ({ data }) =>
        receipts.set(data.userId + data.key, data),
      ),
    },
  };
  const service = Object.create(PlanWriteSupport.prototype) as PlanWriteSupport;
  const emit = jest.fn(async () => undefined);
  const appendEvent = jest.fn(async () => undefined);
  const estimate = jest.fn(async () => undefined);
  Object.assign(service, {
    prisma: { $transaction: (fn: (arg: typeof tx) => unknown) => fn(tx) },
    assertPlanOwnership: async () => ({
      status: 'ACTIVE',
      startDate: new Date('2099-12-01'),
    }),
    assertNewWorkoutMutable: async () => undefined,
    assertStoredScheduleConstraints: async () => undefined,
    resolveWorkoutDefinitionInput: () => ({
      kind: 'FREEFORM',
      version: 1,
      text: input.text,
    }),
    replaceWorkoutDefinition: async () => undefined,
    nextPlanSessionIndex: async () => rows.size,
    normalizePlanWorkoutRow: (row: unknown) => row,
    buildScheduledWorkoutInclude: () => ({}),
    workouts: {
      async create({ data }) {
        const row = { ...data, id: String(rows.size + 1) };
        rows.set(row.id, row);
        return row;
      },
      findUnique: async ({ where }) => rows.get(where.id),
      findFirst: async ({ where }) =>
        rows.get(where.id)?.userId === where.userId ? rows.get(where.id) : null,
    },
    planLoadEstimator: { applyForWorkout: estimate },
    coachContext: { appendEvent },
    emitWorkoutsChanged: emit,
  });
  return { service, tx, rows, emit, appendEvent, estimate };
}

describe('calendar workout creation receipts', () => {
  it('keeps a valid optional UUID when stripping unknown body fields', () => {
    const dto = Object.assign(new CreateCalendarWorkoutDto(), input);
    expect(validateSync(dto, { whitelist: true })).toHaveLength(0);
    expect(dto.idempotencyKey).toBe(input.idempotencyKey);
    dto.idempotencyKey = 'invalid';
    expect(validateSync(dto)).toMatchObject([{ property: 'idempotencyKey' }]);
    delete dto.idempotencyKey;
    expect(validateSync(dto)).toHaveLength(0);
  });

  it('rejects a nonexistent calendar date without consuming the creation key', async () => {
    const { service, tx, rows, emit } = fixture();
    await expect(
      service.createPlanWorkout('a', 'p', {
        ...input,
        scheduledDate: '2099-02-29',
      }),
    ).rejects.toThrow('Invalid workout date');
    expect(tx.$executeRawUnsafe).not.toHaveBeenCalled();
    expect(tx.independentWorkoutCreation.create).not.toHaveBeenCalled();
    expect(rows.size).toBe(0);
    await service.createPlanWorkout('a', 'p', input);
    expect(rows.size).toBe(1);
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('returns the same workout after a lost reply without repeating side effects', async () => {
    const { service, tx, rows, emit, appendEvent, estimate } = fixture();
    const result = await service.createPlanWorkout('a', 'p', input);
    const { text, ...rest } = input;
    const retry = await service.createPlanWorkout('a', 'p', { text, ...rest });
    expect(retry).toEqual(result);
    expect(rows.size).toBe(1);
    for (const fn of [
      emit,
      appendEvent,
      estimate,
      tx.independentWorkoutCreation.create,
    ])
      expect(fn).toHaveBeenCalledTimes(1);
    expect(tx.$executeRawUnsafe.mock.invocationCallOrder[0]).toBeLessThan(
      tx.independentWorkoutCreation.findUnique.mock.invocationCallOrder[0],
    );
    await service.createPlanWorkout('b', 'other', input);
    await service.createPlanWorkout('a', 'p', {
      ...input,
      idempotencyKey: undefined,
    });
    expect(rows.size).toBe(3);
  });

  it('rejects key reuse across destinations, edits and deleted workouts', async () => {
    const { service, rows, emit } = fixture();
    await service.createPlanWorkout('a', 'p', input);
    const keyReuse = /creation key was already used/;
    await expect(
      service.createPlanWorkout('a', 'other', input),
    ).rejects.toThrow(keyReuse);
    await expect(
      service.createPlanWorkout('a', 'p', { ...input, text: 'Changed' }),
    ).rejects.toThrow(keyReuse);
    await expect(
      service.createIndependentWorkout('a', input),
    ).rejects.toThrow(keyReuse);
    rows.clear();
    await expect(service.createPlanWorkout('a', 'p', input)).rejects.toThrow(
      /already processed/,
    );
    expect(emit).toHaveBeenCalledTimes(1);
  });
});
