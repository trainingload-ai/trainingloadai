import { sectionHeaderInsetClassName } from "@/components/ui/section-header";
import { useFormatter, useTranslations } from "next-intl";
import type { PlanProposalPresentation } from "@shared/plan-proposal";
import { cn } from "@/lib/utils";

export function CoachPlanProposalContext({ proposal }: { proposal: PlanProposalPresentation }) {
  const t = useTranslations("AiCoachPage.decision");
  const format = useFormatter();
  const syncImpact = proposal.mode === "START" || proposal.mode === "SCHEDULE"
    ? t(proposal.mode === "START" ? "startSyncImpact" : "scheduleSyncImpact")
    : proposal.syncImpact;
  const hasEvidence = proposal.facts.length > 0;
  const hasImpact = proposal.estimatedLoadDelta != null || Boolean(syncImpact || proposal.effectiveFrom);
  if (!hasEvidence && !hasImpact) return null;

  return (
    <div className="@container rounded-card bg-surface p-4">
      <div className={cn("grid gap-4", hasEvidence && hasImpact && "@min-[32rem]:grid-cols-2")}>
        {hasEvidence ? (
          <section className="min-w-0">
            <header className={sectionHeaderInsetClassName}>
              <h3 className="text-xs font-semibold text-foreground">{t("evidence")}</h3>
            </header>
            <dl className="grid gap-2">
              {proposal.facts.map(({ type, label, value }, index) => (
                <div key={`${type}:${label}:${index}`} className="min-w-0 [overflow-wrap:anywhere]">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  {value != null ? <dd className="mt-1 text-sm font-medium tabular-nums text-foreground">{value}</dd> : null}
                </div>
              ))}
            </dl>
          </section>
        ) : null}
        {hasImpact ? (
          <section className="min-w-0">
            <header className={sectionHeaderInsetClassName}>
              <h3 className="text-xs font-semibold text-foreground">{t("expectedImpact")}</h3>
            </header>
            <dl className="flex flex-wrap gap-x-5 gap-y-2">
              {proposal.estimatedLoadDelta != null ? (
                <div>
                  <dt className="text-xs text-muted-foreground">{t("loadDelta")}</dt>
                  <dd className="text-lg font-semibold tabular-nums text-foreground">
                    {format.number(proposal.estimatedLoadDelta, { signDisplay: "exceptZero" })}
                  </dd>
                </div>
              ) : null}
              {syncImpact ? (
                <div className="min-w-0 flex-[1_1_9rem] [overflow-wrap:anywhere]">
                  <dt className="text-xs text-muted-foreground">{t("syncImpact")}</dt>
                  <dd className="mt-1 text-sm text-foreground">{syncImpact}</dd>
                </div>
              ) : null}
              {proposal.effectiveFrom ? (
                <div>
                  <dt className="text-xs text-muted-foreground">{t("startDate")}</dt>
                  <dd className="mt-1 text-sm tabular-nums text-foreground">{proposal.effectiveFrom}</dd>
                </div>
              ) : null}
            </dl>
          </section>
        ) : null}
      </div>
    </div>
  );
}
