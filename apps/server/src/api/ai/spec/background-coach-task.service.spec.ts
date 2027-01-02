import { AiService } from '../ai.service';
import { TrainingCoachAgent } from '../agents/training-coach-agent.service';
import type { CoachRunStore } from '../coach-run-store.service';
import { getCoachSkillByName } from '../core/skill.registry';
import { COACH_TOOL_DEFINITIONS } from '../core/tool.registry';
import { AiUsageKind } from '@prisma/client';

function installBackgroundPersistence(service: AiService) {
  const projector = {
    run: {
      runId: 'run-1',
      attemptId: 'attempt-1',
      messageId: 'message-1',
    },
    consume: jest.fn(() => []),
    finish: jest.fn(() => []),
  };
  const coachRuns = {
    beginBackground: jest.fn(
      async (_input: Parameters<CoachRunStore['beginBackground']>[0]) => ({
        handle: {
          projector,
          revision: 0,
          userId: 'user-1',
          sessionId: 'background:task',
          operationId: 'operation-1',
          previousExecutionMs: 0,
        },
      }),
    ),
    checkpoint: jest.fn<Promise<void>, Parameters<CoachRunStore['checkpoint']>>(
      async () => undefined,
    ),
    heartbeat: jest.fn(async () => null),
  };
  const operations = {
    begin: jest.fn(async () => ({
      replay: false,
      operation: { status: 'STARTED' },
    })),
    get: jest.fn(async () => null),
    heartbeat: jest.fn(async () => undefined),
    markDelivered: jest.fn(async () => ({ status: 'RUNNING' })),
    complete: jest.fn(async () => ({ status: 'COMPLETED' })),
    fail: jest.fn(async () => undefined),
  };
  Object.defineProperty(service, 'coachRuns', { value: coachRuns });
  Object.defineProperty(service, 'operations', { value: operations });
  const aiUsage = {
    recordUsageEvent: jest.fn(async () => undefined),
  };
  Object.defineProperty(service, 'aiUsage', { value: aiUsage });
  return { coachRuns, operations, projector, aiUsage };
}

function installActivityReview(
  service: AiService,
  trigger: 'MANUAL' = 'MANUAL',
) {
  const prepared = {
    outcome: 'READY' as const,
    review: {
      id: 'review-1',
      lockedAt: new Date(),
      activityId: 42,
      userId: 'user-1',
      trigger,
    },
    lang: 'zh',
    unifiedInput: {
      sport_context: {
        family: 'RUNNING',
        sportCode: 'RUN',
        allowedMetricDomains: [],
        coachingFocus: [],
        forbiddenInferences: [],
      },
      temporal_context: {
        activity_local_date: '2026-07-29',
        activity_timezone: 'Asia/Shanghai',
        historical_load_as_of: '2026-07-29',
        historical_load_window_days: 14,
      },
    },
    evidenceSnapshot: {
      version: 'evidence-v1',
      unifiedInput: {},
      lang: 'zh',
    },
    evidenceHash: 'evidence-hash',
  };
  const persistGeneratedReview = jest.fn(async () => ({
    outcome: 'SUCCEEDED' as const,
    activityId: 42,
    weightedTokens: 321,
  }));
  Object.defineProperty(service, 'activityAiReviewService', {
    value: {
      prepareGeneration: jest.fn(async () => prepared),
      persistGeneratedReview,
    },
  });
  Object.defineProperty(service, 'logger', {
    value: { log: jest.fn() },
  });
  Object.defineProperty(service, 'getCoachModel', {
    value: () => 'fallback-model',
  });
  return { prepared, persistGeneratedReview };
}

