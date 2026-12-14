import { PlanCalendarRepository } from '../persistence/plan-calendar.repository';
import { Injectable } from '@nestjs/common';
import { planScheduleInvalid } from './plan-schedule-error';
import {
  addCalendarDays,
  calendarIsoWeekday,
  assessPlanSchedule,
  scheduleDateConflict,
  createScheduleRuleResolver,
  type ScheduleConstraints,
  type ScheduledPlanWorkout,
} from '@shared/plan-calendar';
import {
  planDailyMinuteHardLimit,
  planRaceWeekAt,
  planDailyMinuteLimit,
  type PlanQualityContract,
} from '@shared/plan-quality';
import type { PlanDb } from '../persistence/plan-db';
import { scheduledReplacementCutoff } from '../persistence/plan.repository';

type Candidate = {
  userId: string;
  planId: string;
  replacesPlanId?: string;
  startDate: string;
  periodWeeks: number | null;
  planningMode?: 'FIXED' | 'ROLLING';
  workouts: ScheduledPlanWorkout[];
  changedWorkoutIds: string[];
  constraints?: ScheduleConstraints;
  qualityContract?: PlanQualityContract;
  projectDates?: boolean;
  validationRange?: { from: string; until: string };
  scheduleRuleMetadata?: unknown;
};
export type RelatedCalendarConflict = {
  code: string;
  date: string;
  workoutId: string;
  planId: string | null;
  name?: string | null;
  managed: false;
};
type CalendarRow = {
  id: string;
  planId: string | null;
  status: string;
  scheduledDate: string;
  durationSeconds?: number | null;
};
type Issue = { code: string; date?: string; workoutId?: string };
const visible = (status: string) => !['MOVED', 'SKIPPED'].includes(status);
const ymd = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;

/** All writers hold the athlete advisory lock before reading or writing their calendar. */
@Injectable()
export class PlanCalendarValidationService {
  constructor(private readonly calendar: PlanCalendarRepository) {}
  private reject(issues: Issue[]) {
    if (issues.length) {
      const summary = issues
        .slice(0, 5)
        .map((issue) =>
          issue.date ? `${issue.code}@${issue.date}` : issue.code,
        )
        .join(', ');
      throw planScheduleInvalid(issues, `PLAN_SCHEDULE_INVALID: ${summary}`);
    }
  }

  async assertCandidate(input: Candidate, tx: PlanDb) {
    const rulesAt = input.scheduleRuleMetadata
      ? createScheduleRuleResolver(input.scheduleRuleMetadata)
      : (_date: string) => ({
          constraints: input.constraints,
          qualityContract: input.qualityContract,
        });
    const touched = new Set(input.changedWorkoutIds);
    // Only project dayOffset dates when explicitly requested (e.g., draft activation
    // or new-plan projection). In incremental schedule checks on active plans, skip
    // historical unscheduled rows (scheduledDate == null) instead of fabricating dates.
    const candidate = input.projectDates
      ? input.workouts.map((w) => ({
          ...w,
          planId: input.planId,
          scheduledDate: addCalendarDays(input.startDate, w.dayOffset),
        }))
      : input.workouts.flatMap((w) => {
          if (!w.scheduledDate) return [];
          return [
            {
              ...w,
              planId: input.planId,
              scheduledDate: w.scheduledDate,
            },
          ];
        });
    // Materialize each projected date once. Both local rules and the athlete-wide
    // budget must evaluate the same final dates after swaps and activation.
    const report = assessPlanSchedule({
      ...input,
      workouts: candidate,
      projectDates: false,
    });
    this.reject(report.issues);
    const changedDates = new Set(
      candidate.filter((w) => touched.has(w.id)).map((w) => w.scheduledDate),
    );
    if (!changedDates.size && !input.validationRange)
      return { relatedConflicts: [] as RelatedCalendarConflict[] };
    const existing = await this.calendar.otherWorkouts(
      input.userId,
      input.planId,
      [...changedDates],
      input.validationRange,
      tx,
    );
    const others = existing.filter(
      (row) =>
        (!input.replacesPlanId || row.planId !== input.replacesPlanId) &&
        this.inCalendar(row),
    );
    if (input.validationRange) {
      for (const row of others) changedDates.add(ymd(row.scheduledDate)!);
    }
    const dates = [...changedDates];
    const rows = [
      ...candidate,
      ...others.map((w) => ({
        id: w.id,
        planId: w.planId,
        status: w.status,
        scheduledDate: ymd(w.scheduledDate)!,
        durationSeconds: w.plannedDurationSeconds,
      })),
    ];
    const relatedConflicts: RelatedCalendarConflict[] = others
      .filter((w) => visible(w.status))
      .flatMap((w) => {
        const date = ymd(w.scheduledDate)!;
        const code = scheduleDateConflict(date, rulesAt(date).constraints);
        return code
          ? [
              {
                code,
                date,
                workoutId: w.id,
                planId: w.planId,
                name: w.name,
                managed: false as const,
              },
            ]
          : [];
      });
    if (input.replacesPlanId) this.reject(relatedConflicts);
    const secondsByDate = this.sumDurations(rows);
    this.reject(
      dates.flatMap((date) =>
        this.dailyIssues(
          date,
          secondsByDate,
          this.dailyLimit(rulesAt(date).qualityContract, input.startDate, date),
        ),
      ),
    );
    // Other effective plans can impose a stricter athlete time budget too.
    await this.assertDates(input.userId, dates, rows, tx, {
      secondsByDate,
      excludePlanId: input.planId,
      replacesPlanId: input.replacesPlanId,
    });
    return { relatedConflicts };
  }

