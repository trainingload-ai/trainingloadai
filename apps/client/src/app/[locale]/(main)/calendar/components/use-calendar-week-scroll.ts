"use client";

import {
  startTransition,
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

export type CalendarScrollWindowActions = {
  /** Append weeks to the bottom without trimming the top or modifying scrollTop. */
  extendAfter: () => void;
  /** Prepend weeks to the top; scrollTop is compensated by exact offsetTop delta. */
  extendBefore: () => void;
  /** Reclaim distant weeks only after scrolling has completely come to rest. */
  trimAround: (visibleStartWeek: string, visibleEndWeek: string) => void;
  /** True when the rendered window exceeds the idle reclamation limit. */
  needsTrim: boolean;
  /** Changes whenever window bounds update so layout compensation runs once per commit. */
  windowSignature?: string;
};

const SCROLL_IDLE_MS = 180;
const SCROLL_TRIM_AFTER_FINISH_MS = 160;
const SCROLLEND_TRIM_DELAY_MS = 250;
const SCROLLEND_FALLBACK_IDLE_MS = 350;
const BOTTOM_PRELOAD_WEEKS = 8;
const TOP_PRELOAD_WEEKS = 8;
const EDGE_PRELOAD_PX_FACTOR = 1.5;
const MIN_EDGE_PRELOAD_PX = 1200;
const SNAP_PROXIMITY_PX = 48;
const SNAP_BASE_MS = 100;
const SNAP_EXTRA_MS = 40;
const EDGE_BAND = 32;
const EDGE_STEP_MS = 540;
const USER_SCROLL_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "PageUp",
  "PageDown",
  "Home",
  "End",
  " ",
  "Spacebar",
]);

type WeekPosition = { week: string; offset: number; offsetTop: number };
type PendingTopShift = { week: string; previousOffsetTop: number };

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
    if (rowHeight <= 0) continue;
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

function computeAnchorScrollTop(
  element: HTMLElement,
  row: HTMLElement,
  centered: boolean,
) {
  const maxScrollTop = Math.max(0, element.scrollHeight - element.clientHeight);
  const rawTop = centered
    ? row.offsetTop -
      Math.max(0, (element.clientHeight - row.offsetHeight) / 2)
    : row.offsetTop;
  return Math.max(0, Math.min(maxScrollTop, rawTop));
}

function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable
  );
}

