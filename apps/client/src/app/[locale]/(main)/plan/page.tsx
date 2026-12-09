"use client";

import { SectionHeader, sectionHeaderClassName, sectionActionClassName, sectionStackClassName } from "@/components/ui/section-header";

import {
  generatedPlanThrough,
  isPlanDateNotGenerated,
  isRollingPlan,
  naturalWeekStart,
} from "@/lib/rolling-plan";
import { RollingPlanCoverage } from "@/components/plan/rolling-plan-coverage";
import { calendarIsoWeekday } from "@shared/plan-calendar";
import dayjs from "dayjs";
import dynamic from "next/dynamic";
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Layers3,
  MessageCircle,
  Mountain,
  Plus,
  Sparkles,
  Target,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { getSportDisplayName, useSportCatalog } from "@/api/sports";
import { useEffect, useMemo, useState } from "react";
import { Link } from "@/i18n/navigation";
import { useActivePlan } from "@/api/usePlans";
import { usePlanHistory } from "@/api/use-plan-history";
import {
  type PlanWorkout,
  type TrainingPlanDetail,
} from "@/api/plans";
import type { SportType } from "@/api/activities";
import type { ParsedPlan } from "@/api/workout";
import { Button } from "@/components/ui/button";
import { PlanWorkoutActivityLinkControl } from "@/components/plan/plan-workout-activity-link-control";
import { PlanExecutionAdviceCard } from "@/components/plan/PlanExecutionAdviceCard";
import { AccessGuardedLink } from "@deployment/managed-ui";
import {
  PlanWorkoutListRow,
  planWorkoutRowSport,
} from "@/components/plan/plan-workout-list-row";
import { useLocale, useTranslations } from "next-intl";
import { useSetPageTitle } from "@/hooks/useSetPageTitle";
import { cn } from "@/lib/utils";
import { formatWorkoutDuration } from "@/lib/workout-display-utils";
import { resolveWorkoutSportLabelKind } from "@/lib/workout-sport-label";
import { PlanPageSkeleton } from "./plan-page-skeleton";
import {
  PlanReviewsPanel,
  PlanToolbarPortal,
  type PlanBottomTab,
} from "./plan-toolbar-and-review";
import { CompetitionPlanImpactCard } from "@/components/competition/competition-plan-impact-card";
import { MobilePlanNavigation } from "@/components/mobile-app/components/MobilePlanNavigation";
import {
  MobilePlanWorkoutRow,
  WorkoutMiniChart,
} from "@/components/plan/mobile-plan-workout-row";
import { getPlanFocusWorkouts } from "@/components/plan/mobile-plan-load-model";
import { MobilePlanDetailSheet } from "@/components/plan/mobile-plan-detail";
import { MobilePlanWeekStrip } from "@/components/plan/mobile-plan-week-strip";
import { TrainingCompletionOverview } from "@/components/plan/training-completion-overview";
import { TrainingWeekStrip } from "@/components/plan/training-week-strip";
import { calendarWeekLabel } from "@/lib/calendar-week-label";
import { summarizePlanCycleProgress } from "@/components/plan/plan-cycle-progress-model";
import {
  buildWeekGroups,
  buildWorkoutListNotes,
  buildWorkoutListTitle,
  getPlanWorkoutDisplayKind,
  getPlanWorkoutMovedByLabel,
  getPlanWorkoutStatusLabel,
  getRollingPlanCurrentDate,
  type PlanWorkoutDisplayKind,
  type WeekGroup,
} from "@/components/plan/detail/plan-detail-utils";

const PlanCreateLauncher = dynamic(
  () =>
    import("@/components/plan/plan-create-launcher").then(
      (module) => module.PlanCreateLauncher,
    ),
  { ssr: false },
);

const ViewWorkoutDialog = dynamic(
  () =>
    import("@/components/plan/view-workout-dialog").then(
      (module) => module.ViewWorkoutDialog,
    ),
  { ssr: false },
);

const PlanWeekLoadChart = dynamic(
  () =>
    import("@/components/plan/plan-week-load-chart").then(
      (module) => module.PlanWeekLoadChart,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="h-56 animate-pulse bg-background/60" aria-hidden />
    ),
  },
);

type TranslateFn = ReturnType<typeof useTranslations>;

function getWeekdayLabel(t: TranslateFn, dayIndex: number) {
  const keys = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
  return t(`weekday.${keys[Math.max(0, dayIndex - 1)] ?? "mon"}`);
}

function getWeekdayLabelFromDate(t: TranslateFn, date: dayjs.Dayjs) {
  const keys = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
  return t(`weekday.${keys[date.day()]}`);
}

type DerivedWorkout = Omit<PlanWorkout, "planId"> & {
  planId: string;
  scheduledDateKey: string | null;
  uiWeekIndex: number;
  uiDayIndex: number;
  dayLabel: string;
  dateLabel: string;
  sport: "run" | "bike" | "swim" | "other";
  statusLabel: string;
  displayKind: PlanWorkoutDisplayKind;
  isToday: boolean;
  isOverdue: boolean;
};

/** PRIMARY 关联活动上的实际负荷（与复盘 / PMC 同源口径） */
function primaryActualLoadFromWorkout(workout: PlanWorkout): number {
  const primary = workout.links?.find((l) => l.role === "PRIMARY");
  const v = primary?.actualLoad;
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;
}

type WeekSummary = {
  week: number;
  startDate: string | null;
  label?: string;
  workoutCount: number;
  completedCount: number;
  missedCount: number;
  skippedCount: number;
  movedCount: number;
  pendingCount: number;
  state: "done" | "current" | "next";
};

