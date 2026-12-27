import { describe, expect, it } from '@jest/globals';
import {
  evaluateCrossSourceActivityMatch,
  evaluateTruncatedGpsPrefixActivityMatch,
  getImportSourceKindPriority,
  normalizeHealthKitWorkoutExternalId,
  rankUniqueCrossSourceMatch,
  type GpsTrackPoint,
} from '../cross-source-activity-match.policy';

function buildSyntheticStraightTrack(args: {
  startTimeMs: number;
  durationSeconds: number;
  distanceMeters: number;
  bearingRad?: number;
  latJitterMeters?: number;
  baseLat?: number;
  baseLng?: number;
  stepSeconds?: number;
}): GpsTrackPoint[] {
  const baseLat = args.baseLat ?? 40.0;
  const baseLng = args.baseLng ?? -105.0;
  const bearing = args.bearingRad ?? 0;
  const stepSeconds = args.stepSeconds ?? 2;
  const metersPerDegLat = 111_320;
  const metersPerDegLng = 111_320 * Math.cos((baseLat * Math.PI) / 180);
  const points: GpsTrackPoint[] = [];

  for (let sec = 0; sec <= args.durationSeconds; sec += stepSeconds) {
    const progress = args.durationSeconds > 0 ? sec / args.durationSeconds : 0;
    const travelMeters = progress * args.distanceMeters;
    const jitter =
      args.latJitterMeters != null
        ? Math.sin(sec * 0.3) * args.latJitterMeters
        : 0;
    const northMeters = travelMeters * Math.cos(bearing) + jitter;
    const eastMeters = travelMeters * Math.sin(bearing);
    points.push({
      lat: baseLat + northMeters / metersPerDegLat,
      lng: baseLng + eastMeters / metersPerDegLng,
      timestampMs: args.startTimeMs + sec * 1000,
    });
  }
  return points;
}

