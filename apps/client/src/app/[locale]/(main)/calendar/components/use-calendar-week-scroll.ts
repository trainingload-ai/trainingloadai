"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
} from "react";

export type CalendarScrollDirection = 1 | -1;
export type CalendarScrollUnit = "week" | "month";
export type NavigateCalendar = (
  direction: CalendarScrollDirection,
  unit: CalendarScrollUnit,
  fromMonth?: string,
) => void;
export type SyncCalendarWeek = (week: string, month: string) => void;

const SCROLL_IDLE_MS = 160;
const SNAP_PROXIMITY_PX = 48;
const SNAP_BASE_MS = 100;
const SNAP_EXTRA_MS = 40;
const EDGE_BAND = 32;
const EDGE_STEP_MS = 540;

type WeekPosition = { week: string; offset: number };

let pendingCenterDate: string | null = null;

/**
 * Request that the next Calendar scroll alignment vertically center the week
 * containing `dateKey` (`YYYY-MM-DD`) in the visible scroll viewport.
 */
export function requestCalendarDateCenter(dateKey: string | null) {
  pendingCenterDate = dateKey;
}

export function peekCalendarDateCenter(): string | null {
  return pendingCenterDate;
}

export function consumeCalendarDateCenter(dateKey?: string): boolean {
  if (!pendingCenterDate) return false;
  if (dateKey && pendingCenterDate !== dateKey) return false;
  pendingCenterDate = null;
  return true;
}

function getWeekRows(element: HTMLElement) {
  return Array.from(
    element.querySelectorAll<HTMLElement>("[data-calendar-week]"),
  );
}

function getVisibleMonth(
  rows: HTMLElement[],
  top: number,
  height: number,
  preferredMonth: string,
) {
  const visibleDays = new Map<string, number>();
  const add = (month: string, days: number) =>
    visibleDays.set(month, (visibleDays.get(month) ?? 0) + days);

  for (const row of rows) {
    const rowTop = row.offsetTop;
    if (rowTop >= top + height) break;
    const rowHeight = row.offsetHeight;
    const overlap =
      Math.min(rowTop + rowHeight, top + height) - Math.max(rowTop, top);
    const start = row.dataset.calendarWeek;
    const end = row.dataset.calendarWeekEnd;
    if (overlap <= 0 || !start || !end) continue;
    const weight = overlap / rowHeight;
    const startMonth = start.slice(0, 7);
    const endMonth = end.slice(0, 7);
    const endDays = startMonth === endMonth ? 7 : Number(end.slice(8));
    if (endDays < 7) add(startMonth, (7 - endDays) * weight);
    add(endMonth, endDays * weight);
  }

  let month = preferredMonth;
  let mostDays = visibleDays.get(month) ?? 0;
  for (const [candidate, days] of visibleDays) {
    if (days <= mostDays + 0.001) continue;
    month = candidate;
    mostDays = days;
  }
  return month;
}

function scrollBehavior(smooth: boolean): ScrollBehavior {
  return smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "smooth"
    : "instant";
}

