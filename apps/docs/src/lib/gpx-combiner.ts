export const COMBINE_GPX_PATH = "/combine-gpx-files";
export const COMBINE_GPX_OG_IMAGE = "/og/combine-gpx-files.png";

export const COMBINE_GPX_RELATED_ROUTES = [
  ["/combine-fit-files", "combineFitFiles"],
  ["/fit-file-repair", "fitFileRepair"],
  ["/gpx-to-fit", "gpxToFit"],
  ["/fit-to-gpx", "fitToGpx"],
  ["/fit-course-converter", "fitCourseConverter"],
  ["/fit-to-csv", "fitToCsv"],
  ["/fit-file-viewer", "fitFileViewer"],
  ["/converter", "converter"],
  ["/tools", "tools"],
] as const;

export const MAX_GPX_COMBINE_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_GPX_COMBINE_FILES = 20;

export type GpxSegmentMode = "single" | "separate";
export type GpxOverlapHandling = "trim" | "keep";

export type GpxCombinerErrorCode =
  | "file_too_large"
  | "empty_file"
  | "invalid_xml"
  | "no_trackpoints"
  | "too_few_files"
  | "no_points_after_merge";

export class GpxCombinerError extends Error {
  readonly code: GpxCombinerErrorCode;
  readonly fileName?: string;
  readonly maxMb?: number;

  constructor(
    code: GpxCombinerErrorCode,
    meta?: { fileName?: string; maxMb?: number },
  ) {
    super(code);
    this.name = "GpxCombinerError";
    this.code = code;
    this.fileName = meta?.fileName;
    this.maxMb = meta?.maxMb;
  }
}

export type CombineGpxOptions = {
  /** Merge all trackpoints into one <trkseg> ("single") or preserve separate <trkseg> blocks ("separate"). */
  segmentMode: GpxSegmentMode;
  /** Trim overlapping trackpoints across timestamped files ("trim") or keep all points ("keep"). */
  overlapHandling: GpxOverlapHandling;
  /** Preserve <ele> and raw <extensions> (HR, power, cadence, temp) plus required XML namespaces. */
  preserveExtensions: boolean;
  /** Optional custom merged track <name>. */
  trackName: string;
};

export const DEFAULT_COMBINE_GPX_OPTIONS: CombineGpxOptions = {
  segmentMode: "single",
  overlapHandling: "trim",
  preserveExtensions: true,
  trackName: "",
};

export type GpxExtensionFlags = {
  heartRate: boolean;
  power: boolean;
  cadence: boolean;
  elevation: boolean;
  temperature: boolean;
};

export type GpxTrackPoint = {
  lat: number;
  lon: number;
  ele: number | null;
  timeIso: string | null;
  timestampMs: number | null;
  /** Raw inner XML inside <extensions>...</extensions>, preserved verbatim. */
  extensionsXml: string | null;
  /** Raw XML attributes on <extensions ...> if any. */
  extensionsAttrs: string;
  /** Detected sensor hints extracted from extensions for stats badges. */
  hr: number | null;
  power: number | null;
  cadence: number | null;
  temperature: number | null;
};

export type ParsedGpxTrackSegment = {
  points: GpxTrackPoint[];
};

export type ParsedGpxFile = {
  id: string;
  fileName: string;
  sizeBytes: number;
  trackName: string | null;
  gpxVersion: string;
  /** Namespace declarations collected from root <gpx ...> element (prefix -> uri). */
  namespaces: Record<string, string>;
  /** Raw <trkseg> blocks parsed from the file. */
  trackSegments: ParsedGpxTrackSegment[];
  pointCount: number;
  distanceMeters: number;
  elevationGainMeters: number;
  elevationLossMeters: number;
  hasTimestamps: boolean;
  startTimeMs: number | null;
  endTimeMs: number | null;
  elapsedSeconds: number | null;
  extensions: GpxExtensionFlags;
};

export type GpxGapStatus = "gap" | "overlap" | "contiguous" | "timeless";

export type GpxSegmentGapAnalysis = {
  fromId: string;
  toId: string;
  gapMs: number | null;
  status: GpxGapStatus;
};

