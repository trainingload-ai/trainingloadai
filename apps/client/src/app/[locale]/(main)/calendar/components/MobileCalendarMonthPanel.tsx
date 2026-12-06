"use client";
import { sectionHeaderClassName } from "@/components/ui/section-header";
import { isPlanDateNotGenerated, type PlanPlanning } from "@/lib/rolling-plan";
import {
  palette as tokenPalette,
  visualColors as tokenVisual,
} from "@trainingloadai/design-tokens/colors";

import React from "react";
import dayjs, { type Dayjs } from "dayjs";
import { useLocale, useTranslations } from "next-intl";
import type { Activity } from "@/api/activities";
import type { CompetitionEvent } from "@/api/competition-events";
import type { PlanWorkout } from "@/api/plans";
import { cn } from "@/lib/utils";
import { resolveWorkoutSportLabelKind } from "@/lib/workout-sport-label";
import {
  getPlannedWorkoutLoad,
  MobileCalendarDayLoad,
} from "./MobileCalendarDayLoad";
import { MobileCalendarDayContent } from "./MobileCalendarSessionCards";
import {
  MobileCalendarWorkoutList,
  type CalendarCompactWorkoutActions,
} from "./MobileCalendarWorkoutList";
import {
  MobileCalendarDateDropTarget,
  MobileCalendarDateGrid,
  MobileCalendarWorkoutDrag,
} from "./mobile-calendar-workout-drag";
import { calendarProposalStyle } from "./calendar-proposal-appearance";
import type { CalendarProposalMark } from "./calendar-move-model";
import {
  CalendarDateContextMenu,
  type CalendarCreateKind,
} from "./calendar-context-actions";
import { CalendarPlanRangeBands } from "./calendar-plan-range-bands";

const MONTH_MARKER_COLORS = {
  activity: tokenPalette["sky-500"],
  competition: tokenPalette["blue-300"],
  workout: tokenVisual.assessment.accent,
  strength: tokenPalette["violet-500"],
} as const;

