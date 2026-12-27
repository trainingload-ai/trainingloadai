"use client";

import { useRef, useState } from "react";
import { Dumbbell01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import type { PlanWorkout, PlanSportType } from "@/api/plans";
import type { ParsedPlan } from "@/api/workout";
import { WorkoutPlanChart } from "@/components/workout/WorkoutPlanChart";
import { normalizeStrengthEquipment } from "@shared/strength-exercise-taxonomy";
import { useLocalizedStrengthExerciseName } from "@/hooks/use-strength-exercise-locale-dict";
import { StrengthExerciseThumbnail } from "@/components/strength-library/strength-exercise-thumbnail";
import {
  StrengthExercisePreviewDialog,
  type StrengthExercisePreviewTarget,
} from "@/components/strength-library/strength-exercise-preview-dialog";
import { useStrengthLibraryLabels } from "@/components/strength-library/strength-library-labels";
import type {
  StrengthLoadV1,
  StrengthSetGroupIrV1,
  StrengthWorkoutIrV1,
} from "@shared/strength-workout-ir";
import type { WorkoutStructure } from "@shared/workout-structure";
import type { WorkoutSummary } from "@shared/workout-summary";
import type { WorkoutZoneColorMap } from "./workout-zone-colors";

export type WorkoutRendererDensity = "COMPACT" | "CARD" | "DETAIL" | "SHEET";

export type WorkoutRendererValue = {
  structureKind?: PlanWorkout["structureKind"];
  structure?: PlanWorkout["structure"];
  summary?: PlanWorkout["summary"];
  blocks?: PlanWorkout["blocks"];
  estimatedLoadInputs?: PlanWorkout["estimatedLoadInputs"];
  text: string;
  sportType: PlanWorkout["sportType"];
};

type Props = {
  workout: WorkoutRendererValue;
  density?: WorkoutRendererDensity;
  className?: string;
  chartHeight?: number;
  chartFillHeight?: boolean;
  chartCompact?: boolean;
  zoneColors?: WorkoutZoneColorMap;
};

function chartSport(sport: PlanSportType) {
  return sport === "CYCLING" || sport === "SWIM" ? sport : "RUN";
}

function enduranceBlocks(workout: WorkoutRendererValue): ParsedPlan | null {
  if (workout.structure?.kind === "ENDURANCE") {
    return workout.structure.blocks as ParsedPlan;
  }
  if (Array.isArray(workout.blocks)) return workout.blocks as ParsedPlan;
  if (typeof workout.blocks === "string") {
    try {
      const parsed = JSON.parse(workout.blocks);
      return Array.isArray(parsed) ? (parsed as ParsedPlan) : null;
    } catch {
      return null;
    }
  }
  return null;
}

type StrengthPreviewTranslator = (
  key: string,
  values?: Record<string, string | number>,
) => string;

function formatLoad(load: StrengthLoadV1, t: StrengthPreviewTranslator) {
  switch (load.kind) {
    case "ABSOLUTE":
      return `${load.value}${load.unit.toLowerCase()}`;
    case "PERCENT_1RM":
      return `${load.value}%1RM`;
    case "BODYWEIGHT":
      return t("bodyweight");
    case "BODYWEIGHT_OFFSET":
      return `${t("bodyweight")} ${load.direction === "ADDED" ? "+" : "-"}${load.value}${load.unit.toLowerCase()}`;
    default:
      return t("openLoad");
  }
}

export function formatStrengthPrescription(
  group: StrengthSetGroupIrV1,
  t: StrengthPreviewTranslator,
) {
  const prescription =
    group.prescription.kind === "TIME"
      ? `${group.prescription.durationSeconds}s`
      : group.prescription.amrap
        ? "AMRAP"
        : group.prescription.repsMin === group.prescription.repsMax
          ? String(group.prescription.repsMin)
          : `${group.prescription.repsMin}-${group.prescription.repsMax}`;
  const effort = group.effort
    ? ` · ${
        group.effort.kind === "RPE"
          ? t("rpe", { value: group.effort.value })
          : `${group.effort.kind} ${group.effort.value}`
      }`
    : "";
  const rest = group.restSeconds
    ? ` · ${t("rest", { seconds: group.restSeconds })}`
    : "";
  return `${group.setCount} × ${prescription} · ${formatLoad(group.load, t)}${effort}${rest}`;
}

function StrengthRenderer({
  structure,
  summary,
  density,
}: {
  structure: StrengthWorkoutIrV1;
  summary: WorkoutSummary | undefined;
  density: WorkoutRendererDensity;
}) {
  const t = useTranslations("WorkoutEditor.strength.preview");
  const localizeExerciseName = useLocalizedStrengthExerciseName();
  const { equipmentLabel } = useStrengthLibraryLabels();
  const tSetType = useTranslations("LogStrengthActivityDialog.setType");
  const sheet = density === "SHEET";
  const allowPreview = density === "DETAIL" || density === "SHEET";
  const [previewExercise, setPreviewExercise] =
    useState<StrengthExercisePreviewTarget | null>(null);
  const previewTriggerRef = useRef<HTMLButtonElement | null>(null);
  const strengthSummary = summary?.kind === "STRENGTH" ? summary : null;
  if (density === "COMPACT") {
    const exerciseCount =
      strengthSummary?.exerciseCount ?? structure.exercises.length;
    const workingSets =
      strengthSummary?.workingSetCount ??
      structure.exercises.reduce(
        (sum, exercise) =>
          sum +
          exercise.setGroups.reduce(
            (sets, group) =>
              sets + (group.setType === "WORK" ? group.setCount : 0),
            0,
          ),
        0,
      );
    return (
      <div className="flex h-full min-h-12 items-center gap-2 rounded-control bg-surface px-3 text-foreground">
        <HugeIcon icon={Dumbbell01Icon} className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="truncate text-caption font-medium tabular-nums">
          {t("exerciseCount", { count: exerciseCount })} ·{" "}
          {t("workingSetCount", { count: workingSets })}
        </span>
      </div>
    );
  }

  const visibleExercises =
    density === "CARD" ? structure.exercises.slice(0, 3) : structure.exercises;
  return (
    <div
      className={
        sheet ? "space-y-2" : "space-y-3 rounded-card bg-surface p-4"
      }
    >
      {!sheet ? (
        <div className="flex items-center gap-2 text-body font-semibold tabular-nums">
          <HugeIcon icon={Dumbbell01Icon} className="h-4 w-4 text-muted-foreground" aria-hidden />
          <span>
            {t("title")} ·{" "}
            {t("exerciseCount", { count: structure.exercises.length })}
            {strengthSummary
              ? ` · ${t("workingSetCount", { count: strengthSummary.workingSetCount })}`
              : ""}
          </span>
        </div>
      ) : null}
      <div className="space-y-3">
        {visibleExercises.map((exercise, exerciseIndex) => {
          const exerciseName = localizeExerciseName(exercise);
          const normalizedEquipment = normalizeStrengthEquipment(
            exercise.equipmentCode,
          );
          return (
            <div
              key={exercise.id ?? `${exercise.name}-${exerciseIndex}`}
              className={
                sheet
                  ? "rounded-control bg-surface px-4 py-3"
                  : "rounded-card bg-card p-3 shadow-card"
              }
            >
              {allowPreview ? (
                <button
                  type="button"
                  onClick={(event) => {
                    previewTriggerRef.current = event.currentTarget;
                    setPreviewExercise({
                      exerciseCode: exercise.exerciseCode,
                      name: exerciseName || t("unnamedExercise"),
                      equipmentCode: exercise.equipmentCode,
                    });
                  }}
                  className="group/preview flex min-w-0 max-w-full cursor-pointer items-center gap-2 rounded-control text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <StrengthExerciseThumbnail
                    exercise={exercise}
                    onSurface={sheet}
                    className="size-8"
                  />
                  <span className="min-w-0 flex-1 break-words text-body font-medium text-foreground underline-offset-2 group-hover/preview:underline">
                    {exerciseName || t("unnamedExercise")}
                  </span>
                </button>
              ) : (
                <div className="flex min-w-0 items-center gap-2">
                  <StrengthExerciseThumbnail
                    exercise={exercise}
                    onSurface={sheet}
                    className="size-8"
                  />
                  <div className="min-w-0 flex-1 break-words text-body font-medium">
                    {exerciseName || t("unnamedExercise")}
                  </div>
                </div>
              )}
              {sheet && exercise.equipmentCode ? (
                <div className="mt-1 text-caption text-muted-foreground">
                  {normalizedEquipment
                    ? equipmentLabel(normalizedEquipment)
                    : exercise.equipmentCode}
                </div>
              ) : null}
              <div className="mt-1 space-y-1 text-caption tabular-nums text-muted-foreground">
                {exercise.setGroups.map((group, groupIndex) => (
                  <div key={group.id ?? `${exerciseIndex}-${groupIndex}`}>
                    {sheet
                      ? `${tSetType(group.setType.toLowerCase())} · `
                      : group.setType === "WARMUP"
                        ? `${t("warmup")} · `
                        : ""}
                    {formatStrengthPrescription(group, t)}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {density === "CARD" && structure.exercises.length > 3 ? (
        <div className="text-mobile-caption pc:text-xs text-muted-foreground">
          {t("moreExercises", { count: structure.exercises.length - 3 })}
        </div>
      ) : null}
      {allowPreview ? (
        <StrengthExercisePreviewDialog
          exercise={previewExercise}
          onOpenChange={(open) => {
            if (!open) setPreviewExercise(null);
          }}
          onRestoreFocus={() => {
            if (previewTriggerRef.current?.isConnected) {
              previewTriggerRef.current.focus({ preventScroll: true });
            }
          }}
        />
      ) : null}
    </div>
  );
}

export function WorkoutRenderer({
  workout,
  density = "CARD",
  className,
  chartHeight,
  chartFillHeight,
  chartCompact,
  zoneColors,
}: Props) {
  const structureKind = workout.structureKind ?? workout.structure?.kind;
  const structure = workout.structure as WorkoutStructure | undefined;

  if (structureKind === "STRENGTH" && structure?.kind === "STRENGTH") {
    return (
      <div className={className}>
        <StrengthRenderer
          structure={structure}
          summary={workout.summary}
          density={density}
        />
      </div>
    );
  }

  if (structureKind === "FREEFORM") {
    return (
      <div className={className}>
        <div className="rounded-card bg-surface p-4 text-body text-muted-foreground">
          {structure?.kind === "FREEFORM" ? structure.text : workout.text}
        </div>
      </div>
    );
  }

  const blocks = enduranceBlocks(workout);
  return (
    <div className={className}>
      <WorkoutPlanChart
        plan={blocks}
        sportType={chartSport(workout.sportType)}
        thresholds={workout.estimatedLoadInputs?.thresholds}
        height={chartHeight ?? (density === "COMPACT" ? 50 : undefined)}
        fillHeight={chartFillHeight}
        compact={chartCompact ?? density === "COMPACT"}
        hideAxes={density === "COMPACT"}
        hideTooltip={density === "COMPACT"}
        zoneColors={zoneColors}
      />
    </div>
  );
}
