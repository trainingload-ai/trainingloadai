import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { planDb, type PlanDb } from './plan-db';

// A single anchor for calendar edits and imported workouts, anchored to the athlete's local date when known.
export async function insertPrimaryPlanIfAbsent(
  tx: PlanDb,
  userId: string,
  now: Date,
  options?: {
    startDateYmd?: string | null;
    activationTimezone?: string | null;
  },
) {
  const id = `plan_${randomUUID().replace(/-/g, '')}`;
  const anchorYmd = options?.startDateYmd ?? null;
  const activationTimezone = options?.activationTimezone ?? null;
  await tx.$executeRaw`
    INSERT INTO "t_plan" (
      "id", "created_at", "updated_at", "user_id", "title",
      "source_type", "status", "planning_mode", "period_weeks",
      "start_date", "end_date", "activated_at", "activation_timezone"
    )
    SELECT ${id}, instant, instant, ${userId}, 'Training Plan',
           'AI', 'ACTIVE', 'ROLLING', NULL,
           COALESCE(${anchorYmd}::date, instant::date), NULL, instant,
           ${activationTimezone}
    FROM (SELECT ${now}::timestamptz AT TIME ZONE 'UTC' AS instant) AS anchor
    ON CONFLICT ("user_id") DO NOTHING
  `;
}

export function scheduledReplacementReservationWhere(
  userId: string,
  exceptSourcePlanId?: string,
): Prisma.PlanWhereInput {
  return {
    userId,
    status: 'SCHEDULED',
    activationBlockedAt: null,
    scheduledActivationAt: { not: null },
    supersedes: {
      userId,
      ...(exceptSourcePlanId ? { id: { not: exceptSourcePlanId } } : {}),
      status: { in: ['ACTIVE', 'PAUSED', 'COMPLETED'] },
    },
  };
}

export function scheduledReplacementCutoff(
  userId: string,
  successor: {
    userId: string;
    status: string;
    startDate: Date | null;
    scheduledActivationAt: Date | null;
    activationBlockedAt: Date | null;
  } | null,
): string | null {
  if (
    successor?.userId !== userId ||
    successor.status !== 'SCHEDULED' ||
    successor.activationBlockedAt ||
    !successor.scheduledActivationAt
  ) {
    return null;
  }
  return successor.startDate?.toISOString().slice(0, 10) ?? null;
}

@Injectable()
export class PlanRepository {
  constructor(private readonly prisma: PrismaService) {}

  private db(tx?: PlanDb) {
    return planDb(this.prisma, tx);
  }

  findUnique<T extends Prisma.PlanFindUniqueArgs>(
    args: Prisma.SelectSubset<T, Prisma.PlanFindUniqueArgs>,
    tx?: PlanDb,
  ) {
    return this.db(tx).plan.findUnique(args);
  }

  findFirst<T extends Prisma.PlanFindFirstArgs>(
    args: Prisma.SelectSubset<T, Prisma.PlanFindFirstArgs>,
    tx?: PlanDb,
  ) {
    return this.db(tx).plan.findFirst(args);
  }

  findMany<T extends Prisma.PlanFindManyArgs>(
    args?: Prisma.SelectSubset<T, Prisma.PlanFindManyArgs>,
    tx?: PlanDb,
  ) {
    return this.db(tx).plan.findMany(args);
  }

  create<T extends Prisma.PlanCreateArgs>(
    args: Prisma.SelectSubset<T, Prisma.PlanCreateArgs>,
    tx?: PlanDb,
  ) {
    return this.db(tx).plan.create(args);
  }

  update<T extends Prisma.PlanUpdateArgs>(
    args: Prisma.SelectSubset<T, Prisma.PlanUpdateArgs>,
    tx?: PlanDb,
  ) {
    return this.db(tx).plan.update(args);
  }

  delete<T extends Prisma.PlanDeleteArgs>(
    args: Prisma.SelectSubset<T, Prisma.PlanDeleteArgs>,
    tx?: PlanDb,
  ) {
    return this.db(tx).plan.delete(args);
  }

  count<T extends Prisma.PlanCountArgs>(
    args?: Prisma.Subset<T, Prisma.PlanCountArgs>,
    tx?: PlanDb,
  ) {
    return this.db(tx).plan.count(args);
  }

  findActiveForUser<T extends Prisma.PlanSelect>(
    userId: string,
    select?: Prisma.Subset<T, Prisma.PlanSelect>,
    tx?: PlanDb,
  ) {
    if (select) {
      return this.db(tx).plan.findFirst({
        where: { userId, status: 'ACTIVE' },
        select,
      });
    }
    return this.db(tx).plan.findFirst({
      where: { userId, status: 'ACTIVE' },
    });
  }

  countActive() {
    return this.prisma.plan.count({ where: { status: 'ACTIVE' } });
  }

  countCreatedBetween(start: Date, end: Date) {
    return this.prisma.plan.count({
      where: { createdAt: { gte: start, lt: end } },
    });
  }
}
