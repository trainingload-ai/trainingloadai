import { cleanup, render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../../../../packages/messages/client-core/en.json";
import zhHantMessages from "../../../../../../../packages/messages/client-core/zh-hant.json";
import jaMessages from "../../../../../../../packages/messages/client-core/ja.json";
import messages from "../../../../../../../packages/messages/client-core/zh.json";
import { CoachThread } from "./coach-thread";
import { CoachHistoryFullPage } from "./coach-history-full-page";

const threadState = vi.hoisted(() => ({
  isRunning: false,
  isMobile: false,
  fetchCoachActions: vi.fn().mockResolvedValue([
    {
      id: "act-recent-1",
      type: "ACTIVITY_LINK",
      riskTier: "LOW",
      summary: "已关联活动",
      undoUntil: null,
      undoneAt: null,
      createdAt: "2026-12-08T10:00:00Z",
    },
  ]),
  messages: [] as Array<{
    id: string;
    role: "user" | "assistant";
    content: Array<{ type: "text"; text: string }>;
    ui: { id: string; role: "user" | "assistant"; parts: [] };
  }>,
  append: vi.fn(),
  stop: vi.fn(),
}));

vi.mock("./coach-chat-provider", () => ({
  useCoachThread: (select: (state: typeof threadState) => unknown) =>
    select(threadState),
  useCoachActions: () => threadState,
}));
vi.mock("./coach-run-timeline", () => ({
  CoachMessageList: () => <div data-testid="coach-message-list" />,
}));
vi.mock("./coach-calendar-move-recovery-card", () => ({
  CoachCalendarMoveRecoveryCard: () => null,
  isCalendarMoveRecoveryError: () => false,
  useCoachCalendarMovePreview: () => ({ data: undefined }),
}));
vi.mock("@/components/coach-panel/CoachPendingChangesBar", () => ({
  CoachPendingChangesBar: () => null,
}));
vi.mock("@/public-demo/use-viewer-session", () => ({
  useViewerSession: () => ({
    data: { user: { id: "user-1", name: "QA Runner" } },
  }),
}));
vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: false }),
}));
vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: () => threadState.isMobile,
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/api/ai-coach", () => ({
  AI_COACH_SESSIONS_HISTORY_QUERY_KEY: ["ai-coach-sessions-history"],
  fetchCoachSessionsPage: vi
    .fn()
    .mockResolvedValue({ items: [], nextOffset: null }),
  deleteCoachSession: vi.fn(),
  patchCoachSession: vi.fn(),
  invalidateCoachSessionLists: vi.fn(),
  fetchCoachActions: (...args: unknown[]) => threadState.fetchCoachActions(...args),
}));

