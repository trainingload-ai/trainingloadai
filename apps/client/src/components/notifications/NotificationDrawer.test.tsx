import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  listNotifications,
  markAllNotificationsRead,
  NOTIFICATION_SUMMARY_REFETCH_INTERVAL_MS,
  NOTIFICATION_SUMMARY_STALE_TIME_MS,
  type NotificationItem,
} from "@/api/notifications";

import { NotificationDrawer } from "./NotificationDrawer";

const mobileState = vi.hoisted(() => ({ isMobile: false }));

vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: () => mobileState.isMobile,
}));

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: (namespace: string) => (key: string) =>
    `${namespace}:${key}`,
}));

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push }),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    href,
    children,
    onClick,
    ...props
  }: React.ComponentProps<"a"> & { href: string }) => (
    <a
      href={href}
      onClick={(event) => {
        event.preventDefault();
        onClick?.(event);
      }}
      {...props}
    >
      {children}
    </a>
  ),
}));

vi.mock("@/lib/auth", () => ({
  authClient: {
    useSession: () => ({ data: { user: { id: "user-1" } }, isPending: false }),
  },
}));

vi.mock("@/api/notifications", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/notifications")>();
  return {
    ...actual,
    listNotifications: vi.fn().mockResolvedValue({
      items: [],
      total: 0,
      unreadCount: 0,
      offset: 0,
      limit: 50,
    }),
    markNotificationRead: vi.fn().mockResolvedValue({ updated: 1 }),
    markAllNotificationsRead: vi.fn().mockResolvedValue({ updated: 2 }),
  };
});

vi.mock("@/components/notifications/NotificationListRow", () => ({
  NotificationListRow: ({
    item,
    onClick,
  }: {
    item: NotificationItem;
    onClick: () => void;
  }) => (
    <button type="button" onClick={onClick}>
      {item.title}
    </button>
  ),
  NotificationUnreadDot: ({ show }: { show: boolean }) =>
    show ? <span data-testid="unread-dot" /> : null,
}));

