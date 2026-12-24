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
import { getStrengthExerciseIllustrationUrl } from "@shared/strength-exercise-illustrations";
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

type PickerRowItem =
  | { kind: "header"; id: string; title: string }
  | { kind: "entry"; entry: StrengthLibraryEntry };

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

  const items: PickerRowItem[] = [];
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
      items.push({
        kind: "header",
        id: "section-personal",
        title: t("personalSection"),
      });
      for (const entry of personalEntries) items.push({ kind: "entry", entry });
    }
    if (popularEntries.length > 0) {
      items.push({
        kind: "header",
        id: "section-popular",
        title: t("popularSection"),
      });
      for (const entry of popularEntries) items.push({ kind: "entry", entry });
    }
    if (remainingEntries.length > 0) {
      items.push({
        kind: "header",
        id: "section-all",
        title: t("allExercisesSection"),
      });
      for (const entry of remainingEntries) items.push({ kind: "entry", entry });
    }
  } else {
    for (const entry of filtered) items.push({ kind: "entry", entry });
  }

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
        <ul
          role="list"
          aria-label={t("chooseTitle")}
          className="shrink-0 space-y-1 rounded-surface bg-surface p-1 pc:rounded-none pc:bg-transparent pc:p-0"
        >
          {items.map((item) => {
            if (item.kind === "header") {
              return (
                <li
                  key={item.id}
                  role="presentation"
                  data-slot="picker-section-header"
                  className="px-3 pb-1 pt-3 text-xs font-medium text-muted-foreground first:pt-1"
                >
                  {item.title}
                </li>
              );
            }
            const { entry } = item;
            const subtitleParts: string[] = [];
            if (entry.personal) subtitleParts.push(t("personalPreset"));
            if (entry.primaryMuscle) {
              subtitleParts.push(muscleLabel(entry.primaryMuscle));
            }
            if (entry.equipment !== "unspecified") {
              subtitleParts.push(equipmentLabel(entry.equipment));
            }
            subtitleParts.push(
              !entry.personal && entry.builtin
                ? t("sets", { count: entry.builtin.defaultSets })
                : entry.exercise.setGroups.length
                  ? t("sets", {
                      count: entry.exercise.setGroups.reduce(
                        (sum, group) => sum + group.setCount,
                        0,
                      ),
                    })
                  : t("nameOnly"),
            );
            return (
              <li key={entry.id}>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-auto min-h-14 w-full justify-between gap-3 rounded-control px-3 py-2 text-start hover:bg-surface pc:min-h-0 pc:py-2 pc:hover:bg-surface"
                  aria-label={entry.label}
                  onClick={() => onSelect(entry.exercise)}
                >
                  <span className="flex min-w-0 flex-1 items-center gap-3">
                    <MuscleAnatomyIcon
                      mode="badge"
                      primaryMuscle={entry.primaryMuscle}
                      secondaryMuscles={entry.secondaryMuscles}
                      imageUrl={getStrengthExerciseIllustrationUrl(
                        entry.builtin?.id,
                        "thumb",
                      )}
                      className="size-11"
                    />
                    <span className="flex min-w-0 flex-1 flex-col gap-1 whitespace-normal">
                      <span className="font-medium text-foreground">
                        {entry.label}
                      </span>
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
              </li>
            );
          })}
        </ul>
        {!filtered.length ? (
          <p
            role="status"
            className="py-4 text-center text-sm text-muted-foreground"
          >
            {t("noResults")}
          </p>
        ) : null}
      </div>
    </div>
  );
}
