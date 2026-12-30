import { describe, expect, it, jest } from '@jest/globals';
import { SportType, UserFitnessMetricType } from '@prisma/client';
import {
  FitnessTimelineProjector,
  type FitnessTimelineObservation,
} from '@/algorithm/fitness-timeline';
import { computeBikeStress, computeIntensityFactor } from '@/algorithm/coggan';
import { ActivityDependencyFingerprintService } from '../activity-dependency-fingerprint.service';
import { ActivityFitnessContextResolverService } from '../activity-fitness-context-resolver.service';
import { FitnessTimelineObservationService } from '../fitness-timeline-observation.service';

const start = new Date('2026-01-02T10:00:00Z');
const end = new Date('2026-01-02T11:00:00Z');

function fixture() {
  const service = new ActivityFitnessContextResolverService(
    {
      activityPeakMetric: { findFirst: jest.fn(async () => null) },
      activitySource: {
        findMany: jest.fn(async () => [
          { metadata: { datasetQuality: { powerCoverage: 1 } } },
        ]),
      },
      userZoneSettingVersion: { findMany: jest.fn(async () => []) },
    } as never,
    {
      getComposedUserProfile: jest.fn(async () => ({})),
      listBodyMetricEvidenceAt: jest.fn(async () => []),
    } as never,
    new ActivityDependencyFingerprintService(),
    {
      resolveAt: jest.fn(async () => ({
        versionId: 'config-1',
        version: 1,
        effectiveAt: new Date('1970-01-01T00:00:00Z'),
        fingerprint: 'config-1',
        loadSources: ['POWER', 'HEART_RATE'],
        altitudeOptimizationModel: 'THRESHOLDMETHOD',
        altitudeThreshold: null,
        defaultVdotSource: 'FACTOR',
        vo2maxCorrectionFactor: 1,
        heartRateZoneModel: 'MHR',
        paceZoneModel: 'DANIELS',
        powerZoneModel: 'FRIEL',
      })),
    } as never,
    {
      resolve: jest.fn(async () => ({
        overall: 'input-1',
        dimensions: {
          HEART_RATE: 'hr',
          POWER: 'power',
          PACE: 'pace',
          PROFILE: 'profile',
          LOAD: 'load',
        },
      })),
    } as never,
  );
  const projector = new FitnessTimelineProjector([
    {
      metric: 'FTP',
      sport: 'RUN',
      value: 40,
      value2: null,
      effectiveAt: new Date('2026-01-01T11:00:00Z'),
      origin: 'AUTO',
      evidenceFingerprint: 'old-low-power',
    },
  ]);
  const activityEstimates: FitnessTimelineObservation[] = [
    {
      metric: 'FTP',
      sport: 'RUN',
      value: 300,
      value2: null,
      effectiveAt: end,
      sourceActivityIds: [42],
      evidenceFingerprint: 'current-power-estimate',
    },
  ];
  const request = {
    activity: {
      id: 42,
      userId: 'user-1',
      sportType: SportType.RUN as SportType,
      startTime: start,
      endTime: end,
      timerTime: 3600,
      elapsedTime: 3600,
      eftp: null as number | null,
      ecp: null,
      ewPrime: null,
      epmax: null,
    },
    projector,
    activityEstimates,
    automaticMetricTypes: [
      UserFitnessMetricType.FTP,
    ] as UserFitnessMetricType[],
  };
  return { service, projector, request };
}

