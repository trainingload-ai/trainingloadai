import { Injectable } from '@nestjs/common';
import type { Prisma, ThirdPartyProvider } from '@prisma/client';
import type { PlanDb } from './plan-db';
import { CompetitionQueryService } from '@/api/competition/application/competition-query.service';

export const sourceWorkoutDetailInclude = {
  steps: {
    where: { parentId: null },
    orderBy: { orderIndex: 'asc' as const },
    include: { children: { orderBy: { orderIndex: 'asc' as const } } },
  },
  strengthExercises: {
    orderBy: { orderIndex: 'asc' as const },
    include: { setGroups: { orderBy: { orderIndex: 'asc' as const } } },
  },
  links: { where: { unlinkedAt: null } },
} satisfies Prisma.PlanWorkoutInclude;

export const sourceInclude = {
  supersededBy: { select: { id: true, status: true, startDate: true } },
  workouts: {
    orderBy: [{ dayOffset: 'asc' }, { sessionIndex: 'asc' }, { id: 'asc' }],
    include: sourceWorkoutDetailInclude,
  },
} satisfies Prisma.PlanInclude;
export type Source = Prisma.PlanGetPayload<{ include: typeof sourceInclude }>;

export type DraftSourceWorkoutScalar = {
  id: string;
  planId: string | null;
  scheduledDate: Date | null;
  dayOffset: number;
  sessionIndex: number;
  status: string;
  sportType: string;
  estimatedLoad: number | null;
  revision: number;
  origin?: 'TRAININGLOADAI' | 'EXTERNAL_AI' | 'THIRD_PARTY' | null;
  sourceProvider?: ThirdPartyProvider | null;
  createdAt: Date;
  updatedAt: Date;
  links: Array<{ id: string }>;
};

export type DraftSourcePlan = {
  id: string;
  userId: string;
  status: string;
  planningMode: string;
  startDate: Date | null;
  generationMetadata: Prisma.JsonValue | null;
  activationTimezone: string | null;
  supersededBy: { id: string; status: string; startDate: Date | null } | null;
  workouts: Array<DraftSourceWorkoutScalar | Source['workouts'][number]>;
};

@Injectable()
export class PlanStartRepository {
  constructor(private readonly competitionQuery: CompetitionQueryService) {}

  async calendarDateContext(userId: string, from: Date, to: Date, tx: PlanDb) {
    const [markers, competitions] = await Promise.all([
      tx.calendarDayMarker.findMany({
        where: { userId, date: { gte: from, lte: to } },
        orderBy: { date: 'asc' },
        select: {
          id: true,
          date: true,
          type: true,
          note: true,
          updatedAt: true,
        },
      }),
      this.competitionQuery.findCalendarDateContextEvents(userId, from, to, tx),
    ]);
    return { markers, competitions };
  }
  async source(
    planId: string,
    tx: PlanDb,
    window?: { from: string; to: string },
  ) {
    const scalar = window
      ? await tx.plan.findUnique({
          where: { id: planId },
          select: { planningMode: true },
        })
      : null;
    return tx.plan.findUnique({
      where: { id: planId },
      include:
        scalar?.planningMode === 'ROLLING' && window
          ? {
              ...sourceInclude,
              workouts: {
                ...sourceInclude.workouts,
                where: {
                  scheduledDate: {
                    gte: new Date(window.from),
                    lte: new Date(window.to),
                  },
                },
              },
            }
          : sourceInclude,
    });
  }

