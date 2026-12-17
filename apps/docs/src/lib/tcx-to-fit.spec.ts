import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { Decoder, Stream } from "@garmin/fitsdk";
import { createTranslator } from "next-intl";
import {
  buildSampleTcxFile,
  buildSampleTcxXml,
  convertTcxToFit,
  detectTrackFileFormat,
  formatActivityDistance,
  formatActivityDuration,
  formatFitFileSize,
  parseTcxForFit,
} from "./tcx-to-fit";

function decodeFit(bytes: Uint8Array) {
  const decoder = new Decoder(Stream.fromByteArray(bytes));
  const isFit = decoder.isFIT();
  const integrity = decoder.checkIntegrity();
  const { messages, errors } = decoder.read();
  return { isFit, integrity, messages, errors };
}

function toMillis(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return value;
  throw new Error(`Expected Date/number timestamp, got ${String(value)}`);
}

const dirtyBomAndNanTcx = `\uFEFF   <?xml version="1.0" encoding="UTF-8"?>
<!-- Exported by third-party watch -->
<tcx:TrainingCenterDatabase xmlns:tcx="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">
  <tcx:Activities>
    <tcx:Activity Sport="Running">
      <tcx:Lap StartTime="2026-10-01T07:00:00Z">
        <tcx:TotalTimeSeconds>90</tcx:TotalTimeSeconds>
        <tcx:DistanceMeters>300</tcx:DistanceMeters>
        <tcx:Calories>25</tcx:Calories>
        <tcx:Track>
          <tcx:Trackpoint />
          <tcx:Trackpoint><tcx:Time>2026-10-01T07:00:00Z</tcx:Time></tcx:Trackpoint>
          <tcx:Trackpoint>
            <tcx:Time>2026-10-01T07:00:00Z</tcx:Time>
            <tcx:Position>
              <tcx:LatitudeDegrees>45.94000</tcx:LatitudeDegrees>
              <tcx:LongitudeDegrees>6.88000</tcx:LongitudeDegrees>
            </tcx:Position>
            <tcx:AltitudeMeters>NaN</tcx:AltitudeMeters>
            <tcx:DistanceMeters>0</tcx:DistanceMeters>
            <tcx:HeartRateBpm><tcx:Value>0</tcx:Value></tcx:HeartRateBpm>
            <tcx:Extensions><ns3:TPX><ns3:RunCadence>86</ns3:RunCadence><ns3:Watts>260</ns3:Watts></ns3:TPX></tcx:Extensions>
          </tcx:Trackpoint>
          <tcx:Trackpoint>
            <tcx:Time>2026-10-01T07:00:45Z</tcx:Time>
            <tcx:Position>
              <tcx:LatitudeDegrees>45.94120</tcx:LatitudeDegrees>
              <tcx:LongitudeDegrees>6.88000</tcx:LongitudeDegrees>
            </tcx:Position>
            <tcx:AltitudeMeters>1120.5</tcx:AltitudeMeters>
            <tcx:DistanceMeters>150</tcx:DistanceMeters>
            <tcx:HeartRateBpm><tcx:Value>152</tcx:Value></tcx:HeartRateBpm>
            <tcx:Extensions><ns3:TPX><ns3:RunCadence>88</ns3:RunCadence><ns3:Watts>275</ns3:Watts></ns3:TPX></tcx:Extensions>
          </tcx:Trackpoint>
          <tcx:Trackpoint>
            <tcx:Time>2026-10-01T07:01:30Z</tcx:Time>
            <tcx:Position>
              <tcx:LatitudeDegrees>45.94240</tcx:LatitudeDegrees>
              <tcx:LongitudeDegrees>6.88000</tcx:LongitudeDegrees>
            </tcx:Position>
            <tcx:AltitudeMeters>1134.0</tcx:AltitudeMeters>
            <tcx:DistanceMeters>300</tcx:DistanceMeters>
            <tcx:HeartRateBpm>158</tcx:HeartRateBpm>
            <tcx:Extensions><ns3:TPX><ns3:RunCadence>NaN</ns3:RunCadence><ns3:Watts>280</ns3:Watts></ns3:TPX></tcx:Extensions>
          </tcx:Trackpoint>
        </tcx:Track>
      </tcx:Lap>
    </tcx:Activity>
  </tcx:Activities>
</tcx:TrainingCenterDatabase>`;

