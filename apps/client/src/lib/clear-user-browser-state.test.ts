import { renderHook, act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LAST_COACH_SID_STORAGE_KEY as SID_STORE_KEY } from "@/app/[locale]/(main)/ai-coach/coach-sid-store";
import { COACH_SESSION_INTENT_STORAGE_KEY } from "@/app/[locale]/(main)/ai-coach/coach-runtime-storage";
import { RECENT_IMPORT_BATCH_STORAGE_KEY } from "@/app/[locale]/(main)/activities/components/ActivityList/ImportBatchProgressDialog";
import {
  COACH_SIDE_PANEL_OPEN_STORAGE_KEY,
  COACH_SIDE_PANEL_SESSION_KEY_PREFIX,
} from "@/components/coach-panel/CoachPanelProvider";
import { AI_OPERATION_STORAGE_PREFIX } from "./ai-operation-recovery";
import {
  LAST_COACH_SID_STORAGE_KEY,
  LAST_PRODUCT_ROUTE_STORAGE_KEY,
} from "./app-space-memory";
import {
  CALENDAR_WEEK_START_STORAGE_KEY,
  saveCalendarWeekStart,
  useCalendarWeekStartPreference,
} from "./calendar-week-start";
import {
  clearUserBrowserState,
  computeUserFingerprint,
  LAST_ACTIVE_USER_FINGERPRINT_STORAGE_KEY,
  registerUserBrowserCleanupKeys,
  USER_LOCAL_STORAGE_KEYS,
  USER_SESSION_STORAGE_KEYS,
  USER_SESSION_STORAGE_PREFIXES,
} from "./clear-user-browser-state";
import { TEMPLATE_IMPORT_ATTEMPT_STORAGE_PREFIX } from "./plan-write-attempt";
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

  it("stays strictly bound to every real source-module storage key and prefix constant", () => {
    expect(SID_STORE_KEY).toBe(LAST_COACH_SID_STORAGE_KEY);
    expect([...USER_LOCAL_STORAGE_KEYS]).toEqual([
      LAST_COACH_SID_STORAGE_KEY,
      LAST_PRODUCT_ROUTE_STORAGE_KEY,
      COACH_SIDE_PANEL_OPEN_STORAGE_KEY,
      RECENT_IMPORT_BATCH_STORAGE_KEY,
      CALENDAR_WEEK_START_STORAGE_KEY,
      LAST_ACTIVE_USER_FINGERPRINT_STORAGE_KEY,
    ]);
    expect([...USER_SESSION_STORAGE_KEYS]).toEqual([
      COACH_SESSION_INTENT_STORAGE_KEY,
    ]);
    expect([...USER_SESSION_STORAGE_PREFIXES]).toEqual([
      AI_OPERATION_STORAGE_PREFIX,
      TEMPLATE_IMPORT_ATTEMPT_STORAGE_PREFIX,
      COACH_SIDE_PANEL_SESSION_KEY_PREFIX,
    ]);
  });

  it("removes all user-scoped keys and prefixes while preserving non-account preferences", () => {
    window.localStorage.setItem(LAST_COACH_SID_STORAGE_KEY, "sid-account-a");
    window.localStorage.setItem(LAST_PRODUCT_ROUTE_STORAGE_KEY, "/activities");
    window.localStorage.setItem(COACH_SIDE_PANEL_OPEN_STORAGE_KEY, "1");
    window.localStorage.setItem(RECENT_IMPORT_BATCH_STORAGE_KEY, '["batch-1"]');
    window.localStorage.setItem(CALENDAR_WEEK_START_STORAGE_KEY, "sunday");
    window.localStorage.setItem(
      LAST_ACTIVE_USER_FINGERPRINT_STORAGE_KEY,
      computeUserFingerprint("account-a"),
    );
    // Non-account preferences must remain untouched
    window.localStorage.setItem("theme", "dark");
    window.localStorage.setItem("locale", "zh");

    window.sessionStorage.setItem(
      COACH_SESSION_INTENT_STORAGE_KEY,
      JSON.stringify({ sid: "sid-account-a" }),
    );
    window.sessionStorage.setItem(AI_OPERATION_STORAGE_PREFIX, "root-entry");
    window.sessionStorage.setItem(
      `${AI_OPERATION_STORAGE_PREFIX}:COACH_SESSION:sid-1`,
      "pending-op",
    );
    window.sessionStorage.setItem(
      `${TEMPLATE_IMPORT_ATTEMPT_STORAGE_PREFIX}marathon-12w`,
      "attempt-1",
    );
    window.sessionStorage.setItem(
      `${COACH_SIDE_PANEL_SESSION_KEY_PREFIX}user-a`,
      "panel-sid-a",
    );
    window.sessionStorage.setItem("unrelated-session-key", "keep");

    useStore.getState().setActivitiesPage(4);
    useStore.getState().setSystemUnit("imperial");
    useStore.getState().setPowerUnit("watts_per_kg");
    useStore.getState().setSwimPoolSettings(50, "METER");
    useStore.getState().setTheme("dark");

    clearUserBrowserState();

    expect(window.localStorage.getItem(LAST_COACH_SID_STORAGE_KEY)).toBeNull();
    expect(
      window.localStorage.getItem(LAST_PRODUCT_ROUTE_STORAGE_KEY),
    ).toBeNull();
    expect(
      window.localStorage.getItem(COACH_SIDE_PANEL_OPEN_STORAGE_KEY),
    ).toBeNull();
    expect(
      window.localStorage.getItem(RECENT_IMPORT_BATCH_STORAGE_KEY),
    ).toBeNull();
    expect(
      window.localStorage.getItem(CALENDAR_WEEK_START_STORAGE_KEY),
    ).toBeNull();
    expect(
      window.localStorage.getItem(LAST_ACTIVE_USER_FINGERPRINT_STORAGE_KEY),
    ).toBeNull();

    // Non-account preferences stay intact
    expect(window.localStorage.getItem("theme")).toBe("dark");
    expect(window.localStorage.getItem("locale")).toBe("zh");

    expect(
      window.sessionStorage.getItem(COACH_SESSION_INTENT_STORAGE_KEY),
    ).toBeNull();
    expect(
      window.sessionStorage.getItem(AI_OPERATION_STORAGE_PREFIX),
    ).toBeNull();
    expect(
      window.sessionStorage.getItem(
        `${AI_OPERATION_STORAGE_PREFIX}:COACH_SESSION:sid-1`,
      ),
    ).toBeNull();
    expect(
      window.sessionStorage.getItem(
        `${TEMPLATE_IMPORT_ATTEMPT_STORAGE_PREFIX}marathon-12w`,
      ),
    ).toBeNull();
    expect(
      window.sessionStorage.getItem(
        `${COACH_SIDE_PANEL_SESSION_KEY_PREFIX}user-a`,
      ),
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

  it("clears deployment-registered keys/prefixes and respects unregistration", () => {
    const unregister = registerUserBrowserCleanupKeys({
      localStorageKeys: ["deployment:exact-key"],
      localStoragePrefixes: ["deployment:prefix:"],
      sessionStorageKeys: ["deployment:session-key"],
      sessionStoragePrefixes: ["deployment:session-prefix:"],
    });

    try {
      window.localStorage.setItem("deployment:exact-key", "1");
      window.localStorage.setItem("deployment:prefix:item", "2");
      window.sessionStorage.setItem("deployment:session-key", "3");
      window.sessionStorage.setItem("deployment:session-prefix:item", "4");

      clearUserBrowserState();

      expect(window.localStorage.getItem("deployment:exact-key")).toBeNull();
      expect(window.localStorage.getItem("deployment:prefix:item")).toBeNull();
      expect(
        window.sessionStorage.getItem("deployment:session-key"),
      ).toBeNull();
      expect(
        window.sessionStorage.getItem("deployment:session-prefix:item"),
      ).toBeNull();
    } finally {
      unregister();
    }

    window.localStorage.setItem("deployment:exact-key", "after-unregister");
    clearUserBrowserState();
    expect(window.localStorage.getItem("deployment:exact-key")).toBe(
      "after-unregister",
    );
  });

  it("resets volatile calendar week start preference when browser storage fallback was used", () => {
    const setItemSpy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("QuotaExceededError");
      });

    const { result } = renderHook(() => useCalendarWeekStartPreference());
    expect(result.current).toBe("monday");

    act(() => {
      saveCalendarWeekStart("sunday");
    });
    expect(result.current).toBe("sunday");

    setItemSpy.mockRestore();

    act(() => {
      clearUserBrowserState();
    });
    expect(result.current).toBe("monday");
  });

  it("computes deterministic, non-reversible zero-PII user fingerprints", () => {
    const fpA1 = computeUserFingerprint("synthetic-user-alpha");
    const fpA2 = computeUserFingerprint("synthetic-user-alpha");
    const fpB = computeUserFingerprint("synthetic-user-beta");

    expect(fpA1).toBe(fpA2);
    expect(fpA1).not.toBe(fpB);
    expect(fpA1).toMatch(/^fp1:[0-9a-f]{16}$/);
    expect(fpA1).not.toContain("synthetic-user-alpha");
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
