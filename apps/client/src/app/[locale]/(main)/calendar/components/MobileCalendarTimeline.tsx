"use client";

import { calendarChangeLabel } from "./calendar-change-label";
import type { CalendarProposalMark } from "./calendar-move-model";
import { consumeCalendarDateCenter } from "./use-calendar-week-scroll";
import { useCoachWorkspaceBridge } from "@/components/coach-panel/coach-workspace-bridge";

import { groupCalendarDaySessions } from "./calendar-workout-session";

import { isPlanDateNotGenerated, type PlanPlanning } from "@/lib/rolling-plan";
import { useVirtualizer } from "@tanstack/react-virtual";
import dayjs, { type Dayjs } from "dayjs";
import { useLocale, useTranslations } from "next-intl";
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type UIEvent,
} from "react";
import type { Activity } from "@/api/activities";
import type { CompetitionEvent } from "@/api/competition-events";
import type { PlanWorkout } from "@/api/plans";
import { isGenericActivityClassification } from "@/lib/activity-presentation";
import { cn } from "@/lib/utils";
import { resolveWorkoutSportLabelKind } from "@/lib/workout-sport-label";
import { MobileCalendarSessionTags } from "./mobile-calendar-session-tags";
import {
  getPlannedWorkoutLoad,
  MobileCalendarDayLoad,
} from "./MobileCalendarDayLoad";

import {
  calendarActivityClassName,
  calendarCompetitionClassName,
  calendarWorkoutClassName,
} from "./calendar-colors";

type TimelineTag = {
  id: string;
  label: string;
  className: string;
};

const TIMELINE_ROW_HEIGHT = 90;
const TIMELINE_EDGE_THRESHOLD = TIMELINE_ROW_HEIGHT * 2;
const TIMELINE_SELECTED_TOP_ROWS = 3;
const TIMELINE_OVERSCAN_ROWS = 8;
const MAX_VISIBLE_SESSIONS = 3;

type Translate = (key: string, values?: Record<string, number>) => string;

function sportLabel(t: Translate, sportType?: string | null) {
  if (sportType === "RUN") return t("CalendarExperience.sportLabels.run");
  if (sportType === "CYCLING")
    return t("CalendarExperience.sportLabels.cycling");
  if (sportType === "SWIM") return t("CalendarExperience.sportLabels.swim");
  return t("CalendarExperience.sportLabels.other");
}

function formatCompactDuration(translate: Translate, seconds?: number | null) {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0)
    return null;
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60)
    return translate("MobileCalendarTimeline.durationMinutes", { minutes });
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder
    ? translate("MobileCalendarTimeline.durationHoursMinutes", {
        hours,
        minutes: remainder,
      })
    : translate("MobileCalendarTimeline.durationHours", { hours });
}

function formatCompactDistance(meters?: number | null) {
  if (typeof meters !== "number" || !Number.isFinite(meters) || meters <= 0)
    return null;
  return `${(meters / 1000).toFixed(1)} km`;
}

function formatYearMonth(date: Dayjs, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
  }).format(date.toDate());
}

function visibleTags({
  activities,
  competitions,
  workouts,
  translate,
  proposalMarks,
}: {
  activities: Activity[];
  competitions: CompetitionEvent[];
  workouts: PlanWorkout[];
  translate: Translate;
  proposalMarks?: ReadonlyMap<string, CalendarProposalMark>;
}) {
  const tags: TimelineTag[] = [];
  for (const event of competitions) {
    if (tags.length === MAX_VISIBLE_SESSIONS) break;
    tags.push({
      id: `competition-${event.id}`,
      label: [
        sportLabel(translate, event.sportType),
        formatCompactDistance(event.distanceMeters),
        formatCompactDuration(translate, event.targetTimeSeconds),
      ]
        .filter(Boolean)
        .join(" · "),
      className: calendarCompetitionClassName,
    });
  }
  for (const workout of workouts) {
    if (tags.length === MAX_VISIBLE_SESSIONS) break;
    const sport = resolveWorkoutSportLabelKind({
      ...workout,
      structureKind: workout.structureKind ?? workout.structure?.kind,
    });
    tags.push({
      id: `workout-${workout.id}`,
      label: [
        proposalMarks?.has(workout.id)
          ? calendarChangeLabel(proposalMarks!.get(workout.id)!, (key) =>
              translate(`CalendarMove.${key}`),
            )
          : null,
        sport === "strength"
          ? translate("SportCatalog.sports.STRENGTH_TRAINING")
          : sportLabel(translate, workout.sportType),
        formatCompactDuration(translate, workout.summary.durationSeconds),
      ]
        .filter(Boolean)
        .join(" · "),
      className: calendarWorkoutClassName(workout),
    });
  }
  for (const activity of activities) {
    if (tags.length === MAX_VISIBLE_SESSIONS) break;
    tags.push({
      id: `activity-${activity.id}`,
      label: [
        resolveWorkoutSportLabelKind({
          ...activity,
          sportDefinitionCode:
            activity.sportDefinitionCode ?? activity.subSportType,
        }) === "strength"
          ? translate("SportCatalog.sports.STRENGTH_TRAINING")
          : sportLabel(translate, activity.sportType),
        isGenericActivityClassification(activity)
          ? null
          : formatCompactDistance(activity.distance),
        formatCompactDuration(translate, activity.duration),
      ]
        .filter(Boolean)
        .join(" · "),
      className: calendarActivityClassName,
    });
  }
  return tags;
}

