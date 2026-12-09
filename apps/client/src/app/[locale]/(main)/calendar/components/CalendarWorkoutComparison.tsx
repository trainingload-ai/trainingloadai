"use client";

import { useTranslations } from "next-intl";
import type { Activity } from "@/api/activities";
import type { PlanWorkout } from "@/api/plans";
import { cn } from "@/lib/utils";
import { formatWorkoutDuration } from "@/lib/workout-display-utils";
import { workoutSessionMetrics } from "./calendar-workout-session";

/**
 * Adaptive 3-tier actual-vs-planned display for compact calendar cards.
 * Uses the parent `@container/calendar-card` inline-size (inner content width,
 * offset by card padding ~16px from the outer card thresholds 120px / 180px):
 * - Wide (>= 164px content / ~180px card): tight 3-column Actual/Planned table
 *   (12px font, 20px line-height, tabular-nums, right-aligned, no-wrap + ellipsis).
 * - Medium (104px–163px content / ~120–180px card): single-line actual summary
 *   ("50m · 8.8km · 负荷 86") + completion dot; planned targets move to hover tooltip.
 * - Narrow (< 104px content / ~120px card): single key value (duration) + completion dot;
 *   full comparison moves to hover tooltip.
 */
function resolveCompletionTone(
  metrics: ReturnType<typeof workoutSessionMetrics>,
): "met" | "deviated" | "neutral" {
  const pair =
    metrics.duration.actual != null &&
    metrics.duration.planned != null &&
    metrics.duration.planned > 0
      ? metrics.duration
      : metrics.load.actual != null &&
          metrics.load.planned != null &&
          metrics.load.planned > 0
        ? metrics.load
        : metrics.distance.actual != null &&
            metrics.distance.planned != null &&
            metrics.distance.planned > 0
          ? metrics.distance
          : null;
  if (!pair || pair.actual == null || pair.planned == null || pair.planned <= 0) {
    return "neutral";
  }
  const ratio = pair.actual / pair.planned;
  return ratio >= 0.85 && ratio <= 1.25 ? "met" : "deviated";
}

