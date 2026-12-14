import { describe, expect, it } from "vitest";
import {
  DEFAULT_HEAT_PACE_STATE,
  HEAT_SLOWDOWN_BREAKPOINTS,
  MAX_DEW_POINT_C,
  MAX_DEW_POINT_F,
  MAX_HUMIDITY_PCT,
  MAX_PACE_SEC_PER_KM,
  MAX_PACE_SEC_PER_MI,
  MAX_SLOWDOWN_PCT,
  MAX_TEMP_C,
  MAX_TEMP_F,
  MIN_DEW_POINT_C,
  MIN_DEW_POINT_F,
  MIN_HUMIDITY_PCT,
  MIN_PACE_SEC_PER_KM,
  MIN_PACE_SEC_PER_MI,
  MIN_TEMP_C,
  MIN_TEMP_F,
  buildHeatPaceChartRows,
  buildHeatPaceSearch,
  calculateBaseSlowdownPct,
  calculateDewPointC,
  calculateDewPointF,
  calculateEffectiveSlowdownPct,
  calculateHeatAdjustedPace,
  calculateRelativeHumidityPct,
  celsiusToFahrenheit,
  clampDewPoint,
  clampTemperature,
  classifyHeatRiskTier,
  convertPaceSec,
  fahrenheitToCelsius,
  matchHeatWeatherPreset,
  parseHeatPaceQuery,
} from "./heat-adjusted-pace";

