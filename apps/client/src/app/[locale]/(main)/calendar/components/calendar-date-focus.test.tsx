import React from "react";
import dayjs from "dayjs";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { coachWorkspaceBridge } from "@/components/coach-panel/coach-workspace-bridge";
import { buildCalendarDateHref } from "@/lib/calendar-navigation";
import { useCalendarScrollPosition } from "./use-calendar-scroll-position";
import {
  consumeCalendarDateCenter,
  peekCalendarDateCenter,
  requestCalendarDateCenter,
  useCalendarWeekScroll,
} from "./use-calendar-week-scroll";
import { startOfCalendarWeek } from "./utils";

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

type WeekSpec = {
  start: string;
  end: string;
  height: number;
};

type ControlledResizeObserver = {
  callback: ResizeObserverCallback;
  observed: Set<Element>;
  trigger: () => void;
};

function installControlledResizeObserver() {
  const instances: ControlledResizeObserver[] = [];
  const Original = globalThis.ResizeObserver;

  globalThis.ResizeObserver = class MockResizeObserver {
    private readonly record: ControlledResizeObserver;

    constructor(callback: ResizeObserverCallback) {
      this.record = {
        callback,
        observed: new Set(),
        trigger: () => callback([], this as unknown as ResizeObserver),
      };
      instances.push(this.record);
    }

    observe(target: Element) {
      this.record.observed.add(target);
    }

    unobserve(target: Element) {
      this.record.observed.delete(target);
    }

    disconnect() {
      this.record.observed.clear();
    }
  } as unknown as typeof ResizeObserver;

  return {
    instances,
    triggerAll: () => {
      for (const instance of [...instances]) {
        if (instance.observed.size > 0) {
          instance.trigger();
        }
      }
    },
    restore: () => {
      globalThis.ResizeObserver = Original;
    },
  };
}

