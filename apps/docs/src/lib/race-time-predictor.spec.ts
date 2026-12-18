import { describe, expect, it } from "vitest";
import {
  computeVdotForDistanceTime,
  formatPaceSeconds,
  formatRaceDuration,
  predictTimeForVdot,
} from "@shared/vdot";
import { RACE_DISTANCES_KM } from "./running-pace";
import type { ThresholdRecord } from "./threshold-records";
import {
  DEFAULT_RACE_TIME_SHARE,
  EMPTY_RACE_TIME_SHARE,
  EXAMPLE_RACE_TIME_SHARE,
  VDOT_MAX,
  VDOT_MIN,
  applyActivityWindowToShare,
  bestRaceWindow,
  buildPaceBandHref,
  buildRaceTimeSearch,
  clockPartsFromSeconds,
  convertDistanceInput,
  convertPaceInput,
  displayedRacePaceSecPerKm,
  displayedRaceTimeSec,
  distanceGap,
  fastestRaceWindow,
  formatPredictedClock,
  formatPredictionSummary,
  highlightedRaceKey,
  listRaceWindows,
  pacePartsFromDistanceTime,
  parseRaceTimeQuery,
  predictFromShare,
  predictRaceTimes,
  predictTrainingPaces,
  readRaceTimeInputs,
  roundVdot,
  sourceTimeFromPace,
  timePartsFromPace,
} from "./race-time-predictor";

function clock(seconds: number) {
  return formatRaceDuration(seconds);
}

