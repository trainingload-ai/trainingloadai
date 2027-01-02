import { normalizeIanaTimezone } from '@/timezone/athlete-timezone';
import {
  ACTIVITY_TEMPORAL_CLASSIFICATION_SELECT,
  classifyActivityEnvironmentFromRow,
  resolveActivityEffectiveTimezoneFromRow,
} from '@/timezone/activity-temporal.util';
import { effectiveTimezoneQuery } from '@/api/user/effective-timezone-query';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { Interval } from '@nestjs/schedule';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { acquireHashtextAdvisoryXactLock } from '@/prisma/hashtext-advisory-lock';
import { lockFitnessUser } from '@/prisma/fitness-write-lock';
import { UserService } from '@/api/user/user.service';
import { UserQueryService } from '@/api/user/user-query.service';
import { ActivityReadService } from '../../activity/activity-read.service';
import { PlanRepository } from '../persistence/plan.repository';
import { PlanWorkoutRepository } from '../persistence/plan-workout.repository';
import { PlanActivityLinkRepository } from '../persistence/plan-activity-link.repository';
import { setPlanWorkoutChangeSource } from './plan-workout-change';
import { CoachContextService } from './coach-context.service';
import {
  resolveActivityCalendarDayStr,
  scheduledDateFromCalendar,
} from '../plan-link-calendar.util';
import { plannedStepTotal } from './plan-execution-chart';
import { matchWorkoutDay } from './workout-day-matching';
import { withSerializableRetry } from '@/prisma/prisma-transaction-errors';
import {
  PLAN_WORKOUTS_CHANGED_EVENT,
  PlanWorkoutsChangedEvent,
} from '../events/plan.events';
import type {
  WorkoutMatchingReview,
  WorkoutMatchingReason,
} from '@shared/workout-matching';

const ACTIVITY_SELECT = {
  id: true,
  userId: true,
  activityName: true,
  hashId: true,
  sportType: true,
  sportDefinitionCode: true,
  subSport: true,
  startTime: true,
  timezone: true,
  startLat: true,
  startLng: true,
  timerTime: true,
  elapsedTime: true,
  distance: true,
  activitySources: ACTIVITY_TEMPORAL_CLASSIFICATION_SELECT.activitySources,
  strengthExercises: {
    select: { exerciseCode: true, name: true },
    orderBy: { orderIndex: 'asc' },
  },
  planWorkoutLinks: {
    where: { unlinkedAt: null },
    select: {
      id: true,
      planWorkoutId: true,
      source: true,
      autoMarkedWorkoutDone: true,
      planWorkout: {
        select: {
          planId: true,
          status: true,
          plan: { select: { status: true } },
        },
      },
    },
  },
  workoutMatchState: true,
} satisfies Prisma.ActivitySelect;
const WORKOUT_INCLUDE = {
  plan: { select: { status: true, title: true } },
  steps: true,
  strengthExercises: {
    select: { exerciseCode: true, name: true },
    orderBy: { orderIndex: 'asc' },
  },
  links: {
    where: { unlinkedAt: null },
    select: { id: true, source: true, activityId: true },
  },
} satisfies Prisma.PlanWorkoutInclude;
const MATCH_REGISTRATION_LOOKBACK_MS = 24 * 60 * 60 * 1000;
const PLAN_LINK_MATCHER_TX_OPTIONS = {
  maxWait: 10_000,
  timeout: 30_000,
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
} as const;
function expected(workout: {
  plannedDurationSeconds: number | null;
  steps: Parameters<typeof plannedStepTotal>[0];
}) {
  const steps = workout.steps.map((step) => ({
    ...step,
    durationUnit:
      step.durationUnit ?? (step.durationType === 'TIME' ? 'SECONDS' : null),
  }));
  const duration = plannedStepTotal(steps, 'DURATION_MIN');
  const distance = plannedStepTotal(steps, 'DISTANCE_KM');
  return {
    durationSeconds:
      workout.plannedDurationSeconds ??
      (duration == null ? null : duration * 60),
    distanceMeters: distance == null ? null : distance * 1000,
  };
}

