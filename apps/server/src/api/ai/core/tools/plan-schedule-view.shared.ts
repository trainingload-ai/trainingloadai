import dayjs = require('dayjs');
import {
  addCalendarDays,
  parseScheduleConstraints,
} from '@shared/plan-calendar';
import type {
  CalendarDateContext,
  CalendarWorkingDraft,
  CalendarWorkingEdit,
} from '@shared/plan-calendar-draft';
import {
  normalizeWorkoutOrigin,
  workoutImmutabilityReason,
} from '@/api/plan/application/plan-workout-mutability.policy';
import type { AiToolContext } from '../tool.types';
import {
  getPlanAnchorDayIndex,
  normalizePlanDate,
  summarizePlanWorkoutRow,
  type PlanWorkoutSummary,
} from './plan-snapshot.shared';
import {
  dayOfWeekLabel,
  relativeDayAnchor,
  resolveWorkoutExecutionState,
} from '../calendar-facts.util';

export type ProjectedWorkoutState =
  | 'PUBLISHED'
  | 'PENDING_ADD'
  | 'PENDING_UPDATE'
  | 'PENDING_DELETE';

export type ProjectedScheduleWorkout = PlanWorkoutSummary & {
  state: ProjectedWorkoutState;
  workoutId: string | null;
  draftItemId?: string;
  candidateKey?: string;
  mutable: boolean;
  date: string | null;
  originalDate?: string | null;
  targetDate?: string | null;
  durationMinutes: number | null;
};

export type ProjectedScheduleRules = {
  fixedRestWeekdays?: Array<{ isoWeekday: number; dayOfWeek: string }>;
  unavailableDates?: string[];
  availableDateOverrides?: string[];
  maxTrainingDaysPerWeek?: number;
  maxDailyMinutes?: number;
  maxMinutesByIsoWeekday?: Record<string, number>;
};

export type UpcomingScheduledTestSummary = {
  date: string;
  dayOfWeek: string | null;
  dayOffset: number | null;
  relativeDay: string | null;
  sportType: string | null;
  name: string;
};

export type ProjectedScheduleSnapshot = {
  from: string;
  to: string;
  plan: null | {
    id: string;
    title: string;
    status: string;
    periodWeeks: number;
    startDate: string | null;
  };
  draft: null | {
    id: string;
    revision: number;
    stage: string;
    pendingCount: number;
  };
  scheduleRules?: ProjectedScheduleRules;
  workouts: ProjectedScheduleWorkout[];
  upcomingScheduledTests?: UpcomingScheduledTestSummary[];
  dayMarkers: CalendarDateContext['markers'];
  competitions: CalendarDateContext['competitions'];
  calendarContext?: CalendarDateContext;
};

const UPCOMING_SCHEDULED_TEST_RE =
  /\b(?:ramp|threshold|ftp|lthr|vo2|css|time\s*trial|assessment|test)\b|测试|阈值测|坡道/i;

/**
 * Surfaces upcoming scheduled test/assessment workouts in the active plan beyond
 * the current schedule window (up to 60 days ahead) with zero extra DB queries.
 */
export function extractUpcomingScheduledTests(args: {
  published: PlanWorkoutSummary[];
  startDate: string | null;
  afterYmd: string;
  todayYmd: string;
  horizonDays?: number;
  limit?: number;
}): UpcomingScheduledTestSummary[] {
  const horizon = addCalendarDays(args.todayYmd, args.horizonDays ?? 60);
  const limit = args.limit ?? 3;
  const rows: UpcomingScheduledTestSummary[] = [];
  for (const w of args.published) {
    if (String(w.status ?? '').toUpperCase() !== 'PLANNED') continue;
    const date =
      normalizePlanDate(w.scheduledDate) ??
      (args.startDate && Number.isInteger(w.dayOffset)
        ? addCalendarDays(args.startDate, w.dayOffset!)
        : null);
    if (!date || date <= args.afterYmd || date > horizon) continue;
    const label = `${w.name ?? ''} ${w.notes ?? ''}`.trim();
    if (!label || !UPCOMING_SCHEDULED_TEST_RE.test(label)) continue;
    const anchor = relativeDayAnchor(date, args.todayYmd);
    rows.push({
      date,
      dayOfWeek: dayOfWeekLabel(date).dayOfWeek,
      dayOffset: anchor?.dayOffset ?? null,
      relativeDay: anchor?.relativeDay ?? null,
      sportType: w.sportType ?? null,
      name: w.name ?? label,
    });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date));
  return rows.slice(0, limit);
}