const timelessCourseTcx = `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">
  <Courses>
    <Course>
      <Name>Ridge Trail Loop</Name>
      <Track>
        <Trackpoint><Position><LatitudeDegrees>45.79292</LatitudeDegrees><LongitudeDegrees>6.97154</LongitudeDegrees></Position><AltitudeMeters>1200</AltitudeMeters></Trackpoint>
        <Trackpoint><Position><LatitudeDegrees>45.79382</LatitudeDegrees><LongitudeDegrees>6.97154</LongitudeDegrees></Position><AltitudeMeters>1200</AltitudeMeters></Trackpoint>
        <Trackpoint><Position><LatitudeDegrees>45.79472</LatitudeDegrees><LongitudeDegrees>6.97154</LongitudeDegrees></Position><AltitudeMeters>1222</AltitudeMeters></Trackpoint>
        <Trackpoint><Position><LatitudeDegrees>45.79562</LatitudeDegrees><LongitudeDegrees>6.97154</LongitudeDegrees></Position><AltitudeMeters>1214</AltitudeMeters></Trackpoint>
      </Track>
    </Course>
  </Courses>
</TrainingCenterDatabase>`;

const timelessFlatNoElevationTcx = `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase>
  <Activities>
    <Activity Sport="Biking">
      <Lap>
        <Track>
          <Trackpoint><Position><LatitudeDegrees>48.8566</LatitudeDegrees><LongitudeDegrees>2.3522</LongitudeDegrees></Position></Trackpoint>
          <Trackpoint><Position><LatitudeDegrees>48.8576</LatitudeDegrees><LongitudeDegrees>2.3522</LongitudeDegrees></Position></Trackpoint>
          <Trackpoint><Position><LatitudeDegrees>48.8586</LatitudeDegrees><LongitudeDegrees>2.3522</LongitudeDegrees></Position></Trackpoint>
        </Track>
      </Lap>
    </Activity>
  </Activities>
</TrainingCenterDatabase>`;

const indoorTrainerTcx = `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">
  <Activities>
    <Activity Sport="Biking">
      <Lap StartTime="2026-10-05T18:00:00Z">
        <TotalTimeSeconds>120</TotalTimeSeconds>
        <DistanceMeters>1000</DistanceMeters>
        <Track>
          <Trackpoint>
            <Time>2026-10-05T18:00:00Z</Time>
            <DistanceMeters>0</DistanceMeters>
            <HeartRateBpm><Value>135</Value></HeartRateBpm>
            <Cadence>88</Cadence>
            <Extensions><ns3:TPX><ns3:Watts>210</ns3:Watts></ns3:TPX></Extensions>
          </Trackpoint>
          <Trackpoint>
            <Time>2026-10-05T18:01:00Z</Time>
            <DistanceMeters>500</DistanceMeters>
            <HeartRateBpm><Value>145</Value></HeartRateBpm>
            <Cadence>90</Cadence>
            <Extensions><ns3:TPX><ns3:Watts>225</ns3:Watts></ns3:TPX></Extensions>
          </Trackpoint>
          <Trackpoint>
            <Time>2026-10-05T18:02:00Z</Time>
            <DistanceMeters>1000</DistanceMeters>
            <HeartRateBpm><Value>150</Value></HeartRateBpm>
            <Cadence>92</Cadence>
            <Extensions><ns3:TPX><ns3:Watts>235</ns3:Watts></ns3:TPX></Extensions>
          </Trackpoint>
        </Track>
      </Lap>
    </Activity>
  </Activities>
</TrainingCenterDatabase>`;

