import { describe, expect, it, jest } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import { PlanWorkoutExternalSyncDispatcher } from './plan-workout-external-sync-dispatcher.service';
import { PlanWorkoutExternalSyncService } from './plan-workout-external-sync.service';
import type {
  WorkoutDeliveryDecision,
  WorkoutDeliveryPolicyCheckInput,
  WorkoutDeliveryPolicyPort,
} from './workout-delivery-policy.port';
import { IntervalsIcuPlanSyncService } from '../../intervals-icu/intervals-icu-plan-sync.service';

describe('Public workout delivery policy enforcement', () => {
  it('blocks explicit single-workout push on restricted targets while preserving Self-host default when no policy is registered', async () => {
    const syncSingleWorkout = jest.fn(async () => ({ ok: true }));
    const dispatcher = new PlanWorkoutExternalSyncDispatcher();
    dispatcher.registerAdapter({
      provider: 'intervals_icu',
      syncSingleWorkout,
    });

    const workoutRow = {
      id: 'w-1',
      userId: 'u-1',
      revision: 3,
      status: 'PLANNED',
      sportType: 'RUN',
      sportDefinitionCode: null,
      scheduledDate: new Date('2026-12-18T00:00:00.000Z'),
      movedFromWorkoutId: null,
      links: [],
    };
    const workoutsRepo = {
      findFirst: jest.fn(async () => workoutRow),
    };
    const linksRepo = {
      findMappings: jest.fn(async () => []),
    };
    const connection = {
      id: 'conn-i1',
      userId: 'u-1',
      provider: 'intervals_icu',
      status: 'ACTIVE',
      region: 'international',
      externalAthleteId: 'ath-i1',
      lastError: null,
      metadata: { planSync: { exportPlannedWorkouts: true } },
    };
    const connectionsService = {
      model: () => ({
        findMany: jest.fn(async () => [connection]),
      }),
    };
    const evaluate = jest.fn(
      async (
        _input: WorkoutDeliveryPolicyCheckInput,
      ): Promise<WorkoutDeliveryDecision> => ({
        decision: 'PRESERVE',
        reasons: ['LOCAL_ONLY_POLICY'],
        policyMode: 'LOCAL',
        preserveExistingMapping: true,
      }),
    );
    const policy: WorkoutDeliveryPolicyPort = { evaluate };

    const restrictedService = new PlanWorkoutExternalSyncService(
      workoutsRepo as never,
      linksRepo as never,
      connectionsService as never,
      dispatcher,
      undefined,
      undefined,
      undefined,
      undefined,
      policy,
    );

    const now = new Date('2026-12-16T04:00:00.000Z');
    await expect(
      restrictedService.syncWorkoutToProvider('u-1', 'w-1', 'intervals_icu', {
        now,
      }),
    ).rejects.toThrow(BadRequestException);
    expect(syncSingleWorkout).not.toHaveBeenCalled();
    expect(evaluate).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u-1',
        workoutId: 'w-1',
        workoutRevision: 3,
        provider: 'intervals_icu',
        connectionId: 'conn-i1',
        action: 'SEND',
        trigger: 'explicit',
      }),
    );

    const status = await restrictedService.getExternalSyncStatus('u-1', 'w-1', {
      now,
    });
    expect(status.providers[0]).toMatchObject({
      provider: 'intervals_icu',
      canSync: false,
      errorCode: 'LOCAL_ONLY_POLICY',
    });

    // Self-host default (no Managed policy registered) keeps existing behavior.
    const selfHostService = new PlanWorkoutExternalSyncService(
      workoutsRepo as never,
      linksRepo as never,
      connectionsService as never,
      dispatcher,
    );
    await selfHostService.syncWorkoutToProvider('u-1', 'w-1', 'intervals_icu', {
      now,
    });
    expect(syncSingleWorkout).toHaveBeenCalledTimes(1);
  });

  it('preserves restricted Intervals.icu mappings without creating, updating, or deleting remote events', async () => {
    const createEventsBulk = jest.fn(async () => [{ id: 101 }]);
    const updateEvent = jest.fn(async () => ({ id: 101 }));
    const deleteEvent = jest.fn(async () => undefined);
    const listEvents = jest.fn(async () => []);

    const existingMapping = {
      id: 'map-i1',
      userId: 'u-1',
      provider: 'intervals_icu',
      connectionId: 'conn-i1',
      planWorkoutId: 'w-restricted',
      externalEventId: '9001',
      externalAthleteId: 'i123',
      externalSourceKey: 'trainingloadai:workout:w-restricted',
      origin: 'LOCAL',
      syncState: 'SYNCED',
      scheduledDate: new Date('2026-12-18T00:00:00.000Z'),
      lastLocalChecksum: 'old-hash',
      lastSyncedChecksum: 'old-hash',
      remoteDeletedAt: null,
      localDeletedAt: null,
      metadata: { createdByApplication: true, scheduledDate: '2026-12-18' },
    };
    const staleMapping = {
      ...existingMapping,
      id: 'map-i2',
      planWorkoutId: 'w-moved-out',
      externalEventId: '9002',
      externalSourceKey: 'trainingloadai:workout:w-moved-out',
      planWorkout: {
        id: 'w-moved-out',
        revision: 2,
        status: 'MOVED',
        scheduledDate: new Date('2026-12-28T00:00:00.000Z'),
        links: [],
        plan: { status: 'ACTIVE' },
      },
    };

    const planSync = {
      findExportWindowWorkouts: jest.fn(async () => [
        {
          id: 'w-restricted',
          revision: 4,
          name: 'Tempo',
          text: 'work 30m',
          sportType: 'RUN',
          scheduledDate: new Date('2026-12-18T00:00:00.000Z'),
          status: 'PLANNED',
          movedFromWorkoutId: null,
          links: [],
          plan: { title: 'Winter' },
        },
      ]),
      findActiveMappingsByLineage: jest.fn(async () => [existingMapping]),
      findMappings: jest.fn(async () => [existingMapping, staleMapping]),
      findLocalWorkout: jest.fn(async (_u: string, id: string) =>
        id === 'w-moved-out' ? staleMapping.planWorkout : null,
      ),
      findMapping: jest.fn(async () => existingMapping),
      upsertMapping: jest.fn(async () => existingMapping),
      updateMapping: jest.fn(async () => existingMapping),
    };

    const policyDecisions: WorkoutDeliveryPolicyCheckInput[] = [];
    const policy: WorkoutDeliveryPolicyPort = {
      evaluate: async (input) => {
        policyDecisions.push(input);
        return {
          decision: 'PRESERVE',
          reasons: ['NOT_IN_ALLOWED_TARGETS'],
          policyMode: 'ONLY',
          preserveExistingMapping: true,
        };
      },
    };

    const service = new IntervalsIcuPlanSyncService(
      {
        userSetting: { findMany: jest.fn(async () => []) },
      } as never,
      {
        createEventsBulk,
        updateEvent,
        deleteEvent,
        listEvents,
      } as never,
      {
        resolveConnectionCredential: jest.fn(() => ({
          athleteId: 'i123',
          apiKey: 'synthetic',
        })),
      } as never,
      {} as never,
      {} as never,
      planSync as never,
      {
        model: () => ({
          findFirst: jest.fn(async () => null),
          findUnique: jest.fn(async () => ({ metadata: {} })),
          update: jest.fn(async () => ({})),
        }),
      } as never,
      {
        run: async (_key: string, fn: () => Promise<unknown>) => fn(),
        assertHeld: () => undefined,
      } as never,
      undefined,
      undefined,
      undefined,
      policy,
    );

    const result = await service.syncConnectionWeek({
      userId: 'u-1',
      connection: {
        id: 'conn-i1',
        userId: 'u-1',
        status: 'ACTIVE',
        credentialCiphertext: 'synthetic-cipher',
        externalAthleteId: 'i123',
        metadata: { planSync: { exportPlannedWorkouts: true } },
      },
      timezone: 'UTC',
      weekStart: '2026-12-16',
      trigger: 'scheduled',
    });

    expect(createEventsBulk).not.toHaveBeenCalled();
    expect(updateEvent).not.toHaveBeenCalled();
    expect(deleteEvent).not.toHaveBeenCalled();
    expect(result.export.skipped).toBe(1);
    expect(result.export.deleted).toBe(0);
    expect(policyDecisions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          workoutId: 'w-restricted',
          provider: 'intervals_icu',
          action: 'SEND',
          trigger: 'scheduled',
        }),
        expect.objectContaining({
          workoutId: 'w-moved-out',
          provider: 'intervals_icu',
          action: 'WITHDRAW',
          trigger: 'cleanup',
        }),
      ]),
    );
  });
});
