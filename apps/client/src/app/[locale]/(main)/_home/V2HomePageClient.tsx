"use client";

import { chartReadDenied } from "@/api/chart-read";
import { ChartRetry } from "@/components/charts/ChartRetry";
import type { HomeWidgetItem } from "@shared/home-workbench";
import { cn } from "@/lib/utils";
import {
  SectionCard,
  SectionHeader,
  SectionSurfaceBlock,
  sectionActionClassName,
} from "@/components/ui/section-header";
import {
  TodayDot,
  todayColumnBgClassName,
  todayDateLabelClassName,
} from "@/components/ui/today-highlight";

import { Skeleton } from "@/components/ui/skeleton";
import {
  ChartCardSkeleton,
  ChartSkeleton,
  MetricMiniCardSkeleton,
  WeeklyLoadCardSkeleton,
} from "@/components/charts/ChartSkeleton";
import {
  generatedPlanThrough,
  isRollingPlan,
  type PlanPlanning,
} from "@/lib/rolling-plan";
import {
  Add01Icon,
  ArrowRight02Icon,
  FlashIcon,
  HealthIcon,
  HelpCircleIcon,
  Link02Icon,
  Route02Icon,
  TradeUpIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Link, useRouter } from "@/i18n/navigation";
import { PlanCreateLauncher } from "@/components/plan/plan-create-launcher";
import {
  HomeOnboardingHandoff,
  HomeOnboardingStarterSlot,
  shouldShowHomeZeroActivityStarter,
} from "./components/HomeOnboardingHandoff";
import dayjs from "dayjs";
import { toast } from "sonner";
import { useLocale, useTranslations } from "next-intl";
import {
  getV2Home,
  type HomeMetricSport,
  type V2HomeTodayAdvice,
  type V2HomeResponse,
  type V2HomePlanWorkout,
} from "@/api/v2-home";
import {HomeChartDialog, ChartTitle} from "./components/HomeChartControls";
import {HomeLoadTrend,type LoadDetail} from "./components/HomeLoadTrend";
import { usePMCData } from "@/api/usePMC";
import type {
  AiTodaySuggestionResponse,
  TodaySuggestionAccessState,
  TodaySuggestionPayloadV3,
  TodaySuggestionRefreshState,
} from "@/api/ai-today-suggestion";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useHomeTodayAdvice } from "./use-home-today-advice";
import {
  getV2ActivitiesFeed,
  type V2ActivityListItem,
} from "@/api/v2-activities";
import { TimezoneProfilePromptDialog } from "./components/timezone-profile-prompt-dialog";
import { HomeSuggestionCardStack } from "./components/home-suggestion-card-stack";
import { HomeContinuationProposalCard } from "./components/home-continuation-proposal-card";
import {
  formatHomeMonthDay,
  formatHomeWeekday,
} from "./home-weekly-summary";
import { useLinkedWorkoutMetrics } from "@/hooks/use-linked-workout-metrics";
import { buildDailyActualLoadMap } from "@/lib/linked-workout-metrics";
import { ActivityUploadCard } from "@/components/activities/ActivityUploadCard";
import { DeferredMount } from "@/components/deferred-mount";
import {
  estimateWorkoutDurationSeconds,
  formatWorkoutDuration,
} from "@/lib/workout-display-utils";
import { usePlanWorkoutActions } from "@/hooks/usePlanWorkoutActions";
import { useSetPageTitle } from "@/hooks/useSetPageTitle";
import { useDeviceTimezone } from "@/hooks/use-device-timezone";
import { useIsMobile, useMobileViewport } from "@/hooks/use-mobile";
import { useChartPalette } from "@/hooks/useChartPalette";
import { useStore, type TimeFormat } from "@/lib/store";
import { queryKeys } from "@/lib/query-keys";
import { MobilePullToRefresh } from "@/components/mobile-app/components/MobilePullToRefresh";
import { invalidateActivityDerivedCaches } from "@/lib/query-invalidation";
import { MapThumbnail } from "@/components/activities/map-thumbnail";
import { formatLocalMonthDayClock } from "@/lib/time-format";
import { formatSecondsToTime } from "@/utils/timeFormatter";
import type { SportType } from "@/api/activities";
import { getHomeWeekRange } from "./home-week-range";
import { getLocalizedActivityTitle } from "@/lib/activity-title";
import { resolveLinkedActivityTitleDisplay } from "@shared/activity-title";
import { AiDataConsentReminder } from "@/components/ai-consent/AiDataConsentReminder";
import { PlanWorkoutListRow } from "@/components/plan/plan-workout-list-row";
import { WorkoutMiniChart } from "@/components/plan/mobile-plan-workout-row";
import { getPlanWorkoutDisplayKind } from "@/components/plan/detail/plan-detail-utils";
import { WorkoutActionConfirm } from "@/components/plan/workout-action-confirm";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { useHomeWorkbenchConfig } from "@/hooks/useHomeWorkbenchConfig";
import { isHomeWidgetQuery } from "./home-widget-queries";
import { MobileHomeHeaderControls } from "./components/MobileHomeHeaderControls";
import {
  HomeEditModeContentGuard,
  HomeWorkbenchSections,
} from "./components/HomeWorkbenchLeftSections";
import { parseHomeMetricDeepLink } from "./home-metric-deeplink";
import { resolveWorkoutSportLabelKind } from "@/lib/workout-sport-label";

const HomeWorkbenchConfigurator = dynamic(
  () =>
    import("./components/HomeWorkbenchConfigurator").then(
      (module) => module.HomeWorkbenchConfigurator,
    ),
  { ssr: false },
);

const DeepAnalyticsWidget = dynamic(
  () =>
    import("./components/DeepAnalyticsWidget").then(
      (module) => module.DeepAnalyticsWidget,
    ),
  {
    ssr: false,
    loading: () => <ChartCardSkeleton variant="area" heightClassName="h-[220px]" />,
  },
);

type TranslateFn = ReturnType<typeof useTranslations>;

const HomeWeeklyLoadChart = dynamic(
  () =>
    import("./components/home-weekly-load-chart").then(
      (module) => module.HomeWeeklyLoadChart,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="h-[130px] px-2 pt-2 pb-1 md:h-44">
        <ChartSkeleton variant="bar" barCount={7} />
      </div>
    ),
  },
);

const FitnessStateMiniCards = dynamic(() => import("./FitnessStateMiniCards"), {
  loading: () => (
    <div className="flex flex-col gap-3">
      <MetricMiniCardSkeleton />
      <MetricMiniCardSkeleton />
      <MetricMiniCardSkeleton />
    </div>
  ),
});

const MobileHealthOverviewSection = dynamic(
  () =>
    import("@/components/health/HealthOverviewSection").then(
      (module) => module.HealthOverviewSection,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="space-y-3" aria-hidden="true">
        <Skeleton className="h-4 w-24" />
        <ChartCardSkeleton variant="area" heightClassName="h-[220px]" />
      </div>
    ),
  },
);

const ViewWorkoutDialog = dynamic(
  () =>
    import("@/components/plan/view-workout-dialog").then(
      (module) => module.ViewWorkoutDialog,
    ),
  { ssr: false },
);

/**
 * 构建首页数据
 * @param t 翻译函数
 * @returns 首页数据
 */
function buildHomeData(t: TranslateFn) {
  const todayKey = dayjs().format("YYYY-MM-DD");
  return {
    aiTodaySuggestion: {
      title: t("aiTodaySuggestion.title"),
      headline: undefined as string | undefined,
      summary: "",
      tags: [] as string[],
      weatherAttribution: null as
        | V2HomeTodayAdvice["weatherAttribution"]
        | null,
      payload: null as TodaySuggestionPayloadV3 | null,
    },
    recentActivity: {
      id: "",
      title: t("recentActivity.title"),
      sportType: "UNKNOWN" as V2ActivityListItem["sportType"],
      subSportType: null as string | null,
      time: t("recentActivity.time"),
      summary: t("recentActivity.summary"),
      status: t("recentActivity.status"),
      href: null as string | null,
      mapThumbnailDarkUrl: null as string | null,
      mapThumbnailUrl: null as string | null,
    },
    currentPlan: {
      planning: null as PlanPlanning | null,
      title: t("currentPlan.title"),
      cycle: t("currentPlan.cycle"),
      weekLabel: t("currentPlan.weekLabel"),
      todayFocus: t("currentPlan.noWorkoutToday"),
      weekTargetLoad: 0,
      totalWorkouts: 0,
      completedWorkouts: 0,
      metaSummary: "",
      nextSessionLabel: t("currentPlan.nextSession"),
      nextSessionTitle: t("currentPlan.noUpcomingSession"),
      nextSessionDate: null as string | null,
    },
    loadComparison: {
      days: [
        { day: t("weekday.mon"), planned: 0, actual: null },
        { day: t("weekday.tue"), planned: 0, actual: null },
        { day: t("weekday.wed"), planned: 0, actual: null },
        { day: t("weekday.thu"), planned: 0, actual: null },
        { day: t("weekday.fri"), planned: 0, actual: null },
        { day: t("weekday.sat"), planned: 0, actual: null },
        { day: t("weekday.sun"), planned: 0, actual: null },
      ],
    },
    today: {
      isoDate: todayKey,
      date: t("today.date"),
      weekday: t("today.weekday"),
      plannedWorkouts: [] as Array<{
        id: string;
        planId: string | null;
        title: string;
        sport: string;
        duration: string;
        sessionCount: number;
        description: string;
        status: string;
        linkedActivity: string | null;
        estimatedLoad: number | null;
        dayOffset: number;
        sessionIndex: number;
        rawStatus: "PLANNED" | "IN_PROGRESS" | "DONE" | "SKIPPED" | "MOVED";
        rawText: string;
        rawNotes: string | null;
        rawName: string | null;
        rawSportType:
          | "RUN"
          | "CYCLING"
          | "SWIM"
          | "STRETCHING"
          | "STRENGTH"
          | "UNKNOWN";
        structure: V2HomePlanWorkout["structure"];
        estimatedLoadInputs: V2HomePlanWorkout["estimatedLoadInputs"];
      }>,
    },
    summaryMetrics: [
      {
        key: "pmc",
        title: t("summaryMetrics.pmc.title"),
        label: t("summaryMetrics.pmc.label"),
        value: "--",
        hint: t("summaryMetrics.pmc.hint"),
        mobileValue: "--",
        mobileHint: t("summaryMetrics.pmc.hint"),
        href: "/metrics/pmc",
        desktopHref: "/pmc",
        icon: TradeUpIcon,
      },
      {
        key: "power",
        title: t("summaryMetrics.power.title"),
        label: t("summaryMetrics.power.label"),
        value: "--",
        hint: t("summaryMetrics.power.hint"),
        mobileValue: "--",
        mobileHint: t("summaryMetrics.power.hint"),
        href: "/metrics/power",
        desktopHref: "/power",
        icon: FlashIcon,
      },
      {
        key: "speed",
        title: t("summaryMetrics.speed.title"),
        label: t("summaryMetrics.speed.label"),
        value: "--",
        hint: t("summaryMetrics.speed.hint"),
        mobileValue: "--",
        mobileHint: t("summaryMetrics.speed.hint"),
        href: "/metrics/pace",
        desktopHref: "/pace",
        icon: Route02Icon,
      },
      {
        key: "hr",
        title: t("summaryMetrics.hr.title"),
        label: t("summaryMetrics.hr.label"),
        value: t("summaryMetrics.hr.value"),
        hint: t("summaryMetrics.hr.hint"),
        mobileValue: "--",
        mobileHint: t("summaryMetrics.hr.hint"),
        href: "/metrics/hr",
        desktopHref: "/heart-rate",
        icon: HealthIcon,
      },
    ],
  };
}
/**
 * 节点标题
 * @param title 标题
 * @param action 操作按钮
 * @param t 翻译函数
 * @returns
 */
