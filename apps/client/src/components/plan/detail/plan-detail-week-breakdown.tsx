import { isWorkoutDone, type PlanWorkout } from "@/api/plans";
import { PlanWorkoutListRow } from "@/components/plan/plan-workout-list-row";
import { WorkoutRenderer } from "@/components/workout/WorkoutRenderer";
import {
  formatSportTypeLabel,
  type DerivedWorkout,
  type TranslateFn,
  type WeekGroup,
} from "@/components/plan/detail/plan-detail-utils";
import {
  Panel,
  SectionTitle,
} from "@/components/plan/detail/plan-detail-panel";
import { formatWorkoutDuration } from "@/lib/workout-display-utils";
import { useTranslations } from "next-intl";

function WeekWorkoutChartPreview({ workout }: { workout: PlanWorkout }) {
  return (
    <div
      className="pointer-events-none h-12 w-[108px] shrink-0 overflow-hidden rounded-md"
      aria-hidden
    >
      <WorkoutRenderer
        className="h-full"
        workout={workout}
        density="COMPACT"
        chartHeight={48}
      />
    </div>
  );
}

function WeekWorkoutCard({
  workout,
  t,
  onOpenWorkout,
}: {
  workout: DerivedWorkout;
  t: TranslateFn;
  onOpenWorkout: (workout: DerivedWorkout) => void;
}) {
  const duration = formatWorkoutDuration(workout.summary.durationSeconds);
  const meta = [
    formatSportTypeLabel(t, workout.sportType),
    duration !== "--" ? duration : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <PlanWorkoutListRow
      displayKind={workout.displayKind}
      title={workout.title}
      subtitle={workout.description}
      meta={meta}
      statusLabel={workout.statusLabel}
      chart={<WeekWorkoutChartPreview workout={workout} />}
      onOpen={() => onOpenWorkout(workout)}
    />
  );
}

export function PlanDetailWeekBreakdown({
  weeks,
  planStartDate,
  t,
  onOpenWorkout,
}: {
  weeks: WeekGroup[];
  planStartDate?: string | null;
  t: TranslateFn;
  onOpenWorkout: (workout: DerivedWorkout) => void;
}) {
  const rollingT = useTranslations("RollingPlan");
  const firstPlanDay = planStartDate?.slice(0, 10);
  const hasWorkout = weeks.some((week) =>
    week.days.some((day) => day.workouts.length > 0),
  );

  return (
    <Panel className="flex min-h-0 flex-1 flex-col pc:h-[60dvh] pc:min-h-96 pc:flex-none">
      <SectionTitle title={t("weekBreakdown.title")} />
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        {!hasWorkout && !weeks.some((week) => week.days.some((day) => day.notGenerated)) ? (
          <div className="rounded-card bg-surface p-4">
            <div className="text-body font-semibold">{t("weekBreakdown.emptyPlanTitle")}</div>
            <p className="mt-1 text-caption leading-5 text-muted-foreground">
              {t("weekBreakdown.emptyPlanDescription")}
            </p>
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain pr-1 [-webkit-overflow-scrolling:touch]">
            <div className="space-y-4">
              {weeks.map((week) => {
                const days =
                  week.calendarRange && firstPlanDay
                    ? week.days.filter((day) => !day.dateKey || day.dateKey >= firstPlanDay)
                    : week.days;
                const weekWorkoutCount = week.days.reduce((sum, day) => sum + day.workouts.length, 0);
                const weekCompletedCount = week.days.reduce(
                  (sum, day) =>
                    sum + day.workouts.filter((item) => isWorkoutDone(item.status)).length,
                  0,
                );
                const notGenerated =
                  weekWorkoutCount === 0 && week.days.every((day) => day.notGenerated);

                return (
                  <div
                    key={week.weekIndex}
                    id={`plan-detail-week-${week.weekIndex}`}
                    className="rounded-surface bg-surface p-4"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="text-body font-semibold">
                          {week.calendarRange
                            ? `${days[0]?.dateKey ?? week.calendarRange.from} – ${week.calendarRange.through}`
                            : t("weekBreakdown.weekLabel", {
                                week: week.weekIndex,
                              })}
                        </div>
                        <div className="mt-1 text-caption tabular-nums text-muted-foreground">
                          {notGenerated
                            ? rollingT("notGenerated")
                            : t("weekBreakdown.completedMeta", {
                                done: weekCompletedCount,
                                total: weekWorkoutCount,
                              })}
                        </div>
                      </div>
                      <div className="rounded-badge bg-muted px-2 py-1 text-caption tabular-nums text-muted-foreground">
                        {notGenerated
                          ? "—"
                          : t("weekBreakdown.sessionsCount", {
                              count: weekWorkoutCount,
                            })}
                      </div>
                    </div>

                    <div className="mt-3 space-y-2">
                      {days.map((day) => (
                        <div
                          key={`${week.weekIndex}-${day.dayIndex}`}
                          className="rounded-card bg-card px-4 py-3 shadow-card"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="text-caption font-medium text-foreground">
                              {day.dayLabel}
                              {day.dateLabel ? (
                                <span className="ml-2 text-caption font-normal tabular-nums text-muted-foreground">
                                  {day.dateLabel}
                                </span>
                              ) : null}
                            </div>
                            <div className="text-caption tabular-nums text-muted-foreground">
                              {day.notGenerated && !day.workouts.length
                                ? "—"
                                : t("weekBreakdown.sessionsCount", {
                                    count: day.workouts.length,
                                  })}
                            </div>
                          </div>
                          {day.workouts.length === 0 ? (
                            <div className="mt-1 text-caption text-muted-foreground">
                              {day.notGenerated
                                ? rollingT("notGenerated")
                                : t("weekBreakdown.emptyDay")}
                            </div>
                          ) : (
                            <div className="mt-2 space-y-2">
                              {day.workouts.map((workout) => (
                                <WeekWorkoutCard
                                  key={workout.id}
                                  workout={workout}
                                  t={t}
                                  onOpenWorkout={onOpenWorkout}
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
}
