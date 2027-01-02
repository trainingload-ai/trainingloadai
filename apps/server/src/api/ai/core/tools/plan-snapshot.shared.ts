import dayjs = require('dayjs');
import {
  resolveScheduleRulesAtDate,
  type ScheduleRulePeriod,
} from '@shared/plan-calendar';

import {
  normalizeWorkoutOrigin,
  type WorkoutOrigin,
} from '@/api/plan/application/plan-workout-mutability.policy';

export type PlanWorkoutSummary = {
  id: string;
  revision: number;
  origin: WorkoutOrigin;
  sourceProvider?: string | null;
  weekIndex: number;
  dayIndex: number;
  dayOffset: number;
  sessionIndex: number;
  scheduledDate: string | null;
  sportType: string;
  sportDefinitionCode?: string | null;
  name?: string | null;
  text: string;
  notes?: string | null;
  structureKind?: string | null;
  dslVersion?: number | null;
  structure?: unknown;
  summary?: unknown;
  blocks?: unknown;
  plannedDurationSeconds?: number | null;
  plannedSessionRpe?: number | null;
  estimatedLoad?: number | null;
  status: string;
  linkedActivityCount: number;
  hasPrimaryLink: boolean;
};

export type PlanSnapshotToolOutput = {
  pendingCalendarAdjustments?: Array<{
    id: string;
    versionId: string;
    state: string;
    range?: { from: string; to: string };
    workoutsTotalCount?: number;
    workoutsReturnedCount?: number;
    workoutsTruncated?: boolean;
    workouts: Array<{ name: string; from?: string | null; to?: string | null }>;
  }>;
  pendingCalendarAdjustmentsMeta?: {
    totalCount: number;
    returnedCount: number;
    truncated: boolean;
    hasMore: boolean;
  };
  asOf: string;
  plan: null | {
    id: string;
    title: string;
    description?: string | null;
    goal?: string | null;
    sourceType: string;
    status: string;
    periodWeeks: number | null;
    planningMode?: 'FIXED' | 'ROLLING';
    generatedThrough?: string | null;
    generationCoverage?: unknown;
    workoutWindow?: { from: string; through: string; bounded: boolean };
    generationMetadata?: unknown;
    scheduleRules?: {
      asOf: string;
      effective: ReturnType<typeof resolveScheduleRulesAtDate>;
      latestConfirmed: {
        scheduleConstraints: unknown;
        qualityContract: unknown;
      };
    };
    startDate: string | null;
    endDate: string | null;
    currentWeekIndex: number | null;
    currentDayIndex: number | null;
    workoutCount: number;
    completedWorkoutCount: number;
    cycleReview?: {
      adherenceScore: number | null;
      progressLabel: string | null;
      keyDrivers: unknown;
      riskFlags: unknown;
      nextCycleSuggestion: unknown;
      markdown: string | null;
    } | null;
  };
  today: {
    date: string;
    weekIndex: number | null;
    dayIndex: number | null;
    workouts: PlanWorkoutSummary[];
  };
  tomorrow: {
    date: string;
    weekIndex: number | null;
    dayIndex: number | null;
    workouts: PlanWorkoutSummary[];
  };
  currentWeek: {
    weekIndex: number | null;
    workouts: PlanWorkoutSummary[];
    summary: {
      workoutCount: number;
      completedCount: number;
      skippedCount: number;
      movedCount: number;
      plannedCount: number;
    };
  };
  relatedCalendar?: {
    from: string;
    to: string;
    total: number;
    offset: number;
    returned: number;
    hasMore: boolean;
    nextOffset: number | null;
    workouts: unknown[];
  };
  allWorkouts?: PlanWorkoutSummary[];
  scheduleRulePeriods?: ScheduleRulePeriod[];
  scheduleRuleInventory?: {
    total: number;
    offset: number;
    returned: number;
    hasMore: boolean;
    nextOffset: number | null;
  };
  workoutInventory?: {
    total: number;
    offset: number;
    returned: number;
    hasMore: boolean;
    nextOffset: number | null;
  };
};

function parseYmdUtcMs(ymd: string): number | null {
  const match = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  return check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
    ? ms
    : null;
}

