import { describe, expect, it } from "vitest";
import {
  AGE_FACTOR_ANCHORS,
  BOSTON_QUALIFYING_2026_STANDARDS,
  MARATHON_TABLE_AGES,
  TABLE_AGES,
  RUNNING_STANDARDS_TIERS,
  buildMilestonePaceRows,
  buildPaceChartHrefForStandard,
  buildRacePredictorHrefForStandard,
  buildStandardsTableRows,
  buildTrainingPlanHrefForStandard,
  buildVdotHrefForStandard,
  evaluateBostonQualifyingGap,
  evaluateRunningStandard,
  formatDurationClock,
  formatTimeMMSS,
  getAgeFactor,
  getAgeTierBenchmarks,
  getBostonQualifyingBracket,
  getDistanceConfig,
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

  it("evaluates the default Male / Age 30 / 50:00 10K profile accurately", () => {
    const result = evaluateRunningStandard({
      distanceId: "10k",
      gender: "male",
      age: 30,
      timeSeconds: 3000,
    });

    expect(result).not.toBeNull();
    expect(result!.tier).toBe("novice");
    expect(result!.nextTier).toBe("intermediate");
    expect(result!.nextTierTargetSeconds).toBe(2908);
    expect(result!.secondsToNextTier).toBe(92);
    expect(formatDurationClock(result!.paceSecPerKm)).toBe("5:00");
    expect(formatDurationClock(result!.paceSecPerMile)).toBe("8:03");
    expect(result!.ageFactor).toBe(1);
    expect(result!.ageGradedPercent).toBe(52.8);
    expect(result!.percentile).toBe(56);
    expect(result!.topPercent).toBe(44);
    expect(result!.vdot).toBe(40);
    expect(result!.highlightedTableAge).toBe(30);

    expect(result!.riegelPredictions.map((row) => row.key)).toEqual([
      "5k",
      "half",
      "marathon",
    ]);
    const byKey = Object.fromEntries(
      result!.riegelPredictions.map((row) => [
        row.key,
        formatDurationClock(row.timeSeconds),
      ]),
    );
    expect(byKey).toEqual({
      "5k": "23:59",
      half: "1:50:19",
      marathon: "3:50:01",
    });

    expect(result!.paceChartHref).toBe("/pace-charts/10k");
    expect(result!.vdotHref).toBe("/vdot-calculator?d=10000&t=3000&unit=km");
    expect(result!.racePredictorHref).toBe(
      "/race-time-predictor?mode=race&race=10k&unit=km&m=50&s=0",
    );
  });

  it("matches adult 20-39 baseline 10K standards with HH:MM:SS and MM:SS formatting", () => {
    const male30 = getAgeTierBenchmarks("10k", "male", 30);
    expect(male30).toEqual({
      beginner: 3916,
      novice: 3374,
      intermediate: 2908,
      advanced: 2525,
      elite: 2220,
    });
    expect({
      beginner: formatDurationClock(male30.beginner),
      novice: formatDurationClock(male30.novice),
      intermediate: formatDurationClock(male30.intermediate),
      advanced: formatDurationClock(male30.advanced),
      elite: formatDurationClock(male30.elite),
    }).toEqual({
      beginner: "1:05:16",
      novice: "56:14",
      intermediate: "48:28",
      advanced: "42:05",
      elite: "37:00",
    });

    const female30 = getAgeTierBenchmarks("10k", "female", 30);
    expect(female30).toEqual({
      beginner: 4540,
      novice: 3906,
      intermediate: 3374,
      advanced: 2944,
      elite: 2606,
    });
    expect({
      beginner: formatDurationClock(female30.beginner),
      novice: formatDurationClock(female30.novice),
      intermediate: formatDurationClock(female30.intermediate),
      advanced: formatDurationClock(female30.advanced),
      elite: formatDurationClock(female30.elite),
    }).toEqual({
      beginner: "1:15:40",
      novice: "1:05:06",
      intermediate: "56:14",
      advanced: "49:04",
      elite: "43:26",
    });

    const female70 = getAgeTierBenchmarks("10k", "female", 70);
    expect(formatDurationClock(female70.beginner)).toBe("1:42:54");
    expect(runningStandardsToolId("10k")).toBe("running_standards_10k");
  });

  it("supports HH:MM:SS 10K inputs, predictor hour params, and range bounds", () => {
    const beginnerMale = evaluateRunningStandard({
      distanceId: "10k",
      gender: "male",
      age: 30,
      timeSeconds: parseTimeToSeconds("1:05:16")!,
    });
    expect(beginnerMale).not.toBeNull();
    expect(beginnerMale!.tier).toBe("beginner");
    expect(beginnerMale!.nextTier).toBe("novice");
    expect(beginnerMale!.racePredictorHref).toBe(
      "/race-time-predictor?mode=race&race=10k&unit=km&h=1&m=5&s=16",
    );

    const seniorBeginner = evaluateRunningStandard({
      distanceId: "10k",
      gender: "female",
      age: 75,
      timeSeconds: parseTimeToSeconds("2:00:00")!,
    });
    expect(seniorBeginner).not.toBeNull();

    expect(
      evaluateRunningStandard({
        distanceId: "10k",
        gender: "male",
        age: 30,
        timeSeconds: 1200,
      }),
    ).toBeNull();
    expect(
      evaluateRunningStandard({
        distanceId: "10k",
        gender: "male",
        age: 30,
        timeSeconds: 12000,
      }),
    ).toBeNull();
  });

  it("evaluates the default Male / Age 30 / 25:00 5K profile with pace, VDOT, Riegel predictions, and parameterized CTAs", () => {
    const result = evaluateRunningStandard({
      distanceId: "5k",
      gender: "male",
      age: 30,
      timeSeconds: 1500,
    });

    expect(result).not.toBeNull();
    expect(result!.tier).toBe("novice");
    expect(result!.nextTier).toBe("intermediate");
    expect(result!.nextTierTargetSeconds).toBe(1361);
    expect(result!.secondsToNextTier).toBe(139);
    expect(formatDurationClock(result!.paceSecPerKm)).toBe("5:00");
    expect(formatDurationClock(result!.paceSecPerMile)).toBe("8:03");
    expect(formatDurationClock(result!.nextTierPaceSecPerKm!)).toBe("4:32");
    expect(formatDurationClock(result!.nextTierPaceSecPerMile!)).toBe("7:18");
    expect(result!.ageFactor).toBe(1);
    expect(result!.ageGradedPercent).toBe(50.4);
    expect(result!.vdot).toBe(38.3);
    expect(result!.highlightedTableAge).toBe(30);

    const byKey = Object.fromEntries(
      result!.riegelPredictions.map((row) => [
        row.key,
        formatDurationClock(row.timeSeconds),
      ]),
    );
    expect(byKey).toEqual({
      "10k": "52:07",
      half: "1:55:00",
      marathon: "3:59:47",
    });
    expect(result!.riegelPredictions.map((row) => row.key)).not.toContain("5k");

    expect(runningStandardsToolId("5k")).toBe("running_standards_5k");
    expect(result!.vdotHref).toBe("/vdot-calculator?d=5000&t=1500&unit=km");
    expect(result!.racePredictorHref).toBe(
      "/race-time-predictor?mode=race&race=5k&unit=km&m=25&s=0",
    );
    expect(result!.paceChartHref).toBe("/pace-charts/5k?target=1361");
    expect(result!.trainingPlanHref).toBe(
      "/5k-training-plan?source=running-times-5k&tier=novice&target=1361",
    );
    expect(buildPaceChartHrefForStandard("1-mile", 398)).toBeNull();
    expect(buildTrainingPlanHrefForStandard("1-mile", "novice", 398)).toBeNull();
  });

  it("matches adult 20-39 baseline 5K standards for male and female and scales across ages", () => {
    const male30 = getAgeTierBenchmarks("5k", "male", 30);
    expect({
      beginner: formatTimeMMSS(male30.beginner),
      novice: formatTimeMMSS(male30.novice),
      intermediate: formatTimeMMSS(male30.intermediate),
      advanced: formatTimeMMSS(male30.advanced),
      elite: formatTimeMMSS(male30.elite),
    }).toEqual({
      beginner: "30:38",
      novice: "26:18",
      intermediate: "22:41",
      advanced: "19:46",
      elite: "17:30",
    });

    const female30 = getAgeTierBenchmarks("5k", "female", 30);
    expect({
      beginner: formatTimeMMSS(female30.beginner),
      novice: formatTimeMMSS(female30.novice),
      intermediate: formatTimeMMSS(female30.intermediate),
      advanced: formatTimeMMSS(female30.advanced),
      elite: formatTimeMMSS(female30.elite),
    }).toEqual({
      beginner: "37:03",
      novice: "31:48",
      intermediate: "27:19",
      advanced: "23:38",
      elite: "20:42",
    });

    const male55 = getAgeTierBenchmarks("5k", "male", 55);
    expect(formatTimeMMSS(male55.intermediate)).toBe("25:52");
    expect(buildStandardsTableRows("5k", "male")).toHaveLength(12);
    expect(buildStandardsTableRows("5k", "female")).toHaveLength(12);
  });

  it("computes 5K milestone pace rows accurately for Sub-30 through Sub-18", () => {
    const rows = buildMilestonePaceRows("5k");
    expect(
      rows.map((row) => ({
        id: row.id,
        paceKm: formatDurationClock(row.paceSecPerKm),
        paceMi: formatDurationClock(row.paceSecPerMile),
        vdot: row.vdot,
      })),
    ).toEqual([
      { id: "sub30", paceKm: "6:00", paceMi: "9:39", vdot: 30.8 },
      { id: "sub25", paceKm: "5:00", paceMi: "8:03", vdot: 38.3 },
      { id: "sub22", paceKm: "4:24", paceMi: "7:05", vdot: 44.5 },
      { id: "sub20", paceKm: "4:00", paceMi: "6:26", vdot: 49.8 },
      { id: "sub18", paceKm: "3:36", paceMi: "5:48", vdot: 56.3 },
    ]);
  });

  it("evaluates the default Male / Age 30 / 1:55:00 half marathon profile accurately", () => {
    const result = evaluateRunningStandard({
      distanceId: "half-marathon",
      gender: "male",
      age: 30,
      timeSeconds: 6900,
    });

    expect(result).not.toBeNull();
    expect(result!.tier).toBe("novice");
    expect(result!.nextTier).toBe("intermediate");
    expect(result!.nextTierTargetSeconds).toBe(6348);
    expect(result!.secondsToNextTier).toBe(552);
    expect(formatDurationClock(result!.secondsToNextTier!)).toBe("9:12");
    expect(formatDurationClock(result!.paceSecPerKm)).toBe("5:27");
    expect(formatDurationClock(result!.paceSecPerMile)).toBe("8:46");
    expect(formatDurationClock(result!.nextTierPaceSecPerKm!)).toBe("5:01");
    expect(formatDurationClock(result!.nextTierPaceSecPerMile!)).toBe("8:04");
    expect(result!.ageFactor).toBe(1);
    expect(result!.ageGradedPercent).toBe(50);
    expect(result!.vdot).toBe(38.3);
    expect(result!.highlightedTableAge).toBe(30);

    expect(result!.riegelPredictions.map((row) => row.key)).toEqual([
      "5k",
      "10k",
      "marathon",
    ]);
    const byKey = Object.fromEntries(
      result!.riegelPredictions.map((row) => [
        row.key,
        formatDurationClock(row.timeSeconds),
      ]),
    );
    expect(byKey).toEqual({
      "5k": "25:00",
      "10k": "52:07",
      marathon: "3:59:46",
    });

    expect(runningStandardsToolId("half-marathon")).toBe(
      "running_standards_half_marathon",
    );
    expect(result!.paceChartHref).toBe("/pace-charts/half-marathon");
    expect(result!.trainingPlanHref).toBe(
      "/half-marathon-training-plan?source=running-times-half-marathon&tier=novice&target=6348",
    );
    expect(result!.vdotHref).toBe("/vdot-calculator?d=21097.5&t=6900&unit=km");
    expect(result!.racePredictorHref).toBe(
      "/race-time-predictor?mode=race&race=half&unit=km&h=1&m=55&s=0",
    );
  });

  it("matches adult 20-35 baseline half marathon standards and builds 12-row 18-70+ tables", () => {
    const male30 = getAgeTierBenchmarks("half-marathon", "male", 30);
    expect({
      beginner: formatDurationClock(male30.beginner),
      novice: formatDurationClock(male30.novice),
      intermediate: formatDurationClock(male30.intermediate),
      advanced: formatDurationClock(male30.advanced),
      elite: formatDurationClock(male30.elite),
    }).toEqual({
      beginner: "2:23:33",
      novice: "2:02:41",
      intermediate: "1:45:48",
      advanced: "1:32:30",
      elite: "1:22:14",
    });

    const female30 = getAgeTierBenchmarks("half-marathon", "female", 30);
    expect({
      beginner: formatDurationClock(female30.beginner),
      novice: formatDurationClock(female30.novice),
      intermediate: formatDurationClock(female30.intermediate),
      advanced: formatDurationClock(female30.advanced),
      elite: formatDurationClock(female30.elite),
    }).toEqual({
      beginner: "2:44:56",
      novice: "2:21:55",
      intermediate: "2:02:58",
      advanced: "1:47:50",
      elite: "1:36:03",
    });

    const male55 = getAgeTierBenchmarks("half-marathon", "male", 55);
    expect(formatDurationClock(male55.intermediate)).toBe("2:00:37");
    const female70 = getAgeTierBenchmarks("half-marathon", "female", 70);
    expect(formatDurationClock(female70.beginner)).toBe("3:44:19");

    const maleRows = buildStandardsTableRows("half-marathon", "male");
    const femaleRows = buildStandardsTableRows("half-marathon", "female");
    expect(maleRows).toHaveLength(12);
    expect(femaleRows).toHaveLength(12);
    expect(maleRows[0].age).toBe(18);
    expect(maleRows[maleRows.length - 1].age).toBe(70);
    expect(maleRows[maleRows.length - 1].isPlusBracket).toBe(true);
    expect(nearestTableAge(16, "half-marathon")).toBe(18);
    expect(nearestTableAge(19, "half-marathon")).toBe(18);
    expect(nearestTableAge(78, "half-marathon")).toBe(70);

    expect(
      evaluateRunningStandard({
        distanceId: "half-marathon",
        gender: "male",
        age: 30,
        timeSeconds: 3000,
      }),
    ).toBeNull();
    expect(
      evaluateRunningStandard({
        distanceId: "half-marathon",
        gender: "male",
        age: 30,
        timeSeconds: 25000,
      }),
    ).toBeNull();
  });

  it("computes half marathon milestone pace rows accurately for Sub-2:15 through Sub-1:20", () => {
    const rows = buildMilestonePaceRows("half-marathon");
    expect(
      rows.map((row) => ({
        id: row.id,
        paceKm: formatDurationClock(row.paceSecPerKm),
        paceMi: formatDurationClock(row.paceSecPerMile),
        vdot: row.vdot,
        ...(row.splitsHref ? { splitsHref: row.splitsHref } : {}),
      })),
    ).toEqual([
      { id: "sub215", paceKm: "6:24", paceMi: "10:18", vdot: 31.7 },
      {
        id: "sub200",
        paceKm: "5:41",
        paceMi: "9:09",
        vdot: 36.5,
        splitsHref: "/pace-charts/half-marathon/2-00",
      },
      {
        id: "sub145",
        paceKm: "4:59",
        paceMi: "8:01",
        vdot: 42.6,
        splitsHref: "/pace-charts/half-marathon/1-45",
      },
      { id: "sub130", paceKm: "4:16", paceMi: "6:52", vdot: 51 },
      { id: "sub120", paceKm: "3:48", paceMi: "6:06", vdot: 58.4 },
    ]);
  });

  it("evaluates the default Male / Age 35 / 3:55:00 marathon profile with pace, VDOT, BQ 2026 gap, and CTAs", () => {
    const result = evaluateRunningStandard({
      distanceId: "marathon",
      gender: "male",
      age: 35,
      timeSeconds: 14100,
    });

    expect(result).not.toBeNull();
    expect(result!.tier).toBe("novice");
    expect(result!.nextTier).toBe("intermediate");
    expect(result!.nextTierTargetSeconds).toBe(13359);
    expect(result!.secondsToNextTier).toBe(741);
    expect(formatDurationClock(result!.secondsToNextTier!)).toBe("12:21");
    expect(formatDurationClock(result!.paceSecPerKm)).toBe("5:34");
    expect(formatDurationClock(result!.paceSecPerMile)).toBe("8:58");
    expect(result!.ageFactor).toBe(1);
    expect(result!.ageGradedPercent).toBe(51.3);
    expect(result!.vdot).toBe(38.9);
    expect(result!.highlightedTableAge).toBe(35);

    expect(result!.bostonQualifying).toEqual({
      bracketId: "35-39",
      minAge: 35,
      maxAge: 39,
      standardSeconds: 10800,
      deltaSeconds: 3300,
      absDeltaSeconds: 3300,
      status: "off",
    });
    expect(formatDurationClock(result!.bostonQualifying!.absDeltaSeconds)).toBe(
      "55:00",
    );

    const byKey = Object.fromEntries(
      result!.riegelPredictions.map((row) => [
        row.key,
        formatDurationClock(row.timeSeconds),
      ]),
    );
    expect(byKey).toEqual({
      "5k": "24:30",
      "10k": "51:05",
      half: "1:52:43",
    });
    expect(result!.riegelPredictions.map((row) => row.key)).not.toContain(
      "marathon",
    );

    expect(runningStandardsToolId("marathon")).toBe(
      "running_standards_marathon",
    );
    expect(result!.vdotHref).toBe("/vdot-calculator?d=42195&t=14100&unit=km");
    expect(result!.racePredictorHref).toBe(
      "/race-time-predictor?mode=race&race=marathon&unit=km&h=3&m=55&s=0",
    );
    expect(result!.paceChartHref).toBe("/pace-charts/marathon");
    expect(result!.trainingPlanHref).toBe(
      "/marathon-training-plan?source=running-times-marathon&tier=novice&target=13359",
    );

    // Non-marathon distances never emit BQ evaluation
    expect(
      evaluateRunningStandard({
        distanceId: "1-mile",
        gender: "male",
        age: 35,
        timeSeconds: 450,
      })?.bostonQualifying,
    ).toBeNull();
    expect(
      evaluateRunningStandard({
        distanceId: "5k",
        gender: "male",
        age: 35,
        timeSeconds: 1500,
      })?.bostonQualifying,
    ).toBeNull();
    expect(
      evaluateRunningStandard({
        distanceId: "10k",
        gender: "male",
        age: 35,
        timeSeconds: 3000,
      })?.bostonQualifying,
    ).toBeNull();
    expect(
      evaluateRunningStandard({
        distanceId: "half-marathon",
        gender: "male",
        age: 35,
        timeSeconds: 6900,
      })?.bostonQualifying,
    ).toBeNull();
  });

  it("matches adult marathon standards, 13-row 18-75+ tables, and rejects under-18 ages", () => {
    const male35 = getAgeTierBenchmarks("marathon", "male", 35);
    expect({
      beginner: formatDurationClock(male35.beginner),
      novice: formatDurationClock(male35.novice),
      intermediate: formatDurationClock(male35.intermediate),
      advanced: formatDurationClock(male35.advanced),
      elite: formatDurationClock(male35.elite),
    }).toEqual({
      beginner: "5:12:01",
      novice: "4:22:30",
      intermediate: "3:42:39",
      advanced: "3:11:31",
      elite: "2:47:42",
    });

    const female35 = getAgeTierBenchmarks("marathon", "female", 35);
    expect({
      beginner: formatDurationClock(female35.beginner),
      novice: formatDurationClock(female35.novice),
      intermediate: formatDurationClock(female35.intermediate),
      advanced: formatDurationClock(female35.advanced),
      elite: formatDurationClock(female35.elite),
    }).toEqual({
      beginner: "5:54:42",
      novice: "5:02:50",
      intermediate: "4:19:06",
      advanced: "3:43:39",
      elite: "3:15:48",
    });

    const maleRows = buildStandardsTableRows("marathon", "male");
    const femaleRows = buildStandardsTableRows("marathon", "female");
    expect(maleRows).toHaveLength(13);
    expect(femaleRows).toHaveLength(13);
    expect(maleRows.map((row) => row.age)).toEqual([...MARATHON_TABLE_AGES]);
    expect(maleRows[0].age).toBe(18);
    expect(maleRows[0].isPlusBracket).toBe(false);
    expect(maleRows[maleRows.length - 1].age).toBe(75);
    expect(maleRows[maleRows.length - 1].isPlusBracket).toBe(true);

    expect(
      evaluateRunningStandard({
        distanceId: "marathon",
        gender: "male",
        age: 17,
        timeSeconds: 14100,
      }),
    ).toBeNull();
  });

  it("evaluates official BAA 2026 BQ standards across all 11 age brackets, genders, under/exact/off cases", () => {
    expect(BOSTON_QUALIFYING_2026_STANDARDS).toHaveLength(11);
    expect(getBostonQualifyingBracket(17)).toBeNull();

    const expectedByAge: Array<[number, string, string, string]> = [
      [18, "18-34", "2:55:00", "3:25:00"],
      [34, "18-34", "2:55:00", "3:25:00"],
      [35, "35-39", "3:00:00", "3:30:00"],
      [42, "40-44", "3:05:00", "3:35:00"],
      [47, "45-49", "3:15:00", "3:45:00"],
      [50, "50-54", "3:20:00", "3:50:00"],
      [58, "55-59", "3:30:00", "4:00:00"],
      [62, "60-64", "3:50:00", "4:20:00"],
      [67, "65-69", "4:05:00", "4:35:00"],
      [71, "70-74", "4:20:00", "4:50:00"],
      [77, "75-79", "4:35:00", "5:05:00"],
      [80, "80+", "4:50:00", "5:20:00"],
    ];

    for (const [age, bracketId, maleStd, femaleStd] of expectedByAge) {
      const bracket = getBostonQualifyingBracket(age);
      expect(bracket?.id).toBe(bracketId);
      expect(formatDurationClock(bracket!.standardsSeconds.male)).toBe(maleStd);
      expect(formatDurationClock(bracket!.standardsSeconds.female)).toBe(
        femaleStd,
      );
    }

    const under = evaluateBostonQualifyingGap({
      gender: "male",
      age: 35,
      timeSeconds: parseTimeToSeconds("2:54:30")!,
    });
    expect(under).toMatchObject({
      bracketId: "35-39",
      status: "under",
      deltaSeconds: -330,
      absDeltaSeconds: 330,
    });
    expect(formatDurationClock(under!.absDeltaSeconds)).toBe("5:30");

    const exact = evaluateBostonQualifyingGap({
      gender: "female",
      age: 40,
      timeSeconds: parseTimeToSeconds("3:35:00")!,
    });
    expect(exact).toMatchObject({
      bracketId: "40-44",
      status: "exact",
      deltaSeconds: 0,
      absDeltaSeconds: 0,
    });

    const off = evaluateBostonQualifyingGap({
      gender: "female",
      age: 55,
      timeSeconds: parseTimeToSeconds("4:12:15")!,
    });
    expect(off).toMatchObject({
      bracketId: "55-59",
      status: "off",
      deltaSeconds: 735,
      absDeltaSeconds: 735,
    });
    expect(formatDurationClock(off!.absDeltaSeconds)).toBe("12:15");
  });

  it("computes marathon milestone pace rows with valid non-404 split chart links", () => {
    const rows = buildMilestonePaceRows("marathon");
    expect(
      rows.map((row) => ({
        id: row.id,
        paceKm: formatDurationClock(row.paceSecPerKm),
        paceMi: formatDurationClock(row.paceSecPerMile),
        vdot: row.vdot,
        splitsHref: row.splitsHref,
      })),
    ).toEqual([
      {
        id: "sub430",
        paceKm: "6:24",
        paceMi: "10:18",
        vdot: 32.8,
        splitsHref: "/pace-charts/marathon",
      },
      {
        id: "sub400",
        paceKm: "5:41",
        paceMi: "9:09",
        vdot: 37.9,
        splitsHref: "/pace-charts/marathon/4-00",
      },
      {
        id: "sub345",
        paceKm: "5:20",
        paceMi: "8:35",
        vdot: 41,
        splitsHref: "/pace-charts/marathon/3-45",
      },
      {
        id: "sub330",
        paceKm: "4:59",
        paceMi: "8:01",
        vdot: 44.6,
        splitsHref: "/pace-charts/marathon/3-30",
      },
      {
        id: "sub300",
        paceKm: "4:16",
        paceMi: "6:52",
        vdot: 53.5,
        splitsHref: "/pace-charts/marathon/3-00",
      },
    ]);
  });

  it("evaluates the default Male / Age 30 / 14:00 3K profile with 400m lap split, VDOT, Riegel predictions, and custom km predictor href", () => {
    const result = evaluateRunningStandard({
      distanceId: "3k",
      gender: "male",
      age: 30,
      timeSeconds: 840,
    });

    expect(result).not.toBeNull();
    expect(result!.tier).toBe("novice");
    expect(result!.nextTier).toBe("intermediate");
    expect(result!.nextTierTargetSeconds).toBe(835);
    expect(result!.secondsToNextTier).toBe(5);
    expect(formatDurationClock(result!.paceSecPerKm)).toBe("4:40");
    expect(formatDurationClock(result!.paceSecPerMile)).toBe("7:31");
    expect(formatDurationClock(result!.paceSecPer400m)).toBe("1:52");
    expect(result!.vdot).toBe(40.1);
    expect(result!.ageFactor).toBe(1);
    expect(result!.ageGradedPercent).toBe(52.1);
    expect(result!.highlightedTableAge).toBe(30);
    expect(result!.vdotHref).toBe("/vdot-calculator?d=3000&t=840&unit=km");
    expect(result!.racePredictorHref).toBe(
      "/race-time-predictor?mode=race&race=custom&unit=km&d=3&m=14&s=0",
    );
    expect(result!.trainingPlanHref).toBe(
      "/5k-training-plan?source=running-times-3k&tier=novice&target=835",
    );
    expect(runningStandardsToolId("3k")).toBe("running_standards_3k");

    const byKey = Object.fromEntries(
      result!.riegelPredictions.map((row) => [
        row.key,
        formatDurationClock(row.timeSeconds),
      ]),
    );
    expect(byKey).toEqual({
      "5k": "24:04",
      "10k": "50:10",
      half: "1:50:41",
      marathon: "3:50:45",
    });

    // At 13:55 (835s), Male Age 30 reaches Intermediate
    const intermediate = evaluateRunningStandard({
      distanceId: "3k",
      gender: "male",
      age: 30,
      timeSeconds: 835,
    });
    expect(intermediate?.tier).toBe("intermediate");
    expect(intermediate?.nextTier).toBe("advanced");
  });

  it.each([
    [58, "16:30", "16:22", "novice", null],
    [68, "18:30", "18:26", "novice", null],
    [70, "18:57", "18:56", "novice", 70],
    [70, "18:56", "18:56", "intermediate", 70],
    [75, "20:00", "20:27", "intermediate", null],
  ] as const)(
    "grades a %i-year-old's %s 3K using only their own age",
    (age, time, threshold, tier, highlightedTableAge) => {
      const result = evaluateRunningStandard({
        distanceId: "3k",
        gender: "male",
        age,
        timeSeconds: parseTimeToSeconds(time)!,
      });
      expect(result?.tier).toBe(tier);
      expect(formatDurationClock(result!.benchmarks.intermediate)).toBe(
        threshold,
      );
      expect(result?.highlightedTableAge).toBe(highlightedTableAge);
    },
  );

  it("matches adult 20-35 baseline 3K standards and preserves age-curve monotonicity across 15-70", () => {
    const male30 = getAgeTierBenchmarks("3k", "male", 30);
    expect({
      beginner: formatTimeMMSS(male30.beginner),
      novice: formatTimeMMSS(male30.novice),
      intermediate: formatTimeMMSS(male30.intermediate),
      advanced: formatTimeMMSS(male30.advanced),
      elite: formatTimeMMSS(male30.elite),
    }).toEqual({
      beginner: "18:55",
      novice: "16:10",
      intermediate: "13:55",
      advanced: "12:05",
      elite: "10:30",
    });

    const female30 = getAgeTierBenchmarks("3k", "female", 30);
    expect({
      beginner: formatTimeMMSS(female30.beginner),
      novice: formatTimeMMSS(female30.novice),
      intermediate: formatTimeMMSS(female30.intermediate),
      advanced: formatTimeMMSS(female30.advanced),
      elite: formatTimeMMSS(female30.elite),
    }).toEqual({
      beginner: "22:05",
      novice: "18:50",
      intermediate: "16:15",
      advanced: "14:05",
      elite: "12:20",
    });

    for (const gender of ["male", "female"] as const) {
      const rows = buildStandardsTableRows("3k", gender);
      expect(rows).toHaveLength(TABLE_AGES.length);
      expect(rows.map((r) => r.age)).toEqual([...TABLE_AGES]);
      expect(rows.at(-1)).toMatchObject({ age: 70, isPlusBracket: false });

      // Every row has strictly faster tiers from beginner -> elite
      for (const row of rows) {
        expect(row.benchmarks.beginner).toBeGreaterThan(row.benchmarks.novice);
        expect(row.benchmarks.novice).toBeGreaterThan(
          row.benchmarks.intermediate,
        );
        expect(row.benchmarks.intermediate).toBeGreaterThan(
          row.benchmarks.advanced,
        );
        expect(row.benchmarks.advanced).toBeGreaterThan(row.benchmarks.elite);
      }

      // From age 35 onward, benchmark times increase monotonically with age
      const adultRows = rows.filter((r) => r.age >= 35);
      for (let i = 1; i < adultRows.length; i += 1) {
        expect(adultRows[i].benchmarks.intermediate).toBeGreaterThan(
          adultRows[i - 1].benchmarks.intermediate,
        );
      }
    }
  });

  it("computes 3K Sub-18/15/12/10 milestone rows with exact per-km, per-mile, 400m lap splits, and VDOT", () => {
    const rows = buildMilestonePaceRows("3k");
    expect(
      rows.map((row) => ({
        id: row.id,
        paceKm: formatDurationClock(row.paceSecPerKm),
        paceMi: formatDurationClock(row.paceSecPerMile),
        lap400m: formatDurationClock(row.paceSecPer400m),
        vdot: row.vdot,
      })),
    ).toEqual([
      { id: "sub18", paceKm: "6:00", paceMi: "9:39", lap400m: "2:24", vdot: 29.9 },
      { id: "sub15", paceKm: "5:00", paceMi: "8:03", lap400m: "2:00", vdot: 37 },
      { id: "sub12", paceKm: "4:00", paceMi: "6:26", lap400m: "1:36", vdot: 47.9 },
      { id: "sub10", paceKm: "3:20", paceMi: "5:22", lap400m: "1:20", vdot: 58.8 },
    ]);
  });

  it("evaluates the default Male / Age 30 / 24:00 3-mile profile accurately with VDOT, pace, and Riegel predictions", () => {
    const config = getDistanceConfig("3-mile");
    expect(config.distanceMeters).toBe(4828.032);
    expect(config.distanceMiles).toBe(3);
    expect(config.distanceKm).toBe(4.828032);
    expect(config.defaultInput).toEqual({
      timeText: "24:00",
      gender: "male",
      age: 30,
      timeSeconds: 1440,
    });

    const result = evaluateRunningStandard({
      ...config.defaultInput,
      distanceId: config.id,
    });
    expect(result).not.toBeNull();
    expect(result!.tier).toBe("novice");
    expect(result!.nextTier).toBe("intermediate");
    expect(result!.nextTierTargetSeconds).toBe(1410);
    expect(result!.secondsToNextTier).toBe(30);
    expect(formatDurationClock(result!.paceSecPerMile)).toBe("8:00");
    expect(formatDurationClock(result!.paceSecPerKm)).toBe("4:58");
    expect(result!.ageFactor).toBe(1);
    expect(result!.ageGradedPercent).toBe(50.5);
    expect(result!.vdot).toBe(38.5);
    expect(result!.bostonQualifying).toBeNull();
    expect(result!.highlightedTableAge).toBe(30);

    const byKey = Object.fromEntries(
      result!.riegelPredictions.map((row) => [
        row.key,
        formatDurationClock(row.timeSeconds),
      ]),
    );
    expect(byKey).toEqual({
      "5k": "24:54",
      "10k": "51:56",
      mile: "7:29",
    });

    expect(runningStandardsToolId("3-mile")).toBe("running_standards_3_mile");
    expect(result!.vdotHref).toBe("/vdot-calculator?d=4828.032&t=1440&unit=mi");
    expect(result!.racePredictorHref).toBe(
      "/race-time-predictor?mode=race&race=custom&unit=mi&d=3&m=24&s=0",
    );
    expect(result!.paceChartHref).toBe("/pace-charts/5k");
    expect(result!.trainingPlanHref).toBe(
      "/5k-training-plan?source=running-times-3-mile&tier=novice&target=1410",
    );
  });

  it.each([
    [68, "31:30", "31:07", "novice", null],
    [70, "31:58", "31:58", "intermediate", 70],
    [80, "35:00", "37:36", "intermediate", null],
  ] as const)(
    "grades 3 miles at age %i without selecting a different age",
    (age, time, threshold, tier, highlightedTableAge) => {
      const result = evaluateRunningStandard({
        distanceId: "3-mile",
        gender: "male",
        age,
        timeSeconds: parseTimeToSeconds(time)!,
      });
      expect(result?.tier).toBe(tier);
      expect(formatDurationClock(result!.benchmarks.intermediate)).toBe(
        threshold,
      );
      expect(result?.highlightedTableAge).toBe(highlightedTableAge);
    },
  );

  it("retains the existing reference rows for other running distances", () => {
    for (const distanceId of [
      "1-mile",
      "5k",
      "10k",
      "half-marathon",
      "marathon",
    ] as const) {
      const { defaultInput } = getDistanceConfig(distanceId);
      const result = evaluateRunningStandard({
        ...defaultInput,
        distanceId,
        age: 80,
      });
      const lastAge = distanceId === "marathon" ? 75 : 70;
      expect(result?.highlightedTableAge).toBe(lastAge);
      expect(buildStandardsTableRows(distanceId, "male").at(-1)).toMatchObject({
        age: lastAge,
        isPlusBracket: true,
      });
    }
  });

  it("matches adult 3-mile benchmarks, scales monotonically from age 20 to 70, and enforces range bounds", () => {
    const male30 = getAgeTierBenchmarks("3-mile", "male", 30);
    expect({
      beginner: formatTimeMMSS(male30.beginner),
      novice: formatTimeMMSS(male30.novice),
      intermediate: formatTimeMMSS(male30.intermediate),
      advanced: formatTimeMMSS(male30.advanced),
      elite: formatTimeMMSS(male30.elite),
    }).toEqual({
      beginner: "32:00",
      novice: "27:15",
      intermediate: "23:30",
      advanced: "20:25",
      elite: "17:55",
    });

    const female30 = getAgeTierBenchmarks("3-mile", "female", 30);
    expect({
      beginner: formatTimeMMSS(female30.beginner),
      novice: formatTimeMMSS(female30.novice),
      intermediate: formatTimeMMSS(female30.intermediate),
      advanced: formatTimeMMSS(female30.advanced),
      elite: formatTimeMMSS(female30.elite),
    }).toEqual({
      beginner: "37:15",
      novice: "31:45",
      intermediate: "27:25",
      advanced: "23:55",
      elite: "21:10",
    });

    const maleRows = buildStandardsTableRows("3-mile", "male");
    const femaleRows = buildStandardsTableRows("3-mile", "female");
    expect(maleRows).toHaveLength(12);
    expect(femaleRows).toHaveLength(12);
    expect(maleRows[0].age).toBe(15);
    expect(maleRows[11].age).toBe(70);
    expect(maleRows[11].isPlusBracket).toBe(false);
    expect(femaleRows[11].isPlusBracket).toBe(false);

    // Monotonically non-decreasing from age 20 through 70 for every tier
    for (const rows of [maleRows, femaleRows]) {
      const adultRows = rows.filter((r) => r.age >= 20);
      for (let i = 1; i < adultRows.length; i += 1) {
        for (const tier of RUNNING_STANDARDS_TIERS) {
          expect(adultRows[i].benchmarks[tier]).toBeGreaterThanOrEqual(
            adultRows[i - 1].benchmarks[tier],
          );
        }
      }
    }

    // Range bounds
    expect(
      evaluateRunningStandard({
        distanceId: "3-mile",
        gender: "male",
        age: 30,
        timeSeconds: 600,
      }),
    ).toBeNull();
    expect(
      evaluateRunningStandard({
        distanceId: "3-mile",
        gender: "male",
        age: 30,
        timeSeconds: 6000,
      }),
    ).toBeNull();
  });

  it("computes 3-mile milestone pace rows accurately including Women's (21:00) and Men's (18:00) USMC PFT benchmarks", () => {
    const rows = buildMilestonePaceRows("3-mile");
    expect(
      rows.map((row) => ({
        id: row.id,
        paceMi: formatDurationClock(row.paceSecPerMile),
        paceKm: formatDurationClock(row.paceSecPerKm),
        vdot: row.vdot,
      })),
    ).toEqual([
      { id: "sub30", paceMi: "10:00", paceKm: "6:13", vdot: 29.5 },
      { id: "sub27", paceMi: "9:00", paceKm: "5:36", vdot: 33.5 },
      { id: "sub24", paceMi: "8:00", paceKm: "4:58", vdot: 38.5 },
      { id: "sub21", paceMi: "7:00", paceKm: "4:21", vdot: 45.1 },
      { id: "sub18", paceMi: "6:00", paceKm: "3:44", vdot: 53.9 },
    ]);
  });
});
