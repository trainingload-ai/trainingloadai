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

/**
 * Calendar workout card preview with 3-tier `@container/calendar-card` adaptation
 * (content-box thresholds 104px / 164px ≈ 120px / 180px outer card width):
 * - Wide (>= ~180px card): full header, optional notes/mini-chart per density, and tight Actual/Planned table.
 * - Medium (~120–180px card): header + single-line truncated metrics ("50m · 8.8km · 负荷 86"), planned details in tooltip.
 * - Narrow (< ~120px card): sport icon + truncated title + single key metric (duration); hides notes/chart to prevent overflow.
 */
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
        "-mx-2 -mt-2 mb-1 flex items-center gap-1 rounded-t-[inherit] px-2 py-1 text-caption font-medium",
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
    <div className="@container/calendar-card flex w-full min-w-0 flex-col gap-1 @min-[104px]/calendar-card:gap-2">
      {pendingBanner}
      {caption ? (
        <span className={cn("truncate text-caption", captionTone === "destructive" ? "font-medium text-destructive" : "text-muted-foreground")}>
          {caption}
        </span>
      ) : null}

      {/* Header: Sport icon (swaps to drag handle on hover when draggable) + Title + Comment badge */}
      <div className="flex min-w-0 items-center gap-1 @min-[104px]/calendar-card:gap-2">
        <span
          className={cn(
            "relative inline-flex size-4 shrink-0 items-center justify-center rounded @min-[104px]/calendar-card:size-5",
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
            "min-w-0 flex-1 truncate text-caption font-medium leading-snug text-foreground",
            density !== "compact" &&
              "@min-[164px]/calendar-card:whitespace-normal @min-[164px]/calendar-card:break-words",
            isRemoved && "line-through opacity-70",
          )}
          title={title}
        >
          {title}
        </span>
        {commentCount > 0 ? (
          <span className="hidden shrink-0 items-center gap-1 text-caption text-muted-foreground @min-[104px]/calendar-card:inline-flex">
            <MessageSquare className="size-2.5" />
            {commentCount}
          </span>
        ) : null}
      </div>

      {description && density === "expanded" ? (
        <p className="hidden line-clamp-5 whitespace-pre-line break-words text-caption leading-relaxed text-foreground/80 @min-[164px]/calendar-card:block">
          {description}
        </p>
      ) : null}

      {/* Endurance structured intensity bar chart */}
      {hasEnduranceChart && density !== "compact" ? (
        <div className="hidden overflow-hidden rounded bg-surface px-2 pt-2 pb-1 @min-[104px]/calendar-card:block">
          <WorkoutMiniChart workout={workout} className="h-8 w-full" />
        </div>
      ) : null}

      {/* Strength exercises preview */}
      {isStrength && strengthExercises.length > 0 && density === "expanded" ? (
        <div className="hidden space-y-1 rounded bg-surface px-2 py-1 text-caption text-muted-foreground @min-[164px]/calendar-card:block">
          {strengthExercises.slice(0, 3).map((ex, idx) => (
            <div key={idx} className="truncate text-foreground/80">
              · {ex.name}
            </div>
          ))}
          {strengthExercises.length > 3 ? (
            <div className="pt-1 font-medium text-foreground/80">
              {tStrength("moreExercises", {
                count: strengthExercises.length - 3,
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Adaptive metrics: Actual/Planned comparison or planned-only summary */}
      {primaryWorkoutActivity(workout) ? (
        <CalendarWorkoutComparison
          workout={workout}
          activity={activity}
          compact
        />
      ) : durationLabel || distanceLabel || loadLabel ? (
        <div
          className="min-w-0 truncate text-caption leading-5 tabular-nums text-muted-foreground"
          title={[durationLabel, distanceLabel, loadLabel]
            .filter(Boolean)
            .join(" · ")}
        >
          {durationLabel ? (
            <span className="font-medium text-foreground/85">
              {durationLabel}
            </span>
          ) : null}
          {distanceLabel ? (
            <>
              {durationLabel ? (
                <span
                  aria-hidden="true"
                  className="hidden @min-[104px]/calendar-card:inline"
                >
                  {" · "}
                </span>
              ) : null}
              <span className="hidden @min-[104px]/calendar-card:inline">
                {distanceLabel}
              </span>
            </>
          ) : null}
          {loadLabel ? (
            <>
              {durationLabel || distanceLabel ? (
                <span
                  aria-hidden="true"
                  className="hidden @min-[104px]/calendar-card:inline"
                >
                  {" · "}
                </span>
              ) : null}
              <span className="hidden @min-[104px]/calendar-card:inline">
                {loadLabel}
              </span>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
