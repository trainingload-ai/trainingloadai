"use client";

import { useGuestAccessText } from "@deployment/managed-ui";

import React from "react";
import { cn } from "@/lib/utils";
import {
  restrictToParentElement,
  restrictToVerticalAxis,
} from "@/lib/dnd-modifiers";
import { sectionHeaderClassName } from "@/components/ui/section-header";
import { VdotForecastSummary } from "@/components/vdot-forecast-summary";
import { useLocale, useTranslations } from "next-intl";
import {
  Add01Icon,
  ArrowRight01Icon,
  Settings01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { toast } from "sonner";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { useDashboardPMC } from "@/api/usePMC";
import { useUserBasicInfo } from "@/hooks/useUserProfile";
import { useStore } from "@/lib/store";
import {
  useDashboardWeeklySummaryPair,
  type WeeklySummaryKey,
} from "@/api/charts";
import { formatValue } from "@/hooks/useFormatterBySettings";
import { EMPTY_METRIC_VALUE } from "@/lib/metric-display";
import type { FitnessStatusMetricKey } from "@/hooks/useFitnessStatusConfig";
import {
  FitnessStatusCardHeaderBadge,
  FitnessStatusCardSparkline,
  FitnessStatusCardSubContent,
} from "@/app/[locale]/(main)/dashboard/components/FitnessStatus/components/FitnessStatusCardSubContent";
import { FitnessStatusStatCard } from "@/app/[locale]/(main)/dashboard/components/FitnessStatus/components/FitnessStatusStatCard";
import { MetricHistoryDialog } from "@/app/[locale]/(main)/dashboard/components/FitnessStatus/MetricHistoryDialog";
import {
  SortableFitnessStatCard,
  getSpanClass,
  type FitnessStatCard,
} from "@/app/[locale]/(main)/dashboard/components/FitnessStatus/components/SortableFitnessStatCard";
import { FitnessStatusAddMetricDialog } from "@/app/[locale]/(main)/dashboard/components/FitnessStatus/components/FitnessStatusAddMetricDialog";
import {
  buildFitnessStatusStats,
  createInitialMetricDialogState,
  FITNESS_STATUS_METRIC_KEYS,
  getWeeklyMetricType,
  getWeeklyMetricUnit,
  type MetricClickData,
  type MetricDialogState,
} from "@/app/[locale]/(main)/dashboard/components/FitnessStatus/fitness-status-model";
import {
  MAX_HOME_METRICS,
  useHomeCurrentStateLayout,
} from "@/hooks/useHomeCurrentStateLayout";
import { Button } from "@/components/ui/button";
import { MetricMiniCardSkeleton } from "@/components/charts/ChartSkeleton";
import { usePublicDemo } from "@/public-demo/public-demo-provider";

/**
 * 体能状态小卡片 使用在首页右侧的状态面板
 * @description 体能状态小卡片，比如说 疲劳、体能、状态、最大摄氧量等
 * @returns {React.ReactNode} 体能状态小卡片
 */
export default function FitnessStateMiniCards({
  embedded = false,
  metricKeys,
  sportType,
  titleOverride,
  fallbackSportType = "RUN",
}: {
  embedded?: boolean;
  metricKeys?: string[];
  sportType?: "all" | "RUN" | "CYCLING" | "SWIM";
  titleOverride?: string;
  fallbackSportType?: "RUN" | "CYCLING" | "SWIM";
} = {}) {
  const t = useTranslations("dashboard.fitnessStatus");
  const tHome = useTranslations("V2HomePage.currentState");
  const tv2 = useTranslations("V2HomePage.currentState.healthCard");
  const demoText = useGuestAccessText();
  const publicDemo = usePublicDemo();
  const locale = useLocale();
  const { dashboardFilters, systemUnit } = useStore();
  const isSingleLegacyWeekSpeed =
    metricKeys?.length === 1 &&
    metricKeys[0] === "weekSpeed" &&
    (!sportType || sportType === "all");
  const selectedSportType = isSingleLegacyWeekSpeed
    ? fallbackSportType
    : (sportType ?? dashboardFilters.selectedSportType);

  const {
    layout,
    draftLayout,
    setDraftLayout,
    startEditing,
    cancelEditing,
    commitDraft,
    isEditing,
  } = useHomeCurrentStateLayout();

  const [metricDialogOpen, setMetricDialogOpen] =
    React.useState<MetricDialogState>(createInitialMetricDialogState());
  const [addDialogOpen, setAddDialogOpen] = React.useState(false);

  const { restingHeartRate, maxHeartRate } = useUserBasicInfo();

  const {
    fitnessData,
    pmcExtremes,
    atlPercent,
    ctlPercent,
    atlSeries14d,
    atlDelta7d,
    ctlSeries14d,
    ctlDelta7d,
    tsbDomainMin,
    tsbDomainMax,
    tsbFillPercent,
    tsbZone,
    acRatioFillPercent,
    acRatioZone,
    monotonyFillPercent,
    monotonyZone,
    intensityZone,
    isPending: isPMCPending,
  } = useDashboardPMC();

  const { data: weeklySummaryPair, isPending: isWeeklyPending } =
    useDashboardWeeklySummaryPair(selectedSportType);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  const [activeDragKey, setActiveDragKey] =
    React.useState<FitnessStatusMetricKey | null>(null);

  const handleMetricClick = React.useCallback(
    (stat: MetricClickData) => {
      setMetricDialogOpen({
        open: true,
        key: stat.key,
        title:
          titleOverride && metricKeys?.length === 1
            ? titleOverride
            : stat.title,
        currentValue: stat.value,
        unit: stat.unit,
        description: stat.details,
        links: stat.links,
      });
    },
    [metricKeys?.length, titleOverride],
  );

  const formatWeeklyValue = React.useCallback(
    (key: WeeklySummaryKey, v: number | null | undefined) => {
      if (v == null || !Number.isFinite(v)) return EMPTY_METRIC_VALUE;
      if (key === "weekPressure") return String(Math.round(v));
      if (key === "weekDistance" && selectedSportType === "SWIM") {
        const display =
          systemUnit === "imperial" ? Math.round(v / 0.9144) : Math.round(v);
        return display.toLocaleString();
      }
      if (key === "weekSpeed" && selectedSportType === "RUN") {
        return v > 0 ? formatValue(v, "pace", systemUnit) : EMPTY_METRIC_VALUE;
      }
      if (key === "weekSpeed" && selectedSportType === "SWIM") {
        if (v <= 0) return EMPTY_METRIC_VALUE;
        const dist = systemUnit === "imperial" ? 91.44 : 100;
        const totalSec = Math.round(dist / v);
        const mins = Math.floor(totalSec / 60);
        const secs = totalSec % 60;
        return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
      }
      const metricType = getWeeklyMetricType(key);
      return formatValue(v, metricType, systemUnit);
    },
    [selectedSportType, systemUnit],
  );

  const getWeeklyUnit = React.useCallback(
    (key: WeeklySummaryKey) =>
      getWeeklyMetricUnit({
        key,
        systemUnit,
        t,
        sportType: selectedSportType,
      }),
    [selectedSportType, systemUnit, t],
  );

  const stats = React.useMemo(
    () =>
      buildFitnessStatusStats({
        t,
        locale,
        fitnessData,
        weeklySummaryPair,
        formatWeeklyValue,
        getWeeklyUnit,
        systemUnit,
        onMetricClick: handleMetricClick,
      }),
    [
      t,
      locale,
      fitnessData,
      weeklySummaryPair,
      formatWeeklyValue,
      getWeeklyUnit,
      systemUnit,
      handleMetricClick,
    ],
  );

  const statsByKey = React.useMemo(() => {
    const map = new Map<FitnessStatusMetricKey, FitnessStatCard>();
    for (const stat of stats) map.set(stat.key, stat);
    return map;
  }, [stats]);

  const orderedCards = React.useMemo(() => {
    const keys = metricKeys?.length
      ? (metricKeys as FitnessStatusMetricKey[])
      : layout.map((item) => item.key);
    return keys
      .map((key) => {
        const stat = statsByKey.get(key);
        if (!stat) return null;
        if (titleOverride && keys.length === 1) {
          return {
            ...stat,
            title: titleOverride,
          };
        }
        return stat;
      })
      .filter((x): x is FitnessStatCard => !!x);
  }, [layout, metricKeys, statsByKey, titleOverride]);

  const selectedMetricKeys = React.useMemo(() => {
    return new Set(draftLayout.map((i) => i.key));
  }, [draftLayout]);

  const handleDragEnd = React.useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over) return;
      if (active.id === over.id) return;
      const oldIndex = draftLayout.findIndex((i) => i.key === active.id);
      const newIndex = draftLayout.findIndex((i) => i.key === over.id);
      if (oldIndex === -1 || newIndex === -1) return;
      setDraftLayout(arrayMove(draftLayout, oldIndex, newIndex));
    },
    [draftLayout, setDraftLayout],
  );

  const handleDragStart = React.useCallback((event: DragStartEvent) => {
    setActiveDragKey(event.active.id as FitnessStatusMetricKey);
  }, []);

  const handleDragCancel = React.useCallback(() => {
    setActiveDragKey(null);
  }, []);

  const activeDragItem = React.useMemo(() => {
    if (!activeDragKey) return null;
    const item = draftLayout.find((x) => x.key === activeDragKey);
    if (!item) return null;
    const stat = statsByKey.get(item.key);
    if (!stat) return null;
    return { item, stat };
  }, [activeDragKey, draftLayout, statsByKey]);

  const subContent = React.useCallback(
    (stat: FitnessStatCard) => {
      const content = (
        <FitnessStatusCardSubContent
          stat={stat}
          t={t}
          locale={locale}
          weeklySummaryPair={weeklySummaryPair}
          formatWeeklyValue={formatWeeklyValue}
          fitnessData={fitnessData}
          pmcExtremes={pmcExtremes}
          atlPercent={atlPercent}
          ctlPercent={ctlPercent}
          tsbZone={tsbZone}
          tsbDomainMin={tsbDomainMin}
          tsbDomainMax={tsbDomainMax}
          tsbFillPercent={tsbFillPercent}
          acRatioZone={acRatioZone}
          acRatioFillPercent={acRatioFillPercent}
          monotonyZone={monotonyZone}
          monotonyFillPercent={monotonyFillPercent}
          intensityZone={intensityZone}
        />
      );
      return content;
    },
    [
      acRatioFillPercent,
      acRatioZone,
      atlPercent,
      ctlPercent,
      fitnessData,
      formatWeeklyValue,
      intensityZone,
      locale,
      monotonyFillPercent,
      monotonyZone,
      pmcExtremes,
      t,
      tsbDomainMax,
      tsbDomainMin,
      tsbFillPercent,
      tsbZone,
      weeklySummaryPair,
    ],
  );

  const headerBadge = React.useCallback(
    (stat: FitnessStatCard) => (
      <FitnessStatusCardHeaderBadge
        statKey={stat.key}
        t={t}
        fitnessData={fitnessData}
        tsbZone={tsbZone}
        acRatioZone={acRatioZone}
        monotonyZone={monotonyZone}
        intensityZone={intensityZone}
        atlDelta7d={atlDelta7d}
        ctlDelta7d={ctlDelta7d}
      />
    ),
    [
      acRatioZone,
      atlDelta7d,
      ctlDelta7d,
      fitnessData,
      intensityZone,
      monotonyZone,
      t,
      tsbZone,
    ],
  );

  const isStatsPending = isPMCPending || isWeeklyPending;

  const valueAccessory = (stat: FitnessStatCard) => {
    if (stat.key === "vo2Max") {
      return <VdotForecastSummary compact currentValue={stat.value} />;
    }
    if (stat.key === "atl" || stat.key === "ctl") {
      return (
        <FitnessStatusCardSparkline
          statKey={stat.key}
          atlSeries14d={atlSeries14d}
          ctlSeries14d={ctlSeries14d}
        />
      );
    }
    return null;
  };

  const handleSaveLayout = React.useCallback(() => {
    if (publicDemo.active) return;
    commitDraft();
    setAddDialogOpen(false);
    toast.success(t("saveSuccess"));
  }, [commitDraft, publicDemo.active, t]);

  const canAddMore = draftLayout.length < MAX_HOME_METRICS;

  return (
    <div className="flex flex-col gap-3 pc:gap-2">
      {/* 操作头（工作台托管模式隐藏，由外层区块标题和顶栏编辑仪表盘统一控制） */}
      {!embedded ? (
      <div className={cn(sectionHeaderClassName, "min-h-8 flex-wrap gap-2 pc:min-h-7")}>
        <h2 className="text-sm font-semibold text-foreground">
          {tHome("title")}
        </h2>
        {isEditing ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                cancelEditing();
                setAddDialogOpen(false);
              }}
            >
              {t("cancel")}
            </Button>
            <Button type="button" size="sm" onClick={handleSaveLayout}>
              {t("save")}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="gap-1"
              disabled={!canAddMore}
              onClick={() => setAddDialogOpen(true)}
            >
              <HugeIcon icon={Add01Icon} className="h-3.5 w-3.5" />
              {t("addMetric")}
            </Button>
          </div>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="shrink-0 text-muted-foreground hover:text-foreground pc:size-7"
            aria-label={tHome("settingsAria")}
            title={
              publicDemo.active
                ? demoText("readOnlyAction")
                : tHome("settingsTitle")
            }
            disabled={publicDemo.active}
            onClick={() => {
              if (publicDemo.active) return;
              startEditing();
              setAddDialogOpen(false);
            }}
          >
            <HugeIcon icon={Settings01Icon} className="h-4 w-4" />
          </Button>
        )}
      </div>
      ) : null}

      {/* 体能状态卡片，比如说 疲劳、体能、状态、最大摄氧量等 */}
      <div className="grid grid-cols-1 gap-3">
        {isStatsPending ? (
          Array.from({
            length: Math.max(
              1,
              metricKeys?.length ??
                ((isEditing ? draftLayout.length : layout.length) || 4),
            ),
          }).map((_, index) => (
            <MetricMiniCardSkeleton key={index} />
          ))
        ) : isEditing ? (
          <DndContext
            id="fitness-state-mini-cards-dnd"
            sensors={sensors}
            collisionDetection={closestCenter}
            modifiers={[restrictToVerticalAxis, restrictToParentElement]}
            autoScroll={{ threshold: { x: 0, y: 0.2 } }}
            onDragStart={handleDragStart}
            onDragEnd={(e) => {
              handleDragEnd(e);
              setActiveDragKey(null);
            }}
            onDragCancel={() => {
              handleDragCancel();
              setActiveDragKey(null);
            }}
          >
            <SortableContext
              items={draftLayout.map((i) => i.key)}
              strategy={verticalListSortingStrategy}
            >
              <div className="flex flex-col gap-4">
                {draftLayout.length === 0 ? (
                  <div className="rounded-card bg-surface px-4 py-8 text-center text-caption text-muted-foreground">
                    {tHome("emptyMetrics")}
                  </div>
                ) : null}
                {draftLayout.map((item) => {
                  const stat = statsByKey.get(item.key);
                  if (!stat) return null;
                  return (
                    <SortableFitnessStatCard
                      key={item.key}
                      stat={stat}
                      span={1}
                      showSpanControls={false}
                      headerBadge={headerBadge(stat)}
                      subContent={subContent(stat)}
                      valueAccessory={valueAccessory(stat)}
                      onSpanChange={() => {}}
                      onRemove={() => {
                        setDraftLayout(
                          draftLayout.filter((x) => x.key !== item.key),
                        );
                      }}
                    />
                  );
                })}
              </div>
            </SortableContext>
            <DragOverlay adjustScale={false}>
              {activeDragItem ? (
                <div className={getSpanClass(1)}>
                  <FitnessStatusStatCard
                    stat={activeDragItem.stat}
                    headerBadge={headerBadge(activeDragItem.stat)}
                    subContent={subContent(activeDragItem.stat)}
                    valueAccessory={valueAccessory(activeDragItem.stat)}
                    rightAccessory={
                      <span
                        aria-hidden="true"
                        className="pointer-events-none inline-flex rounded-full p-1 text-muted-foreground opacity-0"
                      >
                        <HugeIcon icon={ArrowRight01Icon} className="h-3.5 w-3.5" />
                      </span>
                    }
                  />
                </div>
              ) : null}
            </DragOverlay>
          </DndContext>
        ) : orderedCards.length === 0 ? (
          <div className="rounded-card bg-surface px-3 py-6 text-center text-caption text-muted-foreground">
            {tHome("emptyMetrics")}
          </div>
        ) : (
          orderedCards.map((stat) => (
            <FitnessStatusStatCard
              key={stat.key}
              stat={stat}
              onClick={stat.onClick}
              className="bg-card p-4 shadow-card hover:cursor-pointer hover:bg-muted/60"
              headerBadge={headerBadge(stat)}
              subContent={subContent(stat)}
              valueAccessory={valueAccessory(stat)}
              rightAccessory={
                stat.onClick ? (
                  <span
                    aria-hidden="true"
                    className="inline-flex rounded-full p-1 text-muted-foreground transition-colors group-hover:bg-muted group-hover:text-foreground"
                  >
                    <HugeIcon icon={ArrowRight01Icon} className="h-3.5 w-3.5" />
                  </span>
                ) : null
              }
            />
          ))
        )}
      </div>

      {/* 添加指标对话框 */}
      {isEditing ? (
        <FitnessStatusAddMetricDialog
          open={addDialogOpen}
          onOpenChange={setAddDialogOpen}
          showTrigger={false}
          mobileSheet
          metricKeys={FITNESS_STATUS_METRIC_KEYS}
          statsByKey={statsByKey}
          selectedMetricKeys={selectedMetricKeys}
          onAddMetric={(key) => {
            if (draftLayout.some((x) => x.key === key)) return;
            if (draftLayout.length >= MAX_HOME_METRICS) return;
            setDraftLayout([...draftLayout, { key, span: 1 }]);
          }}
          renderSubContent={subContent}
        />
      ) : null}

      {/* 健康相关的，比如说最大心率等（仅非工作台托管模式展示） */}
      {!embedded ? (
      <section className="rounded-card bg-card p-4 shadow-card">
        <div className="text-sm font-medium">{tv2("title")}</div>
        <div className="mt-2 space-y-2 text-sm">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">
              {tv2("restingHeartRate")}
            </span>
            <span className="font-semibold tabular-nums text-foreground">
              {restingHeartRate ?? EMPTY_METRIC_VALUE}{" "}
              <span className="text-mobile-caption pc:text-xs text-muted-foreground">
                bpm
              </span>
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">{tv2("maxHeartRate")}</span>
            <span className="font-semibold tabular-nums text-foreground">
              {maxHeartRate ?? EMPTY_METRIC_VALUE}{" "}
              <span className="text-mobile-caption pc:text-xs text-muted-foreground">
                bpm
              </span>
            </span>
          </div>
        </div>
      </section>
      ) : null}

      {/* 历史数据弹窗 */}
      <MetricHistoryDialog
        open={metricDialogOpen.open}
        onOpenChange={(open) =>
          setMetricDialogOpen((prev) => ({ ...prev, open }))
        }
        metricKey={metricDialogOpen.key}
        title={metricDialogOpen.title}
        currentValue={metricDialogOpen.currentValue}
        unit={metricDialogOpen.unit}
        sportTypeOverride={sportType}
        fallbackSportType={fallbackSportType}
        description={metricDialogOpen.description}
        links={metricDialogOpen.links}
        mobileSheet
      />
    </div>
  );
}
