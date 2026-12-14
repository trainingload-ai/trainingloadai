import { describe, expect, it } from "vitest";
import {
  ACCLIMATED_SLOWDOWN_FACTOR,
  AEROBIC_WEIGHT_BY_DISTANCE,
  ALTITUDE_PRESETS,
  DEFAULT_ALTITUDE_PACE_STATE,
  MAX_ELEVATION_FT,
  MAX_ELEVATION_M,
  MIN_ELEVATION_FT,
  MIN_ELEVATION_M,
  MIN_PACE_SEC_PER_KM,
  MIN_PACE_SEC_PER_MI,
  MAX_PACE_SEC_PER_KM,
  MAX_PACE_SEC_PER_MI,
  buildAltitudePaceChartRows,
  buildAltitudePaceSearch,
  calculateAltitudePace,
  calculateAltitudeSlowdown,
  calculateVo2FractionUnacclimated,
  clampElevation,
  convertElevation,
  convertPaceSec,
  elevationToKm,
  isValidElevation,
  isValidPaceSec,
  matchAltitudePreset,
  parseAltitudePaceQuery,
} from "./altitude-pace";

describe("altitude-pace pure math engine (Péronnet / Daniels)", () => {
  it("matches published Péronnet / Daniels VO2max fraction anchor points and sea-level threshold", () => {
    expect(calculateVo2FractionUnacclimated(0)).toBe(1.0);
    expect(calculateVo2FractionUnacclimated(0.3)).toBe(1.0);
    expect(calculateVo2FractionUnacclimated(1.0)).toBeCloseTo(0.9785, 4);
    expect(
      calculateVo2FractionUnacclimated(elevationToKm(5280, "ft")),
    ).toBeCloseTo(0.9462, 4);
    expect(
      calculateVo2FractionUnacclimated(elevationToKm(6910, "ft")),
    ).toBeCloseTo(0.9082, 4);
    expect(
      calculateVo2FractionUnacclimated(elevationToKm(7350, "ft")),
    ).toBeCloseTo(0.8961, 4);
    expect(
      calculateVo2FractionUnacclimated(elevationToKm(10152, "ft")),
    ).toBeCloseTo(0.7995, 4);
    // Extreme altitude floor clamp at 0.55
    expect(calculateVo2FractionUnacclimated(8.0)).toBe(0.55);
  });

  it("computes the default Denver 5,280 ft 10K 45:00 example accurately", () => {
    const result = calculateAltitudePace({
      direction: DEFAULT_ALTITUDE_PACE_STATE.direction,
      inputMode: DEFAULT_ALTITUDE_PACE_STATE.inputMode,
      distance: DEFAULT_ALTITUDE_PACE_STATE.distance,
      elevationUnit: DEFAULT_ALTITUDE_PACE_STATE.elevationUnit,
      elevationValue: DEFAULT_ALTITUDE_PACE_STATE.elevationValue,
      paceUnit: DEFAULT_ALTITUDE_PACE_STATE.paceUnit,
      raceTimeSec: DEFAULT_ALTITUDE_PACE_STATE.raceTimeSec,
      acclimated: DEFAULT_ALTITUDE_PACE_STATE.acclimated,
    });

    expect(result).not.toBeNull();
    expect(result!.vo2Pct).toBeCloseTo(94.62, 1);
    expect(result!.slowdownPctUnacclimated).toBeCloseTo(3.7, 1);
    expect(result!.slowdownPctEffective).toBeCloseTo(3.7, 1);
    expect(result!.seaLevelTimeFormatted).toBe("45:00");
    expect(result!.altitudeTimeFormatted).toBe("46:40");
    expect(result!.timeDeltaFormatted).toBe("1:40");
    expect(result!.seaLevelPacePerKm).toBe("4:30");
    expect(result!.seaLevelPacePerMile).toBe("7:15");
    expect(result!.altitudePacePerKm).toBe("4:40");
    expect(result!.altitudePacePerMile).toBe("7:31");
    expect(result!.seaLevelVdot).toBe(45.3);
    expect(result!.altitudeVdot).toBe(43.4);
    expect(result!.vdotIsRaceExact).toBe(true);
  });

  it("is strictly invertible between Sea Level -> Altitude and Altitude -> Sea Level in both Race and Pace modes", () => {
    for (const distance of ["5k", "10k", "half", "marathon"] as const) {
      const seaSec =
        distance === "5k"
          ? 20 * 60
          : distance === "10k"
            ? 42 * 60
            : distance === "half"
              ? 95 * 60
              : 210 * 60;

      for (const acclimated of [false, true]) {
        const forward = calculateAltitudePace({
          direction: "sea_to_altitude",
          inputMode: "race",
          distance,
          elevationUnit: "ft",
          elevationValue: 7350,
          paceUnit: "min_per_mi",
          raceTimeSec: seaSec,
          acclimated,
        })!;

        const reverse = calculateAltitudePace({
          direction: "altitude_to_sea",
          inputMode: "race",
          distance,
          elevationUnit: "ft",
          elevationValue: 7350,
          paceUnit: "min_per_mi",
          raceTimeSec: forward.altitudeTimeSec!,
          acclimated,
        })!;

        expect(reverse.seaLevelTimeSec).toBeCloseTo(seaSec, 6);
        expect(reverse.seaLevelVdot).toBe(forward.seaLevelVdot);
      }
    }

    // Pace mode round-trip
    const forwardPace = calculateAltitudePace({
      direction: "sea_to_altitude",
      inputMode: "pace",
      distance: "10k",
      elevationUnit: "m",
      elevationValue: 2106,
      paceUnit: "min_per_mi",
      paceSecPerUnit: 480,
      acclimated: false,
    })!;
    const reversePace = calculateAltitudePace({
      direction: "altitude_to_sea",
      inputMode: "pace",
      distance: "10k",
      elevationUnit: "m",
      elevationValue: 2106,
      paceUnit: "min_per_mi",
      paceSecPerUnit: forwardPace.altitudeSecPerMile,
      acclimated: false,
    })!;
    expect(reversePace.seaLevelSecPerMile).toBeCloseTo(480, 6);
    expect(forwardPace.vdotIsRaceExact).toBe(false);
  });

  it("applies exact distance aerobic weights (5K 0.62, 10K/Pace 0.65, Half 0.68, Marathon 0.70) and 0.65x acclimation factor", () => {
    const hKm = elevationToKm(6910, "ft");
    const s5k = calculateAltitudeSlowdown({
      elevationKm: hKm,
      aerobicWeight: AEROBIC_WEIGHT_BY_DISTANCE["5k"],
      acclimated: false,
    });
    const s10k = calculateAltitudeSlowdown({
      elevationKm: hKm,
      aerobicWeight: AEROBIC_WEIGHT_BY_DISTANCE["10k"],
      acclimated: false,
    });
    const sHalf = calculateAltitudeSlowdown({
      elevationKm: hKm,
      aerobicWeight: AEROBIC_WEIGHT_BY_DISTANCE.half,
      acclimated: false,
    });
    const sMar = calculateAltitudeSlowdown({
      elevationKm: hKm,
      aerobicWeight: AEROBIC_WEIGHT_BY_DISTANCE.marathon,
      acclimated: false,
    });

    expect(s5k.slowdownRatioUnacclimated).toBeLessThan(
      s10k.slowdownRatioUnacclimated,
    );
    expect(s10k.slowdownRatioUnacclimated).toBeLessThan(
      sHalf.slowdownRatioUnacclimated,
    );
    expect(sHalf.slowdownRatioUnacclimated).toBeLessThan(
      sMar.slowdownRatioUnacclimated,
    );

    const acclimated10k = calculateAltitudeSlowdown({
      elevationKm: hKm,
      aerobicWeight: AEROBIC_WEIGHT_BY_DISTANCE["10k"],
      acclimated: true,
    });
    expect(acclimated10k.slowdownRatioEffective).toBeCloseTo(
      s10k.slowdownRatioUnacclimated * ACCLIMATED_SLOWDOWN_FACTOR,
      8,
    );
  });

  it("validates and clamps elevation and pace boundaries cleanly across unit toggles", () => {
    expect(isValidElevation(MIN_ELEVATION_FT, "ft")).toBe(true);
    expect(isValidElevation(MAX_ELEVATION_FT, "ft")).toBe(true);
    expect(isValidElevation(-1, "ft")).toBe(false);
    expect(isValidElevation(MAX_ELEVATION_FT + 1, "ft")).toBe(false);

    expect(isValidElevation(MIN_ELEVATION_M, "m")).toBe(true);
    expect(isValidElevation(MAX_ELEVATION_M, "m")).toBe(true);
    expect(isValidElevation(MAX_ELEVATION_M + 1, "m")).toBe(false);

    expect(convertElevation(MAX_ELEVATION_FT, "ft", "m")).toBe(MAX_ELEVATION_M);
    expect(convertElevation(MAX_ELEVATION_M, "m", "ft")).toBe(MAX_ELEVATION_FT);
    expect(clampElevation(20000, "ft")).toBe(MAX_ELEVATION_FT);
    expect(clampElevation(-50, "m")).toBe(MIN_ELEVATION_M);

    // Pace bounds round-trip safely
    const convertedMin = convertPaceSec(
      MIN_PACE_SEC_PER_KM,
      "min_per_km",
      "min_per_mi",
    );
    expect(isValidPaceSec(convertedMin, "min_per_mi")).toBe(true);
    expect(convertedMin).toBe(MIN_PACE_SEC_PER_MI);

    const convertedMax = convertPaceSec(
      MAX_PACE_SEC_PER_KM,
      "min_per_km",
      "min_per_mi",
    );
    expect(isValidPaceSec(convertedMax, "min_per_mi")).toBe(true);
    expect(convertedMax).toBe(MAX_PACE_SEC_PER_MI);

    expect(
      calculateAltitudePace({
        direction: "sea_to_altitude",
        inputMode: "race",
        distance: "10k",
        elevationUnit: "ft",
        elevationValue: 20000,
        paceUnit: "min_per_km",
        raceTimeSec: 2700,
        acclimated: false,
      }),
    ).toBeNull();
  });

  it("matches all 6 classic altitude presets in both feet and meters", () => {
    expect(ALTITUDE_PRESETS).toHaveLength(6);
    for (const preset of ALTITUDE_PRESETS) {
      expect(
        matchAltitudePreset({
          elevationValue: preset.elevationFt,
          elevationUnit: "ft",
        }),
      ).toBe(preset.id);
      expect(
        matchAltitudePreset({
          elevationValue: preset.elevationM,
          elevationUnit: "m",
        }),
      ).toBe(preset.id);
    }
    expect(
      matchAltitudePreset({ elevationValue: 4000, elevationUnit: "ft" }),
    ).toBeNull();
  });

  it("builds a complete 10-row SSR slowdown chart from 1,000 ft to 10,000 ft", () => {
    const rows = buildAltitudePaceChartRows();
    expect(rows).toHaveLength(10);
    expect(rows[0].elevationFt).toBe(1000);
    expect(rows[0].elevationM).toBe(305);
    expect(rows[4].elevationFt).toBe(5000);
    expect(rows[4].isDefaultExampleRow).toBe(true);
    expect(rows[9].elevationFt).toBe(10000);
    expect(rows[9].elevationM).toBe(3048);
    expect(rows[9].isWarningRow).toBe(true);

    // Monotonic VO2max decline and monotonic slowdown increase
    for (let i = 1; i < rows.length; i += 1) {
      expect(rows[i].vo2Fraction).toBeLessThan(rows[i - 1].vo2Fraction);
      expect(rows[i].slowdownUnacclimatedPct).toBeGreaterThan(
        rows[i - 1].slowdownUnacclimatedPct,
      );
      expect(rows[i].slowdownAcclimatedPct).toBeLessThan(
        rows[i].slowdownUnacclimatedPct,
      );
    }
  });

  it("returns empty URL query string for default state and round-trips customized URL params", () => {
    expect(buildAltitudePaceSearch(DEFAULT_ALTITUDE_PACE_STATE)).toBe("");

    const custom = {
      direction: "altitude_to_sea" as const,
      inputMode: "race" as const,
      distance: "half" as const,
      elevationUnit: "m" as const,
      elevationValue: 2240,
      paceUnit: "min_per_mi" as const,
      raceTimeSec: 6300, // 1:45:00
      paceSecPerUnit: 480,
      acclimated: true,
    };
    const qs = buildAltitudePaceSearch(custom);
    expect(qs).toContain("dir=to_sea");
    expect(qs).toContain("dist=half");
    expect(qs).toContain("eu=m");
    expect(qs).toContain("el=2240");
    expect(qs).toContain("t=6300");
    expect(qs).toContain("acc=1");

    const parsed = parseAltitudePaceQuery(new URLSearchParams(qs));
    expect(parsed.direction).toBe("altitude_to_sea");
    expect(parsed.inputMode).toBe("race");
    expect(parsed.distance).toBe("half");
    expect(parsed.elevationUnit).toBe("m");
    expect(parsed.elevationValue).toBe(2240);
    expect(parsed.paceUnit).toBe("min_per_mi");
    expect(parsed.raceTimeSec).toBe(6300);
    expect(parsed.acclimated).toBe(true);
  });
});
