"use client";

import { sectionHeaderClassName } from "@/components/ui/section-header";


import { useTranslations } from "next-intl";
import {
  Activity01Icon,
  CheckmarkCircle02Icon,
  Layers01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon, type HugeIconData } from "@/components/ui/huge-icon";
import type { PlanSummary } from "@/api/plans";
import { formatPlanLoadDisplay } from "@/components/plan/detail/plan-detail-utils";

/**
 * 计划维度的 estimated vs actual 复盘卡片
 * - 顶部三大块：完成率、负荷情况（actual/estimated）、顺延/跳过
 * - 课次状态另由共享 PlanCycleProgressChart 展示，不与负荷混用。
 */
export function PlanSummaryCard({
  summary,
  loading,
  className,
}: {
  summary: PlanSummary | undefined;
  loading?: boolean;
  className?: string;
}) {
  const t = useTranslations("PlanSummary");

  if (loading) {
    return (
      <section className={`rounded-card bg-card p-4 shadow-card ${className ?? ""}`}>
        <div className="h-4 w-24 rounded-xs bg-muted" />
        <div className="mt-3 h-32 w-full rounded-xs bg-surface" />
      </section>
    );
  }
  if (!summary) return null;

  const { totals } = summary;

  return (
    <section className={`rounded-surface ${className ?? ""}`}>
      <div className={`${sectionHeaderClassName}`}>
        <h2 className="text-subheading font-semibold text-foreground">{t("title")}</h2>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat
          icon={CheckmarkCircle02Icon}
          label={t("completionRate")}
          value={`${totals.completionRate}%`}
          hint={t("completionHint", {
            done: totals.doneCount,
            total: totals.workoutCount,
          })}
        />
        <Stat
          icon={Activity01Icon}
          label={t("complianceRate")}
          value={
            totals.complianceRate == null ? "—" : `${totals.complianceRate}%`
          }
          hint={t("complianceHint", {
            actual: formatPlanLoadDisplay(totals.actualLoad),
            expected: formatPlanLoadDisplay(totals.estimatedLoad),
          })}
        />
        {/* 第三张卡只展示 MOVED / SKIPPED；未完成（PLANNED + IN_PROGRESS）在执行统计。 */}
        <Stat
          icon={Layers01Icon}
          label={t("statusBreakdown")}
          value={`${totals.movedCount} / ${totals.skippedCount}`}
          hint={t("statusHint", {
            moved: totals.movedCount,
            skipped: totals.skippedCount,
          })}
        />
      </div>
    </section>
  );
}

function Stat({
  icon,
  label,
  value,
  hint,
}: {
  icon: HugeIconData;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="rounded-card bg-card p-4 shadow-card">
      <div className="flex items-center gap-2 text-caption text-muted-foreground">
        <HugeIcon icon={icon} className="h-4 w-4" />
        {label}
      </div>
      <div className="mt-1 text-title font-semibold tabular-nums">{value}</div>
      {hint ? (
        <div className="mt-1 text-caption tabular-nums text-muted-foreground">
          {hint}
        </div>
      ) : null}
    </div>
  );
}
