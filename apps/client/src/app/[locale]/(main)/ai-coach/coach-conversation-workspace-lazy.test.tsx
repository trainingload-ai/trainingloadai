import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import zh from "../../../../../../../packages/messages/client-core/zh.json";
import { CoachConversationWorkspace } from "./coach-conversation-workspace";
import { useCoachDetailHost } from "./coach-preview-panel";

function ThreadCalendarLink() {
  const { openCalendar } = useCoachDetailHost();
  return (
    <button type="button" onClick={() => openCalendar?.("2026-12-08")}>
      View schedule
    </button>
  );
}

const mocks = vi.hoisted(() => ({
  getActivePlan: vi.fn(),
  routerPush: vi.fn(),
  coachAppend: vi.fn().mockResolvedValue(undefined),
  setSidePanelOpen: vi.fn(),
  coachRunning: false,
  publicDemoActive: false,
  calendarEditorProps: null as any,
}));

vi.mock("@/hooks/use-mobile", () => ({
  BELOW_PC_MEDIA_QUERY: "(max-width: 1023px)",
  MOBILE_MEDIA_QUERY: "(max-width: 767px)",
  usePcViewport: () => true,
  useIsMobile: () => false,
  useMobileOnlyOpen: () => false,
}));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: mocks.routerPush }),
  Link: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/api/plans", () => ({
  getActivePlan: (...args: unknown[]) => mocks.getActivePlan(...args),
  getScheduledWorkouts: vi.fn().mockResolvedValue({ inPlan: [], outOfPlan: [] }),
  getPlanWorkoutDetail: vi.fn(),
  fetchIndependentWorkoutDraft: vi.fn(),
}));

vi.mock("@/api/calendar-working-draft", () => ({
  listCalendarWorkingDrafts: vi.fn().mockResolvedValue([]),
  readCalendarWorkingDraft: vi.fn().mockResolvedValue(null),
}));

vi.mock("./coach-chat-provider", () => ({
  useCoachThread: (select: (state: any) => unknown) =>
    select({ isRunning: mocks.coachRunning, messages: [] }),
  useCoachActions: () => ({ append: mocks.coachAppend, stop: vi.fn() }),
}));

vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: mocks.publicDemoActive, loading: false }),
}));

vi.mock("./coach-calendar-move-recovery-card", () => ({
  useCoachCalendarMovePreview: () => ({ data: undefined }),
}));

vi.mock("../calendar/components/calendar-editor", () => ({
  CalendarEditor: (props: any) => {
    mocks.calendarEditorProps = props;
    return <div data-testid="mock-lazy-calendar-editor">{props.planId}</div>;
  },
}));

vi.mock("@/components/coach-panel/CoachPanelProvider", () => ({
  useCoachPanel: () => ({
    open: false,
    visible: false,
    setOpen: mocks.setSidePanelOpen,
  }),
}));

vi.mock("@/components/ui/resizable", () => ({
  ResizablePanelGroup: ({ children, className }: any) => (
    <div className={className}>{children}</div>
  ),
  ResizablePanel: ({ children, className }: any) => (
    <div className={className}>{children}</div>
  ),
  ResizableHandle: () => null,
}));

describe("CoachConversationWorkspace lazy /plans/active loading", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.coachRunning = false;
    mocks.publicDemoActive = false;
    mocks.calendarEditorProps = null;
    mocks.getActivePlan.mockResolvedValue({
      plan: { id: "primary-plan-1", title: "主训练计划" },
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("defers the 172KB /plans/active fetch on mount and loads it on demand when the user opens the calendar drawer", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="zh" messages={zh}>
          <CoachConversationWorkspace sid="demo-week-review">
            <ThreadCalendarLink />
          </CoachConversationWorkspace>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    expect(screen.queryByRole("button", { name: zh.AiCoachPage.workspace.calendar })).toBeNull();
    expect(mocks.getActivePlan).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "View schedule" }));

    expect(
      await screen.findByTestId("mock-lazy-calendar-editor"),
    ).toHaveTextContent("primary-plan-1");
    expect(mocks.getActivePlan).toHaveBeenCalledTimes(1);
  });

  it("auto-sends the draft review prompt directly to the left /ai-coach conversation without opening the side panel and blocks demo/in-flight sends (Item 268)", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const view = render(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="zh" messages={zh}>
          <CoachConversationWorkspace sid="active-coach-sid">
            <ThreadCalendarLink />
          </CoachConversationWorkspace>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "View schedule" }),
    );
    await screen.findByTestId("mock-lazy-calendar-editor");
    expect(mocks.calendarEditorProps?.askCoachDisabled).toBe(false);

    const sampleDraft = {
      id: "draft-99",
      planId: "primary-plan-1",
      title: "主训练计划",
      revision: 3,
      stage: "EDITING",
      edits: [
        {
          kind: "UPDATE",
          workoutId: "wk-1",
          expectedRevision: 1,
          targetDate: "2026-12-18",
          intent: "MOVE",
        },
      ],
      workouts: {
        "wk-1": {
          id: "wk-1",
          planId: "primary-plan-1",
          revision: 1,
          scheduledDate: "2026-12-16",
          name: "有氧轻松跑",
          sportType: "RUN",
          status: "PLANNED",
          links: [],
        },
      },
      progress: { completed: 1, total: 1 },
      updatedAt: "2026-12-14T08:00:00.000Z",
    };

    mocks.calendarEditorProps.onAskCoach(sampleDraft);
    expect(mocks.setSidePanelOpen).not.toHaveBeenCalled();
    expect(mocks.coachAppend).toHaveBeenCalledTimes(1);
    expect(mocks.coachAppend).toHaveBeenCalledWith({
      role: "user",
      content: [
        expect.objectContaining({
          type: "text",
          text: expect.stringContaining("2026-12-16 → 2026-12-18"),
        }),
        {
          type: "data",
          name: "coach-user-tool-result",
          data: {
            toolUseId: "client:calendar_draft_saved",
            content: {
              kind: "calendar_draft_saved",
              planId: "primary-plan-1",
              draftId: "draft-99",
              revision: 3,
              title: "主训练计划",
              changes: 1,
            },
          },
        },
      ],
    });

    // In-flight running guard blocks duplicate clicks
    mocks.coachAppend.mockClear();
    mocks.coachRunning = true;
    view.rerender(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="zh" messages={zh}>
          <CoachConversationWorkspace sid="active-coach-sid">
            <ThreadCalendarLink />
          </CoachConversationWorkspace>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
    mocks.calendarEditorProps.onAskCoach(sampleDraft);
    expect(mocks.coachAppend).not.toHaveBeenCalled();

    // Public demo read-only mode disables Ask AI and ignores clicks
    mocks.coachRunning = false;
    mocks.publicDemoActive = true;
    view.rerender(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="zh" messages={zh}>
          <CoachConversationWorkspace sid="active-coach-sid">
            <ThreadCalendarLink />
          </CoachConversationWorkspace>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
    expect(mocks.calendarEditorProps?.askCoachDisabled).toBe(true);
    mocks.calendarEditorProps.onAskCoach(sampleDraft);
    expect(mocks.coachAppend).not.toHaveBeenCalled();
  });
});
