import { createHash } from 'node:crypto';

/** Correlate log entries without copying provider or file identifiers into logs. */
export function importLogId(value: string | null | undefined) {
  if (value == null) return undefined;
  return `uid:${createHash('sha256').update(String(value)).digest('hex').slice(0, 12)}`;
}

export function importErrorId(error: unknown) {
  return importLogId(error instanceof Error ? error.message : String(error));
}

export function importLogCode(code?: string) {
  return code && /^[A-Z_]{1,64}$/.test(code) ? code : importLogId(code);
}

/** Never forward an original provider exception, stack or cause to telemetry. */
export function importReportError(message: string) {
  const error = new Error(`Import failed errorId=${importLogId(message)}`);
  delete error.stack;
  return error;
}
