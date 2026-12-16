"use client";

import { sectionHeaderClassName } from "@/components/ui/section-header";


import dayjs from "dayjs";
import { GridViewIcon, LeftToRightListBulletIcon, UnfoldMoreIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import dynamic from "next/dynamic";
import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";

import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import {
  aggregateMobileMeMetric,
  buildMobileMeTrend,
  MOBILE_ME_METRICS,
  mobileMeMetricPrecision,
} from "../models/mobile-me-model";
import {
  MOBILE_ME_METRIC_COLORS,
  MOBILE_ME_RANGES,
  MOBILE_ME_SPORTS,
  type MobileMeSport,
} from "../models/mobile-me-dashboard-model";
import {
  MobileMeActivityProvider,
  useMobileMeActivityController,
} from "../hooks/use-mobile-me-activity-controller";
import {
  ActivityList,
  ActivityMasonry,
  MobileMeLoadMore,
  useMobileMeActivityFormatting,
} from "./MobileMeActivityFeed";
import { MobileHorizontalSegmentedControl } from "./MobileHorizontalSegmentedControl";
import { MobilePage } from "./MobilePage";
import { MobilePullToRefresh } from "./MobilePullToRefresh";

export { MobileMeActivityProvider };

const MobileMeTrendChart = dynamic(
  () =>
    import("./MobileMeTrendChart").then((module) => module.MobileMeTrendChart),
  {
    loading: () => (
      <div className="mx-3 my-3 h-36 animate-pulse rounded-xl bg-muted" />
    ),
  },
);

export function MobileMeDashboard() {
  const t = useTranslations("MobileApp.meDashboard");
  const locale = useLocale();
  const {
    endDate,
    feedItems,
    feedLoading,
    layout,
    metric,
    overviewError,
    overviewItems,
    overviewLoading,
    refresh,
    requestDelete,
    setLayout,
    setMetric,
    setSport,
    setWeeks,
    sport,
    startDate,
    weeks,
  } = useMobileMeActivityController();
  const labelFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        month: "numeric",
        day: "numeric",
      }),
    [locale],
  );
  const chartData = useMemo(
    () =>
      buildMobileMeTrend(overviewItems, weeks, metric, startDate).map(
        ({ date, value }) => ({
          key: dayjs(date).format("YYYY-MM-DD"),
          label: labelFormatter.format(date),
          value,
        }),
      ),
    [labelFormatter, metric, overviewItems, startDate, weeks],
  );
  const metricTotal = aggregateMobileMeMetric(overviewItems, metric);
  const precision = mobileMeMetricPrecision(metric);
  const { date, number, sportLabel } = useMobileMeActivityFormatting();
  const metricText =
    metricTotal == null
      ? "--"
      : Math.abs(metricTotal) >= 100
        ? String(Math.round(metricTotal))
        : precision > 0
          ? metricTotal.toFixed(precision)
          : String(Math.round(metricTotal));

  return (
    <MobilePullToRefresh
      className="-mx-3 -my-3 min-h-[calc(100%+1.5rem)] pc:hidden"
      onRefresh={refresh}
    >
      <MobilePage className="space-y-3 px-0 pb-6 tablet:max-w-3xl tablet:px-4 tablet:pt-3">
        <div className="flex items-center gap-3 py-3">
          <DropdownMenu>
            <DropdownMenuTrigger
              unstyled
              type="button"
              aria-label={`${t("sportFilter")} · ${t(`sports.${sport}`)}`}
              className="flex min-w-0 items-center gap-1 rounded-control text-metric font-semibold text-visual-system-blue outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background dark:text-visual-system-cyan"
            >
              {t(`sports.${sport}`)}
              <HugeIcon icon={UnfoldMoreIcon} className="size-4 shrink-0" aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-40">
              <DropdownMenuRadioGroup
                aria-label={t("sportFilter")}
                value={sport}
                onValueChange={(value) => setSport(value as MobileMeSport)}
              >
                {MOBILE_ME_SPORTS.map((key) => (
                  <DropdownMenuRadioItem key={key} value={key}>
                    {t(`sports.${key}`)}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="ml-auto grid h-[52px] min-w-[192px] grid-cols-3 rounded-control bg-muted p-1">
            {MOBILE_ME_RANGES.map((range) => (
              <button
                key={range}
                type="button"
                data-tap-feedback="false"
                aria-pressed={weeks === range}
                onClick={() => setWeeks(range)}
                className={cn(
                  "h-11 rounded-xs px-2 text-mobile-control font-medium transition-colors motion-reduce:transition-none active:bg-primary active:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  weeks === range
                    ? "bg-card text-card-foreground shadow-sm dark:bg-background dark:text-foreground"
                    : "text-muted-foreground",
                )}
              >
                {t("weeks", { count: range })}
              </button>
            ))}
          </div>
        </div>

        <MobileHorizontalSegmentedControl
          ariaLabel={t("chartAria")}

          value={metric}
          options={MOBILE_ME_METRICS.map((key) => ({
            value: key,
            label: t(`metrics.${key}`),
          }))}
          onValueChange={setMetric}
        />

        <section className="overflow-hidden rounded-surface bg-card p-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="text-mobile-headline font-normal">
                {t(`metrics.${metric}`)}
              </h2>
              <p className="mt-1 text-mobile-caption text-muted-foreground">
                {labelFormatter.format(new Date(`${startDate}T00:00:00`))} -{" "}
                {labelFormatter.format(new Date(`${endDate}T00:00:00`))}
              </p>
            </div>
            <div className="flex items-baseline gap-1 text-right">
              <span className="text-display font-semibold tabular-nums">
                {metricText}
              </span>
              {t(`units.${metric}`) ? (
                <span className="text-mobile-unit font-medium text-muted-foreground">
                  {t(`units.${metric}`)}
                </span>
              ) : null}
            </div>
          </div>
          {overviewLoading ? (
            <div className="mx-3 my-3 h-36 animate-pulse rounded-xl bg-muted" />
          ) : overviewError ? (
            <div className="grid h-36 place-items-center px-4 text-center text-mobile-control text-destructive">
              {t("failed")}
            </div>
          ) : (
            <MobileMeTrendChart
              data={chartData}
              valueLabel={t(`metrics.${metric}`)}
              ariaLabel={t("chartAria")}
              locale={locale}
              maximumFractionDigits={precision}
              color={MOBILE_ME_METRIC_COLORS[metric]}
            />
          )}
        </section>

        <section className=" pt-1">
          <div className={`${sectionHeaderClassName}`}>
            <h2 className="text-xl font-semibold">{t("recent")}</h2>
            <div className="grid h-[52px] grid-cols-2 rounded-control bg-muted p-1">
              <button
                type="button"
                data-tap-feedback="false"
                aria-pressed={layout === "masonry"}
                onClick={() => setLayout("masonry")}
                aria-label={t("masonry")}
                className={cn(
                  "grid size-11 place-items-center rounded-xs transition-colors motion-reduce:transition-none active:bg-primary active:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  layout === "masonry"
                    ? "bg-card text-card-foreground shadow-sm dark:bg-background dark:text-foreground"
                    : "text-muted-foreground",
                )}
              >
                <HugeIcon icon={GridViewIcon} className="size-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                data-tap-feedback="false"
                aria-pressed={layout === "list"}
                onClick={() => setLayout("list")}
                aria-label={t("list")}
                className={cn(
                  "grid size-11 place-items-center rounded-xs transition-colors motion-reduce:transition-none active:bg-primary active:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  layout === "list"
                    ? "bg-card text-card-foreground shadow-sm dark:bg-background dark:text-foreground"
                    : "text-muted-foreground",
                )}
              >
                <HugeIcon icon={LeftToRightListBulletIcon} className="size-4" aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="flex flex-col space-y-3">
            {feedLoading ? (
              <div className="grid grid-cols-2 gap-3">
                {[0, 1, 2, 3].map((item) => (
                  <div
                    key={item}
                    className={cn(
                      "animate-pulse rounded-surface bg-muted",
                      item % 2 ? "h-40" : "h-48",
                    )}
                  />
                ))}
              </div>
            ) : feedItems.length ? (
              layout === "masonry" ? (
                <ActivityMasonry
                  items={feedItems}
                  date={date}
                  onDeleteRequest={requestDelete}
                  sportLabel={sportLabel}
                />
              ) : (
                <ActivityList
                  items={feedItems}
                  date={date}
                  number={number}
                  loadLabel={t("metrics.load")}
                  onDeleteRequest={requestDelete}
                  sportLabel={sportLabel}
                />
              )
            ) : (
              <p className="px-4 py-8 text-mobile-control text-muted-foreground">
                {t("empty")}
              </p>
            )}
            <MobileMeLoadMore />
                    </div>
        </section>
      </MobilePage>
    </MobilePullToRefresh>
  );
}