export function useCalendarWeekScroll(
  anchor: string | undefined,
  visibleMonth: string,
  navigate: NavigateCalendar | undefined,
  syncWeek: SyncCalendarWeek | undefined,
  onVisibleMonth: ((month: string) => void) | undefined,
  dragging: boolean,
  scrollRequest = 0,
) {
  const viewport = useRef<HTMLDivElement>(null);
  const previousRequest = useRef(scrollRequest);
  const previousAnchor = useRef<string>(undefined);
  const settledMonth = useRef(visibleMonth);
  const position = useRef<WeekPosition | null>(null);
  const rebasing = useRef<string | null>(null);
  const programmaticTop = useRef<number | null>(null);
  const snapFrame = useRef<number | undefined>(undefined);
  const navigateRef = useRef(navigate);
  const syncWeekRef = useRef(syncWeek);
  const onVisibleMonthRef = useRef(onVisibleMonth);
  const scrollEnabled = Boolean(navigate);

  const cancelSnap = useCallback(() => {
    if (snapFrame.current !== undefined)
      cancelAnimationFrame(snapFrame.current);
    snapFrame.current = undefined;
  }, []);

  const publishMonth = useCallback(
    (element: HTMLElement, rows = getWeekRows(element)) => {
      const month = getVisibleMonth(
        rows,
        element.scrollTop,
        element.clientHeight,
        settledMonth.current,
      );
      if (month !== settledMonth.current) {
        settledMonth.current = month;
        onVisibleMonthRef.current?.(month);
      }
      return month;
    },
    [],
  );

  useLayoutEffect(() => {
    navigateRef.current = navigate;
    syncWeekRef.current = syncWeek;
    onVisibleMonthRef.current = onVisibleMonth;
  }, [navigate, onVisibleMonth, syncWeek]);

  useLayoutEffect(() => {
    // Date selection can change the displayed month without moving the viewport.
    settledMonth.current = visibleMonth;
  }, [visibleMonth]);

  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element || !anchor) return;
    const align = () => {
      const findRow = (date: string) =>
        element.querySelector<HTMLElement>(`[data-calendar-week="${date}"]`);
      const next = findRow(anchor);
      if (!next) return;
      cancelSnap();
      const requested = previousRequest.current !== scrollRequest;
      previousRequest.current = scrollRequest;
      const previous = position.current;
      previousAnchor.current = anchor;
      const start = previous ? findRow(previous.week) : null;
      if (start && previous) {
        // The rendered window can shift without changing the date under the pointer.
        const visualTop = start.offsetTop + previous.offset;
        if (Math.abs(visualTop - element.scrollTop) > 1)
          element.scrollTo({ top: visualTop, behavior: "instant" });
      }
      if (!requested && rebasing.current === anchor) {
        rebasing.current = null;
        return;
      }
      rebasing.current = null;
      const weekStart = next.dataset.calendarWeek;
      const weekEnd = next.dataset.calendarWeekEnd;
      const shouldCenter = Boolean(
        pendingCenterDate &&
          weekStart &&
          weekEnd &&
          pendingCenterDate >= weekStart &&
          pendingCenterDate <= weekEnd,
      );
      if (shouldCenter) {
        pendingCenterDate = null;
      }
      const maxScrollTop = Math.max(
        0,
        element.scrollHeight - element.clientHeight,
      );
      const rawTop = shouldCenter
        ? next.offsetTop -
          Math.max(0, (element.clientHeight - next.offsetHeight) / 2)
        : next.offsetTop;
      const top = Math.max(0, Math.min(maxScrollTop, rawTop));
      const behavior = scrollBehavior(
        Boolean(start) && Math.abs(top - element.scrollTop) > 1,
      );
      programmaticTop.current = behavior === "smooth" ? top : null;
      element.scrollTo({ top, behavior });
      if (behavior === "instant") {
        position.current = { week: anchor, offset: top - next.offsetTop };
        publishMonth(element);
      }
    };
    if (element.clientHeight) {
      align();
      return;
    }
    const resize = new ResizeObserver(() => {
      if (!element.clientHeight) return;
      resize.disconnect();
      align();
    });
    resize.observe(element);
    return () => resize.disconnect();
  }, [anchor, cancelSnap, publishMonth, scrollRequest]);

  useEffect(() => {
    const element = viewport.current;
    if (!element || !scrollEnabled) return;
    const supportsScrollEnd = "onscrollend" in element;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let frame: number | undefined;
    let viewportMonth = settledMonth.current;

    const canSettle = () =>
      !dragging &&
      programmaticTop.current === null &&
      snapFrame.current === undefined;

    const readRows = () => {
      if (!element.clientHeight) return;
      const rows = getWeekRows(element);
      const top = element.scrollTop;
      const index = Math.max(
        0,
        rows.findLastIndex((row) => row.offsetTop <= top + 1),
      );
      const row = rows[index];
      const week = row?.dataset.calendarWeek;
      if (!week) return;
      const offset = top - row.offsetTop;
      position.current = { week, offset };
      viewportMonth = getVisibleMonth(
        rows,
        top,
        element.clientHeight,
        viewportMonth,
      );
      return { rows, row, week, month: viewportMonth, offset, index };
    };

    const completeNavigation = () => {
      const target = programmaticTop.current;
      if (target === null || Math.abs(element.scrollTop - target) > 1)
        return false;
      programmaticTop.current = null;
      clearTimeout(timer);
      timer = undefined;
      publishMonth(element);
      return true;
    };

    const animateScroll = (
      targetTop: number,
      duration: number,
      entrySlope: number,
      onAligned: () => void,
    ) => {
      const startTop = element.scrollTop;
      const distance = targetTop - startTop;
      const startedAt = performance.now();
      const animate = (now: number) => {
        const progress = Math.min(Math.max(0, now - startedAt) / duration, 1);
        // The curve starts with the supplied slope and stops at the target.
        const eased =
          1 - (1 - progress) ** 2 * (1 - (entrySlope - 2) * progress);
        element.scrollTo({
          top: startTop + distance * eased,
          behavior: "instant",
        });
        if (progress < 1) {
          snapFrame.current = requestAnimationFrame(animate);
          return;
        }
        snapFrame.current = undefined;
        onAligned();
      };
      snapFrame.current = requestAnimationFrame(animate);
    };

    const finish = () => {
      timer = undefined;
      if (completeNavigation()) return;
      programmaticTop.current = null;
      if (!canSettle()) return;
      const current = readRows();
      if (!current) return;
      const next = current.rows[current.index + 1];
      const closest =
        next && next.offsetTop - element.scrollTop < current.offset
          ? next
          : current.row;
      const week = closest.dataset.calendarWeek;
      if (!week) return;

      const startTop = element.scrollTop;
      const targetTop = closest.offsetTop;
      const distance = targetTop - startTop;
      const alignWeek = () => {
        const settled = readRows();
        if (!settled) return;
        // Updating the month label/background must never become a scroll command.
        publishMonth(element, settled.rows);
      };

      // Tall weeks remain readable between boundaries; only settle near a row edge.
      if (Math.abs(distance) > SNAP_PROXIMITY_PX) {
        alignWeek();
        return;
      }
      if (Math.abs(distance) <= 1 || scrollBehavior(true) === "instant") {
        if (distance !== 0)
          element.scrollTo({ top: targetTop, behavior: "instant" });
        alignWeek();
        return;
      }

      // Native scrolling has settled. Ease only the remaining distance to the row.
      const duration =
        SNAP_BASE_MS + Math.min(SNAP_EXTRA_MS, Math.abs(distance) * 1.4);
      animateScroll(targetTop, duration, 2, alignWeek);
    };
    const scheduleFinish = (idleMs = SCROLL_IDLE_MS) => {
      clearTimeout(timer);
      timer = setTimeout(finish, idleMs);
    };

    const onScroll = () => {
      if (frame !== undefined) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        const current = readRows();
        if (!current) return;
        if (programmaticTop.current !== null) {
          scheduleFinish();
          return;
        }
        if (!canSettle()) return;
        // Extend only at the actual buffered edges, independent of a tall week's height.
        if (
          (current.index < 2 || current.index >= current.rows.length - 3) &&
          current.week !== previousAnchor.current &&
          rebasing.current !== current.week
        ) {
          rebasing.current = current.week;
          syncWeekRef.current?.(current.week, current.month);
        }
        scheduleFinish();
      });
    };

    const onScrollEnd = () => scheduleFinish();

    const interruptScroll = () => {
      cancelSnap();
      if (programmaticTop.current !== null)
        element.scrollTo({ top: element.scrollTop, behavior: "instant" });
      programmaticTop.current = null;
      clearTimeout(timer);
      timer = undefined;
    };
    const onWheel = (event: WheelEvent) => {
      if (
        event.ctrlKey ||
        event.metaKey ||
        Math.abs(event.deltaY) <= Math.abs(event.deltaX)
      )
        return;
      interruptScroll();
      scheduleFinish();
    };
    // Native scrolling owns momentum; wheel speed never means a month navigation.
    element.addEventListener("wheel", onWheel, { passive: true });
    element.addEventListener("pointerdown", interruptScroll, { passive: true });
    element.addEventListener("scroll", onScroll, { passive: true });
    if (supportsScrollEnd) element.addEventListener("scrollend", onScrollEnd);
    const resize = new ResizeObserver(() => {
      const current = readRows();
      if (current && timer === undefined && canSettle())
        publishMonth(element, current.rows);
    });
    resize.observe(element);
    return () => {
      clearTimeout(timer);
      if (frame !== undefined) cancelAnimationFrame(frame);
      cancelSnap();
      resize.disconnect();
      element.removeEventListener("wheel", onWheel);
      element.removeEventListener("pointerdown", interruptScroll);
      element.removeEventListener("scroll", onScroll);
      element.removeEventListener("scrollend", onScrollEnd);
    };
  }, [cancelSnap, dragging, publishMonth, scrollEnabled]);

  useEffect(() => {
    const element = viewport.current;
    if (!element || !scrollEnabled || !dragging) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    let edge: CalendarScrollDirection | null = null;
    const stop = () => {
      clearInterval(timer);
      edge = null;
    };
    // Keep edge tracking independent of the day cells moving under the pointer.
    const track = ({ clientX, clientY }: DragEvent) => {
      const { top, bottom, left, right } = element.getBoundingClientRect();
      const inside =
        clientX >= left &&
        clientX <= right &&
        clientY >= top - 8 &&
        clientY <= bottom + 8;
      const next = !inside
        ? null
        : clientY < top + EDGE_BAND
          ? -1
          : clientY > bottom - EDGE_BAND
            ? 1
            : null;
      if (next === edge) return;
      stop();
      if (next) {
        edge = next;
        timer = setInterval(
          () => navigateRef.current?.(next, "week"),
          EDGE_STEP_MS,
        );
      }
    };
    window.addEventListener("dragenter", track, true);
    window.addEventListener("dragover", track, true);
    window.addEventListener("drop", stop, true);
    window.addEventListener("dragend", stop, true);
    window.addEventListener("blur", stop);
    return () => {
      stop();
      window.removeEventListener("dragenter", track, true);
      window.removeEventListener("dragover", track, true);
      window.removeEventListener("drop", stop, true);
      window.removeEventListener("dragend", stop, true);
      window.removeEventListener("blur", stop);
    };
  }, [dragging, scrollEnabled]);

  function browseWithKeyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return;
    const direction =
      event.key === "ArrowDown" || event.key === "PageDown"
        ? 1
        : event.key === "ArrowUp" || event.key === "PageUp"
          ? -1
          : null;
    if (direction) {
      event.preventDefault();
      navigateRef.current?.(
        direction,
        event.key.startsWith("Page") ? "month" : "week",
      );
    }
  }

  return { viewport, browseWithKeyboard };
}
