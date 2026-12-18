import { planScheduleInvalid } from './plan-schedule-error';
import { PlanCalendarValidationService } from './plan-calendar-validation.service';
import { setPlanWorkoutChangeSource, type PlanWorkoutChangeSource } from './plan-workout-change';
import { acquireHashtextAdvisoryXactLock } from '@/prisma/hashtext-advisory-lock';
import { lockFitnessUser } from '@/prisma/fitness-write-lock';
import { UnprocessableEntityException } from '@nestjs/common';
import {
  assessPlanSchedule,
  parseScheduleConstraints,
} from '@shared/plan-calendar';
import { parsePlanQualityContract } from '@shared/plan-quality';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  PLAN_WORKOUTS_CHANGED_EVENT,
  PlanWorkoutsChangedEvent,
} from '../events/plan.events';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import {
  WorkoutService,
  type PlanBlock,
  type WorkoutPlanStepDraft,
} from '@/api/workout/workout.service';
import { PlanLoadEstimatorService } from './plan-load-estimator.service';
import {
  insertPrimaryPlanIfAbsent,
  PlanRepository,
  scheduledReplacementCutoff,
  scheduledReplacementReservationWhere,
} from '../persistence/plan.repository';
import { PlanWorkoutRepository } from '../persistence/plan-workout.repository';
import { PlanActivityLinkRepository } from '../persistence/plan-activity-link.repository';
import {
  Prisma,
  SportType,
  type PlanWorkoutOrigin,
  type PlanWorkoutStatus,
  type ThirdPartyProvider,
} from '@prisma/client';
import type { PlanDb } from '../persistence/plan-db';
import { PlanWorkoutMutabilityPolicy } from './plan-workout-mutability.policy';
import { UserService } from '@/api/user/user.service';
import { activityCalendarYmdInZone } from '../plan-link-calendar.util';
import { PlanWorkoutTargetResolver } from './plan-workout-target-resolver.service';

const IMPORT_PLAN_SELECT = {
  id: true,
  userId: true,
  status: true,
  startDate: true,
  generationMetadata: true,
  planningMode: true,
  periodWeeks: true,
  supersededBy: { select: { status: true, startDate: true } },
} satisfies Prisma.PlanSelect;

const WORKOUT_TREE_INCLUDE = {
  plan: {
    include: {
      supersededBy: {
        select: {
          userId: true,
          status: true,
          startDate: true,
          scheduledActivationAt: true,
          activationBlockedAt: true,
        },
      },
    },
  },
  steps: {
    where: { parentId: null },
    orderBy: { orderIndex: 'asc' as const },
    include: {
      children: { orderBy: { orderIndex: 'asc' as const } },
    },
  },
} satisfies Prisma.PlanWorkoutInclude;

type SyncedWorkout = Prisma.PlanWorkoutGetPayload<{
  include: typeof WORKOUT_TREE_INCLUDE;
}>;

/**
 * 第三方计划同步用的 Plan 表门面。Intervals.icu 等不要直查 plan*。
 */
@Injectable()
export class PlanExternalSyncService {
  private readonly logger = new Logger(PlanExternalSyncService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly workoutService: WorkoutService,
    private readonly planLoadEstimator: PlanLoadEstimatorService,
    private readonly plans: PlanRepository,
    private readonly workouts: PlanWorkoutRepository,
    private readonly links: PlanActivityLinkRepository,
    private readonly mutability: PlanWorkoutMutabilityPolicy,
    private readonly users: UserService,
    private readonly calendarValidation: PlanCalendarValidationService,
    @Optional()
    private readonly workoutTargetResolver?: PlanWorkoutTargetResolver,
    @Optional() private readonly events?: EventEmitter2,
  ) {}

  async notifyWorkoutsCommitted(
    userId: string,
    workoutIds: string[],
    reason = 'external_import',
  ) {
    await this.events?.emitAsync(
      PLAN_WORKOUTS_CHANGED_EVENT,
      new PlanWorkoutsChangedEvent(userId, reason, workoutIds),
    );
  }

