"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dayjs from "dayjs";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ArrowDown01Icon,
  ArrowLeft02Icon,
  ArrowRight01Icon,
  ArrowRight02Icon,
  Calendar03Icon,
  Clock01Icon,
  Loading03Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale } from "next-intl";
import { toast } from "sonner";
import {
  getPlanTemplate,
  listPlanTemplates,
  type PlanTemplateCard,
  type PlanTemplateDetail,
  type RunPlanTemplateGoal,
} from "@/api/plan-templates";
import { executeIdempotentTemplateImport } from "@/lib/plan-write-attempt";
import { useCoachPanel } from "@/components/coach-panel/CoachPanelProvider";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import { formatWorkoutDuration } from "@/lib/workout-display-utils";
import { previewMetricsFromStructure } from "@shared/plan-share";
import {
  buildTemplatePreviewPlanWorkout,
  formatTemplateWeekTitle,
  projectTemplateWorkoutDate,
} from "./plan-template-dialog-model";
import { TemplateWorkoutInspector } from "./template-workout-inspector";

const GOAL_TABS: ReadonlyArray<{
  goal: RunPlanTemplateGoal;
  zh: string;
  en: string;
}> = [
  { goal: "5K", zh: "5K", en: "5K" },
  { goal: "10K", zh: "10K", en: "10K" },
  { goal: "HALF_MARATHON", zh: "半马 21.1K", en: "Half Marathon" },
  { goal: "MARATHON", zh: "全马 42.2K", en: "Marathon" },
];

const WEEKDAYS = [
  { day: 1, zh: "周一", en: "Mon" },
  { day: 2, zh: "周二", en: "Tue" },
  { day: 3, zh: "周三", en: "Wed" },
  { day: 4, zh: "周四", en: "Thu" },
  { day: 5, zh: "周五", en: "Fri" },
  { day: 6, zh: "周六", en: "Sat" },
  { day: 7, zh: "周日", en: "Sun" },
] as const;

function defaultWeekdaysForCount(count: number): number[] {
  if (count <= 3) return [2, 4, 7];
  if (count === 4) return [2, 4, 6, 7];
  if (count === 5) return [1, 2, 4, 6, 7];
  return [1, 2, 3, 4, 6, 7].slice(0, Math.min(7, count));
}

function nextMondayYmd(): string {
  const today = dayjs();
  const isoDay = today.day() === 0 ? 7 : today.day();
  const daysUntilNextMonday = 8 - isoDay;
  return today.add(daysUntilNextMonday, "day").format("YYYY-MM-DD");
}

function formatProjectedShortDate(
  ymd: string | null,
  locale: string,
): string | null {
  if (!ymd) return null;
  const parsed = dayjs(ymd);
  if (!parsed.isValid()) return null;
  return new Intl.DateTimeFormat(locale, {
    month: "numeric",
    day: "numeric",
    weekday: "short",
  }).format(parsed.toDate());
}

