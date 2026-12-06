"use client";

import { cn } from "@/lib/utils";
import { SectionHeader, sectionActionClassName } from "@/components/ui/section-header";

import { Skeleton } from "@/components/ui/skeleton";
import {
  generatedPlanThrough,
  isRollingPlan,
  type PlanPlanning,
} from "@/lib/rolling-plan";
import {
  ArrowRight,
  CalendarRange,
  HeartPulse,
  Link2,
  Plus,
  Route,
  TrendingUp,
  Zap,
} from "lucide-react";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "@/i18n/navigation";
import { PlanCreateLauncher } from "@/components/plan/plan-create-launcher";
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
import { usePMCData } from "@/api/usePMC";
import {
  getAiTodaySuggestion,
  readAuthorizedWeatherLocation,
  type AiTodaySuggestionResponse,
} from "@/api/ai-today-suggestion";
import { useQuery } from "@tanstack/react-query";
import { createTodaySuggestionRefetchInterval } from "@/lib/today-suggestion-refresh";
import { useQueryClient } from "@tanstack/react-query";
import {
  getV2ActivitiesFeed,
  type V2ActivityListItem,
} from "@/api/v2-activities";
import { TimezoneProfilePromptDialog } from "./components/timezone-profile-prompt-dialog";
import { HomeSuggestionCardStack } from "./components/home-suggestion-card-stack";
import { HomeContinuationProposalCard } from "./components/home-continuation-proposal-card";
import {
  buildHomeWeeklyActualSummary,
  buildHomeWeeklySummary,
  formatHomeMonthDay,
  formatHomeWeekday,
} from "./home-weekly-summary";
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
import { useStore, type TimeFormat } from "@/lib/store";
import { queryKeys } from "@/lib/query-keys";
import { MobilePullToRefresh } from "@/components/mobile-app/components/MobilePullToRefresh";
import { useMobileNavigation } from "@/components/mobile-app/components/MobileNavigationProvider";
import ThemeLogo from "@/components/ui/ThemeLogo";
import { invalidateActivityDerivedCaches } from "@/lib/query-invalidation";
import { MapThumbnail } from "@/components/activities/map-thumbnail";
import { formatLocalMonthDayClock } from "@/lib/time-format";
import { formatSecondsToTime } from "@/utils/timeFormatter";
import type { SportType } from "@/api/activities";
import { getHomeWeekRange } from "./home-week-range";
import { getLocalizedActivityTitle } from "@/lib/activity-title";
import { useAiDataConsent } from "@/api/ai-data-consent";
import { AiDataConsentReminder } from "@/components/ai-consent/AiDataConsentReminder";
import { PlanWorkoutListRow } from "@/components/plan/plan-workout-list-row";
import { WorkoutMiniChart } from "@/components/plan/mobile-plan-workout-row";
import { getPlanWorkoutDisplayKind } from "@/components/plan/detail/plan-detail-utils";
import { MobilePmcStatusPreview } from "./components/mobile-pmc-status-preview";
import { WorkoutActionConfirm } from "@/components/plan/workout-action-confirm";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { resolveWorkoutSportLabelKind } from "@/lib/workout-sport-label";

type TranslateFn = ReturnType<typeof useTranslations>;

const HomeWeeklyLoadChart = dynamic(
  () =>
    import("./components/home-weekly-load-chart").then(
      (module) => module.HomeWeeklyLoadChart,
    ),
  {
    loading: () => (
      <div className="mx-4 h-44 animate-pulse rounded-lg bg-background/70" />
    ),
  },
);

const FitnessStateMiniCards = dynamic(() => import("./FitnessStateMiniCards"), {
  loading: () => <Skeleton className="h-52 w-full" aria-hidden="true" />,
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
        <div className="h-5 w-24 animate-pulse rounded-xs bg-muted/60" />
        <div className="h-36 animate-pulse rounded-surface bg-muted/45" />
      </div>
    ),
  },
);

