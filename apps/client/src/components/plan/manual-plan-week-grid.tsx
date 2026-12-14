"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Add01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  CalendarAdd01Icon,
  Cancel01Icon,
  Delete02Icon,
  Dumbbell01Icon,
  RunningShoesIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Button } from "@/components/ui/button";
import { WorkoutPlanChart } from "@/components/workout/WorkoutPlanChart";
import { WorkoutRenderer } from "@/components/workout/WorkoutRenderer";
import {
  buildPlanGlobalSessionOrdinalMap,
  buildWorkoutEntryGrid,
  getNextSessionIndexAt,
  usePlanStore,
} from "@/lib/plan-store";
import { useTranslations } from "next-intl";
import { getLocalizedSportDefinitionCodeName } from "@/api/sports";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { useMobileOnlyOpen } from "@/hooks/use-mobile";

const WEEKDAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

export type ManualPlanWeekGridProps = {
  className?: string;
  scrollAreaClassName?: string;
  openDayRequest?: {
    day: number;
    requestId: number;
    week: number;
  } | null;
  onAddSession: (
    week: number,
    day: number,
    sessionIndex: number,
    kind?: "ENDURANCE" | "STRENGTH",
  ) => void;
  onEditSession: (week: number, day: number, sessionIndex: number) => void;
};

