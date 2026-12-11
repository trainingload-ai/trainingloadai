import { describe, expect, it, jest } from '@jest/globals';
import { CoachDecisionState } from '@prisma/client';
import { AthleteStateMemoryDecisionInvalidationService } from '../athlete-state-memory-decision-invalidation.service';

describe('AthleteStateMemoryDecisionInvalidationService', () => {
  it('supersedes only mutable Athlete State decisions for the affected user', async () => {
    const updateMany = jest.fn(async () => ({ count: 1 }));
    const isAssessmentAnswerSource = jest.fn(async () => false);
    const service = new AthleteStateMemoryDecisionInvalidationService(
      { coachDecision: { updateMany } } as never,
      { isAssessmentAnswerSource } as never,
    );

    await service.handle({
      userId: 'athlete',
      change: 'DELETED',
      occurredAt: new Date().toISOString(),
    });

    expect(isAssessmentAnswerSource).not.toHaveBeenCalled();
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        state: {
          in: [
            CoachDecisionState.DRAFT,
            CoachDecisionState.PROPOSED,
            CoachDecisionState.APPROVED,
          ],
        },
        assessmentCases: { some: { userId: 'athlete' } },
      },
      data: { state: CoachDecisionState.SUPERSEDED },
    });
  });

  it('skips decision invalidation when memory changed from an assessment answer source', async () => {
    const updateMany = jest.fn(async () => ({ count: 1 }));
    const isAssessmentAnswerSource = jest.fn(async () => true);
    const service = new AthleteStateMemoryDecisionInvalidationService(
      { coachDecision: { updateMany } } as never,
      { isAssessmentAnswerSource } as never,
    );

    await service.handle({
      userId: 'athlete',
      change: 'CREATED',
      sourceMessageId: 'answer-msg-1',
      occurredAt: new Date().toISOString(),
    });

    expect(isAssessmentAnswerSource).toHaveBeenCalledWith(
      'athlete',
      'answer-msg-1',
    );
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('supersedes decisions when sourceMessageId is not an assessment answer', async () => {
    const updateMany = jest.fn(async () => ({ count: 1 }));
    const isAssessmentAnswerSource = jest.fn(async () => false);
    const service = new AthleteStateMemoryDecisionInvalidationService(
      { coachDecision: { updateMany } } as never,
      { isAssessmentAnswerSource } as never,
    );

    await service.handle({
      userId: 'athlete',
      change: 'CORRECTED',
      sourceMessageId: 'chat-msg-2',
      occurredAt: new Date().toISOString(),
    });

    expect(isAssessmentAnswerSource).toHaveBeenCalledWith(
      'athlete',
      'chat-msg-2',
    );
    expect(updateMany).toHaveBeenCalledTimes(1);
  });
});
