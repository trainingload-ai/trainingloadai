import { palette } from "@trainingloadai/design-tokens/colors";
import type { CalendarDayMarkerType } from "@/api/calendar-markers";
import {
  getPlanWorkoutDisplayKind,
  type PlanWorkoutDisplayKind,
} from "@/components/plan/detail/plan-detail-utils";

export const calendarActivityClassName =
  "bg-palette-indigo-500/15 text-foreground hover:bg-palette-indigo-500/20 dark:bg-palette-indigo-400/20 dark:hover:bg-palette-indigo-400/25";

export const calendarCompetitionClassName =
  "bg-palette-fuchsia-500/12 text-palette-fuchsia-700 hover:bg-palette-fuchsia-500/18 dark:bg-palette-fuchsia-400/18 dark:text-palette-fuchsia-200 dark:hover:bg-palette-fuchsia-400/25";

export const calendarCompetitionHighlightClassName =
  "bg-palette-fuchsia-500/20 dark:bg-palette-fuchsia-400/28";

export const calendarCompetitionIconClassName =
  "text-palette-fuchsia-600 dark:text-palette-fuchsia-300";

export const calendarMarkerColors = {
  REST: {
    surface: "bg-success-soft text-success hover:bg-success-soft/80",
    icon: "text-success",
  },
  SICK: {
    surface: "bg-destructive-soft text-destructive hover:bg-destructive-soft/80",
    icon: "text-destructive",
  },
  INJURED: {
    surface: "bg-warning-soft text-warning hover:bg-warning-soft/80",
    icon: "text-warning",
  },
  VACATION: {
    surface: "bg-info-soft text-info hover:bg-info-soft/80",
    icon: "text-info",
  },
  AVAILABILITY: {
    surface: "bg-muted text-foreground hover:bg-muted/80",
    icon: "text-muted-foreground",
  },
  NOTE: {
    surface: "bg-load-soft text-load hover:bg-load-soft/80",
    icon: "text-load",
  },
} satisfies Record<CalendarDayMarkerType, { surface: string; icon: string }>;

export function calendarWorkoutStatusClassName(kind: PlanWorkoutDisplayKind) {
  switch (kind) {
    case "done":
      return "bg-palette-emerald-500/15 text-foreground hover:bg-palette-emerald-500/20 dark:bg-palette-emerald-400/20 dark:hover:bg-palette-emerald-400/25";
    case "incomplete":
      return "bg-palette-amber-500/15 text-foreground hover:bg-palette-amber-500/20 dark:bg-palette-amber-400/20 dark:hover:bg-palette-amber-400/25";
    case "inProgress":
      return "bg-palette-sky-500/15 text-foreground hover:bg-palette-sky-500/20 dark:bg-palette-sky-400/20 dark:hover:bg-palette-sky-400/25";
    case "moved":
    case "skipped":
      return "bg-muted/35 text-muted-foreground opacity-55";
    default:
      return "bg-neutral-100/90 text-foreground hover:bg-neutral-200/70 dark:bg-white/[0.055] dark:hover:bg-white/[0.085]";
  }
}

export function calendarExternalWorkoutStatusClassName(
  kind: PlanWorkoutDisplayKind,
) {
  switch (kind) {
    case "done":
      return "calendar-workout-external-surface bg-palette-emerald-500/10 text-foreground hover:bg-palette-emerald-500/15 dark:bg-palette-emerald-400/14 dark:hover:bg-palette-emerald-400/20";
    case "incomplete":
      return "calendar-workout-external-surface bg-palette-amber-500/10 text-foreground hover:bg-palette-amber-500/15 dark:bg-palette-amber-400/14 dark:hover:bg-palette-amber-400/20";
    case "inProgress":
      return "calendar-workout-external-surface bg-palette-sky-500/10 text-foreground hover:bg-palette-sky-500/15 dark:bg-palette-sky-400/14 dark:hover:bg-palette-sky-400/20";
    case "moved":
    case "skipped":
      return "calendar-workout-external-surface bg-muted/30 text-muted-foreground opacity-55";
    default:
      return "calendar-workout-external-surface bg-neutral-100/70 text-foreground hover:bg-neutral-200/60 dark:bg-white/[0.04] dark:hover:bg-white/[0.07]";
  }
}

export const calendarIndicatorColors = {
  activity: palette["indigo-500"],
  competition: palette["fuchsia-500"],
} as const;

export function calendarWorkoutIndicatorColor(
  kind: PlanWorkoutDisplayKind,
) {
  switch (kind) {
    case "done": return palette["emerald-500"];
    case "incomplete": return palette["amber-500"];
    case "inProgress": return palette["sky-500"];
    default: return palette["slate-400"];
  }
}

export function calendarWorkoutClassName(
  workout: Parameters<typeof getPlanWorkoutDisplayKind>[0],
) {
  return calendarWorkoutStatusClassName(getPlanWorkoutDisplayKind(workout));
}
