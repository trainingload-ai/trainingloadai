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
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  ChevronRight,
  Clock,
  Footprints,
  LoaderCircle,
} from "lucide-react";
import { useLocale } from "next-intl";
import { toast } from "sonner";
import {
  createPlanTemplatePreview,
  getPlanTemplate,
  instantiatePlanTemplate,
  listPlanTemplates,
  type PlanTemplateCard,
  type PlanTemplateDetail,
  type RunPlanTemplateGoal,
} from "@/api/plan-templates";
import { CalendarWorkoutComparison } from "@/app/[locale]/(main)/calendar/components/CalendarWorkoutComparison";
import { useCoachPanel } from "@/components/coach-panel/CoachPanelProvider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { WorkoutRenderer } from "@/components/workout/WorkoutRenderer";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import { formatWorkoutDuration } from "@/lib/workout-display-utils";
import { workoutDefinitionStepLines } from "@shared/plan-templates/workout-step-display";
import { previewMetricsFromStructure } from "@shared/plan-share";
import {
  buildTemplatePreviewPlanWorkout,
  formatTemplateWeekTitle,
  projectTemplateWorkoutDate,
  type PlanTemplateWorkout,
} from "./plan-template-dialog-model";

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
  { day: 1, zh: "一", en: "Mon" },
  { day: 2, zh: "二", en: "Tue" },
  { day: 3, zh: "三", en: "Wed" },
  { day: 4, zh: "四", en: "Thu" },
  { day: 5, zh: "五", en: "Fri" },
  { day: 6, zh: "六", en: "Sat" },
  { day: 7, zh: "日", en: "Sun" },
] as const;

type SelectedTemplateWorkout = {
  weekIndex: number;
  weekTitle: string;
  workout: PlanTemplateWorkout;
};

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

function formatProjectedFullDate(
  ymd: string | null,
  locale: string,
): string | null {
  if (!ymd) return null;
  const parsed = dayjs(ymd);
  if (!parsed.isValid()) return null;
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(parsed.toDate());
}

