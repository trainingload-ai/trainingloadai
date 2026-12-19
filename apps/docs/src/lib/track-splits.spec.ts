import { describe, expect, it } from "vitest";
import {
  METERS_PER_MILE,
  buildTrackLaneReferenceRows,
  buildTrackPaceReferenceRows,
  buildTrackSplitSearch,
  calculateTrackSplits,
  formatTrackClockMinSec,
  formatTrackTimeTenths,
  getTrackLaneDistanceMeters,
  parseTrackSplitQuery,
} from "./track-splits";

describe("track-splits World Athletics geometry & split engine", () => {
  it("computes exact World Athletics 400m track lane lengths for Lanes 1–8", () => {
    const expected = [
      [1, 400.0],
      [2, 407.04],
      [3, 414.7],
      [4, 422.37],
      [5, 430.03],
      [6, 437.7],
      [7, 445.36],
      [8, 453.03],
    ] as const;

    for (const [lane, meters] of expected) {
      expect(Number(getTrackLaneDistanceMeters(lane).toFixed(2))).toBe(meters);
    }

    const table = buildTrackLaneReferenceRows(240);
    expect(table).toHaveLength(8);
    expect(table[0].extraMeters).toBe(0);
    expect(Number(table[7].extraMeters.toFixed(2))).toBe(53.03);
  });

  it("Test Case 1: 5000m in 20:00 (Lane 1) -> 12.50 laps, 1:36.0 / 48.0s / 24.0s, lap 12 = 19:12.0, finish = 20:00.0", () => {
    const res = calculateTrackSplits({
      distanceMeters: 5000,
      totalSeconds: 1200,
      lane: 1,
      stepMode: "full_lap",
    });

    expect(res).not.toBeNull();
    expect(res!.totalLaps).toBeCloseTo(12.5, 4);
    expect(formatTrackTimeTenths(res!.lap400Sec)).toBe("1:36.0");
    expect(formatTrackTimeTenths(res!.split200Sec)).toBe("48.0s");
    expect(formatTrackTimeTenths(res!.split100Sec)).toBe("24.0s");
    expect(formatTrackTimeTenths(res!.secPerKm)).toBe("4:00.0");
    expect(formatTrackClockMinSec(res!.secPerMile)).toBe("6:26");

    expect(res!.rows).toHaveLength(13); // 12 full 400m laps + final 200m
    expect(formatTrackTimeTenths(res!.rows[11].cumulativeSeconds)).toBe(
      "19:12.0",
    );
    expect(res!.rows.at(-1)?.cumulativeDistanceMeters).toBe(5000);
    expect(res!.rows.at(-1)?.cumulativeSeconds).toBe(1200);
    expect(formatTrackTimeTenths(res!.rows.at(-1)!.cumulativeSeconds)).toBe(
      "20:00.0",
    );
  });

  it("Test Case 2: 1500m in 4:30 (Lane 1) -> 3.75 laps, 400m = 1:12.0, 300m = 54.0s, finish = 4:30.0", () => {
    const res = calculateTrackSplits({
      distanceMeters: 1500,
      totalSeconds: 270,
      lane: 1,
      stepMode: "full_lap",
    });

    expect(res).not.toBeNull();
    expect(res!.totalLaps).toBeCloseTo(3.75, 4);
    expect(formatTrackTimeTenths(res!.lap400Sec)).toBe("1:12.0");
    expect(res!.rows).toHaveLength(4);
    expect(res!.rows.at(-1)?.segmentDistanceMeters).toBe(300);
    expect(formatTrackTimeTenths(res!.rows.at(-1)!.segmentSeconds)).toBe(
      "54.0s",
    );
    expect(res!.rows.at(-1)?.cumulativeSeconds).toBe(270);
    expect(formatTrackTimeTenths(res!.rows.at(-1)!.cumulativeSeconds)).toBe(
      "4:30.0",
    );
  });

  it("Test Case 3: 4:00/km pace on Lane 4 (422.37m) -> 1:41.4 / lap (+5.4s) and 11.84 laps for 5000m", () => {
    const res = calculateTrackSplits({
      distanceMeters: 5000,
      totalSeconds: 1200,
      lane: 4,
      stepMode: "full_lap",
    });

    expect(res).not.toBeNull();
    expect(Number(res!.laneLengthMeters.toFixed(2))).toBe(422.37);
    expect(formatTrackTimeTenths(res!.laneLapSec)).toBe("1:41.4");
    expect(Number(res!.laneDeltaSec.toFixed(1))).toBe(5.4);
    expect(Number(res!.totalLaps.toFixed(2))).toBe(11.84);
    expect(res!.rows.at(-1)?.cumulativeDistanceMeters).toBe(5000);
    expect(res!.rows.at(-1)?.cumulativeSeconds).toBe(1200);
  });

  it("closes 1 Mile (1609.344m) and 200m half-lap step mode cleanly at totalSeconds", () => {
    const mileRes = calculateTrackSplits({
      distanceMeters: METERS_PER_MILE,
      totalSeconds: 300, // 5:00 mile
      lane: 1,
      stepMode: "half_lap",
    });
    expect(mileRes).not.toBeNull();
    expect(mileRes!.rows.at(-1)?.cumulativeDistanceMeters).toBe(
      METERS_PER_MILE,
    );
    expect(mileRes!.rows.at(-1)?.cumulativeSeconds).toBe(300);
    expect(mileRes!.rows.at(-1)?.isFinish).toBe(true);
  });

  it("builds the 11-row SSR 400m track pace reference chart (3:00/km to 6:30/km)", () => {
    const rows = buildTrackPaceReferenceRows();
    expect(rows).toHaveLength(11);
    expect(rows[0].paceKmText).toBe("3:00");
    expect(rows.at(-1)?.paceKmText).toBe("6:30");
    const fourMinRow = rows.find((r) => r.paceKmText === "4:00")!;
    expect(fourMinRow.split400Text).toBe("1:36.0");
    expect(fourMinRow.split5000Text).toBe("20:00");
  });

  it("round-trips shareable URL query state cleanly", () => {
    const search = buildTrackSplitSearch({
      mode: "pace",
      distancePresetId: "1500m",
      customDistanceText: "1500",
      targetTimeText: "4:30",
      paceText: "3:00",
      paceUnit: "km",
      lane: 4,
      stepMode: "half_lap",
    });
    expect(search).toContain("mode=pace");
    expect(search).toContain("lane=4");
    expect(search).toContain("step=200m");

    const parsed = parseTrackSplitQuery(new URLSearchParams(search));
    expect(parsed.mode).toBe("pace");
    expect(parsed.distancePresetId).toBe("1500m");
    expect(parsed.paceText).toBe("3:00");
    expect(parsed.lane).toBe(4);
    expect(parsed.stepMode).toBe("half_lap");
  });
});
