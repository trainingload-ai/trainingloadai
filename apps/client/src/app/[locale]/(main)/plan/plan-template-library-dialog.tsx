"use client";

import { useEffect, useState } from "react";
import dayjs from "dayjs";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  Clock,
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
  type RunPlanTemplateGoal,
} from "@/api/plan-templates";
import { useCoachPanel } from "@/components/coach-panel/CoachPanelProvider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";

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
  const [variantId, setVariantId] = useState<string | undefined>(undefined);
  const [startDate, setStartDate] = useState<string>(() => nextMondayYmd());
  const [selectedDays, setSelectedDays] = useState<number[]>([2, 4, 7]);

  useEffect(() => {
    if (!open) {
      setSelectedSlug(null);
      setVariantId(undefined);
    }
  }, [open]);

  const listQuery = useQuery({
    queryKey: ["plan-templates-dialog-list", goal, locale],
    queryFn: () => listPlanTemplates(goal, locale),
    enabled: open && selectedSlug === null,
    staleTime: 5 * 60 * 1000,
  });

  const detailQuery = useQuery({
    queryKey: queryKeys.plans.template(selectedSlug ?? "", locale, variantId),
    queryFn: () => getPlanTemplate(selectedSlug!, locale, variantId),
    enabled: open && Boolean(selectedSlug),
  });

  const template = detailQuery.data?.template;
  const requiredDays = template?.trainingDaysPerWeek ?? 3;

  useEffect(() => {
    if (template) {
      setSelectedDays(defaultWeekdaysForCount(template.trainingDaysPerWeek));
    }
  }, [template?.slug, template?.trainingDaysPerWeek]);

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
        throw new Error(zh ? "无法生成模板预览，请稍后重试" : "Failed to preview template");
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
    setVariantId(undefined);
    setSelectedDays(defaultWeekdaysForCount(item.trainingDaysPerWeek));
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] max-w-3xl flex-col overflow-hidden p-0">
        {/* Fixed Header */}
        <DialogHeader className="shrink-0 px-5 pt-5 pb-4">
          {selectedSlug ? (
            <div className="flex items-center gap-2 pr-8">
              <Button
                type="button"
                variant="ghost"
                size="icon-compact"
                aria-label={zh ? "返回模板列表" : "Back to templates"}
                onClick={() => {
                  setSelectedSlug(null);
                  setVariantId(undefined);
                }}
              >
                <ArrowLeft className="size-4" />
              </Button>
              <div className="min-w-0 flex-1">
                <DialogTitle className="truncate text-title">
                  {template?.title ?? (zh ? "加载模板中..." : "Loading template...")}
                </DialogTitle>
                <DialogDescription className="mt-1 text-caption">
                  {template
                    ? zh
                      ? `${template.periodWeeks} 周 · 每周 ${template.trainingDaysPerWeek} 练 · 追加导入不会覆盖已有课次`
                      : `${template.periodWeeks} weeks · ${template.trainingDaysPerWeek} days/week · Appends without overwriting existing workouts`
                    : ""}
                </DialogDescription>
              </div>
            </div>
          ) : (
            <div className="pr-8">
              <DialogTitle className="text-title">
                {zh ? "训练计划模板库" : "Plan Templates"}
              </DialogTitle>
              <DialogDescription className="mt-1 text-caption">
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
        </DialogHeader>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-5 py-4">
          {!selectedSlug ? (
            listQuery.isLoading ? (
              <div className="flex items-center justify-center py-16 text-muted-foreground">
                <LoaderCircle className="size-5 animate-spin" />
              </div>
            ) : templates.length === 0 ? (
              <div className="py-16 text-center text-caption text-muted-foreground">
                {zh ? "该距离下暂无可用模板" : "No templates available for this distance"}
              </div>
            ) : (
              <div className="space-y-3">
                {templates.map((item) => (
                  <button
                    key={item.slug}
                    type="button"
                    onClick={() => handleOpenTemplate(item)}
                    className="group flex w-full items-start justify-between gap-4 rounded-card bg-surface p-4 text-left transition-colors hover:bg-muted"
                  >
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-body font-semibold text-foreground">
                          {item.title}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-badge bg-muted px-2 py-1 text-caption tabular-nums text-muted-foreground">
                          <Clock className="size-3" aria-hidden />
                          {zh ? `${item.periodWeeks} 周` : `${item.periodWeeks}w`}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-badge bg-muted px-2 py-1 text-caption tabular-nums text-muted-foreground">
                          <Calendar className="size-3" aria-hidden />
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
                      className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                      aria-hidden
                    />
                  </button>
                ))}
              </div>
            )
          ) : detailQuery.isLoading || !template ? (
            <div className="flex items-center justify-center py-16 text-muted-foreground">
              <LoaderCircle className="size-5 animate-spin" />
            </div>
          ) : (
            <div className="space-y-4">
              {/* Configuration bar */}
              <div className="grid gap-4 rounded-surface bg-surface p-4 sm:grid-cols-2">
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
                            onClick={() => setVariantId(v.id)}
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
                <h3 className="text-caption font-semibold text-muted-foreground">
                  {zh
                    ? `完整周课表预览（共 ${template.weeks.length} 周）`
                    : `Full Weekly Preview (${template.weeks.length} weeks)`}
                </h3>
                <div className="space-y-3">
                  {template.weeks.map((week) => (
                    <div
                      key={week.weekIndex}
                      className="rounded-card bg-surface p-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-body font-semibold text-foreground">
                          {zh ? `第 ${week.weekIndex} 周` : `Week ${week.weekIndex}`}
                          {week.title ? ` · ${week.title}` : ""}
                        </span>
                        <span className="text-caption tabular-nums text-muted-foreground">
                          {zh
                            ? `${week.workouts.length} 节训练`
                            : `${week.workouts.length} sessions`}
                        </span>
                      </div>
                      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {week.workouts.map((wo) => (
                          <div
                            key={wo.semanticId}
                            className="rounded-control bg-card px-3 py-2 text-caption"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-medium text-foreground">
                                {wo.name}
                              </span>
                              {wo.quality ? (
                                <span className="shrink-0 rounded-badge bg-warning-soft px-2 py-1 text-caption font-medium text-warning">
                                  {zh ? "重点课" : "Key"}
                                </span>
                              ) : null}
                            </div>
                            {wo.notes ? (
                              <p className="mt-1 line-clamp-1 text-caption text-muted-foreground">
                                {wo.notes}
                              </p>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Fixed Footer (Step 2 only) */}
        {selectedSlug && template ? (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 bg-surface px-5 py-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 text-caption"
              onClick={handleCustomizeWithAi}
            >
              {zh ? "交由 Trainingload AI 定制" : "Customize with Trainingload AI"}
            </Button>
            <Button
              type="button"
              variant="default"
              size="sm"
              disabled={!daysValid || importMutation.isPending}
              className="h-9 gap-2 px-4 text-caption font-medium"
              onClick={() => importMutation.mutate()}
            >
              {importMutation.isPending ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Check className="size-4" />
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
