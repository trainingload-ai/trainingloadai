import { useMemo } from "react";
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
import type { UseChatHelpers } from "@ai-sdk/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../../../../packages/messages/client-core/zh.json";
import type { CoachUiMessage } from "@/lib/ai-coach-ui-parts";
import { queryKeys } from "@/lib/query-keys";
import {
  operationIdForRequest,
  readPendingAiOperation,
} from "@/lib/ai-operation-recovery";
import {
  CoachRuntimeEntryStarter,
  type CoachRuntimeEntry,
} from "@/app/[locale]/(main)/ai-coach/coach-runtime-entry";
import { CoachSidebarHistoryList } from "@/app/[locale]/(main)/ai-coach/coach-history-panel";
import { syncDeletedCoachSession } from "@/app/[locale]/(main)/ai-coach/coach-session-deletion";
import {
  CoachPanelProvider,
  resetCoachPanelStoreForTests,
  subscribeCoachSessionDeleted,
  useCoachPanel,
} from "./CoachPanelProvider";
import CoachSidePanelRuntime from "./CoachSidePanelRuntime";

const mocks = vi.hoisted(() => ({
  pathname: "/",
  push: vi.fn(),
  fetchSessions: vi.fn(),
  fetchMessages: vi.fn(),
  deleteSession: vi.fn(),
  sendMessage: vi.fn<(message: CoachUiMessage) => Promise<void>>(),
  mountedRuntimeInstances: [] as Array<{
    sid: string;
    initialMessages: CoachUiMessage[];
  }>,
  unmountedSids: [] as string[],
}));

vi.mock("@deployment/managed-ui", () => ({
  useGuestAccessText: () => (key: string) => key,
}));
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => mocks.pathname,
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock("@/public-demo/use-viewer-session", () => ({
  useViewerSession: () => ({
    data: { user: { id: "athlete-1" } },
    isPending: false,
  }),
}));
vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: false, loading: false }),
}));
vi.mock("@/hooks/use-mobile", () => ({
  usePcViewport: () => true,
}));
vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    message: vi.fn(),
  },
}));
vi.mock("@/api/ai-coach", async () => {
  const actual = await vi.importActual<typeof import("@/api/ai-coach")>(
    "@/api/ai-coach",
  );
  return {
    ...actual,
    fetchCoachSessionsPage: (...args: unknown[]) => mocks.fetchSessions(...args),
    fetchCoachSessionMessages: (...args: unknown[]) =>
      mocks.fetchMessages(...args),
    deleteCoachSession: (...args: unknown[]) => mocks.deleteSession(...args),
  };
});
vi.mock("@/app/[locale]/(main)/ai-coach/coach-runtime-provider", async () => {
  const React = await import("react");
  return {
    CoachRuntimeProvider: ({
      sid,
      initialMessages,
      entry,
      onConsumeEntry,
    }: {
      sid: string;
      initialMessages: CoachUiMessage[];
      entry?: CoachRuntimeEntry;
      onConsumeEntry?: (entryKey: string) => void;
    }) => {
      React.useEffect(() => {
        mocks.mountedRuntimeInstances.push({ sid, initialMessages });
        return () => {
          mocks.unmountedSids.push(sid);
        };
      }, [sid, initialMessages]);

      const chat = useMemo(
        () =>
          ({
            messages: initialMessages,
            status: "ready",
            sendMessage: mocks.sendMessage,
          }) as unknown as UseChatHelpers<CoachUiMessage>,
        [initialMessages],
      );

      return (
        <div
          data-testid="side-panel-runtime"
          data-sid={sid}
          data-message-count={initialMessages.length}
        >
          {initialMessages.map((msg) => (
            <div key={msg.id} data-testid="rendered-message">
              {msg.parts
                .filter((p) => p.type === "text")
                .map((p) => ("text" in p ? p.text : ""))
                .join("")}
            </div>
          ))}
          <CoachRuntimeEntryStarter
            entry={entry}
            chat={chat}
            ready
            onConsumeEntry={onConsumeEntry}
          />
        </div>
      );
    },
  };
});

