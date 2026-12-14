import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AI_COACH_SESSIONS_HISTORY_QUERY_KEY,
  AI_COACH_SESSIONS_SIDEBAR_QUERY_KEY,
} from "@/api/ai-coach";
import { CoachRuntimeProvider } from "./coach-runtime-provider";
import { useCoachActions, useCoachThread } from "./coach-chat-provider";
import { CoachComposer } from "./coach-assistant-composer";
import { readCoachTurnError } from "./coach-turn-error-model";
import zhMessages from "../../../../../../../packages/messages/client-core/zh.json";

const mocks = vi.hoisted(() => ({
  toastError: vi.fn(),
  fetchCoachSessionMessages: vi.fn(async () => []),
  loadSettings: vi.fn(async () => undefined),
  onDialogOpen: vi.fn(),
  lastOnDecision: null as ((granted: boolean) => void) | null,
  lastOnOpenChange: null as ((open: boolean) => void) | null,
}));

vi.mock("sonner", () => ({
  toast: {
    error: (...args: unknown[]) => mocks.toastError(...args),
    success: vi.fn(),
    dismiss: vi.fn(),
  },
}));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock("@/public-demo/use-viewer-session", () => ({
  useViewerSession: () => ({ data: { user: { id: "user-1" } } }),
}));

vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: false }),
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
    fetchCoachSessionMessages: () => mocks.fetchCoachSessionMessages(),
  };
});

vi.mock("@/components/coach-panel/CoachPendingChangesBar", () => ({
  CoachPendingChangesBar: () => null,
}));

vi.mock("@deployment/managed-ui", () => ({
  useGuestAccessText: () => (key: string) => key,
  useManagedAiAccessRecovery: () => ({
    recoveryAction: undefined,
    overlay: null,
  }),
}));

vi.mock("@/components/ai-consent/AiDataConsentDialog", () => ({
  AiDataConsentDialog: ({
    open,
    onOpenChange,
    onDecision,
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onDecision?: (granted: boolean) => void;
  }) => {
    mocks.lastOnOpenChange = onOpenChange;
    mocks.lastOnDecision = onDecision ?? null;
    if (!open) return null;
    mocks.onDialogOpen();
    return (
      <div role="dialog" data-testid="ai-consent-dialog">
        <button
          type="button"
          onClick={() => {
            onDecision?.(true);
            onOpenChange(false);
          }}
        >
          Accept AI Consent
        </button>
        <button
          type="button"
          onClick={() => {
            onDecision?.(false);
            onOpenChange(false);
          }}
        >
          Decline AI Consent
        </button>
      </div>
    );
  },
}));

