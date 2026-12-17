import {
  Encoder,
  Profile,
  type ActivityMesg,
  type EventMesg,
  type FileIdMesg,
  type LapMesg,
  type RecordMesg,
  type SessionMesg,
} from "@garmin/fitsdk";
import {
  analyzeTrackTimestamps,
  clampFlatPaceSecPerKm,
  DEFAULT_FLAT_PACE_SEC_PER_KM,
  defaultSyntheticStartTime,
  encodeSynthesizedActivityFit,
  haversineMeters,
  synthesizeTrackTimeline,
  type SynthesizedTrackTimeline,
} from "@shared/timeless-gpx-pacing";
import type { ParsedTimelessGpx } from "./timeless-gpx-to-fit";

export const MAX_TCX_FILE_BYTES = 16 * 1024 * 1024; // 16 MB
export const SAMPLE_TCX_FILENAME = "morning-alpine-run-sample.tcx";

export type DetectedTrackFormat = "tcx" | "gpx" | "fit" | "unknown";

export type NormalizedSportKey =
  | "running"
  | "trail_running"
  | "cycling"
  | "swimming"
  | "walking"
  | "hiking"
  | "other";

export interface ParsedTcxPoint {
  lapIndex: number;
  rawTime?: string;
  timestampMs?: number;
  lat?: number;
  lon?: number;
  altitude?: number;
  distanceMeters?: number;
  heartRate?: number;
  cadence?: number;
  power?: number;
  speedMps?: number;
}

export interface ParsedTcxLap {
  index: number;
  startTimeRaw?: string;
  declaredTotalTimeSeconds?: number;
  declaredDistanceMeters?: number;
  declaredCalories?: number;
  declaredAvgHeartRate?: number;
  declaredMaxHeartRate?: number;
  declaredCadence?: number;
  triggerMethod?: string;
  startPointIndex: number;
  endPointIndex: number;
}

export interface ParsedTcxActivity {
  points: ParsedTcxPoint[];
  laps: ParsedTcxLap[];
  sportKey: NormalizedSportKey;
  rawSport?: string;
  activityName?: string;
  pointCount: number;
  gpsPointCount: number;
  validTimestampCount: number;
  needsSyntheticTimestamps: boolean;
  hasGps: boolean;
  hasElevation: boolean;
  hasHeartRate: boolean;
  hasCadence: boolean;
  hasPower: boolean;
  distanceMeters: number;
  ascentMeters: number;
  descentMeters: number;
  durationSeconds: number;
  skippedEmptyPoints: number;
  sanitizedAnomalyCount: number;
}

export interface TcxConversionSummary {
  sportKey: NormalizedSportKey;
  distanceMeters: number;
  durationSeconds: number;
  ascentMeters: number | null;
  descentMeters: number | null;
  hasElevation: boolean;
  hasGps: boolean;
  gpsPointCount: number;
  recordCount: number;
  hasHeartRate: boolean;
  hasCadence: boolean;
  hasPower: boolean;
  lapCount: number;
  usedSyntheticTimestamps: boolean;
  skippedEmptyPoints: number;
  sanitizedAnomalyCount: number;
  flatPaceSecPerKm?: number;
}

export interface TcxToFitResult {
  bytes: Uint8Array;
  summary: TcxConversionSummary;
}

const SEMICIRCLE_SCALE = 2 ** 31 / 180;
const FIT_UINT16_MAX = 65_534;

const RE_ATTR_SPORT = /\bSport\s*=\s*["']([^"']+)["']/i;
const RE_ATTR_START_TIME = /\bStartTime\s*=\s*["']([^"']+)["']/i;

const RE_TIME = /<(?:[a-z0-9_-]+:)?Time(?:\s[^>]*)?>([^<]+)<\/(?:[a-z0-9_-]+:)?Time>/i;
const RE_LAT = /<(?:[a-z0-9_-]+:)?LatitudeDegrees(?:\s[^>]*)?>([^<]+)<\/(?:[a-z0-9_-]+:)?LatitudeDegrees>/i;
const RE_LON = /<(?:[a-z0-9_-]+:)?LongitudeDegrees(?:\s[^>]*)?>([^<]+)<\/(?:[a-z0-9_-]+:)?LongitudeDegrees>/i;
const RE_ALT = /<(?:[a-z0-9_-]+:)?AltitudeMeters(?:\s[^>]*)?>([^<]+)<\/(?:[a-z0-9_-]+:)?AltitudeMeters>/i;
const RE_DIST = /<(?:[a-z0-9_-]+:)?DistanceMeters(?:\s[^>]*)?>([^<]+)<\/(?:[a-z0-9_-]+:)?DistanceMeters>/i;
const RE_HR_NESTED = /<(?:[a-z0-9_-]+:)?HeartRateBpm(?:\s[^>]*)?>[\s\S]*?<(?:[a-z0-9_-]+:)?Value(?:\s[^>]*)?>([^<]+)<\/(?:[a-z0-9_-]+:)?Value>[\s\S]*?<\/(?:[a-z0-9_-]+:)?HeartRateBpm>/i;
const RE_HR_DIRECT = /<(?:[a-z0-9_-]+:)?HeartRateBpm(?:\s[^>]*)?>([^<]+)<\/(?:[a-z0-9_-]+:)?HeartRateBpm>/i;
const RE_CADENCE = /<(?:[a-z0-9_-]+:)?Cadence(?:\s[^>]*)?>([^<]+)<\/(?:[a-z0-9_-]+:)?Cadence>/i;
const RE_RUN_CADENCE = /<(?:[a-z0-9_-]+:)?RunCadence(?:\s[^>]*)?>([^<]+)<\/(?:[a-z0-9_-]+:)?RunCadence>/i;
const RE_WATTS = /<(?:[a-z0-9_-]+:)?(?:Watts|Power)(?:\s[^>]*)?>([^<]+)<\/(?:[a-z0-9_-]+:)?(?:Watts|Power)>/i;
const RE_SPEED = /<(?:[a-z0-9_-]+:)?Speed(?:\s[^>]*)?>([^<]+)<\/(?:[a-z0-9_-]+:)?Speed>/i;

const RE_LAP_TOTAL_TIME = /<(?:[a-z0-9_-]+:)?TotalTimeSeconds(?:\s[^>]*)?>([^<]+)<\/(?:[a-z0-9_-]+:)?TotalTimeSeconds>/i;
const RE_LAP_CALORIES = /<(?:[a-z0-9_-]+:)?Calories(?:\s[^>]*)?>([^<]+)<\/(?:[a-z0-9_-]+:)?Calories>/i;
const RE_LAP_TRIGGER = /<(?:[a-z0-9_-]+:)?TriggerMethod(?:\s[^>]*)?>([^<]+)<\/(?:[a-z0-9_-]+:)?TriggerMethod>/i;
const RE_LAP_AVG_HR = /<(?:[a-z0-9_-]+:)?AverageHeartRateBpm(?:\s[^>]*)?>[\s\S]*?<(?:[a-z0-9_-]+:)?Value(?:\s[^>]*)?>([^<]+)<\/(?:[a-z0-9_-]+:)?Value>/i;
const RE_LAP_MAX_HR = /<(?:[a-z0-9_-]+:)?MaximumHeartRateBpm(?:\s[^>]*)?>[\s\S]*?<(?:[a-z0-9_-]+:)?Value(?:\s[^>]*)?>([^<]+)<\/(?:[a-z0-9_-]+:)?Value>/i;
const RE_ACTIVITY_NAME = /<(?:[a-z0-9_-]+:)?(?:Notes|Name)(?:\s[^>]*)?>([^<]+)<\/(?:[a-z0-9_-]+:)?(?:Notes|Name)>/i;

