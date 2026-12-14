import { describe, expect, it } from "vitest";
import {
  KJ_PER_KCAL,
  caloriesPerHourFromMet,
  estimateCarbFueling,
  grossCaloriesFromMet,
  kgToLbs,
  kmhToMph,
  lbsToKg,
  mphToKmh,
  netCaloriesFromMet,
} from "./calorie-calculator";
import {
  MTB_GENERAL_TRAIL_MET,
  REFERENCE_WEIGHTS_LBS,
  STATIONARY_BIKE_METS,
  buildCyclingCalorieChartRows,
  calculateCyclingCaloriesByPower,
  calculateCyclingCaloriesBySpeed,
  resolveRoadBikeMetBand,
} from "./cycling-calories";

describe("shared calorie-calculator primitives", () => {
  it("converts weight and speed units accurately", () => {
    expect(lbsToKg(165)).toBeCloseTo(74.8427, 3);
    expect(kgToLbs(75)).toBeCloseTo(165.3467, 3);
    expect(mphToKmh(15)).toBeCloseTo(24.14016, 4);
    expect(kmhToMph(24)).toBeCloseTo(14.9129, 3);
  });

  it("computes gross and net MET calories accurately", () => {
    expect(grossCaloriesFromMet(10.0, 75, 60)).toBeCloseTo(750, 5);
    expect(netCaloriesFromMet(10.0, 75, 60)).toBeCloseTo(675, 5);
    expect(caloriesPerHourFromMet(8.0, 75)).toBeCloseTo(600, 5);
    expect(grossCaloriesFromMet(0, 75, 60)).toBe(0);
    expect(netCaloriesFromMet(1.0, 75, 60)).toBe(0);
  });

  it("selects appropriate carbohydrate fueling tiers by ride duration", () => {
    const shortRide = estimateCarbFueling({
      grossKcal: 350,
      durationMin: 30,
      carbFraction: 0.6,
    });
    expect(shortRide.fuelingTier).toBe("short");
    expect(shortRide.recommendedGels).toBe(0);
    expect(shortRide.carbsBurnedGrams).toBe(53);

    const oneHour = estimateCarbFueling({
      grossKcal: 750,
      durationMin: 60,
      carbFraction: 0.7,
    });
    expect(oneHour.fuelingTier).toBe("standard");
    expect(oneHour.recommendedIntakeGramsPerHour).toBe(30);
    expect(oneHour.recommendedGels).toBe(1);
    expect(oneHour.carbsBurnedGrams).toBe(131);

    const twoHours = estimateCarbFueling({
      grossKcal: 1500,
      durationMin: 120,
      carbFraction: 0.7,
    });
    expect(twoHours.fuelingTier).toBe("extended");
    expect(twoHours.recommendedIntakeGramsPerHour).toBe(60);
    expect(twoHours.recommendedIntakeTotalGrams).toBe(120);
    expect(twoHours.recommendedGels).toBe(5);

    const longRide = estimateCarbFueling({
      grossKcal: 2250,
      durationMin: 180,
      carbFraction: 0.7,
    });
    expect(longRide.fuelingTier).toBe("ultra");
    expect(longRide.recommendedIntakeGramsPerHour).toBe(75);
    expect(longRide.recommendedIntakeTotalGrams).toBe(225);
  });
});