export function MobileCalendarMonthPanel({
  activePlan,
  activitiesByDate,
  className,
  competitionEventsByDate,
  currentMonth,
  dayActions,
  onMoveWorkout,
  onRequestMoveWorkout,
  getMoveWorkout,
  onCreateOnDate,
  onAdjustSchedule,
  createWorkoutOnly,
  onNavigateMonth,
  onSelectActivity,
  onSelectCompetition,
  onSelectDate,
  onSelectWorkout,
  range,
  selectedDate,
  showMonthHeading = true,
  tssByDate,
  weeks,
  workoutChangeMarks,
  workoutActions,
  workoutsByDate,
}: {
  activePlan?: PlanPlanning | null;
  activitiesByDate: Record<string, Activity[]>;
  className?: string;
  competitionEventsByDate: Record<string, CompetitionEvent[]>;
  currentMonth: Dayjs;
  dayActions?: React.ReactNode;
  onMoveWorkout?: (workout: PlanWorkout, targetDate: string) => void;
  onRequestMoveWorkout?: (workout: PlanWorkout, trigger: HTMLElement) => void;
  getMoveWorkout?: (workout: PlanWorkout) => PlanWorkout | undefined;
  onCreateOnDate?: (kind: CalendarCreateKind, date: Dayjs) => void;
  onAdjustSchedule?: (date: Dayjs) => void;
  createWorkoutOnly?: boolean;
  onNavigateMonth: (direction: 1 | -1) => void;
  onSelectActivity: (activity: Activity) => void;
  onSelectCompetition: (event: CompetitionEvent) => void;
  onSelectDate: (date: Dayjs) => void;
  onSelectWorkout: (workout: PlanWorkout, date: Dayjs) => void;
  range?: { startOfWeek: Dayjs; end: Dayjs } | null;
  selectedDate: Dayjs;
  showMonthHeading?: boolean;
  tssByDate: Record<string, number>;
  weeks: Dayjs[][];
  workoutChangeMarks?: ReadonlyMap<string, CalendarProposalMark>;
  workoutActions?: CalendarCompactWorkoutActions;
  workoutsByDate: Record<string, PlanWorkout[]>;
}) {
  const locale = useLocale();
  const t = useTranslations("MobileCalendarTimeline");
  const tStart = useTranslations("PlanStartConversation");
  const monthSwipeStartRef = React.useRef<{ x: number; y: number } | null>(
    null,
  );
  const selectedKey = selectedDate.format("YYYY-MM-DD");
  const selectedActivities = activitiesByDate[selectedKey] ?? [];
  const selectedWorkouts = workoutsByDate[selectedKey] ?? [];
  const selectedEvents = competitionEventsByDate[selectedKey] ?? [];
  const selectedTss = tssByDate[selectedKey] ?? 0;
  const selectedPlannedLoad = getPlannedWorkoutLoad(
    selectedWorkouts.filter(
      (workout) => workoutChangeMarks?.get(workout.id)?.side !== "before",
    ),
  );
  const hasSelectedContent =
    selectedActivities.length > 0 ||
    selectedWorkouts.length > 0 ||
    selectedEvents.length > 0;

  const monthTitle = React.useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        month: "long",
        year: "numeric",
      }).format(currentMonth.toDate()),
    [currentMonth, locale],
  );
  const selectedDateLine = React.useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        day: "numeric",
        month: "long",
        weekday: "short",
      }).format(selectedDate.toDate()),
    [locale, selectedDate],
  );
  const weekdayFormatter = React.useMemo(
    () => new Intl.DateTimeFormat(locale, { weekday: "short" }),
    [locale],
  );
  const gridDays = React.useMemo(() => {
    const visible = weeks.flat();
    const first = visible[0] ?? currentMonth.startOf("month").startOf("week");
    return Array.from({ length: 42 }, (_, index) => first.add(index, "day"));
  }, [currentMonth, weeks]);
  const weekdays = gridDays.slice(0, 7);
  const openWorkout = (workout: PlanWorkout) =>
    onSelectWorkout(workout, selectedDate);

  return (
    <MobileCalendarWorkoutDrag onMove={onMoveWorkout}>
      <section
        aria-label={monthTitle}
        className={cn(
          "flex h-full min-h-0 flex-col bg-background px-3 pb-safe-or-3 pt-4",
          className,
        )}
      >
        <div
          className="shrink-0 touch-pan-y"
          onTouchStart={(event) => {
            const touch = event.touches[0];
            monthSwipeStartRef.current = touch
              ? { x: touch.clientX, y: touch.clientY }
              : null;
          }}
          onTouchEnd={(event) => {
            const start = monthSwipeStartRef.current;
            monthSwipeStartRef.current = null;
            const touch = event.changedTouches[0];
            if (!start || !touch) return;
            const dx = touch.clientX - start.x;
            const dy = touch.clientY - start.y;
            if (Math.abs(dy) < 52 || Math.abs(dy) <= Math.abs(dx)) return;
            onNavigateMonth(dy < 0 ? 1 : -1);
          }}
        >
          {showMonthHeading ? (
            <h2 className="text-2xl font-semibold leading-tight tracking-tight text-foreground">
              {monthTitle}
            </h2>
          ) : null}

          <div className={cn("grid grid-cols-7", showMonthHeading && "mt-4")}>
            {weekdays.map((date) => (
              <div
                key={date.format("d")}
                className="pb-2 text-center text-mobile-unit pc:text-[10px] font-semibold uppercase text-muted-foreground"
              >
                {weekdayFormatter.format(date.toDate())}
              </div>
            ))}
          </div>

          <MobileCalendarDateGrid>
            <CalendarPlanRangeBands days={gridDays} range={range}
              isDateIncluded={(date) => !(activePlan && isPlanDateNotGenerated(activePlan, date.format("YYYY-MM-DD")))}
              className="top-2 auto-rows-[3rem] gap-px"
              bandClassName="border-t-0 bg-success/10 bg-[repeating-linear-gradient(-45deg,transparent_0_11px,color-mix(in_srgb,var(--success)_18%,transparent)_11px_12px)] dark:bg-success/10" />
            {gridDays.map((date) => {
              const key = date.format("YYYY-MM-DD");
              const activities = activitiesByDate[key] ?? [];
              const workouts = workoutsByDate[key] ?? [];
              const events = competitionEventsByDate[key] ?? [];
              const selected = key === selectedKey;
              const today = date.isSame(dayjs(), "day");
              const inMonth = date.month() === currentMonth.month();
              const isPlanStart = Boolean(
                range && date.isSame(range.startOfWeek, "day"),
              );
              const dayButton = (
                <button
                  key={key}
                  data-calendar-date={key}
                  data-tap-feedback="false"
                  type="button"
                  onClick={() => onSelectDate(date)}
                  aria-current={today ? "date" : undefined}
                  aria-description={
                    isPlanStart ? tStart("dateLabel") : undefined
                  }
                  aria-pressed={selected}
                  style={{ WebkitTapHighlightColor: "transparent" }}
                  className={cn(
                    "relative flex h-12 min-w-0 touch-manipulation flex-col items-center justify-center rounded-compact px-0.5 text-sm font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    !inMonth &&
                      !today &&
                      !selected &&
                      !isPlanStart &&
                      "opacity-30",
                  )}
                >
                  <span
                    className={cn(
                      "grid size-7 place-items-center rounded-full",
                      selected && "bg-palette-sky-500 text-palette-white",
                      today && !selected && "border border-ring text-ring",
                    )}
                  >
                    {date.date()}
                  </span>
                  <span className="mt-1.5 flex h-2.5 w-9 flex-wrap content-center items-center justify-center gap-0.5">
                    {events.length > 0 ? (
                      <span
                        data-calendar-marker="competition"
                        className="size-1.5 rounded-full"
                        style={{
                          backgroundColor: MONTH_MARKER_COLORS.competition,
                        }}
                      />
                    ) : null}
                    {workouts.slice(0, 4).map((workout) => {
                      const mark = workoutChangeMarks?.get(workout.id);
                      return (
                        <span
                          key={workout.id}
                          data-calendar-marker="workout"
                          data-calendar-marker-change={mark?.side}
                          data-calendar-action={mark?.action}
                          className="size-1.5 rounded-full"
                          style={
                            calendarProposalStyle(mark, "marker") ?? {
                              backgroundColor:
                                resolveWorkoutSportLabelKind({ ...workout, structureKind: workout.structureKind ?? workout.structure?.kind }) === "strength"
                                  ? MONTH_MARKER_COLORS.strength
                                  : MONTH_MARKER_COLORS.workout,
                            }
                          }
                        />
                      );
                    })}
                    {Array.from({ length: Math.min(activities.length, 4) }).map(
                      (_, index) => (
                        <span
                          key={`activity-${index}`}
                          data-calendar-marker="activity"
                          className="size-1.5 rounded-full"
                          style={{
                            backgroundColor: MONTH_MARKER_COLORS.activity,
                          }}
                        />
                      ),
                    )}
                  </span>
                </button>
              );
              const cell = onCreateOnDate ? (
                <CalendarDateContextMenu
                  key={key}
                  trigger={dayButton}
                  onCreate={(kind) => onCreateOnDate(kind, date)}
                  onAdjustSchedule={
                    onAdjustSchedule ? () => onAdjustSchedule(date) : undefined
                  }
                  workoutOnly={createWorkoutOnly}
                />
              ) : (
                dayButton
              );
              return onMoveWorkout ? (
                <MobileCalendarDateDropTarget key={key} date={key}>
                  {cell}
                </MobileCalendarDateDropTarget>
              ) : (
                cell
              );
            })}
          </MobileCalendarDateGrid>
        </div>

        <div className="flex min-h-0 flex-1 flex-col border-t border-border/70">
          <div className={`${sectionHeaderClassName} shrink-0`}>
            <div className="min-w-0 flex-1">
              <div className="truncate text-mobile-caption pc:text-xs font-medium text-muted-foreground">
                {selectedDateLine}
              </div>
              <h2 className="mt-0.5 text-sm font-semibold text-foreground">
                {hasSelectedContent ? t("dayContent") : t("noSchedule")}
              </h2>
            </div>
            {hasSelectedContent ? (
              <MobileCalendarDayLoad
                actualLoad={selectedTss}
                plannedLoad={selectedPlannedLoad}
              />
            ) : null}
            {dayActions}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4">
            <MobileCalendarDayContent
              activities={selectedActivities}
              events={selectedEvents}
              workouts={selectedWorkouts}
              workoutContent={
                workoutChangeMarks || onMoveWorkout ? (
                  <MobileCalendarWorkoutList
                    selectedDate={selectedKey}
                    workoutsByDate={workoutsByDate}
                    marks={workoutChangeMarks}
                    actions={workoutActions}
                    onSelect={openWorkout}
                    onRequestMove={
                      onMoveWorkout ? onRequestMoveWorkout : undefined
                    }
                    getMoveWorkout={getMoveWorkout}
                  />
                ) : undefined
              }
              onActivityPress={onSelectActivity}
              onEventPress={onSelectCompetition}
              onWorkoutPress={openWorkout}
            />
          </div>
        </div>
      </section>
    </MobileCalendarWorkoutDrag>
  );
}