function SectionTitle({ title, action, t }: { title: string; action?: string; t: TranslateFn }) {
  return (
    <SectionHeader
      title={title}
      action={
        action ? (
          <button
            type="button"
            onClick={() => toast.message(t("toast.inProgress"))}
            className={sectionActionClassName}
          >
            {action}
            <HugeIcon icon={ArrowRight02Icon} className="size-3.5" aria-hidden="true" />
          </button>
        ) : undefined
      }
    />
  );
}
/**
 * 软面板
 * @param children 子元素
 * @param className 类名
 * @returns
 */
function SoftPanel({
  children,
  className = "",
  header,
}: {
  children: ReactNode;
  className?: string;
  header?: ReactNode;
}) {
  return header ? (
    <section>
      {header}
      <div className={className}>{children}</div>
    </section>
  ) : (
    <section className={className}>{children}</section>
  );
}
export function matchesHomeDeepLinkWidget(
  widget: HomeWidgetItem,
  deepLink: ReturnType<typeof parseHomeMetricDeepLink>,
): boolean {
  if (!deepLink) return false;
  if (widget.type !== "deep_analytics") return false;
  if (widget.metricKey !== deepLink.widgetKey) return false;
  if (deepLink.sport && widget.sportType !== deepLink.sport) {
    return false;
  }
  return true;
}

export function resolveHomeDeepLinkTargetWidgetId(
  sections: ReadonlyArray<{ widgets: ReadonlyArray<HomeWidgetItem> }>,
  deepLink: ReturnType<typeof parseHomeMetricDeepLink>,
): string | null {
  if (!deepLink) return null;
  for (const section of sections) {
    for (const widget of section.widgets) {
      if (matchesHomeDeepLinkWidget(widget, deepLink)) {
        return widget.id;
      }
    }
  }
  return null;
}

export function seedV2HomeQueryCache(
  queryClient: ReturnType<typeof useQueryClient>,
  sourceData: V2HomeResponse,
  options?: { updatedAt?: number },
) {
  const updatedAt = options?.updatedAt ?? Date.now();
  const seedIfAbsent = <T,>(
    queryKey: readonly unknown[],
    value: T | null | undefined,
  ) => {
    if (value === undefined || value === null) return;
    if (queryClient.getQueryData(queryKey) !== undefined) return;
    queryClient.setQueryData(queryKey, value, { updatedAt });
  };
  seedIfAbsent(queryKeys.pmc.fitnessStatus(), sourceData.fitnessStatus);
  seedIfAbsent(queryKeys.pmc.extremes(), sourceData.pmcExtremes);
  seedIfAbsent(queryKeys.user.settings(), sourceData.userSettings);
  if (sourceData.sportProfiles?.RUN) {
    seedIfAbsent(queryKeys.user.profile("RUN"), sourceData.sportProfiles.RUN);
  }
  if (sourceData.sportProfiles?.CYCLING) {
    seedIfAbsent(
      queryKeys.user.profile("CYCLING"),
      sourceData.sportProfiles.CYCLING,
    );
  }
  if (sourceData.sportProfiles?.SWIM) {
    seedIfAbsent(queryKeys.user.profile("SWIM"), sourceData.sportProfiles.SWIM);
  }
  // HOME-01: Never overwrite an existing cached AI consent decision.
  seedIfAbsent(queryKeys.ai.dataConsent(), sourceData.aiDataConsent);
}

/**
 * 加载对比图表
 * @param t 翻译函数
 * @param homeData 首页数据
 * @returns
 */
