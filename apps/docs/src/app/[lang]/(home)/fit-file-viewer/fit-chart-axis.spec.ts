import { describe, it, expect } from "vitest";
import { axisTicks } from "./fit-chart-axis";

describe("viewer chart ticks", () => {
  it("keeps both endpoints and rounds interior labels on a 320px phone", () => {
    expect(axisTicks("elapsed", 0, 74321, 232)).toEqual([
      0, 18000, 36000, 54000, 74321,
    ]);
    expect(axisTicks("distance", 0, 161.51, 232)).toEqual([
      0, 40, 80, 120, 161.51,
    ]);
    expect(axisTicks("elapsed", 0, 74321, 970).length).toBeGreaterThan(5);
  });
  it("supports short, offset and index domains without colliding ticks", () => {
    expect(axisTicks("elapsed", 0, 32, 232)).toEqual([0, 10, 20, 32]);
    expect(axisTicks("distance", 0.02, 0.18, 232)).toEqual([
      0.02, 0.05, 0.1, 0.15, 0.18,
    ]);
    expect(axisTicks("index", 1, 2, 232)).toEqual([1, 2]);
    expect(axisTicks("index", 1, 1, 232)).toEqual([1]);
  });
});
