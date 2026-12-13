import { useContext } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import zh from "../../../../../../../packages/messages/client-core/zh.json";
import { CoachConversationWorkspace } from "./coach-conversation-workspace";
import {
  CoachActivityPreviewContext,
  CoachConversationVariantContext,
  CoachSchedulePreviewContext,
} from "./coach-preview-panel";
import { CoachPendingProposalList } from "@/components/coach-panel/CoachPendingProposalItems";
import type { CoachPendingEntityProposal } from "@shared/coach-pending-proposal";
import { CoachPublishedCalendarCard } from "./coach-published-calendar-card";
import { CoachReadToolCard } from "./coach-read-tool-cards";

const viewportState = vi.hoisted(() => ({
  isPc: false,
}));

const threadState = vi.hoisted(() => ({
  isRunning: false,
  messages: [] as unknown[],
  append: vi.fn(),
  stop: vi.fn(),
}));

vi.mock("@/hooks/use-mobile", () => ({
  BELOW_PC_MEDIA_QUERY: "(max-width: 1023px)",
  MOBILE_MEDIA_QUERY: "(max-width: 767px)",
  usePcViewport: () => viewportState.isPc,
  useIsMobile: () => !viewportState.isPc,
  useMobileOnlyOpen: (open: boolean) => !viewportState.isPc && open,
}));

const linkClicks = vi.hoisted(() => ({
  hrefs: [] as string[],
}));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children, onClick, ...rest }: any) => (
    <a
      href={href}
      onClick={(event) => {
        linkClicks.hrefs.push(String(href));
        onClick?.(event);
        event.preventDefault();
      }}
      {...rest}
    >
      {children}
    </a>
  ),
}));

vi.mock("@/api/usePlans", () => ({
  usePlanDetail: () => ({ data: undefined }),
}));

vi.mock("@/lib/calendar-week-start", () => ({
  useCalendarWeekStartsOn: () => 1,
}));

vi.mock("@/api/plans", () => ({
  getActivePlan: vi.fn().mockResolvedValue({
    plan: { id: "plan-1", title: "春季 10K 备赛计划" },
  }),
  getScheduledWorkouts: vi.fn().mockResolvedValue({ inPlan: [], outOfPlan: [] }),
  getPlanWorkoutDetail: vi.fn(),
  fetchIndependentWorkoutDraft: vi.fn(),
}));

vi.mock("@/api/calendar-working-draft", () => ({
  listCalendarWorkingDrafts: vi.fn().mockResolvedValue([
    {
      id: "draft-1",
      planId: "plan-1",
      title: "春季 10K 备赛计划",
      revision: 1,
      updatedAt: "2026-12-08T08:00:00Z",
      edits: [{ kind: "ADD", id: "e-1" }],
    },
  ]),
  readCalendarWorkingDraft: vi.fn().mockResolvedValue(null),
}));

vi.mock("./coach-chat-provider", () => ({
  useCoachThread: (select: (state: typeof threadState) => unknown) =>
    select(threadState),
  useCoachActions: () => threadState,
}));

vi.mock("./coach-calendar-move-recovery-card", () => ({
  useCoachCalendarMovePreview: () => ({ data: undefined }),
}));

vi.mock("../calendar/components/calendar-editor", () => ({
  CalendarEditor: ({
    planId,
    initialDate,
    followDate,
  }: {
    planId: string;
    initialDate?: string;
    followDate?: string;
  }) => (
    <div data-testid="mock-calendar-editor">
      {planId}:{followDate ?? initialDate}
    </div>
  ),
}));

