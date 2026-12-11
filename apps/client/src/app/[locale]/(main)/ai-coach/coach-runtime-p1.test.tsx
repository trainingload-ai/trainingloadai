import { useContext } from "react";
import {
  act,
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
import { CoachChatProvider, useCoachActions, useCoachThread } from "./coach-chat-provider";
import { CoachMessageList } from "./coach-run-timeline";
import { CoachTurnRetryContext } from "./coach-turn-retry-context";
import { CoachRuntimeProvider } from "./coach-runtime-provider";
import { CoachMarkdownSessionIdContext } from "./coach-markdown";
import {
  hasRunningCoachRun,
  hasServerTranscriptChanged,
} from "./coach-runtime-recovery";
import { readStoredSessionIntent } from "./coach-runtime-storage";
import { readPendingAiOperation } from "@/lib/ai-operation-recovery";
import zhMessages from "../../../../../../../packages/messages/client-core/zh.json";

const mocks = vi.hoisted(() => ({
  fetchCoachSessionMessages: vi.fn(),
  fetchAiOperation: vi.fn(),
  useViewerSession: vi.fn(() => ({ data: { user: { id: "user-1" } } })),
  loadSettings: vi.fn(async () => undefined),
}));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock("@/public-demo/use-viewer-session", () => ({
  useViewerSession: () => mocks.useViewerSession(),
}));

vi.mock("@/lib/store", () => ({
  useStore: {
    getState: () => ({
      loadSettings: mocks.loadSettings,
    }),
  },
}));

vi.mock("@/api/ai-coach", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/ai-coach")>();
  return {
    ...actual,
    fetchCoachSessionMessages: (...args: unknown[]) =>
      mocks.fetchCoachSessionMessages(...args),
  };
});

vi.mock("@/api/ai-operations", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/ai-operations")>();
  return {
    ...actual,
    fetchAiOperation: (...args: unknown[]) => mocks.fetchAiOperation(...args),
  };
});

vi.mock("@deployment/managed-ui", () => ({
  useManagedAiAccessRecovery: () => ({
    recoveryAction: undefined,
    overlay: null,
  }),
}));

vi.mock("./coach-thread", () => ({
  CoachThread: ({
    thinkingEnabled,
    onThinkingEnabledChange,
  }: {
    thinkingEnabled?: boolean;
    onThinkingEnabledChange?: (enabled: boolean) => void;
  }) => (
    <div data-testid="mock-coach-thread">
      <button
        type="button"
        data-testid="mock-thinking-toggle"
        aria-pressed={Boolean(thinkingEnabled)}
        onClick={() => onThinkingEnabledChange?.(!thinkingEnabled)}
      >
        toggle-thinking
      </button>
    </div>
  ),
}));

