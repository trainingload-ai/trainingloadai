"use client";

import { sectionHeaderInsetClassName } from "@/components/ui/section-header";


import { useTranslations } from "next-intl";
import type { PlanProposalPresentation } from "@shared/plan-proposal";
import { RollingMonthTargets } from "./rolling-month-targets";

export function RollingStartSummary({
  rolling,
  pending = false,
}: {
  rolling: NonNullable<PlanProposalPresentation["rolling"]>;
  pending?: boolean;
}) {
  const t = useTranslations("RollingPlan");
  const sportT = useTranslations("SportCatalog");
  return (
    <section className=" rounded-md bg-muted p-3 text-sm">
      <header className={sectionHeaderInsetClassName}>
        <h3 className="font-semibold">{t("title")}</h3>
      </header>
      <div className="flex flex-col space-y-2">
        <p>{rolling.policy.goal}</p>
        <p className="text-muted-foreground">
          {rolling.policy.sportTypes
            .map((sport) =>
              ["RUN", "CYCLING", "SWIM", "UNKNOWN"].includes(sport)
                ? sportT(
                    `families.${sport as "RUN" | "CYCLING" | "SWIM" | "UNKNOWN"}`,
                  )
                : sportT(
                    `sports.${sport === "STRENGTH" ? "STRENGTH_TRAINING" : sport}`,
                  ),
            )
            .join(" · ")}
        </p>
        <p className="text-muted-foreground">{t("automaticScope")}</p>
        <p className="text-muted-foreground">
          {rolling.generatedFrom} – {rolling.generatedThrough}
        </p>
        <p className="text-muted-foreground">
          {t(pending ? "plannedThrough" : "generatedThrough", {
            date: rolling.generatedThrough,
          })}
        </p>
        {rolling.monthStrategies.map((month) => (
          <div key={month.monthStart} className="space-y-1">
            <h4 className="font-medium">
              {t("monthDirection", { month: month.monthStart.slice(0, 7) })}
            </h4>
            <RollingMonthTargets
              month={month}
              effectiveFrom={rolling.generatedFrom}
              showWeeklyTargets
            />
          </div>
        ))}
            </div>
    </section>
  );
}
