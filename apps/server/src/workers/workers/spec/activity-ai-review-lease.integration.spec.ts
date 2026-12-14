import { describe, expect, it, jest } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { ActivityAiReviewService } from '@/api/activity/activity-ai-review.service';
import { postgresTimezoneFixture } from '@/spec/postgres-timezone.fixture';

jest.mock('@/api/ai/ai.service', () => ({ AiService: class {} }));

describe('Activity review claim ownership', () => {
  const fixture = postgresTimezoneFixture();
  const userId = fixture.userId;
  async function setup() {
    const db = await fixture.inZone('Asia/Shanghai');
    const { id: activityId } = await db.activity.create({
      data: { userId, hashId: 'review-activity', processingStatus: 'READY' },
    });
    const service = Object.create(
      ActivityAiReviewService.prototype,
    ) as ActivityAiReviewService;
    const consent = jest.fn(async () => true);
    const evidence = jest.fn(async () => ({
      evidenceSnapshot: {},
      evidenceHash: 'original',
      unifiedInput: {},
    }));
    Object.assign(service, {
      prisma: db,
      config: new ConfigService({
        activityAiReview: { lockTimeoutMs: 60_000 },
      }),
      aiUsage: { computeUsageMetrics: () => ({}) },
      aiDataConsent: { isGranted: consent },
      featureAccess: {
        evaluate: async () => ({
          features: { 'ai.activityReview': { allowed: true } },
        }),
      },
      buildCoachEvidenceBundle: evidence,
    });
    const enqueue = () =>
      service.beginManualReview({
        activityId,
        userId,
        metadata: { source: 'refresh' },
        language: 'en',
      });
    const { id, lockedAt } = await enqueue();
    if (!lockedAt) throw new Error('Missing manual lease');
    const claim = () => ({ id, lockedAt });
    const read = () => db.activityAiReview.findUniqueOrThrow({ where: { id } });
    const replace = async () => {
      evidence.mockResolvedValue({
        evidenceHash: 'changed',
        evidenceSnapshot: {},
        unifiedInput: {},
      });
      return enqueue();
    };
    return { claim, read, replace, service, consent, evidence, enqueue, db };
  }

  it('prevents a late result from replacing a newer manual generation', async () => {
    const { claim, service, replace, read } = await setup();
    const { id, lockedAt } = claim();
    const prepared = await service.prepareGeneration(id, { lockedAt });
    if (prepared.outcome !== 'READY') throw new Error('Expected a live claim');
    const current = await replace();
    const publish = (review: typeof prepared) =>
      service.persistGeneratedReview({
        prepared: review,
        markdown: 'The pace stayed stable throughout the workout.',
        operationId: 'test',
        model: 'test',
        provider: 'test',
        usage: { inputTokens: 1, outputTokens: 1, cachedInputTokens: 0 },
      });
    await expect(publish(prepared)).resolves.toMatchObject({
      outcome: 'SKIPPED',
      code: 'ACTIVITY_REVIEW_LEASE_LOST',
    });
    expect(await read()).toMatchObject({
      status: 'RUNNING',
      lockedAt: current.lockedAt,
      evidenceHash: 'changed',
    });
    const next = await service.prepareGeneration(id, {
      lockedAt: current.lockedAt!,
    });
    if (next.outcome !== 'READY') throw new Error('Expected a manual claim');
    await expect(publish(next)).resolves.toMatchObject({
      outcome: 'SUCCEEDED',
    });
    expect(await read()).toMatchObject({ status: 'SUCCEEDED', lockedAt: null });
  });

  it('loses the claim during the consent check without skipping the replacement', async () => {
    const { claim, read, service, replace, consent, evidence } = await setup();
    const { id, lockedAt } = claim();
    consent.mockImplementationOnce(async () => {
      await replace();
      return false;
    });
    await expect(
      service.prepareGeneration(id, { lockedAt }),
    ).resolves.toMatchObject({
      outcome: 'SKIPPED',
      code: 'ACTIVITY_REVIEW_LEASE_LOST',
    });
    expect(await read()).toMatchObject({
      status: 'RUNNING',
      trigger: 'MANUAL',
    });
    evidence.mockClear();
    await expect(
      service.prepareGeneration(id, { lockedAt }),
    ).resolves.toMatchObject({
      outcome: 'SKIPPED',
      code: 'ACTIVITY_REVIEW_LEASE_LOST',
    });
    expect(evidence).not.toHaveBeenCalled();
  });

  it('keeps a newer claim when an older inline request fails', async () => {
    const { enqueue, read, service, replace } = await setup();
    await enqueue();
    const { id, lockedAt } = await read();
    await replace();
    await service.recoverInlineRunFailure({
      reviewId: id,
      lockedAt: lockedAt!,
      error: new Error('failed'),
    });
    expect(await read()).toMatchObject({
      status: 'RUNNING',
      evidenceHash: 'changed',
    });
  });

  it.each(['current', 'legacy'])(
    'restores the %s success with its original evidence after a failed refresh',
    async (version) => {
      const { db, read, replace, service } = await setup();
      const legacy = version === 'legacy';
      const original = await db.activityAiReview.update({
        where: { id: (await read()).id },
        data: {
          status: 'SUCCEEDED',
          content: 'The pace stayed stable throughout the workout.',
          attempts: 2,
          lockedAt: null,
          trigger: 'IMPORT',
          availableAt: new Date('2026-01-01T00:00:00Z'),
          startedAt: new Date('2026-01-01T00:00:05Z'),
          finishedAt: new Date('2026-01-01T00:00:10Z'),
          generatedAt: new Date('2026-01-01T00:00:10Z'),
          evidence: legacy ? Prisma.DbNull : { cadence: 90, speed: null },
          metadata: legacy ? Prisma.DbNull : { source: 'import' },
          ...(legacy && { promptVersion: 'old', evidenceVersion: 'old' }),
        },
      });
      const refresh = await replace();
      expect(await read()).toMatchObject({
        status: 'RUNNING',
        evidenceHash: 'changed',
      });
      await service.recoverInlineRunFailure({
        reviewId: refresh.id,
        lockedAt: refresh.lockedAt!,
        priorSucceeded: refresh.priorSucceeded,
        error: new Error('failed'),
      });
      expect(await read()).toEqual({
        ...original,
        updatedAt: expect.any(Date),
      });
      const cache = await service.getAiReviewForActivityHash({
        userId,
        activityHashId: 'review-activity',
        language: 'en',
      });
      expect(cache).toMatchObject({
        evidenceHash: legacy ? null : 'original',
        markdown: legacy ? null : original.content,
      });
    },
  );

  it('stops before model execution when a new claim arrives while building evidence', async () => {
    const { claim, service, replace, evidence } = await setup();
    const { id, lockedAt } = claim();
    evidence.mockImplementationOnce(async () => {
      await replace();
      return {
        evidenceSnapshot: {},
        evidenceHash: 'original',
        unifiedInput: {},
      };
    });
    await expect(
      service.prepareGeneration(id, { lockedAt }),
    ).resolves.toMatchObject({
      outcome: 'SKIPPED',
      code: 'ACTIVITY_REVIEW_LEASE_LOST',
    });
  });

  it('joins a running manual lease and reclaims it only after expiry', async () => {
    const { enqueue, read, db, service } = await setup();
    await db.activityAiReview.update({
      where: { id: (await read()).id },
      data: {
        status: 'SUCCEEDED',
        content: 'The pace stayed stable throughout the workout.',
      },
    });
    const [a, b] = await Promise.all([enqueue(), enqueue()]);
    expect([a.joinOnly, b.joinOnly].sort()).toEqual([false, true]);
    const priorSucceeded = a.priorSucceeded ?? b.priorSucceeded;
    expect(priorSucceeded).toBeDefined();
    expect(a.lockedAt).toEqual(b.lockedAt);
    expect(await enqueue()).toMatchObject({
      joinOnly: true,
      lockedAt: a.lockedAt,
    });
    const expired = new Date(Date.now() - 65_000);
    await db.activityAiReview.update({
      where: { id: a.id },
      data: { lockedAt: expired },
    });
    const next = await enqueue();
    expect(next.joinOnly).toBe(false);
    expect(next.lockedAt!.getTime()).toBeGreaterThan(expired.getTime());
    await service.recoverInlineRunFailure({
      reviewId: a.id,
      lockedAt: expired,
      priorSucceeded,
      error: new Error('failed'),
    });
    expect(await read()).toMatchObject({
      status: 'RUNNING',
      lockedAt: next.lockedAt,
    });
  });
});
