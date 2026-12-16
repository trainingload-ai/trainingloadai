import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { V2ActivityListItem } from "@/api/v2-activities";
import { ActivityList, ActivityMasonry } from "./MobileMeActivityFeed";

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: () => (key: string) => (key === "delete" ? "删除" : key),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, ...props }: React.ComponentProps<"a">) => <a {...props}>{children}</a>,
}));

const activity = {
  id: 1,
  hashId: "activity-one",
  title: "晨跑",
  sportType: "RUN",
  startTime: "2026-08-10T06:00:00.000Z",
  duration: 1800,
  distance: 5000,
  load: 32,
} as V2ActivityListItem;

describe("MobileMeActivityFeed activity list", () => {
  it("only reveals the delete action after swiping left", () => {
    const onDeleteRequest = vi.fn();
    render(
      <ActivityList
        items={[activity]}
        date={new Intl.DateTimeFormat("zh")}
        number={new Intl.NumberFormat("zh")}
        loadLabel="负荷"
        onDeleteRequest={onDeleteRequest}
        sportLabel={() => "跑步"}
      />,
    );

    const row = screen.getByRole("link", { name: /晨跑/ });
    const deleteAction = screen.getByText("删除").closest("button");
    expect(deleteAction).not.toBeNull();
    if (!deleteAction) throw new Error("Delete action is missing");
    expect(deleteAction).toHaveAttribute("aria-hidden", "true");
    expect(row).toHaveClass("bg-card", "text-card-foreground", "active:bg-muted");

    const pointerEvent = (type: string, clientX: number, clientY: number) => {
      const event = new MouseEvent(type, {
        bubbles: true,
        clientX,
        clientY,
      });
      Object.defineProperty(event, "pointerId", { value: 1 });
      return event;
    };
    fireEvent(row, pointerEvent("pointerdown", 200, 20));
    fireEvent(row, pointerEvent("pointermove", 120, 22));
    expect(row).not.toHaveClass("transition-transform");
    fireEvent(row, pointerEvent("pointerup", 120, 22));
    expect(fireEvent.click(row)).toBe(false);
    expect(deleteAction).toHaveClass("bg-destructive", "text-destructive-foreground");

    fireEvent(row, pointerEvent("pointerdown", 120, 20));
    fireEvent(row, pointerEvent("pointermove", 140, 22));
    expect(row).toHaveStyle({ transform: "translate3d(-60px, 0, 0)" });
    fireEvent(row, pointerEvent("pointerup", 140, 22));

    expect(deleteAction).toHaveAttribute("aria-hidden", "false");
    fireEvent.click(deleteAction);
    expect(onDeleteRequest).toHaveBeenCalledWith(activity);
  });

  it("closes the previously revealed row when another row opens", () => {
    render(
      <ActivityList
        items={[activity, { ...activity, id: 2, hashId: "second" }]}
        date={new Intl.DateTimeFormat("zh")}
        number={new Intl.NumberFormat("zh")}
        loadLabel="负荷"
        onDeleteRequest={vi.fn()}
        sportLabel={() => "跑步"}
      />,
    );
    for (const row of screen.getAllByRole("link")) {
      for (const type of ["pointerdown", "pointermove", "pointerup"]) {
        fireEvent(
          row,
          new MouseEvent(type, { bubbles: true, clientX: type === "pointerdown" ? 200 : 110 }),
        );
      }
    }
    expect(screen.getAllByRole("button", { name: "删除" })).toHaveLength(1);
    expect(screen.getAllByRole("link")[0]).toHaveStyle({ transform: "translate3d(0px, 0, 0)" });
  });

  it("offers a visible masonry delete button outside the navigation link", () => {
    const onDeleteRequest = vi.fn();
    render(
      <ActivityMasonry
        items={[activity]}
        date={new Intl.DateTimeFormat("zh")}
        onDeleteRequest={onDeleteRequest}
        sportLabel={() => "跑步"}
      />,
    );
    const action = screen.getByRole("button", { name: /删除.*晨跑/ });
    expect(action.closest("a")).toBeNull();
    fireEvent.click(action);
    expect(onDeleteRequest).toHaveBeenCalledWith(activity);
  });

  it("renders activity sync source as icon-only with accessible platform label", () => {
    const { container } = render(
      <ActivityList
        items={[{ ...activity, primaryProvider: "intervals_icu" }]}
        date={new Intl.DateTimeFormat("zh")}
        number={new Intl.NumberFormat("zh")}
        loadLabel="负荷"
        onDeleteRequest={vi.fn()}
        sportLabel={() => "跑步"}
      />,
    );

    expect(screen.queryByText("Intervals.icu")).toBeNull();
    const providerIcon = screen.getByRole("img", { name: "Intervals.icu" });
    expect(providerIcon).toHaveAttribute("title", "Intervals.icu");
    expect(
      container.querySelector('[data-provider-logo="intervals_icu"] img')?.getAttribute("src"),
    ).toBe("/logo/providers/intervals-icu.png");
  });
});
