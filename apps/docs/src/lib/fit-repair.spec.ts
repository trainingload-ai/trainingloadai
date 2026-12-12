import {
  CrcCalculator,
  Decoder,
  Encoder,
  Profile,
  Stream,
  type ActivityMesg,
  type FileIdMesg,
  type RecordMesg,
  type SessionMesg,
  type SportMesg,
} from "@garmin/fitsdk";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_FIT_REPAIR_OPTIONS,
  FIT_REPAIR_PATH,
  FitRepairError,
  MAX_FIT_REPAIR_FILE_BYTES,
  buildRepairedFileName,
  createSampleCorruptFitFile,
  inspectAndParseFitFile,
  repairFitFile,
  repairParsedFit,
  verifyRepairedFitBinary,
} from "./fit-repair";

function semicircles(degrees: number): number {
  return Math.round((degrees * 2 ** 31) / 180);
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const ab = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(ab).set(bytes);
  return ab;
}

function buildTestFit({
  records,
  includeSession = true,
  includeActivity = true,
  sport = "cycling",
  corruptHeaderCrc = false,
  corruptFileCrc = false,
  truncateTailBytes = 0,
  zeroHeaderDataSize = false,
}: {
  records: RecordMesg[];
  includeSession?: boolean;
  includeActivity?: boolean;
  sport?: "running" | "cycling";
  corruptHeaderCrc?: boolean;
  corruptFileCrc?: boolean;
  truncateTailBytes?: number;
  zeroHeaderDataSize?: boolean;
}): ArrayBuffer {
  const encoder = new Encoder();
  const firstTs =
    records[0]?.timestamp instanceof Date
      ? records[0].timestamp
      : new Date(Date.UTC(2026, 4, 1, 8, 0, 0));
  const lastTs =
    records[records.length - 1]?.timestamp instanceof Date
      ? (records[records.length - 1].timestamp as Date)
      : firstTs;

  const fileIdMesg: FileIdMesg = {
    type: "activity",
    manufacturer: "garmin",
    product: 3869,
    timeCreated: firstTs,
  };
  encoder.onMesg(Profile.MesgNum.FILE_ID, fileIdMesg);
  const sportMesg: SportMesg = {
    sport,
    subSport: "generic",
  };
  encoder.onMesg(Profile.MesgNum.SPORT, sportMesg);
  for (const rec of records) {
    encoder.onMesg(Profile.MesgNum.RECORD, rec);
  }
  const elapsed = Math.max(
    0,
    Math.round((lastTs.getTime() - firstTs.getTime()) / 1000),
  );
  if (includeSession) {
    const sessionMesg: SessionMesg = {
      messageIndex: 0,
      event: "session",
      eventType: "stop",
      sport,
      startTime: firstTs,
      timestamp: lastTs,
      totalElapsedTime: elapsed,
      totalTimerTime: elapsed,
      totalDistance: 1000,
    };
    encoder.onMesg(Profile.MesgNum.SESSION, sessionMesg);
  }
  if (includeActivity) {
    const activityMesg: ActivityMesg = {
      timestamp: lastTs,
      totalTimerTime: elapsed,
      numSessions: 1,
      type: "manual",
      event: "activity",
      eventType: "stop",
    };
    encoder.onMesg(Profile.MesgNum.ACTIVITY, activityMesg);
  }

  let bytes = new Uint8Array(encoder.close());

  if (zeroHeaderDataSize) {
    new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setUint32(
      4,
      0,
      true,
    );
  }
  if (truncateTailBytes > 0) {
    bytes = bytes.slice(0, bytes.length - truncateTailBytes);
  }
  if (corruptHeaderCrc && bytes[0] === 14) {
    bytes[12] ^= 0xff;
  }
  if (corruptFileCrc && bytes.length >= 16) {
    bytes[bytes.length - 1] ^= 0xff;
  }

  return toArrayBuffer(bytes);
}