/** Owns day-wide inference, reversible completion and the Coach's unresolved matching facts. */
@Injectable()
export class PlanLinkMatcherService {
  private readonly logger = new Logger(PlanLinkMatcherService.name);
  private readonly pending = new Map<
    string,
    { dirty: boolean; fromGarmin: boolean; work: Promise<void> }
  >();
  private sweeping = false;
  constructor(
    private readonly prisma: PrismaService,
    private readonly userService: UserService,
    private readonly plans: PlanRepository,
    private readonly workouts: PlanWorkoutRepository,
    private readonly links: PlanActivityLinkRepository,
    private readonly activityRead: ActivityReadService,
    private readonly users: UserQueryService,
    @Optional() private readonly events?: EventEmitter2,
    @Optional() private readonly coachContext?: CoachContextService,
  ) {}

  private async timezone(userId: string) {
    return this.userService
      ? this.userService.getPreferredTimezone(userId)
      : ((
          await this.users
            .bodyMetrics()
            .findFirst(effectiveTimezoneQuery(userId))
        )?.value ?? null);
  }

  async sumExpectedDurationSeconds(workoutId: string): Promise<number | null> {
    const steps = await this.links.findSteps({ where: { workoutId } });
    const duration = plannedStepTotal(
      steps.map((step) => ({
        ...step,
        durationUnit:
          step.durationUnit ??
          (step.durationType === 'TIME' ? 'SECONDS' : null),
      })),
      'DURATION_MIN',
    );
    return duration == null || duration <= 0 ? null : duration * 60;
  }

  /**
   * Matchable activities include READY activities and in-flight FINISHED/ANALYZING activities,
   * while explicitly excluding activities whose initial post-processing terminally
   * failed or partially failed without ever becoming ready
   * (`processingStatus IN ('FAILED', 'PARTIAL_FAILED')` and `readyAt = null`).
   */
  private matchableActivityStatusWhere(): Prisma.ActivityWhereInput {
    return {
      OR: [
        { processingStatus: 'READY' },
        { processingStatus: 'ANALYZING' },
        {
          status: 'FINISHED',
          NOT: {
            processingStatus: { in: ['FAILED', 'PARTIAL_FAILED'] },
            readyAt: null,
          },
        },
      ],
    };
  }

  async tryAutoLinkForActivity(activityId: number): Promise<void> {
    const activity = await this.activityRead.findFirst({
      where: {
        id: activityId,
        state: 1,
        mergedIntoActivityId: null,
        ...this.matchableActivityStatusWhere(),
      },
      select: { userId: true, startTime: true, timezone: true },
    });
    if (!activity?.startTime) return;
    // Match the association lock order before the state's foreign-key write.
    const persisted = await withSerializableRetry(() =>
      this.prisma.$transaction(async (tx) => {
        await acquireHashtextAdvisoryXactLock(tx, activity.userId);
        await lockFitnessUser(tx, activity.userId);
        if (!(await this.links.lockLinkTargets(activityId, null, tx)))
          return false;
        await this.links.putMatchState(
          {
            where: { activityId },
            create: {
              activityId,
              userId: activity.userId,
              outcome: 'NO_MATCH',
              reason: 'PENDING',
              candidateWorkoutIds: [],
            },
            update: {},
          },
          tx,
        );
        return true;
      }, PLAN_LINK_MATCHER_TX_OPTIONS),
    );
    if (!persisted) return;
    const timezone = await this.timezone(activity.userId);
    const day = resolveActivityCalendarDayStr(
      activity.startTime,
      resolveActivityEffectiveTimezoneFromRow(activity, timezone),
      null,
      timezone,
    );
    if (day) await this.requestDay(activity.userId, day);
  }