type DaySummary = {
  dayIndex: number;
  dayLabel: string;
  dateLabel: string;
  workoutCount: number;
  completedCount: number;
  /** 当日已完成课次 PRIMARY 实际负荷之和 */
  actualLoadSum: number;
  /** 当日所有排期课次的 estimatedLoad 之和（与周条「计划」口径一致） */
  estimatedLoadSum: number;
  isToday: boolean;
  workouts: DerivedWorkout[];
};

function parsePlanBlocks(planWorkout?: PlanWorkout) {
  const blocks = planWorkout?.blocks;
  if (!blocks) return null;
  try {
    if (typeof blocks === "string") {
      const parsed = JSON.parse(blocks);
      return Array.isArray(parsed) ? (parsed as ParsedPlan) : null;
    }
    return Array.isArray(blocks) ? (blocks as ParsedPlan) : null;
  } catch {
    return null;
  }
}

function Panel({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "bg-background pc:rounded-none pc:bg-transparent ",
        className,
      )}
    >
      {children}
    </section>
  );
}

function SectionTitle({ title }: { title: string }) {
  return <SectionHeader title={title} />;
}

function LoadingState() {
  return <PlanPageSkeleton />;
}

function normalizeSport(workout: PlanWorkout): DerivedWorkout["sport"] {
  return planWorkoutRowSport(workout.sportType);
}

function detectIndexOffsets(plan: TrainingPlanDetail): {
  weekOffset: 0 | 1;
  dayOffset: 0 | 1;
} {
  const weekValues = plan.workouts
    .map((w) => w.weekIndex)
    .filter((v): v is number => Number.isFinite(v));
  const dayValues = plan.workouts
    .map((w) => w.dayIndex)
    .filter((v): v is number => Number.isFinite(v));

  const weekOffset: 0 | 1 = weekValues.some((v) => v <= 0) ? 1 : 0;
  const dayOffset: 0 | 1 = dayValues.some((v) => v <= 0) ? 1 : 0;
  return { weekOffset, dayOffset };
}

function toUiWeekIndex(rawWeekIndex: number, weekOffset: 0 | 1): number {
  return Math.max(1, rawWeekIndex + weekOffset);
}

function toUiDayIndex(rawDayIndex: number, dayOffset: 0 | 1): number {
  return Math.min(7, Math.max(1, rawDayIndex + dayOffset));
}

function getUiWeekDay(
  workout: PlanWorkout,
  offsets: { weekOffset: 0 | 1; dayOffset: 0 | 1 },
) {
  if (
    typeof workout.dayOffset === "number" &&
    Number.isFinite(workout.dayOffset)
  ) {
    const d = Math.max(0, Math.floor(workout.dayOffset));
    return {
      uiWeekIndex: Math.floor(d / 7) + 1,
      uiDayIndex: (d % 7) + 1,
    };
  }
  return {
    uiWeekIndex: toUiWeekIndex(workout.weekIndex, offsets.weekOffset),
    uiDayIndex: toUiDayIndex(workout.dayIndex, offsets.dayOffset),
  };
}

function getWorkoutDate(
  plan: TrainingPlanDetail,
  workout: PlanWorkout,
  options: { weekOffset: 0 | 1; dayOffset: 0 | 1 },
) {
  if (workout.scheduledDate) {
    const date = isRollingPlan(plan)
      ? workout.scheduledDate.slice(0, 10)
      : workout.scheduledDate;
    return dayjs(date).startOf("day");
  }
  if (!plan.startDate) {
    return null;
  }

  // dayOffset 是服务端真值；若缺失再回退 week/day 推导。
  const offsetDays =
    typeof workout.dayOffset === "number" && Number.isFinite(workout.dayOffset)
      ? Math.max(0, Math.floor(workout.dayOffset))
      : (() => {
          const { uiWeekIndex: uiWeek, uiDayIndex: uiDay } = getUiWeekDay(
            workout,
            options,
          );
          return (uiWeek - 1) * 7 + (uiDay - 1);
        })();

  return dayjs(plan.startDate).startOf("day").add(offsetDays, "day");
}

function toDerivedWorkout(
  t: TranslateFn,
  plan: TrainingPlanDetail,
  workout: PlanWorkout,
  offsets: { weekOffset: 0 | 1; dayOffset: 0 | 1 },
  todayKey: string,
): DerivedWorkout {
  const date = getWorkoutDate(plan, workout, offsets);
  const dateKey = date?.format("YYYY-MM-DD") ?? null;
  const isToday = dateKey === todayKey;
  const displayKind = getPlanWorkoutDisplayKind(
    { status: workout.status, scheduledDate: dateKey },
    dayjs(todayKey),
  );
  const isOverdue = displayKind === "incomplete";
  const { uiWeekIndex, uiDayIndex } = getUiWeekDay(workout, offsets);
  const dayLabel = date
    ? getWeekdayLabelFromDate(t, date)
    : getWeekdayLabel(t, uiDayIndex);

  return {
    ...workout,
    planId: workout.planId ?? plan.id,
    scheduledDateKey: dateKey,
    uiWeekIndex,
    uiDayIndex,
    dayLabel,
    dateLabel: date ? date.format("M/D") : t("workout.unscheduled"),
    sport: normalizeSport(workout),
    displayKind,
    statusLabel: getPlanWorkoutStatusLabel(t, displayKind),
    isToday,
    isOverdue,
  };
}