describe("heat-adjusted-pace pure math engine", () => {
  it("computes Magnus-Tetens dew point accurately across cool, default, and saturated conditions", () => {
    // 80°F (26.67°C) at 70% RH -> ~20.74°C / 69.34°F
    const dpC = calculateDewPointC(fahrenheitToCelsius(80), 70);
    const dpF = calculateDewPointF(80, 70);
    expect(dpC).toBeCloseTo(20.74, 2);
    expect(dpF).toBeCloseTo(69.34, 2);

    // At 100% RH, dew point equals ambient temperature exactly
    expect(calculateDewPointC(25, 100)).toBeCloseTo(25, 5);
    expect(calculateDewPointF(75, 100)).toBeCloseTo(75, 5);

    // Inverse RH recovers 70% cleanly
    expect(calculateRelativeHumidityPct(fahrenheitToCelsius(80), dpC)).toBeCloseTo(
      70,
      2,
    );
  });

  it("matches every piecewise linear slowdown breakpoint and smooth interpolation cleanly", () => {
    expect(calculateBaseSlowdownPct(85)).toBe(0);
    expect(calculateBaseSlowdownPct(100)).toBe(0);

    for (const [combinedF, expectedPct] of HEAT_SLOWDOWN_BREAKPOINTS) {
      expect(calculateBaseSlowdownPct(combinedF)).toBeCloseTo(expectedPct, 6);
    }

    // Midpoints between breakpoints
    expect(calculateBaseSlowdownPct(105)).toBeCloseTo(0.25, 6);
    expect(calculateBaseSlowdownPct(115)).toBeCloseTo(0.75, 6);
    expect(calculateBaseSlowdownPct(125)).toBeCloseTo(1.5, 6);
    expect(calculateBaseSlowdownPct(135)).toBeCloseTo(2.5, 6);
    expect(calculateBaseSlowdownPct(145)).toBeCloseTo(3.75, 6);
    expect(calculateBaseSlowdownPct(149.4)).toBeCloseTo(4.41, 6);
    expect(calculateBaseSlowdownPct(155)).toBeCloseTo(5.25, 6);
    expect(calculateBaseSlowdownPct(165)).toBeCloseTo(7.0, 6);
    expect(calculateBaseSlowdownPct(175)).toBeCloseTo(9.0, 6);

    // Linear continuation above 180°F and clamp at 15.0%
    expect(calculateBaseSlowdownPct(190)).toBeCloseTo(12.0, 6);
    expect(calculateBaseSlowdownPct(205)).toBeCloseTo(15.0, 6);
    expect(calculateBaseSlowdownPct(240)).toBe(MAX_SLOWDOWN_PCT);
  });

  it("applies 0.75x heat acclimation factor cleanly without modifying base slowdown", () => {
    expect(calculateEffectiveSlowdownPct(150, false)).toBeCloseTo(4.5, 6);
    expect(calculateEffectiveSlowdownPct(150, true)).toBeCloseTo(3.375, 6);
    expect(calculateEffectiveSlowdownPct(180, true)).toBeCloseTo(7.5, 6);
    expect(calculateEffectiveSlowdownPct(95, true)).toBe(0);
  });

  it("calculates default 8:00/mi @ 80°F & 70% RH with full training zones", () => {
    const res = calculateHeatAdjustedPace({
      inputMode: "humidity",
      tempUnit: "F",
      paceUnit: "min_per_mi",
      basePaceSecPerUnit: DEFAULT_HEAT_PACE_STATE.basePaceSecPerUnit,
      temperature: DEFAULT_HEAT_PACE_STATE.tempValue,
      humidityPct: DEFAULT_HEAT_PACE_STATE.humidityPct,
      acclimated: false,
    });

    expect(res).not.toBeNull();
    expect(res!.dewPointF).toBeCloseTo(69.34, 2);
    expect(res!.combinedIndexF).toBeCloseTo(149.34, 2);
    expect(res!.baseSlowdownPct).toBeCloseTo(4.40, 2);
    expect(res!.effectiveSlowdownPct).toBeCloseTo(4.40, 2);
    expect(res!.riskTier).toBe("moderate_high");
    expect(res!.isHighHeatWarning).toBe(false);
    expect(res!.isExtremeHeatCaution).toBe(false);
    expect(res!.basePacePerMile).toBe("8:00");
    expect(res!.adjustedPacePerMile).toBe("8:21");
    expect(res!.basePacePerKm).toBe("4:58");
    expect(res!.adjustedPacePerKm).toBe("5:11");

    expect(res!.zones.map((z) => z.id)).toEqual([
      "easy",
      "marathon",
      "threshold",
      "interval",
    ]);
    const marathonZone = res!.zones.find((z) => z.id === "marathon")!;
    expect(marathonZone.adjustedPacePerMile).toBe("8:21");
    const easyZone = res!.zones.find((z) => z.id === "easy")!;
    expect(easyZone.adjustedSecPerMile).toBeGreaterThan(
      marathonZone.adjustedSecPerMile,
    );
    const intervalZone = res!.zones.find((z) => z.id === "interval")!;
    expect(intervalZone.adjustedSecPerMile).toBeLessThan(
      marathonZone.adjustedSecPerMile,
    );
  });

  it("supports Mode 2 (Temperature + Dew Point) in both °F and °C and flags extreme heat > 170°F", () => {
    const resF = calculateHeatAdjustedPace({
      inputMode: "dew_point",
      tempUnit: "F",
      paceUnit: "min_per_mi",
      basePaceSecPerUnit: 480,
      temperature: 96,
      dewPoint: 78,
      acclimated: false,
    });
    expect(resF).not.toBeNull();
    expect(resF!.combinedIndexF).toBeCloseTo(174, 4);
    expect(resF!.effectiveSlowdownPct).toBeCloseTo(8.8, 4);
    expect(resF!.riskTier).toBe("extreme");
    expect(resF!.isHighHeatWarning).toBe(true);
    expect(resF!.isExtremeHeatCaution).toBe(true);

    const resC = calculateHeatAdjustedPace({
      inputMode: "dew_point",
      tempUnit: "C",
      paceUnit: "min_per_km",
      basePaceSecPerUnit: 300, // 5:00/km
      temperature: 30, // 86°F
      dewPoint: 20, // 68°F -> combined 154°F -> 5.1%
      acclimated: true, // 5.1 * 0.75 = 3.825%
    });
    expect(resC).not.toBeNull();
    expect(resC!.combinedIndexF).toBeCloseTo(154, 4);
    expect(resC!.baseSlowdownPct).toBeCloseTo(5.1, 4);
    expect(resC!.effectiveSlowdownPct).toBeCloseTo(3.825, 4);
    expect(resC!.riskTier).toBe("high");
    expect(resC!.isHighHeatWarning).toBe(true);
    expect(resC!.isExtremeHeatCaution).toBe(false);
    expect(resC!.adjustedPacePerKm).toBe("5:11");
  });

  it("rejects dew point greater than temperature and out-of-range inputs", () => {
    expect(
      calculateHeatAdjustedPace({
        inputMode: "dew_point",
        tempUnit: "F",
        paceUnit: "min_per_mi",
        basePaceSecPerUnit: 480,
        temperature: 75,
        dewPoint: 76,
        acclimated: false,
      }),
    ).toBeNull();

    expect(
      calculateHeatAdjustedPace({
        inputMode: "humidity",
        tempUnit: "F",
        paceUnit: "min_per_mi",
        basePaceSecPerUnit: 480,
        temperature: MIN_TEMP_F - 1,
        humidityPct: 50,
        acclimated: false,
      }),
    ).toBeNull();

    expect(
      calculateHeatAdjustedPace({
        inputMode: "humidity",
        tempUnit: "F",
        paceUnit: "min_per_mi",
        basePaceSecPerUnit: 480,
        temperature: MAX_TEMP_F + 1,
        humidityPct: 50,
        acclimated: false,
      }),
    ).toBeNull();

    expect(
      calculateHeatAdjustedPace({
        inputMode: "humidity",
        tempUnit: "C",
        paceUnit: "min_per_km",
        basePaceSecPerUnit: 300,
        temperature: MAX_TEMP_C + 1,
        humidityPct: 50,
        acclimated: false,
      }),
    ).toBeNull();

    expect(
      calculateHeatAdjustedPace({
        inputMode: "humidity",
        tempUnit: "F",
        paceUnit: "min_per_mi",
        basePaceSecPerUnit: 480,
        temperature: 80,
        humidityPct: MIN_HUMIDITY_PCT - 1,
        acclimated: false,
      }),
    ).toBeNull();

    expect(
      calculateHeatAdjustedPace({
        inputMode: "humidity",
        tempUnit: "F",
        paceUnit: "min_per_mi",
        basePaceSecPerUnit: 480,
        temperature: 80,
        humidityPct: MAX_HUMIDITY_PCT + 1,
        acclimated: false,
      }),
    ).toBeNull();

    expect(
      calculateHeatAdjustedPace({
        inputMode: "humidity",
        tempUnit: "F",
        paceUnit: "min_per_km",
        basePaceSecPerUnit: MIN_PACE_SEC_PER_KM - 1,
        temperature: 80,
        humidityPct: 60,
        acclimated: false,
      }),
    ).toBeNull();

    expect(
      calculateHeatAdjustedPace({
        inputMode: "humidity",
        tempUnit: "F",
        paceUnit: "min_per_km",
        basePaceSecPerUnit: MAX_PACE_SEC_PER_KM + 1,
        temperature: 80,
        humidityPct: 60,
        acclimated: false,
      }),
    ).toBeNull();
  });

  it("accepts exact boundary values in both °F/°C and min/mi / min/km and clamps cleanly on unit toggle", () => {
    for (const [tempUnit, temp] of [
      ["F", MIN_TEMP_F],
      ["F", MAX_TEMP_F],
      ["C", MIN_TEMP_C],
      ["C", MAX_TEMP_C],
    ] as const) {
      const res = calculateHeatAdjustedPace({
        inputMode: "humidity",
        tempUnit,
        paceUnit: "min_per_km",
        basePaceSecPerUnit: MIN_PACE_SEC_PER_KM,
        temperature: temp,
        humidityPct: MIN_HUMIDITY_PCT,
        acclimated: false,
      });
      expect(res).not.toBeNull();
    }

    for (const [paceUnit, sec] of [
      ["min_per_km", MIN_PACE_SEC_PER_KM],
      ["min_per_km", MAX_PACE_SEC_PER_KM],
      ["min_per_mi", MIN_PACE_SEC_PER_MI],
      ["min_per_mi", MAX_PACE_SEC_PER_MI],
    ] as const) {
      const res = calculateHeatAdjustedPace({
        inputMode: "dew_point",
        tempUnit: "F",
        paceUnit,
        basePaceSecPerUnit: sec,
        temperature: 80,
        dewPoint: MIN_DEW_POINT_F,
        acclimated: false,
      });
      expect(res).not.toBeNull();
    }

    // Boundary clamping across unit conversions never goes out of bounds
    expect(clampTemperature(celsiusToFahrenheit(MAX_TEMP_C), "F")).toBe(
      MAX_TEMP_F,
    );
    expect(clampDewPoint(MAX_DEW_POINT_C + 5, "C", 30)).toBe(30);
    expect(clampDewPoint(MIN_DEW_POINT_C - 10, "C", 10)).toBe(MIN_DEW_POINT_C);
    expect(clampDewPoint(MAX_DEW_POINT_F + 10, "F", 80)).toBe(80);
    expect(
      convertPaceSec(MIN_PACE_SEC_PER_KM, "min_per_km", "min_per_mi"),
    ).toBe(MIN_PACE_SEC_PER_MI);
    expect(
      convertPaceSec(MAX_PACE_SEC_PER_KM, "min_per_km", "min_per_mi"),
    ).toBe(MAX_PACE_SEC_PER_MI);
    expect(
      convertPaceSec(MIN_PACE_SEC_PER_MI, "min_per_mi", "min_per_km"),
    ).toBe(MIN_PACE_SEC_PER_KM);
    expect(
      convertPaceSec(MAX_PACE_SEC_PER_MI, "min_per_mi", "min_per_km"),
    ).toBe(MAX_PACE_SEC_PER_KM);
  });

  it("builds the exact 9-row SSR reference chart from the piecewise engine", () => {
    const rows = buildHeatPaceChartRows();
    expect(rows).toHaveLength(9);
    expect(rows[0]).toMatchObject({
      id: "le_100",
      minSlowdownPct: 0,
      maxSlowdownPct: 0,
      adjusted8MinMiHigh: "8:00",
      adjusted5MinKmHigh: "5:00",
      riskTier: "optimal",
    });
    expect(rows[5]).toMatchObject({
      id: "141_150",
      minSlowdownPct: 3.0,
      maxSlowdownPct: 4.5,
      adjusted8MinMiLow: "8:14",
      adjusted8MinMiHigh: "8:22",
      adjusted5MinKmLow: "5:09",
      adjusted5MinKmHigh: "5:14",
      isDefaultExampleRow: true,
    });
    expect(rows[8]).toMatchObject({
      id: "171_180_plus",
      minSlowdownPct: 8.0,
      maxSlowdownPct: 10.0,
      adjusted8MinMiLow: "8:38",
      adjusted8MinMiHigh: "8:48",
      adjusted5MinKmLow: "5:24",
      adjusted5MinKmHigh: "5:30",
      riskTier: "extreme",
      isWarningRow: true,
    });
  });

  it("round-trips query state, matches presets, and classifies risk tiers accurately", () => {
    const search = buildHeatPaceSearch({
      inputMode: "dew_point",
      tempUnit: "C",
      paceUnit: "min_per_km",
      basePaceSecPerUnit: 300,
      tempValue: 31,
      humidityPct: 70,
      dewPointValue: 22.5,
      acclimated: true,
    });
    const parsed = parseHeatPaceQuery(new URLSearchParams(search));
    expect(parsed).toMatchObject({
      inputMode: "dew_point",
      tempUnit: "C",
      paceUnit: "min_per_km",
      basePaceSecPerUnit: 300,
      tempValue: 31,
      dewPointValue: 22.5,
      acclimated: true,
    });

    // Clamps dewPoint > temp from tampered URL params
    const clamped = parseHeatPaceQuery(
      new URLSearchParams("?mode=dp&tu=F&t=75&dp=95"),
    );
    expect(clamped.dewPointValue).toBe(75);

    expect(
      matchHeatWeatherPreset({
        inputMode: "humidity",
        tempF: 80,
        humidityPct: 70,
      }),
    ).toBe("summer-morning");
    expect(
      matchHeatWeatherPreset({
        inputMode: "dew_point",
        tempF: 80,
        humidityPct: 70,
      }),
    ).toBeNull();

    expect(classifyHeatRiskTier(95)).toBe("optimal");
    expect(classifyHeatRiskTier(115)).toBe("low");
    expect(classifyHeatRiskTier(135)).toBe("moderate");
    expect(classifyHeatRiskTier(149)).toBe("moderate_high");
    expect(classifyHeatRiskTier(165)).toBe("high");
    expect(classifyHeatRiskTier(175)).toBe("extreme");
  });
});
