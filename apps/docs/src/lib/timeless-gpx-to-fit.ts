import {
  analyzeTrackTimestamps,
  clampFlatPaceSecPerKm,
  DEFAULT_FLAT_PACE_SEC_PER_KM,
  encodeSynthesizedActivityFit,
  formatPaceClock,
  isValidFlatPaceSecPerKm,
  kmPaceToMilePace,
  MAX_FLAT_PACE_SEC_PER_KM,
  milePaceToKmPace,
  MIN_FLAT_PACE_SEC_PER_KM,
  parsePaceClock,
  synthesizeTrackTimeline,
  type PaceUnit,
  type SynthesizedTrackTimeline,
} from "@shared/timeless-gpx-pacing";

export {
  clampFlatPaceSecPerKm,
  DEFAULT_FLAT_PACE_SEC_PER_KM,
  formatPaceClock,
  isValidFlatPaceSecPerKm,
  kmPaceToMilePace,
  MAX_FLAT_PACE_SEC_PER_KM,
  milePaceToKmPace,
  MIN_FLAT_PACE_SEC_PER_KM,
  parsePaceClock,
  type PaceUnit,
};

export interface ParsedGpxPoint {
  lat: number;
  lon: number;
  altitude?: number;
  rawTime?: string;
  heartRate?: number;
  cadence?: number;
  power?: number;
  temperature?: number;
}

export interface ParsedTimelessGpx {
  points: ParsedGpxPoint[];
  pointCount: number;
  validTimestampCount: number;
  needsSyntheticTimestamps: boolean;
  hasElevation: boolean;
  distanceMeters: number;
  ascentMeters: number;
  descentMeters: number;
  trackName?: string;
  sport?: string;
}

export interface TimelessGpxConversionSummary {
  pointCount: number;
  distanceMeters: number;
  ascentMeters: number;
  descentMeters: number;
  durationSeconds: number;
  avgSpeedMps: number;
  maxSpeedMps: number;
  hasElevation: boolean;
  startTime: Date;
  endTime: Date;
  flatPaceSecPerKm: number;
}

export interface TimelessGpxConversionResult {
  bytes: Uint8Array;
  timeline: SynthesizedTrackTimeline;
  summary: TimelessGpxConversionSummary;
}

const ATTR_LAT_RE = /\blat\s*=\s*["']([^"']+)["']/i;
const ATTR_LON_RE = /\blon\s*=\s*["']([^"']+)["']/i;
const TAG_ELE_RE = /<ele(?:\s[^>]*)?>([^<]+)<\/ele>/i;
const TAG_TIME_RE = /<time(?:\s[^>]*)?>([^<]+)<\/time>/i;
const TAG_HR_RE = /<(?:[a-z0-9_-]+:)?hr(?:\s[^>]*)?>([^<]+)<\/(?:[a-z0-9_-]+:)?hr>/i;
const TAG_CAD_RE = /<(?:[a-z0-9_-]+:)?cad(?:ence)?(?:\s[^>]*)?>([^<]+)<\/(?:[a-z0-9_-]+:)?cad(?:ence)?>/i;
const TAG_POWER_RE = /<(?:[a-z0-9_-]+:)?(?:power|watts)(?:\s[^>]*)?>([^<]+)<\/(?:[a-z0-9_-]+:)?(?:power|watts)>/i;
const TAG_TEMP_RE = /<(?:[a-z0-9_-]+:)?(?:atemp|temp)(?:\s[^>]*)?>([^<]+)<\/(?:[a-z0-9_-]+:)?(?:atemp|temp)>/i;
const TAG_TRACK_NAME_RE = /<(?:trk|rte|metadata)\b[^>]*>[\s\S]{0,1200}?<name(?:\s[^>]*)?>([^<]+)<\/name>/i;
const TAG_TRACK_TYPE_RE = /<trk\b[^>]*>[\s\S]{0,1200}?<type(?:\s[^>]*)?>([^<]+)<\/type>/i;

