type PrismaLikeError = {
  code?: unknown;
  meta?: unknown;
  name?: unknown;
  message?: unknown;
};

export const MAX_SERIALIZABLE_ATTEMPTS = 3;

const CONNECTOR_DIAGNOSTIC_MARKER = 'Error occurred during query execution:';
const CONNECTOR_POSTGRES_CODE_RE =
  /^ConnectorError\(ConnectorError \{\s*user_facing_error: None,\s*kind: QueryError\(PostgresError \{\s*code: "([0-9A-Z]{5})",/;

/**
 * Prisma 6 can expose a PostgreSQL error as PrismaClientUnknownRequestError
 * without structured metadata. Extract the SQLSTATE only from the connector
 * diagnostic tail, never from query arguments or generic Error messages.
 */
export function extractPrismaConnectorPostgresCode(
  error: unknown,
): string | null {
  if (!error || typeof error !== 'object') return null;
  const candidate = error as PrismaLikeError;
  if (
    candidate.name !== 'PrismaClientUnknownRequestError' ||
    typeof candidate.message !== 'string'
  ) {
    return null;
  }
  const diagnosticAt = candidate.message.lastIndexOf(
    CONNECTOR_DIAGNOSTIC_MARKER,
  );
  if (diagnosticAt < 0) return null;
  const diagnostic = candidate.message
    .slice(diagnosticAt + CONNECTOR_DIAGNOSTIC_MARKER.length)
    .trimStart();
  const match = CONNECTOR_POSTGRES_CODE_RE.exec(diagnostic);
  return match ? match[1] : null;
}

/**
 * Prisma normally maps a Serializable conflict to P2034. Conflicts raised by
 * an explicit $queryRaw lock can instead be wrapped as P2010 with PostgreSQL's
 * SQLSTATE 40001 in meta.code, so both shapes must enter the same retry path.
 */
export function isPrismaSerializableConflict(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as PrismaLikeError;
  if (
    candidate.code === 'P2034' ||
    candidate.code === '40001' ||
    candidate.code === '40P01'
  )
    return true;
  if (
    candidate.code === 'P2010' &&
    candidate.meta &&
    typeof candidate.meta === 'object'
  ) {
    return ['40001', '40P01'].includes(
      String((candidate.meta as { code?: unknown }).code),
    );
  }
  const connectorCode = extractPrismaConnectorPostgresCode(error);
  return connectorCode === '40001' || connectorCode === '40P01';
}

/** Bounded exponential backoff plus jitter for SERIALIZABLE retries. */
export function serializableRetryDelayMs(attempt: number): number {
  const backoffMs = Math.min(80, 20 * 2 ** Math.max(0, attempt - 1));
  const jitterMs = Math.floor(Math.random() * 20);
  return backoffMs + jitterMs;
}

export async function withSerializableRetry<T>(
  work: () => Promise<T>,
  options?: {
    maxAttempts?: number;
    wait?: (attempt: number) => Promise<void>;
  },
): Promise<T> {
  const maxAttempts = options?.maxAttempts ?? MAX_SERIALIZABLE_ATTEMPTS;
  const wait =
    options?.wait ??
    (async (attempt: number) => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, serializableRetryDelayMs(attempt));
      });
    });

  let attempt = 0;
  while (true) {
    try {
      return await work();
    } catch (error) {
      if (!isPrismaSerializableConflict(error) || ++attempt >= maxAttempts) {
        throw error;
      }
      await wait(attempt);
    }
  }
}
