"use client";

import { useId } from "react";
import {
  Add01Icon,
  ArrowRight01Icon,
  Search01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import type { StrengthExerciseIrV1 } from "@shared/strength-workout-ir";
import { getStrengthExerciseIllustrationUrl } from "@deployment/exercise-illustrations";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  filterStrengthLibraryEntries,
  isStrengthLibraryUnfiltered,
  type StrengthLibraryEntry,
  type StrengthLibraryFilters,
} from "@/lib/strength-exercise-library";
import { MuscleAnatomyIcon } from "./muscle-anatomy-icon";
import { StrengthLibraryFilterControls } from "./strength-library-filters";
import { useStrengthLibraryLabels } from "./strength-library-labels";

type PickerSection = {
  id: string;
  title?: string;
  entries: readonly StrengthLibraryEntry[];
};

export function StrengthLibraryPicker({
  entries,
  desktop,
  query,
  onQueryChange,
  filters,
  onFiltersChange,
  onSelect,
  onCustom,
}: {
  entries: readonly StrengthLibraryEntry[];
  desktop: boolean;
  query: string;
  onQueryChange: (query: string) => void;
  filters: StrengthLibraryFilters;
  onFiltersChange: (filters: StrengthLibraryFilters) => void;
  onSelect: (exercise: StrengthExerciseIrV1) => void;
  onCustom: (name: string) => void;
}) {
  const t = useTranslations("StrengthLibrary");
  const { muscleLabel, equipmentLabel } = useStrengthLibraryLabels();
  const searchId = useId();
  const normalized = query.trim().toLowerCase();
  const filtered = filterStrengthLibraryEntries(entries, query, filters);
  const unfiltered = isStrengthLibraryUnfiltered(query, filters);
  const exact = entries.some(
    (entry) =>
      entry.label.trim().toLowerCase() === normalized ||
      entry.id === normalized,
  );

  const sections: PickerSection[] = [];
  if (unfiltered && filtered.length > 0) {
    const personalEntries = filtered.filter((entry) => entry.personal);
    const popularEntries = filtered.filter(
      (entry) =>
        !entry.personal &&
        entry.popularRank != null &&
        entry.popularRank <= 20,
    );
    const remainingEntries = filtered.filter(
      (entry) =>
        !entry.personal &&
        (entry.popularRank == null || entry.popularRank > 20),
    );

    if (personalEntries.length > 0) {
      sections.push({
        id: "section-personal",
        title: t("personalSection"),
        entries: personalEntries,
      });
    }
    if (popularEntries.length > 0) {
      sections.push({
        id: "section-popular",
        title: t("popularSection"),
        entries: popularEntries,
      });
    }
    if (remainingEntries.length > 0) {
      sections.push({
        id: "section-all",
        title: t("allExercisesSection"),
        entries: remainingEntries,
      });
    }
  } else if (filtered.length > 0) {
    sections.push({
      id: "section-filtered",
      entries: filtered,
    });
  }

  const renderEntryButton = (entry: StrengthLibraryEntry) => {
    const subtitleParts: string[] = [];
    if (entry.personal) subtitleParts.push(t("personalPreset"));
    if (entry.primaryMuscle) {
      subtitleParts.push(muscleLabel(entry.primaryMuscle));
    }
    if (entry.equipment !== "unspecified") {
      subtitleParts.push(equipmentLabel(entry.equipment));
    }
    if (entry.personal) {
      subtitleParts.push(
        entry.exercise.setGroups.length
          ? t("sets", {
              count: entry.exercise.setGroups.reduce(
                (sum, group) => sum + group.setCount,
                0,
              ),
            })
          : t("nameOnly"),
      );
    }

    return (
      <Button
        type="button"
        variant="ghost"
        className="h-auto min-h-14 w-full justify-between gap-3 rounded-control px-3 py-2 text-start hover:bg-card pc:min-h-0 pc:py-2 pc:hover:bg-card"
        aria-label={entry.label}
        onClick={() => onSelect(entry.exercise)}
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
            <span className="font-medium text-foreground">{entry.label}</span>
            <span className="truncate text-xs font-normal text-muted-foreground">
              {subtitleParts.join(" · ")}
            </span>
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

  const customAction = (
    <Button
      type="button"
      variant="secondary"
      size={desktop ? "sm" : "dialog-action"}
      className={
        desktop
          ? "w-full shrink-0 justify-start px-3"
          : "w-full shrink-0 justify-start sm:h-11 sm:min-h-11 sm:text-base"
      }
      onClick={() => onCustom(query.trim())}
    >
      <HugeIcon icon={Add01Icon} aria-hidden="true" />
      {t("custom")}
    </Button>
  );

  return (
    <div className="flex min-w-0 flex-col gap-3 pc:grid pc:min-h-0 pc:flex-1 pc:grid-cols-[240px_minmax(0,1fr)] pc:grid-rows-[minmax(0,1fr)] pc:gap-0">
      <div className="pc:flex pc:min-h-0 pc:flex-col pc:bg-surface">
        <search className="flex flex-col gap-3 pc:min-h-0 pc:flex-1 pc:overflow-y-auto pc:overscroll-contain pc:p-4">
          {!exact ? customAction : null}
          <Field>
            <FieldLabel htmlFor={searchId} className="sr-only">
              {t("searchCatalog")}
            </FieldLabel>
            <InputGroup className="h-11 shrink-0 pc:h-9 pc:bg-card! pc:hover:bg-card!">
              <InputGroupInput
                id={searchId}
                type="search"
                name="exerciseSearch"
                value={query}
                onChange={(event) => onQueryChange(event.target.value)}
                placeholder={t("searchCatalog")}
                maxLength={200}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    !event.nativeEvent.isComposing &&
                    event.keyCode !== 229
                  ) {
                    event.preventDefault();
                    if (filtered.length === 1) onSelect(filtered[0].exercise);
                    else if (normalized && !exact) onCustom(query.trim());
                  }
                }}
              />
              <InputGroupAddon>
                <HugeIcon icon={Search01Icon} aria-hidden="true" />
              </InputGroupAddon>
            </InputGroup>
          </Field>
          <StrengthLibraryFilterControls
            value={filters}
            onChange={onFiltersChange}
            count={filtered.length}
            desktopLayout="sidebar"
          />
        </search>
      </div>
      <div className="flex min-w-0 flex-col gap-3 pc:min-h-0 pc:overflow-y-auto pc:overscroll-contain pc:bg-popover pc:p-4">
        {sections.length > 0 ? (
          unfiltered ? (
            <div
              role="list"
              aria-label={t("chooseTitle")}
              className="flex shrink-0 flex-col gap-4"
            >
              {sections.map((section) => (
                <section
                  key={section.id}
                  data-slot="picker-section"
                  aria-labelledby={`${searchId}-${section.id}`}
                  className="flex flex-col gap-2"
                >
                  {section.title ? (
                    <h3
                      id={`${searchId}-${section.id}`}
                      data-slot="picker-section-header"
                      className="px-2 text-xs font-medium text-muted-foreground"
                    >
                      {section.title}
                    </h3>
                  ) : null}
                  <div
                    data-slot="picker-section-group"
                    className="space-y-1 rounded-surface bg-surface p-1 pc:p-2"
                  >
                    {section.entries.map((entry) => (
                      <div key={entry.id} role="listitem">
                        {renderEntryButton(entry)}
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <ul
              role="list"
              aria-label={t("chooseTitle")}
              data-slot="picker-section-group"
              className="shrink-0 space-y-1 rounded-surface bg-surface p-1 pc:p-2"
            >
              {sections[0].entries.map((entry) => (
                <li key={entry.id}>{renderEntryButton(entry)}</li>
              ))}
            </ul>
          )
        ) : (
          <p
            role="status"
            className="py-4 text-center text-sm text-muted-foreground"
          >
            {t("noResults")}
          </p>
        )}
      </div>
    </div>
  );
}