const ISO_WEEKDAY_NAMES: Record<number, string> = {
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
  7: 'Sunday',
};

function safeParseScheduleConstraints(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  try {
    return parseScheduleConstraints(raw);
  } catch {
    const record = raw as Record<string, unknown>;
    const fixedRestWeekdays = Array.isArray(record.fixedRestWeekdays)
      ? record.fixedRestWeekdays.filter(
          (d): d is number => Number.isInteger(d) && d >= 1 && d <= 7,
        )
      : [];
    const unavailableDates = Array.isArray(record.unavailableDates)
      ? record.unavailableDates.filter((d): d is string => typeof d === 'string')
      : [];
    const availableDateOverrides = Array.isArray(record.availableDateOverrides)
      ? record.availableDateOverrides.filter(
          (d): d is string => typeof d === 'string',
        )
      : [];
    if (
      !fixedRestWeekdays.length &&
      !unavailableDates.length &&
      !availableDateOverrides.length
    ) {
      return undefined;
    }
    return {
      fixedRestWeekdays,
      unavailableDates,
      availableDateOverrides,
    };
  }
}

function extractProjectedScheduleRules(args: {
  generationMetadata?: unknown;
  draft?: CalendarWorkingDraft | null;
}): ProjectedScheduleRules | undefined {
  const metadata =
    args.generationMetadata && typeof args.generationMetadata === 'object'
      ? (args.generationMetadata as Record<string, unknown>)
      : null;
  const constraints =
    args.draft?.rules?.scheduleConstraints ??
    safeParseScheduleConstraints(metadata?.scheduleConstraints);
  const rawQuality =
    metadata?.qualityContract && typeof metadata.qualityContract === 'object'
      ? (metadata.qualityContract as Record<string, unknown>)
      : null;

  const fixedRestWeekdays = (constraints?.fixedRestWeekdays ?? [])
    .filter((day): day is number => Number.isInteger(day) && day >= 1 && day <= 7)
    .sort((a, b) => a - b)
    .map((isoWeekday) => ({
      isoWeekday,
      dayOfWeek: ISO_WEEKDAY_NAMES[isoWeekday] ?? `Day ${isoWeekday}`,
    }));
  const unavailableDates = [...(constraints?.unavailableDates ?? [])].sort();
  const availableDateOverrides = [
    ...(constraints?.availableDateOverrides ?? []),
  ].sort();
  const maxTrainingDaysPerWeek =
    typeof rawQuality?.maxTrainingDaysPerWeek === 'number' &&
    Number.isFinite(rawQuality.maxTrainingDaysPerWeek)
      ? Math.trunc(rawQuality.maxTrainingDaysPerWeek)
      : undefined;
  const maxDailyMinutes =
    typeof rawQuality?.maxDailyMinutes === 'number' &&
    Number.isFinite(rawQuality.maxDailyMinutes)
      ? Math.trunc(rawQuality.maxDailyMinutes)
      : undefined;
  const rawByDay =
    rawQuality?.maxMinutesByIsoWeekday &&
    typeof rawQuality.maxMinutesByIsoWeekday === 'object'
      ? (rawQuality.maxMinutesByIsoWeekday as Record<string, unknown>)
      : null;
  const maxMinutesByIsoWeekday: Record<string, number> = {};
  if (rawByDay) {
    for (const [k, v] of Object.entries(rawByDay)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        maxMinutesByIsoWeekday[k] = Math.trunc(v);
      }
    }
  }

  const rules: ProjectedScheduleRules = {
    ...(fixedRestWeekdays.length ? { fixedRestWeekdays } : {}),
    ...(unavailableDates.length ? { unavailableDates } : {}),
    ...(availableDateOverrides.length ? { availableDateOverrides } : {}),
    ...(maxTrainingDaysPerWeek != null ? { maxTrainingDaysPerWeek } : {}),
    ...(maxDailyMinutes != null ? { maxDailyMinutes } : {}),
    ...(Object.keys(maxMinutesByIsoWeekday).length
      ? { maxMinutesByIsoWeekday }
      : {}),
  };
  return Object.keys(rules).length > 0 ? rules : undefined;
}

