import { describe, expect, it } from '@jest/globals';
import { ExternalProviderWebhookDispatcherService } from '@/integrations/external-provider/external-provider-webhook-dispatcher.service';
import { AccountDeletionWorker } from '@/api/user/account-deletion.worker';
import { ExternalProviderWebhookInboxService } from '@/integrations/external-provider/external-provider-webhook-inbox.service';
import { postgresTimezoneFixture } from '@/spec/postgres-timezone.fixture';

describe('inbox and account claims', () => {
  const zones = ['UTC', 'Asia/Shanghai', 'America/New_York'];
  const fixture = postgresTimezoneFixture(false);
  it.each(zones)(
    'keeps the same webhook claim through the transaction fence and rate limit in %s',
    async (zone) => {
      const db = await fixture.inZone(zone);
      await db.externalProviderWebhookEvent.deleteMany();
      const service = new ExternalProviderWebhookInboxService(db as never);
      const event = {
        provider: 'garmin' as const,
        eventType: 'activity',
        dedupeKey: 'demo',
        externalUserId: 'athlete',
        payload: {},
      };
      const start = Date.now();
      const { eventId } = await service.enqueue(event);
      const [row] = await service.claim(event.provider);
      expect(row?.id).toBe(eventId);
      const queued = await db.externalProviderWebhookEvent.findUniqueOrThrow({
        where: { id: eventId },
        select: { receivedAt: true, availableAt: true },
      });
      expect(queued.receivedAt).toEqual(queued.availableAt);
      expect(queued.receivedAt.getTime()).toBeGreaterThanOrEqual(start);
      expect(queued.receivedAt.getTime()).toBeLessThanOrEqual(Date.now());
      expect(row.locked_at!.getTime()).toBeGreaterThanOrEqual(start - 1000);
      expect(row.locked_at!.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
      const lease = {
        id: row.id,
        lockedAt: row.locked_at!,
        attempts: row.attempts,
        provider: event.provider,
        externalUserId: event.externalUserId,
      };
      expect(
        await db.$transaction((tx) => service.isCurrentClaim(lease, tx)),
      ).toBe(true);
      expect(await service.isCurrentClaim(lease)).toBe(true);
      const until = new Date(Date.now() + 120000);
      expect(
        await service.defer({ ...lease, until, scopeKey: 'fixture' }),
      ).toBe(1);
      const delayed = await db.externalProviderWebhookEvent.findUniqueOrThrow({
        where: { id: row.id },
      });
      expect(delayed.availableAt).toEqual(until);
      expect(delayed.attempts).toBe(0);
      const later = new Date(until.getTime() + 60000);
      await service.pausePending({
        provider: event.provider,
        eventTypes: ['activity'],
        scopeKey: 'fixture',
        until: later,
      });
      expect(await service.rateLimitUntil(event.provider, ['fixture'])).toEqual(
        later,
      );
      expect(await service.claim(event.provider)).toEqual([]);
    },
  );

  it('leaves the next event available to other workers while the first handler runs', async () => {
    const db = await fixture.inZone('UTC');
    await db.externalProviderWebhookEvent.deleteMany();
    const inbox = new ExternalProviderWebhookInboxService(db as never);
    const provider = 'garmin';
    for (const dedupeKey of ['first', 'next']) {
      await inbox.enqueue({
        provider,
        eventType: 'activity',
        dedupeKey,
        payload: {},
      });
    }
    const dispatcher = new ExternalProviderWebhookDispatcherService(
      { get: (key: string) => (key.endsWith('maxAttempts') ? 1 : 2) } as never,
      inbox,
      {} as never,
    );
    const started: string[] = [];
    const other: string[] = [];
    dispatcher.register({
      provider,
      label: 'test',
      async process(event) {
        started.push(event.id);
        const concurrent = await inbox.claim(provider, { maxAttempts: 1 });
        for (const row of concurrent) {
          other.push(row.id);
          await inbox.markDone(row.id, {
            lockedAt: row.locked_at!,
            attempts: row.attempts,
          });
        }
        return 'DONE';
      },
    });
    await dispatcher.drainAll();
    expect(started).toHaveLength(1);
    expect(other).toHaveLength(1);
    expect(started[0]).not.toBe(other[0]);
    expect(
      await db.externalProviderWebhookEvent.count({
        where: { status: 'DONE', attempts: 1 },
      }),
    ).toBe(2);
  });

  it.each(zones)(
    'retires only expired final claims and returns unstarted work once in %s',
    async (zone) => {
      const db = await fixture.inZone(zone);
      await db.externalProviderWebhookEvent.deleteMany();
      const inbox = new ExternalProviderWebhookInboxService(db as never);
      const expired = new Date(Date.now() - 10 * 60000);
      const live = new Date();
      await db.externalProviderWebhookEvent.createMany({
        data: [
          { id: 'final', lockedAt: expired, attempts: 2 },
          { id: 'eligible', lockedAt: expired, attempts: 1 },
          { id: 'other', lockedAt: expired, attempts: 2 },
          { id: 'live', lockedAt: live, attempts: 2 },
        ].map((row) => ({
          ...row,
          provider:
            row.id === 'other' ? ('coros' as const) : ('garmin' as const),
          status: 'PROCESSING',
          eventType: 'activity',
          dedupeKey: row.id,
          rawChecksum: 'fixture',
          payload: {},
        })),
      });
      const jobs = await inbox.claim('garmin', { maxAttempts: 2 });
      expect(jobs.map((job) => job.id)).toEqual(['eligible']);
      const stored = (id: string) =>
        db.externalProviderWebhookEvent.findUniqueOrThrow({ where: { id } });
      expect(await stored('final')).toMatchObject({
        status: 'DEAD',
        lockedAt: null,
        attempts: 2,
      });
      expect(await stored('other')).toMatchObject({
        status: 'PROCESSING',
        lockedAt: expired,
      });
      expect(await stored('live')).toMatchObject({
        status: 'PROCESSING',
        lockedAt: live,
      });
      expect(await inbox.countOutstanding('garmin')).toBe(2);
      const old = { ...jobs[0], locked_at: expired };
      await inbox.releaseUnstarted([old]);
      expect(await stored('eligible')).toMatchObject({
        status: 'PROCESSING',
        attempts: 2,
      });
      await inbox.releaseUnstarted(jobs);
      await inbox.releaseUnstarted(jobs);
      expect(await stored('eligible')).toMatchObject({
        status: 'PENDING',
        lockedAt: null,
        attempts: 1,
      });
    },
  );

  it.each(zones)(
    'only leases eligible account jobs, preserving live leases and backoff in %s',
    async (zone) => {
      const db = await fixture.inZone(zone);
      await db.accountDeletionJob.deleteMany();
      const worker = new AccountDeletionWorker(
        db as never,
        { get: () => 300000 } as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
      const now = Date.now();
      // The isolated harness applies the public baseline in both editions.
      await db.$executeRaw`
        INSERT INTO t_account_deletion_job (
          id, subject_hash, idempotency_key, available_at, lease_expires_at, updated_at,
          storage_manifest, provider_manifest, extension_snapshot, notification_email_ciphertext
        )
        SELECT id, id, id, t + wait_time, t + lease, t, '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, 'fake'
        FROM (SELECT NOW() AT TIME ZONE 'UTC' AS t) AS clock
        CROSS JOIN (VALUES
          ('due', INTERVAL '-1 minute', INTERVAL '-1 minute'),
          ('future', INTERVAL '2 minutes', NULL),
          ('live', INTERVAL '-1 minute', INTERVAL '2 minutes')
        ) AS jobs(id, wait_time, lease)
      `;
      const claim = () =>
        (
          worker as unknown as {
            claim(size: number): Promise<{ id: string }[]>;
          }
        ).claim(10);
      expect((await claim()).map((job) => job.id)).toEqual(['due']);
      const due = await db.accountDeletionJob.findUniqueOrThrow({
        where: { id: 'due' },
        select: { leaseExpiresAt: true },
      });
      expect(due.leaseExpiresAt!.getTime()).toBeGreaterThanOrEqual(
        now + 299000,
      );
      expect(due.leaseExpiresAt!.getTime()).toBeLessThanOrEqual(
        Date.now() + 301000,
      );
      expect(await claim()).toEqual([]);
    },
  );
});
