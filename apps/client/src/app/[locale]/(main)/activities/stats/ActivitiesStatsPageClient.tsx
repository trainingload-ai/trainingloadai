"use client";

import { sectionHeaderClassName, sectionStackClassName } from "@/components/ui/section-header";

import * as React from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { getLocalIanaTimezone, useActivityMetricSummary } from "@/api/charts";
import {
  getV2ActivitiesFeed,
  type V2ActivitiesFeedQuery,
} from "@/api/v2-activities";
import { ArrowLeft02Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Link } from "@/i18n/navigation";
import { useMobileNavigation } from "@/components/mobile-app/components/MobileNavigationProvider";
import { Button } from "@/components/ui/button";
import { DeferredMount } from "@/components/deferred-mount";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useSetPageTitle } from "@/hooks/useSetPageTitle";
import { dayjs } from "@/lib/dayjs-tz";
import { useStore, type SportType } from "@/lib/store";
import { cn } from "@/lib/utils";
import {
  getActivityMetricLabel,
  type SupportedMetricKey,
} from "../components/ActivitiesStats/activities-stats-model";
import {
  ActivityContributionHeatmap,
  type ActivityContributionDay,
} from "../components/ActivitiesStats/ActivityContributionHeatmap";
import type { ChartGranularity } from "./ActivitiesMetricLineChart";

const MetricLineChart = dynamic(
  () =>
    import("./ActivitiesMetricLineChart").then(
      (module) => module.ActivitiesMetricLineChart,
    ),
  {
    loading: () => (
      <Skeleton className="h-[292px] w-full animate-none rounded-card bg-surface" />
    ),
  },
);

const LINE_METRICS: SupportedMetricKey[] = [
  "distance",
  "duration",
  "heartRate",
  "count",
  "calories",
];

const CHART_GRANULARITY_OPTIONS = [
  { value: "day", labelKey: "granularity.day" },
  { value: "week", labelKey: "granularity.week" },
  { value: "month", labelKey: "granularity.month" },
] satisfies Array<{ value: ChartGranularity; labelKey: string }>;

function buildContributionDays(
  rows: Array<{ time: string; value: number | null }> | undefined,
) {
  return (rows ?? []).map<ActivityContributionDay>((row) => ({
    date: /^\d{4}-\d{2}-\d{2}$/.test(row.time)
      ? row.time
      : dayjs(row.time).format("YYYY-MM-DD"),
    count: Math.max(0, Math.round(row.value ?? 0)),
  }));
}

function toFeedSportType(
  sportType: SportType,
): V2ActivitiesFeedQuery["sportType"] {
  return sportType === "all" ? "ALL" : sportType;
}

async function fetchEarliestActivityYear(sportType: SportType) {
  const response = await getV2ActivitiesFeed({
    page: 1,
    perPage: 1,
    sportType: toFeedSportType(sportType),
    orderBy: "startTime",
    orderDirection: "asc",
  });
  const startTime = response.items[0]?.startTime;
  if (!startTime) return null;
  const date = dayjs(startTime);
  return date.isValid() ? date.year() : null;
}

function buildYearOptions({
  currentYear,
  firstYear,
}: {
  currentYear: number;
  firstYear: number | null | undefined;
}) {
  const startYear =
    typeof firstYear === "number" && Number.isFinite(firstYear)
      ? Math.min(firstYear, currentYear)
      : currentYear;

  return Array.from(
    { length: currentYear - startYear + 1 },
    (_, index) => currentYear - index,
  );
}

function YearHeatmapCard({
  days,
  isLoading,
  rangeEnd,
  rangeStart,
}: {
  days: ActivityContributionDay[];
  isLoading: boolean;
  rangeEnd: string;
  rangeStart: string;
}) {
  return (
    <section className="overflow-hidden rounded-card bg-card p-4 shadow-card">
      {isLoading ? (
        <Skeleton className="h-[128px] w-full animate-none rounded-control bg-muted" />
      ) : (
        <ActivityContributionHeatmap
          days={days}
          rangeEnd={rangeEnd}
          rangeStart={rangeStart}
          variant="showcase"
        />
      )}
    </section>
  );
}