export type CombinedGpxSummary = {
  fileCount: number;
  trackSegmentCount: number;
  totalPoints: number;
  trimmedOverlapCount: number;
  distanceMeters: number;
  elevationGainMeters: number;
  elevationLossMeters: number;
  hasTimestamps: boolean;
  startTimeMs: number | null;
  endTimeMs: number | null;
  elapsedSeconds: number | null;
  extensions: GpxExtensionFlags;
};

export type CombinedGpxResult = {
  xml: string;
  fileName: string;
  trackName: string;
  summary: CombinedGpxSummary;
  preview: GpxRoutePreview;
};

export type GpxRoutePolyline = {
  fileId: string;
  fileName: string;
  colorIndex: number;
  pointsAttr: string;
  pointCount: number;
};

export type GpxRoutePreview = {
  width: number;
  height: number;
  polylines: GpxRoutePolyline[];
  startPoint: { x: number; y: number } | null;
  endPoint: { x: number; y: number } | null;
  bounds: {
    minLat: number;
    maxLat: number;
    minLon: number;
    maxLon: number;
  } | null;
};

const EARTH_RADIUS_M = 6_371_000;
const CONTIGUOUS_THRESHOLD_MS = 5_000;
const GPX_11_NS = "http://www.topografix.com/GPX/1/1";
const XSI_NS = "http://www.w3.org/2001/XMLSchema-instance";
const DEFAULT_KNOWN_NAMESPACES: Readonly<Record<string, string>> = {
  gpxtpx: "http://www.garmin.com/xmlschemas/TrackPointExtension/v1",
  gpxx: "http://www.garmin.com/xmlschemas/GpxExtensions/v3",
  gpxdata: "http://www.cluetrust.com/XML/GPXDATA/1/0",
  ns3: "http://www.garmin.com/xmlschemas/TrackPointExtension/v1",
  ns2: "http://www.garmin.com/xmlschemas/GpxExtensions/v3",
};

let idCounter = 0;

function nextFileId(): string {
  idCounter += 1;
  return `gpx-${Date.now()}-${idCounter}`;
}

export function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function unescapeXml(value: string): string {
  const cdata = value.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  const raw = cdata ? cdata[1] : value;
  return raw
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&")
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCodePoint(Number.parseInt(dec, 10)),
    )
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    );
}

function stripCommentsAndPI(xml: string): string {
  return xml
    .replace(/^\uFEFF/, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\?[\s\S]*?\?>/g, "");
}

function parseAttributes(attrString: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const regex =
    /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(attrString)) !== null) {
    attrs[match[1]] = unescapeXml(match[2] ?? match[3] ?? "");
  }
  return attrs;
}

/**
 * Basic structural XML well-formedness check for GPX documents.
 * Verifies balanced opening/closing tags (ignoring CDATA) so truncated or
 * corrupted XML fails predictably across both browser and Node runtimes.
 */
function assertWellFormedXml(cleaned: string, fileName: string): void {
  const withoutCdata = cleaned.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "");
  const stack: string[] = [];
  const tagRegex = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[^<>]*?)?)(\/?)>/g;
  let match: RegExpExecArray | null;
  let sawAnyTag = false;
  let lastIndex = 0;

  while ((match = tagRegex.exec(withoutCdata)) !== null) {
    const between = withoutCdata.slice(lastIndex, match.index);
    if (between.includes("<") || between.includes(">")) {
      throw new GpxCombinerError("invalid_xml", { fileName });
    }
    lastIndex = tagRegex.lastIndex;
    sawAnyTag = true;

    const isClosing = match[1] === "/";
    const tagName = match[2];
    const isSelfClosing = match[4] === "/";

    if (isClosing && isSelfClosing) {
      throw new GpxCombinerError("invalid_xml", { fileName });
    }
    if (isClosing) {
      const expected = stack.pop();
      if (expected !== tagName) {
        throw new GpxCombinerError("invalid_xml", { fileName });
      }
    } else if (!isSelfClosing) {
      stack.push(tagName);
    }
  }

  const trailing = withoutCdata.slice(lastIndex);
  if (
    !sawAnyTag ||
    stack.length > 0 ||
    trailing.includes("<") ||
    trailing.includes(">")
  ) {
    throw new GpxCombinerError("invalid_xml", { fileName });
  }
}

