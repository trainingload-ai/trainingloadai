import { isPublicDemoBrowser } from "@/public-demo/public-demo-runtime";
import type { PublicDemoCapability } from "@shared/public-demo-policy";

export type PublicDemoSessionUser = {
  id: string;
  name: string | null;
  email: string | null;
  emailVerified: boolean;
};

export type PublicDemoSessionData = {
  datasetVersion?: string | null;
  expiresAt?: string;
  readOnly?: boolean;
  subject?: string;
  capabilities?: readonly PublicDemoCapability[];
  user?: PublicDemoSessionUser | null;
};

export type PublicDemoSessionAttemptResult =
  | {
      ok: true;
      session: PublicDemoSessionData | null;
      generation: number;
    }
  | {
      ok: false;
      status: number;
      message: string;
      skippedByCooldown?: boolean;
      exhausted?: boolean;
    };

export type RequestPublicDemoSessionOptions = {
  /**
   * User-initiated retries and initial provider mounts bypass automatic failure
   * backoff so manual recovery works immediately while still coalescing with
   * any already in-flight request.
   */
  bypassCooldown?: boolean;
  signal?: AbortSignal;
};

export type RenewPublicDemoSessionOptions = {
  /**
   * Session generation observed before the failed 401 request was dispatched.
   * When the generation has already advanced, another caller renewed the cookie
   * while the request was in flight, so the caller can retry once immediately
   * without issuing another POST /api/public-demo/session.
   */
  failedGeneration?: number;
  signal?: AbortSignal;
};

const MAX_AUTO_CONSECUTIVE_FAILURES = 3;
const BASE_FAILURE_BACKOFF_MS = 2_000;
const MAX_FAILURE_BACKOFF_MS = 30_000;

type SessionListener = (result: PublicDemoSessionAttemptResult) => void;

type BrowserSingleFlightState = {
  inFlightRequest: Promise<PublicDemoSessionAttemptResult> | null;
  sessionGeneration: number;
  consecutiveFailures: number;
  cooldownUntil: number;
  lastFailureStatus: number;
  lastFailureMessage: string;
  listeners: Set<SessionListener>;
};

const BROWSER_STATE_KEY = Symbol.for(
  "trainingload.publicDemoBrowserSessionState",
);

function getBrowserState(): BrowserSingleFlightState {
  const host = globalThis as Record<PropertyKey, unknown>;
  let state = host[BROWSER_STATE_KEY] as BrowserSingleFlightState | undefined;
  if (!state) {
    state = {
      inFlightRequest: null,
      sessionGeneration: 0,
      consecutiveFailures: 0,
      cooldownUntil: 0,
      lastFailureStatus: 0,
      lastFailureMessage: "Demo session failed",
      listeners: new Set(),
    };
    host[BROWSER_STATE_KEY] = state;
  }
  return state;
}

function createAbortError(): Error {
  if (typeof DOMException !== "undefined") {
    return new DOMException("The operation was aborted.", "AbortError");
  }
  const error = new Error("The operation was aborted.");
  error.name = "AbortError";
  return error;
}

function awaitWithAbort<T>(
  promise: Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(createAbortError());

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(createAbortError());
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(
      MAX_FAILURE_BACKOFF_MS,
      Math.max(BASE_FAILURE_BACKOFF_MS, Math.round(seconds * 1_000)),
    );
  }
  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    const deltaMs = parsedDate - Date.now();
    if (deltaMs > 0) {
      return Math.min(
        MAX_FAILURE_BACKOFF_MS,
        Math.max(BASE_FAILURE_BACKOFF_MS, deltaMs),
      );
    }
  }
  return null;
}

function computeFailureBackoffMs(
  failures: number,
  retryAfterHeader: string | null,
): number {
  const hinted = parseRetryAfterMs(retryAfterHeader);
  if (hinted !== null) return hinted;
  const exponent = Math.max(0, failures - 1);
  return Math.min(
    MAX_FAILURE_BACKOFF_MS,
    BASE_FAILURE_BACKOFF_MS * 2 ** exponent,
  );
}

function notifyListeners(result: PublicDemoSessionAttemptResult) {
  for (const listener of getBrowserState().listeners) {
    try {
      listener(result);
    } catch {
      // Listener errors must never disrupt shared session renewal callers.
    }
  }
}

export function getPublicDemoSessionGeneration(): number {
  return getBrowserState().sessionGeneration;
}

