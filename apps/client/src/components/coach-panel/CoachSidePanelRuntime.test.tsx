import { useContext } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import messages from "../../../../../packages/messages/client-core/zh.json";
import {
  CoachActivityPreviewContext,
  CoachChartPreviewContext,
  CoachConversationVariantContext,
  CoachLocalPreviewContext,
  CoachPlanGenerationPreviewContext,
  CoachSchedulePreviewContext,
} from "@/app/[locale]/(main)/ai-coach/coach-preview-panel";
import {
  CoachAssistantReadToolCards,
  CoachReadToolCard,
  CoachVolatileReadToolCards,
} from "@/app/[locale]/(main)/ai-coach/coach-read-tool-cards";
import { resolveActivityDetailSectionParam } from "@/lib/activity-detail-policy";
import { CoachCourseDetailProvider } from "./CoachCourseChangeTarget";
import CoachSidePanelRuntime, {
  resolveSidePanelChartHref,
  resolveSidePanelEntityHref,
  resolveSidePanelLocalHref,
} from "./CoachSidePanelRuntime";
import { coachWorkspaceBridge } from "./coach-workspace-bridge";

const routerPush = vi.hoisted(() => vi.fn());
const setPanelOpen = vi.hoisted(() => vi.fn());
const mockPcViewport = vi.hoisted(() => ({ value: true as boolean | undefined }));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: routerPush }),
  usePathname: () => "/dashboard",
  Link: ({ href, children, onClick, ...rest }: any) => (
    <a
      href={href}
      onClick={(event) => {
        onClick?.(event);
        event.preventDefault();
      }}
      {...rest}
    >
      {children}
    </a>
  ),
}));
vi.mock("@/hooks/use-mobile", () => ({
  usePcViewport: () => mockPcViewport.value,
}));
vi.mock("./CoachPanelProvider", () => ({
  useCoachPanel: () => ({
    open: true,
    visible: true,
    setOpen: setPanelOpen,
  }),
}));
vi.mock("@/components/workout/WorkoutRenderer", () => ({
  WorkoutRenderer: () => <div data-testid="workout-renderer" />,
}));
vi.mock("@/api/usePlans", () => ({
  usePlanDetail: () => ({ data: undefined }),
}));
vi.mock("@/api/ai-coach", () => ({
  aiCoachMessagesQueryKey: (sid: string) => ["ai-coach-messages", sid] as const,
  fetchCoachSessionMessages: vi.fn().mockResolvedValue([]),
  fetchPendingCourseChanges: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/api/plans", () => ({
  getActivePlan: vi.fn().mockResolvedValue({ plan: { id: "plan-1" } }),
  getPlanWorkoutDetail: vi.fn().mockResolvedValue({
    id: "w-1",
    name: "Threshold Run",
    sportType: "RUN",
    scheduledDate: "2026-12-10",
  }),
  fetchIndependentWorkoutDraft: vi.fn(),
}));
vi.mock("@/app/[locale]/(main)/calendar/components/use-calendar-working-draft", () => ({
  calendarWorkingDraftQueryOptions: () => ({
    queryKey: ["calendar-working-draft", "plan-1"],
    queryFn: async () => null,
  }),
}));
vi.mock("@/app/[locale]/(main)/calendar/components/CalendarWorkoutInspector", () => ({
  CalendarWorkoutInspector: ({ workout }: { workout: { name?: string } }) => (
    <div data-testid="calendar-workout-inspector">{workout.name}</div>
  ),
}));
vi.mock("@/app/[locale]/(main)/calendar/components/CalendarWorkoutPreviewDetails", () => ({
  CalendarWorkoutPreviewDetails: ({ workout }: { workout: { name?: string } }) => (
    <div data-testid="calendar-workout-preview">{workout.name}</div>
  ),
}));
vi.mock("@/app/[locale]/(main)/ai-coach/coach-rows-to-ui-messages", () => ({
  coachRowsToUiMessages: () => [],
}));
const runtimePropsSpy = vi.hoisted(() => vi.fn());
vi.mock("@/app/[locale]/(main)/ai-coach/coach-runtime-provider", () => ({
  CoachRuntimeProvider: (props: Record<string, unknown>) => {
    runtimePropsSpy(props);
    const openActivity = useContext(CoachActivityPreviewContext);
    const openChart = useContext(CoachChartPreviewContext);
    const openLocal = useContext(CoachLocalPreviewContext);
    const schedule = useContext(CoachSchedulePreviewContext);
    const openPlan = useContext(CoachPlanGenerationPreviewContext);
    return (
      <div>
        <button
          type="button"
          onClick={() =>
            openActivity?.(
              {
                kind: "activity_detail",
                hashId: "act-hash/123",
                section: "overview",
              },
              "Morning Run",
            )
          }
        >
          Open activity overview
        </button>
        <button
          type="button"
          onClick={() =>
            openActivity?.(
              {
                kind: "activity_detail",
                hashId: "act-hash-456",
                section: "timeline",
              },
              "Intervals",
            )
          }
        >
          Open activity timeline
        </button>
        <button
          type="button"
          onClick={() =>
            openActivity?.({ kind: "athlete_overview" }, "Dashboard")
          }
        >
          Open overview
        </button>
        <button
          type="button"
          onClick={() =>
            openChart?.(
              {
                messageId: "m1",
                deliveryId: "d1",
                fingerprint: "fp1",
                source: "HEALTH",
                date: "2026-12-09",
              },
              "HRV",
            )
          }
        >
          Open health chart
        </button>
        <button
          type="button"
          onClick={() =>
            openLocal?.("c1", "Competitions", <div />, { kind: "competitions" })
          }
        >
          Open competitions
        </button>
        <button
          type="button"
          onClick={() =>
            openLocal?.("mem1", "Memory", <div />, { kind: "athlete_memory" })
          }
        >
          Open memory
        </button>
        <button
          type="button"
          onClick={() =>
            openLocal?.("dm1", "Day markers", <div />, {
              kind: "day_markers",
              date: "2026-12-12",
            })
          }
        >
          Open day markers
        </button>
        <button
          type="button"
          onClick={() =>
            schedule?.openPublishedCalendar?.("pub-1", "2026-12-15")
          }
        >
          Open published calendar
        </button>
        <button
          type="button"
          onClick={() => schedule?.openAdjustment?.("adj-1", "2026-12-16")}
        >
          Open adjustment
        </button>
        <button
          type="button"
          onClick={() =>
            openActivity?.(
              {
                kind: "plan_detail",
                planId: "p1",
                title: "Primary",
                startDate: "2026-12-22",
              },
              "Primary",
            )
          }
        >
          Open plan detail with date
        </button>
        <button type="button" onClick={() => openPlan?.("run-1")}>
          Open plan page
        </button>
      </div>
    );
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mockPcViewport.value = true;
  coachWorkspaceBridge.setFocusDate(null);
  window.history.pushState({}, "", "/");
});

describe("CoachSidePanelRuntime dual-container routing (G5 + G10)", () => {
  it("resolves activity_detail by encoded hashId with optional section instead of falling back to home", () => {
    expect(
      resolveSidePanelEntityHref({
        kind: "activity_detail",
        hashId: "abc/123",
        section: "overview",
      }),
    ).toBe("/activities/abc%2F123");

    expect(
      resolveSidePanelEntityHref({
        kind: "activity_detail",
        hashId: "xyz-99",
        section: "timeline",
      }),
    ).toBe("/activities/xyz-99?section=timeline");

    expect(
      resolveSidePanelEntityHref({
        kind: "plan_detail",
        planId: "p1",
        title: "Primary",
      }),
    ).toBe("/calendar");

    expect(
      resolveSidePanelEntityHref({
        kind: "plan_detail",
        planId: "p1",
        title: "Primary",
        startDate: "2026-12-21T00:00:00Z",
      }),
    ).toBe("/calendar?date=2026-12-21");

    expect(resolveSidePanelEntityHref({ kind: "athlete_overview" })).toBe(
      "/dashboard",
    );
  });

  it("resolves chart and local non-calendar targets to their dedicated app pages", () => {
    expect(resolveSidePanelChartHref({ source: "PMC" })).toBe("/metrics/pmc");
    expect(resolveSidePanelChartHref({ measure: "CTL" })).toBe("/metrics/pmc");
    expect(resolveSidePanelChartHref({ measure: "CS" })).toBe("/metrics/pace");
    expect(resolveSidePanelChartHref({ measure: "FTP" })).toBe("/metrics/power");
    expect(resolveSidePanelChartHref({ measure: "LTHR" })).toBe("/metrics/hr");
    expect(
      resolveSidePanelChartHref({ source: "HEALTH", date: "2026-12-09" }),
    ).toBe("/?section=health&date=2026-12-09");
    expect(resolveSidePanelChartHref({ source: "HEALTH" })).toBe(
      "/?section=health",
    );
    expect(
      resolveSidePanelChartHref({
        source: "HEALTH",
        measure: "hrv",
        date: "2026-12-09",
      }),
    ).toBe("/?section=health&date=2026-12-09&metric=hrv");
    expect(resolveSidePanelChartHref({})).toBe("/dashboard");
    expect(
      resolveSidePanelLocalHref({
        kind: "metric_card",
        deepLink: { target: "analysis" },
      }),
    ).toEqual({ href: "/dashboard" });
    expect(resolveSidePanelLocalHref()).toEqual({ href: "/dashboard" });

    expect(
      resolveSidePanelLocalHref({ kind: "health", date: "2026-12-09" }),
    ).toEqual({ href: "/?section=health&date=2026-12-09" });
    expect(resolveSidePanelLocalHref({ kind: "health" })).toEqual({
      href: "/?section=health",
    });
    expect(resolveSidePanelLocalHref({ kind: "fitness_metrics" })).toEqual({
      href: "/?section=fitness-metric",
    });
    expect(
      resolveSidePanelLocalHref({
        kind: "training_zones",
        tab: "pace",
        sport: "RUN",
      }),
    ).toEqual({
      href: "/account?zoneTab=pace&sport=RUN#zones",
    });
    expect(resolveSidePanelLocalHref({ kind: "competitions" })).toEqual({
      href: "/competitions",
    });
    expect(
      resolveSidePanelLocalHref({
        kind: "competitions",
        eventId: "ev-42",
        year: "2027",
      }),
    ).toEqual({
      href: "/competitions?eventId=ev-42&year=2027",
    });
    expect(resolveSidePanelLocalHref({ kind: "activities" })).toEqual({
      href: "/activities",
    });
    expect(
      resolveSidePanelLocalHref({ kind: "activities", hashId: "act/99" }),
    ).toEqual({
      href: "/activities/act%2F99",
    });
    expect(resolveSidePanelLocalHref({ kind: "athlete_memory" })).toEqual({
      href: "/account/athlete-memory",
    });
    expect(
      resolveSidePanelLocalHref({ kind: "day_markers", date: "2026-12-11" }),
    ).toEqual({
      href: "/calendar?date=2026-12-11",
      focusDate: "2026-12-11",
    });
  });

  it("routes clicked activity, chart, and non-calendar local cards from side panel to dedicated pages", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <CoachSidePanelRuntime sid="sid-1" onPersistSid={vi.fn()} />
      </QueryClientProvider>,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "Open activity overview" }),
    );
    expect(routerPush).toHaveBeenCalledWith("/activities/act-hash%2F123");

    fireEvent.click(
      screen.getByRole("button", { name: "Open activity timeline" }),
    );
    expect(routerPush).toHaveBeenCalledWith(
      "/activities/act-hash-456?section=timeline",
    );

    fireEvent.click(screen.getByRole("button", { name: "Open overview" }));
    expect(routerPush).toHaveBeenCalledWith("/dashboard");

    fireEvent.click(screen.getByRole("button", { name: "Open health chart" }));
    expect(routerPush).toHaveBeenCalledWith("/?section=health&date=2026-12-09");

    fireEvent.click(screen.getByRole("button", { name: "Open competitions" }));
    expect(routerPush).toHaveBeenCalledWith("/competitions");

    fireEvent.click(screen.getByRole("button", { name: "Open memory" }));
    expect(routerPush).toHaveBeenCalledWith("/account/athlete-memory");

    fireEvent.click(screen.getByRole("button", { name: "Open day markers" }));
    expect(coachWorkspaceBridge.getState().focusDate).toBe("2026-12-12");
    expect(routerPush).toHaveBeenCalledWith("/calendar?date=2026-12-12");
    expect(setPanelOpen).not.toHaveBeenCalled();
  });

  it("preserves target focusDate on published calendar & adjustment clicks and scrolls in place when already on /calendar", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <CoachSidePanelRuntime sid="sid-cal" onPersistSid={vi.fn()} />
      </QueryClientProvider>,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "Open published calendar" }),
    );
    expect(coachWorkspaceBridge.getState().focusDate).toBe("2026-12-15");
    expect(routerPush).toHaveBeenCalledWith("/calendar?date=2026-12-15");

    routerPush.mockClear();
    window.history.pushState({}, "", "/zh/calendar");
    fireEvent.click(screen.getByRole("button", { name: "Open adjustment" }));
    expect(coachWorkspaceBridge.getState().focusDate).toBe("2026-12-16");
    expect(routerPush).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole("button", { name: "Open plan detail with date" }),
    );
    expect(coachWorkspaceBridge.getState().focusDate).toBe("2026-12-22");
    expect(routerPush).not.toHaveBeenCalled();

    coachWorkspaceBridge.setFocusDate(null);
    fireEvent.click(screen.getByRole("button", { name: "Open plan page" }));
    expect(coachWorkspaceBridge.getState().focusDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(routerPush).not.toHaveBeenCalled();
  });

  it("auto-closes the side panel on narrow/mobile viewports when navigating from any card", async () => {
    mockPcViewport.value = false;
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <CoachSidePanelRuntime sid="sid-narrow" onPersistSid={vi.fn()} />
      </QueryClientProvider>,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "Open activity timeline" }),
    );
    expect(setPanelOpen).toHaveBeenCalledWith(false);
    expect(routerPush).toHaveBeenCalledWith(
      "/activities/act-hash-456?section=timeline",
    );

    setPanelOpen.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Open health chart" }));
    expect(setPanelOpen).toHaveBeenCalledWith(false);

    setPanelOpen.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Open competitions" }));
    expect(setPanelOpen).toHaveBeenCalledWith(false);

    setPanelOpen.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Open plan page" }));
    expect(setPanelOpen).toHaveBeenCalledWith(false);
    expect(routerPush).toHaveBeenCalledWith("/calendar");
  });

  it("routes PlanDayViewCard to /calendar in side panel (embedded) and opens workout Dialog in /ai-coach (page)", async () => {
    const payload = {
      kind: "plan_day_view",
      date: "2026-12-10",
      plan: { id: "plan-1", title: "Primary Plan" },
      outsidePlanRange: false,
      workouts: [
        {
          id: "w-1",
          workoutId: "w-1",
          name: "Threshold Run",
          sportType: "RUN",
          status: "PLANNED",
          date: "2026-12-10",
          text: "work 30m",
        },
      ],
    };

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const embeddedView = render(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="zh" messages={messages}>
          <CoachCourseDetailProvider mode="embedded">
            <CoachReadToolCard name="PlanDayView" input={payload} />
          </CoachCourseDetailProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    const link = screen.getByRole("link", { name: "Threshold Run" });
    expect(link).toHaveAttribute("href", "/calendar?date=2026-12-10");
    fireEvent.click(link);
    expect(coachWorkspaceBridge.getState().focusDate).toBe("2026-12-10");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    embeddedView.unmount();

    render(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="zh" messages={messages}>
          <CoachCourseDetailProvider mode="page">
            <CoachReadToolCard name="PlanDayView" input={payload} />
          </CoachCourseDetailProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    const button = screen.getByRole("button", { name: "Threshold Run" });
    fireEvent.click(button);
    expect(await screen.findByTestId("calendar-workout-inspector")).toHaveTextContent(
      "Threshold Run",
    );
  });

  it("keeps read tool cards strictly single-column in embedded side panel mode and routes plan_detail fallback to /plan", () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const cards = [
      {
        name: "CoachDetailView",
        input: { kind: "plan_detail", planId: "legacy-plan-id", title: "Primary" },
      },
    ];

    const { container, rerender } = render(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="zh" messages={messages}>
          <CoachConversationVariantContext.Provider value="embedded">
            <CoachVolatileReadToolCards cards={cards} />
          </CoachConversationVariantContext.Provider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    const embeddedGrid = container.querySelector(".grid");
    expect(embeddedGrid?.className).toContain("grid-cols-1");
    expect(embeddedGrid?.className).not.toContain("@[460px]:grid-cols-2");
    expect(screen.getByRole("link", { name: /Primary/ })).toHaveAttribute(
      "href",
      "/calendar",
    );

    rerender(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="zh" messages={messages}>
          <CoachConversationVariantContext.Provider value="page">
            <CoachVolatileReadToolCards cards={cards} />
          </CoachConversationVariantContext.Provider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
    const pageGrid = container.querySelector(".grid");
    expect(pageGrid?.className).toContain("@[460px]:grid-cols-2");

    // Also verify CoachAssistantReadToolCards respects explicit variant="embedded"
    const msg = {
      id: "m-1",
      role: "assistant",
      parts: [],
      metadata: {
        coachMessage: {
          content: [
            {
              type: "tool_use",
              id: "t-1",
              name: "CoachDetailView",
              input: { kind: "athlete_overview" },
            },
          ],
        },
      },
    } as any;
    const { container: assistantContainer } = render(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="zh" messages={messages}>
          <CoachAssistantReadToolCards message={msg} variant="embedded" />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
    const assistantGrid = assistantContainer.querySelector(".grid");
    expect(assistantGrid).not.toBeNull();
    expect(assistantGrid?.className).toContain("grid-cols-1");
    expect(assistantGrid?.className).not.toContain("@[460px]:grid-cols-2");
  });

  it("maps activity ?section= query parameters cleanly to ActivityDetailSection tabs", () => {
    expect(resolveActivityDetailSectionParam("timeline")).toBe("timeline");
    expect(resolveActivityDetailSectionParam("laps")).toBe("lap");
    expect(resolveActivityDetailSectionParam("lap")).toBe("lap");
    expect(resolveActivityDetailSectionParam("overview")).toBe("overview");
    expect(resolveActivityDetailSectionParam("heartrate")).toBe("heartrate");
    expect(resolveActivityDetailSectionParam("hr")).toBe("heartrate");
    expect(resolveActivityDetailSectionParam("power")).toBe("power");
    expect(resolveActivityDetailSectionParam("pace")).toBe("pace");
    expect(resolveActivityDetailSectionParam("running_dynamics")).toBe(
      "runningDynamics",
    );
    expect(resolveActivityDetailSectionParam("best_intervals")).toBe(
      "bestIntervals",
    );
    expect(resolveActivityDetailSectionParam("unknown-section")).toBeNull();
    expect(resolveActivityDetailSectionParam(null)).toBeNull();
  });

  it("does not fetch messages or mount runtime queries while side panel is closed", async () => {
    const { fetchCoachSessionMessages } = await import("@/api/ai-coach");
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <CoachSidePanelRuntime
          sid="sid-closed"
          visible={false}
          onPersistSid={vi.fn()}
        />
      </QueryClientProvider>,
    );

    expect(fetchCoachSessionMessages).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: "Open activity overview" }),
    ).not.toBeInTheDocument();
  });

  it("mounts CoachRuntimeProvider with embedded variant and sidebar containerSurface", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <CoachSidePanelRuntime sid="sid-surface" onPersistSid={vi.fn()} />
      </QueryClientProvider>,
    );

    await screen.findByRole("button", { name: "Open activity overview" });
    expect(runtimePropsSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        sid: "sid-surface",
        variant: "embedded",
        containerSurface: "sidebar",
      }),
    );
  });

  it("P1-1: waits for fresh server messages instead of mounting with stale cached messages on reopen", async () => {
    const { fetchCoachSessionMessages } = await import("@/api/ai-coach");
    let resolveFetch!: (rows: unknown[]) => void;
    vi.mocked(fetchCoachSessionMessages).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFetch = (rows) => resolve(rows as never);
        }),
    );

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const key = ["ai-coach-messages", "sid-stale"] as const;
    client.setQueryData(key, [{ id: "old-1", role: "user", content: "old" }]);
    await client.invalidateQueries({ queryKey: key, refetchType: "none" });

    render(
      <QueryClientProvider client={client}>
        <CoachSidePanelRuntime sid="sid-stale" onPersistSid={vi.fn()} />
      </QueryClientProvider>,
    );

    // Must NOT mount CoachRuntimeProvider prematurely with stale cached data while fetching
    expect(runtimePropsSpy).not.toHaveBeenCalled();

    resolveFetch([
      { id: "old-1", role: "user", content: "old" },
      { id: "new-2", role: "assistant", content: "fresh reply" },
    ]);

    await screen.findByRole("button", { name: "Open activity overview" });
    expect(runtimePropsSpy).toHaveBeenCalledTimes(1);
  });
});