function extractDirectChildText(block: string, localTag: string): string | null {
  const regex = new RegExp(
    `<(?:[A-Za-z_][\\w.-]*:)?${localTag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[A-Za-z_][\\w.-]*:)?${localTag}\\s*>`,
    "i",
  );
  const match = regex.exec(block);
  if (!match) return null;
  return unescapeXml(match[1].trim());
}

function extractNumericExtension(
  extensionsXml: string,
  localNames: readonly string[],
): number | null {
  for (const name of localNames) {
    const regex = new RegExp(
      `<(?:[A-Za-z_][\\w.-]*:)?${name}(?:\\s[^>]*)?>\\s*([-+]?\\d+(?:\\.\\d+)?)\\s*<\\/(?:[A-Za-z_][\\w.-]*:)?${name}\\s*>`,
      "i",
    );
    const match = regex.exec(extensionsXml);
    if (match) {
      const num = Number.parseFloat(match[1]);
      if (Number.isFinite(num)) return num;
    }
  }
  return null;
}

function parseTrackPoint(
  attrString: string,
  innerXml: string,
): GpxTrackPoint | null {
  const attrs = parseAttributes(attrString);
  const lat = Number.parseFloat(attrs.lat ?? "");
  const lon = Number.parseFloat(attrs.lon ?? "");
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    return null;
  }

  let ele: number | null = null;
  const eleRaw = extractDirectChildText(innerXml, "ele");
  if (eleRaw !== null) {
    const parsedEle = Number.parseFloat(eleRaw);
    if (Number.isFinite(parsedEle)) {
      ele = parsedEle;
    }
  }

  let timeIso: string | null = null;
  let timestampMs: number | null = null;
  const timeRaw = extractDirectChildText(innerXml, "time");
  if (timeRaw) {
    const ms = Date.parse(timeRaw);
    if (Number.isFinite(ms)) {
      timestampMs = ms;
      timeIso = timeRaw;
    }
  }

  let extensionsXml: string | null = null;
  let extensionsAttrs = "";
  let hr: number | null = null;
  let power: number | null = null;
  let cadence: number | null = null;
  let temperature: number | null = null;

  const extMatch = /<extensions(\s[^>]*)?>([\s\S]*?)<\/extensions\s*>/i.exec(
    innerXml,
  );
  if (extMatch) {
    extensionsAttrs = extMatch[1] ?? "";
    const trimmedInner = extMatch[2].trim();
    if (trimmedInner.length > 0) {
      extensionsXml = trimmedInner;
      hr = extractNumericExtension(trimmedInner, ["hr", "heartrate"]);
      power = extractNumericExtension(trimmedInner, [
        "power",
        "powerinwatts",
        "watts",
      ]);
      cadence = extractNumericExtension(trimmedInner, ["cad", "cadence"]);
      temperature = extractNumericExtension(trimmedInner, ["atemp", "temp"]);
    }
  }

  return {
    lat,
    lon,
    ele,
    timeIso,
    timestampMs,
    extensionsXml,
    extensionsAttrs,
    hr,
    power,
    cadence,
    temperature,
  };
}

function parsePointsFromBlock(
  block: string,
  tagName: "trkpt" | "rtept",
): GpxTrackPoint[] {
  const points: GpxTrackPoint[] = [];
  const regex = new RegExp(
    `<${tagName}\\b([^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/${tagName}\\s*>)`,
    "gi",
  );
  let match: RegExpExecArray | null;
  while ((match = regex.exec(block)) !== null) {
    const pt = parseTrackPoint(match[1] ?? "", match[2] ?? "");
    if (pt) points.push(pt);
  }
  return points;
}

export function haversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_M * c;
}

