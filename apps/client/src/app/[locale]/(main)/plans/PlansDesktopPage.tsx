"use client";

import { cn } from "@/lib/utils";
import { SectionHeader, sectionStackClassName } from "@/components/ui/section-header";

import { isOfficialPlanDraft } from "@shared/plan-calendar";

import { isRollingPlan } from "@/lib/rolling-plan";
import { RollingPlanCoverage } from "@/components/plan/rolling-plan-coverage";

import { useGuestAccessText } from "@deployment/managed-ui";

import dayjs from "dayjs";
import {
  ArrowRight02Icon,
  CheckmarkCircle02Icon,
  Delete02Icon,
  PauseCircleIcon,
  PlayIcon,
  Target02Icon,
  TradeUpIcon,
  ViewIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import type { ReactNode } from "react";
import { useMemo, useState } from "react";
import { Link } from "@/i18n/navigation";
import { PlanCreateLauncher } from "@/components/plan/plan-create-launcher";
import { PlanDescriptionRich } from "@/components/plan/plan-description-rich";
import { PlanExecutionAdviceCard } from "@/components/plan/PlanExecutionAdviceCard";
import { usePlansList } from "@/api/usePlans";
import {
  canActivatePlan,
  type PlanStatus,
  type TrainingPlanSummary,
} from "@/api/plans";
import { useActivatePlan, useDeletePlan } from "@/api/usePlanMutations";
import { PlanStartConversationDialog } from "@/components/plan/plan-start-conversation-dialog";
import { useTranslations } from "next-intl";
import { useSetPageTitle } from "@/hooks/useSetPageTitle";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { usePublicDemo } from "@/public-demo/public-demo-provider";

type TranslateFn = ReturnType<typeof useTranslations>;

function Panel({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <section className={className}>{children}</section>;
}

function SectionTitle({ title, action }: { title: string; action?: ReactNode }) {
  return <SectionHeader title={title} action={action} />;
}

// 获取计划状态标签
function getStatusLabel(t: TranslateFn, status: PlanStatus) {
  switch (status) {
    case "ACTIVE":
      return t("status.active");
    case "SCHEDULED":
      return t("status.scheduled");
    case "PAUSED":
      return t("status.paused");
    case "COMPLETED":
      return t("status.completed");
    case "CANCELLED":
      return t("status.cancelled");
    case "SUPERSEDED":
      return t("status.superseded");
    default:
      return t("status.draft");
  }
}

// 获取计划状态类名
function statusClassName(status: PlanStatus) {
  switch (status) {
    case "ACTIVE":
      return "bg-success-soft text-success";
    case "SCHEDULED":
      return "bg-info-soft text-info";
    case "PAUSED":
      return "bg-warning-soft text-warning";
    case "COMPLETED":
      return "bg-brand-soft text-brand-text";
    case "CANCELLED":
      return "bg-destructive-soft text-destructive";
    case "SUPERSEDED":
      return "bg-muted text-muted-foreground";
    default:
      return "bg-muted text-muted-foreground";
  }
}

function StatusIcon({ status }: { status: PlanStatus }) {
  if (status === "ACTIVE") return <HugeIcon icon={TradeUpIcon} className="h-4 w-4" />;
  if (status === "SCHEDULED") return <HugeIcon icon={PlayIcon} className="h-4 w-4" />;
  if (status === "PAUSED") return <HugeIcon icon={PauseCircleIcon} className="h-4 w-4" />;
  return <HugeIcon icon={CheckmarkCircle02Icon} className="h-4 w-4" />;
}

function formatPlanRange(t: TranslateFn, plan: TrainingPlanSummary) {
  if (plan.startDate && plan.endDate) {
    return `${dayjs(plan.startDate).format("YYYY-MM-DD")} - ${dayjs(plan.endDate).format("YYYY-MM-DD")}`;
  }
  if (plan.startDate) {
    return t("planRange.startOn", {
      date: dayjs(plan.startDate).format("YYYY-MM-DD"),
    });
  }
  return t("planRange.createdOn", {
    date: dayjs(plan.createdAt).format("YYYY-MM-DD"),
  });
}

function formatPlanProgress(t: TranslateFn, plan: TrainingPlanSummary) {
  if (plan.status === "ACTIVE") {
    return t("planProgress.active", {
      current: plan.currentWeekIndex ?? 1,
      total: plan.periodWeeks ?? 1,
    });
  }
  if (plan.status === "SCHEDULED") {
    return t("planProgress.scheduled");
  }
  if (plan.status === "PAUSED") {
    return t("planProgress.paused", {
      current: plan.currentWeekIndex ?? "-",
      total: plan.periodWeeks ?? 1,
    });
  }
  if (plan.status === "COMPLETED") {
    return t("planProgress.completed", {
      count: plan.workoutCount,
    });
  }
  if (plan.status === "CANCELLED") {
    return t("planProgress.cancelled");
  }
  if (plan.status === "SUPERSEDED") {
    return t("planProgress.superseded");
  }
  return t("planProgress.draft", {
    count: plan.workoutCount,
  });
}

function getSessionCompletionPercent(plan: TrainingPlanSummary) {
  if (typeof plan.sessionCompletionRate === "number") {
    return plan.sessionCompletionRate;
  }
  if (!plan.workoutCount) return 0;
  return Math.round((plan.completedWorkoutCount / plan.workoutCount) * 100);
}

function formatLoadCompliance(plan: TrainingPlanSummary) {
  if (plan.complianceRate == null) return "—";
  return `${plan.complianceRate}%`;
}

function getPlanHref(plan: TrainingPlanSummary) {
  return `/plans/${plan.id}`;
}

function getActionLabel(t: TranslateFn, plan: TrainingPlanSummary) {
  return plan.status === "ACTIVE"
    ? t("actions.viewCurrentPlan")
    : t("actions.viewPlanDetail");
}

function getCoachText(t: TranslateFn, plan: TrainingPlanSummary) {
  if (plan.status === "ACTIVE") {
    return t("coachText.active", {
      completed: plan.completedWorkoutCount,
      total: plan.workoutCount,
    });
  }
  if (plan.status === "SCHEDULED") {
    return t("coachText.scheduled");
  }
  if (plan.status === "PAUSED") {
    return t("coachText.paused");
  }
  if (plan.status === "COMPLETED") {
    return t("coachText.completed");
  }
  if (plan.status === "CANCELLED") {
    return t("coachText.cancelled");
  }
  if (plan.status === "SUPERSEDED") {
    return t("coachText.superseded");
  }
  return t("coachText.draft");
}

function LoadingState() {
  return (
    <div className="mx-auto hidden w-full max-w-6xl flex-col gap-4 pb-2 pc:flex">
      <div className="grid grid-cols-1 items-start gap-4 @min-[860px]/main:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4 @min-[860px]/main:col-start-1 @min-[860px]/main:row-span-3 @min-[860px]/main:row-start-1">
          <div className="h-24 rounded-card bg-card shadow-card" />
          <div className="h-80 rounded-card bg-card shadow-card" />
        </div>
        <div className="h-40 rounded-card bg-card shadow-card @min-[860px]/main:col-start-2 @min-[860px]/main:row-start-1" />
        <div className="h-40 rounded-card bg-card shadow-card @min-[860px]/main:col-start-2 @min-[860px]/main:row-start-2" />
        <div className="h-36 rounded-card bg-card shadow-card @min-[860px]/main:col-start-2 @min-[860px]/main:row-start-3" />
      </div>
    </div>
  );
}

function PlanCard({
  plan,
  t,
  hasActivePlan,
  onRequestDelete,
  onRequestStart,
  deleting,
  activating,
}: {
  plan: TrainingPlanSummary;
  t: TranslateFn;
  hasActivePlan: boolean;
  onRequestDelete: (plan: TrainingPlanSummary) => void;
  onRequestStart: (plan: TrainingPlanSummary) => void;
  deleting: boolean;
  activating: boolean;
}) {
  const publicDemo = usePublicDemo();
  const demoText = useGuestAccessText();
  const sessionCompletion = getSessionCompletionPercent(plan);
  const canDelete = plan.capabilities?.delete ?? plan.status === "DRAFT";
  const showStart = canActivatePlan(plan.status);
  const startDisabled =
    publicDemo.active ||
    activating ||
    (hasActivePlan && plan.status !== "ACTIVE");
  const planHref = getPlanHref(plan);

  return (
    <article className="@container/plan-card group relative isolate rounded-card bg-card p-4 shadow-card transition-colors hover:bg-muted">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-surface text-muted-foreground transition-colors group-hover:text-foreground">
          <StatusIcon status={plan.status} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2">
                <h3 className="min-w-0 text-body font-semibold">
                  <Link
                    href={planHref}
                    prefetch={false}
                    data-tap-feedback="false"
                    className="after:absolute after:inset-0 after:z-[1] after:rounded-card focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
                  >
                    <span className="block truncate">{plan.title}</span>
                  </Link>
                </h3>
                <span
                  className={`shrink-0 rounded-badge px-2 py-1 text-caption font-medium ${statusClassName(
                    plan.status,
                  )}`}
                >
                  {getStatusLabel(t, plan.status)}
                </span>
              </div>
              <div className="mt-1 text-caption text-muted-foreground">
                {isRollingPlan(plan) ? <RollingPlanCoverage plan={plan} /> : <>{formatPlanProgress(t, plan)} · {formatPlanRange(t, plan)}</>}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Link
                    href={planHref}
                    aria-label={getActionLabel(t, plan)}
                    className="relative z-10 inline-flex h-8 w-8 items-center justify-center rounded-control text-muted-foreground outline-none transition-colors hover:bg-surface hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:bg-secondary"
                  >
                    <HugeIcon icon={ViewIcon} className="h-4 w-4 shrink-0" aria-hidden />
                  </Link>
                </TooltipTrigger>
                <TooltipContent side="top">
                  {getActionLabel(t, plan)}
                </TooltipContent>
              </Tooltip>
              {showStart ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="relative z-10 inline-flex rounded-control">
                      <button
                        type="button"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-control text-success outline-none transition-colors hover:bg-success-soft focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                        disabled={startDisabled}
                        aria-label={t("start.iconAria")}
                        onClick={() => onRequestStart(plan)}
                      >
                        <HugeIcon icon={PlayIcon} className="h-4 w-4 shrink-0" aria-hidden />
                      </button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    {publicDemo.active
                      ? demoText("readOnlyAction")
                      : startDisabled && hasActivePlan
                        ? t("start.disabledHasActivePlan")
                        : t("start.iconAria")}
                  </TooltipContent>
                </Tooltip>
              ) : null}
              {canDelete ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="relative z-10 inline-flex rounded-control">
                      <button
                        type="button"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-control text-muted-foreground outline-none transition-colors hover:bg-destructive-soft hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                        disabled={deleting || publicDemo.active}
                        aria-label={t("delete.iconAria")}
                        onClick={() => onRequestDelete(plan)}
                      >
                        <HugeIcon icon={Delete02Icon} className="h-4 w-4 shrink-0" aria-hidden />
                      </button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    {publicDemo.active
                      ? demoText("readOnlyAction")
                      : t("delete.iconAria")}
                  </TooltipContent>
                </Tooltip>
              ) : null}
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 @min-[520px]/plan-card:grid-cols-4">
            <div className="rounded-control bg-surface px-3 py-2">
              <div className="text-caption text-muted-foreground">
                {t("stats.sessionCompletion")}
              </div>
              <div className="mt-1 text-body font-semibold tabular-nums">
                {isRollingPlan(plan) ? "—" : `${sessionCompletion}%`}
              </div>
            </div>
            <div className="rounded-control bg-surface px-3 py-2">
              <div className="text-caption text-muted-foreground">
                {t("stats.loadCompliance")}
              </div>
              <div className="mt-1 text-body font-semibold tabular-nums">
                {formatLoadCompliance(plan)}
              </div>
            </div>
            <div className="rounded-control bg-surface px-3 py-2">
              <div className="text-caption text-muted-foreground">
                {t("stats.plannedSessions")}
              </div>
              <div className="mt-1 text-body font-semibold tabular-nums">
                {plan.workoutCount}
              </div>
            </div>
            <div className="rounded-control bg-surface px-3 py-2">
              <div className="text-caption text-muted-foreground">
                {t("stats.completed")}
              </div>
              <div className="mt-1 text-body font-semibold tabular-nums">
                {plan.completedWorkoutCount}
              </div>
            </div>
          </div>

          {!isRollingPlan(plan) ? <div className="mt-3 h-2 overflow-hidden rounded-full bg-track">
            <div
              className="h-full rounded-full bg-brand"
              style={{ width: `${sessionCompletion}%` }}
            />
          </div> : null}

          {plan.description?.trim() ? (
            <div className="mt-3 text-sm leading-snug [&_:is(a,button,input,select,textarea)]:relative [&_:is(a,button,input,select,textarea)]:z-10">
              <PlanDescriptionRich markdown={plan.description} />
            </div>
          ) : (
            <p className="mt-3 line-clamp-2 text-sm leading-5 text-muted-foreground">
              {getCoachText(t, plan)}
            </p>
          )}
        </div>
      </div>
    </article>
  );
}

