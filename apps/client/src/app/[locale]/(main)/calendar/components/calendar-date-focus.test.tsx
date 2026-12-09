import React from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { coachWorkspaceBridge } from "@/components/coach-panel/coach-workspace-bridge";
import { buildCalendarDateHref } from "@/lib/calendar-navigation";
import {
  consumeCalendarDateCenter,
  peekCalendarDateCenter,
  requestCalendarDateCenter,
  useCalendarWeekScroll,
} from "./use-calendar-week-scroll";

function ScrollHarness({
  anchor,
  visibleMonth,
  scrollRequest,
  onScrollTo,
}: {
  anchor: string;
  visibleMonth: string;
  scrollRequest: number;
  onScrollTo: (options: ScrollToOptions) => void;
}) {
  const { viewport } = useCalendarWeekScroll(
    anchor,
    visibleMonth,
    vi.fn(),
    vi.fn(),
    vi.fn(),
    false,
    scrollRequest,
  );

  React.useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    Object.defineProperty(el, "clientHeight", {
      configurable: true,
      value: 600,
    });
    Object.defineProperty(el, "scrollHeight", {
      configurable: true,
      value: 2000,
    });
    el.scrollTo = onScrollTo as typeof el.scrollTo;

    const targetRow = el.querySelector<HTMLElement>(
      '[data-calendar-week="2026-12-14"]',
    );
    if (targetRow) {
      Object.defineProperty(targetRow, "offsetTop", {
        configurable: true,
        value: 800,
      });
      Object.defineProperty(targetRow, "offsetHeight", {
        configurable: true,
        value: 160,
      });
    }
  });

  return (
    <div ref={viewport}>
      <div
        data-calendar-week="2026-12-14"
        data-calendar-week-end="2026-12-20"
      />
    </div>
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  requestCalendarDateCenter(null);
  coachWorkspaceBridge.highlightDates([], 0);
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }
  if (typeof window.matchMedia !== "function") {
    window.matchMedia = vi.fn().mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
  }
});

afterEach(() => {
  cleanup();
  requestCalendarDateCenter(null);
  vi.useRealTimers();
});

describe("buildCalendarDateHref", () => {
  it("appends ?date=YYYY-MM-DD for valid civil dates and falls back to /calendar otherwise", () => {
    expect(buildCalendarDateHref("2026-12-16")).toBe(
      "/calendar?date=2026-12-16",
    );
    expect(buildCalendarDateHref("2026-12-16T08:00:00Z")).toBe(
      "/calendar?date=2026-12-16",
    );
    expect(buildCalendarDateHref("")).toBe("/calendar");
    expect(buildCalendarDateHref(null)).toBe("/calendar");
    expect(buildCalendarDateHref("not-a-date")).toBe("/calendar");
  });
});

describe("calendar date centering and temporary highlight", () => {
  it("scrolls the requested date's week row to the vertical center of the viewport", () => {
    const scrollTo = vi.fn();
    requestCalendarDateCenter("2026-12-16");
    expect(peekCalendarDateCenter()).toBe("2026-12-16");

    // Mount with height 0 first so the layout effect wires up ResizeObserver or reruns on scrollRequest bump
    const { rerender } = render(
      <ScrollHarness
        anchor="2026-12-14"
        visibleMonth="2026-12"
        scrollRequest={0}
        onScrollTo={scrollTo}
      />,
    );
    // Trigger alignment after mock layout dimensions are attached
    requestCalendarDateCenter("2026-12-16");
    rerender(
      <ScrollHarness
        anchor="2026-12-14"
        visibleMonth="2026-12"
        scrollRequest={1}
        onScrollTo={scrollTo}
      />,
    );

    // offsetTop (800) - (clientHeight (600) - offsetHeight (160)) / 2 = 800 - 220 = 580
    expect(scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ top: 580 }),
    );
    expect(peekCalendarDateCenter()).toBeNull();
  });

  it("aligns normal month navigation to the top edge when centering is not requested", () => {
    const scrollTo = vi.fn();
    const { rerender } = render(
      <ScrollHarness
        anchor="2026-12-14"
        visibleMonth="2026-12"
        scrollRequest={0}
        onScrollTo={scrollTo}
      />,
    );
    rerender(
      <ScrollHarness
        anchor="2026-12-14"
        visibleMonth="2026-12"
        scrollRequest={1}
        onScrollTo={scrollTo}
      />,
    );

    expect(scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ top: 800 }),
    );
  });

  it("briefly highlights the targeted date and clears it after the timeout", () => {
    coachWorkspaceBridge.highlightDates(["2026-12-16"], 1200);
    expect(coachWorkspaceBridge.getState().highlightedDates).toEqual([
      "2026-12-16",
    ]);

    act(() => {
      vi.advanceTimersByTime(1199);
    });
    expect(coachWorkspaceBridge.getState().highlightedDates).toEqual([
      "2026-12-16",
    ]);

    act(() => {
      vi.advanceTimersByTime(2);
    });
    expect(coachWorkspaceBridge.getState().highlightedDates).toEqual([]);
  });

  it("consumes pending center target only for matching date when specified", () => {
    requestCalendarDateCenter("2026-12-16");
    expect(consumeCalendarDateCenter("2026-12-15")).toBe(false);
    expect(peekCalendarDateCenter()).toBe("2026-12-16");
    expect(consumeCalendarDateCenter("2026-12-16")).toBe(true);
    expect(peekCalendarDateCenter()).toBeNull();
  });
});