export function subscribePublicDemoSession(
  listener: SessionListener,
): () => void {
  const { listeners } = getBrowserState();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Single-flight browser request for `POST /api/public-demo/session`.
 * Concurrent callers (PublicDemoProvider + concurrent 401 retries) share one
 * HTTP request and receive the same settled result without aborting each other.
 */
export function requestPublicDemoSession(
  options?: RequestPublicDemoSessionOptions,
): Promise<PublicDemoSessionAttemptResult> {
  if (!isPublicDemoBrowser()) {
    return Promise.resolve({
      ok: false,
      status: 404,
      message: "Not on Public Demo host",
    });
  }

  const state = getBrowserState();
  if (state.inFlightRequest) {
    return awaitWithAbort(state.inFlightRequest, options?.signal);
  }

  const bypassCooldown = options?.bypassCooldown === true;
  if (bypassCooldown) {
    state.consecutiveFailures = 0;
    state.cooldownUntil = 0;
  } else {
    const now = Date.now();
    const exhausted = state.consecutiveFailures >= MAX_AUTO_CONSECUTIVE_FAILURES;
    if (exhausted || now < state.cooldownUntil) {
      return Promise.resolve({
        ok: false,
        status: state.lastFailureStatus || 503,
        message: state.lastFailureMessage,
        skippedByCooldown: true,
        exhausted,
      });
    }
  }

  const sharedPromise: Promise<PublicDemoSessionAttemptResult> = (async () => {
    try {
      const response = await fetch("/api/public-demo/session", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
      });

      if (!response.ok) {
        state.consecutiveFailures += 1;
        state.lastFailureStatus = response.status;
        state.lastFailureMessage = `Demo session failed (${response.status})`;
        const backoffMs = computeFailureBackoffMs(
          state.consecutiveFailures,
          response.headers?.get("retry-after") ?? null,
        );
        state.cooldownUntil = Date.now() + backoffMs;
        const result: PublicDemoSessionAttemptResult = {
          ok: false,
          status: response.status,
          message: state.lastFailureMessage,
          exhausted:
            state.consecutiveFailures >= MAX_AUTO_CONSECUTIVE_FAILURES,
        };
        notifyListeners(result);
        return result;
      }

      const session = (await response
        .json()
        .catch(() => null)) as PublicDemoSessionData | null;
      state.sessionGeneration += 1;
      state.consecutiveFailures = 0;
      state.cooldownUntil = 0;
      state.lastFailureStatus = 0;
      const result: PublicDemoSessionAttemptResult = {
        ok: true,
        session,
        generation: state.sessionGeneration,
      };
      notifyListeners(result);
      return result;
    } catch (error) {
      state.consecutiveFailures += 1;
      state.lastFailureStatus = 0;
      state.lastFailureMessage =
        error instanceof Error && error.message
          ? error.message
          : "Demo session failed";
      const backoffMs = computeFailureBackoffMs(
        state.consecutiveFailures,
        null,
      );
      state.cooldownUntil = Date.now() + backoffMs;
      const result: PublicDemoSessionAttemptResult = {
        ok: false,
        status: 0,
        message: state.lastFailureMessage,
        exhausted: state.consecutiveFailures >= MAX_AUTO_CONSECUTIVE_FAILURES,
      };
      notifyListeners(result);
      return result;
    }
  })();

  state.inFlightRequest = sharedPromise;
  void sharedPromise.finally(() => {
    if (state.inFlightRequest === sharedPromise) {
      state.inFlightRequest = null;
    }
  });
  return awaitWithAbort(sharedPromise, options?.signal);
}

/**
 * Renew the Public Demo session after an HTTP 401 response.
 * Returns `true` when the caller should retry the request once.
 */
export async function renewPublicDemoSession(
  options?: RenewPublicDemoSessionOptions,
): Promise<boolean> {
  if (!isPublicDemoBrowser()) return false;
  if (
    typeof options?.failedGeneration === "number" &&
    getBrowserState().sessionGeneration > options.failedGeneration
  ) {
    return true;
  }

  try {
    const result = await requestPublicDemoSession({
      bypassCooldown: false,
      signal: options?.signal,
    });
    return result.ok;
  } catch {
    return false;
  }
}

/** Reset module-level single-flight state between unit tests. */
export function resetPublicDemoSessionState(): void {
  const state = getBrowserState();
  state.inFlightRequest = null;
  state.sessionGeneration = 0;
  state.consecutiveFailures = 0;
  state.cooldownUntil = 0;
  state.lastFailureStatus = 0;
  state.lastFailureMessage = "Demo session failed";
  state.listeners.clear();
}