describe("cycling calorie engine — Speed & Bike Type mode", () => {
  it.each([
    { speedMph: 8, expectedBand: "leisure", expectedMet: 4.0 },
    { speedMph: 10, expectedBand: "light", expectedMet: 6.8 },
    { speedMph: 11.9, expectedBand: "light", expectedMet: 6.8 },
    { speedMph: 12, expectedBand: "moderate", expectedMet: 8.0 },
    { speedMph: 13.9, expectedBand: "moderate", expectedMet: 8.0 },
    { speedMph: 14, expectedBand: "vigorous", expectedMet: 10.0 },
    { speedMph: 15.9, expectedBand: "vigorous", expectedMet: 10.0 },
    { speedMph: 16, expectedBand: "racing", expectedMet: 12.0 },
    { speedMph: 19, expectedBand: "racing", expectedMet: 12.0 },
    { speedMph: 20, expectedBand: "pro", expectedMet: 15.8 },
    { speedMph: 22, expectedBand: "pro", expectedMet: 15.8 },
  ])(
    "maps road speed $speedMph mph to $expectedBand ($expectedMet MET)",
    ({ speedMph, expectedBand, expectedMet }) => {
      const band = resolveRoadBikeMetBand(speedMph);
      expect(band.id).toBe(expectedBand);
      expect(band.met).toBe(expectedMet);
    },
  );

  it("calculates default prefilled ride (165 lbs, 60 min, 15 mph road bike)", () => {
    const result = calculateCyclingCaloriesBySpeed({
      bikeType: "road",
      weight: 165,
      weightUnit: "lbs",
      durationMin: 60,
      speed: 15,
      speedUnit: "mph",
    });

    expect(result).not.toBeNull();
    expect(result!.met).toBe(10.0);
    expect(result!.effortBandId).toBe("road_vigorous");
    expect(result!.grossKcal).toBeCloseTo(748.43, 1);
    expect(result!.netKcal).toBeCloseTo(673.58, 1);
    expect(result!.kcalPerHour).toBeCloseTo(748.43, 1);
    expect(result!.kcalPerMile).toBeCloseTo(49.9, 1);
    expect(result!.kcalPerKm).toBeCloseTo(31.0, 1);
    expect(result!.fueling.carbsBurnedGrams).toBe(131);
  });

  it("supports metric units (75 kg, 24 km/h road bike -> 10.0 MET, 750 gross / 675 net kcal)", () => {
    const result = calculateCyclingCaloriesBySpeed({
      bikeType: "road",
      weight: 75,
      weightUnit: "kg",
      durationMin: 60,
      speed: 24,
      speedUnit: "kmh",
    });

    expect(result).not.toBeNull();
    expect(result!.met).toBe(10.0);
    expect(result!.grossKcal).toBeCloseTo(750, 5);
    expect(result!.netKcal).toBeCloseTo(675, 5);
    expect(result!.distanceKm).toBeCloseTo(24, 5);
    expect(result!.kcalPerKm).toBeCloseTo(750 / 24, 4);
  });

  it.each([
    { intensity: "light" as const, expectedMet: STATIONARY_BIKE_METS.light },
    {
      intensity: "moderate" as const,
      expectedMet: STATIONARY_BIKE_METS.moderate,
    },
    {
      intensity: "vigorous" as const,
      expectedMet: STATIONARY_BIKE_METS.vigorous,
    },
  ])(
    "calculates stationary bike $intensity ($expectedMet MET) without outdoor distance",
    ({ intensity, expectedMet }) => {
      const result = calculateCyclingCaloriesBySpeed({
        bikeType: "stationary",
        weight: 75,
        weightUnit: "kg",
        durationMin: 60,
        stationaryIntensity: intensity,
      });

      expect(result).not.toBeNull();
      expect(result!.met).toBe(expectedMet);
      expect(result!.effortBandId).toBe(`stationary_${intensity}`);
      expect(result!.grossKcal).toBeCloseTo(expectedMet * 75, 5);
      expect(result!.netKcal).toBeCloseTo((expectedMet - 1) * 75, 5);
      expect(result!.kcalPerMile).toBeNull();
      expect(result!.kcalPerKm).toBeNull();
    },
  );

  it("calculates MTB general trail at 8.5 MET with optional speed", () => {
    const withoutSpeed = calculateCyclingCaloriesBySpeed({
      bikeType: "mtb",
      weight: 75,
      weightUnit: "kg",
      durationMin: 60,
    });
    expect(withoutSpeed!.met).toBe(MTB_GENERAL_TRAIL_MET);
    expect(withoutSpeed!.grossKcal).toBeCloseTo(8.5 * 75, 5);
    expect(withoutSpeed!.kcalPerMile).toBeNull();

    const withSpeed = calculateCyclingCaloriesBySpeed({
      bikeType: "mtb",
      weight: 75,
      weightUnit: "kg",
      durationMin: 60,
      speed: 10,
      speedUnit: "mph",
    });
    expect(withSpeed!.met).toBe(8.5);
    expect(withSpeed!.kcalPerMile).toBeCloseTo((8.5 * 75) / 10, 4);
  });

  it("returns null for invalid speed-mode inputs", () => {
    expect(
      calculateCyclingCaloriesBySpeed({
        bikeType: "road",
        weight: 0,
        weightUnit: "lbs",
        durationMin: 60,
        speed: 15,
      }),
    ).toBeNull();
    expect(
      calculateCyclingCaloriesBySpeed({
        bikeType: "road",
        weight: 165,
        weightUnit: "lbs",
        durationMin: 60,
      }),
    ).toBeNull();
  });
});

