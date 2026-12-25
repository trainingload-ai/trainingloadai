"use client";

import React from "react";
import dayjs, { type Dayjs } from "dayjs";
import { CalendarRangeIcon, Layers01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import type { Activity } from "@/api/activities";
import {
  useCalendarDayMarkers,
  type CalendarDayMarker,
} from "@/api/calendar-markers";
import type { CompetitionEvent } from "@/api/competition-events";
import type { PlanWorkout } from "@/api/plans";
import type {
  WorkoutEditorInitialValue,
  WorkoutEditorPayload,
} from "@/components/plan/WorkoutEditorSheet";
import { Button } from "@/components/ui/button";
import { CalendarGridPreview } from "@/components/layout/MainPageSkeleton";
import { todayColumnBgClassName } from "@/components/ui/today-highlight";
import { getLocalizedActivityTitle } from "@/lib/activity-title";
import { calendarWeekLabel } from "@/lib/calendar-week-label";
import { cn } from "@/lib/utils";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { useMobileNavigation } from "@/components/mobile-app/components/MobileNavigationProvider";
import { MobileSidePage } from "@/components/mobile-app/components/MobileSidePage";
import { MobileSidePageTrigger } from "@/components/mobile-app/components/MobileSidePageTrigger";
import { MobileTopBarAction } from "@/components/mobile-app/components/MobileTopBar";
import { useMobileEdgeSwipe } from "@/components/mobile-app/hooks/use-mobile-edge-swipe";
import { usePcViewport } from "@/hooks/use-mobile";
import { isRollingPlan } from "@/lib/rolling-plan";
import { useSetPageTitle } from "@/hooks/useSetPageTitle";
import type { MobileCalendarSheetPage } from "./components/MobileCalendarDaySheet";
import {
  CalendarEditingDialogs,
  useCalendarEditing,
} from "./components/calendar-editing";
import { useCalendarViewModel } from "./components/useCalendarViewModel";
import {
  calendarInitialFetchRange,
  calendarScrollFetchRange,
  startOfCalendarWeek,
  type CalendarDateWindowYmd,
} from "./components/utils";
import { useCalendarScrollPosition } from "./components/use-calendar-scroll-position";
import { requestCalendarDateCenter } from "./components/use-calendar-week-scroll";
import { toast } from "sonner";
import type { CalendarDateContext } from "@shared/plan-calendar-draft";
import { useCoachPanel } from "@/components/coach-panel/CoachPanelProvider";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import {
  buildCalendarDraftCoachPrompt,
  CalendarDraftActionBar,
} from "./components/CalendarDraftActionBar";
import { useCalendarWorkingDraft } from "./components/use-calendar-working-draft";
import { calendarWorkingProjection } from "./components/calendar-working-draft-model";
import {
  calendarEditMoveSource,
  projectCalendarEdits,
} from "./components/calendar-edit-draft";
import {
  calendarToday,
  canMoveCalendarWorkout,
} from "./components/calendar-move-model";
import { canDropCalendarWorkout } from "./components/calendar-workout-drop";
import type { CalendarCreateKind } from "./components/calendar-context-actions";
import { calendarChangeLabel } from "./components/calendar-change-label";
import { isCalendarDate } from "@shared/plan-calendar";
import {
  coachWorkspaceBridge,
  useCoachWorkspaceBridge,
} from "@/components/coach-panel/coach-workspace-bridge";
import {
  calendarActivityClassName,
  calendarCompetitionClassName,
  calendarMarkerColors,
  calendarWorkoutClassName,
} from "./components/calendar-colors";
import { calendarWeekdayLabels } from "./components/calendar-weekday-labels";
import { useCalendarWeekStartsOn } from "@/lib/calendar-week-start";

const CalendarMonthView = React.lazy(async () => ({
  default: (await import("./components/CalendarMonthView")).CalendarMonthView,
}));

const MobileCalendarTimeline = React.lazy(async () => ({
  default: (await import("./components/MobileCalendarTimeline"))
    .MobileCalendarTimeline,
}));

const MobileCalendarMonthPanel = dynamic(
  () =>
    import("./components/MobileCalendarMonthPanel").then(
      (module) => module.MobileCalendarMonthPanel,
    ),
  { ssr: false },
);

const MobileCalendarDaySheet = dynamic(
  () =>
    import("./components/MobileCalendarDaySheet").then(
      (module) => module.MobileCalendarDaySheet,
    ),
  { ssr: false },
);

const CompetitionEventDialog = dynamic(
  () =>
    import("@/components/competition/competition-event-dialog").then(
      (module) => module.CompetitionEventDialog,
    ),
  { ssr: false },
);

const PlanTemplateLibraryDialog = dynamic(
  () =>
    import("@/components/plan/plan-template-library-dialog").then(
      (module) => module.PlanTemplateLibraryDialog,
    ),
  { ssr: false },
);

const LazyWorkoutEditorSheet = dynamic(
  () =>
    import("@/components/plan/WorkoutEditorSheet").then(
      (module) => module.WorkoutEditorSheet,
    ),
  { ssr: false },
);

const NEW_DRAFT_WORKOUT_INITIAL: WorkoutEditorInitialValue = {
  text: "work 45m",
  sportType: "RUN",
  sportDefinitionCode: "ROAD_RUNNING",
};

const MOBILE_AGENDA_EXTENSION_MONTHS = 2;
const INITIAL_MOBILE_PREVIEW_BEFORE_DAYS = 7;

function formatUtcCalendarDate(
  ymd: string,
  locale: string,
  options: Intl.DateTimeFormatOptions,
): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Intl.DateTimeFormat(locale, {
    ...options,
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

function summarizeInitialDayItem(
  item: {
    kind: "marker" | "competition" | "workout" | "activity";
    label: string;
    className: string;
    id: string;
  },
) {
  return (
    <span
      key={item.id}
      className={`block truncate rounded-badge px-2 py-1 text-caption font-medium ${item.className}`}
    >
      {item.label}
    </span>
  );
}

function CalendarInitialSurface({
  anchorDate,
  locale,
  centered,
  today,
  workoutsByDate,
  activitiesByDate,
  competitionEventsByDate,
  markersByDate,
}: {
  anchorDate: Dayjs;
  locale: string;
  centered: boolean;
  today?: string;
  workoutsByDate: Record<string, PlanWorkout[]>;
  activitiesByDate: Record<string, Activity[]>;
  competitionEventsByDate: Record<string, CompetitionEvent[]>;
  markersByDate: Record<string, CalendarDayMarker>;
}) {
  const weekStartsOn = useCalendarWeekStartsOn();
  const anchorKey = anchorDate.format("YYYY-MM-DD");
  const u = useTranslations();
  const tActivityTitle = useTranslations("ActivityTitle");
  const firstWeek = startOfCalendarWeek(anchorDate, weekStartsOn);
  const monthHeaderLabel = formatUtcCalendarDate(anchorKey, locale, {
    year: "numeric",
    month: "short",
  });
  const weekdayLabels = React.useMemo(
    () => calendarWeekdayLabels(locale, weekStartsOn),
    [locale, weekStartsOn],
  );

  const previewDays = React.useMemo(() => {
    const start = anchorDate
      .startOf("day")
      .subtract(INITIAL_MOBILE_PREVIEW_BEFORE_DAYS, "day");
    return Array.from(
      { length: INITIAL_MOBILE_PREVIEW_BEFORE_DAYS * 2 + 1 },
      (_, index) => start.add(index, "day"),
    );
  }, [anchorDate]);

  const collectDayItems = (dateKey: string) => {
    const items: Array<{
      id: string;
      kind: "marker" | "competition" | "workout" | "activity";
      label: string;
      className: string;
    }> = [];
    const marker = markersByDate[dateKey];
    if (marker) {
      const noteLine = marker.note?.split("\n")[0]?.trim();
      items.push({
        id: `m-${marker.id}`,
        kind: "marker",
        label: noteLine || marker.type,
        className:
          calendarMarkerColors[
            marker.type as keyof typeof calendarMarkerColors
          ]?.surface ?? calendarActivityClassName,
      });
    }
    for (const event of competitionEventsByDate[dateKey] ?? []) {
      if (items.length >= 3) break;
      items.push({
        id: `c-${event.id}`,
        kind: "competition",
        label: event.title || event.sportType,
        className: calendarCompetitionClassName,
      });
    }
    for (const workout of workoutsByDate[dateKey] ?? []) {
      if (items.length >= 3) break;
      items.push({
        id: `w-${workout.id}`,
        kind: "workout",
        label: workout.name?.trim() || workout.sportType,
        className: calendarWorkoutClassName(workout),
      });
    }
    for (const activity of activitiesByDate[dateKey] ?? []) {
      if (items.length >= 3) break;
      items.push({
        id: `a-${activity.id ?? dateKey}`,
        kind: "activity",
        label: getLocalizedActivityTitle(
          activity,
          tActivityTitle,
          activity.sportType || tActivityTitle("untitled"),
        ),
        className: calendarActivityClassName,
      });
    }
    return items;
  };

  return (
    <div
      data-testid="calendar-ssr-surface"
      className="flex h-full min-h-0 flex-1 flex-col overflow-hidden"
    >
      {/* Mobile SSR first-paint timeline shell (exact 90px row geometry) */}
      <section className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-background pc:hidden">
        <div className="flex shrink-0 items-center justify-between bg-surface px-3 py-2">
          <span className="text-xs font-semibold tracking-tight text-brand-text">
            {monthHeaderLabel}
          </span>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden">
          <div className="relative top-1/2 -translate-y-1/2">
            {previewDays.map((day) => {
              const key = day.format("YYYY-MM-DD");
              const weekday = formatUtcCalendarDate(key, locale, {
                weekday: "short",
              });
              const items = collectDayItems(key);
              const isAnchor = key === anchorKey;
              return (
                <div
                  key={key}
                  className="grid h-[90px] grid-cols-[86px_minmax(0,1fr)]"
                >
                  <div
                    className={cn(
                      "px-3 py-3",
                      isAnchor ? "bg-brand-soft" : "bg-secondary",
                    )}
                  >
                    <div className="text-caption font-semibold uppercase text-muted-foreground">
                      {weekday}
                    </div>
                    <div className="mt-1 text-display font-semibold leading-none tabular-nums">
                      {day.date()}
                    </div>
                  </div>
                  <div className="flex min-w-0 items-start gap-2 overflow-hidden p-3">
                    {items.map(summarizeInitialDayItem)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
      <CalendarGridPreview
        weekdays={weekdayLabels}
        summaryLabel={u("dashboard.overview.groups.weeklySummary")}
        centered={centered}
        renderWeekLabel={(offset) =>
          calendarWeekLabel(
            firstWeek.add(offset + (weekStartsOn === 0 ? 1 : 0), "day"),
          )
        }
        renderDay={(offset) => {
          const day = firstWeek.add(offset, "day");
          const key = day.format("YYYY-MM-DD");
          const selected = key === anchorKey;
          return (
            <div
              className={cn(
                "flex h-full flex-col gap-1 overflow-hidden rounded-control p-2",
                key === today
                  ? todayColumnBgClassName
                  : today && key < today
                    ? "bg-background dark:bg-card/55"
                    : "bg-card",
                selected && "ring-2 ring-inset ring-brand/70",
              )}
            >
              <span className="text-body font-medium tabular-nums">
                {day.date()}
              </span>
              {collectDayItems(key).map(summarizeInitialDayItem)}
            </div>
          );
        }}
      />
    </div>
  );
}

function MobileTodayDayBadge() {
  const [todayDayOfMonth, setTodayDayOfMonth] = React.useState<number | null>(
    null,
  );

  React.useEffect(() => {
    const syncToday = () => {
      setTodayDayOfMonth(dayjs().date());
    };
    syncToday();
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        syncToday();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  return (
    <span
      aria-hidden="true"
      className="grid size-6 place-items-center rounded-control bg-muted text-caption font-semibold tabular-nums leading-none"
    >
      {todayDayOfMonth ?? ""}
    </span>
  );
}

export function CalendarPageClient({
  initialAnchorDate,
  initialWindow,
}: {
  initialAnchorDate?: string;
  initialWindow?: CalendarDateWindowYmd;
} = {}) {
  const t = useTranslations("Calendar");
  const tHeader = useTranslations("CalendarHeader");
  const tMove = useTranslations("CalendarMove");
  const tDialog = useTranslations("ViewWorkoutDialog");
  const tCreate = useTranslations("CalendarExperience.createWorkout");
  const tWorkingDraft = useTranslations("CalendarMove.workingDraft");
  const locale = useLocale();
  const coachPanel = useCoachPanel();
  const publicDemo = usePublicDemo();
  const searchParams = useSearchParams();
  const rawDateParam = searchParams?.get("date") ?? null;
  const urlDateParam = isCalendarDate(rawDateParam) ? rawDateParam : null;
  const resolvedInitialAnchorYmd =
    urlDateParam ?? initialAnchorDate ?? dayjs().format("YYYY-MM-DD");
  const initialDateRef = React.useRef<dayjs.Dayjs>(
    dayjs(resolvedInitialAnchorYmd),
  );
  const initialMonthKeyRef = React.useRef<string>(
    initialDateRef.current.format("YYYY-MM"),
  );
  const resolvedInitialWindow = React.useMemo(() => {
    if (initialWindow?.start && initialWindow?.end) {
      return {
        start: dayjs(initialWindow.start),
        end: dayjs(initialWindow.end),
      };
    }
    return calendarInitialFetchRange(initialDateRef.current);
  }, [initialWindow?.end, initialWindow?.start]);

  const pcViewport = usePcViewport();
  const isPc = pcViewport === true;
  const isMobileLayout = pcViewport === false;
  const {
    currentMonth,
    setCurrentMonth,
    displayedMonth: scrolledMonth,
    showMonth,
    scroll,
    resetScrollAnchor,
  } = useCalendarScrollPosition(
    () => initialDateRef.current.startOf("month"),
    initialDateRef.current,
  );
  const displayedMonth = isPc ? scrolledMonth : currentMonth;
  const [displayMode, setDisplayMode] = React.useState<"week" | "month">(
    "month",
  );
  const [navigationDirection, setNavigationDirection] = React.useState<1 | -1>(
    1,
  );
  const [selectedPlanWorkout, setSelectedPlanWorkout] =
    React.useState<PlanWorkout | null>(null);
  const [selectedCompetitionEvent, setSelectedCompetitionEvent] =
    React.useState<CompetitionEvent | null>(null);
  const [templatesOpen, setTemplatesOpen] = React.useState(false);
  const [creatingDraftDate, setCreatingDraftDate] = React.useState<
    string | null
  >(null);
  const [monthOpen, setMonthOpen] = React.useState(false);
  const [daySheetOpen, setDaySheetOpen] = React.useState(false);
  const [selectedActivity, setSelectedActivity] =
    React.useState<Activity | null>(null);
  const workoutDetailsTrigger = React.useRef<HTMLElement | null>(null);
  const [mobileSheetPage, setMobileSheetPage] =
    React.useState<MobileCalendarSheetPage>({ kind: "day" });
  const [mobileAgendaWindow, setMobileAgendaWindow] = React.useState(
    () => resolvedInitialWindow,
  );
  const [desktopWindowExpanded, setDesktopWindowExpanded] =
    React.useState(false);

  const mobileAgendaRange = React.useMemo(
    () => ({
      start: mobileAgendaWindow.start,
      end: mobileAgendaWindow.end,
    }),
    [mobileAgendaWindow],
  );
  const isInitialDesktopWindow =
    !desktopWindowExpanded &&
    currentMonth.format("YYYY-MM") === initialMonthKeyRef.current;
  const requestedCalendarRange = React.useMemo(() => {
    if (!isPc) return mobileAgendaRange;
    if (isInitialDesktopWindow) return resolvedInitialWindow;
    return calendarScrollFetchRange(currentMonth);
  }, [
    currentMonth,
    isInitialDesktopWindow,
    isPc,
    mobileAgendaRange,
    resolvedInitialWindow,
  ]);
  useSetPageTitle(t("page.title"));

  // Reuse the hydrated window immediately. Only load metrics need a client fetch.
  const {
    weeks,
    selectedDate,
    setSelectedDate,
    selectedWeek,
    selectedActivities,
    selectedCompetitionEvents,
    activePlanId,
    activePlan,
    activitiesByDate,
    workoutsByDate: publishedWorkoutsByDate,
    competitionEventsByDate,
    tssByDate,
    range,
  } = useCalendarViewModel(
    currentMonth,
    requestedCalendarRange,
    displayedMonth,
    isPc,
    initialDateRef.current,
    true,
  );
  const [draftConflictContext, setDraftConflictContext] =
    React.useState<CalendarDateContext | null>(null);
  const workingDraft = useCalendarWorkingDraft(activePlanId ?? "", undefined, {
    onDateConflict: setDraftConflictContext,
  });
  const {
    draft: workingDraftData,
    mutation: draftMutation,
    busy: draftBusy,
  } = workingDraft;
  const activeWorkingDraft =
    workingDraftData &&
    workingDraftData.edits.length > 0 &&
    !["DISCARDED", "APPLIED"].includes(workingDraftData.stage)
      ? workingDraftData
      : null;
  const draftProjectionModel = React.useMemo(
    () => calendarWorkingProjection(workingDraftData),
    [workingDraftData],
  );
  const projection = React.useMemo(() => {
    return draftProjectionModel &&
      Object.keys(draftProjectionModel.entries).length
      ? projectCalendarEdits(publishedWorkoutsByDate, {
          batchId: draftProjectionModel.batchId,
          entries: draftProjectionModel.entries,
        })
      : null;
  }, [publishedWorkoutsByDate, draftProjectionModel]);
  const workoutsByDate = projection?.workoutsByDate ?? publishedWorkoutsByDate;
  const mobileMarkerStart = mobileAgendaWindow.start.format("YYYY-MM-DD");
  const mobileMarkerEnd = mobileAgendaWindow.end.format("YYYY-MM-DD");
  const { data: mobileDayMarkers = [] } = useCalendarDayMarkers(
    mobileMarkerStart,
    mobileMarkerEnd,
    !isPc,
  );
  const mobileMarkersByDate = React.useMemo(() => {
    const map: Record<string, CalendarDayMarker> = {};
    for (const marker of mobileDayMarkers) {
      map[marker.date] = marker;
    }
    return map;
  }, [mobileDayMarkers]);
  const mobileAgendaDays = React.useMemo(() => {
    const start = mobileAgendaWindow.start.startOf("day");
    const end = mobileAgendaWindow.end.endOf("day");
    const dayCount = end.diff(start, "day");
    return Array.from({ length: dayCount + 1 }, (_, index) =>
      start.add(index, "day"),
    );
  }, [mobileAgendaWindow]);
  const extendMobileAgendaEarlier = React.useCallback(() => {
    setMobileAgendaWindow((current) => ({
      ...current,
      start: current.start
        .subtract(MOBILE_AGENDA_EXTENSION_MONTHS, "month")
        .startOf("month"),
    }));
  }, []);
  const extendMobileAgendaLater = React.useCallback(() => {
    setMobileAgendaWindow((current) => ({
      ...current,
      end: current.end
        .add(MOBILE_AGENDA_EXTENSION_MONTHS, "month")
        .endOf("month"),
    }));
  }, []);

  const currentCompetitionEvent = React.useMemo(() => {
    if (!selectedCompetitionEvent) return null;
    for (const events of Object.values(competitionEventsByDate)) {
      const current = events.find(
        (event) => event.id === selectedCompetitionEvent.id,
      );
      if (current) return current;
    }
    return selectedCompetitionEvent;
  }, [competitionEventsByDate, selectedCompetitionEvent]);

  React.useEffect(() => {
    setDisplayMode(isMobileLayout ? "week" : "month");
  }, [isMobileLayout]);

  const effectiveDisplayMode = isMobileLayout ? displayMode : "month";

  const ensureMobileAgendaWindowContains = React.useCallback(
    (date: dayjs.Dayjs) => {
      setMobileAgendaWindow((current) => {
        if (
          !date.isBefore(current.start, "day") &&
          !date.isAfter(current.end, "day")
        ) {
          return current;
        }
        // Re-anchor around far jumps (C07 / CB03) instead of merging a >400d window.
        return {
          start: date
            .subtract(MOBILE_AGENDA_EXTENSION_MONTHS, "month")
            .startOf("month"),
          end: date
            .add(MOBILE_AGENDA_EXTENSION_MONTHS, "month")
            .endOf("month"),
        };
      });
    },
    [],
  );

  const applySelectedDate = React.useCallback(
    (nextDate: dayjs.Dayjs) => {
      setSelectedCompetitionEvent(null);
      setSelectedDate(nextDate);
      if (isPc) {
        showMonth(nextDate);
      } else {
        setCurrentMonth((month) =>
          nextDate.isSame(month, "month") ? month : nextDate.startOf("month"),
        );
        ensureMobileAgendaWindowContains(nextDate);
      }
    },
    [
      ensureMobileAgendaWindowContains,
      isPc,
      setCurrentMonth,
      setSelectedDate,
      showMonth,
    ],
  );

  const openWorkoutDetails = React.useCallback(
    (workout: PlanWorkout | null) => {
      if (workout) {
        workoutDetailsTrigger.current =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
      }
      setSelectedPlanWorkout(workout);
    },
    [],
  );

  const handleSelectWorkout = React.useCallback(
    (workout: PlanWorkout, date: dayjs.Dayjs) => {
      applySelectedDate(date);
      openWorkoutDetails(workout);
      if (isPc) setDaySheetOpen(true);
    },
    [applySelectedDate, isPc, openWorkoutDetails],
  );

  const handlePcSelectDate = React.useCallback(
    (date: dayjs.Dayjs) => {
      applySelectedDate(date);
      setDaySheetOpen(true);
    },
    [applySelectedDate],
  );

  const openMobileSheet = React.useCallback(
    (page: MobileCalendarSheetPage = { kind: "day" }) => {
      setMobileSheetPage(page);
      setDaySheetOpen(true);
    },
    [],
  );

  const handleMobileActivity = React.useCallback(
    (activity: Activity) => openMobileSheet({ kind: "activity", activity }),
    [openMobileSheet],
  );

  const handleMobileDayPress = React.useCallback(
    (date: dayjs.Dayjs) => {
      applySelectedDate(date);
      setMonthOpen(false);
      openMobileSheet({ kind: "day" });
    },
    [applySelectedDate, openMobileSheet],
  );

  const navigateMonth = React.useCallback(
    (direction: 1 | -1, fromMonth?: string) => {
      setDesktopWindowExpanded(true);
      setNavigationDirection(direction);
      const sourceMonth = fromMonth ? dayjs(`${fromMonth}-01`) : displayedMonth;
      const targetMonth = sourceMonth.add(direction, "month").startOf("month");
      const targetDate = targetMonth.date(
        Math.min(selectedDate.date(), targetMonth.daysInMonth()),
      );
      // Anchor on targetDate (WC01A) so month-end dates stay visible in viewport
      // while displayedMonth stays locked to targetMonth until manual scroll.
      resetScrollAnchor(targetDate);
      setCurrentMonth(targetMonth);
      setSelectedDate(targetDate);
    },
    [
      displayedMonth,
      resetScrollAnchor,
      selectedDate,
      setCurrentMonth,
      setSelectedDate,
    ],
  );

  const navigateWeek = React.useCallback(
    (direction: 1 | -1) => {
      setNavigationDirection(direction);
      applySelectedDate(selectedDate.add(direction * 7, "day"));
    },
    [applySelectedDate, selectedDate],
  );

  const handlePrev = React.useCallback(() => {
    if (effectiveDisplayMode === "week") {
      navigateWeek(-1);
      return;
    }
    navigateMonth(-1);
  }, [effectiveDisplayMode, navigateMonth, navigateWeek]);

  const handleNext = React.useCallback(() => {
    if (effectiveDisplayMode === "week") {
      navigateWeek(1);
      return;
    }
    navigateMonth(1);
  }, [effectiveDisplayMode, navigateMonth, navigateWeek]);

  const jumpToDate = React.useCallback(
    (date: dayjs.Dayjs) => {
      if (date.format("YYYY-MM") !== initialMonthKeyRef.current) {
        setDesktopWindowExpanded(true);
      }
      setNavigationDirection(1);
      setCurrentMonth(date.startOf("month"));
      resetScrollAnchor(date);
      setSelectedDate(date);
      ensureMobileAgendaWindowContains(date);
      setMonthOpen(false);
    },
    [
      ensureMobileAgendaWindowContains,
      resetScrollAnchor,
      setCurrentMonth,
      setSelectedDate,
    ],
  );
  const handleToday = React.useCallback(
    () => jumpToDate(dayjs()),
    [jumpToDate],
  );
  const handleScrollWeek = React.useCallback(
    (week: string, month: string) => {
      if (month !== initialMonthKeyRef.current) {
        setDesktopWindowExpanded(true);
      }
      scroll.onScrollWeek(week, month);
    },
    [scroll],
  );
  const { focusDate, focusWorkout } = useCoachWorkspaceBridge();
  const [revealedWorkout, setRevealedWorkout] = React.useState<{
    id: string;
    side: "before" | "after";
    date: string;
  } | null>(null);
  const appliedUrlDateRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!urlDateParam) {
      appliedUrlDateRef.current = null;
      return;
    }
    if (appliedUrlDateRef.current === urlDateParam) return;
    appliedUrlDateRef.current = urlDateParam;
    requestCalendarDateCenter(urlDateParam);
    jumpToDate(dayjs(urlDateParam));
    coachWorkspaceBridge.highlightDates([urlDateParam], 1200);
  }, [urlDateParam, jumpToDate]);

  React.useEffect(() => {
    if (!isCalendarDate(focusDate)) return;
    requestCalendarDateCenter(focusDate);
    jumpToDate(dayjs(focusDate));
    coachWorkspaceBridge.highlightDates([focusDate], 1200);
    setRevealedWorkout(
      focusWorkout ? { ...focusWorkout, date: focusDate } : null,
    );
    coachWorkspaceBridge.setFocusDate(null);
  }, [focusDate, focusWorkout, jumpToDate]);
  React.useEffect(() => {
    if (isPc || !revealedWorkout) return;
    const course = (workoutsByDate[revealedWorkout.date] ?? []).find(
      (workout) =>
        workout.id.replace(/^original:/, "") === revealedWorkout.id &&
        (!projection?.marks.has(workout.id) ||
          projection.marks.get(workout.id)?.side === revealedWorkout.side),
    );
    if (!course) return;
    setMobileSheetPage({ kind: "workout", workout: course });
    setDaySheetOpen(true);
    setRevealedWorkout(null);
  }, [isPc, revealedWorkout, workoutsByDate, projection]);
  React.useEffect(() => {
    if (!isPc || !revealedWorkout) return;
    const timer = setTimeout(() => setRevealedWorkout(null), 2400);
    return () => clearTimeout(timer);
  }, [isPc, revealedWorkout]);

  useMobileEdgeSwipe(() => setMonthOpen(true), !monthOpen);
  useMobileNavigation({
    leading: (
      <MobileSidePageTrigger
        onToggle={() => setMonthOpen((open) => !open)}
        openLabel={tHeader("calendarLabel")}
      >
        <HugeIcon icon={CalendarRangeIcon} aria-hidden="true" />
      </MobileSidePageTrigger>
    ),
    trailing: (
      <MobileTopBarAction
        onClick={handleToday}
        aria-label={tHeader("today")}
        edge="trailing"
      >
        <MobileTodayDayBadge />
      </MobileTopBarAction>
    ),
  });

  const monthLabel = React.useMemo(() => {
    const labelDate =
      effectiveDisplayMode === "week" ? selectedDate : displayedMonth;
    return formatUtcCalendarDate(labelDate.format("YYYY-MM-DD"), locale, {
      year: "numeric",
      month: "long",
    });
  }, [locale, displayedMonth, effectiveDisplayMode, selectedDate]);

  const handlePcSelectWorkout = React.useCallback(
    (workout: PlanWorkout, date: dayjs.Dayjs) => {
      setSelectedActivity(null);
      handleSelectWorkout(workout, date);
    },
    [handleSelectWorkout],
  );

  const handlePcSelectActivity = React.useCallback(
    (activity: Activity, date: dayjs.Dayjs) => {
      setSelectedPlanWorkout(null);
      setSelectedDate(date);
      setSelectedActivity(activity);
      setDaySheetOpen(true);
    },
    [setSelectedDate],
  );

  const canEditInDraft = React.useCallback(
    (workout: PlanWorkout) =>
      !draftBusy &&
      !workout.id.startsWith("original:") &&
      canMoveCalendarWorkout(workout),
    [draftBusy],
  );

  const stageDraftUpdate = React.useCallback(
    (
      workout: PlanWorkout,
      targetDate: string,
      payload?: WorkoutEditorPayload,
    ) => {
      const original = workingDraftData?.workouts[workout.id] as
        | PlanWorkout
        | undefined;
      return {
        kind: "UPDATE" as const,
        workoutId: workout.id,
        expectedRevision: original?.revision ?? workout.revision ?? 0,
        targetDate,
        intent: "MOVE" as const,
        ...(payload
          ? {
              workout: {
                sportType: payload.sportType,
                sportDefinitionCode: payload.sportDefinitionCode,
                name: payload.name,
                notes: payload.notes,
                poolLength: payload.poolLength,
                poolLengthUnit: payload.poolLengthUnit,
                definition: payload.definition,
              },
            }
          : {}),
      };
    },
    [workingDraftData],
  );

  const moveWorkoutInDraft = React.useCallback(
    (workout: PlanWorkout, targetDate: string) => {
      if (!canEditInDraft(workout) || !canDropCalendarWorkout(workout, targetDate))
        return;
      const original = workingDraftData?.workouts[workout.id] as
        | PlanWorkout
        | undefined;
      const baseWorkout = original ?? workout;
      if (
        typeof baseWorkout.dayOffset === "number" &&
        baseWorkout.scheduledDate
      ) {
        const deltaDays = dayjs(targetDate)
          .startOf("day")
          .diff(dayjs(baseWorkout.scheduledDate).startOf("day"), "day");
        if (baseWorkout.dayOffset + deltaDays < 0) {
          toast.error(
            locale.startsWith("zh")
              ? "无法移至主计划开始日期之前"
              : "Cannot move workout before the plan start date",
          );
          return;
        }
      }
      draftMutation.mutate({
        action: "patch",
        edits: [stageDraftUpdate(workout, targetDate)],
      });
    },
    [
      canEditInDraft,
      draftMutation,
      locale,
      stageDraftUpdate,
      workingDraftData,
    ],
  );

  const saveWorkoutEditInDraft = React.useCallback(
    async (workout: PlanWorkout, payload: WorkoutEditorPayload) => {
      if (!canEditInDraft(workout) || !workout.scheduledDate) return;
      await draftMutation.mutateAsync({
        action: "patch",
        edits: [stageDraftUpdate(workout, workout.scheduledDate, payload)],
      });
    },
    [canEditInDraft, draftMutation, stageDraftUpdate],
  );

  const removeWorkoutInDraft = React.useCallback(
    (workout: PlanWorkout) => {
      if (!canEditInDraft(workout)) return;
      const original = workingDraftData?.workouts[workout.id] as
        | PlanWorkout
        | undefined;
      draftMutation.mutate({
        action: "patch",
        edits: [
          {
            kind: "DELETE",
            workoutId: workout.id,
            expectedRevision: original?.revision ?? workout.revision ?? 0,
          },
        ],
      });
    },
    [canEditInDraft, draftMutation, workingDraftData],
  );

  const undoWorkoutInDraft = React.useCallback(
    (workout: PlanWorkout) => {
      if (draftBusy) return;
      draftMutation.mutate({
        action: "undo",
        workoutIds: [workout.id.replace(/^original:/, "")],
      });
    },
    [draftBusy, draftMutation],
  );

  const addWorkoutInDraft = React.useCallback(
    async (targetDate: string, payload: WorkoutEditorPayload) => {
      if (draftBusy) return;
      await draftMutation.mutateAsync({
        action: "patch",
        edits: [
          {
            kind: "ADD",
            candidateKey: crypto.randomUUID(),
            targetDate,
            workout: {
              sportType: payload.sportType,
              sportDefinitionCode: payload.sportDefinitionCode,
              name: payload.name,
              notes: payload.notes,
              poolLength: payload.poolLength,
              poolLengthUnit: payload.poolLengthUnit,
              definition: payload.definition,
            },
          },
        ],
      });
    },
    [draftBusy, draftMutation],
  );

  const getCalendarMoveWorkout = React.useCallback(
    (workout: PlanWorkout) => {
      if (draftBusy) return undefined;
      if (!projection) {
        return canMoveCalendarWorkout(workout) ? workout : undefined;
      }
      const mark = projection.marks.get(workout.id);
      const counterpart =
        mark?.side === "before"
          ? Object.values(projection.workoutsByDate)
              .flat()
              .find(({ id }) => `original:${id}` === workout.id)
          : undefined;
      const source = calendarEditMoveSource(
        draftProjectionModel,
        workout,
        mark,
        counterpart,
      );
      return source && canEditInDraft(source) ? source : undefined;
    },
    [canEditInDraft, draftBusy, draftProjectionModel, projection],
  );

  const presentCalendarWorkout = React.useCallback(
    (workout: PlanWorkout) => {
      const mark = projection?.marks.get(workout.id);
      const revealed =
        revealedWorkout?.id ===
          workout.id.replace(/^(original:|candidate:)/, "") &&
        revealedWorkout.date === workout.scheduledDate &&
        (!mark || revealedWorkout.side === mark.side);
      if (!projection) {
        const belongsToActivePlan = Boolean(
          activePlanId && workout.planId === activePlanId,
        );
        const stageableDelete =
          belongsToActivePlan &&
          canEditInDraft(workout) &&
          workout.capabilities?.delete !== false;
        return stageableDelete
          ? {
              revealed,
              inspector: {
                canDelete: true,
                onDelete: () => removeWorkoutInDraft(workout),
                confirmDelete: false,
              },
            }
          : { revealed };
      }
      const isOriginalPreview =
        mark?.side === "before" || workout.id.startsWith("original:");
      const isDraftAddition = mark?.action === "add";
      const isPendingDelete = mark?.action === "delete";
      const editable = !isOriginalPreview && canEditInDraft(workout);
      const deletable =
        editable && !isDraftAddition && workout.capabilities?.delete !== false;
      const hideDelete = isDraftAddition || isPendingDelete;
      return {
        ...(mark
          ? { mark, caption: calendarChangeLabel(mark, tMove) }
          : {}),
        revealed,
        readOnly: isOriginalPreview,
        inspector: {
          readOnly: isOriginalPreview,
          preferInitialWorkout: Boolean(mark),
          isDraftAddition,
          hideDelete,
          confirmDelete: false,
          canEdit: editable,
          canDelete: deletable,
          onSaveEdit: editable ? saveWorkoutEditInDraft : undefined,
          closeOnSaveEdit: true,
          saveLabel: tMove("stageEdit"),
          onDelete: deletable ? () => removeWorkoutInDraft(workout) : undefined,
          onUndo: mark ? () => undoWorkoutInDraft(workout) : undefined,
          undoLabel: tWorkingDraft("undoShort"),
          undoAriaLabel: tWorkingDraft("undo"),
          undoDisabled: draftBusy,
        },
        contextMenu: !isOriginalPreview
          ? mark || deletable
            ? (trigger: React.ReactElement) => (
                <ContextMenu modal={false}>
                  <ContextMenuTrigger
                    asChild
                    onContextMenu={(event) => event.stopPropagation()}
                  >
                    {trigger}
                  </ContextMenuTrigger>
                  <ContextMenuContent
                    onClick={(event) => event.stopPropagation()}
                  >
                    {mark ? (
                      <ContextMenuItem
                        disabled={draftBusy}
                        onSelect={() => undoWorkoutInDraft(workout)}
                      >
                        {tWorkingDraft("undo")}
                      </ContextMenuItem>
                    ) : null}
                    {deletable ? (
                      <ContextMenuItem
                        disabled={draftBusy}
                        onSelect={() => removeWorkoutInDraft(workout)}
                      >
                        {tDialog("actionDelete")}
                      </ContextMenuItem>
                    ) : null}
                  </ContextMenuContent>
                </ContextMenu>
              )
            : (trigger: React.ReactElement) => trigger
          : undefined,
      };
    },
    [
      activePlanId,
      canEditInDraft,
      draftBusy,
      projection,
      removeWorkoutInDraft,
      revealedWorkout,
      saveWorkoutEditInDraft,
      tDialog,
      tMove,
      tWorkingDraft,
      undoWorkoutInDraft,
    ],
  );

  const editing = useCalendarEditing({ onSelectDate: applySelectedDate });

  const createOnDateInDraft = React.useCallback(
    (kind: CalendarCreateKind, date: Dayjs) => {
      if (kind === "competition") {
        editing.createOnDate(kind, date);
        return;
      }
      if (draftBusy) return;
      const targetYmd = date.format("YYYY-MM-DD");
      if (targetYmd < calendarToday()) return;
      applySelectedDate(date);
      setCreatingDraftDate(targetYmd);
    },
    [applySelectedDate, draftBusy, editing],
  );

  const stageWorkingMove = React.useCallback(
    (workout: PlanWorkout, targetDate: string) => {
      if (
        !projection &&
        (!activePlanId ||
          workout.planId !== activePlanId ||
          !canMoveCalendarWorkout(workout))
      ) {
        void editing.moveWorkout(workout, targetDate);
        return;
      }
      moveWorkoutInDraft(workout, targetDate);
    },
    [activePlanId, editing, moveWorkoutInDraft, projection],
  );

  const effectiveMoveWorkout = draftBusy ? undefined : stageWorkingMove;
  const effectiveCreateOnDate = projection
    ? draftBusy
      ? undefined
      : createOnDateInDraft
    : editing.createOnDate;

  // A deep link gives the server an anchor, but not the user's local date.
  const initialToday = urlDateParam ? undefined : resolvedInitialAnchorYmd;
  const initialSurface = (
    <CalendarInitialSurface
      anchorDate={initialDateRef.current}
      locale={locale}
      centered={Boolean(urlDateParam)}
      today={pcViewport === undefined ? initialToday : calendarToday()}
      workoutsByDate={workoutsByDate}
      activitiesByDate={activitiesByDate}
      competitionEventsByDate={competitionEventsByDate}
      markersByDate={mobileMarkersByDate}
    />
  );

  return (
    <div
      data-testid="calendar-page"
      className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
    >
      {pcViewport === undefined ? (
        initialSurface
      ) : (
        <React.Suspense fallback={initialSurface}>
          {isPc ? (
            <CalendarMonthView
              portalHeaderToToolbar
              header={{
                monthLabel,
                displayMode: effectiveDisplayMode,
                showDisplayModeToggle: false,
                onPrev: handlePrev,
                onNext: handleNext,
                onToday: handleToday,
                currentMonthDate: displayedMonth.toDate(),
                onMonthChange: (date) => {
                  setDesktopWindowExpanded(true);
                  const nextMonth = dayjs(date).startOf("month");
                  const targetDate = nextMonth.date(
                    Math.min(selectedDate.date(), nextMonth.daysInMonth()),
                  );
                  resetScrollAnchor(targetDate);
                  setCurrentMonth(nextMonth);
                  setSelectedDate(targetDate);
                },
                trailingAction: (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1 rounded-control px-2 text-caption font-medium text-muted-foreground hover:text-foreground"
                    onClick={() => setTemplatesOpen(true)}
                  >
                    <HugeIcon
                      icon={Layers01Icon}
                      className="size-3.5"
                      aria-hidden="true"
                    />
                    <span>{tHeader("templates")}</span>
                  </Button>
                ),
              }}
              grid={{
                currentMonth,
                initialMarkerWindow: isInitialDesktopWindow
                  ? initialWindow
                  : undefined,
                visibleMonth: displayedMonth,
                weeks,
                selectedWeek,
                selectedDate,
                displayMode: effectiveDisplayMode,
                navigationDirection,
                onSelectDate: handlePcSelectDate,
                showWeekSummary: true,
                scrollMaxHeight: "100%",
                onSelectCompetition: setSelectedCompetitionEvent,
                onSelectWorkout: handlePcSelectWorkout,
                onSelectActivity: handlePcSelectActivity,
                onMoveWorkout: effectiveMoveWorkout,
                getMoveWorkout: getCalendarMoveWorkout,
                ...scroll,
                onScrollWeek: handleScrollWeek,
                onScrollMonth: navigateMonth,
                onCreateOnDate: effectiveCreateOnDate,
                onRequestMove: projection ? undefined : editing.requestMove,
                onPrev: handlePrev,
                onNext: handleNext,
                activitiesByDate,
                workoutsByDate,
                presentWorkout: presentCalendarWorkout,
                competitionEventsByDate,
                tssByDate,
                range,
                planEndDate:
                  activePlan && !isRollingPlan(activePlan)
                    ? range?.end
                    : undefined,
              }}
            />
          ) : (
            <>
              <MobileSidePage
                open={monthOpen}
                onOpenChange={setMonthOpen}
                title={tHeader("calendarLabel")}
                contentClassName="p-0"
              >
                {monthOpen ? (
                  <MobileCalendarMonthPanel
                    currentMonth={currentMonth}
                    weeks={weeks}
                    selectedDate={selectedDate}
                    onSelectDate={applySelectedDate}
                    onCreateOnDate={effectiveCreateOnDate}
                    onMoveWorkout={effectiveMoveWorkout}
                    getMoveWorkout={getCalendarMoveWorkout}
                    onRequestMoveWorkout={
                      projection ? undefined : editing.requestMove
                    }
                    workoutActions={
                      projection
                        ? { disabled: draftBusy, undo: undoWorkoutInDraft }
                        : undefined
                    }
                    onNavigateMonth={navigateMonth}
                    onSelectActivity={handleMobileActivity}
                    onSelectCompetition={(event) => {
                      setSelectedCompetitionEvent(event);
                      openMobileSheet({ kind: "competition", event });
                    }}
                    onSelectWorkout={(workout, date) => {
                      applySelectedDate(date);
                      openMobileSheet({ kind: "workout", workout });
                    }}
                    activitiesByDate={activitiesByDate}
                    workoutsByDate={workoutsByDate}
                    workoutChangeMarks={projection?.marks}
                    competitionEventsByDate={competitionEventsByDate}
                    tssByDate={tssByDate}
                    activePlan={activePlan}
                    range={range}
                  />
                ) : null}
              </MobileSidePage>
              <MobileCalendarTimeline
                activePlan={activePlan}
                days={mobileAgendaDays}
                selectedDate={selectedDate}
                onRequestEarlier={extendMobileAgendaEarlier}
                onRequestLater={extendMobileAgendaLater}
                onSelectDate={handleMobileDayPress}
                activitiesByDate={activitiesByDate}
                workoutsByDate={workoutsByDate}
                proposalMarks={projection?.marks}
                competitionEventsByDate={competitionEventsByDate}
                markersByDate={mobileMarkersByDate}
                tssByDate={tssByDate}
              />
            </>
          )}
        </React.Suspense>
      )}

      {isMobileLayout && daySheetOpen ? (
        <MobileCalendarDaySheet
          open
          onOpenChange={setDaySheetOpen}
          page={mobileSheetPage}
          onPageChange={setMobileSheetPage}
          onMoveWorkout={projection ? undefined : editing.requestMove}
          date={selectedDate}
          activities={selectedActivities}
          workouts={workoutsByDate[selectedDate.format("YYYY-MM-DD")] ?? []}
          proposalMarks={projection?.marks}
          events={selectedCompetitionEvents}
        />
      ) : null}
      {isPc && currentCompetitionEvent ? (
        <CompetitionEventDialog
          open
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setSelectedCompetitionEvent(null);
          }}
          event={currentCompetitionEvent}
          defaultDate={
            currentCompetitionEvent.startDate ??
            selectedDate.format("YYYY-MM-DD")
          }
        />
      ) : null}
      {activeWorkingDraft ? (
        <CalendarDraftActionBar
          onCancel={() => workingDraft.mutation.mutate({ action: "discard" })}
          onSave={() => workingDraft.mutation.mutate({ action: "apply" })}
          saveLabel={`${tWorkingDraft("confirmChanges")} (${activeWorkingDraft.edits.length})`}
          onAskCoach={() => {
            if (publicDemo.active || workingDraft.busy || coachPanel.isSending) {
              return;
            }
            const prompt = buildCalendarDraftCoachPrompt(
              activeWorkingDraft,
              locale,
              tWorkingDraft("reviewPrompt", {
                title: activeWorkingDraft.title,
                count: activeWorkingDraft.edits.length,
              }),
            );
            coachPanel.openWithPrompt({
              prompt,
              intent: "plan-followup",
              sessionId: coachPanel.visible ? coachPanel.sid : undefined,
              calendarDraftSaved: {
                planId: activeWorkingDraft.planId,
                draftId: activeWorkingDraft.id,
                revision: activeWorkingDraft.revision,
                title: activeWorkingDraft.title,
                changes: activeWorkingDraft.edits.length,
              },
            });
          }}
          cancelDisabled={workingDraft.pending}
          saveDisabled={workingDraft.busy}
          askCoachDisabled={
            workingDraft.busy ||
            Boolean(coachPanel.isSending) ||
            publicDemo.active
          }
          saving={workingDraft.busy}
          conflictContext={draftConflictContext}
          onDismissConflict={() => setDraftConflictContext(null)}
          onConfirmConflict={(token) => {
            setDraftConflictContext(null);
            workingDraft.mutation.mutate({
              action: "apply",
              conflictAcknowledgement: token,
            });
          }}
        />
      ) : null}
      <CalendarEditingDialogs editing={editing} planId={activePlanId} />
      {creatingDraftDate ? (
        <LazyWorkoutEditorSheet
          open
          dialogPresentation="centered"
          mobilePlanLayout
          title={tCreate("title")}
          headerExtra={
            <p className="text-mobile-caption text-muted-foreground pc:text-xs">
              {tCreate("dateLabel", { date: creatingDraftDate })}
            </p>
          }
          resetKey={creatingDraftDate}
          onOpenChange={(open) => {
            if (!open) setCreatingDraftDate(null);
          }}
          initialValue={NEW_DRAFT_WORKOUT_INITIAL}
          showNameField
          saveLabel={tMove("stageEdit")}
          onSave={async (workout) => {
            await addWorkoutInDraft(creatingDraftDate, workout);
          }}
        />
      ) : null}
      {templatesOpen ? (
        <PlanTemplateLibraryDialog
          open={templatesOpen}
          onOpenChange={setTemplatesOpen}
        />
      ) : null}
    </div>
  );
}

export default CalendarPageClient;
