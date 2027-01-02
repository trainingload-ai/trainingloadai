import { describe, expect, it } from '@jest/globals';
import {
  computeTimeIntervalIoU,
  evaluateCrossSourceActivityMatch,
  evaluateSameSourceDualDeviceMatch,
  evaluateTruncatedGpsPrefixActivityMatch,
  extractDeviceFingerprint,
  getImportSourceKindPriority,
  haversineDistanceMeters,
  normalizeHealthKitWorkoutExternalId,
  rankUniqueCrossSourceMatch,
  SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY,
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
        matcherVersion: 'cross-source-v3',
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
        matcherVersion: 'cross-source-v3',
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

  describe('UT-09: same-source dual-device production regression & 500m GPS cold-start tolerance (I-32B)', () => {
    const METERS_PER_DEG_LAT = 111_320;
    const BASE_LAT = 31.2304;
    const BASE_LNG = 121.4737;
    const offsetLat = (metersNorth: number) =>
      BASE_LAT + metersNorth / METERS_PER_DEG_LAT;

    const amazfitStartMs = Date.parse('2026-12-28T06:43:56.000Z');
    const garminStartMs = Date.parse('2026-12-28T06:43:55.000Z');

    const baseProdDualWatchInput = {
      leftStartMs: amazfitStartMs,
      rightStartMs: garminStartMs,
      leftElapsedTime: 4292,
      rightElapsedTime: 4296,
      leftDistance: 13050.5,
      rightDistance: 13017.6,
      leftStartLat: BASE_LAT,
      leftStartLng: BASE_LNG,
      leftEndLat: BASE_LAT + 0.002,
      leftEndLng: BASE_LNG + 0.002,
      rightStartLat: BASE_LAT + 0.0001,
      rightStartLng: BASE_LNG + 0.0001,
      rightEndLat: BASE_LAT + 0.0021,
      rightEndLng: BASE_LNG + 0.0021,
      leftAvgHeartRate: 140,
      rightAvgHeartRate: 135,
      leftAvgPower: 292.94,
      rightAvgPower: null,
      leftDevice: 'Amazfit Cheetah (Round)',
      rightDevice: 'Garmin Forerunner 55',
    };

    it('matches u_5a453949f600 Strava dual-watch production sample with confidence=1.0 symmetrically', () => {
      expect(
        SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.maxEndpointDistanceMeters,
      ).toBe(300);
      expect(
        SAME_SOURCE_DUAL_DEVICE_MATCH_POLICY.dualDeviceColdStartMaxEndpointDistanceMeters,
      ).toBe(500);

      const forward = evaluateSameSourceDualDeviceMatch(baseProdDualWatchInput);
      expect(forward).not.toBeNull();
      expect(forward?.confidence).toBe(1);
      expect(forward?.evidence).toMatchObject({
        matchRule: 'same_source_dual_device',
        startDiffSeconds: 1,
        leftDevice: 'amazfit cheetah (round)',
        rightDevice: 'garmin forerunner 55',
      });
      expect(forward?.evidence.timeIntervalIoU).toBeGreaterThanOrEqual(0.99);

      const reverse = evaluateSameSourceDualDeviceMatch({
        ...baseProdDualWatchInput,
        leftStartMs: garminStartMs,
        rightStartMs: amazfitStartMs,
        leftElapsedTime: 4296,
        rightElapsedTime: 4292,
        leftDistance: 13017.6,
        rightDistance: 13050.5,
        leftAvgHeartRate: 135,
        rightAvgHeartRate: 140,
        leftAvgPower: null,
        rightAvgPower: 292.94,
        leftDevice: 'Garmin Forerunner 55',
        rightDevice: 'Amazfit Cheetah (Round)',
      });
      expect(reverse).not.toBeNull();
      expect(reverse?.confidence).toBe(1);
      expect(reverse?.evidence.matchRule).toBe('same_source_dual_device');
    });

    it('allows up to 500m start or end GPS cold-start drift only under strict dual-device bounds, and rejects >500m', () => {
      const startDrift450 = offsetLat(450);
      expect(
        haversineDistanceMeters(BASE_LAT, BASE_LNG, startDrift450, BASE_LNG),
      ).toBeGreaterThan(400);
      expect(
        haversineDistanceMeters(BASE_LAT, BASE_LNG, startDrift450, BASE_LNG),
      ).toBeLessThanOrEqual(500);

      const startDriftMatch = evaluateSameSourceDualDeviceMatch({
        ...baseProdDualWatchInput,
        rightStartLat: startDrift450,
        rightStartLng: BASE_LNG,
      });
      expect(startDriftMatch).not.toBeNull();
      expect(startDriftMatch?.confidence).toBe(1);

      const endDrift450 = offsetLat(450) + 0.002;
      const endDriftMatch = evaluateSameSourceDualDeviceMatch({
        ...baseProdDualWatchInput,
        rightEndLat: endDrift450,
        rightEndLng: BASE_LNG + 0.002,
      });
      expect(endDriftMatch).not.toBeNull();
      expect(endDriftMatch?.confidence).toBe(1);

      // >500m start or end drift is still strictly rejected.
      const drift520 = offsetLat(520);
      expect(
        haversineDistanceMeters(BASE_LAT, BASE_LNG, drift520, BASE_LNG),
      ).toBeGreaterThan(500);
      expect(
        evaluateSameSourceDualDeviceMatch({
          ...baseProdDualWatchInput,
          rightStartLat: drift520,
          rightStartLng: BASE_LNG,
        }),
      ).toBeNull();
      expect(
        evaluateSameSourceDualDeviceMatch({
          ...baseProdDualWatchInput,
          rightEndLat: drift520 + 0.002,
          rightEndLng: BASE_LNG + 0.002,
        }),
      ).toBeNull();
    });

    it('keeps strict 300m endpoint cap for same-device, unknown-device, >5s start diff, IoU < 0.97, or distanceRatio > 1%', () => {
      const startDrift350 = offsetLat(350);
      expect(
        haversineDistanceMeters(BASE_LAT, BASE_LNG, startDrift350, BASE_LNG),
      ).toBeGreaterThan(300);
      expect(
        haversineDistanceMeters(BASE_LAT, BASE_LNG, startDrift350, BASE_LNG),
      ).toBeLessThan(400);

      // Same device must NOT get the 500m cold-start relaxation.
      expect(
        evaluateSameSourceDualDeviceMatch({
          ...baseProdDualWatchInput,
          leftDevice: 'Garmin Forerunner 55',
          rightDevice: 'Garmin Forerunner 55',
          rightStartLat: startDrift350,
          rightStartLng: BASE_LNG,
        }),
      ).toBeNull();

      // Unknown device must NOT get the 500m cold-start relaxation.
      expect(
        evaluateSameSourceDualDeviceMatch({
          ...baseProdDualWatchInput,
          rightDevice: null,
          rightStartLat: startDrift350,
          rightStartLng: BASE_LNG,
        }),
      ).toBeNull();

      // Start diff > 5s (6s) keeps 300m cap.
      expect(
        evaluateSameSourceDualDeviceMatch({
          ...baseProdDualWatchInput,
          leftStartMs: garminStartMs + 6_000,
          rightStartLat: startDrift350,
          rightStartLng: BASE_LNG,
        }),
      ).toBeNull();

      // Interval IoU < 0.97 (~0.955) keeps 300m cap.
      expect(
        computeTimeIntervalIoU(amazfitStartMs, 4292, garminStartMs, 4100),
      ).toBeLessThan(0.97);
      expect(
        evaluateSameSourceDualDeviceMatch({
          ...baseProdDualWatchInput,
          rightElapsedTime: 4100,
          rightStartLat: startDrift350,
          rightStartLng: BASE_LNG,
        }),
      ).toBeNull();

      // Distance ratio > 0.01 (~1.53%) keeps 300m cap.
      expect(
        evaluateSameSourceDualDeviceMatch({
          ...baseProdDualWatchInput,
          rightDistance: 12850,
          rightStartLat: startDrift350,
          rightStartLng: BASE_LNG,
        }),
      ).toBeNull();
    });

    it('strictly returns null for back-to-back warmup + main sessions', () => {
      const warmupStart = Date.parse('2026-12-28T06:30:00.000Z');
      const mainStart = warmupStart + 900 * 1000;
      expect(computeTimeIntervalIoU(warmupStart, 900, mainStart, 3600)).toBe(0);
      expect(
        evaluateSameSourceDualDeviceMatch({
          leftStartMs: warmupStart,
          rightStartMs: mainStart,
          leftElapsedTime: 900,
          rightElapsedTime: 3600,
          leftDistance: 2500,
          rightDistance: 10500,
          leftStartLat: BASE_LAT,
          leftStartLng: BASE_LNG,
          rightStartLat: BASE_LAT,
          rightStartLng: BASE_LNG,
          leftDevice: 'Amazfit Cheetah (Round)',
          rightDevice: 'Garmin Forerunner 55',
        }),
      ).toBeNull();
    });
  });

  describe('I-37: cross-source indoor treadmill telemetry calibration & diacritic-insensitive device tokens', () => {
    it('merges calibrated Garmin treadmill vs raw Strava treadmill symmetrically with confidence >= 0.85', () => {
      const garminFirst = evaluateCrossSourceActivityMatch({
        startDiffSeconds: 0,
        leftElapsedTime: 1080,
        rightElapsedTime: 1081,
        leftTimerTime: 1080,
        rightTimerTime: 1081,
        leftDistance: 3000,
        rightDistance: 2836.6,
        hasCoordinateEvidence: false,
        endpointsNear: false,
        subSportMatches: true,
        leftAvgHeartRate: 144,
        rightAvgHeartRate: 144,
        leftAvgPower: 328.6,
        rightAvgPower: 328.6,
        leftIsIndoorOrVirtual: true,
        rightIsIndoorOrVirtual: true,
      });
      const stravaFirst = evaluateCrossSourceActivityMatch({
        startDiffSeconds: 0,
        leftElapsedTime: 1081,
        rightElapsedTime: 1080,
        leftTimerTime: 1081,
        rightTimerTime: 1080,
        leftDistance: 2836.6,
        rightDistance: 3000,
        hasCoordinateEvidence: false,
        endpointsNear: false,
        subSportMatches: true,
        leftAvgHeartRate: 144,
        rightAvgHeartRate: 144,
        leftAvgPower: 328.6,
        rightAvgPower: 328.6,
        leftIsIndoorOrVirtual: true,
        rightIsIndoorOrVirtual: true,
      });

      expect(garminFirst).not.toBeNull();
      expect(stravaFirst).not.toBeNull();
      expect(garminFirst?.confidence).toBeGreaterThanOrEqual(0.85);
      expect(stravaFirst?.confidence).toBe(garminFirst?.confidence);
      expect(garminFirst?.evidence.matchRule).toBe(
        'indoor_telemetry_cross_source',
      );
      expect(stravaFirst?.evidence.matchRule).toBe(
        'indoor_telemetry_cross_source',
      );
      expect(garminFirst?.evidence.hardThresholds.distance).toBe(
        'max(500m,15%)',
      );
    });

    it('uses symmetric max(left, right) distance baseline for standard cross-source checks', () => {
      // 10000m vs 9705m: diff = 295m. 3% of 10000 is 300m, 3% of 9705 is 291.15m.
      // Both arrival orders must evaluate identically.
      const leftLarger = evaluateCrossSourceActivityMatch({
        startDiffSeconds: 2,
        leftElapsedTime: 3600,
        rightElapsedTime: 3600,
        leftDistance: 10_000,
        rightDistance: 9_705,
      });
      const rightLarger = evaluateCrossSourceActivityMatch({
        startDiffSeconds: 2,
        leftElapsedTime: 3600,
        rightElapsedTime: 3600,
        leftDistance: 9_705,
        rightDistance: 10_000,
      });
      expect(leftLarger).not.toBeNull();
      expect(rightLarger).not.toBeNull();
      expect(leftLarger?.confidence).toBe(rightLarger?.confidence);
    });

    it('rejects adjacent indoor warmup + main sessions, conflicting HR/power, and outdoor GPS runs', () => {
      // Adjacent indoor warmup (15m) + main set (45m)
      expect(
        evaluateCrossSourceActivityMatch({
          startDiffSeconds: 900,
          leftElapsedTime: 900,
          rightElapsedTime: 2700,
          leftDistance: 2500,
          rightDistance: 7500,
          hasCoordinateEvidence: false,
          leftAvgHeartRate: 144,
          rightAvgHeartRate: 144,
          leftIsIndoorOrVirtual: true,
          rightIsIndoorOrVirtual: true,
        }),
      ).toBeNull();

      // Same start/duration indoor runs with conflicting HR (144 vs 156) even if power matches
      expect(
        evaluateCrossSourceActivityMatch({
          startDiffSeconds: 0,
          leftElapsedTime: 1080,
          rightElapsedTime: 1081,
          leftDistance: 3000,
          rightDistance: 2836.6,
          hasCoordinateEvidence: false,
          leftAvgHeartRate: 144,
          rightAvgHeartRate: 156,
          leftAvgPower: 328.6,
          rightAvgPower: 328.6,
          leftIsIndoorOrVirtual: true,
          rightIsIndoorOrVirtual: true,
        }),
      ).toBeNull();

      // Same start/duration indoor runs with conflicting power (328.6W vs 270W) even if HR matches
      expect(
        evaluateCrossSourceActivityMatch({
          startDiffSeconds: 0,
          leftElapsedTime: 1080,
          rightElapsedTime: 1081,
          leftDistance: 3000,
          rightDistance: 2836.6,
          hasCoordinateEvidence: false,
          leftAvgHeartRate: 144,
          rightAvgHeartRate: 144,
          leftAvgPower: 328.6,
          rightAvgPower: 270,
          leftIsIndoorOrVirtual: true,
          rightIsIndoorOrVirtual: true,
        }),
      ).toBeNull();

      // Outdoor GPS run must NOT trigger indoor calibration channel
      expect(
        evaluateCrossSourceActivityMatch({
          startDiffSeconds: 0,
          leftElapsedTime: 1080,
          rightElapsedTime: 1081,
          leftDistance: 3000,
          rightDistance: 2836.6,
          hasCoordinateEvidence: true,
          endpointsNear: false,
          leftAvgHeartRate: 144,
          rightAvgHeartRate: 144,
          leftAvgPower: 328.6,
          rightAvgPower: 328.6,
          leftIsIndoorOrVirtual: false,
          rightIsIndoorOrVirtual: false,
        }),
      ).toBeNull();
    });

    it('normalizes diacritics in device names so fenix and fēnix match without breaking distinct dual-device recognition', () => {
      const ascii = extractDeviceFingerprint({
        metadata: { deviceName: 'Garmin fenix 8 Pro' },
      });
      const accented = extractDeviceFingerprint({
        metadata: { deviceName: 'Garmin fēnix 8 Pro' },
      });
      const other = extractDeviceFingerprint({
        metadata: { deviceName: 'Amazfit Cheetah (Round)' },
      });
      expect(ascii).toBe('garmin fenix 8 pro');
      expect(accented).toBe('garmin fenix 8 pro');
      expect(other).not.toBe(ascii);
    });

    it('smoothly scores indoor telemetry matches in the (3%, 5%] distance transition band without a dead zone', () => {
      // 3000m vs 2860m: diff=140m (<=150m), ratio=4.67% (in (3%, 5%]),
      // durationRatio=2% (+20), subSportMatches=false (+0). Standard path alone
      // scores 45 + 20 + 10 = 75 (< 80), while indoor telemetry corroboration
      // must smoothly replace distanceScore (10) with indoorBoost (30) -> 95.
      const matched = evaluateCrossSourceActivityMatch({
        startDiffSeconds: 0,
        leftElapsedTime: 1000,
        rightElapsedTime: 1020,
        leftDistance: 3000,
        rightDistance: 2860,
        hasCoordinateEvidence: false,
        endpointsNear: false,
        subSportMatches: false,
        leftAvgHeartRate: 144,
        rightAvgHeartRate: 144,
        leftAvgPower: 328.6,
        rightAvgPower: 328.6,
        leftIsIndoorOrVirtual: true,
        rightIsIndoorOrVirtual: true,
      });

      expect(matched).not.toBeNull();
      expect(matched?.confidence).toBeGreaterThanOrEqual(0.85);
      expect(matched?.evidence.score).toBe(95);
      expect(matched?.evidence.matchRule).toBe('indoor_telemetry_cross_source');
    });
  });
});
