"use client";

import { useLocale, useTranslations } from "next-intl";
import { formatLoadWithUnit } from "@/lib/metric-display";
import type { Activity } from "@/api/activities";
import type { PlanWorkout } from "@/api/plans";
import type { CalendarCardDensity } from "@/components/coach-panel/coach-workspace-bridge";
import { cn } from "@/lib/utils";
import { formatWorkoutDuration } from "@/lib/workout-display-utils";
import { workoutSessionMetrics } from "./calendar-workout-session";

/**
 * Actual-vs-planned display for calendar cards.
 * Respects user-selected `density` first:
 * - expanded / medium: shows the tight 3-column Actual/Planned table; only
 *   collapses to single-line summary (< 112px) or duration-only (< 80px) as a
 *   container-query safety net to prevent overlap in ultra-narrow columns.
 * - compact: always shows the single-line actual summary (falling back to
 *   duration-only < 80px), keeping full comparison in the hover tooltip.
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
  density = "expanded",
}: {
  workout: PlanWorkout;
  activity?: Activity;
  compact?: boolean;
  density?: CalendarCardDensity;
}) {
  const locale = useLocale();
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
      format: (value: number) => formatLoadWithUnit(value, locale),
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

  if (density === "compact") {
    return (
      <div className="min-w-0 w-full" title={summaryTooltip || undefined}>
        <div className="flex min-w-0 items-center gap-1 text-caption leading-5 tabular-nums text-muted-foreground @max-[80px]/calendar-card:hidden">
          <span
            aria-hidden="true"
            className={cn("size-1.5 shrink-0 rounded-full", dotClass)}
          />
          <span className="min-w-0 truncate font-medium text-foreground/85">
            {actualParts.length > 0 ? actualParts.join(" · ") : primaryValue}
          </span>
        </div>
        <div className="hidden min-w-0 items-center gap-1 text-caption leading-5 tabular-nums text-foreground/85 @max-[80px]/calendar-card:flex">
          <span
            aria-hidden="true"
            className={cn("size-1.5 shrink-0 rounded-full", dotClass)}
          />
          <span className="min-w-0 truncate font-medium">{primaryValue}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-w-0 w-full" title={summaryTooltip || undefined}>
      {/* Full Actual / Planned comparison table; collapses only if card shrinks below 112px */}
      <table className="w-full table-fixed text-left text-caption leading-5 tabular-nums @max-[112px]/calendar-card:hidden">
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

      {/* Narrow fallback (< 112px): single-line actuals + dot */}
      <div className="hidden min-w-0 items-center gap-1 text-caption leading-5 tabular-nums text-muted-foreground @max-[112px]/calendar-card:flex @max-[80px]/calendar-card:hidden">
        <span
          aria-hidden="true"
          className={cn("size-1.5 shrink-0 rounded-full", dotClass)}
        />
        <span className="min-w-0 truncate font-medium text-foreground/85">
          {actualParts.length > 0 ? actualParts.join(" · ") : primaryValue}
        </span>
      </div>

      {/* Ultra-narrow fallback (< 80px): key duration value only */}
      <div className="hidden min-w-0 items-center gap-1 text-caption leading-5 tabular-nums text-foreground/85 @max-[80px]/calendar-card:flex">
        <span
          aria-hidden="true"
          className={cn("size-1.5 shrink-0 rounded-full", dotClass)}
        />
        <span className="min-w-0 truncate font-medium">{primaryValue}</span>
      </div>
    </div>
  );
}
