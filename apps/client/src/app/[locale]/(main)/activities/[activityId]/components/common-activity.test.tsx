import React, { Suspense } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { apiFetch } from "@/lib/api";
import CommonActivityDetail, { ActivityDetailContent } from "./common-activity";
const state = vi.hoisted(() => ({
  timeline: null as Promise<{ default: React.ComponentType }> | null,
  resolve: null as ((value: { default: React.ComponentType }) => void) | null,
  mounts: 0,
  chartConfig: {} as Record<string, boolean>,
  searchSection: null as string | null,
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => ({
    get: (key: string) => (key === "section" ? state.searchSection : null),
  }),
}));
vi.mock("next/dynamic", () => ({
  default: (_loader: unknown, options?: { loading?: React.ComponentType }) => {
    const Lazy = React.lazy(() => state.timeline!);
    const Loading = options?.loading;
    return (props: Record<string, unknown>) =>
      Loading ? (
        <Suspense fallback={<Loading />}>
          <Lazy {...props} />
        </Suspense>
      ) : (
        <Lazy {...props} />
      );
  },
}));
vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => (key: string) =>
    namespace.endsWith("Chart") ? `${namespace}.${key}` : key,
}));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/hooks/useActivityId", () => ({ useActivityId: () => "activity-1" }));
vi.mock("@/hooks/useActivities", () => ({
  useGetActivity: () => ({
    data: { sportType: "RUN", laps: [] },
    isLoading: false,
  }),
}));
vi.mock("@/hooks/useActivityDataChartConfig", () => ({
  useActivityDataChartConfig: () => ({ charts: state.chartConfig }),
}));
vi.mock("@/lib/activity-detail-policy", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/activity-detail-policy")>()),
  getActivityDetailPolicy: () => ({ group: "RUN", showMap: true }),
  isActivityDataChartAllowed: () => true,
  isActivityDetailTabVisible: () => true,
}));
vi.mock("@/lib/api", () => ({
  apiFetch: vi.fn(() => new Promise(() => {})),
}));
vi.mock("./Overview", () => ({
  default: () => <div data-testid="summary">活动摘要</div>,
}));
vi.mock("./ActivityMap", () => ({
  default: () => <div data-testid="map">活动地图</div>,
}));
vi.mock("./ActivityHeader", () => ({
  ActivityHeader: () => <h1>上午跑步</h1>,
}));
vi.mock("./AIAnalysis", () => {
  function Review() {
    React.useEffect(() => {
      state.mounts++;
    }, []);
    return <div data-testid="review">正在分析运动数据</div>;
  }
  return {
    default: Review,
    ActivityCoachReview: Review,
  };
});
vi.mock("./activity-analysis-link-context", () => ({
  ActivityAnalysisLinkProvider: ({ children }: React.PropsWithChildren) =>
    children,
}));
vi.mock("./heartRate/heartRatePage", () => ({ default: () => null }));
vi.mock("./power/power", () => ({ default: () => null }));
vi.mock("./pace/PacePage", () => ({ default: () => null }));
vi.mock("./slope/SlopeAnalysis", () => ({ default: () => null }));
vi.mock("./laps/ActivityLaps", () => ({ ActivityLaps: () => null }));
vi.mock("./ActivityConfigDialog", () => ({ ActivityConfigDialog: () => null }));
vi.mock("./charts/elevation-chart", () => ({
  OverviewElevationChart: () => <div data-testid="chart-elevation">elevation</div>,
}));
vi.mock("./charts/pace-chart", () => ({
  default: () => <div data-testid="chart-pace">pace</div>,
}));
vi.mock("./charts/cadence-chart", () => ({ default: () => <div>cadence</div> }));
vi.mock("./charts/stride-chart", () => ({ default: () => <div>stride</div> }));
vi.mock("./charts/heart-rate-chart", () => ({ default: () => <div>heartRate</div> }));
vi.mock("./charts/power-chart", () => ({ default: () => <div>power</div> }));
vi.mock("./charts/stance-time-chart", () => ({ default: () => <div>stanceTime</div> }));
vi.mock("./ActivityStrengthSection", () => ({
  ActivityStrengthSection: () => null,
}));
vi.mock("./ActivityWeatherCard", () => ({ ActivityWeatherCard: () => null }));
vi.mock("./running-dynamics/RunningDynamicsPage", () => ({
  default: () => null,
}));
vi.mock("./BestIntervals", () => ({ BestIntervals: () => null }));
vi.mock("@/components/activities/generic-activity-data-notice", () => ({
  GenericActivityDataNotice: () => null,
}));
describe("activity analysis tab loading boundary", () => {
  let queryClient: QueryClient;

  function renderDetail() {
    return render(
      <QueryClientProvider client={queryClient}>
        <Suspense fallback={<div>whole-page-loading</div>}>
          <CommonActivityDetail />
        </Suspense>
      </QueryClientProvider>,
    );
  }

  beforeEach(() => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: false });
    state.chartConfig = {};
    state.searchSection = null;
    vi.mocked(apiFetch).mockClear();
    vi.mocked(apiFetch).mockImplementation(() => new Promise(() => {}));
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    state.mounts = 0;
    state.timeline = new Promise((resolve) => {
      state.resolve = resolve;
    });
  });

  afterEach(() => {
    queryClient.clear();
  });
  it("renders compact horizontal tabs without timeline in embedded detail and resets to overview when activity changes", () => {
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <ActivityDetailContent activity={{ sportType: "RUN" }} activityId="activity-1" presentation="embedded" showPlanned={false} />
      </QueryClientProvider>,
    );
    expect(screen.queryByTestId("summary")).not.toBeInTheDocument();
    expect(screen.queryByTestId("map")).not.toBeInTheDocument();
    expect(screen.queryByTestId("review")).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "tabs.timeline" })).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "tabs.overview" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "tabs.lap" })).toBeVisible();
    expect(screen.getByRole("tab", { name: "tabs.heartrate" })).toBeVisible();
    expect(screen.getByRole("tab", { name: "tabs.power" })).toBeVisible();
    expect(screen.getByRole("tab", { name: "tabs.pace" })).toBeVisible();
    expect(screen.getByRole("tab", { name: "tabs.bestIntervals" })).toBeVisible();
    expect(screen.getByRole("group", { name: "PaceChart.title" })).toBeVisible();

    const power = screen.getByRole("tab", { name: "tabs.power" });
    const scroller = screen.getByRole("tablist").parentElement!;
    scroller.scrollLeft = 25;
    scroller.scrollTo = vi.fn();
    power.scrollIntoView = vi.fn();
    vi.spyOn(scroller, "getBoundingClientRect").mockReturnValue(new DOMRect(20, 100, 300, 52));
    vi.spyOn(power, "getBoundingClientRect").mockReturnValue(new DOMRect(300, 104, 90, 44));

    // Switching tabs updates active panel
    fireEvent.mouseDown(screen.getByRole("tab", { name: "tabs.power" }), { button: 0 });
    expect(screen.getByRole("tab", { name: "tabs.power" })).toHaveAttribute("aria-selected", "true");

    expect(power.scrollIntoView).not.toHaveBeenCalled();
    expect(scroller.scrollTo).toHaveBeenCalledWith({ left: 95 });
    expect(power).toHaveClass("min-h-11", "text-mobile-body");
    expect(screen.getByRole("tabpanel")).toHaveClass("min-h-[65dvh]");

    // Switching to another activity resets back to overview
    rerender(
      <QueryClientProvider client={queryClient}>
        <ActivityDetailContent activity={{ sportType: "RUN" }} activityId="activity-2" presentation="embedded" showPlanned={false} />
      </QueryClientProvider>,
    );
    expect(screen.getByRole("tab", { name: "tabs.overview" })).toHaveAttribute("aria-selected", "true");
  });

  it("reserves one labeled skeleton for every configured chart while requests are pending", () => {
    renderDetail();

    expect(screen.getByRole("tabpanel", { name: "tabs.overview" })).toHaveTextContent("loading");
    expect(screen.getAllByRole("status")).toHaveLength(7);
    expect(screen.getByRole("group", { name: "ElevationChart.title" })).toHaveTextContent("loading");
    expect(screen.getByTestId("summary")).toBeVisible();
    expect(screen.getByTestId("map")).toBeVisible();
  });

  it("does not reserve placeholders for disabled charts", () => {
    state.chartConfig = { "RUN:pace": false, "RUN:power": false };
    renderDetail();

    expect(screen.getAllByRole("status")).toHaveLength(5);
    expect(screen.queryByRole("group", { name: "PaceChart.title" })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "PowerChart.title" })).not.toBeInTheDocument();
  });

  it("shows ready charts without waiting for unrelated running dynamics requests", () => {
    queryClient.setQueryData(
      queryKeys.activity.metricSeries("activity-1", "enhancedAltitude"),
      { rows: [{ enhancedAltitude: 410 }], metadata: {} },
    );
    renderDetail();

    expect(screen.getByTestId("chart-elevation")).toBeVisible();
    expect(screen.getAllByRole("status")).toHaveLength(6);
    expect(screen.getByRole("group", { name: "PaceChart.title" })).toHaveTextContent("loading");
    expect(screen.getAllByRole("group").map((group) => group.getAttribute("aria-label"))).toEqual([
      "ElevationChart.title", "PaceChart.title", "CadenceChart.title", "StrideChart.title",
      "HeartRateChart.title", "PowerChart.title", "StanceTimeChart.title",
    ]);
  });

  it("replaces the loading state with charts when metric requests complete", async () => {
    let resolveMetrics!: (value: unknown) => void;
    vi.mocked(apiFetch).mockReturnValue(new Promise((resolve) => {
      resolveMetrics = resolve;
    }));
    renderDetail();
    expect(screen.getAllByRole("status")).toHaveLength(7);

    await act(async () => {
      resolveMetrics({ rows: [{ enhancedAltitude: 410 }], metadata: {} });
    });

    await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
    expect(screen.getByTestId("chart-elevation")).toBeVisible();
    const requestedUrls = vi.mocked(apiFetch).mock.calls.map(([url]) => url);
    expect(new Set(requestedUrls).size).toBe(requestedUrls.length);
  });

  it("replaces out-of-order responses in their existing chart slots", async () => {
    const requests = new Map<string, (value: unknown) => void>();
    vi.mocked(apiFetch).mockImplementation((url) => new Promise((resolve) => {
      requests.set(new URL(String(url), "https://example.test").searchParams.get("metric")!, resolve);
    }));
    renderDetail();
    const elevation = screen.getByRole("group", { name: "ElevationChart.title" });
    const pace = screen.getByRole("group", { name: "PaceChart.title" });

    await act(async () => {
      requests.get("speed")!({ rows: [{ speed: 2.8 }], metadata: {} });
    });

    await waitFor(() => expect(screen.getByTestId("chart-pace")).toBeVisible());
    expect(screen.getAllByRole("status")).toHaveLength(6);
    expect(screen.getByRole("group", { name: "PaceChart.title" })).toBe(pace);
    expect(screen.getByRole("group", { name: "ElevationChart.title" })).toBe(elevation);
    expect(elevation).toHaveTextContent("loading");
  });

  it("keeps summary and map mounted while the first timeline chunk loads", async () => {
    renderDetail();
    const summary = screen.getByTestId("summary"),
      map = screen.getByTestId("map");
    expect(screen.queryByTestId("review")).not.toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "tabs.timeline" }), {
      button: 0,
      ctrlKey: false,
    });
    expect(screen.getByRole("status")).toHaveTextContent("loading");
    expect(screen.queryByText("whole-page-loading")).not.toBeInTheDocument();
    expect(summary).toBeVisible();
    expect(map).toBeVisible();
    await act(async () => {
      state.resolve!({ default: () => <div>timeline-ready</div> });
    });
    expect(screen.getByText("timeline-ready")).toBeVisible();
    expect(screen.getByTestId("summary")).toBe(summary);
    expect(screen.getByTestId("map")).toBe(map);
    expect(state.mounts).toBe(0);
  });

  it("lands directly on the requested ?section= tab (e.g. timeline or laps)", () => {
    state.searchSection = "timeline";
    const first = renderDetail();
    expect(screen.getByRole("tab", { name: "tabs.timeline" })).toHaveAttribute(
      "data-state",
      "active",
    );
    first.unmount();

    state.searchSection = "laps";
    renderDetail();
    expect(screen.getByRole("tab", { name: "tabs.lap" })).toHaveAttribute(
      "data-state",
      "active",
    );
  });
});
