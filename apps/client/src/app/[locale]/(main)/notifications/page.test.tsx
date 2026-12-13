import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationItem,
} from "@/api/notifications";
import NotificationsPage from "./page";

const viewportState = vi.hoisted<{ isMobile: boolean | undefined }>(() => ({
  isMobile: false,
}));

vi.mock("@/hooks/use-mobile", () => ({
  useMobileViewport: () => viewportState.isMobile,
}));

vi.mock("@/hooks/useSetPageTitle", () => ({
  useSetPageTitle: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: (namespace?: string) => (key: string) =>
    namespace ? `${namespace}:${key}` : key,
}));

vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: false }),
}));

vi.mock("@/api/notifications", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/notifications")>();
  return {
    ...actual,
    listNotifications: vi.fn(),
    markNotificationRead: vi.fn().mockResolvedValue({ updated: 1 }),
    markAllNotificationsRead: vi.fn().mockResolvedValue({ updated: 2 }),
  };
});

vi.mock("@/components/notifications/NotificationDetailModal", () => ({
  NotificationDetailModal: ({
    item,
    open,
  }: {
    item: NotificationItem | null;
    open: boolean;
  }) =>
    open && item ? (
      <div role="dialog" aria-label="notification-detail">
        {item.title}
      </div>
    ) : null,
}));

vi.mock("@/components/mobile-app/components/MobileMeNotificationsPanel", () => ({
  MobileNotificationsPanel: () => (
    <div data-testid="mobile-notifications-panel" />
  ),
}));

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationsPage />
    </QueryClientProvider>,
  );
}

const sampleImportItem: NotificationItem = {
  id: "n-1",
  kind: "IMPORT_BATCH_COMPLETED",
  title: "62 activities ready",
  createdAt: "2026-12-12T07:25:00Z",
  readAt: null,
  data: { successCount: 62, failedCount: 0, skippedCount: 0, totalCount: 62 },
};

describe("NotificationsPage", () => {
  beforeEach(() => {
    viewportState.isMobile = false;
    vi.mocked(listNotifications).mockReset();
    vi.mocked(markNotificationRead).mockReset();
    vi.mocked(markNotificationRead).mockResolvedValue({ updated: 1 });
    vi.mocked(markAllNotificationsRead).mockReset();
    vi.mocked(markAllNotificationsRead).mockResolvedValue({ updated: 1 });
  });

  it("renders a compact borderless list without a fixed-height outer gray shell or nested cards", async () => {
    vi.mocked(listNotifications).mockResolvedValue({
      items: [sampleImportItem],
      total: 1,
      unreadCount: 1,
      offset: 0,
      limit: 30,
    });

    const { container } = renderPage();

    const tablist = await screen.findByRole("tablist", {
      name: "notifications:title",
    });
    expect(tablist).toHaveClass("w-fit", "h-8");
    expect(tablist).not.toHaveClass("w-full", "max-w-md");

    const list = await screen.findByRole("list", {
      name: "notifications:title",
    });
    expect(list).toHaveClass("divide-y", "divide-divider");
    expect(list.parentElement).toHaveClass(
      "rounded-card",
      "bg-card",
      "shadow-card",
      "overflow-hidden",
    );
    expect(list.parentElement).not.toHaveAttribute("style");
    expect(container.querySelector(".bg-surface")).toBeNull();

    const rowButton = screen.getByRole("button", {
      name: /notifications:kinds\.IMPORT_BATCH_COMPLETED\.title/,
    });
    expect(rowButton).not.toHaveClass("rounded-card", "shadow-card");

    const markAllButton = screen.getByRole("button", {
      name: "notifications:markAllRead",
    });
    expect(markAllButton).toBeEnabled();
    fireEvent.click(markAllButton);
    await waitFor(() => {
      expect(markAllNotificationsRead).toHaveBeenCalledTimes(1);
    });
  });

  it("marks unread item as read and opens detail modal on click", async () => {
    vi.mocked(listNotifications).mockResolvedValue({
      items: [sampleImportItem],
      total: 1,
      unreadCount: 1,
      offset: 0,
      limit: 30,
    });

    renderPage();

    const rowButton = await screen.findByRole("button", {
      name: /notifications:kinds\.IMPORT_BATCH_COMPLETED\.title/,
    });
    fireEvent.click(rowButton);

    await waitFor(() => {
      expect(markNotificationRead).toHaveBeenCalledWith("n-1");
    });
    expect(
      await screen.findByRole("dialog", { name: "notification-detail" }),
    ).toBeInTheDocument();
  });

  it("switches to the All tab, disables mark-all-read when unreadCount is 0, and supports loading more", async () => {
    vi.mocked(listNotifications).mockImplementation(async (params) => {
      if (params?.unread) {
        return {
          items: [],
          total: 0,
          unreadCount: 0,
          offset: 0,
          limit: 30,
        };
      }
      if ((params?.offset ?? 0) === 0) {
        return {
          items: [{ ...sampleImportItem, id: "n-read-1", readAt: "2026-12-12T08:00:00Z" }],
          total: 2,
          unreadCount: 0,
          offset: 0,
          limit: 30,
        };
      }
      return {
        items: [
          {
            id: "n-read-2",
            kind: "GENERAL",
            title: "Second page notification",
            createdAt: "2026-12-11T07:00:00Z",
            readAt: "2026-12-11T08:00:00Z",
          },
        ],
        total: 2,
        unreadCount: 0,
        offset: 1,
        limit: 30,
      };
    });

    renderPage();

    expect(await screen.findByText("notifications:empty")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "notifications:markAllRead" }),
    ).toBeDisabled();

    const allTab = screen.getByRole("tab", { name: "notifications:tabs.all" });
    fireEvent.mouseDown(allTab);
    fireEvent.click(allTab);

    const loadMoreBtn = await screen.findByRole("button", {
      name: "notifications:loadingMore",
    });
    fireEvent.click(loadMoreBtn);

    expect(
      await screen.findByText("Second page notification"),
    ).toBeInTheDocument();
  });

  it("delegates to MobileNotificationsPanel on mobile viewports", () => {
    viewportState.isMobile = true;
    renderPage();
    expect(screen.getByTestId("mobile-notifications-panel")).toBeInTheDocument();
  });
});
