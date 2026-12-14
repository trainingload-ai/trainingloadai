import type { PrismaClient } from '@prisma/client';

// The compatibility create endpoint now appends to the primary plan. Only
// historical, unattached rows can still exercise the planId: null paths.
export function seedLegacyWorkout(
  prisma: PrismaClient,
  {
    userId = 'user',
    scheduledDate,
    name,
    text = 'Easy session',
    durationSeconds = 1800,
  }: {
    userId?: string;
    scheduledDate: string;
    name?: string;
    text?: string;
    durationSeconds?: number | null;
  },
) {
  return prisma.planWorkout.create({
    data: {
      userId,
      planId: null,
      dayOffset: 0,
      scheduledDate: new Date(`${scheduledDate}T00:00:00Z`),
      sportType: 'RUN',
      name,
      text,
      structureKind: 'FREEFORM',
      plannedDurationSeconds: durationSeconds,
    },
  });
}
