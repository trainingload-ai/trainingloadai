"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useTranslations } from "next-intl";
import {
  projectPlanCalendar,
  addCalendarDays,
  calendarIsoWeekday,
  type CalendarIsoWeekday,
  type ScheduleConstraints,
} from "@shared/plan-calendar";
import type { ParsedPlan } from "@/api/workout";
import { acceptedPlanCalendarWeekIndex } from "@shared/coach-plan-generation";
import {
  buildCoachDraftGlobalSessionOrdinalMap,
  draftWorkoutOrdinalKey,
  normalizeCoachDraftSportType,
  type CoachPlanDraft,
} from "@/lib/coach-plan-draft";
import { sanitizeHtmlForBrowser } from "@/lib/browser-sanitize-html";
import { cn } from "@/lib/utils";
import { useCalendarIsoWeekStart } from "@/lib/calendar-week-start";
import type { WorkoutExpressionSportType } from "@/components/plan/workout-expression-codec";
import { WorkoutPlanChart } from "@/components/workout/WorkoutPlanChart";
import { WorkoutRenderer } from "@/components/workout/WorkoutRenderer";
import { ChevronRight, Dumbbell } from "lucide-react";
import { MobileHorizontalSegmentedControl } from "@/components/mobile-app/components/MobileHorizontalSegmentedControl";

import { CoachPlanDraftWorkoutDialog } from "./coach-plan-draft-workout-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import motion from "./coach-calendar-motion.module.css";

function CalendarDayContent({
  children,
  animate,
  delay,
  className,
}: {
  children: ReactNode;
  animate: boolean;
  delay: number;
  className?: string;
}) {
  return (
    <div
      className={cn(motion.day, animate && motion.enter, className)}
      data-day-enter={animate || undefined}
      style={{ "--day-delay": `${delay * 80}ms` } as CSSProperties}
    >
      {children}
    </div>
  );
}

function PendingDay({ active }: { active: boolean }) {
  return (
    <div aria-busy={active} className="flex min-h-20 flex-col gap-2 py-1">
      <div aria-hidden className="flex flex-col gap-2">
        <Skeleton
          className={cn(
            "h-2 w-3/4 motion-reduce:animate-none",
            !active && "animate-none",
          )}
        />
        <Skeleton
          className={cn(
            "h-9 w-full rounded-sm motion-reduce:animate-none",
            !active && "animate-none",
          )}
        />
        <Skeleton
          className={cn(
            "h-2 w-1/2 motion-reduce:animate-none",
            !active && "animate-none",
          )}
        />
      </div>
    </div>
  );
}

type WorkoutRow = CoachPlanDraft["workouts"][number];
type Cell = WorkoutRow[];
type LocalWorkoutSelection = {
  weekIndex: number;
  dayIndex: number;
  workoutIndex: number;
};
function workoutPositionKey(workout: WorkoutRow, workoutIndex: number) {
  return `${workout.weekIndex}-${workout.dayIndex}-${workoutIndex}`;
}
export type PlanCalendarWorkoutSelection = {
  key: string | null;
  onChange: (key: string | null) => void;
};
type StrengthPreviewTranslator = (
  key: "exerciseCount" | "workingSetCount",
  values?: { count: number },
) => string;

function buildGrid(draft: CoachPlanDraft): Cell[][] {
  const grid: Cell[][] = Array.from({ length: draft.periodWeeks }, () =>
    Array.from({ length: 7 }, () => []),
  );
  for (const w of draft.workouts) {
    const wi = w.weekIndex - 1;
    const di = w.dayIndex - 1;
    if (wi < 0 || wi >= draft.periodWeeks || di < 0 || di > 6) continue;
    const t = w.text?.trim();
    if (!t) continue;
    grid[wi]![di]!.push({
      ...w,
      text: t,
      notes: w.notes?.trim() || undefined,
      name: w.name?.trim() || undefined,
      sportType: w.sportType?.trim() || undefined,
      sessionIndex: Math.max(1, w.sessionIndex ?? 1),
    });
  }
  grid.forEach((week) =>
    week.forEach((day) =>
      day.sort((a, b) => (a.sessionIndex ?? 1) - (b.sessionIndex ?? 1)),
    ),
  );
  return grid;
}

