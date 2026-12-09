"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";

import type { PlanWorkoutDisplayKind } from "@/components/plan/detail/plan-detail-utils";
import { getWeekWorkoutCardChrome } from "@/components/plan/detail/plan-detail-utils";
import {
  getLocalizedActivityTitle,
  getLocalizedDemoWorkoutNote,
} from "@/lib/activity-title";
import { cn } from "@/lib/utils";

export type PlanWorkoutRowSport = "run" | "bike" | "swim" | "other";

export type PlanWorkoutFocusMetric = {
  label: string;
  value: ReactNode;
};

export function planWorkoutRowSport(
  sportType: string | null | undefined,
): PlanWorkoutRowSport {
  switch (String(sportType ?? "").toUpperCase()) {
    case "CYCLING":
      return "bike";
    case "SWIM":
      return "swim";
    case "RUN":
      return "run";
    default:
      return "other";
  }
}

function statusPillClassName(displayKind: PlanWorkoutDisplayKind) {
  if (displayKind === "done") {
    return "bg-success-soft text-success";
  }
  if (displayKind === "incomplete") {
    return "bg-warning-soft text-warning";
  }
  if (displayKind === "inProgress") {
    return "bg-info-soft text-info";
  }
  if (displayKind === "moved") {
    return "bg-load-soft text-load";
  }
  return "bg-muted text-muted-foreground";
}

/**
 * iOS WorkoutFocusRow 在 Web 的共用壳层。
 * 首页、计划和日历只负责准备各自的数据，信息层级和状态表现保持一致。
 */
export function PlanWorkoutListRow({
  ariaLabel,
  chart,
  className,
  style,
  dateLabel,
  dayLabel,
  displayKind,
  footerActions,
  footerLeading,
  footerVisibility = "always",
  headerClassName,
  loadBadge,
  meta,
  metrics,
  onOpen,
  sessionLabel,
  statusLabel,
  subtitle,
  title,
}: {
  ariaLabel?: string;
  chart?: ReactNode;
  className?: string;
  style?: import("react").CSSProperties;
  dateLabel?: string;
  dayLabel?: string;
  displayKind: PlanWorkoutDisplayKind;
  footerActions?: ReactNode;
  footerLeading?: ReactNode;
  /** iOS 首页卡片把训练操作收进详情 Sheet；桌面端仍可保留快捷操作。 */
  footerVisibility?: "always" | "desktop";
  headerClassName?: string;
  loadBadge?: ReactNode;
  meta?: string | null;
  metrics?: readonly PlanWorkoutFocusMetric[];
  onOpen?: () => void;
  sessionLabel?: string;
  statusLabel?: string;
  subtitle?: string | null;
  title: string;
}) {
  const tActivityTitle = useTranslations("ActivityTitle");
  const localizedTitle = getLocalizedActivityTitle(
    { title },
    tActivityTitle,
    title,
  );
  const localizedSubtitle = getLocalizedDemoWorkoutNote(
    subtitle,
    tActivityTitle,
  );
  const showDate = Boolean(dayLabel || dateLabel);
  const showFooter = Boolean(footerLeading || footerActions);

  return (
    <article
      style={style}
      className={cn(
        "relative overflow-hidden rounded-card px-4 py-3 text-left transition-colors",
        getWeekWorkoutCardChrome(displayKind),
        className,
      )}
    >
      <button
        type="button"
        disabled={!onOpen}
        aria-label={ariaLabel ?? localizedTitle}
        onClick={onOpen}
        className="absolute inset-0 z-0 cursor-pointer rounded-[inherit] bg-transparent outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-default"
      />

      <div
        className={cn(
          "pointer-events-none relative z-10 flex min-w-0 items-center gap-3",
          headerClassName,
        )}
      >
        {showDate ? (
          <div className="flex h-14 w-16 shrink-0 flex-col items-center justify-center rounded-control bg-surface pc:h-12 pc:w-14">
            <span className="whitespace-nowrap px-1 text-caption font-medium uppercase text-muted-foreground">
              {dayLabel}
            </span>
            <span className="whitespace-nowrap px-1 text-subheading font-semibold tabular-nums text-foreground pc:text-body">
              {dateLabel ?? "--"}
            </span>
          </div>
        ) : null}

        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h3 className="min-w-0 flex-1 truncate text-subheading font-semibold leading-5 text-foreground pc:text-body">
              {localizedTitle}
            </h3>
            {sessionLabel ? (
              <span className="shrink-0 text-caption font-medium text-muted-foreground">
                {sessionLabel}
              </span>
            ) : null}
          </div>
          {localizedSubtitle ? (
            <p className="mt-1 line-clamp-2 text-body leading-5 text-muted-foreground pc:line-clamp-1 pc:text-caption">
              {localizedSubtitle}
            </p>
          ) : null}
          <div className="mt-1 flex min-w-0 items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-caption font-medium text-muted-foreground">
              {meta}
            </span>
            {loadBadge ? <span className="shrink-0">{loadBadge}</span> : null}
            {statusLabel ? (
              <span
                className={cn(
                  "shrink-0 rounded-badge px-2 py-1 text-caption font-semibold",
                  statusPillClassName(displayKind),
                )}
              >
                {statusLabel}
              </span>
            ) : null}
          </div>
        </div>

        {chart ? <div className="shrink-0">{chart}</div> : null}
      </div>

      {metrics?.length ? (
        <div className="pointer-events-none relative z-10 mt-3 grid min-h-8 grid-cols-3 gap-2 overflow-hidden pc:min-h-0">
          {metrics.slice(0, 3).map((metric) => (
            <div
              key={metric.label}
              className="flex min-w-0 flex-nowrap items-center justify-center gap-1 rounded-control bg-surface px-2 py-1 text-center pc:block pc:px-3 pc:py-2"
            >
              <div className="truncate text-caption text-muted-foreground">
                {metric.label}
              </div>
              <div className="shrink-0 truncate text-caption font-semibold tabular-nums text-foreground pc:mt-1">
                {metric.value}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {showFooter ? (
        <div
          className={cn(
            "pointer-events-none relative z-10 mt-3 min-w-0 items-center gap-2 pt-1",
            footerVisibility === "desktop" ? "hidden pc:flex" : "flex",
          )}
        >
          <div className="min-w-0 flex-1">{footerLeading}</div>
          <div className="ml-auto flex shrink-0 items-center justify-end gap-1">
            {footerActions}
          </div>
        </div>
      ) : null}
    </article>
  );
}
