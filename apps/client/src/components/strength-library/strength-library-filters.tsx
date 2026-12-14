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
  STRENGTH_LIBRARY_BODY_PARTS,
  STRENGTH_LIBRARY_EQUIPMENT,
  type StrengthLibraryFilters,
} from "@/lib/strength-exercise-library";
import { useStrengthLibraryLabels } from "./strength-library-labels";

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
  const { equipmentLabel } = useStrengthLibraryLabels();
  const id = useId();
  const mobile = useIsMobile() === true;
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
            value={value.bodyPart}
            options={[
              { value: "all", label: t("allBodyParts") },
              ...STRENGTH_LIBRARY_BODY_PARTS.map((key) => ({
                value: key,
                label: t(`bodyParts.${key}`),
              })),
            ]}
            onChange={(bodyPart) => onChange({ ...value, bodyPart })}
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
              value={value.bodyPart}
              onValueChange={(bodyPart) =>
                onChange({
                  ...value,
                  bodyPart: bodyPart as StrengthLibraryFilters["bodyPart"],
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
                  {STRENGTH_LIBRARY_BODY_PARTS.map((key) => (
                    <SelectItem
                      key={key}
                      value={key}
                      className="min-h-12 pc:min-h-0"
                    >
                      {t(`bodyParts.${key}`)}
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
      {count !== undefined ||
      value.bodyPart !== "all" ||
      value.equipment !== "all" ? (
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
          {value.bodyPart !== "all" || value.equipment !== "all" ? (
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
