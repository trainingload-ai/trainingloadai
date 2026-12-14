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
import type { CoachSessionListItem } from "@/api/ai-coach";
import zhMessages from "../../../../../../../packages/messages/client-core/zh.json";
import { CoachChatProvider } from "./coach-chat-provider";
import { CoachMessageList } from "./coach-run-timeline";
import { CoachTurnRetryContext } from "./coach-turn-retry-context";
import {
  CoachQuestionDock,
  CoachQuestionFlowProvider,
  CoachQuestionSurface,
} from "./coach-question-flow";
import { CoachHistoryFullPage } from "./coach-history-full-page";
import { CoachSearchDialog } from "./coach-search-dialog";

const mocks = vi.hoisted(() => ({
  publicDemoActive: false,
  fetchCoachSessionsPage: vi.fn(),
  routerPush: vi.fn(),
}));

vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: mocks.publicDemoActive }),
}));

vi.mock("@/public-demo/use-viewer-session", () => ({
  useViewerSession: () => ({
    data: { user: { id: "user-1", name: "QA Runner" } },
  }),
}));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: mocks.routerPush, replace: vi.fn() }),
  Link: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/api/ai-coach", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/ai-coach")>();
  return {
    ...actual,
    fetchCoachSessionsPage: (...args: unknown[]) =>
      mocks.fetchCoachSessionsPage(...args),
  };
});

