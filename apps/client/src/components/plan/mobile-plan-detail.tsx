"use client";

import { SectionHeader } from "@/components/ui/section-header";

import { isOfficialPlanDraft } from "@shared/plan-calendar";

import { isRollingPlan, isPlanDateNotGenerated } from "@/lib/rolling-plan";
import { RollingPlanCoverage } from "@/components/plan/rolling-plan-coverage";
import { RollingPlanMonthDirection } from "@/components/plan/rolling-plan-month-direction";

import { PlanStartConversationDialog } from "./plan-start-conversation-dialog";

import { useGuestAccessText } from "@deployment/managed-ui";
import { Button } from "@/components/ui/button";

import dayjs from "dayjs";
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  CheckmarkCircle02Icon,
  Delete02Icon,
  PauseIcon,
  PlayIcon,
  SquareIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import type {
  PlanStatus,
  PlanWorkout,
  TrainingPlanDetail,
  TrainingPlanSummary,
} from "@/api/plans";
import { isPlanContentEditable, isWorkoutDoneOrSkipped } from "@/api/plans";
import { usePlanDetail } from "@/api/usePlans";
import {
  useActivatePlan,
  useCancelActivation,
  useCompletePlan,
  useDeletePlan,
  usePausePlan,
} from "@/api/usePlanMutations";
import { MobileSheet } from "@/components/mobile-app/components/MobileSheet";
import { MobileTopBarAction } from "@/components/mobile-app/components/MobileTopBar";
import {
  getLifecycleActions,
  getLifecycleDialogCopy,
  getPlanStatusLabel,
  rollupPlanDetailExecution,
  type PlanLifecycleAction,
} from "@/components/plan/detail/plan-detail-utils";
import { MobilePlanLoadChart } from "@/components/plan/mobile-plan-load-chart";
import { ExpandablePlanDescription } from "@/components/plan/expandable-plan-description";
import { PlanDetailWorkoutEditor } from "@/components/plan/plan-detail-workout-editor";
import {
  getPlanFocusWorkouts,
  localDateKey,
  normalizeDay,
} from "@/components/plan/mobile-plan-load-model";
import { MobilePlanWorkoutRow } from "@/components/plan/mobile-plan-workout-row";
import { ViewWorkoutDialog } from "@/components/plan/view-workout-dialog";
import { buildWorkoutListTitle } from "@/components/plan/detail/plan-detail-utils";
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
import { LoadErrorState } from "@/components/ui/load-error-state";
import { cn } from "@/lib/utils";
import { usePublicDemo } from "@/public-demo/public-demo-provider";

function getMobilePlanStatusClass(status: PlanStatus) {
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

function LifecycleIcon({ action }: { action: PlanLifecycleAction }) {
  if (action === "activate" || action === "resume") {
    return <HugeIcon icon={PlayIcon} className="size-4 fill-current" aria-hidden="true" />;
  }
  if (action === "pause") {
    return <HugeIcon icon={PauseIcon} className="size-4 fill-current" aria-hidden="true" />;
  }
  if (action === "complete") {
    return <HugeIcon icon={CheckmarkCircle02Icon} className="size-4" aria-hidden="true" />;
  }
  if (action === "cancel") {
    return <HugeIcon icon={SquareIcon} className="size-4" aria-hidden="true" />;
  }
  return <HugeIcon icon={Delete02Icon} className="size-4" aria-hidden="true" />;
}

export function MobilePlanStatusBadge({ status }: { status: PlanStatus }) {
  const t = useTranslations("V2PlanDetailPage");
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center rounded-badge px-2 text-caption font-semibold",
        getMobilePlanStatusClass(status),
      )}
    >
      {getPlanStatusLabel(t, status)}
    </span>
  );
}

