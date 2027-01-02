import {
  linkableActivityWhere,
  readyActivityWhere,
} from '@/utils/activity-ready-where';
import type { CalendarDayMarkerType, Prisma } from '@prisma/client';
import { accountZone } from '@/timezone/training-period';
import {
  addCalendarDays,
  assessPlanSchedule,
  isCalendarDate,
  parseScheduleConstraints,
} from '@shared/plan-calendar';
import { isoWeekStart } from '@shared/rolling-plan';
import {
  calendarWorkoutProtection,
  normalizeWorkoutOrigin,
  workoutOriginReadOnlyReason,
  type WorkoutOrigin,
} from './plan-workout-mutability.policy';
import dayjs = require('dayjs');

type DraftProjection = {
  stage: string;
  checkingCoach: boolean;
  protectedWorkouts?: { workoutId: string }[];
  edits?: { workoutId: string | null; targetDate: string | null }[];
};
type Prescription = {
  name: string;
  sportType: string;
  durationSeconds: number | null;
};
type Source = {
  workoutId: string;
  independent?: boolean;
  expectedRevision: number;
};
type Edit =
  | {
      type: 'add';
      clientWorkoutKey: string;
      toDate: string;
      workout: Prescription;
    }
  | ({ type: 'update'; workout: Prescription } & Source)
  | ({ type: 'delete' } & Source)
  | ({ type: 'move'; toDate: string } & (
      | Source
      | { fromDate: string; name?: string }
    ));
type MarkerEdit = {
  date: string;
  expectedType: CalendarDayMarkerType | null;
  nextType: CalendarDayMarkerType | null;
};
type Options = {
  asOf: Date;
  markers: boolean;
  competitions: boolean;
  activities: boolean;
  edits: Edit[];
  markerEdits?: MarkerEdit[];
  actorOrigin?: WorkoutOrigin;
};
const BLOCKING_MARKER_TYPES = new Set<string>([
  'REST',
  'SICK',
  'INJURED',
  'VACATION',
]);
const courseFields = {
  id: true,
  name: true,
  planId: true,
  scheduledDate: true,
  sessionIndex: true,
  revision: true,
  origin: true,
  sourceProvider: true,
  status: true,
  sportType: true,
  plannedDurationSeconds: true,
  dayOffset: true,
} as const;
type Course = Prisma.PlanWorkoutGetPayload<{ select: typeof courseFields }>;
const ymd = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;
const summary = ({
  id,
  planId,
  name,
  scheduledDate,
  sessionIndex,
  revision,
  origin,
  sourceProvider,
  status,
  sportType,
  plannedDurationSeconds,
}: Course) => ({
  id,
  independent: planId === null,
  date: ymd(scheduledDate),
  sessionIndex,
  name,
  sportType,
  revision,
  origin: normalizeWorkoutOrigin(origin),
  sourceProvider: sourceProvider ?? null,
  status,
  durationSeconds: plannedDurationSeconds,
});
const offset = (start: string, date: string) =>
  (Date.parse(date) - Date.parse(start)) / 86400000;
const key = (e: Edit) =>
  e.type === 'add'
    ? 'add:' + e.clientWorkoutKey
    : 'workoutId' in e
      ? e.workoutId
      : null;

function draftBlockers(
  draft: DraftProjection | undefined,
  edit: Edit,
  date: string,
) {
  if (!draft || ['APPLIED', 'DISCARDED'].includes(draft.stage)) return [];
  const id = 'workoutId' in edit ? edit.workoutId : null;
  const pending = draft.edits ?? [];
  const overlap = pending.some(
    (e) => (id && e.workoutId === id) || e.targetDate === date,
  );
  const locked =
    draft.protectedWorkouts?.some((w) => w.workoutId === id) ||
    (overlap && draft.checkingCoach);
  return [
    ...(overlap ? ['DRAFT_CONFLICT'] : []),
    ...(locked ? ['COACH_LOCKED'] : []),
  ];
}

