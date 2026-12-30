import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearUserBrowserState } from "./clear-user-browser-state";
import { useStore } from "./store";

describe("clearUserBrowserState", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    useStore.getState().resetUserState();
    useStore.getState().setTheme("system");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("removes user-scoped exact keys and prefix keys while preserving non-user preferences", () => {
    window.localStorage.setItem("ai-coach-v2-last-sid", "sid-account-a");
    window.localStorage.setItem("trainingload-coach-side-panel-open-v1", "1");
    window.localStorage.setItem("tl:last-product-route", "/activities");
    window.localStorage.setItem("trainingload.checkout.pending", "order-1");
    window.localStorage.setItem("trainingload.checkout.return", "order-2");
    window.localStorage.setItem("theme", "dark");

    window.sessionStorage.setItem("ai-coach-v2-session-intent", "plan");
    window.sessionStorage.setItem("tl:ai-op:123", "pending");
    window.sessionStorage.setItem("tl:plan-write-attempt:456", "attempt");
    window.sessionStorage.setItem("unrelated-session-key", "keep");

    useStore.getState().setActivitiesPage(4);
    useStore.getState().setSystemUnit("imperial");
    useStore.getState().setPowerUnit("watts_per_kg");
    useStore.getState().setSwimPoolSettings(50, "METER");
    useStore.getState().setTheme("dark");

    clearUserBrowserState();

    expect(window.localStorage.getItem("ai-coach-v2-last-sid")).toBeNull();
    expect(
      window.localStorage.getItem("trainingload-coach-side-panel-open-v1"),
    ).toBeNull();
    expect(window.localStorage.getItem("tl:last-product-route")).toBeNull();
    expect(
      window.localStorage.getItem("trainingload.checkout.pending"),
    ).toBeNull();
    expect(
      window.localStorage.getItem("trainingload.checkout.return"),
    ).toBeNull();
    // Unrelated preference stays intact
    expect(window.localStorage.getItem("theme")).toBe("dark");

    expect(
      window.sessionStorage.getItem("ai-coach-v2-session-intent"),
    ).toBeNull();
    expect(window.sessionStorage.getItem("tl:ai-op:123")).toBeNull();
    expect(
      window.sessionStorage.getItem("tl:plan-write-attempt:456"),
    ).toBeNull();
    expect(window.sessionStorage.getItem("unrelated-session-key")).toBe("keep");

    // Zustand user slices reset while preserving UI theme preference
    const state = useStore.getState();
    expect(state.activitiesPage).toBe(1);
    expect(state.systemUnit).toBe("metric");
    expect(state.powerUnit).toBe("watts");
    expect(state.swimPoolLength).toBeNull();
    expect(state.swimPoolLengthUnit).toBeNull();
    expect(state.theme).toBe("dark");
  });

  it("is SSR-safe when window is undefined and tolerates throwing storage APIs", () => {
    const localStorageGetter = vi
      .spyOn(window, "localStorage", "get")
      .mockImplementation(() => {
        throw new Error("SecurityError: storage disabled");
      });
    const sessionStorageGetter = vi
      .spyOn(window, "sessionStorage", "get")
      .mockImplementation(() => {
        throw new Error("SecurityError: storage disabled");
      });

    useStore.getState().setActivitiesPage(3);
    expect(() => clearUserBrowserState()).not.toThrow();
    expect(useStore.getState().activitiesPage).toBe(1);

    localStorageGetter.mockRestore();
    sessionStorageGetter.mockRestore();

    vi.stubGlobal("window", undefined);
    useStore.getState().setActivitiesPage(5);
    expect(() => clearUserBrowserState()).not.toThrow();
    expect(useStore.getState().activitiesPage).toBe(1);
  });
});
