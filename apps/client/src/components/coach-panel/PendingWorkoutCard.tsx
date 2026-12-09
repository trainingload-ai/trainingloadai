"use client";

import { useTranslations } from "next-intl";
import { getSportDisplayName } from "@/api/sports";
import type { CreateScheduledWorkoutDto } from "@/api/plans";
import {
  estimateWorkoutDurationSeconds,
  formatWorkoutDuration,
} from "@/lib/workout-display-utils";
import { calendarProposalStyle } from "@/app/[locale]/(main)/calendar/components/calendar-proposal-appearance";
import { CoachCourseChangeTarget } from "./CoachCourseChangeTarget";

export function PendingWorkoutCard({
  workout,
  workoutId,
  number = 1,
  side = "after",
  durationSeconds,
  label,
  action = "add",
}: {
  workout: Partial<CreateScheduledWorkoutDto>;
  workoutId?: string;
  number?: number;
  side?: "before" | "after";
  durationSeconds?: number | null;
  label?: string;
  action?: "add" | "move";
}) {
  const sports = useTranslations("SportCatalog");
  const sport = getSportDisplayName(
    [],
    {
      sportType: workout.sportType,
      sportDefinitionCode: workout.sportDefinitionCode,
    },
    sports,
  );
  const title = workout.name?.trim() || sport;
  const date = workout.scheduledDate;
  const duration = formatWorkoutDuration(
    durationSeconds ?? estimateWorkoutDurationSeconds(workout.text),
  );
  const content = (
    <>
      <h3 className="line-clamp-2 font-semibold leading-5">{title}</h3>
      <p className="text-xs text-muted-foreground">
        {[date, sport, duration === "--" ? undefined : duration]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {label ? <p className="text-xs font-medium">{label}</p> : null}
    </>
  );
  return (
    <CoachCourseChangeTarget
      className="block w-full space-y-1 rounded-md border border-border/50 px-2.5 py-2 text-start text-sm"
      style={calendarProposalStyle({ number, side, action }, "card")}
      workoutId={workoutId}
      date={date}
      side={side}
      aria-label={[title, date, label].filter(Boolean).join(" · ")}
    >
      {content}
    </CoachCourseChangeTarget>
  );
}
