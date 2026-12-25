import { axisValue } from "./fit-chart-axis";
import type { ChartRange } from "./fit-view-model";
import type {
  FitMessage,
  FitRecordTrendPoint,
  FitRoutePoint,
  FitVisualization,
} from "./fit-view-model";
import { semicirclesToDegrees } from "./fit-value-format";
import { computeDefaultExaggeration } from "@/lib/route-terrain/projection";
import { deriveSmoothedGrades } from "@/lib/route-terrain/metrics";

const EARTH_RADIUS_M = 6_371_000;
const MAX_ROUTE_POINTS = 1_500;
const MAX_TREND_POINTS = 1_200;
const TREND_METRICS = [
  "speedMps",
  "altitudeM",
  "heartRateBpm",
  "powerW",
  "cadenceRpm",
  "temperatureC",
  "gradePercent",
] as const satisfies ReadonlyArray<keyof FitRecordTrendPoint>;

export function finite(row: FitMessage, ...keys: string[]) {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return undefined;
}

function round(value: number, digits = 3) {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function range(values: number[]) {
  if (values.length === 0) return 0;
  let minimum = values[0];
  let maximum = values[0];
  for (const value of values) {
    minimum = Math.min(minimum, value);
    maximum = Math.max(maximum, value);
  }
  return maximum - minimum;
}

function sample<T>(values: T[], maximum: number) {
  if (values.length <= maximum) return values;
  const lastIndex = values.length - 1;
  return Array.from(
    { length: maximum },
    (_, index) => values[Math.round((index * lastIndex) / (maximum - 1))],
  );
}

function sampleTrends(
  values: FitRecordTrendPoint[],
  maximum: number,
): FitRecordTrendPoint[] {
  if (values.length <= maximum) return values;
  const metrics = TREND_METRICS.filter((metric) =>
    values.some((point) => point[metric] !== undefined),
  );
  if (metrics.length === 0) return sample(values, maximum);

  const pointsPerBucket = 2 + metrics.length * 2;
  const bucketCount = Math.max(1, Math.floor((maximum - 2) / pointsPerBucket));
  const interior = values.slice(1, -1);
  const bucketSize = Math.ceil(interior.length / bucketCount);
  const selected = new Set<number>([0, values.length - 1]);

  for (let start = 0; start < interior.length; start += bucketSize) {
    const end = Math.min(interior.length, start + bucketSize);
    selected.add(start + 1);
    selected.add(end);
    for (const metric of metrics) {
      let minimumIndex: number | undefined;
      let maximumIndex: number | undefined;
      for (let index = start; index < end; index += 1) {
        const value = interior[index][metric];
        if (typeof value !== "number") continue;
        if (
          minimumIndex === undefined ||
          value < (interior[minimumIndex][metric] as number)
        ) {
          minimumIndex = index;
        }
        if (
          maximumIndex === undefined ||
          value > (interior[maximumIndex][metric] as number)
        ) {
          maximumIndex = index;
        }
      }
      if (minimumIndex !== undefined) selected.add(minimumIndex + 1);
      if (maximumIndex !== undefined) selected.add(maximumIndex + 1);
    }
  }

  const positions = [...selected].toSorted((left, right) => left - right);
  const sampled = positions.map((index) => values[index]);
  // A missing measurement between retained samples must still interrupt its line.
  for (let i = 1; i < sampled.length; i++) {
    // Window positions are local but point.index always identifies the source Record.
    const next = sampled[i];
    if (positions[i] - positions[i - 1] <= 1) continue;
    const skipped = values.slice(positions[i - 1] + 1, positions[i]);
    if (skipped.some((p) => p.breakBefore)) next.breakBefore = true;
    if (skipped.some((p) => p.slopeBreak || p.slope == null))
      next.slopeBreak = true;
    next.gaps = [...metrics, "elapsedSec", "distanceM"].filter((key) =>
      skipped.some((p) => p[key as keyof FitRecordTrendPoint] == null),
    );
    if (skipped.some((p) => p.speedMps === 0)) next.gaps.push("pace");
  }
  return sampled;
}

export function timestampMs(row: FitMessage) {
  const value = row.timestamp;
  if (typeof value !== "string") return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function coordinate(row: FitMessage) {
  const latitude = finite(row, "positionLat");
  const longitude = finite(row, "positionLong");
  if (latitude === undefined || longitude === undefined) return undefined;
  const lat = semicirclesToDegrees(latitude);
  const lon = semicirclesToDegrees(longitude);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : undefined;
}

function coordinateDistance(left: FitMessage, right: FitMessage) {
  const from = coordinate(left);
  const to = coordinate(right);
  if (!from || !to) return undefined;
  const meanLatitude = (((from.lat + to.lat) / 2) * Math.PI) / 180;
  const x = (((to.lon - from.lon) * Math.PI) / 180) * Math.cos(meanLatitude);
  const y = ((to.lat - from.lat) * Math.PI) / 180;
  return EARTH_RADIUS_M * Math.sqrt(x * x + y * y);
}

function segmentSpeed(left: FitMessage, right: FitMessage) {
  const leftTime = timestampMs(left);
  const rightTime = timestampMs(right);
  if (leftTime === undefined || rightTime === undefined) return undefined;
  const elapsedSeconds = (rightTime - leftTime) / 1_000;
  if (elapsedSeconds <= 0 || elapsedSeconds > 300) return undefined;
  const leftDistance = finite(left, "distance");
  const rightDistance = finite(right, "distance");
  const distance =
    leftDistance !== undefined &&
    rightDistance !== undefined &&
    rightDistance >= leftDistance
      ? rightDistance - leftDistance
      : coordinateDistance(left, right);
  if (distance === undefined) return undefined;
  const speed = distance / elapsedSeconds;
  return Number.isFinite(speed) && speed >= 0 && speed <= 80
    ? round(speed)
    : undefined;
}

// A stop at a record's timestamp closes the preceding segment. The next
// segment must not use that record, even if recording resumed seconds later.
function timerBreaks(records: FitMessage[], events: FitMessage[]) {
  const breaks = new Set<number>();
  const timer = events
    .flatMap((row) => {
      const time = timestampMs(row);
      if (
        row.event !== "timer" ||
        time === undefined ||
        typeof row.eventType !== "string"
      )
        return [];
      if (row.eventType === "start") return [{ time, paused: false }];
      if (row.eventType.startsWith("stop")) return [{ time, paused: true }];
      return [];
    })
    .sort((a, b) => a.time - b.time);
  if (timer.length === 0) return breaks;
  let paused = false,
    cursor = 0;
  records.forEach((row, index) => {
    const time = timestampMs(row);
    if (time === undefined) {
      breaks.add(index);
      return;
    }
    let interrupted = paused;
    while (cursor < timer.length && timer[cursor].time <= time) {
      const event = timer[cursor++];
      paused = event.paused;
      if (paused && event.time < time) interrupted = true;
    }
    if (index > 0 && interrupted) breaks.add(index);
  });
  return breaks;
}

function recordSpeeds(records: FitMessage[], breaks: Set<number>) {
  const recordedSpeeds = records.some(
    (record) => finite(record, "enhancedSpeed", "speed") != null,
  );
  return records.map((record, index) => {
    const recorded = finite(record, "enhancedSpeed", "speed");
    if (recorded !== undefined && recorded >= 0) return recorded;
    if (recordedSpeeds) return undefined;
    if (index > 0 && !breaks.has(index)) {
      const previous = segmentSpeed(records[index - 1], record);
      if (previous !== undefined) return previous;
    }
    if (index < records.length - 1 && !breaks.has(index + 1)) {
      return segmentSpeed(record, records[index + 1]);
    }
    return undefined;
  });
}

function cadence(row: FitMessage) {
  const whole = finite(row, "cadence");
  const fractional = finite(row, "fractionalCadence");
  if (whole === undefined) return undefined;
  return whole + (fractional ?? 0);
}

function buildTrends(
  records: FitMessage[],
  speeds: Array<number | undefined>,
  breaks: Set<number>,
) {
  const firstTimestamp = records.reduce<number | undefined>((first, record) => {
    if (first !== undefined) return first;
    return timestampMs(record);
  }, undefined);

  const useGpsDistance = !records.some(
    (row) => finite(row, "distance") != null,
  );
  let gpsDistance = 0;
  const trends = records.map((record, index): FitRecordTrendPoint => {
    const currentTimestamp = timestampMs(record);
    const step =
      useGpsDistance && index && !breaks.has(index)
        ? coordinateDistance(records[index - 1], record)
        : undefined;
    if (step != null) gpsDistance += step;
    return {
      index,
      elapsedSec:
        firstTimestamp !== undefined &&
        currentTimestamp !== undefined &&
        currentTimestamp >= firstTimestamp
          ? round((currentTimestamp - firstTimestamp) / 1_000, 1)
          : undefined,
      distanceM:
        useGpsDistance && coordinate(record)
          ? gpsDistance
          : finite(record, "distance"),
      speedMps: speeds[index],
      altitudeM: finite(record, "enhancedAltitude", "altitude"),
      heartRateBpm: finite(record, "heartRate"),
      powerW: finite(record, "power"),
      cadenceRpm: cadence(record),
      temperatureC: finite(record, "temperature"),
      gradePercent: finite(record, "grade"),
    };
  });
  // Smooth on full resolution, stopping at gaps, stationary points and resets.
  // The shared terrain helper uses a 25 m window either side and rejects spikes.
  let start = 0;
  for (let i = 1; i <= trends.length; i++) {
    const previous = trends[i - 1],
      point = trends[i];
    if (point) {
      const dt =
        point.elapsedSec != null && previous.elapsedSec != null
          ? point.elapsedSec - previous.elapsedSec
          : undefined;
      const dx =
        point.distanceM != null && previous.distanceM != null
          ? point.distanceM - previous.distanceM
          : undefined;
      point.breakBefore =
        breaks.has(i) ||
        (dt != null && (dt < 0 || dt > 300)) ||
        (dx != null && (dx < 0 || dx > 300));
      if (
        !point.breakBefore &&
        dx != null &&
        dx > 0 &&
        point.altitudeM != null &&
        previous.altitudeM != null
      )
        continue;
      point.slopeBreak = true;
    }
    if (i - start >= 2) {
      const segment = trends.slice(start, i);
      const grades = deriveSmoothedGrades(
        segment.map((p) => ({
          lat: 0,
          lon: 0,
          distanceM: p.distanceM!,
          elevationM: p.altitudeM,
          gradePct: p.gradePercent,
        })),
      );
      segment.forEach((p, j) => {
        p.slope = grades[j] ?? undefined;
      });
    }
    start = i;
  }
  return trends;
}

function buildRoute(records: FitMessage[], trends: FitRecordTrendPoint[]) {
  const geolocated = records
    .map((record, index) => ({ record, index, coordinate: coordinate(record) }))
    .filter(
      (
        item,
      ): item is {
        record: FitMessage;
        index: number;
        coordinate: { lat: number; lon: number };
      } => item.coordinate !== undefined,
    );
  if (geolocated.length < 2) {
    return { route3d: [] as FitRoutePoint[], verticalExaggeration: 1 };
  }

  const centerLat =
    geolocated.reduce((sum, item) => sum + item.coordinate.lat, 0) /
    geolocated.length;
  const centerLon =
    geolocated.reduce((sum, item) => sum + item.coordinate.lon, 0) /
    geolocated.length;
  const centerLatRad = (centerLat * Math.PI) / 180;
  // Keep exact extrema in addition to the evenly spaced route samples.
  const selected = new Set(sample(geolocated, MAX_ROUTE_POINTS - 2));
  let low = Infinity,
    high = -Infinity;
  let minPoint, maxPoint;
  for (const item of geolocated) {
    const altitude = finite(item.record, "enhancedAltitude", "altitude");
    if (altitude == null) continue;
    if (altitude < low) {
      low = altitude;
      minPoint = item;
    }
    if (altitude > high) {
      high = altitude;
      maxPoint = item;
    }
  }
  if (minPoint) selected.add(minPoint);
  if (maxPoint) selected.add(maxPoint);
  const route3d: FitRoutePoint[] = [...selected]
    .sort((a, b) => a.index - b.index)
    .map(({ record, index, coordinate: point }) => ({
      index,
      xM: round(
        EARTH_RADIUS_M *
          (((point.lon - centerLon) * Math.PI) / 180) *
          Math.cos(centerLatRad),
      ),
      zM: round(-EARTH_RADIUS_M * (((point.lat - centerLat) * Math.PI) / 180)),
      lat: round(point.lat, 6),
      lon: round(point.lon, 6),
      altitudeM: finite(record, "enhancedAltitude", "altitude"),
      distanceM: finite(record, "distance"),
      speedMps: trends[index].speedMps,
      heartRateBpm: finite(record, "heartRate"),
      powerW: finite(record, "power"),
      cadenceRpm: cadence(record),
      gradePct: trends[index].gradePercent ?? trends[index].slope,
      timestampMs: timestampMs(record),
    }));
  const altitudes = route3d
    .map((point) => point.altitudeM)
    .filter((value): value is number => value !== undefined);
  const xValues = route3d.map((point) => point.xM);
  const zValues = route3d.map((point) => point.zM);
  const horizontalExtent = Math.max(range(xValues), range(zValues));
  if (horizontalExtent < 1) {
    return { route3d: [] as FitRoutePoint[], verticalExaggeration: 1 };
  }
  const altitudeRange = range(altitudes);
  const verticalExaggeration = computeDefaultExaggeration(
    altitudeRange,
    horizontalExtent,
  );

  return {
    route3d,
    verticalExaggeration,
  };
}

export function buildFitVisualization(
  records: FitMessage[],
  events: FitMessage[] = [],
): FitVisualization {
  const breaks = timerBreaks(records, events);
  const speeds = recordSpeeds(records, breaks);
  const trends = buildTrends(records, speeds, breaks);
  const route = buildRoute(records, trends);
  return {
    ...route,
    trends: sampleTrends(trends, MAX_TREND_POINTS),
  };
}

// Resample from the original Records, never from a previous viewport.
// Resolve timers, neighbouring speeds and the distance origin before clipping.
export function buildChartWindow(
  records: FitMessage[],
  events: FitMessage[],
  { axis, from, to }: ChartRange,
) {
  const low = Math.min(from, to),
    high = Math.max(from, to);
  const breaks = timerBreaks(records, events);
  const points = buildTrends(
    records,
    recordSpeeds(records, breaks),
    breaks,
  ).filter((point) => {
    const x = axisValue(point, axis);
    return x != null && x >= low && x <= high;
  });
  for (let i = 1; i < points.length; i++) {
    if (points[i].index !== points[i - 1].index + 1)
      points[i].breakBefore = true;
  }
  return sampleTrends(points, 4096);
}