vi.mock("./coach-conversation-workspace", () => ({
  CoachConversationWorkspace: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

function sseResponse(frames: unknown[]) {
  return new Response(
    `${frames.map((frame) => `data: ${JSON.stringify(frame)}`).join("\n\n")}\n\ndata: [DONE]\n\n`,
    {
      status: 200,
      headers: { "content-type": "text/event-stream; charset=utf-8" },
    },
  );
}

function makeRunRow(args: {
  id: string;
  runId: string;
  attemptId: string;
  status: "running" | "completed" | "cancelled" | "awaiting_input";
  revision: number;
  text?: string;
  cancelReason?: "user_cancelled" | "facts_changed";
}) {
  return {
    id: args.id,
    role: "assistant" as const,
    content: args.text ?? "",
    createdAt: "2026-12-11T10:00:00.000Z",
    sequence: 2,
    message: {
      kind: "ui_message",
      version: 2,
      id: args.id,
      role: "assistant",
      metadata: {
        schemaVersion: 2,
        runId: args.runId,
        attemptId: args.attemptId,
      },
      parts: [
        { type: "step-start" },
        {
          type: "data-coach-run",
          id: args.runId,
          data: {
            runId: args.runId,
            attemptId: args.attemptId,
            messageId: args.id,
            revision: args.revision,
            status: args.status,
            startedAt: "2026-12-11T10:00:00.000Z",
            ...(args.status !== "running"
              ? { endedAt: "2026-12-11T10:00:05.000Z" }
              : {}),
            previousExecutionMs: 0,
            executionMs: 5_000,
            retryBlocked: false,
            ...(args.cancelReason ? { cancelReason: args.cancelReason } : {}),
          },
        },
        ...(args.text
          ? [{ type: "text", text: args.text, state: "done" }]
          : []),
      ],
    },
  };
}

describe("P1-3 cancelled timeline recovery", () => {
  it("keeps cancelled question expanded with clear facts_changed reason and offers Regenerate button", () => {
    const sendMessage = vi.fn(async () => undefined);
    const prepareRetry = vi.fn();
    const cancelledMsg: CoachUiMessage = {
      id: "assistant-1",
      role: "assistant",
      metadata: {
        schemaVersion: 2,
        runId: "run-1",
        attemptId: "attempt-1",
      },
      parts: [
        {
          type: "data-coach-run",
          id: "run-1",
          data: {
            runId: "run-1",
            attemptId: "attempt-1",
            messageId: "assistant-1",
            revision: 3,
            status: "cancelled",
            cancelReason: "facts_changed",
            startedAt: "2026-12-11T10:00:00.000Z",
            endedAt: "2026-12-11T10:00:08.000Z",
            previousExecutionMs: 0,
            executionMs: 8_000,
            retryBlocked: false,
          },
        },
        {
          type: "data-coach-interaction",
          id: "attempt-1:question:ask-1",
          data: {
            interactionId: "attempt-1:question:ask-1",
            runId: "run-1",
            questionMessageId: "assistant-1",
            questionToolCallId: "ask-1",
            status: "cancelled",
            revision: 2,
          },
        },
        {
          type: "data-coach-tool",
          id: "ask-1",
          data: {
            toolCallId: "ask-1",
            name: "AskUserQuestion",
            input: {
              questions: [
                {
                  id: "q1",
                  header: "目标",
                  question: "你的训练目标是什么？",
                  multiSelect: false,
                  options: [{ value: "5k", label: "5 公里" }],
                },
              ],
            },
          },
        },
      ],
    };

    const fakeChat = {
      id: "sid-1",
      messages: [cancelledMsg],
      status: "ready",
      sendMessage,
      regenerate: vi.fn(),
      stop: vi.fn(),
      setMessages: vi.fn(),
    } as unknown as UseChatHelpers<CoachUiMessage>;

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <CoachTurnRetryContext.Provider
            value={{
              sessionId: "sid-1",
              thinkingEnabled: false,
              prepareRetry,
            }}
          >
            <CoachChatProvider chat={fakeChat} onStopError={vi.fn()}>
              <CoachMessageList />
            </CoachChatProvider>
          </CoachTurnRetryContext.Provider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    expect(
      screen.getByText(zhMessages.AiCoachPage.timeline.questionCancelledFactsChanged),
    ).toBeInTheDocument();
    const regenerateBtn = screen.getByRole("button", {
      name: zhMessages.AiCoachPage.timeline.regenerate,
    });
    fireEvent.click(regenerateBtn);
    expect(prepareRetry).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ role: "user", parts: [] }),
      {
        body: {
          runCommand: expect.objectContaining({
            kind: "retry",
            runId: "run-1",
            attemptId: "attempt-1",
          }),
        },
      },
    );
  });

  it("shows stopped reason for user_cancelled without collapsing behind retryBlocked when safe", () => {
    const cancelledMsg: CoachUiMessage = {
      id: "assistant-user-cancel",
      role: "assistant",
      metadata: {
        schemaVersion: 2,
        runId: "run-uc",
        attemptId: "attempt-uc",
      },
      parts: [
        {
          type: "data-coach-run",
          id: "run-uc",
          data: {
            runId: "run-uc",
            attemptId: "attempt-uc",
            messageId: "assistant-user-cancel",
            revision: 2,
            status: "cancelled",
            cancelReason: "user_cancelled",
            startedAt: "2026-12-11T10:00:00.000Z",
            endedAt: "2026-12-11T10:00:03.000Z",
            previousExecutionMs: 0,
            executionMs: 3_000,
            retryBlocked: false,
          },
        },
      ],
    };

    const fakeChat = {
      id: "sid-uc",
      messages: [cancelledMsg],
      status: "ready",
      sendMessage: vi.fn(),
      regenerate: vi.fn(),
      stop: vi.fn(),
      setMessages: vi.fn(),
    } as unknown as UseChatHelpers<CoachUiMessage>;

    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <CoachTurnRetryContext.Provider
          value={{
            sessionId: "sid-uc",
            thinkingEnabled: false,
            prepareRetry: vi.fn(),
          }}
        >
          <CoachChatProvider chat={fakeChat} onStopError={vi.fn()}>
            <CoachMessageList />
          </CoachChatProvider>
        </CoachTurnRetryContext.Provider>
      </NextIntlClientProvider>,
    );

    expect(
      screen.getByText(zhMessages.AiCoachPage.timeline.questionCancelledByUser),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: zhMessages.AiCoachPage.timeline.regenerate,
      }),
    ).toBeInTheDocument();
  });
});

