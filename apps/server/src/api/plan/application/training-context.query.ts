import { accountZone } from '@/timezone/training-period';
import type { Prisma, SportType } from '@prisma/client';
import { addCalendarDays } from '@shared/plan-calendar';
import type { LoadReadoutService } from '@/api/activity/load-readout.service';
import {
  workoutDates,
  readTrainingReview,
  type ReviewRequest,
} from './training-review.query';
import dayjs = require('dayjs');

type Db = Prisma.TransactionClient;
type Range = { from: string; through: string };
export async function readTrainingDay(
  db: Db,
  userId: string,
  options: Omit<ReviewRequest, 'period' | 'compare'> & { date?: string },
  loadReadout?: Pick<LoadReadoutService, 'batchGetActualLoad'>,
) {
  const { asOf, sport, training, plan } = options;
  const date =
    options.date ??
    dayjs(asOf)
      .tz(await accountZone(db, userId, asOf))
      .format('YYYY-MM-DD');
  const period = { from: date, through: date };
  const review = await readTrainingReview(
    db,
    userId,
    {
      asOf,
      sport,
      training,
      plan,
      period,
    },
    loadReadout,
  );
  const previous = await readTrainingReview(
    db,
    userId,
    {
      asOf,
      sport,
      training,
      plan: false,
      period: {
        from: addCalendarDays(date, -7),
        through: addCalendarDays(date, -1),
      },
    },
    loadReadout,
  );
  const schedule = plan
    ? await readCalendar(db, userId, {
        range: period,
        kinds: ['workout', 'independent'],
        sport,
      })
    : undefined;
  return {
    review,
    schedule,
    recent: {
      range: previous.range,
      count: previous.activities.count,
      durationMinutes: previous.activities.durationMinutes,
      lastStart: previous.activities.lastStart,
      load: previous.load,
      limitations: previous.limitations,
    },
  };
}

type CalendarKind = 'workout' | 'independent' | 'competition' | 'marker';
type CalendarRequest = { kinds: CalendarKind[]; sport?: SportType } & (
  | { range: Range; id?: never }
  | { id: string; range?: never }
);

export async function readCalendar(
  db: Db,
  userId: string,
  request: CalendarRequest,
) {
  const { kinds, id, range, sport } = request;
  const dates = range
    ? { gte: new Date(range.from), lte: new Date(range.through) }
    : undefined;
  const primary = kinds.includes('workout')
    ? await db.plan.findFirst({
        where: { userId, status: 'ACTIVE' },
        select: { id: true, title: true, startDate: true, endDate: true },
      })
    : undefined;
  const plans: Prisma.PlanWorkoutWhereInput[] = [];
  if (primary) plans.push({ planId: primary.id });
  if (kinds.includes('independent')) plans.push({ planId: null });
  const [workouts, competitions, markers] = await Promise.all([
    plans.length
      ? db.planWorkout.findMany({
          where: {
            userId,
            ...(sport ? { sportType: sport } : {}),
            OR: plans,
            ...(range
              ? { AND: [workoutDates(primary ?? null, range)] }
              : { id }),
          },
          orderBy: [
            { scheduledDate: 'asc' },
            { dayOffset: 'asc' },
            { sessionIndex: 'asc' },
            { id: 'asc' },
          ],
          select: {
            id: true,
            name: true,
            planId: true,
            dayOffset: true,
            scheduledDate: true,
            sessionIndex: true,
            status: true,
            sportType: true,
            plannedDurationSeconds: true,
            revision: true,
            origin: true,
            sourceProvider: true,
            poolLength: true,
            poolLengthUnit: true,
            ...(id
              ? {
                  steps: {
                    orderBy: [{ orderIndex: 'asc' }, { id: 'asc' }],
                    select: {
                      id: true,
                      parentId: true,
                      orderIndex: true,
                      stepType: true,
                      name: true,
                      intensity: true,
                      durationType: true,
                      durationValue: true,
                      durationUnit: true,
                      targetType: true,
                      targetValueLow: true,
                      targetValueHigh: true,
                      targetUnit: true,
                      targetZoneIndex: true,
                    },
                  },
                  strengthExercises: {
                    orderBy: { orderIndex: 'asc' },
                    select: {
                      orderIndex: true,
                      name: true,
                      setGroups: {
                        orderBy: { orderIndex: 'asc' },
                        select: {
                          orderIndex: true,
                          setType: true,
                          setCount: true,
                          prescriptionType: true,
                          repsMin: true,
                          repsMax: true,
                          durationSeconds: true,
                          amrap: true,
                          loadType: true,
                          loadValue: true,
                          loadUnit: true,
                          bodyweightOffsetDirection: true,
                          targetRpe: true,
                          targetRir: true,
                          restSeconds: true,
                        },
                      },
                    },
                  },
                }
              : {}),
          },
        })
      : undefined,
    kinds.includes('competition')
      ? db.competitionEvent.findMany({
          where: {
            userId,
            deletedAt: null,
            ...(dates
              ? {
                  startDate: { lte: dates.lte },
                  OR: [
                    { endDate: { gte: dates.gte } },
                    { endDate: null, startDate: { gte: dates.gte } },
                  ],
                }
              : { id }),
          },
          orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            title: true,
            sportType: true,
            status: true,
            startDate: true,
            endDate: true,
            importance: true,
            version: true,
            ...(id
              ? {
                  timezone: true,
                  startTimeMinute: true,
                  distanceMeters: true,
                  goalType: true,
                  targetTimeSeconds: true,
                }
              : {}),
          },
        })
      : undefined,
    kinds.includes('marker')
      ? db.calendarDayMarker.findMany({
          where: { userId, ...(dates ? { date: dates } : { id }) },
          orderBy: [{ date: 'asc' }, { id: 'asc' }],
          select: { id: true, date: true, type: true },
        })
      : undefined,
  ]);
  return {
    primary,
    workouts: workouts?.map((w) => ({
      ...w,
      origin: w.origin ?? 'TRAININGLOADAI',
      date:
        w.scheduledDate?.toISOString().slice(0, 10) ??
        (primary?.startDate && w.planId
          ? addCalendarDays(
              primary.startDate.toISOString().slice(0, 10),
              w.dayOffset,
            )
          : null),
    })),
    competitions,
    markers,
  };
}
