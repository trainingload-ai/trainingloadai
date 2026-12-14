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
} from "@garmin/fitsdk";

export const COMBINE_FIT_PATH = "/combine-fit-files";

export const COMBINE_FIT_RELATED_ROUTES = [
  ["/combine-gpx-files", "combineGpxFiles"],
  ["/fit-file-viewer", "fitFileViewer"],
  ["/fit-file-repair", "fitFileRepair"],
  ["/fit-to-csv", "fitToCsv"],
  ["/tcx-to-fit", "tcxToFit"],
  ["/gpx-to-fit", "gpxToFit"],
  ["/fit-to-tcx", "fitToTcx"],
  ["/fit-to-gpx", "fitToGpx"],
  ["/converter", "converter"],
  ["/tools", "tools"],
] as const;

export const MAX_FIT_COMBINE_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_FIT_COMBINE_FILES = 20;

export type OverlapHandling = "trim" | "shift";
export type LapMergeMode = "preserve" | "file_boundaries";

export type CombineFitOptions = {
  /** Keep original segment timestamps (default true). When false, stitches segments sequentially back-to-back. */
  keepOriginalTimestamps: boolean;
  /** How to resolve overlapping timestamps when keepOriginalTimestamps is true. */
  overlapHandling: OverlapHandling;
  /** Offset subsequent segment cumulative distances and recompute merged session totals (default true). */
  recalculateTotals: boolean;
  /** Preserve existing source laps or replace with one lap per merged file boundary. */
  lapMode: LapMergeMode;
  /** Emit clean timer start/stop events across file boundaries (default true). */
  includeEvents: boolean;
};

export const DEFAULT_COMBINE_FIT_OPTIONS: CombineFitOptions = {
  keepOriginalTimestamps: true,
  overlapHandling: "trim",
  recalculateTotals: true,
  lapMode: "preserve",
  includeEvents: true,
};

