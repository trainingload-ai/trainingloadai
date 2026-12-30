import { describe, expect, it } from "vitest";
import { metricForecastEnd, vdotForecastWeek } from "@shared/metric-forecast-window";
import type { VdotForecastResult } from "@shared/vdot-forecast";

describe("overview forecast windows", () => {
  it.each([
    ["2026-03-07", "2026-03-14"],
    ["2026-12-28", "2027-01-04"],
    ["2024-02-26", "2024-03-04"],
  ])("ends seven calendar days after %s", (cutoff, end) => {
    expect(metricForecastEnd(cutoff)).toBe(end);
  });

  it("does not substitute a later week when day seven is missing", () => {
    const result: VdotForecastResult = {
      status: "READY", cutoffDate: "2026-12-28", timezone: "UTC",
      forecastId: "test", asOf: "2026-12-28", lastObservationAt: null,
      source: "FACTOR", modelVersion: null, history: [], estimatedCurrentLevel: 50,
      forecasts: [{ week: 2, startDate: "2027-01-05", endDate: "2027-01-11", point: 60, lower80: 59, upper80: 61 }],
    };
    expect(vdotForecastWeek(result)).toEqual({ points: [], estimate: undefined });
    const day = { date: "2027-01-04", point: 51, lower80: 50, upper80: 52 };
    result.dailyForecasts = [day, { ...day, date: "2027-01-05" }];
    expect(vdotForecastWeek(result)).toEqual({ points: [day], estimate: day });
    expect(vdotForecastWeek({ ...result, status: "INSUFFICIENT_HISTORY" })).toBeUndefined();
  });
});
