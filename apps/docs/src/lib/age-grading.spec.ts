import { describe, expect, it } from "vitest";
import {
  AGE_GRADING_DEFAULTS,
  AGE_GRADING_DISTANCES,
  AGE_GRADING_DISTANCE_IDS,
  AGE_GRADING_MAX_AGE,
  AGE_GRADING_MAX_TIME_SECONDS,
  AGE_GRADING_MIN_AGE,
  QUICK_REFERENCE_AGES,
  WMA_LEVEL_IDS,
  buildQuickAgeReferenceRows,
  buildScoreTierChartRows,
  calculateAgeGrading,
  classifyWmaLevel,
  compareTwoRunners,
  finishTimeForTargetPercent,
  formatClockDuration,
  getMinFinishTimeSeconds,
  getWmaAgeFactor,
  isFinishTimeWithinBounds,
  parseAgeGradingQuery,
  parseFinishTimeToSeconds,
  parseIntegerAge,
  serializeAgeGradingQuery,
} from "./age-grading";

describe("age-grading math engine", () => {
  it("defines 8 road distances with monotonically increasing open-standard paces", () => {
    expect(AGE_GRADING_DISTANCE_IDS).toEqual([
      "1-mile",
      "5k",
      "8k",
      "10k",
      "15k",
      "10-miles",
      "half-marathon",
      "marathon",
    ]);

    expect(AGE_GRADING_DISTANCES["1-mile"].openStandardSeconds).toEqual({
      male: 232,
      female: 254,
    });
    expect(AGE_GRADING_DISTANCES["5k"].openStandardSeconds).toEqual({
      male: 769,
      female: 859,
    });
    expect(AGE_GRADING_DISTANCES["10k"].openStandardSeconds).toEqual({
      male: 1584,
      female: 1761,
    });
    expect(AGE_GRADING_DISTANCES["half-marathon"].openStandardSeconds).toEqual({
      male: 3451,
      female: 3772,
    });
    expect(AGE_GRADING_DISTANCES.marathon.openStandardSeconds).toEqual({
      male: 7235,
      female: 7796,
    });

    for (const gender of ["male", "female"] as const) {
      let prevPacePerKm = 0;
      for (const id of AGE_GRADING_DISTANCE_IDS) {
        const config = AGE_GRADING_DISTANCES[id];
        const pacePerKm = config.openStandardSeconds[gender] / config.distanceKm;
        expect(pacePerKm).toBeGreaterThan(prevPacePerKm);
        prevPacePerKm = pacePerKm;
      }
    }
  });

  it("returns 1.0000 for prime open ages 20–34 and smoothly decreases for juniors and masters", () => {
    for (const id of AGE_GRADING_DISTANCE_IDS) {
      for (const gender of ["male", "female"] as const) {
        for (let age = 20; age <= 34; age += 1) {
          expect(getWmaAgeFactor(id, gender, age)).toBe(1);
        }

        // Junior curve rises monotonically from age 8 to age 20
        for (let age = AGE_GRADING_MIN_AGE; age < 20; age += 1) {
          expect(getWmaAgeFactor(id, gender, age)).toBeLessThanOrEqual(
            getWmaAgeFactor(id, gender, age + 1),
          );
        }

        // Masters curve declines monotonically from age 34 to age 100
        for (let age = 34; age < AGE_GRADING_MAX_AGE; age += 1) {
          expect(getWmaAgeFactor(id, gender, age)).toBeGreaterThanOrEqual(
            getWmaAgeFactor(id, gender, age + 1),
          );
        }

        expect(getWmaAgeFactor(id, gender, 100)).toBeGreaterThan(0.15);
        expect(getWmaAgeFactor(id, gender, 100)).toBeLessThan(0.35);
      }
    }
  });

  it("computes the default Male / Age 45 / 5K / 22:00 example accurately", () => {
    const result = calculateAgeGrading({
      distanceId: "5k",
      gender: "male",
      age: 45,
      finishTimeSeconds: 22 * 60,
    });

    expect(result).not.toBeNull();
    expect(result!.openStandardSeconds).toBe(769);
    expect(result!.ageFactor).toBe(0.9154);
    expect(result!.ageStandardSeconds).toBeCloseTo(769 / 0.9154, 4);
    expect(result!.ageGradedPercent).toBe(63.6);
    expect(result!.level).toBe("local_class");
    expect(formatClockDuration(result!.ageGradedEquivalentSeconds)).toBe("20:08");
    expect(result!.vdot).toBeGreaterThan(40);
    expect(result!.vdotHref).toBe("/vdot-calculator?d=5000&t=1320&unit=km");
    expect(result!.racePredictorHref).toBe(
      "/race-time-predictor?mode=race&race=5k&unit=km&m=22&s=0",
    );
  });

  it("compares two runners across age, gender, and distance cleanly", () => {
    const runnerA = calculateAgeGrading({
      distanceId: "5k",
      gender: "female",
      age: 52,
      finishTimeSeconds: 25 * 60 + 30,
    });
    const runnerB = calculateAgeGrading({
      distanceId: "10k",
      gender: "male",
      age: 28,
      finishTimeSeconds: 44 * 60,
    });

    expect(runnerA).not.toBeNull();
    expect(runnerB).not.toBeNull();
    const comparison = compareTwoRunners(runnerA!, runnerB!);
    expect(comparison.winner).toBe("runnerA");
    expect(runnerA!.ageGradedPercent).toBeGreaterThan(runnerB!.ageGradedPercent);
    expect(comparison.percentDifference).toBeCloseTo(
      runnerA!.ageGradedPercent - runnerB!.ageGradedPercent,
      1,
    );

    const tie = compareTwoRunners(runnerB!, runnerB!);
    expect(tie.winner).toBe("tie");
    expect(tie.percentDifference).toBe(0);
  });

  it("classifies all 6 WMA performance levels at exact threshold boundaries", () => {
    expect(classifyWmaLevel(100)).toBe("world_record");
    expect(classifyWmaLevel(99.9)).toBe("world_class");
    expect(classifyWmaLevel(90)).toBe("world_class");
    expect(classifyWmaLevel(89.9)).toBe("national_class");
    expect(classifyWmaLevel(80)).toBe("national_class");
    expect(classifyWmaLevel(79.9)).toBe("regional_class");
    expect(classifyWmaLevel(70)).toBe("regional_class");
    expect(classifyWmaLevel(69.9)).toBe("local_class");
    expect(classifyWmaLevel(60)).toBe("local_class");
    expect(classifyWmaLevel(59.9)).toBe("recreational");
  });

  it("enforces age (8–100 integer) and physiological time (>80% WR and <12h) bounds", () => {
    expect(parseIntegerAge("8")).toBe(8);
    expect(parseIntegerAge("100")).toBe(100);
    expect(parseIntegerAge("7")).toBeNull();
    expect(parseIntegerAge("101")).toBeNull();
    expect(parseIntegerAge("45.5")).toBeNull();
    expect(parseIntegerAge("-10")).toBeNull();
    expect(parseIntegerAge("")).toBeNull();

    expect(parseFinishTimeToSeconds("22:00")).toBe(1320);
    expect(parseFinishTimeToSeconds("3:45:12")).toBe(13512);
    expect(parseFinishTimeToSeconds("00:59")).toBe(59);
    expect(parseFinishTimeToSeconds("22:60")).toBeNull();
    expect(parseFinishTimeToSeconds("0:00")).toBeNull();
    expect(parseFinishTimeToSeconds("abc")).toBeNull();

    // Male 5K WR = 769s -> 80% = 615.2s -> min valid is 616s
    expect(getMinFinishTimeSeconds("5k", "male")).toBe(616);
    expect(isFinishTimeWithinBounds("5k", "male", 615)).toBe(false);
    expect(isFinishTimeWithinBounds("5k", "male", 616)).toBe(true);
    expect(
      isFinishTimeWithinBounds("5k", "male", AGE_GRADING_MAX_TIME_SECONDS - 1),
    ).toBe(true);
    expect(
      isFinishTimeWithinBounds("5k", "male", AGE_GRADING_MAX_TIME_SECONDS),
    ).toBe(false);

    expect(
      calculateAgeGrading({
        distanceId: "5k",
        gender: "male",
        age: 7,
        finishTimeSeconds: 1320,
      }),
    ).toBeNull();
    expect(
      calculateAgeGrading({
        distanceId: "5k",
        gender: "male",
        age: 45,
        finishTimeSeconds: 600,
      }),
    ).toBeNull();
  });

  it("builds consistent SSR 6-tier score chart and 70% quick-reference age table", () => {
    const tierRows = buildScoreTierChartRows();
    expect(tierRows.map((r) => r.level)).toEqual([...WMA_LEVEL_IDS]);
    expect(tierRows[0].male5kSec).toBe(769);
    expect(tierRows[0].female5kSec).toBe(859);
    expect(tierRows[0].maleMarathonSec).toBe(7235);
    expect(tierRows[0].femaleMarathonSec).toBe(7796);
    // Lower percentage tier always corresponds to slower (larger) finish time
    for (let i = 0; i < tierRows.length - 1; i += 1) {
      expect(tierRows[i].male5kSec).toBeLessThan(tierRows[i + 1].male5kSec);
      expect(tierRows[i].femaleMarathonSec).toBeLessThan(
        tierRows[i + 1].femaleMarathonSec,
      );
    }

    const quickRows = buildQuickAgeReferenceRows();
    expect(quickRows.map((r) => r.age)).toEqual([...QUICK_REFERENCE_AGES]);
    for (const row of quickRows) {
      const checkMale5k = calculateAgeGrading({
        distanceId: "5k",
        gender: "male",
        age: row.age,
        finishTimeSeconds: row.male5k70Sec,
      });
      expect(checkMale5k?.ageGradedPercent).toBeCloseTo(70, 0);
      expect(
        finishTimeForTargetPercent("marathon", "female", row.age, 70),
      ).toBe(row.femaleMarathon70Sec);
    }
  });

  it("serializes and parses single and compare URL query strings cleanly", () => {
    expect(serializeAgeGradingQuery(AGE_GRADING_DEFAULTS)).toBe("");

    const customSingle = {
      ...AGE_GRADING_DEFAULTS,
      single: {
        gender: "female" as const,
        ageText: "52",
        distanceId: "10k" as const,
        timeText: "49:30",
      },
    };
    const singleQs = serializeAgeGradingQuery(customSingle);
    expect(singleQs).toBe("?g=female&age=52&d=10k&t=49%3A30");
    expect(parseAgeGradingQuery(singleQs).single).toEqual(customSingle.single);

    const compareState = {
      ...AGE_GRADING_DEFAULTS,
      mode: "compare" as const,
    };
    const compareQs = serializeAgeGradingQuery(compareState);
    expect(compareQs).toContain("mode=compare");
    expect(parseAgeGradingQuery(compareQs)).toEqual(compareState);
  });
});
