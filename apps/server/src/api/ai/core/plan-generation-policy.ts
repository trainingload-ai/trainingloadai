import type { assessPlanQuality } from '@shared/plan-quality';
import type { AiToolContext } from './tool.types';

type PlanQualityReport = ReturnType<typeof assessPlanQuality>;

const ESTIMATED_PLAN_CHECKS = new Set([
  'WEEK_TARGET_TRAINING_DAYS',
  'WEEK_TARGET_DURATION',
  'WEEK_TARGET_LOAD',
  'PHASE_TARGET_DURATION',
  'RECOVERY_NOT_REDUCED',
]);

/** Coach estimates remain review notes; structural and athlete constraints still block. */
export function reviewGeneratedPlanQuality<T extends PlanQualityReport>(ctx: AiToolContext, report: T): T {
  if (!ctx.planGenerationFirst) return report;
  const issues = report.issues.map(issue => {
    const targets = ctx.planSuitability?.latest?.weekTargets ?? [];
    const fixedTotal = issue.code === 'WEEK_TARGET_DURATION' &&
      targets.find(week => week.weekIndex === issue.weekIndex)?.durationPolicy === 'REQUIRED';
    return ESTIMATED_PLAN_CHECKS.has(issue.code) && !fixedTotal
      ? { ...issue, severity: 'WARNING' as const }
      : issue;
  });
  return { ...report, issues, valid: !issues.some(issue => issue.severity === 'ERROR') };
}
