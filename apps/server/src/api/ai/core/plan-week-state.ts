import { stableJson } from './ai-common.util';
import type { CoachPlanDraftData } from '@shared/ai-coach-schema';
import { planDayMinuteLimit, type PlanNumberRange } from '@shared/plan-quality';
import type { AiToolContext } from './tool.types';
import { toolSchemaValidator } from './tool-input-validation';
import { parseCoachPlanDraftData } from '@shared/ai-coach-schema';
import {
  assessPlanSchedule,
  calendarIsoWeekday,
  addCalendarDays,
  scheduleDateConflict,
} from '@shared/plan-calendar';

export const PLAN_SESSION_TYPES = [
  'EASY_ENDURANCE',
  'LONG_ENDURANCE',
  'THRESHOLD',
  'INTERVAL',
  'TECHNIQUE',
  'RECOVERY',
  'RACE_SPECIFIC',
  'STRENGTH',
] as const;
export type PlanSessionIntent = {
  id: string;
  dayIndex: number;
  sessionIndex: number;
  sportType: string;
  structureKind: 'ENDURANCE' | 'STRENGTH' | 'FREEFORM';
  sessionType: (typeof PLAN_SESSION_TYPES)[number];
  purpose: string;
  stimulus: string;
  durationMinutes: PlanNumberRange;
  keyWorkMinutes?: PlanNumberRange;
  keyWorkMeters?: PlanNumberRange;
  intervals?: {
    count: number;
    workSeconds?: PlanNumberRange;
    workMeters?: PlanNumberRange;
    recoverySeconds: PlanNumberRange;
  };
  adjustableParts: Array<'EASY_WORK' | 'WARMUP' | 'COOLDOWN' | 'NONE'>;
};
export type PlanCourse = CoachPlanDraftData['workouts'][number];
export type PlanTaskFailure = {
  code: string;
  message: string;
  candidate?: Record<string, unknown>;
  protectedCandidate?: Record<string, unknown>;
  feedback?: unknown;
};
export type PlanWeekPending = {
  assessmentId: string;
  weekIndex: number;
  allocated?: boolean;
  sessions: PlanSessionIntent[];
  courses: Record<string, PlanCourse>;
  sessionFailures: Record<string, PlanTaskFailure>;
  failure?: PlanTaskFailure;
};
const range = {
  type: 'object',
  additionalProperties: false,
  required: ['min', 'max'],
  properties: {
    min: { type: 'number', minimum: 0 },
    max: { type: 'number', minimum: 0 },
  },
};
export const planWeekSessionsSchema = {
  type: 'array',
  maxItems: 28,
  items: {
    type: 'object',
    additionalProperties: false,
    required: [
      'id',
      'dayIndex',
      'sessionIndex',
      'sportType',
      'structureKind',
      'sessionType',
      'purpose',
      'stimulus',
      'durationMinutes',
      'adjustableParts',
    ],
    properties: {
      id: {
        type: 'string',
        minLength: 1,
        maxLength: 48,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      dayIndex: {
        type: 'integer',
        minimum: 1,
        maximum: 7,
        description:
          'Position inside this plan week as listed in weekCalendar: 1 is the first date of the week, which may be any weekday. It is not an ISO weekday number. Use only days marked available.',
      },
      sessionIndex: { type: 'integer', minimum: 1, maximum: 4 },
      sportType: {
        type: 'string',
        enum: ['RUN', 'CYCLING', 'SWIM', 'STRETCHING', 'STRENGTH', 'UNKNOWN'],
      },
      structureKind: {
        type: 'string',
        enum: ['ENDURANCE', 'STRENGTH', 'FREEFORM'],
      },
      sessionType: { type: 'string', enum: [...PLAN_SESSION_TYPES] },
      purpose: { type: 'string', minLength: 1, maxLength: 400 },
      stimulus: { type: 'string', minLength: 1, maxLength: 800 },
      durationMinutes: {
        ...range,
        description:
          'Complete session, including warm-up, recoveries and cool-down. Choose a purpose-appropriate range before generating DSL.',
      },
      keyWorkMinutes: {
        ...range,
        description:
          'Protected primary WORK minutes. Keep auxiliary drills/easy support in OTHER, separate from this target. Required for timed THRESHOLD and INTERVAL sessions.',
      },
      keyWorkMeters: {
        ...range,
        description:
          'Protected primary WORK distance in meters. Auxiliary drills/easy support use OTHER and remain part of the complete course, outside this target.',
      },
      intervals: {
        type: 'object',
        additionalProperties: false,
        required: ['count', 'recoverySeconds'],
        oneOf: [{ required: ['workSeconds'] }, { required: ['workMeters'] }],
        properties: {
          count: { type: 'integer', minimum: 1, maximum: 100 },
          workSeconds: range,
          workMeters: range,
          recoverySeconds: range,
        },
      },
      adjustableParts: {
        type: 'array',
        minItems: 1,
        uniqueItems: true,
        items: {
          type: 'string',
          enum: ['EASY_WORK', 'WARMUP', 'COOLDOWN', 'NONE'],
        },
      },
    },
  },
} as const;
function validRange(value: PlanNumberRange | undefined, maximum = 1440) {
  return Boolean(
    value &&
    Number.isFinite(value.min) &&
    Number.isFinite(value.max) &&
    value.min >= 0 &&
    value.max >= value.min &&
    value.max <= maximum,
  );
}
const WEEKDAY_NAMES = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export type PlanWeekCalendarDay = {
  dayIndex: number;
  date: string;
  weekday: (typeof WEEKDAY_NAMES)[number];
  available: boolean;
  unavailableReason?:
    | 'FIXED_REST_DAY'
    | 'UNAVAILABLE_DATE'
    | 'NOT_A_FIXED_TRAINING_WEEKDAY';
  maxMinutes?: number;
};

/**
 * Resolve each dayIndex of a plan week to its date, weekday, availability and
 * daily limit, so the planner allocates against the same calendar the server validates.
 */
export function planWeekCalendar(
  ctx: AiToolContext,
  weekIndex: number,
): PlanWeekCalendarDay[] {
  const { constraints } = ctx.planSuitability!.latest!;
  const binding = ctx.planScheduling!.binding!;
  return Array.from({ length: 7 }, (_, index) => {
    const dayIndex = index + 1;
    const date = addCalendarDays(
      binding.startDate,
      (weekIndex - 1) * 7 + index,
    );
    const isoWeekday = calendarIsoWeekday(date);
    const unavailableReason =
      scheduleDateConflict(date, binding.scheduleConstraints) ??
      (constraints.fixedTrainingWeekdays &&
      !constraints.fixedTrainingWeekdays.includes(isoWeekday)
        ? ('NOT_A_FIXED_TRAINING_WEEKDAY' as const)
        : undefined);
    const maxMinutes = planDayMinuteLimit(
      { ...constraints, startDate: binding.startDate },
      dayIndex,
    );
    return {
      dayIndex,
      date,
      weekday: WEEKDAY_NAMES[isoWeekday - 1],
      available: !unavailableReason,
      ...(unavailableReason ? { unavailableReason } : {}),
      ...(maxMinutes === undefined ? {} : { maxMinutes }),
    };
  });
}

/** Name the rejected days and the valid alternatives so one resubmission can fix the allocation. */
function describeUnavailableDays(
  ctx: AiToolContext,
  weekIndex: number,
  sessions: PlanSessionIntent[],
) {
  const week = planWeekCalendar(ctx, weekIndex);
  const label = (day: PlanWeekCalendarDay) =>
    `dayIndex ${day.dayIndex} (${day.weekday} ${day.date})`;
  const blocked = sessions
    .map((session) => ({ session, day: week[session.dayIndex - 1] }))
    .filter(({ day }) => day && !day.available)
    .map(
      ({ session, day }) =>
        `${session.id} on ${label(day)}: ${day.unavailableReason}`,
    );
  const available = week.filter((day) => day.available).map(label);
  return [
    blocked.length ? `Unavailable: ${blocked.join('; ')}.` : '',
    `dayIndex is the position inside this plan week (dayIndex 1 = ${week[0].weekday} ${week[0].date}), not an ISO weekday number.`,
    `Available this week: ${available.join(', ') || 'none'}.`,
    'Resend sessions with corrected dayIndex values together with every course.',
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * Spell out the day count and a concrete way back under the agreed cap. A bare count was not
 * enough: planners resubmitted the same days while describing the week as within the cap.
 */
function describeTrainingDayOverflow(
  ctx: AiToolContext,
  weekIndex: number,
  sessions: PlanSessionIntent[],
  maxDays: number,
) {
  const week = planWeekCalendar(ctx, weekIndex);
  const byDay = new Map<number, PlanSessionIntent[]>();
  for (const session of sessions)
    byDay.set(session.dayIndex, [
      ...(byDay.get(session.dayIndex) ?? []),
      session,
    ]);
  const minutes = (day: number) =>
    byDay.get(day)!.reduce((sum, s) => sum + s.durationMinutes.min, 0);
  const listed = [...byDay.keys()]
    .sort((a, b) => a - b)
    .map(
      (day) =>
        `dayIndex ${day}: ${byDay
          .get(day)!
          .map((s) => s.id)
          .join(' + ')}`,
    )
    .join('; ');
  // Strength first, then the shortest session: those combine with another session most easily.
  const movable = [...byDay.entries()]
    .filter(([, list]) => list.length === 1)
    .map(([, [session]]) => session)
    .sort(
      (a, b) =>
        Number(a.structureKind !== 'STRENGTH') -
          Number(b.structureKind !== 'STRENGTH') ||
        a.durationMinutes.min - b.durationMinutes.min,
    );
  const moves: string[] = [];
  for (const session of movable) {
    if (byDay.size <= maxDays) break;
    const target = [...byDay.keys()]
      .filter((day) => day !== session.dayIndex)
      .filter((day) => {
        const limit = week[day - 1]?.maxMinutes;
        return (
          limit === undefined ||
          minutes(day) + session.durationMinutes.min <= limit
        );
      })
      .sort((a, b) => minutes(a) - minutes(b))[0];
    if (target === undefined) continue;
    const sessionIndex =
      Math.max(...byDay.get(target)!.map((s) => s.sessionIndex)) + 1;
    moves.push(
      `set ${session.id} to dayIndex ${target}, sessionIndex ${sessionIndex}`,
    );
    byDay.delete(session.dayIndex);
    byDay.get(target)!.push(session);
  }
  const shortest = [...sessions].sort(
    (a, b) => a.durationMinutes.min - b.durationMinutes.min,
  )[0];
  const repair =
    byDay.size <= maxDays
      ? `One way that fits every day's limit: ${moves.join('; ')}.`
      : `No session fits onto another used day within that day's limit, so remove sessions until ${maxDays} days remain, for example ${shortest.id}, and omit their courses.`;
  return `This allocation uses ${sessions.length} sessions on ${new Set(sessions.map((s) => s.dayIndex)).size} distinct days (${listed}); the athlete agreed at most ${maxDays} training days per week, counted as distinct dayIndex values. ${repair} Resend sessions with the changed dayIndex and sessionIndex values together with every course; an unchanged allocation is rejected again.`;
}

export function validateWeekSessions(
  ctx: AiToolContext,
  weekIndex: number,
  sessions: PlanSessionIntent[],
): string | undefined {
  const assessment = ctx.planSuitability!.latest!;
  const target = assessment.weekTargets![weekIndex - 1];
  if (
    sessions.length > 28 ||
    new Set(sessions.map((s) => s.id)).size !== sessions.length ||
    new Set(sessions.map((s) => `${s.dayIndex}:${s.sessionIndex}`)).size !==
      sessions.length
  )
    return 'Use unique session IDs and unique day/session slots.';
  const days = new Set(sessions.map((s) => s.dayIndex)).size;
  if (!ctx.planGenerationFirst && (days < target.trainingDays.min || days > target.trainingDays.max))
    return 'Allocate the assessed number of training days before generating courses.';
  // Agreed availability, unlike the estimated weekly target above, binds every mode.
  const maxDays = assessment.constraints.maxTrainingDaysPerWeek;
  if (maxDays && days > maxDays)
    return describeTrainingDayOverflow(ctx, weekIndex, sessions, maxDays);
  const binding = ctx.planScheduling!.binding!;
  const scheduled = sessions.map((s) => ({
    id: s.id,
    status: 'PLANNED',
    dayOffset: (weekIndex - 1) * 7 + s.dayIndex - 1,
    durationSeconds: s.durationMinutes.min * 60,
  }));
  const calendar = assessPlanSchedule({
    startDate: binding.startDate,
    periodWeeks: assessment.constraints.periodWeeks,
    constraints: binding.scheduleConstraints,
    workouts: scheduled,
    changedWorkoutIds: scheduled.map((s) => s.id),
    projectDates: true,
  });
  if (calendar.issues.length)
    return `Allocate available dates before generating courses: ${calendar.issues.map((i) => `${i.code}:${i.date ?? ''}`).join(', ')}. ${describeUnavailableDays(ctx, weekIndex, sessions)}`;
  if (
    assessment.constraints.fixedTrainingWeekdays &&
    sessions.some(
      (s) =>
        !assessment.constraints.fixedTrainingWeekdays!.includes(
          calendarIsoWeekday(
            addCalendarDays(
              binding.startDate,
              (weekIndex - 1) * 7 + s.dayIndex - 1,
            ),
          ),
        ),
    )
  )
    return `Preserve the assessed fixed training weekdays. ${describeUnavailableDays(ctx, weekIndex, sessions)}`;
  for (const session of sessions) {
    if (
      !validRange(session.durationMinutes) ||
      session.durationMinutes.min <= 0
    )
      return `Session ${session.id} needs an ordered positive complete-duration range.`;
    if (
      !ctx.planGenerationFirst && session.keyWorkMinutes &&
      (!validRange(session.keyWorkMinutes) ||
        session.keyWorkMinutes.min <= 0 ||
        session.keyWorkMinutes.max > session.durationMinutes.max)
    )
      return `Session ${session.id} has an invalid key-work range.`;
    if (
      !ctx.planGenerationFirst && ['THRESHOLD', 'INTERVAL'].includes(session.sessionType) &&
      (session.structureKind !== 'ENDURANCE' ||
        (!session.keyWorkMinutes && !session.keyWorkMeters))
    )
      return `Session ${session.id} needs ENDURANCE grammar and protected key work in minutes or meters before course generation.`;
    if (
      !ctx.planGenerationFirst && session.keyWorkMeters &&
      (!validRange(session.keyWorkMeters, 1000000) ||
        session.keyWorkMeters.min <= 0)
    )
      return `Session ${session.id} has an invalid protected work distance.`;
    if (
      !ctx.planGenerationFirst && session.intervals &&
      ((session.intervals.workSeconds
        ? !validRange(session.intervals.workSeconds, 86400) ||
          session.intervals.workSeconds.min <= 0
        : !validRange(session.intervals.workMeters, 1000000) ||
          session.intervals.workMeters!.min <= 0) ||
        !validRange(session.intervals.recoverySeconds, 86400) ||
        Boolean(session.intervals.workSeconds && session.intervals.workMeters))
    )
      return `Session ${session.id} has invalid work/recovery ranges.`;
    if (
      session.sessionType === 'STRENGTH' &&
      (assessment.constraints.strengthPreference === 'EXCLUDE' ||
        session.structureKind !== 'STRENGTH')
    )
      return 'Preserve the assessed strength preference and grammar.';
    if (
      session.structureKind !== 'STRENGTH' &&
      session.sportType !== 'STRETCHING' &&
      !assessment.constraints.requiredSports.includes(session.sportType)
    )
      return `Session ${session.id} changes the assessed sports.`;
    const daySessions = sessions.filter((s) => s.dayIndex === session.dayIndex);
    const cap = planDayMinuteLimit(
      {
        ...assessment.constraints,
        startDate: ctx.planScheduling!.binding!.startDate,
      },
      session.dayIndex,
    );
    if (
      !ctx.planGenerationFirst && cap !== undefined &&
      daySessions.reduce((sum, s) => sum + s.durationMinutes.min, 0) > cap
    )
      return `Day ${session.dayIndex} cannot fit the complete sessions within its ${cap}-minute budget.`;
  }
  const min = sessions.reduce((sum, s) => sum + s.durationMinutes.min, 0);
  const max = sessions.reduce((sum, s) => sum + s.durationMinutes.max, 0);
  if (
    !ctx.planGenerationFirst && target.durationPolicy !== 'GUIDANCE' &&
    (min > target.durationMinutes.max || max < target.durationMinutes.min)
  )
    return 'The proposed session ranges cannot reach the weekly direction. Reconsider this allocation or report the strategy conflict; preserve each course purpose.';
  // Generation-first has no dose gates to protect: the weekly planner merges repair intents itself.
  const previous = ctx.planGenerationFirst
    ? undefined
    : ctx.planScheduling?.pendingWeek;
  if (previous?.allocated && previous.assessmentId === assessment.assessmentId && previous.weekIndex === weekIndex &&
    stableJson(previous.sessions) !== stableJson(sessions)) {
    const purpose = ({ durationMinutes: _duration, keyWorkMinutes: _minutes, keyWorkMeters: _meters,
      intervals: _intervals, adjustableParts: _adjustable, ...fixed }: PlanSessionIntent) => fixed;
    if (previous.sessions.length !== sessions.length || previous.sessions.some(old => {
      const next = sessions.find(s => s.id === old.id);
      if (!next) return true;
      if (stableJson(old) === stableJson(next)) return false;
      const failure = previous.sessionFailures[old.id];
      return Boolean(previous.courses[old.id] || failure?.protectedCandidate ||
        !['PLAN_SESSION_KEY_DOSE','PLAN_SESSION_DURATION','PLAN_SESSION_INTERVAL_DOSE','PLAN_SESSION_RECOVERY_DOSE'].includes(failure?.code ?? '') ||
        stableJson(purpose(old)) !== stableJson(purpose(next)));
    })) return 'Keep accepted courses and all session identities, days, sports, types and purposes fixed. Only correct your own dose/duration/interval choices for an unaccepted failed course; obey the original weekly direction and athlete-fixed protocols.';
  }
  return undefined;
}

export function validPendingWeek(
  raw: unknown,
  assessmentId: string,
  completed: number,
  periodWeeks: number,
  startDate: string,
): raw is PlanWeekPending {
  if (!raw || typeof raw !== 'object') return false;
  const pending = raw as PlanWeekPending;
  if (
    pending.assessmentId !== assessmentId ||
    pending.weekIndex !== completed + 1 ||
    pending.weekIndex > periodWeeks ||
    (pending.allocated !== undefined &&
      typeof pending.allocated !== 'boolean') ||
    !toolSchemaValidator(planWeekSessionsSchema)(pending.sessions).success ||
    !pending.courses ||
    typeof pending.courses !== 'object' ||
    Array.isArray(pending.courses) ||
    !pending.sessionFailures ||
    typeof pending.sessionFailures !== 'object' ||
    Array.isArray(pending.sessionFailures)
  )
    return false;
  const ids = new Set(pending.sessions.map((s) => s.id));
  if (
    ids.size !== pending.sessions.length ||
    Object.keys(pending.courses).some((id) => !ids.has(id)) ||
    Object.keys(pending.sessionFailures).some((id) => !ids.has(id))
  )
    return false;
  const courses = Object.values(pending.courses);
  if (
    Object.entries(pending.courses).some(([id, c]) => {
      const intent = pending.sessions.find((s) => s.id === id)!;
      return (
        !c ||
        c.weekIndex !== pending.weekIndex ||
        c.dayIndex !== intent.dayIndex ||
        (c.sessionIndex ?? 1) !== intent.sessionIndex ||
        c.structureKind !== intent.structureKind ||
        c.sportType !== intent.sportType
      );
    })
  )
    return false;
  const validFailure = (f: unknown) => {
    if (!f || typeof f !== 'object' || Array.isArray(f)) return false;
    const value = f as PlanTaskFailure;
    return (
      typeof value.code === 'string' &&
      typeof value.message === 'string' &&
      [value.candidate, value.protectedCandidate].every(
        (c) =>
          c === undefined ||
          Boolean(c && typeof c === 'object' && !Array.isArray(c)),
      )
    );
  };
  if (
    Object.values(pending.sessionFailures).some((f) => !validFailure(f)) ||
    (pending.failure !== undefined && !validFailure(pending.failure)) ||
    (!pending.allocated && courses.length)
  )
    return false;
  const parsed = parseCoachPlanDraftData(
    {
      title: 'Pending week',
      periodWeeks,
      qualityContract: { startDate },
      workouts: courses,
    },
    { allowEmptyWorkouts: true },
  );
  return parsed.ok;
}
