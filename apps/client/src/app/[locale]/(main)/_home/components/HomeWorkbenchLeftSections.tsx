"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useLocale, useTranslations } from "next-intl";
import {
  normalizeHomeSectionSpan,
  normalizeHomeWidgetSpan,
  type HomeSectionSpan,
  type HomeWidgetItem,
  type HomeWidgetSpan,
  type HomeWorkbenchSection,
} from "@shared/home-workbench";
import { useHealthOverview } from "@/api/health-data";
import {
  HealthMetricCard,
  HealthMetricCardEmpty,
  HealthMetricCardLoading,
  useHealthOverviewCopy,
} from "@/components/health/HealthOverviewSection";
import {
  buildHealthOverviewCards,
  type HealthCardKey,
} from "@/components/health/health-overview-model";
import { cn } from "@/lib/utils";
import { StrengthSummaryWidget } from "./StrengthSummaryWidget";
import { SportZonesWidget } from "./SportZonesWidget";
import { RightColumnStatWidget } from "./RightColumnStatWidget";
import { ThresholdMetricWidget } from "./ThresholdMetricWidget";
import type { HomeMetricDeepLink } from "../home-metric-deeplink";
import {
  resolveHomeSectionDisplayTitle,
  resolveHomeWidgetTitle,
} from "./home-workbench-titles";
import type {
  HomeWorkbenchColumn,
  useHomeWorkbenchConfig,
} from "@/hooks/useHomeWorkbenchConfig";

import {
  ChartCardSkeleton,
  MetricMiniCardSkeleton,
} from "@/components/charts/ChartSkeleton";
import type { MetricKey } from "@/app/[locale]/(main)/dashboard/components/FitnessStatus/metric-history-chart-types";

const HomeWorkbenchEditableSections = dynamic(
  () =>
    import("./HomeWorkbenchEditableSections").then(
      (module) => module.HomeWorkbenchEditableSections,
    ),
  { ssr: false },
);

const SummaryMetricChart = dynamic(
  () =>
    import(
      "@/app/[locale]/(main)/dashboard/components/Overview/OverviewMetricCharts"
    ).then((m) => m.SummaryMetricChart),
  {
    ssr: false,
    loading: () => <ChartCardSkeleton variant="bar" />,
  },
);

const DeepAnalyticsWidget = dynamic(
  () =>
    import("./DeepAnalyticsWidget").then((m) => m.DeepAnalyticsWidget),
  {
    ssr: false,
    loading: () => <ChartCardSkeleton variant="area" />,
  },
);

const MetricHistoryChartByKey = dynamic(
  () =>
    import(
      "@/app/[locale]/(main)/dashboard/components/FitnessStatus/MetricHistoryChart"
    ).then((m) => m.MetricHistoryChartByKey),
  {
    ssr: false,
    loading: () => <ChartCardSkeleton variant="area" />,
  },
);

const FitnessStateMiniCards = dynamic(
  () => import("../FitnessStateMiniCards"),
  {
    ssr: false,
    loading: () => <MetricMiniCardSkeleton />,
  },
);

const FITNESS_TO_HISTORY_KEY: Partial<Record<string, MetricKey>> = {
  vo2Max: "vo2Max",
  atl: "atl",
  ctl: "ctl",
  tsb: "tsb",
  acRatio: "acRatio",
  monotony: "monotony",
  intensity: "intensity",
  weekPressure: "weekPressure",
  weekCount: "weekCount",
  weekDuration: "weekDuration",
  weekDistance: "weekDistance",
  weekSpeed: "weekSpeed",
  weekPower: "weekPower",
  weekHeartRate: "weekHeartRate",
  weekClimb: "weekClimb",
  weekCalories: "weekCalories",
};

const THRESHOLD_TO_HISTORY_KEY: Partial<Record<string, MetricKey>> = {
  ftp: "ftp",
  cp: "cp",
  wPrime: "wPrime",
  pmax: "pMax",
  tp: "tp",
  cs: "cs",
  dPrime: "dPrime",
  aerobicThresholdPace: "aetPace",
  lthr: "lthr",
  maxHeartRate: "maxHr",
  weight: "weight",
};

const BELOW_FOLD_CONTENT_VISIBILITY_STYLE = {
  contentVisibility: "auto",
  containIntrinsicSize: "auto none auto 420px",
} as React.CSSProperties;

