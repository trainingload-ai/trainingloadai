import { ActivityIntensityEvidenceService } from '../activity-intensity-evidence.service';

function makeMocks() {
  const activityFindMany = jest.fn(async () => []);
  const zoneFindMany = jest.fn(async () => []);
  const peakFindMany = jest.fn(async () => []);
  const distributionFindMany = jest.fn(async () => []);
  const cogganFindMany = jest.fn(async () => []);
  const trainingEffectFindMany = jest.fn(async () => []);
  const snapshotFindMany = jest.fn(async () => []);

  const activities = {
    findMany: activityFindMany,
    zones: () => ({ findMany: zoneFindMany }),
  };
  const prisma = {
    activityPeakMetric: { findMany: peakFindMany },
    activityMetricDistribution: { findMany: distributionFindMany },
    activityCoggan: { findMany: cogganFindMany },
    activityTrainingEffect: { findMany: trainingEffectFindMany },
    activityFitnessMetricsSnapshot: { findMany: snapshotFindMany },
  };
  const service = new ActivityIntensityEvidenceService(
    activities as never,
    prisma as never,
  );
  return {
    service,
    activityFindMany,
    zoneFindMany,
    peakFindMany,
    distributionFindMany,
    cogganFindMany,
    trainingEffectFindMany,
    snapshotFindMany,
  };
}

describe('ActivityIntensityEvidenceService', () => {
  it('queries only the top <=3 eligible activities in a single concurrent batch and omits 4th-12th', async () => {
    const mocks = makeMocks();
    mocks.activityFindMany.mockResolvedValueOnce([
      {
        id: 101,
        hashId: 'run-1',
        sportType: 'RUN',
        sportDefinitionCode: 'ROAD_RUNNING',
        timerTime: 3900,
        elapsedTime: 3920,
        distance: 13010,
        avgSpeed: 13010 / 3900,
        maxHeartRate: 167,
        viPace: 1.02,
        paHr: -0.72,
      },
      {
        id: 102,
        hashId: 'run-2',
        sportType: 'RUN',
        sportDefinitionCode: 'ROAD_RUNNING',
        timerTime: 3000,
        elapsedTime: 3000,
        distance: 8800,
        avgSpeed: 8800 / 3000,
        maxHeartRate: 144,
        viPace: 1.01,
        paHr: 0,
      },
      {
        id: 103,
        hashId: 'ride-3',
        sportType: 'CYCLING',
        sportDefinitionCode: 'ROAD_CYCLING',
        timerTime: 5400,
        elapsedTime: 5400,
        distance: 45000,
        avgSpeed: 8.33,
        maxHeartRate: 162,
        viPace: null,
        paHr: 1.5,
      },
    ] as never);
    mocks.zoneFindMany.mockResolvedValueOnce([
      {
        activityId: 101,
        zoneType: 'HEART_RATE',
        order: 4,
        duration: 1236,
        percent: 33.1,
      },
    ] as never);
    mocks.peakFindMany.mockResolvedValueOnce([
      {
        activityId: 101,
        type: 'hr',
        scaleType: 'TIME',
        scaleValue: 600,
        value: 163.7,
        startElapsedSec: 3240,
        endElapsedSec: 3840,
      },
    ] as never);
    mocks.distributionFindMany.mockResolvedValueOnce([
      {
        activityId: 101,
        metric: 'HEART_RATE',
        unit: 'bpm',
        q25: 139,
        median: 144,
        q75: 153,
      },
    ] as never);
    mocks.cogganFindMany.mockResolvedValueOnce([
      { activityId: 101, intensityFactor: 0.95, variabilityIndex: 1.03 },
    ] as never);
    mocks.trainingEffectFindMany.mockResolvedValueOnce([
      { activityId: 101, trainingEffect: 3.23, recoveryHours: 49 },
    ] as never);
    mocks.snapshotFindMany.mockResolvedValueOnce([
      { activityId: 101, lthrValue: 166 },
    ] as never);

    const candidates = [
      { hashId: 'short-0', sportType: 'RUN', durationMinutes: 10 },
      {
        hashId: 'summary-0',
        sportType: 'RUN',
        durationMinutes: 60,
        dataAvailability: 'SUMMARY_ONLY',
      },
      { hashId: 'strength-0', sportType: 'STRENGTH', durationMinutes: 45 },
      { hashId: 'run-1', sportType: 'RUN', durationMinutes: 65 },
      { hashId: 'run-1', sportType: 'RUN', durationMinutes: 65 }, // duplicate
      { hashId: 'run-2', sportType: 'RUN', durationMinutes: 50 },
      { hashId: 'ride-3', sportType: 'CYCLING', durationMinutes: 90 },
      ...Array.from({ length: 9 }, (_, i) => ({
        hashId: `older-${i + 4}`,
        sportType: 'RUN',
        durationMinutes: 45,
      })),
    ];

    const map = await mocks.service.loadFactsForActivities(
      'user-1',
      candidates,
    );

    expect(mocks.activityFindMany).toHaveBeenCalledTimes(1);
    expect(mocks.activityFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          AND: expect.arrayContaining([
            expect.objectContaining({
              userId: 'user-1',
              hashId: { in: ['run-1', 'run-2', 'ride-3'] },
            }),
          ]),
        }),
      }),
    );

    // Single concurrent batch query per evidence table for topIds only.
    for (const fn of [
      mocks.zoneFindMany,
      mocks.peakFindMany,
      mocks.distributionFindMany,
      mocks.cogganFindMany,
      mocks.trainingEffectFindMany,
      mocks.snapshotFindMany,
    ]) {
      expect(fn).toHaveBeenCalledTimes(1);
      expect(fn).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            activityId: { in: [101, 102, 103] },
          }),
        }),
      );
    }

    expect(map.size).toBe(3);
    expect(map.get('run-1')).toMatchObject({
      avgPacePerKm: '5:00/km',
      maxHr: 167,
      lthr: 166,
      intensityFactor: 0.95,
      trainingEffect: 3.2,
      recoveryHours: 49,
      zoneMinutes: { hrZ4Plus: 21, hrZ4PlusPct: 33 },
      peaks: { hr10m: { value: 164, windowMin: '54-64m' } },
    });
    expect(map.get('run-1')).not.toHaveProperty('pattern');
    expect(map.has('older-4')).toBe(false);
    expect(map.has('short-0')).toBe(false);
    expect(map.has('summary-0')).toBe(false);
    expect(map.has('strength-0')).toBe(false);
  });

  it('makes zero DB queries when all candidates are ineligible', async () => {
    const mocks = makeMocks();
    const map = await mocks.service.loadFactsForActivities('user-1', [
      { hashId: 's1', sportType: 'STRENGTH', durationMinutes: 60 },
      { hashId: 's2', sportType: 'RUN', durationMinutes: 12 },
      {
        hashId: 's3',
        sportType: 'RUN',
        durationMinutes: 50,
        dataAvailability: 'SUMMARY_ONLY',
      },
    ]);

    expect(map.size).toBe(0);
    expect(mocks.activityFindMany).not.toHaveBeenCalled();
    expect(mocks.zoneFindMany).not.toHaveBeenCalled();
  });

  it('degrades safely to an empty Map on database errors without throwing', async () => {
    const mocks = makeMocks();
    mocks.activityFindMany.mockRejectedValueOnce(new Error('db timeout'));

    const map = await mocks.service.loadFactsForActivities('user-1', [
      { hashId: 'run-1', sportType: 'RUN', durationMinutes: 60 },
    ]);

    expect(map).toBeInstanceOf(Map);
    expect(map.size).toBe(0);
  });
});
