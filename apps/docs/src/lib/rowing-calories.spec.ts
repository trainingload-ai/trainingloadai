import { describe, expect, it } from "vitest";
import {
  ROWING_LIMITS,
  buildRowingPublicSearch,
  buildRowingReferenceRows,
  calculateRowingCalories,
  formatRowingSplit,
  parseRowingDurationSeconds,
  parseRowingPositiveNumber,
  parseRowingPublicQuery,
  parseRowingSplitSeconds,
} from "./rowing-calories";

describe("rowing-calories Concept2 formulas & validation", () => {
  it("Case 1 (default 2:05.0/500m, 30:00, 70 kg): computes 179.2 W, 458 kcal monitor, 441 kcal personal (-17 kcal)", () => {
    const res = calculateRowingCalories({
      mode: "split",
      splitSecPer500m: 125,
      durationSec: 1800,
      weight: 70,
      weightUnit: "kg",
    });

    expect(res).not.toBeNull();
    expect(res!.avgWatts).toBeCloseTo(179.2, 2);
    expect(res!.monitorCalPerHr).toBeCloseTo(916.73, 2);
    expect(Math.round(res!.monitorKcal)).toBe(458);
    expect(Math.round(res!.personalKcal!)).toBe(441);
    expect(res!.diffKcal).toBe(-17);
  });

  it("Case 2 (179.2 W, 30:00, 70 kg): matches Case 1 identically", () => {
    const res = calculateRowingCalories({
      mode: "watts",
      avgWatts: 179.2,
      durationSec: 1800,
      weight: 70,
      weightUnit: "kg",
    });

    expect(res).not.toBeNull();
    expect(res!.equivalentSplitSec).toBeCloseTo(125, 2);
    expect(formatRowingSplit(res!.equivalentSplitSec!)).toBe("2:05.0");
    expect(Math.round(res!.monitorKcal)).toBe(458);
    expect(Math.round(res!.personalKcal!)).toBe(441);
    expect(res!.diffKcal).toBe(-17);
  });

  it("Case 3 (2:00.0/500m, 30:00, 70 kg): computes ~202.55 W, 499 kcal monitor, 481 kcal personal", () => {
    const res = calculateRowingCalories({
      mode: "split",
      splitSecPer500m: 120,
      durationSec: 1800,
      weight: 70,
      weightUnit: "kg",
    });

    expect(res).not.toBeNull();
    expect(res!.avgWatts).toBeCloseTo(202.55, 2);
    expect(res!.monitorCalPerHr).toBeCloseTo(997.08, 1);
    expect(Math.round(res!.monitorKcal)).toBe(499);
    expect(Math.round(res!.personalKcal!)).toBe(481);
  });

  it("Case 4 (Monitor Cal/hr = 916.73, 30:00, 70 kg): never double-adds +300 and matches 458 / 441 kcal", () => {
    const res = calculateRowingCalories({
      mode: "monitor",
      monitorCalPerHr: 916.73,
      durationSec: 1800,
      weight: 70,
      weightUnit: "kg",
    });

    expect(res).not.toBeNull();
    expect(res!.monitorCalPerHr).toBeCloseTo(916.73, 2);
    expect(res!.avgWatts).toBeCloseTo(179.2, 1);
    expect(formatRowingSplit(res!.equivalentSplitSec!)).toBe("2:05.0");
    expect(Math.round(res!.monitorKcal)).toBe(458);
    expect(Math.round(res!.personalKcal!)).toBe(441);
    expect(res!.diffKcal).toBe(-17);
  });

  it("handles Monitor Cal/hr <= 300 gracefully without negative watts or fabricated split", () => {
    const res = calculateRowingCalories({
      mode: "monitor",
      monitorCalPerHr: 280,
      durationSec: 1800,
      weight: 70,
      weightUnit: "kg",
    });

    expect(res).not.toBeNull();
    expect(res!.avgWatts).toBe(0);
    expect(res!.equivalentSplitSec).toBeNull();
    expect(res!.personalCalPerHr!).toBeGreaterThanOrEqual(0);
    expect(res!.personalKcal!).toBeGreaterThanOrEqual(0);
  });

  it("supports omitted body weight by returning monitor estimate with null personal fields", () => {
    const res = calculateRowingCalories({
      mode: "split",
      splitSecPer500m: 125,
      durationSec: 1800,
      weight: null,
    });

    expect(res).not.toBeNull();
    expect(Math.round(res!.monitorKcal)).toBe(458);
    expect(res!.personalKcal).toBeNull();
    expect(res!.personalCalPerHr).toBeNull();
    expect(res!.diffKcal).toBeNull();
  });

  it("rejects empty, zero, negative, >=60s, and non-finite inputs", () => {
    expect(parseRowingSplitSeconds("")).toEqual({ ok: false, code: "empty" });
    expect(parseRowingSplitSeconds("0:00")).toEqual({
      ok: false,
      code: "non_positive",
    });
    expect(parseRowingSplitSeconds("-2:05")).toEqual({
      ok: false,
      code: "non_positive",
    });
    expect(parseRowingSplitSeconds("2:60")).toEqual({
      ok: false,
      code: "invalid_seconds",
    });
    expect(parseRowingSplitSeconds("abc")).toEqual({
      ok: false,
      code: "invalid_format",
    });

    expect(parseRowingDurationSeconds("")).toEqual({
      ok: false,
      code: "empty",
    });
    expect(parseRowingDurationSeconds("0:00")).toEqual({
      ok: false,
      code: "non_positive",
    });
    expect(parseRowingDurationSeconds("10:65")).toEqual({
      ok: false,
      code: "invalid_seconds",
    });
    expect(parseRowingDurationSeconds("-15:00")).toEqual({
      ok: false,
      code: "non_positive",
    });

    expect(parseRowingPositiveNumber("0", ROWING_LIMITS.watts)).toEqual({
      ok: false,
      code: "non_positive",
    });
    expect(parseRowingPositiveNumber("-50", ROWING_LIMITS.watts)).toEqual({
      ok: false,
      code: "non_positive",
    });
    expect(parseRowingPositiveNumber("NaN", ROWING_LIMITS.watts)).toEqual({
      ok: false,
      code: "invalid_format",
    });

    expect(
      calculateRowingCalories({
        mode: "watts",
        avgWatts: Number.NaN,
        durationSec: 1800,
      }),
    ).toBeNull();
  });

  it("builds the 7-row SSR quick reference chart from 1:45 to 3:00 / 500m", () => {
    const rows = buildRowingReferenceRows();
    expect(rows).toHaveLength(7);
    expect(rows.map((r) => r.splitShort)).toEqual([
      "1:45",
      "2:00",
      "2:05",
      "2:15",
      "2:30",
      "2:45",
      "3:00",
    ]);
    const defaultRow = rows.find((r) => r.splitShort === "2:05")!;
    expect(Math.round(defaultRow.kcal30Min)).toBe(458);
  });

  it("never serializes body weight into public share query strings", () => {
    const search = buildRowingPublicSearch({
      mode: "watts",
      splitText: "2:05.0",
      wattsText: "200",
      monitorCalPerHrText: "988",
      durationText: "45:00",
    });
    expect(search).toBe("?mode=watts&watts=200&dur=45%3A00");
    expect(search).not.toMatch(/weight|kg|lb|w=/i);

    const parsed = parseRowingPublicQuery(
      new URLSearchParams("mode=monitor&calhr=917&dur=30:00&w=70"),
    );
    expect(parsed.mode).toBe("monitor");
    expect(parsed.monitorCalPerHrText).toBe("917");
    expect(Object.keys(parsed)).not.toContain("weight");
  });
});
