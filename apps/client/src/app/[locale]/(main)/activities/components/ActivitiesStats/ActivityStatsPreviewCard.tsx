"use client";

import { useTranslations } from "next-intl";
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
      <div className="flex items-center justify-between gap-2 text-caption text-muted-foreground">
        <span className="truncate font-medium text-foreground">{t("open")}</span>
        <span className="flex shrink-0 items-center gap-1" aria-hidden="true">
          <span>{tHeatmap("less")}</span>
          {[0, 1, 2, 3, 4].map((level) => (
            <span
              key={level}
              className={cn(
                "size-2.5 rounded-micro",
                activityContributionLevelClass(level, "showcase"),
              )}
            />
          ))}
          <span>{tHeatmap("more")}</span>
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
