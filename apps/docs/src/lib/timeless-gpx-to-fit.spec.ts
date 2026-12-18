import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { Decoder, Stream } from "@garmin/fitsdk";
import { createTranslator } from "next-intl";
import {
  convertTimelessGpxToFit,
  formatEstimatedDuration,
  formatPaceClock,
  kmPaceToMilePace,
  milePaceToKmPace,
  parseGpxForTimelessFit,
  parsePaceClock,
} from "./timeless-gpx-to-fit";
import { computeGradeAdjustedSpeedMps } from "@shared/timeless-gpx-pacing";

function toMillis(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return value;
  throw new Error(`Expected timestamp Date/number, got ${String(value)}`);
}

function decodeFit(bytes: Uint8Array) {
  const decoder = new Decoder(Stream.fromByteArray(bytes));
  const integrity = decoder.checkIntegrity();
  const { messages, errors } = decoder.read();
  return { integrity, messages, errors };
}

const timelessHillGpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="LiveTrail">
  <metadata><name>Alpine Test</name></metadata>
  <trk>
    <name>Alpine Test</name>
    <type>trail_running</type>
    <trkseg>
      <trkpt lat="45.79292" lon="6.97154"><ele>1200</ele></trkpt>
      <trkpt lat="45.79382" lon="6.97154"><ele>1200</ele></trkpt>
      <trkpt lat="45.79472" lon="6.97154"><ele>1220</ele></trkpt>
      <trkpt lat="45.79562" lon="6.97154"><ele>1212</ele></trkpt>
      <trkpt lat="45.79652" lon="6.97154"><ele>1185</ele></trkpt>
    </trkseg>
  </trk>
</gpx>`;

const timelessFlatGpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Komoot">
  <trk>
    <name>Flat Park Loop</name>
    <trkseg>
      <trkpt lat="48.85660" lon="2.35220" />
      <trkpt lat="48.85750" lon="2.35220" />
      <trkpt lat="48.85840" lon="2.35220" />
      <trkpt lat="48.85930" lon="2.35220" />
    </trkseg>
  </trk>
</gpx>`;

const timelessRouteGpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="AllTrails">
  <rte>
    <name>Planned Ridge Route</name>
    <rtept lat="45.8000" lon="6.9800"><ele>1500</ele></rtept>
    <rtept lat="45.8010" lon="6.9800"><ele>1515</ele></rtept>
    <rtept lat="45.8020" lon="6.9800"><ele>1505</ele></rtept>
  </rte>
</gpx>`;

const normalTimestampedGpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Garmin Connect">
  <trk>
    <name>Morning Run</name>
    <type>running</type>
    <trkseg>
      <trkpt lat="31.2000" lon="121.4000"><ele>12</ele><time>2026-07-20T06:00:00.000Z</time></trkpt>
      <trkpt lat="31.2010" lon="121.4000"><ele>13</ele><time>2026-07-20T06:00:36.000Z</time></trkpt>
      <trkpt lat="31.2020" lon="121.4000"><ele>12</ele><time>2026-07-20T06:01:12.000Z</time></trkpt>
    </trkseg>
  </trk>
</gpx>`;

