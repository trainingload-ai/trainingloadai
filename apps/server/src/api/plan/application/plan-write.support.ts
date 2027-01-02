import { calendarWorkoutPreview } from './calendar-workout-preview';
import { planScheduleInvalid } from './plan-schedule-error';
import { createHash } from 'node:crypto';
import { generationCoverage } from '@shared/rolling-plan';
import { PlanCalendarValidationService } from './plan-calendar-validation.service';
import { acquireHashtextAdvisoryXactLock } from '@/prisma/hashtext-advisory-lock';
import { lockFitnessUser } from '@/prisma/fitness-write-lock';
import {
  isPrismaSerializableConflict,
  withSerializableRetry,
} from '@/prisma/prisma-transaction-errors';
import {
  BadRequestException,
  ConflictException,
  GoneException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ZoneBase,
  PlanWorkoutActivityLinkRole,
  PlanWorkoutActivityLinkSource,
  Prisma,
  SportType,
} from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { readyActivityWhere } from '@/utils/activity-ready-where';
import {
  assessRollingPlanQuality,
  parsePlanAssessment,
  parsePlanQualityContract,
} from '@shared/plan-quality';
import {
  parseScheduleConstraints,
  projectPlanCalendar,
  transitionScheduleMetadata,
  isCalendarDate,
  officialPlanTargetRaceDate,
} from '@shared/plan-calendar';
import { UserService } from '@/api/user/user.service';
import type { UserProfileResponse } from '@/api/user/user.interface';
import {
  WorkoutService,
  type PlanBlock,
  type WorkoutPlanStepDraft,
  type ZoneBasisSnapshot,
} from '../../workout/workout.service';
import { getExpressionSpeedUnitForSport } from '../../workout/workout-expression-codec';
import { CreatePlanDto, PlanWorkoutInputDto } from '../dto/create-plan.dto';
import { UpdatePlanDto } from '../dto/update-plan.dto';
import { LinkPlanWorkoutActivityDto } from '../dto/link-plan-workout-activity.dto';
import { ReplaceActivityPlanLinkDto } from '../dto/replace-activity-plan-link.dto';
import { UpdatePlanWorkoutDto } from '../dto/update-plan-workout.dto';
import {
  CreateScheduledWorkoutDto,
  type CreateCalendarWorkoutDto,
  type TransitionIndependentWorkoutDraftDto,
  type UpdateIndependentWorkoutDto,
} from '../dto/create-scheduled-workout.dto';
import { BusinessException } from '@/filters/business-exception/business.exception';
import { BUSINESS_ERROR_CODE } from '@/filters/business-exception/business-exception.error.codes';
import { linkableActivityWhere } from '@/utils/activity-ready-where';
import { resolveLthrForCalculation } from '@shared/lthr';
import { I18nService } from 'nestjs-i18n';
import type { PlanStatus, PlanWorkoutStatus } from '../plan.constants';
import {
  PlanLinkMatcherService,
  markWorkoutDoneIfApplicable,
} from './plan-link-matcher.service';
import { PlanLoadEstimatorService } from './plan-load-estimator.service';
import {
  PlanSummaryService,
  type PlanListRollup,
  type WorkoutRollupInput,
} from './plan-summary.service';
import { LoadReadoutService } from '../../activity/load-readout.service';
import {
  activityCalendarYmdInZone,
  resolveActivityCalendarDayStr,
  scheduledDateFromCalendar,
} from '../plan-link-calendar.util';
import { CoachContextService } from './coach-context.service';
import {
  defaultSportDefinitionCode,
  normalizeSportDefinitionCode,
  normalizeSportFamily,
} from '@/sports/sport-catalog.types';
import { readWorkoutSportDefinitions } from '@/sports/persistence/sport-catalog.repository';
import type { EndurancePlanBlock } from '../../../../../../packages/shared/endurance-workout-ir';
import type {
  WorkoutDefinitionInput,
  WorkoutStructure,
} from '../../../../../../packages/shared/workout-structure';
import { ParseWorkoutDefinitionDto } from '../../workout/dto/parse-workout-definition.dto';
import {
  WorkoutDefinitionService,
  type ResolvedWorkoutDefinition,
} from '../../workout/workout-definition.service';
import { WorkoutDefinitionValidationError } from '../../workout/codecs/workout-codec';
import { WorkoutPersistenceService } from '../persistence/workout-persistence.service';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  insertPrimaryPlanIfAbsent,
  PlanRepository,
  scheduledReplacementReservationWhere,
} from '../persistence/plan.repository';
import { PlanWorkoutRepository } from '../persistence/plan-workout.repository';
import { PlanActivityLinkRepository } from '../persistence/plan-activity-link.repository';
import type { PlanDb } from '../persistence/plan-db';
import { ActivityReadService } from '../../activity/activity-read.service';
import {
  PLAN_DRAFT_CHANGED_EVENT,
  PLAN_WORKOUTS_CHANGED_EVENT,
  PlanDraftChangedEvent,
  PlanWorkoutsChangedEvent,
} from '../events/plan.events';
import {
  clampCurrentIndexes,
  normalizePlanDate,
  normalizePlanRow as mapPlanRow,
  normalizePlanWorkoutRow as mapPlanWorkoutRow,
  planCapabilities,
  planDescription,
  type PlanRowLike,
  type PlanRowMapperDeps,
  type PlanWorkoutRowLike,
} from './plan-row.mapper';
import {
  normalizeWorkoutOrigin,
  PlanWorkoutMutabilityPolicy,
  type WorkoutMutationKind,
  type WorkoutOrigin,
} from './plan-workout-mutability.policy';
import { WorkoutPrescriptionService } from '../../workout/workout-prescription.service';
import { PlanWorkoutTargetResolver } from './plan-workout-target-resolver.service';

type Tx = PlanDb;

const PLAN_LIST_WORKOUT_SELECT = {
  planId: true,
  status: true,
  estimatedLoad: true,
  sportType: true,
  links: {
    where: {
      unlinkedAt: null,
      role: 'PRIMARY',
      activity: readyActivityWhere(),
    },
    select: {
      role: true,
      unlinkedAt: true,
      activityId: true,
    },
  },
} satisfies Prisma.PlanWorkoutSelect;

const SCHEDULE_VALIDATION_SELECT = {
  id: true,
  status: true,
  scheduledDate: true,
  dayOffset: true,
  plannedDurationSeconds: true,
} satisfies Prisma.PlanWorkoutSelect;

const MUTABILITY_SELECT = {
  ...SCHEDULE_VALIDATION_SELECT,
  origin: true,
  links: {
    where: { unlinkedAt: null, activity: readyActivityWhere() },
    select: { id: true },
  },
} satisfies Prisma.PlanWorkoutSelect;

type ScheduleValidationRow = Prisma.PlanWorkoutGetPayload<{
  select: typeof SCHEDULE_VALIDATION_SELECT;
}>;

type PlanListWorkoutRow = Prisma.PlanWorkoutGetPayload<{
  select: typeof PLAN_LIST_WORKOUT_SELECT;
}>;

type MutableActualLoadLink = {
  role?: string | null;
  unlinkedAt?: Date | null;
  activityId?: number | null;
  actualLoad?: number | null;
  actualLoadSource?: string | null;
};

function mutableWorkoutLinks(workout: unknown): MutableActualLoadLink[] | null {
  if (!workout || typeof workout !== 'object') return null;
  const links = (workout as { links?: unknown }).links;
  if (!Array.isArray(links)) return null;
  return links as MutableActualLoadLink[];
}

function normalizeSwimPoolFields(
  sportType: string,
  poolLength?: number | null,
  poolLengthUnit?: string | null,
): { poolLength: number | null; poolLengthUnit: 'METER' | 'YARD' | null } {
  if (sportType !== 'SWIM') {
    return { poolLength: null, poolLengthUnit: null };
  }
  const len =
    typeof poolLength === 'number' &&
    Number.isFinite(poolLength) &&
    poolLength > 0 &&
    poolLength <= 1000
      ? poolLength
      : null;
  if (len == null) {
    return { poolLength: null, poolLengthUnit: null };
  }
  const unit = poolLengthUnit === 'YARD' ? 'YARD' : 'METER';
  return { poolLength: len, poolLengthUnit: unit };
}

type PersistedWorkoutInput = PlanWorkoutInputDto & {
  id?: string;
};

type CoachEventSource = 'ai' | 'manual' | 'system';
type CoachEventMeta = {
  source?: CoachEventSource;
  action?: string;
  reason?: string | null;
  toolCallId?: string | null;
  decisionId?: string | null;
  branchId?: string | null;
  commitId?: string | null;
};

type ZoneSnapshotType = 'HEART_RATE' | 'POWER' | 'PACE';
type ResolvedZoneSetting = {
  benchmark?: ZoneBase | string | null;
  zones?: Array<{
    min?: number | null;
    max?: number | null;
    name?: string | null;
    order?: number | null;
  }>;
};

type WorkoutZoneSnapshot = {
  profile?: UserProfileResponse;
  settingsByType: Record<ZoneSnapshotType, ResolvedZoneSetting | undefined>;
};

type NewWorkoutContext = {
  userId: string;
  sportType: SportType;
  zones: Map<SportType, WorkoutZoneSnapshot>;
};

function workoutMetrics(
  definition: ResolvedWorkoutDefinition,
  plannedSessionRpe?: number | null,
) {
  const strength =
    definition.structure.kind === 'STRENGTH' ? definition.structure : null;
  return {
    // Include warm-up, repetitions and cool-down, not just the main work interval.
    plannedDurationSeconds: definition.summary.durationSeconds,
    plannedSessionRpe: plannedSessionRpe ?? strength?.plannedSessionRpe ?? null,
  };
}

@Injectable()
export class PlanWriteSupport {
  private readonly logger = new Logger(PlanWriteSupport.name);
  constructor(
    private prisma: PrismaService,
    private workoutService: WorkoutService,
    private readonly userService: UserService,
    private readonly i18n: I18nService,
    private readonly planLinkMatcher: PlanLinkMatcherService,
    private readonly planLoadEstimator: PlanLoadEstimatorService,
    private readonly loadReadout: LoadReadoutService,
    private readonly planSummary: PlanSummaryService,
    private readonly coachContext: CoachContextService,
    private readonly workoutDefinitionService: WorkoutDefinitionService,
    private readonly workoutPersistence: WorkoutPersistenceService,
    private readonly plans: PlanRepository,
    private readonly workouts: PlanWorkoutRepository,
    private readonly links: PlanActivityLinkRepository,
    private readonly activityRead: ActivityReadService,
    private readonly workoutMutability: PlanWorkoutMutabilityPolicy,
    private readonly workoutPrescriptions: WorkoutPrescriptionService,
    private readonly calendarValidation: PlanCalendarValidationService,
    @Optional() private readonly events?: EventEmitter2,
    @Optional()
    private readonly workoutTargetResolver?: PlanWorkoutTargetResolver,
  ) {}

  private planRowMapperDeps(): PlanRowMapperDeps {
    return {
      workoutService: this.workoutService,
      workoutPersistence: this.workoutPersistence,
      workoutDefinitionService: this.workoutDefinitionService,
    };
  }

  /**
   * 把所有 workout 下未解绑的 PRIMARY link 批量补齐 actualLoad / actualLoadSource。
   * 直接在传入的 plan / workout 对象树上原地写字段，供 normalizePlanWorkoutRow 透传。
   */
  private async attachActualLoadToWorkouts(
    plan?: { workouts?: unknown } | null,
    tx?: Tx,
  ) {
    if (!plan || !Array.isArray(plan.workouts)) return;
    const ids = new Set<number>();
    for (const workout of plan.workouts) {
      const links = mutableWorkoutLinks(workout);
      if (!links) continue;
      for (const link of links) {
        if (
          link.role === PlanWorkoutActivityLinkRole.PRIMARY &&
          link.unlinkedAt == null &&
          typeof link.activityId === 'number'
        ) {
          ids.add(link.activityId);
        }
      }
    }
    if (ids.size === 0) return;

    const map = await this.loadReadout.batchGetActualLoad([...ids], tx);
    for (const workout of plan.workouts) {
      const links = mutableWorkoutLinks(workout);
      if (!links) continue;
      for (const link of links) {
        if (
          link.role !== PlanWorkoutActivityLinkRole.PRIMARY ||
          link.unlinkedAt != null ||
          typeof link.activityId !== 'number'
        ) {
          continue;
        }
        const readout = map.get(link.activityId);
        if (readout) {
          link.actualLoad = readout.actualLoad;
          link.actualLoadSource = readout.actualLoadSource;
        }
      }
    }
  }

  private attachActualLoadToWorkout(workout: unknown, tx?: Tx) {
    return this.attachActualLoadToWorkouts({ workouts: [workout] }, tx);
  }

  private toDayOffset(weekIndex: number, dayIndex: number) {
    // 服务端对外使用 1-based week/day，数据库内部用从计划开始日算起的 0-based dayOffset。
    return (weekIndex - 1) * 7 + (dayIndex - 1);
  }