export function resolveLeftWidgetRenderSpan({
  span,
  sectionSpan,
  widgetCount,
  isEditing,
}: {
  span: unknown;
  sectionSpan: HomeSectionSpan;
  widgetCount: number;
  isEditing: boolean;
}): HomeWidgetSpan {
  if (!isEditing && sectionSpan === 2 && widgetCount === 1) {
    return 2;
  }
  return normalizeHomeWidgetSpan(span);
}

export function widgetSpanClass(
  span: HomeWidgetSpan,
  sectionSpan: HomeSectionSpan,
): string {
  if (sectionSpan === 1) return "col-span-1";
  return span === 2
    ? "col-span-1 @min-[580px]/home-col:col-span-2"
    : "col-span-1 @min-[580px]/home-col:col-span-1";
}

export function sectionSpanClass(span: HomeSectionSpan): string {
  return span === 1
    ? "col-span-1 @min-[580px]/home-col:col-span-1"
    : "col-span-1 @min-[580px]/home-col:col-span-2";
}

export function HomeEditModeContentGuard({
  isEditing,
  draggable = false,
  children,
  className,
}: {
  isEditing: boolean;
  draggable?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("relative h-full min-w-0", className)}>
      <div
        data-home-edit-inert={isEditing ? "true" : undefined}
        inert={isEditing || undefined}
        onClickCapture={
          isEditing
            ? (e) => {
                e.preventDefault();
                e.stopPropagation();
              }
            : undefined
        }
        className={cn(
          "h-full min-w-0",
          isEditing && "pointer-events-none select-none opacity-85",
        )}
      >
        {children}
      </div>
      {isEditing ? (
        <div
          aria-hidden="true"
          data-home-edit-shield="true"
          className={cn(
            "absolute inset-0 z-10 rounded-card",
            draggable
              ? "cursor-grab active:cursor-grabbing"
              : "cursor-default",
          )}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
        />
      ) : null}
    </div>
  );
}

