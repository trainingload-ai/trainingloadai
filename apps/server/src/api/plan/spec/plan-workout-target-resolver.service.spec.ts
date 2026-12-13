import { describe, expect, it, jest } from '@jest/globals';
import {
  SportType,
  WorkoutPlanStepTargetType,
  WorkoutPlanValueUnit,
} from '@prisma/client';
import { WorkoutPrescriptionService } from '@/api/workout/workout-prescription.service';
import { PlanWorkoutTargetResolver } from '../application/plan-workout-target-resolver.service';

function createResolver(zones: Array<Record<string, unknown>>) {
  const users = {
    getComposedUserProfile: jest.fn(async () => ({
      tp: 4,
      ftp: 230,
      lthr: 165,
    })),
    getPaceZoneSettingResolved: jest.fn(async () => ({
      benchmark: 'TP',
      zones,
    })),
    getPowerZoneSettingResolved: jest.fn(
      async (_userId: string, _sport: SportType, { FTP }: { FTP: number }) => ({
        benchmark: 'FTP',
        zones: [{ order: 4, min: 210, max: FTP }],
      }),
    ),
    getHeartRateZoneSetting: jest.fn(
      async (
        _userId: string,
        _sport: SportType,
        { lthr }: { lthr: number },
      ) => ({
        benchmark: 'LTHR',
        zones: [{ order: 4, min: 150, max: lthr }],
      }),
    ),
  };
  return {
    resolver: new PlanWorkoutTargetResolver(
      users as never,
      new WorkoutPrescriptionService(),
    ),
    users,
  };
}

const dynamicPaceStep = {
  id: 'step-1',
  targetResolutionMode: 'DYNAMIC_ZONE',
  targetType: WorkoutPlanStepTargetType.SPEED,
  targetZoneIndex: 4,
  targetZoneLabel: '旧 Z4',
  targetValueLow: 999,
  targetValueHigh: 1_099,
  targetUnit: WorkoutPlanValueUnit.SECONDS,
  targetZoneSystem: 'OLD',
  targetZoneSource: 'OLD',
  targetZoneBasis: { targetLow: 999, targetHigh: 1_099 },
  targetZoneSystemKey: 'old-system',
  targetZoneFingerprint: 'old-fingerprint',
  intensity: 'INTERVAL',
  intensityIntent: { family: 'THRESHOLD' },
};

