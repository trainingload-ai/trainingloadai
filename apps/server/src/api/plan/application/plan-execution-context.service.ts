import { normalizeIanaTimezone } from '@/timezone/athlete-timezone';
import {
  ACTIVITY_TEMPORAL_CLASSIFICATION_SELECT,
  classifyActivityEnvironmentFromRow,
  resolveActivityEffectiveTimezoneFromRow,
  type ActivityTimeOfDay,
} from '@/timezone/activity-temporal.util';
import type { ActivityEnvironment } from '@/activity/indoor-virtual-activity.policy';
import { effectiveTimezoneQuery } from '@/api/user/effective-timezone-query';
import { Optional } from '@nestjs/common';
import { PlanLinkMatcherService } from './plan-link-matcher.service';
import type { WorkoutMatchingReview } from '@shared/workout-matching';
import { BadRequestException, Injectable } from '@nestjs/common';
import { $Enums, PlanWorkoutActivityLinkRole, Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaService } from '@/prisma/prisma.service';
import { PlanRepository } from '../persistence/plan.repository';
import { PlanWorkoutRepository } from '../persistence/plan-workout.repository';
import { CoachContextRepository } from '../persistence/coach-context.repository';
import { ActivityReadService } from '../../activity/activity-read.service';
import {
  LoadReadoutService,
  type ActualLoadReadout,
} from '../../activity/load-readout.service';
import { computeNormalizedSessionRpeLoad } from '@/training-load/session-rpe-load';
import { UserService } from '@/api/user/user.service';
import { UserQueryService } from '@/api/user/user-query.service';
import {
  activityCalendarYmdInZone,
  activityLocalTimingInZone,
  scheduledDateFromCalendar,
} from '../plan-link-calendar.util';
import { CompetitionImpactService } from '../../competition/competition-impact.service';
import { PMCService } from '@/training-load/pmc.service';
import { readyActivityWhere } from '@/utils/activity-ready-where';
import { resolveEffectiveAiSportType } from '@/api/ai/core/ai-activity-sport.util';
import {
  calendarMonthContext,
  calendarWeekContext,
  calendarWeekRange,
  type CalendarWeekStart,
} from '@shared/calendar-week';
import {
  classifyPmcDataMaturity,
  computeReliableAcRatio,
} from '@shared/fitness-thresholds';
import {
  computeScheduleAdherenceSummary,
  dayOfWeekLabel,
  relativeDayAnchor,
  type RelativeDayAnchorLabel,
  type ScheduleAdherenceSummary,
} from '@/api/ai/core/calendar-facts.util';
import type {
  CompetitionEventImpactAssessment,
  CompetitionImpactConstraint,
  CompetitionImpactInputEvent,
  CompetitionImpactPhase,
  CompetitionImpactResult,
} from '../../competition/competition-impact.types';

/** 调用来源。只做追溯，不改变快照怎么算。 */
export type PlanExecutionSurface =
  | 'HOME_TODAY'
  | 'PLAN_SIDEBAR'
  | 'DAY'
  | 'WORKOUT'
  | 'ACTIVITY'
  | 'COACH_CHAT';

/**
 * 锚点当天：计划课 vs 实际活动对上之后的完成口径。
 * - NO_PLAN：没有 ACTIVE 计划
 * - REST_DAY：有计划，当天没排课、也没有计划外活动
 * - PLANNED：有课，还没完成、也没关联活动
 * - PARTIAL：当天课只完成一部分，或已有关联活动但课还没全部 DONE
 * - COMPLETED：当天计划课全部 DONE
 * - EXTRA_ACTIVITY：当天没排课，但有计划外活动
 */
export type PlanExecutionCompletionState =
  | 'NO_PLAN'
  | 'REST_DAY'
  | 'NOT_GENERATED'
  | 'PLANNED'
  | 'PARTIAL'
  | 'COMPLETED'
  | 'EXTRA_ACTIVITY';

/** 当天一条活动，已折到用户时区，并带上是否挂到某节计划课。 */
export type PlanExecutionActivity = {
  id: number;
  hashId: string;
  title: string | null;
  sportType: string | null;
  sportDefinitionCode?: string | null;
  environment?: ActivityEnvironment;
  startTime: string | null;
  timezone: string | null;
  localDate: string | null;
  localStartTime: string | null;
  localHour: number | null;
  dayPeriod: ActivityTimeOfDay | null;
  durationMinutes: number | null;
  distanceKm: number | null;
  load: number | null;
  avgHeartRate: number | null;
  avgPower: number | null;
  sessionRpe: number | null;
  updatedAt: string | null;
  linkedPlanWorkout: {
    planId: string | null;
    workoutId: string;
    source: string;
    role: string;
  } | null;
};

/** 一节计划课，以及已经关联上的活动。weekIndex/dayIndex 由 dayOffset 推出来。 */
export type PlanExecutionWorkout = {
  id: string;
  planId: string;
  scheduledDate: string | null;
  dayOfWeek?: string | null;
  dayOffset?: number;
  relativeDay?: RelativeDayAnchorLabel;
  weekIndex: number | null;
  dayIndex: number | null;
  sessionIndex: number | null;
  sportType: string;
  status: string;
  name: string | null;
  notes: string | null;
  text: string;
  structureKind: string;
  dslVersion: number;
  plannedDurationSeconds: number | null;
  plannedSessionRpe: number | null;
  expectedLoad: number | null;
  revision?: number | null;
  updatedAt: string | null;
  linkedActivities: PlanExecutionActivity[];
};

export type PlanExecutionWeekDayState =
  | 'DONE'
  | 'PARTIAL'
  | 'MISSED'
  | 'EXTRA'
  | 'REST_MARKER'
  | 'TODAY_PLANNED'
  | 'FUTURE_OPEN'
  | 'FUTURE_PLANNED';

export type PlanExecutionWeekDayLedger = {
  date: string;
  dayOfWeek: string;
  dayOffset?: number;
  relativeDay?: RelativeDayAnchorLabel;
  state: PlanExecutionWeekDayState;
  marker?: string;
  planned?: Array<{
    workoutId: string;
    name: string | null;
    sport: string;
    min: number | null;
    estLoad: number | null;
    matched: boolean;
  }>;
  actual?: Array<{
    hashId: string;
    sport: string | null;
    min: number | null;
    load: number | null;
    linked: boolean;
  }>;
};

export type PlanExecutionWeekLedger = {
  from: string;
  to: string;
  actualLoad: number;
  plannedTotalLoad: number;
  previousWeekLoad: number;
  unscoredDurationMinutes: number;
  unscoredActivityCount: number;
  days: PlanExecutionWeekDayLedger[];
};

export type PlanExecutionMonthSummary = {
  month: string;
  from: string;
  to: string;
  elapsedDays: number;
  remainingDays: number;
  completedLoad: number;
  plannedRemainingLoad: number;
  completedSessions: number;
  plannedRemainingSessions: number;
  missedSessions: number;
  unscoredDurationMinutes: number;
  unscoredActivityCount: number;
  sportMixMinutes: Record<string, number>;
  dayMarkers: Array<{
    date: string;
    type: string;
    note?: string | null;
  }>;
  competitions: Array<{
    date: string;
    title: string;
    importance: string;
  }>;
};

export type PlanExecutionWeeklyLoadEntry = {
  from: string;
  to: string;
  load: number;
};

export type PlanExecutionPmcSnapshot = {
  ctl: number | null;
  atl: number | null;
  tsb: number | null;
  acwr: number | null;
  ctlRamp7d: number | null;
  dataMaturity: 'ESTABLISHED' | 'SPARSE' | 'ZERO';
};

/**
 * 计划执行事实快照。只描述「这一天实际怎样」，不做要不要改计划的判断。
 * 首页、今日建议、教练工具、日/周 Runtime 读同一份，避免各算各的。
 */