describe("fit-repair engine", () => {
  it("exports expected route path and formats repaired file names", () => {
    expect(FIT_REPAIR_PATH).toBe("/fit-file-repair");
    expect(buildRepairedFileName("Morning_Run.FIT")).toBe(
      "Morning_Run-repaired.fit",
    );
    expect(buildRepairedFileName("my corrupt ride (1).fit")).toBe(
      "my-corrupt-ride-1-repaired.fit",
    );
  });

  it("rejects empty, oversized, non-FIT, and empty-record files with typed error codes", () => {
    expect(() =>
      inspectAndParseFitFile("empty.fit", new ArrayBuffer(0)),
    ).toThrow(FitRepairError);
    try {
      inspectAndParseFitFile("empty.fit", new ArrayBuffer(0));
    } catch (err) {
      expect((err as FitRepairError).code).toBe("EMPTY_FILE");
    }

    const fakeOversized = {
      byteLength: MAX_FIT_REPAIR_FILE_BYTES + 1,
    } as ArrayBuffer;
    try {
      inspectAndParseFitFile("huge.fit", fakeOversized);
      expect.unreachable();
    } catch (err) {
      expect((err as FitRepairError).code).toBe("FILE_TOO_LARGE");
    }

    const notFit = new TextEncoder().encode("NOT_A_FIT_FILE_HEADER").buffer;
    try {
      inspectAndParseFitFile("notes.txt", notFit);
      expect.unreachable();
    } catch (err) {
      expect((err as FitRepairError).code).toBe("NOT_FIT_FILE");
    }

    // Valid FIT container with only FILE_ID and zero records / sessions
    const encoder = new Encoder();
    const emptyFileIdMesg: FileIdMesg = {
      type: "activity",
      manufacturer: "garmin",
      timeCreated: new Date(Date.UTC(2026, 4, 1, 8, 0, 0)),
    };
    encoder.onMesg(Profile.MesgNum.FILE_ID, emptyFileIdMesg);
    const emptyRecordsBuf = toArrayBuffer(encoder.close());
    try {
      inspectAndParseFitFile("no-data.fit", emptyRecordsBuf);
      expect.unreachable();
    } catch (err) {
      expect((err as FitRepairError).code).toBe("NO_RECOVERABLE_DATA");
    }
  });

  it("recovers the built-in sample corrupt FIT file and repairs all injected issues", () => {
    const sample = createSampleCorruptFitFile();
    const result = repairFitFile(
      sample.fileName,
      sample.buffer,
      DEFAULT_FIT_REPAIR_OPTIONS,
      Date.UTC(2026, 5, 1, 0, 0, 0),
    );

    const codes = result.summary.issues.map((i) => i.code);
    expect(codes).toContain("HEADER_CRC_MISMATCH");
    expect(codes).toContain("FILE_CRC_MISMATCH");
    expect(codes).toContain("TRUNCATED_TAIL");
    expect(codes).toContain("MISSING_SESSION_SUMMARY");
    expect(codes).toContain("MISSING_ACTIVITY_SUMMARY");
    expect(codes).toContain("GPS_SPIKES");
    expect(codes).toContain("SENSOR_SPIKES");

    expect(result.summary.sport).toBe("running");
    expect(result.summary.cleanedGpsSpikes).toBe(2);
    expect(result.summary.cleanedHrSpikes).toBe(1);
    expect(result.summary.repairedRecordCount).toBe(179);
    expect(result.summary.recoveryRatePct).toBeCloseTo(99.4, 1);
    expect(result.summary.maxHeartRate).not.toBeNull();
    expect(result.summary.maxHeartRate!).toBeLessThanOrEqual(240);
    expect(result.summary.totalTimerSeconds).toBeLessThanOrEqual(
      result.summary.totalElapsedSeconds,
    );
    expect(result.summary.fixedIssueCount).toBe(result.summary.totalIssueCount);
    expect(result.summary.headerCrcValid).toBe(true);
    expect(result.summary.fileCrcValid).toBe(true);
    expect(result.summary.integrityPassed).toBe(true);

    // Strict @garmin/fitsdk round-trip verification
    const strictDecoder = new Decoder(Stream.fromByteArray(result.bytes));
    expect(strictDecoder.isFIT()).toBe(true);
    expect(strictDecoder.checkIntegrity()).toBe(true);
    const decoded = strictDecoder.read({
      applyScaleAndOffset: true,
      convertTypesToStrings: true,
      convertDateTimesToDates: true,
    });
    expect(decoded.errors).toEqual([]);
    expect(decoded.messages.sessionMesgs).toHaveLength(1);
    expect(decoded.messages.activityMesgs).toHaveLength(1);
    expect(decoded.messages.recordMesgs).toHaveLength(179);
  });

  it("recovers Garmin battery-death files with zeroed header dataSize and truncated tail", () => {
    const startMs = Date.UTC(2026, 4, 10, 7, 0, 0);
    const records: RecordMesg[] = Array.from({ length: 25 }, (_, i) => ({
      timestamp: new Date(startMs + i * 5_000),
      positionLat: semicircles(37.7749 + i * 0.0001),
      positionLong: semicircles(-122.4194 + i * 0.0001),
      distance: i * 18,
      heartRate: 148 + (i % 6),
      power: 220 + (i % 15),
    }));

    const zeroSizeCorrupt = buildTestFit({
      records,
      includeSession: false,
      includeActivity: false,
      zeroHeaderDataSize: true,
      truncateTailBytes: 11,
    });

    const result = repairFitFile(
      "edge-540-dead-battery.fit",
      zeroSizeCorrupt,
      DEFAULT_FIT_REPAIR_OPTIONS,
      Date.UTC(2026, 5, 1, 0, 0, 0),
    );

    expect(result.summary.repairedRecordCount).toBeGreaterThanOrEqual(23);
    expect(result.summary.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining([
        "TRUNCATED_TAIL",
        "FILE_CRC_MISMATCH",
        "MISSING_SESSION_SUMMARY",
        "MISSING_ACTIVITY_SUMMARY",
      ]),
    );
    const truncatedIssue = result.summary.issues.find(
      (i) => i.code === "TRUNCATED_TAIL",
    );
    expect(truncatedIssue?.details).toEqual({
      declaredBytes: 0,
      actualBytes: zeroSizeCorrupt.byteLength,
      unclosedHeader: true,
    });
    expect(result.summary.totalTimerSeconds).toBeLessThanOrEqual(
      result.summary.totalElapsedSeconds,
    );

    const verification = verifyRepairedFitBinary(result.bytes);
    expect(verification.integrityPassed).toBe(true);
    expect(verification.decodeErrorCount).toBe(0);
    expect(verification.headerCrcValid).toBe(true);
    expect(verification.fileCrcValid).toBe(true);
    expect(verification.sessionCount).toBe(1);
    expect(verification.activityCount).toBe(1);
  });

  it("detects and fixes bad header CRC and bad file CRC without losing any records", () => {
    const startMs = Date.UTC(2026, 4, 12, 9, 0, 0);
    const records: RecordMesg[] = Array.from({ length: 15 }, (_, i) => ({
      timestamp: new Date(startMs + i * 1000),
      distance: i * 8,
      heartRate: 155,
      power: 240,
    }));

    const badCrcBuf = buildTestFit({
      records,
      corruptHeaderCrc: true,
      corruptFileCrc: true,
    });

    const result = repairFitFile(
      "zwift-crc-broken.fit",
      badCrcBuf,
      DEFAULT_FIT_REPAIR_OPTIONS,
      Date.UTC(2026, 5, 1, 0, 0, 0),
    );

    const codes = result.summary.issues.map((i) => i.code);
    expect(codes).toEqual(["HEADER_CRC_MISMATCH", "FILE_CRC_MISMATCH"]);
    expect(result.summary.repairedRecordCount).toBe(15);
    expect(result.summary.recoveryRatePct).toBe(100);

    const verification = verifyRepairedFitBinary(result.bytes);
    expect(verification.integrityPassed).toBe(true);
    expect(verification.headerCrcValid).toBe(true);
    expect(verification.fileCrcValid).toBe(true);
    expect(verification.decodeErrorCount).toBe(0);
  });

  it("synthesizes missing session & activity summaries with totalTimerTime <= totalElapsedTime across pauses", () => {
    const startMs = Date.UTC(2026, 4, 15, 6, 30, 0);
    // 10 records, then a 120-second pause, then 10 more records
    const records: RecordMesg[] = [
      ...Array.from({ length: 10 }, (_, i) => ({
        timestamp: new Date(startMs + i * 1000),
        distance: i * 4,
        heartRate: 140,
        power: 200,
      })),
      ...Array.from({ length: 10 }, (_, i) => ({
        timestamp: new Date(startMs + 130_000 + i * 1000),
        distance: 40 + i * 4,
        heartRate: 160,
        power: 260,
      })),
    ];

    const buf = buildTestFit({
      records,
      includeSession: false,
      includeActivity: false,
    });

    const result = repairFitFile(
      "no-summary.fit",
      buf,
      DEFAULT_FIT_REPAIR_OPTIONS,
      Date.UTC(2026, 5, 1, 0, 0, 0),
    );

    expect(result.summary.totalElapsedSeconds).toBe(139);
    expect(result.summary.totalTimerSeconds).toBe(18);
    expect(result.summary.totalTimerSeconds).toBeLessThanOrEqual(
      result.summary.totalElapsedSeconds,
    );
    expect(result.summary.avgHeartRate).toBe(150);
    expect(result.summary.maxHeartRate).toBe(160);
    expect(result.summary.avgPower).toBe(230);
    expect(result.summary.maxPower).toBe(260);

    const verification = verifyRepairedFitBinary(result.bytes);
    expect(verification.integrityPassed).toBe(true);
    expect(verification.sessionCount).toBe(1);
    expect(verification.activityCount).toBe(1);
    expect(
      Number(verification.session?.totalTimerTime),
    ).toBeLessThanOrEqual(Number(verification.session?.totalElapsedTime));
  });

  it("detects and removes pre-2000, future (> now + 24h), and retrograde timestamps", () => {
    const refNow = Date.UTC(2026, 5, 1, 12, 0, 0);
    const startMs = Date.UTC(2026, 4, 20, 7, 0, 0);
    const records: RecordMesg[] = [
      { timestamp: new Date(Date.UTC(1995, 0, 1, 0, 0, 0)), distance: 0, heartRate: 130 }, // pre-2000
      { timestamp: new Date(startMs), distance: 10, heartRate: 145 },
      { timestamp: new Date(startMs + 10_000), distance: 50, heartRate: 150 },
      { timestamp: new Date(startMs + 5_000), distance: 55, heartRate: 152 }, // retrograde jump
      { timestamp: new Date(startMs + 20_000), distance: 90, heartRate: 155 },
      { timestamp: new Date(refNow + 72 * 3600 * 1000), distance: 100, heartRate: 158 }, // future > +24h
    ];

    const buf = buildTestFit({ records });
    const parsed = inspectAndParseFitFile("bad-timestamps.fit", buf);

    const cleaned = repairParsedFit(
      parsed,
      {
        removeInvalidTimestamps: true,
        removeGpsSpikes: true,
        stripSensorSpikes: true,
      },
      refNow,
    );

    const tsIssue = cleaned.summary.issues.find(
      (i) => i.code === "INVALID_TIMESTAMPS",
    );
    expect(tsIssue).toBeDefined();
    expect(tsIssue?.count).toBe(3);
    expect(tsIssue?.fixed).toBe(true);
    expect(tsIssue?.details).toEqual({
      pre2000Count: 1,
      futureCount: 1,
      retrogradeCount: 1,
    });
    expect(cleaned.summary.removedTimestampRecords).toBe(3);
    expect(cleaned.summary.repairedRecordCount).toBe(3);

    const verification = verifyRepairedFitBinary(cleaned.bytes);
    expect(verification.integrityPassed).toBe(true);
    expect(verification.timestampsMonotonic).toBe(true);
    expect(verification.recordCount).toBe(3);

    // When toggle is OFF, records are kept and still produce a valid FIT binary
    const kept = repairParsedFit(
      parsed,
      {
        removeInvalidTimestamps: false,
        removeGpsSpikes: true,
        stripSensorSpikes: true,
      },
      refNow,
    );
    expect(kept.summary.repairedRecordCount).toBe(6);
    expect(
      kept.summary.issues.find((i) => i.code === "INVALID_TIMESTAMPS")?.fixed,
    ).toBe(false);
    expect(verifyRepairedFitBinary(kept.bytes).integrityPassed).toBe(true);
  });

  it("filters GPS teleport spikes (> 500 m jump) and strips extreme HR (> 240 bpm) & Power (> 2500 W) spikes", () => {
    const startMs = Date.UTC(2026, 4, 22, 8, 0, 0);
    const records: RecordMesg[] = [
      {
        timestamp: new Date(startMs),
        positionLat: semicircles(40.7829),
        positionLong: semicircles(-73.9654),
        distance: 0,
        heartRate: 145,
        power: 240,
      },
      {
        timestamp: new Date(startMs + 5_000),
        positionLat: semicircles(40.825), // ~4.7 km teleport spike
        positionLong: semicircles(-73.91),
        distance: 20,
        heartRate: 248, // HR spike > 240 bpm
        power: 245,
      },
      {
        timestamp: new Date(startMs + 10_000),
        positionLat: semicircles(40.7832), // back on track (~33 m from start)
        positionLong: semicircles(-73.9652),
        distance: 40,
        heartRate: 150,
        power: 3450, // Power spike > 2500 W
      },
      {
        timestamp: new Date(startMs + 15_000),
        positionLat: semicircles(40.7835),
        positionLong: semicircles(-73.965),
        distance: 60,
        heartRate: 152,
        power: 255,
      },
    ];

    const buf = buildTestFit({ records });
    const parsed = inspectAndParseFitFile("spikes.fit", buf);

    const cleaned = repairParsedFit(
      parsed,
      DEFAULT_FIT_REPAIR_OPTIONS,
      Date.UTC(2026, 5, 1, 0, 0, 0),
    );

    expect(cleaned.summary.cleanedGpsSpikes).toBe(1);
    expect(cleaned.summary.cleanedHrSpikes).toBe(1);
    expect(cleaned.summary.cleanedPowerSpikes).toBe(1);
    expect(cleaned.summary.maxHeartRate).toBe(152);
    expect(cleaned.summary.maxPower).toBe(255);
    expect(cleaned.summary.repairedRecordCount).toBe(4);

    const verification = verifyRepairedFitBinary(cleaned.bytes);
    expect(verification.integrityPassed).toBe(true);
    expect(verification.decodeErrorCount).toBe(0);
    // Record index 1 had its GPS and HR stripped, while record index 2 had power stripped
    expect(verification.records[1]?.positionLat).toBeUndefined();
    expect(verification.records[1]?.heartRate).toBeUndefined();
    expect(verification.records[2]?.power).toBeUndefined();
    expect(verification.records[2]?.positionLat).toBeDefined();

    // Toggling sensor spike filter OFF preserves the raw spikes and marks issue unfixed
    const unstripped = repairParsedFit(
      parsed,
      {
        removeInvalidTimestamps: true,
        removeGpsSpikes: false,
        stripSensorSpikes: false,
      },
      Date.UTC(2026, 5, 1, 0, 0, 0),
    );
    expect(unstripped.summary.maxHeartRate).toBe(248);
    expect(unstripped.summary.maxPower).toBe(3450);
    expect(
      unstripped.summary.issues.find((i) => i.code === "GPS_SPIKES")?.fixed,
    ).toBe(false);
    expect(
      unstripped.summary.issues.find((i) => i.code === "SENSOR_SPIKES")?.fixed,
    ).toBe(false);
    expect(verifyRepairedFitBinary(unstripped.bytes).integrityPassed).toBe(true);
  });

  it("allows legitimate 60 s tunnel with 600 m displacement (10 m/s) without dropping subsequent trackpoints", () => {
    const startMs = Date.UTC(2026, 4, 23, 8, 0, 0);
    // ~0.0001 deg lat ≈ 11.1 m; ~0.0054 deg lat ≈ 600 m
    const baseLat = 47.3769;
    const baseLon = 8.5417;
    const preTunnel: RecordMesg[] = Array.from({ length: 5 }, (_, i) => ({
      timestamp: new Date(startMs + i * 5_000),
      positionLat: semicircles(baseLat + i * 0.00045), // ~50 m per 5 s (10 m/s)
      positionLong: semicircles(baseLon),
      distance: i * 50,
      heartRate: 152,
      power: 250,
    }));
    // 60-second GPS dropout through a tunnel, emerging 600 m further along the road (10 m/s)
    const tunnelExitLat = baseLat + 4 * 0.00045 + 0.0054;
    const tunnelExitMs = startMs + 4 * 5_000 + 60_000;
    const postTunnel: RecordMesg[] = Array.from({ length: 6 }, (_, i) => ({
      timestamp: new Date(tunnelExitMs + i * 5_000),
      positionLat: semicircles(tunnelExitLat + i * 0.00045),
      positionLong: semicircles(baseLon),
      distance: 800 + i * 50,
      heartRate: 156,
      power: 260,
    }));

    const buf = buildTestFit({ records: [...preTunnel, ...postTunnel] });
    const result = repairFitFile(
      "tunnel-ride.fit",
      buf,
      DEFAULT_FIT_REPAIR_OPTIONS,
      Date.UTC(2026, 5, 1, 0, 0, 0),
    );

    expect(result.summary.cleanedGpsSpikes).toBe(0);
    expect(
      result.summary.issues.find((i) => i.code === "GPS_SPIKES"),
    ).toBeUndefined();
    expect(result.summary.repairedRecordCount).toBe(11);

    const verification = verifyRepairedFitBinary(result.bytes);
    expect(verification.integrityPassed).toBe(true);
    expect(verification.records).toHaveLength(11);
    for (const rec of verification.records) {
      expect(rec.positionLat).toBeDefined();
      expect(rec.positionLong).toBeDefined();
    }
  });

  it("strips cold-start drifted point 0 (2 km off) and preserves all subsequent real GPS trackpoints", () => {
    const startMs = Date.UTC(2026, 4, 24, 7, 30, 0);
    const realBaseLat = 37.7749;
    const realBaseLon = -122.4194;
    // Point 0 is ~2.0 km north of the true start due to GPS cold-start drift
    const records: RecordMesg[] = [
      {
        timestamp: new Date(startMs),
        positionLat: semicircles(realBaseLat + 0.018),
        positionLong: semicircles(realBaseLon),
        distance: 0,
        heartRate: 135,
        power: 210,
      },
      ...Array.from({ length: 8 }, (_, i) => ({
        timestamp: new Date(startMs + (i + 1) * 5_000),
        positionLat: semicircles(realBaseLat + i * 0.00018), // ~20 m per 5 s
        positionLong: semicircles(realBaseLon + i * 0.00005),
        distance: (i + 1) * 20,
        heartRate: 145 + i,
        power: 230,
      })),
    ];

    const buf = buildTestFit({ records });
    const result = repairFitFile(
      "cold-start-drift.fit",
      buf,
      DEFAULT_FIT_REPAIR_OPTIONS,
      Date.UTC(2026, 5, 1, 0, 0, 0),
    );

    const gpsIssue = result.summary.issues.find((i) => i.code === "GPS_SPIKES");
    expect(gpsIssue).toBeDefined();
    expect(gpsIssue?.count).toBe(1);
    expect(gpsIssue?.fixed).toBe(true);
    expect(result.summary.cleanedGpsSpikes).toBe(1);
    expect(result.summary.repairedRecordCount).toBe(9);

    const verification = verifyRepairedFitBinary(result.bytes);
    expect(verification.integrityPassed).toBe(true);
    expect(verification.records).toHaveLength(9);
    // Point 0 GPS stripped, while non-GPS telemetry stays intact
    expect(verification.records[0]?.positionLat).toBeUndefined();
    expect(verification.records[0]?.positionLong).toBeUndefined();
    expect(verification.records[0]?.heartRate).toBe(135);
    // All subsequent real GPS trackpoints (1..8) remain intact
    for (let i = 1; i < verification.records.length; i += 1) {
      expect(verification.records[i]?.positionLat).toBeDefined();
      expect(verification.records[i]?.positionLong).toBeDefined();
    }
  });

  it("re-anchors mid-track when subsequent GPS points stay coherent after an abrupt jump instead of wiping the track", () => {
    const startMs = Date.UTC(2026, 4, 24, 9, 0, 0);
    const seg1Lat = 51.5074;
    const seg1Lon = -0.1278;
    // Abrupt ~1.5 km relocation in 5 s (e.g., auto-pause resume or drift recovery), followed by coherent points
    const seg2Lat = seg1Lat + 0.0135;
    const records: RecordMesg[] = [
      ...Array.from({ length: 4 }, (_, i) => ({
        timestamp: new Date(startMs + i * 5_000),
        positionLat: semicircles(seg1Lat + i * 0.00015),
        positionLong: semicircles(seg1Lon),
        distance: i * 16,
        heartRate: 148,
      })),
      ...Array.from({ length: 5 }, (_, i) => ({
        timestamp: new Date(startMs + (4 + i) * 5_000),
        positionLat: semicircles(seg2Lat + i * 0.00015),
        positionLong: semicircles(seg1Lon),
        distance: 64 + i * 16,
        heartRate: 152,
      })),
    ];

    const buf = buildTestFit({ records });
    const result = repairFitFile(
      "mid-track-reanchor.fit",
      buf,
      DEFAULT_FIT_REPAIR_OPTIONS,
      Date.UTC(2026, 5, 1, 0, 0, 0),
    );

    expect(result.summary.cleanedGpsSpikes).toBe(0);
    const verification = verifyRepairedFitBinary(result.bytes);
    expect(verification.integrityPassed).toBe(true);
    expect(verification.records).toHaveLength(9);
    for (const rec of verification.records) {
      expect(rec.positionLat).toBeDefined();
      expect(rec.positionLong).toBeDefined();
    }
  });

  it("handles 12-byte legacy FIT headers cleanly", () => {
    const startMs = Date.UTC(2026, 4, 25, 8, 0, 0);
    const records: RecordMesg[] = Array.from({ length: 6 }, (_, i) => ({
      timestamp: new Date(startMs + i * 1000),
      distance: i * 5,
      heartRate: 140 + i,
    }));
    const standard = new Uint8Array(buildTestFit({ records }));
    // Convert 14-byte header to 12-byte header (drop bytes 12..13, set headerSize=12, recompute file CRC)
    const legacy = new Uint8Array(standard.length - 2);
    legacy.set(standard.subarray(0, 12), 0);
    legacy[0] = 12;
    legacy.set(standard.subarray(14), 12);
    const dataSize = new DataView(legacy.buffer).getUint32(4, true);
    const crc = CrcCalculator.calculateCRC(legacy, 0, 12 + dataSize);
    new DataView(legacy.buffer).setUint16(12 + dataSize, crc, true);

    const result = repairFitFile(
      "legacy-12byte.fit",
      toArrayBuffer(legacy),
      DEFAULT_FIT_REPAIR_OPTIONS,
      Date.UTC(2026, 5, 1, 0, 0, 0),
    );

    expect(result.summary.issues).toHaveLength(0);
    expect(result.summary.repairedRecordCount).toBe(6);
    const verification = verifyRepairedFitBinary(result.bytes);
    expect(verification.headerSize).toBe(14);
    expect(verification.integrityPassed).toBe(true);
  });
});
