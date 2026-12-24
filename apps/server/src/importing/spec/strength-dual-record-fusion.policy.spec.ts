import { describe, expect, it } from '@jest/globals';
import {
  buildStrengthFusionPairKey,
  evaluateStrengthDualRecordMatch,
  isGymAppProvider,
  isPhysiologySideEligible,
  isPhysiologySourceKind,
  isStrengthDetailSideEligible,
  isStrengthFamilyActivity,
  resolveStrengthFusionInterval,
  selectUniqueStrengthDualRecordMatch,
  STRENGTH_DUAL_RECORD_FUSION_POLICY,
} from '../strength-dual-record-fusion.policy';

describe('strength-dual-record-fusion.policy', () => {
  it('generates deterministic sha256 pairKey normalized by trimming', () => {
    const a = buildStrengthFusionPairKey('garmin:u1:100', 'hevy:u1:w1');
    const b = buildStrengthFusionPairKey(' garmin:u1:100 ', ' hevy:u1:w1 ');
    const c = buildStrengthFusionPairKey('garmin:u1:101', 'hevy:u1:w1');
    expect(a).toHaveLength(64);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it('classifies strength family activities and rejects endurance sports', () => {
    expect(isStrengthFamilyActivity({ sportType: 'STRENGTH' })).toBe(true);
    expect(
      isStrengthFamilyActivity({
        sportType: 'UNKNOWN',
        sportDefinitionCode: 'STRENGTH_TRAINING',
      }),
    ).toBe(true);
    expect(
      isStrengthFamilyActivity({
        sportType: 'UNKNOWN',
        sportDefinitionCode: 'FUNCTIONAL_STRENGTH',
      }),
    ).toBe(true);
    expect(
      isStrengthFamilyActivity({
        sportType: 'UNKNOWN',
        sportDefinitionCode: 'HIIT',
      }),
    ).toBe(true);
    expect(
      isStrengthFamilyActivity({
        sportType: 'RUN',
        sportDefinitionCode: 'ROAD_RUNNING',
      }),
    ).toBe(false);
    expect(
      isStrengthFamilyActivity({
        sportType: 'CYCLING',
        sportDefinitionCode: 'ROAD_CYCLING',
      }),
    ).toBe(false);
    expect(
      isStrengthFamilyActivity({
        sportType: 'SWIM',
        sportDefinitionCode: 'POOL_SWIMMING',
      }),
    ).toBe(false);
  });

  it('distinguishes physiology watch sources and gym app providers', () => {
    expect(isPhysiologySourceKind('GARMIN')).toBe(true);
    expect(isPhysiologySourceKind('GARMIN_PERSONAL_API')).toBe(true);
    expect(isPhysiologySourceKind('APPLE_HEALTH')).toBe(true);
    expect(isPhysiologySourceKind('FILE')).toBe(true);
    expect(isPhysiologySourceKind('HEVY')).toBe(false);

    expect(isGymAppProvider('hevy', 'HEVY')).toBe(true);
    expect(isGymAppProvider('lyfta', 'LYFTA')).toBe(true);
    expect(isGymAppProvider('liftosaur', null)).toBe(true);
    expect(isGymAppProvider('wger', null)).toBe(true);
    expect(isGymAppProvider('garmin', 'GARMIN')).toBe(false);
  });

  it('enforces strict complementary side eligibility gates', () => {
    const validWatch = {
      state: 1,
      mergedIntoActivityId: null,
      sportType: 'STRENGTH',
      sportDefinitionCode: 'STRENGTH_TRAINING',
      avgHeartRate: 128,
      maxHeartRate: 162,
      hasHrStream: true,
      hasActivePhysiologySource: true,
      hasActiveGymAppSource: false,
      hasActiveFusion: false,
      hasNonFitStrengthSets: false,
    };
    expect(isPhysiologySideEligible(validWatch)).toBe(true);
    expect(
      isPhysiologySideEligible({ ...validWatch, hasNonFitStrengthSets: true }),
    ).toBe(false);
    expect(
      isPhysiologySideEligible({ ...validWatch, hasActiveFusion: true }),
    ).toBe(false);
    expect(
      isPhysiologySideEligible({
        ...validWatch,
        avgHeartRate: null,
        maxHeartRate: null,
        hasHrStream: false,
      }),
    ).toBe(false);

    const validGym = {
      state: 1,
      mergedIntoActivityId: null,
      sportType: 'STRENGTH',
      sportDefinitionCode: 'STRENGTH_TRAINING',
      avgHeartRate: null,
      hasHrStream: false,
      hasActiveGymAppSource: true,
      hasActivePhysiologySource: false,
      hasActiveFusion: false,
      strengthExerciseCount: 4,
    };
    expect(isStrengthDetailSideEligible(validGym)).toBe(true);
    expect(
      isStrengthDetailSideEligible({ ...validGym, avgHeartRate: 120 }),
    ).toBe(false);
    expect(
      isStrengthDetailSideEligible({ ...validGym, hasHrStream: true }),
    ).toBe(false);
    expect(
      isStrengthDetailSideEligible({ ...validGym, strengthExerciseCount: 0 }),
    ).toBe(false);
  });

  it('scores realistic gym dual-record overlap (watch started 5m early, stopped 5m late)', () => {
    // Watch: 10:00 -> 11:00 (60 min)
    // Hevy:  10:05 -> 10:55 (50 min)
    // overlap = 50m, minDur = 50m (minCoverage = 1.0), union = 60m (IoU = 5/6 = 0.8333)
    // startDiff = 300s -> startProximity = 1 - 300/1200 = 0.75
    // score = 0.45 * (5/6) + 0.35 * 1.0 + 0.20 * 0.75 = 0.375 + 0.35 + 0.15 = 0.875
    const match = evaluateStrengthDualRecordMatch({
      physiology: {
        startTime: '2026-12-20T10:00:00.000Z',
        endTime: '2026-12-20T11:00:00.000Z',
      },
      strength: {
        startTime: '2026-12-20T10:05:00.000Z',
        endTime: '2026-12-20T10:55:00.000Z',
      },
    });
    expect(match).not.toBeNull();
    expect(match?.score).toBeCloseTo(0.875, 5);
    expect(match?.evidence.startDiffSeconds).toBe(300);
    expect(match?.evidence.minCoverage).toBe(1);
    expect(match?.evidence.iou).toBeCloseTo(0.8333, 4);
    expect(match?.evidence.matcherVersion).toBe(
      STRENGTH_DUAL_RECORD_FUSION_POLICY.matcherVersion,
    );
  });

  it('rejects pairs violating duration, start diff, minCoverage, IoU, or score thresholds', () => {
    // Duration < 180s
    expect(
      resolveStrengthFusionInterval({
        startTime: '2026-12-20T10:00:00.000Z',
        elapsedTime: 120,
      }),
    ).toBeNull();

    // |startDiff| > 20 min (25 min)
    expect(
      evaluateStrengthDualRecordMatch({
        physiology: {
          startTime: '2026-12-20T10:00:00.000Z',
          endTime: '2026-12-20T11:30:00.000Z',
        },
        strength: {
          startTime: '2026-12-20T10:25:00.000Z',
          endTime: '2026-12-20T11:25:00.000Z',
        },
      }),
    ).toBeNull();

    // Low IoU (< 0.50) even when minCoverage is 1.0
    expect(
      evaluateStrengthDualRecordMatch({
        physiology: {
          startTime: '2026-12-20T10:00:00.000Z',
          endTime: '2026-12-20T12:00:00.000Z',
        },
        strength: {
          startTime: '2026-12-20T10:15:00.000Z',
          endTime: '2026-12-20T10:50:00.000Z',
        },
      }),
    ).toBeNull();

    // Low minCoverage (< 0.65)
    expect(
      evaluateStrengthDualRecordMatch({
        physiology: {
          startTime: '2026-12-20T10:00:00.000Z',
          endTime: '2026-12-20T10:30:00.000Z',
        },
        strength: {
          startTime: '2026-12-20T10:18:00.000Z',
          endTime: '2026-12-20T10:48:00.000Z',
        },
      }),
    ).toBeNull();

    // Passes minCoverage >= 0.65 & IoU >= 0.50 & startDiff <= 1200s,
    // but composite score < 0.72:
    // Watch: 10:00 -> 10:40 (40m), Hevy: 10:14 -> 10:54 (40m)
    // overlap = 26m, minDur = 40m -> minCoverage = 0.65, union = 54m -> IoU = 0.481 (fails IoU)
    // Watch: 10:00 -> 11:00 (60m), Hevy: 10:19 -> 11:19 (60m)
    // overlap = 41m, minCoverage = 41/60 = 0.6833, union = 79m -> IoU = 41/79 = 0.5190
    // startProximity = 1 - 1140/1200 = 0.05
    // score = 0.45*0.5190 + 0.35*0.6833 + 0.20*0.05 = 0.2335 + 0.2392 + 0.01 = 0.4827 < 0.72
    expect(
      evaluateStrengthDualRecordMatch({
        physiology: {
          startTime: '2026-12-20T10:00:00.000Z',
          endTime: '2026-12-20T11:00:00.000Z',
        },
        strength: {
          startTime: '2026-12-20T10:19:00.000Z',
          endTime: '2026-12-20T11:19:00.000Z',
        },
      }),
    ).toBeNull();
  });

  it('rejects ambiguous runner-up ties when margin < 0.10 and accepts clear winners', () => {
    const ambiguous = selectUniqueStrengthDualRecordMatch([
      { id: 'watch-1', score: 0.84 },
      { id: 'watch-2', score: 0.79 },
    ]);
    expect(ambiguous.ambiguous).toBe(true);
    expect(ambiguous.best).toBeNull();
    expect(ambiguous.margin).toBeCloseTo(0.05, 5);

    const clear = selectUniqueStrengthDualRecordMatch([
      { id: 'watch-1', score: 0.91 },
      { id: 'watch-2', score: 0.76 },
    ]);
    expect(clear.ambiguous).toBe(false);
    expect(clear.best?.id).toBe('watch-1');
    expect(clear.margin).toBeCloseTo(0.15, 5);
  });
});