function buildWeekSummaries(
  plan: TrainingPlanDetail,
  currentWeekIndex: number,
  currentDayIndex: number | null,
  offsets: { weekOffset: 0 | 1; dayOffset: 0 | 1 },
  todayKey: string,
  rollingWeeks: WeekGroup[] | null,
) {
  const weeks = rollingWeeks
    ? rollingWeeks.map(({ weekIndex, calendarRange, days }) => ({
        week: weekIndex,
        startDate: calendarRange?.from ?? null,
        label: calendarRange
          ? `${dayjs(calendarRange.from).format("M/D")} – ${dayjs(calendarRange.through).format("M/D")}`
          : undefined,
        workouts: days.flatMap(({ workouts, dateKey, dayIndex }) =>
          workouts.map(({ status }) => ({ status, dateKey, dayIndex })),
        ),
      }))
    : Array.from({ length: Math.max(1, plan.periodWeeks || 1) }, (_, index) => {
        const week = index + 1;
        return {
          week,
          startDate: plan.startDate ? dayjs(plan.startDate).add(index * 7, "day").format("YYYY-MM-DD") : null,
          label: plan.startDate ? `${dayjs(plan.startDate).add(index * 7, "day").format("M/D")} – ${dayjs(plan.startDate).add(index * 7 + 6, "day").format("M/D")}` : undefined,
          workouts: plan.workouts
            .filter((item) => getUiWeekDay(item, offsets).uiWeekIndex === week)
            .map((workout) => ({
              status: workout.status,
              dateKey: getWorkoutDate(plan, workout, offsets)?.format("YYYY-MM-DD") ?? null,
              dayIndex: getUiWeekDay(workout, offsets).uiDayIndex,
            })),
        };
      });

  return weeks.map(({ week, startDate, label, workouts }): WeekSummary => {
    const state =
      week < currentWeekIndex
        ? "done"
        : week === currentWeekIndex
          ? "current"
          : "next";
    const counts = summarizePlanCycleProgress(workouts, {
      phase: state === "done" ? "past" : state === "current" ? "current" : "future",
      todayKey,
      currentDayIndex,
    });

    return {
      week,
      startDate,
      label,
      workoutCount: workouts.length,
      completedCount: counts.completed,
      missedCount: counts.missed,
      skippedCount: counts.skipped,
      movedCount: counts.moved,
      pendingCount: counts.pending,
      state,
    };
  });
}

function buildCurrentWeekDays(args: {
  t: TranslateFn;
  plan: TrainingPlanDetail;
  currentWeekIndex: number;
  offsets: { weekOffset: 0 | 1; dayOffset: 0 | 1 };
  todayKey: string;
  rollingWeek?: WeekGroup;
}) {
  const { t, plan, currentWeekIndex, offsets, todayKey, rollingWeek } = args;
  const fixedWeekWorkouts = rollingWeek
    ? []
    : plan.workouts.filter(
        (item) => getUiWeekDay(item, offsets).uiWeekIndex === currentWeekIndex,
      );

  return Array.from({ length: 7 }, (_, index) => {
    const dayIndex = index + 1;
    const rollingDay = rollingWeek?.days[index];
    const workouts = (
      rollingDay?.workouts ??
      fixedWeekWorkouts.filter((item) => getUiWeekDay(item, offsets).uiDayIndex === dayIndex)
    )
      .map((item) => toDerivedWorkout(t, plan, item, offsets, todayKey))
      .sort((a, b) => (a.sessionIndex ?? 1) - (b.sessionIndex ?? 1));

    const fallbackDate =
      rollingDay?.dateKey
        ? dayjs(rollingDay.dateKey)
        : plan.startDate == null
        ? null
        : dayjs(plan.startDate)
            .startOf("day")
            .add((currentWeekIndex - 1) * 7 + index, "day");
    const firstWorkoutDate = workouts[0]?.scheduledDateKey
      ? dayjs(workouts[0].scheduledDateKey)
      : null;
    const displayDate = firstWorkoutDate ?? fallbackDate;
    const dateLabel = displayDate
      ? displayDate.format("M/D")
      : t("workout.unscheduled");
    const dayLabel = displayDate
      ? getWeekdayLabelFromDate(t, displayDate)
      : getWeekdayLabel(t, dayIndex);

    const actualLoadSum = workouts
      .filter((item) => item.status === "DONE")
      .reduce((sum, item) => sum + primaryActualLoadFromWorkout(item), 0);

    const estimatedLoadSum = workouts.reduce((sum, item) => {
      const v = item.estimatedLoad;
      return (
        sum + (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0)
      );
    }, 0);

    return {
      dayIndex,
      dayLabel,
      dateLabel,
      workoutCount: workouts.length,
      completedCount: workouts.filter((item) => item.status === "DONE").length,
      actualLoadSum,
      estimatedLoadSum,
      isToday: workouts.some((item) => item.isToday),
      workouts,
    } satisfies DaySummary;
  });
}

function describePlanStatus(t: TranslateFn, plan: TrainingPlanDetail) {
  switch (plan.status) {
    case "ACTIVE":
      return t("status.active");
    case "PAUSED":
      return t("status.paused");
    case "COMPLETED":
      return t("status.completed");
    case "CANCELLED":
      return t("status.cancelled");
    default:
      return t("status.draft");
  }
}

const emptyPlanActionClassName =
  "group flex h-full w-full flex-col items-stretch justify-start gap-0 whitespace-normal rounded-surface bg-neutral-100 px-3 py-2.5 text-left font-normal text-foreground shadow-none transition-colors hover:bg-neutral-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background dark:bg-muted/45 dark:hover:bg-muted";