function parseFinite(raw?: string): number | undefined {
  if (!raw) return undefined;
  const value = Number.parseFloat(raw.trim());
  return Number.isFinite(value) ? value : undefined;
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

function extractPointsByTag(
  xml: string,
  tagName: "trkpt" | "rtept",
): ParsedGpxPoint[] {
  const points: ParsedGpxPoint[] = [];
  const openToken = `<${tagName}`;
  const closeToken = `</${tagName}>`;
  const lower = xml.toLowerCase();
  let cursor = 0;

  while (cursor < lower.length) {
    const start = lower.indexOf(openToken, cursor);
    if (start === -1) break;

    const afterTag = lower[start + openToken.length];
    if (
      afterTag !== " " &&
      afterTag !== "\t" &&
      afterTag !== "\n" &&
      afterTag !== "\r" &&
      afterTag !== ">" &&
      afterTag !== "/"
    ) {
      cursor = start + openToken.length;
      continue;
    }

    const openEnd = xml.indexOf(">", start + openToken.length);
    if (openEnd === -1) break;

    const selfClosing = xml[openEnd - 1] === "/";
    const openTagText = xml.slice(start + openToken.length, openEnd);
    let innerXml = "";
    if (selfClosing) {
      cursor = openEnd + 1;
    } else {
      const closeStart = lower.indexOf(closeToken, openEnd + 1);
      if (closeStart === -1) break;
      innerXml = xml.slice(openEnd + 1, closeStart);
      cursor = closeStart + closeToken.length;
    }

    const latMatch = openTagText.match(ATTR_LAT_RE);
    const lonMatch = openTagText.match(ATTR_LON_RE);
    const lat = parseFinite(latMatch?.[1]);
    const lon = parseFinite(lonMatch?.[1]);
    if (
      lat === undefined ||
      lon === undefined ||
      lat < -90 ||
      lat > 90 ||
      lon < -180 ||
      lon > 180
    ) {
      continue;
    }

    const altitude = innerXml ? parseFinite(innerXml.match(TAG_ELE_RE)?.[1]) : undefined;
    const rawTime = innerXml ? innerXml.match(TAG_TIME_RE)?.[1]?.trim() : undefined;
    const heartRate = innerXml ? parseFinite(innerXml.match(TAG_HR_RE)?.[1]) : undefined;
    const cadence = innerXml ? parseFinite(innerXml.match(TAG_CAD_RE)?.[1]) : undefined;
    const power = innerXml ? parseFinite(innerXml.match(TAG_POWER_RE)?.[1]) : undefined;
    const temperature = innerXml ? parseFinite(innerXml.match(TAG_TEMP_RE)?.[1]) : undefined;

    points.push({
      lat,
      lon,
      altitude,
      rawTime,
      heartRate,
      cadence,
      power,
      temperature,
    });
  }

  return points;
}

/**
 * Inspects a GPX string to detect whether it is a valid GPS route/track that lacks
 * usable timestamps and therefore benefits from grade-adjusted synthetic pacing.
 * Returns null if the content is not a GPX file with valid GPS points.
 */
export function parseGpxForTimelessFit(gpxText: string): ParsedTimelessGpx | null {
  if (!gpxText || !/<gpx\b/i.test(gpxText)) {
    return null;
  }

  const cleaned = gpxText.replace(/<!--[\s\S]*?-->/g, "");
  let points = extractPointsByTag(cleaned, "trkpt");
  if (points.length === 0) {
    points = extractPointsByTag(cleaned, "rtept");
  }
  if (points.length === 0) {
    return null;
  }

  const analysis = analyzeTrackTimestamps(points.map((p) => p.rawTime));
  const preview = synthesizeTrackTimeline(
    points.map((p) => ({ lat: p.lat, lon: p.lon, altitude: p.altitude })),
    { flatPaceSecPerKm: DEFAULT_FLAT_PACE_SEC_PER_KM },
  );

  const trackNameMatch = cleaned.match(TAG_TRACK_NAME_RE);
  const trackTypeMatch = cleaned.match(TAG_TRACK_TYPE_RE);

  return {
    points,
    pointCount: points.length,
    validTimestampCount: analysis.validCount,
    needsSyntheticTimestamps: analysis.needsSyntheticTimestamps,
    hasElevation: preview.hasElevation,
    distanceMeters: preview.totalDistanceMeters,
    ascentMeters: preview.totalAscentMeters,
    descentMeters: preview.totalDescentMeters,
    trackName: trackNameMatch?.[1]
      ? decodeXmlEntities(trackNameMatch[1])
      : undefined,
    sport: trackTypeMatch?.[1]
      ? decodeXmlEntities(trackTypeMatch[1])
      : undefined,
  };
}

export function estimateTimelessGpxDurationSeconds(
  parsed: ParsedTimelessGpx,
  flatPaceSecPerKm: number = DEFAULT_FLAT_PACE_SEC_PER_KM,
): number {
  const timeline = synthesizeTrackTimeline(
    parsed.points.map((p) => ({ lat: p.lat, lon: p.lon, altitude: p.altitude })),
    { flatPaceSecPerKm },
  );
  return timeline.totalElapsedSeconds;
}

export function convertParsedTimelessGpxToFit(
  parsed: ParsedTimelessGpx,
  options: {
    flatPaceSecPerKm?: number;
    startTime?: Date;
  } = {},
): TimelessGpxConversionResult {
  if (parsed.points.length === 0) {
    throw new Error("GPX contains no valid GPS trackpoints");
  }

  const flatPaceSecPerKm = clampFlatPaceSecPerKm(options.flatPaceSecPerKm);
  const timeline = synthesizeTrackTimeline(
    parsed.points.map((p) => ({ lat: p.lat, lon: p.lon, altitude: p.altitude })),
    {
      flatPaceSecPerKm,
      startTime: options.startTime,
    },
  );

  const bytes = encodeSynthesizedActivityFit({
    timeline,
    sport: parsed.sport,
    subSport:
      parsed.sport?.toLowerCase().includes("trail") ||
      (timeline.hasElevation &&
        timeline.totalDistanceMeters > 1000 &&
        timeline.totalAscentMeters / (timeline.totalDistanceMeters / 1000) >= 35)
        ? "trail"
        : "generic",
    records: parsed.points.map((pt, index) => {
      const synth = timeline.points[index]!;
      return {
        timestamp: synth.timestamp,
        lat: pt.lat,
        lon: pt.lon,
        distanceMeters: synth.distanceMeters,
        speedMps: synth.speedMps,
        altitudeMeters: pt.altitude,
        heartRate: pt.heartRate,
        cadence: pt.cadence,
        power: pt.power,
        temperature: pt.temperature,
      };
    }),
  });

  return {
    bytes,
    timeline,
    summary: {
      pointCount: parsed.points.length,
      distanceMeters: timeline.totalDistanceMeters,
      ascentMeters: timeline.totalAscentMeters,
      descentMeters: timeline.totalDescentMeters,
      durationSeconds: timeline.totalElapsedSeconds,
      avgSpeedMps: timeline.avgSpeedMps,
      maxSpeedMps: timeline.maxSpeedMps,
      hasElevation: timeline.hasElevation,
      startTime: timeline.startTime,
      endTime: timeline.endTime,
      flatPaceSecPerKm: timeline.flatPaceSecPerKm,
    },
  };
}

export function convertTimelessGpxToFit(
  gpxText: string,
  options: {
    flatPaceSecPerKm?: number;
    startTime?: Date;
  } = {},
): TimelessGpxConversionResult {
  const parsed = parseGpxForTimelessFit(gpxText);
  if (!parsed) {
    throw new Error("GPX contains no valid GPS trackpoints");
  }
  return convertParsedTimelessGpxToFit(parsed, options);
}

export function formatEstimatedDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  }
  if (minutes > 0) {
    return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  }
  return `${seconds}s`;
}
