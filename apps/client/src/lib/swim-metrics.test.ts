import { describe, expect, it } from "vitest";
import { computeAverageSwolf, computeLengthSwolf, formatSwimPace, summarizeSwimLengths, swimChartRows } from "./swim-metrics";

describe("swim metrics", () => {
  it("excludes rest lengths from swimming distance, average pace and SWOLF", () => {
    const lengths = [
      { duration: 40, elapsedTime: 40, distance: 25, speed: 0.625, totalStrokes: 20 },
      { duration: 30, elapsedTime: 70, distance: 25, speed: 0, totalStrokes: 0 },
      { duration: 40, elapsedTime: 110, distance: 25, speed: 0.625, totalStrokes: 20 },
    ];
    expect(summarizeSwimLengths(lengths)).toEqual({ speed: 0.625, totalStrokes: 20, swolf: 60 });
    expect(swimChartRows(lengths)).toEqual([
      { elapsedTime: 40, distance: 25, pace: 160, totalStrokes: 20, swolf: 60 },
      { elapsedTime: 70, distance: 25, pace: undefined, totalStrokes: undefined, swolf: undefined },
      { elapsedTime: 110, distance: 50, pace: 160, totalStrokes: 20, swolf: 60 },
    ]);
  });

  it("formats pace per 100m and carries rounding into the next minute", () => {
    expect(formatSwimPace(100 / 115)).toBe("1:55");
    expect(formatSwimPace(100 / 119.8)).toBe("2:00");
  });

  it("does not invent pace when swimming speed is missing or invalid", () => {
    for (const speed of [undefined, null, 0, -1, NaN, Infinity]) {
      expect(formatSwimPace(speed)).toBeUndefined();
    }
  });
  it("computes SWOLF from elapsed seconds and strokes", () => {
    expect(computeLengthSwolf({ duration: 40, totalStrokes: 20 })).toBe(60);
  });

  it("excludes invalid lengths from the average", () => {
    expect(
      computeAverageSwolf([
        { duration: 40, totalStrokes: 20 },
        { duration: 36, totalStrokes: 18 },
        { duration: 0, totalStrokes: 0 },
      ]),
    ).toBe(57);
  });
});