function EmptyPlanActionContent({
  icon: Icon,
  title,
  description,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
}) {
  return (
    <>
      <span className="flex w-full items-center justify-between gap-2">
        <Icon className="h-4 w-4 text-muted-foreground transition-colors group-hover:text-foreground/90" />
        <ArrowRight className="h-3.5 w-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground/90" />
      </span>
      <span className="mt-2 block text-sm font-semibold">{title}</span>
      <span className="mt-1 block text-mobile-caption font-normal leading-5 text-muted-foreground pc:text-xs">
        {description}
      </span>
    </>
  );
}

function EmptyActivePlan({ t }: { t: TranslateFn }) {
  return (
    <>
      <div className="flex min-h-[520px] w-full items-center justify-center px-5 py-16 pc:hidden">
        <div className="flex max-w-sm flex-col items-center text-center">
          <div className="grid h-11 w-11 place-items-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <CalendarDays className="h-[21px] w-[21px]" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight text-foreground">
            {t("empty.title")}
          </h1>
          <p className="mt-2 text-sm leading-5 text-muted-foreground">
            {t("empty.description")}
          </p>
          <PlanCreateLauncher
            size="touch"
            className="mt-5 min-w-28 bg-foreground px-5 text-sm font-semibold text-background hover:bg-foreground/90"
          >
            {t("empty.createPlan")}
          </PlanCreateLauncher>
        </div>
      </div>

      <div className={cn("mx-auto hidden w-full max-w-6xl flex-col gap-3 pb-2 pc:flex", sectionStackClassName)}>
        <header className="px-1 py-1">
          <section className="rounded-surface bg-neutral-100 p-3 dark:bg-muted/45">
            <div className="flex items-center gap-2 text-mobile-caption pc:text-xs text-muted-foreground">
              <CalendarDays className="h-3.5 w-3.5" />
              <span>{t("header.title")}</span>
            </div>
            <h1 className="mt-2 text-base font-semibold tracking-normal text-foreground">
              {t("empty.title")}
            </h1>
            <p className="mt-1 max-w-2xl text-sm leading-5 text-muted-foreground">
              {t("empty.description")}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <PlanCreateLauncher
                variant="default"
                size="sm"
                className="bg-foreground text-background hover:bg-foreground/90"
              >
                <Plus className="h-4 w-4" />
                {t("empty.createPlan")}
              </PlanCreateLauncher>
              <Button
                asChild
                variant="ghost"
                size="sm"
                className="bg-background text-muted-foreground dark:bg-black/20"
              >
                <Link href="/plans/templates">
                  <Layers3 className="h-4 w-4" />
                  {t("empty.viewHistory")}
                </Link>
              </Button>
            </div>
          </section>
        </header>

        <div
          className={cn(
            "flex flex-col gap-2 pc:grid pc:grid-cols-[minmax(0,1fr)_320px] pc:items-start pc:gap-3",
            "pc:[grid-template-areas:'main_aside']", sectionStackClassName,
          )}
        >
          <aside className="order-1 min-w-0 pc:order-none pc:[grid-area:aside]">
            <Panel className="">
              <SectionTitle title={t("empty.includesTitle")} />
              <div className="space-y-3">
                <div className="space-y-3 text-sm text-muted-foreground">
                  <div className="rounded-surface bg-neutral-100 px-3 py-2 dark:bg-muted/45">
                    {t("empty.includes.structure")}
                  </div>
                  <div className="rounded-surface bg-neutral-100 px-3 py-2 dark:bg-muted/45">
                    {t("empty.includes.daily")}
                  </div>
                  <div className="rounded-surface bg-neutral-100 px-3 py-2 dark:bg-muted/45">
                    {t("empty.includes.review")}
                  </div>
                </div>
              </div>
            </Panel>
          </aside>

          <main
            className={cn(
              "order-2 flex min-w-0 flex-col gap-2 pc:gap-3 pc:order-none",
              "pc:[grid-area:main] pc:min-h-0", sectionStackClassName,
            )}
          >
            <Panel className="">
              <SectionTitle title={t("empty.nextSteps.title")} />
              <div className="grid gap-3 sm:grid-cols-3">
                <PlanCreateLauncher
                  mode="ai"
                  className={emptyPlanActionClassName}
                >
                  <EmptyPlanActionContent
                    icon={Sparkles}
                    title={t("empty.nextSteps.aiTitle")}
                    description={t("empty.nextSteps.aiDescription")}
                  />
                </PlanCreateLauncher>
                <Link href="/plans/templates" className={emptyPlanActionClassName}>
                  <EmptyPlanActionContent
                    icon={Layers3}
                    title={t("empty.nextSteps.historyTitle")}
                    description={t("empty.nextSteps.historyDescription")}
                  />
                </Link>
                <AccessGuardedLink
                  href="/ai-coach"
                  className={emptyPlanActionClassName}
                >
                  <EmptyPlanActionContent
                    icon={MessageCircle}
                    title={t("empty.nextSteps.coachTitle")}
                    description={t("empty.nextSteps.coachDescription")}
                  />
                </AccessGuardedLink>
              </div>
            </Panel>
          </main>
        </div>
      </div>
    </>
  );
}

/** 本周负荷 */
function WeekLoadMap({
  currentWeekIndex,
  days,
  weekStartDate,
}: {
  currentWeekIndex: number;
  days: DaySummary[];
  weekStartDate?: string | null;
}) {
  return (
    <Panel>
      <PlanWeekLoadChart
        week={currentWeekIndex}
        weekLabel={weekStartDate ? calendarWeekLabel(weekStartDate) : undefined}
        plannedSessions={days.reduce((sum, day) => sum + day.workoutCount, 0)}
        data={days.map((day) => ({
          key: `${day.dayLabel} · ${day.dateLabel}`,
          label: day.dayLabel,
          actual: day.actualLoadSum,
          planned: day.estimatedLoadSum,
        }))}
      />
    </Panel>
  );
}

