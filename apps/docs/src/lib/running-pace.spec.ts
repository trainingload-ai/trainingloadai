import { describe, expect, it } from "vitest";
import {
  DEFAULT_PACE_CALCULATOR,
  EMPTY_PACE_CALCULATOR,
  calculatePace,
  changePaceSolveFor,
  changePaceUnit,
  buildPaceBandHref,
  buildPaceComparison,
  buildPaceMatrix,
  buildRacePredictorHref,
  buildVdotCalculatorHref,
  KM_PER_MILE,
  PACE_CALCULATOR_EXAMPLE,
  PACE_PRESET_DISTANCES_KM,
  RACE_DISTANCES_KM,
  buildPaceCalculatorSearch,
  buildSplitChart,
  convertDistanceText,
  convertPaceParts,
  formatClock,
  formatPaceClock,
  formatSplitTable,
  formatSplitsPlainText,
  pacePartsToSeconds,
  paceToSecPerKm,
  paceToSpeed,
  parsePaceCalculatorQuery,
  parsePositiveNumber,
  roundClockSeconds,
  secPerKmToPace,
  solveDistanceKm,
  solvePaceSecPerKm,
  solveTimeSec,
  timePartsToSeconds,
} from "./running-pace";

describe("running pace math", () => {
  it.each([90, 300.5, 720, 1080, 1200])(
    "preserves a %s sec/km pace and finish time through unit changes",
    (secPerKm) => {
      const initial = {
        ...DEFAULT_PACE_CALCULATOR,
        solveFor: "time" as const,
        paceMinutes: String(Math.floor(secPerKm / 60)),
        paceSeconds: String(secPerKm % 60),
      };
      const perMile = changePaceUnit(initial, "min_per_mi");
      expect(calculatePace(perMile)?.secPerKm).toBeCloseTo(secPerKm, 5);
      expect(calculatePace(perMile)?.timeSec).toBeCloseTo(
        calculatePace(initial)!.timeSec,
        4,
      );
      const restored = changePaceUnit(perMile, "min_per_km");
      expect(calculatePace(restored)?.secPerKm).toBeCloseTo(secPerKm, 5);
    },
  );

  it("preserves a custom distance when pace and distance units change together", () => {
    const initial = {
      ...DEFAULT_PACE_CALCULATOR,
      preset: "custom" as const,
      distanceText: "8.125",
    };
    const converted = changePaceUnit(initial, "min_per_mi");
    expect(calculatePace(converted)?.distanceKm).toBeCloseTo(8.125, 5);
    expect(calculatePace(converted)?.timeSec).toBeCloseTo(
      calculatePace(initial)!.timeSec,
      3,
    );
  });

  it("keeps a valid calculation when switching the unknown, including fractional seconds", () => {
    let state = { ...PACE_CALCULATOR_EXAMPLE, seconds: "02.5" };
    for (const mode of ["time", "distance", "pace", "time", "pace"] as const) {
      state = changePaceSolveFor(state, mode);
      const result = calculatePace(state)!;
      expect(result.timeSec).toBeCloseTo(1502.5, 5);
      expect(result.distanceKm).toBeCloseTo(5, 6);
      expect(result.secPerKm).toBeCloseTo(300.5, 5);
    }
    const distance = {
      ...PACE_CALCULATOR_EXAMPLE,
      solveFor: "distance" as const,
      minutes: "40",
      seconds: "0",
    };
    const restored = changePaceSolveFor(distance, "pace");
    expect(restored.preset).toBe("custom");
    expect(restored.distanceText).toBe("8");
    expect(calculatePace(restored)?.distanceKm).toBe(8);
    expect(changePaceSolveFor(EMPTY_PACE_CALCULATOR, "time").paceMinutes).toBe(
      "",
    );
  });

  it("compares neighboring paces in the selected unit and respects supported pace limits", () => {
    const metric = buildPaceComparison(300, "min_per_km");
    expect(metric.map((column) => column.label)).toEqual([
      "4:50",
      "4:55",
      "5:00",
      "5:05",
      "5:10",
    ]);
    expect(metric[1].times["10k"]).toBe(2950);
    expect(metric[2].times["5k"]).toBe(1500);
    expect(formatClock(metric[2].times.marathon)).toBe("3:30:59");
    const imperial = buildPaceComparison(300, "min_per_mi");
    expect(imperial[2].times["10k"] - imperial[1].times["10k"]).toBeCloseTo(
      50 / KM_PER_MILE,
      8,
    );
    expect(
      buildPaceComparison(90, "min_per_km").map((column) => column.offset),
    ).toEqual([0, 5, 10]);
    expect(
      buildPaceComparison(1200, "min_per_km").map((column) => column.offset),
    ).toEqual([-10, -5, 0]);
    expect(buildPaceComparison(NaN, "min_per_km")).toEqual([]);
    expect(buildPaceComparison(80, "min_per_km")).toEqual([]);
  });

  it("restores a custom-distance split selection through a shared link", () => {
    const state = {
      ...PACE_CALCULATOR_EXAMPLE,
      preset: "custom" as const,
      distanceText: "8.125",
      chart: "custom" as const,
    };
    const restored = parsePaceCalculatorQuery(
      buildPaceCalculatorSearch("", state, { full: true }),
    );
    expect(restored.chart).toBe("custom");
    expect(calculatePace(restored)?.distanceKm).toBe(8.125);
    const converted = {
      ...PACE_CALCULATOR_EXAMPLE,
      solveFor: "time" as const,
      paceUnit: "min_per_mi" as const,
      paceMinutes: "8",
      paceSeconds: "02.8032",
    };
    const shared = parsePaceCalculatorQuery(
      buildPaceCalculatorSearch("", converted, { full: true }),
    );
    expect(shared.paceSeconds).toBe("02.8032");
    expect(calculatePace(shared)?.timeSec).toBeCloseTo(1500, 8);
  });
  it("converts pace to speed without using the rounded display pace", () => {
    expect(paceToSpeed(300, "km/h")).toBe(12);
    expect(paceToSpeed(300, "mph")).toBeCloseTo(7.4564543, 6);
    const exactPace = solvePaceSecPerKm(42.195, 4 * 3600)!;
    expect(paceToSpeed(exactPace, "km/h")).toBeCloseTo(42.195 / 4, 10);
    for (const invalid of [0, -1, NaN, Infinity, 1201]) {
      expect(paceToSpeed(invalid, "km/h")).toBeNull();
    }
  });

  it("preserves speed and fractional seconds when switching input pace units", () => {
    const perMile = convertPaceParts(
      { minutes: 5, seconds: 0 },
      "min_per_km",
      "min_per_mi",
    )!;
    expect(perMile).toEqual({ minutes: 8, seconds: 2.8032 });
    const back = convertPaceParts(perMile, "min_per_mi", "min_per_km")!;
    expect(back).toEqual({ minutes: 5, seconds: 0 });
    const fractional = { minutes: 7, seconds: 59.99 };
    const perKm = convertPaceParts(fractional, "min_per_mi", "min_per_km")!;
    expect(
      pacePartsToSeconds(convertPaceParts(perKm, "min_per_km", "min_per_mi")!),
    ).toBeCloseTo(479.99, 5);
    expect(
      convertPaceParts({ minutes: 0, seconds: 0 }, "min_per_km", "min_per_mi"),
    ).toBeNull();
  });
  it("round-trips pace, time, and distance including a fractional second", () => {
    const distanceKm = 10;
    const timeSec = 50 * 60 + 12.5;
    const paceSecPerKm = solvePaceSecPerKm(distanceKm, timeSec);

    expect(paceSecPerKm).toBeCloseTo(timeSec / distanceKm, 8);
    expect(solveTimeSec(distanceKm, paceSecPerKm!)).toBeCloseTo(timeSec, 8);
    expect(solveDistanceKm(timeSec, paceSecPerKm!)).toBeCloseTo(distanceKm, 8);

    const marathonKm = RACE_DISTANCES_KM.marathon;
    const fourHour = 4 * 3600;
    const marathonPace = solvePaceSecPerKm(marathonKm, fourHour)!;
    expect(formatPaceClock(marathonPace)).toBe("5:41");
    expect(solveTimeSec(marathonKm, marathonPace)).toBeCloseTo(fourHour, 0);
    expect(solveDistanceKm(fourHour, marathonPace)).toBeCloseTo(marathonKm, 6);
  });

  it("round-trips kilometers and miles without changing the distance", () => {
    const miles = convertDistanceText("10", "km", "mi");
    expect(miles).not.toBeNull();
    expect(Number(miles)).toBeCloseTo(10 / KM_PER_MILE, 6);
    expect(Number(convertDistanceText(miles!, "mi", "km"))).toBeCloseTo(10, 4);

    const halfMiles = convertDistanceText(
      String(RACE_DISTANCES_KM.half),
      "km",
      "mi",
    );
    expect(Number(convertDistanceText(halfMiles!, "mi", "km"))).toBeCloseTo(
      RACE_DISTANCES_KM.half,
      4,
    );
  });

  it("round-trips min/km and min/mile without changing speed", () => {
    const secPerKm = 300.4;
    const secPerMile = secPerKmToPace(secPerKm, "min_per_mi");
    expect(paceToSecPerKm(secPerMile, "min_per_mi")).toBeCloseTo(secPerKm, 8);
    expect(secPerMile).toBeCloseTo(secPerKm * KM_PER_MILE, 8);

    const fiveK = RACE_DISTANCES_KM["5k"];
    const timeSec = 25 * 60;
    const solved = solvePaceSecPerKm(fiveK, timeSec)!;
    expect(
      solveTimeSec(
        fiveK,
        paceToSecPerKm(secPerKmToPace(solved, "min_per_mi"), "min_per_mi"),
      ),
    ).toBe(timeSec);
  });

  it("rounds a half-second total once, at display time", () => {
    const paceSecPerKm = 5 * 60;
    const time = solveTimeSec(RACE_DISTANCES_KM.marathon, paceSecPerKm);
    expect(time).toBeCloseTo(12658.5, 6);
    expect(roundClockSeconds(time!)).toBe(12659);
    expect(formatClock(time!)).toBe("3:30:59");

    const pace = solvePaceSecPerKm(5, 25 * 60 + 2.5)!;
    expect(pace).toBeCloseTo(300.5, 8);
    expect(formatPaceClock(pace)).toBe("5:01");
  });

  it.each([
    ["marathon", 12628.5, 12629],
    ["half", 12628.5, 12629],
    ["marathon", 29476.5, 29477],
    ["marathon", 12628.499999, 12628],
  ] as const)(
    "keeps the exact half-second target for %s at %s seconds",
    (race, timeSec, finish) => {
      const distanceKm = RACE_DISTANCES_KM[race];
      const target = { distanceKm, timeSec };
      const paceSecPerKm = timeSec / distanceKm;
      const matrix = buildPaceMatrix(paceSecPerKm, "min_per_km", "km", target)!;
      const row = matrix.rows.find((point) => point.id === race)!;
      expect(row.times[2]).toBe(timeSec);
      expect(row.times[3]).toBe((paceSecPerKm + 5) * distanceKm);
      expect(matrix.rows.find((point) => point.id === "km-10")!.times[2]).toBe(
        paceSecPerKm * 10,
      );

      for (const splitStrategyPercent of [-2, 0, 2]) {
        const raw = buildSplitChart({
          distanceKm,
          paceSecPerKm,
          unit: "km",
          splitStrategyPercent,
          target,
        })!;
        expect(raw.at(-1)!.elapsedSec).toBe(timeSec);
        expect(raw.at(-1)!.splitSec).toBe(timeSec - raw.at(-2)!.elapsedSec);
        const rows = formatSplitTable(raw);
        expect(rows.at(-1)!.displayElapsedSec).toBe(finish);
        expect(rows.at(-1)!.displaySplitSec).toBe(
          finish - rows.at(-2)!.displayElapsedSec,
        );
        expect(rows.reduce((sum, item) => sum + item.displaySplitSec, 0)).toBe(
          finish,
        );
      }
      const other = buildSplitChart({
        distanceKm: 10,
        paceSecPerKm,
        unit: "km",
        target,
      })!;
      expect(other.at(-1)!.elapsedSec).toBe(paceSecPerKm * 10);
    },
  );

  it("keeps even-split totals equal to the finish, with a partial last kilometer", () => {
    const paceSecPerKm = 5 * 60;
    const distanceKm = RACE_DISTANCES_KM.marathon;
    const rows = buildSplitChart({
      distanceKm,
      paceSecPerKm,
      unit: "km",
    });

    expect(rows).not.toBeNull();
    const rawSum = rows!.reduce((sum, row) => sum + row.splitSec, 0);
    expect(rawSum).toBeCloseTo(rows!.at(-1)!.elapsedSec, 6);
    expect(rows!.at(-1)!.elapsedSec).toBeCloseTo(paceSecPerKm * distanceKm, 6);

    const lastGap = rows!.at(-1)!.distanceKm - rows!.at(-2)!.distanceKm;
    expect(lastGap).toBeGreaterThan(0);
    expect(lastGap).toBeLessThan(1);

    const fullSplits = rows!.slice(0, -1).map((row) => row.splitSec);
    expect(new Set(fullSplits.map((split) => split.toFixed(6))).size).toBe(1);

    const displayed = formatSplitTable(rows!);
    const displaySum = displayed.reduce(
      (sum, row) => sum + row.displaySplitSec,
      0,
    );
    expect(displaySum).toBe(displayed.at(-1)!.displayElapsedSec);
    expect(displayed.at(-1)!.displayElapsedSec).toBe(
      roundClockSeconds(rows!.at(-1)!.elapsedSec),
    );
    expect(formatClock(displayed.at(-1)!.displayElapsedSec)).toBe("3:30:59");
  });

  it("rejects empty, zero, negative, and non-finite inputs", () => {
    expect(parsePositiveNumber("")).toBeNull();
    expect(parsePositiveNumber("0")).toBeNull();
    expect(parsePositiveNumber("-1")).toBeNull();
    expect(parsePositiveNumber("NaN")).toBeNull();
    expect(parsePositiveNumber("Infinity")).toBeNull();
    expect(timePartsToSeconds({ hours: 0, minutes: 0, seconds: 0 })).toBeNull();
    expect(
      timePartsToSeconds({ hours: 0, minutes: 60, seconds: 0 }),
    ).toBeNull();
    expect(
      timePartsToSeconds({ hours: Number.NaN, minutes: 1, seconds: 0 }),
    ).toBeNull();
    expect(pacePartsToSeconds({ minutes: 0, seconds: 0 })).toBeNull();
    expect(pacePartsToSeconds({ minutes: 5, seconds: 30.5 })).toBe(330.5);
    expect(solvePaceSecPerKm(0, 1800)).toBeNull();
    expect(solvePaceSecPerKm(-5, 1800)).toBeNull();
    expect(solvePaceSecPerKm(Number.NaN, 1800)).toBeNull();
    expect(solvePaceSecPerKm(5, Number.POSITIVE_INFINITY)).toBeNull();
    expect(solvePaceSecPerKm(5, 60)).toBeNull();
    expect(solveTimeSec(5, 80)).toBeNull();
    expect(solveTimeSec(-1, 300)).toBeNull();
    expect(solveDistanceKm(0, 300)).toBeNull();
    expect(solveDistanceKm(1800, Number.NaN)).toBeNull();
  });

  it("builds a marathon pace chart with km splits and a finish row", () => {
    const rows = buildSplitChart({
      distanceKm: RACE_DISTANCES_KM.marathon,
      paceSecPerKm: 5 * 60,
      unit: "km",
    });

    expect(rows).not.toBeNull();
    expect(rows![0]).toMatchObject({
      label: "1 km",
      elapsedSec: 300,
      splitSec: 300,
      isFinish: false,
    });
    expect(rows!.at(-1)).toMatchObject({
      label: "42.195 km",
      isFinish: true,
    });
    expect(rows!.filter((row) => row.isFinish)).toHaveLength(1);
    expect(rows!.length).toBe(43);
  });

  it("builds mile splits for a half marathon", () => {
    const rows = buildSplitChart({
      distanceKm: RACE_DISTANCES_KM.half,
      paceSecPerKm: 5 * 60,
      unit: "mi",
    });

    expect(rows).not.toBeNull();
    expect(rows![0].label).toBe("1 mi");
    expect(rows![0].elapsedSec).toBeCloseTo(5 * 60 * KM_PER_MILE, 6);
    expect(rows!.at(-1)?.isFinish).toBe(true);
    expect(rows!.at(-1)?.label).toContain("mi");
    expect(rows!.at(-1)!.splitSec).toBeGreaterThan(0);
    expect(rows!.at(-1)!.splitSec).toBeLessThan(rows![0].splitSec);
    const rawSum = rows!.reduce((sum, row) => sum + row.splitSec, 0);
    expect(rawSum).toBeCloseTo(rows!.at(-1)!.elapsedSec, 6);
  });

  it("round-trips a shared pace link, including a cleared input", () => {
    const shared = {
      ...PACE_CALCULATOR_EXAMPLE,
      solveFor: "time" as const,
      preset: "marathon" as const,
      distanceUnit: "mi" as const,
      paceUnit: "min_per_mi" as const,
      distanceText: "26.2",
      hours: "3",
      minutes: "30",
      seconds: "00",
      paceMinutes: "8",
      paceSeconds: "00",
      chart: "half" as const,
      example: false,
    };
    const search = buildPaceCalculatorSearch("?utm=poster", shared, {
      full: true,
    });

    expect(search).toContain("utm=poster");
    expect(search).toContain("solve=time");
    expect(search).toContain("race=marathon");
    expect(search).toContain("unit=mi");
    expect(search).toContain("pu=mi");
    expect(search).toContain("chart=half");
    expect(search).toContain("h=3");
    expect(search).toContain("m=30");
    expect(search).toContain("pm=8");
    expect(search).not.toContain("example=1");
    expect(parsePaceCalculatorQuery(search)).toEqual(shared);
  });

  it("opens with Half Marathon 2:00:00 prefill, keeps URL clean, and loads example from example=1", () => {
    expect(buildPaceCalculatorSearch("", DEFAULT_PACE_CALCULATOR)).toBe("");
    expect(buildPaceCalculatorSearch("", EMPTY_PACE_CALCULATOR)).toBe("");
    expect(parsePaceCalculatorQuery("")).toEqual(DEFAULT_PACE_CALCULATOR);
    expect(parsePaceCalculatorQuery("?solve=nope&race=ultra")).toEqual(
      DEFAULT_PACE_CALCULATOR,
    );
    expect(buildPaceCalculatorSearch("", PACE_CALCULATOR_EXAMPLE)).toBe(
      "?example=1",
    );
    expect(parsePaceCalculatorQuery("?example=1")).toEqual(
      PACE_CALCULATOR_EXAMPLE,
    );
    expect(parsePaceCalculatorQuery("?example=1&m=20").example).toBe(false);
    expect(parsePaceCalculatorQuery("?example=1&m=20").minutes).toBe("20");
  });

  it("supports negative and positive split strategies while preserving exact finish time", () => {
    const distanceKm = RACE_DISTANCES_KM.half;
    const totalSec = 2 * 3600;
    const avgPace = totalSec / distanceKm;

    const negRows = buildSplitChart({
      distanceKm,
      paceSecPerKm: avgPace,
      unit: "km",
      splitStrategyPercent: -2,
    })!;
    expect(negRows.at(-1)!.elapsedSec).toBeCloseTo(totalSec, 6);
    // Negative split: start slower than finish (first full km > 20th full km).
    expect(negRows[0].splitSec).toBeGreaterThan(negRows[19].splitSec);

    const posRows = buildSplitChart({
      distanceKm,
      paceSecPerKm: avgPace,
      unit: "km",
      splitStrategyPercent: 2,
    })!;
    expect(posRows.at(-1)!.elapsedSec).toBeCloseTo(totalSec, 6);
    // Positive split: start faster than finish (first full km < 20th full km).
    expect(posRows[0].splitSec).toBeLessThan(posRows[19].splitSec);
  });

  it("builds a Runna-style distance x pace matrix from 1 km to Marathon with milestones", () => {
    const matrix = buildPaceMatrix(5 * 60, "min_per_km", "km")!;
    expect(matrix.columns.map((c) => c.offset)).toEqual([-10, -5, 0, 5, 10]);
    expect(matrix.columns[2].label).toBe("5:00/km");
    expect(matrix.rows[0].label).toBe("1 km");
    expect(matrix.rows.find((r) => r.milestoneKey === "5k")?.isMilestone).toBe(true);
    expect(matrix.rows.find((r) => r.milestoneKey === "half")?.isMilestone).toBe(true);
    expect(matrix.rows.at(-1)?.milestoneKey).toBe("marathon");
    // 5K at 5:00/km (index 2) is 25:00 (1500s)
    const fiveK = matrix.rows.find((r) => r.milestoneKey === "5k")!;
    expect(fiveK.times[2]).toBeCloseTo(1500, 6);
  });

  it("builds parameterized deep links for VDOT calculator, race time predictor, and pace band generator", () => {
    const result = calculatePace(DEFAULT_PACE_CALCULATOR)!;
    // Default is Half Marathon in 1:50:00 (21.0975 km -> 6600s)
    const vdotHref = buildVdotCalculatorHref("/ja", result, "km");
    expect(vdotHref).toBe("/ja/vdot-calculator?d=21098&t=6600&unit=km");

    const predHref = buildRacePredictorHref("", DEFAULT_PACE_CALCULATOR, result);
    expect(predHref).toBe(
      "/race-time-predictor?mode=race&race=half&unit=km&h=1&m=50&s=00",
    );

    const bandHref = buildPaceBandHref({
      preset: "half",
      distanceKm: result.distanceKm,
      timeSec: result.timeSec,
      splitStep: "1km",
      splitStrategy: -1.5,
    });
    expect(bandHref).toBe(
      "/pace-band-generator?distance=half&time=1%3A50%3A00&unit=km&strategy=-1.5",
    );
  });

  it("supports 15K preset, 4-unit conversion accuracy, and 1km/5km/1mi splits with exact finish sum", () => {
    expect(PACE_PRESET_DISTANCES_KM["15k"]).toBe(15);
    const state15k = {
      ...DEFAULT_PACE_CALCULATOR,
      solveFor: "pace" as const,
      preset: "15k" as const,
      chart: "15k" as const,
      hours: "1",
      minutes: "15",
      seconds: "00",
    };
    const res15k = calculatePace(state15k)!;
    expect(res15k.distanceKm).toBe(15);
    expect(res15k.timeSec).toBe(4500);
    expect(res15k.secPerKm).toBeCloseTo(300, 6);
    expect(formatPaceClock(res15k.secPerKm)).toBe("5:00");
    expect(formatPaceClock(secPerKmToPace(res15k.secPerKm, "min_per_mi"))).toBe(
      "8:03",
    );
    expect(paceToSpeed(res15k.secPerKm, "km/h")).toBeCloseTo(12.0, 6);
    expect(paceToSpeed(res15k.secPerKm, "mph")).toBeCloseTo(7.45645, 4);

    for (const step of ["1km", "5km", "1mi"] as const) {
      for (const splitStrategyPercent of [0, -1.5, -3] as const) {
        const raw = buildSplitChart({
          distanceKm: RACE_DISTANCES_KM.half,
          paceSecPerKm: 6600 / RACE_DISTANCES_KM.half,
          unit: step === "1mi" ? "mi" : "km",
          step,
          splitStrategyPercent,
          target: { distanceKm: RACE_DISTANCES_KM.half, timeSec: 6600 },
        })!;
        const displayed = formatSplitTable(raw);
        const sum = displayed.reduce((acc, row) => acc + row.displaySplitSec, 0);
        expect(sum).toBe(6600);
        expect(displayed.at(-1)!.displayElapsedSec).toBe(6600);
        if (splitStrategyPercent < 0) {
          expect(raw[0].splitSec).toBeGreaterThan(raw.at(-2)!.splitSec);
        }
      }
    }

    const fiveKmRows = buildSplitChart({
      distanceKm: RACE_DISTANCES_KM.half,
      paceSecPerKm: 6600 / RACE_DISTANCES_KM.half,
      unit: "km",
      step: "5km",
      splitStrategyPercent: -1.5,
      target: { distanceKm: RACE_DISTANCES_KM.half, timeSec: 6600 },
    })!;
    expect(fiveKmRows.map((row) => row.label)).toEqual([
      "5 km",
      "10 km",
      "15 km",
      "20 km",
      "21.0975 km",
    ]);

    const plain = formatSplitsPlainText({
      heading: "Half · 1:50:00",
      columns: {
        checkpoint: "Checkpoint",
        pace: "Split pace",
        split: "Split time",
        elapsed: "Elapsed",
      },
      finishLabel: "Finish",
      rows: formatSplitTable(fiveKmRows),
      paceUnit: "min_per_km",
      paceUnitSuffix: "min/km",
    });
    expect(plain).toContain("Half · 1:50:00");
    expect(plain).toContain("5 km");
    expect(plain).toContain("1:50:00");
  });

  it("encodes and decodes split step, 15k preset, and negative split strategies in URL query params", () => {
    const state = {
      ...DEFAULT_PACE_CALCULATOR,
      solveFor: "pace" as const,
      preset: "15k" as const,
      chart: "15k" as const,
      hours: "1",
      minutes: "12",
      seconds: "30",
      splitStep: "5km" as const,
      splitStrategy: -3,
    };
    const search = buildPaceCalculatorSearch("", state, { full: true });
    expect(search).toContain("race=15k");
    expect(search).toContain("step=5km");
    expect(search).toContain("split=-3");
    const restored = parsePaceCalculatorQuery(search);
    expect(restored.preset).toBe("15k");
    expect(restored.splitStep).toBe("5km");
    expect(restored.splitStrategy).toBe(-3);
    expect(calculatePace(restored)?.timeSec).toBe(4350);
  });
});
