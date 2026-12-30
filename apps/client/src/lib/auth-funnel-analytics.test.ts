import { beforeEach, describe, expect, it, vi } from "vitest";

const trackProductFunnelEvent = vi.hoisted(() => vi.fn());

vi.mock("@deployment/managed-ui", () => ({ trackProductFunnelEvent }));

import {
  beginAuthAnalyticsFlow,
  finishAuthAnalyticsFlowWithoutSignup,
  getPendingAuthMethod,
  trackSignUpCompleted,
} from "@/lib/auth-funnel-analytics";
import { APP_ENTRY_ATTRIBUTION_STORAGE_KEY } from "@/lib/app-entry-analytics";

describe("auth funnel analytics", () => {
  const localValues = new Map<string, string>();

  beforeEach(() => {
    trackProductFunnelEvent.mockClear();
    window.sessionStorage.clear();
    localValues.clear();
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => localValues.get(key) ?? null,
        setItem: (key: string, value: string) => localValues.set(key, value),
      },
    });
  });

  it("tracks a successful signup once with its original tool attribution", () => {
    window.sessionStorage.setItem(
      APP_ENTRY_ATTRIBUTION_STORAGE_KEY,
      JSON.stringify({
        cta_name: "start_free",
        signup_source: "docs_tool",
        source_context: "tool_page",
        source_page: "/en/signup",
        tool_name: "fit_file_viewer",
      }),
    );
    beginAuthAnalyticsFlow("google");

    expect(trackSignUpCompleted("user-1")).toBe(true);
    expect(trackSignUpCompleted("user-1")).toBe(false);
    expect(trackProductFunnelEvent).toHaveBeenCalledTimes(1);
    expect(trackProductFunnelEvent).toHaveBeenCalledWith("signup_completed", {
      cta_name: "start_free",
      method: "google",
      signup_source: "docs_tool",
      source_context: "tool_page",
      source_page: "/en/signup",
      tool_name: "fit_file_viewer",
    });
  });

  it("does not count an unsolicited callback or leak the previous signup source", () => {
    expect(trackSignUpCompleted("user-1")).toBe(false);
    window.sessionStorage.setItem(
      APP_ENTRY_ATTRIBUTION_STORAGE_KEY,
      JSON.stringify({
        signup_source: "docs_tool",
        source_context: "tool_page",
        source_page: "/en/signup",
        tool_name: "fit_file_viewer",
      }),
    );
    beginAuthAnalyticsFlow("google");
    expect(trackSignUpCompleted("user-1")).toBe(true);
    beginAuthAnalyticsFlow("email");
    expect(trackSignUpCompleted("user-2")).toBe(true);
    expect(trackProductFunnelEvent).toHaveBeenLastCalledWith(
      "signup_completed",
      { method: "email" },
    );
  });

  it("does not confuse unfinished onboarding with account creation", () => {
    beginAuthAnalyticsFlow("google");
    expect(trackSignUpCompleted("user-1", new Date(Date.now() - 86400000))).toBe(false);
    expect(getPendingAuthMethod()).toBeUndefined();
    expect(trackProductFunnelEvent).not.toHaveBeenCalled();
  });

  it("does not turn an existing-user login into a signup", () => {
    beginAuthAnalyticsFlow("email");
    expect(getPendingAuthMethod()).toBe("email");
    finishAuthAnalyticsFlowWithoutSignup();
    expect(getPendingAuthMethod()).toBeUndefined();

    expect(trackSignUpCompleted("user-1")).toBe(false);
    expect(trackProductFunnelEvent).not.toHaveBeenCalled();
  });
});