function isTagDelimiter(char: string | undefined): boolean {
  return (
    char === " " ||
    char === "\t" ||
    char === "\n" ||
    char === "\r" ||
    char === ">" ||
    char === "/"
  );
}

function isFitMagicHeader(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const headerSize = bytes[0] ?? 0;
  if (headerSize !== 12 && headerSize !== 14) return false;
  return (
    bytes[8] === 0x2e && // '.'
    bytes[9] === 0x46 && // 'F'
    bytes[10] === 0x49 && // 'I'
    bytes[11] === 0x54 // 'T'
  );
}

function extensionFormat(fileName: string): DetectedTrackFormat {
  const ext = fileName.trim().toLowerCase().split(".").pop();
  if (ext === "tcx" || ext === "gpx" || ext === "fit") return ext;
  return "unknown";
}

/**
 * Identifies whether an uploaded file is TCX, GPX, FIT, or unknown using binary magic bytes,
 * cleaned XML root inspection, and filename extension fallback.
 */
export function detectTrackFileFormat(
  fileName: string,
  bytes: Uint8Array,
): DetectedTrackFormat {
  if (isFitMagicHeader(bytes)) {
    return "fit";
  }

  const probeSlice = bytes.subarray(0, Math.min(bytes.length, 8192));
  let headText = "";
  try {
    headText = new TextDecoder("utf-8", { fatal: false }).decode(probeSlice);
  } catch {
    return extensionFormat(fileName);
  }

  const stripped = headText
    .replace(/^\uFEFF+/, "")
    .replace(/\0/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\?[\s\S]*?\?>/g, "")
    .trim();

  if (/<(?:[a-z0-9_-]+:)?gpx\b/i.test(stripped)) {
    return "gpx";
  }
  if (
    /<(?:[a-z0-9_-]+:)?(?:trainingcenterdatabase|activities|courses|trackpoint)\b/i.test(
      stripped,
    )
  ) {
    return "tcx";
  }

  return extensionFormat(fileName);
}

function cleanXmlText(rawXml: string): string {
  return rawXml
    .replace(/^\uFEFF+/, "")
    .replace(/\0/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();
}

function parseFiniteRaw(raw: string | undefined): {
  value: number | undefined;
  wasMalformed: boolean;
} {
  if (raw === undefined) return { value: undefined, wasMalformed: false };
  const trimmed = raw.trim();
  if (!trimmed) return { value: undefined, wasMalformed: false };
  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    return { value: undefined, wasMalformed: true };
  }
  return { value: num, wasMalformed: false };
}

function decodeXmlEntities(text: string): string {
  return text
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .trim();
}

function normalizeSportKey(
  rawSport: string | undefined,
  activityName: string | undefined,
  isCourse: boolean,
): NormalizedSportKey {
  const sport = rawSport?.trim().toLowerCase() ?? "";
  const name = activityName?.trim().toLowerCase() ?? "";

  if (sport.includes("trail") || (sport.includes("run") && name.includes("trail"))) {
    return "trail_running";
  }
  if (sport.includes("run")) return "running";
  if (sport.includes("bik") || sport.includes("cycl") || sport.includes("ride")) {
    return "cycling";
  }
  if (sport.includes("swim")) return "swimming";
  if (sport.includes("hik")) return "hiking";
  if (sport.includes("walk")) return "walking";
  if (isCourse) return "running";
  if (!sport || sport === "other" || sport === "generic") return "other";
  return "other";
}

function mapSportToFit(sportKey: NormalizedSportKey): {
  sport: SessionMesg["sport"];
  subSport: SessionMesg["subSport"];
} {
  switch (sportKey) {
    case "trail_running":
      return { sport: "running", subSport: "trail" };
    case "running":
      return { sport: "running", subSport: "generic" };
    case "cycling":
      return { sport: "cycling", subSport: "generic" };
    case "swimming":
      return { sport: "swimming", subSport: "generic" };
    case "walking":
      return { sport: "walking", subSport: "generic" };
    case "hiking":
      return { sport: "hiking", subSport: "generic" };
    default:
      return { sport: "generic", subSport: "generic" };
  }
}

interface ExtractedBlock {
  openTagAttributes: string;
  innerXml: string;
}

/**
 * Linear-time XML element scanner supporting arbitrary optional namespace prefixes
 * (e.g. `<Lap>`, `<tcx:Lap>`, `<ns2:Trackpoint>`) without backtracking regex risk.
 */
function extractTagBlocks(xml: string, localName: string): ExtractedBlock[] {
  const blocks: ExtractedBlock[] = [];
  const lower = xml.toLowerCase();
  const target = localName.toLowerCase();
  let cursor = 0;

  while (cursor < lower.length) {
    const lt = lower.indexOf("<", cursor);
    if (lt === -1) break;

    const nextChar = lower[lt + 1];
    if (nextChar === "/" || nextChar === "!" || nextChar === "?") {
      cursor = lt + 2;
      continue;
    }

    const openEnd = xml.indexOf(">", lt + 1);
    if (openEnd === -1) break;

    // Extract raw tag name up to whitespace, '/', or '>'
    let nameEnd = lt + 1;
    while (nameEnd < openEnd && !isTagDelimiter(lower[nameEnd])) {
      nameEnd += 1;
    }
    const rawTagName = lower.slice(lt + 1, nameEnd);
    const colonIndex = rawTagName.lastIndexOf(":");
    const tagLocal = colonIndex === -1 ? rawTagName : rawTagName.slice(colonIndex + 1);

    if (tagLocal !== target) {
      cursor = lt + 1;
      continue;
    }

    const prefix = colonIndex === -1 ? "" : rawTagName.slice(0, colonIndex + 1);
    const fullTagLower = `${prefix}${target}`;
    const selfClosing = xml[openEnd - 1] === "/";
    const openTagAttributes = xml.slice(
      nameEnd,
      selfClosing ? openEnd - 1 : openEnd,
    );

    if (selfClosing) {
      blocks.push({ openTagAttributes, innerXml: "" });
      cursor = openEnd + 1;
      continue;
    }

    const closeToken = `</${fullTagLower}`;
    let searchFrom = openEnd + 1;
    let closeStart = -1;
    let closeEnd = -1;
    while (searchFrom < lower.length) {
      const idx = lower.indexOf(closeToken, searchFrom);
      if (idx === -1) break;
      const after = lower[idx + closeToken.length];
      if (after === ">" || after === " " || after === "\t" || after === "\n" || after === "\r") {
        const gt = xml.indexOf(">", idx + closeToken.length);
        if (gt !== -1) {
          closeStart = idx;
          closeEnd = gt;
          break;
        }
      }
      searchFrom = idx + closeToken.length;
    }

    if (closeStart === -1 || closeEnd === -1) {
      // Unclosed tag: skip past opening tag to avoid infinite loops on malformed XML
      cursor = openEnd + 1;
      continue;
    }

    blocks.push({
      openTagAttributes,
      innerXml: xml.slice(openEnd + 1, closeStart),
    });
    cursor = closeEnd + 1;
  }

  return blocks;
}

