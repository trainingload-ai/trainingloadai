import { extractPrismaConnectorPostgresCode } from './prisma-transaction-errors';

export const HASHTEXT_ADVISORY_XACT_LOCK_SQL =
  'SELECT pg_advisory_xact_lock(hashtext($1))::text AS lock';

const registeredKey = `
    (hashtextextended('trainingload:advisory:v1:' || $1::text, 0) & 4611686018427387903::bigint)
    | 4611686018427387904::bigint`;

export const REGISTERED_ADVISORY_XACT_LOCK_SQL = `SELECT pg_advisory_xact_lock(${registeredKey}
  )::text AS lock`;

// CASE enforces legacy-first acquisition. A false result requires a retry in
// the same transaction or a rollback to release a partially acquired pair.
export const TRY_HASHTEXT_ADVISORY_XACT_LOCK_SQL = `
  SELECT CASE WHEN pg_try_advisory_xact_lock(hashtext($1))
    THEN pg_try_advisory_xact_lock(${registeredKey})
    ELSE false
  END AS locked`;

type AdvisoryLockClient = {
  $executeRawUnsafe?: (...args: unknown[]) => Promise<unknown>;
  $queryRawUnsafe?: (...args: unknown[]) => Promise<unknown>;
};

/**
 * Keep each existing lock group and its existing order. Acquire the legacy
 * signed 32-bit key first, then its registered bigint key. The registered
 * range has bit 62 set and cannot alias any sign-extended legacy hashtext key.
 */
export async function acquireHashtextAdvisoryXactLock(
  client: AdvisoryLockClient,
  key: string,
): Promise<void> {
  const execute = client.$executeRawUnsafe ?? client.$queryRawUnsafe;
  if (!execute) return;
  await execute.call(client, HASHTEXT_ADVISORY_XACT_LOCK_SQL, key);
  await execute.call(client, REGISTERED_ADVISORY_XACT_LOCK_SQL, key);
}

const MAX_ERROR_CAUSE_DEPTH = 8;

export function isLockNotAvailable(error: unknown): boolean {
  const visited = new Set<unknown>();
  let current: unknown = error;
  for (let depth = 0; depth < MAX_ERROR_CAUSE_DEPTH; depth += 1) {
    if (!current || typeof current !== 'object' || visited.has(current)) {
      return false;
    }
    visited.add(current);
    const candidate = current as {
      code?: unknown;
      meta?: { code?: unknown } | unknown;
      cause?: unknown;
    };
    if (candidate.code === '55P03') return true;
    if (
      candidate.code === 'P2010' &&
      candidate.meta &&
      typeof candidate.meta === 'object' &&
      (candidate.meta as { code?: unknown }).code === '55P03'
    ) {
      return true;
    }
    if (extractPrismaConnectorPostgresCode(candidate) === '55P03') {
      return true;
    }
    current = candidate.cause;
  }
  return false;
}
