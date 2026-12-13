import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, renderHook, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearActivityFeedCaches,
  getActivityFeedCacheSizesForTests,
  getActivityTimeline,
  getV2ActivitiesFeed,
  MAX_ACTIVITY_FEED_CACHE_ENTRIES,
} from "./v2-activities";
import { getAiInfoStream } from "./activity";
import {
  normalizePmcDateOnly,
  slicePmcSeries,
  useDashboardPMC,
  usePMCData,
} from "./usePMC";
import { queryKeys } from "@/lib/query-keys";
import {
  invalidateAfterCoachActionUndo,
  subscribePlanMutationBroadcast,
} from "@/lib/query-invalidation";

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  getUserSettings: vi.fn(),
  updatePreferredLocale: vi.fn(),
  loadSettings: vi.fn(),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    apiFetch: (...args: unknown[]) => mocks.apiFetch(...args),
    getProxyApiUrl: (path: string) => `/api/proxy${path}`,
  };
});

vi.mock("@/lib/region", () => ({
  getRegion: () => "international",
}));

vi.mock("@/api/settings", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/settings")>();
  return {
    ...actual,
    getUserSettings: (...args: unknown[]) => mocks.getUserSettings(...args),
    updatePreferredLocale: (...args: unknown[]) =>
      mocks.updatePreferredLocale(...args),
  };
});

vi.mock("@/lib/store", () => ({
  getCalendarPreferenceRevision: () => 0,
  useStore: (selector: (s: { loadSettings: typeof mocks.loadSettings }) => unknown) =>
    selector({ loadSettings: mocks.loadSettings }),
}));

vi.mock("@/public-demo/use-viewer-session", () => ({
  useViewerSession: () => ({
    data: { user: { id: "user-cache-1" } },
    isPending: false,
  }),
}));

vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: false, loading: false }),
}));

import SettingsBootstrap, {
  resetSettingsBootstrapSyncForTests,
} from "@/components/bootstrap/SettingsBootstrap";

describe("v2-activities bounded cache, clear & AbortSignal", () => {
  beforeEach(() => {
    clearActivityFeedCaches();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    clearActivityFeedCaches();
    vi.restoreAllMocks();
  });

  it("clears both feed and timeline caches via clearActivityFeedCaches", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      const target = String(url);
      if (target.includes("/timeline")) {
        return new Response(
          JSON.stringify({ items: [], nextCursor: null, totalActivities: 0 }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          items: [],
          externalActivityMirrors: [],
          nextPage: null,
          summary: { count: 0, totalDistance: 0, totalLoad: null },
        }),
        { status: 200 },
      );
    });

    await getV2ActivitiesFeed({ page: 1, perPage: 10 });
    await getActivityTimeline({ limit: 10 });
    expect(getActivityFeedCacheSizesForTests()).toEqual({ feed: 1, timeline: 1 });
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // Cache hit avoids additional fetch.
    await getV2ActivitiesFeed({ page: 1, perPage: 10 });
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // Clearing invalidates both caches.
    clearActivityFeedCaches();
    expect(getActivityFeedCacheSizesForTests()).toEqual({ feed: 0, timeline: 0 });
    await getV2ActivitiesFeed({ page: 1, perPage: 10 });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it("bounds cache size to MAX_ACTIVITY_FEED_CACHE_ENTRIES", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            items: [],
            externalActivityMirrors: [],
            nextPage: null,
            summary: { count: 0, totalDistance: 0, totalLoad: null },
          }),
          { status: 200 },
        ),
    );

    for (let page = 1; page <= MAX_ACTIVITY_FEED_CACHE_ENTRIES + 12; page += 1) {
      await getV2ActivitiesFeed({ page, perPage: 5 });
    }
    expect(getActivityFeedCacheSizesForTests().feed).toBeLessThanOrEqual(
      MAX_ACTIVITY_FEED_CACHE_ENTRIES,
    );
  });

  it("forwards AbortSignal to fetch and does not cache aborted requests", async () => {
    const controller = new AbortController();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(
      async (_url, init) => {
        expect(init?.signal).toBe(controller.signal);
        controller.abort();
        const err = new Error("Aborted");
        err.name = "AbortError";
        throw err;
      },
    );

    await expect(
      getV2ActivitiesFeed({ page: 99 }, { signal: controller.signal }),
    ).rejects.toThrow("Aborted");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(getActivityFeedCacheSizesForTests().feed).toBe(0);
  });
});