function parseTrackpointBlock(
  innerXml: string,
  lapIndex: number,
): {
  point: ParsedTcxPoint | null;
  skippedEmpty: boolean;
  anomalies: number;
} {
  if (!innerXml.trim()) {
    return { point: null, skippedEmpty: true, anomalies: 0 };
  }

  let anomalies = 0;
  const rawTime = innerXml.match(RE_TIME)?.[1]?.trim();
  const parsedTimeMs = rawTime ? Date.parse(rawTime) : Number.NaN;
  const timestampMs = Number.isFinite(parsedTimeMs) ? parsedTimeMs : undefined;

  const latParsed = parseFiniteRaw(innerXml.match(RE_LAT)?.[1]);
  const lonParsed = parseFiniteRaw(innerXml.match(RE_LON)?.[1]);
  let lat: number | undefined;
  let lon: number | undefined;
  if (latParsed.wasMalformed || lonParsed.wasMalformed) {
    anomalies += 1;
  } else if (latParsed.value !== undefined && lonParsed.value !== undefined) {
    if (
      latParsed.value >= -90 &&
      latParsed.value <= 90 &&
      lonParsed.value >= -180 &&
      lonParsed.value <= 180
    ) {
      lat = latParsed.value;
      lon = lonParsed.value;
    } else {
      anomalies += 1;
    }
  }

  const altParsed = parseFiniteRaw(innerXml.match(RE_ALT)?.[1]);
  let altitude: number | undefined;
  if (altParsed.wasMalformed) {
    anomalies += 1;
  } else if (altParsed.value !== undefined) {
    if (altParsed.value >= -500 && altParsed.value <= 10_000) {
      altitude = altParsed.value;
    } else {
      anomalies += 1;
    }
  }

  const distParsed = parseFiniteRaw(innerXml.match(RE_DIST)?.[1]);
  let distanceMeters: number | undefined;
  if (distParsed.wasMalformed) {
    anomalies += 1;
  } else if (distParsed.value !== undefined) {
    if (distParsed.value >= 0) {
      distanceMeters = distParsed.value;
    } else {
      anomalies += 1;
    }
  }

  const hrRaw =
    innerXml.match(RE_HR_NESTED)?.[1] ?? innerXml.match(RE_HR_DIRECT)?.[1];
  const hrParsed = parseFiniteRaw(hrRaw);
  let heartRate: number | undefined;
  if (hrParsed.wasMalformed) {
    anomalies += 1;
  } else if (hrParsed.value !== undefined) {
    if (hrParsed.value >= 20 && hrParsed.value <= 254) {
      heartRate = Math.round(hrParsed.value);
    } else {
      anomalies += 1;
    }
  }

  const cadRaw =
    innerXml.match(RE_RUN_CADENCE)?.[1] ?? innerXml.match(RE_CADENCE)?.[1];
  const cadParsed = parseFiniteRaw(cadRaw);
  let cadence: number | undefined;
  if (cadParsed.wasMalformed) {
    anomalies += 1;
  } else if (cadParsed.value !== undefined) {
    if (cadParsed.value >= 0 && cadParsed.value <= 254) {
      cadence = Math.round(cadParsed.value);
    } else {
      anomalies += 1;
    }
  }

  const powerParsed = parseFiniteRaw(innerXml.match(RE_WATTS)?.[1]);
  let power: number | undefined;
  if (powerParsed.wasMalformed) {
    anomalies += 1;
  } else if (powerParsed.value !== undefined) {
    if (powerParsed.value >= 0 && powerParsed.value <= FIT_UINT16_MAX) {
      power = Math.round(powerParsed.value);
    } else {
      anomalies += 1;
    }
  }

  const speedParsed = parseFiniteRaw(innerXml.match(RE_SPEED)?.[1]);
  let speedMps: number | undefined;
  if (speedParsed.wasMalformed) {
    anomalies += 1;
  } else if (speedParsed.value !== undefined) {
    if (speedParsed.value >= 0 && speedParsed.value <= 100) {
      speedMps = speedParsed.value;
    } else {
      anomalies += 1;
    }
  }

  const hasAnySignal =
    (lat !== undefined && lon !== undefined) ||
    altitude !== undefined ||
    distanceMeters !== undefined ||
    heartRate !== undefined ||
    cadence !== undefined ||
    power !== undefined ||
    speedMps !== undefined;

  if (!hasAnySignal) {
    return { point: null, skippedEmpty: true, anomalies };
  }

  return {
    point: {
      lapIndex,
      rawTime,
      timestampMs,
      lat,
      lon,
      altitude,
      distanceMeters,
      heartRate,
      cadence,
      power,
      speedMps,
    },
    skippedEmpty: false,
    anomalies,
  };
}

function computeDistanceAndElevation(points: ReadonlyArray<ParsedTcxPoint>): {
  distanceMeters: number;
  ascentMeters: number;
  descentMeters: number;
  hasElevation: boolean;
} {
  let haversineDistance = 0;
  let maxDeclaredDistance = 0;
  let ascentMeters = 0;
  let descentMeters = 0;
  let hasElevation = false;
  let prevLat: number | undefined;
  let prevLon: number | undefined;
  let prevAlt: number | undefined;

  for (const pt of points) {
    if (pt.distanceMeters !== undefined && pt.distanceMeters > maxDeclaredDistance) {
      maxDeclaredDistance = pt.distanceMeters;
    }
    if (pt.lat !== undefined && pt.lon !== undefined) {
      if (prevLat !== undefined && prevLon !== undefined) {
        haversineDistance += haversineMeters(prevLat, prevLon, pt.lat, pt.lon);
      }
      prevLat = pt.lat;
      prevLon = pt.lon;
    }
    if (pt.altitude !== undefined) {
      hasElevation = true;
      if (prevAlt !== undefined) {
        const delta = pt.altitude - prevAlt;
        if (delta > 0) ascentMeters += delta;
        else if (delta < 0) descentMeters += -delta;
      }
      prevAlt = pt.altitude;
    }
  }

  const distanceMeters =
    maxDeclaredDistance > 0
      ? Math.round(maxDeclaredDistance * 100) / 100
      : Math.round(haversineDistance * 100) / 100;

  return {
    distanceMeters,
    ascentMeters: Math.round(ascentMeters),
    descentMeters: Math.round(descentMeters),
    hasElevation,
  };
}

/**
 * Cleans and parses raw TCX XML (tolerating UTF-8 BOM, namespace prefixes,
 * empty trackpoints, NaN anomalies, and missing/out-of-order timestamps).
 * Returns null if the input is not a valid TCX with at least one usable trackpoint.
 */
