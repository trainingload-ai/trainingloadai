import type {
  FitFileIdentity,
  FitFileSummary,
  FitMessage,
  FitViewModel,
} from "./fit-view-model";
import { coordinate, finite, timestampMs } from "./fit-visualization-model";

function escapeXml(text: string) {
  return text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function tag(name: string, value: unknown) {
  return value == null ? "" : `<${name}>${value}</${name}>`;
}

function trackDistance(rows: FitMessage[], summary: FitFileSummary) {
  if (summary.distanceMeters != null) return summary.distanceMeters;
  const first = finite(rows[0], "distance");
  const last = finite(rows[rows.length - 1], "distance");
  return first != null && last != null && last >= first
    ? last - first
    : undefined;
}

export function availableTrackFormats(
  rows: FitMessage[],
  identity: FitFileIdentity,
  summary: FitFileSummary,
) {
  // TCX activity trackpoints require time but not position. Never synthesize
  // clocks, GPS, or a combined lap for unrelated multi-session sports.
  const activity =
    identity.type === "activity" || (!identity.type && summary.sessions === 1);
  const tcx =
    activity &&
    summary.sessions <= 1 &&
    rows.length >= 2 &&
    trackDistance(rows, summary) != null &&
    rows.every((row, i) => {
      const time = timestampMs(row);
      return time != null && (!i || time >= timestampMs(rows[i - 1])!);
    }) &&
    timestampMs(rows.at(-1)!)! > timestampMs(rows[0])!;
  let positions = 0;
  for (const row of rows) if (coordinate(row) && ++positions === 2) break;
  return { gpx: positions >= 2, tcx };
}

const xml = '<?xml version="1.0" encoding="UTF-8"?>';

function gpxTrack(name: string, rows: FitMessage[]) {
  const output = [
    xml,
    '<gpx version="1.1" creator="Trainingload.ai" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><trk>',
    tag("name", escapeXml(name)),
  ];
  let inSegment = false;
  for (const [index, row] of rows.entries()) {
    const coord = coordinate(row);
    const prev = index > 0 ? timestampMs(rows[index - 1]) : undefined;
    const time = timestampMs(row);
    if (
      inSegment &&
      (!coord ||
        (prev != null && time != null && (time < prev || time - prev > 300000)))
    ) {
      output.push("</trkseg>");
      inSegment = false;
    }
    if (!coord) continue;
    if (!inSegment) output.push("<trkseg>");
    inSegment = true;
    const hr = finite(row, "heartRate");
    const extensions =
      tag("gpxtpx:atemp", finite(row, "temperature")) +
      tag("gpxtpx:hr", hr && hr > 0 ? hr : null) +
      tag("gpxtpx:cad", finite(row, "cadence"));
    output.push(
      `<trkpt lat="${coord.lat.toFixed(9)}" lon="${coord.lon.toFixed(9)}">`,
      tag("ele", finite(row, "enhancedAltitude", "altitude")),
      tag("time", time == null ? null : row.timestamp),
      extensions
        ? "<extensions><gpxtpx:TrackPointExtension>" +
            extensions +
            "</gpxtpx:TrackPointExtension></extensions>"
        : "",
      "</trkpt>",
    );
  }
  if (inSegment) output.push("</trkseg>");
  return output.join("") + "</trk></gpx>";
}

function tcxActivity(rows: FitMessage[], { summary, identity }: FitViewModel) {
  const start = summary.startedAt ?? rows[0].timestamp;
  const duration =
    summary.timerSeconds ??
    summary.elapsedSeconds ??
    (timestampMs(rows.at(-1)!)! - timestampMs(rows[0])!) / 1000;
  const sport =
    identity.sport === "running"
      ? "Running"
      : identity.sport === "cycling"
        ? "Biking"
        : "Other";
  const output = [
    xml,
    '<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2"><Activities>',
    `<Activity Sport="${sport}"><Id>${start}</Id><Lap StartTime="${start}">`,
    tag("TotalTimeSeconds", duration),
    tag("DistanceMeters", trackDistance(rows, summary)),
    tag("Calories", summary.calories ?? 0),
    "<Intensity>Active</Intensity><TriggerMethod>Manual</TriggerMethod><Track>",
  ];
  for (const row of rows) {
    const coord = coordinate(row);
    const hr = finite(row, "heartRate");
    const ext =
      tag("ns3:Speed", finite(row, "enhancedSpeed", "speed")) +
      (sport === "Running"
        ? tag("ns3:RunCadence", finite(row, "cadence"))
        : "") +
      tag("ns3:Watts", finite(row, "power"));
    output.push(
      "<Trackpoint>",
      tag("Time", row.timestamp),
      coord
        ? `<Position><LatitudeDegrees>${coord.lat}</LatitudeDegrees><LongitudeDegrees>${coord.lon}</LongitudeDegrees></Position>`
        : "",
      tag("AltitudeMeters", finite(row, "enhancedAltitude", "altitude")),
      tag("DistanceMeters", finite(row, "distance")),
      hr == null || hr <= 0
        ? ""
        : `<HeartRateBpm><Value>${hr}</Value></HeartRateBpm>`,
      sport === "Running" ? "" : tag("Cadence", finite(row, "cadence")),
      ext ? "<Extensions><ns3:TPX>" + ext + "</ns3:TPX></Extensions>" : "",
      "</Trackpoint>",
    );
  }
  // TCX v2 requires Calories on every Lap even when the source has no such value.
  output.push("</Track>");
  if (summary.calories == null)
    output.push(
      "<Notes>Calories unavailable in FIT. Zero is a placeholder.</Notes>",
    );
  return (
    output.join("") + "</Lap></Activity></Activities></TrainingCenterDatabase>"
  );
}

export function exportTrack(
  format: "gpx" | "tcx",
  name: string,
  rows: FitMessage[],
  model: FitViewModel,
) {
  return {
    content: format === "gpx" ? gpxTrack(name, rows) : tcxActivity(rows, model),
    mimeType:
      format === "gpx"
        ? "application/gpx+xml;charset=utf-8"
        : "application/vnd.garmin.tcx+xml;charset=utf-8",
    fileName: `${name}.${format}`,
  };
}