function renderWithProviders(node: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider
        locale="zh"
        messages={zhMessages}
        timeZone="Asia/Shanghai"
      >
        {node}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

function makeCompletedRunAssistant(args: {
  id: string;
  runId: string;
  attemptId: string;
  text: string;
  retryBlocked?: boolean;
}): CoachUiMessage {
  return {
    id: args.id,
    role: "assistant",
    metadata: {
      schemaVersion: 2,
      runId: args.runId,
      attemptId: args.attemptId,
    },
    parts: [
      {
        type: "data-coach-run",
        id: args.runId,
        data: {
          runId: args.runId,
          attemptId: args.attemptId,
          messageId: args.id,
          revision: 2,
          status: "completed",
          startedAt: "2026-12-11T10:00:00.000Z",
          endedAt: "2026-12-11T10:00:02.000Z",
          previousExecutionMs: 0,
          executionMs: 2_000,
          retryBlocked: args.retryBlocked ?? false,
        },
      },
      { type: "text", text: args.text },
    ],
  };
}

function makePendingQuestionMessage(id: string): CoachUiMessage {
  return {
    id,
    role: "assistant",
    parts: [
      {
        type: "data-coach-run",
        data: {
          runId: id,
          attemptId: id,
          messageId: id,
          revision: 1,
          status: "awaiting_input",
          startedAt: "2026-12-11T10:00:00.000Z",
          executionMs: 0,
          previousExecutionMs: 0,
          pendingInteractionId: id,
        },
      },
      {
        type: "data-coach-tool",
        data: {
          toolCallId: "q-1",
          name: "AskUserQuestion",
          input: {
            questions: [
              {
                id: "goal",
                header: "目标",
                question: "你的训练目标？",
                options: [
                  { value: "a", label: "半马", description: "10 周备赛" },
                  { value: "b", label: "全马", description: "16 周备赛" },
                ],
              },
            ],
          },
        },
      },
      {
        type: "data-coach-interaction",
        data: {
          interactionId: id,
          runId: id,
          questionMessageId: id,
          questionToolCallId: "q-1",
          revision: 1,
          status: "pending",
        },
      },
    ],
  };
}

beforeEach(() => {
  mocks.publicDemoActive = false;
  mocks.fetchCoachSessionsPage.mockReset();
  mocks.routerPush.mockReset();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  // jsdom does not implement scrollIntoView on elements used by cmdk
  if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = vi.fn();
  }
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("P2-2 assistant message copy & regenerate actions", () => {
  it("copies assistant prose with tick feedback and shows regenerate only on the last message", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    const sendMessage = vi.fn().mockResolvedValue(undefined);
    const setMessages = vi.fn();
    const prepareRetry = vi.fn();

    const messages: CoachUiMessage[] = [
      { id: "u-1", role: "user", parts: [{ type: "text", text: "第一问" }] },
      makeCompletedRunAssistant({
        id: "a-1",
        runId: "run-1",
        attemptId: "att-1",
        text: "第一条回复内容",
      }),
      { id: "u-2", role: "user", parts: [{ type: "text", text: "第二问" }] },
      makeCompletedRunAssistant({
        id: "a-2",
        runId: "run-2",
        attemptId: "att-2",
        text: "第二条回复内容",
      }),
    ];

    const chat = {
      id: "sid-actions",
      messages,
      status: "ready",
      sendMessage,
      regenerate: vi.fn(),
      stop: vi.fn(),
      setMessages,
    } as unknown as UseChatHelpers<CoachUiMessage>;

    renderWithProviders(
      <CoachTurnRetryContext.Provider
        value={{ sessionId: "sid-actions", thinkingEnabled: false, prepareRetry }}
      >
        <CoachChatProvider chat={chat} onStopError={vi.fn()}>
          <CoachMessageList />
        </CoachChatProvider>
      </CoachTurnRetryContext.Provider>,
    );

    const copyButtons = screen.getAllByRole("button", {
      name: zhMessages.AiCoachPage.actions.copy,
    });
    expect(copyButtons).toHaveLength(2);

    const regenerateButtons = screen.getAllByRole("button", {
      name: zhMessages.AiCoachPage.timeline.regenerate,
    });
    expect(regenerateButtons).toHaveLength(1);

    await act(async () => {
      fireEvent.click(copyButtons[1]!);
    });
    expect(writeText).toHaveBeenCalledWith("第二条回复内容");
    expect(copyButtons[1]).toHaveAttribute("data-copied", "");
    expect(copyButtons[1]).toBeEnabled();

    await act(async () => {
      fireEvent.click(regenerateButtons[0]!);
    });
    expect(prepareRetry).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ role: "user", parts: [] }),
      {
        body: {
          runCommand: expect.objectContaining({
            kind: "retry",
            runId: "run-2",
            attemptId: "att-2",
          }),
        },
      },
    );
    expect(setMessages).toHaveBeenCalled();
  });

  it("hides regenerate in demo mode, while streaming, or when retryBlocked", () => {
    const messages: CoachUiMessage[] = [
      { id: "u-1", role: "user", parts: [{ type: "text", text: "帮我记录体重" }] },
      makeCompletedRunAssistant({
        id: "a-1",
        runId: "run-1",
        attemptId: "att-1",
        text: "已为你记录今日体重。",
        retryBlocked: true,
      }),
    ];

    const chat = {
      id: "sid-blocked",
      messages,
      status: "ready",
      sendMessage: vi.fn(),
      regenerate: vi.fn(),
      stop: vi.fn(),
      setMessages: vi.fn(),
    } as unknown as UseChatHelpers<CoachUiMessage>;

    const { rerender } = renderWithProviders(
      <CoachTurnRetryContext.Provider
        value={{
          sessionId: "sid-blocked",
          thinkingEnabled: false,
          prepareRetry: vi.fn(),
        }}
      >
        <CoachChatProvider chat={chat} onStopError={vi.fn()}>
          <CoachMessageList />
        </CoachChatProvider>
      </CoachTurnRetryContext.Provider>,
    );

    expect(
      screen.getByRole("button", { name: zhMessages.AiCoachPage.actions.copy }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: zhMessages.AiCoachPage.timeline.regenerate,
      }),
    ).toBeNull();

    // Demo mode also hides regenerate on non-blocked completed message
    mocks.publicDemoActive = true;
    const demoChat = {
      ...chat,
      messages: [
        messages[0]!,
        makeCompletedRunAssistant({
          id: "a-demo",
          runId: "run-demo",
          attemptId: "att-demo",
          text: "演示模式回复",
          retryBlocked: false,
        }),
      ],
    } as unknown as UseChatHelpers<CoachUiMessage>;

    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <NextIntlClientProvider
          locale="zh"
          messages={zhMessages}
          timeZone="Asia/Shanghai"
        >
          <CoachTurnRetryContext.Provider
            value={{
              sessionId: "sid-demo",
              thinkingEnabled: false,
              prepareRetry: vi.fn(),
            }}
          >
            <CoachChatProvider chat={demoChat} onStopError={vi.fn()}>
              <CoachMessageList />
            </CoachChatProvider>
          </CoachTurnRetryContext.Provider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    expect(
      screen.getByRole("button", { name: zhMessages.AiCoachPage.actions.copy }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: zhMessages.AiCoachPage.timeline.regenerate,
      }),
    ).toBeNull();
  });

  it("replaces superseded earlier attempt prose instead of stacking duplicate answers", () => {
    const attempt1 = makeCompletedRunAssistant({
      id: "a-1",
      runId: "run-same",
      attemptId: "att-1",
      text: "旧回答内容",
    });
    const attempt2: CoachUiMessage = {
      id: "a-2",
      role: "assistant",
      metadata: {
        schemaVersion: 2,
        runId: "run-same",
        attemptId: "att-2",
        parentAttemptId: "att-1",
      },
      parts: [
        {
          type: "data-coach-run",
          id: "run-same",
          data: {
            runId: "run-same",
            attemptId: "att-2",
            messageId: "a-2",
            revision: 3,
            status: "completed",
            startedAt: "2026-12-11T10:00:05.000Z",
            endedAt: "2026-12-11T10:00:07.000Z",
            previousExecutionMs: 2_000,
            executionMs: 4_000,
            retryBlocked: false,
          },
        },
        { type: "text", text: "重新生成后的新回答" },
      ],
    };

    const chat = {
      id: "sid-regen",
      messages: [attempt1, attempt2],
      status: "ready",
      sendMessage: vi.fn(),
      regenerate: vi.fn(),
      stop: vi.fn(),
      setMessages: vi.fn(),
    } as unknown as UseChatHelpers<CoachUiMessage>;

    renderWithProviders(
      <CoachChatProvider chat={chat} onStopError={vi.fn()}>
        <CoachMessageList />
      </CoachChatProvider>,
    );

    expect(screen.queryByText("旧回答内容")).toBeNull();
    expect(screen.getByText("重新生成后的新回答")).toBeInTheDocument();
  });
});

