"use client";

import {
  Activity as ActivityIcon,
  Bike,
  Dumbbell,
  Footprints,
  GripVertical,
  MessageSquare,
  Waves,
  Zap,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { Activity } from "@/api/activities";
import { primaryWorkoutActivity } from "./calendar-workout-session";
import { CalendarWorkoutComparison } from "./CalendarWorkoutComparison";
import type { PlanWorkout } from "@/api/plans";
import { buildWorkoutListNotes } from "@/components/plan/detail/plan-detail-utils";
import { WorkoutMiniChart } from "@/components/plan/mobile-plan-workout-row";
import {
  formatWorkoutDuration,
  getWorkoutPlannedDistanceMeters,
} from "@/lib/workout-display-utils";
import type {
  CalendarCardDensity,
  PendingCalendarChangeAction,
} from "@/components/coach-panel/coach-workspace-bridge";
import { cn } from "@/lib/utils";

export { calendarWorkoutStatusClassName } from "./calendar-colors";

function getSportVisualMeta(workout: PlanWorkout, zh: boolean) {
  const isStrength =
    workout.structure?.kind === "STRENGTH" ||
    workout.sportDefinitionCode === "STRENGTH_TRAINING";
  if (isStrength) {
    return {
      label: zh ? "力量" : "Strength",
      Icon: Dumbbell,
    };
  }
  switch (workout.sportType) {
    case "RUN":
      return {
        label: zh ? "跑步" : "Run",
        Icon: Footprints,
      };
    case "CYCLING":
      return {
        label: zh ? "骑行" : "Bike",
        Icon: Bike,
      };
    case "SWIM":
      return {
        label: zh ? "游泳" : "Swim",
        Icon: Waves,
      };
    default:
      return {
        label: zh ? "训练" : "Workout",
        Icon: ActivityIcon,
      };
  }
}

function formatDistanceLabel(meters: number | null | undefined): string | null {
  if (typeof meters !== "number" || !Number.isFinite(meters) || meters <= 0) {
    return null;
  }
  const km = meters / 1000;
  return km >= 10 ? `${km.toFixed(1)}km` : `${km.toFixed(2)}km`;
}

export function CalendarWorkoutPreview({
  workout,
  activity,
  title,
  caption,
  captionTone,
  density = "expanded",
  pendingAction,
  commentCount = 0,
  draggable = false,
}: {
  workout: PlanWorkout;
  activity?: Activity;
  title: string;
  caption?: string;
  captionTone?: "destructive";
  density?: CalendarCardDensity;
  pendingAction?: PendingCalendarChangeAction;
  commentCount?: number;
  draggable?: boolean;
}) {
  const locale = useLocale();
  const tStrength = useTranslations("WorkoutEditor.strength.preview");
  const zh = locale.startsWith("zh");
  const sport = getSportVisualMeta(workout, zh);
  const SportIcon = sport.Icon;

  const durationSeconds =
    workout.summary?.durationSeconds ??
    (workout as unknown as { plannedDurationSeconds?: number | null })
      .plannedDurationSeconds ??
    null;
  const durationLabel = durationSeconds
    ? formatWorkoutDuration(durationSeconds)
    : null;
  const distanceLabel = formatDistanceLabel(
    getWorkoutPlannedDistanceMeters(workout),
  );
  const description = buildWorkoutListNotes(workout);
  const loadLabel =
    typeof workout.estimatedLoad === "number" &&
    Number.isFinite(workout.estimatedLoad) &&
    workout.estimatedLoad > 0
      ? `${Math.round(workout.estimatedLoad)} TSS`
      : null;

  const isStrength =
    workout.structure?.kind === "STRENGTH" ||
    workout.sportDefinitionCode === "STRENGTH_TRAINING";
  const strengthExercises =
    workout.structure?.kind === "STRENGTH"
      ? (workout.structure.exercises ?? [])
      : [];
  const hasEnduranceChart =
    workout.structure?.kind === "ENDURANCE" &&
    workout.structure.blocks.length > 0;
  const isRemoved = pendingAction === "remove";

  const pendingBanner = pendingAction ? (
    <div
      className={cn(
        "-mx-1.5 -mt-1.5 mb-1 flex items-center gap-1 rounded-t-[inherit] px-2 py-0.5 text-[10px] font-medium",
        pendingAction === "remove"
          ? "bg-palette-rose-500/90 text-white"
          : pendingAction === "add"
            ? "bg-palette-emerald-500/90 text-white"
            : "bg-palette-amber-500/90 text-palette-amber-950",
      )}
    >
      <Zap className="size-2.5 shrink-0" />
      <span>
        {pendingAction === "remove"
          ? zh
            ? "移除"
            : "Remove"
          : pendingAction === "add"
            ? zh
              ? "新增"
              : "Add"
            : zh
              ? "修改"
              : "Edit"}
      </span>
    </div>
  ) : null;

  return (
    <div className="flex w-full min-w-0 flex-col gap-1.5">
      {pendingBanner}
      {caption ? (
        <span className={cn("truncate text-[10px]", captionTone === "destructive" ? "font-semibold text-palette-rose-700 dark:text-palette-rose-400" : "text-muted-foreground")}>
          {caption}
        </span>
      ) : null}

      {/* Header: Sport icon (swaps to drag handle on hover when draggable) + Title + Comment badge */}
      <div className="flex items-center gap-1.5 min-w-0">
        <span
          className={cn(
            "relative inline-flex size-5 shrink-0 items-center justify-center rounded",
            "bg-foreground/5",
            draggable && "cursor-grab active:cursor-grabbing",
          )}
          aria-hidden="true"
        >
          <SportIcon
            className={cn(
              "size-3 transition-opacity",
              draggable && "group-hover/workout:opacity-0",
            )}
          />
          {draggable ? (
            <GripVertical className="absolute size-3.5 text-foreground/80 opacity-0 transition-opacity group-hover/workout:opacity-100" />
          ) : null}
        </span>
        <span
          data-calendar-workout-title
          className={cn(
            "min-w-0 flex-1 text-[11px] font-semibold leading-snug text-foreground",
            density === "compact" ? "truncate" : "break-words",
            isRemoved && "line-through opacity-70",
          )}
          title={title}
        >
          {title}
        </span>
        {commentCount > 0 ? (
          <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] text-muted-foreground">
            <MessageSquare className="size-2.5" />
            {commentCount}
          </span>
        ) : null}
      </div>

      {description && density === "expanded" ? (
        <p className="line-clamp-5 whitespace-pre-line break-words text-[10px] leading-relaxed text-foreground/80">
          {description}
        </p>
      ) : null}

      {/* Endurance structured intensity bar chart */}
      {hasEnduranceChart && density !== "compact" ? (
        <div className="overflow-hidden rounded bg-foreground/[0.04] px-1.5 pt-1.5 pb-0.5 dark:bg-black/25">
          <WorkoutMiniChart workout={workout} className="h-8 w-full" />
        </div>
      ) : null}

      {/* Strength exercises preview */}
      {isStrength && strengthExercises.length > 0 && density === "expanded" ? (
        <div className="space-y-0.5 rounded bg-foreground/[0.03] px-1.5 py-1 text-[10px] text-muted-foreground dark:bg-black/20">
          {strengthExercises.slice(0, 3).map((ex, idx) => (
            <div key={idx} className="truncate text-foreground/80">
              · {ex.name}
            </div>
          ))}
          {strengthExercises.length > 3 ? (
            <div className="pt-0.5 font-medium text-foreground/80">
              {tStrength("moreExercises", {
                count: strengthExercises.length - 3,
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Compact single-row metrics */}
      {primaryWorkoutActivity(workout) ? (
        <CalendarWorkoutComparison
          workout={workout}
          activity={activity}
          compact
        />
      ) : durationLabel || distanceLabel || loadLabel ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] tabular-nums text-muted-foreground">
          {durationLabel ? (
            <span className="font-medium text-foreground/85">
              {durationLabel}
            </span>
          ) : null}
          {distanceLabel ? <span>{distanceLabel}</span> : null}
          {loadLabel ? <span>{loadLabel}</span> : null}
        </div>
      ) : null}
    </div>
  );
}
