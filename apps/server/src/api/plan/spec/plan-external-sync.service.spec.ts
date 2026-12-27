import { Prisma } from '@prisma/client';
import { PlanExternalSyncService } from '../application/plan-external-sync.service';

function fixture() {
  const row = {
    id: 'workout',
    userId: 'user',
    createdAt: new Date('2026-07-01T00:00:00Z'),
    updatedAt: new Date('2026-07-02T00:00:00Z'),
    revision: 3,
    status: 'PLANNED',
    planId: null,
    plan: null,
    links: [],
    steps: [],
  };
  const tx = { transaction: true, $queryRaw: jest.fn(async () => undefined) };
  const prisma = { $transaction: jest.fn(async (work) => work(tx)) };
  const workouts = {
    lockForUpdate: jest.fn(async () => undefined),
    findFirst: jest.fn(async () => row),
    findUnique: jest.fn(async () => row),
    findMany: jest.fn(async () => []),
    create: jest.fn(async () => row),
    update: jest.fn(async () => row),
    deleteMany: jest.fn(async () => ({ count: 1 })),
  };
  const links = {
    findFirst: jest.fn(async () => null),
    deleteSteps: jest.fn(async () => undefined),
    createMapping: jest.fn(async () => ({ id: 'mapping' })),
  };
  const estimator = { applyForWorkout: jest.fn(async () => undefined) };
  const service = new PlanExternalSyncService(
    prisma as never,
    { buildWorkoutPlanSteps: () => [] } as never,
    estimator as never,
    {} as never,
    workouts as never,
    links as never,
    {} as never,
    {} as never,
    { assertStored: async () => undefined } as never,
  );
  return { row, tx, prisma, workouts, links, estimator, service };
}