type DraftWorkoutPreviewLike = {
  name?: string | null;
  sportType?: string | null;
  notes?: string | null;
  text?: string | null;
  scheduledDate?: string | null;
  structureKind?: string | null;
  dslVersion?: number | null;
  structure?: unknown;
  summary?: { durationSeconds?: number | null } | null;
  plannedDurationSeconds?: number | null;
  plannedSessionRpe?: number | null;
  estimatedLoad?: number | null;
};

export function extractDurationMinutes(input: {
  plannedDurationSeconds?: number | null;
  summary?: unknown;
}): number | null {
  if (
    typeof input.plannedDurationSeconds === 'number' &&
    Number.isFinite(input.plannedDurationSeconds) &&
    input.plannedDurationSeconds > 0
  ) {
    return Math.round(input.plannedDurationSeconds / 60);
  }
  const summary = input.summary as { durationSeconds?: unknown } | null | undefined;
  if (
    summary &&
    typeof summary.durationSeconds === 'number' &&
    Number.isFinite(summary.durationSeconds) &&
    summary.durationSeconds > 0
  ) {
    return Math.round(summary.durationSeconds / 60);
  }
  return null;
}

function enumerateDateRange(from: string, to: string, maxDays = 62): string[] {
  if (from > to) return [from];
  const dates: string[] = [];
  let cursor = from;
  while (cursor <= to && dates.length < maxDays) {
    dates.push(cursor);
    cursor = addCalendarDays(cursor, 1);
  }
  if (dates.at(-1) !== to) dates.push(to);
  return dates;
}

function activeDraftOrNull(
  draft: CalendarWorkingDraft | null | undefined,
): CalendarWorkingDraft | null {
  if (!draft) return null;
  if (['APPLIED', 'DISCARDED'].includes(draft.stage)) return null;
  if (draft.edits.length === 0 && !draft.operation) return null;
  return draft;
}

