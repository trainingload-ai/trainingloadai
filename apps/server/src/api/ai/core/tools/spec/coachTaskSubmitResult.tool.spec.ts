import { z } from 'zod';
import { PublicReviewValidationError } from '@/api/public/workout-review/public-review-result';
import { coachTaskSubmitResultTool } from '../coachTaskSubmitResult.tool';

describe('coachTaskSubmitResultTool', () => {
  it('is hidden outside a server-owned background task', async () => {
    await expect(
      Promise.resolve(coachTaskSubmitResultTool.isEnabled?.({} as never)),
    ).resolves.toBe(false);
  });

  it('validates and forwards the structured result to the task sink', async () => {
    const submitResult = jest.fn(async () => undefined);
    const ctx = {
      backgroundTask: {
        taskType: 'ATHLETE_CHECK_IN',
        allowedToolNames: [],
        submitResult,
      },
    };

    const output = await coachTaskSubmitResultTool.execute(ctx as never, {
      result: { summary: '今天轻松训练。', tags: ['恢复'] },
    });

    expect(submitResult).toHaveBeenCalledWith({
      summary: '今天轻松训练。',
      tags: ['恢复'],
    });
    expect(output).toEqual({
      kind: 'coach_task_result_accepted',
      taskType: 'ATHLETE_CHECK_IN',
    });
  });

  it('rejects submission until every hard evidence tool has completed', () => {
    const completedToolNames = new Set<string>();
    const ctx = {
      backgroundTask: {
        taskType: 'TODAY_SUGGESTION',
        allowedToolNames: ['training.data_coverage'],
        requiredToolNames: ['training.data_coverage'],
        completedToolNames,
        submitResult: jest.fn(),
      },
    };
    const input = { result: { summary: '待判断', tags: [] } };

    expect(
      coachTaskSubmitResultTool.validateInput?.(ctx as never, input),
    ).toMatchObject({
      ok: false,
      code: 'REQUIRED_EVIDENCE_MISSING',
    });

    completedToolNames.add('training.data_coverage');
    expect(
      coachTaskSubmitResultTool.validateInput?.(ctx as never, input),
    ).toEqual({ ok: true });
  });

  it('converts ZodError from validateResult into a structured field-level correction response', async () => {
    const schema = z.object({
      headline: z.string().min(5),
      schedule: z.array(
        z.object({
          day: z.string(),
          durationMinutes: z.number().int().positive(),
        }),
      ),
    });
    const ctx = {
      backgroundTask: {
        taskType: 'REVIEW_DIGEST',
        allowedToolNames: [],
        submitResult: (raw: unknown) => {
          schema.parse(raw);
        },
      },
    };

    const output = await coachTaskSubmitResultTool.execute(ctx as never, {
      result: {
        headline: 'ok',
        schedule: [{ day: '2026-12-20', durationMinutes: -10 }],
      },
    });

    expect(output).toEqual({
      code: 'VALIDATION_ERROR',
      error: expect.stringContaining('headline:'),
      stage: 'execute',
    });
    expect(output).toEqual({
      code: 'VALIDATION_ERROR',
      error: expect.stringContaining('schedule.0.durationMinutes:'),
      stage: 'execute',
    });
  });

  it('returns structured correction when PublicReviewValidationError is thrown', async () => {
    const ctx = {
      backgroundTask: {
        taskType: 'PUBLIC_WORKOUT_REVIEW',
        allowedToolNames: [],
        submitResult: () => {
          throw new PublicReviewValidationError('overview必须为80至2400个字符');
        },
      },
    };

    const output = await coachTaskSubmitResultTool.execute(ctx as never, {
      result: { overview: 'too short' },
    });

    expect(output).toEqual({
      code: 'PUBLIC_REVIEW_INVALID',
      error: 'overview必须为80至2400个字符',
      stage: 'execute',
    });
  });
});
