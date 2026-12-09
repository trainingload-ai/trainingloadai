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
  isLoading,
  disabled = false,
}: {
  title: string;
  id: string;
  metric: string;
  swimOverview?: SwimReviewResult | null;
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
  const displayValue = summary[id as keyof typeof summary];
  const postfix =
    id === "speed" ? "min/100m" : id === "totalStrokes" ? getUnit("count") : "";

  const paceText = formatSwimPace(displayValue) ?? "—";

  return (
    <button
      type="button"
      aria-pressed={isSelected}
      disabled={disabled}
      className={cn(
        "h-full w-full bg-card p-3 text-left",
        disabled
          ? "cursor-not-allowed opacity-60"
          : "tap-feedback hover:bg-neutral-50 dark:hover:bg-neutral-800/50",
        isSelected && !disabled && "bg-neutral-100 dark:bg-neutral-800",
      )}
      onClick={handleClick}
    >
      <div className="mb-1 text-mobile-caption text-muted-foreground pc:text-xs">
        {title}
      </div>
      <div className="text-lg font-semibold">
        {isLoading ? (
          <Skeleton className="h-6 w-16" />
        ) : disabled ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          <>
            {id === "speed" ? (
              <>
                <span>{paceText}</span>
                {postfix && (
                  <span className="ml-1 text-sm text-muted-foreground">
                    {postfix}
                  </span>
                )}
              </>
            ) : (
              <>
                <NumberFlow
                  value={displayValue ?? 0}
                  format={{
                    minimumFractionDigits: 0,
                    maximumFractionDigits: 2,
                  }}
                />
                {postfix && (
                  <span className="ml-1 text-sm text-muted-foreground">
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

  const { data: swimOverview, isLoading, isError, refetch } = useActivitySwimOverview(
    activityId || "",
  );
  if (!isLoading && (!swimOverview?.lengths?.length || isError)) {
    return (
      <div className="space-y-2 py-3 text-sm text-muted-foreground">
        <p>{t("noLengthData")}</p>
        {isError ? <Button size="sm" variant="secondary" onClick={() => void refetch()}>{tDetail("retry")}</Button> : null}
      </div>
    );
  }
  return (
    <>
      <Card>
        <CardContent className="p-0 md:p-0 w-full border-b border-neutral-100 dark:border-neutral-600">
          <ActivityMetricGrid desktopColumns={3}>
            {/* 使用 swimOverview 数据的统计卡片（heartRate 暂不处理） */}
            <Stat
              title={t("speed")}
              id="speed"
              metric="speed"
              swimOverview={swimOverview}
              isLoading={isLoading}
            />
            <Stat
              title={t("strokes")}
              id="totalStrokes"
              metric="totalStrokes"
              swimOverview={swimOverview}
              isLoading={isLoading}
            />
            <Stat
              title={t("swolf")}
              id="swolf"
              metric="swolf"
              swimOverview={swimOverview}
              isLoading={isLoading}
            />
          </ActivityMetricGrid>
        </CardContent>
        <OverviewChart swimOverview={swimOverview} />
      </Card>
    </>
  );
});

SwimOverview.displayName = "SwimOverview";

export default SwimOverview;