export function buildProjectedScheduleWorkouts(args: {
  plan: {
    status: string;
    startDate: string | null;
    periodWeeks?: number | null;
    planningMode?: 'FIXED' | 'ROLLING';
  };
  published: PlanWorkoutSummary[];
  draft: CalendarWorkingDraft | null;
  from: string;
  to: string;
  todayYmd: string;
}): ProjectedScheduleWorkout[] {
  const { plan, published, draft, from, to, todayYmd } = args;
  const editByWorkoutId = new Map<string, CalendarWorkingEdit>();
  if (draft) {
    for (const edit of draft.edits) {
      if (edit.kind !== 'ADD') {
        editByWorkoutId.set(edit.workoutId, edit);
      }
    }
  }

  const results: ProjectedScheduleWorkout[] = [];
  const inRange = (date: string | null | undefined) =>
    Boolean(date && date >= from && date <= to);

  for (const summary of published) {
    const resolvedDate =
      summary.scheduledDate ??
      (plan.startDate ? addCalendarDays(plan.startDate, summary.dayOffset) : null);
    const edit = editByWorkoutId.get(summary.id);

    if (edit && (edit.kind === 'DELETE' || edit.kind === 'SKIP')) {
      if (inRange(resolvedDate)) {
        results.push({
          ...summary,
          state: 'PENDING_DELETE',
          workoutId: summary.id,
          mutable: true,
          date: resolvedDate,
          scheduledDate: resolvedDate,
          originalDate: resolvedDate,
          targetDate: null,
          durationMinutes: extractDurationMinutes(summary),
        });
      }
      continue;
    }

    if (edit && edit.kind === 'UPDATE') {
      const targetDate = edit.targetDate;
      if (inRange(targetDate) || inRange(resolvedDate)) {
        const after = draft?.afterWorkouts?.[summary.id] as
          | DraftWorkoutPreviewLike
          | undefined;
        const name = edit.workout?.name ?? after?.name ?? summary.name;
        const sportType =
          edit.workout?.sportType ?? after?.sportType ?? summary.sportType;
        const durationMinutes =
          extractDurationMinutes({
            plannedDurationSeconds: after?.plannedDurationSeconds,
            summary: after?.summary,
          }) ?? extractDurationMinutes(summary);
        results.push({
          ...summary,
          state: 'PENDING_UPDATE',
          workoutId: summary.id,
          mutable: true,
          date: targetDate,
          scheduledDate: targetDate,
          originalDate: resolvedDate,
          targetDate,
          name: name ?? null,
          sportType: String(sportType ?? ''),
          notes: edit.workout?.notes ?? after?.notes ?? summary.notes,
          text: after?.text ?? summary.text,
          summary: after?.summary ?? summary.summary,
          estimatedLoad:
            typeof after?.estimatedLoad === 'number' &&
            Number.isFinite(after.estimatedLoad)
              ? after.estimatedLoad
              : summary.estimatedLoad,
          durationMinutes,
        });
      }
      continue;
    }

    if (inRange(resolvedDate)) {
      const mutable = !workoutImmutabilityReason({
        planStatus: plan.status,
        workoutStatus: summary.status,
        scheduledDateYmd: resolvedDate,
        athleteTodayYmd: todayYmd,
        activeActivityLinkCount: summary.linkedActivityCount,
        workoutOrigin: summary.origin,
      });
      results.push({
        ...summary,
        state: 'PUBLISHED',
        workoutId: summary.id,
        mutable,
        date: resolvedDate,
        scheduledDate: resolvedDate,
        originalDate: resolvedDate,
        targetDate: null,
        durationMinutes: extractDurationMinutes(summary),
      });
    }
  }

  if (draft) {
    for (const edit of draft.edits) {
      if (edit.kind !== 'ADD' || !inRange(edit.targetDate)) continue;
      const after = draft.afterWorkouts?.[edit.candidateKey] as
        | DraftWorkoutPreviewLike
        | undefined;
      const idx = getPlanAnchorDayIndex(
        {
          startDate: plan.startDate,
          periodWeeks: plan.periodWeeks ?? null,
          planningMode: plan.planningMode,
        },
        dayjs(edit.targetDate).startOf('day'),
      );
      const durationMinutes = extractDurationMinutes({
        plannedDurationSeconds: after?.plannedDurationSeconds,
        summary: after?.summary,
      });
      results.push({
        id: edit.candidateKey,
        state: 'PENDING_ADD',
        workoutId: null,
        draftItemId: edit.candidateKey,
        candidateKey: edit.candidateKey,
        revision: 0,
        origin: 'TRAININGLOADAI',
        mutable: true,
        weekIndex: idx.weekIndex ?? 0,
        dayIndex: idx.dayIndex ?? 0,
        dayOffset: idx.dayOffset ?? 0,
        sessionIndex: 1,
        date: edit.targetDate,
        scheduledDate: edit.targetDate,
        originalDate: null,
        targetDate: edit.targetDate,
        sportType: String(edit.workout.sportType ?? after?.sportType ?? ''),
        sportDefinitionCode: edit.workout.sportDefinitionCode ?? null,
        name: edit.workout.name ?? after?.name ?? null,
        text: typeof after?.text === 'string' ? after.text : '',
        notes: edit.workout.notes ?? after?.notes ?? null,
        structureKind: after?.structureKind ?? edit.workout.definition?.kind ?? null,
        dslVersion: after?.dslVersion ?? 1,
        structure: after?.structure ?? null,
        summary: after?.summary ?? null,
        blocks: null,
        plannedDurationSeconds:
          typeof after?.plannedDurationSeconds === 'number'
            ? after.plannedDurationSeconds
            : typeof after?.summary?.durationSeconds === 'number'
              ? after.summary.durationSeconds
              : null,
        plannedSessionRpe:
          typeof after?.plannedSessionRpe === 'number'
            ? after.plannedSessionRpe
            : null,
        estimatedLoad:
          typeof after?.estimatedLoad === 'number' &&
          Number.isFinite(after.estimatedLoad)
            ? after.estimatedLoad
            : null,
        status: 'PENDING_ADD',
        linkedActivityCount: 0,
        hasPrimaryLink: false,
        durationMinutes,
      });
    }
  }

  const stateOrder: Record<ProjectedWorkoutState, number> = {
    PUBLISHED: 0,
    PENDING_UPDATE: 1,
    PENDING_DELETE: 2,
    PENDING_ADD: 3,
  };
  results.sort(
    (a, b) =>
      (a.date ?? '').localeCompare(b.date ?? '') ||
      a.sessionIndex - b.sessionIndex ||
      stateOrder[a.state] - stateOrder[b.state],
  );
  return results;
}