export function MobilePlanLibraryItem({
  active,
  focused,
  plan,
  onClick,
}: {
  active: boolean;
  focused: boolean;
  plan: TrainingPlanSummary;
  onClick: () => void;
}) {
  const plansT = useTranslations("V2PlansPage");
  const description = plan.description?.trim() || plan.goal?.trim();

  return (
    <button
      type="button"
      aria-pressed={focused}
      onClick={onClick}
      className={cn(
        "relative mb-2 block w-full overflow-hidden rounded-card px-4 py-3 text-left shadow-card transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        focused ? "bg-nav-active text-nav-active-foreground" : "bg-card active:bg-muted",
      )}
    >
      {active ? (
        <span
          className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-brand"
          aria-hidden="true"
        />
      ) : null}
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-semibold text-foreground">
            {plan.title}
          </span>
          <span className="mt-1 block truncate text-caption text-muted-foreground">
            {isRollingPlan(plan) ? (
              <RollingPlanCoverage plan={plan} />
            ) : (
              plansT("recent.itemMeta", {
                weeks: plan.periodWeeks ?? 1,
                sessions: plan.workoutCount,
              })
            )}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <MobilePlanStatusBadge status={plan.status} />
          <HugeIcon icon={ArrowRight01Icon}
            className="size-4 text-muted-foreground"
            aria-hidden="true"
          />
        </span>
      </span>
      {description ? (
        <span className="mt-2 line-clamp-3 text-caption leading-5 text-muted-foreground">
          {description}
        </span>
      ) : null}
    </button>
  );
}

function PlanMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-card bg-card p-4 shadow-card">
      <p className="truncate text-caption text-muted-foreground">
        {label}
      </p>
      <p className="mt-3 truncate text-body font-semibold tabular-nums text-foreground">
        {value}
      </p>
    </div>
  );
}

function sortWorkouts(workouts: PlanWorkout[]) {
  return [...workouts].sort((a, b) => {
    const aDate = a.scheduledDate ? dayjs(a.scheduledDate).valueOf() : null;
    const bDate = b.scheduledDate ? dayjs(b.scheduledDate).valueOf() : null;
    if (aDate !== null && bDate !== null && aDate !== bDate) {
      return aDate - bDate;
    }
    if (a.weekIndex !== b.weekIndex) return a.weekIndex - b.weekIndex;
    if (a.dayIndex !== b.dayIndex) return a.dayIndex - b.dayIndex;
    return (a.sessionIndex ?? 1) - (b.sessionIndex ?? 1);
  });
}

function isOpenWorkout(workout: PlanWorkout) {
  return !isWorkoutDoneOrSkipped(workout.status) && workout.status !== "MOVED";
}

