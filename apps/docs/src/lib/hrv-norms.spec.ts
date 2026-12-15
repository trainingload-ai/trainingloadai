import { describe, expect, it } from "vitest";
import { ecgReference, compareHrv, parseHrv, parseAge } from "./hrv-norms";

describe("Lifelines 10-second ECG RMSSD (Table 1)", () => {
  it("retains the published medians and bounds for 35–39", () => {
    expect(ecgReference(35)).toEqual({
      min: 35,
      women: { median: 37.9, p2: 10.8, p98: 141.9 },
      men: { median: 32.8, p2: 8.6, p98: 123.8 },
    });
  });
});

it.each([
  [18, 15],
  [19, 15],
  [20, 20],
  [34, 30],
  [39, 35],
  [40, 40],
  [74, 70],
  [75, 75],
  [91, 75],
])("maps age %i to the original bin", (age, min) => {
  expect(ecgReference(age)?.min).toBe(min);
});
it("keeps source precision and does not extrapolate", () => {
  expect(ecgReference(65)?.men.p2).toBe(4.87);
  for (const age of [17, 18.5, 92, 95, NaN])
    expect(ecgReference(age)).toBeUndefined();
});
it("limits age and milliseconds separately", () => {
  expect(["17", "18", "35.5", "95", "96", ""].map(parseAge)).toEqual([
    null,
    18,
    null,
    95,
    null,
    null,
  ]);
  expect(
    [
      "",
      "4.9",
      "5",
      "59.4",
      "250",
      "250.1",
      "NaN",
      "Infinity",
      "0x40",
      "1e2",
      "12ms",
    ].map(parseHrv),
  ).toEqual([null, null, 5, 59.4, 250, null, null, null, null, null, null]);
});
it("compares only valid, matched readings with a supplied baseline", () => {
  expect(compareHrv(58, 64, true)).toEqual({ change: -6, percent: -9.375 });
  expect(compareHrv(58, 50, true)?.percent).toBe(16);
  expect(compareHrv(50, 50, true)?.percent).toBe(0);
  expect(compareHrv(58, 64, false)).toBeNull();
  expect(compareHrv(58, null, true)).toBeNull();
  expect(compareHrv(58, 0, true)).toBeNull();
  expect(compareHrv(null, 64, true)).toBeNull();
});