describe("race time predictor", () => {
  it("matches shared VDOT equivalents for a 10K in 50:00", () => {
    const distanceMeters = RACE_DISTANCES_KM["10k"] * 1000;
    const timeSec = 50 * 60;
    const raw = computeVdotForDistanceTime(distanceMeters, timeSec)!;
    const table = roundVdot(raw);
    const result = predictRaceTimes({
      distanceKm: RACE_DISTANCES_KM["10k"],
      timeSec,
    })!;

    expect(result.vdot).toBe(raw);
    expect(roundVdot(result.vdot!)).toBeCloseTo(40, 1);
    expect(table).toBeCloseTo(40, 1);
    expect(result.vdotSupported).toBe(true);

    const byKey = Object.fromEntries(result.rows.map((row) => [row.key, row]));
    for (const key of ["5k", "10k", "half", "marathon"] as const) {
      expect(byKey[key].timeSec).toBe(
        predictTimeForVdot(RACE_DISTANCES_KM[key] * 1000, table),
      );
    }

    const source = byKey["10k"];
    expect(source.isSource).toBe(true);
    expect(displayedRaceTimeSec(source, result.sourceTimeSec)).toBe(50 * 60);
    expect(formatPredictedClock(displayedRaceTimeSec(source, result.sourceTimeSec)!)).toBe(
      "50:00",
    );
    expect(formatPredictedClock(byKey["5k"].timeSec!)).toBe("24:06");
    expect(formatPredictedClock(byKey.half.timeSec!)).toBe("1:50:54");
    expect(formatPredictedClock(byKey.marathon.timeSec!)).toBe("3:49:37");
    expect(formatPredictedClock(byKey.marathon.timeSec!)).not.toBe(
      clock(timeSec * (RACE_DISTANCES_KM.marathon / 10) ** 1.06),
    );

    const marathonPace = displayedRacePaceSecPerKm(byKey.marathon, result)!;
    expect(formatPaceSeconds(marathonPace)).toBe("5:27/km");
    expect(formatPaceSeconds(marathonPace, "IMPERIAL")).toBe("8:45/mi");
  });

  it("rounds the VDOT score once before the table lookup", () => {
    const timeSec = 49 * 60 + 30;
    const raw = computeVdotForDistanceTime(10000, timeSec)!;
    const once = roundVdot(raw);
    const twice = Math.round(once);
    expect(once).not.toBe(twice);
    expect(predictTimeForVdot(42195, once)).not.toBe(
      predictTimeForVdot(42195, twice),
    );

    const result = predictRaceTimes({ distanceKm: 10, timeSec })!;
    expect(result.vdot).toBe(raw);
    expect(result.rows.find((row) => row.key === "marathon")!.timeSec).toBe(
      predictTimeForVdot(42195, once),
    );
  });

  it("rounds a .5 second only when formatting the clock", () => {
    expect(formatPredictedClock(3 * 3600 + 49 * 60 + 36.5)).toBe("3:49:37");
    expect(formatPredictedClock(3 * 3600 + 49 * 60 + 36.4)).toBe("3:49:36");
    expect(roundVdot(40.05)).toBe(40.1);
    expect(roundVdot(40.04)).toBe(40);
    expect(sourceTimeFromPace(10, 300.5)).toBe(3005);
  });

  it("keeps physical distance and pace when km and miles switch", () => {
    const miles = convertDistanceInput("10", "km", "mi");
    const back = convertDistanceInput(miles, "mi", "km");
    expect(Number(back)).toBeCloseTo(10, 5);

    const fromKm = predictFromShare({
      ...EMPTY_RACE_TIME_SHARE,
      preset: "custom",
      distance: "10",
      minutes: "50",
      seconds: "00",
    })!;
    const fromMiles = predictFromShare({
      ...EMPTY_RACE_TIME_SHARE,
      preset: "custom",
      unit: "mi",
      distance: miles,
      minutes: "50",
      seconds: "00",
    })!;
    expect(fromMiles.vdot).toBeCloseTo(fromKm.vdot!, 4);
    expect(fromMiles.rows.find((row) => row.key === "marathon")!.timeSec).toBeCloseTo(
      fromKm.rows.find((row) => row.key === "marathon")!.timeSec!,
      3,
    );

    const pace = convertPaceInput("5", "0", "min_per_km", "min_per_mi");
    const paceBack = convertPaceInput(
      pace.minutes,
      pace.seconds,
      "min_per_mi",
      "min_per_km",
    );
    const perKm =
      Number(paceBack.minutes) * 60 + Number(paceBack.seconds);
    expect(perKm).toBeCloseTo(300, 2);

    const fromPace = predictFromShare({
      ...EMPTY_RACE_TIME_SHARE,
      mode: "pace",
      paceMinutes: "5",
      paceSeconds: "0",
    })!;
    const fromMilePace = predictFromShare({
      ...EMPTY_RACE_TIME_SHARE,
      mode: "pace",
      paceUnit: "min_per_mi",
      paceMinutes: pace.minutes,
      paceSeconds: pace.seconds,
    })!;
    expect(fromMilePace.vdot).toBeCloseTo(fromPace.vdot!, 4);
    expect(fromPace.rows.find((row) => row.key === "marathon")!.timeSec).toBe(
      fromKm.rows.find((row) => row.key === "marathon")!.timeSec,
    );
  });

  it("accepts a known pace as the source race effort", () => {
    const timeSec = sourceTimeFromPace(RACE_DISTANCES_KM["10k"], 5 * 60);
    expect(timeSec).toBe(50 * 60);
    const fromPace = predictRaceTimes({
      distanceKm: RACE_DISTANCES_KM["10k"],
      timeSec: timeSec!,
    });
    const fromTime = predictRaceTimes({
      distanceKm: RACE_DISTANCES_KM["10k"],
      timeSec: 50 * 60,
    });
    expect(fromPace!.vdot).toBe(fromTime!.vdot);
  });

  it("adds a custom target without duplicating a standard race", () => {
    const result = predictRaceTimes({
      distanceKm: RACE_DISTANCES_KM["5k"],
      timeSec: 22 * 60,
      customDistanceKm: 8,
    })!;
    expect(result.rows.map((row) => row.key)).toEqual([
      "5k",
      "10k",
      "half",
      "marathon",
      "custom",
    ]);
    expect(result.rows.find((row) => row.key === "custom")?.distanceKm).toBe(8);

    const duplicated = predictRaceTimes({
      distanceKm: 10,
      timeSec: 50 * 60,
      customDistanceKm: 10,
    })!;
    expect(duplicated.rows.some((row) => row.key === "custom")).toBe(false);
  });

  it("keeps the VDOT number but withholds times outside the 20–85 table", () => {
    const tooSlow = predictRaceTimes({ distanceKm: 5, timeSec: 55 * 60 })!;
    expect(tooSlow.vdot).not.toBeNull();
    expect(roundVdot(tooSlow.vdot!)).toBeLessThan(VDOT_MIN);
    expect(tooSlow.vdotSupported).toBe(false);
    expect(tooSlow.rows.every((row) => row.timeSec == null)).toBe(true);

    const tooFast = predictRaceTimes({ distanceKm: 5, timeSec: 11 * 60 })!;
    expect(roundVdot(tooFast.vdot!)).toBeGreaterThan(VDOT_MAX);
    expect(tooFast.vdotSupported).toBe(false);
  });

  it("prefills a realistic default on blank query and restores a shared result with endurance tier", () => {
    expect(parseRaceTimeQuery("")).toEqual(DEFAULT_RACE_TIME_SHARE);
    expect(predictFromShare(DEFAULT_RACE_TIME_SHARE)?.vdotSupported).toBe(true);
    expect(predictFromShare(EMPTY_RACE_TIME_SHARE)).toBeNull();
    expect(buildRaceTimeSearch("?utm=newsletter", EMPTY_RACE_TIME_SHARE)).toBe(
      "?utm=newsletter",
    );

    const example = predictFromShare(EXAMPLE_RACE_TIME_SHARE)!;
    expect(formatPredictedClock(
      displayedRaceTimeSec(
        example.rows.find((row) => row.key === "10k")!,
        example.sourceTimeSec,
      )!,
    )).toBe("50:00");

    const search = buildRaceTimeSearch("?utm=newsletter", {
      ...EMPTY_RACE_TIME_SHARE,
      mode: "pace",
      preset: "5k",
      unit: "mi",
      endurance: "high",
      paceMinutes: "8",
      paceSeconds: "03",
      paceUnit: "min_per_mi",
      target: "8",
      example: true,
    });
    expect(search).toContain("utm=newsletter");
    expect(search).toContain("example=1");
    expect(search).toContain("endurance=high");
    expect(search).not.toContain("d=");
    const restored = parseRaceTimeQuery(search);
    expect(restored.mode).toBe("pace");
    expect(restored.preset).toBe("5k");
    expect(restored.unit).toBe("mi");
    expect(restored.endurance).toBe("high");
    expect(restored.paceMinutes).toBe("8");
    expect(restored.paceSeconds).toBe("03");
    expect(restored.paceUnit).toBe("min_per_mi");
    expect(restored.target).toBe("8");
    expect(restored.example).toBe(true);
  });

  it("reads SSR search params and ignores hostile values", () => {
    expect(readRaceTimeInputs({})).toEqual(DEFAULT_RACE_TIME_SHARE);
    expect(
      readRaceTimeInputs({ example: "1" }).minutes,
    ).toBe(EXAMPLE_RACE_TIME_SHARE.minutes);
    expect(
      readRaceTimeInputs({
        race: "half",
        h: "1",
        m: "45",
        s: "00",
        endurance: "light",
        unit: ["mi", "km"],
      }),
    ).toMatchObject({
      preset: "half",
      hours: "1",
      minutes: "45",
      seconds: "00",
      endurance: "light",
      unit: "mi",
    });
    expect(readRaceTimeInputs({ m: "x".repeat(40) })).toEqual(DEFAULT_RACE_TIME_SHARE);
    expect(readRaceTimeInputs({ endurance: "invalid" }).endurance).toBe("standard");
    expect(readRaceTimeInputs({ m: "nope", race: "10k" }).minutes).toBe("nope");
    expect(predictFromShare(readRaceTimeInputs({ m: "nope", race: "10k" }))).toBeNull();
  });

  it("calibrates 3-tier weekly-volume endurance scaling for Half 1:45 to Marathon", () => {
    const halfSec = 1 * 3600 + 45 * 60;
    const pureVdot = predictRaceTimes({
      distanceKm: RACE_DISTANCES_KM.half,
      timeSec: halfSec,
    })!;
    const light = predictRaceTimes({
      distanceKm: RACE_DISTANCES_KM.half,
      timeSec: halfSec,
      endurance: "light",
    })!;
    const standard = predictRaceTimes({
      distanceKm: RACE_DISTANCES_KM.half,
      timeSec: halfSec,
      endurance: "standard",
    })!;
    const high = predictRaceTimes({
      distanceKm: RACE_DISTANCES_KM.half,
      timeSec: halfSec,
      endurance: "high",
    })!;

    const pureFm = pureVdot.rows.find((row) => row.key === "marathon")!.timeSec!;
    const lightFm = light.rows.find((row) => row.key === "marathon")!;
    const stdFm = standard.rows.find((row) => row.key === "marathon")!;
    const highFm = high.rows.find((row) => row.key === "marathon")!;

    // Higher weekly volume holds pace better when scaling up to marathon.
    expect(highFm.timeSec!).toBeLessThan(stdFm.timeSec!);
    expect(stdFm.timeSec!).toBeLessThan(lightFm.timeSec!);

    // Light mileage (<30 km/wk) adds realistic 6-12 minutes vs pure VDOT.
    expect(lightFm.timeSec! - pureFm).toBeGreaterThan(360);
    expect(lightFm.timeSec! - pureFm).toBeLessThan(780);

    // Every predicted row provides an ordered realistic range: ideal < expected < conservative.
    for (const row of [lightFm, stdFm, highFm]) {
      expect(row.range).not.toBeNull();
      expect(row.range!.idealSec).toBeLessThan(row.range!.expectedSec);
      expect(row.range!.expectedSec).toBeLessThan(row.range!.conservativeSec);
    }

    // Source distance keeps the exact typed time and has no synthetic range.
    const stdHalf = standard.rows.find((row) => row.key === "half")!;
    expect(stdHalf.isSource).toBe(true);
    expect(stdHalf.timeSec).toBe(halfSec);
    expect(stdHalf.range).toBeNull();

    // Scaling down from Half to 5K behaves inversely (low-volume runner has sharper 5K speed).
    const light5k = light.rows.find((row) => row.key === "5k")!.timeSec!;
    const high5k = high.rows.find((row) => row.key === "5k")!.timeSec!;
    expect(light5k).toBeLessThan(high5k);
  });

  it("derives 4-zone VDOT training paces in km and miles", () => {
    const kmZones = predictTrainingPaces(45, "km")!;
    expect(kmZones.map((band) => band.zone)).toEqual(["E", "M", "T", "I"]);
    for (const band of kmZones) {
      expect(band.fastSec).toBeLessThan(band.slowSec);
    }
    expect(kmZones[0].fastSec).toBeGreaterThan(kmZones[1].slowSec);

    const miZones = predictTrainingPaces(45, "mi")!;
    expect(miZones.map((band) => band.zone)).toEqual(["E", "M", "T", "I"]);
    expect(miZones[0].fastSec).toBeGreaterThan(kmZones[0].fastSec);

    expect(predictTrainingPaces(null, "km")).toBeNull();
    expect(predictTrainingPaces(10, "km")).toBeNull();
  });

  it("supports inline pace-to-time and time-to-pace conversion", () => {
    expect(pacePartsFromDistanceTime(10, 50 * 60, "km")).toEqual({
      minutes: "5",
      seconds: "00",
    });
    expect(timePartsFromPace(10, "5", "00", "km")).toEqual({
      hours: "",
      minutes: "50",
      seconds: "00",
    });
    expect(timePartsFromPace(RACE_DISTANCES_KM.half, "4", "58", "km")).toEqual({
      hours: "1",
      minutes: "44",
      seconds: "47",
    });
    expect(timePartsFromPace(10, "0", "0", "km")).toBeNull();
  });

  it("builds English-only pace band links with the distance/time/unit contract", () => {
    expect(
      buildPaceBandHref({
        key: "marathon",
        distanceKm: RACE_DISTANCES_KM.marathon,
        timeSec: 13152.4,
        unit: "km",
      }),
    ).toBe("/pace-band-generator?distance=marathon&time=13152&unit=km");

    expect(
      buildPaceBandHref({
        key: "half",
        distanceKm: RACE_DISTANCES_KM.half,
        timeSec: 6300,
        unit: "mi",
      }),
    ).toBe("/pace-band-generator?distance=half&time=6300&unit=mi");

    expect(
      buildPaceBandHref({
        key: "custom",
        distanceKm: 15,
        timeSec: 4500,
        unit: "km",
      }),
    ).toBe("/pace-band-generator?distance=15&time=4500&unit=km");

    expect(
      buildPaceBandHref({
        key: "10k",
        distanceKm: 10,
        timeSec: null,
        unit: "km",
      }),
    ).toBeNull();
  });

  it("formats a clean plain-text prediction summary with trainingload.ai attribution", () => {
    const pred = predictRaceTimes({
      distanceKm: RACE_DISTANCES_KM.half,
      timeSec: 6300,
      endurance: "standard",
    })!;
    const text = formatPredictionSummary({
      title: "FINISH TIME SCORECARD",
      sourceLabel: "Half marathon · 1:45:00",
      tierLabel: "Weekly mileage: Standard (40–60 km/wk)",
      vdotLabel: "VDOT",
      vdot: pred.vdot,
      unit: "km",
      unitPaceSuffix: "/km",
      rangeLabel: "Realistic range",
      rows: pred.rows.map((row) => ({
        label: row.key.toUpperCase(),
        timeSec: displayedRaceTimeSec(row, pred.sourceTimeSec),
        paceSecPerKm: displayedRacePaceSecPerKm(row, pred),
        range: row.range,
        isSource: row.isSource,
        sourceMark: "Your result",
      })),
    });
    expect(text).toContain("FINISH TIME SCORECARD — Half marathon · 1:45:00");
    expect(text).toContain("VDOT 42.6");
    expect(text).toContain("[Your result]");
    expect(text).toContain("Realistic range:");
    expect(text).toContain("trainingload.ai");
  });

  it("adapts an activity file best effort window directly into predictor share state", () => {
    const records = steady(3000, 10000);
    const best = bestRaceWindow(records)!;
    const adapted = applyActivityWindowToShare(DEFAULT_RACE_TIME_SHARE, best);
    expect(adapted.preset).toBe("10k");
    expect(adapted.mode).toBe("race");
    expect(adapted.hours).toBe("");
    expect(adapted.minutes).toBe("50");
    expect(adapted.seconds).toBe("00");
    expect(predictFromShare(adapted)?.vdotSupported).toBe(true);

    const customAdapted = applyActivityWindowToShare(DEFAULT_RACE_TIME_SHARE, {
      key: "3k",
      startSeconds: 0,
      endSeconds: 780,
      distanceKm: 3,
      timeSec: 780,
      vdot: 43,
    });
    expect(customAdapted.preset).toBe("custom");
    expect(customAdapted.distance).toBe("3");
    expect(customAdapted.minutes).toBe("13");
    expect(customAdapted.seconds).toBe("00");
  });

  it("highlights a custom target, otherwise the marathon", () => {
    const standard = predictRaceTimes({
      distanceKm: RACE_DISTANCES_KM["10k"],
      timeSec: 50 * 60,
    })!;
    expect(highlightedRaceKey(standard.rows)).toBe("marathon");
    const custom = predictRaceTimes({
      distanceKm: RACE_DISTANCES_KM["5k"],
      timeSec: 25 * 60,
      customDistanceKm: 8,
    })!;
    expect(highlightedRaceKey(custom.rows)).toBe("custom");
  });

  it("classifies distance-gap boundaries", () => {
    expect(distanceGap(10, 30)).toBe("large");
    expect(distanceGap(10, 29.999)).toBe("step");
    expect(distanceGap(10, 18)).toBe("step");
    expect(distanceGap(10, 17.999)).toBe("close");
    expect(distanceGap(21.0975, 42.195)).toBe("step");
    expect(distanceGap(5, 42.195)).toBe("large");
    expect(distanceGap(10, 10)).toBe("close");
    expect(distanceGap(0, 10)).toBe("close");
    expect(distanceGap(Number.NaN, 10)).toBe("close");
    expect(distanceGap(-5, 10)).toBe("close");
  });

  it("rejects incomplete, non-finite, and non-positive inputs", () => {
    expect(predictRaceTimes({ distanceKm: 0, timeSec: 50 * 60 })).toBeNull();
    expect(predictRaceTimes({ distanceKm: -10, timeSec: 50 * 60 })).toBeNull();
    expect(predictRaceTimes({ distanceKm: Number.NaN, timeSec: 50 * 60 })).toBeNull();
    expect(predictRaceTimes({ distanceKm: Number.POSITIVE_INFINITY, timeSec: 50 * 60 })).toBeNull();
    expect(predictRaceTimes({ distanceKm: 10, timeSec: 0 })).toBeNull();
    expect(predictRaceTimes({ distanceKm: 10, timeSec: -1 })).toBeNull();
    expect(predictRaceTimes({ distanceKm: 10, timeSec: Number.NaN })).toBeNull();
    expect(predictRaceTimes({ distanceKm: 10, timeSec: Number.POSITIVE_INFINITY })).toBeNull();
    expect(sourceTimeFromPace(10, 0)).toBeNull();
    expect(sourceTimeFromPace(10, Number.NaN)).toBeNull();
    expect(sourceTimeFromPace(0, 300)).toBeNull();
    expect(predictFromShare({ ...EMPTY_RACE_TIME_SHARE, minutes: "" })).toBeNull();
    expect(clockPartsFromSeconds(Number.NaN)).toEqual({
      hours: "",
      minutes: "",
      seconds: "",
    });
  });
});

