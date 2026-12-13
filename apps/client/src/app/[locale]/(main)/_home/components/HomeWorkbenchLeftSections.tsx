"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  rectSortingStrategy,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Add01Icon,
  Cancel01Icon,
  DragDropHorizontalIcon,
  Remove01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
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
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  restrictToParentElement,
  restrictToVerticalAxis,
} from "@/lib/dnd-modifiers";
import { StrengthSummaryWidget } from "./StrengthSummaryWidget";
import { SportZonesWidget } from "./SportZonesWidget";
import { RightColumnStatWidget } from "./RightColumnStatWidget";
import { ThresholdMetricWidget } from "./ThresholdMetricWidget";
import type { HomeMetricDeepLink } from "../home-metric-deeplink";
import {
  HomeWorkbenchWidgetPickerDialog,
  resolveHomeSectionDisplayTitle,
  resolveHomeWidgetTitle,
} from "./HomeWorkbenchWidgetPickerDialog";
import type {
  HomeWorkbenchColumn,
  useHomeWorkbenchConfig,
} from "@/hooks/useHomeWorkbenchConfig";

import {
  ChartCardSkeleton,
  MetricMiniCardSkeleton,
} from "@/components/charts/ChartSkeleton";
import type { MetricKey } from "@/app/[locale]/(main)/dashboard/components/FitnessStatus/metric-history-chart-types";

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

function widgetSpanClass(
  span: HomeWidgetSpan,
  sectionSpan: HomeSectionSpan,
): string {
  if (sectionSpan === 1) return "col-span-1";
  return span === 2
    ? "col-span-1 @min-[580px]/home-col:col-span-2"
    : "col-span-1 @min-[580px]/home-col:col-span-1";
}

function sectionSpanClass(span: HomeSectionSpan): string {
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
    <div className={cn("relative min-w-0", className)}>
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
          "min-w-0",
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

function SortableWidgetCard({
  widget,
  column,
  sectionSpan,
  widgetCount,
  singleColumn,
  isEditing,
  locked,
  zh,
  onRemove,
  onSpanChange,
  children,
}: {
  widget: HomeWidgetItem;
  column: HomeWorkbenchColumn;
  sectionSpan: HomeSectionSpan;
  widgetCount: number;
  singleColumn: boolean;
  isEditing: boolean;
  locked: boolean;
  zh: boolean;
  onRemove: () => void;
  onSpanChange: (span: HomeWidgetSpan) => void;
  children: React.ReactNode;
}) {
  const draggable = isEditing && !locked;
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: widget.id, disabled: !draggable });

  const transformWithoutScale = transform
    ? { ...transform, scaleX: 1, scaleY: 1 }
    : null;

  const normalizedSpan = resolveLeftWidgetRenderSpan({
    span: widget.span,
    sectionSpan,
    widgetCount,
    isEditing,
  });
  const canResizeWidth = column === "left" && !singleColumn && sectionSpan === 2;

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transformWithoutScale),
        transition: isDragging ? undefined : transition,
      }}
      className={cn(
        "group/widget relative min-w-0 overflow-visible",
        column === "left" && !singleColumn && widgetSpanClass(normalizedSpan, sectionSpan),
        draggable && "cursor-grab touch-none select-none active:cursor-grabbing",
        isDragging && "z-30 opacity-70",
      )}
      {...(draggable ? attributes : {})}
      {...(draggable ? listeners : {})}
    >
      {draggable ? (
        <>
          <div className="pointer-events-none absolute left-1/2 top-2 z-30 -translate-x-1/2 opacity-0 transition-opacity group-hover/widget:opacity-100 group-focus-within/widget:opacity-100">
            <div className="flex h-5 items-center rounded-control bg-popover px-2 shadow-popover">
              <HugeIcon icon={DragDropHorizontalIcon} className="size-3.5 text-muted-foreground" />
            </div>
          </div>

          {canResizeWidth ? (
            <>
              <button
                type="button"
                disabled={normalizedSpan <= 1}
                aria-label={zh ? "缩小指标宽度" : "Shrink widget"}
                className="absolute left-1 top-1/2 z-20 flex size-6 -translate-y-1/2 items-center justify-center rounded-control bg-popover opacity-0 shadow-popover transition-opacity hover:bg-muted focus-visible:opacity-100 disabled:pointer-events-none disabled:opacity-0 group-hover/widget:opacity-100"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onSpanChange(1);
                }}
              >
                <HugeIcon icon={Remove01Icon} className="size-3.5" />
              </button>
              <button
                type="button"
                disabled={normalizedSpan >= 2}
                aria-label={zh ? "放大指标宽度" : "Expand widget"}
                className="absolute right-1 top-1/2 z-20 flex size-6 -translate-y-1/2 items-center justify-center rounded-control bg-popover opacity-0 shadow-popover transition-opacity hover:bg-muted focus-visible:opacity-100 disabled:pointer-events-none disabled:opacity-0 group-hover/widget:opacity-100"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onSpanChange(2);
                }}
              >
                <HugeIcon icon={Add01Icon} className="size-3.5" />
              </button>
            </>
          ) : null}

          <button
            type="button"
            aria-label={zh ? "移除指标" : "Remove widget"}
            className="absolute right-2 top-2 z-30 flex size-6 items-center justify-center rounded-control bg-destructive-soft text-destructive opacity-0 shadow-popover transition-opacity hover:bg-destructive/15 focus-visible:opacity-100 group-hover/widget:opacity-100"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
          >
            <HugeIcon icon={Cancel01Icon} className="size-3.5 text-destructive" />
          </button>
        </>
      ) : null}

      <HomeEditModeContentGuard isEditing={isEditing} draggable={draggable}>
        {children}
      </HomeEditModeContentGuard>
    </div>
  );
}

