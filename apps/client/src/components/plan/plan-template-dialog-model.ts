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
  zhOrBaseLabel: boolean | string,
): string {
  const base =
    typeof zhOrBaseLabel === "string"
      ? zhOrBaseLabel
      : zhOrBaseLabel
        ? `第 ${weekIndex} 周`
        : `Week ${weekIndex}`;
  const trimmed = rawTitle?.trim() ?? "";
  if (!trimmed) return base;
  const cleaned = trimmed
    .replace(
      /^(?:第\s*\d+\s*[周週]|(?:week|woche|semana|semaine|settimana)\s*\d+|\d+\s*주차)\s*(?:[：:·\-—/|]\s*)?/i,
      "",
    )
    .trim();
  return cleaned ? `${base} · ${cleaned}` : base;
}

/**
 * Aligns a requested start date when a template uses scheduleVersion + longRunWeekday,
 * matching server `PlanTemplateService.alignStartAfterLongRunDay`.
 */
export function alignTemplateEffectiveStartDate(
  startDate: string,
  options?: {
    scheduleVersion?: string | number | null;
    longRunWeekday?: number | null;
  },
): string {
  const start = dayjs(startDate);
  if (!start.isValid()) return startDate;
  if (options?.scheduleVersion && options.longRunWeekday) {
    const desiredStartWeekday = (options.longRunWeekday % 7) + 1;
    const currentWeekday = start.day() === 0 ? 7 : start.day();
    const delta = (desiredStartWeekday - currentWeekday + 7) % 7;
    return start.add(delta, "day").format("YYYY-MM-DD");
  }
  return start.format("YYYY-MM-DD");
}

/**
 * Projects the scheduled YYYY-MM-DD date for a template workout slot based on
 * the chosen start date, week index (1-based), 1-based slotIndex, and ISO weekdays (1..7),
 * matching `@shared/plan-templates` `buildPlanTemplateDraft`.
 */
export function projectTemplateWorkoutDate(
  startDate: string,
  weekIndex: number,
  slotIndex: number,
  selectedDays: readonly number[],
  options?: {
    scheduleVersion?: string | number | null;
    longRunWeekday?: number | null;
  },
): string | null {
  const effectiveStartYmd = alignTemplateEffectiveStartDate(startDate, options);
  const start = dayjs(effectiveStartYmd);
  if (!start.isValid() || selectedDays.length === 0) return null;
  const preferredWeekdays = [...selectedDays].sort((a, b) => a - b);
  const startIsoWeekday = start.day() === 0 ? 7 : start.day();
  const dayIndexes = preferredWeekdays
    .map((weekday) => ((weekday - startIsoWeekday + 7) % 7) + 1)
    .sort((left, right) => left - right);
  const zeroBasedSlot = slotIndex >= 1 ? slotIndex - 1 : 0;
  const dayIndex = dayIndexes[zeroBasedSlot];
  if (!dayIndex) return null;
  return start
    .add((weekIndex - 1) * 7 + (dayIndex - 1), "day")
    .format("YYYY-MM-DD");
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
    dayOffset: (weekIndex - 1) * 7 + Math.max(0, workout.slotIndex - 1),
    weekIndex,
    dayIndex: workout.slotIndex >= 1 ? workout.slotIndex : 1,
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
