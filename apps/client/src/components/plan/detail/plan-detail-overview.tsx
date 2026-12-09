import { isRollingPlan } from "@/lib/rolling-plan";
import { RollingPlanCoverage } from "@/components/plan/rolling-plan-coverage";

import type { TrainingPlanDetail } from "@/api/plans";
import {
  rollupPlanDetailExecution,
  type TranslateFn,
} from "@/components/plan/detail/plan-detail-utils";
import {
  Panel,
  SectionTitle,
} from "@/components/plan/detail/plan-detail-panel";

export function PlanDetailOverview({
  plan,
  t,
}: {
  plan: TrainingPlanDetail;
  t: TranslateFn;
}) {
  const ws = rollupPlanDetailExecution(plan);
  const completionPercent = plan.workouts.length
    ? Math.round((ws.done / plan.workouts.length) * 100)
    : 0;

  const items = [
    {
      label: t("overview.cycleLength"),
      value: isRollingPlan(plan) ? (
        <RollingPlanCoverage plan={plan} />
      ) : (
        t("overview.weekCount", { count: plan.periodWeeks ?? 1 })
      ),
    },
    ...(isRollingPlan(plan)
      ? []
      : [
          {
            label: t("overview.completionRate"),
            value: `${completionPercent}%`,
          },
        ]),
    {
      label: t("execution.incomplete"),
      value: String(ws.incomplete),
    },
    { label: t("execution.done"), value: String(ws.done) },
  ];

  return (
    <Panel className="shrink-0">
      <SectionTitle title={t("overview.title")} />
      <div className="space-y-3">
      <div className="grid gap-4 sm:grid-cols-4">
        {items.map((item) => (
          <div
            key={item.label}
            className="rounded-card bg-card p-4 shadow-card"
          >
            <div className="text-caption text-muted-foreground">
              {item.label}
            </div>
            <div className="mt-1 text-title font-semibold tabular-nums">{item.value}</div>
          </div>
        ))}
      </div>
          </div>
    </Panel>
  );
}