export async function previewCalendar(
  db: Prisma.TransactionClient,
  userId: string,
  options: Options,
) {
  const plan = await db.plan.findFirst({
    where: { userId, status: 'ACTIVE' },
    select: {
      id: true,
      startDate: true,
      planningMode: true,
      periodWeeks: true,
      generationMetadata: true,
      activationTimezone: true,
      supersededBy: { select: { status: true, startDate: true } },
    },
  });
  const rules = parseScheduleConstraints(
    (plan?.generationMetadata as { scheduleConstraints?: unknown })
      ?.scheduleConstraints ?? undefined,
  );
  const timezone =
    rules?.calendarTimeZone ??
    plan?.activationTimezone ??
    (await accountZone(db, userId, options.asOf));
  const today = dayjs(options.asOf).tz(timezone).format('YYYY-MM-DD');
  const start = ymd(plan?.startDate);
  const ids = options.edits.flatMap((e) =>
    'workoutId' in e ? [e.workoutId] : [],
  );
  const from = options.edits.flatMap((e) =>
    'fromDate' in e ? [new Date(e.fromDate)] : [],
  );
  const sources =
    plan && (ids.length || from.length)
      ? await db.planWorkout.findMany({
          where: {
            userId,
            OR: [{ planId: plan.id }, { planId: null }],
            AND: [
              { OR: [{ id: { in: ids } }, { scheduledDate: { in: from } }] },
            ],
          },
          orderBy: [{ sessionIndex: 'asc' }, { id: 'asc' }],
          select: {
            ...courseFields,
            links: {
              where: {
                unlinkedAt: null,
                activity: linkableActivityWhere({ userId }),
              },
              select: { id: true },
            },
          },
        })
      : [];
  const edits = options.edits.map((edit, index) => {
    const blockers: string[] = [];
    const candidates =
      'fromDate' in edit
        ? sources
            .filter(
              (w) =>
                ymd(w.scheduledDate) === edit.fromDate &&
                (!edit.name || w.name === edit.name),
            )
            .map(summary)
        : [];
    const source =
      'workoutId' in edit
        ? sources.find(
            (w) =>
              w.id === edit.workoutId &&
              (w.planId === null) === !!edit.independent,
          )
        : undefined;
    const before = source ? summary(source) : null;
    if (!plan) blockers.push('NO_PLAN');
    else if (!start) blockers.push('NO_START_DATE');
    else if ('fromDate' in edit)
      blockers.push(
        candidates.length > 1
          ? 'AMBIGUOUS_WORKOUT'
          : candidates.length
            ? 'SELECT_WORKOUT'
            : 'WORKOUT_NOT_FOUND',
      );
    else if ('workoutId' in edit) {
      if (!source) blockers.push('WORKOUT_NOT_FOUND');
      else {
        const mutationKind =
          edit.type === 'delete'
            ? 'DELETE'
            : edit.type === 'move'
              ? 'SCHEDULE'
              : 'PRESCRIPTION';
        const originReason = workoutOriginReadOnlyReason(
          source.origin,
          options.actorOrigin,
          mutationKind,
        );
        if (originReason) blockers.push(originReason);
        if (!source.planId) blockers.push('INDEPENDENT_WORKOUT');
        if (source.revision !== edit.expectedRevision)
          blockers.push('STALE_REVISION');
        const reason = calendarWorkoutProtection(
          source,
          'ACTIVE',
          today,
          plan.supersededBy?.status === 'SCHEDULED'
            ? plan.supersededBy.startDate
            : null,
          options.actorOrigin,
          mutationKind,
        );
        if (reason)
          blockers.push(reason === 'WORKOUT_STATUS' ? source.status : reason);
      }
    }
    const id = key(edit);
    if (
      id &&
      options.edits.some((other, i) => index !== i && key(other) === id)
    )
      blockers.push('DUPLICATE_EDIT');
    const date =
      edit.type === 'update' || edit.type === 'delete'
        ? before?.date
        : edit.toDate;
    const after =
      edit.type === 'delete'
        ? null
        : date && (before || edit.type === 'add')
          ? {
              date,
              ...(edit.type === 'move'
                ? {
                    name: before.name,
                    sportType: before.sportType,
                    durationSeconds: before.durationSeconds,
                  }
                : edit.workout),
            }
          : null;
    if (after && after.date < today) blockers.push('HISTORY');
    if (edit.type === 'move' && before && before.date === date)
      blockers.push('UNCHANGED');
    return {
      index,
      blockers: [...new Set(blockers)],
      candidates,
      before,
      after,
      unpairedActivityIds: [] as string[],
      neighbors: [] as ReturnType<typeof summary>[],
    };
  });
  const markerEdits = options.markerEdits ?? [];
  const markerDates = markerEdits.map((m) => m.date).filter(isCalendarDate);
  const dates = [
    ...new Set([
      ...edits.flatMap((e) =>
        e.after
          ? [e.after.date, ...(e.before?.date ? [e.before.date] : [])]
          : options.edits[e.index].type === 'delete' && e.before?.date
            ? [e.before.date]
            : [],
      ),
      ...markerDates,
    ]),
  ];
  const emptyMarkerResults = () =>
    markerEdits.map((m, index) => ({
      index,
      date: m.date,
      currentType: null as CalendarDayMarkerType | null,
      expectedType: m.expectedType,
      nextType: m.nextType,
      blockers: [
        ...(!isCalendarDate(m.date) ? ['INVALID_DATE'] : []),
        ...(isCalendarDate(m.date) && m.date < today ? ['HISTORY'] : []),
        ...(m.expectedType === m.nextType ? ['UNCHANGED'] : []),
      ],
    }));
  if (
    !dates.length ||
    (!plan && !markerEdits.length) ||
    (edits.length && !start)
  ) {
    return {
      timezone,
      today,
      planId: plan?.id ?? null,
      edits,
      weeklyLoad: [] as Array<{
        weekStart: string;
        beforeDurationSeconds: number;
        afterDurationSeconds: number;
        deltaDurationSeconds: number;
        beforeCount: number;
        afterCount: number;
      }>,
      markerResults: emptyMarkerResults(),
    };
  }
  const weekOf = (date: string) =>
    plan && start && plan.planningMode === 'FIXED'
      ? addCalendarDays(start, Math.floor(offset(start, date) / 7) * 7)
      : isoWeekStart(date);
  const weeks = [...new Set(dates.map(weekOf))].sort();
  const [rows, working, markers, allMarkerRows, races, activities] =
    await Promise.all([
      plan
        ? db.planWorkout.findMany({
            where: {
              userId,
              OR: [{ planId: plan.id }, { planId: null }],
              AND: [
                {
                  OR: weeks.map((day) => ({
                    scheduledDate: {
                      gte: new Date(day),
                      lte: new Date(addCalendarDays(day, 6)),
                    },
                  })),
                },
              ],
            },
            select: courseFields,
            orderBy: [
              { scheduledDate: 'asc' },
              { sessionIndex: 'asc' },
              { id: 'asc' },
            ],
          })
        : [],
      plan ? draftProjection(db, userId, plan.id) : undefined,
      db.calendarDayMarker.findMany({
        where: {
          userId,
          date: { in: dates.map((d) => new Date(d)) },
          type: { in: ['REST', 'SICK', 'INJURED', 'VACATION'] },
        },
        select: { date: true, ...(options.markers ? { type: true } : {}) },
        orderBy: [{ date: 'asc' }, { id: 'asc' }],
      }),
      markerDates.length
        ? db.calendarDayMarker.findMany({
            where: {
              userId,
              date: { in: [...new Set(markerDates)].map((d) => new Date(d)) },
            },
            select: { date: true, type: true },
            orderBy: [{ date: 'asc' }, { id: 'asc' }],
          })
        : [],
      db.competitionEvent.findMany({
        where: {
          userId,
          deletedAt: null,
          status: { not: 'CANCELLED' },
          OR: dates.map((d) => ({
            startDate: { lte: new Date(d) },
            OR: [
              { endDate: { gte: new Date(d) } },
              { endDate: null, startDate: new Date(d) },
            ],
          })),
        },
        select: { startDate: true, endDate: true },
      }),
      options.activities
        ? db.activity.findMany({
            where: readyActivityWhere({
              userId,
              planWorkoutLinks: { none: { unlinkedAt: null } },
              startTime: { lt: options.asOf },
              OR: dates.map((d) => ({
                startTime: {
                  gte: dayjs.tz(d, timezone).toDate(),
                  lt: dayjs.tz(addCalendarDays(d, 1), timezone).toDate(),
                },
              })),
            }),
            select: { startTime: true, hashId: true },
            orderBy: [{ startTime: 'asc' }, { id: 'asc' }],
          })
        : [],
    ]);
  const originals = new Set(edits.map((e) => e.before?.id));
  const unchanged = rows.filter((row) => !originals.has(row.id));
  const proposed =
    plan && start
      ? edits.flatMap(({ after, index }) =>
          after
            ? [
                {
                  id: 'edit:' + index,
                  scheduledDate: after.date,
                  dayOffset: offset(start, after.date),
                  durationSeconds: after.durationSeconds,
                  status: 'PLANNED',
                },
              ]
            : [],
        )
      : [];
  const { issues } =
    plan && start && proposed.length
      ? assessPlanSchedule({
          startDate: start,
          planningMode: plan.planningMode,
          periodWeeks: plan.periodWeeks,
          scheduleRuleMetadata: plan.generationMetadata,
          changedWorkoutIds: proposed.map((p) => p.id),
          workouts: [
            ...unchanged.map((row) => ({
              id: row.id,
              status: row.status,
              scheduledDate: ymd(row.scheduledDate),
              dayOffset: offset(start, ymd(row.scheduledDate)),
              durationSeconds: row.plannedDurationSeconds,
            })),
            ...proposed,
          ],
        })
      : { issues: [] };
  for (const item of edits) {
    if (!item.after) {
      if (options.edits[item.index].type === 'delete' && item.before?.date) {
        item.blockers.push(
          ...draftBlockers(
            working,
            options.edits[item.index],
            item.before.date,
          ),
        );
        item.blockers = [...new Set(item.blockers)];
      }
      continue;
    }
    const { date } = item.after;
    item.neighbors = rows
      .filter(
        (row) =>
          row.id !== item.before?.id &&
          [date, item.before?.date].includes(ymd(row.scheduledDate)),
      )
      .map(summary);
    if (
      unchanged.some(
        (row) =>
          ymd(row.scheduledDate) === date &&
          !['MOVED', 'SKIPPED'].includes(row.status),
      )
    )
      item.blockers.push('SAME_DAY');
    if (edits.some((other) => other !== item && other.after?.date === date))
      item.blockers.push('BATCH_CONFLICT');
    item.blockers.push(
      ...draftBlockers(working, options.edits[item.index], date),
    );
    for (const marker of markers)
      if (ymd(marker.date) === date)
        item.blockers.push(options.markers ? marker.type : 'CHECK_IN_APP');
    if (
      races.some(
        (r) =>
          ymd(r.startDate) <= date && ymd(r.endDate ?? r.startDate) >= date,
      )
    )
      item.blockers.push(options.competitions ? 'COMPETITION' : 'CHECK_IN_APP');
    item.unpairedActivityIds = activities
      .filter((a) =>
        [date, item.before?.date].includes(
          dayjs(a.startTime).tz(timezone).format('YYYY-MM-DD'),
        ),
      )
      .map((a) => a.hashId);
    if (item.unpairedActivityIds.length)
      item.blockers.push('UNPAIRED_ACTIVITY');
    for (const issue of issues)
      if (!issue.date || issue.date === date)
        item.blockers.push(
          options.markers ||
            ['OUTSIDE_PLAN', 'DATE_POSITION_MISMATCH'].includes(issue.code)
            ? issue.code
            : 'CHECK_IN_APP',
        );
    item.blockers = [...new Set(item.blockers)];
  }
  const activeStatuses = (status: string) =>
    !['MOVED', 'SKIPPED'].includes(status);
  const activeDatesAfter = new Set<string>([
    ...unchanged
      .filter((row) => activeStatuses(row.status) && ymd(row.scheduledDate))
      .map((row) => ymd(row.scheduledDate)!),
    ...proposed.map((p) => p.scheduledDate),
  ]);
  const currentMarkerByDate = new Map<string, CalendarDayMarkerType>(
    allMarkerRows.map((m) => [ymd(m.date)!, m.type] as const),
  );
  const markerResults = markerEdits.map((edit, index) => {
    const mBlockers: string[] = [];
    const currentType = isCalendarDate(edit.date)
      ? (currentMarkerByDate.get(edit.date) ?? null)
      : null;
    if (!isCalendarDate(edit.date)) mBlockers.push('INVALID_DATE');
    else {
      if (edit.date < today) mBlockers.push('HISTORY');
      if (
        markerEdits.some(
          (other, otherIdx) => otherIdx !== index && other.date === edit.date,
        )
      ) {
        mBlockers.push('DUPLICATE_EDIT');
      }
      if (currentType !== edit.expectedType) {
        mBlockers.push('MARKER_MISMATCH');
      }
      if (edit.expectedType === edit.nextType) {
        mBlockers.push('UNCHANGED');
      }
      if (
        edit.nextType &&
        BLOCKING_MARKER_TYPES.has(edit.nextType) &&
        activeDatesAfter.has(edit.date)
      ) {
        mBlockers.push('MARKER_CONFLICT');
      }
    }
    return {
      index,
      date: edit.date,
      currentType,
      expectedType: edit.expectedType,
      nextType: edit.nextType,
      blockers: [...new Set(mBlockers)],
    };
  });
  const weeklyLoad = weeks.map((weekStart) => {
    const weekEnd = addCalendarDays(weekStart, 6);
    const inWeek = (d: string | null) =>
      d !== null && d >= weekStart && d <= weekEnd;
    const beforeRows = rows.filter(
      (r) => activeStatuses(r.status) && inWeek(ymd(r.scheduledDate)),
    );
    const afterRows = [
      ...unchanged
        .filter((r) => activeStatuses(r.status) && inWeek(ymd(r.scheduledDate)))
        .map((r) => r.plannedDurationSeconds ?? 0),
      ...proposed
        .filter((p) => inWeek(p.scheduledDate))
        .map((p) => p.durationSeconds ?? 0),
    ];
    const beforeDurationSeconds = beforeRows.reduce(
      (sum, r) => sum + (r.plannedDurationSeconds ?? 0),
      0,
    );
    const afterDurationSeconds = afterRows.reduce((sum, d) => sum + d, 0);
    return {
      weekStart,
      beforeDurationSeconds,
      afterDurationSeconds,
      deltaDurationSeconds: afterDurationSeconds - beforeDurationSeconds,
      beforeCount: beforeRows.length,
      afterCount: afterRows.length,
    };
  });
  return {
    timezone,
    today,
    planId: plan?.id ?? null,
    edits,
    weeklyLoad,
    markerResults,
  };
}

