import { planCalendarEditTool } from '../planCalendarEdit.tool';
import { hasCurrentCalendarConfirmation } from '../../calendar-draft-confirmation';
import type { AiToolContext } from '../../tool.types';

const ready = {
  id: 'draft',
  planId: 'plan',
  title: 'Plan',
  revision: 5,
  stage: 'READY',
  updatedAt: '2026-11-30T00:00:00Z',
  edits: [{ kind: 'DELETE', workoutId: 'course', expectedRevision: 1 }],
  progress: { completed: 1, total: 1 },
  workouts: {},
};
function setup(stage = 'READY') {
  const drafts = {
    current: jest.fn().mockResolvedValue({ ...ready, stage }),
    review: jest.fn(),
    confirm: jest.fn().mockResolvedValue({ ...ready, stage: 'APPLIED' }),
  };
  const ctx = {
    session: { user: { id: 'athlete' } },
    calendarDrafts: drafts,
    currentUserPrompt: '你不能帮我确认吗？',
    currentTurnStartedAt: new Date('2026-11-30T01:00:00Z'),
  } as unknown as AiToolContext;
  const input = {
    action: 'CONFIRM' as const,
    planId: 'plan',
    draftId: 'draft',
    revision: 5,
    userConfirmation: ctx.currentUserPrompt,
  };
  return { ctx, input, drafts };
}
describe('calendar confirmation in the current conversation', () => {
  it.each([
    '你不能帮我确认吗？',
    '帮我确认吧',
    '确认这些调整', 'Confirm these changes', 'Apply these changes',
    'Can you apply these changes for me?',
  ])('accepts an explicit request: %s', (text) =>
    expect(hasCurrentCalendarConfirmation(text, text)).toBe(true),
  );
  it.each([
    '行吧，那就周三吧', '周三可以', '周三就可以', '不可以', '不能确认这些调整', '不能帮我确认',
    '先保存，等我确认再应用',
    '不要确认',
    '不确认',
    '如果合适就确认',
    '确认以后会怎么样？',
    'Can you save these changes?',
  ])('does not mistake another intent for approval: %s', (text) =>
    expect(hasCurrentCalendarConfirmation(text, text)).toBe(false),
  );
  it('reads the current canonical coaching completion rather than a stored incomplete snapshot', async () => {
    const {ctx,drafts} = setup();
    drafts.current.mockResolvedValue({...ready,review:{coachAssessmentComplete:true}});
    const result = await planCalendarEditTool.execute(ctx,{action:'READ',planId:'plan'});
    expect(result.requestedAction).toBe('READ');
    expect(result.review?.coachAssessmentComplete).toBe(true);
  });
  it('uses the same canonical confirmation service for an assessed existing draft', async () => {
    const { ctx, input, drafts } = setup();
    expect((await planCalendarEditTool.execute(ctx, input)).stage).toBe(
      'APPLIED',
    );
    expect(drafts.confirm).toHaveBeenCalledWith('athlete', 'plan', 'draft', 5);
    expect(drafts.review).not.toHaveBeenCalled();
  });
  it.each(['EDITING', 'NEEDS_ATTENTION', 'ARRANGING', 'CHECKING'])(
    'does not apply before the saved draft has been assessed: %s',
    async (stage) => {
      const { ctx, input, drafts } = setup(stage);
      await expect(planCalendarEditTool.execute(ctx, input)).rejects.toThrow();
      expect(drafts.confirm).not.toHaveBeenCalled();
    },
  );
  it('rejects a quote from an earlier turn even if validation was bypassed', async () => {
    const { ctx, input, drafts } = setup();
    ctx.currentUserPrompt = '那就周三吧';
    await expect(planCalendarEditTool.execute(ctx, input)).rejects.toThrow();
    expect(drafts.confirm).not.toHaveBeenCalled();
  });
  it('requires new approval if the draft changed during the confirmation turn', async () => {
    const { ctx, input, drafts } = setup();
    drafts.current.mockResolvedValue({
      ...ready,
      updatedAt: '2026-11-30T01:01:00Z',
    });
    await expect(planCalendarEditTool.execute(ctx, input)).rejects.toThrow();
    expect(drafts.confirm).not.toHaveBeenCalled();
  });
  it('keeps canonical application idempotent when the current draft has already closed', async () => {
    const { ctx, input, drafts } = setup();
    drafts.current.mockResolvedValue(null);
    expect((await planCalendarEditTool.execute(ctx, input)).stage).toBe(
      'APPLIED',
    );
    expect(drafts.confirm).toHaveBeenCalledTimes(1);
  });
});
