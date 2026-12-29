import { describe, expect, it } from '@jest/globals';
import { createHash } from 'crypto';
import {
  buildCanonicalDedupeKey,
  buildCanonicalDatasetChecksum,
  extractTrackSwapSubSport,
  fitSubSportName,
  mapCanonicalPayloadToTrackSwapActivity,
  mapTrackSwapActivityToCanonicalPayload,
  mapTrackSwapSportType,
  normalizeTrackSwapLapRecords,
} from '../source-adapters/trackswap-canonical.mapper';

describe('mapTrackSwapSportType', () => {
  it.each([
    ['running', 'RUN'],
    ['TRAIL_RUNNING', 'RUN'],
    ['walk', 'RUN'],
    ['hiking', 'RUN'],
    ['biking', 'CYCLING'],
    ['indoor_bike', 'CYCLING'],
    ['MTB', 'CYCLING'],
    ['swimming', 'SWIM'],
    ['stretching', 'STRETCHING'],
    ['generic', 'UNKNOWN'],
    ['curling', 'UNKNOWN'],
    [null, 'UNKNOWN'],
  ])('maps %s to %s', (input, expected) => {
    expect(mapTrackSwapSportType(input as never)).toBe(expected);
  });
});

describe('buildCanonicalDedupeKey', () => {
  it('is source independent for the same workout core fields', () => {
    const common = {
      sportType: 'RUN' as never,
      startTime: '2026-08-05T10:00:00.000Z',
      distance: 10000,
      elapsedTime: 3600,
    };
    expect(
      buildCanonicalDedupeKey({ sourceUid: 'manual:file-1', ...common }),
    ).toBe(
      buildCanonicalDedupeKey({ sourceUid: 'garmin:activity-1', ...common }),
    );
  });
});

describe('extractTrackSwapSubSport', () => {
  it('extracts numeric subSport aliases and ignores invalid values', () => {
    expect(extractTrackSwapSubSport({ subSport: '6' } as never)).toBe(6);
    expect(extractTrackSwapSubSport({ sub_sport: 17.9 } as never)).toBe(17);
    expect(extractTrackSwapSubSport({ subSport: -1 } as never)).toBeUndefined();
    expect(
      extractTrackSwapSubSport({ subSport: 'bad' } as never),
    ).toBeUndefined();
  });
});

describe('fitSubSportName', () => {
  it('normalizes Garmin SDK camelCase enum names for sport catalog lookup', () => {
    expect(fitSubSportName('strengthTraining')).toBe('strength_training');
    expect(fitSubSportName('indoorCycling')).toBe('indoor_cycling');
  });
});

describe('normalizeTrackSwapLapRecords', () => {
  it('cuts a decoder backfill tail at the first timestamp regression', () => {
    const records = normalizeTrackSwapLapRecords(
      [
        { timestamp: '2026-07-25T12:42:59.000Z', distance: 148.51 },
        { timestamp: '2026-07-25T13:44:00.000Z', distance: 10814.17 },
        // Production activity 1914 appended this end-distance record after
        // the chronological stream while its timestamp jumped back 54 min.
        { timestamp: '2026-07-25T12:43:00.000Z', distance: 10814.17 },
        { timestamp: '2026-07-25T13:47:00.000Z', distance: 10980 },
      ] as never,
      0,
    );

    expect(records.map((record) => record.distance)).toEqual([
      148.51, 10814.17,
    ]);
  });
});

describe('buildCanonicalDedupeKey', () => {
  it('is stable for the same canonical identity fields and changes when a field changes', () => {
    const base = {
      sourceUid: 'garmin:activity-1',
      sportType: 'RUN' as never,
      startTime: '2026-06-29T00:00:00.000Z',
      distance: 5000,
      elapsedTime: 1800,
    };

    expect(buildCanonicalDedupeKey(base)).toBe(
      buildCanonicalDedupeKey({ ...base }),
    );
    expect(buildCanonicalDedupeKey(base)).not.toBe(
      buildCanonicalDedupeKey({ ...base, elapsedTime: 1810 }),
    );
  });
});

