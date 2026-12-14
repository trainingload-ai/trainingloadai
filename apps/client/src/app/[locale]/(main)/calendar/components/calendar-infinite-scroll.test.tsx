import React from "react";
import dayjs from "dayjs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCalendarScrollPosition } from "./use-calendar-scroll-position";
import {
  useCalendarWeekScroll,
  type CalendarScrollWindowActions,
} from "./use-calendar-week-scroll";
import {
  CALENDAR_WINDOW_EXTEND_WEEKS,
  CALENDAR_WINDOW_MAX_WEEKS,
  addWeeksYmd,
  countWindowWeeks,
  createInitialWeekWindow,
  diffWeeksYmd,
  ensureAnchorInWindow,
  extendWeekWindowAfter,
  extendWeekWindowBefore,
  trimWeekWindowAround,
  type CalendarWeekWindow,
} from "./calendar-scroll-window";
import { startOfCalendarWeek } from "./utils";
import { useCalendarSchedule } from "./useCalendarViewModel";
import type { PlanWorkout } from "@/api/plans";

const scheduleMocks = vi.hoisted(() => ({
  getScheduledWorkouts: vi.fn(),
  useActivePlan: vi.fn(() => ({
    workoutsByDate: {},
    range: null,
    active: null,
  })),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => "zh",
}));
vi.mock("@/lib/store", () => ({
  useStore: () => ({ weekStartDay: "MONDAY" }),
}));
vi.mock("@/api/plans", () => ({
  getScheduledWorkouts: scheduleMocks.getScheduledWorkouts,
}));
vi.mock("@/api/usePlans", () => ({
  useActivePlan: scheduleMocks.useActivePlan,
}));

const ROW_HEIGHT = 176;

function buildWindowRows(window: CalendarWeekWindow) {
  const count = countWindowWeeks(window);
  return Array.from({ length: count }, (_, index) => {
    const start = addWeeksYmd(window.start, index);
    const end = dayjs(start).add(6, "day").format("YYYY-MM-DD");
    return { start, end, height: ROW_HEIGHT };
  });
}

