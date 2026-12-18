"use client";

import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { Calendar03Icon } from "@hugeicons/core-free-icons";
import { useFormatter, useTranslations } from "next-intl";
import { addCalendarDays } from "@shared/plan-calendar";
import type { CoachPlanCalendar } from "@shared/ai-coach-schema";
import { getScheduledWorkouts, type PlanWorkout } from "@/api/plans";
import { usePlanDetail } from "@/api/usePlans";
import { getPlanWorkoutDisplayKind } from "@/components/plan/detail/plan-detail-utils";
import { useCalendarWeekStartsOn } from "@/lib/calendar-week-start";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import {
  CalendarWorkoutPreview,
  calendarWorkoutStatusClassName,
} from "../calendar/components/CalendarWorkoutPreview";
import { calendarExternalWorkoutStatusClassName } from "../calendar/components/calendar-colors";
import { resolveExternalWorkoutOriginVisual } from "../calendar/components/external-workout-origin";
import { startOfCalendarWeek } from "../calendar/components/utils";
import { useCalendarWorkingDraftQuery } from "../calendar/components/use-calendar-working-draft";
import { CoachPreviewCard } from "./cards/coach-preview-card";

export function CoachPublishedCalendarCard({
  calendar,
  onOpen,
  className,
}: {
  calendar: CoachPlanCalendar;
  onOpen: (date?: string) => void;
  className?: string;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const workingQuery = useCalendarWorkingDraftQuery(calendar.planId, true);
  const weekStartsOn = useCalendarWeekStartsOn();
  const weekStart = startOfCalendarWeek(
    dayjs(calendar.initialDate),
    weekStartsOn,
  ).format("YYYY-MM-DD");
  const weekEnd = addCalendarDays(weekStart, 6);
  const { data: plan } = usePlanDetail(calendar.planId, true, {
    errorSurface: "inline",
  });
  const usesSchedule =
    plan && ["ACTIVE", "PAUSED", "SCHEDULED"].includes(plan.status);
  const { data: schedule } = useQuery({
    queryKey: queryKeys.plans.scheduled(weekStart, weekEnd),
    queryFn: () =>
      getScheduledWorkouts(weekStart, weekEnd, { suppressErrorToast: true }),
    enabled: Boolean(usesSchedule),
  });
  const startDate = plan?.startDate?.slice(0, 10);
  const workouts = usesSchedule
    ? schedule?.inPlan.filter((workout) => workout.planId === calendar.planId)
    : plan?.workouts;
  const byDate = new Map<string, PlanWorkout[]>();
  for (const workout of workouts ?? []) {
    const date =
      workout.scheduledDate?.slice(0, 10) ??
      (!usesSchedule && startDate
        ? addCalendarDays(
            startDate,
            workout.dayOffset ??
              (workout.weekIndex - 1) * 7 + workout.dayIndex - 1,
          )
        : undefined);
    if (!date || date < weekStart || date > weekEnd) continue;
    const dayWorkouts = byDate.get(date) ?? [];
    dayWorkouts.push(workout);
    byDate.set(date, dayWorkouts);
  }
  let weekCount = 0;
  for (const dayWorkouts of byDate.values()) {
    dayWorkouts.sort((a, b) => (a.sessionIndex ?? 1) - (b.sessionIndex ?? 1));
    weekCount += dayWorkouts.length;
  }
  const shortDate = (value: string) =>
    format.dateTime(new Date(`${value}T00:00:00Z`), {
      month: "numeric",
      day: "numeric",
      timeZone: "UTC",
    });
  const pendingEditCount = workingQuery.data?.edits?.length ?? 0;
  const subtitle = [
    `${shortDate(weekStart)} – ${shortDate(weekEnd)}`,
    workouts && t("CalendarExperience.planWorkoutCount", { count: weekCount }),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className={cn("@container w-full", className)}>
      <CoachPreviewCard
        title={calendar.title}
        subtitle={subtitle}
        icon={Calendar03Icon}
        actionLabel={t("AiCoachPage.workspace.viewCalendar")}
        onOpen={() => onOpen(calendar.initialDate)}
      >
        {pendingEditCount > 0 ? (
          <div
            data-calendar-working-status
            className="mb-2 flex items-center gap-2 rounded-control bg-muted px-3 py-1 text-caption text-foreground"
          >
            <span>
              {t("CalendarMove.workingDraft.summaryReady", {
                count: pendingEditCount,
              })}
            </span>
          </div>
        ) : null}
        <ol className="grid grid-cols-7 gap-1 @min-[35rem]:gap-2">
          {Array.from({ length: 7 }, (_, index) => {
            const key = addCalendarDays(weekStart, index);
            const selected = key === calendar.initialDate;
            const inMonth =
              key.slice(0, 7) === calendar.initialDate.slice(0, 7);
            const day = new Date(`${key}T00:00:00Z`);
            const dayWorkouts = byDate.get(key) ?? [];
            const primaryWorkout = dayWorkouts[0];
            const title =
              primaryWorkout?.name?.trim() ||
              t("CalendarExperience.plannedTraining");
            const dayLabel = format.dateTime(day, {
              weekday: "short",
              month: "numeric",
              day: "numeric",
              timeZone: "UTC",
            });
            return (
              <li key={key} className="flex min-w-0">
                <button
                  type="button"
                  data-calendar-day={key}
                  aria-label={dayLabel}
                  aria-current={selected ? "date" : undefined}
                  onClick={() => onOpen(key)}
                  className={cn(
                    "relative z-10 flex w-full min-w-0 flex-col items-center gap-1 rounded-control py-2 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    "@min-[35rem]:items-stretch @min-[35rem]:gap-2 @min-[35rem]:py-0",
                    selected
                      ? "bg-primary text-primary-foreground @min-[35rem]:bg-transparent @min-[35rem]:text-foreground"
                      : "hover:bg-muted/80 @min-[35rem]:hover:bg-transparent",
                  )}
                >
                  <span
                    className={cn(
                      "text-center text-caption @min-[35rem]:text-xs @min-[35rem]:text-muted-foreground",
                      !selected && "text-muted-foreground",
                    )}
                  >
                    {format.dateTime(day, { weekday: "short", timeZone: "UTC" })}
                  </span>
                  <div
                    className={cn(
                      "flex flex-1 flex-col items-center gap-1 rounded-control",
                      "@min-[35rem]:min-h-[100px] @min-[35rem]:items-stretch @min-[35rem]:gap-2 @min-[35rem]:bg-surface @min-[35rem]:p-2",
                      !inMonth &&
                        "@min-[35rem]:bg-secondary @min-[35rem]:text-muted-foreground",
                      selected &&
                        "@min-[35rem]:ring-2 @min-[35rem]:ring-inset @min-[35rem]:ring-ring",
                    )}
                  >
                    <time
                      dateTime={key}
                      aria-current={selected ? "true" : undefined}
                      className="text-sm font-semibold tabular-nums"
                    >
                      {day.getUTCDate()}
                    </time>
                    <span
                      aria-hidden
                      className={cn(
                        "size-1 rounded-full @min-[35rem]:hidden",
                        primaryWorkout
                          ? selected
                            ? "bg-current"
                            : "bg-success"
                          : "bg-transparent",
                      )}
                    />
                    {primaryWorkout ? (() => {
                      const externalVisual =
                        resolveExternalWorkoutOriginVisual(primaryWorkout);
                      const statusKind =
                        getPlanWorkoutDisplayKind(primaryWorkout);
                      return (
                        <div className="hidden min-w-0 space-y-1 @min-[35rem]:block">
                          <div
                            className={cn(
                              "relative flex min-w-0 flex-col gap-1 overflow-hidden rounded-xs p-1",
                              externalVisual && "pl-3",
                              externalVisual
                                ? calendarExternalWorkoutStatusClassName(statusKind)
                                : calendarWorkoutStatusClassName(statusKind),
                            )}
                          >
                            {externalVisual ? (
                              <span
                                aria-hidden="true"
                                data-workout-origin-rail={externalVisual.id}
                                className={cn(
                                  "pointer-events-none absolute inset-y-1 left-1 w-[3px] rounded-full",
                                  externalVisual.railClassName,
                                )}
                              />
                            ) : null}
                            <CalendarWorkoutPreview
                              workout={primaryWorkout}
                              title={title}
                            />
                          </div>
                          {dayWorkouts.length > 1 ? (
                            <p className="text-caption text-muted-foreground">
                              +
                              {t("CalendarExperience.planWorkoutCount", {
                                count: dayWorkouts.length - 1,
                              })}
                            </p>
                          ) : null}
                        </div>
                      );
                    })() : null}
                  </div>
                </button>
              </li>
            );
          })}
        </ol>
      </CoachPreviewCard>
    </div>
  );
}
