import { type Prisma } from '@prisma/client';
import { addCalendarDays } from '@shared/plan-calendar';
import { workoutDates } from './training-review.query';
import {
  projectLoadAlternatives,
  type AlternativeRequest,
} from '@/training-load/load-alternatives';
import { PMC_ALGORITHM_VERSION } from '@/training-load/pmc-formula';

export async function readProjection(
  db: Prisma.TransactionClient,
  userId: string,
  input: AlternativeRequest,
) {
  const primary = await db.plan.findFirst({
    where: { userId, status: 'ACTIVE' },
    select: { id: true, startDate: true },
  });
  const range = {
    from: addCalendarDays(input.asOf, 1),
    through: addCalendarDays(input.asOf, input.horizon),
  };
  const rows = await db.planWorkout.findMany({
    where: {
      userId,
      status: { in: ['PLANNED', 'IN_PROGRESS'] },
      OR: [{ planId: null }, ...(primary ? [{ planId: primary.id }] : [])],
      AND: [workoutDates(primary, range)],
    },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      planId: true,
      scheduledDate: true,
      dayOffset: true,
      estimatedLoad: true,
    },
  });
  const seed = await db.pMCData.findFirst({
    where: { userId, date: new Date(input.asOf) },
    select: { CTL: true, ATL: true, version: true },
  });
  const state =
    seed?.version === PMC_ALGORITHM_VERSION &&
    Number.isFinite(seed.CTL) &&
    Number.isFinite(seed.ATL)
      ? { ctl: seed.CTL, atl: seed.ATL }
      : null;
  return projectLoadAlternatives(
    state,
    rows.map((row) => ({
      itemId: (row.planId ? 'workout:' : 'independent:') + row.id,
      date:
        row.scheduledDate?.toISOString().slice(0, 10) ??
        addCalendarDays(
          primary!.startDate!.toISOString().slice(0, 10),
          row.dayOffset,
        ),
      load: row.estimatedLoad,
    })),
    input,
  );
}
