import { BubbleChatIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { AccessGuardedLink } from "@deployment/managed-ui";
import type { TrainingPlanDetail } from "@/api/plans";
import {
  rollupPlanDetailExecution,
  type TranslateFn,
} from "@/components/plan/detail/plan-detail-utils";
import { Panel, SectionTitle } from "@/components/plan/detail/plan-detail-panel";

export function PlanDetailCoachPanel({
  plan,
  t,
}: {
  plan: TrainingPlanDetail;
  t: TranslateFn;
}) {
  const ws = rollupPlanDetailExecution(plan);
  const pendingCount = ws.incomplete + ws.upcoming + ws.inProgress;
  const coachParams = new URLSearchParams({
    intent: "plan-followup",
    source: "plan",
    openReason: "plan_followup",
    planId: plan.id,
    pending: String(pendingCount),
  });
  const coachHref = `/ai-coach?${coachParams.toString()}`;

  return (
    <Panel className="">
      <SectionTitle title={t("coach.title")} />
      <div className="space-y-3">
      <div className="rounded-card bg-card p-4 shadow-card">
        <div className="pc:flex pc:items-center pc:gap-2">
          <HugeIcon icon={BubbleChatIcon} className="h-5 w-5 text-muted-foreground pc:shrink-0" />
          <div className="mt-2 text-body font-semibold pc:mt-0">
            {t("coach.continueAsk")}
          </div>
        </div>
        <p className="mt-1 indent-[2em] text-caption leading-5 text-muted-foreground">
          {t("coach.description")} · {t("execution.incomplete")} {ws.incomplete}{" "}
          · {t("execution.upcoming")} {ws.upcoming}
        </p>
        <AccessGuardedLink
          href={coachHref}
          className="mt-4 flex h-9 w-full items-center justify-center rounded-control bg-primary px-4 text-body font-medium text-primary-foreground transition-opacity hover:opacity-90"
        >
          <span className="hidden pc:inline">{t("coach.ask")}</span>
          <span className="pc:hidden">{t("coach.enter")}</span>
        </AccessGuardedLink>
      </div>
          </div>
    </Panel>
  );
}