export async function loadProjectedSchedule(args: {
  ctx: AiToolContext;
  from: string;
  to: string;
  planId?: string;
  includePendingDraft?: boolean;
}): Promise<ProjectedScheduleSnapshot> {
  const { ctx, from, to } = args;
  const includePendingDraft = args.includePendingDraft !== false;
  const userId = ctx.session?.user?.id;
  const today = dayjs(ctx.currentTurnCalendar?.date).startOf('day');
  const todayYmd = (today.isValid() ? today : dayjs().startOf('day')).format(
    'YYYY-MM-DD',
  );
  const planIdRaw = String(args.planId ?? '').trim();

  const plan = await ctx.planQuery.findCoachPlanSnapshot({
    userId: userId!,
    ...(planIdRaw ? { planId: planIdRaw } : { status: 'ACTIVE' }),
    ...(planIdRaw ? {} : { orderBy: { activatedAt: 'desc' } }),
  });

  const dateList = enumerateDateRange(from, to);
  const calendarContext = await ctx.calendarDrafts?.dateContext?.(
    userId!,
    dateList,
  );
  const dayMarkers = (calendarContext?.markers ?? []).filter(
    (m) => m.date >= from && m.date <= to,
  );
  const competitions = (calendarContext?.competitions ?? []).filter(
    (c) => c.endDate >= from && c.startDate <= to,
  );

  if (!plan) {
    return {
      from,
      to,
      plan: null,
      draft: null,
      workouts: [],
      dayMarkers,
      competitions,
      calendarContext,
    };
  }

  const [detail, rawDraft] = await Promise.all([
    ctx.planService.getPlanDetail(userId!, plan.id),
    includePendingDraft
      ? (ctx.calendarDrafts?.current?.(userId!, plan.id) ??
        Promise.resolve(null))
      : Promise.resolve(null),
  ]);
  const activeDraft = includePendingDraft ? activeDraftOrNull(rawDraft) : null;
  const workoutsRaw = Array.isArray(detail.plan?.workouts)
    ? detail.plan.workouts
    : Array.isArray(plan.workouts)
      ? plan.workouts
      : [];
  const published = workoutsRaw.map(summarizePlanWorkoutRow);
  const startDate = normalizePlanDate(plan.startDate);
  const projected = buildProjectedScheduleWorkouts({
    plan: {
      status: String(plan.status ?? ''),
      startDate,
      periodWeeks: plan.periodWeeks ?? null,
      planningMode: plan.planningMode,
    },
    published,
    draft: activeDraft,
    from,
    to,
    todayYmd,
  });

  if (ctx.planLoadEstimator && userId) {
    const needsEstimateIndices: number[] = [];
    const itemsToEstimate: Array<{
      sportType: string;
      structureKind?: string | null;
      text?: string | null;
      durationSeconds?: number | null;
      plannedSessionRpe?: number | null;
    }> = [];
    for (let i = 0; i < projected.length; i += 1) {
      const w = projected[i];
      if (
        (w.state === 'PENDING_ADD' && w.estimatedLoad == null) ||
        (w.state === 'PENDING_UPDATE' &&
          w.estimatedLoad == null &&
          Boolean(w.text))
      ) {
        needsEstimateIndices.push(i);
        itemsToEstimate.push({
          sportType: w.sportType || 'UNKNOWN',
          structureKind: w.structureKind ?? 'ENDURANCE',
          text: w.text || null,
          durationSeconds:
            w.plannedDurationSeconds ??
            (w.durationMinutes != null ? w.durationMinutes * 60 : null),
          plannedSessionRpe: w.plannedSessionRpe,
        });
      }
    }
    if (itemsToEstimate.length > 0) {
      try {
        const estimates =
          await ctx.planLoadEstimator.estimateForViewerWorkouts(
            userId,
            itemsToEstimate,
          );
        for (let idx = 0; idx < needsEstimateIndices.length; idx += 1) {
          const estimate = estimates[idx];
          if (
            typeof estimate?.estimatedLoad === 'number' &&
            Number.isFinite(estimate.estimatedLoad)
          ) {
            projected[needsEstimateIndices[idx]].estimatedLoad =
              Math.round(estimate.estimatedLoad * 10) / 10;
          }
        }
      } catch {
        // Best-effort load estimation should not block reading the schedule.
      }
    }
  }

  const scheduleRules = extractProjectedScheduleRules({
    generationMetadata:
      (detail.plan as { generationMetadata?: unknown } | undefined)
        ?.generationMetadata ??
      (plan as { generationMetadata?: unknown }).generationMetadata,
    draft: activeDraft,
  });

  const upcomingScheduledTests = extractUpcomingScheduledTests({
    published,
    startDate,
    afterYmd: to,
    todayYmd,
  });

  return {
    from,
    to,
    plan: {
      id: plan.id,
      title: plan.title,
      status: String(plan.status ?? ''),
      periodWeeks: plan.periodWeeks ?? 0,
      startDate,
    },
    draft: activeDraft
      ? {
          id: activeDraft.id,
          revision: activeDraft.revision,
          stage: activeDraft.stage,
          pendingCount: activeDraft.edits.length,
        }
      : null,
    ...(scheduleRules ? { scheduleRules } : {}),
    workouts: projected,
    ...(upcomingScheduledTests.length > 0 ? { upcomingScheduledTests } : {}),
    dayMarkers,
    competitions,
    calendarContext,
  };
}

