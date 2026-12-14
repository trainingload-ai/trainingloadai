import { StrictMode, useMemo, type ReactNode } from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UseChatHelpers } from "@ai-sdk/react";
import type { CoachUiMessage } from "@/lib/ai-coach-ui-parts";
import {
  CoachPanelProvider,
  resetCoachPanelStoreForTests,
  useCoachPanel,
  type CoachPanelPromptRequest,
} from "@/components/coach-panel/CoachPanelProvider";
import { COACH_MOBILE_MEDIA_QUERY } from "@/components/coach-panel/coach-viewport";
import { AiCoachClient } from "./coach-client";
import {
  CoachRuntimeEntryStarter,
  type CoachRuntimeEntry,
} from "./coach-runtime-entry";
import { resetCoachSidStoreForTests } from "./coach-sid-store";
import { syncDeletedCoachSession } from "./coach-session-deletion";

const mocks = vi.hoisted(() => ({
  pathname: "/",
  searchParams: new URLSearchParams(),
  push: vi.fn(),
  replace: vi.fn(),
  fetchMessages: vi.fn(),
  deleteSession: vi.fn(),
  sendMessage: vi.fn(),
  consent: { granted: true, isLoading: false },
  runtimeProps: [] as Array<{ sid: string; entry?: CoachRuntimeEntry }>,
  mobileNavigationConfig: undefined as
    | { leading?: ReactNode; trailing?: ReactNode }
    | undefined,
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => mocks.searchParams,
}));
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => mocks.pathname,
  useRouter: () => ({
    push: mocks.push,
    replace: mocks.replace,
  }),
}));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock("@/public-demo/use-viewer-session", () => ({
  useViewerSession: () => ({
    data: { user: { id: "athlete-1" } },
    isPending: false,
  }),
}));
vi.mock("@/hooks/useSetPageTitle", () => ({
  useSetPageTitle: vi.fn(),
}));
vi.mock("@/components/mobile-app/components/MobileNavigationProvider", () => ({
  useMobileNavigation: vi.fn((config: { leading?: ReactNode; trailing?: ReactNode }) => {
    mocks.mobileNavigationConfig = config;
  }),
}));
vi.mock("@/components/mobile-app/hooks/use-mobile-edge-swipe", () => ({
  useMobileEdgeSwipe: vi.fn(),
}));
vi.mock("@/api/ai-data-consent", () => ({
  useAiDataConsent: () => ({
    data: { granted: mocks.consent.granted },
    isLoading: mocks.consent.isLoading,
  }),
}));
vi.mock("@/api/ai-coach", () => ({
  aiCoachMessagesQueryKey: (sid: string) => ["ai-coach-messages", sid],
  fetchCoachSessionMessages: (...args: unknown[]) =>
    mocks.fetchMessages(...args),
  deleteCoachSession: (...args: unknown[]) => mocks.deleteSession(...args),
  invalidateCoachSessionLists: vi.fn(),
}));
vi.mock("./coach-history-panel", () => ({
  CoachHistoryMobileSheet: () => null,
}));
vi.mock("./coach-history-full-page", () => ({
  CoachHistoryFullPage: () => null,
}));
vi.mock("./coach-thread", () => ({
  CoachThreadLoading: () => <div data-testid="coach-loading" />,
}));
vi.mock("./coach-runtime-provider", () => ({
  CoachRuntimeProvider: ({
    sid,
    initialMessages,
    entry,
  }: {
    sid: string;
    initialMessages: CoachUiMessage[];
    entry?: CoachRuntimeEntry;
  }) => {
    mocks.runtimeProps.push({ sid, entry });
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
      <div data-testid="coach-runtime" data-sid={sid}>
        <CoachRuntimeEntryStarter entry={entry} chat={chat} ready />
      </div>
    );
  },
}));

