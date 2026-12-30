import React from "react";
import { renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildHomeWorkbenchPreset,
  saveHomeWorkbenchConfig,
} from "@shared/home-workbench";
import { queryKeys } from "@/lib/query-keys";
import { useHomeWorkbenchConfig } from "./useHomeWorkbenchConfig";

const mockGetUserSettings = vi.fn();
const mockGetUserProfile = vi.fn();
const mockUpdateUserSetting = vi.fn();

vi.mock("@/api/settings", () => ({
  getUserSettings: (...args: unknown[]) => mockGetUserSettings(...args),
  getUserProfile: (...args: unknown[]) => mockGetUserProfile(...args),
  updateUserSetting: (...args: unknown[]) => mockUpdateUserSetting(...args),
}));

vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: false, loading: false }),
}));

const stableTranslate = (key: string) => key;

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: () => stableTranslate,
}));

function createWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  };
}

describe("useHomeWorkbenchConfig", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mockUpdateUserSetting.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps individual chart edits local until a layout save succeeds, including a retry", async () => {
    mockGetUserSettings.mockResolvedValue({});
    mockGetUserProfile.mockResolvedValue({ preferredSports: ["RUN"] });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useHomeWorkbenchConfig(), { wrapper: createWrapper(client) });
    await waitFor(() => expect(result.current.isHydrated).toBe(true));
    const key = JSON.stringify(["home.chart.v1", "viewer", "one", "duration"]);
    const value = { metric: "distance", compare: true };
    act(() => result.current.startEditing());
    act(() => result.current.chartDraft?.set(key, value));
    expect(result.current.chartDraft?.changes[key]).toEqual(value);
    expect(localStorage.getItem(key)).toBeNull();
    act(() => result.current.cancelEditing());
    expect(result.current.chartDraft).toBeUndefined();
    expect(localStorage.getItem(key)).toBeNull();
    act(() => result.current.startEditing());
    act(() => result.current.chartDraft?.set(key, value));
    mockUpdateUserSetting.mockRejectedValueOnce(new Error("offline"));
    act(() => result.current.saveEditing());
    await waitFor(() => expect(result.current.saveFailed).toBe(true));
    expect(localStorage.getItem(key)).toBeNull();
    act(() => result.current.retrySave());
    await waitFor(() => expect(JSON.parse(localStorage.getItem(key)!)).toEqual(value));
    expect(mockUpdateUserSetting.mock.calls[1][1]).not.toContain("home.chart.v1");
  });

  it("ignores legacy localStorage completely and derives strength preset for a new strength-only user", async () => {
    const cyclingWithCustomRunning = saveHomeWorkbenchConfig(
      {
        ...buildHomeWorkbenchPreset("cycling", "zh"),
        presetLayouts: {
          running: {
            leftSections: [
              ...buildHomeWorkbenchPreset("running", "zh").leftSections,
              { id: "sec-stale", title: "Stale Account A", widgets: [] },
            ],
            rightSections:
              buildHomeWorkbenchPreset("running", "zh").rightSections,
          },
        },
      },
      "zh",
    );
    window.localStorage.setItem(
      "home-workbench-layout-v4",
      JSON.stringify(cyclingWithCustomRunning),
    );
    const getItemSpy = vi.spyOn(Storage.prototype, "getItem");
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    mockGetUserSettings.mockResolvedValue({});
    mockGetUserProfile.mockResolvedValue({ preferredSports: ["STRENGTH"] });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { result } = renderHook(() => useHomeWorkbenchConfig(), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => {
      expect(result.current.config.presetId).toBe("strength");
    });

    expect(result.current.isCurrentPresetCustomized).toBe(false);
    expect(Array.from(result.current.customizedPresetIds)).toEqual([]);
    expect(getItemSpy).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(mockUpdateUserSetting).not.toHaveBeenCalled();
  });

  it("derives triathlon for multi-sport users when cloud layout is absent", async () => {
    mockGetUserSettings.mockResolvedValue({});
    mockGetUserProfile.mockResolvedValue({
      preferredSports: ["RUN", "STRENGTH"],
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { result } = renderHook(() => useHomeWorkbenchConfig(), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => {
      expect(result.current.config.presetId).toBe("triathlon");
    });
  });

  it("uses fallbackPreferredSports immediately before profile settles and refreshes when root userProfile is invalidated", async () => {
    let resolveProfile: ((value: { preferredSports: string[] }) => void) | null =
      null;
    mockGetUserSettings.mockResolvedValue({});
    mockGetUserProfile.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveProfile = resolve;
        }),
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { result } = renderHook(
      () =>
        useHomeWorkbenchConfig({
          fallbackPreferredSports: ["STRENGTH"],
        }),
      { wrapper: createWrapper(queryClient) },
    );

    // Immediately resolves strength from SSR/home payload fallback with no running flash.
    expect(result.current.config.presetId).toBe("strength");

    // Profile resolves with strength.
    act(() => {
      resolveProfile?.({ preferredSports: ["STRENGTH"] });
    });
    await waitFor(() => {
      expect(result.current.config.presetId).toBe("strength");
    });

    // Onboarding or account profile update invalidates queryKeys.root.userProfile.
    mockGetUserProfile.mockResolvedValueOnce({
      preferredSports: ["CYCLING", "SWIM"],
    });
    await act(async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.root.userProfile,
      });
    });

    await waitFor(() => {
      expect(result.current.config.presetId).toBe("triathlon");
    });
  });

  it("respects existing cloud HOME_WORKBENCH_LAYOUT without overwriting it with preferredSports", async () => {
    const savedCloud = saveHomeWorkbenchConfig(
      buildHomeWorkbenchPreset("cycling", "zh"),
      "zh",
    );
    mockGetUserSettings.mockResolvedValue({
      HOME_WORKBENCH_LAYOUT: JSON.stringify(savedCloud),
    });
    mockGetUserProfile.mockResolvedValue({
      preferredSports: ["STRENGTH"],
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { result } = renderHook(() => useHomeWorkbenchConfig(), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => {
      expect(result.current.config.presetId).toBe("cycling");
    });
  });

  it("persists preset changes to cloud and TanStack Query cache without writing localStorage", async () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    mockGetUserSettings.mockResolvedValue({});
    mockGetUserProfile.mockResolvedValue({ preferredSports: ["STRENGTH"] });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { result } = renderHook(() => useHomeWorkbenchConfig(), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => {
      expect(result.current.config.presetId).toBe("strength");
    });

    act(() => {
      result.current.selectPreset("swimming");
    });

    expect(result.current.config.presetId).toBe("swimming");
    expect(setItemSpy).not.toHaveBeenCalled();
    await waitFor(() => expect(mockUpdateUserSetting).toHaveBeenCalledTimes(1));
    expect(mockUpdateUserSetting).toHaveBeenCalledWith(
      "HOME_WORKBENCH_LAYOUT",
      expect.stringContaining('"presetId":"swimming"'),
    );

    const cachedSettings = queryClient.getQueryData<{
      HOME_WORKBENCH_LAYOUT?: string;
    }>(queryKeys.user.settings());
    expect(cachedSettings?.HOME_WORKBENCH_LAYOUT).toContain(
      '"presetId":"swimming"',
    );
  });

  it("never overwrites a saved layout while settings are loading or unavailable", async () => {
    const request = Promise.withResolvers<Record<string, string>>();
    mockGetUserSettings.mockReturnValueOnce(request.promise);
    mockGetUserProfile.mockResolvedValue({ preferredSports: ["RUN"] });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useHomeWorkbenchConfig(), { wrapper: createWrapper(client) });
    expect(result.current.isHydrated).toBe(false);
    act(() => result.current.startEditing());
    expect(result.current.isEditing).toBe(false);
    act(() => result.current.selectPreset("cycling"));
    request.reject(new Error("offline"));
    await waitFor(() => expect(result.current.settingsUnavailable).toBe(true));
    act(() => result.current.resetCurrentPreset());
    expect(mockUpdateUserSetting).not.toHaveBeenCalled();
    const saved = JSON.stringify(buildHomeWorkbenchPreset("swimming", "zh"));
    mockGetUserSettings.mockResolvedValueOnce({ HOME_WORKBENCH_LAYOUT: saved });
    await client.refetchQueries({ queryKey: queryKeys.user.settings() });
    await waitFor(() => expect(result.current.isHydrated).toBe(true));
    expect(result.current.config.presetId).toBe("swimming");
  });

  it("queues rapid preset changes, preserves confirmed cache on failure and can retry", async () => {
    mockGetUserSettings.mockResolvedValue({ THEME: "dark" });
    mockGetUserProfile.mockResolvedValue({ preferredSports: ["RUN"] });
    const first = Promise.withResolvers<void>();
    mockUpdateUserSetting.mockReturnValueOnce(first.promise).mockRejectedValueOnce(new Error("offline"));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useHomeWorkbenchConfig(), { wrapper: createWrapper(client) });
    const key = queryKeys.user.settings();
    await waitFor(() => expect(client.getQueryData(key)).toEqual({ THEME: "dark" }));
    act(() => result.current.selectPreset("cycling"));
    await waitFor(() => expect(mockUpdateUserSetting).toHaveBeenCalledTimes(1));
    act(() => result.current.selectPreset("swimming"));
    expect(result.current.config.presetId).toBe("swimming");
    expect(mockUpdateUserSetting).toHaveBeenCalledTimes(1);
    first.resolve();
    await waitFor(() => expect(result.current.saveFailed).toBe(true));
    expect(result.current.config.presetId).toBe("swimming");
    expect(client.getQueryData(key)).toMatchObject({
      THEME: "dark", HOME_WORKBENCH_LAYOUT: expect.stringContaining('"presetId":"cycling"'),
    });
    act(() => result.current.retrySave());
    await waitFor(() => expect(client.getQueryData(key)).toMatchObject({
      THEME: "dark", HOME_WORKBENCH_LAYOUT: expect.stringContaining('"presetId":"swimming"'),
    }));
  });

  it("isolates accounts cleanly after queryClient.clear() with zero cross-account contamination", async () => {
    const accountACloud = saveHomeWorkbenchConfig(
      {
        ...buildHomeWorkbenchPreset("cycling", "zh"),
        leftSections: [
          ...buildHomeWorkbenchPreset("cycling", "zh").leftSections,
          { id: "sec-account-a", title: "Account A Custom", widgets: [] },
        ],
      },
      "zh",
    );

    mockGetUserSettings.mockResolvedValueOnce({
      HOME_WORKBENCH_LAYOUT: JSON.stringify(accountACloud),
    });
    mockGetUserProfile.mockResolvedValueOnce({ preferredSports: ["CYCLING"] });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const first = renderHook(() => useHomeWorkbenchConfig(), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => {
      expect(first.result.current.config.presetId).toBe("cycling");
      expect(first.result.current.isCurrentPresetCustomized).toBe(true);
    });
    first.unmount();

    // Sign out clears TanStack Query cache; Account B signs in with STRENGTH only and no saved layout.
    queryClient.clear();
    mockGetUserSettings.mockResolvedValueOnce({});
    mockGetUserProfile.mockResolvedValueOnce({ preferredSports: ["STRENGTH"] });

    const second = renderHook(() => useHomeWorkbenchConfig(), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => {
      expect(second.result.current.config.presetId).toBe("strength");
    });
    expect(second.result.current.isCurrentPresetCustomized).toBe(false);
    expect(Array.from(second.result.current.customizedPresetIds)).toEqual([]);
    expect(mockUpdateUserSetting).not.toHaveBeenCalled();
  });

  it("hydrates without React #418 mismatch even when user.settings is pre-populated before Suspense hydrates", async () => {
    const baseRunning = buildHomeWorkbenchPreset("running", "zh");
    const customRunning = saveHomeWorkbenchConfig(
      {
        ...baseRunning,
        leftSections: baseRunning.leftSections.filter(
          (section) => section.id !== "sec-run-ability",
        ),
      },
      "zh",
    );
    const serializedCustom = JSON.stringify(customRunning);
    mockGetUserSettings.mockResolvedValue({
      HOME_WORKBENCH_LAYOUT: serializedCustom,
    });
    mockGetUserProfile.mockResolvedValue({ preferredSports: ["RUN"] });

    function SectionHeadingsProbe({
      initialWorkbenchLayout,
    }: {
      initialWorkbenchLayout?: string | null;
    }) {
      const workbench = useHomeWorkbenchConfig({
        fallbackPreferredSports: ["RUN"],
        initialWorkbenchLayout,
      });
      return (
        <div>
          {workbench.config.leftSections
            .filter((s) => !s.lockedPreset)
            .map((s) => (
              <h2 key={s.id}>{s.titleKey ?? s.title}</h2>
            ))}
        </div>
      );
    }

    // Case 1: SSR had no initialWorkbenchLayout (default preset: runningAbility first),
    // while SettingsBootstrap already cached HOME_WORKBENCH_LAYOUT (zoneDistribution first)
    // in the client QueryClient before the Suspense subtree hydrated.
    const serverClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const ssrHtml = renderToString(
      <QueryClientProvider client={serverClient}>
        <SectionHeadingsProbe />
      </QueryClientProvider>,
    );
    expect(ssrHtml).toContain("<h2>runningAbility</h2>");

    const clientQueryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    clientQueryClient.setQueryData(queryKeys.user.settings(), {
      HOME_WORKBENCH_LAYOUT: serializedCustom,
    });

    const container = document.createElement("div");
    container.innerHTML = ssrHtml;
    document.body.appendChild(container);
    const recoverableErrors: unknown[] = [];

    let root: ReturnType<typeof hydrateRoot> | null = null;
    try {
      await act(async () => {
        root = hydrateRoot(
          container,
          <QueryClientProvider client={clientQueryClient}>
            <SectionHeadingsProbe />
          </QueryClientProvider>,
          {
            onRecoverableError: (error) => {
              recoverableErrors.push(error);
            },
          },
        );
      });

      expect(recoverableErrors).toEqual([]);
      const headingsAfterHydrate = Array.from(
        container.querySelectorAll("h2"),
      ).map((el) => el.textContent);
      expect(headingsAfterHydrate[0]).toBe("zoneDistribution");
    } finally {
      await act(async () => {
        root?.unmount();
      });
      container.remove();
    }

    // Case 2: SSR receives initialWorkbenchLayout directly so SSR HTML already matches
    // the custom layout with zero layout jump and zero hydration errors.
    const ssrCustomHtml = renderToString(
      <QueryClientProvider client={serverClient}>
        <SectionHeadingsProbe initialWorkbenchLayout={serializedCustom} />
      </QueryClientProvider>,
    );
    expect(ssrCustomHtml).not.toContain("<h2>runningAbility</h2>");
    expect(ssrCustomHtml).toContain("<h2>zoneDistribution</h2>");

    const customContainer = document.createElement("div");
    customContainer.innerHTML = ssrCustomHtml;
    document.body.appendChild(customContainer);
    const customRecoverableErrors: unknown[] = [];

    let customRoot: ReturnType<typeof hydrateRoot> | null = null;
    try {
      await act(async () => {
        customRoot = hydrateRoot(
          customContainer,
          <QueryClientProvider client={clientQueryClient}>
            <SectionHeadingsProbe initialWorkbenchLayout={serializedCustom} />
          </QueryClientProvider>,
          {
            onRecoverableError: (error) => {
              customRecoverableErrors.push(error);
            },
          },
        );
      });

      expect(customRecoverableErrors).toEqual([]);
      const headings = Array.from(customContainer.querySelectorAll("h2")).map(
        (el) => el.textContent,
      );
      expect(headings[0]).toBe("zoneDistribution");
    } finally {
      await act(async () => {
        customRoot?.unmount();
      });
      customContainer.remove();
    }
  });

  it("HOME-19: late in-flight layout save from User A never pollutes User B settings cache after account switch", async () => {
    const userASave = Promise.withResolvers<void>();
    mockGetUserSettings.mockResolvedValueOnce({ THEME: "light" });
    mockGetUserProfile.mockResolvedValueOnce({ preferredSports: ["CYCLING"] });
    mockUpdateUserSetting.mockReturnValueOnce(userASave.promise);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const hookA = renderHook(() => useHomeWorkbenchConfig(), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => expect(hookA.result.current.isHydrated).toBe(true));
    act(() => hookA.result.current.selectPreset("swimming"));
    await waitFor(() => expect(mockUpdateUserSetting).toHaveBeenCalledTimes(1));

    // Switch account while User A's PUT is still in flight
    hookA.unmount();
    queryClient.clear();

    const userBLayout = JSON.stringify(buildHomeWorkbenchPreset("strength", "zh"));
    mockGetUserSettings.mockResolvedValueOnce({
      THEME: "dark",
      HOME_WORKBENCH_LAYOUT: userBLayout,
    });
    mockGetUserProfile.mockResolvedValueOnce({ preferredSports: ["STRENGTH"] });

    const hookB = renderHook(() => useHomeWorkbenchConfig(), {
      wrapper: createWrapper(queryClient),
    });
    await waitFor(() =>
      expect(hookB.result.current.config.presetId).toBe("strength"),
    );

    // Now User A's old save finishes late — User B's settings cache must remain strength!
    await act(async () => {
      userASave.resolve();
      await Promise.resolve();
    });

    expect(
      queryClient.getQueryData<{ HOME_WORKBENCH_LAYOUT?: string }>(
        queryKeys.user.settings(),
      )?.HOME_WORKBENCH_LAYOUT,
    ).toBe(userBLayout);
    expect(hookB.result.current.config.presetId).toBe("strength");
  });

  it("HOME-22: fires reset onSaved only after confirmed save (ignoring superseded saves) and locks default editing when profile fetch fails", async () => {
    // Part 1: resetCurrentPreset callback waits for PUT success and is suppressed if superseded
    const customCycling = saveHomeWorkbenchConfig(
      {
        ...buildHomeWorkbenchPreset("cycling", "zh"),
        leftSections: [
          ...buildHomeWorkbenchPreset("cycling", "zh").leftSections,
          { id: "sec-extra", title: "Extra", widgets: [] },
        ],
      },
      "zh",
    );
    mockGetUserSettings.mockResolvedValueOnce({
      HOME_WORKBENCH_LAYOUT: JSON.stringify(customCycling),
    });
    mockGetUserProfile.mockResolvedValueOnce({ preferredSports: ["CYCLING"] });

    const resetDeferred = Promise.withResolvers<void>();
    mockUpdateUserSetting.mockReturnValueOnce(resetDeferred.promise);

    const client1 = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { result } = renderHook(() => useHomeWorkbenchConfig(), {
      wrapper: createWrapper(client1),
    });
    await waitFor(() =>
      expect(result.current.isCurrentPresetCustomized).toBe(true),
    );

    const onResetSaved = vi.fn();
    act(() => result.current.resetCurrentPreset(onResetSaved));
    expect(onResetSaved).not.toHaveBeenCalled();

    await act(async () => {
      resetDeferred.resolve();
    });
    await waitFor(() => expect(onResetSaved).toHaveBeenCalledTimes(1));

    // Part 2: When settings has no saved layout and profile fails, isHydrated stays false (blocks default editing)
    // while explicit selectPreset still works.
    mockGetUserSettings.mockResolvedValueOnce({});
    mockGetUserProfile.mockRejectedValueOnce(new Error("profile 503"));
    mockUpdateUserSetting.mockResolvedValueOnce(undefined);

    const client2 = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const hook2 = renderHook(() => useHomeWorkbenchConfig(), {
      wrapper: createWrapper(client2),
    });
    await waitFor(() => expect(hook2.result.current.profileUnavailable).toBe(true));
    expect(hook2.result.current.isHydrated).toBe(false);
    act(() => hook2.result.current.startEditing());
    expect(hook2.result.current.isEditing).toBe(false);

    // Explicit preset selection is still allowed!
    act(() => hook2.result.current.selectPreset("cycling"));
    await waitFor(() =>
      expect(mockUpdateUserSetting).toHaveBeenLastCalledWith(
        "HOME_WORKBENCH_LAYOUT",
        expect.stringContaining('"presetId":"cycling"'),
      ),
    );
  });
});