function SortableWorkbenchSection({
  section,
  displayTitle,
  column,
  singleColumn,
  isEditing,
  zh,
  workbench,
  onOpenAddDialog,
  renderWidget,
}: {
  section: HomeWorkbenchSection;
  displayTitle: string;
  column: HomeWorkbenchColumn;
  singleColumn: boolean;
  isEditing: boolean;
  zh: boolean;
  workbench: ReturnType<typeof useHomeWorkbenchConfig>;
  onOpenAddDialog: (sectionId: string) => void;
  renderWidget: (widget: HomeWidgetItem) => React.ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: section.id, disabled: !isEditing });

  const widgetSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  const transformWithoutScale = transform
    ? { ...transform, scaleX: 1, scaleY: 1 }
    : null;

  const sectionSpan: HomeSectionSpan = section.lockedPreset
    ? 2
    : normalizeHomeSectionSpan(section.span);

  const handleWidgetDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    workbench.reorderWidgets(
      column,
      section.id,
      String(active.id),
      String(over.id),
    );
  };

  if (!isEditing && !section.lockedPreset && section.widgets.length === 0) {
    return null;
  }

  return (
    <section
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transformWithoutScale),
        transition: isDragging ? undefined : transition,
      }}
      className={cn(
        "group/section relative flex min-w-0 flex-col gap-3 overflow-visible",
        column === "left" && !singleColumn && sectionSpanClass(sectionSpan),
        isEditing &&
          "rounded-surface bg-surface p-4",
        isDragging && "z-30 opacity-75 shadow-lg",
      )}
    >
      {isEditing ? (
        <>
          {/* Left/Right edge section resize buttons (safe inset to avoid overflow clipping) */}
          {column === "left" && !section.lockedPreset ? (
            <>
              <button
                type="button"
                disabled={sectionSpan <= 1}
                aria-label={zh ? "缩小区块至半宽" : "Shrink section to half width"}
                className="absolute left-1 top-1/2 z-20 flex size-6 -translate-y-1/2 items-center justify-center rounded-control bg-popover opacity-0 shadow-popover transition-opacity hover:bg-muted focus-visible:opacity-100 disabled:pointer-events-none disabled:opacity-0 group-hover/section:opacity-100"
                onClick={() => workbench.setSectionSpan(column, section.id, 1)}
              >
                <HugeIcon icon={Remove01Icon} className="size-3.5" />
              </button>
              <button
                type="button"
                disabled={sectionSpan >= 2}
                aria-label={zh ? "放大区块至满宽" : "Expand section to full width"}
                className="absolute right-1 top-1/2 z-20 flex size-6 -translate-y-1/2 items-center justify-center rounded-control bg-popover opacity-0 shadow-popover transition-opacity hover:bg-muted focus-visible:opacity-100 disabled:pointer-events-none disabled:opacity-0 group-hover/section:opacity-100"
                onClick={() => workbench.setSectionSpan(column, section.id, 2)}
              >
                <HugeIcon icon={Add01Icon} className="size-3.5" />
              </button>
            </>
          ) : null}

          {/* Section edit header bar: drag grip + title + add metric + safe-inset delete button */}
          {!section.lockedPreset ? (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                {...attributes}
                {...listeners}
                aria-label={zh ? "拖拽排序区块" : "Drag to reorder section"}
                className="flex size-7 shrink-0 cursor-grab items-center justify-center rounded-control bg-popover text-muted-foreground shadow-card transition-colors hover:text-foreground active:cursor-grabbing"
              >
                <HugeIcon icon={DragDropHorizontalIcon} className="size-3.5" aria-hidden />
              </button>
              <input
                type="text"
                value={displayTitle}
                placeholder={zh ? "区块标题" : "Section title"}
                onChange={(e) =>
                  workbench.renameSection(column, section.id, e.target.value)
                }
                className="h-8 min-w-0 flex-1 rounded-control bg-transparent px-2 text-body font-semibold text-foreground transition-colors hover:bg-muted focus:bg-input-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <Button
                type="button"
                size="compact"
                variant="ghost"
                className="h-7 shrink-0 gap-1 rounded-control bg-muted/60 px-2 text-caption font-medium text-muted-foreground hover:bg-muted hover:text-foreground [&_svg]:size-3.5"
                onClick={() => onOpenAddDialog(section.id)}
              >
                <HugeIcon icon={Add01Icon} className="size-3.5" aria-hidden />
                {zh ? "添加指标" : "Add metric"}
              </Button>
              <button
                type="button"
                aria-label={zh ? "删除区块" : "Delete section"}
                className="flex size-7 shrink-0 items-center justify-center rounded-control bg-destructive-soft text-destructive transition-colors hover:bg-destructive/15"
                onClick={() => workbench.removeSection(column, section.id)}
              >
                <HugeIcon icon={Cancel01Icon} className="size-3.5" />
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-center">
              <button
                type="button"
                {...attributes}
                {...listeners}
                aria-label={zh ? "拖拽排序区块" : "Drag to reorder section"}
                className="flex h-6 cursor-grab items-center rounded-control bg-popover px-2 text-muted-foreground shadow-card transition-colors hover:text-foreground active:cursor-grabbing"
              >
                <HugeIcon icon={DragDropHorizontalIcon} className="size-3.5" aria-hidden />
              </button>
            </div>
          )}
        </>
      ) : !section.lockedPreset && displayTitle ? (
        <div className="flex items-center justify-between px-1">
          <h2 className="text-sm font-semibold text-foreground">
            {displayTitle}
          </h2>
        </div>
      ) : null}

      {section.widgets.length > 0 ? (
        <DndContext
          id={`home-workbench-sec-${column}-${section.id}`}
          sensors={widgetSensors}
          collisionDetection={closestCenter}
          modifiers={
            column === "left" && !singleColumn && sectionSpan !== 1
              ? [restrictToParentElement]
              : [restrictToVerticalAxis, restrictToParentElement]
          }
          autoScroll={{ threshold: { x: 0, y: 0.2 } }}
          onDragEnd={handleWidgetDragEnd}
        >
          <SortableContext
            items={section.widgets.map((w) => w.id)}
            strategy={
              column === "left" && !singleColumn
                ? rectSortingStrategy
                : verticalListSortingStrategy
            }
          >
            <div
              className={cn(
                column === "left" && !singleColumn
                  ? sectionSpan === 1
                    ? "grid grid-cols-1 gap-3"
                    : "grid grid-cols-1 gap-3 @min-[580px]/home-col:grid-cols-2"
                  : "flex flex-col gap-3",
              )}
            >
              {section.widgets.map((widget) => (
                <SortableWidgetCard
                  key={widget.id}
                  widget={widget}
                  column={column}
                  sectionSpan={sectionSpan}
                  widgetCount={section.widgets.length}
                  singleColumn={singleColumn}
                  isEditing={isEditing}
                  locked={Boolean(section.lockedPreset)}
                  zh={zh}
                  onRemove={() =>
                    workbench.removeWidget(column, section.id, widget.id)
                  }
                  onSpanChange={(span) =>
                    workbench.setWidgetSpan(column, section.id, widget.id, span)
                  }
                >
                  {renderWidget(widget)}
                </SortableWidgetCard>
              ))}
            </div>
          </SortableContext>
        </DndContext>
      ) : isEditing && !section.lockedPreset ? (
        <div className="rounded-card bg-surface py-6 text-center text-caption text-muted-foreground">
          {zh ? "点击右上角「添加指标」向该区块添加指标卡" : "Click Add metric to add widgets"}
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
  const [newTitle, setNewTitle] = useState("");
  const [addDialogSectionId, setAddDialogSectionId] = useState<string | null>(
    null,
  );

  const healthCopy = useHealthOverviewCopy();
  const hasAnyHealthWidget = useMemo(
    () =>
      sections.some((s) => s.widgets.some((w) => w.type === "health_metric")),
    [sections],
  );
  const healthQuery = useHealthOverview(35, undefined, hasAnyHealthWidget);
  const healthCardsByKey = useMemo(() => {
    const cards = buildHealthOverviewCards(healthQuery.data?.days ?? []);
    return new Map(cards.map((card) => [card.key, card]));
  }, [healthQuery.data?.days]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  const fallbackSportType: "RUN" | "CYCLING" | "SWIM" =
    workbench.config.presetId === "cycling"
      ? "CYCLING"
      : workbench.config.presetId === "swimming"
        ? "SWIM"
        : "RUN";

  const titleForWidget = (widget: HomeWidgetItem) =>
    resolveHomeWidgetTitle(widget, tWidgets, zh);

  const renderWidget = (widget: HomeWidgetItem) => {
    const widgetTitle = titleForWidget(widget);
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
            initialFrom={isDeepLinkMatch ? metricDeepLink?.from : undefined}
            initialTo={isDeepLinkMatch ? metricDeepLink?.to : undefined}
            sportOverride={isDeepLinkMatch ? metricDeepLink?.sport : undefined}
            highlighted={isDeepLinkMatch}
            onDismissFocus={isDeepLinkMatch ? onDismissMetricDeepLink : undefined}
          />
        );
        return isDeepLinkMatch ? (
          <div ref={focusedDeepLinkRef} data-deep-link-section={metricDeepLink?.section}>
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
            <RightColumnStatWidget
              widget={widget}
              title={widgetTitle}
            />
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

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    workbench.reorderSections(column, String(active.id), String(over.id));
  };

  return (
    <div className="@container/home-col flex min-w-0 flex-col gap-3">
      <DndContext
        id={`home-workbench-col-${column}`}
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={
          column === "left" && !singleColumn
            ? [restrictToParentElement]
            : [restrictToVerticalAxis, restrictToParentElement]
        }
        autoScroll={{ threshold: { x: 0, y: 0.2 } }}
        onDragEnd={handleDragEnd}
      >
        <SortableContext
          items={sections.map((s) => s.id)}
          strategy={
            column === "left" && !singleColumn
              ? rectSortingStrategy
              : verticalListSortingStrategy
          }
        >
          <div
            className={cn(
              column === "left" && !singleColumn
                ? "grid grid-cols-1 gap-3 @min-[580px]/home-col:grid-cols-2"
                : "flex flex-col gap-3",
            )}
          >
            {sections.map((section) => (
              <SortableWorkbenchSection
                key={section.id}
                section={section}
                displayTitle={resolveDisplayTitle(section)}
                column={column}
                singleColumn={singleColumn}
                isEditing={effectiveEditing}
                zh={zh}
                workbench={workbench}
                onOpenAddDialog={(sectionId) => setAddDialogSectionId(sectionId)}
                renderWidget={renderWidget}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>

      {effectiveEditing ? (
        <form
          className="flex items-center gap-2 rounded-surface bg-surface p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newTitle.trim()) return;
            workbench.addSection(column, newTitle);
            setNewTitle("");
          }}
        >
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder={
              column === "left"
                ? zh
                  ? "新建左栏区块标题..."
                  : "New left section title..."
                : zh
                  ? "新建右栏区块标题..."
                  : "New right section title..."
            }
            className="h-9 min-w-0 flex-1 rounded-control bg-input-surface px-3 text-body text-foreground placeholder:text-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <Button
            type="submit"
            size="compact"
            variant="ghost"
            className="h-7 shrink-0 gap-1 rounded-control bg-muted/60 px-2 text-caption font-medium text-muted-foreground hover:bg-muted hover:text-foreground [&_svg]:size-3.5"
          >
            <HugeIcon icon={Add01Icon} className="size-3.5" aria-hidden />
            {zh ? "添加区块" : "Add Section"}
          </Button>
        </form>
      ) : null}

      <HomeWorkbenchWidgetPickerDialog
        open={addDialogSectionId !== null}
        onOpenChange={(open) => {
          if (!open) setAddDialogSectionId(null);
        }}
        column={column}
        currentSectionWidgets={
          sections.find((s) => s.id === addDialogSectionId)?.widgets ?? []
        }
        existingWidgets={[
          ...workbench.config.leftSections.flatMap((s) => s.widgets),
          ...workbench.config.rightSections.flatMap((s) => s.widgets),
        ]}
        onSelectWidget={(widget) => {
          if (!addDialogSectionId) return;
          workbench.addWidgetToSection(column, addDialogSectionId, widget);
        }}
        onRemoveWidget={(widgetId) => {
          if (!addDialogSectionId) return;
          workbench.removeWidget(column, addDialogSectionId, widgetId);
        }}
      />
    </div>
  );
}