export type NormalizedRecord = {
  timestampMs: number;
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

export type NormalizedLap = {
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

export type NormalizedEvent = {
  timestampMs: number;
  event: string;
  eventType?: string;
  eventGroup?: number;
};

export type ParsedFitSegment = {
  id: string;
  fileName: string;
  fileSize: number;
  integrityPassed: boolean;
  sport: string;
  subSport: string | null;
  manufacturer: string | number | null;
  product: number | null;
  serialNumber: number | null;
  startTimeMs: number;
  endTimeMs: number;
  elapsedSeconds: number;
  timerSeconds: number;
  distanceMeters: number;
  recordCount: number;
  lapCount: number;
  eventCount: number;
  avgHeartRate: number | null;
  maxHeartRate: number | null;
  avgPower: number | null;
  maxPower: number | null;
  totalAscent: number | null;
  totalDescent: number | null;
  totalCalories: number | null;
  records: NormalizedRecord[];
  laps: NormalizedLap[];
  events: NormalizedEvent[];
};

export type SegmentGapAnalysis = {
  fromSegmentId: string;
  toSegmentId: string;
  gapMs: number;
  overlapMs: number;
  status: "contiguous" | "gap" | "overlap";
};

export type CombinedFitSummary = {
  fileName: string;
  byteLength: number;
  sport: string;
  subSport: string | null;
  segmentCount: number;
  recordCount: number;
  lapCount: number;
  eventCount: number;
  trimmedOverlapRecords: number;
  shiftedSegments: number;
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
  headerCrcValid: boolean;
  fileCrcValid: boolean;
};

export type CombinedFitResult = {
  bytes: Uint8Array;
  summary: CombinedFitSummary;
};

export type FitBinaryVerification = {
  isFit: boolean;
  headerSize: number;
  headerCrcValid: boolean;
  fileCrcValid: boolean;
  integrityPassed: boolean;
  recordCount: number;
  lapCount: number;
  sessionCount: number;
  activityCount: number;
  eventCount: number;
  timestampsMonotonic: boolean;
  distancesNonDecreasing: boolean;
  session: Record<string, unknown> | null;
  laps: Record<string, unknown>[];
  records: Record<string, unknown>[];
};

const SEMICIRCLE_TO_RAD = Math.PI / 2 ** 31;
const EARTH_RADIUS_M = 6_371_000;
const ALTITUDE_NOISE_THRESHOLD_M = 0.5;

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
    // Garmin FIT epoch starts at 1989-12-31T00:00:00Z (631065600 seconds after Unix epoch)
    if (value > 0 && value < 2_000_000_000) {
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

function normalizeRecord(raw: Record<string, unknown>): NormalizedRecord | null {
  const timestampMs = toTimestampMs(raw.timestamp);
  if (timestampMs == null) return null;

  const record: NormalizedRecord = { timestampMs };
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

function normalizeLap(raw: Record<string, unknown>): NormalizedLap | null {
  const startTimeMs = toTimestampMs(raw.startTime ?? raw.timestamp);
  const timestampMs = toTimestampMs(raw.timestamp ?? raw.startTime);
  if (startTimeMs == null || timestampMs == null) return null;

  const lap: NormalizedLap = {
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

function normalizeEvent(raw: Record<string, unknown>): NormalizedEvent | null {
  const timestampMs = toTimestampMs(raw.timestamp);
  if (timestampMs == null) return null;
  if (!isValidProfileEnum("event", raw.event)) return null;

  const event: NormalizedEvent = {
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
  records: NormalizedRecord[],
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

function deriveSegmentDistance(
  records: NormalizedRecord[],
  sessionDistance?: number,
): number {
  const firstWithDist = records.find((r) => r.distance != null);
  let lastWithDist: NormalizedRecord | undefined;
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
    if (span > 0) return span;
    if (lastWithDist.distance > 0) return lastWithDist.distance;
  }

  if (sessionDistance != null && sessionDistance > 0) {
    return sessionDistance;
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
  return Math.round(gpsDistance * 100) / 100;
}

export function parseFitActivityFile(
  fileName: string,
  buffer: ArrayBuffer,
  id = `${fileName}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
): ParsedFitSegment {
  if (buffer.byteLength === 0) {
    throw new Error(`"${fileName}" is empty.`);
  }
  if (buffer.byteLength > MAX_FIT_COMBINE_FILE_BYTES) {
    throw new Error(`"${fileName}" exceeds the 25 MB per-file limit.`);
  }

  const stream = Stream.fromArrayBuffer(buffer);
  const decoder = new Decoder(stream);
  if (!decoder.isFIT()) {
    throw new Error(
      `"${fileName}" is not a valid Garmin FIT binary file (.FIT header signature missing).`,
    );
  }

  const integrityPassed = decoder.checkIntegrity();
  const decoded = decoder.read({
    applyScaleAndOffset: true,
    expandSubFields: true,
    expandComponents: true,
    convertTypesToStrings: true,
    convertDateTimesToDates: true,
    mergeHeartRates: true,
    includeUnknownData: false,
  });

  const messages = decoded.messages as unknown as Record<string, unknown[]>;
  const rawFileId = (messages.fileIdMesgs?.[0] ?? {}) as Record<string, unknown>;
  const rawSessions = (messages.sessionMesgs ?? []) as Record<string, unknown>[];
  const primarySession = rawSessions[0] ?? {};
  const rawRecords = (messages.recordMesgs ?? []) as Record<string, unknown>[];
  const rawLaps = (messages.lapMesgs ?? []) as Record<string, unknown>[];
  const rawEvents = (messages.eventMesgs ?? []) as Record<string, unknown>[];

  const records = rawRecords
    .map(normalizeRecord)
    .filter((item): item is NormalizedRecord => item != null)
    .sort((left, right) => left.timestampMs - right.timestampMs);

  const laps = rawLaps
    .map(normalizeLap)
    .filter((item): item is NormalizedLap => item != null)
    .sort((left, right) => left.startTimeMs - right.startTimeMs);

  const events = rawEvents
    .map(normalizeEvent)
    .filter((item): item is NormalizedEvent => item != null)
    .sort((left, right) => left.timestampMs - right.timestampMs);

  if (records.length === 0 && rawSessions.length === 0) {
    throw new Error(
      `"${fileName}" does not contain any activity records or session messages to merge.`,
    );
  }

  const startTimeMs =
    records[0]?.timestampMs ??
    toTimestampMs(primarySession.startTime) ??
    toTimestampMs(rawFileId.timeCreated) ??
    laps[0]?.startTimeMs;

  if (startTimeMs == null) {
    throw new Error(`"${fileName}" is missing activity timestamps.`);
  }

  const sessionElapsed = rawSessions.reduce(
    (sum, s) => sum + (finiteNumber(s.totalElapsedTime) ?? 0),
    0,
  );
  const sessionTimer = rawSessions.reduce(
    (sum, s) => sum + (finiteNumber(s.totalTimerTime) ?? 0),
    0,
  );
  const sessionDistance = rawSessions.reduce(
    (sum, s) => sum + (finiteNumber(s.totalDistance) ?? 0),
    0,
  );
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

  const lastRecordMs = records[records.length - 1]?.timestampMs ?? null;
  const sessionEndMs = toTimestampMs(primarySession.timestamp);
  const endTimeMs = Math.max(
    startTimeMs,
    lastRecordMs ?? sessionEndMs ?? startTimeMs + Math.round(sessionElapsed * 1000),
  );

  const elapsedSeconds =
    sessionElapsed > 0
      ? sessionElapsed
      : Math.max(0, (endTimeMs - startTimeMs) / 1000);
  const timerSeconds = sessionTimer > 0 ? sessionTimer : elapsedSeconds;
  const distanceMeters = deriveSegmentDistance(
    records,
    sessionDistance > 0 ? sessionDistance : undefined,
  );

  const metrics = computeRecordMetrics(records, distanceMeters, timerSeconds);

  const sport = sanitizeSport(primarySession.sport ?? laps[0]?.sport);
  const subSport = sanitizeSubSport(primarySession.subSport ?? laps[0]?.subSport) ?? null;

  const manufacturer =
    typeof rawFileId.manufacturer === "string" ||
    typeof rawFileId.manufacturer === "number"
      ? rawFileId.manufacturer
      : null;
  const product = clampInt(rawFileId.product, 0, 65534) ?? null;
  const serialNumber = clampInt(rawFileId.serialNumber, 0, 4_294_967_294) ?? null;

  return {
    id,
    fileName,
    fileSize: buffer.byteLength,
    integrityPassed,
    sport,
    subSport,
    manufacturer,
    product,
    serialNumber,
    startTimeMs,
    endTimeMs,
    elapsedSeconds: Math.round(elapsedSeconds * 100) / 100,
    timerSeconds: Math.round(timerSeconds * 100) / 100,
    distanceMeters: Math.round(distanceMeters * 100) / 100,
    recordCount: records.length,
    lapCount: laps.length,
    eventCount: events.length,
    avgHeartRate:
      metrics.avgHeartRate ?? clampInt(primarySession.avgHeartRate, 1, 254) ?? null,
    maxHeartRate:
      metrics.maxHeartRate ?? clampInt(primarySession.maxHeartRate, 1, 254) ?? null,
    avgPower:
      metrics.avgPower ?? clampInt(primarySession.avgPower, 0, 65534) ?? null,
    maxPower:
      metrics.maxPower ?? clampInt(primarySession.maxPower, 0, 65534) ?? null,
    totalAscent:
      sessionAscent != null ? Math.round(sessionAscent) : metrics.totalAscentMeters,
    totalDescent:
      sessionDescent != null ? Math.round(sessionDescent) : metrics.totalDescentMeters,
    totalCalories:
      sessionCalories != null ? Math.round(sessionCalories) : null,
    records,
    laps,
    events,
  };
}

export function sortSegmentsChronologically(
  segments: ParsedFitSegment[],
): ParsedFitSegment[] {
  return [...segments].sort((left, right) => {
    if (left.startTimeMs !== right.startTimeMs) {
      return left.startTimeMs - right.startTimeMs;
    }
    return left.endTimeMs - right.endTimeMs;
  });
}

export function analyzeSegmentGaps(
  segments: ParsedFitSegment[],
): SegmentGapAnalysis[] {
  const gaps: SegmentGapAnalysis[] = [];
  for (let index = 0; index < segments.length - 1; index += 1) {
    const prev = segments[index];
    const next = segments[index + 1];
    const gapMs = next.startTimeMs - prev.endTimeMs;
    if (gapMs < 0) {
      gaps.push({
        fromSegmentId: prev.id,
        toSegmentId: next.id,
        gapMs,
        overlapMs: -gapMs,
        status: "overlap",
      });
    } else if (gapMs <= 2_000) {
      gaps.push({
        fromSegmentId: prev.id,
        toSegmentId: next.id,
        gapMs,
        overlapMs: 0,
        status: "contiguous",
      });
    } else {
      gaps.push({
        fromSegmentId: prev.id,
        toSegmentId: next.id,
        gapMs,
        overlapMs: 0,
        status: "gap",
      });
    }
  }
  return gaps;
}

function buildBoundaryLap(
  records: NormalizedRecord[],
  fallbackStartMs: number,
  fallbackEndMs: number,
  distanceMeters: number,
  timerSeconds: number,
  sport: string,
  subSport: string | null,
  calories: number | null,
): NormalizedLap {
  const startTimeMs = records[0]?.timestampMs ?? fallbackStartMs;
  const timestampMs = records[records.length - 1]?.timestampMs ?? fallbackEndMs;
  const elapsedSeconds = Math.max(0, (timestampMs - startTimeMs) / 1000);
  const effectiveTimer = timerSeconds > 0 ? timerSeconds : elapsedSeconds;
  const metrics = computeRecordMetrics(records, distanceMeters, effectiveTimer);
  const firstPos = records.find(
    (r) => r.positionLat != null && r.positionLong != null,
  );
  let lastPos: NormalizedRecord | undefined;
  for (let i = records.length - 1; i >= 0; i -= 1) {
    if (records[i]?.positionLat != null && records[i]?.positionLong != null) {
      lastPos = records[i];
      break;
    }
  }

  return {
    startTimeMs,
    timestampMs: Math.max(startTimeMs, timestampMs),
    totalElapsedTime: Math.round(elapsedSeconds * 100) / 100,
    totalTimerTime: Math.round(effectiveTimer * 100) / 100,
    totalDistance: Math.round(distanceMeters * 100) / 100,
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
    totalCalories: calories ?? undefined,
    sport,
    subSport: subSport ?? undefined,
    startPositionLat: firstPos?.positionLat,
    startPositionLong: firstPos?.positionLong,
    endPositionLat: lastPos?.positionLat,
    endPositionLong: lastPos?.positionLong,
    lapTrigger: "sessionEnd",
  };
}

function buildMergedFileName(segments: ParsedFitSegment[]): string {
  const firstBase = segments[0]?.fileName
    .replace(/\.fit$/i, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${firstBase || "activity"}-combined.fit`;
}

export function verifyFitBinary(bytes: Uint8Array): FitBinaryVerification {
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
    recordCount: records.length,
    lapCount: laps.length,
    sessionCount: sessions.length,
    activityCount: activities.length,
    eventCount: events.length,
    timestampsMonotonic,
    distancesNonDecreasing,
    session: sessions[0] ?? null,
    laps,
    records,
  };
}

export function combineFitSegments(
  segments: ParsedFitSegment[],
  options: CombineFitOptions = DEFAULT_COMBINE_FIT_OPTIONS,
): CombinedFitResult {
  if (segments.length < 2) {
    throw new Error("Add at least 2 .FIT files to combine.");
  }

  const mergedRecords: NormalizedRecord[] = [];
  const mergedLaps: NormalizedLap[] = [];
  const mergedEvents: NormalizedEvent[] = [];

  let cumulativeDistance = 0;
  let lastEmittedTimestampMs: number | null = null;
  let trimmedOverlapRecords = 0;
  let shiftedSegments = 0;
  let totalTimerSeconds = 0;
  let totalCaloriesSum = 0;
  let hasCalories = false;

  const primarySport = segments[0].sport;
  const primarySubSport = segments[0].subSport;

  for (let segIndex = 0; segIndex < segments.length; segIndex += 1) {
    const segment = segments[segIndex];
    let timeShiftMs = 0;

    if (segIndex > 0 && lastEmittedTimestampMs != null) {
      const segStart = segment.records[0]?.timestampMs ?? segment.startTimeMs;
      if (!options.keepOriginalTimestamps) {
        // Stitch back-to-back cleanly with a 1-second step
        timeShiftMs = lastEmittedTimestampMs + 1_000 - segStart;
        shiftedSegments += 1;
      } else if (
        segStart <= lastEmittedTimestampMs &&
        options.overlapHandling === "shift"
      ) {
        timeShiftMs = lastEmittedTimestampMs + 1_000 - segStart;
        shiftedSegments += 1;
      }
    }

    const prevSegmentEndMs = lastEmittedTimestampMs;
    const segmentRecordsOut: NormalizedRecord[] = [];
    let distanceBaseRaw: number | null = null;
    let lastTrimmedRawDistance: number | null = null;
    let segmentTrimmedCount = 0;

    let prevRecInSeg: NormalizedRecord | null = null;
    let runningDistance = cumulativeDistance;

    for (const rawRecord of segment.records) {
      const shiftedTs = rawRecord.timestampMs + timeShiftMs;

      if (
        lastEmittedTimestampMs != null &&
        shiftedTs <= lastEmittedTimestampMs &&
        options.keepOriginalTimestamps &&
        options.overlapHandling === "trim"
      ) {
        if (rawRecord.distance != null) {
          lastTrimmedRawDistance = rawRecord.distance;
        }
        prevRecInSeg = rawRecord;
        segmentTrimmedCount += 1;
        trimmedOverlapRecords += 1;
        continue;
      }

      const safeTs: number =
        lastEmittedTimestampMs != null && shiftedTs <= lastEmittedTimestampMs
          ? lastEmittedTimestampMs + 1_000
          : shiftedTs;

      let nextDistance = rawRecord.distance;
      if (options.recalculateTotals) {
        if (rawRecord.distance != null) {
          if (distanceBaseRaw == null) {
            distanceBaseRaw = lastTrimmedRawDistance ?? rawRecord.distance;
          }
          const distanceOffset = cumulativeDistance - distanceBaseRaw;
          nextDistance = Math.max(
            runningDistance,
            Math.round((rawRecord.distance + distanceOffset) * 100) / 100,
          );
          runningDistance = nextDistance;
        } else if (
          prevRecInSeg?.positionLat != null &&
          prevRecInSeg?.positionLong != null &&
          rawRecord.positionLat != null &&
          rawRecord.positionLong != null
        ) {
          runningDistance += haversineMeters(
            prevRecInSeg.positionLat,
            prevRecInSeg.positionLong,
            rawRecord.positionLat,
            rawRecord.positionLong,
          );
          nextDistance = Math.round(runningDistance * 100) / 100;
        } else if (runningDistance > 0) {
          nextDistance = Math.round(runningDistance * 100) / 100;
        }
      } else if (rawRecord.distance != null) {
        runningDistance = Math.max(runningDistance, rawRecord.distance);
      }

      const emitted: NormalizedRecord = {
        ...rawRecord,
        timestampMs: safeTs,
        ...(nextDistance != null ? { distance: nextDistance } : {}),
      };

      segmentRecordsOut.push(emitted);
      mergedRecords.push(emitted);
      lastEmittedTimestampMs = safeTs;
      prevRecInSeg = rawRecord;
    }

    const allSegmentRecordsTrimmed =
      segment.records.length > 0 && segmentRecordsOut.length === 0;
    const segDistanceDelta = options.recalculateTotals
      ? Math.max(0, runningDistance - cumulativeDistance)
      : allSegmentRecordsTrimmed
        ? 0
        : segment.distanceMeters;
    const effectiveSegDistance = allSegmentRecordsTrimmed
      ? 0
      : segDistanceDelta > 0
        ? segDistanceDelta
        : segment.distanceMeters;

    if (options.recalculateTotals) {
      cumulativeDistance = Math.max(
        runningDistance,
        cumulativeDistance + effectiveSegDistance,
      );
    } else {
      cumulativeDistance += effectiveSegDistance;
    }

    const keptRatio =
      segment.records.length > 0
        ? segmentRecordsOut.length / segment.records.length
        : 1;
    const segStartOut =
      segmentRecordsOut[0]?.timestampMs ?? segment.startTimeMs + timeShiftMs;
    const segEndOut =
      segmentRecordsOut[segmentRecordsOut.length - 1]?.timestampMs ??
      segment.endTimeMs + timeShiftMs;

    const rawSegTimer =
      segment.timerSeconds > 0
        ? Math.round(segment.timerSeconds * keptRatio * 100) / 100
        : segmentRecordsOut.length > 1
          ? (segEndOut - segStartOut) / 1000
          : 0;
    const maxSegTimerFromTimeline =
      segmentTrimmedCount > 0 && prevSegmentEndMs != null
        ? Math.max(0, Math.round(((segEndOut - prevSegmentEndMs) / 1000) * 100) / 100)
        : null;
    const effectiveSegTimer = allSegmentRecordsTrimmed
      ? 0
      : maxSegTimerFromTimeline != null
        ? Math.min(rawSegTimer, maxSegTimerFromTimeline)
        : rawSegTimer;
    totalTimerSeconds += effectiveSegTimer;

    if (segment.totalCalories != null && !allSegmentRecordsTrimmed) {
      hasCalories = true;
      totalCaloriesSum += Math.round(segment.totalCalories * keptRatio);
    }

    if (options.includeEvents && segmentRecordsOut.length > 0) {
      mergedEvents.push({
        timestampMs: segStartOut,
        event: "timer",
        eventType: "start",
        eventGroup: 0,
      });
      mergedEvents.push({
        timestampMs: segEndOut,
        event: "timer",
        eventType: "stopAll",
        eventGroup: 0,
      });
    }

    if (!allSegmentRecordsTrimmed) {
      if (options.lapMode === "file_boundaries") {
        if (segmentRecordsOut.length > 0 || segment.distanceMeters > 0) {
          mergedLaps.push(
            buildBoundaryLap(
              segmentRecordsOut,
              segStartOut,
              segEndOut,
              effectiveSegDistance,
              effectiveSegTimer,
              segment.sport,
              segment.subSport,
              segment.totalCalories != null
                ? Math.round(segment.totalCalories * keptRatio)
                : null,
            ),
          );
        }
      } else if (segment.laps.length > 0) {
        for (const lap of segment.laps) {
          const rawLapStart = lap.startTimeMs + timeShiftMs;
          const rawLapEnd = lap.timestampMs + timeShiftMs;
          if (
            rawLapEnd < segStartOut ||
            (segmentTrimmedCount > 0 && rawLapEnd <= segStartOut)
          ) {
            continue;
          }

          if (rawLapStart < segStartOut) {
            const lapRecords = segmentRecordsOut.filter(
              (r) => r.timestampMs >= segStartOut && r.timestampMs <= rawLapEnd,
            );
            const trimmedElapsed = Math.max(
              0,
              Math.round(((rawLapEnd - segStartOut) / 1000) * 100) / 100,
            );
            const origSpan = Math.max(1, rawLapEnd - rawLapStart);
            const keptFraction = Math.min(
              1,
              Math.max(0, (rawLapEnd - segStartOut) / origSpan),
            );
            const trimmedTimer =
              lap.totalTimerTime != null
                ? Math.min(
                    trimmedElapsed,
                    Math.round(lap.totalTimerTime * keptFraction * 100) / 100,
                  )
                : trimmedElapsed;

            let trimmedDistance: number | undefined;
            if (lapRecords.length >= 2) {
              const firstDist = lapRecords.find(
                (r) => r.distance != null,
              )?.distance;
              let lastDist: number | undefined;
              for (let i = lapRecords.length - 1; i >= 0; i -= 1) {
                if (lapRecords[i]?.distance != null) {
                  lastDist = lapRecords[i].distance;
                  break;
                }
              }
              if (
                firstDist != null &&
                lastDist != null &&
                lastDist >= firstDist
              ) {
                trimmedDistance = Math.round((lastDist - firstDist) * 100) / 100;
              }
            }
            if (trimmedDistance == null && lap.totalDistance != null) {
              trimmedDistance =
                Math.round(lap.totalDistance * keptFraction * 100) / 100;
            }

            const lapMetrics =
              lapRecords.length > 0
                ? computeRecordMetrics(
                    lapRecords,
                    trimmedDistance ?? 0,
                    trimmedTimer,
                  )
                : null;

            mergedLaps.push({
              ...lap,
              startTimeMs: segStartOut,
              timestampMs: rawLapEnd,
              totalElapsedTime: trimmedElapsed,
              totalTimerTime: trimmedTimer,
              ...(trimmedDistance != null
                ? { totalDistance: trimmedDistance }
                : {}),
              ...(lapMetrics?.avgHeartRate != null
                ? { avgHeartRate: lapMetrics.avgHeartRate }
                : {}),
              ...(lapMetrics?.maxHeartRate != null
                ? { maxHeartRate: lapMetrics.maxHeartRate }
                : {}),
              ...(lapMetrics?.avgPower != null
                ? { avgPower: lapMetrics.avgPower }
                : {}),
              ...(lapMetrics?.maxPower != null
                ? { maxPower: lapMetrics.maxPower }
                : {}),
              ...(lapMetrics?.avgSpeedMps != null
                ? { enhancedAvgSpeed: lapMetrics.avgSpeedMps }
                : {}),
              ...(lapMetrics?.maxSpeedMps != null
                ? { enhancedMaxSpeed: lapMetrics.maxSpeedMps }
                : {}),
              ...(lap.totalCalories != null
                ? { totalCalories: Math.round(lap.totalCalories * keptFraction) }
                : {}),
            });
          } else {
            mergedLaps.push({
              ...lap,
              startTimeMs: rawLapStart,
              timestampMs: Math.max(rawLapStart, rawLapEnd),
            });
          }
        }
      } else if (segmentRecordsOut.length > 0 || segment.distanceMeters > 0) {
        mergedLaps.push(
          buildBoundaryLap(
            segmentRecordsOut,
            segStartOut,
            segEndOut,
            effectiveSegDistance,
            effectiveSegTimer,
            segment.sport,
            segment.subSport,
            segment.totalCalories != null
              ? Math.round(segment.totalCalories * keptRatio)
              : null,
          ),
        );
      }
    }
  }

  if (mergedRecords.length === 0) {
    throw new Error(
      "No activity records remained after merging. Try switching overlap handling to shift timestamps.",
    );
  }

  const startTimeMs = mergedRecords[0].timestampMs;
  const endTimeMs = mergedRecords[mergedRecords.length - 1].timestampMs;
  const totalElapsedSeconds = Math.max(
    0,
    Math.round(((endTimeMs - startTimeMs) / 1000) * 100) / 100,
  );
  const rawTimerSeconds =
    totalTimerSeconds > 0
      ? Math.round(totalTimerSeconds * 100) / 100
      : totalElapsedSeconds;
  const roundedTimerSeconds = Math.min(totalElapsedSeconds, rawTimerSeconds);
  const totalDistanceMeters = Math.round(cumulativeDistance * 100) / 100;

  const computedMetrics = computeRecordMetrics(
    mergedRecords,
    totalDistanceMeters,
    roundedTimerSeconds,
  );

  // Fallback to segment session elevation totals if altitude samples are absent
  const fallbackAscent = segments.reduce<number | null>((sum, seg) => {
    if (seg.totalAscent == null) return sum;
    return (sum ?? 0) + seg.totalAscent;
  }, null);
  const fallbackDescent = segments.reduce<number | null>((sum, seg) => {
    if (seg.totalDescent == null) return sum;
    return (sum ?? 0) + seg.totalDescent;
  }, null);

  const totalAscentMeters =
    computedMetrics.totalAscentMeters ?? fallbackAscent;
  const totalDescentMeters =
    computedMetrics.totalDescentMeters ?? fallbackDescent;

  const encoder = new Encoder();

  const fileIdMesg: FileIdMesg = {
    type: "activity",
    manufacturer: sanitizeManufacturer(segments[0].manufacturer) as FileIdMesg["manufacturer"],
    product: segments[0].product ?? 1,
    ...(segments[0].serialNumber != null
      ? { serialNumber: segments[0].serialNumber }
      : {}),
    timeCreated: new Date(startTimeMs),
  };
  encoder.onMesg(Profile.MesgNum.FILE_ID, fileIdMesg);

  const fileCreatorMesg: FileCreatorMesg = {
    softwareVersion: 100,
  };
  encoder.onMesg(Profile.MesgNum.FILE_CREATOR, fileCreatorMesg);

  // Interleave events and records in chronological order
  type StreamEntry =
    | { kind: "event"; ts: number; order: number; data: NormalizedEvent }
    | { kind: "record"; ts: number; order: number; data: NormalizedRecord };

  const timeline: StreamEntry[] = [
    ...mergedEvents.map((data, index) => ({
      kind: "event" as const,
      ts: data.timestampMs,
      order: data.eventType === "start" ? 0 : 2,
      data: { ...data, eventGroup: data.eventGroup ?? 0 },
      _idx: index,
    })),
    ...mergedRecords.map((data) => ({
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

  mergedLaps.forEach((lap, index) => {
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
    sport: primarySport as SessionMesg["sport"],
    ...(primarySubSport
      ? { subSport: primarySubSport as SessionMesg["subSport"] }
      : {}),
    startTime: new Date(startTimeMs),
    timestamp: new Date(endTimeMs),
    totalElapsedTime: totalElapsedSeconds,
    totalTimerTime: roundedTimerSeconds,
    totalDistance: totalDistanceMeters,
    ...(hasCalories ? { totalCalories: totalCaloriesSum } : {}),
    ...(computedMetrics.avgHeartRate != null
      ? { avgHeartRate: computedMetrics.avgHeartRate }
      : {}),
    ...(computedMetrics.maxHeartRate != null
      ? { maxHeartRate: computedMetrics.maxHeartRate }
      : {}),
    ...(computedMetrics.avgPower != null
      ? { avgPower: computedMetrics.avgPower }
      : {}),
    ...(computedMetrics.maxPower != null
      ? { maxPower: computedMetrics.maxPower }
      : {}),
    ...(computedMetrics.avgCadence != null
      ? { avgCadence: computedMetrics.avgCadence }
      : {}),
    ...(computedMetrics.maxCadence != null
      ? { maxCadence: computedMetrics.maxCadence }
      : {}),
    ...(computedMetrics.avgSpeedMps != null
      ? {
          avgSpeed: computedMetrics.avgSpeedMps,
          enhancedAvgSpeed: computedMetrics.avgSpeedMps,
        }
      : {}),
    ...(computedMetrics.maxSpeedMps != null
      ? {
          maxSpeed: computedMetrics.maxSpeedMps,
          enhancedMaxSpeed: computedMetrics.maxSpeedMps,
        }
      : {}),
    ...(totalAscentMeters != null
      ? { totalAscent: clampInt(totalAscentMeters, 0, 65534) }
      : {}),
    ...(totalDescentMeters != null
      ? { totalDescent: clampInt(totalDescentMeters, 0, 65534) }
      : {}),
    firstLapIndex: 0,
    numLaps: mergedLaps.length,
  };
  encoder.onMesg(Profile.MesgNum.SESSION, sessionMesg);

  const activityMesg: ActivityMesg = {
    timestamp: new Date(endTimeMs),
    totalTimerTime: roundedTimerSeconds,
    numSessions: 1,
    type: "manual",
    event: "activity",
    eventType: "stop",
  };
  encoder.onMesg(Profile.MesgNum.ACTIVITY, activityMesg);

  const bytes = encoder.close();
  const verification = verifyFitBinary(bytes);

  return {
    bytes,
    summary: {
      fileName: buildMergedFileName(segments),
      byteLength: bytes.byteLength,
      sport: primarySport,
      subSport: primarySubSport,
      segmentCount: segments.length,
      recordCount: mergedRecords.length,
      lapCount: mergedLaps.length,
      eventCount: mergedEvents.length,
      trimmedOverlapRecords,
      shiftedSegments,
      startTimeMs,
      endTimeMs,
      totalElapsedSeconds,
      totalTimerSeconds: roundedTimerSeconds,
      totalDistanceMeters,
      avgHeartRate: computedMetrics.avgHeartRate,
      maxHeartRate: computedMetrics.maxHeartRate,
      avgPower: computedMetrics.avgPower,
      maxPower: computedMetrics.maxPower,
      avgCadence: computedMetrics.avgCadence,
      maxCadence: computedMetrics.maxCadence,
      avgSpeedMps: computedMetrics.avgSpeedMps,
      maxSpeedMps: computedMetrics.maxSpeedMps,
      totalAscentMeters,
      totalDescentMeters,
      totalCalories: hasCalories ? totalCaloriesSum : null,
      headerCrcValid: verification.headerCrcValid,
      fileCrcValid: verification.fileCrcValid,
    },
  };
}

function semicircles(degrees: number) {
  return Math.round((degrees * 2 ** 31) / 180);
}

function encodeSamplePart({
  startedAt,
  durationSeconds,
  stepSeconds,
  speedMps,
  startLat,
  startLon,
  baseAltitude,
  altitudeSlope,
  baseHr,
  basePower,
  baseCadence,
  calories,
}: {
  startedAt: Date;
  durationSeconds: number;
  stepSeconds: number;
  speedMps: number;
  startLat: number;
  startLon: number;
  baseAltitude: number;
  altitudeSlope: number;
  baseHr: number;
  basePower: number;
  baseCadence: number;
  calories: number;
}): ArrayBuffer {
  const encoder = new Encoder();
  const steps = Math.floor(durationSeconds / stepSeconds);
  const endedAt = new Date(startedAt.getTime() + steps * stepSeconds * 1_000);

  const fileId: FileIdMesg = {
    type: "activity",
    manufacturer: "garmin",
    product: 3843,
    timeCreated: startedAt,
  };
  encoder.onMesg(Profile.MesgNum.FILE_ID, fileId);

  const startEvent: EventMesg = {
    timestamp: startedAt,
    event: "timer",
    eventType: "start",
    eventGroup: 0,
  };
  encoder.onMesg(Profile.MesgNum.EVENT, startEvent);

  let maxHr = 0;
  let hrSum = 0;
  let maxPower = 0;
  let powerSum = 0;
  let maxSpeed = 0;

  for (let i = 0; i <= steps; i += 1) {
    const elapsedSec = i * stepSeconds;
    const distance = Math.round(elapsedSec * speedMps * 100) / 100;
    const hr = Math.round(baseHr + Math.sin(i / 8) * 7 + (i / steps) * 8);
    const power = Math.round(basePower + Math.sin(i / 6) * 22 + (i / steps) * 18);
    const speed = Math.round((speedMps + Math.sin(i / 10) * 0.4) * 100) / 100;
    const altitude =
      Math.round((baseAltitude + i * altitudeSlope + Math.sin(i / 12) * 2) * 10) /
      10;

    maxHr = Math.max(maxHr, hr);
    hrSum += hr;
    maxPower = Math.max(maxPower, power);
    powerSum += power;
    maxSpeed = Math.max(maxSpeed, speed);

    const record: RecordMesg = {
      timestamp: new Date(startedAt.getTime() + elapsedSec * 1_000),
      positionLat: semicircles(startLat + i * 0.00028),
      positionLong: semicircles(startLon + i * 0.00035),
      distance,
      enhancedAltitude: altitude,
      enhancedSpeed: speed,
      heartRate: hr,
      power,
      cadence: Math.round(baseCadence + Math.sin(i / 9) * 3),
    };
    encoder.onMesg(Profile.MesgNum.RECORD, record);
  }

  const totalDistance = Math.round(steps * stepSeconds * speedMps * 100) / 100;
  const avgHr = Math.round(hrSum / (steps + 1));
  const avgPower = Math.round(powerSum / (steps + 1));
  const totalAscent = altitudeSlope > 0 ? Math.round(steps * altitudeSlope) : 18;
  const totalDescent = altitudeSlope < 0 ? Math.round(-steps * altitudeSlope) : 12;

  const stopEvent: EventMesg = {
    timestamp: endedAt,
    event: "timer",
    eventType: "stopAll",
    eventGroup: 0,
  };
  encoder.onMesg(Profile.MesgNum.EVENT, stopEvent);

  const lap: LapMesg = {
    messageIndex: 0,
    event: "lap",
    eventType: "stop",
    startTime: startedAt,
    timestamp: endedAt,
    sport: "cycling",
    subSport: "road",
    totalElapsedTime: steps * stepSeconds,
    totalTimerTime: steps * stepSeconds,
    totalDistance,
    avgHeartRate: avgHr,
    maxHeartRate: maxHr,
    avgPower,
    maxPower,
    enhancedAvgSpeed: speedMps,
    enhancedMaxSpeed: maxSpeed,
    totalAscent,
    totalDescent,
    totalCalories: calories,
  };
  encoder.onMesg(Profile.MesgNum.LAP, lap);

  const session: SessionMesg = {
    messageIndex: 0,
    event: "session",
    eventType: "stop",
    trigger: "activityEnd",
    sport: "cycling",
    subSport: "road",
    startTime: startedAt,
    timestamp: endedAt,
    totalElapsedTime: steps * stepSeconds,
    totalTimerTime: steps * stepSeconds,
    totalDistance,
    avgHeartRate: avgHr,
    maxHeartRate: maxHr,
    avgPower,
    maxPower,
    enhancedAvgSpeed: speedMps,
    enhancedMaxSpeed: maxSpeed,
    totalAscent,
    totalDescent,
    totalCalories: calories,
    firstLapIndex: 0,
    numLaps: 1,
  };
  encoder.onMesg(Profile.MesgNum.SESSION, session);

  const activity: ActivityMesg = {
    timestamp: endedAt,
    totalTimerTime: steps * stepSeconds,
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

export function createSampleSplitFitFiles(): Array<{
  fileName: string;
  buffer: ArrayBuffer;
}> {
  const part1Start = new Date("2026-10-18T07:30:00.000Z");
  const part2Start = new Date("2026-10-18T07:58:00.000Z"); // 3-minute restart gap after 25-min part 1

  const part1 = encodeSamplePart({
    startedAt: part1Start,
    durationSeconds: 25 * 60,
    stepSeconds: 10,
    speedMps: 8.2,
    startLat: 37.8044,
    startLon: -122.4679,
    baseAltitude: 42,
    altitudeSlope: 1.15,
    baseHr: 142,
    basePower: 205,
    baseCadence: 86,
    calories: 325,
  });

  const part2 = encodeSamplePart({
    startedAt: part2Start,
    durationSeconds: 30 * 60,
    stepSeconds: 10,
    speedMps: 8.8,
    startLat: 37.8044 + 150 * 0.00028,
    startLon: -122.4679 + 150 * 0.00035,
    baseAltitude: 214.5,
    altitudeSlope: -0.75,
    baseHr: 152,
    basePower: 235,
    baseCadence: 90,
    calories: 430,
  });

  return [
    {
      fileName: "garmin-part-1-warmup-climb.fit",
      buffer: part1,
    },
    {
      fileName: "garmin-part-2-after-battery-restart.fit",
      buffer: part2,
    },
  ];
}
