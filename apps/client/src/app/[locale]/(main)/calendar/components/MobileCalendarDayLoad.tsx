"use client";

import { memo } from "react";
import { useTranslations } from "next-intl";
import type { PlanWorkout } from "@/api/plans";

function finiteLoad(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, value)
    : 0;
}

export function getPlannedWorkoutLoad(workouts: readonly PlanWorkout[]) {
  return workouts.reduce(
    (total, workout) => total + finiteLoad(workout.estimatedLoad),
    0,
  );
}

function LoadValue({
  label,
  value,
  unit,
}: {
  label: string;
  value: number;
  unit: string;
}) {
  return (
    <span className="flex items-baseline justify-end gap-1 whitespace-nowrap">
      <span className="text-caption font-medium text-muted-foreground">
        {label}
      </span>
      <span className="text-sm font-semibold tabular-nums text-load">
        {Math.round(value)}
      </span>
      <span className="text-caption font-medium text-muted-foreground">
        {unit}
      </span>
    </span>
  );
}

export const MobileCalendarDayLoad = memo(function MobileCalendarDayLoad({
  actualLoad,
  plannedLoad,
}: {
  actualLoad: number;
  plannedLoad: number;
}) {
  const t = useTranslations("MobileCalendarTimeline");
  const actual = finiteLoad(actualLoad);
  const planned = finiteLoad(plannedLoad);
  const unit = t("load");

  if (actual <= 0 && planned <= 0) {
    return (
      <span className="self-center text-xs tabular-nums text-zinc-400 dark:text-zinc-500">
        -
      </span>
    );
  }

  return (
    <span className="flex shrink-0 self-center flex-col items-end gap-1">
      {actual > 0 ? (
        <LoadValue label={t("actualLoad")} value={actual} unit={unit} />
      ) : null}
      {planned > 0 ? (
        <LoadValue label={t("plannedLoad")} value={planned} unit={unit} />
      ) : null}
    </span>
  );
});
