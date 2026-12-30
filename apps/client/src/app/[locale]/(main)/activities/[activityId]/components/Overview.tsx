"use client";

import React from "react";
import { useLocale, useTranslations } from "next-intl";
import { useStore } from "@/lib/store";
import { useActivityId } from "@/hooks/useActivityId";
import { useGetActivity } from "@/hooks/useActivities";
import { formatValue, getUnit } from "@/hooks/useFormatterBySettings";
import { getActivityDetailPolicy } from "@/lib/activity-detail-policy";
import { ActivitySummaryMetrics, type SummaryMetric } from "./activity-summary-metrics";
import { useSportCatalog } from "@/api/sports";
import { getOtherActivitySummaryCapabilities } from "@/lib/activity-presentation";
import {
  EMPTY_METRIC_VALUE,
  getMetricDisplayUnit,
} from "@/lib/metric-display";

function valueOrDash(
  value: number | null | undefined,
  metric: string,
  unitSystem: "metric" | "imperial",
) {
  if (typeof value !== "number" || !Number.isFinite(value))
    return EMPTY_METRIC_VALUE;
  return formatValue(value, metric, unitSystem);
}

type LoadSourceKey =
  | "heartRate"
  | "power"
  | "paceRun"
  | "paceSwim"
  | "paceCycling"
  | "sessionRpe";

function resolveLoadSourceKey(
  actualLoadSource: string | null | undefined,
  sportType: string | null | undefined,
): LoadSourceKey | null {
  switch (actualLoadSource) {
    case "HEART_RATE":
      return "heartRate";
    case "POWER":
      return "power";
    case "PACE": {
      const normalizedSport = String(sportType ?? "").toUpperCase();
      if (normalizedSport === "SWIM") return "paceSwim";
      if (normalizedSport === "CYCLING") return "paceCycling";
      return "paceRun";
    }
    case "SESSIONRPE":
    case "SESSION_RPE":
      return "sessionRpe";
    default:
      return null;
  }
}

/** 与 Mobile 活动详情保持同一组固定摘要指标，不参与图表切换。 */
const Overview = React.memo(function Overview() {
  const locale = useLocale();
  const t = useTranslations();
  const tOverview = useTranslations("Overview.stats");
  const tLoadSource = useTranslations("Overview.loadSource");
  const activityId = useActivityId();
  const { data: activity } = useGetActivity(activityId || "");
  const { systemUnit } = useStore();
  const { data: sportCatalog = [] } = useSportCatalog();

  if (!activity) return null;

  const isOther = getActivityDetailPolicy(activity).group === "OTHER";
  const otherCapabilities = getOtherActivitySummaryCapabilities(
    sportCatalog,
    activity,
  );
  const isCycling = activity.sportType === "CYCLING";
  const paceOrSpeedMetric = isCycling ? "speed" : "pace";
  const hasLoad =
    typeof activity.load === "number" && Number.isFinite(activity.load);
  const loadSourceKey = hasLoad
    ? resolveLoadSourceKey(activity.actualLoadSource, activity.sportType)
    : null;
  const loadMetric: SummaryMetric = {
    label: t("V2ActivitiesPage.common.load"),
    value: valueOrDash(activity.load, "count", systemUnit),
    unit: hasLoad ? getMetricDisplayUnit("load", locale) : undefined,
    subLabel: loadSourceKey ? tLoadSource(`${loadSourceKey}.short`) : undefined,
    subLabelTitle: loadSourceKey
      ? tLoadSource(`${loadSourceKey}.detail`)
      : undefined,
  };
  const primaryDuration =
    activity.movingTime ?? activity.elapsedTime ?? activity.duration;
  const elapsedDuration =
    typeof activity.elapsedTime === "number" &&
    Number.isFinite(activity.elapsedTime) &&
    typeof activity.movingTime === "number" &&
    Number.isFinite(activity.movingTime) &&
    Math.abs(Math.round(activity.elapsedTime) - Math.round(activity.movingTime)) >= 1
      ? formatValue(activity.elapsedTime, "duration", systemUnit)
      : undefined;
  const durationMetric: SummaryMetric = {
    label: t("activities.duration"),
    value: valueOrDash(primaryDuration, "duration", systemUnit),
    unit: elapsedDuration ? `/ ${elapsedDuration}` : undefined,
  };
  const heartRateMetrics: SummaryMetric[] = [
    {
      label: tOverview("avgHeartRate"),
      value: valueOrDash(activity.avgHeartRate, "heartRate", systemUnit),
      unit: getUnit("heartRate", systemUnit),
    },
    {
      label: t("HeartRatePage.tooltip.maxHeartRate"),
      value: valueOrDash(activity.maxHeartRate, "heartRate", systemUnit),
      unit: getUnit("heartRate", systemUnit),
    },
  ];
  const metrics: SummaryMetric[] = isOther
    ? [
        durationMetric,
        ...(otherCapabilities.showDistance
          ? [
              {
                label: t("activities.distance"),
                value: valueOrDash(activity.distance, "distance", systemUnit),
                unit: getUnit("distance", systemUnit),
              },
            ]
          : []),
        ...(otherCapabilities.showSpeed
          ? [
              {
                label: t("activityDetails.avgSpeed"),
                value: valueOrDash(activity.averageSpeed, "speed", systemUnit),
                unit: getUnit("speed", systemUnit),
              },
            ]
          : []),
        ...heartRateMetrics,
        {
          label: t("HeartRatePage.tooltip.minHeartRate"),
          value: valueOrDash(activity.minHeartRate, "heartRate", systemUnit),
          unit: getUnit("heartRate", systemUnit),
        },
        {
          label: t("dashboard.calories"),
          value: valueOrDash(activity.calories, "count", systemUnit),
          unit: "kcal",
        },
        loadMetric,
      ]
    : [
        {
          label: t("activities.distance"),
          value: valueOrDash(activity.distance, "distance", systemUnit),
          unit: getUnit("distance", systemUnit),
        },
        durationMetric,
        {
          label: isCycling
            ? t("activityDetails.avgSpeed")
            : tOverview("avgPace"),
          value: valueOrDash(
            activity.averageSpeed,
            paceOrSpeedMetric,
            systemUnit,
          ),
          unit: getUnit(paceOrSpeedMetric, systemUnit),
        },
        ...heartRateMetrics,
        {
          label: tOverview("avgPower"),
          value: valueOrDash(
            activity.avgPower ?? activity.averageWatts,
            "power",
            systemUnit,
          ),
          unit: getUnit("power", systemUnit),
        },
        ...(hasLoad ? [loadMetric] : []),
      ];

  const normalizedMetrics = metrics.map((metric) =>
    metric.value === EMPTY_METRIC_VALUE
      ? { ...metric, unit: undefined, subLabel: undefined, subLabelTitle: undefined }
      : metric,
  );

  return (
    <section>
      <ActivitySummaryMetrics metrics={normalizedMetrics} />
    </section>
  );
});

Overview.displayName = "Overview";

export default Overview;
