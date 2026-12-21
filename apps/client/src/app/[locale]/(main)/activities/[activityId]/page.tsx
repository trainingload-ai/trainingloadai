"use client";

import dynamic from "next/dynamic";
import { notFound, useSearchParams } from "next/navigation";
import { useActivityId } from "@/hooks/useActivityId";
import { useGetActivity } from "@/hooks/useActivities";
import { useMobileViewport } from "@/hooks/use-mobile";
import {
  ActivityProcessingStatus,
  SportType,
  type Activity,
} from "@/api/activities";
import { useTranslations } from "next-intl";
import React, { useEffect } from "react";
import {
  AlertCircleIcon,
  Loading03Icon,
  Notification02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Skeleton } from "@/components/ui/skeleton";
import { getActivityDetailState } from "@shared/activity-detail";
import { MobileActivitySkeleton } from "../../calendar/components/MobileActivitySkeleton";
import { ActivityHeader } from "./components/ActivityHeader";
import { useMobileNavigation } from "@/components/mobile-app/components/MobileNavigationProvider";
import {
  toAnalyticsActivityType,
  trackProductFunnelEvent,
} from "@deployment/managed-ui";
import { getLocalizedActivityTitle } from "@/lib/activity-title";
import { resolveLinkedActivityTitleDisplay } from "@shared/activity-title";
import { resolveActivityDetailSectionParam } from "@/lib/activity-detail-policy";

const CommonActivityDetail = dynamic(
  () => import("./components/common-activity"),
);
const SwimActivityDetail = dynamic(() => import("./components/swim-activity"));
const MobileActivityDetailPageContent = dynamic(
  () =>
    import(
      "@/app/[locale]/(main)/calendar/components/MobileActivityDetailSheetContent"
    ).then((module) => module.MobileActivityDetailSheetContent),
  {
    ssr: false,
    loading: () => <ActivityDetailLoading />,
  },
);

function ActivityDetailLoading() {
  const t = useTranslations("ActivityDetail");
  return (
    <div aria-busy="true">
      <p className="sr-only" role="status">
        {t("loading")}
      </p>
      <div className="md:hidden">
        <MobileActivitySkeleton fullPage />
      </div>
      <div
        className="mx-auto hidden w-full max-w-[1200px] space-y-5 px-6 py-6 md:block"
        aria-hidden="true"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-2.5">
            <Skeleton className="h-8 w-56 rounded-control" />
            <Skeleton className="h-4 w-72 rounded-control" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-9 w-24 rounded-full" />
            <Skeleton className="h-9 w-24 rounded-full" />
          </div>
        </div>
        <div className="grid grid-cols-6 gap-4 rounded-card bg-card p-5 shadow-card">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="space-y-2">
              <Skeleton className="h-3.5 w-14 rounded-control" />
              <Skeleton className="h-7 w-24 rounded-control" />
            </div>
          ))}
        </div>
        <div className="rounded-card bg-card p-5 shadow-card">
          <Skeleton className="h-64 w-full rounded-control" />
        </div>
        <div className="flex items-center gap-2 rounded-control bg-muted/50 p-1.5">
          {Array.from({ length: 5 }).map((_, idx) => (
            <Skeleton key={idx} className="h-8 w-20 rounded-control" />
          ))}
        </div>
        <div className="rounded-card bg-card p-5 shadow-card">
          <Skeleton className="h-56 w-full rounded-control" />
        </div>
      </div>
    </div>
  );
}