const originalMatchMedia = window.matchMedia;
function mockMobileViewport(mobile: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => ({
      matches: mobile && query === COACH_MOBILE_MEDIA_QUERY,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

function PromptTrigger({
  onReady,
}: {
  onReady: (api: {
    openWithPrompt: (request: CoachPanelPromptRequest) => void;
    getPending: () => unknown;
    isOpen: () => boolean;
  }) => void;
}) {
  const panel = useCoachPanel();
  onReady({
    openWithPrompt: panel.openWithPrompt,
    getPending: () => panel.pendingRouteHandoff,
    isOpen: () => panel.open,
  });
  return null;
}

function createQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

beforeEach(() => {
  mocks.pathname = "/";
  mocks.searchParams = new URLSearchParams();
  mocks.push.mockReset();
  mocks.replace.mockReset();
  mocks.fetchMessages.mockReset();
  mocks.fetchMessages.mockResolvedValue([]);
  mocks.deleteSession.mockReset();
  mocks.deleteSession.mockResolvedValue(true);
  mocks.sendMessage.mockReset();
  mocks.sendMessage.mockResolvedValue(undefined);
  mocks.consent = { granted: true, isLoading: false };
  mocks.runtimeProps = [];
  mocks.mobileNavigationConfig = undefined;
  mockMobileViewport(true);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: originalMatchMedia,
  });
  resetCoachPanelStoreForTests();
  resetCoachSidStoreForTests();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("AiCoachClient mobile route handoff", () => {
  it("consumes a pending prompt once under StrictMode and never replays on remount", async () => {
    let triggerApi: {
      openWithPrompt: (request: CoachPanelPromptRequest) => void;
      getPending: () => unknown;
      isOpen: () => boolean;
    } | null = null;

    const triggerRender = render(
      <CoachPanelProvider>
        <PromptTrigger onReady={(api) => (triggerApi = api)} />
      </CoachPanelProvider>,
    );
    act(() => {
      triggerApi!.openWithPrompt({
        prompt: "请帮我分析今天的恢复建议",
        intent: "general",
      });
    });
    expect(triggerApi!.isOpen()).toBe(false);
    expect(mocks.push).toHaveBeenCalledWith("/ai-coach");
    expect(triggerApi!.getPending()).toBeDefined();
    triggerRender.unmount();

    // Navigate to /ai-coach and mount under StrictMode.
    mocks.pathname = "/ai-coach";
    const queryClient = createQueryClient();
    let latestPanelPending: unknown = "unset";
    const mounted = render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <CoachPanelProvider>
            <PromptTrigger
              onReady={(api) => {
                latestPanelPending = api.getPending();
              }}
            />
            <AiCoachClient />
          </CoachPanelProvider>
        </QueryClientProvider>
      </StrictMode>,
    );

    await waitFor(() => expect(mocks.sendMessage).toHaveBeenCalledTimes(1));
    expect(mocks.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        role: "user",
        parts: [{ type: "text", text: "请帮我分析今天的恢复建议" }],
      }),
    );
    expect(latestPanelPending).toBeUndefined();

    // Simulate navigating back and re-opening /ai-coach: must not resend.
    mounted.unmount();
    render(
      <StrictMode>
        <QueryClientProvider client={createQueryClient()}>
          <CoachPanelProvider>
            <AiCoachClient />
          </CoachPanelProvider>
        </QueryClientProvider>
      </StrictMode>,
    );
    await waitFor(() => expect(mocks.runtimeProps.length).toBeGreaterThan(0));
    expect(mocks.sendMessage).toHaveBeenCalledTimes(1);
  });

  it("hands off todaySuggestionId and server sessionId without deleting the empty session", async () => {
    let triggerApi: {
      openWithPrompt: (request: CoachPanelPromptRequest) => void;
    } | null = null;

    const triggerRender = render(
      <CoachPanelProvider>
        <PromptTrigger onReady={(api) => (triggerApi = api)} />
      </CoachPanelProvider>,
    );
    act(() => {
      triggerApi!.openWithPrompt({
        prompt: "Review today's advice",
        intent: "today-suggestion",
        sessionId: "server-guidance-session-1",
        resumeExisting: false,
        todaySuggestionId: "suggestion-1",
        openReason: "today_suggestion",
      });
    });
    expect(mocks.push).toHaveBeenCalledWith("/ai-coach");
    triggerRender.unmount();

    mocks.pathname = "/ai-coach";
    render(
      <StrictMode>
        <QueryClientProvider client={createQueryClient()}>
          <CoachPanelProvider>
            <AiCoachClient />
          </CoachPanelProvider>
        </QueryClientProvider>
      </StrictMode>,
    );

    await waitFor(() => expect(mocks.sendMessage).toHaveBeenCalledTimes(1));
    expect(mocks.replace).toHaveBeenCalledWith(
      "/ai-coach?sid=server-guidance-session-1",
      { scroll: false },
    );
    expect(mocks.deleteSession).not.toHaveBeenCalled();
    expect(mocks.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        role: "user",
        parts: [
          { type: "text", text: "Review today's advice" },
          {
            type: "data-coach-user-tool-result",
            id: "client:today_suggestion_context",
            data: {
              toolUseId: "client:today_suggestion_context",
              content: {
                kind: "today_suggestion_context",
                version: 2,
                suggestionId: "suggestion-1",
              },
            },
          },
        ],
      }),
    );
    const lastRuntime = mocks.runtimeProps[mocks.runtimeProps.length - 1];
    expect(lastRuntime?.sid).toBe("server-guidance-session-1");
    expect(lastRuntime?.entry).toMatchObject({
      intent: "today-suggestion",
      branchContext: { openReason: "today_suggestion" },
    });
  });

  it("resumes an existing session on /ai-coach without sending a duplicate first turn", async () => {
    mocks.fetchMessages.mockResolvedValue([
      {
        id: "msg-1",
        role: "user",
        content: "Earlier question",
        parts: [{ type: "text", text: "Earlier question" }],
      },
    ]);

    let triggerApi: {
      openWithPrompt: (request: CoachPanelPromptRequest) => void;
    } | null = null;
    const triggerRender = render(
      <CoachPanelProvider>
        <PromptTrigger onReady={(api) => (triggerApi = api)} />
      </CoachPanelProvider>,
    );
    act(() => {
      triggerApi!.openWithPrompt({
        prompt: "Review today's advice",
        intent: "today-suggestion",
        sessionId: "existing-guidance-session",
        resumeExisting: true,
        todaySuggestionId: "suggestion-1",
        openReason: "today_suggestion",
      });
    });
    triggerRender.unmount();

    mocks.pathname = "/ai-coach";
    render(
      <StrictMode>
        <QueryClientProvider client={createQueryClient()}>
          <CoachPanelProvider>
            <AiCoachClient />
          </CoachPanelProvider>
        </QueryClientProvider>
      </StrictMode>,
    );

    await waitFor(() =>
      expect(
        mocks.runtimeProps.some((p) => p.sid === "existing-guidance-session"),
      ).toBe(true),
    );
    expect(mocks.sendMessage).not.toHaveBeenCalled();
  });

  it("sends in place without navigating when openWithPrompt is called while already on /ai-coach on mobile", async () => {
    mocks.pathname = "/ai-coach";
    let triggerApi: {
      openWithPrompt: (request: CoachPanelPromptRequest) => void;
    } | null = null;

    render(
      <StrictMode>
        <QueryClientProvider client={createQueryClient()}>
          <CoachPanelProvider>
            <PromptTrigger onReady={(api) => (triggerApi = api)} />
            <AiCoachClient />
          </CoachPanelProvider>
        </QueryClientProvider>
      </StrictMode>,
    );

    act(() => {
      triggerApi!.openWithPrompt({
        prompt: "原地继续分析",
      });
    });

    await waitFor(() => expect(mocks.sendMessage).toHaveBeenCalledTimes(1));
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        parts: [{ type: "text", text: "原地继续分析" }],
      }),
    );
  });

  it("registers aligned History and MessageSquarePlus mobile top-bar actions with accessible labels", () => {
    mocks.pathname = "/ai-coach";
    render(
      <QueryClientProvider client={createQueryClient()}>
        <CoachPanelProvider>
          <AiCoachClient />
        </CoachPanelProvider>
      </QueryClientProvider>,
    );

    expect(mocks.mobileNavigationConfig?.leading).toBeDefined();
    expect(mocks.mobileNavigationConfig?.trailing).toBeDefined();

    render(
      <>
        {mocks.mobileNavigationConfig?.leading}
        {mocks.mobileNavigationConfig?.trailing}
      </>,
    );

    const historyButton = screen.getByRole("button", { name: "openSheet" });
    expect(historyButton).toHaveClass(
      "size-9",
      "text-foreground/80",
      "hover:text-foreground",
      "[&_svg]:size-[18px]",
      "ml-0",
    );
    expect(historyButton).not.toHaveClass("size-11", "[&_svg]:size-[22px]");
    const historySvg = historyButton.querySelector("svg");
    expect(historySvg).not.toBeNull();
    expect(historySvg).toHaveClass("size-[18px]");
    expect(historySvg?.getAttribute("class") ?? "").not.toContain("lucide");
    expect(historySvg).toHaveAttribute("stroke-width", "1.75");
    expect(historySvg).toHaveAttribute("aria-hidden", "true");

    const newChatButton = screen.getByRole("button", {
      name: "actions.newChat",
    });
    expect(newChatButton).toHaveClass(
      "size-9",
      "text-foreground/80",
      "hover:text-foreground",
      "[&_svg]:size-[18px]",
      "mr-0",
    );
    expect(newChatButton).not.toHaveClass("size-11", "[&_svg]:size-[22px]");
    const newChatSvg = newChatButton.querySelector("svg");
    expect(newChatSvg).not.toBeNull();
    expect(newChatSvg).toHaveClass("size-[18px]");
    expect(newChatSvg?.getAttribute("class") ?? "").not.toContain("lucide");
    expect(newChatSvg).toHaveAttribute("stroke-width", "1.75");
    expect(newChatSvg).toHaveAttribute("aria-hidden", "true");
  });

  it("resets /ai-coach to a clean new conversation when its active session is deleted from another entry point", async () => {
    mocks.pathname = "/ai-coach";
    mocks.searchParams = new URLSearchParams("sid=active-page-session");
    mocks.fetchMessages.mockResolvedValue([
      {
        id: "m-1",
        role: "user",
        content: "旧消息",
        createdAt: "2026-12-11T08:00:00.000Z",
      },
    ]);
    const queryClient = createQueryClient();

    render(
      <QueryClientProvider client={queryClient}>
        <CoachPanelProvider>
          <AiCoachClient />
        </CoachPanelProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("coach-runtime")).toHaveAttribute(
        "data-sid",
        "active-page-session",
      );
    });

    act(() => {
      syncDeletedCoachSession(queryClient, "active-page-session");
    });

    await waitFor(() => {
      expect(screen.getByTestId("coach-runtime")).toHaveAttribute(
        "data-sid",
        "",
      );
    });
    expect(mocks.replace).toHaveBeenCalledWith("/ai-coach", { scroll: false });
    expect(
      queryClient.getQueryData(["ai-coach-messages", "active-page-session"]),
    ).toBeUndefined();
  });
});