export function normalizePlanDate(value?: Date | string | null) {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isFinite(value.getTime())
      ? value.toISOString().slice(0, 10)
      : null;
  }
  const trimmed = String(value).trim();
  const direct = trimmed.match(/^(\d{4}-\d{2}-\d{2})(?:$|T|\s)/);
  if (direct && parseYmdUtcMs(direct[1]) != null) {
    return direct[1];
  }
  const date = dayjs(trimmed);
  if (!date.isValid()) return null;
  return date.format('YYYY-MM-DD');
}

export function planDayOffsetToWeekDay(dayOffset: number) {
  return {
    weekIndex: Math.floor(dayOffset / 7) + 1,
    dayIndex: (dayOffset % 7) + 1,
  };
}

export type PlanSnapshotWorkoutRow = {
  id: string;
  revision?: number;
  origin?: WorkoutOrigin | string | null;
  sourceProvider?: string | null;
  dayOffset?: number | null;
  sessionIndex?: number | null;
  scheduledDate?: Date | string | null;
  sportType?: string | null;
  sportDefinitionCode?: string | null;
  name?: string | null;
  text?: string | null;
  notes?: string | null;
  structureKind?: string | null;
  dslVersion?: number | null;
  structure?: unknown;
  summary?: unknown;
  blocks?: unknown;
  plannedDurationSeconds?: number | null;
  plannedSessionRpe?: number | null;
  estimatedLoad?: number | null;
  status?: string | null;
  links?: unknown[] | null;
};

export type PlanSnapshotPlanRow = {
  id: string;
  generationMetadata?: unknown;
  title: string;
  description?: string | null;
  goal?: string | null;
  sourceType: string;
  status: string;
  planningMode?: 'FIXED' | 'ROLLING';
  generatedThrough?: Date | string | null;
  generationCoverage?: unknown;
  workoutWindow?: { from: string; through: string; bounded: boolean };
  periodWeeks?: number | null;
  startDate?: Date | string | null;
  endDate?: Date | string | null;
  currentWeekIndex?: number | null;
  currentDayIndex?: number | null;
  workouts?: PlanSnapshotWorkoutRow[] | null;
  coachSummary?: {
    adherenceScore?: number | null;
    progressLabel?: string | null;
    keyDrivers?: unknown;
    riskFlags?: unknown;
    nextCycleSuggestion?: unknown;
    markdown?: string | null;
  } | null;
};

function activePrimaryLinks(links?: unknown[] | null) {
  if (!Array.isArray(links)) return [];
  return links.filter((item) => {
    if (!item || typeof item !== 'object') return false;
    const rec = item as { role?: unknown; unlinkedAt?: unknown };
    return (
      rec.unlinkedAt == null &&
      (rec.role === 'PRIMARY' || rec.role === undefined)
    );
  });
}

export function summarizePlanWorkoutRow(
  row: PlanSnapshotWorkoutRow,
): PlanWorkoutSummary {
  const { weekIndex, dayIndex } = planDayOffsetToWeekDay(row.dayOffset ?? 0);
  const activeLinks = Array.isArray(row.links)
    ? row.links.filter(
        (item) =>
          !item ||
          typeof item !== 'object' ||
          (item as { unlinkedAt?: unknown }).unlinkedAt == null,
      )
    : [];
  return {
    id: row.id,
    revision: row.revision ?? 1,
    origin: normalizeWorkoutOrigin(row.origin),
    ...(row.sourceProvider ? { sourceProvider: row.sourceProvider } : {}),
    weekIndex,
    dayIndex,
    dayOffset: row.dayOffset ?? 0,
    sessionIndex: row.sessionIndex ?? 1,
    scheduledDate: normalizePlanDate(row.scheduledDate),
    sportType: String(row.sportType ?? ''),
    sportDefinitionCode: row.sportDefinitionCode ?? null,
    name: row.name ?? null,
    text: typeof row.text === 'string' ? row.text : '',
    notes: row.notes ?? null,
    structureKind: row.structureKind ?? null,
    dslVersion: typeof row.dslVersion === 'number' ? row.dslVersion : null,
    structure: row.structure ?? null,
    summary: row.summary ?? null,
    blocks: row.blocks ?? null,
    plannedDurationSeconds:
      typeof row.plannedDurationSeconds === 'number'
        ? row.plannedDurationSeconds
        : null,
    plannedSessionRpe:
      typeof row.plannedSessionRpe === 'number' ? row.plannedSessionRpe : null,
    estimatedLoad:
      typeof row.estimatedLoad === 'number' ? row.estimatedLoad : null,
    status: String(row.status ?? ''),
    linkedActivityCount: activeLinks.length,
    hasPrimaryLink: activePrimaryLinks(row.links).length > 0,
  };
}

