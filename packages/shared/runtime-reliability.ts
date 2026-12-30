type ErrorLike = {
  name?: unknown;
  status?: unknown;
  statusCode?: unknown;
};

export type ApiEnvelope<T> = {
  code?: number;
  error_code?: string;
  errorCode?: string;
  message?: string;
  data?: T;
};

/** Empty 204-style bodies are valid; every non-empty body must be an object envelope. */
export function parseApiEnvelopeText<T>(raw: string): ApiEnvelope<T> | null {
  if (!raw.trim()) return {};

  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as ApiEnvelope<T>)
      : null;
  } catch {
    return null;
  }
}

export function errorHttpStatus(error: unknown): number | null {
  if (!error || typeof error !== "object") return null;
  const candidate = error as ErrorLike;
  const value = candidate.status ?? candidate.statusCode;
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 400 &&
    value <= 599
    ? value
    : null;
}

export function isAbortError(error: unknown): boolean {
  return Boolean(
    error &&
    typeof error === "object" &&
    (error as ErrorLike).name === "AbortError",
  );
}

/** Retry one transient query failure, but never retry cancellation or permanent 4xx failures. */
export function shouldRetryTransientQuery(
  failureCount: number,
  error: unknown,
  maxRetries = 1,
): boolean {
  if (failureCount >= maxRetries || isAbortError(error)) return false;

  const status = errorHttpStatus(error);
  if (status == null) return true;

  return status === 408 || status === 425 || status === 429 || status >= 500;
}

// Charts share a small FIFO per client. Never queue writes, session recovery
// or navigation behind dashboard reads. Start the deadline only after admission.
const chartQueue = new Set<() => void>();
let activeCharts = 0;
const maxActiveCharts = 4;

function startChartRead() {
  if (activeCharts >= maxActiveCharts) return;
  const next = chartQueue.values().next().value;
  if (!next) return;
  chartQueue.delete(next);
  next();
}

export function runChartRead<T>(
  signal: AbortSignal | null | undefined,
  read: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  timeoutError: () => Error,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let controller: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function finish() {
      signal?.removeEventListener("abort", cancel);
      clearTimeout(timer);
      chartQueue.delete(start);
      if (controller) {
        controller = undefined;
        activeCharts--;
        startChartRead();
      }
    }

    function cancel() {
      reject(
        signal?.reason ??
          Object.assign(new Error("Cancelled"), { name: "AbortError" }),
      );
      controller?.abort();
      finish();
    }

    async function start() {
      activeCharts++;
      controller = new AbortController();
      timer = setTimeout(() => {
        reject(timeoutError());
        controller?.abort();
        finish();
      }, timeoutMs);
      try {
        resolve(await read(controller.signal));
      } catch (error) {
        reject(error);
      } finally {
        finish();
      }
    }

    if (signal?.aborted) return cancel();
    signal?.addEventListener("abort", cancel, { once: true });
    chartQueue.add(start);
    startChartRead();
  });
}