function YearSelect({
  year,
  years,
  onYearChange,
}: {
  year: number;
  years: number[];
  onYearChange: (year: number) => void;
}) {
  return (
    <Select
      value={String(year)}
      onValueChange={(value) => {
        const parsed = Number(value);
        if (Number.isFinite(parsed)) onYearChange(parsed);
      }}
    >
      <SelectTrigger className="h-11 w-[96px] rounded-control bg-input-surface tabular-nums pc:h-9">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {years.map((option) => (
          <SelectItem key={option} value={String(option)} className="tabular-nums">
            {option}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function MetricSelect({
  metricKey,
  onMetricChange,
}: {
  metricKey: SupportedMetricKey;
  onMetricChange: (metricKey: SupportedMetricKey) => void;
}) {
  const t = useTranslations("V2ActivitiesStatsPage");
  const tActivities = useTranslations("activities");
  const tDashboard = useTranslations("dashboard");

  return (
    <Select
      value={metricKey}
      onValueChange={(value) => onMetricChange(value as SupportedMetricKey)}
    >
      <SelectTrigger className="h-11 w-[128px] rounded-control bg-input-surface pc:h-9">
        <SelectValue placeholder={t("controls.metric")} />
      </SelectTrigger>
      <SelectContent>
        {LINE_METRICS.map((option) => (
          <SelectItem key={option} value={option}>
            {getActivityMetricLabel(tActivities, tDashboard, option)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function GranularitySelect({
  granularity,
  onGranularityChange,
}: {
  granularity: ChartGranularity;
  onGranularityChange: (granularity: ChartGranularity) => void;
}) {
  const t = useTranslations("TimeFilters");

  return (
    <Select
      value={granularity}
      onValueChange={(value) => onGranularityChange(value as ChartGranularity)}
    >
      <SelectTrigger className="h-11 w-[100px] rounded-control bg-input-surface pc:h-9">
        <SelectValue placeholder={t("granularity.placeholder")} />
      </SelectTrigger>
      <SelectContent>
        {CHART_GRANULARITY_OPTIONS.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {t(option.labelKey)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function SectionHeading({ children, title }: { children?: React.ReactNode; title: string }) {
  return (
    <div className={cn(sectionHeaderClassName, "flex-wrap")}>
      <div className="min-w-0">
        <h2 className="truncate text-sm font-semibold text-foreground">{title}</h2>
      </div>
      {children ? <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div> : null}
    </div>
  );
}

function getHeatmapRange(year: number, currentYear: number) {
  const rangeEnd =
    year === currentYear
      ? dayjs().startOf("day")
      : dayjs(`${year}-12-31`).startOf("day");

  return {
    start: rangeEnd.subtract(364, "day"),
    end: rangeEnd,
  };
}

export function ActivitiesStatsPageClient() {
  const t = useTranslations("V2ActivitiesStatsPage");
  const searchParams = useSearchParams();
  const initialYear = React.useMemo(() => {
    const toParam = searchParams?.get("to") ?? searchParams?.get("from");
    if (toParam && /^\d{4}-\d{2}-\d{2}$/.test(toParam)) {
      const parsed = Number(toParam.slice(0, 4));
      if (Number.isFinite(parsed) && parsed >= 2000 && parsed <= 2100) {
        return parsed;
      }
    }
    return dayjs().year();
  }, [searchParams]);
  const initialMetric = React.useMemo<SupportedMetricKey>(() => {
    const raw = (searchParams?.get("metric") ?? "").trim().toLowerCase();
    if (raw === "duration" || raw === "duration_min") return "duration";
    if (raw === "heartrate" || raw === "avg_heart_rate") return "heartRate";
    if (raw === "count" || raw === "activity_count" || raw === "sessions") return "count";
    if (raw === "calories") return "calories";
    return "distance";
  }, [searchParams]);
  const initialGranularity = React.useMemo<ChartGranularity>(() => {
    const fromParam = searchParams?.get("from");
    const toParam = searchParams?.get("to");
    if (fromParam && toParam) {
      const span =
        Math.round((Date.parse(toParam) - Date.parse(fromParam)) / 86_400_000) +
        1;
      if (Number.isFinite(span)) {
        if (span <= 30) return "day";
        if (span <= 180) return "week";
      }
    }
    return "month";
  }, [searchParams]);
  const [year, setYear] = React.useState(initialYear);
  const [metricKey, setMetricKey] =
    React.useState<SupportedMetricKey>(initialMetric);
  const [chartGranularity, setChartGranularity] =
    React.useState<ChartGranularity>(initialGranularity);
  const { activitiesFilters, setActivitiesSportType } = useStore();
  React.useEffect(() => {
    const sportParam = (searchParams?.get("sport") ?? "").trim().toUpperCase();
    if (
      sportParam === "RUN" ||
      sportParam === "CYCLING" ||
      sportParam === "SWIM" ||
      sportParam === "STRENGTH"
    ) {
      setActivitiesSportType(sportParam as SportType);
    }
  }, [searchParams, setActivitiesSportType]);
  const selectedSportType = activitiesFilters.selectedSportType;
  const tActivities = useTranslations("activities");
  useSetPageTitle(t("title"));
  useMobileNavigation({ title: t("title"), backHref: "/activities" });

  const currentYear = dayjs().year();
  const earliestActivityYearQuery = useQuery({
    queryKey: ["v2-activities-stats-earliest-year", selectedSportType],
    queryFn: () => fetchEarliestActivityYear(selectedSportType),
  });
  const years = React.useMemo(
    () =>
      buildYearOptions({
        currentYear,
        firstYear: earliestActivityYearQuery.data,
      }),
    [currentYear, earliestActivityYearQuery.data],
  );
  const effectiveYear =
    years.length > 0 && !years.includes(year) ? years[0] : year;
  const heatmapRange = React.useMemo(
    () => getHeatmapRange(effectiveYear, currentYear),
    [currentYear, effectiveYear],
  );
  const timezone = React.useMemo(() => getLocalIanaTimezone(), []);
  const { data: heatmapData, isLoading: heatmapLoading } =
    useActivityMetricSummary("count", {
      startDate: heatmapRange.start.format("YYYY-MM-DD"),
      endDate: heatmapRange.end.format("YYYY-MM-DD"),
      timezone,
      sportType: selectedSportType,
      mode: "range",
      aggVersion: "2",
    });
  const contributionDays = React.useMemo(
    () => buildContributionDays(heatmapData?.rows),
    [heatmapData?.rows],
  );

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
      <header className="hidden items-center justify-between gap-3 pc:flex">
        <div className="flex min-w-0 items-center gap-2">
          <Button variant="ghost" size="icon-sm" asChild>
            <Link href="/activities" aria-label={tActivities("activities")}>
              <HugeIcon icon={ArrowLeft02Icon} className="size-4" aria-hidden="true" />
            </Link>
          </Button>
          <h1 className="truncate text-lg font-semibold tracking-tight text-foreground">
            {t("title")}
          </h1>
        </div>
        {years.length > 0 ? (
          <YearSelect year={effectiveYear} years={years} onYearChange={setYear} />
        ) : null}
      </header>

      <div
        data-testid="activities-stats-grid"
        className="flex min-w-0 flex-col gap-4"
      >
        <main className={cn("flex min-w-0 flex-col gap-4", sectionStackClassName)}>
          <YearHeatmapCard
            days={contributionDays}
            isLoading={heatmapLoading}
            rangeEnd={heatmapRange.end.format("YYYY-MM-DD")}
            rangeStart={heatmapRange.start.format("YYYY-MM-DD")}
          />

          <section className="">
            <SectionHeading title={t("chartTitle")}>
              {years.length > 0 ? (
                <div className="pc:hidden">
                  <YearSelect year={effectiveYear} years={years} onYearChange={setYear} />
                </div>
              ) : null}
              <MetricSelect
                metricKey={metricKey}
                onMetricChange={setMetricKey}
              />
              <GranularitySelect
                granularity={chartGranularity}
                onGranularityChange={setChartGranularity}
              />
            </SectionHeading>
            <div className="space-y-2">
            <DeferredMount
              fallback={
                <Skeleton className="h-[292px] w-full animate-none rounded-card bg-surface" />
              }
            >
              <MetricLineChart
                granularity={chartGranularity}
                metricKey={metricKey}
                year={effectiveYear}
              />
            </DeferredMount>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
