import { useState } from "react";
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
import jaMessages from "../../../../../packages/messages/client-core/ja.json";
import zhHantMessages from "../../../../../packages/messages/client-core/zh-hant.json";
import type { CoachUiMessage } from "@/lib/ai-coach-ui-parts";
import {
  CoachRuntimeEntryStarter,
  type CoachRuntimeEntry,
} from "@/app/[locale]/(main)/ai-coach/coach-runtime-entry";
import {
  CoachChatProvider,
  CoachMessageProvider,
  useCoachMessage,
} from "@/app/[locale]/(main)/ai-coach/coach-chat-provider";
import { CoachMessageList } from "@/app/[locale]/(main)/ai-coach/coach-run-timeline";
import {
  CoachPanelProvider,
  resetCoachPanelStoreForTests,
  useCoachPanel,
} from "./CoachPanelProvider";
import {
  CoachSidePanel,
  CoachSidePanelToggleButton,
} from "./CoachSidePanel";
import { ClientErrorView } from "@/components/ClientAppErrorView";
import SettingsBootstrap, {
  resetSettingsBootstrapSyncForTests,
} from "@/components/bootstrap/SettingsBootstrap";

const mockNav = vi.hoisted(() => ({
  pathname: "/",
  push: vi.fn(),
}));
const mockAuth = vi.hoisted(() => ({
  userId: "athlete-1",
}));
const mockRuntimeBehavior = vi.hoisted(() => ({
  shouldThrow: false,
  sendMessage: vi.fn<(message: CoachUiMessage) => Promise<void>>(),
  loadedMessages: [] as CoachUiMessage[],
}));
const mockUpdatePreferredLocale = vi.hoisted(() => vi.fn());
const mockLoadSettings = vi.hoisted(() => vi.fn());
const mockMainAppShellSpy = vi.hoisted(() => vi.fn());

vi.mock("next/dynamic", () => ({
  default: () => {
    return function MockDynamicCoachSidePanelRuntime(props: {
      sid: string;
      entry?: CoachRuntimeEntry;
      visible?: boolean;
    }) {
      const panel = useCoachPanel();
      if (!props.visible) return null;
      if (mockRuntimeBehavior.shouldThrow) {
        throw new Error("Simulated side panel runtime crash");
      }
      const chat = {
        messages: mockRuntimeBehavior.loadedMessages,
        status: "ready",
        sendMessage: mockRuntimeBehavior.sendMessage,
      } as unknown as UseChatHelpers<CoachUiMessage>;
      return (
        <div data-testid="mock-side-panel-runtime" data-sid={props.sid}>
          <CoachRuntimeEntryStarter
            entry={props.entry}
            chat={chat}
            ready
            onConsumeEntry={panel.clearEntry}
          />
        </div>
      );
    };
  },
}));

vi.mock("@/i18n/navigation", () => ({
  usePathname: () => mockNav.pathname,
  useRouter: () => ({ push: mockNav.push }),
}));

vi.mock("@/public-demo/use-viewer-session", () => ({
  useViewerSession: () => ({
    data: { user: { id: mockAuth.userId } },
    isPending: false,
  }),
}));

vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: false, loading: false }),
}));

vi.mock("@/api/settings", () => ({
  updatePreferredLocale: (...args: unknown[]) =>
    mockUpdatePreferredLocale(...args),
}));

vi.mock("@/lib/store", () => ({
  getCalendarPreferenceRevision: () => 0,
  useStore: (selector?: (state: { loadSettings: typeof mockLoadSettings }) => unknown) => {
    const state = { loadSettings: mockLoadSettings };
    return typeof selector === "function" ? selector(state) : state;
  },
}));

vi.mock("@/components/layout/MainAppShell", () => ({
  MainAppShell: (props: {
    disableCoachSidePanel?: boolean;
    children: React.ReactNode;
  }) => {
    mockMainAppShellSpy(props);
    return (
      <div
        data-testid="mock-main-app-shell"
        data-disable-coach={String(Boolean(props.disableCoachSidePanel))}
      >
        {props.children}
      </div>
    );
  },
}));