describe("P2-3 CoachPendingChangesBar stays visible and interactive when CoachQuestionDock is open", () => {
  it("mounts the header slot outside the inert composer layer so pending changes remain clickable", () => {
    const onConfirmPending = vi.fn();
    const chat = {
      id: "sid-q",
      messages: [makePendingQuestionMessage("m-q1")],
      status: "ready",
      sendMessage: vi.fn(),
      regenerate: vi.fn(),
      stop: vi.fn(),
      setMessages: vi.fn(),
    } as unknown as UseChatHelpers<CoachUiMessage>;

    renderWithProviders(
      <CoachChatProvider chat={chat} onStopError={vi.fn()}>
        <CoachQuestionFlowProvider>
          <CoachQuestionSurface id="m-q1:q-1">
            {(dismiss) => (
              <div data-coach-question="">
                <h3>你的训练目标？</h3>
                {dismiss ? (
                  <button type="button" onClick={dismiss}>
                    收起问卷
                  </button>
                ) : null}
              </div>
            )}
          </CoachQuestionSurface>
          <CoachQuestionDock
            embedded
            header={
              <div data-calendar-pending-changes="">
                <span>待确认变更 (2)</span>
                <button type="button" onClick={onConfirmPending}>
                  确认变更
                </button>
              </div>
            }
          >
            <textarea aria-label="composer-input" />
          </CoachQuestionDock>
        </CoachQuestionFlowProvider>
      </CoachChatProvider>,
    );

    // Composer is covered and inert while question dock is open
    const composer = screen.getByLabelText("composer-input");
    const composerLayer = composer.closest("[data-coach-composer-layer]");
    expect(composerLayer).toHaveAttribute("inert");
    expect(composerLayer?.className).toContain("invisible");

    // Pending changes bar is visible, outside inert composer layer, and interactive
    const confirmBtn = screen.getByRole("button", { name: "确认变更" });
    expect(confirmBtn).toBeVisible();
    expect(confirmBtn.closest("[data-coach-composer-layer]")).toBeNull();
    expect(confirmBtn.closest("[inert]")).toBeNull();
    fireEvent.click(confirmBtn);
    expect(onConfirmPending).toHaveBeenCalledTimes(1);
  });
});

