import { CoachMemoryExtractionEnqueuer } from './coach-memory-extraction-enqueuer.service';
import { describe, expect, it, jest } from '@jest/globals';

describe('CoachMemoryExtractionEnqueuer', () => {
  const input = {
    userId: 'user-1',
    sessionId: 'session-1',
    sourceMessageId: 'message-1',
    content: 'I slept badly last night.',
  };

  function setup(args: { consent: boolean; preference?: boolean }) {
    const upsert = jest.fn(async () => ({ id: 'job-1' }));
    const isGranted = jest.fn(async () => args.consent);
    const isEnabled = jest.fn(async () => args.preference ?? true);
    const service = new CoachMemoryExtractionEnqueuer(
      { isEnabled } as never,
      { isGranted } as never,
    );
    return {
      service,
      isGranted,
      isEnabled,
      upsert,
      tx: { aiCoachMemoryExtractionJob: { upsert } } as never,
    };
  }

  it('does not enqueue after the current AI consent is withdrawn', async () => {
    const { service, tx, isEnabled, upsert } = setup({ consent: false });

    await expect(
      service.enqueueEligibleMessage({ ...input, tx }),
    ).resolves.toBe(null);
    expect(isEnabled).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it('creates the idempotent job only when consent and memory are enabled', async () => {
    const { service, tx, isGranted, isEnabled, upsert } = setup({
      consent: true,
      preference: true,
    });

    await expect(
      service.enqueueEligibleMessage({ ...input, tx }),
    ).resolves.toEqual({ id: 'job-1' });
    expect(isGranted).toHaveBeenCalledWith(input.userId, tx);
    expect(isEnabled).toHaveBeenCalledWith(input.userId, tx);
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          sourceMessageId_policyVersion: expect.objectContaining({
            sourceMessageId: input.sourceMessageId,
          }),
        },
      }),
    );
  });

  it('excludes system-prefilled today suggestion context prompts from memory extraction', async () => {
    const { service, tx, isGranted, upsert } = setup({
      consent: true,
      preference: true,
    });

    await expect(
      service.enqueueEligibleMessage({
        ...input,
        tx,
        content: '围绕今天的建议聊聊：今天建议轻松跑 30 分钟',
        message: {
          content: [
            { type: 'text', text: '围绕今天的建议聊聊：今天建议轻松跑 30 分钟' },
            {
              type: 'tool_result',
              tool_use_id: 'client:today_suggestion_context',
              content: {
                kind: 'today_suggestion_context',
                version: 2,
                suggestionId: 'tok-1',
              },
            },
          ],
        },
      }),
    ).resolves.toBe(null);
    expect(isGranted).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it('excludes ai_plan_seed and coach_question_skip messages while keeping real question replies', async () => {
    const { service, tx, upsert } = setup({
      consent: true,
      preference: true,
    });

    await expect(
      service.enqueueEligibleMessage({
        ...input,
        tx,
        message: {
          content: [
            { type: 'text', text: 'Plan seed' },
            {
              type: 'tool_result',
              tool_use_id: 'client:ai_plan_seed',
              content: { kind: 'ai_plan_seed', payload: {} },
            },
          ],
        },
      }),
    ).resolves.toBe(null);

    await expect(
      service.enqueueEligibleMessage({
        ...input,
        tx,
        content: '跳过',
        message: {
          content: [
            { type: 'text', text: '跳过' },
            {
              type: 'tool_result',
              tool_use_id: 'q-call-1',
              content: {
                kind: 'coach_question_skip',
                repliesToAssistantMessageId: 'm-1',
                questionToolUseId: 'q-call-1',
              },
            },
          ],
        },
      }),
    ).resolves.toBe(null);
    expect(upsert).not.toHaveBeenCalled();

    await expect(
      service.enqueueEligibleMessage({
        ...input,
        tx,
        content: '每周可以跑 4 天',
        message: {
          content: [
            { type: 'text', text: '每周可以跑 4 天' },
            {
              type: 'tool_result',
              tool_use_id: 'q-call-2',
              content: {
                kind: 'coach_question_reply',
                repliesToAssistantMessageId: 'm-1',
                questionToolUseId: 'q-call-2',
                answers: { weekly_days: '4' },
                notes: {},
              },
            },
          ],
        },
      }),
    ).resolves.toEqual({ id: 'job-1' });
    expect(upsert).toHaveBeenCalledTimes(1);
  });

  it('S13: skips enqueueing when an explicit memory proposal already exists for sourceMessageId', async () => {
    const { service, upsert } = setup({ consent: true, preference: true });
    const tx = {
      aiCoachMemoryExtractionJob: { upsert },
      coachDecision: {
        findMany: jest.fn(async () => [
          {
            payload: {
              payload: {
                kind: 'athlete_memory_update',
                sourceMessageId: input.sourceMessageId,
              },
            },
          },
        ]),
      },
    } as never;

    await expect(
      service.enqueueEligibleMessage({ ...input, tx }),
    ).resolves.toBe(null);
    expect(upsert).not.toHaveBeenCalled();
  });
});
