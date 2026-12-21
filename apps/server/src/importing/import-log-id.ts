import { createHash } from 'node:crypto';

/** Correlate log entries without copying provider or file identifiers into logs. */
export function importLogId(value: string | null | undefined) {
  if (value == null) return undefined;
  return `uid:${createHash('sha256').update(String(value)).digest('hex').slice(0, 12)}`;
}

export function importErrorId(error: unknown) {
  return importLogId(error instanceof Error ? error.message : String(error));
}