const HomeMetricsOverviewSection = dynamic(
  () =>
    import("@/components/home/HomeMetricsOverviewSection").then(
      (module) => module.HomeMetricsOverviewSection,
    ),
  {
    loading: () => <Skeleton className="h-64 w-full" aria-hidden="true" />,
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
      summary: t("aiTodaySuggestion.loading"),
      tags: [] as string[],
      weatherAttribution: null as
        | V2HomeTodayAdvice["weatherAttribution"]
        | null,
      details: null as AiTodaySuggestionResponse | null,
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
        icon: TrendingUp,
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
        icon: Zap,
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
        icon: Route,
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
        icon: HeartPulse,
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
            <ArrowRight className="size-3.5" aria-hidden="true" />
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
}: {
  t: TranslateFn;
  homeData: ReturnType<typeof buildHomeData>;
  plannedWorkouts?: V2HomePlanWorkout[];
}) {
  const locale = useLocale();
  const isMobileViewport = useMobileViewport();
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const todayKey = String(homeData.today.isoDate).slice(0, 10);
  const { startDate, endDate, dateKeys } = useMemo(
    () => getHomeWeekRange(dayjs(todayKey)),
    [todayKey],
  );
  const { data: pmcData, isLoading } = usePMCData({ startDate, endDate });
  const chartPoints = useMemo(() => {
    const pmcByDate = new Map(
      (pmcData ?? []).map((item) => [String(item.date).slice(0, 10), item]),
    );
    const plannedByDate = new Map<string, number>();
    for (const workout of plannedWorkouts) {
      if (!workout.scheduledDate || workout.status === "MOVED") continue;
      const key = String(workout.scheduledDate).slice(0, 10);
      const workoutLoad =
        typeof workout.estimatedLoad === "number" &&
        Number.isFinite(workout.estimatedLoad)
          ? Math.max(0, workout.estimatedLoad)
          : 0;
      plannedByDate.set(key, (plannedByDate.get(key) ?? 0) + workoutLoad);
    }
    return dateKeys.map((key, index) => {
      const pmc = pmcByDate.get(key);
      return {
        key,
        label: homeData.loadComparison.days[index]?.day ?? key,
        actual: Number(pmc?.value) || 0,
        planned: plannedByDate.get(key) ?? 0,
        activityCount: pmc?.activityCount ?? 0,
      };
    });
  }, [dateKeys, homeData.loadComparison.days, plannedWorkouts, pmcData]);
  const hasData = chartPoints.some(
    (point) => point.actual > 0 || point.planned > 0,
  );
  const weeklySummary = useMemo(
    () => buildHomeWeeklySummary(plannedWorkouts, dateKeys),
    [plannedWorkouts, dateKeys],
  );
  const weeklyActualSummary = useMemo(
    () => buildHomeWeeklyActualSummary(chartPoints),
    [chartPoints],
  );
  const sessionCountScale = Math.max(
    1,
    ...weeklyActualSummary.activityCountsByDay,
    ...weeklySummary.sessionBars.map((item) => item.planned),
  );
  const loadProgress =
    weeklySummary.plannedLoad > 0
      ? Math.min(
          100,
          Math.round(
            (weeklyActualSummary.load / weeklySummary.plannedLoad) * 100,
          ),
        )
      : 0;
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
  const mobileChartPoints = chartPoints.map((point) => ({
    ...point,
    label: chartDateFormat.format(dayjs(point.key).toDate()),
  }));
  const formatLoad = (value: number | undefined) =>
    isLoading || value == null
      ? "—"
      : new Intl.NumberFormat(locale, {
          maximumFractionDigits: Math.abs(value) >= 100 ? 0 : 1,
        }).format(value);

  return (
        <SoftPanel
          className="flex flex-col gap-3"
          header={<SectionHeader title={t("load.chartTitle")} />}
        >
          <div className="grid grid-cols-2 gap-2">
            <div className="flex min-w-0 flex-col rounded-surface bg-surface-strong px-3 py-2.5 md:rounded-md md:bg-neutral-100 md:dark:bg-muted/45">
              <div className="truncate text-mobile-caption font-medium text-muted-foreground pc:text-xs">
                {t("load.weeklyTrainingLoad")}
              </div>
              <div className="mt-2 flex items-end justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div
                    data-testid="home-weekly-load"
                    className="text-2xl font-semibold leading-none tabular-nums text-load"
                  >
                    {isLoading ? "—" : Math.round(weeklyActualSummary.load)}
                  </div>
                  <div className="mt-1 text-[10px] text-muted-foreground">{t("load.loadUnit")}</div>
                </div>
                {weeklySummary.plannedLoad > 0 ? (
                  <div className="shrink-0 text-right">
                    <div className="text-[10px] text-muted-foreground">
                      {t("load.goal")} {weeklySummary.plannedLoad}
                    </div>
                    <div className="mt-0.5 text-sm font-semibold tabular-nums text-[hsl(var(--emerald-600))] dark:text-[hsl(var(--emerald-400))]">
                      {loadProgress}%
                    </div>
                  </div>
                ) : (
                  <div className="max-w-24 shrink-0 text-right text-[10px] leading-4 text-muted-foreground">
                    {t("load.noPlanTarget")}
                  </div>
                )}
              </div>
              {weeklySummary.plannedLoad > 0 ? (
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800">
                  <div
                    aria-label={t("load.weeklyTrainingLoad")}
                    aria-valuemax={100}
                    aria-valuemin={0}
                    aria-valuenow={loadProgress}
                    className="h-full rounded-full bg-[hsl(var(--emerald-500))] dark:bg-[hsl(var(--emerald-400))]"
                    role="progressbar"
                    style={{ width: `${loadProgress}%` }}
                  />
                </div>
              ) : null}
            </div>

            <div className="flex min-w-0 flex-col rounded-surface bg-surface-strong px-3 py-2.5 md:rounded-md md:bg-neutral-100 md:dark:bg-muted/45">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1 truncate text-mobile-caption font-medium text-muted-foreground pc:text-xs">
                  {t("load.weeklySessionCount")}
                </div>
                <div className="shrink-0 text-right">
                  <div className="flex items-baseline justify-end gap-1">
                    <span className="text-2xl font-semibold leading-none tabular-nums">
                      {weeklyActualSummary.activityCount}
                    </span>
                    {weeklySummary.plannedSessions > 0 ? (
                      <span className="text-xs tabular-nums text-muted-foreground">
                        / {weeklySummary.plannedSessions}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-1 text-[9px] text-muted-foreground">
                    {weeklySummary.plannedSessions > 0
                      ? `${t("load.completedLabel")} / ${t("load.goal")}`
                      : t("load.completedLabel")}
                  </div>
                </div>
              </div>
              <div className="mt-auto flex items-end justify-between gap-1 pt-1">
                {weeklySummary.sessionBars.map((bar, index) => {
                  const actual = weeklyActualSummary.activityCountsByDay[index] ?? 0;
                  const plannedHeight = Math.max(
                    6,
                    Math.round((Math.max(actual, bar.planned) / sessionCountScale) * 30),
                  );
                  const completedRatio =
                    Math.max(actual, bar.planned) > 0 ? actual / Math.max(actual, bar.planned) : 0;
                  return (
                    <div key={dateKeys[index]} className="min-w-0 flex-1 text-center">
                      <div
                        aria-hidden="true"
                        className="mx-auto flex w-full max-w-3 items-end overflow-hidden rounded-t-sm bg-neutral-200 dark:bg-neutral-700/80"
                        style={{ height: plannedHeight }}
                      >
                        <div
                          className="w-full bg-[hsl(var(--emerald-500))] dark:bg-[hsl(var(--emerald-400))]"
                          style={{ height: plannedHeight * completedRatio }}
                        />
                      </div>
                      <div className="mt-1 truncate text-[8px] text-muted-foreground">
                        {homeData.loadComparison.days[index]?.day}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="rounded-surface bg-surface-strong px-2 pb-2 pt-2.5 md:rounded-xl md:bg-neutral-100 md:px-0 md:pt-4 md:dark:bg-muted/45">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-1 text-[11px] text-muted-foreground md:mb-2 md:gap-3 md:px-4 md:text-xs">
              <div className="flex min-w-0 items-center gap-3">
                <span className="inline-flex items-center gap-1.5">
                  <span className="block h-[3px] w-3 shrink-0 rounded-full bg-palette-violet-600 dark:bg-palette-violet-400" />
                  {t("load.actual")}
                </span>
                <span className="inline-flex items-center gap-1.5">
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
              <span className="shrink-0 tabular-nums text-muted-foreground">
                {isMobileViewport ? (
                  <>
                    {t("load.actual")}{" "}
                    <strong className="font-semibold text-foreground">
                      {formatLoad(selectedPoint?.actual)}
                    </strong>
                    {" · "}
                    {t("load.expected")}{" "}
                    <strong className="font-semibold text-foreground">
                      {formatLoad(selectedPoint?.planned)}
                    </strong>
                  </>
                ) : (
                  t("load.todayValues", {
                    planned: formatLoad(selectedPoint?.planned),
                    actual: formatLoad(selectedPoint?.actual),
                  })
                )}
              </span>
            </div>
            {isLoading ? (
              <Skeleton className="h-[130px] w-full md:h-44" />
            ) : hasData ? (
              <HomeWeeklyLoadChart
                compact={isMobileViewport}
                data={isMobileViewport ? mobileChartPoints : chartPoints}
                className="h-[130px] max-md:[&_.recharts-cartesian-axis-tick_text]:text-[10px] md:h-44"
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
          </div>
        </SoftPanel>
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
              const Icon = item.icon;
              const mobileLabel = getMobileLabel(item);
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  aria-label={`${mobileLabel}, ${item.mobileValue}, ${item.mobileHint}`}
                  className="group min-h-[124px] min-w-0 rounded-surface bg-neutral-100 p-3 transition-colors active:bg-neutral-200 dark:bg-muted/45 dark:active:bg-muted"
                >
                  <div className="flex h-full min-h-[100px] flex-col justify-between gap-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 text-sm font-semibold leading-5 text-foreground">
                        {mobileLabel}
                      </div>
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-control bg-background text-muted-foreground dark:bg-black/20">
                        <Icon className="size-4" aria-hidden="true" />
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
                        <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" />
                      </div>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
          <div className="hidden grid-cols-2 gap-3 pc:grid">
            {homeData.summaryMetrics.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.key}
                  href={item.desktopHref}
                  className="group rounded-surface bg-neutral-100 px-3 py-3 transition-colors hover:bg-neutral-200 dark:bg-muted/45 dark:hover:bg-muted"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-background text-muted-foreground transition-colors group-hover:text-foreground dark:bg-black/20">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-3">
                        <div className="truncate text-sm font-semibold">{item.title}</div>
                        <span className="shrink-0 rounded-md bg-background px-2 py-0.5 text-mobile-unit text-muted-foreground pc:text-[10px] dark:bg-black/20">
                          {item.label}
                        </span>
                      </div>
                      <div className="mt-1 truncate text-mobile-caption text-muted-foreground pc:text-xs">
                        {item.value} · {item.hint}
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                  </div>
                </Link>
              );
            })}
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
        <MobileHealthOverviewSection appearance="soft" />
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
            className="flex flex-col gap-2 pc:gap-1.5"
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
                    <ArrowRight className="size-3.5" aria-hidden="true" />
                  </Link>
                }
              />
            }
          >
            <div className="space-y-1.5">
              {homeData.today.plannedWorkouts.length === 0 ? (
                <div className="rounded-surface bg-surface-strong px-3 py-2.5 text-sm text-muted-foreground pc:border pc:border-dashed pc:border-border/70 pc:bg-neutral-100 pc:px-4 pc:py-6 pc:dark:bg-muted/45">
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
                      <span className="inline-flex max-w-full items-center gap-1.5 text-mobile-caption text-muted-foreground pc:text-[11px]">
                        <Link2 className="h-3.5 w-3.5 shrink-0" />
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
                            className="pointer-events-auto rounded-compact bg-background/35 px-1.5 py-0.5 text-mobile-caption text-muted-foreground/65 transition-colors hover:bg-background/80 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60 dark:bg-black/10 dark:hover:bg-muted pc:text-[11px]"
                          >
                            {pendingWorkoutId === workout.id
                              ? t("todayExecution.actionPending")
                              : t("todayExecution.actionPostpone")}
                          </button>
                          <button
                            type="button"
                            disabled={pendingWorkoutId === workout.id}
                            onClick={() => setPendingSkipWorkout(workout)}
                            className="pointer-events-auto rounded-compact bg-background/35 px-1.5 py-0.5 text-mobile-caption text-destructive/55 transition-colors hover:bg-destructive/10 hover:text-destructive disabled:cursor-not-allowed disabled:opacity-60 dark:bg-black/10 pc:text-[11px]"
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
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              }
            />
          }
        >
          {list.length > 0 ? (
            <div className="space-y-3">
              {list.map((activity) => {
                const statusText = statusLabel(activity.status);
                return (
                  <Link
                    key={`${activity.id}-${activity.hashId}`}
                    href={`/activities/${activity.hashId}`}
                    className="group flex items-center gap-3 rounded-md bg-neutral-100 p-2.5 transition-colors hover:bg-neutral-200 dark:bg-muted/45 dark:hover:bg-muted"
                  >
                    <MapThumbnail
                      darkUrl={activity.mapThumbnailDarkUrl}
                      lightUrl={activity.mapThumbnailUrl}
                      sizes="96px"
                      className="h-20 w-24"
                      fallback={
                        <div className="flex h-full w-full items-center justify-center bg-secondary text-muted-foreground">
                          <Route className="h-5 w-5" aria-hidden="true" />
                        </div>
                      }
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">
                        {getLocalizedActivityTitle(
                          activity,
                          tActivityTitle,
                          t("recentActivity.untitled"),
                        )}
                      </div>
                      <div className="mt-0.5 text-mobile-caption pc:text-xs text-muted-foreground">
                        {activity.startTime
                          ? formatLocalMonthDayClock(activity.startTime, timeFormat)
                          : homeData.recentActivity.time}
                      </div>
                      <div className="mt-0.5 truncate text-mobile-caption pc:text-xs text-muted-foreground">
                        {typeof activity.distance === "number" && typeof activity.duration === "number"
                          ? `${(activity.distance / 1000).toFixed(1)} km · ${Math.round(activity.duration / 60)} min`
                          : homeData.recentActivity.summary}
                      </div>
                    </div>
                    {statusText ? (
                      <span className="shrink-0 rounded-md bg-background px-2 py-0.5 text-mobile-unit pc:text-[10px] text-muted-foreground dark:bg-black/20">
                        {statusText}
                      </span>
                    ) : null}
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="rounded-md bg-neutral-100 p-3 text-mobile-caption pc:text-xs text-muted-foreground dark:bg-muted/45">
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
}: {
  homeData: ReturnType<typeof buildHomeData>;
  t: TranslateFn;
  timeFormat: TimeFormat;
  plannedWorkouts?: V2HomePlanWorkout[];
}) {
  const isMobileViewport = useMobileViewport();

  return (
    <div
      className={
        "flex flex-col gap-x-3 gap-y-0 " +
        "md:grid md:grid-cols-[minmax(0,1fr)_320px] md:items-start"
      }
    >
      <main className="contents md:flex md:min-h-0 md:min-w-0 md:flex-col md:gap-0 md:order-none">
        <div className="order-2 min-w-0 md:order-none">
          <DeferredMount
            fallback={<Skeleton className="h-64 w-full" aria-hidden="true" />}
          >
            <LoadComparisonChart
              homeData={homeData}
              plannedWorkouts={plannedWorkouts}
              t={t}
            />
          </DeferredMount>
        </div>
        <div className="order-1 min-w-0 md:order-none">
          <TodayExecutionPanel homeData={homeData} t={t} />
        </div>
        <div className="order-4 min-w-0 md:order-none">
          <SummaryPanel homeData={homeData} t={t} />
        </div>
        {isMobileViewport === false ? (
          <div className="hidden min-w-0 md:block md:order-none">
            <HomeMetricsOverviewSection />
          </div>
        ) : null}
      </main>
      <aside className="contents md:flex md:min-w-0 md:flex-col md:gap-0">
        <div className="order-3 min-w-0 md:order-none">
          <DeferredMount
            fallback={<Skeleton className="h-52 w-full" aria-hidden="true" />}
          >
            <CurrentStatePanel />
          </DeferredMount>
        </div>
        <div className="order-5 min-w-0 md:order-none">
          <DeferredMount
            fallback={<Skeleton className="h-64 w-full" aria-hidden="true" />}
          >
            <RecentActivityPanel
              homeData={homeData}
              t={t}
              timeFormat={timeFormat}
            />
          </DeferredMount>
        </div>
        {isMobileViewport === false ? (
          <div className="order-7 hidden min-w-0 md:block md:order-none">
            <HomeUploadTrainingDesktop t={t} />
          </div>
        ) : null}
      </aside>
    </div>
  );
}

function EmptyHomePage({
  t,
  homeData,
  timeFormat,
}: {
  t: TranslateFn;
  homeData: ReturnType<typeof buildHomeData>;
  timeFormat: TimeFormat;
}) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col">
      <div className="flex flex-col gap-3">
      <header className="">
        <section className="relative">
          <HomeSuggestionCardStack
            suggestion={{
              title: homeData.aiTodaySuggestion.title,
              date: homeData.today.date,
              weekday: homeData.today.weekday,
              summary: homeData.aiTodaySuggestion.summary,
              tags: homeData.aiTodaySuggestion.tags,
              weatherAttribution: homeData.aiTodaySuggestion.weatherAttribution,
              details: homeData.aiTodaySuggestion.details,
            }}
            suggestionPreviewLeading={<MobilePmcStatusPreview />}
            suggestionLeadingActions={
              <>
                <PlanCreateLauncher
                  variant="default"
                  size="sm"
                  className="w-8 px-0 pc:w-auto pc:px-3"
                >
                  <Plus data-icon="inline-start" aria-hidden />
                  <span className="sr-only pc:not-sr-only">
                    {t("empty.createPlan")}
                  </span>
                </PlanCreateLauncher>
              </>
            }
          />
        </section>
      </header>

      <HomeContinuationProposalCard />

      </div>
      <HomeTwoColumnSection homeData={homeData} t={t} timeFormat={timeFormat} />
      {/* <VipPricingPlansSection /> */}
    </div>
  );
}

function V2HomeDialogs() {
  return (
    <>
      <TimezoneProfilePromptDialog />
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
  advice,
  fallbackTitle,
}: {
  baseHomeData: HomeData;
  advice: V2HomeTodayAdvice | AiTodaySuggestionResponse | null | undefined;
  fallbackTitle: string;
}) {
  const summary = advice?.summary?.trim();
  const tags = advice?.tags?.filter(Boolean) ?? [];

  return {
    ...baseHomeData.aiTodaySuggestion,
    title:
      advice?.source === "fallback"
        ? fallbackTitle
        : baseHomeData.aiTodaySuggestion.title,
    summary: summary || baseHomeData.aiTodaySuggestion.summary,
    tags: tags.slice(0, 5),
    weatherAttribution: advice?.weatherAttribution ?? null,
    details:
      advice && "version" in advice && advice.version === 2 ? advice : null,
  };
}

export default function V2HomePageClient({
  initialData,
}: {
  initialData: V2HomeResponse;
}) {
  const t = useTranslations("V2HomePage");
  const tSports = useTranslations("SportCatalog");
  const tAiConsent = useTranslations("AiDataConsent");
  const rollingT = useTranslations("RollingPlan");
  const queryClient = useQueryClient();
  const locale = useLocale();
  const tSidebar = useTranslations("sidebar");
  const { timeFormat } = useStore();
  const deviceTimezone = useDeviceTimezone();
  const publicDemo = usePublicDemo();
  const aiConsent = useAiDataConsent({ enabled: !publicDemo.active });
  const hasAiDataConsent = aiConsent.data?.granted === true;
  const canUseAiSuggestion = publicDemo.active || hasAiDataConsent;
  useSetPageTitle(tSidebar("home"));
  useMobileNavigation({
    title: <ThemeLogo width={120} height={24} />,
  });
  const baseHomeData = useMemo(() => buildHomeData(t), [t]);
  const shouldVerifyEmptyInitialData =
    !initialData.activePlan &&
    !initialData.recentActivity &&
    !initialData.fitnessStatus &&
    !initialData.profile;
  const { data: latestHomeData } = useQuery({
    queryKey: [...queryKeys.home.v2(), locale] as const,
    queryFn: () => getV2Home(locale),
    initialData,
    refetchOnMount: shouldVerifyEmptyInitialData ? "always" : true,
    refetchOnWindowFocus: true,
  });
  const sourceData = latestHomeData ?? initialData;
  const activePlan = sourceData.activePlan;
  const adviceRefetchInterval = useMemo(
    () => createTodaySuggestionRefetchInterval(),
    [],
  );
  const {
    data: todayAdvice,
    isPending: isTodayAdvicePending,
    isError: isTodayAdviceError,
  } = useQuery({
    queryKey: [
      "v2-home-today-advice",
      locale,
      deviceTimezone,
      publicDemo.active
        ? "public-demo"
        : (aiConsent.data?.decidedAt ?? "consented"),
    ] as const,
    queryFn: async () =>
      getAiTodaySuggestion(
        locale,
        deviceTimezone ?? undefined,
        hasAiDataConsent ? await readAuthorizedWeatherLocation() : null,
      ),
    enabled: deviceTimezone !== null && canUseAiSuggestion,
    meta: { errorSurface: "silent" },
    staleTime: 0,
    refetchOnMount: "always",
    refetchInterval: adviceRefetchInterval,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
    retry: false,
  });
  const resolvedTodayAdvice = isTodayAdviceError
    ? undefined
    : (todayAdvice ?? sourceData.aiTodaySuggestion);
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
        advice: resolvedTodayAdvice,
        fallbackTitle: t("aiTodaySuggestion.fallbackTitle"),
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
    resolvedTodayAdvice,
    rollingT,
    sourceData,
    t,
    tSports,
    timeFormat,
  ]);
  const isTodayAdviceLoading =
    !publicDemo.active &&
    (!aiConsent.isFetchedAfterMount ||
      (hasAiDataConsent && isTodayAdvicePending));
  const displayedHomeData = useMemo(() => {
    if (isTodayAdviceError) {
      return {
        ...homeData,
        aiTodaySuggestion: {
          ...homeData.aiTodaySuggestion,
          title: t("aiTodaySuggestion.fallbackTitle"),
          summary: t("aiTodaySuggestion.loadFailed"),
          tags: [],
          details: null,
        },
      };
    }
    if (isTodayAdviceLoading) {
      return {
        ...homeData,
        aiTodaySuggestion: {
          ...homeData.aiTodaySuggestion,
          summary: t("aiTodaySuggestion.loading"),
          tags: homeData.aiTodaySuggestion.tags.slice(0, 3),
        },
      };
    }
    if (!publicDemo.active && !hasAiDataConsent) {
      return {
        ...homeData,
        aiTodaySuggestion: {
          ...homeData.aiTodaySuggestion,
          title: tAiConsent("title"),
          summary: tAiConsent("summary"),
          tags: [tAiConsent("reviewAction")],
        },
      };
    }
    return homeData;
  }, [
    hasAiDataConsent,
    homeData,
    isTodayAdviceLoading,
    isTodayAdviceError,
    todayAdvice,
    publicDemo.active,
    t,
    tAiConsent,
  ]);
  const refreshHome = useCallback(
    () =>
      Promise.all([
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
      ]),
    [queryClient],
  );

  if (!activePlan) {
    return (
      <MobilePullToRefresh onRefresh={refreshHome}>
        <V2HomeDialogs />
        <div className="mx-auto w-full max-w-6xl px-1 pb-2">
          <AiDataConsentReminder />
        </div>
        <EmptyHomePage
          t={t}
          homeData={displayedHomeData}
          timeFormat={timeFormat}
        />
      </MobilePullToRefresh>
    );
  }

  const rolling = isRollingPlan(activePlan);

  return (
    <MobilePullToRefresh onRefresh={refreshHome}>
      <V2HomeDialogs />
      <div className="mx-auto flex w-full max-w-6xl flex-col pb-2">
        <div className="flex flex-col gap-2">
        <AiDataConsentReminder />
        <header className="pc:px-1">
          <div className="grid grid-cols-1 gap-2 pc:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] pc:gap-2">
            <section className="relative min-w-0">
              <HomeSuggestionCardStack
                suggestion={{
                  title: displayedHomeData.aiTodaySuggestion.title,
                  date: displayedHomeData.today.date,
                  weekday: displayedHomeData.today.weekday,
                  summary: displayedHomeData.aiTodaySuggestion.summary,
                  tags: displayedHomeData.aiTodaySuggestion.tags,
                  weatherAttribution:
                    displayedHomeData.aiTodaySuggestion.weatherAttribution,
                  details: displayedHomeData.aiTodaySuggestion.details,
                }}
                suggestionPreviewLeading={<MobilePmcStatusPreview />}
              />
            </section>

            <div className="hidden min-w-0 flex-col gap-1.5 pc:flex">
              <div className="flex items-center gap-2 text-mobile-caption text-muted-foreground pc:min-h-8 pc:text-xs">
                <CalendarRange className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="truncate">{homeData.currentPlan.title}</span>
              </div>

              <Link
                href="/plan"
                className="group flex min-h-[150px] min-w-0 flex-1 flex-col rounded-surface bg-neutral-100 px-4 pt-3 pb-2 text-foreground transition-colors hover:bg-neutral-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-surface-strong dark:hover:bg-muted"
              >
                <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
                  <h1 className="min-w-0 flex-[1_1_9rem] break-words text-base font-semibold leading-6 tracking-normal">
                    {displayedHomeData.currentPlan.cycle}
                  </h1>
                  <span className="ms-auto max-w-full shrink-0 rounded-md bg-background px-2 py-0.5 text-mobile-caption text-muted-foreground pc:text-[11px]">
                    {rolling
                      ? rollingT("shortTitle")
                      : displayedHomeData.currentPlan.weekLabel}
                  </span>
                </div>

                {displayedHomeData.currentPlan.metaSummary ? (
                  <p className="mt-1 truncate text-mobile-caption text-muted-foreground pc:text-xs">
                    {displayedHomeData.currentPlan.metaSummary}
                  </p>
                ) : null}

                {displayedHomeData.currentPlan.totalWorkouts > 0 ? (
                  <div className="mt-2 h-1 overflow-hidden rounded-full bg-foreground/10 dark:bg-white/10">
                    <div
                      aria-label={displayedHomeData.currentPlan.title}
                      aria-valuemax={100}
                      aria-valuemin={0}
                      aria-valuenow={Math.min(
                        100,
                        Math.round(
                          (displayedHomeData.currentPlan.completedWorkouts /
                            displayedHomeData.currentPlan.totalWorkouts) *
                            100,
                        ),
                      )}
                      className="h-full rounded-full bg-[hsl(var(--emerald-500))] dark:bg-[hsl(var(--emerald-400))]"
                      role="progressbar"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            (displayedHomeData.currentPlan.completedWorkouts /
                              displayedHomeData.currentPlan.totalWorkouts) *
                              100,
                          ),
                        )}%`,
                      }}
                    />
                  </div>
                ) : null}

                <div className="mt-3 min-w-0 pb-3">
                  <div className="flex items-center justify-between gap-2 text-mobile-caption text-muted-foreground pc:text-[11px]">
                    <span>
                      {displayedHomeData.currentPlan.nextSessionLabel}
                    </span>
                    {displayedHomeData.currentPlan.nextSessionDate ? (
                      <span className="shrink-0 tabular-nums">
                        {displayedHomeData.currentPlan.nextSessionDate}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-0.5 truncate text-sm font-medium leading-5 text-foreground">
                    {displayedHomeData.currentPlan.nextSessionTitle}
                  </div>
                </div>

                <div className="mt-auto flex items-center justify-between gap-3 border-t border-foreground/8 pt-2.5 text-mobile-caption font-medium text-foreground transition-colors pc:text-xs dark:border-white/8">
                  <span>{t("header.viewCurrentPlan")}</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 transition-transform group-hover:translate-x-0.5" />
                </div>
              </Link>
            </div>
          </div>
          {/* <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
            <PlanCreateLauncher className="inline-flex items-center gap-1.5 rounded-md bg-foreground px-3 py-2 text-sm font-medium text-background transition-opacity hover:opacity-90">
              <Plus className="h-4 w-4" />
              {t("empty.createPlan")}
            </PlanCreateLauncher>
          </div> */}
        </header>

        </div>
        <HomeTwoColumnSection
          homeData={displayedHomeData}
          t={t}
          timeFormat={timeFormat}
          plannedWorkouts={sourceData.activePlan?.currentWeekWorkouts}
        />
        {/* <VipPricingPlansSection /> */}
      </div>
    </MobilePullToRefresh>
  );
}
