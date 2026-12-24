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
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  EMPTY_STRENGTH_LIBRARY_FILTERS,
  STRENGTH_LIBRARY_BODY_PART_FILTERS,
  STRENGTH_LIBRARY_EQUIPMENT_FILTERS,
  type StrengthLibraryBodyPartFilter,
  type StrengthLibraryEquipmentFilter,
  type StrengthLibraryFilters,
} from "@/lib/strength-exercise-library";
import { useStrengthLibraryLabels } from "./strength-library-labels";

function normalizeBodyPartValue(
  filters: StrengthLibraryFilters,
): StrengthLibraryBodyPartFilter | "all" {
  if (
    STRENGTH_LIBRARY_BODY_PART_FILTERS.includes(
      filters.bodyPart as StrengthLibraryBodyPartFilter,
    )
  ) {
    return filters.bodyPart as StrengthLibraryBodyPartFilter;
  }
  return "all";
}

function normalizeEquipmentValue(
  filters: StrengthLibraryFilters,
): StrengthLibraryEquipmentFilter | "all" {
  if (
    STRENGTH_LIBRARY_EQUIPMENT_FILTERS.includes(
      filters.equipment as StrengthLibraryEquipmentFilter,
    )
  ) {
    return filters.equipment as StrengthLibraryEquipmentFilter;
  }
  return "all";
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
  const { bodyPartLabel, equipmentFilterLabel } = useStrengthLibraryLabels();
  const id = useId();
  const mobile = useIsMobile() === true;
  const bodyPartValue = normalizeBodyPartValue(value);
  const equipmentValue = normalizeEquipmentValue(value);
  const hasActiveFilter =
    value.bodyPart !== "all" ||
    (value.muscleGroup != null && value.muscleGroup !== "all") ||
    value.equipment !== "all";

  const bodyPartOptions: {
    value: StrengthLibraryBodyPartFilter | "all";
    label: string;
  }[] = [
    { value: "all", label: t("allBodyParts") },
    ...STRENGTH_LIBRARY_BODY_PART_FILTERS.map((key) => ({
      value: key,
      label: bodyPartLabel(key),
    })),
  ];

  const equipmentOptions: {
    value: StrengthLibraryEquipmentFilter | "all";
    label: string;
  }[] = [
    { value: "all", label: t("allEquipment") },
    ...STRENGTH_LIBRARY_EQUIPMENT_FILTERS.map((key) => ({
      value: key,
      label: equipmentFilterLabel(key),
    })),
  ];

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
            value={bodyPartValue}
            options={bodyPartOptions}
            onChange={(next) =>
              onChange({
                ...value,
                bodyPart: next,
                muscleGroup: "all",
              })
            }
          />
          <MobileChoiceField
            confirmLabel={log("pickerDone")}
            label={t("equipmentLabel")}
            value={equipmentValue}
            options={equipmentOptions}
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
              value={bodyPartValue}
              onValueChange={(next) =>
                onChange({
                  ...value,
                  bodyPart: next as StrengthLibraryBodyPartFilter | "all",
                  muscleGroup: "all",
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
                  {bodyPartOptions.map((option) => (
                    <SelectItem
                      key={option.value}
                      value={option.value}
                      className="min-h-12 pc:min-h-0"
                    >
                      {option.label}
                    </SelectItem>
                  ))}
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
              value={equipmentValue}
              onValueChange={(next) =>
                onChange({
                  ...value,
                  equipment: next as StrengthLibraryEquipmentFilter | "all",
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
                  {equipmentOptions.map((option) => (
                    <SelectItem
                      key={option.value}
                      value={option.value}
                      className="min-h-12 pc:min-h-0"
                    >
                      {option.label}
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
