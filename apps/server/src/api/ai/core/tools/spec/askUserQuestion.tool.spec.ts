import { describe, expect, it } from '@jest/globals';
import { validateAiToolInput, type AiToolContext } from '../../tool.types';
import { askUserQuestionTool } from '../askUserQuestion.tool';

const input = {
  questions: [
    {
      id: 'availability',
      header: '训练安排',
      question: '你每周可以训练几天？',
      options: [
        { value: 'three', label: '3 天' },
        { value: 'four', label: '4 天' },
      ],
    },
  ],
};

describe('ask_user_question response boundary', () => {
  it('collects up to eight gaps in one round while retaining the per-question option bound', async () => {
    const batch = { questions: Array.from({ length: 8 }, (_, index) => ({ ...input.questions[0], id: `gap_${index}`,
      options: input.questions[0].options.map((option) => ({ ...option, description: option.label })),
    })) };
    expect(await validateAiToolInput(askUserQuestionTool, {} as AiToolContext, batch)).toEqual({ ok: true });
    expect(await validateAiToolInput(askUserQuestionTool, {} as AiToolContext, {
      questions: [...batch.questions, { ...input.questions[0], id: 'extra' }],
    })).toMatchObject({ ok: false });
    expect(await validateAiToolInput(askUserQuestionTool, {} as AiToolContext, {
      questions: [{ ...input.questions[0], options: Array.from({ length: 5 }, (_, index) => ({ value: `v${index}`, label: `Choice ${index}`, description: `Option ${index}` })) }],
    })).toMatchObject({ ok: false });
  });
  it('keeps a self-identified new-plan question with its active workflow', async () => {
    for (const metadata of [{ source: 'plan-builder' }, { skill: 'plan-builder' }]) {
      const question = { ...input, metadata };
      expect(await askUserQuestionTool.checkPermissions!({} as AiToolContext, question))
        .toMatchObject({ ok: false, code: 'ACTIVE_SKILL_REQUIRED' });
      expect(await askUserQuestionTool.checkPermissions!({ activeSkillName: 'plan-builder' } as AiToolContext, question))
        .toMatchObject({ ok: true });
    }
    expect(await askUserQuestionTool.checkPermissions!({} as AiToolContext, input))
      .toMatchObject({ ok: true });
  });

  it('blocks another structured question after the athlete declined the set', async () => {
    const result = await askUserQuestionTool.validateInput?.(
      Object.assign({} as AiToolContext, {
        questionResponse: { declinedAll: true, skippedQuestionIds: [] },
      } satisfies Pick<AiToolContext, 'questionResponse'>),
      input,
    );

    expect(result).toMatchObject({
      ok: false,
      code: 'USER_DECLINED_QUESTIONS',
    });
  });

  it('allows omitting option description or passing an empty description string', async () => {
    expect(
      await validateAiToolInput(askUserQuestionTool, {} as AiToolContext, input),
    ).toEqual({ ok: true });
    expect(
      await validateAiToolInput(askUserQuestionTool, {} as AiToolContext, {
        questions: [
          {
            ...input.questions[0],
            options: [
              { value: 'three', label: '3 天', description: '' },
              { value: 'four', label: '4 天', description: '   ' },
            ],
          },
        ],
      }),
    ).toEqual({ ok: true });
    expect(
      await validateAiToolInput(askUserQuestionTool, {} as AiToolContext, {
        questions: [
          {
            ...input.questions[0],
            options: [
              { value: 'three', label: '3 天', description: 123 as never },
              { value: 'four', label: '4 天' },
            ],
          },
        ],
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
  });
});
