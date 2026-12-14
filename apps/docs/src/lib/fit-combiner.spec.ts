import { describe, expect, it } from "vitest";
import {
  Encoder,
  Profile,
  type ActivityMesg,
  type FileIdMesg,
  type LapMesg,
  type RecordMesg,
  type SessionMesg,
} from "@garmin/fitsdk";
import {
  DEFAULT_COMBINE_FIT_OPTIONS,
  analyzeSegmentGaps,
  combineFitSegments,
  createSampleSplitFitFiles,
  parseFitActivityFile,
  sortSegmentsChronologically,
  verifyFitBinary,
} from "./fit-combiner";

function semicircles(degrees: number) {
  return Math.round((degrees * 2 ** 31) / 180);
}

function buildSyntheticFit({
  startIso,
  count,
  stepSec = 10,
  startDist = 0,
  distPerStep = 50,
  hrBase = 140,
  powerBase = 200,
  altitudeStart = 100,
  altitudeStep = 1,
  includeDistance = true,
  lapCount = 1,
  sport = "running",
  calories = 150,
}: {
  startIso: string;
  count: number;
  stepSec?: number;
  startDist?: number;
  distPerStep?: number;
  hrBase?: number;
  powerBase?: number;
  altitudeStart?: number;
  altitudeStep?: number;
  includeDistance?: boolean;
  lapCount?: number;
  sport?: "running" | "cycling";
  calories?: number;
}): ArrayBuffer {
  const encoder = new Encoder();
  const startedAt = new Date(startIso);
  const durationSec = (count - 1) * stepSec;
  const endedAt = new Date(startedAt.getTime() + durationSec * 1_000);

  const fileId: FileIdMesg = {
    type: "activity",
    manufacturer: "garmin",
    product: 100,
    timeCreated: startedAt,
  };
  encoder.onMesg(Profile.MesgNum.FILE_ID, fileId);

  for (let i = 0; i < count; i += 1) {
    const rec: RecordMesg = {
      timestamp: new Date(startedAt.getTime() + i * stepSec * 1_000),
      positionLat: semicircles(40.0 + i * 0.0004),
      positionLong: semicircles(-105.0 + i * 0.0004),
      enhancedAltitude: altitudeStart + i * altitudeStep,
      enhancedSpeed: distPerStep / stepSec,
      heartRate: hrBase + (i % 10),
      power: powerBase + (i % 20),
      cadence: 85,
    };
    if (includeDistance) {
      rec.distance = startDist + i * distPerStep;
    }
    encoder.onMesg(Profile.MesgNum.RECORD, rec);
  }

  const totalDistance = (count - 1) * distPerStep;
  for (let l = 0; l < lapCount; l += 1) {
    const lapDur = durationSec / lapCount;
    const lapStart = new Date(startedAt.getTime() + l * lapDur * 1_000);
    const lapEnd = new Date(startedAt.getTime() + (l + 1) * lapDur * 1_000);
    const lap: LapMesg = {
      messageIndex: l,
      event: "lap",
      eventType: "stop",
      startTime: lapStart,
      timestamp: lapEnd,
      totalElapsedTime: lapDur,
      totalTimerTime: lapDur,
      totalDistance: totalDistance / lapCount,
      sport,
    };
    encoder.onMesg(Profile.MesgNum.LAP, lap);
  }

  const session: SessionMesg = {
    messageIndex: 0,
    event: "session",
    eventType: "stop",
    startTime: startedAt,
    timestamp: endedAt,
    sport,
    totalElapsedTime: durationSec,
    totalTimerTime: durationSec,
    totalDistance: includeDistance ? totalDistance : undefined,
    totalCalories: calories,
    firstLapIndex: 0,
    numLaps: lapCount,
  };
  encoder.onMesg(Profile.MesgNum.SESSION, session);

  const activity: ActivityMesg = {
    timestamp: endedAt,
    totalTimerTime: durationSec,
    numSessions: 1,
    type: "manual",
    event: "activity",
    eventType: "stop",
  };
  encoder.onMesg(Profile.MesgNum.ACTIVITY, activity);

  const bytes = encoder.close();
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

describe("FIT combiner & encoder", () => {
  it("parses sample split FIT files, detects the 3-minute gap, and round-trip verifies merged CRCs & totals", () => {
    const samples = createSampleSplitFitFiles();
    expect(samples).toHaveLength(2);

    const parsed = samples.map((sample, idx) =>
      parseFitActivityFile(sample.fileName, sample.buffer, `sample-${idx}`),
    );
    expect(parsed[0].integrityPassed).toBe(true);
    expect(parsed[1].integrityPassed).toBe(true);
    expect(parsed[0].sport).toBe("cycling");

    const gaps = analyzeSegmentGaps(parsed);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({
      status: "gap",
      gapMs: 3 * 60 * 1_000,
      overlapMs: 0,
    });

    const result = combineFitSegments(parsed, DEFAULT_COMBINE_FIT_OPTIONS);
    expect(result.summary.headerCrcValid).toBe(true);
    expect(result.summary.fileCrcValid).toBe(true);
    expect(result.summary.trimmedOverlapRecords).toBe(0);
    expect(result.summary.totalElapsedSeconds).toBe(58 * 60);
    expect(result.summary.totalTimerSeconds).toBe(55 * 60);
    expect(result.summary.totalDistanceMeters).toBeCloseTo(
      parsed[0].distanceMeters + parsed[1].distanceMeters,
      0,
    );

    const verified = verifyFitBinary(result.bytes);
    expect(verified.isFit).toBe(true);
    expect(verified.headerSize).toBe(14);
    expect(verified.headerCrcValid).toBe(true);
    expect(verified.fileCrcValid).toBe(true);
    expect(verified.integrityPassed).toBe(true);
    expect(verified.timestampsMonotonic).toBe(true);
    expect(verified.distancesNonDecreasing).toBe(true);
    expect(verified.sessionCount).toBe(1);
    expect(verified.activityCount).toBe(1);
    expect(verified.lapCount).toBe(2);
    expect(verified.recordCount).toBe(
      parsed[0].recordCount + parsed[1].recordCount,
    );

    // Ensure segment 2's first record continues from segment 1's cumulative distance instead of resetting to 0
    const seg2FirstRecord = verified.records[parsed[0].recordCount];
    expect(Number(seg2FirstRecord.distance)).toBeCloseTo(
      parsed[0].distanceMeters,
      0,
    );

    const finalRecord = verified.records[verified.records.length - 1];
    expect(Number(finalRecord.distance)).toBeCloseTo(
      parsed[0].distanceMeters + parsed[1].distanceMeters,
      0,
    );
    expect(Number(verified.session?.totalDistance)).toBeCloseTo(
      parsed[0].distanceMeters + parsed[1].distanceMeters,
      0,
    );
    expect(Number(verified.session?.totalElapsedTime)).toBe(58 * 60);
    expect(Number(verified.session?.totalTimerTime)).toBe(55 * 60);
    expect(Number(verified.session?.maxHeartRate)).toBeGreaterThanOrEqual(
      Number(verified.session?.avgHeartRate),
    );
    expect(Number(verified.session?.maxPower)).toBeGreaterThanOrEqual(
      Number(verified.session?.avgPower),
    );
    expect(Number(verified.session?.totalAscent)).toBeGreaterThan(0);
    expect(Number(verified.session?.totalDescent)).toBeGreaterThan(0);
  });

  it("sorts out-of-order segments chronologically by start timestamp", () => {
    const late = parseFitActivityFile(
      "part-2.fit",
      buildSyntheticFit({ startIso: "2026-10-18T09:00:00.000Z", count: 10 }),
      "late",
    );
    const early = parseFitActivityFile(
      "part-1.fit",
      buildSyntheticFit({ startIso: "2026-10-18T08:00:00.000Z", count: 10 }),
      "early",
    );

    const sorted = sortSegmentsChronologically([late, early]);
    expect(sorted.map((s) => s.id)).toEqual(["early", "late"]);
  });

  it("detects overlapping segments and supports both trimming overlap records and shifting timestamps", () => {
    const seg1 = parseFitActivityFile(
      "seg1.fit",
      buildSyntheticFit({
        startIso: "2026-10-18T08:00:00.000Z",
        count: 11, // 08:00:00 -> 08:01:40
        stepSec: 10,
      }),
      "seg1",
    );
    const seg2 = parseFitActivityFile(
      "seg2.fit",
      buildSyntheticFit({
        startIso: "2026-10-18T08:01:00.000Z", // 40s overlap with seg1
        count: 11, // 08:01:00 -> 08:02:40
        stepSec: 10,
      }),
      "seg2",
    );

    const gaps = analyzeSegmentGaps([seg1, seg2]);
    expect(gaps[0]).toMatchObject({
      status: "overlap",
      overlapMs: 40_000,
    });

    const trimmed = combineFitSegments([seg1, seg2], {
      ...DEFAULT_COMBINE_FIT_OPTIONS,
      keepOriginalTimestamps: true,
      overlapHandling: "trim",
    });
    expect(trimmed.summary.trimmedOverlapRecords).toBe(5);
    expect(trimmed.summary.recordCount).toBe(17);
    // 500 m from seg1 + 300 m non-overlapping tail of seg2 = 800 m (no jump or double-count)
    expect(trimmed.summary.totalDistanceMeters).toBe(800);
    expect(trimmed.summary.totalTimerSeconds).toBeLessThanOrEqual(
      trimmed.summary.totalElapsedSeconds,
    );
    const verifiedTrimmed = verifyFitBinary(trimmed.bytes);
    expect(verifiedTrimmed.integrityPassed).toBe(true);
    expect(verifiedTrimmed.timestampsMonotonic).toBe(true);
    expect(verifiedTrimmed.distancesNonDecreasing).toBe(true);
    expect(Number(verifiedTrimmed.records[10].distance)).toBe(500);
    expect(Number(verifiedTrimmed.records[11].distance)).toBe(550);
    expect(Number(verifiedTrimmed.records[16].distance)).toBe(800);
    expect(Number(verifiedTrimmed.session?.totalDistance)).toBe(800);

    const shifted = combineFitSegments([seg1, seg2], {
      ...DEFAULT_COMBINE_FIT_OPTIONS,
      keepOriginalTimestamps: true,
      overlapHandling: "shift",
    });
    expect(shifted.summary.trimmedOverlapRecords).toBe(0);
    expect(shifted.summary.shiftedSegments).toBe(1);
    expect(shifted.summary.recordCount).toBe(22);
    const verifiedShifted = verifyFitBinary(shifted.bytes);
    expect(verifiedShifted.integrityPassed).toBe(true);
    expect(verifiedShifted.timestampsMonotonic).toBe(true);
    expect(verifiedShifted.distancesNonDecreasing).toBe(true);

    // Fully overlapping duplicate file trimmed cleanly without double-counting distance or emitting ghost laps
    const dupCopy = parseFitActivityFile(
      "seg1-copy.fit",
      buildSyntheticFit({
        startIso: "2026-10-18T08:00:00.000Z",
        count: 11,
        stepSec: 10,
        lapCount: 2,
      }),
      "seg1-copy",
    );
    const dedupedPreserve = combineFitSegments([seg1, dupCopy], {
      ...DEFAULT_COMBINE_FIT_OPTIONS,
      keepOriginalTimestamps: true,
      overlapHandling: "trim",
      lapMode: "preserve",
    });
    expect(dedupedPreserve.summary.trimmedOverlapRecords).toBe(11);
    expect(dedupedPreserve.summary.totalDistanceMeters).toBeCloseTo(
      seg1.distanceMeters,
      0,
    );
    expect(dedupedPreserve.summary.lapCount).toBe(seg1.lapCount);

    const dedupedBoundary = combineFitSegments([seg1, dupCopy], {
      ...DEFAULT_COMBINE_FIT_OPTIONS,
      keepOriginalTimestamps: true,
      overlapHandling: "trim",
      lapMode: "file_boundaries",
    });
    expect(dedupedBoundary.summary.lapCount).toBe(1);
    expect(verifyFitBinary(dedupedBoundary.bytes).lapCount).toBe(1);

    // recalculateTotals: false also avoids double-counting a fully-trimmed duplicate segment
    const dedupedNoRecalc = combineFitSegments([seg1, dupCopy], {
      ...DEFAULT_COMBINE_FIT_OPTIONS,
      keepOriginalTimestamps: true,
      overlapHandling: "trim",
      recalculateTotals: false,
    });
    expect(dedupedNoRecalc.summary.totalDistanceMeters).toBeCloseTo(
      seg1.distanceMeters,
      0,
    );
  });

  it("drops laps wholly inside trimmed overlap, trims partially overlapped laps, and enforces totalTimerTime <= totalElapsedTime", () => {
    const seg1 = parseFitActivityFile(
      "seg1.fit",
      buildSyntheticFit({
        startIso: "2026-10-18T08:00:00.000Z",
        count: 11, // 08:00:00 -> 08:01:40
        stepSec: 10,
        lapCount: 1,
      }),
      "seg1",
    );

    // Build seg2 (08:01:00 -> 08:02:40) with:
    // - sparse records in overlap [08:01:00, 08:01:40] (2 records)
    // - dense 1s records after overlap [08:01:50, 08:02:40] (51 records)
    //   so keptRatio is high (~51/53), exercising the timer <= elapsed clamp
    // - Lap 0 wholly inside overlap (08:01:00 -> 08:01:30)
    // - Lap 1 partially overlapping (08:01:30 -> 08:02:40)
    const encoder = new Encoder();
    const s2Start = new Date("2026-10-18T08:01:00.000Z");
    const s2End = new Date("2026-10-18T08:02:40.000Z");
    const fileId: FileIdMesg = {
      type: "activity",
      manufacturer: "garmin",
      product: 100,
      timeCreated: s2Start,
    };
    encoder.onMesg(Profile.MesgNum.FILE_ID, fileId);

    const overlapOffsets = [0, 40];
    for (const sec of overlapOffsets) {
      const rec: RecordMesg = {
        timestamp: new Date(s2Start.getTime() + sec * 1_000),
        distance: sec * 5,
        heartRate: 145,
        enhancedSpeed: 5,
      };
      encoder.onMesg(Profile.MesgNum.RECORD, rec);
    }
    for (let sec = 50; sec <= 100; sec += 1) {
      const rec: RecordMesg = {
        timestamp: new Date(s2Start.getTime() + sec * 1_000),
        distance: sec * 5,
        heartRate: 150,
        enhancedSpeed: 5,
      };
      encoder.onMesg(Profile.MesgNum.RECORD, rec);
    }

    const lap0: LapMesg = {
      messageIndex: 0,
      event: "lap",
      eventType: "stop",
      startTime: new Date("2026-10-18T08:01:00.000Z"),
      timestamp: new Date("2026-10-18T08:01:30.000Z"),
      totalElapsedTime: 30,
      totalTimerTime: 30,
      totalDistance: 150,
      sport: "running",
    };
    const lap1: LapMesg = {
      messageIndex: 1,
      event: "lap",
      eventType: "stop",
      startTime: new Date("2026-10-18T08:01:30.000Z"),
      timestamp: s2End,
      totalElapsedTime: 70,
      totalTimerTime: 70,
      totalDistance: 350,
      sport: "running",
    };
    encoder.onMesg(Profile.MesgNum.LAP, lap0);
    encoder.onMesg(Profile.MesgNum.LAP, lap1);

    const session: SessionMesg = {
      messageIndex: 0,
      event: "session",
      eventType: "stop",
      startTime: s2Start,
      timestamp: s2End,
      sport: "running",
      totalElapsedTime: 100,
      totalTimerTime: 100,
      totalDistance: 500,
      firstLapIndex: 0,
      numLaps: 2,
    };
    encoder.onMesg(Profile.MesgNum.SESSION, session);

    const activity: ActivityMesg = {
      timestamp: s2End,
      totalTimerTime: 100,
      numSessions: 1,
      type: "manual",
      event: "activity",
      eventType: "stop",
    };
    encoder.onMesg(Profile.MesgNum.ACTIVITY, activity);

    const bytes = encoder.close();
    const seg2 = parseFitActivityFile(
      "seg2-nonuniform.fit",
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
      "seg2-nonuniform",
    );

    const merged = combineFitSegments([seg1, seg2], {
      ...DEFAULT_COMBINE_FIT_OPTIONS,
      keepOriginalTimestamps: true,
      overlapHandling: "trim",
      lapMode: "preserve",
    });

    expect(merged.summary.trimmedOverlapRecords).toBe(2);
    expect(merged.summary.totalElapsedSeconds).toBe(160);
    expect(merged.summary.totalTimerSeconds).toBeLessThanOrEqual(
      merged.summary.totalElapsedSeconds,
    );
    // 500 m from seg1 + (500 - 200) m from retained tail = 800 m
    expect(merged.summary.totalDistanceMeters).toBe(800);

    const verified = verifyFitBinary(merged.bytes);
    expect(verified.integrityPassed).toBe(true);
    expect(Number(verified.session?.totalTimerTime)).toBeLessThanOrEqual(
      Number(verified.session?.totalElapsedTime),
    );
    // Lap 0 from seg2 was wholly inside trimmed overlap and must be dropped (no 0-second ghost lap)
    expect(verified.lapCount).toBe(2);
    const trimmedLap = verified.laps[1];
    expect((trimmedLap.startTime as Date).toISOString()).toBe(
      "2026-10-18T08:01:50.000Z",
    );
    expect((trimmedLap.timestamp as Date).toISOString()).toBe(
      "2026-10-18T08:02:40.000Z",
    );
    expect(Number(trimmedLap.totalElapsedTime)).toBe(50);
    expect(Number(trimmedLap.totalTimerTime)).toBeLessThanOrEqual(50);
    expect(Number(trimmedLap.totalDistance)).toBe(250);
  });

  it("removes pauses when keepOriginalTimestamps is disabled (sequential stitching)", () => {
    const seg1 = parseFitActivityFile(
      "seg1.fit",
      buildSyntheticFit({
        startIso: "2026-10-18T08:00:00.000Z",
        count: 7, // 60s
        stepSec: 10,
      }),
      "seg1",
    );
    const seg2 = parseFitActivityFile(
      "seg2.fit",
      buildSyntheticFit({
        startIso: "2026-10-18T08:30:00.000Z", // 29-min gap
        count: 7, // 60s
        stepSec: 10,
      }),
      "seg2",
    );

    const stitched = combineFitSegments([seg1, seg2], {
      ...DEFAULT_COMBINE_FIT_OPTIONS,
      keepOriginalTimestamps: false,
    });

    expect(stitched.summary.shiftedSegments).toBe(1);
    // 60s + 1s step + 60s = 121s instead of 31 minutes
    expect(stitched.summary.totalElapsedSeconds).toBe(121);
    const verified = verifyFitBinary(stitched.bytes);
    expect(verified.integrityPassed).toBe(true);
    expect(verified.timestampsMonotonic).toBe(true);
  });

  it("supports preserving original laps vs generating automatic lap markers at file boundaries", () => {
    const seg1 = parseFitActivityFile(
      "warmup.fit",
      buildSyntheticFit({
        startIso: "2026-10-18T08:00:00.000Z",
        count: 11,
        lapCount: 3,
      }),
      "seg1",
    );
    const seg2 = parseFitActivityFile(
      "race.fit",
      buildSyntheticFit({
        startIso: "2026-10-18T08:05:00.000Z",
        count: 11,
        lapCount: 2,
      }),
      "seg2",
    );

    const preserved = combineFitSegments([seg1, seg2], {
      ...DEFAULT_COMBINE_FIT_OPTIONS,
      lapMode: "preserve",
    });
    const verifiedPreserved = verifyFitBinary(preserved.bytes);
    expect(verifiedPreserved.lapCount).toBe(5);
    expect(verifiedPreserved.laps.map((lap) => lap.messageIndex)).toEqual([
      0, 1, 2, 3, 4,
    ]);

    const boundary = combineFitSegments([seg1, seg2], {
      ...DEFAULT_COMBINE_FIT_OPTIONS,
      lapMode: "file_boundaries",
    });
    const verifiedBoundary = verifyFitBinary(boundary.bytes);
    expect(verifiedBoundary.lapCount).toBe(2);
    expect(verifiedBoundary.laps.map((lap) => lap.messageIndex)).toEqual([
      0, 1,
    ]);
  });

  it("derives cumulative distance from GPS coordinates when source records omit distance", () => {
    const seg1 = parseFitActivityFile(
      "gps1.fit",
      buildSyntheticFit({
        startIso: "2026-10-18T08:00:00.000Z",
        count: 6,
        includeDistance: false,
      }),
      "gps1",
    );
    const seg2 = parseFitActivityFile(
      "gps2.fit",
      buildSyntheticFit({
        startIso: "2026-10-18T08:02:00.000Z",
        count: 6,
        includeDistance: false,
      }),
      "gps2",
    );

    expect(seg1.distanceMeters).toBeGreaterThan(200);
    const merged = combineFitSegments([seg1, seg2], DEFAULT_COMBINE_FIT_OPTIONS);
    const verified = verifyFitBinary(merged.bytes);
    expect(verified.integrityPassed).toBe(true);
    expect(verified.distancesNonDecreasing).toBe(true);
    expect(Number(verified.session?.totalDistance)).toBeGreaterThan(400);
  });

  it("rejects invalid files and fewer than 2 segments", () => {
    const invalidBytes = new TextEncoder().encode("not a fit file");
    expect(() =>
      parseFitActivityFile(
        "bad.fit",
        invalidBytes.buffer.slice(
          invalidBytes.byteOffset,
          invalidBytes.byteOffset + invalidBytes.byteLength,
        ),
      ),
    ).toThrow(/valid Garmin FIT/i);

    expect(() => parseFitActivityFile("empty.fit", new ArrayBuffer(0))).toThrow(
      /empty/i,
    );

    const single = parseFitActivityFile(
      "only-one.fit",
      buildSyntheticFit({ startIso: "2026-10-18T08:00:00.000Z", count: 5 }),
    );
    expect(() => combineFitSegments([single])).toThrow(/at least 2/i);
  });
});