function TemplatePreviewSkeleton() {
  return (
    <div data-template-skeleton className="space-y-4" aria-busy="true">
      <div className="grid grid-cols-1 gap-3 rounded-card bg-surface p-4 tablet:grid-cols-3">
        {[1, 2, 3].map((idx) => (
          <div key={idx} className="space-y-2">
            <div className="h-4 w-20 animate-pulse rounded-control bg-muted" />
            <div className="h-9 w-full animate-pulse rounded-control bg-card" />
          </div>
        ))}
      </div>
      {[1, 2].map((idx) => (
        <div key={idx} className="space-y-3 rounded-card bg-surface p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="h-5 w-36 animate-pulse rounded-control bg-muted" />
            <div className="h-4 w-16 animate-pulse rounded-control bg-muted" />
          </div>
          <div className="grid grid-cols-1 gap-2 @min-[38rem]/template-dialog:grid-cols-2">
            {[1, 2].map((card) => (
              <div
                key={card}
                className="h-20 animate-pulse rounded-control bg-card p-3"
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function TemplateListSkeleton() {
  return (
    <div data-template-list-skeleton className="space-y-3" aria-busy="true">
      {[1, 2, 3].map((idx) => (
        <div
          key={idx}
          className="h-24 animate-pulse rounded-card bg-surface p-4"
        />
      ))}
    </div>
  );
}

export function PlanTemplateLibraryDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const isMobile = useIsMobile();
  const queryClient = useQueryClient();
  const coachPanel = useCoachPanel();

  const [goal, setGoal] = useState<RunPlanTemplateGoal>("5K");
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [selectedCard, setSelectedCard] = useState<PlanTemplateCard | null>(
    null,
  );
  const [variantId, setVariantId] = useState<string | undefined>(undefined);
  const [startDate, setStartDate] = useState<string>(() => nextMondayYmd());
  const [selectedDays, setSelectedDays] = useState<number[]>([2, 4, 7]);
  const [weekdaysOpen, setWeekdaysOpen] = useState(false);
  const [retainedTemplate, setRetainedTemplate] =
    useState<PlanTemplateDetail | null>(null);
  const [activeWorkoutKey, setActiveWorkoutKey] = useState<string | null>(null);

  const bodyScrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollEdge, setScrollEdge] = useState({ top: false, bottom: false });

  const syncScrollEdge = useCallback((el: HTMLElement | null) => {
    if (!el) {
      setScrollEdge((prev) =>
        prev.top || prev.bottom ? { top: false, bottom: false } : prev,
      );
      return;
    }
    const top = el.scrollTop > 2;
    const bottom = el.scrollHeight - el.clientHeight - el.scrollTop > 2;
    setScrollEdge((prev) =>
      prev.top === top && prev.bottom === bottom ? prev : { top, bottom },
    );
  }, []);

  useEffect(() => {
    if (!open) {
      setSelectedSlug(null);
      setSelectedCard(null);
      setVariantId(undefined);
      setWeekdaysOpen(false);
      setActiveWorkoutKey(null);
      setRetainedTemplate(null);
    }
  }, [open]);

  const listQuery = useQuery({
    queryKey: ["plan-templates-dialog-list", goal, locale],
    queryFn: () => listPlanTemplates(goal, locale),
    enabled: open && selectedSlug === null,
    staleTime: 5 * 60 * 1000,
    placeholderData: keepPreviousData,
  });

  const detailQuery = useQuery({
    queryKey: queryKeys.plans.template(selectedSlug ?? "", locale, variantId),
    queryFn: () => getPlanTemplate(selectedSlug!, locale, variantId),
    enabled: open && Boolean(selectedSlug),
    placeholderData: keepPreviousData,
  });

  useEffect(() => {
    if (detailQuery.data?.template) {
      setRetainedTemplate(detailQuery.data.template);
    }
  }, [detailQuery.data?.template]);

  const template = detailQuery.data?.template ?? retainedTemplate;
  const isTemplateUpdating =
    Boolean(selectedSlug) &&
    Boolean(template) &&
    (detailQuery.isFetching ||
      detailQuery.isPlaceholderData ||
      template?.slug !== selectedSlug);
  const isListUpdating =
    !selectedSlug &&
    (listQuery.data?.templates.length ?? 0) > 0 &&
    (listQuery.isFetching || listQuery.isPlaceholderData);

  const requiredDays =
    (template?.slug === selectedSlug
      ? template?.trainingDaysPerWeek
      : selectedCard?.trainingDaysPerWeek) ??
    template?.trainingDaysPerWeek ??
    3;

  useEffect(() => {
    if (template && template.slug === selectedSlug) {
      setSelectedDays((prev) =>
        prev.length === template.trainingDaysPerWeek
          ? prev
          : defaultWeekdaysForCount(template.trainingDaysPerWeek),
      );
    }
  }, [selectedSlug, template]);

  useEffect(() => {
    const el = bodyScrollRef.current;
    syncScrollEdge(el);
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => syncScrollEdge(el));
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, [
    open,
    selectedSlug,
    template?.variantId,
    template?.weeks.length,
    listQuery.data?.templates.length,
    syncScrollEdge,
  ]);

  const importMutation = useMutation({
    mutationFn: async () => {
      if (!selectedSlug || !template) throw new Error("No template selected");
      const sortedDays = [...selectedDays].sort((a, b) => a - b);
      try {
        return await executeIdempotentTemplateImport({
          slug: selectedSlug,
          startDate,
          preferredWeekdays: sortedDays,
          locale,
          variantId,
          longRunWeekday: Math.max(...sortedDays),
        });
      } catch (err) {
        if (
          err instanceof Error &&
          err.message === "PLAN_TEMPLATE_PREVIEW_UNAVAILABLE"
        ) {
          throw new Error(
            zh ? "无法生成模板预览，请稍后重试" : "Failed to preview template",
          );
        }
        throw err;
      }
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.plans.active() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.plans.list() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.home.v2() }),
        queryClient.invalidateQueries({ queryKey: ["scheduled-workouts"] }),
      ]);
      toast.success(
        zh
          ? `已将「${template?.title ?? "模板"}」追加导入到你的训练计划`
          : `Appended "${template?.title ?? "template"}" to your training plan`,
      );
      onOpenChange(false);
    },
    onError: (err) => {
      toast.error(
        err instanceof Error
          ? err.message
          : zh
            ? "导入失败，请稍后重试"
            : "Import failed, please try again",
      );
    },
  });

  const toggleWeekday = (day: number) => {
    setSelectedDays((prev) => {
      if (prev.includes(day)) {
        return prev.filter((d) => d !== day);
      }
      if (prev.length >= requiredDays) {
        return [...prev.slice(1), day].sort((a, b) => a - b);
      }
      return [...prev, day].sort((a, b) => a - b);
    });
  };

  const handleOpenTemplate = (item: PlanTemplateCard) => {
    setSelectedSlug(item.slug);
    setSelectedCard(item);
    setVariantId(undefined);
    setWeekdaysOpen(false);
    setActiveWorkoutKey(null);
    setSelectedDays(defaultWeekdaysForCount(item.trainingDaysPerWeek));
    if (bodyScrollRef.current) bodyScrollRef.current.scrollTop = 0;
  };

  const handleBackToList = () => {
    setWeekdaysOpen(false);
    setActiveWorkoutKey(null);
    setSelectedSlug(null);
    setSelectedCard(null);
    setVariantId(undefined);
    if (bodyScrollRef.current) bodyScrollRef.current.scrollTop = 0;
  };

  const handleCustomizeWithAi = () => {
    if (!template) return;
    onOpenChange(false);
    coachPanel?.openWithPrompt({
      prompt: zh
        ? `我想参考官方模板「${template.title}」（${template.periodWeeks} 周，每周 ${template.trainingDaysPerWeek} 练），计划从 ${startDate} 开始。请结合我最近的体能与负荷状态，帮我评估是否合适并制定本周余下与下周的定制课表。`
        : `I'd like to use the "${template.title}" template (${template.periodWeeks} weeks, ${template.trainingDaysPerWeek} days/week) starting ${startDate}. Please evaluate it against my current fitness/load and tailor the upcoming two weeks.`,
    });
  };

  const templates = listQuery.data?.templates ?? [];
  const daysValid = selectedDays.length === requiredDays;
  const selectedWeekdayLabels = useMemo(
    () =>
      WEEKDAYS.filter((wd) => selectedDays.includes(wd.day)).map((wd) =>
        zh ? wd.zh : wd.en,
      ),
    [selectedDays, zh],
  );

  const activeTemplateTitle =
    (template?.slug === selectedSlug ? template?.title : selectedCard?.title) ??
    template?.title ??
    selectedCard?.title ??
    (zh ? "加载模板中..." : "Loading template...");

  const activeVariantWeeks = useMemo(() => {
    if (!template) return selectedCard?.periodWeeks;
    if (variantId) {
      const matched = template.availableVariants.find(
        (v) => v.id === variantId,
      );
      if (matched) return matched.periodWeeks;
    }
    return template.slug === selectedSlug
      ? template.periodWeeks
      : (selectedCard?.periodWeeks ?? template.periodWeeks);
  }, [selectedCard?.periodWeeks, selectedSlug, template, variantId]);

  const activeMobileWorkout = useMemo(() => {
    if (!isMobile || !activeWorkoutKey || !template) return null;
    for (const week of template.weeks) {
      for (const wo of week.workouts) {
        if (`${week.weekIndex}:${wo.semanticId}` === activeWorkoutKey) {
          const projectedDate = projectTemplateWorkoutDate(
            startDate,
            week.weekIndex,
            wo.slotIndex,
            selectedDays,
          );
          return {
            workout: wo,
            projectedDate,
            planWorkout: buildTemplatePreviewPlanWorkout(
              template,
              week.weekIndex,
              wo,
              projectedDate,
            ),
          };
        }
      }
    }
    return null;
  }, [activeWorkoutKey, isMobile, selectedDays, startDate, template]);

  const hasMultipleVariants = (template?.availableVariants.length ?? 0) > 1;
  const activeVariantId = variantId ?? template?.variantId ?? "";

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          desktopLayout="workspace"
          showFallbackTitle={false}
          className="@container/template-dialog flex max-h-[85vh] w-full max-w-3xl pc:max-w-3xl flex-col gap-0 overflow-hidden p-0 pc:p-0"
        >
          {/* Sticky Header */}
          <div
            data-template-dialog-header
            className={cn(
              "relative z-10 shrink-0 bg-popover px-6 pt-5 pb-4 transition-shadow duration-150",
              scrollEdge.top &&
                "shadow-[0_4px_12px_-4px_hsl(var(--black)/0.12)] dark:shadow-[0_4px_12px_-4px_hsl(var(--black)/0.4)]",
            )}
          >
            {selectedSlug ? (
              <div className="flex items-center gap-2 pr-10">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-compact"
                  aria-label={zh ? "返回模板列表" : "Back to templates"}
                  onClick={handleBackToList}
                >
                  <HugeIcon icon={ArrowLeft02Icon} className="size-4" aria-hidden="true" />
                </Button>
                <div className="min-w-0 flex-1">
                  <DialogTitle className="truncate text-title font-semibold text-foreground">
                    {activeTemplateTitle}
                  </DialogTitle>
                  <DialogDescription className="mt-1 text-caption text-muted-foreground">
                    {activeVariantWeeks
                      ? zh
                        ? `${activeVariantWeeks} 周 · 每周 ${requiredDays} 练 · 追加导入不会覆盖已有课次`
                        : `${activeVariantWeeks} weeks · ${requiredDays} days/week · Appends without overwriting existing workouts`
                      : ""}
                  </DialogDescription>
                </div>
              </div>
            ) : (
              <div className="pr-10">
                <DialogTitle className="text-title font-semibold text-foreground">
                  {zh ? "训练计划模板库" : "Plan Templates"}
                </DialogTitle>
                <DialogDescription className="mt-1 text-caption text-muted-foreground">
                  {zh
                    ? "在弹窗内完成浏览、预览周课表并一键追加导入到你的唯一主计划。"
                    : "Browse, preview weekly schedules, and append directly to your primary plan."}
                </DialogDescription>
              </div>
            )}

            {!selectedSlug ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {GOAL_TABS.map((tab) => {
                  const active = goal === tab.goal;
                  return (
                    <button
                      key={tab.goal}
                      type="button"
                      onClick={() => setGoal(tab.goal)}
                      className={cn(
                        "h-8 rounded-control px-3 text-caption font-medium transition-colors",
                        active
                          ? "bg-primary text-primary-foreground"
                          : "bg-surface text-muted-foreground hover:bg-muted hover:text-foreground",
                      )}
                    >
                      {zh ? tab.zh : tab.en}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>

          {/* Scrollable Body */}
          <div
            ref={bodyScrollRef}
            onScroll={(event) => syncScrollEdge(event.currentTarget)}
            className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-6 py-4 [scrollbar-gutter:stable]"
          >
            {!selectedSlug ? (
              listQuery.isLoading && templates.length === 0 ? (
                <TemplateListSkeleton />
              ) : templates.length === 0 ? (
                <div className="py-16 text-center text-caption text-muted-foreground">
                  {zh
                    ? "该距离下暂无可用模板"
                    : "No templates available for this distance"}
                </div>
              ) : (
                <div className="space-y-3">
                  <div
                    aria-hidden={!isListUpdating}
                    className={cn(
                      "h-1 w-full overflow-hidden rounded-full bg-muted transition-opacity duration-150",
                      isListUpdating ? "opacity-100" : "opacity-0",
                    )}
                  >
                    <div className="h-full w-1/3 animate-pulse rounded-full bg-brand" />
                  </div>
                  <div
                    className={cn(
                      "space-y-3 transition-opacity duration-150",
                      isListUpdating && "opacity-70",
                    )}
                  >
                    {templates.map((item) => (
                      <button
                        key={item.slug}
                        type="button"
                        onClick={() => handleOpenTemplate(item)}
                        className="group flex w-full items-start justify-between gap-4 rounded-card bg-surface p-4 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-body font-semibold text-foreground">
                              {item.title}
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-badge bg-muted px-2 py-1 text-caption tabular-nums text-muted-foreground">
                              <HugeIcon icon={Clock01Icon} className="size-3" aria-hidden="true" />
                              {zh
                                ? `${item.periodWeeks} 周`
                                : `${item.periodWeeks}w`}
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-badge bg-muted px-2 py-1 text-caption tabular-nums text-muted-foreground">
                              <HugeIcon icon={Calendar03Icon} className="size-3" aria-hidden="true" />
                              {zh
                                ? `每周 ${item.trainingDaysPerWeek} 练`
                                : `${item.trainingDaysPerWeek}d/wk`}
                            </span>
                          </div>
                          <p className="text-caption leading-5 text-muted-foreground">
                            {item.description}
                          </p>
                          {item.eligibility ? (
                            <p className="text-caption text-muted-foreground">
                              {zh ? "适合：" : "Best for: "}
                              {item.eligibility}
                            </p>
                          ) : null}
                        </div>
                        <HugeIcon icon={ArrowRight02Icon}
                          className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-1 group-hover:text-foreground"
                          aria-hidden="true"
                        />
                      </button>
                    ))}
                  </div>
                </div>
              )
            ) : !template && detailQuery.isLoading ? (
              <TemplatePreviewSkeleton />
            ) : !template ? (
              <div className="py-16 text-center text-caption text-muted-foreground">
                {zh ? "未能加载该模板，请稍后重试" : "Failed to load template"}
              </div>
            ) : (
              <div className="space-y-4">
                {/* Compact single-row configuration bar */}
                <div
                  data-template-config-bar=""
                  className={cn(
                    "grid grid-cols-1 gap-3 rounded-card bg-surface p-4",
                    hasMultipleVariants
                      ? "tablet:grid-cols-3"
                      : "tablet:grid-cols-2",
                  )}
                >
                  {/* Start Date */}
                  <div className="min-w-0 space-y-2">
                    <label
                      htmlFor="template-start-date"
                      className="block text-caption font-medium text-muted-foreground"
                    >
                      {zh ? "开始日期" : "Start date"}
                    </label>
                    <input
                      id="template-start-date"
                      type="date"
                      min={dayjs().format("YYYY-MM-DD")}
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="h-9 w-full rounded-control bg-card px-3 text-body tabular-nums text-foreground transition-[background-color,box-shadow] duration-150 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>

                  {/* Training Days Multi-Select Popover */}
                  <div className="min-w-0 space-y-2">
                    <span className="block text-caption font-medium text-muted-foreground">
                      {zh ? "每周训练日" : "Training days"}
                    </span>
                    <Popover
                      open={weekdaysOpen}
                      onOpenChange={setWeekdaysOpen}
                    >
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          role="combobox"
                          aria-expanded={weekdaysOpen}
                          aria-label={zh ? "每周训练日" : "Training days"}
                          data-template-weekdays-trigger=""
                          className="flex h-9 w-full min-w-0 items-center justify-between gap-2 overflow-hidden whitespace-nowrap rounded-control bg-card px-3 py-2 text-body text-foreground transition-[background-color,box-shadow] duration-150 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span
                            className={cn(
                              "min-w-0 flex-1 truncate text-left",
                              selectedWeekdayLabels.length === 0 &&
                                "text-muted-foreground",
                            )}
                          >
                            {selectedWeekdayLabels.length > 0
                              ? selectedWeekdayLabels.join(zh ? "、" : ", ")
                              : zh
                                ? "选择训练日"
                                : "Select days"}
                          </span>
                          <span className="flex shrink-0 items-center gap-2">
                            <span
                              data-template-weekdays-count=""
                              className={cn(
                                "text-caption font-medium tabular-nums",
                                daysValid
                                  ? "text-muted-foreground"
                                  : "text-destructive",
                              )}
                            >
                              {selectedDays.length}/{requiredDays}
                            </span>
                            <HugeIcon icon={ArrowDown01Icon}
                              aria-hidden="true"
                              className="size-4 shrink-0 text-muted-foreground opacity-50"
                            />
                          </span>
                        </button>
                      </PopoverTrigger>
                      <PopoverContent
                        align="start"
                        sideOffset={4}
                        data-template-weekdays-popover=""
                        className="z-[60] w-(--radix-popover-trigger-width) min-w-[200px] p-1"
                      >
                        <div className="flex flex-col gap-1">
                          {WEEKDAYS.map((wd) => {
                            const active = selectedDays.includes(wd.day);
                            const label = zh ? wd.zh : wd.en;
                            return (
                              <label
                                key={wd.day}
                                className={cn(
                                  "flex cursor-pointer select-none items-center gap-2 rounded-control px-2 py-2 text-body transition-colors hover:bg-surface",
                                  active
                                    ? "font-medium text-foreground"
                                    : "text-muted-foreground",
                                )}
                              >
                                <Checkbox
                                  checked={active}
                                  onCheckedChange={() => toggleWeekday(wd.day)}
                                  aria-label={label}
                                />
                                <span>{label}</span>
                              </label>
                            );
                          })}
                        </div>
                      </PopoverContent>
                    </Popover>
                  </div>

                  {/* Cycle Duration Select */}
                  {hasMultipleVariants ? (
                    <div className="min-w-0 space-y-2">
                      <span className="block text-caption font-medium text-muted-foreground">
                        {zh ? "周期长度" : "Cycle duration"}
                      </span>
                      <Select
                        value={activeVariantId}
                        onValueChange={(next) => {
                          setActiveWorkoutKey(null);
                          setVariantId(next);
                        }}
                      >
                        <SelectTrigger
                          size="default"
                          aria-label={zh ? "周期长度" : "Cycle duration"}
                          data-template-duration-trigger=""
                          className="h-9 w-full bg-card tabular-nums hover:bg-muted/60"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="z-[60]">
                          {template.availableVariants.map((v) => (
                            <SelectItem
                              key={v.id}
                              value={v.id}
                              className="tabular-nums"
                            >
                              {zh
                                ? `${v.periodWeeks} 周`
                                : `${v.periodWeeks} weeks`}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ) : null}
                </div>

                {/* Weekly schedule preview */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-caption font-semibold text-muted-foreground">
                      {zh
                        ? `完整周课表预览（共 ${template.weeks.length} 周）`
                        : `Full Weekly Preview (${template.weeks.length} weeks)`}
                    </h3>
                    {isTemplateUpdating ? (
                      <span
                        role="status"
                        className="inline-flex items-center gap-1 text-caption text-muted-foreground"
                      >
                        <HugeIcon icon={Loading03Icon}
                          className="size-3 animate-spin"
                          aria-hidden="true"
                        />
                        <span>
                          {zh ? "正在更新预览..." : "Updating preview..."}
                        </span>
                      </span>
                    ) : null}
                  </div>

                  {/* Thin non-shifting progress track during variant/template switches */}
                  <div
                    data-template-updating={
                      isTemplateUpdating ? "true" : "false"
                    }
                    aria-hidden={!isTemplateUpdating}
                    className={cn(
                      "h-1 w-full overflow-hidden rounded-full bg-muted transition-opacity duration-150",
                      isTemplateUpdating ? "opacity-100" : "opacity-0",
                    )}
                  >
                    <div className="h-full w-1/3 animate-pulse rounded-full bg-brand" />
                  </div>

                  <div
                    data-template-weeks-container
                    className={cn(
                      "space-y-3 transition-opacity duration-150",
                      isTemplateUpdating && "opacity-70",
                    )}
                  >
                    {template.weeks.map((week) => {
                      const weekHeading = formatTemplateWeekTitle(
                        week.weekIndex,
                        week.title,
                        zh,
                      );
                      return (
                        <div
                          key={week.weekIndex}
                          className="rounded-card bg-surface p-4"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-body font-semibold text-foreground">
                              {weekHeading}
                            </span>
                            <span className="shrink-0 text-caption tabular-nums text-muted-foreground">
                              {zh
                                ? `${week.workouts.length} 节训练`
                                : `${week.workouts.length} sessions`}
                            </span>
                          </div>
                          <div className="mt-3 grid grid-cols-1 gap-2 @min-[38rem]/template-dialog:grid-cols-2">
                            {week.workouts.map((wo) => {
                              const workoutKey = `${week.weekIndex}:${wo.semanticId}`;
                              const isCardOpen =
                                activeWorkoutKey === workoutKey;
                              const structure =
                                wo.definition.source === "STRUCTURE"
                                  ? wo.definition.structure
                                  : undefined;
                              const metrics =
                                previewMetricsFromStructure(structure);
                              const projectedDate = projectTemplateWorkoutDate(
                                startDate,
                                week.weekIndex,
                                wo.slotIndex,
                                selectedDays,
                                {
                                  scheduleVersion: template.scheduleVersion,
                                  longRunWeekday:
                                    selectedDays.length > 0
                                      ? Math.max(...selectedDays)
                                      : null,
                                },
                              );
                              const dateChip = formatProjectedShortDate(
                                projectedDate,
                                locale,
                              );
                              const durationChip = metrics.durationSeconds
                                ? formatWorkoutDuration(metrics.durationSeconds)
                                : null;

                              const cardButton = (
                                <button
                                  type="button"
                                  aria-expanded={isCardOpen}
                                  onClick={
                                    isMobile
                                      ? () => setActiveWorkoutKey(workoutKey)
                                      : undefined
                                  }
                                  className={cn(
                                    "group flex w-full items-start justify-between gap-2 rounded-control bg-card p-3 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                    isCardOpen && "bg-muted ring-2 ring-ring",
                                  )}
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="line-clamp-2 text-body font-medium leading-5 text-foreground">
                                        {wo.name}
                                      </span>
                                      {wo.quality ? (
                                        <span className="shrink-0 rounded-badge bg-warning-soft px-2 py-0 text-caption font-medium text-warning">
                                          {zh ? "重点课" : "Key"}
                                        </span>
                                      ) : null}
                                    </div>
                                    {dateChip || durationChip ? (
                                      <div className="mt-1 flex flex-wrap items-center gap-2 text-caption tabular-nums text-muted-foreground">
                                        {dateChip ? (
                                          <span>{dateChip}</span>
                                        ) : null}
                                        {dateChip && durationChip ? (
                                          <span aria-hidden="true">·</span>
                                        ) : null}
                                        {durationChip ? (
                                          <span>{durationChip}</span>
                                        ) : null}
                                      </div>
                                    ) : null}
                                    {wo.notes ? (
                                      <p className="mt-1 line-clamp-2 text-caption leading-5 text-muted-foreground">
                                        {wo.notes}
                                      </p>
                                    ) : null}
                                  </div>
                                  <HugeIcon icon={ArrowRight01Icon}
                                    className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-1 group-hover:text-foreground"
                                    aria-hidden="true"
                                  />
                                </button>
                              );

                              if (isMobile) {
                                return (
                                  <div key={wo.semanticId}>{cardButton}</div>
                                );
                              }

                              return (
                                <Popover
                                  key={wo.semanticId}
                                  open={isCardOpen}
                                  onOpenChange={(next) =>
                                    setActiveWorkoutKey(
                                      next ? workoutKey : null,
                                    )
                                  }
                                >
                                  <PopoverTrigger asChild>
                                    {cardButton}
                                  </PopoverTrigger>
                                  {isCardOpen ? (
                                    <PopoverContent
                                      animated={false}
                                      side="right"
                                      align="start"
                                      sideOffset={8}
                                      collisionPadding={16}
                                      sticky="always"
                                      data-template-workout-popover=""
                                      onClick={(event) =>
                                        event.stopPropagation()
                                      }
                                      className="z-[60] flex max-h-[min(72dvh,560px,var(--radix-popover-content-available-height))] w-[380px] max-w-[min(380px,calc(100vw-2rem))] flex-col overflow-hidden rounded-overlay bg-popover p-0 text-popover-foreground shadow-popover"
                                    >
                                      <TemplateWorkoutInspector
                                        planWorkout={buildTemplatePreviewPlanWorkout(
                                          template,
                                          week.weekIndex,
                                          wo,
                                          projectedDate,
                                        )}
                                        workout={wo}
                                        projectedDate={projectedDate}
                                        onClose={() =>
                                          setActiveWorkoutKey(null)
                                        }
                                      />
                                    </PopoverContent>
                                  ) : null}
                                </Popover>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Sticky Footer */}
          {selectedSlug && template ? (
            <div
              data-template-dialog-footer
              className={cn(
                "relative z-10 flex shrink-0 flex-wrap items-center justify-between gap-2 bg-popover px-6 py-4 transition-shadow duration-150",
                scrollEdge.bottom &&
                  "shadow-[0_-6px_14px_-6px_hsl(var(--black)/0.14)] dark:shadow-[0_-6px_14px_-6px_hsl(var(--black)/0.42)]",
              )}
            >
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="font-medium dark:hover:bg-surface-pressed"
                onClick={handleCustomizeWithAi}
              >
                {zh
                  ? "交由 Trainingload AI 定制"
                  : "Customize with Trainingload AI"}
              </Button>
              <Button
                type="button"
                variant="default"
                size="sm"
                disabled={
                  !daysValid ||
                  importMutation.isPending ||
                  isTemplateUpdating ||
                  template.slug !== selectedSlug
                }
                className="gap-2 font-medium"
                onClick={() => importMutation.mutate()}
              >
                {importMutation.isPending ? (
                  <HugeIcon icon={Loading03Icon}
                    className="size-4 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <HugeIcon icon={Tick02Icon} className="size-4" aria-hidden="true" />
                )}
                <span>
                  {importMutation.isPending
                    ? zh
                      ? "正在导入..."
                      : "Importing..."
                    : zh
                      ? "直接导入到我的计划"
                      : "Import to My Plan"}
                </span>
              </Button>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Mobile bottom sheet for workout inspection */}
      {isMobile ? (
        <Sheet
          open={Boolean(activeMobileWorkout)}
          onOpenChange={(next) => {
            if (!next) setActiveWorkoutKey(null);
          }}
        >
          <SheetContent
            side="bottom"
            className="z-[60] flex max-h-[82dvh] flex-col overflow-hidden rounded-t-overlay bg-popover p-0 text-popover-foreground shadow-popover"
          >
            <SheetTitle className="sr-only">
              {activeMobileWorkout?.workout.name ?? ""}
            </SheetTitle>
            {activeMobileWorkout ? (
              <TemplateWorkoutInspector
                planWorkout={activeMobileWorkout.planWorkout}
                workout={activeMobileWorkout.workout}
                projectedDate={activeMobileWorkout.projectedDate}
                onClose={() => setActiveWorkoutKey(null)}
                showCloseButton={false}
              />
            ) : null}
          </SheetContent>
        </Sheet>
      ) : null}
    </>
  );
}
