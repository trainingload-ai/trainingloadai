import {
  planPosition,
  rememberWorkout,
  type ScheduledWorkout,
} from './workout-schedule';
import { createHash } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import { PlanQueryService } from '@/api/plan/application/plan-query.service';
import { PlanService } from '@/api/plan/plan.service';
import type { PlanDeliverySnapshot } from '@/api/plan/application/plan-delivery-read.service';
import { WorkoutDefinitionService } from '@/api/workout/workout-definition.service';
import type { WorkoutStructureKind } from '@shared/workout-structure';
import {
  PLAN_SYNC_PROVIDERS,
  summarizeNotesPreview,
  summarizePlanSyncItems,
  weekdayNameForYmd,
  type PlanSyncEnvelope,
  type PlanSyncItemResult,
  type PlanSyncProviderId,
  type PlanSyncWorkoutInput,
  type getPlanSyncStatusInputSchema,
  type syncWorkoutsInputSchema,
  type validatePlanSyncInputSchema,
  type withdrawWorkoutsInputSchema,
} from './plan-sync.contract';
import {
  buildAgentFixableError,
  buildConflictError,
  buildUserActionRequiredError,
  mapProviderRuntimeError,
  mapWorkoutDslError,
} from './plan-sync-error.mapper';
import { PlanSyncPlatformRegistry } from './plan-sync-platform.registry';