describe("P1-4 non-sticky intent and P1-9 reconnect / focus recovery", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    mocks.fetchCoachSessionMessages.mockReset();
    mocks.fetchAiOperation.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function RuntimeProbe() {
    const actions = useCoachActions();
    const messages = useCoachThread((state) => state.messages);
    return (
      <div>
        <button
          type="button"
          onClick={() => void actions.append("普通追问第二轮")}
        >
          send-followup
        </button>
        <div data-testid="msg-count">{messages.length}</div>
        <div data-testid="msg-texts">
          {messages
            .map((m) =>
              m.ui.parts
                .filter((p) => p.type === "text")
                .map((p) => p.text)
                .join(""),
            )
            .join("||")}
        </div>
      </div>
    );
  }

  it("sends intent only on the first entry turn and never sticks it in sessionStorage for follow-ups", async () => {
    const seenUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      seenUrls.push(typeof input === "string" ? input : input.toString());
      return sseResponse([
        { type: "start" },
        { type: "start-step" },
        { type: "text-start", id: "t1" },
        { type: "text-delta", id: "t1", delta: "收到" },
        { type: "text-end", id: "t1" },
        { type: "finish-step" },
        { type: "finish", finishReason: "stop" },
      ]);
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <CoachRuntimeProvider
            sid="sid-intent-1"
            initialMessages={[]}
            enableUrlSeed={false}
            entry={{
              key: "entry-plan-1",
              intent: "plan-builder",
              branchContext: {},
              resumeExisting: false,
              firstMessage: {
                id: "first-entry-msg-1",
                role: "user",
                parts: [{ type: "text", text: "帮我安排两周跑步计划" }],
              },
            }}
          >
            <RuntimeProbe />
          </CoachRuntimeProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => expect(seenUrls.length).toBe(1));
    expect(new URL(seenUrls[0]).searchParams.get("intent")).toBe("plan-builder");
    expect(readStoredSessionIntent("sid-intent-1")).toBeNull();

    // Wait for first turn to settle, then send an ordinary follow-up.
    await waitFor(() =>
      expect(screen.getByTestId("msg-texts").textContent).toContain("收到"),
    );

    fireEvent.click(screen.getByText("send-followup"));
    await waitFor(() => expect(seenUrls.length).toBe(2));
    expect(new URL(seenUrls[1]).searchParams.get("intent")).toBeNull();
    expect(new URL(seenUrls[1]).searchParams.get("purpose")).toBe("DEFAULT");
  });

  it("polls server messages while running after focus/visibility recovery and syncs terminal reply", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mocks.fetchCoachSessionMessages
      .mockResolvedValueOnce([
        {
          id: "u1",
          role: "user",
          content: "帮我分析下本周负荷",
          createdAt: "2026-12-11T10:00:00.000Z",
          sequence: 1,
          message: null,
        },
        makeRunRow({
          id: "a1",
          runId: "run-sync-1",
          attemptId: "att-1",
          status: "running",
          revision: 2,
          text: "",
        }),
      ])
      .mockResolvedValueOnce([
        {
          id: "u1",
          role: "user",
          content: "帮我分析下本周负荷",
          createdAt: "2026-12-11T10:00:00.000Z",
          sequence: 1,
          message: null,
        },
        makeRunRow({
          id: "a1",
          runId: "run-sync-1",
          attemptId: "att-1",
          status: "completed",
          revision: 4,
          text: "服务端已完成分析：本周负荷合理。",
        }),
      ]);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <CoachRuntimeProvider
            sid="sid-recover-1"
            initialMessages={[]}
            enableUrlSeed={false}
          >
            <RuntimeProbe />
          </CoachRuntimeProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    // Simulate returning to this tab after another tab or background turn started running.
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });

    await waitFor(() =>
      expect(mocks.fetchCoachSessionMessages).toHaveBeenCalledTimes(1),
    );

    // Advance 2s polling interval to pick up the terminal completed state.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_100);
    });

    await waitFor(() =>
      expect(mocks.fetchCoachSessionMessages).toHaveBeenCalledTimes(2),
    );
    await waitFor(() =>
      expect(screen.getByTestId("msg-texts").textContent).toContain(
        "服务端已完成分析：本周负荷合理。",
      ),
    );

    // Once terminal, polling stops automatically.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(mocks.fetchCoachSessionMessages).toHaveBeenCalledTimes(2);
  });

  it("correctly identifies running runs and server snapshot advancement", () => {
    const runningMsg: CoachUiMessage = {
      id: "a1",
      role: "assistant",
      parts: [
        {
          type: "data-coach-run",
          id: "r1",
          data: {
            runId: "r1",
            attemptId: "att1",
            messageId: "a1",
            revision: 1,
            status: "running",
            startedAt: "2026-12-11T10:00:00.000Z",
            previousExecutionMs: 0,
            executionMs: 0,
          },
        },
      ],
    };
    const completedMsg: CoachUiMessage = {
      ...runningMsg,
      parts: [
        {
          type: "data-coach-run",
          id: "r1",
          data: {
            runId: "r1",
            attemptId: "att1",
            messageId: "a1",
            revision: 3,
            status: "completed",
            startedAt: "2026-12-11T10:00:00.000Z",
            endedAt: "2026-12-11T10:00:05.000Z",
            previousExecutionMs: 0,
            executionMs: 5_000,
          },
        },
        { type: "text", text: "完成", state: "done" },
      ],
    };
    expect(hasRunningCoachRun([runningMsg])).toBe(true);
    expect(hasRunningCoachRun([completedMsg])).toBe(false);
    expect(hasServerTranscriptChanged([runningMsg], [runningMsg])).toBe(false);
    expect(hasServerTranscriptChanged([runningMsg], [completedMsg])).toBe(true);
  });

  it("P1-1: syncs newer initialMessages into live useChat state when idle", async () => {
    const staleMessages: CoachUiMessage[] = [
      {
        id: "u1",
        role: "user",
        parts: [{ type: "text", text: "第一句" }],
      },
    ];
    const freshMessages: CoachUiMessage[] = [
      ...staleMessages,
      {
        id: "a1",
        role: "assistant",
        parts: [{ type: "text", text: "刚完成的最新回复" }],
      },
    ];
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const view = render(
      <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <CoachRuntimeProvider
            sid="sid-sync-initial"
            initialMessages={staleMessages}
            enableUrlSeed={false}
          >
            <RuntimeProbe />
          </CoachRuntimeProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("msg-count").textContent).toBe("1");

    view.rerender(
      <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <CoachRuntimeProvider
            sid="sid-sync-initial"
            initialMessages={freshMessages}
            enableUrlSeed={false}
          >
            <RuntimeProbe />
          </CoachRuntimeProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("msg-count").textContent).toBe("2"),
    );
    expect(screen.getByTestId("msg-texts").textContent).toContain(
      "刚完成的最新回复",
    );
  });

  it("134-P2-4: uniformly mounts CoachMarkdownSessionIdContext with the runtime sid", () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    function SidProbe() {
      const markdownSid = useContext(CoachMarkdownSessionIdContext);
      return <div data-testid="markdown-sid">{markdownSid ?? ""}</div>;
    }

    render(
      <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <CoachRuntimeProvider
            sid="review-digest-2026-12-11"
            initialMessages={[]}
            enableUrlSeed={false}
          >
            <SidProbe />
          </CoachRuntimeProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("markdown-sid").textContent).toBe(
      "review-digest-2026-12-11",
    );
  });

  it("P2-2: does not unconditionally invalidate pending proposals or working drafts on mount or sid switch", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const cancelSpy = vi.spyOn(queryClient, "cancelQueries");

    const view = render(
      <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <CoachRuntimeProvider
            sid="sid-mount-1"
            initialMessages={[]}
            enableUrlSeed={false}
          >
            <RuntimeProbe />
          </CoachRuntimeProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    view.rerender(
      <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <CoachRuntimeProvider
            sid="sid-mount-2"
            initialMessages={[]}
            enableUrlSeed={false}
          >
            <RuntimeProbe />
          </CoachRuntimeProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    await Promise.resolve();
    expect(cancelSpy).not.toHaveBeenCalled();
    expect(invalidateSpy).not.toHaveBeenCalled();
  });

  it("P2-3: consumes data-coach-operation via onData without calling response.clone() and polls RUNNING operations to completion", async () => {
    const cloneSpy = vi.fn();
    let activeOperationId = "";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      const parsedBody =
        typeof init?.body === "string"
          ? (JSON.parse(init.body) as { operationId?: string })
          : {};
      activeOperationId = parsedBody.operationId ?? "op-fallback";
      const response = sseResponse([
        { type: "start" },
        { type: "start-step" },
        { type: "text-start", id: "t1" },
        { type: "text-delta", id: "t1", delta: "完成" },
        { type: "text-end", id: "t1" },
        {
          type: "data-coach-operation",
          data: {
            operation: {
              operationId: activeOperationId,
              status: "COMPLETED",
            },
          },
          transient: true,
        },
        { type: "finish-step" },
        { type: "finish", finishReason: "stop" },
      ]);
      const originalClone = response.clone.bind(response);
      response.clone = () => {
        cloneSpy();
        return originalClone();
      };
      return response;
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <CoachRuntimeProvider
            sid="sid-op-complete"
            initialMessages={[]}
            enableUrlSeed={false}
          >
            <RuntimeProbe />
          </CoachRuntimeProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByText("send-followup"));
    await waitFor(() =>
      expect(screen.getByTestId("msg-texts").textContent).toContain("完成"),
    );

    expect(cloneSpy).not.toHaveBeenCalled();
    expect(
      readPendingAiOperation("COACH_SESSION", "sid-op-complete"),
    ).toBeNull();
    expect(mocks.fetchAiOperation).not.toHaveBeenCalled();

    // Now verify RUNNING operation triggers polling until COMPLETED without cloning SSE stream.
    let runningOpId = "";
    mocks.fetchAiOperation.mockImplementation(async (opId: string) => ({
      operationId: opId,
      status: "COMPLETED",
    }));
    vi.spyOn(globalThis, "fetch").mockImplementationOnce(async (_input, init) => {
      const parsedBody =
        typeof init?.body === "string"
          ? (JSON.parse(init.body) as { operationId?: string })
          : {};
      runningOpId = parsedBody.operationId ?? "op-running";
      const response = sseResponse([
        { type: "start" },
        { type: "start-step" },
        {
          type: "data-coach-operation",
          data: {
            operation: {
              operationId: runningOpId,
              status: "RUNNING",
            },
          },
          transient: true,
        },
        { type: "finish-step" },
        { type: "finish", finishReason: "stop" },
      ]);
      const originalClone = response.clone.bind(response);
      response.clone = () => {
        cloneSpy();
        return originalClone();
      };
      return response;
    });

    fireEvent.click(screen.getByText("send-followup"));
    await waitFor(
      () => expect(mocks.fetchAiOperation).toHaveBeenCalledWith(runningOpId, expect.any(AbortSignal)),
      { timeout: 3_000 },
    );
    await waitFor(() =>
      expect(
        readPendingAiOperation("COACH_SESSION", "sid-op-complete"),
      ).toBeNull(),
    );
    expect(cloneSpy).not.toHaveBeenCalled();
  });

  it("P2-1: passes purpose=REASONING when thinkingEnabled is toggled on and purpose=DEFAULT when toggled off", async () => {
    window.localStorage.removeItem("ai-coach-v2-thinking-enabled");
    const requestPurposes: Array<string | null> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = new URL(
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url,
        "http://localhost",
      );
      requestPurposes.push(url.searchParams.get("purpose"));
      return sseResponse([
        { type: "start" },
        { type: "start-step" },
        { type: "text-start", id: "t-p" },
        { type: "text-delta", id: "t-p", delta: "OK" },
        { type: "text-end", id: "t-p" },
        { type: "finish-step" },
        { type: "finish", finishReason: "stop" },
      ]);
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <CoachRuntimeProvider
            sid="sid-purpose-toggle"
            initialMessages={[]}
            enableUrlSeed={false}
          >
            <RuntimeProbe />
          </CoachRuntimeProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    const toggle = screen.getByTestId("mock-thinking-toggle");
    expect(toggle).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByText("send-followup"));
    await waitFor(() => expect(requestPurposes).toEqual(["REASONING"]));

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(screen.getByText("send-followup"));
    await waitFor(() =>
      expect(requestPurposes).toEqual(["REASONING", "DEFAULT"]),
    );
  });
});
