"use client";

import { useTranslations } from "next-intl";
import type { Activity } from "@/api/activities";
import type { PlanWorkout } from "@/api/plans";
import { formatWorkoutDuration } from "@/lib/workout-display-utils";
import { workoutSessionMetrics } from "./calendar-workout-session";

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
    },
    {
      key: "distance",
      ...metrics.distance,
      format: (value: number) => `${(value / 1000).toFixed(1)} km`,
    },
    {
      key: "load",
      ...metrics.load,
      format: (value: number) => `${Math.round(value)} TSS`,
    },
  ].filter(
    (row) =>
      row.key !== "distance" ||
      (row.actual != null && row.actual > 0) ||
      (row.planned != null && row.planned > 0),
  );
  return (
    <table
      className={
        compact
          ? "w-full table-fixed text-left text-[10px] leading-relaxed tabular-nums"
          : "w-full text-left text-xs tabular-nums"
      }
    >
      <caption className="sr-only">{t("comparison")}</caption>
      <thead>
        <tr
          className={
            compact
              ? "text-[10px] text-muted-foreground"
              : "text-[11px] text-muted-foreground"
          }
        >
          <th
            scope="col"
            className={compact ? "w-7 pb-0.5 font-medium" : "pb-2 font-medium"}
          >
            {compact ? (
              <span className="sr-only">{t("comparison")}</span>
            ) : (
              t("comparison")
            )}
          </th>
          <th
            scope="col"
            className={
              compact
                ? "pb-0.5 text-right font-medium"
                : "pb-2 text-right font-medium"
            }
          >
            {t("actual")}
          </th>
          <th
            scope="col"
            className={
              compact
                ? "pb-0.5 text-right font-medium"
                : "pb-2 text-right font-medium"
            }
          >
            {t("planned")}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key}>
            <th
              scope="row"
              className={
                compact
                  ? "py-0.5 font-normal text-muted-foreground"
                  : "py-1.5 font-normal text-muted-foreground"
              }
            >
              {t(row.key)}
            </th>
            <td
              className={
                compact
                  ? "whitespace-nowrap py-0.5 text-right font-medium"
                  : "py-1.5 text-right font-semibold"
              }
            >
              {row.actual == null
                ? "—"
                : compact && row.key === "load"
                  ? Math.round(row.actual)
                  : row.format(row.actual)}
            </td>
            <td
              className={
                compact
                  ? "whitespace-nowrap py-0.5 text-right text-muted-foreground"
                  : "py-1.5 text-right text-muted-foreground"
              }
            >
              {row.planned == null
                ? "—"
                : compact && row.key === "load"
                  ? Math.round(row.planned)
                  : row.format(row.planned)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