export function MobilePlanDetailContent({
  plan,
  onWorkoutClick,
}: {
  plan: TrainingPlanDetail;
  onWorkoutClick?: (workout: PlanWorkout) => void;
}) {
  const t = useTranslations("V2PlanDetailPage");
  const plansT = useTranslations("V2PlansPage");
  const mobileT = useTranslations("V2PlanDetailPage.mobile");
  const [expanded, setExpanded] = useState(false);
  const workouts = useMemo(() => sortWorkouts(plan.workouts), [plan.workouts]);
  const doneCount = workouts.filter(
    (workout) => workout.status === "DONE",
  ).length;
  const openCount = workouts.filter(isOpenWorkout).length;
  const execution = useMemo(() => rollupPlanDetailExecution(plan), [plan]);
  const rollingT = useTranslations("RollingPlan");
  const todayNotGenerated = isPlanDateNotGenerated(
    plan,
    localDateKey(normalizeDay(new Date())),
  );
  const { currentWorkout, nextWorkout } = useMemo(
    () => getPlanFocusWorkouts(plan),
    [plan],
  );
  const focusedIds = new Set(
    [currentWorkout?.id, nextWorkout?.id].filter(Boolean),
  );
  const additionalWorkouts = workouts.filter(
    (workout) => !focusedIds.has(workout.id),
  );

  useEffect(() => setExpanded(false), [plan.id]);

  return (
    <div className="@container space-y-4 pb-2">
      <section className="space-y-3 px-1">
        <h1 className="min-w-0 text-display font-semibold leading-tight tracking-tight text-foreground">
          {plan.title}
        </h1>
        {isRollingPlan(plan) ? <RollingPlanCoverage plan={plan} /> : null}
        {plan.goal ? <p className="text-sm text-muted-foreground">{plan.goal}</p> : null}
        {plan.description && plan.description !== plan.goal ? (
          <ExpandablePlanDescription key={plan.id} description={plan.description} />
        ) : null}
      </section>

      <section className="grid grid-cols-2 gap-3 @min-[40rem]:grid-cols-4">
        <PlanMetric
          label={mobileT("currentWeek")}
          value={
            isRollingPlan(plan)
              ? rollingT("currentWeek", { week: plan.currentWeekIndex ?? 1 })
              : plansT("planProgress.active", {
                  current: plan.currentWeekIndex ?? 1,
                  total: plan.periodWeeks ?? 1,
                })
          }
        />
        <PlanMetric label={t("execution.incomplete")} value={String(execution.incomplete)} />
        <PlanMetric label={plansT("stats.completed")} value={String(doneCount)} />
        <PlanMetric label={mobileT("openSessions")} value={String(openCount)} />
      </section>

      {!isRollingPlan(plan) ? <MobilePlanLoadChart plan={plan} /> : null}

      <section className="">
        <SectionHeader title={mobileT("training")} className="px-1" />
        <div className="space-y-2">
          {workouts.length === 0 ? (
            <div className="rounded-card bg-surface px-4 py-4 text-body text-muted-foreground">
              {t("weekBreakdown.emptyPlanTitle")}
            </div>
          ) : isRollingPlan(plan) && plan.status === "DRAFT" ? (
            workouts.map((workout) => (
              <MobilePlanWorkoutRow
                key={workout.id}
                plan={plan}
                workout={workout}
                onClick={onWorkoutClick}
                emptyTitle={mobileT("plannedWorkout")}
                emptyDetail={mobileT("noPlannedWorkout")}
              />
            ))
          ) : (
            <div className="space-y-2">
              <MobilePlanWorkoutRow
                plan={plan}
                workout={currentWorkout}
                emptyTitle={todayNotGenerated ? rollingT("notGenerated") : mobileT("restDay")}
                emptyDetail={
                  todayNotGenerated ? rollingT("notGenerated") : mobileT("noPlannedWorkout")
                }
                onClick={onWorkoutClick}
              />
              <MobilePlanWorkoutRow
                plan={plan}
                workout={nextWorkout}
                emptyTitle={mobileT("noOpenSession")}
                emptyDetail={mobileT("noOpenSession")}
                onClick={onWorkoutClick}
              />
              {expanded
                ? additionalWorkouts.map((workout) => (
                    <MobilePlanWorkoutRow
                      key={workout.id}
                      plan={plan}
                      workout={workout}
                      onClick={onWorkoutClick}
                      emptyTitle={mobileT("plannedWorkout")}
                      emptyDetail={
                        todayNotGenerated ? rollingT("notGenerated") : mobileT("noPlannedWorkout")
                      }
                    />
                  ))
                : null}
              {!expanded && additionalWorkouts.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setExpanded(true)}
                  className="min-h-11 w-full rounded-control bg-card px-4 text-body font-semibold text-brand-text shadow-card active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {mobileT("showAll")}
                </button>
              ) : null}
            </div>
          )}
        </div>
      </section>
      <RollingPlanMonthDirection plan={plan} />
    </div>
  );
}

export function MobilePlanLifecycleActions({
  status,
  capabilities,
  pendingAction,
  onAction,
  floating = false,
}: {
  status: PlanStatus;
  capabilities?: { delete?: boolean } | null;
  pendingAction: PlanLifecycleAction | null;
  onAction: (action: PlanLifecycleAction) => void;
  floating?: boolean;
}) {
  const t = useTranslations("V2PlanDetailPage");
  const demoText = useGuestAccessText();
  const publicDemo = usePublicDemo();
  const actions = getLifecycleActions(status, capabilities);
  if (!actions.length) return null;
  return (
    <section
      aria-label={floating ? t("lifecycle.title") : undefined}
      data-plan-lifecycle-floating={floating || undefined}
      className={
        floating
          ? "pointer-events-auto w-fit rounded-popover bg-popover p-1 shadow-popover"
          : "space-y-2 pt-4"
      }
    >
      <div className="flex flex-wrap justify-center gap-2">
        {actions.map(({ action, tone }) => (
          <Button
            key={action}
            type="button"
            size={floating ? "sm" : "touch"}
            variant={
              tone === "brand"
                ? "brand"
                : tone === "primary"
                  ? "default"
                  : tone === "destructive"
                    ? "ghost"
                    : "secondary"
            }
            className={
              tone === "destructive"
                ? "text-destructive hover:bg-destructive-soft hover:text-destructive"
                : undefined
            }
            disabled={pendingAction !== null || publicDemo.active}
            title={publicDemo.active ? demoText("readOnlyAction") : undefined}
            onClick={() => onAction(action)}
          >
            <LifecycleIcon action={action} />
            {pendingAction === action
              ? t("lifecycle.pending")
              : t(`lifecycle.actions.${action}`)}
          </Button>
        ))}
      </div>
    </section>
  );
}

