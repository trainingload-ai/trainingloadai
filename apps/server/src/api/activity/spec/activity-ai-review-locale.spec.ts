import { describe, expect, it, jest } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { ActivityAiReviewService } from '../activity-ai-review.service';
import {
  ACTIVITY_AI_REVIEW_PROMPT_VERSION,
  ACTIVITY_COACH_EVIDENCE_VERSION,
} from '@/api/ai/activity-coach.constants';

jest.mock('@/api/ai/core/coach-upstream.adapter', () => ({
  createCoachClient: () => ({}),
  getCoachModel: () => 'test-model',
  getCoachUpstreamProvider: () => 'test-provider',
}));

describe('ActivityAiReviewService locale lookup', () => {
  const wrongLanguage = '本次训练节奏稳定，后半程仍能保持相近的配速。';

  it('treats an English cache row containing Chinese prose as a cache miss', async () => {
    const service = Object.create(
      ActivityAiReviewService.prototype,
    ) as ActivityAiReviewService;
    Object.assign(service, {
      users: { settings: () => ({ findUnique: async () => null }) },
      prisma: {
        activity: { findFirst: async () => ({ id: 42 }) },
        activityAiReview: {
          findFirst: async () => ({
            id: 'old-review',
            status: 'SUCCEEDED',
            promptVersion: ACTIVITY_AI_REVIEW_PROMPT_VERSION,
            evidenceVersion: ACTIVITY_COACH_EVIDENCE_VERSION,
            content: wrongLanguage,
            summary: wrongLanguage,
            verdict: wrongLanguage,
            updatedAt: new Date('2026-01-01T00:00:00Z'),
          }),
        },
      },
    });
    await expect(
      service.getAiReviewForActivityHash({
        userId: 'test',
        activityHashId: 'activity',
        language: 'en',
      }),
    ).resolves.toMatchObject({ markdown: null, summary: null, verdict: null });
  });

  it.each([null, { id: 'old-review', promptVersion: 'obsolete' }])(
    'returns a manual start state when a legacy automatic setting is enabled and the result is %j',
    async (row) => {
      const service = Object.create(
        ActivityAiReviewService.prototype,
      ) as ActivityAiReviewService;
      Object.assign(service, {
        prisma: {
          activity: { findFirst: async () => ({ id: 42 }) },
          activityAiReview: { findFirst: async () => row },
        },
        users: {
          settings: () => ({
            findUnique: async () => ({ value: '{"activityReview":true}' }),
          }),
        },
      });
      await expect(
        service.getAiReviewForActivityHash({
          userId: 'test',
          activityHashId: 'activity',
          language: 'en',
        }),
      ).resolves.toMatchObject({ status: 'SKIPPED', markdown: null });
    },
  );

  it('refuses to persist generated Chinese prose for an English review', async () => {
    const write = jest.fn();
    const service = Object.create(
      ActivityAiReviewService.prototype,
    ) as ActivityAiReviewService;
    Object.assign(service, {
      prisma: { activityAiReview: { updateMany: write } },
      aiUsage: { computeUsageMetrics: () => ({}) },
    });
    await expect(
      service.persistGeneratedReview({
        prepared: {
          lang: 'en',
          review: { id: 'review', activityId: 42 },
        } as never,
        markdown: wrongLanguage,
        model: 'test',
        provider: 'test',
        operationId: 'test',
        usage: {} as never,
      }),
    ).rejects.toMatchObject({ code: 'ACTIVITY_REVIEW_LANGUAGE_MISMATCH' });
    expect(write).not.toHaveBeenCalled();
  });

  it.each(['IMPORT', 'BACKFILL', 'RECOMPUTE'])(
    'does not expose an abandoned %s lock or block the next manual request',
    async (trigger) => {
      const prior = {
        id: 'review-1',
        updatedAt: new Date(),
        lockedAt: new Date(),
        status: 'RUNNING',
        trigger,
        promptVersion: ACTIVITY_AI_REVIEW_PROMPT_VERSION,
        evidenceVersion: ACTIVITY_COACH_EVIDENCE_VERSION,
        evidenceHash: 'same',
      };
      const service = Object.create(
        ActivityAiReviewService.prototype,
      ) as ActivityAiReviewService;
      const update = jest.fn(async () => ({
        id: prior.id,
        status: 'RUNNING',
        lockedAt: new Date(),
      }));
      Object.assign(service, {
        prisma: {
          activity: { findFirst: async () => ({ id: 42 }) },
          activityAiReview: { findFirst: async () => prior, update },
        },
        buildCoachEvidenceBundle: async () => ({
          evidenceSnapshot: {},
          evidenceHash: 'same',
        }),
      });
      await expect(
        service.getAiReviewForActivityHash({
          activityHashId: 'activity',
          userId: 'user-1',
        }),
      ).resolves.toMatchObject({ status: 'SKIPPED', markdown: null });
      await expect(
        service.beginManualReview({
          activityId: 42,
          userId: 'user-1',
        }),
      ).resolves.toMatchObject({ joinOnly: false });
      expect(update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: prior.id,
            trigger,
            lockedAt: prior.lockedAt,
          }),
          data: expect.objectContaining({
            trigger: 'MANUAL',
            status: 'RUNNING',
          }),
        }),
      );
    },
  );

  it.each<[string, number | null, boolean]>([
    ['DEAD', null, false],
    ['FAILED', null, false],
    ['PENDING', null, false],
    ['RUNNING', null, false],
    ['RUNNING', 90_000, false],
    ['RUNNING', 0, true],
  ])(
    'allows polling and joining only a live manual lease (%s, age %s)',
    async (status, age, live) => {
      const row = {
        id: 'review-1',
        trigger: 'MANUAL',
        status,
        lockedAt: age === null ? null : new Date(Date.now() - age),
        updatedAt: new Date(),
        evidenceHash: 'same',
        promptVersion: ACTIVITY_AI_REVIEW_PROMPT_VERSION,
        evidenceVersion: ACTIVITY_COACH_EVIDENCE_VERSION,
      };
      const service = Object.create(
        ActivityAiReviewService.prototype,
      ) as ActivityAiReviewService;
      Object.assign(service, {
        config: new ConfigService({
          activityAiReview: { lockTimeoutMs: 60_000 },
        }),
        prisma: {
          activity: { findFirst: async () => ({ id: 42 }) },
          activityAiReview: {
            findFirst: async () => row,
            update: async () => ({
              ...row,
              status: 'RUNNING',
              lockedAt: new Date(),
            }),
          },
        },
        buildCoachEvidenceBundle: async () => ({
          evidenceSnapshot: {},
          evidenceHash: 'same',
        }),
      });
      await expect(
        service.getAiReviewForActivityHash({
          activityHashId: 'activity',
          userId: 'user-1',
        }),
      ).resolves.toMatchObject({
        status: live ? 'RUNNING' : 'SKIPPED',
        markdown: null,
      });
      await expect(
        service.beginManualReview({ activityId: 42, userId: 'user-1' }),
      ).resolves.toMatchObject({ status: 'RUNNING', joinOnly: live });
    },
  );

  it('creates a manual review with a unique lease', async () => {
    const create = jest.fn(async (_args: unknown) => ({
      id: 'review-1',
      status: 'RUNNING',
    }));
    const service = Object.create(
      ActivityAiReviewService.prototype,
    ) as ActivityAiReviewService;
    Object.defineProperties(service, {
      prisma: {
        value: { activityAiReview: { findFirst: async () => null, create } },
      },
      buildCoachEvidenceBundle: {
        value: async () => ({ evidenceSnapshot: {}, evidenceHash: 'same' }),
      },
    });
    await service.beginManualReview({
      activityId: 42,
      userId: 'user-1',
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'RUNNING',
          lockedAt: expect.any(Date),
          availableAt: expect.any(Date),
        }),
      }),
    );
  });

  it.each([
    {
      trigger: 'IMPORT',
      consent: true,
      allowed: true,
      code: 'ACTIVITY_REVIEW_DISABLED',
    },
    { trigger: 'MANUAL', consent: true, allowed: true, code: null },
    {
      trigger: 'MANUAL',
      consent: false,
      allowed: true,
      code: 'AI_DATA_CONSENT_REQUIRED',
    },
    {
      trigger: 'MANUAL',
      consent: true,
      allowed: false,
      code: 'AI_FEATURE_ACCESS_REQUIRED',
    },
  ])(
    'rejects retired triggers and checks consent and access for %j',
    async ({ trigger, consent, allowed, code }) => {
      const lockedAt = new Date();
      const update = jest.fn(async () => ({ count: 1 }));
      const service = Object.create(
        ActivityAiReviewService.prototype,
      ) as ActivityAiReviewService;
      Object.assign(service, {
        prisma: {
          activityAiReview: {
            findUnique: async () => ({
              id: 'review',
              activityId: 42,
              userId: 'user-1',
              trigger,
              language: 'zh',
              status: 'RUNNING',
              lockedAt,
            }),
            updateMany: update,
          },
        },
        aiDataConsent: { isGranted: async () => consent },
        featureAccess: {
          evaluate: async () => ({
            features: { 'ai.activityReview': { allowed } },
          }),
        },
        users: {
          settings: () => ({
            findUnique: async () => ({ value: '{"activityReview":true}' }),
          }),
        },
        buildCoachEvidenceBundle: async () => ({
          evidenceSnapshot: {},
          evidenceHash: 'same',
        }),
      });

      const outcome = await service.prepareGeneration('review', { lockedAt });
      if (code) {
        expect(outcome).toMatchObject({ outcome: 'SKIPPED', code });
        expect(update).toHaveBeenCalledTimes(1);
      } else {
        expect(outcome).toMatchObject({
          outcome: 'READY',
          review: { trigger: 'MANUAL' },
        });
        expect(update).not.toHaveBeenCalled();
      }
    },
  );

  it.each(['en', 'de', 'fr', 'es', 'pt-BR', 'it', 'ko', 'ja', 'zh', 'zh-hant'])(
    'reads the review stored for %s',
    async (language) => {
      const findFirstReview = jest.fn(async () => null);
      const prisma = {
        activity: {
          findFirst: jest.fn(async () => ({ id: 42 })),
        },
        activityAiReview: {
          findFirst: findFirstReview,
        },
      };
      const service = new ActivityAiReviewService(
        prisma as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        new ConfigService(),
      );

      await service.getAiReviewForActivityHash({
        userId: 'user-1',
        activityHashId: 'activity-1',
        language,
      });

      expect(findFirstReview).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            activityId: 42,
            userId: 'user-1',
            language,
          },
        }),
      );
    },
  );

  it('persists exactly one usage event for one manually delivered analysis', async () => {
    const recordUsageEvent = jest.fn(async () => undefined);
    const tx = {
      activityAiReview: {
        create: jest.fn(async () => ({ id: 'review-1' })),
      },
    };
    const prisma = {
      activityAiReview: { findFirst: jest.fn(async () => null) },
      $transaction: jest.fn(async (callback: (value: unknown) => unknown) =>
        callback(tx),
      ),
    };
    const aiUsage = {
      computeUsageMetrics: jest.fn(() => ({
        inputTokens: 1_000,
        outputTokens: 100,
        cachedInputTokens: 0,
        billableInputTokens: 1_000,
        weightedTokens: 1_300,
        costMicroYuan: BigInt(1),
      })),
      recordUsageEvent,
    };
    const service = new ActivityAiReviewService(
      prisma as never,
      aiUsage as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      new ConfigService(),
    );

    await service.persistCoachMarkdownFromAnalysis({
      activityId: 42,
      userId: 'user-1',
      operationId: 'operation-1',
      lang: 'zh',
      markdown: '本次训练执行稳定。',
      provider: 'deepseek',
      model: 'deepseek-v4-pro',
      purpose: 'REASONING',
      unifiedInput: {} as never,
      evidenceHash: 'evidence-1',
      usage: {
        inputTokens: 1_000,
        outputTokens: 100,
        cachedInputTokens: 0,
      },
    });

    expect(recordUsageEvent).toHaveBeenCalledTimes(1);
    expect(recordUsageEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        operationId: 'operation-1',
        callKey: 'operation-1:activity-analysis:0',
        purpose: 'REASONING',
      }),
    );
  });

  it('keeps the recoverable activity result when usage persistence fails', async () => {
    const tx = {
      activityAiReview: {
        create: jest.fn(async () => ({ id: 'review-1' })),
      },
    };
    const prisma = {
      activityAiReview: { findFirst: jest.fn(async () => null) },
      $transaction: jest.fn(async (callback: (value: unknown) => unknown) =>
        callback(tx),
      ),
    };
    const aiUsage = {
      computeUsageMetrics: jest.fn(() => ({
        inputTokens: 1_000,
        outputTokens: 100,
        cachedInputTokens: 0,
        billableInputTokens: 1_000,
        weightedTokens: 1_300,
        costMicroYuan: BigInt(1),
      })),
      recordUsageEvent: jest.fn(async () => {
        throw new Error('usage database unavailable');
      }),
    };
    const service = new ActivityAiReviewService(
      prisma as never,
      aiUsage as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      new ConfigService(),
    );

    await expect(
      service.persistCoachMarkdownFromAnalysis({
        activityId: 42,
        userId: 'user-1',
        operationId: 'operation-1',
        lang: 'zh',
        markdown: '本次训练执行稳定。',
        provider: 'deepseek',
        model: 'deepseek-v4-pro',
        purpose: 'REASONING',
        unifiedInput: {} as never,
        evidenceHash: 'evidence-1',
        usage: {
          inputTokens: 1_000,
          outputTokens: 100,
          cachedInputTokens: 0,
        },
      }),
    ).resolves.toEqual({ id: 'review-1' });
    expect(tx.activityAiReview.create).toHaveBeenCalledTimes(1);
  });

  it('rejects pure Chinese prose when persisting a Japanese review', async () => {
    const write = jest.fn();
    const service = Object.create(
      ActivityAiReviewService.prototype,
    ) as ActivityAiReviewService;
    Object.assign(service, {
      prisma: { activityAiReview: { updateMany: write } },
      aiUsage: { computeUsageMetrics: () => ({}) },
    });
    await expect(
      service.persistGeneratedReview({
        prepared: {
          lang: 'ja',
          review: { id: 'review', activityId: 42 },
        } as never,
        markdown: wrongLanguage,
        model: 'test',
        provider: 'test',
        operationId: 'test',
        usage: {} as never,
      }),
    ).rejects.toMatchObject({ code: 'ACTIVITY_REVIEW_LANGUAGE_MISMATCH' });
    expect(write).not.toHaveBeenCalled();
  });

  function existingReview(content: string) {
    const service = Object.create(
      ActivityAiReviewService.prototype,
    ) as ActivityAiReviewService;
    const row = {
      id: 'review-1',
      activityId: 42,
      userId: 'user-1',
      language: 'en',
      status: 'SUCCEEDED',
      trigger: 'IMPORT',
      content,
      promptVersion: ACTIVITY_AI_REVIEW_PROMPT_VERSION,
      evidenceVersion: ACTIVITY_COACH_EVIDENCE_VERSION,
      evidenceHash: 'original',
      updatedAt: new Date(),
      lockedAt: null,
      finishedAt: new Date('2026-01-01T00:00:00Z'),
    };
    const update = jest.fn(async ({ data }: { data: object }) =>
      Object.assign(row, data),
    );
    const updateMany = jest.fn(async ({ data }: { data: object }) => {
      Object.assign(row, data);
      return { count: 1 };
    });
    const evidence = jest.fn(async () => ({
      evidenceSnapshot: {},
      evidenceHash: 'original',
    }));
    const consent = jest.fn(async () => true);
    const allowed = jest.fn(() => true);
    Object.assign(service, {
      prisma: {
        activity: { findFirst: async () => ({ id: 42 }) },
        activityAiReview: {
          findFirst: async () => row,
          findUnique: async () => row,
          update,
          updateMany,
        },
      },
      aiDataConsent: { isGranted: consent },
      featureAccess: {
        evaluate: async () => ({
          features: { 'ai.activityReview': { allowed: allowed() } },
        }),
      },
      buildCoachEvidenceBundle: evidence,
    });
    const args = { activityId: 42, userId: row.userId, language: 'en' };
    return {
      service,
      row,
      args,
      update,
      updateMany,
      evidence,
      consent,
      allowed,
    };
  }

  it.each(['AI_DATA_CONSENT_REQUIRED', 'AI_FEATURE_ACCESS_REQUIRED'])(
    'restores the last successful result if a refresh is denied by %s',
    async (code) => {
      const content = 'The pace stayed stable throughout the workout.';
      const { service, args, consent, allowed, evidence, updateMany } =
        existingReview(content);
      evidence.mockResolvedValue({ evidenceSnapshot: {}, evidenceHash: 'new' });
      const claim = await service.beginManualReview(args);
      if (code === 'AI_DATA_CONSENT_REQUIRED') consent.mockResolvedValue(false);
      else allowed.mockReturnValue(false);
      await expect(
        service.prepareGeneration(claim.id, {
          lockedAt: claim.lockedAt!,
          priorSucceeded: claim.priorSucceeded,
        }),
      ).resolves.toMatchObject({ outcome: 'SKIPPED', code });
      expect(updateMany).toHaveBeenCalledWith({
        where: { id: claim.id, status: 'RUNNING', lockedAt: claim.lockedAt },
        data: expect.objectContaining({
          trigger: 'IMPORT',
          lockedAt: null,
          finishedAt: new Date('2026-01-01T00:00:00Z'),
        }),
      });
      await expect(
        service.getAiReviewForActivityHash({ ...args, activityHashId: 'hash' }),
      ).resolves.toMatchObject({
        status: 'SUCCEEDED',
        evidenceHash: 'original',
        markdown: content,
      });
    },
  );

  const languageRepair = { reviewId: 'review-1', evidenceHash: 'original' };

  it.each([
    { id: 'different-review' },
    { evidenceHash: 'different-evidence' },
    { status: 'RUNNING', trigger: 'MANUAL', lockedAt: new Date() },
    { promptVersion: 'legacy' },
    { evidenceVersion: 'legacy' },
    { content: 'The pace stayed stable throughout the workout.' },
  ])('refuses to repair a changed review (%j)', async (change) => {
    const { service, row, args, update } = existingReview(wrongLanguage);
    Object.assign(row, change);
    await expect(
      service.beginManualReview({ ...args, languageRepair }),
    ).rejects.toThrow('ACTIVITY_REVIEW_CHANGED');
    expect(update).not.toHaveBeenCalled();
  });

  it('rejects changed activity facts before claiming a language repair', async () => {
    const { service, args, evidence, update } = existingReview(wrongLanguage);
    evidence.mockResolvedValue({ evidenceSnapshot: {}, evidenceHash: 'new' });
    await expect(
      service.beginManualReview({ ...args, languageRepair }),
    ).rejects.toThrow('ACTIVITY_REVIEW_CHANGED');
    expect(update).not.toHaveBeenCalled();
  });

  it.each(['P2002', 'P2025'])(
    'does not join a concurrent paid request when the repair claim races with %s',
    async (code) => {
      const { service, args, update } = existingReview(wrongLanguage);
      update.mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('race', {
          code,
          clientVersion: 'test',
        }),
      );
      await expect(
        service.beginManualReview({ ...args, languageRepair }),
      ).rejects.toThrow('ACTIVITY_REVIEW_CHANGED');
    },
  );

  it('checks language repair evidence again before generation and keeps the prior result recoverable', async () => {
    const { service, args, evidence } = existingReview(wrongLanguage);
    const claim = await service.beginManualReview({ ...args, languageRepair });
    const options = {
      lockedAt: claim.lockedAt!,
      priorSucceeded: claim.priorSucceeded,
      languageRepair,
    };
    await expect(
      service.prepareGeneration(claim.id, options),
    ).resolves.toMatchObject({
      outcome: 'READY',
      evidenceHash: 'original',
    });
    evidence.mockResolvedValue({ evidenceSnapshot: {}, evidenceHash: 'new' });
    await expect(service.prepareGeneration(claim.id, options)).rejects.toThrow(
      'ACTIVITY_REVIEW_CHANGED',
    );
    await service.recoverInlineRunFailure({
      ...options,
      reviewId: claim.id,
      error: new Error('ACTIVITY_REVIEW_CHANGED'),
    });
    await expect(
      service.getAiReviewForActivityHash({ ...args, activityHashId: 'hash' }),
    ).resolves.toMatchObject({
      status: 'SKIPPED',
      evidenceHash: 'original',
      markdown: null,
      needsLanguageRepair: true,
    });
  });

  it('restores a previously succeeded review when inline regeneration fails', async () => {
    const updateMany = jest.fn(async () => ({ count: 1 }));
    const service = Object.create(
      ActivityAiReviewService.prototype,
    ) as ActivityAiReviewService;
    Object.assign(service, {
      prisma: { activityAiReview: { updateMany } },
    });
    const priorFinishedAt = new Date('2026-01-01T00:00:00Z');
    const lockedAt = new Date();
    await service.recoverInlineRunFailure({
      reviewId: 'review-1',
      lockedAt,
      priorSucceeded: {
        trigger: 'IMPORT',
        promptVersion: 'old-prompt',
        evidenceVersion: 'old-evidence',
        evidenceHash: 'original',
        evidence: null,
        metadata: null,
        attempts: 1,
        availableAt: priorFinishedAt,
        startedAt: null,
        finishedAt: priorFinishedAt,
      },
      error: new Error('upstream timeout'),
    });
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'review-1', status: 'RUNNING', lockedAt },
        data: expect.objectContaining({
          status: 'SUCCEEDED',
          trigger: 'IMPORT',
          promptVersion: 'old-prompt',
          evidenceVersion: 'old-evidence',
          evidenceHash: 'original',
          evidence: Prisma.DbNull,
          metadata: Prisma.DbNull,
          startedAt: null,
          finishedAt: priorFinishedAt,
          lockedAt: null,
        }),
      }),
    );
  });
});
