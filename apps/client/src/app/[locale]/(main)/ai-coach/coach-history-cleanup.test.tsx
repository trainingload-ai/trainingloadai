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
import type { CoachSessionListItem } from "@/api/ai-coach";
import zhMessages from "../../../../../../../packages/messages/client-core/zh.json";
import { CoachSidebarHistoryList } from "./coach-history-panel";
import { CoachHistoryFullPage } from "./coach-history-full-page";
import { CoachReviewSessionsListPage } from "./coach-review-sessions-list-page";

const mocks = vi.hoisted(() => ({
  fetchCoachSessionsPage: vi.fn(),
  routerPush: vi.fn(),
  consentGranted: true,
  consentLoading: false,
}));

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({
    count,
    estimateSize,
  }: {
    count: number;
    estimateSize: (index: number) => number;
  }) => {
    const items = Array.from({ length: count }, (_, index) => ({
      index,
      key: index,
      start: index * estimateSize(index),
      size: estimateSize(index),
    }));
    return {
      getVirtualItems: () => items,
      getTotalSize: () =>
        items.reduce((sum, item) => sum + item.size, 0),
    };
  },
}));

vi.mock("@deployment/managed-ui", () => ({
  useGuestAccessText: () => (key: string) => key,
}));

vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: false, loading: false }),
}));

vi.mock("@/public-demo/use-viewer-session", () => ({
  useViewerSession: () => ({
    data: { user: { id: "user-1", name: "QA Runner" } },
    isPending: false,
  }),
}));

vi.mock("@/api/ai-data-consent", () => ({
  useAiDataConsent: () => ({
    data: { granted: mocks.consentGranted },
    isLoading: mocks.consentLoading,
  }),
}));

vi.mock("@/components/ai-consent/AiDataConsentPrompt", () => ({
  AiDataConsentPrompt: () => <div data-testid="ai-consent-prompt">consent</div>,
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

const sampleSessions: CoachSessionListItem[] = [
  {
    id: "chat-1",
    title: "半马配速策略",
    updatedAt: "2026-12-14T08:00:00.000Z",
    pinnedAt: null,
    reviewScope: null,
    lastMessagePreview: "半马怎么配速？",
    lastReplyPreview: "建议前半程稳住阈值以下配速",
  },
  {
    id: "review-week-1",
    title: "第 50 周训练回顾",
    updatedAt: "2026-12-12T08:00:00.000Z",
    pinnedAt: null,
    reviewScope: "weekly",
    lastMessagePreview: "本周总结",
    lastReplyPreview: "本周跑量 62 km，节奏稳定",
  },
  {
    id: "review-month-1",
    title: "11 月训练汇总",
    updatedAt: "2026-12-01T08:00:00.000Z",
    pinnedAt: null,
    reviewScope: "monthly",
    lastMessagePreview: "上月总结",
    lastReplyPreview: "上月有氧基础稳步提升",
  },
  {
    id: "background:deadbeef12345678",
    title: "Background: TODAY_SUGGESTION",
    updatedAt: "2026-12-14T09:00:00.000Z",
    pinnedAt: null,
    reviewScope: null,
    lastMessagePreview: "internal",
    lastReplyPreview: "internal",
  },
];

beforeEach(() => {
  mocks.fetchCoachSessionsPage.mockReset();
  mocks.routerPush.mockReset();
  mocks.consentGranted = true;
  mocks.consentLoading = false;
  mocks.fetchCoachSessionsPage.mockResolvedValue({
    items: sampleSessions,
    nextOffset: null,
  });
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
});

describe("Item 262: Coach history removes review filter UI and review type badges", () => {
  it("keeps only the search icon beside the Coach sidebar heading (no sliders filter button) and hides background sessions", async () => {
    renderWithProviders(
      <CoachSidebarHistoryList
        activeSid="chat-1"
        heading={<span>教练</span>}
        onSelectSession={vi.fn()}
        onSessionDeleted={vi.fn()}
        onViewAll={vi.fn()}
        onNewChat={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("半马配速策略")).toBeInTheDocument();
    });

    const headingRow = screen.getByText("教练").parentElement?.parentElement;
    expect(headingRow).not.toBeNull();

    const headerButtons = Array.from(
      headingRow!.querySelectorAll("button"),
    );
    expect(headerButtons).toHaveLength(1);
    expect(headerButtons[0]).toHaveAccessibleName(
      zhMessages.sidebar.searchChats,
    );
    expect(
      headingRow!.querySelector("button[aria-pressed]"),
    ).not.toBeInTheDocument();

    expect(
      screen.getByRole("button", { name: zhMessages.AiCoachPage.actions.newChat }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Background: TODAY_SUGGESTION"),
    ).not.toBeInTheDocument();
  });

  it("renders CoachHistoryFullPage without review filter tabs or weekly/monthly badges while preserving search and background filtering", async () => {
    const { container } = renderWithProviders(
      <CoachHistoryFullPage embedded hideHeader containerSurface="sidebar" />,
    );

    await waitFor(() => {
      expect(screen.getByText("半马配速策略")).toBeInTheDocument();
      expect(screen.getByText("第 50 周训练回顾")).toBeInTheDocument();
      expect(screen.getByText("11 月训练汇总")).toBeInTheDocument();
    });

    // No filter bar group or All/Weekly/Monthly segmented pills
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: /^(全部|周报|月报|周复盘|月复盘|每周复盘|每月复盘)$/,
      }),
    ).not.toBeInTheDocument();

    // No review-type badges on history rows even when reviewScope is weekly/monthly
    expect(container.querySelector('[data-slot="badge"]')).toBeNull();
    expect(screen.queryByText("周报")).not.toBeInTheDocument();
    expect(screen.queryByText("月报")).not.toBeInTheDocument();

    // Background sessions remain hidden
    expect(
      screen.queryByText("Background: TODAY_SUGGESTION"),
    ).not.toBeInTheDocument();

    // Search remains functional and requests kind="all" with no reviewScope
    const searchBox = screen.getByRole("searchbox", {
      name: zhMessages.sidebar.searchChats,
    });
    fireEvent.change(searchBox, { target: { value: "配速" } });

    await waitFor(() => {
      expect(mocks.fetchCoachSessionsPage).toHaveBeenLastCalledWith(
        0,
        25,
        "all",
        undefined,
        expect.objectContaining({ query: "配速" }),
      );
    });
  });

  it("handles legacy /ai-coach/list gracefully as the unified history list regardless of query parameters", async () => {
    window.history.replaceState({}, "", "/zh/ai-coach/list?kind=weekly&type=week");

    renderWithProviders(<CoachReviewSessionsListPage />);

    await waitFor(() => {
      expect(screen.getByText("半马配速策略")).toBeInTheDocument();
      expect(screen.getByText("第 50 周训练回顾")).toBeInTheDocument();
    });

    expect(mocks.fetchCoachSessionsPage).toHaveBeenCalledWith(
      0,
      25,
      "all",
      undefined,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(screen.queryByText(/链接无效/)).not.toBeInTheDocument();
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Background: TODAY_SUGGESTION"),
    ).not.toBeInTheDocument();
  });

  it("still enforces AI data consent prompt on /ai-coach/list when consent is not granted", () => {
    mocks.consentGranted = false;

    renderWithProviders(<CoachReviewSessionsListPage />);

    expect(screen.getByTestId("ai-consent-prompt")).toBeInTheDocument();
    expect(mocks.fetchCoachSessionsPage).not.toHaveBeenCalled();
  });
});
