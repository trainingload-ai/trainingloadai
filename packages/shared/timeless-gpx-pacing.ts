export const DEFAULT_FLAT_PACE_SEC_PER_KM = 360; // 6:00 /km
export const MIN_FLAT_PACE_SEC_PER_KM = 150; // 2:30 /km
export const MAX_FLAT_PACE_SEC_PER_KM = 1200; // 20:00 /km
export const KM_PER_MILE = 1.609344;

const EARTH_RADIUS_M = 6_371_000;
const FIT_EPOCH_MS = Date.UTC(1989, 11, 31);
const FIT_ABSOLUTE_TIMESTAMP_MIN_MS = FIT_EPOCH_MS + 0x10000000 * 1000;
const FIT_INVALID_TIMESTAMP_MS = FIT_EPOCH_MS + 0xffffffff * 1000;

export type PaceUnit = "km" | "mi";

export interface TimelineSourcePoint {
  lat: number;
  lon: number;
  altitude?: number;
}

export interface SynthesizedTimelinePoint {
  timestamp: Date;
  timestampMs: number;
  distanceMeters: number;
  speedMps: number;
  grade: number;
}

export interface SynthesizedTrackTimeline {
  points: SynthesizedTimelinePoint[];
  startTime: Date;
  endTime: Date;
  totalDistanceMeters: number;
  totalElapsedSeconds: number;
  avgSpeedMps: number;
  maxSpeedMps: number;
  totalAscentMeters: number;
  totalDescentMeters: number;
  hasElevation: boolean;
  flatPaceSecPerKm: number;
}

