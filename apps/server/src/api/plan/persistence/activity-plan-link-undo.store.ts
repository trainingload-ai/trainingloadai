import type {
  PlanWorkoutActivityLinkRole,
  PlanWorkoutActivityLinkSource,
  PlanWorkoutStatus,
  Prisma,
} from '@prisma/client';
import { readyActivityWhere } from '@/utils/activity-ready-where';

export type CapturedActivityWorkoutLink = {
  id: string;
  planId: string | null;
  planWorkoutId: string;
  activityId: number;
  source: PlanWorkoutActivityLinkSource;
  role: PlanWorkoutActivityLinkRole;
  autoMarkedWorkoutDone: boolean;
  linkedAt: string;
};

export type CapturedWorkoutState = {
  workoutId: string;
  status: PlanWorkoutStatus;
  completedAt: string | null;
};

export type CapturedMatchState = {
  activityId: number;
  exists: boolean;
  outcome?: string;
  reason?: string | null;
  candidateWorkoutIds?: string[];
  suppressedAt?: string | null;
};

export type ActivityPlanLinkReverseSnapshot = {
  activityId: number;
  hashId: string;
  targetWorkoutId: string | null;
  previousLinkedPlanWorkoutId: string | null;
  priorLinks: CapturedActivityWorkoutLink[];
  priorWorkouts: CapturedWorkoutState[];
  priorMatchStates: CapturedMatchState[];
};

export async function captureActivityPlanLinkSnapshot(
  tx: Prisma.TransactionClient,
  args: {
    userId: string;
    hashId: string;
    targetWorkoutId?: string | null;
  },
): Promise<ActivityPlanLinkReverseSnapshot | null> {
  const activity = await tx.activity.findFirst({
    where: readyActivityWhere({ hashId: args.hashId, userId: args.userId }),
    select: { id: true },
  });
  if (!activity) return null;

  const targetWorkoutId = args.targetWorkoutId ?? null;
  const [activityLinks, targetWorkoutLinks] = await Promise.all([
    tx.planWorkoutActivityLink.findMany({
      where: { activityId: activity.id, unlinkedAt: null },
      select: {
        id: true,
        planId: true,
        planWorkoutId: true,
        activityId: true,
        source: true,
        role: true,
        autoMarkedWorkoutDone: true,
        linkedAt: true,
      },
    }),
    targetWorkoutId
      ? tx.planWorkoutActivityLink.findMany({
          where: { planWorkoutId: targetWorkoutId, unlinkedAt: null },
          select: {
            id: true,
            planId: true,
            planWorkoutId: true,
            activityId: true,
            source: true,
            role: true,
            autoMarkedWorkoutDone: true,
            linkedAt: true,
          },
        })
      : Promise.resolve([]),
  ]);

  const linkMap = new Map<string, CapturedActivityWorkoutLink>();
  for (const row of [...activityLinks, ...targetWorkoutLinks]) {
    if (linkMap.has(row.id)) continue;
    linkMap.set(row.id, {
      id: row.id,
      planId: row.planId ?? null,
      planWorkoutId: row.planWorkoutId,
      activityId: row.activityId,
      source: row.source,
      role: row.role,
      autoMarkedWorkoutDone: Boolean(row.autoMarkedWorkoutDone),
      linkedAt:
        row.linkedAt instanceof Date
          ? row.linkedAt.toISOString()
          : new Date(row.linkedAt).toISOString(),
    });
  }
  const priorLinks = [...linkMap.values()];

  const previousPrimary =
    activityLinks.find((link) => link.role === 'PRIMARY') ?? activityLinks[0];
  const previousLinkedPlanWorkoutId = previousPrimary?.planWorkoutId ?? null;

  const affectedWorkoutIds = [
    ...new Set([
      ...(targetWorkoutId ? [targetWorkoutId] : []),
      ...priorLinks.map((link) => link.planWorkoutId),
    ]),
  ];
  const workoutRows =
    affectedWorkoutIds.length > 0
      ? await tx.planWorkout.findMany({
          where: { id: { in: affectedWorkoutIds }, userId: args.userId },
          select: { id: true, status: true, completedAt: true },
        })
      : [];
  const priorWorkouts: CapturedWorkoutState[] = workoutRows.map((w) => ({
    workoutId: w.id,
    status: w.status,
    completedAt:
      w.completedAt instanceof Date
        ? w.completedAt.toISOString()
        : w.completedAt
          ? new Date(w.completedAt).toISOString()
          : null,
  }));

  const affectedActivityIds = [
    ...new Set([activity.id, ...priorLinks.map((link) => link.activityId)]),
  ];
  const matchRepo = (
    tx as unknown as {
      planActivityMatchState?: {
        findMany: (q: unknown) => Promise<
          Array<{
            activityId: number;
            outcome: string;
            reason: string | null;
            candidateWorkoutIds: unknown;
            suppressedAt: Date | null;
          }>
        >;
      };
    }
  ).planActivityMatchState;
  const matchRows = matchRepo?.findMany
    ? await matchRepo.findMany({
        where: { activityId: { in: affectedActivityIds } },
        select: {
          activityId: true,
          outcome: true,
          reason: true,
          candidateWorkoutIds: true,
          suppressedAt: true,
        },
      })
    : [];
  const matchByActivity = new Map(matchRows.map((m) => [m.activityId, m]));
  const priorMatchStates: CapturedMatchState[] = affectedActivityIds.map(
    (actId) => {
      const existing = matchByActivity.get(actId);
      if (!existing) {
        return { activityId: actId, exists: false };
      }
      return {
        activityId: actId,
        exists: true,
        outcome: existing.outcome,
        reason: existing.reason,
        candidateWorkoutIds: Array.isArray(existing.candidateWorkoutIds)
          ? existing.candidateWorkoutIds.map(String)
          : [],
        suppressedAt:
          existing.suppressedAt instanceof Date
            ? existing.suppressedAt.toISOString()
            : existing.suppressedAt
              ? new Date(existing.suppressedAt).toISOString()
              : null,
      };
    },
  );

  return {
    activityId: activity.id,
    hashId: args.hashId,
    targetWorkoutId,
    previousLinkedPlanWorkoutId,
    priorLinks,
    priorWorkouts,
    priorMatchStates,
  };
}

