"use client";

import { useTranslations } from "next-intl";
import { useActivityMetricSeries } from "@/api/useActivityMetric";
import { Skeleton } from "@/components/ui/skeleton";
import { ACTIVITY_DATA_CHARTS, type ActivityDataChartId } from "@/lib/activity-data-charts";
import ActivityChartContainer from "./charts/activity-chart-container";
import OverviewCadenceChart from "./charts/cadence-chart";
import { OverviewElevationChart } from "./charts/elevation-chart";
import OverviewHeartRateChart from "./charts/heart-rate-chart";
import OverviewPaceChart from "./charts/pace-chart";
import OverviewPowerChart from "./charts/power-chart";
import OverviewStanceTimeChart from "./charts/stance-time-chart";
import OverviewStrideChart from "./charts/stride-chart";

export function ActivityDataChart({
  activityId,
  chartId,
}: {
  activityId: string;
  chartId: ActivityDataChartId;
}) {
  const definition = ACTIVITY_DATA_CHARTS.find((chart) => chart.id === chartId)!;
  const { data, isPending } = useActivityMetricSeries(activityId, definition.metric);
  const tChart = useTranslations(definition.labelNamespace);
  const t = useTranslations("ActivityDetail");

  if (!isPending && !data?.rows.length) return null;

  return (
    <div role="group" aria-label={tChart("title")} className="min-w-0">
      {isPending ? (
        <ActivityChartContainer title={tChart("title")}>
          <div role="status" className="relative flex h-full items-center justify-center">
            <Skeleton aria-hidden className="absolute inset-0 rounded-none" />
            <span className="relative text-sm text-muted-foreground">{t("loading")}</span>
          </div>
        </ActivityChartContainer>
      ) : (
        <div className="motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200">
          <ActivityDataChartContent activityId={activityId} chartId={chartId} />
        </div>
      )}
    </div>
  );
}

function ActivityDataChartContent({
  activityId,
  chartId,
}: {
  activityId: string;
  chartId: ActivityDataChartId;
}) {
  switch (chartId) {
    case "elevation":
      return <OverviewElevationChart activityId={activityId} />;
    case "pace":
      return <OverviewPaceChart activityId={activityId} />;
    case "cadence":
      return <OverviewCadenceChart activityId={activityId} />;
    case "stride":
      return <OverviewStrideChart activityId={activityId} />;
    case "heartRate":
      return <OverviewHeartRateChart activityId={activityId} />;
    case "power":
      return <OverviewPowerChart activityId={activityId} />;
    case "stanceTime":
      return <OverviewStanceTimeChart activityId={activityId} />;
  }
}