describe("getAiInfoStream reader cleanup", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("cancels and releases the stream reader when an SSE error event throws", async () => {
    const cancel = vi.fn().mockResolvedValue(undefined);
    const releaseLock = vi.fn();
    const read = vi
      .fn()
      .mockResolvedValueOnce({
        done: false,
        value: new TextEncoder().encode(
          'data: {"type":"error","code":"AI_STREAM_ERROR","message":"boom"}\n\n',
        ),
      });

    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        getReader: () => ({ read, cancel, releaseLock }),
      },
    } as unknown as Response);

    await expect(getAiInfoStream("act-1", vi.fn())).rejects.toThrow("boom");
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(releaseLock).toHaveBeenCalledTimes(1);
  });

  it("releases the stream reader on normal stream completion without cancelling", async () => {
    const cancel = vi.fn().mockResolvedValue(undefined);
    const releaseLock = vi.fn();
    const read = vi
      .fn()
      .mockResolvedValueOnce({
        done: false,
        value: new TextEncoder().encode('data: {"content":"hello"}\n\n'),
      })
      .mockResolvedValueOnce({ done: true, value: undefined });

    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        getReader: () => ({ read, cancel, releaseLock }),
      },
    } as unknown as Response);

    const chunks: string[] = [];
    await getAiInfoStream("act-1", (chunk) => chunks.push(chunk));
    expect(chunks).toEqual(["hello"]);
    expect(cancel).not.toHaveBeenCalled();
    expect(releaseLock).toHaveBeenCalledTimes(1);
  });
});

describe("SettingsBootstrap unified settings cache and locale idempotency", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    resetSettingsBootstrapSyncForTests();
    mocks.getUserSettings.mockResolvedValue({ UNIT_SYSTEM: "metric" });
    mocks.loadSettings.mockResolvedValue(undefined);
    mocks.updatePreferredLocale.mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    window.sessionStorage.clear();
    resetSettingsBootstrapSyncForTests();
  });

  it("hydrates settings through TanStack Query and skips PUT when sessionStorage already records userId:locale", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    window.sessionStorage.setItem("tl:preferred-locale-synced", "user-cache-1:zh");

    render(
      <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider locale="zh" messages={{}}>
          <SettingsBootstrap />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(mocks.loadSettings).toHaveBeenCalledWith({
        throwOnError: true,
        prefetchedSettings: { UNIT_SYSTEM: "metric" },
        captureRevision: 0,
      });
    });
    expect(mocks.getUserSettings).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(queryKeys.user.settings())).toEqual({
      UNIT_SYSTEM: "metric",
    });
    expect(mocks.updatePreferredLocale).not.toHaveBeenCalled();
  });

  it("skips PUT when cached settings already match current preferredLocale", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(queryKeys.user.settings(), {
      UNIT_SYSTEM: "metric",
      preferredLocale: "zh",
    });

    render(
      <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider locale="zh" messages={{}}>
          <SettingsBootstrap />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(mocks.updatePreferredLocale).not.toHaveBeenCalled();
  });
});

