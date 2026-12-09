import { palette } from "@trainingloadai/design-tokens/colors";
import type { CalendarDayMarkerType } from "@/api/calendar-markers";
import {
  getPlanWorkoutDisplayKind,
  type PlanWorkoutDisplayKind,
} from "@/components/plan/detail/plan-detail-utils";

export const calendarActivityClassName =
  "bg-palette-indigo-500/15 text-foreground hover:bg-palette-indigo-500/20 dark:bg-palette-indigo-400/20 dark:hover:bg-palette-indigo-400/25";

export const calendarCompetitionClassName =
  "bg-palette-fuchsia-200 text-palette-fuchsia-950 hover:bg-palette-fuchsia-300 dark:bg-palette-fuchsia-500/35 dark:text-palette-fuchsia-100 dark:hover:bg-palette-fuchsia-500/45";

export const calendarCompetitionHighlightClassName =
  "bg-palette-fuchsia-300 dark:bg-palette-fuchsia-500/45";

export const calendarCompetitionIconClassName =
  "text-palette-fuchsia-600 dark:text-palette-fuchsia-300";

export const calendarMarkerColors = {
  REST: {
    surface: "bg-palette-teal-200 text-palette-teal-950 dark:bg-palette-teal-500/40 dark:text-palette-teal-100",
    icon: "text-palette-teal-600 dark:text-palette-teal-300",
  },
  SICK: {
    surface: "bg-palette-rose-200 text-palette-rose-950 dark:bg-palette-rose-500/40 dark:text-palette-rose-100",
    icon: "text-palette-rose-600 dark:text-palette-rose-300",
  },
  INJURED: {
    surface: "bg-palette-orange-200 text-palette-orange-950 dark:bg-palette-orange-500/40 dark:text-palette-orange-100",
    icon: "text-palette-orange-600 dark:text-palette-orange-300",
  },
  VACATION: {
    surface: "bg-palette-cyan-200 text-palette-cyan-950 dark:bg-palette-cyan-500/40 dark:text-palette-cyan-100",
    icon: "text-palette-cyan-600 dark:text-palette-cyan-300",
  },
  AVAILABILITY: {
    surface: "bg-palette-slate-200 text-palette-slate-950 dark:bg-palette-slate-500/40 dark:text-palette-slate-100",
    icon: "text-palette-slate-600 dark:text-palette-slate-300",
  },
  NOTE: {
    surface: "bg-palette-violet-200 text-palette-violet-950 dark:bg-palette-violet-500/40 dark:text-palette-violet-100",
    icon: "text-palette-violet-600 dark:text-palette-violet-300",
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