function ProcessingPlaceholder({
  title,
  description,
  statusLabel,
  statusValue,
  note,
  activity,
  failed = false,
}: {
  title: string;
  description: string;
  statusLabel: string;
  statusValue: string;
  note: string;
  activity: Activity;
  failed?: boolean;
}) {
  return (
    <div className="mx-auto flex min-h-[70vh] w-full max-w-2xl items-center justify-center px-4">
      <div className="w-full space-y-4 rounded-card bg-card p-6 shadow-card md:p-8">
        <ActivityHeader activity={activity} />

        <div className="space-y-4 pt-4">
          <div className="flex items-start gap-3">
            {failed ? (
              <HugeIcon icon={AlertCircleIcon} className="mt-1 h-6 w-6 text-destructive" />
            ) : (
              <div className="relative mt-1">
                <HugeIcon icon={Notification02Icon} className="h-6 w-6 text-info" />
                <HugeIcon icon={Loading03Icon} className="absolute -right-1 -top-1 h-3.5 w-3.5 animate-spin text-info" />
              </div>
            )}
            <div className="space-y-1">
              <h1 className="text-title font-semibold">{title}</h1>
              <p className="text-body text-muted-foreground">{description}</p>
            </div>
          </div>

          <div className="rounded-control bg-surface p-4">
            <div className="text-mobile-caption pc:text-caption text-muted-foreground">{statusLabel}</div>
            <div className="mt-1 text-body font-medium">{statusValue}</div>
          </div>

          <div
            className={
              failed
                ? "rounded-control bg-destructive-soft p-4 text-body text-destructive"
                : "rounded-control bg-info-soft p-4 text-body text-info"
            }
          >
            {note}
          </div>
        </div>
      </div>
    </div>
  );
}

const ActivityDetailPage = () => {
  const activityId = useActivityId();
  const searchParams = useSearchParams();
  const initialSection =
    resolveActivityDetailSectionParam(searchParams?.get("section")) ??
    undefined;
  const { data: activity, isLoading } = useGetActivity(activityId || "");
  const t = useTranslations("ActivityDetail");
  const tActivityTitle = useTranslations("ActivityTitle");
  const tMobile = useTranslations("MobileCalendarTimeline");
  const isMobile = useMobileViewport();
  const analysisTrackedRef = React.useRef(false);
  useMobileNavigation({
    title: tMobile("activityDetail"),
    backHref: "/activities",
  });
  const localizedActivityTitle = getLocalizedActivityTitle(
    activity,
    tActivityTitle,
    t("title"),
  );
  const activityDisplayTitle = activity
    ? resolveLinkedActivityTitleDisplay({
        localizedActivityTitle,
        activityName: activity.activityName,
        titleSource: activity.titleSource,
        linkedWorkoutName: activity.linkedPlanWorkout?.name,
      }).primaryTitle
    : localizedActivityTitle;
  useEffect(() => {
    if (isLoading) {
      document.title = t("loading");
      return;
    }
    document.title = activityDisplayTitle;
  }, [activityDisplayTitle, isLoading, t]);
  const detailState = activity ? getActivityDetailState(activity) : null;
  const isReady = Boolean(detailState?.canShowEnhancedDetail);

  useEffect(() => {
    if (!activity || !isReady || analysisTrackedRef.current) return;
    analysisTrackedRef.current = true;
    trackProductFunnelEvent("analysis_viewed", {
      activity_type: toAnalyticsActivityType(activity.sportType),
      analysis_type: "activity",
    });
  }, [activity, isReady]);
  // 加载态
  if (isLoading || isMobile === undefined) {
    return <ActivityDetailLoading />;
  }

  // 无效路由或无数据
  if (!activityId || !activity) {
    notFound();
  }

  if (isMobile) {
    return (
      <MobileActivityDetailPageContent
        allowTitleEdit
        previewActivity={activity}
        initialSection={initialSection}
      />
    );
  }

  // Activity existence was validated above; the state was derived before the
  // tracking effect so hooks remain unconditional.
  if (!detailState) notFound();
  const processingStatus = Object.values(ActivityProcessingStatus).includes(
    detailState.status as ActivityProcessingStatus,
  )
    ? (detailState.status as ActivityProcessingStatus)
    : ActivityProcessingStatus.RECEIVED;
  const isFailed = detailState.failed;

  if (!isReady) {
    return (
      <ProcessingPlaceholder
        title={
          isFailed ? t("processing.failedTitle") : t("processing.title")
        }
        description={
          isFailed
            ? t("processing.failedDescription")
            : t("processing.description")
        }
        statusLabel={t("processing.currentStatus")}
        statusValue={t(`processing.status.${processingStatus}`)}
        note={
          isFailed ? t("processing.failedNote") : t("processing.pendingNote")
        }
        activity={activity}
        failed={isFailed}
      />
    );
  }

  const sportType = (activity.sportType as SportType) || "UNKNOWN";

  // 根据类型渲染不同详情
  if (sportType === SportType.SWIM) {
    return <SwimActivityDetail />;
  }
  return <CommonActivityDetail />;
};

export default ActivityDetailPage;