  private requestDay(
    userId: string,
    day: string,
    fromGarmin = false,
  ): Promise<void> {
    const key = userId + ':' + day;
    const existing = this.pending.get(key);
    if (existing) {
      existing.fromGarmin =
        fromGarmin && (!existing.dirty || existing.fromGarmin);
      existing.dirty = true;
      return existing.work;
    }
    const entry = { dirty: true, fromGarmin, work: Promise.resolve() };
    this.pending.set(key, entry);
    entry.work = (async () => {
      while (entry.dirty) {
        entry.dirty = false;
        try {
          await this.reconcileDay(userId, day, entry.fromGarmin);
        } catch (error) {
          const code = (error as { code?: unknown })?.code;
          this.logger.warn(
            'Workout matching failed code=' +
              (typeof code === 'string' && /^[A-Z0-9]+$/.test(code)
                ? code
                : 'UNKNOWN'),
          );
        }
      }
    })().finally(() => {
      if (this.pending.get(key) === entry) this.pending.delete(key);
    });
    return entry.work;
  }

  private async reconcileDay(userId: string, day: string, fromGarmin: boolean) {
    const timezone = await this.timezone(userId);
    const date = scheduledDateFromCalendar(day);
    const from = new Date(date.getTime() - 86_400_000);
    const to = new Date(date.getTime() + 2 * 86_400_000);
    const result = await withSerializableRetry(() =>
      this.prisma.$transaction(async (tx) => {
        // Share the user lock with plan writers and read the committed state
        // after waiting for it. The day and row locks protect matching writes.
        await acquireHashtextAdvisoryXactLock(tx, userId);
        await lockFitnessUser(tx, userId);
        await this.links.lockMatchDay(userId, day, tx);
        if (fromGarmin)
          await setPlanWorkoutChangeSource(tx, 'garmin_schedule_import');
        const activityWhere: Prisma.ActivityWhereInput = {
          userId,
          state: 1,
          mergedIntoActivityId: null,
          startTime: { gte: from, lt: to },
          ...this.matchableActivityStatusWhere(),
        };
        let rows = await this.activityRead.activity(tx).findMany({
          where: activityWhere,
          select: ACTIVITY_SELECT,
          orderBy: { id: 'asc' },
        });
        rows = rows.filter(
          (row) =>
            row.startTime &&
            resolveActivityCalendarDayStr(
              row.startTime,
              resolveActivityEffectiveTimezoneFromRow(row, timezone),
              null,
              timezone,
            ) === day,
        );
        for (const row of rows)
          await this.links.lockLinkTargets(row.id, null, tx);
        rows = await this.activityRead.activity(tx).findMany({
          where: { ...activityWhere, id: { in: rows.map((row) => row.id) } },
          select: ACTIVITY_SELECT,
          orderBy: { id: 'asc' },
        });
        const activePlans = await this.plans.findMany(
          { where: { userId, status: 'ACTIVE' }, select: { id: true } },
          tx,
        );
        const workoutWhere: Prisma.PlanWorkoutWhereInput = {
          userId,
          scheduledDate: date,
          OR: [
            { planId: null },
            { planId: { in: activePlans.map((plan) => plan.id) } },
          ],
        };
        let workouts = await this.workouts.findMany(
          {
            where: workoutWhere,
            include: WORKOUT_INCLUDE,
            orderBy: { id: 'asc' },
          },
          tx,
        );
        const lockIds = [
          ...new Set([
            ...workouts.map((workout) => workout.id),
            ...rows.flatMap((row) =>
              row.planWorkoutLinks.map((link) => link.planWorkoutId),
            ),
          ]),
        ].sort();
        for (const workoutId of lockIds)
          await this.workouts.lockForUpdate(workoutId, tx);
        workouts = await this.workouts.findMany(
          {
            where: { ...workoutWhere, id: { in: lockIds } },
            include: WORKOUT_INCLUDE,
            orderBy: { id: 'asc' },
          },
          tx,
        );
        // Status changes own the workout lock, so their completion flags must be read after it.
        rows = await this.activityRead.activity(tx).findMany({
          where: {
            ...activityWhere,
            id: { in: rows.map((row) => row.id) },
          },
          select: ACTIVITY_SELECT,
          orderBy: { id: 'asc' },
        });
        const activities = rows.filter(
          (row) =>
            !row.workoutMatchState?.suppressedAt &&
            !row.planWorkoutLinks.some(
              (link) =>
                link.source !== 'AUTO_MATCH' ||
                !link.autoMarkedWorkoutDone ||
                (link.planWorkout.plan &&
                  link.planWorkout.plan.status !== 'ACTIVE'),
            ),
        );
        const inferredLinks = activities.flatMap(
          (activity) => activity.planWorkoutLinks,
        );
        const inferredIds = new Set(inferredLinks.map((link) => link.id));
        const inferredWorkouts = new Set(
          inferredLinks.map((link) => link.planWorkoutId),
        );
        workouts = workouts.filter(
          (workout) =>
            (!workout.plan || workout.plan.status === 'ACTIVE') &&
            !workout.links.some((link) => !inferredIds.has(link.id)) &&
            (workout.status === 'PLANNED' ||
              workout.status === 'IN_PROGRESS' ||
              (workout.status === 'DONE' && inferredWorkouts.has(workout.id))),
        );
        const completedLinks = new Map(
          workouts
            .filter(
              (workout) =>
                workout.status === 'DONE' && workout.links.length === 1,
            )
            .map((workout) => [workout.links[0].id, workout.id]),
        );
        const decision = matchWorkoutDay(
          activities.map((activity) => ({
            id: activity.id,
            linkedWorkoutId:
              activity.planWorkoutLinks.length === 1
                ? completedLinks.get(activity.planWorkoutLinks[0].id)
                : undefined,
            sportType: activity.sportType,
            sportDefinitionCode: activity.sportDefinitionCode,
            title: activity.activityName,
            durationSeconds:
              activity.timerTime && activity.timerTime > 0
                ? activity.timerTime
                : activity.elapsedTime && activity.elapsedTime > 0
                  ? activity.elapsedTime
                  : null,
            distanceMeters: activity.distance,
            strengthExercises: activity.strengthExercises ?? [],
          })),
          workouts.map((workout) => ({
            id: workout.id,
            sportType: workout.sportType,
            sportDefinitionCode: workout.sportDefinitionCode,
            title: workout.name,
            strengthExercises: workout.strengthExercises ?? [],
            ...expected(workout),
          })),
        );
        const matched = new Map(
          decision.matches.map((match) => [match.activityId, match.workoutId]),
        );
        let changed = false;
        for (const activity of activities) {
          for (const link of activity.planWorkoutLinks) {
            if (matched.get(activity.id) === link.planWorkoutId) continue;
            await this.links.updateMany(
              {
                where: { id: link.id, unlinkedAt: null },
                data: { unlinkedAt: new Date() },
              },
              tx,
            );
            if (link.autoMarkedWorkoutDone) {
              const remaining = await this.links.findFirst(
                {
                  where: {
                    planWorkoutId: link.planWorkoutId,
                    unlinkedAt: null,
                    role: 'PRIMARY',
                  },
                },
                tx,
              );
              if (!remaining)
                await this.workouts.updateMany(
                  {
                    where: { id: link.planWorkoutId, status: 'DONE' },
                    data: {
                      status: 'PLANNED',
                      completedAt: null,
                      revision: { increment: 1 },
                    },
                  },
                  tx,
                );
            }
            const detachedPlanId = (
              link.planWorkout as { planId?: string | null } | undefined
            )?.planId;
            if (detachedPlanId && this.coachContext) {
              await this.coachContext.appendEvent({
                tx,
                userId,
                planId: detachedPlanId,
                type: 'WORKOUT_LINKED',
                source: 'system',
                payload: {
                  action: 'auto_match_unlink',
                  workoutId: link.planWorkoutId,
                  activityId: activity.id,
                },
              });
            }
            changed = true;
          }
        }
        for (const activity of activities) {
          const workoutId = matched.get(activity.id);
          const existing = activity.planWorkoutLinks.find(
            (link) => link.planWorkoutId === workoutId,
          );
          if (workoutId && !existing) {
            const workout = workouts.find(
              (workout) => workout.id === workoutId,
            )!;
            const done = await this.workouts.markDoneIfApplicable(
              workoutId,
              activity.startTime,
              tx,
            );
            if (!done) throw new Error('WORKOUT_MATCH_STATE_CHANGED');
            await this.links.create(
              {
                data: {
                  planId: workout.planId,
                  planWorkoutId: workoutId,
                  activityId: activity.id,
                  source: 'AUTO_MATCH',
                  role: 'PRIMARY',
                  autoMarkedWorkoutDone: true,
                },
              },
              tx,
            );
            if (workout.planId && this.coachContext) {
              await this.coachContext.appendEvent({
                tx,
                userId,
                planId: workout.planId,
                type: 'WORKOUT_LINKED',
                source: 'system',
                payload: {
                  action: 'auto_match_link',
                  workoutId,
                  activityId: activity.id,
                  autoMarkedWorkoutDone: true,
                },
              });
              await this.coachContext.appendEvent({
                tx,
                userId,
                planId: workout.planId,
                type: 'WORKOUT_COMPLETED',
                source: 'system',
                payload: {
                  action: 'auto_mark_done_on_link',
                  workoutId,
                  activityId: activity.id,
                },
              });
            }
            changed = true;
          }
          const review = decision.reviews.find(
            (review) => review.activityId === activity.id,
          );
          const candidateIds = workoutId
            ? [workoutId]
            : (review?.candidateWorkoutIds ?? []);
          const outcome = workoutId
            ? 'AUTO_LINKED'
            : review
              ? 'NEEDS_REVIEW'
              : 'NO_MATCH';
          const reason = workoutId
            ? 'MATCHED'
            : (review?.reason ?? 'NO_ELIGIBLE_WORKOUT');
          await this.links.putMatchState(
            {
              where: { activityId: activity.id },
              create: {
                activityId: activity.id,
                userId,
                outcome,
                reason,
                candidateWorkoutIds: candidateIds,
              },
              update: { outcome, reason, candidateWorkoutIds: candidateIds },
            },
            tx,
          );
        }
        return {
          changed,
          matched: decision.matches.length,
          reviews: decision.reviews.length,
        };
      }, PLAN_LINK_MATCHER_TX_OPTIONS),
    );
    if (result.changed) {
      this.logger.log(
        'Workout matching committed dayRef=' +
          createHash('sha256')
            .update(userId + ':' + day)
            .digest('hex')
            .slice(0, 24) +
          ' matched=' +
          result.matched +
          ' reviews=' +
          result.reviews,
      );
      await this.events?.emitAsync(
        PLAN_WORKOUTS_CHANGED_EVENT,
        new PlanWorkoutsChangedEvent(userId, 'automatic_matching'),
      );
    }
  }