function strengthCellSummary(
  workout: WorkoutRow,
  t: StrengthPreviewTranslator,
): string | null {
  const isStrength =
    workout.structureKind === "STRENGTH" ||
    workout.structure?.kind === "STRENGTH" ||
    workout.summary?.kind === "STRENGTH";
  if (!isStrength) return null;

  const structure =
    workout.structure?.kind === "STRENGTH" ? workout.structure : null;
  const summary = workout.summary?.kind === "STRENGTH" ? workout.summary : null;
  const exerciseCount = summary?.exerciseCount ?? structure?.exercises.length;
  const workingSetCount =
    summary?.workingSetCount ??
    structure?.exercises.reduce(
      (total, exercise) =>
        total +
        exercise.setGroups.reduce(
          (sets, group) =>
            sets + (group.setType === "WORK" ? group.setCount : 0),
          0,
        ),
      0,
    );
  if (exerciseCount == null || workingSetCount == null) return null;
  return `${t("exerciseCount", { count: exerciseCount })} · ${t("workingSetCount", { count: workingSetCount })}`;
}

/** 小格内力量课显示结构统计；其他训练优先显示 notes > name > DSL 摘要。 */
function summarizeCell(c: WorkoutRow, maxLen: number): string {
  const head =
    c.notes?.trim() || c.name?.trim() || c.text.replace(/\s+/g, " ").trim();
  if (head.length <= maxLen) return head;
  return `${head.slice(0, Math.max(0, maxLen - 1))}…`;
}

function blocksForChart(blocks: unknown): ParsedPlan | null {
  if (!Array.isArray(blocks) || blocks.length === 0) return null;
  return blocks as ParsedPlan;
}

function normalizeChartSportType(
  sportType: string | null | undefined,
): WorkoutExpressionSportType {
  return sportType === "CYCLING" || sportType === "SWIM" ? sportType : "RUN";
}

function workoutSportLabel(workout: WorkoutRow): string {
  if (
    workout.structureKind === "STRENGTH" ||
    workout.structure?.kind === "STRENGTH"
  ) {
    return "STRENGTH";
  }
  const sportType = workout.sportType?.trim().toUpperCase();
  return sportType && sportType !== "UNKNOWN" ? sportType : "RUN";
}

type Props = {
  draft: CoachPlanDraft;
  className?: string;
  startDate?: string;
  calendarTimeZone?: string;
  firstDayOfWeek?: CalendarIsoWeekday;
  scheduleConstraints?: ScheduleConstraints;
  responsiveToContainer?: boolean;
  allowRemoteWorkoutDetails?: boolean;
  workoutSelection?: PlanCalendarWorkoutSelection;
  workoutDetailsPresentation?: "dialog" | "embedded-dialog" | "panel";
  /** default：固定最大高度日历区；dialog / embedded：占满父级剩余高度（embedded 用于手动创建第三步等） */
  variant?: "default" | "dialog" | "embedded";
  windowOnly?: boolean;
  weekOffset?: number;
  generationWindow?: { from: string; through: string };
  completedThroughWeek?: number;
  generationPresentation?: {
    running: boolean;
    motionPaused: boolean;
    following?: boolean;
    onBrowse?: () => void;
  };
};

