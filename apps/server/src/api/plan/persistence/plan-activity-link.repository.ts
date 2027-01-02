import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { planDb, type PlanDb } from './plan-db';

@Injectable()
export class PlanActivityLinkRepository {
  constructor(private readonly prisma: PrismaService) {}

  private db(tx?: PlanDb) {
    return planDb(this.prisma, tx);
  }

  findMatchStates<T extends Prisma.PlanActivityMatchStateFindManyArgs>(
    args: Prisma.SelectSubset<T, Prisma.PlanActivityMatchStateFindManyArgs>,
    tx?: PlanDb,
  ) {
    return this.db(tx).planActivityMatchState.findMany(args);
  }

  putMatchState(args: Prisma.PlanActivityMatchStateUpsertArgs, tx?: PlanDb) {
    return this.db(tx).planActivityMatchState.upsert(args);
  }

  suppressMatching(
    userId: string,
    activityId: number,
    reason: 'USER_UNLINKED' | 'USER_REPLACED',
    tx: PlanDb,
  ) {
    const data = {
      outcome: 'SUPPRESSED',
      reason,
      candidateWorkoutIds: [],
      suppressedAt: new Date(),
    };
    return this.putMatchState(
      {
        where: { activityId },
        create: { activityId, userId, ...data },
        update: data,
      },
      tx,
    );
  }