export function MobileCalendarTimeline({
  activePlan,
  days,
  selectedDate,
  onRequestEarlier,
  onRequestLater,
  onSelectDate,
  activitiesByDate,
  workoutsByDate,
  competitionEventsByDate,
  tssByDate,
  proposalMarks,
}: {
  activePlan?: PlanPlanning | null;
  days: Dayjs[];
  selectedDate: Dayjs;
  onRequestEarlier?: () => void;
  onRequestLater?: () => void;
  onSelectDate: (date: Dayjs) => void;
  activitiesByDate: Record<string, Activity[]>;
  workoutsByDate: Record<string, PlanWorkout[]>;
  competitionEventsByDate: Record<string, CompetitionEvent[]>;
  tssByDate: Record<string, number>;
  proposalMarks?: ReadonlyMap<string, CalendarProposalMark>;
}) {
  const locale = useLocale();
  const t = useTranslations("MobileCalendarTimeline");
  const translate = useTranslations();
  const selectedKey = selectedDate.format("YYYY-MM-DD");
  const todayKey = dayjs().format("YYYY-MM-DD");
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const daysRef = useRef(days);
  daysRef.current = days;
  const firstDayKey = (days[0] ?? selectedDate).format("YYYY-MM-DD");
  const lastDayKey = (days[days.length - 1] ?? selectedDate).format(
    "YYYY-MM-DD",
  );
  const earlierRequestKeyRef = useRef<string | null>(null);
  const laterRequestKeyRef = useRef<string | null>(null);
  const prependSnapshotRef = useRef<{
    firstDayKey: string;
    scrollHeight: number;
    scrollTop: number;
  } | null>(null);
  const previousFirstDayKeyRef = useRef(firstDayKey);
  const [displayMonth, setDisplayMonth] = useState(() => selectedDate);
  const displayMonthKeyRef = useRef(displayMonth.format("YYYY-MM"));
  const weekdayFormatter = useMemo(
    () => new Intl.DateTimeFormat(locale, { weekday: "short" }),
    [locale],
  );
  const getTimelineItemKey = useCallback(
    (index: number) => days[index]?.format("YYYY-MM-DD") ?? index,
    [days],
  );
  const { highlightedDates } = useCoachWorkspaceBridge();
  const highlightedDateSet = useMemo(
    () => new Set(highlightedDates),
    [highlightedDates],
  );
  const virtualizer = useVirtualizer({
    count: days.length,
    estimateSize: () => TIMELINE_ROW_HEIGHT,
    getItemKey: getTimelineItemKey,
    getScrollElement: () => scrollerRef.current,
    overscan: TIMELINE_OVERSCAN_ROWS,
  });
  const virtualRows = virtualizer.getVirtualItems();

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const previousFirstDayKey = previousFirstDayKeyRef.current;
    previousFirstDayKeyRef.current = firstDayKey;
    if (previousFirstDayKey === firstDayKey) return;

    const prependSnapshot = prependSnapshotRef.current;
    if (prependSnapshot?.firstDayKey === previousFirstDayKey) {
      scroller.scrollTop =
        prependSnapshot.scrollTop +
        (scroller.scrollHeight - prependSnapshot.scrollHeight);
      prependSnapshotRef.current = null;
    }
  }, [firstDayKey]);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const selectedIndex = daysRef.current.findIndex(
      (date) => date.format("YYYY-MM-DD") === selectedKey,
    );
    if (selectedIndex < 0) return;

    const selectedTop = selectedIndex * TIMELINE_ROW_HEIGHT;
    const selectedBottom = selectedTop + TIMELINE_ROW_HEIGHT;
    const forceCenter = consumeCalendarDateCenter(selectedKey);
    const isVisible =
      selectedTop >= scroller.scrollTop &&
      selectedBottom <= scroller.scrollTop + scroller.clientHeight;
    if (forceCenter || !isVisible) {
      const centeredTop =
        scroller.clientHeight > TIMELINE_ROW_HEIGHT
          ? selectedTop - (scroller.clientHeight - TIMELINE_ROW_HEIGHT) / 2
          : (selectedIndex - TIMELINE_SELECTED_TOP_ROWS) * TIMELINE_ROW_HEIGHT;
      scroller.scrollTop = Math.max(0, centeredTop);
    }
    displayMonthKeyRef.current = selectedDate.format("YYYY-MM");
    setDisplayMonth(selectedDate);
  }, [selectedDate, selectedKey]);

  const handleScroll = useCallback(
    (event: UIEvent<HTMLDivElement>) => {
      const firstVisibleIndex = Math.max(
        0,
        Math.min(
          days.length - 1,
          Math.floor(event.currentTarget.scrollTop / TIMELINE_ROW_HEIGHT),
        ),
      );
      const visibleDate = days[firstVisibleIndex];
      if (!visibleDate) return;
      const visibleMonthKey = visibleDate.format("YYYY-MM");
      if (visibleMonthKey !== displayMonthKeyRef.current) {
        displayMonthKeyRef.current = visibleMonthKey;
        setDisplayMonth(visibleDate);
      }

      const scroller = event.currentTarget;
      if (
        onRequestEarlier &&
        scroller.scrollTop <= TIMELINE_EDGE_THRESHOLD &&
        earlierRequestKeyRef.current !== firstDayKey
      ) {
        earlierRequestKeyRef.current = firstDayKey;
        prependSnapshotRef.current = {
          firstDayKey,
          scrollHeight: scroller.scrollHeight,
          scrollTop: scroller.scrollTop,
        };
        onRequestEarlier();
      }
      if (
        onRequestLater &&
        scroller.scrollTop + scroller.clientHeight >=
          scroller.scrollHeight - TIMELINE_EDGE_THRESHOLD &&
        laterRequestKeyRef.current !== lastDayKey
      ) {
        laterRequestKeyRef.current = lastDayKey;
        onRequestLater();
      }
    },
    [days, firstDayKey, lastDayKey, onRequestEarlier, onRequestLater],
  );

  const displayMonthLabel = useMemo(
    () => formatYearMonth(displayMonth, locale),
    [displayMonth, locale],
  );
  const uprightMonth = /^(zh|ja|ko)(-|$)/i.test(locale);

  return (
    <section className="relative flex min-h-0 flex-1 overflow-hidden bg-background pc:hidden">
      <div
        role="group"
        aria-label={displayMonthLabel}
        className="pointer-events-none absolute inset-y-0 start-0 z-10 flex w-[34px] items-center justify-center border-e border-divider bg-surface"
      >
        <span
          aria-hidden="true"
          className={cn(
            "text-center text-sm font-semibold leading-6 text-palette-emerald-700 dark:text-palette-emerald-400",
            uprightMonth
              ? "whitespace-pre"
              : "shrink-0 -rotate-90 whitespace-nowrap",
          )}
        >
          {uprightMonth
            ? Array.from(displayMonthLabel.replace(/\s/g, "")).join("\n")
            : displayMonthLabel}
        </span>
      </div>
      <div
        ref={scrollerRef}
        data-testid="calendar-agenda-scroll"
        onScroll={handleScroll}
        className="min-h-0 min-w-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain ps-[34px]"
      >
        <div
          className="relative w-full"
          style={{ height: `${virtualizer.getTotalSize()}px` }}
        >
          {virtualRows.map((virtualRow) => {
            const date = days[virtualRow.index];
            if (!date) return null;
            const key = date.format("YYYY-MM-DD");
            const activities = activitiesByDate[key] ?? [];
            const workouts = workoutsByDate[key] ?? [];
            const { standaloneActivities } = groupCalendarDaySessions(
              workouts,
              activities,
            );
            const competitions = competitionEventsByDate[key] ?? [];
            const rangeCompetitions = competitions.filter(
              (event) => event.endDate && event.endDate !== event.startDate,
            );
            const displayedCompetitions = competitions.filter(
              (event) =>
                !event.endDate ||
                event.endDate === event.startDate ||
                event.startDate === key,
            );
            const tags = visibleTags({
              activities: standaloneActivities,
              competitions: displayedCompetitions,
              workouts,
              translate,
              proposalMarks,
            });
            const itemCount =
              standaloneActivities.length +
              workouts.length +
              displayedCompetitions.length;
            const hasTraining = activities.length > 0 || workouts.length > 0;
            const actualLoad = tssByDate[key] ?? 0;
            const plannedLoad = getPlannedWorkoutLoad(workouts.filter((workout) => proposalMarks?.get(workout.id)?.side !== "before"));
            const isToday = key === todayKey;
            const isHighlighted = highlightedDateSet.has(key);

            return (
              <button
                key={key}
                data-date={key}
                data-calendar-highlighted={isHighlighted || undefined}
                data-index={virtualRow.index}
                data-tap-feedback="false"
                type="button"
                onClick={() => onSelectDate(date)}
                aria-current={isToday ? "date" : undefined}
                aria-pressed={key === selectedKey}
                style={{
                  height: TIMELINE_ROW_HEIGHT,
                  transform: `translateY(${virtualRow.start}px)`,
                  WebkitTapHighlightColor: "transparent",
                }}
                className={cn(
                  "absolute start-0 top-0 grid h-[90px] min-h-0 w-full touch-manipulation grid-cols-[86px_minmax(0,1fr)] overflow-hidden text-start focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  isHighlighted && "z-10 ring-2 ring-inset ring-brand animate-pulse",
                )}
              >
                <span
                  className={cn(
                    "relative flex flex-col items-start justify-start border-b border-e border-divider px-3 py-3",
                    isToday
                      ? "bg-palette-sky-100/85 dark:bg-palette-sky-950/45"
                      : "bg-secondary",
                  )}
                >
                  <span
                    className={cn(
                      "text-caption font-semibold uppercase",
                      isToday
                        ? "text-palette-sky-700 dark:text-palette-sky-300"
                        : "text-muted-foreground",
                    )}
                  >
                    {weekdayFormatter.format(date.toDate())}
                  </span>
                  <span className="mt-1 text-display font-semibold leading-none tabular-nums text-foreground">
                    {date.date()}
                  </span>
                  {isToday ? (
                    <span
                      className="mt-2 h-0.5 w-5 bg-palette-sky-500 dark:bg-palette-sky-300"
                      aria-hidden="true"
                    />
                  ) : null}
                </span>
                <span
                  className={cn(
                    "relative flex min-h-0 min-w-0 items-start gap-2 overflow-hidden border-b border-divider px-3 py-3",
                    isToday
                      ? "bg-palette-sky-50 dark:bg-palette-sky-950/20"
                      : "bg-background",
                  )}
                >
                  {rangeCompetitions.slice(0, 2).map((event, lane) => (
                    <span
                      key={`rail-${event.id}`}
                      aria-hidden="true"
                      className={cn(
                        "absolute bottom-0 top-0 w-1.5 bg-palette-fuchsia-300 dark:bg-palette-fuchsia-500/45",
                        key === event.startDate && "rounded-t-full",
                        key === event.endDate && "rounded-b-full",
                      )}
                      style={{ left: 5 + lane * 8 }}
                    />
                  ))}
                  <MobileCalendarSessionTags
                    className={
                      rangeCompetitions.length > 0 ? "pl-4" : undefined
                    }
                    itemCount={itemCount}
                    tags={tags.map((tag) => ({
                      ...tag,
                      className: tag.className,
                    }))}
                  >
                    {itemCount === 0 &&
                    rangeCompetitions.length === 0 &&
                    !(activePlan && isPlanDateNotGenerated(activePlan, key)) ? (
                      <span className="text-mobile-caption pc:text-xs text-muted-foreground">
                        {t("rest")}
                      </span>
                    ) : null}
                  </MobileCalendarSessionTags>
                  {hasTraining ? (
                    <MobileCalendarDayLoad
                      actualLoad={actualLoad}
                      plannedLoad={plannedLoad}
                    />
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
