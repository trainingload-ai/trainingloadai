import { isRollingPlan } from "@/lib/rolling-plan";
import { RollingPlanCoverage } from "@/components/plan/rolling-plan-coverage";

import dayjs from "dayjs";
import {
  Calendar03Icon,
  CalendarClockIcon,
  CheckmarkCircle02Icon,
  PauseCircleIcon,
  TradeUpIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon, type HugeIconData } from "@/components/ui/huge-icon";
import type { TrainingPlanDetail } from "@/api/plans";
import { PlanDescriptionRich } from "@/components/plan/plan-description-rich";
import { ExpandablePlanDescription } from "@/components/plan/expandable-plan-description";
import {
  getPlanStatusClass,
  getPlanStatusLabel,
  type TranslateFn,
} from "@/components/plan/detail/plan-detail-utils";

function getPlanStatusIcon(status: TrainingPlanDetail["status"]): HugeIconData {
  switch (status) {
    case "ACTIVE":
      return TradeUpIcon;
    case "SCHEDULED":
      return CalendarClockIcon;
    case "PAUSED":
      return PauseCircleIcon;
    default:
      return CheckmarkCircle02Icon;
  }
}

const OFFICIAL_PLAN_GOALS = new Set(["5K", "10K", "HALF_MARATHON", "MARATHON"]);

export function getPlanGoalLabel(t: TranslateFn, goal: string) {
  const normalized = goal.trim().toUpperCase();
  return OFFICIAL_PLAN_GOALS.has(normalized)
    ? t(`goal.${normalized}`)
    : goal.trim();
}

export function PlanDetailHeader({
  plan,
  t,
}: {
  plan: TrainingPlanDetail;
  t: TranslateFn;
}) {
  const statusIcon = getPlanStatusIcon(plan.status);
  const goalTrim = plan.goal?.trim();
  const goalLabel = goalTrim ? getPlanGoalLabel(t, goalTrim) : "";
  const descTrim = plan.description?.trim();
  const hasGoalOrDescription = Boolean(goalTrim || descTrim);

  return (
    <header className="shrink-0">
      <section className="space-y-3 rounded-card bg-card p-4 shadow-card">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h1 className="break-words text-subheading font-semibold text-foreground">
              {plan.title}
            </h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption tabular-nums text-muted-foreground">
              <span className="inline-flex items-center gap-2">
                <HugeIcon icon={Calendar03Icon} className="size-4" aria-hidden="true" />
                {plan.startDate
                  ? t("header.startOn", {
                      date: dayjs(plan.startDate).format("YYYY-MM-DD"),
                    })
                  : t("header.notActivated")}
              </span>
              {isRollingPlan(plan) ? <RollingPlanCoverage plan={plan} /> : null}
            </div>
          </div>
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-badge px-2 py-1 text-caption font-medium ${getPlanStatusClass(plan.status)}`}
          >
            <HugeIcon icon={statusIcon} className="size-3.5" aria-hidden="true" />
            {getPlanStatusLabel(t, plan.status)}
          </span>
        </div>
        {hasGoalOrDescription ? (
          <div className="mt-2 space-y-3">
            {goalTrim ? (
              <div>
                <div className="text-caption font-medium uppercase tracking-wide text-muted-foreground">
                  {t("notes.goalLabel")}
                </div>
                <div className="mt-1 text-caption">
                  <PlanDescriptionRich markdown={goalLabel} variant="detail" />
                </div>
              </div>
            ) : null}
            {descTrim ? (
              <ExpandablePlanDescription key={plan.id} description={descTrim} />
            ) : null}
          </div>
        ) : (
          <p className="mt-1 text-caption text-muted-foreground">
            {t("header.noGoalDescription")}
          </p>
        )}
      </section>
    </header>
  );
}
