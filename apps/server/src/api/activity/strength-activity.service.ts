import { strengthActivitySessionHashId } from '../../../../../packages/shared/strength-activity';
import { createHash } from 'node:crypto';
import {
  Injectable,
  Logger,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ActivityProcessingStatus,
  ActivityStatus,
  ActivityTitleSource,
  Prisma,
  SportType,
} from '@prisma/client';
import {
  isBackendAutoFallbackActivityTitle,
  normalizeActivityTitle,
} from '@shared/activity-title';
import { acquireHashtextAdvisoryXactLock } from '@/prisma/hashtext-advisory-lock';
import { lockFitnessUser } from '@/prisma/fitness-write-lock';
import { PrismaService } from '@/prisma/prisma.service';
import { BusinessException } from '@/filters/business-exception/business.exception';
import { BUSINESS_ERROR_CODE } from '@/filters/business-exception/business-exception.error.codes';
import { WorkoutPersistenceService } from '@/api/plan/workout-persistence.service';
import { PlanQueryService } from '@/api/plan/application/plan-query.service';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  PLAN_WORKOUTS_CHANGED_EVENT,
  PlanWorkoutsChangedEvent,
} from '@/api/plan/events/plan.events';
import { PlanLinkMatcherService } from '@/api/plan/plan-link-matcher.service';
import { summarizeStrengthWorkout } from '@/api/workout/strength/strength-dsl';
import { generateRandomDights } from '@/utils';
import { createActivityInputReplayJob } from '@/analyze/activity-recompute-job.writer';
import {
  StrengthDualRecordFusionService,
  type StrengthFusionUnmergeResult,
} from '@/importing/strength-dual-record-fusion.service';
import type { StrengthLoadV1 } from '../../../../../packages/shared/strength-workout-ir';
import {
  strengthLoadFromColumns,
  strengthLoadToColumns,
} from '@/api/workout/strength/strength-load-columns';
import type { StrengthWorkoutIrV1 } from '../../../../../packages/shared/strength-workout-ir';
import type {
  ActivityStrengthActualSummary,
  ActivityStrengthExerciseV1,
  ActivityStrengthResponse,
  StrengthActualSetSource,
} from '../../../../../packages/shared/strength-activity';

function publicStrengthSetSource(source: string): StrengthActualSetSource {
  return source === 'APP' || source === 'FIT' || source === 'MANUAL'
    ? source
    : 'EXTERNAL';
}

function resolveStrengthActivityTitle(
  explicitName?: string | null,
  linkedWorkoutName?: string | null,
): {
  activityName: string;
  titleSource: ActivityTitleSource;
  originalTitle: null;
} {
  const userTitle = normalizeActivityTitle(explicitName);
  if (userTitle) {
    return {
      activityName: userTitle,
      titleSource: ActivityTitleSource.USER_CUSTOM,
      originalTitle: null,
    };
  }
  const workoutTitle = normalizeActivityTitle(linkedWorkoutName);
  if (workoutTitle) {
    return {
      activityName: workoutTitle,
      titleSource: isBackendAutoFallbackActivityTitle(workoutTitle)
        ? ActivityTitleSource.AUTO
        : ActivityTitleSource.USER_CUSTOM,
      originalTitle: null,
    };
  }
  return {
    activityName: 'Strength Training',
    titleSource: ActivityTitleSource.AUTO,
    originalTitle: null,
  };
}
import type {
  AddActivityStrengthExerciseDto,
  CompleteActivityStrengthSetDto,
  FinishStrengthActivityDto,
  LogStrengthActivityDto,
  ReplaceActivityStrengthDto,
  StartStrengthActivityDto,
  StrengthActualLoadDto,
} from './dto/strength-activity.dto';

/**
 * 力量训练会话：开始、记组、改动作、结束。
 *
 * 不走 FIT/GPX 导入。数据写在 Activity + ActivityStrengthExercise + ActivityStrengthSet。
 * 可从进行中的力量课次开练（复制预定组），也可自由开练。
 * 未结束（PADDING）才能改；结束后标 READY，若挂了计划则课次标 DONE。
 */
@Injectable()
export class StrengthActivityService {
  private readonly logger = new Logger(StrengthActivityService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly workoutPersistence: WorkoutPersistenceService,
    private readonly planQuery: PlanQueryService,
    private readonly planLinkMatcher: PlanLinkMatcherService,
    private readonly strengthFusion: StrengthDualRecordFusionService,
    private readonly events: EventEmitter2,
  ) {}

