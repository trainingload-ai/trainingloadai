import { coachingSemanticValue } from '../core/coach-fact-semantic';
import { CoachFactContextService } from '../core/coach-fact-context.service';
import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  FEATURE_ACCESS_POLICY,
  type FeatureAccessPolicy,
} from '@/access/feature-access-policy.port';
import { featureAllowed } from '@/access/feature-access.types';
import { PlanExecutionContextService } from '@/api/plan/plan-execution-context.service';
import { PlanCalendarDraftService } from '@/api/plan/application/plan-calendar-draft.service';
import { PlanWorkoutRepository } from '@/api/plan/persistence/plan-workout.repository';
import { PrismaService } from '@/prisma/prisma.service';
import type { CalendarWorkingDraft } from '@shared/plan-calendar-draft';
import { sha256Hex, stableJson } from '../core/ai-common.util';
import { CoachAssessmentCaseQueryService } from '../athlete-state/coach-assessment-case-query.service';
import { CoachStateContextService } from '../coach-state-context.service';
import {
  TrainingDataCoverageQueryService,
  toAgentTrainingDataCoverageSnapshot,
} from '../core/training-data-coverage-query.service';
import { WeatherContextService } from '@/weather/weather-context.service';
import type { TodayWeatherLocation } from '@/weather/weather.types';
import { RuntimeCapabilityService } from '@/runtime-capabilities/runtime-capability.service';
import { TodaySuggestionEngagementService } from './today-suggestion-engagement.service';
import {
  isRelevantTodaySuggestionDecision,
  todaySuggestionCoachAvailable,
  TODAY_SUGGESTION_POLICY_VERSION,
} from './today-suggestion.types';
import type {
  TodaySuggestionConstraintCode,
  TodaySuggestionConstraintProjection,
  TodaySuggestionDayMarkerFact,
  TodaySuggestionPendingDraftFact,
  TodaySuggestionPendingDraftItemFact,
  TodaySuggestionWorkoutFact,
} from './today-suggestion.types';

import { nextDate, todaySuggestionTimeContext } from './today-suggestion-time';
import { calendarDateInTimezone } from '@/timezone/athlete-timezone';
export {
  todaySuggestionTimeContext,
  todaySuggestionValidUntil,
} from './today-suggestion-time';

function workoutFact(
  workout: Awaited<
    ReturnType<PlanExecutionContextService['buildContext']>
  >['day']['plannedWorkouts'][number],
): TodaySuggestionWorkoutFact {
  return {
    id: workout.id,
    planId: workout.planId ?? null,
    scheduledDate: workout.scheduledDate,
    name:
      String(workout.name ?? '').trim() ||
      String(workout.notes ?? '').trim() ||
      String(workout.text ?? '')
        .trim()
        .slice(0, 100) ||
      'Workout',
    sportType: String(workout.sportType ?? 'UNKNOWN').toUpperCase(),
    status: String(workout.status ?? '').toUpperCase(),
    plannedDurationSeconds: workout.plannedDurationSeconds,
    linkedActivityCount: workout.linkedActivities.length,
    ...(typeof workout.revision === 'number'
      ? { revision: workout.revision }
      : {}),
    ...(workout.updatedAt ? { updatedAt: workout.updatedAt } : {}),
  };
}

function snapshotRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function snapshotDate(snapshot: Record<string, unknown> | null): string | null {
  const raw = snapshot?.scheduledDate;
  if (typeof raw === 'string' && raw.trim()) return raw.trim().slice(0, 10);
  if (raw instanceof Date) return raw.toISOString().slice(0, 10);
  return null;
}

function snapshotDurationMinutes(
  snapshot: Record<string, unknown> | null,
): number | null {
  if (!snapshot) return null;
  const direct = Number(snapshot.plannedDurationSeconds);
  if (Number.isFinite(direct) && direct > 0) return Math.round(direct / 60);
  const summary = snapshotRecord(snapshot.summary);
  const summarySec = Number(summary?.durationSeconds);
  if (Number.isFinite(summarySec) && summarySec > 0) {
    return Math.round(summarySec / 60);
  }
  return null;
}