export function CoachPlanDraftCalendarPreview({
  draft,
  className,
  startDate,
  calendarTimeZone = "UTC",
  firstDayOfWeek: firstDayOfWeekOverride,
  scheduleConstraints,
  responsiveToContainer = false,
  allowRemoteWorkoutDetails = true,
  workoutSelection,
  workoutDetailsPresentation = "dialog",
  variant = "default",
  windowOnly = false,
  weekOffset = 0,
  generationWindow,
  completedThroughWeek,
  generationPresentation,
}: Props) {
  const preferredFirstDayOfWeek = useCalendarIsoWeekStart();
  const firstDayOfWeek = firstDayOfWeekOverride ?? preferredFirstDayOfWeek;
  const t = useTranslations("AiCoachPage.planDraft");
  const rollingT = useTranslations("RollingPlan");
  const tStrength = useTranslations("WorkoutEditor.strength.preview");
  const calendarRef = useRef<HTMLDivElement | null>(null);
  const returnFocusKeyRef = useRef<string | null>(null);
  const [localPicked, setLocalPicked] = useState<LocalWorkoutSelection | null>(
    null,
  );
  const weekStartOffset = startDate
    ? (calendarIsoWeekday(startDate) - firstDayOfWeek + 7) % 7
    : 0;
  const [activePlanDay, setActivePlanDay] = useState(() =>
    Math.max(
      0,
      acceptedPlanCalendarWeekIndex(
        completedThroughWeek ?? 0,
        startDate,
        firstDayOfWeek,
        draft.workouts,
      ) *
        7 -
        weekStartOffset,
    ),
  );
  const activeWeek = Math.floor((activePlanDay + weekStartOffset) / 7);
  const setActiveWeek = useCallback(
    (week: number | ((current: number) => number)) => {
      setActivePlanDay((day) => {
        const next =
          typeof week === "function"
            ? week(Math.floor((day + weekStartOffset) / 7))
            : week;
        return Math.max(0, next * 7 - weekStartOffset);
      });
    },
    [weekStartOffset],
  );
  const previousCompletedWeek = useRef(completedThroughWeek);
  const following = generationPresentation?.following;
  const previousFirstDayOfWeek = useRef(firstDayOfWeek);
  const previousFollowing = useRef(following);
  const [reveal, setReveal] = useState({
    completed: completedThroughWeek,
    from: completedThroughWeek ?? 0,
    through: completedThroughWeek ?? 0,
    active: false,
  });
  if (reveal.completed !== completedThroughWeek) {
    setReveal({
      completed: completedThroughWeek,
      from: reveal.completed ?? 0,
      through: completedThroughWeek ?? 0,
      active:
        reveal.completed !== undefined &&
        completedThroughWeek !== undefined &&
        completedThroughWeek > reveal.completed,
    });
  }
  useEffect(() => {
    const timer = setTimeout(
      () =>
        setReveal((value) =>
          value.active ? { ...value, active: false } : value,
        ),
      1000,
    );
    return () => clearTimeout(timer);
  }, [reveal.completed]);
  useEffect(() => {
    const previous = previousCompletedWeek.current;
    if (
      following === true &&
      (previousFollowing.current === false ||
        previousFirstDayOfWeek.current !== firstDayOfWeek)
    ) {
      setActiveWeek(
        acceptedPlanCalendarWeekIndex(
          completedThroughWeek ?? 0,
          startDate,
          firstDayOfWeek,
          draft.workouts,
        ),
      );
    } else if (
      following !== false &&
      completedThroughWeek !== undefined &&
      previous !== undefined &&
      completedThroughWeek > previous
    )
      setActiveWeek((current) =>
        current >=
        acceptedPlanCalendarWeekIndex(
          previous,
          startDate,
          firstDayOfWeek,
          draft.workouts,
        )
          ? acceptedPlanCalendarWeekIndex(
              completedThroughWeek,
              startDate,
              firstDayOfWeek,
              draft.workouts,
            )
          : current,
      );
    previousCompletedWeek.current = completedThroughWeek;
    previousFollowing.current = following;
    previousFirstDayOfWeek.current = firstDayOfWeek;
  }, [
    completedThroughWeek,
    startDate,
    firstDayOfWeek,
    draft.workouts,
    following,
    setActiveWeek,
  ]);
  const [safeDescriptionHtml, setSafeDescriptionHtml] = useState("");

  useEffect(() => setLocalPicked(null), [startDate, calendarTimeZone, draft]);

  useEffect(() => {
    const raw = draft.description?.trim();
    if (!raw) {
      setSafeDescriptionHtml("");
      return;
    }

    let alive = true;
    void sanitizeHtmlForBrowser(raw).then((safe) => {
      if (alive) setSafeDescriptionHtml(safe);
    });
    return () => {
      alive = false;
    };
  }, [draft.description]);

  const weekdayLabels = useMemo(() => {
    const keys = ["0", "1", "2", "3", "4", "5", "6"] as const;
    const offset = startDate ? firstDayOfWeek - 1 : 0;
    return keys.map((_, index) =>
      t(`weekdayShort.${keys[(index + offset) % 7]!}`),
    );
  }, [firstDayOfWeek, startDate, t]);

  const calendar = useMemo(
    () =>
      startDate
        ? projectPlanCalendar({
            periodWeeks: draft.periodWeeks,
            startDate,
            calendarTimeZone,
            firstDayOfWeek,
            constraints: scheduleConstraints,
            workouts: buildGrid(draft).flat(2),
          })
        : null,
    [draft, startDate, calendarTimeZone, firstDayOfWeek, scheduleConstraints],
  );
  const generationThrough = generationWindow?.through;
  const grid = useMemo(
    () =>
      calendar
        ? calendar.weeks
            .filter(
              (week) =>
                !generationThrough || week.startDate <= generationThrough,
            )
            .map((week) =>
              week.days.map((day) => day.workouts.map((w) => w.workout)),
            )
        : buildGrid(draft),
    [calendar, draft, generationThrough],
  );
  const displayedWeek = Math.min(activeWeek, Math.max(0, grid.length - 1));
  const selectedWorkoutKey = workoutSelection?.key;
  const picked = useMemo(() => {
    if (!selectedWorkoutKey && (workoutSelection || !localPicked)) return null;
    for (const [week, days] of grid.entries()) {
      for (const [day, workouts] of days.entries()) {
        const workoutIndex = workouts.findIndex((workout, index) =>
          workoutSelection
            ? draftWorkoutOrdinalKey(workout) === selectedWorkoutKey
            : workout.weekIndex === localPicked?.weekIndex &&
              workout.dayIndex === localPicked.dayIndex &&
              index === localPicked.workoutIndex,
        );
        if (workoutIndex !== -1) return { week, day, workoutIndex };
      }
    }
    return null;
  }, [grid, selectedWorkoutKey, workoutSelection, localPicked]);
  function pickWorkout(workout: WorkoutRow, workoutIndex: number) {
    returnFocusKeyRef.current = workoutPositionKey(workout, workoutIndex);
    setActivePlanDay((workout.weekIndex - 1) * 7 + workout.dayIndex - 1);
    if (workoutSelection) {
      workoutSelection.onChange(draftWorkoutOrdinalKey(workout));
    } else {
      setLocalPicked({
        weekIndex: workout.weekIndex,
        dayIndex: workout.dayIndex,
        workoutIndex,
      });
    }
  }
  function findWorkoutButton(key: string | null) {
    const buttons = calendarRef.current?.querySelectorAll<HTMLButtonElement>(
      "button[data-workout-position]",
    );
    if (!key || !buttons) return null;
    for (const button of buttons) {
      if (
        button.dataset.workoutPosition === key &&
        button.getClientRects().length > 0
      )
        return button;
    }
    return null;
  }
  const weekLabel = (week: number) =>
    t("weekLabel", { week: weekOffset + week + 1 });
  const dateAt = (week: number, day: number) => {
    const date = calendar?.weeks[week]?.days[day];
    return date && generationWindow
      ? {
          ...date,
          inPlan:
            date.inPlan &&
            date.date >= generationWindow.from &&
            date.date <= generationWindow.through,
        }
      : date;
  };
  const pendingAt = (week: number, day: number) =>
    completedThroughWeek !== undefined &&
    (startDate && dateAt(week, day)
      ? dateAt(week, day)!.date >=
        addCalendarDays(startDate, completedThroughWeek * 7)
      : week >= completedThroughWeek);
  const planDayAt = (week: number, day: number) => {
    const date = dateAt(week, day)?.date;
    return date && startDate
      ? Math.round((Date.parse(date) - Date.parse(startDate)) / 86_400_000)
      : week * 7 + day;
  };
  const animateAt = (week: number, day: number) =>
    Boolean(
      generationPresentation &&
      !generationPresentation.motionPaused &&
      reveal.active &&
      planDayAt(week, day) >= reveal.from * 7 &&
      planDayAt(week, day) < reveal.through * 7,
    );
  const pendingContent = () => (
    <PendingDay
      active={Boolean(
        generationPresentation?.running && !generationPresentation.motionPaused,
      )}
    />
  );

  const draftGlobalSessionOrdinal = useMemo(
    () => buildCoachDraftGlobalSessionOrdinalMap(draft),
    [draft],
  );

  const selectedWorkouts = useMemo(() => {
    if (!picked) return null;
    const workout = grid[picked.week]?.[picked.day]?.[picked.workoutIndex];
    return workout ? [workout] : null;
  }, [grid, picked]);

  const fillHeight = variant === "dialog" || variant === "embedded";
  const showWorkoutPanel =
    workoutDetailsPresentation === "panel" &&
    selectedWorkouts?.[0] !== undefined;

  const calendarContent = (
    <div
      ref={calendarRef}
      className={cn(
        "overflow-hidden rounded-xl bg-neutral-100 shadow-none dark:bg-muted/45",
        responsiveToContainer && "@container",
        fillHeight && "flex min-h-0 flex-1 flex-col",
        className,
        showWorkoutPanel && "hidden",
      )}
    >
      {completedThroughWeek === undefined ? (
        <div className={cn("px-3 py-2.5 sm:px-4", fillHeight && "shrink-0")}>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
            <div className="min-w-0 flex-1 text-sm font-semibold leading-snug tracking-tight text-foreground sm:text-[15px]">
              {draft.title}
            </div>
            <p className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-neutral-200/80 px-2 py-0.5 text-mobile-caption pc:text-[11px] font-medium text-muted-foreground dark:bg-muted/55">
              {windowOnly
                ? rollingT("coverageLabel")
                : draft.planningMode === "ROLLING"
                  ? rollingT("firstWeekPreview")
                  : t("summary", {
                      weeks: draft.periodWeeks,
                      sessions: draft.workouts.filter((w) => w.text?.trim())
                        .length,
                    })}
            </p>
          </div>
          <div className="mt-1.5 min-h-[2lh] text-sm leading-snug">
            {safeDescriptionHtml ? (
              <div
                className={cn(
                  "plan-draft-desc-preview text-muted-foreground",
                  "break-words [&_li]:my-0 [&_ol]:my-0 [&_p]:my-0 [&_ul]:my-0",
                )}
                dangerouslySetInnerHTML={{ __html: safeDescriptionHtml }}
              />
            ) : null}
          </div>
        </div>
      ) : null}
      <div
        data-testid="coach-plan-draft-mobile-calendar"
        className={cn(
          "min-h-0 overscroll-contain",
          responsiveToContainer ? "@min-[35rem]:hidden" : "pc:hidden",
          fillHeight && "flex flex-1 flex-col",
        )}
      >
        <div className="shrink-0 px-2 py-2">
          <MobileHorizontalSegmentedControl
            ariaLabel={t("weekColumn")}
            value={displayedWeek}
            options={grid.map((_, week) => ({
              value: week,
              label: weekLabel(week),
            }))}
            itemClassName="w-auto min-w-[68px] px-3"
            onValueChange={(week) => {
              if (
                week <
                acceptedPlanCalendarWeekIndex(
                  completedThroughWeek ?? 0,
                  startDate,
                  firstDayOfWeek,
                  draft.workouts,
                )
              )
                generationPresentation?.onBrowse?.();
              setActiveWeek(week);
            }}
          />
        </div>
        <div
          className={cn(
            "min-h-0 flex-1 px-2 py-2",
            fillHeight && "overflow-y-auto",
          )}
        >
          <div className="space-y-1.5">
            {(grid[displayedWeek] ?? []).map((cell, day) => {
              if (calendar && !dateAt(displayedWeek, day)?.inPlan) return null;
              const filled = cell.length > 0;
              return (
                <div
                  key={`${activeWeek}-${day}`}
                  className="rounded-md bg-background/80 px-3 py-2.5 dark:bg-background/45"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className={cn(
                        "shrink-0 text-sm font-semibold text-muted-foreground",
                        calendar ? "w-20" : "w-12",
                      )}
                    >
                      {weekdayLabels[day]}
                      {calendar ? (
                        <time
                          className="block text-mobile-unit font-normal tabular-nums"
                          dateTime={dateAt(displayedWeek, day)?.date}
                        >
                          {dateAt(displayedWeek, day)?.date}
                        </time>
                      ) : null}
                    </div>
                    <CalendarDayContent
                      key={pendingAt(displayedWeek, day) ? "pending" : "ready"}
                      animate={animateAt(displayedWeek, day)}
                      delay={planDayAt(displayedWeek, day) % 7}
                      className="min-w-0 flex-1"
                    >
                      {filled ? (
                        <div className="min-w-0 flex-1 space-y-1">
                          {dateAt(displayedWeek, day)?.conflicts.length ? (
                            <p className="text-mobile-caption text-destructive">
                              {t("scheduleConflict")}
                            </p>
                          ) : null}
                          {cell.map((workout, workoutIndex) => {
                            const selected =
                              picked?.week === displayedWeek &&
                              picked.day === day &&
                              picked.workoutIndex === workoutIndex;
                            const ordinal =
                              draftGlobalSessionOrdinal.get(
                                draftWorkoutOrdinalKey(workout),
                              ) ??
                              workout.sessionIndex ??
                              1;
                            const strengthSummary = strengthCellSummary(
                              workout,
                              tStrength,
                            );
                            return (
                              <button
                                key={`${activeWeek}-${day}-${workout.sessionIndex ?? 1}-${workoutIndex}`}
                                type="button"
                                data-workout-key={draftWorkoutOrdinalKey(
                                  workout,
                                )}
                                data-workout-position={workoutPositionKey(
                                  workout,
                                  workoutIndex,
                                )}
                                aria-pressed={selected}
                                aria-label={`${workout.name?.trim() || workout.sportType?.trim() || "—"} · S${ordinal}${calendar ? ` · ${dateAt(displayedWeek, day)?.date}` : ""}`}
                                onClick={() => {
                                  pickWorkout(workout, workoutIndex);
                                }}
                                className={cn(
                                  "min-h-11 w-full touch-manipulation select-none rounded-lg bg-muted/55 px-2.5 py-2 text-left outline-none ring-offset-background transition-[background-color,box-shadow,transform] duration-100 hover:bg-neutral-200/75 active:scale-[0.985] active:bg-neutral-200 focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-muted/75 dark:active:bg-muted/90",
                                  selected &&
                                    "bg-primary/10 ring-2 ring-primary/35 dark:bg-primary/15",
                                )}
                              >
                                <div className="flex min-w-0 items-center gap-2">
                                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
                                    {workout.name?.trim() ||
                                      workout.sportType?.trim() ||
                                      "—"}
                                  </span>
                                  <span className="shrink-0 text-mobile-caption tabular-nums text-muted-foreground">
                                    S{ordinal}
                                  </span>
                                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70" />
                                </div>
                                {strengthSummary ? (
                                  <div className="mt-1 flex min-w-0 items-center gap-1 text-[11px] leading-4 text-muted-foreground">
                                    <Dumbbell
                                      className="h-3 w-3 shrink-0"
                                      aria-hidden
                                    />
                                    <span className="truncate">
                                      {strengthSummary}
                                    </span>
                                  </div>
                                ) : workout.structure ? (
                                  <WorkoutRenderer
                                    workout={{
                                      structureKind: workout.structure.kind,
                                      structure: workout.structure,
                                      summary: workout.summary,
                                      text: workout.text,
                                      sportType: normalizeCoachDraftSportType(
                                        workout.sportType,
                                      ),
                                    }}
                                    density="COMPACT"
                                  />
                                ) : blocksForChart(workout.blocks) ? (
                                  <WorkoutPlanChart
                                    plan={blocksForChart(workout.blocks)!}
                                    sportType={normalizeChartSportType(
                                      workout.sportType,
                                    )}
                                    hideAxes
                                    hideTooltip
                                    height={36}
                                  />
                                ) : (
                                  <p className="mt-0.5 line-clamp-2 break-words text-mobile-caption leading-5 text-muted-foreground">
                                    {summarizeCell(workout, 96)}
                                  </p>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      ) : pendingAt(displayedWeek, day) &&
                        generationPresentation ? (
                        pendingContent()
                      ) : (
                        <span className="min-h-11 flex-1 content-center text-sm text-muted-foreground/70">
                          {pendingAt(displayedWeek, day) ? null : t("rest")}
                        </span>
                      )}
                    </CalendarDayContent>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div
        className={cn(
          "hidden overflow-auto",
          responsiveToContainer ? "@min-[35rem]:block" : "pc:block",
          fillHeight
            ? "min-h-0 flex-1"
            : completedThroughWeek === undefined
              ? "max-h-[min(64vh,560px)]"
              : undefined,
        )}
      >
        <div className="w-full min-w-0 px-3 pb-2">
          <div className="flex w-full min-w-0 flex-col gap-1">
            <div
              className={cn(
                "sticky top-0 z-10 grid min-w-0 grid-cols-8 gap-1 bg-neutral-100 text-mobile-caption dark:bg-muted pc:text-xs",
              )}
            >
              <div className="min-w-0 p-1.5 font-medium text-muted-foreground sm:p-2">
                {t("weekColumn")}
              </div>
              {weekdayLabels.map((label) => (
                <div
                  key={label}
                  className="min-w-0 p-1.5 text-center font-medium text-muted-foreground sm:p-2"
                >
                  {label}
                </div>
              ))}
            </div>
            {grid.map((weekRow, week) => (
              <div key={week} className="grid min-w-0 grid-cols-8 gap-1">
                <div className="min-w-0 p-1.5 text-mobile-caption pc:text-xs font-medium text-muted-foreground sm:p-2">
                  {weekLabel(week)}
                </div>
                {weekRow.map((cell, day) => {
                  const filled = cell.length > 0;
                  return (
                    <div
                      key={`${week}-${day}`}
                      className={cn(
                        "flex min-h-[72px] min-w-0 flex-col rounded-sm p-1.5 text-left sm:min-h-[88px] sm:p-2",
                        filled
                          ? "bg-background/80 transition-colors hover:bg-background dark:bg-background/45 dark:hover:bg-background/65"
                          : "bg-background/35 dark:bg-background/20",
                      )}
                    >
                      {calendar && dateAt(week, day)?.inPlan ? (
                        <time
                          className="mb-1 text-mobile-unit tabular-nums text-muted-foreground"
                          dateTime={dateAt(week, day)?.date}
                        >
                          {dateAt(week, day)?.date}
                        </time>
                      ) : null}
                      {dateAt(week, day)?.conflicts.length ? (
                        <p className="text-mobile-caption text-destructive">
                          {t("scheduleConflict")}
                        </p>
                      ) : null}
                      <CalendarDayContent
                        key={pendingAt(week, day) ? "pending" : "ready"}
                        animate={animateAt(week, day)}
                        delay={planDayAt(week, day) % 7}
                        className="flex min-h-0 flex-1 flex-col"
                      >
                        {filled ? (
                          <div className="flex min-h-0 flex-1 flex-col gap-1">
                            {cell.map((workout, workoutIndex) => {
                              const chartPlan = blocksForChart(workout.blocks);
                              const strengthSummary = strengthCellSummary(
                                workout,
                                tStrength,
                              );
                              const selected =
                                picked?.week === week &&
                                picked.day === day &&
                                picked.workoutIndex === workoutIndex;
                              const ordinal =
                                draftGlobalSessionOrdinal.get(
                                  draftWorkoutOrdinalKey(workout),
                                ) ??
                                workout.sessionIndex ??
                                1;
                              return (
                                <button
                                  key={`${week}-${day}-${workout.sessionIndex ?? 1}-${workoutIndex}`}
                                  type="button"
                                  data-workout-key={draftWorkoutOrdinalKey(
                                    workout,
                                  )}
                                  data-workout-position={workoutPositionKey(
                                    workout,
                                    workoutIndex,
                                  )}
                                  aria-pressed={selected}
                                  aria-label={`${workout.name?.trim() || workout.sportType?.trim() || "—"} · S${ordinal}${calendar ? ` · ${dateAt(week, day)?.date}` : ""}`}
                                  onClick={() => {
                                    pickWorkout(workout, workoutIndex);
                                  }}
                                  className={cn(
                                    "touch-manipulation select-none rounded-md bg-neutral-200/70 px-1.5 py-1 text-left outline-none ring-offset-background transition-[background-color,box-shadow,transform] duration-100 hover:bg-neutral-300/70 active:scale-[0.985] active:bg-neutral-300 focus-visible:ring-2 focus-visible:ring-ring dark:bg-muted/50 dark:hover:bg-muted/70 dark:active:bg-muted/90",
                                    selected &&
                                      "bg-primary/10 ring-2 ring-primary/35 dark:bg-primary/15",
                                  )}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="truncate text-mobile-unit pc:text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                                      {workoutSportLabel(workout)}
                                    </span>
                                    <span className="inline-flex items-center gap-0.5 tabular-nums text-mobile-unit pc:text-[10px] text-muted-foreground">
                                      S{ordinal}
                                      <ChevronRight className="h-3 w-3" />
                                    </span>
                                  </div>
                                  {completedThroughWeek !== undefined &&
                                  workout.name ? (
                                    <p className="mt-1 line-clamp-2 break-words text-mobile-caption pc:text-xs font-medium leading-snug text-foreground">
                                      {workout.name}
                                    </p>
                                  ) : null}
                                  {strengthSummary ? (
                                    <div className="mt-1 flex min-w-0 items-center gap-1 text-mobile-unit pc:text-[10px] font-medium leading-tight text-foreground">
                                      <Dumbbell
                                        className="h-3 w-3 shrink-0"
                                        aria-hidden
                                      />
                                      <span className="line-clamp-2 break-words">
                                        {strengthSummary}
                                      </span>
                                    </div>
                                  ) : workout.structure ? (
                                    <div className="mt-0.5 w-full min-w-0">
                                      <WorkoutRenderer
                                        workout={{
                                          structureKind:
                                            workout.structureKind ??
                                            workout.structure.kind,
                                          structure: workout.structure,
                                          summary: workout.summary,
                                          blocks: Array.isArray(workout.blocks)
                                            ? workout.blocks
                                            : null,
                                          text: workout.text,
                                          sportType:
                                            normalizeCoachDraftSportType(
                                              workout.sportType,
                                            ),
                                        }}
                                        density="COMPACT"
                                      />
                                    </div>
                                  ) : chartPlan ? (
                                    <div className="mt-0.5 w-full min-w-0">
                                      <WorkoutPlanChart
                                        plan={chartPlan}
                                        sportType={normalizeChartSportType(
                                          workout.sportType,
                                        )}
                                        hideAxes
                                        hideTooltip
                                        height={36}
                                      />
                                    </div>
                                  ) : (
                                    <p className="mt-0.5 line-clamp-2 break-words text-mobile-caption pc:text-xs leading-snug text-foreground">
                                      {summarizeCell(
                                        workout,
                                        variant === "dialog" ? 56 : 84,
                                      )}
                                    </p>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        ) : pendingAt(week, day) &&
                          generationPresentation &&
                          (!calendar || dateAt(week, day)?.inPlan) ? (
                          pendingContent()
                        ) : (
                          <span className="text-mobile-caption pc:text-[11px] text-muted-foreground/70">
                            {calendar && !dateAt(week, day)?.inPlan
                              ? "—"
                              : pendingAt(week, day)
                                ? null
                                : t("rest")}
                          </span>
                        )}
                      </CalendarDayContent>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {calendarContent}
      <CoachPlanDraftWorkoutDialog
        draft={draft}
        allowRemoteWorkoutDetails={allowRemoteWorkoutDetails}
        presentation={workoutDetailsPresentation}
        open={picked !== null && selectedWorkouts !== null}
        onOpenChange={(open) => {
          if (open) return;
          if (workoutSelection) {
            workoutSelection.onChange(null);
          } else {
            setLocalPicked(null);
          }
          const workout = selectedWorkouts?.[0];
          if (showWorkoutPanel && picked && workout) {
            setActiveWeek(picked.week);
            const key = workoutPositionKey(workout, picked.workoutIndex);
            requestAnimationFrame(() => {
              findWorkoutButton(key)?.focus();
            });
          }
        }}
        onCloseAutoFocus={(event) => {
          const button = findWorkoutButton(returnFocusKeyRef.current);
          if (button) {
            event.preventDefault();
            button.focus();
          }
        }}
        workouts={selectedWorkouts ?? []}
        weekIndex1={selectedWorkouts?.[0]?.weekIndex ?? 1}
        dayIndex1={selectedWorkouts?.[0]?.dayIndex ?? 1}
        calendarDate={
          picked ? dateAt(picked.week, picked.day)?.date : undefined
        }
      />
    </>
  );
}