describe("P2-5 CoachHistoryFullPage search and CoachSearchDialog all-session search", () => {
  const sampleSessions: CoachSessionListItem[] = [
    {
      id: "s-chat-1",
      title: "半马配速策略",
      updatedAt: "2026-12-11T09:00:00.000Z",
      pinnedAt: null,
      reviewScope: null,
      lastMessagePreview: "半马怎么配速？",
      lastReplyPreview: "建议前半程稳住阈值以下配速",
    },
    {
      id: "s-review-1",
      title: "第 50 周训练周报",
      updatedAt: "2026-12-10T09:00:00.000Z",
      pinnedAt: null,
      reviewScope: "weekly",
      lastMessagePreview: "生成周复盘",
      lastReplyPreview: "本周累计跑量 62 km，状态稳定",
    },
  ];

  it("filters history in CoachHistoryFullPage and queries kind='all' with clear reset", async () => {
    mocks.fetchCoachSessionsPage.mockImplementation(
      async (
        _offset: number,
        _take: number,
        _kind: string,
        _scope: string | undefined,
        options?: { query?: string },
      ) => {
        const q = options?.query?.trim().toLowerCase() ?? "";
        const items = q
          ? sampleSessions.filter((item) =>
              `${item.title ?? ""} ${item.lastReplyPreview ?? ""}`
                .toLowerCase()
                .includes(q),
            )
          : sampleSessions;
        return { items, nextOffset: null };
      },
    );

    const { container } = renderWithProviders(
      <CoachHistoryFullPage embedded hideHeader containerSurface="sidebar" />,
    );

    await waitFor(() => {
      expect(mocks.fetchCoachSessionsPage).toHaveBeenCalledWith(
        0,
        25,
        "all",
        undefined,
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });

    const searchBox = screen.getByRole("searchbox", {
      name: zhMessages.sidebar.searchChats,
    });
    const searchWrapper = container.querySelector("[data-coach-history-search]");
    expect(searchWrapper?.className).toContain("bg-input-surface");
    expect(searchWrapper?.className).not.toContain("border ");
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^(全部|周报|月报|周复盘|月复盘)$/ }),
    ).not.toBeInTheDocument();

    fireEvent.change(searchBox, { target: { value: "周报" } });

    await waitFor(() => {
      expect(mocks.fetchCoachSessionsPage).toHaveBeenCalledWith(
        0,
        25,
        "all",
        undefined,
        expect.objectContaining({ query: "周报" }),
      );
    });

    const clearBtn = screen.getByRole("button", {
      name: zhMessages.AiCoachPage.history.clearSearch,
    });
    fireEvent.click(clearBtn);
    expect(searchBox).toHaveValue("");
  });

  it("searches across all session kinds (including reviews) in CoachSearchDialog", async () => {
    mocks.fetchCoachSessionsPage.mockResolvedValue({
      items: [sampleSessions[1]!],
      nextOffset: null,
    });

    renderWithProviders(
      <CoachSearchDialog
        open
        onOpenChange={vi.fn()}
        onSelectSession={vi.fn()}
        sessions={sampleSessions}
        trigger={<button type="button">打开搜索</button>}
      />,
    );

    const input = screen.getByPlaceholderText(
      zhMessages.sidebar.searchChatsPlaceholder,
    );
    fireEvent.change(input, { target: { value: "周报" } });

    await waitFor(() => {
      expect(mocks.fetchCoachSessionsPage).toHaveBeenCalledWith(
        0,
        20,
        "all",
        undefined,
        expect.objectContaining({ query: "周报" }),
      );
    });

    expect(await screen.findByText("第 50 周训练周报")).toBeInTheDocument();
  });

  it("never renders server background task sessions in CoachHistoryFullPage or CoachSearchDialog", async () => {
    const withBackground: CoachSessionListItem[] = [
      ...sampleSessions,
      {
        id: "background:111111111111111111111111",
        title: "Background: TODAY_SUGGESTION",
        updatedAt: "2026-12-12T09:00:00.000Z",
        pinnedAt: null,
        reviewScope: null,
        lastMessagePreview: null,
        lastReplyPreview: null,
      },
      {
        id: "background:222222222222222222222222",
        title: "Background: PLAN_EXECUTION_ADVICE",
        updatedAt: "2026-12-12T08:00:00.000Z",
        pinnedAt: null,
        reviewScope: null,
        lastMessagePreview: null,
        lastReplyPreview: null,
      },
    ];
    mocks.fetchCoachSessionsPage.mockResolvedValue({
      items: withBackground,
      nextOffset: null,
    });

    const historyView = renderWithProviders(
      <CoachHistoryFullPage embedded hideHeader containerSurface="sidebar" />,
    );

    await waitFor(() => {
      expect(mocks.fetchCoachSessionsPage).toHaveBeenCalled();
      const virtualList = historyView.container.querySelector(
        "[data-coach-history-scroll] .relative.w-full",
      );
      expect(virtualList).toHaveStyle({ height: "180px" });
    });
    expect(
      screen.queryByText("Background: TODAY_SUGGESTION"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Background: PLAN_EXECUTION_ADVICE"),
    ).not.toBeInTheDocument();
    historyView.unmount();

    renderWithProviders(
      <CoachSearchDialog
        open
        onOpenChange={vi.fn()}
        onSelectSession={vi.fn()}
        sessions={sampleSessions}
        trigger={<button type="button">打开搜索</button>}
      />,
    );

    const input = screen.getByPlaceholderText(
      zhMessages.sidebar.searchChatsPlaceholder,
    );
    fireEvent.change(input, { target: { value: "Background" } });

    await waitFor(() => {
      expect(mocks.fetchCoachSessionsPage).toHaveBeenCalledWith(
        0,
        20,
        "all",
        undefined,
        expect.objectContaining({ query: "Background" }),
      );
    });
    expect(
      screen.queryByText("Background: TODAY_SUGGESTION"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Background: PLAN_EXECUTION_ADVICE"),
    ).not.toBeInTheDocument();
  });
});
