import { describe, expect, it } from "vitest";
import {
  buildTreadmillInclineMatrix,
  buildTreadmillSpeedTable,
  roadPaceToTreadmillSpeed,
  treadmillToRoadPaceSecPerKm,
} from "./treadmill-pace";
import { formatPaceClock, KM_PER_MILE } from "./running-pace";

describe("treadmill pace conversions", () => {
  it("converts flat treadmill speed to exact pace", () => {
    // 12 km/h at 0% incline = 5:00 min/km
    expect(treadmillToRoadPaceSecPerKm(12, "kph", 0)).toBeCloseTo(300, 6);
    // 6.0 mph at 0% incline = 10:00 min/mile
    const secPerKm = treadmillToRoadPaceSecPerKm(6, "mph", 0)!;
    expect(formatPaceClock(secPerKm * KM_PER_MILE)).toBe("10:00");
  });

  it("adjusts equivalent flat pace faster as incline increases and round-trips cleanly", () => {
    const flat = treadmillToRoadPaceSecPerKm(7.5, "mph", 0)!;
    const inclined = treadmillToRoadPaceSecPerKm(7.5, "mph", 2)!;
    expect(inclined).toBeLessThan(flat);
    // 7.5 mph @ 2% incline -> 7.5 * (1 + 4.5*0.02) = 8.175 mph -> 7:20 /mi
    expect(formatPaceClock(inclined * KM_PER_MILE)).toBe("7:20");

    // Inverse must recover 7.5 mph
    expect(roadPaceToTreadmillSpeed(inclined, 2, "mph")).toBeCloseTo(7.5, 6);
  });

  it("builds complete speed tables and incline matrices in mph and kph", () => {
    const mphTable = buildTreadmillSpeedTable("mph");
    expect(mphTable.length).toBeGreaterThanOrEqual(25);
    expect(mphTable[0].speed).toBe(3.0);
    expect(mphTable.at(-1)?.speed).toBe(12.5);

    const kphTable = buildTreadmillSpeedTable("kph");
    expect(kphTable.length).toBeGreaterThanOrEqual(25);
    expect(kphTable.find((r) => r.speed === 12.0)?.pacePerKm).toBe("5:00");

    const matrix = buildTreadmillInclineMatrix("mph");
    expect(matrix.length).toBe(11);
    expect(matrix[0].paces).toHaveLength(7);
  });
});
