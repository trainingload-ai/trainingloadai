import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UseChatHelpers } from "@ai-sdk/react";
import type { CoachUiMessage } from "@/lib/ai-coach-ui-parts";
import zh from "../../../../../../../packages/messages/client-core/zh.json";
import {
  CoachChatProvider,
  CoachMessageProvider,
  useCoachActions,
} from "./coach-chat-provider";
import { COACH_MESSAGE_COMPONENTS } from "./coach-message-renderer";
import {
  CoachConversationVariantContext,
  CoachSchedulePreviewContext,
} from "./coach-preview-panel";
import { COACH_ASSISTANT_PROSE_CLASS } from "./coach-assistant-prose";
import { normalizeCoachRenderableToolName } from "./coach-conversation-items";
import { CoachPromptExamples } from "./coach-assistant-composer";
import { CoachConversationWorkspace } from "./coach-conversation-workspace";
import { CoachV2AssistantCards } from "./coach-assistant-cards";

const mocks = vi.hoisted(() => ({
  routerPush: vi.fn(),
  routerReplace: vi.fn(),
  fetchCoachActions: vi.fn(),
  undoCoachAction: vi.fn(),
  invalidateAfterCoachActionUndo: vi.fn(),
  getActivePlan: vi.fn(),
  listCalendarWorkingDrafts: vi.fn(),
  useCoachPanel: vi.fn(),
  fetchCoachSessionMessages: vi.fn(),
}));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: mocks.routerPush, replace: mocks.routerReplace }),
  usePathname: () => "/dashboard",
  Link: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: false }),
}));
vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: () => false,
  usePcViewport: () => true,
}));
vi.mock("@/lib/calendar-week-start", () => ({
  useCalendarWeekStartsOn: () => 1,
}));
vi.mock("@/api/usePlans", () => ({
  usePlanDetail: () => ({ data: undefined }),
}));
vi.mock("@/api/plans", () => ({
  getActivePlan: () => mocks.getActivePlan(),
  getScheduledWorkouts: vi.fn().mockResolvedValue({ inPlan: [], independent: [] }),
}));
vi.mock("@/api/calendar-working-draft", () => ({
  listCalendarWorkingDrafts: () => mocks.listCalendarWorkingDrafts(),
}));
vi.mock("../calendar/components/use-calendar-working-draft", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../calendar/components/use-calendar-working-draft")
  >()),
  useCalendarWorkingDraftQuery: () => ({
    data: null,
    isPending: false,
    isError: false,
  }),
}));
vi.mock("../calendar/components/calendar-editor", () => ({
  CalendarEditor: ({
    planId,
    initialDate,
    followDate,
  }: {
    planId: string;
    initialDate: string;
    followDate?: string;
  }) => (
    <div
      data-testid="mock-calendar-editor"
      data-plan-id={planId}
      data-initial-date={initialDate}
      data-follow-date={followDate ?? ""}
    />
  ),
}));
vi.mock("./coach-calendar-move-recovery-card", () => ({
  useCoachCalendarMovePreview: () => ({ data: undefined }),
}));
vi.mock("@/components/workout/WorkoutRenderer", () => ({
  WorkoutRenderer: () => <div data-testid="workout-renderer" />,
}));
vi.mock("@/components/metric-cards/PurePmcDualPanelChart", () => ({
  PurePmcDualPanelChart: () => <div data-testid="pure-pmc-chart" />,
}));
vi.mock("@/components/metric-cards/PureKpiSnapshotCard", () => ({
  PureKpiSnapshotCard: () => <div data-testid="pure-kpi-card" />,
}));
vi.mock("@/api/ai-coach", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/ai-coach")>();
  return {
    ...actual,
    fetchCoachActions: (...args: unknown[]) => mocks.fetchCoachActions(...args),
    undoCoachAction: (...args: unknown[]) => mocks.undoCoachAction(...args),
    fetchCoachSessionMessages: (...args: unknown[]) =>
      mocks.fetchCoachSessionMessages(...args),
  };
});
vi.mock("@/lib/query-invalidation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/query-invalidation")>();
  return {
    ...actual,
    invalidateAfterCoachActionUndo: (...args: unknown[]) =>
      mocks.invalidateAfterCoachActionUndo(...args),
  };
});
vi.mock("@/components/coach-panel/CoachPanelProvider", () => ({
  useCoachPanel: () => mocks.useCoachPanel(),
}));

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  mocks.routerPush.mockReset();
  mocks.routerReplace.mockReset();
  mocks.fetchCoachActions.mockResolvedValue([]);
  mocks.undoCoachAction.mockResolvedValue({
    id: "act-1",
    undoneAt: new Date().toISOString(),
  });
  mocks.invalidateAfterCoachActionUndo.mockResolvedValue(undefined);
  mocks.getActivePlan.mockResolvedValue({
    plan: { id: "plan-primary", title: "Primary Marathon Plan" },
  });
  mocks.listCalendarWorkingDrafts.mockResolvedValue([]);
  mocks.fetchCoachSessionMessages.mockResolvedValue([]);
  mocks.useCoachPanel.mockReturnValue({
    open: true,
    visible: true,
    isStandaloneCoachRoute: false,
    sessionReady: true,
    sid: "sid-side-1",
    runtimeRevision: 0,
    entry: undefined,
    setOpen: vi.fn(),
    toggle: vi.fn(),
    setSid: vi.fn(),
    openNewChat: vi.fn(),
    openWithPrompt: vi.fn(),
    handleSessionDeleted: vi.fn(),
    clearEntry: vi.fn(),
    clearPendingRouteHandoff: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function makeFakeChat(
  messages: CoachUiMessage[],
  status: UseChatHelpers<CoachUiMessage>["status"] = "ready",
  sendMessage = vi.fn(async () => undefined),
) {
  return {
    id: "sid-test",
    messages,
    status,
    sendMessage,
    regenerate: vi.fn(),
    stop: vi.fn(),
    setMessages: vi.fn(),
  } as unknown as UseChatHelpers<CoachUiMessage>;
}

describe("Item 135 Web regressions (P0 + P1)", () => {
  it("P0-1: renders PlanCalendarView inside CoachAssistantMessage with col-span-full and invokes openPublishedCalendar", async () => {
    const openPublishedCalendar = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const message: CoachUiMessage = {
      id: "msg-cal",
      role: "assistant",
      parts: [
        { type: "text", text: "这是你的训练日历：" },
        {
          type: "data-coach-tool",
          data: {
            toolCallId: "cal-1",
            name: "PlanCalendarView",
            input: {
              planId: "plan-primary",
              title: "春季半马计划",
              initialDate: "2026-12-14",
            },
          },
        },
      ],
    };

    const { container } = render(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="zh" messages={zh}>
          <CoachConversationVariantContext.Provider value="page">
            <CoachSchedulePreviewContext.Provider
              value={{
                open: vi.fn(),
                openPublishedCalendar,
                cancelledDecisionId: null,
                initialMove: undefined,
              }}
            >
              <CoachChatProvider chat={makeFakeChat([message])} onStopError={vi.fn()}>
                <CoachMessageProvider id="msg-cal">
                  <COACH_MESSAGE_COMPONENTS.AssistantMessage />
                </CoachMessageProvider>
              </CoachChatProvider>
            </CoachSchedulePreviewContext.Provider>
          </CoachConversationVariantContext.Provider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    const cardButton = await screen.findByRole("button", { name: /春季半马计划/ });
    expect(cardButton).toBeInTheDocument();
    expect(container.querySelector(".col-span-full")).not.toBeNull();
    fireEvent.click(cardButton);
    expect(openPublishedCalendar).toHaveBeenCalledWith(
      "msg-cal:tool:cal-1",
      "2026-12-14",
      "plan-primary",
    );
  });

  it("P0-2: reopens the calendar from the message card without a persistent shortcut", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const message: CoachUiMessage = {
      id: "msg-1",
      role: "assistant",
      parts: [
        {
          type: "data-coach-tool",
          data: {
            toolCallId: "cal-old",
            name: "PlanCalendarView",
            input: {
              planId: "plan-primary",
              title: "Primary Marathon Plan",
              initialDate: "2026-12-10",
            },
          },
        },
      ],
    };

    render(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="zh" messages={zh}>
          <CoachChatProvider chat={makeFakeChat([message])} onStopError={vi.fn()}>
            <CoachConversationWorkspace sid="sid-ws">
              <CoachMessageProvider id="msg-1">
                <COACH_MESSAGE_COMPONENTS.AssistantMessage />
              </CoachMessageProvider>
            </CoachConversationWorkspace>
          </CoachChatProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    const card = await screen.findByRole("button", { name: /Primary Marathon Plan/ });
    expect(screen.queryByRole("button", { name: zh.AiCoachPage.workspace.calendar })).toBeNull();
    expect(screen.queryByTestId("mock-calendar-editor")).toBeNull();
    fireEvent.click(card);
    expect(await screen.findByTestId("mock-calendar-editor")).toHaveAttribute(
      "data-plan-id",
      "plan-primary",
    );

    // Close preview panel via panel close button
    fireEvent.click(
      screen.getByRole("button", { name: zh.AiCoachPage.workspace.closePreview }),
    );
    expect(screen.queryByTestId("mock-calendar-editor")).toBeNull();

    fireEvent.click(card);
    expect(await screen.findByTestId("mock-calendar-editor")).toBeInTheDocument();
  });

  it("P0-3: renders opt-in presentCard read cards directly in main CoachAssistantMessage stream instead of hiding them in ChainOfThought", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const message: CoachUiMessage = {
      id: "msg-read",
      role: "assistant",
      metadata: { schemaVersion: 2, runId: "run-1", attemptId: "att-1" },
      parts: [
        {
          type: "data-coach-run",
          id: "run-1",
          data: {
            runId: "run-1",
            attemptId: "att-1",
            messageId: "msg-read",
            revision: 2,
            status: "completed",
            startedAt: "2026-12-11T10:00:00.000Z",
            endedAt: "2026-12-11T10:00:02.000Z",
            previousExecutionMs: 0,
            executionMs: 2000,
            retryBlocked: false,
          },
        },
        {
          type: "data-coach-activity",
          data: {
            activityId: "act-events",
            runId: "run-1",
            attemptId: "att-1",
            toolCallId: "call-events",
            kind: "tool",
            toolName: "activity.recent",
            status: "completed",
            revision: 1,
            seq: 1,
            labelKey: "activityRecent",
          },
        },
        {
          type: "data-coach-tool",
          data: {
            toolCallId: "call-recent",
            name: "ActivityRecent",
            input: {
              kind: "activity_recent",
              items: [
                {
                  hashId: "act-sh-half",
                  title: "上海半程马拉松",
                  sportType: "RUN",
                  distanceKm: 21.1,
                  durationMin: 95,
                  load: 112,
                },
              ],
            },
          },
        },
      ],
    };

    render(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="zh" messages={zh}>
          <CoachChatProvider chat={makeFakeChat([message])} onStopError={vi.fn()}>
            <CoachMessageProvider id="msg-read">
              <COACH_MESSAGE_COMPONENTS.AssistantMessage />
            </CoachMessageProvider>
          </CoachChatProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByText("上海半程马拉松")).toBeInTheDocument();
  });

  it("P0-4: uses display:contents in CoachV2AssistantCards so wide metric cards span full grid width while kpi_snapshot stays compact", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const message: CoachUiMessage = {
      id: "msg-grid",
      role: "assistant",
      parts: [
        {
          type: "data-coach-tool",
          data: {
            toolCallId: "metric-pmc",
            name: "CoachMetricCard",
            input: {
              kind: "coach_metric_card",
              schemaVersion: 1,
              archetype: "dual_panel_pmc",
              metricKey: "pmcCombined",
              title: "PMC 负荷趋势",
              requestedRange: { from: "2026-11-16", to: "2026-12-10", days: 25 },
              resolvedRange: { from: "2026-11-16", to: "2026-12-10", days: 25 },
              granularity: "DAY",
              aggregationMethod: "END_OF_PERIOD_AND_SUM",
              downsampled: false,
              unitSystem: "metric",
              observedAt: "2026-12-10T00:00:00Z",
              kpis: [],
              deepLink: { target: "pmc" },
              provenance: { toolName: "pmc.range", source: "PMC", fingerprint: "fp-1" },
              body: {
                points: [
                  { key: "2026-12-10", label: "12/10", ctl: 50, atl: 45, tsb: 5, load: 60 },
                ],
              },
            },
          },
        },
        {
          type: "data-coach-tool",
          data: {
            toolCallId: "metric-kpi",
            name: "CoachMetricCard",
            input: {
              kind: "coach_metric_card",
              schemaVersion: 1,
              archetype: "kpi_snapshot",
              metricKey: "readiness",
              title: "当前准备度",
              requestedRange: { from: "2026-12-10", to: "2026-12-10", days: 1 },
              resolvedRange: { from: "2026-12-10", to: "2026-12-10", days: 1 },
              granularity: "DAY",
              aggregationMethod: "END_OF_PERIOD_AND_SUM",
              downsampled: false,
              unitSystem: "metric",
              observedAt: "2026-12-10T00:00:00Z",
              kpis: [
                {
                  key: "tsb",
                  label: "TSB",
                  value: 5,
                  displayValue: "+5",
                  priority: "primary",
                },
              ],
              deepLink: { target: "pmc" },
              provenance: {
                toolName: "training.readiness",
                source: "PMC",
                fingerprint: "fp-2",
              },
              body: {
                snapshotVariant: "activity_list",
                items: [
                  {
                    id: "act-1",
                    title: "晨间轻松跑",
                    metrics: [{ label: "负荷", value: "48" }],
                  },
                ],
              },
            },
          },
        },
      ],
    };

    const { container } = render(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="zh" messages={zh}>
          <CoachConversationVariantContext.Provider value="page">
            <CoachChatProvider chat={makeFakeChat([message])} onStopError={vi.fn()}>
              <CoachMessageProvider id="msg-grid">
                <COACH_MESSAGE_COMPONENTS.AssistantMessage />
              </CoachMessageProvider>
            </CoachChatProvider>
          </CoachConversationVariantContext.Provider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    const grid = container.querySelector(".grid");
    expect(grid?.className).toContain("@[460px]:grid-cols-2");
    expect(grid?.querySelector(".contents")).not.toBeNull();
    const pmcShell = (await screen.findByTestId("pure-pmc-chart")).closest(".col-span-full");
    expect(pmcShell).not.toBeNull();
    const kpiShell = (await screen.findByTestId("pure-kpi-card")).closest(".col-span-full");
    expect(kpiShell).toBeNull();
  });

  it("P0-5: CoachSidePanel history expand navigates to /ai-coach?view=history instead of 404 /ai-coach/history", async () => {
    const { CoachSidePanel } = await import(
      "@/components/coach-panel/CoachSidePanel"
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="zh" messages={zh}>
          <CoachSidePanel />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    // Switch side panel to history view
    fireEvent.click(screen.getByRole("button", { name: "历史对话" }));
    // Click expand to full page
    fireEvent.click(screen.getByRole("button", { name: "放大到完整页面" }));

    expect(mocks.routerPush).toHaveBeenCalledWith("/ai-coach?view=history");
  });

  it("P1-2: CoachV2AssistantCards invalidates domain caches on undo and hides undo button after reload when action is already undone", async () => {
    const futureIso = new Date(Date.now() + 25_000).toISOString();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const message: CoachUiMessage = {
      id: "msg-mut",
      role: "assistant",
      parts: [
        {
          type: "data-coach-tool",
          data: {
            toolCallId: "mut-1",
            name: "MutationApplied",
            input: {
              kind: "mutation_applied",
              ok: true,
              actionId: "act-weight-1",
              type: "USER_BODY_METRIC_UPDATE",
              riskTier: "LOW",
              summary: "已记录体重 68.5 kg",
              undoUntil: futureIso,
              payload: null,
            },
          },
        },
      ],
    };

    const view = render(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="zh" messages={zh}>
          <CoachChatProvider chat={makeFakeChat([message])} onStopError={vi.fn()}>
            <CoachMessageProvider id="msg-mut">
              <CoachV2AssistantCards />
            </CoachMessageProvider>
          </CoachChatProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    const undoBtn = await screen.findByRole("button", {
      name: zh.AiCoachPage.mutationApplied.undoButton,
    });
    fireEvent.click(undoBtn);
    await waitFor(() =>
      expect(mocks.undoCoachAction).toHaveBeenCalledWith("act-weight-1"),
    );
    await waitFor(() =>
      expect(mocks.invalidateAfterCoachActionUndo).toHaveBeenCalledWith(
        client,
        "USER_BODY_METRIC_UPDATE",
      ),
    );
    view.unmount();

    // Simulate reload within 30s where backend actions list reports undoneAt set.
    mocks.fetchCoachActions.mockResolvedValueOnce([
      {
        id: "act-weight-1",
        type: "USER_BODY_METRIC_UPDATE",
        riskTier: "LOW",
        summary: "已记录体重 68.5 kg",
        createdAt: new Date().toISOString(),
        undoUntil: futureIso,
        undoneAt: new Date().toISOString(),
        messageId: "msg-mut",
        sid: "sid-test",
      },
    ]);
    const reloadedClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={reloadedClient}>
        <NextIntlClientProvider locale="zh" messages={zh}>
          <CoachChatProvider chat={makeFakeChat([message])} onStopError={vi.fn()}>
            <CoachMessageProvider id="msg-mut">
              <CoachV2AssistantCards />
            </CoachMessageProvider>
          </CoachChatProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(
        screen.queryByRole("button", {
          name: zh.AiCoachPage.mutationApplied.undoButton,
        }),
      ).toBeNull(),
    );
    expect(
      screen.getByText(zh.AiCoachPage.mutationApplied.undoneTag),
    ).toBeInTheDocument();
  });

  it("P1-3 & P1-4: ignores retired PresentIndependentWorkoutDraft and applies horizontal scroll classes for narrow sidebars", () => {
    expect(normalizeCoachRenderableToolName("PresentIndependentWorkoutDraft")).toBeNull();
    expect(
      normalizeCoachRenderableToolName("present_independent_workout_draft"),
    ).toBeNull();

    expect(COACH_ASSISTANT_PROSE_CLASS).toContain("min-w-0");
    expect(COACH_ASSISTANT_PROSE_CLASS).toContain("break-words");
    expect(COACH_ASSISTANT_PROSE_CLASS).toContain("prose-pre:overflow-x-auto");
    expect(COACH_ASSISTANT_PROSE_CLASS).not.toContain("[&_table]:block");
    expect(COACH_ASSISTANT_PROSE_CLASS).toContain("[&_code]:break-words");
    expect(COACH_ASSISTANT_PROSE_CLASS).toContain("[&_[data-streamdown=code-block]]:shadow-card");
  });

  it("P1-5: disables quick prompt buttons while running and deduplicates same-frame double clicks in CoachChatProvider.append", async () => {
    let resolveSend: (() => void) | undefined;
    const sendMessage = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveSend = resolve;
        }),
    );

    function DoubleClickProbe() {
      const actions = useCoachActions();
      return (
        <button
          type="button"
          onClick={() => {
            void actions.append("同一帧连点");
            void actions.append("同一帧连点");
          }}
        >
          double-fire
        </button>
      );
    }

    const runningView = render(
      <NextIntlClientProvider locale="zh" messages={zh}>
        <CoachChatProvider
          chat={makeFakeChat([], "streaming", sendMessage)}
          onStopError={vi.fn()}
        >
          <CoachPromptExamples />
        </CoachChatProvider>
      </NextIntlClientProvider>,
    );
    const buttons = runningView.container.querySelectorAll("button");
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      expect(button).toBeDisabled();
    }
    runningView.unmount();

    render(
      <NextIntlClientProvider locale="zh" messages={zh}>
        <CoachChatProvider
          chat={makeFakeChat([], "ready", sendMessage)}
          onStopError={vi.fn()}
        >
          <DoubleClickProbe />
        </CoachChatProvider>
      </NextIntlClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "double-fire" }));
    expect(sendMessage).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveSend?.();
    });
  });
});
