import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { listNotifications, type NotificationItem } from "@/api/notifications";

import { NotificationDrawer } from "./NotificationDrawer";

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

vi.mock("@/lib/auth", () => ({
  authClient: {
    useSession: () => ({ data: { user: { id: "user-1" } }, isPending: false }),
  },
}));

vi.mock("@/api/notifications", () => ({
  listNotifications: vi.fn().mockResolvedValue({
    items: [],
    total: 0,
    unreadCount: 0,
  }),
  markNotificationRead: vi.fn(),
}));

vi.mock("@/components/notifications/NotificationListRow", () => ({
  NotificationListRow: ({ item, onClick }: { item: NotificationItem; onClick: () => void }) =>
    <button type="button" onClick={onClick}>{item.title}</button>,
  NotificationUnreadDot: () => null,
}));

describe("NotificationDrawer", () => {
  it("keeps the header fixed and gives the notification list its own scroll viewport", async () => {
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

    const dialog = await screen.findByRole("dialog", { name: "notifications:title" });
    expect(dialog).toHaveClass(
      "flex",
      "h-[min(80dvh,50rem)]",
      "flex-col",
      "overflow-hidden",
    );

    const scrollViewport = screen.getByRole("tabpanel", { name: "notifications:tabs.unread" });
    expect(scrollViewport).toHaveClass(
      "min-h-0",
      "flex-1",
      "overflow-y-auto",
      "overscroll-contain",
    );
  });

  it("closes the details and notification list when opening the review conversation", async () => {
    vi.mocked(listNotifications).mockResolvedValue({
      items: [{ id: "review-1", kind: "REVIEW_DIGEST", title: "Daily review", createdAt: "2026-11-28T00:00:00Z", digestId: "digest-1" }],
      total: 1, unreadCount: 1, limit: 50, offset: 0,
    });
    const queryClient = new QueryClient();
    render(<QueryClientProvider client={queryClient}><NotificationDrawer /></QueryClientProvider>);

    fireEvent.click(screen.getByRole("button", { name: "notifications:title" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Daily review" }, { timeout: 5_000 }),
    );
    await screen.findByRole(
      "button",
      { name: "notifications:openReview" },
      { timeout: 5_000 },
    );
    fireEvent.click(screen.getAllByRole("button", { name: "SharedUI:close" }).at(-1)!);
    expect(
      await screen.findByRole("dialog", { name: "notifications:title" }, { timeout: 5_000 }),
    ).toBeVisible();
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(
      await screen.findByRole("button", { name: "Daily review" }, { timeout: 5_000 }),
    );
    fireEvent.click(
      await screen.findByRole(
        "button",
        { name: "notifications:openReview" },
        { timeout: 5_000 },
      ),
    );

    expect(push).toHaveBeenCalledWith("/zh/ai-coach?sid=review-digest-digest-1");
    await waitFor(
      () =>
        expect(screen.queryByRole("dialog", { hidden: true })).not.toBeInTheDocument(),
      { timeout: 5_000 },
    );
  }, 15_000);
});
