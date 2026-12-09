import { confirmTrainingAdjustment } from './training-adjustment-agent';
import type { CoachQueryYield } from '../core/coach-query-yield';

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
