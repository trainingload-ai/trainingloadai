import type { Prisma } from '@prisma/client';

type FitnessLockClient =
  | Prisma.TransactionClient
  | {
      $queryRaw?: Prisma.TransactionClient['$queryRaw'];
      $executeRawUnsafe?: (...args: unknown[]) => Promise<unknown>;
    };

export async function lockFitnessUser(tx: FitnessLockClient, userId: string) {
  // The exact namespace is shared with the publication triggers in the migration.
  if (typeof tx.$queryRaw === 'function') {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'fitness:' + userId}, 0))::text`;
    return;
  }
  const execute = (
    tx as { $executeRawUnsafe?: (...args: unknown[]) => Promise<unknown> }
  ).$executeRawUnsafe;
  if (typeof execute === 'function') {
    await execute.call(
      tx,
      'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))::text',
      `fitness:${userId}`,
    );
  }
}
