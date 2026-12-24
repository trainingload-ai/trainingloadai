"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { MobileChoiceField } from "@/components/mobile-app/components/MobileChoiceField";
import { cn } from "@/lib/utils";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  EMPTY_STRENGTH_LIBRARY_FILTERS,
  STRENGTH_LIBRARY_EQUIPMENT,
  STRENGTH_MUSCLE_GROUP_SECTIONS,
  STRENGTH_MUSCLE_SECTION_KEYS,
  type StrengthLibraryBodyPart,
  type StrengthLibraryFilters,
  type StrengthMuscleGroup,
} from "@/lib/strength-exercise-library";
import { useStrengthLibraryLabels } from "./strength-library-labels";

function encodeMuscleFilter(filters: StrengthLibraryFilters): string {
  if (filters.muscleGroup && filters.muscleGroup !== "all") {
    return `muscle:${filters.muscleGroup}`;
  }
  if (filters.bodyPart !== "all") {
    return `body:${filters.bodyPart}`;
  }
  return "all";
}

function decodeMuscleFilter(
  encoded: string,
): Pick<StrengthLibraryFilters, "bodyPart" | "muscleGroup"> {
  if (encoded.startsWith("muscle:")) {
    return {
      bodyPart: "all",
      muscleGroup: encoded.slice("muscle:".length) as StrengthMuscleGroup,
    };
  }
  if (encoded.startsWith("body:")) {
    return {
      bodyPart: encoded.slice("body:".length) as StrengthLibraryBodyPart,
      muscleGroup: "all",
    };
  }
  return { bodyPart: "all", muscleGroup: "all" };
}

