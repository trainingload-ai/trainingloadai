import { Logger } from '@nestjs/common';
import { pendingCourseAdditionUndoTool } from '../pendingCourseAdditionUndo.tool';
import { previewToolInputForLog, createAiSdkCoachTools } from '../../ai-sdk-tool-adapter';
import type { AiToolContext } from '../../tool.types';

function fixture() {
  const discard = jest.fn(async () => ({
    id: 'addition',
    revision: 4,
    state: 'DISCARDED',
  }));
  const ctx = {
    signal: new AbortController().signal,
    lang: 'zh',
    i18n: { t: (key: string) => key },
    session: { user: { id: 'athlete' } },
    currentUserPrompt: '今天不想做这个恢复训练。',
    planService: { transitionIndependentWorkoutDraft: discard },
  } as unknown as AiToolContext;
  const input = {
    draftId: 'addition',
    revision: 3,
    userRequest: ctx.currentUserPrompt!,
  };
  return { ctx, input, discard };
}

describe('pending course addition cancellation', () => {
  it.each(['execute', 'permission'])('redacts the full request on an SDK %s failure', async (failure) => {
    const { ctx, input, discard } = fixture();
    const previous = process.env.AI_COACH_DEBUG_TOOLS;
    process.env.AI_COACH_DEBUG_TOOLS = '1';
    const warnings = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      if (failure === 'execute') discard.mockRejectedValueOnce(new Error('Draft version changed'));
      else Object.assign(ctx, { session: { user: { id: '' } } });
      const sdk = createAiSdkCoachTools({ ctx, tools: [pendingCourseAdditionUndoTool] });
      const result = await sdk.plan_pending_addition_undo.execute!(input, { toolCallId: 'call', messages: [] });
      expect(result).toMatchObject({ stage: failure === 'execute' ? 'execute' : 'check_permissions' });
      const logged = warnings.mock.calls.map((call) => String(call[0])).join('\n');
      expect(logged).toContain('argsPreview=[omitted]');
      expect(logged).not.toContain(input.userRequest);
    } finally {
      warnings.mockRestore();
      if (previous === undefined) delete process.env.AI_COACH_DEBUG_TOOLS;
      else process.env.AI_COACH_DEBUG_TOOLS = previous;
    }
  });

  it('omits the current user request from debug parameter previews', () => {
    const { input } = fixture();
    expect(previewToolInputForLog('plan_pending_addition_undo', input, 1600)).toBe('[omitted]');
  });

  it('discards only the named addition using the current owner and expected version', async () => {
    const { ctx, input, discard } = fixture();
    await expect(
      pendingCourseAdditionUndoTool.execute(ctx, input),
    ).resolves.toMatchObject({
      kind: 'pending_course_addition_undone',
      state: 'DISCARDED',
      revision: 4,
    });
    expect(discard).toHaveBeenCalledWith('athlete', 'addition', {
      action: 'DISCARD',
      expectedRevision: 3,
    });
  });

  it('rejects a previous or model-written request before calling its owner', async () => {
    const { ctx, input, discard } = fixture();
    const sdk = createAiSdkCoachTools({
      ctx,
      tools: [pendingCourseAdditionUndoTool],
    });
    const result = await sdk.plan_pending_addition_undo.execute!(
      { ...input, userRequest: '昨天的请求' },
      { toolCallId: 'call', messages: [] },
    );
    expect(result).toMatchObject({ code: 'INVALID_INPUT' });
    expect(discard).not.toHaveBeenCalled();
  });

  it('does not turn a changed-version rejection into a cancellation receipt', async () => {
    const { ctx, input, discard } = fixture();
    discard.mockRejectedValueOnce(new Error('Draft version changed'));
    await expect(
      pendingCourseAdditionUndoTool.execute(ctx, input),
    ).rejects.toThrow('Draft version changed');
    expect(discard).toHaveBeenCalledTimes(1);
  });
});
