"use client";

import React from "react";
import dayjs, { type Dayjs } from "dayjs";
import { AnimatePresence, motion } from "framer-motion";
import {
  Bandage,
  Eraser,
  Moon,
  Palmtree,
  Sparkles,
  Thermometer,
  X,
} from "lucide-react";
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
import { cn } from "@/lib/utils";
import { calendarWeekLabel } from "@/lib/calendar-week-label";
import { useCalendarWeekStartsOn } from "@/lib/calendar-week-start";
import { startOfCalendarWeek } from "./utils";
import {
  CalendarDayButton,
  DAY_MARKER_META,
  type CalendarWorkoutPresentation,
} from "./CalendarDayButton";
import {
  calendarToday,
  calendarWorkoutDropRejection,
} from "./calendar-move-model";
import {
  calendarDropAppearance,
  canDropCalendarWorkout,
} from "./calendar-workout-drop";
import type { CalendarCreateKind } from "./calendar-context-actions";
import {
  useCalendarWeekScroll,
  type NavigateCalendar,
  type SyncCalendarWeek,
} from "./use-calendar-week-scroll";
import type { CompetitionEvent } from "@/api/competition-events";
import {
  calendarCompetitionClassName,
  calendarCompetitionHighlightClassName,
  calendarMarkerColors,
} from "./calendar-colors";

import {
  calendarMonthDayLabel,
  calendarWeekdayLabels,
} from "./calendar-weekday-labels";
import {
  formatCalendarSummaryDistance,
  formatCalendarSummaryDuration,
  summarizeCalendarWeek,
} from "./calendar-week-summary";

type CompetitionSegment = {
  event: CompetitionEvent;
  startColumn: number;
  span: number;
  lane: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
};

const SCROLL_WINDOW_WEEKS = 6;

function buildCompetitionSegments(
  week: Dayjs[],
  eventsByDate: Record<string, CompetitionEvent[]>,
): CompetitionSegment[] {
  const weekStart = week[0]?.startOf("day");
  const weekEnd = week[6]?.startOf("day");
  if (!weekStart || !weekEnd) return [];

  const uniqueEvents = new Map<string, CompetitionEvent>();
  for (const date of week) {
    for (const event of eventsByDate[date.format("YYYY-MM-DD")] ?? []) {
      uniqueEvents.set(event.id, event);
    }
  }

  const pending = [...uniqueEvents.values()]
    .map((event) => {
      const eventStart = dayjs(event.startDate).startOf("day");
      const eventEnd = dayjs(event.endDate || event.startDate).startOf("day");
      const segmentStart = eventStart.isBefore(weekStart)
        ? weekStart
        : eventStart;
      const segmentEnd = eventEnd.isAfter(weekEnd) ? weekEnd : eventEnd;
      const startColumn = segmentStart.diff(weekStart, "day");
      const endColumn = segmentEnd.diff(weekStart, "day");
      return {
        event,
        startColumn,
        span: endColumn - startColumn + 1,
        lane: 0,
        continuesBefore: eventStart.isBefore(weekStart),
        continuesAfter: eventEnd.isAfter(weekEnd),
      };
    })
    .filter((segment) => segment.span > 0)
    .sort((a, b) => a.startColumn - b.startColumn || b.span - a.span);

  const laneEndColumns: number[] = [];
  for (const segment of pending) {
    const lane = laneEndColumns.findIndex(
      (endColumn) => endColumn < segment.startColumn,
    );
    segment.lane = lane === -1 ? laneEndColumns.length : lane;
    laneEndColumns[segment.lane] = segment.startColumn + segment.span - 1;
  }
  return pending;
}

