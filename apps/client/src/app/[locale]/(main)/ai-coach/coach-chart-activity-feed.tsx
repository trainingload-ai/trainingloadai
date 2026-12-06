"use client";

import { sectionHeaderInsetClassName } from "@/components/ui/section-header";


import { useContext } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import type { TrainingVisualizationV1 } from "@shared/training-visualization";
import { getActivityTimeline } from "@/api/v2-activities";
import { getSportDisplayName } from "@/api/sports";
import { ActivitySummaryCard } from "@/components/activities/activity-summary-card";
import { Button } from "@/components/ui/button";
import { LoadErrorState } from "@/components/ui/load-error-state";
import { getLocalizedActivityTitle } from "@/lib/activity-title";
import { clockIntlOptions } from "@/lib/time-format";
import { useStore } from "@/lib/store";
import { CoachActivityPreviewContext } from "./coach-preview-panel";

export function CoachChartActivityFeed({
  scope,
}: {
  scope: TrainingVisualizationV1["provenance"];
}) {
  const t = useTranslations("AiCoachPage.trainingVisualization");
  const common = useTranslations("V2ActivitiesPage.common");
  const titles = useTranslations("ActivityTitle");
  const sports = useTranslations("SportCatalog");
  const format = useFormatter();
  const { timeFormat } = useStore();
  const openActivity = useContext(CoachActivityPreviewContext);
  const { from, to, timezone, sportTypes } = scope;
  const sportType =
    sportTypes.length === 1 &&
    ["RUN", "CYCLING", "SWIM"].includes(sportTypes[0])
      ? (sportTypes[0] as "RUN" | "CYCLING" | "SWIM")
      : undefined;
  const feed = useInfiniteQuery({
    queryKey: ["coach-chart-activities", from, to, timezone, sportTypes],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      getActivityTimeline(
        {
          startDate: from,
          endDate: to,
          timeZone: timezone || undefined,
          sportType,
          cursor: pageParam,
          limit: 20,
        },
        { forceRefresh: true },
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    retry: false,
    meta: { errorSurface: "inline" },
  });
  const activities =
    feed.data?.pages.flatMap((page) =>
      page.items.flatMap((item) =>
        item.kind === "activity" &&
        (!sportTypes.length || sportTypes.includes(item.activity.sportType))
          ? [item.activity]
          : [],
      ),
    ) ?? [];

  return (
    <section
      className="min-w-0  border-t border-border/60 pt-4 pc:pt-3"
      aria-label={t("activityStream")}
    >
      <header className={sectionHeaderInsetClassName}>
        <h3 className="text-sm font-semibold">{t("activityStream")}</h3>
      </header>
      <div className="flex flex-col space-y-3">
        {feed.isPending ? (
          <p role="status" className="text-sm text-muted-foreground">
            {t("loadingDetails")}
          </p>
        ) : null}
        {!feed.isPending &&
        !feed.isError &&
        !feed.hasNextPage &&
        !activities.length ? (
          <p className="py-3 text-sm text-muted-foreground">
            {t("noActivities")}
          </p>
        ) : null}
        <div className="space-y-2">
          {activities.map((activity) => {
            const title = getLocalizedActivityTitle(
              activity,
              titles,
              common("untitledActivity"),
            );
            const start = activity.startTime
              ? new Date(activity.startTime)
              : null;
            const startLabel =
              start && Number.isFinite(start.getTime())
                ? format.dateTime(start, {
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                    ...clockIntlOptions(timeFormat),
                    timeZone: timezone || activity.timezone || undefined,
                  })
                : undefined;
            const destination = openActivity
              ? {
                  onOpen: () =>
                    openActivity(
                      {
                        kind: "activity_detail",
                        hashId: activity.hashId,
                        section: "overview",
                      },
                      title,
                    ),
                }
              : { href: `/activities/${encodeURIComponent(activity.hashId)}` };
            return (
              <ActivitySummaryCard
                key={activity.hashId}
                title={title}
                sportType={activity.sportType}
                subSportType={activity.subSportType}
                sportLabel={getSportDisplayName([], activity, sports)}
                startLabel={startLabel}
                distanceMeters={activity.distance}
                durationSeconds={activity.duration}
                load={activity.load}
                loadLabel={common("load")}
                note={activity.note}
                mapThumbnailUrl={activity.mapThumbnailUrl}
                mapThumbnailDarkUrl={activity.mapThumbnailDarkUrl}
                {...destination}
              />
            );
          })}
        </div>
        {feed.isError ? (
          <LoadErrorState
            compact
            retrying={feed.isFetching}
            onRetry={() =>
              void (feed.isFetchNextPageError
                ? feed.fetchNextPage()
                : feed.refetch())
            }
          />
        ) : null}
        {feed.hasNextPage && !feed.isError ? (
          <Button
            size="sm"
            variant="outline"
            className="w-full"
            disabled={feed.isFetchingNextPage}
            onClick={() => void feed.fetchNextPage()}
          >
            {t(feed.isFetchingNextPage ? "loadingDetails" : "moreActivities")}
          </Button>
        ) : null}
            </div>
    </section>
  );
}
