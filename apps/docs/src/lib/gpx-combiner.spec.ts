import { describe, expect, it } from "vitest";
import {
  DEFAULT_COMBINE_GPX_OPTIONS,
  GpxCombinerError,
  MAX_GPX_COMBINE_FILE_BYTES,
  analyzeGpxSegmentGaps,
  buildGpxRoutePreview,
  combineGpxFiles,
  createSampleSplitGpxFiles,
  escapeXml,
  parseGpxFile,
  sortGpxSegmentsChronologically,
} from "./gpx-combiner";

const TIMED_PART_1 = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Garmin"
  xmlns="http://www.topografix.com/GPX/1/1"
  xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"
  xmlns:gpxdata="http://www.cluetrust.com/XML/GPXDATA/1/0">
  <metadata><name>Morning Climb</name></metadata>
  <trk>
    <name>Morning Climb &amp; Tempo</name>
    <trkseg>
      <trkpt lat="45.0000" lon="6.0000">
        <ele>100</ele>
        <time>2026-09-10T08:00:00Z</time>
        <extensions>
          <power>210</power>
          <gpxtpx:TrackPointExtension>
            <gpxtpx:hr>145</gpxtpx:hr>
            <gpxtpx:cad>86</gpxtpx:cad>
            <gpxtpx:atemp>18</gpxtpx:atemp>
          </gpxtpx:TrackPointExtension>
        </extensions>
      </trkpt>
      <trkpt lat="45.0010" lon="6.0010">
        <ele>115</ele>
        <time>2026-09-10T08:01:00Z</time>
        <extensions>
          <power>225</power>
          <gpxtpx:TrackPointExtension>
            <gpxtpx:hr>152</gpxtpx:hr>
            <gpxtpx:cad>88</gpxtpx:cad>
          </gpxtpx:TrackPointExtension>
        </extensions>
      </trkpt>
    </trkseg>
  </trk>
</gpx>`;

const TIMED_PART_2 = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Strava"
  xmlns="http://www.topografix.com/GPX/1/1"
  xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
  <trk>
    <name>Ridge Finish</name>
    <trkseg>
      <trkpt lat="45.0020" lon="6.0020">
        <ele>130</ele>
        <time>2026-09-10T08:05:00Z</time>
        <extensions>
          <power>240</power>
          <gpxtpx:TrackPointExtension>
            <gpxtpx:hr>160</gpxtpx:hr>
            <gpxtpx:cad>90</gpxtpx:cad>
          </gpxtpx:TrackPointExtension>
        </extensions>
      </trkpt>
      <trkpt lat="45.0030" lon="6.0030">
        <ele>120</ele>
        <time>2026-09-10T08:06:00Z</time>
        <extensions>
          <power>195</power>
          <gpxtpx:TrackPointExtension>
            <gpxtpx:hr>148</gpxtpx:hr>
            <gpxtpx:cad>84</gpxtpx:cad>
          </gpxtpx:TrackPointExtension>
        </extensions>
      </trkpt>
    </trkseg>
  </trk>
</gpx>`;

const OVERLAPPING_PART_2 = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>Overlap Segment</name>
    <trkseg>
      <trkpt lat="45.0005" lon="6.0005"><ele>108</ele><time>2026-09-10T08:00:30Z</time></trkpt>
      <trkpt lat="45.0010" lon="6.0010"><ele>115</ele><time>2026-09-10T08:01:00Z</time></trkpt>
      <trkpt lat="45.0020" lon="6.0020"><ele>125</ele><time>2026-09-10T08:02:00Z</time></trkpt>
    </trkseg>
  </trk>
</gpx>`;

const TIMELESS_DAY_1 = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>Day 1 Trail</name>
    <trkseg>
      <trkpt lat="46.0000" lon="7.0000"><ele>800</ele></trkpt>
      <trkpt lat="46.0100" lon="7.0100"><ele>950</ele></trkpt>
    </trkseg>
  </trk>
</gpx>`;