export interface TrackTimestampAnalysis {
  totalPoints: number;
  validCount: number;
  missingCount: number;
  outOfFitRangeCount: number;
  isNonDecreasing: boolean;
  hasPositiveDuration: boolean;
  needsSyntheticTimestamps: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function clampFlatPaceSecPerKm(paceSecPerKm?: number): number {
  if (typeof paceSecPerKm !== "number" || !Number.isFinite(paceSecPerKm)) {
    return DEFAULT_FLAT_PACE_SEC_PER_KM;
  }
  return Math.round(
    clamp(paceSecPerKm, MIN_FLAT_PACE_SEC_PER_KM, MAX_FLAT_PACE_SEC_PER_KM),
  );
}

export function isValidFlatPaceSecPerKm(paceSecPerKm: number): boolean {
  return (
    Number.isFinite(paceSecPerKm) &&
    paceSecPerKm >= MIN_FLAT_PACE_SEC_PER_KM &&
    paceSecPerKm <= MAX_FLAT_PACE_SEC_PER_KM
  );
}

export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = Math.PI / 180;
  const p1 = lat1 * toRad;
  const p2 = lat2 * toRad;
  const dp = (lat2 - lat1) * toRad;
  const dl = (lon2 - lon1) * toRad;
  const sinDp = Math.sin(dp / 2);
  const sinDl = Math.sin(dl / 2);
  const a = clamp(
    sinDp * sinDp + Math.cos(p1) * Math.cos(p2) * sinDl * sinDl,
    0,
    1,
  );
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Estimates realistic running speed (m/s) for a terrain grade from a target flat pace.
 * Uses a smooth grade-adjusted pace curve: slower uphill, moderately faster on gentle
 * descents (-5% to -10%), and progressively slower on steep technical descents.
 */
export function computeGradeAdjustedSpeedMps(
  grade: number,
  flatPaceSecPerKm: number = DEFAULT_FLAT_PACE_SEC_PER_KM,
): number {
  const clampedPace = clampFlatPaceSecPerKm(flatPaceSecPerKm);
  const flatSpeedMps = 1000 / clampedPace;
  const g = clamp(Number.isFinite(grade) ? grade : 0, -0.45, 0.45);

  const costFactor =
    g >= 0
      ? 1 + 4.2 * g + 6.5 * g * g
      : 1 - 1.8 * -g + 11.5 * g * g;

  const minSpeed = Math.max(0.35, flatSpeedMps * 0.22);
  const maxSpeed = Math.min(flatSpeedMps * 1.15, 7.5);
  return clamp(flatSpeedMps / Math.max(0.5, costFactor), minSpeed, maxSpeed);
}

function toTimestampMs(value: number | Date | string | null | undefined): number | null {
  if (value == null) return null;
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  const ms = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

export function isTimestampInFitRangeMs(timestampMs: number): boolean {
  return (
    Number.isFinite(timestampMs) &&
    timestampMs >= FIT_ABSOLUTE_TIMESTAMP_MIN_MS &&
    timestampMs < FIT_INVALID_TIMESTAMP_MS
  );
}

/**
 * Determines whether a GPS track needs synthetic timestamps.
 * - Preserves normal recorded tracks with complete, ordered, FIT-range timestamps.
 * - Preserves out-of-FIT-range errors when every point has an explicit parseable timestamp.
 * - Flags timeless routes, partial timestamps, corrupt/unparseable timestamps,
 *   backwards timestamps, or flat zero-duration multi-point tracks for synthesis.
 */
export function analyzeTrackTimestamps(
  timestamps: ReadonlyArray<number | Date | string | null | undefined>,
): TrackTimestampAnalysis {
  const totalPoints = timestamps.length;
  if (totalPoints === 0) {
    return {
      totalPoints: 0,
      validCount: 0,
      missingCount: 0,
      outOfFitRangeCount: 0,
      isNonDecreasing: true,
      hasPositiveDuration: false,
      needsSyntheticTimestamps: false,
    };
  }

  let validCount = 0;
  let missingCount = 0;
  let outOfFitRangeCount = 0;
  let isNonDecreasing = true;
  let prevMs: number | null = null;
  let firstMs: number | null = null;
  let lastMs: number | null = null;

  for (const raw of timestamps) {
    const ms = toTimestampMs(raw);
    if (ms === null) {
      missingCount += 1;
      continue;
    }
    validCount += 1;
    if (!isTimestampInFitRangeMs(ms)) {
      outOfFitRangeCount += 1;
    }
    if (firstMs === null) firstMs = ms;
    if (prevMs !== null && ms < prevMs) {
      isNonDecreasing = false;
    }
    prevMs = ms;
    lastMs = ms;
  }

  const hasPositiveDuration =
    totalPoints <= 1 ||
    (firstMs !== null && lastMs !== null && lastMs - firstMs >= 1000);

  // If every point has an explicit parseable timestamp, keep FIT-range errors explicit
  // rather than silently rewriting historical dates.
  const hasExplicitOutOfRangeOnly =
    missingCount === 0 && outOfFitRangeCount > 0;

  const needsSyntheticTimestamps =
    !hasExplicitOutOfRangeOnly &&
    (missingCount > 0 ||
      (totalPoints > 1 && (!isNonDecreasing || !hasPositiveDuration)));

  return {
    totalPoints,
    validCount,
    missingCount,
    outOfFitRangeCount,
    isNonDecreasing,
    hasPositiveDuration,
    needsSyntheticTimestamps,
  };
}

export function defaultSyntheticStartTime(now: Date = new Date()): Date {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const day = now.getUTCDate();
  const candidate = Date.UTC(year, month, day, 8, 0, 0);
  if (isTimestampInFitRangeMs(candidate)) {
    return new Date(candidate);
  }
  return new Date(Date.UTC(2026, 0, 1, 8, 0, 0));
}

export function synthesizeTrackTimeline(
  sourcePoints: ReadonlyArray<TimelineSourcePoint>,
  options: {
    flatPaceSecPerKm?: number;
    startTime?: Date;
  } = {},
): SynthesizedTrackTimeline {
  const flatPaceSecPerKm = clampFlatPaceSecPerKm(options.flatPaceSecPerKm);
  const flatSpeedMps = 1000 / flatPaceSecPerKm;
  const rawStart = options.startTime ?? defaultSyntheticStartTime();
  const startSec = Math.floor(
    (isTimestampInFitRangeMs(rawStart.getTime())
      ? rawStart.getTime()
      : Date.UTC(2026, 0, 1, 8, 0, 0)) / 1000,
  );
  const startTime = new Date(startSec * 1000);

  if (sourcePoints.length === 0) {
    return {
      points: [],
      startTime,
      endTime: startTime,
      totalDistanceMeters: 0,
      totalElapsedSeconds: 0,
      avgSpeedMps: flatSpeedMps,
      maxSpeedMps: flatSpeedMps,
      totalAscentMeters: 0,
      totalDescentMeters: 0,
      hasElevation: false,
      flatPaceSecPerKm,
    };
  }

  let cumDistanceMeters = 0;
  let cumTimeSeconds = 0;
  let totalAscentMeters = 0;
  let totalDescentMeters = 0;
  let hasElevation = false;
  let prevTsSec = startSec;
  let prevAltitude: number | undefined;
  let maxSpeedMps = 0;

  const points: SynthesizedTimelinePoint[] = new Array(sourcePoints.length);

  for (let i = 0; i < sourcePoints.length; i += 1) {
    const pt = sourcePoints[i]!;
    const currentAlt =
      typeof pt.altitude === "number" && Number.isFinite(pt.altitude)
        ? pt.altitude
        : undefined;
    if (currentAlt !== undefined) {
      hasElevation = true;
    }

    if (i === 0) {
      prevAltitude = currentAlt;
      points[0] = {
        timestamp: startTime,
        timestampMs: startSec * 1000,
        distanceMeters: 0,
        speedMps: Math.round(flatSpeedMps * 1000) / 1000,
        grade: 0,
      };
      continue;
    }

    const prev = sourcePoints[i - 1]!;
    const segmentDistance = haversineMeters(prev.lat, prev.lon, pt.lat, pt.lon);
    let deltaEle = 0;
    if (currentAlt !== undefined && prevAltitude !== undefined) {
      deltaEle = currentAlt - prevAltitude;
      if (deltaEle > 0) {
        totalAscentMeters += deltaEle;
      } else if (deltaEle < 0) {
        totalDescentMeters += -deltaEle;
      }
    }
    if (currentAlt !== undefined) {
      prevAltitude = currentAlt;
    }

    const grade =
      segmentDistance >= 3
        ? clamp(deltaEle / segmentDistance, -0.45, 0.45)
        : 0;
    const targetSpeed = computeGradeAdjustedSpeedMps(grade, flatPaceSecPerKm);
    const idealDt = segmentDistance > 0.05 ? segmentDistance / targetSpeed : 1;
    cumDistanceMeters += segmentDistance;
    cumTimeSeconds += idealDt;

    // Guarantee strictly monotonic 1-second FIT timestamps.
    const tsSec = Math.max(prevTsSec + 1, startSec + Math.round(cumTimeSeconds));
    const actualDt = tsSec - prevTsSec;
    prevTsSec = tsSec;

    const recordSpeedMps =
      segmentDistance > 0.05
        ? clamp(
            segmentDistance / actualDt,
            0.1,
            Math.min(flatSpeedMps * 1.25, 8.5),
          )
        : 0;
    if (recordSpeedMps > maxSpeedMps) {
      maxSpeedMps = recordSpeedMps;
    }

    points[i] = {
      timestamp: new Date(tsSec * 1000),
      timestampMs: tsSec * 1000,
      distanceMeters: Math.round(cumDistanceMeters * 100) / 100,
      speedMps: Math.round(recordSpeedMps * 1000) / 1000,
      grade,
    };
  }

  // Align point 0 speed with the first real movement segment when available.
  if (points.length > 1 && points[1]!.speedMps > 0) {
    points[0]!.speedMps = points[1]!.speedMps;
  }

  const endTime = points[points.length - 1]!.timestamp;
  const totalElapsedSeconds = Math.max(0, prevTsSec - startSec);
  const roundedDistance = Math.round(cumDistanceMeters * 100) / 100;
  const avgSpeedMps =
    totalElapsedSeconds > 0
      ? Math.round((roundedDistance / totalElapsedSeconds) * 1000) / 1000
      : Math.round(flatSpeedMps * 1000) / 1000;
  const finalMaxSpeedMps =
    maxSpeedMps > 0
      ? Math.round(maxSpeedMps * 1000) / 1000
      : Math.round(avgSpeedMps * 1000) / 1000;

  return {
    points,
    startTime,
    endTime,
    totalDistanceMeters: roundedDistance,
    totalElapsedSeconds,
    avgSpeedMps,
    maxSpeedMps: finalMaxSpeedMps,
    totalAscentMeters: Math.round(totalAscentMeters),
    totalDescentMeters: Math.round(totalDescentMeters),
    hasElevation,
    flatPaceSecPerKm,
  };
}

export function kmPaceToMilePace(secPerKm: number): number {
  return Math.round(secPerKm * KM_PER_MILE);
}

export function milePaceToKmPace(secPerMile: number): number {
  return Math.round(secPerMile / KM_PER_MILE);
}

export function formatPaceClock(secondsPerUnit: number): string {
  if (!Number.isFinite(secondsPerUnit) || secondsPerUnit <= 0) {
    return "6:00";
  }
  const rounded = Math.round(secondsPerUnit);
  const minutes = Math.floor(rounded / 60);
  const seconds = rounded % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function parsePaceClock(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^(\d{1,2})(?::(\d{1,2}))?$/);
  if (!match) return null;
  const minutes = Number.parseInt(match[1]!, 10);
  const seconds = match[2] !== undefined ? Number.parseInt(match[2], 10) : 0;
  if (!Number.isFinite(minutes) || !Number.isFinite(seconds) || seconds >= 60) {
    return null;
  }
  const total = minutes * 60 + seconds;
  return total > 0 ? total : null;
}

export interface FitActivityRecordInput {
  timestamp: Date;
  lat: number;
  lon: number;
  distanceMeters: number;
  speedMps: number;
  altitudeMeters?: number;
  heartRate?: number;
  cadence?: number;
  power?: number;
  temperature?: number;
}

export interface EncodeSynthesizedActivityFitInput {
  records: ReadonlyArray<FitActivityRecordInput>;
  timeline: SynthesizedTrackTimeline;
  sport?: string;
  subSport?: string;
}

const FIT_CRC_TABLE = [
  0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401,
  0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400,
] as const;

const FIT_TYPE_ENUM = 0x00;
const FIT_TYPE_SINT8 = 0x01;
const FIT_TYPE_UINT8 = 0x02;
const FIT_TYPE_UINT16 = 0x84;
const FIT_TYPE_SINT32 = 0x85;
const FIT_TYPE_UINT32 = 0x86;

const FIT_INVALID_SINT8 = 0x7f;
const FIT_INVALID_UINT8 = 0xff;
const FIT_INVALID_UINT16 = 0xffff;
const FIT_INVALID_UINT32 = 0xffffffff;

const SEMICIRCLE_SCALE = 2 ** 31 / 180;
const FIT_UINT16_MAX = 65_534;

type FitFieldDef = readonly [num: number, size: number, baseType: number];

function computeFitCrc16(bytes: Uint8Array, start = 0, end = bytes.length): number {
  let crc = 0;
  for (let i = start; i < end; i += 1) {
    const byte = bytes[i]!;
    let tmp = FIT_CRC_TABLE[crc & 0x0f]!;
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ FIT_CRC_TABLE[byte & 0x0f]!;
    tmp = FIT_CRC_TABLE[crc & 0x0f]!;
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ FIT_CRC_TABLE[(byte >> 4) & 0x0f]!;
  }
  return crc;
}

function toFitTimestampSec(date: Date): number {
  return Math.max(0, Math.round((date.getTime() - FIT_EPOCH_MS) / 1000));
}

function toSemicircles(degrees: number): number {
  return Math.round(degrees * SEMICIRCLE_SCALE);
}

function resolveFitSportEnum(rawSport?: string): { sport: number; subSport: number } {
  const normalized = rawSport?.trim().toLowerCase() ?? "";
  if (normalized.includes("trail")) return { sport: 1, subSport: 3 };
  if (normalized.includes("run")) return { sport: 1, subSport: 0 };
  if (normalized.includes("cycl") || normalized.includes("bik")) {
    return { sport: 2, subSport: 0 };
  }
  if (normalized.includes("swim")) return { sport: 5, subSport: 0 };
  if (normalized.includes("walk")) return { sport: 11, subSport: 0 };
  if (normalized.includes("hik")) return { sport: 17, subSport: 0 };
  return { sport: 1, subSport: 0 };
}

class BinaryWriter {
  private buffer: Uint8Array;
  private view: DataView;
  private offset = 0;

  constructor(initialCapacity: number) {
    this.buffer = new Uint8Array(Math.max(256, initialCapacity));
    this.view = new DataView(this.buffer.buffer);
  }

  private ensure(extraBytes: number) {
    const needed = this.offset + extraBytes;
    if (needed <= this.buffer.length) return;
    let nextSize = this.buffer.length * 2;
    while (nextSize < needed) nextSize *= 2;
    const next = new Uint8Array(nextSize);
    next.set(this.buffer.subarray(0, this.offset));
    this.buffer = next;
    this.view = new DataView(this.buffer.buffer);
  }

  u8(value: number) {
    this.ensure(1);
    this.view.setUint8(this.offset, value & 0xff);
    this.offset += 1;
  }

  i8(value: number) {
    this.ensure(1);
    this.view.setInt8(this.offset, value);
    this.offset += 1;
  }

  u16(value: number) {
    this.ensure(2);
    this.view.setUint16(this.offset, value >>> 0, true);
    this.offset += 2;
  }

  i32(value: number) {
    this.ensure(4);
    this.view.setInt32(this.offset, value | 0, true);
    this.offset += 4;
  }

  u32(value: number) {
    this.ensure(4);
    this.view.setUint32(this.offset, value >>> 0, true);
    this.offset += 4;
  }

  writeDef(localNum: number, globalNum: number, fields: ReadonlyArray<FitFieldDef>) {
    this.u8(0x40 | (localNum & 0x0f));
    this.u8(0); // reserved
    this.u8(0); // little-endian
    this.u16(globalNum);
    this.u8(fields.length);
    for (const [num, size, baseType] of fields) {
      this.u8(num);
      this.u8(size);
      this.u8(baseType);
    }
  }

  toUint8Array(): Uint8Array {
    return this.buffer.subarray(0, this.offset);
  }
}

/**
 * Encodes a spec-compliant Garmin FIT activity binary (14-byte header + CRC,
 * file_id, timer start/stop events, record messages with enhanced_altitude #78
 * and enhanced_speed #73, lap, session, activity, and trailing file CRC).
 * Works identically in browsers, Node.js, Vitest, and CJS Jest with zero dependencies.
 */
export function encodeSynthesizedActivityFit(
  input: EncodeSynthesizedActivityFitInput,
): Uint8Array {
  const { records, timeline } = input;
  if (records.length === 0) {
    throw new Error("Cannot encode FIT activity without records");
  }

  const startTs = toFitTimestampSec(timeline.startTime);
  const endTs = toFitTimestampSec(timeline.endTime);
  const elapsedMs = Math.round(timeline.totalElapsedSeconds * 1000);
  const totalDistanceCm = Math.round(timeline.totalDistanceMeters * 100);
  const avgSpeedMmps = Math.round(timeline.avgSpeedMps * 1000);
  const maxSpeedMmps = Math.round(timeline.maxSpeedMps * 1000);

  const resolved = resolveFitSportEnum(input.sport);
  const subSportEnum =
    input.subSport === "trail" ? 3 : resolved.subSport;

  const hasAlt = records.some(
    (r) => typeof r.altitudeMeters === "number" && Number.isFinite(r.altitudeMeters),
  );
  const hasHr = records.some(
    (r) => typeof r.heartRate === "number" && Number.isFinite(r.heartRate),
  );
  const hasCad = records.some(
    (r) => typeof r.cadence === "number" && Number.isFinite(r.cadence),
  );
  const hasPower = records.some(
    (r) => typeof r.power === "number" && Number.isFinite(r.power),
  );
  const hasTemp = records.some(
    (r) => typeof r.temperature === "number" && Number.isFinite(r.temperature),
  );

  const body = new BinaryWriter(512 + records.length * 36);

  // Local 0: file_id (global 0)
  body.writeDef(0, 0, [
    [0, 1, FIT_TYPE_ENUM],   // type
    [1, 2, FIT_TYPE_UINT16], // manufacturer
    [2, 2, FIT_TYPE_UINT16], // product
    [4, 4, FIT_TYPE_UINT32], // time_created
  ]);
  body.u8(0);
  body.u8(4);   // activity
  body.u16(255); // development
  body.u16(0);
  body.u32(startTs);

  // Local 1: event (global 21) — timer start
  body.writeDef(1, 21, [
    [253, 4, FIT_TYPE_UINT32], // timestamp
    [0, 1, FIT_TYPE_ENUM],     // event
    [1, 1, FIT_TYPE_ENUM],     // event_type
    [4, 1, FIT_TYPE_UINT8],    // event_group
  ]);
  body.u8(1);
  body.u32(startTs);
  body.u8(0); // timer
  body.u8(0); // start
  body.u8(0);

  // Local 2: record (global 20)
  const recordFields: FitFieldDef[] = [
    [253, 4, FIT_TYPE_UINT32], // timestamp
    [0, 4, FIT_TYPE_SINT32],   // position_lat
    [1, 4, FIT_TYPE_SINT32],   // position_long
    [5, 4, FIT_TYPE_UINT32],   // distance (m * 100)
    [73, 4, FIT_TYPE_UINT32],  // enhanced_speed (m/s * 1000)
  ];
  if (hasAlt) recordFields.push([78, 4, FIT_TYPE_UINT32]); // enhanced_altitude ((m + 500) * 5)
  if (hasHr) recordFields.push([3, 1, FIT_TYPE_UINT8]);    // heart_rate
  if (hasCad) recordFields.push([4, 1, FIT_TYPE_UINT8]);   // cadence
  if (hasPower) recordFields.push([7, 2, FIT_TYPE_UINT16]); // power
  if (hasTemp) recordFields.push([13, 1, FIT_TYPE_SINT8]);  // temperature

  body.writeDef(2, 20, recordFields);

  for (const r of records) {
    body.u8(2);
    body.u32(toFitTimestampSec(r.timestamp));
    body.i32(toSemicircles(r.lat));
    body.i32(toSemicircles(r.lon));
    body.u32(Math.max(0, Math.round(r.distanceMeters * 100)));
    body.u32(Math.max(0, Math.round(r.speedMps * 1000)));
    if (hasAlt) {
      if (typeof r.altitudeMeters === "number" && Number.isFinite(r.altitudeMeters)) {
        body.u32(Math.max(0, Math.round((r.altitudeMeters + 500) * 5)));
      } else {
        body.u32(FIT_INVALID_UINT32);
      }
    }
    if (hasHr) {
      body.u8(
        typeof r.heartRate === "number" && Number.isFinite(r.heartRate)
          ? clamp(Math.round(r.heartRate), 0, 254)
          : FIT_INVALID_UINT8,
      );
    }
    if (hasCad) {
      body.u8(
        typeof r.cadence === "number" && Number.isFinite(r.cadence)
          ? clamp(Math.round(r.cadence), 0, 254)
          : FIT_INVALID_UINT8,
      );
    }
    if (hasPower) {
      body.u16(
        typeof r.power === "number" && Number.isFinite(r.power)
          ? clamp(Math.round(r.power), 0, FIT_UINT16_MAX)
          : FIT_INVALID_UINT16,
      );
    }
    if (hasTemp) {
      body.i8(
        typeof r.temperature === "number" && Number.isFinite(r.temperature)
          ? clamp(Math.round(r.temperature), -127, 126)
          : FIT_INVALID_SINT8,
      );
    }
  }

  // Event — timer stopAll
  body.u8(1);
  body.u32(endTs);
  body.u8(0); // timer
  body.u8(4); // stopAll
  body.u8(0);

  const first = records[0]!;
  const last = records[records.length - 1]!;
  const ascentU16 = Math.min(FIT_UINT16_MAX, Math.max(0, Math.round(timeline.totalAscentMeters)));
  const descentU16 = Math.min(FIT_UINT16_MAX, Math.max(0, Math.round(timeline.totalDescentMeters)));

  // Local 3: lap (global 19)
  const lapFields: FitFieldDef[] = [
    [254, 2, FIT_TYPE_UINT16], // message_index
    [253, 4, FIT_TYPE_UINT32], // timestamp
    [0, 1, FIT_TYPE_ENUM],     // event
    [1, 1, FIT_TYPE_ENUM],     // event_type
    [2, 4, FIT_TYPE_UINT32],   // start_time
    [3, 4, FIT_TYPE_SINT32],   // start_position_lat
    [4, 4, FIT_TYPE_SINT32],   // start_position_long
    [5, 4, FIT_TYPE_SINT32],   // end_position_lat
    [6, 4, FIT_TYPE_SINT32],   // end_position_long
    [7, 4, FIT_TYPE_UINT32],   // total_elapsed_time
    [8, 4, FIT_TYPE_UINT32],   // total_timer_time
    [9, 4, FIT_TYPE_UINT32],   // total_distance
    [25, 1, FIT_TYPE_ENUM],    // sport
    [39, 1, FIT_TYPE_ENUM],    // sub_sport
    [110, 4, FIT_TYPE_UINT32], // enhanced_avg_speed
    [111, 4, FIT_TYPE_UINT32], // enhanced_max_speed
  ];
  if (hasAlt) {
    lapFields.push([21, 2, FIT_TYPE_UINT16]); // total_ascent
    lapFields.push([22, 2, FIT_TYPE_UINT16]); // total_descent
  }
  body.writeDef(3, 19, lapFields);
  body.u8(3);
  body.u16(0);
  body.u32(endTs);
  body.u8(9); // lap
  body.u8(1); // stop
  body.u32(startTs);
  body.i32(toSemicircles(first.lat));
  body.i32(toSemicircles(first.lon));
  body.i32(toSemicircles(last.lat));
  body.i32(toSemicircles(last.lon));
  body.u32(elapsedMs);
  body.u32(elapsedMs);
  body.u32(totalDistanceCm);
  body.u8(resolved.sport);
  body.u8(subSportEnum);
  body.u32(avgSpeedMmps);
  body.u32(maxSpeedMmps);
  if (hasAlt) {
    body.u16(ascentU16);
    body.u16(descentU16);
  }

  // Local 4: session (global 18)
  const sessionFields: FitFieldDef[] = [
    [254, 2, FIT_TYPE_UINT16], // message_index
    [253, 4, FIT_TYPE_UINT32], // timestamp
    [0, 1, FIT_TYPE_ENUM],     // event
    [1, 1, FIT_TYPE_ENUM],     // event_type
    [2, 4, FIT_TYPE_UINT32],   // start_time
    [3, 4, FIT_TYPE_SINT32],   // start_position_lat
    [4, 4, FIT_TYPE_SINT32],   // start_position_long
    [5, 1, FIT_TYPE_ENUM],     // sport
    [6, 1, FIT_TYPE_ENUM],     // sub_sport
    [7, 4, FIT_TYPE_UINT32],   // total_elapsed_time
    [8, 4, FIT_TYPE_UINT32],   // total_timer_time
    [9, 4, FIT_TYPE_UINT32],   // total_distance
    [25, 2, FIT_TYPE_UINT16],  // first_lap_index
    [26, 2, FIT_TYPE_UINT16],  // num_laps
    [28, 1, FIT_TYPE_ENUM],    // trigger
    [124, 4, FIT_TYPE_UINT32], // enhanced_avg_speed
    [125, 4, FIT_TYPE_UINT32], // enhanced_max_speed
  ];
  if (hasAlt) {
    sessionFields.push([22, 2, FIT_TYPE_UINT16]); // total_ascent
    sessionFields.push([23, 2, FIT_TYPE_UINT16]); // total_descent
  }
  body.writeDef(4, 18, sessionFields);
  body.u8(4);
  body.u16(0);
  body.u32(endTs);
  body.u8(8); // session
  body.u8(1); // stop
  body.u32(startTs);
  body.i32(toSemicircles(first.lat));
  body.i32(toSemicircles(first.lon));
  body.u8(resolved.sport);
  body.u8(subSportEnum);
  body.u32(elapsedMs);
  body.u32(elapsedMs);
  body.u32(totalDistanceCm);
  body.u16(0);
  body.u16(1);
  body.u8(0); // activityEnd
  body.u32(avgSpeedMmps);
  body.u32(maxSpeedMmps);
  if (hasAlt) {
    body.u16(ascentU16);
    body.u16(descentU16);
  }

  // Local 5: activity (global 34)
  body.writeDef(5, 34, [
    [253, 4, FIT_TYPE_UINT32], // timestamp
    [0, 4, FIT_TYPE_UINT32],   // total_timer_time
    [1, 2, FIT_TYPE_UINT16],   // num_sessions
    [2, 1, FIT_TYPE_ENUM],     // type
    [3, 1, FIT_TYPE_ENUM],     // event
    [4, 1, FIT_TYPE_ENUM],     // event_type
  ]);
  body.u8(5);
  body.u32(endTs);
  body.u32(elapsedMs);
  body.u16(1);
  body.u8(0);  // manual
  body.u8(26); // activity
  body.u8(1);  // stop

  const bodyBytes = body.toUint8Array();
  const full = new Uint8Array(14 + bodyBytes.length + 2);
  const headerView = new DataView(full.buffer);

  // 14-byte FIT header
  headerView.setUint8(0, 14);
  headerView.setUint8(1, 0x20); // protocol version 2.0
  headerView.setUint16(2, 21140, true); // profile version 21.140
  headerView.setUint32(4, bodyBytes.length, true);
  full[8] = 0x2e;  // '.'
  full[9] = 0x46;  // 'F'
  full[10] = 0x49; // 'I'
  full[11] = 0x54; // 'T'
  const headerCrc = computeFitCrc16(full, 0, 12);
  headerView.setUint16(12, headerCrc, true);

  full.set(bodyBytes, 14);
  const fileCrc = computeFitCrc16(full, 0, 14 + bodyBytes.length);
  headerView.setUint16(14 + bodyBytes.length, fileCrc, true);

  return full;
}
