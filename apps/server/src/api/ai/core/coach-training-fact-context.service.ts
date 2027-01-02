import { sha256Hex, stableJson } from './ai-common.util';
import { Injectable, Optional } from '@nestjs/common';
import { PlanExecutionContextService } from '@/api/plan/plan-execution-context.service';
import { PlanWorkoutRepository } from '@/api/plan/persistence/plan-workout.repository';
import { UserQueryService } from '@/api/user/user-query.service';
import { parseLoadSourcesCsv } from '@/api/user/composed-user-profile';
import { TrainingDataCoverageQueryService } from './training-data-coverage-query.service';
import { ActivityIntensityEvidenceService } from './activity-intensity-evidence.service';
import { coachingSemanticValue } from './coach-fact-semantic';
import { dayOfWeekLabel, relativeDayAnchor } from './calendar-facts.util';

const RECENT_ACTIVITY_PREVIEW_LIMIT = 12;
const RECENT_ACTIVITY_WINDOW_DAYS = 90;

type SportWindowLoadSummary = {
  count: number;
  avgLoad: number | null;
  minLoad: number | null;
  maxLoad: number | null;
};

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

function buildActivitiesScope(
  activities: ReadonlyArray<{
    sportType?: string | null;
    actualLoad?: number | null;
  }>,
) {
  const buckets = new Map<
    string,
    {
      count: number;
      loadSum: number;
      scoredCount: number;
      min: number;
      max: number;
    }
  >();
  for (const activity of activities) {
    const sport = String(activity.sportType ?? 'UNKNOWN').trim() || 'UNKNOWN';
    const bucket = buckets.get(sport) ?? {
      count: 0,
      loadSum: 0,
      scoredCount: 0,
      min: Number.POSITIVE_INFINITY,
      max: Number.NEGATIVE_INFINITY,
    };
    bucket.count += 1;
    if (
      typeof activity.actualLoad === 'number' &&
      Number.isFinite(activity.actualLoad)
    ) {
      bucket.loadSum += activity.actualLoad;
      bucket.scoredCount += 1;
      if (activity.actualLoad < bucket.min) bucket.min = activity.actualLoad;
      if (activity.actualLoad > bucket.max) bucket.max = activity.actualLoad;
    }
    buckets.set(sport, bucket);
  }
  const bySportInWindow: Record<string, SportWindowLoadSummary> = {};
  for (const sport of [...buckets.keys()].sort()) {
    const bucket = buckets.get(sport)!;
    bySportInWindow[sport] = {
      count: bucket.count,
      avgLoad:
        bucket.scoredCount > 0
          ? roundOneDecimal(bucket.loadSum / bucket.scoredCount)
          : null,
      minLoad: bucket.scoredCount > 0 ? roundOneDecimal(bucket.min) : null,
      maxLoad: bucket.scoredCount > 0 ? roundOneDecimal(bucket.max) : null,
    };
  }
  return {
    previewCount: Math.min(RECENT_ACTIVITY_PREVIEW_LIMIT, activities.length),
    totalInWindow: activities.length,
    windowDays: RECENT_ACTIVITY_WINDOW_DAYS,
    hasMoreInWindow: activities.length > RECENT_ACTIVITY_PREVIEW_LIMIT,
    olderHistoryNotIncluded: true,
    bySportInWindow,
  };
}

function normalizeYmd(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isFinite(value.getTime())
      ? value.toISOString().slice(0, 10)
      : null;
  }
  const text = String(value).trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
}

/** Read current training owners without treating previous AI assessments as facts. */
@Injectable()
export class CoachTrainingFactContextService {
  constructor(
    private readonly execution: PlanExecutionContextService,
    private readonly coverage: TrainingDataCoverageQueryService,
    private readonly workouts: PlanWorkoutRepository,
    @Optional() private readonly users?: UserQueryService,
    @Optional()
    private readonly intensityEvidence?: ActivityIntensityEvidenceService,
  ) {}

