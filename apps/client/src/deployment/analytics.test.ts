import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  captureException,
  identify,
  initializeDeploymentAnalytics,
  isAnalyticsEnabled,
  resetAnalytics,
  track,
  trackApiFailure,
  trackMcpEvent,
  trackPageView,
} from "./analytics";

describe("Public app analytics no-op port", () => {
  const gtagSpy = vi.fn();

  beforeEach(() => {
    gtagSpy.mockReset();
    Object.defineProperty(window, "gtag", {
      configurable: true,
      value: gtagSpy,
    });
    window.history.replaceState({}, "", "/zh/activities/private-activity-id");
  });

  it("never enables analytics or invokes window.gtag even when present", () => {
    expect(isAnalyticsEnabled()).toBe(false);
    initializeDeploymentAnalytics();
    identify("user-1", { locale: "zh" });
    trackPageView({ locale: "zh" });
    track("onboarding_step_completed", {
      activityId: "private-activity-id",
      ftp: 300,
      email: "athlete@example.com",
    });
    captureException(new Error("boom"), {
      boundary: "main",
      requestId: "req-12345678",
    });
    trackApiFailure({
      endpoint: "/activities/:id",
      method: "GET",
      status: 500,
      durationMs: 120,
      requestId: "req-12345678",
    });
    trackMcpEvent("mcp_hub_viewed", { deployment_mode: "local" });
    resetAnalytics();

    expect(gtagSpy).not.toHaveBeenCalled();
  });
});
