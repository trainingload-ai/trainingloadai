import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryKeys } from "@/lib/query-keys";
import {
  readStoredCalendarWeekStart,
  saveCalendarWeekStart,
} from "@/lib/calendar-week-start";

const mocks = vi.hoisted(() => ({
  getUserSettings: vi.fn(),
  updateUserSetting: vi.fn(),
  updateSwimPoolSettingsApi: vi.fn(),
  updatePreferredLocale: vi.fn(),
  locale: "en",
  userId: "user-1",
  activeQueryClient: null as QueryClient | null,
}));

vi.mock("next-intl", () => ({
  useLocale: () => mocks.locale,
}));

vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: false, loading: false }),
}));

vi.mock("@/public-demo/use-viewer-session", () => ({
  useViewerSession: () => ({
    data: mocks.userId ? { user: { id: mocks.userId } } : null,
    isPending: false,
  }),
}));

vi.mock("@/providers/QueryProvider", () => ({
  getActiveQueryClient: () => mocks.activeQueryClient,
}));

vi.mock("@/api/settings", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/settings")>();
  return {
    ...actual,
    getUserSettings: (...args: unknown[]) => mocks.getUserSettings(...args),
    updateUserSetting: (...args: unknown[]) => mocks.updateUserSetting(...args),
    updateSwimPoolSettingsApi: (...args: unknown[]) =>
      mocks.updateSwimPoolSettingsApi(...args),
    updatePreferredLocale: (...args: unknown[]) =>
      mocks.updatePreferredLocale(...args),
  };
});

import SettingsBootstrap, {
  resetSettingsBootstrapSyncForTests,
} from "./SettingsBootstrap";
import { useStore } from "@/lib/store";

describe("SettingsBootstrap & store concurrency guards (SA-05, SA-06, SA-09)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.locale = "en";
    mocks.userId = "user-1";
    window.localStorage.clear();
    window.sessionStorage.clear();
    resetSettingsBootstrapSyncForTests();
    useStore.setState({ swimPoolLength: 50, swimPoolLengthUnit: "METER" });
  });

  afterEach(() => {
    cleanup();
    mocks.activeQueryClient?.clear();
    mocks.activeQueryClient = null;
  });

  it("prevents a slow bootstrap settings read from reverting a newer calendar_week_start save (SA-05)", async () => {
    let resolveBootstrap!: (value: Record<string, string>) => void;
    const bootstrapPromise = new Promise<Record<string, string>>((resolve) => {
      resolveBootstrap = resolve;
    });
    mocks.getUserSettings.mockReturnValueOnce(bootstrapPromise);
    mocks.updateUserSetting.mockResolvedValueOnce(undefined);
    mocks.updatePreferredLocale.mockResolvedValueOnce(undefined);

    saveCalendarWeekStart("monday");
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    mocks.activeQueryClient = queryClient;

    render(
      <QueryClientProvider client={queryClient}>
        <SettingsBootstrap />
      </QueryClientProvider>,
    );

    // User saves Sunday while the initial bootstrap Monday fetch is still in flight.
    await act(async () => {
      await useStore.getState().updateSetting("calendar_week_start", "sunday");
    });
    expect(readStoredCalendarWeekStart()).toBe("sunday");

    // Slow initial Monday snapshot arrives afterward.
    await act(async () => {
      resolveBootstrap({ CALENDAR_WEEK_START: "monday", UNIT_SYSTEM: "metric" });
      await bootstrapPromise;
    });

    expect(readStoredCalendarWeekStart()).toBe("sunday");
    expect(
      queryClient.getQueryData<{ CALENDAR_WEEK_START?: string }>(
        queryKeys.user.settings(),
      )?.CALENDAR_WEEK_START,
    ).toBe("sunday");
  });

  it("saves swim pool length and unit atomically in a single request and preserves state on error (SA-06)", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    mocks.activeQueryClient = queryClient;

    mocks.updateSwimPoolSettingsApi.mockRejectedValueOnce(new Error("network"));
    await expect(
      useStore.getState().updateSwimPoolSettings(25, "YARD"),
    ).rejects.toThrow("network");
    expect(useStore.getState().swimPoolLength).toBe(50);
    expect(useStore.getState().swimPoolLengthUnit).toBe("METER");
    expect(mocks.updateUserSetting).not.toHaveBeenCalled();

    mocks.updateSwimPoolSettingsApi.mockResolvedValueOnce({
      SWIM_POOL_LENGTH: "25",
      SWIM_POOL_LENGTH_UNIT: "YARD",
    });
    await useStore.getState().updateSwimPoolSettings(25, "YARD");
    expect(mocks.updateSwimPoolSettingsApi).toHaveBeenCalledWith(25, "YARD");
    expect(useStore.getState().swimPoolLength).toBe(25);
    expect(useStore.getState().swimPoolLengthUnit).toBe("YARD");
    expect(
      queryClient.getQueryData<Record<string, string>>(queryKeys.user.settings()),
    ).toMatchObject({
      SWIM_POOL_LENGTH: "25",
      SWIM_POOL_LENGTH_UNIT: "YARD",
    });
  });

  it("serializes rapid locale switches and re-syncs on reload when server preferredLocale disagrees (SA-09)", async () => {
    let resolveEn!: () => void;
    const enDeferred = new Promise<void>((resolve) => {
      resolveEn = resolve;
    });
    const order: string[] = [];
    mocks.getUserSettings.mockResolvedValue({ preferredLocale: "en" });
    mocks.updatePreferredLocale.mockImplementation((loc: string) => {
      order.push(`start:${loc}`);
      if (loc === "en") {
        return enDeferred.then(() => {
          order.push("done:en");
        });
      }
      order.push(`done:${loc}`);
      return Promise.resolve();
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    mocks.activeQueryClient = queryClient;

    // Start in en (no cached preferredLocale yet, so en PUT starts).
    mocks.locale = "en";
    const { rerender, unmount } = render(
      <QueryClientProvider client={queryClient}>
        <SettingsBootstrap />
      </QueryClientProvider>,
    );

    await waitFor(() => expect(order).toContain("start:en"));

    // User immediately switches to zh while en PUT is still pending.
    mocks.locale = "zh";
    rerender(
      <QueryClientProvider client={queryClient}>
        <SettingsBootstrap />
      </QueryClientProvider>,
    );

    // zh must wait for en to settle so en can never finish after zh.
    expect(order).toEqual(["start:en"]);

    await act(async () => {
      resolveEn();
      await enDeferred;
    });

    await waitFor(() => expect(order).toEqual(["start:en", "done:en", "start:zh", "done:zh"]));

    // Simulate reload where server still reports preferredLocale="en" despite sessionStorage.
    unmount();
    const reloadClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    reloadClient.setQueryData(queryKeys.user.settings(), {
      preferredLocale: "en",
    });
    mocks.activeQueryClient = reloadClient;
    mocks.locale = "zh";
    render(
      <QueryClientProvider client={reloadClient}>
        <SettingsBootstrap />
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(mocks.updatePreferredLocale).toHaveBeenCalledTimes(3),
    );
    expect(mocks.updatePreferredLocale).toHaveBeenLastCalledWith("zh");
  });
});
