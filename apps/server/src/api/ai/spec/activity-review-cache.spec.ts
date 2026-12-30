import { describe, expect, it, jest } from '@jest/globals';
import { firstValueFrom, lastValueFrom, toArray } from 'rxjs';
import { ActivityAiReviewService } from '@/api/activity/activity-ai-review.service';
import { AiController } from '../ai.controller';
import { AiService } from '../ai.service';
import {
  ACTIVITY_AI_REVIEW_PROMPT_VERSION,
  ACTIVITY_COACH_EVIDENCE_VERSION,
  ACTIVITY_COACH_MARKDOWN_FORMAT,
} from '../activity-coach.constants';

jest.mock('@thallesp/nestjs-better-auth', () => ({
  Session: () => () => undefined,
}));
jest.mock('@/oauth/oauth-hybrid-auth.guard', () => ({
  OAuthHybridAuthGuard: class {},
}));

async function setup() {
  const activity = {
    id: 7,
    sportType: 'RUN',
    avgCadence: 164,
    maxCadence: 184,
    metricDistributions: [
      {
        metric: 'CADENCE',
        unit: 'spm',
        activeAverage: 164,
        average: 160,
        max: 184,
      },
    ],
  };
  const read = jest.fn(async () => ({ avgValue: 82, maxValue: 92 }));
  const row = {
    id: 'review',
    activityId: activity.id,
    userId: 'owner',
    language: 'en',
    trigger: 'IMPORT',
    status: 'SUCCEEDED',
    content: 'Your cadence was steady at 164 steps per minute.',
    promptVersion: ACTIVITY_AI_REVIEW_PROMPT_VERSION,
    evidenceVersion: ACTIVITY_COACH_EVIDENCE_VERSION,
    evidenceHash: '',
    updatedAt: new Date(),
  };
  const onClaim = jest.fn();
  let lockedAt: Date;
  const updateMany = jest.fn(async () => ({ count: 1 }));
  const prisma = {
    activity: { findFirst: jest.fn(async () => ({ id: 7 })) },
    activityAiReview: {
      findFirst: jest.fn(
        async (_args: { where?: { language?: string } }) => row,
      ),
      update: jest.fn(async ({ data }: { data: { lockedAt: Date } }) => {
        lockedAt = data.lockedAt;
        onClaim();
        return { id: row.id, lockedAt, status: 'RUNNING' };
      }),
      findUnique: jest.fn(
        async (): Promise<typeof row & { lockedAt?: Date }> => ({
          ...row,
          status: 'RUNNING',
          trigger: 'MANUAL',
          lockedAt,
        }),
      ),
      updateMany,
    },
  };
  const userService = { getComposedUserProfile: async () => ({}) };
  const reviews = Object.create(
    ActivityAiReviewService.prototype,
  ) as ActivityAiReviewService;
  const load = jest.fn(async () => activity);
  Object.assign(reviews, {
    prisma,
    userService,
    sensors: { getRecordSeriesStats: read },
    loadActivityForCoachAnalysis: load,
    aiDataConsent: { isGranted: async () => true },
    featureAccess: {
      evaluate: async () => ({
        features: { 'ai.activityReview': { allowed: true } },
      }),
    },
    isActivityReviewEnabled: async () => false,
    isAutomaticReviewEnabled: async () => true,
  });
  const evidence = await reviews.buildCoachEvidenceBundle({
    activityId: 7,
    userId: 'owner',
    lang: 'en',
  });
  row.evidenceHash = evidence.evidenceHash;
  read.mockClear();
  load.mockClear();
  const service = Object.create(AiService.prototype) as AiService;
  Object.assign(service, {
    logger: { log: jest.fn() },
    prisma,
    userService,
    activityAiReviewService: reviews,
    aiDataConsent: { assertGranted: async () => undefined },
    i18n: { t: () => 'Activity not found' },
  });
  const probe = () =>
    service.probeActivityAiAnalysisRoute('activity', 'owner', true, 'en');
  return {
    service,
    probe,
    row,
    activity,
    read,
    load,
    prisma,
    reviews,
    onClaim,
    updateMany,
  };
}

