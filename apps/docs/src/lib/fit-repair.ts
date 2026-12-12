import {
  CrcCalculator,
  Decoder,
  Encoder,
  Profile,
  Stream,
  type ActivityMesg,
  type EventMesg,
  type FileCreatorMesg,
  type FileIdMesg,
  type LapMesg,
  type RecordMesg,
  type SessionMesg,
  type SportMesg,
} from "@garmin/fitsdk";

export const FIT_REPAIR_PATH = "/fit-file-repair";
export const FIT_REPAIR_OG_IMAGE = "/og/fit-file-repair.png";

export const FIT_REPAIR_RELATED_ROUTES = [
  ["/combine-fit-files", "combineFitFiles"],
  ["/combine-gpx-files", "combineGpxFiles"],
  ["/fit-to-csv", "fitToCsv"],
  ["/fit-file-viewer", "fitFileViewer"],
  ["/tcx-to-fit", "tcxToFit"],
  ["/free-ai-workout-review", "freeAiWorkoutReview"],
  ["/tools", "tools"],
] as const;

export const MAX_FIT_REPAIR_FILE_BYTES = 25 * 1024 * 1024;
export const MIN_VALID_TIMESTAMP_MS = Date.UTC(2000, 0, 1, 0, 0, 0);
export const FIT_EPOCH_MS = Date.UTC(1989, 11, 31, 0, 0, 0);
export const FUTURE_TIMESTAMP_TOLERANCE_MS = 24 * 60 * 60 * 1000;
export const GPS_SPIKE_DISTANCE_METERS = 500;
export const GPS_SPIKE_SPEED_MPS = 100;
const GPS_LONG_JUMP_MAX_SPEED_MPS = 35;
export const MAX_VALID_HEART_RATE_BPM = 240;
export const MAX_VALID_POWER_WATTS = 2500;

export type FitRepairErrorCode =
  | "EMPTY_FILE"
  | "FILE_TOO_LARGE"
  | "NOT_FIT_FILE"
  | "NO_RECOVERABLE_DATA";

export class FitRepairError extends Error {
  readonly code: FitRepairErrorCode;

  constructor(code: FitRepairErrorCode) {
    super(code);
    this.name = "FitRepairError";
    this.code = code;
  }
}

export type FitDiagnosticIssueCode =
  | "HEADER_CRC_MISMATCH"
  | "FILE_CRC_MISMATCH"
  | "TRUNCATED_TAIL"
  | "MISSING_SESSION_SUMMARY"
  | "MISSING_ACTIVITY_SUMMARY"
  | "INVALID_TIMESTAMPS"
  | "GPS_SPIKES"
  | "SENSOR_SPIKES";

export type FitDiagnosticIssue = {
  code: FitDiagnosticIssueCode;
  severity: "critical" | "warning";
  count: number;
  fixed: boolean;
  details?: {
    hrSpikes?: number;
    powerSpikes?: number;
    declaredBytes?: number;
    actualBytes?: number;
    unclosedHeader?: boolean;
    pre2000Count?: number;
    futureCount?: number;
    retrogradeCount?: number;
  };
};

export type FitRepairOptions = {
  removeInvalidTimestamps: boolean;
  removeGpsSpikes: boolean;
  stripSensorSpikes: boolean;
};

export const DEFAULT_FIT_REPAIR_OPTIONS: FitRepairOptions = {
  removeInvalidTimestamps: true,
  removeGpsSpikes: true,
  stripSensorSpikes: true,
};

export type RawFitRecord = {
  timestampMs: number | null;
  positionLat?: number;
  positionLong?: number;
  distance?: number;
  enhancedAltitude?: number;
  enhancedSpeed?: number;
  heartRate?: number;
  cadence?: number;
  fractionalCadence?: number;
  power?: number;
  temperature?: number;
  grade?: number;
  calories?: number;
  verticalOscillation?: number;
  stanceTime?: number;
  stepLength?: number;
};

export type RawFitLap = {
  startTimeMs: number;
  timestampMs: number;
  totalElapsedTime?: number;
  totalTimerTime?: number;
  totalDistance?: number;
  avgHeartRate?: number;
  maxHeartRate?: number;
  avgPower?: number;
  maxPower?: number;
  enhancedAvgSpeed?: number;
  enhancedMaxSpeed?: number;
  avgCadence?: number;
  maxCadence?: number;
  totalAscent?: number;
  totalDescent?: number;
  totalCalories?: number;
  sport?: string;
  subSport?: string;
  startPositionLat?: number;
  startPositionLong?: number;
  endPositionLat?: number;
  endPositionLong?: number;
  lapTrigger?: string;
};

export type RawFitEvent = {
  timestampMs: number;
  event: string;
  eventType?: string;
  eventGroup?: number;
};

export type ParsedCorruptFit = {
  fileName: string;
  fileSize: number;
  headerSize: number;
  declaredDataSize: number;
  headerCrcValid: boolean;
  fileCrcValid: boolean;
  isTruncated: boolean;
  decoderErrorCount: number;
  hasSessionMessage: boolean;
  hasActivityMessage: boolean;
  sport: string;
  subSport: string | null;
  manufacturer: string | number | null;
  product: number | null;
  serialNumber: number | null;
  fileCreatedMs: number | null;
  sessionStartTimeMs: number | null;
  sessionEndTimeMs: number | null;
  sessionElapsedSeconds: number | null;
  sessionTimerSeconds: number | null;
  sessionDistanceMeters: number | null;
  sessionCalories: number | null;
  sessionAscent: number | null;
  sessionDescent: number | null;
  sessionAvgHeartRate: number | null;
  sessionMaxHeartRate: number | null;
  sessionAvgPower: number | null;
  sessionMaxPower: number | null;
  rawRecords: RawFitRecord[];
  rawLaps: RawFitLap[];
  rawEvents: RawFitEvent[];
};

export type RepairedFitSummary = {
  outputFileName: string;
  originalByteLength: number;
  repairedByteLength: number;
  sport: string;
  subSport: string | null;
  rawRecordCount: number;
  repairedRecordCount: number;
  removedTimestampRecords: number;
  cleanedGpsSpikes: number;
  cleanedHrSpikes: number;
  cleanedPowerSpikes: number;
  recoveryRatePct: number;
  lapCount: number;
  eventCount: number;
  startTimeMs: number;
  endTimeMs: number;
  totalElapsedSeconds: number;
  totalTimerSeconds: number;
  totalDistanceMeters: number;
  avgHeartRate: number | null;
  maxHeartRate: number | null;
  avgPower: number | null;
  maxPower: number | null;
  avgCadence: number | null;
  maxCadence: number | null;
  avgSpeedMps: number | null;
  maxSpeedMps: number | null;
  totalAscentMeters: number | null;
  totalDescentMeters: number | null;
  totalCalories: number | null;
  issues: FitDiagnosticIssue[];
  fixedIssueCount: number;
  totalIssueCount: number;
  headerCrcValid: boolean;
  fileCrcValid: boolean;
  integrityPassed: boolean;
};

export type RepairedFitResult = {
  bytes: Uint8Array;
  summary: RepairedFitSummary;
};

export type RepairedFitVerification = {
  isFit: boolean;
  headerSize: number;
  headerCrcValid: boolean;
  fileCrcValid: boolean;
  integrityPassed: boolean;
  decodeErrorCount: number;
  recordCount: number;
  lapCount: number;
  sessionCount: number;
  activityCount: number;
  eventCount: number;
  timestampsMonotonic: boolean;
  distancesNonDecreasing: boolean;
  session: Record<string, unknown> | null;
  activity: Record<string, unknown> | null;
  records: Record<string, unknown>[];
};

const SEMICIRCLE_TO_RAD = Math.PI / 2 ** 31;
const SEMICIRCLE_TO_DEG = 180 / 2 ** 31;
const EARTH_RADIUS_M = 6_371_000;
const ALTITUDE_NOISE_THRESHOLD_M = 0.5;
const PAUSE_GAP_THRESHOLD_MS = 30_000;

const PROFILE_TYPES = Profile.types as Record<
  string,
  Record<string, string | number>
>;

function isValidProfileEnum(typeName: string, value: unknown): value is string {
  if (typeof value !== "string") return false;
  const table = PROFILE_TYPES[typeName];
  if (!table) return false;
  return Object.values(table).includes(value);
}

function sanitizeSport(value: unknown): string {
  if (isValidProfileEnum("sport", value)) return value;
  return "generic";
}

function sanitizeSubSport(value: unknown): string | undefined {
  if (isValidProfileEnum("subSport", value)) return value;
  return undefined;
}

