"use client";

import { useCallback, useId, useMemo, useRef, useState } from "react";
import {
  Add01Icon,
  ArrowRight01Icon,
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
import type {
  StrengthExerciseIrV1,
  StrengthSetGroupIrV1,
} from "@shared/strength-workout-ir";
import { Button } from "@/components/ui/button";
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
import { StrengthExerciseEditor } from "@/components/plan/strength-exercise-editor";
import { useStrengthExerciseLibrary } from "@/hooks/use-strength-exercise-library";
import { useSetPageTitle } from "@/hooks/useSetPageTitle";
import { useIsMobile, usePcViewport } from "@/hooks/use-mobile";
import { getStrengthExerciseIllustrationUrl } from "@deployment/exercise-illustrations";
import { localizeStrengthExerciseName } from "@shared/strength-exercise-localization";
import { useStrengthExerciseLocaleDict } from "@/hooks/use-strength-exercise-locale-dict";
import {
  EMPTY_STRENGTH_LIBRARY_FILTERS,
  filterStrengthLibraryEntries,
  isStrengthLibraryUnfiltered,
  strengthLibraryEntries,
  type StrengthLibraryEntry,
  type StrengthLibraryFilters,
} from "@/lib/strength-exercise-library";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { MuscleAnatomyIcon } from "./muscle-anatomy-icon";
import { StrengthLibraryFilterControls } from "./strength-library-filters";
import { useStrengthLibraryLabels } from "./strength-library-labels";
import { StrengthLibraryTable } from "./strength-library-table";

function createInitialDefaultSetGroup(
  exercise: StrengthExerciseIrV1,
  unit: "KG" | "LB",
): StrengthSetGroupIrV1 {
  const firstPrescription = exercise.setGroups[0]?.prescription;
  return {
    setType: "WORK",
    setCount: 1,
    prescription:
      firstPrescription?.kind === "TIME"
        ? {
            kind: "TIME",
            durationSeconds: firstPrescription.durationSeconds,
          }
        : { kind: "REPS", repsMin: 8, repsMax: 12, amrap: false },
    load: { kind: "ABSOLUTE", value: 0, unit },
    restSeconds: 90,
  };
}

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
  const mobile = useIsMobile() === true;
  const desktop = usePcViewport() === true;
  const unit =
    useStore((state) => state.systemUnit) === "imperial" ? "LB" : "KG";
  const catalogSearchId = useId();
  const personalSearchId = useId();
  const [personalQuery, setPersonalQuery] = useState("");
  const [catalogQuery, setCatalogQuery] = useState("");
  const [catalogFilters, setCatalogFilters] = useState<StrengthLibraryFilters>(
    EMPTY_STRENGTH_LIBRARY_FILTERS,
  );
  const [mobileTabChoice, setMobileTabChoice] = useState<
    "personal" | "catalog" | null
  >(null);
  const [editing, setEditing] = useState<StrengthExerciseIrV1 | null>(null);
  const [removing, setRemoving] = useState<StrengthExerciseIrV1 | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const removeButton = useRef<HTMLButtonElement | null>(null);
  const restoreButton = useRef<HTMLButtonElement | null>(null);
  useSetPageTitle(t("title"));

  const allEntries = useMemo(
    () =>
      strengthLibraryEntries(
        library.data ?? emptyStrengthExerciseLibrary(),
        exerciseLabel,
        { locale, localeDict, equipmentLabel, muscleLabel },
      ),
    [
      library.data,
      exerciseLabel,
      locale,
      localeDict,
      equipmentLabel,
      muscleLabel,
    ],
  );

  const personal = useMemo(
    () => allEntries.filter((entry) => entry.personal),
    [allEntries],
  );
  const personalIds = useMemo(
    () => new Set(personal.map((entry) => entry.id)),
    [personal],
  );
  const filteredPersonal = useMemo(
    () =>
      filterStrengthLibraryEntries(
        personal,
        personalQuery,
        EMPTY_STRENGTH_LIBRARY_FILTERS,
      ),
    [personal, personalQuery],
  );

  // Right-side catalog lists all built-in exercises (ordered by popularRank then localized name).
  const catalogEntries = useMemo(
    () =>
      allEntries
        .filter((entry) => entry.builtin != null)
        .sort(
          (a, b) =>
            (a.popularRank ?? Number.MAX_SAFE_INTEGER) -
              (b.popularRank ?? Number.MAX_SAFE_INTEGER) ||
            a.label.localeCompare(b.label, locale),
        ),
    [allEntries, locale],
  );
  const filteredCatalog = useMemo(
    () =>
      filterStrengthLibraryEntries(
        catalogEntries,
        catalogQuery,
        catalogFilters,
      ),
    [catalogEntries, catalogQuery, catalogFilters],
  );
  const catalogUnfiltered = isStrengthLibraryUnfiltered(
    catalogQuery,
    catalogFilters,
  );
  const normalizedCatalogQuery = catalogQuery.trim().toLowerCase();
  const exactCatalogMatch = allEntries.some(
    (entry) =>
      entry.label.trim().toLowerCase() === normalizedCatalogQuery ||
      entry.id === normalizedCatalogQuery,
  );

  const activeMobileTab: "personal" | "catalog" =
    mobileTabChoice ?? (personal.length > 0 ? "personal" : "catalog");

  const openEditorForEntry = (
    entry: StrengthLibraryEntry,
    trigger: HTMLButtonElement | null,
  ) => {
    restoreButton.current = trigger;
    setError(null);
    const draftExercise: StrengthExerciseIrV1 = entry.personal
      ? { ...entry.exercise, name: entry.label }
      : {
          exerciseCode: entry.exercise.exerciseCode,
          name: entry.label,
          equipmentCode: entry.exercise.equipmentCode,
          setGroups: [createInitialDefaultSetGroup(entry.exercise, unit)],
        };
    setEditing(draftExercise);
  };

  const openCustomEditor = (name: string) => {
    setError(null);
    setEditing({
      exerciseCode: `custom_${crypto.randomUUID()}`,
      name,
      setGroups: [],
    });
  };

  const closeEditor = () => {
    if (busy.current) return;
    setEditing(null);
    setError(null);
  };

  const restoreFocus = () => {
    if (restoreButton.current?.isConnected) {
      restoreButton.current.focus({ preventScroll: true });
    }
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
      allEntries.some(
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
      setEditing(null);
      setPersonalQuery("");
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

  const catalogSections = useMemo(() => {
    if (!filteredCatalog.length) return [];
    if (!catalogUnfiltered) {
      return [{ id: "filtered", title: undefined, entries: filteredCatalog }];
    }
    const popular = filteredCatalog.filter(
      (entry) => entry.popularRank != null && entry.popularRank <= 20,
    );
    const remaining = filteredCatalog.filter(
      (entry) => entry.popularRank == null || entry.popularRank > 20,
    );
    const groups: {
      id: string;
      title?: string;
      entries: readonly StrengthLibraryEntry[];
    }[] = [];
    if (popular.length > 0) {
      groups.push({
        id: "popular",
        title: t("popularSection"),
        entries: popular,
      });
    }
    if (remaining.length > 0) {
      groups.push({
        id: "all",
        title: t("allExercisesSection"),
        entries: remaining,
      });
    }
    return groups;
  }, [filteredCatalog, catalogUnfiltered, t]);

  const renderCatalogRow = (entry: StrengthLibraryEntry) => {
    const subtitleParts: string[] = [];
    if (entry.primaryMuscle) {
      subtitleParts.push(muscleLabel(entry.primaryMuscle));
    }
    if (entry.equipment !== "unspecified") {
      subtitleParts.push(equipmentLabel(entry.equipment));
    }
    const hasPersonalPreset = personalIds.has(entry.id);

    return (
      <Button
        type="button"
        variant="ghost"
        className="h-auto min-h-14 w-full justify-between gap-3 rounded-control px-3 py-2 text-start hover:bg-card pc:min-h-0 pc:py-2 pc:hover:bg-card"
        aria-label={entry.label}
        onClick={(event) => openEditorForEntry(entry, event.currentTarget)}
      >
        <span className="flex min-w-0 flex-1 items-center gap-3">
          <MuscleAnatomyIcon
            mode="badge"
            onSurface
            primaryMuscle={entry.primaryMuscle}
            secondaryMuscles={entry.secondaryMuscles}
            imageUrl={getStrengthExerciseIllustrationUrl(
              entry.builtin?.id,
              "thumb",
            )}
            className="size-11"
          />
          <span className="flex min-w-0 flex-1 flex-col gap-1 whitespace-normal">
            <span className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="font-medium text-foreground">{entry.label}</span>
              {hasPersonalPreset ? (
                <span className="shrink-0 rounded-badge bg-card px-2 py-0 text-xs font-medium text-muted-foreground">
                  {t("presetSavedBadge")}
                </span>
              ) : null}
            </span>
            {subtitleParts.length > 0 ? (
              <span className="truncate text-xs font-normal text-muted-foreground">
                {subtitleParts.join(" · ")}
              </span>
            ) : null}
          </span>
        </span>
        <HugeIcon
          icon={ArrowRight01Icon}
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground"
        />
      </Button>
    );
  };

  const personalEmptyState = (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-surface bg-surface px-6 py-12 text-center">
      <h3 className="text-sm font-semibold text-foreground">
        {t("emptyTitle")}
      </h3>
      <p className="max-w-sm text-xs text-muted-foreground">
        {desktop ? t("emptyGuide") : t("emptyGuideMobile")}
      </p>
    </div>
  );

  const personalPane = (
    <section
      aria-label={t("personalSection")}
      data-slot="library-personal-pane"
      className="flex min-h-0 min-w-0 flex-col gap-3 pc:rounded-card pc:bg-card pc:p-4 pc:shadow-card"
    >
      <div className="flex shrink-0 flex-col gap-3">
        <div className="hidden h-5 items-baseline justify-between gap-2 pc:flex">
          <h2 className="m-0 text-sm font-semibold leading-5 text-foreground">
            {t("personalSection")}
          </h2>
          <span
            role="status"
            className="shrink-0 whitespace-nowrap text-xs leading-5 tabular-nums text-muted-foreground"
          >
            {t("filters.results", { count: filteredPersonal.length })}
          </span>
        </div>
        {personal.length > 0 ? (
          <search>
            <Field>
              <FieldLabel htmlFor={personalSearchId} className="sr-only">
                {t("searchPersonal")}
              </FieldLabel>
              <InputGroup className="h-11 pc:h-9">
                <InputGroupInput
                  id={personalSearchId}
                  name="personalExerciseSearch"
                  type="search"
                  value={personalQuery}
                  onChange={(event) => setPersonalQuery(event.target.value)}
                  placeholder={t("searchPersonal")}
                  autoComplete="off"
                  maxLength={200}
                />
                <InputGroupAddon>
                  <HugeIcon icon={Search01Icon} aria-hidden="true" />
                </InputGroupAddon>
              </InputGroup>
            </Field>
          </search>
        ) : null}
      </div>
      <div className="flex min-h-0 flex-1 flex-col pc:overflow-y-auto pc:overscroll-contain">
        {!personal.length ? (
          personalEmptyState
        ) : desktop ? (
          <StrengthLibraryTable
            entries={filteredPersonal}
            saving={library.saving}
            embedded
            onEdit={(exercise, trigger) => {
              restoreButton.current = trigger;
              setError(null);
              setEditing({ ...exercise, name: exerciseLabel(exercise) });
            }}
            onRemove={(exercise, trigger) => {
              removeButton.current = trigger;
              setError(null);
              setRemoving(exercise);
            }}
          />
        ) : (
          <>
            <ul
              aria-label={t("title")}
              className="space-y-1 overflow-hidden rounded-surface bg-surface p-1"
            >
              {filteredPersonal.map((entry) => (
                <li
                  key={entry.id}
                  className="flex items-center gap-2 px-2 py-1"
                >
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-auto min-h-12 min-w-0 flex-1 justify-start rounded-control px-2 py-2 text-start hover:bg-card"
                    onClick={(event) => {
                      restoreButton.current = event.currentTarget;
                      setError(null);
                      setEditing({
                        ...entry.exercise,
                        name: entry.label,
                      });
                    }}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <MuscleAnatomyIcon
                        mode="badge"
                        onSurface
                        primaryMuscle={entry.primaryMuscle}
                        secondaryMuscles={entry.secondaryMuscles}
                        imageUrl={getStrengthExerciseIllustrationUrl(
                          entry.builtin?.id,
                          "thumb",
                        )}
                      />
                      <span className="flex min-w-0 flex-col gap-1 whitespace-normal">
                        <span className="font-medium text-foreground">
                          {entry.label}
                        </span>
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
            {!filteredPersonal.length ? (
              <p
                role="status"
                className="py-8 text-center text-sm text-muted-foreground"
              >
                {t("noResults")}
              </p>
            ) : null}
          </>
        )}
      </div>
    </section>
  );

  const catalogPane = (
    <section
      aria-label={t("allExercisesSection")}
      data-slot="library-catalog-pane"
      className="flex min-h-0 min-w-0 flex-col gap-3 pc:rounded-card pc:bg-card pc:p-4 pc:shadow-card"
    >
      <div className="flex shrink-0 flex-col gap-3">
        <div className="hidden h-5 items-baseline justify-between gap-2 pc:flex">
          <h2 className="m-0 text-sm font-semibold leading-5 text-foreground">
            {t("allExercisesSection")}
          </h2>
          <span
            role="status"
            className="shrink-0 whitespace-nowrap text-xs leading-5 tabular-nums text-muted-foreground"
          >
            {t("filters.results", { count: filteredCatalog.length })}
          </span>
        </div>
        <search className="flex flex-col gap-3">
          <Field>
            <FieldLabel htmlFor={catalogSearchId} className="sr-only">
              {t("searchCatalog")}
            </FieldLabel>
            <InputGroup className="h-11 pc:h-9">
              <InputGroupInput
                id={catalogSearchId}
                name="catalogExerciseSearch"
                type="search"
                value={catalogQuery}
                onChange={(event) => setCatalogQuery(event.target.value)}
                placeholder={t("searchCatalog")}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={200}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    !event.nativeEvent.isComposing &&
                    event.keyCode !== 229
                  ) {
                    event.preventDefault();
                    if (filteredCatalog.length === 1) {
                      openEditorForEntry(filteredCatalog[0], null);
                    } else if (normalizedCatalogQuery && !exactCatalogMatch) {
                      openCustomEditor(catalogQuery.trim());
                    }
                  }
                }}
              />
              <InputGroupAddon>
                <HugeIcon icon={Search01Icon} aria-hidden="true" />
              </InputGroupAddon>
            </InputGroup>
          </Field>
          <StrengthLibraryFilterControls
            value={catalogFilters}
            onChange={setCatalogFilters}
            count={desktop ? undefined : filteredCatalog.length}
            desktopLayout="grid"
          />
          {normalizedCatalogQuery && !exactCatalogMatch ? (
            <Button
              type="button"
              variant="secondary"
              size={desktop ? "sm" : "dialog-action"}
              className="w-full justify-start px-3"
              onClick={() => openCustomEditor(catalogQuery.trim())}
            >
              <HugeIcon icon={Add01Icon} aria-hidden="true" />
              {t("custom")}
            </Button>
          ) : null}
        </search>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 pc:overflow-y-auto pc:overscroll-contain">
        {catalogSections.length > 0 ? (
          catalogUnfiltered ? (
            <div
              role="list"
              aria-label={t("allExercisesSection")}
              className="flex shrink-0 flex-col gap-4"
            >
              {catalogSections.map((section) => (
                <div
                  key={section.id}
                  data-slot="catalog-section"
                  className="flex flex-col gap-2"
                >
                  {section.title ? (
                    <h3
                      data-slot="catalog-section-header"
                      className="px-2 text-xs font-medium text-muted-foreground"
                    >
                      {section.title}
                    </h3>
                  ) : null}
                  <div
                    data-slot="catalog-section-group"
                    className="space-y-1 rounded-surface bg-surface p-1 pc:p-2"
                  >
                    {section.entries.map((entry) => (
                      <div key={entry.id} role="listitem">
                        {renderCatalogRow(entry)}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <ul
              role="list"
              aria-label={t("allExercisesSection")}
              data-slot="catalog-section-group"
              className="shrink-0 space-y-1 rounded-surface bg-surface p-1 pc:p-2"
            >
              {catalogSections[0].entries.map((entry) => (
                <li key={entry.id}>{renderCatalogRow(entry)}</li>
              ))}
            </ul>
          )
        ) : (
          <p
            role="status"
            className="py-8 text-center text-sm text-muted-foreground"
          >
            {t("noResults")}
          </p>
        )}
      </div>
    </section>
  );

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col pb-6 pc:h-[calc(100dvh-5.5rem)] pc:min-h-[32rem] pc:overflow-hidden pc:pb-2">
      <header className={cn(sectionHeaderClassName, "shrink-0")}>
        <h1 className="text-base font-semibold">{t("title")}</h1>
      </header>
      {library.isPending ? (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 pc:grid-cols-[minmax(0,1fr)_360px]">
          <Skeleton className="h-64 w-full pc:h-full" />
          <Skeleton className="hidden h-full w-full pc:block" />
        </div>
      ) : library.error ? (
        <LoadErrorState
          compact
          onRetry={() => void library.refetch()}
          retrying={library.isFetching}
        />
      ) : desktop ? (
        <div
          data-slot="exercise-library-split"
          className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_360px] gap-4 overflow-hidden"
        >
          {personalPane}
          {catalogPane}
        </div>
      ) : (
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div
            role="tablist"
            aria-label={t("title")}
            className="grid shrink-0 grid-cols-2 gap-1 rounded-surface bg-surface p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeMobileTab === "personal"}
              onClick={() => setMobileTabChoice("personal")}
              className={cn(
                "min-h-10 rounded-control px-3 py-2 text-xs font-medium transition-colors",
                activeMobileTab === "personal"
                  ? "bg-card text-foreground shadow-card"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t("personalSection")} ({personal.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeMobileTab === "catalog"}
              onClick={() => setMobileTabChoice("catalog")}
              className={cn(
                "min-h-10 rounded-control px-3 py-2 text-xs font-medium transition-colors",
                activeMobileTab === "catalog"
                  ? "bg-card text-foreground shadow-card"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t("allExercisesSection")} ({catalogEntries.length})
            </button>
          </div>
          {activeMobileTab === "personal" ? personalPane : catalogPane}
        </div>
      )}
      {editing ? (
        <StrengthExerciseEditor
          key={editing.exerciseCode}
          value={editing}
          mobile={mobile}
          unit={unit}
          onClose={closeEditor}
          onConfirm={(exercise) => void save(exercise)}
          onRestoreFocus={restoreFocus}
          preset={{
            pending: library.saving,
            error,
            saveLabel: t("save"),
            backLabel: t("back"),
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
            if (removeButton.current?.isConnected) {
              removeButton.current.focus({ preventScroll: true });
            }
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