function MultiWeekScrollHarness({
  initialDate,
  weeks,
  weekStartsOn = 1,
  viewportHeight = 700,
  onScrollToSpy,
  onSyncWeekSpy,
  onVisibleMonthSpy,
}: {
  initialDate: string;
  weeks: WeekSpec[];
  weekStartsOn?: 0 | 1;
  viewportHeight?: number;
  onScrollToSpy: ReturnType<typeof vi.fn>;
  onSyncWeekSpy?: ReturnType<typeof vi.fn>;
  onVisibleMonthSpy?: ReturnType<typeof vi.fn>;
}) {
  const todayRef = React.useRef(dayjs(initialDate));
  const { displayedMonth, scroll, resetScrollAnchor } =
    useCalendarScrollPosition(
      () => todayRef.current.startOf("month"),
      todayRef.current,
    );

  const anchor = scroll.scrollAnchor
    ? startOfCalendarWeek(scroll.scrollAnchor, weekStartsOn).format("YYYY-MM-DD")
    : weeks[0]?.start;

  const syncWeek = React.useCallback(
    (week: string, month: string) => {
      onSyncWeekSpy?.(week, month);
      scroll.onScrollWeek(week, month);
    },
    [onSyncWeekSpy, scroll],
  );

  const handleVisibleMonth = React.useCallback(
    (month: string) => {
      onVisibleMonthSpy?.(month);
      scroll.onVisibleMonth(month);
    },
    [onVisibleMonthSpy, scroll],
  );

  const weeksRef = React.useRef(weeks);
  weeksRef.current = weeks;
  const viewportElRef = React.useRef<HTMLDivElement | null>(null);

  const applyGeometry = React.useCallback(
    (el: HTMLDivElement) => {
      let currentScrollTop = el.scrollTop || 0;
      if (!Object.getOwnPropertyDescriptor(el, "_mockScrollInitialized")) {
        Object.defineProperty(el, "_mockScrollInitialized", { value: true });
        Object.defineProperty(el, "scrollTop", {
          configurable: true,
          get: () => currentScrollTop,
          set: (next: number) => {
            currentScrollTop = next;
          },
        });
        el.scrollTo = ((options?: ScrollToOptions | number, y?: number) => {
          const top =
            typeof options === "number" ? (y ?? 0) : (options?.top ?? 0);
          const behavior =
            typeof options === "object" ? options?.behavior : undefined;
          onScrollToSpy({ top, behavior });
          currentScrollTop = top;
        }) as typeof el.scrollTo;
      }

      let offset = 0;
      for (const spec of weeksRef.current) {
        const row = el.querySelector<HTMLElement>(
          `[data-calendar-week="${spec.start}"]`,
        );
        if (row) {
          Object.defineProperty(row, "offsetTop", {
            configurable: true,
            value: offset,
          });
          Object.defineProperty(row, "offsetHeight", {
            configurable: true,
            value: spec.height,
          });
        }
        offset += spec.height;
      }

      Object.defineProperty(el, "clientHeight", {
        configurable: true,
        value: viewportHeight,
      });
      Object.defineProperty(el, "scrollHeight", {
        configurable: true,
        value: offset,
      });
    },
    [onScrollToSpy, viewportHeight],
  );

  // Declared before useCalendarWeekScroll so mock DOM geometry reflects committed DOM
  // before the scroll hook reads offsetTop/scrollHeight (just like a real browser).
  React.useLayoutEffect(() => {
    if (viewportElRef.current) {
      applyGeometry(viewportElRef.current);
    }
  });

  const { viewport, browseWithKeyboard } = useCalendarWeekScroll(
    anchor,
    displayedMonth.format("YYYY-MM"),
    vi.fn(),
    syncWeek,
    handleVisibleMonth,
    false,
    scroll.scrollRequest,
  );

  const setViewportRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      viewportElRef.current = node;
      viewport.current = node;
      if (node) {
        applyGeometry(node);
      }
    },
    [applyGeometry, viewport],
  );

  return (
    <div>
      <span data-testid="displayed-month">
        {displayedMonth.format("YYYY-MM")}
      </span>
      <button
        type="button"
        onClick={() => resetScrollAnchor(dayjs(initialDate))}
      >
        Today
      </button>
      <div
        ref={setViewportRef}
        data-testid="calendar-viewport"
        tabIndex={0}
        onKeyDown={browseWithKeyboard}
      >
        <div className="grid gap-1">
          {weeks.map((week) => (
            <div
              key={week.start}
              data-calendar-week={week.start}
              data-calendar-week-end={week.end}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function buildDecemberWeeks(overrides: Record<string, number> = {}): WeekSpec[] {
  const starts = [
    ["2026-11-09", "2026-11-15"],
    ["2026-11-16", "2026-11-22"],
    ["2026-11-23", "2026-11-29"],
    ["2026-11-30", "2026-12-06"],
    ["2026-12-07", "2026-12-13"],
    ["2026-12-14", "2026-12-20"],
    ["2026-12-21", "2026-12-27"],
    ["2026-12-28", "2027-01-03"],
    ["2027-01-04", "2027-01-10"],
  ];
  return starts.map(([start, end]) => ({
    start,
    end,
    height: overrides[start] ?? 176,
  }));
}

describe("calendar default today anchoring and async height stability", () => {
  it("anchors directly to today's week on initial load without ?date= even when the first week of the month is 900px tall", () => {
    const observer = installControlledResizeObserver();
    try {
      const scrollToSpy = vi.fn();
      const weeks = buildDecemberWeeks({ "2026-11-30": 900 });
      render(
        <MultiWeekScrollHarness
          initialDate="2026-12-11"
          weeks={weeks}
          onScrollToSpy={scrollToSpy}
        />,
      );

      // 3 buffer weeks (176 * 3 = 528) + tall first week of December (900) = 1428
      const viewportEl = screen.getByTestId("calendar-viewport");
      expect(viewportEl.scrollTop).toBe(1428);
      expect(scrollToSpy).toHaveBeenCalledWith({
        top: 1428,
        behavior: "instant",
      });
      expect(screen.getByTestId("displayed-month")).toHaveTextContent(
        "2026-12",
      );
    } finally {
      observer.restore();
    }
  });

  it("realigns instantly to today's week when upper buffered weeks expand from 176px to 650px without flipping displayedMonth or rebasing", () => {
    const observer = installControlledResizeObserver();
    const originalRaf = globalThis.requestAnimationFrame;
    const originalCancelRaf = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    }) as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = vi.fn();

    try {
      const scrollToSpy = vi.fn();
      const syncWeekSpy = vi.fn();
      const visibleMonthSpy = vi.fn();
      const initialWeeks = buildDecemberWeeks();

      const { rerender } = render(
        <MultiWeekScrollHarness
          initialDate="2026-12-11"
          weeks={initialWeeks}
          onScrollToSpy={scrollToSpy}
          onSyncWeekSpy={syncWeekSpy}
          onVisibleMonthSpy={visibleMonthSpy}
        />,
      );

      const viewportEl = screen.getByTestId("calendar-viewport");
      // 4 weeks before 2026-12-07 at 176px each = 704px
      expect(viewportEl.scrollTop).toBe(704);
      expect(screen.getByTestId("displayed-month")).toHaveTextContent(
        "2026-12",
      );

      scrollToSpy.mockClear();

      // Simulate async activity/workout data expanding 11/16 and 11/23 buffer rows to 650px each
      const expandedWeeks = buildDecemberWeeks({
        "2026-11-16": 650,
        "2026-11-23": 650,
      });
      rerender(
        <MultiWeekScrollHarness
          initialDate="2026-12-11"
          weeks={expandedWeeks}
          onScrollToSpy={scrollToSpy}
          onSyncWeekSpy={syncWeekSpy}
          onVisibleMonthSpy={visibleMonthSpy}
        />,
      );

      // Even if ResizeObserver and browser scroll events fire while heights grow,
      // the viewport must remain locked on 2026-12-07 (176 + 650 + 650 + 176 = 1652).
      act(() => {
        observer.triggerAll();
        fireEvent.scroll(viewportEl);
        vi.advanceTimersByTime(250);
      });

      expect(viewportEl.scrollTop).toBe(1652);
      expect(scrollToSpy).toHaveBeenCalledWith({
        top: 1652,
        behavior: "instant",
      });
      expect(screen.getByTestId("displayed-month")).toHaveTextContent(
        "2026-12",
      );
      expect(visibleMonthSpy).not.toHaveBeenCalledWith("2026-11");
      expect(syncWeekSpy).not.toHaveBeenCalled();
    } finally {
      globalThis.requestAnimationFrame = originalRaf;
      globalThis.cancelAnimationFrame = originalCancelRaf;
      observer.restore();
    }
  });

  it.each(["wheel", "touchstart", "pointerdown", "keydown"] as const)(
    "stops auto-anchoring after user %s interaction so async row growth never fights the user",
    (interaction) => {
      const observer = installControlledResizeObserver();
      try {
        const scrollToSpy = vi.fn();
        const initialWeeks = buildDecemberWeeks({
          "2026-11-16": 180,
          "2026-11-23": 180,
        });

        const { rerender } = render(
          <MultiWeekScrollHarness
            initialDate="2026-12-11"
            weeks={initialWeeks}
            onScrollToSpy={scrollToSpy}
          />,
        );

        const viewportEl = screen.getByTestId("calendar-viewport");
        expect(viewportEl.scrollTop).toBe(712);

        // User takes over scrolling via wheel, touch, pointer, or keyboard
        if (interaction === "wheel") {
          fireEvent.wheel(viewportEl, { deltaY: -120 });
        } else if (interaction === "touchstart") {
          fireEvent.touchStart(viewportEl);
        } else if (interaction === "pointerdown") {
          fireEvent.pointerDown(viewportEl);
        } else {
          fireEvent.keyDown(viewportEl, { key: "Home" });
        }

        viewportEl.scrollTop = 120;
        scrollToSpy.mockClear();

        // Upper rows grow from 180px to 600px after the user has scrolled away
        const expandedWeeks = buildDecemberWeeks({
          "2026-11-16": 600,
          "2026-11-23": 600,
        });
        rerender(
          <MultiWeekScrollHarness
            initialDate="2026-12-11"
            weeks={expandedWeeks}
            onScrollToSpy={scrollToSpy}
          />,
        );

        act(() => {
          observer.triggerAll();
        });

        expect(scrollToSpy).not.toHaveBeenCalled();
        expect(viewportEl.scrollTop).toBe(120);
      } finally {
        observer.restore();
      }
    },
  );

  it("scrolls back to today's week and re-arms anchor locking when clicking Today", () => {
    const observer = installControlledResizeObserver();
    try {
      const scrollToSpy = vi.fn();
      const initialWeeks = buildDecemberWeeks();

      const { rerender } = render(
        <MultiWeekScrollHarness
          initialDate="2026-12-11"
          weeks={initialWeeks}
          onScrollToSpy={scrollToSpy}
        />,
      );

      const viewportEl = screen.getByTestId("calendar-viewport");
      expect(viewportEl.scrollTop).toBe(704);

      // User manually scrolls away within the same month
      fireEvent.wheel(viewportEl, { deltaY: -240 });
      viewportEl.scrollTop = 100;
      scrollToSpy.mockClear();

      // Clicking Today must force scrolling back to 2026-12-07 even though anchor is the same week
      fireEvent.click(screen.getByRole("button", { name: "Today" }));
      expect(viewportEl.scrollTop).toBe(704);
      expect(scrollToSpy).toHaveBeenCalledWith(
        expect.objectContaining({ top: 704 }),
      );

      // Anchor locking is re-armed: subsequent async growth keeps today's week aligned
      scrollToSpy.mockClear();
      const expandedWeeks = buildDecemberWeeks({ "2026-11-23": 600 });
      rerender(
        <MultiWeekScrollHarness
          initialDate="2026-12-11"
          weeks={expandedWeeks}
          onScrollToSpy={scrollToSpy}
        />,
      );
      act(() => {
        observer.triggerAll();
      });

      // 176 + 176 + 600 + 176 = 1128
      expect(viewportEl.scrollTop).toBe(1128);
      expect(scrollToSpy).toHaveBeenCalledWith({
        top: 1128,
        behavior: "instant",
      });
    } finally {
      observer.restore();
    }
  });

  it("observes the scroll content wrapper and week rows and realigns purely via ResizeObserver without React rerender", () => {
    const observer = installControlledResizeObserver();
    try {
      const scrollToSpy = vi.fn();
      const syncWeekSpy = vi.fn();
      const visibleMonthSpy = vi.fn();
      const initialWeeks = buildDecemberWeeks();

      render(
        <MultiWeekScrollHarness
          initialDate="2026-12-11"
          weeks={initialWeeks}
          onScrollToSpy={scrollToSpy}
          onSyncWeekSpy={syncWeekSpy}
          onVisibleMonthSpy={visibleMonthSpy}
        />,
      );

      const viewportEl = screen.getByTestId("calendar-viewport");
      const gridWrapper = viewportEl.firstElementChild!;
      const nov16Row = viewportEl.querySelector<HTMLElement>(
        '[data-calendar-week="2026-11-16"]',
      )!;
      const nov23Row = viewportEl.querySelector<HTMLElement>(
        '[data-calendar-week="2026-11-23"]',
      )!;
      const dec07Row = viewportEl.querySelector<HTMLElement>(
        '[data-calendar-week="2026-12-07"]',
      )!;

      // Verify ResizeObserver observes viewport, content grid, and individual week rows
      const mainObserver = observer.instances.find((inst) =>
        inst.observed.has(gridWrapper),
      );
      expect(mainObserver).toBeDefined();
      expect(mainObserver?.observed.has(viewportEl)).toBe(true);
      expect(mainObserver?.observed.has(nov16Row)).toBe(true);
      expect(mainObserver?.observed.has(nov23Row)).toBe(true);
      expect(mainObserver?.observed.has(dec07Row)).toBe(true);

      expect(viewportEl.scrollTop).toBe(704);
      scrollToSpy.mockClear();

      // Mutate DOM row geometry directly (simulating pure layout/CSS/image growth without React rerender)
      const expandedHeights: Record<string, number> = {
        "2026-11-16": 650,
        "2026-11-23": 650,
      };
      let offset = 0;
      for (const spec of initialWeeks) {
        const height = expandedHeights[spec.start] ?? spec.height;
        const row = viewportEl.querySelector<HTMLElement>(
          `[data-calendar-week="${spec.start}"]`,
        )!;
        Object.defineProperty(row, "offsetTop", {
          configurable: true,
          value: offset,
        });
        Object.defineProperty(row, "offsetHeight", {
          configurable: true,
          value: height,
        });
        offset += height;
      }
      Object.defineProperty(viewportEl, "scrollHeight", {
        configurable: true,
        value: offset,
      });

      act(() => {
        mainObserver!.trigger();
      });

      expect(viewportEl.scrollTop).toBe(1652);
      expect(scrollToSpy).toHaveBeenCalledWith({
        top: 1652,
        behavior: "instant",
      });
      expect(screen.getByTestId("displayed-month")).toHaveTextContent(
        "2026-12",
      );
      expect(visibleMonthSpy).not.toHaveBeenCalledWith("2026-11");
      expect(syncWeekSpy).not.toHaveBeenCalled();
    } finally {
      observer.restore();
    }
  });

  it("keeps anchorLocked armed under React.StrictMode across 3 async row-growth waves and browser scroll events, then yields immediately on wheel/touchstart/pointerdown", () => {
    for (const userInput of ["wheel", "touchstart", "pointerdown"] as const) {
      cleanup();
      const observer = installControlledResizeObserver();
      try {
        const scrollToSpy = vi.fn();
        const syncWeekSpy = vi.fn();
        const visibleMonthSpy = vi.fn();

        const build11BufferWeeks = (
          overrides: Record<string, number> = {},
        ): WeekSpec[] => {
          const starts = [
            ["2026-09-21", "2026-09-27"],
            ["2026-09-28", "2026-10-04"],
            ["2026-10-05", "2026-10-11"],
            ["2026-10-12", "2026-10-18"],
            ["2026-10-19", "2026-10-25"],
            ["2026-10-26", "2026-11-01"],
            ["2026-11-02", "2026-11-08"],
            ["2026-11-09", "2026-11-15"],
            ["2026-11-16", "2026-11-22"],
            ["2026-11-23", "2026-11-29"],
            ["2026-11-30", "2026-12-06"],
            ["2026-12-07", "2026-12-13"],
            ["2026-12-14", "2026-12-20"],
            ["2026-12-21", "2026-12-27"],
            ["2026-12-28", "2027-01-03"],
          ];
          return starts.map(([start, end]) => ({
            start,
            end,
            height: overrides[start] ?? 176,
          }));
        };

        const { rerender } = render(
          <React.StrictMode>
            <MultiWeekScrollHarness
              initialDate="2026-12-11"
              weeks={build11BufferWeeks()}
              onScrollToSpy={scrollToSpy}
              onSyncWeekSpy={syncWeekSpy}
              onVisibleMonthSpy={visibleMonthSpy}
            />
          </React.StrictMode>,
        );

        const viewportEl = screen.getByTestId("calendar-viewport");
        // Initial mount under StrictMode: 11 weeks * 176px = 1936px
        expect(viewportEl.scrollTop).toBe(1936);
        expect(screen.getByTestId("displayed-month")).toHaveTextContent(
          "2026-12",
        );

        // Wave 1 (activities): Nov weeks expand from 176px -> 420px
        const wave1 = build11BufferWeeks({
          "2026-11-02": 420,
          "2026-11-09": 420,
          "2026-11-16": 420,
          "2026-11-23": 420,
        });
        rerender(
          <React.StrictMode>
            <MultiWeekScrollHarness
              initialDate="2026-12-11"
              weeks={wave1}
              onScrollToSpy={scrollToSpy}
              onSyncWeekSpy={syncWeekSpy}
              onVisibleMonthSpy={visibleMonthSpy}
            />
          </React.StrictMode>,
        );
        act(() => {
          // Simulate browser scroll event while rows expand (no human input!)
          fireEvent.scroll(viewportEl);
          observer.triggerAll();
        });
        // 7 * 176 + 4 * 420 = 1232 + 1680 = 2912
        expect(viewportEl.scrollTop).toBe(2912);
        expect(screen.getByTestId("displayed-month")).toHaveTextContent(
          "2026-12",
        );

        // Wave 2 (scheduled workouts): Nov & Dec W1 expand to 580px
        const wave2 = build11BufferWeeks({
          "2026-11-02": 580,
          "2026-11-09": 580,
          "2026-11-16": 580,
          "2026-11-23": 580,
          "2026-11-30": 580,
        });
        rerender(
          <React.StrictMode>
            <MultiWeekScrollHarness
              initialDate="2026-12-11"
              weeks={wave2}
              onScrollToSpy={scrollToSpy}
              onSyncWeekSpy={syncWeekSpy}
              onVisibleMonthSpy={visibleMonthSpy}
            />
          </React.StrictMode>,
        );
        act(() => {
          // Even if browser scroll restoration tries to drift scrollTop back to 1936 without user input,
          // the synchronous lock in onScroll snaps it straight back to today's week.
          viewportEl.scrollTop = 1936;
          fireEvent.scroll(viewportEl);
          observer.triggerAll();
          vi.advanceTimersByTime(300);
        });
        // 6 * 176 + 5 * 580 = 1056 + 2900 = 3956
        expect(viewportEl.scrollTop).toBe(3956);
        expect(screen.getByTestId("displayed-month")).toHaveTextContent(
          "2026-12",
        );

        // Wave 3 (day markers): additional +32px banner in Nov weeks
        const wave3 = build11BufferWeeks({
          "2026-11-02": 612,
          "2026-11-09": 580,
          "2026-11-16": 612,
          "2026-11-23": 580,
          "2026-11-30": 580,
        });
        rerender(
          <React.StrictMode>
            <MultiWeekScrollHarness
              initialDate="2026-12-11"
              weeks={wave3}
              onScrollToSpy={scrollToSpy}
              onSyncWeekSpy={syncWeekSpy}
              onVisibleMonthSpy={visibleMonthSpy}
            />
          </React.StrictMode>,
        );
        act(() => {
          observer.triggerAll();
          fireEvent.scroll(viewportEl);
        });
        expect(viewportEl.scrollTop).toBe(4020);
        expect(screen.getByTestId("displayed-month")).toHaveTextContent(
          "2026-12",
        );
        expect(visibleMonthSpy).not.toHaveBeenCalledWith("2026-11");
        expect(visibleMonthSpy).not.toHaveBeenCalledWith("2026-10");
        expect(syncWeekSpy).not.toHaveBeenCalled();

        // Real human input immediately releases the lock with 0ms delay
        if (userInput === "wheel") {
          fireEvent.wheel(viewportEl, { deltaY: -180 });
        } else if (userInput === "touchstart") {
          fireEvent.touchStart(viewportEl);
        } else {
          fireEvent.pointerDown(viewportEl);
        }
        viewportEl.scrollTop = 1500;
        scrollToSpy.mockClear();

        // Wave 4 height growth after user took control must NOT fight the user
        const wave4 = build11BufferWeeks({
          "2026-11-02": 700,
          "2026-11-09": 700,
          "2026-11-16": 700,
          "2026-11-23": 700,
          "2026-11-30": 700,
        });
        rerender(
          <React.StrictMode>
            <MultiWeekScrollHarness
              initialDate="2026-12-11"
              weeks={wave4}
              onScrollToSpy={scrollToSpy}
              onSyncWeekSpy={syncWeekSpy}
              onVisibleMonthSpy={visibleMonthSpy}
            />
          </React.StrictMode>,
        );
        act(() => {
          observer.triggerAll();
        });

        expect(scrollToSpy).not.toHaveBeenCalled();
        expect(viewportEl.scrollTop).toBe(1500);
      } finally {
        observer.restore();
      }
    }
  });

  it("preserves deep-link centering under React.StrictMode across async upper-row expansion", () => {
    const observer = installControlledResizeObserver();
    try {
      const scrollToSpy = vi.fn();
      requestCalendarDateCenter("2026-12-11");

      const { rerender } = render(
        <React.StrictMode>
          <MultiWeekScrollHarness
            initialDate="2026-12-11"
            weeks={buildDecemberWeeks()}
            viewportHeight={700}
            onScrollToSpy={scrollToSpy}
          />
        </React.StrictMode>,
      );

      const viewportEl = screen.getByTestId("calendar-viewport");
      // 4 * 176 = 704; centered: 704 - (700 - 176) / 2 = 704 - 262 = 442
      expect(viewportEl.scrollTop).toBe(442);

      const expandedWeeks = buildDecemberWeeks({
        "2026-11-16": 500,
        "2026-11-23": 500,
      });
      rerender(
        <React.StrictMode>
          <MultiWeekScrollHarness
            initialDate="2026-12-11"
            weeks={expandedWeeks}
            viewportHeight={700}
            onScrollToSpy={scrollToSpy}
          />
        </React.StrictMode>,
      );
      act(() => {
        observer.triggerAll();
      });

      // 176 + 500 + 500 + 176 = 1352; centered: 1352 - 262 = 1090
      expect(viewportEl.scrollTop).toBe(1090);
    } finally {
      observer.restore();
    }
  });

  it("keeps anchorLocked armed when weekStartsOn preference loads asynchronously before user scrolls", () => {
    const observer = installControlledResizeObserver();
    try {
      const scrollToSpy = vi.fn();
      const sundayWeeks = (overrides: Record<string, number> = {}): WeekSpec[] =>
        [
          ["2026-11-15", "2026-11-21"],
          ["2026-11-22", "2026-11-28"],
          ["2026-11-29", "2026-12-05"],
          ["2026-12-06", "2026-12-12"],
          ["2026-12-13", "2026-12-19"],
          ["2026-12-20", "2026-12-26"],
          ["2026-12-27", "2027-01-02"],
          ["2027-01-03", "2027-01-09"],
          ["2027-01-10", "2027-01-16"],
        ].map(([start, end]) => ({
          start,
          end,
          height: overrides[start] ?? 176,
        }));

      const { rerender } = render(
        <React.StrictMode>
          <MultiWeekScrollHarness
            initialDate="2026-12-11"
            weeks={buildDecemberWeeks()}
            weekStartsOn={1}
            onScrollToSpy={scrollToSpy}
          />
        </React.StrictMode>,
      );

      const viewportEl = screen.getByTestId("calendar-viewport");
      expect(viewportEl.scrollTop).toBe(704);

      // User preference arrives asynchronously switching week start Monday -> Sunday
      rerender(
        <React.StrictMode>
          <MultiWeekScrollHarness
            initialDate="2026-12-11"
            weeks={sundayWeeks()}
            weekStartsOn={0}
            onScrollToSpy={scrollToSpy}
          />
        </React.StrictMode>,
      );
      // 3 * 176 = 528 (2026-12-06 week)
      expect(viewportEl.scrollTop).toBe(528);

      // Subsequent async row expansion must STILL stay anchored on 2026-12-06
      rerender(
        <React.StrictMode>
          <MultiWeekScrollHarness
            initialDate="2026-12-11"
            weeks={sundayWeeks({ "2026-11-22": 600, "2026-11-29": 600 })}
            weekStartsOn={0}
            onScrollToSpy={scrollToSpy}
          />
        </React.StrictMode>,
      );
      act(() => {
        observer.triggerAll();
        fireEvent.scroll(viewportEl);
      });
      // 176 + 600 + 600 = 1376
      expect(viewportEl.scrollTop).toBe(1376);
      expect(screen.getByTestId("displayed-month")).toHaveTextContent(
        "2026-12",
      );
    } finally {
      observer.restore();
    }
  });
});
