import type { Prisma } from '@prisma/client';

export type PlanWorkoutChangeSource =
  | 'external_import'
  | 'garmin_schedule_import'
  | 'third_party_plan_import'
  | 'zones_updated';

/** Read the current committed revision. Consumers compare their own acknowledged counter. */
export function readPlanWorkoutChange(
  db: Pick<Prisma.TransactionClient, 'planWorkoutChangeRevision'>,
  userId: string,
) {
  return db.planWorkoutChangeRevision.findUnique({ where: { userId } });
}

/** Bump the committed outbound change revision (e.g. after zone/threshold updates). */
export async function recordPlanWorkoutChangeRevision(
  db: Partial<Pick<Prisma.TransactionClient, '$executeRaw'>>,
  userId: string,
  source: string,
  calendarVersion: string | null = null,
) {
  if (typeof db.$executeRaw !== 'function') return;
  await db.$executeRaw`SELECT record_plan_workout_change_revision(${userId}, ${source}, ${calendarVersion}::text)`;
}

/** Carry provider origin through the canonical write transaction and its triggers. */
export async function setPlanWorkoutChangeSource(
  tx: Prisma.TransactionClient,
  source: PlanWorkoutChangeSource,
) {
  await tx.$queryRaw`SELECT set_config('trainingload.plan_workout_change_source', ${source}, true)`;
}