vi.mock("./coach-thread", () => ({
  CoachThread: ({ turnError }: { turnError: string | null }) => {
    const actions = useCoachActions();
    const messages = useCoachThread((s) => s.messages);
    return (
      <div data-testid="mock-thread">
        <div data-testid="message-count">{messages.length}</div>
        <div data-testid="message-texts">
          {messages
            .map((m) =>
              m.content
                .filter((p) => p.type === "text")
                .map((p) => p.text)
                .join(""),
            )
            .join("|")}
        </div>
        <div data-testid="turn-error">{turnError ?? ""}</div>
        <button
          type="button"
          onClick={() => void actions.append("安排近期课表")}
        >
          Starter: 安排近期课表
        </button>
        <CoachComposer variant="embedded" showPendingChanges={false} />
      </div>
    );
  },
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

beforeEach(() => {
  vi.clearAllMocks();
  mocks.lastOnDecision = null;
  mocks.lastOnOpenChange = null;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Coach AI consent gating & sidebar history real-time sync", () => {
  it("intercepts unauthorized starter click before sending, never fetches or flashes error, and auto-sends after acceptance", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      sseResponse([
        { type: "start" },
        { type: "start-step" },
        { type: "text-start", id: "t-1" },
        { type: "text-delta", id: "t-1", delta: "已为你规划本周课表" },
        { type: "text-end", id: "t-1" },
        { type: "finish-step" },
        { type: "finish", finishReason: "stop" },
      ]),
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <CoachRuntimeProvider
            sid="sid-consent-starter"
            initialMessages={[]}
            variant="embedded"
            enableUrlSeed={false}
            aiConsentGranted={false}
          />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Starter: 安排近期课表" }));

    expect(await screen.findByTestId("ai-consent-dialog")).toBeVisible();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId("message-count").textContent).toBe("0");
    expect(screen.getByTestId("turn-error").textContent).toBe("");
    expect(mocks.toastError).not.toHaveBeenCalled();

    // Accept consent -> automatically resumes the pending starter prompt
    fireEvent.click(screen.getByRole("button", { name: "Accept AI Consent" }));

    await waitFor(() =>
      expect(screen.getByTestId("message-texts").textContent).toContain(
        "已为你规划本周课表",
      ),
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  it("preserves composer draft when unauthorized and sends after user grants consent", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      sseResponse([
        { type: "start" },
        { type: "start-step" },
        { type: "text-start", id: "t-2" },
        { type: "text-delta", id: "t-2", delta: "收到你的问题" },
        { type: "text-end", id: "t-2" },
        { type: "finish-step" },
        { type: "finish", finishReason: "stop" },
      ]),
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <CoachRuntimeProvider
            sid="sid-consent-draft"
            initialMessages={[]}
            variant="embedded"
            enableUrlSeed={false}
            aiConsentGranted={false}
          />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    const textbox = screen.getByRole("textbox");
    fireEvent.change(textbox, { target: { value: "帮我看下本周负荷" } });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));

    expect(await screen.findByTestId("ai-consent-dialog")).toBeVisible();
    expect(fetchSpy).not.toHaveBeenCalled();
    // Draft is preserved while waiting for consent decision
    expect(textbox).toHaveValue("帮我看下本周负荷");

    // Declining keeps draft intact
    fireEvent.click(screen.getByRole("button", { name: "Decline AI Consent" }));
    expect(screen.queryByTestId("ai-consent-dialog")).not.toBeInTheDocument();
    expect(textbox).toHaveValue("帮我看下本周负荷");
    expect(fetchSpy).not.toHaveBeenCalled();

    // Submitting again and accepting clears draft and sends the message
    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    expect(await screen.findByTestId("ai-consent-dialog")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Accept AI Consent" }));

    await waitFor(() =>
      expect(screen.getByTestId("message-texts").textContent).toContain(
        "收到你的问题",
      ),
    );
    expect(textbox).toHaveValue("");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("handles backend SSE AI_DATA_CONSENT_REQUIRED without flashing turn error and opens consent dialog", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        sseResponse([
          { type: "start" },
          { type: "start-step" },
          {
            type: "data-coach-turn-error",
            id: "coach-turn-error",
            data: {
              code: "business",
              message: "AI_DATA_CONSENT_REQUIRED",
            },
          },
          { type: "error", errorText: "AI_DATA_CONSENT_REQUIRED" },
        ]),
      )
      .mockResolvedValueOnce(
        sseResponse([
          { type: "start" },
          { type: "start-step" },
          { type: "text-start", id: "t-3" },
          { type: "text-delta", id: "t-3", delta: "授权后成功回复" },
          { type: "text-end", id: "t-3" },
          { type: "finish-step" },
          { type: "finish", finishReason: "stop" },
        ]),
      );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    render(
      <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <CoachRuntimeProvider
            sid="sid-consent-sse-fallback"
            initialMessages={[]}
            variant="embedded"
            enableUrlSeed={false}
          />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Starter: 安排近期课表" }));

    expect(await screen.findByTestId("ai-consent-dialog")).toBeVisible();
    await waitFor(() =>
      expect(screen.getByTestId("message-count").textContent).toBe("0"),
    );
    expect(screen.getByTestId("turn-error").textContent).toBe("");
    expect(mocks.toastError).not.toHaveBeenCalled();
    expect(invalidateSpy).not.toHaveBeenCalledWith({
      queryKey: AI_COACH_SESSIONS_SIDEBAR_QUERY_KEY,
    });

    // Accepting consent replays the prompt automatically
    fireEvent.click(screen.getByRole("button", { name: "Accept AI Consent" }));
    await waitFor(() =>
      expect(screen.getByTestId("message-texts").textContent).toContain(
        "授权后成功回复",
      ),
    );
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("handles HTTP 403 AI_DATA_CONSENT_REQUIRED without toast or turnError", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ code: 10015, message: "AI_DATA_CONSENT_REQUIRED" }),
        {
          status: 403,
          headers: { "content-type": "application/json" },
        },
      ),
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <CoachRuntimeProvider
            sid="sid-consent-403"
            initialMessages={[]}
            variant="embedded"
            enableUrlSeed={false}
          />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Starter: 安排近期课表" }));

    expect(await screen.findByTestId("ai-consent-dialog")).toBeVisible();
    await waitFor(() =>
      expect(screen.getByTestId("message-count").textContent).toBe("0"),
    );
    expect(screen.getByTestId("turn-error").textContent).toBe("");
    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  it("ignores AI_DATA_CONSENT_REQUIRED in readCoachTurnError so failed reply card never flashes", () => {
    expect(
      readCoachTurnError([
        {
          type: "data",
          name: "coach-turn-error",
          data: { code: "business", message: "AI_DATA_CONSENT_REQUIRED" },
        },
      ]),
    ).toBeNull();
    expect(
      readCoachTurnError([
        {
          type: "data",
          name: "coach-turn-error",
          data: { code: "10015", message: "Forbidden" },
        },
      ]),
    ).toBeNull();
  });

  it("immediately invalidates sidebar and history coach session lists on the first stream frame before the turn completes", async () => {
    let finishStream!: () => void;
    const encoder = new TextEncoder();

    vi.spyOn(globalThis, "fetch").mockImplementationOnce(async () => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          const push = (frame: unknown) =>
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(frame)}\n\n`));
          push({ type: "start" });
          push({ type: "start-step" });
          push({
            type: "data-coach-run",
            id: "run-live-1",
            data: {
              runId: "run-live-1",
              attemptId: "attempt-live-1",
              messageId: "msg-live-1",
              revision: 0,
              status: "running",
              startedAt: "2026-12-12T08:00:00.000Z",
              previousExecutionMs: 0,
              executionMs: 0,
              retryBlocked: false,
            },
          });
          finishStream = () => {
            push({ type: "text-start", id: "t-live" });
            push({ type: "text-delta", id: "t-live", delta: "实时刷新完成" });
            push({ type: "text-end", id: "t-live" });
            push({ type: "finish-step" });
            push({ type: "finish", finishReason: "stop" });
            controller.enqueue(encoder.encode("data: [DONE]\n\n"));
            controller.close();
          };
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream; charset=utf-8" },
      });
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    render(
      <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <CoachRuntimeProvider
            sid="sid-live-refresh"
            initialMessages={[]}
            variant="embedded"
            enableUrlSeed={false}
            aiConsentGranted
          />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Starter: 安排近期课表" }));

    // Sidebar list must invalidate immediately while the stream is still open!
    await waitFor(() =>
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: AI_COACH_SESSIONS_SIDEBAR_QUERY_KEY,
      }),
    );
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: AI_COACH_SESSIONS_HISTORY_QUERY_KEY,
    });
    const sidebarCallsDuringStream = invalidateSpy.mock.calls.filter(
      ([arg]) =>
        JSON.stringify((arg as { queryKey?: unknown })?.queryKey) ===
        JSON.stringify(AI_COACH_SESSIONS_SIDEBAR_QUERY_KEY),
    ).length;
    expect(sidebarCallsDuringStream).toBe(1);

    // Completing the turn triggers a second refresh for updated reply preview / title
    finishStream();
    await waitFor(() =>
      expect(screen.getByTestId("message-texts").textContent).toContain(
        "实时刷新完成",
      ),
    );
    const sidebarCallsAfterFinish = invalidateSpy.mock.calls.filter(
      ([arg]) =>
        JSON.stringify((arg as { queryKey?: unknown })?.queryKey) ===
        JSON.stringify(AI_COACH_SESSIONS_SIDEBAR_QUERY_KEY),
    ).length;
    expect(sidebarCallsAfterFinish).toBeGreaterThanOrEqual(2);
  });
});