function LoadComparisonChart({
  t,
  homeData,
  plannedWorkouts = [],
  planUnavailable = false,
  retryPlan,
}: {
  t: TranslateFn;
  homeData: ReturnType<typeof buildHomeData>;
  plannedWorkouts?: V2HomePlanWorkout[];
  planUnavailable?: boolean;
  retryPlan?: () => void;
}) {
  const locale = useLocale();
  const isMobileViewport = useMobileViewport();
  const { progressColors } = useChartPalette();
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [detail,setDetail] = useState<LoadDetail>();
  const labels = useTranslations("V2HomePage.overviewChart");
  const todayKey = String(homeData.today.isoDate).slice(0, 10);
  const { startDate, endDate, dateKeys } = useMemo(
    () => getHomeWeekRange(dayjs(todayKey)),
    [todayKey],
  );
  const {
    data: actualData,
    error: pmcError,
    isPaused: pmcOffline,
    isFetching: pmcFetching,
    isPending: pmcPending,
    isPlaceholderData: pmcPlaceholder,
    isError: isPmcError,
    refetch: refetchPmc,
  } = usePMCData({ startDate, endDate }, { chartRead: true });
  const pmcData = chartReadDenied(pmcError) ? undefined : actualData;
  const isPmcLoading = (pmcPending || pmcPlaceholder) && !pmcOffline;
  const isActualLoadUnavailable = isPmcError || (pmcOffline && (!pmcData || pmcPlaceholder));
  const hideActualLoad = isPmcLoading || isActualLoadUnavailable;
  const pmcByDate = useMemo(
    () =>
      new Map(
        (pmcData ?? []).map((item) => [String(item.date).slice(0, 10), item]),
      ),
    [pmcData],
  );
  const dailyActualLoadByDate = useMemo(
    () => (pmcData ? buildDailyActualLoadMap(pmcData) : undefined),
    [pmcData],
  );
  const { metrics: weeklyMetrics } = useLinkedWorkoutMetrics({
    workouts: plannedWorkouts,
    dailyActualLoadByDate,
    dateKeys,
    todayKey,
  });
  const chartPoints = useMemo(
    () =>
      weeklyMetrics.days.map((day, index) => ({
        key: day.dateKey,
        label: homeData.loadComparison.days[index]?.day ?? day.dateKey,
        actual: day.actualLoad,
        planned: day.plannedLoad,
        activityCount: isActualLoadUnavailable
          ? day.completedCount
          : (pmcByDate.get(day.dateKey)?.activityCount ?? day.completedCount),
      })),
    [
      weeklyMetrics.days,
      homeData.loadComparison.days,
      isActualLoadUnavailable,
      pmcByDate,
    ],
  );
  const hasData = chartPoints.some(
    (point) => point.actual > 0 || point.planned > 0,
  );
  const plannedLoadRounded = Math.round(weeklyMetrics.plannedLoad);
  const actualLoadRounded = hideActualLoad
    ? null
    : Math.round(weeklyMetrics.actualLoad);
  const hideSessions = hideActualLoad || planUnavailable;
  const sessionBarHeight = 22;
  const sessionCountScale = Math.max(
    1,
    ...weeklyMetrics.days.map((day) =>
      Math.max(day.completedCount, day.plannedCount),
    ),
  );
  const loadProgress =
    !hideActualLoad && weeklyMetrics.plannedLoad > 0
      ? Math.min(
          100,
          Math.round(
            (weeklyMetrics.actualLoad / weeklyMetrics.plannedLoad) * 100,
          ),
        )
      : null;
  const selectedPoint =
    chartPoints.find(
      (point) =>
        point.key ===
        (isMobileViewport ? (selectedDate ?? todayKey) : todayKey),
    ) ?? chartPoints.find((point) => point.key === todayKey);
  const chartDateFormat = new Intl.DateTimeFormat(locale, {
    month: "numeric",
    day: "numeric",
  });
  const weekday = useMemo(() => new Intl.DateTimeFormat(locale, { weekday: "narrow" }), [locale]);
  const visibleChartPoints = chartPoints.map((point) => ({
    ...point,
    actual: hideActualLoad ? null : point.actual,
    label: isMobileViewport ? chartDateFormat.format(dayjs(point.key).toDate()) : point.label,
  }));
  const formatLoad = (value: number | undefined) =>
    value == null
      ? "—"
      : new Intl.NumberFormat(locale, {
          maximumFractionDigits: Math.abs(value) >= 100 ? 0 : 1,
        }).format(value);

  return (
    <SectionCard
      className="@container/weekly-load p-3 @min-[480px]/weekly-load:p-4"
      contentClassName="flex flex-col gap-2 @min-[480px]/weekly-load:gap-3"
      header={
        <SectionHeader
          inset
          className="min-h-8 pb-2 @min-[480px]/weekly-load:pb-3"
          title={
            <span className="inline-flex items-center gap-1">
              <ChartTitle
                title={isMobileViewport ? t("load.loadUnit") : t("load.chartTitle")}
                onClick={() => setDetail("comparison")}
              />
              <TooltipProvider delayDuration={150}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-label={t("load.loadUnitHintLabel")}
                      className="inline-flex size-5 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <HugeIcon
                        icon={HelpCircleIcon}
                        className="size-3.5"
                        aria-hidden="true"
                      />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs text-caption">
                    {t("load.loadUnitHint")}
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </span>
          }
        />
      }
    >
      {detail && <HomeChartDialog open onOpenChange={open=>{if(!open)setDetail(undefined);}}
        title={detail==="comparison"?labels("loadComparisonTitle"):detail==="load"?labels("dailyLoadTitle"):t("workbenchWidgets.count")}>
        <HomeLoadTrend metric={detail} today={todayKey}
          week={chartPoints.map((point,i)=>({date:point.key,actual:point.actual,planned:point.planned,completed:weeklyMetrics.days[i].completedCount}))}
          loading={isPmcLoading && detail!=="sessions"} unavailable={!!((detail!=="load" && planUnavailable) || (detail!=="sessions" && isActualLoadUnavailable))}/>
      </HomeChartDialog>}
      <div
        data-testid="home-weekly-load-stats"
        className="grid grid-cols-1 items-stretch gap-2 @min-[17rem]/weekly-load:grid-cols-2 @min-[480px]/weekly-load:gap-3"
      >
        <SectionSurfaceBlock className="@container/weekly-stat flex h-full min-w-0 flex-col justify-between overflow-x-clip p-2 @min-[480px]/weekly-load:p-3">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
              <div className="min-w-0 text-caption font-medium text-muted-foreground">
                <button type="button" aria-haspopup="dialog" className="hover:text-primary" onClick={() => setDetail("load")}>
                  {isMobileViewport ? t("load.chartTitle") : t("load.weeklyTrainingLoad")} ›
                </button>
              </div>
              {hideActualLoad ? null : plannedLoadRounded > 0 ? (
                <div className="shrink-0 whitespace-nowrap text-right text-caption tabular-nums text-muted-foreground">
                  {t("load.goal")} {plannedLoadRounded}
                </div>
              ) : planUnavailable ? (
                <div className="shrink-0 text-right text-caption text-muted-foreground">
                  —
                </div>
              ) : (
                <div className="min-w-0 text-right text-caption text-muted-foreground">
                  {t("load.noPlanTarget")}
                </div>
              )}
            </div>
            <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
              <div className="flex min-w-0 items-baseline gap-1">
                <span
                  data-testid="home-weekly-load"
                  className="shrink-0 text-title font-semibold leading-none tabular-nums text-load"
                >
                  {actualLoadRounded === null ? "—" : actualLoadRounded}
                </span>
                <span className="truncate text-caption text-muted-foreground">
                  {t("load.loadUnit")}
                </span>
              </div>
              {loadProgress !== null ? (
                <div className="shrink-0 text-right text-caption font-semibold tabular-nums text-success">
                  {loadProgress}%
                </div>
              ) : null}
            </div>
          </div>
          {plannedLoadRounded > 0 && loadProgress !== null ? (
            <div className="mt-2">
              <div
                data-progress-track={progressColors.optimal.track}
                className="h-2 w-full overflow-hidden rounded-full"
                style={{
                  backgroundColor: `var(--progress-optimal-track, ${progressColors.optimal.track})`,
                }}
              >
                <div
                  aria-label={t("load.weeklyTrainingLoad")}
                  aria-valuemax={100}
                  aria-valuemin={0}
                  aria-valuenow={loadProgress}
                  data-progress-fill={progressColors.optimal.fill}
                  className="h-full rounded-full transition-[width] duration-300"
                  role="progressbar"
                  style={{
                    width: `${loadProgress}%`,
                    backgroundColor: `var(--progress-optimal-fill, ${progressColors.optimal.fill})`,
                  }}
                />
              </div>
            </div>
          ) : null}
        </SectionSurfaceBlock>

        <SectionSurfaceBlock className="@container/weekly-stat flex h-full min-w-0 flex-col justify-between overflow-x-clip p-2 @min-[480px]/weekly-load:p-3">
          <div className="flex min-w-0 flex-col gap-1 @min-[220px]/weekly-stat:flex-row @min-[220px]/weekly-stat:flex-wrap @min-[220px]/weekly-stat:items-baseline @min-[220px]/weekly-stat:justify-between @min-[220px]/weekly-stat:gap-x-2 @min-[220px]/weekly-stat:gap-y-1">
            <div className="min-w-0 text-caption font-medium text-muted-foreground">
              <button type="button" aria-haspopup="dialog" className="hover:text-primary" onClick={()=>setDetail("sessions")}>{t("load.weeklySessionCount")} ›</button>
            </div>
            <div className="flex min-w-0 flex-wrap items-baseline gap-1 tabular-nums @min-[220px]/weekly-stat:text-right">
              <span className="text-body font-semibold leading-none text-foreground">
                {hideSessions ? "—" : weeklyMetrics.completedCount}
              </span>
              {!hideSessions && weeklyMetrics.plannedCount > 0 ? (
                <span className="text-caption text-muted-foreground">
                  / {weeklyMetrics.plannedCount}
                </span>
              ) : null}
              <span className="text-caption text-muted-foreground">
                {!hideSessions && weeklyMetrics.plannedCount > 0
                  ? `${t("load.completedLabel")}/${t("load.goal")}`
                  : t("load.completedLabel")}
              </span>
            </div>
          </div>
          <div className="relative mt-2 flex min-w-0 items-stretch justify-between gap-0 @min-[200px]/weekly-stat:gap-1">
            {planUnavailable && retryPlan && !isActualLoadUnavailable && (
              <ChartRetry
                className="absolute inset-x-0 top-0 z-10 gap-1"
                role="alert"
                onRetry={retryPlan}
              />
            )}
            {weeklyMetrics.days.map((day, index) => {
              const actual = hideSessions ? 0 : day.completedCount;
              const planned = hideSessions ? 0 : day.plannedCount;
              const plannedHeight = Math.max(
                6,
                Math.round((Math.max(actual, planned) / sessionCountScale) * sessionBarHeight),
              );
              const completedRatio =
                Math.max(actual, planned) > 0
                  ? actual / Math.max(actual, planned)
                  : 0;
              const isToday = day.dateKey === todayKey;
              return (
                <div
                  key={day.dateKey}
                  aria-current={isToday ? "date" : undefined}
                  className={cn(
                    "flex min-w-0 flex-1 flex-col items-center justify-end px-0 py-1 text-center @min-[240px]/weekly-stat:px-1",
                    isToday && todayColumnBgClassName,
                  )}
                >
                  <div
                    aria-hidden="true"
                    className={cn("mx-auto flex w-full max-w-3 items-end overflow-hidden rounded-t-sm bg-track", planUnavailable && "invisible")}
                    style={{ height: plannedHeight, marginTop: sessionBarHeight - plannedHeight }}
                  >
                    <div
                      data-progress-fill={progressColors.optimal.fill}
                      className="w-full"
                      style={{
                        height: plannedHeight * completedRatio,
                        backgroundColor: `var(--progress-optimal-fill, ${progressColors.optimal.fill})`,
                      }}
                    />
                  </div>
                  <div
                    className={cn(
                      "mt-1 max-w-full truncate text-caption leading-none",
                      isToday
                        ? todayDateLabelClassName
                        : "text-muted-foreground",
                    )}
                  >
                    {isMobileViewport ? weekday.format(dayjs(day.dateKey).toDate()) : homeData.loadComparison.days[index]?.day}
                  </div>
                  <div className="mt-1 flex h-2 items-center justify-center">
                    {isToday ? <TodayDot className="h-1.5 w-1.5" /> : null}
                  </div>
                </div>
              );
            })}
          </div>
        </SectionSurfaceBlock>
      </div>
      <SectionSurfaceBlock
        className={cn(
          "relative min-w-0 overflow-x-clip px-2 pb-2 pt-3 @min-[480px]/weekly-load:px-3 @min-[480px]/weekly-load:pb-3 @min-[480px]/weekly-load:pt-4",
          isActualLoadUnavailable && "bg-transparent",
        )}
      >
        <div className="mb-1 flex min-h-4 min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 px-1 text-caption text-muted-foreground @min-[480px]/weekly-load:mb-2 @min-[480px]/weekly-load:gap-3 @min-[480px]/weekly-load:px-4">
          {!hideActualLoad && (
            <>
              <div className="flex min-w-0 flex-wrap items-center gap-3">
                <span className={cn("inline-flex shrink-0 items-center gap-2", isMobileViewport && "order-last")}>
                  <span className="block h-[3px] w-3 shrink-0 rounded-full bg-palette-violet-600 dark:bg-palette-violet-400" />
                  {t("load.actual")}
                </span>
                <span className="inline-flex shrink-0 items-center gap-2">
                  <svg
                    aria-hidden="true"
                    width="12"
                    height="12"
                    viewBox="0 0 12 12"
                    className="shrink-0 text-palette-violet-600 dark:text-palette-violet-400"
                  >
                    <rect
                      x="0.5"
                      y="0.5"
                      width="11"
                      height="11"
                      fill="currentColor"
                      fillOpacity="0.1"
                      stroke="currentColor"
                      strokeOpacity="0.24"
                    />
                    <path
                      d="M1 5L5 1 M1 11L11 1 M7 11L11 7"
                      stroke="currentColor"
                      strokeOpacity="0.42"
                      strokeWidth="1.5"
                    />
                  </svg>
                  {t("load.expected")}
                </span>
              </div>
              <span className="min-w-0 break-words tabular-nums text-muted-foreground">
                {isMobileViewport ? (
                  <>
                    {t("load.expected")}{" "}
                    <strong className="font-semibold text-foreground">
                      {formatLoad(selectedPoint?.planned)}
                    </strong>
                    {" · "}
                    {t("load.actual")}{" "}
                    <strong className="font-semibold text-foreground">
                      {formatLoad(selectedPoint?.actual)}
                    </strong>
                  </>
                ) : (
                  t("load.todayValues", {
                    planned: formatLoad(selectedPoint?.planned),
                    actual: formatLoad(selectedPoint?.actual),
                  })
                )}
              </span>
            </>
          )}
        </div>
        {isActualLoadUnavailable ? (
          <div className="h-[130px] md:h-44">
            <ChartRetry
              className="absolute inset-0"
              offline={pmcOffline}
              retrying={pmcFetching}
              onRetry={() => void refetchPmc({ cancelRefetch: false })}
            />
          </div>
        ) : isPmcLoading ? (
          <div className="h-[130px] px-2 pt-2 pb-1 md:h-44">
            <ChartSkeleton variant="bar" barCount={7} />
          </div>
        ) : hasData ? (
          <HomeWeeklyLoadChart
            compact={isMobileViewport}
            data={visibleChartPoints}
            className="h-[130px] md:h-44"
            xAxisHeight={isMobileViewport ? 24 : 30}
            selectedKey={isMobileViewport ? selectedPoint?.key : undefined}
            onPointSelect={isMobileViewport ? setSelectedDate : undefined}
            actualLabel={t("load.actual")}
            plannedLabel={t("load.expected")}
            ariaLabel={t("load.chartAria")}
            activityCountLabel={(count) => t("load.activityCount", { count })}
          />
        ) : (
          <div className="grid h-[130px] place-items-center text-sm text-muted-foreground md:mx-4 md:h-44">
            {t("load.noData")}
          </div>
        )}
      </SectionSurfaceBlock>
    </SectionCard>
  );
}
/**
 * 摘要面板
 * @param t 翻译函数
 * @param homeData 首页数据
 * @returns
 */
