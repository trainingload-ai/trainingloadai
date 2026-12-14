import { beforeAll, describe, expect, it, jest } from '@jest/globals';
import { postgresTimezoneFixture } from '@/spec/postgres-timezone.fixture';
import { ActivityMapThumbJobService } from '@/api/activity/activity-map-thumb-job.service';
import { ActivityWeatherService } from '@/weather/activity-weather.service';
import { ActivityMapThumbWorkerService } from '../activity-map-thumb.worker';
import { ActivityRecomputeWorkerService } from '../activity-recompute.worker';
import { ActivityWeatherWorkerService } from '../activity-weather.worker';

describe('Worker deadlines on UTC timestamp columns / PostgreSQL', () => {
  const fixture = postgresTimezoneFixture();
  const userId = fixture.userId;
  const config = {
    get: (key: string) =>
      key === 'activityWeather'
        ? { enabled: true, batchSize: 10, concurrency: 2, leaseMs: 300_000 }
        : key === 'activityMapThumbWorker.leaseMs'
          ? 300_000
          : undefined,
  } as never;
  const unused = {} as never;

  beforeAll(async () => {
    const db = await fixture.inZone('UTC');
    // Fail on an intermediate FAILED state that another poll could claim.
    await db.$executeRaw`ALTER TABLE t_activity_map_thumb_job
      ADD CONSTRAINT retry_has_backoff CHECK (status <> 'FAILED' OR available_at > updated_at)`;
  });
  const zones = ['UTC', 'Asia/Shanghai', 'America/New_York'];
  it.each(zones)(
    'respects due times, active leases and retry deadlines in %s',
    async (zone) => {
      const db = await fixture.inZone(zone);
      const now = Date.now();
      const past = new Date(now - 60_000);
      const future = new Date(now + 60_000);
      const prisma = db as never;
      const service = new ActivityWeatherService(
        prisma,
        config,
        unused,
        unused,
      );
      const thumbs = new ActivityMapThumbJobService(prisma, config, unused);
      const expectedWeather: number[] = [];
      for (const id of ['ready', 'future', 'expired', 'live', 'protected']) {
        const running = id !== 'ready' && id !== 'future';
        const row = {
          id,
          userId,
          availableAt: id === 'future' ? future : past,
          leaseExpiresAt: running ? (id === 'live' ? future : past) : null,
          lockToken: running ? id : null,
        };
        await db.activityRecomputeJob.create({
          data: {
            ...row,
            metricType: 'ACTIVITY_INPUT',
            status: running ? 'RUNNING' : 'FAILED',
            recomputeFrom: past,
            recomputeTo: future,
            lookbackDays: 2,
            dedupeKey: id,
          },
        });
        if (id === 'protected') continue;
        const { id: activityId } = await db.activity.create({
          data: { userId, hashId: id },
          select: { id: true },
        });
        if (id === 'expired' || id === 'ready')
          expectedWeather.push(activityId);
        if (id === 'ready') {
          await service.schedule({ activityId, userId });
          await thumbs.enqueueForActivity({
            userId,
            activityId,
            hashId: id,
            polylines: ['fixture'],
          });
          continue;
        }
        await db.activityWeatherSnapshot.create({
          data: {
            ...row,
            activityId,
            status: running ? 'PROCESSING' : 'PENDING',
          },
        });
        await db.activityMapThumbJob.create({
          data: {
            ...row,
            activityId,
            activityHashId: id,
            polylineFingerprint: id,
            status: running ? 'RUNNING' : 'FAILED',
          },
        });
      }
      await db.activityAnalysisLease.create({
        data: {
          userId,
          ownerToken: userId,
          sourceJobType: 'ACTIVITY_RECOMPUTE',
          sourceJobId: 'protected',
          leaseExpiresAt: future,
        },
      });
      const weather = new ActivityWeatherWorkerService(prisma, config, service);
      const map = new ActivityMapThumbWorkerService(
        prisma,
        config,
        unused,
        thumbs,
        unused,
      );
      const recompute = new ActivityRecomputeWorkerService(
        prisma,
        config,
        unused,
      );
      const weatherJobs = await weather['claimBatch']();
      const maps = await map['claimBatch'](10);
      const replay = await recompute['claimBatch'](10);
      expect(weatherJobs.map((job) => job.activityId).sort()).toEqual(
        expectedWeather.sort(),
      );
      expect(maps.map((job) => job.activityHashId).sort()).toEqual([
        'expired',
        'ready',
      ]);
      expect(replay.map((job) => job.id).sort()).toEqual(['expired', 'ready']);
      for (const row of [
        await db.activityWeatherSnapshot.findUniqueOrThrow({
          where: { id: 'expired' },
        }),
        await db.activityMapThumbJob.findUniqueOrThrow({
          where: { id: 'expired' },
        }),
        await db.activityRecomputeJob.findUniqueOrThrow({
          where: { id: 'expired' },
        }),
      ]) {
        expect(Math.abs(row.updatedAt.getTime() - now)).toBeLessThan(10_000);
        expect(row.leaseExpiresAt!.getTime() - row.updatedAt.getTime()).toBe(
          300_000,
        );
      }
      const expired = maps.find((job) => job.id === 'expired')!;
      jest.spyOn(map['logger'], 'error').mockImplementation(() => undefined);
      await map['markFailure'](expired, 'render attempt failed');
      const failed = await db.activityMapThumbJob.findUniqueOrThrow({
        where: { id: 'expired' },
      });
      expect(failed.status).toBe('FAILED');
      expect(
        Math.abs(failed.availableAt.getTime() - now - 40_000),
      ).toBeLessThan(10_000);
      expect(await map['claimBatch'](10)).toEqual([]);
      await db.activityMapThumbJob.update({
        where: { id: 'expired' },
        data: { status: 'PENDING', availableAt: past, maxAttempts: 2 },
      });
      const [retry] = await map['claimBatch'](10);
      await map['markFailure'](expired, 'stale lease');
      expect(
        await db.activityMapThumbJob.findUnique({ where: { id: 'expired' } }),
      ).toMatchObject({
        status: 'RUNNING',
        attempts: 1,
        lockToken: retry.lockToken,
      });
      await map['markFailure'](retry, 'retry failed');
      expect(
        await db.activityMapThumbJob.findUnique({ where: { id: 'expired' } }),
      ).toMatchObject({ status: 'DEAD', attempts: 2, lockToken: null });

      await thumbs.enqueueForActivity({
        activityId: expired.activityId,
        userId,
        hashId: expired.activityHashId,
        polylines: ['changed'],
      });
      const [replacement] = await map['claimBatch'](10);
      expect(replacement).toMatchObject({ id: expired.id, attempts: 0 });
      await map['markSuccess'](replacement, {
        r2Key: 'light',
        r2Url: 'light',
        darkR2Key: 'dark',
        darkR2Url: 'dark',
      });
      const result = await db.activityMapThumbJob.findUniqueOrThrow({
        where: { id: expired.id },
      });
      expect(result.status).toBe('SUCCEEDED');
      expect(Math.abs(result.generatedAt!.getTime() - now)).toBeLessThan(
        10_000,
      );
    },
    15000,
  );
});
