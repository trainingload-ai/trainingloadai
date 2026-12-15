import { describe, expect, it } from "vitest";
import {
  courseEquivalent,
  gradeFactors,
  segmentPace,
  roundSeconds,
} from "./grade-adjusted-pace";

describe("hill pace conversions", () => {
  it("keeps full precision through both models and mile conversion", () => {
    const { empirical, minetti } = gradeFactors(6);
    expect(empirical).toBe(1.33);
    const flat = segmentPace(360, empirical, "hill");
    expect(roundSeconds(flat)).toBe(271);
    expect(roundSeconds(flat * 1.609344)).toBe(436);
    expect(roundSeconds(segmentPace(360, minetti, "hill"))).toBe(263);
    expect(segmentPace(flat, empirical, "flat")).toBeCloseTo(360, 10);
  });
});

it("rounds an interpolated half second up only at display", () => {
  const { empirical } = gradeFactors(5);
  const target = segmentPace(300, empirical, "flat");
  expect(target).toBeCloseTo(379.5, 10);
  expect(roundSeconds(target)).toBe(380);
  expect(roundSeconds(300 * 1.265)).toBe(380);
  expect(roundSeconds(379.499999)).toBe(379);
});

it("adds climb distance and projects back to the original race length", () => {
  const road = courseEquivalent(21.1, 400, 6300, 8);
  expect(road.km).toBeCloseTo(24.3);
  expect(road.secondsPerKm).toBeCloseTo(259.25926);
  expect(roundSeconds(road.time)).toBe(5470);
  expect(courseEquivalent(21.1, 400, 6300, 10).km).toBeCloseTo(25.1);
  expect(courseEquivalent(10, 0, 3000, 10).time).toBe(3000);
});

it("uses the downhill turning point and rejects extrapolation", () => {
  expect(gradeFactors(0)).toEqual({ empirical: 1, minetti: 1 });
  expect(gradeFactors(-9).empirical).toBe(0.88);
  expect(gradeFactors(-15).empirical).toBeCloseTo(0.9125);
  expect(gradeFactors(-30).empirical).toBe(1.2);
  expect(gradeFactors(30).empirical).toBe(3.85);
  for (const grade of [-30.01, 30.01, NaN, Infinity]) {
    expect(() => gradeFactors(grade)).toThrow(RangeError);
  }
});