describe('mapTrackSwapActivityToCanonicalPayload', () => {
  const activity = {
    sport: 'running',
    sub_sport: '6',
    activityName: 'Morning intervals',
    description: 'Track session',
    timestamp: '2026-06-29T00:00:00.000Z',
    startTime: '2026-06-29T00:05:00.000Z',
    endTime: '2026-06-29T00:40:00.000Z',
    timezone: 'Asia/Shanghai',
    totalDistance: 5000,
    totalElapsedTime: 2100,
    totalTimerTime: 2000,
    totalAscent: 20,
    totalDescent: 18,
    enhancedAscent: 21,
    enhancedDescent: 19,
    avgHeartRate: 145,
    maxHeartRate: 178,
    avgPower: 240,
    maxPower: 360,
    enhancedAvgSpeed: 3.2,
    enhancedMaxSpeed: 5.4,
    avgCadence: 82,
    maxCadence: 94,
    totalCalories: 330,
    strengthSets: [
      {
        index: 0,
        messageIndex: 4,
        setType: 'active',
        startTime: '2026-06-29T00:10:00.000Z',
        timestamp: '2026-06-29T00:05:00.000Z',
        duration: 46.27,
        repetitions: 10,
        weight: 40,
        exercises: [
          { category: 'squat' },
          {
            category: 'hipRaise',
            categorySubtype: 0,
            name: 'barbellHipThrustOnFloor',
          },
        ],
      },
      {
        index: 1,
        messageIndex: 5,
        setType: 'rest',
        startTime: '2026-06-29T00:10:46.000Z',
        duration: 90.4,
        exercises: [],
      },
    ],
    startPositionLat: 31.2304,
    startPositionLong: 121.4737,
    endPositionLat: 31.231,
    endPositionLong: 121.474,
    laps: [
      {
        index: 2,
        sport: 'RUN',
        startTime: '2026-06-29T00:05:00.000Z',
        endTime: '2026-06-29T00:20:00.000Z',
        totalElapsedTime: 900,
        totalTimerTime: 880,
        totalDistance: 2400,
        totalCycles: 781,
        avgHeartRate: 140,
        enhancedAvgSpeed: 3,
        avgStanceTime: 252,
        avgStepLength: 1012,
        avgVerticalOscillation: 82,
        avgVerticalRatio: 8.1,
        records: [
          {
            index: 10,
            timestamp: '2026-06-29T00:06:00.000Z',
            positionLat: 31.2305,
            positionLong: 121.4738,
            distance: 200,
            speed: 3.1,
            heartRate: 138,
            power: 220,
            cadence: 80,
            totalCycles: 24,
            stepLength: 1010,
            stanceTime: 251,
            stanceTimePercent: 73.5,
            stanceTimeBalance: 50.2,
            verticalOscillation: 81,
            verticalRatio: 8,
            description: 123,
          },
        ],
        lengths: [
          {
            index: 1,
            startTime: '2026-06-29T00:05:00.000Z',
            totalElapsedTime: 30,
            totalTimerTime: 28,
            totalDistance: 50,
            totalStrokes: 12,
            swimStroke: 'FREESTYLE',
            messageIndex: 7,
          },
        ],
      },
    ],
  };

  it('derives a distinct dataset checksum for each activity in one container', () => {
    const containerChecksum = 'a'.repeat(64);
    const first = mapTrackSwapActivityToCanonicalPayload({
      kind: 'FILE' as never,
      sourceUid: 'upload-1',
      activity: activity as never,
      sourceChecksum: containerChecksum,
      activityIndex: 0,
      activityCount: 2,
    });
    const second = mapTrackSwapActivityToCanonicalPayload({
      kind: 'FILE' as never,
      sourceUid: 'upload-1',
      activity: { ...activity, startTime: '2026-06-29T01:05:00.000Z' } as never,
      sourceChecksum: containerChecksum,
      activityIndex: 1,
      activityCount: 2,
    });

    expect(first.source.sourceChecksum).toBe(
      createHash('sha256').update(`${containerChecksum}#0`).digest('hex'),
    );
    expect(second.source.sourceChecksum).toBe(
      createHash('sha256').update(`${containerChecksum}#1`).digest('hex'),
    );
    expect(first.source.sourceChecksum).not.toBe(second.source.sourceChecksum);
    expect(first.metadata).toMatchObject({ containerChecksum });
  });

  it('keeps the raw checksum for a single-activity container', () => {
    const containerChecksum = 'b'.repeat(64);
    const payload = mapTrackSwapActivityToCanonicalPayload({
      kind: 'FILE' as never,
      sourceUid: 'upload-2',
      activity: activity as never,
      sourceChecksum: containerChecksum,
      activityIndex: 0,
      activityCount: 1,
    });

    expect(payload.source.sourceChecksum).toBe(containerChecksum);
  });

  it('keeps the pre-strength dataset checksum shape for activities without sets', () => {
    const payload = mapTrackSwapActivityToCanonicalPayload({
      kind: 'FILE' as never,
      sourceUid: 'upload-without-strength',
      activity: { ...activity, strengthSets: undefined } as never,
    });

    expect(payload.identity.datasetChecksum).toBe(
      buildCanonicalDatasetChecksum({
        sportType: payload.summary.sportType,
        startTime: payload.summary.startTime,
        endTime: payload.summary.endTime,
        distance: payload.summary.distance,
        elapsedTime: payload.summary.elapsedTime,
        timerTime: payload.summary.timerTime,
        laps: payload.laps,
        records: payload.records,
        lengths: payload.lengths,
      }),
    );
  });

  it('maps summary, source metadata, laps, records, and lengths into canonical payload', () => {
    const payload = mapTrackSwapActivityToCanonicalPayload({
      kind: 'GARMIN' as never,
      provider: 'garmin' as never,
      sourceUid: 'activity-1',
      activity: activity as never,
      accountRef: 'acct-1',
      externalId: 'ext-1',
      fileName: 'run.fit',
      fileKey: 'files/run.fit',
      rawStorageKey: 'raw/run.fit',
      sourceVersion: 'v42',
      activityIndex: 1,
      metadata: { importId: 'batch-1' },
    });

    expect(payload.source).toMatchObject({
      kind: 'GARMIN',
      provider: 'garmin',
      sourceUid: 'activity-1#1',
      accountRef: 'acct-1',
      externalId: 'ext-1',
      fileName: 'run.fit',
      fileKey: 'files/run.fit',
      rawStorageKey: 'raw/run.fit',
    });
    expect(payload.identity).toMatchObject({
      sourceUid: 'activity-1#1',
      sourceVersion: 'v42',
      dedupeKey: buildCanonicalDedupeKey({
        sourceUid: 'activity-1#1',
        sportType: 'RUN' as never,
        startTime: '2026-06-29T00:05:00.000Z',
        distance: 5000,
        elapsedTime: 2100,
      }),
    });
    expect(payload.summary).toMatchObject({
      name: 'Morning intervals',
      description: 'Track session',
      sportType: 'RUN',
      subSport: 6,
      timezone: 'Asia/Shanghai',
      distance: 5000,
      elapsedTime: 2100,
      timerTime: 2000,
      avgHeartRate: 145,
      avgPower: 240,
      avgSpeed: 3.2,
      maxSpeed: 5.4,
      startLat: 31.2304,
      startLng: 121.4737,
    });
    expect(payload.laps).toEqual([
      expect.objectContaining({
        index: 2,
        sportType: 'RUN',
        elapsedTime: 900,
        timerTime: 880,
        distance: 2400,
        avgSpeed: 3,
        cycles: 781,
        avgGroundContactTime: 252,
        avgStrideLength: 1012,
        avgVerticalOscillation: 82,
        avgVerticalRatio: 8.1,
      }),
    ]);
    expect(payload.records).toEqual([
      expect.objectContaining({
        index: 10,
        lapIndex: 2,
        description: '123',
        heartRate: 138,
        power: 220,
        totalCycles: 24,
        stepLength: 1010,
        stanceTime: 251,
        stanceTimePercent: 73.5,
        stanceTimeBalance: 50.2,
        verticalOscillation: 81,
        verticalRatio: 8,
      }),
    ]);
    expect(payload.lengths).toEqual([
      expect.objectContaining({
        index: 1,
        totalDistance: 50,
        totalStrokes: 12,
        swimStroke: 'FREESTYLE',
        messageIndex: 7,
      }),
    ]);
    expect(payload.strengthSets).toEqual([
      expect.objectContaining({
        sequenceIndex: 0,
        messageIndex: 4,
        setType: 'ACTIVE',
        durationSeconds: 46.27,
        repetitions: 10,
        weightKg: 40,
        exercises: [
          { category: 'squat' },
          {
            category: 'hipRaise',
            categorySubtype: 0,
            name: 'barbellHipThrustOnFloor',
          },
        ],
      }),
      expect.objectContaining({
        sequenceIndex: 1,
        setType: 'REST',
        durationSeconds: 90.4,
      }),
    ]);
    expect(payload.metadata).toMatchObject({
      importId: 'batch-1',
      trackswapSport: 'running',
      trackswapSubSport: 6,
      lapCount: 1,
      recordCount: 1,
      lengthCount: 1,
      strengthSetCount: 2,
    });
  });

  it('infers coordinates and timezone from track records when the activity summary omits them', () => {
    const payload = mapTrackSwapActivityToCanonicalPayload({
      kind: 'FILE' as never,
      sourceUid: 'mobile-recording-fit',
      activity: {
        ...activity,
        sub_sport: undefined,
        timezone: undefined,
        startPositionLat: undefined,
        startPositionLong: undefined,
        endPositionLat: undefined,
        endPositionLong: undefined,
        laps: [
          {
            index: 1,
            records: [
              {
                timestamp: '2026-09-24T07:54:02.000Z',
                positionLat: 39.9,
                positionLong: 116.13,
              },
              {
                timestamp: '2026-09-24T08:07:57.000Z',
                positionLat: 39.91,
                positionLong: 116.14,
              },
            ],
          },
        ],
      } as never,
    });

    expect(payload.summary).toMatchObject({
      timezone: 'Asia/Shanghai',
      startLat: 39.9,
      startLng: 116.13,
      endLat: 39.91,
      endLng: 116.14,
    });
  });

  it('round-trips canonical payload back to a trackswap-like activity', () => {
    const payload = mapTrackSwapActivityToCanonicalPayload({
      kind: 'FILE' as never,
      sourceUid: 'file-1',
      activity: activity as never,
    });

    const restored = mapCanonicalPayloadToTrackSwapActivity(payload);

    expect(restored).toMatchObject({
      sport: 'RUN',
      subSport: 6,
      activityName: 'Morning intervals',
      description: 'Track session',
      startTime: '2026-06-29T00:05:00.000Z',
      totalDistance: 5000,
      avgHeartRate: 145,
      avgPower: 240,
      avgSpeed: 3.2,
    });
    expect(restored.laps).toHaveLength(1);
    expect(
      (restored as never as { strengthSets: unknown[] }).strengthSets,
    ).toEqual([
      expect.objectContaining({
        index: 0,
        setType: 'active',
        repetitions: 10,
        weight: 40,
      }),
      expect.objectContaining({ index: 1, setType: 'rest' }),
    ]);
    expect(restored.laps[0]).toMatchObject({
      index: 2,
      sport: 'RUN',
      totalDistance: 2400,
      totalCycles: 781,
      avgStanceTime: 252,
      avgStepLength: 1012,
      avgVerticalOscillation: 82,
      avgVerticalRatio: 8.1,
      records: [
        expect.objectContaining({
          index: 10,
          heartRate: 138,
          power: 220,
          totalCycles: 24,
          stepLength: 1010,
          stanceTime: 251,
          stanceTimePercent: 73.5,
          stanceTimeBalance: 50.2,
          verticalOscillation: 81,
          verticalRatio: 8,
        }),
      ],
      lengths: [
        expect.objectContaining({
          index: 1,
          totalDistance: 50,
        }),
      ],
    });
  });

  it('includes structured strength sets in the canonical dataset checksum', () => {
    const withStrength = mapTrackSwapActivityToCanonicalPayload({
      kind: 'FILE' as never,
      sourceUid: 'strength-file',
      activity: activity as never,
    });
    const withoutStrength = mapTrackSwapActivityToCanonicalPayload({
      kind: 'FILE' as never,
      sourceUid: 'strength-file',
      activity: { ...activity, strengthSets: [] } as never,
    });

    expect(withStrength.identity.datasetChecksum).not.toBe(
      withoutStrength.identity.datasetChecksum,
    );
  });

  it('preserves distinct lap indexes on records for route segmentation', () => {
    const payload = mapTrackSwapActivityToCanonicalPayload({
      kind: 'FILE' as never,
      sourceUid: 'mobile-fit-1',
      activity: {
        ...activity,
        laps: [
          {
            index: 1,
            startTime: '2026-06-29T00:05:00.000Z',
            endTime: '2026-06-29T00:20:00.000Z',
            records: [
              {
                index: 1,
                timestamp: '2026-06-29T00:05:30.000Z',
                positionLat: 31.2304,
                positionLong: 121.4737,
              },
            ],
          },
          {
            index: 2,
            startTime: '2026-06-29T00:20:00.000Z',
            endTime: '2026-06-29T00:35:00.000Z',
            records: [
              {
                index: 2,
                timestamp: '2026-06-29T00:20:30.000Z',
                positionLat: 31.231,
                positionLong: 121.474,
              },
            ],
          },
        ],
      } as never,
    });

    expect(payload.laps.map((lap) => lap.index)).toEqual([1, 2]);
    expect(payload.records.map((record) => record.lapIndex)).toEqual([1, 2]);
  });

  it('infers STRENGTH from Garmin training subSport without strengthSets (BUG-FIT-011)', () => {
    const byCamelCaseSubSport = mapTrackSwapActivityToCanonicalPayload({
      kind: 'FILE',
      sourceUid: 'file:strength-fit-subsport',
      activity: {
        sport: 'training',
        subSport: 'strengthTraining',
        startTime: '2026-12-13T17:30:00.000Z',
        endTime: '2026-12-13T17:35:20.000Z',
        totalElapsedTime: 320,
        laps: [],
      } as never,
    });
    expect(byCamelCaseSubSport.summary.sportType).toBe('STRENGTH');

    const byNumericSubSport = mapTrackSwapActivityToCanonicalPayload({
      kind: 'FILE',
      sourceUid: 'file:strength-fit-numeric',
      activity: {
        sport: 'training',
        sub_sport: 20,
        startTime: '2026-12-13T17:30:00.000Z',
        endTime: '2026-12-13T17:35:20.000Z',
        totalElapsedTime: 320,
        laps: [],
      } as never,
    });
    expect(byNumericSubSport.summary.sportType).toBe('STRENGTH');
  });

  it('infers STRENGTH from strengthSets alone when training subSport is absent (BUG-FIT-011)', () => {
    const bySetsOnly = mapTrackSwapActivityToCanonicalPayload({
      kind: 'FILE',
      sourceUid: 'file:strength-fit-sets-only',
      activity: {
        sport: 'training',
        startTime: '2026-12-13T17:30:00.000Z',
        endTime: '2026-12-13T17:35:20.000Z',
        totalElapsedTime: 320,
        laps: [],
        strengthSets: [
          { setType: 'active', repetitions: 8, weight: 80, duration: 45 },
        ],
      } as never,
    });
    expect(bySetsOnly.summary.sportType).toBe('STRENGTH');
  });

  it('infers STRETCHING from Garmin training flexibility subSport (string and numeric 19)', () => {
    const byName = mapTrackSwapActivityToCanonicalPayload({
      kind: 'FILE',
      sourceUid: 'file:flex-fit',
      activity: {
        sport: 'training',
        subSport: 'flexibility_training',
        startTime: '2026-12-13T18:00:00.000Z',
        endTime: '2026-12-13T18:20:00.000Z',
        totalElapsedTime: 1200,
        laps: [],
      } as never,
    });
    expect(byName.summary.sportType).toBe('STRETCHING');

    const byNumeric = mapTrackSwapActivityToCanonicalPayload({
      kind: 'FILE',
      sourceUid: 'file:flex-fit-numeric',
      activity: {
        sport: 'training',
        sub_sport: 19,
        startTime: '2026-12-13T18:00:00.000Z',
        endTime: '2026-12-13T18:20:00.000Z',
        totalElapsedTime: 1200,
        laps: [],
      } as never,
    });
    expect(byNumeric.summary.sportType).toBe('STRETCHING');
  });

  it('normalizes Strava VirtualRide / Zwift Watopia to INDOOR_CYCLING with null timezone and VIRTUAL environment', () => {
    const payload = mapTrackSwapActivityToCanonicalPayload({
      kind: 'STRAVA' as never,
      provider: 'strava' as never,
      sourceUid: 'strava:wout-watopia',
      activity: {
        sport: 'VirtualRide',
        activityName: 'Wout 💪',
        startTime: '2026-12-27T14:03:20.000Z',
        endTime: '2026-12-27T16:03:20.000Z',
        timezone: 'Pacific/Guadalcanal',
        totalDistance: 65900,
        totalElapsedTime: 7200,
        totalTimerTime: 7200,
        startPositionLat: -11.65,
        startPositionLong: 166.95,
        laps: [],
      } as never,
      metadata: {
        providerSportType: 'VirtualRide',
        deviceName: 'Zwift',
        trainer: false,
      },
    });

    expect(payload.summary.sportType).toBe('CYCLING');
    expect(payload.summary.subSportType).toBe('INDOOR_CYCLING');
    expect(payload.summary.timezone).toBeUndefined();
    expect(payload.metadata).toMatchObject({
      environment: 'VIRTUAL',
    });
  });

  it('normalizes virtual and indoor runs to TREADMILL_RUNNING while protecting WALKING and HIKING', () => {
    const virtualRun = mapTrackSwapActivityToCanonicalPayload({
      kind: 'STRAVA' as never,
      provider: 'strava' as never,
      sourceUid: 'strava:zwift-run',
      activity: {
        sport: 'VirtualRun',
        activityName: 'Zwift Tempo Run',
        startTime: '2026-12-27T10:00:00.000Z',
        endTime: '2026-12-27T10:45:00.000Z',
        timezone: 'Pacific/Guadalcanal',
        totalDistance: 8000,
        totalElapsedTime: 2700,
        startPositionLat: -11.65,
        startPositionLong: 166.95,
        laps: [],
      } as never,
      metadata: {
        providerSportType: 'VirtualRun',
        deviceName: 'Zwift',
      },
    });
    expect(virtualRun.summary.sportType).toBe('RUN');
    expect(virtualRun.summary.subSportType).toBe('TREADMILL_RUNNING');
    expect(virtualRun.summary.timezone).toBeUndefined();
    expect(virtualRun.metadata).toMatchObject({ environment: 'VIRTUAL' });

    const indoorWalk = mapTrackSwapActivityToCanonicalPayload({
      kind: 'FILE' as never,
      sourceUid: 'file:indoor-walk',
      activity: {
        sport: 'walking',
        sub_sport: 27, // indoor_walking
        startTime: '2026-12-27T11:00:00.000Z',
        endTime: '2026-12-27T11:30:00.000Z',
        totalElapsedTime: 1800,
        laps: [],
      } as never,
    });
    expect(indoorWalk.summary.sportType).toBe('RUN');
    expect(indoorWalk.summary.subSportType).toBeUndefined();

    const indoorHike = mapTrackSwapActivityToCanonicalPayload({
      kind: 'FILE' as never,
      sourceUid: 'file:indoor-hike',
      activity: {
        sport: 'hiking',
        startTime: '2026-12-27T12:00:00.000Z',
        endTime: '2026-12-27T13:00:00.000Z',
        totalElapsedTime: 3600,
        laps: [],
      } as never,
      metadata: { trainer: true },
    });
    expect(indoorHike.summary.sportType).toBe('RUN');
    expect(indoorHike.summary.subSportType).toBeUndefined();
  });

  it('keeps genuine outdoor cycling and running untouched with geo-inferred timezone', () => {
    const outdoorRide = mapTrackSwapActivityToCanonicalPayload({
      kind: 'FILE' as never,
      sourceUid: 'file:outdoor-road-ride',
      activity: {
        sport: 'cycling',
        sub_sport: 7, // road
        startTime: '2026-12-27T08:00:00.000Z',
        endTime: '2026-12-27T10:00:00.000Z',
        totalDistance: 50000,
        totalElapsedTime: 7200,
        startPositionLat: 35.6762,
        startPositionLong: 139.6503,
        laps: [],
      } as never,
    });
    expect(outdoorRide.summary.sportType).toBe('CYCLING');
    expect(outdoorRide.summary.subSportType).toBeUndefined();
    expect(outdoorRide.summary.timezone).toBe('Asia/Tokyo');
    expect(outdoorRide.metadata).toMatchObject({ environment: 'OUTDOOR' });

    const outdoorRun = mapTrackSwapActivityToCanonicalPayload({
      kind: 'FILE' as never,
      sourceUid: 'file:outdoor-tokyo-run',
      activity: {
        sport: 'running',
        startTime: '2026-12-27T16:30:00.000Z',
        endTime: '2026-12-27T17:15:00.000Z',
        totalDistance: 10000,
        totalElapsedTime: 2700,
        startPositionLat: 35.6762,
        startPositionLong: 139.6503,
        laps: [],
      } as never,
    });
    expect(outdoorRun.summary.sportType).toBe('RUN');
    expect(outdoorRun.summary.subSportType).toBeUndefined();
    expect(outdoorRun.summary.timezone).toBe('Asia/Tokyo');
    expect(outdoorRun.metadata).toMatchObject({ environment: 'OUTDOOR' });
  });

  it('maps extended FIT Profile numeric sub_sport codes to canonical sub-sport names (CI-19A-2)', () => {
    const cases: Array<[number, string]> = [
      [2, 'street'],
      [4, 'track'],
      [9, 'downhill'],
      [10, 'recumbent'],
      [11, 'cyclocross'],
      [12, 'hand_cycling'],
      [13, 'track_cycling'],
      [26, 'gravel_cycling'],
      [37, 'backcountry'],
      [42, 'cross_country_skiing'],
      [43, 'skate_skiing'],
    ];

    for (const [subSportCode, expectedName] of cases) {
      const payload = mapTrackSwapActivityToCanonicalPayload({
        kind: 'FILE' as never,
        sourceUid: `file:fit-sub-${subSportCode}`,
        activity: {
          sport: 'cycling',
          sub_sport: subSportCode,
          startTime: '2026-12-27T08:00:00.000Z',
          endTime: '2026-12-27T09:00:00.000Z',
          totalElapsedTime: 3600,
          laps: [],
        } as never,
      });
      expect(payload.metadata).toMatchObject({
        trackswapSubSportRaw: expectedName,
      });
    }
  });
});