  runTransaction<T>(
    fn: (tx: PlanDb) => Promise<T>,
    changeSource?: PlanWorkoutChangeSource,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      if (changeSource) await setPlanWorkoutChangeSource(tx, changeSource);
      return fn(tx);
    });
  }

  findActivePausedPlans(userId: string) {
    return this.plans.findMany({
      where: {
        userId,
        status: { in: ['ACTIVE', 'PAUSED'] },
      },
      select: { id: true },
    });
  }

  findImportCandidateWorkouts(args: {
    userId: string;
    planIds: string[];
    scheduledDate: Date;
    sportType: SportType;
  }) {
    return this.workouts.findMany({
      where: {
        userId: args.userId,
        planId: { in: args.planIds },
        scheduledDate: args.scheduledDate,
        sportType: args.sportType,
        status: { in: ['PLANNED', 'IN_PROGRESS'] },
      },
      include: {
        ...WORKOUT_TREE_INCLUDE,
        links: {
          where: {
            unlinkedAt: null,
            role: 'PRIMARY',
          },
        },
      },
      orderBy: [{ sessionIndex: 'asc' }],
    });
  }

  async findExportWindowWorkouts(args: {
    userId: string;
    start: Date;
    end: Date;
  }) {
    const rows = await this.workouts.findMany({
      where: {
        userId: args.userId,
        origin: { not: 'THIRD_PARTY' },
        scheduledDate: {
          gte: args.start,
          lte: args.end,
        },
        status: 'PLANNED',
        links: {
          none: {
            unlinkedAt: null,
          },
        },
        OR: [
          { planId: null },
          {
            plan: {
              is: {
                OR: [
                  { status: 'ACTIVE' },
                  scheduledReplacementReservationWhere(args.userId),
                ],
              },
            },
          },
        ],
      },
      include: {
        ...WORKOUT_TREE_INCLUDE,
        strengthExercises: {
          orderBy: { orderIndex: 'asc' as const },
          include: {
            setGroups: { orderBy: { orderIndex: 'asc' as const } },
          },
        },
        links: {
          where: { unlinkedAt: null },
          select: { id: true },
        },
      },
      orderBy: [{ scheduledDate: 'asc' }, { sessionIndex: 'asc' }, { id: 'asc' }],
    });
    const visible = rows.filter((workout) => {
      if (workout.origin === 'THIRD_PARTY') return false;
      if (workout.status && workout.status !== 'PLANNED') return false;
      if (Array.isArray(workout.links) && workout.links.length > 0) return false;
      if (!workout.plan) return true;
      const date = workout.scheduledDate?.toISOString().slice(0, 10);
      if (!date) return false;
      if (workout.plan.status === 'SCHEDULED') {
        const starts = workout.plan.startDate?.toISOString().slice(0, 10);
        return Boolean(starts && date >= starts);
      }
      const cutoff = scheduledReplacementCutoff(args.userId, workout.plan.supersededBy);
      return !cutoff || date < cutoff;
    });
    return this.workoutTargetResolver
      ? this.workoutTargetResolver.resolveWorkouts(args.userId, visible)
      : visible;
  }

  async findLocalWorkout(userId: string, workoutId: string) {
    const workout = await this.workouts.findFirst({
      where: { id: workoutId, userId },
      include: WORKOUT_TREE_INCLUDE,
    });
    if (!workout || !this.workoutTargetResolver) return workout;
    return this.workoutTargetResolver.resolveWorkout(userId, workout);
  }

  /** Delete the exact inspected revision; completed/activity-linked history is retained. */
  async deleteSyncedWorkout(args: {
    userId: string;
    workoutId: string;
    updatedAt?: Date;
    revision?: number;
    expectedOrigin?: PlanWorkoutOrigin;
    changeSource?: PlanWorkoutChangeSource;
  }): Promise<'deleted' | 'missing' | 'changed' | 'protected'> {
    return this.runTransaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, args.userId);
      const current = await this.workouts.findFirst(
        { where: { id: args.workoutId, userId: args.userId } },
        tx,
      );
      if (!current) return 'missing';
      if (args.expectedOrigin && current.origin !== args.expectedOrigin) {
        return 'protected';
      }
      if (
        (args.updatedAt &&
          current.updatedAt.getTime() !== args.updatedAt.getTime()) ||
        (args.revision !== undefined && current.revision !== args.revision)
      )
        return 'changed';
      const linked = await this.links.findFirst(
        {
          where: { planWorkoutId: current.id, unlinkedAt: null },
          select: { id: true },
        },
        tx,
      );
      if (linked || current.status === 'DONE' || current.status === 'SKIPPED') {
        return 'protected';
      }
      const result = await this.workouts.deleteMany(
        {
          where: {
            id: current.id,
            userId: args.userId,
            updatedAt: current.updatedAt,
            revision: current.revision,
          },
        },
        tx,
      );
      return result.count === 1 ? 'deleted' : 'changed';
    }, args.changeSource);
  }

  findMapping<T extends Prisma.PlanWorkoutExternalMappingFindFirstArgs>(
    args?: Prisma.SelectSubset<
      T,
      Prisma.PlanWorkoutExternalMappingFindFirstArgs
    >,
  ) {
    return this.links.findMapping(args);
  }

  /** Persist a verified delivery and its exact local revision inside the caller's outbox transaction. */
  async recordVerifiedDelivery(
    args: {
      userId: string;
      workoutId: string;
      revision: number;
      provider: 'coros';
      connectionId: string;
      accountId: string;
      externalId: string;
      destination: string;
      localChecksum: string;
      remoteChecksum: string;
      rawRemote: Prisma.InputJsonValue;
      localContentVerified: boolean;
    },
    tx: PlanDb,
  ) {
    const current = await this.workouts.findFirst(
      {
        where: { id: args.workoutId, userId: args.userId },
        select: { id: true, revision: true },
      },
      tx,
    );
    const syncState = !current
      ? 'LOCAL_DELETED'
      : current.revision === args.revision
        ? args.localContentVerified
          ? 'SYNCED'
          : 'CONFLICT'
        : 'LOCAL_CHANGED';
    const data = {
      connectionId: args.connectionId,
      externalAthleteId: args.accountId,
      externalEventId: args.externalId,
      externalSourceKey: `coros:${args.accountId}:${args.workoutId}`,
      origin: 'LOCAL' as const,
      syncState: syncState as
        | 'SYNCED'
        | 'LOCAL_CHANGED'
        | 'LOCAL_DELETED'
        | 'CONFLICT',
      lastLocalChecksum: args.localChecksum,
      lastRemoteChecksum: args.remoteChecksum,
      lastSyncedChecksum: args.localContentVerified ? args.localChecksum : null,
      lastPushedAt: new Date(),
      lastError: args.localContentVerified
        ? null
        : 'PROVIDER_LOCAL_CONTENT_UNVERIFIED',
      rawRemote: args.rawRemote,
      metadata: {
        workoutRevision: args.revision,
        destination: args.destination,
        deliveredWorkoutId: args.workoutId,
        localContentVerified: args.localContentVerified,
      },
    };
    return this.links.upsertMapping(
      {
        where: {
          userId_provider_externalSourceKey: {
            userId: args.userId,
            provider: args.provider,
            externalSourceKey: data.externalSourceKey,
          },
        },
        create: {
          userId: args.userId,
          provider: args.provider,
          planWorkoutId: current?.id ?? null,
          ...data,
        },
        update: data,
      },
      tx,
    );
  }

  findMappingUnique<T extends Prisma.PlanWorkoutExternalMappingFindUniqueArgs>(
    args: Prisma.SelectSubset<
      T,
      Prisma.PlanWorkoutExternalMappingFindUniqueArgs
    >,
  ) {
    return this.links.findMappingUnique(args);
  }

  findMappings<T extends Prisma.PlanWorkoutExternalMappingFindManyArgs>(
    args?: Prisma.SelectSubset<
      T,
      Prisma.PlanWorkoutExternalMappingFindManyArgs
    >,
  ) {
    return this.links.findMappings(args);
  }

  createMapping<T extends Prisma.PlanWorkoutExternalMappingCreateArgs>(
    args: Prisma.SelectSubset<T, Prisma.PlanWorkoutExternalMappingCreateArgs>,
  ) {
    return this.links.createMapping(args);
  }

  updateMapping<T extends Prisma.PlanWorkoutExternalMappingUpdateArgs>(
    args: Prisma.SelectSubset<T, Prisma.PlanWorkoutExternalMappingUpdateArgs>,
  ) {
    return this.links.updateMapping(args);
  }

  updateManyMappings<T extends Prisma.PlanWorkoutExternalMappingUpdateManyArgs>(
    args: Prisma.SelectSubset<
      T,
      Prisma.PlanWorkoutExternalMappingUpdateManyArgs
    >,
  ) {
    return this.links.updateManyMappings(args);
  }

  async nextSessionIndex(
    tx: PlanDb,
    planId: string,
    dayOffset: number,
    preferred = 1,
    excludeWorkoutId?: string | null,
  ) {
    const rows = await this.workouts.findMany(
      {
        where: {
          planId,
          dayOffset,
          ...(excludeWorkoutId ? { id: { not: excludeWorkoutId } } : {}),
        },
        select: { sessionIndex: true },
      },
      tx,
    );
    return this.pickNextSessionIndex(rows, preferred);
  }

  async nextIndependentSessionIndex(
    tx: PlanDb,
    userId: string,
    scheduledDate: Date,
    preferred = 1,
    excludeWorkoutId?: string | null,
  ) {
    const rows = await this.workouts.findMany(
      {
        where: {
          userId,
          planId: null,
          scheduledDate,
          ...(excludeWorkoutId ? { id: { not: excludeWorkoutId } } : {}),
        },
        select: { sessionIndex: true },
      },
      tx,
    );
    return this.pickNextSessionIndex(rows, preferred);
  }

  private async ensurePrimaryPlan(
    tx: PlanDb,
    userId: string,
  ): Promise<{ id: string; startDate: Date } | null> {
    if (typeof this.plans?.findFirst !== 'function') return null;
    const now = new Date();
    const timezone =
      typeof this.users?.getPreferredTimezone === 'function'
        ? await this.users.getPreferredTimezone(userId, tx)
        : null;
    const todayYmd =
      activityCalendarYmdInZone(now, timezone) ?? now.toISOString().slice(0, 10);
    const today = new Date(`${todayYmd}T00:00:00.000Z`);

    const existing = await this.plans.findFirst(
      { where: { userId }, select: { id: true, startDate: true, status: true } },
      tx,
    );
    if (existing) {
      if (existing.startDate && existing.status === 'ACTIVE') {
        return { id: existing.id, startDate: existing.startDate };
      }
      const anchor = existing.startDate ?? today;
      if (typeof this.plans.update === 'function') {
        await this.plans.update(
          {
            where: { id: existing.id },
            data: {
              status: 'ACTIVE',
              startDate: anchor,
              activationTimezone: timezone,
            },
          },
          tx,
        );
      }
      return { id: existing.id, startDate: anchor };
    }

    if (typeof (tx as { $executeRaw?: unknown }).$executeRaw === 'function') {
      await insertPrimaryPlanIfAbsent(tx, userId, now, {
        startDateYmd: todayYmd,
        activationTimezone: timezone,
      });
      const row = await this.plans.findFirst(
        { where: { userId }, select: { id: true, startDate: true } },
        tx,
      );
      if (row) return { id: row.id, startDate: row.startDate ?? today };
    } else if (typeof this.plans.create === 'function') {
      const created = await this.plans.create(
        {
          data: {
            userId,
            title: 'Training Plan',
            sourceType: 'AI',
            status: 'ACTIVE',
            planningMode: 'ROLLING',
            periodWeeks: null,
            startDate: today,
            endDate: null,
            activatedAt: now,
            activationTimezone: timezone,
          },
        },
        tx,
      );
      return { id: created.id, startDate: created.startDate ?? today };
    }
    return null;
  }

  async createIndependentWorkout(
    args: {
      userId: string;
      scheduledDate: Date;
      sportType: SportType;
      sportDefinitionCode?: string | null;
      name?: string | null;
      text?: string | null;
      notes?: string | null;
      blocks: PlanBlock[];
      structureKind?: 'ENDURANCE' | 'FREEFORM';
      plannedDurationSeconds?: number | null;
      origin?: PlanWorkoutOrigin;
      sourceProvider?: ThirdPartyProvider | null;
      reviveMapping?: boolean;
      changeSource?: PlanWorkoutChangeSource;
    },
    initializeMapping?: (
      workout: SyncedWorkout,
    ) => Prisma.PlanWorkoutExternalMappingUncheckedCreateInput,
  ) {
    return this.runTransaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, args.userId);
      await lockFitnessUser(tx, args.userId);
      const primary = await this.ensurePrimaryPlan(tx, args.userId);
      const dayOffset = primary
        ? Math.round(
            (args.scheduledDate.getTime() - primary.startDate.getTime()) /
              86_400_000,
          )
        : 0;
      const sessionIndex = primary
        ? await this.nextSessionIndex(tx, primary.id, dayOffset)
        : await this.nextIndependentSessionIndex(
            tx,
            args.userId,
            args.scheduledDate,
          );
      const created = await this.workouts.create(
        {
          data: {
            userId: args.userId,
            planId: primary ? primary.id : null,
            dayOffset,
            sessionIndex,
            scheduledDate: args.scheduledDate,
            sportType: args.sportType,
            sportDefinitionCode: args.sportDefinitionCode,
            name: args.name,
            text: args.text,
            notes: args.notes,
            structureKind: args.structureKind ?? 'ENDURANCE',
            plannedDurationSeconds: args.plannedDurationSeconds ?? null,
            origin: args.origin ?? 'TRAININGLOADAI',
            sourceProvider: args.sourceProvider ?? null,
            status: 'PLANNED',
          },
        },
        tx,
      );
      await this.replaceWorkoutSteps(tx, created.id, args.blocks);
      await this.estimateWorkoutLoad(created.id, tx);
      if ((args.origin ?? 'TRAININGLOADAI') !== 'THIRD_PARTY') {
        await this.calendarValidation.assertStored(
          args.userId,
          [created.id],
          tx,
        );
      }
      // Load estimation also writes the workout. Return the final transaction
      // snapshot so its own updatedAt change is not mistaken for a later edit.
      const stored = await this.workouts.findFirst(
        {
          where: { id: created.id, userId: args.userId },
          include: WORKOUT_TREE_INCLUDE,
        },
        tx,
      );
      if (!stored) throw new Error('Imported workout readback failed');
      if (initializeMapping) {
        const { id: mappingId, ...data } = initializeMapping(stored);
        if (mappingId) {
          const updated = await this.links.updateManyMappings(
            {
              where: args.reviveMapping
                ? {
                    id: mappingId,
                    userId: args.userId,
                    provider: data.provider,
                    planWorkoutId: null,
                  }
                : {
                    id: mappingId,
                    userId: args.userId,
                    provider: data.provider,
                    planWorkoutId: null,
                    syncState: 'FAILED',
                    localDeletedAt: null,
                    remoteDeletedAt: null,
                    lastLocalChecksum: null,
                    lastRemoteChecksum: null,
                    lastSyncedChecksum: null,
                  },
              data,
            },
            tx,
          );
          if (updated.count !== 1)
            throw new Error('INTERVALS_PLAN_LOCAL_REVISION_CHANGED');
        } else {
          await this.links.createMapping({ data }, tx);
        }
      }
      return stored;
    }, args.changeSource);
  }

  async updateImportedWorkout(
    args: {
      userId: string;
      workoutId: string;
      preferredSessionIndex: number;
      scheduledDate: Date;
      targetPlanId: string | null;
      targetPlanStartDate: Date | null;
      sportType: SportType;
      sportDefinitionCode?: string | null;
      name?: string | null;
      text?: string | null;
      notes?: string | null;
      status: PlanWorkoutStatus | string;
      blocks: PlanBlock[];
      structureKind?: 'ENDURANCE' | 'FREEFORM';
      plannedDurationSeconds?: number | null;
      sourceProvider?: ThirdPartyProvider | null;
      dayOffset: number;
      expectedUpdatedAt?: Date;
      changeSource?: PlanWorkoutChangeSource;
    },
    persistMapping?: (
      workout: SyncedWorkout,
    ) => Prisma.PlanWorkoutExternalMappingUncheckedCreateInput,
  ) {
    return this.runTransaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, args.userId);
      await lockFitnessUser(tx, args.userId);
      await this.workouts.lockForUpdate(args.workoutId, tx);
      const current = await this.workouts.findUnique(
        {
          where: { id: args.workoutId },
          select: {
            userId: true,
            origin: true,
            status: true,
            updatedAt: true,
            planId: true,
            scheduledDate: true,
            structureKind: true,
            plan: { select: IMPORT_PLAN_SELECT },
            links: { where: { unlinkedAt: null }, select: { id: true } },
          },
        },
        tx,
      );
      if (!current || current.userId !== args.userId) {
        throw new Error('Imported workout not found');
      }
      if (
        args.changeSource === 'third_party_plan_import' &&
        current.origin !== 'THIRD_PARTY'
      ) {
        throw new Error('PLAN_IMPORT_ORIGIN_MISMATCH');
      }
      if (
        args.expectedUpdatedAt &&
        current.updatedAt.getTime() !== args.expectedUpdatedAt.getTime()
      ) {
        throw new Error('INTERVALS_PLAN_LOCAL_REVISION_CHANGED');
      }
      const isThirdPartyImport =
        args.changeSource === 'third_party_plan_import';
      if (
        (!current.plan ||
          args.changeSource === 'garmin_schedule_import' ||
          isThirdPartyImport) &&
        (current.status !== 'PLANNED' || current.links.length > 0)
      ) {
        throw new Error('PLAN_IMPORT_HISTORY_PROTECTED');
      }
      const primary =
        args.targetPlanId || current.planId
          ? null
          : await this.ensurePrimaryPlan(tx, args.userId);
      const resolvedTargetPlanId =
        args.targetPlanId ?? current.planId ?? primary?.id ?? null;
      // Reuse the locked workout's plan for the common same-plan sync.
      // An omitted target still moves the workout within the resolved plan.
      const targetPlan =
        resolvedTargetPlanId === current.plan?.id
          ? current.plan
          : resolvedTargetPlanId
            ? await this.plans.findUnique(
                {
                  where: { id: resolvedTargetPlanId },
                  select: IMPORT_PLAN_SELECT,
                },
                tx,
              )
            : null;
      if (resolvedTargetPlanId && targetPlan?.userId !== args.userId) {
        throw new Error('Import target plan not found');
      }
      const resolvedPlanStartDate =
        targetPlan?.startDate ?? primary?.startDate ?? args.targetPlanStartDate;
      const resolvedDayOffset =
        resolvedTargetPlanId && resolvedPlanStartDate
          ? Math.round(
              (args.scheduledDate.getTime() - resolvedPlanStartDate.getTime()) /
                86_400_000,
            )
          : args.dayOffset;
      if (!isThirdPartyImport && (current.plan || targetPlan)) {
        const timezone = await this.users.getPreferredTimezone(args.userId, tx);
        const now = new Date();
        const athleteTodayYmd =
          activityCalendarYmdInZone(now, timezone) ??
          now.toISOString().slice(0, 10);
        const assertMutable = (
          plan: NonNullable<typeof current.plan>,
          date: Date | null,
          kind: 'PRESCRIPTION' | 'SCHEDULE',
        ) =>
          this.mutability.assertMutable(
            {
              planStatus: plan.status,
              workoutStatus: current.status,
              scheduledDateYmd: date?.toISOString().slice(0, 10) ?? null,
              athleteTodayYmd,
              activeActivityLinkCount: current.links.length,
              pendingSupersessionYmd:
                plan.supersededBy?.status === 'SCHEDULED'
                  ? (plan.supersededBy.startDate?.toISOString().slice(0, 10) ??
                    null)
                  : null,
            },
            kind,
          );
        if (current.plan)
          assertMutable(current.plan, current.scheduledDate, 'PRESCRIPTION');
        if (targetPlan)
          assertMutable(targetPlan, args.scheduledDate, 'SCHEDULE');
      }
      const sessionIndex = resolvedTargetPlanId
        ? await this.nextSessionIndex(
            tx,
            resolvedTargetPlanId,
            resolvedDayOffset,
            args.preferredSessionIndex,
            args.workoutId,
          )
        : await this.nextIndependentSessionIndex(
            tx,
            args.userId,
            args.scheduledDate,
            args.preferredSessionIndex,
            args.workoutId,
          );
      const updated = await this.workouts.update(
        {
          where: { id: args.workoutId, updatedAt: current.updatedAt },
          data: {
            userId: args.userId,
            planId: resolvedTargetPlanId,
            dayOffset: resolvedDayOffset,
            sessionIndex,
            scheduledDate: args.scheduledDate,
            sportType: args.sportType,
            sportDefinitionCode: args.sportDefinitionCode,
            name: args.name,
            text: args.text,
            notes: args.notes,
            structureKind: args.structureKind ?? 'ENDURANCE',
            plannedDurationSeconds: args.plannedDurationSeconds ?? null,
            plannedSessionRpe: null,
            ...(args.sourceProvider !== undefined
              ? { sourceProvider: args.sourceProvider }
              : {}),
            status: args.status as PlanWorkoutStatus,
            revision: { increment: 1 },
          },
        },
        tx,
      );
      await this.replaceWorkoutSteps(tx, updated.id, args.blocks);
      if (current.structureKind === 'STRENGTH') {
        await this.workouts.deleteExercises(
          { where: { workoutId: updated.id } },
          tx,
        );
      }
      await this.estimateWorkoutLoad(updated.id, tx);
      if (!isThirdPartyImport && targetPlan) {
        const plan = targetPlan;
        const metadata = plan.generationMetadata as Record<
          string,
          unknown
        > | null;
        try {
          const constraints = parseScheduleConstraints(
            metadata?.scheduleConstraints,
          );
          const qualityContract = parsePlanQualityContract(
            metadata?.qualityContract,
          );
          if (plan.startDate && (constraints || qualityContract)) {
            const rows = await this.workouts.findMany(
              { where: { planId: plan.id } },
              tx,
            );
            const report = assessPlanSchedule({
              startDate: plan.startDate.toISOString().slice(0, 10),
              planningMode: plan.planningMode,
              periodWeeks: plan.periodWeeks,
              workouts: rows.map((row) => ({
                ...row,
                scheduledDate: row.scheduledDate?.toISOString().slice(0, 10),
                durationSeconds: row.plannedDurationSeconds,
              })),
              changedWorkoutIds: [updated.id],
              constraints,
              qualityContract,
              projectDates: false,
              scheduleRuleMetadata: metadata,
            });
            if (!report.valid)
              throw planScheduleInvalid(report.issues);
          }
        } catch (error) {
          if (error instanceof UnprocessableEntityException) throw error;
          throw new UnprocessableEntityException(
            'Invalid plan schedule constraints',
          );
        }
      }
      if (!isThirdPartyImport) {
        await this.calendarValidation.assertStored(
          args.userId,
          [updated.id],
          tx,
        );
      }
      const stored = await this.workouts.findFirst(
        {
          where: { id: updated.id, userId: args.userId },
          include: WORKOUT_TREE_INCLUDE,
        },
        tx,
      );
      if (!stored) throw new Error('Imported workout readback failed');
      if (persistMapping) {
        const { id: mappingId, ...data } = persistMapping(stored);
        if (
          data.userId !== args.userId ||
          data.planWorkoutId !== stored.id ||
          !data.externalSourceKey
        )
          throw new Error('PLAN_IMPORT_MAPPING_INVALID');
        if (mappingId) {
          const updatedMapping = await this.links.updateManyMappings(
            {
              where: {
                id: mappingId,
                userId: args.userId,
                provider: data.provider,
              },
              data,
            },
            tx,
          );
          if (updatedMapping.count !== 1)
            throw new Error('PLAN_IMPORT_MAPPING_INVALID');
        } else {
          await this.links.upsertMapping(
            {
              where: {
                userId_provider_externalSourceKey: {
                  userId: args.userId,
                  provider: data.provider,
                  externalSourceKey: data.externalSourceKey,
                },
              },
              create: data,
              update: data,
            },
            tx,
          );
        }
      }
      return stored;
    }, args.changeSource);
  }

  async replaceWorkoutSteps(
    tx: PlanDb,
    workoutId: string,
    blocks: PlanBlock[],
  ) {
    await this.links.deleteSteps({ where: { workoutId } }, tx);
    const drafts = this.workoutService.buildWorkoutPlanSteps(blocks);
    const createDraft = async (
      draft: WorkoutPlanStepDraft,
      parentId: string | null,
    ) => {
      const created = await this.links.createStep(
        {
          data: {
            workoutId,
            parentId,
            orderIndex: draft.orderIndex,
            stepType: draft.stepType,
            stepAnnotations:
              draft.stepAnnotations == null
                ? Prisma.DbNull
                : (draft.stepAnnotations as Prisma.InputJsonValue),
            name: draft.name ?? null,
            notes: draft.notes ?? null,
            intensity: draft.intensity ?? null,
            durationType: draft.durationType,
            durationValue: draft.durationValue ?? null,
            durationUnit: draft.durationUnit ?? null,
            targetType: draft.targetType ?? null,
            targetValueLow: draft.targetValueLow ?? null,
            targetValueHigh: draft.targetValueHigh ?? null,
            targetUnit: draft.targetUnit ?? null,
            targetZoneIndex: draft.targetZoneIndex ?? null,
            targetZoneLabel: draft.targetZoneLabel ?? null,
            targetZoneSystem: draft.targetZoneSystem ?? null,
            targetZoneSource: draft.targetZoneSource ?? null,
            targetZoneBasis: (draft.targetZoneBasis ?? null) as
              | Prisma.InputJsonValue
              | Prisma.NullableJsonNullValueInput,
            intensityIntent: (draft.intensityIntent ?? null) as
              | Prisma.InputJsonValue
              | Prisma.NullableJsonNullValueInput,
            targetResolutionMode:
              draft.targetResolutionMode ?? 'LEGACY_SNAPSHOT',
            targetZoneSystemKey: draft.targetZoneSystemKey ?? null,
            targetZoneFingerprint: draft.targetZoneFingerprint ?? null,
          },
        },
        tx,
      );
      for (const child of draft.children ?? []) {
        await createDraft(child, created.id);
      }
    };
    for (const draft of drafts) {
      await createDraft(draft, null);
    }
  }

  private pickNextSessionIndex(
    rows: Array<{ sessionIndex?: number | null }>,
    preferred: number,
  ) {
    const used = new Set(rows.map((row) => row.sessionIndex ?? 1));
    if (!used.has(preferred)) return preferred;
    let next = 1;
    while (used.has(next)) next += 1;
    return next;
  }

  private async estimateWorkoutLoad(workoutId: string, tx: PlanDb) {
    try {
      await this.planLoadEstimator.applyForWorkout(workoutId, { tx });
    } catch (error) {
      this.logger.warn(
        `[PlanExternalSync] estimate load failed workoutId=${workoutId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}

export {
  PLAN_WORKOUT_EXTERNAL_SYNC_ADAPTERS,
  PLAN_WORKOUT_EXTERNAL_SYNC_PROVIDERS,
  PlanWorkoutExternalSyncDispatcher,
  isPlanWorkoutExternalSyncProvider,
  type PlanWorkoutAdapterLiveOverlay,
  type PlanWorkoutExternalSyncAdapter,
  type PlanWorkoutExternalSyncDeliveryQuality,
  type PlanWorkoutExternalSyncItem,
  type PlanWorkoutExternalSyncItemStatus,
  type PlanWorkoutExternalSyncProvider,
  type PlanWorkoutExternalSyncStatusResponse,
  type PlanWorkoutExternalSyncTriggerResponse,
  type PlanWorkoutExternalSyncWindowEligibility,
  type PlanWorkoutSupportAssessment,
  type PlanWorkoutSyncTargetContext,
} from './plan-workout-external-sync-dispatcher.service';
export {
  EXTERNAL_SYNC_WINDOW_DAYS,
  PlanWorkoutExternalSyncService,
} from './plan-workout-external-sync.service';