describe('PlanWorkoutTargetResolver', () => {
  it('propagates a transaction conflict instead of treating current zones as unavailable', async () => {
    const { resolver, users } = createResolver([]);
    const conflict = { code: 'P2034' };
    users.getPaceZoneSettingResolved.mockRejectedValueOnce(conflict);
    await expect(
      resolver.resolveWorkout(
        'user-1',
        {
          sportType: SportType.RUN,
          steps: [dynamicPaceStep],
        },
        {} as never,
      ),
    ).rejects.toBe(conflict);
  });

  it('uses the current zone range instead of the persisted projection', async () => {
    const { resolver } = createResolver([
      { order: 1, name: 'Z1', min: 0.5, max: 0.4 },
      { order: 2, name: 'Z2', min: 0.4, max: 0.35 },
      { order: 3, name: 'Z3', min: 0.35, max: 0.3 },
      { order: 4, name: 'Threshold', min: 0.3, max: 0.25 },
    ]);

    const workout = await resolver.resolveWorkout('user-1', {
      sportType: SportType.RUN,
      steps: [dynamicPaceStep],
    });

    expect(workout.steps[0]).toMatchObject({
      targetZoneIndex: 4,
      targetZoneLabel: 'Threshold',
      targetValueLow: 300,
      targetValueHigh: 250,
      targetUnit: WorkoutPlanValueUnit.SECONDS,
      targetResolutionMode: 'DYNAMIC_ZONE',
    });
    expect(workout.steps[0].targetZoneFingerprint).not.toBe('old-fingerprint');
  });

  it('returns an unavailable dynamic target instead of falling back to stale values', async () => {
    const { resolver } = createResolver([
      { order: 1, name: 'Z1', min: 0.5, max: 0.4 },
      { order: 2, name: 'Z2', min: 0.4, max: 0.35 },
    ]);

    const workout = await resolver.resolveWorkout('user-1', {
      sportType: SportType.RUN,
      steps: [dynamicPaceStep],
    });

    expect(workout.steps[0]).toMatchObject({
      targetZoneIndex: 4,
      targetZoneLabel: 'Z4',
      targetValueLow: null,
      targetValueHigh: null,
      targetUnit: null,
      targetZoneSystemKey: null,
      targetZoneFingerprint: null,
    });
  });

  it('loads one zone setting for a batch of workouts in the same sport', async () => {
    const { resolver, users } = createResolver([
      { order: 4, name: 'Threshold', min: 0.3, max: 0.25 },
    ]);

    await resolver.resolveWorkouts('user-1', [
      { sportType: SportType.RUN, steps: [dynamicPaceStep] },
      {
        sportType: SportType.RUN,
        steps: [{ ...dynamicPaceStep, id: 'step-2' }],
      },
    ]);

    expect(users.getPaceZoneSettingResolved).toHaveBeenCalledTimes(1);
  });

  it('uses one athlete profile for pace, power and nested heart rate targets in the same sport', async () => {
    const { resolver, users } = createResolver([
      { order: 4, min: 0.3, max: 0.25 },
    ]);
    const [run, intervals] = await resolver.resolveWorkouts('user-1', [
      { sportType: SportType.RUN, steps: [dynamicPaceStep] },
      {
        sportType: SportType.RUN,
        steps: [
          { ...dynamicPaceStep, targetType: WorkoutPlanStepTargetType.POWER },
          {
            children: [
              {
                ...dynamicPaceStep,
                targetType: WorkoutPlanStepTargetType.HEART_RATE,
              },
            ],
          },
        ],
      },
    ]);

    expect(run.steps[0]).toMatchObject({
      targetUnit: 'SECONDS',
      targetValueLow: 300,
    });
    expect(intervals.steps).toMatchObject([
      { targetUnit: 'WATTS', targetValueLow: 210, targetValueHigh: 230 },
      {
        children: [
          { targetUnit: 'BPM', targetValueLow: 150, targetValueHigh: 165 },
        ],
      },
    ]);
    expect(users.getComposedUserProfile).toHaveBeenCalledTimes(1);
  });

  it('isolates profile reads by athlete, sport, transaction and resolver lifetime', async () => {
    const { resolver, users } = createResolver([
      { order: 4, min: 0.3, max: 0.25 },
    ]);
    const first = { id: 'first' } as never;
    const second = { id: 'second' } as never;
    const run = { sportType: SportType.RUN, steps: [dynamicPaceStep] };
    const resolvePage = resolver.createWorkoutResolver('user-1', first);
    await resolvePage(run);
    const swim = await resolvePage({ ...run, sportType: SportType.SWIM });
    await resolvePage(run);
    await resolver.resolveWorkout('user-1', run, second);
    await resolver.resolveWorkout('user-2', run, first);
    await resolver.resolveWorkout('user-1', run, first);

    expect(swim.steps[0].targetValueLow).toBe(30);
    expect(users.getComposedUserProfile.mock.calls).toEqual([
      ['user-1', 'RUN', undefined, first],
      ['user-1', 'SWIM', undefined, first],
      ['user-1', 'RUN', undefined, second],
      ['user-2', 'RUN', undefined, first],
      ['user-1', 'RUN', undefined, first],
    ]);
  });

  it('propagates a failed profile snapshot to the transaction and retries on a new read', async () => {
    const { resolver, users } = createResolver([
      { order: 4, min: 0.3, max: 0.25 },
    ]);
    const steps = [
      dynamicPaceStep,
      { ...dynamicPaceStep, targetType: WorkoutPlanStepTargetType.POWER },
    ];
    const conflict = { code: 'P2034' };
    users.getComposedUserProfile.mockRejectedValueOnce(conflict);
    await expect(
      resolver.resolveSteps('user-1', SportType.RUN, steps, {} as never),
    ).rejects.toBe(conflict);
    expect(users.getPowerZoneSettingResolved).not.toHaveBeenCalled();
    await expect(
      resolver.resolveSteps('user-1', SportType.RUN, steps),
    ).resolves.toMatchObject([
      { targetValueLow: 300 },
      { targetValueLow: 210 },
    ]);
  });

  it('keeps valid dimensions when another zone setting fails', async () => {
    const { resolver, users } = createResolver([]);
    users.getPaceZoneSettingResolved.mockRejectedValueOnce(
      new Error('pace unavailable'),
    );
    const result = await resolver.resolveSteps('user-1', SportType.RUN, [
      dynamicPaceStep,
      { ...dynamicPaceStep, targetType: WorkoutPlanStepTargetType.POWER },
    ]);
    expect(result).toMatchObject([
      { targetValueLow: null },
      { targetValueHigh: 230 },
    ]);
  });

  it('keeps the frozen projection for completed workouts', async () => {
    const { resolver, users } = createResolver([
      { order: 4, name: 'Threshold', min: 0.3, max: 0.25 },
    ]);

    const workout = await resolver.resolveWorkout('user-1', {
      sportType: SportType.RUN,
      status: 'DONE',
      steps: [dynamicPaceStep],
    });

    expect(workout.steps[0].targetValueLow).toBe(999);
    expect(users.getPaceZoneSettingResolved).not.toHaveBeenCalled();
    expect(users.getComposedUserProfile).not.toHaveBeenCalled();
  });
});
