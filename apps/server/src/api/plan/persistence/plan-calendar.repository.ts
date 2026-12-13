import { Injectable } from '@nestjs/common';
import type { PlanDb } from './plan-db';
import { scheduledReplacementReservationWhere } from './plan.repository';

const successor = {
  select: {
    userId: true,
    status: true,
    startDate: true,
    scheduledActivationAt: true,
    activationBlockedAt: true,
  },
} as const;

const calendarSelect = {
  id: true,
  name: true,
  planId: true,
  status: true,
  scheduledDate: true,
  plannedDurationSeconds: true,
  plan: {
    select: {
      ...successor.select,
      supersedes: { select: { userId: true, status: true } },
      supersededBy: successor,
    },
  },
} as const;

@Injectable()
export class PlanCalendarRepository {
  otherWorkouts(
    userId: string,
    planId: string,
    dates: string[],
    range: { from: string; until: string } | undefined,
    tx: PlanDb,
  ) {
    return tx.planWorkout.findMany({
      where: {
        userId,
        OR: [{ planId: null }, { planId: { not: planId } }],
        AND: [
          {
            OR: [
              {
                scheduledDate: {
                  in: dates.map((d) => new Date(`${d}T00:00:00Z`)),
                },
              },
              ...(range
                ? [
                    {
                      scheduledDate: {
                        gte: new Date(`${range.from}T00:00:00Z`),
                        lte: new Date(`${range.until}T00:00:00Z`),
                      },
                    },
                  ]
                : []),
            ],
          },
        ],
      },
      select: calendarSelect,
    });
  }
  changedDates(userId: string, ids: string[], tx: PlanDb) {
    return tx.planWorkout.findMany({
      where: { userId, id: { in: ids } },
      select: { scheduledDate: true },
    });
  }
  workoutsOnDates(userId: string, dates: string[], tx: PlanDb) {
    return tx.planWorkout.findMany({
      where: {
        userId,
        scheduledDate: { in: dates.map((d) => new Date(`${d}T00:00:00Z`)) },
      },
      select: calendarSelect,
    });
  }
  activePlans(userId: string, excludePlanId: string | undefined, tx: PlanDb) {
    return tx.plan.findMany({
      where: {
        userId,
        OR: [
          { status: { in: ['ACTIVE', 'PAUSED'] } },
          scheduledReplacementReservationWhere(userId),
        ],
        ...(excludePlanId ? { id: { not: excludePlanId } } : {}),
      },
      select: {
        id: true,
        userId: true,
        startDate: true,
        endDate: true,
        planningMode: true,
        periodWeeks: true,
        generationMetadata: true,
        supersededBy: successor,
      },
    });
  }
}