function buildSyntheticLoopTrack(args: {
  startTimeMs: number;
  durationSeconds: number;
  radiusMeters: number;
  clockwise: boolean;
  baseLat?: number;
  baseLng?: number;
  stepSeconds?: number;
}): GpsTrackPoint[] {
  const baseLat = args.baseLat ?? 40.0;
  const baseLng = args.baseLng ?? -105.0;
  const stepSeconds = args.stepSeconds ?? 2;
  const metersPerDegLat = 111_320;
  const metersPerDegLng = 111_320 * Math.cos((baseLat * Math.PI) / 180);
  const points: GpsTrackPoint[] = [];
  const lapPeriodSeconds = 200;

  for (let sec = 0; sec <= args.durationSeconds; sec += stepSeconds) {
    const angle =
      (sec / lapPeriodSeconds) * 2 * Math.PI * (args.clockwise ? 1 : -1);
    // Start at the exact same point (angle=0 => east=0, north=0).
    const northMeters = args.radiusMeters * (1 - Math.cos(angle));
    const eastMeters = args.radiusMeters * Math.sin(angle);
    points.push({
      lat: baseLat + northMeters / metersPerDegLat,
      lng: baseLng + eastMeters / metersPerDegLng,
      timestampMs: args.startTimeMs + sec * 1000,
    });
  }
  return points;
}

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
      normalizeHealthKitWorkoutExternalId(
        '550E8400-E29B-41D4-A716-446655440000',
      ),
    ).toBe('hk:550e8400-e29b-41d4-a716-446655440000');
    expect(
      normalizeHealthKitWorkoutExternalId(
        'HK:550E8400-E29B-41D4-A716-446655440000',
      ),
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

  describe('truncated GPS prefix overlap rule', () => {
    const baseStartMs = Date.parse('2026-08-05T10:00:00.000Z');

    function buildPairedPrefixTracks() {
      // Simulate a 599s / 684m full recording and a 388s / 607m truncated recording
      // that started 5s earlier on the same path, including cold-start (0, 0) noise.
      const fullTrack: GpsTrackPoint[] = [];
      const metersPerDegLat = 111_320;
      const baseLat = 40.0;
      const baseLng = -105.0;
      const fullStartMs = baseStartMs + 5_000;
      for (let sec = 0; sec <= 599; sec += 2) {
        // 607m covered in first 388s, slower cooldown 77m over remaining 211s.
        const travelMeters =
          sec <= 388
            ? (sec / 388) * 607
            : 607 + ((sec - 388) / (599 - 388)) * 77;
        fullTrack.push({
          lat: baseLat + travelMeters / metersPerDegLat,
          lng: baseLng,
          timestampMs: fullStartMs + sec * 1000,
        });
      }

      const shortTrack: GpsTrackPoint[] = [
        { lat: 0, lng: 0, timestampMs: baseStartMs },
        { lat: Number.NaN, lng: baseLng, timestampMs: baseStartMs + 1000 },
      ];
      for (let sec = 0; sec <= 388; sec += 2) {
        const travelMeters = (sec / 388) * 607;
        const jitterMeters = Math.sin(sec * 0.25) * 6;
        shortTrack.push({
          lat: baseLat + (travelMeters + jitterMeters) / metersPerDegLat,
          lng: baseLng + 4 / (111_320 * Math.cos((baseLat * Math.PI) / 180)),
          timestampMs: baseStartMs + sec * 1000,
        });
      }
      return { shortTrack, fullTrack };
    }

    it('matches truncated sub-activity symmetrically in both directions while keeping regular gate unchanged', () => {
      const { shortTrack, fullTrack } = buildPairedPrefixTracks();

      // Regular policy still strictly rejects the 211s duration gap.
      expect(
        evaluateCrossSourceActivityMatch({
          startDiffSeconds: 5,
          leftElapsedTime: 388,
          rightElapsedTime: 599,
          leftDistance: 607,
          rightDistance: 684,
        }),
      ).toBeNull();

      const shortFirst = evaluateTruncatedGpsPrefixActivityMatch({
        startDiffSeconds: 5,
        leftElapsedTime: 599,
        rightElapsedTime: 388,
        leftDistance: 684,
        rightDistance: 607,
        leftStartLat: fullTrack[0]!.lat,
        leftStartLng: fullTrack[0]!.lng,
        rightStartLat: shortTrack[2]!.lat,
        rightStartLng: shortTrack[2]!.lng,
        leftTrack: fullTrack,
        rightTrack: shortTrack,
      });

      const longFirst = evaluateTruncatedGpsPrefixActivityMatch({
        startDiffSeconds: 5,
        leftElapsedTime: 388,
        rightElapsedTime: 599,
        leftDistance: 607,
        rightDistance: 684,
        leftStartLat: shortTrack[2]!.lat,
        leftStartLng: shortTrack[2]!.lng,
        rightStartLat: fullTrack[0]!.lat,
        rightStartLng: fullTrack[0]!.lng,
        leftTrack: shortTrack,
        rightTrack: fullTrack,
      });

      expect(shortFirst).not.toBeNull();
      expect(longFirst).not.toBeNull();
      expect(shortFirst?.confidence).toBe(longFirst?.confidence);
      expect(shortFirst?.evidence.matchRule).toBe(
        'truncated_gps_prefix_overlap',
      );
      expect(longFirst?.evidence.matchRule).toBe(
        'truncated_gps_prefix_overlap',
      );
      expect(shortFirst?.evidence.gpsPrefixOverlap).toMatchObject({
        shorterSide: 'right',
        shorterElapsedSeconds: 388,
        longerElapsedSeconds: 599,
        alignmentMode: 'timestamp_window',
      });
      expect(longFirst?.evidence.gpsPrefixOverlap).toMatchObject({
        shorterSide: 'left',
        shorterElapsedSeconds: 388,
        longerElapsedSeconds: 599,
        overlapRatio: shortFirst?.evidence.gpsPrefixOverlap?.overlapRatio,
        medianDistanceMeters:
          shortFirst?.evidence.gpsPrefixOverlap?.medianDistanceMeters,
        p90DistanceMeters:
          shortFirst?.evidence.gpsPrefixOverlap?.p90DistanceMeters,
      });
      expect(
        shortFirst!.evidence.gpsPrefixOverlap!.overlapRatio,
      ).toBeGreaterThanOrEqual(0.95);
      expect(
        shortFirst!.evidence.gpsPrefixOverlap!.medianDistanceMeters,
      ).toBeLessThan(15);
    });

    it('rejects adjacent short runs whose start times differ by more than 10s', () => {
      const { shortTrack, fullTrack } = buildPairedPrefixTracks();
      expect(
        evaluateTruncatedGpsPrefixActivityMatch({
          startDiffSeconds: 15,
          leftElapsedTime: 388,
          rightElapsedTime: 599,
          leftDistance: 607,
          rightDistance: 684,
          leftTrack: shortTrack,
          rightTrack: fullTrack,
        }),
      ).toBeNull();
    });

    it('rejects same-start runs that diverge onto different routes', () => {
      const northTrack = buildSyntheticStraightTrack({
        startTimeMs: baseStartMs,
        durationSeconds: 360,
        distanceMeters: 600,
        bearingRad: 0,
      });
      const eastTrack = buildSyntheticStraightTrack({
        startTimeMs: baseStartMs + 3_000,
        durationSeconds: 600,
        distanceMeters: 1000,
        bearingRad: Math.PI / 2,
      });
      expect(
        evaluateTruncatedGpsPrefixActivityMatch({
          startDiffSeconds: 3,
          leftElapsedTime: 360,
          rightElapsedTime: 600,
          leftDistance: 600,
          rightDistance: 1000,
          leftTrack: northTrack,
          rightTrack: eastTrack,
        }),
      ).toBeNull();
    });

    it('rejects same-start loop runs going in opposite directions', () => {
      const clockwise = buildSyntheticLoopTrack({
        startTimeMs: baseStartMs,
        durationSeconds: 300,
        radiusMeters: 90,
        clockwise: true,
      });
      const counterClockwise = buildSyntheticLoopTrack({
        startTimeMs: baseStartMs + 2_000,
        durationSeconds: 500,
        radiusMeters: 90,
        clockwise: false,
      });
      expect(
        evaluateTruncatedGpsPrefixActivityMatch({
          startDiffSeconds: 2,
          leftElapsedTime: 300,
          rightElapsedTime: 500,
          leftDistance: 850,
          rightDistance: 1400,
          leftTrack: clockwise,
          rightTrack: counterClockwise,
        }),
      ).toBeNull();
    });

    it('rejects stationary GPS drift with low spatial displacement', () => {
      const buildDriftTrack = (durationSeconds: number, offsetMs: number) => {
        const points: GpsTrackPoint[] = [];
        for (let sec = 0; sec <= durationSeconds; sec += 2) {
          // Oscillates within ~10m around a fixed location.
          points.push({
            lat: 40.0 + (Math.sin(sec) * 8) / 111_320,
            lng: -105.0 + (Math.cos(sec) * 8) / 85_000,
            timestampMs: baseStartMs + offsetMs + sec * 1000,
          });
        }
        return points;
      };
      expect(
        evaluateTruncatedGpsPrefixActivityMatch({
          startDiffSeconds: 2,
          leftElapsedTime: 300,
          rightElapsedTime: 500,
          leftDistance: 250,
          rightDistance: 400,
          leftTrack: buildDriftTrack(300, 0),
          rightTrack: buildDriftTrack(500, 2_000),
        }),
      ).toBeNull();
    });

    it('rejects indoor/GPS-less tracks and overly short (<60s) fragments', () => {
      const { shortTrack, fullTrack } = buildPairedPrefixTracks();
      expect(
        evaluateTruncatedGpsPrefixActivityMatch({
          startDiffSeconds: 2,
          leftElapsedTime: 388,
          rightElapsedTime: 599,
          leftDistance: 607,
          rightDistance: 684,
          leftTrack: [],
          rightTrack: fullTrack,
        }),
      ).toBeNull();

      expect(
        evaluateTruncatedGpsPrefixActivityMatch({
          startDiffSeconds: 2,
          leftElapsedTime: 45,
          rightElapsedTime: 599,
          leftDistance: 120,
          rightDistance: 684,
          leftTrack: shortTrack.slice(0, 25),
          rightTrack: fullTrack,
        }),
      ).toBeNull();
    });

    it('matches GARMIN vs INTERVALS_ICU with 0s start diff, exact 4475.4m distance, and 245s auto-pause timer divergence (I-08-B #2)', () => {
      // Cross-field match: one source stored moving/timer time (1555s) in elapsedTime
      // while the other stored wall-clock elapsedTime (1800s) and timerTime (1555s).
      const crossField = evaluateCrossSourceActivityMatch({
        startDiffSeconds: 0,
        leftElapsedTime: 1800,
        leftTimerTime: 1555,
        rightElapsedTime: 1555,
        rightTimerTime: 1555,
        leftDistance: 4475.4,
        rightDistance: 4475.4,
        endpointsNear: true,
      });
      expect(crossField).not.toBeNull();
      expect(crossField!.confidence).toBeGreaterThanOrEqual(0.8);

      // Bounded auto-pause match: both sources only agree on start/end GPS and
      // exact 4475.4m distance while elapsed durations differ by 245s (<25%).
      const autoPause = evaluateCrossSourceActivityMatch({
        startDiffSeconds: 0,
        leftElapsedTime: 1800,
        rightElapsedTime: 1555,
        leftDistance: 4475.4,
        rightDistance: 4475.4,
        endpointsNear: true,
      });
      expect(autoPause).not.toBeNull();
      expect(autoPause!.confidence).toBeGreaterThanOrEqual(0.8);

      // Safety: never merges distinct warmup + main sessions with different
      // distances or without matching start+end GPS coordinates.
      expect(
        evaluateCrossSourceActivityMatch({
          startDiffSeconds: 0,
          leftElapsedTime: 600,
          rightElapsedTime: 2400,
          leftDistance: 1500,
          rightDistance: 8000,
          endpointsNear: false,
        }),
      ).toBeNull();
      expect(
        evaluateCrossSourceActivityMatch({
          startDiffSeconds: 0,
          leftElapsedTime: 1800,
          rightElapsedTime: 1555,
          leftDistance: 4475.4,
          rightDistance: 4475.4,
          endpointsNear: false,
        }),
      ).toBeNull();
    });

    it('matches FILE/upload 370s/607m vs GARMIN 599s/684m even when phone GPS lock is delayed by >10s cold-start (I-08-B #3)', () => {
      const metersPerDegLat = 111_320;
      const baseLat = 40.0;
      const baseLng = -105.0;
      const garminStartMs = baseStartMs + 5_000;
      const garminTrack: GpsTrackPoint[] = [];
      for (let sec = 0; sec <= 599; sec += 2) {
        const travelMeters =
          sec <= 370
            ? (sec / 370) * 607
            : 607 + ((sec - 370) / (599 - 370)) * 77;
        garminTrack.push({
          lat: baseLat + travelMeters / metersPerDegLat,
          lng: baseLng,
          timestampMs: garminStartMs + sec * 1000,
        });
      }
      // Phone recording starts 5s earlier, has 70s of (0,0) GPS cold-start
      // (first valid GPS fix is ~115m along the path, >100m from garminTrack[0]).
      const phoneTrack: GpsTrackPoint[] = [
        { lat: 0, lng: 0, timestampMs: baseStartMs },
      ];
      for (let sec = 70; sec <= 370; sec += 2) {
        const travelMeters = (sec / 370) * 607;
        phoneTrack.push({
          lat: baseLat + (travelMeters + 4) / metersPerDegLat,
          lng: baseLng,
          timestampMs: baseStartMs + sec * 1000,
        });
      }

      const matched = evaluateTruncatedGpsPrefixActivityMatch({
        startDiffSeconds: 5,
        leftElapsedTime: 370,
        rightElapsedTime: 599,
        leftDistance: 607,
        rightDistance: 684,
        leftTrack: phoneTrack,
        rightTrack: garminTrack,
      });
      expect(matched).not.toBeNull();
      expect(matched?.evidence.matchRule).toBe('truncated_gps_prefix_overlap');
      expect(
        matched!.evidence.gpsPrefixOverlap!.startPointDistanceMeters,
      ).toBeLessThan(20);
    });
  });
});