export function CalendarWorkoutComparison({
  workout,
  activity,
  compact = false,
}: {
  workout: PlanWorkout;
  activity?: Activity;
  compact?: boolean;
}) {
  const t = useTranslations("CalendarWorkoutSession");
  const metrics = workoutSessionMetrics(workout, activity);
  const rows = [
    {
      key: "duration",
      ...metrics.duration,
      format: (value: number) =>
        value === 0 ? "0m" : formatWorkoutDuration(value),
      formatCompact: (value: number) =>
        value === 0 ? "0m" : formatWorkoutDuration(value),
    },
    {
      key: "distance",
      ...metrics.distance,
      format: (value: number) => `${(value / 1000).toFixed(1)} km`,
      formatCompact: (value: number) => `${(value / 1000).toFixed(1)}km`,
    },
    {
      key: "load",
      ...metrics.load,
      format: (value: number) => `${Math.round(value)} TSS`,
      formatCompact: (value: number) => `${t("load")} ${Math.round(value)}`,
    },
  ].filter(
    (row) =>
      row.key !== "distance" ||
      (row.actual != null && row.actual > 0) ||
      (row.planned != null && row.planned > 0),
  );

  if (!compact) {
    return (
      <table className="w-full text-left text-xs tabular-nums">
        <caption className="sr-only">{t("comparison")}</caption>
        <thead>
          <tr className="text-caption text-muted-foreground">
            <th scope="col" className="pb-2 font-medium">
              {t("comparison")}
            </th>
            <th scope="col" className="pb-2 text-right font-medium">
              {t("actual")}
            </th>
            <th scope="col" className="pb-2 text-right font-medium">
              {t("planned")}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th
                scope="row"
                className="py-2 font-normal text-muted-foreground"
              >
                {t(row.key)}
              </th>
              <td className="py-2 text-right font-semibold">
                {row.actual == null ? "—" : row.format(row.actual)}
              </td>
              <td className="py-2 text-right text-muted-foreground">
                {row.planned == null ? "—" : row.format(row.planned)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  const completionTone = resolveCompletionTone(metrics);
  const dotClass =
    completionTone === "met"
      ? "bg-success"
      : completionTone === "deviated"
        ? "bg-warning"
        : "bg-muted-foreground/60";

  const actualParts = rows
    .filter((row) => row.actual != null)
    .map((row) => row.formatCompact(row.actual!));
  const plannedParts = rows
    .filter((row) => row.planned != null)
    .map((row) => row.formatCompact(row.planned!));
  const summaryTooltip = [
    actualParts.length ? `${t("actual")}: ${actualParts.join(" · ")}` : null,
    plannedParts.length ? `${t("planned")}: ${plannedParts.join(" · ")}` : null,
  ]
    .filter(Boolean)
    .join(" / ");

  const durationRow = rows.find((row) => row.key === "duration");
  const primaryValue =
    durationRow?.actual != null
      ? durationRow.formatCompact(durationRow.actual)
      : durationRow?.planned != null
        ? durationRow.formatCompact(durationRow.planned)
        : (actualParts[0] ?? plannedParts[0] ?? "—");

  return (
    <div className="min-w-0 w-full" title={summaryTooltip || undefined}>
      {/* Wide tier (>= ~180px card / 164px content): tight Actual / Planned table */}
      <table className="hidden w-full table-fixed text-left text-caption leading-5 tabular-nums @min-[164px]/calendar-card:table">
        <caption className="sr-only">{t("comparison")}</caption>
        <colgroup>
          <col className="w-8" />
          <col />
          <col />
        </colgroup>
        <thead>
          <tr className="text-caption leading-5 text-muted-foreground">
            <th scope="col" className="truncate py-0 font-medium">
              <span className="sr-only">{t("comparison")}</span>
            </th>
            <th scope="col" className="truncate py-0 text-right font-medium">
              {t("actual")}
            </th>
            <th scope="col" className="truncate py-0 text-right font-medium">
              {t("planned")}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th
                scope="row"
                className="truncate py-0 font-normal text-muted-foreground"
              >
                {t(row.key)}
              </th>
              <td className="overflow-hidden text-ellipsis whitespace-nowrap py-0 pl-1 text-right font-medium text-foreground">
                {row.actual == null
                  ? "—"
                  : row.key === "load"
                    ? Math.round(row.actual)
                    : row.format(row.actual)}
              </td>
              <td className="overflow-hidden text-ellipsis whitespace-nowrap py-0 pl-1 text-right text-muted-foreground">
                {row.planned == null
                  ? "—"
                  : row.key === "load"
                    ? Math.round(row.planned)
                    : row.format(row.planned)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Medium tier (~120–180px card / 104–163px content): single-line actuals + dot */}
      <div className="hidden min-w-0 items-center gap-1 text-caption leading-5 tabular-nums text-muted-foreground @min-[104px]/calendar-card:flex @min-[164px]/calendar-card:hidden">
        <span
          aria-hidden="true"
          className={cn("size-1.5 shrink-0 rounded-full", dotClass)}
        />
        <span className="min-w-0 truncate font-medium text-foreground/85">
          {actualParts.length > 0 ? actualParts.join(" · ") : primaryValue}
        </span>
      </div>

      {/* Narrow tier (< ~120px card / < 104px content): key duration value only */}
      <div className="flex min-w-0 items-center gap-1 text-caption leading-5 tabular-nums text-foreground/85 @min-[104px]/calendar-card:hidden">
        <span
          aria-hidden="true"
          className={cn("size-1.5 shrink-0 rounded-full", dotClass)}
        />
        <span className="min-w-0 truncate font-medium">{primaryValue}</span>
      </div>
    </div>
  );
}