describe("cycling calorie engine — Power Meter Watts mode", () => {
  it("computes kJ, kcal at 24% efficiency, and 22%–25% range for 180 W × 60 min", () => {
    const result = calculateCyclingCaloriesByPower({
      avgWatts: 180,
      durationMin: 60,
      grossEfficiency: 0.24,
    });

    expect(result).not.toBeNull();
    expect(result!.kilojoules).toBeCloseTo(648, 5);
    expect(result!.grossKcal).toBeCloseTo(648 / (KJ_PER_KCAL * 0.24), 4);
    expect(Math.round(result!.grossKcal)).toBe(645);
    expect(result!.kcalRangeLow).toBeCloseTo(648 / (KJ_PER_KCAL * 0.25), 4);
    expect(result!.kcalRangeHigh).toBeCloseTo(648 / (KJ_PER_KCAL * 0.22), 4);
    expect(Math.round(result!.kcalRangeLow)).toBe(620);
    expect(Math.round(result!.kcalRangeHigh)).toBe(704);
    expect(result!.kcalPerHour).toBeCloseTo(result!.grossKcal, 4);
  });

  it("shows lower mechanical efficiency burns more kcal for identical mechanical work", () => {
    const eff22 = calculateCyclingCaloriesByPower({
      avgWatts: 200,
      durationMin: 60,
      grossEfficiency: 0.22,
    })!;
    const eff25 = calculateCyclingCaloriesByPower({
      avgWatts: 200,
      durationMin: 60,
      grossEfficiency: 0.25,
    })!;
    expect(eff22.kilojoules).toBe(720);
    expect(eff25.kilojoules).toBe(720);
    expect(eff22.grossKcal).toBeGreaterThan(eff25.grossKcal);
  });

  it("matches FAQ benchmark (~1,000 kcal at 200 W in ~83 minutes)", () => {
    const result = calculateCyclingCaloriesByPower({
      avgWatts: 200,
      durationMin: 83.7,
      grossEfficiency: 0.24,
    })!;
    expect(Math.round(result.grossKcal)).toBe(1000);
  });

  it("returns null for invalid watts, duration, or efficiency", () => {
    expect(
      calculateCyclingCaloriesByPower({ avgWatts: 0, durationMin: 60 }),
    ).toBeNull();
    expect(
      calculateCyclingCaloriesByPower({ avgWatts: 180, durationMin: -10 }),
    ).toBeNull();
    expect(
      calculateCyclingCaloriesByPower({
        avgWatts: 180,
        durationMin: 60,
        grossEfficiency: 0.5,
      }),
    ).toBeNull();
  });
});

describe("SSR reference table consistency", () => {
  it("builds 8 rows × 4 body weights matching calculateCyclingCaloriesBySpeed exactly", () => {
    const rows = buildCyclingCalorieChartRows();
    expect(rows).toHaveLength(8);
    expect(rows.map((r) => r.id)).toEqual([
      "road_10",
      "road_12",
      "road_14",
      "road_16",
      "road_18",
      "road_20",
      "stationary_moderate",
      "stationary_vigorous",
    ]);

    for (const row of rows) {
      for (const lbs of REFERENCE_WEIGHTS_LBS) {
        const calc = calculateCyclingCaloriesBySpeed({
          bikeType: row.bikeType,
          weight: lbs,
          weightUnit: "lbs",
          durationMin: 60,
          speed: row.speedMph,
          speedUnit: "mph",
          stationaryIntensity: row.stationaryIntensity,
        });
        expect(calc).not.toBeNull();
        expect(row.met).toBe(calc!.met);
        expect(row.kcalByWeightLbs[lbs]).toBe(Math.round(calc!.kcalPerHour));
      }
    }
  });
});