export function parseTcxForFit(rawXml: string): ParsedTcxActivity | null {
  if (!rawXml) return null;
  const cleaned = cleanXmlText(rawXml);
  if (!cleaned) return null;

  if (
    !/<(?:[a-z0-9_-]+:)?(?:trainingcenterdatabase|activities|courses|activity|trackpoint)\b/i.test(
      cleaned,
    )
  ) {
    return null;
  }

  const isCourse =
    /<(?:[a-z0-9_-]+:)?Courses\b/i.test(cleaned) &&
    !/<(?:[a-z0-9_-]+:)?Activities\b/i.test(cleaned);

  const activityBlocks = extractTagBlocks(cleaned, "Activity");
  const rawSport = activityBlocks[0]?.openTagAttributes.match(RE_ATTR_SPORT)?.[1];
  const rawNameMatch = cleaned.match(RE_ACTIVITY_NAME)?.[1];
  const activityName = rawNameMatch ? decodeXmlEntities(rawNameMatch) : undefined;
  const sportKey = normalizeSportKey(rawSport, activityName, isCourse);

  const lapBlocks = extractTagBlocks(cleaned, "Lap");
  const points: ParsedTcxPoint[] = [];
  const laps: ParsedTcxLap[] = [];
  let skippedEmptyPoints = 0;
  let sanitizedAnomalyCount = 0;

  if (lapBlocks.length > 0) {
    for (const lapBlock of lapBlocks) {
      const startPointIndex = points.length;
      const trackpoints = extractTagBlocks(lapBlock.innerXml, "Trackpoint");
      const currentLapIndex = laps.length;
      for (const tp of trackpoints) {
        const parsed = parseTrackpointBlock(tp.innerXml, currentLapIndex);
        if (parsed.skippedEmpty) {
          skippedEmptyPoints += 1;
        }
        sanitizedAnomalyCount += parsed.anomalies;
        if (parsed.point) {
          points.push(parsed.point);
        }
      }
      if (points.length > startPointIndex) {
        const lapHeaderXml = lapBlock.innerXml.split(
          /<(?:[a-z0-9_-]+:)?Track\b/i,
        )[0] ?? "";
        const declaredTotalTime = parseFiniteRaw(
          lapHeaderXml.match(RE_LAP_TOTAL_TIME)?.[1],
        ).value;
        const declaredDistance = parseFiniteRaw(
          lapHeaderXml.match(RE_DIST)?.[1],
        ).value;
        const declaredCalories = parseFiniteRaw(
          lapHeaderXml.match(RE_LAP_CALORIES)?.[1],
        ).value;
        const declaredAvgHr = parseFiniteRaw(
          lapHeaderXml.match(RE_LAP_AVG_HR)?.[1],
        ).value;
        const declaredMaxHr = parseFiniteRaw(
          lapHeaderXml.match(RE_LAP_MAX_HR)?.[1],
        ).value;
        const declaredCadence = parseFiniteRaw(
          lapHeaderXml.match(RE_CADENCE)?.[1],
        ).value;
        const triggerMethod = lapHeaderXml.match(RE_LAP_TRIGGER)?.[1]?.trim();

        laps.push({
          index: currentLapIndex,
          startTimeRaw: lapBlock.openTagAttributes.match(RE_ATTR_START_TIME)?.[1],
          declaredTotalTimeSeconds:
            declaredTotalTime !== undefined && declaredTotalTime >= 0
              ? declaredTotalTime
              : undefined,
          declaredDistanceMeters:
            declaredDistance !== undefined && declaredDistance >= 0
              ? declaredDistance
              : undefined,
          declaredCalories:
            declaredCalories !== undefined && declaredCalories >= 0
              ? Math.round(declaredCalories)
              : undefined,
          declaredAvgHeartRate:
            declaredAvgHr !== undefined && declaredAvgHr >= 20 && declaredAvgHr <= 254
              ? Math.round(declaredAvgHr)
              : undefined,
          declaredMaxHeartRate:
            declaredMaxHr !== undefined && declaredMaxHr >= 20 && declaredMaxHr <= 254
              ? Math.round(declaredMaxHr)
              : undefined,
          declaredCadence:
            declaredCadence !== undefined && declaredCadence >= 0 && declaredCadence <= 254
              ? Math.round(declaredCadence)
              : undefined,
          triggerMethod,
          startPointIndex,
          endPointIndex: points.length - 1,
        });
      }
    }
  } else {
    const trackpoints = extractTagBlocks(cleaned, "Trackpoint");
    for (const tp of trackpoints) {
      const parsed = parseTrackpointBlock(tp.innerXml, 0);
      if (parsed.skippedEmpty) {
        skippedEmptyPoints += 1;
      }
      sanitizedAnomalyCount += parsed.anomalies;
      if (parsed.point) {
        points.push(parsed.point);
      }
    }
    if (points.length > 0) {
      laps.push({
        index: 0,
        startPointIndex: 0,
        endPointIndex: points.length - 1,
      });
    }
  }

  if (points.length === 0) {
    return null;
  }

  const gpsPoints = points.filter(
    (pt): pt is ParsedTcxPoint & { lat: number; lon: number } =>
      pt.lat !== undefined && pt.lon !== undefined,
  );
  const gpsPointCount = gpsPoints.length;
  const hasGps = gpsPointCount > 0;
  const hasHeartRate = points.some((pt) => pt.heartRate !== undefined);
  const hasCadence = points.some((pt) => pt.cadence !== undefined);
  const hasPower = points.some((pt) => pt.power !== undefined);

  const tsAnalysis = analyzeTrackTimestamps(points.map((pt) => pt.rawTime));
  const stats = computeDistanceAndElevation(points);

  let durationSeconds = 0;
  let distanceMeters = stats.distanceMeters;
  let ascentMeters = stats.ascentMeters;
  let descentMeters = stats.descentMeters;
  let hasElevation = stats.hasElevation;

  if (tsAnalysis.needsSyntheticTimestamps) {
    if (hasGps) {
      const preview = synthesizeTrackTimeline(
        gpsPoints.map((pt) => ({
          lat: pt.lat,
          lon: pt.lon,
          altitude: pt.altitude,
        })),
        { flatPaceSecPerKm: DEFAULT_FLAT_PACE_SEC_PER_KM },
      );
      distanceMeters = preview.totalDistanceMeters;
      ascentMeters = preview.totalAscentMeters;
      descentMeters = preview.totalDescentMeters;
      hasElevation = preview.hasElevation;
      durationSeconds = preview.totalElapsedSeconds;
    } else {
      const declaredTotal = laps.reduce(
        (sum, lap) => sum + (lap.declaredTotalTimeSeconds ?? 0),
        0,
      );
      durationSeconds =
        declaredTotal > 0 ? Math.round(declaredTotal) : Math.max(1, points.length - 1);
    }
  } else {
    const firstMs = points[0]!.timestampMs!;
    const lastMs = points[points.length - 1]!.timestampMs!;
    durationSeconds = Math.max(0, Math.round((lastMs - firstMs) / 1000));
  }

  return {
    points,
    laps,
    sportKey,
    rawSport,
    activityName,
    pointCount: points.length,
    gpsPointCount,
    validTimestampCount: tsAnalysis.validCount,
    needsSyntheticTimestamps: tsAnalysis.needsSyntheticTimestamps,
    hasGps,
    hasElevation,
    hasHeartRate,
    hasCadence,
    hasPower,
    distanceMeters,
    ascentMeters,
    descentMeters,
    durationSeconds,
    skippedEmptyPoints,
    sanitizedAnomalyCount,
  };
}

