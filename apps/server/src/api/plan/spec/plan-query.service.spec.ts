import { describe, expect, it, jest } from '@jest/globals';
import { PlanQueryService } from '../application/plan-query.service';

describe('PlanQueryService.findExportablePlan', () => {
  it('excludes THIRD_PARTY workouts in query filter while preserving TRAININGLOADAI and EXTERNAL_AI', async () => {
    const findFirst = jest.fn(async () => ({
      id: 'plan-1',
      workouts: [],
    }));
    const service = new PlanQueryService(
      {} as never,
      { findFirst } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const today = new Date('2026-12-18T00:00:00Z');
    await service.findExportablePlan({
      userId: 'user-1',
      planId: 'plan-1',
      today,
    });

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          workouts: expect.objectContaining({
            where: expect.objectContaining({
              origin: { not: 'THIRD_PARTY' },
              scheduledDate: { gte: today },
            }),
          }),
        }),
      }),
    );
  });
});