  private parseDate(value?: string | null) {
    if (!value) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: 'Invalid date',
      });
    }
    return date;
  }

  private addDays(date: Date, days: number) {
    const next = new Date(date);
    next.setUTCDate(next.getUTCDate() + days);
    return next;
  }

  private mapPlanWorkoutToRollupInput(
    w: PlanListWorkoutRow,
  ): WorkoutRollupInput {
    return {
      status: String(w.status),
      sportType: w.sportType,
      estimatedLoad: w.estimatedLoad ?? null,
      links: Array.isArray(w.links)
        ? w.links.map((l) => ({
            role: String(l.role),
            unlinkedAt: l.unlinkedAt ?? null,
            activityId: l.activityId,
          }))
        : [],
    };
  }

  private computeListAggregates(rollups: PlanListRollup[]) {
    let totalWorkouts = 0;
    let totalDone = 0;
    let sumEstimatedDone = 0;
    let sumActualDone = 0;
    for (const r of rollups) {
      totalWorkouts += r.workoutCount;
      totalDone += r.doneCount;
      sumEstimatedDone += r.estimatedLoadTotal;
      sumActualDone += r.actualLoadTotal;
    }
    return {
      weightedSessionCompletionRate:
        totalWorkouts > 0 ? Math.round((totalDone / totalWorkouts) * 100) : 0,
      aggregateLoadCompliance:
        sumEstimatedDone > 0
          ? Math.round((sumActualDone / sumEstimatedDone) * 100)
          : null,
    };
  }

  private normalizePlanWorkoutRow(row: PlanWorkoutRowLike) {
    return mapPlanWorkoutRow(row, this.planRowMapperDeps());
  }

  private normalizePlanRow(plan: PlanRowLike | null) {
    return mapPlanRow(plan, this.planRowMapperDeps());
  }

  /**
   * API 返回前按用户当前区间解析动态目标。数据库中的数值只是创建时投影，
   * 真正的计划语义是 targetZoneIndex（例如 Z4）。
   */
  private async resolveWorkoutTargetsForRead<T>(
    userId: string,
    workout: T,
    db?: PlanDb,
  ): Promise<T> {
    if (!workout || !this.workoutTargetResolver) return workout;
    return this.workoutTargetResolver.resolveWorkout(
      userId,
      workout as never,
      db,
    ) as Promise<T>;
  }

  private async resolvePlanTargetsForRead<T>(
    userId: string,
    plan: T,
    db?: PlanDb,
  ): Promise<T> {
    if (!plan || !this.workoutTargetResolver) return plan;
    const planRow = plan as { status?: unknown; workouts?: unknown };
    if (
      ['COMPLETED', 'CANCELLED', 'SUPERSEDED'].includes(
        String(planRow.status ?? ''),
      )
    ) {
      return plan;
    }
    const workouts = planRow.workouts;
    if (!Array.isArray(workouts) || workouts.length === 0) return plan;
    return {
      ...(plan as object),
      workouts: await this.workoutTargetResolver.resolveWorkouts(
        userId,
        workouts as never[],
        db,
      ),
    } as T;
  }

  /** 未解绑链接 + 关联活动摘要（计划页展示） */
  private buildWorkoutLinksInclude() {
    return {
      where: { unlinkedAt: null, activity: readyActivityWhere() },
      orderBy: { linkedAt: 'asc' as const },
      include: {
        activity: {
          select: {
            hashId: true,
            activityName: true,
            titleSource: true,
            sportType: true,
            sportDefinitionCode: true,
            startTime: true,
            timezone: true,
          },
        },
      },
    };
  }

  private buildStrengthExercisesInclude() {
    return {
      orderBy: { orderIndex: 'asc' as const },
      include: {
        setGroups: {
          orderBy: { orderIndex: 'asc' as const },
        },
      },
    };
  }

  private buildPlanInclude(window?: {
    from: Date;
    through: Date;
  }): Prisma.PlanInclude {
    // 计划详情默认加载顶层步骤、子步骤和未解绑活动链接，顺序保持可直接渲染。
    return {
      workouts: {
        ...(window
          ? {
              where: {
                scheduledDate: { gte: window.from, lte: window.through },
              },
            }
          : {}),
        orderBy: [
          { dayOffset: 'asc' as const },
          { sessionIndex: 'asc' as const },
        ],
        include: {
          steps: {
            where: { parentId: null },
            orderBy: { orderIndex: 'asc' as const },
            include: {
              children: {
                orderBy: { orderIndex: 'asc' as const },
              },
            },
          },
          strengthExercises: this.buildStrengthExercisesInclude(),
          links: this.buildWorkoutLinksInclude(),
        },
      },
    };
  }

  private buildScheduledWorkoutInclude() {
    return {
      steps: {
        where: { parentId: null },
        orderBy: { orderIndex: 'asc' as const },
        include: {
          children: {
            orderBy: { orderIndex: 'asc' as const },
          },
        },
      },
      strengthExercises: this.buildStrengthExercisesInclude(),
      links: this.buildWorkoutLinksInclude(),
      plan: {
        select: {
          id: true,
          status: true,
          title: true,
          startDate: true,
          endDate: true,
          planningMode: true,
          activationTimezone: true,
          activationBlockedAt: true,
          generationMetadata: true,
          supersededBy: {
            select: {
              status: true,
              startDate: true,
              activationBlockedAt: true,
            },
          },
        },
      },
    };
  }

  private dayOffsetFromScheduledDate(startDate: Date, scheduledDate: Date) {
    return Math.floor(
      (scheduledDate.getTime() - startDate.getTime()) / 86_400_000,
    );
  }

  private async nextIndependentSessionIndex(
    tx: Tx,
    userId: string,
    scheduledDate: Date,
  ) {
    const rows = await this.workouts.findMany(
      {
        where: {
          userId,
          planId: null,
          scheduledDate,
        },
        select: { sessionIndex: true },
      },
      tx,
    );
    const used = new Set(rows.map((row) => row.sessionIndex ?? 1));
    let next = 1;
    while (used.has(next)) next += 1;
    return next;
  }

  private async nextPlanSessionIndex(
    tx: Tx,
    planId: string,
    dayOffset: number,
  ) {
    const rows = await this.workouts.findMany(
      {
        where: { planId, dayOffset },
        select: { sessionIndex: true },
      },
      tx,
    );
    const used = new Set(rows.map((row) => row.sessionIndex ?? 1));
    let next = 1;
    while (used.has(next)) next += 1;
    return next;
  }

  async listScheduledWorkouts(
    userId: string,
    start?: string | null,
    end?: string | null,
  ) {
    const startKey = String(start ?? '').trim();
    const endKey = String(end ?? '').trim();
    if (
      !isCalendarDate(startKey) ||
      !isCalendarDate(endKey) ||
      startKey > endKey
    ) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: 'Invalid scheduled workout date range',
      });
    }

    const range = {
      gte: scheduledDateFromCalendar(startKey),
      lte: scheduledDateFromCalendar(endKey),
    };
    const [rows, preferredTimezone] = await Promise.all([
      this.workouts.findMany({
        where: {
          userId,
          scheduledDate: range,
          OR: [
            { planId: null },
            {
              plan: {
                userId,
                status: { in: ['ACTIVE', 'PAUSED', 'SCHEDULED'] },
              },
            },
          ],
        },
        include: this.buildScheduledWorkoutInclude(),
        orderBy: [{ scheduledDate: 'asc' }, { sessionIndex: 'asc' }],
      }),
      this.userService.getPreferredTimezone(userId),
    ]);

    const visible = rows.filter(({ planId, plan, scheduledDate }) => {
      if (planId === null) return true;
      if (!scheduledDate || !plan) return false;
      if (plan.status === 'SCHEDULED') {
        return (
          !plan.activationBlockedAt &&
          plan.startDate &&
          scheduledDate >= plan.startDate
        );
      }
      const successor = plan.supersededBy;
      return !(
        successor?.status === 'SCHEDULED' &&
        !successor.activationBlockedAt &&
        successor.startDate &&
        scheduledDate >= successor.startDate
      );
    });
    // Resolve the athlete's current zones once across both types of workout.
    const resolved = this.workoutTargetResolver
      ? await this.workoutTargetResolver.resolveWorkouts(userId, visible)
      : visible;
    await this.attachActualLoadToWorkouts({ workouts: resolved });

    const calendar = {
      now: new Date(),
      todayByPlan: new Map<string | null, string>(),
    };
    const projected = resolved.map((row) => {
      const mutability = this.resolveWorkoutMutability(
        { ...row, plan: row.plan ?? { status: 'ACTIVE' } },
        preferredTimezone,
        calendar,
      );
      const capabilities = this.workoutCapabilityProjection(mutability);
      return {
        ...this.normalizePlanWorkoutRow(row),
        ...capabilities,
        calendarMoveAllowed:
          row.planId !== null && capabilities.calendarMoveAllowed,
      };
    });
    return {
      inPlan: projected.filter((row) => row.planId !== null),
      independent: projected.filter((row) => row.planId === null),
    };
  }

  // Both routes append to the athlete's calendar. Keep the original receipt
  // table and independent request hash so older clients can still retry.
  private async createWorkoutOnce(
    userId: string,
    idempotencyKey: string | undefined,
    request:
      | CreateScheduledWorkoutDto
      | { planId: string; dto: CreateScheduledWorkoutDto },
    create: (tx: Prisma.TransactionClient) => Promise<{
      workout: ReturnType<typeof mapPlanWorkoutRow>;
    }>,
  ) {
    const fingerprint =
      idempotencyKey &&
      createHash('sha256')
        .update(
          JSON.stringify(request, (_, value) =>
            value && typeof value === 'object' && !Array.isArray(value)
              ? Object.fromEntries(
                  Object.entries(value).sort(([left], [right]) =>
                    left.localeCompare(right),
                  ),
                )
              : value,
          ),
        )
        .digest('hex');
    return this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      if (idempotencyKey && fingerprint) {
        const receipt = await tx.independentWorkoutCreation.findUnique({
          where: { userId_key: { userId, key: idempotencyKey } },
        });
        if (receipt) {
          const row =
            receipt.fingerprint === fingerprint &&
            (await this.workouts.findFirst(
              {
                where: { userId, id: receipt.workoutId },
                include: this.buildScheduledWorkoutInclude(),
              },
              tx,
            ));
          if (!row)
            throw new BusinessException({
              code: BUSINESS_ERROR_CODE.PLAN_PROPOSAL_CONFLICT,
              message:
                receipt.fingerprint !== fingerprint
                  ? 'This workout creation key was already used for another request'
                  : 'This workout creation was already processed; refresh the calendar',
            });
          return { workout: this.normalizePlanWorkoutRow(row), created: false };
        }
      }
      const { workout } = await create(tx);
      if (idempotencyKey && fingerprint && workout) {
        await tx.independentWorkoutCreation.create({
          data: {
            userId,
            key: idempotencyKey,
            fingerprint,
            workoutId: workout.id,
          },
        });
      }
      return { workout, created: true };
    });
  }

  async createIndependentWorkout(
    userId: string,
    { idempotencyKey, ...dto }: CreateCalendarWorkoutDto,
    _meta?: CoachEventMeta,
  ) {
    const result = await this.createWorkoutOnce(
      userId,
      idempotencyKey,
      dto,
      (tx) => this.createIndependentWorkoutLocked(userId, dto, tx),
    );
    if (result.created && result.workout)
      await this.emitWorkoutsChanged(userId, 'independent_create', [
        result.workout.id,
      ]);
    return { workout: result.workout };
  }

  async getIndependentWorkoutDraft(
    _userId: string,
    _id: string,
  ): Promise<{
    id: string;
    revision: number;
    workoutId: string | null;
    workout: {
      scheduledDate: string;
      sportType: SportType;
      sportDefinitionCode: string | null;
      name: string | null;
      notes: string | null;
      text: string;
      definition: {
        kind: WorkoutStructure['kind'];
        version: 1;
        source: 'STRUCTURE';
        structure: WorkoutStructure;
      };
    };
    state: 'READY' | 'APPLIED' | 'DISCARDED' | 'EXPIRED';
    calendarWorkout: ReturnType<typeof calendarWorkoutPreview> & {
      calendarTodayYmd: string;
    };
  }> {
    throw new NotFoundException('Draft not found');
  }

  async listIndependentWorkoutDrafts(_userId: string) {
    return [] as Array<{
      id: string;
      revision: number;
      workoutId: string | null;
      workout: {
        scheduledDate: string;
        sportType: SportType;
        sportDefinitionCode: string | null;
        name: string | null;
        notes: string | null;
        text: string;
        definition: {
          kind: WorkoutStructure['kind'];
          version: 1;
          source: 'STRUCTURE';
          structure: WorkoutStructure;
        };
      };
      state: 'READY' | 'APPLIED' | 'DISCARDED' | 'EXPIRED';
      calendarWorkout: ReturnType<typeof calendarWorkoutPreview> & {
        calendarTodayYmd: string;
      };
    }>;
  }

  /**
   * Independent workout drafts are retired and their backing table is dropped
   * under single primary plan mode.
   */
  async transitionIndependentWorkoutDraft(
    _userId: string,
    _id: string,
    _input: TransitionIndependentWorkoutDraftDto,
    _validateCalendarContext?: (
      draft: {
        id: string;
        revision: number;
        workout: { scheduledDate: string };
      },
      tx: import('../persistence/plan-db').PlanDb,
    ) => Promise<void>,
  ): Promise<{
    id: string;
    revision: number;
    workoutId: string | null;
    workout: {
      scheduledDate: string;
      sportType: SportType;
      sportDefinitionCode: string | null;
      name: string | null;
      notes: string | null;
      text: string;
      definition: {
        kind: WorkoutStructure['kind'];
        version: 1;
        source: 'STRUCTURE';
        structure: WorkoutStructure;
      };
    };
    state: 'READY' | 'APPLIED' | 'DISCARDED' | 'EXPIRED';
    calendarWorkout: ReturnType<typeof calendarWorkoutPreview> & {
      calendarTodayYmd: string;
    };
  }> {
    throw new GoneException(
      'Independent workout drafts are retired; use the primary plan calendar working draft.',
    );
  }

  /** Historical creation endpoints now append to the same current plan. */
  async createIndependentWorkoutInTransaction(
    userId: string,
    dto: CreateScheduledWorkoutDto,
    tx: Prisma.TransactionClient,
  ) {
    await acquireHashtextAdvisoryXactLock(tx, userId);
    return this.createIndependentWorkoutLocked(userId, dto, tx);
  }

  private async createIndependentWorkoutLocked(
    userId: string,
    dto: CreateScheduledWorkoutDto,
    tx: Prisma.TransactionClient,
  ) {
    if (!isCalendarDate(dto.scheduledDate))
      throw new UnprocessableEntityException('Invalid workout date');
    this.assertWorkoutDefinitionPresent(dto);
    const definition = this.resolveWorkoutDefinitionInput(dto);
    const scheduledDate = scheduledDateFromCalendar(dto.scheduledDate);
    const primary = await this.ensurePrimaryPlanRow(userId, tx);
    const plan = await this.assertPlanOwnership(userId, primary.id, tx);
    await this.assertNewWorkoutMutable(userId, plan, scheduledDate, tx);
    const dayOffset = this.dayOffsetFromScheduledDate(
      primary.startDate!,
      scheduledDate,
    );
    const sessionIndex = await this.nextPlanSessionIndex(
      tx,
      primary.id,
      dayOffset,
    );
    const sportType = normalizeSportFamily(
      dto.sportType,
      dto.sportDefinitionCode,
      definition.kind,
    );
    const candidateSportCode = normalizeSportDefinitionCode(
      sportType,
      dto.sportDefinitionCode,
    );
    const matchedSports = await readWorkoutSportDefinitions(tx, [
      candidateSportCode,
    ]);
    const sportDefinitionCode =
      matchedSports.find(
        (sport) =>
          sport.code === candidateSportCode && sport.family === sportType,
      )?.code ?? defaultSportDefinitionCode(sportType);
    const row = await this.workouts.create(
      {
        data: {
          userId,
          planId: primary.id,
          dayOffset,
          sessionIndex,
          scheduledDate,
          sportType,
          sportDefinitionCode,
          name: dto.name ?? null,
          text: definition.text,
          notes: dto.notes ?? null,
          ...normalizeSwimPoolFields(
            sportType,
            dto.poolLength,
            dto.poolLengthUnit,
          ),
          structureKind: definition.kind,
          dslVersion: definition.version,
          status: 'PLANNED',
        },
        include: this.buildScheduledWorkoutInclude(),
      },
      tx,
    );
    await this.replaceWorkoutDefinition(tx, row.id, definition);
    const full = await this.workouts.findUnique(
      {
        where: { id: row.id },
        include: this.buildScheduledWorkoutInclude(),
      },
      tx,
    );
    await this.calendarValidation.assertStored(userId, [row.id], tx);
    return { workout: this.normalizePlanWorkoutRow(full) };
  }

  async getIndependentWorkoutDetail(userId: string, workoutId: string) {
    const workout = await this.workouts.findUnique({
      where: { id: workoutId },
      include: {
        steps: {
          where: { parentId: null },
          orderBy: { orderIndex: 'asc' },
          include: {
            children: {
              orderBy: { orderIndex: 'asc' },
            },
          },
        },
        strengthExercises: this.buildStrengthExercisesInclude(),
        links: this.buildWorkoutLinksInclude(),
      },
    });

    if (!workout || workout.userId !== userId || workout.planId != null) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: 'Workout not found',
      });
    }

    await this.attachActualLoadToWorkout(workout);
    const resolved = await this.resolveWorkoutTargetsForRead(userId, workout);
    const mutability = await this.workoutMutabilityInput(userId, {
      ...workout,
      plan: { status: 'ACTIVE' },
    });

    return {
      workout: {
        ...this.normalizePlanWorkoutRow(resolved),
        ...this.workoutCapabilityProjection(mutability),
        calendarMoveAllowed: false,
      },
    };
  }

  async updateIndependentWorkout(
    userId: string,
    workoutId: string,
    dto: UpdateIndependentWorkoutDto,
  ) {
    if (!isCalendarDate(dto.scheduledDate))
      throw new UnprocessableEntityException('Invalid workout date');
    this.assertWorkoutDefinitionPresent(dto);
    const definition = this.resolveWorkoutDefinitionInput(dto);
    const workout = await this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      await lockFitnessUser(tx, userId);
      await this.workouts.lockForUpdate(workoutId, tx);
      const current = await this.workouts.findFirst(
        {
          where: { id: workoutId, userId, planId: null },
          include: { links: this.buildWorkoutLinksInclude() },
        },
        tx,
      );
      if (!current || current.revision !== dto.expectedRevision)
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.PLAN_PROPOSAL_CONFLICT,
          message: 'Independent workout changed; refresh the calendar',
        });
      const mutability = await this.workoutMutabilityInput(
        userId,
        { ...current, plan: { status: 'ACTIVE' } },
        tx,
      );
      this.workoutMutability.assertMutable(mutability, 'PRESCRIPTION');
      if (dto.scheduledDate < mutability.athleteTodayYmd)
        throw new UnprocessableEntityException('Workout date has passed');
      const scheduledDate = scheduledDateFromCalendar(dto.scheduledDate);
      const sessionIndex =
        dto.scheduledDate === mutability.scheduledDateYmd
          ? current.sessionIndex
          : await this.nextIndependentSessionIndex(tx, userId, scheduledDate);
      const sportType = normalizeSportFamily(
        dto.sportType,
        dto.sportDefinitionCode,
        definition.kind,
      );
      await this.workouts.update(
        {
          where: { id: workoutId },
          data: {
            scheduledDate,
            sessionIndex,
            sportType,
            sportDefinitionCode: normalizeSportDefinitionCode(
              sportType,
              dto.sportDefinitionCode,
            ),
            name: dto.name ?? null,
            notes: dto.notes ?? null,
            ...normalizeSwimPoolFields(
              sportType,
              dto.poolLength,
              dto.poolLengthUnit,
            ),
            text: definition.text,
            structureKind: definition.kind,
            dslVersion: definition.version,
            revision: { increment: 1 },
          },
        },
        tx,
      );
      await this.replaceWorkoutDefinition(tx, workoutId, definition);
      await this.markExternalMappings(tx, [workoutId], 'LOCAL_CHANGED');
      await this.calendarValidation.assertStored(userId, [workoutId], tx);
      return this.normalizePlanWorkoutRow(
        await this.workouts.findUnique(
          {
            where: { id: workoutId },
            include: this.buildScheduledWorkoutInclude(),
          },
          tx,
        ),
      );
    });
    await this.emitWorkoutsChanged(userId, 'independent_update', [workoutId]);
    return { workout };
  }

  async deleteIndependentWorkout(userId: string, workoutId: string) {
    await this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      await lockFitnessUser(tx, userId);
      await this.workouts.lockForUpdate(workoutId, tx);
      const workout = await this.workouts.findUnique(
        {
          where: { id: workoutId },
          select: {
            id: true,
            userId: true,
            planId: true,
            origin: true,
            status: true,
            scheduledDate: true,
          },
        },
        tx,
      );
      if (!workout || workout.userId !== userId || workout.planId != null) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Workout not found',
        });
      }
      if (workout.status !== 'PLANNED') {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Only planned independent workouts can be deleted',
        });
      }
      await this.assertWorkoutHasNoActivityLink(workoutId, tx);
      this.workoutMutability.assertMutable(
        await this.workoutMutabilityInput(
          userId,
          { ...workout, links: [], plan: { status: 'ACTIVE' } },
          tx,
        ),
        'DELETE',
      );
      await this.markExternalMappings(tx, [workoutId], 'LOCAL_DELETED');
      await this.workouts.delete({ where: { id: workoutId } }, tx);
    });
    await this.emitWorkoutsChanged(userId, 'independent_delete', [workoutId]);

    return { success: true as const };
  }

  async createPlanWorkout(
    userId: string,
    planId: string,
    { idempotencyKey, ...dto }: CreateCalendarWorkoutDto,
    meta?: CoachEventMeta,
  ) {
    if (!isCalendarDate(dto.scheduledDate))
      throw new UnprocessableEntityException('Invalid workout date');
    const create = async (tx: Prisma.TransactionClient) => {
      this.assertWorkoutDefinitionPresent(dto);
      const definition = this.resolveWorkoutDefinitionInput(dto);
      const plan = await this.assertPlanOwnership(userId, planId, tx);
      if (plan.status !== 'ACTIVE' && plan.status !== 'PAUSED') {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Workout can only be added to active or paused plans',
        });
      }
      if (!plan.startDate) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Plan start date is required',
        });
      }

      const scheduledDate = scheduledDateFromCalendar(dto.scheduledDate);
      await this.assertNewWorkoutMutable(userId, plan, scheduledDate, tx);
      const dayOffset = this.dayOffsetFromScheduledDate(
        plan.startDate,
        scheduledDate,
      );
      const sessionIndex = await this.nextPlanSessionIndex(
        tx,
        planId,
        dayOffset,
      );
      const row = await this.workouts.create(
        {
          data: {
            userId,
            planId,
            dayOffset,
            sessionIndex,
            scheduledDate,
            sportType: normalizeSportFamily(
              dto.sportType,
              dto.sportDefinitionCode,
              definition.kind,
            ),
            sportDefinitionCode: normalizeSportDefinitionCode(
              normalizeSportFamily(
                dto.sportType,
                dto.sportDefinitionCode,
                definition.kind,
              ),
              dto.sportDefinitionCode,
            ),
            name: dto.name ?? null,
            text: definition.text,
            notes: dto.notes ?? null,
            ...normalizeSwimPoolFields(
              normalizeSportFamily(
                dto.sportType,
                dto.sportDefinitionCode,
                definition.kind,
              ),
              dto.poolLength,
              dto.poolLengthUnit,
            ),
            structureKind: definition.kind,
            dslVersion: definition.version,
            status: 'PLANNED',
          },
        },
        tx,
      );
      await this.replaceWorkoutDefinition(tx, row.id, definition);
      await this.planLoadEstimator.applyForWorkout(row.id, { tx: tx });

      await this.coachContext.appendEvent({
        tx: tx,
        userId,
        planId,
        type: 'ADAPTATION_APPLIED',
        source: meta?.source ?? 'system',
        decisionId: meta?.decisionId ?? null,
        branchId: meta?.branchId ?? null,
        commitId: meta?.commitId ?? null,
        payload: {
          action: meta?.action ?? 'workout_create',
          workoutId: row.id,
          scheduledDate: dto.scheduledDate,
        },
      });

      await this.assertStoredScheduleConstraints(
        tx,
        planId,
        [row.id],
        undefined,
        plan,
      );
      const full = await this.workouts.findUnique(
        {
          where: { id: row.id },
          include: this.buildScheduledWorkoutInclude(),
        },
        tx,
      );
      return { workout: this.normalizePlanWorkoutRow(full) };
    };

    const { workout, created } = await this.createWorkoutOnce(
      userId,
      idempotencyKey,
      { planId, dto },
      create,
    );
    if (created)
      await this.emitWorkoutsChanged(
        userId,
        'plan_workout_create',
        workout?.id ? [workout.id] : [],
        planId,
      );
    return { workout };
  }

  async attachWorkoutToPlan(
    userId: string,
    planId: string,
    workoutId: string,
    meta?: CoachEventMeta,
  ) {
    const updated = await this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      await lockFitnessUser(tx, userId);
      const plan = await this.assertPlanOwnership(userId, planId, tx);
      if (!plan.startDate) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Plan start date is required',
        });
      }

      await this.workouts.lockForUpdate(workoutId, tx);
      const workout = await this.workouts.findFirst(
        {
          where: { id: workoutId, userId },
          include: { plan: true },
        },
        tx,
      );
      if (!workout) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Workout not found',
        });
      }
      if (workout.planId != null) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Workout already belongs to a plan',
        });
      }
      if (!workout.scheduledDate) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Independent workout is missing scheduled date',
        });
      }

      await this.assertWorkoutHasNoActivityLink(workoutId, tx);
      this.workoutMutability.assertMutable(
        await this.workoutMutabilityInput(
          userId,
          { ...workout, links: [], plan: { status: 'ACTIVE' } },
          tx,
        ),
        'SCHEDULE',
      );
      await this.assertNewWorkoutMutable(
        userId,
        plan,
        workout.scheduledDate,
        tx,
      );

      const dayOffset = this.dayOffsetFromScheduledDate(
        plan.startDate,
        workout.scheduledDate,
      );
      const sessionIndex = await this.nextPlanSessionIndex(
        tx,
        planId,
        dayOffset,
      );

      const row = await this.workouts.update(
        {
          where: { id: workoutId },
          data: {
            planId,
            dayOffset,
            sessionIndex,
            revision: { increment: 1 },
          },
          include: this.buildScheduledWorkoutInclude(),
        },
        tx,
      );

      await this.planLoadEstimator.applyForWorkout(workoutId, {
        tx: tx,
      });

      await this.coachContext.appendEvent({
        tx: tx,
        userId,
        planId,
        type: 'ADAPTATION_APPLIED',
        source: meta?.source ?? 'system',
        decisionId: meta?.decisionId ?? null,
        branchId: meta?.branchId ?? null,
        commitId: meta?.commitId ?? null,
        payload: {
          action: meta?.action ?? 'workout_attach_to_plan',
          workoutId,
        },
      });

      await this.assertStoredScheduleConstraints(
        tx,
        planId,
        [row.id],
        undefined,
        plan,
      );
      return row;
    });

    await this.emitWorkoutsChanged(
      userId,
      'workout_attach_to_plan',
      [workoutId],
      planId,
    );
    return {
      workout: this.normalizePlanWorkoutRow(updated),
    };
  }

  /** 任意有效活动关联存在时不允许改期 / 跳过 / 删除该节课（需先在活动侧解绑）。 */
  private async assertWorkoutHasNoActivityLink(workoutId: string, tx?: PlanDb) {
    const link = await this.links.findFirst(
      {
        where: {
          planWorkoutId: workoutId,
          unlinkedAt: null,
        },
        select: { id: true },
      },
      tx,
    );
    if (link) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.WORKOUT_IMMUTABLE,
        message:
          'This workout is linked to an activity. Remove all active links before postponing, skipping, or deleting.',
      });
    }
  }

  private async markExternalMappings(
    tx: Tx,
    workoutIds: string[],
    syncState: 'LOCAL_CHANGED' | 'LOCAL_DELETED',
  ) {
    if (!workoutIds.length) return;
    await this.workouts.updateExternalMappings(
      {
        where: {
          planWorkoutId: { in: [...new Set(workoutIds)] },
          syncState: { notIn: ['LOCAL_DELETED', 'REMOTE_DELETED'] },
        },
        data: {
          syncState,
          lastError: null,
          ...(syncState === 'LOCAL_DELETED'
            ? { localDeletedAt: new Date() }
            : {}),
        },
      },
      tx,
    );
  }

  private assertMutablePlanStatus(status: PlanStatus) {
    if (
      status === 'DRAFT' ||
      status === 'SCHEDULED' ||
      status === 'ACTIVE' ||
      status === 'PAUSED'
    )
      return;
    throw new BusinessException({
      code: BUSINESS_ERROR_CODE.WORKOUT_IMMUTABLE,
      message: 'Plan is not editable',
    });
  }

  private async emitDraftChanged(
    userId: string,
    plan: { id?: string; status?: string } | null | undefined,
  ) {
    if (!this.events || !plan?.id || plan.status !== 'DRAFT') return;
    try {
      await this.events.emitAsync(
        PLAN_DRAFT_CHANGED_EVENT,
        new PlanDraftChangedEvent(userId, plan.id),
      );
    } catch (error) {
      this.logger.warn(
        `Failed to emit plan.draftChanged ${plan.id}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /** Fire after committed create/update/delete/move of planned workouts. */
  notifyActivityLinkChanged(
    userId: string,
    reason: 'activity_link' | 'activity_unlink',
    workoutIds: string[] = [],
    planId: string | null = null,
    affectedDays?: string[],
  ) {
    return this.emitWorkoutsChanged(
      userId,
      reason,
      workoutIds,
      planId,
      affectedDays,
    );
  }

  private async emitWorkoutsChanged(
    userId: string,
    reason: string,
    workoutIds: string[] = [],
    planId: string | null = null,
    affectedDays?: string[],
  ) {
    if (!this.events) return;
    try {
      await this.events.emitAsync(
        PLAN_WORKOUTS_CHANGED_EVENT,
        new PlanWorkoutsChangedEvent(
          userId,
          reason,
          workoutIds,
          planId,
          undefined,
          affectedDays,
        ),
      );
    } catch (error) {
      this.logger.warn(
        `Failed to emit plan.workoutsChanged user=${userId} reason=${reason}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private async assertPlanOwnership(
    userId: string,
    planId: string,
    tx?: PlanDb,
  ) {
    const plan = await this.plans.findUnique(
      {
        where: { id: planId },
        include: {
          supersededBy: {
            select: {
              status: true,
              startDate: true,
              activationBlockedAt: true,
            },
          },
        },
      },
      tx,
    );
    if (!plan || plan.userId !== userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: 'Plan not found',
      });
    }
    return plan;
  }

  private async assertWorkoutOwnership(
    userId: string,
    planId: string,
    workoutId: string,
    tx?: PlanDb,
  ) {
    const workout = await this.workouts.findUnique(
      {
        where: { id: workoutId },
        include: {
          plan: {
            include: {
              supersededBy: {
                select: {
                  status: true,
                  startDate: true,
                  activationBlockedAt: true,
                },
              },
            },
          },
          links: this.buildWorkoutLinksInclude(),
        },
      },
      tx,
    );
    if (
      !workout ||
      workout.planId !== planId ||
      workout.plan?.userId !== userId
    ) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: 'Workout not found',
      });
    }
    return workout;
  }

  private async assertWorkoutMutable(
    userId: string,
    workout: Awaited<ReturnType<PlanWriteSupport['assertWorkoutOwnership']>>,
    kind: WorkoutMutationKind,
    tx?: PlanDb,
  ) {
    const input = await this.workoutMutabilityInput(userId, workout, tx);
    this.workoutMutability.assertMutable(input, kind);
    return input;
  }

  private assertDestinationMutable(
    source: ReturnType<PlanWriteSupport['resolveWorkoutMutability']>,
    start: Date | null,
    dayOffset: number,
  ) {
    if (!start) return;
    this.workoutMutability.assertMutable(
      {
        ...source,
        scheduledDateYmd: normalizePlanDate(this.addDays(start, dayOffset)),
      },
      'SCHEDULE',
    );
  }

  private async workoutMutabilityInput(
    userId: string,
    workout: Parameters<PlanWriteSupport['resolveWorkoutMutability']>[0],
    tx?: PlanDb,
  ) {
    return this.resolveWorkoutMutability(
      workout,
      await this.userService.getPreferredTimezone(userId, tx),
    );
  }

  private resolveWorkoutMutability(
    workout: {
      status: string;
      scheduledDate: Date | null;
      origin?: WorkoutOrigin | string | null;
      links: unknown[];
      plan: {
        id?: string;
        status: string;
        generationMetadata?: unknown;
        startDate?: Date | null;
        endDate?: Date | null;
        planningMode?: string;
        activationTimezone?: string | null;
        supersededBy?: {
          status: string;
          startDate: Date | null;
          activationBlockedAt?: Date | null;
        } | null;
      };
    },
    preferredTimezone: string | null | undefined,
    calendar?: { now: Date; todayByPlan: Map<string | null, string> },
  ) {
    // All rows in one response share an instant, even across local midnight.
    // Historical independent sessions use the athlete's timezone (null key).
    const key = workout.plan.id ?? null;
    let athleteTodayYmd = calendar?.todayByPlan.get(key);
    if (!athleteTodayYmd) {
      const timezone =
        this.parseStoredScheduleConstraints(workout.plan.generationMetadata)
          ?.calendarTimeZone ??
        workout.plan.activationTimezone ??
        preferredTimezone;
      const now = calendar?.now ?? new Date();
      athleteTodayYmd =
        activityCalendarYmdInZone(now, timezone) ??
        now.toISOString().slice(0, 10);
      calendar?.todayByPlan.set(key, athleteTodayYmd);
    }
    return {
      planStatus: workout.plan.status,
      workoutStatus: workout.status,
      scheduledDateYmd: workout.scheduledDate
        ? workout.scheduledDate.toISOString().slice(0, 10)
        : null,
      athleteTodayYmd,
      activeActivityLinkCount: workout.links.length,
      workoutOrigin: normalizeWorkoutOrigin(workout.origin),
      planStartYmd: workout.plan.startDate?.toISOString().slice(0, 10),
      planEndYmd:
        workout.plan.planningMode !== 'ROLLING'
          ? workout.plan.endDate?.toISOString().slice(0, 10)
          : undefined,
      pendingSupersessionYmd:
        workout.plan.supersededBy?.status === 'SCHEDULED' &&
        !workout.plan.supersededBy.activationBlockedAt &&
        workout.plan.supersededBy.startDate
          ? workout.plan.supersededBy.startDate.toISOString().slice(0, 10)
          : null,
    };
  }

  private workoutCapabilityProjection(
    input: ReturnType<PlanWriteSupport['resolveWorkoutMutability']>,
  ) {
    const edit = this.workoutMutability.reason(input, 'PRESCRIPTION');
    const remove = this.workoutMutability.reason(input, 'DELETE');
    const postpone = this.workoutMutability.reason(input, 'SCHEDULE');
    const skip =
      this.workoutMutability.reason(input, 'STATUS') ??
      (input.activeActivityLinkCount ? 'ACTIVITY_LINKED' : null);
    return {
      calendarTodayYmd: input.athleteTodayYmd,
      calendarMoveWindow: {
        from:
          input.planStartYmd && input.planStartYmd > input.athleteTodayYmd
            ? input.planStartYmd
            : input.athleteTodayYmd,
        through: input.planEndYmd,
        before: input.pendingSupersessionYmd ?? undefined,
      },
      calendarMoveAllowed:
        !postpone && ['ACTIVE', 'PAUSED'].includes(input.planStatus),
      capabilities: {
        edit: !edit,
        delete: !remove,
        postpone: !postpone,
        skip: !skip,
      },
      capabilityReasons: { edit, delete: remove, postpone, skip },
    };
  }

  private async assertNewWorkoutMutable(
    userId: string,
    plan: Awaited<ReturnType<PlanWriteSupport['assertPlanOwnership']>>,
    scheduledDate: Date | null,
    tx?: PlanDb,
  ) {
    const timezone =
      this.parseStoredScheduleConstraints(plan.generationMetadata)
        ?.calendarTimeZone ??
      plan.activationTimezone ??
      (await this.userService.getPreferredTimezone(userId, tx));
    const now = new Date();
    const athleteTodayYmd =
      activityCalendarYmdInZone(now, timezone) ??
      now.toISOString().slice(0, 10);
    const scheduledDateYmd = scheduledDate?.toISOString().slice(0, 10) ?? null;
    if (plan.startDate && scheduledDate) {
      const dayOffset = this.dayOffsetFromScheduledDate(
        plan.startDate,
        scheduledDate,
      );
      const rollingAllowsLocalToday =
        plan.planningMode === 'ROLLING' &&
        scheduledDateYmd != null &&
        scheduledDateYmd >= athleteTodayYmd;
      if (
        (!rollingAllowsLocalToday && dayOffset < 0) ||
        (plan.planningMode !== 'ROLLING' && dayOffset >= plan.periodWeeks * 7)
      ) {
        throw new UnprocessableEntityException(
          'Workout lies outside the plan period',
        );
      }
    }
    this.workoutMutability.assertMutable(
      {
        planStatus: plan.status,
        workoutStatus: 'PLANNED',
        scheduledDateYmd,
        athleteTodayYmd,
        activeActivityLinkCount: 0,
        pendingSupersessionYmd:
          plan.supersededBy?.status === 'SCHEDULED' &&
          !plan.supersededBy.activationBlockedAt &&
          plan.supersededBy.startDate
            ? plan.supersededBy.startDate.toISOString().slice(0, 10)
            : null,
      },
      'SCHEDULE',
    );
  }

  private validatePlanWorkouts(
    workouts: PersistedWorkoutInput[],
    planningMode: 'FIXED' | 'ROLLING' = 'FIXED',
  ) {
    // 同一天允许多节课，但 sessionIndex 必须唯一，避免覆盖同一日的第二练。
    if (!Array.isArray(workouts) || workouts.length === 0) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: 'At least one workout is required',
      });
    }

    const keys = new Set<string>();
    for (const [index, workout] of workouts.entries()) {
      if (
        !Number.isInteger(workout.weekIndex) ||
        workout.weekIndex < 1 ||
        (planningMode !== 'ROLLING' && workout.weekIndex > 520) ||
        !Number.isInteger(workout.dayIndex) ||
        workout.dayIndex < 1 ||
        workout.dayIndex > 7 ||
        !Number.isInteger(workout.sessionIndex ?? 1) ||
        (workout.sessionIndex ?? 1) < 1
      ) {
        throw new UnprocessableEntityException(
          'Invalid workout schedule position',
        );
      }
      if (
        !workout.definition &&
        (!workout.text || workout.text.trim().length === 0)
      ) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: `Workout ${index + 1} definition cannot be empty`,
        });
      }
      const sessionIndex = workout.sessionIndex ?? 1;
      const key = `${workout.weekIndex}-${workout.dayIndex}-${sessionIndex}`;
      if (keys.has(key)) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: `Duplicate workout position: ${key}`,
        });
      }
      keys.add(key);
    }
  }

  private assertWorkoutDefinitionPresent(input: {
    text?: string;
    definition?: unknown;
  }) {
    if (input.definition) return;
    if (typeof input.text === 'string' && input.text.trim()) return;
    throw new BusinessException({
      code: BUSINESS_ERROR_CODE.COMMON,
      message: 'Workout definition cannot be empty',
    });
  }

  private resolveWorkoutDefinitionInput(input: {
    text?: string;
    structureKind?: string;
    blocks?: unknown;
    definition?: ParseWorkoutDefinitionDto;
    sportType?: string | null;
  }): ResolvedWorkoutDefinition {
    try {
      const resolveOpts = input.sportType
        ? { sportType: input.sportType }
        : undefined;
      if (input.definition) {
        const raw = input.definition;
        const definitionInput: WorkoutDefinitionInput =
          raw.source === 'STRUCTURE'
            ? {
                kind: raw.kind,
                version: raw.version ?? 1,
                source: 'STRUCTURE',
                structure: raw.structure as WorkoutStructure,
              }
            : {
                kind: raw.kind,
                version: raw.version ?? 1,
                source: 'TEXT',
                text: String(raw.text ?? ''),
              };
        return this.workoutDefinitionService.resolve(
          definitionInput,
          resolveOpts,
        );
      }

      const legacyBlocks = this.getLegacyBlocksInput(input.blocks);
      if (legacyBlocks) {
        return this.workoutDefinitionService.resolve(
          {
            kind: 'ENDURANCE',
            version: 1,
            source: 'STRUCTURE',
            structure: {
              kind: 'ENDURANCE',
              version: 1,
              blocks: legacyBlocks as EndurancePlanBlock[],
            },
          },
          resolveOpts,
        );
      }

      return this.workoutDefinitionService.resolve(
        {
          kind: (input.structureKind ??
            'ENDURANCE') as WorkoutStructure['kind'],
          version: 1,
          source: 'TEXT',
          text: String(input.text ?? ''),
        },
        resolveOpts,
      );
    } catch (error) {
      if (error instanceof WorkoutDefinitionValidationError) {
        throw new UnprocessableEntityException({
          code: 'WORKOUT_DEFINITION_INVALID',
          message: error.message,
          data: { issues: error.issues },
        });
      }
      throw error;
    }
  }

  private getLegacyBlocksInput(blocksInput?: unknown): PlanBlock[] | null {
    if (Array.isArray(blocksInput)) return blocksInput as PlanBlock[];
    if (typeof blocksInput === 'string' && blocksInput.trim().length > 0) {
      try {
        const parsed = JSON.parse(blocksInput);
        if (Array.isArray(parsed)) return parsed as PlanBlock[];
      } catch {
        return null;
      }
    }
    return null;
  }

  private getWorkoutBlocksForPersist(
    text: string,
    blocksInput?: unknown,
  ): PlanBlock[] {
    if (Array.isArray(blocksInput)) {
      return blocksInput as PlanBlock[];
    }
    if (typeof blocksInput === 'string' && blocksInput.trim().length > 0) {
      try {
        const parsed = JSON.parse(blocksInput);
        if (Array.isArray(parsed)) {
          return parsed as PlanBlock[];
        }
      } catch {
        // Fall back to DSL text below.
      }
    }
    return this.workoutService.parsePlanText(text);
  }

  private async replaceWorkoutDefinition(
    tx: Tx,
    workoutId: string,
    definition: ResolvedWorkoutDefinition,
    plannedSessionRpe?: number | null,
  ) {
    await this.workouts.update(
      {
        where: { id: workoutId },
        data: {
          text: definition.text,
          structureKind: definition.kind,
          dslVersion: definition.version,
          ...workoutMetrics(definition, plannedSessionRpe),
        },
      },
      tx,
    );

    if (definition.structure.kind === 'ENDURANCE') {
      await this.workouts.deleteExercises(
        {
          where: { workoutId },
        },
        tx,
      );
      await this.replaceWorkoutSteps(
        tx,
        workoutId,
        definition.text,
        definition.structure.blocks,
      );
      return;
    }

    await this.links.deleteSteps({ where: { workoutId } }, tx);
    if (definition.structure.kind === 'STRENGTH') {
      await this.workoutPersistence.replaceStrength(
        tx,
        workoutId,
        definition.structure,
      );
      return;
    }
    await this.workouts.deleteExercises(
      {
        where: { workoutId },
      },
      tx,
    );
  }

  private async replaceWorkoutSteps(
    tx: Tx,
    workoutId: string,
    text: string,
    blocksInput?: unknown,
    created?: NewWorkoutContext,
  ) {
    // 结构化编辑器会传 blocks；保留 text 作为 DSL 展示源，但 step 树以 blocks 为准，避免 zone provenance 丢失。
    const blocks = this.getWorkoutBlocksForPersist(text, blocksInput);
    const stepDrafts = this.workoutService.assignNewPrescriptionModes(
      await this.attachZoneSnapshotsToStepDrafts(
        tx,
        workoutId,
        this.workoutService.buildWorkoutPlanSteps(blocks),
        created,
      ),
    );
    this.assertZoneTargetsValid(stepDrafts);
    if (!created) await this.links.deleteSteps({ where: { workoutId } }, tx);
    await this.createWorkoutPlanSteps(tx, workoutId, stepDrafts);
  }

  private hasZoneDraftNeedingSnapshot(steps: WorkoutPlanStepDraft[]): boolean {
    for (const step of steps) {
      const hasZoneReference =
        typeof step.targetZoneIndex === 'number' && step.targetZoneIndex > 0;
      if (hasZoneReference) return true;
      if (
        step.children?.length &&
        this.hasZoneDraftNeedingSnapshot(step.children)
      ) {
        return true;
      }
    }
    return false;
  }

  private clearUnavailableZoneProjections(
    steps: WorkoutPlanStepDraft[],
  ): WorkoutPlanStepDraft[] {
    return steps.map((step) => {
      const children = step.children?.length
        ? this.clearUnavailableZoneProjections(step.children)
        : step.children;
      const hasZoneReference =
        typeof step.targetZoneIndex === 'number' && step.targetZoneIndex > 0;
      if (!hasZoneReference) return { ...step, children };
      return {
        ...step,
        children,
        targetValueLow: null,
        targetValueHigh: null,
        targetUnit: null,
        targetZoneLabel: `Z${step.targetZoneIndex}`,
        targetZoneSystem: null,
        targetZoneSource: null,
        targetZoneBasis: null,
        targetResolutionMode: 'DYNAMIC_ZONE',
        targetZoneSystemKey: null,
        targetZoneFingerprint: null,
      };
    });
  }

  private assertZoneTargetsValid(steps: WorkoutPlanStepDraft[]): void {
    for (const step of steps) {
      const hasZoneReference =
        typeof step.targetZoneIndex === 'number' && step.targetZoneIndex > 0;
      if (
        hasZoneReference &&
        (step.targetResolutionMode !== 'DYNAMIC_ZONE' ||
          this.resolveDraftZoneType(step) == null)
      ) {
        throw new UnprocessableEntityException(
          'Workout zone target requires a supported target dimension',
        );
      }
      if (step.children?.length) {
        this.assertZoneTargetsValid(step.children);
      }
    }
  }

  private resolveDraftZoneType(
    step: WorkoutPlanStepDraft,
  ): ZoneSnapshotType | null {
    if (step.targetType === 'HEART_RATE') return 'HEART_RATE';
    if (step.targetType === 'POWER') return 'POWER';
    if (step.targetType === 'SPEED') return 'PACE';
    return null;
  }

  private toFiniteNumber(value: unknown): number | undefined {
    const numericValue = Number(value);
    return Number.isFinite(numericValue) ? numericValue : undefined;
  }

  private compactZoneBasisSnapshot(
    snapshot: ZoneBasisSnapshot,
  ): ZoneBasisSnapshot {
    return Object.fromEntries(
      Object.entries(snapshot)
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => {
          if (
            value &&
            typeof value === 'object' &&
            !Array.isArray(value) &&
            !(value instanceof Date)
          ) {
            return [
              key,
              this.compactZoneBasisSnapshot(value as ZoneBasisSnapshot),
            ];
          }
          return [key, value];
        }),
    );
  }

  private pickZoneByIndex(
    setting: ResolvedZoneSetting | undefined,
    zoneIndex: number,
  ) {
    const zones = Array.isArray(setting?.zones) ? setting.zones : [];
    return (
      zones.find((zone, index) => (zone.order ?? index + 1) === zoneIndex) ??
      zones[zoneIndex - 1]
    );
  }

  private getZoneTargetRange(args: {
    zoneType: ZoneSnapshotType;
    sportType: SportType;
    zone: ReturnType<PlanWriteSupport['pickZoneByIndex']>;
  }): {
    low?: number;
    high?: number;
    targetUnit: string;
    dbUnit: string;
  } | null {
    const low = this.toFiniteNumber(args.zone?.min);
    const high = this.toFiniteNumber(args.zone?.max);
    if (low == null && high == null) return null;

    if (args.zoneType === 'HEART_RATE') {
      return {
        low,
        high,
        targetUnit: 'bpm',
        dbUnit: 'BPM',
      };
    }
    if (args.zoneType === 'POWER') {
      return {
        low,
        high,
        targetUnit: 'W',
        dbUnit: 'WATTS',
      };
    }

    if (args.sportType === SportType.CYCLING) {
      const toKmh = (secPerMeter: number | undefined) =>
        secPerMeter != null && secPerMeter > 0
          ? Math.round((3.6 / secPerMeter) * 1_000_000) / 1_000_000
          : undefined;
      const slowerKmh = toKmh(high);
      const fasterKmh = toKmh(low);
      const [kmhLow, kmhHigh] =
        slowerKmh != null && fasterKmh != null && slowerKmh > fasterKmh
          ? [fasterKmh, slowerKmh]
          : [slowerKmh, fasterKmh];
      return {
        low: kmhLow,
        high: kmhHigh,
        targetUnit: 'km/h',
        dbUnit: 'KMH',
      };
    }

    const speedUnit = getExpressionSpeedUnitForSport(args.sportType);
    const scale = speedUnit === 'sec/100m' ? 100 : 1000;
    const project = (value: number | undefined) =>
      value == null
        ? undefined
        : Math.round(value * scale * 1_000_000) / 1_000_000;
    return {
      low: project(low),
      high: project(high),
      targetUnit: speedUnit,
      dbUnit: 'SECONDS',
    };
  }

  private buildZoneBasisSnapshot(args: {
    zoneType: ZoneSnapshotType;
    sportType: SportType;
    benchmark?: ZoneBase | string | null;
    profile?: UserProfileResponse;
    targetLow?: number;
    targetHigh?: number;
    targetUnit?: string;
  }): ZoneBasisSnapshot {
    const benchmark = args.benchmark ?? ZoneBase.CUSTOM;
    const pick = (value: unknown) => {
      const numericValue = this.toFiniteNumber(value);
      return numericValue != null && numericValue > 0
        ? numericValue
        : undefined;
    };
    const base: ZoneBasisSnapshot = {
      zoneType: args.zoneType,
      sportType: args.sportType,
      benchmark,
      targetLow: args.targetLow,
      targetHigh: args.targetHigh,
      targetUnit: args.targetUnit,
    };

    if (benchmark === ZoneBase.CUSTOM) {
      return this.compactZoneBasisSnapshot({
        ...base,
        benchmarkSource: 'CUSTOM',
      });
    }

    if (args.zoneType === 'HEART_RATE') {
      if (benchmark === ZoneBase.HRR) {
        const maxHeartRate = pick(args.profile?.maxHeartRate);
        const restingHeartRate = pick(args.profile?.restingHeartRate);
        const reserve =
          maxHeartRate != null && restingHeartRate != null
            ? maxHeartRate - restingHeartRate
            : undefined;
        return this.compactZoneBasisSnapshot({
          ...base,
          benchmarkValue: reserve != null && reserve > 0 ? reserve : undefined,
          benchmarkUnit: 'bpm',
          benchmarkSource:
            reserve != null && reserve > 0 ? 'PROFILE' : 'UNKNOWN',
          inputs: {
            maxHeartRate,
            restingHeartRate,
          },
        });
      }

      if (benchmark === ZoneBase.LTHR) {
        const resolvedLthr = resolveLthrForCalculation({
          lthr: pick(args.profile?.lthr),
          maxHeartRate: pick(args.profile?.maxHeartRate),
        });
        return this.compactZoneBasisSnapshot({
          ...base,
          benchmarkValue: resolvedLthr?.value,
          benchmarkUnit: 'bpm',
          benchmarkSource: resolvedLthr?.source ?? 'UNKNOWN',
          inputs: {
            lthr: pick(args.profile?.lthr),
            maxHeartRate: pick(args.profile?.maxHeartRate),
          },
        });
      }

      const value = pick(args.profile?.maxHeartRate);
      return this.compactZoneBasisSnapshot({
        ...base,
        benchmarkValue: value,
        benchmarkUnit: 'bpm',
        benchmarkSource: value != null ? 'PROFILE' : 'UNKNOWN',
        inputs: {
          maxHeartRate: value,
        },
      });
    }

    if (args.zoneType === 'POWER') {
      const key = benchmark === ZoneBase.CP ? 'cp' : 'ftp';
      const value = pick(args.profile?.[key]);
      return this.compactZoneBasisSnapshot({
        ...base,
        benchmarkValue: value,
        benchmarkUnit: 'W',
        benchmarkSource: value != null ? 'PROFILE' : 'UNKNOWN',
        inputs: {
          [key]: value,
        },
      });
    }

    const key =
      benchmark === ZoneBase.VO2MAX
        ? 'vo2max'
        : benchmark === ZoneBase.TP
          ? 'tp'
          : 'cs';
    const value = pick(args.profile?.[key]);
    return this.compactZoneBasisSnapshot({
      ...base,
      benchmarkValue: value,
      benchmarkUnit: benchmark === ZoneBase.VO2MAX ? 'ml/kg/min' : 'm/s',
      benchmarkSource: value != null ? 'PROFILE' : 'UNKNOWN',
      inputs: {
        [key]: value,
      },
    });
  }

  private attachZoneSnapshotToStep(
    args: WorkoutZoneSnapshot & {
      step: WorkoutPlanStepDraft;
      sportType: SportType;
    },
  ): WorkoutPlanStepDraft {
    const children = args.step.children?.length
      ? args.step.children.map((child) =>
          this.attachZoneSnapshotToStep({ ...args, step: child }),
        )
      : undefined;
    const zoneIndex = args.step.targetZoneIndex;
    const zoneType = this.resolveDraftZoneType(args.step);
    if (!zoneType || zoneIndex == null || zoneIndex <= 0) {
      return children ? { ...args.step, children } : args.step;
    }

    const setting = args.settingsByType[zoneType];
    const zone = this.pickZoneByIndex(setting, zoneIndex);
    const range = this.getZoneTargetRange({
      zoneType,
      sportType: args.sportType,
      zone,
    });
    if (!range) {
      return {
        ...args.step,
        children,
        targetValueLow: null,
        targetValueHigh: null,
        targetUnit: null,
        targetZoneLabel: `Z${zoneIndex}`,
        targetZoneSystem: null,
        targetZoneSource: null,
        targetZoneBasis: null,
        targetResolutionMode: 'DYNAMIC_ZONE',
        targetZoneSystemKey: null,
        targetZoneFingerprint: null,
      };
    }

    // 动态区间的事实来源是 zoneIndex；客户端或数据库中的旧投影不能覆盖当前区间。
    const low = range.low ?? null;
    const high = range.high ?? null;
    const benchmark = setting?.benchmark ?? args.step.targetZoneSystem;
    const zoneBasis = this.buildZoneBasisSnapshot({
      zoneType,
      sportType: args.sportType,
      benchmark,
      profile: args.profile,
      targetLow: low ?? undefined,
      targetHigh: high ?? undefined,
      targetUnit: range.targetUnit,
    });
    const dimension =
      zoneType === 'PACE'
        ? 'PACE'
        : zoneType === 'POWER'
          ? 'POWER'
          : 'HEART_RATE';
    const identity = ['RUN', 'CYCLING', 'SWIM'].includes(args.sportType)
      ? this.workoutPrescriptions.zoneIdentity({
          sportType: args.sportType as 'RUN' | 'CYCLING' | 'SWIM',
          dimension,
          setting: setting ?? { zones: [] },
        })
      : null;
    return {
      ...args.step,
      children,
      targetValueLow: low,
      targetValueHigh: high,
      targetUnit: range.dbUnit as WorkoutPlanStepDraft['targetUnit'],
      targetZoneLabel: zone?.name ?? `Z${zoneIndex}`,
      targetZoneSystem: benchmark != null ? String(benchmark) : null,
      targetZoneSource: 'TRAININGLOAD',
      targetZoneBasis: zoneBasis,
      intensityIntent:
        args.step.intensityIntent ??
        this.workoutService.inferIntensityIntent(args.step),
      targetResolutionMode: identity ? 'DYNAMIC_ZONE' : 'LEGACY_SNAPSHOT',
      targetZoneSystemKey: identity?.systemKey ?? null,
      targetZoneFingerprint: identity?.fingerprint ?? null,
    };
  }

  private async readWorkoutZones(
    tx: Tx,
    userId: string,
    sportType: SportType,
  ): Promise<WorkoutZoneSnapshot> {
    const profile = await this.userService.getComposedUserProfile(
      userId,
      sportType,
      undefined,
      tx,
    );
    const [heartRate, power, pace] = await Promise.all([
      this.userService.getHeartRateZoneSetting(
        userId,
        sportType,
        {
          maxHeartRate: profile?.maxHeartRate,
          restingHeartRate: profile?.restingHeartRate,
          lthr: profile?.lthr,
          heartRateZoneModel: profile?.heartRateZoneModel,
        },
        tx,
      ),
      this.userService.getPowerZoneSettingResolved(
        userId,
        sportType,
        {
          FTP: profile?.ftp,
          CP: profile?.cp,
          powerZoneModel: profile?.powerZoneModel,
        },
        tx,
      ),
      this.userService.getPaceZoneSettingResolved(
        userId,
        sportType,
        {
          vo2max: profile?.vo2max,
          tp: profile?.tp,
          cs: profile?.cs,
          paceZoneModel: profile?.paceZoneModel,
        },
        tx,
      ),
    ]);
    return {
      profile,
      settingsByType: { HEART_RATE: heartRate, POWER: power, PACE: pace },
    };
  }

  private async attachZoneSnapshotsToStepDrafts(
    tx: Tx,
    workoutId: string,
    stepDrafts: WorkoutPlanStepDraft[],
    created?: NewWorkoutContext,
  ): Promise<WorkoutPlanStepDraft[]> {
    if (!this.hasZoneDraftNeedingSnapshot(stepDrafts)) return stepDrafts;
    try {
      const stored = created
        ? null
        : await this.workouts.findUnique(
            {
              where: { id: workoutId },
              select: {
                userId: true,
                sportType: true,
                plan: { select: { userId: true } },
              },
            },
            tx,
          );
      const userId = created?.userId ?? stored?.userId ?? stored?.plan?.userId;
      const sportType = created?.sportType ?? stored?.sportType;
      if (!userId || !sportType)
        return this.clearUnavailableZoneProjections(stepDrafts);
      let snapshot = created?.zones.get(sportType);
      if (!snapshot) {
        snapshot = await this.readWorkoutZones(tx, userId, sportType);
        created?.zones.set(sportType, snapshot);
      }
      return stepDrafts.map((step) =>
        this.attachZoneSnapshotToStep({ step, sportType, ...snapshot }),
      );
    } catch (err) {
      if (isPrismaSerializableConflict(err)) throw err;
      this.logger.warn(
        `[replaceWorkoutSteps] attach zone snapshot failed: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return this.clearUnavailableZoneProjections(stepDrafts);
    }
  }

  private async createWorkoutPlanSteps(
    tx: Tx,
    workoutId: string,
    steps: ReturnType<WorkoutService['buildWorkoutPlanSteps']>,
    parentId: string | null = null,
  ) {
    const toCreateData = (
      step: ReturnType<WorkoutService['buildWorkoutPlanSteps']>[number],
      stepParentId: string | null,
    ): Prisma.PlanWorkoutStepUncheckedCreateInput => ({
      workoutId,
      parentId: stepParentId,
      orderIndex: step.orderIndex,
      stepType: step.stepType,
      stepAnnotations:
        step.stepAnnotations == null
          ? undefined
          : (step.stepAnnotations as Prisma.InputJsonValue),
      name: step.name ?? null,
      notes: step.notes ?? null,
      intensity: step.intensity ?? null,
      durationType: step.durationType,
      durationValue: step.durationValue ?? null,
      durationUnit: step.durationUnit ?? null,
      targetType: step.targetType ?? null,
      targetValueLow: step.targetValueLow ?? null,
      targetValueHigh: step.targetValueHigh ?? null,
      targetZoneIndex: step.targetZoneIndex ?? null,
      targetZoneLabel: step.targetZoneLabel ?? null,
      targetZoneSystem: step.targetZoneSystem ?? null,
      targetZoneSource: step.targetZoneSource ?? null,
      targetZoneBasis:
        step.targetZoneBasis == null
          ? undefined
          : (step.targetZoneBasis as Prisma.InputJsonValue),
      intensityIntent:
        step.intensityIntent == null
          ? undefined
          : (step.intensityIntent as Prisma.InputJsonValue),
      targetResolutionMode: step.targetResolutionMode ?? 'LEGACY_SNAPSHOT',
      targetZoneSystemKey: step.targetZoneSystemKey ?? null,
      targetZoneFingerprint: step.targetZoneFingerprint ?? null,
      targetUnit: step.targetUnit ?? null,
    });
    const parentSteps = steps.filter(
      (step) =>
        step.stepType === 'REPEAT' &&
        Array.isArray(step.children) &&
        step.children.length > 0,
    );
    const leafSteps = steps.filter((step) => !parentSteps.includes(step));

    // 同层叶子节点不依赖返回 ID，一次写入；只有 REPEAT 父节点需要单条创建
    // 取得 parentId 后递归。常见的线性训练课因此从 N 次 INSERT 降为 1 次。
    if (leafSteps.length > 0) {
      await this.links.createSteps(
        {
          data: leafSteps.map(
            (step) =>
              toCreateData(
                step,
                parentId,
              ) as Prisma.PlanWorkoutStepCreateManyInput,
          ),
        },
        tx,
      );
    }

    for (const step of parentSteps) {
      const created = await this.links.createStep(
        {
          data: toCreateData(step, parentId),
        },
        tx,
      );

      await this.createWorkoutPlanSteps(
        tx,
        workoutId,
        step.children!,
        created.id,
      );
    }
  }

  private buildWorkoutWriteData(
    workout: PersistedWorkoutInput,
    definition: ResolvedWorkoutDefinition,
    planStartDate?: Date | null,
  ) {
    // 若计划已激活，训练课日期由 startDate + dayOffset 推导，不信任前端传入的日期。
    const dayOffset = this.toDayOffset(workout.weekIndex, workout.dayIndex);
    const sportType = normalizeSportFamily(
      workout.sportType,
      workout.sportDefinitionCode,
      definition.kind,
    );
    return {
      dayOffset,
      sessionIndex: workout.sessionIndex ?? 1,
      scheduledDate: planStartDate
        ? this.addDays(planStartDate, dayOffset)
        : null,
      sportType,
      sportDefinitionCode: normalizeSportDefinitionCode(
        sportType,
        workout.sportDefinitionCode,
      ),
      name: workout.name ?? null,
      text: definition.text,
      notes: workout.notes ?? null,
      ...normalizeSwimPoolFields(
        sportType,
        workout.poolLength,
        workout.poolLengthUnit,
      ),
      structureKind: definition.kind,
      dslVersion: definition.version,
    };
  }

  private async createWorkoutsForPlan(
    tx: Tx,
    userId: string,
    planId: string,
    workouts: PersistedWorkoutInput[],
    planStartDate?: Date | null,
  ) {
    const batch = workouts.map((workout) => {
      const definition = this.resolveWorkoutDefinitionInput(workout);
      const data = {
        userId,
        planId,
        ...this.buildWorkoutWriteData(workout, definition, planStartDate),
        ...workoutMetrics(definition, workout.plannedSessionRpe),
      };
      return { data, definition };
    });
    await this.insertNewWorkouts(tx, userId, batch);
  }

  private async insertNewWorkouts(
    tx: Tx,
    userId: string,
    batch: Array<{
      data: Prisma.PlanWorkoutCreateManyInput & {
        dayOffset: number;
        sessionIndex: number;
        sportType: SportType;
      };
      definition: ResolvedWorkoutDefinition;
    }>,
  ): Promise<string[]> {
    if (!batch.length) return [];
    const createdIds: string[] = [];
    const rows = await this.workouts.createScheduledBatch(
      batch.map(({ data }) => data),
      tx,
    );
    // RETURNING order is unspecified. Match by the plan's unique calendar slot.
    const ids = new Map(
      rows.map((row) => [`${row.dayOffset}:${row.sessionIndex}`, row.id]),
    );
    const zones = new Map<SportType, WorkoutZoneSnapshot>();
    for (const { data, definition } of batch) {
      const id = ids.get(`${data.dayOffset}:${data.sessionIndex}`);
      if (!id) throw new Error('Missing inserted workout');
      createdIds.push(id);
      if (definition.structure.kind === 'ENDURANCE') {
        await this.replaceWorkoutSteps(
          tx,
          id,
          definition.text,
          definition.structure.blocks,
          {
            userId,
            sportType: data.sportType,
            zones,
          },
        );
      } else if (definition.structure.kind === 'STRENGTH') {
        await this.workoutPersistence.replaceStrength(
          tx,
          id,
          definition.structure,
        );
      }
    }
    return createdIds;
  }

  async listPlans(userId: string) {
    const plans = await this.plans.findMany({
      where: { userId },
      orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
    });

    const today = new Date(new Date().toISOString().slice(0, 10));
    const windows = new Map(
      plans.map((plan) => [plan.id, this.rollingReadWindow(plan, today)]),
    );
    const workouts: PlanListWorkoutRow[] =
      plans.length === 0
        ? []
        : await this.workouts.findMany({
            where: {
              userId,
              OR: plans.map(({ id }) => {
                const window = windows.get(id);
                return {
                  planId: id,
                  ...(window
                    ? {
                        scheduledDate: {
                          gte: window.from,
                          lte: window.through,
                        },
                      }
                    : {}),
                };
              }),
            },
            select: PLAN_LIST_WORKOUT_SELECT,
          });

    const workoutsByPlanId = new Map<string, WorkoutRollupInput[]>();
    for (const w of workouts) {
      const inputs = workoutsByPlanId.get(w.planId) ?? [];
      inputs.push(this.mapPlanWorkoutToRollupInput(w));
      workoutsByPlanId.set(w.planId, inputs);
    }

    const activityIds = new Set<number>();
    for (const w of workouts) {
      if (w.status !== 'DONE') continue;
      for (const link of w.links) {
        if (
          link.role === PlanWorkoutActivityLinkRole.PRIMARY &&
          link.unlinkedAt == null &&
          typeof link.activityId === 'number'
        ) {
          activityIds.add(link.activityId);
        }
      }
    }

    const actualMap =
      activityIds.size > 0
        ? await this.loadReadout.batchGetActualLoad([...activityIds])
        : new Map<number, { actualLoad: number | null }>();

    const rollups: PlanListRollup[] = [];
    const planRows = plans.map((plan) => {
      const workoutInputs = workoutsByPlanId.get(plan.id) ?? [];
      const rollup = this.planSummary.rollupForWorkouts(
        workoutInputs,
        actualMap,
      );
      rollups.push(rollup);
      const current = clampCurrentIndexes(plan);
      const window = windows.get(plan.id);
      const from = normalizePlanDate(window?.from ?? this.addDays(today, -28));
      const through = normalizePlanDate(
        window?.through ?? this.addDays(today, 84),
      );

      return {
        id: plan.id,
        userId: plan.userId,
        title: plan.title,
        description: planDescription(plan),
        goal: plan.goal ?? null,
        sourceType: plan.sourceType,
        generationMetadata: plan.generationMetadata ?? null,
        status: plan.status,
        capabilities: planCapabilities(plan.status),
        planningMode: plan.planningMode,
        generatedThrough: normalizePlanDate(plan.generatedThrough),
        generationCoverage: generationCoverage(from, through, []),
        ...(window ? { workoutWindow: { from, through, bounded: true } } : {}),
        periodWeeks: plan.periodWeeks,
        startDate: normalizePlanDate(plan.startDate),
        endDate: normalizePlanDate(plan.endDate),
        currentWeekIndex: current.currentWeekIndex,
        currentDayIndex: current.currentDayIndex,
        createdAt: plan.createdAt,
        updatedAt: plan.updatedAt,
        workoutCount: rollup.workoutCount,
        completedWorkoutCount: rollup.doneCount,
        estimatedLoadTotal: rollup.estimatedLoadTotal,
        actualLoadTotal: rollup.actualLoadTotal,
        sessionCompletionRate: rollup.sessionCompletionRate,
        complianceRate: rollup.complianceRate,
      };
    });

    return {
      plans: planRows,
      aggregates: this.computeListAggregates(rollups),
    };
  }

  private async resolveAthleteLocalAnchor(userId: string, db?: PlanDb) {
    const now = new Date();
    const timezone =
      typeof this.userService?.getPreferredTimezone === 'function'
        ? await this.userService.getPreferredTimezone(userId, db)
        : null;
    const todayYmd =
      activityCalendarYmdInZone(now, timezone) ??
      now.toISOString().slice(0, 10);
    return {
      now,
      timezone,
      todayYmd,
      todayDate: new Date(`${todayYmd}T00:00:00.000Z`),
    };
  }

  async getPrimaryPlanSchedulableStartDate(
    userId: string,
    tx?: Tx,
  ): Promise<string> {
    const { todayYmd } = await this.resolveAthleteLocalAnchor(userId, tx);
    const existing = await this.plans.findFirst(
      {
        where: { userId },
        select: { startDate: true },
      },
      tx,
    );
    const anchorYmd = existing?.startDate?.toISOString().slice(0, 10) ?? null;
    return anchorYmd && anchorYmd > todayYmd ? anchorYmd : todayYmd;
  }

  private async ensurePrimaryPlanRow(userId: string, tx?: Tx) {
    const identity = {
      where: { userId },
      select: {
        id: true,
        startDate: true,
        status: true,
        activatedAt: true,
        activationTimezone: true,
      },
    } as const;
    if (!tx) {
      const existing = await this.plans.findFirst(identity);
      if (existing && existing.startDate && existing.status === 'ACTIVE') {
        return existing;
      }
    }

    const run = async (db: Tx) => {
      const existing = await this.plans.findFirst(identity, db);
      if (existing && existing.startDate && existing.status === 'ACTIVE') {
        return existing;
      }

      // Always serialize primary plan repair/creation under the user advisory lock.
      await acquireHashtextAdvisoryXactLock(db, userId);
      const locked = await this.plans.findFirst(identity, db);
      const { now, timezone, todayYmd, todayDate } =
        await this.resolveAthleteLocalAnchor(userId, db);
      if (locked) {
        if (!locked.startDate || locked.status !== 'ACTIVE') {
          const anchor = locked.startDate ?? todayDate;
          const updated = await this.plans.update(
            {
              where: { id: locked.id },
              data: {
                status: 'ACTIVE',
                planningMode: 'ROLLING',
                periodWeeks: null,
                endDate: null,
                startDate: anchor,
                activatedAt: locked.activatedAt ?? now,
                activationTimezone: locked.activationTimezone ?? timezone,
              },
            },
            db,
          );
          await this.coachContext.ensureContext({
            tx: db,
            userId,
            planId: updated.id,
            status: 'ACTIVE',
            startDate: anchor,
            endDate: null,
          });
          return updated;
        }
        return locked;
      }

      let created: NonNullable<typeof locked> | null = null;
      if (typeof (db as { $executeRaw?: unknown }).$executeRaw === 'function') {
        await insertPrimaryPlanIfAbsent(db, userId, now, {
          startDateYmd: todayYmd,
          activationTimezone: timezone,
        });
        created = await this.plans.findFirst(identity, db);
        if (!created) {
          // Under Serializable isolation a concurrent insert may have committed after snapshot start.
          const err = new Error(
            'Primary plan concurrent creation conflict',
          ) as Error & {
            code?: string;
          };
          err.code = 'P2034';
          throw err;
        }
      } else {
        created = await this.plans.create(
          {
            data: {
              userId,
              title: 'Training Plan',
              sourceType: 'AI',
              status: 'ACTIVE',
              planningMode: 'ROLLING',
              periodWeeks: null,
              startDate: todayDate,
              endDate: null,
              activatedAt: now,
              activationTimezone: timezone,
            },
          },
          db,
        );
      }
      await this.coachContext.ensureContext({
        tx: db,
        userId,
        planId: created.id,
        status: 'ACTIVE',
        startDate: created.startDate ?? todayDate,
        endDate: null,
      });
      return created;
    };

    if (tx) return run(tx);
    return withSerializableRetry(() =>
      this.prisma.$transaction(run, { timeout: 60_000 }),
    );
  }

  async getOrCreatePrimaryPlan(
    userId: string,
    options?: {
      tx?: Tx;
      scope?: 'home' | 'full';
      from?: string;
      through?: string;
    },
  ) {
    const row = await this.ensurePrimaryPlanRow(userId, options?.tx);
    return this.getPlanDetail(userId, row.id, options);
  }

  async getPrimaryPlanId(userId: string): Promise<string> {
    return (await this.ensurePrimaryPlanRow(userId)).id;
  }

  async getActivePlan(
    userId: string,
    options?: {
      scope?: 'home' | 'full';
      from?: string;
      through?: string;
    },
  ) {
    return this.getOrCreatePrimaryPlan(userId, options);
  }

  async appendWorkoutsToPrimaryPlan(
    userId: string,
    input: {
      startDate?: string | Date | null;
      workouts: Array<
        PersistedWorkoutInput & { scheduledDate?: string | Date | null }
      >;
      source: 'template' | 'vdot_import' | 'ai' | 'manual';
      title?: string | null;
      goal?: string | null;
      meta?: CoachEventMeta;
    },
    options?: { tx?: Tx },
  ) {
    const run = async (tx: Tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      await lockFitnessUser(tx, userId);
      const primary = await this.ensurePrimaryPlanRow(userId, tx);
      const anchorDate =
        primary.startDate ??
        new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
      const anchorYmd = anchorDate.toISOString().slice(0, 10);
      const hasTimezoneLookup =
        typeof this.userService?.getPreferredTimezone === 'function';
      const athleteTodayYmd = hasTimezoneLookup
        ? (await this.resolveAthleteLocalAnchor(userId, tx)).todayYmd
        : null;
      const earliestAllowedYmd =
        athleteTodayYmd && athleteTodayYmd > anchorYmd
          ? athleteTodayYmd
          : anchorYmd;
      const importBaseDate =
        (typeof input.startDate === 'string'
          ? this.parseDate(input.startDate)
          : input.startDate) ?? new Date(`${earliestAllowedYmd}T00:00:00.000Z`);

      const overlappedSet = new Set<string>();
      const occupied = new Set<number>();
      const nextSession = new Map<number, number>();

      const prepared = input.workouts.map((workout) => {
        const explicitDate =
          typeof workout.scheduledDate === 'string'
            ? this.parseDate(workout.scheduledDate)
            : workout.scheduledDate;
        const targetDate =
          explicitDate ??
          this.addDays(
            importBaseDate,
            this.toDayOffset(workout.weekIndex, workout.dayIndex),
          );
        const dayOffset = Math.round(
          (targetDate.getTime() - anchorDate.getTime()) / 86_400_000,
        );
        return { workout, targetDate, dayOffset };
      });

      const earliestWorkoutDateYmd = prepared.reduce<string | null>(
        (min, item) => {
          const ymd = item.targetDate.toISOString().slice(0, 10);
          return !min || ymd < min ? ymd : min;
        },
        null,
      );
      const hasInvalidDate = prepared.some(({ targetDate, dayOffset }) => {
        const ymd = targetDate.toISOString().slice(0, 10);
        return dayOffset < 0 || ymd < earliestAllowedYmd;
      });
      if (hasInvalidDate) {
        throw new BadRequestException({
          code: 'PLAN_START_DATE_TOO_EARLY',
          message: `Workouts cannot be scheduled before ${earliestAllowedYmd}`,
          earliestAvailableDate: earliestAllowedYmd,
          firstWorkoutDate: earliestWorkoutDateYmd,
        });
      }

      let createdIds: string[] = [];
      if (prepared.length) {
        const offsets = [
          ...new Set(prepared.map(({ dayOffset }) => dayOffset)),
        ];
        const existing = await this.workouts.findMany(
          {
            where: { planId: primary.id, dayOffset: { in: offsets } },
            select: { dayOffset: true, sessionIndex: true, status: true },
          },
          tx,
        );
        for (const { dayOffset, status, sessionIndex } of existing) {
          if (status === 'PLANNED') occupied.add(dayOffset);
          nextSession.set(
            dayOffset,
            Math.max(nextSession.get(dayOffset) ?? 1, sessionIndex + 1),
          );
        }

        const batch = prepared.map(({ workout, targetDate, dayOffset }) => {
          if (occupied.has(dayOffset))
            overlappedSet.add(targetDate.toISOString().slice(0, 10));
          const sessionIndex = nextSession.get(dayOffset) ?? 1;
          nextSession.set(dayOffset, sessionIndex + 1);
          const definition = this.resolveWorkoutDefinitionInput(workout);
          const data = {
            ...this.buildWorkoutWriteData(workout, definition),
            ...workoutMetrics(definition, workout.plannedSessionRpe),
            userId,
            planId: primary.id,
            dayOffset,
            sessionIndex,
            scheduledDate: targetDate,
            status: 'PLANNED' as const,
          };
          return { data, definition };
        });
        createdIds = await this.insertNewWorkouts(tx, userId, batch);
        await this.refreshChangedWorkoutEstimates(primary.id, createdIds, tx);
        await this.coachContext.appendEvent({
          tx,
          userId,
          planId: primary.id,
          type: 'ADAPTATION_APPLIED',
          source: input.meta?.source ?? 'manual',
          decisionId: input.meta?.decisionId ?? null,
          branchId: input.meta?.branchId ?? null,
          commitId: input.meta?.commitId ?? null,
          payload: {
            action: input.meta?.action ?? `plan_append_${input.source}`,
            source: input.source,
            title: input.title ?? null,
            goal: input.goal ?? null,
            addedCount: createdIds.length,
            overlappedDates: [...overlappedSet].sort(),
          },
        });
      }

      const detail = await this.getPlanDetail(userId, primary.id, tx);
      return {
        plan: detail.plan,
        addedCount: createdIds.length,
        workoutIds: createdIds,
        overlappedDates: [...overlappedSet].sort(),
      };
    };

    const result = options?.tx
      ? await run(options.tx)
      : await this.prisma.$transaction(run, { timeout: 60_000 });
    if (!options?.tx && result.workoutIds.length > 0) {
      await this.emitWorkoutsChanged(
        userId,
        `plan_append_${input.source}`,
        result.workoutIds,
        result.plan.id,
      );
    }
    return result;
  }

  private async refreshChangedWorkoutEstimates(
    planId: string,
    touchedIds: string[],
    tx: Tx,
  ) {
    const workoutIds = [...new Set(touchedIds)];
    try {
      if (workoutIds.length === 1) {
        await this.planLoadEstimator.applyForWorkout(workoutIds[0], { tx });
      } else if (workoutIds.length > 1) {
        await this.planLoadEstimator.applyForPlan(planId, { tx, workoutIds });
      }
    } catch (error) {
      if (isPrismaSerializableConflict(error)) throw error;
      this.logger.warn(
        `[refreshChangedWorkoutEstimates] estimate load failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async notifyWorkoutsChanged(
    userId: string,
    reason: string,
    workoutIds: string[],
    planId?: string,
  ) {
    if (workoutIds.length === 0) return;
    await this.emitWorkoutsChanged(userId, reason, workoutIds, planId);
  }

  private rollingReadWindow(
    plan: {
      planningMode?: string;
      status: string;
      startDate?: Date | null;
    },
    today = new Date(new Date().toISOString().slice(0, 10)),
  ) {
    if (plan.planningMode !== 'ROLLING' || plan.status === 'DRAFT')
      return undefined;
    const anchor =
      plan.startDate && plan.startDate > today ? plan.startDate : today;
    return {
      from: this.addDays(anchor, -28),
      through: this.addDays(anchor, 84),
    };
  }

  private resolveExplicitReadWindow(
    options?: {
      scope?: 'home' | 'full';
      from?: string;
      through?: string;
    },
    today = new Date(new Date().toISOString().slice(0, 10)),
  ): { from: Date; through: Date } | undefined {
    const explicitFrom =
      options?.from && /^\d{4}-\d{2}-\d{2}$/.test(options.from.trim())
        ? new Date(`${options.from.trim()}T00:00:00.000Z`)
        : null;
    const explicitThrough =
      options?.through && /^\d{4}-\d{2}-\d{2}$/.test(options.through.trim())
        ? new Date(`${options.through.trim()}T00:00:00.000Z`)
        : null;
    if (explicitFrom && explicitThrough && explicitFrom <= explicitThrough) {
      return { from: explicitFrom, through: explicitThrough };
    }
    if (options?.scope === 'home') {
      // Home only needs plan identity, current week, and today's sessions; never pull distant future months.
      return {
        from: this.addDays(today, -14),
        through: this.addDays(today, 14),
      };
    }
    return undefined;
  }

  async getPlanDetail(
    userId: string,
    planId: string,
    dbOrOptions?:
      | PlanDb
      | {
          tx?: PlanDb;
          scope?: 'home' | 'full';
          from?: string;
          through?: string;
        },
  ) {
    const isOptionsObject =
      dbOrOptions != null &&
      typeof dbOrOptions === 'object' &&
      !('plan' in dbOrOptions) &&
      !('$transaction' in dbOrOptions) &&
      ('tx' in dbOrOptions ||
        'scope' in dbOrOptions ||
        'from' in dbOrOptions ||
        'through' in dbOrOptions ||
        Object.keys(dbOrOptions).length === 0);
    const readOptions = isOptionsObject
      ? (dbOrOptions as {
          tx?: PlanDb;
          scope?: 'home' | 'full';
          from?: string;
          through?: string;
        })
      : undefined;
    const db: PlanDb | undefined = isOptionsObject
      ? readOptions?.tx
      : (dbOrOptions as PlanDb | undefined);

    const scalar = await this.plans.findUnique(
      {
        where: { id: planId },
        select: {
          userId: true,
          planningMode: true,
          status: true,
          startDate: true,
        },
      },
      db,
    );
    if (!scalar || scalar.userId !== userId)
      throw new UnprocessableEntityException('Plan not found');

    const explicitWindow = this.resolveExplicitReadWindow(readOptions);
    let window = explicitWindow ?? this.rollingReadWindow(scalar);
    if (window && !explicitWindow) {
      const latestWorkout = await this.workouts.findFirst(
        {
          where: { planId, userId, scheduledDate: { not: null } },
          orderBy: { scheduledDate: 'desc' },
          select: { scheduledDate: true },
        },
        db,
      );
      if (
        latestWorkout?.scheduledDate &&
        latestWorkout.scheduledDate > window.through
      ) {
        window = { ...window, through: latestWorkout.scheduledDate };
      }
    }

    const [plan, earlierRow, laterRow] = await Promise.all([
      this.plans.findUnique(
        {
          where: { id: planId },
          include: this.buildPlanInclude(window),
        },
        db,
      ),
      window
        ? this.workouts.findFirst(
            {
              where: {
                planId,
                userId,
                scheduledDate: { lt: window.from },
              },
              select: { id: true },
            },
            db,
          )
        : Promise.resolve(null),
      window
        ? this.workouts.findFirst(
            {
              where: {
                planId,
                userId,
                scheduledDate: { gt: window.through },
              },
              select: { id: true },
            },
            db,
          )
        : Promise.resolve(null),
    ]);
    if (!plan || plan.userId !== userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: 'Plan not found',
      });
    }

    await this.attachActualLoadToWorkouts(plan, db);
    const resolved = await this.resolvePlanTargetsForRead(userId, plan, db);

    return {
      plan: {
        ...this.normalizePlanRow({ ...resolved, coverageWindow: window }),
        ...(window
          ? {
              workoutWindow: {
                from: normalizePlanDate(window.from),
                through: normalizePlanDate(window.through),
                bounded: true,
                hasEarlierWorkouts: Boolean(earlierRow),
                hasLaterWorkouts: Boolean(laterRow),
              },
            }
          : {}),
      },
    };
  }

  async getWorkoutDetail(
    userId: string,
    planId: string,
    workoutId: string,
    db?: Tx,
  ) {
    const workout = await this.workouts.findUnique(
      {
        where: { id: workoutId },
        include: {
          plan: {
            include: {
              supersededBy: {
                select: {
                  status: true,
                  startDate: true,
                  activationBlockedAt: true,
                },
              },
            },
          },
          steps: {
            where: { parentId: null },
            orderBy: { orderIndex: 'asc' },
            include: {
              children: {
                orderBy: { orderIndex: 'asc' },
              },
            },
          },
          strengthExercises: this.buildStrengthExercisesInclude(),
          links: this.buildWorkoutLinksInclude(),
        },
      },
      db,
    );

    if (
      !workout ||
      workout.planId !== planId ||
      workout.plan?.userId !== userId
    ) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: 'Workout not found',
      });
    }

    await this.attachActualLoadToWorkout(workout, db);
    const resolved = await this.resolveWorkoutTargetsForRead(
      userId,
      workout,
      db,
    );

    const mutability = await this.workoutMutabilityInput(userId, workout, db);
    return {
      workout: {
        ...this.normalizePlanWorkoutRow(resolved),
        ...this.workoutCapabilityProjection(mutability),
      },
    };
  }

  private parseStoredScheduleConstraints(metadata: unknown) {
    try {
      return parseScheduleConstraints(
        (metadata as Record<string, unknown> | null)?.scheduleConstraints,
      );
    } catch {
      throw new UnprocessableEntityException(
        'Invalid plan schedule constraints',
      );
    }
  }

  /** Validate final dates only for changed sessions; existing historical violations remain untouched. */
  private async assertStoredScheduleConstraints(
    tx: Tx,
    planId: string,
    changedIds: string[],
    startDate?: string,
    knownPlan?: {
      userId: string;
      generationMetadata: unknown;
      startDate: Date | null;
      periodWeeks: number | null;
      planningMode?: 'FIXED' | 'ROLLING';
      validationRows?: ScheduleValidationRow[];
    },
    validationRange?: { from: string; until: string },
  ) {
    const plan =
      knownPlan ?? (await this.plans.findUnique({ where: { id: planId } }, tx));
    if (!plan) return;
    const constraints = this.parseStoredScheduleConstraints(
      plan.generationMetadata,
    );
    const contract = parsePlanQualityContract(
      (plan.generationMetadata as Record<string, unknown> | null)
        ?.qualityContract,
    );
    const start =
      startDate ?? normalizePlanDate(plan.startDate) ?? contract?.startDate;
    if (start) {
      const rows =
        knownPlan?.validationRows ??
        (await this.workouts.findMany(
          { where: { planId }, select: SCHEDULE_VALIDATION_SELECT },
          tx,
        ));
      const input = {
        userId: plan.userId,
        planId,
        startDate: start,
        planningMode: plan.planningMode,
        periodWeeks: plan.periodWeeks,
        workouts: rows.map((row) => ({
          ...row,
          scheduledDate: normalizePlanDate(row.scheduledDate),
          durationSeconds: row.plannedDurationSeconds,
        })),
        changedWorkoutIds: changedIds,
        constraints,
        qualityContract: contract,
        scheduleRuleMetadata: plan.generationMetadata,
        projectDates: Boolean(startDate || !plan.startDate),
        validationRange,
      };
      await this.calendarValidation.assertCandidate(input, tx);
    } else
      await this.calendarValidation.assertStored(plan.userId, changedIds, tx);
  }

  async createPlan(
    userId: string,
    dto: CreatePlanDto,
    options?: {
      tx?: Tx;
      lineage?: {
        derivedFromShareId: string;
        derivedFromLineageId: string;
        rootLineageId: string;
      };
    },
  ) {
    try {
      if (!dto.title?.trim()) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Plan title cannot be empty',
        });
      }
      if (dto.planningMode !== 'ROLLING' || dto.workouts.length)
        this.validatePlanWorkouts(dto.workouts, dto.planningMode);
      if (
        dto.planningMode === 'ROLLING'
          ? dto.periodWeeks != null
          : !Number.isInteger(dto.periodWeeks) ||
            dto.periodWeeks < 1 ||
            dto.periodWeeks > 520
      )
        throw new UnprocessableEntityException('Invalid plan mode and period');
      let qualityContract;
      try {
        qualityContract = parsePlanQualityContract(
          dto.generationMetadata?.qualityContract,
        );
      } catch {
        throw new UnprocessableEntityException('Invalid plan quality contract');
      }
      const scheduleConstraints = this.parseStoredScheduleConstraints(
        dto.generationMetadata,
      );
      const planAssessment =
        dto.planningMode === 'ROLLING'
          ? undefined
          : parsePlanAssessment(
              dto.generationMetadata?.planAssessment,
              dto.periodWeeks ?? 0,
            );
      if (dto.generationMetadata?.planAssessment != null && !planAssessment)
        throw new UnprocessableEntityException('Invalid plan assessment');
      const draftWeeks =
        dto.planningMode === 'ROLLING'
          ? Math.max(1, ...dto.workouts.map(({ weekIndex }) => weekIndex))
          : dto.periodWeeks;
      if (scheduleConstraints && qualityContract?.startDate) {
        const projection = projectPlanCalendar({
          periodWeeks: draftWeeks,
          workouts: dto.workouts,
          startDate: qualityContract.startDate,
          calendarTimeZone: scheduleConstraints.calendarTimeZone,
          constraints: scheduleConstraints,
        });
        if (projection.conflicts.length)
          throw planScheduleInvalid(projection.conflicts);
      }
      const qualityReport =
        dto.planningMode === 'ROLLING' && !dto.workouts.length
          ? { valid: true, weeks: [], issues: [] }
          : await this.planLoadEstimator.assessPlanQualityForViewer(
              userId,
              draftWeeks,
              dto.workouts.map((workout) => {
                const definition = this.resolveWorkoutDefinitionInput(workout);
                return {
                  ...workout,
                  structureKind: definition.kind,
                  text: definition.text,
                  durationSeconds: definition.summary.durationSeconds,
                  plannedSessionRpe:
                    workout.plannedSessionRpe ??
                    (definition.structure?.kind === 'STRENGTH'
                      ? definition.structure.plannedSessionRpe
                      : undefined),
                };
              }),
              qualityContract,
              options?.tx,
              planAssessment,
            );
      if (!qualityReport.valid) {
        throw new UnprocessableEntityException({
          code: 'PLAN_QUALITY_INVALID',
          issues: qualityReport.issues,
        });
      }

      const run = async (tx: Tx) => {
        await acquireHashtextAdvisoryXactLock(tx, userId);
        const plan = await this.plans.create(
          {
            data: {
              userId,
              title: dto.title.trim(),
              description: dto.description?.trim() || null,
              goal: dto.goal?.trim() || null,
              sourceType: dto.sourceType ?? 'MANUAL',
              generationMetadata: {
                ...dto.generationMetadata,
                qualityReport,
              } as Prisma.InputJsonValue,
              status: 'DRAFT',
              planningMode: dto.planningMode ?? 'FIXED',
              periodWeeks:
                dto.planningMode === 'ROLLING' ? null : dto.periodWeeks,
            },
          },
          tx,
        );

        await this.createWorkoutsForPlan(tx, userId, plan.id, dto.workouts);

        const full = await this.plans.findUnique(
          {
            where: { id: plan.id },
            include: this.buildPlanInclude(),
          },
          tx,
        );

        await this.attachActualLoadToWorkouts(full, tx);

        return {
          plan: this.normalizePlanRow(full),
        };
      };

      if (options?.tx) {
        return run(options.tx);
      }
      return await this.prisma.$transaction((tx) => run(tx));
    } catch (error) {
      this.logger.error(
        `[createPlan] 创建计划失败：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      throw error;
    }
  }

  async updatePlan(
    userId: string,
    planId: string,
    dto: UpdatePlanDto,
    meta?: CoachEventMeta,
    options?: {
      tx?: Tx;
      validatedStartDate?: string;
      requireDeleteExpectedRevision?: boolean;
      actorOrigin?: WorkoutOrigin;
    },
  ) {
    const run = async (tx: Tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      await lockFitnessUser(tx, userId);
      const existing = await this.assertPlanOwnership(userId, planId, tx);
      this.assertMutablePlanStatus(existing.status);

      if (
        existing.planningMode === 'ROLLING' &&
        dto.goal !== undefined &&
        !dto.goal?.trim()
      )
        throw new UnprocessableEntityException(
          'A continuous plan requires a confirmed nonempty goal',
        );
      const nextTitle =
        dto.title !== undefined ? dto.title.trim() : existing.title;
      if (!nextTitle) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Plan title cannot be empty',
        });
      }

      if (dto.workouts) {
        this.validatePlanWorkouts(dto.workouts, existing.planningMode);
      }
      const removed = new Set<string>(dto.deletedWorkoutIds ?? []);
      const deletedExpectedRevisions = new Map<string, number>();
      if (dto.deletedWorkoutExpectedRevisions) {
        for (const [id, rev] of Object.entries(
          dto.deletedWorkoutExpectedRevisions,
        )) {
          if (typeof rev === 'number' && Number.isInteger(rev) && rev >= 0) {
            deletedExpectedRevisions.set(id, rev);
          }
        }
      }
      for (const item of dto.deletedWorkouts ?? []) {
        if (!item?.id) continue;
        removed.add(item.id);
        if (
          typeof item.expectedRevision === 'number' &&
          Number.isInteger(item.expectedRevision) &&
          item.expectedRevision >= 0
        ) {
          deletedExpectedRevisions.set(item.id, item.expectedRevision);
        }
      }
      if (options?.requireDeleteExpectedRevision && removed.size > 0) {
        const missingRevisionIds = [...removed].filter(
          (id) => !deletedExpectedRevisions.has(id),
        );
        if (missingRevisionIds.length > 0) {
          throw new ConflictException({
            code: 'WORKOUT_REVISION_REQUIRED',
            message:
              'expectedRevision is required for every workout being deleted; refresh and try again',
            missingRevisionIds,
          });
        }
      }
      const edits = new Map<string, number>();
      for (const workout of dto.workouts ?? []) {
        if (!workout.id) continue;
        if (removed.has(workout.id) || edits.has(workout.id))
          throw new UnprocessableEntityException(
            'A workout can be edited only once per request',
          );
        edits.set(
          workout.id,
          this.toDayOffset(workout.weekIndex, workout.dayIndex),
        );
      }

      let nextMetadata: Record<string, unknown> | undefined;
      if (dto.scheduleConstraints !== undefined) {
        const prior = this.parseStoredScheduleConstraints(
          existing.generationMetadata,
        );
        const next = this.parseStoredScheduleConstraints({
          scheduleConstraints: dto.scheduleConstraints,
        });
        if (!next || next.revision !== (prior?.revision ?? 0) + 1)
          throw new UnprocessableEntityException(
            'Schedule constraint revision must advance by one',
          );
        if (!dto.qualityContractTransition)
          throw new UnprocessableEntityException(
            'An explicit quality contract transition is required',
          );
        const metadata =
          (existing.generationMetadata as Record<string, unknown> | null) ?? {};
        try {
          nextMetadata = transitionScheduleMetadata(
            metadata,
            next,
            dto.qualityContractTransition,
          );
        } catch {
          throw new UnprocessableEntityException(
            'Invalid quality contract transition',
          );
        }
      } else if (dto.qualityContractTransition !== undefined) {
        throw new UnprocessableEntityException(
          'A contract transition requires confirmed schedule constraints',
        );
      }
      if (existing.planningMode === 'ROLLING' && dto.periodWeeks != null)
        throw new UnprocessableEntityException(
          'Continuous plans have no fixed period',
        );
      const nextPeriodWeeks = dto.periodWeeks ?? existing.periodWeeks;
      const nextStartDate = existing.startDate ?? null;
      if (
        existing.planningMode !== 'ROLLING' &&
        dto.periodWeeks != null &&
        nextPeriodWeeks != null &&
        dto.periodWeeks !== existing.periodWeeks
      ) {
        const deletedSet = new Set(removed);
        const updatedWeekById = new Map(
          (dto.workouts ?? []).flatMap((w) =>
            w.id ? [[w.id, w.weekIndex] as const] : [],
          ),
        );
        const existingWorkouts = await this.workouts.findMany(
          {
            where: { planId },
            select: { id: true, dayOffset: true },
          },
          tx,
        );
        const outOfBoundsExisting = existingWorkouts.some((w) => {
          if (deletedSet.has(w.id)) return false;
          const existingWeek = Math.floor(w.dayOffset / 7) + 1;
          const nextWeek = updatedWeekById.get(w.id) ?? existingWeek;
          return nextWeek > nextPeriodWeeks;
        });
        const outOfBoundsIncoming = (dto.workouts ?? []).some(
          (w) => w.weekIndex > nextPeriodWeeks,
        );
        if (outOfBoundsExisting || outOfBoundsIncoming) {
          throw new UnprocessableEntityException(
            'Cannot reduce periodWeeks below scheduled workout weeks',
          );
        }
      }
      const nextEndDate =
        existing.planningMode !== 'ROLLING' &&
        dto.periodWeeks != null &&
        nextPeriodWeeks != null &&
        nextStartDate
          ? this.addDays(nextStartDate, nextPeriodWeeks * 7 - 1)
          : undefined;

      const saved = await this.plans.update(
        {
          where: { id: planId },
          data: {
            title: nextTitle,
            description:
              dto.description !== undefined
                ? dto.description?.trim() || null
                : undefined,
            goal: dto.goal !== undefined ? dto.goal?.trim() || null : undefined,
            periodWeeks: nextPeriodWeeks,
            ...(nextEndDate !== undefined ? { endDate: nextEndDate } : {}),
            ...(nextMetadata
              ? { generationMetadata: nextMetadata as Prisma.InputJsonValue }
              : {}),
          },
        },
        tx,
      );

      const changedPlan = { ...existing, ...saved };
      const lockWorkoutIds = [...removed, ...edits.keys()].sort();
      for (const wid of lockWorkoutIds) {
        await this.workouts.lockForUpdate?.(wid, tx);
      }
      // Read the locked rows once before moving any of them out of their slots.
      const locked = lockWorkoutIds.length
        ? await this.workouts.findMany(
            {
              where: { userId, planId, id: { in: lockWorkoutIds } },
              select: {
                ...MUTABILITY_SELECT,
                plannedSessionRpe: true,
                revision: true,
              },
            },
            tx,
          )
        : [];
      const lockedById = new Map(locked.map((row) => [row.id, row]));
      const preferredTimezone =
        lockWorkoutIds.length || dto.scheduleConstraints
          ? await this.userService.getPreferredTimezone(userId, tx)
          : undefined;
      const calendar = {
        now: new Date(),
        todayByPlan: new Map<string | null, string>(),
      };
      const deleteRevisionConflicts: Array<{
        workoutId: string;
        expectedRevision: number;
        actualRevision: number;
      }> = [];
      for (const id of lockWorkoutIds) {
        const row = lockedById.get(id);
        if (!row)
          throw new BusinessException({
            code: BUSINESS_ERROR_CODE.COMMON,
            message: 'Workout not found',
          });
        if (removed.has(id) && deletedExpectedRevisions.has(id)) {
          const expectedRevision = deletedExpectedRevisions.get(id)!;
          if (row.revision !== expectedRevision) {
            deleteRevisionConflicts.push({
              workoutId: id,
              expectedRevision,
              actualRevision: row.revision,
            });
            continue;
          }
        }
        const source = {
          ...this.resolveWorkoutMutability(
            { ...row, plan: changedPlan },
            preferredTimezone,
            calendar,
          ),
          workoutOrigin: row.origin,
          actorOrigin: options?.actorOrigin,
        };
        this.workoutMutability.assertMutable(
          source,
          removed.has(id) ? 'DELETE' : 'PRESCRIPTION',
        );
        const dayOffset = edits.get(id);
        if (dayOffset !== undefined && dayOffset !== row.dayOffset)
          this.assertDestinationMutable(source, nextStartDate, dayOffset);
      }
      if (deleteRevisionConflicts.length > 0) {
        throw new ConflictException({
          code: 'WORKOUT_VERSION_CONFLICT',
          message:
            'One or more workouts changed before deletion; refresh the plan and try again',
          conflicts: deleteRevisionConflicts,
        });
      }
      if (removed.size) {
        await this.markExternalMappings(tx, [...removed], 'LOCAL_DELETED');
        await this.workouts.deleteMany(
          { where: { userId, planId, id: { in: [...removed] } } },
          tx,
        );
      }

      const touchedWorkoutIds: string[] = [];
      if (dto.workouts) {
        // Free all changed slots in the same transaction so swaps cannot hit the unique position index.
        for (const [index, id] of [...edits.keys()].entries()) {
          await this.workouts.update(
            {
              where: { id },
              data: { dayOffset: -1000000 - index, sessionIndex: 1 },
            },
            tx,
          );
        }
        for (const workout of dto.workouts) {
          const definition = this.resolveWorkoutDefinitionInput(workout);
          const data = this.buildWorkoutWriteData(
            workout,
            definition,
            nextStartDate,
          );
          if (workout.id) {
            const current = lockedById.get(workout.id)!;
            await this.workouts.update(
              {
                where: { id: workout.id },
                data: {
                  ...data,
                  revision: { increment: 1 },
                },
              },
              tx,
            );
            await this.replaceWorkoutDefinition(
              tx,
              workout.id,
              definition,
              workout.plannedSessionRpe ?? current.plannedSessionRpe,
            );
            touchedWorkoutIds.push(workout.id);
            continue;
          }

          await this.assertNewWorkoutMutable(
            userId,
            changedPlan,
            nextStartDate
              ? this.addDays(
                  nextStartDate,
                  this.toDayOffset(workout.weekIndex, workout.dayIndex),
                )
              : null,
            tx,
          );

          const created = await this.workouts.create(
            {
              data: {
                userId,
                planId,
                ...data,
                ...(options?.actorOrigin
                  ? { origin: options.actorOrigin }
                  : {}),
              },
            },
            tx,
          );
          await this.replaceWorkoutDefinition(
            tx,
            created.id,
            definition,
            workout.plannedSessionRpe,
          );
          touchedWorkoutIds.push(created.id);
        }
        await this.markExternalMappings(tx, [...edits.keys()], 'LOCAL_CHANGED');
      }

      if (dto.scheduleConstraints !== undefined) {
        const candidates = await this.workouts.findMany(
          {
            where: { planId, status: 'PLANNED' },
            select: MUTABILITY_SELECT,
          },
          tx,
        );
        for (const row of candidates) {
          if (changedPlan.startDate && !row.scheduledDate) continue;
          if (
            row.scheduledDate &&
            row.scheduledDate.toISOString().slice(0, 10) <
              dto.scheduleConstraints!.effectiveFrom
          )
            continue;
          if (
            this.workoutMutability.reason(
              this.resolveWorkoutMutability(
                { ...row, plan: changedPlan },
                preferredTimezone,
                calendar,
              ),
              'SCHEDULE',
            ) === null
          )
            touchedWorkoutIds.push(row.id);
        }
      }
      if (touchedWorkoutIds.length || dto.scheduleConstraints !== undefined)
        await this.assertStoredScheduleConstraints(
          tx,
          planId,
          touchedWorkoutIds,
          options?.validatedStartDate,
          changedPlan,
          dto.scheduleConstraints
            ? {
                from: dto.scheduleConstraints.effectiveFrom,
                until:
                  dto.scheduleConstraints.effectiveUntil ??
                  normalizePlanDate(existing.endDate) ??
                  (existing.planningMode === 'ROLLING'
                    ? (normalizePlanDate(existing.generatedThrough) ??
                      dto.scheduleConstraints.effectiveFrom)
                    : nextStartDate
                      ? this.addDays(
                          nextStartDate,
                          existing.periodWeeks * 7 - 1,
                        )
                          .toISOString()
                          .slice(0, 10)
                      : dto.scheduleConstraints.effectiveFrom),
              }
            : undefined,
        );

      // Recompute estimated loads for touched workouts on ACTIVE, PAUSED, or SCHEDULED plans; skip DRAFT.
      if (
        (existing.status === 'ACTIVE' ||
          existing.status === 'PAUSED' ||
          existing.status === 'SCHEDULED') &&
        touchedWorkoutIds.length > 0
      ) {
        await this.refreshChangedWorkoutEstimates(
          planId,
          touchedWorkoutIds,
          tx,
        );
      }

      const full = await this.plans.findUnique(
        {
          where: { id: planId },
          include: this.buildPlanInclude(),
        },
        tx,
      );

      await this.attachActualLoadToWorkouts(full, tx);

      const affectedWorkoutIds = [
        ...new Set([...removed, ...touchedWorkoutIds]),
      ];

      await this.coachContext.appendEvent({
        tx: tx,
        userId,
        planId,
        type: 'ADAPTATION_APPLIED',
        source: meta?.source ?? 'system',
        decisionId: meta?.decisionId ?? null,
        branchId: meta?.branchId ?? null,
        commitId: meta?.commitId ?? null,
        payload: {
          action: meta?.action ?? 'plan_update',
          reason: meta?.reason ?? null,
          toolCallId: meta?.toolCallId ?? null,
          decisionId: meta?.decisionId ?? null,
          branchId: meta?.branchId ?? null,
          commitId: meta?.commitId ?? null,
          hasWorkoutEdits: Boolean(dto.workouts?.length),
          deletedWorkoutCount: removed.size,
          workoutIds: affectedWorkoutIds,
        },
      });

      const plan = this.normalizePlanRow(full);
      return { plan, affectedWorkoutIds };
    };
    const result = options?.tx
      ? await run(options.tx)
      : await withSerializableRetry(() =>
          this.prisma.$transaction(run, { timeout: 60_000 }),
        );
    const afterCommit = async () => {
      await this.emitDraftChanged(userId, result.plan);
      if (
        result.plan?.status !== 'DRAFT' &&
        result.affectedWorkoutIds.length > 0
      ) {
        await this.emitWorkoutsChanged(
          userId,
          'plan_update',
          result.affectedWorkoutIds,
          planId,
        );
      }
    };
    if (!options?.tx) {
      await afterCommit();
    }
    return {
      plan: result.plan,
      afterCommit: options?.tx ? afterCommit : undefined,
    };
  }

  async activatePlan(
    userId: string,
    planId: string,
    startDate?: string,
    meta?: CoachEventMeta,
    options?: {
      tx?: Tx;
      validatedStartPreview?: boolean;
      confirmedSavedDraft?: boolean;
      calendarTimeZone?: string;
    },
  ) {
    // 同一用户同一时间只允许一个 ACTIVE 计划；激活时统一重算每节课 scheduledDate。
    const run = async (tx: Tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      const active = await this.plans.findFirst(
        {
          where: {
            userId,
            status: { in: ['ACTIVE', 'PAUSED'] },
            id: { not: planId },
          },
          select: { id: true },
        },
        tx,
      );
      if (active) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Another active plan already exists',
        });
      }

      const plan = await this.assertPlanOwnership(userId, planId, tx);
      if (plan.status !== 'DRAFT' && plan.status !== 'PAUSED') {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Plan cannot be activated',
        });
      }

      const scheduled = await this.plans.findFirst(
        {
          where: scheduledReplacementReservationWhere(userId, planId),
          select: { id: true },
        },
        tx,
      );
      if (scheduled) {
        throw new ConflictException({
          code: 'PLAN_SCHEDULED_ACTIVATION_PENDING',
          data: { scheduledPlanId: scheduled.id },
        });
      }

      const confirmedSavedDraft =
        plan.status === 'DRAFT' && options?.confirmedSavedDraft;
      if (
        plan.status === 'DRAFT' &&
        !confirmedSavedDraft &&
        !options?.validatedStartPreview
      )
        throw new UnprocessableEntityException({
          code: 'PLAN_START_REASSESSMENT_REQUIRED',
          message:
            'Open the plan start conversation and confirm a fresh preview',
        });

      if (startDate !== undefined && !isCalendarDate(startDate))
        throw new UnprocessableEntityException('Invalid calendar start date');
      if (
        plan.status === 'PAUSED' &&
        startDate &&
        startDate !== normalizePlanDate(plan.startDate)
      )
        throw new UnprocessableEntityException(
          'Resuming a plan cannot change its start date',
        );
      const preferredTimezone = await this.userService.getPreferredTimezone(
        userId,
        tx,
      );
      const calendar = {
        now: new Date(),
        todayByPlan: new Map<string | null, string>(),
      };
      let start =
        plan.status === 'PAUSED' ? plan.startDate : this.parseDate(startDate);
      if (plan.status === 'DRAFT' && !start) {
        const calendarTimeZone =
          this.parseStoredScheduleConstraints(plan.generationMetadata)
            ?.calendarTimeZone ??
          preferredTimezone ??
          'UTC';
        const today = activityCalendarYmdInZone(calendar.now, calendarTimeZone);
        if (!today)
          throw new UnprocessableEntityException('Invalid calendar time zone');
        start = scheduledDateFromCalendar(today);
      }
      if (!start)
        throw new UnprocessableEntityException('Plan start date is required');
      const candidates = await this.workouts.findMany(
        {
          where: { planId },
          select: MUTABILITY_SELECT,
        },
        tx,
      );
      const mutableIds: string[] = [];
      for (const row of candidates) {
        if (plan.status === 'PAUSED' && !row.scheduledDate) continue;
        const input = this.resolveWorkoutMutability(
          { ...row, plan },
          preferredTimezone,
          calendar,
        );
        if (plan.status === 'DRAFT')
          this.workoutMutability.assertMutable(input, 'SCHEDULE');
        if (this.workoutMutability.reason(input, 'SCHEDULE') === null)
          mutableIds.push(row.id);
      }
      if (!confirmedSavedDraft)
        await this.assertStoredScheduleConstraints(
          tx,
          planId,
          mutableIds,
          plan.status === 'DRAFT' ? normalizePlanDate(start)! : undefined,
          { ...plan, validationRows: candidates },
        );
      const end =
        plan.planningMode === 'ROLLING'
          ? null
          : this.addDays(start, plan.periodWeeks * 7 - 1);
      const current = clampCurrentIndexes({
        startDate: start,
        periodWeeks: plan.periodWeeks,
        planningMode: plan.planningMode,
        status: 'ACTIVE',
      });

      await this.plans.update(
        {
          where: { id: planId },
          data: {
            status: 'ACTIVE',
            activationTimezone: options?.calendarTimeZone,
            startDate: start,
            endDate: end,
            activatedAt: new Date(),
            pausedAt: null,
            completedAt: null,
            cancelledAt: null,
            currentWeekIndex: current.currentWeekIndex,
            currentDayIndex: current.currentDayIndex,
          },
        },
        tx,
      );

      await this.coachContext.ensureContext({
        tx: tx,
        userId,
        planId,
        status: 'ACTIVE',
        startDate: start,
        endDate: end,
      });

      for (const workout of plan.status === 'PAUSED' ? [] : candidates) {
        await this.workouts.update(
          {
            where: { id: workout.id },
            data: {
              scheduledDate: this.addDays(start, workout.dayOffset),
            },
          },
          tx,
        );
      }

      // DRAFT → ACTIVE：用激活时刻的阈值作为正式快照，全量计算
      try {
        await this.planLoadEstimator.applyForPlan(planId, { tx });
      } catch (err) {
        if (isPrismaSerializableConflict(err)) throw err;
        this.logger.warn(
          `[activatePlan] estimate load failed: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }

      const full = await this.plans.findUnique(
        {
          where: { id: planId },
          include: this.buildPlanInclude(),
        },
        tx,
      );

      await this.attachActualLoadToWorkouts(full, tx);

      await this.coachContext.appendEvent({
        tx: tx,
        userId,
        planId,
        type: 'ADAPTATION_APPLIED',
        source: meta?.source ?? 'system',
        decisionId: meta?.decisionId ?? null,
        branchId: meta?.branchId ?? null,
        commitId: meta?.commitId ?? null,
        payload: {
          action: meta?.action ?? 'plan_activate',
          reason: meta?.reason ?? null,
          toolCallId: meta?.toolCallId ?? null,
          decisionId: meta?.decisionId ?? null,
          branchId: meta?.branchId ?? null,
          commitId: meta?.commitId ?? null,
          startDate: normalizePlanDate(start),
          endDate: normalizePlanDate(end),
        },
      });

      return {
        plan: this.normalizePlanRow(full),
      };
    };
    const result = options?.tx
      ? await run(options.tx)
      : await this.prisma.$transaction(run, { timeout: 60_000 });
    if (!options?.tx) {
      await this.emitWorkoutsChanged(userId, 'plan_activate', [], planId);
    }
    return result;
  }

  async pausePlan(
    userId: string,
    planId: string,
    _reason?: string,
    meta?: CoachEventMeta,
    options?: { tx?: Tx },
  ) {
    const run = async (tx: Tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      const plan = await this.assertPlanOwnership(userId, planId, tx);
      if (plan.status !== 'ACTIVE') {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Only active plans can be paused',
        });
      }

      const updated = await this.plans.update(
        {
          where: { id: planId },
          data: {
            status: 'PAUSED',
            pausedAt: new Date(),
            currentWeekIndex: null,
            currentDayIndex: null,
          },
          include: this.buildPlanInclude(),
        },
        tx,
      );

      await this.attachActualLoadToWorkouts(updated, tx);

      await this.coachContext.appendEvent({
        tx,
        userId,
        planId,
        type: 'ADAPTATION_APPLIED',
        source: meta?.source ?? 'system',
        decisionId: meta?.decisionId ?? null,
        branchId: meta?.branchId ?? null,
        commitId: meta?.commitId ?? null,
        payload: {
          action: meta?.action ?? 'plan_pause',
          reason: meta?.reason ?? _reason ?? null,
          toolCallId: meta?.toolCallId ?? null,
          decisionId: meta?.decisionId ?? null,
          branchId: meta?.branchId ?? null,
          commitId: meta?.commitId ?? null,
        },
      });

      return {
        plan: this.normalizePlanRow(updated),
      };
    };
    const result = options?.tx
      ? await run(options.tx)
      : await this.prisma.$transaction(run, { timeout: 60_000 });
    if (!options?.tx) {
      await this.emitWorkoutsChanged(userId, 'plan_pause', [], planId);
    }
    return result;
  }

  async completePlan(
    userId: string,
    planId: string,
    completedAt?: string,
    _reason?: string,
    meta?: CoachEventMeta,
    options?: { tx?: Tx; preserveEndDate?: boolean },
  ) {
    const run = async (tx: Tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      const plan = await this.assertPlanOwnership(userId, planId, tx);
      if (plan.status !== 'ACTIVE' && plan.status !== 'PAUSED') {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Plan cannot be completed',
        });
      }

      const completed = this.parseDate(completedAt) ?? new Date();
      const updated = await this.plans.update(
        {
          where: { id: planId },
          data: {
            status: 'COMPLETED',
            completedAt: completed,
            endDate:
              plan.planningMode === 'ROLLING'
                ? null
                : options?.preserveEndDate
                  ? plan.endDate
                  : completed,
            currentWeekIndex: null,
            currentDayIndex: null,
          },
          include: this.buildPlanInclude(),
        },
        tx,
      );

      await this.attachActualLoadToWorkouts(updated, tx);

      const finalized = await this.coachContext.finalizeContext({
        tx,
        userId,
        planId,
        planStatus: 'COMPLETED',
        source: meta?.source ?? 'system',
        reason: meta?.reason ?? _reason ?? null,
        occurredAt: updated.completedAt ?? new Date(),
      });

      return {
        plan: this.normalizePlanRow(updated),
        afterCommit: finalized?.afterCommit,
      };
    };
    const result = options?.tx
      ? await run(options.tx)
      : await withSerializableRetry(() =>
          this.prisma.$transaction(run, { timeout: 60_000 }),
        );
    if (!options?.tx) {
      await result.afterCommit?.();
      await this.emitWorkoutsChanged(userId, 'plan_complete', [], planId);
    }
    return result;
  }

  async cancelPlan(
    userId: string,
    planId: string,
    _reason?: string,
    meta?: CoachEventMeta,
    options?: { tx?: Tx },
  ) {
    const run = async (tx: Tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      const plan = await this.assertPlanOwnership(userId, planId, tx);
      if (
        plan.status === 'COMPLETED' ||
        plan.status === 'CANCELLED' ||
        plan.status === 'SUPERSEDED'
      ) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Plan cannot be cancelled',
        });
      }

      const cancelled = new Date();
      const successor =
        plan.supersededBy?.status === 'SCHEDULED'
          ? await this.plans.findFirst(
              {
                where: {
                  userId,
                  supersedesPlanId: planId,
                  status: 'SCHEDULED',
                },
              },
              tx,
            )
          : null;

      const cancelOne = async (
        target: Pick<
          typeof plan,
          'id' | 'status' | 'planningMode' | 'supersedesPlanId' | 'startDate'
        >,
        preserveSupersession = false,
      ) => {
        const updated = await this.plans.update(
          {
            where: { id: target.id },
            data: {
              status: 'CANCELLED',
              cancelledAt: cancelled,
              endDate: target.planningMode === 'ROLLING' ? null : cancelled,
              currentWeekIndex: null,
              currentDayIndex: null,
              scheduledActivationAt: null,
              ...(target.status === 'SCHEDULED' && !preserveSupersession
                ? { supersedesPlanId: null }
                : {}),
            },
            include: this.buildPlanInclude(),
          },
          tx,
        );

        if (target.status === 'SCHEDULED') {
          await this.markExternalMappings(
            tx,
            updated.workouts.map((workout) => workout.id),
            'LOCAL_DELETED',
          );
          if (target.supersedesPlanId && !preserveSupersession) {
            const restored = await this.workouts.findMany(
              {
                where: {
                  planId: target.supersedesPlanId,
                  scheduledDate: target.startDate
                    ? { gte: target.startDate }
                    : undefined,
                },
                select: { id: true },
              },
              tx,
            );
            await this.markExternalMappings(
              tx,
              restored.map((workout) => workout.id),
              'LOCAL_CHANGED',
            );
          }
        }

        const finalized = await this.coachContext.finalizeContext({
          tx,
          userId,
          planId: target.id,
          planStatus: 'CANCELLED',
          source: meta?.source ?? 'system',
          reason: meta?.reason ?? _reason ?? null,
          occurredAt: cancelled,
        });

        return { updated, afterCommit: finalized?.afterCommit };
      };

      // A cancelled source cannot be replaced again. Keep the historical link
      // without reopening its workouts in provider calendars.
      const cancelledSuccessor = successor
        ? await cancelOne(successor, true)
        : undefined;
      const result = await cancelOne(plan);
      await this.attachActualLoadToWorkouts(result.updated, tx);
      return {
        plan: this.normalizePlanRow(result.updated),
        afterCommit: async () => {
          await result.afterCommit?.();
          await cancelledSuccessor?.afterCommit?.();
          await this.emitWorkoutsChanged(userId, 'plan_cancel', [], planId);
        },
      };
    };
    const result = options?.tx
      ? await run(options.tx)
      : await withSerializableRetry(() =>
          this.prisma.$transaction(run, { timeout: 60_000 }),
        );
    if (!options?.tx) {
      await result.afterCommit();
    }
    return result;
  }

  async deletePlan(userId: string, planId: string, options?: { tx?: Tx }) {
    const run = async (tx: Tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      const plan = await this.assertPlanOwnership(userId, planId, tx);
      if (!planCapabilities(plan.status).delete) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.WORKOUT_IMMUTABLE,
          message: 'This plan cannot be deleted',
        });
      }
      const scheduledSuccessor = await this.plans.findFirst(
        {
          where: {
            userId,
            supersedesPlanId: planId,
            status: 'SCHEDULED',
          },
          select: { id: true },
        },
        tx,
      );
      if (scheduledSuccessor) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.WORKOUT_IMMUTABLE,
          message:
            'Cannot delete a plan while a scheduled replacement plan depends on it',
        });
      }
      const workouts = await this.workouts.findMany(
        {
          where: { planId, userId },
          include: {
            plan: { include: { supersededBy: true } },
            links: this.buildWorkoutLinksInclude(),
          },
        },
        tx,
      );
      if (plan.status === 'DRAFT') {
        for (const workout of workouts) {
          await this.assertWorkoutMutable(userId, workout, 'DELETE', tx);
        }
      }
      await this.plans.delete({ where: { id: planId } }, tx);
      return { success: true as const };
    };
    return options?.tx ? run(options.tx) : this.prisma.$transaction(run);
  }

  async updateWorkoutStatus(
    userId: string,
    planId: string,
    workoutId: string,
    status: PlanWorkoutStatus,
    meta?: CoachEventMeta,
    options?: {
      tx?: Tx;
      expectedRevision?: number;
      expectedStatus?: PlanWorkoutStatus;
    },
  ) {
    const run = async (tx: Tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      await lockFitnessUser(tx, userId);
      await this.workouts.lockForUpdate?.(workoutId, tx);
      const workout = await this.assertWorkoutOwnership(
        userId,
        planId,
        workoutId,
        tx,
      );
      if (
        options?.expectedRevision != null &&
        workout.revision !== options.expectedRevision
      ) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.PLAN_PROPOSAL_CONFLICT,
          message: 'Workout revision changed; refresh the calendar',
        });
      }
      if (
        options?.expectedStatus != null &&
        workout.status !== options.expectedStatus
      ) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.PLAN_PROPOSAL_CONFLICT,
          message: 'Workout status changed; refresh the calendar',
        });
      }
      await this.assertWorkoutMutable(userId, workout, 'STATUS', tx);
      if (status === 'SKIPPED') {
        await this.assertWorkoutHasNoActivityLink(workoutId, tx);
      }
      const result = await this.workouts.update(
        {
          where: { id: workoutId },
          data: {
            status,
            completedAt: status === 'DONE' ? new Date() : null,
            skippedAt: status === 'SKIPPED' ? new Date() : null,
            revision: { increment: 1 },
          },
          include: {
            steps: {
              where: { parentId: null },
              orderBy: { orderIndex: 'asc' },
              include: {
                children: {
                  orderBy: { orderIndex: 'asc' },
                },
              },
            },
            strengthExercises: this.buildStrengthExercisesInclude(),
            links: this.buildWorkoutLinksInclude(),
          },
        },
        tx,
      );
      await this.links.updateMany(
        {
          where: { planWorkoutId: workoutId, unlinkedAt: null },
          data: { autoMarkedWorkoutDone: false },
        },
        tx,
      );
      await this.markExternalMappings(
        tx,
        [workoutId],
        status === 'SKIPPED' ? 'LOCAL_DELETED' : 'LOCAL_CHANGED',
      );
      await this.coachContext.appendEvent({
        tx,
        userId,
        planId,
        type: 'ADAPTATION_APPLIED',
        source: meta?.source ?? 'system',
        decisionId: meta?.decisionId ?? null,
        branchId: meta?.branchId ?? null,
        commitId: meta?.commitId ?? null,
        payload: {
          action: meta?.action ?? 'workout_status_update',
          reason: meta?.reason ?? null,
          toolCallId: meta?.toolCallId ?? null,
          decisionId: meta?.decisionId ?? null,
          branchId: meta?.branchId ?? null,
          commitId: meta?.commitId ?? null,
          workoutId,
          fromStatus: workout.status,
          toStatus: status,
        },
      });
      if (status === 'DONE') {
        await this.coachContext.appendEvent({
          tx,
          userId,
          planId,
          type: 'WORKOUT_COMPLETED',
          source: meta?.source ?? 'system',
          decisionId: meta?.decisionId ?? null,
          branchId: meta?.branchId ?? null,
          commitId: meta?.commitId ?? null,
          payload: {
            workoutId,
            completionMode: 'status_update',
            status,
          },
        });
      }
      await this.attachActualLoadToWorkout(result, tx);
      return { workout: this.normalizePlanWorkoutRow(result) };
    };
    if (options?.tx) return run(options.tx);
    const result = await this.prisma.$transaction(run, { timeout: 60_000 });
    await this.emitWorkoutsChanged(
      userId,
      'workout_status_update',
      [workoutId],
      planId,
    );
    return result;
  }

  /** 向现有计划追加一节课；ACTIVE/PAUSED 计划也允许通过已确认的教练决策调用。 */
  async addWorkout(
    userId: string,
    planId: string,
    dto: PlanWorkoutInputDto,
    meta?: CoachEventMeta,
    options?: { tx?: Tx },
  ) {
    const run = async (tx: Tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      const plan = await this.assertPlanOwnership(userId, planId, tx);
      this.validatePlanWorkouts([dto], plan.planningMode);
      if (plan.planningMode !== 'ROLLING' && dto.weekIndex > plan.periodWeeks) {
        throw new UnprocessableEntityException(
          'Workout lies outside the plan period',
        );
      }
      const dayOffset = this.toDayOffset(dto.weekIndex, dto.dayIndex);
      await this.assertNewWorkoutMutable(
        userId,
        plan,
        plan.startDate ? this.addDays(plan.startDate, dayOffset) : null,
        tx,
      );
      const sessionIndex = dto.sessionIndex ?? 1;
      const occupied = await this.workouts.findFirst(
        {
          where: { planId, dayOffset, sessionIndex },
          select: { id: true },
        },
        tx,
      );
      if (occupied) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Workout schedule position is already occupied',
        });
      }
      const definition = this.resolveWorkoutDefinitionInput(dto);
      const created = await this.workouts.create(
        {
          data: {
            userId,
            planId,
            ...this.buildWorkoutWriteData(dto, definition, plan.startDate),
          },
        },
        tx,
      );
      await this.replaceWorkoutDefinition(
        tx,
        created.id,
        definition,
        dto.plannedSessionRpe,
      );
      if (plan.status === 'ACTIVE' || plan.status === 'PAUSED') {
        await this.refreshChangedWorkoutEstimates(planId, [created.id], tx);
      }
      await this.assertStoredScheduleConstraints(
        tx,
        planId,
        [created.id],
        undefined,
        plan,
      );
      const result = await this.workouts.findUnique(
        {
          where: { id: created.id },
          include: {
            steps: {
              where: { parentId: null },
              orderBy: { orderIndex: 'asc' },
              include: { children: { orderBy: { orderIndex: 'asc' } } },
            },
            strengthExercises: this.buildStrengthExercisesInclude(),
            links: this.buildWorkoutLinksInclude(),
          },
        },
        tx,
      );
      await this.coachContext.appendEvent({
        tx,
        userId,
        planId,
        type: 'ADAPTATION_APPLIED',
        source: meta?.source ?? 'system',
        decisionId: meta?.decisionId ?? null,
        branchId: meta?.branchId ?? null,
        commitId: meta?.commitId ?? null,
        payload: {
          action: meta?.action ?? 'workout_add',
          reason: meta?.reason ?? null,
          workoutId: created.id,
          weekIndex: dto.weekIndex,
          dayIndex: dto.dayIndex,
          sessionIndex,
          sourceWorkoutId: null,
        },
      });
      return { workout: this.normalizePlanWorkoutRow(result) };
    };
    if (options?.tx) return run(options.tx);
    const created = await this.prisma.$transaction(run, { timeout: 60_000 });
    await this.emitWorkoutsChanged(
      userId,
      'workout_add',
      created.workout?.id ? [created.workout.id] : [],
      planId,
    );
    return created;
  }

  private postponeMovedBy(meta?: CoachEventMeta): 'USER' | 'COACH' {
    return meta?.source === 'ai' ? 'COACH' : 'USER';
  }

  private async nextSessionIndexOnDay(
    tx: Tx,
    planId: string,
    dayOffset: number,
    preferred?: number,
  ) {
    const occupied = await this.workouts.findMany(
      {
        where: { planId, dayOffset },
        select: { sessionIndex: true },
      },
      tx,
    );
    const used = new Set(
      occupied.map((row) => row.sessionIndex).filter((value) => value >= 1),
    );
    if (preferred && preferred >= 1 && !used.has(preferred)) return preferred;
    let index = 1;
    while (used.has(index)) index += 1;
    return index;
  }

  /**
   * 拷贝式顺延：原课次留在原日并标 MOVED；新课次落到目标日为可执行 PLANNED。
   * 返回新课次 id。
   */
  private async applyPostponeCopy(args: {
    tx: Tx;
    userId: string;
    planId: string;
    source: {
      id: string;
      userId: string;
      structureKind?: string | null;
      plannedSessionRpe?: number | null;
      plan: {
        startDate: Date | null;
        status: string;
        planningMode?: 'FIXED' | 'ROLLING';
      };
    };
    dto: UpdatePlanWorkoutDto;
    definition: ResolvedWorkoutDefinition;
    meta?: CoachEventMeta;
  }) {
    const movedBy = this.postponeMovedBy(args.meta);
    await this.workouts.update(
      {
        where: { id: args.source.id },
        data: {
          status: 'MOVED',
          movedBy,
          revision: { increment: 1 },
        },
      },
      args.tx,
    );

    const targetDayOffset = this.toDayOffset(
      args.dto.weekIndex,
      args.dto.dayIndex,
    );
    const sessionIndex = await this.nextSessionIndexOnDay(
      args.tx,
      args.planId,
      targetDayOffset,
      args.dto.sessionIndex,
    );
    const created = await this.workouts.create(
      {
        data: {
          userId: args.source.userId || args.userId,
          planId: args.planId,
          ...this.buildWorkoutWriteData(
            {
              ...args.dto,
              sportType: (args.dto.sportType ?? 'UNKNOWN') as NonNullable<
                UpdatePlanWorkoutDto['sportType']
              >,
              sessionIndex,
            },
            args.definition,
            args.source.plan.startDate ?? null,
          ),
          status: 'PLANNED',
          movedFromWorkoutId: args.source.id,
          movedBy,
        },
      },
      args.tx,
    );
    await this.replaceWorkoutDefinition(
      args.tx,
      created.id,
      args.definition,
      args.source.plannedSessionRpe,
    );
    if (
      args.source.plan.status === 'ACTIVE' ||
      args.source.plan.status === 'PAUSED'
    ) {
      await this.refreshChangedWorkoutEstimates(
        args.planId,
        [created.id],
        args.tx,
      );
    }
    return created.id;
  }

  async updateWorkout(
    userId: string,
    planId: string,
    workoutId: string,
    dto: UpdatePlanWorkoutDto,
    meta?: CoachEventMeta,
    options?: { tx?: Tx; deferScheduleValidation?: boolean },
  ) {
    // 单节课编辑仍会重建 step 树，保证 text/steps 永远保持一致。
    const run = async (tx: Tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      await lockFitnessUser(tx, userId);
      await this.workouts.lockForUpdate?.(workoutId, tx);
      const workout = await this.assertWorkoutOwnership(
        userId,
        planId,
        workoutId,
        tx,
      );
      if (
        dto.expectedPlanStatus &&
        workout.plan.status !== dto.expectedPlanStatus
      )
        throw new ConflictException(
          'This workout no longer belongs to a draft',
        );
      if (
        dto.expectedRevision != null &&
        workout.revision !== dto.expectedRevision
      )
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.PLAN_PROPOSAL_CONFLICT,
          message: 'Workout revision changed; refresh the calendar',
        });
      const source = await this.assertWorkoutMutable(
        userId,
        workout,
        'PRESCRIPTION',
        tx,
      );
      if (
        workout.plan.status === 'COMPLETED' ||
        workout.plan.status === 'CANCELLED'
      ) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Workout cannot be updated',
        });
      }

      const isNarrowReschedule =
        dto.rescheduleOnly === true ||
        (dto.sportType === undefined &&
          dto.text === undefined &&
          dto.definition === undefined &&
          dto.name === undefined &&
          dto.notes === undefined &&
          dto.blocks === undefined);
      if (isNarrowReschedule && dto.expectedRevision == null) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.PLAN_PROPOSAL_CONFLICT,
          message: 'expectedRevision is required when rescheduling a workout',
        });
      }

      const nextDayOffset = this.toDayOffset(dto.weekIndex, dto.dayIndex);
      if (
        dto.expectedPlanStatus === 'DRAFT' &&
        workout.plan.periodWeeks &&
        workout.dayOffset === workout.plan.periodWeeks * 7 - 1 &&
        nextDayOffset !== workout.dayOffset &&
        officialPlanTargetRaceDate(workout.plan.generationMetadata)
      ) {
        throw new UnprocessableEntityException(
          'The target race date cannot be moved',
        );
      }
      if (
        workout.plan.planningMode !== 'ROLLING' &&
        dto.weekIndex > workout.plan.periodWeeks
      )
        throw new UnprocessableEntityException(
          'Workout lies outside the plan period',
        );
      const currentDayOffset = workout.dayOffset ?? 0;
      const movedSchedule = nextDayOffset !== currentDayOffset;
      if (movedSchedule) {
        this.assertDestinationMutable(
          source,
          workout.plan.startDate,
          nextDayOffset,
        );
        await this.assertWorkoutHasNoActivityLink(workoutId, tx);
      }

      let clonedWorkoutId: string | null = null;
      if (isNarrowReschedule) {
        if (movedSchedule) {
          const sessionIndex = await this.nextSessionIndexOnDay(
            tx,
            planId,
            nextDayOffset,
            dto.sessionIndex,
          );
          await this.workouts.update(
            {
              where: { id: workoutId },
              data: {
                dayOffset: nextDayOffset,
                scheduledDate: workout.plan.startDate
                  ? this.addDays(workout.plan.startDate, nextDayOffset)
                  : null,
                sessionIndex,
                revision: { increment: 1 },
              },
            },
            tx,
          );
          await this.markExternalMappings(tx, [workoutId], 'LOCAL_CHANGED');
          if (
            workout.plan.status === 'ACTIVE' ||
            workout.plan.status === 'PAUSED'
          ) {
            await this.refreshChangedWorkoutEstimates(planId, [workoutId], tx);
          }
        }
      } else {
        const effectiveSportType = (dto.sportType ??
          workout.sportType) as NonNullable<UpdatePlanWorkoutDto['sportType']>;
        const preservedPoolLengthUnit: 'METER' | 'YARD' | undefined =
          workout.poolLengthUnit === 'METER' ||
          workout.poolLengthUnit === 'YARD'
            ? workout.poolLengthUnit
            : undefined;
        const preservedPoolFields: Pick<
          UpdatePlanWorkoutDto,
          'poolLength' | 'poolLengthUnit'
        > =
          effectiveSportType === 'SWIM' &&
          workout.sportType === 'SWIM' &&
          dto.poolLength === undefined &&
          dto.poolLengthUnit === undefined
            ? {
                poolLength: workout.poolLength ?? undefined,
                poolLengthUnit: preservedPoolLengthUnit,
              }
            : {};
        const effectiveDto = {
          ...dto,
          sportType: effectiveSportType,
          ...preservedPoolFields,
        };

        this.validatePlanWorkouts(
          [
            {
              ...effectiveDto,
              id: workoutId,
            },
          ],
          workout.plan.planningMode,
        );

        const definition = this.resolveWorkoutDefinitionInput({
          ...effectiveDto,
          structureKind: workout.structureKind,
        });

        // 拷贝式顺延：原行留在原日标 MOVED；新行落到目标日为 PLANNED，
        // new.movedFromWorkoutId = old.id。非 postpone 的改期仍原地移动。
        const isPostponeReason =
          dto.reason === 'postpone' || dto.reason === 'POSTPONE';
        if (
          movedSchedule &&
          isPostponeReason &&
          (workout.status === 'DONE' ||
            workout.status === 'SKIPPED' ||
            workout.status === 'MOVED')
        ) {
          throw new BusinessException({
            code: BUSINESS_ERROR_CODE.COMMON,
            message: 'Workout cannot be postponed',
          });
        }
        const isPostpone =
          movedSchedule &&
          isPostponeReason &&
          (workout.plan.status === 'ACTIVE' ||
            workout.plan.status === 'PAUSED');

        if (isPostpone) {
          clonedWorkoutId = await this.applyPostponeCopy({
            tx,
            userId,
            planId,
            source: workout,
            dto: effectiveDto,
            definition,
            meta,
          });
          await this.markExternalMappings(tx, [workoutId], 'LOCAL_DELETED');
        } else {
          const sessionIndex = movedSchedule
            ? await this.nextSessionIndexOnDay(
                tx,
                planId,
                nextDayOffset,
                effectiveDto.sessionIndex,
              )
            : (effectiveDto.sessionIndex ??
              (workout.sessionIndex > 0 ? workout.sessionIndex : 1));
          const data = this.buildWorkoutWriteData(
            {
              ...effectiveDto,
              id: workoutId,
              sessionIndex,
            },
            definition,
            workout.plan.startDate ?? null,
          ) as Record<string, unknown>;

          await this.workouts.update(
            {
              where: { id: workoutId },
              data: {
                ...data,
                revision: { increment: 1 },
              },
            },
            tx,
          );
          await this.replaceWorkoutDefinition(
            tx,
            workoutId,
            definition,
            definition.kind === 'STRENGTH'
              ? undefined
              : workout.plannedSessionRpe,
          );
          await this.markExternalMappings(tx, [workoutId], 'LOCAL_CHANGED');

          if (
            workout.plan.status === 'ACTIVE' ||
            workout.plan.status === 'PAUSED'
          ) {
            await this.refreshChangedWorkoutEstimates(planId, [workoutId], tx);
          }
        }
      }

      if (!options?.deferScheduleValidation)
        await this.assertStoredScheduleConstraints(
          tx,
          planId,
          [clonedWorkoutId ?? workoutId],
          undefined,
          workout.plan,
        );
      const updated = await this.workouts.findUnique(
        {
          where: { id: workoutId },
          include: {
            steps: {
              where: { parentId: null },
              orderBy: { orderIndex: 'asc' },
              include: {
                children: {
                  orderBy: { orderIndex: 'asc' },
                },
              },
            },
            strengthExercises: this.buildStrengthExercisesInclude(),
            links: this.buildWorkoutLinksInclude(),
          },
        },
        tx,
      );

      await this.attachActualLoadToWorkout(updated, tx);

      await this.coachContext.appendEvent({
        tx: tx,
        userId,
        planId,
        type: 'ADAPTATION_APPLIED',
        source: meta?.source ?? 'system',
        decisionId: meta?.decisionId ?? null,
        branchId: meta?.branchId ?? null,
        commitId: meta?.commitId ?? null,
        payload: {
          action: meta?.action ?? 'workout_update',
          reason: meta?.reason ?? dto.reason ?? null,
          toolCallId: meta?.toolCallId ?? null,
          decisionId: meta?.decisionId ?? null,
          branchId: meta?.branchId ?? null,
          commitId: meta?.commitId ?? null,
          workoutId,
          clonedWorkoutId,
          movedSchedule,
          weekIndex: dto.weekIndex,
          dayIndex: dto.dayIndex,
          sessionIndex: dto.sessionIndex ?? null,
          sportType: dto.sportType,
          sportDefinitionCode: normalizeSportDefinitionCode(
            dto.sportType,
            dto.sportDefinitionCode,
          ),
        },
      });

      const snapshotPlan = workout.plan;
      const result = {
        workout: this.normalizePlanWorkoutRow(updated),
      };
      return { ...result, snapshotPlan, clonedWorkoutId };
    };
    const txResult = options?.tx
      ? await run(options.tx)
      : await this.prisma.$transaction(run);
    const afterCommit = async () => {
      await this.emitDraftChanged(userId, txResult.snapshotPlan);
      await this.emitWorkoutsChanged(
        userId,
        'workout_update',
        txResult.clonedWorkoutId
          ? [workoutId, txResult.clonedWorkoutId]
          : [workoutId],
        planId,
      );
    };
    if (!options?.tx) await afterCommit();
    return {
      workout: txResult.workout,
      clonedWorkoutId: txResult.clonedWorkoutId ?? null,
      afterCommit: options?.tx ? afterCommit : undefined,
    };
  }

  /** One transaction for an agreed scope, including swaps and read-back validation. */
  async updateWorkouts(
    userId: string,
    planId: string,
    changes: Array<{ workoutId: string; dto: UpdatePlanWorkoutDto }>,
    meta?: CoachEventMeta,
    options?: { tx?: Tx },
  ) {
    if (
      !changes.length ||
      changes.length > 200 ||
      new Set(changes.map((c) => c.workoutId)).size !== changes.length
    ) {
      throw new UnprocessableEntityException(
        'Expected 1–200 distinct workouts',
      );
    }
    const run = async (tx: Tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      const plan = await this.assertPlanOwnership(userId, planId, tx);
      const before = [];
      for (const change of changes) {
        const workout = await this.assertWorkoutOwnership(
          userId,
          planId,
          change.workoutId,
          tx,
        );
        await this.assertWorkoutMutable(userId, workout, 'PRESCRIPTION', tx);
        const moved =
          workout.dayOffset !==
            this.toDayOffset(change.dto.weekIndex, change.dto.dayIndex) ||
          workout.sessionIndex !== (change.dto.sessionIndex ?? 1);
        if (moved)
          await this.assertWorkoutHasNoActivityLink(change.workoutId, tx);
        before.push(this.normalizePlanWorkoutRow(workout));
      }
      // Release unique schedule positions inside the transaction so A↔B moves work.
      // No temporary position is ever visible outside this transaction.
      for (const [index, change] of changes.entries()) {
        await this.workouts.update(
          {
            where: { id: change.workoutId },
            data: { sessionIndex: -(index + 1) },
          },
          tx,
        );
      }
      const after = [];
      const scheduleChangedIds: string[] = [];
      for (const change of changes) {
        const result = await this.updateWorkout(
          userId,
          planId,
          change.workoutId,
          change.dto,
          meta,
          { tx, deferScheduleValidation: true },
        );
        after.push(result.workout);
        scheduleChangedIds.push(result.clonedWorkoutId ?? change.workoutId);
      }
      await this.assertStoredScheduleConstraints(
        tx,
        planId,
        scheduleChangedIds,
        undefined,
        plan,
      );
      const full = await this.plans.findUnique(
        { where: { id: planId }, include: this.buildPlanInclude() },
        tx,
      );
      const qualityReport = await this.validateStoredPlanQuality(
        userId,
        full,
        tx,
      );
      await this.plans.update(
        {
          where: { id: planId },
          data: {
            generationMetadata: {
              ...((plan.generationMetadata as Record<string, unknown>) ?? {}),
              qualityReport,
            } as Prisma.InputJsonValue,
          },
        },
        tx,
      );
      return { plan, before, after, qualityReport };
    };
    const result = options?.tx
      ? await run(options.tx)
      : await withSerializableRetry(() =>
          this.prisma.$transaction(run, { timeout: 60_000 }),
        );
    if (!options?.tx) {
      await this.emitDraftChanged(userId, result.plan);
      await this.emitWorkoutsChanged(
        userId,
        'workouts_batch_update',
        changes.map((c) => c.workoutId),
        planId,
      );
    }
    return result;
  }

  async notifyWorkoutChanges(userId: string, planId: string) {
    try {
      await this.emitDraftChanged(
        userId,
        await this.assertPlanOwnership(userId, planId),
      );
      await this.emitWorkoutsChanged(userId, 'workouts_committed', [], planId);
    } catch (error) {
      // The transaction has already committed; notification failure must not report a failed apply.
      this.logger.warn(
        `Failed to notify committed workout changes: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async validateStoredPlanQuality(
    userId: string,
    plan: PlanRowLike | null,
    tx: Tx,
  ) {
    if (!plan) throw new UnprocessableEntityException('Plan not found');
    const normalized = this.normalizePlanRow(plan);
    const metadata = plan.generationMetadata as Record<string, unknown> | null;
    let contract;
    try {
      contract = parsePlanQualityContract(metadata?.qualityContract);
      if (contract?.maxMinutesByIsoWeekday && plan.startDate)
        contract = {
          ...contract,
          startDate: normalizePlanDate(plan.startDate)!,
        };
    } catch {
      throw new UnprocessableEntityException('Invalid plan quality contract');
    }
    const qualityWorkouts = (normalized?.workouts ?? []).filter(
      (w) => !plan.startDate || Boolean(w.scheduledDate),
    );
    const report =
      plan.planningMode === 'ROLLING'
        ? assessRollingPlanQuality(
            qualityWorkouts.map((w) => ({
              ...w,
              durationSeconds: w.summary?.durationSeconds,
            })),
            contract,
          )
        : await this.planLoadEstimator.assessPlanQualityForViewer(
            userId,
            plan.periodWeeks ?? 0,
            qualityWorkouts.map((workout) => {
              const definition = this.resolveWorkoutDefinitionInput(workout);
              return {
                ...workout,
                structureKind: definition.kind,
                text: definition.text,
                durationSeconds: definition.summary.durationSeconds,
                plannedSessionRpe:
                  workout.plannedSessionRpe ??
                  (definition.structure?.kind === 'STRENGTH'
                    ? definition.structure.plannedSessionRpe
                    : undefined),
              };
            }),
            contract,
            tx,
            parsePlanAssessment(
              metadata?.planAssessment,
              plan.periodWeeks ?? 0,
            ),
          );
    if (!report.valid)
      throw new UnprocessableEntityException({
        code: 'PLAN_QUALITY_INVALID',
        issues: report.issues,
      });
    return report;
  }

  async getWorkoutLinks(userId: string, planId: string, workoutId: string) {
    await this.assertWorkoutOwnership(userId, planId, workoutId);
    const links = await this.links.findMany({
      where: {
        planId,
        planWorkoutId: workoutId,
        unlinkedAt: null,
      },
      orderBy: { linkedAt: 'asc' },
    });

    return {
      links,
    };
  }

  async linkWorkoutActivity(
    userId: string,
    planId: string,
    workoutId: string,
    dto: LinkPlanWorkoutActivityDto,
    meta?: CoachEventMeta,
  ) {
    // 计划训练和实际活动通过软链接关联；重复链接直接复用，避免前端重复点击产生多条关系。
    const workout = await this.assertWorkoutOwnership(
      userId,
      planId,
      workoutId,
    );
    if (
      workout.plan.status === 'COMPLETED' ||
      workout.plan.status === 'CANCELLED'
    ) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: 'Workout cannot be linked',
      });
    }

    const activity = await this.activityRead.findFirst({
      where: linkableActivityWhere({ id: dto.activityId }),
      select: { id: true, hashId: true, userId: true, startTime: true },
    });
    if (!activity || activity.userId !== userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: 'Activity not found',
      });
    }

    if ((dto.role ?? 'PRIMARY') === 'PRIMARY') {
      await this.replaceActivityPlanLinkByHash(
        userId,
        activity.hashId,
        { workoutId },
        meta,
        dto.source ?? 'MANUAL',
      );
      return {
        link: await this.links.findFirst({
          where: {
            activityId: activity.id,
            planWorkoutId: workoutId,
            unlinkedAt: null,
          },
        }),
      };
    }

    const existing = await this.links.findFirst({
      where: {
        planWorkoutId: workoutId,
        activityId: dto.activityId,
        unlinkedAt: null,
      },
    });
    if (existing) {
      return { link: existing };
    }

    const result = await withSerializableRetry(() =>
      this.prisma.$transaction(async (tx) => {
        await acquireHashtextAdvisoryXactLock(tx, userId);
        await lockFitnessUser(tx, userId);
        if (!(await this.links.lockLinkTargets(activity.id, workoutId, tx)))
          throw new Error('Link target no longer exists');
        const existing = await this.links.findFirst(
          {
            where: {
              activityId: activity.id,
              planWorkoutId: workoutId,
              unlinkedAt: null,
            },
          },
          tx,
        );
        if (existing) return { link: existing };
        const isPrimary = (dto.role ?? 'PRIMARY') === 'PRIMARY';
        const autoMarked = isPrimary
          ? await markWorkoutDoneIfApplicable(
              tx,
              workoutId,
              activity.startTime ?? null,
            )
          : false;
        const link = await this.links.create(
          {
            data: {
              planId,
              planWorkoutId: workoutId,
              activityId: dto.activityId,
              source: dto.source ?? 'MANUAL',
              role: dto.role ?? 'PRIMARY',
              autoMarkedWorkoutDone: autoMarked,
            },
          },
          tx,
        );

        await this.coachContext.appendEvent({
          tx: tx,
          userId,
          planId,
          type: 'WORKOUT_LINKED',
          source: meta?.source ?? 'system',
          decisionId: meta?.decisionId ?? null,
          branchId: meta?.branchId ?? null,
          commitId: meta?.commitId ?? null,
          payload: {
            action: 'link_workout_activity',
            reason: meta?.reason ?? null,
            toolCallId: meta?.toolCallId ?? null,
            decisionId: meta?.decisionId ?? null,
            branchId: meta?.branchId ?? null,
            commitId: meta?.commitId ?? null,
            workoutId,
            activityId: dto.activityId,
            sourceType: dto.source ?? 'MANUAL',
            role: dto.role ?? 'PRIMARY',
            autoMarkedWorkoutDone: autoMarked,
          },
        });

        if (autoMarked) {
          await this.coachContext.appendEvent({
            tx: tx,
            userId,
            planId,
            type: 'WORKOUT_COMPLETED',
            source: meta?.source ?? 'system',
            decisionId: meta?.decisionId ?? null,
            branchId: meta?.branchId ?? null,
            commitId: meta?.commitId ?? null,
            payload: {
              action: 'auto_mark_done_on_link',
              workoutId,
              activityId: dto.activityId,
            },
          });
        }

        return { link };
      }),
    );
    await this.emitWorkoutsChanged(
      userId,
      'activity_link',
      [workoutId],
      planId,
    );
    return result;
  }

  async unlinkWorkoutActivity(
    userId: string,
    planId: string,
    workoutId: string,
    linkId: string,
  ) {
    await this.assertWorkoutOwnership(userId, planId, workoutId);

    const link = await this.links.findUnique({
      where: { id: linkId },
    });
    if (!link || link.planId !== planId || link.planWorkoutId !== workoutId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: 'Link not found',
      });
    }

    const result = await withSerializableRetry(() =>
      this.prisma.$transaction(async (tx) => {
        await acquireHashtextAdvisoryXactLock(tx, userId);
        await lockFitnessUser(tx, userId);
        if (!(await this.links.lockLinkTargets(link.activityId, workoutId, tx)))
          throw new Error('Link target no longer exists');
        const current = await this.links.findUnique(
          { where: { id: linkId } },
          tx,
        );
        if (!current || current.unlinkedAt) return { success: true };
        if (current.source === 'AUTO')
          throw new BusinessException({
            code: BUSINESS_ERROR_CODE.COMMON,
            message: 'Activity is locked to its recorded workout',
          });
        await this.links.update(
          {
            where: { id: linkId },
            data: { unlinkedAt: new Date() },
          },
          tx,
        );
        // 仅自动 link 自己置 DONE 的回退；用户手动改 DONE 不动。
        await this.revertAutoDoneIfOrphan(tx, workoutId, current);
        await this.links.suppressMatching(
          userId,
          link.activityId,
          'USER_UNLINKED',
          tx,
        );
        await this.coachContext.appendEvent({
          tx,
          userId,
          planId,
          type: 'WORKOUT_LINKED',
          source: 'manual',
          payload: {
            action: 'unlink_workout_activity',
            workoutId,
            activityId: link.activityId,
            linkId,
          },
        });
        return { success: true };
      }),
    );
    await this.emitWorkoutsChanged(
      userId,
      'activity_unlink',
      [workoutId],
      planId,
    );
    return result;
  }

  /**
   * 解绑后若该 workout 不再有任何 active PRIMARY link：
   * - 当且仅当被解绑的 link 自己是 autoMarkedWorkoutDone 的，才把 DONE 回退到 PLANNED；
   * - 用户手动改成 DONE / SKIPPED / MOVED 的不动。
   */
  private async revertAutoDoneIfOrphan(
    tx: PlanDb,
    workoutId: string,
    detachedLink: { autoMarkedWorkoutDone?: boolean | null } | null,
  ) {
    if (!detachedLink?.autoMarkedWorkoutDone) return;
    const stillHasPrimary = await this.links.findFirst(
      {
        where: {
          planWorkoutId: workoutId,
          unlinkedAt: null,
          role: PlanWorkoutActivityLinkRole.PRIMARY,
        },
        select: { id: true },
      },
      tx,
    );
    if (stillHasPrimary) return;
    const workout = await this.workouts.findUnique(
      {
        where: { id: workoutId },
        select: { status: true },
      },
      tx,
    );
    if (!workout || workout.status !== 'DONE') return;
    await this.workouts.update(
      {
        where: { id: workoutId },
        data: {
          status: 'PLANNED',
          completedAt: null,
          revision: { increment: 1 },
        },
      },
      tx,
    );
  }

  /** 活动视角：当前关联的训练（至多一条 active link） */
  async getActivityPlanLinkByHash(userId: string, hashId: string) {
    const activity = await this.activityRead.findFirst({
      where: linkableActivityWhere({ hashId, userId }),
      select: { id: true },
    });
    if (!activity) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: 'Activity not found',
      });
    }

    const link = await this.links.findFirst({
      where: { activityId: activity.id, unlinkedAt: null },
      include: {
        planWorkout: {
          select: {
            id: true,
            name: true,
            notes: true,
            sportType: true,
            structureKind: true,
            planId: true,
            status: true,
            completedAt: true,
            scheduledDate: true,
            plannedDurationSeconds: true,
            estimatedLoad: true,
            plan: { select: { title: true } },
          },
        },
      },
    });

    if (!link?.planWorkout) {
      return { linkedPlanWorkout: null as null };
    }

    const durationPromise =
      link.planWorkout.plannedDurationSeconds != null
        ? Promise.resolve(link.planWorkout.plannedDurationSeconds)
        : this.planLinkMatcher.sumExpectedDurationSeconds(link.planWorkout.id);
    const [expectedDurationSec, actualLoadMap] = await Promise.all([
      durationPromise,
      this.loadReadout.batchGetActualLoad([activity.id]),
    ]);
    const actualLoad = actualLoadMap.get(activity.id);

    return {
      linkedPlanWorkout: {
        planId: link.planWorkout.planId,
        planTitle: link.planWorkout.plan?.title ?? null,
        workoutId: link.planWorkout.id,
        name: link.planWorkout.name,
        notes: link.planWorkout.notes,
        sportType: link.planWorkout.sportType,
        structureKind: link.planWorkout.structureKind,
        status: link.planWorkout.status,
        completedAt: link.planWorkout.completedAt,
        scheduledDate: link.planWorkout.scheduledDate,
        expectedDurationSec,
        plannedLoad: link.planWorkout.estimatedLoad,
        actualLoad: actualLoad?.actualLoad ?? null,
        actualLoadSource: actualLoad?.actualLoadSource ?? null,
        source: link.source as string,
      },
    };
  }

  /**
   * 活动视角：当日 ACTIVE 计划下同运动类型的候选 workout（含占用信息）
   * @param userId 用户 ID
   * @param hashId 活动哈希 ID
   * @param calendarTimeZone 日历时区
   * @returns 候选 workout 列表
   * @description
   */
  async listActivityPlanCandidatesByHash(
    userId: string,
    hashId: string,
    _calendarTimeZone?: string,
  ) {
    const activity = await this.activityRead.findFirst({
      where: linkableActivityWhere({ hashId, userId }),
      select: {
        id: true,
        startTime: true,
        sportType: true,
        timezone: true,
      },
    });
    if (!activity) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.ACTIVITY_NOT_FOUND,
        message: this.i18n.t(
          'common.error.activity_not_found_or_no_permission',
        ),
      });
    }
    if (!activity.startTime) {
      return { candidates: [] as unknown[] };
    }
    const sport = activity.sportType;

    const activePlans = await this.plans.findMany({
      where: { userId, status: 'ACTIVE' },
      select: { id: true },
    });

    const userTz = await this.userService.getPreferredTimezone(userId);

    const dayStr = resolveActivityCalendarDayStr(
      new Date(activity.startTime),
      activity.timezone,
      null,
      userTz,
    );
    if (!dayStr) {
      return { candidates: [] as unknown[] };
    }

    const scheduledEq = scheduledDateFromCalendar(dayStr);

    const workouts = await this.workouts.findMany({
      where: {
        userId,
        OR: [
          { planId: null },
          { planId: { in: activePlans.map((plan) => plan.id) } },
        ],
        scheduledDate: scheduledEq,
        ...(sport && sport !== SportType.UNKNOWN
          ? { sportType: { in: [sport, SportType.UNKNOWN] } }
          : {}),
        status: { in: ['PLANNED', 'IN_PROGRESS'] },
      },
      select: {
        id: true,
        planId: true,
        plan: { select: { title: true } },
        name: true,
        sportType: true,
        sessionIndex: true,
        structureKind: true,
        plannedDurationSeconds: true,
      },
      orderBy: [{ sessionIndex: 'asc' }],
    });

    const candidates: unknown[] = [];
    for (const w of workouts) {
      const expectedSec =
        w.plannedDurationSeconds ??
        (w.structureKind === 'FREEFORM'
          ? null
          : await this.planLinkMatcher.sumExpectedDurationSeconds(w.id));
      // 检查是否有其他活动占用该 workout
      const existingLink = await this.links.findFirst({
        where: {
          planWorkoutId: w.id,
          unlinkedAt: null,
          role: PlanWorkoutActivityLinkRole.PRIMARY,
          activity: readyActivityWhere(),
        },
        include: {
          activity: {
            select: {
              id: true,
              hashId: true,
              activityName: true,
            },
          },
        },
      });

      let occupiedBy: {
        activityId: number;
        hashId: string;
        title: string;
      } | null = null;
      if (
        existingLink &&
        existingLink.activity &&
        existingLink.activityId !== activity.id
      ) {
        const title =
          String(existingLink.activity.activityName ?? '').trim() || 'Activity';
        occupiedBy = {
          activityId: existingLink.activity.id,
          hashId: existingLink.activity.hashId,
          title,
        };
      }

      candidates.push({
        workoutId: w.id,
        planId: w.planId,
        planTitle: w.plan?.title ?? null,
        name: w.name,
        sportType: w.sportType,
        sessionIndex: w.sessionIndex ?? 1,
        expectedDurationSec: expectedSec,
        occupiedBy,
      });
    }

    return { candidates };
  }

  /**
   * 活动视角：替换关联（事务内软解绑 activity + 目标 workout 的旧 PRIMARY，再写入 MANUAL）
   * @param userId 用户 ID
   * @param hashId 活动哈希 ID
   * @param dto 替换关联请求
   * @param meta 教练事件元数据
   * @returns 无
   * @description
   */
  async replaceActivityPlanLinkByHash(
    userId: string,
    hashId: string,
    dto: ReplaceActivityPlanLinkDto,
    meta?: CoachEventMeta,
    linkSource: PlanWorkoutActivityLinkSource = PlanWorkoutActivityLinkSource.MANUAL,
    options?: { tx?: Tx; onlyIfUnlinked?: boolean },
  ) {
    const run = async (tx: Tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      await lockFitnessUser(tx, userId);
      const activity = await this.activityRead.activity(tx).findFirst({
        // Plan linking must accept freshly committed activities that are still
        // MATERIALIZED / PARQUET_READY / ANALYZING, while rejecting deleted,
        // merged, or FAILED activities.
        where: linkableActivityWhere({ hashId, userId }),
        select: { id: true, startTime: true, sportType: true, timezone: true },
      });
      if (!activity) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Activity not found',
        });
      }

      if (!(await this.links.lockLinkTargets(activity.id, null, tx)))
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Workout or activity not found',
        });
      // Lock all affected workouts in one order before reading completion ownership.
      const linkedWorkouts = await this.links.findMany(
        {
          where: { activityId: activity.id, unlinkedAt: null },
          select: { planWorkoutId: true },
        },
        tx,
      );
      for (const workoutId of [
        ...new Set([
          dto.workoutId,
          ...linkedWorkouts.map((link) => link.planWorkoutId),
        ]),
      ].sort()) {
        if (!(await this.links.lockLinkTargets(activity.id, workoutId, tx)))
          throw new BusinessException({
            code: BUSINESS_ERROR_CODE.COMMON,
            message: 'Workout or activity not found',
          });
      }
      const targetWorkout = await this.workouts.findUnique(
        {
          where: { id: dto.workoutId },
          include: { plan: true },
        },
        tx,
      );
      if (
        !targetWorkout ||
        targetWorkout.userId !== userId ||
        targetWorkout.plan?.status === 'COMPLETED' ||
        targetWorkout.plan?.status === 'CANCELLED'
      ) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Workout not found',
        });
      }
      if (targetWorkout.status === 'MOVED') {
        throw new ConflictException({
          code: 'WORKOUT_MOVED',
          message:
            'This workout has been moved to another date. Refresh and link to the active session instead.',
        });
      }

      const targetScheduledDate =
        targetWorkout.scheduledDate?.toISOString().slice(0, 10) ?? null;
      if (
        dto.expectedScheduledDate !== undefined &&
        targetScheduledDate !== dto.expectedScheduledDate
      ) {
        throw new ConflictException({
          code: 'VERSION_CONFLICT',
          message:
            'The target workout date changed since you opened this view. Refresh and try again.',
        });
      }
      if (
        dto.expectedWorkoutStatus !== undefined &&
        String(targetWorkout.status).toUpperCase() !==
          String(dto.expectedWorkoutStatus).toUpperCase()
      ) {
        throw new ConflictException({
          code: 'VERSION_CONFLICT',
          message:
            'The target workout status changed since you opened this view. Refresh and try again.',
        });
      }
      if (
        dto.expectedWorkoutRevision !== undefined &&
        typeof targetWorkout.revision === 'number' &&
        targetWorkout.revision !== dto.expectedWorkoutRevision
      ) {
        throw new ConflictException({
          code: 'VERSION_CONFLICT',
          message:
            'The target workout was updated elsewhere. Refresh and try again.',
        });
      }

      const planId = targetWorkout.planId ?? null;

      // 同 activity 之前的所有 active link 都得解绑：可能涉及别的 workout，因此每条单独处理 auto DONE 回退。
      const detachedActivityLinks = await this.links.findMany(
        {
          where: { activityId: activity.id, unlinkedAt: null },
          select: {
            id: true,
            planWorkoutId: true,
            autoMarkedWorkoutDone: true,
            source: true,
            planWorkout: { select: { scheduledDate: true } },
          },
        },
        tx,
      );
      const alreadyLinkedToTarget =
        detachedActivityLinks.length === 1 &&
        detachedActivityLinks[0].planWorkoutId === dto.workoutId;

      if (
        dto.expectedCurrentWorkoutId !== undefined &&
        !alreadyLinkedToTarget
      ) {
        const currentWorkoutId =
          detachedActivityLinks.length === 1
            ? detachedActivityLinks[0].planWorkoutId
            : detachedActivityLinks.length > 1
              ? '__MULTIPLE__'
              : null;
        if (currentWorkoutId !== dto.expectedCurrentWorkoutId) {
          throw new ConflictException({
            code: 'VERSION_CONFLICT',
            message:
              'This activity association changed elsewhere. Refresh and review the current match.',
          });
        }
      }
      if (
        dto.allowReplace === false &&
        !alreadyLinkedToTarget &&
        detachedActivityLinks.length > 0
      ) {
        throw new ConflictException({
          code: 'VERSION_CONFLICT',
          message:
            'This activity is already linked to another workout. Refresh and confirm replacement.',
        });
      }

      if (options?.onlyIfUnlinked) {
        const existing =
          detachedActivityLinks.length === 1
            ? detachedActivityLinks[0]
            : undefined;
        if (existing?.planWorkoutId === dto.workoutId) {
          return {
            linkedPlanWorkout: {
              planId,
              workoutId: targetWorkout.id,
              name: targetWorkout.name,
              sportType: targetWorkout.sportType,
              status: targetWorkout.status,
              source: existing.source,
            },
            affectedWorkoutIds: [] as string[],
            affectedDays: [] as string[],
          };
        }

        const preferredZone = await this.userService.getPreferredTimezone(
          userId,
          tx,
        );
        const activityDay = activity.startTime
          ? resolveActivityCalendarDayStr(
              activity.startTime,
              activity.timezone,
              null,
              preferredZone,
            )
          : null;
        const compatibleSport =
          !activity.sportType ||
          activity.sportType === SportType.UNKNOWN ||
          targetWorkout.sportType === SportType.UNKNOWN ||
          targetWorkout.sportType === activity.sportType;
        if (
          detachedActivityLinks.length > 0 ||
          (targetWorkout.planId && targetWorkout.plan?.status !== 'ACTIVE') ||
          !['PLANNED', 'IN_PROGRESS'].includes(targetWorkout.status) ||
          !activityDay ||
          targetScheduledDate !== activityDay ||
          !compatibleSport
        ) {
          throw new ConflictException(
            'The activity or workout changed. Review the current match.',
          );
        }
      }
      const hardBoundActivityLink = detachedActivityLinks.find(
        (link) => link.source === PlanWorkoutActivityLinkSource.AUTO,
      );
      if (
        detachedActivityLinks.length === 1 &&
        detachedActivityLinks[0].source === linkSource &&
        detachedActivityLinks[0].planWorkoutId === dto.workoutId
      ) {
        return {
          linkedPlanWorkout: {
            planId,
            workoutId: targetWorkout.id,
            name: targetWorkout.name,
            sportType: targetWorkout.sportType,
            status: targetWorkout.status,
            source: linkSource,
          },
          affectedWorkoutIds: [] as string[],
          affectedDays: [] as string[],
        };
      }
      if (hardBoundActivityLink) {
        if (
          linkSource === PlanWorkoutActivityLinkSource.AUTO &&
          hardBoundActivityLink.planWorkoutId === dto.workoutId
        ) {
          return {
            linkedPlanWorkout: {
              planId,
              workoutId: targetWorkout.id,
              name: targetWorkout.name,
              sportType: targetWorkout.sportType,
              status: targetWorkout.status,
              source: PlanWorkoutActivityLinkSource.AUTO,
            },
            affectedWorkoutIds: [] as string[],
            affectedDays: [] as string[],
          };
        }
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Activity is locked to its recorded workout',
        });
      }

      // 目标 workout 上原来的 PRIMARY 也要先校验再解绑（保持单 PRIMARY 不变量）。
      const detachedWorkoutLinks = await this.links.findMany(
        {
          where: { planWorkoutId: dto.workoutId, unlinkedAt: null },
          select: {
            id: true,
            activityId: true,
            planWorkoutId: true,
            autoMarkedWorkoutDone: true,
            source: true,
            activity: { select: { hashId: true } },
          },
        },
        tx,
      );
      const otherTargetLinks = detachedWorkoutLinks.filter(
        (link) => link.activityId !== activity.id,
      );
      if (
        dto.expectedTargetActivityHashId !== undefined &&
        !alreadyLinkedToTarget
      ) {
        const currentTargetHash =
          otherTargetLinks.length === 1
            ? (otherTargetLinks[0].activity?.hashId ?? null)
            : otherTargetLinks.length > 1
              ? '__MULTIPLE__'
              : null;
        if (currentTargetHash !== dto.expectedTargetActivityHashId) {
          throw new ConflictException({
            code: 'VERSION_CONFLICT',
            message:
              'The target workout is now linked to a different activity. Refresh and review the current match.',
          });
        }
      }
      if (
        dto.allowReplace === false &&
        !alreadyLinkedToTarget &&
        otherTargetLinks.length > 0
      ) {
        throw new ConflictException({
          code: 'VERSION_CONFLICT',
          message:
            'The target workout is already linked to another activity. Refresh and confirm replacement.',
        });
      }
      if (options?.onlyIfUnlinked && detachedWorkoutLinks.length > 0) {
        throw new ConflictException(
          'The workout is already linked. Review the current match.',
        );
      }
      if (
        otherTargetLinks.some(
          (link) => link.source === PlanWorkoutActivityLinkSource.AUTO,
        )
      ) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Workout is locked to its recorded activity',
        });
      }

      if (detachedActivityLinks.length > 0) {
        await this.links.updateMany(
          {
            where: { activityId: activity.id, unlinkedAt: null },
            data: { unlinkedAt: new Date() },
          },
          tx,
        );
        for (const l of detachedActivityLinks) {
          await this.revertAutoDoneIfOrphan(tx, l.planWorkoutId, {
            autoMarkedWorkoutDone: l.autoMarkedWorkoutDone,
          });
        }
      }

      if (detachedWorkoutLinks.length > 0) {
        await this.links.updateMany(
          {
            where: { planWorkoutId: dto.workoutId, unlinkedAt: null },
            data: { unlinkedAt: new Date() },
          },
          tx,
        );
        for (const l of detachedWorkoutLinks) {
          if (l.activityId !== activity.id)
            await this.links.suppressMatching(
              userId,
              l.activityId,
              'USER_REPLACED',
              tx,
            );
          await this.revertAutoDoneIfOrphan(tx, l.planWorkoutId, {
            autoMarkedWorkoutDone: l.autoMarkedWorkoutDone,
          });
        }
      }

      // 创建新 link 时，对目标 workout 应用自动 DONE 规则。
      const autoMarked = await markWorkoutDoneIfApplicable(
        tx,
        dto.workoutId,
        activity.startTime ?? null,
      );
      const created = await this.links.create(
        {
          data: {
            planId,
            planWorkoutId: dto.workoutId,
            activityId: activity.id,
            source: linkSource,
            role: PlanWorkoutActivityLinkRole.PRIMARY,
            autoMarkedWorkoutDone: autoMarked,
          },
          include: {
            planWorkout: {
              select: {
                id: true,
                name: true,
                sportType: true,
                planId: true,
              },
            },
          },
        },
        tx,
      );

      await this.links.putMatchState(
        {
          where: { activityId: activity.id },
          create: {
            activityId: activity.id,
            userId,
            outcome: 'MANUAL',
            reason: 'USER_LINKED',
            candidateWorkoutIds: [dto.workoutId],
          },
          update: {
            outcome: 'MANUAL',
            reason: 'USER_LINKED',
            candidateWorkoutIds: [dto.workoutId],
            suppressedAt: null,
          },
        },
        tx,
      );
      const pw = created.planWorkout;

      if (planId)
        await this.coachContext.appendEvent({
          tx: tx,
          userId,
          planId,
          type: 'WORKOUT_LINKED',
          source: meta?.source ?? 'system',
          decisionId: meta?.decisionId ?? null,
          branchId: meta?.branchId ?? null,
          commitId: meta?.commitId ?? null,
          payload: {
            action: 'replace_activity_plan_link',
            reason: meta?.reason ?? null,
            toolCallId: meta?.toolCallId ?? null,
            decisionId: meta?.decisionId ?? null,
            branchId: meta?.branchId ?? null,
            commitId: meta?.commitId ?? null,
            hashId,
            activityId: activity.id,
            workoutId: dto.workoutId,
            autoMarkedWorkoutDone: autoMarked,
          },
        });

      if (autoMarked && planId) {
        await this.coachContext.appendEvent({
          tx: tx,
          userId,
          planId,
          type: 'WORKOUT_COMPLETED',
          source: meta?.source ?? 'system',
          decisionId: meta?.decisionId ?? null,
          branchId: meta?.branchId ?? null,
          commitId: meta?.commitId ?? null,
          payload: {
            action: 'auto_mark_done_on_link',
            hashId,
            activityId: activity.id,
            workoutId: dto.workoutId,
          },
        });
      }

      const affectedWorkoutIds = [
        ...new Set([
          dto.workoutId,
          ...detachedActivityLinks.map((link) => link.planWorkoutId),
        ]),
      ];
      const affectedDaysSet = new Set<string>();
      if (targetScheduledDate) affectedDaysSet.add(targetScheduledDate);
      for (const link of detachedActivityLinks) {
        const prevDate = (
          link as { planWorkout?: { scheduledDate?: Date | null } | null }
        ).planWorkout?.scheduledDate
          ?.toISOString()
          .slice(0, 10);
        if (prevDate) affectedDaysSet.add(prevDate);
      }
      if (activity.startTime) {
        const preferredTz =
          typeof this.userService?.getPreferredTimezone === 'function'
            ? await this.userService
                .getPreferredTimezone(userId, tx)
                .catch(() => null)
            : null;
        const activityDay = resolveActivityCalendarDayStr(
          activity.startTime,
          activity.timezone,
          null,
          preferredTz ?? null,
        );
        if (activityDay) affectedDaysSet.add(activityDay);
      }

      return {
        linkedPlanWorkout: {
          planId: pw.planId,
          workoutId: pw.id,
          name: pw.name,
          sportType: pw.sportType,
          status: autoMarked ? 'DONE' : targetWorkout.status,
          source: linkSource,
        },
        affectedWorkoutIds,
        affectedDays: [...affectedDaysSet],
      };
    };
    const result = options?.tx
      ? await run(options.tx)
      : await withSerializableRetry(() =>
          this.prisma.$transaction(run, { timeout: 60_000 }),
        );
    if (
      !options?.tx &&
      (result.affectedWorkoutIds.length > 0 || result.affectedDays.length > 0)
    )
      await this.emitWorkoutsChanged(
        userId,
        'activity_link',
        result.affectedWorkoutIds,
        result.linkedPlanWorkout.planId,
        result.affectedDays,
      );
    return result;
  }

  async bindRecordedActivityToWorkout(
    userId: string,
    hashId: string,
    workoutId: string,
  ) {
    return this.replaceActivityPlanLinkByHash(
      userId,
      hashId,
      { workoutId },
      undefined,
      PlanWorkoutActivityLinkSource.AUTO,
    );
  }
  /**
   * 移除当前活动关联的 workout 计划链接
   * @param userId 用户 ID
   * @param hashId 活动哈希 ID
   * @returns 无
   * @description 移除当前活动关联的 workout 计划链接
   */
  async removeActivityPlanLinkByHash(
    userId: string,
    hashId: string,
    options?: {
      tx?: Tx;
      expectedLinks?: Array<{ linkId?: string | null; workoutId: string }>;
    },
  ) {
    const run = async (tx: Tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      await lockFitnessUser(tx, userId);
      const activity = await this.activityRead.activity(tx).findFirst({
        where: linkableActivityWhere({ hashId, userId }),
        select: { id: true, startTime: true, timezone: true },
      });
      if (!activity) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Activity not found',
        });
      }

      if (!(await this.links.lockLinkTargets(activity.id, null, tx)))
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Activity not found',
        });
      let detached = await this.links.findMany(
        {
          where: { activityId: activity.id, unlinkedAt: null },
          select: {
            id: true,
            planId: true,
            planWorkoutId: true,
            autoMarkedWorkoutDone: true,
            source: true,
            planWorkout: { select: { scheduledDate: true } },
          },
        },
        tx,
      );
      if (
        detached.some(
          (link) => link.source === PlanWorkoutActivityLinkSource.AUTO,
        )
      ) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Activity is locked to its recorded workout',
        });
      }
      if (detached.length > 0) {
        for (const workoutId of [
          ...new Set(detached.map((link) => link.planWorkoutId)),
        ].sort())
          await this.links.lockLinkTargets(activity.id, workoutId, tx);
        // A concurrent explicit completion may have cleared the flag while we waited.
        detached = await this.links.findMany(
          {
            where: { activityId: activity.id, unlinkedAt: null },
            select: {
              id: true,
              planId: true,
              planWorkoutId: true,
              autoMarkedWorkoutDone: true,
              source: true,
              planWorkout: { select: { scheduledDate: true } },
            },
          },
          tx,
        );
      }

      if (options?.expectedLinks) {
        const expected = options.expectedLinks;
        const mismatch = (() => {
          if (detached.length !== expected.length) return true;
          const allHaveLinkId = expected.every(
            (item) => typeof item.linkId === 'string' && item.linkId.length > 0,
          );
          if (allHaveLinkId) {
            const actualPairs = detached
              .map((link) => `${link.id}:${link.planWorkoutId}`)
              .sort();
            const expectedPairs = expected
              .map((item) => `${item.linkId}:${item.workoutId}`)
              .sort();
            return actualPairs.some((pair, i) => pair !== expectedPairs[i]);
          }
          const actualWorkouts = detached
            .map((link) => link.planWorkoutId)
            .sort();
          const expectedWorkouts = expected
            .map((item) => item.workoutId)
            .sort();
          return actualWorkouts.some((wid, i) => wid !== expectedWorkouts[i]);
        })();
        if (mismatch) {
          throw new ConflictException({
            code: 'VERSION_CONFLICT',
            message:
              'Activity workout links changed since preview; refresh and review before unlinking',
          });
        }
      }

      if (detached.length > 0) {
        const detachedIds = detached
          .map((link) => link.id)
          .filter(
            (id): id is string => typeof id === 'string' && id.length > 0,
          );
        const updated = await this.links.updateMany(
          {
            where: {
              ...(detachedIds.length === detached.length
                ? { id: { in: detachedIds } }
                : {}),
              activityId: activity.id,
              unlinkedAt: null,
            },
            data: { unlinkedAt: new Date() },
          },
          tx,
        );
        if (
          options?.expectedLinks &&
          typeof updated?.count === 'number' &&
          updated.count !== detached.length
        ) {
          throw new ConflictException({
            code: 'VERSION_CONFLICT',
            message:
              'Activity workout links changed concurrently during unlink',
          });
        }
        for (const l of detached) {
          await this.revertAutoDoneIfOrphan(tx, l.planWorkoutId, {
            autoMarkedWorkoutDone: l.autoMarkedWorkoutDone,
          });
          if (l.planId) {
            await this.coachContext.appendEvent({
              tx,
              userId,
              planId: l.planId,
              type: 'WORKOUT_LINKED',
              source: 'manual',
              payload: {
                action: 'remove_activity_plan_link',
                hashId,
                activityId: activity.id,
                workoutId: l.planWorkoutId,
              },
            });
          }
        }
      }

      await this.links.suppressMatching(
        userId,
        activity.id,
        'USER_UNLINKED',
        tx,
      );
      const affectedWorkoutIds = [
        ...new Set(detached.map((link) => link.planWorkoutId)),
      ];
      const affectedDaysSet = new Set<string>();
      for (const link of detached) {
        const ymd = (
          link as { planWorkout?: { scheduledDate?: Date | null } | null }
        ).planWorkout?.scheduledDate
          ?.toISOString()
          .slice(0, 10);
        if (ymd) affectedDaysSet.add(ymd);
      }
      if (activity.startTime) {
        const preferredTz =
          typeof this.userService?.getPreferredTimezone === 'function'
            ? await this.userService
                .getPreferredTimezone(userId, tx)
                .catch(() => null)
            : null;
        const activityDay = resolveActivityCalendarDayStr(
          activity.startTime,
          activity.timezone,
          null,
          preferredTz ?? null,
        );
        if (activityDay) affectedDaysSet.add(activityDay);
      }
      const planIds = [
        ...new Set(
          detached
            .map((link) => link.planId)
            .filter(
              (id): id is string => typeof id === 'string' && id.length > 0,
            ),
        ),
      ];
      return {
        success: true as const,
        affectedWorkoutIds,
        affectedDays: [...affectedDaysSet],
        affectedPlanId: planIds.length === 1 ? planIds[0] : null,
      };
    };
    const result = options?.tx
      ? await run(options.tx)
      : await withSerializableRetry(() =>
          this.prisma.$transaction(run, { timeout: 60_000 }),
        );
    if (
      !options?.tx &&
      (result.affectedWorkoutIds.length > 0 || result.affectedDays.length > 0)
    ) {
      await this.emitWorkoutsChanged(
        userId,
        'activity_unlink',
        result.affectedWorkoutIds,
        result.affectedPlanId,
        result.affectedDays,
      );
    }
    return result;
  }
}