function computeSegmentsMetrics(trackSegments: ParsedGpxTrackSegment[]) {
  let pointCount = 0;
  let distanceMeters = 0;
  let elevationGainMeters = 0;
  let elevationLossMeters = 0;
  let startTimeMs: number | null = null;
  let endTimeMs: number | null = null;
  const extensions: GpxExtensionFlags = {
    heartRate: false,
    power: false,
    cadence: false,
    elevation: false,
    temperature: false,
  };

  for (const seg of trackSegments) {
    let prevPoint: GpxTrackPoint | null = null;
    let prevEle: number | null = null;
    for (const pt of seg.points) {
      pointCount += 1;
      if (prevPoint) {
        distanceMeters += haversineDistanceMeters(
          prevPoint.lat,
          prevPoint.lon,
          pt.lat,
          pt.lon,
        );
      }
      prevPoint = pt;

      if (pt.ele !== null) {
        extensions.elevation = true;
        if (prevEle !== null) {
          const delta = pt.ele - prevEle;
          if (delta > 0) elevationGainMeters += delta;
          else if (delta < 0) elevationLossMeters += Math.abs(delta);
        }
        prevEle = pt.ele;
      }

      if (pt.timestampMs !== null) {
        if (startTimeMs === null || pt.timestampMs < startTimeMs) {
          startTimeMs = pt.timestampMs;
        }
        if (endTimeMs === null || pt.timestampMs > endTimeMs) {
          endTimeMs = pt.timestampMs;
        }
      }

      if (pt.hr !== null) extensions.heartRate = true;
      if (pt.power !== null) extensions.power = true;
      if (pt.cadence !== null) extensions.cadence = true;
      if (pt.temperature !== null) extensions.temperature = true;
    }
  }

  const hasTimestamps = startTimeMs !== null && endTimeMs !== null;
  const elapsedSeconds =
    hasTimestamps && startTimeMs !== null && endTimeMs !== null
      ? Math.max(0, (endTimeMs - startTimeMs) / 1000)
      : null;

  return {
    pointCount,
    distanceMeters,
    elevationGainMeters,
    elevationLossMeters,
    hasTimestamps,
    startTimeMs,
    endTimeMs,
    elapsedSeconds,
    extensions,
  };
}

export function parseGpxFile(
  fileName: string,
  xmlContent: string,
  customId?: string,
): ParsedGpxFile {
  const sizeBytes = new TextEncoder().encode(xmlContent).byteLength;
  if (sizeBytes > MAX_GPX_COMBINE_FILE_BYTES) {
    throw new GpxCombinerError("file_too_large", {
      fileName,
      maxMb: Math.round(MAX_GPX_COMBINE_FILE_BYTES / (1024 * 1024)),
    });
  }
  if (!xmlContent || xmlContent.trim().length === 0) {
    throw new GpxCombinerError("empty_file", { fileName });
  }

  const cleaned = stripCommentsAndPI(xmlContent).trim();
  const rootMatch = /^<gpx\b([^>]*)>([\s\S]*)<\/gpx\s*>$/i.exec(cleaned);
  if (!rootMatch) {
    throw new GpxCombinerError("invalid_xml", { fileName });
  }

  assertWellFormedXml(cleaned, fileName);

  const rootAttrs = parseAttributes(rootMatch[1] ?? "");
  const rootBody = rootMatch[2] ?? "";
  const gpxVersion = rootAttrs.version || "1.1";

  const namespaces: Record<string, string> = {};
  for (const [key, value] of Object.entries(rootAttrs)) {
    if (key.startsWith("xmlns:") && value) {
      const prefix = key.slice("xmlns:".length);
      namespaces[prefix] = value;
    }
  }

  // Extract track name from first <trk><name> or <metadata><name>
  let trackName: string | null = null;
  const trkNameMatch =
    /<trk\b[^>]*>[\s\S]*?<name(?:\s[^>]*)?>([\s\S]*?)<\/name\s*>/i.exec(
      rootBody,
    );
  if (trkNameMatch) {
    trackName = unescapeXml(trkNameMatch[1].trim()) || null;
  } else {
    const metaNameMatch =
      /<metadata\b[^>]*>[\s\S]*?<name(?:\s[^>]*)?>([\s\S]*?)<\/name\s*>/i.exec(
        rootBody,
      );
    if (metaNameMatch) {
      trackName = unescapeXml(metaNameMatch[1].trim()) || null;
    }
  }

  // Parse all <trkseg> blocks first
  const trackSegments: ParsedGpxTrackSegment[] = [];
  const trksegRegex = /<trkseg\b[^>]*>([\s\S]*?)<\/trkseg\s*>/gi;
  let segMatch: RegExpExecArray | null;
  while ((segMatch = trksegRegex.exec(rootBody)) !== null) {
    const points = parsePointsFromBlock(segMatch[1] ?? "", "trkpt");
    if (points.length > 0) {
      trackSegments.push({ points });
    }
  }

  // Fallback for GPX files containing loose <trkpt> directly inside <trk> without <trkseg>
  if (trackSegments.length === 0) {
    const looseTrackPoints = parsePointsFromBlock(rootBody, "trkpt");
    if (looseTrackPoints.length > 0) {
      trackSegments.push({ points: looseTrackPoints });
    }
  }

  // Fallback for timeless GPX route files (<rte><rtept>)
  if (trackSegments.length === 0) {
    const rteRegex = /<rte\b[^>]*>([\s\S]*?)<\/rte\s*>/gi;
    let rteMatch: RegExpExecArray | null;
    while ((rteMatch = rteRegex.exec(rootBody)) !== null) {
      const points = parsePointsFromBlock(rteMatch[1] ?? "", "rtept");
      if (points.length > 0) {
        trackSegments.push({ points });
      }
    }
    if (!trackName) {
      const rteNameMatch =
        /<rte\b[^>]*>[\s\S]*?<name(?:\s[^>]*)?>([\s\S]*?)<\/name\s*>/i.exec(
          rootBody,
        );
      if (rteNameMatch) {
        trackName = unescapeXml(rteNameMatch[1].trim()) || null;
      }
    }
  }

  if (trackSegments.length === 0) {
    throw new GpxCombinerError("no_trackpoints", { fileName });
  }

  const metrics = computeSegmentsMetrics(trackSegments);

  return {
    id: customId ?? nextFileId(),
    fileName,
    sizeBytes,
    trackName,
    gpxVersion,
    namespaces,
    trackSegments,
    ...metrics,
  };
}

