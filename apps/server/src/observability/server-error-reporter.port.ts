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
  captureException(
    error: unknown,
    context: ServerErrorReportContext,
  ): void | Promise<void>;
  flush?(timeoutMs?: number): Promise<void>;
}

export const NOOP_SERVER_ERROR_REPORTER: ServerErrorReporterPort = {
  captureException() {},
};

const reportedErrors = new WeakSet<object>();

export function reportServerErrorSafely(
  reporter: ServerErrorReporterPort | undefined,
  error: unknown,
  context: ServerErrorReportContext,
): void {
  if (!reporter) return;
  if (error && typeof error === 'object') {
    if (reportedErrors.has(error)) return;
    reportedErrors.add(error);
  }
  try {
    const result = reporter.captureException(error, context);
    if (
      result &&
      typeof (result as PromiseLike<unknown>).then === 'function'
    ) {
      void Promise.resolve(result).catch(() => undefined);
    }
  } catch {
    // Error reporting must never interfere with exception filters or workers.
  }
}
