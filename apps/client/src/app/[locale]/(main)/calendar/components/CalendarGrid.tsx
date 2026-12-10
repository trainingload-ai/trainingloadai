"use client";

import React from "react";
import type { Dayjs } from "dayjs";
import { useLocale, useTranslations } from "next-intl";
import DayCell from "./DayCell";
import type { Activity } from "@/api/activities";
import type { PlanWorkout } from "@/api/plans";
import { cn } from "@/lib/utils";
import { useSportCatalog } from "@/api/sports";

import { calendarToday } from "./calendar-move-model";
import { calendarWeekdayLabels } from "./calendar-weekday-labels";

const WeekdaysHeader: React.FC<{ firstWeekday: number }> = ({ firstWeekday }) => {
  const locale = useLocale();
  const labels = React.useMemo(
    () => calendarWeekdayLabels(locale, firstWeekday),
    [locale, firstWeekday],
  );
  return (
    <>
      {labels.map((w, i) => (
        <div key={`${w}-${i}`} className="p-2 text-sm text-muted-foreground">
          {w}
        </div>
      ))}
    </>
  );
};

const CalendarGrid: React.FC<{
  currentMonth: Dayjs;
  weeks: Dayjs[][];
  selectedDate: Dayjs;
  onSelectDate: (date: Dayjs) => void;
  activitiesByDate: Record<string, Activity[]>;
  workoutsByDate: Record<string, PlanWorkout[]>;
  tssByDate: Record<string, number>;
  range?: {
    startOfWeek: Dayjs;
    end: Dayjs;
  } | null;
  className?: string;
}> = ({
  currentMonth,
  weeks,
  selectedDate,
  onSelectDate,
  activitiesByDate,
  workoutsByDate,
  tssByDate,
  range,
  className,
}) => {
  const t = useTranslations("CalendarExperience");
  const { data: sportCatalog = [] } = useSportCatalog();
  const todayKey = calendarToday();
  void currentMonth;

  return (
    <div className={cn("flex min-h-0 flex-col gap-2", className)}>
      <div className="flex items-center justify-between">
        <div className="text-mobile-caption pc:text-xs uppercase tracking-[0.18em] text-muted-foreground md:hidden">
          {t("monthOverview")}
        </div>
      </div>
      <div className="grid grid-cols-7 shrink-0 rounded-t-card bg-surface">
        <WeekdaysHeader firstWeekday={weeks[0]?.[0]?.day() ?? 0} />
      </div>

      <div className="space-y-px overflow-hidden rounded-b-card bg-surface dark:bg-background">
        {weeks.map((week, idx) => {
          return (
            <div
              key={idx}
              className="grid grid-cols-7 gap-px"
            >
              {week.map((d) => {
                const dateKey = d.format("YYYY-MM-DD");
                const isHighlighted =
                  range &&
                  (d.isSame(range.startOfWeek, "day") ||
                    d.isAfter(range.startOfWeek)) &&
                  (d.isSame(range.end, "day") || d.isBefore(range.end));

                return (
                  <div
                    key={dateKey}
                    className={`min-h-0 ${
                      isHighlighted
                        ? "bg-[hsl(var(--emerald-50))] dark:bg-[hsl(var(--emerald-950))]/55"
                        : ""
                    }`}
                  >
                    <DayCell
                      date={d}
                      isPast={dateKey < todayKey}
                      isToday={dateKey === todayKey}
                      isSelected={d.isSame(selectedDate, "day")}
                      onSelect={() => onSelectDate(d)}
                      activities={(activitiesByDate || {})[dateKey]}
                      planWorkouts={workoutsByDate[dateKey]}
                      tss={tssByDate[dateKey] || 0}
                      sportCatalog={sportCatalog}
                    />
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default CalendarGrid;