export type PlanExecutionContext = {
  /** 这份计划的教练账本 CoachContext.id */
  contextId: string | null;
  /** 账本最新事件序号。变了说明教练侧状态变了。 */
  contextHeadEventSeq: number | null;
  userId: string;
  /** 这次快照钉在哪一天、哪份计划、哪节课。 */
  anchor: {
    surface: PlanExecutionSurface;
    anchorDate: string;
    timezone: string | null;
    planId: string | null;
    planWorkoutId: string | null;
    activityId: number | null;
    sourceNode?: unknown;
  };
  plan: {
    id: string;
    title: string;
    goal: string | null;
    status: string;
    startDate: string | null;
    endDate: string | null;
    planningMode?: 'FIXED' | 'ROLLING';
    generatedThrough?: string | null;
    periodWeeks: number | null;
    currentWeekIndex: number | null;
    currentDayIndex: number | null;
    updatedAt: string | null;
  } | null;
  /** 锚点当天：计划课、已关联活动、计划外活动、完成口径。 */
  day: {
    date: string;
    dayOfWeek: string;
    plannedWorkouts: PlanExecutionWorkout[];
    linkedActivities: PlanExecutionActivity[];
    unlinkedActivities: PlanExecutionActivity[];
    completionState: PlanExecutionCompletionState;
  };
  tomorrow: {
    date: string;
    dayOfWeek: string;
    plannedWorkouts: PlanExecutionWorkout[];
  };
  /** 入参指定的课；没指定则取当天第一节。 */
  currentWorkout: PlanExecutionWorkout | null;
  /** 入参指定的活动，或 currentWorkout 上第一条关联活动。 */
  linkedActivity: PlanExecutionActivity | null;
  /** 锚点之后最多 3 节，给「下一练」用。 */
  nextWorkouts: PlanExecutionWorkout[];
  recentLoad: {
    /** 慢性训练负荷 */
    ctl: number | null;
    /** 急性训练负荷 */
    atl: number | null;
    /** 状态（CTL − ATL） */
    tsb: number | null;
    currentWeekLoad: number | null;
    previousWeekLoad: number | null;
    week?: ReturnType<typeof calendarWeekContext>;
    rolling7DayLoad: number;
    loadUnit: 'recorded_load_points';
    /** Compares completed days this week with the same weekdays last week. */
    weekToDateLoadChangePercent?: number;
    /** 锚点往前 7 天，最旧在前。缺日补 0。 */
    dailyLoadLast7d: number[];
    restDaysLast14d: number | null;
  };
  /** Compact current-month training overview (load, remaining sessions, unscored duration, day markers, competitions). */
  currentMonth: PlanExecutionMonthSummary;
  /** Compact current-week day-by-day execution ledger covering past, today, and remaining days of the week. */
  currentWeek: PlanExecutionWeekLedger;
  /** Weekly load totals for the previous 4 completed calendar weeks (oldest first) for progression/deload visibility. */
  weeklyLoadsLast4w: PlanExecutionWeeklyLoadEntry[];
  /** Compact PMC snapshot with ACWR, 7-day CTL ramp, and data maturity classification. */
  pmcSnapshot: PlanExecutionPmcSnapshot;
  /** Rolling 7d/14d schedule adherence summary (stale zombie schedule detection). */
  scheduleAdherence?: ScheduleAdherenceSummary;
  /** 最近 10 条教练事件，升序。给 Runtime 看「已经想过什么」。 */
  recentEvents: Array<{
    seq: number;
    type: string;
    occurredAt: string;
    payload: unknown;
  }>;
  /** 比赛对锚点当天训练的影响。评估失败时 status=UNAVAILABLE，不阻断快照。 */
  competitionContext: {
    status: 'CURRENT' | 'FALLBACK' | 'UNAVAILABLE';
    assessmentId: string | null;
    inputHash: string | null;
    assessedAt: string | null;
    /** 锚点当天及之后的比赛。 */
    upcomingEvents: Array<{
      id: string;
      title: string;
      startDate: string;
      dayOfWeek: string;
      endDate: string | null;
      sportType: string;
      importance: string;
      daysFromAnchor: number;
    }>;
    /** 锚点前 56 天内已结束的比赛。 */
    recentEvents: Array<{
      id: string;
      title: string;
      startDate: string;
      dayOfWeek: string;
      endDate: string | null;
      sportType: string;
      importance: string;
      daysFromAnchor: number;
    }>;
    /** 锚点落在影响窗口内的比赛约束（减量、避免强度等）。 */
    activeInfluences: Array<{
      eventId: string;
      eventTitle: string;
      eventStartDate: string;
      eventDistanceMeters: number | null;
      athleteImportance: string;
      daysFromAnchor: number;
      impactLevel: string;
      phase: string | null;
      constraints: unknown[];
      confidence: number | null;
      reasoningSummary: string;
    }>;
    combinedConflicts: unknown[];
  };
  /** 事实指纹。计划/活动/负荷没变则不变，Runtime 用来去重。 */
  workoutMatching: WorkoutMatchingReview[];
  factHash: string;
};

/** 组装快照的入参。只给 userId + surface 时，落到 ACTIVE 计划和用户本地今天。 */
export type BuildPlanExecutionContextArgs = {
  userId: string;
  surface: PlanExecutionSurface;
  timezone?: string | null;
  planId?: string | null;
  contextId?: string | null;
  planWorkoutId?: string | null;
  activityId?: number | string | null;
  anchorDate?: string | null;
  sourceNode?: unknown;
};

type ActivityLoadInput = {
  sessionRpe?: number | null;
  timerTime?: number | null;
  elapsedTime?: number | null;
  coggan?: { bikeStress: number | null } | null;
  bikeScore?: { bikeScore: number | null } | null;
  govss?: { govss: number | null } | null;
  swimScore?: { swimScore: number | null } | null;
  trimp?: { trimp100: number | null } | null;
};

const MAX_EXECUTION_WINDOW_ACTIVITIES = 500;

const EXECUTION_ACTIVITY_SELECT = {
  id: true,
  hashId: true,
  activityName: true,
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
  avgHeartRate: true,
  avgPower: true,
  sessionRpe: true,
  updatedAt: true,
  coggan: { select: { bikeStress: true } },
  bikeScore: { select: { bikeScore: true } },
  govss: { select: { govss: true } },
  swimScore: { select: { swimScore: true } },
  trimp: { select: { trimp100: true } },
  activitySources: ACTIVITY_TEMPORAL_CLASSIFICATION_SELECT.activitySources,
  planWorkoutLinks: {
    where: { unlinkedAt: null },
    select: {
      role: true,
      source: true,
      unlinkedAt: true,
      planWorkout: {
        select: { id: true, planId: true },
      },
    },
  },
} satisfies Prisma.ActivitySelect;

type ExecutionActivityRow = Prisma.ActivityGetPayload<{
  select: typeof EXECUTION_ACTIVITY_SELECT;
}>;

const EXECUTION_WORKOUT_INCLUDE = {
  links: {
    where: {
      unlinkedAt: null,
      activity: readyActivityWhere(),
    },
    include: {
      activity: {
        select: EXECUTION_ACTIVITY_SELECT,
      },
    },
  },
} satisfies Prisma.PlanWorkoutInclude;

type ExecutionWorkoutRow = Prisma.PlanWorkoutGetPayload<{
  include: typeof EXECUTION_WORKOUT_INCLUDE;
}>;

type ResolvedAnchor = {
  planId: string | null;
  planWorkoutId: string | null;
  activityId: number | null;
  anchorDate: string | null;
  anchorActivity: ExecutionActivityRow | null;
};

type SnapshotPlanRow = {
  id: string;
  title: string;
  goal: string | null;
  status: unknown;
  startDate: Date | null;
  endDate: Date | null;
  periodWeeks: number | null;
  planningMode?: 'FIXED' | 'ROLLING';
  generatedThrough?: Date | null;
  weekGenerations?: Array<{ generatedFrom: Date; generatedThrough: Date }>;
  updatedAt: Date | null;
};

type SnapshotRows = {
  plan: SnapshotPlanRow | null;
  coachContext: { id: string; headEventSeq: number } | null;
  workouts: ExecutionWorkoutRow[];
  windowActivities: ExecutionActivityRow[];
  dayActivities: ExecutionActivityRow[];
  dayMarkers: Array<{ date: Date; type: string; note: string | null }>;
  latestPmc: { CTL: number; ATL: number; TSB: number } | null;
  pmcRows: Array<{
    date: Date;
    dailyValue: number;
    CTL?: number;
    ATL?: number;
    TSB?: number;
  }>;
  loadReadouts: Map<number, ActualLoadReadout> | null;
};

function isCompetitionImpactEvent(
  value: unknown,
): value is CompetitionImpactInputEvent {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === 'string' && typeof row.startDate === 'string';
}

