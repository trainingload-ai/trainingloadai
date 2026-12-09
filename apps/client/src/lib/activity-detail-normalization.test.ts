import { describe, expect, it } from "vitest";
import { normalizeActivityDetail } from "./activity-detail-normalization";

describe("native-compatible activity detail normalization", () => {
  it("reads FIT field aliases and displays running cadence in steps per minute", () => {
    const activity = normalizeActivityDetail({ sportType: "RUN", timerTime: 3000, totalDistance: 8781.2, avgSpeed: "2.93", avgCadence: "84", ascent: 22, avgPower: 254 });
    expect(activity).toMatchObject({ movingTime: 3000, distance: 8781.2, averageSpeed: 2.93, averageCadence: 168, elevationGain: 22, averageWatts: 254 });
  });
  it("preserves cycling cadence and already normalized running cadence", () => {
    expect(normalizeActivityDetail({sportType:"CYCLING",avgCadence:89}).averageCadence).toBe(89);
    expect(normalizeActivityDetail({sportType:"RUN",averageCadence:168,avgCadence:84}).averageCadence).toBe(168);
  });
});
