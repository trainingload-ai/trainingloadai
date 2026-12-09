import { describe, expect, it } from "vitest";
import {
  AGE_FACTOR_ANCHORS,
  TABLE_AGES,
  buildRacePredictorHrefForStandard,
  buildStandardsTableRows,
  buildVdotHrefForStandard,
  evaluateRunningStandard,
  formatDurationClock,
  formatTimeMMSS,
  getAgeFactor,
  getAgeTierBenchmarks,
  nearestTableAge,
  parseTimeToSeconds,
  predictRiegelRaceTimes,
  predictRiegelSeconds,
  runningStandardsToolId,
} from "./running-standards";

describe("running-standards math engine", () => {
  it("evaluates the default Male / Age 30 / 07:30 1-mile profile accurately", () => {
    const result = evaluateRunningStandard({
      distanceId: "1-mile",
      gender: "male",
      age: 30,
      timeSeconds: 450,
    });

    expect(result).not.toBeNull();
    expect(result!.tier).toBe("novice");
    expect(result!.nextTier).toBe("intermediate");
    expect(result!.nextTierTargetSeconds).toBe(398);
    expect(result!.secondsToNextTier).toBe(52);
    expect(result!.ageFactor).toBe(1);
    expect(result!.ageGradedPercent).toBe(49.6);
    expect(result!.percentile).toBe(45);
    expect(result!.topPercent).toBe(55);
    expect(result!.vdot).toBe(37.7);
    expect(result!.highlightedTableAge).toBe(30);

    const byKey = Object.fromEntries(
      result!.riegelPredictions.map((row) => [
        row.key,
        formatDurationClock(row.timeSeconds),
      ]),
    );
    expect(byKey).toEqual({
      "5k": "24:56",
      "10k": "52:00",
      half: "1:54:44",
      marathon: "3:59:13",
    });

    expect(result!.vdotHref).toBe("/vdot-calculator?d=1609.344&t=450&unit=mi");
    expect(result!.racePredictorHref).toBe(
      "/race-time-predictor?mode=race&race=custom&unit=mi&d=1&m=7&s=30",
    );
  });

  it("matches adult 20-39 baseline 1-mile standards for male and female", () => {
    const male30 = getAgeTierBenchmarks("1-mile", "male", 30);
    expect({
      beginner: formatTimeMMSS(male30.beginner),
      novice: formatTimeMMSS(male30.novice),
      intermediate: formatTimeMMSS(male30.intermediate),
      advanced: formatTimeMMSS(male30.advanced),
      elite: formatTimeMMSS(male30.elite),
    }).toEqual({
      beginner: "9:25",
      novice: "7:48",
      intermediate: "6:38",
      advanced: "5:46",
      elite: "5:08",
    });

    const female30 = getAgeTierBenchmarks("1-mile", "female", 30);
    expect({
      beginner: formatTimeMMSS(female30.beginner),
      novice: formatTimeMMSS(female30.novice),
      intermediate: formatTimeMMSS(female30.intermediate),
      advanced: formatTimeMMSS(female30.advanced),
      elite: formatTimeMMSS(female30.elite),
    }).toEqual({
      beginner: "10:40",
      novice: "9:00",
      intermediate: "7:44",
      advanced: "6:48",
      elite: "6:06",
    });
  });

  it("interpolates WMA-style age factors smoothly across 5-year brackets", () => {
    for (const anchor of AGE_FACTOR_ANCHORS) {
      expect(getAgeFactor(anchor.age)).toBe(anchor.factor);
    }
    expect(getAgeFactor(17)).toBe(1.036);
    expect(getAgeFactor(37)).toBe(1.008);
    expect(getAgeFactor(42)).toBe(1.032);
    expect(getAgeFactor(52)).toBe(1.11);
    expect(getAgeFactor(63)).toBe(1.242);
    expect(getAgeFactor(72)).toBe(1.404);
  });

  it("classifies every tier boundary and handles Elite and below-beginner cleanly", () => {
    const elite = evaluateRunningStandard({
      distanceId: "1-mile",
      gender: "male",
      age: 28,
      timeSeconds: 300,
    });
    expect(elite?.tier).toBe("elite");
    expect(elite?.nextTier).toBeNull();
    expect(elite?.secondsToNextTier).toBeNull();

    const advanced = evaluateRunningStandard({
      distanceId: "1-mile",
      gender: "female",
      age: 30,
      timeSeconds: 390,
    });
    expect(advanced?.tier).toBe("advanced");
    expect(advanced?.nextTier).toBe("elite");
    expect(advanced?.secondsToNextTier).toBe(24);

    const sub6Female = evaluateRunningStandard({
      distanceId: "1-mile",
      gender: "female",
      age: 30,
      timeSeconds: 359,
    });
    expect(sub6Female?.tier).toBe("elite");

    const belowBeginner = evaluateRunningStandard({
      distanceId: "1-mile",
      gender: "male",
      age: 30,
      timeSeconds: 660,
    });
    expect(belowBeginner?.tier).toBe("below_beginner");
    expect(belowBeginner?.nextTier).toBe("beginner");
    expect(belowBeginner?.secondsToNextTier).toBe(95);
  });

  it("builds 12 SSR table rows for each gender with 70+ marker and maps ages to nearest row", () => {
    const maleRows = buildStandardsTableRows("1-mile", "male");
    const femaleRows = buildStandardsTableRows("1-mile", "female");
    expect(maleRows).toHaveLength(TABLE_AGES.length);
    expect(femaleRows).toHaveLength(12);
    expect(maleRows.map((row) => row.age)).toEqual([...TABLE_AGES]);
    expect(maleRows[maleRows.length - 1].isPlusBracket).toBe(true);
    expect(maleRows[0].isPlusBracket).toBe(false);

    expect(nearestTableAge(15)).toBe(15);
    expect(nearestTableAge(17)).toBe(15);
    expect(nearestTableAge(18)).toBe(20);
    expect(nearestTableAge(32)).toBe(30);
    expect(nearestTableAge(33)).toBe(35);
    expect(nearestTableAge(78)).toBe(70);
  });

  it("parses MM:SS and HH:MM:SS strictly and rejects invalid clock inputs", () => {
    expect(parseTimeToSeconds("7:30")).toBe(450);
    expect(parseTimeToSeconds("07:30")).toBe(450);
    expect(parseTimeToSeconds("10:05")).toBe(605);
    expect(parseTimeToSeconds("0:45")).toBe(45);
    expect(parseTimeToSeconds("1:05:16")).toBe(3916);
    expect(parseTimeToSeconds("03:59:13")).toBe(14353);
    expect(parseTimeToSeconds("0:07:30")).toBe(450);
    expect(parseTimeToSeconds("7:60")).toBeNull();
    expect(parseTimeToSeconds("1:60:00")).toBeNull();
    expect(parseTimeToSeconds("1:05:60")).toBeNull();
    expect(parseTimeToSeconds("0:00:00")).toBeNull();
    expect(parseTimeToSeconds("7.5")).toBeNull();
    expect(parseTimeToSeconds("-5:00")).toBeNull();
    expect(parseTimeToSeconds("0:00")).toBeNull();
    expect(parseTimeToSeconds("")).toBeNull();
    expect(parseTimeToSeconds("abc")).toBeNull();
  });

  it("computes Riegel predictions, tool IDs, and deep-link helpers (with optional hours)", () => {
    const fiveK = predictRiegelSeconds(1609.344, 360, 5000);
    expect(Math.round(fiveK!)).toBe(1197); // 19:57
    const rows = predictRiegelRaceTimes(1609.344, 360);
    expect(rows.map((r) => r.key)).toEqual(["5k", "10k", "half", "marathon"]);
    expect(runningStandardsToolId("1-mile")).toBe("running_standards_1_mile");
    expect(buildVdotHrefForStandard("1-mile", 360)).toBe(
      "/vdot-calculator?d=1609.344&t=360&unit=mi",
    );
    expect(buildRacePredictorHrefForStandard("1-mile", 365)).toBe(
      "/race-time-predictor?mode=race&race=custom&unit=mi&d=1&m=6&s=5",
    );
    expect(buildRacePredictorHrefForStandard("1-mile", 3916)).toBe(
      "/race-time-predictor?mode=race&race=custom&unit=mi&d=1&h=1&m=5&s=16",
    );
  });

  it("returns null for out-of-range ages or times", () => {
    expect(
      evaluateRunningStandard({
        distanceId: "1-mile",
        gender: "male",
        age: 14,
        timeSeconds: 450,
      }),
    ).toBeNull();
    expect(
      evaluateRunningStandard({
        distanceId: "1-mile",
        gender: "male",
        age: 81,
        timeSeconds: 450,
      }),
    ).toBeNull();
    expect(
      evaluateRunningStandard({
        distanceId: "1-mile",
        gender: "male",
        age: 30,
        timeSeconds: 180,
      }),
    ).toBeNull();
    expect(
      evaluateRunningStandard({
        distanceId: "1-mile",
        gender: "male",
        age: 30,
        timeSeconds: 2000,
      }),
    ).toBeNull();
  });
});
