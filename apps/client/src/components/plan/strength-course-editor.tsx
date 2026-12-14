"use client";

import { useEffect, useState, type ElementType, type ReactNode } from "react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import type { StrengthWorkoutIrV1 } from "@shared/strength-workout-ir";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { StrengthWorkoutBuilder } from "./StrengthWorkoutBuilder";
import { StrengthPlanChoices } from "./strength-plan-fields";
import { WorkoutEditorSyncCompatibilityNotice } from "@deployment/managed-ui";
import { useStore } from "@/lib/store";

export function StrengthCourseEditor({
  Title,
  titleId,
  title,
  name,
  notes,
  value,
  scheduleLabel,
  headerExtra,
  editScope,
  saving,
  saveLabel,
  error,
  onNameChange,
  onNotesChange,
  onChange,
  onKindChange,
  onClose,
  onSave,
  onDelete,
  canDelete,
}: {
  Title: ElementType;
  titleId: string;
  title: string;
  name: string;
  notes: string;
  value: StrengthWorkoutIrV1;
  scheduleLabel?: string;
  headerExtra?: ReactNode;
  editScope: "full" | "content";
  saving: boolean;
  saveLabel?: string;
  error: ReactNode;
  onNameChange: (name: string) => void;
  onNotesChange: (notes: string) => void;
  onChange: (value: StrengthWorkoutIrV1) => void;
  onKindChange: (kind: "STRENGTH" | "ENDURANCE") => void;
  onClose: () => void;
  onSave: () => void;
  onDelete?: () => void;
  canDelete?: boolean;
}) {
  const t = useTranslations("WorkoutEditor");
  const log = useTranslations("LogStrengthActivityDialog");
  const systemUnit = useStore((state) => state.systemUnit);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(Boolean(notes.trim()));
  useEffect(() => {
    if (notes.trim()) setNotesOpen(true);
  }, [notes]);
  const exercises = value.exercises.filter((exercise) => exercise.name.trim());
  const total = exercises.reduce(
    (sum, exercise) =>
      sum + exercise.setGroups.reduce((n, group) => n + group.setCount, 0),
    0,
  );
  return (
    <form
      aria-labelledby={titleId}
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        if (!pickerOpen && !saving) onSave();
      }}
    >
      <header className="grid min-h-14 shrink-0 grid-cols-[44px_minmax(0,1fr)_44px] items-center px-3 py-1 pc:px-5">
        <span />
        <Title
          id={titleId}
          className="truncate text-center text-base font-semibold"
        >
          {title}
        </Title>
        <button
          type="button"
          aria-label={t("buttons.close")}
          disabled={saving}
          onClick={onClose}
          className="grid size-11 place-items-center rounded-control focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
        >
          <HugeIcon icon={Cancel01Icon} className="size-[18px]" />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 pc:grid pc:grid-cols-[220px_minmax(0,1fr)] pc:gap-6 pc:px-6">
        <aside className="space-y-3 pb-4 pt-2 pc:sticky pc:top-0 pc:self-start pc:pb-0">
          {headerExtra}
          <WorkoutEditorSyncCompatibilityNotice
            sportType="STRENGTH"
            structureKind="STRENGTH"
            title={name}
            notes={notes}
            unitSystem={systemUnit}
            strengthExercises={value.exercises}
          />
          {editScope === "full" ? (
            <StrengthPlanChoices
              label={t("mobile.workoutType")}
              value="STRENGTH"
              options={[
                { value: "STRENGTH", label: t("mobile.strength") },
                { value: "ENDURANCE", label: t("mobile.endurance") },
              ]}
              onChange={onKindChange}
            />
          ) : (
            <div className="flex min-h-9 items-center justify-between gap-3 text-body">
              <span className="text-muted-foreground">
                {t("mobile.workoutType")}
              </span>
              <span>{t("mobile.strength")}</span>
            </div>
          )}
          {scheduleLabel ? (
            <div className="flex min-h-9 items-center justify-between gap-3 text-body">
              <span className="shrink-0 text-muted-foreground">
                {t("mobile.scheduledAt")}
              </span>
              <span className="min-w-0 truncate text-end">{scheduleLabel}</span>
            </div>
          ) : null}
          <div className="space-y-2">
            <label
              htmlFor={`${titleId}-name`}
              className="text-caption font-medium text-muted-foreground"
            >
              {t("fields.name.label")}
            </label>
            <Input
              id={`${titleId}-name`}
              name="strengthCourseName"
              value={name}
              onChange={(e) => onNameChange(e.target.value)}
              placeholder={log("fields.namePlaceholder")}
              className="h-9 bg-input-surface text-base shadow-none pc:text-body focus-visible:ring-2"
            />
          </div>
          <details
            open={notesOpen}
            onToggle={(e) => setNotesOpen(e.currentTarget.open)}
            className="space-y-2"
          >
            <summary className="cursor-pointer py-1 text-caption text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
              {t("fields.notes.label")}
            </summary>
            <label htmlFor={`${titleId}-notes`} className="sr-only">
              {t("fields.notes.label")}
            </label>
            <Textarea
              id={`${titleId}-notes`}
              name="strengthCourseNotes"
              value={notes}
              onChange={(e) => onNotesChange(e.target.value)}
              className="min-h-16 bg-input-surface text-base shadow-none pc:text-body focus-visible:ring-2"
            />
          </details>
        </aside>
        <main className="min-w-0 pt-2">
          <StrengthWorkoutBuilder
            value={value}
            onChange={onChange}
            pickerOpen={pickerOpen}
            onPickerOpenChange={setPickerOpen}
          />
        </main>
      </div>
      <>
        {error}
        <footer className="shrink-0 space-y-2 px-4 pb-safe-or-4 pt-2 pc:flex pc:items-center pc:justify-between pc:space-y-0 pc:px-6 pc:pb-4">
          <p className="text-center text-xs tabular-nums text-muted-foreground">
            {log("footerSummary", { exercises: exercises.length, total })}
          </p>
          <div className="flex items-center gap-2">
            {onDelete ? (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={!canDelete || saving}
                    className="text-destructive"
                  >
                    {t("buttons.delete")}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>
                      {t("confirmDelete.title")}
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      {t("confirmDelete.description")}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>
                      {t("confirmDelete.cancel")}
                    </AlertDialogCancel>
                    <AlertDialogAction onClick={onDelete}>
                      {t("buttons.delete")}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            ) : null}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="hidden pc:inline-flex"
              disabled={saving}
              onClick={onClose}
            >
              {t("buttons.close")}
            </Button>
            <Button
              type="submit"
              size="touch-sm"
              className="flex-1 pc:min-w-24"
              disabled={saving}
              aria-busy={saving}
            >
              {saving
                ? t("buttons.validating")
                : (saveLabel ?? t("buttons.saveDraft"))}
            </Button>
          </div>
        </footer>
      </>
    </form>
  );
}