// A working draft embeds private marker notes, before/after prescriptions and
// coaching text. Project only overlap and protection facts inside PostgreSQL.
async function draftProjection(
  db: Prisma.TransactionClient,
  userId: string,
  planId: string,
) {
  const [row] = await db.$queryRaw<{ data: DraftProjection }[]>`
 SELECT jsonb_build_object(
   'stage',data->'stage',
   'checkingCoach', (data->>'checkingCoach' IS NOT NULL OR
     (data#>>'{review,coaching}' IS NOT NULL AND data#>>'{review,coachAssessmentComplete}' IS DISTINCT FROM 'true')),
   'protectedWorkouts', (SELECT jsonb_agg(jsonb_build_object('workoutId',w->'workoutId'))
     FROM jsonb_array_elements(NULLIF(data->'protectedWorkouts','null')) w),
   'edits', (SELECT jsonb_agg(jsonb_build_object('workoutId',e->'workoutId','targetDate',e->'targetDate'))
     FROM jsonb_array_elements(COALESCE(NULLIF(data->'edits','null'),'[]') || COALESCE(NULLIF(data#>'{operation,edits}','null'),'[]')) e)
 ) AS data FROM t_plan_calendar_draft
 WHERE user_id=${userId} AND plan_id=${planId} AND current=true`;
  return row?.data;
}