// 本周训练列表
function WorkoutList({
  workouts,
  emptyLabel,
  t,
  onOpenWorkout,
  hideTitle = false,
}: {
  workouts: DerivedWorkout[];
  emptyLabel?: string;
  t: TranslateFn;
  onOpenWorkout: (workout: DerivedWorkout) => void;
  hideTitle?: boolean;
}) {
  const tSports = useTranslations("SportCatalog");
  const detailT = useTranslations("V2PlanDetailPage");
  const tActivities = useTranslations("activities");
  const tLoad = useTranslations("V2PlanDetailPage.mobile.loadChart");
  const { data: sportCatalog = [] } = useSportCatalog();
  return (
    <Panel className="flex flex-col gap-3">
      {hideTitle ? null : <SectionTitle title={t("workout.title")} />}
      <div className="space-y-1.5">
        {workouts.length === 0 ? (
          <div className="rounded-surface border border-dashed border-border/70 bg-neutral-100 px-4 py-6 text-sm text-muted-foreground dark:bg-muted/45">
            {emptyLabel ?? t("workout.empty")}
          </div>
        ) : (
          workouts.map((workout) => {
            const isStrength = resolveWorkoutSportLabelKind(workout) === "strength";
            const isGhost = workout.displayKind === "moved";
            const movedByLabel = getPlanWorkoutMovedByLabel(t, workout.movedBy);
            const title = buildWorkoutListTitle(detailT, workout);
            const notes = buildWorkoutListNotes(workout);
            const subtitle = notes && notes !== title ? notes : null;
            const duration = formatWorkoutDuration(
              workout.summary.durationSeconds,
            );
            const meta = [
              getSportDisplayName(sportCatalog, workout, tSports),
              duration !== "--" ? duration : null,
            ]
              .filter(Boolean)
              .join(" · ");

            return (
              <PlanWorkoutListRow
                key={workout.id}
                dateLabel={workout.dateLabel}
                dayLabel={workout.dayLabel}
                displayKind={workout.displayKind}
                onOpen={() => onOpenWorkout(workout)}
                sessionLabel={
                  workout.sessionIndex > 1
                    ? t("workout.session", { index: workout.sessionIndex })
                    : undefined
                }
                statusLabel={workout.statusLabel}
                subtitle={subtitle}
                title={title}
                meta={meta}
                chart={<WorkoutMiniChart workout={workout} />}
                metrics={isStrength ? undefined : [
                  { label: tActivities("distance"), value: "—" },
                  {
                    label: tActivities("duration"),
                    value: duration !== "--" ? duration : "—",
                  },
                  {
                    label: tLoad("plannedLoad"),
                    value:
                      workout.estimatedLoad != null
                        ? String(Math.round(workout.estimatedLoad))
                        : "—",
                  },
                ]}
                footerLeading={
                  <>
                    {isGhost ? (
                      movedByLabel ? (
                        <span className="inline-flex rounded-compact bg-background/70 px-1.5 py-0.5 text-mobile-caption pc:text-[11px] text-muted-foreground dark:bg-black/20">
                          {movedByLabel}
                        </span>
                      ) : null
                    ) : (
                      <div className="pointer-events-auto inline-flex max-w-full">
                        <PlanWorkoutActivityLinkControl
                          workoutId={workout.id}
                          sportType={workout.sportType}
                          scheduledDateKey={workout.scheduledDateKey}
                          links={workout.links}
                          compact
                        />
                      </div>
                    )}
                  </>
                }

              />
            );
          })
        )}
      </div>
    </Panel>
  );
}

function TodayWorkoutList({
  workouts,
  plan,
  onOpenWorkout,
  t,
}: {
  workouts: DerivedWorkout[];
  plan: TrainingPlanDetail;
  onOpenWorkout: (workout: DerivedWorkout) => void;
  t: TranslateFn;
}) {
  return (
    <ul role="list" className="flex flex-col gap-3">
      {workouts.map((workout) => (
        <li key={workout.id}>
          <MobilePlanWorkoutRow
            plan={plan}
            workout={workout}
            showDateBlock={false}
            emptyTitle={t("today.empty")}
            emptyDetail={t("today.empty")}
            onClick={() => onOpenWorkout(workout)}
          />
        </li>
      ))}
    </ul>
  );
}

function TodayWorkouts({
  workouts,
  emptyLabel,
  plan,
  onOpenWorkout,
  t,
}: {
  workouts: DerivedWorkout[];
  emptyLabel?: string;
  plan: TrainingPlanDetail;
  onOpenWorkout: (workout: DerivedWorkout) => void;
  t: TranslateFn;
}) {
  return (
    <Panel className="flex flex-col">
      <SectionTitle title={t("today.title")} />
      {workouts.length > 0 ? (
        <TodayWorkoutList
          plan={plan}
          workouts={workouts}
          onOpenWorkout={onOpenWorkout}
          t={t}
        />
      ) : (
        <div className="rounded-surface bg-neutral-100 px-4 py-6 text-sm text-muted-foreground dark:bg-muted/45">
          {emptyLabel ?? t("today.empty")}
        </div>
      )}
    </Panel>
  );
}

