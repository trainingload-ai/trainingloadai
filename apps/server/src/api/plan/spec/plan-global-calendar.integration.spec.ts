import { PlanCalendarRepository } from '../persistence/plan-calendar.repository';
import { PlanExternalSyncService } from '../application/plan-external-sync.service';
import { PlanRepository } from '../persistence/plan.repository';
import { PlanWorkoutRepository } from '../persistence/plan-workout.repository';
import { PlanActivityLinkRepository } from '../persistence/plan-activity-link.repository';
import { PlanWorkoutMutabilityPolicy } from '../application/plan-workout-mutability.policy';
import { PlanLoadEstimatorService } from '../application/plan-load-estimator.service';
import { WorkoutService } from '@/api/workout/workout.service';
import { fork, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { PlanCalendarValidationService } from '../application/plan-calendar-validation.service';
import { planStartFixture } from './plan-start.fixture';
import { seedLegacyWorkout } from './legacy-calendar.fixture';

describe('athlete calendar write budget / PostgreSQL', () => {
  let database: ChildProcess;
  let prisma: PrismaClient;
  let f: ReturnType<typeof planStartFixture>;
  beforeAll(async () => {
    database = fork(
      resolve(
        __dirname,
        process.env.PLAN_SYNC_TEST_NATIVE_POSTGRES_BIN
          ? 'plan-sync-native-postgres.mjs'
          : '../../ai/core/spec/coach-run-postgres.mjs',
      ),
      [],
      { execArgv: [], stdio: ['ignore', 'inherit', 'inherit', 'ipc'] },
    );
    const server = await new Promise<{
      address: string;
      connectionLimit?: number;
    }>((done, reject) => {
      database.once('message', done);
      database.once('error', reject);
      database.once('exit', (code) =>
        reject(new Error(`Test database exited: ${code}`)),
      );
    });
    prisma = new PrismaClient({
      datasourceUrl: `postgresql://postgres:postgres@${server.address}/postgres?connection_limit=${server.connectionLimit ?? 1}&sslmode=disable`,
    });
    await prisma.$connect();
    f = planStartFixture(prisma);
    Object.assign(f.write, {
      calendarValidation: new PlanCalendarValidationService(
        new PlanCalendarRepository(),
      ),
    });
  }, 30000);
  afterAll(async () => {
    await prisma?.$disconnect();
    if (database && database.exitCode === null)
      await new Promise<void>((done) => {
        database.once('exit', () => done());
        database.send('close');
      });
  });
  beforeEach(async () => {
    await prisma.$executeRawUnsafe('DELETE FROM t_user');
    await prisma.$executeRawUnsafe("INSERT INTO t_user(id) VALUES ('user')");
  });
  const course = (seconds: number | null = 1800) => ({
    scheduledDate: '2099-11-23',
    sportType: 'RUN' as const,
    definition: {
      kind: 'FREEFORM' as const,
      version: 1 as const,
      source: 'STRUCTURE' as const,
      structure: {
        kind: 'FREEFORM' as const,
        version: 1 as const,
        text: 'Easy session',
        durationSeconds: seconds,
      },
    },
  });
  async function active() {
    const { plan } = await f.service.createPlan('user', {
      title: 'Fixed',
      periodWeeks: 2,
      generationMetadata: { qualityContract: { maxDailyMinutes: 60 } },
      workouts: [{ ...course(), weekIndex: 1, dayIndex: 2 }],
    });
    await f.write.activatePlan('user', plan.id, '2099-11-22', undefined, {
      validatedStartPreview: true,
    });
    return (await f.service.getPlanDetail('user', plan.id)).plan!;
  }
  it('keeps a UTC primary plan anchor and activation instant in a western database session', async () => {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL TIME ZONE 'America/New_York'`;
      const result = await f.write.getOrCreatePrimaryPlan('user', { tx });
      const row = await tx.plan.findUniqueOrThrow({
        where: { id: result.plan.id },
        select: { startDate: true, activatedAt: true },
      });
      expect(row.activatedAt!.getTime()).toBeGreaterThan(Date.now() - 60000);
      expect(row.startDate!.toISOString().slice(0, 10)).toBe(
        row.activatedAt!.toISOString().slice(0, 10),
      );
    });
  });

  it('persists course metrics in the initial insert without updating every new row', async () => {
    const writes: string[] = [];
    const measured = prisma.$extends({
      query: {
        planWorkout: {
          async $allOperations({ operation, args, query }) {
            if (
              operation.startsWith('create') ||
              operation.startsWith('update')
            )
              writes.push(operation);
            return query(args);
          },
        },
      },
    });
    const { service } = planStartFixture(measured as unknown as PrismaClient);
    const { plan } = await service.createPlan('user', {
      title: 'Imported schedule',
      periodWeeks: 4,
      workouts: Array.from({ length: 28 }, (_, i) => ({
        ...course(1200 + i * 60),
        plannedSessionRpe: 5,
        weekIndex: 1 + Math.floor(i / 7),
        dayIndex: 1 + (i % 7),
      })),
    });
    const stored = await prisma.planWorkout.findMany({
      where: { userId: 'user', planId: plan.id },
      orderBy: { dayOffset: 'asc' },
      select: { plannedDurationSeconds: true, plannedSessionRpe: true },
    });
    expect(stored).toEqual(
      Array.from({ length: 28 }, (_, i) => ({
        plannedDurationSeconds: 1200 + i * 60,
        plannedSessionRpe: 5,
      })),
    );
    expect(writes).toEqual(['createManyAndReturn']);
  });

  it('reads planned and historical sessions together within one athlete and date window', async () => {
    const plan = await active();
    const date = '2099-11-23';
    const legacy = await seedLegacyWorkout(prisma, { scheduledDate: date });
    await seedLegacyWorkout(prisma, { scheduledDate: '2099-11-24' });
    await prisma.$executeRawUnsafe("INSERT INTO t_user(id) VALUES ('other')");
    await seedLegacyWorkout(prisma, { scheduledDate: date, userId: 'other' });
    let reads = 0;
    const measured = prisma.$extends({
      query: {
        planWorkout: {
          async findMany({ args, query }) {
            reads++;
            return query(args);
          },
        },
      },
    });
    const { write } = planStartFixture(measured as unknown as PrismaClient);
    const window = await write.listScheduledWorkouts('user', date, date);
    expect(window.inPlan.map((row) => row.id)).toEqual([plan.workouts[0].id]);
    expect(window.independent.map((row) => row.id)).toEqual([legacy.id]);
    expect(reads).toBe(1);
  });

  it('keeps a blocked scheduled plan out of the calendar', async () => {
    const plan = await active();
    await prisma.plan.update({
      where: { id: plan.id },
      data: {
        status: 'SCHEDULED',
        activationBlockedAt: new Date(),
        scheduledActivationAt: new Date('2099-11-22'),
      },
    });
    await expect(
      f.write.listScheduledWorkouts('user', '2099-11-22', '2099-11-23'),
    ).resolves.toEqual({ inPlan: [], independent: [] });
  });

  it('does not overwrite a newer load when the prescription changes during calculation', async () => {
    const plan = await active();
    const id = plan.workouts[0].id;
    const previous = await prisma.planWorkout.findUniqueOrThrow({
      where: { id },
    });
    expect(previous.estimatedLoadComputedAt).toBeInstanceOf(Date);
    const measured = prisma.$extends({
      query: {
        planWorkout: {
          async updateMany({ args, query }) {
            await prisma.planWorkout.update({
              where: { id },
              data: { revision: { increment: 1 }, estimatedLoad: 77 },
            });
            return query(args);
          },
        },
      },
    });
    const estimator = new PlanLoadEstimatorService(
      measured as never,
      f.users,
      new WorkoutService({} as never),
      new PlanRepository(measured as never),
      new PlanWorkoutRepository(measured as never),
    );
    expect(await estimator.applyForPlan(plan.id)).toBe(0);
    await expect(
      prisma.planWorkout.findUniqueOrThrow({ where: { id } }),
    ).resolves.toMatchObject({
      revision: previous.revision + 1,
      estimatedLoad: 77,
    });
  });

  it('appends a template in input order without refetching each workout or touching earlier estimates', async () => {
    const plan = await active();
    await prisma.planWorkout.update({
      where: { id: plan.workouts[0].id },
      data: { estimatedLoad: 123 },
    });
    const operations: string[] = [];
    const measured = prisma.$extends({
      query: {
        planWorkout: {
          async $allOperations({ operation, args, query }) {
            operations.push(operation);
            const result = await query(args);
            // PostgreSQL does not promise that RETURNING preserves input order.
            if (operation === 'createManyAndReturn' && Array.isArray(result))
              result.reverse();
            return result;
          },
        },
      },
    });
    const { write } = planStartFixture(measured as unknown as PrismaClient);
    const imported = await write.appendWorkoutsToPrimaryPlan('user', {
      source: 'template',
      startDate: '2099-11-22',
      workouts: [
        {
          ...course(600),
          name: 'First',
          weekIndex: 1,
          dayIndex: 2,
          plannedSessionRpe: 6,
        },
        {
          ...course(1200),
          name: 'Second',
          weekIndex: 1,
          dayIndex: 2,
          plannedSessionRpe: 6,
        },
        {
          name: 'Third',
          weekIndex: 1,
          dayIndex: 3,
          sportType: 'RUN',
          text: 'work 20m',
        },
      ],
    });
    expect(imported).toMatchObject({
      addedCount: 3,
      overlappedDates: ['2099-11-23'],
    });
    const records = await prisma.planWorkout.findMany({
      where: { planId: plan.id },
      orderBy: [{ dayOffset: 'asc' }, { sessionIndex: 'asc' }],
      include: { steps: true },
    });
    expect(records).toHaveLength(4);
    expect(records[0].estimatedLoad).toBe(123);
    expect(records.slice(1).map((row) => row.id)).toEqual(imported.workoutIds);
    expect(records[1]).toMatchObject({
      name: 'First',
      plannedDurationSeconds: 600,
      estimatedLoad: 10,
      sessionIndex: 2,
    });
    expect(records[2]).toMatchObject({
      name: 'Second',
      plannedDurationSeconds: 1200,
      estimatedLoad: 20,
      sessionIndex: 3,
    });
    expect(records[3]).toMatchObject({
      name: 'Third',
      plannedDurationSeconds: 1200,
      sessionIndex: 1,
      steps: [{ durationValue: 1200 }],
      estimatedLoadComputedAt: expect.any(Date),
    });
    expect(
      operations.filter((operation) => operation === 'findUnique'),
    ).toHaveLength(0);
    expect(
      operations.filter((operation) => operation === 'createManyAndReturn'),
    ).toHaveLength(1);
    expect(
      operations.filter((operation) => operation === 'update'),
    ).toHaveLength(0);
  });

  it('sums only visible sessions per date, including historical courses outside the edited plan', async () => {
    const plan = await active();
    const tooLong = await seedLegacyWorkout(prisma, {
      scheduledDate: '2099-11-23',
      durationSeconds: 2400,
    });
    const ignored = await seedLegacyWorkout(prisma, {
      scheduledDate: '2099-11-24',
      durationSeconds: 4800,
    });
    await prisma.planWorkout.update({
      where: { id: ignored.id },
      data: { status: 'SKIPPED' },
    });
    const validate = () =>
      prisma.$transaction((tx) =>
        f.calendarValidation.assertStored(
          'user',
          [tooLong.id, ignored.id, plan.workouts[0].id],
          tx,
        ),
      );
    await expect(validate()).rejects.toMatchObject({
      response: { issues: [{ code: 'DAILY_TIME_BUDGET', date: '2099-11-23' }] },
    });
    await prisma.planWorkout.update({
      where: { id: tooLong.id },
      data: { status: 'MOVED' },
    });
    await expect(validate()).resolves.toBeUndefined();
  });

  it('checks edited sessions as a batch before swapping their positions and preserves their RPE', async () => {
    const plan = await active();
    const first = plan.workouts[0].id;
    const second = (
      await f.write.createPlanWorkout('user', plan.id, {
        ...course(),
        scheduledDate: '2099-11-24',
      })
    ).workout.id;
    await prisma.planWorkout.update({
      where: { id: first },
      data: { plannedSessionRpe: 4 },
    });
    let individualReads = 0;
    const measured = prisma.$extends({
      query: {
        planWorkout: {
          async findUnique({ args, query }) {
            individualReads++;
            return query(args);
          },
        },
      },
    });
    const { write } = planStartFixture(measured as unknown as PrismaClient);
    const edit = (id: string, dayIndex: number) => ({
      ...course(),
      id,
      weekIndex: 1,
      dayIndex,
    });
    const changed = await write.updatePlan('user', plan.id, {
      workouts: [edit(first, 3), edit(second, 2)],
    });
    expect(changed.plan.workouts).toMatchObject([
      { id: second, scheduledDate: '2099-11-23' },
      { id: first, scheduledDate: '2099-11-24', plannedSessionRpe: 4 },
    ]);
    expect(individualReads).toBe(0);
    await prisma.planWorkout.update({
      where: { id: second },
      data: { status: 'DONE' },
    });
    await expect(
      write.updatePlan('user', plan.id, {
        workouts: [edit(first, 2), edit(second, 3)],
      }),
    ).rejects.toThrow('Only planned workouts can be changed');
    await expect(
      prisma.planWorkout.findUniqueOrThrow({ where: { id: first } }),
    ).resolves.toMatchObject({
      scheduledDate: new Date('2099-11-24'),
    });
  });

  it('rejects a legacy create request that exceeds the athlete daily budget and preserves the existing calendar', async () => {
    await active();
    await expect(
      f.write.createIndependentWorkout('user', course(2400)),
    ).rejects.toMatchObject({
      response: {
        code: 'PLAN_SCHEDULE_INVALID',
        issues: expect.arrayContaining([
          { code: 'DAILY_TIME_BUDGET', date: '2099-11-23' },
        ]),
      },
    });
    expect(
      (await f.write.listScheduledWorkouts('user', '2099-11-23', '2099-11-23'))
        .inPlan,
    ).toHaveLength(1);
  });
  it('allows deliberate multiple sessions when their combined duration meets the budget', async () => {
    await active();
    const added = await f.write.createIndependentWorkout('user', course(1800));
    expect(added.workout?.scheduledDate).toBe('2099-11-23');
    const calendar = await f.write.listScheduledWorkouts(
      'user',
      '2099-11-23',
      '2099-11-23',
    );
    expect(calendar.inPlan).toHaveLength(2);
    expect(calendar.inPlan[1]).toMatchObject({
      id: added.workout!.id,
      planId: calendar.inPlan[0].planId,
      sessionIndex: 2,
    });
    expect(calendar.independent).toHaveLength(0);
  });
  it('accepts an unknown-duration session: only known time counts against the budget', async () => {
    await active();
    await f.write.createIndependentWorkout('user', course(null));
    expect(
      (await f.write.listScheduledWorkouts('user', '2099-11-23', '2099-11-23'))
        .inPlan,
    ).toHaveLength(2);
    // Known time on the same date is still bounded.
    await expect(
      f.write.createIndependentWorkout('user', course(2400)),
    ).rejects.toMatchObject({
      response: { issues: [{ code: 'DAILY_TIME_BUDGET', date: '2099-11-23' }] },
    });
  });
  it('starts a plan whose RACE-week goal event exceeds the ordinary daily budget', async () => {
    const draft = (weekPhases: string[]) =>
      f.service.createPlan('user', {
        title: 'Goal event',
        periodWeeks: 2,
        generationMetadata: {
          qualityContract: { maxDailyMinutes: 60, weekPhases },
        },
        workouts: [
          { ...course(), weekIndex: 1, dayIndex: 2 },
          { ...course(8040), weekIndex: 2, dayIndex: 6 },
        ],
      });
    const start = (id: string) =>
      f.write.activatePlan('user', id, '2099-11-22', undefined, {
        validatedStartPreview: true,
      });
    await expect(draft(['BUILD', 'BUILD'])).rejects.toMatchObject({
      response: { code: 'PLAN_QUALITY_INVALID' },
    });
    const { plan } = await draft(['BUILD', 'RACE']);
    await start(plan.id);
    const raceDay = await f.write.listScheduledWorkouts(
      'user',
      '2099-12-04',
      '2099-12-04',
    );
    expect(raceDay.inPlan).toHaveLength(1);
  });
  it.each(['add', 'create', 'batch', 'single'])(
    'validates the combined independent and plan duration at the %s entry',
    async (entry) => {
      const plan = await active();
      await seedLegacyWorkout(prisma, { scheduledDate: '2099-11-23' });
      const workout = {
        ...course(2400),
        weekIndex: 1,
        dayIndex: 2,
        sessionIndex: 2,
      };
      const mutation =
        entry === 'add'
          ? f.write.addWorkout('user', plan.id, workout)
          : entry === 'create'
            ? f.write.createPlanWorkout('user', plan.id, course(2400))
            : entry === 'single'
              ? f.write.updateWorkout('user', plan.id, plan.workouts[0].id, {
                  ...workout,
                  sessionIndex: 1,
                })
              : f.write.updateWorkouts('user', plan.id, [
                  {
                    workoutId: plan.workouts[0].id,
                    dto: { ...workout, sessionIndex: 1 },
                  },
                ]);
      await expect(mutation).rejects.toMatchObject({
        response: {
          issues: expect.arrayContaining([
            { code: 'DAILY_TIME_BUDGET', date: '2099-11-23' },
          ]),
        },
      });
      const calendar = await f.write.listScheduledWorkouts(
        'user',
        '2099-11-23',
        '2099-11-23',
      );
      expect(calendar.inPlan).toHaveLength(1);
      expect(calendar.inPlan[0].summary?.durationSeconds).toBe(1800);
    },
  );
  it('enforces the primary plan daily budget when moving an unattached historical course', async () => {
    await active();
    const legacy = await seedLegacyWorkout(prisma, {
      scheduledDate: '2099-11-24',
      durationSeconds: 2400,
    });
    await expect(
      f.write.updateIndependentWorkout('user', legacy.id, {
        ...course(2400),
        expectedRevision: legacy.revision,
      }),
    ).rejects.toMatchObject({
      response: { issues: [{ code: 'DAILY_TIME_BUDGET', date: '2099-11-23' }] },
    });
    expect(
      (await f.write.getIndependentWorkoutDetail('user', legacy.id)).workout,
    ).toMatchObject({ scheduledDate: '2099-11-24', revision: legacy.revision });
  });
  it('keeps a plan rest rule local while enforcing it when an independent course is attached', async () => {
    const plan = await active();
    await f.service.updatePlan('user', plan.id, {
      scheduleConstraints: {
        version: 1,
        revision: 1,
        calendarTimeZone: 'UTC',
        fixedRestWeekdays: [3],
        unavailableDates: ['2099-11-25'],
        availableDateOverrides: ['2099-12-02'],
        effectiveFrom: '2099-11-23',
        confirmation: { source: 'USER', reference: 'athlete-request' },
      },
      qualityContractTransition: { mode: 'INHERIT' },
    });
    const independent = await seedLegacyWorkout(prisma, {
      scheduledDate: '2099-11-25',
    });
    await expect(
      f.write.attachWorkoutToPlan('user', plan.id, independent.id),
    ).rejects.toMatchObject({
      response: {
        issues: expect.arrayContaining([
          {
            code: 'UNAVAILABLE_DATE',
            date: '2099-11-25',
            workoutId: independent.id,
          },
        ]),
      },
    });
    expect(
      (await f.write.getIndependentWorkoutDetail('user', independent.id))
        .workout!.planId,
    ).toBeNull();
    await prisma.$executeRawUnsafe("INSERT INTO t_user(id) VALUES ('other')");
    const other = await f.service.createPlan('other', {
      title: 'Other local rules',
      periodWeeks: 2,
      workouts: [{ ...course(), weekIndex: 1, dayIndex: 2 }],
    });
    await prisma.plan.update({
      where: { id: other.plan.id },
      data: {
        status: 'PAUSED',
        startDate: new Date('2099-11-22'),
        endDate: new Date('2099-12-05'),
        activationTimezone: 'UTC',
      },
    });
    await prisma.planWorkout.updateMany({
      where: { planId: other.plan.id },
      data: { scheduledDate: new Date('2099-11-23') },
    });
    await expect(
      f.write.createPlanWorkout('other', other.plan.id, {
        ...course(),
        scheduledDate: '2099-11-25',
      }),
    ).resolves.toMatchObject({
      workout: { planId: other.plan.id, scheduledDate: '2099-11-25' },
    });
    await expect(
      f.write.createPlanWorkout('user', plan.id, {
        ...course(),
        scheduledDate: '2099-12-02',
      }),
    ).resolves.toMatchObject({
      workout: { planId: plan.id, scheduledDate: '2099-12-02' },
    });
  });
  (process.env.PLAN_SYNC_TEST_NATIVE_POSTGRES_BIN ? it : it.skip)(
    'serializes legacy and plan additions through the same athlete lock',
    async () => {
      const plan = await active();
      let held!: () => void, release!: () => void;
      const locked = new Promise<void>((done) => (held = done));
      const gate = new Promise<void>((done) => (release = done));
      const first = prisma.$transaction(
        async (tx) => {
          await f.write.createIndependentWorkoutInTransaction(
            'user',
            course(1800),
            tx,
          );
          held();
          await gate;
        },
        { timeout: 15000 },
      );
      await locked;
      const second = f.write
        .addWorkout('user', plan.id, {
          ...course(1800),
          weekIndex: 1,
          dayIndex: 2,
          sessionIndex: 2,
        })
        .then(
          () => true,
          () => false,
        );
      try {
        let blocked = false;
        for (let i = 0; i < 100; i++) {
          const rows = await prisma.$queryRaw<
            Array<{ blocked: boolean }>
          >`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE cardinality(pg_blocking_pids(pid))>0) AS blocked`;
          if (rows[0].blocked) {
            blocked = true;
            break;
          }
          await new Promise((done) => setTimeout(done, 10));
        }
        expect(blocked).toBe(true);
      } finally {
        release();
        await first;
      }
      expect(await second).toBe(false);
      const calendar = await f.write.listScheduledWorkouts(
        'user',
        '2099-11-23',
        '2099-11-23',
      );
      expect(calendar.inPlan).toHaveLength(2);
      expect(calendar.independent).toHaveLength(0);
    },
  );

  function importer() {
    const workouts = new PlanWorkoutRepository(prisma as never);
    const plans = new PlanRepository(prisma as never);
    const codec = new WorkoutService({} as never);
    const loads = new PlanLoadEstimatorService(
      prisma as never,
      f.users,
      codec,
      plans,
      workouts,
    );
    return new PlanExternalSyncService(
      prisma as never,
      codec,
      loads,
      plans,
      workouts,
      new PlanActivityLinkRepository(prisma as never),
      new PlanWorkoutMutabilityPolicy(),
      f.users,
      new PlanCalendarValidationService(new PlanCalendarRepository()),
    );
  }
  it('checks imported independent courses before creating a device mapping', async () => {
    await active();
    const sync = importer();
    await expect(
      sync.createIndependentWorkout(
        {
          userId: 'user',
          scheduledDate: new Date('2099-11-23'),
          sportType: 'RUN',
          structureKind: 'FREEFORM',
          text: 'Easy session',
          plannedDurationSeconds: 2400,
          blocks: [],
        },
        (w) => ({
          userId: 'user',
          provider: 'intervals_icu',
          externalEventId: 'remote',
          planWorkoutId: w.id,
        }),
      ),
    ).rejects.toMatchObject({
      response: { issues: [{ code: 'DAILY_TIME_BUDGET', date: '2099-11-23' }] },
    });
    const calendar = await f.write.listScheduledWorkouts(
      'user',
      '2099-11-23',
      '2099-11-23',
    );
    expect(calendar.inPlan).toHaveLength(1);
    expect(calendar.independent).toHaveLength(0);
    expect(await prisma.planWorkoutExternalMapping.count()).toBe(0);
  });
  it('rolls back an imported date change and its revision when the target day exceeds the budget', async () => {
    const plan = await active();
    const sync = importer();
    const source = await sync.createIndependentWorkout({
      userId: 'user',
      scheduledDate: new Date('2099-11-24'),
      sportType: 'RUN',
      structureKind: 'FREEFORM',
      text: 'Easy session',
      plannedDurationSeconds: 2400,
      blocks: [],
    });
    await expect(
      sync.updateImportedWorkout({
        userId: 'user',
        workoutId: source.id,
        preferredSessionIndex: 1,
        scheduledDate: new Date('2099-11-23'),
        targetPlanId: null,
        targetPlanStartDate: null,
        sportType: 'RUN',
        status: 'PLANNED',
        structureKind: 'FREEFORM',
        text: 'Easy session',
        plannedDurationSeconds: 2400,
        blocks: [],
        dayOffset: 0,
      }),
    ).rejects.toMatchObject({
      response: { issues: [{ code: 'DAILY_TIME_BUDGET', date: '2099-11-23' }] },
    });
    expect(
      (await f.write.getWorkoutDetail('user', plan.id, source.id)).workout,
    ).toMatchObject({
      planId: plan.id,
      scheduledDate: '2099-11-24',
      revision: source.revision,
    });
  });
  it('attaches a deliberate same-day session without counting it twice', async () => {
    const plan = await active();
    const independent = await seedLegacyWorkout(prisma, {
      scheduledDate: '2099-11-23',
    });
    await expect(
      f.write.attachWorkoutToPlan('user', plan.id, independent.id),
    ).resolves.toMatchObject({
      workout: { id: independent.id, planId: plan.id },
    });
    const calendar = await f.write.listScheduledWorkouts(
      'user',
      '2099-11-23',
      '2099-11-23',
    );
    expect(calendar.inPlan).toHaveLength(2);
    expect(calendar.independent).toHaveLength(0);
  });
  it('stores new local plan availability without silently adopting or changing an independent course', async () => {
    const plan = await active();
    const independent = await seedLegacyWorkout(prisma, {
      scheduledDate: '2099-11-25',
    });
    await expect(
      f.service.updatePlan('user', plan.id, {
        scheduleConstraints: {
          version: 1,
          revision: 1,
          calendarTimeZone: 'UTC',
          fixedRestWeekdays: [3],
          unavailableDates: [],
          availableDateOverrides: [],
          effectiveFrom: '2099-11-23',
          confirmation: { source: 'USER', reference: 'new-availability' },
        },
        qualityContractTransition: { mode: 'INHERIT' },
      }),
    ).resolves.toMatchObject({
      plan: {
        generationMetadata: { scheduleConstraints: { fixedRestWeekdays: [3] } },
      },
    });
    expect(
      (await f.write.getIndependentWorkoutDetail('user', independent.id))
        .workout,
    ).toMatchObject({ planId: null, scheduledDate: '2099-11-25' });
  });
  it.each(['DONE', 'SKIPPED'] as const)(
    'uses the protected %s course correctly in the daily total',
    async (status) => {
      const plan = await active();
      await f.write.updateWorkoutStatus(
        'user',
        plan.id,
        plan.workouts[0].id,
        status,
      );
      const adding = f.write.createIndependentWorkout(
        'user',
        course(status === 'DONE' ? 2400 : 3600),
      );
      if (status === 'DONE')
        await expect(adding).rejects.toMatchObject({
          response: {
            issues: [{ code: 'DAILY_TIME_BUDGET', date: '2099-11-23' }],
          },
        });
      else
        await expect(adding).resolves.toMatchObject({
          workout: { scheduledDate: '2099-11-23' },
        });
      expect(
        (await f.service.getPlanDetail('user', plan.id)).plan!.workouts[0],
      ).toMatchObject({ id: plan.workouts[0].id, status });
    },
  );
  it('rejects a second plan without hiding or double counting primary courses', async () => {
    const source = await active();
    await expect(
      f.service.createPlan('user', {
        title: 'Second plan',
        periodWeeks: 1,
        workouts: [{ ...course(), weekIndex: 1, dayIndex: 1 }],
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
    const added = await f.write.createIndependentWorkout('user', course(1800));
    const calendar = await f.write.listScheduledWorkouts(
      'user',
      '2099-11-23',
      '2099-11-23',
    );
    expect(calendar.inPlan).toMatchObject([
      { id: source.workouts[0].id, planId: source.id },
      { id: added.workout!.id, planId: source.id },
    ]);
    expect(calendar.independent).toHaveLength(0);
  });
});
