import { planCalendarEditTool } from '../planCalendarEdit.tool';
import {
  hasCalendarConflictApproval,
  hasCurrentCalendarConfirmation,
} from '../../calendar-draft-confirmation';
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
    planService: {
      getActivePlan: jest.fn().mockResolvedValue({ plan: { id: 'plan' } }),
    },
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
  it('rejects the removed skipped-course operation before any draft write', () => {
    const { ctx } = setup();
    expect(planCalendarEditTool.validateInput!(ctx, {
      action: 'EDIT', planId: 'plan', draftId: 'draft', revision: 5,
      operation: { kind: 'SKIP', selection: { workoutIds: ['course'] } },
    })).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
  });

  it.each([
    '我知道有休息日冲突，为什么要确认？',
    '我了解休息日冲突，不要确认',
    '我知道有休息日冲突，但我不想确认',
    '我了解休息日冲突，确认是什么意思',
    'Explain why I should confirm the rest-day conflict',
    'I understand the rest-day conflict, but wait before applying',
  ])(
    'does not treat questions or objections as conflict approval: %s',
    (text) => {
      expect(hasCalendarConflictApproval(text)).toBe(false);
      expect(hasCurrentCalendarConfirmation(text, text)).toBe(false);
    },
  );
  it.each([
    '你不能帮我确认吗？',
    '帮我确认吧',
    '确认这些调整',
    'Confirm these changes',
    'Apply these changes',
    'Can you apply these changes for me?',
  ])('accepts an explicit request: %s', (text) =>
    expect(hasCurrentCalendarConfirmation(text, text)).toBe(true),
  );
  it.each([
    '行吧，那就周三吧',
    '周三可以',
    '周三就可以',
    '不可以',
    '不能确认这些调整',
    '不能帮我确认',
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
    const { ctx, drafts } = setup();
    drafts.current.mockResolvedValue({
      ...ready,
      review: { coachAssessmentComplete: true },
    });
    const result = await planCalendarEditTool.execute(ctx, {
      action: 'READ',
      planId: 'plan',
    });
    expect(result.requestedAction).toBe('READ');
    expect(result.review?.coachAssessmentComplete).toBe(true);
  });
  it('uses the same canonical confirmation service for an assessed existing draft', async () => {
    const { ctx, input, drafts } = setup();
    expect((await planCalendarEditTool.execute(ctx, input)).stage).toBe(
      'APPLIED',
    );
    expect(drafts.confirm).toHaveBeenCalledWith(
      'athlete',
      'plan',
      'draft',
      5,
      undefined,
    );
    expect(drafts.review).not.toHaveBeenCalled();
  });
  it('does not treat generic approval as acceptance of real calendar conflicts', async () => {
    const { ctx, input, drafts } = setup();
    drafts.current.mockResolvedValue({
      ...ready,
      calendarContext: {
        conflicts: [{ date: '2026-12-10', kind: 'REST' }],
        confirmationToken: 'a'.repeat(64),
      },
    });
    await expect(
      planCalendarEditTool.execute(ctx, {
        ...input,
        conflictAcknowledgement: 'a'.repeat(64),
      }),
    ).rejects.toMatchObject({
      response: { code: 'CALENDAR_DATE_CONFLICT_CONFIRMATION_REQUIRED' },
    });
    expect(drafts.confirm).not.toHaveBeenCalled();
    ctx.currentUserPrompt = '我已了解休息日冲突，仍然确认这些调整';
    await planCalendarEditTool.execute(ctx, {
      ...input,
      userConfirmation: ctx.currentUserPrompt,
      conflictAcknowledgement: 'a'.repeat(64),
    });
    expect(drafts.confirm).toHaveBeenCalledWith(
      'athlete',
      'plan',
      'draft',
      5,
      'a'.repeat(64),
    );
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

describe('one shared current-plan draft for all course changes', () => {
  const definition = {
    kind: 'ENDURANCE' as const,
    version: 1 as const,
    source: 'TEXT' as const,
    text: 'work 15m',
  };
  it('merges a mixed batch of additions, edits and deletions without applying any course', async () => {
    const { ctx, drafts } = setup();
    const patch = jest.fn().mockResolvedValue({ ...ready, stage: 'EDITING' });
    Object.assign(drafts, { patch });
    const edits = [
      {
        kind: 'ADD' as const,
        candidateKey: 'a84c14f5-1098-49bf-afeb-15db12c175b3',
        targetDate: '2026-12-10',
        workout: { sportType: 'RUN', name: 'Recovery', definition },
      },
      {
        kind: 'UPDATE' as const,
        workoutId: 'course',
        expectedRevision: 1,
        targetDate: '2026-12-11',
        workout: { sportType: 'RUN', definition },
      },
      {
        kind: 'DELETE' as const,
        workoutId: 'other-course',
        expectedRevision: 2,
      },
    ];
    await planCalendarEditTool.execute(ctx, {
      action: 'EDIT',
      planId: 'plan',
      draftId: 'draft',
      revision: 5,
      edits,
    });
    expect(patch).toHaveBeenCalledWith('athlete', 'plan', 'draft', 5, edits);
    expect(drafts.confirm).not.toHaveBeenCalled();
    expect(drafts.review).not.toHaveBeenCalled();
  });
  it('rejects another plan and malformed edits before writing', async () => {
    const { ctx, drafts } = setup();
    const patch = jest.fn();
    Object.assign(drafts, { patch });
    await expect(
      planCalendarEditTool.execute(ctx, {
        action: 'READ',
        planId: 'another-plan',
      }),
    ).rejects.toThrow('single current plan');
    await expect(
      planCalendarEditTool.execute(ctx, {
        action: 'EDIT',
        planId: 'plan',
        draftId: 'draft',
        revision: 5,
        edits: [
          {
            kind: 'ADD',
            candidateKey: 'invalid',
            targetDate: '2026-12-10',
            workout: { sportType: 'RUN', definition },
          },
        ],
      }),
    ).rejects.toThrow('valid course');
    expect(patch).not.toHaveBeenCalled();
  });
});

it('offers only the shared plan workflow for new local course proposals', async () => {
  const { COACH_TOOL_DEFINITIONS } = await import('../../tool.registry');
  const { coachDecisionDraftTool } = await import('../coachDecisionDraft.tool');
  const names = COACH_TOOL_DEFINITIONS.map((tool) => tool.name);
  expect(names).toContain('plan.calendar_edit');
  expect(names).not.toContain('present_independent_workout_draft');
  expect(names).not.toContain('present_plan_workout_adjustment_draft');
  const { ctx } = setup();
  expect(
    await coachDecisionDraftTool.validateInput!(ctx, {
      decisionType: 'PLAN_WORKOUT_ADD',
      payload: { planId: 'plan' },
    }),
  ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
});
