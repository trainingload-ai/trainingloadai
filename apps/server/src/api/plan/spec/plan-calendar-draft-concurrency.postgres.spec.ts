import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { fork, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { Prisma, PrismaClient } from '@prisma/client';
import { lockFitnessUser } from '@/prisma/fitness-write-lock';
import { planStartFixture } from './plan-start.fixture';

const postgres = process.env.CORE_MIGRATION_TEST_POSTGRES_URL
  ? describe
  : describe.skip;

postgres(
  'PlanCalendarDraftService.confirm() under real PostgreSQL concurrent write storm',
  () => {
    let database: ChildProcess;
    let prisma: PrismaClient;
    let f: ReturnType<typeof planStartFixture>;

    beforeAll(async () => {
      database = fork(
        resolve(
          __dirname,
          '../../../analyze/spec/activity-recompute-postgres.mjs',
        ),
        [],
        {
          execArgv: [],
          stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
        },
      );
      const url = await new Promise<string>((done, fail) => {
        database.once('message', (value: { databaseUrl: string }) =>
          done(value.databaseUrl),
        );
        database.once('error', fail);
        database.once('exit', (code) =>
          fail(new Error(`Test PostgreSQL exited: ${code}`)),
        );
      });
      const target = new URL(url);
      target.searchParams.set('connection_limit', '8');
      prisma = new PrismaClient({ datasourceUrl: target.href });
      await prisma.$connect();
      f = planStartFixture(prisma);
    }, 30_000);

    afterAll(async () => {
      await prisma?.$disconnect();
      if (database && database.exitCode === null) {
        await new Promise<void>((done) => {
          database.once('exit', () => done());
          database.send('close');
        });
      }
    }, 30_000);

    it('applies 100% of confirms with 0 P2034 errors while concurrent activity updates continuously advance t_fitness_evidence_revision', async () => {
      const triggers = await prisma.$queryRaw<
        Array<{ tableName: string; triggerName: string }>
      >`
        SELECT c.relname AS "tableName", t.tgname AS "triggerName"
        FROM pg_trigger t
        JOIN pg_class c ON c.oid = t.tgrelid
        WHERE NOT t.tgisinternal
          AND (
            (c.relname IN ('t_plan_workout', 't_activity') AND t.tgname = 'fitness_revision')
            OR (c.relname = 't_plan_workout' AND t.tgname = 'plan_workout_change_record')
          )
      `;
      expect(triggers).toEqual(
        expect.arrayContaining([
          { tableName: 't_plan_workout', triggerName: 'fitness_revision' },
          { tableName: 't_activity', triggerName: 'fitness_revision' },
          {
            tableName: 't_plan_workout',
            triggerName: 'plan_workout_change_record',
          },
        ]),
      );

      await prisma.$executeRawUnsafe('DELETE FROM t_user');
      await prisma.t_user.create({
        data: {
          id: 'owner',
          name: 'Concurrency Athlete',
          email: 'owner@example.invalid',
          emailVerified: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      });

      const createdPlan = await f.service.createPlan('owner', {
        title: 'Concurrency Stress Plan',
        periodWeeks: 4,
        workouts: [
          {
            weekIndex: 1,
            dayIndex: 1,
            sportType: 'RUN',
            name: 'Base Run',
            definition: {
              kind: 'FREEFORM',
              version: 1,
              source: 'STRUCTURE',
              structure: {
                kind: 'FREEFORM',
                version: 1,
                text: 'Easy 30m',
                durationSeconds: 1800,
              },
            },
          },
        ],
      });
      await f.write.activatePlan(
        'owner',
        createdPlan.plan.id,
        '2099-11-23',
        undefined,
        { validatedStartPreview: true },
      );

      const activity = await prisma.activity.create({
        data: {
          userId: 'owner',
          hashId: 'storm-activity-1',
          startTime: new Date('2026-12-20T08:00:00.000Z'),
          sportType: 'RUN',
          timerTime: 3600,
          processingStatus: 'RECEIVED',
        },
      });

      const beforeFitnessRow = await prisma.fitnessEvidenceRevision.findUnique({
        where: { userId: 'owner' },
      });
      const beforeRevision = Number(beforeFitnessRow?.revision ?? BigInt(0));

      let keepWriting = true;
      let backgroundWrites = 0;
      let backgroundError: unknown = null;

      // Mirror ChronologicalActivityReplayService: ReadCommitted + lockFitnessUser
      // continuously updating t_activity and advancing t_fitness_evidence_revision.
      const storm = (async () => {
        try {
          while (keepWriting) {
            const nextStatus =
              backgroundWrites % 2 === 0 ? 'READY' : 'ANALYZING';
            await prisma.$transaction(
              async (tx) => {
                await lockFitnessUser(tx, 'owner');
                await tx.activity.update({
                  where: { id: activity.id },
                  data: {
                    processingStatus: nextStatus,
                    updatedAt: new Date(),
                  },
                });
              },
              {
                isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
                timeout: 15_000,
              },
            );
            backgroundWrites += 1;
            await new Promise((done) => setTimeout(done, 15));
          }
        } catch (error) {
          backgroundError = error;
        }
      })();

      const rounds = 5;
      const stages: string[] = [];
      try {
        // Ensure background writes are already actively churning before round 1.
        while (backgroundWrites < 3 && !backgroundError) {
          await new Promise((done) => setTimeout(done, 10));
        }

        for (let i = 0; i < rounds; i += 1) {
          const started = await f.drafts.begin('owner', createdPlan.plan.id);
          const targetDate = `2099-11-${String(25 + i).padStart(2, '0')}`;
          const patched = await f.drafts.patch(
            'owner',
            createdPlan.plan.id,
            started.id,
            started.revision,
            [
              {
                kind: 'ADD',
                candidateKey: `11111111-1111-4111-8111-11111111110${i}`,
                targetDate,
                workout: {
                  sportType: 'RUN',
                  sportDefinitionCode: null,
                  name: `Storm Add ${i + 1}`,
                  notes: null,
                  definition: {
                    kind: 'FREEFORM',
                    version: 1,
                    source: 'STRUCTURE',
                    structure: {
                      kind: 'FREEFORM',
                      version: 1,
                      text: `Easy run ${i + 1}`,
                      durationSeconds: 1800,
                    },
                  },
                },
              },
            ],
          );
          const reviewed = await f.drafts.review(
            'owner',
            createdPlan.plan.id,
            patched.id,
            patched.revision,
          );
          expect(reviewed.stage).toBe('READY');

          const confirmed = await f.drafts.confirm(
            'owner',
            createdPlan.plan.id,
            reviewed.id,
            reviewed.revision,
          );
          stages.push(confirmed.stage);
        }
      } finally {
        keepWriting = false;
        await storm;
      }

      expect(backgroundError).toBeNull();
      expect(backgroundWrites).toBeGreaterThanOrEqual(10);
      expect(stages).toEqual(Array(rounds).fill('APPLIED'));

      const afterFitnessRow = await prisma.fitnessEvidenceRevision.findUnique({
        where: { userId: 'owner' },
      });
      const afterRevision = Number(afterFitnessRow?.revision ?? BigInt(0));
      expect(afterRevision).toBeGreaterThanOrEqual(
        beforeRevision + backgroundWrites + rounds,
      );

      const [changeRow] = await prisma.$queryRaw<Array<{ revision: bigint }>>`
        SELECT revision FROM t_plan_workout_change_revision WHERE user_id = 'owner'
      `;
      expect(Number(changeRow?.revision ?? BigInt(0))).toBeGreaterThanOrEqual(rounds);

      const persistedWorkouts = await prisma.planWorkout.count({
        where: { userId: 'owner', planId: createdPlan.plan.id },
      });
      expect(persistedWorkouts).toBe(1 + rounds);
    }, 60_000);
  },
);