/**
 * Adapts a parsed timeless TCX into the shape expected by `TimelessGpxPacePanel`
 * so both converters share the exact same grade-adjusted pace controls.
 */
export function toTimelessPaceTarget(parsed: ParsedTcxActivity): ParsedTimelessGpx {
  const gpsPoints = parsed.points
    .filter(
      (pt): pt is ParsedTcxPoint & { lat: number; lon: number } =>
        pt.lat !== undefined && pt.lon !== undefined,
    )
    .map((pt) => ({
      lat: pt.lat,
      lon: pt.lon,
      altitude: pt.altitude,
      rawTime: pt.rawTime,
      heartRate: pt.heartRate,
      cadence: pt.cadence,
      power: pt.power,
    }));

  return {
    points: gpsPoints,
    pointCount: parsed.pointCount,
    validTimestampCount: parsed.validTimestampCount,
    needsSyntheticTimestamps: parsed.needsSyntheticTimestamps,
    hasElevation: parsed.hasElevation,
    distanceMeters: parsed.distanceMeters,
    ascentMeters: parsed.ascentMeters,
    descentMeters: parsed.descentMeters,
    trackName: parsed.activityName,
    sport: parsed.rawSport ?? parsed.sportKey,
  };
}

function degreesToSemicircles(degrees: number): number {
  return Math.round(degrees * SEMICIRCLE_SCALE);
}

interface ResolvedPoint {
  lapIndex: number;
  timestamp: Date;
  lat?: number;
  lon?: number;
  altitude?: number;
  distanceMeters: number;
  speedMps: number;
  heartRate?: number;
  cadence?: number;
  power?: number;
}

function averageRounded(values: number[]): number | undefined {
  if (values.length === 0) return undefined;
  return Math.round(values.reduce((sum, v) => sum + v, 0) / values.length);
}

function maxRounded(values: number[]): number | undefined {
  if (values.length === 0) return undefined;
  let max = values[0]!;
  for (let i = 1; i < values.length; i += 1) {
    if (values[i]! > max) max = values[i]!;
  }
  return Math.round(max);
}

function buildResolvedTimeline(
  parsed: ParsedTcxActivity,
  flatPaceSecPerKm: number,
  startTime?: Date,
): {
  resolved: ResolvedPoint[];
  synthesizedTimeline?: SynthesizedTrackTimeline;
  totalDistanceMeters: number;
  totalElapsedSeconds: number;
  avgSpeedMps: number;
  maxSpeedMps: number;
  totalAscentMeters: number;
  totalDescentMeters: number;
} {
  if (parsed.needsSyntheticTimestamps && parsed.hasGps) {
    const gpsIndices: number[] = [];
    const gpsSource: Array<{ lat: number; lon: number; altitude?: number }> = [];
    for (let i = 0; i < parsed.points.length; i += 1) {
      const pt = parsed.points[i]!;
      if (pt.lat !== undefined && pt.lon !== undefined) {
        gpsIndices.push(i);
        gpsSource.push({ lat: pt.lat, lon: pt.lon, altitude: pt.altitude });
      }
    }

    const timeline = synthesizeTrackTimeline(gpsSource, {
      flatPaceSecPerKm,
      startTime,
    });

    const resolved: ResolvedPoint[] = [];
    for (let j = 0; j < gpsIndices.length; j += 1) {
      const src = parsed.points[gpsIndices[j]!]!;
      const synth = timeline.points[j]!;
      resolved.push({
        lapIndex: src.lapIndex,
        timestamp: synth.timestamp,
        lat: src.lat,
        lon: src.lon,
        altitude: src.altitude,
        distanceMeters: synth.distanceMeters,
        speedMps: synth.speedMps,
        heartRate: src.heartRate,
        cadence: src.cadence,
        power: src.power,
      });
    }

    return {
      resolved,
      synthesizedTimeline: timeline,
      totalDistanceMeters: timeline.totalDistanceMeters,
      totalElapsedSeconds: timeline.totalElapsedSeconds,
      avgSpeedMps: timeline.avgSpeedMps,
      maxSpeedMps: timeline.maxSpeedMps,
      totalAscentMeters: timeline.totalAscentMeters,
      totalDescentMeters: timeline.totalDescentMeters,
    };
  }

  // Timestamped TCX or indoor timeless fallback
  const fallbackStart = startTime ?? defaultSyntheticStartTime();
  const fallbackStartSec = Math.floor(fallbackStart.getTime() / 1000);
  let cumulativeDistance = 0;
  let totalAscent = 0;
  let totalDescent = 0;
  let maxSpeedMps = 0;
  let prevLat: number | undefined;
  let prevLon: number | undefined;
  let prevAlt: number | undefined;
  let prevTsMs: number | undefined;

  const resolved: ResolvedPoint[] = [];

  for (let i = 0; i < parsed.points.length; i += 1) {
    const pt = parsed.points[i]!;
    let tsMs: number;
    if (!parsed.needsSyntheticTimestamps && pt.timestampMs !== undefined) {
      tsMs = pt.timestampMs;
      if (prevTsMs !== undefined && tsMs < prevTsMs) {
        tsMs = prevTsMs;
      }
    } else {
      tsMs = (fallbackStartSec + i) * 1000;
    }

    let stepDist = 0;
    if (pt.lat !== undefined && pt.lon !== undefined) {
      if (prevLat !== undefined && prevLon !== undefined) {
        stepDist = haversineMeters(prevLat, prevLon, pt.lat, pt.lon);
      }
      prevLat = pt.lat;
      prevLon = pt.lon;
    }

    if (pt.distanceMeters !== undefined && pt.distanceMeters >= cumulativeDistance) {
      stepDist = pt.distanceMeters - cumulativeDistance;
      cumulativeDistance = pt.distanceMeters;
    } else {
      cumulativeDistance += stepDist;
    }

    if (pt.altitude !== undefined) {
      if (prevAlt !== undefined) {
        const dAlt = pt.altitude - prevAlt;
        if (dAlt > 0) totalAscent += dAlt;
        else if (dAlt < 0) totalDescent += -dAlt;
      }
      prevAlt = pt.altitude;
    }

    let speedMps = pt.speedMps ?? 0;
    if (pt.speedMps === undefined && prevTsMs !== undefined) {
      const dtSec = (tsMs - prevTsMs) / 1000;
      if (dtSec > 0 && stepDist >= 0) {
        speedMps = Math.min(35, stepDist / dtSec);
      }
    }
    if (speedMps > maxSpeedMps) maxSpeedMps = speedMps;

    resolved.push({
      lapIndex: pt.lapIndex,
      timestamp: new Date(tsMs),
      lat: pt.lat,
      lon: pt.lon,
      altitude: pt.altitude,
      distanceMeters: Math.round(cumulativeDistance * 100) / 100,
      speedMps: Math.round(speedMps * 1000) / 1000,
      heartRate: pt.heartRate,
      cadence: pt.cadence,
      power: pt.power,
    });
    prevTsMs = tsMs;
  }

  if (resolved.length > 1 && resolved[0]!.speedMps === 0 && resolved[1]!.speedMps > 0) {
    resolved[0]!.speedMps = resolved[1]!.speedMps;
  }

  const startMs = resolved[0]!.timestamp.getTime();
  const endMs = resolved[resolved.length - 1]!.timestamp.getTime();
  const totalElapsedSeconds = Math.max(0, Math.round((endMs - startMs) / 1000));
  const totalDistanceMeters = Math.round(cumulativeDistance * 100) / 100;
  const avgSpeedMps =
    totalElapsedSeconds > 0
      ? Math.round((totalDistanceMeters / totalElapsedSeconds) * 1000) / 1000
      : 0;

  return {
    resolved,
    totalDistanceMeters,
    totalElapsedSeconds,
    avgSpeedMps,
    maxSpeedMps: Math.round(Math.max(maxSpeedMps, avgSpeedMps) * 1000) / 1000,
    totalAscentMeters: Math.round(totalAscent),
    totalDescentMeters: Math.round(totalDescent),
  };
}