export function sortGpxSegmentsChronologically(
  files: ParsedGpxFile[],
): ParsedGpxFile[] {
  return files
    .map((file, index) => ({ file, index }))
    .sort((a, b) => {
      const aTime = a.file.startTimeMs;
      const bTime = b.file.startTimeMs;
      if (aTime !== null && bTime !== null) {
        return aTime !== bTime ? aTime - bTime : a.index - b.index;
      }
      if (aTime !== null) return -1;
      if (bTime !== null) return 1;
      return a.index - b.index;
    })
    .map((entry) => entry.file);
}

export function analyzeGpxSegmentGaps(
  files: ParsedGpxFile[],
): GpxSegmentGapAnalysis[] {
  const result: GpxSegmentGapAnalysis[] = [];
  for (let i = 0; i < files.length - 1; i += 1) {
    const current = files[i];
    const next = files[i + 1];
    if (current.endTimeMs === null || next.startTimeMs === null) {
      result.push({
        fromId: current.id,
        toId: next.id,
        gapMs: null,
        status: "timeless",
      });
      continue;
    }
    const gapMs = next.startTimeMs - current.endTimeMs;
    const status: GpxGapStatus =
      gapMs < 0
        ? "overlap"
        : gapMs <= CONTIGUOUS_THRESHOLD_MS
          ? "contiguous"
          : "gap";
    result.push({
      fromId: current.id,
      toId: next.id,
      gapMs,
      status,
    });
  }
  return result;
}

function collectUsedPrefixes(xmlSnippet: string): string[] {
  const prefixes = new Set<string>();
  const regex = /<\/?([A-Za-z_][\w.-]*):[A-Za-z_][\w.-]*/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xmlSnippet)) !== null) {
    prefixes.add(match[1]);
  }
  return [...prefixes];
}

function slugifyFileName(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return slug ? `${slug}.gpx` : "combined-activity.gpx";
}

function downsamplePoints<T>(items: T[], maxPoints: number): T[] {
  if (items.length <= maxPoints) return items;
  const sampled: T[] = [];
  const step = (items.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i += 1) {
    sampled.push(items[Math.round(i * step)]);
  }
  return sampled;
}