  async lockMatchDay(userId: string, date: string, tx: PlanDb) {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${'workout-matching:' + userId}), hashtext(${date}))::text`;
  }

  /** Serialize associations for either the same activity or workout. */
  async lockLinkTargets(
    activityId: number,
    workoutId: string | null,
    tx: PlanDb,
  ) {
    const activities = await tx.$queryRaw<Array<{ id: number }>>`
      SELECT id FROM t_activity WHERE id = ${activityId} FOR UPDATE
    `;
    if (!workoutId) return activities.length === 1;
    const workouts = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM t_plan_workout WHERE id = ${workoutId} FOR UPDATE
    `;
    return activities.length === 1 && workouts.length === 1;
  }

  findUnique<T extends Prisma.PlanWorkoutActivityLinkFindUniqueArgs>(
    args: Prisma.SelectSubset<T, Prisma.PlanWorkoutActivityLinkFindUniqueArgs>,
    tx?: PlanDb,
  ) {
    return this.db(tx).planWorkoutActivityLink.findUnique(args);
  }

  findFirst<T extends Prisma.PlanWorkoutActivityLinkFindFirstArgs>(
    args: Prisma.SelectSubset<T, Prisma.PlanWorkoutActivityLinkFindFirstArgs>,
    tx?: PlanDb,
  ) {
    return this.db(tx).planWorkoutActivityLink.findFirst(args);
  }

  findMany<T extends Prisma.PlanWorkoutActivityLinkFindManyArgs>(
    args?: Prisma.SelectSubset<T, Prisma.PlanWorkoutActivityLinkFindManyArgs>,
    tx?: PlanDb,
  ) {
    return this.db(tx).planWorkoutActivityLink.findMany(args);
  }

  create<T extends Prisma.PlanWorkoutActivityLinkCreateArgs>(
    args: Prisma.SelectSubset<T, Prisma.PlanWorkoutActivityLinkCreateArgs>,
    tx?: PlanDb,
  ) {
    return this.db(tx).planWorkoutActivityLink.create(args);
  }

  update<T extends Prisma.PlanWorkoutActivityLinkUpdateArgs>(
    args: Prisma.SelectSubset<T, Prisma.PlanWorkoutActivityLinkUpdateArgs>,
    tx?: PlanDb,
  ) {
    return this.db(tx).planWorkoutActivityLink.update(args);
  }

  updateMany<T extends Prisma.PlanWorkoutActivityLinkUpdateManyArgs>(
    args: Prisma.SelectSubset<T, Prisma.PlanWorkoutActivityLinkUpdateManyArgs>,
    tx?: PlanDb,
  ) {
    return this.db(tx).planWorkoutActivityLink.updateMany(args);
  }

  findSteps<T extends Prisma.PlanWorkoutStepFindManyArgs>(
    args?: Prisma.SelectSubset<T, Prisma.PlanWorkoutStepFindManyArgs>,
    tx?: PlanDb,
  ) {
    return this.db(tx).planWorkoutStep.findMany(args);
  }

  createSteps<T extends Prisma.PlanWorkoutStepCreateManyArgs>(
    args: Prisma.SelectSubset<T, Prisma.PlanWorkoutStepCreateManyArgs>,
    tx?: PlanDb,
  ) {
    return this.db(tx).planWorkoutStep.createMany(args);
  }

  createStep<T extends Prisma.PlanWorkoutStepCreateArgs>(
    args: Prisma.SelectSubset<T, Prisma.PlanWorkoutStepCreateArgs>,
    tx?: PlanDb,
  ) {
    return this.db(tx).planWorkoutStep.create(args);
  }

  deleteSteps<T extends Prisma.PlanWorkoutStepDeleteManyArgs>(
    args?: Prisma.SelectSubset<T, Prisma.PlanWorkoutStepDeleteManyArgs>,
    tx?: PlanDb,
  ) {
    return this.db(tx).planWorkoutStep.deleteMany(args);
  }

  findMapping<T extends Prisma.PlanWorkoutExternalMappingFindFirstArgs>(
    args?: Prisma.SelectSubset<
      T,
      Prisma.PlanWorkoutExternalMappingFindFirstArgs
    >,
    tx?: PlanDb,
  ) {
    return this.db(tx).planWorkoutExternalMapping.findFirst(args);
  }

  findMappingUnique<T extends Prisma.PlanWorkoutExternalMappingFindUniqueArgs>(
    args: Prisma.SelectSubset<
      T,
      Prisma.PlanWorkoutExternalMappingFindUniqueArgs
    >,
    tx?: PlanDb,
  ) {
    return this.db(tx).planWorkoutExternalMapping.findUnique(args);
  }

  findMappings<T extends Prisma.PlanWorkoutExternalMappingFindManyArgs>(
    args?: Prisma.SelectSubset<
      T,
      Prisma.PlanWorkoutExternalMappingFindManyArgs
    >,
    tx?: PlanDb,
  ) {
    return this.db(tx).planWorkoutExternalMapping.findMany(args);
  }

  updateMapping<T extends Prisma.PlanWorkoutExternalMappingUpdateArgs>(
    args: Prisma.SelectSubset<T, Prisma.PlanWorkoutExternalMappingUpdateArgs>,
    tx?: PlanDb,
  ) {
    return this.db(tx).planWorkoutExternalMapping.update(args);
  }

  updateManyMappings<T extends Prisma.PlanWorkoutExternalMappingUpdateManyArgs>(
    args: Prisma.SelectSubset<
      T,
      Prisma.PlanWorkoutExternalMappingUpdateManyArgs
    >,
    tx?: PlanDb,
  ) {
    return this.db(tx).planWorkoutExternalMapping.updateMany(args);
  }

  upsertMapping<T extends Prisma.PlanWorkoutExternalMappingUpsertArgs>(
    args: Prisma.SelectSubset<T, Prisma.PlanWorkoutExternalMappingUpsertArgs>,
    tx?: PlanDb,
  ) {
    return this.db(tx).planWorkoutExternalMapping.upsert(args);
  }

  createMapping<T extends Prisma.PlanWorkoutExternalMappingCreateArgs>(
    args: Prisma.SelectSubset<T, Prisma.PlanWorkoutExternalMappingCreateArgs>,
    tx?: PlanDb,
  ) {
    return this.db(tx).planWorkoutExternalMapping.create(args);
  }
}

/** Transaction-scoped audit read used by the maintenance migration. */
export function readPlanActivityLinksForMigration(
  tx: Prisma.TransactionClient,
  userId: string,
) {
  return tx.planWorkoutActivityLink.findMany({
    where: { activity: { userId } },
    orderBy: { id: 'asc' },
  });
}

/**
 * Transaction-scoped retraction of inferred AUTO_MATCH links for terminally
 * failed never-ready activities (MA05). Preserves MANUAL links, AUTO recorded
 * locks, and manually completed workouts.
 */
