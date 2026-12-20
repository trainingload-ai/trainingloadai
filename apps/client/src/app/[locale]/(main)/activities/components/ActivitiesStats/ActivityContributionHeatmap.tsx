"use client";

import * as React from "react";
import { useLocale, useTranslations } from "next-intl";
import { dayjs } from "@/lib/dayjs-tz";
import { cn } from "@/lib/utils";

export type ActivityContributionDay = {
  date: string;
  count: number;
};

type HeatmapMode = "recent" | "year";
type HeatmapVariant = "default" | "showcase";

type HeatmapDay = {
  date: string;
  count: number;
  inRange: boolean;
};

function startOfWeek(date: dayjs.Dayjs) {
  return date.startOf("day").subtract(date.day(), "day");
}

function endOfWeek(date: dayjs.Dayjs) {
  return date.startOf("day").add(6 - date.day(), "day");
}

function buildHeatmapWeeks({
  year,
  daysBack,
  counts,
  mode,
  rangeStart: explicitRangeStart,
  rangeEnd: explicitRangeEnd,
}: {
  year?: number;
  daysBack?: number;
  counts: Map<string, number>;
  mode: HeatmapMode;
  rangeStart?: string;
  rangeEnd?: string;
}) {
  const today = dayjs().startOf("day");
  const explicitStart = explicitRangeStart
    ? dayjs(explicitRangeStart).startOf("day")
    : null;
  const explicitEnd = explicitRangeEnd
    ? dayjs(explicitRangeEnd).startOf("day")
    : null;
  const rangeStart =
    explicitStart?.isValid() && explicitEnd?.isValid()
      ? explicitStart
      : mode === "year" && year
        ? dayjs(`${year}-01-01`).startOf("day")
        : today.subtract(Math.max((daysBack ?? 91) - 1, 0), "day");
  const rangeEnd =
    explicitStart?.isValid() && explicitEnd?.isValid()
      ? explicitEnd
      : mode === "year" && year
        ? dayjs(`${year}-12-31`).isAfter(today)
          ? today
          : dayjs(`${year}-12-31`).startOf("day")
        : today;
  const gridStart = startOfWeek(rangeStart);
  const gridEnd = endOfWeek(rangeEnd);
  const weeks: HeatmapDay[][] = [];

  for (
    let cursor = gridStart;
    cursor.isBefore(gridEnd) || cursor.isSame(gridEnd, "day");
    cursor = cursor.add(7, "day")
  ) {
    const week: HeatmapDay[] = [];
    for (let i = 0; i < 7; i++) {
      const date = cursor.add(i, "day");
      const key = date.format("YYYY-MM-DD");
      week.push({
        date: key,
        count: counts.get(key) ?? 0,
        inRange:
          (date.isAfter(rangeStart) || date.isSame(rangeStart, "day")) &&
          (date.isBefore(rangeEnd) || date.isSame(rangeEnd, "day")),
      });
    }
    weeks.push(week);
  }

  return { weeks, rangeStart, rangeEnd };
}

function getLevel(count: number) {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count === 2) return 2;
  if (count <= 4) return 3;
  return 4;
}

export function activityContributionLevelClass(
  level: number,
  variant: HeatmapVariant,
) {
  if (variant === "showcase") {
    if (level === 1)
      return "bg-[hsl(var(--emerald-200)/0.9)] dark:bg-[hsl(var(--emerald-800)/0.85)]";
    if (level === 2)
      return "bg-[hsl(var(--emerald-400)/0.85)] dark:bg-[hsl(var(--emerald-600)/0.85)]";
    if (level === 3)
      return "bg-[hsl(var(--emerald-600)/0.85)] dark:bg-[hsl(var(--emerald-500)/0.9)]";
    if (level === 4)
      return "bg-[hsl(var(--emerald-800)/0.9)] dark:bg-[hsl(var(--emerald-300))]";
    return "bg-[hsl(var(--neutral-300)/0.75)] dark:bg-visual-heatmap-empty-dark";
  }
  if (level === 1)
    return "bg-[hsl(var(--sky-300)/0.75)] dark:bg-[hsl(var(--sky-900))]";
  if (level === 2)
    return "bg-[hsl(var(--sky-500)/0.75)] dark:bg-[hsl(var(--sky-700))]";
  if (level === 3)
    return "bg-[hsl(var(--sky-700)/0.85)] dark:bg-[hsl(var(--sky-500))]";
  if (level === 4)
    return "bg-[hsl(var(--sky-950))] dark:bg-[hsl(var(--sky-300))]";
  return "bg-surface dark:bg-muted/45";
}