describe('current activity estimate before load calculation', () => {
  it('fits current LIGHT evidence before load calculation even when activity eFTP is absent', async () => {
    const { service, request } = fixture();
    const points = [
      [30, 800],
      [60, 650],
      [180, 500],
      [600, 430],
      [1200, 330],
      [3600, 280],
    ];
    const observations = new FitnessTimelineObservationService(
      {
        activityPeakMetric: {
          findMany: jest.fn(async () =>
            points.map(([seconds, value]) => ({
              activityId: 42,
              sport: SportType.RUN,
              type: 'power',
              scaleType: 'TIME',
              scaleValue: seconds,
              value,
              activity: {
                sportType: SportType.RUN,
                sportDefinitionCode: 'RUNNING',
                startTime: start,
              },
            })),
          ),
        },
        activityLthrObservation: { findMany: jest.fn(async () => []) },
        activitySource: {
          findMany: jest.fn(async () => [
            {
              activityId: 42,
              metadata: { datasetQuality: { powerCoverage: 1 } },
            },
          ]),
        },
        activity: { findMany: jest.fn(async () => []) },
      } as never,
      { listVersions: jest.fn(async () => []) } as never,
    );
    const prepared = await observations.prepare('user-1', [42]);
    request.activityEstimates = await observations.calculate({
      userId: 'user-1',
      effectiveAt: end,
      eligibleActivityIds: [42],
      profile: {},
      prepared,
    });
    request.automaticMetricTypes = request.activityEstimates.map(
      (row) => row.metric as UserFitnessMetricType,
    );
    const resolved = await service.resolve(request);

    expect(resolved.metrics.FTP).toMatchObject({
      value: 381,
      source: 'ACTIVITY_BOOTSTRAP',
    });
    expect(
      computeBikeStress(
        computeIntensityFactor(381, resolved.profile.ftp!),
        3600,
      ),
    ).toBe(100);
  });

  it('uses the current validated FTP before calculating this activity load without rewriting history', async () => {
    const { service, projector, request } = fixture();
    const resolved = await service.resolve(request);

    expect(resolved.metrics.FTP).toMatchObject({
      value: 300,
      source: 'ACTIVITY_BOOTSTRAP',
      effectiveAt: end,
    });
    expect(
      computeBikeStress(
        computeIntensityFactor(300, resolved.profile.ftp!),
        3600,
      ),
    ).toBe(100);
    expect(
      projector.resolve({ metric: 'FTP', sport: 'RUN', at: start }),
    ).toMatchObject({ value: 40 });
    expect(projector.changePoints()).toEqual([]);
  });

  it('does not let an unrelated estimate enable an unchecked raw eFTP override', async () => {
    const { service, request } = fixture();
    request.activity.eftp = 2500;
    request.activityEstimates[0].sport = 'CYCLING';
    expect((await service.resolve(request)).metrics.FTP).toMatchObject({
      value: 40,
      source: 'AUTO',
    });
  });

  it('rejects an out-of-range candidate produced by the real speed estimator', async () => {
    const { service, request } = fixture();
    request.activity.sportType = SportType.CYCLING;
    request.projector.applyExternal({
      metric: 'CS',
      sport: 'CYCLING',
      value: 5,
      value2: 0,
      effectiveAt: start,
      origin: 'AUTO',
      evidenceFingerprint: 'old-speed',
    });
    const observations = new FitnessTimelineObservationService(
      {
        activityPeakMetric: {
          findMany: jest.fn(async () =>
            [200, 400, 800].map((distance) => ({
              activityId: 42,
              sport: SportType.CYCLING,
              type: 'pace',
              scaleType: 'DISTANCE',
              scaleValue: distance,
              value: 20,
              activity: {
                sportType: SportType.CYCLING,
                startTime: start,
              },
            })),
          ),
        },
        activityLthrObservation: { findMany: jest.fn(async () => []) },
        activitySource: { findMany: jest.fn(async () => []) },
        activity: { findMany: jest.fn(async () => []) },
      } as never,
      { listVersions: jest.fn(async () => []) } as never,
    );
    const prepared = await observations.prepare('user-1', [42]);
    request.activityEstimates = await observations.calculate({
      userId: 'user-1',
      effectiveAt: end,
      eligibleActivityIds: [42],
      profile: {},
      prepared,
    });
    expect(request.activityEstimates).toEqual([]);
    request.automaticMetricTypes = [UserFitnessMetricType.CS];
    expect((await service.resolve(request)).metrics.CS).toMatchObject({
      value: 5,
      source: 'AUTO',
    });

    // Defense-in-depth: resolver still rejects an out-of-range CS estimate even if passed directly.
    request.activityEstimates = [
      {
        metric: 'CS',
        sport: SportType.CYCLING,
        value: 20,
        value2: 0,
        effectiveAt: end,
        sourceActivityIds: [42],
        evidenceFingerprint: 'impossible-speed',
      },
    ];
    expect((await service.resolve(request)).metrics.CS).toMatchObject({
      value: 5,
      source: 'AUTO',
    });
  });

  it('does not feed this activity HEAVY-derived VO2 estimate into its next replay', async () => {
    const { service, request } = fixture();
    request.projector.applyExternal({
      metric: 'VO2_MAX',
      sport: 'UNKNOWN',
      value: 43,
      value2: null,
      effectiveAt: start,
      origin: 'AUTO',
      evidenceFingerprint: 'prior-vo2',
    });
    const estimate: FitnessTimelineObservation = {
      metric: 'VO2_MAX',
      sport: 'UNKNOWN',
      value: 50,
      value2: null,
      effectiveAt: end,
      sourceActivityIds: [42],
      evidenceFingerprint: 'previous-heavy',
    };
    request.activityEstimates.push(estimate);
    request.automaticMetricTypes.push(UserFitnessMetricType.VO2_MAX);
    const first = await service.resolve(request);
    estimate.value = 55;
    estimate.evidenceFingerprint = 'recalculated-heavy';
    const second = await service.resolve(request);
    expect(first.metrics.VO2_MAX).toMatchObject({ value: 43, source: 'AUTO' });
    expect(second.metrics.VO2_MAX).toEqual(first.metrics.VO2_MAX);
    expect(second.calculationFingerprint).toBe(first.calculationFingerprint);
  });

  it('preserves a user-supplied threshold instead of replacing it with an estimate', async () => {
    const { service, request } = fixture();
    request.projector = new FitnessTimelineProjector([
      {
        metric: 'FTP',
        sport: 'RUN',
        value: 280,
        value2: null,
        effectiveAt: start,
        origin: 'MANUAL',
        evidenceFingerprint: 'explicit-ftp',
      },
    ]);
    const resolved = await service.resolve(request);
    expect(resolved.metrics.FTP).toMatchObject({
      value: 280,
      source: 'MANUAL',
    });
  });

  it('preserves the effective threshold when automatic adoption is disabled', async () => {
    const { service, request } = fixture();
    request.automaticMetricTypes = [];
    expect((await service.resolve(request)).metrics.FTP).toMatchObject({
      value: 40,
      source: 'AUTO',
    });
  });

  it('validates a new FTP against the CP that will actually remain effective', async () => {
    const { service, request } = fixture();
    request.projector.applyExternal({
      metric: 'FTP',
      sport: 'RUN',
      value: 90,
      value2: null,
      effectiveAt: start,
      origin: 'AUTO',
      evidenceFingerprint: 'preserved-ftp',
    });
    request.projector.applyExternal({
      metric: 'CP',
      sport: 'RUN',
      value: 100,
      value2: null,
      effectiveAt: start,
      origin: 'AUTO',
      evidenceFingerprint: 'preserved-cp',
    });
    request.activityEstimates.push({
      metric: 'CP',
      sport: 'RUN',
      value: 315,
      value2: null,
      effectiveAt: end,
      sourceActivityIds: [42],
      evidenceFingerprint: 'current-cp',
    });
    const resolved = await service.resolve(request);
    expect(resolved.metrics.CP).toMatchObject({ value: 100, source: 'AUTO' });
    expect(resolved.metrics.FTP).toMatchObject({ value: 90, source: 'AUTO' });
  });

  it('can initialize a missing threshold from this activity even without automatic adoption', async () => {
    const { service, request } = fixture();
    request.projector = new FitnessTimelineProjector();
    request.automaticMetricTypes = [];
    expect((await service.resolve(request)).metrics.FTP).toMatchObject({
      value: 300,
      source: 'ACTIVITY_BOOTSTRAP',
    });
  });

  it.each(['other-activity', 'future', 'other-sport', 'invalid-value'])(
    'rejects a local estimate with %s evidence',
    async (reason) => {
      const { service, request } = fixture();
      const estimate = request.activityEstimates[0];
      if (reason === 'other-activity') estimate.sourceActivityIds = [43];
      if (reason === 'future')
        estimate.effectiveAt = new Date('2026-01-03T11:00:00Z');
      if (reason === 'other-sport') estimate.sport = 'CYCLING';
      if (reason === 'invalid-value') estimate.value = Number.NaN;
      expect((await service.resolve(request)).metrics.FTP).toMatchObject({
        value: 40,
        source: 'AUTO',
      });
    },
  );

  it('uses the current higher maximum heart rate without lowering an existing observation', async () => {
    const { service, request } = fixture();
    request.projector = new FitnessTimelineProjector([
      {
        metric: 'MAX_HR',
        sport: 'UNKNOWN',
        value: 150,
        value2: null,
        effectiveAt: start,
        origin: 'AUTO',
        evidenceFingerprint: 'old-hr',
      },
    ]);
    request.activityEstimates = [
      {
        metric: 'MAX_HR',
        sport: 'UNKNOWN',
        value: 185,
        value2: null,
        effectiveAt: end,
        sourceActivityIds: [42],
        evidenceFingerprint: 'current-hr',
      },
    ];
    request.automaticMetricTypes = [UserFitnessMetricType.MAX_HR];
    expect((await service.resolve(request)).metrics.MAX_HR).toMatchObject({
      value: 185,
      source: 'ACTIVITY_BOOTSTRAP',
    });
    request.activityEstimates[0].value = 140;
    expect((await service.resolve(request)).metrics.MAX_HR).toMatchObject({
      value: 150,
      source: 'AUTO',
    });
  });
});
