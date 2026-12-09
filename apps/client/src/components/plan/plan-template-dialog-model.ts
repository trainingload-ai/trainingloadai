import dayjs from "dayjs";
import type { PlanWorkout } from "@/api/plans";
import type { PlanTemplateDetail } from "@/api/plan-templates";
import { previewMetricsFromStructure } from "@shared/plan-share";

export type PlanTemplateWeek = PlanTemplateDetail["weeks"][number];
export type PlanTemplateWorkout = PlanTemplateWeek["workouts"][number];

/**
 * Formats a template week heading without duplicating a leading "第 N 周" or
 * "Week N" prefix that may already be present in `rawTitle`.
 */
export function formatTemplateWeekTitle(
  weekIndex: number,
  rawTitle: string | null | undefined,
  zh: boolean,
): string {
  const base = zh ? `第 ${weekIndex} 周` : `Week ${weekIndex}`;
  const trimmed = rawTitle?.trim() ?? "";
  if (!trimmed) return base;
  const cleaned = trimmed
    .replace(/^(?:第\s*\d+\s*周|week\s*\d+)\s*(?:[：:·\-—/|]\s*)?/i, "")
    .trim();
  return cleaned ? `${base} · ${cleaned}` : base;
}

/**
 * Projects the scheduled YYYY-MM-DD date for a template workout slot based on
 * the chosen start date, week index (1-based), and sorted ISO weekdays (1..7).
 */
export function projectTemplateWorkoutDate(
  startDate: string,
  weekIndex: number,
  slotIndex: number,
  selectedDays: readonly number[],
): string | null {
  const start = dayjs(startDate);
  if (!start.isValid() || selectedDays.length === 0) return null;
  const sortedDays = [...selectedDays].sort((a, b) => a - b);
  const weekday = sortedDays[slotIndex % sortedDays.length];
  if (!weekday) return null;
  const startIsoDay = start.day() === 0 ? 7 : start.day();
  const baseMonday = start.subtract(startIsoDay - 1, "day");
  let projected = baseMonday.add((weekIndex - 1) * 7 + (weekday - 1), "day");
  if (weekIndex === 1 && projected.isBefore(start, "day")) {
    projected = projected.add(7, "day");
  }
  return projected.format("YYYY-MM-DD");
}

/**
 * Adapts a template workout into a `PlanWorkout` so the template import dialog
 * can directly reuse `CalendarWorkoutComparison` and `WorkoutRenderer` from
 * the calendar workout inspector.
 */
export function buildTemplatePreviewPlanWorkout(
  template: Pick<PlanTemplateDetail, "slug">,
  weekIndex: number,
  workout: PlanTemplateWorkout,
  scheduledDate: string | null,
): PlanWorkout {
  const fallbackText =
    workout.definition.source === "TEXT"
      ? workout.definition.text
      : workout.notes || workout.name;
  const structure: PlanWorkout["structure"] =
    workout.definition.source === "STRUCTURE"
      ? workout.definition.structure
      : { kind: "FREEFORM", version: 1, text: fallbackText };
  const metrics = previewMetricsFromStructure(structure);
  const structureKind = structure.kind;

  return {
    id: `template:${template.slug}:w${weekIndex}:${workout.semanticId}`,
    planId: null,
    dayOffset: (weekIndex - 1) * 7 + workout.slotIndex,
    weekIndex,
    dayIndex: workout.slotIndex + 1,
    sessionIndex: 0,
    scheduledDate,
    sportType: "RUN",
    name: workout.name,
    text: fallbackText,
    notes: workout.notes || null,
    status: "PLANNED",
    estimatedLoad: metrics.previewLoad,
    dslVersion: 1,
    structureKind,
    structure,
    summary:
      structure.kind === "ENDURANCE"
        ? {
            kind: "ENDURANCE",
            durationSeconds: metrics.durationSeconds,
            stepCount: structure.blocks.length,
            hardSession: workout.quality,
          }
        : structure.kind === "STRENGTH"
          ? {
              kind: "STRENGTH",
              durationSeconds: metrics.durationSeconds,
              durationSource: "UNKNOWN",
              plannedSessionRpe: workout.plannedRpe,
              exerciseCount: structure.exercises.length,
              warmupSetCount: 0,
              workingSetCount: 0,
              totalRepsMin: null,
              totalRepsMax: null,
              timedSetSeconds: 0,
              volumeLoadKg: null,
              volumeLoadLb: null,
              loadConfidence: "LOW",
              hardSession: workout.quality,
              lowerBodyLoad: "UNKNOWN",
              upperBodyLoad: "UNKNOWN",
            }
          : {
              kind: "FREEFORM",
              durationSeconds: metrics.durationSeconds,
              hardSession: null,
            },
  };
}
