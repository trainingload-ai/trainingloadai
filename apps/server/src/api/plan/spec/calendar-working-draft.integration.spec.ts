import { pendingCalendarCoursePreviews } from '@/api/ai/pending-calendar-course-previews';
import { UnprocessableEntityException } from '@nestjs/common';
import { fork, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { planStartFixture } from './plan-start.fixture';
import { PlanCalendarDraftService } from '../application/plan-calendar-draft.service';
import { WorkoutDefinitionService } from '@/api/workout/workout-definition.service';
import { PlanWorkoutRepository } from '../persistence/plan-workout.repository';
import { CoachBranchingService } from '@/api/ai/coach-branching.service';
import { PlanCalendarDraftController } from '../controllers/plan-calendar-draft.controller';
import { CalendarMarkersController } from '../controllers/calendar-markers.controller';
import { PlanController } from '../controllers/plan.controller';
jest.mock('@/oauth/oauth-hybrid-auth.guard', () => ({
  OAuthHybridAuthGuard: class {},
}));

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
    drafts = f.drafts;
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
  it('writes a mixed calendar marker batch in a bounded number of statements and preserves marker identity', async () => {
    let statements = 0;
    const measured = prisma.$extends({
      query: {
        calendarDayMarker: {
          $allOperations({ args, query }) {
            statements += 1;
            return query(args);
          },
        },
      },
    });
    const markers = new CalendarMarkersController(
      measured as never,
      new PlanWorkoutRepository(prisma as never),
    );
    const dates = Array.from({ length: 60 }, (_, i) =>
      new Date(Date.UTC(2099, 10, i + 1)).toISOString().slice(0, 10),
    );
    const first = await markers.upsertDayMarkersBatch('user', {
      dates: [dates[0]],
      type: 'NOTE',
      note: 'Old note',
    });
    await markers.upsertDayMarkersBatch('other', {
      dates: [dates[0]],
      type: 'REST',
    });

    statements = 0;
    const saved = await markers.upsertDayMarkersBatch('user', {
      dates: [...dates].reverse().concat(dates[0]),
      type: 'VACATION',
      note: ' Away ',
    });
    expect(statements).toBeLessThanOrEqual(2);
    expect(saved.markers.map((row) => row.date)).toEqual(dates);
    expect(saved.markers[0]).toEqual({
      id: first.markers[0].id,
      date: dates[0],
      type: 'VACATION',
      note: 'Away',
      source: 'MANUAL',
    });
    expect((await markers.listDayMarkers('user')).markers).toEqual(
      saved.markers,
    );
    expect((await markers.listDayMarkers('other')).markers).toMatchObject([
      { date: dates[0], type: 'REST' },
    ]);
    expect(
      await markers.upsertDayMarkersBatch('user', { dates, type: null }),
    ).toEqual({ markers: [], cleared: 60 });
  });

  it('rejects invalid marker batches before clearing or moving a marker to a different day', async () => {
    const markers = new CalendarMarkersController(
      prisma as never,
      new PlanWorkoutRepository(prisma as never),
    );
    const days = ['2028-02-29', '2028-03-01'];
    const original = await markers.upsertDayMarkersBatch('user', {
      dates: days,
      type: 'SICK',
    });
    for (const batch of [
      { dates: ['2028-02-30'], type: null },
      { dates: ['2028-02-29', 'invalid'], type: null },
      { dates: ['2028-02-29'] },
    ]) {
      await expect(
        markers.upsertDayMarkersBatch('user', batch),
      ).rejects.toMatchObject({ status: 400 });
    }
    await expect(
      markers.listDayMarkers('user', '2028-02-30', '2028-03-02'),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      markers.listDayMarkers('user', days[1], days[0]),
    ).rejects.toMatchObject({ status: 400 });
    expect((await markers.listDayMarkers('user')).markers).toEqual(
      original.markers,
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
  it('adds, moves, and cancels a pending addition inside the shared calendar working draft without publishing early', async () => {
    const planId = await plan();
    const published = await prisma.planWorkout.count({ where: { userId: 'user' } });
    const started = await drafts.begin('user', planId);
    const candidateKey = 'a1111111-1111-4111-8111-111111111111';
    const initial = await drafts.patch('user', planId, started.id, started.revision, [{
      kind: 'ADD',
      candidateKey,
      targetDate: '2099-11-25',
      workout: {
        sportType: 'OTHER',
        sportDefinitionCode: null,
        name: 'Mobility 15 minutes',
        notes: null,
        definition: {
          kind: 'FREEFORM',
          version: 1,
          source: 'STRUCTURE',
          structure: {
            kind: 'FREEFORM',
            version: 1,
            text: 'Gentle mobility',
            durationSeconds: 900,
          },
        },
      },
    }]);
    expect(initial.edits).toHaveLength(1);
    const addition = initial.edits[0];
    if (addition.kind !== 'ADD') throw new Error('Expected a pending addition');
    expect(addition).toMatchObject({ kind: 'ADD', targetDate: '2099-11-25', workout: { name: 'Mobility 15 minutes' } });
    expect(await f.service.listIndependentWorkoutDrafts('user')).toEqual([]);
    const moved = await drafts.patch('user', planId, initial.id, initial.revision, [{
      kind: 'UPDATE', workoutId: addition.candidateKey, expectedRevision: 0, targetDate: '2099-11-28',
    }]);
    expect(moved.edits).toEqual([{ ...addition, targetDate: '2099-11-28' }]);
    expect(moved.afterWorkouts?.[addition.candidateKey]).toMatchObject({ scheduledDate: '2099-11-28', summary: { durationSeconds: 900 } });
    expect((await drafts.current('user', planId))?.edits).toHaveLength(1);
    expect((await drafts.current('user', planId))?.revision).toBe(moved.revision);
    const movedAgain = await drafts.operate('user', planId, moved.id, moved.revision, 'move-retained', {
      kind: 'MOVE', selection: { workoutIds: [addition.candidateKey] }, targetDate: '2099-11-29',
    });
    expect(movedAgain.edits).toEqual([{ ...addition, targetDate: '2099-11-29' }]);
    expect(movedAgain.afterWorkouts?.[addition.candidateKey]).toMatchObject({ scheduledDate: '2099-11-29', summary: { durationSeconds: 900 } });
    const cancelled = await drafts.operate('user', planId, movedAgain.id, movedAgain.revision, 'cancel-retained', {
      kind: 'DELETE', selection: { workoutIds: [addition.candidateKey] },
    });
    expect(cancelled.edits).toEqual([]);
    expect(cancelled.afterWorkouts?.[addition.candidateKey]).toBeUndefined();
    expect(await prisma.planWorkout.count({ where: { userId: 'user' } })).toBe(published);
  });

  it('lists every pending course proposal without the home-feed limit or competing non-course suggestions', async () => {
    const planId = await plan();
    const context = await prisma.coachContext.upsert({
      where: { planId },
      create: { userId: 'user', planId },
      update: {},
    });
    const thread = await prisma.coachThread.create({
      data: { contextId: context.id },
    });
    const branch = await prisma.coachBranch.create({
      data: { contextId: context.id, threadId: thread.id, baseEventSeq: 0 },
    });
    for (let i = 0; i < 24; i++)
      await prisma.coachDecision.create({
        data: {
          contextId: context.id,
          branchId: branch.id,
          state: 'PROPOSED',
          riskTier: i < 12 ? 'LOW' : 'HIGH',
          decisionType:
            i === 0
              ? 'PLAN_WORKOUT_SCHEDULE'
              : i < 12
                ? 'PLAN_WORKOUT_ADD'
                : 'ACTIVITY_PLAN_LINK',
          payload:
            i === 0
              ? {
                  additions: [
                    {
                      dto: {
                        scheduledDate: '2099-11-25',
                        sportType: 'RUN',
                        name: 'Batch one',
                        text: 'work 20m',
                      },
                    },
                    {
                      dto: {
                        weekIndex: 2,
                        dayIndex: 3,
                        sportType: 'SWIM',
                        name: 'Batch two',
                        text: 'work 30m',
                      },
                    },
                  ],
                }
              : i < 12
                ? {
                    dto: {
                      scheduledDate: '2099-11-25',
                      sportType: 'RUN',
                      name: `Course ${i}`,
                      text: 'work 20m',
                    },
                  }
                : {},
        },
      });
    const coach = new CoachBranchingService(
      prisma as never,
      f.service,
      f.context,
      f.query,
      f.apply,
      f.proposals,
      undefined,
      undefined,
      drafts,
      new WorkoutDefinitionService(f.codecs),
    );
    const result = await coach.listPendingDecisions({
      userId: 'user',
      allCourseChanges: true,
    });
    expect(result.decisions).toHaveLength(12);
    expect(result.decisions[0].calendarWorkouts[0]).toMatchObject({
      id: `coach-decision:${result.decisions[0].id}:0`,
      scheduledDate: '2099-11-25',
      summary: { durationSeconds: 1200 },
    });
    expect(
      result.decisions.every((decision) =>
        ['PLAN_WORKOUT_ADD', 'PLAN_WORKOUT_SCHEDULE'].includes(
          decision.decisionType,
        ),
      ),
    ).toBe(true);
    const batch = result.decisions.find(
      (decision) => decision.decisionType === 'PLAN_WORKOUT_SCHEDULE',
    )!;
    expect(
      batch.calendarWorkouts.map((workout) => [
        workout.id,
        workout.scheduledDate,
      ]),
    ).toEqual([
      [`coach-decision:${batch.id}:0`, '2099-11-25'],
      [`coach-decision:${batch.id}:1`, '2099-12-02'],
    ]);
    expect(
      (
        await coach.listPendingDecisions({
          userId: 'other',
          allCourseChanges: true,
        })
      ).decisions,
    ).toHaveLength(0);
    await prisma.coachContext.update({
      where: { id: context.id },
      data: { headEventSeq: 1 },
    });
    const stale = await coach.listPendingDecisions({
      userId: 'user',
      allCourseChanges: true,
    });
    expect(stale.decisions.every((decision) => decision.needsRebase)).toBe(
      true,
    );
    const source = stale.decisions[0];
    const rebased = await coach.rebaseDecision({
      userId: 'user',
      decisionId: source.id,
    });
    expect(
      (
        await prisma.coachDecision.findUniqueOrThrow({
          where: { id: source.id },
        })
      ).state,
    ).toBe('PROPOSED');
    const replacement = await coach.squashBranch({
      userId: 'user',
      branchId: rebased.branch.id,
      decisionType: 'PLAN_WORKOUT_ADD',
      payload: {
        dto: {
          weekIndex: 1,
          dayIndex: 3,
          sportType: 'RUN',
          name: 'Reassessed run',
          text: 'work 20m',
        },
      },
    });
    expect(
      (
        await prisma.coachDecision.findUniqueOrThrow({
          where: { id: source.id },
        })
      ).supersededByDecisionId,
    ).toBe(replacement.decision.id);
    expect(
      (
        await coach.listPendingDecisions({
          userId: 'user',
          allCourseChanges: true,
        })
      ).decisions.find((decision) => decision.id === replacement.decision.id)
        ?.needsRebase,
    ).toBe(false);
  });
  it('restores independently generated courses across conversations and checks date conflicts in the actual confirmation route', async () => {
    const planId = await plan();
    await prisma.aiCoachSession.create({
      data: { id: 'old-chat', userId: 'user' },
    });
    await prisma.aiCoachMessage.create({
      data: {
        userId: 'user',
        sessionId: 'old-chat',
        role: 'USER',
        content: 'Create a run',
        sequence: 1,
      },
    });
    const resolvedRun = new WorkoutDefinitionService(f.codecs).resolve({
      kind: 'ENDURANCE',
      version: 1,
      source: 'TEXT',
      text: 'work 20m',
    });
    const started = await drafts.begin('user', planId);
    await drafts.patch('user', planId, started.id, started.revision, [{
      kind: 'ADD',
      candidateKey: 'b2222222-2222-4222-8222-222222222222',
      targetDate: '2099-11-25',
      workout: {
        sportType: 'RUN',
        sportDefinitionCode: null,
        name: 'New run',
        notes: null,
        definition: {
          kind: resolvedRun.kind,
          version: 1,
          source: 'STRUCTURE',
          structure: resolvedRun.structure,
        },
      },
    }]);
    await prisma.calendarDayMarker.create({
      data: { userId: 'user', date: new Date('2099-11-25'), type: 'VACATION' },
    });
    const controller = new PlanController(
      f.service,
      {} as never,
      f.starts,
      f.query,
      drafts,
    );
    expect(await controller.listIndependentWorkoutDrafts('user')).toEqual([]);
    expect(await controller.listIndependentWorkoutDrafts('other')).toEqual([]);
    const sharedController = new PlanCalendarDraftController(drafts);
    const restored = await sharedController.current('user', planId);
    expect(restored?.edits).toHaveLength(1);
    const addition = restored!.edits[0];
    if (addition.kind !== 'ADD') throw new Error('Expected a pending addition');
    expect(restored!.afterWorkouts?.[addition.candidateKey]).toMatchObject({
      planId, scheduledDate: '2099-11-25', structureKind: 'ENDURANCE', summary: { durationSeconds: 1200 },
    });
    const reviewed = await sharedController.review('user', planId, restored!.id, { revision: restored!.revision });
    expect(reviewed.stage).toBe('READY');
    await expect(sharedController.confirm('user', planId, reviewed.id, { revision: reviewed.revision })).rejects.toMatchObject({
      response: { code: 'CALENDAR_DATE_CONFLICT_CONFIRMATION_REQUIRED' },
    });
    const applied = await sharedController.confirm('user', planId, reviewed.id, {
      revision: reviewed.revision, conflictAcknowledgement: reviewed.calendarContext!.confirmationToken,
    });
    expect(applied.stage).toBe('APPLIED');
    expect(await prisma.planWorkout.findFirst({ where: { planId, name: 'New run' }, select: { planId: true } })).toEqual({ planId });
    await expect(f.service.getIndependentWorkoutDraft('user', 'retired-draft')).rejects.toMatchObject({ status: 404 });
    expect(await controller.listIndependentWorkoutDrafts('user')).toEqual([]);
    await expect(
      f.service.transitionIndependentWorkoutDraft('user', 'retired-draft', {
        action: 'CONFIRM',
        expectedRevision: 0,
      }),
    ).rejects.toMatchObject({ status: 410 });
    await expect(
      f.service.transitionIndependentWorkoutDraft('user', 'retired-draft', {
        action: 'SAVE',
        expectedRevision: 0,
      }),
    ).rejects.toMatchObject({ status: 410 });
    await expect(controller.createPlan('user', {} as never)).rejects.toMatchObject({
      status: 410,
    });
    await expect(controller.activatePlan(planId, 'user')).rejects.toMatchObject({
      status: 410,
    });
    await expect(controller.pausePlan(planId, 'user')).rejects.toMatchObject({
      status: 410,
    });
    await expect(controller.completePlan(planId, 'user')).rejects.toMatchObject({
      status: 410,
    });
    await expect(controller.cancelPlan(planId, 'user')).rejects.toMatchObject({
      status: 410,
    });
  });
  it('keeps executable historical update and schedule-addition snapshots with their real dates', () => {
    const definitions = new WorkoutDefinitionService(f.codecs);
    const base = {
      id: 'decision',
      context: {
        planId: 'primary',
        plan: { startDate: new Date('2026-12-07T00:00:00Z') },
      },
    };
    const changed = pendingCalendarCoursePreviews(
      {
        ...base,
        decisionType: 'PLAN_WORKOUT_UPDATE',
        payload: {
          verifiedChanges: [
            {
              workoutId: 'course',
              before: {
                sportType: 'RUN',
                weekIndex: 1,
                dayIndex: 3,
                scheduledDate: '2026-12-09',
                text: 'work 30m',
              },
              dto: { weekIndex: 1, dayIndex: 4, text: 'work 15m' },
            },
          ],
        },
      },
      definitions,
    );
    expect(changed.versions.course.before).toMatchObject({
      id: 'course',
      scheduledDate: '2026-12-09',
      summary: { durationSeconds: 1800 },
    });
    expect(changed.versions.course.after).toMatchObject({
      id: 'course',
      scheduledDate: '2026-12-10',
      summary: { durationSeconds: 900 },
    });
    const added = pendingCalendarCoursePreviews(
      {
        ...base,
        decisionType: 'PLAN_SCHEDULE',
        payload: {
          presentation: {
            rows: [
              {
                candidateKey: 'candidate',
                name: 'Recovery',
                sportType: 'RUN',
                scheduledDate: '2026-12-11',
                changeKind: 'ADDED',
                before: '—',
                after: 'work 15m',
              },
            ],
            calendarDraft: {
              workouts: [
                {
                  candidateKey: 'candidate',
                  sportType: 'RUN',
                  text: 'work 15m',
                  name: 'Recovery',
                },
              ],
            },
          },
        },
      },
      definitions,
    );
    expect(added.additions[0]).toMatchObject({
      id: 'candidate',
      planId: 'primary',
      scheduledDate: '2026-12-11',
      summary: { durationSeconds: 900 },
    });
    expect(added.versions.candidate.before).toBeUndefined();
    expect(added.versions.candidate.after).toEqual(added.additions[0]);
  });
  it('checks live calendar markers and competitions again before applying, and rejects stale conflict acceptance', async () => {
    const planId = await plan();
    let draft = await drafts.begin('user', planId);
    const course = (
      await prisma.planWorkout.findMany({
        where: { planId },
        orderBy: { dayOffset: 'asc' },
      })
    )[0];
    draft = await drafts.patch('user', planId, draft.id, draft.revision, [
      {
        kind: 'UPDATE',
        intent: 'MOVE',
        workoutId: course.id,
        expectedRevision: course.revision,
        targetDate: '2099-11-25',
      },
    ]);
    await prisma.calendarDayMarker.create({
      data: { userId: 'user', date: new Date('2099-11-25'), type: 'REST' },
    });
    await prisma.calendarDayMarker.create({
      data: { userId: 'other', date: new Date('2099-11-25'), type: 'SICK' },
    });
    await prisma.competitionEvent.create({
      data: {
        userId: 'user',
        title: 'Race',
        sportType: 'RUN',
        goalType: 'FINISH',
        startDate: new Date('2099-11-24'),
        endDate: new Date('2099-11-26'),
      },
    });
    await prisma.competitionEvent.create({
      data: {
        userId: 'user',
        title: 'Cancelled',
        sportType: 'RUN',
        goalType: 'FINISH',
        status: 'CANCELLED',
        startDate: new Date('2099-11-25'),
      },
    });
    draft = await drafts.review('user', planId, draft.id, draft.revision);
    expect(draft.stage).toBe('READY');
    const read = await drafts.current('user', planId);
    expect(read?.calendarContext?.conflicts).toEqual([
      { date: '2099-11-25', kind: 'REST' },
      { date: '2099-11-25', kind: 'COMPETITION', title: 'Race' },
    ]);
    await expect(
      drafts.confirm('user', planId, draft.id, draft.revision),
    ).rejects.toMatchObject({
      response: { code: 'CALENDAR_DATE_CONFLICT_CONFIRMATION_REQUIRED' },
    });
    const token = read!.calendarContext!.confirmationToken!;
    await prisma.calendarDayMarker.updateMany({
      where: { userId: 'user' },
      data: { type: 'INJURED' },
    });
    await expect(
      drafts.confirm('user', planId, draft.id, draft.revision, token),
    ).rejects.toMatchObject({
      response: { code: 'CALENDAR_DATE_CONFLICT_CONFIRMATION_REQUIRED' },
    });
    expect(
      (
        await prisma.planWorkout.findUniqueOrThrow({ where: { id: course.id } })
      ).scheduledDate?.toISOString(),
    ).toBe(course.scheduledDate?.toISOString());
    const fresh = await drafts.current('user', planId);
    expect(
      (
        await drafts.confirm(
          'user',
          planId,
          draft.id,
          draft.revision,
          fresh!.calendarContext!.confirmationToken,
        )
      ).stage,
    ).toBe('APPLIED');
  });
  it('retains and applies mixed batch additions, edits and deletions as one reviewed draft', async () => {
    const planId = await plan();
    const before = await prisma.planWorkout.findMany({
      where: { planId },
      orderBy: { dayOffset: 'asc' },
    });
    const prescription = (name: string) => ({
      sportType: 'SWIM',
      name,
      definition: {
        kind: 'FREEFORM' as const,
        version: 1 as const,
        source: 'STRUCTURE' as const,
        structure: {
          kind: 'FREEFORM' as const,
          version: 1 as const,
          text: 'Technique',
          durationSeconds: 1200,
        },
      },
    });
    let draft = await drafts.begin('user', planId);
    draft = await drafts.patch('user', planId, draft.id, draft.revision, [
      ...before.slice(0, 2).map((course) => ({
        kind: 'DELETE' as const,
        workoutId: course.id,
        expectedRevision: course.revision,
      })),
      ...before.slice(2, 4).map((course, index) => ({
        kind: 'UPDATE' as const,
        workoutId: course.id,
        expectedRevision: course.revision,
        targetDate: course.scheduledDate!.toISOString().slice(0, 10),
        workout: prescription(`Updated ${index}`),
      })),
      ...['2099-11-26', '2099-11-27'].map((targetDate, index) => ({
        kind: 'ADD' as const,
        candidateKey: `new-${index}`,
        targetDate,
        workout: prescription(`Added ${index}`),
      })),
    ]);
    expect((await drafts.current('user', planId))?.edits).toHaveLength(6);
    expect(await prisma.planWorkout.count({ where: { planId } })).toBe(44);
    expect(
      (
        await prisma.planWorkout.findUniqueOrThrow({
          where: { id: before[2].id },
        })
      ).name,
    ).toBe(before[2].name);
    draft = await drafts.review('user', planId, draft.id, draft.revision);
    expect(draft.stage).toBe('READY');
    draft = await drafts.confirm('user', planId, draft.id, draft.revision);
    expect(draft.receipt).toMatchObject({
      addedWorkoutCount: 2,
      changedWorkoutCount: 2,
      deletedWorkoutCount: 2,
    });
    const after = await prisma.planWorkout.findMany({ where: { planId } });
    expect(after).toHaveLength(44);
    expect(
      after.some((course) =>
        before.slice(0, 2).some((deleted) => deleted.id === course.id),
      ),
    ).toBe(false);
    expect(
      after.filter((course) => course.name?.startsWith('Updated ')),
    ).toHaveLength(2);
    expect(
      after.filter((course) => course.name?.startsWith('Added ')),
    ).toHaveLength(2);
    expect(
      (await drafts.confirm('user', planId, draft.id, draft.revision)).receipt,
    ).toEqual(draft.receipt);
  });
  it('keeps a current reviewed workspace confirmable after its internal preview expires', async () => {
    const planId = await plan();
    const courses = await prisma.planWorkout.findMany({
      where: { planId },
      orderBy: { dayOffset: 'asc' },
    });
    let draft = await drafts.begin('user', planId);
    draft = await drafts.operate(
      'user',
      planId,
      draft.id,
      draft.revision,
      'delete-two',
      {
        kind: 'DELETE',
        selection: {
          workoutIds: courses.slice(0, 2).map((course) => course.id),
        },
      },
    );
    draft = await drafts.review('user', planId, draft.id, draft.revision);
    await prisma.planProposalPreview.update({
      where: { id: draft.review!.versionId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await prisma.planCalendarDraft.update({
      where: { id: draft.id },
      data: { current: null },
    });
    expect(
      (
        await f.starts.getCalendarAdjustment(
          'user',
          planId,
          draft.review!.adjustmentId,
        )
      ).state,
    ).toBe('EXPIRED');
    await expect(
      f.starts.confirmCalendarAdjustment(
        'user',
        planId,
        draft.review!.adjustmentId,
        draft.review!.versionId,
      ),
    ).rejects.toThrow();
    await prisma.planCalendarDraft.update({
      where: { id: draft.id },
      data: { current: true },
    });
    expect(
      (
        await f.starts.getCalendarAdjustment(
          'user',
          planId,
          draft.review!.adjustmentId,
        )
      ).state,
    ).toBe('READY');
    expect((await drafts.current('user', planId))?.edits).toEqual(draft.edits);
    const applied = await drafts.confirm(
      'user',
      planId,
      draft.id,
      draft.revision,
    );
    expect(applied.receipt?.deletedWorkoutCount).toBe(2);
    expect(await prisma.planWorkout.count({ where: { planId } })).toBe(
      courses.length - 2,
    );
  });
  it('still rejects changed courses when a persistent review is older than the preview lifetime', async () => {
    const planId = await plan();
    const course = (
      await prisma.planWorkout.findMany({
        where: { planId },
        orderBy: { dayOffset: 'asc' },
      })
    )[0];
    let draft = await drafts.begin('user', planId);
    draft = await drafts.operate(
      'user',
      planId,
      draft.id,
      draft.revision,
      'delete-one',
      { kind: 'DELETE', selection: { workoutIds: [course.id] } },
    );
    draft = await drafts.review('user', planId, draft.id, draft.revision);
    await prisma.planProposalPreview.update({
      where: { id: draft.review!.versionId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await prisma.planWorkout.update({
      where: { id: course.id },
      data: { revision: { increment: 1 }, name: 'Changed after review' },
    });
    expect(
      (
        await f.starts.getCalendarAdjustment(
          'user',
          planId,
          draft.review!.adjustmentId,
        )
      ).state,
    ).not.toBe('READY');
    await expect(
      drafts.confirm('user', planId, draft.id, draft.revision),
    ).rejects.toThrow();
    expect((await drafts.current('user', planId))?.edits).toEqual(draft.edits);
    expect(await prisma.planWorkout.count({ where: { planId } })).toBe(44);
  });
  it('reconciles a shared draft at the plan midnight, commits one revision and rejects stale confirmation', async () => {
    const planId = await plan();
    await prisma.plan.update({
      where: { id: planId },
      data: { activationTimezone: 'Asia/Shanghai' },
    });
    const courses = await prisma.planWorkout.findMany({
      where: { planId },
      orderBy: { dayOffset: 'asc' },
    });
    const clock = jest
      .spyOn(Date, 'now')
      .mockReturnValue(Date.parse('2099-11-24T15:59:59Z'));
    try {
      let draft = await drafts.begin('user', planId);
      draft = await drafts.patch('user', planId, draft.id, draft.revision, [
        ...courses.slice(0, 2).map((course) => ({
          kind: 'DELETE' as const,
          workoutId: course.id,
          expectedRevision: course.revision,
        })),
        {
          kind: 'ADD',
          candidateKey: 'today-add',
          targetDate: '2099-11-24',
          workout: {
            sportType: 'SWIM',
            name: 'Today',
            definition: {
              kind: 'FREEFORM',
              version: 1,
              source: 'STRUCTURE',
              structure: {
                kind: 'FREEFORM',
                version: 1,
                text: 'Technique',
                durationSeconds: 1200,
              },
            },
          },
        },
      ]);
      draft = await drafts.review('user', planId, draft.id, draft.revision);
      const beforeMidnight = await drafts.current('user', planId);
      expect(beforeMidnight?.edits).toHaveLength(3);
      expect(beforeMidnight?.timeContext).toMatchObject({
        date: '2099-11-24',
        timeZone: 'Asia/Shanghai',
        refreshAt: '2099-11-24T16:00:00.000Z',
      });
      clock.mockReturnValue(Date.parse('2099-11-24T16:00:01Z'));
      // A stale command itself must persist expiry, even though its application is rejected.
      await expect(
        drafts.confirm('user', planId, draft.id, draft.revision),
      ).rejects.toThrow();
      const current = await drafts.current('user', planId);
      // Spec:S08 auto-reviews remaining future edits after midnight rollover
      // (rollover save + REVIEWING + READY = +3 revisions).
      expect(current).toMatchObject({
        id: draft.id,
        revision: draft.revision + 3,
        stage: 'READY',
        rollover: {
          date: '2099-11-25',
          removedChanges: 2,
          previousRevision: draft.revision,
        },
      });
      expect(current?.edits).toEqual([draft.edits[1]]);
      expect(current?.review).toBeDefined();
      expect(current?.review?.versionId).not.toBe(draft.review?.versionId);
      expect((await drafts.begin('user', planId)).revision).toBe(
        current?.revision,
      );
      expect((await drafts.list('user'))[0].revision).toBe(current?.revision);
      expect((await drafts.current('user', planId))?.revision).toBe(
        current?.revision,
      );
      expect(await prisma.planWorkout.count({ where: { planId } })).toBe(44);
      expect(
        (await f.starts.getCalendarAdjustment('user', planId, draft.id)).state,
      ).toBe('READY');
    } finally {
      clock.mockRestore();
    }
  });
  it('removes expired source-date moves and all expired changes without affecting another owner', async () => {
    const planId = await plan();
    const course = (
      await prisma.planWorkout.findMany({
        where: { planId },
        orderBy: { dayOffset: 'asc' },
      })
    )[0];
    let draft = await drafts.begin('user', planId);
    draft = await drafts.patch('user', planId, draft.id, draft.revision, [
      {
        kind: 'UPDATE',
        workoutId: course.id,
        expectedRevision: course.revision,
        targetDate: '2099-12-01',
      },
    ]);
    const clock = jest
      .spyOn(Date, 'now')
      .mockReturnValue(Date.parse('2099-11-25T01:00:00Z'));
    try {
      expect(await drafts.current('other', planId)).toBeNull();
      expect(
        (
          await prisma.planCalendarDraft.findUniqueOrThrow({
            where: { id: draft.id },
          })
        ).revision,
      ).toBe(draft.revision);
      const current = await drafts.current('user', planId);
      expect(current).toBeNull();
      const closed = await prisma.planCalendarDraft.findUniqueOrThrow({
        where: { id: draft.id },
      });
      expect(closed.current).toBeNull();
      expect((closed.data as { stage?: string }).stage).toBe('DISCARDED');
      expect((await drafts.begin('user', planId)).id).not.toBe(draft.id);
    } finally {
      clock.mockRestore();
    }
  });
  it('preserves future pending batches when an interrupted operation crosses midnight', async () => {
    const planId = await plan();
    const courses = await prisma.planWorkout.findMany({
      where: { planId },
      orderBy: { dayOffset: 'asc' },
    });
    const clock = jest
      .spyOn(Date, 'now')
      .mockReturnValue(Date.parse('2099-11-24T23:00:00Z'));
    try {
      const draft = await drafts.begin('user', planId);
      const stop = new AbortController();
      await expect(
        drafts.operate(
          'user',
          planId,
          draft.id,
          draft.revision,
          'interrupted-delete',
          {
            kind: 'DELETE',
            selection: {
              workoutIds: courses.slice(0, 2).map((course) => course.id),
            },
          },
          async () => {
            stop.abort();
          },
          stop.signal,
        ),
      ).rejects.toThrow();
      const pending = await drafts.current('user', planId);
      expect(pending?.stage).toBe('ARRANGING');
      expect(pending?.edits).toHaveLength(0);
      clock.mockReturnValue(Date.parse('2099-11-25T01:00:00Z'));
      const current = await drafts.current('user', planId);
      expect(current?.edits).toEqual([
        {
          kind: 'DELETE',
          workoutId: courses[1].id,
          expectedRevision: courses[1].revision,
        },
      ]);
      expect(current?.operation).toBeUndefined();
      // Spec:S08 auto-reviews remaining future edits after midnight rollover (+3 revisions).
      expect(current?.stage).toBe('READY');
      expect(current?.revision).toBe(pending!.revision + 3);
      expect(await prisma.planWorkout.count({ where: { planId } })).toBe(44);
    } finally {
      clock.mockRestore();
    }
  });
  it('does not apply a validated draft when the coaching reply has not completed', async () => {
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
    d = await drafts.review('user', planId, d.id, d.revision, {
      runId: 'unfinished-run',
      attemptId: 'unfinished-attempt',
    });
    expect(d.stage).toBe('READY');
    await prisma.planCalendarDraft.update({
      where: { id: d.id },
      data: {
        data: JSON.parse(
          JSON.stringify({
            ...d,
            stage: 'CHECKING',
            checkingCoach: d.review!.coaching,
            review: undefined,
          }),
        ),
      },
    });
    d = await drafts.resume(
      'user',
      planId,
      d.id,
      d.revision,
      undefined,
      undefined,
      { runId: 'resumed-run', attemptId: 'resumed-attempt' },
    );
    expect(d.review?.coaching).toEqual({
      runId: 'resumed-run',
      attemptId: 'resumed-attempt',
    });
    await prisma.aiCoachSession.upsert({
      where: {
        userId_id: { userId: 'user', id: 'session-resumed-run' },
      },
      update: {},
      create: {
        id: 'session-resumed-run',
        userId: 'user',
        title: 'Resumed Run Test',
      },
    });
    await prisma.aiCoachMessage.upsert({
      where: { id: 'msg-resumed-run' },
      update: {},
      create: {
        id: 'msg-resumed-run',
        userId: 'user',
        sessionId: 'session-resumed-run',
        role: 'ASSISTANT',
        content: '',
        sequence: 1,
      },
    });
    await prisma.coachRun.create({
      data: {
        id: 'resumed-run',
        sessionId: 'session-resumed-run',
        userId: 'user',
        originMessageId: 'msg-resumed-run',
        status: 'running',
      },
    });
    await prisma.coachRunAttempt.create({
      data: {
        id: 'resumed-attempt',
        runId: 'resumed-run',
        userId: 'user',
        requestId: 'req-resumed-1',
        requestHash: 'hash-resumed-1',
        messageId: 'msg-resumed-run',
        inputMessageId: 'msg-resumed-run',
        trigger: 'start',
        operationId: 'op-resumed-1',
        ownerId: 'worker-1',
        status: 'running',
        heartbeatAt: new Date(),
      },
    });
    expect(
      (await drafts.current('user', planId))?.review?.coachAssessmentComplete,
    ).toBe(false);
    await expect(
      drafts.confirm('user', planId, d.id, d.revision),
    ).rejects.toThrow('Wait for the coach assessment');
    const unchanged = await prisma.planWorkout.findUniqueOrThrow({
      where: { id: course.id },
    });
    expect(unchanged.scheduledDate).toEqual(course.scheduledDate);

    // Once the coaching attempt fails or stops running, confirmation must unlock cleanly.
    await prisma.coachRunAttempt.update({
      where: { id: 'resumed-attempt' },
      data: { status: 'failed', endedAt: new Date() },
    });
    await prisma.coachRun.update({
      where: { id: 'resumed-run' },
      data: { status: 'failed', endedAt: new Date() },
    });
    expect(
      (await drafts.current('user', planId))?.review?.coachAssessmentComplete,
    ).toBe(true);
    const confirmed = await drafts.confirm('user', planId, d.id, d.revision);
    expect(confirmed.stage).toBe('APPLIED');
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
    expect(d.stage).toBe('DISCARDED');
    expect(d.afterWorkouts?.[row.id]).toBeUndefined();
    expect(d.workouts[row.id]).toBeUndefined();
    expect(await drafts.current('user', planId)).toBeNull();
    d = await drafts.patch('user', planId, null, null, [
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

  it.each(['FIXED', 'ROLLING'] as const)(
    'Item 273: confirms valid working draft on %s ACTIVE plan containing historical scheduled_date=NULL workouts without false PLAN_SCHEDULE_INVALID',
    async (planningMode) => {
      // 2099-11-23 is Monday: dayOffset 1 = Tue (2099-11-24), dayOffset 2 = Wed (2099-11-25), dayOffset 6 = Sun (2099-11-29).
      const created = await f.service.createPlan('user', {
        title: `Primary ${planningMode} plan`,
        planningMode,
        ...(planningMode === 'FIXED' ? { periodWeeks: 2 } : {}),
        generationMetadata: {
          scheduleConstraints: {
            version: 1,
            revision: 1,
            calendarTimeZone: 'Asia/Shanghai',
            fixedRestWeekdays: [7],
            unavailableDates: [],
            availableDateOverrides: [],
            effectiveFrom: '2099-11-23',
            confirmation: { source: 'USER', reference: 'item-273-test' },
          },
          qualityContract: { maxDailyMinutes: 70 },
        },
        workouts: [
          {
            weekIndex: 1,
            dayIndex: 2,
            sportType: 'RUN',
            name: 'Tuesday Easy Run',
            definition: {
              kind: 'FREEFORM',
              version: 1,
              source: 'STRUCTURE',
              structure: {
                kind: 'FREEFORM',
                version: 1,
                text: 'Easy 40m',
                durationSeconds: 40 * 60,
              },
            },
          },
        ],
      });
      await f.write.activatePlan(
        'user',
        created.plan.id,
        '2099-11-23',
        undefined,
        { validatedStartPreview: true, calendarTimeZone: 'Asia/Shanghai' },
      );

      const planId = created.plan.id;
      const activeWorkout = await prisma.planWorkout.findFirstOrThrow({
        where: { planId, scheduledDate: { not: null } },
      });

      // Seed historical unscheduled workouts (scheduled_date IS NULL) matching 0055_single_primary_plan:
      // 1) Overlapping Tuesday (dayOffset 1) with 60m duration (would exceed 70m if projected)
      // 2) Landing on Sunday (dayOffset 6) (would hit fixedRestWeekdays: [7] if projected)
      // 3) Beyond FIXED periodWeeks (dayOffset 20)
      await prisma.planWorkout.createMany({
        data: [
          {
            id: `legacy-overlap-${planningMode}`,
            userId: 'user',
            planId,
            dayOffset: 1,
            sessionIndex: 2,
            scheduledDate: null,
            status: 'PLANNED',
            sportType: 'RUN',
            name: 'Legacy Draft Tuesday',
            structureKind: 'FREEFORM',
            text: 'Legacy 60m',
            plannedDurationSeconds: 60 * 60,
          },
          {
            id: `legacy-sunday-${planningMode}`,
            userId: 'user',
            planId,
            dayOffset: 6,
            sessionIndex: 1,
            scheduledDate: null,
            status: 'PLANNED',
            sportType: 'RUN',
            name: 'Legacy Draft Sunday',
            structureKind: 'FREEFORM',
            text: 'Legacy Sunday 50m',
            plannedDurationSeconds: 50 * 60,
          },
          {
            id: `legacy-beyond-${planningMode}`,
            userId: 'user',
            planId,
            dayOffset: 20,
            sessionIndex: 1,
            scheduledDate: null,
            status: 'PLANNED',
            sportType: 'RUN',
            name: 'Legacy Draft Week 3',
            structureKind: 'FREEFORM',
            text: 'Legacy 45m',
            plannedDurationSeconds: 45 * 60,
          },
        ],
      });

      // 1. Valid edit on Tuesday (45m) + valid add on Wednesday (35m) must review READY and confirm APPLIED.
      let d = await drafts.begin('user', planId);
      d = await drafts.patch('user', planId, d.id, d.revision, [
        {
          kind: 'UPDATE',
          workoutId: activeWorkout.id,
          expectedRevision: activeWorkout.revision,
          targetDate: '2099-11-24',
          workout: {
            sportType: 'RUN',
            name: 'Tuesday Tempo Adjusted',
            definition: {
              kind: 'FREEFORM',
              version: 1,
              source: 'STRUCTURE',
              structure: {
                kind: 'FREEFORM',
                version: 1,
                text: 'Easy 45m',
                durationSeconds: 45 * 60,
              },
            },
          },
        },
        {
          kind: 'ADD',
          candidateKey: `add-wed-${planningMode}`,
          targetDate: '2099-11-25',
          workout: {
            sportType: 'RUN',
            name: 'Wednesday Recovery',
            definition: {
              kind: 'FREEFORM',
              version: 1,
              source: 'STRUCTURE',
              structure: {
                kind: 'FREEFORM',
                version: 1,
                text: 'Recovery 35m',
                durationSeconds: 35 * 60,
              },
            },
          },
        },
      ]);
      d = await drafts.review('user', planId, d.id, d.revision);
      expect(d.stage).toBe('READY');
      const confirmed = await drafts.confirm('user', planId, d.id, d.revision);
      expect(confirmed.stage).toBe('APPLIED');

      // Verify persisted scheduled workouts and intact historical unscheduled rows.
      const storedAfter = await prisma.planWorkout.findMany({
        where: { planId },
        orderBy: [{ id: 'asc' }],
      });
      expect(
        storedAfter.find((w) => w.id === activeWorkout.id),
      ).toMatchObject({
        name: 'Tuesday Tempo Adjusted',
        plannedDurationSeconds: 45 * 60,
      });
      expect(
        storedAfter.find((w) => w.name === 'Wednesday Recovery')
          ?.scheduledDate?.toISOString()
          .slice(0, 10),
      ).toBe('2099-11-25');
      expect(
        storedAfter.find((w) => w.id === `legacy-sunday-${planningMode}`)
          ?.scheduledDate,
      ).toBeNull();
      expect(
        storedAfter.find((w) => w.id === `legacy-overlap-${planningMode}`)
          ?.scheduledDate,
      ).toBeNull();

      // 2. Real conflict: scheduling a new workout on Sunday (2099-11-29) MUST still be blocked with FIXED_REST_DAY.
      let conflictDraft = await drafts.begin('user', planId);
      conflictDraft = await drafts.patch(
        'user',
        planId,
        conflictDraft.id,
        conflictDraft.revision,
        [
          {
            kind: 'ADD',
            candidateKey: `add-sun-${planningMode}`,
            targetDate: '2099-11-29',
            workout: {
              sportType: 'RUN',
              name: 'Sunday Long Run',
              definition: {
                kind: 'FREEFORM',
                version: 1,
                source: 'STRUCTURE',
                structure: {
                  kind: 'FREEFORM',
                  version: 1,
                  text: 'Sunday 40m',
                  durationSeconds: 40 * 60,
                },
              },
            },
          },
        ],
      );
      conflictDraft = await drafts.review(
        'user',
        planId,
        conflictDraft.id,
        conflictDraft.revision,
      );
      expect(conflictDraft.stage).toBe('NEEDS_ATTENTION');
      expect(conflictDraft.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'FIXED_REST_DAY',
            date: '2099-11-29',
          }),
        ]),
      );
    },
    30000,
  );
});
