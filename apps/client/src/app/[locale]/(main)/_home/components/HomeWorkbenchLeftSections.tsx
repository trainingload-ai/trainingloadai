"use client";

import { useMemo, useState } from "react";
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
import { GripHorizontal, Minus, Plus, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import {
  HOME_WORKBENCH_WIDGET_CATALOG,
  isHomeWorkbenchSectionTitleKey,
  normalizeHomeSectionSpan,
  normalizeHomeSectionTitle,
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  restrictToParentElement,
  restrictToVerticalAxis,
} from "@/lib/dnd-modifiers";
import { StrengthSummaryWidget } from "./StrengthSummaryWidget";
import { SportZonesWidget } from "./SportZonesWidget";
import { RightColumnStatWidget } from "./RightColumnStatWidget";
import { ThresholdMetricWidget } from "./ThresholdMetricWidget";
import { DeepAnalyticsWidget } from "./DeepAnalyticsWidget";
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

const WIDGET_LABELS: Record<string, { zh: string; en: string }> = {
  weekly_load: { zh: "本周负荷", en: "Weekly Load" },
  pmcCombined: { zh: "PMC 综合曲线", en: "PMC Performance Chart" },
  powerCurve: { zh: "功率曲线", en: "Power Curve (MMP)" },
  maxPower: { zh: "最大功率", en: "Max Power Trend" },
  powerProfile: { zh: "功率画像", en: "Power Profile" },
  paceCurve: { zh: "配速曲线", en: "Pace Curve" },
  heartRateCurve: { zh: "心率曲线", en: "Heart Rate Curve" },
  vo2Max: { zh: "最大摄氧量", en: "VO2Max" },
  atl: { zh: "疲劳 (ATL)", en: "Fatigue (ATL)" },
  ctl: { zh: "体能 (CTL)", en: "Fitness (CTL)" },
  tsb: { zh: "状态 (TSB)", en: "Form (TSB)" },
  acRatio: { zh: "急慢性负荷比", en: "ACWR" },
  monotony: { zh: "训练单调性", en: "Monotony" },
  intensity: { zh: "训练压力", en: "Training Strain" },
  restDays: { zh: "建议休息", en: "Suggested Rest" },
  weekPressure: { zh: "本周负荷", en: "Weekly Load" },
  ftp: { zh: "FTP", en: "FTP" },
  cp: { zh: "CP", en: "CP" },
  wPrime: { zh: "W'", en: "W'" },
  pmax: { zh: "Pmax", en: "Pmax" },
  tp: { zh: "阈值配速", en: "Threshold Pace" },
  cs: { zh: "临界速度", en: "Critical Speed" },
  dPrime: { zh: "D'", en: "D'" },
  aerobicThresholdPace: { zh: "有氧阈值 AeT", en: "Aerobic Threshold" },
  lthr: { zh: "乳酸阈值心率", en: "LTHR" },
  maxHeartRate: { zh: "最大心率", en: "Max HR" },
  weight: { zh: "体重", en: "Weight" },
  paceZones: { zh: "跑步配速区间", en: "Running Pace Zones" },
  paceZonesRun: { zh: "跑步配速区间", en: "Running Pace Zones" },
  paceZonesCycling: { zh: "骑行配速区间", en: "Cycling Speed Zones" },
  paceZonesSwim: { zh: "游泳配速区间", en: "Swimming Pace Zones" },
  powerZonesCycling: { zh: "骑行功率区间", en: "Cycling Power Zones" },
  hrZones: { zh: "心率区间", en: "Heart Rate Zones" },
  hrZonesRun: { zh: "跑步心率区间", en: "Running HR Zones" },
  hrZonesCycling: { zh: "骑行心率区间", en: "Cycling HR Zones" },
  hrZonesSwim: { zh: "游泳心率区间", en: "Swimming HR Zones" },
  runningHrZones: { zh: "跑步心率区间", en: "Running HR Zones" },
  cyclingHrZones: { zh: "骑行心率区间", en: "Cycling HR Zones" },
  swimmingHrZones: { zh: "游泳心率区间", en: "Swimming HR Zones" },
  weekDistance: { zh: "本周距离", en: "Weekly Distance" },
  weekDuration: { zh: "本周时长", en: "Weekly Duration" },
  weekCount: { zh: "本周次数", en: "Weekly Count" },
  weekSpeed: { zh: "本周速度/配速", en: "Weekly Speed / Pace" },
  weekPower: { zh: "本周功率", en: "Weekly Power" },
  weekHeartRate: { zh: "本周心率", en: "Weekly Heart Rate" },
  weekClimb: { zh: "本周爬升", en: "Weekly Climb" },
  weekCalories: { zh: "本周卡路里", en: "Weekly Calories" },
  sleep: { zh: "睡眠", en: "Sleep" },
  hrv: { zh: "HRV", en: "HRV" },
  restingHeartRate: { zh: "静息心率", en: "Resting HR" },
  stress: { zh: "压力", en: "Stress" },
  bodyBattery: { zh: "身体电量", en: "Body Battery" },
  spo2: { zh: "血氧", en: "SpO2" },
  steps: { zh: "步数", en: "Steps" },
  distance: { zh: "距离", en: "Distance" },
  duration: { zh: "时长", en: "Duration" },
  count: { zh: "训练次数", en: "Sessions" },
  speed: { zh: "配速/速度", en: "Pace / Speed" },
  power: { zh: "功率", en: "Power" },
  heartRate: { zh: "心率", en: "Heart Rate" },
  climb: { zh: "爬升", en: "Elevation" },
  calories: { zh: "卡路里", en: "Calories" },
  sessions: { zh: "力量次数", en: "Strength Sessions" },
  totalSets: { zh: "力量总组数", en: "Strength Sets" },
  totalVolumeKg: { zh: "力量总容量", en: "Strength Volume" },
};

type DialogSportFilter = "all" | "RUN" | "CYCLING" | "SWIM" | "STRENGTH" | "HEALTH";

const DIALOG_SPORT_FILTERS: ReadonlyArray<{
  id: DialogSportFilter;
  zh: string;
  en: string;
}> = [
  { id: "all", zh: "全部", en: "All" },
  { id: "RUN", zh: "跑步", en: "Running" },
  { id: "CYCLING", zh: "骑行", en: "Cycling" },
  { id: "SWIM", zh: "游泳", en: "Swimming" },
  { id: "STRENGTH", zh: "力量", en: "Strength" },
  { id: "HEALTH", zh: "健康与综合", en: "Health & Load" },
];

const CATEGORY_ORDER = [
  "analytics",
  "fitness",
  "thresholds",
  "zones",
  "weekly",
  "activity",
  "health",
  "strength",
] as const;

const CATEGORY_LABELS: Record<
  (typeof CATEGORY_ORDER)[number],
  { zh: string; en: string }
> = {
  analytics: { zh: "深度分析", en: "Deep Analytics" },
  fitness: { zh: "体能与负荷状态", en: "Fitness & Load" },
  thresholds: { zh: "生理阈值与能力", en: "Thresholds & Physiology" },
  zones: { zh: "配速与训练区间分布", en: "Zone Distributions" },
  weekly: { zh: "本周运动汇总", en: "Weekly Summary" },
  activity: { zh: "运动趋势", en: "Activity Trends" },
  health: { zh: "24×7 健康趋势", en: "24×7 Health" },
  strength: { zh: "力量训练", en: "Strength" },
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
  return span === 2 ? "col-span-1 sm:col-span-2" : "col-span-1 sm:col-span-1";
}

function sectionSpanClass(span: HomeSectionSpan): string {
  return span === 1 ? "col-span-1 sm:col-span-1" : "col-span-1 sm:col-span-2";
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
              <GripHorizontal className="size-3.5 text-muted-foreground" />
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
                <Minus className="size-3.5" />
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
                <Plus className="size-3.5" />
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
            <X className="size-3.5 text-destructive" />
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
                <Minus className="size-3.5" />
              </button>
              <button
                type="button"
                disabled={sectionSpan >= 2}
                aria-label={zh ? "放大区块至满宽" : "Expand section to full width"}
                className="absolute right-1 top-1/2 z-20 flex size-6 -translate-y-1/2 items-center justify-center rounded-control bg-popover opacity-0 shadow-popover transition-opacity hover:bg-muted focus-visible:opacity-100 disabled:pointer-events-none disabled:opacity-0 group-hover/section:opacity-100"
                onClick={() => workbench.setSectionSpan(column, section.id, 2)}
              >
                <Plus className="size-3.5" />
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
                <GripHorizontal className="size-3.5" aria-hidden />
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
                <Plus className="size-3.5" aria-hidden />
                {zh ? "添加指标" : "Add metric"}
              </Button>
              <button
                type="button"
                aria-label={zh ? "删除区块" : "Delete section"}
                className="flex size-7 shrink-0 items-center justify-center rounded-control bg-destructive-soft text-destructive transition-colors hover:bg-destructive/15"
                onClick={() => workbench.removeSection(column, section.id)}
              >
                <X className="size-3.5" />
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
                <GripHorizontal className="size-3.5" aria-hidden />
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
                    : "grid grid-cols-1 gap-3 sm:grid-cols-2"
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
}) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const tSections = useTranslations("V2HomePage.workbenchSections");
  const tWidgets = useTranslations("V2HomePage.workbenchWidgets");
  const resolveDisplayTitle = (section: HomeWorkbenchSection) =>
    section.titleKey && isHomeWorkbenchSectionTitleKey(section.titleKey)
      ? tSections(section.titleKey)
      : normalizeHomeSectionTitle(section.title);
  const [newTitle, setNewTitle] = useState("");
  const [addDialogSectionId, setAddDialogSectionId] = useState<string | null>(
    null,
  );
  const [dialogSportFilter, setDialogSportFilter] =
    useState<DialogSportFilter>("all");

  const healthCopy = useHealthOverviewCopy();
  const hasAnyHealthWidget = useMemo(
    () =>
      sections.some((s) => s.widgets.some((w) => w.type === "health_metric")),
    [sections],
  );
  const healthQuery = useHealthOverview(35);
  const healthCardsByKey = useMemo(() => {
    const cards = buildHealthOverviewCards(healthQuery.data?.days ?? []);
    return new Map(cards.map((card) => [card.key, card]));
  }, [healthQuery.data?.days]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  const labelFor = (key?: string) => {
    if (!key) return "";
    if (
      key === "totalVolumeKg" ||
      key === "sessions" ||
      key === "totalSets" ||
      key === "hrZones" ||
      key === "hrZonesRun" ||
      key === "hrZonesCycling" ||
      key === "hrZonesSwim" ||
      key === "paceZonesRun" ||
      key === "paceZonesCycling" ||
      key === "paceZonesSwim" ||
      key === "powerZonesCycling"
    ) {
      return tWidgets(key);
    }
    const entry = WIDGET_LABELS[key];
    return entry ? (zh ? entry.zh : entry.en) : key;
  };

  const titleForWidget = (widget: HomeWidgetItem) => {
    if (widget.type === "sport_zones" && widget.metricKey === "hrZones") {
      if (widget.sportType === "RUN") return tWidgets("hrZonesRun");
      if (widget.sportType === "CYCLING") return tWidgets("hrZonesCycling");
      if (widget.sportType === "SWIM") return tWidgets("hrZonesSwim");
      return tWidgets("hrZones");
    }
    const base =
      widget.metricKey === "cs" && widget.sportType === "SWIM"
        ? zh
          ? "临界泳速 CSS"
          : "CSS"
        : labelFor(widget.metricKey);
    const sportPrefix =
      widget.sportType === "RUN"
        ? zh
          ? "跑步 "
          : "Run "
        : widget.sportType === "CYCLING"
          ? zh
            ? "骑行 "
            : "Cycling "
          : widget.sportType === "SWIM"
            ? zh
              ? "游泳 "
              : "Swim "
            : "";
    if (
      sportPrefix &&
      widget.type !== "sport_zones" &&
      !base.startsWith(sportPrefix.trim())
    ) {
      return `${sportPrefix}${base}`;
    }
    return base;
  };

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
            return (
              <MetricHistoryChartByKey
                metricKey={historyKey}
                title={widgetTitle}
                sportTypeOverride={widget.sportType}
                allowedRangeDays={["7", "14", "30"]}
                defaultRangeDays="7"
                showComparison
                ignoreZeroValues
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
      case "deep_analytics":
        if (!widget.metricKey) return null;
        return (
          <DeepAnalyticsWidget
            metricKey={widget.metricKey}
            sportType={widget.sportType}
            title={widgetTitle}
          />
        );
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
            appearance="soft"
            height="h-[220px]"
          />
        );
      case "health_metric": {
        const key = widget.metricKey as HealthCardKey | undefined;
        if (!key) return null;
        if (column === "right") {
          return (
            <RightColumnStatWidget
              widget={widget}
              title={widgetTitle}
              healthCard={healthCardsByKey.get(key)}
              healthReferenceDate={healthQuery.data?.endDate}
              healthLoading={healthQuery.isLoading && !healthQuery.data}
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

  const availableCandidates = useMemo(
    () =>
      HOME_WORKBENCH_WIDGET_CATALOG.filter((c) => {
        if (!c.columns.includes(column) || c.type === "preset_weekly_load") {
          return false;
        }
        if (dialogSportFilter === "all") return true;
        return c.relevantSports?.includes(dialogSportFilter) ?? false;
      }),
    [column, dialogSportFilter],
  );

  const groupedCandidates = useMemo(() => {
    const groups: Array<{
      category: (typeof CATEGORY_ORDER)[number];
      items: typeof availableCandidates;
    }> = [];
    for (const category of CATEGORY_ORDER) {
      const items = availableCandidates.filter((c) => c.category === category);
      if (items.length > 0) groups.push({ category, items });
    }
    return groups;
  }, [availableCandidates]);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    workbench.reorderSections(column, String(active.id), String(over.id));
  };

  // Reference hasAnyHealthWidget to keep lint clean while healthQuery stays cached
  void hasAnyHealthWidget;

  return (
    <div className="flex flex-col gap-3">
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
                ? "grid grid-cols-1 gap-3 sm:grid-cols-2"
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
                isEditing={workbench.isEditing}
                zh={zh}
                workbench={workbench}
                onOpenAddDialog={(sectionId) => setAddDialogSectionId(sectionId)}
                renderWidget={renderWidget}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>

      {workbench.isEditing ? (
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
            <Plus className="size-3.5" aria-hidden />
            {zh ? "添加区块" : "Add Section"}
          </Button>
        </form>
      ) : null}

      <Dialog
        open={addDialogSectionId !== null}
        onOpenChange={(open) => {
          if (!open) {
            setAddDialogSectionId(null);
            setDialogSportFilter("all");
          }
        }}
      >
        <DialogContent
          showFallbackTitle={false}
          className="flex max-h-[82vh] max-w-2xl flex-col overflow-hidden"
        >
          <DialogHeader className="shrink-0">
            <DialogTitle>{zh ? "添加指标" : "Add Metric"}</DialogTitle>
            <DialogDescription>
              {zh
                ? "可按运动类型筛选指标；选择跑步、骑行或游泳后添加的汇总/趋势卡将自动按该运动过滤数据。"
                : "Filter metrics by sport. Weekly and trend widgets added under Running, Cycling, or Swimming automatically scope data to that sport."}
            </DialogDescription>
          </DialogHeader>

          <div className="flex shrink-0 flex-wrap items-center gap-2 pb-3">
            {DIALOG_SPORT_FILTERS.map((filter) => {
              const active = dialogSportFilter === filter.id;
              return (
                <button
                  key={filter.id}
                  type="button"
                  onClick={() => setDialogSportFilter(filter.id)}
                  className={cn(
                    "h-8 rounded-control px-3 text-caption font-medium transition-colors",
                    active
                      ? "bg-foreground text-background"
                      : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {zh ? filter.zh : filter.en}
                </button>
              );
            })}
          </div>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-y-contain pr-1 pt-1">
            {groupedCandidates.map(({ category, items }) => (
              <div key={category} className="space-y-2">
                <h3 className="text-xs font-semibold text-muted-foreground">
                  {zh
                    ? CATEGORY_LABELS[category].zh
                    : CATEGORY_LABELS[category].en}
                </h3>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {items.map((candidate) => {
                    const effectiveSport =
                      candidate.supportsSportFilter &&
                      (dialogSportFilter === "RUN" ||
                        dialogSportFilter === "CYCLING" ||
                        dialogSportFilter === "SWIM")
                        ? dialogSportFilter
                        : candidate.sportType;
                    const sportPrefix =
                      effectiveSport === "RUN"
                        ? zh
                          ? "跑步 "
                          : "Run "
                        : effectiveSport === "CYCLING"
                          ? zh
                            ? "骑行 "
                            : "Cycling "
                          : effectiveSport === "SWIM"
                            ? zh
                              ? "游泳 "
                              : "Swim "
                            : "";
                    const baseLabel =
                      candidate.metricKey === "cs" && effectiveSport === "SWIM"
                        ? zh
                          ? "临界泳速 CSS"
                          : "CSS"
                        : labelFor(candidate.metricKey);
                    const needsPrefix =
                      Boolean(sportPrefix) &&
                      !baseLabel.startsWith(sportPrefix.trim()) &&
                      candidate.type !== "sport_zones";
                    const displayLabel = needsPrefix
                      ? `${sportPrefix}${baseLabel}`
                      : baseLabel;
                    return (
                      <button
                        key={`${candidate.type}:${candidate.metricKey}:${candidate.sportType ?? "all"}`}
                        type="button"
                        onClick={() => {
                          if (!addDialogSectionId) return;
                          workbench.addWidgetToSection(
                            column,
                            addDialogSectionId,
                            {
                              type: candidate.type,
                              metricKey: candidate.metricKey,
                              span:
                                column === "right"
                                  ? 1
                                  : normalizeHomeWidgetSpan(candidate.defaultSpan),
                              sportType: effectiveSport,
                            },
                          );
                          setAddDialogSectionId(null);
                          setDialogSportFilter("all");
                        }}
                        className="flex items-center justify-between gap-2 rounded-control bg-surface px-3 py-2 text-left text-caption font-medium text-foreground transition-colors hover:bg-muted"
                      >
                        <span className="truncate">{displayLabel}</span>
                        <Plus className="size-3.5 shrink-0 text-muted-foreground" />
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