function projectPendingCalendarDraft(
  draft: CalendarWorkingDraft | null,
  todayDate: string,
  tomorrowDate: string,
): TodaySuggestionPendingDraftFact | null {
  if (!draft || !Array.isArray(draft.edits) || draft.edits.length === 0) {
    return null;
  }
  const windowDates = new Set([todayDate, tomorrowDate]);
  const workouts = draft.workouts ?? {};
  const afterWorkouts = draft.afterWorkouts ?? {};
  const affectingTodayOrTomorrow: TodaySuggestionPendingDraftItemFact[] = [];
  for (const edit of draft.edits) {
    if (edit.kind === 'ADD') {
      const targetDate = edit.targetDate?.slice(0, 10) ?? null;
      if (!targetDate || !windowDates.has(targetDate)) continue;
      const after = snapshotRecord(afterWorkouts[edit.candidateKey]);
      affectingTodayOrTomorrow.push({
        kind: 'ADD',
        id: edit.candidateKey,
        name:
          String(edit.workout?.name ?? '').trim() ||
          String(after?.name ?? '').trim() ||
          null,
        sportType:
          String(edit.workout?.sportType ?? after?.sportType ?? '')
            .trim()
            .toUpperCase() || null,
        originalDate: null,
        targetDate,
        durationMinutes: snapshotDurationMinutes(after),
      });
    } else if (edit.kind === 'UPDATE') {
      const before = snapshotRecord(workouts[edit.workoutId]);
      const after = snapshotRecord(afterWorkouts[edit.workoutId]);
      const originalDate = snapshotDate(before);
      const targetDate = edit.targetDate?.slice(0, 10) ?? originalDate;
      if (
        !(originalDate && windowDates.has(originalDate)) &&
        !(targetDate && windowDates.has(targetDate))
      ) {
        continue;
      }
      affectingTodayOrTomorrow.push({
        kind: 'UPDATE',
        id: edit.workoutId,
        name:
          String(edit.workout?.name ?? '').trim() ||
          String(after?.name ?? before?.name ?? '').trim() ||
          null,
        sportType:
          String(
            edit.workout?.sportType ??
              after?.sportType ??
              before?.sportType ??
              '',
          )
            .trim()
            .toUpperCase() || null,
        originalDate,
        targetDate,
        durationMinutes:
          snapshotDurationMinutes(after) ?? snapshotDurationMinutes(before),
      });
    } else {
      const before = snapshotRecord(workouts[edit.workoutId]);
      const originalDate = snapshotDate(before);
      if (!originalDate || !windowDates.has(originalDate)) continue;
      affectingTodayOrTomorrow.push({
        kind: edit.kind,
        id: edit.workoutId,
        name: String(before?.name ?? '').trim() || null,
        sportType:
          String(before?.sportType ?? '')
            .trim()
            .toUpperCase() || null,
        originalDate,
        targetDate: null,
        durationMinutes: snapshotDurationMinutes(before),
      });
    }
  }
  return {
    draftId: draft.id,
    revision: draft.revision,
    stage: draft.stage,
    totalEditCount: draft.edits.length,
    affectingTodayOrTomorrow,
  };
}