  /**
   * Lightweight plan reader for calendar drafts: loads scalar workout metadata
   * (optionally bounded to a date window) and fetches full step/strength trees
   * only for the explicitly requested workout IDs.
   */
  async sourceWorkoutsForDraft(
    planId: string,
    tx: PlanDb,
    options?: {
      fullWorkoutIds?: string[];
      window?: { from: string; to: string };
      includeLinks?: boolean;
    },
  ): Promise<DraftSourcePlan | null> {
    const fullIds = [...new Set((options?.fullWorkoutIds ?? []).filter(Boolean))];
    const whereWorkouts: Prisma.PlanWorkoutWhereInput = options?.window
      ? {
          OR: [
            {
              scheduledDate: {
                gte: new Date(`${options.window.from}T00:00:00.000Z`),
                lte: new Date(`${options.window.to}T23:59:59.999Z`),
              },
            },
            ...(fullIds.length ? [{ id: { in: fullIds } }] : []),
          ],
        }
      : {};

    const plan = await tx.plan.findUnique({
      where: { id: planId },
      select: {
        id: true,
        userId: true,
        status: true,
        planningMode: true,
        startDate: true,
        generationMetadata: true,
        activationTimezone: true,
        supersededBy: { select: { id: true, status: true, startDate: true } },
        workouts: {
          where: whereWorkouts,
          orderBy: [{ dayOffset: 'asc' }, { sessionIndex: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            planId: true,
            scheduledDate: true,
            dayOffset: true,
            sessionIndex: true,
            status: true,
            sportType: true,
            estimatedLoad: true,
            revision: true,
            origin: true,
            sourceProvider: true,
            createdAt: true,
            updatedAt: true,
            ...(options?.includeLinks
              ? { links: { where: { unlinkedAt: null }, select: { id: true } } }
              : {}),
          },
        },
      },
    });
    if (!plan) return null;

    if (!fullIds.length) {
      return {
        ...plan,
        workouts: plan.workouts.map((w) => ({
          ...w,
          links: 'links' in w && Array.isArray(w.links) ? w.links : [],
        })),
      };
    }

    const fullWorkouts = await tx.planWorkout.findMany({
      where: { planId, id: { in: fullIds } },
      include: sourceWorkoutDetailInclude,
    });
    const fullById = new Map(fullWorkouts.map((w) => [w.id, w] as const));

    return {
      ...plan,
      workouts: plan.workouts.map(
        (w) =>
          fullById.get(w.id) ?? {
            ...w,
            links: 'links' in w && Array.isArray(w.links) ? w.links : [],
          },
      ),
    };
  }

  async loadFullWorkoutsByIds(
    planId: string,
    workoutIds: string[],
    tx: PlanDb,
  ): Promise<Source['workouts']> {
    const ids = [...new Set(workoutIds.filter(Boolean))];
    if (!ids.length) return [];
    return tx.planWorkout.findMany({
      where: { planId, id: { in: ids } },
      include: sourceWorkoutDetailInclude,
    });
  }
  findPlan<T extends Prisma.PlanFindFirstArgs>(
    tx: PlanDb,
    args: Prisma.SelectSubset<T, Prisma.PlanFindFirstArgs>,
  ) {
    return tx.plan.findFirst(args);
  }

  updatePlan<T extends Prisma.PlanUpdateArgs>(
    tx: PlanDb,
    args: Prisma.SelectSubset<T, Prisma.PlanUpdateArgs>,
  ) {
    return tx.plan.update(args);
  }

  findWorkout<T extends Prisma.PlanWorkoutFindFirstArgs>(
    tx: PlanDb,
    args: Prisma.SelectSubset<T, Prisma.PlanWorkoutFindFirstArgs>,
  ) {
    return tx.planWorkout.findFirst(args);
  }

  findWorkouts<T extends Prisma.PlanWorkoutFindManyArgs>(
    tx: PlanDb,
    args: Prisma.SelectSubset<T, Prisma.PlanWorkoutFindManyArgs>,
  ) {
    return tx.planWorkout.findMany(args);
  }

  countWorkouts<T extends Prisma.PlanWorkoutCountArgs>(
    tx: PlanDb,
    args: Prisma.Subset<T, Prisma.PlanWorkoutCountArgs>,
  ) {
    return tx.planWorkout.count(args);
  }

  async lastSessionIndex(
    tx: PlanDb,
    planId: string,
    userId: string,
    dayOffset: number,
  ) {
    const { _max } = await tx.planWorkout.aggregate({
      where: { planId, userId, dayOffset },
      _max: { sessionIndex: true },
    });
    return _max.sessionIndex ?? 0;
  }

  async readback(
    planId: string,
    tx: PlanDb,
    window?: { from: string; to: string },
  ) {
    const plan = await this.source(planId, tx, window);
    if (!plan) throw new Error('Plan readback failed');
    return plan;
  }
  appliedStart(userId: string, planId: string, sid: string, tx: PlanDb) {
    return tx.planProposalPreview.findFirst({
      where: {
        userId,
        sourcePlanId: planId,
        mode: 'START',
        appliedAt: { not: null },
        proposal: { path: ['binding', 'sid'], equals: sid },
      },
      select: { id: true },
    });
  }
  calendar(
    userId: string,
    planId: string,
    since: Date,
    until: Date,
    tx: PlanDb,
  ) {
    return tx.planWorkout.findMany({
      where: {
        userId,
        OR: [{ planId: null }, { planId: { not: planId } }],
        scheduledDate: { gte: since, lte: until },
      },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        revision: true,
        status: true,
        scheduledDate: true,
        plannedDurationSeconds: true,
        plannedSessionRpe: true,
        plan: {
          select: {
            status: true,
            startDate: true,
            endDate: true,
            generationMetadata: true,
            supersededBy: { select: { status: true, startDate: true } },
          },
        },
      },
    });
  }
}