/** Date / ISO → YYYY-MM-DD（UTC）。给 PlanWorkout.scheduledDate 这类 DATE 用。 */
function ymdFromDate(date?: Date | string | null): string | null {
  if (!date) return null;
  const d = date instanceof Date ? date : new Date(date);
  if (!Number.isFinite(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

/** 日历日加减。走 UTC 日期，避免本地时区把「加一天」算歪。 */
function addDaysYmd(ymd: string, days: number): string {
  const scheduled = scheduledDateFromCalendar(ymd);
  scheduled.setUTCDate(scheduled.getUTCDate() + days);
  return scheduled.toISOString().slice(0, 10);
}

/** Maximum workouts loaded for the month + nearby planning window. */
const WINDOW_WORKOUT_LIMIT = 250;
/** 快照里「下一练」最多展示几节。 */
const NEXT_WORKOUT_LIMIT = 3;

/** 同一批已排序课次切成当天 / 明天 / 锚点之后。next 含明天。 */
function sliceWorkoutsAroundAnchor(
  workouts: PlanExecutionWorkout[],
  anchorDate: string,
): {
  today: PlanExecutionWorkout[];
  tomorrow: PlanExecutionWorkout[];
  next: PlanExecutionWorkout[];
} {
  const tomorrowDate = addDaysYmd(anchorDate, 1);
  return {
    today: workouts.filter((workout) => workout.scheduledDate === anchorDate),
    tomorrow: workouts.filter(
      (workout) => workout.scheduledDate === tomorrowDate,
    ),
    next: workouts
      .filter(
        (workout) =>
          workout.scheduledDate != null && workout.scheduledDate > anchorDate,
      )
      .slice(0, NEXT_WORKOUT_LIMIT),
  };
}

/** 当天活动：挂在当前计划上的 vs 完全没挂钩的。 */
function partitionDayActivities(
  activities: PlanExecutionActivity[],
  planId: string | null,
): {
  linked: PlanExecutionActivity[];
  unlinked: PlanExecutionActivity[];
} {
  return {
    linked: activities.filter(
      (activity) => activity.linkedPlanWorkout?.planId === planId,
    ),
    unlinked: activities.filter((activity) => !activity.linkedPlanWorkout),
  };
}

function roundNumber(value: unknown, digits = 0): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

/** 对象键排序后再序列化，保证同一份事实得到同一个 factHash。 */
function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableJson(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableJson(obj[key])}`)
    .join(',')}}`;
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/**
 * Fallback load readout used only when LoadReadoutService is omitted (e.g. minimal unit tests).
 * Runtime always delegates to LoadReadoutService.batchGetActualLoad() so PMC and Coach share one source of truth.
 */
function resolveFallbackActivityLoad(value: ActivityLoadInput): number | null {
  const candidates = [
    value.coggan?.bikeStress,
    value.bikeScore?.bikeScore,
    value.govss?.govss,
    value.swimScore?.swimScore,
    value.trimp?.trimp100,
    computeNormalizedSessionRpeLoad({
      rating: value.sessionRpe,
      timerTimeSeconds: value.timerTime,
      elapsedTimeSeconds: value.elapsedTime,
    }),
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'number' && Number.isFinite(candidate)) {
      return Math.round(candidate);
    }
  }
  return null;
}

const BLOCKING_DAY_MARKER_TYPES = new Set([
  'REST',
  'SICK',
  'INJURED',
  'VACATION',
]);

/**
 * 把「某用户在某个日历日」的计划执行事实收成一份只读快照。
 *
 * 不写 PlanWorkout，也不决定推迟/跳过。调用方拿这份事实再判断：
 * Runtime 用来想下一练，今日建议/对话用来展示和提问。
 */
@Injectable()
export class PlanExecutionContextService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pmcService: PMCService,
    private readonly competitionImpactService: CompetitionImpactService,
    private readonly userService: UserService,
    private readonly plans: PlanRepository,
    private readonly workouts: PlanWorkoutRepository,
    private readonly contexts: CoachContextRepository,
    private readonly activityRead: ActivityReadService,
    private readonly users: UserQueryService,
    @Optional() private readonly workoutMatcher?: PlanLinkMatcherService,
    @Optional() private readonly loadReadout?: LoadReadoutService,
  ) {}

  /**
   * 组装执行快照。
   *
   * 1. 定锚点：看哪一天、哪份计划（可由课次/活动/contextId 反推）。
   * 2. 并行拉原始行：计划、账本指针、附近课次窗口、当天活动、PMC。
   * 3. 切成当天/明天/下一练，再打 factHash。
   */
  async buildContext(
    args: BuildPlanExecutionContextArgs,
  ): Promise<PlanExecutionContext> {
    const timezone =
      (await this.preferredTimezone(args.userId)) ??
      normalizeIanaTimezone(args.timezone);
    const resolved = await this.resolveAnchor(args, timezone);
    const calendarWeekStart = await this.users.getPreferredCalendarWeekStart(
      args.userId,
    );
    const anchorDate =
      resolved.anchorDate ||
      this.localDateYmd(new Date(), timezone) ||
      new Date().toISOString().slice(0, 10);

    const rows = await this.loadSnapshotRows({
      userId: args.userId,
      planId: resolved.planId,
      planWorkoutId: resolved.planWorkoutId,
      anchorDate,
      timezone,
      calendarWeekStart,
      anchorActivity: resolved.anchorActivity,
    });
    const [recentEvents, competitionContext, workoutMatching] =
      await Promise.all([
        this.loadRecentCoachEvents(rows.coachContext?.id ?? null),
        this.buildCompetitionContext({
          userId: args.userId,
          anchorDate,
          plan: rows.plan,
        }),
        this.workoutMatcher?.listMatchingReviews(args.userId) ?? [],
      ]);

    return this.assembleContext({
      args,
      resolved,
      timezone,
      calendarWeekStart,
      anchorDate,
      rows,
      recentEvents,
      competitionContext,
      workoutMatching: workoutMatching.filter(
        (review) => review.date === anchorDate,
      ),
    });
  }

  /**
   * 互不依赖的原始行，一次并行打出。
   * 课次与活动覆盖当前自然月 + 当前自然周 + 锚点后未来两周，避免滤掉本周一至昨天。
   */
  private async loadSnapshotRows(args: {
    userId: string;
    planId: string | null;
    planWorkoutId: string | null;
    anchorDate: string;
    timezone: string | null;
    calendarWeekStart: CalendarWeekStart;
    anchorActivity: ExecutionActivityRow | null;
  }): Promise<SnapshotRows> {
    const monthCtx = calendarMonthContext(args.anchorDate);
    const weekCtx = calendarWeekContext(
      args.anchorDate,
      args.calendarWeekStart,
    );
    const week4Ago = calendarWeekRange(
      args.anchorDate,
      args.calendarWeekStart,
      -4,
    );
    const adherenceLookbackStart = addDaysYmd(args.anchorDate, -14);
    const windowStart = [
      monthCtx.currentMonth.from,
      weekCtx.currentWeek.from,
      adherenceLookbackStart,
    ].sort()[0];
    const monthOrWeekEnd =
      monthCtx.currentMonth.to > weekCtx.currentWeek.to
        ? monthCtx.currentMonth.to
        : weekCtx.currentWeek.to;
    const futureHorizon = addDaysYmd(args.anchorDate, 14);
    const workoutWindowEnd =
      monthOrWeekEnd > futureHorizon ? monthOrWeekEnd : futureHorizon;
    const pmcFrom =
      week4Ago.from < monthCtx.currentMonth.from
        ? week4Ago.from
        : monthCtx.currentMonth.from;

    const [plan, coachContext, workouts, windowActivities, dayMarkers, pmc] =
      await Promise.all([
        this.loadPlanSummary(args.userId, args.planId),
        this.loadCoachContextPointer(args.planId),
        this.loadWindowWorkouts({
          planId: args.planId,
          planWorkoutId: args.planWorkoutId,
          fromDate: windowStart,
          toDate: workoutWindowEnd,
        }),
        this.loadActivitiesForLocalWindow(
          args.userId,
          windowStart,
          args.anchorDate,
          args.timezone,
        ),
        this.loadCalendarDayMarkers(args.userId, windowStart, monthOrWeekEnd),
        this.pmcService.getStoredSliceAsOf({
          userId: args.userId,
          asOfDate: scheduledDateFromCalendar(args.anchorDate),
          fromDate: scheduledDateFromCalendar(pmcFrom),
        }),
      ]);

    const dayActivities = windowActivities.filter((row) => {
      const activityTimezone = resolveActivityEffectiveTimezoneFromRow(
        row,
        args.timezone,
      );
      return (
        this.localDateYmd(row.startTime, activityTimezone) === args.anchorDate
      );
    });

    const activityIds = new Set<number>();
    for (const row of windowActivities) activityIds.add(row.id);
    for (const workout of workouts) {
      for (const link of workout.links ?? []) {
        if (link.activity?.id != null) activityIds.add(link.activity.id);
      }
    }
    if (args.anchorActivity?.id != null) {
      activityIds.add(args.anchorActivity.id);
    }

    const loadReadouts =
      this.loadReadout && activityIds.size > 0
        ? await this.loadReadout.batchGetActualLoad([...activityIds])
        : null;

    return {
      plan,
      coachContext,
      workouts,
      windowActivities,
      dayActivities,
      dayMarkers,
      latestPmc: pmc.latest,
      pmcRows: pmc.daily,
      loadReadouts,
    };
  }

  private async loadCalendarDayMarkers(
    userId: string,
    fromYmd: string,
    toYmd: string,
  ): Promise<Array<{ date: Date; type: string; note: string | null }>> {
    const repo = (
      this.prisma as {
        calendarDayMarker?: {
          findMany: (
            args: unknown,
          ) => Promise<
            Array<{ date: Date; type: string; note: string | null }>
          >;
        };
      }
    )?.calendarDayMarker;
    if (!repo?.findMany) return [];
    const rows = await repo.findMany({
      where: {
        userId,
        date: {
          gte: scheduledDateFromCalendar(fromYmd),
          lte: scheduledDateFromCalendar(toYmd),
        },
      },
      orderBy: { date: 'asc' },
      select: { date: true, type: true, note: true },
    });
    return Array.isArray(rows) ? rows : [];
  }

  private async loadPlanSummary(
    userId: string,
    planId: string | null,
  ): Promise<SnapshotPlanRow | null> {
    if (!planId) return null;
    return this.plans.findFirst({
      where: { id: planId, userId },
      select: {
        id: true,
        title: true,
        goal: true,
        status: true,
        startDate: true,
        endDate: true,
        periodWeeks: true,
        planningMode: true,
        generatedThrough: true,
        updatedAt: true,
      },
    });
  }

  private async loadCoachContextPointer(planId: string | null) {
    if (!planId) return null;
    return this.contexts.findUnique({
      where: { planId },
      select: { id: true, headEventSeq: true },
    });
  }

  /**
   * Loads workouts covering the full current calendar month, current calendar week,
   * and upcoming planning horizon (without filtering out earlier days of the week).
   */
  private async loadWindowWorkouts(args: {
    planId: string | null;
    planWorkoutId: string | null;
    fromDate: string;
    toDate: string;
  }) {
    if (!args.planId) return [];
    const gte = scheduledDateFromCalendar(args.fromDate);
    const lte = scheduledDateFromCalendar(args.toDate);
    return this.workouts.findMany({
      where: {
        planId: args.planId,
        OR: [
          { scheduledDate: { gte, lte }, status: { not: 'MOVED' } },
          ...(args.planWorkoutId ? [{ id: args.planWorkoutId }] : []),
        ],
      },
      orderBy: [
        { scheduledDate: 'asc' },
        { dayOffset: 'asc' },
        { sessionIndex: 'asc' },
      ],
      take: WINDOW_WORKOUT_LIMIT,
      include: this.workoutInclude(),
    });
  }

  private async loadRecentCoachEvents(contextId: string | null) {
    if (!contextId) return [];
    const events = await this.contexts.findEvents({
      where: { contextId },
      orderBy: { seq: 'desc' },
      take: 10,
      select: {
        seq: true,
        type: true,
        occurredAt: true,
        payload: true,
      },
    });
    return events.reverse().map((event) => ({
      seq: event.seq,
      type: String(event.type),
      occurredAt: event.occurredAt.toISOString(),
      payload: event.payload,
    }));
  }

  /**
   * DB 行 → 快照。在这里才切今天/明天/下一练、归类活动、打 hash。
   */
  private assembleContext(args: {
    args: BuildPlanExecutionContextArgs;
    resolved: ResolvedAnchor;
    timezone: string | null;
    calendarWeekStart: CalendarWeekStart;
    anchorDate: string;
    rows: SnapshotRows;
    recentEvents: PlanExecutionContext['recentEvents'];
    competitionContext: PlanExecutionContext['competitionContext'];
    workoutMatching: WorkoutMatchingReview[];
  }): PlanExecutionContext {
    const { resolved, timezone, anchorDate, rows } = args;
    // 持久化的 current*Index 只在计划写入时更新，不能作为日期推进后的事实。
    // anchorDate 已按用户时区或指定课次/活动解析；DATE 列按日历日计算，避开时差。
    const planDayOffset = this.dayDiff(
      ymdFromDate(rows.plan?.startDate),
      anchorDate,
    );
    const isWithinPlan =
      rows.plan != null &&
      planDayOffset >= 0 &&
      (rows.plan.planningMode === 'ROLLING' ||
        (Number.isInteger(rows.plan.periodWeeks) &&
          rows.plan.periodWeeks > 0 &&
          planDayOffset < rows.plan.periodWeeks * 7));
    const mappedWorkouts = rows.workouts.map((workout) =>
      this.mapWorkout(workout, timezone, rows.loadReadouts, anchorDate),
    );
    // Exclude MOVED source placeholders from active execution schedules, totals, and missed counts (MA09).
    const executableWorkouts = mappedWorkouts.filter(
      (workout) => workout.status !== 'MOVED',
    );
    const { today, tomorrow, next } = sliceWorkoutsAroundAnchor(
      executableWorkouts,
      anchorDate,
    );
    const windowActivities = rows.windowActivities.map((activity) =>
      this.mapActivity(activity, timezone, rows.loadReadouts),
    );
    const activities = rows.dayActivities.map((activity) =>
      this.mapActivity(activity, timezone, rows.loadReadouts),
    );
    const { linked: linkedActivities, unlinked: unlinkedActivities } =
      partitionDayActivities(activities, resolved.planId);
    const currentWorkout = resolved.planWorkoutId
      ? (mappedWorkouts.find(
          (workout) => workout.id === resolved.planWorkoutId,
        ) ?? null)
      : (today[0] ?? null);
    const linkedActivity = resolved.activityId
      ? (activities.find((activity) => activity.id === resolved.activityId) ??
        this.mapNullableActivity(
          resolved.anchorActivity,
          timezone,
          rows.loadReadouts,
        ))
      : (currentWorkout?.linkedActivities[0] ?? null);

    const recentLoad = this.buildRecentLoad(
      anchorDate,
      rows.latestPmc,
      rows.pmcRows,
      args.calendarWeekStart,
    );
    const currentMonth = this.buildCurrentMonthSummary({
      anchorDate,
      mappedWorkouts: executableWorkouts,
      windowActivities,
      dayMarkers: rows.dayMarkers,
      pmcRows: rows.pmcRows,
      competitionContext: args.competitionContext,
    });
    const currentWeek = this.buildCurrentWeekLedger({
      anchorDate,
      calendarWeekStart: args.calendarWeekStart,
      mappedWorkouts: executableWorkouts,
      windowActivities,
      dayMarkers: rows.dayMarkers,
      recentLoad,
    });
    const weeklyLoadsLast4w = this.buildWeeklyLoadsLast4w(
      anchorDate,
      rows.pmcRows,
      args.calendarWeekStart,
    );
    const pmcSnapshot = this.buildPmcSnapshot(
      anchorDate,
      rows.latestPmc,
      rows.pmcRows,
    );
    const scheduleAdherence = computeScheduleAdherenceSummary({
      workouts: executableWorkouts.map((workout) => ({
        scheduledDate: workout.scheduledDate,
        status: workout.status,
        linkedActivityCount: workout.linkedActivities.length,
      })),
      dayMarkers: rows.dayMarkers
        .map((marker) => ({
          date: ymdFromDate(marker.date) ?? '',
          type: String(marker.type),
        }))
        .filter((marker) => Boolean(marker.date)),
      activities: windowActivities.map((activity) => ({
        localDate: activity.localDate,
        linked: Boolean(activity.linkedPlanWorkout),
      })),
      asOfYmd: anchorDate,
    });

    const tomorrowDate = addDaysYmd(anchorDate, 1);
    const base: Omit<PlanExecutionContext, 'factHash'> = {
      contextId: rows.coachContext?.id ?? null,
      contextHeadEventSeq: rows.coachContext?.headEventSeq ?? null,
      userId: args.args.userId,
      anchor: {
        surface: args.args.surface,
        anchorDate,
        timezone,
        planId: resolved.planId,
        planWorkoutId: resolved.planWorkoutId,
        activityId: resolved.activityId,
        ...(args.args.sourceNode !== undefined
          ? { sourceNode: args.args.sourceNode }
          : {}),
      },
      plan: rows.plan
        ? {
            id: rows.plan.id,
            title: rows.plan.title,
            goal: rows.plan.goal ?? null,
            status: String(rows.plan.status),
            startDate: ymdFromDate(rows.plan.startDate),
            endDate: ymdFromDate(rows.plan.endDate),
            planningMode: rows.plan.planningMode ?? 'FIXED',
            generatedThrough: ymdFromDate(rows.plan.generatedThrough ?? null),
            periodWeeks: rows.plan.periodWeeks ?? null,
            currentWeekIndex: isWithinPlan
              ? Math.floor(planDayOffset / 7) + 1
              : null,
            currentDayIndex: isWithinPlan ? (planDayOffset % 7) + 1 : null,
            updatedAt: rows.plan.updatedAt?.toISOString() ?? null,
          }
        : null,
      day: {
        date: anchorDate,
        dayOfWeek: dayOfWeekLabel(anchorDate).dayOfWeek,
        plannedWorkouts: today,
        linkedActivities,
        unlinkedActivities,
        completionState: this.resolveCompletionState({
          hasPlan: Boolean(rows.plan),
          workouts: today,
          linkedActivities,
          unlinkedActivities,
        }),
      },
      tomorrow: {
        date: tomorrowDate,
        dayOfWeek: dayOfWeekLabel(tomorrowDate).dayOfWeek,
        plannedWorkouts: tomorrow,
      },
      currentWorkout,
      linkedActivity,
      nextWorkouts: next,
      recentLoad,
      currentMonth,
      currentWeek,
      weeklyLoadsLast4w,
      pmcSnapshot,
      scheduleAdherence,
      recentEvents: args.recentEvents,
      competitionContext: args.competitionContext,
      workoutMatching: args.workoutMatching,
    };

    return {
      ...base,
      factHash: sha256Hex(stableJson(this.factHashInput(base))),
    };
  }

  /**
   * 把比赛评估收进快照：即将到来的赛、近 8 周已过的赛、锚点当天仍生效的影响窗口。
   * 评估服务不可用或抛错时返回 UNAVAILABLE，不让比赛拖垮整份执行上下文。
   */
  private async buildCompetitionContext(args: {
    userId: string;
    anchorDate: string;
    plan: {
      id: string;
      title: string;
      goal: string | null;
      status: unknown;
      startDate: Date | null;
      endDate: Date | null;
      periodWeeks: number;
    } | null;
  }): Promise<PlanExecutionContext['competitionContext']> {
    const unavailable: PlanExecutionContext['competitionContext'] = {
      status: 'UNAVAILABLE',
      assessmentId: null,
      inputHash: null,
      assessedAt: null,
      upcomingEvents: [],
      recentEvents: [],
      activeInfluences: [],
      combinedConflicts: [],
    };
    if (!this.competitionImpactService) return unavailable;
    try {
      const assessment = await this.competitionImpactService.resolveForContext({
        userId: args.userId,
        scopeType: 'PLAN_EXECUTION',
        scopeStartDate: ymdFromDate(args.plan?.startDate) ?? args.anchorDate,
        scopeEndDate:
          ymdFromDate(args.plan?.endDate) ?? addDaysYmd(args.anchorDate, 14),
        anchorDate: args.anchorDate,
        subjectSummary: args.plan
          ? {
              id: args.plan.id,
              title: args.plan.title,
              goal: args.plan.goal,
              status: String(args.plan.status),
              periodWeeks: args.plan.periodWeeks,
            }
          : null,
      });
      const events = (
        Array.isArray(assessment.events) ? assessment.events : []
      ).flatMap((event) => (isCompetitionImpactEvent(event) ? [event] : []));
      const result =
        assessment.result && typeof assessment.result === 'object'
          ? (assessment.result as CompetitionImpactResult)
          : null;
      const eventAssessments: CompetitionEventImpactAssessment[] =
        Array.isArray(result?.eventAssessments) ? result.eventAssessments : [];
      const mappedEvents = events.map((event) => {
        const startDate = String(event.startDate);
        return {
          id: String(event.id),
          title: String(event.title ?? ''),
          startDate,
          dayOfWeek: dayOfWeekLabel(startDate.slice(0, 10)).dayOfWeek,
          endDate: event.endDate ? String(event.endDate) : null,
          sportType: String(event.sportType ?? 'UNKNOWN'),
          importance: String(event.importance ?? 'HIGH'),
          daysFromAnchor: this.ymdDifference(startDate, args.anchorDate),
        };
      });
      return {
        status:
          assessment.status === 'SUCCESS' ? 'CURRENT' : ('FALLBACK' as const),
        assessmentId: assessment.assessmentId,
        inputHash: assessment.inputHash,
        assessedAt: assessment.assessedAt,
        upcomingEvents: mappedEvents.filter(
          (event) => event.daysFromAnchor >= 0,
        ),
        recentEvents: mappedEvents.filter(
          (event) => event.daysFromAnchor < 0 && event.daysFromAnchor >= -56,
        ),
        activeInfluences: eventAssessments
          .filter((item) => {
            const window = item.influenceWindow;
            return (
              item.relevant === true &&
              window &&
              window.startDate <= args.anchorDate &&
              window.endDate >= args.anchorDate
            );
          })
          .map((item) => ({
            eventId: String(item.eventId),
            eventTitle:
              mappedEvents.find((event) => event.id === String(item.eventId))
                ?.title ?? '',
            eventStartDate:
              mappedEvents.find((event) => event.id === String(item.eventId))
                ?.startDate ?? '',
            eventDistanceMeters:
              events.find((event) => String(event.id) === String(item.eventId))
                ?.distanceMeters ?? null,
            athleteImportance:
              mappedEvents.find((event) => event.id === String(item.eventId))
                ?.importance ?? 'HIGH',
            daysFromAnchor:
              mappedEvents.find((event) => event.id === String(item.eventId))
                ?.daysFromAnchor ?? 0,
            impactLevel: String(item.currentImpactLevel ?? 'LOW'),
            phase:
              item.phases.find(
                (phase: CompetitionImpactPhase) =>
                  phase.startDate <= args.anchorDate &&
                  phase.endDate >= args.anchorDate,
              )?.type ?? null,
            constraints: Array.isArray(item.constraints)
              ? item.constraints.filter(
                  (constraint: CompetitionImpactConstraint) =>
                    constraint.startDate <= args.anchorDate &&
                    constraint.endDate >= args.anchorDate,
                )
              : [],
            confidence:
              typeof item.confidence === 'number' ? item.confidence : null,
            reasoningSummary: String(item.reasoningSummary ?? ''),
          })),
        combinedConflicts: Array.isArray(result?.combinedImpact?.conflicts)
          ? result.combinedImpact.conflicts
          : [],
      };
    } catch {
      return unavailable;
    }
  }

  /**
   * 两个 YYYY-MM-DD 相差几天。`end - start`：正数表示 end 更晚。
   * 给比赛填 daysFromAnchor（比赛日 − 锚点日）。
   */
  private ymdDifference(end: string, start: string) {
    return Math.round(
      (scheduledDateFromCalendar(end).getTime() -
        scheduledDateFromCalendar(start).getTime()) /
        86_400_000,
    );
  }

  /** 用户档案里最新的时区。无效 IANA 名当没有。 */
  async preferredTimezone(userId: string): Promise<string | null> {
    if (this.userService) {
      return normalizeIanaTimezone(
        await this.userService.getPreferredTimezone(userId),
      );
    }
    const metric = await this.users
      .bodyMetrics()
      .findFirst(effectiveTimezoneQuery(userId));
    return normalizeIanaTimezone(metric?.value);
  }

  /**
   * UTC 瞬间 → 指定时区的日历日。
   * 和 ymdFromDate 不同：这里看的是用户本地「今天」，不是 UTC 日期。
   */
  private localDateYmd(
    input: Date | string | null | undefined,
    timezone: string | null,
  ): string | null {
    if (!input) return null;
    const date = input instanceof Date ? input : new Date(input);
    if (!Number.isFinite(date.getTime())) return null;
    return activityCalendarYmdInZone(date, timezone || 'UTC');
  }

  /**
   * 从入参推出「看哪份计划、哪一天」。
   * 优先级：contextId → 指定课次 → 指定活动上的主关联 → 当前 ACTIVE 计划。
   */
  private async resolveAnchor(
    args: BuildPlanExecutionContextArgs,
    timezone: string | null,
  ): Promise<ResolvedAnchor> {
    let planId = String(args.planId ?? '').trim() || null;
    let planWorkoutId = String(args.planWorkoutId ?? '').trim() || null;
    let anchorDate = this.normalizeYmd(args.anchorDate);
    let activityId: number | null = null;
    let anchorActivity: ExecutionActivityRow | null = null;

    const contextId = String(args.contextId ?? '').trim();
    if (contextId) {
      // 教练账本 → 计划。
      const context = await this.contexts.findFirst({
        where: { id: contextId, userId: args.userId },
        select: { planId: true },
      });
      if (!context) throw new BadRequestException('Coach context not found');
      planId = context.planId;
    }

    if (planWorkoutId) {
      // 指定课次 → 计划和课次日。
      const workout = await this.workouts.findFirst({
        where: { id: planWorkoutId, plan: { userId: args.userId } },
        select: { id: true, planId: true, scheduledDate: true },
      });
      if (!workout) throw new BadRequestException('Plan workout not found');
      if (planId && planId !== workout.planId) {
        throw new BadRequestException('Plan workout does not belong to plan');
      }
      planId = workout.planId;
      anchorDate = anchorDate ?? ymdFromDate(workout.scheduledDate);
    }

    if (args.activityId != null && String(args.activityId).trim()) {
      // 指定活动 → 本地日；若有 PRIMARY 关联，再钉到那节课。
      anchorActivity = await this.findAnchorActivity(
        args.userId,
        args.activityId,
      );
      if (!anchorActivity) throw new BadRequestException('Activity not found');
      activityId = anchorActivity.id;
      const primaryLink = anchorActivity.planWorkoutLinks?.find(
        (link) =>
          link.role === PlanWorkoutActivityLinkRole.PRIMARY &&
          !link.unlinkedAt &&
          link.planWorkout,
      );
      if (primaryLink?.planWorkout) {
        if (planId && planId !== primaryLink.planWorkout.planId) {
          throw new BadRequestException(
            'Activity link does not belong to plan',
          );
        }
        planId = primaryLink.planWorkout.planId;
        planWorkoutId = planWorkoutId ?? primaryLink.planWorkout.id;
      }
      anchorDate =
        anchorDate ??
        this.localDateYmd(
          anchorActivity.startTime,
          resolveActivityEffectiveTimezoneFromRow(anchorActivity, timezone),
        );
    }

    if (!planId) {
      // 上面都没钉到计划时，落到当前 ACTIVE 计划。
      const activePlan = await this.plans.findFirst({
        where: { userId: args.userId, status: $Enums.PlanStatus.ACTIVE },
        select: { id: true },
      });
      planId = activePlan?.id ?? null;
    }

    return { planId, planWorkoutId, activityId, anchorDate, anchorActivity };
  }

  /** 只接受 YYYY-MM-DD。其它格式当没给日期。 */
  private normalizeYmd(value?: string | null): string | null {
    const text = String(value ?? '').trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
  }

  /**
   * 按数字 id 或 hashId 找活动，并带上负荷分数和未解除的课关联。
   * 只取 ready 活动，草稿/失败导入不进快照。
   */
  private async findAnchorActivity(
    userId: string,
    activityId: number | string,
  ) {
    const raw = String(activityId).trim();
    const numeric = Number(raw);
    return this.activityRead.findFirst({
      where: readyActivityWhere({
        userId,
        ...(Number.isInteger(numeric) && numeric > 0
          ? { id: numeric }
          : { hashId: raw }),
      }),
      select: EXECUTION_ACTIVITY_SELECT,
    });
  }

  /** Prisma include：课上未解除的活动链接，以及活动的负荷分数。 */
  private workoutInclude() {
    return EXECUTION_WORKOUT_INCLUDE;
  }

  /**
   * Loads ready activities whose athlete-local date falls within [fromLocalDate, toLocalDate].
   * Queries UTC [from - 1d, to + 2d) to handle cross-timezone offsets, then filters by activity local date.
   */
  private async loadActivitiesForLocalWindow(
    userId: string,
    fromLocalDate: string,
    toLocalDate: string,
    timezone: string | null,
  ) {
    const start = scheduledDateFromCalendar(fromLocalDate);
    const from = new Date(start.getTime());
    from.setUTCDate(from.getUTCDate() - 1);
    const end = scheduledDateFromCalendar(toLocalDate);
    const to = new Date(end.getTime());
    to.setUTCDate(to.getUTCDate() + 2);
    const rows = await this.activityRead.findMany({
      where: readyActivityWhere({
        userId,
        startTime: { gte: from, lt: to },
      }),
      orderBy: [{ startTime: 'asc' }, { id: 'asc' }],
      select: EXECUTION_ACTIVITY_SELECT,
      take: MAX_EXECUTION_WINDOW_ACTIVITIES,
    });
    return rows.filter((row) => {
      const activityTimezone = resolveActivityEffectiveTimezoneFromRow(
        row,
        timezone,
      );
      const ymd = this.localDateYmd(row.startTime, activityTimezone);
      return Boolean(ymd && ymd >= fromLocalDate && ymd <= toLocalDate);
    });
  }

  /** Map a DB workout row to a snapshot workout with inline server-computed weekday and relative-day anchors. */
  private mapWorkout(
    row: ExecutionWorkoutRow,
    timezone: string | null,
    loadReadouts: Map<number, ActualLoadReadout> | null,
    anchorDate?: string | null,
  ): PlanExecutionWorkout {
    const linkedActivities = (row.links ?? []).flatMap((link) =>
      link.activity
        ? [this.mapActivity(link.activity, timezone, loadReadouts)]
        : [],
    );
    const scheduledDate = ymdFromDate(row.scheduledDate);
    const dayOfWeek = scheduledDate
      ? dayOfWeekLabel(scheduledDate).dayOfWeek
      : null;
    const anchor =
      scheduledDate && anchorDate
        ? relativeDayAnchor(scheduledDate, anchorDate)
        : null;
    return {
      id: row.id,
      planId: row.planId ?? '',
      scheduledDate,
      ...(dayOfWeek ? { dayOfWeek } : {}),
      ...(anchor
        ? { dayOffset: anchor.dayOffset, relativeDay: anchor.relativeDay }
        : {}),
      weekIndex:
        typeof row.dayOffset === 'number'
          ? Math.floor(row.dayOffset / 7) + 1
          : null,
      dayIndex:
        typeof row.dayOffset === 'number' ? (row.dayOffset % 7) + 1 : null,
      sessionIndex: row.sessionIndex ?? null,
      sportType: String(row.sportType),
      status: String(row.status),
      name: row.name ?? null,
      notes: row.notes ?? null,
      text: row.text ?? '',
      structureKind: String(row.structureKind),
      dslVersion: row.dslVersion,
      plannedDurationSeconds: row.plannedDurationSeconds ?? null,
      plannedSessionRpe: roundNumber(row.plannedSessionRpe),
      expectedLoad: roundNumber(row.estimatedLoad, 1),
      revision: typeof row.revision === 'number' ? row.revision : null,
      updatedAt: row.updatedAt?.toISOString() ?? null,
      linkedActivities,
    };
  }

  private mapNullableActivity(
    row: ExecutionActivityRow | null,
    timezone: string | null,
    loadReadouts: Map<number, ActualLoadReadout> | null,
  ): PlanExecutionActivity | null {
    return row ? this.mapActivity(row, timezone, loadReadouts) : null;
  }

  /**
   * Maps a DB activity to a snapshot activity using LoadReadoutService when available
   * so PMC and Coach share the exact same load-source priority (including sessionRpe).
   */
  private mapActivity(
    row: ExecutionActivityRow,
    timezone: string | null,
    loadReadouts: Map<number, ActualLoadReadout> | null,
  ): PlanExecutionActivity {
    const durationSeconds =
      typeof row.timerTime === 'number'
        ? row.timerTime
        : typeof row.elapsedTime === 'number'
          ? row.elapsedTime
          : null;
    const primaryLink = (row.planWorkoutLinks ?? []).find(
      (link) =>
        link.role === PlanWorkoutActivityLinkRole.PRIMARY && !link.unlinkedAt,
    );
    const environmentClassification = classifyActivityEnvironmentFromRow(row);
    const activityTimezone = resolveActivityEffectiveTimezoneFromRow(
      row,
      timezone,
    );
    const localTiming = row.startTime
      ? activityLocalTimingInZone(row.startTime, activityTimezone || 'UTC')
      : null;
    const canonicalLoad = loadReadouts?.has(row.id)
      ? roundNumber(loadReadouts.get(row.id)!.actualLoad)
      : loadReadouts
        ? null
        : resolveFallbackActivityLoad(row);
    return {
      id: row.id,
      hashId: row.hashId,
      title: row.activityName ?? null,
      sportType:
        row.sportType || row.sportDefinitionCode
          ? resolveEffectiveAiSportType(row.sportType, row.sportDefinitionCode)
          : null,
      sportDefinitionCode: row.sportDefinitionCode ?? null,
      environment: environmentClassification.environment,
      startTime: row.startTime?.toISOString() ?? null,
      timezone: activityTimezone,
      localDate: localTiming?.localDate ?? null,
      localStartTime: localTiming?.localTime ?? null,
      localHour: localTiming?.localHour ?? null,
      dayPeriod: localTiming?.dayPeriod ?? null,
      durationMinutes:
        typeof durationSeconds === 'number'
          ? Math.round(durationSeconds / 60)
          : null,
      distanceKm:
        typeof row.distance === 'number'
          ? Number((row.distance / 1000).toFixed(1))
          : null,
      load: canonicalLoad,
      avgHeartRate: roundNumber(row.avgHeartRate),
      avgPower: roundNumber(row.avgPower),
      sessionRpe: roundNumber(row.sessionRpe),
      updatedAt: row.updatedAt?.toISOString() ?? null,
      linkedPlanWorkout: primaryLink?.planWorkout
        ? {
            planId: primaryLink.planWorkout.planId,
            workoutId: primaryLink.planWorkout.id,
            source: String(primaryLink.source),
            role: String(primaryLink.role),
          }
        : null,
    };
  }

  private buildCurrentMonthSummary(args: {
    anchorDate: string;
    mappedWorkouts: PlanExecutionWorkout[];
    windowActivities: PlanExecutionActivity[];
    dayMarkers: Array<{ date: Date; type: string; note: string | null }>;
    pmcRows: Array<{ date: Date; dailyValue: number }>;
    competitionContext: PlanExecutionContext['competitionContext'];
  }): PlanExecutionMonthSummary {
    const month = calendarMonthContext(args.anchorDate).currentMonth;
    const monthActivities = args.windowActivities.filter(
      (activity) =>
        activity.localDate != null &&
        activity.localDate >= month.from &&
        activity.localDate <= args.anchorDate,
    );
    const hasActivityLoad = monthActivities.some((a) => a.load != null);
    const pmcMonthLoad = args.pmcRows.reduce((sum, row) => {
      const ymd = ymdFromDate(row.date);
      if (!ymd || ymd < month.from || ymd > args.anchorDate) return sum;
      return sum + (Number.isFinite(row.dailyValue) ? row.dailyValue : 0);
    }, 0);
    const completedLoad = Math.round(
      hasActivityLoad
        ? monthActivities.reduce((sum, a) => sum + (a.load ?? 0), 0)
        : pmcMonthLoad,
    );

    let unscoredDurationMinutes = 0;
    let unscoredActivityCount = 0;
    const sportMixMinutes: Record<string, number> = {};
    for (const activity of monthActivities) {
      const minutes = activity.durationMinutes ?? 0;
      if (minutes > 0 && activity.sportType) {
        sportMixMinutes[activity.sportType] =
          (sportMixMinutes[activity.sportType] ?? 0) + minutes;
      }
      if (activity.load == null && minutes > 0) {
        unscoredDurationMinutes += minutes;
        unscoredActivityCount += 1;
      }
    }

    const monthWorkouts = args.mappedWorkouts.filter(
      (w) =>
        w.scheduledDate != null &&
        w.scheduledDate >= month.from &&
        w.scheduledDate <= month.to,
    );
    const remainingWorkouts = monthWorkouts.filter(
      (w) => w.scheduledDate! >= args.anchorDate && w.status !== 'DONE',
    );
    const missedSessions = monthWorkouts.filter(
      (w) =>
        w.scheduledDate! < args.anchorDate &&
        w.status !== 'DONE' &&
        w.linkedActivities.length === 0,
    ).length;

    const dayMarkers = args.dayMarkers
      .map((m) => ({
        date: ymdFromDate(m.date) ?? '',
        type: String(m.type),
        ...(m.note ? { note: m.note } : {}),
      }))
      .filter((m) => m.date >= month.from && m.date <= month.to);

    const allCompetitions = [
      ...(args.competitionContext?.recentEvents ?? []),
      ...(args.competitionContext?.upcomingEvents ?? []),
    ];
    const seenCompetitionIds = new Set<string>();
    const competitions: PlanExecutionMonthSummary['competitions'] = [];
    for (const event of allCompetitions) {
      if (seenCompetitionIds.has(event.id)) continue;
      const endDate = event.endDate ?? event.startDate;
      if (endDate >= month.from && event.startDate <= month.to) {
        seenCompetitionIds.add(event.id);
        competitions.push({
          date: event.startDate,
          title: event.title,
          importance: event.importance,
        });
      }
    }
    competitions.sort((a, b) => a.date.localeCompare(b.date));

    return {
      month: month.month,
      from: month.from,
      to: month.to,
      elapsedDays: month.dayOfMonth,
      remainingDays: month.remainingDays,
      completedLoad,
      plannedRemainingLoad: Math.round(
        remainingWorkouts.reduce((sum, w) => sum + (w.expectedLoad ?? 0), 0),
      ),
      completedSessions: monthActivities.length,
      plannedRemainingSessions: remainingWorkouts.length,
      missedSessions,
      unscoredDurationMinutes,
      unscoredActivityCount,
      sportMixMinutes,
      dayMarkers,
      competitions,
    };
  }

  private buildCurrentWeekLedger(args: {
    anchorDate: string;
    calendarWeekStart: CalendarWeekStart;
    mappedWorkouts: PlanExecutionWorkout[];
    windowActivities: PlanExecutionActivity[];
    dayMarkers: Array<{ date: Date; type: string; note: string | null }>;
    recentLoad: PlanExecutionContext['recentLoad'];
  }): PlanExecutionWeekLedger {
    const week = calendarWeekRange(args.anchorDate, args.calendarWeekStart);
    const weekActivities = args.windowActivities.filter(
      (activity) =>
        activity.localDate != null &&
        activity.localDate >= week.from &&
        activity.localDate <= args.anchorDate,
    );
    const weekWorkouts = args.mappedWorkouts.filter(
      (w) =>
        w.scheduledDate != null &&
        w.scheduledDate >= week.from &&
        w.scheduledDate <= week.to,
    );
    const hasActivityLoad = weekActivities.some((a) => a.load != null);
    const actualLoad = Math.round(
      hasActivityLoad
        ? weekActivities.reduce((sum, a) => sum + (a.load ?? 0), 0)
        : (args.recentLoad.currentWeekLoad ?? 0),
    );
    const plannedTotalLoad = Math.round(
      weekWorkouts.reduce((sum, w) => sum + (w.expectedLoad ?? 0), 0),
    );

    let unscoredDurationMinutes = 0;
    let unscoredActivityCount = 0;
    for (const activity of weekActivities) {
      const minutes = activity.durationMinutes ?? 0;
      if (activity.load == null && minutes > 0) {
        unscoredDurationMinutes += minutes;
        unscoredActivityCount += 1;
      }
    }

    const markerByDate = new Map<string, string>();
    for (const marker of args.dayMarkers) {
      const ymd = ymdFromDate(marker.date);
      if (!ymd || ymd < week.from || ymd > week.to) continue;
      const existing = markerByDate.get(ymd);
      if (
        !existing ||
        (!BLOCKING_DAY_MARKER_TYPES.has(existing) &&
          BLOCKING_DAY_MARKER_TYPES.has(String(marker.type)))
      ) {
        markerByDate.set(ymd, String(marker.type));
      }
    }

    const days: PlanExecutionWeekDayLedger[] = [];
    for (let offset = 0; offset < 7; offset += 1) {
      const date = addDaysYmd(week.from, offset);
      const planned = weekWorkouts
        .filter((w) => w.scheduledDate === date)
        .map((w) => ({
          workoutId: w.id,
          name: w.name,
          sport: w.sportType,
          min:
            w.plannedDurationSeconds != null
              ? Math.round(w.plannedDurationSeconds / 60)
              : null,
          estLoad: w.expectedLoad,
          matched: w.status === 'DONE' || w.linkedActivities.length > 0,
        }));
      const actual = weekActivities
        .filter((a) => a.localDate === date)
        .map((a) => ({
          hashId: a.hashId,
          sport: a.sportType,
          min: a.durationMinutes,
          load: a.load,
          linked: Boolean(a.linkedPlanWorkout),
        }));
      const marker = markerByDate.get(date);
      const isBlockingMarker = Boolean(
        marker && BLOCKING_DAY_MARKER_TYPES.has(marker),
      );

      let state: PlanExecutionWeekDayState;
      if (date < args.anchorDate) {
        if (planned.length > 0) {
          const matchedCount = planned.filter((p) => p.matched).length;
          state =
            matchedCount >= planned.length
              ? 'DONE'
              : matchedCount > 0
                ? 'PARTIAL'
                : 'MISSED';
        } else if (actual.length > 0) {
          state = 'EXTRA';
        } else {
          state = 'REST_MARKER';
        }
      } else if (date === args.anchorDate) {
        if (planned.length > 0) {
          const matchedCount = planned.filter((p) => p.matched).length;
          state =
            matchedCount >= planned.length
              ? 'DONE'
              : matchedCount > 0
                ? 'PARTIAL'
                : 'TODAY_PLANNED';
        } else if (actual.length > 0) {
          state = 'EXTRA';
        } else if (isBlockingMarker) {
          state = 'REST_MARKER';
        } else {
          state = 'FUTURE_OPEN';
        }
      } else if (planned.length > 0) {
        state = 'FUTURE_PLANNED';
      } else if (isBlockingMarker) {
        state = 'REST_MARKER';
      } else {
        state = 'FUTURE_OPEN';
      }

      const anchor = relativeDayAnchor(date, args.anchorDate);
      days.push({
        date,
        dayOfWeek: dayOfWeekLabel(date).dayOfWeek,
        ...(anchor
          ? { dayOffset: anchor.dayOffset, relativeDay: anchor.relativeDay }
          : {}),
        state,
        ...(marker ? { marker } : {}),
        ...(planned.length > 0 ? { planned } : {}),
        ...(actual.length > 0 ? { actual } : {}),
      });
    }

    return {
      from: week.from,
      to: week.to,
      actualLoad,
      plannedTotalLoad,
      previousWeekLoad: args.recentLoad.previousWeekLoad ?? 0,
      unscoredDurationMinutes,
      unscoredActivityCount,
      days,
    };
  }

  private buildWeeklyLoadsLast4w(
    anchorDate: string,
    rows: Array<{ date: Date; dailyValue: number }>,
    calendarWeekStart: CalendarWeekStart,
  ): PlanExecutionWeeklyLoadEntry[] {
    return [-4, -3, -2, -1].map((weekOffset) => {
      const range = calendarWeekRange(
        anchorDate,
        calendarWeekStart,
        weekOffset,
      );
      const load = rows.reduce((sum, row) => {
        const ymd = ymdFromDate(row.date);
        if (!ymd || ymd < range.from || ymd > range.to) return sum;
        return sum + (Number.isFinite(row.dailyValue) ? row.dailyValue : 0);
      }, 0);
      return {
        from: range.from,
        to: range.to,
        load: Math.round(load),
      };
    });
  }

  private buildPmcSnapshot(
    anchorDate: string,
    latestPmc: { CTL: number; ATL: number; TSB: number } | null,
    rows: Array<{
      date: Date;
      dailyValue: number;
      CTL?: number;
      ATL?: number;
      TSB?: number;
    }>,
  ): PlanExecutionPmcSnapshot {
    const ctl = roundNumber(latestPmc?.CTL, 1);
    const atl = roundNumber(latestPmc?.ATL, 1);
    const tsb = roundNumber(latestPmc?.TSB, 1);

    const target7dAgo = addDaysYmd(anchorDate, -7);
    const min7dWindow = addDaysYmd(anchorDate, -9);
    const ctl7dRow = rows
      .filter((row) => {
        const ymd = ymdFromDate(row.date);
        return (
          Boolean(ymd && ymd <= target7dAgo && ymd >= min7dWindow) &&
          typeof row.CTL === 'number' &&
          Number.isFinite(row.CTL)
        );
      })
      .sort((a, b) => a.date.getTime() - b.date.getTime())
      .at(-1);
    const ctlRamp7d =
      latestPmc?.CTL != null &&
      Number.isFinite(latestPmc.CTL) &&
      typeof ctl7dRow?.CTL === 'number'
        ? roundNumber(latestPmc.CTL - ctl7dRow.CTL, 1)
        : null;

    const scoredDays = rows.filter(
      (row) => Number.isFinite(row.dailyValue) && row.dailyValue > 0,
    ).length;
    const dataMaturity = classifyPmcDataMaturity({ ctl, scoredDays });
    const acwr = computeReliableAcRatio({
      atl,
      ctl,
      scoredDays,
      dataMaturity,
    }).acRatio;

    return {
      ctl,
      atl,
      tsb,
      acwr,
      ctlRamp7d,
      dataMaturity,
    };
  }

  /**
   * 锚点附近的负荷切片：CTL/ATL/TSB、本周/上周总量、近 7 日曲线、近 14 日休息天数。
   * 休息日：近 14 天里 dailyValue < 10 的天数。
   */
  private buildRecentLoad(
    anchorDate: string,
    latestPmc: { CTL: number; ATL: number; TSB: number } | null,
    rows: Array<{ date: Date; dailyValue: number }>,
    calendarWeekStart: CalendarWeekStart,
  ): PlanExecutionContext['recentLoad'] {
    const week = this.weekLoad(anchorDate, rows, calendarWeekStart);
    const dailyLoadLast7d = this.dailyLoadLast7d(anchorDate, rows);
    const activeDays = rows
      .filter((row) => this.dayDiff(ymdFromDate(row.date), anchorDate) <= 13)
      .filter((row) => row.dailyValue >= 10).length;
    return {
      ctl: roundNumber(latestPmc?.CTL),
      atl: roundNumber(latestPmc?.ATL),
      tsb: roundNumber(latestPmc?.TSB),
      currentWeekLoad: week.current,
      previousWeekLoad: week.previous,
      week: calendarWeekContext(anchorDate, calendarWeekStart),
      rolling7DayLoad:
        Math.round(
          dailyLoadLast7d.reduce((sum, value) => sum + value, 0) * 10,
        ) / 10,
      loadUnit: 'recorded_load_points',
      ...(week.changePercent !== undefined
        ? { weekToDateLoadChangePercent: week.changePercent }
        : {}),
      dailyLoadLast7d,
      restDaysLast14d: Math.max(0, 14 - activeDays),
    };
  }

  /** Calendar-week loads use the account boundary; PMC rows remain UTC civil-date keys. */
  private weekLoad(
    anchorDate: string,
    rows: Array<{ date: Date; dailyValue: number }>,
    calendarWeekStart: CalendarWeekStart,
  ): { current: number; previous: number; changePercent?: number } {
    const anchor = scheduledDateFromCalendar(anchorDate);
    const currentRange = calendarWeekRange(anchorDate, calendarWeekStart);
    const previousRange = calendarWeekRange(anchorDate, calendarWeekStart, -1);
    const currentStart = scheduledDateFromCalendar(currentRange.from);
    const currentEnd = scheduledDateFromCalendar(currentRange.to);
    const day = this.dayDiff(currentRange.from, anchorDate) + 1;
    const previousStart = scheduledDateFromCalendar(previousRange.from);
    const previousEnd = scheduledDateFromCalendar(previousRange.to);
    const previousCutoff = new Date(anchor.getTime());
    previousCutoff.setUTCDate(previousCutoff.getUTCDate() - 7);
    let current = 0;
    let previous = 0;
    let currentToDate = 0;
    let previousToDate = 0;
    const coveredDates = new Set<string>();
    for (const row of rows) {
      const value = Number.isFinite(row.dailyValue) ? row.dailyValue : 0;
      const inCurrentWeek = row.date >= currentStart && row.date <= currentEnd;
      const inPreviousWeek =
        row.date >= previousStart && row.date <= previousEnd;
      if (inCurrentWeek) current += value;
      if (inPreviousWeek) {
        previous += value;
      }
      if (!Number.isFinite(row.dailyValue) || row.dailyValue < 0) continue;
      if (inCurrentWeek && row.date < anchor) {
        currentToDate += value;
        coveredDates.add(ymdFromDate(row.date));
      } else if (inPreviousWeek && row.date < previousCutoff) {
        previousToDate += value;
        coveredDates.add(ymdFromDate(row.date));
      }
    }
    return {
      current: Math.round(current),
      previous: Math.round(previous),
      ...(coveredDates.size === (day - 1) * 2 && previousToDate > 0
        ? {
            changePercent:
              ((currentToDate - previousToDate) / previousToDate) * 100,
          }
        : {}),
    };
  }

  /** 锚点往前 7 天的日负荷，最旧在前。缺日补 0，长度固定为 7。 */
  private dailyLoadLast7d(
    anchorDate: string,
    rows: Array<{ date: Date; dailyValue: number }>,
  ): number[] {
    const anchor = scheduledDateFromCalendar(anchorDate);
    return Array.from({ length: 7 }).map((_, index) => {
      const date = new Date(anchor.getTime());
      date.setUTCDate(date.getUTCDate() - (6 - index));
      const ymd = ymdFromDate(date);
      const row = rows.find((item) => ymdFromDate(item.date) === ymd);
      return row ? Math.round(row.dailyValue * 10) / 10 : 0;
    });
  }

  /**
   * `toYmd - fromYmd` 的天数。from 缺失返回 Infinity，让「是否落在近 N 天」的过滤直接失败。
   */
  private dayDiff(fromYmd: string | null, toYmd: string): number {
    if (!fromYmd) return Number.POSITIVE_INFINITY;
    const from = scheduledDateFromCalendar(fromYmd);
    const to = scheduledDateFromCalendar(toYmd);
    return Math.round((to.getTime() - from.getTime()) / 86_400_000);
  }

  /** 当天有没有课、课有没有完成、有没有计划外活动。 */
  private resolveCompletionState(args: {
    hasPlan: boolean;
    notGenerated?: boolean;
    workouts: PlanExecutionWorkout[];
    linkedActivities: PlanExecutionActivity[];
    unlinkedActivities: PlanExecutionActivity[];
  }): PlanExecutionCompletionState {
    if (!args.hasPlan) return 'NO_PLAN';
    if (args.workouts.length === 0) {
      if (args.notGenerated) return 'NOT_GENERATED';
      return args.unlinkedActivities.length > 0 ? 'EXTRA_ACTIVITY' : 'REST_DAY';
    }
    const doneCount = args.workouts.filter(
      (workout) => workout.status === 'DONE',
    ).length;
    if (doneCount >= args.workouts.length) return 'COMPLETED';
    if (doneCount > 0 || args.linkedActivities.length > 0) return 'PARTIAL';
    return 'PLANNED';
  }

  /** 进入 factHash 的字段。recentEvents 只取 seq/type/时间，避免 payload 噪音导致哈希乱跳。 */
  private factHashInput(
    context: Omit<PlanExecutionContext, 'factHash'>,
  ): unknown {
    return {
      contextId: context.contextId,
      contextHeadEventSeq: context.contextHeadEventSeq,
      anchor: {
        anchorDate: context.anchor.anchorDate,
        timezone: context.anchor.timezone,
        planId: context.anchor.planId,
        planWorkoutId: context.anchor.planWorkoutId,
        activityId: context.anchor.activityId,
      },
      plan: context.plan,
      workoutMatching: context.workoutMatching,
      day: context.day,
      tomorrow: context.tomorrow,
      currentWorkout: context.currentWorkout,
      linkedActivity: context.linkedActivity,
      nextWorkouts: context.nextWorkouts,
      recentLoad: context.recentLoad,
      currentMonth: context.currentMonth,
      currentWeek: context.currentWeek,
      weeklyLoadsLast4w: context.weeklyLoadsLast4w,
      pmcSnapshot: context.pmcSnapshot,
      ...(context.scheduleAdherence
        ? { scheduleAdherence: context.scheduleAdherence }
        : {}),
      recentEvents: context.recentEvents.map((event) => ({
        seq: event.seq,
        type: event.type,
        occurredAt: event.occurredAt,
      })),
      competitionContext: {
        status: context.competitionContext.status,
        assessmentId: context.competitionContext.assessmentId,
        inputHash: context.competitionContext.inputHash,
        upcomingEvents: context.competitionContext.upcomingEvents,
        recentEvents: context.competitionContext.recentEvents,
        activeInfluences: context.competitionContext.activeInfluences,
        combinedConflicts: context.competitionContext.combinedConflicts,
      },
    };
  }
}
