"use client";

import { useTranslations } from "next-intl";

export function BetaBanner() {
  const t = useTranslations("banner");
  return (
    <div className="flex w-full items-center justify-center gap-2 bg-warning-soft px-4 py-3 text-center text-body font-medium text-warning">
      <span className="animate-pulse">⚠️</span>
      <span>{t("betaWarning")}</span>
    </div>
  );
}
