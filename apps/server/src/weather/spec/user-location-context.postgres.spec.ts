import { randomUUID } from 'node:crypto';
import { PrismaClient, UserLocationSource } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { UserLocationContextService } from '../user-location-context.service';

const url = process.env.COACH_FACT_TEST_DATABASE_URL;
const scenarios = url ? describe : describe.skip;

scenarios('UserLocationContextService on PostgreSQL', () => {
  const db = new PrismaClient({
    datasourceUrl: url ?? 'postgresql://invalid/unused',
  });
  const peerDb = new PrismaClient({
    datasourceUrl: url ?? 'postgresql://invalid/unused',
  });
  const users: string[] = [];

  async function createUser(): Promise<string> {
    // Core schema enforces single-owner at the DB level (`0007_single_owner`),
    // so clean up any fixture user from an earlier test case first.
    if (users.length > 0) {
      await db.t_user.deleteMany({ where: { id: { in: users } } });
      users.length = 0;
    }
    const userId = `loc-pg-${randomUUID()}`;
    users.push(userId);
    await db.t_user.create({
      data: {
        id: userId,
        name: 'Location Fixture',
        email: `${userId}@fixtures.invalid`,
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    return userId;
  }

  function createService(client: PrismaClient, consentGranted = true) {
    return new UserLocationContextService(
      client as never,
      { isGranted: jest.fn(async () => consentGranted) } as never,
      { users: () => client.t_user } as never,
    );
  }

  beforeAll(() => {
    const target = new URL(url!);
    if (
      !['127.0.0.1', 'localhost'].includes(target.hostname) ||
      !target.pathname.startsWith('/coach_fact_test')
    ) {
      throw new Error('Dedicated local test database required');
    }
  });

  afterAll(async () => {
    await db.t_user.deleteMany({ where: { id: { in: users } } });
    await Promise.all([db.$disconnect(), peerDb.$disconnect()]);
  });

  it('enforces atomic ON CONFLICT arbitration, 15m same-grid throttle, 24h CLIENT protection, and 7d TTL / 30d prune', async () => {
    const userId = await createUser();
    const service = createService(db, true);
    const t0 = new Date('2026-12-24T10:00:00.000Z');

    // 1. Initial CLIENT insert rounds to e2 (Shanghai 31.23, 121.47)
    const first = await service.upsertFromClient({
      userId,
      latitude: 31.234,
      longitude: 121.472,
      capturedAt: t0.toISOString(),
      accuracyMeters: 250,
      now: t0,
    });
    expect(first).toEqual({
      ok: true,
      status: 'UPDATED',
      observedAt: t0.toISOString(),
    });

    // 2. Same grid within 15m -> THROTTLED (no DB update)
    const t5m = new Date(t0.getTime() + 5 * 60_000);
    const throttled = await service.upsertFromClient({
      userId,
      latitude: 31.231,
      longitude: 121.474,
      capturedAt: t5m.toISOString(),
      accuracyMeters: 180,
      now: t5m,
    });
    expect(throttled).toEqual({
      ok: true,
      status: 'THROTTLED',
      observedAt: t0.toISOString(),
    });

    // 3. Different grid even 6m later -> UPDATED (Beijing 39.90, 116.41)
    const t6m = new Date(t0.getTime() + 6 * 60_000);
    const moved = await service.upsertFromClient({
      userId,
      latitude: 39.904,
      longitude: 116.407,
      capturedAt: t6m.toISOString(),
      accuracyMeters: 300,
      now: t6m,
    });
    expect(moved).toEqual({
      ok: true,
      status: 'UPDATED',
      observedAt: t6m.toISOString(),
    });

    // 4. Older ACTIVITY during 24h CLIENT protection window -> rejected
    const olderActivityTime = new Date(t6m.getTime() - 2 * 3_600_000);
    const blockedActivity = await service.upsertFromActivity({
      userId,
      activityId: 501,
      latitude: 31.23,
      longitude: 121.47,
      observedAt: olderActivityTime,
      now: t6m,
    });
    expect(blockedActivity).toEqual({
      updated: false,
      reason: 'ARBITRATION_REJECTED',
      observedAt: null,
    });

    // 5. Newer ACTIVITY (observedAt > CLIENT.observedAt) -> allowed
    const newerActivityTime = new Date(t6m.getTime() + 30 * 60_000);
    const acceptedActivity = await service.upsertFromActivity({
      userId,
      activityId: 502,
      latitude: 30.274,
      longitude: 120.155,
      observedAt: newerActivityTime,
      now: newerActivityTime,
    });
    expect(acceptedActivity).toEqual({
      updated: true,
      reason: 'UPDATED',
      observedAt: newerActivityTime.toISOString(),
    });

    // 6. Older ACTIVITY cannot overwrite newer ACTIVITY
    const staleActivity = await service.upsertFromActivity({
      userId,
      activityId: 503,
      latitude: 22.54,
      longitude: 114.05,
      observedAt: t6m,
      now: newerActivityTime,
    });
    expect(staleActivity.updated).toBe(false);

    // 7. CLIENT overrides ACTIVITY when new.observedAt >= existing.observedAt - 24h
    const tClientAfterAct = new Date(newerActivityTime.getTime() + 60_000);
    const clientOverride = await service.upsertFromClient({
      userId,
      latitude: 31.23,
      longitude: 121.47,
      capturedAt: tClientAfterAct.toISOString(),
      accuracyMeters: 120,
      now: tClientAfterAct,
    });
    expect(clientOverride.status).toBe('UPDATED');

    // 8. After 24h protection expires, an older ACTIVITY (within 7d TTL) can overwrite expired-protection CLIENT
    const tAfter26h = new Date(tClientAfterAct.getTime() + 26 * 3_600_000);
    const activityBeforeClient = new Date(
      tClientAfterAct.getTime() - 3_600_000,
    );
    const postProtection = await service.upsertFromActivity({
      userId,
      activityId: 504,
      latitude: 35.68,
      longitude: 139.77,
      observedAt: activityBeforeClient,
      now: tAfter26h,
    });
    expect(postProtection.updated).toBe(true);
    const active = await service.getActiveLocation(userId, tAfter26h);
    expect(active).toMatchObject({
      latitude: 35.68,
      longitude: 139.77,
      source: UserLocationSource.ACTIVITY,
    });

    // 9. Beyond 7d TTL -> getActiveLocation returns null
    const tAfter8d = new Date(activityBeforeClient.getTime() + 8 * 86_400_000);
    await expect(
      service.getActiveLocation(userId, tAfter8d),
    ).resolves.toBeNull();

    // 10. Beyond 30d -> pruneStaleLocations deletes the row
    const tAfter31d = new Date(
      activityBeforeClient.getTime() + 31 * 86_400_000,
    );
    const pruned = await service.pruneStaleLocations(tAfter31d);
    expect(pruned).toBeGreaterThanOrEqual(1);
    const rowAfterPrune = await db.userLocationContext.findUnique({
      where: { userId },
    });
    expect(rowAfterPrune).toBeNull();
  });

  it('handles concurrent cross-instance arbitration atomically and preserves DB CHECK, cascade delete, and zero fitness_revision bump', async () => {
    const userId = await createUser();
    const serviceA = createService(db, true);
    const serviceB = createService(peerDb, true);
    const base = new Date('2026-12-24T12:00:00.000Z');

    // Concurrent race across 2 Prisma instances: newest timestamp must win deterministically
    const timestamps = [
      new Date(base.getTime() - 20 * 60_000),
      new Date(base.getTime() - 10 * 60_000),
      new Date(base.getTime() - 5 * 60_000),
      base,
    ];
    await Promise.all(
      timestamps.map((ts, index) =>
        (index % 2 === 0 ? serviceA : serviceB).upsertFromClient({
          userId,
          latitude: 30 + index,
          longitude: 120 + index,
          capturedAt: ts.toISOString(),
          accuracyMeters: 100,
          now: base,
        }),
      ),
    );

    const winner = await db.userLocationContext.findUnique({
      where: { userId },
    });
    expect(winner).toMatchObject({
      latitudeE2: 3300,
      longitudeE2: 12300,
      source: UserLocationSource.CLIENT,
      observedAt: base,
    });

    // Confirm zero fitness_revision bump on t_user_location_context writes
    const revRow = await db.fitnessEvidenceRevision.findUnique({
      where: { userId },
    });
    expect(revRow).toBeNull();

    // Confirm DB CHECK constraint rejects out-of-range latitude_e2
    await expect(
      db.$executeRaw`
        UPDATE "t_user_location_context"
        SET "latitude_e2" = 9500
        WHERE "user_id" = ${userId}
      `,
    ).rejects.toThrow();

    // Confirm ON DELETE CASCADE removes location row when user is deleted
    await db.t_user.delete({ where: { id: userId } });
    const afterCascade = await db.userLocationContext.findUnique({
      where: { userId },
    });
    expect(afterCascade).toBeNull();
  });
});
