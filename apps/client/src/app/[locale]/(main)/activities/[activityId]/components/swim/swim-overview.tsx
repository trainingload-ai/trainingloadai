"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import NumberFlow from "@number-flow/react";
import { useStore } from "@/lib/store";
import { useActivityId } from "@/hooks/useActivityId";
import { useGetActivity } from "@/hooks/useActivities";
import { ChartArea } from "@/components/ChartArea";
import { downsampleEvenly } from "@/utils/downsample";
import {
  useActivitySwimOverview,
  type SwimReviewResult,
} from "@/api/use-activity";
import { useFormatterBySettings } from "@/hooks/useFormatterBySettings";
import { ActivityMetricGrid } from "../activity-metric-grid";
import { formatSwimPace, summarizeSwimLengths, swimChartRows } from "@/lib/swim-metrics";
import { formatSecondsToTime } from "@/utils/timeFormatter";

const Stat = ({
  title,
  id,
  metric,
  swimOverview,
  fallbackValue,
  isLoading,
  disabled = false,
}: {
  title: string;
  id: string;
  metric: string;
  swimOverview?: SwimReviewResult | null;
  fallbackValue?: number | null;
  isLoading?: boolean;
  disabled?: boolean;
}) => {
  const { activitySelectedStat, setActivitySelectedStat } = useStore();
  const { getUnit } = useFormatterBySettings();

  const isSelected = activitySelectedStat?.id === id || (!activitySelectedStat && id === "speed");
  const handleClick = () => {
    if (disabled) return;
    setActivitySelectedStat(id, metric);
  };

  const lengths = swimOverview?.lengths ?? [];

  const summary = summarizeSwimLengths(lengths);
  const rawLengthValue = summary[id as keyof typeof summary];
  const validLengthValue =
    typeof rawLengthValue === "number" &&
    Number.isFinite(rawLengthValue) &&
    (id !== "speed" || rawLengthValue > 0)
      ? rawLengthValue
      : undefined;
  const displayValue =
    validLengthValue ??
    (typeof fallbackValue === "number" && Number.isFinite(fallbackValue) && fallbackValue > 0
      ? fallbackValue
      : undefined);
  const postfix =
    id === "speed" ? "min/100m" : id === "totalStrokes" ? getUnit("count") : "";

  const paceText = formatSwimPace(displayValue) ?? "—";
  const hasValue = displayValue !== undefined;

  return (
    <button
      type="button"
      aria-pressed={isSelected}
      disabled={disabled}
      className={cn(
        "h-full w-full rounded-control bg-surface p-3 text-left transition-colors",
        disabled
          ? "cursor-default"
          : "tap-feedback hover:bg-muted",
        isSelected && !disabled && "bg-muted ring-1 ring-foreground/15",
      )}
      onClick={handleClick}
    >
      <div className="mb-1 truncate text-caption font-medium text-muted-foreground">
        {title}
      </div>
      <div className="flex flex-wrap items-baseline gap-x-1 text-subheading font-semibold tabular-nums text-foreground">
        {isLoading ? (
          <Skeleton className="h-6 w-16" />
        ) : !hasValue ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          <>
            {id === "speed" ? (
              <>
                <span>{paceText}</span>
                {postfix && (
                  <span className="text-caption font-normal text-muted-foreground">
                    {postfix}
                  </span>
                )}
              </>
            ) : (
              <>
                <NumberFlow
                  value={displayValue}
                  format={{
                    minimumFractionDigits: 0,
                    maximumFractionDigits: 2,
                  }}
                />
                {postfix && (
                  <span className="text-caption font-normal text-muted-foreground">
                    {postfix}
                  </span>
                )}
              </>
            )}
          </>
        )}
      </div>
    </button>
  );
};