  /**
   * Atomically log a completed strength activity (retrospective web entry).
   * Optionally links and completes a planned or independent STRENGTH workout.
   */
  async log(userId: string, input: LogStrengthActivityDto) {
    const startedAt = this.parseSessionDate(input.startedAt);
    if (!startedAt) {
      throw new UnprocessableEntityException('Invalid startedAt timestamp');
    }
    const durationSeconds = Math.round(Number(input.durationSeconds));
    if (
      !Number.isFinite(durationSeconds) ||
      durationSeconds <= 0 ||
      durationSeconds > 86_400
    ) {
      throw new UnprocessableEntityException('Invalid durationSeconds');
    }
    const exercisesInput = input.exercises ?? [];
    this.validateExercises(exercisesInput);

    const planId = input.planId?.trim() || null;
    const workoutId = input.workoutId?.trim() || null;
    if (planId && !workoutId) {
      throw new UnprocessableEntityException(
        'workoutId is required when planId is provided',
      );
    }

    // A stable, owner-scoped Activity identity makes retrying an offline upload safe.
    const uploadHashId = input.clientSessionId
      ? await strengthActivitySessionHashId(
          userId,
          input.clientSessionId,
          (value) => createHash('sha256').update(value).digest('hex'),
        )
      : null;
    const finishedAt = input.finishedAt
      ? this.parseSessionDate(input.finishedAt)
      : new Date(startedAt.getTime() + durationSeconds * 1000);
    if (!finishedAt || finishedAt.getTime() < startedAt.getTime()) {
      throw new UnprocessableEntityException('Invalid finishedAt timestamp');
    }
    const elapsedSeconds = Math.max(
      durationSeconds,
      Math.round((finishedAt.getTime() - startedAt.getTime()) / 1000),
    );
    const result = await this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      if (uploadHashId) {
        const existing = await tx.activity.findFirst({
          where: { hashId: uploadHashId, userId },
          select: {
            id: true,
            hashId: true,
            timerTime: true,
            endTime: true,
            planWorkoutLinks: {
              where: { role: 'PRIMARY', unlinkedAt: null },
              select: { planWorkoutId: true },
              take: 1,
            },
          },
        });
        if (existing)
          return {
            activityId: existing.id,
            activityHashId: existing.hashId,
            workoutId: existing.planWorkoutLinks[0]?.planWorkoutId ?? null,
            durationSeconds: existing.timerTime ?? durationSeconds,
            finishedAt: (existing.endTime ?? finishedAt).toISOString(),
          };
      }

      let linkedWorkout: {
        id: string;
        planId: string | null;
        name: string | null;
        notes: string | null;
        revision: number;
        status: string;
      } | null = null;
      let plannedStructure: StrengthWorkoutIrV1 | undefined;

      if (workoutId) {
        const workout = await this.planQuery.findWorkout(
          {
            where: {
              id: workoutId,
              userId,
              ...(planId ? { planId } : {}),
            },
            include: {
              plan: { select: { id: true, status: true } },
              strengthExercises: {
                orderBy: { orderIndex: 'asc' },
                include: { setGroups: { orderBy: { orderIndex: 'asc' } } },
              },
            },
          },
          tx,
        );
        if (!workout || workout.structureKind !== 'STRENGTH') {
          this.throwWorkoutNotFound();
        }
        if (workout.plan && workout.plan.status !== 'ACTIVE') {
          throw new UnprocessableEntityException(
            'Only a workout in an active plan can be logged',
          );
        }
        const existingLink = await this.planQuery.findLink(
          {
            where: {
              planWorkoutId: workout.id,
              role: 'PRIMARY',
              unlinkedAt: null,
            },
            select: { id: true },
          },
          tx,
        );
        if (existingLink) {
          throw new UnprocessableEntityException(
            'This strength workout is already linked to an activity',
          );
        }
        linkedWorkout = {
          id: workout.id,
          planId: workout.planId ?? null,
          name: workout.name ?? null,
          notes: workout.notes ?? null,
          revision: workout.revision,
          status: workout.status,
        };
        plannedStructure = this.workoutPersistence.buildStrengthStructure(
          workout.strengthExercises,
          {
            durationSeconds: workout.plannedDurationSeconds,
            plannedSessionRpe: workout.plannedSessionRpe,
          },
        );
      }

      // Local sessions already retain exact imported group IDs. Added exercises
      // must never acquire a prescription merely by occupying the same index.
      const normalizedExercises = input.clientSessionId
        ? exercisesInput
        : this.attachPlannedSetGroupIds(exercisesInput, plannedStructure);
      await this.assertPlannedSetGroupsOwned(
        userId,
        normalizedExercises.flatMap((exercise) =>
          exercise.sets
            .map((set) => set.plannedSetGroupId)
            .filter((id): id is string => Boolean(id)),
        ),
        tx,
      );

      const resolvedTitle = resolveStrengthActivityTitle(
        input.activityName,
        linkedWorkout?.name,
      );
      const activity = await tx.activity.create({
        data: {
          hashId: uploadHashId ?? generateRandomDights(),
          userId,
          ...resolvedTitle,
          description:
            input.description?.trim() || linkedWorkout?.notes?.trim() || null,
          sportType: SportType.STRENGTH,
          sportDefinitionCode: 'STRENGTH_TRAINING',
          timestamp: startedAt,
          startTime: startedAt,
          endTime: finishedAt,
          timerTime: durationSeconds,
          elapsedTime: elapsedSeconds,
          timezone: input.timezone?.trim() || null,
          ...(input.sessionRpe != null ? { sessionRpe: input.sessionRpe } : {}),
          status: ActivityStatus.FINISHED,
          processingStatus: ActivityProcessingStatus.ANALYZING,
          processingUpdatedAt: finishedAt,
          readyAt: null,
        },
      });

      for (const [orderIndex, exercise] of normalizedExercises.entries()) {
        const createdExercise = await tx.activityStrengthExercise.create({
          data: {
            activityId: activity.id,
            orderIndex,
            exerciseCode: exercise.exerciseCode?.trim() || null,
            name: exercise.name.trim(),
            equipmentCode: exercise.equipmentCode?.trim() || null,
            supersetKey: exercise.supersetKey?.trim() || null,
            notes: exercise.notes?.trim() || null,
          },
        });
        const setRows: Prisma.ActivityStrengthSetCreateManyInput[] =
          exercise.sets.map((set, setPos) => ({
            exerciseId: createdExercise.id,
            plannedSetGroupId: set.plannedSetGroupId ?? null,
            setIndex: Number.isInteger(set.setIndex) ? set.setIndex : setPos,
            sourceSequenceIndex: set.sourceSequenceIndex ?? null,
            setType: set.setType,
            completedReps: set.completedReps ?? null,
            completedDurationSeconds: set.completedDurationSeconds ?? null,
            startedAt: this.parseSessionDate(set.startedAt),
            restAfterSeconds: set.restAfterSeconds ?? null,
            ...strengthLoadToColumns(set.load as StrengthLoadV1),
            actualRpe: set.actualRpe ?? null,
            actualRir: set.actualRir ?? null,
            completedAt:
              this.parseCompletedAt(set.completedAt) ??
              (set.completedReps != null || set.completedDurationSeconds != null
                ? finishedAt
                : null),
            source: set.source ?? 'MANUAL',
          }));
        if (setRows.length > 0) {
          if (typeof tx.activityStrengthSet.createMany === 'function') {
            await tx.activityStrengthSet.createMany({ data: setRows });
          } else {
            for (const data of setRows) {
              await tx.activityStrengthSet.create({ data });
            }
          }
        }
      }

      if (linkedWorkout) {
        await this.planQuery.createLink(
          {
            data: {
              planId: linkedWorkout.planId,
              planWorkoutId: linkedWorkout.id,
              activityId: activity.id,
              source: 'MANUAL',
              role: 'PRIMARY',
              autoMarkedWorkoutDone: true,
            },
          },
          tx,
        );
        await this.planQuery.updateWorkout(
          {
            where: {
              id: linkedWorkout.id,
              revision: linkedWorkout.revision,
            },
            data: {
              status: 'DONE',
              completedAt: finishedAt,
              skippedAt: null,
              revision: { increment: 1 },
            },
          },
          tx,
        );
      }

      await createActivityInputReplayJob(tx, {
        userId,
        effectiveFrom: startedAt,
        includeActivityIds: [activity.id],
        triggerSource: 'strength_activity_logged',
        affectedPipelines: ['TRAINING_LOAD', 'PMC'],
      });

      return {
        activityId: activity.id,
        activityHashId: activity.hashId,
        workoutId: linkedWorkout?.id ?? null,
        durationSeconds,
        finishedAt: finishedAt.toISOString(),
      };
    });

    if (result.workoutId) {
      await this.events
        ?.emitAsync(
          PLAN_WORKOUTS_CHANGED_EVENT,
          new PlanWorkoutsChangedEvent(userId, 'manual_strength_log', [
            result.workoutId,
          ]),
        )
        .catch((error) => {
          this.logger.warn(
            `Failed to emit plan.workoutsChanged after manual strength log workoutId=${result.workoutId}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        });
    } else {
      await this.planLinkMatcher
        .tryAutoLinkForActivity(result.activityId)
        .catch((error) => {
          this.logger.warn(
            `Auto-link after manual strength log failed activityId=${result.activityId}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        });
    }

    return result;
  }

  /**
   * 开始力量会话。planId 与 workoutId 必须成对出现：都有走计划练，都没有走自由练。
   */
  async start(userId: string, input: StartStrengthActivityDto) {
    const planId = input.planId?.trim();
    const workoutId = input.workoutId?.trim();
    if (Boolean(planId) !== Boolean(workoutId)) {
      throw new UnprocessableEntityException(
        'planId and workoutId must be provided together',
      );
    }
    if (!planId || !workoutId) {
      return this.startFree(userId, input);
    }
    return this.startPlanned(userId, { ...input, planId, workoutId });
  }

  /**
   * 从 ACTIVE 计划里的 STRENGTH 课次开练。
   * 已有未解除的 PRIMARY 链接则直接返回，不重复建活动。
   * 新建时复制预定动作/组，课次标 IN_PROGRESS。
   */
  async startPlanned(
    userId: string,
    input: StartStrengthActivityDto & { planId: string; workoutId: string },
  ) {
    return this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      const workout = await this.planQuery.findWorkout(
        {
          where: {
            id: input.workoutId,
            planId: input.planId,
            userId,
          },
          include: {
            plan: { select: { id: true, status: true } },
            strengthExercises: {
              orderBy: { orderIndex: 'asc' },
              include: { setGroups: { orderBy: { orderIndex: 'asc' } } },
            },
          },
        },
        tx,
      );
      if (!workout || workout.structureKind !== 'STRENGTH') {
        this.throwWorkoutNotFound();
      }
      if (workout.plan?.status !== 'ACTIVE') {
        throw new UnprocessableEntityException(
          'Only a workout in an active plan can be started',
        );
      }
      if (workout.status !== 'PLANNED' && workout.status !== 'IN_PROGRESS') {
        throw new UnprocessableEntityException(
          'This strength workout cannot be started',
        );
      }

      const existingLink = await this.planQuery.findLink(
        {
          where: {
            planWorkoutId: workout.id,
            role: 'PRIMARY',
            unlinkedAt: null,
          },
          include: { activity: { select: { id: true, hashId: true } } },
        },
        tx,
      );
      if (existingLink?.activity) {
        return {
          activityId: existingLink.activity.id,
          activityHashId: existingLink.activity.hashId,
          workoutId: workout.id,
          created: false,
        };
      }

      const startedAt = this.parseSessionDate(input.startedAt) ?? new Date();
      const resolvedTitle = resolveStrengthActivityTitle(null, workout.name);
      const activity = await (async () => {
        const created = await tx.activity.create({
          data: {
            hashId: generateRandomDights(),
            userId,
            ...resolvedTitle,
            description: workout.notes?.trim() || null,
            sportType: SportType.STRENGTH,
            sportDefinitionCode: 'STRENGTH_TRAINING',
            timestamp: startedAt,
            startTime: startedAt,
            timezone: input.timezone?.trim() || null,
            status: ActivityStatus.PADDING,
            processingStatus: ActivityProcessingStatus.MATERIALIZED,
            processingUpdatedAt: startedAt,
          },
        });

        await this.planQuery.createLink(
          {
            data: {
              planId: input.planId,
              planWorkoutId: workout.id,
              activityId: created.id,
              source: 'AUTO',
              role: 'PRIMARY',
            },
          },
          tx,
        );
        await this.planQuery.updateWorkout(
          {
            where: {
              id: workout.id,
              revision: workout.revision,
              status: workout.status,
            },
            data: { status: 'IN_PROGRESS', completedAt: null, skippedAt: null },
          },
          tx,
        );

        for (const [
          exerciseIndex,
          exercise,
        ] of workout.strengthExercises.entries()) {
          const actualExercise = await tx.activityStrengthExercise.create({
            data: {
              activityId: created.id,
              orderIndex: exerciseIndex,
              exerciseCode: exercise.exerciseCode ?? null,
              name: exercise.name,
              equipmentCode: exercise.equipmentCode ?? null,
              supersetKey: exercise.supersetKey?.trim() || null,
              notes: exercise.notes ?? null,
            },
          });
          let setIndex = 0;
          const setRows: Prisma.ActivityStrengthSetCreateManyInput[] = [];
          for (const group of exercise.setGroups) {
            for (let index = 0; index < Number(group.setCount); index += 1) {
              setRows.push({
                exerciseId: actualExercise.id,
                plannedSetGroupId: group.id,
                setIndex,
                setType: group.setType,
                ...strengthLoadToColumns(
                  strengthLoadFromColumns(group, 'ABSOLUTE'),
                ),
                source: 'APP',
              });
              setIndex += 1;
            }
          }
          if (setRows.length > 0) {
            if (typeof tx.activityStrengthSet.createMany === 'function') {
              await tx.activityStrengthSet.createMany({ data: setRows });
            } else {
              for (const data of setRows) {
                await tx.activityStrengthSet.create({ data });
              }
            }
          }
        }
        return created;
      })();

      return {
        activityId: activity.id,
        activityHashId: activity.hashId,
        workoutId: workout.id,
        created: true,
      };
    });
  }

  /**
   * 自由力量练：建空的 STRENGTH_TRAINING 活动，动作之后再加。
   */
  private async startFree(userId: string, input: StartStrengthActivityDto) {
    const startedAt = this.parseSessionDate(input.startedAt) ?? new Date();
    const resolvedTitle = resolveStrengthActivityTitle(null, null);
    const activity = await this.prisma.activity.create({
      data: {
        hashId: generateRandomDights(),
        userId,
        ...resolvedTitle,
        sportType: SportType.STRENGTH,
        sportDefinitionCode: 'STRENGTH_TRAINING',
        timestamp: startedAt,
        startTime: startedAt,
        timezone: input.timezone?.trim() || null,
        status: ActivityStatus.PADDING,
        processingStatus: ActivityProcessingStatus.MATERIALIZED,
        processingUpdatedAt: startedAt,
      },
    });
    return {
      activityId: activity.id,
      activityHashId: activity.hashId,
      workoutId: null,
      created: true,
    };
  }

  /**
   * 结束会话：活动标 FINISHED + ANALYZING，并原子创建顺序重放任务。
   * 若挂了计划课次，课次标 DONE；只有 Replay 提交完整负荷快照后才标 READY。
   */
  async finish(
    activityHashId: string,
    userId: string,
    input: FinishStrengthActivityDto,
  ) {
    const activity = await this.prisma.activity.findFirst({
      where: { hashId: activityHashId, userId, state: 1 },
      include: {
        planWorkoutLinks: {
          where: { role: 'PRIMARY', unlinkedAt: null },
          include: { planWorkout: true },
        },
      },
    });
    const link = activity?.planWorkoutLinks?.[0];
    const strengthActivity =
      activity?.sportDefinitionCode === 'STRENGTH_TRAINING' ||
      link?.planWorkout?.structureKind === 'STRENGTH';
    if (!activity || !strengthActivity) {
      this.throwNotFound();
    }

    const finishedAt = new Date();
    const inferredDuration = activity.startTime
      ? Math.max(
          0,
          Math.round(
            (finishedAt.getTime() - new Date(activity.startTime).getTime()) /
              1000,
          ),
        )
      : 0;
    const durationSeconds = input.durationSeconds ?? inferredDuration;
    await this.prisma.$transaction(async (tx) => {
      await tx.activity.update({
        where: { id: activity.id },
        data: {
          endTime: finishedAt,
          timerTime: durationSeconds,
          elapsedTime: durationSeconds,
          ...(input.sessionRpe != null ? { sessionRpe: input.sessionRpe } : {}),
          status: ActivityStatus.FINISHED,
          processingStatus: ActivityProcessingStatus.ANALYZING,
          processingUpdatedAt: finishedAt,
          readyAt: null,
        },
      });
      if (link) {
        await this.planQuery.updateWorkout(
          {
            where: { id: link.planWorkoutId },
            data: { status: 'DONE', completedAt: finishedAt, skippedAt: null },
          },
          tx,
        );
        await this.planQuery.updateLink(
          {
            where: { id: link.id },
            data: { autoMarkedWorkoutDone: true },
          },
          tx,
        );
      }
      await createActivityInputReplayJob(tx, {
        userId,
        effectiveFrom: activity.startTime,
        includeActivityIds: [activity.id],
        triggerSource: 'strength_activity_finished',
        affectedPipelines: ['TRAINING_LOAD', 'PMC'],
      });
    });

    if (link?.planWorkoutId) {
      await this.events
        ?.emitAsync(
          PLAN_WORKOUTS_CHANGED_EVENT,
          new PlanWorkoutsChangedEvent(userId, 'manual_strength_log', [
            link.planWorkoutId,
          ]),
        )
        .catch((error) => {
          this.logger.warn(
            `Failed to emit plan.workoutsChanged after strength session finish workoutId=${link.planWorkoutId}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        });
    }

    return {
      activityId: activity.id,
      activityHashId: activity.hashId,
      workoutId: link?.planWorkoutId ?? null,
      durationSeconds,
      finishedAt: finishedAt.toISOString(),
    };
  }

  /**
   * 读取实际完成情况；有计划链接时附带预定结构。
   */
  async get(
    activityHashId: string,
    userId: string,
  ): Promise<ActivityStrengthResponse> {
    return this.readStrength(activityHashId, userId);
  }

  private async readStrength(
    activityHashId: string,
    userId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<ActivityStrengthResponse> {
    const activity = await this.loadOwnedActivity(activityHashId, userId, tx);
    const exercises = this.hydrateExercises(activity.strengthExercises);
    const planned = await this.loadPlanned(activity.id, tx);
    const detailsUnknown =
      exercises.length === 0 &&
      activity.activitySources?.some((source) => {
        const metadata = source.metadata as {
          dataAvailability?: { kind?: string; strengthSets?: string };
        } | null;
        return (
          metadata?.dataAvailability?.kind === 'SUMMARY_ONLY' ||
          metadata?.dataAvailability?.strengthSets === 'UNKNOWN'
        );
      });
    return {
      activityId: activity.id,
      activityHashId: activity.hashId,
      exercises,
      summary: this.summarize(exercises),
      detailsAvailability: detailsUnknown ? 'UNKNOWN' : 'RECORDED',
      planned,
    };
  }

  /**
   * 覆盖写入整份力量记录。未结束的会话才能改（App 编辑）。
   */
  async replace(
    activityHashId: string,
    userId: string,
    input: ReplaceActivityStrengthDto,
  ): Promise<ActivityStrengthResponse> {
    return this.replaceInternal(activityHashId, userId, input, false);
  }

  /**
   * Replace the strength record for an imported activity, including finished activities.
   * A caller-owned transaction can also publish the source and replay job. The
   * checks, review invalidation and returned record use that same transaction.
   */
  async replaceImported(
    activityHashId: string,
    userId: string,
    input: ReplaceActivityStrengthDto,
    tx?: Prisma.TransactionClient,
  ): Promise<ActivityStrengthResponse> {
    const replaced = await this.replaceInternal(
      activityHashId,
      userId,
      input,
      true,
      tx,
    );
    if (this.strengthFusion) {
      const fusion = await this.strengthFusion.tryFuseForStrengthActivity({
        userId,
        activityId: replaced.activityId,
        tx,
      });
      if (fusion.fused) {
        return this.readStrength(fusion.survivorActivityHashId, userId, tx);
      }
    }
    return replaced;
  }

  /**
   * Unmerge an active dual-record strength fusion and re-evaluate plan links
   * for both the watch survivor and the restored standalone Gym App activity.
   */
  async unmergeStrengthFusion(
    activityHashId: string,
    userId: string,
  ): Promise<StrengthFusionUnmergeResult> {
    if (!this.strengthFusion) {
      throw new UnprocessableEntityException(
        'Strength dual-record fusion service is unavailable',
      );
    }
    const result = await this.strengthFusion.unmerge({
      userId,
      activityHashId,
    });
    for (const targetActivityId of [
      result.survivorActivityId,
      result.restoredActivityId,
    ]) {
      await this.planLinkMatcher
        .tryAutoLinkForActivity(targetActivityId)
        .catch((error) => {
          this.logger.warn(
            `Auto-link after strength fusion unmerge failed activityId=${targetActivityId}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        });
    }
    return result;
  }

  /** Restore planned set associations after an imported activity is auto-matched. */
  async attachImportedPlanSetGroups(activityHashId: string, userId: string) {
    await this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      await lockFitnessUser(tx, userId);
      const activity = await this.loadOwnedActivity(activityHashId, userId, tx);
      const planned = await this.loadPlanned(activity.id, tx);
      if (!planned) return;

      const assigned = this.attachPlannedSetGroupIds(
        activity.strengthExercises,
        planned.structure,
      );
      const changes = assigned.flatMap((exercise, index) =>
        exercise.sets.flatMap((set, setIndex) =>
          set.plannedSetGroupId &&
          !activity.strengthExercises[index].sets[setIndex].plannedSetGroupId
            ? [{ id: set.id, plannedSetGroupId: set.plannedSetGroupId }]
            : [],
        ),
      );
      await this.assertPlannedSetGroupsOwned(
        userId,
        changes.map((set) => set.plannedSetGroupId),
        tx,
      );
      for (const change of changes) {
        await tx.activityStrengthSet.updateMany({
          where: { id: change.id, plannedSetGroupId: null },
          data: { plannedSetGroupId: change.plannedSetGroupId },
        });
      }
      if (changes.length)
        await tx.activityAiReview.deleteMany({
          where: { activityId: activity.id, userId },
        });
    });
  }

  /**
   * 删除后整表重建动作和组。allowCompleted 为 true 时跳过「未结束才能改」。
   */
  private async replaceInternal(
    activityHashId: string,
    userId: string,
    input: ReplaceActivityStrengthDto,
    allowCompleted: boolean,
    transaction?: Prisma.TransactionClient,
  ): Promise<ActivityStrengthResponse> {
    const activity = await this.loadOwnedActivity(
      activityHashId,
      userId,
      transaction,
    );
    if (!allowCompleted) this.assertEditable(activity);
    const planned = await this.loadPlanned(activity.id, transaction);
    const exercises = this.attachPlannedSetGroupIds(
      input.exercises ?? [],
      planned?.structure,
    );
    this.validateExercises(exercises);
    await this.assertPlannedSetGroupsOwned(
      userId,
      exercises.flatMap((exercise) =>
        exercise.sets
          .map((set) => set.plannedSetGroupId)
          .filter((id): id is string => Boolean(id)),
      ),
      transaction,
    );

    const replacements = exercises.map((exercise, orderIndex) => ({
      data: {
        activityId: activity.id,
        orderIndex,
        exerciseCode: exercise.exerciseCode?.trim() || null,
        name: exercise.name.trim(),
        equipmentCode: exercise.equipmentCode?.trim() || null,
        supersetKey: exercise.supersetKey?.trim() || null,
        notes: exercise.notes?.trim() || null,
      },
      sets: exercise.sets.map((set) => ({
        plannedSetGroupId: set.plannedSetGroupId ?? null,
        setIndex: set.setIndex,
        sourceSequenceIndex: set.sourceSequenceIndex ?? null,
        setType: set.setType,
        completedReps: set.completedReps ?? null,
        completedDurationSeconds: set.completedDurationSeconds ?? null,
        startedAt: this.parseSessionDate(set.startedAt),
        restAfterSeconds: set.restAfterSeconds ?? null,
        ...strengthLoadToColumns(set.load as StrengthLoadV1),
        actualRpe: set.actualRpe ?? null,
        actualRir: set.actualRir ?? null,
        completedAt: this.parseCompletedAt(set.completedAt),
        source: set.source ?? 'MANUAL',
      })),
    }));
    const write = async (tx: Prisma.TransactionClient) => {
      await tx.activityStrengthExercise.deleteMany({
        where: { activityId: activity.id },
      });
      for (const replacement of replacements) {
        const created = await tx.activityStrengthExercise.create({
          data: replacement.data,
        });
        if (replacement.sets.length > 0) {
          const setRows = replacement.sets.map((set) => ({
            ...set,
            exerciseId: created.id,
          }));
          if (typeof tx.activityStrengthSet.createMany === 'function') {
            await tx.activityStrengthSet.createMany({ data: setRows });
          } else {
            for (const data of setRows) {
              await tx.activityStrengthSet.create({ data });
            }
          }
        }
      }
      await tx.activityAiReview?.deleteMany({
        where: { activityId: activity.id, userId },
      });
    };
    if (transaction) await write(transaction);
    else await this.prisma.$transaction(write);
    return this.readStrength(activityHashId, userId, transaction);
  }

  /**
   * 记一组：次数、时长、负荷、RPE/RIR。RPE 与 RIR 不能同时有。
   * completed=false 会清掉完成时间。
   */
  async completeSet(
    activityHashId: string,
    setId: string,
    userId: string,
    input: CompleteActivityStrengthSetDto,
  ): Promise<ActivityStrengthResponse> {
    const row = await this.prisma.activityStrengthSet.findUnique({
      where: { id: setId },
      include: { exercise: { include: { activity: true } } },
    });
    if (
      !row ||
      row.exercise?.activity?.hashId !== activityHashId ||
      row.exercise?.activity?.userId !== userId
    ) {
      this.throwNotFound();
    }
    this.assertEditable(row.exercise.activity);
    if (input.actualRpe != null && input.actualRir != null) {
      throw new UnprocessableEntityException(
        'A set cannot have both actual RPE and actual RIR',
      );
    }
    if (input.load) this.validateLoad(input.load, 'load');

    await this.prisma.activityStrengthSet.update({
      where: { id: setId },
      data: {
        ...(input.completedReps !== undefined
          ? { completedReps: input.completedReps }
          : {}),
        ...(input.completedDurationSeconds !== undefined
          ? { completedDurationSeconds: input.completedDurationSeconds }
          : {}),
        ...(input.load
          ? strengthLoadToColumns(input.load as StrengthLoadV1)
          : {}),
        ...(input.actualRpe !== undefined
          ? { actualRpe: input.actualRpe, actualRir: null }
          : {}),
        ...(input.actualRir !== undefined
          ? { actualRir: input.actualRir, actualRpe: null }
          : {}),
        ...(input.source ? { source: input.source } : {}),
        completedAt: input.completed === false ? null : new Date(),
      } satisfies Prisma.ActivityStrengthSetUncheckedUpdateInput,
    });
    return this.get(activityHashId, userId);
  }

  /**
   * 在会话末尾追加一个动作及其组。
   */
  async addExercise(
    activityHashId: string,
    userId: string,
    input: AddActivityStrengthExerciseDto,
  ): Promise<ActivityStrengthResponse> {
    const activity = await this.loadOwnedActivity(activityHashId, userId);
    this.assertEditable(activity);
    this.validateExercises([input]);

    await this.prisma.$transaction(async (tx) => {
      const latest = await tx.activityStrengthExercise.findFirst({
        where: { activityId: activity.id },
        orderBy: { orderIndex: 'desc' },
        select: { orderIndex: true },
      });
      const created = await tx.activityStrengthExercise.create({
        data: {
          activityId: activity.id,
          orderIndex: Number(latest?.orderIndex ?? -1) + 1,
          exerciseCode: input.exerciseCode?.trim() || null,
          name: input.name.trim(),
          equipmentCode: input.equipmentCode?.trim() || null,
          supersetKey: input.supersetKey?.trim() || null,
          notes: input.notes?.trim() || null,
        },
      });
      const setRows: Prisma.ActivityStrengthSetCreateManyInput[] =
        input.sets.map((set) => ({
          exerciseId: created.id,
          plannedSetGroupId: null,
          setIndex: set.setIndex,
          sourceSequenceIndex: set.sourceSequenceIndex ?? null,
          setType: set.setType,
          completedReps: set.completedReps ?? null,
          completedDurationSeconds: set.completedDurationSeconds ?? null,
          startedAt: this.parseSessionDate(set.startedAt),
          restAfterSeconds: set.restAfterSeconds ?? null,
          ...strengthLoadToColumns(set.load as StrengthLoadV1),
          actualRpe: set.actualRpe ?? null,
          actualRir: set.actualRir ?? null,
          completedAt: this.parseCompletedAt(set.completedAt),
          source: set.source ?? 'APP',
        }));
      if (setRows.length > 0) {
        if (typeof tx.activityStrengthSet.createMany === 'function') {
          await tx.activityStrengthSet.createMany({ data: setRows });
        } else {
          for (const data of setRows) {
            await tx.activityStrengthSet.create({ data });
          }
        }
      }
      await tx.activityAiReview?.deleteMany({
        where: { activityId: activity.id, userId },
      });
    });
    return this.get(activityHashId, userId);
  }

  /**
   * 删除一个动作（级联删组）。
   */
  async removeExercise(
    activityHashId: string,
    exerciseId: string,
    userId: string,
  ): Promise<ActivityStrengthResponse> {
    const activity = await this.loadOwnedActivity(activityHashId, userId);
    this.assertEditable(activity);
    const exercise = activity.strengthExercises.find(
      (candidate: { id: string }) => candidate.id === exerciseId,
    );
    if (!exercise) this.throwNotFound();

    await this.prisma.activityStrengthExercise.delete({
      where: { id: exerciseId },
    });
    return this.get(activityHashId, userId);
  }

  /**
   * 加载当前用户的活动及力量动作/组。
   */
  private async loadOwnedActivity(
    activityHashId: string,
    userId: string,
    tx?: Prisma.TransactionClient,
  ) {
    const activity = await (tx ?? this.prisma).activity.findFirst({
      where: { hashId: activityHashId, userId, state: 1 },
      include: {
        strengthExercises: {
          orderBy: { orderIndex: 'asc' },
          include: { sets: { orderBy: { setIndex: 'asc' } } },
        },
        activitySources: {
          where: { isActive: true, isPrimary: true },
          select: { metadata: true },
          take: 1,
        },
      },
    });
    if (!activity) this.throwNotFound();
    return activity;
  }

  /**
   * 未结束（PADDING）才能改会话内容。
   */
  private assertEditable(activity: { status?: ActivityStatus | null }) {
    if (activity.status !== ActivityStatus.PADDING) {
      throw new UnprocessableEntityException(
        'A completed strength activity cannot be edited',
      );
    }
  }

  /**
   * 若活动挂了 STRENGTH 计划课次，返回预定结构与摘要。
   */
  private async loadPlanned(activityId: number, tx?: Prisma.TransactionClient) {
    const link = await this.planQuery.findLink(
      {
        where: {
          activityId,
          role: 'PRIMARY',
          unlinkedAt: null,
          planWorkout: { structureKind: 'STRENGTH' },
        },
        orderBy: { linkedAt: 'desc' },
        include: {
          planWorkout: {
            include: {
              strengthExercises: {
                orderBy: { orderIndex: 'asc' },
                include: { setGroups: { orderBy: { orderIndex: 'asc' } } },
              },
            },
          },
        },
      },
      tx,
    );
    if (!link?.planWorkout) return null;
    const structure = this.workoutPersistence.buildStrengthStructure(
      link.planWorkout.strengthExercises,
      {
        durationSeconds: link.planWorkout.plannedDurationSeconds,
        plannedSessionRpe: link.planWorkout.plannedSessionRpe,
      },
    );
    return {
      workoutId: link.planWorkout.id,
      structure,
      summary: summarizeStrengthWorkout(structure),
    };
  }

  /**
   * 把库里的动作/组行转成 API 结构。
   */
  private hydrateExercises(
    rows: Prisma.ActivityStrengthExerciseGetPayload<{
      include: { sets: true };
    }>[],
  ): ActivityStrengthExerciseV1[] {
    return (Array.isArray(rows) ? rows : []).map((exercise) => ({
      id: exercise.id,
      ...(exercise.exerciseCode
        ? { exerciseCode: String(exercise.exerciseCode) }
        : {}),
      name: String(exercise.name),
      ...(exercise.equipmentCode
        ? { equipmentCode: String(exercise.equipmentCode) }
        : {}),
      ...(exercise.supersetKey
        ? { supersetKey: String(exercise.supersetKey) }
        : {}),
      ...(exercise.notes ? { notes: String(exercise.notes) } : {}),
      sets: (exercise.sets ?? []).map((set) => ({
        id: set.id,
        ...(set.plannedSetGroupId
          ? { plannedSetGroupId: String(set.plannedSetGroupId) }
          : {}),
        setIndex: Number(set.setIndex),
        ...(set.sourceSequenceIndex != null
          ? { sourceSequenceIndex: Number(set.sourceSequenceIndex) }
          : {}),
        setType: set.setType,
        ...(set.completedReps != null
          ? { completedReps: Number(set.completedReps) }
          : {}),
        ...(set.completedDurationSeconds != null
          ? {
              completedDurationSeconds: Number(set.completedDurationSeconds),
            }
          : {}),
        startedAt:
          set.startedAt instanceof Date
            ? set.startedAt.toISOString()
            : (set.startedAt ?? null),
        ...(set.restAfterSeconds != null
          ? { restAfterSeconds: Number(set.restAfterSeconds) }
          : {}),
        load: strengthLoadFromColumns(set, 'ABSOLUTE'),
        ...(set.actualRpe != null ? { actualRpe: Number(set.actualRpe) } : {}),
        ...(set.actualRir != null ? { actualRir: Number(set.actualRir) } : {}),
        completedAt:
          set.completedAt instanceof Date
            ? set.completedAt.toISOString()
            : (set.completedAt ?? null),
        source: publicStrengthSetSource(set.source),
      })),
    }));
  }

  /**
   * 汇总完成组数、次数、计时秒和重量容量。
   */
  private summarize(
    exercises: ActivityStrengthExerciseV1[],
  ): ActivityStrengthActualSummary {
    let setCount = 0;
    let completedSetCount = 0;
    let workingSetCount = 0;
    let completedReps = 0;
    let timedSetSeconds = 0;
    let volumeLoadKg = 0;
    let volumeLoadLb = 0;
    for (const exercise of exercises) {
      for (const set of exercise.sets) {
        setCount += 1;
        if (!set.completedAt) continue;
        completedSetCount += 1;
        if (set.setType === 'WARMUP') continue;
        workingSetCount += 1;
        const reps = Math.max(0, Number(set.completedReps ?? 0));
        completedReps += reps;
        timedSetSeconds += Math.max(
          0,
          Number(set.completedDurationSeconds ?? 0),
        );
        if (
          set.load.kind === 'ABSOLUTE' ||
          set.load.kind === 'BODYWEIGHT_OFFSET'
        ) {
          const volume = Math.max(0, set.load.value) * reps;
          if (set.load.unit === 'KG') volumeLoadKg += volume;
          if (set.load.unit === 'LB') volumeLoadLb += volume;
        }
      }
    }
    return {
      kind: 'STRENGTH_ACTUAL',
      exerciseCount: exercises.length,
      setCount,
      completedSetCount,
      workingSetCount,
      completedReps,
      timedSetSeconds,
      volumeLoadKg: this.round2(volumeLoadKg),
      volumeLoadLb: this.round2(volumeLoadLb),
    };
  }

  /**
   * 校验动作名、组序号不重复、组数上限，以及负荷/RPE。
   */
  private validateExercises(
    exercises: ReplaceActivityStrengthDto['exercises'],
  ) {
    let totalSets = 0;
    for (const [exerciseIndex, exercise] of exercises.entries()) {
      if (!exercise.name?.trim()) {
        throw new UnprocessableEntityException(
          `exercises[${exerciseIndex}].name cannot be empty`,
        );
      }
      if (
        exercise.supersetKey != null &&
        exercise.supersetKey.trim().length > 64
      ) {
        throw new UnprocessableEntityException(
          `exercises[${exerciseIndex}].supersetKey cannot exceed 64 characters`,
        );
      }
      const indexes = new Set<number>();
      for (const [setIndex, set] of exercise.sets.entries()) {
        totalSets += 1;
        if (totalSets > 1000) {
          throw new UnprocessableEntityException('Too many strength sets');
        }
        if (indexes.has(set.setIndex)) {
          throw new UnprocessableEntityException(
            `Duplicate setIndex in exercise ${exerciseIndex}`,
          );
        }
        indexes.add(set.setIndex);
        if (set.actualRpe != null && set.actualRir != null) {
          throw new UnprocessableEntityException(
            `exercises[${exerciseIndex}].sets[${setIndex}] cannot contain both actualRpe and actualRir`,
          );
        }
        this.validateLoad(
          set.load,
          `exercises[${exerciseIndex}].sets[${setIndex}].load`,
        );
      }
    }
  }

  /**
   * 覆盖写入时，按动作编码/名称把实际组对上预定 setGroup。
   */
  private attachPlannedSetGroupIds<
    Exercise extends {
      name: string;
      exerciseCode?: string | null;
      sets: Array<{
        setIndex: number;
        setType: 'WORK' | 'WARMUP' | 'FAILURE' | 'DROP';
        plannedSetGroupId?: string | null;
      }>;
    },
  >(exercises: Exercise[], planned?: StrengthWorkoutIrV1): Exercise[] {
    if (!planned) return exercises;
    return exercises.map((exercise, exerciseIndex) => {
      const normalizedName = exercise.name.trim().toLowerCase();
      const plannedExercise =
        (exercise.exerciseCode
          ? planned.exercises.find(
              (candidate) => candidate.exerciseCode === exercise.exerciseCode,
            )
          : undefined) ??
        planned.exercises.find(
          (candidate) => candidate.name.trim().toLowerCase() === normalizedName,
        ) ??
        planned.exercises[exerciseIndex];
      if (!plannedExercise) return exercise;
      const expandedGroups = plannedExercise.setGroups.flatMap((group) =>
        Array.from({ length: group.setCount }, () => group),
      );
      const orderedSets = [...exercise.sets].sort(
        (left, right) => left.setIndex - right.setIndex,
      );
      const idBySetIndex = new Map<number, string>();
      let groupCursor = 0;
      orderedSets.forEach((set) => {
        const matchingOffset = expandedGroups
          .slice(groupCursor)
          .findIndex(
            (group) =>
              group.setType === set.setType ||
              (group.setType === 'WORK' && set.setType !== 'WARMUP'),
          );
        if (matchingOffset < 0) return;
        const groupIndex = groupCursor + matchingOffset;
        const group = expandedGroups[groupIndex];
        groupCursor = groupIndex + 1;
        if (!set.plannedSetGroupId && group?.id) {
          idBySetIndex.set(set.setIndex, group.id);
        }
      });
      return {
        ...exercise,
        sets: exercise.sets.map((set) => ({
          ...set,
          ...(set.plannedSetGroupId
            ? {}
            : idBySetIndex.has(set.setIndex)
              ? { plannedSetGroupId: idBySetIndex.get(set.setIndex) }
              : {}),
        })),
      };
    });
  }

  /**
   * 校验负荷：OPEN/BODYWEIGHT 无数值；%1RM、绝对重量、配重有各自约束。
   */
  private validateLoad(load: StrengthActualLoadDto, path: string) {
    if (!load || !load.kind) {
      throw new UnprocessableEntityException(`${path} is required`);
    }
    if (load.kind === 'OPEN' || load.kind === 'BODYWEIGHT') return;
    if (load.kind === 'PERCENT_1RM') {
      if (load.value == null || load.value <= 0 || load.value > 100) {
        throw new UnprocessableEntityException(`${path}.value is invalid`);
      }
      return;
    }
    if (load.value == null || load.value < 0 || !load.unit) {
      throw new UnprocessableEntityException(`${path} value/unit is invalid`);
    }
    if (load.kind === 'BODYWEIGHT_OFFSET' && !load.direction) {
      throw new UnprocessableEntityException(`${path}.direction is required`);
    }
  }

  private parseSessionDate(value?: string | null) {
    if (!value?.trim()) return null;
    const parsed = new Date(value);
    if (!Number.isFinite(parsed.getTime())) {
      throw new UnprocessableEntityException('startedAt is invalid');
    }
    return parsed;
  }

  private throwWorkoutNotFound(): never {
    throw new BusinessException({
      code: BUSINESS_ERROR_CODE.COMMON,
      message: 'Strength workout not found or access denied',
    });
  }

  private parseCompletedAt(value?: string | null) {
    if (!value) return null;
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      throw new UnprocessableEntityException('completedAt is invalid');
    }
    return parsed;
  }

  /**
   * 确认 plannedSetGroupId 都属于当前用户的计划组。
   */
  private async assertPlannedSetGroupsOwned(
    userId: string,
    ids: string[],
    tx?: Prisma.TransactionClient,
  ) {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return;
    const rows = await this.planQuery.findSetGroups(
      {
        where: { id: { in: unique }, exercise: { workout: { userId } } },
        select: { id: true },
      },
      tx,
    );
    if (rows.length !== unique.length) {
      throw new UnprocessableEntityException(
        'plannedSetGroupId does not belong to the current user',
      );
    }
  }

  private throwNotFound(): never {
    throw new BusinessException({
      code: BUSINESS_ERROR_CODE.ACTIVITY_NOT_FOUND,
      message: 'Activity not found or access denied',
    });
  }

  private round2(value: number) {
    return Math.round(value * 100) / 100;
  }
}
