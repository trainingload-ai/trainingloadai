import { useContext, useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import zh from "../../../../../../../packages/messages/client-core/zh.json";
import {
  CoachConversationVariantContext,
  CoachLocalPreviewContext,
  CoachPreviewPanel,
  CoachSchedulePreviewContext,
} from "./coach-preview-panel";
import { resolveReadTabFullPageTarget, useCoachReadTabs } from "./coach-read-workspace";
import { CoachReadToolCard } from "./coach-read-tool-cards";
import { ProfileZoneRangesCard } from "./profile-zone-ranges-card";
import { CoachPendingProposalList } from "@/components/coach-panel/CoachPendingProposalItems";
import {
  CoachCourseChangeTarget,
  CoachCourseDetailProvider,
} from "@/components/coach-panel/CoachCourseChangeTarget";
import type { CoachPendingEntityProposal } from "@shared/coach-pending-proposal";

vi.mock("@/i18n/navigation", () => ({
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
  usePcViewport: () => true,
}));
vi.mock("@/components/coach-panel/CoachPanelProvider", () => ({
  useCoachPanel: () => ({ open: true, visible: true, setOpen: vi.fn() }),
}));
vi.mock("@/lib/store", () => ({
  useStore: (selector?: (state: { systemUnit: string }) => unknown) =>
    selector ? selector({ systemUnit: "metric" }) : { systemUnit: "metric" },
}));
vi.mock("./coach-activity-preview", () => ({
  CoachActivityPreview: ({
    view,
    onSectionChange,
  }: {
    view: { hashId: string; section: string };
    onSectionChange: (section: string) => void;
  }) => (
    <div data-testid="mock-activity-preview">
      <span>{view.hashId}</span>
      <button type="button" onClick={() => onSectionChange("timeline")}>
        Switch timeline
      </button>
    </div>
  ),
}));
vi.mock("./coach-chart-preview", () => ({
  CoachChartPreview: () => <div data-testid="mock-chart-preview" />,
}));
vi.mock("@/components/plan/mobile-plan-detail", () => ({
  MobilePlanDetailSheet: () => <div data-testid="mock-plan-detail" />,
}));
vi.mock("../dashboard/components/Overview/Overview", () => ({
  default: () => <div data-testid="mock-overview" />,
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function ReadTabsHarness() {
  const [openedIds, setOpenedIds] = useState<string[]>([]);
  const [selection, setSelection] = useState<string | null>(null);
  const read = useCoachReadTabs("sid-140", {
    selection,
    openedIds,
    openTab: (id) => {
      setOpenedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
      setSelection(id);
    },
    close: () => {
      setOpenedIds([]);
      setSelection(null);
    },
  });

  return (
    <div>
      <button
        type="button"
        onClick={() =>
          read.openLocal("metric-1", "PMC", <div>PMC body</div>, {
            kind: "metric_card",
            deepLink: {
              target: "pmc",
              params: { from: "2026-10-01", to: "2026-12-01" },
            },
          })
        }
      >
        Open metric tab
      </button>
      <button
        type="button"
        onClick={() =>
          read.openEntity(
            { kind: "activity_detail", hashId: "act-42", section: "overview" },
            "Morning Run",
          )
        }
      >
        Open activity tab
      </button>
      <button
        type="button"
        onClick={() => read.openEntity({ kind: "athlete_overview" }, "Overview")}
      >
        Open overview tab
      </button>
      {selection ? (
        <CoachPreviewPanel
          onClose={read.close}
          onTabClose={(id, nextId) => {
            setOpenedIds((prev) => prev.filter((item) => item !== id));
            setSelection(nextId);
          }}
          tabOrder={openedIds}
          value={selection}
          onValueChange={setSelection}
          tabs={read.tabs}
        />
      ) : null}
    </div>
  );
}

describe("Item 140: 3-tier /ai-coach container convergence & full-page preview links", () => {
  it("Tier 1: preserves target in useCoachReadTabs.openLocal and renders Open full page links on every split tab", async () => {
    render(
      <NextIntlClientProvider locale="zh" messages={zh}>
        <ReadTabsHarness />
      </NextIntlClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open metric tab" }));
    const metricLink = screen.getByRole("link", { name: "在完整页面打开" });
    expect(metricLink).toHaveAttribute(
      "href",
      "/metrics/pmc?from=2026-10-01&to=2026-12-01",
    );

    fireEvent.click(screen.getByRole("button", { name: "Open activity tab" }));
    expect(
      screen.getByRole("link", { name: "在完整页面打开" }),
    ).toHaveAttribute("href", "/activities/act-42");

    fireEvent.click(screen.getByRole("button", { name: "Open overview tab" }));
    expect(
      screen.getByRole("link", { name: "在完整页面打开" }),
    ).toHaveAttribute("href", "/dashboard");

    expect(
      resolveReadTabFullPageTarget({
        kind: "plan_detail",
        planId: "p1",
        title: "Primary",
        startDate: "2026-12-14",
      }),
    ).toEqual({
      href: "/calendar?date=2026-12-14",
      focusDate: "2026-12-14",
    });
  });

  it("Tier 2: opens non-calendar entity proposals (and hashless activity_delete) in a compact Dialog in /ai-coach, while activity_delete with hashId opens right split panel with red warning", () => {
    const openLocal = vi.fn();
    const onWithdraw = vi.fn();
    const proposals: CoachPendingEntityProposal[] = [
      {
        id: "prop-comp",
        category: "competitions",
        decisionType: "COMPETITION_EVENT_MUTATION",
        state: "PROPOSED",
        summary: "Add Spring Half",
        payload: {
          kind: "competition_event_mutation",
          action: "CREATE",
          eventId: "ev-88",
          title: "Spring Half",
          sportType: "RUN",
          startDate: "2027-04-18",
          importance: "HIGH",
        },
        createdAt: "2026-12-11T00:00:00Z",
      },
      {
        id: "prop-del-no-hash",
        category: "activities",
        decisionType: "ACTIVITY_DELETE",
        state: "PROPOSED",
        summary: "Delete unknown run",
        payload: {
          kind: "activity_delete",
          hashId: "",
          activityName: "Duplicate Run",
          activityDate: "2026-12-10",
          sportType: "RUN",
        },
        createdAt: "2026-12-11T00:00:00Z",
      },
      {
        id: "prop-del-with-hash",
        category: "activities",
        decisionType: "ACTIVITY_DELETE",
        state: "PROPOSED",
        summary: "Delete Morning Run",
        payload: {
          kind: "activity_delete",
          hashId: "act-del-1",
          activityName: "Morning Run",
          activityDate: "2026-12-10",
          sportType: "RUN",
        },
        createdAt: "2026-12-11T00:00:00Z",
      },
    ];

    render(
      <NextIntlClientProvider locale="zh" messages={zh}>
        <CoachConversationVariantContext.Provider value="page">
          <CoachLocalPreviewContext.Provider value={openLocal}>
            <CoachPendingProposalList
              proposals={proposals}
              onWithdraw={onWithdraw}
            />
          </CoachLocalPreviewContext.Provider>
        </CoachConversationVariantContext.Provider>
      </NextIntlClientProvider>,
    );

    // Competition proposal opens compact Dialog (NOT openLocal)
    fireEvent.click(screen.getByRole("button", { name: /^新增 Spring Half/ }));
    expect(openLocal).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("data-coach-proposal-dialog");
    expect(screen.getByRole("link", { name: "在完整页面打开" })).toHaveAttribute(
      "href",
      "/competitions?eventId=ev-88&year=2027",
    );
    fireEvent.click(screen.getByRole("button", { name: "撤销这项变更" }));
    expect(onWithdraw).toHaveBeenCalledWith("prop-comp");

    // Hashless activity_delete opens compact Dialog with fallback link to /activities (NOT /analysis)
    fireEvent.click(screen.getByRole("button", { name: /^删除 Duplicate Run/ }));
    expect(openLocal).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveAttribute(
      "data-activity-delete-warning",
    );
    const activitiesLink = screen.getByRole("link", { name: "在完整页面打开" });
    expect(activitiesLink).toHaveAttribute("href", "/activities");
    fireEvent.click(activitiesLink);

    // activity_delete WITH hashId opens right-hand split panel with red warning + activities/:hashId target
    fireEvent.click(screen.getByRole("button", { name: /^删除 Morning Run/ }));
    expect(openLocal).toHaveBeenCalledWith(
      "pending-proposal:prop-del-with-hash",
      "Morning Run",
      expect.anything(),
      { kind: "activities", hashId: "act-del-1" },
    );
    const drawerNode = openLocal.mock.calls[0]?.[2];
    const drawerView = render(
      <NextIntlClientProvider locale="zh" messages={zh}>
        {drawerNode}
      </NextIntlClientProvider>,
    );
    expect(
      drawerView.container.querySelector("[data-activity-delete-warning]"),
    ).toBeInTheDocument();
  });

  it("Tier 2: opens ProfileZoneRangesCard in a compact Dialog in /ai-coach and routes directly in Side Panel", () => {
    const openLocal = vi.fn();
    const payload = {
      kind: "profile_zone_ranges",
      sportType: "RUN",
      focusMetric: "pace",
      pace: {
        configured: true,
        benchmark: "CS 4:15/km",
        zones: [{ order: 1, name: "Z1 Easy", min: 0.3, max: 0.35 }],
      },
      heartRate: {
        configured: true,
        benchmark: "LTHR 172",
        zones: [{ order: 1, name: "Z1 Easy", min: 110, max: 135 }],
      },
    };

    const { rerender } = render(
      <NextIntlClientProvider locale="zh" messages={zh}>
        <CoachConversationVariantContext.Provider value="page">
          <CoachLocalPreviewContext.Provider value={openLocal}>
            <ProfileZoneRangesCard payload={payload} />
          </CoachLocalPreviewContext.Provider>
        </CoachConversationVariantContext.Provider>
      </NextIntlClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /配速/ }));
    expect(openLocal).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("data-coach-zone-ranges-dialog");
    expect(screen.getByRole("link", { name: "区间设置" })).toHaveAttribute(
      "href",
      "/account?zoneTab=pace&sport=RUN#zones",
    );

    // Side Panel (embedded) routes via openLocal with training_zones target
    rerender(
      <NextIntlClientProvider locale="zh" messages={zh}>
        <CoachConversationVariantContext.Provider value="embedded">
          <CoachLocalPreviewContext.Provider value={openLocal}>
            <ProfileZoneRangesCard payload={payload} />
          </CoachLocalPreviewContext.Provider>
        </CoachConversationVariantContext.Provider>
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /配速/ }));
    expect(openLocal).toHaveBeenCalledWith(
      expect.any(String),
      "配速",
      expect.anything(),
      { kind: "training_zones", tab: "pace", sport: "RUN" },
    );
  });

  it("Tier 2 guard: CoachCourseChangeTarget without workoutId stays in /ai-coach by opening calendar preview instead of navigating away", () => {
    const openPublishedCalendar = vi.fn();
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="zh" messages={zh}>
          <CoachSchedulePreviewContext.Provider
            value={{
              open: vi.fn(),
              openPublishedCalendar,
              cancelledDecisionId: null,
              initialMove: undefined,
            }}
          >
            <CoachCourseDetailProvider mode="page">
              <CoachCourseChangeTarget date="2026-12-14">
                Easy Run
              </CoachCourseChangeTarget>
            </CoachCourseDetailProvider>
          </CoachSchedulePreviewContext.Provider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    expect(screen.queryByRole("link")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Easy Run" }));
    expect(openPublishedCalendar).toHaveBeenCalledWith("", "2026-12-14");
  });

  it("Tier 3: ProfileZonesCard and CompetitionEventsCard link directly to business pages without opening empty shell tabs", () => {
    const openLocal = vi.fn();
    render(
      <NextIntlClientProvider locale="zh" messages={zh}>
        <CoachConversationVariantContext.Provider value="page">
          <CoachLocalPreviewContext.Provider value={openLocal}>
            <CoachReadToolCard
              name="ProfileZones"
              input={{
                kind: "profile_zones",
                ftp: 260,
                lthr: 172,
                maxHeartRate: 190,
                zoneAvailability: {
                  hasHeartRateZones: true,
                  hasPaceZones: true,
                  hasPowerZones: true,
                },
              }}
            />
            <CoachReadToolCard
              name="CompetitionEvents"
              input={{
                kind: "competition_events",
                startDate: "2026-12-01",
                endDate: "2027-06-01",
                total: 1,
                events: [
                  { title: "Spring Marathon", startDate: "2027-04-18" },
                ],
              }}
            />
          </CoachLocalPreviewContext.Provider>
        </CoachConversationVariantContext.Provider>
      </NextIntlClientProvider>,
    );

    const links = screen.getAllByRole("link");
    expect(links.map((el) => el.getAttribute("href"))).toEqual([
      "/dashboard/fitness-metric",
      "/competitions",
    ]);
    for (const link of links) {
      fireEvent.click(link);
    }
    expect(openLocal).not.toHaveBeenCalled();
  });
});
