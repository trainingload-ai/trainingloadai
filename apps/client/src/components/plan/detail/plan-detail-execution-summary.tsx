import {
  CalendarClockIcon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  DashedLineCircleIcon,
  NextIcon,
  PlayCircleIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import type { TrainingPlanDetail } from "@/api/plans";
import {
  rollupPlanDetailExecution,
  type TranslateFn,
} from "@/components/plan/detail/plan-detail-utils";
import { Panel, SectionTitle } from "@/components/plan/detail/plan-detail-panel";

export function PlanDetailExecutionSummary({
  plan,
  t,
}: {
  plan: TrainingPlanDetail;
  t: TranslateFn;
}) {
  const ws = rollupPlanDetailExecution(plan);
  const items = [
    {
      label: t("execution.incomplete"),
      value: ws.incomplete,
      icon: DashedLineCircleIcon,
    },
    {
      label: t("execution.upcoming"),
      value: ws.upcoming,
      icon: Clock01Icon,
    },
    ...(ws.inProgress > 0
      ? [
          {
            label: t("execution.inProgress"),
            value: ws.inProgress,
            icon: PlayCircleIcon,
          },
        ]
      : []),
    {
      label: t("execution.done"),
      value: ws.done,
      icon: CheckmarkCircle02Icon,
    },
    {
      label: t("execution.skipped"),
      value: ws.skipped,
      icon: NextIcon,
    },
    {
      label: t("execution.postponed"),
      value: ws.moved,
      icon: CalendarClockIcon,
    },
  ];

  return (
    <Panel className="">
      <SectionTitle title={t("execution.title")} />
      <div className="space-y-3">
      <div className="space-y-3">
        {items.map((item) => (
          <div
            key={item.label}
            className="flex items-center justify-between gap-3 rounded-card bg-card px-4 py-3 shadow-card"
          >
            <span className="flex items-center gap-2 text-body text-muted-foreground">
              <HugeIcon icon={item.icon} className="h-4 w-4" />
              {item.label}
            </span>
            <span className="text-body font-semibold tabular-nums">{item.value}</span>
          </div>
        ))}
      </div>
          </div>
    </Panel>
  );
}
