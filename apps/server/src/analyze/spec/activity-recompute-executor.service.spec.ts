import { describe, expect, it, jest } from '@jest/globals';
import {
  ActivityRecomputeExecutorService,
  heartRateThresholdSnapshotMatches,
} from '../activity-recompute-executor.service';

describe('ActivityRecomputeExecutorService', () => {
  it('passes includeActivityEnds: true when delegating to ChronologicalActivityReplayService', async () => {
    const replay = jest.fn(async () => ({ completed: true }));
    const executor = new ActivityRecomputeExecutorService({ replay } as never);
    const effectiveFrom = new Date('2026-12-19T00:00:00.000Z');
    const effectiveTo = new Date('2026-12-19T09:52:44.000Z');

    await executor.executeMetricChangeRecompute({
      sourceJobId: 'job-1',
      userId: 'user-1',
      metricType: 'FTP',
      effectiveFrom,
      effectiveTo,
      lookbackDays: 7,
    });

    expect(replay).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        sourceJobType: 'ACTIVITY_RECOMPUTE',
        sourceJobId: 'job-1',
        effectiveFrom,
        effectiveTo,
        includeActivityEnds: true,
      }),
    );
  });
});

describe('heartRateThresholdSnapshotMatches', () => {
  it('matches identical real and missing thresholds', () => {
    expect(
      heartRateThresholdSnapshotMatches(
        { maxHrValue: 190, restHrValue: 50, lthrValue: null },
        {
          maxHeartRate: 190,
          restingHeartRate: 50,
          lactateThresholdHeartRate: null,
        },
      ),
    ).toBe(true);
  });

  it('does not treat a missing historical LTHR as matching a new real LTHR', () => {
    expect(
      heartRateThresholdSnapshotMatches(
        { maxHrValue: 190, restHrValue: 50, lthrValue: null },
        {
          maxHeartRate: 190,
          restingHeartRate: 50,
          lactateThresholdHeartRate: 170,
        },
      ),
    ).toBe(false);
  });

  it('recomputes when the MAXHR used by the estimated LTHR changes', () => {
    expect(
      heartRateThresholdSnapshotMatches(
        { maxHrValue: 190, restHrValue: 50, lthrValue: null },
        {
          maxHeartRate: 195,
          restingHeartRate: 50,
          lactateThresholdHeartRate: null,
        },
      ),
    ).toBe(false);
  });
});