/**
 * Converts a parsed TCX activity into a spec-compliant Garmin FIT 2.0 binary,
 * preserving GPS, elevation, heart rate, cadence, power, laps, and sport type.
 * For timeless TCX files, synthesizes monotonic grade-adjusted timestamps via
 * `@shared/timeless-gpx-pacing`.
 */
export function convertParsedTcxToFit(
  parsed: ParsedTcxActivity,
  options: {
    flatPaceSecPerKm?: number;
    startTime?: Date;
  } = {},
): TcxToFitResult {
  if (parsed.points.length === 0) {
    throw new Error("TCX contains no valid trackpoints");
  }

  const flatPaceSecPerKm = clampFlatPaceSecPerKm(options.flatPaceSecPerKm);
  const built = buildResolvedTimeline(parsed, flatPaceSecPerKm, options.startTime);
  const { resolved } = built;

  // For single-lap timeless GPS routes without per-lap calorie metadata, reuse PR #208's
  // zero-dependency FIT 2.0 encoder directly.
  if (
    parsed.needsSyntheticTimestamps &&
    built.synthesizedTimeline &&
    parsed.laps.length <= 1 &&
    resolved.every((pt) => pt.lat !== undefined && pt.lon !== undefined)
  ) {
    const bytes = encodeSynthesizedActivityFit({
      timeline: built.synthesizedTimeline,
      sport: parsed.sportKey === "trail_running" ? "running" : parsed.sportKey,
      subSport: parsed.sportKey === "trail_running" ? "trail" : "generic",
      records: resolved.map((pt) => ({
        timestamp: pt.timestamp,
        lat: pt.lat!,
        lon: pt.lon!,
        distanceMeters: pt.distanceMeters,
        speedMps: pt.speedMps,
        altitudeMeters: pt.altitude,
        heartRate: pt.heartRate,
        cadence: pt.cadence,
        power: pt.power,
      })),
    });

    return {
      bytes,
      summary: {
        sportKey: parsed.sportKey,
        distanceMeters: built.totalDistanceMeters,
        durationSeconds: built.totalElapsedSeconds,
        ascentMeters: parsed.hasElevation ? built.totalAscentMeters : null,
        descentMeters: parsed.hasElevation ? built.totalDescentMeters : null,
        hasElevation: parsed.hasElevation,
        hasGps: parsed.hasGps,
        gpsPointCount: resolved.length,
        recordCount: resolved.length,
        hasHeartRate: parsed.hasHeartRate,
        hasCadence: parsed.hasCadence,
        hasPower: parsed.hasPower,
        lapCount: 1,
        usedSyntheticTimestamps: true,
        skippedEmptyPoints: parsed.skippedEmptyPoints,
        sanitizedAnomalyCount: parsed.sanitizedAnomalyCount,
        flatPaceSecPerKm,
      },
    };
  }

  // Full multi-lap / sensor-rich FIT 2.0 encoding via @garmin/fitsdk Encoder
  const encoder = new Encoder();
  const startTime = resolved[0]!.timestamp;
  const endTime = resolved[resolved.length - 1]!.timestamp;
  const fitSport = mapSportToFit(parsed.sportKey);

  const fileIdMesg: FileIdMesg = {
    type: "activity",
    manufacturer: "development",
    product: 0,
    timeCreated: startTime,
  };
  encoder.onMesg(Profile.MesgNum.FILE_ID, fileIdMesg);

  const startEvent: EventMesg = {
    timestamp: startTime,
    event: "timer",
    eventType: "start",
    eventGroup: 0,
  };
  encoder.onMesg(Profile.MesgNum.EVENT, startEvent);

  for (const pt of resolved) {
    const recordMesg: RecordMesg = {
      timestamp: pt.timestamp,
      distance: pt.distanceMeters,
      enhancedSpeed: pt.speedMps,
    };
    if (pt.lat !== undefined && pt.lon !== undefined) {
      recordMesg.positionLat = degreesToSemicircles(pt.lat);
      recordMesg.positionLong = degreesToSemicircles(pt.lon);
    }
    if (pt.altitude !== undefined) {
      recordMesg.enhancedAltitude = Math.round(pt.altitude * 10) / 10;
    }
    if (pt.heartRate !== undefined) {
      recordMesg.heartRate = pt.heartRate;
    }
    if (pt.cadence !== undefined) {
      recordMesg.cadence = pt.cadence;
    }
    if (pt.power !== undefined) {
      recordMesg.power = pt.power;
    }
    encoder.onMesg(Profile.MesgNum.RECORD, recordMesg);
  }

  const stopEvent: EventMesg = {
    timestamp: endTime,
    event: "timer",
    eventType: "stopAll",
    eventGroup: 0,
  };
  encoder.onMesg(Profile.MesgNum.EVENT, stopEvent);

  // Group resolved records by lap index to preserve multi-lap splits cleanly
  const lapGroups = new Map<number, ResolvedPoint[]>();
  for (const pt of resolved) {
    const bucket = lapGroups.get(pt.lapIndex);
    if (bucket) bucket.push(pt);
    else lapGroups.set(pt.lapIndex, [pt]);
  }
  const orderedLapEntries = [...lapGroups.entries()].sort((a, b) => a[0] - b[0]);

  let totalCaloriesSum = 0;
  let hasCalories = false;

  orderedLapEntries.forEach(([lapIdx, lapPoints], messageIndex) => {
    const lapMeta = parsed.laps[lapIdx];
    const lapFirst = lapPoints[0]!;
    const lapLast = lapPoints[lapPoints.length - 1]!;
    const lapDuration = Math.max(
      0,
      Math.round((lapLast.timestamp.getTime() - lapFirst.timestamp.getTime()) / 1000),
    );
    const lapDistance = Math.max(
      0,
      Math.round((lapLast.distanceMeters - lapFirst.distanceMeters) * 100) / 100,
    );
    const lapAvgSpeed =
      lapDuration > 0
        ? Math.round((lapDistance / lapDuration) * 1000) / 1000
        : built.avgSpeedMps;
    const lapMaxSpeed = lapPoints.reduce(
      (max, p) => (p.speedMps > max ? p.speedMps : max),
      lapAvgSpeed,
    );

    const lapHrs = lapPoints
      .map((p) => p.heartRate)
      .filter((v): v is number => v !== undefined);
    const lapCads = lapPoints
      .map((p) => p.cadence)
      .filter((v): v is number => v !== undefined);
    const lapPowers = lapPoints
      .map((p) => p.power)
      .filter((v): v is number => v !== undefined);

    let lapAscent = 0;
    let lapDescent = 0;
    let lapHasAlt = false;
    let prevAlt: number | undefined;
    for (const p of lapPoints) {
      if (p.altitude !== undefined) {
        lapHasAlt = true;
        if (prevAlt !== undefined) {
          const d = p.altitude - prevAlt;
          if (d > 0) lapAscent += d;
          else if (d < 0) lapDescent += -d;
        }
        prevAlt = p.altitude;
      }
    }

    const firstGps = lapPoints.find(
      (p) => p.lat !== undefined && p.lon !== undefined,
    );
    const lastGps = [...lapPoints]
      .reverse()
      .find((p) => p.lat !== undefined && p.lon !== undefined);

    const lapMesg: LapMesg = {
      messageIndex,
      timestamp: lapLast.timestamp,
      event: "lap",
      eventType: "stop",
      startTime: lapFirst.timestamp,
      totalElapsedTime: lapDuration,
      totalTimerTime: lapDuration,
      totalDistance: lapDistance,
      sport: fitSport.sport,
      subSport: fitSport.subSport,
      enhancedAvgSpeed: lapAvgSpeed,
      enhancedMaxSpeed: Math.round(lapMaxSpeed * 1000) / 1000,
    };

    if (firstGps) {
      lapMesg.startPositionLat = degreesToSemicircles(firstGps.lat!);
      lapMesg.startPositionLong = degreesToSemicircles(firstGps.lon!);
    }
    if (lastGps) {
      lapMesg.endPositionLat = degreesToSemicircles(lastGps.lat!);
      lapMesg.endPositionLong = degreesToSemicircles(lastGps.lon!);
    }
    if (lapHasAlt) {
      lapMesg.totalAscent = Math.min(FIT_UINT16_MAX, Math.round(lapAscent));
      lapMesg.totalDescent = Math.min(FIT_UINT16_MAX, Math.round(lapDescent));
    }
    const avgHr = averageRounded(lapHrs) ?? lapMeta?.declaredAvgHeartRate;
    const maxHr = maxRounded(lapHrs) ?? lapMeta?.declaredMaxHeartRate;
    if (avgHr !== undefined) lapMesg.avgHeartRate = avgHr;
    if (maxHr !== undefined) lapMesg.maxHeartRate = maxHr;

    const avgCad = averageRounded(lapCads) ?? lapMeta?.declaredCadence;
    const maxCad = maxRounded(lapCads);
    if (avgCad !== undefined) lapMesg.avgCadence = avgCad;
    if (maxCad !== undefined) lapMesg.maxCadence = maxCad;

    const avgPow = averageRounded(lapPowers);
    const maxPow = maxRounded(lapPowers);
    if (avgPow !== undefined) lapMesg.avgPower = avgPow;
    if (maxPow !== undefined) lapMesg.maxPower = maxPow;

    if (lapMeta?.declaredCalories !== undefined) {
      lapMesg.totalCalories = Math.min(FIT_UINT16_MAX, lapMeta.declaredCalories);
      totalCaloriesSum += lapMeta.declaredCalories;
      hasCalories = true;
    }

    encoder.onMesg(Profile.MesgNum.LAP, lapMesg);
  });

  const allHrs = resolved
    .map((p) => p.heartRate)
    .filter((v): v is number => v !== undefined);
  const allCads = resolved
    .map((p) => p.cadence)
    .filter((v): v is number => v !== undefined);
  const allPowers = resolved
    .map((p) => p.power)
    .filter((v): v is number => v !== undefined);
  const firstSessionGps = resolved.find(
    (p) => p.lat !== undefined && p.lon !== undefined,
  );

  const sessionMesg: SessionMesg = {
    messageIndex: 0,
    timestamp: endTime,
    event: "session",
    eventType: "stop",
    startTime,
    sport: fitSport.sport,
    subSport: fitSport.subSport,
    totalElapsedTime: built.totalElapsedSeconds,
    totalTimerTime: built.totalElapsedSeconds,
    totalDistance: built.totalDistanceMeters,
    firstLapIndex: 0,
    numLaps: orderedLapEntries.length,
    trigger: "activityEnd",
    enhancedAvgSpeed: built.avgSpeedMps,
    enhancedMaxSpeed: built.maxSpeedMps,
  };

  if (firstSessionGps) {
    sessionMesg.startPositionLat = degreesToSemicircles(firstSessionGps.lat!);
    sessionMesg.startPositionLong = degreesToSemicircles(firstSessionGps.lon!);
  }
  if (parsed.hasElevation) {
    sessionMesg.totalAscent = Math.min(FIT_UINT16_MAX, built.totalAscentMeters);
    sessionMesg.totalDescent = Math.min(FIT_UINT16_MAX, built.totalDescentMeters);
  }
  const sessionAvgHr = averageRounded(allHrs);
  const sessionMaxHr = maxRounded(allHrs);
  if (sessionAvgHr !== undefined) sessionMesg.avgHeartRate = sessionAvgHr;
  if (sessionMaxHr !== undefined) sessionMesg.maxHeartRate = sessionMaxHr;

  const sessionAvgCad = averageRounded(allCads);
  const sessionMaxCad = maxRounded(allCads);
  if (sessionAvgCad !== undefined) sessionMesg.avgCadence = sessionAvgCad;
  if (sessionMaxCad !== undefined) sessionMesg.maxCadence = sessionMaxCad;

  const sessionAvgPow = averageRounded(allPowers);
  const sessionMaxPow = maxRounded(allPowers);
  if (sessionAvgPow !== undefined) sessionMesg.avgPower = sessionAvgPow;
  if (sessionMaxPow !== undefined) sessionMesg.maxPower = sessionMaxPow;

  if (hasCalories) {
    sessionMesg.totalCalories = Math.min(FIT_UINT16_MAX, totalCaloriesSum);
  }

  encoder.onMesg(Profile.MesgNum.SESSION, sessionMesg);

  const activityMesg: ActivityMesg = {
    timestamp: endTime,
    totalTimerTime: built.totalElapsedSeconds,
    numSessions: 1,
    type: "manual",
    event: "activity",
    eventType: "stop",
  };
  encoder.onMesg(Profile.MesgNum.ACTIVITY, activityMesg);

  const bytes = encoder.close();

  return {
    bytes,
    summary: {
      sportKey: parsed.sportKey,
      distanceMeters: built.totalDistanceMeters,
      durationSeconds: built.totalElapsedSeconds,
      ascentMeters: parsed.hasElevation ? built.totalAscentMeters : null,
      descentMeters: parsed.hasElevation ? built.totalDescentMeters : null,
      hasElevation: parsed.hasElevation,
      hasGps: parsed.hasGps,
      gpsPointCount: resolved.filter(
        (p) => p.lat !== undefined && p.lon !== undefined,
      ).length,
      recordCount: resolved.length,
      hasHeartRate: parsed.hasHeartRate,
      hasCadence: parsed.hasCadence,
      hasPower: parsed.hasPower,
      lapCount: orderedLapEntries.length,
      usedSyntheticTimestamps: parsed.needsSyntheticTimestamps,
      skippedEmptyPoints: parsed.skippedEmptyPoints,
      sanitizedAnomalyCount: parsed.sanitizedAnomalyCount,
      flatPaceSecPerKm: parsed.needsSyntheticTimestamps
        ? flatPaceSecPerKm
        : undefined,
    },
  };
}