function formatHeatmapMonth(date: dayjs.Dayjs, locale: string) {
  if (locale === "zh") return `${date.month() + 1}月`;
  try {
    return new Intl.DateTimeFormat(locale, {
      month: "short",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(date.year(), date.month(), 1)));
  } catch {
    return date.locale("en").format("MMM");
  }
}

function formatHeatmapMonthDay(date: dayjs.Dayjs, locale: string) {
  try {
    return new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(date.year(), date.month(), date.date())));
  } catch {
    return date.locale("en").format("MMM D");
  }
}

function weekMonthLabel(week: HeatmapDay[], locale: string) {
  const firstOfMonth = week.find(
    (day) => day.inRange && day.date.endsWith("-01"),
  );
  if (!firstOfMonth) return "";
  const date = dayjs(firstOfMonth.date);
  return formatHeatmapMonth(date, locale);
}

function weekdayLabel(dayIndex: number, locale: string) {
  if (dayIndex === 1) return locale === "zh" ? "一" : "Mon";
  if (dayIndex === 3) return locale === "zh" ? "三" : "Wed";
  if (dayIndex === 5) return locale === "zh" ? "五" : "Fri";
  return "";
}

function ShowcaseHeatmap({
  compact,
  weeks,
  locale,
  t,
}: {
  compact: boolean;
  weeks: HeatmapDay[][];
  locale: string;
  t: (key: string, values?: Record<string, string | number | Date>) => string;
}) {
  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  const needsHorizontalScroll = !compact && weeks.length > 26;
  const minGridWidth = needsHorizontalScroll
    ? Math.max(weeks.length * 14, 720)
    : undefined;

  React.useEffect(() => {
    if (!needsHorizontalScroll) return;
    const scroller = scrollRef.current;
    if (!scroller) return;
    scroller.scrollLeft = scroller.scrollWidth;
  }, [needsHorizontalScroll, weeks.length]);

  const monthLabels = React.useMemo(() => {
    const labels: string[] = [];
    let lastLabelIndex = -4;
    for (let i = 0; i < weeks.length; i++) {
      const candidate = weekMonthLabel(weeks[i], locale);
      if (candidate && i - lastLabelIndex >= 3) {
        labels.push(candidate);
        lastLabelIndex = i;
      } else {
        labels.push("");
      }
    }
    return labels;
  }, [locale, weeks]);

  return (
    <div
      ref={scrollRef}
      data-heatmap-scroller={needsHorizontalScroll ? "true" : undefined}
      className={cn(
        "w-full",
        needsHorizontalScroll && "overflow-x-auto overscroll-x-contain pb-1",
      )}
    >
      <div
        className="w-full"
        style={minGridWidth ? { minWidth: `${minGridWidth}px` } : undefined}
      >
        <div
          className="grid w-full gap-1"
          style={{
            gridTemplateColumns: `repeat(${Math.max(weeks.length, 1)}, minmax(0, 1fr))`,
          }}
        >
          {weeks.map((week, weekIndex) => (
            <div key={weekIndex} className="grid grid-rows-7 gap-1">
              {week.map((day) => {
                const level = day.inRange ? getLevel(day.count) : 0;
                return (
                  <div
                    key={day.date}
                    role="gridcell"
                    aria-label={t("day", {
                      date: day.date,
                      count: day.inRange ? day.count : 0,
                    })}
                    title={t("day", {
                      date: day.date,
                      count: day.inRange ? day.count : 0,
                    })}
                    className={cn(
                      "aspect-square w-full justify-self-center",
                      compact
                        ? "max-w-[10px] rounded-micro"
                        : "min-w-[10px] max-w-[13px] rounded-xs",
                      activityContributionLevelClass(level, "showcase"),
                      !day.inRange && "opacity-30",
                    )}
                  />
                );
              })}
            </div>
          ))}
        </div>
        {!compact ? (
          <div
            className="mt-2 grid w-full pr-4 text-mobile-caption font-medium text-visual-heatmap-label pc:text-xs"
            style={{
              gridTemplateColumns: `repeat(${Math.max(weeks.length, 1)}, minmax(0, 1fr))`,
            }}
          >
            {monthLabels.map((label, weekIndex) => (
              <div key={weekIndex} className="min-w-0 overflow-visible">
                {label ? (
                  <span className="whitespace-nowrap">{label}</span>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function ActivityContributionHeatmap({
  days,
  year,
  daysBack = 91,
  mode = "recent",
  rangeStart: requestedRangeStart,
  rangeEnd: requestedRangeEnd,
  className,
  compact = false,
  variant = "default",
}: {
  days: ActivityContributionDay[];
  year?: number;
  daysBack?: number;
  mode?: HeatmapMode;
  rangeStart?: string;
  rangeEnd?: string;
  className?: string;
  compact?: boolean;
  variant?: HeatmapVariant;
}) {
  const t = useTranslations("V2ActivitiesStatsPage.heatmap");
  const locale = useLocale();
  const counts = React.useMemo(() => {
    const next = new Map<string, number>();
    for (const day of days) {
      if (!day.date) continue;
      next.set(day.date, (next.get(day.date) ?? 0) + Math.max(0, day.count));
    }
    return next;
  }, [days]);
  const { weeks, rangeStart, rangeEnd } = React.useMemo(
    () =>
      buildHeatmapWeeks({
        year,
        daysBack,
        counts,
        mode,
        rangeStart: requestedRangeStart,
        rangeEnd: requestedRangeEnd,
      }),
    [counts, daysBack, mode, requestedRangeEnd, requestedRangeStart, year],
  );
  const isShowcase = variant === "showcase";
  const cellSize = compact ? 12 : 10;
  const spacing = 3;
  const labelWidth = compact ? 0 : 28;
  const total = React.useMemo(
    () =>
      days.reduce((sum, day) => {
        const date = dayjs(day.date);
        if (date.isBefore(rangeStart, "day") || date.isAfter(rangeEnd, "day")) {
          return sum;
        }
        return sum + day.count;
      }, 0),
    [days, rangeEnd, rangeStart],
  );

  return (
    <div className={cn("min-w-0", className)}>
      {!compact && !isShowcase ? (
        <div className="mb-2 flex items-center justify-between gap-3 text-mobile-caption pc:text-xs text-muted-foreground">
          <span>
            {t("range", {
              start: formatHeatmapMonthDay(rangeStart, locale),
              end: formatHeatmapMonthDay(rangeEnd, locale),
            })}
          </span>
          <span>{t("total", { count: total })}</span>
        </div>
      ) : null}
      {isShowcase ? (
        <ShowcaseHeatmap
          compact={compact}
          weeks={weeks}
          locale={locale}
          t={t}
        />
      ) : (
        <div
          className={cn(
            compact
              ? "flex justify-center overflow-hidden"
              : isShowcase
                ? "overflow-x-auto overflow-y-hidden pb-1"
                : "overflow-x-auto overflow-y-hidden pb-1",
          )}
        >
          <table
            role={compact ? "presentation" : "grid"}
            aria-readonly="true"
            className="min-w-max table-fixed border-separate"
            style={{ borderSpacing: spacing }}
          >
            {!compact && !isShowcase ? (
              <thead>
                <tr style={{ height: 13 }}>
                  <td style={{ width: labelWidth }} />
                  {weeks.map((week, weekIndex) => (
                    <td
                      key={weekIndex}
                      className="relative text-mobile-unit pc:text-caption leading-none text-muted-foreground"
                      style={{ width: cellSize }}
                    >
                      {weekMonthLabel(week, locale)}
                    </td>
                  ))}
                </tr>
              </thead>
            ) : null}
            <tbody>
              {Array.from({ length: 7 }, (_, dayIndex) => (
                <tr key={dayIndex} style={{ height: cellSize }}>
                  {!compact && !isShowcase ? (
                    <td
                      className="relative pr-2 text-right text-mobile-unit pc:text-caption leading-none text-muted-foreground"
                      style={{ width: labelWidth }}
                    >
                      {weekdayLabel(dayIndex, locale)}
                    </td>
                  ) : null}
                  {weeks.map((week, weekIndex) => {
                    const day = week[dayIndex];
                    const level = day.inRange ? getLevel(day.count) : 0;
                    return (
                      <td
                        key={`${weekIndex}:${day.date}`}
                        role={compact ? undefined : "gridcell"}
                        aria-label={
                          compact
                            ? undefined
                            : t("day", {
                                date: day.date,
                                count: day.inRange ? day.count : 0,
                              })
                        }
                        title={t("day", {
                          date: day.date,
                          count: day.inRange ? day.count : 0,
                        })}
                        className={cn(
                          "rounded-micro ring-1 ring-inset ring-black/5 dark:ring-white/5",
                          isShowcase && "rounded-xs ring-0",
                          activityContributionLevelClass(level, variant),
                          !day.inRange && "opacity-30",
                        )}
                        style={{ width: cellSize, height: cellSize }}
                      />
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!compact && !isShowcase ? (
        <div className="mt-2 flex items-center justify-end gap-1 text-mobile-unit pc:text-caption text-muted-foreground">
          <span>{t("less")}</span>
          {[0, 1, 2, 3, 4].map((level) => (
            <span
              key={level}
              className={cn(
                "size-3 rounded-xs ring-1 ring-inset ring-black/5 dark:ring-white/5",
                activityContributionLevelClass(level, variant),
              )}
            />
          ))}
          <span>{t("more")}</span>
        </div>
      ) : null}
    </div>
  );
}
