"use client";

import { sectionHeaderInsetClassName } from "@/components/ui/section-header";

import { useRef, useState } from "react";
import {
  Add01Icon,
  Cancel01Icon,
  MoreHorizontalIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import type {
  StrengthExerciseIrV1,
  StrengthSetGroupIrV1,
  StrengthWorkoutIrV1,
} from "@shared/strength-workout-ir";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useIsMobile } from "@/hooks/use-mobile";
import { useStore } from "@/lib/store";
import { normalizeStrengthEquipment } from "@shared/strength-exercise-taxonomy";
import { useLocalizedStrengthExerciseName } from "@/hooks/use-strength-exercise-locale-dict";
import { useStrengthLibraryLabels } from "../strength-library/strength-library-labels";
import {
  appendStrengthPlanSet,
  strengthPlanSetRows,
  updateStrengthPlanSet,
} from "@/lib/strength-plan-editor-model";
import { StrengthSetTypeBadge } from "../activities/strength-set-type-badge";
import { StrengthPlanNumberField } from "./strength-plan-fields";
import { SortableWorkoutList } from "./sortable-workout-list";
import { StrengthExerciseEditor } from "./strength-exercise-editor";
import { StrengthExerciseThumbnail } from "../strength-library/strength-exercise-thumbnail";
import {
  StrengthExercisePreviewDialog,
  type StrengthExercisePreviewTarget,
} from "../strength-library/strength-exercise-preview-dialog";
import { StrengthWorkoutExercisePicker } from "../strength-library/strength-workout-exercise-picker";
import { StrengthExerciseSyncHint } from "@deployment/managed-ui";

export { createDefaultStrengthWorkout } from "@/lib/strength-plan-editor-model";

const REPS = Array.from({ length: 999 }, (_, i) => i + 1);

