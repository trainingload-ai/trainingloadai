import { UnprocessableEntityException } from '@nestjs/common';
import { fork, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { planStartFixture } from './plan-start.fixture';
import { PlanCalendarDraftService } from '../application/plan-calendar-draft.service';
import { PlanStartRepository } from '../persistence/plan-start.repository';
import { WorkoutDefinitionService } from '@/api/workout/workout-definition.service';
import { WorkoutService } from '@/api/workout/workout.service';
import { PlanWorkoutRepository } from '../persistence/plan-workout.repository';
import { WorkoutPersistenceService } from '../persistence/workout-persistence.service';

describe('durable calendar workspace / PostgreSQL', () => {
  let database: ChildProcess;
  let prisma: PrismaClient;
  let f: ReturnType<typeof planStartFixture>;
  let drafts: PlanCalendarDraftService;
  beforeAll(async () => {
    database = fork(
      resolve(__dirname, '../../ai/core/spec/coach-run-postgres.mjs'),
      [],
      { execArgv: [], stdio: ['ignore', 'inherit', 'inherit', 'ipc'] },
    );
    const server = await new Promise<{ address: string }>((done, reject) => {
      database.once('message', done);
      database.once('error', reject);
      database.once('exit', (code) =>
        reject(new Error(`Database exited ${code}`)),
      );
    });
    prisma = new PrismaClient({
      datasourceUrl: `postgresql://postgres:postgres@${server.address}/postgres?connection_limit=1&sslmode=disable`,
    });
    await prisma.$connect();
    f = planStartFixture(prisma);
    const codec = f.codecs;
    // The fixture exposes its actual registry; use the same production codecs for draft snapshots.
    drafts = new PlanCalendarDraftService(
      prisma as never,
      new PlanStartRepository(),
      f.starts,
      new WorkoutService({} as never),
      new WorkoutDefinitionService(codec),
      new WorkoutPersistenceService(new PlanWorkoutRepository(prisma as never)),
    );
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
    await prisma.$executeRawUnsafe(
      "INSERT INTO t_user(id) VALUES ('user'),('other')",
    );
  });
  async function plan() {
    const result = await f.service.createPlan('user', {
      title: '44-week plan',
      periodWeeks: 44,
      workouts: Array.from({ length: 44 }, (_, i) => ({
        weekIndex: i + 1,
        dayIndex: 2,
        sportType: 'SWIM',
        name: `Swim ${i + 1}`,
        definition: {
          kind: 'FREEFORM',
          version: 1,
          source: 'STRUCTURE',
          structure: {
            kind: 'FREEFORM',
            version: 1,
            text: 'Technique',
            durationSeconds: 1800,
          },
        },
      })),
    });
    await f.write.activatePlan(
      'user',
      result.plan.id,
      '2099-11-23',
      undefined,
      { validatedStartPreview: true },
    );
    return result.plan.id;
  }
  it('does not apply a validated draft when the coaching reply has not completed', async () => {
    const planId = await plan();
    let d = await drafts.begin('user', planId);
    const course = (await prisma.planWorkout.findMany({where:{planId},orderBy:{dayOffset:'asc'}}))[0];
    d = await drafts.patch('user',planId,d.id,d.revision,[{kind:'UPDATE',workoutId:course.id,expectedRevision:course.revision,targetDate:'2099-11-25'}]);
    d = await drafts.review('user',planId,d.id,d.revision,{runId:'unfinished-run',attemptId:'unfinished-attempt'});
    expect(d.stage).toBe('READY');
    await prisma.planCalendarDraft.update({where:{id:d.id},data:{data:JSON.parse(JSON.stringify({...d,stage:'CHECKING',checkingCoach:d.review!.coaching,review:undefined}))}});
    d = await drafts.resume('user',planId,d.id,d.revision,undefined,undefined,{runId:'resumed-run',attemptId:'resumed-attempt'});
    expect(d.review?.coaching).toEqual({runId:'resumed-run',attemptId:'resumed-attempt'});
    expect((await drafts.current('user',planId))?.review?.coachAssessmentComplete).toBe(false);
    await expect(drafts.confirm('user',planId,d.id,d.revision)).rejects.toThrow('Wait for the coach assessment');
    const unchanged = await prisma.planWorkout.findUniqueOrThrow({where:{id:course.id}});
    expect(unchanged.scheduledDate).toEqual(course.scheduledDate);
  });
  it('retains the actual blocking issue instead of drowning it in duration warnings', async () => {
    const planId = await plan();
    let d = await drafts.begin('user', planId);
    const course = (
      await prisma.planWorkout.findMany({
        where: { planId },
        orderBy: { dayOffset: 'asc' },
      })
    )[0];
    d = await drafts.patch('user', planId, d.id, d.revision, [
      {
        kind: 'UPDATE',
        workoutId: course.id,
        expectedRevision: course.revision,
        targetDate: '2099-11-25',
      },
    ]);
    const review = jest
      .spyOn(f.starts, 'reviewWorkingCalendarDraft')
      .mockRejectedValueOnce(
        new UnprocessableEntityException({
          code: 'PLAN_QUALITY_INVALID',
          issues: [
            { code: 'UNKNOWN_DURATION', severity: 'WARNING', weekIndex: 1 },
            {
              code: 'WEEK_TARGET_TRAINING_DAYS',
              severity: 'ERROR',
              weekIndex: 5,
            },
          ],
        }),
      );
    try {
      d = await drafts.review('user', planId, d.id, d.revision);
      expect(d.stage).toBe('NEEDS_ATTENTION');
      expect(d.issues).toEqual([
        { code: 'WEEK_TARGET_TRAINING_DAYS', weekIndex: 5 },
      ]);
      expect(d.edits).toHaveLength(1);
    } finally {
      review.mockRestore();
    }
  });
  it('recovers the same draft across entry points, moves the complete scope and applies only the reviewed revision', async () => {
    const planId = await plan();
    let d = await drafts.begin('user', planId);
    expect((await drafts.begin('user', planId)).id).toBe(d.id);
    expect(await drafts.current('other', planId)).toBeNull();
    const counts: number[] = [];
    d = await drafts.operate(
      'user',
      planId,
      d.id,
      d.revision,
      'message-1',
      { kind: 'MOVE', selection: { weekdays: [2] }, targetWeekdays: [3] },
      async (v) => {
        counts.push(v.edits.length);
      },
    );
    expect(d.edits).toHaveLength(44);
    expect(counts).toContain(4);
    expect(counts.at(-1)).toBe(44);
    const saved = await drafts.current('user', planId);
    expect(saved?.id).toBe(d.id);
    const repeat = await drafts.operate(
      'user',
      planId,
      d.id,
      d.revision,
      'message-1',
      { kind: 'MOVE', selection: { weekdays: [2] }, targetWeekdays: [3] },
    );
    expect(repeat.revision).toBe(d.revision);
    expect(repeat.edits).toEqual(d.edits);
    const before = await prisma.planWorkout.findMany({
      where: { planId },
      orderBy: { dayOffset: 'asc' },
    });
    expect(before[0].dayOffset).toBe(1);
    await prisma.planCalendarDraft.update({
      where: { id: d.id },
      data: { data: JSON.parse(JSON.stringify({ ...d, stage: 'CHECKING' })) },
    });
    d = await drafts.resume('user', planId, d.id, d.revision);
    expect(d.stage).toBe('READY');
    await expect(
      drafts.confirm('user', planId, d.id, d.revision - 1),
    ).rejects.toThrow();
    d = await drafts.confirm('user', planId, d.id, d.revision);
    expect(d.stage).toBe('APPLIED');
    expect(d.receipt?.changedWorkoutCount).toBe(44);
    const after = await prisma.planWorkout.findMany({
      where: { planId },
      orderBy: { dayOffset: 'asc' },
    });
    expect(after[0].dayOffset).toBe(2);
    expect(after.map((w) => w.name)).toEqual(before.map((w) => w.name));
    expect(await drafts.current('user', planId)).toBeNull();
    expect(
      (await drafts.confirm('user', planId, d.id, d.revision)).receipt,
    ).toEqual(d.receipt);
  }, 30000);
  it('retains invalid drafts, invalidates obsolete reviews, and composes deletion with rescheduling', async () => {
    const planId = await plan();
    let d = await drafts.begin('user', planId);
    const course = (
      await prisma.planWorkout.findMany({
        where: { planId },
        orderBy: { dayOffset: 'asc' },
      })
    )[0];
    await prisma.plan.update({
      where: { id: planId },
      data: {
        generationMetadata: {
          scheduleConstraints: {
            version: 1,
            revision: 1,
            calendarTimeZone: 'UTC',
            fixedRestWeekdays: [5],
            unavailableDates: [],
            availableDateOverrides: [],
            effectiveFrom: '2099-11-23',
            confirmation: { source: 'USER', reference: 'availability' },
          },
        },
      },
    });
    d = await drafts.patch('user', planId, d.id, d.revision, [
      {
        kind: 'UPDATE',
        workoutId: course.id,
        expectedRevision: course.revision,
        targetDate: '2099-11-27',
      },
    ]);
    d = await drafts.review('user', planId, d.id, d.revision);
    expect(d.stage).toBe('NEEDS_ATTENTION');
    expect(d.edits).toHaveLength(1);
    expect(d.issues).toEqual(
      expect.arrayContaining([{ code: 'FIXED_REST_DAY', date: '2099-11-27' }]),
    );
    d = await drafts.operate('user', planId, d.id, d.revision, 'all-tuesdays', {
      kind: 'MOVE',
      selection: { weekdays: [2] },
      targetWeekdays: [3],
      fixedRestWeekdays: [2, 5],
    });
    // The deliberately invalid Friday remains in the draft until explicitly repaired.
    d = await drafts.patch('user', planId, d.id, d.revision, [
      {
        kind: 'UPDATE',
        workoutId: course.id,
        expectedRevision: course.revision,
        targetDate: '2099-11-25',
      },
    ]);
    d = await drafts.review('user', planId, d.id, d.revision);
    expect(d.stage).toBe('READY');
    const prior = d.review!;
    await expect(
      f.starts.confirmCalendarAdjustment(
        'user',
        planId,
        prior.adjustmentId,
        prior.versionId,
      ),
    ).rejects.toThrow();
    d = await drafts.operate('user', planId, d.id, d.revision, 'delete-one', {
      kind: 'DELETE',
      selection: { workoutIds: [course.id] },
    });
    expect(
      (
        await prisma.planProposalPreview.findUniqueOrThrow({
          where: { id: prior.versionId },
        })
      ).discardedAt,
    ).not.toBeNull();
    expect(d.edits.filter((e) => e.kind === 'DELETE')).toHaveLength(1);
    expect(d.edits).toHaveLength(44);
    d = await drafts.review('user', planId, d.id, d.revision);
    expect(d.stage).toBe('READY');
    d = await drafts.confirm('user', planId, d.id, d.revision);
    expect(d.receipt?.deletedWorkoutCount).toBe(1);
    const current = await prisma.plan.findUniqueOrThrow({
      where: { id: planId },
    });
    expect(current.generationMetadata).toMatchObject({
      scheduleConstraints: { revision: 2, fixedRestWeekdays: [2, 5] },
    });
  }, 30000);
  it('previews skips in the same draft and preserves course identity and prescription after confirmation', async () => {
    const planId = await plan();
    const rows = await prisma.planWorkout.findMany({
      where: { planId },
      orderBy: { dayOffset: 'asc' },
    });
    let d = await drafts.begin('user', planId);
    d = await drafts.operate('user', planId, d.id, d.revision, 'skip-two', {
      kind: 'SKIP',
      selection: { workoutIds: rows.slice(0, 2).map((w) => w.id) },
    });
    expect(d.edits).toHaveLength(2);
    expect(d.edits.every((e) => e.kind === 'SKIP')).toBe(true);
    d = await drafts.undo('user', planId, d.id, d.revision, [rows[0].id]);
    expect(d.edits).toHaveLength(1);
    d = await drafts.operate('user', planId, d.id, d.revision, 'skip-again', {
      kind: 'SKIP',
      selection: { workoutIds: [rows[0].id] },
    });
    expect(d.edits).toHaveLength(2);
    expect(
      (
        await prisma.planWorkout.findUniqueOrThrow({
          where: { id: rows[0].id },
        })
      ).status,
    ).toBe('PLANNED');
    d = await drafts.review('user', planId, d.id, d.revision);
    expect(d.stage).toBe('READY');
    d = await drafts.confirm('user', planId, d.id, d.revision);
    expect(d.receipt?.skippedWorkoutCount).toBe(2);
    expect(d.receipt?.deletedWorkoutCount).toBe(0);
    const after = await prisma.planWorkout.findMany({
      where: { planId },
      orderBy: { dayOffset: 'asc' },
    });
    expect(after).toHaveLength(44);
    expect(after.slice(0, 2).map((w) => w.status)).toEqual([
      'SKIPPED',
      'SKIPPED',
    ]);
    expect(after.map((w) => [w.id, w.text, w.scheduledDate])).toEqual(
      rows.map((w) => [w.id, w.text, w.scheduledDate]),
    );
  }, 30000);
  it('can skip every course without deleting an empty fixed-plan candidate', async () => {
    const planId = await plan();
    let d = await drafts.begin('user', planId);
    d = await drafts.operate('user', planId, d.id, d.revision, 'skip-all', {
      kind: 'SKIP',
      selection: { weekdays: [2] },
    });
    d = await drafts.review('user', planId, d.id, d.revision);
    expect(d.stage).toBe('READY');
    d = await drafts.confirm('user', planId, d.id, d.revision);
    expect(d.receipt?.skippedWorkoutCount).toBe(44);
    expect(
      await prisma.planWorkout.count({ where: { planId, status: 'SKIPPED' } }),
    ).toBe(44);
  }, 30000);
  it('does not revive an undone prescription when moving the same course again', async () => {
    const planId = await plan();
    const row = await prisma.planWorkout.findFirstOrThrow({
      where: { planId },
    });
    let d = await drafts.begin('user', planId);
    d = await drafts.patch('user', planId, d.id, d.revision, [
      {
        kind: 'UPDATE',
        workoutId: row.id,
        expectedRevision: row.revision,
        targetDate: row.scheduledDate!.toISOString().slice(0, 10),
        workout: {
          sportType: 'SWIM',
          name: 'Undone prescription',
          definition: {
            kind: 'FREEFORM',
            version: 1,
            source: 'STRUCTURE',
            structure: {
              kind: 'FREEFORM',
              version: 1,
              text: 'Undone workout',
              durationSeconds: 900,
            },
          },
        },
      },
    ]);
    d = await drafts.undo('user', planId, d.id, d.revision, [row.id]);
    expect(d.afterWorkouts?.[row.id]).toBeUndefined();
    expect(d.workouts[row.id]).toBeUndefined();
    d = await drafts.patch('user', planId, d.id, d.revision, [
      {
        kind: 'UPDATE',
        workoutId: row.id,
        expectedRevision: row.revision,
        targetDate: '2099-11-25',
      },
    ]);
    expect(d.afterWorkouts?.[row.id]).toBeUndefined();
    expect(d.workouts[row.id]).toMatchObject({
      name: row.name,
      text: row.text,
    });
    d = await drafts.review('user', planId, d.id, d.revision);
    expect(d.stage).toBe('READY');
    await drafts.confirm('user', planId, d.id, d.revision);
    expect(
      await prisma.planWorkout.findUniqueOrThrow({ where: { id: row.id } }),
    ).toMatchObject({ name: row.name, text: row.text });
  }, 30000);
  it('keeps interrupted progress and resumes the frozen postponement only once', async () => {
    const planId = await plan();
    const initial = await drafts.begin('user', planId);
    const abort = new AbortController();
    await expect(
      drafts.operate(
        'user',
        planId,
        initial.id,
        initial.revision,
        'postpone-1',
        { kind: 'POSTPONE', selection: { weekdays: [2] }, days: 1 },
        async (v) => {
          if (v.edits.length === 4) abort.abort();
        },
        abort.signal,
      ),
    ).rejects.toThrow();
    let d = (await drafts.current('user', planId))!;
    expect(d.edits).toHaveLength(4);
    expect(d.stage).toBe('ARRANGING');
    d = await drafts.resume('user', planId, d.id, d.revision);
    expect(d.edits).toHaveLength(44);
    expect(d.stage).toBe('EDITING');
    expect(
      d.edits.every(
        (e) => e.kind === 'UPDATE' && new Date(e.targetDate).getUTCDay() === 3,
      ),
    ).toBe(true);
    const stale = d;
    await drafts.discard('user', planId, d.id, d.revision);
    await expect(
      drafts.patch('user', planId, stale.id, stale.revision, stale.edits),
    ).rejects.toThrow();
    expect((await drafts.begin('user', planId)).id).not.toBe(stale.id);
  }, 30000);
});
