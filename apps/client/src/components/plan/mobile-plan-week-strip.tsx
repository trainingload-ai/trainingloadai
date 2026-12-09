"use client";

import { sectionHeaderClassName } from "@/components/ui/section-header";

import { useId } from "react";
import dayjs from "dayjs";
import { CheckCircleIcon, CircleIcon, WarningCircleIcon, PlayCircleIcon, ClockIcon, MoonStarsIcon, ArrowCircleRightIcon, XCircleIcon } from "@phosphor-icons/react";
import { PlanWeekSportIcon } from "./plan-week-sport-icon";
import { useLocale, useTranslations } from "next-intl";
import type { PlanWorkout } from "@/api/plans";
import { getPlanWorkoutDisplayKind, getPlanWorkoutStatusLabel } from "./detail/plan-detail-utils";
import { cn } from "@/lib/utils";
import { calendarWeekLabel } from "@/lib/calendar-week-label";

export type MobilePlanWeekDay = {
  dateKey: string;
  isToday: boolean;
  notGenerated: boolean;
  workouts: PlanWorkout[];
};

const statusTone = {
  done: { icon: CheckCircleIcon, iconClass: "bg-success-soft", textClass: "text-success" },
  incomplete: { icon: WarningCircleIcon, iconClass: "bg-warning-soft", textClass: "text-warning" },
  moved: { icon: ArrowCircleRightIcon, iconClass: "bg-warning-soft", textClass: "text-warning" },
  skipped: { icon: XCircleIcon, iconClass: "bg-muted", textClass: "text-muted-foreground" },
  inProgress: { icon: PlayCircleIcon, iconClass: "bg-info-soft", textClass: "text-info" },
  upcoming: { icon: CircleIcon, iconClass: "bg-brand-soft", textClass: "text-brand-text" },
};

export function MobilePlanWeekStrip({ days, selectedDateKey, week, onSelectDay }: {
  days: MobilePlanWeekDay[];
  selectedDateKey: string;
  week: number;
  onSelectDay: (dateKey: string) => void;
}) {
  const t = useTranslations("V2PlanPage");
  const tMobile = useTranslations("V2PlanDetailPage.mobile");
  const tRolling = useTranslations("RollingPlan");
  const locale = useLocale();
  const titleId = useId();
  const today = days.find(day => day.isToday)?.dateKey;

  return (
    <section aria-labelledby={titleId} className="flex min-w-0 flex-col">
      <header className={cn(sectionHeaderClassName, "px-1")}>
        <h2 id={titleId} className="text-sm font-semibold leading-5">
          {t("weekSchedule.title")}
        </h2>
        <span className="text-xs leading-4 text-muted-foreground">
          {days[0] ? calendarWeekLabel(days[0].dateKey) : t("weekLoad.currentWeek", { week })}
        </span>
      </header>
      <div className="grid grid-cols-7 gap-1 rounded-surface bg-surface p-2">
        {days.map((day) => {
          const date = dayjs(day.dateKey).toDate();
          const workout = day.workouts[0];
          const kind = workout
            ? getPlanWorkoutDisplayKind(
                { status: workout.status, scheduledDate: day.dateKey },
                dayjs(today),
              )
            : null;
          const tone = kind ? statusTone[kind] : null;
          const label =
            workout && kind
              ? getPlanWorkoutStatusLabel(t, kind)
              : day.notGenerated
                ? tRolling("notGenerated")
                : tMobile("restDay");
          const Marker = tone?.icon;
          const EmptyIcon = day.notGenerated ? ClockIcon : MoonStarsIcon;
          const selected = selectedDateKey === day.dateKey;
          return (
            <button
              key={day.dateKey}
              type="button"
              aria-label={`${new Intl.DateTimeFormat(locale, { dateStyle: "full" }).format(date)} · ${label}`}
              aria-pressed={selected}
              aria-current={day.isToday ? "date" : undefined}
              onClick={() => onSelectDay(day.dateKey)}
              className={cn(
                "flex min-w-0 flex-col items-center rounded-control px-1 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring active:opacity-70",
                selected && "bg-card shadow-card",
                day.isToday && "bg-info-soft",
              )}
            >
              <span
                className={cn(
                  "text-caption text-muted-foreground",
                  day.isToday && "font-semibold text-info",
                )}
              >
                {new Intl.DateTimeFormat(locale, { weekday: "narrow" }).format(date)}
              </span>
              <span
                className={cn(
                  "mt-1 text-caption font-semibold tabular-nums",
                  day.isToday && "text-info",
                )}
              >
                {date.getDate()}
              </span>
              <span
                className={cn(
                  "mt-2 grid aspect-square w-full max-w-9 place-items-center rounded-control",
                  tone?.iconClass ?? "bg-muted",
                  tone?.textClass ?? "text-muted-foreground",
                )}
                aria-hidden="true"
              >
                {workout ? (
                  <PlanWeekSportIcon workout={workout} />
                ) : (
                  <EmptyIcon weight="fill" className="size-5" />
                )}
              </span>
              <span
                className={cn(
                  "mt-1 flex w-full min-w-0 items-center justify-center gap-1 text-caption font-medium leading-4",
                  tone?.textClass ?? "text-muted-foreground",
                )}
              >
                {Marker ? (
                  <Marker weight="fill" className="size-2 shrink-0" aria-hidden="true" />
                ) : null}
                <span className="truncate">
                  {day.workouts.length > 1 ? `+${day.workouts.length - 1} · ` : ""}
                  {label}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