describe("TCX to FIT conversion & dirty fault tolerance", () => {
  it("converts the built-in sample TCX (<30 KB) into a valid multi-lap FIT 2.0 binary with 0 SDK errors", () => {
    const xml = buildSampleTcxXml();
    expect(new TextEncoder().encode(xml).byteLength).toBeLessThan(30 * 1024);

    const sampleFile = buildSampleTcxFile();
    expect(sampleFile.name).toMatch(/\.tcx$/);
    expect(sampleFile.size).toBeLessThan(30 * 1024);

    const result = convertTcxToFit(xml);
    expect(result.summary.sportKey).toBe("running");
    expect(result.summary.hasGps).toBe(true);
    expect(result.summary.gpsPointCount).toBe(60);
    expect(result.summary.hasHeartRate).toBe(true);
    expect(result.summary.hasCadence).toBe(true);
    expect(result.summary.hasPower).toBe(true);
    expect(result.summary.hasElevation).toBe(true);
    expect(result.summary.ascentMeters).toBeGreaterThan(50);
    expect(result.summary.lapCount).toBe(5);
    expect(result.summary.usedSyntheticTimestamps).toBe(false);

    const decoded = decodeFit(result.bytes);
    expect(decoded.isFit).toBe(true);
    expect(decoded.integrity).toBe(true);
    expect(decoded.errors).toEqual([]);
    expect(decoded.messages.recordMesgs).toHaveLength(60);
    expect(decoded.messages.lapMesgs).toHaveLength(5);
    expect(decoded.messages.sessionMesgs).toHaveLength(1);
    expect(decoded.messages.sessionMesgs![0]!.sport).toBe("running");
    expect(decoded.messages.sessionMesgs![0]!.avgHeartRate).toBeGreaterThan(120);
    expect(decoded.messages.sessionMesgs![0]!.avgPower).toBeGreaterThan(200);
  });

  it("cleans UTF-8 BOM, comments, namespaces, empty trackpoints, and NaN/zero sensor anomalies", () => {
    const parsed = parseTcxForFit(dirtyBomAndNanTcx);
    expect(parsed).not.toBeNull();
    expect(parsed!.skippedEmptyPoints).toBe(2);
    expect(parsed!.sanitizedAnomalyCount).toBe(3); // NaN altitude, 0 HR, NaN cadence
    expect(parsed!.pointCount).toBe(3);
    expect(parsed!.hasHeartRate).toBe(true);
    expect(parsed!.hasCadence).toBe(true);
    expect(parsed!.hasPower).toBe(true);
    expect(parsed!.needsSyntheticTimestamps).toBe(false);

    const result = convertTcxToFit(dirtyBomAndNanTcx);
    const decoded = decodeFit(result.bytes);
    expect(decoded.isFit).toBe(true);
    expect(decoded.integrity).toBe(true);
    expect(decoded.errors).toEqual([]);
    expect(decoded.messages.recordMesgs).toHaveLength(3);
    // Point 0 had NaN altitude and HR=0 -> stripped cleanly
    expect(decoded.messages.recordMesgs![0]!.enhancedAltitude).toBeUndefined();
    expect(decoded.messages.recordMesgs![0]!.heartRate).toBeUndefined();
    // Point 2 had direct <HeartRateBpm>158</HeartRateBpm> quirk -> preserved
    expect(decoded.messages.recordMesgs![2]!.heartRate).toBe(158);
    expect(decoded.messages.recordMesgs![2]!.cadence).toBeUndefined();
    expect(decoded.messages.recordMesgs![2]!.power).toBe(280);
  });

  it("synthesizes grade-adjusted monotonic timestamps for timeless TCX and honors target flat pace", () => {
    const parsed = parseTcxForFit(timelessCourseTcx);
    expect(parsed).not.toBeNull();
    expect(parsed!.needsSyntheticTimestamps).toBe(true);
    expect(parsed!.hasElevation).toBe(true);
    expect(parsed!.ascentMeters).toBe(22);

    const startTime = new Date("2026-10-10T08:00:00.000Z");
    const slow = convertTcxToFit(timelessCourseTcx, {
      flatPaceSecPerKm: 420,
      startTime,
    });
    const fast = convertTcxToFit(timelessCourseTcx, {
      flatPaceSecPerKm: 270,
      startTime,
    });

    expect(slow.summary.usedSyntheticTimestamps).toBe(true);
    expect(slow.summary.durationSeconds).toBeGreaterThan(
      fast.summary.durationSeconds,
    );

    const decoded = decodeFit(slow.bytes);
    expect(decoded.isFit).toBe(true);
    expect(decoded.integrity).toBe(true);
    expect(decoded.errors).toEqual([]);
    const records = decoded.messages.recordMesgs ?? [];
    expect(records).toHaveLength(4);
    for (let i = 1; i < records.length; i += 1) {
      expect(toMillis(records[i]!.timestamp)).toBeGreaterThan(
        toMillis(records[i - 1]!.timestamp),
      );
    }
  });

  it("omits ascent when TCX has no elevation data without fabricating altitude", () => {
    const result = convertTcxToFit(timelessFlatNoElevationTcx, {
      flatPaceSecPerKm: 300,
    });
    expect(result.summary.hasElevation).toBe(false);
    expect(result.summary.ascentMeters).toBeNull();
    expect(result.summary.sportKey).toBe("cycling");

    const decoded = decodeFit(result.bytes);
    expect(decoded.isFit).toBe(true);
    expect(decoded.integrity).toBe(true);
    expect(decoded.errors).toEqual([]);
    expect(decoded.messages.sessionMesgs![0]!.totalAscent).toBeUndefined();
  });

  it("supports indoor non-GPS TCX activities while preserving HR, cadence, power, and distance", () => {
    const result = convertTcxToFit(indoorTrainerTcx);
    expect(result.summary.hasGps).toBe(false);
    expect(result.summary.gpsPointCount).toBe(0);
    expect(result.summary.hasHeartRate).toBe(true);
    expect(result.summary.hasCadence).toBe(true);
    expect(result.summary.hasPower).toBe(true);
    expect(result.summary.distanceMeters).toBe(1000);
    expect(result.summary.durationSeconds).toBe(120);

    const decoded = decodeFit(result.bytes);
    expect(decoded.isFit).toBe(true);
    expect(decoded.integrity).toBe(true);
    expect(decoded.errors).toEqual([]);
    expect(decoded.messages.recordMesgs).toHaveLength(3);
    expect(decoded.messages.recordMesgs![0]!.positionLat).toBeUndefined();
    expect(decoded.messages.recordMesgs![1]!.power).toBe(225);
  });

  it("detects wrong formats (.gpx and .fit) by content magic bytes / XML root even when renamed", () => {
    const fitBytes = convertTcxToFit(buildSampleTcxXml()).bytes;
    expect(detectTrackFileFormat("already.fit", fitBytes)).toBe("fit");
    expect(detectTrackFileFormat("disguised.tcx", fitBytes)).toBe("fit");

    const gpxBytes = new TextEncoder().encode(
      '\uFEFF<?xml version="1.0"?><gpx version="1.1"><trk><trkseg><trkpt lat="45" lon="6"/></trkseg></trk></gpx>',
    );
    expect(detectTrackFileFormat("route.gpx", gpxBytes)).toBe("gpx");
    expect(detectTrackFileFormat("renamed.tcx", gpxBytes)).toBe("gpx");

    const tcxBytes = new TextEncoder().encode(dirtyBomAndNanTcx);
    expect(detectTrackFileFormat("activity.tcx", tcxBytes)).toBe("tcx");

    const randomBytes = new TextEncoder().encode("not a track file");
    expect(detectTrackFileFormat("notes.txt", randomBytes)).toBe("unknown");
  });

  it("formats display sizes, durations, and distances cleanly", () => {
    expect(formatFitFileSize(512)).toBe("512 B");
    expect(formatFitFileSize(68 * 1024)).toBe("68.0 KB");
    expect(formatFitFileSize(2.5 * 1024 * 1024)).toBe("2.50 MB");
    expect(formatActivityDuration(325)).toBe("5:25");
    expect(formatActivityDuration(3725)).toBe("1:02:05");
    expect(formatActivityDistance(850)).toBe("850 m");
    expect(formatActivityDistance(5024)).toBe("5.02 km");
  });
});

