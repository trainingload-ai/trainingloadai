import type { PostHog } from "posthog-js/dist/module.no-external.js";
import {
  isLocalAnalyticsHostname,
  redactAnalyticsText,
  sanitizeAnalyticsUrl,
} from "@shared/product-analytics";
import { isDocsTelemetryEnabled } from "./telemetry-config.mjs";

export function resolvePostHogClientHosts(
  rawHost?: string | null,
): { apiHost: string; uiHost: string } {
  const trimmed = rawHost?.trim() || "https://us.i.posthog.com";
  if (trimmed.startsWith("/")) {
    const normalized = trimmed.replace(/\/+$/, "") || "/ph";
    return {
      apiHost: normalized,
      uiHost: "https://us.posthog.com",
    };
  }
  const apiHost = trimmed.replace(/\/+$/, "");
  const uiHost = /eu\.(?:i\.)?posthog\.com/i.test(apiHost)
    ? "https://eu.posthog.com"
    : "https://us.posthog.com";
  return { apiHost, uiHost };
}

type PostHogProperties = Record<
  string,
  string | number | boolean | null | undefined
>;

export type DocsExceptionContext = {
  boundary?: string;
  digest?: string;
  route?: string;
};

type QueuedDocsOp =
  | { type: "capture"; eventName: string; properties: PostHogProperties }
  | {
      type: "captureException";
      error: Error;
      properties: PostHogProperties;
    };

const MAX_PENDING_QUEUE_SIZE = 100;
const SENSITIVE_KEY_PATTERN =
  /(authorization|cookie|set[-_]?cookie|token|secret|password|passcode|api[-_]?key|apikey|credential|athlete[-_]?md|markdown|email)/i;
const ATTRIBUTION_URL_KEYS = new Set([
  "$current_url",
  "$referrer",
  "$initial_referrer",
  "page_url",
]);
const STRICT_URL_KEYS = new Set([
  "endpoint",
  "route",
  "url",
  "filename",
  "abs_path",
]);
const SAFE_INTERNAL_KEYS = new Set([
  "$lib_rate_limit_remaining_tokens",
  "distinct_id",
  "$distinct_id",
  "$session_id",
  "$window_id",
  "$device_id",
]);

let postHogClient: PostHog | null = null;
let postHogClientPromise: Promise<PostHog | null> | null = null;
const pendingQueue: QueuedDocsOp[] = [];

function isLocalAnalyticsAllowed() {
  return (
    process.env.NEXT_PUBLIC_ANALYTICS_LOCAL_ENABLED?.toLowerCase() === "true"
  );
}

function isLocalAnalyticsSuppressed() {
  return (
    typeof window !== "undefined" &&
    !isLocalAnalyticsAllowed() &&
    typeof window.location?.hostname === "string" &&
    isLocalAnalyticsHostname(window.location.hostname)
  );
}

function getLocalDevTestConfig(): { token: string; apiHost: string } | null {
  if (process.env.NODE_ENV === "production") return null;
  if (typeof window === "undefined") return null;
  if (
    typeof window.location?.hostname !== "string" ||
    !isLocalAnalyticsHostname(window.location.hostname)
  ) {
    return null;
  }
  const cfg = (
    window as Window & {
      __TL_LOCAL_POSTHOG_TEST__?: {
        enabled?: boolean;
        token?: string;
        apiHost?: string;
      };
    }
  ).__TL_LOCAL_POSTHOG_TEST__;
  if (!cfg?.enabled) return null;
  if (typeof cfg.token !== "string" || !cfg.token) return null;
  if (typeof cfg.apiHost !== "string" || !cfg.apiHost.startsWith("/")) {
    return null;
  }
  return { token: cfg.token, apiHost: cfg.apiHost };
}

export function isPostHogEnabled() {
  if (getLocalDevTestConfig()) {
    return isDocsTelemetryEnabled();
  }
  return (
    process.env.NODE_ENV === "production" &&
    typeof window !== "undefined" &&
    isDocsTelemetryEnabled() &&
    !isLocalAnalyticsSuppressed() &&
    Boolean(process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN)
  );
}

function stripStrictUrlSearchAndHash(value: string): string {
  const withoutHash = value.split("#", 1)[0] ?? value;
  return withoutHash.split("?", 1)[0] ?? withoutHash;
}

function redactDocsText(input: string): string {
  return redactAnalyticsText(input);
}

function sanitizeDocsValue(
  value: unknown,
  seen: WeakSet<object>,
  depth: number,
  activeProjectToken?: string,
): unknown {
  if (typeof value === "string") {
    return redactDocsText(value);
  }
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (value === null || value === undefined || typeof value !== "object") {
    return value;
  }
  if (seen.has(value)) return "[CIRCULAR]";
  seen.add(value);
  if (Array.isArray(value)) {
    return value.map((item) =>
      sanitizeDocsValue(item, seen, depth + 1, activeProjectToken),
    );
  }
  const output: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (
      depth === 0 &&
      key === "token" &&
      typeof child === "string" &&
      activeProjectToken &&
      child === activeProjectToken
    ) {
      output[key] = child;
    } else if (depth === 0 && SAFE_INTERNAL_KEYS.has(key)) {
      output[key] = typeof child === "string" ? redactDocsText(child) : child;
    } else if (SENSITIVE_KEY_PATTERN.test(key)) {
      output[key] = "[REDACTED]";
    } else if (ATTRIBUTION_URL_KEYS.has(key)) {
      output[key] = sanitizeAnalyticsUrl(child);
    } else if (STRICT_URL_KEYS.has(key)) {
      output[key] =
        child == null
          ? child
          : typeof child === "string"
            ? redactDocsText(stripStrictUrlSearchAndHash(child))
            : "[REDACTED]";
    } else {
      output[key] = sanitizeDocsValue(
        child,
        seen,
        depth + 1,
        activeProjectToken,
      );
    }
  }
  return output;
}

