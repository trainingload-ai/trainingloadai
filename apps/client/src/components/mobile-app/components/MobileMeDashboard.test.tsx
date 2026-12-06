import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MobileMeDashboard } from "./MobileMeDashboard";

const setSport = vi.hoisted(() => vi.fn());
vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: () => (key: string) => key,
}));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("./MobilePullToRefresh", () => ({
  MobilePullToRefresh: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("./MobileMeActivityFeed", () => ({
  ActivityList: () => null,
  ActivityMasonry: () => null,
  MobileMeLoadMore: () => null,
  useMobileMeActivityFormatting: () => ({ date: new Intl.DateTimeFormat("zh"), number: new Intl.NumberFormat("zh"), sportLabel: () => "" }),
}));
vi.mock("../hooks/use-mobile-me-activity-controller", async () => {
  const { useState } = await import("react");
  return {
    MobileMeActivityProvider: ({ children }: { children: React.ReactNode }) => children,
    useMobileMeActivityController: () => {
      const [sport, updateSport] = useState("ALL");
      return {
        sport, setSport: (value: string) => { setSport(value); updateSport(value); },
        endDate: "2026-12-05", startDate: "2026-11-08", weeks: 4,
        feedItems: [], overviewItems: [], layout: "masonry", metric: "count",
        setWeeks: vi.fn(), setMetric: vi.fn(), setLayout: vi.fn(),
      };
    },
  };
});

beforeAll(() => vi.stubGlobal("PointerEvent", MouseEvent));
afterAll(() => vi.unstubAllGlobals());

describe("MobileMeDashboard sport menu", () => {
  it("opens the shared web menu from the current sport", async () => {
    render(<MobileMeDashboard />);
    const trigger = screen.getByRole("button", { name: "sportFilter · sports.ALL" });
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(trigger).toHaveAttribute("aria-haspopup", "menu");
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    expect(await screen.findByRole("menu")).toBeVisible();
    expect(screen.getAllByRole("menuitemradio")).toHaveLength(5);
    expect(screen.getByRole("menuitemradio", { name: "sports.ALL" })).toHaveAttribute("aria-checked", "true");
  });

  it("updates the existing filter and dismisses the menu after selection", async () => {
    render(<MobileMeDashboard />);
    fireEvent.keyDown(screen.getByRole("button", { name: "sportFilter · sports.ALL" }), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "sports.RUN" }));
    expect(setSport).toHaveBeenCalledWith("RUN");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(screen.getByRole("button", { name: "sportFilter · sports.RUN" })).toHaveAttribute("aria-expanded", "false");
  });

  it("supports Escape and returns focus to its trigger", async () => {
    render(<MobileMeDashboard />);
    const trigger = screen.getByRole("button", { name: "sportFilter · sports.ALL" });
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    fireEvent.keyDown(await screen.findByRole("menu"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});