describe("usePMC shared recent window & slicing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("normalizes ISO dates and slices rows accurately", () => {
    expect(normalizePmcDateOnly("2026-12-12")).toBe("2026-12-12");
    const rows = [
      { date: "2026-12-01", fitness: 40, fatigue: 45, form: -5, value: 50 },
      { date: "2026-12-10", fitness: 42, fatigue: 46, form: -4, value: 60 },
      { date: "2026-12-12", fitness: 44, fatigue: 47, form: -3, value: 70 },
    ];
    expect(slicePmcSeries(rows, "2026-12-05", "2026-12-11")).toEqual([rows[1]]);
  });

  it("deduplicates overlapping 14d, 7d and 30d home PMC queries into a single /pmc/data request", async () => {
    const today = new Date();
    const fmt = (offsetDays: number) => {
      const d = new Date(today);
      d.setDate(d.getDate() + offsetDays);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    };

    mocks.apiFetch.mockImplementation(async (url: string) => {
      if (url === "/pmc/status") {
        return {
          ctl: 50,
          atl: 55,
          tsb: -5,
          acRatio: 1.1,
          monotony: 1.2,
          intensity: 1,
          restDays: 0,
        };
      }
      if (url === "/pmc/extremes") {
        return { model: "default", ctl: 60, atl: 70 };
      }
      if (url.startsWith("/pmc/data")) {
        return [
          { date: fmt(-20), fitness: 40, fatigue: 41, form: -1, value: 30 },
          { date: fmt(-3), fitness: 45, fatigue: 46, form: -1, value: 50 },
          { date: fmt(0), fitness: 50, fatigue: 55, form: -5, value: 80 },
        ];
      }
      return null;
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(
      () => ({
        dashboard: useDashboardPMC(),
        week: usePMCData({ startDate: fmt(-4), endDate: fmt(2) }),
        thirtyDays: usePMCData({ startDate: fmt(-29), endDate: fmt(0) }),
      }),
      { wrapper },
    );

    await waitFor(() => {
      expect(result.current.week.data).toHaveLength(2);
      expect(result.current.thirtyDays.data).toHaveLength(3);
    });

    const pmcDataCalls = mocks.apiFetch.mock.calls.filter(([url]) =>
      String(url).startsWith("/pmc/data"),
    );
    expect(pmcDataCalls).toHaveLength(1);
    expect(String(pmcDataCalls[0]?.[0])).toMatch(
      /^\/pmc\/data\?startDate=\d{4}-\d{2}-\d{2}&endDate=\d{4}-\d{2}-\d{2}$/,
    );
  });
});

describe("query-invalidation deduplication and cross-tab broadcast scope", () => {
  it("does not double-invalidate home.v2 or activity.planLink on ACTIVITY_LINK undo", async () => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, "invalidateQueries");
    await invalidateAfterCoachActionUndo(qc, "ACTIVITY_LINK");

    const serialized = spy.mock.calls.map(([arg]) =>
      JSON.stringify(arg?.queryKey),
    );
    expect(
      serialized.filter((key) => key === JSON.stringify(queryKeys.home.v2())),
    ).toHaveLength(1);
    expect(
      serialized.filter(
        (key) => key === JSON.stringify(queryKeys.activity.planLink()),
      ),
    ).toHaveLength(1);
    expect(
      serialized.filter(
        (key) => key === JSON.stringify(queryKeys.activity.cards()),
      ),
    ).toHaveLength(1);
  });

  it("marks ai-coach-messages stale with refetchType none on cross-tab plan-mutated broadcasts", () => {
    const originalBroadcastChannel = globalThis.BroadcastChannel;
    let capturedListener: ((event: MessageEvent) => void) | null = null;
    class FakeBroadcastChannel {
      onmessage: ((event: MessageEvent) => void) | null = null;
      constructor() {
        queueMicrotask(() => {
          capturedListener = this.onmessage;
        });
      }
      close() {}
    }
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);

    const qc = new QueryClient();
    const spy = vi.spyOn(qc, "invalidateQueries");
    const unsubscribe = subscribePlanMutationBroadcast(qc);

    return new Promise<void>((resolve) => {
      queueMicrotask(() => {
        capturedListener?.({
          data: { type: "plan-mutated", planId: "plan-1" },
        } as MessageEvent);
        const coachCall = spy.mock.calls.find(
          ([arg]) =>
            JSON.stringify(arg?.queryKey) ===
            JSON.stringify(["ai-coach-messages"]),
        );
        expect(coachCall?.[0]).toEqual({
          queryKey: ["ai-coach-messages"],
          refetchType: "none",
        });
        unsubscribe();
        vi.stubGlobal("BroadcastChannel", originalBroadcastChannel);
        resolve();
      });
    });
  });
});