function renderWithProviders(
  node: React.ReactNode,
  opts?: { locale?: string; localeMessages?: Record<string, unknown> },
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider
        locale={opts?.locale ?? "zh"}
        messages={opts?.localeMessages ?? messages}
      >
        {node}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  threadState.messages = [];
  threadState.isRunning = false;
  threadState.isMobile = false;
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
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("CoachThread container surface alignment", () => {
  it("aligns empty side panel starters fade, footer wrapper, and question dock with sidebar surface on desktop while keeping composer card contrast", () => {
    const { container } = renderWithProviders(
      <CoachThread
        sessionId="sid-empty"
        isLoading={false}
        turnError={null}
        thinkingEnabled={false}
        onThinkingEnabledChange={vi.fn()}
        variant="embedded"
        containerSurface="sidebar"
      />,
    );

    const startersFade = container.querySelector("[data-coach-starters-fade]");
    expect(startersFade).not.toBeNull();
    expect(startersFade?.className).toContain("from-background/85");
    expect(startersFade?.className).toContain("via-background/35");
    expect(startersFade?.className).toContain("tablet:from-sidebar/85");
    expect(startersFade?.className).toContain("tablet:via-sidebar/35");
    expect(startersFade?.className).toContain("to-transparent");

    const footer = container.querySelector("[data-coach-thread-footer]");
    expect(footer).not.toBeNull();
    expect(footer?.className).toContain("bg-background");
    expect(footer?.className).toContain("tablet:bg-sidebar");
    expect(footer?.className).not.toContain("before:from-background");
    expect(footer?.className).not.toContain("tablet:before:from-sidebar");

    const questionSurface = container.querySelector(
      "[data-coach-question-surface]",
    );
    expect(questionSurface).not.toBeNull();
    expect(questionSurface?.className).toContain("bg-background");
    expect(questionSurface?.className).toContain("tablet:bg-sidebar");

    const composerSurface = container.querySelector(
      "[data-coach-composer-surface]",
    );
    expect(composerSurface).not.toBeNull();
    expect(composerSurface?.className).toContain("bg-card");
    expect(composerSurface?.className).toContain("dark:bg-input-surface");
  });

  it("aligns non-empty side panel footer and top scroll fade with sidebar surface on desktop", () => {
    threadState.messages = [
      {
        id: "m-1",
        role: "user",
        content: [{ type: "text", text: "回顾上周训练" }],
        ui: { id: "m-1", role: "user", parts: [] },
      },
    ];

    const { container } = renderWithProviders(
      <CoachThread
        sessionId="sid-active"
        isLoading={false}
        turnError={null}
        thinkingEnabled={false}
        onThinkingEnabledChange={vi.fn()}
        variant="embedded"
        containerSurface="sidebar"
      />,
    );

    const footer = container.querySelector("[data-coach-thread-footer]");
    expect(footer).not.toBeNull();
    expect(footer?.className).toContain("bg-background");
    expect(footer?.className).toContain("tablet:bg-sidebar");
    expect(footer?.className).toContain("before:from-background");
    expect(footer?.className).toContain("tablet:before:from-sidebar");
  });

  it("keeps embedded background-hosted dialogs and standalone /ai-coach page aligned to background surface", () => {
    const embeddedBg = renderWithProviders(
      <CoachThread
        sessionId="sid-dialog"
        isLoading={false}
        turnError={null}
        thinkingEnabled={false}
        onThinkingEnabledChange={vi.fn()}
        variant="embedded"
      />,
    );

    const dialogFade = embeddedBg.container.querySelector(
      "[data-coach-starters-fade]",
    );
    expect(dialogFade?.className).toContain("from-background/85");
    expect(dialogFade?.className).not.toContain("tablet:from-sidebar/85");

    const dialogFooter = embeddedBg.container.querySelector(
      "[data-coach-thread-footer]",
    );
    expect(dialogFooter?.className).toContain("bg-background");
    expect(dialogFooter?.className).not.toContain("tablet:bg-sidebar");
    embeddedBg.unmount();

    threadState.messages = [
      {
        id: "m-page",
        role: "user",
        content: [{ type: "text", text: "分析本周体能" }],
        ui: { id: "m-page", role: "user", parts: [] },
      },
    ];
    const pageView = renderWithProviders(
      <CoachThread
        sessionId="sid-page"
        isLoading={false}
        turnError={null}
        thinkingEnabled={false}
        onThinkingEnabledChange={vi.fn()}
        variant="page"
      />,
    );

    const pageFooter = pageView.container.querySelector(
      "[data-coach-thread-footer]",
    );
    expect(pageFooter?.className).toContain("bg-background");
    expect(pageFooter?.className).toContain("before:from-background");
    expect(pageFooter?.className).not.toContain("tablet:bg-sidebar");
    expect(pageFooter?.className).not.toContain("tablet:before:from-sidebar");

    const pageQuestionSurface = pageView.container.querySelector(
      "[data-coach-question-surface]",
    );
    expect(pageQuestionSurface?.className).toContain("bg-background");
    expect(pageQuestionSurface?.className).not.toContain("tablet:bg-sidebar");
  });

  it("keeps a single vertical scroll container inside Conversation so outer role=log never creates a second scrollbar", () => {
    threadState.messages = [
      {
        id: "m-scroll",
        role: "user",
        content: [{ type: "text", text: "回顾训练" }],
        ui: { id: "m-scroll", role: "user", parts: [] },
      },
    ];

    for (const variant of ["embedded", "page"] as const) {
      const view = renderWithProviders(
        <CoachThread
          sessionId={`sid-scroll-${variant}`}
          isLoading={false}
          turnError={null}
          thinkingEnabled={false}
          onThinkingEnabledChange={vi.fn()}
          variant={variant}
          containerSurface={variant === "embedded" ? "sidebar" : "background"}
        />,
      );

      const log = view.container.querySelector('[role="log"]');
      expect(log).not.toBeNull();
      expect(log?.className).toContain("overflow-clip");
      expect(log?.className).not.toContain("overflow-y-auto");

      const innerViewport = log?.firstElementChild as HTMLElement | null;
      expect(innerViewport).not.toBeNull();
      expect(innerViewport?.className).toContain("overflow-y-auto");
      expect(innerViewport?.className).toContain("overflow-x-hidden");
      expect(innerViewport?.className).toContain("overscroll-y-contain");
      expect(innerViewport?.className).toContain("px-3");

      const dock = view.container.querySelector("[data-coach-question-dock]");
      expect(dock).not.toBeNull();
      expect(dock).toHaveAttribute("hidden");
      expect(dock?.className).toContain("hidden");

      view.unmount();
    }
  });

  it("never renders the removed Recent Actions block or fetches /ai-coach/actions on mobile empty or active threads", () => {
    threadState.isMobile = true;

    const emptyView = renderWithProviders(
      <CoachThread
        sessionId="sid-mobile-empty"
        isLoading={false}
        turnError={null}
        thinkingEnabled={false}
        onThinkingEnabledChange={vi.fn()}
        variant="page"
      />,
    );
    expect(emptyView.queryByText(messages.AiCoachPage.recentActions)).toBeNull();
    expect(threadState.fetchCoachActions).not.toHaveBeenCalled();
    emptyView.unmount();

    threadState.messages = [
      {
        id: "m-mobile-1",
        role: "user",
        content: [{ type: "text", text: "回顾本周训练" }],
        ui: { id: "m-mobile-1", role: "user", parts: [] },
      },
    ];

    const activeView = renderWithProviders(
      <CoachThread
        sessionId="sid-mobile-active"
        isLoading={false}
        turnError={null}
        thinkingEnabled={false}
        onThinkingEnabledChange={vi.fn()}
        variant="page"
      />,
    );
    expect(activeView.queryByText(messages.AiCoachPage.recentActions)).toBeNull();
    expect(threadState.fetchCoachActions).not.toHaveBeenCalled();
    activeView.unmount();
  });
});

describe("CoachHistoryFullPage container surface alignment", () => {
  it("uses sidebar surface on desktop when mounted inside the side panel and background surface on full page", () => {
    const sidePanelView = renderWithProviders(
      <CoachHistoryFullPage embedded hideHeader containerSurface="sidebar" />,
    );
    const sideFilters = sidePanelView.container.querySelector(
      "[data-coach-history-filters]",
    );
    const sideScroll = sidePanelView.container.querySelector(
      "[data-coach-history-scroll]",
    );
    expect(sideFilters?.className).toContain("bg-background");
    expect(sideFilters?.className).toContain("tablet:bg-sidebar");
    expect(sideScroll?.className).toContain("bg-background");
    expect(sideScroll?.className).toContain("tablet:bg-sidebar");
    sidePanelView.unmount();

    const fullPageView = renderWithProviders(<CoachHistoryFullPage embedded />);
    const pageFilters = fullPageView.container.querySelector(
      "[data-coach-history-filters]",
    );
    const pageScroll = fullPageView.container.querySelector(
      "[data-coach-history-scroll]",
    );
    expect(pageFilters?.className).toContain("bg-background");
    expect(pageFilters?.className).not.toContain("tablet:bg-sidebar");
    expect(pageScroll?.className).toContain("bg-background");
    expect(pageScroll?.className).not.toContain("tablet:bg-sidebar");
  });
});

describe("I-15 EmbeddedCoachEmptyState multi-locale localization", () => {
  it.each([
    {
      locale: "zh",
      localeMessages: messages,
      expectedGreeting: "你好，QA Runner",
      expectedSubtitle: "来安排你的下一阶段训练？",
      expectedStarter: "上周回顾",
    },
    {
      locale: "zh-hant",
      localeMessages: zhHantMessages,
      expectedGreeting: "你好，QA Runner",
      expectedSubtitle: "準備好安排你的下一階段訓練了嗎？",
      expectedStarter: "上週回顧",
    },
    {
      locale: "en",
      localeMessages: enMessages,
      expectedGreeting: "Hi, QA Runner",
      expectedSubtitle: "Ready to plan your next block of training?",
      expectedStarter: "Weekly review",
    },
    {
      locale: "ja",
      localeMessages: jaMessages,
      expectedGreeting: "こんにちは、QA Runnerさん",
      expectedSubtitle: "次のトレーニング計画を立てましょうか？",
      expectedStarter: "先週の振り返り",
    },
  ])(
    "renders localized greeting, subtitle, and starters for $locale without zh/en hardcoding",
    ({
      locale,
      localeMessages,
      expectedGreeting,
      expectedSubtitle,
      expectedStarter,
    }) => {
      const view = renderWithProviders(
        <CoachThread
          sessionId={`sid-empty-${locale}`}
          isLoading={false}
          turnError={null}
          thinkingEnabled={false}
          onThinkingEnabledChange={vi.fn()}
          variant="embedded"
          containerSurface="sidebar"
        />,
        { locale, localeMessages },
      );
      expect(view.getByText(expectedGreeting)).toBeTruthy();
      expect(view.getByText(expectedSubtitle)).toBeTruthy();
      expect(view.getByText(expectedStarter)).toBeTruthy();
      view.unmount();
    },
  );
});