export async function restoreActivityPlanLinkSnapshot(args: {
  prisma: Prisma.TransactionClient;
  userId: string;
  reverseData: unknown;
}): Promise<void> {
  const snapshot = args.reverseData as ActivityPlanLinkReverseSnapshot | null;
  if (!snapshot || typeof snapshot.activityId !== 'number') return;

  const now = new Date();
  const affectedActivityIds = [
    ...new Set([
      snapshot.activityId,
      ...(snapshot.priorLinks ?? []).map((link) => link.activityId),
    ]),
  ];
  const affectedWorkoutIds = [
    ...new Set([
      ...(snapshot.targetWorkoutId ? [snapshot.targetWorkoutId] : []),
      ...(snapshot.priorLinks ?? []).map((link) => link.planWorkoutId),
    ]),
  ];

  // 1. Soft-unlink any active links currently on the affected activities or workouts.
  const unlinkConditions: Prisma.PlanWorkoutActivityLinkWhereInput[] = [];
  if (affectedActivityIds.length > 0) {
    unlinkConditions.push({ activityId: { in: affectedActivityIds } });
  }
  if (affectedWorkoutIds.length > 0) {
    unlinkConditions.push({ planWorkoutId: { in: affectedWorkoutIds } });
  }
  if (unlinkConditions.length > 0) {
    await args.prisma.planWorkoutActivityLink.updateMany({
      where: { unlinkedAt: null, OR: unlinkConditions },
      data: { unlinkedAt: now },
    });
  }

  // 2. Reactivate (or recreate) the exact pre-execution links.
  for (const link of snapshot.priorLinks ?? []) {
    const reactivated = await args.prisma.planWorkoutActivityLink.updateMany({
      where: { id: link.id },
      data: { unlinkedAt: null },
    });
    if (reactivated.count === 0) {
      await args.prisma.planWorkoutActivityLink.create({
        data: {
          planId: link.planId,
          planWorkoutId: link.planWorkoutId,
          activityId: link.activityId,
          source: link.source,
          role: link.role,
          autoMarkedWorkoutDone: link.autoMarkedWorkoutDone,
          linkedAt: new Date(link.linkedAt),
          unlinkedAt: null,
        },
      });
    }
  }

  // 3. Restore affected PlanWorkout completion status and completedAt.
  for (const workout of snapshot.priorWorkouts ?? []) {
    await args.prisma.planWorkout.updateMany({
      where: { id: workout.workoutId, userId: args.userId },
      data: {
        status: workout.status,
        completedAt: workout.completedAt ? new Date(workout.completedAt) : null,
      },
    });
  }

  // 4. Restore PlanActivityMatchState rows.
  const matchRepo = (
    args.prisma as unknown as {
      planActivityMatchState?: {
        upsert: (q: unknown) => Promise<unknown>;
        deleteMany: (q: unknown) => Promise<unknown>;
      };
    }
  ).planActivityMatchState;
  if (matchRepo) {
    for (const ms of snapshot.priorMatchStates ?? []) {
      if (ms.exists && ms.outcome) {
        await matchRepo.upsert({
          where: { activityId: ms.activityId },
          create: {
            activityId: ms.activityId,
            userId: args.userId,
            outcome: ms.outcome,
            reason: ms.reason ?? null,
            candidateWorkoutIds: ms.candidateWorkoutIds ?? [],
            suppressedAt: ms.suppressedAt ? new Date(ms.suppressedAt) : null,
          },
          update: {
            outcome: ms.outcome,
            reason: ms.reason ?? null,
            candidateWorkoutIds: ms.candidateWorkoutIds ?? [],
            suppressedAt: ms.suppressedAt ? new Date(ms.suppressedAt) : null,
          },
        });
      } else {
        await matchRepo.deleteMany({
          where: { activityId: ms.activityId, userId: args.userId },
        });
      }
    }
  }
}
