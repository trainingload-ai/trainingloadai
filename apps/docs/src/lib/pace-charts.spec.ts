import { describe, expect, it } from "vitest";
import { buildRaceChartRows, PACE_CHART_CONFIGS } from "./pace-charts";
import { buildSplitChart, formatSplitTable, KM_PER_MILE } from "./running-pace";

describe("pace charts data", () => {
  it("keeps the 15K goal and partial final mile exact for even and negative splits", () => {
    const rows = buildRaceChartRows("15k");
    expect(rows).toHaveLength(37);
    expect(rows[0].finishTime).toBe("45:00");
    expect(rows.at(-1)?.finishTime).toBe("2:15:00");
    expect(rows.find((row) => row.timeSec === 4500)).toMatchObject({
      pacePerKm: "5:00",
      pacePerMile: "8:03",
      splits: ["25:00", "50:00"],
      isHighlight: true,
    });
    for (const splitStrategyPercent of [0, -2]) {
      const splits = buildSplitChart({
        distanceKm: 15,
        paceSecPerKm: 300,
        unit: "mi",
        splitStrategyPercent,
      })!;
      expect(splits).toHaveLength(10);
      expect(splits[8].distanceKm).toBeCloseTo(9 * KM_PER_MILE, 10);
      expect(
        (splits[9].distanceKm - splits[8].distanceKm) / KM_PER_MILE,
      ).toBeCloseTo(0.32056788356, 10);
      expect(splits[9].elapsedSec).toBe(4500);
      expect(
        formatSplitTable(splits).reduce(
          (sum, split) => sum + split.displaySplitSec,
          0,
        ),
      ).toBe(4500);
      if (splitStrategyPercent < 0)
        expect(splits[0].splitSec).toBeGreaterThan(splits[8].splitSec);
    }
  });
  it("builds half marathon rows from 1:10:00 to 3:15:00 with accurate 2:00:00 pace", () => {
    const rows = buildRaceChartRows("half-marathon");
    expect(rows).toHaveLength(26);
    expect(rows[0].finishTime).toBe("1:10:00");
    expect(rows.at(-1)?.finishTime).toBe("3:15:00");

    const sub2 = rows.find((r) => r.finishTime === "2:00:00")!;
    expect(sub2.pacePerKm).toBe("5:41");
    expect(sub2.pacePerMile).toBe("9:09");
    expect(sub2.isHighlight).toBe(true);
    expect(sub2.badge).toBe("Sub-2:00");
  });

  it("builds marathon rows from 2:30:00 to 5:45:00 with accurate Sub-3 and Sub-4 paces", () => {
    const rows = buildRaceChartRows("marathon");
    expect(rows).toHaveLength(40);
    expect(rows[0].finishTime).toBe("2:30:00");
    expect(rows.at(-1)?.finishTime).toBe("5:45:00");

    const sub3 = rows.find((r) => r.finishTime === "3:00:00")!;
    expect(sub3.pacePerKm).toBe("4:16");
    expect(sub3.pacePerMile).toBe("6:52");
    expect(sub3.splits[1]).toBe("1:30:00"); // halfway

    const sub4 = rows.find((r) => r.finishTime === "4:00:00")!;
    expect(sub4.pacePerKm).toBe("5:41");
    expect(sub4.pacePerMile).toBe("9:09");
    expect(sub4.splits[1]).toBe("2:00:00"); // halfway
  });

  it("builds 5K and 10K chart rows with accurate Sub-25 and 45:00 paces", () => {
    const fiveK = buildRaceChartRows("5k");
    expect(fiveK).toHaveLength(32);
    expect(fiveK[0].finishTime).toBe("14:00");
    expect(fiveK.at(-1)?.finishTime).toBe("45:00");
    expect(fiveK.find((r) => r.finishTime === "25:00")).toMatchObject({
      pacePerKm: "5:00",
      pacePerMile: "8:03",
      badge: "Sub-25",
    });

    const tenK = buildRaceChartRows("10k");
    expect(tenK.find((r) => r.finishTime === "45:00")).toMatchObject({
      pacePerKm: "4:30",
      pacePerMile: "7:15",
      badge: "45:00",
    });
    expect(tenK.find((r) => r.finishTime === "1:00:00")).toMatchObject({
      pacePerKm: "6:00",
      pacePerMile: "9:39",
      badge: "Sub-60",
    });
  });

  it("builds 10-mile chart rows from 50:00 to 2:30:00 with exact 8:00/mi and 10:00/mi paces", () => {
    const rows = buildRaceChartRows("10-miles");
    expect(rows).toHaveLength(36);
    expect(rows[0].finishTime).toBe("50:00");
    expect(rows.at(-1)?.finishTime).toBe("2:30:00");
    expect(rows.find((r) => r.timeSec === 80 * 60)).toMatchObject({
      finishTime: "1:20:00",
      pacePerMile: "8:00",
      pacePerKm: "4:58",
      splits: ["40:00", "49:43"],
      isHighlight: true,
    });
    expect(rows.find((r) => r.timeSec === 100 * 60)).toMatchObject({
      finishTime: "1:40:00",
      pacePerMile: "10:00",
      pacePerKm: "6:13",
      splits: ["50:00", "1:02:08"],
      isHighlight: true,
    });
  });

  it("keeps metadata titles and descriptions within SEO display unit targets", () => {
    for (const cfg of Object.values(PACE_CHART_CONFIGS)) {
      expect(cfg.metadata.title.length).toBeGreaterThanOrEqual(50);
      expect(cfg.metadata.title.length).toBeLessThanOrEqual(60);
      expect(cfg.metadata.description.length).toBeGreaterThanOrEqual(150);
      expect(cfg.metadata.description.length).toBeLessThanOrEqual(160);
    }
  });
});