/**
 * 周目标
 * @param totalSessions 总课次
 * @param completedSessions 已完成课次
 * @param currentDayIndex 当前天数
 * @param t 翻译函数
 * @returns
 */
function WeekGoal({
  totalSessions,
  completedSessions,
  currentDayIndex,
  t,
}: {
  totalSessions: number;
  completedSessions: number;
  currentDayIndex: number | null;
  t: TranslateFn;
}) {
  return (
    <Panel className="flex flex-col">
      <SectionTitle title={t("goal.title")} />
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-muted-foreground">
            <Target className="h-4 w-4" />
            {t("goal.weekSessions")}
          </span>
          <span className="font-semibold">{totalSessions}</span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-muted-foreground">
            <CheckCircle2 className="h-4 w-4" />
            {t("goal.completed")}
          </span>
          <span className="font-semibold">{completedSessions}</span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-muted-foreground">
            <Mountain className="h-4 w-4" />
            {t("goal.progressTo")}
          </span>
          <span className="font-semibold">
            {currentDayIndex ? t("goal.dayNumber", { day: currentDayIndex }) : t("goal.notStarted")}
          </span>
        </div>
      </div>
    </Panel>
  );
}

function CoachSuggestion({
  plan,
  remainingWeeks,
  completedSessions,
  totalSessions,
  currentWorkout,
  mobile = false,
  t,
}: {
  plan: TrainingPlanDetail;
  remainingWeeks: number;
  completedSessions: number;
  totalSessions: number;
  currentWorkout?: PlanWorkout | null;
  mobile?: boolean;
  t: TranslateFn;
}) {
  const rollingT = useTranslations("RollingPlan");
  const tHome = useTranslations("V2HomePage");
  const tMobile = useTranslations("V2PlanDetailPage.mobile");
  const rolling = isRollingPlan(plan);
  const through = generatedPlanThrough(plan)?.slice(0, 10);
  const fallbackSummary = rolling
    ? through
      ? rollingT("generatedThrough", { date: through })
      : rollingT("notGenerated")
    : t("coach.description", {
        status: describePlanStatus(t, plan),
        completed: completedSessions,
        total: totalSessions,
        remainingWeeks: Math.max(0, remainingWeeks),
      });
  const coachParams = new URLSearchParams({
    intent: "plan-followup",
    source: "plan",
    openReason: "plan_followup",
    planId: plan.id,
  });

  return (
    <PlanExecutionAdviceCard
      title={t("coach.title")}
      askLabel={mobile ? tHome("header.askCoach") : t("coach.ask")}
      askHref={`/ai-coach?${coachParams.toString()}`}
      surface="PLAN_SIDEBAR"
      planId={plan.id}
      fallbackSummary={fallbackSummary}
      fallbackTags={[describePlanStatus(t, plan)]}
      className=""
      planPresentation={{
        layout: mobile ? "mobile" : "sidebar",
        planTitle: plan.title,
        metrics: [
          !mobile && rolling
            ? { label: rollingT("title"), value: through ?? rollingT("notGenerated") }
            : {
                label: mobile ? tMobile("currentWeek") : t("header.currentCycle"),
                value: !mobile
                  ? `${plan.currentWeekIndex ?? 1}/${plan.periodWeeks}`
                  : plan.periodWeeks
                  ? t("coach.weekValue", { current: plan.currentWeekIndex ?? 1, total: plan.periodWeeks })
                  : t("weekLoad.currentWeek", { week: plan.currentWeekIndex ?? 1 }),
              },
          {
            label: mobile ? t("coach.todayLoad") : t("weekLoad.title"),
            value:
              typeof currentWorkout?.estimatedLoad === "number"
                ? String(Math.round(currentWorkout.estimatedLoad))
                : "--",
          },
          {
            label: mobile ? t("coach.weekCompleted") : t("goal.completed"),
            value: `${completedSessions}/${totalSessions}`,
          },
        ],
      }}
    />
  );
}

function MobileTodayWorkouts({
  emptyLabel,
  title,
  emptyDetail,
  onOpenPlan,
  onOpenWorkout,
  plan,
  t,
  workouts,
}: {
  emptyLabel?: string;
  title?: string;
  emptyDetail?: string;
  onOpenPlan: () => void;
  onOpenWorkout: (workout: DerivedWorkout) => void;
  plan: TrainingPlanDetail;
  t: TranslateFn;
  workouts: DerivedWorkout[];
}) {
  const tMobile = useTranslations("V2PlanDetailPage.mobile");

  return (
    <section className="flex flex-col pc:hidden">
      <div className={cn(sectionHeaderClassName, "px-1")}>
        <h2 className="text-sm font-semibold leading-5 text-foreground">
          {title ?? t("today.title")}
        </h2>
        <button type="button" onClick={onOpenPlan} className={cn(sectionActionClassName, "px-1")}>
          {t("today.viewTodayPlan")}
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </button>
      </div>
      {workouts.length > 0 ? (
        <TodayWorkoutList plan={plan} workouts={workouts} onOpenWorkout={onOpenWorkout} t={t} />
      ) : (
        <MobilePlanWorkoutRow
          plan={plan}
          workout={null}
          showDateBlock={false}
          emptyTitle={emptyLabel ?? tMobile("restDay")}
          emptyDetail={emptyLabel ?? emptyDetail ?? tMobile("noPlannedWorkout")}
        />
      )}
    </section>
  );
}