function InfiniteScrollHarness({
  initialDate = "2026-12-11",
  viewportHeight = 900,
  supportsScrollEnd = false,
  onScrollToSpy,
  onSyncWeekSpy,
}: {
  initialDate?: string;
  viewportHeight?: number;
  supportsScrollEnd?: boolean;
  onScrollToSpy: ReturnType<typeof vi.fn>;
  onSyncWeekSpy?: ReturnType<typeof vi.fn>;
}) {
  const initialRef = React.useRef(dayjs(initialDate));
  const { displayedMonth, scroll, resetScrollAnchor } =
    useCalendarScrollPosition(
      () => initialRef.current.startOf("month"),
      initialRef.current,
    );

  const initialMonthStart = startOfCalendarWeek(
    initialRef.current.startOf("month"),
    1,
  ).format("YYYY-MM-DD");

  const [windowState, setWindowState] = React.useState<CalendarWeekWindow>(() =>
    createInitialWeekWindow(initialMonthStart, 5),
  );

  const extendAfter = React.useCallback(() => {
    setWindowState((prev) => extendWeekWindowAfter(prev));
  }, []);

  const extendBefore = React.useCallback(() => {
    setWindowState((prev) => extendWeekWindowBefore(prev));
  }, []);

  const trimAround = React.useCallback(
    (visibleStart: string, visibleEnd: string) => {
      setWindowState((prev) =>
        trimWeekWindowAround(prev, visibleStart, visibleEnd),
      );
    },
    [],
  );

  const windowActions = React.useMemo<CalendarScrollWindowActions>(
    () => ({
      extendAfter,
      extendBefore,
      trimAround,
      needsTrim: countWindowWeeks(windowState) > CALENDAR_WINDOW_MAX_WEEKS,
      windowSignature: `${windowState.start}:${windowState.end}`,
    }),
    [extendAfter, extendBefore, trimAround, windowState],
  );

  const rows = React.useMemo(() => buildWindowRows(windowState), [windowState]);
  const rowsRef = React.useRef(rows);
  rowsRef.current = rows;

  const anchor = scroll.scrollAnchor
    ? startOfCalendarWeek(scroll.scrollAnchor, 1).format("YYYY-MM-DD")
    : rows[0]?.start;

  const syncWeek = React.useCallback(
    (week: string, month: string) => {
      onSyncWeekSpy?.(week, month);
      scroll.onScrollWeek(week, month);
    },
    [onSyncWeekSpy, scroll],
  );

  const viewportElRef = React.useRef<HTMLDivElement | null>(null);

  const applyGeometry = React.useCallback(
    (el: HTMLDivElement) => {
      let currentScrollTop = el.scrollTop || 0;
      if (!Object.getOwnPropertyDescriptor(el, "_mockInfiniteInitialized")) {
        Object.defineProperty(el, "_mockInfiniteInitialized", { value: true });
        if (supportsScrollEnd) {
          Object.defineProperty(el, "onscrollend", {
            configurable: true,
            writable: true,
            value: null,
          });
        }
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
      for (const spec of rowsRef.current) {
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
    [onScrollToSpy, supportsScrollEnd, viewportHeight],
  );

  // Declared BEFORE useCalendarWeekScroll so mock DOM geometry updates before
  // the scroll hook's useLayoutEffect reads offsetTop/scrollHeight (just like a real browser).
  React.useLayoutEffect(() => {
    if (viewportElRef.current) applyGeometry(viewportElRef.current);
  });

  const { viewport } = useCalendarWeekScroll(
    anchor,
    displayedMonth.format("YYYY-MM"),
    vi.fn(),
    syncWeek,
    scroll.onVisibleMonth,
    false,
    scroll.scrollRequest,
    windowActions,
  );

  const setViewportRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      viewportElRef.current = node;
      viewport.current = node;
      if (node) applyGeometry(node);
    },
    [applyGeometry, viewport],
  );

  return (
    <div>
      <span data-testid="window-start">{windowState.start}</span>
      <span data-testid="window-end">{windowState.end}</span>
      <span data-testid="window-count">{rows.length}</span>
      <span data-testid="displayed-month">
        {displayedMonth.format("YYYY-MM")}
      </span>
      <button
        type="button"
        onClick={() => resetScrollAnchor(dayjs(initialDate))}
      >
        Today
      </button>
      <div ref={setViewportRef} data-testid="calendar-viewport">
        <div>
          {rows.map((row) => (
            <div
              key={row.start}
              data-calendar-week={row.start}
              data-calendar-week-end={row.end}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

let originalRaf: typeof requestAnimationFrame;
let originalCancelRaf: typeof cancelAnimationFrame;

beforeEach(() => {
  vi.useFakeTimers();
  scheduleMocks.getScheduledWorkouts.mockReset();
  originalRaf = globalThis.requestAnimationFrame;
  originalCancelRaf = globalThis.cancelAnimationFrame;
  let nextRafId = 1;
  const rafTimers = new Map<number, ReturnType<typeof setTimeout>>();
  globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
    const id = nextRafId++;
    const handle = setTimeout(() => {
      rafTimers.delete(id);
      cb(performance.now());
    }, 16);
    rafTimers.set(id, handle);
    return id;
  }) as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame = ((id: number) => {
    const handle = rafTimers.get(id);
    if (handle !== undefined) {
      clearTimeout(handle);
      rafTimers.delete(id);
    }
  }) as typeof cancelAnimationFrame;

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
  globalThis.requestAnimationFrame = originalRaf;
  globalThis.cancelAnimationFrame = originalCancelRaf;
  vi.useRealTimers();
});

describe("calendar-scroll-window pure model", () => {
  it("appends and prepends without trimming the opposite side, and trims only above maxWeeks", () => {
    const initial = createInitialWeekWindow("2026-11-30", 5);
    expect(countWindowWeeks(initial)).toBe(27);

    const after = extendWeekWindowAfter(initial);
    expect(after.start).toBe(initial.start);
    expect(countWindowWeeks(after)).toBe(27 + CALENDAR_WINDOW_EXTEND_WEEKS);

    const before = extendWeekWindowBefore(initial);
    expect(before.end).toBe(initial.end);
    expect(countWindowWeeks(before)).toBe(27 + CALENDAR_WINDOW_EXTEND_WEEKS);

    // Below maxWeeks: no trim.
    expect(trimWeekWindowAround(after, "2027-01-04", "2027-02-01")).toBe(after);

    // Grow beyond maxWeeks, then trim around current visible range.
    let huge = initial;
    for (let i = 0; i < 4; i += 1) {
      huge = extendWeekWindowAfter(huge);
    }
    expect(countWindowWeeks(huge)).toBeGreaterThan(CALENDAR_WINDOW_MAX_WEEKS);

    const trimmed = trimWeekWindowAround(huge, "2027-06-07", "2027-07-05");
    expect(diffWeeksYmd(huge.start, trimmed.start)).toBeGreaterThan(0);
    expect(countWindowWeeks(trimmed)).toBeLessThanOrEqual(
      CALENDAR_WINDOW_MAX_WEEKS,
    );
  });

  it("expands passively when an anchor approaches an edge without shrinking the opposite edge, and resets cleanly on far jumps", () => {
    const initial = createInitialWeekWindow("2026-11-30", 5);
    const extended = extendWeekWindowAfter(initial);

    // Anchor well inside the extended window leaves the exact same window reference untouched.
    expect(ensureAnchorInWindow(extended, "2027-02-01")).toBe(extended);

    // Anchor near the bottom edge expands end without trimming start.
    const nearEndAnchor = addWeeksYmd(extended.end, -2);
    const expanded = ensureAnchorInWindow(extended, nearEndAnchor);
    expect(expanded.start).toBe(extended.start);
    expect(diffWeeksYmd(extended.end, expanded.end)).toBeGreaterThan(0);

    // Far-away anchor (>24 weeks outside) resets cleanly around the target.
    const farJump = ensureAnchorInWindow(extended, "2029-06-04");
    expect(diffWeeksYmd(farJump.start, "2029-06-04")).toBe(10);
    expect(diffWeeksYmd("2029-06-04", farJump.end)).toBe(12);
  });
});

describe("calendar smooth infinite scroll", () => {
  it("pre-extends downward well before hitting the bottom wall on a tall desktop viewport without trimming top rows or mutating scrollTop", () => {
    const scrollToSpy = vi.fn();
    const syncWeekSpy = vi.fn();
    render(
      <InfiniteScrollHarness
        viewportHeight={900}
        onScrollToSpy={scrollToSpy}
        onSyncWeekSpy={syncWeekSpy}
      />,
    );

    const viewport = screen.getByTestId("calendar-viewport");
    const initialStart = screen.getByTestId("window-start").textContent!;
    expect(Number(screen.getByTestId("window-count").textContent)).toBe(27);

    // Release initial anchor lock via wheel gesture, then clear initial alignment spy.
    fireEvent.wheel(viewport, { deltaY: 120 });
    scrollToSpy.mockClear();

    // Scroll down to ~1400px above the physical bottom (still ~8 weeks from the end, nowhere near hitting bottom).
    const maxScrollBefore = viewport.scrollHeight - viewport.clientHeight;
    const targetTop = maxScrollBefore - 1300;
    expect(maxScrollBefore - targetTop).toBeGreaterThan(1000);

    act(() => {
      viewport.scrollTop = targetTop;
      fireEvent.scroll(viewport);
      vi.advanceTimersByTime(16);
    });

    // Window proactively appended 8 weeks at the tail; top edge untouched; scrollTop never rewritten!
    expect(Number(screen.getByTestId("window-count").textContent)).toBe(35);
    expect(screen.getByTestId("window-start").textContent).toBe(initialStart);
    expect(scrollToSpy).not.toHaveBeenCalled();
    expect(viewport.scrollTop).toBe(targetTop);
  });

  it("never trims top rows or calls scrollTo during continuous active downward scrolling even past maxWeeks, then safely reclaims on idle with zero visual jump", () => {
    const scrollToSpy = vi.fn();
    render(
      <InfiniteScrollHarness
        viewportHeight={900}
        onScrollToSpy={scrollToSpy}
      />,
    );

    const viewport = screen.getByTestId("calendar-viewport");
    const initialStart = screen.getByTestId("window-start").textContent!;

    fireEvent.wheel(viewport, { deltaY: 200 });
    scrollToSpy.mockClear();

    // Continuously fling downward across 4 extension cycles (27 -> 35 -> 43 -> 51 weeks > MAX_WEEKS=48).
    for (let step = 0; step < 4; step += 1) {
      const nextTop = Math.max(
        viewport.scrollTop + 900,
        viewport.scrollHeight - viewport.clientHeight - 1000,
      );
      act(() => {
        viewport.scrollTop = nextTop;
        fireEvent.scroll(viewport);
        // Active scrolling ticks every 60ms (never idle long enough to trim).
        vi.advanceTimersByTime(60);
      });
    }

    const activeCount = Number(screen.getByTestId("window-count").textContent);
    expect(activeCount).toBeGreaterThan(CALENDAR_WINDOW_MAX_WEEKS);
    expect(screen.getByTestId("window-start").textContent).toBe(initialStart);
    // CRITICAL: zero scrollTo mutations during active momentum scrolling!
    expect(scrollToSpy).not.toHaveBeenCalled();

    // Capture the exact visible week and pixel offset within that week before resting.
    // Pick an offset well outside SNAP_PROXIMITY_PX (48px) so micro-snap does not alter it.
    const rowsBeforeTrim = Array.from(
      viewport.querySelectorAll<HTMLElement>("[data-calendar-week]"),
    );
    const targetRowBefore = rowsBeforeTrim[Math.floor(rowsBeforeTrim.length * 0.7)];
    const desiredOffsetWithinRow = 80;
    const restingTop = targetRowBefore.offsetTop + desiredOffsetWithinRow;
    const visibleWeekKey = targetRowBefore.dataset.calendarWeek!;

    act(() => {
      viewport.scrollTop = restingTop;
      fireEvent.scroll(viewport);
      vi.advanceTimersByTime(16);
    });
    expect(scrollToSpy).not.toHaveBeenCalled();

    // Now scrolling stops completely -> advance past idle debounce (180ms settle + 160ms trim).
    act(() => {
      vi.advanceTimersByTime(500);
    });

    // Distant top weeks were reclaimed safely.
    const trimmedCount = Number(screen.getByTestId("window-count").textContent);
    expect(trimmedCount).toBeLessThanOrEqual(CALENDAR_WINDOW_MAX_WEEKS);
    expect(screen.getByTestId("window-start").textContent).not.toBe(
      initialStart,
    );

    // Visual position inside the visible week is preserved to the exact pixel (0px jump).
    const targetRowAfter = viewport.querySelector<HTMLElement>(
      `[data-calendar-week="${visibleWeekKey}"]`,
    )!;
    expect(targetRowAfter).not.toBeNull();
    expect(viewport.scrollTop - targetRowAfter.offsetTop).toBe(
      desiredOffsetWithinRow,
    );
    expect(scrollToSpy).toHaveBeenCalledWith({
      top: targetRowAfter.offsetTop + desiredOffsetWithinRow,
      behavior: "instant",
    });
  });

  it("defers idle trimming until native scrollend fires and pointer/touch is released when scrollend is supported", () => {
    const scrollToSpy = vi.fn();
    render(
      <InfiniteScrollHarness
        viewportHeight={900}
        supportsScrollEnd
        onScrollToSpy={scrollToSpy}
      />,
    );

    const viewport = screen.getByTestId("calendar-viewport");
    const initialStart = screen.getByTestId("window-start").textContent!;

    fireEvent.pointerDown(viewport);
    scrollToSpy.mockClear();

    // Grow past MAX_WEEKS while dragging/scrolling without firing scrollend.
    for (let step = 0; step < 4; step += 1) {
      const nextTop = viewport.scrollHeight - viewport.clientHeight - 900;
      act(() => {
        viewport.scrollTop = nextTop;
        fireEvent.scroll(viewport);
        vi.advanceTimersByTime(200);
      });
    }

    expect(
      Number(screen.getByTestId("window-count").textContent),
    ).toBeGreaterThan(CALENDAR_WINDOW_MAX_WEEKS);
    expect(screen.getByTestId("window-start").textContent).toBe(initialStart);
    expect(scrollToSpy).not.toHaveBeenCalled();

    // Even if timers advance 1000ms while pointer is held and scrollend hasn't fired, never trim!
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByTestId("window-start").textContent).toBe(initialStart);

    // Fire scrollend while pointer is STILL held -> still must not trim until released.
    act(() => {
      fireEvent(viewport, new Event("scrollend"));
      vi.advanceTimersByTime(400);
    });
    expect(screen.getByTestId("window-start").textContent).toBe(initialStart);

    // Release pointer -> idle trim runs safely after quiet delay.
    act(() => {
      fireEvent.pointerUp(window);
      vi.advanceTimersByTime(400);
    });
    expect(
      Number(screen.getByTestId("window-count").textContent),
    ).toBeLessThanOrEqual(CALENDAR_WINDOW_MAX_WEEKS);
    expect(screen.getByTestId("window-start").textContent).not.toBe(
      initialStart,
    );
  });

  it("pre-extends upward with exact scrollTop compensation so visual content does not jump", () => {
    const scrollToSpy = vi.fn();
    render(
      <InfiniteScrollHarness
        viewportHeight={900}
        onScrollToSpy={scrollToSpy}
      />,
    );

    const viewport = screen.getByTestId("calendar-viewport");
    const initialStart = screen.getByTestId("window-start").textContent!;
    const initialEnd = screen.getByTestId("window-end").textContent!;

    fireEvent.wheel(viewport, { deltaY: -120 });
    scrollToSpy.mockClear();

    // Scroll upward into row index 4 (offset 60px inside row 4 -> well within 8-week top preload buffer).
    const rowsBefore = Array.from(
      viewport.querySelectorAll<HTMLElement>("[data-calendar-week]"),
    );
    const referenceRow = rowsBefore[4];
    const referenceWeek = referenceRow.dataset.calendarWeek!;
    const offsetInRow = 60;
    const topBefore = referenceRow.offsetTop + offsetInRow;

    act(() => {
      viewport.scrollTop = topBefore;
      fireEvent.scroll(viewport);
      vi.advanceTimersByTime(16);
    });

    // 8 weeks prepended at the top; bottom edge preserved.
    expect(Number(screen.getByTestId("window-count").textContent)).toBe(
      27 + CALENDAR_WINDOW_EXTEND_WEEKS,
    );
    expect(screen.getByTestId("window-start").textContent).toBe(
      addWeeksYmd(initialStart, -CALENDAR_WINDOW_EXTEND_WEEKS),
    );
    expect(screen.getByTestId("window-end").textContent).toBe(initialEnd);

    // scrollTop compensated by exact +8 * ROW_HEIGHT so referenceRow stays at the exact same viewport pixel.
    const referenceRowAfter = viewport.querySelector<HTMLElement>(
      `[data-calendar-week="${referenceWeek}"]`,
    )!;
    expect(viewport.scrollTop - referenceRowAfter.offsetTop).toBe(offsetInRow);
    expect(scrollToSpy).toHaveBeenCalledWith({
      top: topBefore + CALENDAR_WINDOW_EXTEND_WEEKS * ROW_HEIGHT,
      behavior: "instant",
    });
  });

  it("keeps existing workouts visible via keepPreviousData and never blocks scroll extension while new range queries are loading", async () => {
    vi.useRealTimers();

    const firstWorkout = {
      id: "w-dec-12",
      scheduledDate: "2026-12-12",
      name: "Tempo Run",
      status: "PLANNED",
      sessionIndex: 1,
    } as unknown as PlanWorkout;

    let resolveNextRange!: (value: {
      inPlan: PlanWorkout[];
      independent: PlanWorkout[];
    }) => void;
    const pendingNextRange = new Promise<{
      inPlan: PlanWorkout[];
      independent: PlanWorkout[];
    }>((resolve) => {
      resolveNextRange = resolve;
    });

    scheduleMocks.getScheduledWorkouts
      .mockResolvedValueOnce({ inPlan: [firstWorkout], independent: [] })
      .mockReturnValueOnce(pendingNextRange);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result, rerender } = renderHook(
      ({ month }: { month: dayjs.Dayjs }) =>
        useCalendarSchedule(month, {
          start: month.startOf("month").subtract(12, "week"),
          end: month.endOf("month").add(14, "week"),
        }),
      { initialProps: { month: dayjs("2026-12-01") }, wrapper },
    );

    await waitFor(() => {
      expect(result.current.workoutsByDate["2026-12-12"]).toHaveLength(1);
    });

    // Advance month -> triggers a slow/pending network request for the new range.
    rerender({ month: dayjs("2027-02-01") });

    await waitFor(() => {
      expect(scheduleMocks.getScheduledWorkouts).toHaveBeenCalledTimes(2);
    });

    // While loading is in flight, previously loaded workouts MUST remain visible (no flash/collapse).
    expect(result.current.scheduleQuery.isFetching).toBe(true);
    expect(result.current.workoutsByDate["2026-12-12"]).toHaveLength(1);

    // Resolve the background fetch -> new range data fills in smoothly.
    const febWorkout = {
      id: "w-feb-15",
      scheduledDate: "2027-02-15",
      name: "Long Run",
      status: "PLANNED",
      sessionIndex: 1,
    } as unknown as PlanWorkout;
    await act(async () => {
      resolveNextRange({ inPlan: [firstWorkout, febWorkout], independent: [] });
    });

    await waitFor(() => {
      expect(result.current.workoutsByDate["2027-02-15"]).toHaveLength(1);
    });

    queryClient.clear();
  });
});