vi.mock("@/components/app-error-state", () => ({
  AppErrorState: ({ kind }: { kind: string }) => (
    <div data-testid="mock-app-error-state">{kind}</div>
  ),
}));

vi.mock("@/app/[locale]/(main)/ai-coach/coach-message-renderer", () => ({
  COACH_MESSAGE_COMPONENTS: {
    UserMessage: () => <div data-testid="rendered-user-message" />,
    AssistantMessage: () => <div data-testid="rendered-assistant-message" />,
  },
}));

beforeEach(() => {
  mockNav.pathname = "/";
  mockNav.push.mockReset();
  mockAuth.userId = "athlete-1";
  mockRuntimeBehavior.shouldThrow = false;
  mockRuntimeBehavior.loadedMessages = [];
  mockRuntimeBehavior.sendMessage.mockReset();
  mockRuntimeBehavior.sendMessage.mockResolvedValue(undefined);
  mockUpdatePreferredLocale.mockReset();
  mockUpdatePreferredLocale.mockResolvedValue({});
  mockLoadSettings.mockReset();
  mockLoadSettings.mockResolvedValue(undefined);
  mockMainAppShellSpy.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetCoachPanelStoreForTests();
  resetSettingsBootstrapSyncForTests();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

function TodaySuggestionHarness() {
  const panel = useCoachPanel();
  return (
    <div>
      <main data-testid="home-main">Home Content</main>
      <button
        type="button"
        onClick={() =>
          panel.openWithPrompt({
            prompt: "请基于今天的教练建议，和我一起判断接下来怎么做。",
            intent: "today-suggestion",
            sessionId: "fact-guidance-session-126",
            todaySuggestionId: "suggestion-126",
            openReason: "today_suggestion",
          })
        }
      >
        Today Suggestion Ask AI
      </button>
      <CoachSidePanelToggleButton />
      <CoachSidePanel />
    </div>
  );
}

describe("Item 126 coach side panel resilience", () => {
  it("dispatches today-suggestion once, then reopening via top-right global button triggers zero auto-sends", async () => {
    render(
      <NextIntlClientProvider locale="zh" messages={messages}>
        <CoachPanelProvider>
          <TodaySuggestionHarness />
        </CoachPanelProvider>
      </NextIntlClientProvider>,
    );

    // Turn 1: click "Ask Trainingload AI" inside Today's Suggestion card.
    fireEvent.click(
      screen.getByRole("button", { name: "Today Suggestion Ask AI" }),
    );
    await waitFor(() => {
      expect(mockRuntimeBehavior.sendMessage).toHaveBeenCalledTimes(1);
    });

    // Simulate backend persisting the completed turn with a DB UUID message id.
    mockRuntimeBehavior.loadedMessages = [
      {
        id: "db-uuid-user-1",
        role: "user",
        parts: [
          {
            type: "text",
            text: "请基于今天的教练建议，和我一起判断接下来怎么做。",
          },
        ],
      },
      {
        id: "db-uuid-assistant-1",
        role: "assistant",
        parts: [{ type: "text", text: "今天建议以轻松跑为主。" }],
      },
    ];

    // Close the side panel.
    fireEvent.click(screen.getByRole("button", { name: "关闭" }));
    expect(
      screen.queryByTestId("mock-side-panel-runtime"),
    ).not.toBeInTheDocument();

    // Reopen via the top-right global "问 Trainingload AI" button.
    fireEvent.click(screen.getByRole("button", { name: "问 Trainingload AI" }));
    await waitFor(() => {
      expect(screen.getByTestId("mock-side-panel-runtime")).toBeInTheDocument();
    });

    // Zero additional auto-sends on global reopen.
    expect(mockRuntimeBehavior.sendMessage).toHaveBeenCalledTimes(1);
  });

  it("does not auto-retry or crash when a side-entry send fails with 429 / SSE error", async () => {
    mockRuntimeBehavior.sendMessage.mockRejectedValue(
      new Error("HTTP 429 Too Many Requests"),
    );

    render(
      <NextIntlClientProvider locale="zh" messages={messages}>
        <CoachPanelProvider>
          <TodaySuggestionHarness />
        </CoachPanelProvider>
      </NextIntlClientProvider>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Today Suggestion Ask AI" }),
    );
    await waitFor(() => {
      expect(mockRuntimeBehavior.sendMessage).toHaveBeenCalledTimes(1);
    });

    // Closing and reopening after an error must not auto-retry the failed entry.
    fireEvent.click(screen.getByRole("button", { name: "关闭" }));
    fireEvent.click(screen.getByRole("button", { name: "问 Trainingload AI" }));
    await waitFor(() => {
      expect(screen.getByTestId("mock-side-panel-runtime")).toBeInTheDocument();
    });

    expect(mockRuntimeBehavior.sendMessage).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("home-main")).toBeInTheDocument();
  });

  it("isolates side panel render crashes inside CoachSidePanelErrorBoundary without crashing the main page", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    mockRuntimeBehavior.shouldThrow = true;

    render(
      <NextIntlClientProvider locale="zh" messages={messages}>
        <CoachPanelProvider>
          <TodaySuggestionHarness />
        </CoachPanelProvider>
      </NextIntlClientProvider>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Today Suggestion Ask AI" }),
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Trainingload AI 暂时出现异常");
    // Main page stays alive and unaffected.
    expect(screen.getByTestId("home-main")).toHaveTextContent("Home Content");

    // Once error clears, clicking Retry recovers without auto-resending the cleared entry.
    mockRuntimeBehavior.shouldThrow = false;
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    await waitFor(() => {
      expect(screen.getByTestId("mock-side-panel-runtime")).toBeInTheDocument();
    });
    expect(mockRuntimeBehavior.sendMessage).not.toHaveBeenCalled();
    expect(consoleErrorSpy).toHaveBeenCalled();
  });

  it("renders ClientErrorView without mounting MainAppShell or CoachSidePanel so 500 recovery mode cannot remount-loop", () => {
    render(
      <ClientErrorView
        error={Object.assign(new Error("boom"), { digest: "d-126" })}
        reset={vi.fn()}
      />,
    );

    expect(screen.queryByTestId("mock-main-app-shell")).not.toBeInTheDocument();
    expect(mockMainAppShellSpy).not.toHaveBeenCalled();
    expect(screen.getByText("d-126")).toBeInTheDocument();
  });

  it("guards useCoachMessage against zombie-child removal and deduplicates duplicate React keys in CoachMessageList", () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    function MessageReader() {
      const text = useCoachMessage((msg) => msg.id);
      return <span data-testid="zombie-reader">{text}</span>;
    }

    function ZombieHarness() {
      const [messagesState, setMessagesState] = useState<CoachUiMessage[]>([
        {
          id: "msg-1",
          role: "user",
          parts: [{ type: "text", text: "Hello" }],
        },
        // Duplicate message id simulating a replayed turn before reconciliation.
        {
          id: "msg-1",
          role: "user",
          parts: [{ type: "text", text: "Hello" }],
        },
      ]);
      const chat = {
        messages: messagesState,
        status: "ready",
        sendMessage: vi.fn(),
        setMessages: vi.fn(),
        stop: vi.fn(),
      } as unknown as UseChatHelpers<CoachUiMessage>;

      return (
        <CoachChatProvider chat={chat} onStopError={vi.fn()}>
          <CoachMessageProvider id="msg-1">
            <MessageReader />
          </CoachMessageProvider>
          <CoachMessageList />
          <button type="button" onClick={() => setMessagesState([])}>
            Clear Messages
          </button>
        </CoachChatProvider>
      );
    }

    render(<ZombieHarness />);
    expect(screen.getByTestId("zombie-reader")).toHaveTextContent("msg-1");
    expect(screen.getAllByTestId("rendered-user-message")).toHaveLength(2);

    // Removing the message from the store must not throw in a still-mounted MessageReader.
    expect(() => {
      fireEvent.click(screen.getByRole("button", { name: "Clear Messages" }));
    }).not.toThrow();

    const duplicateKeyErrors = consoleErrorSpy.mock.calls.filter((call) =>
      String(call[0] ?? "").includes("Encountered two children with the same key"),
    );
    expect(duplicateKeyErrors).toHaveLength(0);
  });

  it("deduplicates SettingsBootstrap PUT /users/preferences/locale across remounts and retries after failure", async () => {
    const { unmount } = render(
      <NextIntlClientProvider locale="zh" messages={messages}>
        <SettingsBootstrap />
      </NextIntlClientProvider>,
    );

    await waitFor(() => {
      expect(mockUpdatePreferredLocale).toHaveBeenCalledTimes(1);
    });
    expect(mockUpdatePreferredLocale).toHaveBeenCalledWith("zh");

    // Remounting for the same user + locale must not fire another PUT.
    unmount();
    render(
      <NextIntlClientProvider locale="zh" messages={messages}>
        <SettingsBootstrap />
      </NextIntlClientProvider>,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockUpdatePreferredLocale).toHaveBeenCalledTimes(1);

    // If a sync call fails, a subsequent mount is allowed to retry cleanly.
    cleanup();
    resetSettingsBootstrapSyncForTests();
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    mockUpdatePreferredLocale
      .mockRejectedValueOnce(new Error("transient 500"))
      .mockResolvedValueOnce({});

    const failedMount = render(
      <NextIntlClientProvider locale="zh" messages={messages}>
        <SettingsBootstrap />
      </NextIntlClientProvider>,
    );
    await waitFor(() => {
      expect(mockUpdatePreferredLocale).toHaveBeenCalledTimes(2);
    });
    failedMount.unmount();

    render(
      <NextIntlClientProvider locale="zh" messages={messages}>
        <SettingsBootstrap />
      </NextIntlClientProvider>,
    );
    await waitFor(() => {
      expect(mockUpdatePreferredLocale).toHaveBeenCalledTimes(3);
    });
    expect(consoleErrorSpy).toHaveBeenCalled();
  });

  it("renders CoachSidePanelToggleButton with brand green styling in both closed and open states (Item 268)", () => {
    render(
      <NextIntlClientProvider locale="zh" messages={messages}>
        <CoachPanelProvider>
          <CoachSidePanelToggleButton />
        </CoachPanelProvider>
      </NextIntlClientProvider>,
    );

    const openBtn = screen.getByRole("button", {
      name: messages.topBar.askCoach,
    });
    expect(openBtn.className).toContain("bg-brand");
    expect(openBtn.className).toContain("text-brand-foreground");
    expect(openBtn.className).not.toContain("bg-primary");

    fireEvent.click(openBtn);

    const closeBtn = screen.getByRole("button", {
      name: messages.topBar.closeCoach,
    });
    expect(closeBtn.className).toContain("bg-brand");
    expect(closeBtn.className).toContain("text-brand-foreground");
    expect(closeBtn.className).not.toContain("bg-primary");
  });

  it("opens a new session and auto-sends when side panel is closed, and sends into the active session when already open (Item 268)", async () => {
    function CalendarDraftAskHarness() {
      const panel = useCoachPanel();
      return (
        <div>
          <span data-testid="panel-sid">{panel.sid}</span>
          <span data-testid="panel-visible">{String(panel.visible)}</span>
          <button
            type="button"
            onClick={() =>
              panel.openWithPrompt({
                prompt: "请评估本次日历草稿调整",
                intent: "plan-followup",
                sessionId: panel.visible ? panel.sid : undefined,
                calendarDraftSaved: {
                  planId: "plan-1",
                  draftId: "draft-1",
                  revision: 2,
                  title: "半马备赛计划",
                  changes: 1,
                },
              })
            }
          >
            Draft Ask AI
          </button>
          <CoachSidePanel />
        </div>
      );
    }

    render(
      <NextIntlClientProvider locale="zh" messages={messages}>
        <CoachPanelProvider>
          <CalendarDraftAskHarness />
        </CoachPanelProvider>
      </NextIntlClientProvider>,
    );

    const initialSid = screen.getByTestId("panel-sid").textContent;
    expect(screen.getByTestId("panel-visible")).toHaveTextContent("false");

    // 1. Side panel closed -> opens panel, starts a NEW session, and auto-sends immediately.
    fireEvent.click(screen.getByRole("button", { name: "Draft Ask AI" }));
    await waitFor(() => {
      expect(mockRuntimeBehavior.sendMessage).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByTestId("panel-visible")).toHaveTextContent("true");
    const firstOpenedSid = screen.getByTestId("panel-sid").textContent;
    expect(firstOpenedSid).not.toBe(initialSid);
    expect(mockRuntimeBehavior.sendMessage.mock.calls[0]?.[0]?.parts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "text",
          text: "请评估本次日历草稿调整",
        }),
        expect.objectContaining({
          type: "data-coach-user-tool-result",
          data: expect.objectContaining({
            toolUseId: "client:calendar_draft_saved",
          }),
        }),
      ]),
    );

    // 2. Side panel already open -> reuses the CURRENTLY OPEN session and auto-sends directly into it.
    fireEvent.click(screen.getByRole("button", { name: "Draft Ask AI" }));
    await waitFor(() => {
      expect(mockRuntimeBehavior.sendMessage).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByTestId("panel-sid").textContent).toBe(firstOpenedSid);
  });

  it("renders CoachSidePanel and toggle button from message catalogs in ja and zh-hant (Standards:S13)", async () => {
    const { unmount } = render(
      <NextIntlClientProvider locale="ja" messages={jaMessages}>
        <CoachPanelProvider>
          <CoachSidePanelToggleButton />
          <CoachSidePanel />
        </CoachPanelProvider>
      </NextIntlClientProvider>,
    );

    const jaOpenBtn = screen.getByRole("button", {
      name: jaMessages.topBar.askCoach,
    });
    fireEvent.click(jaOpenBtn);

    expect(
      await screen.findByRole("button", {
        name: jaMessages.AiCoachPage.sidePanel.newChat,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: jaMessages.AiCoachPage.sidePanel.openFullPage,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: jaMessages.AiCoachPage.sidePanel.close,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("separator", {
        name: jaMessages.AiCoachPage.sidePanel.resizeLabel,
      }),
    ).toBeInTheDocument();

    unmount();
    resetCoachPanelStoreForTests();
    window.localStorage.clear();
    window.sessionStorage.clear();

    render(
      <NextIntlClientProvider locale="zh-hant" messages={zhHantMessages}>
        <CoachPanelProvider>
          <CoachSidePanelToggleButton />
          <CoachSidePanel />
        </CoachPanelProvider>
      </NextIntlClientProvider>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: zhHantMessages.topBar.askCoach }),
    );
    expect(
      await screen.findByRole("button", {
        name: zhHantMessages.AiCoachPage.sidePanel.newChat,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: zhHantMessages.AiCoachPage.sidePanel.openFullPage,
      }),
    ).toBeInTheDocument();
  });

  it("displays pending change count badge on CoachSidePanelToggleButton when closed and hides it when opened", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    client.setQueryData(
      ["calendar-working-drafts"],
      [
        {
          id: "draft-1",
          planId: "plan-1",
          title: "Primary Plan",
          stage: "READY",
          revision: 2,
          changeCount: 3,
          updatedAt: "2026-12-12T00:00:00.000Z",
        },
      ],
    );
    client.setQueryData(
      ["coach-pending-entity-proposals"],
      [{ id: "prop-1" }],
    );

    render(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="zh" messages={messages}>
          <CoachPanelProvider>
            <CoachSidePanelToggleButton />
          </CoachPanelProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    const badge = await screen.findByTestId("coach-pending-badge");
    expect(badge).toHaveTextContent("4");

    fireEvent.click(
      screen.getByRole("button", { name: messages.topBar.askCoach }),
    );
    expect(screen.queryByTestId("coach-pending-badge")).toBeNull();
  });
});
