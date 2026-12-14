"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useQuery } from "@tanstack/react-query";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { ArrowUpRight01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import {
  PMC_PROJECTION_SCOPES,
  type PmcProjectionScope,
} from "@shared/pmc-projection";
import { apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/query-keys";
import { usePmcProjection } from "@/api/pmc-projection";
import { Button } from "@/components/ui/button";
import { ChartSkeleton } from "@/components/charts/ChartSkeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { useThemeColor } from "@/components/charts/uplot/useElementSize";
import {
  pmcAccentToken,
  type PmcMetric,
} from "@/components/charts/pmc/pmc-visuals";
import { hasPlottablePmcMetric } from "@/components/charts/pmc/pmc-projection-model";
import { useStore } from "@/lib/store";
import { MetricHistoryRangeTabs } from "./MetricHistoryRangeTabs";
import { formatMetricRangeLabel } from "./metric-history-chart-view-model";
import type { MetricHistoryPanelProps } from "./MetricHistoryDialog";
import type { RangeDays } from "./metric-history-chart-types";
import { metricForecastEnd } from "@/lib/metric-forecast-window";

function PmcDialogChartSkeleton() {
  return (
    <div className="overflow-hidden rounded-surface bg-surface px-2 pt-3 pb-2">
      <ChartSkeleton
        variant="area"
        className="h-[248px] md:h-[318px] px-2 pt-2 pb-1"
      />
    </div>
  );
}

const Chart = dynamic(
  () => import("@/components/charts/pmc/PMCProjectionChart"),
  {
    ssr: false,
    loading: () => <PmcDialogChartSkeleton />,
  },
);

type RawPmcDataPoint = {
  date: string;
  fitness: number;
  fatigue: number;
  form: number;
  value: number;
};

function resolvePmcScope(
  sportTypeOverride: MetricHistoryPanelProps["sportTypeOverride"],
  selectedSport: string | undefined,
): PmcProjectionScope {
  if (sportTypeOverride) {
    if (sportTypeOverride === "all") return "ALL";
    if (
      PMC_PROJECTION_SCOPES.includes(sportTypeOverride as PmcProjectionScope)
    ) {
      return sportTypeOverride as PmcProjectionScope;
    }
  }
  return PMC_PROJECTION_SCOPES.includes(selectedSport as PmcProjectionScope)
    ? (selectedSport as PmcProjectionScope)
    : "ALL";
}

function resolveProjectionHistoryDays(
  dateRange: { from: string; to: string } | undefined,
  range: RangeDays,
): 60 | 90 {
  if (dateRange) {
    const daysAgo = Math.ceil(
      (Date.now() - Date.parse(`${dateRange.from}T00:00:00Z`)) / 86_400_000,
    );
    if (Number.isFinite(daysAgo) && daysAgo > 55) return 90;
  }
  return Number(range) > 60 ? 90 : 60;
}

export function PmcMetricHistoryPanel({
  metricKey,
  title,
  sportTypeOverride,
  defaultRangeDays,
  dateRange,
  description,
  links,
  enabled = true,
  showHeader = true,
  showMetricTitle = true,
  containerClassName,
}: MetricHistoryPanelProps & { metricKey: PmcMetric }) {
  const t = useTranslations("PmcProjection");
  const metricText = useTranslations("dashboard.fitnessStatus");
  const locale = useLocale();
  const format = useFormatter();
  const color = useThemeColor();
  const initialRange: RangeDays = defaultRangeDays ?? "7";
  const [range, setRange] = useState<RangeDays>(initialRange);
  const [useCustomDateRange, setUseCustomDateRange] = useState<boolean>(
    Boolean(dateRange),
  );
  useEffect(() => {
    setRange(initialRange);
    setUseCustomDateRange(Boolean(dateRange));
  }, [dateRange?.from, dateRange?.to, initialRange, metricKey]);

  const selectedSport = useStore(
    (state) => state.dashboardFilters.selectedSportType,
  );
  const scope = resolvePmcScope(sportTypeOverride, selectedSport);
  const activeDateRange = useCustomDateRange ? dateRange : undefined;
  const historyDays = resolveProjectionHistoryDays(activeDateRange, range);
  const query = usePmcProjection(scope, "AUTO", historyDays, enabled, 30);

  const needsHistoricalPmcFallback = Boolean(
    enabled &&
      activeDateRange &&
      scope === "ALL" &&
      query.data &&
      (query.data.history.length === 0 ||
        query.data.history[0].date > activeDateRange.from),
  );
  const historicalQuery = useQuery({
    enabled: needsHistoricalPmcFallback,
    queryKey: queryKeys.pmc.series({
      startDate: activeDateRange?.from,
      endDate: activeDateRange?.to,
    }),
    queryFn: async () => {
      const params = new URLSearchParams({
        startDate: activeDateRange!.from,
        endDate: activeDateRange!.to,
      });
      return (
        (await apiFetch<RawPmcDataPoint[]>(`/pmc/data?${params}`, {
          suppressErrorToast: true,
        })) ?? []
      );
    },
    staleTime: 60_000,
    retry: 1,
  });

  const result = useMemo(() => {
    if (!query.data) return null;
    if (activeDateRange) {
      const from = activeDateRange.from;
      const to = activeDateRange.to;
      if (needsHistoricalPmcFallback && historicalQuery.data) {
        const mappedHistory = historicalQuery.data
          .map((row) => ({
            date: row.date.slice(0, 10),
            basis: "ACTUAL" as const,
            ctl: row.fitness,
            atl: row.fatigue,
            tsb: row.form,
            load: row.value,
            plannedLoad: 0,
            habitLoad: 0,
          }))
          .filter((point) => point.date >= from && point.date <= to);
        return {
          ...query.data,
          targetDate: to,
          history: mappedHistory,
          forecast: query.data.forecast.filter(
            (point) =>
              point.date >= from &&
              point.date <= to &&
              point.date > query.data!.today,
          ),
        };
      }
      return {
        ...query.data,
        targetDate: to,
        history: query.data.history.filter(
          (point) => point.date >= from && point.date <= to,
        ),
        forecast: query.data.forecast.filter(
          (point) =>
            point.date >= from &&
            point.date <= to &&
            point.date > query.data!.today,
        ),
      };
    }
    return {
      ...query.data,
      targetDate: metricForecastEnd(query.data.today, range),
      history: query.data.history.slice(-Number(range)),
      forecast: query.data.forecast.filter(
        (point) => point.date <= metricForecastEnd(query.data!.today, range),
      ),
    };
  }, [
    activeDateRange,
    historicalQuery.data,
    needsHistoricalPmcFallback,
    query.data,
    range,
  ]);
  const value = result?.current?.[metricKey];
  const ranges = (
    <MetricHistoryRangeTabs
      disabled={false}
      rangeDays={range}
      onValueChange={(nextRange) => {
        setUseCustomDateRange(false);
        setRange(nextRange);
      }}
      rangeLabel={(days) =>
        formatMetricRangeLabel({
          days,
          isWeeklyMetric: false,
          locale,
          t: metricText,
        })
      }
    />
  );

  return (
    <div
      className={`flex min-h-0 flex-col gap-5 ${containerClassName ?? ""}`}
      data-testid={`pmc-metric-panel-${metricKey}`}
    >
      {showHeader ? (
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-2">
            {showMetricTitle ? (
              <h2 className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor: color(pmcAccentToken(metricKey, value)),
                  }}
                  aria-hidden
                />
                {title}
              </h2>
            ) : null}
            {query.isPending ? (
              <Skeleton className="h-9 w-24" />
            ) : (
              <p
                className="text-3xl font-semibold leading-none tabular-nums"
                data-testid="pmc-dialog-current"
              >
                {value == null
                  ? "—"
                  : format.number(value, { maximumFractionDigits: 2 })}
              </p>
            )}
          </div>
          {ranges}
        </header>
      ) : null}
      {query.isPending ? <PmcDialogChartSkeleton /> : null}
      {query.isError && !result ? (
        <div
          role="status"
          className="flex min-h-52 flex-col items-center justify-center gap-3 text-sm text-muted-foreground"
        >
          <p>{t("failed")}</p>
          <Button
            variant="outline"
            size="sm"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            {t("retry")}
          </Button>
        </div>
      ) : null}
      {result ? (
        result.history.length && hasPlottablePmcMetric(result, metricKey) ? (
          <Chart
            result={result}
            metric={metricKey}
            compact
            showLoad={false}
            refreshError={query.isError}
            tools={showHeader ? undefined : ranges}
          />
        ) : (
          <p
            role="status"
            className="py-16 text-center text-sm text-muted-foreground"
          >
            {t("empty")}
          </p>
        )
      ) : null}
      {description || links?.length ? (
        <div className="flex flex-col gap-3 pt-4 text-caption leading-relaxed text-muted-foreground">
          {description ? (
            <p className="whitespace-pre-line">{description}</p>
          ) : null}
          {links?.map((link) => (
            <a
              key={link.href}
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 self-start text-foreground underline decoration-muted-foreground/40 underline-offset-4 hover:decoration-foreground"
            >
              {link.label}
              <HugeIcon icon={ArrowUpRight01Icon} className="h-3 w-3" aria-hidden />
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}