export function sanitizeDocsPostHogEvent<
  T extends
    | {
        properties?: Record<string, unknown>;
        $set?: Record<string, unknown>;
        $set_once?: Record<string, unknown>;
      }
    | null,
>(event: T, activeProjectToken?: string): T {
  if (!event) return event;
  if (event.properties && typeof event.properties === "object") {
    event.properties = sanitizeDocsValue(
      event.properties,
      new WeakSet<object>(),
      0,
      activeProjectToken,
    ) as Record<string, unknown>;
  }
  if (event.$set && typeof event.$set === "object") {
    event.$set = sanitizeDocsValue(
      event.$set,
      new WeakSet<object>(),
      1,
    ) as Record<string, unknown>;
  }
  if (event.$set_once && typeof event.$set_once === "object") {
    event.$set_once = sanitizeDocsValue(
      event.$set_once,
      new WeakSet<object>(),
      1,
    ) as Record<string, unknown>;
  }
  return event;
}

function sanitizeDocsError(error: unknown): Error {
  if (error instanceof Error) {
    const safe = new Error(redactDocsText(error.message));
    safe.name = error.name || "Error";
    if (error.stack) safe.stack = redactDocsText(error.stack);
    return safe;
  }
  if (typeof error === "string") {
    return new Error(redactDocsText(error));
  }
  return new Error("Unexpected docs error");
}

function applyDocsOp(posthog: PostHog, op: QueuedDocsOp) {
  try {
    if (op.type === "capture") {
      posthog.capture(op.eventName, op.properties);
    } else {
      posthog.captureException(op.error, op.properties);
    }
  } catch {
    // Analytics must never interrupt the user path.
  }
}

function flushPendingQueue(posthog: PostHog) {
  if (pendingQueue.length === 0) return;
  const items = pendingQueue.splice(0, pendingQueue.length);
  for (const item of items) {
    applyDocsOp(posthog, item);
  }
}

function loadPostHogClient(): Promise<PostHog | null> {
  if (!isPostHogEnabled()) return Promise.resolve(null);
  if (postHogClient) {
    flushPendingQueue(postHogClient);
    return Promise.resolve(postHogClient);
  }
  if (postHogClientPromise) return postHogClientPromise;

  const localTest = getLocalDevTestConfig();
  const token = localTest?.token ?? process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
  const { apiHost, uiHost } = resolvePostHogClientHosts(
    localTest?.apiHost ?? process.env.NEXT_PUBLIC_POSTHOG_HOST,
  );

  // Use the self-contained no-external bundle plus inline exception-autocapture
  // so CSP blocks and remote CDN failures never break Error Tracking.
  const clientPromise = Promise.all([
    import("posthog-js/dist/module.no-external.js"),
    import("posthog-js/dist/exception-autocapture.js"),
  ])
    .then(([{ default: posthog }]) => {
      if (!token) return null;

      posthog.init(token, {
        api_host: apiHost,
        ui_host: uiHost,
        defaults: "2026-01-30",
        capture_pageview: false,
        capture_pageleave: true,
        autocapture: false,
        disable_session_recording: true,
        disable_surveys: true,
        disable_web_experiments: true,
        advanced_disable_feature_flags: true,
        capture_exceptions: {
          capture_unhandled_errors: true,
          capture_unhandled_rejections: true,
          capture_console_errors: false,
        },
        person_profiles: "identified_only",
        cross_subdomain_cookie: true,
        respect_dnt: false,
        ...(localTest ? { opt_out_useragent_filter: true } : {}),
        before_send: (event) => sanitizeDocsPostHogEvent(event, token),
      });

      postHogClient = posthog;
      flushPendingQueue(posthog);
      return posthog;
    })
    .catch(() => {
      postHogClientPromise = null;
      return null;
    });

  postHogClientPromise = clientPromise;
  return clientPromise;
}

function enqueueDocsOp(op: QueuedDocsOp) {
  if (postHogClient) {
    applyDocsOp(postHogClient, op);
    return;
  }
  if (pendingQueue.length >= MAX_PENDING_QUEUE_SIZE) {
    pendingQueue.shift();
  }
  pendingQueue.push(op);
  void loadPostHogClient();
}

export function initializeDocsPostHog() {
  if (!isPostHogEnabled()) return;
  void loadPostHogClient();
}

export function capturePostHogEvent(
  eventName: string,
  properties: PostHogProperties,
) {
  if (!isPostHogEnabled()) return;
  enqueueDocsOp({ type: "capture", eventName, properties });
}

export function capturePostHogException(
  error: unknown,
  context?: DocsExceptionContext,
) {
  if (!isPostHogEnabled()) return;
  try {
    const safeError = sanitizeDocsError(error);
    const properties: PostHogProperties = {
      app: "docs",
      page_path:
        typeof window.location?.pathname === "string"
          ? window.location.pathname
          : undefined,
      boundary: context?.boundary,
      digest: context?.digest,
      route: context?.route
        ? stripStrictUrlSearchAndHash(context.route)
        : undefined,
    };
    enqueueDocsOp({ type: "captureException", error: safeError, properties });
  } catch {
    // Error tracking must never break error boundaries.
  }
}

export function __resetDocsPostHogForTest() {
  postHogClient = null;
  postHogClientPromise = null;
  pendingQueue.length = 0;
}