export function ManualPlanWeekGrid({
  className,
  scrollAreaClassName = "max-h-[min(52vh,520px)]",
  openDayRequest,
  onAddSession,
  onEditSession,
}: ManualPlanWeekGridProps) {
  const t = useTranslations("PlanEditor");
  const tCreate = useTranslations("PlanCreatePage");
  const tWorkout = useTranslations("WorkoutEditor");
  const tWd = useTranslations("PlanCreatePage.weekdays");
  const tSports = useTranslations("SportCatalog");
  const current = usePlanStore((s) => s.current);
  const deleteWorkout = usePlanStore((s) => s.deleteWorkout);
  const [selectedDay, setSelectedDay] = useState<{
    week: number;
    day: number;
  } | null>(null);
  const [sheetPage, setSheetPage] = useState<"day" | "type">("day");

  const workoutEntryGrid = useMemo(
    () => buildWorkoutEntryGrid(current),
    [current],
  );
  const globalSessionOrdinal = useMemo(
    () => buildPlanGlobalSessionOrdinalMap(current),
    [current],
  );
  const weeks = current?.weeks ?? 0;
  const days = 7;
  const selectedSessions = selectedDay
    ? (workoutEntryGrid[selectedDay.week]?.[selectedDay.day] ?? [])
    : [];

  const closeDaySheet = () => {
    setSelectedDay(null);
    setSheetPage("day");
  };
  const mobileSheetOpen = useMobileOnlyOpen(
    selectedDay !== null,
    (nextOpen) => {
      if (!nextOpen) closeDaySheet();
    },
  );

  useEffect(() => {
    if (!openDayRequest) return;
    setSelectedDay({
      week: openDayRequest.week,
      day: openDayRequest.day,
    });
    setSheetPage("day");
  }, [openDayRequest]);

  const addMobileSession = (kind: "ENDURANCE" | "STRENGTH") => {
    if (!selectedDay) return;
    const { week, day } = selectedDay;
    const sessionIndex = getNextSessionIndexAt(current, week, day);
    closeDaySheet();
    requestAnimationFrame(() => onAddSession(week, day, sessionIndex, kind));
  };

  return (
    <div className={className}>
      <div
        data-testid="mobile-manual-plan-schedule"
        className="flex flex-col gap-3 pc:hidden"
      >
        {Array.from({ length: weeks }).map((_, week) => (
          <section
            key={week}
            className="grid grid-cols-[52px_minmax(0,1fr)] gap-1 overflow-hidden rounded-card bg-surface p-1"
          >
            <div className="flex items-center justify-center rounded-control bg-card text-body font-semibold text-brand-text">
              <span
                data-testid={`mobile-plan-week-label-${week}`}
                className="whitespace-nowrap leading-none"
                style={{ writingMode: "vertical-rl", textOrientation: "mixed" }}
              >
                {t("grid.weekLabel", { week: week + 1 })}
              </span>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              {Array.from({ length: days }).map((_, day) => {
                const sessions = workoutEntryGrid[week]?.[day] ?? [];
                return (
                  <button
                    key={day}
                    type="button"
                    data-testid={`mobile-plan-day-${week}-${day}`}
                    onClick={() => {
                      setSelectedDay({ week, day });
                      setSheetPage(sessions.length > 0 ? "day" : "type");
                    }}
                    className="flex min-h-[84px] w-full items-stretch overflow-hidden rounded-control bg-card text-left transition-colors active:bg-muted"
                  >
                    <span className="flex w-[72px] shrink-0 flex-col items-center justify-center bg-surface px-2">
                      <span className="text-caption font-semibold uppercase text-muted-foreground">
                        {tWd(WEEKDAY_KEYS[day])}
                      </span>
                      <span className="mt-1 text-title font-semibold tabular-nums text-foreground/75">
                        {day + 1}
                      </span>
                    </span>
                    <span className="flex min-w-0 flex-1 items-center gap-3 px-3 py-3">
                      <span className="min-w-0 flex-1">
                        {sessions.length > 0 ? (
                          <span className="flex flex-wrap gap-2">
                            {sessions.slice(0, 2).map((entry) => (
                              <span
                                key={entry.sessionIndex}
                                className="max-w-full truncate rounded-badge bg-brand-soft px-2 py-1 text-caption font-medium text-brand-text"
                              >
                                {entry.workout.name?.trim() ||
                                  getLocalizedSportDefinitionCodeName(
                                    entry.workout.sportDefinitionCode,
                                    entry.workout.sportType ?? "RUN",
                                    tSports,
                                  )}
                              </span>
                            ))}
                            {sessions.length > 2 ? (
                              <span className="rounded-badge bg-muted px-2 py-1 text-caption tabular-nums text-muted-foreground">
                                +{sessions.length - 2}
                              </span>
                            ) : null}
                          </span>
                        ) : (
                          <span className="text-caption text-muted-foreground">
                            {t("sessions.count", { count: 0 })}
                          </span>
                        )}
                      </span>
                      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface text-muted-foreground">
                        {sessions.length > 0 ? (
                          <HugeIcon icon={ArrowRight01Icon} className="size-4" />
                        ) : (
                          <HugeIcon icon={Add01Icon} className="size-4" />
                        )}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      <Drawer
        open={mobileSheetOpen}
        onOpenChange={(open) => {
          if (!open) closeDaySheet();
        }}
        shouldScaleBackground={false}
      >
        <DrawerContent
          data-testid="mobile-plan-day-sheet"
          className="max-h-[92dvh] rounded-t-overlay bg-muted text-foreground"
        >
          <DrawerHeader className="px-4 pb-4 pt-2 text-left">
            {sheetPage === "type" ? (
              <>
                <div className="grid min-h-11 grid-cols-[44px_minmax(0,1fr)_44px] items-center">
                  <button
                    type="button"
                    aria-label={tCreate("buttons.back")}
                    onClick={() => {
                      if (selectedSessions.length > 0) {
                        setSheetPage("day");
                        return;
                      }
                      closeDaySheet();
                    }}
                    className="grid size-11 place-items-center rounded-full text-brand-text active:bg-secondary"
                  >
                    <HugeIcon icon={ArrowLeft01Icon} className="size-5" />
                  </button>
                  <DrawerTitle className="truncate text-center text-subheading font-semibold">
                    {tCreate("calendarSelection.chooseWorkoutType")}
                  </DrawerTitle>
                  <span />
                </div>
                <DrawerDescription className="sr-only">
                  {tCreate("calendarSelection.chooseWorkoutType")}
                </DrawerDescription>
              </>
            ) : (
              <div className="flex min-h-11 items-start justify-between gap-3">
                <div className="min-w-0 flex-1 pt-1">
                  <DrawerTitle className="truncate text-subheading font-semibold leading-6">
                    {selectedDay
                      ? `${t("grid.weekLabel", { week: selectedDay.week + 1 })} · ${tWd(WEEKDAY_KEYS[selectedDay.day])}`
                      : ""}
                  </DrawerTitle>
                  <DrawerDescription className="mt-1 text-caption leading-5 text-muted-foreground">
                    {selectedSessions.length > 0
                      ? t("sessions.count", {
                          count: selectedSessions.length,
                        })
                      : tCreate("calendarSelection.restDay")}
                  </DrawerDescription>
                </div>
                <button
                  type="button"
                  aria-label={tWorkout("buttons.close")}
                  onClick={closeDaySheet}
                  className="grid size-10 shrink-0 place-items-center rounded-full text-muted-foreground active:bg-secondary"
                >
                  <HugeIcon icon={Cancel01Icon} className="size-[18px]" />
                </button>
              </div>
            )}
          </DrawerHeader>

          <div className="min-h-0 overflow-y-auto px-2 pb-safe-or-4">
            {sheetPage === "type" ? (
              <div className="space-y-2 pb-3">
                <button
                  type="button"
                  data-testid="mobile-plan-add-endurance"
                  onClick={() => addMobileSession("ENDURANCE")}
                  className="flex w-full items-center gap-3 rounded-card bg-card p-4 text-left shadow-card active:bg-secondary"
                >
                  <HugeIcon icon={RunningShoesIcon} className="size-[19px] shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-body font-medium">
                      {tWorkout("mobile.endurance")}
                    </span>
                    <span className="mt-1 block text-caption leading-4 text-muted-foreground">
                      {tCreate("calendarSelection.enduranceTypeHint")}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="mobile-plan-add-strength"
                  onClick={() => addMobileSession("STRENGTH")}
                  className="flex w-full items-center gap-3 rounded-card bg-card p-4 text-left shadow-card active:bg-secondary"
                >
                  <HugeIcon icon={Dumbbell01Icon} className="size-[19px] shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-body font-medium">
                      {tSports("sports.STRENGTH_TRAINING")}
                    </span>
                    <span className="mt-1 block text-caption leading-4 text-muted-foreground">
                      {tCreate("calendarSelection.strengthTypeHint")}
                    </span>
                  </span>
                </button>
              </div>
            ) : (
              <div className="space-y-3 pb-3">
                <div className="flex items-center justify-between gap-3 px-1">
                  <div className="text-body font-semibold tabular-nums">
                    {t("sessions.count", { count: selectedSessions.length })}
                  </div>
                  <button
                    type="button"
                    data-testid="mobile-plan-open-type-picker"
                    onClick={() => setSheetPage("type")}
                    className="inline-flex min-h-9 items-center gap-2 rounded-control bg-brand-soft px-3 text-body font-semibold text-brand-text pc:h-8 pc:min-h-8 pc:text-xs"
                  >
                    <HugeIcon icon={Add01Icon} className="size-4" />
                    {t("sessions.add")}
                  </button>
                </div>
                {selectedSessions.length > 0 ? (
                  <div className="space-y-2">
                    {selectedSessions.map((entry) => (
                      <div
                        key={entry.sessionIndex}
                        className="flex w-full items-center rounded-card bg-card px-4 py-3 shadow-card"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (!selectedDay) return;
                            const { week, day } = selectedDay;
                            closeDaySheet();
                            requestAnimationFrame(() =>
                              onEditSession(week, day, entry.sessionIndex),
                            );
                          }}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          <span className="grid size-10 shrink-0 place-items-center rounded-control bg-surface text-muted-foreground">
                            {entry.workout.sportDefinitionCode ===
                            "STRENGTH_TRAINING" ? (
                              <HugeIcon icon={Dumbbell01Icon} className="size-[18px]" />
                            ) : (
                              <HugeIcon icon={RunningShoesIcon} className="size-[18px]" />
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-body font-semibold">
                              {entry.workout.name?.trim() ||
                                getLocalizedSportDefinitionCodeName(
                                  entry.workout.sportDefinitionCode,
                                  entry.workout.sportType ?? "RUN",
                                  tSports,
                                )}
                            </span>
                            <span className="mt-1 block truncate text-caption text-muted-foreground">
                              {tCreate("calendarSelection.sessionLabel", {
                                index:
                                  globalSessionOrdinal.get(
                                    `${selectedDay?.week}:${selectedDay?.day}:${entry.sessionIndex}`,
                                  ) ?? entry.sessionIndex,
                              })}
                              {entry.workout.notes?.trim() ||
                              entry.workout.text.trim()
                                ? ` · ${entry.workout.notes?.trim() || entry.workout.text.trim()}`
                                : ""}
                            </span>
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-label={tWorkout("buttons.delete")}
                          onClick={() => {
                            if (!selectedDay) return;
                            void deleteWorkout(
                              selectedDay.week,
                              selectedDay.day,
                              entry.sessionIndex,
                            );
                          }}
                          className="ml-2 grid size-9 shrink-0 place-items-center rounded-full text-destructive active:bg-destructive-soft pc:size-7"
                        >
                          <HugeIcon icon={Delete02Icon} className="size-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-col items-center py-10 text-center">
                    <span className="grid size-12 place-items-center rounded-full bg-card text-muted-foreground shadow-card">
                      <HugeIcon icon={CalendarAdd01Icon} className="size-5" />
                    </span>
                    <div className="mt-3 text-body text-muted-foreground">
                      {tCreate("calendarSelection.emptyDayHint")}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </DrawerContent>
      </Drawer>

      <div className="hidden rounded-surface bg-surface p-2 pc:block">
        <div className="grid grid-cols-7 gap-1 pb-2 md:grid-cols-8">
          <div className="hidden p-2 text-caption text-muted-foreground md:block">
            {t("grid.weekDay")}
          </div>
          {WEEKDAY_KEYS.map((key) => (
            <div
              key={key}
              className="p-2 text-center text-caption font-medium text-muted-foreground"
            >
              {tWd(key)}
            </div>
          ))}
        </div>

        <div
          className={`space-y-1 overflow-y-auto overflow-x-hidden overscroll-y-contain [-webkit-overflow-scrolling:touch] ${scrollAreaClassName}`}
        >
          {Array.from({ length: weeks }).map((_, w) => (
            <React.Fragment key={w}>
              <div className="block px-2 py-1 text-caption font-medium text-muted-foreground md:hidden">
                {t("grid.weekLabel", { week: w + 1 })}
              </div>
              <div className="grid grid-cols-7 gap-1 md:grid-cols-8">
                <div className="hidden rounded-control bg-surface p-2 text-caption font-medium text-muted-foreground md:block">
                  {t("grid.weekLabel", { week: w + 1 })}
                </div>
                {Array.from({ length: days }).map((_, d) => {
                  const sessions = workoutEntryGrid[w]?.[d] ?? [];
                  return (
                    <div
                      key={d}
                      className="flex min-h-[120px] flex-col rounded-control bg-card p-2 md:min-h-[140px]"
                    >
                      <div className="flex shrink-0 items-center justify-between gap-1">
                        <span className="text-caption tabular-nums text-muted-foreground">
                          {t("sessions.count", { count: sessions.length })}
                        </span>
                        <Button
                          type="button"
                          size="compact"
                          variant="ghost"
                          className="shrink-0 px-2 text-caption"
                          onClick={() =>
                            onAddSession(
                              w,
                              d,
                              getNextSessionIndexAt(current, w, d),
                            )
                          }
                        >
                          + {t("sessions.add")}
                        </Button>
                      </div>
                      <div className="mt-2 flex flex-1 flex-col gap-2">
                        {sessions.map((entry) => (
                          <button
                            key={`${w}-${d}-${entry.sessionIndex}`}
                            type="button"
                            className="block w-full rounded-control bg-surface px-2 py-2 text-left transition-colors hover:bg-muted"
                            onClick={() =>
                              onEditSession(w, d, entry.sessionIndex)
                            }
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-caption font-medium tabular-nums">
                                S
                                {globalSessionOrdinal.get(
                                  `${w}:${d}:${entry.sessionIndex}`,
                                ) ?? entry.sessionIndex}
                              </span>
                              <span className="truncate text-caption text-muted-foreground">
                                {entry.workout.name?.trim() ||
                                  getLocalizedSportDefinitionCodeName(
                                    entry.workout.sportDefinitionCode,
                                    entry.workout.sportType ?? "RUN",
                                    tSports,
                                  )}
                              </span>
                            </div>
                            {entry.workout.structure ? (
                              <div className="mt-1">
                                <WorkoutRenderer
                                  workout={{
                                    structureKind:
                                      entry.workout.structureKind ??
                                      entry.workout.structure.kind,
                                    structure: entry.workout.structure,
                                    summary: entry.workout.summary ?? undefined,
                                    blocks: entry.workout.blocks,
                                    text: entry.workout.text,
                                    sportType:
                                      entry.workout.sportType ?? "UNKNOWN",
                                  }}
                                  density="COMPACT"
                                />
                              </div>
                            ) : entry.workout.blocks ? (
                              <div className="mt-1">
                                <WorkoutPlanChart
                                  plan={entry.workout.blocks}
                                  sportType={entry.workout.sportType ?? "RUN"}
                                  hideAxes
                                  hideTooltip
                                  height={48}
                                />
                              </div>
                            ) : (
                              <div className="mt-1 line-clamp-2 text-caption text-muted-foreground">
                                {entry.workout.notes?.trim() ||
                                  entry.workout.text.trim()}
                              </div>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </React.Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}
