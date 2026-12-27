import type { PostHog } from "posthog-js/dist/module.no-external.js";
import {
  browserConsent,
  isLocalAnalyticsHostname,
  redactAnalyticsText,
  safeBrowserPersonProperties,
  safeBrowserProperties,
} from "@shared/product-analytics";
import {
  isDocsTelemetryEnabled,
  isSelfHostedDocs,
} from "./telemetry-config.mjs";

import { marketingEvents, marketingProperties } from "./marketing-properties";
export function resolvePostHogClientHosts(rawHost?: string | null): {
  apiHost: string;
  uiHost: string;
} {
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
let postHogClient: PostHog | null = null;
let postHogClientPromise: Promise<PostHog | null> | null = null;
let consent: ReturnType<typeof browserConsent> | undefined;
const pendingQueue: { op: QueuedDocsOp; epoch: string }[] = [];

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
  if (
    typeof cfg.apiHost !== "string" ||
    !/^\/[a-zA-Z0-9_-]+$/.test(cfg.apiHost)
  ) {
    return null;
  }
  return { token: cfg.token, apiHost: cfg.apiHost };
}

export function isPostHogEnabled() {
  if (
    isSelfHostedDocs() ||
    process.env.NEXT_PUBLIC_TELEMETRY_ENABLED === "false"
  )
    return false;
  if (getLocalDevTestConfig()) {
    return isDocsTelemetryEnabled();
  }
  return (
    process.env.NODE_ENV === "production" &&
    typeof window !== "undefined" &&
    isDocsTelemetryEnabled() &&
    !isLocalAnalyticsSuppressed() &&
    (["www.trainingload.ai", "trainingload.ai"].includes(
      window.location.hostname,
    ) ||
      (isLocalAnalyticsAllowed() &&
        isLocalAnalyticsHostname(window.location.hostname) &&
        process.env.NEXT_PUBLIC_POSTHOG_HOST === "/ph")) &&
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

function applyDocsOp(posthog: PostHog, op: QueuedDocsOp, epoch?: string) {
  try {
    if (!consent?.sync(posthog, epoch)) return;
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
    applyDocsOp(posthog, item.op, item.epoch);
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
  const token =
    localTest?.token ?? process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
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

      const boundary = (consent ??= browserConsent(token));
      if (!boundary.canInitialize()) return null;
      posthog.init(token, {
        api_host: apiHost,
        ui_host: uiHost,
        defaults: "2026-01-30",
        capture_pageview: false,
        capture_pageleave: true,
        autocapture: false,
        disable_session_recording: true,
        advanced_disable_flags: true,
        disable_external_dependency_loading: true,
        capture_performance: false,
        ip: false,
        disable_surveys: true,
        disable_web_experiments: true,
        advanced_disable_feature_flags: true,
        capture_exceptions: {
          capture_unhandled_errors: true,
          capture_unhandled_rejections: true,
          capture_console_errors: false,
        },
        person_profiles: "identified_only",
        cross_subdomain_cookie: boundary.shared,
        opt_out_capturing_persistence_type: "cookie",
        opt_out_persistence_by_default: true,
        enable_heatmaps: false,
        capture_dead_clicks: false,
        respect_dnt: false,
        ...(localTest ? { opt_out_useragent_filter: true } : {}),
        before_send: (event) => {
          if (!event || !marketingEvents.has(event.event)) return null;
          const raw = event.properties ?? {};
          const properties = {
            ...safeBrowserProperties(raw, "docs", token),
            ...marketingProperties(raw),
          };
          if (
            [
              "distinct_id",
              "$user_id",
              "$distinct_id",
              "$anon_distinct_id",
            ].some((key) => Object.hasOwn(raw, key) && !properties[key])
          )
            return null;
          const set = safeBrowserPersonProperties(
            {
              ...(raw.$set && typeof raw.$set === "object" ? raw.$set : {}),
              ...(event.$set && typeof event.$set === "object"
                ? event.$set
                : {}),
            },
            "set",
          );
          const setOnce = safeBrowserPersonProperties(
            {
              ...(raw.$set_once && typeof raw.$set_once === "object"
                ? raw.$set_once
                : {}),
              ...(event.$set_once && typeof event.$set_once === "object"
                ? event.$set_once
                : {}),
            },
            "set_once",
          );
          return boundary.stamp(posthog, {
            event: event.event,
            uuid: event.uuid,
            timestamp: event.timestamp,
            properties,
            ...(set ? { $set: set } : {}),
            ...(setOnce ? { $set_once: setOnce } : {}),
          });
        },
      });
      const retry = posthog._retryQueue;
      if (retry)
        retry.retriableRequest = boundary.guard(
          retry.retriableRequest.bind(retry),
          posthog,
        );
      if (posthog._send_request)
        posthog._send_request = boundary.guard(
          posthog._send_request.bind(posthog),
          posthog,
        );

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
  const token =
    getLocalDevTestConfig()?.token ??
    process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
  if (!token) return;
  const epoch = (consent ??= browserConsent(token)).epoch();
  if (epoch !== null) pendingQueue.push({ op, epoch });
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
  consent = undefined;
  pendingQueue.length = 0;
}
