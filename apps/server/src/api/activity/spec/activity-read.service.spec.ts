import { ActivityProcessingStatus } from '@prisma/client';
import { ActivityReadService } from '../activity-read.service';

describe('ActivityReadService.dataCoverageSince', () => {
  it('excludes terminal FAILED and PARTIAL_FAILED activities and merged duplicates from processing and ready counts', async () => {
    const activityGroupBy = jest.fn(async () => [
      {
        processingStatus: ActivityProcessingStatus.ANALYZING,
        _count: { _all: 1 },
      },
    ]);
    const activityCount = jest.fn(async () => 5);
    const activityFindFirst = jest.fn(async () => ({
      startTime: new Date('2026-12-23T08:00:00.000Z'),
      readyAt: new Date('2026-12-23T08:05:00.000Z'),
    }));
    const sourceGroupBy = jest.fn(async () => []);

    const prisma = {
      activity: {
        count: activityCount,
        findFirst: activityFindFirst,
        groupBy: activityGroupBy,
      },
      activitySource: {
        groupBy: sourceGroupBy,
      },
    };

    const service = new ActivityReadService(prisma as never);
    const result = await service.dataCoverageSince(
      'user-1',
      new Date('2026-11-20T00:00:00.000Z'),
    );

    expect(result.readyCount).toBe(5);
    expect(result.processing).toEqual([
      { status: ActivityProcessingStatus.ANALYZING, count: 1 },
    ]);

    expect(activityGroupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'user-1',
          state: 1,
          mergedIntoActivityId: null,
          readyAt: null,
          processingStatus: {
            notIn: [
              ActivityProcessingStatus.READY,
              ActivityProcessingStatus.FAILED,
              ActivityProcessingStatus.PARTIAL_FAILED,
            ],
          },
        }),
      }),
    );

    const countWhere = activityCount.mock.calls[0][0].where;
    expect(JSON.stringify(countWhere)).toContain('"mergedIntoActivityId":null');
  });
});