describe("NotificationDrawer", () => {
  beforeEach(() => {
    mobileState.isMobile = false;
    push.mockReset();
    vi.mocked(listNotifications).mockReset();
    vi.mocked(listNotifications).mockResolvedValue({
      items: [],
      total: 0,
      unreadCount: 0,
      offset: 0,
      limit: 50,
    });
    vi.mocked(markAllNotificationsRead).mockReset();
    vi.mocked(markAllNotificationsRead).mockResolvedValue({ updated: 2 });
  });

  it("renders a lightweight anchored popover on desktop with internal scrolling and Escape dismissal", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <NotificationDrawer placement="sidebar" />
      </QueryClientProvider>,
    );

    const trigger = screen.getByRole("button", { name: "notifications:title" });
    fireEvent.click(trigger);

    const popover = await screen.findByRole("dialog", {
      name: "notifications:title",
    });
    expect(popover).toHaveAttribute("data-slot", "popover-content");
    expect(popover).toHaveClass(
      "bg-popover",
      "shadow-overlay",
      "flex",
      "flex-col",
      "overflow-hidden",
    );
    expect(document.querySelector('[data-slot="dialog-overlay"]')).toBeNull();

    const scrollViewport = screen.getByRole("tabpanel", {
      name: "notifications:tabs.unread",
    });
    expect(scrollViewport).toHaveClass(
      "min-h-0",
      "flex-1",
      "overflow-y-auto",
      "overscroll-contain",
    );

    // Without unread items, mark-all-read is disabled.
    const markAllBtn = screen.getByRole("button", {
      name: "notifications:markAllRead",
    });
    expect(markAllBtn).toBeDisabled();

    // Footer includes link to /notifications.
    const viewAllLink = screen.getByRole("link", {
      name: "notifications:viewAll",
    });
    expect(viewAllLink).toHaveAttribute("href", "/notifications");

    // Pressing Escape dismisses the popover cleanly.
    fireEvent.keyDown(popover, { key: "Escape" });
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "notifications:title" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("throttles unread badge summary polling to 3 minutes with 60s staleTime and window focus refetch", async () => {
    expect(NOTIFICATION_SUMMARY_REFETCH_INTERVAL_MS).toBe(180_000);
    expect(NOTIFICATION_SUMMARY_STALE_TIME_MS).toBe(60_000);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <NotificationDrawer />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      const summaryQuery = queryClient
        .getQueryCache()
        .find({ queryKey: ["notifications", "summary"] });
      expect(summaryQuery).toBeDefined();
      const observerOptions = summaryQuery?.observers[0]?.options as
        | {
            refetchInterval?: number | false;
            refetchOnWindowFocus?: boolean;
            staleTime?: number;
          }
        | undefined;
      expect(observerOptions?.refetchInterval).toBe(180_000);
      expect(observerOptions?.staleTime).toBe(60_000);
      expect(observerOptions?.refetchOnWindowFocus).toBe(true);
    });
  });

  it("marks all notifications read and closes the popover when navigating to /notifications", async () => {
    let unread = 2;
    vi.mocked(listNotifications).mockImplementation(async () => ({
      items:
        unread > 0
          ? [
              {
                id: "n-1",
                kind: "IMPORT_BATCH_COMPLETED",
                title: "Import done",
                createdAt: "2026-12-01T00:00:00Z",
              },
            ]
          : [],
      total: unread,
      unreadCount: unread,
      offset: 0,
      limit: 50,
    }));
    vi.mocked(markAllNotificationsRead).mockImplementation(async () => {
      unread = 0;
      return { updated: 2 };
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <NotificationDrawer placement="header" />
      </QueryClientProvider>,
    );

    await screen.findByTestId("unread-dot");

    fireEvent.click(
      screen.getByRole("button", { name: "notifications:title" }),
    );

    const markAllBtn = await screen.findByRole("button", {
      name: "notifications:markAllRead",
    });
    expect(markAllBtn).toBeEnabled();

    fireEvent.click(markAllBtn);

    await waitFor(() => {
      expect(markAllNotificationsRead).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(screen.queryByTestId("unread-dot")).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "notifications:markAllRead" }),
      ).toBeDisabled();
    });

    const viewAllLink = screen.getByRole("link", {
      name: "notifications:viewAll",
    });
    fireEvent.click(viewAllLink);
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "notifications:title" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("uses a sheet dialog on mobile viewports", async () => {
    mobileState.isMobile = true;
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <NotificationDrawer />
      </QueryClientProvider>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "notifications:title" }),
    );

    const dialog = await screen.findByRole("dialog", {
      name: "notifications:title",
    });
    expect(dialog).toHaveAttribute("data-slot", "dialog-content");
  });

  it("closes the details and notification list when opening the review conversation", async () => {
    vi.mocked(listNotifications).mockResolvedValue({
      items: [
        {
          id: "review-1",
          kind: "REVIEW_DIGEST",
          title: "Daily review",
          createdAt: "2026-11-28T00:00:00Z",
          digestId: "digest-1",
        },
      ],
      total: 1,
      unreadCount: 1,
      limit: 50,
      offset: 0,
    });
    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <NotificationDrawer />
      </QueryClientProvider>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "notifications:title" }),
    );
    fireEvent.click(
      await screen.findByRole(
        "button",
        { name: "Daily review" },
        { timeout: 5_000 },
      ),
    );
    await screen.findByRole(
      "button",
      { name: "notifications:openReview" },
      { timeout: 5_000 },
    );
    fireEvent.click(
      screen.getAllByRole("button", { name: "SharedUI:close" }).at(-1)!,
    );
    expect(
      await screen.findByRole(
        "dialog",
        { name: "notifications:title" },
        { timeout: 5_000 },
      ),
    ).toBeVisible();
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(
      await screen.findByRole(
        "button",
        { name: "Daily review" },
        { timeout: 5_000 },
      ),
    );
    fireEvent.click(
      await screen.findByRole(
        "button",
        { name: "notifications:openReview" },
        { timeout: 5_000 },
      ),
    );

    expect(push).toHaveBeenCalledWith(
      "/zh/ai-coach?sid=review-digest-digest-1",
    );
    await waitFor(
      () =>
        expect(
          screen.queryByRole("dialog", { hidden: true }),
        ).not.toBeInTheDocument(),
      { timeout: 5_000 },
    );
  }, 15_000);
});