export function convertTcxToFit(
  rawXml: string,
  options: {
    flatPaceSecPerKm?: number;
    startTime?: Date;
  } = {},
): TcxToFitResult {
  const parsed = parseTcxForFit(rawXml);
  if (!parsed) {
    throw new Error("TCX contains no valid trackpoints");
  }
  return convertParsedTcxToFit(parsed, options);
}

/**
 * Generates a realistic, compact (<25 KB) sample TCX file containing a scenic
 * 5 km Chamonix valley loop with GPS, elevation relief, heart rate, cadence,
 * power, and 5 kilometer laps so users can verify conversion & 3D preview in one click.
 */
export function buildSampleTcxXml(): string {
  const startMs = Date.parse("2026-10-12T07:15:00.000Z");
  // Compact 60-point scenic mountain-valley loop (~5.0 km, +118 m gain, 5 laps, <26 KB)
  const totalPoints = 60;
  const lapsCount = 5;
  const pointsPerLap = totalPoints / lapsCount;

  interface SamplePt {
    tsIso: string;
    lat: number;
    lon: number;
    alt: number;
    dist: number;
    hr: number;
    cad: number;
    watts: number;
  }

  const pts: SamplePt[] = [];
  let cumDist = 0;
  let elapsedSec = 0;
  let prevLat = 0;
  let prevLon = 0;

  for (let i = 0; i < totalPoints; i += 1) {
    const t = i / (totalPoints - 1);
    const angle = t * Math.PI * 2;
    // Irregular organic loop above Chamonix Les Praz (real alpine Terrarium DEM)
    const lat =
      45.9415 +
      0.0072 * Math.sin(angle) +
      0.0014 * Math.sin(angle * 2 + 0.5);
    const lon =
      6.8835 +
      0.0098 * Math.cos(angle) -
      0.0018 * Math.sin(angle * 3);
    const alt =
      1068 +
      98 * Math.sin(t * Math.PI) +
      16 * Math.sin(t * Math.PI * 3);

    if (i > 0) {
      const seg = haversineMeters(prevLat, prevLon, lat, lon);
      cumDist += seg;
      const grade = (alt - pts[i - 1]!.alt) / Math.max(10, seg);
      const speedMps = Math.max(2.35, Math.min(3.65, 3.15 - grade * 3.8));
      elapsedSec += Math.max(1, Math.round(seg / speedMps));
    }

    const hr = Math.round(
      142 + 24 * Math.sin(t * Math.PI) + 5 * Math.sin(i * 0.4),
    );
    const cad = Math.round(86 + 3 * Math.cos(t * Math.PI * 2));
    const watts = Math.round(
      248 + 46 * Math.sin(t * Math.PI) + 12 * Math.sin(i * 0.35),
    );

    pts.push({
      tsIso: new Date(startMs + elapsedSec * 1000).toISOString(),
      lat,
      lon,
      alt: Math.round(alt * 10) / 10,
      dist: Math.round(cumDist * 10) / 10,
      hr,
      cad,
      watts,
    });
    prevLat = lat;
    prevLon = lon;
  }

  const lapXmlParts: string[] = [];
  for (let lap = 0; lap < lapsCount; lap += 1) {
    const startIdx = lap * pointsPerLap;
    const endIdx = Math.min(totalPoints - 1, (lap + 1) * pointsPerLap - 1);
    const slice = pts.slice(startIdx, endIdx + 1);
    const lapStartMs = Date.parse(slice[0]!.tsIso);
    const lapEndMs = Date.parse(slice[slice.length - 1]!.tsIso);
    const lapSec = Math.max(1, Math.round((lapEndMs - lapStartMs) / 1000));
    const lapDist = Math.max(
      0,
      Math.round((slice[slice.length - 1]!.dist - slice[0]!.dist) * 10) / 10,
    );
    const avgHr = Math.round(
      slice.reduce((sum, p) => sum + p.hr, 0) / slice.length,
    );
    const maxHr = Math.max(...slice.map((p) => p.hr));
    const avgCad = Math.round(
      slice.reduce((sum, p) => sum + p.cad, 0) / slice.length,
    );

    const tpLines = slice.map(
      (p) =>
        `<Trackpoint><Time>${p.tsIso}</Time><Position><LatitudeDegrees>${p.lat.toFixed(6)}</LatitudeDegrees><LongitudeDegrees>${p.lon.toFixed(6)}</LongitudeDegrees></Position><AltitudeMeters>${p.alt}</AltitudeMeters><DistanceMeters>${p.dist}</DistanceMeters><HeartRateBpm><Value>${p.hr}</Value></HeartRateBpm><Extensions><ns3:TPX><ns3:RunCadence>${p.cad}</ns3:RunCadence><ns3:Watts>${p.watts}</ns3:Watts></ns3:TPX></Extensions></Trackpoint>`,
    );

    lapXmlParts.push(
      `<Lap StartTime="${slice[0]!.tsIso}"><TotalTimeSeconds>${lapSec}</TotalTimeSeconds><DistanceMeters>${lapDist}</DistanceMeters><Calories>${Math.round(lapDist * 0.068)}</Calories><AverageHeartRateBpm><Value>${avgHr}</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>${maxHr}</Value></MaximumHeartRateBpm><Intensity>Active</Intensity><Cadence>${avgCad}</Cadence><TriggerMethod>Distance</TriggerMethod><Track>${tpLines.join("")}</Track></Lap>`,
    );
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">
  <Activities>
    <Activity Sport="Running">
      <Id>${pts[0]!.tsIso}</Id>
      <Notes>Morning Alpine Valley Run</Notes>
      ${lapXmlParts.join("\n      ")}
    </Activity>
  </Activities>
</TrainingCenterDatabase>`;
}

export function buildSampleTcxFile(): File {
  const xml = buildSampleTcxXml();
  return new File([xml], SAMPLE_TCX_FILENAME, {
    type: "application/vnd.garmin.tcx+xml",
  });
}

export function formatFitFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function formatActivityDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${minutes}:${String(secs).padStart(2, "0")}`;
}

export function formatActivityDistance(meters: number): string {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(2)} km`;
  }
  return `${Math.round(meters)} m`;
}