  async assertStored(userId: string, changedWorkoutIds: string[], tx: PlanDb) {
    if (!changedWorkoutIds.length) return;
    const changed = await this.calendar.changedDates(
      userId,
      changedWorkoutIds,
      tx,
    );
    const dates = [
      ...new Set(
        changed.flatMap((w) =>
          ymd(w.scheduledDate) ? [ymd(w.scheduledDate)!] : [],
        ),
      ),
    ];
    if (!dates.length) return;
    const rows = await this.calendar.workoutsOnDates(userId, dates, tx);
    await this.assertDates(
      userId,
      dates,
      rows
        .filter((w) => this.inCalendar(w))
        .map((w) => ({
          id: w.id,
          planId: w.planId,
          status: w.status,
          scheduledDate: ymd(w.scheduledDate)!,
          durationSeconds: w.plannedDurationSeconds,
        })),
      tx,
      { changedWorkoutIds },
    );
  }

  private inCalendar(w: {
    scheduledDate: Date | null;
    plan: {
      userId: string;
      status: string;
      startDate: Date | null;
      activationBlockedAt: Date | null;
      scheduledActivationAt: Date | null;
      supersedes: { userId: string; status: string } | null;
      supersededBy: {
        userId: string;
        status: string;
        startDate: Date | null;
        activationBlockedAt: Date | null;
        scheduledActivationAt: Date | null;
      } | null;
    } | null;
  }) {
    if (!w.plan) return true;
    if (!['ACTIVE', 'PAUSED', 'SCHEDULED'].includes(w.plan.status))
      return false;
    if (
      w.plan.status === 'SCHEDULED' &&
      (w.plan.activationBlockedAt ||
        !w.plan.scheduledActivationAt ||
        w.plan.supersedes?.userId !== w.plan.userId ||
        !['ACTIVE', 'PAUSED', 'COMPLETED'].includes(w.plan.supersedes.status))
    )
      return false;
    const date = ymd(w.scheduledDate);
    const start = ymd(w.plan.startDate);
    if (!date || (start && date < start)) return false;
    const cutoff = scheduledReplacementCutoff(
      w.plan.userId,
      w.plan.supersededBy,
    );
    return !cutoff || date < cutoff;
  }

  /** A RACE week holds the goal event, which the ordinary daily budget never truncates. */
  private dailyLimit(
    contract: PlanQualityContract | undefined,
    startDate: string | null | undefined,
    date: string,
  ) {
    return planRaceWeekAt(contract, startDate ?? undefined, date)
      ? undefined
      : planDailyMinuteLimit(contract, calendarIsoWeekday(date));
  }

  private sumDurations(rows: CalendarRow[]) {
    const totals = new Map<string, number>();
    for (const row of rows) {
      if (!visible(row.status)) continue;
      // Distance prescriptions may not have an exact duration.
      const date = row.scheduledDate;
      totals.set(date, (totals.get(date) ?? 0) + (row.durationSeconds ?? 0));
    }
    return totals;
  }

  private dailyIssues(
    date: string,
    secondsByDate: ReadonlyMap<string, number>,
    minutes?: number,
  ): Issue[] {
    return minutes &&
      (secondsByDate.get(date) ?? 0) > planDailyMinuteHardLimit(minutes) * 60
      ? [{ code: 'DAILY_TIME_BUDGET', date }]
      : [];
  }

  private async assertDates(
    userId: string,
    dates: string[],
    rows: CalendarRow[],
    tx: PlanDb,
    options: {
      secondsByDate?: ReadonlyMap<string, number>;
      excludePlanId?: string;
      replacesPlanId?: string;
      changedWorkoutIds?: string[];
    } = {},
  ) {
    const changed = new Set(options.changedWorkoutIds);
    const plans = await this.calendar.activePlans(
      userId,
      options.excludePlanId,
      tx,
    );
    if (!plans.length) return;
    const secondsByDate = options.secondsByDate ?? this.sumDurations(rows);
    const issues: Issue[] = [];
    for (const plan of plans) {
      if (plan.id === options.replacesPlanId) continue;
      const metadata = plan.generationMetadata as Record<
        string,
        unknown
      > | null;
      const rulesAt = createScheduleRuleResolver(metadata);
      const start = ymd(plan.startDate);
      const end =
        ymd(plan.endDate) ??
        (start && plan.planningMode !== 'ROLLING'
          ? addCalendarDays(start, plan.periodWeeks * 7 - 1)
          : null);
      const cutoff = scheduledReplacementCutoff(plan.userId, plan.supersededBy);
      const activeDates = new Set(
        dates.filter(
          (d) =>
            start &&
            d >= start &&
            (!end || d <= end) &&
            (!cutoff || d < cutoff),
        ),
      );
      for (const row of rows) {
        if (
          row.planId !== plan.id ||
          !changed.has(row.id) ||
          !visible(row.status) ||
          !activeDates.has(row.scheduledDate)
        )
          continue;
        const code = scheduleDateConflict(
          row.scheduledDate,
          rulesAt(row.scheduledDate).constraints,
        );
        if (code)
          issues.push({ code, date: row.scheduledDate, workoutId: row.id });
      }
      issues.push(
        ...[...activeDates].flatMap((date) =>
          this.dailyIssues(
            date,
            secondsByDate,
            this.dailyLimit(rulesAt(date).qualityContract, start, date),
          ),
        ),
      );
    }
    this.reject([
      ...new Map(issues.map((i) => [JSON.stringify(i), i])).values(),
    ]);
  }
}