function TemplatePreviewSkeleton() {
  return (
    <div data-template-skeleton className="space-y-4" aria-busy="true">
      <div className="grid gap-4 rounded-card bg-surface p-4 sm:grid-cols-2">
        <div className="space-y-2">
          <div className="h-4 w-20 animate-pulse rounded-control bg-muted" />
          <div className="h-9 w-full animate-pulse rounded-control bg-muted" />
        </div>
        <div className="space-y-2">
          <div className="h-4 w-24 animate-pulse rounded-control bg-muted" />
          <div className="h-9 w-full animate-pulse rounded-control bg-muted" />
        </div>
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
  const [retainedTemplate, setRetainedTemplate] =
    useState<PlanTemplateDetail | null>(null);
  const [selectedWorkout, setSelectedWorkout] =
    useState<SelectedTemplateWorkout | null>(null);

  const bodyScrollRef = useRef<HTMLDivElement | null>(null);
  const templateScrollTopRef = useRef<number>(0);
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
      setSelectedWorkout(null);
      setRetainedTemplate(null);
      templateScrollTopRef.current = 0;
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
    selectedWorkout,
    template?.variantId,
    template?.weeks.length,
    listQuery.data?.templates.length,
    syncScrollEdge,
  ]);

  const importMutation = useMutation({
    mutationFn: async () => {
      if (!selectedSlug || !template) throw new Error("No template selected");
      const sortedDays = [...selectedDays].sort((a, b) => a - b);
      const preview = await createPlanTemplatePreview(selectedSlug, {
        startDate,
        preferredWeekdays: sortedDays,
        locale,
        variantId,
        longRunWeekday: Math.max(...sortedDays),
      });
      if (!preview?.previewToken) {
        throw new Error(
          zh ? "无法生成模板预览，请稍后重试" : "Failed to preview template",
        );
      }
      return instantiatePlanTemplate(selectedSlug, preview.previewToken);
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
        if (prev.length <= 1) return prev;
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
    setSelectedWorkout(null);
    setSelectedDays(defaultWeekdaysForCount(item.trainingDaysPerWeek));
    templateScrollTopRef.current = 0;
    if (bodyScrollRef.current) bodyScrollRef.current.scrollTop = 0;
  };

  const handleOpenWorkout = (
    weekIndex: number,
    weekTitle: string,
    workout: PlanTemplateWorkout,
  ) => {
    templateScrollTopRef.current = bodyScrollRef.current?.scrollTop ?? 0;
    setSelectedWorkout({ weekIndex, weekTitle, workout });
    requestAnimationFrame(() => {
      if (bodyScrollRef.current) {
        bodyScrollRef.current.scrollTop = 0;
        syncScrollEdge(bodyScrollRef.current);
      }
    });
  };

  const handleBackToTemplate = () => {
    setSelectedWorkout(null);
    requestAnimationFrame(() => {
      if (bodyScrollRef.current) {
        bodyScrollRef.current.scrollTop = templateScrollTopRef.current;
        syncScrollEdge(bodyScrollRef.current);
      }
    });
  };

  const handleBackToList = () => {
    setSelectedWorkout(null);
    setSelectedSlug(null);
    setSelectedCard(null);
    setVariantId(undefined);
    templateScrollTopRef.current = 0;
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

  const activeWorkoutDetail = useMemo(() => {
    if (!selectedWorkout || !template) return null;
    const projectedDate = projectTemplateWorkoutDate(
      startDate,
      selectedWorkout.weekIndex,
      selectedWorkout.workout.slotIndex,
      selectedDays,
    );
    const planWorkout = buildTemplatePreviewPlanWorkout(
      template,
      selectedWorkout.weekIndex,
      selectedWorkout.workout,
      projectedDate,
    );
    const stepLines = workoutDefinitionStepLines(
      selectedWorkout.workout.definition,
      locale,
    );
    const hasEnduranceStructure =
      selectedWorkout.workout.definition.source === "STRUCTURE" &&
      selectedWorkout.workout.definition.structure.kind === "ENDURANCE";
    return {
      projectedDate,
      planWorkout,
      stepLines,
      hasEnduranceStructure,
    };
  }, [locale, selectedDays, selectedWorkout, startDate, template]);

  return (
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
          {selectedWorkout && activeWorkoutDetail ? (
            <div className="space-y-3 pr-10">
              <button
                type="button"
                onClick={handleBackToTemplate}
                className="inline-flex items-center gap-1 rounded-control text-caption font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
                <span>{zh ? "返回模板" : "Back to template"}</span>
              </button>
              <div className="flex items-start gap-3">
                <div className="mt-1 flex size-9 shrink-0 items-center justify-center rounded-control bg-brand-soft text-brand">
                  <Footprints className="size-4" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <DialogTitle className="text-subheading font-semibold tracking-tight text-foreground">
                      {selectedWorkout.workout.name}
                    </DialogTitle>
                    {selectedWorkout.workout.quality ? (
                      <span className="shrink-0 rounded-badge bg-warning-soft px-2 py-0 text-caption font-medium text-warning">
                        {zh ? "重点课" : "Key"}
                      </span>
                    ) : null}
                  </div>
                  <DialogDescription className="mt-1 text-caption text-muted-foreground">
                    {formatTemplateWeekTitle(
                      selectedWorkout.weekIndex,
                      selectedWorkout.weekTitle,
                      zh,
                    )}
                    {formatProjectedFullDate(
                      activeWorkoutDetail.projectedDate,
                      locale,
                    )
                      ? ` · ${formatProjectedFullDate(
                          activeWorkoutDetail.projectedDate,
                          locale,
                        )}`
                      : ""}
                  </DialogDescription>
                </div>
              </div>
            </div>
          ) : selectedSlug ? (
            <div className="flex items-center gap-2 pr-10">
              <Button
                type="button"
                variant="ghost"
                size="icon-compact"
                aria-label={zh ? "返回模板列表" : "Back to templates"}
                onClick={handleBackToList}
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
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
                      "h-9 rounded-control px-3 text-caption font-medium transition-colors",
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
                            <Clock className="size-3" aria-hidden="true" />
                            {zh ? `${item.periodWeeks} 周` : `${item.periodWeeks}w`}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-badge bg-muted px-2 py-1 text-caption tabular-nums text-muted-foreground">
                            <Calendar className="size-3" aria-hidden="true" />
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
                      <ArrowRight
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
          ) : selectedWorkout && activeWorkoutDetail ? (
            <div data-template-workout-detail className="space-y-4">
              {/* Overview comparison (reuses CalendarWorkoutComparison & CalendarWorkoutInspector styling) */}
              <div className="rounded-control bg-surface p-3">
                <CalendarWorkoutComparison
                  workout={activeWorkoutDetail.planWorkout}
                />
              </div>

              {/* Intensity guidance metrics */}
              {selectedWorkout.workout.intensityGuidance ? (
                <div className="grid grid-cols-1 gap-2 rounded-control bg-surface p-3 @min-[32rem]/template-dialog:grid-cols-2">
                  <div className="space-y-1">
                    <div className="text-caption font-medium text-muted-foreground">
                      {zh ? "建议体感强度 (RPE)" : "Target Effort (RPE)"}
                    </div>
                    <div className="text-body font-medium tabular-nums text-foreground">
                      {selectedWorkout.workout.intensityGuidance.rpe.display}
                    </div>
                  </div>
                  {selectedWorkout.workout.intensityGuidance.pace?.display ? (
                    <div className="space-y-1">
                      <div className="text-caption font-medium text-muted-foreground">
                        {zh ? "参考配速区间" : "Reference Pace"}
                      </div>
                      <div className="text-body font-medium tabular-nums text-foreground">
                        {selectedWorkout.workout.intensityGuidance.pace.display}
                        {selectedWorkout.workout.intensityGuidance.pace.zoneLabel
                          ? ` · ${selectedWorkout.workout.intensityGuidance.pace.zoneLabel}`
                          : ""}
                      </div>
                    </div>
                  ) : null}
                  {selectedWorkout.workout.intensityGuidance.talkTest ? (
                    <div className="space-y-1 @min-[32rem]/template-dialog:col-span-2">
                      <div className="text-caption font-medium text-muted-foreground">
                        {zh ? "说话测试参考" : "Talk Test"}
                      </div>
                      <div className="text-body leading-5 text-foreground/90">
                        {selectedWorkout.workout.intensityGuidance.talkTest}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Training goal & description */}
              {selectedWorkout.workout.notes ||
              selectedWorkout.workout.intensityGuidance?.summary ? (
                <div className="space-y-2">
                  <div className="text-caption font-medium text-muted-foreground">
                    {zh ? "训练目标与说明" : "Description"}
                  </div>
                  <div className="whitespace-pre-wrap rounded-control bg-surface p-3 text-body leading-relaxed text-foreground/90">
                    {selectedWorkout.workout.notes ||
                      selectedWorkout.workout.intensityGuidance?.summary}
                  </div>
                </div>
              ) : null}

              {/* Structured workout chart & step breakdown */}
              {activeWorkoutDetail.hasEnduranceStructure ||
              activeWorkoutDetail.stepLines.length > 0 ||
              selectedWorkout.workout.definition.source === "TEXT" ? (
                <div className="space-y-2">
                  <div className="text-caption font-medium text-muted-foreground">
                    {zh ? "课表结构分段" : "Workout Structure"}
                  </div>
                  {activeWorkoutDetail.hasEnduranceStructure ? (
                    <div className="rounded-control bg-surface p-3">
                      <WorkoutRenderer
                        workout={activeWorkoutDetail.planWorkout}
                        density="DETAIL"
                        chartHeight={132}
                        chartCompact
                      />
                    </div>
                  ) : null}
                  {activeWorkoutDetail.stepLines.length > 0 ? (
                    <ol className="space-y-2 rounded-control bg-surface p-3">
                      {activeWorkoutDetail.stepLines.map((line, index) => (
                        <li
                          key={`${line}-${index}`}
                          className="flex items-start gap-2 text-body leading-5 text-foreground"
                        >
                          <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-caption font-semibold tabular-nums text-muted-foreground">
                            {index + 1}
                          </span>
                          <span className="min-w-0 flex-1">{line}</span>
                        </li>
                      ))}
                    </ol>
                  ) : selectedWorkout.workout.definition.source === "TEXT" ? (
                    <WorkoutRenderer
                      workout={activeWorkoutDetail.planWorkout}
                      density="DETAIL"
                    />
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="space-y-4">
              {/* Configuration bar */}
              <div className="grid gap-4 rounded-card bg-surface p-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <label className="block text-caption font-medium text-foreground">
                    {zh ? "开始日期" : "Start date"}
                  </label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="h-9 w-full rounded-control bg-input-surface px-3 text-body tabular-nums text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-caption">
                    <span className="font-medium text-foreground">
                      {zh ? "每周训练日" : "Training days"}
                    </span>
                    <span
                      className={cn(
                        "tabular-nums text-caption",
                        daysValid ? "text-muted-foreground" : "text-destructive",
                      )}
                    >
                      {selectedDays.length}/{requiredDays}
                    </span>
                  </div>
                  <div className="grid grid-cols-7 gap-1">
                    {WEEKDAYS.map((wd) => {
                      const active = selectedDays.includes(wd.day);
                      return (
                        <button
                          key={wd.day}
                          type="button"
                          onClick={() => toggleWeekday(wd.day)}
                          className={cn(
                            "flex h-9 items-center justify-center rounded-control text-caption font-medium transition-colors",
                            active
                              ? "bg-primary text-primary-foreground"
                              : "bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
                          )}
                        >
                          {zh ? wd.zh : wd.en}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {template.availableVariants.length > 1 ? (
                  <div className="space-y-2 sm:col-span-2">
                    <span className="block text-caption font-medium text-foreground">
                      {zh ? "周期长度" : "Cycle duration"}
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {template.availableVariants.map((v) => {
                        const active =
                          (variantId ?? template.variantId) === v.id;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => {
                              setSelectedWorkout(null);
                              setVariantId(v.id);
                            }}
                            className={cn(
                              "h-9 rounded-control px-3 text-caption font-medium tabular-nums transition-colors",
                              active
                                ? "bg-primary text-primary-foreground"
                                : "bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
                            )}
                          >
                            {zh ? `${v.periodWeeks} 周` : `${v.periodWeeks} weeks`}
                          </button>
                        );
                      })}
                    </div>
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
                      <LoaderCircle
                        className="size-3 animate-spin"
                        aria-hidden="true"
                      />
                      <span>{zh ? "正在更新预览..." : "Updating preview..."}</span>
                    </span>
                  ) : null}
                </div>

                {/* Thin non-shifting progress track during variant/template switches */}
                <div
                  data-template-updating={isTemplateUpdating ? "true" : "false"}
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
                            );
                            const dateChip = formatProjectedShortDate(
                              projectedDate,
                              locale,
                            );
                            const durationChip = metrics.durationSeconds
                              ? formatWorkoutDuration(metrics.durationSeconds)
                              : null;

                            return (
                              <button
                                key={wo.semanticId}
                                type="button"
                                onClick={() =>
                                  handleOpenWorkout(
                                    week.weekIndex,
                                    week.title,
                                    wo,
                                  )
                                }
                                className="group flex w-full items-start justify-between gap-2 rounded-control bg-card p-3 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                                      {dateChip ? <span>{dateChip}</span> : null}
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
                                <ChevronRight
                                  className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-1 group-hover:text-foreground"
                                  aria-hidden="true"
                                />
                              </button>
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

        {/* Sticky Footer (Step 2 & Step 3) */}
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
              size="default"
              className="h-9 px-4 text-body font-medium dark:hover:bg-surface-pressed"
              onClick={handleCustomizeWithAi}
            >
              {zh ? "交由 Trainingload AI 定制" : "Customize with Trainingload AI"}
            </Button>
            <Button
              type="button"
              variant="default"
              size="default"
              disabled={
                !daysValid ||
                importMutation.isPending ||
                isTemplateUpdating ||
                template.slug !== selectedSlug
              }
              className="h-9 gap-2 px-4 text-body font-medium"
              onClick={() => importMutation.mutate()}
            >
              {importMutation.isPending ? (
                <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Check className="size-4" aria-hidden="true" />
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
  );
}
