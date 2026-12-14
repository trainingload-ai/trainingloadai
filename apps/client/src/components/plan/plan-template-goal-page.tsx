"use client";

import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft02Icon,
  ArrowRight02Icon,
  CheckmarkCircle02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import {
  getPlanTemplateRecommendation,
  listPlanTemplates,
  type RunPlanTemplateGoal,
} from "@/api/plan-templates";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { queryKeys } from "@/lib/query-keys";
import { PlanTemplateCoachReminder } from "@/components/plan/plan-template-coach-reminder";

export function PlanTemplateGoalPage({ goal }: { goal: RunPlanTemplateGoal }) {
  const locale = useLocale();
  const t = useTranslations("PlanTemplateDetail");
  const zh = locale.startsWith("zh");
  const templates = useQuery({
    queryKey: queryKeys.plans.templates(goal, locale),
    queryFn: () => listPlanTemplates(goal, locale),
  });
  const recommendation = useQuery({
    queryKey: queryKeys.plans.templateRecommendation(goal),
    queryFn: () => getPlanTemplateRecommendation(goal),
  });
  const recommendedSlug = recommendation.data?.recommendation?.slug;
  const displayGoal = t(`goal.${goal}`);
  const hasPersonalizedPaces =
    recommendation.data?.capability?.state === "AVAILABLE" &&
    recommendation.data.capability.source !== "PUBLIC_EXAMPLE";

  return (
    <main className="mx-auto w-full max-w-6xl space-y-8 pb-12">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-3 tablet:hidden">
          <Link href="/plans/templates">
            <HugeIcon icon={ArrowLeft02Icon} className="mr-2 size-4" />
            {locale.startsWith("zh")
              ? "返回官方训练"
              : "Back to official training"}
          </Link>
        </Button>
        <div className="mt-5 max-w-3xl tablet:mt-0">
          <p className="text-body font-semibold text-brand-text">
            {t("officialTraining")} · {displayGoal}
          </p>
          <h1 className="mt-2 text-display font-semibold tracking-tight">
            {zh
              ? `选择适合你的 ${displayGoal} 计划`
              : `Choose the right ${displayGoal} plan for you`}
          </h1>
          <p className="mt-4 text-muted-foreground">
            {goal === "5K"
              ? zh
                ? "三个计划均为冻结的结构化训练计划。预览不使用 AI；AI 教练只读取近期跑步基线，为你标记更合适的起点。"
                : "All three are frozen, structured plans. Previewing never calls AI; the AI coach only reads your recent running baseline to mark the most suitable starting point."
              : zh
                ? "根据你的近期训练频率、训练量和长跑基础，选择适合的完赛、进阶或挑战计划。每个计划都可以先查看完整课表。"
                : "Choose a Finish, Improve or Target plan based on your recent training frequency, volume and long-run base. You can review every workout before starting."}
          </p>
        </div>
      </div>

      {templates.isLoading ? (
        <div className="grid gap-4 md:grid-cols-3">
          {Array.from({ length: 3 }, (_, item) => (
            <div
              key={item}
              className="h-72 animate-pulse rounded-xl bg-muted"
            />
          ))}
        </div>
      ) : templates.isError ? (
        <div className="rounded-card bg-destructive-soft p-4 text-body text-destructive">
          {locale.startsWith("zh")
            ? `${goal} 计划加载失败，请稍后重试。`
            : "Plans could not be loaded. Please try again."}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          {(templates.data?.templates ?? []).map((template) => {
            const recommended = template.slug === recommendedSlug;
            const eligibilityOption = recommendation.data?.options?.find(
              (option) => option.slug === template.slug,
            );
            return (
              <article
                key={template.key}
                className="flex flex-col rounded-card bg-card p-4 shadow-card"
              >
                <div className="flex min-h-7 items-center justify-between gap-3">
                  <span className="text-caption font-medium tabular-nums text-muted-foreground">
                    {template.periodWeeks}{" "}
                    {locale.startsWith("zh") ? "周" : "weeks"} ·{" "}
                    {template.trainingDaysPerWeek}×
                  </span>
                  {recommended ? (
                    <span className="rounded-badge bg-success-soft px-2 py-1 text-caption font-medium text-success">
                      {locale.startsWith("zh") ? "为你推荐" : "Recommended"}
                    </span>
                  ) : null}
                </div>
                <h2 className="mt-5 text-title font-semibold">{template.title}</h2>
                {template.publicExample ? (
                  <p
                    className={`mt-2 text-caption font-semibold ${
                      hasPersonalizedPaces ? "text-success" : "text-warning"
                    }`}
                  >
                    {hasPersonalizedPaces
                      ? t("personalizedPaceBadge")
                      : t("examplePaceBadge")}
                  </p>
                ) : null}
                <p className="mt-3 line-clamp-5 text-body leading-6 text-muted-foreground">
                  {template.description}
                </p>
                <div className="mt-5 flex gap-2 text-body">
                  <HugeIcon icon={CheckmarkCircle02Icon} className="mt-1 size-4 shrink-0 text-brand-text" />
                  <span>{template.eligibility}</span>
                </div>
                {eligibilityOption?.status !== "ELIGIBLE" ? (
                  <div className="mt-4">
                    <PlanTemplateCoachReminder
                      option={eligibilityOption}
                      variant="compact"
                    />
                  </div>
                ) : null}
                <footer className="mt-auto pt-6">
                  <Button
                    asChild
                    className="w-full"
                    variant={recommended ? "default" : "outline"}
                  >
                    <Link href={`/plans/templates/${template.slug}`}>
                      {locale.startsWith("zh")
                        ? "查看完整计划"
                        : "View full plan"}
                      <HugeIcon icon={ArrowRight02Icon} className="ml-2 size-4" />
                    </Link>
                  </Button>
                </footer>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
