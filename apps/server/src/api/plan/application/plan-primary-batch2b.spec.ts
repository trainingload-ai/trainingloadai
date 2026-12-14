import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import { BusinessException } from '@/filters/business-exception/business.exception';
import { PlanTemplateService } from '@/api/plan-template/plan-template.service';
import { PlanWriteSupport } from './plan-write.support';
import { PlanWorkoutMutabilityPolicy } from './plan-workout-mutability.policy';

describe('Plan Primary & Templates Batch 2B (PN01, IN02/Spec:S07, PN02)', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  describe('PN01: updateWorkoutStatus enforces expectedRevision and expectedStatus inside lock', () => {
    function buildStatusSupport(workout: {
      id: string;
      revision: number;
      status: 'PLANNED' | 'DONE' | 'SKIPPED' | 'MOVED';
    }) {
      const update = jest.fn(async () => ({
        ...workout,
        status: 'SKIPPED',
        revision: workout.revision + 1,
        steps: [],
        strengthExercises: [],
        links: [],
      }));
      const markExternalMappings = jest.fn(async () => undefined);
      const appendEvent = jest.fn(async () => undefined);
      const emitWorkoutsChanged = jest.fn(async () => undefined);
      const support = Object.create(
        PlanWriteSupport.prototype,
      ) as PlanWriteSupport;
      Object.assign(support, {
        workouts: {
          lockForUpdate: jest.fn(async () => undefined),
          update,
        },
        links: { updateMany: jest.fn(async () => ({ count: 0 })) },
        coachContext: { appendEvent },
        assertWorkoutOwnership: jest.fn(async () => ({
          ...workout,
          planId: 'plan-1',
          userId: 'user-1',
          scheduledDate: new Date('2026-12-13T00:00:00Z'),
        })),
        assertWorkoutMutable: jest.fn(async () => undefined),
        assertWorkoutHasNoActivityLink: jest.fn(async () => undefined),
        markExternalMappings,
        attachActualLoadToWorkout: jest.fn(async () => undefined),
        normalizePlanWorkoutRow: (row: unknown) => row,
        emitWorkoutsChanged,
      });
      const tx = { $executeRaw: jest.fn(async () => 1) } as never;
      return {
        support,
        tx,
        update,
        markExternalMappings,
        appendEvent,
        emitWorkoutsChanged,
      };
    }

    it('rejects stale expectedRevision (v7 vs v8) without updating, marking external mappings, or emitting events', async () => {
      const {
        support,
        tx,
        update,
        markExternalMappings,
        appendEvent,
        emitWorkoutsChanged,
      } = buildStatusSupport({
        id: 'w-1',
        revision: 8,
        status: 'PLANNED',
      });

      await expect(
        support.updateWorkoutStatus('user-1', 'plan-1', 'w-1', 'SKIPPED', undefined, {
          tx,
          expectedRevision: 7,
          expectedStatus: 'PLANNED',
        }),
      ).rejects.toThrow(BusinessException);

      expect(update).not.toHaveBeenCalled();
      expect(markExternalMappings).not.toHaveBeenCalled();
      expect(appendEvent).not.toHaveBeenCalled();
      expect(emitWorkoutsChanged).not.toHaveBeenCalled();
    });

    it('rejects mismatched expectedStatus (PLANNED vs DONE) without mutating', async () => {
      const { support, tx, update, markExternalMappings } = buildStatusSupport({
        id: 'w-1',
        revision: 7,
        status: 'DONE',
      });

      await expect(
        support.updateWorkoutStatus('user-1', 'plan-1', 'w-1', 'SKIPPED', undefined, {
          tx,
          expectedRevision: 7,
          expectedStatus: 'PLANNED',
        }),
      ).rejects.toThrow(BusinessException);

      expect(update).not.toHaveBeenCalled();
      expect(markExternalMappings).not.toHaveBeenCalled();
    });

    it('succeeds when expectedRevision and expectedStatus match', async () => {
      const { support, tx, update, markExternalMappings } = buildStatusSupport({
        id: 'w-1',
        revision: 7,
        status: 'PLANNED',
      });

      const res = await support.updateWorkoutStatus(
        'user-1',
        'plan-1',
        'w-1',
        'SKIPPED',
        undefined,
        {
          tx,
          expectedRevision: 7,
          expectedStatus: 'PLANNED',
        },
      );

      expect(update).toHaveBeenCalledTimes(1);
      expect(markExternalMappings).toHaveBeenCalledWith(tx, ['w-1'], 'LOCAL_DELETED');
      expect((res.workout as { revision: number }).revision).toBe(8);
    });
  });

  describe('IN02 + Spec:S07: primary plan anchor uses athlete local timezone and rolling plan allows local today', () => {
    it('creates primary plan anchored to Los Angeles local date (2026-12-12) when UTC clock is 2026-12-13T04:57:00Z', async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date('2026-12-13T04:57:00.000Z'));

      const createdPlans: Array<Record<string, unknown>> = [];
      const support = Object.create(
        PlanWriteSupport.prototype,
      ) as PlanWriteSupport;
      Object.assign(support, {
        userService: {
          getPreferredTimezone: jest.fn(async () => 'America/Los_Angeles'),
        },
        plans: {
          findFirst: jest.fn(async () => null),
          create: jest.fn(async (args: { data: Record<string, unknown> }) => {
            const row = { id: 'plan-la', ...args.data };
            createdPlans.push(row);
            return row;
          }),
        },
        coachContext: {
          ensureContext: jest.fn(async () => undefined),
        },
        getPlanDetail: jest.fn(async (_u: string, planId: string) => ({
          plan: createdPlans.find((p) => p.id === planId),
        })),
      });

      const tx = {} as never;
      await support.getOrCreatePrimaryPlan('user-la', { tx });

      expect(createdPlans).toHaveLength(1);
      expect((createdPlans[0].startDate as Date).toISOString().slice(0, 10)).toBe(
        '2026-12-12',
      );
      expect(createdPlans[0].activationTimezone).toBe('America/Los_Angeles');
    });

    it('assertNewWorkoutMutable allows athlete local today (2026-12-12) on a ROLLING plan even if legacy anchor is UTC 2026-12-13', async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date('2026-12-13T04:57:00.000Z'));

      const support = Object.create(
        PlanWriteSupport.prototype,
      ) as PlanWriteSupport;
      Object.assign(support, {
        userService: {
          getPreferredTimezone: jest.fn(async () => 'America/Los_Angeles'),
        },
        workoutMutability: new PlanWorkoutMutabilityPolicy(),
        parseStoredScheduleConstraints: () => null,
      });

      const plan = {
        id: 'plan-legacy-utc',
        status: 'ACTIVE',
        planningMode: 'ROLLING',
        periodWeeks: null,
        startDate: new Date('2026-12-13T00:00:00.000Z'),
        activationTimezone: 'America/Los_Angeles',
        generationMetadata: null,
        supersededBy: null,
      };

      const check = (
        support as unknown as {
          assertNewWorkoutMutable: (
            userId: string,
            plan: unknown,
            scheduledDate: Date,
          ) => Promise<void>;
        }
      ).assertNewWorkoutMutable(
        'user-la',
        plan,
        new Date('2026-12-12T00:00:00.000Z'),
      );

      await expect(check).resolves.toBeUndefined();
    });
  });

  describe('PN02: template preview and append reject workouts earlier than primary plan anchor / athlete today', () => {
    it('PlanWriteSupport.appendWorkoutsToPrimaryPlan rejects workouts before primary startDate with earliestAvailableDate', async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date('2026-12-13T10:00:00.000Z'));

      const create = jest.fn(async () => []);
      const support = Object.create(
        PlanWriteSupport.prototype,
      ) as PlanWriteSupport;
      Object.assign(support, {
        userService: {
          getPreferredTimezone: jest.fn(async () => 'UTC'),
        },
        ensurePrimaryPlanRow: jest.fn(async () => ({
          id: 'primary-1',
          startDate: new Date('2026-12-13T00:00:00.000Z'),
        })),
        workouts: {
          findMany: jest.fn(async () => []),
          createScheduledBatch: create,
        },
      });

      const tx = { $executeRaw: jest.fn(async () => 1) } as never;

      let thrown: unknown;
      try {
        await support.appendWorkoutsToPrimaryPlan(
          'athlete',
          {
            source: 'template',
            startDate: '2026-12-07',
            workouts: [
              {
                weekIndex: 1,
                dayIndex: 2,
                sportType: 'RUN',
                text: 'Easy 20m',
              },
            ],
          },
          { tx },
        );
      } catch (err) {
        thrown = err;
      }

      expect(thrown).toBeInstanceOf(BadRequestException);
      expect((thrown as BadRequestException).getResponse()).toEqual(
        expect.objectContaining({
          code: 'PLAN_START_DATE_TOO_EARLY',
          earliestAvailableDate: '2026-12-13',
          firstWorkoutDate: '2026-12-08',
        }),
      );
      expect(create).not.toHaveBeenCalled();
    });

    it('PlanTemplateService.preview rejects race-anchored backwards schedule when workouts fall before earliest schedulable date', async () => {
      const previewCreate = jest.fn(async () => ({ id: 'preview-1' }));
      const service = new PlanTemplateService(
        {} as never,
        {
          getPrimaryPlanSchedulableStartDate: jest.fn(async () => '2026-12-13'),
        } as never,
        {
          get: jest.fn(async () => ({
            personalizationReadiness: 'ready',
            activityCount: 20,
            validWeeks: 8,
            activeDaysPerWeek: 4,
            medianRunsPerWeek: 4,
            medianDistanceMetersPerWeek: 35000,
            medianDurationMinutesPerWeek: 210,
            latestWeekDurationMinutes: 210,
            latestWeekDistanceMeters: 35000,
            longestRunDistanceMeters: 16000,
            longestContinuousRunMinutes: 90,
            recent5kSeconds: 1320,
            recentRaceEffort: null,
          })),
        } as never,
        {
          resolve: jest.fn(async () => ({
            state: 'AVAILABLE',
            resolvedAt: '2026-12-13T00:00:00.000Z',
            vdot: 45,
          })),
          resolveGoalRace: jest.fn(async () => ({
            eventId: 'race-1',
            title: 'Dec 27 Half Marathon',
            raceDate: '2026-12-27',
            distanceMeters: 21097.5,
          })),
          evaluate: jest.fn(({ targetRace }: { targetRace: unknown }) => ({
            eligibility: {
              status: 'NOT_ELIGIBLE',
              reasonCodes: ['PLAN_PERIOD_TOO_SHORT'],
              missingInputs: [],
            },
            targetRace,
          })),
        } as never,
        { create: previewCreate } as never,
      );

      let thrown: unknown;
      try {
        await service.createPreview('user-1', 'target-half-marathon', {
          startDate: '2026-12-14',
          preferredWeekdays: [1, 2, 4, 5, 7],
          longRunWeekday: 7,
          targetRaceEventId: 'race-1',
          locale: 'en',
        });
      } catch (err) {
        thrown = err;
      }

      expect(thrown).toBeInstanceOf(BadRequestException);
      expect((thrown as BadRequestException).getResponse()).toEqual(
        expect.objectContaining({
          code: 'PLAN_START_DATE_TOO_EARLY',
          earliestAvailableDate: '2026-12-13',
        }),
      );
      expect(previewCreate).not.toHaveBeenCalled();
    });
  });
});
