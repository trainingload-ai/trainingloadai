"use client";

import React from "react";
import dayjs, { type Dayjs } from "dayjs";
import { useTranslations } from "next-intl";
import type { Activity } from "@/api/activities";
import type { CompetitionEvent } from "@/api/competition-events";
import type { PlanWorkout } from "@/api/plans";
import type {
  CalendarDayMarker,
  CalendarDayMarkerType,
} from "@/api/calendar-markers";
import type {
  CalendarCardDensity,
  PendingCalendarChange,
} from "@/components/coach-panel/coach-workspace-bridge";
import { calendarWeekLabel } from "@/lib/calendar-week-label";
import { cn } from "@/lib/utils";
import {
  CalendarDayButton,
  DAY_MARKER_META,
  type CalendarWorkoutPresentation,
} from "./CalendarDayButton";
import {
  calendarCompetitionClassName,
  calendarCompetitionHighlightClassName,
} from "./calendar-colors";
import type { CalendarCreateKind } from "./calendar-context-actions";
import { calendarDropAppearance } from "./calendar-workout-drop";
import { calendarMonthDayLabel } from "./calendar-weekday-labels";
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

export type CalendarMarkerSegment = {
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

export type CalendarWeekRowActions = {
  onSelectDate: (date: Dayjs) => boolean;
  onSelectCompetition?: (event: CompetitionEvent) => void;
  onSelectWorkout?: (workout: PlanWorkout, date: Dayjs) => void;
  onSelectActivity?: (activity: Activity, date: Dayjs) => void;
  getMoveWorkout?: (workout: PlanWorkout) => PlanWorkout | undefined;
  onCreateOnDate?: (kind: CalendarCreateKind, date: Dayjs) => void;
  onAdjustSchedule?: (date: Dayjs) => void;
  onRequestMove?: (workout: PlanWorkout, trigger?: HTMLElement | null) => void;
  onPointerDownCell: (cellDateKey: string) => void;
  onPointerEnterCell: (cellDateKey: string) => void;
  onSetMarker: (
    cellDateKey: string,
    markerType: CalendarDayMarkerType | null,
  ) => void;
  onEditMarker: (cellDateKey: string, marker: CalendarDayMarker) => void;
  onDeleteMarker: (cellDateKey: string) => void;
  onAskCoach: (cellDateKey: string) => void;
  onAskCoachActivity: (activity: Activity) => void;
  onDeleteActivity: (activity: Activity) => void;
  onHoverCompetition: (id: string | null) => void;
  onStartDrag: (dateKey: string, workout: PlanWorkout) => void;
  onHoverDrop: (dateKey: string) => void;
  onLeaveDrop: (dateKey: string) => void;
  onDropWorkout: (dateKey: string, workoutId: string) => void;
  onOpenMarkerSegment: (segment: CalendarMarkerSegment) => void;
};

export type CalendarWeekRowProps = {
  week: Dayjs[];
  dayKeys: string[];
  today: string;
  selectedDateInWeek: string | null;
  selectedRangeMask: string;
  selectedRangeCount: number;
  highlightedMask: string;
  highlightedCompetitionIdInWeek: string | null;
  dragged: { date: string; workout: PlanWorkout } | null;
  hoveredDropDateInWeek: string | null;
  cardDensity: CalendarCardDensity;
  showWeekSummary: boolean;
  desktopScroll: boolean;
  locale: string;
  createWorkoutOnly?: boolean;
  canSelectCompetition: boolean;
  canSelectWorkout: boolean;
  canSelectActivity: boolean;
  canMoveWorkout: boolean;
  canCreateOnDate: boolean;
  canAdjustSchedule: boolean;
  canRequestMove: boolean;
  hasGetMoveWorkout: boolean;
  hasTssByDate: boolean;
  activitiesByDate: Record<string, Activity[]>;
  workoutsByDate: Record<string, PlanWorkout[]>;
  competitionEventsByDate: Record<string, CompetitionEvent[]>;
  markersByDate: Record<string, CalendarDayMarker>;
  tssByDate?: Record<string, number>;
  pendingChangesByDate: Record<string, PendingCalendarChange[]>;
  presentWorkout?: (workout: PlanWorkout) => CalendarWorkoutPresentation;
  actionsRef: React.RefObject<CalendarWeekRowActions>;
};

function buildCompetitionSegments(
  week: Dayjs[],
  dayKeys: string[],
  eventsByDate: Record<string, CompetitionEvent[]>,
): CompetitionSegment[] {
  const weekStart = week[0]?.startOf("day");
  const weekEnd = week[6]?.startOf("day");
  if (!weekStart || !weekEnd) return [];

  const uniqueEvents = new Map<string, CompetitionEvent>();
  for (const key of dayKeys) {
    for (const event of eventsByDate[key] ?? []) {
      uniqueEvents.set(event.id, event);
    }
  }
  if (uniqueEvents.size === 0) return [];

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

function sameMarkerSignature(
  a: CalendarDayMarker | undefined,
  b: CalendarDayMarker | undefined,
): boolean {
  if (!a || !b) return false;
  return a.type === b.type && (a.note ?? "") === (b.note ?? "");
}

function buildMarkerSegments(
  week: Dayjs[],
  dayKeys: string[],
  markersByDate: Record<string, CalendarDayMarker>,
): CalendarMarkerSegment[] {
  const segments: CalendarMarkerSegment[] = [];
  let col = 0;
  while (col < week.length) {
    const startDay = week[col];
    const startKey = dayKeys[col];
    const marker = markersByDate[startKey];
    if (!marker) {
      col += 1;
      continue;
    }
    let endCol = col;
    while (endCol + 1 < week.length) {
      const nextKey = dayKeys[endCol + 1];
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

function areCalendarWeekRowPropsEqual(
  prev: CalendarWeekRowProps,
  next: CalendarWeekRowProps,
): boolean {
  if (
    prev.week !== next.week ||
    prev.today !== next.today ||
    prev.selectedDateInWeek !== next.selectedDateInWeek ||
    prev.selectedRangeMask !== next.selectedRangeMask ||
    prev.selectedRangeCount !== next.selectedRangeCount ||
    prev.highlightedMask !== next.highlightedMask ||
    prev.highlightedCompetitionIdInWeek !==
      next.highlightedCompetitionIdInWeek ||
    prev.dragged !== next.dragged ||
    prev.hoveredDropDateInWeek !== next.hoveredDropDateInWeek ||
    prev.cardDensity !== next.cardDensity ||
    prev.showWeekSummary !== next.showWeekSummary ||
    prev.desktopScroll !== next.desktopScroll ||
    prev.locale !== next.locale ||
    prev.createWorkoutOnly !== next.createWorkoutOnly ||
    prev.canSelectCompetition !== next.canSelectCompetition ||
    prev.canSelectWorkout !== next.canSelectWorkout ||
    prev.canSelectActivity !== next.canSelectActivity ||
    prev.canMoveWorkout !== next.canMoveWorkout ||
    prev.canCreateOnDate !== next.canCreateOnDate ||
    prev.canAdjustSchedule !== next.canAdjustSchedule ||
    prev.canRequestMove !== next.canRequestMove ||
    prev.hasGetMoveWorkout !== next.hasGetMoveWorkout ||
    prev.hasTssByDate !== next.hasTssByDate ||
    prev.presentWorkout !== next.presentWorkout ||
    prev.dayKeys.length !== next.dayKeys.length
  ) {
    return false;
  }

  let hasAnyMarker = false;
  for (let i = 0; i < next.dayKeys.length; i += 1) {
    const key = next.dayKeys[i];
    if (prev.dayKeys[i] !== key) return false;
    if (prev.activitiesByDate[key] !== next.activitiesByDate[key]) return false;
    if (prev.workoutsByDate[key] !== next.workoutsByDate[key]) return false;
    if (
      prev.competitionEventsByDate[key] !== next.competitionEventsByDate[key]
    ) {
      return false;
    }
    if (prev.pendingChangesByDate[key] !== next.pendingChangesByDate[key]) {
      return false;
    }
    if (prev.tssByDate?.[key] !== next.tssByDate?.[key]) return false;
    const prevMarker = prev.markersByDate[key];
    const nextMarker = next.markersByDate[key];
    if (prevMarker !== nextMarker) return false;
    if (nextMarker) hasAnyMarker = true;
  }

  // Multi-day marker spans inspect adjacent weeks for full range boundaries.
  if (hasAnyMarker && prev.markersByDate !== next.markersByDate) {
    return false;
  }

  return true;
}

export const CalendarWeekRow = React.memo(function CalendarWeekRow({
  week,
  dayKeys,
  today,
  selectedDateInWeek,
  selectedRangeMask,
  selectedRangeCount,
  highlightedMask,
  highlightedCompetitionIdInWeek,
  dragged,
  hoveredDropDateInWeek,
  cardDensity,
  showWeekSummary,
  desktopScroll,
  locale,
  createWorkoutOnly,
  canSelectCompetition,
  canSelectWorkout,
  canSelectActivity,
  canMoveWorkout,
  canCreateOnDate,
  canAdjustSchedule,
  canRequestMove,
  hasGetMoveWorkout,
  hasTssByDate,
  activitiesByDate,
  workoutsByDate,
  competitionEventsByDate,
  markersByDate,
  tssByDate,
  pendingChangesByDate,
  presentWorkout,
  actionsRef,
}: CalendarWeekRowProps) {
  const t = useTranslations("CalendarExperience");
  const u = useTranslations();
  const tCompetition = useTranslations("CompetitionEvents");

  const draggedDate = dragged?.date;
  const competitionSegments = buildCompetitionSegments(
    week,
    dayKeys,
    competitionEventsByDate,
  );
  const markerSegments = buildMarkerSegments(week, dayKeys, markersByDate);
  const maxCompetitionLanes = competitionSegments.reduce(
    (max, segment) => Math.max(max, segment.lane + 1),
    0,
  );

  const renderWeekSummary = () => {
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
      dayKeys,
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
    const plannedDurationText =
      formatCalendarSummaryDuration(plannedDurationSec);
    const plannedDistanceText = formatCalendarSummaryDistance(
      plannedDistanceMeters,
    );
    const durationFullText =
      plannedCount > 0
        ? `${durationText} / ${plannedDurationText}`
        : durationText;
    const distanceFullText =
      plannedCount > 0
        ? `${distanceText} / ${plannedDistanceText}`
        : distanceText;

    return (
      <div
        data-calendar-week-summary=""
        className="@container/week-summary hidden min-w-0 flex-col gap-2 overflow-hidden rounded-card bg-card p-2 text-caption shadow-card md:flex @min-[900px]/calendar-stage:gap-3 @min-[900px]/calendar-stage:p-3"
      >
        <div className="truncate text-caption font-medium tabular-nums text-foreground">
          {calendarWeekLabel(week.find((date) => date.day() === 1) ?? week[0])}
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

  return (
    <div
      data-calendar-week={dayKeys[0]}
      data-calendar-week-end={desktopScroll ? dayKeys[6] : undefined}
      className={cn(
        "relative",
        showWeekSummary &&
          "md:grid md:grid-cols-[minmax(0,1fr)_104px] md:gap-2 @min-[900px]/calendar-stage:grid-cols-[minmax(0,1fr)_148px]",
      )}
    >
      <div className="relative min-w-0">
        <div className="grid grid-cols-7 gap-1 md:gap-2">
          {week.map((date, columnIndex) => {
            const key = dayKeys[columnIndex];
            const inDragRange = selectedRangeMask[columnIndex] === "1";
            const isHighlighted = highlightedMask[columnIndex] === "1";
            const dropAppearance = calendarDropAppearance(
              dragged?.workout,
              key,
              hoveredDropDateInWeek === key,
            );
            const dayCompLanes = competitionSegments.reduce(
              (laneCount, segment) =>
                columnIndex >= segment.startColumn &&
                columnIndex < segment.startColumn + segment.span
                  ? Math.max(laneCount, segment.lane + 1)
                  : laneCount,
              0,
            );
            const marker = markersByDate[key];
            return (
              <CalendarDayButton
                key={key}
                date={date}
                isPast={key < today}
                isToday={key === today}
                isSelected={selectedDateInWeek === key}
                isInDragRange={inDragRange}
                isHighlighted={isHighlighted}
                selectedRangeCount={inDragRange ? selectedRangeCount : 1}
                dayMarker={marker}
                cardDensity={cardDensity}
                pendingChanges={pendingChangesByDate[key]}
                activities={activitiesByDate[key]}
                planWorkouts={
                  workoutsByDate[key] ??
                  (dragged?.date === key ? [dragged.workout] : undefined)
                }
                competitionLaneCount={
                  marker
                    ? Math.max(dayCompLanes, maxCompetitionLanes)
                    : dayCompLanes
                }
                tss={hasTssByDate ? (tssByDate?.[key] ?? 0) : undefined}
                presentWorkout={presentWorkout}
                onPointerDownCell={(cellDateKey) =>
                  actionsRef.current.onPointerDownCell(cellDateKey)
                }
                onPointerEnterCell={(cellDateKey) =>
                  actionsRef.current.onPointerEnterCell(cellDateKey)
                }
                onSetMarker={(markerType) =>
                  actionsRef.current.onSetMarker(key, markerType)
                }
                onEditMarker={
                  marker
                    ? () => actionsRef.current.onEditMarker(key, marker)
                    : undefined
                }
                onDeleteMarker={
                  marker
                    ? () => actionsRef.current.onDeleteMarker(key)
                    : undefined
                }
                onAskCoach={() => actionsRef.current.onAskCoach(key)}
                onAskCoachActivity={(act) =>
                  actionsRef.current.onAskCoachActivity(act)
                }
                onDeleteActivity={(act) =>
                  actionsRef.current.onDeleteActivity(act)
                }
                onSelectActivity={
                  canSelectActivity
                    ? (act) => actionsRef.current.onSelectActivity?.(act, date)
                    : undefined
                }
                onCreate={
                  canCreateOnDate
                    ? (kind) => actionsRef.current.onCreateOnDate?.(kind, date)
                    : undefined
                }
                onRequestMove={
                  canRequestMove
                    ? (workout, trigger) =>
                        actionsRef.current.onRequestMove?.(workout, trigger)
                    : undefined
                }
                onAdjustSchedule={
                  canAdjustSchedule
                    ? () => actionsRef.current.onAdjustSchedule?.(date)
                    : undefined
                }
                getMoveWorkout={
                  hasGetMoveWorkout
                    ? (workout) => actionsRef.current.getMoveWorkout?.(workout)
                    : undefined
                }
                createWorkoutOnly={createWorkoutOnly}
                workoutDrag={
                  canMoveWorkout
                    ? {
                        acceptsDropEvent:
                          dropAppearance === "available" ||
                          dropAppearance === "target",
                        appearance: dropAppearance,
                        onStart: (workout) =>
                          actionsRef.current.onStartDrag(key, workout),
                        onHover: () => actionsRef.current.onHoverDrop(key),
                        onLeave: () => actionsRef.current.onLeaveDrop(key),
                        onDrop: (id) =>
                          actionsRef.current.onDropWorkout(key, id),
                      }
                    : undefined
                }
                onSelect={() => actionsRef.current.onSelectDate(date)}
                onSelectWorkout={
                  canSelectWorkout
                    ? (workout) =>
                        actionsRef.current.onSelectWorkout?.(workout, date)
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
                disabled={!canSelectCompetition}
                onClick={(clickEvent) => {
                  clickEvent.stopPropagation();
                  actionsRef.current.onSelectCompetition?.(segment.event);
                }}
                onPointerEnter={() =>
                  actionsRef.current.onHoverCompetition(segment.event.id)
                }
                onPointerLeave={() =>
                  actionsRef.current.onHoverCompetition(null)
                }
                onFocus={() =>
                  actionsRef.current.onHoverCompetition(segment.event.id)
                }
                onBlur={() => actionsRef.current.onHoverCompetition(null)}
                className={cn(
                  "flex h-5 min-w-0 items-center gap-1 overflow-hidden px-2 text-left text-caption font-medium transition-colors focus-visible:z-30 focus-visible:outline-none md:px-2",
                  calendarCompetitionClassName,
                  !draggedDate && "pointer-events-auto",
                  !segment.continuesBefore && "ml-2 rounded-l-md",
                  !segment.continuesAfter && "mr-2 rounded-r-md",
                  highlightedCompetitionIdInWeek === segment.event.id &&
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
                    actionsRef.current.onOpenMarkerSegment(segment);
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
                disabled={!canSelectCompetition}
                onClick={(clickEvent) => {
                  clickEvent.stopPropagation();
                  actionsRef.current.onSelectCompetition?.(segment.event);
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
      {showWeekSummary ? renderWeekSummary() : null}
    </div>
  );
}, areCalendarWeekRowPropsEqual);