function SummaryPanel({
  t,
  homeData,
}: {
  t: TranslateFn;
  homeData: ReturnType<typeof buildHomeData>;
}) {
  const tSidebar = useTranslations("sidebar");
  const getMobileLabel = (
    item: ReturnType<typeof buildHomeData>["summaryMetrics"][number],
  ) => {
    if (item.key === "power") return tSidebar("power");
    if (item.key === "speed") return tSidebar("pace");
    if (item.key === "hr") return tSidebar("heartRate");
    return item.label;
  };

  return (
        <SoftPanel className="flex flex-col gap-3" header={<SectionHeader title={t("summary.title")} />}>
          <div className="grid grid-cols-2 gap-2 pc:hidden">
            {homeData.summaryMetrics.map((item) => {
              const mobileLabel = getMobileLabel(item);
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  aria-label={`${mobileLabel}, ${item.mobileValue}, ${item.mobileHint}`}
                  className="group min-h-[124px] min-w-0 rounded-card bg-card p-3 shadow-card transition-colors active:bg-muted"
                >
                  <div className="flex h-full min-h-[100px] flex-col justify-between gap-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 text-sm font-semibold leading-5 text-foreground">
                        {mobileLabel}
                      </div>
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-control bg-background text-muted-foreground dark:bg-black/20">
                        <HugeIcon icon={item.icon} className="size-4" aria-hidden="true" />
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="line-clamp-2 text-sm font-semibold leading-5 tabular-nums text-foreground">
                        {item.mobileValue}
                      </div>
                      <div className="mt-1 flex items-end gap-1">
                        <div className="line-clamp-2 min-w-0 flex-1 text-mobile-caption leading-4 text-muted-foreground pc:text-xs">
                          {item.mobileHint}
                        </div>
                        <HugeIcon icon={ArrowRight02Icon} className="size-3.5 shrink-0 text-muted-foreground" />
                      </div>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
          <div className="hidden grid-cols-1 gap-3 pc:grid @min-[520px]/home-col:grid-cols-2">
            {homeData.summaryMetrics.map((item) => (
              <Link
                key={item.key}
                href={item.desktopHref}
                className="group rounded-card bg-card px-4 py-3 shadow-card transition-colors hover:bg-muted/60"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-background text-muted-foreground transition-colors group-hover:text-foreground dark:bg-black/20">
                    <HugeIcon icon={item.icon} className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-3">
                      <div className="truncate text-sm font-semibold">{item.title}</div>
                      <span className="shrink-0 rounded-badge bg-muted px-2 py-1 text-caption text-muted-foreground">
                        {item.label}
                      </span>
                    </div>
                    <div className="mt-1 truncate text-mobile-caption text-muted-foreground pc:text-xs">
                      {item.value} · {item.hint}
                    </div>
                  </div>
                  <HugeIcon icon={ArrowRight02Icon} className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                </div>
              </Link>
            ))}
          </div>
        </SoftPanel>
  );
}
/**
 * 当前状态面板
 * @returns
 */
function CurrentStatePanel() {
  const isMobileLayout = useIsMobile();

  return (
    <SoftPanel className="space-y-3">
      <FitnessStateMiniCards />
      {isMobileLayout ? (
        <div
          style={{
            contentVisibility: "auto",
            containIntrinsicSize: "auto none auto 420px",
          }}
        >
          <DeferredMount
            rootMargin="180px 0px"
            fallback={
              <div className="space-y-3" aria-hidden="true">
                <Skeleton className="h-4 w-24" />
                <ChartCardSkeleton variant="area" heightClassName="h-[220px]" />
              </div>
            }
          >
            <MobileHealthOverviewSection appearance="soft" />
          </DeferredMount>
        </div>
      ) : null}
    </SoftPanel>
  );
}
/**
 * 今日执行面板
 * @param t 翻译函数
 * @param homeData 首页数据
 * @returns
 */
function TodayExecutionPanel({
  t,
  homeData,
}: {
  t: TranslateFn;
  homeData: ReturnType<typeof buildHomeData>;
}) {
  const queryClient = useQueryClient();
  const tActivities = useTranslations("activities");
  const tLoad = useTranslations("V2PlanDetailPage.mobile.loadChart");
  const tWorkoutDialog = useTranslations("ViewWorkoutDialog.mobile");
  const dayHref = `/day/${homeData.today.isoDate}`;
  const {
    pendingWorkoutId,
    postponeWorkout: runPostponeWorkout,
    skipWorkout: runSkipWorkout,
  } = usePlanWorkoutActions();
  const [pendingPostponeWorkout, setPendingPostponeWorkout] = useState<
    (typeof homeData.today.plannedWorkouts)[number] | null
  >(null);
  const [pendingSkipWorkout, setPendingSkipWorkout] = useState<
    (typeof homeData.today.plannedWorkouts)[number] | null
  >(null);
  const [selectedWorkout, setSelectedWorkout] = useState<
    (typeof homeData.today.plannedWorkouts)[number] | null
  >(null);

  const postponeWorkout = async (
    workout: (typeof homeData.today.plannedWorkouts)[number],
  ) => {
    if (
      !workout.planId ||
      workout.rawStatus === "DONE" ||
      workout.rawStatus === "SKIPPED"
    )
      return;
    try {
      await runPostponeWorkout({
        planId: workout.planId,
        workoutId: workout.id,
        status: workout.rawStatus,
        sourceDayOffset: workout.dayOffset,
        text: workout.rawText,
        notes: workout.rawNotes ?? null,
        name: workout.rawName ?? null,
        sportType: workout.rawSportType,
      });
      await queryClient.invalidateQueries({ queryKey: queryKeys.home.v2() });
      await queryClient.invalidateQueries({
        queryKey: queryKeys.plans.active(),
      });
      toast.success(t("todayExecution.toastPostponeSuccess"));
    } catch {
      toast.error(t("todayExecution.toastPostponeFailed"));
    }
  };

  const skipWorkout = async (
    workout: (typeof homeData.today.plannedWorkouts)[number],
  ) => {
    if (
      !workout.planId ||
      workout.rawStatus === "DONE" ||
      workout.rawStatus === "SKIPPED"
    )
      return;
    try {
      await runSkipWorkout({
        planId: workout.planId,
        workoutId: workout.id,
        status: workout.rawStatus,
      });
      await queryClient.invalidateQueries({ queryKey: queryKeys.home.v2() });
      await queryClient.invalidateQueries({
        queryKey: queryKeys.plans.active(),
      });
      toast.success(t("todayExecution.toastSkipSuccess"));
    } catch {
      toast.error(t("todayExecution.toastSkipFailed"));
    }
  };

  return (
    <>
          <SoftPanel
            className="flex flex-col gap-2"
            header={
              <SectionHeader
                title={
                  <>
                    <span className="pc:hidden">{t("todayExecution.mobileTitle")}</span>
                    <span className="hidden pc:inline">{t("todayExecution.title")}</span>
                  </>
                }
                subtitle={
                  <>
                    <span className="pc:hidden">
                      {t("todayExecution.mobileMeta", {
                        weekday: homeData.today.weekday,
                        count: homeData.today.plannedWorkouts.length,
                      })}
                    </span>
                    <span className="hidden pc:inline">
                      {t("todayExecution.meta", {
                        date: homeData.today.date,
                        weekday: homeData.today.weekday,
                        count: homeData.today.plannedWorkouts.length,
                      })}
                    </span>
                  </>
                }
                action={
                  <Link
                    href={dayHref}
                    aria-label={t("todayExecution.enterToday")}
                    className={sectionActionClassName}
                  >
                    <span className="hidden pc:inline">{t("todayExecution.enterToday")}</span>
                    <HugeIcon icon={ArrowRight02Icon} className="size-3.5" aria-hidden="true" />
                  </Link>
                }
              />
            }
          >
            <div className="space-y-2">
              {homeData.today.plannedWorkouts.length === 0 ? (
                <div className="rounded-card bg-surface px-4 py-5 text-sm text-muted-foreground">
                  {t("todayExecution.empty")}
                </div>
              ) : null}
              {homeData.today.plannedWorkouts.map((workout) => {
                const isStrength =
                  resolveWorkoutSportLabelKind({
                    sportType: workout.rawSportType,
                    structureKind: workout.structure.kind,
                  }) === "strength";
                const displayKind = getPlanWorkoutDisplayKind({
                  status: workout.rawStatus,
                  scheduledDate: homeData.today.isoDate,
                });
                const canMutate =
                  Boolean(workout.planId) &&
                  workout.rawStatus !== "DONE" &&
                  workout.rawStatus !== "SKIPPED" &&
                  workout.rawStatus !== "MOVED";
                const meta = [workout.sport, workout.duration !== "--" ? workout.duration : null]
                  .filter(Boolean)
                  .join(" · ");

                return (
                  <PlanWorkoutListRow
                    key={workout.id}
                    displayKind={displayKind}
                    onOpen={() => setSelectedWorkout(workout)}
                    statusLabel={workout.status}
                    subtitle={workout.description}
                    title={workout.title}
                    meta={meta}
                    chart={
                      <WorkoutMiniChart
                        workout={{
                          structure: workout.structure,
                          sportType: workout.rawSportType,
                          text: workout.rawText,
                          estimatedLoadInputs: workout.estimatedLoadInputs,
                        }}
                        fallbackText={workout.rawText}
                      />
                    }
                    metrics={
                      isStrength
                        ? undefined
                        : [
                            { label: tActivities("distance"), value: "—" },
                            {
                              label: tActivities("duration"),
                              value: workout.duration !== "--" ? workout.duration : "—",
                            },
                            {
                              label: tLoad("estimatedLoad"),
                              value:
                                workout.estimatedLoad != null
                                  ? String(Math.round(workout.estimatedLoad))
                                  : "—",
                            },
                          ]
                    }
                    footerLeading={
                      <span className="inline-flex max-w-full items-center gap-2 text-caption text-muted-foreground">
                        <HugeIcon icon={Link02Icon} className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">
                          {workout.linkedActivity
                            ? t("todayExecution.linked", {
                                activity: workout.linkedActivity,
                              })
                            : t("todayExecution.notLinked")}
                        </span>
                      </span>
                    }
                    footerVisibility="desktop"
                    footerActions={
                      canMutate ? (
                        <>
                          <button
                            type="button"
                            disabled={pendingWorkoutId === workout.id}
                            onClick={() => setPendingPostponeWorkout(workout)}
                            className="pointer-events-auto rounded-control bg-muted px-2 py-1 text-caption text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {pendingWorkoutId === workout.id
                              ? t("todayExecution.actionPending")
                              : t("todayExecution.actionPostpone")}
                          </button>
                          <button
                            type="button"
                            disabled={pendingWorkoutId === workout.id}
                            onClick={() => setPendingSkipWorkout(workout)}
                            className="pointer-events-auto rounded-control bg-destructive-soft px-2 py-1 text-caption text-destructive transition-colors hover:bg-destructive/15 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {t("todayExecution.actionSkip")}
                          </button>
                        </>
                      ) : null
                    }
                  />
                );
              })}
            </div>
          </SoftPanel>
      <WorkoutActionConfirm
        open={Boolean(pendingPostponeWorkout)}
        onOpenChange={(open) => {
          if (!open) setPendingPostponeWorkout(null);
        }}
        title={t("todayExecution.postponeConfirmTitle")}
        description={t("todayExecution.postponeConfirmDescription")}
        cancelLabel={t("todayExecution.postponeConfirmCancel")}
        confirmLabel={t("todayExecution.postponeConfirmAction")}
        pending={Boolean(pendingWorkoutId)}
        onConfirm={async () => {
          if (!pendingPostponeWorkout) return;
          await postponeWorkout(pendingPostponeWorkout);
          setPendingPostponeWorkout(null);
        }}
      />
      <WorkoutActionConfirm
        open={Boolean(pendingSkipWorkout)}
        onOpenChange={(open) => {
          if (!open) setPendingSkipWorkout(null);
        }}
        title={tWorkoutDialog("confirmSkipTitle")}
        description={tWorkoutDialog("confirmSkipMessage")}
        cancelLabel={tWorkoutDialog("cancel")}
        confirmLabel={tWorkoutDialog("skip")}
        pending={Boolean(pendingWorkoutId)}
        destructive
        onConfirm={async () => {
          if (!pendingSkipWorkout) return;
          await skipWorkout(pendingSkipWorkout);
          setPendingSkipWorkout(null);
        }}
      />
      {selectedWorkout ? (
        <ViewWorkoutDialog
          open
          onOpenChange={(open) => {
            if (!open) setSelectedWorkout(null);
          }}
          planId={selectedWorkout.planId ?? undefined}
          workoutId={selectedWorkout.id}
          weekIndex={
            selectedWorkout.planId
              ? Math.floor(Math.max(0, selectedWorkout.dayOffset) / 7)
              : undefined
          }
          dayIndex={
            selectedWorkout.planId
              ? Math.max(0, selectedWorkout.dayOffset) % 7
              : undefined
          }
          notes={selectedWorkout.rawNotes}
          text={selectedWorkout.rawText}
          sportType={selectedWorkout.rawSportType as SportType}
        />
      ) : null}
    </>
  );
}

/**
 * 最近活动面板
 * @param t 翻译函数
 * @param homeData 首页数据
 * @returns
 */
function RecentActivityPanel({
  t,
  homeData,
  timeFormat,
}: {
  t: TranslateFn;
  homeData: ReturnType<typeof buildHomeData>;
  timeFormat: TimeFormat;
}) {
  const tActivityTitle = useTranslations("ActivityTitle");
  const { data: recentFeed } = useQuery({
    queryKey: queryKeys.home.recentActivities(),
    queryFn: () =>
      getV2ActivitiesFeed({
        page: 1,
        perPage: 5,
        orderBy: "startTime",
        orderDirection: "desc",
      }),
    staleTime: 30_000,
  });

  const list: V2ActivityListItem[] = useMemo(() => {
    if (recentFeed?.items?.length) return recentFeed.items.slice(0, 5);
    if (!homeData.recentActivity.href) return [];
    return [
      {
        id: Number(homeData.recentActivity.id) || 0,
        hashId: homeData.recentActivity.href.split("/").pop() || "",
        title: homeData.recentActivity.title,
        sportType: homeData.recentActivity.sportType,
        subSportType: homeData.recentActivity.subSportType,
        startTime: null,
        duration: null,
        distance: null,
        load: null,
        status: "UNKNOWN",
        note: null,
        providers: [],
        primaryProvider: "manual",
        thirdPartyMappings: [],
        mapThumbnailDarkUrl: homeData.recentActivity.mapThumbnailDarkUrl,
        mapThumbnailUrl: homeData.recentActivity.mapThumbnailUrl,
      },
    ];
  }, [recentFeed?.items, homeData.recentActivity]);

  const statusLabel = (status: V2ActivityListItem["status"]) => {
    if (status === "PROCESSING") return t("dynamic.activityStatus.processing");
    if (status === "PARTIAL_FAILED")
      return t("dynamic.activityStatus.partialFailed");
    if (status === "FAILED") return t("dynamic.activityStatus.failed");
    return null;
  };

  return (
        <SoftPanel
          className="space-y-3"
          header={
            <SectionHeader
              title={t("recentActivity.titleSection")}
              action={
                <Link
                  href="/activities"
                  className={sectionActionClassName}
                  aria-label={t("recentActivity.titleSection")}
                >
                  <HugeIcon icon={ArrowRight02Icon} className="size-3.5" aria-hidden="true" />
                </Link>
              }
            />
          }
        >
          {list.length > 0 ? (
            <div className="space-y-3">
              {list.map((activity, index) => {
                const statusText = statusLabel(activity.status);
                const localizedTitle = getLocalizedActivityTitle(
                  activity,
                  tActivityTitle,
                  t("recentActivity.untitled"),
                );
                const titleDisplay = resolveLinkedActivityTitleDisplay({
                  localizedActivityTitle: localizedTitle,
                  activityName: activity.title,
                  titleSource: activity.titleSource,
                  linkedWorkoutName: activity.linkedPlanWorkout?.name,
                });
                const timeLabel = activity.startTime
                  ? formatLocalMonthDayClock(activity.startTime, timeFormat)
                  : homeData.recentActivity.time;
                return (
                  <Link
                    key={`${activity.id}-${activity.hashId}`}
                    href={`/activities/${activity.hashId}`}
                    className="group flex items-center gap-3 rounded-card bg-card p-3 shadow-card transition-colors hover:bg-muted/60"
                  >
                    <MapThumbnail
                      darkUrl={activity.mapThumbnailDarkUrl}
                      lightUrl={activity.mapThumbnailUrl}
                      priority={index === 0}
                      sizes="96px"
                      className="h-20 w-24"
                      fallback={
                        <div className="flex h-full w-full items-center justify-center bg-secondary text-muted-foreground">
                          <HugeIcon icon={Route02Icon} className="h-5 w-5" aria-hidden="true" />
                        </div>
                      }
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">
                        {titleDisplay.primaryTitle}
                      </div>
                      <div className="mt-1 truncate text-caption text-muted-foreground">
                        {[titleDisplay.secondaryTitle, timeLabel]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                      <div className="mt-1 truncate text-caption text-muted-foreground">
                        {typeof activity.distance === "number" && typeof activity.duration === "number"
                          ? `${(activity.distance / 1000).toFixed(1)} km · ${Math.round(activity.duration / 60)} min`
                          : homeData.recentActivity.summary}
                      </div>
                    </div>
                    {statusText ? (
                      <span className="shrink-0 rounded-badge bg-muted px-2 py-1 text-caption text-muted-foreground">
                        {statusText}
                      </span>
                    ) : null}
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="rounded-card bg-surface p-4 text-caption text-muted-foreground">
              {homeData.recentActivity.summary}
            </div>
          )}
        </SoftPanel>
  );
}

/**
 * 上传训练桌面端
 * @param t 翻译函数
 * @returns
 */
function HomeUploadTrainingDesktop({ t }: { t: TranslateFn }) {
  const queryClient = useQueryClient();
  return (
        <SoftPanel header={<SectionTitle title={t("upload.title")} t={t} />} >

      <ActivityUploadCard
        cardTitle={t("upload.cardTitle")}
        description={t("upload.description")}
        buttonLabel={t("upload.selectFile")}
        onUploaded={() => {
          void invalidateActivityDerivedCaches(queryClient);
        }}
      />
    </SoftPanel>
  );
}
/**
 * 两列布局的首页
 * @param homeData 首页数据
 * @param t 翻译函数
 * @returns
 */
function HomeTwoColumnSection({
  homeData,
  t,
  timeFormat,
  plannedWorkouts,
  planUnavailable = false,
  retryPlan,
  suggestionNode,
  workbench,
}: {
  homeData: ReturnType<typeof buildHomeData>;
  t: TranslateFn;
  timeFormat: TimeFormat;
  plannedWorkouts?: V2HomePlanWorkout[];
  planUnavailable?: boolean;
  retryPlan?: () => void;
  suggestionNode?: React.ReactNode;
  workbench: ReturnType<typeof useHomeWorkbenchConfig>;
}) {
  const isMobileViewport = useMobileViewport();
  const searchParams = useSearchParams();
  const router = useRouter();
  const tWidgets = useTranslations("V2HomePage.workbenchWidgets");
  const metricDeepLink = useMemo(
    () => parseHomeMetricDeepLink(searchParams),
    [searchParams],
  );
  const dismissMetricDeepLink = useCallback(() => {
    router.replace("/");
  }, [router]);
  const deepLinkTargetWidgetId = useMemo(
    () =>
      resolveHomeDeepLinkTargetWidgetId(
        [...workbench.config.leftSections, ...workbench.config.rightSections],
        metricDeepLink,
      ),
    [
      metricDeepLink,
      workbench.config.leftSections,
      workbench.config.rightSections,
    ],
  );
  const standaloneDeepLinkNode =
    metricDeepLink && !deepLinkTargetWidgetId ? (
      <section
        data-deep-link-standalone=""
        data-deep-link-section={metricDeepLink.section}
      >
        <DeferredMount
          fallback={<ChartCardSkeleton variant="area" heightClassName="h-[220px]" />}
        >
          <DeepAnalyticsWidget
            metricKey={metricDeepLink.widgetKey}
            sportType={metricDeepLink.sport}
            sportOverride={metricDeepLink.sport}
            initialRange={metricDeepLink.range}
            initialFrom={metricDeepLink.from}
            initialTo={metricDeepLink.to}
            highlighted
            onDismissFocus={dismissMetricDeepLink}
            title={
              tWidgets.has(metricDeepLink.widgetKey)
                ? tWidgets(metricDeepLink.widgetKey)
                : metricDeepLink.section.toUpperCase()
            }
          />
        </DeferredMount>
      </section>
    ) : null;

  const renderWeeklyLoad = () => (
    <DeferredMount fallback={<WeeklyLoadCardSkeleton />}>
      <LoadComparisonChart
        homeData={homeData}
        plannedWorkouts={plannedWorkouts}
        planUnavailable={planUnavailable}
        retryPlan={retryPlan}
        t={t}
      />
    </DeferredMount>
  );

  const renderTodayTraining = () => (
    <TodayExecutionPanel homeData={homeData} t={t} />
  );

  const renderSummaryShortcuts = () => (
    <SummaryPanel homeData={homeData} t={t} />
  );

  const renderCurrentState = () => (
    <DeferredMount
      fallback={
        <div className="flex flex-col gap-3">
          <MetricMiniCardSkeleton />
          <MetricMiniCardSkeleton />
          <MetricMiniCardSkeleton />
        </div>
      }
    >
      <CurrentStatePanel />
    </DeferredMount>
  );

  const renderRecentActivities = () => (
    <DeferredMount
      fallback={<ChartCardSkeleton variant="zones" heightClassName="h-64" />}
    >
      <RecentActivityPanel
        homeData={homeData}
        t={t}
        timeFormat={timeFormat}
      />
    </DeferredMount>
  );

  const renderUploadTraining = () =>
    isMobileViewport === false ? <HomeUploadTrainingDesktop t={t} /> : null;

  return (
    <div className="@container/home flex flex-col gap-3 overflow-x-clip">
      {isMobileViewport === false ? (
        <HomeWorkbenchConfigurator workbench={workbench} />
      ) : null}

      {/* Stable parents keep in-flight reads and selections when the viewport
          resolves after hydration or crosses the mobile breakpoint. */}
      <div
        data-testid={isMobileViewport ? undefined : "home-workbench-grid"}
        className={isMobileViewport
          ? "flex flex-col gap-2 sm:gap-3"
          : "grid grid-cols-1 gap-3 @min-[780px]/home:grid-cols-[minmax(0,1fr)_280px] @min-[780px]/home:items-start @min-[900px]/home:grid-cols-[minmax(0,1fr)_320px]"}
      >
        <main className={isMobileViewport ? "contents" : "@container/home-col flex min-h-0 min-w-0 flex-col gap-3"}>
          {standaloneDeepLinkNode}
          {suggestionNode ? (
            <section className="relative">
              <HomeEditModeContentGuard isEditing={workbench.isEditing}>
                {suggestionNode}
              </HomeEditModeContentGuard>
            </section>
          ) : null}
          <HomeWorkbenchSections
            column="left"
            sections={workbench.config.leftSections}
            workbench={workbench}
            singleColumn={isMobileViewport}
            disableInlineEditing={isMobileViewport}
            renderWeeklyLoad={renderWeeklyLoad}
            renderTodayTraining={renderTodayTraining}
            renderSummaryShortcuts={renderSummaryShortcuts}
            renderRecentActivities={renderRecentActivities}
            metricDeepLink={metricDeepLink}
            deepLinkTargetWidgetId={deepLinkTargetWidgetId}
            onDismissMetricDeepLink={dismissMetricDeepLink}
          />
        </main>
        <aside className={isMobileViewport ? "contents" : "flex min-h-0 min-w-0 flex-col gap-3"}>
          <HomeWorkbenchSections
            column="right"
            sections={workbench.config.rightSections}
            workbench={workbench}
            singleColumn={isMobileViewport}
            disableInlineEditing={isMobileViewport}
            renderCurrentState={renderCurrentState}
            renderRecentActivities={renderRecentActivities}
            renderUploadTraining={renderUploadTraining}
            metricDeepLink={metricDeepLink}
            deepLinkTargetWidgetId={deepLinkTargetWidgetId}
            onDismissMetricDeepLink={dismissMetricDeepLink}
          />
        </aside>
      </div>
    </div>
  );
}

function EmptyHomePage({
  t,
  homeData,
  timeFormat,
  workbench,
  hasZeroActivityStarter = false,
  starterSlotCard,
  isTodayAdviceLoading = false,
  isTodayAdviceConsentRequired = false,
  isTodayAdviceAiNotConfigured = false,
  isTodayAdviceAccessDenied = false,
  todayAdviceAccessState = "ENABLED",
  todayAdviceRefreshState = "IDLE",
  canRecordTodayAdviceInteractions = true,
  onMarkTodayAdviceOpened,
  onRetryTodayAdvice,
}: {
  t: TranslateFn;
  homeData: ReturnType<typeof buildHomeData>;
  timeFormat: TimeFormat;
  workbench: ReturnType<typeof useHomeWorkbenchConfig>;
  hasZeroActivityStarter?: boolean;
  starterSlotCard?: ReactNode;
  isTodayAdviceLoading?: boolean;
  isTodayAdviceConsentRequired?: boolean;
  isTodayAdviceAiNotConfigured?: boolean;
  isTodayAdviceAccessDenied?: boolean;
  todayAdviceAccessState?: TodaySuggestionAccessState;
  todayAdviceRefreshState?: TodaySuggestionRefreshState;
  canRecordTodayAdviceInteractions?: boolean;
  onMarkTodayAdviceOpened?: (generationToken: string) => void;
  onRetryTodayAdvice?: () => void;
}) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col">
      <div className="flex flex-col gap-3">
      <header className="">
        <section className="relative">
          <HomeEditModeContentGuard isEditing={workbench.isEditing}>
            <HomeSuggestionCardStack
              replacementCard={starterSlotCard}
              accessState={todayAdviceAccessState}
              refreshState={todayAdviceRefreshState}
              isLoading={isTodayAdviceLoading}
              isConsentRequired={isTodayAdviceConsentRequired}
              isAiNotConfigured={isTodayAdviceAiNotConfigured}
              isAccessDenied={isTodayAdviceAccessDenied}
              canRecordInteractions={canRecordTodayAdviceInteractions}
              onMarkOpened={onMarkTodayAdviceOpened}
              onRetry={onRetryTodayAdvice}
              suggestion={{
                title: homeData.aiTodaySuggestion.title,
                headline: homeData.aiTodaySuggestion.headline,
                date: homeData.today.date,
                weekday: homeData.today.weekday,
                summary: homeData.aiTodaySuggestion.summary,
                tags: homeData.aiTodaySuggestion.tags,
                weatherAttribution: homeData.aiTodaySuggestion.weatherAttribution,
                payload: homeData.aiTodaySuggestion.payload,
              }}
              suggestionLeadingActions={
                <>
                  <PlanCreateLauncher
                    variant={hasZeroActivityStarter ? "secondary" : "default"}
                    size="sm"
                    className="w-8 px-0 pc:w-auto pc:px-3"
                  >
                    <HugeIcon icon={Add01Icon} data-icon="inline-start" aria-hidden />
                    <span className="sr-only pc:not-sr-only">
                      {t("empty.createPlan")}
                    </span>
                  </PlanCreateLauncher>
                </>
              }
            />
          </HomeEditModeContentGuard>
        </section>
      </header>

      <HomeEditModeContentGuard isEditing={workbench.isEditing}>
        <HomeContinuationProposalCard />
      </HomeEditModeContentGuard>

      </div>
      <HomeTwoColumnSection
        homeData={homeData}
        t={t}
        timeFormat={timeFormat}
        workbench={workbench}
      />
      {/* <VipPricingPlansSection /> */}
    </div>
  );
}

function V2HomeDialogs({
  workbench,
}: {
  workbench: ReturnType<typeof useHomeWorkbenchConfig>;
}) {
  return (
    <>
      <TimezoneProfilePromptDialog />
      <MobileHomeHeaderControls workbench={workbench} />
    </>
  );
}

function buildSummaryMetrics(
  baseHomeData: ReturnType<typeof buildHomeData>,
  data: V2HomeResponse,
  t: TranslateFn,
) {
  const fitness = data.fitnessStatus;
  const profile = data.profile;
  const sportLabel = (sport?: HomeMetricSport | null) => {
    if (sport === "RUN") return t("dynamic.sport.run");
    if (sport === "CYCLING") return t("dynamic.sport.cycle");
    if (sport === "SWIM") return t("dynamic.sport.swim");
    return null;
  };
  const formatPaceFromSpeed = (speedMps?: number | null) => {
    if (
      typeof speedMps !== "number" ||
      !Number.isFinite(speedMps) ||
      speedMps <= 0
    ) {
      return null;
    }
    return `${formatSecondsToTime(1000 / speedMps)}/km`;
  };

  return baseHomeData.summaryMetrics.map((metric) => {
    if (metric.key === "pmc") {
      const value = fitness
        ? `${t("summaryMetrics.pmc.fitness")} ${Math.round(fitness.ctl)} · ${t("summaryMetrics.pmc.fatigue")} ${Math.round(fitness.atl)}`
        : "--";
      const hint = fitness
        ? `${t("summaryMetrics.pmc.form")} ${Math.round(fitness.tsb)}`
        : metric.hint;
      return {
        ...metric,
        value,
        hint,
        mobileValue: value,
        mobileHint: hint,
      };
    }

    if (metric.key === "power") {
      const powerValue = profile?.ftp ?? profile?.cp;
      const primaryPowerSport = profile?.ftp
        ? profile?.ftpSport
        : profile?.cpSport;
      const primaryPowerSportLabel = sportLabel(primaryPowerSport);
      const secondaryPowerValue =
        profile?.ftp && profile?.cp ? profile.cp : null;
      const secondaryPowerSportLabel = sportLabel(profile?.cpSport);
      return {
        ...metric,
        value: powerValue
          ? `${profile?.ftp ? "FTP" : "CP"} ${Math.round(powerValue)}W${
              primaryPowerSportLabel ? ` (${primaryPowerSportLabel})` : ""
            }`
          : "--",
        hint: secondaryPowerValue
          ? `CP ${Math.round(secondaryPowerValue)}W${
              secondaryPowerSportLabel ? ` (${secondaryPowerSportLabel})` : ""
            }`
          : powerValue
            ? "--"
            : metric.hint,
        mobileValue: profile?.ftp ? `FTP ${Math.round(profile.ftp)} W` : "--",
        mobileHint: profile?.cp
          ? `CP ${Math.round(profile.cp)} W`
          : metric.mobileHint,
      };
    }

    if (metric.key === "speed") {
      const speedValue = profile?.tp ?? profile?.cs;
      const primarySpeedSport = profile?.tp
        ? profile?.tpSport
        : profile?.csSport;
      const primarySpeedSportLabel = sportLabel(primarySpeedSport);
      const paceValue = formatPaceFromSpeed(speedValue);
      const secondarySpeedValue =
        profile?.tp && profile?.cs ? profile.cs : null;
      const secondarySpeedSportLabel = sportLabel(profile?.csSport);
      const secondaryPaceValue = formatPaceFromSpeed(secondarySpeedValue);
      return {
        ...metric,
        value:
          speedValue && paceValue
            ? `${profile?.tp ? "TP" : "CS"} ${paceValue}${
                primarySpeedSportLabel ? ` (${primarySpeedSportLabel})` : ""
              }`
            : "--",
        hint: secondaryPaceValue
          ? `CS ${secondaryPaceValue}${
              secondarySpeedSportLabel ? ` (${secondarySpeedSportLabel})` : ""
            }`
          : speedValue
            ? "--"
            : metric.hint,
        mobileValue:
          speedValue && paceValue
            ? `${profile?.tp ? "TP" : "CS"} ${paceValue}`
            : "--",
        mobileHint: metric.mobileHint,
      };
    }

    if (metric.key === "hr") {
      return {
        ...metric,
        value: profile?.restingHeartRate
          ? `${t("currentState.healthCard.restingHeartRate")} ${Math.round(
              profile.restingHeartRate,
            )} bpm`
          : "--",
        hint: profile?.maxHeartRate
          ? `${t("currentState.healthCard.maxHeartRate")} ${Math.round(
              profile.maxHeartRate,
            )} bpm`
          : metric.hint,
        mobileValue: profile?.lthr
          ? `LTHR ${Math.round(profile.lthr)} bpm`
          : "--",
        mobileHint: profile?.maxHeartRate
          ? `MHR ${Math.round(profile.maxHeartRate)} bpm`
          : metric.mobileHint,
      };
    }

    return metric;
  });
}

function buildRecentActivity(
  baseHomeData: ReturnType<typeof buildHomeData>,
  data: V2HomeResponse,
  t: TranslateFn,
  timeFormat: TimeFormat,
) {
  const recentActivity = data.recentActivity;
  if (!recentActivity) {
    return {
      ...baseHomeData.recentActivity,
    };
  }

  return {
    ...baseHomeData.recentActivity,
    id: String(recentActivity.id),
    title: recentActivity.title.trim() || t("recentActivity.untitled"),
    sportType: recentActivity.sportType,
    subSportType: recentActivity.subSportType ?? null,
    time: recentActivity.startTime
      ? formatLocalMonthDayClock(recentActivity.startTime, timeFormat)
      : baseHomeData.recentActivity.time,
    summary: `${((recentActivity.distance ?? 0) / 1000).toFixed(1)} km · ${Math.round(
      (recentActivity.duration ?? 0) / 60,
    )} min`,
    status:
      recentActivity.status === "PROCESSING"
        ? t("dynamic.activityStatus.processing")
        : recentActivity.status === "PARTIAL_FAILED"
          ? t("dynamic.activityStatus.partialFailed")
          : recentActivity.status === "FAILED"
            ? t("dynamic.activityStatus.failed")
            : "",
    href: `/activities/${recentActivity.hashId}`,
    mapThumbnailDarkUrl: recentActivity.mapThumbnailDarkUrl ?? null,
    mapThumbnailUrl: recentActivity.mapThumbnailUrl ?? null,
  };
}

type HomeData = ReturnType<typeof buildHomeData>;

function buildAiTodaySuggestionFromServer({
  baseHomeData,
  suggestion,
}: {
  baseHomeData: HomeData;
  suggestion: TodaySuggestionPayloadV3 | null | undefined;
}) {
  const summary = suggestion?.summary?.trim() ?? "";
  const tags =
    suggestion?.evidence?.map((item) => item.label).filter(Boolean) ??
    suggestion?.tags?.filter(Boolean) ??
    [];

  return {
    ...baseHomeData.aiTodaySuggestion,
    headline: suggestion?.headline?.trim() || undefined,
    summary,
    tags: tags.slice(0, 5),
    weatherAttribution: suggestion?.weatherAttribution ?? null,
    payload: suggestion ?? null,
  };
}

export default function V2HomePageClient({
  initialData,
}: {
  initialData: V2HomeResponse;
}) {
  const t = useTranslations("V2HomePage");
  const tSports = useTranslations("SportCatalog");
  const rollingT = useTranslations("RollingPlan");
  const queryClient = useQueryClient();
  const locale = useLocale();
  const tSidebar = useTranslations("sidebar");
  const timeFormat = useStore((state) => state.timeFormat);
  const deviceTimezone = useDeviceTimezone();
  const publicDemo = usePublicDemo();
  useSetPageTitle(tSidebar("home"));
  const isMobileViewport = useMobileViewport();
  const baseHomeData = useMemo(() => buildHomeData(t), [t]);
  const shouldVerifyEmptyInitialData =
    initialData.activePlanStatus === "error" ||
    initialData.sectionErrors?.recentActivity === true ||
    (!initialData.activePlan &&
      !initialData.recentActivity &&
      !initialData.fitnessStatus &&
      !initialData.profile);
  const initialDataUpdatedAt = useRef(Date.now()).current;
  const {
    data: latestHomeData,
    dataUpdatedAt: homeDataUpdatedAt,
    isFetching: isFetchingHome,
    isError: isHomeError,
    isFetchedAfterMount,
  } = useQuery({
    queryKey: [...queryKeys.home.v2(), locale] as const,
    queryFn: () => getV2Home(locale),
    initialData,
    initialDataUpdatedAt: shouldVerifyEmptyInitialData
      ? undefined
      : initialDataUpdatedAt,
    staleTime: 2 * 60_000,
    refetchOnMount: shouldVerifyEmptyInitialData ? "always" : true,
    refetchOnWindowFocus: true,
  });
  const sourceData = latestHomeData ?? initialData;
  const didSeedInitialCacheRef = useRef(false);
  // HP03: Seed SSR-fetched queries synchronously on both server and client
  // before children mount so SSR HTML and initial client hydration produce
  // identical DOM trees while avoiding duplicate mount-time GETs.
  // Never overwrite an existing cached AI consent (HOME-01).
  if (!didSeedInitialCacheRef.current) {
    didSeedInitialCacheRef.current = true;
    seedV2HomeQueryCache(queryClient, sourceData, {
      updatedAt: initialDataUpdatedAt,
    });
  }
  useEffect(() => {
    const syncFreshSlice = <T,>(
      queryKey: readonly unknown[],
      value: T | null | undefined,
    ) => {
      if (value === undefined || value === null) return;
      const existingUpdatedAt =
        queryClient.getQueryState(queryKey)?.dataUpdatedAt ?? 0;
      if (homeDataUpdatedAt > existingUpdatedAt) {
        queryClient.setQueryData(queryKey, value, {
          updatedAt: homeDataUpdatedAt,
        });
      }
    };
    syncFreshSlice(queryKeys.pmc.fitnessStatus(), sourceData.fitnessStatus);
    syncFreshSlice(queryKeys.pmc.extremes(), sourceData.pmcExtremes);
    syncFreshSlice(queryKeys.user.settings(), sourceData.userSettings);
    if (sourceData.sportProfiles?.RUN) {
      syncFreshSlice(
        queryKeys.user.profile("RUN"),
        sourceData.sportProfiles.RUN,
      );
    }
    if (sourceData.sportProfiles?.CYCLING) {
      syncFreshSlice(
        queryKeys.user.profile("CYCLING"),
        sourceData.sportProfiles.CYCLING,
      );
    }
    if (sourceData.sportProfiles?.SWIM) {
      syncFreshSlice(
        queryKeys.user.profile("SWIM"),
        sourceData.sportProfiles.SWIM,
      );
    }
    // HOME-01: Never overwrite aiDataConsent once initialized in QueryClient.
    if (
      sourceData.aiDataConsent &&
      queryClient.getQueryData(queryKeys.ai.dataConsent()) === undefined
    ) {
      queryClient.setQueryData(
        queryKeys.ai.dataConsent(),
        sourceData.aiDataConsent,
      );
    }
  }, [
    homeDataUpdatedAt,
    queryClient,
    sourceData.aiDataConsent,
    sourceData.fitnessStatus,
    sourceData.pmcExtremes,
    sourceData.sportProfiles,
    sourceData.userSettings,
  ]);
  const workbench = useHomeWorkbenchConfig({
    fallbackPreferredSports: sourceData.profile?.preferredSports,
    initialWorkbenchLayout: sourceData.workbenchLayout,
  });
  const tFitness = useTranslations("dashboard.fitnessStatus");
  const tError = useTranslations("ErrorBoundary");
  const { saveFailed, retrySave, settingsUnavailable } = workbench;
  useEffect(() => {
    if (!saveFailed && !settingsUnavailable) return;
    const retrySettings = () => queryClient.refetchQueries({
      queryKey: queryKeys.user.settings(),
      exact: true,
    });
    const id = toast.error(saveFailed ? tFitness("saveFailed") : tError("loadFailed"), {
      action: { label: tError("retry"), onClick: saveFailed ? retrySave : retrySettings },
      duration: Infinity,
    });
    return () => { toast.dismiss(id); };
  }, [queryClient, retrySave, saveFailed, settingsUnavailable, tError, tFitness]);
  const activePlan = sourceData.activePlan;
  const {
    accessState: todayAdviceAccessState,
    refreshState: todayAdviceRefreshState,
    suggestion: resolvedTodaySuggestion,
    isLoading: isTodayAdviceLoading,
    isConsentRequired: isTodayAdviceConsentRequired,
    isAiNotConfigured: isTodayAdviceAiNotConfigured,
    isAccessDenied: isTodayAdviceAccessDenied,
    isVerified: isTodayAdviceVerified,
    markSuggestionOpened: handleMarkTodayAdviceOpened,
    refetch: refetchTodayAdvice,
  } = useHomeTodayAdvice({
    locale,
    deviceTimezone,
    publicDemoActive: publicDemo.active,
    serverTodayAdvice: sourceData.aiTodaySuggestion,
    serverConsent: sourceData.aiDataConsent,
    serverDataUpdatedAt: homeDataUpdatedAt || initialDataUpdatedAt,
  });
  const homeData = useMemo(() => {
    const currentWeekIndex = activePlan?.currentWeekIndex ?? 1;
    const currentDayWorkouts =
      sourceData.todayWorkouts ?? activePlan?.todayWorkouts ?? [];
    const dateKey =
      sourceData.todayDate ??
      currentDayWorkouts[0]?.scheduledDate ??
      dayjs().format("YYYY-MM-DD");
    const currentWeekWorkouts = activePlan?.currentWeekWorkouts ?? [];
    const plannedWorkouts =
      currentDayWorkouts.length > 0
        ? currentDayWorkouts.map((item) => ({
            id: item.id,
            planId: item.planId,
            title: item.title?.trim() || t("dynamic.plannedWorkoutFallback"),
            sport:
              resolveWorkoutSportLabelKind({
                sportType: item.sportType,
                structureKind: item.structure.kind,
              }) === "strength"
                ? tSports("sports.STRENGTH_TRAINING")
                : item.sportType === "RUN"
                  ? t("dynamic.sport.run")
                  : item.sportType === "CYCLING"
                    ? t("dynamic.sport.cycle")
                    : item.sportType === "SWIM"
                      ? t("dynamic.sport.swim")
                      : t("dynamic.sport.other"),
            duration: formatWorkoutDuration(
              item.durationSeconds === undefined
                ? estimateWorkoutDurationSeconds(item.text)
                : item.durationSeconds,
            ),
            sessionCount: 1,
            description: item.description?.trim() || "",
            status:
              item.status === "DONE"
                ? t("dynamic.status.done")
                : item.status === "IN_PROGRESS"
                  ? t("dynamic.status.inProgress")
                  : item.status === "SKIPPED"
                    ? t("dynamic.status.skipped")
                    : item.status === "MOVED"
                      ? t("dynamic.status.moved")
                      : t("dynamic.status.planned"),
            linkedActivity: item.linkedActivityTitle,
            estimatedLoad: item.estimatedLoad,
            dayOffset: item.dayOffset,
            sessionIndex: item.sessionIndex,
            rawText: item.text,
            rawNotes: item.notes,
            rawName: item.name ?? null,
            rawStatus: item.status as
              | "PLANNED"
              | "IN_PROGRESS"
              | "DONE"
              | "SKIPPED"
              | "MOVED",
            rawSportType: item.sportType as
              | "RUN"
              | "CYCLING"
              | "SWIM"
              | "STRETCHING"
              | "STRENGTH"
              | "UNKNOWN",
            structure: item.structure,
            estimatedLoadInputs: item.estimatedLoadInputs ?? null,
          }))
        : [];

    const planRolling = activePlan ? isRollingPlan(activePlan) : false;
    const weekSessionCount = currentWeekWorkouts.filter(
      (workout) => workout.status !== "MOVED",
    ).length;
    const totalPlanWorkouts = activePlan?.totalWorkoutCount ?? weekSessionCount;
    const completedPlanWorkouts =
      activePlan?.completedWorkoutCount ??
      currentWeekWorkouts.filter((workout) => workout.status === "DONE").length;
    const startDateKey = activePlan?.startDate
      ? String(activePlan.startDate).slice(0, 10)
      : null;
    const generatedThroughKey = activePlan
      ? (generatedPlanThrough(activePlan)?.slice(0, 10) ?? null)
      : null;
    const planMetaParts: string[] = [];
    if (activePlan) {
      if (planRolling) {
        if (startDateKey && startDateKey > dateKey) {
          planMetaParts.push(
            t("currentPlan.startsOn", {
              date: formatHomeMonthDay(locale, startDateKey),
            }),
          );
        }
        if (generatedThroughKey) {
          planMetaParts.push(
            rollingT("generatedThrough", {
              date: formatHomeMonthDay(locale, generatedThroughKey),
            }),
          );
        }
        if (totalPlanWorkouts > 0) {
          planMetaParts.push(
            t("currentPlan.progress", {
              completed: completedPlanWorkouts,
              total: totalPlanWorkouts,
            }),
          );
        }
      } else {
        if (weekSessionCount > 0) {
          planMetaParts.push(
            t("currentPlan.weekSessions", { count: weekSessionCount }),
          );
        }
        if (totalPlanWorkouts > 0) {
          planMetaParts.push(
            t("currentPlan.progress", {
              completed: completedPlanWorkouts,
              total: totalPlanWorkouts,
            }),
          );
        }
      }
    }
    const nextPlanWorkout = activePlan?.nextWorkout ?? null;
    const nextIsToday = Boolean(
      nextPlanWorkout?.scheduledDate &&
      nextPlanWorkout.scheduledDate === dateKey,
    );
    const nextSessionLabel = nextIsToday
      ? t("currentPlan.todaySession")
      : t("currentPlan.nextSession");
    const nextSessionTitle =
      nextPlanWorkout?.title?.trim() ||
      nextPlanWorkout?.notes?.trim() ||
      t("currentPlan.noUpcomingSession");
    const nextSessionDate = nextPlanWorkout?.scheduledDate
      ? nextIsToday
        ? t("currentPlan.todayBadge")
        : formatHomeMonthDay(locale, nextPlanWorkout.scheduledDate)
      : null;

    return {
      ...baseHomeData,
      currentPlan: activePlan
        ? {
            ...baseHomeData.currentPlan,
            planning: activePlan,
            cycle: activePlan.title,
            weekLabel: planRolling
              ? rollingT("currentWeek", { week: currentWeekIndex })
              : t("dynamic.weekLabel", {
                  current: currentWeekIndex,
                  total: activePlan.periodWeeks ?? 1,
                }),
            todayFocus:
              activePlan.todayWorkouts[0]?.title?.trim() ||
              activePlan.todayWorkouts[0]?.notes?.trim() ||
              baseHomeData.currentPlan.todayFocus,
            weekTargetLoad: weekSessionCount,
            totalWorkouts: totalPlanWorkouts,
            completedWorkouts: completedPlanWorkouts,
            metaSummary: planMetaParts.join(" · "),
            nextSessionLabel,
            nextSessionTitle,
            nextSessionDate,
          }
        : baseHomeData.currentPlan,
      aiTodaySuggestion: buildAiTodaySuggestionFromServer({
        baseHomeData,
        suggestion: resolvedTodaySuggestion,
      }),
      today: {
        ...baseHomeData.today,
        isoDate: dateKey,
        date: formatHomeMonthDay(locale, dateKey),
        weekday: formatHomeWeekday(locale, dateKey),
        plannedWorkouts,
      },
      summaryMetrics: buildSummaryMetrics(baseHomeData, sourceData, t),
      recentActivity: buildRecentActivity(
        baseHomeData,
        sourceData,
        t,
        timeFormat,
      ),
    };
  }, [
    activePlan,
    baseHomeData,
    locale,
    resolvedTodaySuggestion,
    rollingT,
    sourceData,
    t,
    tSports,
    timeFormat,
  ]);
  const displayedHomeData = homeData;
  const refreshHome = useCallback(
    () =>
      Promise.all([
        queryClient.invalidateQueries({ predicate: isHomeWidgetQuery }),
        queryClient.invalidateQueries({ queryKey: queryKeys.home.v2() }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.home.recentActivities(),
        }),
        queryClient.invalidateQueries({ queryKey: queryKeys.plans.active() }),
        queryClient.invalidateQueries({
          queryKey: ["v2-home-today-advice"],
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.ai.pendingDecisions(),
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.pmc.fitnessStatus(),
        }),
        queryClient.invalidateQueries({
          queryKey: ["athlete-memory", "document"],
        }),
      ]),
    [queryClient],
  );

  const isHomeEmptyUnverified =
    shouldVerifyEmptyInitialData && (!isFetchedAfterMount || isFetchingHome);
  const isActivePlanError = sourceData.activePlanStatus === "error";
  const isRecentActivityError = Boolean(sourceData.sectionErrors?.recentActivity);
  const isHomeVerificationError = isHomeError && shouldVerifyEmptyInitialData;
  const hasTrainingPlan =
    Boolean(activePlan) || (sourceData.todayWorkouts?.length ?? 0) > 0;
  const showZeroActivityStarterSlot = shouldShowHomeZeroActivityStarter({
    publicDemoActive: publicDemo.active,
    recentActivity: sourceData.recentActivity,
    hasTrainingPlan,
    isActivePlanError,
    isRecentActivityError,
    isHomeVerificationError,
    isVerifyingEmptyInitialData: isHomeEmptyUnverified,
  });

  if (!activePlan && !isActivePlanError) {
    return (
      <MobilePullToRefresh onRefresh={refreshHome}>
        <V2HomeDialogs workbench={workbench} />
        <div className="mx-auto w-full max-w-6xl empty:hidden">
          <AiDataConsentReminder className="mb-3 sm:mb-4" />
          <HomeEditModeContentGuard isEditing={workbench.isEditing}>
            <HomeOnboardingHandoff recentActivity={sourceData.recentActivity} />
          </HomeEditModeContentGuard>
        </div>
        <EmptyHomePage
          t={t}
          homeData={displayedHomeData}
          timeFormat={timeFormat}
          workbench={workbench}
          hasZeroActivityStarter={showZeroActivityStarterSlot}
          starterSlotCard={
            showZeroActivityStarterSlot ? (
              <HomeOnboardingStarterSlot
                recentActivity={sourceData.recentActivity}
                hasTrainingPlan={hasTrainingPlan}
                isRecentActivityError={isRecentActivityError}
                isHomeVerificationError={isHomeVerificationError}
                isVerifyingEmptyInitialData={isHomeEmptyUnverified}
                onRefresh={refreshHome}
              />
            ) : undefined
          }
          todayAdviceAccessState={todayAdviceAccessState}
          todayAdviceRefreshState={todayAdviceRefreshState}
          isTodayAdviceLoading={isTodayAdviceLoading || isHomeEmptyUnverified}
          isTodayAdviceConsentRequired={isTodayAdviceConsentRequired}
          isTodayAdviceAiNotConfigured={isTodayAdviceAiNotConfigured}
          isTodayAdviceAccessDenied={isTodayAdviceAccessDenied}
          canRecordTodayAdviceInteractions={isTodayAdviceVerified}
          onMarkTodayAdviceOpened={handleMarkTodayAdviceOpened}
          onRetryTodayAdvice={() => void refetchTodayAdvice()}
        />
      </MobilePullToRefresh>
    );
  }

  return (
    <MobilePullToRefresh onRefresh={refreshHome}>
      <V2HomeDialogs workbench={workbench} />
      <div className="mx-auto flex w-full max-w-6xl flex-col pb-2">
        <AiDataConsentReminder className="mb-3 sm:mb-4" />
        <HomeEditModeContentGuard isEditing={workbench.isEditing}>
          <HomeOnboardingHandoff
            recentActivity={sourceData.recentActivity}
            hasActivePlan={Boolean(activePlan)}
            onRefresh={refreshHome}
          />
        </HomeEditModeContentGuard>
        {isActivePlanError ? (
          <div
            data-testid="home-active-plan-error-banner"
            className="mb-3 flex items-center justify-between gap-3 rounded-card bg-surface px-4 py-3 text-sm text-foreground"
          >
            <ChartRetry role="alert" compact className="w-full" onRetry={() => void refreshHome()} />
          </div>
        ) : null}
        <HomeTwoColumnSection
          homeData={displayedHomeData}
          t={t}
          timeFormat={timeFormat}
          plannedWorkouts={sourceData.activePlan?.currentWeekWorkouts}
          planUnavailable={isActivePlanError}
          retryPlan={() => void queryClient.invalidateQueries({ queryKey: queryKeys.home.v2() })}
          workbench={workbench}
          suggestionNode={
            <HomeSuggestionCardStack
              accessState={todayAdviceAccessState}
              refreshState={todayAdviceRefreshState}
              isLoading={isTodayAdviceLoading}
              isConsentRequired={isTodayAdviceConsentRequired}
              isAiNotConfigured={isTodayAdviceAiNotConfigured}
              isAccessDenied={isTodayAdviceAccessDenied}
              canRecordInteractions={isTodayAdviceVerified}
              onMarkOpened={handleMarkTodayAdviceOpened}
              onRetry={() => void refetchTodayAdvice()}
              suggestion={{
                title: displayedHomeData.aiTodaySuggestion.title,
                headline: displayedHomeData.aiTodaySuggestion.headline,
                date: displayedHomeData.today.date,
                weekday: displayedHomeData.today.weekday,
                summary: displayedHomeData.aiTodaySuggestion.summary,
                tags: displayedHomeData.aiTodaySuggestion.tags,
                weatherAttribution:
                  displayedHomeData.aiTodaySuggestion.weatherAttribution,
                payload: displayedHomeData.aiTodaySuggestion.payload,
              }}
            />
          }
        />
        {/* <VipPricingPlansSection /> */}
      </div>
    </MobilePullToRefresh>
  );
}