const OverviewChart: React.FC<{ swimOverview?: SwimReviewResult | null }> = ({
  swimOverview,
}) => {
  const { activitySelectedStat } = useStore();
  const t = useTranslations("SwimOverview");
  const selectedMetric = activitySelectedStat && ["speed", "totalStrokes", "swolf"].includes(activitySelectedStat.metric)
    ? activitySelectedStat.metric : "speed";
  const metric = selectedMetric === "speed" ? "pace" : selectedMetric;
  const title = selectedMetric === "speed" ? t("speed") : selectedMetric === "totalStrokes" ? t("strokes") : t("swolf");
  const rows = React.useMemo(() => downsampleEvenly(swimChartRows(swimOverview?.lengths ?? [])), [swimOverview]);
  const formatMetric = (value: number) => metric === "pace"
    ? `${formatSecondsToTime(Math.round(value))} min/100m`
    : Number(value.toFixed(2)).toString();
  return (
    <CardContent className="flex flex-col gap-2 p-3">
      <span className="text-xs font-medium text-muted-foreground">{title}</span>
      <div className="relative h-[220px] min-w-0">
        <ChartArea
          dataSource={rows}
          xAxis="elapsedTime"
          metrics={[metric]}
          xAxisType="number"
          metricLabels={{ [metric]: title }}
          appearance="surface"
          formatMetricValue={(value) => formatMetric(value)}
          formatYAxis={(value) => metric === "pace" ? formatSecondsToTime(Math.round(value)) : Number(value.toFixed(1)).toString()}
          formatXAxis={(value) => formatSecondsToTime(Math.round(value))}
          yDomain={["dataMin", "dataMax"]}
          connectNulls={false}
        />
      </div>
    </CardContent>
  );
};
const SwimOverview = React.memo(() => {
  const t = useTranslations("SwimOverview");

  const tDetail = useTranslations("CalendarWorkoutSession");
  const activityId = useActivityId();
  const { data: activity } = useGetActivity(activityId || "");

  const { data: swimOverview, isLoading, isError, refetch } = useActivitySwimOverview(
    activityId || "",
  );
  const hasLengthData = Boolean(swimOverview?.lengths?.length) && !isError;
  const fallbackLapStrokes = React.useMemo(() => {
    const strokes = (activity?.laps ?? [])
      .map((lap) => lap.strokes)
      .filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value > 0);
    if (strokes.length === 0) return undefined;
    return strokes.reduce((sum, value) => sum + value, 0) / strokes.length;
  }, [activity?.laps]);

  return (
    <Card>
      <CardContent className="w-full p-0 md:p-0">
        <ActivityMetricGrid
          desktopColumns={3}
          className="grid-cols-2 @min-[18rem]/activity-metrics:grid-cols-3"
        >
          <Stat
            title={t("speed")}
            id="speed"
            metric="speed"
            swimOverview={swimOverview}
            fallbackValue={activity?.averageSpeed}
            isLoading={isLoading}
            disabled={!hasLengthData}
          />
          <Stat
            title={t("strokes")}
            id="totalStrokes"
            metric="totalStrokes"
            swimOverview={swimOverview}
            fallbackValue={fallbackLapStrokes}
            isLoading={isLoading}
            disabled={!hasLengthData}
          />
          <Stat
            title={t("swolf")}
            id="swolf"
            metric="swolf"
            swimOverview={swimOverview}
            isLoading={isLoading}
            disabled={!hasLengthData}
          />
        </ActivityMetricGrid>
      </CardContent>
      {!isLoading && !hasLengthData ? (
        <div className="space-y-2 px-3 pb-3 text-caption text-muted-foreground">
          <p>{t("noLengthData")}</p>
          {isError ? (
            <Button size="sm" variant="secondary" onClick={() => void refetch()}>
              {tDetail("retry")}
            </Button>
          ) : null}
        </div>
      ) : (
        <OverviewChart swimOverview={swimOverview} />
      )}
    </Card>
  );
});

SwimOverview.displayName = "SwimOverview";

export default SwimOverview;