export function summarizeProjectedWorkoutForModel(
  w: ProjectedScheduleWorkout,
  todayYmd?: string | null,
) {
  const origin = normalizeWorkoutOrigin(w.origin);
  const readOnlyOrigin = origin !== 'TRAININGLOADAI';
  const anchor =
    w.date && todayYmd ? relativeDayAnchor(w.date, todayYmd) : null;
  const execInfo = todayYmd
    ? resolveWorkoutExecutionState(
        {
          date: w.date,
          status: w.status,
          linkedActivityCount: w.linkedActivityCount,
        },
        todayYmd,
      )
    : null;
  return {
    state: w.state,
    ...(w.state === 'PENDING_ADD'
      ? { draftItemId: w.draftItemId ?? w.id }
      : { workoutId: w.workoutId ?? w.id, revision: w.revision }),
    origin,
    ...(readOnlyOrigin ? { readOnlyOrigin: true } : {}),
    mutable: w.mutable,
    date: w.date,
    ...(w.date ? { dayOfWeek: dayOfWeekLabel(w.date).dayOfWeek } : {}),
    ...(anchor
      ? {
          dayOffset: anchor.dayOffset,
          relativeDay: anchor.relativeDay,
        }
      : {}),
    ...(w.originalDate && w.originalDate !== w.date
      ? {
          originalDate: w.originalDate,
          originalDayOfWeek: dayOfWeekLabel(w.originalDate).dayOfWeek,
        }
      : {}),
    ...(w.targetDate
      ? {
          targetDate: w.targetDate,
          targetDayOfWeek: dayOfWeekLabel(w.targetDate).dayOfWeek,
        }
      : {}),
    name: w.name,
    sportType: w.sportType,
    durationMinutes: w.durationMinutes,
    estimatedLoad: w.estimatedLoad ?? null,
    status: w.status,
    linkedActivityCount: w.linkedActivityCount,
    ...(execInfo
      ? {
          executionState: execInfo.executionState,
          completed: execInfo.completed,
        }
      : {}),
    ...(w.text ? { text: w.text } : {}),
    ...(w.notes ? { notes: w.notes } : {}),
  };
}