export function getPlanAnchorDayIndex(
  plan: Pick<PlanSnapshotPlanRow, 'startDate' | 'periodWeeks' | 'planningMode'>,
  date: dayjs.Dayjs | string,
) {
  if (
    !plan?.startDate ||
    (plan.planningMode !== 'ROLLING' && !plan?.periodWeeks)
  ) {
    return { weekIndex: null, dayIndex: null, dayOffset: null };
  }

  const startYmd = normalizePlanDate(plan.startDate);
  const targetYmd =
    typeof date === 'string'
      ? normalizePlanDate(date)
      : date.format('YYYY-MM-DD');
  const startMs = startYmd ? parseYmdUtcMs(startYmd) : null;
  const targetMs = targetYmd ? parseYmdUtcMs(targetYmd) : null;
  if (startMs == null || targetMs == null) {
    return { weekIndex: null, dayIndex: null, dayOffset: null };
  }
  const diff = Math.round((targetMs - startMs) / 86_400_000);
  const maxOffset = (plan.periodWeeks ?? 0) * 7 - 1;
  if (diff < 0 || (plan.planningMode !== 'ROLLING' && diff > maxOffset)) {
    return { weekIndex: null, dayIndex: null, dayOffset: null };
  }

  return {
    ...planDayOffsetToWeekDay(diff),
    dayOffset: diff,
  };
}

function isCompletedWithPrimaryEvidence(w: PlanWorkoutSummary): boolean {
  return w.status === 'DONE' && w.hasPrimaryLink;
}

