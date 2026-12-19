import { describe, expect, it } from '@jest/globals';
import {
  evaluateCrossSourceActivityMatch,
  getImportSourceKindPriority,
  normalizeHealthKitWorkoutExternalId,
  rankUniqueCrossSourceMatch,
} from '../cross-source-activity-match.policy';

describe('cross-source activity match policy', () => {
  it('scores the same quantitative evidence for every caller', () => {
    expect(
      evaluateCrossSourceActivityMatch({
        startDiffSeconds: 2,
        leftElapsedTime: 3600,
        rightElapsedTime: 3595,
        leftDistance: 10_000,
        rightDistance: 10_020,
      }),
    ).toMatchObject({
      confidence: 0.95,
      evidence: {
        matcherVersion: 'cross-source-v2',
        startDiffSeconds: 2,
        score: 95,
      },
    });
  });

  it('does not match from start time without independent evidence', () => {
    expect(
      evaluateCrossSourceActivityMatch({ startDiffSeconds: 0 }),
    ).toBeNull();
  });

  it('rejects a candidate when any supplied quantitative field is incompatible', () => {
    expect(
      evaluateCrossSourceActivityMatch({
        startDiffSeconds: 0,
        leftElapsedTime: 1800,
        rightElapsedTime: 3600,
        leftDistance: 10_000,
        rightDistance: 10_000,
      }),
    ).toBeNull();
  });

  it('matches a dual-device run in the 3%-5% distance transition band when within 150m', () => {
    expect(
      evaluateCrossSourceActivityMatch({
        startDiffSeconds: 7,
        leftElapsedTime: 1510,
        rightElapsedTime: 1502,
        leftDistance: 2607.0,
        rightDistance: 2485.1,
        subSportMatches: true,
        endpointsNear: false,
      }),
    ).toMatchObject({
      confidence: 0.8,
      evidence: {
        matcherVersion: 'cross-source-v2',
        startDiffSeconds: 7,
        score: 80,
      },
    });
  });

  it('ranks closer distance (<=3%) strictly above the 3%-5% transition band', () => {
    const closer = evaluateCrossSourceActivityMatch({
      startDiffSeconds: 7,
      leftElapsedTime: 1510,
      rightElapsedTime: 1502,
      leftDistance: 2545,
      rightDistance: 2485,
      subSportMatches: true,
    });
    const transition = evaluateCrossSourceActivityMatch({
      startDiffSeconds: 7,
      leftElapsedTime: 1510,
      rightElapsedTime: 1502,
      leftDistance: 2607,
      rightDistance: 2485.1,
      subSportMatches: true,
    });

    expect(closer?.evidence.score).toBe(85);
    expect(transition?.evidence.score).toBe(80);
    expect(
      rankUniqueCrossSourceMatch([
        { id: 'transition', confidence: transition!.confidence },
        { id: 'closer', confidence: closer!.confidence },
      ]),
    ).toMatchObject({
      best: { id: 'closer' },
      ambiguous: false,
    });
  });

  it('rejects candidates when distance ratio exceeds 5% even if within 150m', () => {
    expect(
      evaluateCrossSourceActivityMatch({
        startDiffSeconds: 7,
        leftElapsedTime: 1510,
        rightElapsedTime: 1502,
        leftDistance: 2630,
        rightDistance: 2485,
        subSportMatches: true,
        endpointsNear: false,
      }),
    ).toBeNull();
  });

  it('rejects candidates when distance diff exceeds 150m even if ratio is 3%-5%', () => {
    expect(
      evaluateCrossSourceActivityMatch({
        startDiffSeconds: 7,
        leftElapsedTime: 1510,
        rightElapsedTime: 1502,
        leftDistance: 3980,
        rightDistance: 3800,
        subSportMatches: true,
        endpointsNear: false,
      }),
    ).toBeNull();
  });

  it('rejects transition-band distance matches when duration, start time, or sub-sport diverges', () => {
    expect(
      evaluateCrossSourceActivityMatch({
        startDiffSeconds: 7,
        leftElapsedTime: 1535,
        rightElapsedTime: 1502,
        leftDistance: 2607.0,
        rightDistance: 2485.1,
        subSportMatches: true,
      }),
    ).toBeNull();

    expect(
      evaluateCrossSourceActivityMatch({
        startDiffSeconds: 45,
        leftElapsedTime: 1510,
        rightElapsedTime: 1502,
        leftDistance: 2607.0,
        rightDistance: 2485.1,
        subSportMatches: true,
      }),
    ).toBeNull();

    expect(
      evaluateCrossSourceActivityMatch({
        startDiffSeconds: 7,
        leftElapsedTime: 1510,
        rightElapsedTime: 1502,
        leftDistance: 2607.0,
        rightDistance: 2485.1,
        subSportMatches: false,
        endpointsNear: false,
      }),
    ).toBeNull();
  });

  it('marks candidates inside the confidence margin as ambiguous', () => {
    expect(
      rankUniqueCrossSourceMatch([
        { id: 1, confidence: 0.9 },
        { id: 2, confidence: 0.87 },
      ]),
    ).toMatchObject({
      best: { id: 1 },
      runnerUp: { id: 2 },
      confidenceMargin: expect.closeTo(0.03),
      ambiguous: true,
    });
  });

  it('normalizes HealthKit workout UUID keys and ranks hardware/direct sources above APPLE_HEALTH', () => {
    expect(
      normalizeHealthKitWorkoutExternalId('550E8400-E29B-41D4-A716-446655440000'),
    ).toBe('hk:550e8400-e29b-41d4-a716-446655440000');
    expect(
      normalizeHealthKitWorkoutExternalId('HK:550E8400-E29B-41D4-A716-446655440000'),
    ).toBe('hk:550e8400-e29b-41d4-a716-446655440000');
    expect(normalizeHealthKitWorkoutExternalId('  ')).toBeNull();

    const ahPriority = getImportSourceKindPriority('APPLE_HEALTH');
    expect(ahPriority).not.toBeNull();
    for (const higher of [
      'GARMIN',
      'GARMIN_PERSONAL_API',
      'COROS',
      'COROS_MCP',
      'WAHOO',
      'FILE',
    ]) {
      expect(getImportSourceKindPriority(higher)!).toBeGreaterThan(ahPriority!);
    }
  });
});
