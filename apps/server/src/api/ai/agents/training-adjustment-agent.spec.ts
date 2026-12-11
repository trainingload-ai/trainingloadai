import * as runtime from '../core/tool-loop-agent.runtime';
import {
  confirmTrainingAdjustment,
  streamTrainingAdjustment,
} from './training-adjustment-agent';
import type { CoachQueryYield } from '../core/coach-query-yield';

describe('streamTrainingAdjustment unified PlanCalendarDraft convergence', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('converges calendar-move turns to plan.calendar_edit and excludes retired proposal preview tools', () => {
    const captured: Array<Parameters<typeof runtime.streamCoachAnswer>[0]> = [];
    jest
      .spyOn(runtime, 'streamCoachAnswer')
      .mockImplementation((args) => {
        captured.push(args);
        return (async function* () {
          // empty mock stream
        })();
      });

    streamTrainingAdjustment(
      {
        tools: [
          { name: 'plan.schedule_view', kind: 'read', isReadOnly: true },
          { name: 'calendar.day_markers.list', kind: 'read', isReadOnly: true },
          { name: 'plan.calendar_edit', kind: 'draft', isReadOnly: false },
          { name: 'plan.proposal_preview', kind: 'draft', isReadOnly: false },
          { name: 'coach_decision_draft', kind: 'draft', isReadOnly: false },
          { name: 'skill.activate', kind: 'read', isReadOnly: true },
          { name: 'mutation_user_body_weight', kind: 'mutation', isReadOnly: false },
        ] as never,
        ctx: {} as never,
        messages: [{ role: 'user', content: '把周三的课移到周五' }],
      },
      {
        sid: 'calendar-move:preview-1',
        planId: 'plan-1',
        previewId: 'preview-1',
        branchId: 'branch-1',
        range: { from: '2026-12-07', to: '2026-12-20' },
        impact: {
          workoutId: 'w-1',
          from: '2026-12-09',
          to: '2026-12-11',
          reasons: [],
          weeks: [],
        },
      },
    );

    expect(captured).toHaveLength(1);
    const turn = captured[0];
    expect(turn.activeSkill?.name).toBe('schedule-management');
    expect(turn.activeSkill?.prompt).toContain('plan.calendar_edit');
    expect(turn.activeSkill?.prompt).not.toContain('plan.proposal_preview');
    expect(turn.activeSkill?.prompt).not.toContain('coach_decision_draft');
    const toolNames = turn.tools.map((tool) => tool.name);
    expect(toolNames).toEqual(
      expect.arrayContaining([
        'plan.schedule_view',
        'calendar.day_markers.list',
        'plan.calendar_edit',
      ]),
    );
    expect(toolNames).not.toContain('plan.proposal_preview');
    expect(toolNames).not.toContain('coach_decision_draft');
    expect(toolNames).not.toContain('skill.activate');
    expect(toolNames).not.toContain('mutation_user_body_weight');
  });
});

describe('bound calendar confirmation delivery', () => {
  it.each(['APPLIED', 'CONFLICT', 'SKIPPED'])('explains the actual %s receipt in chat', async (result) => {
    const branching = {
      decisionConversationBranch: jest.fn(async () => 'branch'),
      approveDecision: jest.fn(async () => undefined),
      applyDecision: jest.fn(async () => ({ result, branch: { id: 'branch' } })),
    };
    const events: CoachQueryYield[] = [];
    for await (const event of confirmTrainingAdjustment({
      branching: branching as never, userId: 'athlete', sid: 'session', branchId: 'branch',
      decisionId: 'decision', assistantMessageId: 'assistant', comment: '确认这些调整',
      proposedBefore: new Date('2026-12-09T00:00:00Z'), signal: new AbortController().signal,
      i18n: { t: (key: string) => key }, lang: 'zh',
    } as never)) events.push(event);
    const expected = result === 'APPLIED'
      ? 'common.coachRuntime.calendarConfirmationApplied'
      : 'common.coachRuntime.calendarConfirmationNotApplied';
    expect(branching.applyDecision).toHaveBeenCalledTimes(1);
    expect(events).toContainEqual(expect.objectContaining({
      type: 'stream_event', event: expect.objectContaining({ type: 'text_delta', text: expected, placement: 'answer' }),
    }));
    expect(events.at(-1)).toMatchObject({ type: 'result', result: expected });
  });
});