describe("tcxToFit localization across all 10 docs locales", () => {
  const directory = fileURLToPath(
    new URL("../../../../packages/messages/docs/", import.meta.url),
  );
  const locales = readdirSync(directory)
    .filter((file) => file.endsWith(".json"))
    .map((file) => file.replace(/\.json$/, ""));
  const read = (locale: string) =>
    JSON.parse(readFileSync(`${directory}/${locale}.json`, "utf8"));

  function collectLeafKeys(
    obj: Record<string, unknown>,
    prefix = "",
  ): string[] {
    const keys: string[] = [];
    for (const [key, value] of Object.entries(obj)) {
      const fullKey = prefix ? `${prefix}.${key}` : key;
      if (value && typeof value === "object" && !Array.isArray(value)) {
        keys.push(...collectLeafKeys(value as Record<string, unknown>, fullKey));
      } else {
        keys.push(fullKey);
      }
    }
    return keys;
  }

  const enLeafKeys = collectLeafKeys(read("en").tcxToFit);

  it.each(locales)(
    "renders every tcxToFit key in %s without missing translations",
    (locale) => {
      const messages = read(locale);
      expect(messages.tcxToFit).toBeDefined();
      const t = createTranslator({
        locale,
        messages,
        namespace: "tcxToFit",
        onError: (error) => {
          throw error;
        },
      });
      for (const key of enLeafKeys) {
        expect(
          t(key, {
            filename: "morning-run.fit",
            size: "68.0 KB",
            count: 5,
            pace: "6:00",
            points: "75",
            duration: "27m 14s",
            min: "2:30",
            max: "20:00",
          }),
        ).toBeTruthy();
      }
    },
  );

  it("keeps zh-hant tcxToFit copy strictly in Traditional Chinese", () => {
    const zhHant = JSON.stringify(read("zh-hant").tcxToFit);
    expect(zhHant).toContain("檔案");
    expect(zhHant).toContain("檢視器");
    expect(zhHant).not.toMatch(/文件|查看器|转换|记录|体验|预览|时间/);
  });
});
