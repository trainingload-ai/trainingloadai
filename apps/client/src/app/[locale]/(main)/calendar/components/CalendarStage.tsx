"use client";

import React from "react";
import dayjs, { type Dayjs } from "dayjs";
import { AnimatePresence, motion } from "framer-motion";
import {
  BandageIcon,
  BubbleChatIcon,
  Cancel01Icon,
  EraserIcon,
  Moon02Icon,
  ThermometerIcon,
  TreePalmIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Activity } from "@/api/activities";
import { deleteActivity } from "@/api/activity";
import type { PlanWorkout } from "@/api/plans";
import {
  useBatchUpsertCalendarDayMarkers,
  useCalendarDayMarkers,
  type CalendarDayMarker,
  type CalendarDayMarkerType,
} from "@/api/calendar-markers";
import {
  useCoachWorkspaceBridge,
  type PendingCalendarChange,
} from "@/components/coach-panel/coach-workspace-bridge";
import { useCoachPanel } from "@/components/coach-panel/CoachPanelProvider";
import {
  CalendarScheduleItemDialog,
  type CalendarScheduleItemDialogState,
  type ScheduleDialogMarkerType,
} from "./CalendarScheduleItemDialog";
import { resolveEditableMarkerRange } from "@/components/calendar/calendar-schedule-model";
import { cn } from "@/lib/utils";
import { useCalendarWeekStartsOn } from "@/lib/calendar-week-start";
import { startOfCalendarWeek } from "./utils";
import type { CalendarWorkoutPresentation } from "./CalendarDayButton";
import {
  calendarToday,
  calendarWorkoutDropRejection,
} from "./calendar-move-model";
import { canDropCalendarWorkout } from "./calendar-workout-drop";
import type { CalendarCreateKind } from "./calendar-context-actions";
import {
  useCalendarWeekScroll,
  type CalendarScrollWindowActions,
  type NavigateCalendar,
  type SyncCalendarWeek,
} from "./use-calendar-week-scroll";
import {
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
import {
  CalendarWeekRow,
  type CalendarMarkerSegment,
  type CalendarWeekRowActions,
} from "./CalendarWeekRow";
import type { CompetitionEvent } from "@/api/competition-events";
import { calendarMarkerColors } from "./calendar-colors";
import { calendarWeekdayLabels } from "./calendar-weekday-labels";

const SCROLL_WINDOW_WEEKS = 6;
const EMPTY_MASK = "0000000";

type CachedWeekEntry = {
  week: Dayjs[];
  dayKeys: string[];
};

function enumerateYmdRange(startYmd: string, endYmd: string): string[] {
  const a = dayjs(startYmd);
  const b = dayjs(endYmd);
  if (!a.isValid()) return [];
  const end = b.isValid() && !b.isBefore(a, "day") ? b : a;
  const out: string[] = [];
  let cursor = a;
  while (cursor.isSame(end, "day") || cursor.isBefore(end, "day")) {
    out.push(cursor.format("YYYY-MM-DD"));
    cursor = cursor.add(1, "day");
    if (out.length >= 60) break;
  }
  return out;
}

function buildDayMask(dayKeys: string[], set: ReadonlySet<string>): string {
  if (set.size === 0) return EMPTY_MASK;
  let hasAny = false;
  let mask = "";
  for (let i = 0; i < dayKeys.length; i += 1) {
    if (set.has(dayKeys[i])) {
      hasAny = true;
      mask += "1";
    } else {
      mask += "0";
    }
  }
  return hasAny ? mask : EMPTY_MASK;
}

type CalendarStageProps = {
  currentMonth: Dayjs;
  visibleMonth?: Dayjs;
  weeks: Dayjs[][];
  selectedWeek: Dayjs[];
  selectedDate: Dayjs;
  displayMode: "week" | "month";
  navigationDirection: 1 | -1;
  onSelectDate: (date: Dayjs) => void;
  onSelectCompetition?: (event: CompetitionEvent) => void;
  onSelectWorkout?: (workout: PlanWorkout, date: Dayjs) => void;
  onSelectActivity?: (activity: Activity, date: Dayjs) => void;
  onMoveWorkout?: (workout: PlanWorkout, targetDate: string) => void;
  getMoveWorkout?: (workout: PlanWorkout) => PlanWorkout | undefined;
  scrollAnchor?: Dayjs | null;
  scrollRequest?: number;
  onScrollMonth?: (direction: 1 | -1, fromMonth?: string) => void;
  onScrollWeek?: SyncCalendarWeek;
  onVisibleMonth?: (month: string) => void;
  onCreateOnDate?: (kind: CalendarCreateKind, date: Dayjs) => void;
  createWorkoutOnly?: boolean;
  onRequestMove?: (workout: PlanWorkout, trigger?: HTMLElement | null) => void;
  presentWorkout?: (workout: PlanWorkout) => CalendarWorkoutPresentation;
  onPrev: () => void;
  onNext: () => void;
  activitiesByDate: Record<string, Activity[]>;
  workoutsByDate: Record<string, PlanWorkout[]>;
  competitionEventsByDate: Record<string, CompetitionEvent[]>;
  tssByDate?: Record<string, number>;
  range?: {
    startOfWeek: Dayjs;
    end: Dayjs;
  } | null;
  planEndDate?: Dayjs;
  className?: string;
  scrollMaxHeight?: React.CSSProperties["maxHeight"];
  /** Show an 8th column on desktop summarizing each week's load, duration, distance, and sessions */
  showWeekSummary?: boolean;
};

const stageVariants = {
  initial: (direction: 1 | -1) => ({
    opacity: 0,
    x: direction > 0 ? 20 : -20,
  }),
  animate: {
    opacity: 1,
    x: 0,
  },
  exit: (direction: 1 | -1) => ({
    opacity: 0,
    x: direction > 0 ? -20 : 20,
  }),
};

export function CalendarStage({
  scrollMaxHeight = SCROLL_WINDOW_WEEKS * 176 - 4,
  currentMonth,
  visibleMonth = currentMonth,
  weeks,
  selectedWeek,
  selectedDate,
  displayMode,
  navigationDirection,
  onSelectDate,
  onSelectCompetition,
  onSelectWorkout,
  onSelectActivity,
  onMoveWorkout,
  getMoveWorkout,
  scrollAnchor,
  scrollRequest,
  onScrollMonth,
  onScrollWeek,
  onVisibleMonth,
  onCreateOnDate,
  createWorkoutOnly,
  onRequestMove,
  presentWorkout,
  onPrev,
  onNext,
  activitiesByDate,
  workoutsByDate,
  competitionEventsByDate,
  tssByDate,
  className,
  showWeekSummary = false,
}: CalendarStageProps) {
  const locale = useLocale();
  const weekStartsOn = useCalendarWeekStartsOn();
  const t = useTranslations("CalendarExperience");
  const u = useTranslations();
  const tMove = useTranslations("CalendarMove");
  const touchStartRef = React.useRef<{ x: number; y: number } | null>(null);
  const [highlightedCompetitionId, setHighlightedCompetitionId] =
    React.useState<string | null>(null);
  const [dragged, setDragged] = React.useState<{
    date: string;
    workout: PlanWorkout;
  } | null>(null);
  const draggedDate = dragged?.date;
  const [hoveredDropDate, setHoveredDropDate] = React.useState<string | null>(
    null,
  );
  const { cardDensity, highlightedDates, pendingBatch } =
    useCoachWorkspaceBridge();
  const coachPanel = useCoachPanel();

  // Multi-day mouse drag-select state (blank area of day cells)
  const [dragSelectAnchor, setDragSelectAnchor] = React.useState<string | null>(
    null,
  );
  const [dragSelectCurrent, setDragSelectCurrent] = React.useState<
    string | null
  >(null);
  const [isPointerDraggingRange, setIsPointerDraggingRange] =
    React.useState(false);

  const suppressNextClickRef = React.useRef(false);

  React.useEffect(() => {
    if (!isPointerDraggingRange) return;
    const handlePointerUp = () => {
      if (
        dragSelectAnchor &&
        dragSelectCurrent &&
        dragSelectAnchor !== dragSelectCurrent
      ) {
        suppressNextClickRef.current = true;
        setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 120);
      }
      setIsPointerDraggingRange(false);
    };
    window.addEventListener("pointerup", handlePointerUp);
    return () => window.removeEventListener("pointerup", handlePointerUp);
  }, [dragSelectAnchor, dragSelectCurrent, isPointerDraggingRange]);

  React.useEffect(() => {
    if (!dragSelectAnchor) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDragSelectAnchor(null);
        setDragSelectCurrent(null);
        setIsPointerDraggingRange(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [dragSelectAnchor]);

  const selectedRangeDates = React.useMemo(() => {
    if (!dragSelectAnchor || !dragSelectCurrent) return [] as string[];
    const a = dayjs(dragSelectAnchor);
    const b = dayjs(dragSelectCurrent);
    if (!a.isValid() || !b.isValid()) return [];
    const start = a.isBefore(b) ? a : b;
    const end = a.isBefore(b) ? b : a;
    const out: string[] = [];
    let cursor = start;
    while (cursor.isSame(end, "day") || cursor.isBefore(end, "day")) {
      out.push(cursor.format("YYYY-MM-DD"));
      cursor = cursor.add(1, "day");
      if (out.length >= 42) break;
    }
    return out;
  }, [dragSelectAnchor, dragSelectCurrent]);

  const selectedRangeSet = React.useMemo(
    () => new Set(selectedRangeDates),
    [selectedRangeDates],
  );
  const highlightedDateSet = React.useMemo(
    () => new Set(highlightedDates),
    [highlightedDates],
  );
  const pendingChangesByDate = React.useMemo(() => {
    const map: Record<string, PendingCalendarChange[]> = {};
    for (const item of pendingBatch?.items ?? []) {
      if (!map[item.date]) map[item.date] = [];
      map[item.date].push(item);
    }
    return map;
  }, [pendingBatch]);

  const desktopScroll = Boolean(onScrollMonth);
  const markerRangeStart = React.useMemo(
    () =>
      desktopScroll
        ? currentMonth
            .startOf("month")
            .subtract(12, "week")
            .format("YYYY-MM-DD")
        : (weeks[0]?.[0] ?? currentMonth.startOf("month"))
            .subtract(42, "day")
            .format("YYYY-MM-DD"),
    [currentMonth, desktopScroll, weeks],
  );
  const markerRangeEnd = React.useMemo(
    () =>
      desktopScroll
        ? currentMonth.endOf("month").add(14, "week").format("YYYY-MM-DD")
        : (weeks[weeks.length - 1]?.[6] ?? currentMonth.endOf("month"))
            .add(42, "day")
            .format("YYYY-MM-DD"),
    [currentMonth, desktopScroll, weeks],
  );
  const { data: dayMarkers = [] } = useCalendarDayMarkers(
    markerRangeStart,
    markerRangeEnd,
    true,
  );
  const batchMarkerMutation = useBatchUpsertCalendarDayMarkers();
  const markersByDate = React.useMemo(() => {
    const map: Record<string, CalendarDayMarker> = {};
    for (const m of dayMarkers) {
      map[m.date] = m;
    }
    return map;
  }, [dayMarkers]);

  const applyMarkerToDates = React.useCallback(
    (dates: string[], type: CalendarDayMarkerType | null) => {
      if (dates.length === 0) return;
      batchMarkerMutation.mutate(
        { dates, type },
        {
          onSuccess: () => {
            setDragSelectAnchor(null);
            setDragSelectCurrent(null);
            setIsPointerDraggingRange(false);
            toast.success(
              t(
                type === null
                  ? "interactions.markersCleared"
                  : "interactions.markersUpdated",
                { count: dates.length },
              ),
            );
          },
        },
      );
    },
    [batchMarkerMutation, t],
  );

  const askCoachForDates = React.useCallback(
    (dates: string[]) => {
      if (dates.length === 0) return;
      const rangeText =
        dates.length === 1
          ? dates[0]
          : `${dates[0]} – ${dates[dates.length - 1]}`;
      const prompt = t("interactions.coachRangePrompt", { range: rangeText });
      coachPanel.openWithPrompt({ prompt });
      setDragSelectAnchor(null);
      setDragSelectCurrent(null);
    },
    [coachPanel, t],
  );

  const [scheduleDialog, setScheduleDialog] =
    React.useState<CalendarScheduleItemDialogState | null>(null);

  const openMarkerDialogForDates = React.useCallback(
    (
      dates: string[],
      type: ScheduleDialogMarkerType,
      mode: "create" | "edit" = "create",
      note?: string,
    ) => {
      if (dates.length === 0) return;
      const sorted = [...dates].sort();
      setScheduleDialog({
        open: true,
        mode,
        type,
        startDate: sorted[0],
        endDate: sorted[sorted.length - 1],
        note,
      });
      setDragSelectAnchor(null);
      setDragSelectCurrent(null);
      setIsPointerDraggingRange(false);
    },
    [],
  );

  const askCoachForActivity = React.useCallback(
    (activity: Activity) => {
      const label = activity.activityName || t("interactions.activityFallback");
      coachPanel.openWithPrompt({
        prompt: t("interactions.coachActivityPrompt", { name: label }),
      });
    },
    [coachPanel, t],
  );

  const queryClient = useQueryClient();

  const handleDeleteActivity = React.useCallback(
    async (activity: Activity) => {
      const targetId = activity.hashId || String(activity.id);
      if (!targetId) return;
      try {
        const deleted = await deleteActivity(targetId);
        if (!deleted) {
          toast.error(t("interactions.activityDeleteFailed"));
          return;
        }
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["activities"] }),
          queryClient.invalidateQueries({ queryKey: ["calendar"] }),
          queryClient.invalidateQueries({ queryKey: ["pmc"] }),
        ]);
        toast.success(t("interactions.activityDeleted"));
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : t("interactions.activityDeleteFailed"),
        );
      }
    },
    [queryClient, t],
  );

  const today = calendarToday();
  const monthStart = weeks[0]?.[0];
  const monthStartKey = monthStart?.format("YYYY-MM-DD");
  const anchorDay = scrollAnchor
    ? startOfCalendarWeek(scrollAnchor, weekStartsOn)
    : monthStart;
  const anchor = anchorDay?.format("YYYY-MM-DD");

  // Decoupled infinite-scroll week window: grows smoothly without trimming top rows
  // during active scrolling, resets immediately on explicit jumps (scrollRequest),
  // and reclaims distant weeks only when scrolling is completely idle.
  const [windowState, setWindowState] = React.useState<{
    scrollRequest: number | undefined;
    weekStartsOn: 0 | 1;
    window: CalendarWeekWindow | null;
  }>(() => ({
    scrollRequest,
    weekStartsOn,
    window: monthStartKey
      ? createInitialWeekWindow(monthStartKey, weeks.length)
      : null,
  }));

  const effectiveWindow = React.useMemo<CalendarWeekWindow | null>(() => {
    if (!desktopScroll || !monthStartKey) return null;
    const isFreshJump =
      windowState.window === null ||
      windowState.scrollRequest !== scrollRequest ||
      windowState.weekStartsOn !== weekStartsOn;
    const base = isFreshJump
      ? createInitialWeekWindow(monthStartKey, weeks.length)
      : windowState.window!;
    return anchor ? ensureAnchorInWindow(base, anchor) : base;
  }, [
    anchor,
    desktopScroll,
    monthStartKey,
    scrollRequest,
    weekStartsOn,
    weeks.length,
    windowState,
  ]);

  const effectiveWindowRef = React.useRef<CalendarWeekWindow | null>(
    effectiveWindow,
  );
  effectiveWindowRef.current = effectiveWindow;

  const extendWindowAfter = React.useCallback(() => {
    setWindowState((prev) => {
      const base =
        prev.scrollRequest === scrollRequest &&
        prev.weekStartsOn === weekStartsOn &&
        prev.window
          ? prev.window
          : effectiveWindowRef.current;
      if (!base) return prev;
      return {
        scrollRequest,
        weekStartsOn,
        window: extendWeekWindowAfter(base),
      };
    });
  }, [scrollRequest, weekStartsOn]);

  const extendWindowBefore = React.useCallback(() => {
    setWindowState((prev) => {
      const base =
        prev.scrollRequest === scrollRequest &&
        prev.weekStartsOn === weekStartsOn &&
        prev.window
          ? prev.window
          : effectiveWindowRef.current;
      if (!base) return prev;
      return {
        scrollRequest,
        weekStartsOn,
        window: extendWeekWindowBefore(base),
      };
    });
  }, [scrollRequest, weekStartsOn]);

  const trimWindowAround = React.useCallback(
    (visibleStartWeek: string, visibleEndWeek: string) => {
      setWindowState((prev) => {
        const base =
          prev.scrollRequest === scrollRequest &&
          prev.weekStartsOn === weekStartsOn &&
          prev.window
            ? prev.window
            : effectiveWindowRef.current;
        if (!base) return prev;
        const trimmed = trimWeekWindowAround(
          base,
          visibleStartWeek,
          visibleEndWeek,
        );
        if (trimmed === base && prev.window === base) return prev;
        return {
          scrollRequest,
          weekStartsOn,
          window: trimmed,
        };
      });
    },
    [scrollRequest, weekStartsOn],
  );

  const windowActions = React.useMemo<CalendarScrollWindowActions | undefined>(
    () =>
      desktopScroll && effectiveWindow
        ? {
            extendAfter: extendWindowAfter,
            extendBefore: extendWindowBefore,
            trimAround: trimWindowAround,
            needsTrim:
              countWindowWeeks(effectiveWindow) > CALENDAR_WINDOW_MAX_WEEKS,
            windowSignature: `${effectiveWindow.start}:${effectiveWindow.end}`,
          }
        : undefined,
    [
      desktopScroll,
      effectiveWindow,
      extendWindowAfter,
      extendWindowBefore,
      trimWindowAround,
    ],
  );

  const navigate: NavigateCalendar = (direction, unit, fromMonth) => {
    if (unit === "month") {
      onScrollMonth?.(direction, fromMonth);
      return;
    }
    if (!anchorDay) return;
    const nextWeek = anchorDay.add(direction, "week");
    onScrollWeek?.(
      nextWeek.format("YYYY-MM-DD"),
      nextWeek.add(6, "day").format("YYYY-MM"),
    );
  };
  const scroll = useCalendarWeekScroll(
    desktopScroll ? anchor : undefined,
    visibleMonth.format("YYYY-MM"),
    desktopScroll ? navigate : undefined,
    onScrollWeek,
    onVisibleMonth,
    Boolean(draggedDate),
    scrollRequest,
    windowActions,
  );
  const endDrag = React.useCallback(() => {
    setDragged(null);
    setHoveredDropDate(null);
  }, []);

  const weekdayLabels = React.useMemo(
    () => calendarWeekdayLabels(locale, weekStartsOn),
    [locale, weekStartsOn],
  );

  const weekCacheRef = React.useRef<Map<string, CachedWeekEntry>>(new Map());
  const getCachedWeekEntry = React.useCallback(
    (weekStartYmd: string, dayjsLocale: string): CachedWeekEntry => {
      const cacheKey = `${dayjsLocale}:${weekStartYmd}`;
      const existing = weekCacheRef.current.get(cacheKey);
      if (existing) return existing;
      const start = dayjs(weekStartYmd).locale(dayjsLocale);
      const week = Array.from({ length: 7 }, (_, index) =>
        start.add(index, "day"),
      );
      const dayKeys = week.map((date) => date.format("YYYY-MM-DD"));
      const entry: CachedWeekEntry = { week, dayKeys };
      weekCacheRef.current.set(cacheKey, entry);
      return entry;
    },
    [],
  );

  const visibleWeeks = displayMode === "week" ? [selectedWeek] : weeks;
  const bufferedWeekEntries = React.useMemo<CachedWeekEntry[]>(() => {
    if (!desktopScroll || !monthStart || !effectiveWindow) return [];
    const dayjsLocale = monthStart.locale();
    const total = countWindowWeeks(effectiveWindow);
    const startKeys: string[] = [];
    for (let index = 0; index < total; index += 1) {
      startKeys.push(addWeeksYmd(effectiveWindow.start, index));
    }
    if (draggedDate) {
      const sourceYmd = startOfCalendarWeek(
        dayjs(draggedDate).locale(dayjsLocale),
        weekStartsOn,
      ).format("YYYY-MM-DD");
      if (diffWeeksYmd(sourceYmd, effectiveWindow.start) > 0) {
        startKeys.unshift(sourceYmd);
      } else if (diffWeeksYmd(effectiveWindow.end, sourceYmd) > 0) {
        startKeys.push(sourceYmd);
      }
    }
    const entries = startKeys.map((startKey) =>
      getCachedWeekEntry(startKey, dayjsLocale),
    );
    if (weekCacheRef.current.size > 200) {
      const keep = new Set(
        startKeys.map((startKey) => `${dayjsLocale}:${startKey}`),
      );
      for (const cacheKey of weekCacheRef.current.keys()) {
        if (!keep.has(cacheKey)) {
          weekCacheRef.current.delete(cacheKey);
        }
      }
    }
    return entries;
  }, [
    desktopScroll,
    draggedDate,
    effectiveWindow,
    getCachedWeekEntry,
    monthStart,
    weekStartsOn,
  ]);

  const visibleWeekEntries = React.useMemo<CachedWeekEntry[]>(
    () =>
      visibleWeeks.map((week) => ({
        week,
        dayKeys: week.map((date) => date.format("YYYY-MM-DD")),
      })),
    [visibleWeeks],
  );

  const contentKey =
    displayMode === "week"
      ? `${displayMode}-${selectedWeek[0]?.format("YYYY-MM-DD")}`
      : `${displayMode}-${currentMonth.format("YYYY-MM")}`;

  const selectedDateKey = selectedDate.format("YYYY-MM-DD");
  const hasMultiDayRange = selectedRangeDates.length > 1;

  const rowActionsRef = React.useRef<CalendarWeekRowActions>(null!);
  rowActionsRef.current = {
    onSelectDate: (date) => {
      if (suppressNextClickRef.current) return false;
      setDragSelectAnchor(null);
      setDragSelectCurrent(null);
      onSelectDate(date);
      return true;
    },
    onSelectCompetition,
    onSelectWorkout,
    onSelectActivity,
    getMoveWorkout,
    onCreateOnDate,
    onRequestMove,
    onPointerDownCell: (cellDateKey) => {
      setDragSelectAnchor(cellDateKey);
      setDragSelectCurrent(cellDateKey);
      setIsPointerDraggingRange(true);
    },
    onPointerEnterCell: (cellDateKey) => {
      if (isPointerDraggingRange) {
        setDragSelectCurrent(cellDateKey);
      }
    },
    onSetMarker: (cellDateKey, markerType) => {
      const targetDates =
        selectedRangeDates.length > 1 && selectedRangeSet.has(cellDateKey)
          ? selectedRangeDates
          : [cellDateKey];
      if (markerType === null) {
        applyMarkerToDates(targetDates, null);
      } else {
        openMarkerDialogForDates(
          targetDates,
          markerType === "AVAILABILITY" ? "NOTE" : markerType,
          "create",
        );
      }
    },
    onEditMarker: (cellDateKey, marker) => {
      openMarkerDialogForDates(
        [cellDateKey],
        marker.type === "AVAILABILITY" ? "NOTE" : marker.type,
        "edit",
        marker.note ?? undefined,
      );
    },
    onDeleteMarker: (cellDateKey) => {
      applyMarkerToDates([cellDateKey], null);
    },
    onAskCoach: (cellDateKey) => {
      const targetDates =
        selectedRangeDates.length > 1 && selectedRangeSet.has(cellDateKey)
          ? selectedRangeDates
          : [cellDateKey];
      askCoachForDates(targetDates);
    },
    onAskCoachActivity: askCoachForActivity,
    onDeleteActivity: (act) => void handleDeleteActivity(act),
    onHoverCompetition: setHighlightedCompetitionId,
    onStartDrag: (dateKey, workout) => setDragged({ date: dateKey, workout }),
    onHoverDrop: (dateKey) => setHoveredDropDate(dateKey),
    onLeaveDrop: (dateKey) =>
      setHoveredDropDate((current) => (current === dateKey ? null : current)),
    onDropWorkout: (dateKey, id) => {
      endDrag();
      if (dragged?.workout.id !== id) return;
      const reason = calendarWorkoutDropRejection(dragged.workout);
      if (reason) toast.info(tMove(reason));
      else if (canDropCalendarWorkout(dragged.workout, dateKey))
        onMoveWorkout?.(dragged.workout, dateKey);
    },
    onOpenMarkerSegment: (segment: CalendarMarkerSegment) => {
      openMarkerDialogForDates(
        resolveEditableMarkerRange(
          segment.fullStartDate,
          segment.fullEndDate,
          segment.segmentStartDate,
        ),
        segment.type === "AVAILABILITY" ? "NOTE" : segment.type,
        "edit",
        segment.note ?? undefined,
      );
    },
  };

  const renderRows = (entries: CachedWeekEntry[]) =>
    entries.map(({ week, dayKeys }, weekIndex) => {
      const weekStartKey = dayKeys[0];
      const weekEndKey = dayKeys[dayKeys.length - 1];
      const selectedDateInWeek =
        weekStartKey &&
        weekEndKey &&
        selectedDateKey >= weekStartKey &&
        selectedDateKey <= weekEndKey
          ? selectedDateKey
          : null;
      const hoveredDropDateInWeek =
        hoveredDropDate &&
        weekStartKey &&
        weekEndKey &&
        hoveredDropDate >= weekStartKey &&
        hoveredDropDate <= weekEndKey
          ? hoveredDropDate
          : null;
      const selectedRangeMask = hasMultiDayRange
        ? buildDayMask(dayKeys, selectedRangeSet)
        : EMPTY_MASK;
      const highlightedMask = buildDayMask(dayKeys, highlightedDateSet);
      const highlightedCompetitionIdInWeek =
        highlightedCompetitionId &&
        dayKeys.some((key) =>
          (competitionEventsByDate[key] ?? []).some(
            (event) => event.id === highlightedCompetitionId,
          ),
        )
          ? highlightedCompetitionId
          : null;

      return (
        <CalendarWeekRow
          key={weekStartKey ?? weekIndex}
          week={week}
          dayKeys={dayKeys}
          today={today}
          selectedDateInWeek={selectedDateInWeek}
          selectedRangeMask={selectedRangeMask}
          selectedRangeCount={
            selectedRangeMask !== EMPTY_MASK ? selectedRangeDates.length : 1
          }
          highlightedMask={highlightedMask}
          highlightedCompetitionIdInWeek={highlightedCompetitionIdInWeek}
          dragged={dragged}
          hoveredDropDateInWeek={hoveredDropDateInWeek}
          cardDensity={cardDensity}
          showWeekSummary={showWeekSummary}
          desktopScroll={desktopScroll}
          locale={locale}
          createWorkoutOnly={createWorkoutOnly}
          canSelectCompetition={Boolean(onSelectCompetition)}
          canSelectWorkout={Boolean(onSelectWorkout)}
          canSelectActivity={Boolean(onSelectActivity)}
          canMoveWorkout={Boolean(onMoveWorkout)}
          canCreateOnDate={Boolean(onCreateOnDate)}
          canRequestMove={Boolean(onRequestMove)}
          hasGetMoveWorkout={Boolean(getMoveWorkout)}
          hasTssByDate={Boolean(tssByDate)}
          activitiesByDate={activitiesByDate}
          workoutsByDate={workoutsByDate}
          competitionEventsByDate={competitionEventsByDate}
          markersByDate={markersByDate}
          tssByDate={tssByDate}
          pendingChangesByDate={pendingChangesByDate}
          presentWorkout={presentWorkout}
          actionsRef={rowActionsRef}
        />
      );
    });

  return (
    <section
      onDragEnd={onMoveWorkout ? endDrag : undefined}
      data-calendar-dragging={dragged ? "" : undefined}
      className={cn(
        "@container/calendar-stage overflow-hidden rounded-surface bg-surface px-3 pb-3 pt-2 transition-colors md:px-3 md:pb-3",
        desktopScroll && "flex min-h-0 flex-1 flex-col",
        className,
      )}
    >
      {displayMode === "week" ? (
        <div className="mb-2 shrink-0 text-caption uppercase tracking-[0.22em] text-muted-foreground">
          {t("weekModeLabel")}
        </div>
      ) : null}

      <div
        data-calendar-weekday-header=""
        className={cn(
          "mb-2 h-6 shrink-0 items-center px-1 py-0",
          showWeekSummary
            ? "grid grid-cols-7 gap-1 md:grid-cols-[minmax(0,1fr)_104px] md:gap-2 @min-[900px]/calendar-stage:grid-cols-[minmax(0,1fr)_148px]"
            : "grid grid-cols-7 gap-1 md:gap-2",
        )}
      >
        {showWeekSummary ? (
          <>
            <div className="col-span-7 grid h-full grid-cols-7 items-center gap-1 md:col-span-1 md:gap-2">
              {weekdayLabels.map((label) => (
                <div
                  key={label}
                  className="flex h-full items-center justify-center text-center text-caption font-medium leading-none uppercase tracking-[0.14em] text-muted-foreground"
                >
                  {label}
                </div>
              ))}
            </div>
            <div className="hidden h-full items-center justify-center text-center text-caption font-medium leading-none uppercase tracking-[0.14em] text-muted-foreground md:flex">
              {u("dashboard.overview.groups.weeklySummary")}
            </div>
          </>
        ) : (
          weekdayLabels.map((label) => (
            <div
              key={label}
              className="flex h-full items-center justify-center text-center text-caption font-medium leading-none uppercase tracking-[0.14em] text-muted-foreground"
            >
              {label}
            </div>
          ))
        )}
      </div>

      <div
        ref={scroll.viewport}
        data-calendar-scroll={desktopScroll ? "" : undefined}
        role={desktopScroll ? "region" : undefined}
        aria-label={desktopScroll ? t("monthModeLabel") : undefined}
        tabIndex={desktopScroll ? 0 : undefined}
        className={cn(
          "touch-pan-y select-none",
          desktopScroll &&
            "relative min-h-0 flex-1 overscroll-contain [overflow-anchor:none] [scrollbar-width:none]",
          desktopScroll &&
            (draggedDate
              ? "overflow-hidden"
              : "overflow-y-auto overflow-x-hidden"),
        )}
        style={desktopScroll ? { maxHeight: scrollMaxHeight } : undefined}
        onKeyDown={desktopScroll ? scroll.browseWithKeyboard : undefined}
        onTouchStart={(event) => {
          const touch = event.touches[0];
          touchStartRef.current = { x: touch.clientX, y: touch.clientY };
        }}
        onTouchEnd={(event) => {
          if (!touchStartRef.current) return;
          const touch = event.changedTouches[0];
          const offsetX = touch.clientX - touchStartRef.current.x;
          const offsetY = touch.clientY - touchStartRef.current.y;
          touchStartRef.current = null;

          if (Math.abs(offsetX) < 42 || Math.abs(offsetX) < Math.abs(offsetY)) {
            return;
          }

          if (offsetX < 0) {
            onNext();
            return;
          }

          onPrev();
        }}
      >
        {desktopScroll ? (
          <div className="grid gap-1">{renderRows(bufferedWeekEntries)}</div>
        ) : (
          <AnimatePresence mode="wait" custom={navigationDirection}>
            <motion.div
              key={contentKey}
              custom={navigationDirection}
              variants={stageVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              transition={{ duration: 0.22, ease: "easeOut" }}
              className="space-y-1"
            >
              {renderRows(visibleWeekEntries)}
            </motion.div>
          </AnimatePresence>
        )}
      </div>
      {selectedRangeDates.length > 1 && !isPointerDraggingRange ? (
        <div className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 flex-wrap items-center gap-2 rounded-badge bg-popover px-3 py-2 text-caption shadow-popover">
          <span className="pr-1 font-semibold tabular-nums text-foreground">
            {t("interactions.selectedDays", {
              count: selectedRangeDates.length,
              from: selectedRangeDates[0].slice(5),
              to: selectedRangeDates[selectedRangeDates.length - 1].slice(5),
            })}
          </span>
          <button
            type="button"
            onClick={() => openMarkerDialogForDates(selectedRangeDates, "REST")}
            className={cn(
              "inline-flex items-center gap-1 rounded-badge px-3 py-1 text-caption font-medium transition-opacity hover:opacity-85",
              calendarMarkerColors.REST.surface,
            )}
          >
            <HugeIcon icon={Moon02Icon} className="size-3" />
            {u("CalendarSchedule.types.REST")}
          </button>
          <button
            type="button"
            onClick={() => openMarkerDialogForDates(selectedRangeDates, "SICK")}
            className={cn(
              "inline-flex items-center gap-1 rounded-badge px-3 py-1 text-caption font-medium transition-opacity hover:opacity-85",
              calendarMarkerColors.SICK.surface,
            )}
          >
            <HugeIcon icon={ThermometerIcon} className="size-3" />
            {u("CalendarSchedule.types.SICK")}
          </button>
          <button
            type="button"
            onClick={() =>
              openMarkerDialogForDates(selectedRangeDates, "INJURED")
            }
            className={cn(
              "inline-flex items-center gap-1 rounded-badge px-3 py-1 text-caption font-medium transition-opacity hover:opacity-85",
              calendarMarkerColors.INJURED.surface,
            )}
          >
            <HugeIcon icon={BandageIcon} className="size-3" />
            {u("CalendarSchedule.types.INJURED")}
          </button>
          <button
            type="button"
            onClick={() =>
              openMarkerDialogForDates(selectedRangeDates, "VACATION")
            }
            className={cn(
              "inline-flex items-center gap-1 rounded-badge px-3 py-1 text-caption font-medium transition-opacity hover:opacity-85",
              calendarMarkerColors.VACATION.surface,
            )}
          >
            <HugeIcon icon={TreePalmIcon} className="size-3" />
            {u("CalendarSchedule.types.VACATION")}
          </button>
          <button
            type="button"
            onClick={() => applyMarkerToDates(selectedRangeDates, null)}
            className="inline-flex items-center gap-1 rounded-badge bg-muted px-3 py-1 text-caption font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <HugeIcon icon={EraserIcon} className="size-3" />
            {u("ActivityDetail.sessionRpe.clear")}
          </button>
          <button
            type="button"
            onClick={() => askCoachForDates(selectedRangeDates)}
            className="inline-flex items-center gap-1 rounded-badge bg-primary px-3 py-1 text-caption font-medium text-primary-foreground transition-opacity hover:opacity-90"
          >
            <HugeIcon icon={BubbleChatIcon} className="size-3" />
            {t("interactions.askCoach")}
          </button>
          <button
            type="button"
            aria-label={t("interactions.cancelSelection")}
            onClick={() => {
              setDragSelectAnchor(null);
              setDragSelectCurrent(null);
            }}
            className="ml-1 rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <HugeIcon icon={Cancel01Icon} className="size-3.5" />
          </button>
        </div>
      ) : null}
      <CalendarScheduleItemDialog
        state={scheduleDialog}
        onClose={() => setScheduleDialog(null)}
      />
    </section>
  );
}