export function buildGpxRoutePreview(
  segmentsByFile: Array<{
    fileId: string;
    fileName: string;
    points: GpxTrackPoint[];
  }>,
  width = 640,
  height = 300,
  padding = 28,
): GpxRoutePreview {
  let minLat = Number.POSITIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;
  let minLon = Number.POSITIVE_INFINITY;
  let maxLon = Number.NEGATIVE_INFINITY;
  let totalPoints = 0;

  for (const seg of segmentsByFile) {
    for (const pt of seg.points) {
      totalPoints += 1;
      if (pt.lat < minLat) minLat = pt.lat;
      if (pt.lat > maxLat) maxLat = pt.lat;
      if (pt.lon < minLon) minLon = pt.lon;
      if (pt.lon > maxLon) maxLon = pt.lon;
    }
  }

  if (totalPoints === 0) {
    return {
      width,
      height,
      polylines: [],
      startPoint: null,
      endPoint: null,
      bounds: null,
    };
  }

  const midLat = (minLat + maxLat) / 2;
  const cosLat = Math.max(0.15, Math.cos((midLat * Math.PI) / 180));
  const lonSpan = Math.max(1e-5, (maxLon - minLon) * cosLat);
  const latSpan = Math.max(1e-5, maxLat - minLat);

  const innerW = width - padding * 2;
  const innerH = height - padding * 2;
  const scale = Math.min(innerW / lonSpan, innerH / latSpan);
  const drawW = lonSpan * scale;
  const drawH = latSpan * scale;
  const offsetX = (width - drawW) / 2;
  const offsetY = (height - drawH) / 2;

  const project = (lat: number, lon: number) => ({
    x: Number((offsetX + (lon - minLon) * cosLat * scale).toFixed(1)),
    y: Number((offsetY + (maxLat - lat) * scale).toFixed(1)),
  });

  const polylines: GpxRoutePolyline[] = [];
  let startPoint: { x: number; y: number } | null = null;
  let endPoint: { x: number; y: number } | null = null;

  segmentsByFile.forEach((seg, index) => {
    if (seg.points.length === 0) return;
    const sampled = downsamplePoints(seg.points, 320);
    const projected = sampled.map((pt) => project(pt.lat, pt.lon));
    if (!startPoint) startPoint = projected[0];
    endPoint = projected[projected.length - 1];
    polylines.push({
      fileId: seg.fileId,
      fileName: seg.fileName,
      colorIndex: index,
      pointsAttr: projected.map((p) => `${p.x},${p.y}`).join(" "),
      pointCount: seg.points.length,
    });
  });

  return {
    width,
    height,
    polylines,
    startPoint,
    endPoint,
    bounds: { minLat, maxLat, minLon, maxLon },
  };
}

function formatCoordinate(value: number): string {
  return Number(value.toFixed(7)).toString();
}

function formatElevation(value: number): string {
  return Number(value.toFixed(2)).toString();
}

