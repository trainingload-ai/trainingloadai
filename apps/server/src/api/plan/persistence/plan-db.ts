import type { PrismaService } from '@/prisma/prisma.service';
import type { PrismaClientSlice, PrismaTx } from '@/prisma/prisma-db';

export type PlanDb = PrismaTx;

export function planDb(prisma: PrismaService, tx?: PlanDb): PrismaService {
  return (tx ?? prisma) as PrismaService;
}

export function planWorkoutDelegate(
  client: PrismaClientSlice<'planWorkout'>,
) {
  return client.planWorkout;
}

export function planWorkoutExternalMappingDelegate(
  client: PrismaClientSlice<'planWorkoutExternalMapping'>,
) {
  return client.planWorkoutExternalMapping;
}