export function StrengthLibraryFilterControls({
  value,
  onChange,
  count,
  desktopLayout = "grid",
}: {
  desktopLayout?: "grid" | "sidebar" | "toolbar";
  value: StrengthLibraryFilters;
  onChange: (value: StrengthLibraryFilters) => void;
  count?: number;
}) {
  const t = useTranslations("StrengthLibrary.filters");
  const log = useTranslations("LogStrengthActivityDialog");
  const { bodyPartLabel, muscleLabel, equipmentLabel } =
    useStrengthLibraryLabels();
  const id = useId();
  const mobile = useIsMobile() === true;
  const encodedMuscle = encodeMuscleFilter(value);
  const hasActiveFilter =
    value.bodyPart !== "all" ||
    (value.muscleGroup != null && value.muscleGroup !== "all") ||
    value.equipment !== "all";

  const mobileMuscleOptions: { value: string; label: string }[] = [
    { value: "all", label: t("allBodyParts") },
  ];
  for (const section of STRENGTH_MUSCLE_SECTION_KEYS) {
    const muscles = STRENGTH_MUSCLE_GROUP_SECTIONS[section];
    if (muscles.length === 1) {
      mobileMuscleOptions.push({
        value: `muscle:${muscles[0]}`,
        label: muscleLabel(muscles[0]),
      });
    } else {
      mobileMuscleOptions.push({
        value: `body:${section}`,
        label: bodyPartLabel(section),
      });
      for (const muscle of muscles) {
        mobileMuscleOptions.push({
          value: `muscle:${muscle}`,
          label: muscleLabel(muscle),
        });
      }
    }
  }
  mobileMuscleOptions.push({
    value: "body:unclassified",
    label: bodyPartLabel("unclassified"),
  });

  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-2",
        desktopLayout === "toolbar" &&
          "pc:shrink-0 pc:flex-row pc:items-end pc:gap-3",
      )}
    >
      {mobile ? (
        <FieldGroup className="gap-0">
          <MobileChoiceField
            confirmLabel={log("pickerDone")}
            label={t("bodyPart")}
            value={encodedMuscle}
            options={mobileMuscleOptions}
            onChange={(next) =>
              onChange({
                ...value,
                ...decodeMuscleFilter(next),
              })
            }
          />
          <MobileChoiceField
            confirmLabel={log("pickerDone")}
            label={t("equipmentLabel")}
            value={value.equipment}
            options={[
              { value: "all", label: t("allEquipment") },
              ...STRENGTH_LIBRARY_EQUIPMENT.map((key) => ({
                value: key,
                label: equipmentLabel(key),
              })),
            ]}
            onChange={(equipment) => onChange({ ...value, equipment })}
          />
        </FieldGroup>
      ) : (
        <FieldGroup
          className={cn(
            "grid grid-cols-2 gap-3",
            desktopLayout === "sidebar" && "pc:grid-cols-1",
            desktopLayout === "toolbar" && "pc:w-80 pc:grid-cols-2",
          )}
        >
          <Field className="min-w-0 gap-2">
            <FieldLabel htmlFor={`${id}-body`}>{t("bodyPart")}</FieldLabel>
            <Select
              name="exerciseBodyPart"
              value={encodedMuscle}
              onValueChange={(next) =>
                onChange({
                  ...value,
                  ...decodeMuscleFilter(next),
                })
              }
            >
              <SelectTrigger
                id={`${id}-body`}
                className={cn(
                  "min-h-12 pc:min-h-0",
                  desktopLayout === "sidebar" && "pc:bg-card! pc:hover:bg-card!",
                )}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="all" className="min-h-12 pc:min-h-0">
                    {t("allBodyParts")}
                  </SelectItem>
                </SelectGroup>
                {STRENGTH_MUSCLE_SECTION_KEYS.map((section) => {
                  const muscles = STRENGTH_MUSCLE_GROUP_SECTIONS[section];
                  return (
                    <SelectGroup key={section}>
                      <SelectLabel>{bodyPartLabel(section)}</SelectLabel>
                      {muscles.length > 1 ? (
                        <SelectItem
                          value={`body:${section}`}
                          className="min-h-12 font-medium pc:min-h-0"
                        >
                          {bodyPartLabel(section)}
                        </SelectItem>
                      ) : null}
                      {muscles.map((muscle) => (
                        <SelectItem
                          key={muscle}
                          value={`muscle:${muscle}`}
                          className="min-h-12 pc:min-h-0"
                        >
                          {muscleLabel(muscle)}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  );
                })}
                <SelectGroup>
                  <SelectItem
                    value="body:unclassified"
                    className="min-h-12 pc:min-h-0"
                  >
                    {bodyPartLabel("unclassified")}
                  </SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          <Field className="min-w-0 gap-2">
            <FieldLabel htmlFor={`${id}-equipment`}>
              {t("equipmentLabel")}
            </FieldLabel>
            <Select
              name="exerciseEquipment"
              value={value.equipment}
              onValueChange={(next) =>
                onChange({
                  ...value,
                  equipment: next as StrengthLibraryFilters["equipment"],
                })
              }
            >
              <SelectTrigger
                id={`${id}-equipment`}
                className={cn(
                  "min-h-12 pc:min-h-0",
                  desktopLayout === "sidebar" && "pc:bg-card! pc:hover:bg-card!",
                )}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="all" className="min-h-12 pc:min-h-0">
                    {t("allEquipment")}
                  </SelectItem>
                  {STRENGTH_LIBRARY_EQUIPMENT.map((key) => (
                    <SelectItem
                      key={key}
                      value={key}
                      className="min-h-12 pc:min-h-0"
                    >
                      {equipmentLabel(key)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        </FieldGroup>
      )}
      {count !== undefined || hasActiveFilter ? (
        <div
          className={cn(
            "flex min-h-8 items-center justify-between gap-3",
            desktopLayout === "toolbar" && "pc:contents",
          )}
        >
          {count !== undefined ? (
            <p
              role="status"
              className={cn(
                "text-xs text-muted-foreground",
                desktopLayout === "toolbar" && "pc:hidden",
              )}
            >
              {t("results", { count })}
            </p>
          ) : null}
          {hasActiveFilter ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={count === undefined ? "ms-auto" : undefined}
              onClick={() => onChange(EMPTY_STRENGTH_LIBRARY_FILTERS)}
            >
              {t("clear")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
