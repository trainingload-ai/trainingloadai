"use client";

import {
  isSelfHostOperationEventName,
  toSelfHostGa4OperationName,
} from "@shared/product-analytics";

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    __trainingloadTelemetryConsent?: boolean;
  }
}

type AnalyticsValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | Date
  | AnalyticsValue[]
  | { [key: string]: AnalyticsValue };

export type AnalyticsProperties = Record<string, AnalyticsValue>;

export function cleanAnalyticsProperties(properties: AnalyticsProperties = {}) {
  return Object.fromEntries(
    Object.entries(properties).filter(([, value]) => value != null),
  ) as AnalyticsProperties;
}

export function isAnalyticsEnabled() {
  return (
    typeof window !== "undefined" &&
    window.__trainingloadTelemetryConsent === true &&
    typeof window.gtag === "function"
  );
}

export function track(
  eventName: string,
  _properties: AnalyticsProperties = {},
) {
  if (!isAnalyticsEnabled()) return;
  if (!isSelfHostOperationEventName(eventName)) return;

  // Intentionally do not forward call-site properties. Self-host telemetry is
  // an operation counter, not a channel for product, account, or training data.
  window.gtag?.("event", toSelfHostGa4OperationName(eventName), {
    deployment: "self_host",
    page_location: "https://self-host.invalid/",
    page_referrer: "",
  });
}

export function trackPageView(properties: AnalyticsProperties = {}) {
  track("$pageview", properties);
}

export function identify(
  _userId: string | null | undefined,
  _properties: AnalyticsProperties = {},
) {}

export function resetAnalytics() {}

export type CaptureExceptionContext = {
  boundary?: string;
  digest?: string;
  requestId?: string;
  route?: string;
};

export type ApiFailureTelemetryPayload = {
  endpoint: string;
  method: string;
  status: number;
  durationMs: number;
  requestId?: string;
  errorCode?: string;
};

export type McpFunnelEventMap = {
  mcp_hub_viewed: {
    deployment_mode: "local" | "cloud";
  };
  mcp_setup_copied: {
    client_tab: string;
    deployment_mode: "local" | "cloud";
  };
  mcp_token_created: {
    permission_preset: string;
    expires_in_days: number;
    never_expires: boolean;
    deployment_mode: "local" | "cloud";
  };
  mcp_token_revoked: {
    permission_preset: string;
    deployment_mode: "local" | "cloud";
  };
  mcp_oauth_approved: {
    client_name: string;
    scope_count: number;
    permission_preset: string;
    is_official: boolean;
  };
  mcp_oauth_denied: {
    client_name: string;
    scope_count: number;
    is_official: boolean;
  };
};

export type McpFunnelEventName = keyof McpFunnelEventMap;

export function captureException(
  _error: unknown,
  _context?: CaptureExceptionContext,
) {}

export function trackApiFailure(_payload: ApiFailureTelemetryPayload) {}

export function trackMcpEvent<Name extends McpFunnelEventName>(
  _name: Name,
  _properties: McpFunnelEventMap[Name],
) {}

export function initializeDeploymentAnalytics() {}

// Public builds do not load a hosted analytics SDK or project identifier.
export function GoogleAnalytics() { return null; }
