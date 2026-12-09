import {
  CalendarClock,
  CheckCircle2,
  CircleDashed,
  Clock3,
  PlayCircle,
  SkipForward,
} from "lucide-react";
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
      icon: CircleDashed,
    },
    {
      label: t("execution.upcoming"),
      value: ws.upcoming,
      icon: Clock3,
    },
    ...(ws.inProgress > 0
      ? [
          {
            label: t("execution.inProgress"),
            value: ws.inProgress,
            icon: PlayCircle,
          },
        ]
      : []),
    {
      label: t("execution.done"),
      value: ws.done,
      icon: CheckCircle2,
    },
    {
      label: t("execution.skipped"),
      value: ws.skipped,
      icon: SkipForward,
    },
    {
      label: t("execution.postponed"),
      value: ws.moved,
      icon: CalendarClock,
    },
  ];

  return (
    <Panel className="">
      <SectionTitle title={t("execution.title")} />
      <div className="space-y-3">
      <div className="space-y-3">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.label}
              className="flex items-center justify-between gap-3 rounded-card bg-card px-4 py-3 shadow-card"
            >
              <span className="flex items-center gap-2 text-body text-muted-foreground">
                <Icon className="h-4 w-4" />
                {item.label}
              </span>
              <span className="text-body font-semibold tabular-nums">{item.value}</span>
            </div>
          );
        })}
      </div>
          </div>
    </Panel>
  );
}