function streamFor(service: AiService, useCache = true) {
  const operations = {
    begin: jest.fn(async () => ({ replay: false })),
    fail: jest.fn(async () => undefined),
    markDelivered: jest.fn(async () => undefined),
    complete: jest.fn(async () => ({ status: 'COMPLETED' })),
  };
  const controller = Object.create(AiController.prototype) as AiController;
  Object.assign(controller, {
    aiService: service,
    operations,
    logger: { error: jest.fn(), debug: jest.fn() },
    i18n: { t: () => 'Please try again' },
  });
  const stream = controller.streamActivityAiAnalysis(
    'activity',
    'owner',
    null,
    useCache,
    'en',
    'operation',
  );
  return { stream, operations };
}

describe('Activity review cache admission', () => {
  it('allows deliberate generation despite a legacy automatic review opt-out', async () => {
    const { service } = await setup();
    await expect(
      service.probeActivityAiAnalysisRoute('activity', 'owner', false, 'en'),
    ).resolves.toEqual({ kind: 'USER_GENERATE' });
  });

  it('serves a persisted DB-evidence review without opening a paid operation or touching DuckDB', async () => {
    const { service, row, read, prisma } = await setup();
    const { stream, operations } = streamFor(service);
    await expect(firstValueFrom(await stream)).resolves.toMatchObject({
      data: { content: row.content },
    });
    expect(operations.begin).not.toHaveBeenCalled();
    expect(prisma.activity.findFirst).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(0);
  });

  it.each([
    { useCache: true, funding: 'PLATFORM', caller: undefined },
    { useCache: false, funding: 'USER', caller: 'operation' },
  ])(
    'keeps $funding funding when evidence is unchanged and useCache=$useCache',
    async ({ useCache, funding, caller }) => {
      const { service, row, reviews } = await setup();
      row.content = '本次训练节奏稳定，后半程仍能保持相近的配速。';
      const markdown = 'Your cadence remained steady throughout the workout.';
      const run = jest.fn(async () => ({
        result: { markdown },
        usage: {},
        operationId: 'run',
      }));
      Object.assign(service, { runBackgroundCoachTask: run });
      jest.spyOn(reviews, 'persistGeneratedReview').mockResolvedValue({
        outcome: 'SUCCEEDED',
        reviewId: row.id,
        activityId: row.activityId,
        markdown,
        weightedTokens: 10,
      });
      const { stream, operations } = streamFor(service, useCache);
      await expect(firstValueFrom(await stream)).resolves.toMatchObject({
        data: { content: markdown },
      });
      expect(operations.begin).toHaveBeenCalledTimes(useCache ? 0 : 1);
      expect(run).toHaveBeenCalledWith(
        expect.objectContaining({ funding, callerManagedOperationId: caller }),
      );
    },
  );

  it('keeps language repairs free only while the evidence matches', async () => {
    const { row, activity, read, probe } = await setup();
    row.content = '本次训练节奏稳定，后半程仍能保持相近的配速。';
    await expect(probe()).resolves.toEqual({
      kind: 'PLATFORM_LANGUAGE_REPAIR',
      languageRepair: { reviewId: row.id, evidenceHash: row.evidenceHash },
    });
    activity.metricDistributions = [
      {
        metric: 'CADENCE',
        unit: 'spm',
        activeAverage: 180,
        average: 178,
        max: 190,
      },
    ];
    await expect(probe()).resolves.toEqual({ kind: 'USER_GENERATE' });
    expect(read).not.toHaveBeenCalled();
  });

  it.each(['evidence', 'replacement'])(
    'blocks a language repair after a change in %s before subscription',
    async (change) => {
      const { service, row, activity, read, reviews } = await setup();
      row.content = '本次训练节奏稳定，后半程仍能保持相近的配速。';
      const claim = jest
        .spyOn(reviews, 'beginManualReview')
        .mockRejectedValue(
          new Error('Must not replace history after admission changes'),
        );
      const { stream, operations } = streamFor(service);
      const admitted = await stream;
      if (change === 'replacement') row.id = 'replacement';
      else
        activity.metricDistributions = [
          {
            metric: 'CADENCE',
            unit: 'spm',
            activeAverage: 180,
            average: 178,
            max: 190,
          },
        ];
      await expect(firstValueFrom(admitted)).rejects.toThrow(
        'ACTIVITY_REVIEW_CHANGED',
      );
      expect(operations.begin).not.toHaveBeenCalled();
      expect(claim).not.toHaveBeenCalled();
      expect(read).not.toHaveBeenCalled();
    },
  );

  it('releases an admitted user operation if a language repair becomes available before subscription', async () => {
    const { service, row, reviews } = await setup();
    row.status = 'RUNNING';
    const claim = jest
      .spyOn(reviews, 'beginManualReview')
      .mockRejectedValue(new Error('Unexpected claim'));
    const { stream, operations } = streamFor(service);
    const admitted = await stream;
    row.status = 'SUCCEEDED';
    row.content = '本次训练节奏稳定，后半程仍能保持相近的配速。';
    await expect(firstValueFrom(admitted)).resolves.toMatchObject({
      data: { type: 'error' },
    });
    expect(operations.begin).toHaveBeenCalledTimes(1);
    expect(operations.fail).toHaveBeenCalledWith(
      expect.objectContaining({ operationId: 'operation' }),
    );
    expect(claim).not.toHaveBeenCalled();
  });

  it.each(['platform', 'user'])(
    'restores history if changed evidence invalidates %s funding after the inline claim',
    async (funding) => {
      const { service, row, activity, read, onClaim, updateMany } =
        await setup();
      row.content = '本次训练节奏稳定，后半程仍能保持相近的配速。';
      const baselineDist = [
        {
          metric: 'CADENCE',
          unit: 'spm',
          activeAverage: 164,
          average: 160,
          max: 184,
        },
      ];
      const changedDist = [
        {
          metric: 'CADENCE',
          unit: 'spm',
          activeAverage: 180,
          average: 178,
          max: 190,
        },
      ];
      if (funding === 'user') activity.metricDistributions = changedDist;
      onClaim.mockImplementationOnce(() => {
        activity.metricDistributions =
          funding === 'user' ? baselineDist : changedDist;
      });
      const run = jest
        .spyOn(service, 'runBackgroundCoachTask')
        .mockRejectedValue(new Error('Unexpected model call'));
      const { stream, operations } = streamFor(service);
      const first = firstValueFrom(await stream);
      if (funding === 'platform') {
        await expect(first).rejects.toThrow('ACTIVITY_REVIEW_CHANGED');
        expect(operations.begin).not.toHaveBeenCalled();
      } else {
        await expect(first).resolves.toMatchObject({ data: { type: 'error' } });
        expect(operations.fail).toHaveBeenCalledWith(
          expect.objectContaining({ operationId: 'operation' }),
        );
      }
      expect(run).not.toHaveBeenCalled();
      expect(read).not.toHaveBeenCalled();
      expect(updateMany).toHaveBeenCalledWith({
        where: { id: row.id, status: 'RUNNING', lockedAt: expect.any(Date) },
        data: expect.objectContaining({
          status: 'SUCCEEDED',
          trigger: 'IMPORT',
          evidenceHash: row.evidenceHash,
        }),
      });
    },
  );

  it('skips evidence collection when no usable review exists', async () => {
    const { row, read, load, probe } = await setup();
    row.status = 'RUNNING';
    await expect(probe()).resolves.toEqual({ kind: 'USER_GENERATE' });
    expect(load).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });

  it('rejects an unavailable activity before reading its review or sensors', async () => {
    const { prisma, read, probe } = await setup();
    prisma.activity.findFirst.mockResolvedValueOnce(null);
    await expect(probe()).rejects.toThrow('Activity not found');
    expect(prisma.activityAiReview.findFirst).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });

  it('preserves platform-funded language repair after process crash and lease expiry (BC03)', async () => {
    const { service, row, reviews, prisma, probe } = await setup();
    row.content = '本次训练节奏稳定，后半程仍能保持相近的配速。';
    const originalHash = row.evidenceHash;
    Object.assign(reviews, {
      config: { get: () => 15 * 60_000 },
    });

    // Simulate first claim persisting the lease metadata, then crashing before recoverInlineRunFailure.
    prisma.activityAiReview.update.mockImplementation(
      async ({ data }: { data: { lockedAt: Date } }) => {
        Object.assign(row, data);
        return { id: row.id, lockedAt: data.lockedAt, status: 'RUNNING' };
      },
    );

    const firstClaim = await reviews.beginManualReview({
      activityId: row.activityId,
      userId: row.userId,
      language: 'en',
      languageRepair: { reviewId: row.id, evidenceHash: originalHash },
      metadata: { source: 'activity-review-sse' },
    });
    expect(firstClaim.joinOnly).toBe(false);
    expect(row.status).toBe('RUNNING');

    // Simulate 16 minutes elapsed without inline recovery (process died).
    const expiredAt = new Date(Date.now() - 16 * 60_000);
    Object.assign(row, { lockedAt: expiredAt });

    // Probe must still recognize the persisted prior delivered record as PLATFORM_LANGUAGE_REPAIR.
    await expect(probe()).resolves.toEqual({
      kind: 'PLATFORM_LANGUAGE_REPAIR',
      languageRepair: { reviewId: row.id, evidenceHash: originalHash },
    });

    // Explicit retry executes under PLATFORM funding (operations.begin NOT called).
    const markdown = 'Your cadence remained steady throughout the workout.';
    const run = jest.fn(async () => ({
      result: { markdown },
      usage: {},
      operationId: 'repair-retry',
    }));
    Object.assign(service, { runBackgroundCoachTask: run });
    prisma.activityAiReview.findUnique.mockImplementation(async () => ({
      ...row,
    }));
    jest.spyOn(reviews, 'persistGeneratedReview').mockResolvedValue({
      outcome: 'SUCCEEDED',
      reviewId: row.id,
      activityId: row.activityId,
      markdown,
      weightedTokens: 10,
    });

    const { stream, operations } = streamFor(service, true);
    await expect(firstValueFrom(await stream)).resolves.toMatchObject({
      data: { content: markdown },
    });
    expect(operations.begin).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({
        funding: 'PLATFORM',
        callerManagedOperationId: undefined,
      }),
    );
  });

  it('switches to USER_GENERATE after lease expiry when underlying evidence changed (BC03)', async () => {
    const { row, activity, reviews, prisma, read, probe } = await setup();
    row.content = '本次训练节奏稳定，后半程仍能保持相近的配速。';
    const originalHash = row.evidenceHash;
    Object.assign(reviews, {
      config: { get: () => 15 * 60_000 },
    });
    prisma.activityAiReview.update.mockImplementation(
      async ({ data }: { data: { lockedAt: Date } }) => {
        Object.assign(row, data);
        return { id: row.id, lockedAt: data.lockedAt, status: 'RUNNING' };
      },
    );

    await reviews.beginManualReview({
      activityId: row.activityId,
      userId: row.userId,
      language: 'en',
      languageRepair: { reviewId: row.id, evidenceHash: originalHash },
    });
    Object.assign(row, { lockedAt: new Date(Date.now() - 16 * 60_000) });

    // Persisted DB cadence evidence changed -> evidence hash no longer matches prior delivered snapshot.
    activity.metricDistributions = [
      {
        metric: 'CADENCE',
        unit: 'spm',
        activeAverage: 190,
        average: 186,
        max: 204,
      },
    ];
    await expect(probe()).resolves.toEqual({ kind: 'USER_GENERATE' });
    expect(read).not.toHaveBeenCalled();
  });

  it('keeps Public Demo activity-reviews SSE strictly read-only for seeded, fallback (lang=de), and uncached activities with 0 LLM calls and 0 DB writes', async () => {
    const { service, reviews, prisma, row } = await setup();
    const demoReviewsByLang: Record<string, typeof row> = {
      en: {
        ...row,
        id: 'demo-review-en',
        language: 'en',
        evidenceHash: 'public-demo:activity:en:v1',
        content: {
          format: ACTIVITY_COACH_MARKDOWN_FORMAT,
          byLang: {
            en: 'English demo review summary.',
            zh: '中文演示复盘摘要。',
          },
        } as unknown as string,
      },
      zh: {
        ...row,
        id: 'demo-review-zh',
        language: 'zh',
        evidenceHash: 'public-demo:activity:zh:v1',
        content: {
          format: ACTIVITY_COACH_MARKDOWN_FORMAT,
          byLang: {
            en: 'English demo review summary.',
            zh: '中文演示复盘摘要。',
          },
        } as unknown as string,
      },
    };
    prisma.activityAiReview.findFirst.mockImplementation(
      async ({ where }: { where?: { language?: string } }) =>
        (where?.language ? demoReviewsByLang[where.language] : null) ?? null,
    );

    const run = jest.fn();
    Object.assign(service, { runBackgroundCoachTask: run });
    const beginManualReview = jest.spyOn(reviews, 'beginManualReview');
    const operations = {
      begin: jest.fn(async () => ({ replay: false })),
      fail: jest.fn(async () => undefined),
      markDelivered: jest.fn(async () => undefined),
      complete: jest.fn(async () => ({ status: 'COMPLETED' })),
    };
    const controller = Object.create(AiController.prototype) as AiController;
    Object.assign(controller, {
      aiService: service,
      operations,
      logger: { error: jest.fn(), debug: jest.fn() },
      i18n: { t: () => 'Please try again' },
    });
    const demoContext = {
      subject: 'demo_guest',
      readOnly: true,
      capabilities: ['ai:passive_generation'],
    } as never;

    // 1. Pre-seeded locale (zh) returns cached content with 0 LLM calls and 0 DB writes
    const zhStream = await controller.streamActivityAiAnalysis(
      'activity',
      'owner',
      demoContext,
      false,
      'zh',
      'op-demo-zh',
    );
    await expect(lastValueFrom(zhStream.pipe(toArray()))).resolves.toEqual([
      { data: { content: '中文演示复盘摘要。' } },
    ]);

    // 2. Unseeded locale (de) falls back to English cached review instead of PLATFORM_LANGUAGE_REPAIR
    await expect(
      service.probeActivityAiAnalysisRoute(
        'activity',
        'owner',
        true,
        'de',
        true,
        true,
      ),
    ).resolves.toEqual({
      kind: 'CACHED',
      content: 'English demo review summary.',
      reviewId: 'demo-review-en',
    });
    const deStream = await controller.streamActivityAiAnalysis(
      'activity',
      'owner',
      demoContext,
      true,
      'de',
      'op-demo-de',
    );
    await expect(lastValueFrom(deStream.pipe(toArray()))).resolves.toEqual([
      { data: { content: 'English demo review summary.' } },
    ]);

    // 3. Uncached activity (no review rows) closes SSE stream cleanly without USER_GENERATE or DB writes
    prisma.activityAiReview.findFirst.mockResolvedValue(null);
    await expect(
      service.probeActivityAiAnalysisRoute(
        'activity',
        'owner',
        true,
        'de',
        true,
        true,
      ),
    ).resolves.toEqual({ kind: 'PUBLIC_DEMO_UNAVAILABLE' });
    const uncachedStream = await controller.streamActivityAiAnalysis(
      'activity',
      'owner',
      demoContext,
      true,
      'de',
      'op-demo-empty',
    );
    await expect(
      lastValueFrom(uncachedStream.pipe(toArray())),
    ).resolves.toEqual([]);

    // 4. Direct service call with publicDemo=true on uncached activity also yields empty stream
    const directStream = await service.streamActivityAiAnalysis(
      'activity',
      'owner',
      false,
      'de',
      'DEFAULT',
      'op-demo-direct',
      true,
      { kind: 'USER_GENERATE' },
      true,
    );
    const chunks: unknown[] = [];
    for await (const chunk of directStream) {
      chunks.push(chunk);
    }
    expect(chunks).toEqual([]);

    expect(operations.begin).not.toHaveBeenCalled();
    expect(beginManualReview).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });
});
