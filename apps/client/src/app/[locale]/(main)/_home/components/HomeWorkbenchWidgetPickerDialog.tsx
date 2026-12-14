"use client";

import { useMemo, useRef, useState } from "react";
import { Add01Icon, Cancel01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import {
  HOME_WORKBENCH_WIDGET_CATALOG,
  normalizeHomeWidgetSpan,
  type HomeWidgetItem,
} from "@shared/home-workbench";
import {
  HOME_WIDGET_LABELS,
  resolveHomeSectionDisplayTitle,
  resolveHomeWidgetLabel,
  resolveHomeWidgetTitle,
  resolveSportScopedSpeedKey,
} from "./home-workbench-titles";
export {
  HOME_WIDGET_LABELS,
  resolveHomeSectionDisplayTitle,
  resolveHomeWidgetLabel,
  resolveHomeWidgetTitle,
};
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { HomeWorkbenchColumn } from "@/hooks/useHomeWorkbenchConfig";

type DialogSportFilter =
  | "all"
  | "RUN"
  | "CYCLING"
  | "SWIM"
  | "STRENGTH"
  | "HEALTH";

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

export type WidgetPickerItemState =
  | "in_current_section"
  | "in_other_section"
  | "none";

export function widgetPickerSignature(widget: {
  type: string;
  metricKey?: string;
  sportType?: string;
}): string {
  return `${widget.type}:${widget.metricKey ?? ""}:${widget.sportType ?? "all"}`;
}

export function resolveWidgetPickerItemState(
  signature: string,
  currentSectionKeys: ReadonlySet<string>,
  allDashboardKeys: ReadonlySet<string>,
): WidgetPickerItemState {
  if (currentSectionKeys.has(signature)) return "in_current_section";
  if (allDashboardKeys.has(signature)) return "in_other_section";
  return "none";
}

export function HomeWorkbenchWidgetPickerDialog({
  open,
  onOpenChange,
  column,
  currentSectionWidgets,
  existingWidgets = [],
  onSelectWidget,
  onRemoveWidget,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  column: HomeWorkbenchColumn;
  currentSectionWidgets?: readonly HomeWidgetItem[];
  existingWidgets?: readonly HomeWidgetItem[];
  onSelectWidget: (widget: Omit<HomeWidgetItem, "id">) => void;
  onRemoveWidget?: (widgetId: string) => void;
}) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const tShared = useTranslations("SharedUI");
  const tWidgets = useTranslations("V2HomePage.workbenchWidgets");
  const [dialogSportFilter, setDialogSportFilter] =
    useState<DialogSportFilter>("all");
  const tabRefs = useRef(new Map<DialogSportFilter, HTMLButtonElement>());
  const { currentSectionMap, currentSectionKeys, allDashboardKeys } = useMemo(() => {
    const map = new Map<string, string>();
    const currentKeys = new Set<string>();
    const allKeys = new Set<string>();
    const sourceCurrent = currentSectionWidgets ?? existingWidgets;
    for (const widget of sourceCurrent) {
      const sig = widgetPickerSignature(widget);
      if (!map.has(sig)) map.set(sig, widget.id);
      currentKeys.add(sig);
      allKeys.add(sig);
    }
    for (const widget of existingWidgets) {
      allKeys.add(widgetPickerSignature(widget));
    }
    return {
      currentSectionMap: map,
      currentSectionKeys: currentKeys,
      allDashboardKeys: allKeys,
    };
  }, [currentSectionWidgets, existingWidgets]);

  const availableCandidates = useMemo(
    () =>
      HOME_WORKBENCH_WIDGET_CATALOG.filter((candidate) => {
        if (
          !candidate.columns.includes(column) ||
          candidate.type === "preset_weekly_load"
        ) {
          return false;
        }
        if (dialogSportFilter === "all") return true;
        return candidate.relevantSports?.includes(dialogSportFilter) ?? false;
      }),
    [column, dialogSportFilter],
  );

  const groupedCandidates = useMemo(() => {
    const groups: Array<{
      category: (typeof CATEGORY_ORDER)[number];
      items: typeof availableCandidates;
    }> = [];
    for (const category of CATEGORY_ORDER) {
      const items = availableCandidates.filter(
        (candidate) => candidate.category === category,
      );
      if (items.length > 0) groups.push({ category, items });
    }
    return groups;
  }, [availableCandidates]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setDialogSportFilter("all");
    }
    onOpenChange(nextOpen);
  };

  const handleSportFilterChange = (nextValue: string) => {
    const nextFilter = nextValue as DialogSportFilter;
    setDialogSportFilter(nextFilter);
    const tabEl = tabRefs.current.get(nextFilter);
    if (tabEl && typeof tabEl.scrollIntoView === "function") {
      const reduceMotion =
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      tabEl.scrollIntoView({
        block: "nearest",
        inline: "nearest",
        behavior: reduceMotion ? "auto" : "smooth",
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={false}
        showFallbackTitle={false}
        className="z-[60] flex max-h-[82dvh] max-w-2xl flex-col gap-3 overflow-hidden rounded-t-overlay px-5 pt-3 pb-safe pc:rounded-popover pc:p-4"
      >
        <div
          aria-hidden="true"
          data-slot="compact-sheet-handle"
          className="mx-auto mb-1 h-1 w-9 shrink-0 rounded-full bg-muted-foreground/25 pc:hidden"
        />
        <DialogHeader className="shrink-0 gap-2 text-left pc:p-0">
          <div className="flex items-center justify-between gap-3">
            <DialogTitle className="min-w-0 truncate text-body font-medium leading-snug text-muted-foreground pc:text-base pc:font-semibold pc:text-foreground">
              {zh ? "添加指标" : "Add Metric"}
            </DialogTitle>
            <DialogClose asChild>
              <button
                type="button"
                data-slot="dialog-close"
                aria-label={tShared("close")}
                className="tap-feedback grid size-8 shrink-0 place-items-center rounded-control text-muted-foreground ring-offset-background transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <HugeIcon icon={Cancel01Icon} className="size-4" aria-hidden="true" />
              </button>
            </DialogClose>
          </div>
          <DialogDescription className="text-left text-caption leading-relaxed text-muted-foreground">
            {zh
              ? "可按运动类型筛选指标；选择跑步、骑行或游泳后添加的汇总/趋势卡将自动按该运动过滤数据。"
              : "Filter metrics by sport. Weekly and trend widgets added under Running, Cycling, or Swimming automatically scope data to that sport."}
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={dialogSportFilter}
          onValueChange={handleSportFilterChange}
          className="min-w-0 shrink-0"
        >
          <div
            data-widget-picker-sport-tabs-scroller="true"
            className="min-w-0 touch-pan-x overflow-x-auto overscroll-x-contain [scrollbar-width:none] [-webkit-overflow-scrolling:touch] [&::-webkit-scrollbar]:hidden"
          >
            <TabsList
              aria-label={zh ? "按运动类型筛选指标" : "Filter metrics by sport"}
              className="inline-flex h-9 w-max min-w-full flex-nowrap items-center justify-start gap-1 rounded-control bg-surface p-1 text-muted-foreground"
            >
              {DIALOG_SPORT_FILTERS.map((filter) => (
                <TabsTrigger
                  key={filter.id}
                  ref={(node) => {
                    if (node) tabRefs.current.set(filter.id, node);
                    else tabRefs.current.delete(filter.id);
                  }}
                  value={filter.id}
                  className="h-7 shrink-0 whitespace-nowrap rounded-compact px-3 text-caption font-medium text-muted-foreground data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-card"
                >
                  {zh ? filter.zh : filter.en}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </Tabs>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-y-contain pb-4 pr-1 pt-1">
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
                  const speedScopedKey = resolveSportScopedSpeedKey(
                    candidate.metricKey,
                    effectiveSport,
                  );
                  const baseLabel = speedScopedKey
                    ? resolveHomeWidgetLabel(speedScopedKey, tWidgets, zh)
                    : candidate.metricKey === "cs" && effectiveSport === "SWIM"
                      ? zh
                        ? "临界泳速 CSS"
                        : "CSS"
                      : resolveHomeWidgetLabel(candidate.metricKey, tWidgets, zh);
                  const needsPrefix =
                    Boolean(sportPrefix) &&
                    !speedScopedKey &&
                    !baseLabel.startsWith(sportPrefix.trim()) &&
                    candidate.type !== "sport_zones";
                  const displayLabel = needsPrefix
                    ? `${sportPrefix}${baseLabel}`
                    : baseLabel;
                  const candidateSignature = widgetPickerSignature({
                    type: candidate.type,
                    metricKey: candidate.metricKey,
                    sportType: effectiveSport,
                  });
                  const itemState = resolveWidgetPickerItemState(
                    candidateSignature,
                    currentSectionKeys,
                    allDashboardKeys,
                  );
                  const existingInCurrentId = currentSectionMap.get(candidateSignature);
                  const isInCurrentSection = itemState === "in_current_section";
                  const isInOtherSection = itemState === "in_other_section";
                  return (
                    <button
                      key={`${candidate.type}:${candidate.metricKey}:${candidate.sportType ?? "all"}`}
                      type="button"
                      data-picker-state={itemState}
                      aria-pressed={isInCurrentSection}
                      onClick={() => {
                        if (isInCurrentSection && existingInCurrentId && onRemoveWidget) {
                          onRemoveWidget(existingInCurrentId);
                          handleOpenChange(false);
                          return;
                        }
                        onSelectWidget({
                          type: candidate.type,
                          metricKey: candidate.metricKey,
                          span:
                            column === "right"
                              ? 1
                              : normalizeHomeWidgetSpan(candidate.defaultSpan),
                          sportType: effectiveSport,
                        });
                        handleOpenChange(false);
                      }}
                      className={
                        isInCurrentSection
                          ? "flex min-h-10 items-center justify-between gap-2 rounded-control bg-brand-soft/60 px-3 py-2 text-left text-caption font-medium text-foreground ring-1 ring-inset ring-brand/30 transition-colors hover:bg-brand-soft"
                          : isInOtherSection
                            ? "flex min-h-10 items-center justify-between gap-2 rounded-control bg-muted/60 px-3 py-2 text-left text-caption font-medium text-foreground ring-1 ring-inset ring-border/60 transition-colors hover:bg-muted"
                            : "flex min-h-10 items-center justify-between gap-2 rounded-control bg-surface px-3 py-2 text-left text-caption font-medium text-foreground transition-colors hover:bg-muted"
                      }
                    >
                      <span className="truncate">{displayLabel}</span>
                      {isInCurrentSection ? (
                        <span className="inline-flex shrink-0 items-center gap-1 text-caption font-medium text-brand-text">
                          <HugeIcon
                            icon={Tick02Icon}
                            className="size-3.5 shrink-0"
                            aria-hidden="true"
                          />
                          <span>{zh ? "本组已添加" : "In section"}</span>
                        </span>
                      ) : isInOtherSection ? (
                        <span className="inline-flex shrink-0 items-center gap-1 text-caption font-medium text-muted-foreground">
                          <HugeIcon
                            icon={Add01Icon}
                            className="size-3.5 shrink-0"
                            aria-hidden="true"
                          />
                          <span>{zh ? "其他分组" : "Elsewhere"}</span>
                        </span>
                      ) : (
                        <HugeIcon icon={Add01Icon}
                          className="size-3.5 shrink-0 text-muted-foreground"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