export function MobilePlanDetailSheet({
  plan,
  open,
  onOpenChange,
  onPlanChanged,
  embedded = false,
}: {
  plan: TrainingPlanSummary | Pick<TrainingPlanSummary, "id"> | null;
  embedded?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPlanChanged?: () => void;
}) {
  const t = useTranslations("V2PlanDetailPage");
  const publicDemo = usePublicDemo();
  const plansT = useTranslations("V2PlansPage");
  const navigationT = useTranslations("MobileApp.planNavigation");
  const detail = usePlanDetail(plan?.id, open && Boolean(plan), {
    errorSurface: "inline",
  });
  const activate = useActivatePlan();
  const pause = usePausePlan();
  const complete = useCompletePlan();
  const cancel = useCancelActivation();
  const deletePlan = useDeletePlan();
  const [startOpen, setStartOpen] = useState(false);
  const [pendingAction, setPendingAction] =
    useState<PlanLifecycleAction | null>(null);
  const [confirmAction, setConfirmAction] =
    useState<PlanLifecycleAction | null>(null);
  const [selectedWorkout, setSelectedWorkout] = useState<PlanWorkout | null>(
    null,
  );

  useEffect(() => {
    if (!open) {
      setStartOpen(false);
      setPendingAction(null);
      setConfirmAction(null);
      setSelectedWorkout(null);
    }
  }, [open]);

  useEffect(() => {
    if (!selectedWorkout || !detail.data) return;
    const refreshedWorkout = detail.data.workouts.find(
      (workout) => workout.id === selectedWorkout.id,
    );
    if (refreshedWorkout && refreshedWorkout !== selectedWorkout) {
      setSelectedWorkout(refreshedWorkout);
    }
  }, [detail.data, selectedWorkout]);

  const runAction = async (action: PlanLifecycleAction) => {
    const current = detail.data;
    if (!current || pendingAction) return;
    setPendingAction(action);
    try {
      if (action === "resume") {
        await activate.mutateAsync({ planId: current.id });
      } else if (action === "pause") {
        await pause.mutateAsync({
          planId: current.id,
          reason: t("lifecycle.reasons.pause"),
        });
      } else if (action === "complete") {
        await complete.mutateAsync({
          planId: current.id,
          completedAt: dayjs().format("YYYY-MM-DD"),
          reason: t("lifecycle.reasons.complete"),
        });
      } else if (action === "cancel") {
        await cancel.mutateAsync({ planId: current.id });
      } else {
        await deletePlan.mutateAsync({ planId: current.id });
      }
      if (!embedded || action === "delete") onOpenChange(false);
      if (action !== "delete") onPlanChanged?.();
    } catch {
      // Mutation hooks own the localized error toast; keep the sheet open.
    } finally {
      setPendingAction(null);
      setConfirmAction(null);
    }
  };

  const requestAction = (action: PlanLifecycleAction) => {
    if (action === "activate") {
      setStartOpen(true);
      return;
    }
    if (action === "resume") {
      void runAction(action);
      return;
    }
    setConfirmAction(action);
  };

  const editingWorkout = Boolean(
    !publicDemo.active &&
    selectedWorkout &&
    detail.data &&
    isPlanContentEditable(detail.data.status),
  );
  const viewingWorkout =
    Boolean(selectedWorkout) && !editingWorkout && !embedded;

  const lifecycleActions =
    detail.data && !viewingWorkout ? (
      <MobilePlanLifecycleActions
        capabilities={detail.data.capabilities}
        status={detail.data.status}
        pendingAction={pendingAction}
        onAction={requestAction}
        floating={embedded}
      />
    ) : null;

  const content = (
    <>
      {viewingWorkout && selectedWorkout ? (
        <ViewWorkoutDialog
          open
          mobile
          mobileEmbedded
          planId={selectedWorkout.planId ?? undefined}
          workoutId={selectedWorkout.id}
          workout={selectedWorkout}
          onOpenChange={(next) => {
            if (!next) setSelectedWorkout(null);
          }}
        />
      ) : detail.isLoading ? (
        <p className="py-12 text-center text-sm text-muted-foreground">
          {navigationT("loading")}
        </p>
      ) : detail.isError ? (
        <LoadErrorState
          retrying={detail.isFetching}
          onRetry={() => void detail.refetch({ cancelRefetch: false })}
        />
      ) : detail.data ? (
        <div className="space-y-4">
          <MobilePlanDetailContent
            plan={detail.data}
            onWorkoutClick={setSelectedWorkout}
          />
          {!embedded ? lifecycleActions : null}
        </div>
      ) : (
        <p className="py-12 text-center text-sm text-muted-foreground">
          {t("notFound.title")}
        </p>
      )}
    </>
  );

  return (
    <>
      <PlanStartConversationDialog
        open={startOpen}
        planId={plan?.id ?? null}
        officialTitle={
          isOfficialPlanDraft(detail.data) ? detail.data?.title : undefined
        }
        onOpenChange={setStartOpen}
      />
      {embedded ? (
        <div className="relative flex h-full min-h-0 min-w-0 flex-col">
          {viewingWorkout ? (
            <MobileTopBarAction
              onClick={() => setSelectedWorkout(null)}
              aria-label={navigationT("title")}
            >
              <HugeIcon icon={ArrowLeft01Icon} className="size-5" aria-hidden="true" />
            </MobileTopBarAction>
          ) : null}
          <div
            className={cn(
              "min-h-0 flex-1",
              viewingWorkout
                ? "flex overflow-hidden"
                : "overflow-y-auto overscroll-contain pb-16",
            )}
          >
            {content}
          </div>
          {lifecycleActions ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center pb-1">
              {lifecycleActions}
            </div>
          ) : null}
        </div>
      ) : (
        <MobileSheet
          open={open && Boolean(plan) && !startOpen}
          onOpenChange={onOpenChange}
          viewportScope="below-pc"
          title={
            viewingWorkout && selectedWorkout
              ? buildWorkoutListTitle(t, selectedWorkout)
              : t("defaultPageTitle")
          }
          description={
            viewingWorkout
              ? undefined
              : plan && "periodWeeks" in plan
                ? isRollingPlan(plan)
                  ? undefined
                  : plansT("recent.itemMeta", {
                      weeks: plan.periodWeeks ?? 1,
                      sessions: plan.workoutCount,
                    })
                : undefined
          }
          leading={
            viewingWorkout ? (
              <MobileTopBarAction
                onClick={() => setSelectedWorkout(null)}
                aria-label={navigationT("title")}
              >
                <HugeIcon icon={ArrowLeft01Icon} className="size-5" aria-hidden="true" />
              </MobileTopBarAction>
            ) : undefined
          }
          fullScreen
          backgroundVariant={viewingWorkout ? "grouped" : "default"}
          contentPadding={viewingWorkout ? "none" : "default"}
          contentClassName={viewingWorkout ? "flex overflow-hidden" : undefined}
        >
          {content}
        </MobileSheet>
      )}

      {editingWorkout && selectedWorkout && detail.data ? (
        <PlanDetailWorkoutEditor
          open
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setSelectedWorkout(null);
          }}
          planId={detail.data.id}
          workout={selectedWorkout}
        />
      ) : null}

      {embedded && selectedWorkout && !editingWorkout ? (
        <ViewWorkoutDialog
          open
          mobile={false}
          planId={selectedWorkout.planId ?? undefined}
          workoutId={selectedWorkout.id}
          workout={selectedWorkout}
          onOpenChange={(next) => {
            if (!next) setSelectedWorkout(null);
          }}
        />
      ) : null}

      <AlertDialog
        open={confirmAction !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !pendingAction) setConfirmAction(null);
        }}
      >
        <AlertDialogContent>
          {confirmAction ? (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {getLifecycleDialogCopy(t, confirmAction).title}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {getLifecycleDialogCopy(t, confirmAction).description}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={pendingAction !== null}>
                  {getLifecycleDialogCopy(t, confirmAction).cancel}
                </AlertDialogCancel>
                <AlertDialogAction
                  disabled={pendingAction !== null}
                  className={cn(
                    (confirmAction === "cancel" ||
                      confirmAction === "delete") &&
                      "bg-destructive text-destructive-foreground hover:bg-destructive/90",
                  )}
                  onClick={() => void runAction(confirmAction)}
                >
                  {getLifecycleDialogCopy(t, confirmAction).confirm}
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          ) : null}
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
