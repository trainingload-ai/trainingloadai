"use client";

import { useLayoutEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { calendarWeekLabel } from "@/lib/calendar-week-label";
import { cn } from "@/lib/utils";

export function TrainingWeekStrip({
  weeks,
  selectedWeek,
  onSelectWeek,
  onLoadEarlier,
  loadingEarlier = false,
}: {
  weeks: readonly {
    week: number;
    startDate: string | null;
    label?: string;
    completedCount: number;
    workoutCount: number;
  }[];
  selectedWeek: number;
  onSelectWeek: (week: number) => void;
  onLoadEarlier?: () => void;
  loadingEarlier?: boolean;
}) {
  const t = useTranslations("TrainingCompletion");
  const u = useTranslations("SharedUI");
  const viewport = useRef<HTMLDivElement>(null);
  const previousSelection = useRef<number | null>(null);
  const previousFirstWeek = useRef<number | undefined>(undefined);
  const anchor = useRef<{
    week: number;
    left: number;
    firstWeek: number;
  } | null>(null);
  const requestEarlier = () => {
    const element = viewport.current;
    if (!element || !onLoadEarlier || loadingEarlier) return;
    const bounds = element.getBoundingClientRect();
    const first = [
      ...element.querySelectorAll<HTMLButtonElement>("[data-training-week]"),
    ].find((button) => button.getBoundingClientRect().right > bounds.left);
    if (first)
      anchor.current = {
        week: Number(first.dataset.trainingWeek),
        left: first.getBoundingClientRect().left - bounds.left,
        firstWeek: weeks[0].week,
      };
    onLoadEarlier();
  };
  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const reveal = () => {
      const index = weeks.findIndex((week) => week.week === selectedWeek);
      if (index < 0) return;
      const previous = element.querySelectorAll<HTMLButtonElement>(
        "[data-training-week]",
      )[Math.max(0, index - 1)];
      if (previous)
        element.scrollLeft +=
          previous.getBoundingClientRect().left -
          element.getBoundingClientRect().left;
    };
    if (previousSelection.current !== selectedWeek) {
      reveal();
      anchor.current = null;
    } else if (anchor.current && weeks[0]?.week !== anchor.current.firstWeek) {
      const target = element.querySelector<HTMLButtonElement>(
        `[data-training-week="${anchor.current.week}"]`,
      );
      if (target)
        element.scrollLeft +=
          target.getBoundingClientRect().left -
          element.getBoundingClientRect().left -
          anchor.current.left;
      anchor.current = null;
    } else if (previousFirstWeek.current !== weeks[0]?.week) {
      reveal();
    }
    previousSelection.current = selectedWeek;
    previousFirstWeek.current = weeks[0]?.week;
    let width = element.clientWidth;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth !== width) {
        width = element.clientWidth;
        reveal();
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [selectedWeek, weeks]);

  return (
    <nav
      aria-label={t("weekNavigation")}
      className="flex min-w-0 flex-col gap-2"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-medium text-muted-foreground">
          {t("weekLabel")}
        </h2>
        {onLoadEarlier ? (
          <button
            type="button"
            onClick={requestEarlier}
            disabled={loadingEarlier}
            className="min-h-6 text-xs text-muted-foreground underline-offset-4 hover:underline disabled:opacity-50"
          >
            {loadingEarlier ? u("loadingEllipsis") : t("earlier")}
          </button>
        ) : null}
      </div>
      <div
        ref={viewport}
        onScroll={(event) => {
          if (event.currentTarget.scrollLeft < 1) requestEarlier();
        }}
        className="flex min-w-0 gap-2 overflow-x-auto overscroll-x-contain py-1 [scrollbar-width:thin]"
      >
        {weeks.map((week) => (
          <button
            key={week.week}
            type="button"
            data-training-week={week.week}
            aria-pressed={selectedWeek === week.week}
            onClick={() => onSelectWeek(week.week)}
            className={cn(
              "flex w-40 shrink-0 flex-col gap-1 rounded-control px-3 py-2 text-left text-xs outline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
              selectedWeek === week.week
                ? "bg-foreground text-background"
                : "bg-muted/60 text-muted-foreground hover:text-foreground",
            )}
          >
            <span className="flex items-center justify-between gap-2">
              <span className="font-semibold">
                {week.startDate
                  ? calendarWeekLabel(week.startDate)
                  : t("weekNumber", { week: week.week })}
              </span>
              <span className="tabular-nums opacity-70">
                {week.completedCount}/{week.workoutCount}
              </span>
            </span>
            <span className="whitespace-nowrap tabular-nums opacity-80">
              {week.label ?? "—"}
            </span>
          </button>
        ))}
        <span
          aria-hidden="true"
          className="shrink-0"
          style={{ flexBasis: "max(0px, calc(100% - 20.5rem))" }}
        />
      </div>
    </nav>
  );
}
