import { PlanDeliveryReadService } from '../application/plan-delivery-read.service';

function fixture(options?: {
  defaultSwimPool?: {
    poolLength: number;
    poolLengthUnit: 'METER' | 'YARD';
    isCustomConfigured: boolean;
  };
}) {
  const row: any = {
    id: 'workout',
    userId: 'owner',
    revision: 2,
    status: 'PLANNED',
    name: 'Intervals',
    notes: '',
    sportType: 'RUN',
    sportDefinitionCode: 'RUN',
    scheduledDate: new Date('2026-11-10T00:00:00Z'),
    structureKind: 'ENDURANCE',
    steps: [],
  };
  const repository = { findFirst: jest.fn(async () => row) };
  let target = 140;
  const endurance = {
    buildPlanBlocksFromWorkoutSteps: jest.fn(
      (_rows: unknown, _sport: unknown) => [
        {
          type: 'work',
          steps: [
            {
              duration: 10,
              primaryTargetMeta: {
                kind: 'HEART_RATE_CUSTOM',
                value: target,
                unit: 'BPM',
              },
            },
          ],
        },
      ],
    ),
  };
  const service = new PlanDeliveryReadService(
    repository as any,
    { resolveWorkout: jest.fn(async (_user: any, value: any) => value) } as any,
    endurance as any,
    {
      buildStrengthStructure: () => ({
        kind: 'STRENGTH',
        version: 1,
        exercises: [],
      }),
    } as any,
    {
      resolve: ({ structure }: any) => ({
        structure,
        text: `10s hr ${structure.kind === 'ENDURANCE' ? structure.blocks[0].steps[0].primaryTargetMeta.value : 'open'}bpm`,
      }),
    } as any,
    options?.defaultSwimPool
      ? ({
          getDefaultSwimPool: jest.fn(async () => options.defaultSwimPool),
        } as any)
      : undefined,
  );
  return {
    row,
    endurance,
    repository,
    service,
    setTarget: (value: number) => (target = value),
  };
}
describe('provider-neutral reviewed plan snapshot', () => {
  it('reads only the owner workout outside draft plans', async () => {
    const f = fixture();
    await f.service.snapshot('owner', 'workout');
    expect(f.repository.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'workout',
          userId: 'owner',
          OR: [{ plan: null }, { plan: { status: { not: 'DRAFT' } } }],
        },
      }),
      undefined,
    );
  });
  it('returns null for missing or unauthorized resources', async () => {
    const f = fixture();
    f.repository.findFirst.mockResolvedValue(null);
    expect(await f.service.snapshot('other', 'workout')).toBeNull();
  });
  it('retains all stored leaf steps and refuses unrepresentable nested repeats', async () => {
    const f = fixture();
    f.row.steps = [
      { id: 'r', parentId: null, stepType: 'REPEAT' },
      { id: 'a', parentId: 'r', stepType: 'WORK' },
      { id: 'b', parentId: 'r', stepType: 'REST' },
    ];
    await f.service.snapshot('owner', 'workout');
    expect(
      f.endurance.buildPlanBlocksFromWorkoutSteps.mock.calls[0][0],
    ).toMatchObject([{ id: 'r', children: [{ id: 'a' }, { id: 'b' }] }]);
    f.row.steps[1].stepType = 'REPEAT';
    await expect(f.service.snapshot('owner', 'workout')).rejects.toThrow(
      'WORKOUT_DELIVERY_NESTED_REPEAT_UNSUPPORTED',
    );
  });
  it('binds the exact IR, local revision and date to the checksum', async () => {
    const f = fixture();
    const initial = await f.service.snapshot('owner', 'workout');
    expect(initial?.text).toBe('10s hr 140bpm');
    expect((await f.service.snapshot('owner', 'workout'))?.checksum).toBe(
      initial?.checksum,
    );
    f.setTarget(155);
    expect((await f.service.snapshot('owner', 'workout'))?.checksum).not.toBe(
      initial?.checksum,
    );
    f.setTarget(140);
    f.row.revision = 3;
    expect((await f.service.snapshot('owner', 'workout'))?.checksum).not.toBe(
      initial?.checksum,
    );
    f.row.revision = 2;
    f.row.scheduledDate = new Date('2026-11-11T00:00:00Z');
    expect((await f.service.snapshot('owner', 'workout'))?.checksum).not.toBe(
      initial?.checksum,
    );
  });

  it('includes swim poolLength and poolLengthUnit in the snapshot and checksum', async () => {
    const f = fixture();
    f.row.sportType = 'SWIM';
    f.row.poolLength = 25;
    f.row.poolLengthUnit = 'METER';
    const first = await f.service.snapshot('owner', 'workout');
    expect(first?.poolLength).toBe(25);
    expect(first?.poolLengthUnit).toBe('METER');

    f.row.poolLength = 50;
    const second = await f.service.snapshot('owner', 'workout');
    expect(second?.poolLength).toBe(50);
    expect(second?.checksum).not.toBe(first?.checksum);
  });

  it('falls back to user default swim pool when SWIM workout has no stored poolLength', async () => {
    const f = fixture({
      defaultSwimPool: {
        poolLength: 50,
        poolLengthUnit: 'METER',
        isCustomConfigured: true,
      },
    });
    f.row.sportType = 'SWIM';
    f.row.poolLength = null;
    f.row.poolLengthUnit = null;
    const snap = await f.service.snapshot('owner', 'workout');
    expect(snap?.poolLength).toBe(50);
    expect(snap?.poolLengthUnit).toBe('METER');

    // Explicit workout poolLength still takes precedence over user default
    f.row.poolLength = 25;
    f.row.poolLengthUnit = 'YARD';
    const explicitSnap = await f.service.snapshot('owner', 'workout');
    expect(explicitSnap?.poolLength).toBe(25);
    expect(explicitSnap?.poolLengthUnit).toBe('YARD');
    expect(explicitSnap?.checksum).not.toBe(snap?.checksum);
  });

  it('falls back safely when stored workout name is blank or whitespace-only', async () => {
    const f = fixture();
    f.row.name = '   ';
    f.row.sportDefinitionCode = 'ROAD_RUNNING';
    const withCode = await f.service.snapshot('owner', 'workout');
    expect(withCode?.name).toBe('ROAD_RUNNING');

    f.row.name = '';
    f.row.sportDefinitionCode = null;
    const withSport = await f.service.snapshot('owner', 'workout');
    expect(withSport?.name).toBe('RUN');
  });

  it('does not inject user default poolLength into explicit OPEN_WATER_SWIMMING workouts (RH03b)', async () => {
    const f = fixture({
      defaultSwimPool: {
        poolLength: 25,
        poolLengthUnit: 'METER',
        isCustomConfigured: true,
      },
    });
    f.row.sportType = 'SWIM';
    f.row.sportDefinitionCode = 'OPEN_WATER_SWIMMING';
    f.row.poolLength = null;
    f.row.poolLengthUnit = null;
    const snap = await f.service.snapshot('owner', 'workout');
    expect(snap?.poolLength).toBeUndefined();
    expect(snap?.poolLengthUnit).toBeUndefined();
  });
});

it('resolves a reviewed snapshot from the same read transaction as the calendar', async () => {
  const f = fixture();
  const tx = { planWorkout: { findFirst: async () => null } };
  f.repository.findFirst.mockImplementation(async (...args: unknown[]) =>
    args[1] === tx ? { ...f.row, revision: 7 } : f.row,
  );
  expect(
    await f.service.snapshot('owner', 'workout', tx as never),
  ).toMatchObject({ revision: 7 });
});
