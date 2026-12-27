import * as React from "react";
import {
  Activity01Icon,
  Bicycle01Icon,
  HelpCircleIcon,
  KettlebellIcon,
  MountainIcon,
  Orbit01Icon,
  RunningShoesIcon,
  ShipWheelIcon,
  StretchHorizontalIcon,
  SwimmingIcon,
  WorkoutStretchingIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon, type HugeIconData } from "@/components/ui/huge-icon";
import {
  getActivitySportVisual,
  type ActivitySportVisual,
} from "@shared/activity-visual";

/**
 * Canonical icon for Strength Training across feed cards, calendar cells,
 * activity detail headers, and quick-log entry cards.
 */
export const STRENGTH_SPORT_ICON: HugeIconData = KettlebellIcon;

export const SPORT_VISUAL_ICONS: Record<ActivitySportVisual, HugeIconData> = {
  run: RunningShoesIcon,
  walking: RunningShoesIcon,
  cycling: Bicycle01Icon,
  swim: SwimmingIcon,
  hiking: MountainIcon,
  strength: STRENGTH_SPORT_ICON,
  stretching: StretchHorizontalIcon,
  hiit: Activity01Icon,
  other: Activity01Icon,
  yoga: WorkoutStretchingIcon,
  rowing: ShipWheelIcon,
  elliptical: Orbit01Icon,
  unknown: HelpCircleIcon,
};

export function getSportVisualIcon(visual: ActivitySportVisual): HugeIconData {
  return SPORT_VISUAL_ICONS[visual] ?? HelpCircleIcon;
}

export function getActivitySportIcon(
  sportType: string | null | undefined,
  subSportType?: string | null,
): HugeIconData {
  return getSportVisualIcon(getActivitySportVisual(sportType, subSportType));
}

export function getActivitySportTintClassName(
  sportType: string | null | undefined,
  subSportType?: string | null,
): string {
  const visual = getActivitySportVisual(sportType, subSportType);
  if (visual === "cycling") {
    return "text-slate-500/80 dark:text-slate-300";
  }
  if (visual === "swim" || visual === "rowing") {
    return "text-cyan-700/55 dark:text-cyan-200/70";
  }
  if (visual === "strength" || visual === "hiit") {
    return "text-warning/80";
  }
  if (visual === "stretching" || visual === "yoga") {
    return "text-violet-700/50 dark:text-violet-200/70";
  }
  if (visual === "unknown") {
    return "text-zinc-400 dark:text-zinc-400";
  }
  return "text-success/70";
}

type ActivitySportIconProps =
  | {
      visual: ActivitySportVisual;
      sportType?: never;
      subSportType?: never;
      className?: string;
    }
  | {
      visual?: never;
      sportType: string | null | undefined;
      subSportType?: string | null;
      className?: string;
    };

export function ActivitySportIcon({
  visual,
  sportType,
  subSportType,
  className = "h-5 w-5",
}: ActivitySportIconProps) {
  const resolvedVisual =
    visual ?? getActivitySportVisual(sportType, subSportType);
  const icon = getSportVisualIcon(resolvedVisual);
  return (
    <HugeIcon
      icon={icon}
      aria-hidden="true"
      data-sport-visual={resolvedVisual}
      className={className}
    />
  );
}