  @OnEvent(PLAN_WORKOUTS_CHANGED_EVENT, { suppressErrors: false })
  async onWorkoutsChanged(event: PlanWorkoutsChangedEvent) {
    if (event.reason === 'automatic_matching') return;
    const explicitDays = (event.affectedDays ?? []).filter(
      (day): day is string =>
        typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day),
    );
    const hasScopedWorkouts = event.workoutIds.length > 0;
    const hasExplicitDays = explicitDays.length > 0;

    // Never fall back to a full-user scan on single link/unlink/failure notifications
    // without an explicit scope.
    if (!hasScopedWorkouts && !hasExplicitDays && !event.planId) {
      return;
    }

    const [workouts, states] = await Promise.all([
      hasScopedWorkouts || (!hasExplicitDays && event.planId)
        ? this.workouts.findMany({
            where: {
              userId: event.userId,
              ...(hasScopedWorkouts
                ? { id: { in: event.workoutIds } }
                : { planId: event.planId! }),
            },
            select: { scheduledDate: true },
            ...(!hasScopedWorkouts
              ? { orderBy: { scheduledDate: 'desc' }, take: 1000 }
              : {}),
          })
        : Promise.resolve([]),
      hasScopedWorkouts
        ? this.links.findMatchStates({
            where: {
              userId: event.userId,
              suppressedAt: null,
              candidateWorkoutIds: { hasSome: event.workoutIds },
            },
            include: {
              activity: { select: ACTIVITY_TEMPORAL_CLASSIFICATION_SELECT },
            },
          })
        : Promise.resolve([]),
    ]);
    const days = new Set<string>(explicitDays);
    for (const workout of workouts) {
      if (workout.scheduledDate) {
        days.add(workout.scheduledDate.toISOString().slice(0, 10));
      }
    }
    if (states.length > 0) {
      const timezone = await this.timezone(event.userId);
      for (const state of states) {
        if (!state.activity.startTime) continue;
        const day = resolveActivityCalendarDayStr(
          state.activity.startTime,
          resolveActivityEffectiveTimezoneFromRow(state.activity, timezone),
          null,
          timezone,
        );
        if (day) days.add(day);
      }
    }
    for (const day of days)
      await this.requestDay(
        event.userId,
        day,
        event.reason === 'garmin_schedule_import',
      );
  }

  /** Repairs missed wakeups for tracked matches and recently available activities. */
  @Interval(60_000)
  async rescanPendingMatches() {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const activeActivityWhere: Prisma.ActivityWhereInput = {
        state: 1,
        mergedIntoActivityId: null,
        startTime: { not: null },
        ...this.matchableActivityStatusWhere(),
        planWorkoutLinks: {
          none: {
            unlinkedAt: null,
            OR: [
              { source: { not: 'AUTO_MATCH' } },
              { autoMarkedWorkoutDone: false },
              { planWorkout: { plan: { status: { not: 'ACTIVE' } } } },
            ],
          },
        },
      };
      // Prioritize freshly pending match states before sweeping historical NO_MATCH rows
      // so new activities are never starved behind a large backlog.
      const pendingStates = await this.links.findMatchStates({
        where: {
          suppressedAt: null,
          reason: 'PENDING',
          outcome: { in: ['NO_MATCH', 'NEEDS_REVIEW', 'AUTO_LINKED'] },
          activity: activeActivityWhere,
        },
        orderBy: { updatedAt: 'asc' },
        take: 100,
        select: { activityId: true },
      });
      const remainingSlots = Math.max(0, 100 - pendingStates.length);
      const otherStates =
        remainingSlots > 0
          ? await this.links.findMatchStates({
              where: {
                suppressedAt: null,
                reason: { not: 'PENDING' },
                outcome: { in: ['NO_MATCH', 'NEEDS_REVIEW', 'AUTO_LINKED'] },
                activity: activeActivityWhere,
              },
              orderBy: { updatedAt: 'asc' },
              take: remainingSlots,
              select: { activityId: true },
            })
          : [];
      const states = [...pendingStates, ...otherStates];
      // A failed initial transaction leaves no match state. The persisted
      // activity can still be discovered after a process restart.
      const cutoff = new Date(Date.now() - MATCH_REGISTRATION_LOOKBACK_MS);
      const unregistered = await this.activityRead.findMany({
        where: {
          state: 1,
          mergedIntoActivityId: null,
          startTime: { not: null },
          workoutMatchState: null,
          planWorkoutLinks: { none: { unlinkedAt: null } },
          OR: [
            { processingStatus: 'READY', processingUpdatedAt: { gte: cutoff } },
            {
              status: 'FINISHED',
              startTime: { gte: cutoff },
              NOT: {
                processingStatus: { in: ['FAILED', 'PARTIAL_FAILED'] },
                readyAt: null,
              },
            },
          ],
        },
        orderBy: { id: 'asc' },
        take: 25,
        select: { id: true },
      });
      let deferred = 0;
      for (const activityId of [
        ...states.map((state) => state.activityId),
        ...unregistered.map((activity) => activity.id),
      ]) {
        try {
          await this.tryAutoLinkForActivity(activityId);
        } catch {
          deferred++;
        }
      }
      if (deferred)
        this.logger.warn(`Workout matching rescan deferred count=${deferred}`);
    } catch {
      this.logger.warn('Workout matching rescan deferred');
    } finally {
      this.sweeping = false;
    }
  }

  async listMatchingReviews(userId: string): Promise<WorkoutMatchingReview[]> {
    const states = await this.links.findMatchStates({
      where: {
        userId,
        outcome: 'NEEDS_REVIEW',
        suppressedAt: null,
        activity: {
          userId,
          state: 1,
          mergedIntoActivityId: null,
          planWorkoutLinks: { none: { unlinkedAt: null } },
          processingStatus: 'READY',
        },
      },
      select: {
        activityId: true,
        candidateWorkoutIds: true,
        reason: true,
        activity: {
          select: {
            hashId: true,
            ...ACTIVITY_TEMPORAL_CLASSIFICATION_SELECT,
          },
        },
      },
      orderBy: { activity: { startTime: 'desc' } },
      take: 50,
    });
    const pending = states.filter(
      (state) => state.activity.startTime && state.candidateWorkoutIds.length,
    );
    if (!pending.length) return [];
    const workoutIds = [
      ...new Set(pending.flatMap((state) => state.candidateWorkoutIds)),
    ];
    const workouts = await this.workouts.findMany({
      where: {
        id: { in: workoutIds },
        userId,
        status: { in: ['PLANNED', 'IN_PROGRESS'] },
        OR: [{ planId: null }, { plan: { status: 'ACTIVE' } }],
        links: { none: { unlinkedAt: null } },
      },
      select: {
        id: true,
        planId: true,
        name: true,
        scheduledDate: true,
        plannedDurationSeconds: true,
        plan: { select: { title: true } },
        steps: {
          select: {
            id: true,
            parentId: true,
            stepType: true,
            durationType: true,
            durationValue: true,
            durationUnit: true,
          },
        },
      },
    });
    if (!workouts.length) return [];
    const timezone = pending.some(
      (state) =>
        !normalizeIanaTimezone(state.activity.timezone) ||
        classifyActivityEnvironmentFromRow(state.activity).isIndoorOrVirtual,
    )
      ? await this.timezone(userId)
      : null;
    const reasons = new Set([
      'AMBIGUOUS',
      'INSUFFICIENT_EVIDENCE',
      'COMPLEX_CANDIDATES',
    ]);
    return pending
      .flatMap((state) => {
        if (!state.activity.startTime) return [];
        const date = resolveActivityCalendarDayStr(
          state.activity.startTime,
          resolveActivityEffectiveTimezoneFromRow(state.activity, timezone),
          null,
          timezone,
        );
        const candidates = workouts
          .filter(
            (workout) =>
              state.candidateWorkoutIds.includes(workout.id) &&
              workout.scheduledDate?.toISOString().slice(0, 10) === date,
          )
          .map((workout) => ({
            workoutId: workout.id,
            planId: workout.planId,
            name: workout.name,
            planTitle: workout.plan?.title ?? null,
            ...expected(workout),
          }));
        if (!date || !candidates.length) return [];
        return [
          {
            id: 'workout-match-' + state.activityId,
            activityHashId: state.activity.hashId,
            activityTitle: state.activity.activityName,
            date,
            reason: (reasons.has(state.reason)
              ? state.reason
              : 'INSUFFICIENT_EVIDENCE') as WorkoutMatchingReason,
            candidates,
          },
        ];
      })
      .slice(0, 8);
  }
}

export { markWorkoutDoneIfApplicable } from '../persistence/plan-workout-done';