describe('PlanExternalSyncService synchronization persistence', () => {
  it('creates the imported course and its identity mapping in the same transaction', async () => {
    const f = fixture();
    const initialize = jest.fn(() => ({
      userId: 'user',
      provider: 'intervals_icu',
      externalEventId: '100',
      planWorkoutId: 'workout',
    }));
    await f.service.createIndependentWorkout(
      {
        userId: 'user',
        scheduledDate: new Date('2026-07-06'),
        sportType: 'RUN',
        blocks: [],
      },
      initialize as never,
    );
    expect(f.workouts.create).toHaveBeenCalledWith(expect.anything(), f.tx);
    expect(f.links.createMapping).toHaveBeenCalledWith(
      { data: initialize.mock.results[0].value },
      f.tx,
    );
    expect(f.prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])(
    'returns the final timestamp after load estimation, mapping=%s',
    async (withMapping) => {
      const f = fixture();
      const original = { ...f.row };
      f.workouts.create.mockResolvedValue(original);
      f.estimator.applyForWorkout.mockImplementation(async () => {
        f.row.updatedAt = new Date('2026-07-02T00:00:00.100Z');
      });
      const result = await f.service.createIndependentWorkout(
        {
          userId: 'user',
          scheduledDate: new Date('2026-07-06'),
          sportType: 'RUN',
          blocks: [],
        },
        withMapping
          ? ((() => ({
              userId: 'user',
              provider: 'intervals_icu',
              externalEventId: '100',
            })) as never)
          : undefined,
      );
      expect(result.updatedAt).toEqual(f.row.updatedAt);
      expect(result.revision).toBe(original.revision);
      expect(f.workouts.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'workout', userId: 'user' } }),
        f.tx,
      );
    },
  );

  it('fails the transaction when mapping persistence fails', async () => {
    const f = fixture();
    f.links.createMapping.mockRejectedValue(new Error('mapping failed'));
    await expect(
      f.service.createIndependentWorkout(
        {
          userId: 'user',
          scheduledDate: new Date('2026-07-06'),
          sportType: 'RUN',
          blocks: [],
        },
        (() => ({})) as never,
      ),
    ).rejects.toThrow('mapping failed');
  });

  it('deletes only the exact inspected revision', async () => {
    const f = fixture();
    await expect(
      f.service.deleteSyncedWorkout({
        userId: 'user',
        workoutId: f.row.id,
        updatedAt: f.row.updatedAt,
        revision: 3,
      }),
    ).resolves.toBe('deleted');
    expect(f.workouts.deleteMany).toHaveBeenCalledWith(
      {
        where: {
          id: f.row.id,
          userId: 'user',
          updatedAt: f.row.updatedAt,
          revision: 3,
        },
      },
      f.tx,
    );
  });

  it.each(['revision', 'updatedAt'])(
    'preserves a course whose %s changed after verification',
    async (field) => {
      const f = fixture();
      const input = {
        userId: 'user',
        workoutId: f.row.id,
        updatedAt: f.row.updatedAt,
        revision: 3,
      };
      if (field === 'revision') input.revision = 2;
      else input.updatedAt = new Date('2026-07-01');
      await expect(f.service.deleteSyncedWorkout(input)).resolves.toBe(
        'changed',
      );
      expect(f.workouts.deleteMany).not.toHaveBeenCalled();
    },
  );

  it('preserves a revision changed after the initial transaction read', async () => {
    const f = fixture();
    f.workouts.deleteMany.mockResolvedValue({ count: 0 });
    await expect(
      f.service.deleteSyncedWorkout({
        userId: 'user',
        workoutId: f.row.id,
        revision: 3,
      }),
    ).resolves.toBe('changed');
  });

  it.each(['DONE', 'SKIPPED'])('preserves %s history', async (status) => {
    const f = fixture();
    f.row.status = status;
    await expect(
      f.service.deleteSyncedWorkout({ userId: 'user', workoutId: f.row.id }),
    ).resolves.toBe('protected');
    expect(f.workouts.deleteMany).not.toHaveBeenCalled();
  });

  it('preserves an active activity association', async () => {
    const f = fixture();
    f.links.findFirst.mockResolvedValue({ id: 'link' } as never);
    await expect(
      f.service.deleteSyncedWorkout({ userId: 'user', workoutId: f.row.id }),
    ).resolves.toBe('protected');
    expect(f.workouts.deleteMany).not.toHaveBeenCalled();
  });

  it('excludes THIRD_PARTY workouts from findExportWindowWorkouts while keeping TRAININGLOADAI and EXTERNAL_AI', async () => {
    const f = fixture();
    f.workouts.findMany.mockResolvedValue([
      { ...f.row, id: 'w-tl', origin: 'TRAININGLOADAI' },
      { ...f.row, id: 'w-ai', origin: 'EXTERNAL_AI' },
      { ...f.row, id: 'w-tp', origin: 'THIRD_PARTY', sourceProvider: 'intervals_icu' },
    ] as never);
    const result = await f.service.findExportWindowWorkouts({
      userId: 'user',
      start: new Date('2026-07-01T00:00:00Z'),
      end: new Date('2026-07-07T23:59:59Z'),
    });
    expect(f.workouts.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          origin: { not: 'THIRD_PARTY' },
        }),
      }),
    );
    expect(result.map((w) => w.id)).toEqual(['w-tl', 'w-ai']);
  });

  it('persists explicit origin and sourceProvider in createIndependentWorkout', async () => {
    const f = fixture();
    await f.service.createIndependentWorkout({
      userId: 'user',
      scheduledDate: new Date('2026-07-06'),
      sportType: 'RUN',
      blocks: [],
      origin: 'THIRD_PARTY',
      sourceProvider: 'intervals_icu',
      changeSource: 'third_party_plan_import',
    });
    expect(f.workouts.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          origin: 'THIRD_PARTY',
          sourceProvider: 'intervals_icu',
        }),
      }),
      f.tx,
    );
  });

  it('persists stepAnnotations (and Prisma.DbNull when absent) in replaceWorkoutSteps', async () => {
    const f = fixture();
    const createStep = jest.fn(async (_input: { data: { stepAnnotations: unknown } }) => ({ id: 'step-1' }));
    const linksWithStep = {
      ...f.links,
      createStep,
    };
    const workoutService = {
      buildWorkoutPlanSteps: () => [
        {
          orderIndex: 0,
          stepType: 'WORK',
          durationType: 'TIME',
          durationValue: 600,
          durationUnit: 'SECONDS',
          stepAnnotations: {
            v: 1,
            secondaryTarget: {
              kind: 'CADENCE',
              value: 85,
              valueHigh: 95,
              unit: 'rpm',
            },
          },
        },
        {
          orderIndex: 1,
          stepType: 'REST',
          durationType: 'TIME',
          durationValue: 180,
          durationUnit: 'SECONDS',
          stepAnnotations: undefined,
        },
      ],
    };
    const service = new PlanExternalSyncService(
      f.prisma as never,
      workoutService as never,
      f.estimator as never,
      {} as never,
      f.workouts as never,
      linksWithStep as never,
      {} as never,
      {} as never,
      { assertStored: async () => undefined } as never,
    );

    await service.replaceWorkoutSteps(f.tx as never, 'workout', []);

    expect(createStep).toHaveBeenCalledTimes(2);
    expect(createStep.mock.calls[0][0]).toMatchObject({
      data: expect.objectContaining({
        stepAnnotations: {
          v: 1,
          secondaryTarget: {
            kind: 'CADENCE',
            value: 85,
            valueHigh: 95,
            unit: 'rpm',
          },
        },
      }),
    });
    expect(createStep.mock.calls[1][0].data.stepAnnotations).toBe(Prisma.DbNull);
  });

  it('updates an existing mapping row by id in updateImportedWorkout when persistMapping returns an id', async () => {
    const f = fixture();
    const updateManyMappings = jest.fn(async () => ({ count: 1 }));
    const upsertMapping = jest.fn(async () => ({ id: 'upserted' }));
    const linksWithMapping = {
      ...f.links,
      updateManyMappings,
      upsertMapping,
    };
    const row = { ...f.row, origin: 'THIRD_PARTY', structureKind: 'ENDURANCE' };
    f.workouts.findUnique.mockResolvedValue(row);
    f.workouts.findFirst.mockResolvedValue(row);
    const service = new PlanExternalSyncService(
      f.prisma as never,
      { buildWorkoutPlanSteps: () => [] } as never,
      f.estimator as never,
      {} as never,
      f.workouts as never,
      linksWithMapping as never,
      {} as never,
      {} as never,
      { assertStored: async () => undefined } as never,
    );

    await service.updateImportedWorkout(
      {
        userId: 'user',
        workoutId: 'workout',
        preferredSessionIndex: 1,
        scheduledDate: new Date('2026-07-06T00:00:00Z'),
        targetPlanId: null,
        targetPlanStartDate: null,
        sportType: 'RUN',
        name: 'Updated Remote Run',
        text: '',
        notes: null,
        status: 'PLANNED',
        blocks: [],
        dayOffset: 0,
        changeSource: 'third_party_plan_import',
      },
      (stored) =>
        ({
          id: 'legacy-map-id',
          userId: 'user',
          provider: 'intervals_icu',
          planWorkoutId: stored.id,
          externalEventId: '9001',
          externalSourceKey: 'intervals-event:9001',
          origin: 'REMOTE',
          syncState: 'SYNCED',
        }) as never,
    );

    expect(updateManyMappings).toHaveBeenCalledWith(
      {
        where: {
          id: 'legacy-map-id',
          userId: 'user',
          provider: 'intervals_icu',
        },
        data: expect.objectContaining({
          externalSourceKey: 'intervals-event:9001',
          externalEventId: '9001',
          planWorkoutId: 'workout',
        }),
      },
      f.tx,
    );
    expect(upsertMapping).not.toHaveBeenCalled();
  });
});