vi.mock("./coach-activity-preview", () => ({
  CoachActivityPreview: ({ view }: { view: { hashId: string } }) => (
    <div data-testid="mock-activity-preview">{view.hashId}</div>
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

vi.mock("@/components/coach-panel/CoachPanelProvider", () => ({
  useCoachPanel: () => ({ open: false, visible: false, setOpen: vi.fn() }),
}));

vi.mock("@/components/ui/drawer", () => ({
  Drawer: ({ open, children }: { open?: boolean; children: React.ReactNode }) =>
    open ? <div data-testid="mock-drawer-root">{children}</div> : null,
  DrawerContent: ({ children, className, ...rest }: any) => (
    <div role="dialog" data-vaul-drawer="" className={className} {...rest}>
      {children}
    </div>
  ),
  DrawerTitle: ({ children, className }: any) => <h2 className={className}>{children}</h2>,
  DrawerDescription: ({ children, className }: any) => <p className={className}>{children}</p>,
}));

vi.mock("@/components/ui/resizable", () => ({
  ResizablePanelGroup: ({ children, className }: any) => (
    <div data-testid="resizable-group" className={className}>
      {children}
    </div>
  ),
  ResizablePanel: ({ children, className }: any) => (
    <div data-panel="" className={className}>
      {children}
    </div>
  ),
  ResizableHandle: ({ className }: any) => (
    <div data-testid="resizable-handle" className={className} />
  ),
}));

function TriggerButtons() {
  const schedule = useContext(CoachSchedulePreviewContext);
  const activity = useContext(CoachActivityPreviewContext);
  return (
    <div>
      <button
        type="button"
        onClick={() =>
          schedule?.openPublishedCalendar?.("active:plan-1", "2026-12-08", "plan-1")
        }
      >
        Open published calendar
      </button>
      <button
        type="button"
        onClick={() =>
          activity?.(
            { kind: "activity_detail", hashId: "act-154", section: "overview" },
            "阈值巡航间歇",
          )
        }
      >
        Open activity detail
      </button>
    </div>
  );
}

function renderWithProviders(node: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="zh" messages={zh}>
        {node}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  viewportState.isPc = false;
  threadState.messages = [];
  threadState.isRunning = false;
  linkClicks.hrefs = [];
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Item 154: Mobile BottomSheet unification and PC split preservation", () => {
  it("hides top Conversation|Calendar switcher and desktop calendar toggle on mobile, and opens calendar/activity previews in a clean BottomSheet", async () => {
    viewportState.isPc = false;

    const { container } = renderWithProviders(
      <CoachConversationWorkspace sid="sid-mobile-154">
        <TriggerButtons />
      </CoachConversationWorkspace>,
    );

    // Wait for active plan query to settle.
    const calendarHeaderBtn = await screen.findByRole("button", {
      name: zh.AiCoachPage.workspace.calendar,
    });
    // Header calendar toggle wrapper is hidden below pc.
    expect(calendarHeaderBtn.parentElement?.className).toContain("hidden");
    expect(calendarHeaderBtn.parentElement?.className).toContain("pc:flex");

    // No top "对话 | 日历" switcher and no auto-opened BottomSheet on mobile.
    expect(
      screen.queryByRole("button", { name: zh.AiCoachPage.workspace.conversationTitle }),
    ).toBeNull();
    expect(container.querySelector("[data-coach-preview-sheet]")).toBeNull();

    // Clicking published calendar opens a clean BottomSheet without desktop tablist.
    fireEvent.click(screen.getByRole("button", { name: "Open published calendar" }));
    const calendarSheet = await screen.findByRole("dialog");
    expect(calendarSheet).toHaveAttribute("data-coach-preview-sheet");
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.getByTestId("mock-calendar-editor")).toHaveTextContent(
      "plan-1:2026-12-08",
    );
    const fullPageLink = screen.getByRole("link", {
      name: zh.AiCoachPage.workspace.openFullPage,
    });
    expect(fullPageLink).toHaveAttribute("href", "/calendar?date=2026-12-08");

    // Closing BottomSheet returns cleanly to the conversation without unmounting it.
    fireEvent.click(
      screen.getByRole("button", { name: zh.AiCoachPage.workspace.closePreview }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Open published calendar" }),
    ).toBeInTheDocument();

    // Clicking an activity card opens the activity BottomSheet with full-page link.
    fireEvent.click(screen.getByRole("button", { name: "Open activity detail" }));
    const activitySheet = await screen.findByRole("dialog");
    expect(activitySheet).toHaveAttribute("data-coach-preview-sheet");
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(await screen.findByTestId("mock-activity-preview")).toHaveTextContent(
      "act-154",
    );
    expect(
      screen.getByRole("link", { name: zh.AiCoachPage.workspace.openFullPage }),
    ).toHaveAttribute("href", "/activities/act-154");
  });

  it("preserves desktop right-hand split panel and multi-tab chrome on PC viewports", async () => {
    viewportState.isPc = true;

    renderWithProviders(
      <CoachConversationWorkspace sid="sid-pc-154">
        <TriggerButtons />
      </CoachConversationWorkspace>,
    );

    const calendarHeaderBtn = await screen.findByRole("button", {
      name: zh.AiCoachPage.workspace.calendar,
    });
    fireEvent.click(calendarHeaderBtn);

    expect(await screen.findByRole("tablist")).toBeInTheDocument();
    expect(await screen.findByTestId("mock-calendar-editor")).toBeInTheDocument();
    expect(screen.queryByTestId("mock-drawer-root")).toBeNull();
  });

  it("aligns non-calendar proposal dialogs to full-width bottom sheet below PC and centered dialog on PC", () => {
    const proposals: CoachPendingEntityProposal[] = [
      {
        id: "prop-marker",
        category: "dayMarkers",
        decisionType: "CALENDAR_DAY_MARKER_MUTATION",
        state: "PROPOSED",
        summary: "标记休息日",
        createdAt: "2026-12-08T10:00:00Z",
        payload: {
          kind: "day_marker_update",
          dates: ["2026-12-12"],
          type: "REST",
          note: "赛前恢复",
        },
      },
    ];

    renderWithProviders(
      <CoachConversationVariantContext.Provider value="page">
        <CoachPendingProposalList proposals={proposals} onWithdraw={vi.fn()} />
      </CoachConversationVariantContext.Provider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /调整.*2026-12-12/ }));
    const dialog = document.querySelector("[data-coach-proposal-dialog]");
    expect(dialog).not.toBeNull();
    expect(dialog?.className).toContain("rounded-t-popover");
    expect(dialog?.className).toContain("pb-safe");
    expect(dialog?.className).toContain("pc:max-w-lg");
    expect(dialog?.className).toContain("pc:rounded-overlay");
    expect(dialog?.className).not.toContain("sm:max-w-lg");
  });

  it("opens calendar BottomSheet on mobile from both CoachPublishedCalendarCard header and individual day cells, and routes CompetitionEvents header and rows", async () => {
    viewportState.isPc = false;

    function RealCardsInsideWorkspace() {
      const schedule = useContext(CoachSchedulePreviewContext);
      return (
        <div>
          <CoachPublishedCalendarCard
            calendar={{
              planId: "plan-1",
              title: "春季 10K 科学提速计划",
              initialDate: "2026-12-11",
            }}
            onOpen={(date) =>
              schedule?.openPublishedCalendar?.(
                "active:plan-1",
                date ?? "2026-12-11",
                "plan-1",
              )
            }
          />
          <CoachReadToolCard
            name="CompetitionEvents"
            input={{
              kind: "competition_events",
              startDate: "2026-12-11",
              endDate: "2026-12-31",
              total: 2,
              events: [
                {
                  title: "上海冬季 10K 精英赛",
                  startDate: "2026-12-20",
                  endDate: "2026-12-20",
                },
                {
                  title: "苏州年终半程马拉松",
                  startDate: "2026-12-27",
                  endDate: "2026-12-27",
                },
              ],
            }}
          />
        </div>
      );
    }

    const { container } = renderWithProviders(
      <CoachConversationWorkspace sid="sid-mobile-155">
        <RealCardsInsideWorkspace />
      </CoachConversationWorkspace>,
    );

    // Wait for active plan query to populate published calendar target.
    await screen.findByRole("button", { name: zh.AiCoachPage.workspace.calendar });

    // 1. Calendar card header stretched button protects after:inset-0 from pointer:coarse scale/filter.
    const calendarHeaderTrigger = screen.getByRole("button", {
      name: /春季 10K 科学提速计划/,
    });
    expect(calendarHeaderTrigger).toHaveAttribute("data-tap-feedback", "false");
    fireEvent.click(calendarHeaderTrigger);

    const sheetFromHeader = await screen.findByRole("dialog");
    expect(sheetFromHeader).toHaveAttribute("data-coach-preview-sheet");
    expect(screen.getByTestId("mock-calendar-editor")).toHaveTextContent(
      "plan-1:2026-12-11",
    );
    fireEvent.click(
      screen.getByRole("button", { name: zh.AiCoachPage.workspace.closePreview }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();

    // 2. Clicking a specific day cell opens the calendar BottomSheet focused on that exact day.
    const dayCellBtn = container.querySelector<HTMLButtonElement>(
      'button[data-calendar-day="2026-12-09"]',
    );
    expect(dayCellBtn).not.toBeNull();
    fireEvent.click(dayCellBtn!);

    const sheetFromDay = await screen.findByRole("dialog");
    expect(sheetFromDay).toHaveAttribute("data-coach-preview-sheet");
    expect(screen.getByTestId("mock-calendar-editor")).toHaveTextContent(
      "plan-1:2026-12-09",
    );
    expect(
      screen.getByRole("link", { name: zh.AiCoachPage.workspace.openFullPage }),
    ).toHaveAttribute("href", "/calendar?date=2026-12-09");
    fireEvent.click(
      screen.getByRole("button", { name: zh.AiCoachPage.workspace.closePreview }),
    );

    // 3. CompetitionEvents header stretched link and individual event rows all route to /competitions?year=2026.
    const competitionHeaderLink = screen.getByRole("link", {
      name: zh.AiCoachPage.readCards.competitionEvents.title,
    });
    expect(competitionHeaderLink).toHaveAttribute("data-tap-feedback", "false");
    expect(competitionHeaderLink).toHaveAttribute("href", "/competitions?year=2026");
    fireEvent.click(competitionHeaderLink);

    const firstEventLink = screen.getByRole("link", {
      name: /上海冬季 10K 精英赛/,
    });
    expect(firstEventLink).toHaveAttribute("href", "/competitions?year=2026");
    fireEvent.click(firstEventLink);

    const secondEventLink = screen.getByRole("link", {
      name: /苏州年终半程马拉松/,
    });
    expect(secondEventLink).toHaveAttribute("href", "/competitions?year=2026");
    fireEvent.click(secondEventLink);

    expect(linkClicks.hrefs).toEqual([
      "/competitions?year=2026",
      "/competitions?year=2026",
      "/competitions?year=2026",
    ]);
  });
});
