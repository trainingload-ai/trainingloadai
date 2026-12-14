"use client";

import { Alert02Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { CoachCard } from "./cards/CoachCard";

export function CoachInvalidStructuredCard() {
  const t = useTranslations("AiCoachPage.transcript");
  return (
    <CoachCard
      tone="warning"
      icon={<HugeIcon icon={Alert02Icon} className="h-4 w-4" />}
      title={t("titleSystem")}
      subtitle={t("reasonInternal")}
      dense
    />
  );
}