export function StrengthWorkoutBuilder({
  value,
  onChange,
  readOnly = false,
  pickerOpen: controlledPicker,
  onPickerOpenChange,
}: {
  value: StrengthWorkoutIrV1;
  onChange: (value: StrengthWorkoutIrV1) => void;
  readOnly?: boolean;
  pickerOpen?: boolean;
  onPickerOpenChange?: (open: boolean) => void;
}) {
  const mobile = useIsMobile();
  const systemUnit = useStore((state) => state.systemUnit);
  const unit = systemUnit === "imperial" ? "LB" : "KG";
  const t = useTranslations("WorkoutEditor.strength");
  const log = useTranslations("LogStrengthActivityDialog");
  const editor = useTranslations("WorkoutEditor");
  const localizeExerciseName = useLocalizedStrengthExerciseName();
  const { equipmentLabel } = useStrengthLibraryLabels();
  const [localPicker, setLocalPicker] = useState(false);
  const [editing, setEditing] = useState<{
    exerciseIndex: number;
    exercise: StrengthExerciseIrV1;
  } | null>(null);
  const [previewExercise, setPreviewExercise] =
    useState<StrengthExercisePreviewTarget | null>(null);
  const previewTriggerRef = useRef<HTMLButtonElement | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const optionsTrigger = useRef<HTMLButtonElement | null>(null);
  const exerciseMenuTriggers = useRef<(HTMLButtonElement | null)[]>([]);
  const pickerOpen = controlledPicker ?? localPicker;
  const setPicker = (open: boolean) => {
    setLocalPicker(open);
    onPickerOpenChange?.(open);
  };
  const updateExercise = (
    index: number,
    update: (exercise: StrengthExerciseIrV1) => StrengthExerciseIrV1,
  ) =>
    onChange({
      ...value,
      exercises: value.exercises.map((exercise, i) =>
        i === index ? update(exercise) : exercise,
      ),
    });
  const updateSet = (
    exerciseIndex: number,
    rowIndex: number,
    update: (group: StrengthSetGroupIrV1) => StrengthSetGroupIrV1 | null,
  ) =>
    updateExercise(exerciseIndex, (exercise) =>
      updateStrengthPlanSet(exercise, rowIndex, update),
    );
  const openExercise = (exerciseIndex: number, trigger: HTMLButtonElement) => {
    optionsTrigger.current = trigger;
    setEditing({ exerciseIndex, exercise: value.exercises[exerciseIndex] });
  };
  const applyLoad = (
    exerciseIndex: number,
    rowIndex: number,
    n: number | undefined,
  ) =>
    updateSet(exerciseIndex, rowIndex, (group) => ({
      ...group,
      load:
        n == null || (group.load.kind === "OPEN" && n === 0)
          ? { kind: "OPEN" }
          : {
              kind: "ABSOLUTE",
              value: n,
              unit: group.load.kind === "ABSOLUTE" ? group.load.unit : unit,
            },
    }));
  return (
    <div className="space-y-4" data-testid="strength-plan-builder">
      <div data-slot="workout-builder-session" className="space-y-1 rounded-surface bg-surface px-3 py-2">
        <StrengthPlanNumberField
          disabled={readOnly}
          surface="surface"
          label={t("session.durationMinutes")}
          value={
            value.durationSeconds == null
              ? undefined
              : value.durationSeconds / 60
          }
          kind="duration"
          min={1}
          max={720}
          mobile={mobile}
          optional
          unit={log("unit.min")}
          onChange={(n) =>
            onChange({
              ...value,
              durationSeconds: n == null ? undefined : n * 60,
            })
          }
        />
        <StrengthPlanNumberField
          disabled={readOnly}
          surface="surface"
          label={t("session.plannedSessionRpe")}
          value={value.plannedSessionRpe}
          min={0}
          max={10}
          step={0.5}
          kind="rpe"
          mobile={mobile}
          optional
          options={Array.from({ length: 21 }, (_, i) => i / 2)}
          onChange={(n) =>
            onChange({
              ...value,
              plannedSessionRpe: n && n > 0 ? n : undefined,
            })
          }
        />
      </div>
      <SortableWorkoutList
        items={value.exercises}
        disabled={readOnly || mobile}
        label={(exercise) => localizeExerciseName(exercise)}
        onChange={(exercises) => onChange({ ...value, exercises })}
      >
      {(exercise, exerciseIndex, dragHandle) => {
        if (!exercise.name.trim()) return null;
        const name = localizeExerciseName(exercise);
        const equipmentKey = exercise.equipmentCode
          ? normalizeStrengthEquipment(exercise.equipmentCode)
          : null;
        const rows = strengthPlanSetRows(exercise);
        const showLoad = rows.some(
          ({ group }) => group.load.kind !== "BODYWEIGHT",
        );
        const modes = new Set(rows.map(({ group }) => group.prescription.kind));
        const amountTitle =
          modes.size > 1
            ? `${log("table.reps")} / ${log("table.seconds")}`
            : log(
                rows[0]?.group.prescription.kind === "TIME"
                  ? "table.seconds"
                  : "table.reps",
              );
        return (
          <section data-slot="workout-builder-exercise" aria-label={name} className="pc:rounded-surface pc:bg-surface pc:p-3">
            <div className={`${sectionHeaderInsetClassName} px-1 pc:px-0`}>
              {dragHandle}
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <h3 className="min-w-0 text-sm font-semibold">
                  <button
                    type="button"
                    onClick={(event) => {
                      previewTriggerRef.current = event.currentTarget;
                      setPreviewExercise({
                        exerciseCode: exercise.exerciseCode,
                        name,
                        equipmentCode: exercise.equipmentCode,
                      });
                    }}
                    className="group/preview flex min-w-0 max-w-full cursor-pointer items-center gap-2 rounded-control text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <StrengthExerciseThumbnail
                      exercise={exercise}
                      onSurface
                      className="size-8"
                    />
                    <span className="min-w-0 truncate text-foreground underline-offset-2 group-hover/preview:underline">
                      {name}
                    </span>
                  </button>
                </h3>
                <StrengthExerciseSyncHint exercise={exercise} variant="row" />
              </div>
              {equipmentKey || !showLoad ? (
                <span className="text-xs text-muted-foreground">
                  {equipmentKey
                    ? equipmentLabel(equipmentKey)
                    : log("load.bodyweight")}
                </span>
              ) : null}
              {!readOnly ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      ref={(node) => {
                        exerciseMenuTriggers.current[exerciseIndex] = node;
                      }}
                      aria-label={`${name} ${log("exerciseOptions")}`}
                      className="grid size-9 shrink-0 place-items-center rounded-control hover:bg-muted/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <HugeIcon icon={MoreHorizontalIcon} className="size-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onSelect={() => {
                        const trigger =
                          exerciseMenuTriggers.current[exerciseIndex];
                        if (trigger) openExercise(exerciseIndex, trigger);
                      }}
                    >
                      {t("exercise.edit")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="text-destructive"
                      onSelect={() =>
                        onChange({
                          ...value,
                          exercises: value.exercises.filter(
                            (_, i) => i !== exerciseIndex,
                          ),
                        })
                      }
                    >
                      {editor("buttons.delete")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </div>
            <div className="flex flex-col space-y-2">
              {exercise.notes ? (
                <p className="px-1 text-xs text-muted-foreground">
                  {exercise.notes}
                </p>
              ) : null}
              <div className="space-y-1 rounded-surface bg-surface p-3 pc:bg-transparent pc:p-0">
                <div
                  className={`grid items-center gap-2 text-center text-caption font-medium text-muted-foreground ${showLoad ? "grid-cols-[44px_minmax(0,1fr)_minmax(0,1fr)_28px] pc:grid-cols-[44px_120px_120px_28px]" : "grid-cols-[44px_minmax(0,1fr)_28px] pc:grid-cols-[44px_160px_28px]"}`}
                >
                  <span>{log("table.set")}</span>
                  {showLoad ? <span>{log("table.weight")}</span> : null}
                  <span>{amountTitle}</span>
                  <span />
                </div>
                {rows.map(({ group, workIndex }, rowIndex) => {
                  const load = group.load;
                  const prescription = group.prescription;
                  const simple =
                    prescription.kind === "TIME" ||
                    (prescription.repsMin === prescription.repsMax &&
                      !prescription.amrap);
                  const amount =
                    prescription.kind === "TIME"
                      ? prescription.durationSeconds
                      : prescription.repsMin;
                  return (
                    <div
                      key={rowIndex}
                      role="group"
                      aria-label={`${name} ${log("table.set")} ${rowIndex + 1}`}
                      className={`grid min-h-10 items-center gap-2 ${showLoad ? "grid-cols-[44px_minmax(0,1fr)_minmax(0,1fr)_28px] pc:grid-cols-[44px_120px_120px_28px]" : "grid-cols-[44px_minmax(0,1fr)_28px] pc:grid-cols-[44px_160px_28px]"}`}
                    >
                      <StrengthSetTypeBadge
                        disabled={readOnly}
                        setType={group.setType}
                        workIndex={workIndex}
                        labels={{
                          chooseType: log("setType.chooseType"),
                          work: log("setType.work"),
                          warmup: log("setType.warmup"),
                          warmupShort: log("setType.warmupShort"),
                          failure: log("setType.failure"),
                          failureShort: log("setType.failureShort"),
                          drop: log("setType.drop"),
                          dropShort: log("setType.dropShort"),
                        }}
                        onChange={(setType) =>
                          updateSet(exerciseIndex, rowIndex, (current) => ({
                            ...current,
                            setType,
                          }))
                        }
                      />
                      {showLoad ? (
                        load.kind === "OPEN" || load.kind === "ABSOLUTE" ? (
                          <StrengthPlanNumberField
                            disabled={readOnly}
                            cell
                            surface="surface"
                            label={log("table.weight")}
                            value={
                              load.kind === "ABSOLUTE" ? load.value : undefined
                            }
                            optional
                            emptyLabel={log("load.open")}
                            max={5000}
                            step={0.01}
                            kind="weight"
                            mobile={mobile}
                            unit={
                              load.kind === "ABSOLUTE"
                                ? load.unit.toLowerCase()
                                : unit.toLowerCase()
                            }
                            onChange={(n) =>
                              applyLoad(exerciseIndex, rowIndex, n)
                            }
                          />
                        ) : (
                          <button
                            type="button"
                            disabled={readOnly}
                            aria-label={`${log("table.weight")} ${load.kind === "BODYWEIGHT" ? log("load.bodyweight") : load.kind === "PERCENT_1RM" ? `${load.value}% 1RM` : `${load.direction === "ASSISTED" ? "−" : "+"}${load.value} ${load.unit.toLowerCase()}`}`}
                            onClick={(e) =>
                              openExercise(exerciseIndex, e.currentTarget)
                            }
                            className="h-9 min-w-0 rounded-control bg-card px-1 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring pc:h-8"
                          >
                            {load.kind === "BODYWEIGHT"
                              ? log("load.bodyweight")
                              : load.kind === "PERCENT_1RM"
                                ? `${load.value}% 1RM`
                                : `${load.direction === "ASSISTED" ? "−" : "+"}${load.value} ${load.unit.toLowerCase()}`}
                          </button>
                        )
                      ) : null}
                      {simple ? (
                        <StrengthPlanNumberField
                          disabled={readOnly}
                          cell
                          surface="surface"
                          label={amountTitle}
                          value={amount}
                          min={1}
                          max={prescription.kind === "TIME" ? 43200 : 100000}
                          kind={
                            prescription.kind === "TIME" ? "seconds" : "reps"
                          }
                          mobile={mobile}
                          options={
                            prescription.kind === "REPS" ? REPS : undefined
                          }
                          onChange={(n) => {
                            if (n != null)
                              updateSet(exerciseIndex, rowIndex, (current) => ({
                                ...current,
                                prescription:
                                  current.prescription.kind === "TIME"
                                    ? { kind: "TIME", durationSeconds: n }
                                    : {
                                        ...current.prescription,
                                        repsMin: n,
                                        repsMax: n,
                                      },
                              }));
                          }}
                        />
                      ) : (
                        <button
                          type="button"
                          disabled={readOnly}
                          aria-label={`${amountTitle} ${prescription.kind === "REPS" ? `${prescription.repsMin}–${prescription.repsMax}${prescription.amrap ? "+" : ""}` : ""}`}
                          onClick={(e) =>
                            openExercise(exerciseIndex, e.currentTarget)
                          }
                          className="h-9 rounded-control bg-card text-sm font-medium tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring pc:h-8"
                        >
                          {prescription.kind === "REPS"
                            ? `${prescription.repsMin}–${prescription.repsMax}${prescription.amrap ? "+" : ""}`
                            : ""}
                        </button>
                      )}
                      {!readOnly ? (
                        <button
                          type="button"
                          aria-label={log("removeSet")}
                          disabled={rows.length <= 1}
                          onClick={() =>
                            updateSet(exerciseIndex, rowIndex, () => null)
                          }
                          className="grid h-9 w-7 place-items-center rounded-control text-destructive opacity-60 hover:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-30 pc:h-8"
                        >
                          <HugeIcon icon={Cancel01Icon} className="size-3" />
                        </button>
                      ) : (
                        <span />
                      )}
                    </div>
                  );
                })}
                {!readOnly ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    data-slot="workout-builder-add"
                    className="mt-1 h-8 w-full bg-muted px-3 text-caption shadow-none"
                    onClick={() =>
                      updateExercise(exerciseIndex, appendStrengthPlanSet)
                    }
                  >
                    <HugeIcon icon={Add01Icon} className="size-3" />
                    {log("addSet")}
                  </Button>
                ) : null}
                <div className="flex flex-wrap gap-x-3 gap-y-1 px-1 pt-1 text-caption tabular-nums text-muted-foreground">
                  {[
                    ...new Set(
                      rows.map(({ group }) =>
                        [
                          group.restSeconds
                            ? t("preview.rest", { seconds: group.restSeconds })
                            : "",
                          group.effort
                            ? group.effort.kind === "RPE"
                              ? t("preview.rpe", { value: group.effort.value })
                              : `${group.effort.kind} ${group.effort.value}`
                            : "",
                        ]
                          .filter(Boolean)
                          .join(" · "),
                      ),
                    ),
                  ]
                    .filter(Boolean)
                    .map((summary) => (
                      <span key={summary}>{summary}</span>
                    ))}
                </div>
              </div>
            </div>
          </section>
        );
      }}
      </SortableWorkoutList>
      {!readOnly ? (
        <div>
          <Button
            ref={addRef}
            data-slot="workout-builder-add"
            type="button"
            variant="secondary"
            className={`w-full rounded-surface text-sm ${value.exercises.length === 0 ? "min-h-28" : "min-h-16"}`}
            onClick={() => {
              setPicker(true);
            }}
          >
            <HugeIcon icon={Add01Icon} className="size-5" />
            {log("addExercise")}
          </Button>
        </div>
      ) : null}
      <StrengthWorkoutExercisePicker
        open={pickerOpen}
        mobile={mobile}
        onOpenChange={setPicker}
        onRestoreFocus={() => addRef.current?.focus({ preventScroll: true })}
        onSelect={(next) => {
          const exercises = [
            ...value.exercises.filter((exercise) => exercise.name.trim()),
            next,
          ];
          onChange({ ...value, exercises });
          setPicker(false);
        }}
      />
      {editing ? (
        <StrengthExerciseEditor
          value={editing.exercise}
          mobile={mobile}
          unit={unit}
          onClose={() => setEditing(null)}
          onConfirm={(exercise) => {
            updateExercise(editing.exerciseIndex, () => exercise);
            setEditing(null);
          }}
          onRestoreFocus={() =>
            optionsTrigger.current?.focus({ preventScroll: true })
          }
        />
      ) : null}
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
    </div>
  );
}
