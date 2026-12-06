import React from "react";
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
import type { MetricKey } from "./metric-history-chart-types";
import { VdotForecastSummary } from "@/components/vdot-forecast-summary";
import { isPmcMetric } from "@/components/charts/pmc/pmc-visuals";
import { PmcMetricHistoryPanel } from "./PmcMetricHistoryPanel";

export interface MetricHistoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  metricKey: MetricKey;
  title: string;
  currentValue: string;
  unit: string;
  description?: string;
  links?: Array<{ label: string; href: string }>;
  /** 首页移动端使用统一的 MobileSheet；桌面端仍保留 Dialog。 */
  mobileSheet?: boolean;
}

export interface MetricHistoryPanelProps {
  metricKey: MetricHistoryDialogProps["metricKey"];
  title: string;
  currentValue: string;
  unit: string;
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
  description,
  links,
  enabled = true,
  showHeader = true,
  showMetricTitle = true,
  containerClassName,
}: MetricHistoryPanelProps) {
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
  return (
    <div className={`flex flex-col ${containerClassName ?? ""}`}>
      {showHeader && (
        <div className="flex flex-row gap-4">
          <div className="text-base font-semibold text-foreground">{title}</div>
          {metricKey !== "vo2Max" ? (
            <div className="text-base font-bold text-primary">
              {currentValue}
              <span className="text-mobile-caption pc:text-xs font-normal text-muted-foreground ml-1">
                {unit}
              </span>
            </div>
          ) : null}
        </div>
      )}

      <div className="flex-1 flex flex-col min-h-0 gap-6 py-4">
        {metricKey === "vo2Max" ? (
          <VdotForecastSummary currentValue={currentValue} enabled={enabled} />
        ) : null}
        <div className="w-full shrink-0">
          {metricKey !== "paceZones" ? (
            <MetricHistoryChartByKey metricKey={metricKey} enabled={enabled} />
          ) : null}
        </div>

        <div className="flex-1 overflow-y-auto pr-2 min-h-0">
          <div className="space-y-4 text-sm text-muted-foreground bg-neutral-100 dark:bg-muted/45 p-4 rounded-md">
            <h4 className="font-semibold text-foreground">{title}</h4>
            {description ? (
              <p className="whitespace-pre-line text-mobile-caption pc:text-xs leading-relaxed">
                {description}
              </p>
            ) : null}

            {links && links.length > 0 ? (
              <div className="space-y-2 mt-4 pt-4 border-t border-border/50">
                {links.map((link) => (
                  <a
                    key={`${metricKey}-${link.href}-${link.label}`}
                    href={link.href}
                    target="_blank"
                    rel="noreferrer"
                    className="block text-mobile-caption pc:text-xs text-foreground underline underline-offset-4 decoration-border hover:decoration-foreground"
                  >
                    <span className="inline-flex items-center gap-1">
                      {link.label}
                      <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                    </span>
                  </a>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>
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
        <div className="flex min-h-0 flex-1 flex-col">
          {metricKey !== "vo2Max" && !isPmcMetric(metricKey) ? (
            <div className="flex shrink-0 items-baseline gap-1.5 px-1 pt-1">
              <span className="text-2xl font-bold tabular-nums text-foreground">
                {currentValue}
              </span>
              {unit ? (
                <span className="text-mobile-caption text-muted-foreground">
                  {unit}
                </span>
              ) : null}
            </div>
          ) : null}
          <MetricHistoryPanel
            enabled={open}
            metricKey={metricKey}
            title={title}
            currentValue={currentValue}
            unit={unit}
            description={description}
            links={links}
            showHeader={isPmcMetric(metricKey)}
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
        desktopClassName={
          isPmcMetric(metricKey)
            ? "sm:max-w-4xl max-h-[85dvh] overflow-y-auto flex flex-col p-0"
            : "sm:max-w-[70vw] lg:max-w-[50vw] max-h-[85vh] flex flex-col p-0"
        }
        mobileClassName={
          isPmcMetric(metricKey)
            ? "max-h-[90dvh] overflow-y-auto"
            : "max-h-[85vh] overflow-hidden"
        }
      >
        <AdaptiveDialogHeader className="hidden flex-row items-baseline pc:flex">
          <AdaptiveDialogTitle id={titleId}>{title}</AdaptiveDialogTitle>
          {metricKey !== "vo2Max" && !isPmcMetric(metricKey) ? (
            <span className="text-base font-bold tabular-nums text-primary">
              {currentValue}<span className="ms-1 text-xs font-normal text-muted-foreground">{unit}</span>
            </span>
          ) : null}
        </AdaptiveDialogHeader>
        {isPmcMetric(metricKey) ? (
          <AdaptiveDialogTitle className="sr-only pc:hidden">{title}</AdaptiveDialogTitle>
        ) : null}
        <div className={isPmcMetric(metricKey) ? "min-h-0 overflow-y-auto p-5 md:p-6 pc:p-4" : "min-h-0 overflow-y-auto p-4"}>
          <MetricHistoryPanel
            enabled={open}
            metricKey={metricKey}
            title={title}
            currentValue={currentValue}
            unit={unit}
            description={description}
            links={links}
            showHeader={isPmcMetric(metricKey) || !isPc}
            showMetricTitle={!isPc}
            containerClassName="min-h-0"
          />
        </div>
      </AdaptiveDialogContent>
    </AdaptiveDialog>
  );
}
