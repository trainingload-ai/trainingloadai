import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { NotificationItem } from "@/api/notifications";
import { NotificationListRow } from "./NotificationListRow";

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: () => (key: string) => key,
}));

const unreadImportItem: NotificationItem = {
  id: "n-1",
  kind: "IMPORT_BATCH_COMPLETED",
  title: "Import completed",
  createdAt: "2026-12-12T07:25:00Z",
  readAt: null,
  data: { successCount: 62, failedCount: 0, skippedCount: 0, totalCount: 62 },
};

const readImportItem: NotificationItem = {
  ...unreadImportItem,
  id: "n-2",
  readAt: "2026-12-12T08:00:00Z",
};

describe("NotificationListRow", () => {
  it("renders flat page rows without card-in-card borders or shadows and invokes onClick", () => {
    const onClick = vi.fn();
    render(
      <NotificationListRow
        item={unreadImportItem}
        variant="page"
        unreadLabel="未读"
        onClick={onClick}
      />,
    );

    const button = screen.getByRole("button");
    expect(button).toHaveClass("px-4", "py-4", "focus-visible:ring-inset");
    expect(button).not.toHaveClass("rounded-card", "shadow-card");
    expect(screen.getAllByText("未读").length).toBeGreaterThan(0);
    expect(screen.getByText("summary.available")).toBeInTheDocument();
    expect(screen.getByText("62")).toBeInTheDocument();

    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("renders compact popover rows and hides unread markers for read items", () => {
    const onClick = vi.fn();
    render(
      <NotificationListRow
        item={readImportItem}
        variant="popover"
        unreadLabel="未读"
        onClick={onClick}
      />,
    );

    const button = screen.getByRole("button");
    expect(button).toHaveClass("rounded-control", "px-3", "py-3");
    expect(screen.queryByText("未读")).not.toBeInTheDocument();
  });
});
