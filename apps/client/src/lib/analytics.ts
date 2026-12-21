"use client";

export {
  captureException,
  cleanAnalyticsProperties,
  identify,
  initializeDeploymentAnalytics,
  isAnalyticsEnabled,
  resetAnalytics,
  track,
  trackApiFailure,
  trackMcpEvent,
  trackPageView,
  type AnalyticsProperties,
  type ApiFailureTelemetryPayload,
  type CaptureExceptionContext,
  type McpFunnelEventMap,
  type McpFunnelEventName,
} from "@deployment/analytics";