function computeTrainingFactVersion(input: {
  date: string;
  dayMarkers: Array<{ date: string; type: string; note: string | null }>;
  workouts: Array<{
    id: string;
    scheduledDate: string | null;
    status: string;
    revision?: number | null;
  }>;
  pendingDraft: { id: string; revision: number; stage: string } | null;
  assessment: {
    id: string;
    state: string;
    decisionReadiness: string;
    evidenceHash: string;
  } | null;
}): string {
  const normalizedMarkers = [...input.dayMarkers]
    .map((marker) => ({
      date: marker.date.slice(0, 10),
      type: String(marker.type).toUpperCase(),
      note: marker.note?.trim() || null,
    }))
    .sort((a, b) =>
      `${a.date}:${a.type}:${a.note ?? ''}`.localeCompare(
        `${b.date}:${b.type}:${b.note ?? ''}`,
      ),
    );
  const normalizedWorkouts = [...input.workouts]
    .map((workout) => ({
      id: workout.id,
      scheduledDate: workout.scheduledDate?.slice(0, 10) ?? null,
      status: String(workout.status).toUpperCase(),
      revision: typeof workout.revision === 'number' ? workout.revision : 0,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return sha256Hex(
    stableJson({
      policy: 'today-training-fact-version-v1',
      date: input.date,
      dayMarkers: normalizedMarkers,
      workouts: normalizedWorkouts,
      pendingDraft: input.pendingDraft,
      assessment: input.assessment,
    }),
  );
}

const DAY_MARKER_CONSTRAINT_BY_TYPE: Partial<
  Record<TodaySuggestionDayMarkerFact['type'], TodaySuggestionConstraintCode>
> = {
  REST: 'TODAY_DAY_MARKER_REST',
  SICK: 'TODAY_DAY_MARKER_SICK',
  INJURED: 'TODAY_DAY_MARKER_INJURED',
  VACATION: 'TODAY_DAY_MARKER_VACATION',
};

@Injectable()
export class TodaySuggestionConstraintProjector {
  constructor(
    private readonly planExecution: PlanExecutionContextService,
    private readonly coachState: CoachStateContextService,
    private readonly assessmentCases: CoachAssessmentCaseQueryService,
    private readonly trainingDataCoverage: TrainingDataCoverageQueryService,
    private readonly weatherContext: WeatherContextService,
    private readonly runtimeCapabilities: RuntimeCapabilityService,
    @Inject(FEATURE_ACCESS_POLICY)
    private readonly featureAccess: FeatureAccessPolicy,
    private readonly engagement: TodaySuggestionEngagementService,
    private readonly workouts: PlanWorkoutRepository,
    @Optional() private readonly facts?: CoachFactContextService,
    @Optional() private readonly prisma?: PrismaService,
    @Optional() private readonly calendarDrafts?: PlanCalendarDraftService,
  ) {}

  private async hasFeature(userId: string) {
    const access = await this.featureAccess.evaluate(userId, [
      'ai.todaySuggestion',
    ]);
    return featureAllowed(access, 'ai.todaySuggestion');
  }

  private async readLightweightTrainingFactVersion(
    userId: string,
    date: string,
  ): Promise<string | null> {
    if (!this.prisma) return null;
    const tomorrowDate = nextDate(date);
    const start = new Date(`${date}T00:00:00Z`);
    const end = new Date(`${tomorrowDate}T00:00:00Z`);
    try {
      const [markers, workouts, draft, assessment] = await Promise.all([
        typeof this.prisma.calendarDayMarker?.findMany === 'function'
          ? this.prisma.calendarDayMarker.findMany({
              where: {
                userId,
                date: { gte: start, lte: end },
              },
              select: { date: true, type: true, note: true },
            })
          : Promise.resolve([]),
        typeof this.workouts?.findMany === 'function'
          ? this.workouts.findMany({
              where: {
                userId,
                scheduledDate: { gte: start, lte: end },
                OR: [{ planId: null }, { plan: { status: 'ACTIVE' } }],
              },
              select: {
                id: true,
                scheduledDate: true,
                status: true,
                revision: true,
              },
            })
          : Promise.resolve([]),
        typeof this.prisma.planCalendarDraft?.findFirst === 'function'
          ? this.prisma.planCalendarDraft.findFirst({
              where: {
                userId,
                current: true,
              },
              orderBy: { updatedAt: 'desc' },
              select: { id: true, revision: true, data: true },
            })
          : Promise.resolve(null),
        typeof this.prisma.athleteStateAssessment?.findFirst === 'function'
          ? this.prisma.athleteStateAssessment.findFirst({
              where: {
                userId,
                supersededAt: null,
                expiresAt: { gt: new Date() },
              },
              orderBy: [{ asOf: 'desc' }, { createdAt: 'desc' }],
              select: {
                id: true,
                state: true,
                decisionReadiness: true,
                evidenceHash: true,
              },
            })
          : Promise.resolve(null),
      ]);
      return computeTrainingFactVersion({
        date,
        dayMarkers: (markers ?? []).map((marker) => ({
          date:
            marker.date instanceof Date
              ? marker.date.toISOString().slice(0, 10)
              : String(marker.date).slice(0, 10),
          type: String(marker.type),
          note: marker.note?.trim() || null,
        })),
        workouts: (workouts ?? []).map((workout) => ({
          id: workout.id,
          scheduledDate:
            workout.scheduledDate instanceof Date
              ? workout.scheduledDate.toISOString().slice(0, 10)
              : workout.scheduledDate
                ? String(workout.scheduledDate).slice(0, 10)
                : null,
          status: String(workout.status),
          revision: workout.revision,
        })),
        pendingDraft: (() => {
          if (!draft) return null;
          const draftData =
            draft.data &&
            typeof draft.data === 'object' &&
            !Array.isArray(draft.data)
              ? (draft.data as { stage?: unknown; edits?: unknown })
              : null;
          const stage =
            typeof draftData?.stage === 'string' ? draftData.stage : '';
          const edits = Array.isArray(draftData?.edits) ? draftData.edits : [];
          if (!edits.length || ['APPLIED', 'DISCARDED'].includes(stage)) {
            return null;
          }
          return { id: draft.id, revision: draft.revision, stage };
        })(),
        assessment: assessment
          ? {
              id: assessment.id,
              state: String(assessment.state),
              decisionReadiness: String(assessment.decisionReadiness),
              evidenceHash: assessment.evidenceHash,
            }
          : null,
      });
    } catch {
      return null;
    }
  }

  async readCacheContext(
    userId: string,
    fallbackTimezone = 'UTC',
  ): Promise<{
    timezone: string | null;
    allowed: boolean;
    memoryRevision?: string | null;
    trainingFactVersion?: string | null;
  }> {
    const [featureAllowed, timezone] = await Promise.all([
      this.hasFeature(userId),
      this.planExecution.preferredTimezone(userId),
    ]);
    const allowed = todaySuggestionCoachAvailable({
      featureAllowed,
      aiState: this.runtimeCapabilities.snapshot().capabilities.ai.state,
    });
    if (!allowed || !this.facts) return { timezone, allowed };
    const effectiveTimezone = timezone ?? fallbackTimezone;
    const date = calendarDateInTimezone(new Date(), effectiveTimezone);
    const [memoryRevision, trainingFactVersion] = await Promise.all([
      this.facts.memoryRevision(userId, effectiveTimezone).catch(() => null),
      this.prisma
        ? this.readLightweightTrainingFactVersion(userId, date)
        : Promise.resolve(undefined),
    ]);
    return {
      timezone,
      allowed,
      memoryRevision,
      ...(trainingFactVersion !== undefined ? { trainingFactVersion } : {}),
    };
  }

  async project(args: {
    userId: string;
    locale: string;
    timezone?: string | null;
    location?: TodayWeatherLocation | null;
    allowAi: boolean;
    allowWithoutConsent?: boolean;
    excludeMemorySourceMessageId?: string;
  }): Promise<TodaySuggestionConstraintProjection> {
    const [execution, pendingInquiry, coverage, featureAllowedForUser] =
      await Promise.all([
        this.planExecution.buildContext({
          userId: args.userId,
          surface: 'HOME_TODAY',
          timezone: args.timezone,
        }),
        this.assessmentCases.pendingInquiry(args.userId),
        this.trainingDataCoverage.activityEvidence({
          userId: args.userId,
          windowDays: 35,
        }),
        this.hasFeature(args.userId),
      ]);
    const date = execution.anchor.anchorDate;
    const tomorrowDate = nextDate(date);
    const runtime = this.runtimeCapabilities.snapshot();
    const aiCapability = runtime.capabilities.ai;
    const timezone = execution.anchor.timezone;
    const timeContext = todaySuggestionTimeContext(date, timezone);
    const [
      rawCoachState,
      userFeedback,
      independent,
      recentActivities,
      rawDayMarkers,
      rawPendingDraft,
      weather,
      sharedFacts,
    ] = await Promise.all([
      this.coachState.build({
        userId: args.userId,
        contextId: execution.contextId,
        anchorDate: execution.anchor.anchorDate,
        recentEvents: execution.recentEvents,
      }),
      this.engagement.feedbackForDate(args.userId, execution.anchor.anchorDate),
      this.workouts.findMany({
        where: {
          userId: args.userId,
          planId: null,
          scheduledDate: {
            gte: new Date(`${date}T00:00:00Z`),
            lte: new Date(`${tomorrowDate}T00:00:00Z`),
          },
        },
        orderBy: [{ scheduledDate: 'asc' }, { sessionIndex: 'asc' }],
        select: {
          id: true,
          planId: true,
          scheduledDate: true,
          name: true,
          notes: true,
          text: true,
          sportType: true,
          status: true,
          plannedDurationSeconds: true,
          revision: true,
          updatedAt: true,
          _count: { select: { links: { where: { unlinkedAt: null } } } },
        },
      }),
      this.trainingDataCoverage.recentActivityFacts(
        args.userId,
        new Date(Date.parse(`${date}T00:00:00Z`) - 35 * 86_400_000),
      ),
      this.prisma?.calendarDayMarker?.findMany
        ? this.prisma.calendarDayMarker.findMany({
            where: {
              userId: args.userId,
              date: {
                gte: new Date(`${date}T00:00:00Z`),
                lte: new Date(`${tomorrowDate}T00:00:00Z`),
              },
            },
            orderBy: [{ date: 'asc' }, { type: 'asc' }],
            select: { date: true, type: true, note: true, updatedAt: true },
          })
        : Promise.resolve([]),
      execution.plan?.id && this.calendarDrafts?.current
        ? this.calendarDrafts
            .current(args.userId, execution.plan.id)
            .then((draft) => ({ status: 'AVAILABLE' as const, draft }))
            .catch(() => ({
              status: 'UNAVAILABLE' as const,
              draft: null,
            }))
        : Promise.resolve({ status: 'AVAILABLE' as const, draft: null }),
      args.location
        ? this.weatherContext.getTodayWeatherContext({
            userId: args.userId,
            locale: args.locale,
            timezone: timezone || 'UTC',
            location: args.location,
          })
        : Promise.resolve({
            impact: { status: 'unavailable' as const },
            attribution: null,
          }),
      this.facts
        ? this.facts.build({
            userId: args.userId,
            date,
            timezone: timezone || 'UTC',
            allowAi: args.allowAi && featureAllowedForUser,
            allowWithoutConsent: args.allowWithoutConsent,
            excludeMemorySourceMessageId: args.excludeMemorySourceMessageId,
          })
        : Promise.resolve(null),
    ]);
    const dayMarkers: TodaySuggestionDayMarkerFact[] = (rawDayMarkers ?? []).map(
      (marker) => ({
        date:
          marker.date instanceof Date
            ? marker.date.toISOString().slice(0, 10)
            : String(marker.date).slice(0, 10),
        type: String(marker.type).toUpperCase() as TodaySuggestionDayMarkerFact['type'],
        note: marker.note?.trim() || null,
        updatedAt:
          marker.updatedAt instanceof Date
            ? marker.updatedAt.toISOString()
            : marker.updatedAt
              ? String(marker.updatedAt)
              : null,
      }),
    );
    const pendingCalendarDraftReadStatus = rawPendingDraft.status;
    const pendingCalendarDraft = projectPendingCalendarDraft(
      rawPendingDraft.draft,
      date,
      tomorrowDate,
    );
    const coachState = sharedFacts
      ? this.coachState.forFactRevision(
          rawCoachState,
          sharedFacts.revision,
          sharedFacts.memory?.semanticRevision ?? null,
        )
      : rawCoachState;
    const allowAi = args.allowAi && sharedFacts?.status !== 'DISABLED';
    const todayWorkouts = execution.day.plannedWorkouts.map(workoutFact);
    const tomorrowWorkouts =
      execution.tomorrow.plannedWorkouts.map(workoutFact);
    for (const row of independent) {
      const scheduledDate =
        row.scheduledDate?.toISOString().slice(0, 10) ?? null;
      const fact: TodaySuggestionWorkoutFact = {
        id: row.id,
        planId: null,
        scheduledDate,
        name:
          row.name?.trim() ||
          row.notes?.trim() ||
          row.text.slice(0, 100) ||
          'Workout',
        sportType: row.sportType,
        status: row.status,
        plannedDurationSeconds: row.plannedDurationSeconds,
        linkedActivityCount: row._count.links,
        revision: row.revision,
        updatedAt: row.updatedAt.toISOString(),
      };
      (scheduledDate === date ? todayWorkouts : tomorrowWorkouts).push(fact);
    }
    const needsCoverageDiagnosis =
      !recentActivities.length ||
      coverage.activities.processing.some((row) => row.count > 0);
    const coverageDiagnosis = needsCoverageDiagnosis
      ? toAgentTrainingDataCoverageSnapshot(
          await this.trainingDataCoverage.snapshot({
            userId: args.userId,
            windowDays: 35,
          }),
        )
      : null;
    const constraints: TodaySuggestionConstraintCode[] = [];
    const latestReadyAt = coverage.activities.latestReadyAt;
    const daysSinceLatestReady = latestReadyAt
      ? Math.max(
          0,
          Math.floor(
            (Date.parse(`${date}T00:00:00.000Z`) - Date.parse(latestReadyAt)) /
              86_400_000,
          ),
        )
      : null;
    if (!latestReadyAt) constraints.push('NEVER_RECORDED_ACTIVITY');
    if (daysSinceLatestReady != null && daysSinceLatestReady > 30) {
      constraints.push('LAST_ACTIVITY_OVER_30_DAYS');
    }
    if (coverage.activities.processing.some((row) => row.count > 0)) {
      constraints.push('ACTIVITY_PROCESSING_PENDING');
    }
    if (!execution.plan) constraints.push('NO_ACTIVE_PLAN');
    const scheduledToday = todayWorkouts.filter(
      (workout) => workout.status !== 'MOVED',
    );
    if (
      scheduledToday.length > 0 &&
      scheduledToday.every((workout) => workout.status === 'DONE')
    ) {
      constraints.push('TODAY_WORKOUT_COMPLETED');
    }
    if (
      todayWorkouts.some((workout) =>
        ['PLANNED', 'IN_PROGRESS'].includes(workout.status),
      )
    ) {
      constraints.push('TODAY_WORKOUT_AVAILABLE');
    }
    for (const marker of dayMarkers) {
      if (marker.date !== date) continue;
      const code = DAY_MARKER_CONSTRAINT_BY_TYPE[marker.type];
      if (code && !constraints.includes(code)) {
        constraints.push(code);
      }
    }
    if (pendingInquiry) constraints.push('WAITING_FOR_USER');
    if (coverageDiagnosis?.signals.syncInProgress)
      constraints.push('WAITING_FOR_DATA');
    const relevantDecisions = coachState.decisions.filter(
      isRelevantTodaySuggestionDecision,
    );
    const highConcern =
      String(coachState.athleteState?.state ?? '').toUpperCase() ===
        'HIGH_CONCERN' ||
      relevantDecisions.some(
        (decision) =>
          decision.riskTier === 'HIGH' &&
          decision.basisCoverage !== 'UNVERIFIED' &&
          decision.stateRole === 'ACTIVE_PROPOSAL' &&
          ['TODAY', 'TOMORROW'].includes(decision.relevance),
      );
    if (highConcern) constraints.push('HIGH_CONCERN');
    if (!allowAi) constraints.push('AI_DISABLED');
    if (!featureAllowedForUser) constraints.push('ACCESS_DENIED');

    const dayActivities = [
      ...execution.day.linkedActivities,
      ...execution.day.unlinkedActivities,
    ].sort((left, right) =>
      String(right.startTime ?? '').localeCompare(String(left.startTime ?? '')),
    );
    const latestActivity = dayActivities[0] ?? null;
    const activeDecision = relevantDecisions.find(
      (decision) => decision.stateRole === 'ACTIVE_PROPOSAL',
    );
    // The agent sees the current document. Keep its cache dependency separate
    // from the shared fact scopes that protect in-flight Coach conversations.
    const memoryRevision = sharedFacts?.memory?.semanticRevision;
    const factProjection = {
      policyVersion: TODAY_SUGGESTION_POLICY_VERSION,
      sharedFactRevision: sharedFacts?.revision ?? null,
      memoryRevision,
      date,
      timezone,
      execution: coachingSemanticValue({
        day: execution.day,
        tomorrow: execution.tomorrow,
        load: execution.recentLoad,
        competition: execution.competitionContext,
      }),
      workoutMatching: execution.workoutMatching ?? [],
      plan: execution.plan
        ? {
            id: execution.plan.id,
            status: execution.plan.status,
            title: execution.plan.title,
            goal: execution.plan.goal,
            currentWeekIndex: execution.plan.currentWeekIndex,
            updatedAt: execution.plan.updatedAt,
          }
        : null,
      todayWorkouts: todayWorkouts.map((workout) => ({
        id: workout.id,
        status: workout.status,
        scheduledDate: workout.scheduledDate,
        linkedActivityCount: workout.linkedActivityCount,
        revision: workout.revision,
        updatedAt: workout.updatedAt,
      })),
      tomorrowWorkouts: tomorrowWorkouts.map((workout) => ({
        id: workout.id,
        status: workout.status,
        scheduledDate: workout.scheduledDate,
        revision: workout.revision,
        updatedAt: workout.updatedAt,
      })),
      dayMarkers: dayMarkers.map((marker) => ({
        date: marker.date,
        type: marker.type,
        note: marker.note,
        updatedAt: marker.updatedAt,
      })),
      pendingCalendarDraft,
      pendingCalendarDraftReadStatus,
      coachState: coachingSemanticValue(coachState.athleteState),
      decisions: relevantDecisions.map((decision) => ({
        id: decision.id,
        state: decision.state,
        relevance: decision.relevance,
        appliedAt: decision.appliedAt,
      })),
      coverage: {
        latestReadyAt,
        readyCount: coverage.activities.readyCount,
        processing: coverage.activities.processing,
      },
      recentActivities,
      coverageDiagnosis: coverageDiagnosis
        ? {
            signals: coverageDiagnosis.signals,
            integrations: coverageDiagnosis.integrations,
          }
        : null,
      coachReadStatus: coachState.decisionReadStatus,
      assessmentReadStatus: coachState.assessmentReadStatus,
      assessmentCoverage: coachState.assessmentCoverage,
      coachReviews: coachState.recentReviews.map((review) => ({
        type: review.type,
        outcome: review.outcome,
        decision: review.decision,
        action: review.action,
        targetWorkoutId: review.targetWorkoutId,
        sourceWorkoutId: review.sourceWorkoutId,
        targetDate: review.targetDate,
        evidenceCodes: review.evidenceCodes,
      })),
      allowAi,
      featureAllowed: featureAllowedForUser,
      edition: process.env.DEPLOYMENT_MODE === 'cloud' ? 'cloud' : 'self-host',
      aiConfiguration: {
        state: aiCapability.state,
        provider: aiCapability.provider,
        defaultModel: process.env.AI_DEFAULT_MODEL?.trim() || null,
        reasoningModel: process.env.AI_REASONING_MODEL?.trim() || null,
        webSearchEnabled: process.env.AI_WEB_SEARCH_ENABLED === 'true',
      },
      userFeedback,
    };
    const constraintProjection = {
      constraints: [...constraints].sort(),
      athleteState: coachingSemanticValue(coachState.athleteState),
      pendingQuestionId: pendingInquiry?.questionId ?? null,
      dayMarkers: dayMarkers.map((marker) => ({
        date: marker.date,
        type: marker.type,
        note: marker.note,
      })),
      pendingCalendarDraft: pendingCalendarDraft
        ? {
            draftId: pendingCalendarDraft.draftId,
            revision: pendingCalendarDraft.revision,
            stage: pendingCalendarDraft.stage,
            totalEditCount: pendingCalendarDraft.totalEditCount,
            affectingTodayOrTomorrow:
              pendingCalendarDraft.affectingTodayOrTomorrow,
          }
        : null,
      pendingCalendarDraftReadStatus,
    };
    const continuityProjection = {
      constraints: [...constraints].sort(),
      planId: execution.plan?.id ?? null,
      planUpdatedAt: execution.plan?.updatedAt ?? null,
      todayWorkouts: todayWorkouts.map((workout) => ({
        id: workout.id,
        status: workout.status,
        linkedActivityCount: workout.linkedActivityCount,
      })),
      dayMarkers: dayMarkers.map((marker) => ({
        date: marker.date,
        type: marker.type,
        note: marker.note,
      })),
      pendingCalendarDraftRevision: pendingCalendarDraft?.revision ?? null,
      pendingCalendarDraftReadStatus,
      latestReadyAt,
      coachState: coachingSemanticValue(coachState.athleteState),
      activeDecisionId: activeDecision?.id ?? null,
    };
    const trainingFactVersion =
      this.prisma && pendingCalendarDraftReadStatus === 'AVAILABLE'
        ? computeTrainingFactVersion({
            date,
            dayMarkers,
            workouts: [...todayWorkouts, ...tomorrowWorkouts],
            pendingDraft: pendingCalendarDraft
              ? {
                  id: pendingCalendarDraft.draftId,
                  revision: pendingCalendarDraft.revision,
                  stage: pendingCalendarDraft.stage,
                }
              : null,
            assessment: rawCoachState.athleteState
              ? {
                  id: rawCoachState.athleteState.assessmentId,
                  state: rawCoachState.athleteState.state,
                  decisionReadiness:
                    rawCoachState.athleteState.decisionReadiness,
                  evidenceHash: rawCoachState.athleteState.evidenceHash,
                }
              : null,
          })
        : null;
    const requiredToolNames =
      !coverageDiagnosis &&
      constraints.some((constraint) =>
        [
          'NEVER_RECORDED_ACTIVITY',
          'LAST_ACTIVITY_OVER_30_DAYS',
          'ACTIVITY_PROCESSING_PENDING',
        ].includes(constraint),
      )
        ? ['training.data_coverage']
        : [];
    const edition =
      process.env.DEPLOYMENT_MODE === 'cloud' ? 'cloud' : 'self-host';
    return {
      userId: args.userId,
      locale: args.locale,
      date,
      timezone,
      edition,
      allowAi,
      featureAllowed: featureAllowedForUser,
      factHash: sha256Hex(stableJson(coachingSemanticValue(factProjection))),
      memoryRevision,
      ...(this.prisma ? { trainingFactVersion } : {}),
      aiState: aiCapability.state,
      constraintHash: sha256Hex(stableJson(constraintProjection)),
      continuityHash: sha256Hex(stableJson(continuityProjection)),
      validUntil: new Date(
        Math.min(
          timeContext.validUntil.getTime(),
          coachState.athleteState?.expiresAt &&
            Date.parse(coachState.athleteState.expiresAt) > Date.now()
            ? Date.parse(coachState.athleteState.expiresAt)
            : timeContext.validUntil.getTime(),
        ),
      ),
      localTime: timeContext.localTime,
      minutesUntilDayEnd: timeContext.minutesUntilDayEnd,
      constraints,
      requiredToolNames,
      activePlan: execution.plan
        ? {
            id: execution.plan.id,
            title: execution.plan.title,
            goal: execution.plan.goal,
            currentWeekIndex: execution.plan.currentWeekIndex,
          }
        : null,
      todayWorkouts,
      tomorrowWorkouts,
      dayMarkers,
      pendingCalendarDraft,
      pendingCalendarDraftReadStatus,
      matchingActivityId:
        execution.workoutMatching?.[0]?.activityHashId ?? null,
      latestActivityId:
        latestActivity?.hashId ?? recentActivities[0]?.hashId ?? null,
      latestActivityAt:
        latestActivity?.startTime ??
        recentActivities[0]?.startTime ??
        latestReadyAt,
      todayActivityCount: dayActivities.length,
      coverageDiagnosis,
      activityEvidence: coverage,
      coachState,
      pendingInquiry: pendingInquiry
        ? {
            caseId: pendingInquiry.caseId,
            questionId: pendingInquiry.questionId,
          }
        : null,
      activeDecisionId: activeDecision?.id ?? null,
      highConcern,
      userFeedback,
      weatherImpact: weather.impact,
      weatherAttribution: weather.attribution,
      lightContext: {
        policyVersion: TODAY_SUGGESTION_POLICY_VERSION,
        sharedFacts,
        workoutMatching: execution.workoutMatching ?? [],
        assessmentCoverage: coachState.assessmentCoverage ?? 'UNVERIFIED',
        assessmentReadStatus: coachState.assessmentReadStatus ?? 'AVAILABLE',
        locale: args.locale,
        date,
        timezone,
        localTime: timeContext.localTime,
        minutesUntilDayEnd: timeContext.minutesUntilDayEnd,
        edition,
        constraints,
        plan: execution.plan
          ? {
              id: execution.plan.id,
              title: execution.plan.title,
              goal: execution.plan.goal,
              currentWeekIndex: execution.plan.currentWeekIndex,
            }
          : null,
        todayWorkouts,
        tomorrowWorkouts,
        dayMarkers: dayMarkers.map(({ date: markerDate, type, note }) => ({
          date: markerDate,
          type,
          note,
        })),
        pendingCalendarDraft,
        pendingCalendarDraftReadStatus,
        planCompletionState: execution.day.completionState,
        todayExecution: {
          remainingWorkoutIds: scheduledToday
            .filter((workout) =>
              ['PLANNED', 'IN_PROGRESS'].includes(workout.status),
            )
            .map((workout) => workout.id),
          movedWorkoutIds: todayWorkouts
            .filter((workout) => workout.status === 'MOVED')
            .map((workout) => workout.id),
          scheduledCount: scheduledToday.length,
          completedCount: scheduledToday.filter(
            (workout) => workout.status === 'DONE',
          ).length,
          remainingCount: scheduledToday.filter((workout) =>
            ['PLANNED', 'IN_PROGRESS'].includes(workout.status),
          ).length,
          skippedCount: scheduledToday.filter(
            (workout) => workout.status === 'SKIPPED',
          ).length,
          recordedActivityCount: dayActivities.length,
        },
        load: execution.recentLoad,
        recentActivity: latestActivity,
        todayActivities: dayActivities,
        recentActivities,
        coverageDiagnosis,
        activityCoverage: {
          readyCount: coverage.activities.readyCount,
          latestReadyAt,
          daysSinceLatestReady,
          processingPending: constraints.includes(
            'ACTIVITY_PROCESSING_PENDING',
          ),
        },
        athleteState: coachState.athleteState,
        pendingInquiry: pendingInquiry
          ? { caseId: pendingInquiry.caseId }
          : null,
        userFeedback,
        relevantDecisions,
        coachDecisionReadStatus: coachState.decisionReadStatus,
        recentReviews: coachState.recentReviews,
        competition: execution.competitionContext,
        weather: weather.impact,
      },
    };
  }
}