export async function retractInferredLinksForFailedActivities(
  tx: Prisma.TransactionClient,
  args: { userId: string; failedIds: number[]; now: Date },
): Promise<string[]> {
  const affectedWorkoutIds = new Set<string>();
  if (args.failedIds.length === 0) return [];

  if (tx.planWorkoutActivityLink) {
    const inferredLinks = await tx.planWorkoutActivityLink.findMany({
      where: {
        activityId: { in: args.failedIds },
        unlinkedAt: null,
        source: 'AUTO_MATCH',
      },
      select: {
        id: true,
        planWorkoutId: true,
        autoMarkedWorkoutDone: true,
      },
    });
    if (inferredLinks.length > 0) {
      await tx.planWorkoutActivityLink.updateMany({
        where: {
          id: { in: inferredLinks.map((link) => link.id) },
          unlinkedAt: null,
        },
        data: { unlinkedAt: args.now },
      });
      for (const link of inferredLinks) {
        affectedWorkoutIds.add(link.planWorkoutId);
        if (!link.autoMarkedWorkoutDone) continue;
        const remaining = await tx.planWorkoutActivityLink.findFirst({
          where: {
            planWorkoutId: link.planWorkoutId,
            unlinkedAt: null,
            role: 'PRIMARY',
          },
          select: { id: true },
        });
        if (!remaining && tx.planWorkout) {
          await tx.planWorkout.updateMany({
            where: { id: link.planWorkoutId, status: 'DONE' },
            data: {
              status: 'PLANNED',
              completedAt: null,
              revision: { increment: 1 },
            },
          });
        }
      }
    }
  }

  if (tx.planActivityMatchState) {
    await tx.planActivityMatchState.updateMany({
      where: {
        userId: args.userId,
        activityId: { in: args.failedIds },
        suppressedAt: null,
      },
      data: {
        outcome: 'NO_MATCH',
        reason: 'ACTIVITY_PROCESSING_FAILED',
        candidateWorkoutIds: [],
      },
    });
  }

  return [...affectedWorkoutIds];
}

/**
 * Inside a transaction, migrates active plan links from an absorbed strength
 * activity onto the surviving watch activity if the survivor is not yet linked.
 * When the survivor already holds an active SECONDARY link on a workout where
 * the absorbed activity holds the PRIMARY link, promotes the survivor link to
 * PRIMARY (preserving `autoMarkedWorkoutDone`) before the absorbed activity's
 * links are unlinked so DONE workouts are never falsely reverted to PLANNED.
 */
export async function migrateActivePlanLinksForActivityFusion(
  tx: PlanDb,
  args: {
    survivorActivityId: number;
    absorbedActivityId: number;
  },
): Promise<string[]> {
  const [survivorActiveLinks, absorbedActiveLinks] = await Promise.all([
    tx.planWorkoutActivityLink.findMany({
      where: {
        activityId: args.survivorActivityId,
        unlinkedAt: null,
      },
      select: {
        id: true,
        planWorkoutId: true,
        role: true,
        autoMarkedWorkoutDone: true,
      },
    }),
    tx.planWorkoutActivityLink.findMany({
      where: {
        activityId: args.absorbedActivityId,
        unlinkedAt: null,
      },
      select: {
        id: true,
        planWorkoutId: true,
        role: true,
        autoMarkedWorkoutDone: true,
      },
    }),
  ]);
  const migratedPlanLinkIds: string[] = [];
  if (survivorActiveLinks.length === 0 && absorbedActiveLinks.length > 0) {
    for (const link of absorbedActiveLinks) {
      await tx.planWorkoutActivityLink.update({
        where: { id: link.id },
        data: { activityId: args.survivorActivityId },
      });
      migratedPlanLinkIds.push(link.id);
    }
    return migratedPlanLinkIds;
  }

  if (survivorActiveLinks.length > 0 && absorbedActiveLinks.length > 0) {
    const survivorPrimaryWorkouts = new Set(
      survivorActiveLinks
        .filter((link) => link.role === 'PRIMARY')
        .map((link) => link.planWorkoutId),
    );
    for (const gymLink of absorbedActiveLinks) {
      if (gymLink.role !== 'PRIMARY') continue;
      if (survivorPrimaryWorkouts.has(gymLink.planWorkoutId)) continue;
      const watchSecondary = survivorActiveLinks.find(
        (link) =>
          link.planWorkoutId === gymLink.planWorkoutId &&
          link.role === 'SECONDARY',
      );
      if (!watchSecondary) continue;
      await tx.planWorkoutActivityLink.update({
        where: { id: watchSecondary.id },
        data: {
          role: 'PRIMARY',
          autoMarkedWorkoutDone:
            watchSecondary.autoMarkedWorkoutDone ||
            gymLink.autoMarkedWorkoutDone,
        },
      });
      survivorPrimaryWorkouts.add(gymLink.planWorkoutId);
    }
  }
  return migratedPlanLinkIds;
}