function sanitizeManufacturer(value: unknown): string | number {
  if (isValidProfileEnum("manufacturer", value)) return value;
  if (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 65534
  ) {
    return value;
  }
  return "development";
}

function sanitizeLapTrigger(value: unknown): string | undefined {
  if (isValidProfileEnum("lapTrigger", value)) return value;
  return undefined;
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function clampInt(
  value: unknown,
  min: number,
  max: number,
): number | undefined {
  const num = finiteNumber(value);
  if (num == null) return undefined;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function clampFloat(
  value: unknown,
  min: number,
  max: number,
): number | undefined {
  const num = finiteNumber(value);
  if (num == null) return undefined;
  return Math.max(min, Math.min(max, num));
}

function toTimestampMs(value: unknown): number | null {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    if (value >= 0 && value < 2_000_000_000) {
      return (value + 631_065_600) * 1000;
    }
    return value;
  }
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function haversineMeters(
  lat1Semi: number,
  lon1Semi: number,
  lat2Semi: number,
  lon2Semi: number,
): number {
  const lat1 = lat1Semi * SEMICIRCLE_TO_RAD;
  const lon1 = lon1Semi * SEMICIRCLE_TO_RAD;
  const lat2 = lat2Semi * SEMICIRCLE_TO_RAD;
  const lon2 = lon2Semi * SEMICIRCLE_TO_RAD;
  const dLat = lat2 - lat1;
  const dLon = lon2 - lon1;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  const dist = EARTH_RADIUS_M * c;
  return Number.isFinite(dist) && dist >= 0 ? dist : 0;
}

function isPlausibleCoordinate(latSemi: number, lonSemi: number): boolean {
  const latDeg = latSemi * SEMICIRCLE_TO_DEG;
  const lonDeg = lonSemi * SEMICIRCLE_TO_DEG;
  if (Math.abs(latDeg) > 90 || Math.abs(lonDeg) > 180) return false;
  if (latSemi === 0 && lonSemi === 0) return false;
  return true;
}

type GpsPointSample = {
  recordIndex: number;
  lat: number;
  lon: number;
  timestampMs: number;
};

function isSuspiciousGpsTransition(
  from: GpsPointSample,
  to: GpsPointSample,
): boolean {
  const jumpMeters = haversineMeters(from.lat, from.lon, to.lat, to.lon);
  const dtSec = Math.max(1, Math.abs(to.timestampMs - from.timestampMs) / 1000);
  const impliedSpeed = jumpMeters / dtSec;
  if (impliedSpeed > GPS_SPIKE_SPEED_MPS) {
    return true;
  }
  return (
    jumpMeters > GPS_SPIKE_DISTANCE_METERS &&
    impliedSpeed > GPS_LONG_JUMP_MAX_SPEED_MPS
  );
}

function isCoherentGpsTransition(
  from: GpsPointSample,
  to: GpsPointSample,
): boolean {
  return !isSuspiciousGpsTransition(from, to);
}

function detectGpsSpikeRecordIndices(records: CleanRecord[]): Set<number> {
  const spikeIndices = new Set<number>();
  const plausible: GpsPointSample[] = [];

  for (let i = 0; i < records.length; i += 1) {
    const rec = records[i];
    if (rec.positionLat == null || rec.positionLong == null) continue;
    if (!isPlausibleCoordinate(rec.positionLat, rec.positionLong)) {
      spikeIndices.add(i);
      continue;
    }
    plausible.push({
      recordIndex: i,
      lat: rec.positionLat,
      lon: rec.positionLong,
      timestampMs: rec.timestampMs,
    });
  }

  if (plausible.length < 2) {
    return spikeIndices;
  }

  // Initial anchor selection with lookahead to strip cold-start drifted first point(s)
  let anchorIdx = 0;
  while (anchorIdx + 1 < plausible.length) {
    const curr = plausible[anchorIdx];
    const next1 = plausible[anchorIdx + 1];
    if (isCoherentGpsTransition(curr, next1)) {
      break;
    }
    const next2 = plausible[anchorIdx + 2];
    if (!next2) {
      break;
    }
    if (isCoherentGpsTransition(curr, next2)) {
      break;
    }
    if (isCoherentGpsTransition(next1, next2)) {
      spikeIndices.add(curr.recordIndex);
      anchorIdx += 1;
      break;
    }
    spikeIndices.add(curr.recordIndex);
    anchorIdx += 1;
  }

  let anchor = plausible[anchorIdx];

  for (let i = anchorIdx + 1; i < plausible.length; i += 1) {
    const curr = plausible[i];
    if (isCoherentGpsTransition(anchor, curr)) {
      anchor = curr;
      continue;
    }

    const next1 = plausible[i + 1];
    const next2 = plausible[i + 2];

    // Isolated excursion: next point returns near the current anchor
    if (next1 && isCoherentGpsTransition(anchor, next1)) {
      spikeIndices.add(curr.recordIndex);
      continue;
    }

    // Subsequent point stays coherent with the candidate position
    if (next1 && isCoherentGpsTransition(curr, next1)) {
      // Guard against a 2-point excursion returning to anchor at next2
      if (
        next2 &&
        isCoherentGpsTransition(anchor, next2) &&
        !isCoherentGpsTransition(next1, next2)
      ) {
        spikeIndices.add(curr.recordIndex);
        continue;
      }
      // Track legitimately relocated (pause/tunnel/drift recovery): re-anchor
      anchor = curr;
      continue;
    }

    // Candidate is confirmed by next2 even if next1 is itself an isolated spike
    if (
      next2 &&
      isCoherentGpsTransition(curr, next2) &&
      !isCoherentGpsTransition(anchor, next2)
    ) {
      anchor = curr;
      continue;
    }

    // Unsupported isolated spike (including single-point tail spike)
    spikeIndices.add(curr.recordIndex);
  }

  return spikeIndices;
}

function hasFitHeaderSignature(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const headerSize = bytes[0];
  if (headerSize !== 12 && headerSize !== 14) return false;
  if (bytes.length < headerSize) return false;
  return (
    bytes[8] === 0x2e && // '.'
    bytes[9] === 0x46 && // 'F'
    bytes[10] === 0x49 && // 'I'
    bytes[11] === 0x54 // 'T'
  );
}

function normalizeRawRecord(raw: Record<string, unknown>): RawFitRecord {
  const timestampMs = toTimestampMs(raw.timestamp);
  const record: RawFitRecord = { timestampMs };

  const lat = clampInt(raw.positionLat, -2_147_483_647, 2_147_483_647);
  const lon = clampInt(raw.positionLong, -2_147_483_647, 2_147_483_647);
  if (lat != null && lon != null) {
    record.positionLat = lat;
    record.positionLong = lon;
  }

  const distance = clampFloat(raw.distance, 0, 42_949_672);
  if (distance != null) record.distance = distance;

  const altitude = clampFloat(
    raw.enhancedAltitude ?? raw.altitude,
    -500,
    10_000,
  );
  if (altitude != null) record.enhancedAltitude = altitude;

  const speed = clampFloat(raw.enhancedSpeed ?? raw.speed, 0, 200);
  if (speed != null) record.enhancedSpeed = speed;

  const heartRate = clampInt(raw.heartRate, 1, 254);
  if (heartRate != null) record.heartRate = heartRate;

  const cadence = clampInt(raw.cadence, 0, 254);
  if (cadence != null) record.cadence = cadence;

  const fractionalCadence = clampFloat(raw.fractionalCadence, 0, 0.99);
  if (fractionalCadence != null) record.fractionalCadence = fractionalCadence;

  const power = clampInt(raw.power, 0, 65534);
  if (power != null) record.power = power;

  const temperature = clampInt(raw.temperature, -127, 126);
  if (temperature != null) record.temperature = temperature;

  const grade = clampFloat(raw.grade, -100, 100);
  if (grade != null) record.grade = grade;

  const calories = clampInt(raw.calories, 0, 65534);
  if (calories != null) record.calories = calories;

  const verticalOscillation = clampFloat(raw.verticalOscillation, 0, 500);
  if (verticalOscillation != null) {
    record.verticalOscillation = verticalOscillation;
  }

  const stanceTime = clampFloat(raw.stanceTime, 0, 2000);
  if (stanceTime != null) record.stanceTime = stanceTime;

  const stepLength = clampFloat(raw.stepLength, 0, 5000);
  if (stepLength != null) record.stepLength = stepLength;

  return record;
}

function normalizeRawLap(raw: Record<string, unknown>): RawFitLap | null {
  const startTimeMs = toTimestampMs(raw.startTime ?? raw.timestamp);
  const timestampMs = toTimestampMs(raw.timestamp ?? raw.startTime);
  if (startTimeMs == null || timestampMs == null) return null;

  const lap: RawFitLap = {
    startTimeMs,
    timestampMs: Math.max(startTimeMs, timestampMs),
  };

  const elapsed = clampFloat(raw.totalElapsedTime, 0, 4_294_967);
  if (elapsed != null) lap.totalElapsedTime = elapsed;

  const timer = clampFloat(raw.totalTimerTime, 0, 4_294_967);
  if (timer != null) lap.totalTimerTime = timer;

  const distance = clampFloat(raw.totalDistance, 0, 42_949_672);
  if (distance != null) lap.totalDistance = distance;

  const avgHr = clampInt(raw.avgHeartRate, 1, 254);
  if (avgHr != null) lap.avgHeartRate = avgHr;

  const maxHr = clampInt(raw.maxHeartRate, 1, 254);
  if (maxHr != null) lap.maxHeartRate = maxHr;

  const avgPower = clampInt(raw.avgPower, 0, 65534);
  if (avgPower != null) lap.avgPower = avgPower;

  const maxPower = clampInt(raw.maxPower, 0, 65534);
  if (maxPower != null) lap.maxPower = maxPower;

  const avgSpeed = clampFloat(raw.enhancedAvgSpeed ?? raw.avgSpeed, 0, 200);
  if (avgSpeed != null) lap.enhancedAvgSpeed = avgSpeed;

  const maxSpeed = clampFloat(raw.enhancedMaxSpeed ?? raw.maxSpeed, 0, 200);
  if (maxSpeed != null) lap.enhancedMaxSpeed = maxSpeed;

  const avgCadence = clampInt(raw.avgCadence, 0, 254);
  if (avgCadence != null) lap.avgCadence = avgCadence;

  const maxCadence = clampInt(raw.maxCadence, 0, 254);
  if (maxCadence != null) lap.maxCadence = maxCadence;

  const ascent = clampInt(raw.totalAscent, 0, 65534);
  if (ascent != null) lap.totalAscent = ascent;

  const descent = clampInt(raw.totalDescent, 0, 65534);
  if (descent != null) lap.totalDescent = descent;

  const calories = clampInt(raw.totalCalories, 0, 65534);
  if (calories != null) lap.totalCalories = calories;

  if (isValidProfileEnum("sport", raw.sport)) lap.sport = raw.sport;
  if (isValidProfileEnum("subSport", raw.subSport)) lap.subSport = raw.subSport;

  const startLat = clampInt(raw.startPositionLat, -2_147_483_647, 2_147_483_647);
  const startLon = clampInt(raw.startPositionLong, -2_147_483_647, 2_147_483_647);
  if (startLat != null && startLon != null) {
    lap.startPositionLat = startLat;
    lap.startPositionLong = startLon;
  }

  const endLat = clampInt(raw.endPositionLat, -2_147_483_647, 2_147_483_647);
  const endLon = clampInt(raw.endPositionLong, -2_147_483_647, 2_147_483_647);
  if (endLat != null && endLon != null) {
    lap.endPositionLat = endLat;
    lap.endPositionLong = endLon;
  }

  const trigger = sanitizeLapTrigger(raw.lapTrigger);
  if (trigger) lap.lapTrigger = trigger;

  return lap;
}

function normalizeRawEvent(raw: Record<string, unknown>): RawFitEvent | null {
  const timestampMs = toTimestampMs(raw.timestamp);
  if (timestampMs == null) return null;
  if (!isValidProfileEnum("event", raw.event)) return null;

  const event: RawFitEvent = {
    timestampMs,
    event: raw.event,
  };
  if (isValidProfileEnum("eventType", raw.eventType)) {
    event.eventType = raw.eventType;
  }
  const eventGroup = clampInt(raw.eventGroup, 0, 254);
  if (eventGroup != null) event.eventGroup = eventGroup;

  return event;
}

function buildPatchedDecodeBuffer(
  source: Uint8Array,
  headerSize: number,
  payloadLength: number,
): Uint8Array {
  const safePayload = Math.max(
    0,
    Math.min(payloadLength, Math.max(0, source.length - headerSize)),
  );
  const out = new Uint8Array(headerSize + safePayload + 2);
  out.set(source.subarray(0, headerSize + safePayload), 0);

  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  view.setUint32(4, safePayload, true);

  if (headerSize === 14) {
    const headerCrc = CrcCalculator.calculateCRC(out, 0, 12);
    view.setUint16(12, headerCrc, true);
  }
  const fileCrc = CrcCalculator.calculateCRC(out, 0, headerSize + safePayload);
  view.setUint16(headerSize + safePayload, fileCrc, true);

  return out;
}

type TolerantDecodeOutcome = {
  messages: Record<string, unknown[]>;
  errors: unknown[];
  truncatedDuringDecode: boolean;
};

function decodeTolerantly(
  bytes: Uint8Array,
  headerSize: number,
  declaredDataSize: number,
): TolerantDecodeOutcome {
  const availableBytes = Math.max(0, bytes.length - headerSize);
  const candidateLengths: number[] = [];

  if (declaredDataSize > 0 && headerSize + declaredDataSize + 2 <= bytes.length) {
    candidateLengths.push(declaredDataSize);
  }
  if (availableBytes >= 2) {
    const minusCrc = availableBytes - 2;
    if (!candidateLengths.includes(minusCrc)) {
      candidateLengths.push(minusCrc);
    }
  }
  if (!candidateLengths.includes(availableBytes)) {
    candidateLengths.push(availableBytes);
  }

  let best: TolerantDecodeOutcome | null = null;
  let bestScore = -1;

  for (const payloadLen of candidateLengths) {
    const patched = buildPatchedDecodeBuffer(bytes, headerSize, payloadLen);
    const decoder = new Decoder(Stream.fromByteArray(patched));
    let decoded: { messages: Record<string, unknown[]>; errors: unknown[] };
    try {
      const res = decoder.read({
        applyScaleAndOffset: true,
        expandSubFields: true,
        expandComponents: true,
        convertTypesToStrings: true,
        convertDateTimesToDates: true,
        mergeHeartRates: true,
        includeUnknownData: false,
      });
      decoded = {
        messages: res.messages as unknown as Record<string, unknown[]>,
        errors: res.errors ?? [],
      };
    } catch (err) {
      decoded = {
        messages: {},
        errors: [err],
      };
    }

    const recordCount = decoded.messages.recordMesgs?.length ?? 0;
    const sessionCount = decoded.messages.sessionMesgs?.length ?? 0;
    const lapCount = decoded.messages.lapMesgs?.length ?? 0;
    const errorPenalty = decoded.errors.length > 0 ? 0.5 : 0;
    const score = recordCount * 10 + sessionCount * 5 + lapCount * 2 - errorPenalty;

    const truncatedDuringDecode = decoded.errors.some((e) =>
      /end of stream|truncat|unexpected eof/i.test(String(e)),
    );

    if (score > bestScore) {
      bestScore = score;
      best = {
        messages: decoded.messages,
        errors: decoded.errors,
        truncatedDuringDecode,
      };
    }
  }

  return (
    best ?? {
      messages: {},
      errors: [],
      truncatedDuringDecode: false,
    }
  );
}

export function buildRepairedFileName(originalName: string): string {
  const base = originalName
    .replace(/\.fit$/i, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return `${base || "activity"}-repaired.fit`;
}

export function inspectAndParseFitFile(
  fileName: string,
  buffer: ArrayBuffer,
): ParsedCorruptFit {
  if (buffer.byteLength === 0) {
    throw new FitRepairError("EMPTY_FILE");
  }
  if (buffer.byteLength > MAX_FIT_REPAIR_FILE_BYTES) {
    throw new FitRepairError("FILE_TOO_LARGE");
  }

  const bytes = new Uint8Array(buffer);
  if (!hasFitHeaderSignature(bytes)) {
    throw new FitRepairError("NOT_FIT_FILE");
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerSize = bytes[0];
  const declaredDataSize = view.getUint32(4, true);

  let headerCrcValid = true;
  if (headerSize === 14) {
    const storedHeaderCrc = view.getUint16(12, true);
    const expectedHeaderCrc = CrcCalculator.calculateCRC(bytes, 0, 12);
    headerCrcValid = storedHeaderCrc === expectedHeaderCrc;
  }

  const headerDeclaredTruncation =
    (declaredDataSize === 0 && bytes.length > headerSize) ||
    headerSize + declaredDataSize + 2 > bytes.length;

  let fileCrcValid = false;
  if (
    !headerDeclaredTruncation &&
    declaredDataSize > 0 &&
    headerSize + declaredDataSize + 2 <= bytes.length
  ) {
    const storedFileCrc = view.getUint16(headerSize + declaredDataSize, true);
    const expectedFileCrc = CrcCalculator.calculateCRC(
      bytes,
      0,
      headerSize + declaredDataSize,
    );
    fileCrcValid = storedFileCrc === expectedFileCrc;
  }

  const decoded = decodeTolerantly(bytes, headerSize, declaredDataSize);
  const isTruncated = headerDeclaredTruncation || decoded.truncatedDuringDecode;

  const messages = decoded.messages;
  const rawFileId = (messages.fileIdMesgs?.[0] ?? {}) as Record<string, unknown>;
  const rawSport = (messages.sportMesgs?.[0] ?? {}) as Record<string, unknown>;
  const rawSessions = (messages.sessionMesgs ?? []) as Record<string, unknown>[];
  const rawActivities = (messages.activityMesgs ?? []) as Record<string, unknown>[];
  const primarySession = rawSessions[0] ?? {};
  const rawRecordsSrc = (messages.recordMesgs ?? []) as Record<string, unknown>[];
  const rawLapsSrc = (messages.lapMesgs ?? []) as Record<string, unknown>[];
  const rawEventsSrc = (messages.eventMesgs ?? []) as Record<string, unknown>[];

  const rawRecords = rawRecordsSrc.map(normalizeRawRecord);
  const rawLaps = rawLapsSrc
    .map(normalizeRawLap)
    .filter((lap): lap is RawFitLap => lap != null);
  const rawEvents = rawEventsSrc
    .map(normalizeRawEvent)
    .filter((ev): ev is RawFitEvent => ev != null);

  if (rawRecords.length === 0 && rawSessions.length === 0) {
    throw new FitRepairError("NO_RECOVERABLE_DATA");
  }

  const sessionElapsed = rawSessions.reduce<number | null>((sum, s) => {
    const val = finiteNumber(s.totalElapsedTime);
    if (val == null) return sum;
    return (sum ?? 0) + val;
  }, null);
  const sessionTimer = rawSessions.reduce<number | null>((sum, s) => {
    const val = finiteNumber(s.totalTimerTime);
    if (val == null) return sum;
    return (sum ?? 0) + val;
  }, null);
  const sessionDistance = rawSessions.reduce<number | null>((sum, s) => {
    const val = finiteNumber(s.totalDistance);
    if (val == null) return sum;
    return (sum ?? 0) + val;
  }, null);
  const sessionCalories = rawSessions.reduce<number | null>((sum, s) => {
    const val = finiteNumber(s.totalCalories);
    if (val == null) return sum;
    return (sum ?? 0) + val;
  }, null);
  const sessionAscent = rawSessions.reduce<number | null>((sum, s) => {
    const val = finiteNumber(s.totalAscent);
    if (val == null) return sum;
    return (sum ?? 0) + val;
  }, null);
  const sessionDescent = rawSessions.reduce<number | null>((sum, s) => {
    const val = finiteNumber(s.totalDescent);
    if (val == null) return sum;
    return (sum ?? 0) + val;
  }, null);

  const sport = sanitizeSport(
    primarySession.sport ?? rawLaps[0]?.sport ?? rawSport.sport,
  );
  const subSport =
    sanitizeSubSport(
      primarySession.subSport ?? rawLaps[0]?.subSport ?? rawSport.subSport,
    ) ?? null;

  const manufacturer =
    typeof rawFileId.manufacturer === "string" ||
    typeof rawFileId.manufacturer === "number"
      ? rawFileId.manufacturer
      : null;
  const product = clampInt(rawFileId.product, 0, 65534) ?? null;
  const serialNumber = clampInt(rawFileId.serialNumber, 0, 4_294_967_294) ?? null;

  return {
    fileName,
    fileSize: buffer.byteLength,
    headerSize,
    declaredDataSize,
    headerCrcValid,
    fileCrcValid,
    isTruncated,
    decoderErrorCount: decoded.errors.length,
    hasSessionMessage: rawSessions.length > 0,
    hasActivityMessage: rawActivities.length > 0,
    sport,
    subSport,
    manufacturer,
    product,
    serialNumber,
    fileCreatedMs: toTimestampMs(rawFileId.timeCreated),
    sessionStartTimeMs: toTimestampMs(primarySession.startTime),
    sessionEndTimeMs: toTimestampMs(primarySession.timestamp),
    sessionElapsedSeconds: sessionElapsed,
    sessionTimerSeconds: sessionTimer,
    sessionDistanceMeters: sessionDistance,
    sessionCalories,
    sessionAscent,
    sessionDescent,
    sessionAvgHeartRate: clampInt(primarySession.avgHeartRate, 1, 254) ?? null,
    sessionMaxHeartRate: clampInt(primarySession.maxHeartRate, 1, 254) ?? null,
    sessionAvgPower: clampInt(primarySession.avgPower, 0, 65534) ?? null,
    sessionMaxPower: clampInt(primarySession.maxPower, 0, 65534) ?? null,
    rawRecords,
    rawLaps,
    rawEvents,
  };
}

type CleanRecord = Omit<RawFitRecord, "timestampMs"> & {
  timestampMs: number;
};

type RecordMetrics = {
  avgHeartRate: number | null;
  maxHeartRate: number | null;
  avgPower: number | null;
  maxPower: number | null;
  avgCadence: number | null;
  maxCadence: number | null;
  avgSpeedMps: number | null;
  maxSpeedMps: number | null;
  totalAscentMeters: number | null;
  totalDescentMeters: number | null;
};

function computeRecordMetrics(
  records: CleanRecord[],
  distanceMeters: number,
  timerSeconds: number,
): RecordMetrics {
  let hrSum = 0;
  let hrCount = 0;
  let maxHr: number | null = null;

  let powerSum = 0;
  let powerCount = 0;
  let maxPower: number | null = null;

  let cadenceSum = 0;
  let cadenceCount = 0;
  let maxCadence: number | null = null;

  let speedSum = 0;
  let speedCount = 0;
  let maxSpeed: number | null = null;

  let ascent = 0;
  let descent = 0;
  let prevAltitude: number | null = null;
  let hasAltitude = false;

  for (const record of records) {
    if (record.heartRate != null) {
      hrSum += record.heartRate;
      hrCount += 1;
      maxHr = maxHr == null ? record.heartRate : Math.max(maxHr, record.heartRate);
    }
    if (record.power != null) {
      powerSum += record.power;
      powerCount += 1;
      maxPower =
        maxPower == null ? record.power : Math.max(maxPower, record.power);
    }
    if (record.cadence != null) {
      cadenceSum += record.cadence;
      cadenceCount += 1;
      maxCadence =
        maxCadence == null ? record.cadence : Math.max(maxCadence, record.cadence);
    }
    if (record.enhancedSpeed != null) {
      speedSum += record.enhancedSpeed;
      speedCount += 1;
      maxSpeed =
        maxSpeed == null
          ? record.enhancedSpeed
          : Math.max(maxSpeed, record.enhancedSpeed);
    }
    if (record.enhancedAltitude != null) {
      hasAltitude = true;
      if (prevAltitude != null) {
        const delta = record.enhancedAltitude - prevAltitude;
        if (delta >= ALTITUDE_NOISE_THRESHOLD_M) {
          ascent += delta;
          prevAltitude = record.enhancedAltitude;
        } else if (delta <= -ALTITUDE_NOISE_THRESHOLD_M) {
          descent += -delta;
          prevAltitude = record.enhancedAltitude;
        }
      } else {
        prevAltitude = record.enhancedAltitude;
      }
    }
  }

  const derivedAvgSpeed =
    distanceMeters > 0 && timerSeconds > 0
      ? distanceMeters / timerSeconds
      : speedCount > 0
        ? speedSum / speedCount
        : null;

  const finalMaxSpeed =
    maxSpeed != null
      ? derivedAvgSpeed != null
        ? Math.max(maxSpeed, derivedAvgSpeed)
        : maxSpeed
      : derivedAvgSpeed;

  return {
    avgHeartRate: hrCount > 0 ? Math.round(hrSum / hrCount) : null,
    maxHeartRate: maxHr,
    avgPower: powerCount > 0 ? Math.round(powerSum / powerCount) : null,
    maxPower,
    avgCadence: cadenceCount > 0 ? Math.round(cadenceSum / cadenceCount) : null,
    maxCadence,
    avgSpeedMps:
      derivedAvgSpeed != null ? Math.round(derivedAvgSpeed * 1000) / 1000 : null,
    maxSpeedMps:
      finalMaxSpeed != null ? Math.round(finalMaxSpeed * 1000) / 1000 : null,
    totalAscentMeters: hasAltitude ? Math.round(ascent) : null,
    totalDescentMeters: hasAltitude ? Math.round(descent) : null,
  };
}

function estimateTimerSeconds(
  records: CleanRecord[],
  elapsedSeconds: number,
  sessionTimerSeconds: number | null,
): number {
  if (sessionTimerSeconds != null && sessionTimerSeconds > 0) {
    return Math.min(elapsedSeconds, Math.round(sessionTimerSeconds * 100) / 100);
  }
  if (records.length < 2) {
    return elapsedSeconds;
  }
  let movingMs = 0;
  for (let i = 1; i < records.length; i += 1) {
    const delta = records[i].timestampMs - records[i - 1].timestampMs;
    if (delta > 0 && delta <= PAUSE_GAP_THRESHOLD_MS) {
      movingMs += delta;
    }
  }
  const derived = movingMs > 0 ? Math.round((movingMs / 1000) * 100) / 100 : elapsedSeconds;
  return Math.min(elapsedSeconds, derived);
}

function deriveTotalDistance(
  records: CleanRecord[],
  sessionDistanceMeters: number | null,
): number {
  const firstWithDist = records.find((r) => r.distance != null);
  let lastWithDist: CleanRecord | undefined;
  for (let i = records.length - 1; i >= 0; i -= 1) {
    if (records[i]?.distance != null) {
      lastWithDist = records[i];
      break;
    }
  }

  if (
    firstWithDist?.distance != null &&
    lastWithDist?.distance != null &&
    lastWithDist.distance >= firstWithDist.distance
  ) {
    const span = lastWithDist.distance - firstWithDist.distance;
    if (span > 0) return Math.round(span * 100) / 100;
    if (lastWithDist.distance > 0) return Math.round(lastWithDist.distance * 100) / 100;
  }

  let gpsDistance = 0;
  let prevLat: number | null = null;
  let prevLon: number | null = null;
  for (const record of records) {
    if (record.positionLat != null && record.positionLong != null) {
      if (prevLat != null && prevLon != null) {
        gpsDistance += haversineMeters(
          prevLat,
          prevLon,
          record.positionLat,
          record.positionLong,
        );
      }
      prevLat = record.positionLat;
      prevLon = record.positionLong;
    }
  }
  if (gpsDistance > 0) {
    return Math.round(gpsDistance * 100) / 100;
  }

  if (sessionDistanceMeters != null && sessionDistanceMeters > 0) {
    return Math.round(sessionDistanceMeters * 100) / 100;
  }
  return 0;
}

function buildSynthesizedLap(
  records: CleanRecord[],
  startTimeMs: number,
  endTimeMs: number,
  elapsedSeconds: number,
  timerSeconds: number,
  distanceMeters: number,
  metrics: RecordMetrics,
  sport: string,
  subSport: string | null,
  calories: number | null,
): RawFitLap {
  const firstPos = records.find(
    (r) => r.positionLat != null && r.positionLong != null,
  );
  let lastPos: CleanRecord | undefined;
  for (let i = records.length - 1; i >= 0; i -= 1) {
    if (records[i]?.positionLat != null && records[i]?.positionLong != null) {
      lastPos = records[i];
      break;
    }
  }

  return {
    startTimeMs,
    timestampMs: Math.max(startTimeMs, endTimeMs),
    totalElapsedTime: elapsedSeconds,
    totalTimerTime: Math.min(elapsedSeconds, timerSeconds),
    totalDistance: distanceMeters,
    avgHeartRate: metrics.avgHeartRate ?? undefined,
    maxHeartRate: metrics.maxHeartRate ?? undefined,
    avgPower: metrics.avgPower ?? undefined,
    maxPower: metrics.maxPower ?? undefined,
    enhancedAvgSpeed: metrics.avgSpeedMps ?? undefined,
    enhancedMaxSpeed: metrics.maxSpeedMps ?? undefined,
    avgCadence: metrics.avgCadence ?? undefined,
    maxCadence: metrics.maxCadence ?? undefined,
    totalAscent: metrics.totalAscentMeters ?? undefined,
    totalDescent: metrics.totalDescentMeters ?? undefined,
    totalCalories: calories != null ? Math.round(calories) : undefined,
    sport,
    subSport: subSport ?? undefined,
    startPositionLat: firstPos?.positionLat,
    startPositionLong: firstPos?.positionLong,
    endPositionLat: lastPos?.positionLat,
    endPositionLong: lastPos?.positionLong,
    lapTrigger: "sessionEnd",
  };
}

export function verifyRepairedFitBinary(
  bytes: Uint8Array,
): RepairedFitVerification {
  const stream = Stream.fromByteArray(bytes);
  const decoder = new Decoder(stream);
  const isFit = decoder.isFIT();

  const headerSize = bytes[0] ?? 0;
  let headerCrcValid = false;
  let fileCrcValid = false;

  if (isFit && bytes.length >= headerSize + 2) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const dataSize = view.getUint32(4, true);
    if (headerSize === 14) {
      const storedHeaderCrc = view.getUint16(12, true);
      const expectedHeaderCrc = CrcCalculator.calculateCRC(bytes, 0, 12);
      headerCrcValid = storedHeaderCrc === expectedHeaderCrc;
    } else if (headerSize === 12) {
      headerCrcValid = true;
    }
    if (bytes.length >= headerSize + dataSize + 2) {
      const storedFileCrc = view.getUint16(headerSize + dataSize, true);
      const expectedFileCrc = CrcCalculator.calculateCRC(
        bytes,
        0,
        headerSize + dataSize,
      );
      fileCrcValid = storedFileCrc === expectedFileCrc;
    }
  }

  const integrityPassed = decoder.checkIntegrity();
  const decoded = isFit
    ? decoder.read({
        applyScaleAndOffset: true,
        expandSubFields: true,
        expandComponents: true,
        convertTypesToStrings: true,
        convertDateTimesToDates: true,
        mergeHeartRates: true,
      })
    : { messages: {}, errors: [] };

  const messages = decoded.messages as unknown as Record<
    string,
    Record<string, unknown>[]
  >;
  const records = messages.recordMesgs ?? [];
  const laps = messages.lapMesgs ?? [];
  const sessions = messages.sessionMesgs ?? [];
  const activities = messages.activityMesgs ?? [];
  const events = messages.eventMesgs ?? [];

  let timestampsMonotonic = true;
  let prevTs: number | null = null;
  let distancesNonDecreasing = true;
  let prevDist: number | null = null;

  for (const record of records) {
    const ts = toTimestampMs(record.timestamp);
    if (ts != null) {
      if (prevTs != null && ts < prevTs) {
        timestampsMonotonic = false;
      }
      prevTs = ts;
    }
    const dist = finiteNumber(record.distance);
    if (dist != null) {
      if (prevDist != null && dist + 0.05 < prevDist) {
        distancesNonDecreasing = false;
      }
      prevDist = dist;
    }
  }

  return {
    isFit,
    headerSize,
    headerCrcValid,
    fileCrcValid,
    integrityPassed,
    decodeErrorCount: decoded.errors?.length ?? 0,
    recordCount: records.length,
    lapCount: laps.length,
    sessionCount: sessions.length,
    activityCount: activities.length,
    eventCount: events.length,
    timestampsMonotonic,
    distancesNonDecreasing,
    session: sessions[0] ?? null,
    activity: activities[0] ?? null,
    records,
  };
}

export function repairParsedFit(
  parsed: ParsedCorruptFit,
  options: FitRepairOptions = DEFAULT_FIT_REPAIR_OPTIONS,
  referenceNowMs: number = Date.now(),
): RepairedFitResult {
  const maxValidTimestampMs = referenceNowMs + FUTURE_TIMESTAMP_TOLERANCE_MS;

  // Step 1: Detect invalid timestamps (missing, pre-2000, > now + 24h, or retrograde jumps)
  let pre2000Count = 0;
  let futureCount = 0;
  let retrogradeCount = 0;
  let missingTsCount = 0;
  let lastValidTsInStream: number | null = null;

  const fallbackBaseMs =
    parsed.sessionStartTimeMs ??
    parsed.fileCreatedMs ??
    parsed.rawLaps[0]?.startTimeMs ??
    Date.UTC(2026, 0, 1, 8, 0, 0);

  const stage1Records: CleanRecord[] = [];
  let removedTimestampRecords = 0;

  for (let i = 0; i < parsed.rawRecords.length; i += 1) {
    const raw = parsed.rawRecords[i];
    const ts = raw.timestampMs;

    let isInvalid = false;
    if (ts == null) {
      missingTsCount += 1;
      isInvalid = true;
    } else if (ts < MIN_VALID_TIMESTAMP_MS) {
      pre2000Count += 1;
      isInvalid = true;
    } else if (ts > maxValidTimestampMs) {
      futureCount += 1;
      isInvalid = true;
    } else if (lastValidTsInStream != null && ts < lastValidTsInStream) {
      retrogradeCount += 1;
      isInvalid = true;
    } else {
      lastValidTsInStream = ts;
    }

    if (isInvalid) {
      if (options.removeInvalidTimestamps) {
        removedTimestampRecords += 1;
        continue;
      }
      const encodableTs =
        ts != null && ts >= FIT_EPOCH_MS && ts <= FIT_EPOCH_MS + 4_294_967_000 * 1000
          ? ts
          : (lastValidTsInStream ?? fallbackBaseMs) + 1_000;
      stage1Records.push({
        ...raw,
        timestampMs: encodableTs,
      });
    } else {
      stage1Records.push({
        ...raw,
        timestampMs: ts!,
      });
    }
  }

  const invalidTimestampTotal =
    pre2000Count + futureCount + retrogradeCount + missingTsCount;

  // Keep stream sorted chronologically when invalid timestamps were retained
  if (!options.removeInvalidTimestamps) {
    stage1Records.sort((a, b) => a.timestampMs - b.timestampMs);
  }

  // Step 2: Detect and optionally clean GPS teleport spikes and HR/Power sensor spikes
  const gpsSpikeRecordIndices = detectGpsSpikeRecordIndices(stage1Records);
  const detectedGpsSpikes = gpsSpikeRecordIndices.size;
  let cleanedGpsSpikes = 0;
  let detectedHrSpikes = 0;
  let detectedPowerSpikes = 0;
  let cleanedHrSpikes = 0;
  let cleanedPowerSpikes = 0;

  let runningMaxDistance = 0;

  const cleanedRecords: CleanRecord[] = stage1Records.map((record, index) => {
    const next: CleanRecord = { ...record };

    // GPS spike check (using lookahead-verified spike indices)
    if (gpsSpikeRecordIndices.has(index) && options.removeGpsSpikes) {
      delete next.positionLat;
      delete next.positionLong;
      cleanedGpsSpikes += 1;
    }

    // Sensor spikes check (HR > 240 bpm or Power > 2500 W)
    if (next.heartRate != null && next.heartRate > MAX_VALID_HEART_RATE_BPM) {
      detectedHrSpikes += 1;
      if (options.stripSensorSpikes) {
        delete next.heartRate;
        cleanedHrSpikes += 1;
      }
    }
    if (next.power != null && next.power > MAX_VALID_POWER_WATTS) {
      detectedPowerSpikes += 1;
      if (options.stripSensorSpikes) {
        delete next.power;
        cleanedPowerSpikes += 1;
      }
    }

    // Enforce monotonically non-decreasing cumulative distance
    if (next.distance != null) {
      if (next.distance < runningMaxDistance) {
        next.distance = runningMaxDistance;
      } else {
        runningMaxDistance = next.distance;
      }
    }

    return next;
  });

  if (cleanedRecords.length === 0 && !parsed.hasSessionMessage) {
    throw new FitRepairError("NO_RECOVERABLE_DATA");
  }

  // Step 3: Derive repaired summary timeline & metrics
  const startTimeMs =
    cleanedRecords[0]?.timestampMs ??
    parsed.sessionStartTimeMs ??
    parsed.fileCreatedMs ??
    fallbackBaseMs;
  const endTimeMs = Math.max(
    startTimeMs,
    cleanedRecords[cleanedRecords.length - 1]?.timestampMs ??
      parsed.sessionEndTimeMs ??
      startTimeMs + Math.round((parsed.sessionElapsedSeconds ?? 0) * 1000),
  );

  const totalElapsedSeconds = Math.max(
    0,
    Math.round(((endTimeMs - startTimeMs) / 1000) * 100) / 100,
  );
  const totalTimerSeconds = estimateTimerSeconds(
    cleanedRecords,
    totalElapsedSeconds,
    parsed.sessionTimerSeconds,
  );
  const totalDistanceMeters = deriveTotalDistance(
    cleanedRecords,
    parsed.sessionDistanceMeters,
  );

  const metrics = computeRecordMetrics(
    cleanedRecords,
    totalDistanceMeters,
    totalTimerSeconds,
  );

  const finalAvgHr =
    metrics.avgHeartRate ??
    (parsed.sessionAvgHeartRate != null &&
    (!options.stripSensorSpikes ||
      parsed.sessionAvgHeartRate <= MAX_VALID_HEART_RATE_BPM)
      ? parsed.sessionAvgHeartRate
      : null);
  const finalMaxHr =
    metrics.maxHeartRate ??
    (parsed.sessionMaxHeartRate != null &&
    (!options.stripSensorSpikes ||
      parsed.sessionMaxHeartRate <= MAX_VALID_HEART_RATE_BPM)
      ? parsed.sessionMaxHeartRate
      : null);
  const finalAvgPower =
    metrics.avgPower ??
    (parsed.sessionAvgPower != null &&
    (!options.stripSensorSpikes ||
      parsed.sessionAvgPower <= MAX_VALID_POWER_WATTS)
      ? parsed.sessionAvgPower
      : null);
  const finalMaxPower =
    metrics.maxPower ??
    (parsed.sessionMaxPower != null &&
    (!options.stripSensorSpikes ||
      parsed.sessionMaxPower <= MAX_VALID_POWER_WATTS)
      ? parsed.sessionMaxPower
      : null);

  const totalAscentMeters =
    metrics.totalAscentMeters ??
    (parsed.sessionAscent != null ? Math.round(parsed.sessionAscent) : null);
  const totalDescentMeters =
    metrics.totalDescentMeters ??
    (parsed.sessionDescent != null ? Math.round(parsed.sessionDescent) : null);
  const totalCalories =
    parsed.sessionCalories != null ? Math.round(parsed.sessionCalories) : null;

  // Step 4: Filter / synthesize laps and events
  const validLaps = parsed.rawLaps
    .filter(
      (lap) =>
        lap.startTimeMs >= MIN_VALID_TIMESTAMP_MS &&
        lap.timestampMs <= maxValidTimestampMs &&
        lap.timestampMs >= startTimeMs &&
        lap.startTimeMs <= endTimeMs,
    )
    .map((lap) => {
      const clampedStart = Math.max(startTimeMs, lap.startTimeMs);
      const clampedEnd = Math.min(endTimeMs, Math.max(clampedStart, lap.timestampMs));
      const lapElapsed = Math.max(
        0,
        Math.round(((clampedEnd - clampedStart) / 1000) * 100) / 100,
      );
      const lapTimer =
        lap.totalTimerTime != null
          ? Math.min(lapElapsed, Math.round(lap.totalTimerTime * 100) / 100)
          : lapElapsed;
      return {
        ...lap,
        startTimeMs: clampedStart,
        timestampMs: clampedEnd,
        totalElapsedTime: lapElapsed,
        totalTimerTime: lapTimer,
      };
    });

  const finalLaps: RawFitLap[] =
    validLaps.length > 0
      ? validLaps
      : [
          buildSynthesizedLap(
            cleanedRecords,
            startTimeMs,
            endTimeMs,
            totalElapsedSeconds,
            totalTimerSeconds,
            totalDistanceMeters,
            metrics,
            parsed.sport,
            parsed.subSport,
            totalCalories,
          ),
        ];

  const validEvents = parsed.rawEvents
    .filter(
      (ev) =>
        ev.timestampMs >= startTimeMs &&
        ev.timestampMs <= endTimeMs,
    )
    .sort((a, b) => a.timestampMs - b.timestampMs);

  const hasTimerStart = validEvents.some(
    (ev) => ev.event === "timer" && ev.eventType === "start",
  );
  const hasTimerStop = validEvents.some(
    (ev) =>
      ev.event === "timer" &&
      (ev.eventType === "stopAll" || ev.eventType === "stop"),
  );

  const finalEvents: RawFitEvent[] = [...validEvents];
  if (!hasTimerStart) {
    finalEvents.unshift({
      timestampMs: startTimeMs,
      event: "timer",
      eventType: "start",
      eventGroup: 0,
    });
  }
  if (!hasTimerStop) {
    finalEvents.push({
      timestampMs: endTimeMs,
      event: "timer",
      eventType: "stopAll",
      eventGroup: 0,
    });
  }

  // Step 5: Encode strict, spec-compliant FIT binary
  const encoder = new Encoder();

  const fileIdMesg: FileIdMesg = {
    type: "activity",
    manufacturer: sanitizeManufacturer(
      parsed.manufacturer,
    ) as FileIdMesg["manufacturer"],
    product: parsed.product ?? 1,
    ...(parsed.serialNumber != null ? { serialNumber: parsed.serialNumber } : {}),
    timeCreated: new Date(startTimeMs),
  };
  encoder.onMesg(Profile.MesgNum.FILE_ID, fileIdMesg);

  const fileCreatorMesg: FileCreatorMesg = {
    softwareVersion: 100,
  };
  encoder.onMesg(Profile.MesgNum.FILE_CREATOR, fileCreatorMesg);

  type StreamEntry =
    | { kind: "event"; ts: number; order: number; data: RawFitEvent }
    | { kind: "record"; ts: number; order: number; data: CleanRecord };

  const timeline: StreamEntry[] = [
    ...finalEvents.map((data) => ({
      kind: "event" as const,
      ts: data.timestampMs,
      order: data.eventType === "start" ? 0 : 2,
      data: { ...data, eventGroup: data.eventGroup ?? 0 },
    })),
    ...cleanedRecords.map((data) => ({
      kind: "record" as const,
      ts: data.timestampMs,
      order: 1,
      data,
    })),
  ].sort((left, right) => {
    if (left.ts !== right.ts) return left.ts - right.ts;
    return left.order - right.order;
  });

  for (const entry of timeline) {
    if (entry.kind === "event") {
      const eventMesg: EventMesg = {
        timestamp: new Date(entry.data.timestampMs),
        event: entry.data.event as EventMesg["event"],
        ...(entry.data.eventType
          ? { eventType: entry.data.eventType as EventMesg["eventType"] }
          : {}),
        ...(entry.data.eventGroup != null
          ? { eventGroup: entry.data.eventGroup }
          : {}),
      };
      encoder.onMesg(Profile.MesgNum.EVENT, eventMesg);
    } else {
      const r = entry.data;
      const recordMesg: RecordMesg = {
        timestamp: new Date(r.timestampMs),
        ...(r.positionLat != null ? { positionLat: r.positionLat } : {}),
        ...(r.positionLong != null ? { positionLong: r.positionLong } : {}),
        ...(r.distance != null ? { distance: r.distance } : {}),
        ...(r.enhancedAltitude != null
          ? { enhancedAltitude: r.enhancedAltitude }
          : {}),
        ...(r.enhancedSpeed != null ? { enhancedSpeed: r.enhancedSpeed } : {}),
        ...(r.heartRate != null ? { heartRate: r.heartRate } : {}),
        ...(r.cadence != null ? { cadence: r.cadence } : {}),
        ...(r.fractionalCadence != null
          ? { fractionalCadence: r.fractionalCadence }
          : {}),
        ...(r.power != null ? { power: r.power } : {}),
        ...(r.temperature != null ? { temperature: r.temperature } : {}),
        ...(r.grade != null ? { grade: r.grade } : {}),
        ...(r.calories != null ? { calories: r.calories } : {}),
        ...(r.verticalOscillation != null
          ? { verticalOscillation: r.verticalOscillation }
          : {}),
        ...(r.stanceTime != null ? { stanceTime: r.stanceTime } : {}),
        ...(r.stepLength != null ? { stepLength: r.stepLength } : {}),
      };
      encoder.onMesg(Profile.MesgNum.RECORD, recordMesg);
    }
  }

  finalLaps.forEach((lap, index) => {
    const lapMesg: LapMesg = {
      messageIndex: index,
      event: "lap",
      eventType: "stop",
      startTime: new Date(lap.startTimeMs),
      timestamp: new Date(lap.timestampMs),
      ...(lap.totalElapsedTime != null
        ? { totalElapsedTime: lap.totalElapsedTime }
        : {}),
      ...(lap.totalTimerTime != null
        ? { totalTimerTime: lap.totalTimerTime }
        : {}),
      ...(lap.totalDistance != null ? { totalDistance: lap.totalDistance } : {}),
      ...(lap.avgHeartRate != null ? { avgHeartRate: lap.avgHeartRate } : {}),
      ...(lap.maxHeartRate != null ? { maxHeartRate: lap.maxHeartRate } : {}),
      ...(lap.avgPower != null ? { avgPower: lap.avgPower } : {}),
      ...(lap.maxPower != null ? { maxPower: lap.maxPower } : {}),
      ...(lap.enhancedAvgSpeed != null
        ? { enhancedAvgSpeed: lap.enhancedAvgSpeed }
        : {}),
      ...(lap.enhancedMaxSpeed != null
        ? { enhancedMaxSpeed: lap.enhancedMaxSpeed }
        : {}),
      ...(lap.avgCadence != null ? { avgCadence: lap.avgCadence } : {}),
      ...(lap.maxCadence != null ? { maxCadence: lap.maxCadence } : {}),
      ...(lap.totalAscent != null ? { totalAscent: lap.totalAscent } : {}),
      ...(lap.totalDescent != null ? { totalDescent: lap.totalDescent } : {}),
      ...(lap.totalCalories != null
        ? { totalCalories: lap.totalCalories }
        : {}),
      ...(lap.sport ? { sport: lap.sport as LapMesg["sport"] } : {}),
      ...(lap.subSport
        ? { subSport: lap.subSport as LapMesg["subSport"] }
        : {}),
      ...(lap.startPositionLat != null
        ? { startPositionLat: lap.startPositionLat }
        : {}),
      ...(lap.startPositionLong != null
        ? { startPositionLong: lap.startPositionLong }
        : {}),
      ...(lap.endPositionLat != null
        ? { endPositionLat: lap.endPositionLat }
        : {}),
      ...(lap.endPositionLong != null
        ? { endPositionLong: lap.endPositionLong }
        : {}),
      ...(lap.lapTrigger
        ? { lapTrigger: lap.lapTrigger as LapMesg["lapTrigger"] }
        : {}),
    };
    encoder.onMesg(Profile.MesgNum.LAP, lapMesg);
  });

  const sessionMesg: SessionMesg = {
    messageIndex: 0,
    event: "session",
    eventType: "stop",
    trigger: "activityEnd",
    sport: parsed.sport as SessionMesg["sport"],
    ...(parsed.subSport
      ? { subSport: parsed.subSport as SessionMesg["subSport"] }
      : {}),
    startTime: new Date(startTimeMs),
    timestamp: new Date(endTimeMs),
    totalElapsedTime: totalElapsedSeconds,
    totalTimerTime: totalTimerSeconds,
    totalDistance: totalDistanceMeters,
    ...(totalCalories != null ? { totalCalories } : {}),
    ...(finalAvgHr != null ? { avgHeartRate: finalAvgHr } : {}),
    ...(finalMaxHr != null ? { maxHeartRate: finalMaxHr } : {}),
    ...(finalAvgPower != null ? { avgPower: finalAvgPower } : {}),
    ...(finalMaxPower != null ? { maxPower: finalMaxPower } : {}),
    ...(metrics.avgCadence != null ? { avgCadence: metrics.avgCadence } : {}),
    ...(metrics.maxCadence != null ? { maxCadence: metrics.maxCadence } : {}),
    ...(metrics.avgSpeedMps != null
      ? {
          avgSpeed: metrics.avgSpeedMps,
          enhancedAvgSpeed: metrics.avgSpeedMps,
        }
      : {}),
    ...(metrics.maxSpeedMps != null
      ? {
          maxSpeed: metrics.maxSpeedMps,
          enhancedMaxSpeed: metrics.maxSpeedMps,
        }
      : {}),
    ...(totalAscentMeters != null
      ? { totalAscent: clampInt(totalAscentMeters, 0, 65534) }
      : {}),
    ...(totalDescentMeters != null
      ? { totalDescent: clampInt(totalDescentMeters, 0, 65534) }
      : {}),
    firstLapIndex: 0,
    numLaps: finalLaps.length,
  };
  encoder.onMesg(Profile.MesgNum.SESSION, sessionMesg);

  const activityMesg: ActivityMesg = {
    timestamp: new Date(endTimeMs),
    totalTimerTime: totalTimerSeconds,
    numSessions: 1,
    type: "manual",
    event: "activity",
    eventType: "stop",
  };
  encoder.onMesg(Profile.MesgNum.ACTIVITY, activityMesg);

  const bytes = encoder.close();
  const verification = verifyRepairedFitBinary(bytes);

  // Step 6: Assemble structured diagnostic issues list
  const issues: FitDiagnosticIssue[] = [];
  if (!parsed.headerCrcValid) {
    issues.push({
      code: "HEADER_CRC_MISMATCH",
      severity: "critical",
      count: 1,
      fixed: verification.headerCrcValid,
    });
  }
  if (!parsed.fileCrcValid) {
    issues.push({
      code: "FILE_CRC_MISMATCH",
      severity: "critical",
      count: 1,
      fixed: verification.fileCrcValid,
    });
  }
  if (parsed.isTruncated) {
    const unclosedHeader = parsed.declaredDataSize === 0;
    issues.push({
      code: "TRUNCATED_TAIL",
      severity: "critical",
      count: 1,
      fixed: verification.integrityPassed,
      details: {
        declaredBytes: unclosedHeader
          ? 0
          : parsed.headerSize + parsed.declaredDataSize + 2,
        actualBytes: parsed.fileSize,
        ...(unclosedHeader ? { unclosedHeader: true } : {}),
      },
    });
  }
  if (!parsed.hasSessionMessage) {
    issues.push({
      code: "MISSING_SESSION_SUMMARY",
      severity: "critical",
      count: 1,
      fixed: verification.sessionCount > 0,
    });
  }
  if (!parsed.hasActivityMessage) {
    issues.push({
      code: "MISSING_ACTIVITY_SUMMARY",
      severity: "critical",
      count: 1,
      fixed: verification.activityCount > 0,
    });
  }
  if (invalidTimestampTotal > 0) {
    issues.push({
      code: "INVALID_TIMESTAMPS",
      severity: "warning",
      count: invalidTimestampTotal,
      fixed: options.removeInvalidTimestamps,
      details: {
        pre2000Count,
        futureCount,
        retrogradeCount,
      },
    });
  }
  if (detectedGpsSpikes > 0) {
    issues.push({
      code: "GPS_SPIKES",
      severity: "warning",
      count: detectedGpsSpikes,
      fixed: options.removeGpsSpikes,
    });
  }
  const detectedSensorSpikes = detectedHrSpikes + detectedPowerSpikes;
  if (detectedSensorSpikes > 0) {
    issues.push({
      code: "SENSOR_SPIKES",
      severity: "warning",
      count: detectedSensorSpikes,
      fixed: options.stripSensorSpikes,
      details: {
        hrSpikes: detectedHrSpikes,
        powerSpikes: detectedPowerSpikes,
      },
    });
  }

  const estimatedLostTailRecords = parsed.isTruncated ? 1 : 0;
  const totalEstimatedRecords =
    parsed.rawRecords.length + estimatedLostTailRecords;
  const recoveryRatePct =
    totalEstimatedRecords > 0
      ? Math.min(
          100,
          Math.round((cleanedRecords.length / totalEstimatedRecords) * 1000) / 10,
        )
      : 100;

  return {
    bytes,
    summary: {
      outputFileName: buildRepairedFileName(parsed.fileName),
      originalByteLength: parsed.fileSize,
      repairedByteLength: bytes.byteLength,
      sport: parsed.sport,
      subSport: parsed.subSport,
      rawRecordCount: parsed.rawRecords.length,
      repairedRecordCount: cleanedRecords.length,
      removedTimestampRecords,
      cleanedGpsSpikes,
      cleanedHrSpikes,
      cleanedPowerSpikes,
      recoveryRatePct,
      lapCount: finalLaps.length,
      eventCount: finalEvents.length,
      startTimeMs,
      endTimeMs,
      totalElapsedSeconds,
      totalTimerSeconds,
      totalDistanceMeters,
      avgHeartRate: finalAvgHr,
      maxHeartRate: finalMaxHr,
      avgPower: finalAvgPower,
      maxPower: finalMaxPower,
      avgCadence: metrics.avgCadence,
      maxCadence: metrics.maxCadence,
      avgSpeedMps: metrics.avgSpeedMps,
      maxSpeedMps: metrics.maxSpeedMps,
      totalAscentMeters,
      totalDescentMeters,
      totalCalories,
      issues,
      fixedIssueCount: issues.filter((i) => i.fixed).length,
      totalIssueCount: issues.length,
      headerCrcValid: verification.headerCrcValid,
      fileCrcValid: verification.fileCrcValid,
      integrityPassed: verification.integrityPassed,
    },
  };
}

export function repairFitFile(
  fileName: string,
  buffer: ArrayBuffer,
  options: FitRepairOptions = DEFAULT_FIT_REPAIR_OPTIONS,
  referenceNowMs: number = Date.now(),
): RepairedFitResult {
  const parsed = inspectAndParseFitFile(fileName, buffer);
  return repairParsedFit(parsed, options, referenceNowMs);
}

function semicircles(degrees: number): number {
  return Math.round((degrees * 2 ** 31) / 180);
}

/**
 * Generates a realistic corrupted Garmin .FIT binary in the browser containing:
 * - Bad Header CRC + Bad/Missing File CRC
 * - Truncated tail (mid-record cutoff simulating watch battery death)
 * - 2 GPS teleport spikes (> 500 m jump)
 * - 1 Heart rate spike (> 240 bpm)
 * - Missing Session and Activity summary messages
 */
export function createSampleCorruptFitFile(): {
  fileName: string;
  buffer: ArrayBuffer;
} {
  const startMs = Date.UTC(2026, 3, 19, 7, 15, 0);
  const totalPoints = 180; // 30 minutes at 10-second intervals (180 points -> 179 rescued = 99.4%)
  const intervalSec = 10;

  const encoder = new Encoder();
  const fileIdMesg: FileIdMesg = {
    type: "activity",
    manufacturer: "garmin",
    product: 3869,
    serialNumber: 3418902114,
    timeCreated: new Date(startMs),
  };
  encoder.onMesg(Profile.MesgNum.FILE_ID, fileIdMesg);
  const sportMesg: SportMesg = {
    sport: "running",
    subSport: "generic",
  };
  encoder.onMesg(Profile.MesgNum.SPORT, sportMesg);
  const startEventMesg: EventMesg = {
    timestamp: new Date(startMs),
    event: "timer",
    eventType: "start",
    eventGroup: 0,
  };
  encoder.onMesg(Profile.MesgNum.EVENT, startEventMesg);

  const baseLat = 42.3496;
  const baseLon = -71.0995;
  const speedMps = 3.45; // ~4:50 /km marathon pace

  for (let i = 0; i < totalPoints; i += 1) {
    const ts = startMs + i * intervalSec * 1000;
    let lat = baseLat + i * 0.00028;
    let lon = baseLon + i * 0.00014;
    let hr = 152 + Math.round(6 * Math.sin(i / 18)) + Math.min(8, Math.floor(i / 25));
    const power = 265 + Math.round(14 * Math.sin(i / 12));

    // Inject 2 realistic GPS teleport spikes (~8.9 km jump)
    if (i === 52 || i === 124) {
      lat += 0.082;
      lon -= 0.045;
    }

    // Inject 1 extreme optical HR spike (> 240 bpm)
    if (i === 88) {
      hr = 249;
    }

    const recordMesg: RecordMesg = {
      timestamp: new Date(ts),
      positionLat: semicircles(lat),
      positionLong: semicircles(lon),
      distance: Math.round(i * intervalSec * speedMps * 100) / 100,
      enhancedAltitude: Math.round((24 + 12 * Math.sin(i / 28)) * 10) / 10,
      enhancedSpeed: speedMps,
      heartRate: hr,
      cadence: 87 + (i % 3),
      power,
    };
    encoder.onMesg(Profile.MesgNum.RECORD, recordMesg);
  }

  // Intentionally omit LAP / SESSION / ACTIVITY messages (watch died mid-run)
  const intactBytes = encoder.close();

  // Truncate final 15 bytes (cuts through final record + removes 2-byte trailing File CRC)
  const truncated = new Uint8Array(intactBytes.slice(0, intactBytes.length - 15));

  // Corrupt the 14-byte Header CRC (bytes 12..13)
  truncated[12] ^= 0xff;
  truncated[13] ^= 0x5a;

  const arrayBuffer = new ArrayBuffer(truncated.byteLength);
  new Uint8Array(arrayBuffer).set(truncated);

  return {
    fileName: "garmin-forerunner-marathon-crash.fit",
    buffer: arrayBuffer,
  };
}
