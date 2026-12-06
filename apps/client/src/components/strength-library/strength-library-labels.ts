"use client";

import { useTranslations } from "next-intl";
import type {
  StrengthLibraryBodyPart,
  StrengthLibraryEquipment,
} from "@/lib/strength-exercise-library";

export function useStrengthLibraryLabels() {
  const t = useTranslations("StrengthLibrary.filters");
  const equipment = useTranslations("StrengthCatalog.equipment");
  return {
    bodyPartLabel: (key: StrengthLibraryBodyPart) => t(`bodyParts.${key}`),
    equipmentLabel: (key: StrengthLibraryEquipment) => {
      if (key === "unspecified") return t("unspecified");
      if (
        key === "cable" ||
        key === "suspension_trainer" ||
        key === "medicine_ball" ||
        key === "box"
      )
        return t(`equipment.${key}`);
      return equipment(key);
    },
  };
}
