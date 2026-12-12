"use client";

import { sectionHeaderRowClassName } from "@/components/ui/section-header";

import { ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { useTranslations } from "next-intl";
import { HugeIcon } from "@/components/ui/huge-icon";
import { CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { type SupportedMetricKey } from "./activities-stats-model";
import { ActivityMetricSelector } from "./ActivityMetricSelector";

export function ActivityMetricCardHeader({
  disableNext,
  metricKey,
  onMetricKeyChange,
  onNext,
  onPrev,
  periodLabel,
  title,
}: {
  disableNext?: boolean;
  metricKey: SupportedMetricKey;
  onMetricKeyChange: (metricKey: SupportedMetricKey) => void;
  onNext: () => void;
  onPrev: () => void;
  periodLabel: string;
  title: string;
}) {
  const t = useTranslations("activities");
  return (
    <CardHeader className="pb-2">
      <CardTitle className={`${sectionHeaderRowClassName} flex-wrap text-sm font-medium leading-5`}>
        <span className="flex items-center gap-2">
          <span>{title}</span>
          <ActivityMetricSelector
            metricKey={metricKey}
            onMetricKeyChange={onMetricKeyChange}
          />
        </span>
        <div className="flex items-center gap-1">
          <span className="text-sm font-medium">{periodLabel}</span>
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={onPrev}
            aria-label={t("prevPage")}
          >
            <HugeIcon icon={ArrowLeft01Icon} className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={onNext}
            disabled={disableNext}
            aria-label={t("nextPage")}
          >
            <HugeIcon icon={ArrowRight01Icon} className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </CardTitle>
    </CardHeader>
  );
}