type MarkerSegment = {
  key: string;
  type: CalendarDayMarkerType;
  note: string | null;
  startColumn: number;
  span: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
  fullStartDate: string;
  fullEndDate: string;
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

function sameMarkerSignature(
  a: CalendarDayMarker | undefined,
  b: CalendarDayMarker | undefined,
): boolean {
  if (!a || !b) return false;
  return a.type === b.type && (a.note ?? "") === (b.note ?? "");
}

function buildMarkerSegments(
  week: Dayjs[],
  markersByDate: Record<string, CalendarDayMarker>,
): MarkerSegment[] {
  const segments: MarkerSegment[] = [];
  let col = 0;
  while (col < week.length) {
    const startDay = week[col];
    const startKey = startDay.format("YYYY-MM-DD");
    const marker = markersByDate[startKey];
    if (!marker) {
      col += 1;
      continue;
    }
    let endCol = col;
    while (endCol + 1 < week.length) {
      const nextKey = week[endCol + 1].format("YYYY-MM-DD");
      if (!sameMarkerSignature(marker, markersByDate[nextKey])) break;
      endCol += 1;
    }

    const prevKey = startDay.subtract(1, "day").format("YYYY-MM-DD");
    const continuesBefore = sameMarkerSignature(marker, markersByDate[prevKey]);
    const nextAfterKey = week[endCol].add(1, "day").format("YYYY-MM-DD");
    const continuesAfter = sameMarkerSignature(
      marker,
      markersByDate[nextAfterKey],
    );

    let fullStart = startDay;
    for (let i = 0; i < 60; i++) {
      const candidate = fullStart.subtract(1, "day");
      if (
        !sameMarkerSignature(
          marker,
          markersByDate[candidate.format("YYYY-MM-DD")],
        )
      ) {
        break;
      }
      fullStart = candidate;
    }
    let fullEnd = week[endCol];
    for (let i = 0; i < 60; i++) {
      const candidate = fullEnd.add(1, "day");
      if (
        !sameMarkerSignature(
          marker,
          markersByDate[candidate.format("YYYY-MM-DD")],
        )
      ) {
        break;
      }
      fullEnd = candidate;
    }

    segments.push({
      key: `${startKey}-${marker.type}-${col}`,
      type: marker.type,
      note: marker.note ?? null,
      startColumn: col,
      span: endCol - col + 1,
      continuesBefore,
      continuesAfter,
      fullStartDate: fullStart.format("YYYY-MM-DD"),
      fullEndDate: fullEnd.format("YYYY-MM-DD"),
    });
    col = endCol + 1;
  }
  return segments;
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
  onAdjustSchedule?: (date: Dayjs) => void;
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
  onAdjustSchedule,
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
  const tCompetition = useTranslations("CompetitionEvents");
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

  const markerRangeStart = React.useMemo(
    () =>
      (weeks[0]?.[0] ?? currentMonth.startOf("month"))
        .subtract(42, "day")
        .format("YYYY-MM-DD"),
    [currentMonth, weeks],
  );
  const markerRangeEnd = React.useMemo(
    () =>
      (weeks[weeks.length - 1]?.[6] ?? currentMonth.endOf("month"))
        .add(42, "day")
        .format("YYYY-MM-DD"),
    [currentMonth, weeks],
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
        await deleteActivity(targetId);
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
  const desktopScroll = Boolean(onScrollMonth);
  const monthStart = weeks[0]?.[0];
  const anchorDay = scrollAnchor
    ? startOfCalendarWeek(scrollAnchor, weekStartsOn)
    : monthStart;
  const anchor = anchorDay?.format("YYYY-MM-DD");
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
  );
  const endDrag = () => {
    setDragged(null);
    setHoveredDropDate(null);
  };

  const weekdayLabels = React.useMemo(
    () => calendarWeekdayLabels(locale, weekStartsOn),
    [locale, weekStartsOn],
  );

  const visibleWeeks = displayMode === "week" ? [selectedWeek] : weeks;
  const bufferedWeeks = React.useMemo(() => {
    if (!desktopScroll || !monthStart) return [];
    const span = 8;
    const first = monthStart.subtract(span, "week");
    const total = weeks.length + span * 2;
    const starts = Array.from({ length: total }, (_, index) =>
      first.add(index, "week"),
    );
    if (draggedDate) {
      const source = startOfCalendarWeek(
        dayjs(draggedDate).locale(monthStart.locale()),
        weekStartsOn,
      );
      if (source.isBefore(starts[0], "day")) starts.unshift(source);
      if (source.isAfter(starts[starts.length - 1], "day")) starts.push(source);
    }
    return starts.map((start) =>
      Array.from({ length: 7 }, (_, index) => start.add(index, "day")),
    );
  }, [desktopScroll, draggedDate, monthStart, weekStartsOn, weeks.length]);
  const contentKey =
    displayMode === "week"
      ? `${displayMode}-${selectedWeek[0]?.format("YYYY-MM-DD")}`
      : `${displayMode}-${currentMonth.format("YYYY-MM")}`;

  const renderWeekSummary = (week: Dayjs[]) => {
    const {
      totalLoad,
      totalDurationSec,
      totalDistanceMeters,
      completedCount,
      plannedCount,
      plannedLoad,
      plannedDurationSec,
      plannedDistanceMeters,
      sportCounts,
    } = summarizeCalendarWeek(
      week.map((date) => date.format("YYYY-MM-DD")),
      activitiesByDate,
      workoutsByDate,
      tssByDate,
    );
    const durationText = formatCalendarSummaryDuration(totalDurationSec);
    const distanceText = formatCalendarSummaryDistance(totalDistanceMeters);

    const sportChips = [
      sportCounts.RUN
        ? { label: t("sportLabels.run"), count: sportCounts.RUN }
        : null,
      sportCounts.CYCLING
        ? { label: t("sportLabels.cycling"), count: sportCounts.CYCLING }
        : null,
      sportCounts.SWIM
        ? { label: t("sportLabels.swim"), count: sportCounts.SWIM }
        : null,
      sportCounts.STRENGTH
        ? { label: t("sportLabels.strength"), count: sportCounts.STRENGTH }
        : null,
    ].filter(Boolean) as Array<{ label: string; count: number }>;

    const hasAny = completedCount > 0 || plannedCount > 0 || totalLoad > 0;

    /**
     * Week summary column responsive tiers (driven by `@container/week-summary`
     * inside an adaptive 104px -> 148px 8th column on `@container/calendar-stage`):
     * - Full (`>= 112px` content width): `actual / planned` inline on single
     *   truncated lines (`tabular-nums`, right-aligned) with `linkedOnlyNote`.
     * - Compact (`< 112px` content width, e.g. 1280/1440px with Coach Side Panel):
     *   labels stay `shrink-0 whitespace-nowrap`, actual values stay on one
     *   truncated line while `/ planned` moves into the native `title` tooltip.
     */
    const plannedDurationText = formatCalendarSummaryDuration(plannedDurationSec);
    const plannedDistanceText = formatCalendarSummaryDistance(plannedDistanceMeters);
    const durationFullText =
      plannedCount > 0 ? `${durationText} / ${plannedDurationText}` : durationText;
    const distanceFullText =
      plannedCount > 0 ? `${distanceText} / ${plannedDistanceText}` : distanceText;

    return (
      <div
        data-calendar-week-summary=""
        className="@container/week-summary hidden min-w-0 flex-col gap-2 overflow-hidden rounded-card bg-card p-2 text-caption shadow-card dark:bg-surface-strong/85 md:flex @min-[900px]/calendar-stage:gap-3 @min-[900px]/calendar-stage:p-3"
      >
        <div className="flex min-w-0 flex-col gap-1">
          <div className="truncate text-caption font-medium tabular-nums text-foreground">
            {calendarWeekLabel(week.find((date) => date.day() === 1) ?? week[0])}
          </div>
          <div
            title={t("linkedOnlyNote")}
            className="truncate text-caption text-muted-foreground"
          >
            {t("linkedOnlyNote")}
          </div>
        </div>
        <div
          title={
            plannedLoad > 0
              ? `${Math.round(totalLoad)} / ${Math.round(plannedLoad)}`
              : `${Math.round(totalLoad)}`
          }
          className="flex min-w-0 items-baseline justify-between gap-1"
        >
          <span className="shrink-0 whitespace-nowrap text-caption font-medium text-muted-foreground">
            {u("PlanSummary.weekly")}
          </span>
          <span className="min-w-0 truncate text-right text-body font-semibold tabular-nums text-foreground">
            {Math.round(totalLoad)}
            {plannedLoad > 0 ? (
              <span className="text-caption font-normal text-muted-foreground">
                /{Math.round(plannedLoad)}
              </span>
            ) : null}
          </span>
        </div>

        {hasAny ? (
          <div className="space-y-1">
            <div
              title={durationFullText}
              className="flex min-w-0 items-center justify-between gap-1 text-muted-foreground"
            >
              <span className="shrink-0 whitespace-nowrap">
                {u("WeekSummaryCell.duration")}
              </span>
              <span className="min-w-0 truncate text-right font-medium tabular-nums text-foreground">
                {durationText}
                {plannedCount > 0 ? (
                  <span className="hidden @min-[112px]/week-summary:inline">
                    {` / ${plannedDurationText}`}
                  </span>
                ) : null}
              </span>
            </div>
            <div
              title={distanceFullText}
              className="flex min-w-0 items-center justify-between gap-1 text-muted-foreground"
            >
              <span className="shrink-0 whitespace-nowrap">
                {u("WeekSummaryCell.distance")}
              </span>
              <span className="min-w-0 truncate text-right font-medium tabular-nums text-foreground">
                {distanceText}
                {plannedCount > 0 ? (
                  <span className="hidden @min-[112px]/week-summary:inline">
                    {` / ${plannedDistanceText}`}
                  </span>
                ) : null}
              </span>
            </div>
            <div className="flex min-w-0 items-center justify-between gap-1 text-muted-foreground">
              <span className="shrink-0 whitespace-nowrap">
                {u("WeekSummaryCell.count")}
              </span>
              <span className="min-w-0 truncate text-right font-medium tabular-nums text-foreground">
                {completedCount}
                {plannedCount > 0 ? `/${plannedCount}` : ""}
              </span>
            </div>
          </div>
        ) : (
          <div className="my-auto text-center text-caption text-muted-foreground">
            {t("interactions.noWeekActivity")}
          </div>
        )}

        {sportChips.length > 0 ? (
          <div className="mt-1 flex flex-wrap gap-1 @min-[112px]/week-summary:mt-2">
            {sportChips.map((chip) => (
              <span
                key={chip.label}
                className={cn(
                  "inline-flex items-center whitespace-nowrap rounded-badge px-1 py-1 text-caption font-medium tabular-nums leading-none @min-[112px]/week-summary:px-2",
                  "text-muted-foreground",
                )}
              >
                {chip.label}
                {chip.count}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    );
  };

  const renderRows = (shownWeeks: Dayjs[][]) =>
    shownWeeks.map((week, weekIndex) => {
      const competitionSegments = buildCompetitionSegments(
        week,
        competitionEventsByDate,
      );
      const markerSegments = buildMarkerSegments(week, markersByDate);
      const maxCompetitionLanes = competitionSegments.reduce(
        (max, segment) => Math.max(max, segment.lane + 1),
        0,
      );
      const weekDaysBlock = (
        <div className="relative min-w-0">
          <div className="grid grid-cols-7 gap-1 md:gap-2">
            {week.map((date, columnIndex) => {
              const key = date.format("YYYY-MM-DD");
              const dropAppearance = calendarDropAppearance(
                dragged?.workout,
                key,
                hoveredDropDate === key,
              );
              const dayCompLanes = competitionSegments.reduce(
                (laneCount, segment) =>
                  columnIndex >= segment.startColumn &&
                  columnIndex < segment.startColumn + segment.span
                    ? Math.max(laneCount, segment.lane + 1)
                    : laneCount,
                0,
              );
              return (
                <CalendarDayButton
                  key={key}
                  date={date}
                  isCurrentMonth={date.isSame(visibleMonth, "month")}
                  isToday={key === today}
                  isSelected={date.isSame(selectedDate, "day")}
                  isInDragRange={
                    selectedRangeDates.length > 1 && selectedRangeSet.has(key)
                  }
                  isHighlighted={highlightedDateSet.has(key)}
                  selectedRangeCount={
                    selectedRangeDates.length > 1 && selectedRangeSet.has(key)
                      ? selectedRangeDates.length
                      : 1
                  }
                  dayMarker={markersByDate[key]}
                  cardDensity={cardDensity}
                  pendingChanges={pendingChangesByDate[key]}
                  activities={activitiesByDate[key]}
                  planWorkouts={
                    workoutsByDate[key] ??
                    (dragged?.date === key ? [dragged.workout] : undefined)
                  }
                  competitionLaneCount={
                    markersByDate[key]
                      ? Math.max(dayCompLanes, maxCompetitionLanes)
                      : dayCompLanes
                  }
                  tss={tssByDate && (tssByDate[key] ?? 0)}
                  presentWorkout={presentWorkout}
                  onPointerDownCell={(cellDateKey) => {
                    setDragSelectAnchor(cellDateKey);
                    setDragSelectCurrent(cellDateKey);
                    setIsPointerDraggingRange(true);
                  }}
                  onPointerEnterCell={(cellDateKey) => {
                    if (isPointerDraggingRange) {
                      setDragSelectCurrent(cellDateKey);
                    }
                  }}
                  onSetMarker={(markerType) => {
                    const targetDates =
                      selectedRangeDates.length > 1 && selectedRangeSet.has(key)
                        ? selectedRangeDates
                        : [key];
                    if (markerType === null) {
                      applyMarkerToDates(targetDates, null);
                    } else {
                      openMarkerDialogForDates(
                        targetDates,
                        markerType === "AVAILABILITY" ? "NOTE" : markerType,
                        "create",
                      );
                    }
                  }}
                  onEditMarker={
                    markersByDate[key]
                      ? () =>
                          openMarkerDialogForDates(
                            [key],
                            markersByDate[key].type === "AVAILABILITY"
                              ? "NOTE"
                              : markersByDate[key].type,
                            "edit",
                            markersByDate[key].note ?? undefined,
                          )
                      : undefined
                  }
                  onDeleteMarker={
                    markersByDate[key]
                      ? () => applyMarkerToDates([key], null)
                      : undefined
                  }
                  onAskCoach={() => {
                    const targetDates =
                      selectedRangeDates.length > 1 && selectedRangeSet.has(key)
                        ? selectedRangeDates
                        : [key];
                    askCoachForDates(targetDates);
                  }}
                  onAskCoachActivity={askCoachForActivity}
                  onDeleteActivity={(act) => void handleDeleteActivity(act)}
                  onSelectActivity={
                    onSelectActivity
                      ? (act) => onSelectActivity(act, date)
                      : undefined
                  }
                  onCreate={
                    onCreateOnDate
                      ? (kind) => onCreateOnDate(kind, date)
                      : undefined
                  }
                  onRequestMove={onRequestMove}
                  onAdjustSchedule={
                    onAdjustSchedule ? () => onAdjustSchedule(date) : undefined
                  }
                  getMoveWorkout={getMoveWorkout}
                  createWorkoutOnly={createWorkoutOnly}
                  workoutDrag={
                    onMoveWorkout
                      ? {
                          acceptsDropEvent:
                            dropAppearance === "available" ||
                            dropAppearance === "target",
                          appearance: dropAppearance,
                          onStart: (workout) =>
                            setDragged({ date: key, workout }),
                          onHover: () => setHoveredDropDate(key),
                          onLeave: () =>
                            setHoveredDropDate((current) =>
                              current === key ? null : current,
                            ),
                          onDrop: (id) => {
                            endDrag();
                            if (dragged?.workout.id !== id) return;
                            const reason = calendarWorkoutDropRejection(
                              dragged.workout,
                            );
                            if (reason) toast.info(tMove(reason));
                            else if (
                              canDropCalendarWorkout(dragged.workout, key)
                            )
                              onMoveWorkout(dragged.workout, key);
                          },
                        }
                      : undefined
                  }
                  onSelect={() => {
                    if (suppressNextClickRef.current) return;
                    setDragSelectAnchor(null);
                    setDragSelectCurrent(null);
                    onSelectDate(date);
                  }}
                  onSelectWorkout={
                    onSelectWorkout
                      ? (workout) => onSelectWorkout(workout, date)
                      : undefined
                  }
                />
              );
            })}
          </div>
          {competitionSegments.length > 0 ? (
            <div
              aria-label={tCompetition("calendar.title")}
              className="pointer-events-none absolute inset-x-0 top-8 z-20 hidden grid-cols-7 gap-x-2 gap-y-1 md:grid"
              style={{ gridAutoRows: "20px" }}
            >
              {competitionSegments.map((segment) => (
                <button
                  key={segment.event.id}
                  type="button"
                  disabled={!onSelectCompetition}
                  onClick={(clickEvent) => {
                    clickEvent.stopPropagation();
                    onSelectCompetition?.(segment.event);
                  }}
                  onPointerEnter={() =>
                    setHighlightedCompetitionId(segment.event.id)
                  }
                  onPointerLeave={() => setHighlightedCompetitionId(null)}
                  onFocus={() => setHighlightedCompetitionId(segment.event.id)}
                  onBlur={() => setHighlightedCompetitionId(null)}
                  className={cn(
                    "flex h-5 min-w-0 items-center gap-1 overflow-hidden px-2 text-left text-caption font-medium transition-colors focus-visible:z-30 focus-visible:outline-none md:px-2",
                    calendarCompetitionClassName,
                    !draggedDate && "pointer-events-auto",
                    !segment.continuesBefore && "ml-2 rounded-l-md",
                    !segment.continuesAfter && "mr-2 rounded-r-md",
                    highlightedCompetitionId === segment.event.id &&
                      calendarCompetitionHighlightClassName,
                    segment.event.status === "CANCELLED" &&
                      "bg-muted text-muted-foreground line-through dark:bg-muted/70",
                  )}
                  style={{
                    gridColumn: `${segment.startColumn + 1} / span ${segment.span}`,
                    gridRow: segment.lane + 1,
                  }}
                  title={segment.event.title}
                >
                  <span className="truncate">{segment.event.title}</span>
                </button>
              ))}
            </div>
          ) : null}
          {markerSegments.length > 0 ? (
            <div
              className="pointer-events-none absolute inset-x-0 z-20 hidden grid-cols-7 gap-x-2 md:grid"
              style={{ top: `${32 + maxCompetitionLanes * 22}px` }}
            >
              {markerSegments.map((segment) => {
                const meta = DAY_MARKER_META[segment.type];
                const Icon = meta.icon;
                return (
                  <button
                    key={segment.key}
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      openMarkerDialogForDates(
                        enumerateYmdRange(
                          segment.fullStartDate,
                          segment.fullEndDate,
                        ),
                        segment.type === "AVAILABILITY" ? "NOTE" : segment.type,
                        "edit",
                        segment.note ?? undefined,
                      );
                    }}
                    style={{
                      gridColumn: `${segment.startColumn + 1} / span ${segment.span}`,
                    }}
                    className={cn(
                      "pointer-events-auto flex h-6 min-w-0 items-center gap-2 px-2 text-left text-caption font-medium transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      meta.className,
                      !segment.continuesBefore && "ml-2 rounded-l-md",
                      !segment.continuesAfter && "mr-2 rounded-r-md",
                    )}
                    title={
                      segment.note ||
                      u(
                        `CalendarSchedule.types.${segment.type === "AVAILABILITY" ? "NOTE" : segment.type}`,
                      )
                    }
                  >
                    <Icon className="size-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {segment.note?.split("\n")[0] ||
                        u(
                          `CalendarSchedule.types.${segment.type === "AVAILABILITY" ? "NOTE" : segment.type}`,
                        )}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}
          {competitionSegments.length > 0 ? (
            <div
              aria-label={tCompetition("calendar.title")}
              className="mt-2 space-y-1 md:hidden"
            >
              {competitionSegments.map((segment) => (
                <button
                  key={segment.event.id}
                  type="button"
                  disabled={!onSelectCompetition}
                  onClick={(clickEvent) => {
                    clickEvent.stopPropagation();
                    onSelectCompetition?.(segment.event);
                  }}
                  className={cn(
                    "flex w-full min-w-0 items-center justify-between gap-3 rounded-md px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2",
                    calendarCompetitionClassName,
                    segment.event.status === "CANCELLED" &&
                      "bg-muted text-muted-foreground line-through dark:bg-muted/70",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate text-mobile-caption pc:text-caption font-medium">
                    {segment.event.title}
                  </span>
                  <span className="shrink-0 text-caption font-medium opacity-70">
                    {calendarMonthDayLabel(segment.event.startDate, locale)}
                    {segment.event.endDate &&
                    segment.event.endDate !== segment.event.startDate
                      ? ` – ${calendarMonthDayLabel(segment.event.endDate, locale)}`
                      : ""}
                  </span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      );
      return (
        <div
          key={week[0]?.format("YYYY-MM-DD") ?? weekIndex}
          data-calendar-week={week[0]?.format("YYYY-MM-DD")}
          data-calendar-week-end={
            desktopScroll ? week[6]?.format("YYYY-MM-DD") : undefined
          }
          className={cn(
            "relative",
            showWeekSummary &&
              "md:grid md:grid-cols-[minmax(0,1fr)_104px] md:gap-2 @min-[900px]/calendar-stage:grid-cols-[minmax(0,1fr)_148px]",
          )}
        >
          {weekDaysBlock}
          {showWeekSummary ? renderWeekSummary(week) : null}
        </div>
      );
    });

  return (
    <section
      onDragEnd={onMoveWorkout ? endDrag : undefined}
      data-calendar-dragging={dragged ? "" : undefined}
      className={cn(
        "@container/calendar-stage overflow-hidden rounded-surface bg-surface p-3 transition-colors dark:bg-background md:p-4",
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
        className={cn(
          "shrink-0 px-1 pb-2",
          showWeekSummary
            ? "grid grid-cols-7 gap-1 md:grid-cols-[minmax(0,1fr)_104px] md:gap-2 @min-[900px]/calendar-stage:grid-cols-[minmax(0,1fr)_148px]"
            : "grid grid-cols-7 gap-1 md:gap-2",
        )}
      >
        {showWeekSummary ? (
          <>
            <div className="col-span-7 grid grid-cols-7 gap-1 md:col-span-1 md:gap-2">
              {weekdayLabels.map((label) => (
                <div
                  key={label}
                  className="pb-1 text-center text-caption font-medium uppercase tracking-[0.14em] text-muted-foreground"
                >
                  {label}
                </div>
              ))}
            </div>
            <div className="hidden pb-1 text-center text-caption font-medium uppercase tracking-[0.14em] text-muted-foreground md:block">
              {u("dashboard.overview.groups.weeklySummary")}
            </div>
          </>
        ) : (
          weekdayLabels.map((label) => (
            <div
              key={label}
              className="pb-1 text-center text-caption font-medium uppercase tracking-[0.14em] text-muted-foreground"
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
          <div className="grid gap-1">{renderRows(bufferedWeeks)}</div>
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
              {renderRows(visibleWeeks)}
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
            <Moon className="size-3" />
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
            <Thermometer className="size-3" />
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
            <Bandage className="size-3" />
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
            <Palmtree className="size-3" />
            {u("CalendarSchedule.types.VACATION")}
          </button>
          <button
            type="button"
            onClick={() => applyMarkerToDates(selectedRangeDates, null)}
            className="inline-flex items-center gap-1 rounded-badge bg-muted px-3 py-1 text-caption font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <Eraser className="size-3" />
            {u("ActivityDetail.sessionRpe.clear")}
          </button>
          <button
            type="button"
            onClick={() => askCoachForDates(selectedRangeDates)}
            className="inline-flex items-center gap-1 rounded-badge bg-primary px-3 py-1 text-caption font-medium text-primary-foreground transition-opacity hover:opacity-90"
          >
            <Sparkles className="size-3" />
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
            <X className="size-3.5" />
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