describe("timeless GPX to FIT conversion", () => {
  it("converts a timeless GPX with elevation into a valid FIT binary with grade-adjusted monotonic timestamps", () => {
    const parsed = parseGpxForTimelessFit(timelessHillGpx);
    expect(parsed).not.toBeNull();
    expect(parsed!.needsSyntheticTimestamps).toBe(true);
    expect(parsed!.pointCount).toBe(5);
    expect(parsed!.hasElevation).toBe(true);
    expect(parsed!.ascentMeters).toBe(20);
    expect(parsed!.descentMeters).toBe(35);

    const startTime = new Date("2026-08-28T08:00:00.000Z");
    const result = convertTimelessGpxToFit(timelessHillGpx, {
      flatPaceSecPerKm: 360,
      startTime,
    });

    const decoded = decodeFit(result.bytes);
    expect(decoded.integrity).toBe(true);
    expect(decoded.errors).toEqual([]);
    const fileIds = decoded.messages.fileIdMesgs ?? [];
    const records = decoded.messages.recordMesgs ?? [];
    const laps = decoded.messages.lapMesgs ?? [];
    const sessions = decoded.messages.sessionMesgs ?? [];
    const activities = decoded.messages.activityMesgs ?? [];

    expect(fileIds).toHaveLength(1);
    expect(fileIds[0]!.type).toBe("activity");
    expect(records).toHaveLength(5);
    expect(laps).toHaveLength(1);
    expect(sessions).toHaveLength(1);
    expect(activities).toHaveLength(1);

    for (let i = 1; i < records.length; i += 1) {
      expect(toMillis(records[i]!.timestamp)).toBeGreaterThan(
        toMillis(records[i - 1]!.timestamp),
      );
      expect(records[i]!.distance!).toBeGreaterThan(records[i - 1]!.distance!);
      expect(records[i]!.enhancedSpeed!).toBeGreaterThan(0);
    }

    const flatDt =
      (toMillis(records[1]!.timestamp) - toMillis(records[0]!.timestamp)) /
      1000;
    const uphillDt =
      (toMillis(records[2]!.timestamp) - toMillis(records[1]!.timestamp)) /
      1000;
    const gentleDownhillDt =
      (toMillis(records[3]!.timestamp) - toMillis(records[2]!.timestamp)) /
      1000;
    const steepDownhillDt =
      (toMillis(records[4]!.timestamp) - toMillis(records[3]!.timestamp)) /
      1000;

    // Uphill (+20%) must be noticeably slower than flat; gentle downhill (-8%) slightly faster; steep downhill (-27%) slower than gentle downhill
    expect(uphillDt).toBeGreaterThan(flatDt);
    expect(gentleDownhillDt).toBeLessThanOrEqual(flatDt);
    expect(steepDownhillDt).toBeGreaterThan(gentleDownhillDt);

    // Enhanced altitude (#78) preserved accurately without fabricating HR/power/cadence
    expect(records[0]!.enhancedAltitude).toBeCloseTo(1200, 1);
    expect(records[2]!.enhancedAltitude).toBeCloseTo(1220, 1);
    expect(records[0]!.heartRate).toBeUndefined();
    expect(records[0]!.power).toBeUndefined();
    expect(records[0]!.cadence).toBeUndefined();

    const session = sessions[0]!;
    expect(session.totalDistance).toBeCloseTo(result.summary.distanceMeters, 1);
    expect(session.totalAscent).toBe(20);
    expect(session.totalDescent).toBe(35);
    expect(session.totalElapsedTime).toBe(result.summary.durationSeconds);
    expect(session.enhancedAvgSpeed).toBeGreaterThan(0);
  });

  it("converts a timeless flat GPX without elevation tags without fabricating altitude", () => {
    const parsed = parseGpxForTimelessFit(timelessFlatGpx);
    expect(parsed).not.toBeNull();
    expect(parsed!.needsSyntheticTimestamps).toBe(true);
    expect(parsed!.hasElevation).toBe(false);

    const result = convertTimelessGpxToFit(timelessFlatGpx, {
      flatPaceSecPerKm: 300, // 5:00/km
      startTime: new Date("2026-08-28T08:00:00.000Z"),
    });

    const decoded = decodeFit(result.bytes);
    expect(decoded.integrity).toBe(true);
    expect(decoded.errors).toEqual([]);
    const records = decoded.messages.recordMesgs ?? [];
    const sessions = decoded.messages.sessionMesgs ?? [];
    expect(records).toHaveLength(4);
    for (const rec of records) {
      expect(rec.enhancedAltitude).toBeUndefined();
      expect(rec.enhancedSpeed).toBeGreaterThan(3.0);
    }
    expect(sessions[0]!.totalAscent).toBeUndefined();
    expect(sessions[0]!.totalDescent).toBeUndefined();
  });

  it("supports <rte><rtept> route GPX files lacking timestamps", () => {
    const parsed = parseGpxForTimelessFit(timelessRouteGpx);
    expect(parsed).not.toBeNull();
    expect(parsed!.needsSyntheticTimestamps).toBe(true);
    expect(parsed!.pointCount).toBe(3);

    const result = convertTimelessGpxToFit(timelessRouteGpx, {
      startTime: new Date("2026-08-28T08:00:00.000Z"),
    });
    const decoded = decodeFit(result.bytes);
    expect(decoded.integrity).toBe(true);
    expect(decoded.errors).toEqual([]);
    expect(decoded.messages.recordMesgs ?? []).toHaveLength(3);
    expect((decoded.messages.sessionMesgs ?? [])[0]!.totalAscent).toBe(15);
  });

  it("falls back to synthetic timestamps for partial, corrupt, duplicate, or backwards timestamps", () => {
    const partialGpx = `<gpx version="1.1"><trk><trkseg>
      <trkpt lat="45.79292" lon="6.97154"><time>2026-08-28T08:00:00Z</time></trkpt>
      <trkpt lat="45.79382" lon="6.97154" />
      <trkpt lat="45.79472" lon="6.97154"><time>invalid-date</time></trkpt>
    </trkseg></trk></gpx>`;
    const duplicateGpx = `<gpx version="1.1"><trk><trkseg>
      <trkpt lat="45.79292" lon="6.97154"><time>2026-08-28T08:00:00Z</time></trkpt>
      <trkpt lat="45.79382" lon="6.97154"><time>2026-08-28T08:00:00Z</time></trkpt>
      <trkpt lat="45.79472" lon="6.97154"><time>2026-08-28T08:00:00Z</time></trkpt>
    </trkseg></trk></gpx>`;
    const backwardsGpx = `<gpx version="1.1"><trk><trkseg>
      <trkpt lat="45.79292" lon="6.97154"><time>2026-08-28T08:05:00Z</time></trkpt>
      <trkpt lat="45.79382" lon="6.97154"><time>2026-08-28T08:00:00Z</time></trkpt>
    </trkseg></trk></gpx>`;

    for (const sample of [partialGpx, duplicateGpx, backwardsGpx]) {
      const parsed = parseGpxForTimelessFit(sample);
      expect(parsed?.needsSyntheticTimestamps).toBe(true);
      const result = convertTimelessGpxToFit(sample, {
        startTime: new Date("2026-08-28T08:00:00.000Z"),
      });
      const decoded = decodeFit(result.bytes);
      expect(decoded.integrity).toBe(true);
      expect(decoded.errors).toEqual([]);
      const records = decoded.messages.recordMesgs ?? [];
      for (let i = 1; i < records.length; i += 1) {
        expect(toMillis(records[i]!.timestamp)).toBeGreaterThan(
          toMillis(records[i - 1]!.timestamp),
        );
      }
    }
  });

  it("does NOT flag normal GPX files with real valid timestamps (zero regression)", () => {
    const parsed = parseGpxForTimelessFit(normalTimestampedGpx);
    expect(parsed).not.toBeNull();
    expect(parsed!.needsSyntheticTimestamps).toBe(false);
    expect(parsed!.validTimestampCount).toBe(3);
  });

  it("scales estimated duration proportionally with target flat pace", () => {
    const fast = convertTimelessGpxToFit(timelessHillGpx, {
      flatPaceSecPerKm: 270, // 4:30/km
      startTime: new Date("2026-08-28T08:00:00.000Z"),
    });
    const slow = convertTimelessGpxToFit(timelessHillGpx, {
      flatPaceSecPerKm: 420, // 7:00/km
      startTime: new Date("2026-08-28T08:00:00.000Z"),
    });
    expect(slow.summary.durationSeconds).toBeGreaterThan(
      fast.summary.durationSeconds,
    );
    expect(fast.summary.avgSpeedMps).toBeGreaterThan(slow.summary.avgSpeedMps);
    expect(computeGradeAdjustedSpeedMps(0.15, 360)).toBeLessThan(
      computeGradeAdjustedSpeedMps(0, 360),
    );
  });

  it("handles pace formatting, parsing, and unit conversions cleanly", () => {
    expect(formatPaceClock(360)).toBe("6:00");
    expect(formatPaceClock(270)).toBe("4:30");
    expect(parsePaceClock("6:00")).toBe(360);
    expect(parsePaceClock("04:30")).toBe(270);
    expect(parsePaceClock("5")).toBe(300);
    expect(parsePaceClock("5:60")).toBeNull();
    expect(parsePaceClock("abc")).toBeNull();
    expect(kmPaceToMilePace(360)).toBe(579);
    expect(milePaceToKmPace(579)).toBe(360);
    expect(formatEstimatedDuration(8280)).toBe("2h 18m");
    expect(formatEstimatedDuration(325)).toBe("5m 25s");
  });
});

describe("gpxToFit timeless localization across all 10 docs locales", () => {
  const directory = fileURLToPath(
    new URL("../../../../packages/messages/docs/", import.meta.url),
  );
  const locales = readdirSync(directory)
    .filter((file) => file.endsWith(".json"))
    .map((file) => file.replace(/\.json$/, ""));
  const read = (locale: string) =>
    JSON.parse(readFileSync(`${directory}/${locale}.json`, "utf8"));
  const reference = read("en").gpxToFit as Record<string, string>;

  it.each(locales)(
    "renders every gpxToFit key in %s without fallback",
    (locale) => {
      const messages = read(locale);
      expect(messages.gpxToFit).toBeDefined();
      const t = createTranslator({
        locale,
        messages,
        namespace: "gpxToFit",
        onError: (error) => {
          throw error;
        },
      });
      for (const key of Object.keys(reference)) {
        expect(
          t(key, {
            duration: "2h 18m",
            points: 952,
            min: "2:30",
            max: "20:00",
          }),
        ).toBeTruthy();
      }
    },
  );
});
