"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import {
  Add01Icon,
  Delete02Icon,
  Search01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  emptyStrengthExerciseLibrary,
  parseStrengthExercisePreset,
} from "@shared/strength-exercise-library";
import type { StrengthExerciseIrV1 } from "@shared/strength-workout-ir";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { LoadErrorState } from "@/components/ui/load-error-state";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { sectionHeaderClassName } from "@/components/ui/section-header";
import { StrengthExercisePickerSheet } from "@/components/activities/strength-exercise-picker-sheet";
import { StrengthExerciseEditor } from "@/components/plan/strength-exercise-editor";
import { useStrengthExerciseLibrary } from "@/hooks/use-strength-exercise-library";
import { useSetPageTitle } from "@/hooks/useSetPageTitle";
import { useIsMobile, usePcViewport } from "@/hooks/use-mobile";
import { findBuiltInStrengthExercise } from "@shared/strength-exercise-catalog";
import { getStrengthExerciseIllustrationUrl } from "@shared/strength-exercise-illustrations";
import { localizeStrengthExerciseName } from "@shared/strength-exercise-localization";
import { useStrengthExerciseLocaleDict } from "@/hooks/use-strength-exercise-locale-dict";
import {
  EMPTY_STRENGTH_LIBRARY_FILTERS,
  filterStrengthLibraryEntries,
  strengthLibraryEntries,
  type StrengthLibraryFilters,
} from "@/lib/strength-exercise-library";
import { useStore } from "@/lib/store";
import { MuscleAnatomyIcon } from "./muscle-anatomy-icon";
import { StrengthLibraryPicker } from "./strength-library-picker";
import { StrengthLibraryFilterControls } from "./strength-library-filters";
import { useStrengthLibraryLabels } from "./strength-library-labels";
import { StrengthLibraryTable } from "./strength-library-table";

export function StrengthExerciseLibraryPage() {
  const library = useStrengthExerciseLibrary();
  return (
    <StrengthLibraryWorkspace
      key={library.ownerId ?? "pending"}
      library={library}
    />
  );
}

