import { fork, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it, beforeAll, afterAll, jest } from '@jest/globals';
import { PrismaClient, ActivityTitleSource } from '@prisma/client';
import { StrengthDualRecordFusionService } from '../strength-dual-record-fusion.service';
import { StrengthActivityService } from '@/api/activity/strength-activity.service';
import { ActivityQueryService } from '@/api/activity/activity-query.service';
import { WorkoutPersistenceService } from '@/api/plan/workout-persistence.service';
import { PlanWorkoutRepository } from '@/api/plan/persistence/plan-workout.repository';
import { planStartFixture } from '@/api/plan/spec/plan-start.fixture';

describe('StrengthDualRecordFusionService / PostgreSQL integration', () => {
  let database: ChildProcess;
  let prisma: PrismaClient;
  let fusion: StrengthDualRecordFusionService;
  let strengthService: StrengthActivityService;
  let activityQuery: ActivityQueryService;
  let workoutPersistence: WorkoutPersistenceService;
  let autoLinkSpy: jest.Mock<(...args: unknown[]) => Promise<unknown>>;

  beforeAll(async () => {
    const fixture = process.env.PLAN_SYNC_TEST_NATIVE_POSTGRES_BIN
      ? '../../api/plan/spec/plan-sync-native-postgres.mjs'
      : '../../api/ai/core/spec/coach-run-postgres.mjs';
    database = fork(resolve(__dirname, fixture), [], {
      execArgv: [],
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
    const { address, connectionLimit = 1 } = await new Promise<{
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
      datasourceUrl: `postgresql://postgres:postgres@${address}/postgres?connection_limit=${connectionLimit}&sslmode=disable`,
    });

    fusion = new StrengthDualRecordFusionService(prisma as never);
    workoutPersistence = new WorkoutPersistenceService(
      new PlanWorkoutRepository(prisma as never),
    );
    autoLinkSpy = jest.fn(async () => undefined);
    strengthService = new StrengthActivityService(
      prisma as never,
      workoutPersistence,
      planStartFixture(prisma).query,
      { tryAutoLinkForActivity: autoLinkSpy } as never,
      fusion,
      { emitAsync: async () => [] } as never,
    );
    activityQuery = new ActivityQueryService(
      prisma as never,
      { bodyMetrics: () => prisma.userBodyMetric } as never,
      { t: (k: string) => k } as never,
      planStartFixture(prisma).query,
      {
        getActualLoadForActivity: async () => ({
          actualLoad: 52,
          actualLoadSource: 'HEART_RATE',
        }),
      } as never,
      {
        getSucceededThumbUrlVariantMap: async () => new Map(),
      } as never,
      {} as never,
      { read: async () => null } as never,
      {} as never,
      {
        listVersions: async () => [],
        resolveFromVersions: () => null,
      } as never,
    );
  }, 30_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    if (database && database.exitCode === null) {
      await new Promise<void>((done) => {
        database.once('exit', () => done());
        database.send('close');
      });
    }
  });

  async function ensureUser(userId: string) {
    // Core PGlite enforces single-owner at the DB level; clear prior test state per scenario.
    await prisma.$executeRaw`DELETE FROM t_user`;
    await prisma.$executeRaw`INSERT INTO t_user(id) VALUES (${userId})`;
  }

  async function createWatchActivity(args: {
    userId: string;
    hashId: string;
    sourceUid: string;
    startTime: Date;
    endTime: Date;
    activityName?: string;
    titleSource?: ActivityTitleSource;
    withFitStrengthSets?: boolean;
  }) {
    const duration = Math.round(
      (args.endTime.getTime() - args.startTime.getTime()) / 1000,
    );
    const activity = await prisma.activity.create({
      data: {
        hashId: args.hashId,
        userId: args.userId,
        activityName: args.activityName ?? 'Strength Training',
        titleSource: args.titleSource ?? ActivityTitleSource.PROVIDER_DEFAULT,
        originalTitle: args.activityName ?? 'Strength Training',
        sportType: 'STRENGTH',
        sportDefinitionCode: 'STRENGTH_TRAINING',
        startTime: args.startTime,
        endTime: args.endTime,
        timestamp: args.startTime,
        elapsedTime: duration,
        timerTime: duration,
        avgHeartRate: 132,
        maxHeartRate: 164,
        thirdPartyProvider: 'garmin',
        thirdPartyActivityId: args.sourceUid,
        status: 'FINISHED',
        state: 1,
        processingStatus: 'READY',
        readyAt: args.endTime,
      },
    });

    let snapshotId: string | undefined;
    if (args.withFitStrengthSets) {
      const batch = await prisma.importBatchJob.create({
        data: { userId: args.userId, sourceKind: 'GARMIN_PERSONAL_API' },
      });
      const sourceObj = await prisma.importSourceObject.create({
        data: {
          userId: args.userId,
          sourceKind: 'GARMIN_PERSONAL_API',
          sourceUid: args.sourceUid,
          objectType: 'FIT_FILE',
          fileKey: `test/${args.hashId}.fit`,
        },
      });
      const itemJob = await prisma.importItemJob.create({
        data: {
          userId: args.userId,
          batchJobId: batch.id,
          sourceObjectId: sourceObj.id,
          sourceKind: 'GARMIN_PERSONAL_API',
          sourceUid: args.sourceUid,
          status: 'DONE',
        },
      });
      const snapshot = await prisma.canonicalActivitySnapshot.create({
        data: {
          userId: args.userId,
          itemJobId: itemJob.id,
          batchJobId: batch.id,
          sourceObjectId: sourceObj.id,
          schemaVersion: 'v1',
          dedupeKey: `dedupe-${args.hashId}`,
          payload: {
            strengthSets: [
              {
                sequenceIndex: 0,
                setType: 'ACTIVE',
                repetitions: 8,
                weightKg: 60,
                durationSeconds: 32,
                startTime: args.startTime.toISOString(),
                exercises: [{ category: 'benchPress', name: 'benchPress' }],
              },
            ],
          },
        },
      });
      snapshotId = snapshot.id;

      await prisma.activityStrengthExercise.create({
        data: {
          activityId: activity.id,
          orderIndex: 0,
          exerciseCode: 'benchPress',
          name: 'Bench press',
          sets: {
            create: {
              setIndex: 0,
              sourceSequenceIndex: 0,
              setType: 'WORK',
              completedReps: 8,
              loadType: 'ABSOLUTE',
              loadValue: 60,
              loadUnit: 'KG',
              completedAt: args.startTime,
              source: 'FIT',
            },
          },
        },
      });
    }

    await prisma.activitySource.create({
      data: {
        userId: args.userId,
        activityId: activity.id,
        canonicalSnapshotId: snapshotId,
        sourceKind: 'GARMIN_PERSONAL_API',
        provider: 'garmin',
        sourceUid: args.sourceUid,
        externalId: args.sourceUid,
        isPrimary: true,
        isActive: true,
        metadata: { internalToken: 'must-not-leak' },
      },
    });

    return activity;
  }

  async function createGymActivity(args: {
    userId: string;
    hashId: string;
    sourceUid: string;
    startTime: Date;
    endTime: Date;
    activityName?: string;
    titleSource?: ActivityTitleSource;
  }) {
    const duration = Math.round(
      (args.endTime.getTime() - args.startTime.getTime()) / 1000,
    );
    const activity = await prisma.activity.create({
      data: {
        hashId: args.hashId,
        userId: args.userId,
        activityName: args.activityName ?? 'Push Day A',
        titleSource: args.titleSource ?? ActivityTitleSource.PROVIDER_CUSTOM,
        originalTitle: args.activityName ?? 'Push Day A',
        sportType: 'STRENGTH',
        sportDefinitionCode: 'STRENGTH_TRAINING',
        startTime: args.startTime,
        endTime: args.endTime,
        timestamp: args.startTime,
        elapsedTime: duration,
        timerTime: duration,
        sessionRpe: 7.5,
        thirdPartyProvider: 'unknown',
        thirdPartyActivityId: args.sourceUid,
        status: 'FINISHED',
        state: 1,
        processingStatus: 'READY',
        readyAt: args.endTime,
      },
    });

    await prisma.activitySource.create({
      data: {
        userId: args.userId,
        activityId: activity.id,
        sourceKind: 'UNKNOWN',
        provider: 'unknown',
        sourceUid: args.sourceUid,
        externalId: args.sourceUid,
        isPrimary: true,
        isActive: true,
        metadata: { strengthProvider: 'hevy', rawSecret: 'never-expose' },
      },
    });

    const ex = await prisma.activityStrengthExercise.create({
      data: {
        activityId: activity.id,
        orderIndex: 0,
        exerciseCode: 'bench_press_barbell',
        name: 'Bench Press (Barbell)',
        supersetKey: 'ss-1',
        sets: {
          create: [
            {
              setIndex: 0,
              setType: 'WORK',
              completedReps: 5,
              loadType: 'ABSOLUTE',
              loadValue: 100,
              loadUnit: 'KG',
              actualRpe: 8,
              completedAt: args.startTime,
              source: 'APP',
            },
          ],
        },
      },
    });

    return { activity, exercise: ex };
  }

  it('converges Path 1 (watch first) and Path 2 (gym app first) to the exact same canonical state', async () => {
    const userId = 'athlete-order';
    const watchStart = new Date('2026-12-20T10:00:00.000Z');
    const watchEnd = new Date('2026-12-20T11:00:00.000Z');
    const gymStart = new Date('2026-12-20T10:04:00.000Z');
    const gymEnd = new Date('2026-12-20T10:56:00.000Z');

    // --- Path 1: Watch arrives first -> Gym App arrives directly ---
    await ensureUser(userId);
    const watch1 = await createWatchActivity({
      userId,
      hashId: 'watch-p1',
      sourceUid: 'garmin:u:1',
      startTime: watchStart,
      endTime: watchEnd,
      withFitStrengthSets: true,
    });
    const res1 = await fusion.tryFuseIncomingStrengthIntoWatch({
      userId,
      strengthSource: {
        sourceKind: 'HEVY',
        provider: 'hevy',
        sourceUid: 'hevy:u:1',
        externalId: 'hevy-1',
      },
      summary: {
        title: 'Push Day A',
        startTime: gymStart,
        endTime: gymEnd,
        durationSeconds: 3120,
        sessionRpe: 7.5,
      },
      exercises: [
        {
          exerciseCode: 'bench_press_barbell',
          name: 'Bench Press (Barbell)',
          supersetKey: 'ss-1',
          sets: [
            {
              setIndex: 0,
              setType: 'WORK',
              completedReps: 5,
              load: { kind: 'ABSOLUTE', value: 100, unit: 'KG' },
              actualRpe: 8,
              completedAt: gymStart,
              source: 'HEVY',
            },
          ],
        },
      ],
    });
    expect(res1.fused).toBe(true);
    if (!res1.fused) return;
    expect(res1.survivorActivityId).toBe(watch1.id);

    const visiblePath1 = await prisma.activity.findMany({
      where: { userId, state: 1, mergedIntoActivityId: null },
    });
    expect(visiblePath1).toHaveLength(1);
    expect(visiblePath1[0].activityName).toBe('Push Day A');
    expect(visiblePath1[0].avgHeartRate).toBe(132);
    expect(visiblePath1[0].sessionRpe).toBe(7.5);
    const path1Exercises = await prisma.activityStrengthExercise.findMany({
      where: { activityId: watch1.id },
      include: { sets: true },
    });
    expect(path1Exercises).toHaveLength(1);
    expect(path1Exercises[0].name).toBe('Bench Press (Barbell)');
    expect(path1Exercises[0].supersetKey).toBe('ss-1');
    expect(String(path1Exercises[0].sets[0].source)).not.toBe('FIT');

    // --- Path 2: Gym App arrives first -> Watch arrives later ---
    await ensureUser(userId);
    const { activity: gym2 } = await createGymActivity({
      userId,
      hashId: 'gym-p2',
      sourceUid: 'hevy:u:1',
      startTime: gymStart,
      endTime: gymEnd,
    });
    const watch2 = await createWatchActivity({
      userId,
      hashId: 'watch-p2',
      sourceUid: 'garmin:u:1',
      startTime: watchStart,
      endTime: watchEnd,
      withFitStrengthSets: true,
    });

    const res2 = await fusion.tryFuseForWatchActivity({
      userId,
      activityId: watch2.id,
    });
    expect(res2.fused).toBe(true);
    if (!res2.fused) return;
    expect(res2.survivorActivityId).toBe(watch2.id);
    expect(res2.absorbedActivityId).toBe(gym2.id);

    const visiblePath2 = await prisma.activity.findMany({
      where: { userId, state: 1, mergedIntoActivityId: null },
    });
    expect(visiblePath2).toHaveLength(1);
    expect(visiblePath2[0].id).toBe(watch2.id);
    expect(visiblePath2[0].activityName).toBe('Push Day A');
    expect(visiblePath2[0].avgHeartRate).toBe(132);
    expect(visiblePath2[0].sessionRpe).toBe(7.5);

    // Absorbed Gym App activity is soft-hidden and resolves cleanly to Survivor via old hashId
    const absorbedRow = await prisma.activity.findUnique({
      where: { id: gym2.id },
    });
    expect(absorbedRow?.state).toBe(0);
    expect(absorbedRow?.mergedIntoActivityId).toBe(watch2.id);

    const resolvedViaOldHash = await activityQuery.getActivityByIdentifier(
      gym2.hashId,
      userId,
    );
    expect(resolvedViaOldHash.id).toBe(watch2.id);
    expect(resolvedViaOldHash.strengthFusion).toMatchObject({
      fusionId: res2.fusionId,
      physiologyProvider: 'garmin',
      strengthProvider: 'hevy',
      canUnmerge: true,
      strengthExerciseCount: 1,
      strengthSetCount: 1,
      strengthVolumeLoadKg: 500,
    });
    // Raw metadata must never leak through ActivityQueryService
    for (const source of resolvedViaOldHash.activitySources ?? []) {
      expect('metadata' in source).toBe(false);
    }

    // Zero double PMC: recompute job starts from min(watchStart, gymStart) and covers both IDs
    const recomputeJobs = await prisma.activityRecomputeJob.findMany({
      where: { userId, triggerSource: 'strength_dual_record_fusion' },
    });
    expect(recomputeJobs).toHaveLength(1);
    expect(recomputeJobs[0].recomputeFrom.toISOString()).toBe(
      watchStart.toISOString(),
    );
    expect(recomputeJobs[0].triggerPayload).toMatchObject({
      includeActivityIds: [gym2.id, watch2.id].sort((a, b) => a - b),
    });
  });

  it('protects USER_CUSTOM titles and migrates PlanWorkoutActivityLink during Path 2 fusion', async () => {
    const userId = 'athlete-title-link';
    await ensureUser(userId);
    const start = new Date('2026-12-21T08:00:00.000Z');
    const end = new Date('2026-12-21T08:55:00.000Z');

    const workout = await prisma.planWorkout.create({
      data: {
        userId,
        dayOffset: 1,
        sportType: 'STRENGTH',
        sportDefinitionCode: 'STRENGTH_TRAINING',
        structureKind: 'STRENGTH',
        text: '',
      },
    });
    await workoutPersistence.replaceStrength(prisma, workout.id, {
      kind: 'STRENGTH',
      version: 1,
      exercises: [
        {
          exerciseCode: 'bench_press_barbell',
          name: 'Bench Press (Barbell)',
          supersetKey: 'A',
          setGroups: [
            {
              setType: 'WORK',
              setCount: 1,
              prescription: {
                kind: 'REPS',
                repsMin: 5,
                repsMax: 5,
                amrap: false,
              },
              load: { kind: 'ABSOLUTE', value: 100, unit: 'KG' },
            },
          ],
        },
      ],
    });
    const persistedExercises = await prisma.planWorkoutExercise.findMany({
      where: { workoutId: workout.id },
      include: { setGroups: true },
    });
    expect(persistedExercises[0].supersetKey).toBe('A');
    const builtStructure =
      workoutPersistence.buildStrengthStructure(persistedExercises);
    expect(builtStructure.exercises[0].supersetKey).toBe('A');

    const { activity: gym } = await createGymActivity({
      userId,
      hashId: 'gym-linked',
      sourceUid: 'hevy:u:linked',
      startTime: new Date('2026-12-21T08:03:00.000Z'),
      endTime: new Date('2026-12-21T08:52:00.000Z'),
      activityName: 'Hevy Push Workout',
    });
    const link = await prisma.planWorkoutActivityLink.create({
      data: {
        planWorkoutId: workout.id,
        activityId: gym.id,
        source: 'AUTO',
        role: 'PRIMARY',
      },
    });

    const watch = await createWatchActivity({
      userId,
      hashId: 'watch-custom-title',
      sourceUid: 'garmin:u:custom',
      startTime: start,
      endTime: end,
      activityName: 'My Personal Chest Session',
      titleSource: ActivityTitleSource.USER_CUSTOM,
    });

    const result = await fusion.tryFuseForWatchActivity({
      userId,
      activityId: watch.id,
    });
    expect(result.fused).toBe(true);

    const updatedWatch = await prisma.activity.findUnique({
      where: { id: watch.id },
    });
    expect(updatedWatch?.activityName).toBe('My Personal Chest Session');
    expect(updatedWatch?.titleSource).toBe(ActivityTitleSource.USER_CUSTOM);

    const migratedLink = await prisma.planWorkoutActivityLink.findUnique({
      where: { id: link.id },
    });
    expect(migratedLink?.activityId).toBe(watch.id);
  });

  it('losslessly unmerges, restores FIT sets, re-evaluates plan links, and permanently blacklists re-merge', async () => {
    const userId = 'athlete-unmerge';
    await ensureUser(userId);
    const watchStart = new Date('2026-12-22T09:00:00.000Z');
    const watchEnd = new Date('2026-12-22T10:00:00.000Z');
    const gymStart = new Date('2026-12-22T09:05:00.000Z');
    const gymEnd = new Date('2026-12-22T09:55:00.000Z');

    const { activity: gym } = await createGymActivity({
      userId,
      hashId: 'gym-unmerge',
      sourceUid: 'hevy:u:unmerge',
      startTime: gymStart,
      endTime: gymEnd,
    });
    const watch = await createWatchActivity({
      userId,
      hashId: 'watch-unmerge',
      sourceUid: 'garmin:u:unmerge',
      startTime: watchStart,
      endTime: watchEnd,
      withFitStrengthSets: true,
    });

    const fused = await fusion.tryFuseForWatchActivity({
      userId,
      activityId: watch.id,
    });
    expect(fused.fused).toBe(true);

    autoLinkSpy.mockClear();
    const unmerged = await strengthService.unmergeStrengthFusion(
      watch.hashId,
      userId,
    );
    expect(unmerged.status).toBe('UNMERGED');
    expect(unmerged.survivorActivityId).toBe(watch.id);
    expect(unmerged.restoredActivityId).toBe(gym.id);
    expect(autoLinkSpy).toHaveBeenCalledWith(watch.id);
    expect(autoLinkSpy).toHaveBeenCalledWith(gym.id);

    // Both activities are visible again
    const visible = await prisma.activity.findMany({
      where: { userId, state: 1, mergedIntoActivityId: null },
      orderBy: { id: 'asc' },
    });
    expect(visible.map((row) => row.id)).toEqual(
      [gym.id, watch.id].sort((a, b) => a - b),
    );

    // Watch FIT sets were restored from CanonicalActivitySnapshot; Hevy sets moved back to gym
    const watchExercises = await prisma.activityStrengthExercise.findMany({
      where: { activityId: watch.id },
      include: { sets: true },
    });
    expect(watchExercises).toHaveLength(1);
    expect(watchExercises[0].sets[0].source).toBe('FIT');

    const gymExercises = await prisma.activityStrengthExercise.findMany({
      where: { activityId: gym.id },
      include: { sets: true },
    });
    expect(gymExercises).toHaveLength(1);
    expect(String(gymExercises[0].sets[0].source)).not.toBe('FIT');
    expect(gymExercises[0].supersetKey).toBe('ss-1');

    // Watch title restored to original pre-fusion title
    const restoredWatch = await prisma.activity.findUnique({
      where: { id: watch.id },
    });
    expect(restoredWatch?.activityName).toBe('Strength Training');

    // Re-attempting fusion from EITHER side is permanently blocked by UNMERGED blacklist
    const retryWatch = await fusion.tryFuseForWatchActivity({
      userId,
      activityId: watch.id,
    });
    expect(retryWatch).toEqual({ fused: false, reason: 'BLACKLISTED' });

    const retryGym = await fusion.tryFuseForStrengthActivity({
      userId,
      activityId: gym.id,
    });
    expect(retryGym).toEqual({ fused: false, reason: 'BLACKLISTED' });
  });

  it('refuses ambiguous back-to-back candidates when runner-up margin < 0.10', async () => {
    const userId = 'athlete-ambiguous';
    await ensureUser(userId);
    const gymStart = new Date('2026-12-23T10:05:00.000Z');
    const gymEnd = new Date('2026-12-23T10:55:00.000Z');

    // Two overlapping watch candidates with nearly identical scores
    await createWatchActivity({
      userId,
      hashId: 'watch-amb-1',
      sourceUid: 'garmin:u:amb1',
      startTime: new Date('2026-12-23T10:00:00.000Z'),
      endTime: new Date('2026-12-23T11:00:00.000Z'),
    });
    await createWatchActivity({
      userId,
      hashId: 'watch-amb-2',
      sourceUid: 'garmin:u:amb2',
      startTime: new Date('2026-12-23T10:02:00.000Z'),
      endTime: new Date('2026-12-23T11:02:00.000Z'),
    });

    const result = await fusion.tryFuseIncomingStrengthIntoWatch({
      userId,
      strengthSource: {
        sourceKind: 'HEVY',
        provider: 'hevy',
        sourceUid: 'hevy:u:amb',
      },
      summary: {
        title: 'Upper Body',
        startTime: gymStart,
        endTime: gymEnd,
        durationSeconds: 3000,
      },
      exercises: [
        {
          name: 'Pull Up',
          sets: [
            {
              setIndex: 0,
              setType: 'WORK',
              completedReps: 10,
              load: { kind: 'BODYWEIGHT' },
              completedAt: gymStart,
              source: 'HEVY',
            },
          ],
        },
      ],
    });

    expect(result).toEqual({ fused: false, reason: 'AMBIGUOUS' });
  });

  it('fuses via StrengthActivityService.replaceImported hook onto an existing watch activity', async () => {
    const userId = 'athlete-hook';
    await ensureUser(userId);
    const watchStart = new Date('2026-12-24T06:00:00.000Z');
    const watchEnd = new Date('2026-12-24T06:50:00.000Z');

    const watch = await createWatchActivity({
      userId,
      hashId: 'watch-hook',
      sourceUid: 'garmin:u:hook',
      startTime: watchStart,
      endTime: watchEnd,
    });

    const gym = await prisma.activity.create({
      data: {
        hashId: 'gym-hook',
        userId,
        activityName: 'Leg Day',
        titleSource: ActivityTitleSource.PROVIDER_CUSTOM,
        originalTitle: 'Leg Day',
        sportType: 'STRENGTH',
        sportDefinitionCode: 'STRENGTH_TRAINING',
        startTime: new Date('2026-12-24T06:02:00.000Z'),
        endTime: new Date('2026-12-24T06:48:00.000Z'),
        elapsedTime: 2760,
        timerTime: 2760,
        thirdPartyProvider: 'unknown',
        thirdPartyActivityId: 'hevy-hook-1',
        status: 'FINISHED',
        state: 1,
        processingStatus: 'ANALYZING',
      },
    });
    await prisma.activitySource.create({
      data: {
        userId,
        activityId: gym.id,
        sourceKind: 'UNKNOWN',
        provider: 'unknown',
        sourceUid: 'hevy:u:hook',
        externalId: 'hevy-hook-1',
        isPrimary: true,
        isActive: true,
        metadata: { strengthProvider: 'hevy' },
      },
    });

    const response = await strengthService.replaceImported(gym.hashId, userId, {
      exercises: [
        {
          name: 'Back Squat',
          supersetKey: 'leg-ss-1',
          sets: [
            {
              setIndex: 0,
              setType: 'WORK',
              completedReps: 5,
              load: { kind: 'ABSOLUTE', value: 120, unit: 'KG' },
              completedAt: watchStart.toISOString(),
              source: 'APP',
            },
          ],
        },
      ],
    });

    expect(response.activityId).toBe(watch.id);
    expect(response.activityHashId).toBe(watch.hashId);
    expect(response.exercises[0]).toMatchObject({
      name: 'Back Squat',
      supersetKey: 'leg-ss-1',
    });
  });

  it('losslessly unmerges a Path 1 fusion (absorbedActivityId=null) by creating a standalone gym activity and blacklisting re-merge', async () => {
    const userId = 'athlete-path1-unmerge';
    await ensureUser(userId);
    const watchStart = new Date('2026-12-24T12:00:00.000Z');
    const watchEnd = new Date('2026-12-24T13:00:00.000Z');
    const gymStart = new Date('2026-12-24T12:05:00.000Z');
    const gymEnd = new Date('2026-12-24T12:55:00.000Z');

    const watch = await createWatchActivity({
      userId,
      hashId: 'watch-p1-unmerge',
      sourceUid: 'garmin:u:p1u',
      startTime: watchStart,
      endTime: watchEnd,
      withFitStrengthSets: true,
    });

    const fused = await fusion.tryFuseIncomingStrengthIntoWatch({
      userId,
      strengthSource: {
        sourceKind: 'HEVY',
        provider: 'hevy',
        sourceUid: 'hevy:u:p1u',
        externalId: 'hevy-p1u',
      },
      summary: {
        title: 'Pull Day B',
        startTime: gymStart,
        endTime: gymEnd,
        durationSeconds: 3000,
        sessionRpe: 8,
      },
      exercises: [
        {
          name: 'Barbell Row',
          supersetKey: 'pull-1',
          sets: [
            {
              setIndex: 0,
              setType: 'WORK',
              completedReps: 8,
              load: { kind: 'ABSOLUTE', value: 80, unit: 'KG' },
              completedAt: gymStart,
              source: 'HEVY',
            },
          ],
        },
      ],
    });
    expect(fused.fused).toBe(true);
    if (!fused.fused) return;
    expect(fused.absorbedActivityId).toBeNull();

    const unmerged = await strengthService.unmergeStrengthFusion(
      watch.hashId,
      userId,
    );
    expect(unmerged.status).toBe('UNMERGED');
    expect(unmerged.restoredActivityId).not.toBe(watch.id);

    const restoredGym = await prisma.activity.findUnique({
      where: { id: unmerged.restoredActivityId },
      include: {
        strengthExercises: { include: { sets: true } },
        activitySources: true,
      },
    });
    expect(restoredGym?.state).toBe(1);
    expect(restoredGym?.activityName).toBe('Pull Day B');
    expect(restoredGym?.startTime?.toISOString()).toBe(gymStart.toISOString());
    expect(restoredGym?.elapsedTime).toBe(3000);
    expect(restoredGym?.strengthExercises).toHaveLength(1);
    expect(restoredGym?.strengthExercises[0].supersetKey).toBe('pull-1');
    expect(restoredGym?.activitySources).toHaveLength(1);
    expect(restoredGym?.activitySources[0].isPrimary).toBe(true);

    // Watch FIT sets were restored and subsequent re-import is permanently blocked
    const watchAfter = await prisma.activityStrengthExercise.findMany({
      where: { activityId: watch.id },
      include: { sets: true },
    });
    expect(watchAfter).toHaveLength(1);
    expect(watchAfter[0].sets[0].source).toBe('FIT');

    const reimport = await fusion.tryFuseIncomingStrengthIntoWatch({
      userId,
      strengthSource: {
        sourceKind: 'HEVY',
        provider: 'hevy',
        sourceUid: 'hevy:u:p1u',
        externalId: 'hevy-p1u',
      },
      summary: {
        title: 'Pull Day B',
        startTime: gymStart,
        endTime: gymEnd,
        durationSeconds: 3000,
      },
      exercises: [
        {
          name: 'Barbell Row',
          sets: [
            {
              setIndex: 0,
              setType: 'WORK',
              completedReps: 8,
              load: { kind: 'ABSOLUTE', value: 80, unit: 'KG' },
              completedAt: gymStart,
              source: 'HEVY',
            },
          ],
        },
      ],
    });
    expect(reimport).toEqual({ fused: false, reason: 'BLACKLISTED' });
  });

  it('does not duplicate 0-set exercises on resync and moves 0-set exercises off Watch survivor on unmerge (P1-1)', async () => {
    const userId = 'athlete-zero-set';
    await ensureUser(userId);
    const watchStart = new Date('2026-12-25T08:00:00.000Z');
    const watchEnd = new Date('2026-12-25T09:00:00.000Z');
    const gymStart = new Date('2026-12-25T08:02:00.000Z');
    const gymEnd = new Date('2026-12-25T08:55:00.000Z');

    const watch = await createWatchActivity({
      userId,
      hashId: 'watch-zero-set',
      sourceUid: 'garmin:u:zs',
      startTime: watchStart,
      endTime: watchEnd,
    });

    const payload = {
      userId,
      strengthSource: {
        sourceKind: 'HEVY',
        provider: 'hevy',
        sourceUid: 'hevy:u:zs',
        externalId: 'hevy-zs-1',
      },
      summary: {
        title: 'Mobility & Notes',
        startTime: gymStart,
        endTime: gymEnd,
        durationSeconds: 3180,
      },
      exercises: [
        {
          name: 'Empty Exercise Row',
          supersetKey: 'a'.repeat(80),
          sets: [],
        },
        {
          name: 'Barbell Squat',
          sets: [
            {
              setIndex: 0,
              setType: 'WORK' as const,
              completedReps: 5,
              load: { kind: 'ABSOLUTE' as const, value: 100, unit: 'KG' as const },
              completedAt: gymStart,
              source: 'HEVY',
            },
          ],
        },
      ],
    };

    const first = await fusion.tryFuseIncomingStrengthIntoWatch(payload);
    expect(first.fused).toBe(true);

    // Resync same workout (alreadyFused: true) — 0-set exercise must NOT duplicate
    const second = await fusion.tryFuseIncomingStrengthIntoWatch(payload);
    expect(second).toMatchObject({ fused: true, alreadyFused: true });

    const fusedExercises = await prisma.activityStrengthExercise.findMany({
      where: { activityId: watch.id },
      orderBy: { orderIndex: 'asc' },
      include: { sets: true },
    });
    expect(fusedExercises).toHaveLength(2);
    expect(fusedExercises[0].name).toBe('Empty Exercise Row');
    expect(fusedExercises[0].supersetKey).toBe('a'.repeat(64));
    expect(fusedExercises[0].sets).toHaveLength(0);

    // Unmerge must move BOTH the 0-set exercise and the regular exercise off the Watch survivor
    const unmerged = await strengthService.unmergeStrengthFusion(
      watch.hashId,
      userId,
    );
    const watchExercisesAfter = await prisma.activityStrengthExercise.findMany({
      where: { activityId: watch.id },
    });
    expect(watchExercisesAfter).toHaveLength(0);

    const restoredExercisesAfter = await prisma.activityStrengthExercise.findMany({
      where: { activityId: unmerged.restoredActivityId },
      orderBy: { orderIndex: 'asc' },
    });
    expect(restoredExercisesAfter.map((e) => e.name)).toEqual([
      'Empty Exercise Row',
      'Barbell Squat',
    ]);
  });

  it('ignores soft-deleted or merged survivors in existingActive, avoids P2002 on re-fusion, and rejects unmerge of merged survivor (P1-2)', async () => {
    const userId = 'athlete-stale-survivor';
    await ensureUser(userId);
    const watchStart = new Date('2026-12-26T09:00:00.000Z');
    const watchEnd = new Date('2026-12-26T10:00:00.000Z');
    const gymStart = new Date('2026-12-26T09:03:00.000Z');
    const gymEnd = new Date('2026-12-26T09:57:00.000Z');

    const watch1 = await createWatchActivity({
      userId,
      hashId: 'watch-stale-1',
      sourceUid: 'garmin:u:stale1',
      startTime: watchStart,
      endTime: watchEnd,
    });

    const hevyPayload = {
      userId,
      strengthSource: {
        sourceKind: 'HEVY',
        provider: 'hevy',
        sourceUid: 'hevy:u:stale',
        externalId: 'hevy-stale-1',
      },
      summary: {
        title: 'Upper Body',
        startTime: gymStart,
        endTime: gymEnd,
        durationSeconds: 3240,
      },
      exercises: [
        {
          name: 'Overhead Press',
          sets: [
            {
              setIndex: 0,
              setType: 'WORK' as const,
              completedReps: 6,
              load: { kind: 'ABSOLUTE' as const, value: 50, unit: 'KG' as const },
              completedAt: gymStart,
              source: 'HEVY',
            },
          ],
        },
      ],
    };

    const fused1 = await fusion.tryFuseIncomingStrengthIntoWatch(hevyPayload);
    expect(fused1.fused).toBe(true);

    // Soft-merge watch1 and free its external ID / sourceUid so watch2 re-imports the same physiology sourceUid (identical pairKey)
    await prisma.activity.update({
      where: { id: watch1.id },
      data: { thirdPartyActivityId: 'garmin:u:stale1-old' },
    });
    await prisma.activitySource.updateMany({
      where: { activityId: watch1.id, sourceUid: 'garmin:u:stale1' },
      data: { sourceUid: 'garmin:u:stale1-old' },
    });
    const watch2 = await createWatchActivity({
      userId,
      hashId: 'watch-live-2',
      sourceUid: 'garmin:u:stale1',
      startTime: watchStart,
      endTime: watchEnd,
    });
    await prisma.activity.update({
      where: { id: watch1.id },
      data: { mergedIntoActivityId: watch2.id },
    });

    // Unmerge on merged survivor watch1 must be rejected as not found
    await expect(
      fusion.unmerge({ userId, activityHashId: watch1.hashId }),
    ).rejects.toThrow();

    // Incoming resync must ignore merged watch1, avoid P2002 on identical pairKey, and fuse onto live watch2
    const fused2 = await fusion.tryFuseIncomingStrengthIntoWatch(hevyPayload);
    expect(fused2.fused).toBe(true);
    if (!fused2.fused) return;
    expect(fused2.survivorActivityId).toBe(watch2.id);
    expect(fused2.alreadyFused).toBeUndefined();

    // Subsequent resync hits live watch2 with alreadyFused: true
    const fused3 = await fusion.tryFuseIncomingStrengthIntoWatch(hevyPayload);
    expect(fused3).toMatchObject({
      fused: true,
      alreadyFused: true,
      survivorActivityId: watch2.id,
    });
  });

  it('restores watch title when fusion upgraded it from a gym USER_CUSTOM title, but preserves subsequent user renames (P2-3)', async () => {
    const userId = 'athlete-fusion-title-restore';
    const watchStart = new Date('2026-12-27T07:00:00.000Z');
    const watchEnd = new Date('2026-12-27T08:00:00.000Z');
    const gymStart = new Date('2026-12-27T07:02:00.000Z');
    const gymEnd = new Date('2026-12-27T07:58:00.000Z');

    // Case A: Gym had USER_CUSTOM title -> fused survivor gets USER_CUSTOM title -> unmerge restores watch original title
    await ensureUser(userId);
    await createGymActivity({
      userId,
      hashId: 'gym-user-custom-a',
      sourceUid: 'hevy:u:uca',
      startTime: gymStart,
      endTime: gymEnd,
      activityName: 'My Hevy Custom Push',
      titleSource: ActivityTitleSource.USER_CUSTOM,
    });
    const watchA = await createWatchActivity({
      userId,
      hashId: 'watch-uca',
      sourceUid: 'garmin:u:uca',
      startTime: watchStart,
      endTime: watchEnd,
      activityName: 'Strength Training',
      titleSource: ActivityTitleSource.PROVIDER_DEFAULT,
    });

    const fusedA = await fusion.tryFuseForWatchActivity({
      userId,
      activityId: watchA.id,
    });
    expect(fusedA.fused).toBe(true);
    const watchAfterFusionA = await prisma.activity.findUnique({
      where: { id: watchA.id },
    });
    expect(watchAfterFusionA?.activityName).toBe('My Hevy Custom Push');
    expect(watchAfterFusionA?.titleSource).toBe(ActivityTitleSource.USER_CUSTOM);

    await fusion.unmerge({ userId, activityHashId: watchA.hashId });
    const watchAfterUnmergeA = await prisma.activity.findUnique({
      where: { id: watchA.id },
    });
    expect(watchAfterUnmergeA?.activityName).toBe('Strength Training');
    expect(watchAfterUnmergeA?.titleSource).toBe(
      ActivityTitleSource.PROVIDER_DEFAULT,
    );

    // Case B: User manually renames fused survivor after fusion -> unmerge MUST preserve user's new title
    await ensureUser(userId);
    await createGymActivity({
      userId,
      hashId: 'gym-user-custom-b',
      sourceUid: 'hevy:u:ucb',
      startTime: gymStart,
      endTime: gymEnd,
      activityName: 'My Hevy Custom Push',
      titleSource: ActivityTitleSource.USER_CUSTOM,
    });
    const watchB = await createWatchActivity({
      userId,
      hashId: 'watch-ucb',
      sourceUid: 'garmin:u:ucb',
      startTime: watchStart,
      endTime: watchEnd,
      activityName: 'Strength Training',
      titleSource: ActivityTitleSource.PROVIDER_DEFAULT,
    });

    await fusion.tryFuseForWatchActivity({ userId, activityId: watchB.id });
    await prisma.activity.update({
      where: { id: watchB.id },
      data: {
        activityName: 'Post-Fusion User Rename',
        titleSource: ActivityTitleSource.USER_CUSTOM,
      },
    });
    await fusion.unmerge({ userId, activityHashId: watchB.hashId });
    const watchAfterUnmergeB = await prisma.activity.findUnique({
      where: { id: watchB.id },
    });
    expect(watchAfterUnmergeB?.activityName).toBe('Post-Fusion User Rename');
    expect(watchAfterUnmergeB?.titleSource).toBe(
      ActivityTitleSource.USER_CUSTOM,
    );
  });
});
