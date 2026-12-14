"use client";

import { ArrowRight02Icon } from "@hugeicons/core-free-icons";
import { useTranslations } from "next-intl";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import {
  ActivityContributionHeatmap,
  activityContributionLevelClass,
  type ActivityContributionDay,
} from "./ActivityContributionHeatmap";
import { ACTIVITY_STATS_PREVIEW_DAYS_BACK } from "../../activity-stats-preview-model";

export function ActivityStatsPreviewCard({
  days,
  onHover,
}: {
  days: ActivityContributionDay[];
  onHover?: () => void;
}) {
  const t = useTranslations("V2ActivitiesPage.statsCard");
  const tHeatmap = useTranslations("V2ActivitiesStatsPage.heatmap");

  return (
    <Link
      href="/activities/stats"
      aria-label={t("open")}
      onMouseEnter={onHover}
      onFocus={onHover}
      className="tap-feedback group flex min-h-[132px] flex-col justify-center gap-3 overflow-hidden rounded-card bg-card p-4 shadow-card transition-colors hover:bg-muted/60"
    >
      <div className="flex items-center justify-between gap-2 text-mobile-caption text-muted-foreground pc:text-caption">
        <span className="flex min-w-0 items-center gap-1" aria-hidden="true">
          <span className="whitespace-nowrap">{tHeatmap("less")}</span>
          {[0, 1, 2, 3, 4].map((level) => (
            <span
              key={level}
              className={cn(
                "size-2.5 shrink-0 rounded-micro",
                activityContributionLevelClass(level, "showcase"),
              )}
            />
          ))}
          <span className="whitespace-nowrap">{tHeatmap("more")}</span>
        </span>
        <span className="inline-flex shrink-0 items-center">
          <span className="sr-only">{t("open")}</span>
          <HugeIcon
            icon={ArrowRight02Icon}
            className="h-3.5 w-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </span>
      </div>
      <ActivityContributionHeatmap
        days={days}
        daysBack={ACTIVITY_STATS_PREVIEW_DAYS_BACK}
        variant="showcase"
        className="w-full"
      />
    </Link>
  );
}
