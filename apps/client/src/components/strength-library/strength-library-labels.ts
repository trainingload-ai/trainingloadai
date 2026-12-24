"use client";

import { useTranslations } from "next-intl";
import type {
  StrengthLibraryBodyPart,
  StrengthLibraryEquipment,
  StrengthMuscleGroup,
} from "@/lib/strength-exercise-library";

const LIBRARY_ONLY_EQUIPMENT = new Set<string>([
  "cable",
  "smith_machine",
  "plate",
  "suspension",
  "other",
]);

export function useStrengthLibraryLabels() {
  const t = useTranslations("StrengthLibrary.filters");
  const equipment = useTranslations("StrengthCatalog.equipment");
  return {
    bodyPartLabel: (key: StrengthLibraryBodyPart) => t(`bodyParts.${key}`),
    muscleLabel: (key: StrengthMuscleGroup) => t(`muscles.${key}`),
    equipmentLabel: (key: StrengthLibraryEquipment) => {
      if (key === "unspecified") return t("unspecified");
      if (LIBRARY_ONLY_EQUIPMENT.has(key)) return t(`equipment.${key}`);
      return equipment(key);
    },
  };
}