function deterministicUuid(seed: string): string {
  const bytes = createHash('sha256').update(seed).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

type ExistingDayWorkout = ScheduledWorkout & { scheduledDate: Date | null };

function isRemoteAlreadyAbsentError(error: unknown): boolean {
  if (error instanceof NotFoundException) return true;
  if (
    error &&
    typeof error === 'object' &&
    'status' in error &&
    (error as { status?: unknown }).status === 404
  ) {
    return true;
  }
  const msg = error instanceof Error ? error.message : String(error ?? '');
  const upper = msg.toUpperCase();
  return (
    /\b404\b/.test(upper) ||
    upper.includes('REMOTE_DELETED') ||
    upper.includes('ALREADY_DELETED') ||
    upper.includes('DOES_NOT_EXIST') ||
    upper.includes('WORKOUT_NOT_FOUND')
  );
}

@Injectable()
export class PlanSyncService {
  constructor(
    private readonly platforms: PlanSyncPlatformRegistry,
    private readonly workoutDefinitions: WorkoutDefinitionService,
    private readonly plans: PlanService,
    private readonly planQuery: PlanQueryService,
  ) {}

  private mapError(
    provider: PlanSyncProviderId,
    error: unknown,
    context?: {
      workoutIndex?: number;
      workoutId?: string | null;
      scheduledDate?: string | null;
    },
  ) {
    return typeof this.platforms.mapProviderError === 'function'
      ? this.platforms.mapProviderError(provider, error, context)
      : mapProviderRuntimeError(provider, error, context);
  }

  describePlatform(userId: string, provider: PlanSyncProviderId) {
    return this.platforms.get(provider).describeCapabilities(userId);
  }

  describeAllPlatforms(userId: string) {
    return this.platforms.describeAll(userId);
  }

  /** Side-effect-free validation: DSL parsing, platform compilation, connection readiness, and schedule conflict checks. */
  async validatePlanSync(
    userId: string,
    input: z.output<typeof validatePlanSyncInputSchema>,
  ): Promise<PlanSyncEnvelope> {
    const targetProviders = await this.resolveTargetProviders(
      userId,
      input.providers,
    );
    if (!targetProviders.length) {
      return summarizePlanSyncItems([
        {
          clientWorkoutKey: input.workouts[0]?.clientWorkoutKey ?? null,
          workoutId: null,
          provider: 'garmin',
          scheduledDate: input.workouts[0]?.scheduledDate ?? null,
          status: 'failed',
          deliveryId: null,
          externalId: null,
          compatibility: 'unknown',
          warnings: [],
          error: buildUserActionRequiredError({
            code: 'NO_EXPORT_PLATFORM_ENABLED',
            providerCode: 'NO_EXPORT_PLATFORM_ENABLED',
            message:
              'No connected platform currently has planned workout export enabled. Call get_integration_status and guide the user to enable export.',
            requiredUserSteps: [
              'Open Trainingload.ai integration settings.',
              'Connect Garmin, Suunto, Wahoo, COROS, or Intervals.icu and enable planned workout export.',
            ],
          }),
        },
      ]);
    }

    const existingByDate = await this.loadExistingScheduledByDate(
      userId,
      input.workouts.map((item) => item.scheduledDate),
    );
    const items: PlanSyncItemResult[] = [];

    for (const [workoutIndex, workout] of input.workouts.entries()) {
      const snapshotResult = this.buildPreviewSnapshot(workout, workoutIndex);
      if ('error' in snapshotResult) {
        for (const provider of targetProviders) {
          items.push({
            clientWorkoutKey: workout.clientWorkoutKey,
            workoutId: workout.workoutId ?? null,
            provider,
            scheduledDate: workout.scheduledDate,
            status: 'failed',
            deliveryId: null,
            externalId: null,
            compatibility: 'unsupported',
            warnings: [],
            error: snapshotResult.error,
          });
        }
        continue;
      }

      const conflicting = this.findDateConflict(
        existingByDate.get(workout.scheduledDate) ?? [],
        workout.workoutId,
      );

      const previewStart = items.length;
      for (const provider of targetProviders) {
        const adapter = this.platforms.get(provider);
        const validation = await adapter.validateWorkout({
          userId,
          workoutIndex,
          input: workout,
          snapshot: snapshotResult.snapshot,
        });
        if (validation.error) {
          items.push({
            clientWorkoutKey: workout.clientWorkoutKey,
            workoutId: workout.workoutId ?? null,
            provider,
            scheduledDate: workout.scheduledDate,
            status: 'failed',
            deliveryId: null,
            externalId: null,
            compatibility: validation.compatibility,
            warnings: validation.warnings,
            error: validation.error,
          });
          continue;
        }
        if (conflicting && input.conflictPolicy === 'fail') {
          items.push({
            clientWorkoutKey: workout.clientWorkoutKey,
            workoutId: workout.workoutId ?? null,
            provider,
            scheduledDate: workout.scheduledDate,
            status: 'failed',
            deliveryId: null,
            externalId: null,
            compatibility: validation.compatibility,
            warnings: validation.warnings,
            error: buildConflictError({
              code: 'SCHEDULE_DATE_CONFLICT',
              providerCode: 'SCHEDULE_DATE_CONFLICT',
              message: `A planned workout already exists on ${workout.scheduledDate}. Ask the user whether to skip, overwrite, or reschedule.`,
              conflict: {
                type: 'schedule_date_conflict',
                existingWorkoutId: conflicting.id || null,
                existingName: conflicting.name,
                existingNotesPreview: summarizeNotesPreview(conflicting.notes),
                existingSource: conflicting.plan?.sourceType
                  ? String(conflicting.plan.sourceType)
                  : null,
                scheduledDate: workout.scheduledDate,
                scheduledWeekday: weekdayNameForYmd(workout.scheduledDate),
                resolutionOptions: ['skip', 'overwrite', 'reschedule'],
              },
            }),
          });
          continue;
        }
        items.push({
          clientWorkoutKey: workout.clientWorkoutKey,
          workoutId: workout.workoutId ?? null,
          provider,
          scheduledDate: workout.scheduledDate,
          status:
            conflicting && input.conflictPolicy === 'skip'
              ? 'skipped'
              : 'valid',
          deliveryId: null,
          externalId: null,
          compatibility: validation.compatibility,
          warnings: validation.warnings,
          error: null,
        });
      }
      if (items.slice(previewStart).some((item) => item.status === 'valid')) {
        // A proposed insert has no persistent id to expose in a conflict.
        rememberWorkout(existingByDate, workout.scheduledDate, {
          id: workout.workoutId ?? conflicting?.id ?? '',
          name: workout.name,
          notes: workout.notes,
        });
      }
    }

    return summarizePlanSyncItems(items);
  }

  /** Idempotent local persistence + per-provider sync with strict per-item error isolation. */
  async syncWorkouts(
    userId: string,
    input: z.output<typeof syncWorkoutsInputSchema>,
  ): Promise<PlanSyncEnvelope> {
    const targetProviders = await this.resolveTargetProviders(
      userId,
      input.providers,
    );
    const inlineWorkouts = input.workouts ?? [];
    const directWorkoutIds = input.workoutIds ?? [];
    if (!targetProviders.length) {
      return summarizePlanSyncItems([
        {
          clientWorkoutKey: inlineWorkouts[0]?.clientWorkoutKey ?? null,
          workoutId: directWorkoutIds[0] ?? null,
          provider: 'garmin',
          scheduledDate: inlineWorkouts[0]?.scheduledDate ?? null,
          status: 'failed',
          deliveryId: null,
          externalId: null,
          compatibility: 'unknown',
          warnings: [],
          error: buildUserActionRequiredError({
            code: 'NO_EXPORT_PLATFORM_ENABLED',
            providerCode: 'NO_EXPORT_PLATFORM_ENABLED',
            message:
              'No connected platform has planned workout export enabled. Ask the user to connect a platform and enable export first.',
            requiredUserSteps: [
              'Open Trainingload.ai integration settings.',
              'Connect Garmin, Suunto, Wahoo, COROS, or Intervals.icu and enable planned workout export.',
            ],
          }),
        },
      ]);
    }

    const existingByDate = await this.loadExistingScheduledByDate(
      userId,
      inlineWorkouts.map((item) => item.scheduledDate),
    );
    const items: PlanSyncItemResult[] = [];

    for (const [directIndex, workoutId] of directWorkoutIds.entries()) {
      const existing = await this.planQuery.findWorkout({
        where: { id: workoutId, userId },
        select: {
          id: true,
          planId: true,
          scheduledDate: true,
          sportType: true,
          sportDefinitionCode: true,
          name: true,
          text: true,
          notes: true,
          poolLength: true,
          poolLengthUnit: true,
        },
      });
      if (!existing || !existing.scheduledDate) {
        for (const provider of targetProviders) {
          items.push({
            clientWorkoutKey: null,
            workoutId,
            provider,
            scheduledDate: null,
            status: 'failed',
            deliveryId: null,
            externalId: null,
            compatibility: 'unknown',
            warnings: [],
            error: buildAgentFixableError({
              code: 'WORKOUT_NOT_FOUND',
              providerCode: 'WORKOUT_NOT_FOUND',
              message: `Planned workout ${workoutId} was not found or has no scheduledDate.`,
              field: `workoutIds[${directIndex}]`,
              constraint: { existingScheduledWorkoutRequired: true },
              suggestedFix:
                'Call get_primary_plan or list_planned_workouts to obtain a valid scheduled workoutId.',
            }),
          });
        }
        continue;
      }
      const scheduledDate = existing.scheduledDate.toISOString().slice(0, 10);
      const sportUpper = String(existing.sportType);
      const normalizedSport =
        sportUpper === 'RUN' ||
        sportUpper === 'CYCLING' ||
        sportUpper === 'SWIM' ||
        sportUpper === 'STRENGTH'
          ? sportUpper
          : 'RUN';
      const syntheticInput: PlanSyncWorkoutInput = {
        clientWorkoutKey: `existing:${existing.id}`,
        workoutId: existing.id,
        scheduledDate,
        sportType: normalizedSport,
        ...(existing.sportDefinitionCode
          ? { sportDefinitionCode: existing.sportDefinitionCode }
          : {}),
        name: existing.name ?? 'Planned Workout',
        workoutText: existing.text,
        ...(existing.notes ? { notes: existing.notes } : {}),
        ...(existing.poolLength != null
          ? {
              options: {
                poolLength: Number(existing.poolLength),
                ...(existing.poolLengthUnit === 'METER' ||
                existing.poolLengthUnit === 'YARD'
                  ? { poolLengthUnit: existing.poolLengthUnit }
                  : {}),
              },
            }
          : {}),
      };
      const snapshotResult = this.buildPreviewSnapshot(
        syntheticInput,
        directIndex,
      );
      if ('error' in snapshotResult) {
        for (const provider of targetProviders) {
          items.push({
            clientWorkoutKey: null,
            workoutId: existing.id,
            provider,
            scheduledDate,
            status: 'failed',
            deliveryId: null,
            externalId: null,
            compatibility: 'unsupported',
            warnings: [],
            error: snapshotResult.error,
          });
        }
        continue;
      }
      for (const provider of targetProviders) {
        const validation = await this.platforms.get(provider).validateWorkout({
          userId,
          workoutIndex: directIndex,
          input: syntheticInput,
          snapshot: snapshotResult.snapshot,
        });
        if (validation.error) {
          items.push({
            clientWorkoutKey: null,
            workoutId: existing.id,
            provider,
            scheduledDate,
            status: 'failed',
            deliveryId: null,
            externalId: null,
            compatibility: validation.compatibility,
            warnings: validation.warnings,
            error: validation.error,
          });
          continue;
        }
        if (validation.compatibility === 'degraded' && !input.acceptDegraded) {
          items.push({
            clientWorkoutKey: null,
            workoutId: existing.id,
            provider,
            scheduledDate,
            status: 'failed',
            deliveryId: null,
            externalId: null,
            compatibility: 'degraded',
            warnings: validation.warnings,
            error: buildAgentFixableError({
              code: 'DEGRADED_EXPORT_CONFIRMATION_REQUIRED',
              providerCode: `${provider.toUpperCase()}_WARNINGS_NOT_ACCEPTED`,
              message: `${provider} will export this workout with minor approximations. Confirm with the user or re-call with acceptDegraded: true.`,
              field: 'acceptDegraded',
              constraint: { acceptDegraded: true },
              suggestedFix:
                'Review warnings with the user and re-call sync_workouts_to_platform with acceptDegraded: true.',
            }),
          });
          continue;
        }
        try {
          const outcome = await this.platforms.get(provider).syncWorkout({
            userId,
            workoutId: existing.id,
            workoutIndex: directIndex,
            input: syntheticInput,
            acceptDegraded: input.acceptDegraded,
          });
          items.push({
            clientWorkoutKey: null,
            workoutId: existing.id,
            provider,
            scheduledDate,
            status: outcome.status,
            deliveryId: outcome.deliveryId,
            externalId: outcome.externalId,
            compatibility: outcome.compatibility,
            warnings: outcome.warnings,
            error: null,
          });
        } catch (error) {
          const mappedError = this.mapError(provider, error, {
            workoutIndex: directIndex,
            workoutId: existing.id,
            scheduledDate,
          });
          items.push({
            clientWorkoutKey: null,
            workoutId: existing.id,
            provider,
            scheduledDate,
            status: 'failed',
            deliveryId: null,
            externalId: null,
            compatibility: validation.compatibility,
            warnings: validation.warnings,
            error: mappedError,
          });
        }
      }
    }

    for (const [workoutIndex, workout] of inlineWorkouts.entries()) {
      const snapshotResult = this.buildPreviewSnapshot(workout, workoutIndex);
      if ('error' in snapshotResult) {
        for (const provider of targetProviders) {
          items.push({
            clientWorkoutKey: workout.clientWorkoutKey,
            workoutId: workout.workoutId ?? null,
            provider,
            scheduledDate: workout.scheduledDate,
            status: 'failed',
            deliveryId: null,
            externalId: null,
            compatibility: 'unsupported',
            warnings: [],
            error: snapshotResult.error,
          });
        }
        continue;
      }

      // Pre-validate every target provider before writing locally so invalid payloads do not leave orphan workouts.
      const providerValidations = new Map<
        PlanSyncProviderId,
        Awaited<
          ReturnType<
            ReturnType<PlanSyncPlatformRegistry['get']>['validateWorkout']
          >
        >
      >();
      const validProviders: PlanSyncProviderId[] = [];
      for (const provider of targetProviders) {
        const validation = await this.platforms.get(provider).validateWorkout({
          userId,
          workoutIndex,
          input: workout,
          snapshot: snapshotResult.snapshot,
        });
        providerValidations.set(provider, validation);
        if (validation.error) {
          items.push({
            clientWorkoutKey: workout.clientWorkoutKey,
            workoutId: workout.workoutId ?? null,
            provider,
            scheduledDate: workout.scheduledDate,
            status: 'failed',
            deliveryId: null,
            externalId: null,
            compatibility: validation.compatibility,
            warnings: validation.warnings,
            error: validation.error,
          });
        } else if (
          validation.compatibility === 'degraded' &&
          !input.acceptDegraded
        ) {
          items.push({
            clientWorkoutKey: workout.clientWorkoutKey,
            workoutId: workout.workoutId ?? null,
            provider,
            scheduledDate: workout.scheduledDate,
            status: 'failed',
            deliveryId: null,
            externalId: null,
            compatibility: 'degraded',
            warnings: validation.warnings,
            error: buildAgentFixableError({
              code: 'DEGRADED_EXPORT_CONFIRMATION_REQUIRED',
              providerCode: `${provider.toUpperCase()}_WARNINGS_NOT_ACCEPTED`,
              message: `${provider} will export this workout with minor approximations. Confirm with the user or refine the workout steps.`,
              field: 'acceptDegraded',
              constraint: { acceptDegraded: true },
              suggestedFix:
                'Review warnings with the user and re-call sync_workouts_to_platform with acceptDegraded: true, or simplify workoutText.',
            }),
          });
        } else {
          validProviders.push(provider);
        }
      }

      if (!validProviders.length) {
        continue;
      }

      const conflicting = this.findDateConflict(
        existingByDate.get(workout.scheduledDate) ?? [],
        workout.workoutId,
      );
      if (conflicting && input.conflictPolicy === 'fail') {
        for (const provider of validProviders) {
          const validation = providerValidations.get(provider)!;
          items.push({
            clientWorkoutKey: workout.clientWorkoutKey,
            workoutId: workout.workoutId ?? null,
            provider,
            scheduledDate: workout.scheduledDate,
            status: 'failed',
            deliveryId: null,
            externalId: null,
            compatibility: validation.compatibility,
            warnings: validation.warnings,
            error: buildConflictError({
              code: 'SCHEDULE_DATE_CONFLICT',
              providerCode: 'SCHEDULE_DATE_CONFLICT',
              message: `A planned workout already exists on ${workout.scheduledDate}. Ask the user whether to skip, overwrite, or reschedule.`,
              conflict: {
                type: 'schedule_date_conflict',
                existingWorkoutId: conflicting.id,
                existingName: conflicting.name,
                existingNotesPreview: summarizeNotesPreview(conflicting.notes),
                existingSource: conflicting.plan?.sourceType
                  ? String(conflicting.plan.sourceType)
                  : null,
                scheduledDate: workout.scheduledDate,
                scheduledWeekday: weekdayNameForYmd(workout.scheduledDate),
                resolutionOptions: ['skip', 'overwrite', 'reschedule'],
              },
            }),
          });
        }
        continue;
      }

      if (conflicting && input.conflictPolicy === 'skip') {
        for (const provider of validProviders) {
          const validation = providerValidations.get(provider)!;
          items.push({
            clientWorkoutKey: workout.clientWorkoutKey,
            workoutId: conflicting.id,
            provider,
            scheduledDate: workout.scheduledDate,
            status: 'skipped',
            deliveryId: null,
            externalId: null,
            compatibility: validation.compatibility,
            warnings: validation.warnings,
            error: null,
          });
        }
        continue;
      }

      let persistedWorkoutId: string;
      try {
        persistedWorkoutId = await this.persistWorkoutForSync({
          userId,
          idempotencyKey: input.idempotencyKey,
          workout,
          conflicting:
            input.conflictPolicy === 'overwrite' ? conflicting : undefined,
        });
        rememberWorkout(existingByDate, workout.scheduledDate, {
          id: persistedWorkoutId,
          name: workout.name,
          notes: workout.notes,
        });
      } catch (error) {
        for (const provider of validProviders) {
          items.push({
            clientWorkoutKey: workout.clientWorkoutKey,
            workoutId: workout.workoutId ?? null,
            provider,
            scheduledDate: workout.scheduledDate,
            status: 'failed',
            deliveryId: null,
            externalId: null,
            compatibility:
              providerValidations.get(provider)?.compatibility ?? 'unknown',
            warnings: providerValidations.get(provider)?.warnings ?? [],
            error: this.mapError(provider, error, {
              workoutIndex,
              workoutId: workout.workoutId ?? null,
              scheduledDate: workout.scheduledDate,
            }),
          });
        }
        continue;
      }

      for (const provider of validProviders) {
        try {
          const outcome = await this.platforms.get(provider).syncWorkout({
            userId,
            workoutId: persistedWorkoutId,
            workoutIndex,
            input: workout,
            acceptDegraded: input.acceptDegraded,
          });
          items.push({
            clientWorkoutKey: workout.clientWorkoutKey,
            workoutId: persistedWorkoutId,
            provider,
            scheduledDate: workout.scheduledDate,
            status: outcome.status,
            deliveryId: outcome.deliveryId,
            externalId: outcome.externalId,
            compatibility: outcome.compatibility,
            warnings: outcome.warnings,
            error: null,
          });
        } catch (error) {
          const mappedError = this.mapError(provider, error, {
            workoutIndex,
            workoutId: persistedWorkoutId,
            scheduledDate: workout.scheduledDate,
          });
          items.push({
            clientWorkoutKey: workout.clientWorkoutKey,
            workoutId: persistedWorkoutId,
            provider,
            scheduledDate: workout.scheduledDate,
            status: 'failed',
            deliveryId: null,
            externalId: null,
            compatibility:
              providerValidations.get(provider)?.compatibility ?? 'unknown',
            warnings: providerValidations.get(provider)?.warnings ?? [],
            error: mappedError,
          });
        }
      }
    }

    return summarizePlanSyncItems(items);
  }

  /** Withdraw previously synced workouts from target platforms (and optionally delete uncompleted local workouts). */
  async withdrawWorkouts(
    userId: string,
    input: z.output<typeof withdrawWorkoutsInputSchema>,
  ): Promise<PlanSyncEnvelope> {
    const items: PlanSyncItemResult[] = [];
    for (const workoutId of input.workoutIds) {
      const workout = await this.planQuery.findWorkout({
        where: { id: workoutId, userId },
        select: { id: true, planId: true, scheduledDate: true, status: true },
      });
      const scheduledDate =
        workout?.scheduledDate?.toISOString().slice(0, 10) ?? null;
      const providers =
        input.providers ??
        (await this.discoverSyncedProvidersForWorkout(userId, workoutId));

      if (!providers.length) {
        items.push({
          clientWorkoutKey: null,
          workoutId,
          provider: 'garmin',
          scheduledDate,
          status: 'skipped',
          deliveryId: null,
          externalId: null,
          compatibility: 'unknown',
          warnings: [],
          error: null,
        });
        continue;
      }

      let allRemoteOk = true;
      for (const provider of providers) {
        try {
          const outcome = await this.platforms.get(provider).withdrawWorkout({
            userId,
            workoutId,
          });
          items.push({
            clientWorkoutKey: null,
            workoutId,
            provider,
            scheduledDate,
            status: outcome.status,
            deliveryId: outcome.deliveryId,
            externalId: null,
            compatibility: 'unknown',
            warnings: [],
            error: null,
          });
        } catch (error) {
          if (isRemoteAlreadyAbsentError(error)) {
            items.push({
              clientWorkoutKey: null,
              workoutId,
              provider,
              scheduledDate,
              status: 'deleted',
              alreadyAbsent: true,
              deliveryId: null,
              externalId: null,
              compatibility: 'unknown',
              warnings: [],
              error: null,
            });
            continue;
          }
          allRemoteOk = false;
          items.push({
            clientWorkoutKey: null,
            workoutId,
            provider,
            scheduledDate,
            status: 'failed',
            deliveryId: null,
            externalId: null,
            compatibility: 'unknown',
            warnings: [],
            error: this.mapError(provider, error, {
              workoutId,
              scheduledDate,
            }),
          });
        }
      }

      if (
        input.deleteLocal &&
        allRemoteOk &&
        workout &&
        workout.planId == null &&
        workout.status === 'PLANNED'
      ) {
        await this.plans
          .deleteIndependentWorkout(userId, workout.id)
          .catch(() => undefined);
      }
    }

    return summarizePlanSyncItems(items);
  }

  /** Read latest synchronization / async delivery status for workouts or delivery IDs. */
  async getSyncStatus(
    userId: string,
    input: z.output<typeof getPlanSyncStatusInputSchema>,
  ): Promise<PlanSyncEnvelope> {
    const items: PlanSyncItemResult[] = [];
    const targetProviders = input.provider
      ? [input.provider]
      : [...PLAN_SYNC_PROVIDERS];

    for (const deliveryId of input.deliveryIds ?? []) {
      const provider: PlanSyncProviderId = input.provider ?? 'garmin';
      const adapter = this.platforms.get(provider);
      if (!adapter.getStatusByDelivery) {
        items.push({
          clientWorkoutKey: null,
          workoutId: null,
          provider,
          scheduledDate: null,
          status: 'failed',
          deliveryId,
          externalId: null,
          compatibility: 'unknown',
          warnings: [],
          error: buildAgentFixableError({
            code: 'DELIVERY_STATUS_UNSUPPORTED',
            providerCode: `${provider.toUpperCase()}_SYNC_IS_IMMEDIATE`,
            message: `${provider} syncs synchronously and does not issue async delivery IDs.`,
            field: 'deliveryIds',
            constraint: { asyncProviders: ['garmin'] },
            suggestedFix:
              'Query by workoutIds instead of deliveryIds for synchronous providers.',
          }),
        });
        continue;
      }
      try {
        const result = await adapter.getStatusByDelivery({
          userId,
          deliveryId,
        });
        if (result) items.push(result);
      } catch (error) {
        items.push({
          clientWorkoutKey: null,
          workoutId: null,
          provider,
          scheduledDate: null,
          status: 'failed',
          deliveryId,
          externalId: null,
          compatibility: 'unknown',
          warnings: [],
          error: this.mapError(provider, error),
        });
      }
    }

    for (const workoutId of input.workoutIds ?? []) {
      let foundForWorkout = false;
      for (const provider of targetProviders) {
        try {
          const result = await this.platforms
            .get(provider)
            .getStatusByWorkout({ userId, workoutId });
          if (result) {
            items.push(result);
            foundForWorkout = true;
          }
        } catch (error) {
          foundForWorkout = true;
          items.push({
            clientWorkoutKey: null,
            workoutId,
            provider,
            scheduledDate: null,
            status: 'failed',
            deliveryId: null,
            externalId: null,
            compatibility: 'unknown',
            warnings: [],
            error: this.mapError(provider, error, { workoutId }),
          });
        }
      }
      if (!foundForWorkout) {
        items.push({
          clientWorkoutKey: null,
          workoutId,
          provider: input.provider ?? 'garmin',
          scheduledDate: null,
          status: 'skipped',
          deliveryId: null,
          externalId: null,
          compatibility: 'unknown',
          warnings: [],
          error: null,
        });
      }
    }

    return summarizePlanSyncItems(items);
  }

  private async resolveTargetProviders(
    userId: string,
    requested?: PlanSyncProviderId[],
  ): Promise<PlanSyncProviderId[]> {
    if (requested?.length) return requested;
    return this.platforms.resolveEnabledProviders(userId);
  }

  private buildPreviewSnapshot(
    workout: PlanSyncWorkoutInput,
    workoutIndex: number,
  ):
    | { snapshot: PlanDeliverySnapshot }
    | { error: ReturnType<typeof mapWorkoutDslError> } {
    const kind: WorkoutStructureKind =
      workout.sportType === 'STRENGTH' ? 'STRENGTH' : 'ENDURANCE';
    try {
      const resolved = this.workoutDefinitions.resolve({
        kind,
        version: 1,
        source: 'TEXT',
        text: workout.workoutText,
      });
      const data = {
        id: workout.workoutId ?? `preview:${workout.clientWorkoutKey}`,
        revision: 1,
        status: 'PLANNED',
        name: workout.name,
        description: workout.notes ?? '',
        sportType: workout.sportType,
        sportDefinitionCode: workout.sportDefinitionCode ?? null,
        scheduledDate: workout.scheduledDate,
        structure: resolved.structure,
        text: resolved.text,
      };
      return {
        snapshot: {
          ...data,
          checksum: createHash('sha256')
            .update(JSON.stringify(data))
            .digest('hex'),
        },
      };
    } catch (error) {
      return { error: mapWorkoutDslError(error, workoutIndex) };
    }
  }

  private async loadExistingScheduledByDate(
    userId: string,
    dates: string[],
  ): Promise<Map<string, ScheduledWorkout[]>> {
    const uniqueDates = [...new Set(dates)].sort();
    if (!uniqueDates.length) return new Map();
    const from = new Date(`${uniqueDates[0]}T00:00:00.000Z`);
    const to = new Date(`${uniqueDates.at(-1)}T23:59:59.999Z`);
    const rows = (await this.planQuery.findWorkouts({
      where: {
        userId,
        scheduledDate: { gte: from, lte: to },
        status: { in: ['PLANNED', 'IN_PROGRESS'] },
        OR: [{ plan: null }, { plan: { status: { not: 'DRAFT' } } }],
      },
      select: {
        id: true,
        revision: true,
        planId: true,
        name: true,
        notes: true,
        plan: { select: { sourceType: true } },
        scheduledDate: true,
        status: true,
      },
      take: 200,
    })) as ExistingDayWorkout[];
    const byDate = new Map<string, ScheduledWorkout[]>();
    for (const row of rows) {
      const key = row.scheduledDate?.toISOString().slice(0, 10);
      if (!key) continue;
      byDate.set(key, [...(byDate.get(key) ?? []), row]);
    }
    return byDate;
  }

  private findDateConflict(
    rows: ScheduledWorkout[],
    targetWorkoutId?: string,
  ): ScheduledWorkout | undefined {
    return rows.find((row) => row.id !== targetWorkoutId);
  }

  private async persistWorkoutForSync(args: {
    userId: string;
    idempotencyKey: string;
    workout: PlanSyncWorkoutInput;
    conflicting?: ScheduledWorkout;
  }): Promise<string> {
    const { userId, idempotencyKey, workout, conflicting } = args;
    const kind: WorkoutStructureKind =
      workout.sportType === 'STRENGTH' ? 'STRENGTH' : 'ENDURANCE';
    const dto = {
      scheduledDate: workout.scheduledDate,
      sportType: workout.sportType as
        | 'RUN'
        | 'CYCLING'
        | 'SWIM'
        | 'STRENGTH'
        | 'UNKNOWN',
      ...(workout.sportDefinitionCode
        ? { sportDefinitionCode: workout.sportDefinitionCode }
        : {}),
      name: workout.name,
      notes: workout.notes ?? null,
      text: workout.workoutText,
      ...(workout.options?.poolLength != null
        ? { poolLength: workout.options.poolLength }
        : {}),
      ...(workout.options?.poolLengthUnit
        ? { poolLengthUnit: workout.options.poolLengthUnit }
        : {}),
      definition: {
        kind,
        version: 1 as const,
        source: 'TEXT' as const,
        text: workout.workoutText,
      },
    };

    const existingId = workout.workoutId ?? conflicting?.id;
    if (existingId) {
      const existing = await this.planQuery.findWorkout({
        where: { id: existingId, userId },
        select: {
          id: true,
          planId: true,
          revision: true,
          plan: { select: { startDate: true } },
          notes: true,
        },
      });
      if (existing) {
        // Strictly preserve handwritten athlete notes unless caller explicitly passed notes.
        const resolvedNotes =
          workout.notes !== undefined
            ? workout.notes
            : (existing.notes ?? null);
        if (existing.planId && typeof this.plans.updateWorkout === 'function') {
          await this.plans.updateWorkout(userId, existing.planId, existing.id, {
            ...planPosition(existing.plan?.startDate, workout.scheduledDate),
            name: dto.name,
            notes: resolvedNotes,
            text: dto.text,
            sportType: dto.sportType,
            ...(dto.sportDefinitionCode
              ? { sportDefinitionCode: dto.sportDefinitionCode }
              : {}),
            ...(dto.poolLength != null ? { poolLength: dto.poolLength } : {}),
            ...(dto.poolLengthUnit
              ? { poolLengthUnit: dto.poolLengthUnit }
              : {}),
            definition: dto.definition,
            expectedRevision: existing.revision,
          });
          return existing.id;
        }
        if (existing.planId == null) {
          const updated = await this.plans.updateIndependentWorkout(
            userId,
            existing.id,
            {
              ...dto,
              notes: resolvedNotes,
              expectedRevision: existing.revision,
            },
          );
          await this.attachToPrimaryPlanIfAvailable(userId, updated.workout.id);
          return updated.workout.id;
        }
      }
      throw new NotFoundException(
        'Workout not found. Reload the plan before choosing an update target.',
      );
    }

    const created = await this.plans.createIndependentWorkout(userId, {
      ...dto,
      idempotencyKey: deterministicUuid(
        `mcp-plan-sync:${userId}:${idempotencyKey}:${workout.clientWorkoutKey}`,
      ),
    });
    if (!created.workout?.id) {
      throw new Error('Could not persist scheduled workout');
    }
    if (!created.workout.planId) {
      await this.attachToPrimaryPlanIfAvailable(userId, created.workout.id);
    }
    return created.workout.id;
  }

  private async attachToPrimaryPlanIfAvailable(
    userId: string,
    workoutId: string,
  ): Promise<void> {
    if (
      typeof this.plans.getOrCreatePrimaryPlan !== 'function' ||
      typeof this.plans.attachWorkoutToPlan !== 'function'
    ) {
      return;
    }
    const primary = await this.plans.getOrCreatePrimaryPlan(userId);
    if (primary?.plan?.id) {
      await this.plans.attachWorkoutToPlan(userId, primary.plan.id, workoutId);
    }
  }

  private async discoverSyncedProvidersForWorkout(
    userId: string,
    workoutId: string,
  ): Promise<PlanSyncProviderId[]> {
    const mappings = await this.planQuery.findMappings({
      where: {
        userId,
        planWorkoutId: workoutId,
        remoteDeletedAt: null,
      },
      select: { provider: true },
    });
    const set = new Set<PlanSyncProviderId>();
    for (const row of mappings) {
      const provider = String(row.provider) as PlanSyncProviderId;
      if ((PLAN_SYNC_PROVIDERS as readonly string[]).includes(provider)) {
        set.add(provider);
      }
    }
    // COROS tracks exports in connection metadata rather than PlanWorkoutExternalMapping.
    const corosStatus = await this.platforms
      .get('coros')
      .getStatusByWorkout({ userId, workoutId })
      .catch(() => null);
    if (corosStatus) set.add('coros');
    return [...set];
  }
}
