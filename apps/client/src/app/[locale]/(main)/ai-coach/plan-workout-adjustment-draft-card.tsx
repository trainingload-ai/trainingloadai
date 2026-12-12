"use client";

import { sectionHeaderInsetClassName } from "@/components/ui/section-header";
import { PencilEdit01Icon } from "@hugeicons/core-free-icons";
import { useTranslations } from "next-intl";
import {
  normalizeAdjustmentSportType,
  type PlanWorkoutAdjustmentDraft,
} from "@/lib/plan-workout-adjustment-draft";
import { CoachReviewCard } from "./cards/coach-plan-review-card";
import { PlanWorkoutAdjustmentComparison } from "./plan-workout-adjustment-comparison";
import { CoachWorkoutPreview } from "./coach-workout-preview";

export function PlanWorkoutAdjustmentDraftCard({
  draft,
  alreadyApplied,
}: {
  draft: PlanWorkoutAdjustmentDraft;
  alreadyApplied?: boolean;
}) {
  const t = useTranslations("AiCoachPage.workoutAdjustment");
  const review = useTranslations("AiCoachPage.decision");
  const applied = alreadyApplied;

  return (
    <CoachReviewCard title={draft.title} summary={draft.reason} icon={PencilEdit01Icon}
      cardKind="workout-adjustment-review" status={applied ? t("applied") : review("reviewBadge")}
      facts={<span className="text-muted-foreground">{review("changed")} <strong className="text-foreground">1</strong></span>}
    >
      <PlanWorkoutAdjustmentComparison
        draft={draft}
        renderWorkout={(workout) => <CoachWorkoutPreview text={workout.text} sportType={normalizeAdjustmentSportType(workout.sportType)} />}
      />

      <div className="space-y-2">
        <header className={sectionHeaderInsetClassName}>
          <h3 className="text-caption font-medium text-muted-foreground">{t("changes")}</h3>
        </header>
        <div className="space-y-2 rounded-card bg-surface p-4">
          {draft.changes.map((change, index) => (
            <div
              key={`${change.field}-${index}`}
              className="text-body leading-5"
            >
              <span className="font-medium text-foreground">
                {t.has(`fields.${change.field}`)
                  ? t(`fields.${change.field}`)
                  : change.field}
              </span>
              <span className="text-muted-foreground">
                ：{change.before} → {change.after}
              </span>
              {change.reason ? (
                <span className="text-muted-foreground">
                  （{change.reason}）
                </span>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    </CoachReviewCard>
  );
}
