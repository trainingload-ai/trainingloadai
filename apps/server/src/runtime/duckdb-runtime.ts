type DuckDBModule = typeof import('@duckdb/node-api');

export const DEFAULT_DUCKDB_MEMORY_LIMIT = '256MB';
export const DEFAULT_DUCKDB_THREADS = '2';

let duckDBModulePromise: Promise<DuckDBModule> | undefined;

/** Load the native DuckDB binding only when a Parquet operation needs it. */
export function loadDuckDBModule(): Promise<DuckDBModule> {
  duckDBModulePromise ??= import('@duckdb/node-api');
  return duckDBModulePromise;
}

/** Explicit bounded DuckDB memory and thread caps to prevent native heap OOM. */
export function defaultDuckDBOptions(
  overrides?: Record<string, string>,
): Record<string, string> {
  return {
    memory_limit: DEFAULT_DUCKDB_MEMORY_LIMIT,
    threads: DEFAULT_DUCKDB_THREADS,
    ...overrides,
  };
}

/** Create an in-memory DuckDB instance with explicit memory_limit and threads. */
export async function createBoundedDuckDBInstance(
  overrides?: Record<string, string>,
) {
  const { DuckDBInstance } = await loadDuckDBModule();
  return DuckDBInstance.create(':memory:', defaultDuckDBOptions(overrides));
}
