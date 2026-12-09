import { useContext } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CoachActivityPreviewContext,
  CoachChartPreviewContext,
  CoachLocalPreviewContext,
} from "@/app/[locale]/(main)/ai-coach/coach-preview-panel";
import CoachSidePanelRuntime, {
  resolveSidePanelChartHref,
  resolveSidePanelEntityHref,
  resolveSidePanelLocalHref,
} from "./CoachSidePanelRuntime";
import { coachWorkspaceBridge } from "./coach-workspace-bridge";

const routerPush = vi.hoisted(() => vi.fn());

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: routerPush }),
}));
vi.mock("@/api/ai-coach", () => ({
  fetchCoachSessionMessages: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/app/[locale]/(main)/ai-coach/coach-rows-to-ui-messages", () => ({
  coachRowsToUiMessages: () => [],
}));
vi.mock("@/app/[locale]/(main)/ai-coach/coach-runtime-provider", () => ({
  CoachRuntimeProvider: () => {
    const openActivity = useContext(CoachActivityPreviewContext);
    const openChart = useContext(CoachChartPreviewContext);
    const openLocal = useContext(CoachLocalPreviewContext);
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
      </div>
    );
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  coachWorkspaceBridge.setFocusDate(null);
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
    ).toBe("/plan");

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
    ).toBe("/health?date=2026-12-09");
    expect(resolveSidePanelChartHref({})).toBe("/analysis");

    expect(resolveSidePanelLocalHref({ kind: "fitness_metrics" })).toEqual({
      href: "/dashboard/fitness-metric",
    });
    expect(resolveSidePanelLocalHref({ kind: "competitions" })).toEqual({
      href: "/competitions",
    });
    expect(resolveSidePanelLocalHref({ kind: "athlete_memory" })).toEqual({
      href: "/account/athlete-memory",
    });
    expect(
      resolveSidePanelLocalHref({ kind: "day_markers", date: "2026-12-11" }),
    ).toEqual({
      href: "/calendar",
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
    expect(routerPush).toHaveBeenCalledWith("/health?date=2026-12-09");

    fireEvent.click(screen.getByRole("button", { name: "Open competitions" }));
    expect(routerPush).toHaveBeenCalledWith("/competitions");

    fireEvent.click(screen.getByRole("button", { name: "Open memory" }));
    expect(routerPush).toHaveBeenCalledWith("/account/athlete-memory");

    fireEvent.click(screen.getByRole("button", { name: "Open day markers" }));
    expect(coachWorkspaceBridge.getState().focusDate).toBe("2026-12-12");
    expect(routerPush).toHaveBeenCalledWith("/calendar");
  });
});
