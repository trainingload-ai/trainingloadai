export const SERVER_ERROR_REPORTER = Symbol('SERVER_ERROR_REPORTER');

export type ServerErrorReportSource =
  | 'http_exception'
  | 'unhandled_exception'
  | 'business_exception'
  | 'worker_dead'
  | 'worker_fatal';

export type ServerErrorReportContext = {
  source: ServerErrorReportSource;
  requestId?: string;
  route?: string;
  method?: string;
  statusCode?: number;
  errorCode?: string;
  workerName?: string;
  provider?: string;
  userId?: string;
  jobId?: string;
  batchId?: string;
  itemId?: string;
  eventType?: string;
  attempts?: number;
  maxAttempts?: number;
};

export interface ServerErrorReporterPort {
  captureException(error: unknown, context: ServerErrorReportContext): void;
  flush?(timeoutMs?: number): Promise<void>;
}

export const NOOP_SERVER_ERROR_REPORTER: ServerErrorReporterPort = {
  captureException() {},
};

export function reportServerErrorSafely(
  reporter: ServerErrorReporterPort | undefined,
  error: unknown,
  context: ServerErrorReportContext,
): void {
  if (!reporter) return;
  try {
    reporter.captureException(error, context);
  } catch {
    // Error reporting must never interfere with exception filters or workers.
  }
}
