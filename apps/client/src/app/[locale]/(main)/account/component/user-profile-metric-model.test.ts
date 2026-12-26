import { describe, expect, it } from "vitest";
import {
  getDefaultMetricEffectiveDate,
  mapFitnessMetricEffectiveRows,
} from "./user-profile-metric-model";

describe("getDefaultMetricEffectiveDate", () => {
  it("defaults new manual baselines to today instead of 1970-01-01", () => {
    const today = new Date().toISOString().slice(0, 10);
    expect(getDefaultMetricEffectiveDate(false)).toBe(today);
    expect(getDefaultMetricEffectiveDate(true)).toBe(today);
    expect(getDefaultMetricEffectiveDate(false)).not.toBe("1970-01-01");
  });
});

describe("mapFitnessMetricEffectiveRows", () => {
  it("prefers the server calendar date over the UTC timestamp date", () => {
    expect(
      mapFitnessMetricEffectiveRows([
        {
          recordedAt: "2026-08-03T16:00:00.000Z",
          effectiveDate: "2026-08-04",
          value: 173,
          source: "AUTO",
        },
      ]),
    ).toEqual([
      {
        effectiveDate: "2026-08-04",
        value: "173",
        source: "AUTO",
        editable: undefined,
        sourceInfo: null,
      },
    ]);
  });
});