describe('AiService background coach tasks', () => {
  it('rejects an ineligible state turn before reading Memory, history or health evidence', async () => {
    const service = Object.create(AiService.prototype) as AiService;
    const memory = { buildAmbientContext: jest.fn() };
    const history = jest.fn();
    const health = { getOverview: jest.fn() };
    Object.defineProperties(service, {
      aiDataConsent: {
        value: { assertGranted: jest.fn(async () => undefined) },
      },
      athleteStateAgent: {
        value: {
          assertEligible: jest.fn(async () => {
            throw new Error('FEATURE_ACCESS_REQUIRED');
          }),
        },
      },
      athleteMemory: { value: memory },
      healthData: { value: health },
      loadCoachContextFromDb: { value: history },
    });
    await expect(
      service['runCoachTurn']({
        session: { user: { id: 'athlete' } } as never,
        sid: 'state-session',
        lang: 'en',
        prompt: 'Refresh state.',
        activeSkillName: 'athlete-state',
        executionMode: 'background',
        resumeHistory: true,
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow('FEATURE_ACCESS_REQUIRED');
    expect(memory.buildAmbientContext).not.toHaveBeenCalled();
    expect(history).not.toHaveBeenCalled();
    expect(health.getOverview).not.toHaveBeenCalled();
  });
  it('persists a platform-funded Skill question and resumes its conversation without requiring a premature result', async () => {
    const service = Object.create(AiService.prototype) as AiService;
    Object.defineProperty(service, 'getCoachModel', {
      value: () => 'test-model',
    });
    const persistence = installBackgroundPersistence(service);
    Object.assign(persistence.projector, {
      pendingInteraction: { interactionId: 'question' },
    });
    const coachStream = jest.fn(async () =>
      (async function* () {
        yield {
          type: 'model_usage' as const,
          usage: { inputTokens: 8, outputTokens: 4 },
          provider: 'test',
          model: 'test-model',
          status: 'SUCCESS' as const,
        };
      })(),
    );
    Object.defineProperty(service, 'runCoachTurn', { value: coachStream });
    const result = await service.runBackgroundCoachTask({
      userId: 'user-1',
      lang: 'en',
      taskType: 'ATHLETE_STATE_UPDATE',
      activeSkillName: 'athlete-state',
      funding: 'PLATFORM',
      model: 'test-model',
      instructions: 'Refresh current state.',
      resumeHistory: true,
      allowUserInteraction: true,
      resultToolName: 'athlete_state.answer',
      validateResult: (value) => value,
    });
    expect(result).toMatchObject({
      awaitingInput: true,
      sessionId: 'background:task',
    });
    expect(coachStream).toHaveBeenCalledWith(
      expect.objectContaining({
        resumeHistory: true,
        platformFunded: true,
        backgroundTask: expect.objectContaining({
          resultToolName: 'athlete_state.answer',
        }),
      }),
    );
    expect(persistence.coachRuns.checkpoint).toHaveBeenLastCalledWith(
      expect.anything(),
      'awaiting_input',
      undefined,
      expect.anything(),
    );
    expect(persistence.operations.begin).not.toHaveBeenCalled();
    expect(persistence.operations.fail).not.toHaveBeenCalled();
    expect(persistence.aiUsage.recordUsageEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        operationId: null,
        usage: expect.objectContaining({ inputTokens: 8 }),
      }),
    );
  });
  it('uses an isolated background Agent run and aggregates successful usage', async () => {
    const service = Object.create(AiService.prototype) as AiService;
    Object.defineProperty(service, 'getCoachModel', {
      value: () => 'fallback-model',
    });
    const persistence = installBackgroundPersistence(service);
    const coachStream = jest.fn(async (input: Record<string, unknown>) => {
      const task = input.backgroundTask as {
        submitResult: (result: unknown) => Promise<void> | void;
      };
      await task.submitResult({ summary: '保持轻松。' });
      return (async function* () {
        yield {
          type: 'model_usage' as const,
          usage: {
            inputTokens: 10,
            outputTokens: 3,
            cachedInputTokens: 0,
            inputTokenDetails: {
              noCacheTokens: 10,
              cacheReadTokens: 0,
              cacheWriteTokens: undefined,
            },
          },
          model: 'agent-model',
          provider: 'test-provider',
          status: 'SUCCESS' as const,
        };
        yield {
          type: 'model_usage' as const,
          usage: {
            inputTokens: 4,
            outputTokens: 2,
            cachedInputTokens: 1,
            inputTokenDetails: {
              noCacheTokens: 3,
              cacheReadTokens: 1,
              cacheWriteTokens: undefined,
            },
          },
          model: 'agent-model',
          provider: 'test-provider',
          status: 'SUCCESS' as const,
        };
        yield {
          type: 'result' as const,
          subtype: 'success' as const,
          is_error: false,
          result: '',
        };
      })();
    });
    Object.defineProperty(service, 'runCoachTurn', { value: coachStream });

    const run = await service.runBackgroundCoachTask({
      userId: 'user-1',
      lang: 'zh',
      taskType: 'ATHLETE_CHECK_IN',
      activeSkillName: 'readiness-check',
      instructions: 'Assess today.',
      validateResult: (result) => result as { summary: string },
    });

    expect(run.result).toEqual({ summary: '保持轻松。' });
    expect(run.usage).toMatchObject({
      inputTokens: 14,
      outputTokens: 5,
      cachedInputTokens: 1,
      reported: true,
    });
    expect(run.provider).toBe('test-provider');
    expect(run.model).toBe('agent-model');
    expect(run).toMatchObject({
      runId: 'run-1',
      operationId: 'operation-1',
      replayed: false,
    });
    expect(coachStream).toHaveBeenCalledWith(
      expect.objectContaining({
        executionMode: 'background',
        activeSkillName: 'readiness-check',
        sid: 'background:task',
        operationId: 'operation-1',
      }),
    );
    expect(persistence.coachRuns.checkpoint).toHaveBeenLastCalledWith(
      expect.any(Object),
      'completed',
      undefined,
      expect.objectContaining({ resultType: 'ATHLETE_CHECK_IN' }),
    );
    expect(persistence.operations.complete).toHaveBeenCalledWith(
      'user-1',
      'operation-1',
    );
    expect(persistence.aiUsage.recordUsageEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        operationId: 'operation-1',
        callKey: 'operation-1:background-aggregate',
        kind: AiUsageKind.OTHER,
        usage: expect.objectContaining({
          inputTokens: 14,
          outputTokens: 5,
          cachedInputTokens: 1,
        }),
      }),
    );
    expect(
      persistence.aiUsage.recordUsageEvent.mock.invocationCallOrder[0],
    ).toBeLessThan(persistence.operations.complete.mock.invocationCallOrder[0]);
    expect(
      persistence.coachRuns.checkpoint.mock.invocationCallOrder.at(-1),
    ).toBeLessThan(
      persistence.operations.markDelivered.mock.invocationCallOrder[0],
    );
    expect(
      persistence.operations.markDelivered.mock.invocationCallOrder[0],
    ).toBeLessThan(persistence.operations.complete.mock.invocationCallOrder[0]);
  });

  it('replays an activity review after its billing operation disappears during delivery', async () => {
    const service = Object.create(AiService.prototype) as AiService;
    const { prepared, persistGeneratedReview } = installActivityReview(
      service,
      'MANUAL',
    );
    const persistence = installBackgroundPersistence(service);
    persistence.operations.markDelivered.mockRejectedValueOnce(
      new Error('operation not found'),
    );
    const review = { markdown: '### 结论\n训练稳定。' };
    const coachStream = jest.fn(async (input: Record<string, unknown>) => {
      const task = input.backgroundTask as {
        submitResult: (result: unknown) => Promise<void> | void;
      };
      await task.submitResult(review);
      return (async function* () {
        yield {
          type: 'result' as const,
          subtype: 'success' as const,
          is_error: false,
          result: '',
        };
      })();
    });
    Object.defineProperty(service, 'runCoachTurn', { value: coachStream });

    await expect(
      service.runManualActivityReview(prepared.review.id, {
        lockedAt: prepared.review.lockedAt,
      }),
    ).rejects.toThrow('operation not found');
    expect(persistGeneratedReview).not.toHaveBeenCalled();

    expect(persistence.coachRuns.checkpoint).toHaveBeenLastCalledWith(
      expect.any(Object),
      'completed',
      undefined,
      expect.objectContaining({
        resultType: 'ACTIVITY_REVIEW',
        resultRef: expect.objectContaining({ result: review }),
      }),
    );

    const storedResult =
      persistence.coachRuns.checkpoint.mock.lastCall?.[3]?.resultRef;
    const [initialInput] = persistence.coachRuns.beginBackground.mock.calls[0];
    const replay = jest.fn(async () => ({
      replay: {
        runId: 'run-1',
        operationId: 'operation-1',
        result: storedResult,
      },
    }));
    Object.assign(persistence.coachRuns, { beginBackground: replay });

    await expect(
      service.runManualActivityReview(prepared.review.id, {
        lockedAt: prepared.review.lockedAt,
      }),
    ).resolves.toMatchObject({ outcome: 'SUCCEEDED', activityId: 42 });
    expect(replay).toHaveBeenCalledWith(
      expect.objectContaining({
        dedupeKey: initialInput.dedupeKey,
        inputHash: initialInput.inputHash,
        triggerRef: prepared.review.id,
      }),
    );
    expect(persistGeneratedReview).toHaveBeenCalledTimes(1);
    expect(persistGeneratedReview).toHaveBeenCalledWith(
      expect.objectContaining({ prepared, markdown: review.markdown }),
    );
    expect(coachStream).toHaveBeenCalledTimes(1);
    expect(persistence.operations.get).toHaveBeenCalledWith(
      'user-1',
      'operation-1',
    );
    expect(persistence.operations.markDelivered).toHaveBeenCalledTimes(1);
    expect(persistence.operations.fail).not.toHaveBeenCalled();
    expect(persistence.operations.complete).not.toHaveBeenCalled();
  });

  it('audits a platform-funded run without admitting or charging a user operation', async () => {
    const service = Object.create(AiService.prototype) as AiService;
    Object.defineProperty(service, 'getCoachModel', {
      value: () => 'fallback-model',
    });
    const persistence = installBackgroundPersistence(service);
    const coachStream = jest.fn(async (input: Record<string, unknown>) => {
      const task = input.backgroundTask as {
        submitResult: (result: unknown) => Promise<void> | void;
      };
      await task.submitResult({ summary: '今天保持轻松。' });
      return (async function* () {
        yield {
          type: 'model_usage' as const,
          usage: { inputTokens: 9, outputTokens: 3 },
          model: 'agent-model',
          provider: 'test-provider',
          status: 'SUCCESS' as const,
        };
        yield {
          type: 'result' as const,
          subtype: 'success' as const,
          is_error: false,
          result: '',
        };
      })();
    });
    Object.defineProperty(service, 'runCoachTurn', { value: coachStream });

    const run = await service.runBackgroundCoachTask({
      userId: 'user-1',
      lang: 'zh',
      taskType: 'TODAY_SUGGESTION',
      activeSkillName: 'readiness-check',
      instructions: 'Assess today.',
      funding: 'PLATFORM',
      model: 'fallback-model',
      usageKind: AiUsageKind.TODAY_SUGGESTION,
      validateResult: (result) => result as { summary: string },
    });

    expect(run).toMatchObject({
      result: { summary: '今天保持轻松。' },
      runId: 'run-1',
      operationId: 'operation-1',
    });
    expect(persistence.operations.begin).not.toHaveBeenCalled();
    expect(persistence.operations.heartbeat).not.toHaveBeenCalled();
    expect(persistence.operations.markDelivered).not.toHaveBeenCalled();
    expect(persistence.operations.complete).not.toHaveBeenCalled();
    expect(persistence.operations.fail).not.toHaveBeenCalled();
    expect(persistence.aiUsage.recordUsageEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        operationId: null,
        callKey: 'operation-1:background-aggregate',
        kind: AiUsageKind.TODAY_SUGGESTION,
      }),
    );
    expect(persistence.coachRuns.checkpoint).toHaveBeenLastCalledWith(
      expect.any(Object),
      'completed',
      undefined,
      expect.objectContaining({ resultType: 'TODAY_SUGGESTION' }),
    );
  });

  it('replays a completed background run without calling the model or recording a second attempt', async () => {
    const service = Object.create(AiService.prototype) as AiService;
    Object.defineProperty(service, 'getCoachModel', {
      value: () => 'fallback-model',
    });
    const coachStream = jest.fn();
    const coachRuns = {
      beginBackground: jest.fn(async () => ({
        replay: {
          runId: 'run-existing',
          operationId: 'operation-existing',
          result: {
            resultType: 'ATHLETE_CHECK_IN',
            result: { summary: '使用已完成结果。' },
            usage: {
              inputTokens: 8,
              outputTokens: 2,
              cachedInputTokens: 1,
              reported: true,
            },
            provider: 'test-provider',
            model: 'test-model',
          },
        },
      })),
    };
    const operations = {
      get: jest.fn(async () => ({ status: 'COMPLETED' })),
      markDelivered: jest.fn(),
      complete: jest.fn(),
    };
    Object.defineProperty(service, 'coachRuns', { value: coachRuns });
    Object.defineProperty(service, 'operations', { value: operations });
    Object.defineProperty(service, 'runCoachTurn', { value: coachStream });

    const replayed = await service.runBackgroundCoachTask({
      userId: 'user-1',
      lang: 'zh',
      taskType: 'ATHLETE_CHECK_IN',
      activeSkillName: 'readiness-check',
      instructions: 'Assess today.',
      validateResult: (result) => result as { summary: string },
    });

    expect(replayed).toMatchObject({
      result: { summary: '使用已完成结果。' },
      usage: expect.objectContaining({
        inputTokens: 8,
        outputTokens: 2,
        cachedInputTokens: 1,
        reported: true,
      }),
      runId: 'run-existing',
      operationId: 'operation-existing',
      replayed: true,
    });
    expect(replayed.usage.cachedInputTokens).toBe(1);
    expect(coachStream).not.toHaveBeenCalled();
    expect(operations.markDelivered).not.toHaveBeenCalled();
  });

  it('finishes delivery from a durable replay without calling the model again', async () => {
    const service = Object.create(AiService.prototype) as AiService;
    Object.defineProperty(service, 'getCoachModel', {
      value: () => 'fallback-model',
    });
    const coachStream = jest.fn();
    const coachRuns = {
      beginBackground: jest.fn(async () => ({
        replay: {
          runId: 'run-existing',
          operationId: 'operation-existing',
          result: {
            resultType: 'ATHLETE_CHECK_IN',
            result: { summary: '使用已完成结果。' },
            usage: { inputTokens: 8, outputTokens: 2 },
            provider: 'test-provider',
            model: 'test-model',
          },
        },
      })),
    };
    const operations = {
      get: jest.fn(async () => ({
        id: 'operation-existing',
        status: 'STARTED',
      })),
      markDelivered: jest.fn(async () => ({ status: 'RUNNING' })),
      complete: jest.fn(async () => ({ status: 'COMPLETED' })),
    };
    Object.defineProperty(service, 'coachRuns', { value: coachRuns });
    Object.defineProperty(service, 'operations', { value: operations });
    Object.defineProperty(service, 'runCoachTurn', { value: coachStream });

    await expect(
      service.runBackgroundCoachTask({
        userId: 'user-1',
        lang: 'zh',
        taskType: 'ATHLETE_CHECK_IN',
        activeSkillName: 'readiness-check',
        instructions: 'Assess today.',
        validateResult: (result) => result as { summary: string },
      }),
    ).resolves.toMatchObject({ replayed: true });

    expect(coachStream).not.toHaveBeenCalled();
    expect(operations.markDelivered).toHaveBeenCalledWith({
      userId: 'user-1',
      operationId: 'operation-existing',
      resultRef: {
        kind: 'BACKGROUND_COACH_RUN',
        runId: 'run-existing',
        taskKind: 'ATHLETE_CHECK_IN',
      },
    });
    expect(operations.complete).toHaveBeenCalledWith(
      'user-1',
      'operation-existing',
    );
  });

  it('keeps an API-owned operation separate when replaying a durable task', async () => {
    const service = Object.create(AiService.prototype) as AiService;
    Object.defineProperty(service, 'getCoachModel', {
      value: () => 'fallback-model',
    });
    const coachRuns = {
      beginBackground: jest.fn(async () => ({
        replay: {
          runId: 'run-existing',
          operationId: 'operation-existing',
          result: {
            resultType: 'ACTIVITY_REVIEW',
            result: { markdown: '已保存的复盘。' },
            usage: { inputTokens: 8, outputTokens: 2 },
            provider: 'test-provider',
            model: 'test-model',
          },
        },
      })),
    };
    const operations = {
      get: jest.fn(),
      markDelivered: jest.fn(),
      complete: jest.fn(),
    };
    Object.defineProperty(service, 'coachRuns', { value: coachRuns });
    Object.defineProperty(service, 'operations', { value: operations });
    Object.defineProperty(service, 'runCoachTurn', { value: jest.fn() });

    const replayed = await service.runBackgroundCoachTask({
      userId: 'user-1',
      lang: 'zh',
      taskType: 'ACTIVITY_REVIEW',
      activeSkillName: 'activity-review',
      instructions: 'Review the supplied activity.',
      callerManagedOperationId: 'operation-from-api',
      validateResult: (result) => result as { markdown: string },
    });

    expect(replayed).toMatchObject({
      runId: 'run-existing',
      operationId: 'operation-from-api',
      replayed: true,
    });
    expect(operations.get).not.toHaveBeenCalled();
    expect(operations.markDelivered).not.toHaveBeenCalled();
    expect(operations.complete).not.toHaveBeenCalled();
  });

  it('runs an anonymous task through the same Agent loop with no account tools', async () => {
    const service = Object.create(AiService.prototype) as AiService;
    Object.defineProperty(service, 'getCoachModel', {
      value: () => 'fallback-model',
    });
    Object.defineProperty(service, 'logger', {
      value: { log: jest.fn() },
    });
    const coachStream = jest.fn(async (input: Record<string, unknown>) => {
      const task = input.backgroundTask as {
        submitResult: (result: unknown) => Promise<void> | void;
      };
      await task.submitResult({ verdict: '轻松跑' });
      return (async function* () {
        yield {
          type: 'model_usage' as const,
          usage: { inputTokens: 12, outputTokens: 4 },
          model: 'public-model',
          provider: 'test-provider',
          status: 'SUCCESS' as const,
        };
        yield {
          type: 'result' as const,
          subtype: 'success' as const,
          is_error: false,
          result: '',
        };
      })();
    });
    Object.defineProperty(service, 'runCoachTurn', { value: coachStream });

    const result = await service.runAnonymousCoachTask({
      lang: 'zh',
      taskType: 'PUBLIC_ACTIVITY_REVIEW',
      activeSkillName: 'activity-review',
      instructions: 'Review only the supplied evidence.',
      allowedToolNames: [],
      requestRef: 'request-1',
      validateResult: (value) => value as { verdict: string },
    });

    expect(result).toMatchObject({
      result: { verdict: '轻松跑' },
      provider: 'test-provider',
      model: 'public-model',
      usage: { inputTokens: 12, outputTokens: 4, reported: true },
    });
    expect(coachStream).toHaveBeenCalledWith(
      expect.objectContaining({
        executionMode: 'background',
        activeSkillName: 'activity-review',
        allowWithoutConsent: true,
        backgroundTask: expect.objectContaining({
          taskType: 'PUBLIC_ACTIVITY_REVIEW',
          allowedToolNames: [],
        }),
      }),
    );
  });

  it('routes today suggestion through the background readiness task', async () => {
    const service = Object.create(AiService.prototype) as AiService;
    const runBackgroundCoachTask = jest.fn(
      async (input: { validateResult: (value: unknown) => unknown }) => ({
        result: input.validateResult({
          summary: '今天进行 30 分钟轻松活动。',
          tags: ['轻松活动', '观察状态'],
          coachDecisionHandling: [],
        }),
        usage: {
          inputTokens: 10,
          outputTokens: 5,
          cachedInputTokens: 0,
          reported: true,
        },
        provider: 'test-provider',
        model: 'test-model',
      }),
    );
    Object.defineProperty(service, 'runBackgroundCoachTask', {
      value: runBackgroundCoachTask,
    });

    const result = await service.generateTrainingAdviceSnippet({
      userId: 'user-1',
      lang: 'zh',
      context: { groundingRules: { hasActivePlan: false } },
      taskType: 'TODAY_SUGGESTION',
      usageKind: AiUsageKind.TODAY_SUGGESTION,
      triggerType: 'HOME_TODAY_SUGGESTION',
      triggerRef: '2026-10-26:zh',
    });

    expect(result.summary).toBe('今天进行 30 分钟轻松活动。');
    expect(runBackgroundCoachTask).toHaveBeenCalledWith(
      expect.objectContaining({
        taskType: 'TODAY_SUGGESTION',
        activeSkillName: null,
        usageKind: AiUsageKind.TODAY_SUGGESTION,
        triggerType: 'HOME_TODAY_SUGGESTION',
        triggerRef: '2026-10-26:zh',
      }),
    );
  });

  it('never joins a prior lease for the same review, but shares the current lease', async () => {
    const service = Object.create(AiService.prototype) as AiService;
    const generate = jest.fn(
      async (_id: string, options: { lockedAt: Date }) => ({
        outcome: 'SKIPPED',
        code: String(options.lockedAt.getTime()),
      }),
    );
    Object.defineProperty(service, 'generateActivityAiReview', {
      value: generate,
    });
    const run = (ms: number) =>
      service.runManualActivityReview('review-1', {
        lockedAt: new Date(ms),
      });
    const [old, current, joined] = await Promise.all([run(1), run(2), run(2)]);
    expect(old).toMatchObject({ code: '1' });
    expect(current).toMatchObject({ code: '2' });
    expect(joined).toBe(current);
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it('cannot start or recover an inline review owned by another process', async () => {
    const service = Object.create(AiService.prototype) as AiService;
    const recoverInlineRunFailure = jest.fn();
    const generateActivityAiReview = jest.fn();
    Object.assign(service, {
      logger: { log: jest.fn() },
      prisma: { activity: { findFirst: async () => ({ id: 42 }) } },
      aiDataConsent: { assertGranted: async () => undefined },
      activityAiReviewService: {
        beginManualReview: async () => ({
          id: 'review-1',
          lockedAt: new Date(),
          joinOnly: true,
        }),
        recoverInlineRunFailure,
      },
      generateActivityAiReview,
    });
    await expect(
      service.streamActivityAiAnalysis(
        'activity',
        'user-1',
        false,
        'en',
        'DEFAULT',
        'operation-1',
      ),
    ).rejects.toMatchObject({ response: { code: 'AI_OPERATION_IN_PROGRESS' } });
    expect(generateActivityAiReview).not.toHaveBeenCalled();
    expect(recoverInlineRunFailure).not.toHaveBeenCalled();
  });

  it('runs an explicitly requested activity review through the durable activity-review skill', async () => {
    const service = Object.create(AiService.prototype) as AiService;
    const { prepared, persistGeneratedReview } = installActivityReview(service);
    const runBackgroundCoachTask = jest.fn(
      async (input: Parameters<AiService['runBackgroundCoachTask']>[0]) => {
        expect(() => input.validateResult({
          markdown: 'The recorded activity was completed at a consistent pace.',
        })).toThrow(expect.objectContaining({
          code: 'ACTIVITY_REVIEW_LANGUAGE_MISMATCH',
          correction: expect.stringContaining('Simplified Chinese'),
        }));
        return {
          result: input.validateResult({ markdown: '### 结论\n训练稳定。' }),
          usage: {
            inputTokens: 100,
            outputTokens: 20,
            cachedInputTokens: 0,
            reported: true,
          },
          provider: 'test-provider',
          model: 'test-model',
          runId: 'run-1',
          operationId: 'operation-1',
          replayed: false,
        };
      },
    );
    Object.defineProperty(service, 'runBackgroundCoachTask', {
      value: runBackgroundCoachTask,
    });

    const results = await Promise.all([
      service.runManualActivityReview('review-1', {
        lockedAt: prepared.review.lockedAt,
      }),
      service.runManualActivityReview('review-1', {
        lockedAt: prepared.review.lockedAt,
        joinOnly: true,
        callerManagedOperationId: 'caller-operation',
      }),
    ]);
    expect(results).toEqual([
      expect.objectContaining({ outcome: 'SUCCEEDED', activityId: 42 }),
      expect.objectContaining({ outcome: 'SUCCEEDED', activityId: 42 }),
    ]);
    expect(runBackgroundCoachTask).toHaveBeenCalledTimes(1);
    expect(persistGeneratedReview).toHaveBeenCalledTimes(1);
    expect(runBackgroundCoachTask).toHaveBeenCalledWith(
      expect.objectContaining({
        taskType: 'ACTIVITY_REVIEW',
        activeSkillName: 'activity-review',
        usageKind: AiUsageKind.ACTIVITY_ANALYSIS,
        allowedToolNames: [],
        triggerType: 'ACTIVITY_REVIEW_MANUAL',
        triggerRef: 'review-1',
      }),
    );
    const activityReviewTask = runBackgroundCoachTask.mock.calls[0][0];
    expect(activityReviewTask.instructions).not.toContain('# Role');
    expect(activityReviewTask.instructions).not.toContain('# Coach voice');
    expect(activityReviewTask.instructions).toContain(
      '\"historical_load_as_of\":\"2026-07-29\"',
    );
    expect(activityReviewTask.instructions).toContain(
      '\"recency\":\"historical\"',
    );
    expect(activityReviewTask.instructions).toContain('activity_age_days');
    expect(persistGeneratedReview).toHaveBeenCalledWith(
      expect.objectContaining({
        prepared,
        markdown: '### 结论\n训练稳定。',
        operationId: 'operation-1',
      }),
    );
  });

  it('uses platform funding to repair a previously delivered activity review language', async () => {
    const service = Object.create(AiService.prototype) as AiService;
    const { prepared } = installActivityReview(service, 'MANUAL');
    const runBackgroundCoachTask = jest.fn(async () => ({
      result: { markdown: '### 结论\n训练稳定。' }, usage: {}, operationId: 'platform-run',
    }));
    Object.defineProperty(service, 'runBackgroundCoachTask', { value: runBackgroundCoachTask });

    await service.runManualActivityReview(prepared.review.id, {
      lockedAt: prepared.review.lockedAt,
      languageRepair: {
        reviewId: prepared.review.id,
        evidenceHash: prepared.evidenceHash,
      },
    });
    expect(runBackgroundCoachTask).toHaveBeenCalledWith(expect.objectContaining({
      funding: 'PLATFORM',
      callerManagedOperationId: undefined,
    }));
  });

  it('decouples generateTrainingAdviceSnippet from readiness-check and mandatory training.data_coverage while preserving clean read tools and grounding rules', async () => {
    const service = Object.create(AiService.prototype) as AiService;
    const runBackgroundCoachTask = jest.fn(
      async (input: Parameters<AiService['runBackgroundCoachTask']>[0]) => ({
        result: input.validateResult({
          summary: '可导入 FIT 文件，或连接 Intervals.icu。',
          tags: ['数据接入'],
          coachDecisionHandling: [],
        }),
        usage: {
          inputTokens: 10,
          outputTokens: 5,
          cachedInputTokens: 0,
          reported: true,
        },
        provider: 'test-provider',
        model: 'test-model',
      }),
    );
    Object.defineProperty(service, 'runBackgroundCoachTask', {
      value: runBackgroundCoachTask,
    });

    await service.generateTrainingAdviceSnippet({
      userId: 'user-1',
      lang: 'zh',
      context: {
        activityEvidence: {
          kind: 'activity_evidence',
          coverageInspection: {
            required: true,
            reasons: ['NEVER_RECORDED_ACTIVITY'],
          },
        },
        padding: 'x'.repeat(8_100),
        groundingRules: { tailRule: 'TAIL_GROUNDING_RULE_MUST_SURVIVE' },
      },
    });

    const task = runBackgroundCoachTask.mock.calls[0][0];
    expect(task.activeSkillName).toBeNull();
    expect(task.requiredToolNames).toBeUndefined();
    expect(task.allowedToolNames).toEqual(
      expect.arrayContaining([
        'activity.search',
        'training.readiness',
        'training.data_coverage',
        'plan.schedule_view',
        'coach_task_submit_result',
      ]),
    );
    expect(task.allowedToolNames).not.toContain('activity.recent');
    const registeredToolNames = new Set(
      COACH_TOOL_DEFINITIONS.map((tool) => tool.name),
    );
    for (const toolName of task.allowedToolNames) {
      expect(registeredToolNames.has(toolName)).toBe(true);
    }
    expect(task.instructions).toContain(
      'never treat training.data_coverage or any other tool as a mandatory checklist',
    );
    expect(task.instructions).toContain(
      'Never generalize a supported provider into a generic watch',
    );
    expect(task.instructions).toContain('TAIL_GROUNDING_RULE_MUST_SURVIVE');
  });

  it.each([
    ['daily', 'plan-week-review', AiUsageKind.REVIEW_DAILY],
    ['weekly', 'plan-week-review', AiUsageKind.REVIEW_WEEKLY],
    ['monthly', 'plan-week-review', AiUsageKind.REVIEW_MONTHLY],
  ] as const)(
    'routes %s plan judgment through registered skill %s',
    async (scale, activeSkillName, usageKind) => {
      const service = Object.create(AiService.prototype) as AiService;
      const runBackgroundCoachTask = jest.fn(
        async (input: { validateResult: (value: unknown) => unknown }) => ({
          result: input.validateResult({
            decision: 'KEEP',
            presentation: 'GUIDANCE',
            action: null,
            targetWorkoutId: null,
            sourceWorkoutId: null,
            targetDate: null,
            rationale: '当前计划可继续执行。',
            confidence: 0.7,
            evidenceCodes: ['PLAN_ON_TRACK'],
            adjustmentIntent: null,
          }),
          usage: {
            inputTokens: 12,
            outputTokens: 4,
            cachedInputTokens: 0,
            reported: true,
          },
          provider: 'test-provider',
          model: 'test-model',
        }),
      );
      Object.defineProperty(service, 'runBackgroundCoachTask', {
        value: runBackgroundCoachTask,
      });

      const result = await new TrainingCoachAgent(service).generatePlanReviewJudgment({
        userId: 'user-1',
        lang: 'zh',
        scale,
        context: { meta: { athleteToday: '2026-10-26' } },
      });

      expect(result.decision).toBe('KEEP');
      expect(result.presentation).toBe('GUIDANCE');
      expect(runBackgroundCoachTask).toHaveBeenCalledWith(
        expect.objectContaining({
          taskType: `PLAN_${scale.toUpperCase()}_REVIEW`,
          activeSkillName,
          usageKind,
        }),
      );
      const passedTools = (
        runBackgroundCoachTask.mock.calls[0][0] as unknown as {
          allowedToolNames: string[];
        }
      ).allowedToolNames;
      const toolByName = new Map(
        COACH_TOOL_DEFINITIONS.map((tool) => [tool.name, tool]),
      );
      for (const toolName of passedTools) {
        const def = toolByName.get(toolName);
        expect(def).toBeDefined();
        expect(def?.kind ?? 'read').toBe('read');
      }
      if (scale === 'monthly') {
        expect(passedTools).toEqual(
          expect.arrayContaining([
            'plan.schedule_view',
            'training.aggregate',
            'compare.blocks',
            'pmc.range',
          ]),
        );
      }
    },
  );

  it.each(['daily', 'weekly', 'monthly'] as const)(
    'executes %s plan judgment through real runBackgroundCoachTask without throwing Unknown background coach skill (D-P0-1, P2-5)',
    async (scale) => {
      const envOverrides: Record<string, string | undefined> = {
        SELF_HOST_MODE: 'connected',
        AI_PROVIDER: 'custom-openai-compatible',
        AI_DEFAULT_MODEL: 'test-model',
        AI_REASONING_MODEL: 'test-model',
        OPENAI_DEFAULT_MODEL: undefined,
        OPENAI_REASONING_MODEL: undefined,
        AI_MODEL_CATALOG_JSON: undefined,
      };
      const previous = new Map(
        Object.keys(envOverrides).map((key) => [key, process.env[key]]),
      );
      for (const [key, value] of Object.entries(envOverrides)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }

      try {
        const service = Object.create(AiService.prototype) as AiService;
        installBackgroundPersistence(service);
        Object.defineProperty(service, 'logger', {
          value: { log: jest.fn(), warn: jest.fn(), error: jest.fn() },
        });
        Object.defineProperty(service, 'getCoachModel', {
          value: () => 'test-model',
        });
        const coachStream = jest.fn(
          async (turnInput: {
            activeSkillName?: string | null;
            backgroundTask?: {
              submitResult: (value: unknown) => Promise<void> | void;
            };
          }) => {
            expect(turnInput.activeSkillName).toBe('plan-week-review');
            expect(getCoachSkillByName(turnInput.activeSkillName!)).not.toBeNull();
            return (async function* () {
              await turnInput.backgroundTask?.submitResult({
                decision: 'KEEP',
                presentation: 'GUIDANCE',
                action: null,
                targetWorkoutId: null,
                sourceWorkoutId: null,
                targetDate: null,
                rationale: 'Schedule stays unchanged.',
                confidence: 0.8,
                evidenceCodes: ['PLAN_ON_TRACK'],
                adjustmentIntent: null,
              });
              yield {
                type: 'model_usage' as const,
                usage: { inputTokens: 20, outputTokens: 10 },
                provider: 'test',
                model: 'test-model',
                status: 'SUCCESS' as const,
              };
            })();
          },
        );
        Object.defineProperty(service, 'runCoachTurn', { value: coachStream });

        const result = await new TrainingCoachAgent(
          service,
        ).generatePlanReviewJudgment({
          userId: 'user-1',
          lang: 'en',
          scale,
          context: { meta: { athleteToday: '2026-10-26' } },
        });

        expect(result.decision).toBe('KEEP');
        expect(result.presentation).toBe('GUIDANCE');
        expect(coachStream).toHaveBeenCalledTimes(1);
        expect(coachStream.mock.calls[0][0].activeSkillName).toBe(
          'plan-week-review',
        );
        expect(
          getCoachSkillByName(coachStream.mock.calls[0][0].activeSkillName!),
        ).not.toBeNull();
      } finally {
        for (const [key, value] of previous.entries()) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
      }
    },
  );

  it('routes generatePlanReviewAdjustment through registered skill plan-review-adjustment (P2-5)', async () => {
    const service = Object.create(AiService.prototype) as AiService;
    const runBackgroundCoachTask = jest.fn(
      async (input: {
        activeSkillName: string;
        validateResult: (value: unknown) => unknown;
      }) => {
        expect(getCoachSkillByName(input.activeSkillName)).not.toBeNull();
        return {
          result: input.validateResult({ draft: null }),
          usage: {
            inputTokens: 10,
            outputTokens: 5,
            cachedInputTokens: 0,
            reported: true,
          },
          provider: 'test-provider',
          model: 'test-model',
          runId: 'run-adj-1',
          operationId: 'op-adj-1',
          replayed: false,
        };
      },
    );
    Object.defineProperty(service, 'runBackgroundCoachTask', {
      value: runBackgroundCoachTask,
    });

    await new TrainingCoachAgent(service).generatePlanReviewAdjustment({
      userId: 'user-1',
      lang: 'en',
      scale: 'daily',
      action: 'REDUCE_VOLUME',
      input: { before: {} },
      targetWorkoutId: 'w-1',
    });

    expect(runBackgroundCoachTask).toHaveBeenCalledWith(
      expect.objectContaining({
        activeSkillName: 'plan-review-adjustment',
      }),
    );
    expect(getCoachSkillByName('plan-review-adjustment')).not.toBeNull();
  });

  it('records requested DEFAULT and REASONING purposes for single-model self-host background tasks', async () => {
    const envOverrides: Record<string, string | undefined> = {
      SELF_HOST_MODE: 'connected',
      AI_PROVIDER: 'custom-openai-compatible',
      AI_DEFAULT_MODEL: 'qwen3.5-9b',
      AI_REASONING_MODEL: 'qwen3.5-9b',
      OPENAI_DEFAULT_MODEL: undefined,
      OPENAI_REASONING_MODEL: undefined,
      AI_MODEL_CATALOG_JSON: undefined,
    };
    const previous = new Map(
      Object.keys(envOverrides).map((key) => [key, process.env[key]]),
    );
    for (const [key, value] of Object.entries(envOverrides)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }

    try {
      for (const modelPurpose of ['DEFAULT', 'REASONING'] as const) {
        const service = Object.create(AiService.prototype) as AiService;
        Object.defineProperty(service, 'getCoachModel', {
          value: () => 'qwen3.5-9b',
        });
        const persistence = installBackgroundPersistence(service);
        const coachStream = jest.fn(async (input: Record<string, unknown>) => {
          const task = input.backgroundTask as {
            submitResult: (result: unknown) => Promise<void> | void;
          };
          await task.submitResult({ summary: 'ok' });
          return (async function* () {
            yield {
              type: 'model_usage' as const,
              usage: { inputTokens: 12, outputTokens: 6 },
              model: 'qwen3.5-9b',
              provider: 'custom-openai-compatible',
              status: 'SUCCESS' as const,
            };
            yield {
              type: 'result' as const,
              subtype: 'success' as const,
              is_error: false,
              result: '',
            };
          })();
        });
        Object.defineProperty(service, 'runCoachTurn', { value: coachStream });

        await service.runBackgroundCoachTask({
          userId: 'user-1',
          lang: 'en',
          taskType: 'ATHLETE_CHECK_IN',
          activeSkillName: 'readiness-check',
          instructions: 'Assess today.',
          modelPurpose,
          validateResult: (result) => result as { summary: string },
        });

        expect(persistence.aiUsage.recordUsageEvent).toHaveBeenCalledWith(
          expect.objectContaining({
            provider: 'custom-openai-compatible',
            model: 'qwen3.5-9b',
            purpose: modelPurpose,
          }),
        );
      }
    } finally {
      for (const [key, value] of previous) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it('allows TODAY_SUGGESTION to run with activeSkillName=null and without forced tool-inspection prompt', async () => {
    const service = Object.create(AiService.prototype) as AiService;
    Object.defineProperty(service, 'getCoachModel', {
      value: () => 'test-model',
    });
    installBackgroundPersistence(service);
    const coachStream = jest.fn(async (input) => {
      input.backgroundTask.submitResult({ summary: 'ok' });
      return (async function* () {
        yield {
          type: 'model_usage' as const,
          usage: { inputTokens: 10, outputTokens: 5 },
          provider: 'test',
          model: 'test-model',
          status: 'SUCCESS' as const,
        };
      })();
    });
    Object.defineProperty(service, 'runCoachTurn', { value: coachStream });

    const run = await service.runBackgroundCoachTask({
      userId: 'user-1',
      lang: 'zh',
      taskType: 'TODAY_SUGGESTION',
      activeSkillName: null,
      funding: 'PLATFORM',
      model: 'test-model',
      allowedToolNames: ['training.readiness', 'coach_task_submit_result'],
      requiredToolNames: [],
      instructions: 'Seed context only.',
      validateResult: (value) => value as { summary: string },
    });

    expect(run.result).toEqual({ summary: 'ok' });
    expect(coachStream).toHaveBeenCalledWith(
      expect.objectContaining({
        activeSkillName: undefined,
        intent: undefined,
      }),
    );
    const passedPrompt = coachStream.mock.calls[0][0].prompt as string;
    expect(passedPrompt).not.toContain(
      'Use the normal Coach tools to inspect authoritative facts',
    );
    expect(passedPrompt).not.toContain('Do not write a conversational answer.');
    expect(passedPrompt).toContain(
      'Write the athlete-facing message inside coach_task_submit_result rather than as raw assistant text.',
    );
    expect(passedPrompt).toContain('Task type: TODAY_SUGGESTION');
  });
});
