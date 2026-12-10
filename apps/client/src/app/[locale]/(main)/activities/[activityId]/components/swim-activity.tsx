"use client";

import { SectionHeader } from "@/components/ui/section-header";
import {
  ChartBarLineIcon,
  HealthIcon,
  Loading03Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import React, { Suspense, useEffect, useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { notFound, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";

// Import analysis components
import HeartRatePage from "./heartRate/heartRatePage";
import { useGetActivity } from "@/hooks/useActivities";
import { useActivityId } from "@/hooks/useActivityId";
import { ActivityHeader } from "./ActivityHeader";
import OverviewHeartRateChart from "./charts/heart-rate-chart";
import SwimOverview from "./swim/swim-overview";
import { ActivityConfigDialog } from "./ActivityConfigDialog";
import { useActivityDataChartConfig } from "@/hooks/useActivityDataChartConfig";
import {
  getActivityDataChartsForSport,
  getVisibleActivityDataCharts,
} from "@/lib/activity-data-charts";
import {
  isActivityDataChartAllowed,
  isActivityDetailTabVisible,
  resolveActivityDetailSectionParam,
} from "@/lib/activity-detail-policy";
import { useActivityMetricAvailability } from "@/api/useActivityMetric";
import { ActivityWeatherCard } from "./ActivityWeatherCard";

function DetailSectionTitle({ title, action }: { title: string; action?: React.ReactNode }) {
  return <SectionHeader title={title} action={action} />;
}
const SwimActivityDetail = () => {
  const activityId = useActivityId();
  const { data: activity, isLoading } = useGetActivity(activityId || "");
  const { charts: dataChartConfig } = useActivityDataChartConfig();
  const candidateDataCharts = getActivityDataChartsForSport(
    activity?.sportType,
  ).filter((chart) => isActivityDataChartAllowed(activity, chart.id));
  const { availableMetrics, isLoading: isChartAvailabilityLoading } =
    useActivityMetricAvailability(
      activityId || "",
      candidateDataCharts.map((chart) => chart.metric),
    );
  const availableDataCharts = candidateDataCharts.filter((chart) =>
    availableMetrics.has(chart.metric),
  );
  const visibleDataCharts = getVisibleActivityDataCharts(
    activity?.sportType,
    dataChartConfig,
  ).filter(
    (chart) =>
      isActivityDataChartAllowed(activity, chart.id) &&
      availableMetrics.has(chart.metric),
  );
  const showHeartRate = isActivityDetailTabVisible(activity, "heartrate");
  const searchParams = useSearchParams();
  const requestedSection = resolveActivityDetailSectionParam(
    searchParams?.get("section"),
  );
  const [section, setSection] = useState<"overview" | "heartrate">(
    requestedSection === "heartrate" ? "heartrate" : "overview",
  );
  useEffect(() => {
    if (requestedSection === "heartrate" || requestedSection === "overview") {
      setSection(requestedSection);
    }
  }, [requestedSection]);
  const activeSection =
    section === "heartrate" && showHeartRate ? "heartrate" : "overview";

  const t = useTranslations("ActivityDetail");

  // 加载状态
  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <HugeIcon icon={Loading03Icon} className="mx-auto mb-4 h-8 w-8 animate-spin text-foreground" aria-hidden="true" />
          <p className="text-muted-foreground">{t("loading")}</p>
        </div>
      </div>
    );
  }

  // 如果没有 activityId，也跳转到 not-found
  if (!activityId) {
    notFound();
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 pb-6">
      <div className="rounded-card bg-card p-4 shadow-card">
        {activity && <ActivityHeader activity={activity} />}
      </div>

      <Tabs
        value={activeSection}
        onValueChange={(value) => {
          if (value === "overview" || value === "heartrate") setSection(value);
        }}
        className="space-y-4"
      >
        <div className="overflow-x-auto no-scrollbar">
          <TabsList className="h-auto gap-1 rounded-control bg-surface p-1">
            <TabsTrigger
              className="gap-2 rounded-control px-3 py-2 text-mobile-caption pc:text-caption data-[state=active]:bg-card data-[state=active]:shadow-card md:px-5"
              value="overview"
            >
              <HugeIcon icon={ChartBarLineIcon} className="h-3.5 w-3.5" />
              {t("tabs.overview")}
            </TabsTrigger>

            {showHeartRate ? (
              <TabsTrigger
                className="gap-2 rounded-control px-3 py-2 text-mobile-caption pc:text-caption data-[state=active]:bg-card data-[state=active]:shadow-card md:px-5"
                value="heartrate"
              >
                <HugeIcon icon={HealthIcon} className="h-3.5 w-3.5" />
                {t("tabs.heartrate")}
              </TabsTrigger>
            ) : null}
          </TabsList>
        </div>

        <TabsContent value="overview" className="space-y-3">
          <div className="">
            <DetailSectionTitle title={t("tabs.overview")} />
            <div className="space-y-4">
            <SwimOverview />
            <ActivityWeatherCard weather={activity?.weather} />
            {!isChartAvailabilityLoading && availableDataCharts.length > 0 ? (
              <>
                <DetailSectionTitle
                  title={t("dataCharts")}
                  action={
                    <ActivityConfigDialog
                      defaultTab="dataCharts"
                      tabs={["dataCharts"]}
                    />
                  }
                />
                {visibleDataCharts.some((chart) => chart.id === "heartRate") ? (
                  <div className="grid w-full grid-cols-1 gap-4">
                    <OverviewHeartRateChart activityId={activityId || ""} />
                  </div>
                ) : null}
              </>
            ) : null}
                      </div>
          </div>
        </TabsContent>

        {showHeartRate ? (
          <TabsContent value="heartrate" className="space-y-3">
            <Suspense fallback={<div>{t("suspenseFallback")}</div>}>
              <HeartRatePage />
            </Suspense>
          </TabsContent>
        ) : null}
      </Tabs>
    </div>
  );
};

export default SwimActivityDetail;
