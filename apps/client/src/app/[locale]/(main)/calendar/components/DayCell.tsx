"use client";

import React from "react";
import { Dayjs } from "dayjs";
import type { Activity, SportType } from "@/api/activities";
import type { PlanWorkout } from "@/api/plans";
import { getSportTypeIcon } from "@/utils/sportTypeUtils";
import { cn } from "@/lib/utils";
import { Link } from "@/i18n/navigation";
import { useLocale, useTranslations } from "next-intl";
import { formatValue, getUnit } from "@/hooks/useFormatterBySettings";
import { useStore } from "@/lib/store";
import { getCalendarSportSurfaceClass } from "./calendar-ui-utils";
import { calendarMonthFirstDayLabel } from "./calendar-weekday-labels";
import { getSportDisplayName, type SportDefinition } from "@/api/sports";
import { getLocalizedActivityTitle } from "@/lib/activity-title";
import { disambiguateDuplicateActivityTitles } from "@shared/activity-title";
import { groupCalendarDaySessions } from "./calendar-workout-session";
import { activitySupportsDistance } from "@/lib/activity-presentation";

interface DayCellProps {
  date: Dayjs;
  isPast: boolean;
  isToday: boolean;
  activities?: Activity[];
  planWorkouts?: PlanWorkout[];
  className?: string;
  tss?: number;
  isSelected?: boolean;
  onSelect?: () => void;
  sportCatalog?: SportDefinition[];
}

const DayCell: React.FC<DayCellProps> = ({
  date,
  isPast,
  isToday,
  activities = [],
  planWorkouts = [],
  className,
  tss = 0,
  isSelected = false,
  onSelect,
  sportCatalog = [],
}) => {
  const systemUnit = useStore((state) => state.systemUnit);
  const locale = useLocale();
  const t = useTranslations("DayCell");
  const tActivityTitle = useTranslations("ActivityTitle");
  const tSports = useTranslations("SportCatalog");
  const dateKey = date.format("YYYY-MM-DD");
  const isFirstOfMonth = date.date() === 1;
  const period = isToday ? "today" : isPast ? "past" : "future";
  const { standaloneActivities } = groupCalendarDaySessions(planWorkouts, activities);
  const disambiguatedActivities = disambiguateDuplicateActivityTitles(
    standaloneActivities.map((act) => ({
      act,
      displayTitle: getLocalizedActivityTitle(act, tActivityTitle, t("activity")),
      startTime: act.startTime,
      timezone: act.timezone,
    })),
  );
  const activityBars = disambiguatedActivities.slice(0, 1);
  const planBars = planWorkouts?.slice(0, 1) || [];

  const getTssClasses = (tss: number) => {
    if (tss === 0) return "hidden";
    if (tss < 50)
      return "bg-muted text-muted-foreground";
    if (tss < 100)
      return "bg-muted text-foreground";
    return "bg-load-soft text-load";
  };

  return (
    <div
      role="button"
      tabIndex={0}
      data-calendar-date={dateKey}
      data-calendar-period={period}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect?.();
        }
      }}
      className={cn(
        "relative flex h-full min-h-[108px] flex-col gap-1 p-2 transition-colors",
        isToday
          ? "bg-brand-soft/40"
          : isPast
            ? "bg-background hover:bg-muted/45 dark:bg-surface dark:hover:bg-card"
            : "bg-card hover:bg-muted/60 dark:bg-surface-strong/85 dark:hover:bg-surface-pressed/80",
        isSelected && !isToday && "bg-nav-active",
        className,
      )}
    >
      <div className="flex items-center justify-between shrink-0 gap-2">
        {isToday ? (
          <div
            data-calendar-date-label=""
            className="inline-flex items-center gap-1 text-caption font-semibold text-foreground"
          >
            <span>{date.format("DD")}</span>
            <span aria-hidden="true" className="size-1.5 rounded-full bg-brand" />
          </div>
        ) : (
          <span
            data-calendar-date-label=""
            className={cn(
              "truncate text-caption",
              isFirstOfMonth ? "font-semibold" : "font-medium",
              isPast && !isSelected
                ? "text-muted-foreground"
                : "text-foreground",
            )}
          >
            {isFirstOfMonth
              ? calendarMonthFirstDayLabel(dateKey, locale)
              : date.format("DD")}
          </span>
        )}
        {tss > 0 ? (
          <div
            className={`text-caption min-w-7 text-center px-2 py-1 rounded-badge tabular-nums ${getTssClasses(tss)} font-medium`}
          >
            {Math.round(tss)}
          </div>
        ) : null}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="flex flex-col gap-1 mt-1 min-h-0">
          {planBars.map((planWorkout) => (
            <div
              key={planWorkout.id}
              className={cn(
                "min-h-5 p-1 w-full rounded-control text-caption font-medium",
                getCalendarSportSurfaceClass(planWorkout.sportType),
              )}
              title={`${t("planTitle")}｜${planWorkout.notes || planWorkout.text || ""}`}
            >
              <span className="line-clamp-2 break-words">
                {planWorkout.notes?.trim() ||
                  planWorkout.name?.trim() ||
                  planWorkout.text}
              </span>
            </div>
          ))}
          {planWorkouts.length > planBars.length ? (
            <div className="text-caption text-muted-foreground">
              +{planWorkouts.length - planBars.length} {t("moreTraining")}
            </div>
          ) : null}
          {activityBars.map(({ act, displayTitle, disambiguationTime }, idx) => {
            const showDistance = activitySupportsDistance(sportCatalog, act);
            const meta = [
              disambiguationTime,
              getSportDisplayName(sportCatalog, act, tSports),
              showDistance
                ? `${formatValue(act.distance || 0, "distance", systemUnit)} ${getUnit("distance", systemUnit)}`
                : null,
              `${formatValue(act.duration || 0, "duration", systemUnit)} ${getUnit("duration", systemUnit)}`,
            ]
              .filter(Boolean)
              .join(" · ");
            const title = [
              disambiguationTime
                ? `${disambiguationTime} ${displayTitle}`
                : displayTitle,
              getSportDisplayName(sportCatalog, act, tSports),
              showDistance
                ? `${t("distance")} ${formatValue(act.distance || 0, "distance", systemUnit)}`
                : null,
              `${t("duration")} ${formatValue(act.duration || 0, "duration", systemUnit)}`,
            ]
              .filter(Boolean)
              .join(" ｜ ");

            return (
              <Link
                key={idx}
                href={`/activities/${act.hashId}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(event) => event.stopPropagation()}
                className={cn(
                  "min-h-5 p-1 w-full rounded-control text-caption cursor-pointer",
                  getCalendarSportSurfaceClass(act.sportType),
                )}
                title={title}
              >
                <div className="flex items-center gap-1 overflow-hidden">
                  {getSportTypeIcon(
                    act.sportType as SportType,
                    "w-3 h-3 shrink-0",
                  )}
                  <span className="whitespace-nowrap truncate">{meta}</span>
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default React.memo(DayCell);
