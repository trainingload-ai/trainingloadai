"use client";

import { Layers3, MessageSquare } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export function PlanEmptyState({
  onChatWithCoach,
  onOpenTemplates,
}: {
  onChatWithCoach: () => void;
  onOpenTemplates: () => void;
}) {
  const t = useTranslations("V2PlanPage.overview.empty");

  return (
    <Card
      role="region"
      aria-labelledby="plan-empty-heading"
      className="flex flex-col gap-4 p-4 pc:p-6"
    >
      <div className="flex flex-col gap-2">
        <h2
          id="plan-empty-heading"
          className="text-title font-semibold text-foreground"
        >
          {t("title")}
        </h2>
        <p className="max-w-2xl text-body text-muted-foreground">
          {t("description")}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={onChatWithCoach}>
          <MessageSquare className="size-4" aria-hidden="true" />
          <span>{t("primaryCta")}</span>
        </Button>
        <Button type="button" variant="secondary" onClick={onOpenTemplates}>
          <Layers3 className="size-4" aria-hidden="true" />
          <span>{t("secondaryCta")}</span>
        </Button>
      </div>

      <div className="mt-1 grid grid-cols-1 gap-3 pc:grid-cols-3">
        <div className="flex flex-col gap-1 rounded-control bg-surface p-3">
          <span className="text-body font-semibold text-foreground">
            {t("points.noFormTitle")}
          </span>
          <span className="text-caption text-muted-foreground">
            {t("points.noFormDesc")}
          </span>
        </div>
        <div className="flex flex-col gap-1 rounded-control bg-surface p-3">
          <span className="text-body font-semibold text-foreground">
            {t("points.twoWeeksTitle")}
          </span>
          <span className="text-caption text-muted-foreground">
            {t("points.twoWeeksDesc")}
          </span>
        </div>
        <div className="flex flex-col gap-1 rounded-control bg-surface p-3">
          <span className="text-body font-semibold text-foreground">
            {t("points.previewTitle")}
          </span>
          <span className="text-caption text-muted-foreground">
            {t("points.previewDesc")}
          </span>
        </div>
      </div>
    </Card>
  );
}
