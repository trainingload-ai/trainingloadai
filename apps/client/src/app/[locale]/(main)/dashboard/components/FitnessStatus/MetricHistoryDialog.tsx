import React from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  AdaptiveDialog,
  AdaptiveDialogContent,
  AdaptiveDialogHeader,
  AdaptiveDialogTitle,
} from "@/components/ui/adaptive-dialog";
import { MobileSheet } from "@/components/mobile-app/components/MobileSheet";
import { useIsMobile, usePcViewport } from "@/hooks/use-mobile";
import { ArrowUpRight } from "lucide-react";
import { MetricHistoryChartByKey } from "./MetricHistoryChart";
import { MetricHistoryRangeTabs } from "./MetricHistoryRangeTabs";
import { formatMetricRangeLabel } from "./metric-history-chart-view-model";
import { isSlowMovingTrendMetricKey } from "./metric-history-chart-model";
import type { MetricKey, RangeDays } from "./metric-history-chart-types";
import { VdotForecastSummary } from "@/components/vdot-forecast-summary";
import { isPmcMetric } from "@/components/charts/pmc/pmc-visuals";
import { PmcMetricHistoryPanel } from "./PmcMetricHistoryPanel";
import { cn } from "@/lib/utils";

const DEFAULT_SHORT_RANGES: readonly RangeDays[] = ["7", "14", "30", "60"];
const DEFAULT_TREND_RANGES: readonly RangeDays[] = ["30", "90", "180", "365"];
type EnduranceSport = "RUN" | "CYCLING" | "SWIM";
const WEEKLY_SPEED_SPORTS: ReadonlyArray<{
  id: EnduranceSport;
  zh: string;
  en: string;
}> = [
  { id: "RUN", zh: "跑步", en: "Run" },
  { id: "CYCLING", zh: "骑行", en: "Cycling" },
  { id: "SWIM", zh: "游泳", en: "Swim" },
];

export interface MetricHistoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  metricKey: MetricKey;
  title: string;
  currentValue: string;
  unit: string;
  valueAccessory?: string | null;
  fallbackCurrentValue?: number | null;
  sportTypeOverride?: "all" | "RUN" | "CYCLING" | "SWIM";
  fallbackSportType?: EnduranceSport;
  defaultRangeDays?: RangeDays;
  allowedRangeDays?: readonly RangeDays[];
  description?: string;
  links?: Array<{ label: string; href: string }>;
  /** Use MobileSheet on mobile home view; keep AdaptiveDialog on desktop. */
  mobileSheet?: boolean;
}

export interface MetricHistoryPanelProps {
  metricKey: MetricHistoryDialogProps["metricKey"];
  title: string;
  currentValue: string;
  unit: string;
  valueAccessory?: string | null;
  fallbackCurrentValue?: number | null;
  sportTypeOverride?: "all" | "RUN" | "CYCLING" | "SWIM";
  fallbackSportType?: EnduranceSport;
  defaultRangeDays?: RangeDays;
  allowedRangeDays?: readonly RangeDays[];
  description?: string;
  links?: MetricHistoryDialogProps["links"];
  enabled?: boolean;
  showHeader?: boolean;
  showMetricTitle?: boolean;
  containerClassName?: string;
}

