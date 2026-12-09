import { describe, expect, it } from "vitest";
import { workoutStepTargetSummary as targets } from "./workout-step-target-summary";

describe("prescribed chart targets", () => {
  it("shows running pace and secondary heart-rate ranges instead of just estimated intensity", () => {
    expect(
      targets(
        {
          duration: 600,
          primaryTargetMeta: {
            kind: "SPEED",
            value: 330,
            valueHigh: 360,
            unit: "sec/km",
          },
          secondaryTarget: {
            kind: "HEART_RATE_CUSTOM",
            value: 140,
            valueHigh: 155,
            unit: "BPM",
          },
        },
        "RUN",
      ),
    ).toEqual([
      { kind: "pace", text: "5:30–6:00/km", hasNumeric: true },
      { kind: "heartRate", text: "140–155 bpm", hasNumeric: true },
    ]);
  });
  it("uses power and cadence targets without duplicating legacy representative values", () => {
    expect(
      targets(
        {
          duration: 600,
          powerWatts: 215,
          cadence: 90,
          primaryTargetMeta: {
            kind: "POWER_CUSTOM",
            value: 200,
            valueHigh: 230,
            unit: "WATTS",
          },
          secondaryTarget: {
            kind: "CADENCE",
            value: 85,
            valueHigh: 95,
            unit: "RPM",
          },
        },
        "CYCLING",
      ),
    ).toEqual([
      { kind: "power", text: "200–230 W", hasNumeric: true },
      { kind: "cadence", text: "85–95 rpm", hasNumeric: true },
    ]);
  });
  it("keeps swimming pace per 100 meters and resolved zone bounds", () => {
    expect(
      targets(
        {
          duration: 60,
          primaryTargetMeta: {
            kind: "SPEED",
            value: 110,
            valueHigh: 120,
            unit: "sec/100m",
          },
        },
        "SWIM",
      ),
    ).toEqual([{ kind: "pace", text: "1:50–2:00/100m", hasNumeric: true }]);
    expect(
      targets(
        {
          duration: 60,
          primaryTargetMeta: {
            kind: "HEART_RATE_ZONE",
            zoneIndex: 2,
            zoneBasis: { targetLow: 121, targetHigh: 140, targetUnit: "BPM" },
          },
        },
        "RUN",
      ),
    ).toEqual([
      { kind: "heartRate", text: "Z2 · 121–140 bpm", hasNumeric: true },
    ]);
  });
  it("preserves a zone with unknown numeric bounds and never guesses targets from a workout phase", () => {
    expect(
      targets(
        { duration: 60, stepKind: "WORK", primaryTargetMeta: { kind: "NONE" } },
        "RUN",
      ),
    ).toEqual([]);
    expect(
      targets(
        {
          duration: 60,
          primaryTargetMeta: { kind: "POWER_ZONE", zoneIndex: 3 },
        },
        "CYCLING",
      ),
    ).toEqual([{ kind: "power", text: "Z3", hasNumeric: false }]);
  });
  it("handles explicit legacy watts, heart rate, and pace with their real units", () => {
    expect(
      targets(
        { duration: 60, powerWatts: 220, heartRateBpm: 150, paceKmh: 12 },
        "RUN",
      ),
    ).toEqual([
      { kind: "power", text: "220 W", hasNumeric: true },
      { kind: "heartRate", text: "150 bpm", hasNumeric: true },
      { kind: "pace", text: "5:00/km", hasNumeric: true },
    ]);
  });
  it("preserves one-sided limits and converts inverse speed limits correctly", () => {
    expect(
      targets(
        {
          duration: 60,
          primaryTargetMeta: {
            kind: "HEART_RATE_CUSTOM",
            valueHigh: 150,
            unit: "BPM",
          },
        },
        "RUN",
      ),
    ).toEqual([{ kind: "heartRate", text: "≤150 bpm", hasNumeric: true }]);
    expect(
      targets(
        {
          duration: 60,
          primaryTargetMeta: { kind: "POWER_CUSTOM", value: 200, unit: "W" },
        },
        "CYCLING",
      ),
    ).toEqual([{ kind: "power", text: "≥200 W", hasNumeric: true }]);
    expect(
      targets(
        {
          duration: 60,
          primaryTargetMeta: { kind: "SPEED", value: 12, unit: "km/h" },
        },
        "RUN",
      ),
    ).toEqual([{ kind: "pace", text: "≤5:00/km", hasNumeric: true }]);
  });
  it("displays canonical cycling pace as speed and exact targets only once", () => {
    expect(
      targets(
        {
          duration: 60,
          primaryTargetMeta: {
            kind: "SPEED",
            value: 120,
            valueHigh: 144,
            unit: "sec/km",
          },
        },
        "CYCLING",
      ),
    ).toEqual([{ kind: "speed", text: "25–30 km/h", hasNumeric: true }]);
    expect(
      targets(
        {
          duration: 60,
          primaryTargetMeta: {
            kind: "SPEED",
            value: 300,
            valueHigh: 300,
            unit: "sec/km",
          },
        },
        "RUN",
      ),
    ).toEqual([{ kind: "pace", text: "5:00/km", hasNumeric: true }]);
  });
});