export default function PlansDesktopPage() {
  const t = useTranslations("V2PlansPage");
  const tPlan = useTranslations("V2PlanPage");
  const tSidebar = useTranslations("sidebar");
  useSetPageTitle(t("header.title"));
  const { plans, isLoading, aggregates } = usePlansList(true);
  const [planPendingDelete, setPlanPendingDelete] =
    useState<TrainingPlanSummary | null>(null);
  const [planPendingStart, setPlanPendingStart] =
    useState<TrainingPlanSummary | null>(null);
  const { mutateAsync: deletePlanMut, isPending: deletingPlan } =
    useDeletePlan();
  const { mutateAsync: activatePlanMut, isPending: activatingPlan } =
    useActivatePlan();
  const hasActivePlan = useMemo(
    () => plans.some((plan) => plan.status === "ACTIVE"),
    [plans],
  );

  const stats = useMemo(() => {
    const activeCount = plans.filter((plan) => plan.status === "ACTIVE").length;
    const completedCount = plans.filter(
      (plan) => plan.status === "COMPLETED",
    ).length;
    const completionValues = plans
      .filter((plan) => plan.workoutCount > 0)
      .map((plan) => getSessionCompletionPercent(plan));
    const averageCompletionFallback = completionValues.length
      ? Math.round(
          completionValues.reduce((sum, value) => sum + value, 0) /
            completionValues.length,
        )
      : 0;

    const loadComplianceValues = plans
      .filter((plan) => plan.complianceRate != null)
      .map((plan) => plan.complianceRate as number);
    const averageLoadComplianceFallback = loadComplianceValues.length
      ? Math.round(
          loadComplianceValues.reduce((sum, value) => sum + value, 0) /
            loadComplianceValues.length,
        )
      : null;

    const averageCompletion =
      aggregates?.weightedSessionCompletionRate ?? averageCompletionFallback;
    const averageLoadCompliance =
      aggregates?.aggregateLoadCompliance ?? averageLoadComplianceFallback;

    return [
      { label: t("overview.active"), value: String(activeCount) },
      { label: t("overview.completed"), value: String(completedCount) },
      {
        label: t("overview.averageSessionCompletion"),
        value: `${averageCompletion}%`,
      },
      {
        label: t("overview.averageLoadCompliance"),
        value:
          averageLoadCompliance != null ? `${averageLoadCompliance}%` : "—",
      },
    ];
  }, [plans, t, aggregates]);

  const recentPlans = useMemo(() => plans.slice(0, 3), [plans]);
  const activePlan = useMemo(
    () => plans.find((plan) => plan.status === "ACTIVE") ?? null,
    [plans],
  );
  const hasDraftPlan = useMemo(
    () => plans.some((plan) => plan.status === "DRAFT"),
    [plans],
  );
  const adviceFallbackSummary = activePlan
    ? getCoachText(t, activePlan)
    : plans.length === 0
      ? t("statusGuide.empty")
      : hasDraftPlan
        ? t("statusGuide.draft")
        : t("statusGuide.history");
  const coachParams = new URLSearchParams({
    intent: "plans-overview",
    source: "plans",
    openReason: "plans_overview",
  });
  if (activePlan) coachParams.set("planId", activePlan.id);

  if (isLoading) {
    return <LoadingState />;
  }

  return (
    <>
      <div className={cn("mx-auto hidden w-full max-w-6xl flex-col gap-3 pb-2 pc:flex", sectionStackClassName)}>
        <div
          data-testid="plans-layout-grid"
          className={cn(
            "flex flex-col gap-3 @min-[860px]/main:grid @min-[860px]/main:grid-cols-[minmax(0,1fr)_320px] @min-[860px]/main:items-start",
            sectionStackClassName,
          )}
        >
          <main
            className={cn(
              "@container/plans-main flex min-w-0 flex-col gap-3 @min-[860px]/main:col-start-1 @min-[860px]/main:row-span-3 @min-[860px]/main:row-start-1",
              sectionStackClassName,
            )}
          >
            <Panel className="">
              <SectionTitle title={t("overview.title")} />
              <div className="space-y-3">
                <div
                  data-testid="plans-overview-stats"
                  className="grid grid-cols-2 gap-4 @min-[540px]/plans-main:grid-cols-4"
                >
                  {stats.map((stat) => (
                    <div
                      key={stat.label}
                      className="rounded-card bg-card p-4 shadow-card"
                    >
                      <div className="text-caption text-muted-foreground">
                        {stat.label}
                      </div>
                      <div className="mt-1 text-title font-semibold tabular-nums">{stat.value}</div>
                    </div>
                  ))}
                </div>
              </div>
            </Panel>

            <Panel className="">
              <SectionTitle
                title={t("allPlans.title")}
                action={
                  <span className="text-caption font-medium tabular-nums text-muted-foreground">
                    {t("allPlans.count", { count: plans.length })}
                  </span>
                }
              />
              <div className="space-y-3">
                <div className="space-y-4">
                  {plans.length === 0 ? (
                    <div className="rounded-card bg-surface px-4 py-6 text-body text-muted-foreground">
                      {t("allPlans.empty")}
                    </div>
                  ) : (
                    plans.map((plan) => (
                      <PlanCard
                        key={plan.id}
                        plan={plan}
                        t={t}
                        hasActivePlan={hasActivePlan}
                        deleting={deletingPlan}
                        activating={activatingPlan}
                        onRequestDelete={setPlanPendingDelete}
                        onRequestStart={(candidate) => {
                          if (candidate.status === "PAUSED") {
                            void activatePlanMut({ planId: candidate.id });
                          } else setPlanPendingStart(candidate);
                        }}
                      />
                    ))
                  )}
                </div>
              </div>
            </Panel>
          </main>

          <div className="min-w-0 @min-[860px]/main:col-start-2 @min-[860px]/main:row-start-1">
            <Panel className="">
              <SectionTitle title={t("create.title")} />
              <div className="space-y-3">
                <div className="rounded-card bg-card p-4 shadow-card">
                  <HugeIcon icon={Target02Icon} className="h-5 w-5 text-muted-foreground" />
                  <div className="mt-2 text-body font-medium">{t("create.cardTitle")}</div>
                  <p className="mt-1 text-caption leading-5 text-muted-foreground">
                    {t("create.description")}
                  </p>
                  <PlanCreateLauncher
                    size="sm"
                    className="mt-4 flex w-full items-center justify-center bg-primary font-medium text-primary-foreground transition-opacity hover:opacity-90"
                  >
                    {t("create.button")}
                  </PlanCreateLauncher>
                </div>
              </div>
            </Panel>
          </div>

          <div className="min-w-0 @min-[860px]/main:col-start-2 @min-[860px]/main:row-start-2">
            <Panel className="">
              <SectionTitle title={t("recent.title")} />
              <div className="space-y-3">
                <div className="space-y-2">
                  {recentPlans.length === 0 ? (
                    <div className="rounded-card bg-surface px-4 py-3 text-body text-muted-foreground">
                      {t("recent.empty")}
                    </div>
                  ) : (
                    recentPlans.map((plan) => (
                      <Link
                        key={plan.id}
                        href={getPlanHref(plan)}
                        className="group block rounded-card bg-card px-4 py-3 shadow-card transition-colors hover:bg-muted"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="truncate text-body font-semibold">{plan.title}</div>
                            <div className="mt-1 text-caption text-muted-foreground">
                              {isRollingPlan(plan) ? (
                                <RollingPlanCoverage plan={plan} />
                              ) : (
                                t("recent.itemMeta", {
                                  weeks: plan.periodWeeks ?? 1,
                                  sessions: plan.workoutCount,
                                })
                              )}
                            </div>
                          </div>
                          <HugeIcon icon={ArrowRight02Icon} className="mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                        </div>
                        {plan.description?.trim() ? (
                          <div className="mt-2">
                            <PlanDescriptionRich markdown={plan.description} variant="sidebar" />
                          </div>
                        ) : (
                          <p className="mt-2 line-clamp-3 text-mobile-caption pc:text-xs leading-5 text-muted-foreground">
                            {getCoachText(t, plan)}
                          </p>
                        )}
                      </Link>
                    ))
                  )}
                </div>
              </div>
            </Panel>
          </div>

          <div className="min-w-0 @min-[860px]/main:col-start-2 @min-[860px]/main:row-start-3">
            <PlanExecutionAdviceCard
              title={tSidebar("coach")}
              askLabel={t("statusGuide.askCoach")}
              askHref={`/ai-coach?${coachParams.toString()}`}
              surface="PLAN_SIDEBAR"
              planId={activePlan?.id}
              fallbackSummary={adviceFallbackSummary}
              fallbackTags={
                plans.length === 0
                  ? []
                  : [activePlan ? getStatusLabel(t, activePlan.status) : t("statusGuide.title")]
              }
            />
          </div>
        </div>
      </div>

      <PlanStartConversationDialog
        open={planPendingStart !== null}
        planId={planPendingStart?.id ?? null}
        officialTitle={isOfficialPlanDraft(planPendingStart) ? planPendingStart?.title : undefined}
        onOpenChange={(open) => {
          if (!open) setPlanPendingStart(null);
        }}
      />

      <AlertDialog
        open={planPendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPlanPendingDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tPlan("manage.delete.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {tPlan("manage.delete.description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingPlan}>
              {tPlan("manage.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={deletingPlan}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async () => {
                if (!planPendingDelete) return;
                try {
                  await deletePlanMut({ planId: planPendingDelete.id });
                  setPlanPendingDelete(null);
                } catch {
                  /* toast via useDeletePlan */
                }
              }}
            >
              {tPlan("manage.delete.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