export default function V2PlanPage() {
  const t = useTranslations("V2PlanPage");
  const rollingT = useTranslations("RollingPlan");
  const locale = useLocale();
  useSetPageTitle(t("header.title"));
  const { active, isLoading } = useActivePlan(true);
  const [selectedWorkout, setSelectedWorkout] = useState<DerivedWorkout | null>(
    null,
  );
  const [mobilePlanDetailOpen, setMobilePlanDetailOpen] = useState(false);

  const primaryPlan = active?.plan ?? null;
  const rolling = isRollingPlan(primaryPlan);
  const todayKey = rolling && primaryPlan
    ? getRollingPlanCurrentDate(primaryPlan)
    : dayjs().format("YYYY-MM-DD");
  const history = usePlanHistory(primaryPlan, todayKey);
  const plan = history.plan;
  const rollingWeeks = useMemo(
    () => rolling && plan ? buildWeekGroups(t, plan) : null,
    [rolling, plan, t],
  );
  const currentRollingWeek = rollingWeeks?.find(
    (week) => week.calendarRange?.from === naturalWeekStart(todayKey),
  );
  const selectedWorkoutWeek =
    rolling && selectedWorkout?.scheduledDateKey
      ? naturalWeekStart(selectedWorkout.scheduledDateKey)
      : null;
  const workoutDialogWeek = selectedWorkoutWeek
    ? rollingWeeks?.find((week) => week.calendarRange?.from === selectedWorkoutWeek)
        ?.weekIndex
    : selectedWorkout?.uiWeekIndex;
  const offsets = useMemo(
    () =>
      plan
        ? detectIndexOffsets(plan)
        : { weekOffset: 0 as const, dayOffset: 0 as const },
    [plan],
  );
  const currentWeekIndex =
    currentRollingWeek?.weekIndex ?? active?.currentWeekIndex ?? 1;
  const currentDayIndex =
    currentRollingWeek && plan?.currentDayIndex
      ? calendarIsoWeekday(todayKey)
      : active?.currentDayIndex ?? null;
  const [selectedWeek, setSelectedWeek] = useState<number | null>(null);
  const [bottomTab, setBottomTab] = useState<PlanBottomTab>("workouts");

  const weekSummaries = useMemo(
    () =>
      plan
        ? buildWeekSummaries(
            plan,
            currentWeekIndex || 1,
            currentDayIndex,
            offsets,
            todayKey,
            rollingWeeks,
          )
        : [],
    [plan, currentWeekIndex, currentDayIndex, offsets, todayKey, rollingWeeks],
  );

  const effectiveWeek =
    selectedWeek !== null && weekSummaries.some(({ week }) => week === selectedWeek)
      ? selectedWeek
      : currentWeekIndex;
  const selectedRollingWeek = rollingWeeks?.find(
    (week) => week.weekIndex === effectiveWeek,
  );
  const weekNotGenerated = selectedRollingWeek?.days.every(
    (day) => day.notGenerated && day.workouts.length === 0,
  );
  const currentWeekDays = useMemo(
    () =>
      plan
        ? buildCurrentWeekDays({
            t,
            plan,
            currentWeekIndex: effectiveWeek,
            offsets,
            todayKey,
            rollingWeek: selectedRollingWeek,
          })
        : [],
    [plan, effectiveWeek, offsets, t, todayKey, selectedRollingWeek],
  );

  const currentWeekWorkouts = useMemo(
    () => currentWeekDays.flatMap((day) => day.workouts),
    [currentWeekDays],
  );
  const focusedWorkout = useMemo(
    () => (plan ? getPlanFocusWorkouts(plan, dayjs(todayKey).toDate()).currentWorkout : null),
    [plan, todayKey],
  );
  const derivedWorkouts = useMemo(
    () =>
      plan
        ? plan.workouts
            .map((workout) => toDerivedWorkout(t, plan, workout, offsets, todayKey))
            .sort((a, b) => (a.sessionIndex ?? 1) - (b.sessionIndex ?? 1))
        : [],
    [offsets, plan, t, todayKey],
  );
  const todayWorkouts = useMemo(
    () => derivedWorkouts.filter(workout => workout.isToday),
    [derivedWorkouts],
  );
  const mobileWeekDays = useMemo(() => {
    const monday = dayjs(naturalWeekStart(todayKey));
    return Array.from({ length: 7 }, (_, index) => {
      const dateKey = monday.add(index, "day").format("YYYY-MM-DD");
      return {
        dateKey,
        isToday: dateKey === todayKey,
        notGenerated: plan ? isPlanDateNotGenerated(plan, dateKey) : false,
        workouts: derivedWorkouts.filter(workout => workout.scheduledDateKey === dateKey),
      };
    });
  }, [derivedWorkouts, plan, todayKey]);
  const [selectedMobileDate, setSelectedMobileDate] = useState(todayKey);
  const mobileSelectedDay = mobileWeekDays.find(day => day.dateKey === selectedMobileDate)
    ?? mobileWeekDays.find(day => day.isToday)!;
  const mobileWeekWorkouts = mobileWeekDays.flatMap(day => day.workouts);
  const mobileDayTitle = mobileSelectedDay.isToday ? undefined : t("today.selectedDay", {
    date: new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", weekday: "short" }).format(dayjs(mobileSelectedDay.dateKey).toDate()),
  });
  const activePlanSummary = useMemo(
    () =>
      plan
        ? {
            ...plan,
            workoutCount: plan.workouts.length,
            completedWorkoutCount: plan.workouts.filter(
              (workout) => workout.status === "DONE",
            ).length,
          }
        : null,
    [plan],
  );
  const remainingWeeks = plan
    ? Math.max(0, (plan.periodWeeks ?? 1) - (currentWeekIndex || 1))
    : 0;
  const planStart = plan?.startDate?.slice(0, 10);
  const planEnd = plan && planStart
    ? rolling
      ? generatedPlanThrough(plan)?.slice(0, 10)
      : plan.endDate?.slice(0, 10) ?? dayjs(plan.startDate)
          .add(Math.max(1, plan.periodWeeks ?? 1) * 7 - 1, "day")
          .format("YYYY-MM-DD")
    : undefined;
  const todayEmptyLabel = plan && isPlanDateNotGenerated(plan, todayKey)
    ? rollingT("notGenerated")
    : undefined;

  // 初始化周选择跟随当前周；当当前周变化时自动同步。
  useEffect(() => {
    setSelectedWeek(currentWeekIndex);
  }, [currentWeekIndex, plan?.id]);
  useEffect(() => {
    setSelectedMobileDate(todayKey);
  }, [todayKey, plan?.id]);

  if (isLoading) {
    return (
      <>
        <MobilePlanNavigation />
        <LoadingState />
      </>
    );
  }

  if (!plan) {
    return (
      <>
        <MobilePlanNavigation />
        <EmptyActivePlan t={t} />
      </>
    );
  }

  return (
    <>
      <MobilePlanNavigation />
      <PlanToolbarPortal />
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 pb-3 pc:gap-4">
        {/* 内容区域 */}
        <div className="flex flex-col gap-3">
          <div className="order-1 flex min-w-0 flex-col gap-4 pc:hidden">
            <div className="flex flex-col gap-0">
              <CoachSuggestion
                plan={plan}
                remainingWeeks={remainingWeeks}
                completedSessions={mobileWeekWorkouts.filter((workout) => workout.status === "DONE").length}
                totalSessions={mobileWeekWorkouts.length}
                currentWorkout={focusedWorkout}
                mobile
                t={t}
              />
              {planStart && planEnd ? (
                <CompetitionPlanImpactCard
                  anchorDate={todayKey}
                  startDate={planStart}
                  endDate={planEnd}
                  locale={locale}
                />
              ) : null}
            </div>
            <MobilePlanWeekStrip
              days={mobileWeekDays}
              selectedDateKey={mobileSelectedDay.dateKey}
              week={currentWeekIndex}
              onSelectDay={setSelectedMobileDate}
            />
            <MobileTodayWorkouts
              plan={plan}
              workouts={mobileSelectedDay.workouts}
              title={mobileDayTitle}
              emptyLabel={mobileSelectedDay.notGenerated ? rollingT("notGenerated") : undefined}
              emptyDetail={t("today.emptyDay")}
              t={t}
              onOpenPlan={() => setMobilePlanDetailOpen(true)}
              onOpenWorkout={setSelectedWorkout}
            />
          </div>
          {/* Desktop completion summary and weekly training. */}
          <main className="hidden min-w-0 flex-col gap-3 pc:flex">
            <TrainingCompletionOverview workouts={derivedWorkouts} todayKey={todayKey} />

            <TrainingWeekStrip
              weeks={weekSummaries}
              selectedWeek={effectiveWeek}
              onSelectWeek={setSelectedWeek}
              onLoadEarlier={history.hasEarlier ? history.loadEarlier : undefined}
              loadingEarlier={history.loadingEarlier}
            />

            {/* 本周负荷 */}
            {weekNotGenerated ? null : (
              <WeekLoadMap
                currentWeekIndex={effectiveWeek}
                days={currentWeekDays}
                weekStartDate={weekSummaries.find((week) => week.week === effectiveWeek)?.startDate}
              />
            )}

            {/* 训练 / 周报月报复盘 切换 */}
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-1 border-b border-border/50 pb-2">
                <button
                  type="button"
                  onClick={() => setBottomTab("workouts")}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-sm font-semibold transition-colors",
                    bottomTab === "workouts"
                      ? "bg-muted text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("workout.title")}
                </button>
                <button
                  type="button"
                  onClick={() => setBottomTab("reviews")}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-sm font-semibold transition-colors",
                    bottomTab === "reviews"
                      ? "bg-muted text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {locale.startsWith("zh") ? "周报 / 月报复盘" : "Weekly & Monthly Reviews"}
                </button>
              </div>

              {bottomTab === "workouts" ? (
                <WorkoutList
                  hideTitle
                  workouts={currentWeekWorkouts}
                  emptyLabel={weekNotGenerated ? rollingT("notGenerated") : undefined}
                  t={t}
                  onOpenWorkout={setSelectedWorkout}

                />
              ) : (
                <PlanReviewsPanel />
              )}
            </div>
          </main>
        </div>

        {selectedWorkout ? (
          <ViewWorkoutDialog
            open={Boolean(selectedWorkout)}
            onOpenChange={(open) => {
              if (!open) setSelectedWorkout(null);
            }}
            planId={selectedWorkout.planId ?? undefined}
            workoutId={selectedWorkout.id}
            weekIndex={workoutDialogWeek ? workoutDialogWeek - 1 : undefined}
            dayIndex={
              rolling && selectedWorkout.scheduledDateKey
                ? calendarIsoWeekday(selectedWorkout.scheduledDateKey) - 1
                : selectedWorkout.uiDayIndex - 1
            }
            notes={selectedWorkout.notes}
            text={selectedWorkout.text}
            sportType={selectedWorkout.sportType as SportType}
            plan={parsePlanBlocks(selectedWorkout)}
          />
        ) : null}
        <MobilePlanDetailSheet
          plan={activePlanSummary}
          open={mobilePlanDetailOpen}
          onOpenChange={setMobilePlanDetailOpen}
        />
      </div>
    </>
  );
}
