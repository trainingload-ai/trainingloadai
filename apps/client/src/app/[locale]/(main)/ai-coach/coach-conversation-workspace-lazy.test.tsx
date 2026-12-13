import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import zh from "../../../../../../../packages/messages/client-core/zh.json";
import { CoachConversationWorkspace } from "./coach-conversation-workspace";

const mocks = vi.hoisted(() => ({
  getActivePlan: vi.fn(),
  routerPush: vi.fn(),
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
    select({ isRunning: false, messages: [] }),
  useCoachActions: () => ({ append: vi.fn(), stop: vi.fn() }),
}));

vi.mock("./coach-calendar-move-recovery-card", () => ({
  useCoachCalendarMovePreview: () => ({ data: undefined }),
}));

vi.mock("../calendar/components/calendar-editor", () => ({
  CalendarEditor: ({ planId }: { planId: string }) => (
    <div data-testid="mock-lazy-calendar-editor">{planId}</div>
  ),
}));

vi.mock("@/components/coach-panel/CoachPanelProvider", () => ({
  useCoachPanel: () => ({ open: false, visible: false, setOpen: vi.fn() }),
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
            <div>Conversation thread</div>
          </CoachConversationWorkspace>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    // Top-bar desktop calendar button is available without eagerly fetching /plans/active.
    const calendarButton = screen.getByRole("button", {
      name: zh.AiCoachPage.workspace.calendar,
    });
    expect(calendarButton).toBeInTheDocument();
    expect(mocks.getActivePlan).not.toHaveBeenCalled();

    // Clicking the calendar toggle triggers the on-demand fetch and opens the split calendar tab.
    fireEvent.click(calendarButton);

    expect(
      await screen.findByTestId("mock-lazy-calendar-editor"),
    ).toHaveTextContent("primary-plan-1");
    expect(mocks.getActivePlan).toHaveBeenCalledTimes(1);
  });
});