  async build(userId: string, date: string, timezone: string) {
    const start = new Date(`${date}T00:00:00Z`);
    const [execution, activities, independent, profileRow] = await Promise.all([
      this.execution.buildContext({
        userId,
        surface: 'COACH_CHAT',
        anchorDate: date,
        timezone,
      }),
      this.coverage.recentActivityFacts(
        userId,
        new Date(start.getTime() - RECENT_ACTIVITY_WINDOW_DAYS * 86_400_000),
        1_001,
        timezone,
      ),
      this.workouts.findMany({
        where: {
          userId,
          planId: null,
          scheduledDate: {
            gte: start,
            lt: new Date(start.getTime() + 14 * 86_400_000),
          },
        },
        orderBy: [{ scheduledDate: 'asc' }, { id: 'asc' }],
        take: 101,
        select: {
          id: true,
          revision: true,
          name: true,
          sportType: true,
          status: true,
          scheduledDate: true,
          plannedDurationSeconds: true,
        },
      }),
      typeof this.users?.profiles === 'function'
        ? this.users
            .profiles()
            .findUnique({
              where: { userId },
              select: { loadSources: true },
            })
            .catch(() => null)
        : Promise.resolve(null),
    ]);
    const loadSources =
      typeof this.users?.profiles === 'function'
        ? parseLoadSourcesCsv(profileRow?.loadSources)
        : undefined;
    const normalizedIndependent = independent.map((workout) => {
      const scheduledDate = normalizeYmd(workout.scheduledDate);
      const dayOfWeek = scheduledDate
        ? dayOfWeekLabel(scheduledDate).dayOfWeek
        : undefined;
      const anchor = scheduledDate
        ? relativeDayAnchor(scheduledDate, date)
        : null;
      return {
        ...workout,
        scheduledDate,
        ...(dayOfWeek ? { dayOfWeek } : {}),
        ...(anchor
          ? { dayOffset: anchor.dayOffset, relativeDay: anchor.relativeDay }
          : {}),
      };
    });
    const activitiesScope = buildActivitiesScope(activities);
    const previewActivities = activities.slice(
      0,
      RECENT_ACTIVITY_PREVIEW_LIMIT,
    );
    const intensityFactsByHash = this.intensityEvidence
      ? await this.intensityEvidence.loadFactsForActivities(
          userId,
          previewActivities,
          3,
          {
            athleteTimezone: timezone,
            anchorLocalDate: date,
          },
        )
      : new Map();
    const enrichedActivities = previewActivities.map((activity) => {
      const intensityFacts = activity.hashId
        ? intensityFactsByHash.get(activity.hashId)
        : undefined;
      return intensityFacts ? { ...activity, intensityFacts } : activity;
    });
    return {
      truncated: independent.length > 100 || activities.length > 1_000,
      activityRevision: sha256Hex(
        stableJson(coachingSemanticValue(activities)),
      ),
      facts: coachingSemanticValue({
        plan: execution.plan,
        day: execution.day,
        tomorrow: execution.tomorrow,
        nextWorkouts: execution.nextWorkouts,
        load: execution.recentLoad,
        ...(loadSources ? { loadSources } : {}),
        ...(execution.pmcSnapshot
          ? { pmcSnapshot: execution.pmcSnapshot }
          : {}),
        ...(execution.currentMonth
          ? { currentMonth: execution.currentMonth }
          : {}),
        ...(execution.currentWeek
          ? { currentWeek: execution.currentWeek }
          : {}),
        ...(execution.weeklyLoadsLast4w
          ? { weeklyLoadsLast4w: execution.weeklyLoadsLast4w }
          : {}),
        ...(execution.scheduleAdherence
          ? { scheduleAdherence: execution.scheduleAdherence }
          : {}),
        workoutMatching: execution.workoutMatching,
        activitiesScope,
        activities: enrichedActivities,
        independent: normalizedIndependent,
        competitions: {
          upcoming: execution.competitionContext?.upcomingEvents,
          recent: execution.competitionContext?.recentEvents,
        },
      }),
    };
  }
}