function steady(seconds: number, meters: number, step = 1): ThresholdRecord[] {
  const records: ThresholdRecord[] = [];
  for (let time = 0; time <= seconds; time += step) {
    records.push({ seconds: time, distance: (meters * time) / seconds });
  }
  return records;
}

describe("race activity windows", () => {
  it("uses the fastest continuous window and the whole activity", () => {
    const records = steady(3000, 10000);
    const ten = fastestRaceWindow(records, 10000, "10k")!;
    expect(ten.timeSec).toBeCloseTo(3000, 1);
    expect(ten.distanceKm).toBeCloseTo(10, 2);

    const five = fastestRaceWindow(records, 5000, "5k")!;
    expect(five.timeSec).toBeCloseTo(1500, 1);

    const best = bestRaceWindow(records)!;
    expect(best.key).toBe("10k");
    expect(roundVdot(best.vdot!)).toBeCloseTo(40, 1);
    expect(listRaceWindows(records).some((window) => window.key === "activity")).toBe(
      false,
    );
  });

  it("prefers a faster inner window over an easy average", () => {
    const records: ThresholdRecord[] = [];
    for (let time = 0; time <= 2000; time += 1) {
      const distance = time <= 1000 ? time * 2 : 2000 + (time - 1000) * 5;
      records.push({ seconds: time, distance });
    }
    const five = fastestRaceWindow(records, 5000, "5k")!;
    expect(five.timeSec).toBeCloseTo(1000, 0);
    expect(five.startSeconds).toBeGreaterThan(900);
  });

  it("rejects a window that crosses a long gap or a distance rollback", () => {
    const first = Array.from({ length: 601 }, (_, index) => ({
      seconds: index,
      distance: index * 3,
    }));
    const second = Array.from({ length: 601 }, (_, index) => ({
      seconds: 620 + index,
      distance: 1800 + index * 3,
    }));
    expect(fastestRaceWindow([...first, ...second], 1500, "1500")).not.toBeNull();
    expect(fastestRaceWindow([...first, ...second], 3000, "3k")).toBeNull();

    const rollback: ThresholdRecord[] = [
      { seconds: 0, distance: 0 },
      { seconds: 100, distance: 400 },
      { seconds: 200, distance: 100 },
      { seconds: 800, distance: 2000 },
    ];
    expect(fastestRaceWindow(rollback, 1500, "1500")).toBeNull();
    expect(bestRaceWindow(steady(100, 400))).toBeNull();
  });
});