export function useCalendarWeekScroll(
  anchor: string | undefined,
  visibleMonth: string,
  navigate: NavigateCalendar | undefined,
  syncWeek: SyncCalendarWeek | undefined,
  onVisibleMonth: ((month: string) => void) | undefined,
  dragging: boolean,
  scrollRequest = 0,
  windowActions?: CalendarScrollWindowActions,
) {
  const viewport = useRef<HTMLDivElement>(null);
  const previousRequest = useRef(scrollRequest);
  const previousAnchor = useRef<string>(undefined);
  const anchorRef = useRef(anchor);
  anchorRef.current = anchor;
  const draggingRef = useRef(dragging);
  draggingRef.current = dragging;
  const settledMonth = useRef(visibleMonth);
  const lastSyncedMonth = useRef(visibleMonth);
  const position = useRef<WeekPosition | null>(null);
  const pendingScrollSyncAnchors = useRef<Set<string>>(new Set());
  const pendingTopShiftRef = useRef<PendingTopShift | null>(null);
  const lastExtendedAfterFromRef = useRef<string | null>(null);
  const lastExtendedBeforeFromRef = useRef<string | null>(null);
  const programmaticTop = useRef<number | null>(null);
  const snapFrame = useRef<number | undefined>(undefined);
  const navigateRef = useRef(navigate);
  const syncWeekRef = useRef(syncWeek);
  const onVisibleMonthRef = useRef(onVisibleMonth);
  const windowActionsRef = useRef(windowActions);
  windowActionsRef.current = windowActions;
  const pointerDownRef = useRef(false);
  const touchActiveRef = useRef(false);
  // Keep the viewport anchored across async row height growth until the user scrolls.
  const anchorLocked = useRef(false);
  const anchorCentered = useRef(false);
  const lastLockedTop = useRef<number | null>(null);
  const scrollTopTracked = useRef(false);
  const hasInitialAligned = useRef(false);
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const observedElementsRef = useRef<Set<Element>>(new Set());
  const scrollEnabled = Boolean(navigate);
  const windowSignature = windowActions?.windowSignature;

  const cancelSnap = useCallback(() => {
    if (snapFrame.current !== undefined)
      cancelAnimationFrame(snapFrame.current);
    snapFrame.current = undefined;
  }, []);

  const unlockAnchor = useCallback(() => {
    anchorLocked.current = false;
    anchorCentered.current = false;
    lastLockedTop.current = null;
    scrollTopTracked.current = false;
  }, []);

  const publishMonth = useCallback(
    (
      element: HTMLElement,
      rows = getWeekRows(element),
      scrollTop = element.scrollTop,
      asTransition = false,
    ) => {
      const month = getVisibleMonth(
        rows,
        scrollTop,
        element.clientHeight,
        settledMonth.current,
      );
      if (month !== settledMonth.current) {
        settledMonth.current = month;
        if (asTransition) {
          startTransition(() => {
            onVisibleMonthRef.current?.(month);
          });
        } else {
          onVisibleMonthRef.current?.(month);
        }
      }
      return month;
    },
    [],
  );

  const syncObservedTargets = useCallback((element: HTMLElement) => {
    const observer = resizeObserverRef.current;
    if (!observer) return;
    const nextTargets = new Set<Element>([
      element,
      ...Array.from(element.children),
      ...getWeekRows(element),
    ]);
    for (const target of observedElementsRef.current) {
      if (!nextTargets.has(target)) {
        observer.unobserve?.(target);
        observedElementsRef.current.delete(target);
      }
    }
    for (const target of nextTargets) {
      if (!observedElementsRef.current.has(target)) {
        observer.observe(target);
        observedElementsRef.current.add(target);
      }
    }
  }, []);

  const realignLockedAnchor = useCallback(
    (element: HTMLElement) => {
      if (
        !anchorLocked.current ||
        draggingRef.current ||
        !element.clientHeight
      ) {
        return false;
      }
      const targetAnchor = anchorRef.current;
      if (!targetAnchor) return false;
      const next = element.querySelector<HTMLElement>(
        `[data-calendar-week="${targetAnchor}"]`,
      );
      if (!next) return false;
      const targetTop = computeAnchorScrollTop(
        element,
        next,
        anchorCentered.current,
      );
      const targetChanged =
        lastLockedTop.current === null ||
        Math.abs(targetTop - lastLockedTop.current) > 1;
      const viewportDrifted =
        scrollTopTracked.current &&
        programmaticTop.current === null &&
        Math.abs(element.scrollTop - targetTop) > 1;
      if (!targetChanged && !viewportDrifted) {
        return false;
      }
      cancelSnap();
      programmaticTop.current = null;
      element.scrollTo({ top: targetTop, behavior: "instant" });
      lastLockedTop.current = targetTop;
      scrollTopTracked.current = Math.abs(element.scrollTop - targetTop) <= 1;
      position.current = {
        week: targetAnchor,
        offset: targetTop - next.offsetTop,
        offsetTop: next.offsetTop,
      };
      // WC01A: while anchorLocked is true (before first manual user scroll), keep
      // the header/paging month locked to the selected/target month rather than
      // letting viewport height override it by visible-day ratio.
      if (!anchorLocked.current) {
        publishMonth(element, undefined, targetTop);
      }
      return true;
    },
    [cancelSnap, publishMonth],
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

  // Compensate scrollTop strictly when DOM above the reference week changed
  // (upward prepend or idle top trim). Pure downward tail appends leave delta === 0
  // and never touch scrollTop, preserving native browser scroll momentum.
  useLayoutEffect(() => {
    const element = viewport.current;
    lastExtendedAfterFromRef.current = null;
    lastExtendedBeforeFromRef.current = null;
    const shift = pendingTopShiftRef.current;
    pendingTopShiftRef.current = null;
    if (!element || !shift) return;
    const row = element.querySelector<HTMLElement>(
      `[data-calendar-week="${shift.week}"]`,
    );
    if (!row) return;
    const delta = row.offsetTop - shift.previousOffsetTop;
    if (Math.abs(delta) > 0.5) {
      const nextTop = Math.max(0, element.scrollTop + delta);
      element.scrollTo({ top: nextTop, behavior: "instant" });
      position.current = {
        week: shift.week,
        offset: nextTop - row.offsetTop,
        offsetTop: row.offsetTop,
      };
    }
  }, [windowSignature]);

  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element || !anchor) return;
    const align = () => {
      const findRow = (date: string) =>
        element.querySelector<HTMLElement>(`[data-calendar-week="${date}"]`);
      const next = findRow(anchor);
      if (!next) return;
      const requested = previousRequest.current !== scrollRequest;
      previousRequest.current = scrollRequest;
      const isInitialAlignment = !hasInitialAligned.current;
      const previous = position.current;
      const prevAnchor = previousAnchor.current;
      previousAnchor.current = anchor;

      if (!requested && pendingScrollSyncAnchors.current.has(anchor)) {
        pendingScrollSyncAnchors.current.delete(anchor);
        // Only adjust scrollTop if a legacy caller without windowActions actually shifted top rows.
        if (!windowActionsRef.current && previous) {
          const start = findRow(previous.week);
          if (start) {
            const delta = start.offsetTop - previous.offsetTop;
            if (Math.abs(delta) > 0.5) {
              const nextTop = Math.max(0, element.scrollTop + delta);
              element.scrollTo({ top: nextTop, behavior: "instant" });
              position.current = {
                week: previous.week,
                offset: nextTop - start.offsetTop,
                offsetTop: start.offsetTop,
              };
            }
          }
        }
        return;
      }

      // React StrictMode (and effect remounts) re-invoke layout effects on the
      // same component instance with refs intact. Never release anchorLocked or
      // drop centering when the effect re-runs for the same locked anchor.
      if (
        !isInitialAlignment &&
        !requested &&
        anchorLocked.current &&
        prevAnchor === anchor
      ) {
        realignLockedAnchor(element);
        return;
      }

      cancelSnap();
      pendingScrollSyncAnchors.current.clear();
      pendingTopShiftRef.current = null;

      const start = previous ? findRow(previous.week) : null;
      if (start && previous && prevAnchor !== anchor) {
        const delta = start.offsetTop - previous.offsetTop;
        if (Math.abs(delta) > 0.5) {
          // The rendered window shifted above the current week; preserve visual continuity.
          const visualTop = Math.max(0, element.scrollTop + delta);
          element.scrollTo({ top: visualTop, behavior: "instant" });
        }
      }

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
      hasInitialAligned.current = true;
      const preserveLockAcrossAnchorShift =
        !isInitialAlignment && !requested && anchorLocked.current;
      if (isInitialAlignment || requested) {
        anchorLocked.current = true;
        anchorCentered.current = shouldCenter;
      } else if (preserveLockAcrossAnchorShift) {
        // Keep the lock armed if anchor changed before any user scroll (e.g. async week-start preference).
        if (shouldCenter) {
          anchorCentered.current = true;
        }
      }
      const effectiveCentered = anchorLocked.current
        ? anchorCentered.current
        : shouldCenter;
      const top = computeAnchorScrollTop(element, next, effectiveCentered);
      const behavior =
        isInitialAlignment || preserveLockAcrossAnchorShift
          ? "instant"
          : scrollBehavior(
              Boolean(start) && Math.abs(top - element.scrollTop) > 1,
            );
      programmaticTop.current = behavior === "smooth" ? top : null;
      element.scrollTo({ top, behavior });
      if (behavior === "instant") {
        lastLockedTop.current = anchorLocked.current ? top : null;
        scrollTopTracked.current =
          anchorLocked.current && Math.abs(element.scrollTop - top) <= 1;
        position.current = {
          week: anchor,
          offset: top - next.offsetTop,
          offsetTop: next.offsetTop,
        };
        if (anchorLocked.current) {
          lastSyncedMonth.current = settledMonth.current;
        } else {
          const month = publishMonth(element, undefined, top);
          lastSyncedMonth.current = month;
        }
      } else {
        lastLockedTop.current = anchorLocked.current ? top : null;
        scrollTopTracked.current = false;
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
  }, [anchor, cancelSnap, publishMonth, realignLockedAnchor, scrollRequest]);

  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element) return;
    syncObservedTargets(element);
    if (anchorLocked.current && !draggingRef.current && element.clientHeight) {
      realignLockedAnchor(element);
    }
  });

  useEffect(() => {
    const element = viewport.current;
    if (!element || !scrollEnabled) return;
    const supportsScrollEnd = "onscrollend" in element;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let trimTimer: ReturnType<typeof setTimeout> | undefined;
    let frame: number | undefined;
    let viewportMonth = settledMonth.current;

    const clearTrimTimer = () => {
      if (trimTimer !== undefined) {
        clearTimeout(trimTimer);
        trimTimer = undefined;
      }
    };

    const canSettle = () =>
      !draggingRef.current &&
      programmaticTop.current === null &&
      snapFrame.current === undefined;

    const readRows = () => {
      if (!element.clientHeight) return;
      const rows = getWeekRows(element);
      if (rows.length === 0) return;
      const top = element.scrollTop;
      const viewportBottom = top + element.clientHeight;
      const index = Math.max(
        0,
        rows.findLastIndex((row) => row.offsetTop <= top + 1),
      );
      let bottomIndex = index;
      for (let i = index; i < rows.length; i += 1) {
        if (rows[i].offsetTop >= viewportBottom) break;
        bottomIndex = i;
      }
      const row = rows[index];
      const bottomRow = rows[bottomIndex] ?? row;
      const week = row?.dataset.calendarWeek;
      const bottomWeek = bottomRow?.dataset.calendarWeek ?? week;
      if (!week || !bottomWeek) return;
      const offset = top - row.offsetTop;
      position.current = { week, offset, offsetTop: row.offsetTop };
      viewportMonth = getVisibleMonth(
        rows,
        top,
        element.clientHeight,
        viewportMonth,
      );
      return {
        rows,
        row,
        week,
        bottomRow,
        bottomWeek,
        month: viewportMonth,
        offset,
        index,
        bottomIndex,
        remainingTopRows: index,
        remainingBottomRows: Math.max(0, rows.length - 1 - bottomIndex),
        remainingTopPx: Math.max(0, top),
        remainingBottomPx: Math.max(0, element.scrollHeight - viewportBottom),
      };
    };

    const syncMonthForFetch = (week: string, month: string) => {
      if (month === lastSyncedMonth.current) return;
      lastSyncedMonth.current = month;
      pendingScrollSyncAnchors.current.add(week);
      startTransition(() => {
        syncWeekRef.current?.(week, month);
      });
    };

    const runIdleTrim = () => {
      trimTimer = undefined;
      if (
        !hasInitialAligned.current ||
        anchorLocked.current ||
        draggingRef.current ||
        pointerDownRef.current ||
        touchActiveRef.current ||
        !canSettle()
      ) {
        return;
      }
      const actions = windowActionsRef.current;
      if (!actions?.needsTrim) return;
      const current = readRows();
      if (!current) return;
      pendingTopShiftRef.current = {
        week: current.week,
        previousOffsetTop: current.row.offsetTop,
      };
      actions.trimAround(current.week, current.bottomWeek);
    };

    const scheduleTrim = (delayMs?: number) => {
      clearTrimTimer();
      if (!windowActionsRef.current?.needsTrim) return;
      const waitMs =
        delayMs ??
        (supportsScrollEnd
          ? SCROLLEND_TRIM_DELAY_MS
          : SCROLL_TRIM_AFTER_FINISH_MS);
      trimTimer = setTimeout(runIdleTrim, waitMs);
    };

    const completeNavigation = () => {
      const target = programmaticTop.current;
      if (target === null || Math.abs(element.scrollTop - target) > 1)
        return false;
      programmaticTop.current = null;
      if (anchorLocked.current && lastLockedTop.current !== null) {
        scrollTopTracked.current =
          Math.abs(element.scrollTop - lastLockedTop.current) <= 1;
      }
      clearTimeout(timer);
      timer = undefined;
      if (anchorLocked.current) {
        lastSyncedMonth.current = settledMonth.current;
      } else {
        const month = publishMonth(element);
        lastSyncedMonth.current = month;
      }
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

    const finish = (trimDelayMs?: number) => {
      timer = undefined;
      if (completeNavigation()) return;
      if (!hasInitialAligned.current) return;
      if (anchorLocked.current) {
        programmaticTop.current = null;
        realignLockedAnchor(element);
        return;
      }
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
        const month = publishMonth(element, settled.rows);
        if (windowActionsRef.current) {
          syncMonthForFetch(settled.week, month);
          scheduleTrim(trimDelayMs);
        }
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
    const scheduleFinish = (idleMs = SCROLL_IDLE_MS, trimDelayMs?: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => finish(trimDelayMs), idleMs);
    };

    const onScroll = () => {
      clearTrimTimer();
      // Enforce anchor lock synchronously on non-user scroll events so async row
      // growth never flashes an older month or triggers scroll-driven rebasing.
      if (
        hasInitialAligned.current &&
        anchorLocked.current &&
        programmaticTop.current === null
      ) {
        realignLockedAnchor(element);
        return;
      }
      if (frame !== undefined) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        if (!hasInitialAligned.current) return;
        // Ignore non-user scroll drift while anchored so async row growth never rebases or switches months.
        if (anchorLocked.current && programmaticTop.current === null) {
          realignLockedAnchor(element);
          return;
        }
        const current = readRows();
        if (!current) return;
        if (programmaticTop.current !== null) {
          scheduleFinish(
            supportsScrollEnd ? SCROLLEND_FALLBACK_IDLE_MS : SCROLL_IDLE_MS,
            supportsScrollEnd ? 0 : SCROLL_TRIM_AFTER_FINISH_MS,
          );
          return;
        }
        if (!canSettle()) return;

        const edgeThresholdPx = Math.max(
          element.clientHeight * EDGE_PRELOAD_PX_FACTOR,
          MIN_EDGE_PRELOAD_PX,
        );
        const nearBottom =
          current.remainingBottomRows <= BOTTOM_PRELOAD_WEEKS ||
          current.remainingBottomPx <= edgeThresholdPx;
        const nearTop =
          current.remainingTopRows <= TOP_PRELOAD_WEEKS ||
          current.remainingTopPx <= edgeThresholdPx;

        const actions = windowActionsRef.current;
        if (actions) {
          // Downward scrolling appends only to the tail so scrollTop and native momentum are untouched.
          if (nearBottom) {
            const lastWeek =
              current.rows[current.rows.length - 1]?.dataset.calendarWeek ??
              null;
            if (lastWeek && lastExtendedAfterFromRef.current !== lastWeek) {
              lastExtendedAfterFromRef.current = lastWeek;
              actions.extendAfter();
            }
          } else if (nearTop) {
            const firstWeek = current.rows[0]?.dataset.calendarWeek ?? null;
            if (firstWeek && lastExtendedBeforeFromRef.current !== firstWeek) {
              lastExtendedBeforeFromRef.current = firstWeek;
              pendingTopShiftRef.current = {
                week: current.week,
                previousOffsetTop: current.row.offsetTop,
              };
              actions.extendBefore();
            }
          }
          // Keep the header month and background query window synced without blocking scroll frames.
          publishMonth(element, current.rows, element.scrollTop, true);
          syncMonthForFetch(current.week, current.month);
        } else if (
          (nearTop || nearBottom) &&
          current.week !== previousAnchor.current &&
          !pendingScrollSyncAnchors.current.has(current.week)
        ) {
          pendingScrollSyncAnchors.current.add(current.week);
          syncWeekRef.current?.(current.week, current.month);
        }

        scheduleFinish(
          supportsScrollEnd ? SCROLLEND_FALLBACK_IDLE_MS : SCROLL_IDLE_MS,
          supportsScrollEnd ? 0 : SCROLL_TRIM_AFTER_FINISH_MS,
        );
      });
    };

    const onScrollEnd = () => {
      clearTimeout(timer);
      timer = undefined;
      finish(SCROLLEND_TRIM_DELAY_MS);
    };

    const interruptScroll = () => {
      unlockAnchor();
      cancelSnap();
      clearTrimTimer();
      if (programmaticTop.current !== null)
        element.scrollTo({ top: element.scrollTop, behavior: "instant" });
      programmaticTop.current = null;
      clearTimeout(timer);
      timer = undefined;
    };
    const onPointerDown = () => {
      pointerDownRef.current = true;
      interruptScroll();
    };
    const onPointerUp = () => {
      if (!pointerDownRef.current) return;
      pointerDownRef.current = false;
      if (timer === undefined && canSettle()) {
        scheduleTrim();
      }
    };
    const onTouchStart = () => {
      touchActiveRef.current = true;
      interruptScroll();
    };
    const onTouchEnd = () => {
      if (!touchActiveRef.current) return;
      touchActiveRef.current = false;
      if (timer === undefined && canSettle()) {
        scheduleTrim();
      }
    };
    const onWheel = (event: WheelEvent) => {
      if (
        event.ctrlKey ||
        event.metaKey ||
        Math.abs(event.deltaY) <= Math.abs(event.deltaX)
      )
        return;
      interruptScroll();
      if (!supportsScrollEnd) {
        scheduleFinish();
      }
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!USER_SCROLL_KEYS.has(event.key) || isEditableTarget(event.target)) {
        return;
      }
      interruptScroll();
    };
    // Native scrolling owns momentum; wheel speed never means a month navigation.
    element.addEventListener("wheel", onWheel, { passive: true });
    element.addEventListener("pointerdown", onPointerDown, { passive: true });
    element.addEventListener("mousedown", onPointerDown, { passive: true });
    element.addEventListener("touchstart", onTouchStart, { passive: true });
    element.addEventListener("keydown", onKeyDown);
    element.addEventListener("scroll", onScroll, { passive: true });
    if (supportsScrollEnd) element.addEventListener("scrollend", onScrollEnd);
    window.addEventListener("pointerup", onPointerUp, { passive: true });
    window.addEventListener("pointercancel", onPointerUp, { passive: true });
    window.addEventListener("mouseup", onPointerUp, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchEnd, { passive: true });
    const resize = new ResizeObserver(() => {
      if (!hasInitialAligned.current) return;
      if (anchorLocked.current && !draggingRef.current) {
        realignLockedAnchor(element);
        return;
      }
      const current = readRows();
      if (current && timer === undefined && canSettle())
        publishMonth(element, current.rows);
    });
    resizeObserverRef.current = resize;
    observedElementsRef.current = new Set();
    syncObservedTargets(element);
    if (anchorLocked.current && !draggingRef.current && element.clientHeight) {
      realignLockedAnchor(element);
    }
    return () => {
      clearTimeout(timer);
      clearTrimTimer();
      if (frame !== undefined) cancelAnimationFrame(frame);
      cancelSnap();
      resize.disconnect();
      resizeObserverRef.current = null;
      observedElementsRef.current.clear();
      pointerDownRef.current = false;
      touchActiveRef.current = false;
      element.removeEventListener("wheel", onWheel);
      element.removeEventListener("pointerdown", onPointerDown);
      element.removeEventListener("mousedown", onPointerDown);
      element.removeEventListener("touchstart", onTouchStart);
      element.removeEventListener("keydown", onKeyDown);
      element.removeEventListener("scroll", onScroll);
      element.removeEventListener("scrollend", onScrollEnd);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      window.removeEventListener("mouseup", onPointerUp);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [
    cancelSnap,
    dragging,
    publishMonth,
    realignLockedAnchor,
    scrollEnabled,
    syncObservedTargets,
    unlockAnchor,
  ]);

  useEffect(() => {
    const element = viewport.current;
    if (!element || !scrollEnabled || !dragging) return;
    unlockAnchor();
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
  }, [dragging, scrollEnabled, unlockAnchor]);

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
      unlockAnchor();
      navigateRef.current?.(
        direction,
        event.key.startsWith("Page") ? "month" : "week",
      );
    }
  }

  return { viewport, browseWithKeyboard };
}
