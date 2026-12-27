"use client";

import {
  ChartBarLineIcon,
  ChartLineData02Icon,
  DashboardSpeed01Icon,
  FlashIcon,
  HealthIcon,
  LeftToRightListNumberIcon,
  Location01Icon,
  RunningShoesIcon,
  TrophyIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { queryKeys } from "@/lib/query-keys";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import type { Activity } from "@/api/activities";
import type { CoachActivityFocus } from "@shared/ai-coach-schema";

// Import analysis components
import Overview from "./Overview";
import ActivityMap from "./ActivityMap";
import HeartRatePage from "./heartRate/heartRatePage";
import { useGetActivity } from "@/hooks/useActivities";
import { useActivityId } from "@/hooks/useActivityId";
import PowerZones from "./power/power";
import PacePage from "./pace/PacePage";
import { ActivityHeader } from "./ActivityHeader";
import { ActivityLaps } from "./laps/ActivityLaps";
import { ActivityConfigDialog } from "./ActivityConfigDialog";
import { ActivityDataChart } from "./ActivityDataChart";
import { ActivityStrengthSection } from "./ActivityStrengthSection";
import { useActivityDataChartConfig } from "@/hooks/useActivityDataChartConfig";
import {
  getActivityDataChartsForSport,
  getVisibleActivityDataCharts,
} from "@/lib/activity-data-charts";
import {
  getActivityDetailPolicy,
  isActivityDataChartAllowed,
  isActivityDetailTabVisible,
  resolveActivityDetailSectionParam,
  type ActivityDetailSection,
} from "@/lib/activity-detail-policy";
import { useActivityMetricAvailability } from "@/api/useActivityMetric";
import { ActivityWeatherCard } from "./ActivityWeatherCard";
import RunningDynamicsPage from "./running-dynamics/RunningDynamicsPage";
import { ActivityAnalysisLinkProvider } from "./activity-analysis-link-context";
import { BestIntervals } from "./BestIntervals";
import { GenericActivityDataNotice } from "@/components/activities/generic-activity-data-notice";

// 详情页 tabs 只维护稳定 value 和图标，显示文案统一从 i18n 读取。
const tabItems = [
  { value: "overview", icon: ChartBarLineIcon },
  { value: "lap", icon: LeftToRightListNumberIcon },
  { value: "heartrate", icon: HealthIcon },
  { value: "power", icon: FlashIcon },
  { value: "pace", icon: DashboardSpeed01Icon },
  { value: "runningDynamics", icon: RunningShoesIcon },
  { value: "bestIntervals", icon: TrophyIcon },
  { value: "timeline", icon: ChartLineData02Icon },
] as const;

function TimelineLoading() {
  const t = useTranslations("ActivityDetail");
  return (
    <div
      role="status"
      className="flex min-h-72 items-center justify-center text-sm text-muted-foreground"
    >
      {t("loading")}
    </div>
  );
}

const ActivityTimeline = dynamic(() => import("./timeline/activity-timeline"), {
  loading: TimelineLoading,
});
const SwimOverview = dynamic(() => import("./swim/swim-overview"));

const RUNNING_DYNAMICS_METRICS = [
  "cadence",
  "stepLength",
  "verticalOscillation",
  "verticalRatio",
  "stanceTime",
  "flightTime",
  "flightRatio",
  "totalSteps",
] as const;

type ActivityDetailPreview = {
  section: ActivityDetailSection;
  onSectionChange: (section: ActivityDetailSection) => void;
  focus?: CoachActivityFocus;
};

export function ActivityDetailContent({
  activity,
  activityId,
  preview,
  initialSection,
  presentation = "page",
  showPlanned = true,
}: {
  activity: Activity | undefined;
  activityId: string;
  preview?: ActivityDetailPreview;
  initialSection?: ActivityDetailSection;
  presentation?: "page" | "embedded";
  showPlanned?: boolean;
}) {
  const queryClient = useQueryClient();
  const [pageSection, setPageSection] = useState<ActivityDetailSection>(
    initialSection ?? "overview",
  );
  const tabScroller = useRef<HTMLDivElement>(null);
  const tabTriggerRefs = useRef(new Map<string, HTMLButtonElement>());
  useEffect(() => {
    setPageSection(initialSection ?? "overview");
  }, [activityId, initialSection]);
  const readOnly = Boolean(preview);
  const embedded = presentation === "embedded";
  const selectedSection = preview?.section ?? pageSection;
  const { charts: dataChartConfig } = useActivityDataChartConfig();

  // 针对活动类型，获取对应的活动详情策略
  const detailPolicy = getActivityDetailPolicy(activity);
  const isSwimming = detailPolicy.group === "SWIM";
  const candidateDataCharts = getActivityDataChartsForSport(
    activity?.sportType,
  ).filter((chart) => isActivityDataChartAllowed(activity, chart.id));
  const requestedMetrics = Array.from(
    new Set([
      ...candidateDataCharts.map((chart) => chart.metric),
      ...(detailPolicy.group === "RUN" ? RUNNING_DYNAMICS_METRICS : []),
    ]),
  );
  const { availableMetrics, isLoading: isChartAvailabilityLoading } =
    useActivityMetricAvailability(activityId, requestedMetrics);
  const availableDataCharts = candidateDataCharts.filter((chart) =>
    availableMetrics.has(chart.metric),
  );
  const visibleDataCharts = getVisibleActivityDataCharts(
    activity?.sportType,
    dataChartConfig,
  ).filter(
    (chart) => isActivityDataChartAllowed(activity, chart.id),
  );
  const hasRunningDynamics = RUNNING_DYNAMICS_METRICS.some((metric) =>
    availableMetrics.has(metric),
  );
  const availableTabs = tabItems.filter(
    (item) =>
      (!embedded || item.value !== "timeline") &&
      (isActivityDetailTabVisible(activity, item.value) ||
        (isSwimming && item.value === "lap" && Boolean(activity?.laps?.length))) &&
      (item.value !== "runningDynamics" ||
        (!isChartAvailabilityLoading && hasRunningDynamics)),
  );
  const t = useTranslations("ActivityDetail");
  const tSidebar = useTranslations("sidebar");
  const tOverview = useTranslations("Overview");
  const canConfigureOverview = !isChartAvailabilityLoading && availableDataCharts.length > 0;
  const visibleTabs = tabItems.filter((item) =>
    (!embedded || item.value !== "timeline") &&
    (availableTabs.includes(item) || item.value === preview?.section),
  );
  const sections = preview?.section === "map"
    ? [...visibleTabs, { value: "map", icon: Location01Icon } as const]
    : visibleTabs;
  const activeSection = sections.some((item) => item.value === selectedSection)
    ? selectedSection
    : "overview";
  const hasSection = (section: ActivityDetailSection) => section === "map"
    ? detailPolicy.showMap
    : availableTabs.some((item) => item.value === section);
  const hasOverviewWeather = Boolean(
    activity?.weather &&
      (activity.weather.status === "AVAILABLE" ||
        activity.weather.status === "PENDING"),
  );
  const activitySportCode =
    activity?.subSportType ??
    activity?.sportDefinitionCode ??
    activity?.sportType;
  const isStrengthActivity =
    activitySportCode === "STRENGTH_TRAINING" ||
    activitySportCode === "STRENGTH";
  const hasCachedOverviewChartData = visibleDataCharts.some((chart) => {
    const cached = queryClient.getQueryData<{ rows?: unknown[] }>(
      queryKeys.activity.metricSeries(activityId, chart.metric),
    );
    return Array.isArray(cached?.rows) && cached.rows.length > 0;
  });
  const hasOverviewCharts =
    isChartAvailabilityLoading ||
    hasCachedOverviewChartData ||
    availableDataCharts.some((chart) =>
      visibleDataCharts.some((visible) => visible.id === chart.id),
    );
  const hasHiddenConfigurableCharts =
    !embedded && !readOnly && canConfigureOverview && !hasOverviewCharts;
  const hasOverviewContent =
    isSwimming ||
    hasOverviewWeather ||
    isStrengthActivity ||
    hasOverviewCharts ||
    hasHiddenConfigurableCharts;
  const rawVisibleSections = embedded
    ? sections.filter(({ value }) => hasSection(value))
    : sections;
  const nonOverviewSections = rawVisibleSections.filter(
    ({ value }) => value !== "overview",
  );
  const visibleSections =
    !hasOverviewContent &&
    preview?.section !== "overview" &&
    nonOverviewSections.length > 0
      ? nonOverviewSections
      : rawVisibleSections;
  const resolvedActiveSection = visibleSections.some(
    (item) => item.value === activeSection,
  )
    ? activeSection
    : (visibleSections[0]?.value ?? "overview");

  useEffect(() => {
    const scroller = tabScroller.current;
    const activeTrigger = tabTriggerRefs.current.get(resolvedActiveSection);
    if (!scroller || !activeTrigger || !scroller.scrollTo) return;
    const viewport = scroller.getBoundingClientRect();
    const tab = activeTrigger.getBoundingClientRect();
    const delta = tab.left < viewport.left
      ? tab.left - viewport.left
      : Math.max(0, tab.right - viewport.right);
    if (delta) scroller.scrollTo({ left: scroller.scrollLeft + delta });
  }, [resolvedActiveSection]);

  const panels: Record<ActivityDetailSection, ReactNode> = {
    overview: (
      <div className="space-y-4">
        {isSwimming ? <SwimOverview /> : null}
        <ActivityWeatherCard weather={activity?.weather} />
        {activity ? (
          <ActivityStrengthSection
            activity={activity}
            showPlanned={showPlanned}
            presentation={presentation}
            readOnly={readOnly}
          />
        ) : null}
        {hasOverviewCharts && visibleDataCharts.length > 0 ? (
          <div className="grid w-full grid-cols-1 gap-3 pc:gap-4">
            {visibleDataCharts.map((chart) => (
              <ActivityDataChart key={chart.id} activityId={activityId} chartId={chart.id} />
            ))}
          </div>
        ) : hasHiddenConfigurableCharts &&
          !isSwimming &&
          !hasOverviewWeather &&
          !isStrengthActivity ? (
          <div
            data-testid="overview-hidden-charts-recovery"
            className="flex items-center justify-between gap-3 rounded-card bg-surface px-4 py-3 text-caption text-muted-foreground"
          >
            <span>{tOverview("noData")}</span>
            <ActivityConfigDialog defaultTab="dataCharts" tabs={["dataCharts"]} />
          </div>
        ) : null}
      </div>
    ),
    timeline: activity ? (
      <ActivityTimeline
        key={`${activityId}:${JSON.stringify(preview?.focus ?? null)}`}
        activity={activity}
        activityId={activityId}
        initialFocus={preview?.focus}
        readOnly={readOnly}
      />
    ) : null,
    bestIntervals: <BestIntervals activityId={activityId} />,
    lap: activity ? <ActivityLaps laps={activity.laps || []} sportType={activity.sportType} /> : null,
    heartrate: <HeartRatePage />,
    power: <PowerZones />,
    pace: <PacePage />,
    runningDynamics: <RunningDynamicsPage activityId={activityId} availableMetrics={availableMetrics} />,
    map: <ActivityMap showEmpty />,
  };

  return (
    <ActivityAnalysisLinkProvider>
      <div className="@container/activity-detail flex w-full min-w-0 flex-col gap-3">
        {!embedded ? <div className="flex min-w-0 flex-col gap-4">
          <section className="flex flex-col gap-4">
            <div className="px-1 py-1">
              {activity ? <ActivityHeader activity={activity} readOnly={readOnly} /> : null}
            </div>
            {isSwimming ? null : <Overview />}
            {activity ? (
              <GenericActivityDataNotice activity={activity} />
            ) : null}
          </section>

        </div> : null}

        {!embedded && detailPolicy.showMap && activeSection !== "map" ? <ActivityMap /> : null}

        <Tabs
          value={resolvedActiveSection}
          onValueChange={(value) => {
            const section = visibleSections.find((item) => item.value === value)?.value;
            if (section) (preview?.onSectionChange ?? setPageSection)(section);
          }}
          activationMode={preview ? "manual" : "automatic"}
          className="min-w-0 space-y-3"
        >
          <div className="flex min-w-0 items-center gap-2">
            <div ref={tabScroller} className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <TabsList
                aria-label={t("title")}
                className="inline-flex h-auto w-max min-w-full flex-nowrap justify-start gap-1 rounded-control bg-surface p-1"
              >
                {visibleSections.map(({ value, icon }) => (
                  <TabsTrigger
                    key={value}
                    ref={(node) => {
                      if (node) tabTriggerRefs.current.set(value, node);
                      else tabTriggerRefs.current.delete(value);
                    }}
                    className={cn(
                      "relative shrink-0 whitespace-nowrap rounded-control bg-transparent text-muted-foreground shadow-none transition-colors hover:text-foreground data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-card",
                      embedded
                        ? "min-h-11 min-w-11 gap-2 px-3 py-2 text-mobile-body"
                        : "gap-2 px-3 py-2 text-mobile-caption pc:text-caption",
                    )}
                    value={value}
                  >
                    <HugeIcon icon={icon} aria-hidden className="size-3.5 shrink-0" />
                    {value === "map" ? tSidebar("map") : t(`tabs.${value}`)}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
            {!embedded && !readOnly && resolvedActiveSection === "overview" && canConfigureOverview ? (
              <ActivityConfigDialog defaultTab="dataCharts" tabs={["dataCharts"]} />
            ) : null}
          </div>
          {visibleSections.map(({ value }) => (
            <TabsContent key={value} value={value} className={cn("min-w-0 space-y-3", embedded && "min-h-[65dvh]")}>
              {hasSection(value) ? (
                <Suspense fallback={<div role="status">{t("loading")}</div>}>
                  {panels[value]}
                </Suspense>
              ) : (
                <p role="status" className="p-3 text-sm text-muted-foreground">{tOverview("noData")}</p>
              )}
            </TabsContent>
          ))}
        </Tabs>
      </div>
    </ActivityAnalysisLinkProvider>
  );
}

export default function CommonActivityDetail() {
  const activityId = useActivityId() || "";
  const searchParams = useSearchParams();
  const initialSection =
    resolveActivityDetailSectionParam(searchParams?.get("section")) ??
    undefined;
  const { data: activity, isLoading } = useGetActivity(activityId);
  if (isLoading) return <TimelineLoading />;

  return (
    <main className="mx-auto w-full max-w-7xl pb-10">
      <ActivityDetailContent
        activity={activity}
        activityId={activityId}
        initialSection={initialSection}
      />
    </main>
  );
}