/**
 * Inside a transaction, restores plan links that were previously migrated from
 * an absorbed gym activity back onto the restored activity during unmerge.
 */
export async function restoreMigratedPlanLinksForActivityUnmerge(
  tx: PlanDb,
  args: {
    migratedPlanLinkIds: string[];
    survivorActivityId: number;
    restoredActivityId: number;
  },
): Promise<void> {
  if (args.migratedPlanLinkIds.length === 0) return;
  await tx.planWorkoutActivityLink.updateMany({
    where: {
      id: { in: args.migratedPlanLinkIds },
      activityId: args.survivorActivityId,
      unlinkedAt: null,
    },
    data: {
      activityId: args.restoredActivityId,
    },
  });
}

/**
 * Transaction-scoped safety fallback that unlinks active plan workout links
 * for activities hidden (`state = 0`) or merged inside the same transaction,
 * and restores any auto-completed workouts that no longer have an active
 * PRIMARY link.
 *
 * Lives in `api/plan/persistence` so Sync and Importing write paths can invoke
 * it directly without violating table-ownership boundaries or depending on
 * whether `PlanModule` was bootstrapped in the current process.
 */
export async function unlinkActivePlanLinksForHiddenActivities(
  tx: Prisma.TransactionClient,
  activityIds: readonly number[],
  unlinkedAt: Date = new Date(),
  options?: { onlyStateZero?: boolean },
): Promise<number> {
  const sortedIds = Array.from(
    new Set(
      activityIds.filter(
        (id) => Number.isInteger(id) && Number.isSafeInteger(id) && id > 0,
      ),
    ),
  ).sort((a, b) => a - b);
  if (sortedIds.length === 0 || !tx.planWorkoutActivityLink) return 0;

  const baseWhere: Prisma.PlanWorkoutActivityLinkWhereInput = {
    activityId: { in: sortedIds },
    unlinkedAt: null,
    ...(options?.onlyStateZero ? { activity: { state: 0 } } : {}),
  };

  let autoCompletedWorkoutIds: string[] = [];
  if (typeof tx.planWorkoutActivityLink.findMany === 'function') {
    const autoCompletedLinks = await tx.planWorkoutActivityLink.findMany({
      where: {
        ...baseWhere,
        role: 'PRIMARY',
        autoMarkedWorkoutDone: true,
      },
      select: { planWorkoutId: true },
    });
    autoCompletedWorkoutIds = Array.from(
      new Set(autoCompletedLinks.map((link) => link.planWorkoutId)),
    ).sort();
  }

  const updated = await tx.planWorkoutActivityLink.updateMany({
    where: baseWhere,
    data: { unlinkedAt },
  });

  if (
    autoCompletedWorkoutIds.length > 0 &&
    tx.planWorkout &&
    typeof tx.planWorkoutActivityLink.findMany === 'function'
  ) {
    const stillLinked = await tx.planWorkoutActivityLink.findMany({
      where: {
        planWorkoutId: { in: autoCompletedWorkoutIds },
        unlinkedAt: null,
        role: 'PRIMARY',
      },
      select: { planWorkoutId: true },
    });
    const stillLinkedIds = new Set(
      stillLinked.map((link) => link.planWorkoutId),
    );
    const orphanedIds = autoCompletedWorkoutIds.filter(
      (workoutId) => !stillLinkedIds.has(workoutId),
    );
    if (orphanedIds.length > 0) {
      await tx.planWorkout.updateMany({
        where: { id: { in: orphanedIds }, status: 'DONE' },
        data: {
          status: 'PLANNED',
          completedAt: null,
          revision: { increment: 1 },
        },
      });
    }
  }

  return updated.count;
}