function SidePanelHarness() {
  const panel = useCoachPanel();
  return (
    <div>
      <div data-testid="panel-state" data-open={String(panel.open)} data-sid={panel.sid} />
      <button
        type="button"
        onClick={() =>
          panel.openWithPrompt({
            prompt: "请结合今日建议给我安排训练",
            intent: "today-suggestion",
            sessionId: "fact-guidance-today-1",
            resumeExisting: false,
            todaySuggestionId: "tok-1",
            openReason: "today_suggestion",
          })
        }
      >
        Ask Today Suggestion
      </button>
      <CoachSidePanelRuntime
        sid={panel.sid}
        entry={panel.entry}
        visible={panel.visible}
        onPersistSid={panel.setSid}
      />
    </div>
  );
}

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  mocks.pathname = "/";
  mocks.push.mockReset();
  mocks.fetchSessions.mockReset();
  mocks.fetchMessages.mockReset();
  mocks.deleteSession.mockReset();
  mocks.sendMessage.mockReset();
  mocks.sendMessage.mockResolvedValue(undefined);
  mocks.mountedRuntimeInstances.length = 0;
  mocks.unmountedSids.length = 0;
  mocks.deleteSession.mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
  resetCoachPanelStoreForTests();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("Coach session deletion sync between sidebar, side panel, and deterministic fact-guidance sessions", () => {
  it("immediately resets the open side panel and clears query cache when deleting the active fact-guidance session, then starts clean on re-ask", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const deletedRows = [
      {
        id: "m-old-user",
        role: "user" as const,
        content: "旧的今日建议提问",
        createdAt: "2026-12-11T08:00:00.000Z",
      },
      {
        id: "m-old-asst",
        role: "assistant" as const,
        content: "旧的已删除教练回复",
        createdAt: "2026-12-11T08:00:05.000Z",
      },
    ];
    let sessionDeletedOnServer = false;
    mocks.fetchMessages.mockImplementation(async (sid: string) => {
      if (sid === "fact-guidance-today-1" && !sessionDeletedOnServer) {
        return deletedRows;
      }
      return [];
    });
    mocks.fetchSessions.mockImplementation(async () => ({
      items: sessionDeletedOnServer
        ? []
        : [
            {
              id: "fact-guidance-today-1",
              title: "今天计划里没有安排训练，明天也没有，",
              updatedAt: "2026-12-11T08:00:05.000Z",
              pinnedAt: null,
              lastMessagePreview: "旧的今日建议提问",
              lastReplyPreview: "旧的已删除教练回复",
            },
          ],
      nextOffset: null,
    }));
    mocks.deleteSession.mockImplementation(async () => {
      sessionDeletedOnServer = true;
      return true;
    });

    // Seed pending AI operation and stored intent for the deterministic sid.
    operationIdForRequest({
      kind: "COACH_SESSION",
      entityId: "fact-guidance-today-1",
      requestFingerprint: "fp-old",
    });
    window.sessionStorage.setItem(
      "ai-coach-v2-session-intent",
      JSON.stringify({
        sid: "fact-guidance-today-1",
        intent: "today-suggestion",
      }),
    );

    render(
      <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider
          locale="zh"
          messages={messages}
          timeZone="Asia/Shanghai"
        >
          <CoachPanelProvider>
            <CoachSidebarHistoryList
              activeSid=""
              heading={<span>教练</span>}
              onSelectSession={vi.fn()}
              onSessionDeleted={vi.fn()}
              onViewAll={vi.fn()}
              onNewChat={vi.fn()}
            />
            <SidePanelHarness />
          </CoachPanelProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    // Wait for the left sidebar history item to appear.
    await waitFor(() => {
      expect(
        screen.getByText("今天计划里没有安排训练，明天也没有，"),
      ).toBeInTheDocument();
    });

    // Open the side panel on the existing fact-guidance session with old messages.
    fireEvent.click(screen.getByRole("button", { name: "Ask Today Suggestion" }));

    await waitFor(() => {
      expect(screen.getByTestId("side-panel-runtime")).toHaveAttribute(
        "data-sid",
        "fact-guidance-today-1",
      );
      expect(screen.getByText("旧的已删除教练回复")).toBeInTheDocument();
    });
    expect(
      queryClient.getQueryData(
        queryKeys.aiCoach.messages("fact-guidance-today-1"),
      ),
    ).toEqual(deletedRows);

    // Delete that session directly through the left sidebar UI (delete button -> confirm dialog).
    fireEvent.click(
      screen.getByRole("button", { name: messages.AiCoachPage.history.delete }),
    );
    fireEvent.click(
      await screen.findByRole("button", {
        name: messages.AiCoachPage.history.deleteConfirm,
      }),
    );

    await waitFor(() => {
      expect(mocks.deleteSession).toHaveBeenCalledWith("fact-guidance-today-1");
    });

    // 1. Right side panel stays open, switches to a brand-new sid, unmounts old runtime,
    //    clears old messages, updates sessionStorage, and removes query cache + pending op.
    await waitFor(() => {
      const runtime = screen.getByTestId("side-panel-runtime");
      expect(runtime.getAttribute("data-sid")).not.toBe(
        "fact-guidance-today-1",
      );
      expect(runtime.getAttribute("data-message-count")).toBe("0");
    });
    expect(screen.queryByText("旧的已删除教练回复")).not.toBeInTheDocument();
    expect(mocks.unmountedSids).toContain("fact-guidance-today-1");
    expect(
      queryClient.getQueryData(
        queryKeys.aiCoach.messages("fact-guidance-today-1"),
      ),
    ).toBeUndefined();
    expect(
      readPendingAiOperation("COACH_SESSION", "fact-guidance-today-1"),
    ).toBeNull();
    expect(
      window.sessionStorage.getItem("ai-coach-v2-session-intent"),
    ).toBeNull();
    expect(
      window.sessionStorage.getItem(
        "trainingload-coach-side-panel-session-v1:athlete-1",
      ),
    ).toBe(screen.getByTestId("panel-state").getAttribute("data-sid"));

    // 2. Click "Ask Today Suggestion" again -> deterministic sid is reopened with 0 old
    //    messages and sends a clean fresh first turn without stacking deleted history.
    mocks.sendMessage.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Ask Today Suggestion" }));

    await waitFor(() => {
      const runtime = screen.getByTestId("side-panel-runtime");
      expect(runtime).toHaveAttribute("data-sid", "fact-guidance-today-1");
      expect(runtime).toHaveAttribute("data-message-count", "0");
    });
    expect(screen.queryByText("旧的已删除教练回复")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(mocks.sendMessage).toHaveBeenCalledTimes(1);
    });
  });

  it("notifies subscribed /ai-coach listeners when a session is deleted from any entry point", () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const received: string[] = [];
    const unsubscribe = subscribeCoachSessionDeleted((sid) => {
      received.push(sid);
    });

    try {
      queryClient.setQueryData(queryKeys.aiCoach.messages("sid-page-1"), [
        { id: "m1", role: "user", content: "hello", createdAt: "2026-12-11T00:00:00Z" },
      ]);
      syncDeletedCoachSession(queryClient, "sid-page-1");

      expect(received).toEqual(["sid-page-1"]);
      expect(
        queryClient.getQueryData(queryKeys.aiCoach.messages("sid-page-1")),
      ).toBeUndefined();
    } finally {
      unsubscribe();
    }
  });
});