export function MetricHistoryPanel({
  metricKey,
  title,
  currentValue,
  unit,
  valueAccessory,
  fallbackCurrentValue,
  sportTypeOverride,
  fallbackSportType = "RUN",
  defaultRangeDays,
  allowedRangeDays,
  description,
  links,
  enabled = true,
  showHeader = true,
  showMetricTitle = true,
  containerClassName,
}: MetricHistoryPanelProps) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const metricText = useTranslations("dashboard.fitnessStatus");
  const isSlowTrend = isSlowMovingTrendMetricKey(metricKey);
  const resolvedAllowedRanges =
    allowedRangeDays ??
    (isSlowTrend ? DEFAULT_TREND_RANGES : DEFAULT_SHORT_RANGES);
  const resolvedDefaultRange =
    defaultRangeDays ?? (isSlowTrend ? "90" : "7");
  const [rangeDays, setRangeDays] =
    React.useState<RangeDays>(resolvedDefaultRange);
  const needsLegacySpeedSport =
    metricKey === "weekSpeed" &&
    (!sportTypeOverride || sportTypeOverride === "all");
  const [legacySpeedSport, setLegacySpeedSport] =
    React.useState<EnduranceSport>(fallbackSportType);

  React.useEffect(() => {
    setRangeDays(resolvedDefaultRange);
  }, [metricKey, resolvedDefaultRange]);

  React.useEffect(() => {
    setLegacySpeedSport(fallbackSportType);
  }, [fallbackSportType]);

  const effectiveSportTypeOverride = needsLegacySpeedSport
    ? legacySpeedSport
    : sportTypeOverride;

  if (isPmcMetric(metricKey))
    return (
      <PmcMetricHistoryPanel
        metricKey={metricKey}
        title={title}
        currentValue={currentValue}
        unit={unit}
        description={description}
        links={links}
        enabled={enabled}
        showHeader={showHeader}
        showMetricTitle={showMetricTitle}
        containerClassName={containerClassName}
      />
    );

  const isWeeklyMetric =
    metricKey.startsWith("week") && metricKey !== "weekPressure";
  const showRangeTabs = metricKey !== "paceZones" && !isWeeklyMetric;

  return (
    <div
      className={`flex min-h-0 flex-col gap-5 ${containerClassName ?? ""}`}
      data-testid={`metric-history-panel-${metricKey}`}
    >
      {showHeader ? (
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-2">
            {showMetricTitle ? (
              <h2 className="text-sm font-medium text-muted-foreground">
                {title}
              </h2>
            ) : null}
            {metricKey !== "vo2Max" ? (
              <div className="flex flex-wrap items-baseline gap-2">
                <p
                  className="text-3xl font-semibold leading-none tabular-nums text-foreground"
                  data-testid="metric-dialog-current"
                >
                  {currentValue || "—"}
                </p>
                {unit && currentValue !== "-" && currentValue !== "—" ? (
                  <span className="text-sm font-normal text-muted-foreground">
                    {unit}
                  </span>
                ) : null}
                {valueAccessory ? (
                  <span className="text-xs font-medium tabular-nums text-muted-foreground">
                    {valueAccessory}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
          {needsLegacySpeedSport ? (
            <div
              className="inline-flex shrink-0 items-center rounded-control bg-muted p-1 text-caption"
              role="group"
              aria-label={zh ? "选择运动" : "Select sport"}
            >
              {WEEKLY_SPEED_SPORTS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setLegacySpeedSport(option.id)}
                  className={cn(
                    "rounded-control px-2 py-1 transition-all",
                    legacySpeedSport === option.id
                      ? "bg-background font-medium text-foreground shadow-xs dark:bg-foreground/15"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {zh ? option.zh : option.en}
                </button>
              ))}
            </div>
          ) : null}
          {showRangeTabs ? (
            <MetricHistoryRangeTabs
              allowedRangeDays={resolvedAllowedRanges}
              disabled={false}
              rangeDays={rangeDays}
              onValueChange={setRangeDays}
              rangeLabel={(days) =>
                formatMetricRangeLabel({
                  days,
                  isWeeklyMetric: false,
                  locale,
                  t: metricText,
                })
              }
            />
          ) : null}
        </header>
      ) : null}

      {metricKey === "vo2Max" ? (
        <VdotForecastSummary currentValue={currentValue} enabled={enabled} />
      ) : null}

      {metricKey !== "paceZones" ? (
        <div className="w-full shrink-0">
          <MetricHistoryChartByKey
            metricKey={metricKey}
            enabled={enabled}
            appearance="canvas"
            height="h-[220px] md:h-[290px]"
            rangeDays={rangeDays}
            onRangeDaysChange={setRangeDays}
            allowedRangeDays={resolvedAllowedRanges}
            hideRangeTabs
            sportTypeOverride={effectiveSportTypeOverride}
            fallbackCurrentValue={fallbackCurrentValue}
            unit={unit}
          />
        </div>
      ) : null}

      {description || links?.length ? (
        <div className="flex flex-col gap-3 pt-2 text-caption leading-relaxed text-muted-foreground">
          {description ? (
            <p className="whitespace-pre-line">{description}</p>
          ) : null}
          {links?.map((link) => (
            <a
              key={`${metricKey}-${link.href}-${link.label}`}
              href={link.href}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 self-start text-foreground underline decoration-muted-foreground/40 underline-offset-4 hover:decoration-foreground"
            >
              {link.label}
              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function MetricHistoryDialog({
  open,
  onOpenChange,
  metricKey,
  title,
  currentValue,
  unit,
  valueAccessory,
  fallbackCurrentValue,
  sportTypeOverride,
  fallbackSportType,
  defaultRangeDays,
  allowedRangeDays,
  description,
  links,
  mobileSheet = false,
}: MetricHistoryDialogProps) {
  const isMobile = useIsMobile();
  const isPc = usePcViewport();
  const titleId = React.useId();

  if (mobileSheet && isMobile) {
    return (
      <MobileSheet
        open={open}
        onOpenChange={onOpenChange}
        title={title}
        className="h-[85dvh]"
        contentClassName="pt-2"
      >
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          <MetricHistoryPanel
            enabled={open}
            metricKey={metricKey}
            title={title}
            currentValue={currentValue}
            unit={unit}
            valueAccessory={valueAccessory}
            fallbackCurrentValue={fallbackCurrentValue}
            sportTypeOverride={sportTypeOverride}
            fallbackSportType={fallbackSportType}
            defaultRangeDays={defaultRangeDays}
            allowedRangeDays={allowedRangeDays}
            description={description}
            links={links}
            showHeader
            showMetricTitle={false}
            containerClassName="min-h-0 flex-1"
          />
        </div>
      </MobileSheet>
    );
  }

  return (
    <AdaptiveDialog open={open} onOpenChange={onOpenChange}>
      <AdaptiveDialogContent
        desktopLayout="workspace"
        desktopProps={{ "aria-labelledby": titleId }}
        desktopClassName="sm:max-w-4xl max-h-[85dvh] overflow-y-auto flex flex-col p-0"
        mobileClassName="max-h-[90dvh] overflow-y-auto"
      >
        <AdaptiveDialogHeader className="hidden pc:flex">
          <AdaptiveDialogTitle id={titleId}>{title}</AdaptiveDialogTitle>
        </AdaptiveDialogHeader>
        <AdaptiveDialogTitle className="sr-only pc:hidden">
          {title}
        </AdaptiveDialogTitle>
        <div className="min-h-0 overflow-y-auto p-5 md:p-6 pc:p-5">
          <MetricHistoryPanel
            enabled={open}
            metricKey={metricKey}
            title={title}
            currentValue={currentValue}
            unit={unit}
            valueAccessory={valueAccessory}
            fallbackCurrentValue={fallbackCurrentValue}
            sportTypeOverride={sportTypeOverride}
            fallbackSportType={fallbackSportType}
            defaultRangeDays={defaultRangeDays}
            allowedRangeDays={allowedRangeDays}
            description={description}
            links={links}
            showHeader
            showMetricTitle={!isPc}
            containerClassName="min-h-0"
          />
        </div>
      </AdaptiveDialogContent>
    </AdaptiveDialog>
  );
}