function StrengthLibraryWorkspace({
  library,
}: {
  library: ReturnType<typeof useStrengthExerciseLibrary>;
}) {
  const t = useTranslations("StrengthLibrary");
  const locale = useLocale();
  const localeDict = useStrengthExerciseLocaleDict(locale);
  const { equipmentLabel, muscleLabel } = useStrengthLibraryLabels();
  const exerciseLabel = useCallback(
    (exercise: StrengthExerciseIrV1) =>
      localizeStrengthExerciseName(exercise, locale, localeDict),
    [locale, localeDict],
  );
  const mobile = useIsMobile();
  const desktop = usePcViewport() === true;
  const unit =
    useStore((state) => state.systemUnit) === "imperial" ? "LB" : "KG";
  const [query, setQuery] = useState("");
  const [chooserQuery, setChooserQuery] = useState("");
  const [filters, setFilters] = useState<StrengthLibraryFilters>(
    EMPTY_STRENGTH_LIBRARY_FILTERS,
  );
  const [chooserFilters, setChooserFilters] = useState<StrengthLibraryFilters>(
    EMPTY_STRENGTH_LIBRARY_FILTERS,
  );
  const [choosing, setChoosing] = useState(false);
  const [editing, setEditing] = useState<{
    exercise: StrengthExerciseIrV1;
    fromChooser: boolean;
  } | null>(null);
  const [removing, setRemoving] = useState<StrengthExerciseIrV1 | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const removeButton = useRef<HTMLButtonElement | null>(null);
  const restoreButton = useRef<HTMLButtonElement | null>(null);
  const nextOverlay = useRef<"choose" | "edit" | null>(null);
  useSetPageTitle(t("title"));
  const entries = useMemo(
    () =>
      strengthLibraryEntries(
        library.data ?? emptyStrengthExerciseLibrary(),
        exerciseLabel,
        { locale, localeDict, equipmentLabel, muscleLabel },
      ),
    [library.data, exerciseLabel, locale, localeDict, equipmentLabel, muscleLabel],
  );
  const editorBuiltin = editing
    ? findBuiltInStrengthExercise(editing.exercise)
    : null;
  const personal = entries.filter((entry) => entry.personal);
  const filtered = filterStrengthLibraryEntries(personal, query, filters);
  const openChooser = () => {
    setError(null);
    setChooserQuery("");
    setChooserFilters(EMPTY_STRENGTH_LIBRARY_FILTERS);
    nextOverlay.current = "choose";
    restoreButton.current = addButton.current;
    setChoosing(true);
  };
  const openEditor = (exercise: StrengthExerciseIrV1, fromChooser: boolean) => {
    setError(null);
    nextOverlay.current = "edit";
    setEditing({
      exercise: { ...exercise, name: exerciseLabel(exercise) },
      fromChooser,
    });
    setChoosing(false);
  };
  const closeEditor = () => {
    if (busy.current) return;
    nextOverlay.current = null;
    setEditing(null);
    setError(null);
  };
  const restoreFocus = () => {
    if (!nextOverlay.current)
      (restoreButton.current?.isConnected
        ? restoreButton.current
        : addButton.current
      )?.focus({ preventScroll: true });
  };
  const save = async (exercise: StrengthExerciseIrV1) => {
    if (busy.current) return;
    setError(null);
    let preset: StrengthExerciseIrV1;
    try {
      preset = parseStrengthExercisePreset(exercise);
    } catch {
      setError(t("invalidPreset"));
      return;
    }
    if (
      entries.some(
        (entry) =>
          entry.id !== preset.exerciseCode &&
          entry.label.trim().toLowerCase() === preset.name.trim().toLowerCase(),
      )
    ) {
      setError(t("duplicate"));
      return;
    }
    busy.current = true;
    try {
      await library.change({
        id: crypto.randomUUID(),
        kind: "SAVE",
        exercise: preset,
      });
      nextOverlay.current = null;
      setEditing(null);
      setQuery("");
      setFilters(EMPTY_STRENGTH_LIBRARY_FILTERS);
      toast.success(t("saved"));
    } catch {
      setError(t("saveError"));
    } finally {
      busy.current = false;
    }
  };
  const remove = async () => {
    if (!removing?.exerciseCode || busy.current) return;
    busy.current = true;
    setError(null);
    try {
      await library.change({
        id: crypto.randomUUID(),
        kind: "REMOVE",
        exerciseId: removing.exerciseCode,
      });
      setRemoving(null);
      toast.success(t("removed"));
    } catch {
      setError(t("saveError"));
    } finally {
      busy.current = false;
    }
  };
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col pb-8">
      <header className={sectionHeaderClassName}>
        <div className="flex min-w-0 items-baseline gap-3">
          <h1 className="text-base font-semibold">{t("title")}</h1>
          {personal.length ? (
            <span
              role="status"
              className="hidden text-xs text-muted-foreground pc:block"
            >
              {t("filters.results", { count: filtered.length })}
            </span>
          ) : null}
        </div>
        <Button
          ref={addButton}
          type="button"
          disabled={!library.data || library.saving}
          onClick={openChooser}
        >
          <HugeIcon icon={Add01Icon} aria-hidden="true" />
          {t("add")}
        </Button>
      </header>
      {library.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : library.error ? (
        <LoadErrorState
          compact
          onRetry={() => void library.refetch()}
          retrying={library.isFetching}
        />
      ) : !personal.length ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("emptyTitle")}</CardTitle>
            <CardDescription>{t("emptyDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button type="button" variant="outline" onClick={openChooser}>
              <HugeIcon icon={Add01Icon} aria-hidden="true" />
              {t("add")}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          <search className="flex max-w-lg flex-col gap-3 pc:max-w-none pc:flex-row pc:items-end">
            <Field className="pc:min-w-0 pc:flex-1">
              <FieldLabel
                htmlFor="personal-exercise-search"
                className="sr-only"
              >
                {t("searchPersonal")}
              </FieldLabel>
              <InputGroup className="pc:h-8 pc:min-h-8">
                <InputGroupInput
                  id="personal-exercise-search"
                  name="personalExerciseSearch"
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t("searchPersonal")}
                  autoComplete="off"
                  maxLength={200}
                />
                <InputGroupAddon>
                  <HugeIcon icon={Search01Icon} aria-hidden="true" />
                </InputGroupAddon>
              </InputGroup>
            </Field>
            <StrengthLibraryFilterControls
              value={filters}
              onChange={setFilters}
              count={filtered.length}
              desktopLayout="toolbar"
            />
          </search>
          {desktop ? (
            <StrengthLibraryTable
              entries={filtered}
              saving={library.saving}
              onEdit={(exercise, trigger) => {
                restoreButton.current = trigger;
                openEditor(exercise, false);
              }}
              onRemove={(exercise, trigger) => {
                removeButton.current = trigger;
                setError(null);
                setRemoving(exercise);
              }}
            />
          ) : (
            <ul
              aria-label={t("title")}
              className="space-y-1 overflow-hidden rounded-surface bg-surface p-1"
            >
              {filtered.map((entry) => (
                <li
                  key={entry.id}
                  className="flex items-center gap-2 px-3 py-2"
                >
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-auto min-h-12 min-w-0 flex-1 justify-start text-start"
                    onClick={(event) => {
                      restoreButton.current = event.currentTarget;
                      openEditor(entry.exercise, false);
                    }}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <MuscleAnatomyIcon
                        mode="badge"
                        primaryMuscle={entry.primaryMuscle}
                        secondaryMuscles={entry.secondaryMuscles}
                        imageUrl={getStrengthExerciseIllustrationUrl(
                          entry.builtin?.id,
                          "thumb",
                        )}
                      />
                      <span className="flex min-w-0 flex-col gap-1 whitespace-normal">
                        <span>{entry.label}</span>
                        <span className="text-xs text-muted-foreground">
                          {entry.exercise.setGroups.length
                            ? t("sets", {
                                count: entry.exercise.setGroups.reduce(
                                  (total, group) => total + group.setCount,
                                  0,
                                ),
                              })
                            : t("nameOnly")}
                        </span>
                      </span>
                    </span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("deleteNamed", { name: entry.label })}
                    disabled={library.saving}
                    onClick={(event) => {
                      removeButton.current = event.currentTarget;
                      setError(null);
                      setRemoving({ ...entry.exercise, name: entry.label });
                    }}
                  >
                    <HugeIcon icon={Delete02Icon} aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {!filtered.length && !desktop ? (
            <p
              role="status"
              className="py-8 text-center text-sm text-muted-foreground"
            >
              {t("noResults")}
            </p>
          ) : null}
        </div>
      )}
      <StrengthExercisePickerSheet
        open={choosing}
        mobile={mobile}
        nested={false}
        desktopLayout="split"
        title={t("chooseTitle")}
        onOpenChange={(open) => {
          setChoosing(open);
          if (!open) nextOverlay.current = null;
        }}
        onRestoreFocus={restoreFocus}
      >
        <StrengthLibraryPicker
          entries={entries}
          desktop={desktop}
          query={chooserQuery}
          onQueryChange={setChooserQuery}
          filters={chooserFilters}
          onFiltersChange={setChooserFilters}
          onSelect={(exercise) => openEditor(exercise, true)}
          onCustom={(name) =>
            openEditor(
              {
                exerciseCode: `custom_${crypto.randomUUID()}`,
                name,
                setGroups: [],
              },
              true,
            )
          }
        />
      </StrengthExercisePickerSheet>
      {editing ? (
        <StrengthExerciseEditor
          key={editing.exercise.exerciseCode}
          value={editing.exercise}
          mobile={mobile}
          unit={unit}
          onClose={closeEditor}
          onConfirm={(exercise) => void save(exercise)}
          onRestoreFocus={restoreFocus}
          preset={{
            pending: library.saving,
            error,
            saveLabel: t("save"),
            referenceLabel: t("reference"),
            reference: editorBuiltin
              ? `${editorBuiltin.defaultSets} × ${editorBuiltin.defaultRepsOrDuration} · RPE ${editorBuiltin.defaultRpe} · ${editorBuiltin.defaultRestSeconds}s`
              : undefined,
            hint:
              editorBuiltin && !editing.exercise.setGroups.length
                ? t("unsupported")
                : undefined,
            backLabel: t("back"),
            onBack: editing.fromChooser
              ? () => {
                  if (busy.current) return;
                  nextOverlay.current = "choose";
                  setEditing(null);
                  setError(null);
                  setChoosing(true);
                }
              : undefined,
          }}
        />
      ) : null}
      <AlertDialog
        open={Boolean(removing)}
        onOpenChange={(open) => {
          if (!open && !busy.current) {
            setRemoving(null);
            setError(null);
          }
        }}
      >
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            (removeButton.current?.isConnected
              ? removeButton.current
              : addButton.current
            )?.focus({ preventScroll: true });
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("deleteDescription", { name: removing?.name ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error && removing ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={library.saving}>
              {t("cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={library.saving}
              onClick={(event) => {
                event.preventDefault();
                void remove();
              }}
            >
              {t("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