function StaticWorkbenchSection({
  section,
  displayTitle,
  column,
  singleColumn,
  deferWidgets,
  applyContentVisibility,
  onBecomeVisible,
  renderWidget,
}: {
  section: HomeWorkbenchSection;
  displayTitle: string;
  column: HomeWorkbenchColumn;
  singleColumn: boolean;
  deferWidgets: boolean;
  applyContentVisibility: boolean;
  onBecomeVisible?: () => void;
  renderWidget: (
    widget: HomeWidgetItem,
    resolvedSpan?: HomeWidgetSpan,
  ) => React.ReactNode;
}) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [visible, setVisible] = useState(!deferWidgets);

  useEffect(() => {
    if (!deferWidgets || visible) return;
    const node = sectionRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      onBecomeVisible?.();
      return;
    }
    const scrollRoot =
      typeof document !== "undefined"
        ? document.getElementById("main-content")
        : null;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        setVisible(true);
        onBecomeVisible?.();
        observer.disconnect();
      },
      { root: scrollRoot, rootMargin: "200px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [deferWidgets, onBecomeVisible, visible]);

  if (!section.lockedPreset && section.widgets.length === 0) {
    return null;
  }

  const sectionSpan: HomeSectionSpan = section.lockedPreset
    ? 2
    : normalizeHomeSectionSpan(section.span);

  return (
    <section
      ref={sectionRef}
      style={
        applyContentVisibility ? BELOW_FOLD_CONTENT_VISIBILITY_STYLE : undefined
      }
      data-below-fold-section={applyContentVisibility ? "true" : undefined}
      className={cn(
        "group/section relative flex min-w-0 flex-col gap-3 overflow-visible",
        column === "left" && !singleColumn && sectionSpanClass(sectionSpan),
      )}
    >
      {!section.lockedPreset && displayTitle ? (
        <div className="flex items-center justify-between px-1">
          <h2 className="text-sm font-semibold text-foreground">
            {displayTitle}
          </h2>
        </div>
      ) : null}

      {section.widgets.length > 0 ? (
        <div
          className={cn(
            column === "left" && !singleColumn
              ? sectionSpan === 1
                ? "grid grid-cols-1 items-stretch gap-3"
                : "grid grid-cols-1 items-stretch gap-3 @min-[580px]/home-col:grid-cols-2"
              : "flex flex-col gap-3",
          )}
        >
          {section.widgets.map((widget) => {
            const normalizedSpan = resolveLeftWidgetRenderSpan({
              span: widget.span,
              sectionSpan,
              widgetCount: section.widgets.length,
              isEditing: false,
            });
            return (
              <div
                key={widget.id}
                className={cn(
                  "group/widget relative h-full min-w-0 overflow-visible",
                  column === "left" &&
                    !singleColumn &&
                    widgetSpanClass(normalizedSpan, sectionSpan),
                )}
              >
                {visible ? (
                  renderWidget(
                    widget,
                    column === "right" ? 1 : normalizedSpan,
                  )
                ) : column === "right" ? (
                  <MetricMiniCardSkeleton />
                ) : (
                  <ChartCardSkeleton
                    variant="area"
                    heightClassName="h-[220px]"
                  />
                )}
              </div>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}

export function HomeWorkbenchSections({
  column,
  sections,
  workbench,
  renderWeeklyLoad,
  singleColumn = false,
  disableInlineEditing = false,
  metricDeepLink = null,
  deepLinkTargetWidgetId = null,
  onDismissMetricDeepLink,
}: {
  column: HomeWorkbenchColumn;
  sections: HomeWorkbenchSection[];
  workbench: ReturnType<typeof useHomeWorkbenchConfig>;
  renderWeeklyLoad?: () => React.ReactNode;
  renderTodayTraining?: () => React.ReactNode;
  renderSummaryShortcuts?: () => React.ReactNode;
  renderCurrentState?: () => React.ReactNode;
  renderRecentActivities?: () => React.ReactNode;
  renderUploadTraining?: () => React.ReactNode;
  singleColumn?: boolean;
  disableInlineEditing?: boolean;
  metricDeepLink?: HomeMetricDeepLink | null;
  deepLinkTargetWidgetId?: string | null;
  onDismissMetricDeepLink?: () => void;
}) {
  const effectiveEditing = workbench.isEditing && !disableInlineEditing;
  const focusedDeepLinkRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!metricDeepLink || !deepLinkTargetWidgetId) return;
    focusedDeepLinkRef.current?.scrollIntoView?.({
      behavior: "smooth",
      block: "center",
    });
  }, [deepLinkTargetWidgetId, metricDeepLink]);
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const tSections = useTranslations("V2HomePage.workbenchSections");
  const tWidgets = useTranslations("V2HomePage.workbenchWidgets");
  const tError = useTranslations("ErrorBoundary");
  const resolveDisplayTitle = (section: HomeWorkbenchSection) =>
    resolveHomeSectionDisplayTitle(section, tSections);

  const healthCopy = useHealthOverviewCopy();
  const hasAnyHealthWidget = useMemo(
    () =>
      sections.some((s) => s.widgets.some((w) => w.type === "health_metric")),
    [sections],
  );
  const hasAboveFoldHealthWidget = useMemo(
    () =>
      Boolean(
        sections[0]?.widgets.some((w) => w.type === "health_metric"),
      ),
    [sections],
  );
  const [healthSectionVisible, setHealthSectionVisible] = useState(false);
  const markHealthSectionVisible = useCallback(() => {
    setHealthSectionVisible(true);
  }, []);
  const shouldFetchHealth =
    hasAnyHealthWidget &&
    (effectiveEditing || hasAboveFoldHealthWidget || healthSectionVisible);
  const healthQuery = useHealthOverview(35, undefined, shouldFetchHealth);
  const healthCardsByKey = useMemo(() => {
    const cards = buildHealthOverviewCards(healthQuery.data?.days ?? []);
    return new Map(cards.map((card) => [card.key, card]));
  }, [healthQuery.data?.days]);

  const fallbackSportType: "RUN" | "CYCLING" | "SWIM" =
    workbench.config.presetId === "cycling"
      ? "CYCLING"
      : workbench.config.presetId === "swimming"
        ? "SWIM"
        : "RUN";

  const titleForWidget = (widget: HomeWidgetItem) =>
    resolveHomeWidgetTitle(widget, tWidgets, zh);

  const renderWidget = (
    widget: HomeWidgetItem,
    resolvedSpan?: HomeWidgetSpan,
  ) => {
    const widgetTitle = titleForWidget(widget);
    const effectiveWidgetSpan: HomeWidgetSpan =
      column === "right"
        ? 1
        : (resolvedSpan ?? normalizeHomeWidgetSpan(widget.span));
    switch (widget.type) {
      case "preset_weekly_load":
        return renderWeeklyLoad?.() ?? null;
      case "fitness_stat":
        if (!widget.metricKey) return null;
        if (widget.metricKey === "paceZones") {
          return (
            <SportZonesWidget
              metricKey="paceZonesRun"
              sportType={widget.sportType}
            />
          );
        }
        if (column === "left") {
          const historyKey = FITNESS_TO_HISTORY_KEY[widget.metricKey];
          if (historyKey) {
            const effectiveSport =
              widget.metricKey === "weekSpeed" &&
              (!widget.sportType || widget.sportType === "all")
                ? fallbackSportType
                : widget.sportType;
            // HOME-15: Preserve genuine zero values (e.g. TSB crossing 0, empty week counts/load/distance).
            // Only drop 0 on positive-only sensor/physiological metrics where 0 means missing.
            const ignoreZeros =
              historyKey === "vo2Max" ||
              historyKey === "weekSpeed" ||
              historyKey === "weekPower" ||
              historyKey === "weekHeartRate";
            return (
              <MetricHistoryChartByKey
                metricKey={historyKey}
                title={widgetTitle}
                sportTypeOverride={effectiveSport}
                allowedRangeDays={["7", "14", "30"]}
                defaultRangeDays="7"
                showComparison
                ignoreZeroValues={ignoreZeros}
                appearance="soft"
                height="h-[220px]"
              />
            );
          }
        }
        return (
          <FitnessStateMiniCards
            embedded
            metricKeys={[widget.metricKey]}
            sportType={widget.sportType}
            fallbackSportType={fallbackSportType}
            titleOverride={
              widget.metricKey === "weekSpeed" ? widgetTitle : undefined
            }
          />
        );
      case "threshold_metric":
        if (!widget.metricKey) return null;
        if (column === "left") {
          const historyKey = THRESHOLD_TO_HISTORY_KEY[widget.metricKey];
          if (historyKey) {
            return (
              <MetricHistoryChartByKey
                metricKey={historyKey}
                title={widgetTitle}
                sportTypeOverride={widget.sportType}
                allowedRangeDays={["30", "90", "180", "365"]}
                defaultRangeDays="90"
                ignoreZeroValues
                appearance="soft"
                height="h-[220px]"
              />
            );
          }
        }
        return (
          <ThresholdMetricWidget
            metricKey={widget.metricKey}
            sportType={widget.sportType}
          />
        );
      case "deep_analytics": {
        if (!widget.metricKey) return null;
        // HOME-10: Match deep link uniquely by resolved target widget ID (metric + sport).
        const isDeepLinkMatch = Boolean(
          metricDeepLink &&
            (deepLinkTargetWidgetId
              ? deepLinkTargetWidgetId === widget.id
              : metricDeepLink.widgetKey === widget.metricKey &&
                (!metricDeepLink.sport ||
                  widget.sportType === metricDeepLink.sport)),
        );
        const node = (
          <DeepAnalyticsWidget
            metricKey={widget.metricKey}
            sportType={widget.sportType}
            title={widgetTitle}
            span={effectiveWidgetSpan}
            initialRange={isDeepLinkMatch ? metricDeepLink?.range : undefined}
            initialFrom={isDeepLinkMatch ? metricDeepLink?.from : undefined}
            initialTo={isDeepLinkMatch ? metricDeepLink?.to : undefined}
            sportOverride={isDeepLinkMatch ? metricDeepLink?.sport : undefined}
            highlighted={isDeepLinkMatch}
            onDismissFocus={
              isDeepLinkMatch ? onDismissMetricDeepLink : undefined
            }
          />
        );
        return isDeepLinkMatch ? (
          <div
            ref={focusedDeepLinkRef}
            data-deep-link-section={metricDeepLink?.section}
          >
            {node}
          </div>
        ) : (
          node
        );
      }
      case "sport_zones":
        if (!widget.metricKey) return null;
        return (
          <SportZonesWidget
            metricKey={widget.metricKey}
            sportType={widget.sportType}
          />
        );
      case "strength_summary":
        if (column === "right") {
          return (
            <RightColumnStatWidget widget={widget} title={widgetTitle} />
          );
        }
        return <StrengthSummaryWidget metricKey={widget.metricKey} />;
      case "activity_chart":
        if (!widget.metricKey) return null;
        if (column === "right") {
          return (
            <RightColumnStatWidget
              widget={widget}
              title={widgetTitle}
              fallbackSportType={fallbackSportType}
            />
          );
        }
        return (
          <SummaryMetricChart
            metricKey={
              widget.metricKey as
                | "count"
                | "duration"
                | "distance"
                | "speed"
                | "power"
                | "heartRate"
                | "climb"
                | "calories"
            }
            title={widgetTitle}
            sportTypeOverride={widget.sportType}
            fallbackSportType={fallbackSportType}
            appearance="soft"
            height="h-[220px]"
          />
        );
      case "health_metric": {
        const key = widget.metricKey as HealthCardKey | undefined;
        if (!key) return null;
        const isHealthError = healthQuery.isError && !healthQuery.data;
        if (column === "right") {
          return (
            <RightColumnStatWidget
              widget={widget}
              title={widgetTitle}
              healthCard={healthCardsByKey.get(key)}
              healthReferenceDate={healthQuery.data?.endDate}
              healthLoading={healthQuery.isLoading && !healthQuery.data}
              healthError={isHealthError}
              onRetryHealth={() => void healthQuery.refetch()}
            />
          );
        }
        if (healthQuery.isLoading && !healthQuery.data) {
          return (
            <HealthMetricCardLoading
              metricKey={key}
              copy={healthCopy}
              height="h-[220px]"
              appearance="soft"
            />
          );
        }
        // HOME-17: Distinguish overview load failure from empty observations.
        if (isHealthError) {
          return (
            <div
              role="alert"
              className="flex h-[220px] flex-col items-center justify-center gap-2 rounded-card bg-surface px-4 text-center text-sm text-muted-foreground"
            >
              <span>{tError("loadFailed")}</span>
              <button
                type="button"
                onClick={() => void healthQuery.refetch()}
                className="rounded-control bg-muted px-3 py-1 text-caption font-medium text-foreground transition-colors hover:bg-secondary"
              >
                {tError("retry")}
              </button>
            </div>
          );
        }
        const card = healthCardsByKey.get(key);
        if (!card) {
          return (
            <HealthMetricCardEmpty
              metricKey={key}
              copy={healthCopy}
              height="h-[220px]"
              appearance="soft"
            />
          );
        }
        return (
          <HealthMetricCard
            card={card}
            span={normalizeHomeWidgetSpan(widget.span)}
            referenceDate={healthQuery.data?.endDate}
            locale={locale}
            copy={healthCopy}
            height="h-[220px]"
            appearance="soft"
          />
        );
      }
      default:
        return null;
    }
  };

  return (
    <div className="@container/home-col flex min-w-0 flex-col gap-3">
      {effectiveEditing ? (
        <HomeWorkbenchEditableSections
          column={column}
          sections={sections}
          singleColumn={singleColumn}
          zh={zh}
          workbench={workbench}
          resolveDisplayTitle={resolveDisplayTitle}
          renderWidget={renderWidget}
        />
      ) : (
        <div
          className={cn(
            column === "left" && !singleColumn
              ? "grid grid-cols-1 gap-3 @min-[580px]/home-col:grid-cols-2"
              : "flex flex-col gap-3",
          )}
        >
          {sections.map((section, sectionIndex) => {
            const hasDeepLinkTarget = Boolean(
              metricDeepLink &&
                section.widgets.some(
                  (widget) =>
                    deepLinkTargetWidgetId
                      ? widget.id === deepLinkTargetWidgetId
                      : widget.type === "deep_analytics" &&
                        widget.metricKey === metricDeepLink.widgetKey,
                ),
            );
            const hasHealthWidgets = section.widgets.some(
              (widget) => widget.type === "health_metric",
            );
            const isBelowFold = sectionIndex >= 1 && !hasDeepLinkTarget;
            const applyContentVisibility =
              !hasDeepLinkTarget &&
              (sectionIndex >= 2 || (hasHealthWidgets && sectionIndex >= 1));

            return (
              <StaticWorkbenchSection
                key={section.id}
                section={section}
                displayTitle={resolveDisplayTitle(section)}
                column={column}
                singleColumn={singleColumn}
                deferWidgets={isBelowFold}
                applyContentVisibility={applyContentVisibility}
                onBecomeVisible={
                  hasHealthWidgets ? markHealthSectionVisible : undefined
                }
                renderWidget={renderWidget}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
