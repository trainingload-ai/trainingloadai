import { palette as tokenPalette } from "@trainingloadai/design-tokens/colors";
import { describe, expect, it } from "vitest";
import {
  POWER_ZONE_PALETTE,
  getHeartRateZoneColorByZone,
  getPowerZoneColorByZone,
} from "./util";
import { processPowerChartData } from "@/app/[locale]/(main)/activities/[activityId]/components/power/components/utils";

describe("zone color helpers", () => {
  it("maps 0-based heart rate zone Z1 (index 0) to Z1 neutral color instead of fallback red", () => {
    expect(getHeartRateZoneColorByZone(0)).toBe(POWER_ZONE_PALETTE[0]);
    expect(getHeartRateZoneColorByZone(0)).toBe(tokenPalette["slate-400"]);
    expect(getHeartRateZoneColorByZone(1)).toBe(POWER_ZONE_PALETTE[1]);
    expect(getHeartRateZoneColorByZone(4)).toBe(POWER_ZONE_PALETTE[4]);
  });

  it("falls back for missing, negative, or out-of-range heart rate zones", () => {
    expect(getHeartRateZoneColorByZone(undefined)).toBe(
      tokenPalette["red-500"],
    );
    expect(getHeartRateZoneColorByZone(-1)).toBe(tokenPalette["red-500"]);
    expect(getHeartRateZoneColorByZone(Number.NaN)).toBe(
      tokenPalette["red-500"],
    );
    expect(getHeartRateZoneColorByZone(99)).toBe(tokenPalette["red-500"]);
  });

  it("resolves 1-based power zone order and guards out-of-bounds orders", () => {
    expect(getPowerZoneColorByZone(undefined, 1)).toBe(POWER_ZONE_PALETTE[0]);
    expect(getPowerZoneColorByZone(undefined, 2)).toBe(POWER_ZONE_PALETTE[1]);
    expect(getPowerZoneColorByZone(tokenPalette["emerald-500"], 1)).toBe(
      tokenPalette["emerald-500"],
    );
    expect(getPowerZoneColorByZone(undefined, 0)).toBe(tokenPalette["red-500"]);
    expect(getPowerZoneColorByZone(undefined, 99)).toBe(
      tokenPalette["red-500"],
    );
  });

  it("maps power chart points to real palette colors instead of raw zone keys", () => {
    const result = processPowerChartData(
      {
        rows: [
          { time: "2026-04-01T08:00:00Z", power: 120 },
          { time: "2026-04-01T08:00:01Z", power: 210 },
        ],
      },
      [
        { name: "Z1", min: 0, max: 150, duration: 10, percent: 50 },
        { name: "Z2", min: 151, max: 250, duration: 10, percent: 50 },
      ],
      (key) => key,
    );

    expect(result[0]?.zoneColor).toBe(POWER_ZONE_PALETTE[0]);
    expect(result[1]?.zoneColor).toBe(POWER_ZONE_PALETTE[1]);
  });
});