export function combineGpxFiles(
  files: ParsedGpxFile[],
  options: CombineGpxOptions = DEFAULT_COMBINE_GPX_OPTIONS,
): CombinedGpxResult {
  if (files.length < 2) {
    throw new GpxCombinerError("too_few_files");
  }

  let lastEmittedTimestampMs: number | null = null;
  let trimmedOverlapCount = 0;

  const mergedNamespaces: Record<string, string> = {};
  const usedExtensionPrefixes = new Set<string>();
  const emittedSegments: ParsedGpxTrackSegment[] = [];
  const previewInputs: Array<{
    fileId: string;
    fileName: string;
    points: GpxTrackPoint[];
  }> = [];

  for (const file of files) {
    for (const [prefix, uri] of Object.entries(file.namespaces)) {
      if (!mergedNamespaces[prefix]) {
        mergedNamespaces[prefix] = uri;
      }
    }

    const fileKeptPoints: GpxTrackPoint[] = [];

    for (const seg of file.trackSegments) {
      const keptPoints: GpxTrackPoint[] = [];
      for (const pt of seg.points) {
        if (
          options.overlapHandling === "trim" &&
          pt.timestampMs !== null &&
          lastEmittedTimestampMs !== null &&
          pt.timestampMs <= lastEmittedTimestampMs
        ) {
          trimmedOverlapCount += 1;
          continue;
        }
        if (pt.timestampMs !== null) {
          if (
            lastEmittedTimestampMs === null ||
            pt.timestampMs > lastEmittedTimestampMs
          ) {
            lastEmittedTimestampMs = pt.timestampMs;
          }
        }

        const sanitizedPoint: GpxTrackPoint = options.preserveExtensions
          ? pt
          : {
              ...pt,
              ele: null,
              extensionsXml: null,
              extensionsAttrs: "",
              hr: null,
              power: null,
              cadence: null,
              temperature: null,
            };

        if (options.preserveExtensions && sanitizedPoint.extensionsXml) {
          for (const prefix of collectUsedPrefixes(
            sanitizedPoint.extensionsXml,
          )) {
            usedExtensionPrefixes.add(prefix);
          }
        }

        keptPoints.push(sanitizedPoint);
        fileKeptPoints.push(sanitizedPoint);
      }

      if (keptPoints.length > 0) {
        emittedSegments.push({ points: keptPoints });
      }
    }

    if (fileKeptPoints.length > 0) {
      previewInputs.push({
        fileId: file.id,
        fileName: file.fileName,
        points: fileKeptPoints,
      });
    }
  }

  const finalSegments: ParsedGpxTrackSegment[] =
    options.segmentMode === "single"
      ? [
          {
            points: emittedSegments.flatMap((seg) => seg.points),
          },
        ].filter((seg) => seg.points.length > 0)
      : emittedSegments;

  const totalPoints = finalSegments.reduce(
    (sum, seg) => sum + seg.points.length,
    0,
  );
  if (totalPoints === 0) {
    throw new GpxCombinerError("no_points_after_merge");
  }

  const metrics = computeSegmentsMetrics(finalSegments);

  const defaultTrackName =
    files.find((f) => f.trackName)?.trackName ?? "Combined Activity";
  const resolvedTrackName = options.trackName.trim() || defaultTrackName;
  const outputFileName = options.trackName.trim()
    ? slugifyFileName(options.trackName)
    : "combined-activity.gpx";

  // Build root <gpx> namespace attributes
  const nsEntries: Array<[string, string]> = [
    ["version", "1.1"],
    ["creator", "Trainingload.ai GPX Combiner"],
    ["xmlns", GPX_11_NS],
  ];

  if (options.preserveExtensions) {
    const activeNamespaces: Record<string, string> = {};
    for (const [prefix, uri] of Object.entries(mergedNamespaces)) {
      if (prefix !== "xsi") {
        activeNamespaces[prefix] = uri;
      }
    }
    for (const prefix of usedExtensionPrefixes) {
      if (!activeNamespaces[prefix] && DEFAULT_KNOWN_NAMESPACES[prefix]) {
        activeNamespaces[prefix] = DEFAULT_KNOWN_NAMESPACES[prefix];
      }
    }
    if (
      mergedNamespaces.xsi ||
      Object.keys(activeNamespaces).length > 0
    ) {
      nsEntries.push(["xmlns:xsi", mergedNamespaces.xsi ?? XSI_NS]);
    }
    for (const [prefix, uri] of Object.entries(activeNamespaces).sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      nsEntries.push([`xmlns:${prefix}`, uri]);
    }
  }

  const rootOpenAttrs = nsEntries
    .map(([k, v]) => `${k}="${escapeXml(v)}"`)
    .join(" ");

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<gpx ${rootOpenAttrs}>`,
    "  <metadata>",
    `    <name>${escapeXml(resolvedTrackName)}</name>`,
  ];

  if (metrics.startTimeMs !== null) {
    lines.push(
      `    <time>${new Date(metrics.startTimeMs).toISOString()}</time>`,
    );
  }
  lines.push("  </metadata>");
  lines.push("  <trk>");
  lines.push(`    <name>${escapeXml(resolvedTrackName)}</name>`);

  for (const seg of finalSegments) {
    lines.push("    <trkseg>");
    for (const pt of seg.points) {
      const ptOpen = `      <trkpt lat="${formatCoordinate(pt.lat)}" lon="${formatCoordinate(pt.lon)}">`;
      const children: string[] = [];
      if (options.preserveExtensions && pt.ele !== null) {
        children.push(`        <ele>${formatElevation(pt.ele)}</ele>`);
      }
      if (pt.timeIso !== null) {
        children.push(`        <time>${escapeXml(pt.timeIso)}</time>`);
      }
      if (options.preserveExtensions && pt.extensionsXml) {
        children.push(
          `        <extensions${pt.extensionsAttrs}>${pt.extensionsXml}</extensions>`,
        );
      }

      if (children.length === 0) {
        lines.push(
          `      <trkpt lat="${formatCoordinate(pt.lat)}" lon="${formatCoordinate(pt.lon)}" />`,
        );
      } else {
        lines.push(ptOpen);
        lines.push(...children);
        lines.push("      </trkpt>");
      }
    }
    lines.push("    </trkseg>");
  }

  lines.push("  </trk>");
  lines.push("</gpx>");

  const xml = `${lines.join("\n")}\n`;
  const preview = buildGpxRoutePreview(previewInputs);

  return {
    xml,
    fileName: outputFileName,
    trackName: resolvedTrackName,
    summary: {
      fileCount: files.length,
      trackSegmentCount: finalSegments.length,
      totalPoints,
      trimmedOverlapCount,
      distanceMeters: metrics.distanceMeters,
      elevationGainMeters: metrics.elevationGainMeters,
      elevationLossMeters: metrics.elevationLossMeters,
      hasTimestamps: metrics.hasTimestamps,
      startTimeMs: metrics.startTimeMs,
      endTimeMs: metrics.endTimeMs,
      elapsedSeconds: metrics.elapsedSeconds,
      extensions: metrics.extensions,
    },
    preview,
  };
}

export function createSampleSplitGpxFiles(): Array<{
  fileName: string;
  content: string;
}> {
  const buildSampleXml = (
    name: string,
    points: Array<{
      lat: number;
      lon: number;
      ele: number;
      timeIso: string;
      hr: number;
      cad: number;
      power: number;
    }>,
  ) => {
    const pts = points
      .map(
        (p) => `      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}">
        <ele>${p.ele.toFixed(1)}</ele>
        <time>${p.timeIso}</time>
        <extensions>
          <power>${p.power}</power>
          <gpxtpx:TrackPointExtension>
            <gpxtpx:hr>${p.hr}</gpxtpx:hr>
            <gpxtpx:cad>${p.cad}</gpxtpx:cad>
          </gpxtpx:TrackPointExtension>
        </extensions>
      </trkpt>`,
      )
      .join("\n");

    return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Trainingload.ai Sample" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
  <metadata>
    <name>${escapeXml(name)}</name>
    <time>${points[0].timeIso}</time>
  </metadata>
  <trk>
    <name>${escapeXml(name)}</name>
    <trkseg>
${pts}
    </trkseg>
  </trk>
</gpx>
`;
  };

  const baseMs = Date.parse("2026-09-14T07:00:00.000Z");
  const part1Points = Array.from({ length: 36 }, (_, i) => {
    const progress = i / 35;
    const angle = progress * Math.PI * 0.9;
    return {
      lat: 45.825 + Math.sin(angle) * 0.018 + progress * 0.012,
      lon: 6.855 + progress * 0.032 + Math.cos(angle * 2) * 0.004,
      ele: 1035 + progress * 245 + Math.sin(progress * Math.PI * 3) * 8,
      timeIso: new Date(baseMs + i * 30_000).toISOString(),
      hr: Math.round(142 + progress * 22),
      cad: Math.round(84 + Math.sin(progress * Math.PI) * 6),
      power: Math.round(215 + progress * 45),
    };
  });

  // 3-minute café / restart gap between part 1 end (07:17:30) and part 2 start (07:20:30)
  const part2StartMs = baseMs + 35 * 30_000 + 180_000;
  const last1 = part1Points[part1Points.length - 1];
  const part2Points = Array.from({ length: 36 }, (_, i) => {
    const progress = i / 35;
    const angle = progress * Math.PI * 0.95;
    return {
      lat: last1.lat - Math.sin(angle) * 0.014 - progress * 0.016,
      lon: last1.lon + progress * 0.028 - Math.sin(angle * 2) * 0.005,
      ele: last1.ele + 45 * Math.sin(progress * Math.PI) - progress * 190,
      timeIso: new Date(part2StartMs + i * 30_000).toISOString(),
      hr: Math.round(156 - progress * 14),
      cad: Math.round(88 - progress * 4),
      power: Math.round(230 - progress * 35),
    };
  });

  return [
    {
      fileName: "morning-climb-part-1.gpx",
      content: buildSampleXml("Alpine Valley Ride — Part 1", part1Points),
    },
    {
      fileName: "ridge-descent-part-2.gpx",
      content: buildSampleXml("Alpine Valley Ride — Part 2", part2Points),
    },
  ];
}
