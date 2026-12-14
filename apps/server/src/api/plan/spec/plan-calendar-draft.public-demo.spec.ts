jest.mock('@thallesp/nestjs-better-auth', () => ({
  AuthService: class {},
}));
jest.mock('better-auth/node', () => ({
  fromNodeHeaders: jest.fn((headers) => headers),
}));
jest.mock('better-auth/oauth2', () => ({
  verifyBearerToken: jest.fn(),
}));

import { PUBLIC_DEMO_ACCESS_METADATA } from '@/public-demo/allow-public-demo.decorator';
import { PUBLIC_DEMO_CAPABILITIES } from '@shared/public-demo-policy';
import {
  CalendarWorkingDraftListController,
  PlanCalendarDraftController,
} from '../controllers/plan-calendar-draft.controller';
import { CoachBranchingController } from '@/api/ai/coach-branching.controller';

describe('Public Demo read-only access metadata for calendar drafts and pending proposals', () => {
  it('allows read-only calendar working draft queries for Public Demo and keeps every write route closed', () => {
    expect(
      Reflect.getMetadata(
        PUBLIC_DEMO_ACCESS_METADATA,
        PlanCalendarDraftController.prototype.current,
      ),
    ).toBe(PUBLIC_DEMO_CAPABILITIES.PLANS_READ);

    expect(
      Reflect.getMetadata(
        PUBLIC_DEMO_ACCESS_METADATA,
        CalendarWorkingDraftListController.prototype.list,
      ),
    ).toBe(PUBLIC_DEMO_CAPABILITIES.PLANS_READ);

    for (const handler of [
      PlanCalendarDraftController.prototype.begin,
      PlanCalendarDraftController.prototype.patch,
      PlanCalendarDraftController.prototype.undo,
      PlanCalendarDraftController.prototype.resume,
      PlanCalendarDraftController.prototype.review,
      PlanCalendarDraftController.prototype.confirm,
      PlanCalendarDraftController.prototype.discard,
    ]) {
      expect(
        Reflect.getMetadata(PUBLIC_DEMO_ACCESS_METADATA, handler),
      ).toBeUndefined();
    }
  });

  it('allows read-only pending proposal queries for Public Demo and keeps confirm/discard/withdraw closed', () => {
    expect(
      Reflect.getMetadata(
        PUBLIC_DEMO_ACCESS_METADATA,
        CoachBranchingController.prototype.listPendingProposals,
      ),
    ).toBe(PUBLIC_DEMO_CAPABILITIES.AI_HISTORY_READ);

    expect(
      Reflect.getMetadata(
        PUBLIC_DEMO_ACCESS_METADATA,
        CoachBranchingController.prototype.listPendingCourseChanges,
      ),
    ).toBe(PUBLIC_DEMO_CAPABILITIES.AI_HISTORY_READ);

    for (const handler of [
      CoachBranchingController.prototype.confirmPendingProposals,
      CoachBranchingController.prototype.discardPendingProposals,
      CoachBranchingController.prototype.withdrawPendingProposal,
    ]) {
      expect(
        Reflect.getMetadata(PUBLIC_DEMO_ACCESS_METADATA, handler),
      ).toBeUndefined();
    }
  });
});
