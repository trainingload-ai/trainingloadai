"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  emptyStrengthExerciseLibrary,
  parseStrengthExercisePreset,
} from "@shared/strength-exercise-library";
import { localizeStrengthExerciseName } from "@shared/strength-exercise-localization";
import type { StrengthExerciseIrV1 } from "@shared/strength-workout-ir";
import { StrengthExercisePickerSheet } from "@/components/activities/strength-exercise-picker-sheet";
import { StrengthExerciseEditor } from "@/components/plan/strength-exercise-editor";
import { LoadErrorState } from "@/components/ui/load-error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { usePcViewport } from "@/hooks/use-mobile";
import { useStrengthExerciseLibrary } from "@/hooks/use-strength-exercise-library";
import { useStrengthExerciseLocaleDict } from "@/hooks/use-strength-exercise-locale-dict";
import {
  EMPTY_STRENGTH_LIBRARY_FILTERS,
  strengthLibraryEntries,
  type StrengthLibraryFilters,
} from "@/lib/strength-exercise-library";
import { createStrengthPlanExercise } from "@/lib/strength-plan-editor-model";
import { useStore } from "@/lib/store";
import { StrengthLibraryPicker } from "./strength-library-picker";
import { useStrengthLibraryLabels } from "./strength-library-labels";

type Props = {
  open: boolean;
  mobile: boolean;
  onOpenChange: (open: boolean) => void;
  onRestoreFocus: () => void;
  onSelect: (exercise: StrengthExerciseIrV1) => void;
};

export function StrengthWorkoutExercisePicker(props: Props) {
  // Mount the account query only while choosing; closing starts a fresh search.
  return props.open ? <AccountExercisePicker {...props} /> : null;
}

function AccountExercisePicker(props: Props) {
  const library = useStrengthExerciseLibrary();

  return (
    <ExercisePickerWorkspace
      key={library.ownerId ?? "pending"}
      {...props}
      library={library}
    />
  );
}

function ExercisePickerWorkspace({
  mobile,
  onOpenChange,
  onRestoreFocus,
  onSelect,
  library,
}: Props & { library: ReturnType<typeof useStrengthExerciseLibrary> }) {
  const t = useTranslations("StrengthLibrary");
  const shared = useTranslations();
  const locale = useLocale();
  const localeDict = useStrengthExerciseLocaleDict(locale);
  const { equipmentLabel, muscleLabel } = useStrengthLibraryLabels();
  const desktop = usePcViewport() === true;
  const unit =
    useStore((state) => state.systemUnit) === "imperial" ? "LB" : "KG";
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<StrengthLibraryFilters>(
    EMPTY_STRENGTH_LIBRARY_FILTERS,
  );
  const [custom, setCustom] = useState<StrengthExerciseIrV1 | null>(null);
  const [error, setError] = useState<string | null>(null);
  const editing = useRef(false);
  const restored = useRef(false);
  const restoreFocus = () => {
    if (!editing.current && !restored.current) {
      restored.current = true;
      onRestoreFocus();
    }
  };
  const label = useCallback(
    (exercise: StrengthExerciseIrV1) =>
      localizeStrengthExerciseName(exercise, locale, localeDict),
    [locale, localeDict],
  );
  const entries = useMemo(
    () =>
      strengthLibraryEntries(
        library.data ?? emptyStrengthExerciseLibrary(),
        label,
        { locale, localeDict, equipmentLabel, muscleLabel },
      ),
    [library.data, label, locale, localeDict, equipmentLabel, muscleLabel],
  );
  const select = (exercise: StrengthExerciseIrV1) => {
    // A prescription becomes a new draft, never a shared library object or plan link.
    let draft: StrengthExerciseIrV1;
    try {
      draft = parseStrengthExercisePreset(exercise);
    } catch {
      setError(t("invalidPreset"));
      return;
    }
    onSelect({ ...draft, name: label(draft) });
    editing.current = false;
    onOpenChange(false);
  };
  const closeCustom = () => {
    editing.current = false;
    onOpenChange(false);
  };
  return (
    <>
      <StrengthExercisePickerSheet
        open={!custom}
        mobile={mobile}
        title={t("chooseTitle")}
        desktopLayout="split"
        onOpenChange={(open) => {
          if (!open) editing.current = false;
          onOpenChange(open);
        }}
        onRestoreFocus={restoreFocus}
      >
        {!library.data && library.isError ? (
          <div className="w-full">
            <LoadErrorState
              onRetry={() => void library.refetch()}
              retrying={library.isFetching}
            />
          </div>
        ) : !library.data ? (
          <div role="status" className="w-full space-y-3 p-4">
            <span className="sr-only">{shared("ActivityDetail.loading")}</span>
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-48 w-full" />
          </div>
        ) : (
          <StrengthLibraryPicker
            entries={entries}
            desktop={desktop}
            query={query}
            onQueryChange={setQuery}
            filters={filters}
            onFiltersChange={setFilters}
            onSelect={select}
            onCustom={(name) => {
              setError(null);
              editing.current = true;
              setCustom({
                ...createStrengthPlanExercise(name),
                exerciseCode: `custom_${crypto.randomUUID()}`,
              });
            }}
          />
        )}
      </StrengthExercisePickerSheet>
      {custom ? (
        <StrengthExerciseEditor
          value={custom}
          mobile={mobile}
          unit={unit}
          onConfirm={select}
          onClose={closeCustom}
          onRestoreFocus={restoreFocus}
          preset={{
            pending: false,
            error,
            saveLabel: t("add"),
            backLabel: t("back"),
            onBack: () => setCustom(null),
          }}
        />
      ) : null}
    </>
  );
}