const TIMELESS_DAY_2_GPX10 = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.0" xmlns="http://www.topografix.com/GPX/1/0">
  <trk>
    <name>Day 2 Trail</name>
    <trkseg>
      <trkpt lat="46.0100" lon="7.0100"><ele>950</ele></trkpt>
      <trkpt lat="46.0200" lon="7.0200"><ele>1100</ele></trkpt>
    </trkseg>
  </trk>
</gpx>`;

describe("gpx-combiner pure engine", () => {
  it("parses timestamped GPX files with HR, power, cadence, temp, elevation, and namespaces", () => {
    const parsed = parseGpxFile("part-1.gpx", TIMED_PART_1, "p1");
    expect(parsed.id).toBe("p1");
    expect(parsed.trackName).toBe("Morning Climb & Tempo");
    expect(parsed.pointCount).toBe(2);
    expect(parsed.hasTimestamps).toBe(true);
    expect(parsed.elapsedSeconds).toBe(60);
    expect(parsed.elevationGainMeters).toBe(15);
    expect(parsed.distanceMeters).toBeGreaterThan(100);
    expect(parsed.extensions).toEqual({
      heartRate: true,
      power: true,
      cadence: true,
      elevation: true,
      temperature: true,
    });
    expect(parsed.namespaces.gpxtpx).toBe(
      "http://www.garmin.com/xmlschemas/TrackPointExtension/v1",
    );
    expect(parsed.namespaces.gpxdata).toBe(
      "http://www.cluetrust.com/XML/GPXDATA/1/0",
    );
  });

  it("auto-sorts timestamped GPX files chronologically and detects gaps vs overlaps", () => {
    const part2 = parseGpxFile("part-2.gpx", TIMED_PART_2, "p2");
    const part1 = parseGpxFile("part-1.gpx", TIMED_PART_1, "p1");

    const sorted = sortGpxSegmentsChronologically([part2, part1]);
    expect(sorted.map((s) => s.id)).toEqual(["p1", "p2"]);

    const gaps = analyzeGpxSegmentGaps(sorted);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({
      fromId: "p1",
      toId: "p2",
      status: "gap",
      gapMs: 4 * 60 * 1000,
    });

    const overlapPart = parseGpxFile("overlap.gpx", OVERLAPPING_PART_2, "ov");
    const overlapGaps = analyzeGpxSegmentGaps([part1, overlapPart]);
    expect(overlapGaps[0].status).toBe("overlap");
    expect(overlapGaps[0].gapMs).toBe(-30_000);
  });

  it("merges timeless GPX 1.1 and GPX 1.0 routes while preserving manual order", () => {
    const day2 = parseGpxFile("day-2.gpx", TIMELESS_DAY_2_GPX10, "d2");
    const day1 = parseGpxFile("day-1.gpx", TIMELESS_DAY_1, "d1");

    expect(day1.hasTimestamps).toBe(false);
    expect(day2.hasTimestamps).toBe(false);
    expect(day2.gpxVersion).toBe("1.0");

    // Chronological sort preserves manual order for timeless routes
    const ordered = sortGpxSegmentsChronologically([day2, day1]);
    expect(ordered.map((f) => f.id)).toEqual(["d2", "d1"]);

    const gaps = analyzeGpxSegmentGaps([day1, day2]);
    expect(gaps[0]).toEqual({
      fromId: "d1",
      toId: "d2",
      gapMs: null,
      status: "timeless",
    });

    const merged = combineGpxFiles([day1, day2], {
      ...DEFAULT_COMBINE_GPX_OPTIONS,
      segmentMode: "single",
      trackName: "2-Day Tour du Mont Blanc",
    });

    expect(merged.summary.hasTimestamps).toBe(false);
    expect(merged.summary.elapsedSeconds).toBeNull();
    expect(merged.summary.totalPoints).toBe(4);
    expect(merged.summary.trackSegmentCount).toBe(1);
    expect(merged.summary.elevationGainMeters).toBe(300);
    expect(merged.fileName).toBe("2-day-tour-du-mont-blanc.gpx");
    expect(merged.xml).not.toContain("<time>");
    expect(merged.xml).toContain('version="1.1"');

    // Round-trip parse verification
    const reparsed = parseGpxFile(merged.fileName, merged.xml);
    expect(reparsed.pointCount).toBe(4);
    expect(reparsed.trackName).toBe("2-Day Tour du Mont Blanc");
  });

  it("supports single <trkseg> vs separate <trkseg> blocks inside one <trk>", () => {
    const part1 = parseGpxFile("part-1.gpx", TIMED_PART_1, "p1");
    const part2 = parseGpxFile("part-2.gpx", TIMED_PART_2, "p2");

    const single = combineGpxFiles([part1, part2], {
      ...DEFAULT_COMBINE_GPX_OPTIONS,
      segmentMode: "single",
    });
    expect(single.summary.trackSegmentCount).toBe(1);
    expect(single.xml.match(/<trkseg>/g)).toHaveLength(1);
    expect(single.xml.match(/<trk>/g)).toHaveLength(1);

    const separate = combineGpxFiles([part1, part2], {
      ...DEFAULT_COMBINE_GPX_OPTIONS,
      segmentMode: "separate",
    });
    expect(separate.summary.trackSegmentCount).toBe(2);
    expect(separate.xml.match(/<trkseg>/g)).toHaveLength(2);
    expect(separate.xml.match(/<trk>/g)).toHaveLength(1);
    // Separate mode avoids adding artificial straight-line distance across the gap between files
    expect(separate.summary.distanceMeters).toBeLessThan(
      single.summary.distanceMeters,
    );
  });

  it("trims overlapping trackpoints by default and keeps all when overlapHandling is 'keep'", () => {
    const part1 = parseGpxFile("part-1.gpx", TIMED_PART_1, "p1");
    const overlap = parseGpxFile("overlap.gpx", OVERLAPPING_PART_2, "ov");

    const trimmed = combineGpxFiles([part1, overlap], {
      ...DEFAULT_COMBINE_GPX_OPTIONS,
      overlapHandling: "trim",
    });
    expect(trimmed.summary.trimmedOverlapCount).toBe(2);
    expect(trimmed.summary.totalPoints).toBe(3);

    const kept = combineGpxFiles([part1, overlap], {
      ...DEFAULT_COMBINE_GPX_OPTIONS,
      overlapHandling: "keep",
    });
    expect(kept.summary.trimmedOverlapCount).toBe(0);
    expect(kept.summary.totalPoints).toBe(5);
  });

  it("preserves HR, power, cadence, elevation, and namespaces when preserveExtensions is ON, and strips them when OFF", () => {
    const part1 = parseGpxFile("part-1.gpx", TIMED_PART_1, "p1");
    const part2 = parseGpxFile("part-2.gpx", TIMED_PART_2, "p2");

    const withExt = combineGpxFiles([part1, part2], {
      ...DEFAULT_COMBINE_GPX_OPTIONS,
      preserveExtensions: true,
      trackName: 'Climb <Part 1 & "Part 2">',
    });

    expect(withExt.xml).toContain(
      'xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"',
    );
    expect(withExt.xml).toContain("<gpxtpx:hr>145</gpxtpx:hr>");
    expect(withExt.xml).toContain("<gpxtpx:cad>90</gpxtpx:cad>");
    expect(withExt.xml).toContain("<power>240</power>");
    expect(withExt.xml).toContain("<ele>130</ele>");
    expect(withExt.xml).toContain(
      `<name>${escapeXml('Climb <Part 1 & "Part 2">')}</name>`,
    );
    expect(withExt.summary.extensions).toEqual({
      heartRate: true,
      power: true,
      cadence: true,
      elevation: true,
      temperature: true,
    });

    // Verify valid round-trip parse of escaped XML
    const reparsedWithExt = parseGpxFile(withExt.fileName, withExt.xml);
    expect(reparsedWithExt.trackName).toBe('Climb <Part 1 & "Part 2">');
    expect(reparsedWithExt.extensions.heartRate).toBe(true);
    expect(reparsedWithExt.extensions.power).toBe(true);

    const withoutExt = combineGpxFiles([part1, part2], {
      ...DEFAULT_COMBINE_GPX_OPTIONS,
      preserveExtensions: false,
    });
    expect(withoutExt.xml).not.toContain("<extensions");
    expect(withoutExt.xml).not.toContain("<ele>");
    expect(withoutExt.xml).not.toContain("xmlns:gpxtpx");
    expect(withoutExt.summary.extensions).toEqual({
      heartRate: false,
      power: false,
      cadence: false,
      elevation: false,
      temperature: false,
    });
  });

  it("supports GPX route (<rte><rtept>) fallback and generates aspect-ratio-corrected SVG preview", () => {
    const rteGpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
  <rte>
    <name>Bikepacking Route</name>
    <rtept lat="60.0" lon="10.0"><ele>200</ele></rtept>
    <rtept lat="60.1" lon="10.2"><ele>250</ele></rtept>
  </rte>
</gpx>`;

    const parsed = parseGpxFile("route.gpx", rteGpx, "r1");
    expect(parsed.pointCount).toBe(2);
    expect(parsed.trackName).toBe("Bikepacking Route");

    const preview = buildGpxRoutePreview([
      {
        fileId: "r1",
        fileName: "route.gpx",
        points: parsed.trackSegments[0].points,
      },
    ]);
    expect(preview.polylines).toHaveLength(1);
    expect(preview.startPoint).not.toBeNull();
    expect(preview.endPoint).not.toBeNull();
    expect(preview.bounds).toEqual({
      minLat: 60.0,
      maxLat: 60.1,
      minLon: 10.0,
      maxLon: 10.2,
    });
  });

  it("throws typed GpxCombinerError codes on malformed, empty, oversized, or trackpoint-free files", () => {
    expect(() => parseGpxFile("empty.gpx", "   ")).toThrowError(
      GpxCombinerError,
    );
    try {
      parseGpxFile("empty.gpx", "");
    } catch (err) {
      expect((err as GpxCombinerError).code).toBe("empty_file");
    }

    try {
      parseGpxFile("broken.gpx", "<gpx><trk><trkseg><trkpt lat='1' lon='2'></gpx>");
    } catch (err) {
      expect((err as GpxCombinerError).code).toBe("invalid_xml");
    }

    try {
      parseGpxFile("html.gpx", "<html><body>Not GPX</body></html>");
    } catch (err) {
      expect((err as GpxCombinerError).code).toBe("invalid_xml");
    }

    try {
      parseGpxFile(
        "empty-track.gpx",
        '<?xml version="1.0"?><gpx version="1.1"><trk><name>Empty</name><trkseg></trkseg></trk></gpx>',
      );
    } catch (err) {
      expect((err as GpxCombinerError).code).toBe("no_trackpoints");
    }

    const huge = "a".repeat(MAX_GPX_COMBINE_FILE_BYTES + 16);
    try {
      parseGpxFile("huge.gpx", huge);
    } catch (err) {
      expect((err as GpxCombinerError).code).toBe("file_too_large");
    }

    const singleFile = parseGpxFile("only-one.gpx", TIMED_PART_1);
    try {
      combineGpxFiles([singleFile]);
    } catch (err) {
      expect((err as GpxCombinerError).code).toBe("too_few_files");
    }
  });

  it("creates a realistic 2-part sample ride with HR, power, cadence, elevation, and a 3-minute gap", () => {
    const samples = createSampleSplitGpxFiles();
    expect(samples).toHaveLength(2);

    const parsed = samples.map((s, idx) =>
      parseGpxFile(s.fileName, s.content, `sample-${idx}`),
    );
    const gaps = analyzeGpxSegmentGaps(parsed);
    expect(gaps[0].status).toBe("gap");
    expect(gaps[0].gapMs).toBe(180_000);

    const combined = combineGpxFiles(parsed);
    expect(combined.summary.totalPoints).toBe(72);
    expect(combined.summary.extensions.heartRate).toBe(true);
    expect(combined.summary.extensions.power).toBe(true);
    expect(combined.summary.extensions.cadence).toBe(true);
    expect(combined.summary.extensions.elevation).toBe(true);
    expect(combined.preview.polylines).toHaveLength(2);
  });
});
