"use client";

import {
  Activity01Icon,
  AiSparklesIcon,
  ArrowUpRight01Icon,
  Bicycle01Icon,
  DragDropVerticalIcon,
  Dumbbell01Icon,
  FlashIcon,
  Link01Icon,
  Message01Icon,
  RunningShoesIcon,
  SwimmingIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import type { Activity } from "@/api/activities";
import { primaryWorkoutActivity } from "./calendar-workout-session";
import { CalendarWorkoutComparison } from "./CalendarWorkoutComparison";
import type { PlanWorkout } from "@/api/plans";
import { isReadOnlyWorkoutOrigin } from "./calendar-move-model";
import { resolveExternalWorkoutOriginVisual } from "./external-workout-origin";
import { ThirdPartyProviderLogo } from "@/components/icons/third-party-provider-logo";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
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
import { formatLoadWithUnit } from "@/lib/metric-display";
import { cn } from "@/lib/utils";

export { calendarWorkoutStatusClassName } from "./calendar-colors";

function getSportVisualMeta(workout: PlanWorkout, zh: boolean) {
  const isStrength =
    workout.structure?.kind === "STRENGTH" ||
    workout.sportDefinitionCode === "STRENGTH_TRAINING";
  if (isStrength) {
    return {
      label: zh ? "力量" : "Strength",
      icon: Dumbbell01Icon,
    };
  }
  switch (workout.sportType) {
    case "RUN":
      return {
        label: zh ? "跑步" : "Run",
        icon: RunningShoesIcon,
      };
    case "CYCLING":
      return {
        label: zh ? "骑行" : "Bike",
        icon: Bicycle01Icon,
      };
    case "SWIM":
      return {
        label: zh ? "游泳" : "Swim",
        icon: SwimmingIcon,
      };
    default:
      return {
        label: zh ? "训练" : "Workout",
        icon: Activity01Icon,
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
 * Calendar workout card preview driven by user-selected `density`:
 * - expanded: title, description/strength exercises, mini-chart, and metrics.
 * - medium: title, mini-chart, and metrics.
 * - compact: truncated title and compact single-line metrics.
 *
 * `@container/calendar-card` `@max-*` rules only act as a narrow-card safety net
 * to prevent overlap when a column shrinks below comfortable reading width.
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
  const tCalendar = useTranslations("CalendarExperience");
  const tStrength = useTranslations("WorkoutEditor.strength.preview");
  const zh = locale.startsWith("zh");
  const isReadOnlyOrigin = isReadOnlyWorkoutOrigin(workout);
  const externalOriginVisual = resolveExternalWorkoutOriginVisual(workout);
  const effectiveDraggable = draggable && !isReadOnlyOrigin;
  const sport = getSportVisualMeta(workout, zh);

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
      ? formatLoadWithUnit(workout.estimatedLoad, locale)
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
      <HugeIcon icon={FlashIcon} className="size-2.5 shrink-0" />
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
    <div
      className={cn(
        "@container/calendar-card flex w-full min-w-0 flex-col",
        density === "compact"
          ? "gap-1"
          : "gap-2 @max-[84px]/calendar-card:gap-1",
      )}
    >
      {pendingBanner}
      {caption ? (
        <span className={cn("truncate text-caption", captionTone === "destructive" ? "font-medium text-destructive" : "text-muted-foreground")}>
          {caption}
        </span>
      ) : null}

      {/* Header: Sport icon (swaps to drag handle on hover when draggable) + Title + Comment/External origin badge */}
      <div
        className={cn(
          "flex min-w-0 gap-1 @min-[180px]/calendar-card:gap-2",
          density === "compact" ? "items-center" : "items-start",
        )}
      >
        <span
          className={cn(
            "relative inline-flex size-5 shrink-0 items-center justify-center rounded @max-[84px]/calendar-card:size-4",
            "bg-foreground/5",
            effectiveDraggable && "cursor-grab active:cursor-grabbing",
          )}
          aria-hidden="true"
        >
          <HugeIcon
            icon={sport.icon}
            className={cn(
              "size-3 transition-opacity",
              effectiveDraggable && "group-hover/workout:opacity-0",
            )}
          />
          {effectiveDraggable ? (
            <HugeIcon icon={DragDropVerticalIcon} className="absolute size-3.5 text-foreground/80 opacity-0 transition-opacity group-hover/workout:opacity-100" />
          ) : null}
        </span>
        <span
          data-calendar-workout-title
          className={cn(
            "min-w-0 flex-1 text-caption font-medium leading-snug text-foreground",
            density === "compact"
              ? "truncate"
              : "line-clamp-2 break-words @max-[84px]/calendar-card:truncate",
            isRemoved && "line-through opacity-70",
          )}
          title={title}
        >
          {title}
        </span>
        {commentCount > 0 ? (
          <span className="inline-flex shrink-0 items-center gap-1 text-caption text-muted-foreground @max-[84px]/calendar-card:hidden">
            <HugeIcon icon={Message01Icon} className="size-2.5" />
            {commentCount}
          </span>
        ) : null}
        {externalOriginVisual ? (() => {
          const providerLabel = externalOriginVisual.isExternalAi
            ? tCalendar("workoutOrigin.externalAi")
            : (externalOriginVisual.displayName ??
              tCalendar("workoutOrigin.thirdParty"));
          const tooltipText = externalOriginVisual.isExternalAi
            ? tCalendar("workoutOrigin.externalAiTooltip")
            : externalOriginVisual.displayName
              ? tCalendar("workoutOrigin.thirdPartyTooltipFromProvider", {
                  provider: externalOriginVisual.displayName,
                })
              : tCalendar("workoutOrigin.thirdPartyTooltip");
          return (
            <TooltipProvider delayDuration={150}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span
                    data-workout-origin={workout.origin}
                    data-workout-source-provider={workout.sourceProvider ?? undefined}
                    aria-label={tooltipText}
                    className="inline-flex h-5 shrink-0 items-center gap-0 rounded-full bg-foreground/[0.06] px-1 text-caption font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.10] dark:bg-foreground/[0.10] dark:hover:bg-foreground/[0.16] @min-[220px]/calendar-card:gap-1 @min-[220px]/calendar-card:px-2"
                  >
                    {externalOriginVisual.logoProvider ? (
                      <ThirdPartyProviderLogo
                        provider={externalOriginVisual.logoProvider}
                        size="xs"
                        className="size-3 rounded-xs"
                      />
                    ) : externalOriginVisual.monogram ? (
                      <span
                        aria-hidden="true"
                        className="inline-flex size-3 items-center justify-center rounded-xs bg-foreground/10 text-caption font-semibold leading-none text-foreground"
                      >
                        {externalOriginVisual.monogram.slice(0, 1)}
                      </span>
                    ) : externalOriginVisual.isExternalAi ? (
                      <HugeIcon
                        icon={AiSparklesIcon}
                        aria-hidden="true"
                        className="size-3 shrink-0 text-muted-foreground"
                      />
                    ) : (
                      <HugeIcon
                        icon={Link01Icon}
                        aria-hidden="true"
                        className="size-3 shrink-0 text-muted-foreground"
                      />
                    )}
                    <span className="sr-only @min-[220px]/calendar-card:not-sr-only @min-[220px]/calendar-card:max-w-[100px] @min-[220px]/calendar-card:truncate">
                      {providerLabel}
                    </span>
                    <HugeIcon
                      icon={ArrowUpRight01Icon}
                      aria-hidden="true"
                      className="size-2.5 shrink-0 text-muted-foreground"
                    />
                  </span>
                </TooltipTrigger>
                <TooltipContent
                  side="top"
                  align="end"
                  sideOffset={6}
                  showArrow={false}
                  className="rounded-control bg-popover px-3 py-1 text-caption font-medium text-popover-foreground shadow-popover"
                >
                  {tooltipText}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          );
        })() : null}
      </div>

      {description && density === "expanded" ? (
        <p className="line-clamp-5 whitespace-pre-line break-words text-caption leading-relaxed text-foreground/80 @max-[84px]/calendar-card:hidden">
          {description}
        </p>
      ) : null}

      {/* Endurance structured intensity bar chart */}
      {hasEnduranceChart && density !== "compact" ? (
        <div className="overflow-hidden rounded bg-surface px-2 pt-2 pb-1 @max-[72px]/calendar-card:hidden">
          <WorkoutMiniChart workout={workout} className="h-8 w-full" />
        </div>
      ) : null}

      {/* Strength exercises preview */}
      {isStrength && strengthExercises.length > 0 && density === "expanded" ? (
        <div className="space-y-1 rounded bg-surface px-2 py-1 text-caption text-muted-foreground @max-[84px]/calendar-card:hidden">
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

      {/* Metrics: Actual/Planned comparison or planned-only summary */}
      {primaryWorkoutActivity(workout) ? (
        <CalendarWorkoutComparison
          workout={workout}
          activity={activity}
          compact
          density={density}
        />
      ) : durationLabel || distanceLabel || loadLabel ? (
        <div
          className={cn(
            "min-w-0 text-caption leading-5 tabular-nums text-muted-foreground",
            density === "compact"
              ? "flex items-center gap-x-2 overflow-hidden"
              : "flex flex-wrap items-center gap-x-2 gap-y-1 @max-[84px]/calendar-card:block @max-[84px]/calendar-card:truncate",
          )}
          title={[durationLabel, distanceLabel, loadLabel]
            .filter(Boolean)
            .join(" · ")}
        >
          {durationLabel ? (
            <span className="shrink-0 font-medium text-foreground/85">
              {durationLabel}
            </span>
          ) : null}
          {distanceLabel ? (
            <span className="shrink-0 @max-[84px]/calendar-card:hidden">
              {distanceLabel}
            </span>
          ) : null}
          {loadLabel ? (
            <span className="min-w-0 truncate @max-[112px]/calendar-card:hidden">
              {loadLabel}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