/** 将 Prisma plan + workouts 转为 plan.active / plan.by_id 共用结构 */
export function buildPlanSnapshotFromRow(
  plan: PlanSnapshotPlanRow,
  input: { includeAllWorkouts?: boolean },
  anchor: dayjs.Dayjs,
  tomorrow: dayjs.Dayjs,
): PlanSnapshotToolOutput {
  const asOfDate = anchor.format('YYYY-MM-DD');
  const tomorrowDate = tomorrow.format('YYYY-MM-DD');

  const workouts = Array.isArray(plan.workouts)
    ? plan.workouts.map(summarizePlanWorkoutRow)
    : [];
  const activeWorkouts = workouts.filter((w) => w.status !== 'MOVED');
  const todayIndex = getPlanAnchorDayIndex(plan, asOfDate);
  const tomorrowIndex = getPlanAnchorDayIndex(plan, tomorrowDate);
  const currentWeekIndex =
    todayIndex.weekIndex ?? plan.currentWeekIndex ?? null;
  const currentWeekWorkouts = currentWeekIndex
    ? workouts.filter((item) => item.weekIndex === currentWeekIndex)
    : [];
  const currentWeekActiveWorkouts = currentWeekWorkouts.filter(
    (w) => w.status !== 'MOVED',
  );
  const summary = {
    workoutCount: currentWeekActiveWorkouts.length,
    completedCount: currentWeekActiveWorkouts.filter(
      isCompletedWithPrimaryEvidence,
    ).length,
    skippedCount: currentWeekActiveWorkouts.filter(
      (w) => w.status === 'SKIPPED',
    ).length,
    movedCount: currentWeekWorkouts.filter((w) => w.status === 'MOVED').length,
    plannedCount: currentWeekActiveWorkouts.filter(
      (w) => w.status === 'PLANNED',
    ).length,
  };
  const metadata = (plan.generationMetadata ?? {}) as Record<string, unknown>;
  const matchWorkoutsForDay = (
    targetYmd: string,
    fallbackDayOffset: number | null,
  ) =>
    activeWorkouts.filter((item) =>
      item.scheduledDate != null
        ? item.scheduledDate === targetYmd
        : fallbackDayOffset != null && item.dayOffset === fallbackDayOffset,
    );

  return {
    asOf: asOfDate,
    plan: {
      id: plan.id,
      title: plan.title,
      generationMetadata: plan.generationMetadata,
      scheduleRules: {
        asOf: asOfDate,
        effective: resolveScheduleRulesAtDate(metadata, asOfDate),
        latestConfirmed: {
          scheduleConstraints: metadata.scheduleConstraints ?? null,
          qualityContract: metadata.qualityContract ?? null,
        },
      },
      description: plan.description ?? null,
      goal: plan.goal ?? null,
      sourceType: plan.sourceType,
      status: plan.status,
      planningMode: plan.planningMode ?? 'FIXED',
      generatedThrough: normalizePlanDate(plan.generatedThrough),
      generationCoverage: plan.generationCoverage ?? null,
      ...(plan.workoutWindow ? { workoutWindow: plan.workoutWindow } : {}),
      periodWeeks: plan.periodWeeks,
      startDate: normalizePlanDate(plan.startDate),
      endDate: normalizePlanDate(plan.endDate),
      currentWeekIndex,
      currentDayIndex: todayIndex.dayIndex ?? plan.currentDayIndex ?? null,
      workoutCount: activeWorkouts.length,
      completedWorkoutCount: activeWorkouts.filter(
        isCompletedWithPrimaryEvidence,
      ).length,
      cycleReview: plan.coachSummary
        ? {
            adherenceScore: plan.coachSummary.adherenceScore ?? null,
            progressLabel: plan.coachSummary.progressLabel ?? null,
            keyDrivers: plan.coachSummary.keyDrivers ?? null,
            riskFlags: plan.coachSummary.riskFlags ?? null,
            nextCycleSuggestion: plan.coachSummary.nextCycleSuggestion ?? null,
            markdown: plan.coachSummary.markdown ?? null,
          }
        : null,
    },
    today: {
      date: asOfDate,
      weekIndex: todayIndex.weekIndex,
      dayIndex: todayIndex.dayIndex,
      workouts: matchWorkoutsForDay(asOfDate, todayIndex.dayOffset),
    },
    tomorrow: {
      date: tomorrowDate,
      weekIndex: tomorrowIndex.weekIndex,
      dayIndex: tomorrowIndex.dayIndex,
      workouts: matchWorkoutsForDay(tomorrowDate, tomorrowIndex.dayOffset),
    },
    currentWeek: {
      weekIndex: currentWeekIndex,
      workouts: currentWeekActiveWorkouts,
      summary,
    },
    ...(input.includeAllWorkouts ? { allWorkouts: workouts } : {}),
  };
}

/** Keep model evidence current; the latest confirmed version can intentionally start later. */
export function planSnapshotModelPlan(plan: PlanSnapshotToolOutput['plan']) {
  if (!plan) return null;
  const metadata = (plan.generationMetadata ?? {}) as Record<string, unknown>;
  const {
    scheduleConstraintHistory: _history,
    qualityContractTransition: _transition,
    ...rest
  } = metadata;
  return {
    ...plan,
    generationMetadata: {
      ...rest,
      scheduleConstraints: plan.scheduleRules?.effective.constraints ?? null,
      qualityContract: plan.scheduleRules?.effective.qualityContract ?? null,
    },
  };
}

export function emptyPlanSnapshotOutput(
  anchor: dayjs.Dayjs,
  tomorrow: dayjs.Dayjs,
): PlanSnapshotToolOutput {
  const asOfDate = anchor.format('YYYY-MM-DD');
  const tomorrowDate = tomorrow.format('YYYY-MM-DD');
  return {
    asOf: asOfDate,
    plan: null,
    today: {
      date: asOfDate,
      weekIndex: null,
      dayIndex: null,
      workouts: [],
    },
    tomorrow: {
      date: tomorrowDate,
      weekIndex: null,
      dayIndex: null,
      workouts: [],
    },
    currentWeek: {
      weekIndex: null,
      workouts: [],
      summary: {
        workoutCount: 0,
        completedCount: 0,
        skippedCount: 0,
        movedCount: 0,
        plannedCount: 0,
      },
    },
  };
}
