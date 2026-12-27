import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@thallesp/nestjs-better-auth', () => ({
  Session: () => () => undefined,
  OptionalAuth: () => () => undefined,
  AllowAnonymous: () => () => undefined,
  AuthService: class {},
}));
jest.mock('@/oauth/oauth-hybrid-auth.guard', () => ({
  OAuthHybridAuthGuard: class {},
}));

import { PUBLIC_DEMO_ACCESS_METADATA } from '@/public-demo/allow-public-demo.decorator';
import { PUBLIC_DEMO_CAPABILITIES } from '@shared/public-demo-policy';
import { AiController } from '../ai.controller';
import { coachPlanCalendarBlock } from '../core/coach-plan-calendar';
import { readCoachMutationReceipt } from '../core/coach-mutation-receipt';

describe('Item 135 server regressions', () => {
  it('P0-1: falls back to a default primary plan title when snapshot.plan.title is empty or whitespace', () => {
    const block = coachPlanCalendarBlock(
      'call-1',
      { showCalendar: true, from: '2026-12-11' },
      {
        asOf: '2026-12-11',
        plan: { id: 'plan-1', title: '   ' },
      },
    );

    expect(block).toEqual({
      type: 'tool_use',
      id: 'call-1:calendar',
      name: 'PlanCalendarView',
      input: {
        planId: 'plan-1',
        title: 'Training Plan',
        initialDate: '2026-12-11',
      },
    });
  });

  it('P1-2: clears undoUntil in readCoachMutationReceipt when the action has already been undone', () => {
    const receipt = readCoachMutationReceipt({
      id: 'act-1',
      userId: 'user-1',
      sid: 'sid-1',
      messageId: null,
      type: 'USER_BODY_METRIC_UPDATE',
      riskTier: 'LOW',
      summary: 'Recorded weight 68 kg',
      undoUntil: new Date('2099-12-11T10:00:30.000Z'),
      undoneAt: new Date('2026-12-11T10:00:10.000Z'),
      createdAt: new Date('2026-12-11T10:00:00.000Z'),
      reverseData: null,
      invocationKey: null,
      invocationAttemptId: null,
      invocationPayload: null,
      invocationInputHash: null,
      forwardData: null,
    });

    expect(receipt.undoUntil).toBeNull();
  });

  it('P1-8: grants Public Demo AI_HISTORY_READ access to readCoachMetricChart', () => {
    const capability = Reflect.getMetadata(
      PUBLIC_DEMO_ACCESS_METADATA,
      AiController.prototype.readCoachMetricChart,
    );

    expect(capability).toBe(PUBLIC_DEMO_CAPABILITIES.AI_HISTORY_READ);
  });
});
