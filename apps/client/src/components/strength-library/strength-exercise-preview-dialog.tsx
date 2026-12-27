"use client";

import { useTranslations } from "next-intl";
import { findBuiltInStrengthExercise } from "@shared/strength-exercise-catalog";
import { normalizeStrengthEquipment } from "@shared/strength-exercise-taxonomy";
import { getStrengthExerciseIllustrationUrl } from "@deployment/exercise-illustrations";
import {
  Dialog,
  DialogContent,
  DialogDismissButton,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLocalizedStrengthExerciseName } from "@/hooks/use-strength-exercise-locale-dict";
import { cn } from "@/lib/utils";
import { DualMuscleAnatomyCard } from "./muscle-anatomy-figure";
import { MuscleAnatomyIcon } from "@/components/strength-library/muscle-anatomy-icon";
import { useStrengthLibraryLabels } from "./strength-library-labels";

export type StrengthExercisePreviewTarget = {
  exerciseCode?: string | null;
  name?: string | null;
  equipmentCode?: string | null;
};

export type StrengthExercisePreviewDialogProps = {
  exercise: StrengthExercisePreviewTarget | null;
  onOpenChange: (open: boolean) => void;
  onRestoreFocus?: () => void;
};

/**
 * Two-column borderless exercise preview dialog displaying the demonstration
 * visual (Managed animated/static WebP or public fallback) alongside the
 * Front + Back 20-muscle anatomical distribution SVG.
 */
export function StrengthExercisePreviewDialog({
  exercise,
  onOpenChange,
  onRestoreFocus,
}: StrengthExercisePreviewDialogProps) {
  if (!exercise) return null;
  return (
    <OpenStrengthExercisePreviewDialog
      exercise={exercise}
      onOpenChange={onOpenChange}
      onRestoreFocus={onRestoreFocus}
    />
  );
}

function OpenStrengthExercisePreviewDialog({
  exercise,
  onOpenChange,
  onRestoreFocus,
}: {
  exercise: StrengthExercisePreviewTarget;
  onOpenChange: (open: boolean) => void;
  onRestoreFocus?: () => void;
}) {
  const t = useTranslations("StrengthLibrary");
  const shared = useTranslations("SharedUI");
  const localizeExerciseName = useLocalizedStrengthExerciseName();
  const { equipmentLabel, muscleLabel } = useStrengthLibraryLabels();

  const builtin = findBuiltInStrengthExercise({
    exerciseCode: exercise.exerciseCode ?? undefined,
    name: exercise.name ?? "",
  });

  const displayName =
    localizeExerciseName({
      exerciseCode: exercise.exerciseCode ?? undefined,
      name: exercise.name ?? "",
    }).trim() ||
    exercise.name?.trim() ||
    "";

  const normalizedEquipment = normalizeStrengthEquipment(
    exercise.equipmentCode ?? builtin?.equipment,
  );
  const equipmentText = normalizedEquipment
    ? equipmentLabel(normalizedEquipment)
    : null;
  const primaryMuscle = builtin?.primaryMuscle ?? null;
  const secondaryMuscles = builtin?.secondaryMuscles ?? [];
  const primaryMuscleText = primaryMuscle ? muscleLabel(primaryMuscle) : null;
  const secondaryMuscleTexts = secondaryMuscles
    .filter((muscle) => muscle !== primaryMuscle)
    .map(muscleLabel);
  const metadataText = [primaryMuscleText, equipmentText]
    .filter(Boolean)
    .join(" · ");

  const illustrationUrl = getStrengthExerciseIllustrationUrl(
    builtin?.id,
    "detail",
  );

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent
        data-slot="strength-exercise-preview-dialog"
        aria-describedby={undefined}
        showCloseButton={false}
        showFallbackTitle={false}
        desktopLayout="workspace"
        onEscapeKeyDown={(event) => event.stopPropagation()}
        onCloseAutoFocus={(event) => {
          if (!onRestoreFocus) return;
          event.preventDefault();
          onRestoreFocus();
        }}
        className={cn(
          "flex max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl flex-col gap-0 overflow-hidden p-0",
          "pc:max-h-[85dvh] pc:w-[calc(100%-2rem)] pc:max-w-2xl pc:rounded-popover pc:p-0 pc:backdrop-blur-none",
        )}
      >
        <DialogHeader className="relative flex min-h-14 shrink-0 flex-col items-start justify-center gap-1 px-5 py-4 pe-14 text-left">
          <DialogTitle className="w-full truncate text-base font-semibold text-foreground">
            {displayName}
          </DialogTitle>
          {metadataText ? (
            <p className="w-full truncate text-xs text-muted-foreground">
              {metadataText}
            </p>
          ) : null}
          <DialogDismissButton
            aria-label={shared("close")}
            onClick={() => onOpenChange(false)}
            className="right-3 top-3"
          />
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 pt-1">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Left column: exercise demonstration visual (Managed animated/static WebP or fallback) */}
            <div
              data-slot="exercise-preview-demo-column"
              className="flex min-w-0 flex-col gap-2"
            >
              <span className="text-xs font-medium text-muted-foreground">
                {t("viewIllustration")}
              </span>
              <MuscleAnatomyIcon
                key={builtin?.id ?? displayName}
                mode="stage"
                primaryMuscle={primaryMuscle}
                secondaryMuscles={secondaryMuscles}
                imageUrl={illustrationUrl}
                imageAlt={displayName}
                illustrationLabel={t("viewIllustration")}
                musclesLabel={t("viewMuscles")}
                className="h-56 sm:h-64"
              />
            </div>

            {/* Right column: evolved Front + Back 20-muscle anatomical SVG + interactive chips */}
            <div
              data-slot="exercise-preview-muscles-column"
              className="flex min-w-0 flex-col gap-2"
            >
              <span className="text-xs font-medium text-muted-foreground">
                {t("viewMuscles")}
              </span>
              <DualMuscleAnatomyCard
                primaryMuscle={primaryMuscle}
                secondaryMuscles={secondaryMuscles}
                frontLabel={t("anatomyFront")}
                backLabel={t("anatomyBack")}
                primaryBadgeLabel={primaryMuscleText ?? undefined}
                secondaryBadgeLabels={secondaryMuscleTexts}
                stageClassName="h-56 sm:h-64"
              />
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
