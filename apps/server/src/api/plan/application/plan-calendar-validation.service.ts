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
    const report = assessPlanSchedule(input);
    this.reject(report.issues);
    const touched = new Set(input.changedWorkoutIds);
    const candidate = input.workouts.map((w) => ({
      ...w,
      planId: input.planId,
      scheduledDate:
        input.projectDates || !w.scheduledDate
          ? addCalendarDays(input.startDate, w.dayOffset)
          : w.scheduledDate,
    }));
    const dates = [
      ...new Set(
        candidate.filter((w) => touched.has(w.id)).map((w) => w.scheduledDate),
      ),
    ];
    if (!dates.length && !input.validationRange)
      return { relatedConflicts: [] as RelatedCalendarConflict[] };
    const existing = await this.calendar.otherWorkouts(
      input.userId,
      input.planId,
      dates,
      input.validationRange,
      tx,
    );
    const others = input.replacesPlanId
      ? existing.filter((workout) => workout.planId !== input.replacesPlanId)
      : existing;
    if (input.validationRange) {
      for (const row of others.filter((w) => this.inCalendar(w))) {
        const date = ymd(row.scheduledDate)!;
        if (!dates.includes(date)) dates.push(date);
      }
    }
    const rows = [
      ...candidate,
      ...others
        .filter((w) => this.inCalendar(w))
        .map((w) => ({
          id: w.id,
          planId: w.planId,
          status: w.status,
          scheduledDate: ymd(w.scheduledDate)!,
          durationSeconds: w.plannedDurationSeconds,
        })),
    ];
    const relatedConflicts: RelatedCalendarConflict[] = others
      .filter((w) => this.inCalendar(w) && visible(w.status))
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
    this.reject(
      dates.flatMap((date) =>
        this.dailyIssues(
          [date],
          rows,
          this.dailyLimit(rulesAt(date).qualityContract, input.startDate, date),
        ),
      ),
    );
    // Other effective plans can impose a stricter athlete time budget too.
    await this.assertDates(input.userId, dates, rows, tx, {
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

  private dailyIssues(
    dates: string[],
    rows: Array<{
      status: string;
      scheduledDate: string;
      durationSeconds?: number | null;
    }>,
    minutes?: number,
  ): Issue[] {
    if (!minutes) return [];
    return dates.flatMap((date) => {
      const daily = rows.filter(
        (w) => visible(w.status) && w.scheduledDate === date,
      );
      // A course prescribed by distance has no exact duration; only known time counts against the limit.
      return daily.reduce((sum, w) => sum + (w.durationSeconds ?? 0), 0) >
        planDailyMinuteHardLimit(minutes) * 60
        ? [{ code: 'DAILY_TIME_BUDGET', date }]
        : [];
    });
  }

  private async assertDates(
    userId: string,
    dates: string[],
    rows: CalendarRow[],
    tx: PlanDb,
    options: {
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
      const activeDates = dates.filter(
        (d) =>
          start && d >= start && (!end || d <= end) && (!cutoff || d < cutoff),
      );
      for (const row of rows) {
        if (
          row.planId !== plan.id ||
          !changed.has(row.id) ||
          !visible(row.status) ||
          !activeDates.includes(row.scheduledDate)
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
        ...activeDates.flatMap((date) =>
          this.dailyIssues(
            [date],
            rows,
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
